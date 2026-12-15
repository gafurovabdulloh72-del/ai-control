#!/usr/bin/env python3
"""Build an UPDATE package for AI Suhbat: it ships one file (app.asar) straight into the
installed bundle's Resources folder, then re-signs the bundle.

The first attempt at this was a payload-free package — macOS Installer rejected it. This reuses
the XAR/BOM/cpio writer that already produced installable packages for the Jarvis Mac app, so the
container has every part the installer expects: Distribution, PackageInfo with a real <payload>
count, a Bom, a Payload and Scripts.
"""
import os, sys, shutil, tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib.util
spec = importlib.util.spec_from_file_location('proven', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'mkpkg_proven.py'))
proven = importlib.util.module_from_spec(spec)
spec.loader.exec_module(proven)

APP = 'AI Suhbat.app'
RESOURCES = f'/Applications/{APP}/Contents/Resources'

PREINSTALL = r'''#!/bin/sh
# Quit AI Suhbat BEFORE the installer touches its bundle.
#
# This is the fix for "every update I have to switch the permission off and on again".
# The signature itself was already stable (a self-signed certificate keeps the designated
# requirement identical across builds — verified on this Mac). The problem was the live
# process: the payload replaces app.asar and the postinstall re-signs the bundle while the
# app is still running, and macOS invalidates a running process whose bundle changed
# underneath it. TCC then stops honouring the grant for that process, and on macOS 26 the
# only way back is re-granting by hand.
#
# Quitting first means the bundle is modified while nothing is executing from it, and the
# relaunch at the end of postinstall starts a process whose signature macOS has never seen
# broken.
set -u
LOG="/tmp/ai-suhbat-update.log"
echo "=== preinstall {VERSION} $(date) ===" >>"$LOG" 2>&1

# Ask politely first so an open conversation is not cut off mid-sentence.
osascript -e 'tell application "AI Suhbat" to quit' >>"$LOG" 2>&1 || true

i=0
while [ $i -lt 20 ]; do
  pgrep -x "AI Suhbat" >/dev/null 2>&1 || break
  sleep 0.5
  i=$((i + 1))
done

if pgrep -x "AI Suhbat" >/dev/null 2>&1; then
  echo "hali ishlayapti — to'xtatilyapti" >>"$LOG"
  pkill -x "AI Suhbat" >>"$LOG" 2>&1 || true
  sleep 1
  pkill -9 -x "AI Suhbat" >>"$LOG" 2>&1 || true
fi
# Helper processes keep the bundle mapped too.
pkill -f "/Applications/{APPNAME}/Contents/" >>"$LOG" 2>&1 || true
sleep 1
echo "yopildi" >>"$LOG"
exit 0
'''

POSTINSTALL = r'''#!/bin/sh
# AI Suhbat {VERSION} — the installer has already dropped the new app.asar into Resources.
# All that is left is to re-seal the bundle, because replacing a resource invalidates the
# signature and Apple Silicon refuses to launch an app whose seal is broken.
set -u
APP="/Applications/{APPNAME}"
IDENT="{IDENT}"
LOG="/tmp/ai-suhbat-update.log"

echo "=== AI Suhbat {VERSION} $(date) ===" >>"$LOG" 2>&1

if [ ! -d "$APP" ]; then
  echo "ilova topilmadi: $APP" >>"$LOG"
  osascript -e 'display dialog "AI Suhbat /Applications papkasida topilmadi." buttons {"OK"} default button 1' >/dev/null 2>&1
  exit 0
fi

ls -l "$APP/Contents/Resources/app.asar" >>"$LOG" 2>&1 || true

xattr -cr "$APP" >>"$LOG" 2>&1 || true

# Why this app is signed with a certificate instead of ad-hoc.
#
# An ad-hoc signature gives the bundle no stable identity: its designated requirement is
# literally `cdhash H"..."`, the hash of the contents. Replacing app.asar changes that hash,
# so after every update macOS no longer recognises the app as the one it granted Screen
# Recording to. The switch in System Settings keeps showing "on" — it now refers to a build
# that no longer exists — and the app is prompted for permission again, forever.
#
# Signing with a certificate replaces that with
#     identifier "uz.abdulloh.aisuhbat" and certificate leaf = H"<cert>"
# which does not change when the app's contents do, so the grants survive every update.
# Verified on this Mac: signing a copy twice with different contents produced an identical
# requirement, while the ad-hoc one changed.
#
# The certificate is self-signed and lives in a keychain of its own, created once and reused
# by every later update. It is not a secret worth protecting: it can only be used to sign
# this one app, which anything running as root could do anyway. Its password is here so that
# the install never stops to ask for one.
SUPPORT="/Library/Application Support/AI Suhbat"
KC="$SUPPORT/imzo.keychain-db"
KCPW="aisuhbat-imzo"
CERT="AI Suhbat Imzo"

mkdir -p "$SUPPORT" >>"$LOG" 2>&1 || true

if [ ! -f "$KC" ]; then
  echo "sertifikat yaratilmoqda" >>"$LOG"
  T=$(mktemp -d)
  cat > "$T/ext.cnf" <<EOF
[req]
distinguished_name=dn
x509_extensions=v3
prompt=no
[dn]
CN=$CERT
[v3]
basicConstraints=critical,CA:false
keyUsage=critical,digitalSignature
extendedKeyUsage=critical,codeSigning
EOF
  # An empty PKCS#12 password is rejected by `security import` ("MAC verification failed"),
  # so the bundle gets a real one.
  openssl req -x509 -newkey rsa:2048 -nodes -days 7300 \
    -keyout "$T/k.pem" -out "$T/c.pem" -config "$T/ext.cnf" >>"$LOG" 2>&1 \
  && openssl pkcs12 -export -inkey "$T/k.pem" -in "$T/c.pem" -out "$T/i.p12" \
    -passout pass:p12pw -name "$CERT" >>"$LOG" 2>&1 \
  && security create-keychain -p "$KCPW" "$KC" >>"$LOG" 2>&1 \
  && security import "$T/i.p12" -k "$KC" -P p12pw -A -T /usr/bin/codesign >>"$LOG" 2>&1 \
  && security set-key-partition-list -S apple-tool:,apple: -s -k "$KCPW" "$KC" >>"$LOG" 2>&1 \
  || echo "sertifikat yaratilmadi" >>"$LOG"
  rm -rf "$T"
fi

SIGNED=""
if [ -f "$KC" ]; then
  security unlock-keychain -p "$KCPW" "$KC" >>"$LOG" 2>&1
  # `security find-identity` reports 0 identities for a self-signed certificate because it
  # is not trusted, yet codesign signs with it happily — so try the signature and judge by
  # the result, never by that listing.
  if codesign --force --deep --identifier "$IDENT" --keychain "$KC" --sign "$CERT" "$APP" >>"$LOG" 2>&1 \
     && codesign --verify --deep --strict "$APP" >>"$LOG" 2>&1; then
    SIGNED="sertifikat"
  else
    echo "sertifikat bilan imzolanmadi — ad-hoc'ga qaytilyapti" >>"$LOG"
  fi
fi

# Fall back to the old behaviour rather than leaving an unsigned bundle: a broken seal means
# the app will not launch at all, which is far worse than losing a permission.
if [ -z "$SIGNED" ]; then
  codesign --force --deep --identifier "$IDENT" --sign - "$APP" >>"$LOG" 2>&1 \
    || codesign --force --identifier "$IDENT" --sign - "$APP" >>"$LOG" 2>&1 \
    || echo "codesign ishlamadi" >>"$LOG"
  SIGNED="ad-hoc"
fi

echo "imzo: $SIGNED" >>"$LOG"
codesign --verify --deep "$APP" >>"$LOG" 2>&1 && echo "imzo OK" >>"$LOG"
codesign -d -r - "$APP" >>"$LOG" 2>&1 || true

LSR="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
[ -x "$LSR" ] && "$LSR" -f "$APP" >>"$LOG" 2>&1

# Start it again for him. postinstall runs as root, so hand the launch to the logged-in
# user's session — otherwise the app would come up owned by root with none of his settings.
UID_NOW=$(stat -f "%u" /dev/console 2>/dev/null || echo "")
if [ -n "$UID_NOW" ] && [ "$UID_NOW" != "0" ]; then
  launchctl asuser "$UID_NOW" open -a "$APP" >>"$LOG" 2>&1 || true
  echo "qayta ishga tushirildi (uid $UID_NOW)" >>"$LOG"
fi

echo "tugadi" >>"$LOG"
exit 0
'''

# DIQQAT: <meta charset> SHART. Installer.app HTML'ni UTF-8 deb o'zi topmaydi —
# usiz "o‘ng" ekranda "oâ€˜ng" bo'lib chiqadi (egasi buni 1.15.0 o'rnatuvchisida ko'rdi).
HEAD = '<html><head><meta charset="utf-8"></head>' \
       '<body style="font-family:-apple-system;padding:18px;color:#222">'

WELCOME = HEAD + '''
<h2>AI Suhbat {VERSION}</h2>
<p>{TITLE}</p>
<p>Bu yangilanish ilovaning ichki qismini almashtiradi. <b>Xotirangiz, sozlamalaringiz va
suhbat tarixingiz saqlanadi.</b></p>
</body></html>'''

CONCLUSION = HEAD + '''
<h2>Tayyor</h2>
<p>AI Suhbat yangilandi. Ilovani oching va yuqori o‘ngdagi <b>Kompyuterim</b> tugmasidan
Jarvis rejimini yoqing.</p>
</body></html>'''


def build(asar_path, out_path, version, title, identifier='uz.abdulloh.aisuhbat.update'):
    staging = tempfile.mkdtemp(prefix='suhbat-payload-')
    try:
        shutil.copy2(asar_path, os.path.join(staging, 'app.asar'))
        os.chmod(os.path.join(staging, 'app.asar'), 0o644)

        print('  BOM…', flush=True)
        bom, nfiles, kbytes = proven.build_bom(staging, only='app.asar')
        print(f'    {nfiles} yo‘l, {kbytes} KB')
        print('  Payload…', flush=True)
        payload = proven.gz(proven.cpio_odc(staging, only='app.asar'))
        print(f'    {len(payload)//1024} KB')

        scripts_dir = tempfile.mkdtemp(prefix='suhbat-scripts-')
        for name, body in (('preinstall', PREINSTALL), ('postinstall', POSTINSTALL)):
            sp = os.path.join(scripts_dir, name)
            with open(sp, 'w') as f:
                f.write(body.replace('{VERSION}', version)
                            .replace('{APPNAME}', APP)
                            .replace('{IDENT}', 'uz.abdulloh.aisuhbat'))
            os.chmod(sp, 0o755)
        scripts = proven.gz(proven.cpio_odc(scripts_dir))

        esc = proven.escape
        pkg_info = f'''<?xml version="1.0" encoding="utf-8"?>
<pkg-info format-version="2" identifier="{identifier}" version="{version}" install-location="{esc(RESOURCES)}" auth="root" relocatable="false" overwrite-permissions="true" followSymLinks="false">
    <payload installKBytes="{kbytes}" numberOfFiles="{nfiles}"/>
    <scripts>
        <preinstall file="preinstall"/>
        <postinstall file="postinstall"/>
    </scripts>
</pkg-info>
'''.encode()

        comp_name = identifier + '.pkg'
        # <domains> ATAYLAB YO'Q (1.47.1): enable_anywhere="false" + rootVolumeOnly
        # kombinatsiyasi egasining Mac'ida "You cannot install ... in this location.
        # The installer does not allow its software to be installed here" berdi —
        # "Install for all users" tanlanganda ham. Element umuman bo'lmasa macOS
        # standarti enable_anywhere=true, enable_localSystem=true (kengroq ruxsat),
        # options'dagi rootVolumeOnly esa baribir faqat tizim diskini qoldiradi —
        # productbuild'ning odatiy chiqishi ham aynan shunday.
        dist = f'''<?xml version="1.0" encoding="utf-8"?>
<installer-gui-script minSpecVersion="1">
    <title>AI Suhbat {esc(version)} yangilanishi</title>
    <organization>uz.abdulloh</organization>
    <allowed-os-versions><os-version min="11.0"/></allowed-os-versions>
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

        x = proven.XarBuilder()
        x.add_file(None, 'Distribution', dist, compress=True)
        res = x.add_dir(None, 'Resources')
        def esc_html(t):
            return (str(t).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;'))
        welcome = WELCOME.replace('{VERSION}', version).replace('{TITLE}', esc_html(title))
        x.add_file(res, 'welcome.html', welcome.encode('utf-8'), compress=True)
        x.add_file(res, 'conclusion.html', CONCLUSION.encode('utf-8'), compress=True)
        comp = x.add_dir(None, comp_name)
        x.add_file(comp, 'PackageInfo', pkg_info, compress=True)
        x.add_file(comp, 'Bom', bom, compress=True)
        x.add_file(comp, 'Payload', payload, compress=False)
        x.add_file(comp, 'Scripts', scripts, compress=False)
        size = x.write(out_path)
        print(f'  ✓ {out_path} — {size/1e6:.2f} MB')
        return out_path
    finally:
        shutil.rmtree(staging, ignore_errors=True)


if __name__ == '__main__':
    build(sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4])
