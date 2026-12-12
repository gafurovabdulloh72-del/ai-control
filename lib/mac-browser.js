// Driving Chrome properly, rather than through screenshots.
//
// lib/mac-ui.js can already click anything on screen, and that is the right fallback — but
// a browser is the one app worth addressing directly: Chrome has a scripting dictionary and
// can run JavaScript in the page, which turns "find the link in a picture and click near
// it" into "read the page's text" and "click the element whose text is X". That is the
// difference between usually working and reliably working, and it is what makes Gmail,
// search and any web app usable from here.
//
// The catch: `execute javascript` is refused unless Chrome's
//   View → Developer → Allow JavaScript from Apple Events
// is on. It is off by default. Rather than telling him to go and find that menu item, the
// app turns it on itself through the menu bar — see enableJsFromAppleEvents().
const { execFile } = require('child_process');

// Safari 1.19.0 da qo'shildi: egasining Mac'ida Chrome bo'lmasa (yoki u o'chirilgan
// bo'lsa) butun brauzer qatlami ishlamay turardi — 11 ta vosita birdan "imkonim yo'q"
// berardi. Safari'ning lug'ati boshqacha (`do JavaScript ... in current tab`,
// varaqning nomi `name`, `title` emas), shuning uchun u bo'yicha alohida tarmoq bor.
const BROWSERS = ['Google Chrome', 'Google Chrome Beta', 'Chromium', 'Brave Browser', 'Microsoft Edge', 'Safari'];

// XATO EDI: o'rnatilganini tekshirishda shartli ifodaning IKKI TARMOG'I ham Chrome'ning
// bundle id'sini berardi (nusxa-ko'chirish xatosi), ya'ni qaysi brauzer so'ralsa ham
// Chrome qidirilardi. Chrome o'rnatilmagan Mac'da hech bir brauzer topilmasdi va kod
// jimgina "Google Chrome" ga qaytib, keyin har chaqiruvda yiqilardi. Endi xarita:
const BUNDLES = {
  'Google Chrome': 'com.google.Chrome',
  'Google Chrome Beta': 'com.google.Chrome.beta',
  Chromium: 'org.chromium.Chromium',
  'Brave Browser': 'com.brave.Browser',
  'Microsoft Edge': 'com.microsoft.edgemac',
  Safari: 'com.apple.Safari',
};
const isSafari = (app) => String(app) === 'Safari';

function run(cmd, args, { timeout = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(String(stderr || err.message || '').trim().slice(0, 400) || 'bajarilmadi'));
      resolve(String(stdout));
    });
  });
}
const osa = (script, timeout = 25000) => run('osascript', ['-e', script], { timeout });
// Matn (manzil, qidiruv so'zi, JS kodi) skript ICHIGA yozilmaydi: osascript skript matnini
// eski Mac kodlashi deb o'qib yuborishi mumkin ("–" → "вАУ"). argv orqali bersak — buzilmaydi.
const osaArgs = (body, args = [], timeout = 25000) =>
  run('osascript', ['-e', `on run argv\n${body}\nend run`, ...args.map(a => String(a == null ? '' : a))], { timeout });
const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');

/** Which Chrome-like browser is actually installed and running, newest preference first. */
let cached = null;
async function browserApp() {
  if (cached) return cached;
  for (const name of BROWSERS) {
    try {
      const r = await osa(`tell application "System Events" to return (exists process "${esc(name)}")`, 8000);
      if (String(r).trim() === 'true') { cached = name; return name; }
    } catch (_) {}
  }
  for (const name of BROWSERS) {
    const id = BUNDLES[name];
    if (!id) continue;
    try {
      const r = await run('osascript', ['-e', `tell application "Finder" to return exists application file id "${id}"`], { timeout: 6000 });
      if (String(r).trim() === 'true') { cached = name; return name; }
    } catch (_) {}
  }
  // Safari har macOS'da bor — Chrome topilmasa oxirgi chora shu, "Google Chrome" emas
  // (u o'rnatilmagan bo'lsa har chaqiruv yiqilardi).
  cached = 'Safari';
  return cached;
}

/** Testlar va diagnostika uchun: keshni bo'shatish. */
function resetBrowser() { cached = null; return true; }

const JS_OFF = /not allowed|turned off|JavaScript through AppleScript|-2700|1728/i;

/**
 * Turn on "Allow JavaScript from Apple Events" by clicking the menu item, so the user never
 * has to be told where it lives. Needs Accessibility, which the app already requires.
 */
async function enableJsFromAppleEvents() {
  // Already working: do nothing. The menu item is a TOGGLE, so clicking it blindly when it
  // is on would turn the feature off — the opposite of what was asked.
  try { await osa(`tell application "${esc(await browserApp())}" to tell active tab of window 1 to execute javascript "1"`, 12000); return { ok: true, already: true }; }
  catch (_) {}

  const app = await browserApp();
  const item = 'Allow JavaScript from Apple Events';
  const chain = `menu item "${item}" of menu "Developer" of menu item "Developer" of menu "View" of menu bar item "View" of menu bar 1`;
  const check = `tell application "${esc(app)}" to activate
delay 0.5
tell application "System Events" to tell process "${esc(app)}"
  return value of attribute "AXMenuItemMarkChar" of ${chain}
end tell`;
  const clickIt = `tell application "${esc(app)}" to activate
delay 0.4
tell application "System Events" to tell process "${esc(app)}" to click ${chain}`;

  try {
    let marked = '';
    try { marked = String(await osa(check, 25000)).trim(); } catch (_) {}
    // A tick means it is already on; anything else (empty, "missing value") means off.
    if (marked && marked !== 'missing value') return { ok: true, already: true };
    await osa(clickIt, 25000);
    await new Promise(r => setTimeout(r, 600));
    await osa(`tell application "${esc(app)}" to tell active tab of window 1 to execute javascript "1"`, 12000);
    return { ok: true, enabled: true };
  } catch (e) {
    return {
      ok: false,
      error: String(e.message).slice(0, 200),
      note: 'Chrome → View → Developer → “Allow JavaScript from Apple Events”ni qo‘lda yoqing.',
    };
  }
}

/** Run JavaScript in the active tab and bring back whatever it returns, as a string. */
async function js(code, { autoEnable = true } = {}) {
  const app = await browserApp();
  const body = isSafari(app)
    ? `tell application "${esc(app)}"
  if (count of windows) is 0 then error "brauzerda oyna yo'q"
  return (do JavaScript (item 2 of argv) in current tab of window 1)
end tell`
    : `tell application "${esc(app)}"
  if (count of windows) is 0 then error "brauzerda oyna yo'q"
  tell active tab of window 1 to execute javascript (item 2 of argv)
end tell`;
  try {
    return String(await osaArgs(body, [app, code], 30000));
  } catch (e) {
    if (autoEnable && JS_OFF.test(e.message)) {
      // XATO EDI: bu yerda `osa(script, ...)` yozilgan edi — `script` degan o'zgaruvchi
      // bu funksiyada YO'Q (u `body` deb ataladi). Natijada sozlama muvaffaqiyatli
      // yoqilgandan keyin qayta urinish `ReferenceError: script is not defined` bilan
      // yiqilardi. Bu xato JS_OFF naqshiga tushmaydi, shuning uchun egasiga
      // "veb-brauzer bilan texnik muammo" degan tushunarsiz javob chiqardi.
      const on = await enableJsFromAppleEvents();
      if (on.ok) return String(await osaArgs(body, [app, code], 30000));
      throw new Error('Brauzerda bir sozlama o‘chiq va men uni o‘zim yoqa olmadim '
        + `(${app} → ${isSafari(app) ? 'Develop' : 'View → Developer'} → Allow JavaScript from Apple Events). `
        + 'Buni yoqmaguncha sahifani o‘qiy olmayman.');
    }
    throw e;
  }
}

// ---------- Fon rejimi ----------
// Chrome'ning AppleScript lug'ati `activate`siz ham ishlaydi: varaq ochish, o'qish,
// bosish, to'ldirish — hammasi fonda. `activate` faqat egasi ko'rishini xohlaganda.
let QUIET = true;
function setQuiet(on) { QUIET = !!on; return QUIET; }
/** Fon rejimida `activate` qatori butunlay tushib qoladi. */
const ACT = () => (QUIET ? '' : '  activate\n');

// ---------- the tools ----------

async function openUrl({ url, newTab = true }) {
  if (!url) throw new Error('manzil kerak');
  const u = /^[a-z]+:\/\//i.test(url) ? url : 'https://' + url;
  const app = await browserApp();
  // 1.27.0: dublikat varaq muammosi — egasining ekranida bitta sayt ikki varaq bo'lib
  // ochilgan edi. Endi yangi varaqdan OLDIN o'sha saytning ochiq varag'i qidiriladi:
  // topilsa yangi manzil O'SHA varaqqa yoziladi (qayta ishlatish), topilmasa yangi ochiladi.
  let host = '';
  try { host = new URL(u).hostname.replace(/^www\./, ''); } catch (_) { host = ''; }
  const body = isSafari(app)
    ? (newTab
      ? `tell application "${esc(app)}"
${ACT()}  if (count of windows) is 0 then make new document
  set u to (item 2 of argv)
  set h to (item 3 of argv)
  set reused to false
  if h is not "" then
    repeat with win in windows
      repeat with tb in tabs of win
        if (URL of tb as text) contains h then
          set URL of tb to u
          set current tab of win to tb
          set index of win to 1
          set reused to true
          exit repeat
        end if
      end repeat
      if reused then exit repeat
    end repeat
  end if
  if not reused then tell window 1 to set current tab to (make new tab with properties {URL:u})
  return reused as text
end tell`
      : `tell application "${esc(app)}"
${ACT()}  if (count of windows) is 0 then make new document
  set URL of current tab of window 1 to (item 2 of argv)
end tell`)
    : (newTab
      ? `tell application "${esc(app)}"
${ACT()}  if (count of windows) is 0 then make new window
  set u to (item 2 of argv)
  set h to (item 3 of argv)
  set reused to false
  if h is not "" then
    repeat with win in windows
      set t to 1
      repeat with tb in tabs of win
        if (URL of tb as text) contains h then
          set URL of tb to u
          set active tab index of win to t
          set index of win to 1
          set reused to true
          exit repeat
        end if
        set t to t + 1
      end repeat
      if reused then exit repeat
    end repeat
  end if
  if not reused then tell window 1 to make new tab with properties {URL:u}
  return reused as text
end tell`
      : `tell application "${esc(app)}"
${ACT()}  if (count of windows) is 0 then make new window
  set URL of active tab of window 1 to (item 2 of argv)
end tell`);
  let via = 'applescript';
  let reusedTab = false;
  try {
    const r = await osaArgs(body, [app, u, host], 25000);
    reusedTab = /^true/i.test(String(r || '').trim());
  } catch (e) {
    // Zaxira: AppleScript lug'ati/ruxsati yiqilsa ham `open` HAR DOIM ishlaydi
    // (LaunchServices, Automation ruxsati kerak emas). -g = fon rejimida oldinga tortmaydi.
    const flags = QUIET ? ['-g'] : [];
    const bundle = BUNDLES[app];
    await run('open', bundle ? [...flags, '-b', bundle, u] : [...flags, '-a', app, u], { timeout: 15000 });
    via = 'open';
  }
  await waitForLoad();
  return {
    ok: true, url: u, browser: app, via, quiet: QUIET, reused_tab: reusedTab,
    note: [
      QUIET ? 'Varaq FONDA ochildi — egasining ekraniga tegilmadi.' : null,
      reusedTab ? 'Shu saytning ochiq varag‘i QAYTA ishlatildi — yangi (dublikat) varaq ochilmadi.' : null,
      via === 'open' ? 'AppleScript ishlamadi, sahifa tizimning `open` buyrug‘i bilan ochildi.' : null,
    ].filter(Boolean).join(' ') || undefined,
  };
}

/** Wait until the page stops loading, so the next read is not of a blank document. */
async function waitForLoad({ timeoutMs = 12000 } = {}) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    await new Promise(r => setTimeout(r, 450));
    try {
      const st = (await js('document.readyState', { autoEnable: false })).trim();
      if (st === 'complete' || st === 'interactive') return true;
    } catch (_) { return false; }   // JS unavailable: nothing to wait on
  }
  return false;
}

async function tabs() {
  const app = await browserApp();
  const titleProp = isSafari(app) ? 'name' : 'title';
  const s = `tell application "${esc(app)}"
  set out to ""
  set w to 1
  repeat with win in windows
    set t to 1
    repeat with tb in tabs of win
      set out to out & w & "." & t & " | " & (${titleProp} of tb) & " | " & (URL of tb) & return
      set t to t + 1
    end repeat
    set w to w + 1
  end repeat
  return out
end tell`;
  // AppleScript's `return` is a carriage return; left as-is the whole list arrives as one line.
  const out = (await osa(s, 20000)).replace(/\r/g, '\n').trim();
  return { tabs: out.slice(0, 6000) || '(ochiq varaq yo‘q)', note: 'oyna.varaq | sarlavha | manzil' };
}

async function focusTab({ match }) {
  if (!match) throw new Error('nima qidirilsin?');
  const app = await browserApp();
  const body = isSafari(app)
    ? `tell application "${esc(app)}"
${ACT()}  set needle to (item 2 of argv)
  repeat with win in windows
    repeat with tb in tabs of win
      if (name of tb as text) contains needle or (URL of tb as text) contains needle then
        set current tab of win to tb
        set index of win to 1
        return (name of tb)
      end if
    end repeat
  end repeat
  error "varaq topilmadi"
end tell`
    : `tell application "${esc(app)}"
${ACT()}  set needle to (item 2 of argv)
  repeat with win in windows
    set i to 1
    repeat with tb in tabs of win
      if (title of tb as text) contains needle or (URL of tb as text) contains needle then
        set active tab index of win to i
        set index of win to 1
        return (title of tb)
      end if
      set i to i + 1
    end repeat
  end repeat
  error "varaq topilmadi"
end tell`;
  const title = (await osaArgs(body, [app, String(match).toLowerCase()], 20000)).trim();
  return { ok: true, tab: title };
}

// VARAQNI YOPISH (1.20.0). Egasi videoda: Instagram brauzerda ochiq turib
// "Instagramdan chiqib ket" dedi — ilova esa faqat o'rnatilgan DASTURLAR ro'yxatini
// tekshirib "Instagram ochilgan dasturlar ro'yxatida yo'q" dedi. Sabab vosita yo'qligi
// edi: `list_tabs` (o'qish) bor, yopish YO'Q. Instagram/Reels/YouTube/Gmail — Mac'da
// dastur emas, brauzerdagi VARAQ.
async function closeTab({ match, all = false }) {
  if (!match) throw new Error('qaysi varaq yopilsin?');
  const app = await browserApp();
  const nameProp = isSafari(app) ? 'name' : 'title';
  // Teskari tartibda yopiladi: oldindan yopilgan varaq keyingilarning indeksini surib
  // yuboradi va ro'yxat o'rtasidan sakrab ketadi.
  const body = `tell application "${esc(app)}"
  set needle to (item 2 of argv)
  set onlyFirst to ((item 3 of argv) is "1")
  set shut to ""
  repeat with win in windows
    set k to (count of tabs of win)
    repeat with i from k to 1 by -1
      set tb to tab i of win
      if ((${nameProp} of tb as text) contains needle) or ((URL of tb as text) contains needle) then
        set shut to shut & (${nameProp} of tb as text) & linefeed
        close tb
        if onlyFirst then return shut
      end if
    end repeat
  end repeat
  return shut
end tell`;
  const out = String(await osaArgs(body, [app, String(match).toLowerCase(), all ? '0' : '1'], 20000) || '')
    .replace(/\r/g, '\n').trim();
  const closed = out ? out.split('\n').filter(Boolean) : [];
  if (!closed.length) {
    return { ok: false, closed: 0, browser: app,
      note: `“${match}” degan varaq ${app} da topilmadi — `
        + 'avval `list_tabs` bilan ochiq varaqlarni ko‘r (boshqa brauzerda bo‘lishi mumkin).' };
  }
  return { ok: true, closed: closed.length, tabs: closed.slice(0, 10), browser: app };
}

/** The page as readable text — what a person would see, not the HTML. */
async function readPage({ limit = 6000 } = {}) {
  const code = `(function(){
    var el = document.querySelector('main,article,[role=main]') || document.body;
    var t = (el.innerText || '').replace(/\\n{3,}/g, '\\n\\n').trim();
    return (document.title ? document.title + '\\n\\n' : '') + t;
  })()`;
  const text = await js(code);
  return { text: text.slice(0, Math.min(20000, Math.max(500, limit))), url: await currentUrl() };
}

async function currentUrl() {
  const app = await browserApp();
  const tabRef = isSafari(app) ? 'current tab of window 1' : 'active tab of window 1';
  try { return (await osa(`tell application "${esc(app)}" to return URL of ${tabRef}`, 10000)).trim(); }
  catch (_) { return ''; }
}

/** Click the first element whose visible text matches — links, buttons, menu items alike. */
async function clickText({ text, nth = 1 }) {
  if (!text) throw new Error('nimani bosish kerak?');
  const code = `(function(){
    var want = ${JSON.stringify(String(text).toLowerCase())};
    var nth = ${Math.max(1, parseInt(nth, 10) || 1)};
    var all = Array.prototype.slice.call(document.querySelectorAll(
      'a,button,[role=button],[role=link],[role=menuitem],[role=tab],input[type=submit],summary,li,div[tabindex]'));
    var hits = all.filter(function(e){
      if (!e.offsetParent && e.tagName !== 'BODY') return false;
      var s = (e.innerText || e.value || e.getAttribute('aria-label') || '').trim().toLowerCase();
      return s && s.indexOf(want) !== -1 && s.length < want.length + 80;
    });
    if (!hits.length) return 'YO-Q';
    var el = hits[Math.min(nth, hits.length) - 1];
    el.scrollIntoView({block:'center'});
    el.click();
    return 'OK: ' + (el.innerText || el.value || '').trim().slice(0, 60);
  })()`;
  const r = (await js(code)).trim();
  if (r === 'YO-Q') throw new Error(`“${text}” sahifada topilmadi. read_web_page bilan sahifani o‘qing yoki ekrandan bosing.`);
  await new Promise(res => setTimeout(res, 600));
  return { ok: true, clicked: r.replace(/^OK:\s*/, '') };
}

/** Put text into a field, found by its label, placeholder or aria-label. */
async function fillField({ field, value, submit = false }) {
  if (!field) throw new Error('qaysi maydon?');
  const code = `(function(){
    var want = ${JSON.stringify(String(field).toLowerCase())};
    var val = ${JSON.stringify(String(value == null ? '' : value))};
    var all = Array.prototype.slice.call(document.querySelectorAll('input,textarea,[contenteditable=true],[role=textbox]'));
    function label(e){
      var bits = [e.getAttribute('aria-label'), e.getAttribute('placeholder'), e.getAttribute('name'), e.id, e.title];
      if (e.labels && e.labels.length) bits.push(e.labels[0].innerText);
      return bits.filter(Boolean).join(' ').toLowerCase();
    }
    var el = all.filter(function(e){ return e.offsetParent && label(e).indexOf(want) !== -1; })[0];
    if (!el) el = all.filter(function(e){ return e.offsetParent; })[0];
    if (!el) return 'YO-Q';
    el.focus();
    if (el.isContentEditable) { el.textContent = val; }
    else {
      var setter = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value');
      if (setter && setter.set) setter.set.call(el, val); else el.value = val;
    }
    el.dispatchEvent(new Event('input', {bubbles:true}));
    el.dispatchEvent(new Event('change', {bubbles:true}));
    ${submit ? "if (el.form) { el.form.requestSubmit ? el.form.requestSubmit() : el.form.submit(); } else { el.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', keyCode:13, bubbles:true})); }" : ''}
    return 'OK';
  })()`;
  const r = (await js(code)).trim();
  if (r === 'YO-Q') throw new Error(`“${field}” maydoni topilmadi.`);
  return { ok: true, filled: field, submitted: !!submit };
}

async function scrollPage({ direction = 'down', amount = 1 }) {
  const by = direction === 'up' ? -1 : 1;
  const n = Math.min(20, Math.max(1, parseInt(amount, 10) || 1));
  await js(`window.scrollBy(0, ${by * n} * window.innerHeight * 0.85); 'ok'`);
  await new Promise(r => setTimeout(r, 350));
  return { ok: true, scrolled: direction };
}

// Qidiruv manbasi: standart DuckDuckGo'ning oddiy HTML sahifasi. Nega Google emas —
// Google natijalar sahifasi rozilik oynasi, skript va bot-tekshiruvi bilan to'la,
// matn sifatida o'qilganda ko'pincha axlat yoki bo'sh chiqadi. DuckDuckGo'ning
// /html/ sahifasi esa sof matn: sarlavha + izoh, aynan o'qib berish uchun.
const ENGINES = {
  duckduckgo: (q) => 'https://duckduckgo.com/html/?q=' + encodeURIComponent(q),
  google: (q) => 'https://www.google.com/search?q=' + encodeURIComponent(q),
  youtube: (q) => 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q),
};

async function search({ query, engine = 'duckduckgo' }) {
  if (!query) throw new Error('nima qidirilsin?');
  const mk = ENGINES[String(engine).toLowerCase()] || ENGINES.duckduckgo;
  await openUrl({ url: mk(query), newTab: true });
  try {
    const page = await readPage({ limit: 4000 });
    const text = String(page.text || '').trim();
    if (text.length < 40) {
      return {
        ok: false, query,
        note: 'Sahifa ochildi, lekin undan matn chiqmadi. Natijani O‘ZINGDAN TO‘QIMA — '
          + 'browser_status bilan sababini tekshir yoki egasidan so‘ra.',
      };
    }
    return { ok: true, query, engine, results: text };
  } catch (e) {
    // Ilgari bu yerda `ok: true` qaytardi — ya'ni ilova qidiruv MUVAFFAQIYATLI
    // bo'ldi deb hisoblardi, holbuki hech narsa o'qilmagan edi. Shundan keyin model
    // o'zi bir nima deb o'ylab topishga majbur bo'lardi.
    return {
      ok: false, query,
      error: String(e.message).slice(0, 200),
      note: 'Qidiruv natijasini o‘qiy olmadim. Javobni O‘ZINGDAN TO‘QIMA: '
        + 'enable_browser_js bilan sozlamani yoqib ko‘r, bo‘lmasa egasiga rostini ayt.',
    };
  }
}

/** Honest check of what works right now, so a failure names the missing piece. */
// ---------- BRAUZER AMALLARI (1.21.0) ----------
//
// Skanerda to'qqizta eng oddiy brauzer iltimosi hech qaysi vositaga tushmasdi:
// "zakladkaga qo'sh", "tarixni tozala", "inkognito oyna och", "sahifada qidir",
// "yuklab olishlarni ko'rsat", "sahifani kattalashtir", "orqaga qayt", "yangila",
// "boshqa varaqlarni yop". Har biri uchun alohida vosita yasash — modelga 9 ta
// yangi nom; shuning uchun BITTA vosita, harakat nomi bilan.
//
// Qaysi yo'l bilan bajarilishi muhim: sahifaning o'zida qilinadigani (orqaga, yangilash,
// tepaga) JS bilan — fokus kerak emas; brauzerning MENYUSIDAGI ishi (zakladka, inkognito,
// yuklanmalar) klaviatura qisqartmasi bilan — u oyna oldinda bo'lishini talab qiladi,
// shuning uchun `verified: false` bilan ochiq aytiladi.
const JS_ACTS = {
  back: 'history.back(); "ok"',
  forward: 'history.forward(); "ok"',
  reload: 'location.reload(); "ok"',
  top: 'window.scrollTo(0,0); "ok"',
  bottom: 'window.scrollTo(0,document.body.scrollHeight); "ok"',
  url: 'location.href',
  title: 'document.title',
  // 1.22.0 — 577 iltimos skaneridan
  copy_link: 'location.href',
  image_urls: '[...document.images].map(i=>i.currentSrc||i.src).filter(u=>u&&u.indexOf("data:")!==0).slice(0,40).join("\\n")',
  link_count: 'String(document.links.length)',
};
const KEY_ACTS = {
  bookmark: ['d', ['command down'], 'zakladkaga qo‘shish oynasi ochildi — saqlashni tasdiqlash kerak'],
  bookmarks: ['b', ['command down', 'option down'], 'zakladkalar menejeri'],
  history: ['y', ['command down'], 'tarix varag‘i'],
  downloads: ['j', ['command down', 'shift down'], 'yuklab olishlar varag‘i'],
  incognito: ['n', ['command down', 'shift down'], 'yashirin (inkognito) oyna'],
  new_window: ['n', ['command down'], 'yangi oyna'],
  find: ['f', ['command down'], 'sahifada qidirish maydoni'],
  zoom_in: ['+', ['command down'], 'sahifa kattalashtirildi'],
  zoom_out: ['-', ['command down'], 'sahifa kichiklashtirildi'],
  zoom_reset: ['0', ['command down'], 'sahifa o‘lchami tiklandi'],
  print: ['p', ['command down'], 'chop etish oynasi (undan “Save as PDF” bilan PDF qilinadi)'],
  clear_data: ['\u0008', ['command down', 'shift down'], 'ma’lumotlarni tozalash oynasi'],
  save_page: ['s', ['command down'], 'sahifani saqlash oynasi'],
  pin_tab: null,
  // 1.22.0 — qisqartmasi BOR amallar
  reopen_tab: ['t', ['command down', 'shift down'], 'oxirgi yopilgan varaq qaytarildi'],
};

// 1.22.0 — qisqartmasi ham, AppleScript lug'ati ham YO'Q amallar.
// Ilgari "cookielarni o'chir", "kengaytmani o'chir", "parolni saqlashni so'rmasin" degan
// iltimos hech qayerga tushmasdi va ijrochi TAXMIN bilan tugma bosardi. Endi kerakli
// sozlama varag'i ochiladi va javob HAR DOIM ok:false bo'ladi — "qildim" deb aytilmaydi.
const URL_ACTS = {
  cookies: ['chrome://settings/cookies', 'Cookie sozlamalari varag‘i ochildi — o‘chirishni egasi bosadi.'],
  clear_cookies: ['chrome://settings/clearBrowserData', 'Ma’lumotlarni tozalash oynasi ochildi — qaysi oraliq va nimani o‘chirishni egasi tanlaydi.'],
  extensions: ['chrome://extensions/', 'Kengaytmalar varag‘i ochildi — o‘chirish/yoqishni egasi bosadi.'],
  passwords: ['chrome://settings/passwords', 'Saqlangan parollar varag‘i ochildi — brauzer parolni faqat macOS parolidan keyin ko‘rsatadi, men o‘qiy olmayman.'],
  password_off: ['chrome://settings/passwords', '“Offer to save passwords” kalitini egasi o‘chiradi — bu sozlama kod bilan o‘zgarmaydi.'],
  profile: ['chrome://settings/manageProfile', 'Profil sozlamasi ochildi. Boshqa profil bilan ochish uchun Chrome alohida `--profile-directory` bilan ishga tushirilishi kerak.'],
  translate: ['chrome://settings/languages', 'Tillar sozlamasi ochildi. Sahifani tarjima qilish uchun Chrome’ning o‘z taklifini egasi bosadi yoki `open_web_service({name:"gtranslate"})` bilan tarjimonga havola berish kerak.'],
  group_tabs: ['chrome://settings/appearance', 'Varaqlarni guruhlashni Chrome’da faqat sichqoncha bilan qilinadi (o‘ng tugma › “Add tab to new group”) — AppleScript buni qo‘llamaydi.'],
};

/**
 * Brauzerdagi bitta amal.
 * `value` — `find` uchun qidiriladigan so'z.
 */
async function browserAction({ action = '', value = '' } = {}) {
  const a = String(action || '').toLowerCase().replace(/[\s-]+/g, '_');
  // 1.22.0: qisqartmasi yo'q amallar — sozlama varag'ini ochib, nima qilish kerakligini AYTADI.
  // Ilgari bunday iltimos ("cookielarni o'chir", "kengaytmani o'chir") hech qayerga tushmasdi.
  if (URL_ACTS[a]) {
    const r = await openUrl({ url: URL_ACTS[a][0], newTab: true });
    return { ok: false, action: a, opened: URL_ACTS[a][0], verified: false,
      browser: r && r.browser,
      note: `${URL_ACTS[a][1]} Men bu sozlamani KOD bilan o‘zgartira olmayman — “qildim” DEMA.` };
  }
  if (JS_ACTS[a]) {
    const r = await js(JS_ACTS[a]);
    return { ok: true, action: a, result: String(r || '').trim().slice(0, 300), verified: true };
  }
  const k = KEY_ACTS[a];
  if (!k) return { ok: false, actions: [...Object.keys(JS_ACTS), ...Object.keys(KEY_ACTS).filter(n => KEY_ACTS[n])],
    note: `“${action}” bunday amal yo‘q.` };
  const app = await browserApp();
  const mods = k[1].length ? ' using {' + k[1].join(', ') + '}' : '';
  await osaArgs(
    `tell application "${esc(app)}" to activate\n`
    + 'delay 0.3\n'
    + `tell application "System Events" to keystroke (item 1 of argv)${mods}`,
    [k[0]], 20000,
  );
  const out = { ok: true, action: a, browser: app, did: k[2], verified: false,
    note: 'Klaviatura qisqartmasi bilan bajarildi — oyna oldinga chiqdi.' };
  if (a === 'find' && value) {
    await new Promise(r => setTimeout(r, 500));
    await osaArgs('tell application "System Events" to keystroke (item 1 of argv)', [String(value)], 15000);
    out.query = String(value);
  }
  if (a === 'clear_data' || a === 'incognito') out.note += ' Egasi oynadagi tanlovni o‘zi tasdiqlaydi.';
  return out;
}

async function status() {
  const app = await browserApp();
  let running = false;
  try { running = String(await osa(`tell application "System Events" to return (exists process "${esc(app)}")`, 8000)).trim() === 'true'; } catch (_) {}
  if (!running) return { browser: app, running: false, javascript: false, note: 'Brauzer ochiq emas.' };
  try {
    const t = (await js('document.title', { autoEnable: false })).trim();
    return { browser: app, running: true, javascript: true, tab: t };
  } catch (e) {
    return {
      browser: app, running: true, javascript: false,
      note: JS_OFF.test(e.message)
        ? 'Chrome’da “Allow JavaScript from Apple Events” o‘chiq — enable_browser_js bilan yoqiladi.'
        : String(e.message).slice(0, 160),
    };
  }
}

module.exports = { setQuiet, browserAction, JS_ACTS, KEY_ACTS, URL_ACTS,
  browserApp, resetBrowser, isSafari, BUNDLES, BROWSERS,
  status, enableJsFromAppleEvents, js,
  __esc: esc,   // exported for the tests: quoting is what keeps page text out of the script
  openUrl, tabs, focusTab, closeTab, readPage, clickText, fillField, scrollPage, search, currentUrl,
};
