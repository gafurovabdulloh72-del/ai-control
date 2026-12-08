// 1.16.6 — EGASINING SINOVI: "ishlayapti, lekin ishlamayapti".
//
// Egasi 1.16.5 ni ovozda sinab ko'rdi. Transkript (uning so'zlari va ilovaning javobi):
//
//   — Telegramga kirib, search bo'limidan Abdulloh akaga assalomu alaykum deb yozib yubor.
//   — Kontakt qidiryapman.
//   — Qo'lsiz rejim faol bo'lgani uchun Telegramdagi kontaktni qidirib, xabar yubora
//     olmayapman. Bu ishni rejimni o'chirganingizdan so'ng bajaraman.
//   — O'sha sozlamani yoqib qo'y.
//   — Qaysi sozlamani yoqishni xohlaysiz?            ← (1) TO'SIQNI O'ZI QO'YGAN, LEKIN BILMAYDI
//   — Telegramga kirib Abdulloh assalomu alaykum deb yozdim.   ← (2) YOLG'ON: yozmagan
//
// va: "suhbat rejimi yonganda men suhbat desam ishga tushmayapti"  ← (3) uyg'otuvchi so'z
// va: "barcha ruxsatlarni bir bo'limga yig', sarson bo'lib yurmaylik" ← (4) bitta joy
//
// Shu to'rttasi shu yerda qo'riqlanadi.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
const t = (n, f) => { try { f(); console.log('  ok   ' + n); pass++; }
  catch (e) { console.log('  FAIL ' + n + '\n       ' + e.message); fail++; } };

const cv = require('../lib/carvoice.js');
const u = require('../lib/understand.js');
const root = path.join(__dirname, '..');
const src = (f) => fs.readFileSync(path.join(root, f), 'utf8');

// ---------------------------------------------------------------------------
console.log('\n(1) “O‘sha sozlamani yoqib qo‘y” — qaysi sozlama ekani SO‘RALMAYDI');
// ---------------------------------------------------------------------------
t('to‘siq turganda bu gap lokal tanaladi (AI‘ga bormaydi)', () => {
  const r = cv.parseControl('o‘sha sozlamani yoqib qo‘y', { blocked: true });
  assert.ok(r, 'tanilmadi');
  assert.strictEqual(r.cmd, 'allow_now');
});
t('to‘siq yo‘q paytda esa oddiy gap (AI hal qiladi)', () => {
  assert.strictEqual(cv.parseControl('o‘sha sozlamani yoqib qo‘y'), null);
});
t('main.js to‘siqni eslab qoladi (noteBlock/activeBlock)', () => {
  const m = src('main.js');
  assert.ok(/function noteBlock\(/.test(m), 'noteBlock yo‘q');
  assert.ok(/function activeBlock\(/.test(m), 'activeBlock yo‘q');
  assert.ok(/noteBlock\('handsfree'/.test(m), 'qo‘lsiz rejim to‘sig‘i yozilmayapti');
});
t('parseControl ikkala joyda ham `blocked` bilan chaqiriladi', () => {
  const m = src('main.js');
  const calls = m.split('\n').filter(l => l.includes('carvoice.parseControl('));
  assert.ok(calls.length >= 2, 'chaqiruvlar topilmadi: ' + calls.length);
  for (const c of calls) assert.ok(/blocked/.test(c), 'blocked berilmagan: ' + c.trim());
});
t('allow_now qo‘lsiz rejimni o‘chiradi va navbatni yurgizadi', () => {
  const m = src('main.js');
  const i = m.indexOf("case 'allow_now'");
  assert.ok(i > 0, 'allow_now ishlovchisi yo‘q');
  const block = m.slice(i, i + 900);
  assert.ok(/carMode: false/.test(block), 'rejim o‘chirilmayapti');
  assert.ok(/navbatPump\(\)/.test(block), 'kutib turgan ish yurgizilmayapti');
});
t('to‘siq 10 daqiqada eskiradi (eski gapga javoban rejim o‘chmasin)', () => {
  assert.ok(/BLOCK_TTL\s*=\s*10 \* 60 \* 1000/.test(src('main.js')), 'TTL yo‘q');
});
t('rad javobi sozlamaning NOMINI aytadi va “so‘rama” deydi', () => {
  const m = src('main.js');
  assert.ok(/QO‘LSIZ \(MASHINA\) REJIMI yoqiq/.test(m), 'nomi aytilmagan');
  assert.ok(/“Qaysi sozlama\?” deb SO‘RAMA/.test(m), 'savol taqiqlanmagan');
  assert.ok(/hands_free_mode\(\{on:false\}\)/.test(m), 'keyingi qadam aytilmagan');
});

// ---------------------------------------------------------------------------
console.log('\n(2) Bajarilmagan ishni “yozdim” deb aytmaydi');
// ---------------------------------------------------------------------------
t('aynan o‘sha yolg‘on gap to‘xtatiladi', () => {
  const out = u.guardDone('Telegramga kirib Abdulloh assalomu alaykum deb yozdim.',
    { deferred: true, why: 'qo‘lsiz rejim yoqiq' });
  assert.ok(!/yozdim/.test(out), 'da‘vo o‘tib ketdi: ' + out);
  assert.ok(/BAJARMADIM/.test(out), out);
  assert.ok(/qo‘lsiz rejim yoqiq/.test(out), 'sabab aytilmadi: ' + out);
});
t('boshqa da‘vo shakllari ham tutiladi', () => {
  for (const g of ['Xabarni yubordim.', 'Bajardim.', 'Telegramni ochdim va yozdim.',
                   'Eslatma qo‘ydim.', 'Tayyor.', 'Yuborildi.']) {
    const out = u.guardDone(g, { deferred: true });
    assert.ok(/BAJARMADIM/.test(out), `"${g}" o‘tib ketdi`);
  }
});
t('ish bajarilgan bo‘lsa javob TEGILMAYDI', () => {
  const g = 'Telegramga kirib Abdulloh akaga yozdim.';
  assert.strictEqual(u.guardDone(g, { deferred: false }), g);
  assert.strictEqual(u.guardDone(g, {}), g);
});
t('bajarilmagan, lekin da‘vo ham yo‘q — javob tegilmaydi', () => {
  const g = 'Qo‘lsiz rejim yoqiq, shuning uchun keyinroq qilaman.';
  assert.strictEqual(u.guardDone(g, { deferred: true }), g);
});
t('main.js javobni shu qo‘riqdan o‘tkazadi', () => {
  const m = src('main.js');
  assert.ok(/understand\.guardDone\(/.test(m), 'guardDone ulanmagan');
  const i = m.indexOf('understand.guardDone(');
  assert.ok(/deferred:\s*!!activeBlock\(\)/.test(m.slice(i, i + 400)), 'to‘siqqa bog‘lanmagan');
});

// ---------------------------------------------------------------------------
console.log('\n(3) “Suhbat” desa uyg‘onadi');
// ---------------------------------------------------------------------------
t('aniq aytilgan so‘z', () => {
  for (const g of ['suhbat', 'Suhbat', 'Suhbat.', 'suhbatdosh']) {
    assert.ok(u.wakeMatch(g).hit, `"${g}" tanilmadi`);
  }
});
t('STT xato yozsa ham tanaladi', () => {
  // Bitta qisqa so'zni model aynan yozmaydi — egasining shikoyati aynan shundan edi.
  for (const g of ['sohbat', 'suhbet', 'so‘hbat', 'shuhbat', 'suhbat,', 'suhbatt']) {
    assert.ok(u.wakeMatch(g).hit, `"${g}" tanilmadi`);
  }
});
t('qo‘shimcha bilan ham tanaladi, qolgani buyruq bo‘lib ajraladi', () => {
  assert.deepStrictEqual(u.wakeMatch('suhbatga kir'), { hit: true, rest: 'kir' });
  assert.deepStrictEqual(u.wakeMatch('suhbat telegramni och'), { hit: true, rest: 'telegramni och' });
  assert.deepStrictEqual(u.wakeMatch('hey suhbat telegramni och'), { hit: true, rest: 'telegramni och' });
});
t('o‘xshash begona so‘zlar uyg‘otmaydi', () => {
  for (const g of ['sumka', 'subhanalloh', 'salom', 'shu bat emas', 'sabab', 'suhbatlashdik haqida uzoq gaplashdik bugun ertalab soat sakkizda']) {
    assert.ok(!u.wakeMatch(g).hit, `"${g}" noto‘g‘ri uyg‘otdi`);
  }
});
t('gapning boshi 800 ms zaxirada saqlanadi (ilgari 300 ms edi)', () => {
  const a = src('renderer/app.js');
  const m = a.match(/const WAKE_PRE = (\d+)/);
  assert.ok(m, 'WAKE_PRE yo‘q');
  assert.ok(Number(m[1]) >= 8, 'zaxira qisqa: ' + m[1] + ' kadr');
  assert.ok(/wakePre\.length > WAKE_PRE/.test(a), 'zaxira ishlatilmayapti');
});
t('“suhbat, telegramni och” uzunligi uchun ham joy bor', () => {
  const a = src('renderer/app.js');
  const m = a.match(/const WAKE_MAX_MS = (\d+)/);
  assert.ok(m && Number(m[1]) >= 5000, 'chegara qisqa: ' + (m && m[1]));
  assert.ok(!/wakeRecMs > 3200/.test(a), 'eski 3.2 s chegarasi qolib ketgan');
});
t('eshitdi-yu mos kelmasa JIM O‘TMAYDI', () => {
  const a = src('renderer/app.js');
  assert.ok(/uyg‘otuvchi so‘z emas, eshitilgani/.test(a), 'jurnalga yozilmayapti');
  assert.ok(/wakeMissNoted/.test(a), 'ekranda bir marta ko‘rsatilmayapti');
});

// ---------------------------------------------------------------------------
console.log('\n(4) Hamma to‘siq BITTA bo‘limda');
// ---------------------------------------------------------------------------
t('“Tayyormi?” kartasi Kompyuterim panelida', () => {
  const h = src('renderer/index.html');
  assert.ok(/id="jReady"/.test(h), 'ro‘yxat yo‘q');
  assert.ok(/id="jReadyCheck"/.test(h), 'tekshirish tugmasi yo‘q');
  assert.ok(h.indexOf('id="jReady"') < h.indexOf('id="jPerms"'), 'ruxsatlardan keyin turibdi');
});
t('ro‘yxatda ruxsat ham, SOZLAMA ham bor', () => {
  const a = src('renderer/app.js');
  const i = a.indexOf('function readyRows(');
  assert.ok(i > 0, 'readyRows yo‘q');
  const b = a.slice(i, i + 2200);
  for (const need of ['settings.carMode', 'settings.jarvis', 'jarvisAutonomy', 'perms && perms.items']) {
    assert.ok(b.includes(need), need + ' tekshirilmayapti');
  }
});
t('har qatorda tuzatish tugmasi bor', () => {
  const a = src('renderer/app.js');
  assert.ok(/data-ready=/.test(a), 'tugma yo‘q');
  assert.ok(/api\.qolsiz\.set\(false\)/.test(a), 'qo‘lsiz rejimni o‘chirish ulanmagan');
  assert.ok(/api\.jarvis\.openPane\(/.test(a), 'ruxsat oynasi ochilmayapti');
});
t('hammasi joyida bo‘lsa shunday deydi (bo‘sh ro‘yxat emas)', () => {
  assert.ok(/Hammasi joyida/.test(src('renderer/app.js')), 'bo‘sh holat yozuvi yo‘q');
});
t('tayyorlik ruxsatlar bilan birga chiziladi', () => {
  const a = src('renderer/app.js');
  const i = a.indexOf('async function renderPerms(');
  assert.ok(/renderReady\(p\)/.test(a.slice(i, i + 400)), 'renderPerms renderReady‘ni chaqirmayapti');
});

console.log(`\n${pass} ok, ${fail} fail`);
process.exit(fail ? 1 : 0);
