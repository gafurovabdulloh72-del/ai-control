// lib/sysvocab.js — tizimni o‘rganish: turkumlar, so‘zlashuv nomlari → o‘rnatilgan dastur, TIZIM bloki.
// Yugurish: node test/sysvocab.test.js
'use strict';
const assert = require('assert');
const sv = require('../lib/sysvocab');
const U = require('../lib/understand');

const APPS = ['Google Chrome', 'Safari', 'Telegram', 'WhatsApp', 'Mail', 'Notes', 'Calendar', 'Reminders', 'Music', 'Spotify',
  'Visual Studio Code', 'Terminal', 'Adobe Premiere Pro 2025', 'Adobe After Effects 2025', 'Adobe Photoshop 2025', 'CapCut',
  'Figma', 'zoom.us', 'Finder', 'System Settings', 'Preview', 'Claude', 'ChatGPT', 'Slack'].map(name => ({ name, path: '/Applications/' + name + '.app' }));

let pass = 0, fail = 0;
function ok(name, fn) { try { fn(); pass++; } catch (e) { fail++; console.error('XATO: ' + name + '\n  ' + e.message); } }

ok('turkumlar o‘rnatilgan dasturlardan chiqadi', () => {
  const c = sv.categorize(APPS);
  assert.deepStrictEqual(c.browser, ['Google Chrome', 'Safari']);
  assert.ok(c.messenger.includes('Telegram') && c.messenger.includes('WhatsApp'));
  assert.ok(c.video_edit.includes('Adobe Premiere Pro 2025') && c.video_edit.includes('CapCut'));
  assert.deepStrictEqual(c.editor, ['Visual Studio Code']);
  assert.deepStrictEqual(c.terminal, ['Terminal']);
});

ok('turkumning odatiy dasturi: ochiq turgani birinchi', () => {
  assert.strictEqual(sv.defaultFor('browser', APPS), 'Google Chrome');
  assert.strictEqual(sv.defaultFor('browser', APPS, ['Safari']), 'Safari');
  assert.strictEqual(sv.defaultFor('browser', []), '');
});

const SAY = [
  ['xrom ni och', 'Google Chrome'],
  ['vatsapga kir', 'WhatsApp'],
  ['votsapda yoz', 'WhatsApp'],
  ['kapkatda montaj qil', 'CapCut'],
  ['premyerda kes', 'Adobe Premiere Pro 2025'],
  ['фотошопда оч', 'Adobe Photoshop 2025'],
  ['afterefektni och', 'Adobe After Effects 2025'],
  ['viskod ni och', 'Visual Studio Code'],
  ['zum ga kir', 'zoom.us'],
  ['fiqma ochib ber', 'Figma'],
  ['spotifay qo\'y', 'Spotify'],
  ['sozlamalarni och', 'System Settings'],
  ['brauzerni och', 'Google Chrome'],
  ['pochtani och', 'Mail'],
  ['kalendarga yoz', 'Calendar'],
  ['klod kod ochib ber', 'Claude'],
  ['telega ga yoz', 'Telegram'],
  ['ae ni ochib ber', 'Adobe After Effects 2025'],  // aniq 2-harfli qisqartma
  ['ps da och', 'Adobe Photoshop 2025'],
  ['eslatma qo\'sh', 'Reminders'],                   // birlik “eslatma” ham Reminders
];
for (const [say, app] of SAY) {
  ok(`“${say}” → ${app}`, () => {
    const r = sv.resolveInText(say, APPS);
    assert.ok(r.apps.includes(app), JSON.stringify(r));
  });
}

ok('shaxsiy lug‘at: egasi o‘rgatgan nom ishlaydi', () => {
  const r = sv.resolveInText('ishxonaga kir', APPS, [{ said: 'ishxona', meant: 'Slack' }]);
  assert.ok(r.apps.includes('Slack'), JSON.stringify(r));
});

ok('oddiy gap dasturga aylanib ketmaydi', () => {
  assert.deepStrictEqual(sv.resolveInText('bugun havo qanday', APPS).apps, []);
  assert.deepStrictEqual(sv.resolveInText('ovozni oshir', APPS).apps, []);
  assert.deepStrictEqual(sv.resolveInText('salom', []).apps, []);
});

ok('TIZIM bloki: turkum = dastur, ochiqlari belgilanadi', () => {
  const b = sv.systemBlock(APPS, ['Telegram']);
  assert.ok(/brauzer = Google Chrome, Safari/.test(b), b);
  assert.ok(/Telegram \(ochiq\)/.test(b), b);
  assert.strictEqual(sv.systemBlock([], []), '');
});

ok('understand.localHints tizim va niyatni ishora qiladi', () => {
  const h = U.localHints('xromda youtube ga kir', { apps: APPS });
  assert.strictEqual(h.app, 'Google Chrome');
  assert.ok(h.system.apps.includes('Google Chrome'));
  const v = U.localHints('ovoz past, eshitmayapman', { apps: APPS });
  assert.strictEqual(v.intents[0].id, 'volume_up');
});

ok('niyat bor gap (fe’lsiz) ish deb qabul qilinadi; salom emas', () => {
  assert.strictEqual(U.isTaskLike('ovoz past ku'), true);
  assert.strictEqual(U.isTaskLike('mac qizib ketdi'), true);
  assert.strictEqual(U.isTaskLike('skrinshot'), true);
  assert.strictEqual(U.isTaskLike('rahmat'), false);
  assert.strictEqual(U.isTaskLike('salom'), false);
});

ok('AI ishlamasa ham lokal niyat ijrochiga yetadi', async () => {
  const r = await U.understand({ text: 'ovoz past, eshitmayapman', ctx: { apps: APPS }, ask: null });
  const block = U.renderBlock(r);
  assert.ok(/volume_up/.test(block) && /set_volume/.test(block), block);
});

ok('prompt tizim blokini va niyatni o‘z ichiga oladi', () => {
  const hints = U.localHints('xromda youtube ga kir', { apps: APPS });
  const p = U.buildPrompt({ text: 'xromda youtube ga kir', history: [], ctx: { apps: APPS }, hints });
  assert.ok(/BU MAC’DA/.test(p) && /brauzer = Google Chrome/.test(p));
  assert.ok(/niyat/.test(p));
});

setTimeout(() => {
  console.log(`sysvocab: ${pass} o‘tdi, ${fail} yiqildi`);
  process.exit(fail ? 1 : 0);
}, 50);
