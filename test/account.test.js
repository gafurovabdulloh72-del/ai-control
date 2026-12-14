// lib/account.js — haqiqiy API handlerlari ustida (lokal http server), Electron'siz.
// Yugurish: node test/account.test.js
'use strict';
const assert = require('assert');
const http = require('http');

process.env.ADMIN_PAROL = 'test-admin';
process.env.TOKEN_SIR = 'test-sir-2';

const account = require('../lib/account');
const memoryLib = require('../lib/memory');
const claude = require('../lib/claude');

// Haqiqiy serverless handlerlar lokal http ustida — Vercel'dagi bilan bir xil kod.
const handlers = {
  register: require('../api/register'),
  login: require('../api/login'),
  me: require('../api/me'),
  memory: require('../api/memory'),
  cmd: require('../api/cmd'),
  activity: require('../api/activity'),
  version: require('../api/version'),
};

let passed = 0, failed = 0;
function ok(name, fn) {
  return Promise.resolve().then(fn).then(
    () => { passed++; },
    (e) => { failed++; console.error(`XATO: ${name}\n  ${e.stack || e.message}`); }
  );
}

const server = http.createServer((req, res) => {
  const name = req.url.replace(/^\/api\//, '').split('?')[0];
  // Soxta Gemini passthrough: kunlik limit va tokenni tekshiradi.
  if (name === 'gemini') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      if (!/^Bearer .+/.test(req.headers.authorization || '')) {
        res.writeHead(401, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ error: { message: 'Kirish kerak' } }));
      }
      const b = JSON.parse(body);
      if (b.model === 'limit-model') {
        res.writeHead(429, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ error: { message: 'kunlik_limit: bugungi bepul limit tugadi' } }));
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'gemini-tayyor ' + b.model }] } }] }));
    });
    return;
  }
  // Soxta Claude passthrough — tarmoqqa chiqmasdan Anthropic javobini taqlid qiladi.
  if (name === 'claude') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      if (!/^Bearer .+/.test(req.headers.authorization || '')) {
        res.writeHead(401, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ error: { message: 'Kirish kerak' } }));
      }
      const b = JSON.parse(body);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        model: b.model, stop_reason: 'end_turn',
        content: [{ type: 'text', text: 'tayyor' }],
        usage: { input_tokens: 5, output_tokens: 2 },
      }));
    });
    return;
  }
  const h = handlers[name];
  if (!h) { res.writeHead(404); return res.end('{"error":"yo‘q"}'); }
  h(req, res);
});

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const s = { serverUrl: `http://127.0.0.1:${server.address().port}` };
  let token = '';

  await ok('ro‘yxat + qurilma bilan kirish', async () => {
    await account.register(s, { name: 'Abdulloh', email: 'a@misol.uz', parol: 'parol123' });
    const r = await account.login(s, { email: 'a@misol.uz', parol: 'parol123', deviceName: 'MacBook', platform: 'mac' });
    assert.ok(r.token);
    assert.strictEqual(r.device.platform, 'mac');
    token = r.token;
  });

  await ok('qurilma limiti xatosi code bilan keladi', async () => {
    await account.login(s, { email: 'a@misol.uz', parol: 'parol123', deviceName: 'iMac', platform: 'mac' });
    try {
      await account.login(s, { email: 'a@misol.uz', parol: 'parol123', deviceName: 'Uchinchi', platform: 'win' });
      assert.fail('limit ishlamadi');
    } catch (e) {
      assert.strictEqual(e.code, 'qurilma_limiti');
      assert.ok(Array.isArray(e.devices) && e.devices.length === 2);
    }
  });

  await ok('xotira sinxroni: push -> konflikt -> merge', async () => {
    const mem1 = memoryLib.empty();
    mem1.facts.push(memoryLib.makeFact('Birinchi qurilmadan fakt'));
    const r1 = await account.syncMemory(s, token, mem1, 0, (a, b) => memoryLib.mergeImport(a, b));
    assert.ok(r1.version >= 1);

    // Boshqa qurilma eski versiya bilan yozmoqchi — konflikt, merge, hech narsa yo'qolmaydi.
    const mem2 = memoryLib.empty();
    mem2.facts.push(memoryLib.makeFact('Ikkinchi qurilmadan fakt'));
    const r2 = await account.syncMemory(s, token, mem2, 0, (a, b) => memoryLib.mergeImport(a, b));
    assert.ok(r2.version > r1.version);
    const matnlar = r2.memory.facts.map(f => f.text);
    assert.ok(matnlar.includes('Birinchi qurilmadan fakt'), 'birinchi fakt yo‘qoldi');
    assert.ok(matnlar.includes('Ikkinchi qurilmadan fakt'), 'ikkinchi fakt yo‘qoldi');
  });

  await ok('buyruq: panel -> poll -> natija', async () => {
    await account.api(s.serverUrl, 'cmd', { method: 'POST', token, body: { text: 'sinov ishi' } });
    const cmd = await account.pollCmd(s, token);
    assert.ok(cmd && cmd.text === 'sinov ishi');
    await account.cmdResult(s, token, cmd.id, true, 'bo‘ldi');
    const bosh = await account.pollCmd(s, token);
    assert.strictEqual(bosh, null);
  });

  await ok('faoliyat yuboriladi', async () => {
    const r = await account.sendActivity(s, token, 'suhbat', 'Sinov xulosasi');
    assert.ok(r.ok);
  });

  await ok('versiya solishtirish', () => {
    assert.strictEqual(account.newerVersion('1.12.1', '1.12.2'), true);
    assert.strictEqual(account.newerVersion('1.12.1', '1.13.0'), true);
    assert.strictEqual(account.newerVersion('1.12.1', '2.0.0'), true);
    assert.strictEqual(account.newerVersion('1.12.1', '1.12.1'), false);
    assert.strictEqual(account.newerVersion('1.12.1', '1.12.0'), false);
    assert.strictEqual(account.newerVersion('2.0.0', '1.99.99'), false);
  });

  await ok('yangilanish tekshiruvi (releases.json dagi eng yangi mac versiyasi)', async () => {
    const mac = require('../api/_lib/releases.json').mac;   // release.sh o‘zi yangilaydi
    const r1 = await account.checkUpdate(s, '1.0.0', 'darwin');
    const yangi = r1.update;
    assert.ok(yangi && yangi.version === mac.version, JSON.stringify(r1));
    // url nisbiy bo‘lsa serverga ulanadi, mutlaq (masalan GitHub Releases) bo‘lsa o‘z holicha qoladi (1.38.0)
    assert.ok(/^https?:\/\//.test(yangi.url), 'url to‘liq emas: ' + yangi.url);
    if (!/^https?:/.test(mac.url)) assert.ok(yangi.url.startsWith(s.serverUrl), 'nisbiy url to‘liqqa aylanmadi: ' + yangi.url);
    const r2 = await account.checkUpdate(s, mac.version, 'darwin');
    assert.strictEqual(r2.update, null);
    // shellMin: server bermasa 0, bersa son (1.38.0 — Electron qobiq eskirish tekshiruvi)
    assert.strictEqual(typeof r2.shellMin, 'number');
  });

  await ok('proxyKey va claudeKeyFor', () => {
    assert.strictEqual(account.proxyKey({}), '');
    const st = { serverUrl: s.serverUrl, accountToken: 'tok123' };
    assert.strictEqual(account.proxyKey(st), `proxy|${s.serverUrl}|tok123`);
    assert.strictEqual(account.claudeKeyFor({ claudeKey: 'sk-x', ...st }), 'sk-x');
    assert.strictEqual(account.claudeKeyFor(st), `proxy|${s.serverUrl}|tok123`);
    assert.ok(claude.isProxyKey(account.proxyKey(st)));
  });

  await ok('claude.js proxy kalit bilan server orqali gaplashadi', async () => {
    const r = await claude.testKey(`proxy|${s.serverUrl}|${token}`);
    assert.strictEqual(r.text, 'tayyor');
  });

  await ok('proxy rejimda listModels bilingan ro‘yxatni beradi', async () => {
    const models = await claude.listModels(`proxy|${s.serverUrl}|${token}`);
    assert.ok(models.includes('claude-sonnet-5-5'));
  });

  await ok('geminiKeyFor: o‘z kaliti birinchi, bo‘lmasa akkaunt proxy', async () => {
    assert.strictEqual(account.geminiKeyFor({ apiKey: 'AIza1', accountToken: 't' }), 'AIza1');
    assert.strictEqual(account.geminiKeyFor({ accountToken: 't', serverUrl: 'http://x' }), 'proxy|http://x|t');
    assert.strictEqual(account.geminiKeyFor({}), '');
  });

  await ok('gemini.generate proxy kalit bilan server orqali ishlaydi', async () => {
    const gemini = require('../lib/gemini');
    const r = await gemini.generate({ apiKey: `proxy|${s.serverUrl}|${token}`, model: 'm1', body: { contents: [] }, fallbacks: [] });
    assert.ok(/gemini-tayyor m1/.test(gemini.textOf(r.data)));
  });

  await ok('gemini proxy: kunlik limit tushunarli xato beradi', async () => {
    const gemini = require('../lib/gemini');
    try {
      await gemini.generate({ apiKey: `proxy|${s.serverUrl}|${token}`, model: 'limit-model', body: { contents: [] }, fallbacks: [] });
      assert.fail('xato kutilgan edi');
    } catch (e) {
      assert.ok(/limit/i.test(e.message), e.message);
    }
  });

  server.close();
  console.log(`account: ${passed} o‘tdi, ${failed} yiqildi`);
  process.exit(failed ? 1 : 0);
})();
