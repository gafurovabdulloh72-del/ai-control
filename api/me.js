// GET /api/me -> {user}; POST {action:'uzish', device_id} -> qurilmani bo'shatish
const { body, send, preflight } = require('./_lib/util');
const auth = require('./_lib/auth');
const users = require('./_lib/users');
const plan = require('./_lib/plan');

module.exports = async (req, res) => {
  if (preflight(req, res)) return;
  const t = auth.fromReq(req);
  if (!t) return send(res, 401, { error: 'Kirish kerak' });
  const u = await users.byId(t.u);
  if (!u) return send(res, 401, { error: 'Akkaunt topilmadi' });

  if (req.method === 'POST') {
    const { action, device_id } = await body(req);
    if (action === 'uzish') {
      const d = u.devices.find(x => x.id === device_id);
      if (!d) return send(res, 404, { error: 'Qurilma topilmadi' });
      d.active = false;
      await users.save(u);
      await users.logActivity(u.id, { kind: 'device', text: `Qurilma uzildi: ${d.name}` });
      return send(res, 200, { ok: true, user: users.pubUser(u) });
    }
    return send(res, 400, { error: 'Noma’lum action' });
  }
  send(res, 200, { user: users.pubUser(u), sarf: await plan.holat(u) });
};
