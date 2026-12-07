// Ko'plab tayyor shablon — bosh ekranda aylanadigan misollar. Advertised templates must be real:
// everything we show as an example has to be understood as a task, not treated as chit-chat.
const assert = require('assert');
const T = require('../renderer/templates.js');
const u = require('../lib/understand.js');

let pass = 0, fail = 0;
const t = (n, f) => { try { f(); console.log('  ok   ' + n); pass++; }
  catch (e) { console.log('  FAIL ' + n + '\n       ' + e.message); fail++; } };

console.log('\ntemplates — tayyor shablonlar');

t('yetarlicha ko‘p shablon bor, toifalarga bo‘lingan', () => {
  assert.ok(Array.isArray(T.TEMPLATES) && T.TEMPLATES.length >= 5, 'toifalar kam');
  assert.ok(T.flat().length >= 36, 'shablonlar kam — “ko‘plab” emas');
});

t('har toifa sarlavha va kamida 3 ta misoldan iborat', () => {
  for (const row of T.TEMPLATES) {
    assert.ok(Array.isArray(row) && row.length === 2, 'format [sarlavha, [misollar]]');
    const [title, items] = row;
    assert.ok(typeof title === 'string' && title.trim(), 'sarlavha bo‘sh');
    assert.ok(Array.isArray(items) && items.length >= 3, `“${title}” da misol kam`);
  }
});

t('takroriy shablon yo‘q', () => {
  const all = T.flat();
  assert.strictEqual(new Set(all).size, all.length, 'bir xil shablon ikki marta');
});

t('shuffled — xuddi shu to‘plam, faqat tartibi boshqa', () => {
  const all = T.flat();
  const sh = T.shuffled();
  assert.strictEqual(sh.length, all.length);
  assert.deepStrictEqual([...sh].sort(), [...all].sort(), 'shuffled to‘plamni o‘zgartirdi');
});

t('HAR BIR shablon ish (buyruq) deb tushuniladi — bo‘sh va’da bermaymiz', () => {
  const bad = T.flat().filter(s => !u.isTaskLike(s));
  assert.strictEqual(bad.length, 0, 'tushunilmaydigan shablonlar: ' + bad.join(' | '));
});

console.log(`\n${pass} ok, ${fail} fail`);
process.exit(fail ? 1 : 0);
