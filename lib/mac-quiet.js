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

module.exports = {
  idleSeconds, userBusy, frontApp, appPid, launchQuiet, windowBox,
  axPress, axSetValue, axFields,
  keyToPid, textToPid, FLAG,
  mousePos, warpMouse, withBorrowedFocus, windowShotId,
  osaArgs,
  _run: run, _osa: osa, _jxa: jxa, _esc: esc,
};
