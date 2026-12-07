// Claude passthrough — ilova akkaunt bilan kirganda kalit SERVERDA qoladi.
// POST /api/claude  (tana: Anthropic /v1/messages tanasi aynan o'zi)
// Ilovadagi lib/claude.js "proxy|server|token" kaliti bilan shu yerga yozadi; javob
// Anthropic'niki qanday bo'lsa shunday qaytadi (status kodi bilan), shuning uchun
// ilovaning fallback/retry mantig'i o'zgarishsiz ishlayveradi.
const { body, send, preflight } = require('./_lib/util');
const auth = require('./_lib/auth');
const users = require('./_lib/users');
const plan = require('./_lib/plan');

module.exports = async (req, res) => {
  if (preflight(req, res)) return;
  if (req.method !== 'POST') return send(res, 405, { error: 'POST kerak' });
  const t = auth.fromReq(req);
  if (!t) return send(res, 401, { error: { message: 'Kirish kerak' } });
  const KEY = process.env.CLAUDE_KEY;
  if (!KEY) return send(res, 500, { error: { message: 'Serverda CLAUDE_KEY o‘rnatilmagan' } });

  const u = await users.byId(t.u);
  if (!u) return send(res, 401, { error: { message: 'Akkaunt topilmadi' } });
  if (!users.tokenOk(u, t)) return send(res, 401, { error: { message: 'Bu qurilma uzilgan — qayta kiring', code: 'uzilgan' } });
  const s = await plan.sarfla(u);
  if (!s.ok) { const [st, code, message] = plan.rad(s); return send(res, st, { error: { type: 'rate_limit_error', message, code }, holat: s.holat }); }

  const b = await body(req);
  let r, data;
  try {
    r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify(b),
    });
    data = await r.json();
  } catch (e) {
    return send(res, 502, { error: { message: 'Anthropic’ka ulanmadi: ' + e.message } });
  }

  // Sarfni jurnalga (agent siklida har davra kelmasin deb faqat tool'siz yakuniy
  // so'rovlarda emas — usage bo'lsa yozamiz, lekin xatoda yozmaymiz).
  if (r.ok && data.usage) {
    try {
      await users.logActivity(t.u, {
        kind: 'ai',
        text: `Claude so‘rovi (${b.model || '?'})`,
        meta: { in: data.usage.input_tokens, out: data.usage.output_tokens },
        device: t.d || undefined,
      });
    } catch (_) {}
  }
  send(res, r.status, data);
};
