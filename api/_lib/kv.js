// Ma'lumotlar ombori — Vercel serverless uchun.
//
// Asosiy yo'l: Upstash Redis (Vercel Marketplace'dagi bepul integratsiya) REST orqali —
// hech qanday npm bog'liqlik kerak emas, oddiy fetch. Env: UPSTASH_REDIS_REST_URL/TOKEN
// yoki Vercel KV nomlari (KV_REST_API_URL/KV_REST_API_TOKEN).
//
// Integratsiya hali ulanmagan bo'lsa DEMO rejim: xotiradagi Map. Sayt ishlayveradi,
// lekin ma'lumot deploy/instans almashganda yo'qoladi — javoblarda demo:true belgisi bor,
// sahifalar buni ogohlantirish sifatida ko'rsatadi.
const URL_ = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '';
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';
const demo = !URL_ || !TOKEN;

const mem = globalThis.__aisuhbatMem || (globalThis.__aisuhbatMem = new Map());

async function cmd(args) {
  const r = await fetch(URL_, {
    method: 'POST',
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify(args),
  });
  const j = await r.json();
  if (j.error) throw new Error('KV xatosi: ' + j.error);
  return j.result;
}

async function get(key) {
  if (demo) return mem.has(key) ? JSON.parse(mem.get(key)) : null;
  const r = await cmd(['GET', key]);
  return r == null ? null : JSON.parse(r);
}
async function set(key, val) {
  const s = JSON.stringify(val);
  if (demo) { mem.set(key, s); return; }
  await cmd(['SET', key, s]);
}
async function del(key) {
  if (demo) { mem.delete(key); return; }
  await cmd(['DEL', key]);
}

module.exports = { get, set, del, demo };
