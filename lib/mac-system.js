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
const q = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');

// ---------- sof yordamchilar ----------

/** `pmset -g batt` → { percent, charging, source, remaining } */
function parseBattery(out) {
  const s = String(out || '');
  const m = s.match(/(\d{1,3})%/);
  if (!m) return { present: false };
  const src = (s.match(/Now drawing from '([^']+)'/) || [])[1] || '';
  const st = (s.match(/\d+%;\s*([^;]+);/) || [])[1] || '';
  const rem = (s.match(/(\d+:\d+) remaining/) || [])[1] || '';
  return {
    present: true, percent: Number(m[1]),
    charging: /charging|finishing charge|charged/i.test(st) && !/discharging/i.test(st),
    source: /AC/i.test(src) ? 'tarmoq' : (/Battery/i.test(src) ? 'batareya' : src),
    remaining: rem || null,
  };
}

/** `df -k /` → { totalGB, usedGB, freeGB, usedPercent } */
function parseDisk(out) {
  const line = String(out || '').split('\n').filter(Boolean)[1] || '';
  const p = line.trim().split(/\s+/);
  const total = Number(p[1]) * 1024, avail = Number(p[3]) * 1024;
  if (!Number.isFinite(total) || !Number.isFinite(avail) || total <= 0) return null;
  const gb = (b) => Math.round(b / 1e8) / 10;
  return { totalGB: gb(total), freeGB: gb(avail), usedGB: gb(total - avail), usedPercent: Math.round(100 * (total - avail) / total) };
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
    job('disk', async () => parseDisk(await run('df', ['-k', '/']))),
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
    job('uptime', async () => (await run('uptime', [])).trim().replace(/\s+/g, ' ')),
  ]);
  return out;
}

async function setVolume({ level, mute } = {}) {
  if (mute === true) { await osa('set volume with output muted'); return { muted: true }; }
  if (mute === false && level == null) { await osa('set volume without output muted'); return { muted: false }; }
  const v = Math.max(0, Math.min(100, Math.round(Number(level))));
  if (!Number.isFinite(v)) throw new Error('level (0–100) yoki mute kerak');
  await osa(`set volume output volume ${v}` + (mute === false ? '\nset volume without output muted' : ''));
  return { level: v };
}

async function lockScreen() {
  // Ekranni o‘chirib qulflaydi: displaysleepnow + (parol so‘rash sozlamasi yoqiq bo‘lsa) qulf.
  await run('pmset', ['displaysleepnow']);
  return { locked: true, note: 'Ekran o‘chirildi (qulf — tizim sozlamasiga ko‘ra)' };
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
  for (let i = 0; i < list.length; i++) {
    const bx = boxes[i];
    try {
      // Oynani joylash uchun dasturni oldinga chiqarish SHART EMAS: AX pozitsiyani
      // fonda ham o'zgartiradi. Ilgari har dastur `activate` bo'lib, egasining ekrani
      // ko'z o'ngida sakrab ketardi.
      await osa(`tell application "System Events" to tell application process "${q(list[i])}"
  set position of window 1 to {${bx.l}, ${bx.t}}
  set size of window 1 to {${bx.r - bx.l}, ${bx.b - bx.t}}
end tell`, 25000);
      done.push(list[i]);
    } catch (e) { done.push(`${list[i]} (xato: ${String(e.message).slice(0, 80)})`); }
  }
  return { layout, arranged: done };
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
  return { count: items.length, shortcuts: items.slice(0, 60) };
}

async function openWith({ app, target } = {}) {
  if (!app || !target) throw new Error('app va target (fayl yoki URL) kerak');
  await run('open', ['-a', String(app), String(target)]);
  return { opened: target, with: app };
}

async function setBrightness({ level } = {}) {
  // Ichki ekran yorqinligi tugmalar orqali: 1 qadam = 1/16. F1/F2 = key code 107/113.
  const v = Math.max(0, Math.min(100, Math.round(Number(level))));
  if (!Number.isFinite(v)) throw new Error('level (0–100) kerak');
  const steps = Math.round(v / 100 * 16);
  const js = `ObjC.import('CoreGraphics');
function key(code){var d=$.CGEventCreateKeyboardEvent($(),code,true);$.CGEventPost(0,d);var u=$.CGEventCreateKeyboardEvent($(),code,false);$.CGEventPost(0,u);}
var out=[];
for(var i=0;i<16;i++){key(107);}
for(var j=0;j<${steps};j++){key(113);}
"ok"`;
  await run('osascript', ['-l', 'JavaScript', '-e', js], { timeout: 20000 });
  return { level: v, approx: true };
}

// ---------- buferxona tarixi ----------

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
  return { count: items.length, items: items.slice(0, Math.min(20, limit)).map((x, i) => ({ n: i + 1, text: x.text.slice(0, 120) })) };
}

module.exports = {
  systemStatus, setVolume, lockScreen, sleepMac, setAppearance, arrangeWindows,
  runShortcut, listShortcuts, openWith, setBrightness,
  clipboardHistory, startClipboardWatch, stopClipboardWatch,
  // testlar uchun
  parseBattery, parseDisk, parseWifi, parseWifiDevice, parseLink, layoutBounds, clipPush, _clip: clip,
};
