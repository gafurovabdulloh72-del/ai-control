// POST /api/register {name, email, parol} -> {token, user}
const { body, send, preflight } = require('./_lib/util');
const auth = require('./_lib/auth');
const users = require('./_lib/users');
const limit = require('./_lib/limit');

module.exports = async (req, res) => {
  if (preflight(req, res)) return;
  if (req.method !== 'POST') return send(res, 405, { error: 'POST kerak' });
  const { name, email, parol } = await body(req);
  // 24 soatlik sinov cheksiz yangi akkaunt bilan aylanib o'tilmasin: bir IP'dan sutkada ≤ REGISTER_PER_IP (5).
  const addr = limit.ip(req);
  if (addr) {
    const r = await limit.hit('rl:reg:' + addr, limit.num(process.env.REGISTER_PER_IP, 5), 24 * 3600 * 1000);
    if (!r.ok) return send(res, 429, { error: 'Bu tarmoqdan bugun juda ko‘p akkaunt ochildi. Yordam kerak bo‘lsa egasiga yozing.', code: 'royxat_limit' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || ''))) return send(res, 400, { error: 'Email noto‘g‘ri' });
  if (String(parol || '').length < 6) return send(res, 400, { error: 'Parol kamida 6 belgi bo‘lsin' });
  if (await users.byEmail(email)) return send(res, 409, { error: 'Bu email allaqachon ro‘yxatdan o‘tgan — kirish qiling' });
  const { salt, hash } = auth.hashParol(parol);
  const u = await users.create({ name: String(name || '').slice(0, 80), email, salt, hash });
  await users.logActivity(u.id, { kind: 'register', text: 'Ro‘yxatdan o‘tdi' });
  const token = auth.sign({ u: u.id, e: Date.now() + 30 * 86400000 });
  send(res, 200, { token, user: users.pubUser(u) });
};
