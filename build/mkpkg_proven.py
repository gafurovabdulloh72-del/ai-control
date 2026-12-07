#!/usr/bin/env python3
"""
macOS .pkg o'rnatuvchisini noldan yig'adi (Linux'da ham ishlaydi).
Kerakli macOS vositalari (pkgbuild/productbuild/mkbom/xar) TALAB QILINMAYDI —
xar konteyneri, BOM va cpio payload shu yerda yoziladi.

Ishlatilishi:
    python3 mkpkg.py --app "/yo'l/Jarvis Mac.app" --out Jarvis-Mac.pkg \
        --identifier uz.abdulloh.jarvismac --version 1.0.0 --title "Jarvis Mac"
"""
import argparse, gzip, hashlib, io, os, stat, struct, sys, time, zlib
from xml.sax.saxutils import escape

# ────────────────────────────── BOM ──────────────────────────────

class BomBuilder:
    """Apple BOM (Bill of Materials) fayli."""

    def __init__(self):
        self.blocks = [b'']          # 0 — null blok

    def block(self, data: bytes) -> int:
        self.blocks.append(data)
        return len(self.blocks) - 1

    # --- daraxt tuzilmalari ---
    def empty_tree(self) -> int:
        leaf = self.block(struct.pack('>HHII', 1, 0, 0, 0))
        return self.block(b'tree' + struct.pack('>IIIIB', 1, leaf, 4096, 0, 0))

    def paths_tree(self, entries) -> int:
        """entries: [(info1_block, file_block)] — walk tartibida"""
        if not entries:
            return self.empty_tree()
        CHUNK = 250
        groups = [entries[i:i + CHUNK] for i in range(0, len(entries), CHUNK)]
        # Leaf bloklarini oldindan band qilamiz (forward/backward uchun)
        leaf_ids = [self.block(b'') for _ in groups]
        for i, g in enumerate(groups):
            fwd = leaf_ids[i + 1] if i + 1 < len(leaf_ids) else 0
            bwd = leaf_ids[i - 1] if i > 0 else 0
            body = struct.pack('>HHII', 1, len(g), fwd, bwd)
            for info1, filb in g:
                body += struct.pack('>II', info1, filb)
            self.blocks[leaf_ids[i]] = body
        # Ichki tugunlar
        level = [(leaf_ids[i], groups[i][-1][1]) for i in range(len(groups))]
        while len(level) > 1:
            nxt = []
            for i in range(0, len(level), CHUNK):
                part = level[i:i + CHUNK]
                body = struct.pack('>HHII', 0, len(part), 0, 0)
                for child, lastfile in part:
                    body += struct.pack('>II', child, lastfile)
                nxt.append((self.block(body), part[-1][1]))
            level = nxt
        root = level[0][0]
        return self.block(b'tree' + struct.pack('>IIIIB', 1, root, 4096, len(entries), 0))

    def serialize(self, vars_map) -> bytes:
        """vars_map: [(nom, blok_id)] tartibda"""
        HEADER = 32
        START = 512
        out = bytearray(b'\x00' * START)
        pointers = []
        for i, data in enumerate(self.blocks):
            if i == 0:
                pointers.append((0, 0))
                continue
            pointers.append((len(out), len(data)))
            out += data
            while len(out) % 4:            # 4 baytga tekislash
                out += b'\x00'
        index_offset = len(out)
        idx = struct.pack('>I', len(pointers))
        for addr, ln in pointers:
            idx += struct.pack('>II', addr, ln)
        idx += struct.pack('>I', 0)        # bo'sh free-list
        out += idx
        index_length = len(idx)
        vars_offset = len(out)
        v = struct.pack('>I', len(vars_map))
        for name, bid in vars_map:
            nb = name.encode()
            v += struct.pack('>IB', bid, len(nb)) + nb
        out += v
        vars_length = len(v)
        header = b'BOMStore' + struct.pack('>IIIIII', 1, len(self.blocks), index_offset, index_length, vars_offset, vars_length)
        assert len(header) == HEADER
        out[0:HEADER] = header
        return bytes(out)


def build_bom(root: str, only=None, uid=0, gid=80):
    """root papkasidan BOM yasaydi. Qaytaradi: (bom_bayt, fayllar_soni, kbayt)."""
    b = BomBuilder()
    entries = []          # (info1_block, file_block)
    total_bytes = 0
    count = 0

    # '.' — ildiz
    paths = [('.', root, 0)]     # (nisbiy nom, to'liq yo'l, ota id)
    id_by_rel = {}
    next_id = 1

    def add_entry(rel, full, parent_id):
        nonlocal next_id, total_bytes, count
        st = os.lstat(full)
        mode = st.st_mode & 0xFFFF
        if stat.S_ISLNK(st.st_mode):
            ftype, target = 3, os.readlink(full).encode()
            checksum = zlib.crc32(target) & 0xFFFFFFFF
            size = len(target)
            link = target + b'\x00'
        elif stat.S_ISDIR(st.st_mode):
            ftype, checksum, size, link = 2, 0, 0, b''
        else:
            data = open(full, 'rb').read()
            ftype, checksum, size, link = 1, zlib.crc32(data) & 0xFFFFFFFF, len(data), b''
            total_bytes += len(data)
        my_id = next_id
        next_id += 1
        count += 1
        info2 = struct.pack('>BBHHIIIIB', ftype, 1, 0, mode, uid, gid, int(st.st_mtime), size, 1)
        info2 += struct.pack('>II', checksum, len(link))
        if link:
            info2 += link
        i2 = b.block(info2)
        i1 = b.block(struct.pack('>II', my_id, i2))
        name = os.path.basename(rel) if rel != '.' else '.'
        fb = b.block(struct.pack('>I', parent_id) + name.encode() + b'\x00')
        entries.append((i1, fb))
        return my_id

    root_id = add_entry('.', root, 0)
    id_by_rel['.'] = root_id

    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        dirnames.sort(); filenames.sort()
        rel_dir = os.path.relpath(dirpath, root)
        if only and rel_dir == '.':
            dirnames[:] = [d for d in dirnames if d == only]
            filenames[:] = [f for f in filenames if f == only]
        parent_id = id_by_rel['.' if rel_dir == '.' else rel_dir]
        # symlink papkalarni fayl sifatida qayta ishlaymiz
        real_dirs = []
        for d in dirnames:
            full = os.path.join(dirpath, d)
            rel = os.path.normpath(os.path.join(rel_dir, d))
            if os.path.islink(full):
                add_entry(rel, full, parent_id)
            else:
                real_dirs.append(d)
                id_by_rel[rel] = add_entry(rel, full, parent_id)
        dirnames[:] = real_dirs
        for f in filenames:
            full = os.path.join(dirpath, f)
            rel = os.path.normpath(os.path.join(rel_dir, f))
            add_entry(rel, full, parent_id)

    paths_tree = b.paths_tree(entries)
    bom_info = b.block(struct.pack('>III', 1, count, 0))
    vindex_tree = b.empty_tree()
    vindex = b.block(struct.pack('>IIIB', 1, vindex_tree, 0, 0))
    hl = b.empty_tree()
    s64 = b.empty_tree()
    data = b.serialize([('BomInfo', bom_info), ('VIndex', vindex), ('HLIndex', hl), ('Size64', s64), ('Paths', paths_tree)])
    return data, count, max(1, total_bytes // 1024)


# ────────────────────────────── cpio (odc) ──────────────────────────────

def cpio_odc(root: str, only=None, uid=0, gid=80) -> bytes:
    """POSIX 'odc' cpio arxivi — Payload uchun."""
    out = bytearray()
    ino = [1]

    def header(name: bytes, st_mode, size, mtime, nlink=1, rdev=0):
        ino[0] += 1
        return (b'070707'
                + b'%06o' % (0o1 & 0o777777)
                + b'%06o' % (ino[0] & 0o777777)
                + b'%06o' % (st_mode & 0o177777)
                + b'%06o' % uid
                + b'%06o' % gid
                + b'%06o' % nlink
                + b'%06o' % rdev
                + b'%011o' % int(mtime)
                + b'%06o' % (len(name) + 1)
                + b'%011o' % size
                + name + b'\x00')

    items = [('.', root)]
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        dirnames.sort(); filenames.sort()
        rel_dir = os.path.relpath(dirpath, root)
        if only and rel_dir == '.':
            dirnames[:] = [d for d in dirnames if d == only]
            filenames[:] = [f for f in filenames if f == only]
        real = []
        for d in dirnames:
            full = os.path.join(dirpath, d)
            rel = os.path.normpath(os.path.join(rel_dir, d))
            items.append(('./' + rel if rel != '.' else '.', full))
            if not os.path.islink(full):
                real.append(d)
        dirnames[:] = real
        for f in filenames:
            full = os.path.join(dirpath, f)
            rel = os.path.normpath(os.path.join(rel_dir, f))
            items.append(('./' + rel, full))

    for name, full in items:
        st = os.lstat(full)
        nb = name.encode()
        if stat.S_ISLNK(st.st_mode):
            target = os.readlink(full).encode()
            out += header(nb, st.st_mode, len(target), st.st_mtime)
            out += target
        elif stat.S_ISDIR(st.st_mode):
            out += header(nb, st.st_mode, 0, st.st_mtime)
        else:
            data = open(full, 'rb').read()
            out += header(nb, st.st_mode, len(data), st.st_mtime)
            out += data
    out += header(b'TRAILER!!!', 0o100000, 0, 0, nlink=1)
    return bytes(out)


def gz(data: bytes) -> bytes:
    buf = io.BytesIO()
    with gzip.GzipFile(fileobj=buf, mode='wb', compresslevel=6, mtime=0) as f:
        f.write(data)
    return buf.getvalue()


# ────────────────────────────── xar ──────────────────────────────

class XarBuilder:
    """xar arxivi (checksum: sha1)."""

    def __init__(self):
        self.heap = bytearray()
        self.next_id = 1
        self.root = []          # daraxt: dict tugunlar

    def _id(self):
        i = self.next_id
        self.next_id += 1
        return i

    def add_file(self, parent, name, data: bytes, compress=True):
        raw_sha = hashlib.sha1(data).hexdigest()
        payload = zlib.compress(data, 6) if compress else data
        style = 'application/x-gzip' if compress else 'application/octet-stream'
        arc_sha = hashlib.sha1(payload).hexdigest()
        offset = len(self.heap)
        self.heap += payload
        node = {'kind': 'file', 'id': self._id(), 'name': name, 'size': len(data),
                'length': len(payload), 'offset': offset, 'style': style,
                'raw': raw_sha, 'arc': arc_sha}
        (self.root if parent is None else parent['children']).append(node)
        return node

    def add_dir(self, parent, name):
        node = {'kind': 'dir', 'id': self._id(), 'name': name, 'children': []}
        (self.root if parent is None else parent['children']).append(node)
        return node

    def _xml(self, nodes, indent=2):
        pad = ' ' * indent
        out = ''
        for n in nodes:
            if n['kind'] == 'dir':
                out += f'{pad}<file id="{n["id"]}">\n{pad} <name>{escape(n["name"])}</name>\n{pad} <type>directory</type>\n'
                out += self._xml(n['children'], indent + 1)
                out += f'{pad}</file>\n'
            else:
                out += (f'{pad}<file id="{n["id"]}">\n'
                        f'{pad} <name>{escape(n["name"])}</name>\n'
                        f'{pad} <type>file</type>\n'
                        f'{pad} <data>\n'
                        f'{pad}  <archived-checksum style="sha1">{n["arc"]}</archived-checksum>\n'
                        f'{pad}  <extracted-checksum style="sha1">{n["raw"]}</extracted-checksum>\n'
                        f'{pad}  <encoding style="{n["style"]}"/>\n'
                        f'{pad}  <length>{n["length"]}</length>\n'
                        f'{pad}  <offset>{n["offset"] + 20}</offset>\n'
                        f'{pad}  <size>{n["size"]}</size>\n'
                        f'{pad} </data>\n'
                        f'{pad}</file>\n')
        return out

    def write(self, path):
        toc = ('<?xml version="1.0" encoding="UTF-8"?>\n<xar>\n <toc>\n'
               f'  <creation-time>{time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime())}</creation-time>\n'
               '  <checksum style="sha1">\n   <offset>0</offset>\n   <size>20</size>\n  </checksum>\n'
               + self._xml(self.root, 2) + ' </toc>\n</xar>\n').encode()
        comp = zlib.compress(toc, 9)
        cksum = hashlib.sha1(comp).digest()
        header = b'xar!' + struct.pack('>HHQQI', 28, 1, len(comp), len(toc), 1)
        assert len(header) == 28
        with open(path, 'wb') as f:
            f.write(header)
            f.write(comp)
            f.write(cksum)          # heap offset 0
            f.write(bytes(self.heap))
        return os.path.getsize(path)


# ────────────────────────────── .pkg ──────────────────────────────

WELCOME = """<html><head><meta charset="utf-8"><style>
body{font:13px -apple-system,sans-serif;color:#1d1d1f;margin:16px 18px;line-height:1.55}
h2{font-size:16px;margin:0 0 10px}
li{margin-bottom:6px} code{background:#f0f0f2;padding:1px 5px;border-radius:4px;font-size:12px}
.n{background:#fff6e5;border-left:3px solid #ff9f0a;padding:9px 11px;border-radius:6px;margin-top:12px}
</style></head><body>
<h2>{TITLE} — ovoz bilan Mac boshqaruvi</h2>
<p>Bu dastur MacBook'ingizni ovozli buyruq bilan boshqaradi: ilovalarni ochadi, musiqa qo'yadi,
ekranni o'qiydi, matn yozadi, eslatma va xabar yuboradi.</p>
<ul>
<li>Dastur <code>/Applications</code> papkasiga o'rnatiladi va menyu panelida yashaydi.</li>
<li>Birinchi ishga tushganda sozlamalar oynasi ochiladi — u yerda API kalitini qo'yasiz (Gemini bepul).</li>
<li>macOS mikrofon, ekran va boshqaruv ruxsatlarini so'raydi — hammasiga «Allow» bosing.</li>
</ul>
<div class="n"><b>Eslatma:</b> ruxsatlarni bergandan keyin dasturni bir marta qayta ishga tushirish kerak bo'lishi mumkin.</div>
</body></html>"""

CONCLUSION = """<html><head><meta charset="utf-8"><style>
body{font:13px -apple-system,sans-serif;color:#1d1d1f;margin:16px 18px;line-height:1.6}
h2{font-size:16px;margin:0 0 10px} code{background:#f0f0f2;padding:1px 5px;border-radius:4px}
</style></head><body>
<h2>Tayyor 🎉</h2>
<p><b>{TITLE}</b> o'rnatildi va ishga tushdi. Ekran tepasida kichik kapsula, menyu panelida ◯ belgisi paydo bo'ladi.</p>
<p><b>Keyingi qadam:</b> menyu panelidagi ◯ → <b>Sozlamalar</b> → <b>API kalitlar</b> bo'limiga Gemini kalitini qo'ying
(<code>aistudio.google.com/apikey</code> — bepul), so'ng <b>Ruxsatlar</b> bo'limidagi 4 tugmani bosib chiqing.</p>
<p>So'ng shunchaki gapiring: «Safari'ni ochib ber», «Spotify'da musiqa qo'y», «Ekranda nima yozilgan?»</p>
</body></html>"""

POSTINSTALL = r"""#!/bin/bash
# {TITLE} — o'rnatishdan keyingi sozlash
set -u
APP="/Applications/{APPNAME}"
IDENT="{IDENT}"
LOG="/tmp/$IDENT.install.log"
exec >>"$LOG" 2>&1
echo "=== $(date) postinstall ==="

CONSOLE_USER=$(/usr/bin/stat -f "%Su" /dev/console 2>/dev/null)
UID_N=""
if [ -n "${CONSOLE_USER:-}" ] && [ "$CONSOLE_USER" != "root" ]; then
  UID_N=$(/usr/bin/id -u "$CONSOLE_USER" 2>/dev/null)
fi
asuser() {  # buyruqni foydalanuvchi nomidan bajarish
  if [ -n "$UID_N" ]; then /bin/launchctl asuser "$UID_N" /usr/bin/sudo -u "$CONSOLE_USER" "$@"; else "$@"; fi
}

# 1) Eski nusxa ishlayotgan bo'lsa yopamiz
/usr/bin/pkill -f "$APP/Contents/MacOS/" 2>/dev/null || true
sleep 1

# 2) Egalik va huquqlar
/usr/sbin/chown -R root:admin "$APP" 2>/dev/null || true
/bin/chmod -R go-w "$APP" 2>/dev/null || true
/bin/chmod +x "$APP/Contents/MacOS/"* 2>/dev/null || true
for h in "$APP/Contents/Frameworks/"*.app; do
  /bin/chmod +x "$h/Contents/MacOS/"* 2>/dev/null || true
done

# 3) Karantin belgisini olib tashlash
/usr/bin/xattr -dr com.apple.quarantine "$APP" 2>/dev/null || true

# 4) Ad-hoc imzo — barqaror identifikator bilan.
#    macOS ruxsatlarni imzo bo'yicha eslab qoladi, shuning uchun bu muhim.
CS=""
if command -v codesign >/dev/null 2>&1; then CS="codesign";
elif /usr/bin/xcrun --find codesign >/dev/null 2>&1; then CS="/usr/bin/xcrun codesign"; fi
if [ -n "$CS" ]; then
  echo "codesign topildi: $CS"
  # Ichkaridan tashqariga: avval yordamchilar, keyin asosiy bundle
  for h in "$APP/Contents/Frameworks/"*.app; do
    $CS --force --sign - --timestamp=none "$h" 2>&1 | head -3
  done
  $CS --force --deep --sign - --identifier "$IDENT" --timestamp=none "$APP" 2>&1 | head -5
  $CS -dv "$APP" 2>&1 | head -5
else
  echo "OGOHLANTIRISH: codesign topilmadi — ruxsatlar beqaror bo'lishi mumkin"
fi

# 5) Eskirgan ruxsat yozuvlarini tozalash.
#    Yangilashdan keyin imzo o'zgaradi va macOS eski yozuvni shu ilova deb tanimaydi:
#    ro'yxatda kalit yoniq turadi, lekin amalda ishlamaydi. Tozalash shuni hal qiladi.
for SVC in Accessibility ScreenCapture ListenEvent PostEvent AppleEvents; do
  asuser /usr/bin/tccutil reset "$SVC" "$IDENT" 2>&1 | head -2
done

# 6) Foydalanuvchi nomidan ishga tushiramiz
if [ -n "$UID_N" ]; then
  /bin/launchctl asuser "$UID_N" /usr/bin/open -a "$APP" 2>/dev/null || true
fi
echo "postinstall tugadi"
exit 0
"""


def build_pkg(app_path, out_path, identifier, version, title, min_os='11.0'):
    app_name = os.path.basename(app_path)
    root = os.path.dirname(os.path.abspath(app_path))

    # Payload uchun vaqtinchalik "root" — faqat .app ni o'z ichiga oladi
    print('  BOM yasalmoqda…', flush=True)
    bom, nfiles, kbytes = build_bom(root, only=app_name)
    print(f'    {nfiles} ta yo\'l, {kbytes} KB')
    print('  Payload (cpio+gzip)…', flush=True)
    payload = gz(cpio_odc(root, only=app_name))
    print(f'    {len(payload) // 1024} KB')

    scripts_src = POSTINSTALL.replace('{TITLE}', title).replace('{APPNAME}', app_name).replace('{IDENT}', identifier)
    scripts_dir = os.path.join('/tmp', 'jarvis-scripts-%d' % os.getpid())
    os.makedirs(scripts_dir, exist_ok=True)
    sp = os.path.join(scripts_dir, 'postinstall')
    open(sp, 'w').write(scripts_src)
    os.chmod(sp, 0o755)
    scripts = gz(cpio_odc(scripts_dir))

    pkg_info = f'''<?xml version="1.0" encoding="utf-8"?>
<pkg-info format-version="2" identifier="{identifier}" version="{version}" install-location="/Applications" auth="root" relocatable="false" overwrite-permissions="true" followSymLinks="false">
    <payload installKBytes="{kbytes}" numberOfFiles="{nfiles}"/>
    <scripts>
        <postinstall file="postinstall"/>
    </scripts>
    <bundle path="./{escape(app_name)}" id="{identifier}" CFBundleShortVersionString="{version}" CFBundleVersion="{version}"/>
    <bundle-version>
        <bundle id="{identifier}"/>
    </bundle-version>
</pkg-info>
'''.encode()

    comp_name = identifier + '.pkg'
    dist = f'''<?xml version="1.0" encoding="utf-8"?>
<installer-gui-script minSpecVersion="1">
    <title>{escape(title)}</title>
    <organization>uz.abdulloh</organization>
    <allowed-os-versions><os-version min="{min_os}"/></allowed-os-versions>
    <domains enable_anywhere="false" enable_currentUserHome="false" enable_localSystem="true"/>
    <options customize="never" require-scripts="true" hostArchitectures="arm64,x86_64" rootVolumeOnly="true"/>
    <welcome file="welcome.html" mime-type="text/html"/>
    <conclusion file="conclusion.html" mime-type="text/html"/>
    <choices-outline>
        <line choice="default">
            <line choice="{identifier}"/>
        </line>
    </choices-outline>
    <choice id="default"/>
    <choice id="{identifier}" visible="false">
        <pkg-ref id="{identifier}"/>
    </choice>
    <pkg-ref id="{identifier}" version="{version}" onConclusion="none" installKBytes="{kbytes}">#{comp_name}</pkg-ref>
</installer-gui-script>
'''.encode()

    x = XarBuilder()
    x.add_file(None, 'Distribution', dist, compress=True)
    res = x.add_dir(None, 'Resources')
    x.add_file(res, 'welcome.html', WELCOME.replace('{TITLE}', title).encode(), compress=True)
    x.add_file(res, 'conclusion.html', CONCLUSION.replace('{TITLE}', title).encode(), compress=True)
    comp = x.add_dir(None, comp_name)
    x.add_file(comp, 'PackageInfo', pkg_info, compress=True)
    x.add_file(comp, 'Bom', bom, compress=True)
    x.add_file(comp, 'Payload', payload, compress=False)
    x.add_file(comp, 'Scripts', scripts, compress=False)
    size = x.write(out_path)
    print(f'  ✓ {out_path} — {size / 1e6:.1f} MB')
    return out_path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--app', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--identifier', required=True)
    ap.add_argument('--version', required=True)
    ap.add_argument('--title', required=True)
    a = ap.parse_args()
    if not os.path.isdir(a.app):
        sys.exit('.app topilmadi: ' + a.app)
    build_pkg(a.app, a.out, a.identifier, a.version, a.title)


if __name__ == '__main__':
    main()
