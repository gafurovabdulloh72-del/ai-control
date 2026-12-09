// 1.18.0 — EKRANDAN O'QISH: ilova O'Z OYNASINI o'qib qo'ymasin.
//
// Egasining sinovi (1.17.0): "Telegramdan oxirgi xabarlarni o'qib ber" → ilova olti marta
// "ekranda faqat o'zimizning suhbatimiz ko'rinyapti" dedi, ruxsatdan gumon qildi va to'rt
// marta mayda savol berdi. Sabab ruxsat emas, KOD edi:
//   (1) `read_text_on_screen({app})` OCR'ga `app` ni BERMASDI → butun ekran o'qilardi,
//       eng oldinda esa AI Suhbat oynasi turardi;
//   (2) `mac-ocr.readScreen` da oyna rasmi sharti `frontOnly && windowId` edi, ya'ni
//       windowId yolg'iz kelganda jimgina butun ekranga tushardi;
//   (3) `find_on_screen` da `app` umuman yo'q edi → koordinata bizning oynamizdan kelardi
//       va `click` bizning tugmamizni bosardi ("Qidiruv maydoni ochildi. Nimani qidiramiz?").
// Bu testlar o'sha uch naqshning qaytib kirishini to'xtatadi.
const assert = require('assert');
const ocr = require('../lib/mac-ocr');
const quiet = require('../lib/mac-quiet');
const ui = require('../lib/mac-ui');
const understand = require('../lib/understand');
const persist = require('../lib/persist');

let pass = 0, fail = 0;
const queue = [];
const t = (n, f) => queue.push([n, f]);
async function run() {
  for (const [n, f] of queue) {
    try { await f(); console.log('  ok   ' + n); pass++; }
    catch (e) { console.log('  FAIL ' + n + '\n       ' + e.message); fail++; }
  }
}

const SELF_TEXT = [
  { t: 'AI Suhbat', c: 0.9, x: 0.1, y: 0.9, w: 0.1, h: 0.02 },
  { t: 'Tinglayapman…', c: 0.9, x: 0.1, y: 0.8, w: 0.1, h: 0.02 },
  { t: 'TIZIM TAYYOR', c: 0.9, x: 0.1, y: 0.1, w: 0.1, h: 0.02 },
];
const CHAT_TEXT = [
  { t: 'Firdavs Fatihov', c: 0.9, x: 0.3, y: 0.9, w: 0.2, h: 0.02 },
  { t: 'Assalomu alaykum, ertaga uchrashamizmi?', c: 0.9, x: 0.3, y: 0.8, w: 0.3, h: 0.02 },
  { t: 'Ha, soat 10 da', c: 0.9, x: 0.3, y: 0.7, w: 0.2, h: 0.02 },
];

// ---------- 1. rasm argumentlari ----------

t('oyna id yolg‘iz kelsa ham AYNAN o‘sha oyna rasmi olinadi', () => {
  const a = ocr.captureArgs({ windowId: 42, out: '/tmp/x.png' });
  assert.ok(a.includes('-l'), 'oyna rasmi olinmayapti — butun ekran o‘qiladi');
  assert.strictEqual(a[a.indexOf('-l') + 1], '42');
  assert.ok(a.includes('-o'), 'soya olinmadi — koordinata ~20px suriladi');
  // Eski xato: windowId bor-u, frontOnly yo'q — jimgina butun ekran.
  const b = ocr.captureArgs({ windowId: 42, frontOnly: false, out: '/tmp/x.png' });
  assert.deepStrictEqual(a, b, 'frontOnly’ga bog‘liq qolgan');
  assert.ok(!ocr.captureArgs({ out: '/tmp/x.png' }).includes('-l'), 'id bermasa ham oyna olinyapti');
});

// ---------- 2. koordinata ----------

t('oyna rasmidagi koordinata ekran nuqtasiga to‘g‘ri aylanadi', () => {
  const raw = [{ t: 'xabar', c: 0.9, x: 0.5, y: 0.5, w: 0, h: 0 }];
  const screen = { width: 1512, height: 982 };
  const full = ocr.mapLines(raw, { screen });
  assert.deepStrictEqual([full[0].x, full[0].y], [756, 491], 'butun ekran hisobi buzildi');
  const win = ocr.mapLines(raw, { screen, box: { x: 100, y: 50, w: 800, h: 600 } });
  assert.deepStrictEqual([win[0].x, win[0].y], [500, 350], 'oyna ichidagi nuqta noto‘g‘ri');
});

t('ishonchi past qatorlar tashlanadi, tartib yuqoridan pastga', () => {
  const raw = [
    { t: 'past', c: 0.1, x: 0.1, y: 0.9, w: 0, h: 0 },
    { t: 'ikkinchi', c: 0.9, x: 0.1, y: 0.5, w: 0, h: 0 },
    { t: 'birinchi', c: 0.9, x: 0.1, y: 0.9, w: 0, h: 0 },
  ];
  const got = ocr.mapLines(raw, { screen: { width: 1000, height: 1000 }, minConfidence: 0.3 });
  assert.deepStrictEqual(got.map(l => l.text), ['birinchi', 'ikkinchi']);
});

// ---------- 3. o'z oynasini tanish ----------

t('o‘z oynasini tanidi, chat oynasini o‘ziga o‘xshatmadi', () => {
  assert.strictEqual(ui.looksLikeSelf(ocr.mapLines(SELF_TEXT, {})), true, 'o‘z oynasini tanimadi');
  assert.strictEqual(ui.looksLikeSelf(ocr.mapLines(CHAT_TEXT, {})), false, 'chatni o‘zi deb o‘yladi');
  assert.strictEqual(ui.looksLikeSelf([]), false);
  // Bitta so'z tasodifan tushishi mumkin — ikkitadan kam bo'lsa ayblamaydi.
  assert.strictEqual(ui.looksLikeSelf([{ text: 'AI Suhbat haqida gaplashdik' }]), false);
});

// ---------- 4. read_text_on_screen({app}) ----------

t('app berilsa AYNAN o‘sha oynaning rasmidan o‘qiladi', async () => {
  const realBox = quiet.windowBox, realRead = ocr.readScreen;
  const seen = [];
  quiet.windowBox = async ({ app }) => ({ id: 77, x: 10, y: 20, w: 900, h: 700, app });
  ocr.readScreen = async (o) => { seen.push(o); return { lines: ocr.mapLines(CHAT_TEXT, { screen: o.screen, box: o.box }) }; };
  try {
    const r = await ui.screenText({ app: 'Telegram', limit: 50 });
    assert.strictEqual(seen.length, 1, 'ikki marta rasm olindi');
    assert.strictEqual(seen[0].windowId, 77, 'oyna id OCR‘ga berilmadi — butun ekran o‘qiladi');
    assert.ok(seen[0].box && seen[0].box.w === 900, 'oyna o‘lchami berilmadi — koordinata buziladi');
    assert.strictEqual(r.source, 'oyna rasmi (OCR)');
    assert.strictEqual(r.window, 'Telegram');
    assert.ok(/Firdavs/.test(r.text) && /soat 10/.test(r.text), 'xabarlar o‘qilmadi');
    assert.ok(!r.self, 'o‘z oynasi deb belgilandi');
  } finally { quiet.windowBox = realBox; ocr.readScreen = realRead; }
});

t('app‘siz chaqirilib o‘z oynasi o‘qilsa — TAN OLADI va o‘qib berishni taqiqlaydi', async () => {
  const realRead = ocr.readScreen;
  ocr.readScreen = async (o) => ({ lines: ocr.mapLines(SELF_TEXT, { screen: o.screen }) });
  try {
    const r = await ui.screenText({});
    assert.strictEqual(r.self, true, 'o‘z oynasini o‘qib, buni aytmadi');
    assert.ok(/O‘QIB BERMASLIK|o‘qib bermaslik/.test(r.note), 'taqiq aytilmadi');
    assert.ok(/read_text_on_screen\(\{app/.test(r.note), 'to‘g‘ri yo‘l ko‘rsatilmadi');
  } finally { ocr.readScreen = realRead; }
});

t('oyna topilmasa bir marta ochib qayta so‘raydi, keyin sababini aytadi', async () => {
  const realBox = quiet.windowBox, realRead = ocr.readScreen;
  let tries = 0;
  quiet.windowBox = async () => { tries++; throw new Error('"Telegram" oynasi topilmadi (yig‘ilgan yoki yopiq bo‘lishi mumkin)'); };
  ocr.readScreen = async (o) => ({ lines: ocr.mapLines(CHAT_TEXT, { screen: o.screen }) });
  try {
    const r = await ui.screenText({ app: 'Telegram' });
    assert.strictEqual(tries, 2, 'oynani ochib qayta urinmadi');
    assert.strictEqual(r.source, 'ekran (OCR)', 'oyna yo‘q bo‘lsa ham to‘xtab qolmasligi kerak');
  } finally { quiet.windowBox = realBox; ocr.readScreen = realRead; }
});

// ---------- 5. find_on_screen({app}) ----------

t('find_on_screen app bilan oyna ichidan qidiradi, koordinata oynadan', async () => {
  const realBox = quiet.windowBox, realRead = ocr.readScreen;
  quiet.windowBox = async () => ({ id: 5, x: 200, y: 100, w: 600, h: 400 });
  ocr.readScreen = async (o) => ({ lines: ocr.mapLines(CHAT_TEXT, { screen: o.screen, box: o.box }) });
  try {
    const r = await ui.findOnScreen({ query: 'Firdavs', app: 'Telegram' });
    assert.strictEqual(r.found, 1);
    assert.strictEqual(r.where, 'Telegram');
    const m = r.matches[0];
    assert.ok(m.x >= 200 && m.x <= 800 && m.y >= 100 && m.y <= 500, `koordinata oynadan tashqarida: ${m.x},${m.y}`);
  } finally { quiet.windowBox = realBox; ocr.readScreen = realRead; }
});

t('find_on_screen app‘siz bo‘lsa koordinata ishonchsizligini aytadi', async () => {
  const realRead = ocr.readScreen;
  ocr.readScreen = async (o) => ({ lines: ocr.mapLines(SELF_TEXT, { screen: o.screen }) });
  try {
    const r = await ui.findOnScreen({ query: 'Tinglayapman' });
    assert.strictEqual(r.self, true, 'o‘z oynasidan koordinata berdi va indamadi');
    assert.ok(/app parametrini ber/.test(r.note));
  } finally { ocr.readScreen = realRead; }
});

// ---------- 6. mayda savol bermaslik ----------

t('“Shunday qilaymi?” turidagi javob SAVOL deb tanaladi', () => {
  const asks = [
    'Shunday qilaymi?',
    'Balki ilovani yopib, qayta ishga tushirish kerakdir? Qayta ishga tushiraymi?',
    'Qidiruv maydoni ochildi. Nimani qidiramiz?',
    'Agar oldinga chiqarishga ruxsat bersangiz bir urinib ko‘raman.',
    'Ilovani qayta ishga tushirib ko‘rishni taklif qilaman.',
    'Unga yangi xabar yuborishga yordam bera olaman. Xohlaysizmi?',
  ];
  for (const a of asks) assert.strictEqual(understand.asksPermission(a), true, `savol tanilmadi: ${a}`);
});

t('haqiqiy aniqlashtirish va oddiy hisobot savol deb olinmaydi', () => {
  const ok = [
    'Telegramda uchta yangi xabar bor: Firdavs — “ertaga uchrashamizmi”, Sanjar — “fayl keldi”.',
    'Ikki xil Sanjar bor — qaysi odam?',
    'Uchta mos fayl topildi — qaysi faylni ochay?',
    'Ovozni 50 ga qo‘ydim.',
    'Bajardim: xabar yuborildi.',
  ];
  for (const a of ok) assert.strictEqual(understand.asksPermission(a), false, `yolg‘on ushlandi: ${a}`);
});

t('savol bilan tugagan javob BITTA qo‘shimcha davrani boshlaydi', async () => {
  const replies = ['Shunday qilaymi?', 'Telegramdagi oxirgi uchta xabarni o‘qidim: …'];
  let calls = 0;
  const seen = [];
  const r = await persist.runUntilDone({
    messages: [{ role: 'user', content: 'Telegramdan oxirgi xabarlarni o‘qib ber' }],
    goal: 'Telegramdan oxirgi xabarlarni o‘qib ber',
    asks: (t2) => understand.asksPermission(t2),
    run: async (msgs) => { seen.push(msgs); return { reply: replies[calls++], toolsUsed: [] }; },
  });
  assert.strictEqual(calls, 2, 'savol javob deb qabul qilindi');
  assert.strictEqual(r.asked, 1);
  assert.ok(/SO‘RAMA/.test(seen[1][seen[1].length - 1].content), 'ikkinchi davrada taqiq yo‘q');
  assert.ok(/read_text_on_screen/.test(seen[1][seen[1].length - 1].content), 'to‘g‘ri yo‘l aytilmadi');
  assert.ok(/o‘qidim/.test(r.reply), 'oxirgi javob olinmadi');
});

t('savol takrorlansa cheksiz aylanmaydi', async () => {
  let calls = 0;
  const r = await persist.runUntilDone({
    messages: [{ role: 'user', content: 'qil' }],
    asks: () => true,
    run: async () => { calls++; return { reply: 'Shunday qilaymi?', toolsUsed: [] }; },
  });
  assert.strictEqual(calls, 2, 'bir martadan ko‘p qayta urinyapti');
  assert.strictEqual(r.asked, 1);
});

// ---------- 7. yolg'on ruxsat ayblovi ----------

t('ruxsatni ayblagan javob tanaladi', () => {
  const blame = [
    'Ruxsat muammosi tufayli ishlamayapti.',
    'Ekranga ruxsat berish menyusida "AI Suhbat" dasturi qo‘shilganiga aminmisiz?',
    'Ekranni o‘qish ruxsati yo‘q shekilli.',
    'Ruxsat yangilanganda eski ruxsatlar eskirib qolishi mumkin.',
  ];
  for (const b of blame) assert.strictEqual(understand.blamesPermission(b), true, `ayblov tanilmadi: ${b}`);
  assert.strictEqual(understand.blamesPermission('Telegramni ochdim va xabarlarni o‘qidim.'), false);
});

t('ruxsat joyida bo‘lsa yolg‘on ayblov javobdan olinadi', () => {
  const r = understand.fixBlame(
    'Xabarlarni o‘qiy olmayapman. Ruxsat muammosi tufayli ishlamayapti. Boshqa yo‘l qidiraman.',
    { ok: true });
  assert.ok(!/Ruxsat muammosi/.test(r), 'yolg‘on ayblov qoldi');
  assert.ok(/Ruxsatlar joyida/.test(r), 'haqiqat yozilmadi');
  assert.ok(/Boshqa yo‘l qidiraman/.test(r), 'qolgan matn yo‘qoldi');
});

t('ruxsat ROSTDAN yetishmasa javob o‘zgarmaydi', () => {
  const txt = 'Ekranni o‘qish ruxsati yo‘q — sozlamalarni ochdim.';
  assert.strictEqual(understand.fixBlame(txt, { ok: false }), txt);
  assert.strictEqual(understand.fixBlame(txt, {}), txt);
});

run().then(() => {
  console.log(`\n${pass} ok, ${fail} fail`);
  process.exit(fail ? 1 : 0);
});
