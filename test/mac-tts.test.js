// Tests for the macOS voice fallback: voice-list parsing, voice choice, and the Uzbek→Turkish
// respelling that lets a Turkish voice read Uzbek intelligibly. No macOS needed.
const assert = require('assert');
const mac = require('../lib/mac-tts');

let pass = 0, fail = 0;
const t = (n, f) => { try { f(); console.log('  ok   ' + n); pass++; } catch (e) { console.log('  FAIL ' + n + '\n       ' + e.message); fail++; } };

console.log('lib/mac-tts.js');

const VOICES = [
  { name: 'Alex', lang: 'en-US', sample: 'Hello' },
  { name: 'Samantha', lang: 'en-US', sample: 'Hello' },
  { name: 'Yelda', lang: 'tr-TR', sample: 'Merhaba' },
  { name: 'Cem', lang: 'tr-TR', sample: 'Merhaba' },
  { name: 'Milena', lang: 'ru-RU', sample: 'Привет' },
];

t('picks a Turkish voice for Uzbek', () => {
  assert.strictEqual(mac.pickVoice(VOICES, 'uz'), 'Yelda');
});

t('picks an English voice for English', () => {
  assert.strictEqual(mac.pickVoice(VOICES, 'en'), 'Samantha');
});

t('an explicit choice wins, but only if installed', () => {
  assert.strictEqual(mac.pickVoice(VOICES, 'uz', 'Cem'), 'Cem');
  assert.strictEqual(mac.pickVoice(VOICES, 'uz', 'NotInstalled'), 'Yelda');
});

t('with no Turkish voice it still finds something rather than failing', () => {
  const noTr = VOICES.filter(v => !v.lang.startsWith('tr'));
  const v = mac.pickVoice(noTr, 'uz');
  assert.ok(v, 'should return some voice');
  assert.ok(noTr.some(x => x.name === v));
});

t('returns null only when the Mac has no voices at all', () => {
  assert.strictEqual(mac.pickVoice([], 'uz'), null);
});

console.log('\nUzbek -> Turkish respelling');

t('digraphs become Turkish letters', () => {
  assert.strictEqual(mac.uzbekToTurkish('yaxshi'), 'yahşi');
  assert.strictEqual(mac.uzbekToTurkish('och'), 'oç');
  assert.strictEqual(mac.uzbekToTurkish('shahar'), 'şahar');
});

t("o‘ and g‘ become ö and ğ, whichever apostrophe was typed", () => {
  for (const apo of ['‘', '’', 'ʻ', "'", '`']) {
    assert.strictEqual(mac.uzbekToTurkish(`o${apo}tdi`), 'ötdi', 'apostrophe ' + apo.charCodeAt(0));
    assert.strictEqual(mac.uzbekToTurkish(`g${apo}alaba`), 'ğalaba');
  }
});

t('letters Turkish lacks are mapped to their nearest sound', () => {
  assert.strictEqual(mac.uzbekToTurkish('qalay'), 'kalay');      // q -> k
  assert.strictEqual(mac.uzbekToTurkish('xona'), 'hona');        // x -> h
  assert.strictEqual(mac.uzbekToTurkish('joy'), 'coy');          // j -> c
});

t('"ng" survives the q/x/j pass instead of being broken apart', () => {
  assert.strictEqual(mac.uzbekToTurkish('keling'), 'keling');
  assert.strictEqual(mac.uzbekToTurkish('mening'), 'mening');
});

t('a real greeting comes out readable', () => {
  const out = mac.uzbekToTurkish('Assalomu alaykum! Bugun qalaysiz, kuningiz qanday o‘tdi?');
  assert.strictEqual(out, 'Assalomu alaykum! Bugun kalaysiz, kuningiz kanday ötdi?');
  assert.ok(!/[qxj]/.test(out), 'no Turkish-less letters should remain: ' + out);
});

t('capitals are handled, not just lower case', () => {
  assert.strictEqual(mac.uzbekToTurkish('Shahar'), 'Şahar');
  assert.strictEqual(mac.uzbekToTurkish('Qalay'), 'Kalay');
  assert.strictEqual(mac.uzbekToTurkish('O‘zbek'), 'Özbek');
});

t('punctuation and numbers pass through untouched', () => {
  assert.strictEqual(mac.uzbekToTurkish('Soat 17:40, 25 ta.'), 'Soat 17:40, 25 ta.');
});

t('the tutuq belgisi is dropped, not left to trip the voice', () => {
  assert.strictEqual(mac.uzbekToTurkish("ma'lumot"), 'malumot');
  assert.strictEqual(mac.uzbekToTurkish("san'at va e'tibor"), 'sanat va etibor');
  assert.ok(!/[‘’']/.test(mac.uzbekToTurkish("ma'lumot, o'tdi, g'alaba")), 'no apostrophe may survive');
});

t('o‘ and g‘ still win over the plain apostrophe rule', () => {
  assert.strictEqual(mac.uzbekToTurkish("o'tdi"), 'ötdi');
  assert.strictEqual(mac.uzbekToTurkish("g'alaba"), 'ğalaba');
});

console.log('\nvoice quality tiers');

t('Premium beats Enhanced beats Compact', () => {
  const vs = [
    { name: 'Yelda', lang: 'tr-TR' },
    { name: 'Yelda (Enhanced)', lang: 'tr-TR' },
    { name: 'Yelda (Premium)', lang: 'tr-TR' },
  ];
  assert.strictEqual(mac.pickVoice(vs, 'uz'), 'Yelda (Premium)');
  assert.strictEqual(mac.pickVoice(vs.slice(0, 2), 'uz'), 'Yelda (Enhanced)');
  assert.strictEqual(mac.pickVoice(vs.slice(0, 1), 'uz'), 'Yelda');
});

t('tier and baseName read the macOS naming', () => {
  assert.strictEqual(mac.tier('Yelda (Premium)'), 3);
  assert.strictEqual(mac.tier('Yelda (Enhanced)'), 2);
  assert.strictEqual(mac.tier('Yelda'), 1);
  assert.strictEqual(mac.baseName('Yelda (Premium)'), 'Yelda');
  assert.strictEqual(mac.baseName('Samantha'), 'Samantha');
});

t('English also takes the best tier available', () => {
  const vs = [{ name: 'Samantha', lang: 'en-US' }, { name: 'Ava (Premium)', lang: 'en-US' }];
  assert.strictEqual(mac.pickVoice(vs, 'en'), 'Ava (Premium)');
});

console.log('\nspeaking rate');

t('prosody rate maps into a sane words-per-minute range', () => {
  assert.strictEqual(mac.rateToWpm('+0%'), 180);
  assert.ok(mac.rateToWpm('-15%') < 180);
  assert.ok(mac.rateToWpm('+12%') > 180);
  for (const r of ['-99%', '+300%', 'nonsense', undefined]) {
    const w = mac.rateToWpm(r);
    assert.ok(w >= 120 && w <= 260, `${r} -> ${w}`);
  }
});

t('refuses politely off macOS instead of spawning a missing binary', async () => {
  if (process.platform === 'darwin') return;
  let threw = null;
  await mac.synthesize('salom', 'uz').catch(e => { threw = e; });
  assert.ok(threw && /Mac/.test(threw.message), threw && threw.message);
});

setTimeout(() => { console.log(`\n${pass} ok, ${fail} fail`); process.exit(fail ? 1 : 0); }, 50);
