'use strict';
// 1.50.0: aniq yozish (buferxona) va brauzer-JS'siz Sheets/Telegram.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
let ok = 0, fail = 0;
const t = (n, f) => { try { f(); ok++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  XATO ' + n + ': ' + e.message); } };
const p = require('../lib/mac-paste');
const src = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

t('ledgerRows: sarlavha + 31 kun + JAMI', () => {
  const r = p.ledgerRows({ days: 31, start: new Date(2026, 0, 1) });
  assert.strictEqual(r.length, 33);
  assert.deepStrictEqual(r[0], ['Sana', 'Izoh', 'Kategoriya', 'Daromad', 'Xarajat', 'Qoldiq']);
  assert.strictEqual(r[1][0], '2026-01-01');
  assert.strictEqual(r[31][0], '2026-01-31');
  assert.strictEqual(r[32][0], 'JAMI');
});
t('formulalar tilga bog‘liq emas (vergul/nuqta-vergul yo‘q)', () => {
  for (const row of p.ledgerRows()) for (const c of row) if (String(c).startsWith('=')) assert.ok(!/[;,]/.test(c), c);
});
t('toTsv: TAB va qator, ichki TAB/yangi qator tozalanadi', () => {
  assert.strictEqual(p.toTsv([['a', 'b\tc'], ['d\ne', '']]), 'a\tb c\nd e\t');
});
t('Firdavs/o‘/g‘ matni TSV’da o‘zgarmaydi', () => {
  assert.strictEqual(p.toTsv([['Firdavs', "o‘g‘il"]]), "Firdavs\to‘g‘il");
});
t('type_text endi harfma-harf emas: buferxona + oldinga chiqishni kutish', () => {
  const s = src('lib/mac-ui.js');
  assert.ok(/typeExact/.test(s) && /ensureFront/.test(s) && /pasteText/.test(src('lib/mac-paste.js')));
  assert.ok(!/guarded\(async \(\) => \{\s*if \(app\) await focusApp\(\{ app \}\);\s*\/\/ A newline/.test(s));
});
t('sheet_fill va telegram_write vosita sifatida ro‘yxatdan o‘tgan', () => {
  const s = src('lib/mac-actions.js');
  assert.ok(/name: 'sheet_fill'/.test(s) && /name: 'telegram_write'/.test(s));
  assert.ok(/sheet_fill: \(a\)/.test(s) && /telegram_write: \(a\)/.test(s));
});
t('sheet_fill tavsifi brauzer JS kerak emasligini aytadi', () => {
  assert.ok(/KERAK EMAS/.test(src('lib/mac-actions.js')));
});
t('telegram_write sukut bo‘yicha yubormaydi', () => {
  assert.ok(/send = false/.test(src('lib/mac-paste.js')));
});
t('norm: ilova nomi solishtirish', () => {
  assert.strictEqual(p._norm('Telegram.app'), 'telegram');
});
console.log(`\n${ok} ok, ${fail} fail`);
process.exit(fail ? 1 : 0);
