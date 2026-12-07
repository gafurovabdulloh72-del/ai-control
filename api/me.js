// GET /api/me -> {user, sarf, unread}; POST {action:'uzish', device_id} -> qurilmani bo'shatish
// GET /api/me?what=xabar -> {messages, unread} (egasi bilan suhbat; ochilganda admin xabarlari "o'qildi" bo'ladi)
// POST {action:'xabar', text} -> egasiga xabar yozish
const { body, send, preflight } = require('./_lib/util');
const auth = require('./_lib/auth');
const users = require('./_lib/users');
const plan = require('./_lib/plan');
const inbox = require('./_lib/inbox');

module.exports = async (req, res) => {
  if (preflight(req, res)) return;
  const t = auth.fromReq(req);
  if (!t) return send(res, 401, { error: 'Kirish kerak' });
  const u = await users.byId(t.u);
  if (!u) return send(res, 401, { error: 'Akkaunt topilmadi' });
  if (!users.tokenOk(u, t)) return send(res, 401, { error: 'Bu qurilma uzilgan — qayta kiring', code: 'uzilgan' });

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
    if (action === 'xabar') {
      const { text } = await body(req);
      const r = await inbox.add(u.id, 'user', text);
      if (!r.ok) return send(res, r.code === 'tez' ? 429 : 400, { error: r.error });
      await users.logActivity(u.id, { kind: 'xabar', text: 'Egasiga yozdi: ' + String(text).trim().slice(0, 80) });
      return send(res, 200, { ok: true, msg: r.msg, messages: await inbox.list(u.id) });
    }
    return send(res, 400, { error: 'Noma’lum action' });
  }
  const url = new URL(req.url, 'http://x');
  if (url.searchParams.get('what') === 'xabar') {
    const l = await inbox.markRead(u.id, 'user');
    return send(res, 200, { messages: l.slice(-100), unread: 0 });
  }
  send(res, 200, { user: users.pubUser(u), sarf: await plan.holat(u), unread: inbox.unread(await inbox.list(u.id), 'user') });
};
