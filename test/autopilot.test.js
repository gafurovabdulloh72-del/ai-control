// The autopilot is the only part of the app that acts when nobody asked it to, so the two
// ways it can go wrong are the two things worth pinning: it fires when it should not
// (interrupting, repeating, running all night), or it never fires at all (a Mac asleep at
// 08:30 silently losing the morning brief). Everything below is one of those two cases.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
const t = (n, f) => { try { f(); console.log('  ok   ' + n); pass++; }
  catch (e) { console.log('  FAIL ' + n + '\n       ' + e.message); fail++; } };

const ap = require('../lib/autopilot');
const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
const preloadSrc = fs.readFileSync(path.join(__dirname, '..', 'preload.js'), 'utf8');
const htmlSrc = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
const rendSrc = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
const storeSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'store.js'), 'utf8');

const ON = { ...ap.DEFAULTS, enabled: true };
const at = (h, m = 0) => new Date(2026, 11, 7, h, m, 0);

console.log('\nautopilot — o‘zi ishlaydigan rejim');

// ---------- when it runs ----------

t('o‘chiq bo‘lsa hech qachon ishlamaydi', () => {
  for (let h = 0; h < 24; h++) {
    assert.strictEqual(ap.due(ap.DEFAULTS, {}, at(h)), null, `${h}:00 da ishga tushdi`);
  }
});

t('ertalabki xulosa belgilangan vaqtda ishlaydi', () => {
  assert.strictEqual(ap.due(ON, { lastRun: {} }, at(8, 35)), 'morning');
});

t('vaqtidan oldin ishlamaydi', () => {
  assert.notStrictEqual(ap.due(ON, { lastRun: {} }, at(7, 55)), 'morning');
});

t('Mac uyquda bo‘lsa ham xulosa yo‘qolmaydi (kechikib ishlaydi)', () => {
  assert.strictEqual(ap.due(ON, { lastRun: {} }, at(10, 30)), 'morning');
});

t('juda kech bo‘lsa o‘tkazib yuboradi — tushda ertalabki xulosa aytilmaydi', () => {
  const k = ap.due(ON, { lastRun: {} }, at(12, 30));
  assert.notStrictEqual(k, 'morning');
});

t('bir kunda bir marta — bugun ishlagan bo‘lsa qayta ishlamaydi', () => {
  const state = { lastRun: { morning: ap.dayKey(at(9)) }, told: [] };
  assert.notStrictEqual(ap.due(ON, state, at(9, 30)), 'morning');
});

t('ertasi kuni yana ishlaydi', () => {
  const state = { lastRun: { morning: '2026-12-06' } };
  assert.strictEqual(ap.due(ON, state, at(8, 35)), 'morning');
});

t('kechqurungi yakun o‘z vaqtida', () => {
  const state = { lastRun: { morning: ap.dayKey(at(21)), watch: at(21).getTime() } };
  assert.strictEqual(ap.due(ON, state, at(21, 5)), 'evening');
});

// ---------- the watcher ----------

t('kuzatuv muddati yetganda ishlaydi', () => {
  const state = { lastRun: { morning: ap.dayKey(at(12)), watch: at(10, 30).getTime() } };
  assert.strictEqual(ap.due(ON, state, at(12)), 'watch');
});

t('hozirgina qaragan bo‘lsa qayta qaramaydi', () => {
  const state = { lastRun: { morning: ap.dayKey(at(12)), watch: at(11, 45).getTime() } };
  assert.strictEqual(ap.due(ON, state, at(12)), null);
});

t('ish vaqtidan tashqari — kechasi bezovta qilmaydi', () => {
  const state = { lastRun: { morning: ap.dayKey(at(2)), evening: ap.dayKey(at(2)), watch: 0 } };
  assert.strictEqual(ap.due(ON, state, at(2)), null);
  assert.strictEqual(ap.due(ON, state, at(23, 30)), null);
});

t('juda tez-tez qaramaydi — eng kami 15 daqiqa', () => {
  const cfg = { ...ON, morning: false, evening: false, watchEveryMin: 1 };
  const state = { lastRun: { watch: at(12).getTime() } };
  assert.strictEqual(ap.due(cfg, state, at(12, 5)), null, '5 daqiqada qayta qaradi');
  assert.strictEqual(ap.due(cfg, state, at(12, 20)), 'watch');
});

t('noto‘g‘ri vaqt yozilsa ishdan chiqmaydi', () => {
  for (const bad of ['', null, '25:00', '9', 'ertalab', '12:99']) {
    const cfg = { ...ON, watch: false, evening: false, morningAt: bad };
    assert.doesNotThrow(() => ap.due(cfg, {}, at(9)));
    assert.strictEqual(ap.due(cfg, {}, at(9)), null, `"${bad}" qabul qilindi`);
  }
});

// ---------- what it says ----------

t('yangilik bo‘lmasa jim turadi', () => {
  assert.strictEqual(ap.worthTelling('watch', 'YANGILIK-YO‘Q'), false);
  assert.strictEqual(ap.worthTelling('watch', '  '), false);
  assert.strictEqual(ap.worthTelling('watch', 'Yangilik yo‘q deyman: ' + ap.NOTHING), false);
});

t('haqiqiy xabar bo‘lsa aytadi', () => {
  assert.strictEqual(ap.worthTelling('watch', 'Jasur akadan xabar bor — ertaga uchrashuvni so‘rayapti.'), true);
});

t('ertalabki xulosa bo‘sh bo‘lmasa doim aytiladi', () => {
  assert.strictEqual(ap.worthTelling('morning', 'Bugun soat 14:00 da uchrashuv bor.'), true);
  assert.strictEqual(ap.worthTelling('morning', ''), false);
});

t('bir xil xabar ikki marta aytilmaydi', () => {
  const a = 'Jasur akadan xabar bor — ertaga uchrashuvni so‘rayapti.';
  assert.strictEqual(ap.fingerprint(a), ap.fingerprint(a + '  '), 'bo‘sh joy izni o‘zgartirdi');
  assert.strictEqual(ap.fingerprint(a), ap.fingerprint(a.toUpperCase()), 'katta harf izni o‘zgartirdi');
  assert.notStrictEqual(ap.fingerprint(a), ap.fingerprint('Dilnozadan xabar bor.'));
});

t('allaqachon aytilganlar so‘rovga qo‘shiladi', () => {
  const p = ap.promptFor('watch', { alreadyTold: ['Jasur akadan xabar'] });
  assert.ok(/ALLAQACHON AYTILGAN/.test(p) && /Jasur akadan xabar/.test(p));
});

t('so‘rov hech narsa yozishni yoki so‘rashni buyurmaydi', () => {
  for (const k of ['morning', 'watch', 'evening']) {
    const p = ap.promptFor(k);
    assert.ok(/Savol berma/.test(p), `${k}: savol berish taqiqlanmagan`);
    assert.ok(/hech narsa yozma va yuborma/.test(p), `${k}: yozish taqiqlanmagan`);
    assert.ok(/yoningda emas/.test(p), `${k}: foydalanuvchi yo‘qligi aytilmagan`);
  }
});

t('har bir ishning o‘z sarlavhasi bor', () => {
  for (const k of ['morning', 'watch', 'evening']) {
    assert.ok(ap.TITLES[k] && ap.TITLES[k].length > 2, `${k}: sarlavha yo‘q`);
  }
});

t('keyingi ish vaqti odam tilida ko‘rsatiladi', () => {
  assert.strictEqual(ap.nextRunText(ap.DEFAULTS, {}), 'O‘chiq');
  const txt = ap.nextRunText(ON, {});
  assert.ok(/08:30/.test(txt) && /21:00/.test(txt) && /60 daqiqada/.test(txt), txt);
});

// ---------- wiring ----------

t('sozlamalarda o‘chiq holda keladi', () => {
  assert.ok(/autopilot:\s*\{/.test(storeSrc), 'store’da autopilot yo‘q');
  assert.ok(/autopilotState:/.test(storeSrc), 'holat saqlanmaydi');
  const blk = storeSrc.slice(storeSrc.indexOf('autopilot: {'), storeSrc.indexOf('autopilotState'));
  assert.ok(/enabled:\s*false/.test(blk), 'o‘zidan yoqilgan holda keladi');
});

t('taymer ishga tushadi', () => {
  assert.ok(/setupAutopilot\(\);/.test(mainSrc), 'taymer ishga tushirilmagan');
  assert.ok(/setInterval\(autopilotTick/.test(mainSrc), 'tekshiruv taymeri yo‘q');
});

t('suhbat ketayotganda gapirmaydi', () => {
  const i = mainSrc.indexOf('async function autopilotTick');
  const body = mainSrc.slice(i, mainSrc.indexOf('\n}', i));
  assert.ok(/sessionLive/.test(body), 'jonli suhbat tekshirilmaydi');
  assert.ok(/autopilotBusy/.test(body), 'bir vaqtda ikki ish ketishi mumkin');
  assert.ok(/app:sessionState/.test(mainSrc) && /app:sessionState/.test(preloadSrc),
    'renderer suhbat holatini aytmaydi');
  assert.ok(/markSession\(true\)/.test(rendSrc) && /markSession\(false\)/.test(rendSrc),
    'suhbat boshlanishi/tugashi xabar qilinmaydi');
  // The flag must be raised only once a session really exists. Setting it before the
  // key/engine checks left it stuck on after any failed start, and the autopilot — which
  // waits for a quiet moment — would then have waited forever.
  const stAt = rendSrc.indexOf('async function startSession');
  const startBody = rendSrc.slice(stAt, rendSrc.indexOf('\n  }\n', stAt));
  const raise = startBody.indexOf('markSession(true)');
  assert.ok(raise > 0, 'startSession bayroqni ko‘tarmaydi');
  assert.ok(startBody.slice(0, raise).split('return;').length - 1 >= 3,
    'bayroq tekshiruvlardan oldin ko‘tarilgan — muvaffaqiyatsiz urinish uni yoqib qoldiradi');
  assert.ok(/markSession\(false\)/.test(startBody), 'xatolikda bayroq tushirilmaydi');
});

t('kalit yoki Jarvis bo‘lmasa ishlamaydi', () => {
  const i = mainSrc.indexOf('async function runAutopilot');
  const body = mainSrc.slice(i, mainSrc.indexOf('\n}\n', i));
  assert.ok(/claudeKeyFor\(s\)/.test(body), 'kalitsiz ishga tushadi');
  assert.ok(/s\.jarvis/.test(body), 'Jarvis o‘chiq bo‘lsa ham ishga tushadi');
  assert.ok(/darwin/.test(body), 'macOS tekshirilmaydi');
});

t('avval bildirishnoma, ovoz faqat bosilganda', () => {
  const i = mainSrc.indexOf('function deliverAutopilot');
  const body = mainSrc.slice(i, mainSrc.indexOf('\n}\n', i));
  assert.ok(/new Notification/.test(body), 'bildirishnoma yuborilmaydi');
  assert.ok(/speak: true/.test(body), 'bosilganda ovoz yoqilmaydi');
  const clickAt = body.indexOf("n.on('click'");
  assert.ok(clickAt > 0 && body.indexOf('speak: true') > clickAt, 'ovoz bosilishdan oldin');
});

t('vositalar bilan ishlaydi va cheksiz aylanmaydi', () => {
  const i = mainSrc.indexOf('async function runAutopilot');
  const body = mainSrc.slice(i, mainSrc.indexOf('\n}\n', i));
  assert.ok(/macActions\.TOOLS/.test(body), 'vositalarsiz ishlaydi');
  assert.ok(/maxRounds:/.test(body) && /budgetMs:/.test(body), 'chegara qo‘yilmagan');
});

t('sozlamalar oynasi bor va modeldan kelgan matn xavfsiz ko‘rsatiladi', () => {
  for (const id of ['apEnabled', 'apMorning', 'apMorningAt', 'apWatch', 'apEvery',
    'apFrom', 'apTo', 'apEvening', 'apEveningAt', 'apRun', 'apReports']) {
    assert.ok(htmlSrc.includes(`id="${id}"`), `${id} yo‘q`);
  }
  const i = rendSrc.indexOf('async function renderAutopilot');
  const body = rendSrc.slice(i, rendSrc.indexOf('\n  }', i));
  assert.ok(/createTextNode/.test(body), 'hisobot matni HTML sifatida qo‘yilyapti');
});

console.log(`\n${pass} ok, ${fail} fail`);
process.exit(fail ? 1 : 0);
