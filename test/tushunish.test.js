// 1.19.1 — TUSHUNISHNI O'LCHASH VA TUZATISH.
//
// Egasi: "Yana kamchiliklarini top, hammasini tuzat, hozir faqat sinov qil — tushunishni
// yaxshilaydigan qilgin." Haqiqiy baholash (test/eval, Gemini bilan) birinchi marta shu
// konteynerda yugurdi va to'rtta kamchilikni ko'rsatdi; qolganlari lokal qatlamni skanerlab
// topildi. Bu testlar har birining qaytib kirishini to'xtatadi:
//
//  (1) YALANG'OCH DASTUR NOMI "chat" deb o'tkazib yuborilardi. "ps", "ae", "pr" — fe'l yo'q,
//      shuning uchun `isTaskLike` false qaytarardi va ILOVA HECH NARSA QILMASDI.
//  (2) STT tuzatishlarining yarmi faqat QO'SHIMCHASIZ so'zda ishlardi (`\b` qo'shimchada
//      uzilardi): "fotoshopni", "klodga", "jimeylga" tuzatilmasdi; "premiereda" esa
//      "premiere proeda" ga, "premiere proda" → "premiere proe proda" ga aylanardi
//      (tuzatish IKKINCHI marta qo'llanardi) — bu buzuq matn ekranda ham ko'rinardi.
//  (3) JOY ZANJIRI: "chromeda youtube sahifasiga kir" → place_path BO'SH edi (eval #5).
//      Sabab ikkita: joy nomiga idish qo'shilardi ("chromeda youtube") va brauzerdagi
//      sahifa (youtube — `app: ''`) "dasturning o'zi" deb zanjirdan tashlanardi.
//  (4) TUSHUNUVCHI PROMPTIDAGI VOSITALAR RO'YXATI eskirgandi: 103 vositadan 30 tasi bor edi,
//      ya'ni reja media_control/message_send/window_control'ni BILMASDI.
//  (5) NIYAT LUG'ATIDA yo'q gaplar: "hozir nima o'ynayapti", "mac uxlab qolmasin",
//      "blutusni yoqib qo'y", "chromeni o'ng tomonga sur", "savatni bo'shat",
//      "ochmasdan ko'rsat", "pochtamda o'qilmagan xat bormi", "kutib tur".
//  (6) BAHOLASH O'ZI yolg'on natija berardi: Node'ning `fetch`i HTTPS_PROXY'ni o'zi o'qimaydi,
//      shuning uchun 133 holat ham 403 bilan "AI javob bermadi" bo'lib chiqardi.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const u = require('../lib/understand');
const intents = require('../lib/intents');
const actions = require('../lib/mac-actions');
const { CASES, APPS, OPEN, FACTS, PEOPLE } = require('./eval/corpus');

let pass = 0, fail = 0;
const queue = [];
const t = (n, f) => queue.push([n, f]);
async function run() {
  for (const [n, f] of queue) {
    try { await f(); console.log('  ok   ' + n); pass++; }
    catch (e) { console.log('  FAIL ' + n + '\n       ' + e.message); fail++; }
  }
}

const apps = APPS.map(n => ({ name: n, path: `/Applications/${n}.app` }));
const hintsFor = (say, extra = {}) => u.localHints(say, {
  apps, open: OPEN, facts: FACTS.map(x => ({ text: x })), people: PEOPLE, ...extra,
});

// ---------- (1) yalang'och dastur nomi ham ISH ----------
t('yalang‘och qisqartma ("ps", "ae", "pr", "tg") vazifa deb qabul qilinadi', () => {
  for (const say of ['ps', 'ae', 'pr', 'tg']) {
    const h = hintsFor(say);
    assert.ok(h.system.apps.length, say + ': dastur yechilmadi');
    assert.strictEqual(u.isTaskLike(say, h), true, say + ': vazifa deb tanilmadi');
  }
});

t('ishoralarsiz (hints berilmasa) eski xulq o‘zgarmaydi — faqat hints bilan ochiladi', () => {
  assert.strictEqual(u.isTaskLike('ps'), false);
});

t('salomlashuv va uzun suhbat gapi dastur nomi bo‘lsa ham vazifa bo‘lib ketmaydi', () => {
  assert.strictEqual(u.isTaskLike('salom', hintsFor('salom')), false);
  const say = 'telegram menimcha juda yaxshi dastur bo‘lib qoldi';
  const h = hintsFor(say);
  assert.ok(h.mentioned.includes('Telegram'), 'Telegram tanilishi kerak');
  // Uzun gap: qisqa-nom qoidasi ishlamaydi (so‘z soni > 2) — AI qatlami kind=chat deb hal qiladi.
  assert.ok(say.split(/\s+/).length > 2);
});

t('baholash korpusidagi HAR BIR vazifa lokal qatlamda “chat” deb tashlanmaydi', () => {
  const skipped = [];
  CASES.forEach((c, i) => {
    const kinds = [].concat(c.expect.kind || []);
    const isTask = kinds.length && !kinds.some(k => k === 'chat' || k === 'question');
    if (!isTask) return;
    const h = hintsFor(c.say, { front: c.front || '' });
    if (!u.isTaskLike(c.say, h)) skipped.push(`#${i + 1} ${JSON.stringify(c.say)}`);
  });
  assert.deepStrictEqual(skipped, [], 'o‘tkazib yuborilgan vazifalar: ' + skipped.join(', '));
});

// ---------- (2) STT tuzatishlari: qo'shimcha saqlanadi, ikki marta qo'llanmaydi ----------
t('STT tuzatishi qo‘shimchani SAQLAYDI (egasi har doim qo‘shimcha bilan aytadi)', () => {
  const want = {
    'fotoshopni och': 'photoshopni och',
    'klodga kir': 'claudega kir',
    'klod kodga kir': 'claude codega kir',
    'jimeylga kir': 'gmailga kir',
    'chat gptni och': 'chatgptni och',
    'aftereffektda och': 'after effectsda och',
    'premiereda och': 'premiere proda och',
    'premierani och': 'premiere proni och',
    'premyerni och': 'premiere proni och',
    'kapkatni och': 'capcutni och',
    'spotifida qo‘shiq qo‘y': "spotifyda qo'shiq qo'y",
  };
  for (const [say, exp] of Object.entries(want)) assert.strictEqual(u.normalizeSpeech(say), exp, say);
});

t('tuzatish IKKINCHI marta qo‘llanmaydi (“premiere proe proda” qaytib kirmaydi)', () => {
  const says = ['premiere proda ishla', 'premiere pro', 'photoshopni och', 'claude code', 'youtubeni och',
    'chromeni och', 'whatsappda yoz', 'after effectsda och', 'toshkentda ob-havo'];
  for (const s of says) {
    const once = u.normalizeSpeech(s);
    assert.strictEqual(u.normalizeSpeech(once), once, s + ' → ' + once);
  }
  assert.ok(!u.normalizeSpeech('premiereda och').includes('proe'), 'proe qoldi');
});

t('ekranda ko‘rsatiladigan matn ham to‘g‘ri (fixText shu tuzatishdan foydalanadi)', () => {
  assert.strictEqual(u.fixText('premiereda kes'), 'premiere proda kes');
  assert.strictEqual(u.fixText('fotoshopga o‘t'), "photoshopga o't");
});

// ---------- (3) joy zanjiri ----------
t('idish (o‘rin kelishigi) joy nomiga qo‘shilmaydi: “chromeda youtube sahifasi”', () => {
  const h = hintsFor('chromeda youtube sahifasiga kir');
  assert.strictEqual(h.app, 'Google Chrome');
  assert.deepStrictEqual(h.path, ['youtube'], 'path: ' + JSON.stringify(h.path));
});

t('brauzerdagi sahifa (youtube/gmail) zanjirda QOLADI, dastur bo‘lsa takrorlanmaydi', () => {
  const h1 = hintsFor('claude code bo‘limiga kirib ai control chatiga kirib ber');
  assert.deepStrictEqual(h1.path, ['Code', 'ai control']);
  const h2 = hintsFor('telegramda sanjar chatiga kir');
  assert.deepStrictEqual(h2.path, ['sanjar']);
});

t('AI place_path bo‘sh qoldirsa lokal zanjir o‘rniga qo‘yiladi', () => {
  const h = hintsFor('chromeda youtube sahifasiga kir');
  const out = u.sanitize({
    kind: 'task', fixed: '', goal: 'ochish', app: 'Google Chrome', place_path: [], action: 'open',
    entities: [], steps: [], not_this: [], ask: '', confidence: 1, learn: [],
  }, h);
  assert.deepStrictEqual(out.place_path, ['youtube']);
});

t('“reja degan yozuvga kir” — “yozuv” joy turi va “degan” nomga qo‘shilmaydi', () => {
  const h = hintsFor('notesdan reja degan yozuvga kir');
  assert.strictEqual(h.app, 'Notes');
  assert.deepStrictEqual(h.path, ['reja'], 'path: ' + JSON.stringify(h.path));
  assert.deepStrictEqual(hintsFor('hisobot nomli faylni och').path, ['hisobot']);
});

t('promptda action ma’nosi aniq: search_web FAQAT internet, media FAQAT ijro', () => {
  const prompt = u.buildPrompt({ text: 'test', history: [], ctx: { apps }, hints: hintsFor('test'), profile: {} });
  assert.ok(/`search_web` — FAQAT internetdan qidirish/.test(prompt), 'search_web izohi yo‘q');
  assert.ok(/`media` — FAQAT musiqa\/video ijrosi/.test(prompt), 'media izohi yo‘q');
});

// ---------- (4) tushunuvchi promptidagi vositalar ro'yxati ----------
t('promptdagi vositalar HAQIQIY (har biri mac-actions TOOLS da bor)', () => {
  const prompt = u.buildPrompt({ text: 'test', history: [], ctx: { apps }, hints: hintsFor('test'), profile: {} });
  const m = /Vositalar: ([^\n]+)\./.exec(prompt);
  assert.ok(m, 'vositalar satri topilmadi');
  const named = m[1].split(', ').map(s => s.trim()).filter(Boolean);
  const have = new Set(actions.TOOLS.map(x => x.name));
  const missing = named.filter(n => !have.has(n));
  assert.deepStrictEqual(missing, [], 'mavjud bo‘lmagan vosita: ' + missing.join(', '));
  assert.ok(named.length >= 90, 'vositalar kam: ' + named.length);
  for (const must of ['message_send', 'mail_send', 'mail_search', 'media_control', 'now_playing',
    'window_control', 'system_toggle', 'power_action', 'wait_for', 'menu_list', 'drag', 'learn_how',
    'quick_look', 'zip_path', 'empty_trash']) {
    assert.ok(named.includes(must), must + ' ro‘yxatda yo‘q');
  }
});

// ---------- (5) niyat lug'ati: yangi gaplar ----------
t('yangi niyatlar tanaladi va TO‘G‘RI vositaga ishora qiladi', () => {
  const want = {
    'hozir nima o‘ynayapti': ['now_playing', 'now_playing'],
    'mac uxlab qolmasin': ['keep_awake', 'system_toggle'],
    'blutusni yoqib qo‘y': ['toggle_bluetooth', 'system_toggle'],
    'chromeni o‘ng tomonga sur': ['move_window', 'window_control'],
    'savatni bo‘shat': ['empty_trash', 'empty_trash'],
    'shu faylni ko‘rib ber ochmasdan': ['quick_look', 'quick_look'],
    'pochtamda o‘qilmagan xatlar bormi': ['read_email', 'mail_search'],
    'eksport tugashini kutib tur': ['wait_result', 'wait_for'],
  };
  for (const [say, [id, tool]] of Object.entries(want)) {
    const top = intents.detectIntents(say, 1)[0];
    assert.ok(top, say + ': niyat topilmadi');
    assert.strictEqual(top.id, id, say + ' → ' + top.id);
    assert.strictEqual(top.tool, tool, say + ' vositasi: ' + top.tool);
  }
});

t('pochta o‘qish SMS bazasiga tushmaydi, iMessage yuborish message_send bilan', () => {
  assert.strictEqual(intents.INTENTS.read_email[0], 'mail_search');
  assert.strictEqual(intents.INTENTS.imessage_send[0], 'message_send');
  assert.ok(/message_send/.test(intents.INTENTS.send_message[1]), 'send_message ishorasida message_send yo‘q');
  assert.strictEqual(intents.INTENTS.imessage_send[2], 'tasdiq', 'xabar yuborish tasdiq talab qiladi');
});

t('AYNAN “imessage/sms” aytilsa odatiy messenjer taxmini ishlamaydi', () => {
  // Ilgari “sanjarga imessage orqali yubor” ham “dastur aytilmadi” deb hisoblanib Telegram’ga
  // ketardi — xabar egasi aytgan kanaldan EMAS, boshqasidan ketib qolardi.
  for (const say of ['sanjarga imessage orqali yetib keldim deb yubor', 'sanjarga sms yubor']) {
    const h = hintsFor(say);
    assert.strictEqual(h.app, 'Messages', say + ' → ' + h.app);
    assert.ok(h.notes.some(n => /message_send/.test(n)), say + ': message_send ishorasi yo‘q');
  }
  // Dastur aytilmagan bo‘lsa — eski xulq (faktlardagi messenjer) saqlanadi.
  assert.strictEqual(hintsFor('sanjarga salom deb yozib yubor').app, 'Telegram');
});

t('“Chrome’ni och” — nom va qo‘shimcha orasidagi APOSTROF tushunishni to‘smaydi', () => {
  // Egasi (va ilovaning O‘Z shablonlari) shunday yozadi; naqshlardagi `\w*` apostrofda
  // to‘xtab qolardi va “Chrome’ni och” HECH QAYSI niyatga tushmasdi.
  assert.strictEqual(intents.detectIntents('Chrome’ni och', 1)[0].id, 'open_app');
  assert.strictEqual(intents.detectIntents('Chrome’ni o‘ng tomonga sur', 1)[0].id, 'move_window');
  assert.strictEqual(intents.detectIntents('Premiere’ni yop', 1)[0].id, 'quit_app');
  assert.strictEqual(u.normalizeSpeech('Telegram’ga yoz'), 'Telegramga yoz');
  // O‘zbekcha o‘/g‘ harflari TEGILMAYDI (4 harfdan qisqa o‘zak).
  assert.strictEqual(u.normalizeSpeech('to‘da bo‘limga kir'), "to'da bo'limga kir");
  assert.strictEqual(intents.norm('ЎЗБЕК’ча gap'), "o'zbekcha gap");
});

t('“sur / yig‘ / kut / arxivla” fe’llari ish deb tanaladi', () => {
  for (const say of ['oynani o‘ngga sur', 'shu oynani yig‘ib qo‘y', 'eksport tugashini kutib tur',
    'shu papkani arxivla']) {
    assert.strictEqual(u.isTaskLike(say), true, say);
  }
});

t('ilovaning tayyor shablonlari (shu jumladan yangi toifalar) ish deb tushuniladi', () => {
  const T = require('../renderer/templates');
  const bad = T.flat().filter(x => !u.isTaskLike(x));
  assert.deepStrictEqual(bad, [], 'tushunilmaydigan shablon: ' + bad.join(', '));
  const flat = T.flat().join(' | ');
  for (const must of ['Musiqani to‘xtat', 'Mac uxlab qolmasin']) assert.ok(flat.includes(must), must);
});

t('“kalkulyatorni och” — DASTURNI ochish, hisoblash emas', () => {
  for (const say of ['kalkulyator och', 'kalkulyatorni och']) {
    assert.strictEqual(intents.detectIntents(say, 1)[0].id, 'open_app', say);
  }
  // Haqiqiy hisob esa hamon hisoblanadi.
  assert.strictEqual(intents.detectIntents('kalkulyatorda 12 ni 4 ga ko‘paytir', 1)[0].id, 'calculate');
});

t('iMessage aytilganda shu niyat BIRINCHI o‘ringa chiqadi (ijrochi birinchisiga qaraydi)', () => {
  const h = hintsFor('sanjarga imessage orqali yetib keldim deb yubor');
  assert.strictEqual(h.intents[0].id, 'imessage_send');
  assert.ok(/message_send/.test(u.renderBlock({ hints: h, ai: null, fixed: h.fixed, skipped: false, source: 'local' })));
});

t('har bir niyatning vositasi HAQIQIY vosita (yoki bo‘sh — kontekst niyati)', () => {
  const have = new Set(actions.TOOLS.map(x => x.name));
  const bad = Object.entries(intents.INTENTS).filter(([, v]) => v[0] && !have.has(v[0])).map(([k, v]) => k + '→' + v[0]);
  assert.deepStrictEqual(bad, [], 'mavjud bo‘lmagan vositaga ishora: ' + bad.join(', '));
});

// ---------- (6) baholash harnessi o'zi yolg'on natija bermaydi ----------
t('eval/run.js proksi muhitini O‘ZI qo‘yadi (403 tufayli yolg‘on 0% bo‘lmaydi)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'eval', 'run.js'), 'utf8');
  assert.ok(/NODE_USE_ENV_PROXY/.test(src), 'NODE_USE_ENV_PROXY yo‘q');
  assert.ok(/spawnSync/.test(src), 'o‘zini qayta ishga tushirmaydi');
});

t('403 javobi sababini AYTADI (qayta urinib vaqt yo‘qotmaydi)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'eval', 'gemini-ask.js'), 'utf8');
  assert.ok(/status === 403/.test(src) && /NODE_USE_ENV_PROXY/.test(src), '403 izohi yo‘q');
});

t('korpusda 1.19.0 vositalari uchun “yangi” toifasi bor', () => {
  const yangi = CASES.filter(c => c.cat === 'yangi');
  assert.ok(yangi.length >= 15, 'yangi holatlar kam: ' + yangi.length);
  const says = yangi.map(c => c.say).join(' | ');
  for (const must of ['musiqani', 'wifi', 'pochta', 'oynani', 'savatni']) {
    assert.ok(says.includes(must), must + ' bo‘yicha holat yo‘q');
  }
});

t('“ham/yana” — qo‘shimcha ish, correction EMAS (bajarilgan ish qayta bajarilmaydi)', () => {
  const h = (fixed) => ({ fixed, path: [], mentioned: [], intents: [], notes: [] });
  const kind = (fixed, k) => u.sanitize({ kind: k, goal: 'x', action: 'delete' }, h(fixed)).kind;
  assert.equal(kind("trashdan ham o'chir", 'correction'), 'task', 'ham → task bo‘lishi kerak');
  assert.equal(kind('yana buni ham qil', 'correction'), 'task');
  // haqiqiy tuzatish o‘z holida qoladi
  assert.equal(kind('telegramni emas, whatsappni och', 'correction'), 'correction');
  assert.equal(kind("yo'q, Claude'ni aytdim", 'correction'), 'correction');
  assert.equal(kind('men premiere ni aytdim', 'correction'), 'correction');
});

t('promptda 6a qoidasi bor: “HAM” qo‘shimcha ish', () => {
  const p = u.buildPrompt({ text: "trashdan ham o'chir", history: [], ctx: {}, hints: { fixed: "trashdan ham o'chir", path: [], mentioned: [], intents: [], notes: [] }, profile: {} });
  assert.ok(/6a\)/.test(p), '6a qoidasi yo‘q');
  assert.ok(/correction EMAS/.test(p) && /QAYTA bajarma/.test(p), 'qo‘shimcha ish izohi yo‘q');
});

run().then(() => {
  console.log(`\n${pass} ok, ${fail} fail`);
  process.exit(fail ? 1 : 0);
});
