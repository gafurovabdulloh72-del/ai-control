// Fon rejimi: egasi kompyuterda ishlayotganda uning ekraniga tegmasdan ish bajarish.
// Bu yerda macOS chaqiruvlari YO'Q — tekshiriladigan narsa: qaror mantig'i, vosita
// sxemalari, prompt qoidalari va kodda qolib ketgan xalaqit beruvchi naqshlar.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); console.log('  ok   ' + name); pass++; }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + e.message); fail++; }
}
async function ta(name, fn) {
  try { await fn(); console.log('  ok   ' + name); pass++; }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + e.message); fail++; }
}

const root = path.join(__dirname, '..');
const ui = require('../lib/mac-ui');
const quiet = require('../lib/mac-quiet');
const actions = require('../lib/mac-actions');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

console.log('\nFon rejimi: modul');
t('mac-quiet kerakli funksiyalarni beradi', () => {
  for (const f of ['idleSeconds', 'userBusy', 'frontApp', 'appPid', 'launchQuiet',
                   'axPress', 'axSetValue', 'keyToPid', 'textToPid',
                   'mousePos', 'warpMouse', 'withBorrowedFocus', 'windowShotId', 'osaArgs']) {
    assert.equal(typeof quiet[f], 'function', f + ' yo‘q');
  }
});

t('dasturni fonda ochadi — `open -g`', () => {
  const src = read('lib/mac-quiet.js');
  assert.ok(/'open', \['-g', '-a'/.test(src), '-g yo‘q: dastur oldinga chiqib ketadi');
});

t('fokus qarzga olinsa — oldingi dastur va kursor QAYTARILADI', () => {
  const src = read('lib/mac-quiet.js');
  const fn = src.slice(src.indexOf('async function withBorrowedFocus'));
  assert.ok(/finally \{/.test(fn), 'qaytarish finally ichida emas — xato bo‘lsa ekran egasida qolmaydi');
  assert.ok(/set frontmost of application process/.test(fn), 'oldingi dastur qaytarilmaydi');
  assert.ok(/warpMouse\(pos\.x, pos\.y\)/.test(fn), 'kursor joyiga qaytarilmaydi');
});

console.log('\nFon rejimi: qaror mantig‘i');
t('uchta rejim bor va o‘rnatiladi', () => {
  assert.deepEqual(ui.setQuiet('always'), { mode: 'always', idleNeeded: 20 });
  assert.equal(ui.quietMode(), 'always');
  assert.deepEqual(ui.setQuiet('auto', { idleNeeded: 45 }), { mode: 'auto', idleNeeded: 45 });
  ui.setQuiet('auto', { idleNeeded: 20 });
});

ta('“hech qachon tegma”da koordinata bilan bosilmaydi', async () => {
  ui.setQuiet('always');
  await assert.rejects(() => ui.click({ x: 100, y: 100 }), /koordinata bilan bosilmaydi/);
  ui.setQuiet('auto');
});

ta('“hech qachon tegma”da dastursiz tugma bosilmaydi', async () => {
  ui.setQuiet('always');
  await assert.rejects(() => ui.press({ keys: 'cmd+v' }), /qaysi dasturga/);
  ui.setQuiet('auto');
});

ta('“hech qachon tegma”da dastursiz matn yozilmaydi', async () => {
  ui.setQuiet('always');
  await assert.rejects(() => ui.type({ text: 'salom' }), /qaysi dasturga/);
  ui.setQuiet('auto');
});

console.log('\nFon rejimi: vositalar');
t('user_busy vositasi bor', () => {
  const tool = actions.BY_NAME['user_busy'];
  assert.ok(tool, 'user_busy yo‘q');
  assert.ok(/ekranga tegadigan ish/i.test(tool.description), 'nima uchun kerakligi aytilmagan');
  assert.equal(typeof actions.impl.user_busy, 'function');
});

t('matn/tugma/rasm vositalari `app` oladi', () => {
  for (const n of ['type_text', 'press_keys', 'see_screen', 'click']) {
    const p = actions.BY_NAME[n].parameters.properties;
    assert.ok(p.app, n + ' uchun app yo‘q — ish egasining oldidagi dasturga tushadi');
  }
  assert.ok(actions.BY_NAME['focus_app'].parameters.properties.bring_front, 'bring_front yo‘q');
});

t('type_text to‘g‘ridan-to‘g‘ri keystroke qilmaydi', () => {
  const src = read('lib/mac-actions.js');
  assert.ok(/type_text: \(a\) => ui\.type\(a\)/.test(src),
    'type_text mac-ui zinapoyasidan o‘tmaydi — har doim oldindagi dasturga yozadi');
});

console.log('\nXalaqit beruvchi naqshlar kodda qolmagan');
t('brauzer varaqni fonda ochadi', () => {
  const src = read('lib/mac-browser.js');
  const tools = src.slice(src.indexOf('// ---------- the tools ----------'));
  assert.ok(!/\n\s*activate\n/.test(tools), 'brauzer hamon oldinga chiqadi');
  assert.ok(/function setQuiet/.test(src), 'brauzerda fon rejimi yo‘q');
});

t('oynalarni joylash dasturni oldinga chiqarmaydi', () => {
  const src = read('lib/mac-system.js');
  assert.ok(!/to activate/.test(src), 'arrange_windows hamon activate qiladi — ekran sakraydi');
});

console.log('\nKodlash: matn buzilmaydi');
t('matn AppleScript ichiga yozilmaydi, argv orqali boradi', () => {
  // "–" belgisi "вАУ" bo‘lib ketishining sababi aynan shu edi.
  for (const f of ['lib/mac-ui.js', 'lib/mac-quiet.js', 'lib/mac-actions.js']) {
    const src = read(f);
    assert.ok(!/keystroke "\$\{/.test(src), f + ': keystroke matni skript ichiga yozilgan');
  }
  assert.ok(/osaArgs/.test(read('lib/mac-quiet.js')), 'osaArgs yo‘q');
  assert.ok(/on run argv/.test(read('lib/mac-quiet.js')), 'argv shakli ishlatilmagan');
});

t('eslatma va kalendar qo‘shtirnoqni o‘chirmaydi', () => {
  const src = read('lib/mac-actions.js');
  const note = src.slice(src.indexOf('async note_add'), src.indexOf('async note_add') + 700);
  assert.ok(!/replace\(\/"\/g, ''\)/.test(note), 'note_add hamon qo‘shtirnoqni o‘chiradi');
  assert.ok(/osaArgs/.test(note), 'note_add argv ishlatmaydi');
});

console.log('\nKo‘rsatmalar');
t('promptda FON REJIMI bo‘limi bor', () => {
  const src = read('main.js');
  assert.ok(/FON REJIMI — EGASI KOMPYUTERDA ISHLAYOTGANDA/.test(src), 'bo‘lim yo‘q');
  assert.ok(/user_busy bilan so‘ra/.test(src), 'egasi bandmi deb so‘rash aytilmagan');
  assert.ok(/`app` ni HAR DOIM ber/.test(src), 'app berish talab qilinmagan');
  assert.ok(/oxirgi chora/i.test(src), 'koordinata (app’siz) oxirgi chora ekani aytilmagan');
});

t('promptda takror va tekshiruv qoidalari bor', () => {
  const src = read('main.js');
  assert.ok(/Egasi bir ishni QAYTA so‘rasa/.test(src), 'takror so‘rovga qoida yo‘q');
  assert.ok(/Bir xil xabarni ikki marta yuborma/.test(src), 'ikki marta yuborish taqiqlanmagan');
});

t('matnni tahrirlash qoidalari system promptda', () => {
  const g = read('lib/gemini.js');
  assert.ok(/MATNNI TAHRIRLASH/.test(g), 'bo‘lim yo‘q');
  assert.ok(/XOTIRADAN qayta yozma/.test(g), 'manbadan o‘qish talab qilinmagan');
  assert.ok(/NATIJANI O‘ZING TEKSHIR/.test(g), 'tekshirish talab qilinmagan');
  assert.ok(/bir nechta sir/.test(g), 'raqam olib tashlaganda gap buzilishi haqida misol yo‘q');
  assert.ok(/Uzun matnni .*javobda QAYTARMA/.test(g), 'uzun matnni qaytarish taqiqlanmagan');
});

t('sozlama va tanlov bor', () => {
  assert.ok(/quietMode: 'auto'/.test(read('lib/store.js')), 'standart sozlama yo‘q');
  assert.ok(/id="jQuiet"/.test(read('renderer/index.html')), 'tanlov interfeysda yo‘q');
  assert.ok(/quietMode: \$\('#jQuiet'\)\.value/.test(read('renderer/app.js')), 'tanlov saqlanmaydi');
  assert.ok(/applyQuiet/.test(read('main.js')), 'sozlama modullarga uzatilmaydi');
});

setTimeout(() => {
  console.log(`\n${pass} ok, ${fail} fail`);
  process.exit(fail ? 1 : 0);
}, 300);
