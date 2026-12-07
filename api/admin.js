// Admin nazorati. Sarlavha: x-admin: <ADMIN_PAROL>.
// GET /api/admin?what=users
// GET /api/admin?what=activity&email=...
// GET /api/admin?what=cmds&email=...
// GET /api/admin?what=memory&email=...
const { send, preflight } = require('./_lib/util');
const auth = require('./_lib/auth');
const kv = require('./_lib/kv');
const users = require('./_lib/users');

module.exports = async (req, res) => {
  if (preflight(req, res)) return;
  const a = auth.isAdmin(req);
  if (!a.ok) return send(res, 401, { error: a.error });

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
