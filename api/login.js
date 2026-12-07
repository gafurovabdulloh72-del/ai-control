// POST /api/login {email, parol, qurilma:{name, platform}} -> {token, user, memory}
// platform: 'mac' | 'win' (ilova) yoki 'web' (sayt paneli). mac/win uchun 2 ta qurilma cheklovi.
const { body, send, preflight } = require('./_lib/util');
const auth = require('./_lib/auth');
const users = require('./_lib/users');
const kv = require('./_lib/kv');
const limit = require('./_lib/limit');

module.exports = async (req, res) => {
  if (preflight(req, res)) return;
  if (req.method !== 'POST') return send(res, 405, { error: 'POST kerak' });
  const { email, parol, qurilma } = await body(req);
  // Parol terib ko'rishdan himoya: 15 daqiqada ≤ 8 ta noto'g'ri urinish (email + IP bo'yicha).
  const rlKey = 'rl:login:' + String(email || '').toLowerCase().trim().slice(0, 100) + ':' + (limit.ip(req) || '-');
  const RL = [8, 15 * 60 * 1000];
  if ((await limit.blocked(rlKey, ...RL)).blocked) {
    return send(res, 429, { error: 'Juda ko‘p noto‘g‘ri urinish. 15 daqiqadan keyin qayta urinib ko‘ring.', code: 'kirish_limit' });
  }
  const u = await users.byEmail(email);
  if (!u || !auth.checkParol(parol, u.salt, u.hash)) {
    await limit.bump(rlKey, RL[1]);
    return send(res, 401, { error: 'Email yoki parol noto‘g‘ri' });
  }
  await limit.clear(rlKey);
  const r = users.attachDevice(u, qurilma || { platform: 'web' });
  if (r.error) {
    return send(res, 409, {
      error: 'Bu akkauntda allaqachon 2 ta qurilma ulangan. Avval birini uzing.',
      code: 'qurilma_limiti', devices: r.devices,
    });
  }
  await users.save(u);
  await users.logActivity(u.id, { kind: 'login', text: `Kirdi (${r.device.platform}: ${r.device.name})` });
  const token = auth.sign({ u: u.id, d: r.device.id, e: Date.now() + 30 * 86400000 });
  const mem = await kv.get('memory:' + u.id);
  send(res, 200, { token, user: users.pubUser(u), device: users.pub(r.device), memory: mem || null });
};
