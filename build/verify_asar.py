#!/usr/bin/env python3
"""Refuse to ship an app.asar that cannot start.

1.9.1 and 1.9.2 went out missing node_modules, so the very first `require('ws')` in
lib/edge-tts.js threw before the window ever appeared. Nothing in the test suite caught it,
because the tests run against the source tree, where node_modules is present. This checks
the thing that actually ships.

Usage: verify_asar.py <app.asar>
"""
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

BUILTIN = {
    'fs', 'path', 'os', 'child_process', 'crypto', 'http', 'https', 'url', 'util',
    'events', 'stream', 'zlib', 'net', 'tls', 'buffer', 'assert', 'readline', 'worker_threads',
    'querystring', 'string_decoder', 'timers', 'dns', 'tty', 'perf_hooks',
    'electron',
}
# Where @electron/asar lives: the project's own node_modules first (npm i -D @electron/asar),
# then the global/recovery paths used in the cloud build environment.
HERE = Path(__file__).resolve().parent
_CANDIDATES = [HERE.parent / 'node_modules', Path('/home/claude/recover/node_modules'), Path('/opt/npm-tools/node_modules')]
NODE_PATH = os.pathsep.join(str(p) for p in _CANDIDATES if (p / '@electron' / 'asar').exists()) or str(_CANDIDATES[0])


def listing(asar):
    out = subprocess.run(
        ['node', '-e',
         f'console.log(require("@electron/asar").listPackage({json.dumps(str(asar))}).join("\\n"))'],
        env={'NODE_PATH': NODE_PATH, 'PATH': os.environ.get('PATH', '/usr/bin:/bin:/usr/local/bin')},
        capture_output=True, text=True, check=True)
    return [p.lstrip('/') for p in out.stdout.splitlines() if p.strip()]


def main():
    asar = Path(sys.argv[1])
    files = listing(asar)
    paths = set(files)
    problems = []

    # The entry point and the files it loads must be there at all.
    for must in ('package.json', 'main.js', 'preload.js'):
        if must not in paths:
            problems.append(f'{must} asar ichida yo‘q')

    with tempfile.TemporaryDirectory() as td:
        subprocess.run(
            ['node', '-e',
             f'require("@electron/asar").extractAll({json.dumps(str(asar))}, {json.dumps(td)})'],
            env={'NODE_PATH': NODE_PATH, 'PATH': os.environ.get('PATH', '/usr/bin:/bin:/usr/local/bin')},
            check=True, capture_output=True)
        root = Path(td)

        # Every bare `require(...)` in the shipped JS must resolve inside the asar.
        wanted = set()
        for js in root.rglob('*.js'):
            if 'node_modules' in js.parts:
                continue
            try:
                text = js.read_text(encoding='utf-8', errors='ignore')
            except OSError:
                continue
            for m in re.finditer(r"require\(\s*['\"]([^'\"]+)['\"]\s*\)", text):
                name = m.group(1)
                if name.startswith('.') or name.startswith('/') or name.startswith('node:'):
                    continue
                top = name.split('/')[0] if not name.startswith('@') else '/'.join(name.split('/')[:2])
                if top not in BUILTIN:
                    wanted.add((top, js.relative_to(root).as_posix()))

        for top, where in sorted(wanted):
            if not (root / 'node_modules' / top).exists():
                problems.append(f"'{top}' moduli yo‘q — {where} uni talab qiladi")

        # And the declared dependencies must be installed too.
        try:
            deps = json.loads((root / 'package.json').read_text()).get('dependencies') or {}
        except Exception:
            deps = {}
        for dep in deps:
            if not (root / 'node_modules' / dep).exists():
                problems.append(f"package.json '{dep}' ni talab qiladi, lekin u qadoqlanmagan")

    print(f'  {len(files)} fayl asar ichida')
    if problems:
        print('\n  ✗ QADOQ ISHGA TUSHMAYDI:')
        for p in problems:
            print(f'    - {p}')
        return 1
    print('  ✓ hamma modul joyida — qadoq ishga tushadi')
    return 0


if __name__ == '__main__':
    sys.exit(main())
