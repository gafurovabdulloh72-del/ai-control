// O'RGANISH QATLAMI (1.17.0) — lib/organ.js.
// Egasi: "bilmagan ishini soniyalar ichida internetdan o'rganib bajarsin, o'rganganini
// saqlab borsin". Shu yerda: kalit/o'xshashlik, xotiradan darhol javob, internetdan
// o'rganish, xotiraga yozish (va boshqa Mac'ga sinxron bilan o'tishi), chegaralar.
const assert = require('assert');
const organ = require('../lib/organ');
const memory = require('../lib/memory');

let pass = 0, fail = 0;
function t(name, fn) {
  Promise.resolve().then(fn).then(
    () => { console.log('  ok   ' + name); pass++; },
    (e) => { console.log('  FAIL ' + name + '\n       ' + (e && e.message)); fail++; },
  );
}
// Testlar ketma-ket yurishi uchun oddiy navbat.
let chain = Promise.resolve();
const T = (name, fn) => { chain = chain.then(() => t(name, fn)).then(() => new Promise(r => setImmediate(r))); };

console.log('\norgan — kalit va o‘xshashlik');

T('o‘zbekcha qo‘shimcha kalitni buzmaydi', () => {
  assert.strictEqual(organ.normKey("Premiere'da proksini yoqish"), organ.normKey('premiere proksi yoqish'));
});

T('ortiqcha so‘zlar kalitga kirmaydi', () => {
  const a = organ.normKey('iltimos menga Telegramda kanal yaratishni qanday qilinadi');
  const b = organ.normKey('telegram kanal yaratish');
  assert.ok(organ.similarity(a, b) >= 0.6, 'o‘xshashlik past: ' + organ.similarity(a, b));
});

T('boshqa vazifa o‘xshash deb olinmaydi', () => {
  assert.ok(organ.similarity('telegramda kanal yaratish', 'premiereda proksi yoqish') < 0.3);
});

console.log('\norgan — xotira');

T('o‘rganilgan ish xotiraga yoziladi', () => {
  const m = organ.addRecipe({}, { task: 'Premiere Pro‘da proksi yoqish', app: 'Premiere Pro', steps: ['File › Project Settings', 'Ingest yoqilsin'] });
  assert.strictEqual(m.recipes.length, 1);
  assert.strictEqual(m.recipes[0].steps.length, 2);
  assert.ok(m.recipes[0].key, 'kalit yo‘q');
});

T('bir xil ish ikki marta yozilmaydi (ustiga yoziladi)', () => {
  let m = organ.addRecipe({}, { task: 'proksi yoqish', steps: ['eski'] });
  m = organ.addRecipe(m, { task: 'proksini yoqish', steps: ['yangi', 'ikkinchi'] });
  assert.strictEqual(m.recipes.length, 1, 'ikki nusxa qoldi');
  assert.deepStrictEqual(m.recipes[0].steps, ['yangi', 'ikkinchi']);
});

T('xotira cheksiz o‘smaydi', () => {
  let m = {};
  for (let i = 0; i < organ.MAX_RECIPES + 15; i++) m = organ.addRecipe(m, { task: 'ish raqam ' + i, steps: ['a'] });
  assert.strictEqual(m.recipes.length, organ.MAX_RECIPES);
});

T('bo‘sh qadam saqlanmaydi', () => {
  const m = organ.addRecipe({}, { task: 'hech narsa', steps: ['', '   '] });
  assert.strictEqual((m.recipes || []).length, 0);
});

T('qadam juda uzun bo‘lsa kesiladi', () => {
  const m = organ.addRecipe({}, { task: 'uzun', steps: ['x'.repeat(500)] });
  assert.ok(m.recipes[0].steps[0].length <= 200);
});

T('xotiradan topiladi (qo‘shimchasi boshqa bo‘lsa ham)', () => {
  const m = organ.addRecipe({}, { task: 'Telegramda kanal yaratish', steps: ['1', '2'] });
  const hit = organ.findRecipe(m, 'telegramda kanal yaratishni');
  assert.ok(hit, 'topilmadi');
  assert.strictEqual(hit.steps.length, 2);
});

T('boshqa ish xotiradan chiqmaydi', () => {
  const m = organ.addRecipe({}, { task: 'Telegramda kanal yaratish', steps: ['1'] });
  assert.strictEqual(organ.findRecipe(m, 'Premiere‘da ketma-ketlik yaratish'), null);
});

console.log('\norgan — o‘rganish yo‘li');

const fakeSearch = (results) => async () => ({ ok: true, results });
const fakeAsk = (steps) => async () => ({ steps, confidence: 0.8 });
const RES = [{ title: 'How to enable proxies', snippet: 'File > Project Settings > Ingest Settings', url: 'https://helpx.adobe.com/x' }];

T('xotirada bor bo‘lsa internetga CHIQMAYDI', async () => {
  let searched = false;
  const m = organ.addRecipe({}, { task: 'proksi yoqish', steps: ['bor'] });
  const r = await organ.learnHow({
    task: 'proksini yoqish', mem: m,
    search: async () => { searched = true; return { ok: true, results: RES }; },
    ask: fakeAsk(['yangi']),
  });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.from, 'xotira');
  assert.strictEqual(searched, false, 'xotirada bor edi, baribir qidirdi');
  assert.deepStrictEqual(r.steps, ['bor']);
});

T('fresh: true bo‘lsa qaytadan o‘rganadi', async () => {
  const m = organ.addRecipe({}, { task: 'proksi yoqish', steps: ['bor'] });
  const r = await organ.learnHow({ task: 'proksi yoqish', mem: m, fresh: true, search: fakeSearch(RES), ask: fakeAsk(['yangi']) });
  assert.strictEqual(r.from, 'internet');
  assert.deepStrictEqual(r.steps, ['yangi']);
});

T('xotirada yo‘q bo‘lsa internetdan o‘rganadi', async () => {
  const r = await organ.learnHow({ task: 'Premiere Pro‘da proksi yoqish', app: 'Premiere Pro', mem: {}, search: fakeSearch(RES), ask: fakeAsk(['File › Project Settings', 'Ingest']) });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.from, 'internet');
  assert.strictEqual(r.steps.length, 2);
  assert.ok(r.source.includes('adobe'), 'manba yo‘q');
});

T('birinchi so‘rov bo‘sh bo‘lsa keyingisi sinaladi', async () => {
  const qs = [];
  const r = await organ.learnHow({
    task: 'kanal yaratish', mem: {},
    search: async ({ query }) => { qs.push(query); return qs.length < 2 ? { ok: false, results: [] } : { ok: true, results: RES }; },
    ask: fakeAsk(['bitta qadam']),
  });
  assert.strictEqual(r.ok, true);
  assert.ok(qs.length >= 2, 'ikkinchi so‘rov qilinmadi');
});

T('internet javob bermasa YOLG‘ON qadam qaytmaydi', async () => {
  const r = await organ.learnHow({ task: 'nimadir', mem: {}, search: async () => ({ ok: false, results: [] }), ask: fakeAsk(['to‘qima']) });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.steps.length, 0);
  assert.ok(/to‘qima|so‘ra/.test(r.note || ''), 'izoh yo‘q: ' + r.note);
});

T('model qadam bera olmasa ham yolg‘on yo‘q', async () => {
  const r = await organ.learnHow({ task: 'nimadir', mem: {}, search: fakeSearch(RES), ask: async () => ({ steps: [] }) });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.steps.length, 0);
});

T('model yiqilsa ish yiqilmaydi', async () => {
  const r = await organ.learnHow({ task: 'nimadir', mem: {}, search: fakeSearch(RES), ask: async () => { throw new Error('429'); } });
  assert.strictEqual(r.ok, false);
});

T('qidiruv yiqilsa ish yiqilmaydi', async () => {
  const r = await organ.learnHow({ task: 'nimadir', mem: {}, search: async () => { throw new Error('tarmoq'); }, ask: fakeAsk(['a']) });
  assert.strictEqual(r.ok, false);
});

T('vazifa aytilmasa aniq javob', async () => {
  const r = await organ.learnHow({ task: '   ', mem: {} });
  assert.strictEqual(r.ok, false);
});

T('qidiruv so‘rovida dastur nomi bor', () => {
  const q = organ.buildQueries('proksi yoqish', { app: 'Premiere Pro' });
  assert.ok(q[0].includes('Premiere Pro'));
  assert.ok(q.some(x => /^how to/.test(x)), 'inglizcha so‘rov yo‘q');
});

T('modelga beriladigan matnda "o‘zingdan to‘qima" qoidasi bor', () => {
  const p = organ.condensePrompt('ish', RES, { app: 'Premiere' });
  assert.ok(/to‘qima/.test(p));
  assert.ok(/macOS/.test(p), 'macOS qoidasi yo‘q');
  assert.ok(p.includes('helpx.adobe.com'), 'natijalar qo‘shilmagan');
});

console.log('\norgan — xotira modeli va sinxron');

T('memory.normalize retseptlarni saqlaydi', () => {
  const m = memory.normalize({ recipes: [{ task: 'A', steps: ['1', '2'] }] });
  assert.strictEqual(m.recipes.length, 1);
  assert.strictEqual(m.recipes[0].uses, 1);
});

T('buzuq yozuv tashlanadi', () => {
  const m = memory.normalize({ recipes: [{ task: '', steps: ['1'] }, { task: 'B', steps: [] }, null] });
  assert.strictEqual(m.recipes.length, 0);
});

T('sinxronda boshqa kompyuterda o‘rganilgani ham qo‘shiladi', () => {
  const a = memory.normalize({ recipes: [{ key: 'k1', task: 'A', steps: ['1'], at: '2026-01-01' }] });
  const b = memory.normalize({ recipes: [{ key: 'k2', task: 'B', steps: ['2'], at: '2026-01-02' }] });
  const out = memory.mergeImport(a, b);
  assert.strictEqual(out.recipes.length, 2);
});

T('sinxronda yangi sana yutadi', () => {
  const a = memory.normalize({ recipes: [{ key: 'k1', task: 'eski', steps: ['1'], at: '2026-01-01' }] });
  const b = memory.normalize({ recipes: [{ key: 'k1', task: 'yangi', steps: ['1', '2'], at: '2026-06-01' }] });
  const out = memory.mergeImport(a, b);
  assert.strictEqual(out.recipes.length, 1);
  assert.strictEqual(out.recipes[0].steps.length, 2);
});

T('promptda o‘rganilganlar ko‘rinadi', () => {
  const m = organ.addRecipe({}, { task: 'Telegramda kanal yaratish', app: 'Telegram', steps: ['1', '2'] });
  const b = organ.recipeBlock(m);
  assert.ok(b.includes('Telegramda kanal yaratish'));
  assert.ok(/learn_how/.test(b), 'vosita nomi aytilmagan');
});

T('xotira bo‘sh bo‘lsa blok ham bo‘sh', () => {
  assert.strictEqual(organ.recipeBlock({}), '');
});

t('qidiruv ishlamasa modelning o‘z qidiruvi zaxira bo‘ladi (1.17.0)', async () => {
  let groundCalls = 0, snipLen = 0;
  const r = await organ.learnHow({
    task: 'premiere’da proksi yoqish',
    app: 'Premiere Pro',
    mem: { recipes: [] },
    // DuckDuckGo bloklangan / limit — hech narsa qaytmadi.
    search: async () => ({ ok: false, results: [], note: 'tarmoq xatosi' }),
    ground: async (o) => {
      groundCalls++;
      assert.ok(o.query && o.task, 'ground ga vazifa berilmadi');
      return { text: 'Premiere Pro: File > Project Settings > Ingest Settings. '.repeat(40),
        sources: ['https://helpx.adobe.com/premiere-pro/using/ingest.html'] };
    },
    ask: async ({ prompt }) => {
      // Model qidiruvining uzun javobi 400 belgida kesilmasligi kerak.
      snipLen = prompt.length;
      return { steps: ['File › Project Settings › Ingest Settings ni och', 'Proxy ni yoq'] };
    },
  });
  assert.strictEqual(groundCalls, 1, 'zaxira yo‘l chaqirilmadi');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.via, 'model qidiruvi');
  assert.ok(r.source.startsWith('https://helpx.adobe.com'), 'manba saqlanmadi');
  assert.ok(snipLen > 1200, 'uzun javob 400 belgida kesilgan');
});

t('manbasiz javob TAXMIN — qabul qilinmaydi', async () => {
  const r = await organ.learnHow({
    task: 'premiere’da proksi yoqish',
    mem: { recipes: [] },
    search: async () => ({ ok: false, results: [] }),
    // Model o'z xotirasidan gapirdi: havola yo'q.
    ground: async () => ({ text: 'Menyudan Proxy ni yoqing', sources: [] }),
    ask: async () => ({ steps: ['bu qadam ishlatilmasligi kerak'] }),
  });
  assert.strictEqual(r.ok, false, 'manbasiz javob qabul qilindi');
  assert.deepStrictEqual(r.steps, []);
});

t('ground yiqilsa ilova ham yiqilmaydi', async () => {
  const r = await organ.learnHow({
    task: 'premiere’da proksi yoqish',
    mem: { recipes: [] },
    search: async () => ({ ok: false, results: [] }),
    ground: async () => { throw new Error('429'); },
    ask: async () => ({ steps: ['a'] }),
  });
  assert.strictEqual(r.ok, false);
  assert.ok(/to‘qima/.test(r.note), 'sabab aytilmadi');
});

t('manba havolalari grounding metadata’dan ajratiladi', () => {
  const { groundSources } = require('../lib/gemini');
  const got = groundSources({ candidates: [{ groundingMetadata: {
    groundingChunks: [{ web: { uri: 'https://a.com/1' } }, { web: { url: 'https://b.com' } },
      { web: { uri: 'https://a.com/1' } }, { retrievedContext: { uri: 'gs://x' } }],
    groundingAttributions: [{ web: { uri: 'https://c.com' } }],
  } }] });
  assert.deepStrictEqual(got, ['https://a.com/1', 'https://b.com', 'https://c.com']);
  assert.deepStrictEqual(groundSources({}), []);
  assert.deepStrictEqual(groundSources({ candidates: [{}] }), []);
});

chain.then(() => new Promise(r => setTimeout(r, 30))).then(() => {
  console.log(`\n${pass} ok, ${fail} fail`);
  process.exit(fail ? 1 : 0);
});
