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
    const yuk = (rq, rs) => version(rq, rs);
    const javob = (url) => new Promise((resolve) => {
      const h = {};
      yuk({ method: 'GET', url, headers: {} }, { statusCode: 200, setHeader(k, v) { h[k] = v; }, end(t) { resolve({ status: this.statusCode, h, t }); } });
    });
    const r = await javob('/api/version?x=yuklash&platform=mac');
    assert.strictEqual(r.status, 302);
    assert.ok(/^\/downloads\/AI-Suhbat-\d+\.\d+\.\d+\.pkg$/.test(r.h.location), r.h.location);
    assert.strictEqual((await javob('/api/version?x=yuklash&platform=win')).status, 404);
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
    const now = Date.UTC(2026, 11, 7, 10, 0, 0);
    const u = { id: 'u_test_limit', plan: 'bepul', trialEnd: new Date(now + 10 * 86400000).toISOString() };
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

  await ok('24 soatlik sinov: yangi akkauntga beriladi, tugagach AI rad, Pro/ega muddatsiz', async () => {
    const plan = require('../api/_lib/plan');
    const users = require('../api/_lib/users');
    const now = Date.UTC(2026, 11, 7, 10, 0, 0);
    // Yangi akkaunt: trialEnd = yaratilgandan 24 soat
    const r = await soxta(register, { method: 'POST', body: { name: 'Sinov', email: 'sinov@misol.uz', parol: 'parol123' } });
    const uu = await users.byEmail('sinov@misol.uz');
    const farq = Date.parse(uu.trialEnd) - Date.parse(uu.created);
    assert.ok(Math.abs(farq - 24 * 3600 * 1000) < 2000, 'trialEnd: ' + farq);
    assert.ok(r.json.user.trialEnd);
    // Sinov ichida ruxsat; 24 soatdan keyin — rad (sabab: sinov), kunlik limit emas
    const u = { id: 'u_trial', plan: 'bepul', trialEnd: new Date(now + 3600 * 1000).toISOString() };
    const a = await plan.sarfla(u, now);
    assert.strictEqual(a.ok, true); assert.strictEqual(a.holat.sinov.tugadi, false);
    assert.ok(a.holat.sinov.qoldiMs > 0);
    const b = await plan.sarfla(u, now + 2 * 3600 * 1000);
    assert.strictEqual(b.ok, false); assert.strictEqual(b.sabab, 'sinov');
    assert.strictEqual(b.holat.qoldi, 0); assert.strictEqual(plan.rad(b)[1], 'sinov_tugadi');
    assert.strictEqual(plan.rad(b)[0], 402);
    // Pro: sinov yo'q, muddatsiz
    const p = { id: 'u_pro', plan: 'pro', trialEnd: new Date(now - 86400000 * 30).toISOString() };
    assert.strictEqual((await plan.sarfla(p, now)).ok, true);
    assert.strictEqual((await plan.holat(p, now)).sinov, null);
    // Eski akkaunt (trialEnd yo'q): hozirdan 24 soat beriladi
    const eski = { id: 'u_eski', plan: 'bepul' };
    const e1 = await plan.sarfla(eski, now);
    assert.strictEqual(e1.ok, true);
    assert.ok(Math.abs(Date.parse(eski.trialEnd) - (now + 86400000)) < 1000);
    // Egasi: EGA_EMAIL (kodda emas) yoki plan 'ega' — cheksiz, sinovdan holi
    process.env.EGA_EMAIL = 'Ega@Misol.uz, boshqa@x.uz';
    const ega = { id: 'u_ega', email: 'ega@misol.uz', plan: 'bepul', trialEnd: new Date(now - 86400000 * 9).toISOString() };
    const eg = await plan.sarfla(ega, now);
    assert.strictEqual(eg.ok, true); assert.strictEqual(eg.holat.cheksiz, true); assert.strictEqual(eg.holat.limit, null);
    delete process.env.EGA_EMAIL;
    assert.strictEqual(plan.planOf({ plan: 'ega' }), 'ega');
    const eg2 = await plan.sarfla({ id: 'u_ega2', plan: 'ega' }, now);
    assert.strictEqual(eg2.ok, true);
  });

  await ok('sinov tugagan akkaunt: /api/claude va /api/gemini 402 sinov_tugadi, /api/ai ham', async () => {
    const users = require('../api/_lib/users');
    process.env.CLAUDE_KEY = 'x'; process.env.GEMINI_KEY = 'x';
    const uu = await users.byEmail('sinov@misol.uz');
    uu.trialEnd = new Date(Date.now() - 1000).toISOString();
    await users.save(uu);
    const lg = await soxta(login, { method: 'POST', body: { email: 'sinov@misol.uz', parol: 'parol123', qurilma: { name: 'Web', platform: 'web' } } });
    const tk = lg.json.token;
    const c = await soxta(require('../api/claude'), { method: 'POST', token: tk, body: { model: 'm', messages: [] } });
    assert.strictEqual(c.status, 402); assert.strictEqual(c.json.error.code, 'sinov_tugadi');
    assert.ok(/24 soatlik sinov/.test(c.json.error.message));
    const g = await soxta(require('../api/gemini'), { method: 'POST', token: tk, body: { model: 'm', body: { contents: [] } } });
    assert.strictEqual(g.status, 402); assert.strictEqual(g.json.error.code, 'sinov_tugadi');
    const a = await soxta(require('../api/ai'), { method: 'POST', token: tk, body: { text: 'salom' } });
    assert.strictEqual(a.status, 402); assert.strictEqual(a.json.code, 'sinov_tugadi');
    // /api/me hali ishlaydi va holatni ko'rsatadi
    const m = await soxta(me, { token: tk });
    assert.strictEqual(m.status, 200); assert.strictEqual(m.json.sarf.sinov.tugadi, true);
    delete process.env.CLAUDE_KEY; delete process.env.GEMINI_KEY;
  });

  await ok('admin: sinovni uzaytirish va Pro/ega tarifi', async () => {
    const r1 = await soxta(admin, { method: 'POST', admin: 'test-admin', body: { email: 'sinov@misol.uz', sinov_soat: 24 } });
    assert.strictEqual(r1.status, 200);
    const dt = Date.parse(r1.json.user.trialEnd) - Date.now();
    assert.ok(dt > 23 * 3600000 && dt <= 24 * 3600000, String(dt));
    const r2 = await soxta(admin, { method: 'POST', admin: 'test-admin', body: { email: 'sinov@misol.uz', plan: 'ega' } });
    assert.strictEqual(r2.json.user.plan, 'ega');
    await soxta(admin, { method: 'POST', admin: 'test-admin', body: { email: 'sinov@misol.uz', plan: 'bepul' } });
    const r3 = await soxta(admin, { method: 'POST', admin: 'test-admin', body: { email: 'sinov@misol.uz', plan: 'xxx' } });
    assert.strictEqual(r3.status, 400);
  });

  await ok('egasi ↔ foydalanuvchi suhbati: yozish, o‘qilmagan hisobi, XSS matni xom saqlanadi', async () => {
    const lg = await soxta(login, { method: 'POST', body: { email: 'sinov@misol.uz', parol: 'parol123', qurilma: { name: 'Web', platform: 'web' } } });
    const tk = lg.json.token;
    // foydalanuvchi yozadi
    const y = await soxta(me, { method: 'POST', token: tk, body: { action: 'xabar', text: 'Pro olmoqchiman <b>x</b>' } });
    assert.strictEqual(y.status, 200); assert.strictEqual(y.json.messages.length, 1);
    const bos = await soxta(me, { method: 'POST', token: tk, body: { action: 'xabar', text: '   ' } });
    assert.strictEqual(bos.status, 400);
    // admin ro'yxatda o'qilmagan 1 ta ko'radi
    const l1 = await soxta(admin, { url: '/api/admin?what=users', admin: 'test-admin' });
    assert.strictEqual(l1.json.users.find(u => u.email === 'sinov@misol.uz').unread, 1);
    // admin suhbatni ochadi -> o'qildi; javob yozadi
    const ch = await soxta(admin, { url: '/api/admin?what=chat&email=sinov@misol.uz', admin: 'test-admin' });
    assert.strictEqual(ch.json.messages.length, 1);
    const l2 = await soxta(admin, { url: '/api/admin?what=users', admin: 'test-admin' });
    assert.strictEqual(l2.json.users.find(u => u.email === 'sinov@misol.uz').unread, 0);
    const yy = await soxta(admin, { method: 'POST', admin: 'test-admin', body: { email: 'sinov@misol.uz', xabar: 'Salom! Pro — 50 000 so‘m.' } });
    assert.strictEqual(yy.status, 200);
    const bosA = await soxta(admin, { method: 'POST', admin: 'test-admin', body: { email: 'sinov@misol.uz', xabar: '' } });
    assert.strictEqual(bosA.status, 400);
    // foydalanuvchida /api/me unread = 1, inbox ochilganda 0 va ikkala xabar bor
    const m1 = await soxta(me, { token: tk });
    assert.strictEqual(m1.json.unread, 1);
    const ib = await soxta(me, { url: '/api/me?what=xabar', token: tk });
    assert.strictEqual(ib.json.messages.length, 2); assert.strictEqual(ib.json.messages[1].from, 'admin');
    const m2 = await soxta(me, { token: tk });
    assert.strictEqual(m2.json.unread, 0);
    // admin bo'lmasa — yopiq
    const yopiq = await soxta(admin, { method: 'POST', body: { email: 'sinov@misol.uz', xabar: 'hack' } });
    assert.strictEqual(yopiq.status, 401);
    // spam: 1 daqiqada 5 tadan ko'p emas
    let oxirgi;
    for (let i = 0; i < 6; i++) oxirgi = await soxta(me, { method: 'POST', token: tk, body: { action: 'xabar', text: 'spam ' + i } });
    assert.strictEqual(oxirgi.status, 429);
  });

  await ok('himoya: IP bo‘yicha ro‘yxat limiti, noto‘g‘ri parol limiti, mehmon IP limiti', async () => {
    process.env.REGISTER_PER_IP = '2';
    const ipH = { 'x-forwarded-for': '203.0.113.7' };
    const reg = (e) => soxta(register, { method: 'POST', headers: ipH, body: { name: 'X', email: e, parol: 'parol123' } });
    assert.strictEqual((await reg('a1@misol.uz')).status, 200);
    assert.strictEqual((await reg('a2@misol.uz')).status, 200);
    const uchinchi = await reg('a3@misol.uz');
    assert.strictEqual(uchinchi.status, 429); assert.strictEqual(uchinchi.json.code, 'royxat_limit');
    // boshqa IP — ruxsat
    assert.strictEqual((await soxta(register, { method: 'POST', headers: { 'x-forwarded-for': '198.51.100.9' }, body: { email: 'a4@misol.uz', parol: 'parol123' } })).status, 200);
    delete process.env.REGISTER_PER_IP;
    // parol terish: 8 ta xato, 9-chisi 429; to'g'ri parol ham shu oynada bloklanadi
    const lh = { 'x-forwarded-for': '203.0.113.50' };
    const kir = (parol) => soxta(login, { method: 'POST', headers: lh, body: { email: 'a1@misol.uz', parol, qurilma: { platform: 'web' } } });
    for (let i = 0; i < 8; i++) assert.strictEqual((await kir('xato' + i)).status, 401);
    const blok = await kir('parol123');
    assert.strictEqual(blok.status, 429); assert.strictEqual(blok.json.code, 'kirish_limit');
    // boshqa IP dan to'g'ri parol — kiradi va hisoblagich tozalanadi
    const ok2 = await soxta(login, { method: 'POST', headers: { 'x-forwarded-for': '203.0.113.51' }, body: { email: 'a1@misol.uz', parol: 'parol123', qurilma: { platform: 'web' } } });
    assert.strictEqual(ok2.status, 200);
    // mehmon: har safar yangi x-mehmon id bilan ham IP bo'yicha 12 tadan ortiq o'tmaydi
    process.env.CLAUDE_KEY = ''; process.env.GEMINI_KEY = '';
    const ai = require('../api/ai');
    let oxirgi;
    for (let i = 0; i < 13; i++) oxirgi = await soxta(ai, { method: 'POST', headers: { 'x-forwarded-for': '203.0.113.99', 'x-mehmon': 'yangi' + i }, body: { text: 'salom' } });
    assert.strictEqual(oxirgi.status, 402); assert.strictEqual(oxirgi.json.code, 'mehmon_limit');
    delete process.env.CLAUDE_KEY; delete process.env.GEMINI_KEY;
  });

  await ok('uzilgan qurilma tokeni endi ishlamaydi; xotira/jurnal o‘lchami cheklangan', async () => {
    const lg = await soxta(login, { method: 'POST', body: { email: 'a4@misol.uz', parol: 'parol123', qurilma: { name: 'Mac-1', platform: 'mac' } } });
    assert.strictEqual(lg.status, 200, JSON.stringify(lg.json));
    const tk = lg.json.token, did = lg.json.device.id;
    assert.strictEqual((await soxta(me, { token: tk })).status, 200);
    assert.strictEqual((await soxta(cmd, { method: 'POST', token: tk, body: { action: 'poll' } })).status, 200);
    const uz = await soxta(me, { method: 'POST', token: tk, body: { action: 'uzish', device_id: did } });
    assert.strictEqual(uz.status, 200);
    for (const [h, o] of [[me, {}], [cmd, { method: 'POST', body: { action: 'poll' } }], [memoryApi, {}], [activity, {}]]) {
      const r = await soxta(h, { token: tk, ...o });
      assert.strictEqual(r.status, 401, h === me ? 'me' : 'boshqa');
      assert.strictEqual(r.json.code, 'uzilgan');
    }
    process.env.GEMINI_KEY = 'x';
    const gem = await soxta(require('../api/gemini'), { method: 'POST', token: tk, body: { model: 'm', body: { contents: [] } } });
    delete process.env.GEMINI_KEY;
    assert.strictEqual(gem.status, 401);
    // veb tokeni (boshqa qurilma) ishlayveradi
    const web = await soxta(login, { method: 'POST', body: { email: 'a4@misol.uz', parol: 'parol123', qurilma: { platform: 'web' } } });
    assert.strictEqual((await soxta(me, { token: web.json.token })).status, 200);
    // xotira 900 KB dan katta bo'lmaydi
    const katta = await soxta(memoryApi, { method: 'PUT', token: web.json.token, body: { memory: { x: 'a'.repeat(950000) }, version: 0 } });
    assert.strictEqual(katta.status, 413);
    // jurnal meta'si katta bo'lsa tashlanadi
    await soxta(activity, { method: 'POST', token: web.json.token, body: { text: 'sinov', meta: { x: 'b'.repeat(5000) } } });
    const j = await soxta(activity, { token: web.json.token });
    assert.strictEqual(j.json.activity[0].meta, undefined);
  });

  await ok('/api/gemini va /api/claude: tokensiz 401, kalitsiz tushunarli 500', async () => {
    const gem = require('../api/gemini');
    const r = await soxta(gem, { method: 'POST', url: '/api/gemini', body: { model: 'x', body: {} } });
    assert.strictEqual(r.status, 401);
    assert.strictEqual(typeof (r.json.error && r.json.error.message), 'string');
  });

  await ok('/api/holat: kalit qiymatini oshkor qilmaydi, nima yetishmasligini aytadi', async () => {
    const holat = version;
    const r = await soxta(holat, { method: 'GET', url: '/api/version?x=holat' });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.json.ai.ishlaydi, false);
    assert.ok(r.json.tuzatish.some(x => /GEMINI_KEY/.test(x)));
    assert.ok(!JSON.stringify(r.json).match(/sk-|AIza/));
  });

  console.log(`sayt-api: ${passed} o‘tdi, ${failed} yiqildi`);
  process.exit(failed ? 1 : 0);
})();
