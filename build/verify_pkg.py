#!/usr/bin/env python3
"""Yasalgan .pkg ni qayta o'qib tekshiradi: xar TOC, checksum'lar, BOM daraxti, cpio payload."""
import gzip, hashlib, io, os, struct, sys, zlib, stat
import xml.etree.ElementTree as ET

def read_xar(path):
    f = open(path, 'rb')
    magic, hsize, ver, clen, ulen, alg = struct.unpack('>4sHHQQI', f.read(28))
    assert magic == b'xar!', 'xar magic xato'
    assert hsize == 28 and ver == 1, (hsize, ver)
    comp = f.read(clen)
    toc = zlib.decompress(comp)
    assert len(toc) == ulen, (len(toc), ulen)
    heap_start = 28 + clen
    root = ET.fromstring(toc)
    ck = root.find('./toc/checksum')
    coff = int(ck.find('offset').text); csize = int(ck.find('size').text)
    f.seek(heap_start + coff); stored = f.read(csize)
    assert stored == hashlib.sha1(comp).digest(), 'TOC checksum mos emas'
    files = {}
    def walk(node, prefix):
        for fe in node.findall('file'):
            name = fe.find('name').text
            typ = fe.find('type').text
            p = prefix + '/' + name if prefix else name
            if typ == 'directory':
                walk(fe, p)
            else:
                d = fe.find('data')
                off = int(d.find('offset').text); ln = int(d.find('length').text); size = int(d.find('size').text)
                style = d.find('encoding').get('style')
                f.seek(heap_start + off); raw = f.read(ln)
                assert hashlib.sha1(raw).hexdigest() == d.find('archived-checksum').text, 'archived checksum: ' + p
                data = zlib.decompress(raw) if style == 'application/x-gzip' else raw
                assert len(data) == size, (p, len(data), size)
                assert hashlib.sha1(data).hexdigest() == d.find('extracted-checksum').text, 'extracted checksum: ' + p
                files[p] = data
    walk(root.find('toc'), '')
    return toc.decode(), files


def parse_bom(data):
    magic, ver, nblocks, ioff, ilen, voff, vlen = struct.unpack('>8sIIIIII', data[:32])
    assert magic == b'BOMStore', magic
    n = struct.unpack('>I', data[ioff:ioff + 4])[0]
    ptrs = []
    for i in range(n):
        a, l = struct.unpack('>II', data[ioff + 4 + i * 8: ioff + 12 + i * 8])
        ptrs.append((a, l))
    blk = lambda i: data[ptrs[i][0]:ptrs[i][0] + ptrs[i][1]]
    cnt = struct.unpack('>I', data[voff:voff + 4])[0]
    pos = voff + 4
    vars_ = {}
    for _ in range(cnt):
        idx, ln = struct.unpack('>IB', data[pos:pos + 5]); pos += 5
        name = data[pos:pos + ln].decode(); pos += ln
        vars_[name] = idx
    assert set(['BomInfo', 'VIndex', 'HLIndex', 'Size64', 'Paths']) <= set(vars_), vars_.keys()
    tree = blk(vars_['Paths'])
    assert tree[:4] == b'tree', tree[:8]
    tver, child, bsize, pcount, _u = struct.unpack('>IIIIB', tree[4:21])
    # daraxtni kezamiz
    out = {}
    def leaves(bid):
        b = blk(bid)
        isleaf, count, fwd, bwd = struct.unpack('>HHII', b[:12])
        items = [struct.unpack('>II', b[12 + i * 8: 20 + i * 8]) for i in range(count)]
        if isleaf:
            return items
        res = []
        for childb, _ in items:
            res += leaves(childb)
        return res
    ids = {}
    for i1, fb in leaves(child):
        pid, i2 = struct.unpack('>II', blk(i1))
        info = blk(i2)
        ftype, u0, arch, mode, uid, gid, mtime, size, u1 = struct.unpack('>BBHHIIIIB', info[:23])
        cks, lnlen = struct.unpack('>II', info[23:31])
        fbl = blk(fb)
        parent = struct.unpack('>I', fbl[:4])[0]
        name = fbl[4:].split(b'\x00')[0].decode()
        ids[pid] = (parent, name)
        out[pid] = dict(parent=parent, name=name, type=ftype, mode=mode, uid=uid, gid=gid, size=size, crc=cks)
    # to'liq yo'llarni tiklaymiz
    def full(pid):
        parent, name = ids[pid]
        return name if parent == 0 else full(parent) + '/' + name
    paths = {full(p): v for p, v in out.items()}
    return dict(pathCount=pcount, nblocks=nblocks, paths=paths)


def parse_cpio(data):
    out = {}
    pos = 0
    while pos < len(data):
        if data[pos:pos + 6] != b'070707':
            break
        fields = data[pos + 6:pos + 76]
        dev = int(fields[0:6], 8); ino = int(fields[6:12], 8); mode = int(fields[12:18], 8)
        uid = int(fields[18:24], 8); gid = int(fields[24:30], 8); nlink = int(fields[30:36], 8)
        rdev = int(fields[36:42], 8); mtime = int(fields[42:53], 8)
        nsize = int(fields[53:59], 8); fsize = int(fields[59:70], 8)
        pos += 76
        name = data[pos:pos + nsize - 1].decode(); pos += nsize
        body = data[pos:pos + fsize]; pos += fsize
        if name == 'TRAILER!!!':
            break
        out[name] = (mode, uid, gid, fsize, hashlib.sha1(body).hexdigest(), body if stat.S_ISLNK(mode) else None)
    return out


def real_tree(root, only):
    out = {}
    for dp, dn, fn in os.walk(root):
        rel_dir = os.path.relpath(dp, root)
        if rel_dir == '.':
            dn[:] = [d for d in dn if d == only]; fn[:] = [f for f in fn if f == only]
        real = []
        for d in dn:
            p = os.path.join(dp, d); rel = os.path.normpath(os.path.join(rel_dir, d))
            if os.path.islink(p): out['./' + rel] = ('link', os.readlink(p))
            else: out['./' + rel] = ('dir', None); real.append(d)
        dn[:] = real
        for f in fn:
            p = os.path.join(dp, f); rel = os.path.normpath(os.path.join(rel_dir, f))
            if os.path.islink(p): out['./' + rel] = ('link', os.readlink(p))
            else: out['./' + rel] = ('file', hashlib.sha1(open(p, 'rb').read()).hexdigest())
    return out


def main():
    pkg, appdir = sys.argv[1], sys.argv[2]
    only = os.path.basename(appdir.rstrip('/'))
    root = os.path.dirname(os.path.abspath(appdir.rstrip('/')))
    print('1) xar konteyneri va checksum\'lar…')
    toc, files = read_xar(pkg)
    print('   fayllar:', sorted(files.keys()))
    need = ['Distribution', 'Resources/welcome.html', 'Resources/conclusion.html']
    comp = [k for k in files if k.endswith('/PackageInfo')][0].rsplit('/', 1)[0]
    for n in need + [comp + '/PackageInfo', comp + '/Bom', comp + '/Payload', comp + '/Scripts']:
        assert n in files, 'yetishmayapti: ' + n
    ET.fromstring(files['Distribution']); ET.fromstring(files[comp + '/PackageInfo'])
    print('   ✓ TOC, checksum, XML lar joyida')

    print('2) BOM…')
    bom = parse_bom(files[comp + '/Bom'])
    print('   pathCount:', bom['pathCount'], 'bloklar:', bom['nblocks'])
    real = real_tree(root, only)
    bom_paths = {k for k in bom['paths'] if k != '.'}
    bom_paths = {('./' + k[2:]) if k.startswith('./') else ('./' + k.split('./', 1)[-1]) for k in bom_paths}
    # BOM yo'llari "./x" ko'rinishida
    bom_norm = set()
    for k in bom['paths']:
        if k == '.':
            continue
        bom_norm.add(k if k.startswith('./') else './' + k.lstrip('./'))
    missing = set(real) - bom_norm
    extra = bom_norm - set(real)
    print('   BOM yo\'llari:', len(bom_norm), '| haqiqiy:', len(real), '| yetishmayotgan:', len(missing), '| ortiqcha:', len(extra))
    for m in list(missing)[:5]: print('     - ', m)
    for m in list(extra)[:5]: print('     + ', m)
    assert not missing and not extra, 'BOM daraxti mos emas'
    # ba'zi tur/mode tekshiruvi
    bad = 0
    for k, v in bom['paths'].items():
        if k == '.': continue
        kk = k if k.startswith('./') else './' + k.lstrip('./')
        kind = real[kk][0]
        want = {'dir': 2, 'file': 1, 'link': 3}[kind]
        if v['type'] != want: bad += 1
    assert bad == 0, f'{bad} ta yozuvda tur xato'
    print('   ✓ BOM daraxti va turlar to\'g\'ri')

    print('3) Payload (cpio)…')
    raw = gzip.decompress(files[comp + '/Payload'])
    cp = parse_cpio(raw)
    cp_paths = {k for k in cp if k != '.'}
    missing = set(real) - cp_paths
    extra = cp_paths - set(real)
    print('   cpio yozuvlari:', len(cp_paths), '| yetishmayotgan:', len(missing), '| ortiqcha:', len(extra))
    for m in list(missing)[:5]: print('     - ', m)
    for m in list(extra)[:5]: print('     + ', m)
    assert not missing and not extra
    mismatch = [k for k in cp_paths if real[k][0] == 'file' and cp[k][4] != real[k][1]]
    assert not mismatch, f'{len(mismatch)} faylda kontent farqi: {mismatch[:3]}'
    links = [k for k in cp_paths if real[k][0] == 'link']
    for l in links:
        assert cp[l][5].decode() == real[l][1], 'symlink noto\'g\'ri: ' + l
    exe = [k for k in cp_paths if 'Contents/MacOS/' in k and real[k][0] == 'file']
    for e in exe:
        assert cp[e][0] & 0o111, 'bajarilish huquqi yo\'q: ' + e
    print(f'   ✓ {len(cp_paths)} yozuv, {len(links)} symlink, {len(exe)} bajariluvchi fayl — hammasi mos')

    print('4) Scripts…')
    sc = parse_cpio(gzip.decompress(files[comp + '/Scripts']))
    assert './postinstall' in sc, sc.keys()
    assert sc['./postinstall'][0] & 0o111, 'postinstall bajariluvchi emas'
    print('   ✓ postinstall bor va bajariluvchi')
    print('\n✅ HAMMASI JOYIDA —', round(os.path.getsize(pkg) / 1e6, 1), 'MB')


if __name__ == '__main__':
    main()
