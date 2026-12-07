#!/bin/sh
# AI Suhbat — bitta buyruq bilan yangilanish qadog'i.
#
#   sh build/release.sh 1.13.0 "Sarlavha"
#
# Qiladi: package.json versiyasini qo'yadi, testlarni yuguradi, test/ siz staging nusxa oladi,
# app.asar yig'adi, verify_asar.py bilan tekshiradi, .pkg va manba zip ni dist/ ga yozadi.
# Kerak: node, python3, npm i (msedge-tts), npm i -D @electron/asar playwright
set -e
VER="$1"; TITLE="${2:-AI Suhbat $1}"
[ -n "$VER" ] || { echo "versiya kerak: sh build/release.sh 1.13.0 \"Sarlavha\""; exit 1; }
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
[ -d node_modules/@electron/asar ] || { echo "npm i -D @electron/asar kerak"; exit 1; }
[ -d node_modules/msedge-tts ] || { echo "npm i kerak (msedge-tts yo'q)"; exit 1; }

# 1. versiya
node -e "const fs=require('fs');const p=JSON.parse(fs.readFileSync('package.json'));p.version='$VER';fs.writeFileSync('package.json',JSON.stringify(p,null,2)+'\n')"
echo "versiya: $VER"

# 2. testlar (Playwright bo'lsa UI testi ham)
export PW="${PW:-$ROOT/node_modules}"
FAIL=0
for t in test/*.test.js; do
  if ! node "$t" >/tmp/ai-suhbat-test.log 2>&1; then echo "TEST FAIL: $t"; tail -5 /tmp/ai-suhbat-test.log; FAIL=1; else tail -1 /tmp/ai-suhbat-test.log | sed "s|^|$t: |"; fi
done
[ "$FAIL" = 0 ] || { echo "testlar o'tmadi — qadoq yig'ilmaydi"; exit 1; }

# 3. staging (test/ va build/ kirmaydi; node_modules KIRADI)
STAGE="$(mktemp -d)"; mkdir -p "$STAGE/app"
for f in assets lib main.js node_modules package-lock.json package.json preload.js renderer; do
  [ -e "$f" ] && cp -R "$f" "$STAGE/app/"
done
find "$STAGE/app" -name .DS_Store -delete
# dev-only paketlar qadoqqa kerak emas
rm -rf "$STAGE/app/node_modules/@electron" "$STAGE/app/node_modules/playwright" "$STAGE/app/node_modules/playwright-core" "$STAGE/app/node_modules/.bin"

# 4. asar + tekshiruv
mkdir -p dist
node -e "require('@electron/asar').createPackage('$STAGE/app','dist/app.asar').then(()=>console.log('app.asar tayyor'))"
rm -rf "$STAGE"
python3 build/verify_asar.py dist/app.asar

# 5. pkg
python3 build/mkpkg-update.py "$ROOT/dist/app.asar" "$ROOT/dist/AI-Suhbat-$VER.pkg" "$VER" "$TITLE"

# 6. manba zip (node_modules siz)
rm -f "dist/ai-suhbat-manba-$VER.zip"
( cd "$ROOT/.." && zip -qr "$ROOT/dist/ai-suhbat-manba-$VER.zip" "$(basename "$ROOT")" -x "*/node_modules/*" "*/dist/*" "*/.git/*" "*.DS_Store" )
ls -la dist/AI-Suhbat-$VER.pkg dist/ai-suhbat-manba-$VER.zip
echo "tayyor: dist/AI-Suhbat-$VER.pkg — Desktop'ga ko'chiring, eskisini _eski-qadoqlar/ ga"
