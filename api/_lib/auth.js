// Parol xeshi (scrypt) va token (HMAC imzoli, JWT uslubi). Tashqi bog'liqliksiz.
const crypto = require('crypto');

// TOKEN_SIR env Vercel'da qo'yiladi; qo'yilmagan bo'lsa demo qiymat (ogohlantirish bilan).
const SIR = process.env.TOKEN_SIR || 'ai-suhbat-demo-sir-almashtiring';
const sirDemo = !process.env.TOKEN_SIR;

function hashParol(parol, salt) {
  salt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(parol), salt, 32).toString('hex');
  return { salt, hash };
}
function checkParol(parol, salt, hash) {
  try {
    const h = crypto.scryptSync(String(parol), salt, 32).toString('hex');
    return crypto.timingSafeEqual(Buffer.from(h), Buffer.from(hash));
  } catch (_) { return false; }
}

function b64u(buf) { return Buffer.from(buf).toString('base64url'); }

/** payload: { u: userId, d: deviceId, e: muddat(ms) } */
function sign(payload) {
  const p = b64u(JSON.stringify(payload));
  const s = b64u(crypto.createHmac('sha256', SIR).update(p).digest());
  return p + '.' + s;
}
function verify(token) {
  const [p, s] = String(token || '').split('.');
  if (!p || !s) return null;
  const good = b64u(crypto.createHmac('sha256', SIR).update(p).digest());
  if (s.length !== good.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(good))) return null;
  try {
    const j = JSON.parse(Buffer.from(p, 'base64url').toString());
    if (j.e && Date.now() > j.e) return null;
    return j;
  } catch (_) { return null; }
}
/** So'rovdan token o'qish: Authorization: Bearer ... yoki x-token sarlavhasi. */
function fromReq(req) {
  const m = String(req.headers.authorization || '').match(/^Bearer (.+)$/);
  return verify(m ? m[1] : req.headers['x-token']);
}

/** Admin tekshiruvi: x-admin sarlavhasi ADMIN_PAROL env bilan solishtiriladi. */
function isAdmin(req) {
  const parol = process.env.ADMIN_PAROL;
  if (!parol) return { ok: false, error: 'ADMIN_PAROL env o‘rnatilmagan (Vercel → Settings → Environment Variables)' };
  const given = String(req.headers['x-admin'] || '');
  const a = Buffer.from(given), b = Buffer.from(parol);
  const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
  return ok ? { ok: true } : { ok: false, error: 'Admin paroli noto‘g‘ri' };
}

module.exports = { hashParol, checkParol, sign, verify, fromReq, isAdmin, sirDemo };
