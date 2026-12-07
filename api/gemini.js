// Gemini passthrough — ilova akkaunt bilan kirganda kalit SERVERDA qoladi (Claude proxy kabi).
// POST /api/gemini  { model, body }  ->  Gemini generateContent javobi aynan o'zi (status bilan).
// Ilovadagi lib/gemini.js generate() "proxy|server|token" kaliti bilan shu yerga yozadi.
const { body, send, preflight } = require('./_lib/util');
const auth = require('./_lib/auth');
const users = require('./_lib/users');
const plan = require('./_lib/plan');

module.exports = async (req, res) => {
  if (preflight(req, res)) return;
  if (req.method !== 'POST') return send(res, 405, { error: { message: 'POST kerak' } });
  const t = auth.fromReq(req);
  if (!t) return send(res, 401, { error: { message: 'Kirish kerak' } });
  const KEY = process.env.GEMINI_KEY || process.env.GOOGLE_API_KEY;
  if (!KEY) return send(res, 500, { error: { message: 'Serverda GEMINI_KEY o‘rnatilmagan' } });

  const u = await users.byId(t.u);
  if (!u) return send(res, 401, { error: { message: 'Akkaunt topilmadi' } });
  if (!users.tokenOk(u, t)) return send(res, 401, { error: { message: 'Bu qurilma uzilgan — qayta kiring', code: 'uzilgan' } });
  const b = await body(req);
  const model = String(b.model || '').replace(/[^\w.\-]/g, '');
  if (!model || !b.body || typeof b.body !== 'object') return send(res, 400, { error: { message: 'model va body kerak' } });

  const s = await plan.sarfla(u);
  if (!s.ok) { const [st, code, message] = plan.rad(s); return send(res, st, { error: { message, code }, holat: s.holat }); }

  let r, data;
  try {
    r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY },
      body: JSON.stringify(b.body),
    });
    data = await r.json();
  } catch (e) {
    return send(res, 502, { error: { message: 'Gemini’ga ulanmadi: ' + e.message } });
  }
  send(res, r.status, data);
};
