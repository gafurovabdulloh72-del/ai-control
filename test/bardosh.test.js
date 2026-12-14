// STT-SHOVQIN BARDOSHI (1.45.0). STT apostrofni yozmaydi, x/h va q/k ni adashtiradi,
// "o'" ni "u" qilib eshitadi. detectIntents birinchi qidiruv bo'sh qaytsa "buklangan"
// (fold) qidiruvni ishlatadi: matn ham, iboralar ham bitta alifboga keltiriladi.
// Bu test har shovqin turida barcha misol iboralar bo'yicha top-3 ulushini o'lchaydi —
// pasayib ketsa (yangi iboralar buklamaga mos kelmasa) shu yerda ushlanadi.
const assert = require('assert');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); console.log('  ok   ' + name); pass++; }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + e.message); fail++; }
}

const m = require('../lib/intents.js');

// ---- shovqin turlari (real STT xatolari, butun gapga qo'llanadi — eng og'ir holat)
const KIR = (() => {
  const map = { "o'": 'ў', "g'": 'ғ', sh: 'ш', ch: 'ч', yo: 'ё', yu: 'ю', ya: 'я', ts: 'ц',
    a: 'а', b: 'б', d: 'д', e: 'е', f: 'ф', g: 'г', h: 'ҳ', i: 'и', j: 'ж', k: 'к', l: 'л',
    m: 'м', n: 'н', o: 'о', p: 'п', q: 'қ', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', x: 'х',
    y: 'й', z: 'з' };
  return (s) => {
    let out = '', i = 0;
    while (i < s.length) {
      const two = s.slice(i, i + 2);
      if (map[two] !== undefined) { out += map[two]; i += 2; continue; }
      out += (map[s[i]] !== undefined ? map[s[i]] : s[i]); i++;
    }
    return out;
  };
})();
const NOISES = [
  // [nom, funksiya, eng past maqbul top-3 %]
  ['apostrof yo‘qoladi', s => s.replace(/'/g, ''), 96],
  ['x → h', s => s.replace(/x/g, 'h'), 97],
  ['h → x', s => s.replace(/h/g, 'x'), 94],
  ["o' → u", s => s.replace(/o'/g, 'u'), 96],
  ["g' → g", s => s.replace(/g'/g, 'g'), 98],
  ['q → k', s => s.replace(/q/g, 'k'), 95],
  ['kirill yozuv', KIR, 99],
];

const rows = [];
for (const [k, rs] of Object.entries(m.PHRASES)) for (const [, ex] of rs) rows.push([k, ex]);

console.log('\nBardosh: shovqinli misollar (' + rows.length + ' ibora × ' + NOISES.length + ' shovqin)');
for (const [name, fn, min] of NOISES) {
  t(name + ' — top-3 ≥ ' + min + '%', () => {
    let ok = 0;
    for (const [k, ex] of rows) {
      const keys = (m.detectIntents(fn(ex)) || []).map(d => d.id);
      if (keys.includes(k)) ok++;
    }
    const pct = 100 * ok / rows.length;
    assert.ok(pct >= min, name + ': ' + pct.toFixed(1) + '% < ' + min + '%');
    console.log('       ' + pct.toFixed(1) + '%');
  });
}

console.log('\nBardosh: fuzzy belgisi va xavfsizlik');
t('toza gapda fuzzy belgisi YO‘Q', () => {
  const d = m.detectIntents('ekran yorqinligini oshir');
  assert.ok(d.length && !d[0].fuzzy, JSON.stringify(d[0]));
});
t('buklama orqali topilgan niyat fuzzy deb belgilanadi', () => {
  // "yorkinligini" (q→k) birinchi qidiruvda tushmaydi, buklamada tushadi
  const d = m.detectIntents('ekran yorkinligini oshir');
  assert.ok(d.length, 'buklama topmadi');
  assert.ok(d[0].fuzzy === true, 'fuzzy belgisi yo‘q: ' + JSON.stringify(d[0]));
});
t('fuzzy moslik uyg‘otuvchi so‘zsiz BAJARILMAYDI (directCommand)', () => {
  const r = m.directCommand('ekran yorkinligini oshir');
  assert.equal(r.direct, false, JSON.stringify(r));
  assert.ok(/fuzzy|shovqin/i.test(r.why || ''), r.why);
});
t('toza aniq buyruq direct bo‘lib qoladi (regressiya yo‘q)', () => {
  const r = m.directCommand('ovozni pasaytir');
  assert.equal(r.direct, true, JSON.stringify(r));
});
t('ma’nosiz gap buklamada ham topilmaydi', () => {
  const d = m.detectIntents('zxcvb mnbvc qwertyu');
  assert.equal(d.length, 0, JSON.stringify(d));
});
t('buklangan qidiruv ham tez (o‘rtacha < 25 ms)', () => {
  const texts = [];
  for (let i = 0; i < 40; i++) texts.push(rows[(i * 97) % rows.length][1].replace(/q/g, 'k'));
  const t0 = process.hrtime.bigint();
  for (const s of texts) m.detectIntents(s);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / texts.length;
  assert.ok(ms < 25, ms.toFixed(1) + ' ms');
  console.log('       o‘rtacha ' + ms.toFixed(1) + ' ms/gap');
});

console.log('\nbardosh: ' + pass + ' o‘tdi, ' + fail + ' yiqildi');
if (fail) process.exit(1);
