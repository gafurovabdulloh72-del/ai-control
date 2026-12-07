// Tariflar va kunlik sarf. Hisoblagich: KV 'sarf:<uid>:<YYYY-MM-DD>' (UTC+5 bo'yicha kun).
// Bitta "sarf" = bitta AI so'rovi (Claude yoki Gemini). Ovozli suhbat bir gapga ~3–8 so'rov
// ishlatadi (eshitish + tushunish + agent qadamlari), shuning uchun bepul limit shunga mos.
// Env: FREE_DAILY (standart 150), PRO_DAILY (standart 3000).
const kv = require('./kv');

const num = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : d; };
const PLANS = {
  bepul: { nom: 'Bepul', kunlik: () => num(process.env.FREE_DAILY, 150) },
  pro: { nom: 'Pro', kunlik: () => num(process.env.PRO_DAILY, 3000) },
};

function planOf(u) { return PLANS[u && u.plan] ? u.plan : 'bepul'; }
function limitOf(u) { return PLANS[planOf(u)].kunlik(); }

/** Toshkent (UTC+5) bo'yicha sana — UTC emas, tunda kecha sanasiga tushib ketmasin. */
function kun(now = Date.now()) { return new Date(now + 5 * 3600 * 1000).toISOString().slice(0, 10); }
function keyOf(uid, now) { return `sarf:${uid}:${kun(now)}`; }

async function bugun(uid, now) { return (await kv.get(keyOf(uid, now))) || 0; }

/** Sarfni oshirmasdan holat: { plan, nom, bugun, limit, qoldi }. */
async function holat(u, now) {
  const limit = limitOf(u);
  const b = await bugun(u.id, now);
  return { plan: planOf(u), nom: PLANS[planOf(u)].nom, bugun: b, limit, qoldi: Math.max(0, limit - b) };
}

/** So'rovdan oldin: ruxsat bo'lsa hisoblagichni oshiradi. {ok, holat}. */
async function sarfla(u, now) {
  const limit = limitOf(u);
  const b = await bugun(u.id, now);
  if (b >= limit) return { ok: false, holat: { plan: planOf(u), nom: PLANS[planOf(u)].nom, bugun: b, limit, qoldi: 0 } };
  await kv.set(keyOf(u.id, now), b + 1);
  return { ok: true, holat: { plan: planOf(u), nom: PLANS[planOf(u)].nom, bugun: b + 1, limit, qoldi: limit - b - 1 } };
}

const LIMIT_XABAR = 'Bugungi bepul limit tugadi. Ertaga yangilanadi — yoki o‘z API kalitingizni Sozlamalar → Akkaunt bo‘limiga kiriting (cheksiz).';

module.exports = { PLANS, planOf, limitOf, kun, holat, sarfla, LIMIT_XABAR };
