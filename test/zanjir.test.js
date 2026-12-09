// 1.20.0 — KETMA-KET VAZIFA (lib/chain.js) va BOSHQA AI CHATIGA TOPSHIRIQ (lib/delegate.js).
//
// Egasi: "Ketma-ket vazifa buyurish imkoniyatini ham qo'sh... Claude'ga Google orqali kirib,
// AI control bo'limiga kirib, uni qaytadan tizimlagin; yoki boshqa chatga kirib dizaynni
// to'g'rila — buni men aytmayman, o'zing aytgin."
//
// Bu testlar ikki narsani qo'riqlaydi:
//  (1) BO'LISH TO'G'RI JOYDAN: "keyin/so'ng/oxirida" qadam ajratadi, lekin xabar tanasi
//      ("«...keyin aytaman» deb yoz") va shart ("tugagandan keyin") BO'LINMAYDI — aks holda
//      ilova yarim gapni alohida vazifa deb bajaradi.
//  (2) HALOLLIK: topshiriq yuborilmasa "yubordim" deyilmaydi, javob bo'sh bo'lsa
//      "AI shuni dedi" deb berilmaydi, hisobga kirilmagan bo'lsa PAROL yozilmaydi —
//      egasiga bir marta bosish aytiladi.

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const chain = require('../lib/chain');
const del = require('../lib/delegate');
const u = require('../lib/understand');
const actions = require('../lib/mac-actions');

let pass = 0, fail = 0;
const queue = [];
const t = (n, f) => queue.push([n, f]);
async function run() {
  for (const [n, f] of queue) {
    try { await f(); pass++; console.log('  ok  ', n); }
    catch (e) { fail++; console.log('  FAIL', n); console.log('       ' + e.message); }
  }
}

const opt = { isTaskLike: (x) => u.isTaskLike(x) };
const split = (s) => chain.split(s, opt);

// ---------- (1) bo'lish ----------

t('egasining aynan gapi uch qadamga bo‘linadi', () => {
  const s = split("claudega google orqali kir, keyin ai control bo'limiga kir, keyin uni qaytadan tizimla");
  assert.equal(s.length, 3, JSON.stringify(s));
  assert.ok(/claude/i.test(s[0]) && /ai control/i.test(s[1]) && /tizimla/i.test(s[2]), JSON.stringify(s));
});

t('“so‘ng”, “oxirida” ham ajratadi', () => {
  assert.deepEqual(split("premiereni och so'ng videoni kes oxirida eksport qil"),
    ['premiereni och', 'videoni kes', 'eksport qil']);
});

t('bitta ish bitta qoladi (yolg‘on bo‘lish yo‘q)', () => {
  assert.deepEqual(split('chromeni och'), ['chromeni och']);
  assert.deepEqual(split('skrinshot ol'), ['skrinshot ol']);
});

t('XABAR TANASI bo‘linmaydi — qo‘shtirnoq ichidagi “keyin”', () => {
  const s = split('telegramga «ertaga kelaman, keyin aytaman» deb yoz');
  assert.equal(s.length, 1, JSON.stringify(s));
});

t('XABAR TANASI bo‘linmaydi — qo‘shtirnoqsiz “… deb yoz”', () => {
  const s = split('sanjarga ertaga kelaman keyin aytaman deb yoz');
  assert.equal(s.length, 1, JSON.stringify(s));
});

t('SHART bo‘linmaydi: “tugagandan keyin”, “bo‘lgach”', () => {
  assert.equal(split('eksport tugagandan keyin faylni yubor').length, 1);
  assert.equal(split("yuklanib bo'lgach menga ayt").length, 1);
  assert.equal(split('fayl ochilguncha kutib tur').length, 1);
});

t('ish bo‘lmagan dum alohida vazifa bo‘lmaydi', () => {
  const s = split('skrinshot ol keyin rahmat');
  assert.equal(s.length, 1, JSON.stringify(s));
});

t('qadamlar soni cheklangan (cheksiz navbat yo‘q)', () => {
  const long = Array.from({ length: 12 }, (_, i) => `${i + 1}-faylni och`).join(' keyin ');
  assert.ok(split(long).length <= 6);
});

t('bo‘sh gap — bo‘sh ro‘yxat', () => {
  assert.deepEqual(chain.split('   '), []);
});

t('stepNote ijrochiga qaysi qadam ekanini VA takrorlamaslikni aytadi', () => {
  const n = chain.stepNote({ i: 2, total: 3, full: 'a keyin b keyin c', prev: ['a'] });
  assert.ok(/2\/3/.test(n), n);
  assert.ok(/takrorlama/i.test(n), n);
  assert.ok(/Bajarilgan qadamlar/.test(n), n);
});

// ---------- (2) AI chatiga topshiriq ----------

t('xizmat nomi QO‘SHIMCHA bilan ham tanaladi', () => {
  assert.equal(del.pickService('klodga kir').id, 'claude');
  assert.equal(del.pickService("klodning chatiga yoz").id, 'claude');
  assert.equal(del.pickService('chat gpt ga yoz').id, 'chatgpt');
  assert.equal(del.pickService('jeminiga ber').id, 'gemini');
  assert.equal(del.pickService('telegramni och'), null, 'telegram AI chati emas');
});

t('sahifada yuguradigan JS kodlari sintaktik to‘g‘ri', () => {
  const s = del.SERVICES.claude;
  const codes = [
    del.__js.probeJs(s), del.__js.setTextJs(s, 'salom'), del.__js.sendJs(s),
    del.__js.clickItemJs(s, 'AI control'), del.__js.lastReplyJs(s),
  ];
  for (const c of codes) new Function(c);           // kompilyatsiya qilinmasa — throw
  assert.ok(codes.every(c => /JSON.stringify/.test(c)), 'natija JSON bo‘lishi kerak');
});

t('matn JS ichiga JSON bo‘lib tushadi (qo‘shtirnoq kodni buzmaydi)', () => {
  const code = del.__js.setTextJs(del.SERVICES.claude, 'u "shunday" dedi\n\\yo‘l');
  new Function(code);
  assert.ok(code.includes(JSON.stringify('u "shunday" dedi\n\\yo‘l')));
});

// Soxta brauzer: `js(code)` ga qaysi skript kelganini naqshdan topadi va tayyor
// JSON qaytaradi. Shu bilan butun oqim (och → bo‘lim → yoz → yubor → o‘qi) tekshiriladi.
function fakeBrowser(state = {}) {
  const log = [];
  const b = {
    log,
    async tabs() { log.push('tabs'); return { tabs: state.tabs || [] }; },
    async focusTab(a) { log.push('focusTab:' + a.match); return { ok: true }; },
    async openUrl(a) { log.push('openUrl:' + a.url); return { ok: true }; },
    async js(code) {
      if (/location.href/.test(code)) { log.push('probe'); return JSON.stringify(state.probe || { url: 'https://claude.ai/recents', title: 'Claude', editor: 'div[contenteditable="true"]', text: 'Claude' }); }
      if (/insertText/.test(code)) { log.push('setText'); return JSON.stringify(state.setText || { ok: true, length: 50 }); }
      if (/KeyboardEvent/.test(code)) { log.push('send'); return JSON.stringify(state.send || { ok: true, by: 'button' }); }
      if (/best.click/.test(code)) { log.push('clickItem'); return JSON.stringify(state.item || { ok: true, text: 'ai control' }); }
      if (/javob bloki/.test(code)) { log.push('reply'); return JSON.stringify(state.reply || { ok: true, text: 'Tayyor.' }); }
      throw new Error('kutilmagan skript');
    },
  };
  return b;
}

t('to‘liq oqim: bo‘limni ochadi, topshiriqni O‘ZI yozadi, yuboradi, javobni o‘qiydi', async () => {
  const b = fakeBrowser();
  const r = await del.run({
    service: 'claude', chat: 'AI control', goal: 'dizaynni to‘g‘rila',
    browser: b, ask: async () => 'AI control loyihasida dizayn xatolarini top va tuzat. Natijani ro‘yxat bilan ayt.',
    timeoutMs: 1000,
  });
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.composed, true, 'topshiriqni ilova yozishi kerak');
  assert.ok(/dizayn xatolarini/.test(r.prompt), r.prompt);
  assert.equal(r.reply, 'Tayyor.');
  assert.ok(b.log.includes('clickItem') && b.log.includes('setText') && b.log.includes('send'));
});

t('hisobga kirilmagan bo‘lsa: PAROL yozilmaydi, bir marta bosish aytiladi', async () => {
  const b = fakeBrowser({ probe: { url: 'https://claude.ai/login', title: 'Claude', editor: null, text: 'Continue with Google' } });
  const r = await del.run({ service: 'claude', goal: 'ish', browser: b, timeoutMs: 500 });
  assert.equal(r.ok, false);
  assert.equal(r.needLogin, true);
  assert.ok(/Continue with Google/.test(r.note), r.note);
  assert.ok(!/parol/i.test(r.note) || /parolni men yozmayman/i.test(r.note), r.note);
  assert.ok(!b.log.includes('setText'), 'kirilmagan sahifaga yozmasligi kerak');
});

t('bo‘lim topilmasa ish YUBORILMAYDI (noto‘g‘ri chatga tushmaydi)', async () => {
  const b = fakeBrowser({ item: { ok: false, note: 'yo‘q', seen: ['boshqa chat'] } });
  const r = await del.run({ service: 'claude', chat: 'AI control', goal: 'ish', browser: b, timeoutMs: 500 });
  assert.equal(r.ok, false);
  assert.equal(r.step, 'chat');
  assert.ok(!b.log.includes('send'), 'yuborilmasligi kerak');
});

t('yuborilmasa “yubordim” deyilmaydi — matn maydonda turganini aytadi', async () => {
  const b = fakeBrowser({ send: { ok: false, note: 'tugma yo‘q' } });
  const r = await del.run({ service: 'claude', goal: 'ish', browser: b, text: 'tayyor matn', timeoutMs: 500 });
  assert.equal(r.ok, false);
  assert.equal(r.typed, true);
  assert.ok(/maydonda turibdi/.test(r.note), r.note);
});

t('javob bo‘sh bo‘lsa “AI shuni dedi” deb berilmaydi', async () => {
  const b = fakeBrowser({ reply: { ok: false, text: '', note: 'javob bloki topilmadi' } });
  const r = await del.run({ service: 'claude', goal: 'ish', browser: b, text: 'matn', timeoutMs: 1200, });
  assert.equal(r.sent, true);
  assert.equal(r.replied, false);
  assert.ok(/javobni o‘qiy olmadim/.test(r.note), r.note);
  assert.ok(!r.reply);
});

t('model topshiriqni yozmasa — maqsadning o‘zi yuboriladi, to‘qilmaydi', async () => {
  const c = await del.compose({ goal: 'dizaynni to‘g‘rila', service: 'claude', ask: async () => { throw new Error('429'); } });
  assert.equal(c.ok, true);
  assert.equal(c.text, 'dizaynni to‘g‘rila');
  assert.equal(c.composed, false);
});

t('topshiriq yozish promptida “TO‘QIMA” qoidasi bor', () => {
  const p = del.briefPrompt({ goal: 'x', service: 'claude', chat: 'AI control' });
  assert.ok(/TO‘QIMA/.test(p), p);
  assert.ok(/AI control/.test(p));
});

t('waitReply=false bo‘lsa javob kutilmaydi va shu ochiq aytiladi', async () => {
  const b = fakeBrowser();
  const r = await del.run({ service: 'claude', goal: 'ish', text: 'matn', browser: b, waitReply: false });
  assert.ok(r.ok && !r.replied);
  assert.ok(/kutmadim/.test(r.note), r.note);
  assert.ok(!b.log.includes('reply'));
});

// ---------- ulanish ----------

t('yangi vositalar TOOLS da bor va ijrosi ulangan', () => {
  const names = actions.TOOLS.map(x => x.name);
  for (const n of ['ai_chat_task', 'ai_chat_read']) assert.ok(names.includes(n), n + ' vositasi yo‘q');
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-actions.js'), 'utf8');
  for (const n of ['ai_chat_task', 'ai_chat_read']) {
    assert.ok(new RegExp(n + '\\s*:').test(src), n + ' impl yo‘q');
  }
});

t('main.js ketma-ket vazifani navbatga qadam-qadam qo‘yadi', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(/require\('\.\/lib\/chain'\)/.test(src), 'chain ulanmagan');
  assert.ok(/navbatAddChain/.test(src), 'navbatAddChain yo‘q');
  assert.ok(/stepNote/.test(src), 'qadam izohi ijrochiga berilmaydi');
  assert.ok(/require\('\.\/lib\/delegate'\)/.test(src), 'delegate ulanmagan');
});

t('promptda KETMA-KET VAZIFA va BOSHQA AI CHATI qoidalari bor', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(/KETMA-KET/.test(src), 'ketma-ket qoidasi yo‘q');
  assert.ok(/ai_chat_task/.test(src), 'promptda ai_chat_task yo‘q');
});

t('niyat lug‘atida “boshqa AI chatiga topshir” bor', () => {
  const intents = require('../lib/intents');
  for (const say of ["klodga kirib ai control bo'limiga yoz", 'chatgptga shu ishni topshir']) {
    const got = intents.detectIntents(say).map(x => x.id);
    assert.ok(got.includes('ai_chat'), say + ' → ' + JSON.stringify(got));
  }
  assert.equal(intents.INTENTS.ai_chat[0], 'ai_chat_task');
});

// ---------- EGASINING VIDEOSIDAN (1.20.0): eshitish va Instagram ----------

t('veb-xizmat DASTUR deb qidirilmaydi: Instagram izohi beriladi', () => {
  const h = u.localHints('instagramdan chiqib ket', { apps: [{ name: 'Google Chrome', path: '/Applications/Google Chrome.app' }] });
  const notes = h.notes.join(' | ');
  assert.ok(/DASTUR EMAS/.test(notes), notes);
  assert.ok(/close_tab/.test(notes), notes);
  assert.equal(h.web, 'https://www.instagram.com');  // 1.21.0: manzillar lib/webapps.js jadvalidan
});

t('“o‘rnatilmagan” javobi promptda ATAYLAB taqiqlangan', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(/VEB-XIZMAT DASTUR EMAS/.test(src));
  assert.ok(/close_tab\(\{match:"instagram"\}\)/.test(src));
});

t('varaq yopish vositasi brauzer qatlamida bor va NOMI bo‘yicha ishlaydi', () => {
  const web = require('../lib/mac-browser');
  assert.equal(typeof web.closeTab, 'function');
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-browser.js'), 'utf8');
  // Teskari tartibda yopilishi SHART: oldindan yopilgan varaq indeksni suradi.
  assert.ok(/from k to 1 by -1/.test(src), 'teskari tartib yo‘q');
  // Varaq nomi argv orqali: matn skript ichiga yozilsa kodlash buziladi (1.15.0 saboqi).
  assert.ok(/item 2 of argv/.test(src));
});

t('close_tab niyati HAQIQIY vositaga ishora qiladi (Cmd+W emas)', () => {
  const intents = require('../lib/intents');
  assert.equal(intents.INTENTS.close_tab[0], 'close_tab');
  for (const say of ['instagramdan chiqib ket', 'varaqni yop']) {
    assert.ok(intents.detectIntents(say).some(x => x.tool === 'close_tab'), say);
  }
});

t('gate O‘ZI yon beradi: relax() chegarani pasaytiradi, cheksiz emas', () => {
  const { SpeechGate } = require('../renderer/speech.js');
  const g = new SpeechGate({ minLoud: 0.008, noiseMult: 2.4 });
  const a = g.relax('sinov');
  assert.ok(a && a.minLoud < 0.008, JSON.stringify(a));
  g.relax(); g.relax();
  assert.equal(g.relax(), null, '3 martadan ko‘p pasaytirmasligi kerak');
  assert.ok(g.minLoud >= 0.0008, 'juda past tushib ketdi: ' + g.minLoud);
});

t('eshitilmasa ilova FAQAT ogohlantirmaydi — chegarani pasaytiradi', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
  assert.ok(/mic\.relax\(/.test(src), 'watchDeaf gate’ni pasaytirmaydi');
  assert.ok(/micSensitivity: 'sensitive'/.test(src), 'oxirgi chora yo‘q');
});

t('mikrofon sinovi chegarani O‘LCHAYDI va saqlaydi (taxmin emas)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
  assert.ok(/micFloor: learned/.test(src), 'o‘lchangan chegara saqlanmaydi');
  assert.ok(/settings\.micFloor/.test(src), 'saqlangan chegara ishlatilmaydi');
  const store = fs.readFileSync(path.join(__dirname, '..', 'lib', 'store.js'), 'utf8');
  assert.ok(/micFloor: 0,/.test(store), 'store.js da standart qiymat yo‘q');
});

run().then(() => {
  console.log(`\n${pass} ok, ${fail} fail`);
  process.exit(fail ? 1 : 0);
});
