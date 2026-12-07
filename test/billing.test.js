// "It does not work" after buying credit: Google answered HTTP 402 "prepayment credits are
// depleted" on every real call, while the key test (model listing, free) said OK and the
// reason was cut off in a six-second toast. These pin the fix.
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); console.log('  ok   ' + name); pass++; }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + (e.message || e)); fail++; }
}

const DEPLETED = 'Your prepayment credits are depleted. Please go to AI Studio at https://ai.studio/projects to manage your project and billing. Learn more at https://ai.google.dev/gemini-api/docs/billing#prepay.';

// A fake Gemini: lists models happily, refuses every generate with 402.
function fakeGemini({ generateStatus = 402, message = DEPLETED } = {}) {
  const srv = http.createServer((req, res) => {
    if (req.method === 'GET' && /\/models\?/.test(req.url)) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }] }));
      return;
    }
    if (/:generateContent/.test(req.url)) {
      res.statusCode = generateStatus;
      res.setHeader('Content-Type', 'application/json');
      if (generateStatus === 200) res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }));
      else res.end(JSON.stringify({ error: { code: generateStatus, message, status: 'FAILED_PRECONDITION' } }));
      return;
    }
    res.statusCode = 404; res.end('{}');
  });
  return new Promise(resolve => srv.listen(0, '127.0.0.1', () => resolve({ srv, base: `http://127.0.0.1:${srv.address().port}/v1beta` })));
}

// lib/gemini.js hard-codes BASE; load a copy pointed at the fake.
function geminiAt(base) {
  const src = read('lib/gemini.js');
  const patched = src.replace(/const BASE = [^\n]+/, `const BASE = ${JSON.stringify(base)};`);
  assert.notStrictEqual(patched, src, 'BASE topilmadi');
  const tmp = path.join(__dirname, '..', 'lib', '.gemini-test-tmp.js');
  fs.writeFileSync(tmp, patched);
  try { delete require.cache[require.resolve(tmp)]; return require(tmp); }
  finally { fs.unlinkSync(tmp); }
}

(async () => {
  console.log('lib/gemini.js');
  const gemini = require('../lib/gemini');
  await test('402 / depleted credits is explained in Uzbek, with where to pay', () => {
    const why = gemini.explainError(402, `HTTP 402: ${DEPLETED}`);
    assert.ok(/kredit yo‘q/.test(why) && /ai\.studio\/projects/.test(why) && /loyiha/.test(why), why);
  });
  await test('a bad key and a quota hit get their own explanations; other errors none', () => {
    assert.ok(/kalit/i.test(gemini.explainError(400, 'HTTP 400: API key not valid. Please pass a valid API key.')));
    assert.ok(/limit/i.test(gemini.explainError(429, 'HTTP 429: Resource has been exhausted (e.g. check quota).')));
    assert.strictEqual(gemini.explainError(500, 'HTTP 500: Internal error'), null);
    assert.strictEqual(gemini.explainError(404, 'HTTP 404: models/x is not found'), null);
  });

  console.log('\nkey test against a fake Gemini that has no credit');
  const { srv, base } = await fakeGemini();
  try {
    const g = geminiAt(base);
    await test('listModels alone still succeeds (that was the trap)', async () => {
      const m = await g.listModels('k'); assert.strictEqual(m.length, 1);
    });
    await test('testKey makes a real call and reports the credit problem', async () => {
      await assert.rejects(() => g.testKey('k'), (e) => /kredit yo‘q/.test(e.message) && /402/.test(e.message));
    });
    await test('generate carries the explanation in front of Google\'s own text', async () => {
      await assert.rejects(() => g.generate({ apiKey: 'k', model: 'gemini-2.5-flash', body: { contents: [] }, fallbacks: [] }),
        (e) => e.message.startsWith('Gemini hisobida kredit yo‘q') && e.message.includes('prepayment credits are depleted'));
    });
  } finally { srv.close(); }
  const ok = await fakeGemini({ generateStatus: 200 });
  try {
    const g = geminiAt(ok.base);
    await test('testKey passes when a real call works', async () => {
      const r = await g.testKey('k'); assert.strictEqual(r.count, 1);
    });
  } finally { ok.srv.close(); }

  console.log('\nmain.js');
  await test('the Tekshirish button runs the real test, not the free listing', () => {
    const m = read('main.js');
    const i = m.indexOf("ipcMain.handle('gemini:testKey'");
    const b = m.slice(i, m.indexOf('});', i));
    assert.ok(/gemini\.testKey\(apiKey\)/.test(b) && !/listModels/.test(b), b);
  });

  console.log('\nrenderer');
  const eng = require('../renderer/engines.js');
  await test('engines.js explains the same three cases the same way', () => {
    assert.strictEqual(eng.explainGemini(DEPLETED).kind, 'billing');
    assert.strictEqual(eng.explainGemini('Gemini hisobida kredit yo‘q — … (HTTP 402: …)').kind, 'billing');
    assert.strictEqual(eng.explainGemini('API key not valid. Please pass a valid API key.').kind, 'key');
    assert.strictEqual(eng.explainGemini('Resource has been exhausted (e.g. check quota).').kind, 'quota');
    assert.strictEqual(eng.explainGemini('kod 1006'), null);
    assert.strictEqual(eng.explainGemini(''), null);
    assert.strictEqual(eng.explainGemini(DEPLETED).text, gemini.explainError(402, DEPLETED), 'ikki nusxa farq qiladi');
  });
  await test('Live: a billing close does not reconnect three times and then fall back', () => {
    const src = read('renderer/engines.js');
    const i = src.indexOf('async onClose(ws, ev)');
    const b = src.slice(i, src.indexOf('idleStatus()', i));
    const whyAt = b.indexOf('explainGemini(reason)'), reconnectAt = b.indexOf('this.reconnects < 3'), fallbackAt = b.indexOf('onLiveUnavailable');
    assert.ok(whyAt > 0 && whyAt < reconnectAt && whyAt < fallbackAt, 'tekshiruv qayta ulanishdan oldin bo‘lishi kerak');
    assert.ok(/onAccountProblem/.test(b));
  });
  await test('Live: a quota close still falls back to the backup engine', () => {
    const src = read('renderer/engines.js');
    const i = src.indexOf('async onClose(ws, ev)');
    const b = src.slice(i, src.indexOf('idleStatus()', i));
    assert.ok(/why\.kind !== 'quota'/.test(b) && /quota\|exceeded\|resource_exhausted/.test(b));
  });
  await test('backup / claude-voice: a failed turn with a money problem ends the session with the cause', () => {
    const src = read('renderer/engines.js');
    const i = src.indexOf('class BackupSession');
    const b = src.slice(i);
    assert.ok(/fail\(error\)/.test(b) && /onAccountProblem\(why, error\)/.test(b));
    assert.ok((b.match(/this\.fail\(r\.error\)/g) || []).length === 2, 'process va sendTypedText ikkalasi');
  });
  await test('app.js: the cause lands in the status line and in the key status in Settings', () => {
    const src = read('renderer/app.js');
    const i = src.indexOf('async function accountProblem');
    const b = src.slice(i, src.indexOf('\n  }\n', i));
    assert.ok(/endSession\(\{ silent: true \}\)/.test(b) && /setStatus\(head, why\.text\)/.test(b) && /openPanel\('settingsPanel'\)/.test(b) && /showKeyStatus/.test(b), b);
    assert.ok(/onAccountProblem: \(why, raw\) => accountProblem\(why, raw\)/.test(src));
    const j = src.indexOf('async function startBackupFallback');
    const fb = src.slice(j, j + 400);
    assert.ok(/explainGemini\(reason\)/.test(fb) && /return accountProblem/.test(fb), 'fallback billing holatida zaxiraga o‘tmasligi kerak');
  });
  await test('app.js: the key status offers the billing page when credit is the problem', () => {
    const src = read('renderer/app.js');
    const i = src.indexOf('function showKeyStatus');
    const b = src.slice(i, src.indexOf('\n  }\n', i));
    assert.ok(/ai\.studio\/projects/.test(b) && /openExternal/.test(b) && /createElement\('a'\)/.test(b), b);
    assert.ok(!/innerHTML/.test(b), 'xato matni HTML sifatida kiritilmasin');
  });

  console.log(`\n${pass} ok, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
