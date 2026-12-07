// Faoliyat jurnali — admin nazorati uchun asos.
// POST /api/activity {kind, text, meta} — ilova suhbat xulosasi / ish hisobotini yuboradi
// GET  /api/activity                    — o'z jurnalim (oxirgi 50)
const { body, send, preflight } = require('./_lib/util');
const auth = require('./_lib/auth');
const kv = require('./_lib/kv');
const users = require('./_lib/users');

module.exports = async (req, res) => {
  if (preflight(req, res)) return;
  const t = auth.fromReq(req);
  if (!t) return send(res, 401, { error: 'Kirish kerak' });
  if (!users.tokenOk(await users.byId(t.u), t)) return send(res, 401, { error: 'Bu qurilma uzilgan — qayta kiring', code: 'uzilgan' });

  if (req.method === 'GET') {
    const list = (await kv.get('activity:' + t.u)) || [];
    return send(res, 200, { activity: list.slice(-50).reverse() });
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'GET yoki POST' });
  const { kind, text, meta } = await body(req);
  if (!text) return send(res, 400, { error: 'text kerak' });
  await users.logActivity(t.u, {
    kind: String(kind || 'ish').slice(0, 20),
    text: String(text).slice(0, 1000),
    meta: meta && typeof meta === 'object' && JSON.stringify(meta).length <= 2000 ? meta : undefined,
    device: t.d || undefined,
  });
  send(res, 200, { ok: true });
};
