// Tariflar va kunlik sarf. Hisoblagich: KV 'sarf:<uid>:<YYYY-MM-DD>' (UTC+5 bo'yicha kun).
// Bitta "sarf" = bitta AI so'rovi (Claude yoki Gemini). Ovozli suhbat bir gapga ~3–8 so'rov
// ishlatadi (eshitish + tushunish + agent qadamlari), shuning uchun bepul limit shunga mos.
// Env: FREE_DAILY (standart 150), PRO_DAILY (standart 3000), EGA_EMAIL (egasi emaili/emaillari,
// vergul bilan — cheksiz; kodga yozilmaydi).
//
// 24 SOATLIK SINOV: 'bepul' tarifdagi har bir foydalanuvchi AI'dan faqat 24 soat foydalanadi
// (akkaunt ochilganidan boshlab; eski akkauntlar — bu qoida chiqqandan keyingi birinchi so'rovdan).
// Keyin so'rovlar 402 'sinov_tugadi' bilan to'xtaydi, to Pro berilguncha (yoki admin sinovni
// uzaytirguncha). Pro — muddatsiz. 'ega' — cheksiz (admin paneldan yoki EGA_EMAIL orqali).
const kv = require('./kv');
const users = require('./users');

const num = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : d; };
const PLANS = {
  bepul: { nom: 'Bepul', kunlik: () => num(process.env.FREE_DAILY, 150) },
  pro: { nom: 'Pro', kunlik: () => num(process.env.PRO_DAILY, 3000) },
  ega: { nom: 'Egasi (cheksiz)', kunlik: () => Infinity },
};
const SINOV_MS = 24 * 3600 * 1000;

function egaEmails() {
  return String(process.env.EGA_EMAIL || '').toLowerCase().split(',').map(x => x.trim()).filter(Boolean);
}
function planOf(u) {
  if (u && u.email && egaEmails().includes(String(u.email).toLowerCase().trim())) return 'ega';
  return PLANS[u && u.plan] ? u.plan : 'bepul';
}
function limitOf(u) { return PLANS[planOf(u)].kunlik(); }

/** Bepul tarifdagi sinov: { tugaydi (ISO), qoldiMs, tugadi }. Pro/ega uchun null.
 *  Sinov muddati yo'q akkauntga (eski) hozirdan boshlab 24 soat beriladi va saqlanadi. */
async function sinovHolati(u, now = Date.now()) {
  if (planOf(u) !== 'bepul') return null;
  let end = u.trialEnd ? Date.parse(u.trialEnd) : NaN;
  if (!Number.isFinite(end)) {
    end = now + SINOV_MS;
    u.trialEnd = new Date(end).toISOString();
    if (u.email) { try { await users.save(u); } catch (_) {} }
  }
  return { tugaydi: new Date(end).toISOString(), qoldiMs: Math.max(0, end - now), tugadi: now >= end };
}

/** Toshkent (UTC+5) bo'yicha sana — UTC emas, tunda kecha sanasiga tushib ketmasin. */
function kun(now = Date.now()) { return new Date(now + 5 * 3600 * 1000).toISOString().slice(0, 10); }
function keyOf(uid, now) { return `sarf:${uid}:${kun(now)}`; }

async function bugun(uid, now) { return (await kv.get(keyOf(uid, now))) || 0; }

function pubHolat(u, b, sinov) {
  const p = planOf(u);
  if (p === 'ega') return { plan: p, nom: PLANS[p].nom, bugun: b, limit: null, qoldi: null, cheksiz: true, sinov: null };
  const limit = limitOf(u);
  const tugadi = !!(sinov && sinov.tugadi);
  return { plan: p, nom: PLANS[p].nom, bugun: b, limit, qoldi: tugadi ? 0 : Math.max(0, limit - b), sinov: sinov || null };
}

/** Sarfni oshirmasdan holat: { plan, nom, bugun, limit, qoldi, sinov, cheksiz }. */
async function holat(u, now) {
  const sinov = await sinovHolati(u, now);
  return pubHolat(u, await bugun(u.id, now), sinov);
}

/** So'rovdan oldin: ruxsat bo'lsa hisoblagichni oshiradi. {ok, sabab?, holat}.
 *  sabab: 'sinov' (24 soat tugadi) | 'limit' (kunlik limit). */
async function sarfla(u, now) {
  if (planOf(u) === 'ega') return { ok: true, holat: pubHolat(u, await bugun(u.id, now), null) };
  const sinov = await sinovHolati(u, now);
  const b = await bugun(u.id, now);
  if (sinov && sinov.tugadi) return { ok: false, sabab: 'sinov', holat: pubHolat(u, b, sinov) };
  const limit = limitOf(u);
  if (b >= limit) return { ok: false, sabab: 'limit', holat: pubHolat(u, b, sinov) };
  await kv.set(keyOf(u.id, now), b + 1);
  return { ok: true, holat: pubHolat(u, b + 1, sinov) };
}

const LIMIT_XABAR = 'Bugungi bepul limit tugadi. Ertaga yangilanadi — yoki o‘z API kalitingizni Sozlamalar → Akkaunt bo‘limiga kiriting (cheksiz).';
const SINOV_XABAR = 'Bepul 24 soatlik sinov muddati tugadi. Davom etish uchun Pro tarifga o‘ting: Akkaunt bo‘limidagi “Pro olmoqchiman” tugmasi orqali egasi bilan bog‘laning — yoki o‘z API kalitingizni kiriting.';

/** Rad etilgan so'rov uchun [status, javob-kodi, xabar]. */
function rad(s) {
  return s.sabab === 'sinov' ? [402, 'sinov_tugadi', SINOV_XABAR] : [429, 'kunlik_limit', LIMIT_XABAR];
}

module.exports = { PLANS, SINOV_MS, planOf, limitOf, sinovHolati, kun, holat, sarfla, rad, LIMIT_XABAR, SINOV_XABAR };
