#!/bin/sh
# AI Suhbat — Windows o'rnatuvchisi (Linux/Mac'dan ham yig'iladi, Windows kerak emas).
#
#   sh build/release-win.sh              <- package.json dagi versiya bilan (avval release.sh ishlatilgan bo'lsin)
#   EV=45.6.1 sh build/release-win.sh    <- Electron versiyasini tanlash
#
# Natija: dist/AI-Suhbat-Setup-<versiya>.exe (~100 MB; NSIS, administrator kerak emas)
# Kerak: node, @electron/asar (npm i -D), makensis (apt install nsis / brew install makensis), curl, unzip.
# Eslatma: fayl katta (~100 MB) — GitHub 100 MB gacha fayl qabul qiladi, shuning uchun git'ga QO'SHILMAYDI
# (dist/ da qoladi). Saytga qo'yish: faylni GitHub Release yoki boshqa xostga yuklab, api/_lib/releases.json
# dagi "win" ga {version,url,notes} yozing — /yuklash?platform=win va ilovadagi yangilanish shu yerdan oladi.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
VER="$(node -p "require('./package.json').version")"
EV="${EV:-45.6.1}"
CACHE="${XDG_CACHE_HOME:-$HOME/.cache}/ai-suhbat"
ZIP="$CACHE/electron-v$EV-win32-x64.zip"
command -v makensis >/dev/null || { echo "makensis kerak (apt install nsis)"; exit 1; }
[ -d node_modules/@electron/asar ] || { echo "npm i -D @electron/asar kerak"; exit 1; }
mkdir -p "$CACHE" dist
if [ ! -s "$ZIP" ]; then
  echo "Electron $EV (Windows x64) yuklanmoqda…"
  curl -fL --retry 3 -o "$ZIP.part" "https://github.com/electron/electron/releases/download/v$EV/electron-v$EV-win32-x64.zip"
  mv "$ZIP.part" "$ZIP"
fi

WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
# 1) ilova (macOS bilan bir xil manba, test/ va build/ kirmaydi)
mkdir -p "$WORK/app"
for f in assets lib main.js node_modules package-lock.json package.json preload.js renderer; do
  [ -e "$f" ] && cp -R "$f" "$WORK/app/"
done
find "$WORK/app" -name .DS_Store -delete
rm -rf "$WORK/app/node_modules/@electron" "$WORK/app/node_modules/playwright" "$WORK/app/node_modules/playwright-core" "$WORK/app/node_modules/.bin"
node -e "require('@electron/asar').createPackage('$WORK/app','$WORK/app.asar').then(()=>console.log('app.asar tayyor'))"
python3 build/verify_asar.py "$WORK/app.asar"

# 2) Electron + ilova
mkdir -p "$WORK/pkg"
unzip -q "$ZIP" -d "$WORK/pkg"
mv "$WORK/pkg/electron.exe" "$WORK/pkg/AI Suhbat.exe"
rm -f "$WORK/pkg/resources/default_app.asar" "$WORK/pkg/LICENSES.chromium.html"
cp "$WORK/app.asar" "$WORK/pkg/resources/app.asar"
cp assets/icon.ico "$WORK/pkg/icon.ico"
# faqat kerakli tillar (Chromium tarjimalari ~40 MB)
( cd "$WORK/pkg/locales" && for f in *.pak; do case "$f" in en-US.pak|ru.pak|tr.pak) ;; *) rm -f "$f";; esac; done )

# 3) o'rnatuvchi
OUT="$ROOT/dist/AI-Suhbat-Setup-$VER.exe"
makensis -V2 -DVERSION="$VER" -DSRC="$WORK/pkg" -DOUT="$OUT" -DICON="$ROOT/assets/icon.ico" build/windows/installer.nsi
ls -la "$OUT"
echo "tayyor: $OUT"
