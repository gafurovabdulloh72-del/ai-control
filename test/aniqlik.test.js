// ANIQLIK (PRECISION) QO'RIG'I — 1.38.0.
// Skaner (test/eval/scan.js) faqat RECALL'ni o'lchaydi: har ibora o'z niyatiga tushadimi.
// Teskarisi — buyruq BO'LMAGAN gap niyatga TUSHIB KETMASLIGI — hech qayerda o'lchanmasdi,
// holbuki 1.27.0 dan beri uyg'otuvchi so'zsiz ≤8 so'zli "niyatli" gap BAJARILADI va ilova
// ovoz egasini ajratmaydi (mehmon, televizor, radio). Bu test o'sha teshikni yopiq saqlaydi:
// - NEGATIV korpus: suhbat, yangilik, mehmon gapi — directCommand(text).direct === false;
// - POZITIV korpus: egasining haqiqiy qisqa buyruqlari — direct bo'lib QOLISHI kerak
//   (qattiqlashtirish foydali buyruqni o'ldirmasin);
// - TAQIQ: xabar/xat/qo'ng'iroq/shell/quvvat vositalari so'zsiz yo'ldan chiqarilgan.
'use strict';
const assert = require('assert');
const intents = require('../lib/intents');

let n = 0, bad = 0;
function ok(name, fn) {
  n++;
  try { fn(); console.log(`ok ${n} - ${name}`); }
  catch (e) { bad++; console.log(`not ok ${n} - ${name}\n  ${e.message}`); }
}

// ---------- 1. Buyruq BO'LMAGAN gaplar (televizor, mehmon, oddiy suhbat) ----------
// Har biri xonada aytilishi tabiiy gap. Ichida lug'at iborasiga O'XSHASH parcha bo'lsa ham
// uyg'otuvchi so'zsiz BAJARILMASLIGI shart.
const NEGATIVE = [
  // yangiliklar / televizor
  'bugun prezident telegram orqali xalqqa murojaat qildi',
  'yangiliklarda aytishdi internet narxi yana oshar ekan',
  'bu kanalda har kuni kino berishadi',
  'reklamada aytdi shu dastur hammadan tezroq ekan',
  'futbol bugun soat nechada boshlanishini bilmayman',
  // mehmon / oila suhbati
  'mehmonlarga choy qo‘yib bergin bolam',
  'telefoningni menga berib tur',
  'bu musiqa kimniki juda chiroyli ekan',
  'kompyuteringni qachon olgansan o‘zi',
  'ovqat sovib qolyapti kelinglar',
  'sen telegramda kim bilan yozishyapsan',
  'ukam youtube ko‘raverib dars qilmayapti',
  'xonani yig‘ishtirib qo‘ydingmi',
  'bugun havo juda sovuq bo‘ldi',
  'ertaga bozorga chiqamizmi yo uyda qolamizmi',
  // o'ziga gapirish / mulohaza
  'qaysi kinoni ko‘rsam ekan bilmadim',
  'ishlarim juda ko‘payib ketdi bugun',
  'uxlashdan oldin kitob o‘qisam yaxshi bo‘lardi',
  'shu qo‘shiqni eshitgim kelyapti doim',
  'pulni qayerga qo‘yganimni esimdan chiqardim',
];

// ---------- 2. Egasining haqiqiy qisqa buyruqlari — direct QOLISHI kerak ----------
const POSITIVE = [
  'chromeni yopib qo‘y',
  'musiqani to‘xtat',
  'ovozni pasaytir',
  'skrinshot ol',
  'telegramni och',
  'yorqinlikni oshir',
];

// ---------- 3. Tashqariga ta'sir qiladigan buyruqlar — so'zsiz yo'ldan TAQIQ ----------
// (ular faqat "Suhbat" bilan boshlanganda bajariladi)
const DENY_SAMPLES = [
  'onamga qo‘ng‘iroq qil',
  'kompyuterni o‘chir',
];

ok('negativ korpus: buyruq bo‘lmagan gap so‘zsiz bajarilmaydi', () => {
  const leaked = [];
  for (const t of NEGATIVE) {
    const d = intents.directCommand(t);
    if (d.direct) leaked.push(`"${t}" -> ${d.tool} (cover ${d.cover})`);
  }
  assert.strictEqual(leaked.length, 0, 'o‘tib ketdi:\n  ' + leaked.join('\n  '));
});

ok('pozitiv korpus: haqiqiy qisqa buyruq direct bo‘lib qoladi', () => {
  const dead = [];
  for (const t of POSITIVE) {
    const d = intents.directCommand(t);
    if (!d.direct) dead.push(`"${t}" -> ${d.why || 'rad'} (tool ${d.tool || 'yo‘q'}, cover ${d.cover ?? '-'})`);
  }
  assert.strictEqual(dead.length, 0, 'o‘lib qoldi:\n  ' + dead.join('\n  '));
});

ok('taqiq ro‘yxati: tashqi ta’sirli vosita so‘zsiz ishlamaydi', () => {
  for (const t of DENY_SAMPLES) {
    const d = intents.directCommand(t);
    assert.strictEqual(d.direct, false, `"${t}" so‘zsiz o‘tib ketdi (${d.tool})`);
  }
  // ro'yxatning o'zi ham joyida tursin
  for (const tool of ['message_send', 'mail_send', 'make_call', 'run_shell', 'power_action', 'ai_chat_task']) {
    assert.ok(intents.DIRECT_DENY.has(tool), `DIRECT_DENY da ${tool} yo‘q`);
  }
});

ok('uzun gap direct emas (9+ so‘z)', () => {
  const d = intents.directCommand('iltimos menga chromeni ochib keyin yana telegramni ham ochib bera olasanmi');
  assert.strictEqual(d.direct, false);
});

ok('qamrov sharti: ibora gapning kichik qismi bo‘lsa rad', () => {
  // "telegram" so'zi bor, lekin gap buyruq emas — qamrov past bo'lishi kerak
  const d = intents.directCommand('do‘stim telegram haqida gapirib berdi kecha');
  assert.strictEqual(d.direct, false, JSON.stringify(d));
});

console.log(`\n${bad ? 'FAILED' : 'ok'} — ${n - bad}/${n}`);
process.exit(bad ? 1 : 0);
