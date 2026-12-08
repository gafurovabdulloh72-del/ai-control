// Ulanish paytida aytilgan gap YO'QOLMASLIGI kerak.
//
// Egasining shikoyati (1.16.4 ning sababi): «Mikrofonni yoqqandan keyin gapirishni
// boshlaganimdan 3-4 sekunddan keyin yozishni boshlayapti. Ya'ni "Telegramni och" degan
// so'zni eshitmayapti. "Yaxshi, endi Telegramni och" desam — tushunyapti.»
//
// Sabab: Gemini Live WebSocket ulanishi + `setup` javobi 1-3 s ketadi, `sendAudio` esa
// `if (!this.ready) return` bilan O'SHA PAYTDAGI HAR KADRNI JIMGINA TASHLARDI. Ya'ni
// birinchi gap hech qayerga bormasdi; «yaxshi, endi…» esa ulanish vaqtini to'ldirgani
// uchun asosiy buyruq ulangandan keyin aytilgan bo'lib chiqardi.
//
// Shu yerda ataylab TO'LIQ dvigatel (LiveSession) soxta WebSocket bilan ishga tushiriladi:
// manba matnini grep qilish yetarli emas — tartib (kadrlar ketma-ketligi) muhim.
const assert = require('assert');

let pass = 0, fail = 0;
const t = (n, f) => { try { f(); console.log('  ok   ' + n); pass++; }
  catch (e) { console.log('  FAIL ' + n + '\n       ' + e.message); fail++; } };

const { LiveSession, SpeechGate } = (() => {
  const e = require('../renderer/engines.js');
  const s = require('../renderer/speech.js');
  return { LiveSession: e.LiveSession, SpeechGate: s.SpeechGate };
})();

// --- soxta WebSocket: yuborilgan hamma narsani yozib boradi, javobni qo'lda beramiz ---
function makeWS() {
  const sent = [];
  class FakeWS {
    constructor(url) { this.url = url; this.readyState = 1; FakeWS.last = this; }
    send(s) { sent.push(JSON.parse(s)); }
    close() { this.readyState = 3; }
  }
  return { FakeWS, sent };
}
function makeCtx(WS) {
  const logs = [];
  return {
    WebSocket: WS,
    player: { playing: false, stop() {}, playPCM16() {} },
    api: {},
    settings: () => ({ showCaptions: false }),
    pushTranscript() {}, caption() {}, captionSys() {},
    setStatus() {}, setOrb() {}, toast() {},
    log: (lvl, m) => logs.push(m),
    logs,
  };
}
// 100 ms kadr: 16 kHz da 1600 namuna
const frame = (amp) => {
  const a = new Int16Array(1600);
  for (let i = 0; i < a.length; i++) a[i] = Math.round(Math.sin(i / 8) * amp * 32767);
  return a.buffer;
};
const audioFrames = (sent) => sent.filter(m => m.realtimeInput && m.realtimeInput.audio);

function newSession(opts = {}) {
  const { FakeWS, sent } = makeWS();
  const ctx = makeCtx(FakeWS);
  const s = new LiveSession(Object.assign({ apiKey: 'k', model: 'm', voice: 'v', systemPrompt: 'p' }, opts), ctx);
  s.connect();
  return { s, sent, ctx };
}

console.log('\nulanish — ulanishdan oldin aytilgan gap');

t('ulanishdan oldingi kadrlar tashlanmaydi, saqlanadi', () => {
  const { s, sent } = newSession();
  for (let i = 0; i < 12; i++) s.sendAudio(frame(0.2), true);
  assert.strictEqual(audioFrames(sent).length, 0, 'hali ulanmagan — serverga ketmasligi kerak');
  assert.strictEqual(s.preRoll.length, 12, 'kadrlar saqlanmadi (yo‘qotildi)');
});

t('ulanish tugashi bilan o‘sha gap serverga yuboriladi', () => {
  const { s, sent, ctx } = newSession();
  for (let i = 0; i < 12; i++) s.sendAudio(frame(0.2), true);
  s.handleMessage({ setupComplete: {} });
  assert.strictEqual(audioFrames(sent).length, 12, 'gap serverga yetmadi');
  assert.strictEqual(s.preRoll.length, 0, 'bufer bo‘shatilmadi');
  assert.ok(ctx.logs.some(m => /ulanishdan oldin/.test(m)), 'jurnalga yozilmadi');
});

t('gap boshidagi jimlik tashlanadi, 300 ms zaxira qoladi', () => {
  const { s, sent } = newSession();
  for (let i = 0; i < 10; i++) s.sendAudio(frame(0), false);   // xona
  for (let i = 0; i < 5; i++) s.sendAudio(frame(0.2), true);   // gap
  s.handleMessage({ setupComplete: {} });
  // 5 ta gap kadri + 3 ta zaxira = 8; butun 10 s jimlik serverga ketmaydi
  assert.strictEqual(audioFrames(sent).length, 8, 'jimlik to‘g‘ri kesilmadi');
});

t('faqat jimlik bo‘lsa hech narsa yuborilmaydi (xona serverga ketmaydi)', () => {
  const { s, sent } = newSession();
  for (let i = 0; i < 20; i++) s.sendAudio(frame(0), false);
  s.handleMessage({ setupComplete: {} });
  assert.strictEqual(audioFrames(sent).length, 0);
});

t('bufer cheksiz o‘smaydi (eng yangi ~10 s qoladi)', () => {
  const { s } = newSession();
  for (let i = 0; i < 300; i++) s.sendAudio(frame(0.2), true);
  assert.ok(s.preRoll.length <= s.PRE_MAX, 'bufer chegarasi yo‘q: ' + s.preRoll.length);
});

t('ulanishdan oldin yozilgan buyruq ham yo‘qolmaydi', () => {
  const { s, sent } = newSession();
  assert.strictEqual(s.sendTypedText('Telegramni och'), true, 'buyruq rad etildi');
  assert.ok(!sent.some(m => m.realtimeInput && m.realtimeInput.text), 'hali yuborilmasligi kerak');
  s.handleMessage({ setupComplete: {} });
  const texts = sent.filter(m => m.realtimeInput && m.realtimeInput.text).map(m => m.realtimeInput.text);
  assert.deepStrictEqual(texts, ['Telegramni och'], 'buyruq ulangandan keyin yuborilmadi');
});

t('seans yopilsa bufer bo‘shaydi (keyingi seansga o‘tmaydi)', () => {
  const { s } = newSession();
  for (let i = 0; i < 5; i++) s.sendAudio(frame(0.2), true);
  s.sendTypedText('salom');
  s.close();
  assert.strictEqual(s.preRoll.length, 0);
  assert.strictEqual(s.preText.length, 0);
});

t('ulangandan keyin kadrlar odatdagidek darhol ketadi', () => {
  const { s, sent } = newSession();
  s.handleMessage({ setupComplete: {} });
  s.sendAudio(frame(0.2), true);
  assert.strictEqual(audioFrames(sent).length, 1);
  assert.strictEqual(s.preRoll.length, 0, 'ulangandan keyin buferga yozilmasligi kerak');
});

t('Live umuman ulanmasa — gap zaxira dvigatelga beriladi', () => {
  const { s } = newSession();
  for (let i = 0; i < 4; i++) s.sendAudio(frame(0), false);
  for (let i = 0; i < 6; i++) s.sendAudio(frame(0.2), true);
  const chunks = s.takePreRollChunks();
  // 6 gap kadri + oldidan 300 ms zaxira = 9 (10 kadrdan birinchisi tashlanadi)
  assert.strictEqual(chunks.length, 9, 'gap zaxiraga berilmadi: ' + chunks.length);
  assert.strictEqual(s.preRoll.length, 0, 'bufer bo‘shatilmadi (ikki marta javob berilardi)');
  assert.strictEqual(s.takePreRollChunks().length, 0, 'ikkinchi chaqiruvda ham qaytdi — takror javob xavfi');
});

t('faqat jimlik bo‘lsa zaxiraga hech narsa berilmaydi', () => {
  const { s } = newSession();
  for (let i = 0; i < 10; i++) s.sendAudio(frame(0), false);
  assert.strictEqual(s.takePreRollChunks().length, 0);
});

t('ulash: app.js zaxiraga o‘tganda shu gapni ishlatadi', () => {
  const fs = require('fs'), path = require('path');
  const app = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
  const i = app.indexOf('async function startBackupFallback');
  const b = app.slice(i, i + 1600);
  assert.ok(/takePreRollChunks\(\)/.test(b), 'bufer olinmaydi — gap yo‘qoladi');
  assert.ok(b.indexOf('session.process(kutgan)') > b.indexOf('session.start()'), 'start’dan keyin berilishi kerak');
});

console.log('\nmikrofon iliqlanishi — ilk gap chegaradan o‘tadi');

t('ilk 1.5 s da chegara pastroq', () => {
  const g = new SpeechGate();
  const warm = g.thresh();
  for (let i = 0; i < 16; i++) g.push({ rms: 0.0005, band: 0.2, zcr: 9000 });
  assert.ok(warm < g.thresh(), `iliq chegara past bo‘lishi kerak: ${warm} vs ${g.thresh()}`);
});

t('mikrofon ochilgandagi past ilk gap eshitiladi', () => {
  // Brauzerning shovqin bo'g'uvchisi ilk soniyalarda ovozni bo'g'adi: 0.0075 rms.
  const quiet = { rms: 0.0075, band: 0.5, zcr: 1200 };
  const fresh = new SpeechGate();
  fresh.push(quiet); fresh.push(quiet);
  assert.ok(fresh.speaking, 'ilk gap eshitilmadi — egasi yana baqirishga majbur');
  // O'sha ovoz iliqlanishdan keyin (xona tanilgach) odatdagi chegaraga tushadi
  const warmed = new SpeechGate();
  for (let i = 0; i < 16; i++) warmed.push({ rms: 0.0005, band: 0.2, zcr: 9000 });
  assert.strictEqual(warmed.looksVoiced(quiet), false, 'iliqlanishdan keyin chegara qaytmadi');
});

t('mikrofon qayta yoqilsa iliqlanish qaytadan boshlanadi', () => {
  const g = new SpeechGate();
  for (let i = 0; i < 20; i++) g.push({ rms: 0.0005, band: 0.2, zcr: 9000 });
  assert.strictEqual(g.warm, 0);
  g.warmUp();
  assert.ok(g.warm > 0, 'warmUp ishlamadi');
});


// ---------------------------------------------------------------------------
// GAPNING BOSHI (1.16.5)
//
// Egasining videosi (IMG_5709, v1.16.4): «Telegramga kir» dedi — ekranda transkript
// «ga kir» bo'lib chiqdi. Ya'ni gapning birinchi so'zi serverga umuman bormagan.
// Sabab: gate ochilgunicha (2 kadr onset + chegara) o'tgan kadrlar `sendAudio` da
// JIMLIKKA almashtirilardi. Endi ular navbatda kutadi va gate ochilsa asl ovoz
// bo'lib yuboriladi.
// ---------------------------------------------------------------------------
console.log('\nulanish — gapning birinchi so‘zi');

// Gate yo'li — qo'lsiz (mashina) va "qattiq" mikrofon sozlamasida ishlaydi (1.17.0 dan
// keyin standart yo'l "to'liq eshitish", pastda alohida tekshiriladi).
const ready = (opts = { openEar: false }) => { const r = newSession(opts); r.s.handleMessage({ setupComplete: {} }); r.sent.length = 0; return r; };
const payload = (m) => Buffer.from(m.realtimeInput.audio.data, 'base64');
const loud = (m) => payload(m).some(b => b !== 0);

t('jim kadr darhol ketmaydi — navbatda kutadi', () => {
  const { s, sent } = ready();
  for (let i = 0; i < 5; i++) s.sendAudio(frame(0.02), false);
  assert.strictEqual(audioFrames(sent).length, 0, 'jim kadr darrov yuborib yuborildi');
  assert.strictEqual(s.look.length, 5, 'navbat to‘lmadi');
});

t('navbat to‘lsa eski kadr serverga JIMLIK bo‘lib ketadi (xona o‘tmaydi)', () => {
  const { s, sent } = ready();
  const over = 4;
  for (let i = 0; i < s.LOOK_MAX + over; i++) s.sendAudio(frame(0.02), false);
  const a = audioFrames(sent);
  assert.strictEqual(a.length, over, 'chiqqan kadrlar soni noto‘g‘ri: ' + a.length);
  assert.ok(a.every(m => !loud(m)), 'xona shovqini serverga asl holda ketdi');
  assert.strictEqual(s.look.length, s.LOOK_MAX, 'navbat chegarasi ishlamadi');
});

t('gate ochilganda navbatdagi kadrlar ASL OVOZ bo‘lib, tartibi bilan ketadi', () => {
  const { s, sent } = ready();
  for (let i = 0; i < 6; i++) s.sendAudio(frame(0.2), false);  // «Telegram» — gate hali ochilmagan
  assert.strictEqual(audioFrames(sent).length, 0);
  s.sendAudio(frame(0.2), true);                               // gate ochildi
  const a = audioFrames(sent);
  assert.strictEqual(a.length, 7, 'gapning boshi yo‘qoldi: ' + a.length + ' kadr');
  assert.ok(a.every(loud), 'navbatdagi kadrlar jimlik bo‘lib ketdi');
  assert.strictEqual(s.look.length, 0, 'navbat bo‘shatilmadi');
});

t('«Telegramga kir» to‘liq ketadi — birinchi so‘z kesilmaydi', () => {
  const { s, sent } = ready();
  // Gate chegarasi past ovozli «Te-le-gram» ni o‘tkazmadi (6 kadr = 600 ms),
  // «-ga kir» da ochildi (4 kadr).
  for (let i = 0; i < 6; i++) s.sendAudio(frame(0.05), false);
  for (let i = 0; i < 4; i++) s.sendAudio(frame(0.25), true);
  const a = audioFrames(sent);
  assert.strictEqual(a.length, 10, 'serverga yetgan kadr: ' + a.length + ' (10 bo‘lishi kerak)');
  assert.ok(a.every(loud), 'gapning bir qismi jimlikka almashdi');
});

t('gap tugagach navbat yana ishlaydi (keyingi gapning boshi ham saqlanadi)', () => {
  const { s, sent } = ready();
  for (let i = 0; i < 3; i++) s.sendAudio(frame(0.25), true);
  sent.length = 0;
  for (let i = 0; i < 4; i++) s.sendAudio(frame(0.2), false);
  assert.strictEqual(audioFrames(sent).length, 0, 'tinchlikdan keyin navbat ishlamadi');
  s.sendAudio(frame(0.25), true);
  assert.strictEqual(audioFrames(sent).length, 5, 'ikkinchi gapning boshi yo‘qoldi');
});

t('close() navbatni tozalaydi', () => {
  const { s } = ready();
  for (let i = 0; i < 4; i++) s.sendAudio(frame(0.2), false);
  s.close();
  assert.strictEqual(s.look.length, 0);
});

t('zaxira 1.2 s — tez aytilgan gapning boshi ham sig‘adi (1.16.8)', () => {
  const { s } = ready();
  assert.ok(s.LOOK_MAX * 100 >= 1200, 'zaxira juda qisqa: ' + s.LOOK_MAX * 100 + ' ms');
});

// ---------- 1.17.0: to'liq eshitish ----------
// Gate bizning IKKINCHI qo'riqchimiz edi: Gemini Live'ning o'z VAD'i allaqachon bor.
// Ikkitadan biri xato qilsa gap umuman bormaydi — egasining videosida aynan shunday
// bo'ldi (39 soniya, olti gap, hech qanday javob).
console.log('\nto‘liq eshitish (1.17.0)');

t('standart holda har kadr serverga ASL ovoz bo‘lib ketadi', () => {
  const { s, sent } = ready({});                 // openEar — standart
  assert.strictEqual(s.openEar, true, 'standart holda to‘liq eshitish o‘chiq');
  for (let i = 0; i < 5; i++) s.sendAudio(frame(0.02), false);   // gate "gap emas" dedi
  const a = audioFrames(sent);
  assert.strictEqual(a.length, 5, 'kadrlar to‘xtatildi: ' + a.length);
  assert.ok(a.every(loud), 'kadrlar jimlik bo‘lib ketdi — model hech narsa eshitmaydi');
  assert.strictEqual(s.look.length, 0, 'navbatda qolib ketdi');
});

t('ilova o‘zi gapirayotganda o‘z ovozini eshitib olmaydi', () => {
  const { s, sent, ctx } = ready({});
  ctx.player.playing = true;
  for (let i = 0; i < 4; i++) s.sendAudio(frame(0.02), false);
  assert.strictEqual(audioFrames(sent).length, 0, 'o‘z ovozi serverga ketdi');
  // Egasi gapini bo‘lsa (gate "gap" dedi) — o‘sha zahoti o‘tadi.
  s.sendAudio(frame(0.3), true);
  assert.ok(audioFrames(sent).length > 0, 'gapini bo‘lish o‘tmadi');
});

t('qo‘lsiz (mashina) rejimida gate saqlanadi', () => {
  const { s, sent } = ready({ openEar: false });
  for (let i = 0; i < 5; i++) s.sendAudio(frame(0.02), false);
  assert.strictEqual(audioFrames(sent).length, 0, 'mashinada xona ovozi serverga ketdi');
});

console.log(`\n${pass} ok, ${fail} fail`);
process.exit(fail ? 1 : 0);
