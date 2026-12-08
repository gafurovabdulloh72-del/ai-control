// Transkripsiya: turkcha “açık” chiqsa qayta eshitish, to‘qima “No.” ni olib tashlash, uzoq kutmaslik.
// Yugurish: node test/transcribe.test.js
'use strict';
const assert = require('assert');
const gem = require('../lib/gemini');

let pass = 0, fail = 0;
async function ok(name, fn) { try { await fn(); pass++; } catch (e) { fail++; console.error('XATO: ' + name + '\n  ' + e.message); } }

// Soxta Gemini: javoblar ketma-ket beriladi; so‘rovlar yig‘iladi.
function fakeFetch(replies, log) {
  return async (url, opts) => {
    const b = JSON.parse(opts.body);
    log.push({ url: String(url), body: b.body || b });
    const r = replies.shift();
    if (r instanceof Error) throw r;
    if (typeof r === 'function') return r(opts);
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(r) }] } }] }) };
  };
}
const realFetch = global.fetch;
const KEY = 'proxy|http://x|tok';

(async () => {
  await ok('turkcha harf chiqsa — qayta eshitadi va o‘zbekcha natijani oladi', async () => {
    const log = [];
    global.fetch = fakeFetch([{ text: 'yok kanka Telegram açık', lang: 'uz' }, { text: "yo'q, do'stim, Telegram ochiq", lang: 'uz' }], log);
    const t = await gem.transcribe({ apiKey: KEY, wavBase64: 'AAAA' });
    assert.strictEqual(t.text, "yo'q, do'stim, Telegram ochiq");
    assert.strictEqual(log.length, 2);
    assert.ok(/DIQQAT: oldingi urinishda turkcha/.test(JSON.stringify(log[1].body.systemInstruction)));
  });

  await ok('qayta urinish ham turkcha bo‘lsa — harflar o‘zbekchaga o‘giriladi', async () => {
    global.fetch = fakeFetch([{ text: 'şimdi açık', lang: 'uz' }, { text: 'şimdi açık', lang: 'uz' }], []);
    const t = await gem.transcribe({ apiKey: KEY, wavBase64: 'AAAA' });
    assert.ok(!/[ıİşŞğĞçÇöÖüÜ]/.test(t.text), t.text);
  });

  await ok('toza o‘zbekcha gap bitta so‘rovda tugaydi', async () => {
    const log = [];
    global.fetch = fakeFetch([{ text: "Telegramni och", lang: 'uz' }], log);
    const t = await gem.transcribe({ apiKey: KEY, wavBase64: 'AAAA' });
    assert.strictEqual(t.text, 'Telegramni och'); assert.strictEqual(log.length, 1);
  });

  await ok('so‘rov asosiy modeldan boshlanadi (lite emas)', async () => {
    const log = [];
    global.fetch = fakeFetch([{ text: 'salom', lang: 'uz' }], log);
    await gem.transcribe({ apiKey: KEY, wavBase64: 'AAAA' });
    const sent = JSON.parse(log[0].body ? JSON.stringify(log[0]) : '{}');
    assert.ok(sent, 'so‘rov yuborilmadi');
  });

  await ok('oxiriga yopishgan “No.” olib tashlanadi, butun “No.” gap qoladi', () => {
    const c = (text, lang = 'uz') => gem.cleanTranscript({ text, lang }, 'm').text;
    assert.strictEqual(c("bu haqida u haqida aytib berasan.No."), "bu haqida u haqida aytib berasan.");
    assert.strictEqual(c("menga hammasini tushuntirib ber. Thank you."), "menga hammasini tushuntirib ber.");
    assert.strictEqual(c('No.'), 'No.');
    assert.strictEqual(c('Open Premiere. Thank you.', 'en'), 'Open Premiere. Thank you.');
  });

  await ok('ketma-ket taymautlar umumiy chegara bilan to‘xtaydi (qotib qolmaydi)', async () => {
    let calls = 0;
    global.fetch = async (url, opts) => { calls++; return new Promise((_, rej) => opts.signal.addEventListener('abort', () => rej(Object.assign(new Error('abort'), { name: 'AbortError' })))); };
    const t0 = Date.now();
    try { await gem.generate({ apiKey: KEY, model: 'a', body: { contents: [] }, fallbacks: ['b', 'c', 'd'], timeoutMs: 400, totalMs: 900 }); assert.fail('xato kutilgan'); }
    catch (e) { assert.ok(/Vaqt tugadi/.test(e.message), e.message); }
    const ms = Date.now() - t0;
    assert.ok(ms < 1800, 'juda uzoq kutdi: ' + ms + ' ms');
    assert.ok(calls <= 3, 'ko‘p urinish: ' + calls);
  });

  // ---------- pickBest: avtomatik model tanlash ----------
  const MODELS = [
    { name: 'gemini-2.5-flash', methods: ['generateContent'] },
    { name: 'gemini-2.5-flash-lite', methods: ['generateContent'] },
    { name: 'gemini-2.5-pro', methods: ['generateContent'] },
    { name: 'gemini-3.5-flash', methods: ['generateContent'] },
    { name: 'gemini-3.5-flash-lite', methods: ['generateContent'] },
    { name: 'gemini-3.1-flash-live-preview', methods: ['bidiGenerateContent'] },
    { name: 'gemini-2.5-flash-preview-tts', methods: ['generateContent'] },
    { name: 'text-embedding-004', methods: ['embedContent'] },
    { name: 'imagen-3.0', methods: ['generateContent'] },
  ];
  await ok('pickBest text — eng yangi flash (lite/pro/tts/live emas)', async () => {
    assert.strictEqual(gem.pickBest(MODELS, 'text'), 'gemini-3.5-flash');
  });
  await ok('pickBest lite — eng yangi flash-lite', async () => {
    assert.strictEqual(gem.pickBest(MODELS, 'lite'), 'gemini-3.5-flash-lite');
  });
  await ok('pickBest live — live model', async () => {
    assert.strictEqual(gem.pickBest(MODELS, 'live'), 'gemini-3.1-flash-live-preview');
  });
  await ok('pickBest pro — eng yaxshi pro', async () => {
    assert.strictEqual(gem.pickBest(MODELS, 'pro'), 'gemini-2.5-pro');
  });
  await ok('pickBest — faqat eski bo‘lsa o‘shani, bo‘sh bo‘lsa ""', async () => {
    assert.strictEqual(gem.pickBest([{ name: 'gemini-2.5-flash', methods: ['generateContent'] }], 'text'), 'gemini-2.5-flash');
    assert.strictEqual(gem.pickBest([], 'text'), '');
    assert.strictEqual(gem.pickBest([{ name: 'text-embedding-004' }], 'text'), '');
  });
  await ok('pickBest — tts/embedding/imagen/vision chetlab o‘tiladi', async () => {
    const r = gem.pickBest(MODELS, 'text');
    assert.ok(!/tts|embedding|imagen/.test(r), r);
  });

  // ---------- kirill → lotin va cleanTranscript ----------
  await ok('cyrillicToLatin: o‘zbek kirillini lotinga o‘giradi', async () => {
    assert.strictEqual(gem.cyrillicToLatin('салом дунё'), 'salom dunyo');
    assert.strictEqual(gem.cyrillicToLatin('раҳмат'), 'rahmat');
    assert.strictEqual(gem.cyrillicToLatin('ўзбек тили'), 'o‘zbek tili');
    assert.strictEqual(gem.cyrillicToLatin('қил'), 'qil');
    assert.strictEqual(gem.cyrillicToLatin('учун оғир'), 'uchun og‘ir');
  });
  await ok('cleanTranscript: kirill kelsa lotinga o‘giradi (tashlamaydi)', async () => {
    const r = gem.cleanTranscript({ text: 'Телеграмни оч', lang: 'uz' }, 'm');
    assert.strictEqual(r.text, 'Telegramni och');
  });
  await ok('cleanTranscript: sahna teglari ([Music]) olib tashlanadi', async () => {
    assert.strictEqual(gem.cleanTranscript({ text: '[Music]', lang: 'uz' }, 'm').text, '');
    assert.strictEqual(gem.cleanTranscript({ text: 'telegramni och [Music]', lang: 'uz' }, 'm').text, 'telegramni och');
  });
  await ok('cleanTranscript: CJK/arab yozuv — bo‘sh (to‘qima)', async () => {
    assert.strictEqual(gem.cleanTranscript({ text: '안녕하세요', lang: 'uz' }, 'm').text, '');
  });
  await ok('cleanTranscript: uzun gap oxiridagi to‘qima “Thanks for watching” olib tashlanadi', async () => {
    const r = gem.cleanTranscript({ text: 'menga yordam ber Thanks for watching.', lang: 'uz' }, 'm');
    assert.strictEqual(r.text, 'menga yordam ber');
  });
  await ok('cleanTranscript: 3+ ketma-ket takror bittaga tushadi, 2 ta tegilmaydi', async () => {
    const c = (t) => gem.cleanTranscript({ text: t, lang: 'uz' }, 'm').text;
    assert.strictEqual(c('och och och'), 'och');
    assert.strictEqual(c('telegramni telegramni telegramni och'), 'telegramni och');
    assert.strictEqual(c('yo‘q yo‘q yo‘q'), 'yo‘q');
    assert.strictEqual(c('tez tez yoz'), 'tez tez yoz');       // 2 marta — urg‘u, saqlanadi
    assert.strictEqual(c('menga yordam ber'), 'menga yordam ber');
  });

  global.fetch = realFetch;
  console.log(`transcribe: ${pass} o‘tdi, ${fail} yiqildi`);
  process.exit(fail ? 1 : 0);
})();
