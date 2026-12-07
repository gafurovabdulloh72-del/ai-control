// Admin nazorati. Sarlavha: x-admin: <ADMIN_PAROL>.
// GET /api/admin?what=users
// GET /api/admin?what=activity&email=...
// GET /api/admin?what=cmds&email=...
// GET /api/admin?what=memory&email=...
const { send, preflight } = require('./_lib/util');
const auth = require('./_lib/auth');
const kv = require('./_lib/kv');
const users = require('./_lib/users');
const plan = require('./_lib/plan');
const { body } = require('./_lib/util');

module.exports = async (req, res) => {
  if (preflight(req, res)) return;
  const a = auth.isAdmin(req);
  if (!a.ok) return send(res, 401, { error: a.error });

  // POST {email, plan:'bepul'|'pro'} — tarifni qo'lda o'zgartirish (to'lov tizimi ulanguncha).
  if (req.method === 'POST') {
    const b = await body(req);
    const uu = await users.byEmail(b.email);
    if (!uu) return send(res, 404, { error: 'Foydalanuvchi topilmadi' });
    if (!plan.PLANS[b.plan]) return send(res, 400, { error: 'plan: bepul yoki pro' });
    uu.plan = b.plan;
    await users.save(uu);
    return send(res, 200, { ok: true, user: users.pubUser(uu) });
  }

  const url = new URL(req.url, 'http://x');
  const what = url.searchParams.get('what') || 'users';
  const email = url.searchParams.get('email') || '';

  if (what === 'users') {
    const ix = (await kv.get('users:index')) || [];
    const out = [];
    for (const e of ix) {
      const u = await users.byEmail(e);
      if (!u) continue;
      const act = (await kv.get('activity:' + u.id)) || [];
      out.push({
        ...users.pubUser(u),
        activityCount: act.length,
        lastActivity: act.length ? act[act.length - 1].at : null,
      });
    }
    return send(res, 200, { users: out });
  }

  const u = await users.byEmail(email);
  if (!u) return send(res, 404, { error: 'Foydalanuvchi topilmadi: ' + email });

  if (what === 'activity') {
    const list = (await kv.get('activity:' + u.id)) || [];
    return send(res, 200, { user: users.pubUser(u), activity: list.slice(-100).reverse() });
  }
  if (what === 'cmds') {
    const list = (await kv.get('cmds:' + u.id)) || [];
    return send(res, 200, { user: users.pubUser(u), cmds: list.slice(-50).reverse() });
  }
  if (what === 'memory') {
    const m = await kv.get('memory:' + u.id);
    return send(res, 200, { user: users.pubUser(u), memory: m || null });
  }
  send(res, 400, { error: 'Noma’lum what: ' + what });
};
