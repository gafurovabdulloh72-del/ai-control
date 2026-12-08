// Barge-in: when the reply is playing and he starts talking, the program must cut the reply
// off and listen — not finish the sentence it was on and swallow his voice. The bug this is
// written against: speak() had no generation guard, so after player.stop() fired on barge-in
// the loop simply synthesised and played the NEXT chunk, and the Player.stop() that killed the
// current source left playMp3's promise hanging forever, so the loop could also freeze there.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
const pending = [];
const ta = (n, f) => pending.push(async () => {
  try { await f(); console.log('  ok   ' + n); pass++; }
  catch (e) { console.log('  FAIL ' + n + '\n       ' + e.message); fail++; }
});
const t = (n, f) => { try { f(); console.log('  ok   ' + n); pass++; }
  catch (e) { console.log('  FAIL ' + n + '\n       ' + e.message); fail++; } };

const { BackupSession } = require('../renderer/engines.js');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const delay = (ms) => new Promise(r => setTimeout(r, ms));

// A reply long enough that speakChunks keeps it as two separate chunks — one to play, one that
// barge-in must prevent.
const TXT = 'Bu birinchi uzun jumla boʻlib, ovoz sintezi uchun yetarlicha katta. '
  + 'Ikkinchi jumla ham xuddi shunday uzunlikda yozilgan matn boʻladi. '
  + 'Uchinchi jumla esa butunlay alohida boʻlak sifatida oʻqilishi kerak endi.';

// A stand-in for the real Player that mirrors its promise semantics: playMp3 resolves only when
// the clip ends naturally (finish) or when stop() releases it.
function makePlayer() {
  return {
    played: [], _res: new Set(),
    get playing() { return this._res.size > 0; },
    playMp3(buf) { this.played.push(buf); return new Promise(res => { const d = () => { this._res.delete(d); res(); }; this._res.add(d); }); },
    finish() { const w = [...this._res]; this._res.clear(); for (const r of w) r(); },
    stop() { this.finish(); },
  };
}
function makeCtx(player) {
  return {
    player,
    api: { tts: { speak: async () => ({ ok: true, mp3Base64: 'AABB' }) } },
    settings: () => ({ showCaptions: false }),
    pushTranscript() {}, caption() {}, captionSys() {},
    setStatus() {}, setOrb() {}, toast() {},
  };
}

console.log('\nbarge — gapirayotganda toʻxtab eshitish');

ta('gapirayotganda gapirsa — keyingi jumlani aytmaydi, eshitishga oʻtadi', async () => {
  const player = makePlayer();
  const s = new BackupSession({}, makeCtx(player));
  s.busy = true;                               // mid-turn, the reply is being spoken
  const p = s.speak(TXT, 'uz');                // two chunks
  await delay(15);
  assert.strictEqual(player.played.length, 1, 'birinchi boʻlak oʻynalishi kerak');
  assert.ok(player.playing, 'oʻynayotgan boʻlishi kerak');

  // He talks over the reply.
  s.onChunk({ pcm: new Float32Array(1600), speaking: true, started: true });
  assert.ok(s.recording, 'barge-in yozishni boshlamadi');
  assert.ok(!player.playing, 'reply toʻxtamadi');

  await p;                                     // the speak loop must have bailed, not frozen
  assert.strictEqual(player.played.length, 1, 'toʻxtamay keyingi jumlani aytib yubordi');
});

ta('xalal bermasa — ikkala jumla ham aytiladi', async () => {
  const player = makePlayer();
  const s = new BackupSession({}, makeCtx(player));
  const p = s.speak(TXT, 'uz');
  await delay(15); assert.strictEqual(player.played.length, 1);
  player.finish();                             // first clip ends naturally
  await delay(15); assert.strictEqual(player.played.length, 2, 'ikkinchi jumla oʻynalmadi');
  player.finish();
  await p;
  assert.strictEqual(player.played.length, 2);
});

ta('stop() osilib qolgan playMp3 vaʼdasini bexalal bir marta bajaradi', async () => {
  // Resolving a clip twice (natural end races a stop) must not throw or double-resolve.
  const player = makePlayer();
  const s = new BackupSession({}, makeCtx(player));
  const p = s.speak(TXT, 'uz');
  await delay(15);
  player.stop(); player.stop();                // idempotent
  s.close();                                   // bumps speakGen so the loop bails
  await p;
  assert.ok(player.played.length >= 1);
});

ta('jarayon izohlari bir-birining ustiga tushmay, navbat bilan aytiladi', async () => {
  const player = makePlayer();
  const s = new BackupSession({}, makeCtx(player));
  s.sayProgress('Telegramga kirdim');
  s.sayProgress('odamni qidiryapman');
  await delay(15);
  assert.strictEqual(player.played.length, 1, 'ikkala izoh baravar o‘ynaldi (g‘ovlab ketadi)');
  player.finish();                             // first note ends
  await delay(15);
  assert.strictEqual(player.played.length, 2, 'ikkinchi izoh birinchidan keyin o‘ynalmadi');
  player.finish();
  await s.note;
});

ta('xalal berilsa — navbatdagi jarayon izohi aytilmaydi', async () => {
  const player = makePlayer();
  const s = new BackupSession({}, makeCtx(player));
  s.sayProgress('birinchi izoh');
  s.sayProgress('ikkinchi izoh');
  await delay(15);
  assert.strictEqual(player.played.length, 1);
  s.speakGen++; player.stop();                 // barge-in
  await s.note;
  assert.strictEqual(player.played.length, 1, 'xalaldan keyin ham gapirishda davom etdi');
});

ta('bo‘sh eshitish — jim qolmay, qisqa “yana ayting”ni ovozda aytadi', async () => {
  const player = makePlayer();
  const s = new BackupSession({}, makeCtx(player));
  const p = s.reprompt('Eshitolmadim, yana bir marta ayting.');
  await delay(15);
  // speak() navbatidan farqli — bitta qisqa jumla, transcript/history’ga yozilmaydi.
  assert.strictEqual(player.played.length, 1, 'qaytarib so‘rash ovozi o‘ynalmadi');
  assert.strictEqual(s.history.length, 0, 'reprompt tarixga tushib qolgan (tushmasligi kerak)');
  player.finish();
  await p;
});

ta('bo‘sh eshitish — xalal berilsa (barge-in) qaytarib so‘ramaydi', async () => {
  const player = makePlayer();
  const s = new BackupSession({}, makeCtx(player));
  const p = s.reprompt('Eshitolmadim');
  s.speakGen++; player.stop();                 // o‘sha zahoti gapira boshladi
  await p;
  assert.strictEqual(player.played.length, 0, 'xalaldan keyin ham qaytarib so‘radi');
});

t('process() bo‘sh-eshitishda reprompt chaqiradi, fail emas (manba)', () => {
  const eng = read('renderer/engines.js');
  const cls = eng.slice(eng.indexOf('class BackupSession'));
  assert.ok(/if \(r\.reprompt\) \{ await this\.reprompt\(r\.error\); return; \}/.test(cls), 'process reprompt’ni chaqirmaydi');
  assert.ok(/async reprompt\(text\)/.test(cls), 'reprompt metodi yo‘q');
});

// The Player side (app.js) runs only in the browser, so lock its wiring by source: playMp3 must
// register a resolver and stop() must release every pending one.
t('Player.stop() osilib qolgan playMp3 vaʼdalarini boʻshatadi (app.js)', () => {
  const app = read('renderer/app.js');
  const player = app.slice(app.indexOf('class Player'), app.indexOf('const mic = new Mic'));
  assert.ok(/this\._resolvers = new Set\(\)/.test(player), 'resolverlar toʻplami yoʻq');
  assert.ok(/this\._resolvers\.add\(done\)/.test(player), 'playMp3 resolverni roʻyxatga olmaydi');
  assert.ok(/const waiting = Array\.from\(this\._resolvers\)/.test(player), 'stop() vaʼdalarni boʻshatmaydi');
});

t('BackupSession barge-in da speakGen ni oshiradi', () => {
  const eng = read('renderer/engines.js');
  const cls = eng.slice(eng.indexOf('class BackupSession'));
  assert.ok(/this\.speakGen\+\+; this\.c\.player\.stop\(\)/.test(cls), 'barge-in speakGen ni oshirmaydi');
  assert.ok(/const gen = this\.speakGen/.test(cls), 'speak() avlod raqamini olmaydi');
  assert.ok((cls.match(/gen !== this\.speakGen/g) || []).length >= 2, 'speak() har awaitdan keyin tekshirmaydi');
});

(async () => {
  for (const fn of pending) await fn();
  console.log(`\n${pass} ok, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
