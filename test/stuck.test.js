// Qotib qolishdan himoya: bir xil qadamni takrorlash ("tugma bosyapti…" da osilib qolish),
// ketma-ket xatolar, vosita taymauti va foydalanuvchi bekor qilishi. Tarmoqsiz (stub server).
const assert = require('assert');
const http = require('http');
const claude = require('../lib/claude');
const acts = require('../lib/mac-actions');

let pass = 0, fail = 0;
const queue = [];
function t(name, fn) { queue.push([name, fn]); }
async function run() {
  for (const [name, fn] of queue) {
    try { await fn(); console.log('  ok   ' + name); pass++; }
    catch (e) { console.log('  FAIL ' + name + '\n       ' + (e && e.message)); fail++; }
  }
}

console.log('lib/claude.js — LoopGuard');

const ok = (r = {}) => ({ ok: true, result: r });
const bad = (e = 'xato') => ({ ok: false, error: e });

t('bir xil qadam xato bersa — uchinchisi bajarilmaydi', () => {
  const g = new claude.LoopGuard();
  const a = { x: 10, y: 20 };
  assert.strictEqual(g.before('click', a), null);
  g.after('click', a, bad('element topilmadi'));
  assert.strictEqual(g.before('click', a), null);
  g.after('click', a, bad('element topilmadi'));
  const blocked = g.before('click', a);
  assert.ok(blocked, 'uchinchisini rad etishi kerak');
  assert.ok(/BOSHQA yo‘l/.test(blocked.message));
});

t('natija o‘zgarmasa — takror rad etiladi, argument o‘zgarsa ruxsat', () => {
  const g = new claude.LoopGuard();
  for (let i = 0; i < 2; i++) { assert.strictEqual(g.before('click', { x: 1, y: 2 }), null); g.after('click', { x: 1, y: 2 }, ok({ clicked: true })); }
  assert.ok(g.before('click', { x: 1, y: 2 }), 'bir xil natija 3-marta');
  assert.strictEqual(g.before('click', { x: 5, y: 2 }), null, 'boshqa koordinata — boshqa qadam');
});

t('natija o‘zgarib tursa (varaqlash, kutish) — to‘sqinlik qilinmaydi', () => {
  const g = new claude.LoopGuard();
  for (let i = 0; i < 6; i++) {
    assert.strictEqual(g.before('scroll', { direction: 'down' }), null, i + '-varaqlash');
    g.after('scroll', { direction: 'down' }, ok({ top: i * 100 }));
  }
});

t('wait va say_progress hech qachon rad etilmaydi', () => {
  const g = new claude.LoopGuard();
  for (let i = 0; i < 6; i++) { assert.strictEqual(g.before('wait', { seconds: 1 }), null); g.after('wait', { seconds: 1 }, ok({ waited: 1 })); }
  assert.strictEqual(g.before('say_progress', { text: 'x' }), null);
});

t('ketma-ket 6 xato — ogohlantirish, 10 xato — to‘xtatish', () => {
  const g = new claude.LoopGuard();
  let advice = '';
  for (let i = 0; i < 6; i++) advice = g.after('find_on_screen', { query: 'q' + i }, bad('topilmadi'));
  assert.ok(/boshqa usul/i.test(advice), 'oltinchi xatoda maslahat');
  assert.strictEqual(g.stop, false);
  for (let i = 6; i < 10; i++) g.after('find_on_screen', { query: 'q' + i }, bad('topilmadi'));
  assert.strictEqual(g.stop, true);
});

t('muvaffaqiyat xatolar qatorini uzadi', () => {
  const g = new claude.LoopGuard();
  for (let i = 0; i < 5; i++) g.after('a', { i }, bad());
  g.after('b', {}, ok());
  for (let i = 0; i < 5; i++) g.after('c', { i }, bad());
  assert.strictEqual(g.stop, false);
});

t('uchta rad etishdan keyin stop yoqiladi', () => {
  const g = new claude.LoopGuard();
  const a = { x: 1 };
  g.after('click', a, bad()); g.after('click', a, bad());
  g.before('click', a); g.before('click', a);
  assert.strictEqual(g.stop, false);
  const last = g.before('click', a);
  assert.strictEqual(g.stop, true);
  assert.ok(/oxirgi ogohlantirish/.test(last.message));
});

t('argumentlar tartibi signaturaga ta’sir qilmaydi', () => {
  assert.strictEqual(claude.LoopGuard.sig('click', { x: 1, y: 2 }), claude.LoopGuard.sig('click', { y: 2, x: 1 }));
});

console.log('\nlib/claude.js — agent sikli: qotish, bekor qilish, taymaut');

let server, scripted = [], seen = [];
t('setup: stub Claude', async () => {
  server = http.createServer((req, res) => {
    let b = ''; req.on('data', c => b += c);
    req.on('end', () => {
      seen.push(JSON.parse(b || '{}'));
      const next = scripted.shift() || { content: [{ type: 'text', text: 'Tugatmadim: tugma topilmadi.' }], stop_reason: 'end_turn' };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(next));
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const real = global.fetch;
  global.fetch = (u, i) => real(String(u).replace('https://api.anthropic.com/v1', `http://127.0.0.1:${port}/v1`), i);
});

const toolUse = (id, name, input) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] });

t('bir xil bosishni cheksiz takrorlagan agent to‘xtatiladi va ochiq javob beradi', async () => {
  // 2 ta bajarilgan + 3 ta rad etilgan chaqiruv, so'ng yakuniy matn.
  scripted = Array.from({ length: 8 }, (_, i) => toolUse('c' + i, 'click', { x: 100, y: 200 }))
    .slice(0, 5).concat([{ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Tugatmadim: tugma topilmadi.' }] }]);
  seen = [];
  let executed = 0;
  const r = await claude.chatAgent({
    apiKey: 'k', messages: [{ role: 'user', content: 'tugmani bos' }], tools: acts.TOOLS,
    maxRounds: 40, onTool: async () => { executed++; return ok({ clicked: true }); },
  });
  assert.strictEqual(executed, 2, 'faqat 2 marta bajarilishi kerak, bajarildi: ' + executed);
  assert.strictEqual(r.stoppedEarly, 'takror');
  assert.ok(r.reply && /Tugatmadim/.test(r.reply), 'yakuniy javob modeldan keladi');
  // yakuniy so‘rovdan oldin har tool_use ga tool_result bor — API 400 bermasligi uchun
  const last = seen[seen.length - 1];
  const prev = last.messages[last.messages.length - 2];
  assert.ok(Array.isArray(prev.content) && prev.content.every(b => b.type === 'tool_result'), 'osilib qolgan tool_use yo‘q');
  const lastRes = prev.content[prev.content.length - 1];
  assert.strictEqual(lastRes.is_error, true);
  assert.ok(/BOSHQA yo‘l|oxirgi ogohlantirish/.test(lastRes.content));
});

t('model rad etishdan keyin boshqa yo‘l tutsa — ish davom etadi', async () => {
  scripted = [
    toolUse('a1', 'click', { x: 1, y: 1 }), toolUse('a2', 'click', { x: 1, y: 1 }), toolUse('a3', 'click', { x: 1, y: 1 }),
    toolUse('a4', 'press_keys', { keys: 'enter' }),
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Bajarildi.' }] },
  ];
  const calls = [];
  const r = await claude.chatAgent({
    apiKey: 'k', messages: [{ role: 'user', content: 'x' }], tools: acts.TOOLS, maxRounds: 20,
    onTool: async (n, a) => { calls.push(n); return ok({ done: true }); },
  });
  assert.deepStrictEqual(calls, ['click', 'click', 'press_keys']);
  assert.strictEqual(r.reply, 'Bajarildi.');
  assert.ok(!r.stoppedEarly);
});

t('foydalanuvchi bekor qilsa — keyingi vosita bajarilmaydi, model chaqirilmaydi', async () => {
  scripted = [
    toolUse('b1', 'whats_open', {}),
    { stop_reason: 'tool_use', content: [
      { type: 'tool_use', id: 'b2', name: 'open_app', input: { app: 'A' } },
      { type: 'tool_use', id: 'b3', name: 'open_app', input: { app: 'B' } }] },
    toolUse('b4', 'click', { x: 1, y: 2 }),
  ];
  seen = [];
  let stop = false, n = 0;
  const r = await claude.chatAgent({
    apiKey: 'k', messages: [{ role: 'user', content: 'x' }], tools: acts.TOOLS, maxRounds: 20,
    shouldStop: () => stop,
    onTool: async (name) => { n++; if (name === 'open_app') stop = true; return ok({ n }); },
  });
  assert.strictEqual(n, 2, 'whats_open va birinchi open_app, keyin to‘xtash; bajarildi: ' + n);
  assert.strictEqual(r.stoppedEarly, 'bekor');
  assert.ok(/^To‘xtatdim/.test(r.reply), r.reply);
  assert.strictEqual(seen.length, 2, 'bekor qilingandan keyin modelga qayta murojaat yo‘q');
});

t('osilgan vosita taymautdan keyin xato sifatida qaytadi, sikl davom etadi', async () => {
  scripted = [
    toolUse('t1', 'open_app', { app: 'Osilgan' }),
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Ochilmadi, boshqa yo‘l tutaman.' }] },
  ];
  seen = [];
  const r = await claude.chatAgent({
    apiKey: 'k', messages: [{ role: 'user', content: 'x' }], tools: acts.TOOLS, maxRounds: 5,
    toolTimeout: () => 60,
    onTool: () => new Promise(() => {}),         // hech qachon tugamaydi
  });
  const blk = seen[1].messages[2].content[0];
  assert.strictEqual(blk.is_error, true);
  assert.ok(/javob bermadi/.test(blk.content), blk.content);
  assert.ok(/boshqa yo‘l/.test(r.reply));
});

t('Adobe vositalari uzoqroq taymaut oladi', () => {
  // Premiere ochilishi 1–2 daqiqa (adobe_do o‘zi kutadi): umumiy 90 soniya bilan kesib tashlanmasin.
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'lib', 'claude.js'), 'utf8');
  assert.ok(/adobe_\|premiere_/.test(src) && /20 \* 60000/.test(src));
});

t('teardown', async () => { await new Promise(r => server.close(r)); });

run().then(() => {
  console.log(`\n${pass} ok, ${fail} fail`);
  process.exit(fail ? 1 : 0);
});
