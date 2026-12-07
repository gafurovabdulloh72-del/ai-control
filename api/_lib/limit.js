// Suiste'molga qarshi oddiy hisoblagichlar (KV'da, oyna bilan): ro'yxatdan o'tish, kirishdagi
// noto'g'ri parol, mehmon so'rovlari. IP aniqlanmasa (masalan, testda) cheklov qo'llanmaydi.
const kv = require('./kv');

/** So'rov IP'si (Vercel x-forwarded-for beradi). Aniqlanmasa ''. */
function ip(req) {
  const h = (req && req.headers) || {};
  const x = String(h['x-forwarded-for'] || h['x-real-ip'] || '').split(',')[0].trim();
  return /^[0-9a-fA-F:.]{3,45}$/.test(x) ? x : '';
}

async function load(key, windowMs, now) {
  const m = (await kv.get(key)) || { count: 0, resetAt: 0 };
  if (now > m.resetAt) { m.count = 0; m.resetAt = now + windowMs; }
  return m;
}

/** Hisoblagichni 1 ga oshiradi. {ok:false} — limit oshdi (oshirmaydi). */
async function hit(key, max, windowMs, now = Date.now()) {
  const m = await load(key, windowMs, now);
  if (m.count >= max) return { ok: false, resetAt: m.resetAt };
  m.count++;
  await kv.set(key, m);
  return { ok: true, left: max - m.count, resetAt: m.resetAt };
}
/** Oshirmasdan: limitga yetganmi? */
async function blocked(key, max, windowMs, now = Date.now()) {
  const m = await load(key, windowMs, now);
  return m.count >= max ? { blocked: true, resetAt: m.resetAt } : { blocked: false };
}
/** Faqat oshirish (xatoda). */
async function bump(key, windowMs, now = Date.now()) {
  const m = await load(key, windowMs, now);
  m.count++;
  await kv.set(key, m);
}
const clear = key => kv.del(key);

const num = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : d; };

module.exports = { ip, hit, blocked, bump, clear, num };
