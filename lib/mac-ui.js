// The eyes and hands for the screen itself: looking at it, and clicking and typing the way
// a person does. Everything in lib/mac-actions.js works through files and app scripting
// dictionaries; this module is for the rest — any app, any window, no dictionary needed.
//
// Two ways of seeing, on purpose:
//   lookScreen() returns a picture, for engines that can actually look at one (Claude).
//   uiTree()     returns the same window as text with coordinates, which is what a
//                text-only engine (Gemini Live) can act on — and is more precise anyway.
// Two ways of clicking, same reasoning: by element name when the app exposes names, by
// coordinate when it does not. Qt apps (Telegram Desktop among them) expose very little,
// so the coordinate path is not a fallback we can skip.
//
// Screenshots are downscaled to the display's LOGICAL size, so one pixel in the image is
// one point on screen and a coordinate read off the picture can be clicked without any
// scaling arithmetic. Getting that wrong is the classic way these agents miss by 2x.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const ocr = require('./mac-ocr');
const quiet = require('./mac-quiet');

// ---------- Fon rejimi ----------
// 'auto'   — avval ko'rinmas yo'llar; ular bo'lmasa, egasi tegmayotgan bo'lsa fokusni
//            bir lahzaga qarzga oladi va qaytaradi (standart).
// 'always' — hech qachon fokus olinmaydi; ko'rinmas yo'l bo'lmasa ish bajarilmaydi.
// 'off'    — eski xulq: dasturni oldinga chiqarib, klaviatura bilan ishlaydi.
let QUIET_MODE = 'auto';
let IDLE_NEEDED = 20;          // egasi shuncha soniya tegmasa "bo'sh" deb hisoblanadi
function setQuiet(mode, { idleNeeded } = {}) {
  if (['auto', 'always', 'off'].includes(mode)) QUIET_MODE = mode;
  if (Number.isFinite(idleNeeded)) IDLE_NEEDED = Math.max(3, Math.min(600, idleNeeded));
  return { mode: QUIET_MODE, idleNeeded: IDLE_NEEDED };
}
function quietMode() { return QUIET_MODE; }
const quietOn = () => QUIET_MODE !== 'off';
/**
 * Fon yo'llari tugaganda ekranni olish.
 * 'always' — umuman olinmaydi. 'auto' (1.41.0) — avval OVOZ bilan aytiladi
 * ("Ekranni bir lahzaga olaman — …"), egasi bir zum to'xtashi kutiladi (ko'pi bilan
 * TAKE_WAIT_MS), ish qilinadi va oldingi dastur + kursor JOYIGA qaytariladi.
 * Ilgari egasi 20 soniya ichida tekkan bo'lsa ish umuman qilinmasdi — u ishlab
 * o'tirganda Finder'da ko'chirish, oyna tortish hech qachon bajarilmasdi.
 */
let TAKE_WAIT_MS = 10000;
function borrow(app, fn, why = '') {
  if (QUIET_MODE === 'off') return fn().then(result => ({ allowed: true, result }));
  if (QUIET_MODE === 'always') {
    return Promise.resolve({
      allowed: false,
      error: 'Fon rejimi “hech qachon xalaqit berma”ga qo\u2018yilgan \u2014 bu ishni ekranga tegmasdan qilib bo\u2018lmadi.',
    });
  }
  return quiet.takeover(app, fn, { why, pauseMs: 1500, maxWaitMs: TAKE_WAIT_MS });
}

/** Pid'ga yuborilgan hodisa ROSTDAN yetib bordimi — oyna rasmi o'zgardimi (null = bilmaymiz). */
async function landed(winId, before, waitMs = 350) {
  if (!winId || before == null) return null;
  await sleep(waitMs);
  const after = await quiet.windowHash(winId);
  if (after == null) return null;
  return after !== before;
}

/**
 * Sichqoncha ishini dasturning o'ziga, KURSORSIZ yuborish (1.41.0).
 * `act({pid, win})` hodisani yuboradi; natija oyna rasmi bilan tekshiriladi.
 * { ok:false } — dastur hodisani qabul qilmadi (rasm o'zgarmadi) yoki pid topilmadi.
 */
async function bgPointer(app, x, y, act) {
  let pid = await quiet.appPid(app);
  if (!pid) { try { pid = (await quiet.launchQuiet(app)).pid; } catch (_) { pid = null; } }
  if (!pid) return { ok: false, reason: `"${app}" ishlamayapti` };
  let wins = [];
  try { wins = await quiet.windowsOf(app); } catch (_) {}
  const w = quiet.pickWindow(wins, x, y);
  const before = w ? await quiet.windowHash(w.id) : null;
  try { await act({ pid, win: w ? w.id : 0 }); }
  catch (e) { return { ok: false, reason: String(e.message || e).slice(0, 160) }; }
  const hit = await landed(w && w.id, before);
  return { ok: hit !== false, verified: hit === true, pid, win: w || null };
}

/** see_screen app rasmidagi nuqta (oynaga nisbatan) → ekran nuqtasi. */
async function toScreen(app, x, y) {
  if (!app) throw new Error('in_window uchun app kerak');
  const t = await windowTarget(app);
  return { x: t.box.x + Number(x), y: t.box.y + Number(y) };
}

// AQSh joylashuvidagi harf/raqam kodlari — hodisani to'g'ridan-to'g'ri dasturga
// yuborishda kerak (keystroke oldindagi dasturga ketadi, key code esa aniq).
const ANSI = {
  a: 0, s: 1, d: 2, f: 3, h: 4, g: 5, z: 6, x: 7, c: 8, v: 9, b: 11, q: 12, w: 13,
  e: 14, r: 15, y: 16, t: 17, '1': 18, '2': 19, '3': 20, '4': 21, '6': 22, '5': 23,
  '=': 24, '9': 25, '7': 26, '-': 27, '8': 28, '0': 29, ']': 30, o: 31, u: 32,
  '[': 33, i: 34, p: 35, l: 37, j: 38, "'": 39, k: 40, ';': 41, '\\': 42,
  ',': 43, '/': 44, n: 45, m: 46, '.': 47, '`': 50,
};

function run(cmd, args, { timeout = 15000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 24 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        const msg = String(stderr || err.message || '').trim();
        return reject(new Error(msg.slice(0, 500) || 'buyruq bajarilmadi'));
      }
      resolve(String(stdout));
    });
  });
}

const osa = (script, timeout = 20000) => run('osascript', ['-e', script], { timeout });

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// Two overlapping captures used to pick the same name, and the first one to finish deleted
// the other's file mid-read. Name every temp file uniquely.
function tmpTag() { return `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; }

/** Accessibility is what System Events needs for clicking and typing; without it everything
 *  here fails with the same unhelpful -1719, so say so plainly instead. */
function accessibilityError(e) {
  const m = String(e && e.message || '');
  if (/-1719|not allowed assistive|osascript is not allowed/i.test(m)) {
    return new Error('Ruxsat yo‘q: Tizim sozlamalari → Maxfiylik → Maxsus imkoniyatlar (Accessibility) ichida AI Suhbat yoqilishi kerak.');
  }
  if (/-25211|is not allowed to send keystrokes/i.test(m)) {
    return new Error('Klaviatura ruxsati yo‘q: Maxsus imkoniyatlar (Accessibility) ro‘yxatiga AI Suhbat qo‘shilishi kerak.');
  }
  return null;
}

async function guarded(fn) {
  try { return await fn(); }
  catch (e) { throw accessibilityError(e) || e; }
}

// ---------- the screen ----------

/** Logical size of the main display, in points — the coordinate space clicks use. */
async function logicalScreen() {
  // Finder reports the desktop in points, which is exactly what `click at` expects.
  try {
    const out = await osa('tell application "Finder" to get bounds of window of desktop', 8000);
    const n = out.split(',').map(s => parseInt(s.trim(), 10)).filter(x => Number.isFinite(x));
    if (n.length === 4 && n[2] > 100 && n[3] > 100) return { width: n[2], height: n[3] };
  } catch (_) {}
  try {
    // Fallback: the window server's own idea of resolution, UI-looks-like value first.
    const out = await run('system_profiler', ['SPDisplaysDataType'], { timeout: 20000 });
    const look = out.match(/UI Looks like:\s*(\d+)\s*x\s*(\d+)/i);
    const res = out.match(/Resolution:\s*(\d+)\s*x\s*(\d+)/i);
    const m = look || res;
    if (m) return { width: parseInt(m[1], 10), height: parseInt(m[2], 10) };
  } catch (_) {}
  return { width: 1512, height: 982 };
}

/**
 * Take a picture of the screen, resized so 1 image pixel = 1 clickable point.
 * @param {{display?:number, window?:boolean, maxWidth?:number}} opts
 */
async function lookScreen({ display = 1, window: frontWindowOnly = false, maxWidth = 0, app = '' } = {}) {
  const screen = await logicalScreen();
  const out = path.join(os.tmpdir(), `suhbat-look-${tmpTag()}.png`);
  const args = ['-x', '-t', 'png'];
  let box = null;
  // AYNAN bitta dasturning oynasi — u boshqa oynalar ostida tursa ham. Egasining qolgan
  // ishi rasmga tushmaydi (maxfiylik), oyna oldinga ham chiqarilmaydi (xalaqit yo'q).
  if (app) {
    // windowTarget: oyna yig'ilgan/yopiq bo'lsa bir marta ochib qayta so'raydi (1.18.0) —
    // ilgari "oynasi topilmadi" degan xato bilan butun ish to'xtab qolardi.
    const t = await windowTarget(app);
    box = t.box;
    args.push('-o', '-l', String(t.box.id));
  } else if (frontWindowOnly) {
    // -o drops the window shadow, which otherwise shifts every coordinate by ~20px.
    args.push('-o', '-l', String(await frontWindowId()));
  } else if (display && display !== 1) {
    // Only pass -D when a specific display was asked for: an invalid index fails outright
    // with "could not create image from display", and the default already takes the main one.
    args.push('-D', String(display));
  }
  args.push(out);
  try {
    await run('screencapture', args, { timeout: 20000 });

    // 1.41.0: oyna rasmi OYNA eniga (nuqtalarda) keltiriladi — rasmdagi 1 piksel = 1 nuqta.
    // Ilgari oyna rasmi ham EKRAN eniga cho'zilardi va note "koordinata = bosiladigan"
    // degan ma'noni berardi; aslida rasm koordinatasi oynaga nisbatan edi, ya'ni bosish
    // oyna chap-yuqori burchagi qadar va masshtab qadar adashardi.
    const full = box ? box.w : screen.width;
    const target = maxWidth && maxWidth < full ? maxWidth : full;
    let resized = true;
    try {
      await run('sips', box ? ['--resampleWidth', String(target), out] : ['-Z', String(target), out], { timeout: 20000 });
    } catch (_) { resized = false; }

    // The scale must describe the image we actually produced, not the one we asked for.
    // Reporting 1 after a failed resize was the exact 2x miss this file warns about: the
    // capture is at retina size, so every coordinate read off it is double.
    let width = resized ? target : 0;
    if (!width) {
      try {
        const g = await run('sips', ['-g', 'pixelWidth', out], { timeout: 8000 });
        width = Number((/pixelWidth:\s*(\d+)/.exec(g) || [])[1]) || full;
      } catch (_) { width = full; }
    }
    const scale = full / width;
    const oneToOne = Math.abs(scale - 1) < 0.001;

    const b64 = fs.readFileSync(out).toString('base64');

    return {
      image: { mediaType: 'image/png', base64: b64 },
      screen,
      pointsPerPixel: Number(scale.toFixed(4)),
      origin: box ? { x: box.x, y: box.y, w: box.w, h: box.h } : undefined,
      note: app
        ? `"${app}" oynasining rasmi (fonda turgan bo‘lsa ham olindi, oldinga chiqarilmadi). `
          + (oneToOne ? 'Rasmdagi nuqtani ' : `Rasmdagi nuqtani ${scale.toFixed(3)} ga ko‘paytirib `)
          + `click({app:"${app}", x, y, in_window:true}) bilan bos — kursor qimirlamaydi. `
          + `(Oyna ekranda ${box.x},${box.y} dan boshlanadi.)`
        : frontWindowOnly
        ? 'Oldindagi oynaning rasmi.'
        : oneToOne
          ? `Ekran rasmi. Rasmdagi koordinata = bosiladigan koordinata (ekran ${screen.width}×${screen.height}).`
          // Saying "image coords = click coords" when they are not is how a click lands in
          // the wrong place with no error anywhere.
          : `Ekran rasmi KICHRAYTIRILGAN. Bosishdan oldin koordinatani ${scale.toFixed(3)} ga `
            + `KO‘PAYTIR (ekran ${screen.width}×${screen.height}, rasm eni ${width}).`,
    };
  } finally {
    try { fs.unlinkSync(out); } catch (_) {}
  }
}

async function frontWindowId() {
  const s = `tell application "System Events"
  set p to first application process whose frontmost is true
  tell p to return value of attribute "AXWindowNumber" of front window
end tell`;
  try {
    const out = await osa(s, 10000);
    const n = parseInt(String(out).trim(), 10);
    if (Number.isFinite(n) && n > 0) return n;
  } catch (_) {}
  throw new Error('Oldindagi oyna aniqlanmadi — butun ekranni oling.');
}

// ---------- the window as text ----------

const TREE_SCRIPT = `on run argv
  set theApp to item 1 of argv
  set maxRows to (item 2 of argv) as integer
  set out to ""
  set n to 0
  tell application "System Events"
    if theApp is "" then
      set p to first application process whose frontmost is true
    else
      set p to first application process whose name is theApp
    end if
    set out to "dastur: " & (name of p) & return
    tell p
      try
        set w to front window
        set out to out & "oyna: " & (name of w) & return
      on error
        set out to out & "oyna: (yo'q)" & return
        return out
      end try
      try
        set items_ to entire contents of front window
      on error
        return out & "(bu dastur ichini ko'rsatmaydi — ekran rasmini oling va koordinata bilan bosing)"
      end try
      repeat with e in items_
        if n is greater than or equal to maxRows then exit repeat
        try
          set r to role of e
          if r is in {"AXButton", "AXTextField", "AXTextArea", "AXStaticText", "AXMenuButton", "AXCheckBox", "AXRadioButton", "AXPopUpButton", "AXLink", "AXRow", "AXCell", "AXTabGroup", "AXSearchField", "AXComboBox", "AXImage"} then
            set lbl to ""
            try
              set lbl to (name of e) as text
            end try
            if lbl is "" then
              try
                set lbl to (title of e) as text
              end try
            end if
            if lbl is "" then
              try
                set lbl to (value of e) as text
              end try
            end if
            if lbl is "" then
              try
                set lbl to (description of e) as text
              end try
            end if
            if lbl is not "" then
              set pos to position of e
              set sz to size of e
              set cx to (item 1 of pos) + ((item 1 of sz) / 2)
              set cy to (item 2 of pos) + ((item 2 of sz) / 2)
              set shortR to r
              if (count of lbl) > 90 then set lbl to (text 1 thru 90 of lbl) & "..."
              set out to out & shortR & " | " & lbl & " | " & (cx as integer) & "," & (cy as integer) & return
              set n to n + 1
            end if
          end if
        end try
      end repeat
    end tell
  end tell
  return out
end run`;

/**
 * The frontmost (or named) app's window as a text list: role | label | click coordinate.
 * This is what a text-only engine acts on, and the most reliable way to click anything
 * the app bothers to name.
 */
async function uiTree({ app = '', limit = 120 } = {}) {
  return guarded(async () => {
    // `entire contents` is the slow part. A window that has not answered in twelve seconds
    // is not going to — fall through to reading the pixels instead of freezing on it.
    const out = await run('osascript', ['-e', TREE_SCRIPT, String(app || ''), String(Math.min(400, Math.max(10, limit)))], { timeout: 12000 });
    const text = String(out).trim();
    const rows = text.split('\n').filter(l => l.includes(' | ')).length;
    return {
      tree: text.slice(0, 12000),
      elements: rows,
      note: rows
        ? 'Har qator: turi | nomi | bosiladigan koordinata.'
        : 'Bu dastur elementlarini ko‘rsatmadi — ekran rasmini olib koordinata bilan bos.',
    };
  });
}

// O'Z OYNASINI O'QIB QO'YMASIN (1.18.0).
//
// Egasi "Telegramdan oxirgi xabarlarni o'qib ber" dedi; ilova esa olti marta "ekranda faqat
// o'zimizning suhbatimiz ko'rinyapti" dedi va ruxsatdan gumon qildi. Sabab ruxsat emas edi:
// OCR BUTUN EKRANNI o'qiydi, eng oldinda esa ko'pincha AI Suhbat oynasi turadi — ya'ni ilova
// o'z interfeysini "ekran" deb o'qib, o'z so'zlarini Telegram xabari deb ko'rsatardi.
// Ikki qadam bilan yopildi: (1) `app` berilsa AYNAN o'sha oyna rasmidan o'qiladi (ostida
// tursa ham), (2) baribir o'z oynasi o'qilsa — buni TAN OLADI va jim o'tmaydi.
const SELF_MARKS = [
  'AI Suhbat', 'Tinglayapman', 'Suhbatni boshlash', 'TIZIM TAYYOR', 'O‘YLAYAPTI',
  'ESHITYAPTI', 'GAPIRYAPTI', 'TAYYOR BUYRUQLAR', 'Kompyuterim', 'Suhbatni tugatish',
];
function looksLikeSelf(lines) {
  const text = (Array.isArray(lines) ? lines : []).map(l => String(l.text || l)).join('\n');
  if (!text) return false;
  let hits = 0;
  for (const m of SELF_MARKS) if (text.includes(m)) hits++;
  return hits >= 2;
}

/**
 * AYNAN bitta dasturning oynasini o'qish uchun rasm manzili: oyna id + joyi.
 * Oyna topilmasa (yig'ilgan, yopilgan) bir marta dasturni ochib qayta so'raydi — "oyna yo'q"
 * degan javob bilan to'xtab qolmaslik uchun.
 */
async function windowTarget(app) {
  try {
    return { box: await quiet.windowBox({ app }), opened: false };
  } catch (e) {
    // Ochish buyrug'i yiqilsa ham oynani QAYTA so'raymiz: oyna shu orada paydo bo'lgan
    // bo'lishi mumkin, va "oyna yo'q" deb birinchi urinishda to'xtab qolish kerak emas.
    try { await run('open', ['-a', app], { timeout: 15000 }); } catch (_) {}
    await new Promise(r => setTimeout(r, 1200));
    try {
      return { box: await quiet.windowBox({ app }), opened: true };
    } catch (_) { throw e; }
  }
}

/**
 * Everything readable in the front window, as plain text.
 * The accessibility tree first, because it is exact. Telegram, Figma and most Qt/Electron
 * apps expose nothing there, so fall through to reading the pixels — otherwise the answer
 * to "Telegramda nima deyapti" would be "ko'rmayapman" in exactly the app he asked about.
 */
async function screenText({ app = '', limit = 200, force_ocr = false } = {}) {
  let texts = [];
  let window = '';
  if (!force_ocr) {
    try {
      const t = await uiTree({ app, limit });
      const rows = String(t.tree).split('\n');
      window = (rows.find(l => l.startsWith('oyna:')) || '').replace('oyna:', '').trim();
      for (const l of rows) {
        const parts = l.split(' | ');
        if (parts.length >= 2 && /AXStaticText|AXTextArea|AXTextField|AXCell|AXRow|AXLink/.test(parts[0])) {
          const v = parts[1].trim();
          if (v && !texts.includes(v)) texts.push(v);
        }
      }
    } catch (_) { /* fall through to the pixels */ }
  }

  // Three lines of chrome is not a readable window; treat it as nothing and read the screen.
  if (texts.length >= 4 && !force_ocr) {
    return { text: texts.join('\n').slice(0, 10000), lines: texts.length, window, source: 'oyna' };
  }

  const screen = await logicalScreen();
  // `app` berilgan bo'lsa — faqat O'SHA oynaning rasmi (boshqa oynalar ostida tursa ham).
  let r = null, opened = false, scoped = false, boxErr = '';
  if (app) {
    try {
      const t = await windowTarget(app);
      opened = t.opened;
      scoped = true;
      r = await ocr.readScreen({ screen, windowId: t.box.id, box: t.box, minConfidence: 0.3 });
    } catch (e) { boxErr = String(e.message || e).slice(0, 200); }
  }
  if (!r) r = await ocr.readScreen({ screen, minConfidence: 0.3 });

  if (!r.lines.length) {
    return {
      text: texts.join('\n') || '(matn topilmadi)',
      lines: texts.length,
      window,
      source: texts.length ? 'oyna' : 'yo‘q',
      note: (boxErr ? `${boxErr}. ` : '')
        + 'Na oyna ichidan, na ekrandan matn o‘qilmadi. Ekranni yozib olish ruxsati borligini tekshir.',
    };
  }
  // Oyna rasmi emas, butun ekran o'qilgan va o'qilgani O'ZIMIZNING oynamiz bo'lsa — aytamiz.
  const self = !scoped && looksLikeSelf(r.lines);
  return {
    text: ocr.toText(r.lines, limit),
    lines: r.lines.length,
    window: scoped ? app : window,
    source: scoped ? 'oyna rasmi (OCR)' : 'ekran (OCR)',
    self: self || undefined,
    broughtFront: opened || undefined,
    note: self
      ? 'DIQQAT: bu MENING o‘z oynam (AI Suhbat), egasi so‘ragan dastur emas — bu matnni egasiga '
        + 'o‘qib bermaslik kerak. read_text_on_screen({app:"<dastur nomi>"}) bilan QAYTA o‘qi.'
      : (scoped
        ? `Matn AYNAN "${app}" oynasining rasmidan o‘qildi${opened ? ' (oyna yig‘ilgan edi, ochildi)' : ''}. `
          + 'Bosish kerak bo‘lsa find_on_screen({query, app}) bilan koordinatasini ol.'
        : 'Matn butun ekran rasmidan o‘qildi — qaysi dasturdan ekani aniq emas. Aniq dastur kerak '
          + 'bo‘lsa app parametrini ber. Bosish uchun find_on_screen bilan koordinatasini ol.'),
  };
}

/**
 * Find text on screen and get the coordinate to click. This is the reliable way to pick a
 * chat, a row or a button in an app that names nothing — read the pixels, then click them.
 */
async function findOnScreen({ query, limit = 8, app = '' } = {}) {
  if (!query) throw new Error('nima qidirilsin?');
  const screen = await logicalScreen();
  // `app` bilan — AYNAN o'sha oyna ichidan qidiriladi, ya'ni qaytgan koordinata o'sha
  // oynaning ichida bo'ladi. Ilgari koordinata eng oldindagi oynadan (ko'pincha o'zimizdan)
  // kelardi va `click` bizning tugmamizni bosardi (1.18.0).
  let r = null, scoped = false, boxErr = '';
  if (app) {
    try {
      const t = await windowTarget(app);
      scoped = true;
      r = await ocr.readScreen({ screen, windowId: t.box.id, box: t.box, minConfidence: 0.25 });
    } catch (e) { boxErr = String(e.message || e).slice(0, 200); }
  }
  if (!r) r = await ocr.readScreen({ screen, minConfidence: 0.25 });
  const hits = ocr.find(r.lines, query).slice(0, Math.min(8, Math.max(1, limit)));
  if (!hits.length) {
    return {
      found: 0,
      where: scoped ? app : 'ekran',
      note: (boxErr ? `${boxErr}. ` : '')
        + `"${query}" ${scoped ? `"${app}" oynasida` : 'ekranda'} ko‘rinmadi. Varaqlab ko‘r (scroll) `
        + 'yoki qidiruvni ishlat (press_keys "cmd+f").',
    };
  }
  return {
    found: hits.length,
    where: scoped ? app : 'ekran',
    self: (!scoped && looksLikeSelf(r.lines)) || undefined,
    matches: hits.map(h => ({ text: h.text, x: h.x, y: h.y })),
    note: scoped
      ? 'Bosish uchun click vositasiga x,y ni ber.'
      : 'Koordinata BUTUN EKRANDAN olindi — eng oldindagi oyna meni o‘zim bo‘lishi mumkin. '
        + 'Aniq dastur kerak bo‘lsa app parametrini ber.',
  };
}

// ---------- the hands ----------

/**
 * Click. Prefer `element` (the app's own name for the thing) and fall back to x/y.
 * @param {{element?:string, x?:number, y?:number, app?:string, double?:boolean, right?:boolean}} a
 */
async function click({ element, x, y, app = '', double = false, right = false, in_window = false } = {}) {
  return guarded(async () => {
    if (element) {
      const target = app ? `application process (item 1 of argv)` : `(first application process whose frontmost is true)`;
      const verb = right ? 'perform action "AXShowMenu" of' : 'click';
      // Search the whole window rather than a fixed path: the same button lives at a
      // different depth in every app. Tugma nomi argv orqali — "Yuborish"/"Отправить"
      // kabi nomlar skript ichida buzilib ketmasin.
      const body = `set want to item 2 of argv
tell application "System Events"
  tell ${target}
    set hits to (every UI element of front window whose name is want)
    if (count of hits) is 0 then
      set hits to {}
      repeat with e in (entire contents of front window)
        try
          if (name of e is want) or (title of e is want) or (description of e is want) then
            set end of hits to e
            exit repeat
          end if
        end try
      end repeat
    end if
    if (count of hits) is 0 then error "topilmadi"
    ${verb} (item 1 of hits)
  end tell
end tell`;
      try {
        await quiet.osaArgs(body, [app, element], 30000);
        if (double) await sleep(80);
        return { ok: true, clicked: element };
      } catch (e) {
        if (!(Number.isFinite(x) && Number.isFinite(y))) {
          throw new Error(`"${element}" topilmadi. Ekran rasmini olib koordinata bilan bosing.`);
        }
        // named click failed but we were given a coordinate too — fall through
      }
    }
    if (!(Number.isFinite(Number(x)) && Number.isFinite(Number(y)))) throw new Error('element yoki x,y kerak');
    x = Number(x); y = Number(y);
    if (in_window) ({ x, y } = await toScreen(app, x, y));
    // 1.41.0: koordinata bilan bosish ham KURSORSIZ. `app` berilsa hodisa AYNAN o'sha
    // dasturning pid'iga yuboriladi — ekrandagi kursor qimirlamaydi, egasining oldidagi
    // dasturga hech narsa tushmaydi, oyna boshqa oynalar ostida tursa ham. Yetib borgani
    // oyna rasmi bilan tekshiriladi; yetib bormasa — ekran OVOZ bilan e'lon qilinib olinadi.
    if (quietOn()) {
      const at = `${Math.round(x)},${Math.round(y)}`;
      if (app) {
        const r = await bgPointer(app, x, y, ({ pid, win }) => quiet.mouseToPid({
          pid, windowId: win, x, y, button: right ? 'right' : 'left', clicks: double ? 2 : 1,
        }));
        if (r.ok) {
          return { ok: true, clicked: at, how: 'fon: kursorsiz, dasturning o‘ziga', quiet: true,
            verified: r.verified || undefined,
            note: r.verified ? undefined : 'Natijani read_text_on_screen app bilan tekshir.' };
        }
      }
      if (QUIET_MODE === 'always') {
        throw new Error('Fon rejimi “hech qachon xalaqit berma”da: koordinata bilan bosilmaydi'
          + (app ? ` — "${app}" kursorsiz bosishni qabul qilmadi` : ' — `app` berilmadi')
          + '. read_window bilan tugma NOMINI toping va click element: "<nom>", app: "<dastur>" bilan bosing.');
      }
      const b = await borrow(app, async () => {
        if (right) await cgClick(x, y, 'right');
        else { await cgClick(x, y, 'left'); if (double) { await sleep(60); await cgClick(x, y, 'left'); } }
        return true;
      }, 'bosish uchun');
      if (!b.allowed) throw new Error(b.error || 'ekranni olib bo‘lmadi');
      return { ok: true, clicked: at, how: 'ekran e’lon qilib olindi, keyin joyiga qaytarildi', quiet: false };
    }
    const at = `{${Math.round(x)}, ${Math.round(y)}}`;
    if (right) {
      // System Events' `click at` is left-button only; right-click needs the event tap.
      await cgClick(x, y, 'right');
    } else if (double) {
      await osa(`tell application "System Events" to click at ${at}`, 15000);
      await sleep(60);
      await osa(`tell application "System Events" to click at ${at}`, 15000);
    } else {
      await osa(`tell application "System Events" to click at ${at}`, 15000);
    }
    return { ok: true, clicked: `${Math.round(x)},${Math.round(y)}` };
  });
}

/**
 * SICHQONCHA BILAN TORTISH (1.19.0).
 *
 * Nega kerak: bosish va yozish bilan qilinmaydigan ishlar — faylni papkaga ko'chirish,
 * Premiere'da klipni surish, slider'ni (ovoz, yorqinlik, trimmer) qo'yish, oynani
 * sarlavhasidan tortib ko'chirish, ro'yxatda bir nechta elementni belgilash. Ilgari
 * bularning birortasi ham qilinmasdi: `click` faqat bir nuqtani bosardi.
 *
 * Harakat BO'LAKLARGA bo'lib yuboriladi (`steps`): bir sakrashda tashlangan drag'ni
 * ko'p dastur (Finder, Premiere, Figma) umuman sezmaydi — ular harakat hodisalarini kutadi.
 */
async function drag({ from_x, from_y, to_x, to_y, steps = 12, hold_ms = 120, button = 'left', app = '', in_window = false } = {}) {
  const nums = [from_x, from_y, to_x, to_y].map(v => Number(v));
  if (nums.some(v => !Number.isFinite(v))) throw new Error('from_x, from_y, to_x, to_y kerak');
  let [x1, y1, x2, y2] = nums.map(Math.round);
  if (in_window) {
    const a = await toScreen(app, x1, y1); const b = await toScreen(app, x2, y2);
    [x1, y1, x2, y2] = [a.x, a.y, b.x, b.y].map(Math.round);
  }
  // 1.41.0: tortish ham avval KURSORSIZ — dasturning pid'iga. Ilgari drag fon rejimiga
  // umuman qaramasdi: har safar egasining kursorini olib ketardi.
  if (quietOn() && app) {
    const r = await bgPointer(app, x1, y1, ({ pid, win }) => quiet.dragToPid({
      pid, windowId: win, x1, y1, x2, y2, steps, holdMs: hold_ms, button,
    }));
    if (r.ok) {
      return { ok: true, dragged: `${x1},${y1} → ${x2},${y2}`, how: 'fon: kursorsiz, dasturning o‘ziga',
        quiet: true, verified: r.verified || undefined,
        note: r.verified ? undefined : 'Natijani qayta o‘qib tekshir.' };
    }
  }
  if (quietOn()) {
    if (QUIET_MODE === 'always') {
      throw new Error('Fon rejimi “hech qachon xalaqit berma”da: tortish kursorsiz bo‘lmadi'
        + (app ? '' : ' (`app` berilmadi)') + ' — ekranga tegmadim.');
    }
    const b = await borrow(app, () => dragGlobal(x1, y1, x2, y2, { steps, hold_ms, button }), 'tortish uchun');
    if (!b.allowed) throw new Error(b.error || 'ekranni olib bo‘lmadi');
    return { ...b.result, how: 'ekran e’lon qilib olindi, keyin joyiga qaytarildi', quiet: false };
  }
  return dragGlobal(x1, y1, x2, y2, { steps, hold_ms, button });
}

/** Haqiqiy kursor bilan tortish (faqat ekran olinganda yoki fon rejimi o'chiq bo'lsa). */
async function dragGlobal(x1, y1, x2, y2, { steps = 12, hold_ms = 120, button = 'left' } = {}) {
  const n = Math.min(60, Math.max(2, parseInt(steps, 10) || 12));
  const hold = Math.min(3000, Math.max(0, parseInt(hold_ms, 10) || 0));
  const right = String(button).toLowerCase() === 'right';
  const down = right ? 3 : 1;
  const up = right ? 4 : 2;
  const dragged = right ? 7 : 6;
  const btn = right ? 1 : 0;
  const js = `ObjC.import('CoreGraphics');
function ev(type, x, y) {
  var e = $.CGEventCreateMouseEvent($(), type, $.CGPointMake(x, y), ${btn});
  $.CGEventPost(0, e);
}
ev(5, ${x1}, ${y1});
delay(0.05);
ev(${down}, ${x1}, ${y1});
delay(${(hold / 1000).toFixed(3)});
for (var i = 1; i <= ${n}; i++) {
  var t = i / ${n};
  ev(${dragged}, Math.round(${x1} + (${x2} - ${x1}) * t), Math.round(${y1} + (${y2} - ${y1}) * t));
  delay(0.02);
}
delay(0.05);
ev(${up}, ${x2}, ${y2});
"ok"`;
  await run('osascript', ['-l', 'JavaScript', '-e', js], { timeout: 30000 });
  return { ok: true, dragged: `${x1},${y1} → ${x2},${y2}`, steps: n };
}

/**
 * KUTISH — matn paydo bo'lguncha (1.19.0).
 *
 * Nega kerak: bosgandan keyin oyna darhol o'zgarmaydi (chat yuklanadi, dialog chiqadi,
 * Premiere o'ylaydi). Ilgari yo'l `wait` bilan KO'R kutish edi: 2 soniya kutib, natijani
 * o'qib, topmasa "bajarilmadi" deyilardi. Endi natijaning O'ZINI kutadi, ya'ni ortiqcha
 * kutish ham, erta xulosa ham yo'q.
 */
async function waitFor({ text, app = '', timeout_ms = 15000, every_ms = 900 } = {}) {
  const want = String(text || '').trim().toLowerCase();
  if (!want) throw new Error('nimani kutish kerakligini ayt (text)');
  const limit = Math.min(120000, Math.max(1000, parseInt(timeout_ms, 10) || 15000));
  const gap = Math.min(5000, Math.max(200, parseInt(every_ms, 10) || 900));
  const t0 = Date.now();
  let looks = 0, lastErr = '';
  for (;;) {
    looks++;
    try {
      const r = await screenText({ app, limit: 200 });
      if (!r.self && String(r.text || '').toLowerCase().includes(want)) {
        return { ok: true, found: true, waitedMs: Date.now() - t0, looks, where: r.window || (app || 'ekran') };
      }
    } catch (e) { lastErr = String(e.message || e).slice(0, 160); }
    if (Date.now() - t0 >= limit) {
      return {
        ok: false, found: false, waitedMs: Date.now() - t0, looks,
        error: lastErr || undefined,
        note: `"${text}" ${limit / 1000} soniyada chiqmadi. Boshqa yo‘l sina: varaqla (scroll), `
          + 'oynani qayta o‘qi (read_text_on_screen app bilan) yoki boshqa qadamdan bor. '
          + '“Bajardim” DEMA.',
      };
    }
    await sleep(gap);
  }
}

/**
 * MENYUNI KO'RISH (1.19.0).
 *
 * `menu_click` ko'r edi: bandning AYNAN nomini bilmasa model taxmin qilardi ("File > Export"
 * aslida "File > Export As…" bo'lsa xato), xato bo'lsa esa "imkonim yo'q" deyilardi.
 * Endi menyuni O'QIB, keyin bosadi.
 */
async function menuList({ app = '', menu: name = '' } = {}) {
  return guarded(async () => {
    const target = app ? 'application process (item 1 of argv)' : '(first application process whose frontmost is true)';
    if (!name) {
      const body = `tell application "System Events"
  tell ${target}
    set out to name of every menu bar item of menu bar 1
  end tell
  set text item delimiters to linefeed
  return out as text
end tell`;
      const raw = await quiet.osaArgs(body, [String(app || '')], 15000);
      const menus = String(raw).split('\n').map(v => v.trim()).filter(Boolean);
      return { menus, count: menus.length, note: 'Bandlarini ko‘rish: menu_list({app, menu:"File"}).' };
    }
    const body = `set want to item 2 of argv
tell application "System Events"
  tell ${target}
    set out to name of every menu item of menu 1 of (first menu bar item of menu bar 1 whose name is want)
  end tell
  set text item delimiters to linefeed
  return out as text
end tell`;
    const raw = await quiet.osaArgs(body, [String(app || ''), String(name)], 15000);
    const items = String(raw).split('\n').map(v => v.trim()).filter(v => v && v !== 'missing value');
    return {
      menu: name, items, count: items.length,
      note: items.length
        ? `Bosish: menu_click({app, path:["${name}","<band nomi>"]}). Nomni AYNAN shu ro‘yxatdan ol.`
        : 'Bu menyu bandlarini ko‘rsatmadi — ekran rasmidan (see_screen app bilan) qarab bos.',
    };
  });
}

const WIN_ACTIONS = ['minimize', 'unminimize', 'close', 'fullscreen', 'unfullscreen', 'move', 'resize', 'center', 'front', 'next'];

/**
 * OYNANI BOSHQARISH (1.19.0).
 *
 * Ilgari faqat `arrange_windows` bor edi (tayyor joylashuvlar) — ya'ni "yig'ib qo'y",
 * "yop", "to'liq ekranga o'tkaz", "o'ngga sur", "ikkinchi oynasiga o't" degan oddiy
 * iltimoslarning birortasi bajarilmasdi.
 */
async function windowControl({ app = '', action = '', x, y, width, height, index = 1 } = {}) {
  const act = String(action || '').toLowerCase();
  if (!WIN_ACTIONS.includes(act)) throw new Error(`action: ${WIN_ACTIONS.join(', ')}`);
  return guarded(async () => {
    const target = app ? 'application process (item 1 of argv)' : '(first application process whose frontmost is true)';
    const i = Math.min(20, Math.max(1, parseInt(index, 10) || 1));
    let body;
    if (act === 'minimize' || act === 'unminimize') {
      body = `tell application "System Events"
  tell ${target}
    set value of attribute "AXMinimized" of window ${i} to ${act === 'minimize' ? 'true' : 'false'}
  end tell
end tell
return "ok"`;
    } else if (act === 'close') {
      body = `tell application "System Events"
  tell ${target}
    click button 1 of window ${i}
  end tell
end tell
return "ok"`;
    } else if (act === 'fullscreen' || act === 'unfullscreen') {
      body = `tell application "System Events"
  tell ${target}
    set value of attribute "AXFullScreen" of window ${i} to ${act === 'fullscreen' ? 'true' : 'false'}
  end tell
end tell
return "ok"`;
    } else if (act === 'front') {
      body = `tell application "System Events"
  tell ${target}
    perform action "AXRaise" of window ${i}
  end tell
end tell
return "ok"`;
    } else if (act === 'next') {
      body = `tell application "System Events"
  tell ${target}
    set n to count of windows
    if n < 2 then return "bitta oyna"
    perform action "AXRaise" of window 2
  end tell
end tell
return "ok"`;
    } else if (act === 'center') {
      const scr = await logicalScreen();
      body = `tell application "System Events"
  tell ${target}
    set z to size of window ${i}
    set position of window ${i} to {((${scr.width} - (item 1 of z)) / 2) as integer, ((${scr.height} - (item 2 of z)) / 2) as integer}
  end tell
end tell
return "ok"`;
    } else if (act === 'move') {
      const nx = Number(x), ny = Number(y);
      if (!Number.isFinite(nx) || !Number.isFinite(ny)) throw new Error('move uchun x va y kerak');
      body = `tell application "System Events"
  tell ${target}
    set position of window ${i} to {${Math.round(nx)}, ${Math.round(ny)}}
  end tell
end tell
return "ok"`;
    } else {
      const w = Number(width), h = Number(height);
      if (!Number.isFinite(w) || !Number.isFinite(h)) throw new Error('resize uchun width va height kerak');
      body = `tell application "System Events"
  tell ${target}
    set size of window ${i} to {${Math.round(w)}, ${Math.round(h)}}
  end tell
end tell
return "ok"`;
    }
    const out = await quiet.osaArgs(body, [String(app || '')], 20000);
    // Natija QAYTA O'QILADI: "yig'dim" deb aytib, oyna joyida qolishi 1.15.x dagi
    // "aytadi-yu aslida unday emas" turkumining o'zi.
    let after = null;
    try {
      const chk = `tell application "System Events"
  tell ${target}
    set w to window ${i}
    set p to position of w
    set z to size of w
    return ((value of attribute "AXMinimized" of w) as text) & "," & (item 1 of p) & "," & (item 2 of p) & "," & (item 1 of z) & "," & (item 2 of z)
  end tell
end tell`;
      const v = String(await quiet.osaArgs(chk, [String(app || '')], 10000)).trim().split(',');
      after = { minimized: v[0] === 'true', x: parseInt(v[1], 10), y: parseInt(v[2], 10), w: parseInt(v[3], 10), h: parseInt(v[4], 10) };
    } catch (_) { /* yig'ilgan oynani o'qib bo'lmasligi normal */ }
    return { ok: true, action: act, app: app || 'oldindagi dastur', result: String(out).trim(), after };
  });
}

/** Mouse events through CoreGraphics, for the things System Events cannot do. */
async function cgClick(x, y, button = 'left') {
  const down = button === 'right' ? 3 : 1;
  const up = button === 'right' ? 4 : 2;
  const btn = button === 'right' ? 1 : 0;
  const js = `ObjC.import('CoreGraphics');
var p = $.CGPointMake(${Math.round(x)}, ${Math.round(y)});
var d = $.CGEventCreateMouseEvent($(), ${down}, p, ${btn});
$.CGEventPost(0, d);
delay(0.05);
var u = $.CGEventCreateMouseEvent($(), ${up}, p, ${btn});
$.CGEventPost(0, u);
"ok"`;
  await run('osascript', ['-l', 'JavaScript', '-e', js], { timeout: 15000 });
}

/**
 * Matn yozish. Fon rejimida uch bosqich, har biri oldingisi ishlamaganda:
 *   1. Maydonga to'g'ridan-to'g'ri qiymat yozish (Accessibility) — klaviatura ishlatilmaydi,
 *      egasining oldidagi dasturga BITTA harf ham tushmaydi.
 *   2. Klaviatura hodisasini AYNAN o'sha dasturning pid'iga yuborish — fokus o'zgarmaydi.
 *   3. Fokusni bir lahzaga qarzga olib yozish va hammasini joyiga qaytarish —
 *      faqat egasi klaviaturaga tegmayotgan bo'lsa.
 */
async function type({ text, app = '', element = '', replace = false } = {}) {
  if (!text) throw new Error('matn kerak');
  if (quietOn() && app) {
    await quiet.launchQuiet(app).catch(() => {});
    try {
      const r = await quiet.axSetValue({ app, element, text, append: !replace });
      return { ok: true, typed: String(text).slice(0, 80), how: 'fon: maydonga yozildi', quiet: true };
    } catch (_) { /* 2-bosqich */ }
    try {
      const pid = await quiet.appPid(app);
      if (pid) {
        await quiet.textToPid({ pid, text: String(text) });
        return { ok: true, typed: String(text).slice(0, 80), how: 'fon: dasturga hodisa', quiet: true };
      }
    } catch (_) { /* 3-bosqich */ }
    const b = await borrow(app, async () => { await typeByKeyboard(String(text)); return true; });
    if (!b.allowed) throw new Error(b.error);
    return { ok: true, typed: String(text).slice(0, 80), how: 'fokus qarzga olindi va qaytarildi', quiet: false };
  }
  if (QUIET_MODE === 'always' && !app) {
    throw new Error('Fon rejimi “hech qachon xalaqit berma”da: matn qaysi dasturga yozilishini ayting '
      + '(type_text app: "Telegram") — aks holda u egasining oldidagi dasturga tushadi.');
  }
  return guarded(async () => {
    if (app) await focusApp({ app });
    // A newline inside a keystroke string is a Return press. In Telegram, WhatsApp, Slack —
    // every chat app — that SENDS the half-written message. Type each line, then ask for a
    // soft break (shift+Return), which is what a person does.
    const lines = String(text).split(/\r?\n/);
    for (let li = 0; li < lines.length; li++) {
      if (li > 0) {
        await osa('tell application "System Events" to key code 36 using {shift down}', 15000);
        await sleep(40);
      }
      // Chunked: a single very long keystroke string gets truncated by System Events.
      const chunks = lines[li].match(/[\s\S]{1,200}/g) || [];
      for (const c of chunks) {
        await quiet.osaArgs('tell application "System Events" to keystroke (item 1 of argv)', [c], 25000);
        await sleep(30);
      }
    }
    return { ok: true, typed: String(text).slice(0, 80), lines: lines.length };
  });
}

/** Klaviatura bilan yozish (oldindagi dasturga). Faqat fokus bizda bo'lganda. */
async function typeByKeyboard(text) {
  const lines = String(text).split(/\r?\n/);
  for (let li = 0; li < lines.length; li++) {
    if (li > 0) { await osa('tell application "System Events" to key code 36 using {shift down}', 15000); await sleep(40); }
    for (const c of (lines[li].match(/[\s\S]{1,200}/g) || [])) {
      // Matn argv orqali: skript ichiga yozilsa "–" kabi belgilar "вАУ" bo'lib buziladi.
      await quiet.osaArgs('tell application "System Events" to keystroke (item 1 of argv)', [c], 25000);
      await sleep(30);
    }
  }
}

const KEY_CODES = {
  enter: 36, return: 36, tab: 48, space: 49, delete: 51, backspace: 51,
  escape: 53, esc: 53, left: 123, right: 124, down: 125, up: 126,
  home: 115, end: 119, pageup: 116, pagedown: 121, forwarddelete: 117,
  f1: 122, f2: 120, f3: 99, f4: 118, f5: 96, f6: 97, f11: 103, f12: 111,
};

/**
 * Press a key or a combination: "cmd+f", "enter", "cmd+shift+4", "down".
 */
function parseKeys(keys) {
  const parts = String(keys || '').toLowerCase().split('+').map(s => s.trim()).filter(Boolean);
  const mods = [];
  let key = '';
  for (const p of parts) {
    if (['cmd', 'command', '⌘'].includes(p)) mods.push('command down');
    else if (['shift', '⇧'].includes(p)) mods.push('shift down');
    else if (['alt', 'option', 'opt', '⌥'].includes(p)) mods.push('option down');
    else if (['ctrl', 'control', '⌃'].includes(p)) mods.push('control down');
    else key = p;
  }
  if (!key) throw new Error(`tugma tushunarsiz: ${keys}`);
  return { mods, key, code: KEY_CODES[key] != null ? KEY_CODES[key] : null };
}

/**
 * Tugma bosish. Fon rejimida va dastur nomi berilsa — hodisa AYNAN o'sha dasturga
 * yuboriladi (`CGEventPostToPid`), shuning uchun egasining oldidagi dasturga tushmaydi.
 * Dastur nomi berilmasa hodisa OLDINDAGI dasturga ketadi, ya'ni egasining ishiga —
 * shuning uchun 'always' rejimida bu rad etiladi.
 */
async function press({ keys, repeat = 1, app = '' } = {}) {
  if (!keys) throw new Error('tugma kerak');
  if (quietOn() && app) {
    const { mods, key, code } = parseKeys(keys);
    const pid = await quiet.appPid(app);
    const kc = code != null ? code : ANSI[key];
    if (pid && kc != null) {
      let flags = 0;
      for (const m of mods) {
        if (m.startsWith('command')) flags |= quiet.FLAG.cmd;
        else if (m.startsWith('shift')) flags |= quiet.FLAG.shift;
        else if (m.startsWith('option')) flags |= quiet.FLAG.alt;
        else if (m.startsWith('control')) flags |= quiet.FLAG.ctrl;
      }
      const n = Math.min(50, Math.max(1, parseInt(repeat, 10) || 1));
      try {
        for (let i = 0; i < n; i++) { await quiet.keyToPid({ pid, code: kc, flags }); if (i < n - 1) await sleep(40); }
        return { ok: true, pressed: keys, repeat: n, how: 'fon: dasturga hodisa', quiet: true };
      } catch (_) { /* fokusni qarzga olamiz */ }
    }
    const b = await borrow(app, async () => { await pressByKeyboard(keys, repeat); return true; });
    if (!b.allowed) throw new Error(b.error);
    return { ok: true, pressed: keys, how: 'fokus qarzga olindi va qaytarildi', quiet: false };
  }
  if (QUIET_MODE === 'always' && !app) {
    throw new Error('Fon rejimi “hech qachon xalaqit berma”da: qaysi dasturga bosilishini ayting '
      + '(press_keys app: "Telegram") — aks holda tugma egasining oldidagi dasturga tushadi.');
  }
  return guarded(async () => {
    const { mods, key, code } = parseKeys(keys);
    const using = mods.length ? ` using {${mods.join(', ')}}` : '';
    const n = Math.min(50, Math.max(1, parseInt(repeat, 10) || 1));
    for (let i = 0; i < n; i++) {
      if (code != null) await osa(`tell application "System Events" to key code ${code}${using}`, 15000);
      else await quiet.osaArgs(`tell application "System Events" to keystroke (item 1 of argv)${using}`, [key], 15000);
      if (i < n - 1) await sleep(40);
    }
    return { ok: true, pressed: keys, repeat: n };
  });
}

/** Klaviatura bilan bosish (oldindagi dasturga). Faqat fokus bizda bo'lganda. */
async function pressByKeyboard(keys, repeat = 1) {
  const { mods, key, code } = parseKeys(keys);
  const using = mods.length ? ` using {${mods.join(', ')}}` : '';
  const n = Math.min(50, Math.max(1, parseInt(repeat, 10) || 1));
  for (let i = 0; i < n; i++) {
    if (code != null) await osa(`tell application "System Events" to key code ${code}${using}`, 15000);
    else await quiet.osaArgs(`tell application "System Events" to keystroke (item 1 of argv)${using}`, [key], 15000);
    if (i < n - 1) await sleep(40);
  }
}

/**
 * Varaqlash KURSORSIZ va FOKUSSIZ (1.41.0). Ilgari `scroll` da `app` umuman yo'q edi:
 * tugmalar OLDINDAGI dasturga (egasining ishiga) ketardi, g'ildirak hodisasi esa kursor
 * TURGAN oynani varaqlardi. Endi uch pog'ona:
 *   1. Accessibility — varaqlash chizig'iga qiymat yoziladi (klaviatura ham, sichqoncha ham yo'q),
 *   2. g'ildirak hodisasi dasturning pid'iga, oyna o'rtasida (rasm bilan tekshiriladi),
 *   3. Page Up/Down / Home / End / strelka tugmasi pid'ga.
 */
async function scrollQuiet({ app, dir, amount }) {
  const n = Math.min(40, Math.max(1, parseInt(amount, 10) || 5));
  try {
    const a = await quiet.axScroll({ app, direction: dir, amount: n });
    if (a.moved === true) return { ok: true, scrolled: `${dir} (${n})`, how: 'fon: accessibility', quiet: true };
    if (a.moved === false && (dir === 'top' || dir === 'bottom' || a.after === 0 || a.after === 1)) {
      return { ok: true, scrolled: dir, how: 'fon: accessibility', quiet: true, note: 'Allaqachon chetida — varaqlashga joy yo‘q.' };
    }
  } catch (_) { /* keyingi pog'ona */ }
  let wins = [];
  try { wins = await quiet.windowsOf(app); } catch (_) {}
  const w = wins[0];
  if (w && dir !== 'top' && dir !== 'bottom') {
    const px = n * 40;
    const dy = dir === 'up' ? px : dir === 'down' ? -px : 0;
    const dx = dir === 'left' ? px : dir === 'right' ? -px : 0;
    const cx = Math.round(w.x + w.w / 2), cy = Math.round(w.y + w.h / 2);
    const r = await bgPointer(app, cx, cy, ({ pid, win }) => quiet.scrollToPid({ pid, windowId: win, x: cx, y: cy, dy, dx }));
    if (r.ok && r.verified) return { ok: true, scrolled: `${dir} (${n})`, how: 'fon: g‘ildirak dasturga', quiet: true };
  }
  const pid = await quiet.appPid(app);
  if (!pid) return null;
  const code = { up: 116, down: 121, top: 115, bottom: 119, left: 123, right: 124 }[dir] || 121;  // PgUp/PgDn/Home/End/←/→
  const times = (dir === 'top' || dir === 'bottom') ? 1 : Math.max(1, Math.round(n / 5));
  for (let i = 0; i < times; i++) { await quiet.keyToPid({ pid, code }); if (i < times - 1) await sleep(60); }
  return { ok: true, scrolled: `${dir} (${times} sahifa)`, how: 'fon: tugma dasturga', quiet: true,
    note: 'Natijani read_text_on_screen app bilan tekshir.' };
}

/**
 * Scroll. Arrow and page keys first because they work in every app; the wheel event is
 * for the ones that ignore the keyboard.
 */
async function scroll({ direction = 'down', amount = 5, wheel = false, app = '' } = {}) {
  const dir = String(direction).toLowerCase();
  if (app && quietOn()) {
    const r = await scrollQuiet({ app, dir, amount });
    if (r) return r;
  }
  if (wheel) {
    // Unit 0 is pixels, so `amount: 5` scrolled five pixels — visually nothing, and the model
    // would conclude the page had not moved. One notch of a real wheel is about 40 px, so
    // treat `amount` as notches, the way every caller means it.
    const n = Math.min(40, Math.max(1, parseInt(amount, 10) || 5));
    const px = n * 40;
    const dy = dir === 'up' ? px : dir === 'down' ? -px : 0;
    const dx = dir === 'left' ? px : dir === 'right' ? -px : 0;
    const js = `ObjC.import('CoreGraphics');
var e = $.CGEventCreateScrollWheelEvent($(), 0, 2, ${Math.round(dy)}, ${Math.round(dx)});
$.CGEventPost(0, e);
"ok"`;
    await run('osascript', ['-l', 'JavaScript', '-e', js], { timeout: 15000 });
    return { ok: true, scrolled: `${dir} (wheel, ${n})` };
  }
  const key = { up: 'up', down: 'down', left: 'left', right: 'right', top: 'home', bottom: 'end' }[dir] || 'down';
  const n = Math.min(40, Math.max(1, parseInt(amount, 10) || 5));
  return press({ keys: key, repeat: key === 'home' || key === 'end' ? 1 : n });
}

/** Pick a menu bar item: ["Fayl", "Yangi oyna"] or "File>New Window". */
async function menu({ app = '', path: mpath } = {}) {
  if (!mpath) throw new Error('menyu yo‘li kerak');
  const parts = Array.isArray(mpath) ? mpath : String(mpath).split(/>|\//).map(s => s.trim()).filter(Boolean);
  if (parts.length < 2) throw new Error('kamida menyu nomi va bandi kerak, masalan "File>New Window"');
  return guarded(async () => {
    // Menyu nomlari argv orqali: tilga qarab ular o'zbekcha/ruscha bo'ladi, skript ichiga
    // yozilsa osascript ularni buzib o'qiydi va menyu "topilmaydi".
    const target = app ? `application process (item 1 of argv)` : `(first application process whose frontmost is true)`;
    const A = (i) => `(item ${i + 2} of argv)`;                       // parts[i] → argv
    let chain = `menu ${A(0)} of menu bar item ${A(0)} of menu bar 1`;
    for (let i = 1; i < parts.length - 1; i++) {
      chain = `menu ${A(i)} of menu item ${A(i)} of ${chain}`;
    }
    const body = `tell application "System Events" to tell ${target} to click menu item ${A(parts.length - 1)} of ${chain}`;
    await quiet.osaArgs(body, [app, ...parts], 25000);
    return { ok: true, menu: parts.join(' > ') };
  });
}

/**
 * Dasturni ishga tayyorlash.
 * Fon rejimida u OLDINGA CHIQARILMAYDI — `open -g` bilan fonda ishga tushadi va
 * biz u bilan Accessibility orqali gaplashamiz. Egasining ekrani o'zgarmaydi.
 * Rostdan ham oldinga chiqarish kerak bo'lsa `bring_front: true` beriladi, u ham
 * faqat egasi klaviaturaga tegmayotgan bo'lsa bajariladi.
 */
async function focusApp({ app, waitMs = 1200, bring_front = false } = {}) {
  if (!app) throw new Error('dastur nomi kerak');
  if (quietOn() && !bring_front) {
    const r = await quiet.launchQuiet(app, { waitMs: Math.max(1500, waitMs) });
    if (!r.ok) throw new Error(r.error || `"${app}" ochilmadi`);
    return {
      ok: true, app, mode: 'fon', pid: r.pid, launched: r.launched,
      note: 'Dastur FONDA tayyor — egasining ekraniga tegilmadi. Endi read_window bilan '
        + 'ichini o‘qib, click (element nomi bilan) va type_text (app bilan) orqali ishla.',
    };
  }
  if (quietOn() && bring_front) {
    const b = await borrow(app, async () => {
      await run('open', ['-a', String(app)], { timeout: 20000 }).catch(() => {});
      await sleep(300);
      return true;
    });
    if (!b.allowed) throw new Error((b.error || 'egasi band') +
      ' Egasi o‘zi ochishni so‘ragan bo‘lsa — open_app ishlat: u to‘g‘ridan-to‘g‘ri OLDINGA ochadi.');
    return { ok: true, app, mode: 'oldinga (qarzga)', note: 'Oldingi dastur va kursor joyiga qaytarildi.' };
  }
  await run('open', ['-a', String(app)], { timeout: 20000 }).catch(async () => {
    await osa(`tell application "${esc(app)}" to activate`, 15000);
  });
  const deadline = Date.now() + Math.min(8000, Math.max(200, waitMs));
  let front = '';
  while (Date.now() < deadline) {
    await sleep(200);
    try {
      front = (await osa('tell application "System Events" to get name of first application process whose frontmost is true', 8000)).trim();
    } catch (_) { break; }
    if (front.toLowerCase().includes(String(app).toLowerCase().replace(/\.app$/, ''))) break;
  }
  return { ok: true, app, frontmost: front || '(aniqlanmadi)' };
}

/** Windows of an app, with their positions — useful before clicking by coordinate. */
async function windows({ app = '' } = {}) {
  return guarded(async () => {
    const target = app ? `application process "${esc(app)}"` : `(first application process whose frontmost is true)`;
    const s = `tell application "System Events"
  tell ${target}
    set out to ""
    repeat with w in windows
      try
        set pos to position of w
        set sz to size of w
        set out to out & (name of w) & " | " & (item 1 of pos) & "," & (item 2 of pos) & " | " & (item 1 of sz) & "x" & (item 2 of sz) & return
      end try
    end repeat
    return out
  end tell
end tell`;
    const out = (await osa(s, 20000)).trim();
    return { windows: out || '(oyna yo‘q)', note: 'nom | joyi | o‘lchami' };
  });
}

async function wait({ seconds = 1 } = {}) {
  const s = Math.min(20, Math.max(0.1, Number(seconds) || 1));
  await sleep(s * 1000);
  return { ok: true, waited: s };
}

function esc(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

/**
 * Check each primitive separately, so a failure names the one thing that is wrong instead
 * of leaving the whole feature "not working".
 */
async function selfTest() {
  const steps = [];
  const add = (name, ok, detail) => steps.push({ name, ok, detail: String(detail || '').slice(0, 220) });

  try { const s = await logicalScreen(); add('Ekran o‘lchami', true, `${s.width}×${s.height}`); }
  catch (e) { add('Ekran o‘lchami', false, e.message); }

  try { const r = await lookScreen({ maxWidth: 600 }); add('Ekranni ko‘rish', true, `${Math.round(r.image.base64.length / 1365)} KB rasm`); }
  catch (e) { add('Ekranni ko‘rish', false, e.message); }

  try {
    const front = (await osa('tell application "System Events" to get name of first application process whose frontmost is true', 8000)).trim();
    add('Oldindagi dastur', true, front);
  } catch (e) { add('Oldindagi dastur', false, (accessibilityError(e) || e).message); }

  try { const t = await uiTree({ limit: 30 }); add('Oyna ichini o‘qish', t.elements > 0, `${t.elements} element`); }
  catch (e) { add('Oyna ichini o‘qish', false, e.message); }

  try {
    // Harmless: press a modifier that does nothing on its own.
    await osa('tell application "System Events" to key code 63', 10000);
    add('Klaviatura (yozish/bosish)', true, 'ruxsat bor');
  } catch (e) { add('Klaviatura (yozish/bosish)', false, (accessibilityError(e) || e).message); }

  try {
    await run('osascript', ['-l', 'JavaScript', '-e', 'ObjC.import("CoreGraphics"); typeof $.CGEventCreateMouseEvent === "function" ? "ok" : "yo\'q"'], { timeout: 12000 });
    add('Sichqoncha (o‘ng tugma, g‘ildirak)', true, 'CoreGraphics ishlaydi');
  } catch (e) { add('Sichqoncha (o‘ng tugma, g‘ildirak)', false, e.message); }

  try {
    const screen = await logicalScreen();
    const r = await ocr.readScreen({ screen, minConfidence: 0.3 });
    add('Ekrandagi matnni o‘qish (OCR)', r.lines.length > 0,
      r.lines.length ? `${r.lines.length} qator o‘qildi` : 'matn topilmadi — ekranda matn bormi?');
  } catch (e) { add('Ekrandagi matnni o‘qish (OCR)', false, e.message); }

  try {
    const web = require('./mac-browser');
    const st = await web.status();
    add('Brauzer', !!st.running, st.running ? `${st.browser}${st.javascript ? ' · sahifa o‘qiladi' : ' · ' + (st.note || '')}` : 'ochiq emas');
  } catch (e) { add('Brauzer', false, e.message); }

  const bad = steps.filter(s => !s.ok);
  return {
    steps,
    ok: bad.length === 0,
    summary: bad.length === 0
      ? 'Hammasi ishlaydi — kompyuterni ko‘rib, bosib, yozib boshqara olaman.'
      : `${bad.length} ta muammo: ${bad.map(b => b.name).join(', ')}`,
  };
}

function setTakeWait(ms) { if (Number.isFinite(ms)) TAKE_WAIT_MS = Math.max(0, Math.min(60000, ms)); return TAKE_WAIT_MS; }

module.exports = { looksLikeSelf, windowTarget, SELF_MARKS,
  bgPointer, toScreen, scrollQuiet, dragGlobal, setTakeWait, landed,
  logicalScreen, lookScreen, uiTree, screenText, findOnScreen,
  click, type, press, scroll, menu, focusApp, windows, wait,
  drag, waitFor, menuList, windowControl, WIN_ACTIONS,
  selfTest, setQuiet, quietMode,
  // exported for the tests: pure, and the parts most worth pinning down
  parseKeys, esc, KEY_CODES,
};
