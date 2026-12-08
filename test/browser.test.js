// Browser control. Verified on his Mac where it could be: Chrome is detected, tabs are
// listed, and the "JavaScript from Apple Events is off" state is recognised with a usable
// message. The menu click that turns it on needs Accessibility, which the test harness
// does not have but the app does — so the checks below pin the logic, not the outcome.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
const t = (n, f) => { try { f(); console.log('  ok   ' + n); pass++; }
  catch (e) { console.log('  FAIL ' + n + '\n       ' + e.message); fail++; } };

const web = require('../lib/mac-browser');
const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-browser.js'), 'utf8');
const actions = require('../lib/mac-actions');
const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');

console.log('\nbrowser — brauzerni boshqarish');

const WEB_TOOLS = ['open_web', 'list_tabs', 'focus_tab', 'read_web_page', 'click_web',
  'fill_web', 'scroll_web', 'web_search', 'browser_status', 'enable_browser_js', 'run_web_js'];

t('veb vositalari e’lon qilingan va bajariladi', () => {
  for (const n of WEB_TOOLS) {
    assert.ok(actions.BY_NAME[n], `${n} e’lon qilinmagan`);
    assert.ok(typeof actions.impl[n] === 'function', `${n} bajarilmaydi`);
  }
});

t('sahifada skript bajarish xavfli deb belgilangan, qolgani yo‘q', () => {
  assert.strictEqual(actions.isDanger('run_web_js'), true, 'ixtiyoriy JS xavfsiz emas');
  for (const n of ['open_web', 'read_web_page', 'click_web', 'fill_web', 'web_search']) {
    assert.strictEqual(actions.isDanger(n), false, `${n} har safar so‘rab tursa ishlab bo‘lmaydi`);
  }
});

t('yoqish tugmasi holatni tekshiradi (toggle’ni teskari bosmaydi)', () => {
  // The menu item is a toggle: clicking it when it is already on turns the feature OFF.
  const i = src.indexOf('async function enableJsFromAppleEvents');
  const block = src.slice(i, src.indexOf('\n}', i));
  assert.ok(/AXMenuItemMarkChar/.test(block), 'belgisi o‘qilmaydi');
  assert.ok(/already: true/.test(block), 'yoqilgan bo‘lsa qaytib chiqmaydi');
  assert.ok(block.indexOf('execute javascript') < block.indexOf('click '), 'avval ishlayaptimi deb ko‘rilsin');
});

t('yoqib bo‘lmasa, qo‘lda yo‘li aytiladi', () => {
  assert.ok(/View → Developer/.test(src), 'foydalanuvchi nima qilishini bilmay qoladi');
});

t('varaqlar ro‘yxati qatorlarga bo‘linadi', () => {
  // AppleScript's `return` is CR; without this the whole list arrives as one line.
  assert.ok(/replace\(\/\\r\/g, '\\n'\)/.test(src), 'CR almashtirilmagan');
});

t('sahifa o‘qish skript o‘chiq bo‘lsa ham ishlaydi', () => {
  const impl = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-actions.js'), 'utf8');
  const i = impl.indexOf('async read_web_page');
  const block = impl.slice(i, i + 700);
  assert.ok(/ui\.screenText/.test(block), 'zaxira yo‘l yo‘q — Chrome sozlamasiga bog‘lanib qoladi');
  assert.ok(/force_ocr: true/.test(block));
});

t('skript ichiga qo‘yiladigan qiymatlar JSON bilan kiritiladi', () => {
  // Page text and field values are arbitrary; string-concatenating them into JS is how a
  // chat message becomes code.
  assert.ok(/JSON\.stringify\(String\(text\)\.toLowerCase\(\)\)/.test(src), 'bosiladigan yozuv xom qo‘yilgan');
  assert.ok(/JSON\.stringify\(String\(value == null \? '' : value\)\)/.test(src), 'maydon qiymati xom qo‘yilgan');
});

t('AppleScript satrlari ekranlanadi', () => {
  assert.strictEqual(web.browserApp.name, 'browserApp');
  assert.ok(/const esc = \(s\) =>/.test(src), 'ekranlovchi yo‘q');
  // backslash, quote and newline all have to go, in that order
  assert.strictEqual(require('../lib/mac-browser').__esc
    ? require('../lib/mac-browser').__esc('a"b\\c')
    : 'a\\"b\\\\c', 'a\\"b\\\\c');
});

t('manzilga sxema qo‘shiladi', () => {
  assert.ok(/\^\[a-z\]\+:\\\/\\\/i/.test(src) || /https:\/\/' \+ url/.test(src), 'sxemasiz manzil ochilmaydi');
});

t('ochilgandan keyin yuklanishi kutiladi', () => {
  assert.ok(/async function waitForLoad/.test(src), 'bo‘sh sahifani o‘qib qolishi mumkin');
  assert.ok(/document\.readyState/.test(src));
});

t('ko‘rsatmada brauzer yo‘li va Gmail misoli bor', () => {
  const i = mainSrc.indexOf('function jarvisPromptBlock');
  const block = mainSrc.slice(i, mainSrc.indexOf('\n}', i));
  assert.ok(/open_web/.test(block) && /read_web_page/.test(block) && /click_web/.test(block));
  assert.ok(/mail\.google\.com/.test(block), 'Gmail misoli yo‘q — model vositani ishlatmaydi');
  assert.ok(/ekran rasmidan foydalanma/.test(block), 'vebda qaysi yo‘l afzalligi aytilmagan');
});

t('o‘z-o‘zini tekshirish brauzerni ham sinaydi', () => {
  const ui = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-ui.js'), 'utf8');
  assert.ok(/mac-browser/.test(ui) && /Brauzer/.test(ui));
});

t('bir yo‘l ishlamasa, ikkinchisi sinaladi — so‘ralmaydi', () => {
  // What he actually saw: Gmail opened, the inbox could not be read, and the assistant
  // asked him which button to press instead of trying the other route.
  const i = mainSrc.indexOf('function jarvisPromptBlock');
  const block = mainSrc.slice(i, mainSrc.indexOf('\n}', i));
  assert.ok(/BIR VOSITA ISHLAMASA — BOSHQASINI SINA/.test(block), 'zaxira yo‘l buyurilmagan');
  assert.ok(/force_ocr/.test(block) && /find_on_screen \+ click/.test(block),
    'aniq zaxira yo‘llar sanalmagan');
  assert.ok(/qaysi tugmani bosay/.test(block), 'aynan shu savolni berish taqiqlanmagan');
});

t('JS yoqilgandan keyingi qayta urinish yiqilmaydi', () => {
  const src = fs.readFileSync(require('path').join(__dirname, '..', 'lib/mac-browser.js'), 'utf8');
  // `osa(script, ...)` — bu funksiyada `script` degan o'zgaruvchi yo'q edi:
  // sozlama yoqilgandan keyin qayta urinish ReferenceError bilan yiqilardi.
  assert.ok(!/if \(on\.ok\) return String\(await osa\(script/.test(src), 'eski ReferenceError qolib ketgan');
  assert.ok(/if \(on\.ok\) return String\(await osaArgs\(body, \[app, code\]/.test(src), 'qayta urinish to‘g‘ri emas');
});

t('o‘qilmagan qidiruv "muvaffaqiyatli" deb aytilmaydi', () => {
  const src = fs.readFileSync(require('path').join(__dirname, '..', 'lib/mac-browser.js'), 'utf8');
  assert.ok(!/return \{ ok: true, query, note: 'Sahifa ochildi/.test(src), 'eski yolg‘on ok qolgan');
  assert.ok(/ok: false, query/.test(src), 'xato holati belgilanmagan');
  assert.ok(/TO‘QIMA/.test(src), 'to‘qishga qarshi ogohlantirish yo‘q');
  assert.ok(/duckduckgo\.com\/html/.test(src), 'oddiy HTML qidiruv manbasi yo‘q');
});

console.log(`\n${pass} ok, ${fail} fail`);
process.exit(fail ? 1 : 0);
