// macOS privacy permissions (TCC). The hard-won lesson from the Jarvis Mac build:
// TCC keys a grant to the app's code signature, so every unsigned rebuild LOSES the grants and
// System Settings keeps showing them as ON while the app sees "denied". The installer therefore
// signs with a FIXED --identifier and resets the stale rows; here we only probe honestly.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const ocr = require('./mac-ocr');

// Two overlapping captures used to pick the same name, and the first one to finish deleted
// the other's file mid-read. Name every temp file uniquely.
function tmpTag() { return `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; }

const HOME = os.homedir();

function run(cmd, args, timeout = 6000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: String(stdout || ''), err: String((stderr || (err && err.message)) || '') });
    });
  });
}

// Full Disk Access: can we read a file only FDA unlocks?
async function probeFullDisk() {
  const probe = path.join(HOME, 'Library/Messages/chat.db');
  try {
    const fd = fs.openSync(probe, 'r');
    fs.closeSync(fd);
    return { granted: true, detail: 'Xabarlar bazasi o‘qildi' };
  } catch (e) {
    if (!fs.existsSync(path.dirname(probe))) return { granted: false, detail: 'Xabarlar papkasi yo‘q — baribir ruxsat kerak' };
    return { granted: false, detail: 'Ruxsat yo‘q (chat.db o‘qilmadi)' };
  }
}

// Accessibility: needed to type and to read other apps' windows.
async function probeAccessibility() {
  const r = await run('osascript', ['-e', 'tell application "System Events" to return name of first application process whose frontmost is true']);
  if (r.ok && r.out.trim()) return { granted: true, detail: 'Oldindagi dastur o‘qildi: ' + r.out.trim() };
  return { granted: false, detail: (r.err || '').slice(0, 160) || 'System Events javob bermadi' };
}

// Screen recording.
//
// Verified on the actual Mac (macOS 26), after three wrong attempts:
//   - Asking System Events for a window title tests ACCESSIBILITY, not this grant.
//   - $.CGPreflightScreenCaptureAccess and $.CGRequestScreenCaptureAccess are `undefined`
//     in the JXA bridge, so neither can be used to check or to ask.
//   - ObjC.deepUnwrap($.CGWindowListCopyWindowInfo(...)) returns nothing usable, so the
//     "are other apps' window names visible" test cannot be run from here either.
//   - macOS 26 has no ~/Library/Application Support/com.apple.TCC/TCC.db to read.
//
// So the check is the capability itself: capture the screen and read it. With the grant,
// text comes back (78 lines, on his desktop). Without it, the capture holds the wallpaper
// and nothing else. That answer cannot be wrong, and it is precisely the thing the feature
// needs to work.
// Capturing the screen and running Vision OCR takes a second or two. The panel re-renders
// on every open and after every button, so that cost was being paid over and over and the
// window simply froze. Hold the answer briefly; "Qayta tekshirish" passes force.
let screenProbeCache = null;
const SCREEN_PROBE_TTL = 30000;

async function probeScreen({ force = false } = {}) {
  if (!force && screenProbeCache && Date.now() - screenProbeCache.at < SCREEN_PROBE_TTL) {
    return screenProbeCache.value;
  }
  const value = await probeScreenNow();
  // Never cache "could not tell" — that is the state worth re-checking.
  if (value.granted !== 'unknown') screenProbeCache = { at: Date.now(), value };
  else screenProbeCache = null;
  return value;
}

/** Forget the cached answer — call after anything that could change the grant. */
function invalidateScreenProbe() { screenProbeCache = null; }

async function probeScreenNow() {
  const r = await ocr.screenHasText({ maxWidth: 1512 });
  if (r.denied) {
    // macOS gives the same "could not create image from display" for a missing grant and
    // for a display it cannot read right now, so do not blame the permission outright.
    return {
      granted: false,
      detail: 'macOS ekran rasmini bermadi — ruxsat yo‘q yoki ekran o‘chiq. '
        + '“Ruxsat so‘rash”ni bosing.',
    };
  }
  if (r.error) {
    return { granted: 'unknown', detail: `Tekshirib bo‘lmadi: ${String(r.error).slice(0, 150)}` };
  }
  if (r.count >= 4) {
    return { granted: true, detail: `ekrandan ${r.count} qator o‘qildi` };
  }
  if (r.count > 0) {
    return {
      granted: 'unknown',
      detail: `Faqat ${r.count} qator o‘qildi — ekranda matn kammi? Bir dastur oynasini ochib qayta tekshiring.`,
    };
  }
  // Rasm OLINDI, lekin matn topilmadi. Bu ruxsat yo'qligini ISBOTLAMAYDI: ekranda
  // shunchaki matn bo'lmasligi mumkin (fon rasmi, to'liq ekran video, bo'sh ish stoli).
  // Ilgari bu holat "ruxsat ishlamayapti" deb ko'rsatilardi — egasiga yolg'on.
  return {
    granted: 'unknown',
    detail: 'Ekran rasmi olindi, lekin matn topilmadi — ekranda matn bo‘lmasligi mumkin. '
      + 'Biror dastur oynasini ochib qayta tekshiring.',
  };
}

/**
 * Ask macOS for the screen grant.
 *
 * macOS puts up its own dialog when a process attempts a capture and has no decision on
 * record for it, so the attempt IS the request — there is no API to call here
 * (CGRequestScreenCaptureAccess is undefined in this JXA bridge, verified on the Mac).
 *
 * This deliberately does NOT run `tccutil reset`. It resets a system privacy service, and
 * whether a bundle id really scopes it on macOS 26 is not something this code can check;
 * being wrong would strip the grant from every other app on the machine. Re-adding the app
 * by hand is a few seconds of the user's time and cannot damage anything.
 */
async function requestScreen() {
  // force: the whole point here is to detect a change, so a cached answer is worthless.
  if ((await probeScreen({ force: true })).granted === true) {
    return { ok: true, note: 'Ruxsat ishlayapti.' };
  }

  // The attempt is what raises macOS's dialog, when there is no decision on record.
  const f = path.join(os.tmpdir(), `suhbat-ask-${tmpTag()}.png`);
  await run('screencapture', ['-x', '-t', 'png', '-R', '0,0,16,16', f], 20000);
  try { fs.unlinkSync(f); } catch (_) {}
  await new Promise(r => setTimeout(r, 1500));

  if ((await probeScreen({ force: true })).granted === true) {
    return { ok: true, note: 'Ruxsat berildi.' };
  }

  await openPane('screen');
  return {
    ok: false,
    note: 'Sozlamalar ochildi. AI Suhbat yonidagi tugmani yoqing — allaqachon yoqilgan '
      + 'bo‘lsa, “−” bilan o‘chirib “+” bilan qayta qo‘shing (yangilangandan keyin eski '
      + 'ruxsat ishlamay qoladi). So‘ng “Qayta ishga tushirish”ni bosing.',
  };
}

// Automation (Apple Events) per target app.
async function probeAutomation(appName = 'Finder') {
  const r = await run('osascript', ['-e', `tell application "${appName}" to return name`]);
  if (r.ok) return { granted: true, detail: `${appName} javob berdi` };
  if (/-1743|not authori|Not authorized/i.test(r.err)) return { granted: false, detail: 'Ruxsat berilmagan' };
  return { granted: 'unknown', detail: (r.err || '').slice(0, 160) };
}

const PANES = {
  fullDisk: 'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles',
  accessibility: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
  screen: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
  automation: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Automation',
  reminders: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Reminders',
  calendars: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Calendars',
  contacts: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Contacts',
};

async function openPane(which) {
  const url = PANES[which];
  if (!url) return { ok: false, error: 'Noma‘lum bo‘lim' };
  await run('open', [url]);
  return { ok: true };
}

async function checkAll({ force = false } = {}) {
  if (process.platform !== 'darwin') {
    return { platform: process.platform, items: [], note: 'Ruxsatlar faqat macOS‘da tekshiriladi' };
  }
  const [fullDisk, accessibility, screen, automation] = await Promise.all([
    probeFullDisk(), probeAccessibility(), probeScreen({ force }), probeAutomation('Finder'),
  ]);
  return {
    platform: 'darwin',
    items: [
      { id: 'fullDisk', title: 'Diskka to‘liq kirish', why: 'Fayllarni o‘qish, xabarlar va pochta arxivi', ...fullDisk },
      { id: 'accessibility', title: 'Maxsus imkoniyatlar', why: 'Bosish, yozish, oynalar ichini o‘qish — dasturlarni sizdek ishlatish uchun shart', ...accessibility },
      { id: 'screen', title: 'Ekranni yozib olish', why: 'Ekranni o‘z ko‘zi bilan ko‘rish (nimani bosishni bilish uchun)', ...screen },
      { id: 'automation', title: 'Avtomatlashtirish', why: 'Boshqa dasturlarga buyruq berish', ...automation },
    ],
  };
}

// Signature identity matters: if this is not the fixed identifier the installer uses,
// every rebuild will silently lose the user's grants.
async function signatureInfo(appPath) {
  const r = await run('codesign', ['-dv', appPath || process.execPath], 8000);
  const text = r.out + r.err;
  const ident = (/^Identifier=(.+)$/m.exec(text) || [])[1] || '';
  const authority = (/^Authority=(.+)$/m.exec(text) || [])[1] || 'ad-hoc';
  return { identifier: ident.trim(), authority: authority.trim(), raw: text.slice(0, 600) };
}

module.exports = { checkAll, openPane, requestScreen, invalidateScreenProbe, probeFullDisk, probeAccessibility, probeScreen, probeAutomation, signatureInfo, PANES };
