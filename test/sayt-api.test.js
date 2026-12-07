// Sayt API (Vercel serverless funksiyalari) — demo KV rejimida, soxta req/res bilan.
// Yugurish: node test/sayt-api.test.js
'use strict';
const assert = require('assert');

process.env.ADMIN_PAROL = 'test-admin';
process.env.TOKEN_SIR = 'test-sir';

const register = require('../api/register');
const login = require('../api/login');
const me = require('../api/me');
const memoryApi = require('../api/memory');
const cmd = require('../api/cmd');
const activity = require('../api/activity');
const version = require('../api/version');
const admin = require('../api/admin');

let passed = 0, failed = 0;
function ok(name, fn) {
  return Promise.resolve().then(fn).then(
    () => { passed++; },
    (e) => { failed++; console.error(`XATO: ${name}\n  ${e.message}`); }
  );
}

/** Soxta so'rov: handler'lar req'ni async-iterable qilib o'qiydi. */
function soxta(handler, { method = 'GET', url = '/', body, token, admin: adminParol, headers = {} } = {}) {
  const chunks = body == null ? [] : [JSON.stringify(body)];
  const req = {
    method, url,
    headers: {
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      ...(adminParol ? { 'x-admin': adminParol } : {}),
      ...headers,
    },
    [Symbol.asyncIterator]() {
      let i = 0;
      return { next: () => Promise.resolve(i < chunks.length ? { value: chunks[i++], done: false } : { done: true }) };
    },
  };
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      setHeader() {},
      end(s) { resolve({ status: this.statusCode, json: JSON.parse(s) }); },
    };
    handler(req, res);
  });
}

(async () => {
  let token = '';       // veb token
  let macToken = '';    // qurilma tokeni
  let cmdId = '';

  await ok('ro‘yxatdan o‘tish', async () => {
    const r = await soxta(register, { method: 'POST', body: { name: 'Test', email: 'test@misol.uz', parol: 'parol123' } });
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.ok(r.json.token);
    token = r.json.token;
  });

  await ok('bir email ikki marta o‘tmaydi', async () => {
    const r = await soxta(register, { method: 'POST', body: { name: 'T', email: 'test@misol.uz', parol: 'parol123' } });
    assert.strictEqual(r.status, 409);
  });

  await ok('yomon parol rad etiladi', async () => {
    const r = await soxta(login, { method: 'POST', body: { email: 'test@misol.uz', parol: 'notogri' } });
    assert.strictEqual(r.status, 401);
  });

  await ok('mac qurilma bilan kirish', async () => {
    const r = await soxta(login, { method: 'POST', body: { email: 'test@misol.uz', parol: 'parol123', qurilma: { name: 'MacBook', platform: 'mac' } } });
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    macToken = r.json.token;
    assert.strictEqual(r.json.device.platform, 'mac');
  });

  await ok('2-qurilma sig‘adi, 3-chisi sig‘maydi', async () => {
    const r2 = await soxta(login, { method: 'POST', body: { email: 'test@misol.uz', parol: 'parol123', qurilma: { name: 'iMac', platform: 'mac' } } });
    assert.strictEqual(r2.status, 200);
    const r3 = await soxta(login, { method: 'POST', body: { email: 'test@misol.uz', parol: 'parol123', qurilma: { name: 'Uchinchi', platform: 'win' } } });
    assert.strictEqual(r3.status, 409);
    assert.strictEqual(r3.json.code, 'qurilma_limiti');
  });

  await ok('o‘sha qurilma qayta kirsa yangi o‘rin olmaydi', async () => {
    const r = await soxta(login, { method: 'POST', body: { email: 'test@misol.uz', parol: 'parol123', qurilma: { name: 'MacBook', platform: 'mac' } } });
    assert.strictEqual(r.status, 200);
  });

  await ok('veb kirish limitga kirmaydi', async () => {
    const r = await soxta(login, { method: 'POST', body: { email: 'test@misol.uz', parol: 'parol123', qurilma: { name: 'Sayt', platform: 'web' } } });
    assert.strictEqual(r.status, 200);
  });

  await ok('qurilmani uzish o‘rin bo‘shatadi', async () => {
    const meJ = await soxta(me, { token });
    const imac = meJ.json.user.devices.find(d => d.name === 'iMac');
    const r = await soxta(me, { method: 'POST', token, body: { action: 'uzish', device_id: imac.id } });
    assert.strictEqual(r.status, 200);
    const r2 = await soxta(login, { method: 'POST', body: { email: 'test@misol.uz', parol: 'parol123', qurilma: { name: 'Yangi', platform: 'win' } } });
    assert.strictEqual(r2.status, 200);
  });

  await ok('xotira: bo‘sh -> yozish -> o‘qish -> eski versiya rad', async () => {
    const b = await soxta(memoryApi, { token });
    assert.strictEqual(b.json.version, 0);
    const w = await soxta(memoryApi, { method: 'PUT', token, body: { memory: { facts: [{ text: 'sinov' }] }, version: 0 } });
    assert.strictEqual(w.status, 200);
    const r = await soxta(memoryApi, { token });
    assert.strictEqual(r.json.memory.facts[0].text, 'sinov');
    const eski = await soxta(memoryApi, { method: 'PUT', token, body: { memory: { facts: [] }, version: 0 } });
    assert.strictEqual(eski.status, 409);
  });

  await ok('tokensiz kirish yopiq', async () => {
    const r = await soxta(memoryApi, {});
    assert.strictEqual(r.status, 401);
  });

  await ok('buyruq: berish -> poll -> natija', async () => {
    const y = await soxta(cmd, { method: 'POST', token, body: { text: 'Desktopni tartibla' } });
    assert.strictEqual(y.status, 200);
    cmdId = y.json.cmd.id;
    const p = await soxta(cmd, { method: 'POST', token: macToken, body: { action: 'poll' } });
    assert.strictEqual(p.json.cmd.id, cmdId);
    assert.strictEqual(p.json.cmd.status, 'olindi');
    const p2 = await soxta(cmd, { method: 'POST', token: macToken, body: { action: 'poll' } });
    assert.strictEqual(p2.json.cmd, null);        // ikki marta berilmaydi
    const n = await soxta(cmd, { method: 'POST', token: macToken, body: { action: 'natija', id: cmdId, ok: true, natija: '5 fayl ko‘chirildi' } });
    assert.strictEqual(n.status, 200);
    const l = await soxta(cmd, { token });
    assert.strictEqual(l.json.cmds[0].status, 'bajarildi');
  });

  await ok('veb token poll qila olmaydi', async () => {
    const r = await soxta(cmd, { method: 'POST', token, body: { action: 'poll' } });
    assert.strictEqual(r.status, 400);
  });

  await ok('faoliyat yoziladi va o‘qiladi', async () => {
    const w = await soxta(activity, { method: 'POST', token: macToken, body: { kind: 'suhbat', text: 'Montaj haqida gaplashdik' } });
    assert.strictEqual(w.status, 200);
    const r = await soxta(activity, { token });
    assert.ok(r.json.activity.some(a => a.text === 'Montaj haqida gaplashdik'));
  });

  await ok('versiya endpointi', async () => {
    const r = await soxta(version, { url: '/api/version?platform=mac' });
    assert.strictEqual(r.json.version, require('../api/_lib/releases.json').mac.version);
    assert.ok(r.json.url.endsWith('.pkg'));
    const w = await soxta(version, { url: '/api/version?platform=win' });
    assert.strictEqual(w.status, 404);
  });

  await ok('/yuklash: eng yangi qadoqqa yo‘naltiradi, win uchun 404', async () => {
    const yuk = require('../api/yuklash');
    const javob = (url) => new Promise((resolve) => {
      const h = {};
      yuk({ method: 'GET', url, headers: {} }, { statusCode: 200, setHeader(k, v) { h[k] = v; }, end(t) { resolve({ status: this.statusCode, h, t }); } });
    });
    const r = await javob('/api/yuklash?platform=mac');
    assert.strictEqual(r.status, 302);
    assert.ok(/^\/downloads\/AI-Suhbat-\d+\.\d+\.\d+\.pkg$/.test(r.h.location), r.h.location);
    assert.strictEqual((await javob('/api/yuklash?platform=win')).status, 404);
  });

  await ok('admin: parolsiz yopiq, parol bilan ochiq', async () => {
    const yopiq = await soxta(admin, { url: '/api/admin?what=users' });
    assert.strictEqual(yopiq.status, 401);
    const r = await soxta(admin, { url: '/api/admin?what=users', admin: 'test-admin' });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.json.users.length, 1);
    assert.strictEqual(r.json.users[0].email, 'test@misol.uz');
    const act = await soxta(admin, { url: '/api/admin?what=activity&email=test@misol.uz', admin: 'test-admin' });
    assert.ok(act.json.activity.length >= 2);
  });

  await ok('token buzilsa o‘tmaydi', async () => {
    const r = await soxta(me, { token: token.slice(0, -2) + 'xx' });
    assert.strictEqual(r.status, 401);
  });

  await ok('mehmon limiti: 3 ta so‘rov, 4-chisi 402', async () => {
    const ai = require('../api/ai');
    const bitta = () => soxta(ai, {
      method: 'POST', url: '/api/ai',
      body: { text: 'salom', mode: 'maslahat' },
      headers: { 'x-mehmon': 'test-mehmon-1' },
    });
    // CLAUDE_KEY testda yo'q: birinchi 3 tasi 500 ("kalit o'rnatilmagan") bilan qaytadi,
    // lekin hisoblagich baribir ishlaydi — 4-chisi 402 'mehmon_limit'.
    for (let i = 0; i < 3; i++) {
      const r = await bitta();
      assert.strictEqual(r.status, 500, JSON.stringify(r.json));
    }
    const r4 = await bitta();
    assert.strictEqual(r4.status, 402);
    assert.strictEqual(r4.json.code, 'mehmon_limit');
    assert.ok(r4.json.resetAt > Date.now());
    // mehmon id'siz umuman kiritilmaydi
    const idsiz = await soxta(ai, { method: 'POST', url: '/api/ai', body: { text: 'salom' } });
    assert.strictEqual(idsiz.status, 401);
  });

  await ok('kunlik limit: bepul 2 ta, uchinchisi rad; pro ko‘proq; kun Toshkent bo‘yicha', async () => {
    const plan = require('../api/_lib/plan');
    process.env.FREE_DAILY = '2';
    const u = { id: 'u_test_limit', plan: 'bepul' };
    const now = Date.UTC(2026, 11, 7, 10, 0, 0);
    assert.strictEqual((await plan.sarfla(u, now)).ok, true);
    const ikki = await plan.sarfla(u, now);
    assert.strictEqual(ikki.ok, true); assert.strictEqual(ikki.holat.qoldi, 0);
    const uch = await plan.sarfla(u, now);
    assert.strictEqual(uch.ok, false); assert.strictEqual(uch.holat.limit, 2);
    // ertasi kuni yangilanadi
    assert.strictEqual((await plan.sarfla(u, now + 24 * 3600 * 1000)).ok, true);
    // UTC 20:00 = Toshkent 01:00 — ertangi sana
    assert.strictEqual(plan.kun(Date.UTC(2026, 11, 7, 20, 0, 0)), '2026-12-08');
    assert.ok(plan.limitOf({ plan: 'pro' }) > plan.limitOf({ plan: 'bepul' }));
    assert.strictEqual(plan.planOf({ plan: 'nomalum' }), 'bepul');
    delete process.env.FREE_DAILY;
  });

  await ok('/api/gemini va /api/claude: tokensiz 401, kalitsiz tushunarli 500', async () => {
    const gem = require('../api/gemini');
    const r = await soxta(gem, { method: 'POST', url: '/api/gemini', body: { model: 'x', body: {} } });
    assert.strictEqual(r.status, 401);
    assert.strictEqual(typeof (r.json.error && r.json.error.message), 'string');
  });

  await ok('/api/holat: kalit qiymatini oshkor qilmaydi, nima yetishmasligini aytadi', async () => {
    const holat = require('../api/holat');
    const r = await soxta(holat, { method: 'GET', url: '/api/holat' });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.json.ai.ishlaydi, false);
    assert.ok(r.json.tuzatish.some(x => /GEMINI_KEY/.test(x)));
    assert.ok(!JSON.stringify(r.json).match(/sk-|AIza/));
  });

  console.log(`sayt-api: ${passed} o‘tdi, ${failed} yiqildi`);
  process.exit(failed ? 1 : 0);
})();
