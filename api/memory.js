// Xotira sinxroni — GPT/Claude akkauntidagi kabi: xotira akkauntda, qurilmalar o'rtasida yuradi.
// GET  /api/memory            -> {memory, version, updated}
// PUT  /api/memory {memory, version} -> saqlaydi (version eskirgan bo'lsa serverdagisini qaytaradi)
const { body, send, preflight } = require('./_lib/util');
const auth = require('./_lib/auth');
const kv = require('./_lib/kv');
const users = require('./_lib/users');

module.exports = async (req, res) => {
  if (preflight(req, res)) return;
  const t = auth.fromReq(req);
  if (!t) return send(res, 401, { error: 'Kirish kerak' });
  const key = 'memory:' + t.u;
  if (!users.tokenOk(await users.byId(t.u), t)) return send(res, 401, { error: 'Bu qurilma uzilgan — qayta kiring', code: 'uzilgan' });

  if (req.method === 'GET') {
    const m = await kv.get(key);
    return send(res, 200, m || { memory: null, version: 0 });
  }
  if (req.method === 'PUT' || req.method === 'POST') {
    const { memory, version } = await body(req);
    if (!memory || typeof memory !== 'object') return send(res, 400, { error: 'memory obyekt bo‘lsin' });
    if (JSON.stringify(memory).length > 900000) return send(res, 413, { error: 'Xotira juda katta (≤ 900 KB)' });
    const cur = await kv.get(key);
    const curV = cur ? cur.version : 0;
    const newV = Number(version) || 0;
    if (cur && newV < curV) {
      // Qurilma eski nusxa ustida ishlagan — serverdagisi yangiroq, uni qaytaramiz.
      return send(res, 409, { error: 'eski_versiya', ...cur });
    }
    const saved = { memory, version: Math.max(newV, curV) + 1, updated: new Date().toISOString() };
    await kv.set(key, saved);
    await users.logActivity(t.u, { kind: 'memory', text: `Xotira sinxronlandi (v${saved.version})` });
    return send(res, 200, { ok: true, version: saved.version });
  }
  send(res, 405, { error: 'GET yoki PUT' });
};
