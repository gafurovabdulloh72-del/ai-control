// POST /api/register {name, email, parol} -> {token, user}
const { body, send, preflight } = require('./_lib/util');
const auth = require('./_lib/auth');
const users = require('./_lib/users');

module.exports = async (req, res) => {
  if (preflight(req, res)) return;
  if (req.method !== 'POST') return send(res, 405, { error: 'POST kerak' });
  const { name, email, parol } = await body(req);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || ''))) return send(res, 400, { error: 'Email noto‘g‘ri' });
  if (String(parol || '').length < 6) return send(res, 400, { error: 'Parol kamida 6 belgi bo‘lsin' });
  if (await users.byEmail(email)) return send(res, 409, { error: 'Bu email allaqachon ro‘yxatdan o‘tgan — kirish qiling' });
  const { salt, hash } = auth.hashParol(parol);
  const u = await users.create({ name, email, salt, hash });
  await users.logActivity(u.id, { kind: 'register', text: 'Ro‘yxatdan o‘tdi' });
  const token = auth.sign({ u: u.id, e: Date.now() + 30 * 86400000 });
  send(res, 200, { token, user: users.pubUser(u) });
};
