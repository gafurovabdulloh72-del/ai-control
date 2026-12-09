// KAMCHILIK SKANERI (1.21.0) — tarmoqsiz, lokal.
//
// Har bir kundalik iltimosni lokal qatlamdan o'tkazadi va javob beradi:
//   MISS  — hech qaysi niyatga tushmadi VA vazifa deb ham tanilmadi: ilova hech narsa qilmaydi
//   NOINT — vazifa deb tanildi, lekin niyat lug'atida yo'q: ijrochi taxmin bilan ketadi
//   NOTOOL— niyat bor, lekin ishora qilgan vosita TOOLS da yo'q
//   ok    — niyat bor va vositasi bor
// Yugurtirish: node test/eval/scan.js [--all]
const intents = require('../../lib/intents');
const understand = require('../../lib/understand');
const actions = require('../../lib/mac-actions');
const list = require('./kamchilik');

const APPS = ['Google Chrome', 'Safari', 'Telegram', 'Finder', 'Adobe Premiere Pro 2025',
  'Adobe After Effects 2025', 'Adobe Photoshop 2025', 'Visual Studio Code', 'Claude', 'Terminal',
  'Spotify', 'Messages', 'Mail', 'Notes', 'Reminders', 'Calendar', 'System Settings', 'Preview', 'Music']
  .map(n => ({ name: n, path: `/Applications/${n}.app` }));
const names = new Set(actions.TOOLS.map(t => t.name));

const rows = [];
for (const [cat, say] of list) {
  const got = intents.detectIntents(say);
  const hints = understand.localHints(say, { apps: APPS });
  const task = understand.isTaskLike(say, hints);
  const tools = got.map(g => g.tool).filter(Boolean);
  let verdict = 'ok';
  if (!got.length && !task) verdict = 'MISS';
  else if (!got.length) verdict = 'NOINT';
  else if (tools.length && !tools.some(t => names.has(t))) verdict = 'NOTOOL';
  else if (!tools.length) verdict = 'ok';
  rows.push({ cat, say, verdict, ids: got.map(g => g.id).join(','), tool: tools[0] || '', notes: hints.notes.length });
}

const by = {};
for (const r of rows) by[r.verdict] = (by[r.verdict] || 0) + 1;
const bad = rows.filter(r => r.verdict !== 'ok');
const all = process.argv.includes('--all');
for (const r of (all ? rows : bad)) {
  console.log(`${r.verdict.padEnd(6)} [${r.cat}] ${r.say}${r.ids ? `  → ${r.ids} (${r.tool})` : ''}`);
}
console.log('');
const perCat = {};
for (const r of bad) perCat[r.cat] = (perCat[r.cat] || 0) + 1;
console.log('TOIFALAR bo‘yicha kamchilik:', JSON.stringify(perCat));
console.log(`JAMI ${rows.length} iltimos · kamchilik ${bad.length} · ${JSON.stringify(by)}`);
