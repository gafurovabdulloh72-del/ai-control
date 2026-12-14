// Fon rejimi — egasi kompyuterda ishlayotganda uning ekraniga TEGMASDAN ish bajarish.
//
// Muammo: hozirgi yo'l har safar `activate` bilan dasturni oldinga chiqaradi, `keystroke`
// bilan OLDINDAGI dasturga yozadi va `click at {x,y}` bilan kursorni egasining qo'lidan
// tortib oladi. Egasi montaj qilayotganda bu ish qilish emas, xalaqit berish.
//
// Yechim — to'rt bosqichli zinapoya. Har qadam faqat yuqoridagisi ishlamaganda tushadi:
//   1. ACCESSIBILITY: tugmani nomi bo'yicha bosish, matn maydoniga qiymat yozish.
//      System Events `process "X"` bilan ishlaganda dastur OLDINDA bo'lishi SHART EMAS.
//      Bu eng ishonchli va butunlay ko'rinmas yo'l.
//   2. PID'ga hodisa: `CGEventPostToPid` klaviatura hodisasini AYNAN o'sha dasturga
//      yuboradi — fokus o'zgarmaydi. Cocoa/Electron dasturlari buni qabul qiladi.
//   3. FOKUSNI VAQTINCHA OLIB TURISH: faqat egasi klaviatura/sichqonga TEGMAYOTGAN bo'lsa
//      (HID idle). Avvalgi dastur va kursor joyi eslab qolinadi va qaytariladi.
//   4. RAD ETISH: hech biri bo'lmasa ish qilinmaydi — sababi aytiladi. Jim xalaqit
//      berishdan ko'ra "qila olmadim, chunki..." deyish yaxshiroq.
const { execFile } = require('child_process');

function run(cmd, args, { timeout = 15000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(String(stderr || err.message || '').trim().slice(0, 400) || 'buyruq bajarilmadi'));
      resolve(String(stdout));
    });
  });
}
const osa = (s, t = 20000) => run('osascript', ['-e', s], { timeout: t });
const jxa = (s, t = 15000) => run('osascript', ['-l', 'JavaScript', '-e', s], { timeout: t });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/**
 * AppleScript'ni MATN bilan chaqirishning yagona to'g'ri yo'li: matn skript ichiga
 * yozilmaydi, `argv` orqali uzatiladi.
 *
 * Nega: matnni skript matniga qo'shganda osascript uni tizimning eski kodlashi
 * (Mac OS Cyrillic) deb o'qib qo'yishi mumkin — shunda "–" belgisi "вАУ" bo'lib
 * ketadi. Egasining ssenariysida aynan shu bo'lgan. argv UTF-8 bo'lib boradi.
 */
function osaArgs(body, args = [], timeout = 25000) {
  const script = `on run argv
${body}
end run`;
  return run('osascript', ['-e', script, ...args.map(a => String(a == null ? '' : a))], { timeout });
}
const esc = (s) => String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');

// ---------- egasi hozir ishlayaptimi? ----------

/**
 * Egasi klaviatura yoki sichqonga oxirgi marta necha soniya oldin tekkan.
 * Bu butun fon rejimining asosi: 2 soniya = u yozib o'tiribdi, tegma;
 * 60 soniya = u ketgan yoki o'ylayapti, fokusni bir lahzaga olsa bo'ladi.
 */
async function idleSeconds() {
  try {
    const out = await run('ioreg', ['-c', 'IOHIDSystem', '-d', '4', '-r'], { timeout: 6000 });
    // Bir nechta qurilma (klaviatura, trekpad, tashqi sichqoncha) alohida yozuv beradi.
    // ENG KICHIK qiymat to'g'ri javob: biror qurilmaga hozir tekkan bo'lsa, egasi band.
    const all = [...out.matchAll(/"HIDIdleTime"\s*=\s*(\d+)/g)]
      .map(m => Number(m[1]))
      .filter(n => Number.isFinite(n));
    if (!all.length) return null;
    return Math.round(Math.min(...all) / 1e9);
  } catch (_) { return null; }
}

/**
 * Egasi aynan shu lahzada ishlayaptimi? (idle chegarasi bilan)
 *
 * Ilgari bilib bo'lmagan holat ham `0` qaytarardi, ya'ni ilova egasiga
 * "0 soniya oldin tekkan" deb ANIQ fakt aytardi — aslida hech narsa bilmagan holda.
 * Endi bilmaslik `unknown: true`: xavfsiz tomon tanlanadi (band deb hisoblanadi),
 * lekin bu yolg'on raqam bilan aytilmaydi.
 */
async function userBusy(idleNeeded = 20) {
  const s = await idleSeconds();
  if (s == null) return { busy: true, idleSeconds: null, unknown: true };
  return { busy: s < idleNeeded, idleSeconds: s, unknown: false };
}

// ---------- dastur haqida ----------

/** Oldinda turgan dastur nomi — fokus qaytarish uchun eslab qolinadi. */
async function frontApp() {
  try {
    const out = await osa('tell application "System Events" to return name of first application process whose frontmost is true', 8000);
    return String(out).trim();
  } catch (_) { return ''; }
}

/** Dastur ishlayaptimi va uning pid'i. Ishlamayotgan bo'lsa pid null. */
async function appPid(app) {
  try {
    const out = await osa(`tell application "System Events"
  set ps to (every application process whose name is "${esc(app)}")
  if (count of ps) is 0 then return "0"
  return (unix id of item 1 of ps) as text
end tell`, 8000);
    const n = parseInt(String(out).trim(), 10);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch (_) { return null; }
}

/**
 * Dasturni FONDA ochish. `open -g` oynani oldinga chiqarmaydi — egasi ishini
 * davom ettiraveradi, dastur esa ishga tushadi va biz u bilan AX orqali gaplashamiz.
 */
async function launchQuiet(app, { waitMs = 2500 } = {}) {
  const already = await appPid(app);
  if (already) return { ok: true, pid: already, launched: false };
  await run('open', ['-g', '-a', String(app)], { timeout: 20000 });
  const until = Date.now() + Math.max(500, waitMs);
  while (Date.now() < until) {
    await sleep(250);
    const pid = await appPid(app);
    if (pid) return { ok: true, pid, launched: true };
  }
  return { ok: false, pid: null, launched: false, error: `"${app}" fonda ochilmadi` };
}

// ---------- 1-bosqich: Accessibility (ko'rinmas) ----------

/** Nomi bo'yicha elementni topib bosish — dastur fonda tursa ham ishlaydi. */
async function axPress({ app, element, window: winIndex = 1 }) {
  if (!app || !element) throw new Error('app va element kerak');
  const body = `set appName to item 1 of argv
set want to item 2 of argv
tell application "System Events"
  tell application process appName
    set w to window ${Number(winIndex) || 1}
    set hits to (every UI element of w whose name is want)
    if (count of hits) is 0 then
      set hits to {}
      repeat with e in (entire contents of w)
        try
          if (name of e is want) or (title of e is want) or (description of e is want) then
            set end of hits to e
            exit repeat
          end if
        end try
      end repeat
    end if
    if (count of hits) is 0 then error "topilmadi"
    click (item 1 of hits)
  end tell
end tell`;
  await osaArgs(body, [app, element], 30000);
  return { ok: true, how: 'accessibility', pressed: element };
}

/**
 * Matn maydoniga to'g'ridan-to'g'ri qiymat yozish — klaviatura ishlatilmaydi,
 * shuning uchun egasining oldidagi dasturga BITTA ham harf tushmaydi.
 * `element` berilmasa o'sha dasturdagi fokusdagi maydon olinadi.
 */
async function axSetValue({ app, element = '', text, append = false }) {
  if (!app) throw new Error('app kerak');
  // Matn va maydon nomi argv orqali — skript ichiga yozilsa kodlash buziladi.
  const find = element
    ? `set hits to {}
      repeat with e in (entire contents of window 1)
        try
          if (name of e is want) or (title of e is want) or (description of e is want) then
            set end of hits to e
            exit repeat
          end if
        end try
      end repeat
      if (count of hits) is 0 then error "maydon topilmadi"
      set target to item 1 of hits`
    : `set target to value of attribute "AXFocusedUIElement"`;
  const body = `set appName to item 1 of argv
set want to item 2 of argv
set newText to item 3 of argv
tell application "System Events"
  tell application process appName
    ${find}
    ${append ? `set old to ""
    try
      set old to (value of target) as text
    end try
    set value of target to (old & newText)` : `set value of target to newText`}
  end tell
end tell`;
  await osaArgs(body, [app, element, text], 25000);
  return { ok: true, how: 'accessibility', wrote: String(text).slice(0, 80) };
}

/** Fonda turgan dasturning oynasidagi elementlar ro'yxati (nom izlash uchun). */
async function axFields({ app, limit = 40 }) {
  const s = `tell application "System Events"
  tell application process "${esc(app)}"
    set out to ""
    set n to 0
    repeat with e in (entire contents of window 1)
      if n is greater than or equal to ${Math.max(5, Math.min(200, limit))} then exit repeat
      try
        set r to role of e
        if r is in {"AXTextField", "AXTextArea", "AXSearchField", "AXComboBox"} then
          set lbl to ""
          try
            set lbl to (description of e) as text
          end try
          if lbl is "" then
            try
              set lbl to (name of e) as text
            end try
          end if
          set out to out & r & " | " & lbl & return
          set n to n + 1
        end if
      end try
    end repeat
    return out
  end tell
end tell`;
  const out = await osa(s, 20000);
  return String(out).trim();
}

// ---------- 2-bosqich: hodisani AYNAN o'sha dasturga yuborish ----------

const FLAG = { cmd: 1 << 20, shift: 1 << 17, alt: 1 << 19, ctrl: 1 << 18 };

/**
 * Klaviatura hodisasini pid bo'yicha yuborish. Fokus o'zgarmaydi: hodisa to'g'ridan-to'g'ri
 * dasturning navbatiga tushadi. Hamma dastur ham qabul qilavermaydi — shuning uchun
 * chaqiruvchi natijani tekshirib, kerak bo'lsa keyingi bosqichga o'tishi kerak.
 */
async function keyToPid({ pid, code, flags = 0 }) {
  const js = `ObjC.import('CoreGraphics');
var src = $.CGEventSourceCreate(1);
var d = $.CGEventCreateKeyboardEvent(src, ${Number(code) | 0}, true);
$.CGEventSetFlags(d, ${Number(flags) | 0});
$.CGEventPostToPid(${Number(pid) | 0}, d);
delay(0.03);
var u = $.CGEventCreateKeyboardEvent(src, ${Number(code) | 0}, false);
$.CGEventSetFlags(u, ${Number(flags) | 0});
$.CGEventPostToPid(${Number(pid) | 0}, u);
"ok"`;
  await jxa(js, 15000);
  return { ok: true, how: 'pid-event' };
}

/** Matnni pid bo'yicha yozish (Unicode, klaviatura joylashuvidan qat'i nazar). */
async function textToPid({ pid, text }) {
  const chunks = String(text).match(/[\s\S]{1,60}/g) || [];
  for (const c of chunks) {
    const js = `ObjC.import('Cocoa');
var src = $.CGEventSourceCreate(1);
var s = $.NSString.stringWithString(${JSON.stringify(c)});
var data = s.dataUsingEncoding($.NSUTF16LittleEndianStringEncoding);
var n = data.length / 2;
var d = $.CGEventCreateKeyboardEvent(src, 0, true);
$.CGEventKeyboardSetUnicodeString(d, n, data.bytes);
$.CGEventPostToPid(${Number(pid) | 0}, d);
delay(0.02);
var u = $.CGEventCreateKeyboardEvent(src, 0, false);
$.CGEventKeyboardSetUnicodeString(u, n, data.bytes);
$.CGEventPostToPid(${Number(pid) | 0}, u);
"ok"`;
    await jxa(js, 20000);
    await sleep(25);
  }
  return { ok: true, how: 'pid-event', typed: String(text).slice(0, 80) };
}

// ---------- 3-bosqich: fokusni qarzga olib, qaytarib qo'yish ----------

/** Kursorning hozirgi joyi (ekran koordinatasi, chap-tepa boshlanish nuqtasi). */
async function mousePos() {
  try {
    const out = await jxa(`ObjC.import('CoreGraphics');
var e = $.CGEventCreate($());
var p = $.CGEventGetLocation(e);
JSON.stringify({ x: p.x, y: p.y })`, 8000);
    const j = JSON.parse(String(out).trim());
    if (Number.isFinite(j.x) && Number.isFinite(j.y)) return j;
  } catch (_) {}
  return null;
}

/** Kursorni joyiga qaytarish — egasi uni qo'yib ketgan joyda topsin. */
async function warpMouse(x, y) {
  try {
    await jxa(`ObjC.import('CoreGraphics');
$.CGWarpMouseCursorPosition($.CGPointMake(${Math.round(x)}, ${Math.round(y)}));
$.CGAssociateMouseAndMouseCursorPosition(1);
"ok"`, 8000);
    return true;
  } catch (_) { return false; }
}

/**
 * Oxirgi chora: fokusni bir lahzaga olib, ishni qilib, HAMMASINI joyiga qaytarish —
 * oldingi dastur oldinga, kursor o'z joyiga. Egasi klaviatura ustida bo'lsa bu
 * umuman bajarilmaydi (`allowed: false`).
 */
async function withBorrowedFocus(app, fn, { idleNeeded = 20, force = false } = {}) {
  const { busy, idleSeconds: idle } = await userBusy(idleNeeded);
  if (busy && !force) {
    const when = idle == null ? 'tegilganini bilib bo‘lmadi' : `${idle} s oldin tekkan`;
    return {
      allowed: false, idleSeconds: idle,
      error: `Egasi hozir kompyuterda ishlayapti (${when}) — ekranga tegmadim. `
        + 'Bu ishni fon usuli bilan qilib bo‘lmadi; egasi bo‘shaganda qayta urinaman yoki boshqa yo‘l kerak.',
    };
  }
  const prev = await frontApp();
  const pos = await mousePos();
  try {
    await osa(`tell application "${esc(app)}" to activate`, 15000);
    await sleep(350);
    const out = await fn();
    return { allowed: true, idleSeconds: idle, result: out };
  } finally {
    // Qaytarish har doim bajariladi — ish yiqilsa ham egasining ekrani joyida qolsin.
    try { if (prev && prev !== app) { await osa(`tell application "System Events" to set frontmost of application process "${esc(prev)}" to true`, 10000); } } catch (_) {}
    try { if (pos) await warpMouse(pos.x, pos.y); } catch (_) {}
  }
}

// ---------- fonda oyna rasmini olish ----------

/**
 * AYNAN bitta oynaning rasmi — u boshqa oynalar ostida tursa ham. Butun ekranni
 * olmaydi, shuning uchun egasining qolgan ishi rasmga tushmaydi (maxfiylik ham, aniqlik ham).
 */
async function windowShotId({ app }) {
  const s = `tell application "System Events"
  tell application process "${esc(app)}"
    return (value of attribute "AXWindowNumber" of window 1) as text
  end tell
end tell`;
  const out = await osa(s, 10000);
  const n = parseInt(String(out).trim(), 10);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`"${app}" oynasi topilmadi`);
  return n;
}

/**
 * Dasturning birinchi oynasi: rasm olish uchun id, va ekrandagi joyi/o'lchami.
 *
 * Nega ikkisi birga: oyna rasmidan o'qilgan matnning koordinatasi OYNAGA nisbatan bo'ladi.
 * Uni bosish uchun oynaning chap-yuqori burchagi va o'lchami kerak (1.18.0).
 */
async function windowBox({ app }) {
  const s = `tell application "System Events"
  tell application process (item 1 of argv)
    set w to window 1
    set n to (value of attribute "AXWindowNumber" of w) as text
    set p to position of w
    set z to size of w
    return n & "," & (item 1 of p) & "," & (item 2 of p) & "," & (item 1 of z) & "," & (item 2 of z)
  end tell
end tell`;
  const out = await osaArgs(s, [String(app)], 10000);
  const n = String(out).trim().split(',').map(v => parseInt(v.trim(), 10));
  if (n.length < 5 || !Number.isFinite(n[0]) || n[0] <= 0 || !(n[3] > 20) || !(n[4] > 20)) {
    throw new Error(`"${app}" oynasi topilmadi (yig‘ilgan yoki yopiq bo‘lishi mumkin)`);
  }
  return { id: n[0], x: n[1], y: n[2], w: n[3], h: n[4] };
}

// ---------- 1.41.0: SICHQONCHANI HAM KURSORSIZ (egasining kursori qimirlamaydi) ----------
//
// 1.15.0 da klaviatura va nom bo'yicha bosish fonga o'tgan edi, lekin RASMDAN topilgan
// nuqtani bosish, tortish (drag) va g'ildirak bilan varaqlash hali haqiqiy kursorni
// egasining qo'lidan olardi yoki "egasi band" deb ishni tashlardi. Endi sichqoncha
// hodisasi ham AYNAN o'sha dasturning pid'iga yuboriladi: `CGEventPostToPid` HID
// tizimidan o'tmaydi, shuning uchun ekrandagi kursor joyidan siljimaydi va hodisa
// egasining oldidagi dasturga tushmaydi.
//
// Oyna raqami (91/92-maydonlar: kCGMouseEventWindowUnderMousePointer va
// ...ThatCanHandleThisEvent) hodisaga yoziladi — dastur uni o'zining qaysi oynasiga
// tegishli ekanini shundan biladi; oyna boshqa oynalar ostida tursa ham.
//
// HAMMA dastur ham pid'ga kelgan sichqoncha hodisasini qabul qilmaydi. Shuning uchun
// chaqiruvchi natijani `windowHash` bilan tekshiradi: oyna rasmi o'zgarmagan bo'lsa,
// hodisa yetib bormagan deb hisoblanadi va keyingi pog'onaga (ekranni e'lon qilib olish)
// o'tiladi. "Bosdim" deyish uchun tizimdan tasdiq kerak (11-bo'lim, birinchi saboq).

const MOUSE = { move: 5, ldown: 1, lup: 2, ldrag: 6, rdown: 3, rup: 4, rdrag: 7 };
const F_CLICK_STATE = 1;   // kCGMouseEventClickState
const F_WIN_UNDER = 91;    // kCGMouseEventWindowUnderMousePointer
const F_WIN_CAN = 92;      // kCGMouseEventWindowUnderMousePointerThatCanHandleThisEvent

/** Bitta nuqta uchun sichqoncha hodisalari skripti (sof funksiya — test uni o'qiydi). */
function mouseScript({ pid, windowId = 0, x, y, button = 'left', clicks = 1 }) {
  const right = String(button).toLowerCase() === 'right';
  const down = right ? MOUSE.rdown : MOUSE.ldown;
  const up = right ? MOUSE.rup : MOUSE.lup;
  const btn = right ? 1 : 0;
  const n = Math.max(1, Math.min(3, parseInt(clicks, 10) || 1));
  return `ObjC.import('CoreGraphics');
var pid = ${Number(pid) | 0}, win = ${Number(windowId) | 0};
var p = $.CGPointMake(${Number(x)}, ${Number(y)});
function post(type, state) {
  var e = $.CGEventCreateMouseEvent($(), type, p, ${btn});
  $.CGEventSetIntegerValueField(e, ${F_CLICK_STATE}, state);
  if (win > 0) {
    $.CGEventSetIntegerValueField(e, ${F_WIN_UNDER}, win);
    $.CGEventSetIntegerValueField(e, ${F_WIN_CAN}, win);
  }
  $.CGEventPostToPid(pid, e);
}
post(${MOUSE.move}, 0);
delay(0.02);
for (var i = 1; i <= ${n}; i++) {
  post(${down}, i);
  delay(0.04);
  post(${up}, i);
  delay(0.06);
}
"ok"`;
}

/** Sichqoncha bosishini pid'ga yuborish — kursor qimirlamaydi, fokus o'zgarmaydi. */
async function mouseToPid(o) {
  if (!o || !o.pid) throw new Error('pid kerak');
  if (!Number.isFinite(Number(o.x)) || !Number.isFinite(Number(o.y))) throw new Error('x,y kerak');
  await jxa(mouseScript(o), 15000);
  return { ok: true, how: 'pid-mouse' };
}

/** Tortish (drag) hodisalari skripti — harakat bo'laklarga bo'linadi (Finder/Premiere sezsin). */
function dragScript({ pid, windowId = 0, x1, y1, x2, y2, steps = 12, holdMs = 120, button = 'left' }) {
  const right = String(button).toLowerCase() === 'right';
  const down = right ? MOUSE.rdown : MOUSE.ldown;
  const up = right ? MOUSE.rup : MOUSE.lup;
  const dragged = right ? MOUSE.rdrag : MOUSE.ldrag;
  const btn = right ? 1 : 0;
  const n = Math.min(60, Math.max(2, parseInt(steps, 10) || 12));
  const hold = Math.min(3000, Math.max(0, parseInt(holdMs, 10) || 0));
  return `ObjC.import('CoreGraphics');
var pid = ${Number(pid) | 0}, win = ${Number(windowId) | 0};
function post(type, x, y, state) {
  var e = $.CGEventCreateMouseEvent($(), type, $.CGPointMake(x, y), ${btn});
  $.CGEventSetIntegerValueField(e, ${F_CLICK_STATE}, state);
  if (win > 0) {
    $.CGEventSetIntegerValueField(e, ${F_WIN_UNDER}, win);
    $.CGEventSetIntegerValueField(e, ${F_WIN_CAN}, win);
  }
  $.CGEventPostToPid(pid, e);
}
post(${MOUSE.move}, ${Number(x1)}, ${Number(y1)}, 0);
delay(0.03);
post(${down}, ${Number(x1)}, ${Number(y1)}, 1);
delay(${(hold / 1000).toFixed(3)});
for (var i = 1; i <= ${n}; i++) {
  var t = i / ${n};
  post(${dragged}, ${Number(x1)} + (${Number(x2)} - ${Number(x1)}) * t, ${Number(y1)} + (${Number(y2)} - ${Number(y1)}) * t, 1);
  delay(0.02);
}
delay(0.05);
post(${up}, ${Number(x2)}, ${Number(y2)}, 1);
"ok"`;
}

async function dragToPid(o) {
  if (!o || !o.pid) throw new Error('pid kerak');
  await jxa(dragScript(o), 25000);
  return { ok: true, how: 'pid-drag' };
}

/** G'ildirak bilan varaqlash hodisasi — nuqta oyna ichida, pid'ga. */
function scrollScript({ pid, windowId = 0, x, y, dy = 0, dx = 0 }) {
  return `ObjC.import('CoreGraphics');
var e = $.CGEventCreateScrollWheelEvent($(), 0, 2, ${Math.round(Number(dy) || 0)}, ${Math.round(Number(dx) || 0)});
$.CGEventSetLocation(e, $.CGPointMake(${Number(x)}, ${Number(y)}));
if (${Number(windowId) | 0} > 0) {
  $.CGEventSetIntegerValueField(e, ${F_WIN_UNDER}, ${Number(windowId) | 0});
  $.CGEventSetIntegerValueField(e, ${F_WIN_CAN}, ${Number(windowId) | 0});
}
$.CGEventPostToPid(${Number(pid) | 0}, e);
"ok"`;
}

async function scrollToPid(o) {
  if (!o || !o.pid) throw new Error('pid kerak');
  await jxa(scrollScript(o), 15000);
  return { ok: true, how: 'pid-scroll' };
}

/**
 * Dasturning BARCHA oynalari: id + joy + o'lcham. Nuqta qaysi oynaga tushishini bilish
 * uchun — dasturda ikkita oyna bo'lsa, bosish to'g'ri oynaga yozilishi kerak.
 */
async function windowsOf(app) {
  const s = `set out to ""
tell application "System Events"
  tell application process (item 1 of argv)
    repeat with w in windows
      try
        set n to (value of attribute "AXWindowNumber" of w) as text
        set p to position of w
        set z to size of w
        set out to out & n & "," & (item 1 of p) & "," & (item 2 of p) & "," & (item 1 of z) & "," & (item 2 of z) & linefeed
      end try
    end repeat
  end tell
end tell
return out`;
  const out = await osaArgs(s, [String(app)], 12000);
  return parseWindows(out);
}

function parseWindows(out) {
  return String(out || '').split(/\r?\n/).map(l => l.split(',').map(v => parseInt(v.trim(), 10)))
    .filter(n => n.length >= 5 && n.every(Number.isFinite) && n[0] > 0 && n[3] > 20 && n[4] > 20)
    .map(n => ({ id: n[0], x: n[1], y: n[2], w: n[3], h: n[4] }));
}

/** Nuqtani o'z ichiga olgan oyna (bo'lmasa birinchisi). */
function pickWindow(wins, x, y) {
  if (!Array.isArray(wins) || !wins.length) return null;
  const hit = wins.find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
  return hit || wins[0];
}

/**
 * Oyna rasmining barmoq izi — hodisa YETIB BORDIMI degan savolga tizimning javobi.
 * Rasm olinmasa `null` (bilmaymiz) — chaqiruvchi buni "yetib bormadi" deb hisoblamaydi.
 */
async function windowHash(windowId) {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const crypto = require('crypto');
  const f = path.join(os.tmpdir(), `suhbat-wh-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.png`);
  try {
    await run('screencapture', ['-x', '-o', '-l', String(Number(windowId) | 0), '-t', 'png', f], { timeout: 10000 });
    const buf = fs.readFileSync(f);
    if (!buf.length) return null;
    return crypto.createHash('sha1').update(buf).digest('hex');
  } catch (_) { return null; }
  finally { try { fs.unlinkSync(f); } catch (_) {} }
}

/**
 * Accessibility bilan varaqlash: dasturning birinchi varaqlanadigan joyining (AXScrollArea)
 * vertikal/gorizontal varaqlash chizig'iga qiymat yoziladi. Klaviatura ham, sichqoncha ham
 * ishlatilmaydi — eng ko'rinmas yo'l. Qiymat 0..1; `top`/`bottom` 0 va 1.
 */
async function axScroll({ app, direction = 'down', amount = 5 }) {
  const dir = String(direction).toLowerCase();
  const horizontal = dir === 'left' || dir === 'right';
  const n = Math.min(40, Math.max(1, parseInt(amount, 10) || 5));
  const step = Math.min(1, n * 0.04);                         // 5 "notch" ≈ 20% sahifa
  const sign = (dir === 'up' || dir === 'left') ? -1 : 1;
  const absolute = dir === 'top' ? '0' : dir === 'bottom' ? '1' : '';
  const body = `set appName to item 1 of argv
tell application "System Events"
  tell application process appName
    set sb to missing value
    repeat with e in (entire contents of window 1)
      try
        if role of e is "AXScrollBar" then
          set o to ""
          try
            set o to (value of attribute "AXOrientation" of e) as text
          end try
          if ${horizontal ? 'o is "AXHorizontalOrientation"' : 'o is not "AXHorizontalOrientation"'} then
            set sb to e
            exit repeat
          end if
        end if
      end try
    end repeat
    if sb is missing value then error "varaqlash chizig'i topilmadi"
    set v0 to (value of sb) as real
    ${absolute ? `set v1 to ${absolute}` : `set v1 to v0 + (${sign} * ${step.toFixed(3)})`}
    if v1 < 0 then set v1 to 0
    if v1 > 1 then set v1 to 1
    set value of sb to v1
    set v2 to (value of sb) as real
    return (v0 as text) & "|" & (v2 as text)
  end tell
end tell`;
  const out = String(await osaArgs(body, [String(app)], 25000)).trim();
  const [a, b] = out.split('|').map(v => parseFloat(String(v).replace(',', '.')));
  const moved = Number.isFinite(a) && Number.isFinite(b) ? Math.abs(b - a) > 1e-4 : null;
  return { ok: true, how: 'accessibility', before: a, after: b, moved };
}

// ---------- 1.41.0: ekranni E'LON QILIB olish (oxirgi chora) ----------

let ANNOUNCE = null;
/** main.js shu yerga ovozli bir og'iz gapni beradi (say_progress yo'li). */
function setAnnouncer(fn) { ANNOUNCE = typeof fn === 'function' ? fn : null; }

/**
 * Egasi BIR LAHZA to'xtashini kutish: `pauseMs` davomida klaviatura/sichqonga tegilmasa —
 * bo'sh. `maxWaitMs` o'tsa ham kutish tugaydi (egasi ogohlantirilgan, ish to'xtab qolmaydi).
 */
async function waitForPause({ pauseMs = 1500, maxWaitMs = 10000, pollMs = 300, _idle = idleSeconds } = {}) {
  const until = Date.now() + Math.max(0, maxWaitMs);
  for (;;) {
    const s = await _idle();
    if (s != null && s * 1000 >= pauseMs) return { paused: true, idleSeconds: s };
    if (Date.now() >= until) return { paused: false, idleSeconds: s };
    await sleep(pollMs);
  }
}

/**
 * Fon yo'llari tugaganda: ekranni OCHIQ AYTIB olish, ishni qilish va HAMMASINI joyiga
 * qaytarish. Claude'ning o'zi "butun ekranni boshqarish" kerak bo'lganda shunday qiladi.
 *
 * Ilgari (1.15.0) egasi 20 soniya ichida tekkan bo'lsa ish umuman qilinmasdi — ya'ni
 * egasi ishlab o'tirganda Finder'da ko'chirish yoki oyna tortish hech qachon bajarilmasdi;
 * bo'sh bo'lsa esa jimgina olinardi. Endi:
 *   1. bir og'iz ovozli ogohlantirish ("Ekranni bir lahzaga olaman — …"),
 *   2. egasi bir zum to'xtashini kutish (ko'pi bilan `maxWaitMs`),
 *   3. dastur oldinga, ish, keyin oldingi dastur va kursor JOYIGA (finally ichida).
 */
async function takeover(app, fn, { why = '', pauseMs = 1500, maxWaitMs = 10000, activate = true, announce = true, leadMs = 1200 } = {}) {
  const line = `Ekranni bir lahzaga olaman${why ? ' — ' + why : ''}.`;
  if (announce && ANNOUNCE) {
    try { await ANNOUNCE(line); } catch (_) {}
    await sleep(Math.max(0, leadMs));          // gap eshitilsin — ekran undan OLDIN olinmasin
  }
  const pause = await waitForPause({ pauseMs, maxWaitMs });
  const prev = await frontApp();
  const pos = await mousePos();
  try {
    if (activate && app) {
      await osa(`tell application "${esc(app)}" to activate`, 15000);
      await sleep(350);
    }
    const out = await fn();
    return { allowed: true, announced: !!(announce && ANNOUNCE), waitedForPause: pause.paused, result: out };
  } finally {
    try { if (prev && prev !== app) { await osa(`tell application "System Events" to set frontmost of application process "${esc(prev)}" to true`, 10000); } } catch (_) {}
    try { if (pos) await warpMouse(pos.x, pos.y); } catch (_) {}
  }
}

module.exports = {
  idleSeconds, userBusy, frontApp, appPid, launchQuiet, windowBox,
  axPress, axSetValue, axFields,
  keyToPid, textToPid, FLAG,
  mousePos, warpMouse, withBorrowedFocus, windowShotId,
  osaArgs,
  // 1.41.0 — sichqoncha ham kursorsiz, ekranni e'lon qilib olish
  mouseToPid, dragToPid, scrollToPid, mouseScript, dragScript, scrollScript,
  windowsOf, parseWindows, pickWindow, windowHash, axScroll,
  setAnnouncer, waitForPause, takeover, MOUSE,
  _run: run, _osa: osa, _jxa: jxa, _esc: esc,
};
