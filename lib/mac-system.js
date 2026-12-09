// Qurilmani chuqurroq boshqarish: tizim holati, ovoz, qulf, oyna joylash, Shortcuts,
// buferxona tarixi. Sof qismlar (parse*, layoutBounds) macOS’siz ham tekshiriladi.
const { execFile } = require('child_process');

function run(cmd, args, { timeout = 15000, input = null } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile(cmd, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error((stderr || err.message || '').toString().trim().slice(0, 400)));
      resolve(String(stdout));
    });
    if (input != null) { child.stdin.write(input); child.stdin.end(); }
  });
}
const osa = (script, timeout = 20000) => run('osascript', ['-e', script], { timeout });
// Dastur nomi lotin bo'lmasa (“Telegram” emas, masalan “Яндекс”), nomni skript
// MATNIGA yopishtirish uni buzadi — osascript manbani eski Mac kodlashida o'qiydi.
// Shuning uchun nom argv orqali beriladi.
const osaArgs = (body, args = [], timeout = 25000) => run(
  'osascript',
  ['-e', `on run argv\n${body}\nend run`, ...args.map(a => String(a == null ? '' : a))],
  { timeout },
);
const q = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');

// ---------- sof yordamchilar ----------

/**
 * `pmset -g batt` → holat.
 * Eski kod faqat `charging: true/false` berardi, shuning uchun to'la batareyada
 * "100%, ZARYADLANMAYAPTI" degan g'alati javob chiqardi — holbuki u shunchaki TO'LA.
 * macOS to'la batareyada "AC attached; not charging" deydi (oxirida `;` yo'q, eski
 * regex ham shuning uchun yanglishardi). Endi holat to'rt xil bo'ladi va to'lagan
 * batareya uchun modelga izoh beriladi.
 */
function parseBattery(out) {
  const s = String(out || '');
  const m = s.match(/(\d{1,3})%/);
  if (!m) return { present: false };
  const src = (s.match(/Now drawing from '([^']+)'/) || [])[1] || '';
  const tail = (s.match(/\d+%;\s*([^\n]*)/) || [])[1] || '';   // oxirigacha: `;` shart emas
  const percent = Number(m[1]);
  const plugged = /AC/i.test(src);
  let state;
  if (/discharging/i.test(tail)) state = 'discharging';
  else if (/not charging/i.test(tail)) state = 'not_charging';
  else if (/charged|finishing charge/i.test(tail)) state = 'charged';
  else if (/charging/i.test(tail)) state = 'charging';
  else state = plugged ? 'not_charging' : 'discharging';
  const rem = (s.match(/(\d+:\d+) remaining/) || [])[1] || '';
  const o = {
    present: true, percent, state, plugged,
    charging: state === 'charging',
    source: plugged ? 'tarmoq' : (/Battery/i.test(src) ? 'batareya' : src || 'batareya'),
    remaining: rem && rem !== '0:00' ? rem : null,
  };
  if (plugged && percent >= 95 && state !== 'charging') {
    o.note = 'Batareya TO‘LA va quvvat manbaiga ulangan. “Zaryadlanmayapti” DEMA — to‘lgani uchun zaryadlanmaydi, bu normal.';
  }
  return o;
}

/**
 * `df -k <volume>` → { totalGB, usedGB, freeGB, usedPercent }.
 * DIQQAT: macOS 11 dan beri `/` muhrlangan TIZIM jildi — uning "Used" ustuni ~10 GB
 * ko'rsatadi, shuning uchun eski kod to'la diskni ham "6% ishlatilgan" deb aytardi.
 * Haqiqiy raqam `/System/Volumes/Data` da; `used` esa ustundan emas, total − avail
 * dan hisoblanadi (APFS'da ikkala jild bitta konteynerni bo'lishadi).
 */
function parseDisk(out) {
  const lines = String(out || '').split('\n').filter(Boolean);
  const line = lines[1] || '';
  const p = line.trim().split(/\s+/);
  const total = Number(p[1]) * 1024, avail = Number(p[3]) * 1024;
  if (!Number.isFinite(total) || !Number.isFinite(avail) || total <= 0) return null;
  const used = Math.max(0, total - avail);
  const gb = (b) => Math.round(b / 1e8) / 10;
  return { totalGB: gb(total), freeGB: gb(avail), usedGB: gb(used), usedPercent: Math.round(100 * used / total) };
}

/**
 * `vm_stat` + `sysctl hw.memsize` → XOTIRA (RAM).
 * Egasi "xotira" deb so'raganda ilovada javob yo'q edi va model o'rniga disk haqida
 * gapirib yuborardi. Apple "Memory Used" ni faol + band (wired) + siqilgan deb sanaydi.
 */
function parseMemory(vmstat, totalBytes) {
  const s = String(vmstat || '');
  const pageSize = Number((s.match(/page size of (\d+) bytes/) || [])[1]) || 4096;
  const pages = (label) => {
    const m = s.match(new RegExp(label + ':\\s+(\\d+)'));
    return m ? Number(m[1]) : 0;
  };
  const active = pages('Pages active');
  const wired = pages('Pages wired down');
  const compressed = pages('Pages occupied by compressor');
  const total = Number(totalBytes) || 0;
  if (!total) return null;
  const usedB = (active + wired + compressed) * pageSize;
  const gb = (b) => Math.round(b / 1e8) / 10;
  const usedPercent = Math.min(100, Math.round(100 * usedB / total));
  const o = { totalGB: gb(total), usedGB: gb(usedB), freeGB: gb(Math.max(0, total - usedB)), usedPercent };
  o.pressure = usedPercent >= 90 ? 'yuqori' : (usedPercent >= 75 ? 'o‘rtacha' : 'past');
  return o;
}

/** `uptime` → { text, days, load1 } — model xom satrni noto'g'ri o'qimasin. */
function parseUptime(out) {
  const s = String(out || '').trim().replace(/\s+/g, ' ');
  const d = Number((s.match(/up\s+(\d+)\s+day/) || [])[1] || 0);
  const hm = (s.match(/up\s+(?:\d+\s+days?,\s*)?(\d+):(\d+)/) || []);
  const mins = (s.match(/up\s+(\d+)\s+mins?/) || [])[1];
  const hours = hm.length ? Number(hm[1]) : (mins ? 0 : null);
  const load1 = Number((s.match(/load averages?:\s*([\d.]+)/) || [])[1]);
  const o = { text: s };
  if (d || hours !== null) o.days = d, o.hours = hours || 0;
  if (Number.isFinite(load1)) o.load1 = load1;
  return o;
}

/**
 * Wi-Fi nomi. DIQQAT: bu YAGONA dalil emas.
 * macOS 14 dan beri tarmoq NOMINI (SSID) faqat Joylashuv ruxsati bor dastur ko'radi;
 * ruxsat bo'lmasa `networksetup` ulangan holatda ham "You are not associated..." deydi.
 * Shuning uchun "ulangan/ulanmagan" degan xulosa `ifconfig` dan (status + IP) chiqariladi,
 * nomi esa qo'shimcha ma'lumot sifatida qo'shiladi. Avval shu sabab egasiga ulangan
 * turib "Wi-Fi ulanmagan" deyilgan.
 */
function parseWifi(out) {
  const s = String(out || '').trim();
  const m = s.match(/Current Wi-Fi Network:\s*(.+)$/i);
  if (m && m[1].trim()) return { connected: true, name: m[1].trim() };
  return { connected: false, name: null };
}

/** `networksetup -listallhardwareports` → Wi-Fi qaysi qurilmada. Har Mac'da `en0` emas. */
function parseWifiDevice(out) {
  const m = String(out || '').match(/Hardware Port:\s*Wi-?Fi\s*[\r\n]+Device:\s*(\w+)/i);
  return m ? m[1] : null;
}

/** `ifconfig en0` → haqiqatan ulanganmi: qatlam faol va IP olingan. */
function parseLink(out) {
  const s = String(out || '');
  const ip = (s.match(/\binet\s+(\d+\.\d+\.\d+\.\d+)/) || [])[1] || null;
  const active = /\bstatus:\s*active\b/i.test(s);
  return { active, ip, connected: !!(active && ip) };
}

/**
 * Oyna joylash: ekran (x0,y0,x1,y1) va n ta oyna → har biriga {l,t,r,b}.
 * layout: left-right | top-bottom | grid | left | right | top | bottom | full | center | thirds
 */
function layoutBounds(layout, n, screen) {
  const [x0, y0, x1, y1] = screen;
  const W = x1 - x0, H = y1 - y0;
  const R = (l, t, r, b) => ({ l: Math.round(x0 + l), t: Math.round(y0 + t), r: Math.round(x0 + r), b: Math.round(y0 + b) });
  const lay = String(layout || '').toLowerCase().replace(/[\s_]+/g, '-');
  n = Math.max(1, n | 0);
  if (lay === 'full' || lay === 'maximize') return Array.from({ length: n }, () => R(0, 0, W, H));
  if (lay === 'center') return Array.from({ length: n }, () => R(W * 0.15, H * 0.1, W * 0.85, H * 0.9));
  if (lay === 'left') return Array.from({ length: n }, () => R(0, 0, W / 2, H));
  if (lay === 'right') return Array.from({ length: n }, () => R(W / 2, 0, W, H));
  if (lay === 'top') return Array.from({ length: n }, () => R(0, 0, W, H / 2));
  if (lay === 'bottom') return Array.from({ length: n }, () => R(0, H / 2, W, H));
  if (lay === 'top-bottom') return Array.from({ length: n }, (_, i) => R(0, (H / n) * i, W, (H / n) * (i + 1)));
  if (lay === 'thirds') return Array.from({ length: n }, (_, i) => R((W / 3) * (i % 3), 0, (W / 3) * ((i % 3) + 1), H));
  if (lay === 'grid') {
    const cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols);
    return Array.from({ length: n }, (_, i) => R((W / cols) * (i % cols), (H / rows) * Math.floor(i / cols), (W / cols) * ((i % cols) + 1), (H / rows) * (Math.floor(i / cols) + 1)));
  }
  // left-right (standart): yonma-yon
  return Array.from({ length: n }, (_, i) => R((W / n) * i, 0, (W / n) * (i + 1), H));
}

// ---------- vositalar ----------

async function systemStatus() {
  const out = {};
  const job = async (k, f) => { try { out[k] = await f(); } catch (e) { out[k] = { error: String(e.message || e).slice(0, 120) }; } };
  await Promise.all([
    job('battery', async () => parseBattery(await run('pmset', ['-g', 'batt']))),
    // `/` emas — ma'lumot jildi: `/` muhrlangan tizim jildi, foizi yolg'on chiqadi.
    job('disk', async () => parseDisk(await run('df', ['-k', '/System/Volumes/Data'])
      .catch(() => run('df', ['-k', '/'])))),
    job('memory', async () => parseMemory(
      await run('vm_stat', [], { timeout: 8000 }),
      Number((await run('sysctl', ['-n', 'hw.memsize'], { timeout: 8000 })).trim()),
    )),
    job('wifi', async () => {
      const dev = parseWifiDevice(await run('networksetup', ['-listallhardwareports'], { timeout: 8000 }).catch(() => '')) || 'en0';
      const link = parseLink(await run('ifconfig', [dev], { timeout: 8000 }).catch(() => ''));
      let power = null;
      try { power = /:\s*On\b/i.test(await run('networksetup', ['-getairportpower', dev], { timeout: 8000 })); } catch (_) {}
      let name = null;
      try { name = parseWifi(await run('networksetup', ['-getairportnetwork', dev], { timeout: 8000 })).name; } catch (_) {}
      const out = { connected: link.connected, name, device: dev, ip: link.ip };
      if (power !== null) out.power = power;
      if (link.connected && !name) {
        out.note = 'Ulangan. Tarmoq NOMI ko‘rinmadi — macOS Joylashuv ruxsatisiz SSID bermaydi. '
          + '“Wi-Fi ulanmagan” DEMA.';
      }
      return out;
    }),
    job('volume', async () => {
      const r = (await osa('output volume of (get volume settings) & "," & output muted of (get volume settings)')).trim();
      const [v, m] = r.split(',');
      return { level: Number(v), muted: m === 'true' };
    }),
    job('front', async () => (await osa('tell application "System Events" to name of first application process whose frontmost is true')).trim()),
    job('uptime', async () => parseUptime(await run('uptime', []))),
  ]);
  return out;
}

async function setVolume({ level, mute } = {}) {
  if (mute === true) { await osa('set volume with output muted'); return { muted: true }; }
  if (mute === false && level == null) { await osa('set volume without output muted'); return { muted: false }; }
  const v = Math.max(0, Math.min(100, Math.round(Number(level))));
  if (!Number.isFinite(v)) throw new Error('level (0–100) yoki mute kerak');
  // Ovoz O'CHIRILGAN bo'lsa, balandlikni qo'yish yetmaydi — egasi baribir hech narsa
  // eshitmaydi, ilova esa "ovozni 50 ga qo'ydim" deb aytadi. Daraja berilganda
  // (va ataylab "o'chir" deyilmaganda) ovoz yoqiladi.
  const unmute = mute !== true && v > 0;
  await osa(`set volume output volume ${v}` + (unmute ? '\nset volume without output muted' : ''));
  const back = (await osa('output volume of (get volume settings) & "," & output muted of (get volume settings)')).trim();
  const [lvl, mut] = back.split(',');
  return { level: Number(lvl), muted: String(mut).trim() === 'true', asked: v };
}

async function lockScreen() {
  // ⌃⌘Q — macOS'ning HAQIQIY "Lock Screen" qisqartmasi: ekran darhol qulflanadi.
  // `pmset displaysleepnow` esa faqat ekranni o'chiradi va "parol so'ralsin" sozlamasi
  // o'chiq bo'lsa umuman qulflamaydi — ilova "qulfladim" deb yolg'on aytardi.
  try {
    await osa('tell application "System Events" to keystroke "q" using {command down, control down}', 10000);
    return { locked: true, how: 'qulf' };
  } catch (e) {
    await run('pmset', ['displaysleepnow']);
    return {
      locked: false, how: 'ekran o‘chdi',
      note: 'Qulflash qisqartmasi ishlamadi (Accessibility ruxsati?). Ekran o‘chirildi, '
        + 'lekin QULFLANGANIGA kafolat yo‘q — “qulfladim” deb qat’iy aytma.',
    };
  }
}

async function sleepMac() {
  await run('pmset', ['sleepnow']);
  return { sleeping: true };
}

async function setAppearance({ mode = 'toggle' } = {}) {
  const m = String(mode).toLowerCase();
  const val = m === 'dark' ? 'true' : m === 'light' ? 'false' : 'not dark mode';
  await osa(`tell application "System Events" to tell appearance preferences to set dark mode to ${val}`);
  const now = (await osa('tell application "System Events" to tell appearance preferences to get dark mode')).trim();
  return { dark: now === 'true' };
}

async function arrangeWindows({ layout = 'left-right', apps = [] } = {}) {
  const list = (Array.isArray(apps) ? apps : [apps]).map(a => String(a || '').trim()).filter(Boolean);
  if (!list.length) throw new Error('apps (dastur nomlari) kerak');
  const b = (await osa('tell application "Finder" to get bounds of window of desktop')).trim().split(/\s*,\s*/).map(Number);
  if (b.length !== 4 || b.some(n => !Number.isFinite(n))) throw new Error('Ekran o‘lchamini bilib bo‘lmadi');
  // menyu satri (~25px) ostidan boshlaymiz
  const screen = [b[0], b[1] + 25, b[2], b[3]];
  const boxes = layoutBounds(layout, list.length, screen);
  const done = [];
  const failed = [];
  for (let i = 0; i < list.length; i++) {
    const bx = boxes[i];
    try {
      // Oynani joylash uchun dasturni oldinga chiqarish SHART EMAS: AX pozitsiyani
      // fonda ham o'zgartiradi. Ilgari har dastur `activate` bo'lib, egasining ekrani
      // ko'z o'ngida sakrab ketardi.
      await osaArgs(`tell application "System Events" to tell application process (item 1 of argv)
  set position of window 1 to {${bx.l}, ${bx.t}}
  set size of window 1 to {${bx.r - bx.l}, ${bx.b - bx.t}}
end tell`, [list[i]], 25000);
      done.push(list[i]);
    } catch (e) { failed.push({ app: list[i], why: String(e.message).slice(0, 90) }); }
  }
  // Ilgari yiqilgan dasturlar ham `arranged` ro'yxatiga tushardi, shuning uchun ilova
  // "joyladim" deb aytardi-yu oyna joyida turardi. Endi yiqilganlar alohida.
  const r = { layout, arranged: done };
  if (failed.length) {
    r.failed = failed;
    r.note = done.length
      ? `${failed.map(f => f.app).join(', ')} joylanmadi — "hammasini joyladim" DEMA.`
      : 'Hech biri joylanmadi (dastur ochiq emas yoki oynasi yo‘q).';
  }
  return r;
}

async function runShortcut({ name, input } = {}) {
  if (!name) throw new Error('Shortcut nomi kerak');
  const args = ['run', String(name)];
  const r = await run('shortcuts', args, { timeout: 120000, input: input != null ? String(input) : null });
  return { ran: name, output: r.trim().slice(0, 2000) };
}

async function listShortcuts({ query } = {}) {
  const r = await run('shortcuts', ['list'], { timeout: 20000 });
  let items = r.split('\n').map(s => s.trim()).filter(Boolean);
  if (query) { const k = String(query).toLowerCase(); items = items.filter(s => s.toLowerCase().includes(k)); }
  const shown = items.slice(0, 60);
  const res = { count: shown.length, total: items.length, shortcuts: shown };
  if (items.length > shown.length) res.note = `Jami ${items.length} ta — bu yerda ${shown.length} tasi.`;
  return res;
}

async function openWith({ app, target } = {}) {
  if (!app || !target) throw new Error('app va target (fayl yoki URL) kerak');
  await run('open', ['-a', String(app), String(target)]);
  return { opened: target, with: app };
}

/**
 * Ekran yorqinligi.
 * Eski yo'l 107/113 (F14/F15) tugmalarini bosardi — zamonaviy MacBook'da bu tugmalar
 * yorqinlikni boshqarmaydi, shuning uchun ish "bajarildi" deb aytilardi-yu hech narsa
 * o'zgarmasdi. Endi avval tizimning o'z funksiyasi chaqiriladi (DisplayServices), natija
 * QAYTA O'QIB tekshiriladi; u ishlamasa eski tugma yo'liga tushadi va buni yashirmaydi.
 */
async function setBrightness({ level } = {}) {
  const v = Math.max(0, Math.min(100, Math.round(Number(level))));
  if (!Number.isFinite(v)) throw new Error('level (0–100) kerak');
  const target = (v / 100).toFixed(4);
  const direct = `ObjC.import('CoreGraphics');
var res = { ok: false, before: null, after: null };
try {
  var b = $.NSBundle.bundleWithPath('/System/Library/PrivateFrameworks/DisplayServices.framework');
  if (b) { b.load; }
  ObjC.bindFunction('DisplayServicesGetBrightness', ['int', ['unsigned int', 'float*']]);
  ObjC.bindFunction('DisplayServicesSetBrightness', ['int', ['unsigned int', 'float']]);
  var id = $.CGMainDisplayID();
  var p0 = Ref();
  if ($.DisplayServicesGetBrightness(id, p0) === 0) res.before = p0[0];
  if ($.DisplayServicesSetBrightness(id, ${target}) === 0) res.ok = true;
  var p1 = Ref();
  if ($.DisplayServicesGetBrightness(id, p1) === 0) res.after = p1[0];
} catch (e) { res.error = String(e); }
JSON.stringify(res)`;
  let r = null;
  try { r = JSON.parse(String(await run('osascript', ['-l', 'JavaScript', '-e', direct], { timeout: 20000 })).trim()); }
  catch (_) { r = null; }
  if (r && r.ok && typeof r.after === 'number' && Math.abs(r.after * 100 - v) <= 6) {
    return { level: Math.round(r.after * 100), asked: v, verified: true };
  }

  // Zaxira: tugmalar. Ishlashi kafolatlanmaydi — shuning uchun verified: false.
  const steps = Math.round(v / 100 * 16);
  const js = `ObjC.import('CoreGraphics');
function key(code){var d=$.CGEventCreateKeyboardEvent($(),code,true);$.CGEventPost(0,d);var u=$.CGEventCreateKeyboardEvent($(),code,false);$.CGEventPost(0,u);}
for(var i=0;i<16;i++){key(107);}
for(var j=0;j<${steps};j++){key(113);}
"ok"`;
  await run('osascript', ['-l', 'JavaScript', '-e', js], { timeout: 20000 });
  return {
    asked: v, verified: false,
    note: 'Yorqinlik tugmalar orqali yuborildi, lekin O‘ZGARGANINI TEKSHIRA OLMADIM. '
      + '“O‘zgartirdim” deb qat’iy aytma — egasidan so‘ra yoki boshqa yo‘l tut.',
  };
}

// ---------- buferxona tarixi ----------

// ---------- TIZIM KALITLARI (1.19.0) ----------
//
// Nega: "Wi-Fi'ni o'chir", "bluetooth'ni yoq", "bezovta qilmaslik rejimini yoq",
// "Mac uxlab qolmasin" — bularning birortasi ham 1.18.0 gacha qilinmasdi, ya'ni
// egasi har safar o'zi menyudan borardi. Har biri natijani QAYTA O'QIYDI:
// "yoqdim" deb aytib, o'chiq qolishi bu loyihada eng ko'p uchragan yolg'on.

const TOGGLES = ['wifi', 'bluetooth', 'dnd', 'night_shift', 'caffeinate', 'airdrop'];

/** `wifiDevice()` kabi: Wi-Fi qurilmasi har Mac'da en0 emas. */
async function wifiDev() {
  try { return parseWifiDevice(await run('networksetup', ['-listallhardwareports'], { timeout: 10000 })) || 'en0'; }
  catch (_) { return 'en0'; }
}

let caffeine = null;   // `caffeinate` jarayoni — ilova yopilsa o'zi tugaydi

async function systemToggle({ what = '', on = null } = {}) {
  const key = String(what || '').toLowerCase().replace(/[\s-]+/g, '_');
  if (!TOGGLES.includes(key)) throw new Error(`what: ${TOGGLES.join(', ')}`);
  const want = on === null || on === undefined ? null : !!on;

  if (key === 'wifi') {
    const dev = await wifiDev();
    let now = '';
    try { now = String(await run('networksetup', ['-getairportpower', dev], { timeout: 10000 })); } catch (_) {}
    const isOn = /\bOn\b/i.test(now);
    const target = want === null ? !isOn : want;
    await run('networksetup', ['-setairportpower', dev, target ? 'on' : 'off'], { timeout: 15000 });
    await new Promise(r => setTimeout(r, 1200));
    let after = '';
    try { after = String(await run('networksetup', ['-getairportpower', dev], { timeout: 10000 })); } catch (_) {}
    const nowOn = /\bOn\b/i.test(after);
    return { what: 'wifi', device: dev, on: nowOn, verified: nowOn === target,
      note: nowOn === target ? undefined : 'Qiymat o‘zgarmadi — "qildim" DEMA.' };
  }

  if (key === 'bluetooth') {
    // blueutil har Mac'da yo'q; shuning uchun avval u, keyin menyu yo'li.
    const target = want;
    try {
      const cur = String(await run('blueutil', ['-p'], { timeout: 8000 })).trim();
      const isOn = cur === '1';
      const to = target === null ? !isOn : target;
      await run('blueutil', ['-p', to ? '1' : '0'], { timeout: 12000 });
      const after = String(await run('blueutil', ['-p'], { timeout: 8000 })).trim() === '1';
      return { what: 'bluetooth', on: after, verified: after === to, via: 'blueutil' };
    } catch (_) {
      // Zaxira: Bluetooth sozlamasi panelini ochish. `activate` ATAYLAB yo'q —
      // fon rejimi qoidasi (1.15.0): ilova egasining ekranini sakratmaydi, `open`ning
      // o'zi kerakli oynani chiqaradi.
      try {
        await run('open', ['x-apple.systempreferences:com.apple.Bluetooth'], { timeout: 15000 });
        return { what: 'bluetooth', on: null, verified: false,
          note: 'blueutil o‘rnatilmagan — Bluetooth sozlamasi ochildi, kalitni bosish kerak. '
            + '"O‘chirdim" DEMA.' };
      } catch (e) { throw new Error(`Bluetooth’ni boshqarolmadim: ${e.message}`); }
    }
  }

  if (key === 'dnd') {
    // macOS 13+ da Focus faqat Shortcuts orqali ishonchli boshqariladi.
    const name = want === false ? 'Bezovta qilmaslikni o‘chirish' : 'Bezovta qilmaslikni yoqish';
    try {
      await run('shortcuts', ['run', want === false ? 'DND Off' : 'DND On'], { timeout: 20000 });
      return { what: 'dnd', on: want !== false, verified: false, via: 'Shortcuts' };
    } catch (_) {
      return { what: 'dnd', on: null, verified: false,
        note: `macOS’da Focus’ni to‘g‘ridan-to‘g‘ri o‘zgartirishga ruxsat yo‘q. `
          + `Yo‘l: Shortcuts’da "DND On"/"DND Off" qisqartmasini yaratish (bir marta), keyin shu vosita ishlaydi. `
          + `Hozircha "${name}" BAJARILMADI — egasiga shuni ayt.` };
    }
  }

  if (key === 'night_shift') {
    const to = want === null ? true : want;
    const js = `ObjC.import('CoreBrightness');
"ok"`;
    try { await run('osascript', ['-l', 'JavaScript', '-e', js], { timeout: 8000 }); } catch (_) {}
    return { what: 'night_shift', on: null, verified: false,
      note: 'Night Shift uchun ochiq tizim funksiyasi yo‘q. Yo‘l: Displays sozlamasi '
        + `(open_permission_settings emas — \`run_shell\` bilan "open x-apple.systempreferences:com.apple.Displays-Settings.extension"). `
        + `So‘ralgan holat: ${to ? 'yoqish' : 'o‘chirish'} — BAJARILMADI.` };
  }

  if (key === 'airdrop') {
    return { what: 'airdrop', on: null, verified: false,
      note: 'AirDrop ko‘rinishini buyruq bilan o‘zgartirish yo‘li yo‘q — Finder › Go › AirDrop oynasidan. BAJARILMADI.' };
  }

  // caffeinate — Mac uxlab qolmasin
  const to = want === null ? !caffeine : want;
  if (to) {
    if (caffeine && !caffeine.killed) return { what: 'caffeinate', on: true, verified: true, note: 'Allaqachon yoqilgan.' };
    const { spawn } = require('child_process');
    caffeine = spawn('caffeinate', ['-dimsu'], { detached: false, stdio: 'ignore' });
    caffeine.on('error', () => { caffeine = null; });
    await new Promise(r => setTimeout(r, 300));
    const alive = !!(caffeine && caffeine.pid && !caffeine.killed);
    return { what: 'caffeinate', on: alive, verified: alive, pid: alive ? caffeine.pid : undefined,
      note: alive ? 'Mac uxlamaydi (ilova yopilsa bekor bo‘ladi).' : 'Yoqilmadi.' };
  }
  if (caffeine && !caffeine.killed) { try { caffeine.kill(); } catch (_) {} }
  caffeine = null;
  return { what: 'caffeinate', on: false, verified: true, note: 'Mac odatdagidek uxlaydi.' };
}

// ---------- QUVVAT (1.19.0) ----------
//
// `sleep_mac` bor edi, qolgani yo'q edi: "qayta ishga tushir", "o'chir",
// "hisobdan chiq" — hammasi "imkonim yo'q" bo'lardi. Uchalasi ham `danger`.

const POWER = ['restart', 'shutdown', 'logout', 'sleep', 'screen_off'];

async function powerAction({ action = '' } = {}) {
  const act = String(action || '').toLowerCase();
  if (!POWER.includes(act)) throw new Error(`action: ${POWER.join(', ')}`);
  if (act === 'sleep') { await osa('tell application "System Events" to sleep'); return { ok: true, action: act }; }
  if (act === 'screen_off') { await run('pmset', ['displaysleepnow'], { timeout: 10000 }); return { ok: true, action: act }; }
  const verb = { restart: 'restart', shutdown: 'shut down', logout: 'log out' }[act];
  // `tell application "System Events" to restart` saqlanmagan ishlarni so'raydi —
  // ya'ni ma'lumot yo'qolmaydi. Majburiy o'chirish ATAYLAB qilinmaydi.
  await osa(`tell application "System Events" to ${verb}`, 20000);
  return { ok: true, action: act,
    note: 'Buyruq berildi. Saqlanmagan ish bo‘lsa macOS o‘zi so‘raydi — shuning uchun '
      + 'darhol bajarilmasligi mumkin. "Bajarildi" deb emas, "buyruq berildi" deb ayt.' };
}

// ---------- FAYL AMALLARI (1.19.0) ----------

async function zipPath({ source, out = '' } = {}) {
  const path = require('path');
  const src = String(source || '');
  if (!src) throw new Error('arxivlanadigan yo‘l kerak');
  const dest = String(out || '') || `${src.replace(/\/$/, '')}.zip`;
  await run('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', src, dest], { timeout: 180000 });
  const fs = require('fs');
  const st = fs.existsSync(dest) ? fs.statSync(dest) : null;
  if (!st || !st.size) throw new Error('Arxiv yaratilmadi — "arxivladim" DEMA.');
  return { ok: true, zip: dest, bytes: st.size, name: path.basename(dest) };
}

async function unzipPath({ file, out = '' } = {}) {
  const path = require('path');
  const fs = require('fs');
  const src = String(file || '');
  if (!src) throw new Error('arxiv yo‘li kerak');
  const dest = String(out || '') || path.join(path.dirname(src), path.basename(src).replace(/\.zip$/i, ''));
  fs.mkdirSync(dest, { recursive: true });
  await run('ditto', ['-x', '-k', src, dest], { timeout: 180000 });
  const items = fs.existsSync(dest) ? fs.readdirSync(dest) : [];
  if (!items.length) throw new Error('Arxivdan hech narsa chiqmadi — "ochdim" DEMA.');
  return { ok: true, folder: dest, count: items.length, items: items.slice(0, 20) };
}

async function copyPath({ source, target } = {}) {
  const fs = require('fs');
  const src = String(source || ''); const dst = String(target || '');
  if (!src || !dst) throw new Error('source va target kerak');
  await run('ditto', [src, dst], { timeout: 180000 });
  if (!fs.existsSync(dst)) throw new Error('Nusxa ko‘chirilmadi — "ko‘chirdim" DEMA.');
  return { ok: true, from: src, to: dst };
}

/** Quick Look — faylni OCHMASDAN ko'rsatish (egasining ishini to'smaydi). */
async function quickLook({ file } = {}) {
  const src = String(file || '');
  if (!src) throw new Error('fayl yo‘li kerak');
  const { spawn } = require('child_process');
  const p = spawn('qlmanage', ['-p', src], { stdio: 'ignore', detached: true });
  p.unref();
  return { ok: true, file: src, note: 'Quick Look oynasi ochildi (Space tugmasi bilan yopiladi).' };
}

async function emptyTrash() {
  await osa('tell application "Finder" to empty trash', 60000);
  return { ok: true, note: 'Chiqindi bo‘shatildi.' };
}

async function ejectDisk({ name = '' } = {}) {
  const want = String(name || '').trim();
  if (!want) {
    const body = `tell application "Finder"
  set out to {}
  repeat with d in (every disk whose ejectable is true)
    set end of out to (name of d)
  end repeat
  set text item delimiters to linefeed
  return out as text
end tell`;
    const raw = String(await osaArgs(body, [], 20000)).split('\n').map(s => s.trim()).filter(Boolean);
    return { disks: raw, count: raw.length,
      note: raw.length ? 'Chiqarish uchun nomini ber.' : 'Chiqariladigan disk yo‘q.' };
  }
  await osaArgs(`tell application "Finder" to eject disk (item 1 of argv)`, [want], 30000);
  return { ok: true, ejected: want };
}

const clip = { items: [], timer: null, last: null };
const CLIP_MAX = 20;

function clipPush(text) {
  const t = String(text == null ? '' : text);
  if (!t.trim() || t === clip.last) return false;
  clip.last = t;
  clip.items = clip.items.filter(x => x.text !== t);
  clip.items.unshift({ text: t.slice(0, 4000), at: Date.now() });
  if (clip.items.length > CLIP_MAX) clip.items.length = CLIP_MAX;
  return true;
}

function startClipboardWatch(intervalMs = 2000) {
  if (clip.timer || process.platform !== 'darwin') return;
  const tick = async () => { try { clipPush(await run('pbpaste', [], { timeout: 3000 })); } catch (_) {} };
  tick();
  clip.timer = setInterval(tick, intervalMs);
  if (clip.timer.unref) clip.timer.unref();
}
function stopClipboardWatch() { if (clip.timer) clearInterval(clip.timer); clip.timer = null; }

async function clipboardHistory({ index, limit = 10 } = {}) {
  if (process.platform === 'darwin') { try { clipPush(await run('pbpaste', [], { timeout: 3000 })); } catch (_) {} }
  const items = clip.items;
  if (index != null) {
    const i = Math.max(1, parseInt(index, 10) || 1) - 1;
    const it = items[i];
    if (!it) throw new Error(`Tarixda ${i + 1}-nusxa yo‘q (jami ${items.length})`);
    await run('pbcopy', [], { input: it.text });
    return { restored: i + 1, text: it.text.slice(0, 400) };
  }
  const shown = items.slice(0, Math.min(20, limit));
  return {
    count: shown.length, total: items.length,
    items: shown.map((x, i) => ({ n: i + 1, text: x.text.slice(0, 120) })),
  };
}

module.exports = {
  systemStatus, setVolume, lockScreen, sleepMac, setAppearance, arrangeWindows,
  runShortcut, listShortcuts, openWith, setBrightness,
  clipboardHistory, startClipboardWatch, stopClipboardWatch,
  systemToggle, powerAction, zipPath, unzipPath, copyPath, quickLook, emptyTrash, ejectDisk,
  TOGGLES, POWER,
  // testlar uchun
  parseBattery, parseDisk, parseMemory, parseUptime, parseWifi, parseWifiDevice, parseLink, layoutBounds, clipPush, _clip: clip,
};
