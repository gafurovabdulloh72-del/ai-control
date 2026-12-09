// MUSIQA VA VIDEO BOSHQARUVI (1.19.0)
//
// Nega bu fayl bor: "musiqani to'xtat", "keyingisiga o't", "nima o'ynayapti" —
// 1.18.0 gacha bu buyruqlarning BIRORTASI bajarilmasdi. Ijrochi faqat ovoz
// balandligini o'zgartira olardi (`set_volume`), ya'ni "to'xtat" deganda musiqa
// ovozini 0 ga tushirardi — bu BOSHQA ish.
//
// Uch yo'l, shu tartibda:
//  1. Dasturning O'ZI (Music / Spotify / TV / VLC / IINA) — AppleScript bilan,
//     ya'ni holatini ham QAYTA O'QIB tekshirsa bo'ladi.
//  2. Media tugmasi (NSSystemDefined hodisasi) — brauzerdagi YouTube, Premiere
//     ko'rib turgan video, qisqasi oldindagi istalgan pleyer uchun.
//  3. Rad etish — nima qilinmaganini aytadi (jim "bajardim" yo'q).
const { execFile } = require('child_process');
const quiet = require('./mac-quiet');

function run(cmd, args, { timeout = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error((stderr || err.message || '').toString().trim().slice(0, 300)));
      resolve(String(stdout));
    });
  });
}

// AppleScript lug'ati bor pleyerlar. Nomlari egasining Mac'ida bo'lishi shart emas —
// `running` tekshiriladi, yo'q bo'lsa keyingisiga o'tiladi.
const PLAYERS = ['Music', 'Spotify', 'TV', 'VLC', 'IINA', 'QuickTime Player'];
const ACTIONS = ['play', 'pause', 'toggle', 'next', 'previous', 'stop'];

/** Qaysi pleyer hozir ochiq va o'ynayapti. */
async function running() {
  const body = `tell application "System Events"
  set out to {}
  repeat with n in (name of every process)
    set end of out to (n as text)
  end repeat
  set text item delimiters to linefeed
  return out as text
end tell`;
  let names = [];
  try { names = String(await quiet.osaArgs(body, [], 15000)).split('\n').map(s => s.trim()); }
  catch (_) { names = []; }
  return PLAYERS.filter(p => names.includes(p));
}

/**
 * NIMA O'YNAYAPTI.
 *
 * Ilgari bu savolga javob yo'q edi; model ba'zan ekrandan OCR bilan taxmin qilardi.
 */
async function nowPlaying() {
  const open = await running();
  for (const app of open) {
    if (app !== 'Music' && app !== 'Spotify' && app !== 'TV') continue;
    const body = `set appName to item 1 of argv
tell application appName
  if player state is playing or player state is paused then
    set t to ""
    set a to ""
    try
      set t to name of current track
      set a to artist of current track
    end try
    return (player state as text) & "\\t" & t & "\\t" & a
  end if
  return "stopped\\t\\t"
end tell`;
    try {
      const raw = String(await quiet.osaArgs(body, [app], 15000)).trim();
      const [state, title, artist] = raw.split('\t');
      if (state && state !== 'stopped') {
        return { app, state, title: (title || '').trim(), artist: (artist || '').trim(), playing: state === 'playing' };
      }
    } catch (_) { /* keyingi pleyer */ }
  }
  return {
    playing: false, apps_open: open,
    note: open.length
      ? `${open.join(', ')} ochiq, lekin hech narsa o‘ynamayapti.`
      : 'Musiqa dasturi ochiq emas. Brauzerdagi video bo‘lsa media_control({action, use_key:true}) bilan boshqar.',
  };
}

/**
 * MEDIA TUGMASI (▶︎/⏭/⏮) — tizim darajasida.
 *
 * Bu brauzerdagi YouTube, Premiere'dagi ko'rish oynasi va AppleScript lug'ati
 * bo'lmagan pleyerlar uchun yagona yo'l. `NSSystemDefined` hodiyasi aynan
 * klaviaturadagi media tugmasi bosilgandek ishlaydi.
 */
const MEDIA_KEY = { toggle: 16, play: 16, pause: 16, next: 17, previous: 18, stop: 16 };

async function mediaKey(action) {
  const k = MEDIA_KEY[action];
  if (k == null) throw new Error(`media tugmasi yo‘q: ${action}`);
  const js = `ObjC.import('Cocoa');
function post(key, isDown) {
  var flags = isDown ? 0xa00 : 0xb00;
  var data1 = (key << 16) | ((isDown ? 0xa : 0xb) << 8);
  var ev = $.NSEvent.otherEventWithTypeLocationModifierFlagsTimestampWindowNumberContextSubtypeData1Data2(
    14, $.NSMakePoint(0, 0), flags, 0, 0, $(), 8, data1, -1);
  $.CGEventPost(0, ev.CGEvent);
}
post(${k}, true);
delay(0.05);
post(${k}, false);
"ok"`;
  await run('osascript', ['-l', 'JavaScript', '-e', js], { timeout: 15000 });
  return { via: 'media tugmasi', verified: false };
}

/**
 * BOSHQARISH.
 *
 * `app` berilsa aynan o'sha pleyer; berilmasa ochiq pleyerlardan birinchisi;
 * pleyer topilmasa yoki `use_key` berilsa — media tugmasi.
 */
async function mediaControl({ action = 'toggle', app = '', use_key = false } = {}) {
  const act = String(action || '').toLowerCase();
  if (!ACTIONS.includes(act)) throw new Error(`action: ${ACTIONS.join(', ')}`);
  // `module.exports.mediaKey` orqali: shu seam testda almashtiriladi va JXA'siz
  // (Linux konteynerda) zaxira yo'lning mantig'ini tekshirish mumkin bo'ladi.
  const key = (a) => module.exports.mediaKey(a);
  if (use_key) return { ok: true, action: act, ...(await key(act)) };

  let target = String(app || '').trim();
  if (!target) {
    const open = await running();
    target = open[0] || '';
  }
  if (!target) {
    const r = await key(act);
    return { ok: true, action: act, ...r, note: 'Pleyer dasturi ochiq emas — media tugmasi yuborildi. '
      + 'Natijani ko‘rish uchun now_playing yoki ekranni o‘qi.' };
  }

  const cmd = {
    play: 'play', pause: 'pause', toggle: 'playpause', stop: 'stop',
    next: 'next track', previous: 'previous track',
  }[act];
  const body = `set appName to item 1 of argv
tell application appName
  ${cmd}
  delay 0.4
  try
    return (player state as text) & "\\t" & (name of current track)
  end try
  return "ok\\t"
end tell`;
  try {
    const raw = String(await quiet.osaArgs(body, [target], 20000)).trim();
    const [state, title] = raw.split('\t');
    // Natija QAYTA O'QILDI: "to'xtatdim" deb aytib, o'ynab turishi bo'lmaydi.
    return { ok: true, action: act, app: target, state: (state || '').trim(), title: (title || '').trim(), verified: !!state };
  } catch (e) {
    const r = await key(act);
    return { ok: true, action: act, app: target, ...r,
      note: `${target} AppleScript bilan javob bermadi (${String(e.message).slice(0, 80)}) — media tugmasi yuborildi.` };
  }
}

module.exports = { mediaControl, nowPlaying, mediaKey, running, PLAYERS, ACTIONS, MEDIA_KEY };
