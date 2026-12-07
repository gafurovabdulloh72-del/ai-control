#!/usr/bin/env python3
"""Build a payload-free macOS flat package (.pkg) with pure Python.

A flat package is a XAR archive holding:
    Distribution                 - the installer UI script (XML)
    <component>/PackageInfo      - component metadata (XML)
    <component>/Scripts          - gzip'd cpio of the scripts + any files they need

Payload-free means no Payload and no Bom, so no bomutils and no libxml2 are needed:
the postinstall script does the installing. That is exactly what an in-place update wants.
"""
import gzip, hashlib, io, os, struct, sys, zlib

# ---------- cpio (newc) ----------
def cpio_newc(entries):
    """entries: list of (name, mode, bytes|None). None => directory."""
    out = io.BytesIO()
    ino = 1

    def field(v):
        return b'%08X' % (v & 0xFFFFFFFF)

    def put(name, mode, data, nlink):
        nonlink = data if data is not None else b''
        namebytes = name.encode() + b'\0'
        hdr = (b'070701'
               + field(ino) + field(mode) + field(0) + field(0)
               + field(nlink) + field(0) + field(len(nonlink))
               + field(0) + field(0) + field(0) + field(0)
               + field(len(namebytes)) + field(0))
        out.write(hdr)
        out.write(namebytes)
        pad = (-(len(hdr) + len(namebytes))) % 4
        out.write(b'\0' * pad)
        if nonlink:
            out.write(nonlink)
            out.write(b'\0' * ((-len(nonlink)) % 4))

    for name, mode, data in entries:
        put(name, mode, data, 2 if data is None else 1)
        ino += 1

    # trailer
    namebytes = b'TRAILER!!!\0'
    hdr = (b'070701' + b'%08X' % 0 * 0)
    hdr = (b'070701'
           + b'00000000' * 1 + b'00000000' + b'00000000' + b'00000000'
           + b'00000001' + b'00000000' + b'00000000'
           + b'00000000' + b'00000000' + b'00000000' + b'00000000'
           + b'%08X' % len(namebytes) + b'00000000')
    out.write(hdr + namebytes)
    out.write(b'\0' * ((-(len(hdr) + len(namebytes))) % 4))
    return out.getvalue()


# ---------- XAR ----------
class Xar:
    def __init__(self):
        self.heap = io.BytesIO()
        self.files = []          # (path_parts, data_bytes or None for dir)

    def add_file(self, path, data):
        self.files.append((path.split('/'), data))

    def _entry_xml(self, fid, name, data):
        raw = data
        comp = zlib.compress(raw, 9)
        offset = self.heap.tell()
        self.heap.write(comp)
        return (
            f'<file id="{fid}">'
            f'<name>{name}</name>'
            f'<type>file</type>'
            f'<data>'
            f'<length>{len(comp)}</length>'
            f'<offset>{offset}</offset>'
            f'<size>{len(raw)}</size>'
            f'<encoding style="application/x-gzip"/>'
            f'<extracted-checksum style="sha1">{hashlib.sha1(raw).hexdigest()}</extracted-checksum>'
            f'<archived-checksum style="sha1">{hashlib.sha1(comp).hexdigest()}</archived-checksum>'
            f'</data>'
            f'</file>'
        )

    def build(self, out_path):
        # the checksum of the TOC lives at heap offset 0, so reserve 20 bytes for it
        self.heap.write(b'\0' * 20)

        # group entries into a tree (we only need one directory level)
        tree = {}
        order = []
        for parts, data in self.files:
            if len(parts) == 1:
                order.append((parts[0], None, data))
            else:
                d = parts[0]
                if d not in tree:
                    tree[d] = []
                    order.append((d, tree[d], None))
                tree[d].append((parts[1], data))

        fid = [1]
        chunks = []
        for name, children, data in order:
            if children is None:
                chunks.append(self._entry_xml(fid[0], name, data))
                fid[0] += 1
            else:
                myid = fid[0]; fid[0] += 1
                inner = ''
                for cname, cdata in children:
                    inner += self._entry_xml(fid[0], cname, cdata)
                    fid[0] += 1
                chunks.append(f'<file id="{myid}"><name>{name}</name><type>directory</type>{inner}</file>')

        heap_bytes = self.heap.getvalue()
        toc = ('<?xml version="1.0" encoding="UTF-8"?>\n'
               '<xar><toc>'
               '<creation-time>2026-12-05T00:00:00</creation-time>'
               '<checksum style="sha1"><offset>0</offset><size>20</size></checksum>'
               + ''.join(chunks) +
               '</toc></xar>\n').encode()
        toc_comp = zlib.compress(toc, 9)
        toc_sum = hashlib.sha1(toc_comp).digest()
        heap_bytes = toc_sum + heap_bytes[20:]

        header = struct.pack('>4sHHQQI', b'xar!', 28, 1, len(toc_comp), len(toc), 1)
        with open(out_path, 'wb') as f:
            f.write(header)
            f.write(toc_comp)
            f.write(heap_bytes)


def main():
    ident = sys.argv[1]
    version = sys.argv[2]
    title = sys.argv[3]
    out = sys.argv[4]
    script_files = sys.argv[5:]       # local paths; first one must be the postinstall

    entries = []
    for path in script_files:
        name = os.path.basename(path)
        with open(path, 'rb') as f:
            data = f.read()
        mode = 0o100755 if name in ('postinstall', 'preinstall') else 0o100644
        entries.append((name, mode, data))
    scripts = gzip.compress(cpio_newc(entries), 9)

    comp = ident + '.pkg'
    pkginfo = (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        f'<pkg-info format-version="2" identifier="{ident}" version="{version}" '
        'install-location="/" auth="root">'
        '<scripts><postinstall file="postinstall"/></scripts>'
        '</pkg-info>\n'
    ).encode()

    dist = (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<installer-gui-script minSpecVersion="1">'
        f'<title>{title}</title>'
        '<options customize="never" require-scripts="false" rootVolumeOnly="true" '
        'hostArchitectures="arm64,x86_64"/>'
        '<domains enable_anywhere="false" enable_currentUserHome="false" enable_localSystem="true"/>'
        '<choices-outline><line choice="default"/></choices-outline>'
        f'<choice id="default" title="{title}"><pkg-ref id="{ident}"/></choice>'
        f'<pkg-ref id="{ident}" version="{version}" onConclusion="none">#{comp}</pkg-ref>'
        '</installer-gui-script>\n'
    ).encode()

    x = Xar()
    x.add_file('Distribution', dist)
    x.add_file(f'{comp}/PackageInfo', pkginfo)
    x.add_file(f'{comp}/Scripts', scripts)
    x.build(out)
    print(f'{out}  {os.path.getsize(out)} bytes')


if __name__ == '__main__':
    main()
