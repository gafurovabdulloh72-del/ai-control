// The design system, and the two things in it that were user-visible bugs rather than
// taste: the word "undefined" rendered into the memory panel, and status boxes that drew
// empty shaded rectangles when the app had nothing to put in them.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
const t = (n, f) => { try { f(); console.log('  ok   ' + n); pass++; }
  catch (e) { console.log('  FAIL ' + n + '\n       ' + e.message); fail++; } };

const css = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'style.css'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');

console.log('\ndesign — tizim va ko‘rinadigan xatolar');

t('to‘rtta shkala e’lon qilingan', () => {
  // Rang shkalasi 1.14.0 da HUD palitrasiga o'tdi: --accent/--teal o'rniga
  // --hud (tizim rangi) va holat ranglari (--hear/--think/--speak).
  for (const v of ['--s1', '--s6', '--r1', '--rf', '--t-xs', '--t-xl', '--hud', '--hear', '--think', '--speak']) {
    assert.ok(css.includes(v + ':'), `${v} yo‘q`);
  }
});

t('har bir panel kartalarga bo‘lingan', () => {
  for (const id of ['settingsPanel', 'jarvisPanel', 'memoryPanel']) {
    const i = html.indexOf(`id="${id}"`);
    const body = html.slice(i, html.indexOf('</section>', i));
    assert.ok(/class="card"/.test(body), `${id} hamon bir ustun`);
  }
});

t('"undefined" ekranga chiqmaydi', () => {
  // It did: "undefined kun ketma-ket" in the memory panel on a fresh install.
  const i = app.indexOf("$('#mStreak')");
  const block = app.slice(i - 500, i + 900);
  assert.ok(/Number\.isFinite/.test(block), 'raqam tekshirilmaydi');
  assert.ok(/if \(!n\(st\.days\) && !n\(st\.totalMinutes\)\) return;/.test(block),
    'ma’lumot bo‘lmasa chiplar umuman chiqmasligi kerak');
  const h = app.indexOf("$('#hStats')");
  assert.ok(/hn\(hs\.count\)/.test(app.slice(h - 300, h + 400)), 'tarix sarlavhasi ham himoyalanmagan');
});

t('bo‘sh holat qutilari joy egallamaydi', () => {
  for (const sel of ['.help:empty', '.mono:empty', '.list:empty', '.streak:empty']) {
    assert.ok(css.includes(sel), `${sel} yashirilmagan`);
  }
});

t('yoqish/o‘chirish tugmasi haqiqiy switch', () => {
  assert.ok(/input\[type=checkbox\]\.switch/.test(css), 'switch uslubi yo‘q');
  assert.ok(/class="switch"/.test(html), 'Jarvis tugmasi switch emas');
});

t('katakchalar birinchi qatorga tekislanadi', () => {
  // Native checkboxes sat on a different baseline to a two-line label.
  const i = css.indexOf('.check {');
  const block = css.slice(i, i + 260);
  assert.ok(/align-items: flex-start/.test(block), 'ikki qatorli yozuvda qiyshayadi');
});

t('maydon yonidagi tugma maydon bilan bir balandlikda', () => {
  assert.ok(/\.row:has\(> input\) > \.small/.test(css), 'tugma va maydon balandligi har xil qoladi');
});

t('suhbat boshlanganda matnga joy beriladi', () => {
  assert.ok(/body:has\(#captions \.line\) #orbWrap/.test(css), 'orb joyni egallab turaveradi');
});

t('bo‘sh subtitr maydoni teshik qoldirmaydi', () => {
  assert.ok(/#captions:empty/.test(css) && /#captions:not\(:has\(\.line\)\)/.test(css));
});

t('tanlov ro‘yxatida matn belgini bosib ketmaydi', () => {
  const i = css.indexOf('select {');
  const block = css.slice(i, i + 420);
  assert.ok(/padding-right: 34px/.test(block) && /text-overflow: ellipsis/.test(block));
});

t('tor oynada ikki ustun bitta bo‘ladi', () => {
  assert.ok(/@media \(max-width: 420px\)/.test(css), 'tor oyna uchun moslashuv yo‘q');
});

t('asosiy ekranda faqat kerakli narsa qoldi', () => {
  // He asked for the intent chips and the mode switch gone from the main screen.
  const main = html.slice(html.indexOf('<main id="main"'), html.indexOf('</main>'));
  assert.ok(!/id="intentRow"/.test(main), 'yo‘nalish chiplari hamon asosiy ekranda');
  assert.ok(!/id="modeSwitch"/.test(main), 'rejim tugmasi hamon asosiy ekranda');
});

t('u o‘chirishni so‘ragan narsalar butunlay yo‘q', () => {
  // 1.9 moved these into Settings; in 1.12 he asked for them gone — along with games, mood,
  // persona sliders, the silence nudge, chimes and push-to-talk. Not hidden: gone.
  for (const id of ['intentRow', 'modeSwitch', 'gameCard', 'gamesPanel', 'btnGames', 'moodBadge', 'mMoods',
    'mWeekly', 'weeklyCard', 'sPersona', 'tHumor', 'sAddress', 'sVocative', 'sNudge', 'sChimes',
    'btnPtt', 'pttControls', 'sOpenaiKey', 'sSttProvider']) {
    assert.ok(!html.includes(`id="${id}"`), `${id} hali ham bor`);
  }
  const app = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
  for (const word of ['chime(', 'classifyMood', 'HamdardGames', 'pttDown', 'setIntent', 'OPENAI_VOICES']) {
    assert.ok(!app.includes(word), `app.js da hali ${word} bor`);
  }
  for (const f of ['renderer/games.js', 'lib/persona.js', 'lib/openai.js']) {
    assert.ok(!fs.existsSync(path.join(__dirname, '..', f)), `${f} o‘chirilmagan`);
  }
});

t('mikrofonni o‘chirish tugmasi bor va faqat suhbat paytida', () => {
  assert.ok(/id="btnMute"/.test(html), 'tugma yo‘q');
  assert.ok(/id="liveBar" class="row hidden"/.test(html), 'suhbatsiz ham ko‘rinib turadi');
  assert.ok(/\$\('#liveBar'\)\.classList\.toggle\('hidden', !active\)/.test(app));
});

t('o‘chirilganda ovoz haqiqatan yuborilmaydi', () => {
  const mic = app.slice(app.indexOf('class Mic'), app.indexOf('class Player'));
  assert.ok(/setMuted\(on\)/.test(mic), 'mute yo‘q');
  assert.ok(/t\.enabled = !this\.muted/.test(mic), 'trek o‘chirilmaydi');
  assert.ok(/if \(this\.muted\) return;/.test(mic),
    'o‘chiq trek ham jim kadr yuboradi — ular tashlanishi kerak');
});

t('suhbat tugaganda mikrofon o‘zi qayta yoqiladi', () => {
  assert.ok(/if \(!active && micMuted\) \{ micMuted = false; applyMute\(\); \}/.test(app),
    'keyingi suhbat jim boshlanib qoladi');
});

t('uzun bo‘limlar yig‘ilgan holda ochiladi', () => {
  assert.ok(/card-title foldable/.test(html), 'yig‘iladigan sarlavha yo‘q');
  assert.ok(/classList\.add\('folded'\)/.test(app), 'boshida yig‘ilmaydi');
  assert.ok(/\.card\.folded > \*:not\(\.card-title\)/.test(css), 'yig‘ilgani ko‘rinmaydi');
});

t('kam gapirish va qat’iylik ko‘rsatmasi bor', () => {
  const g = fs.readFileSync(path.join(__dirname, '..', 'lib', 'gemini.js'), 'utf8');
  assert.ok(/QANDAY GAPIRASAN/.test(g), 'ko‘rsatma yo‘q');
  assert.ok(/natijani ayt, jarayonni emas/.test(g), 'jarayonni so‘zlab berish taqiqlanmagan');
  assert.ok(/yumshatkichlarni tashla/.test(g), 'qat’iylik aytilmagan');
});

t('interfeysda shrift belgisi emas, chizilgan belgi ishlatiladi', () => {
  // Emoji va geometrik belgilar (\u2715 \u2713 \u25b6 \u25a0 \u2190 \u26a0) har Mac'da boshqacha chiziladi va
  // "soda" ko'rinadi. Interfeys belgilari SVG bo'lishi shart.
  const glyph = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{25A0}-\u{25FF}\u{FE0F}]/u;
  for (const [name, src] of [['index.html', html], ['app.js', app], ['style.css', css]]) {
    const bad = src.split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => glyph.test(l));
    assert.equal(bad.length, 0, `${name}: shrift belgisi qoldi \u2014 ${bad.slice(0, 3).map(([n, l]) => n + ': ' + l.trim().slice(0, 60)).join(' | ')}`);
  }
});

t('xotira paneli chala ma\u2019lumotdan ham o\u2018lmaydi', () => {
  assert.ok(/const arr = \(v\) => \(Array\.isArray\(v\) \? v : \[\]\);/.test(app),
    'yo\u2018q maydon butun panelni bo\u2018sh qoldiradi');
  assert.ok(/stats: raw\.stats \|\| \{\}/.test(app), 'stats yo\u2018q bo\u2018lsa yiqiladi');
  assert.ok(/r\.catch\(panelFail\)/.test(app), 'panel xatosi jim yutiladi');
});

t('subtitr maydonida aylantirish chizig\u2018i matn ustiga chiqmaydi', () => {
  assert.ok(/scrollbar-gutter: stable both-edges/.test(css), 'scrollbar joyi ajratilmagan');
});

console.log(`\n${pass} ok, ${fail} fail`);
process.exit(fail ? 1 : 0);
