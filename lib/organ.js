/* AI Suhbat — O'RGANISH QATLAMI (1.17.0)

   Egasi: "har bitta buyrug'imni soniyalar ichida internetdan qidirib, o'zi o'rganib
   yechadigan bo'lsin. 'O'rganaman' deb aytsin, 2 soniyami, 10 soniyami — farqi yo'q,
   o'rganib bajarsin."

   Nega kerak: model "Premiere'da proksi qanday yoqiladi?", "Telegram Web'da kanal
   qanday yaratiladi?" kabi ishning AYNAN qadamlarini bilmasa, ikki yo'ldan birini
   tanlardi — taxmin qilib noto'g'ri bosardi yoki "imkonim yo'q" derdi. Ikkalasi ham
   taqiqlangan (CLAUDE.md 6.4).

   Bu modul bitta ishni qiladi: VAZIFA → QISQA QADAMLAR RO'YXATI, va uni XOTIRAGA
   yozadi. Ikkinchi marta so'ralganda internetga umuman chiqilmaydi (0 soniya, offline
   ham ishlaydi) — ya'ni ilova ishlatilgani sari tezlashadi va mustaqillashadi.

   Modul toza: tarmoq ham, AI ham ICHIDA emas — `search` va `ask` tashqaridan beriladi
   (main.js ularni `lib/websearch.js` va `lib/gemini.js` ga ulaydi). Shu sabab butun
   mantiq tarmoqsiz test qilinadi (test/organ.test.js).
*/
'use strict';

const MAX_RECIPES = 60;        // xotira cheksiz o'smaydi (sinxron ham 900 KB bilan cheklangan)
const MAX_STEPS = 8;
const STEP_LEN = 200;

// O'zbekcha qo'shimchalar: "Premiere'da", "proksini", "yoqishni" — kalit so'z bitta bo'lishi
// uchun kesiladi. Ro'yxat uzunidan qisqasiga: "lardan" "dan"dan oldin yechilsin.
const SUFFIX = ['laringizni', 'larimizni', 'laringiz', 'larimiz', 'lardan', 'larga', 'larni',
  'lari', 'lar', 'ning', 'ni', 'ga', 'da', 'dan', 'da', 'ini', 'ida', 'idan', 'si', 'im', 'ing'];
// Ish mazmunini tashimaydigan so'zlar — kalitga kirmaydi.
const STOP = new Set(['men', 'sen', 'siz', 'biz', 'bu', 'shu', 'o‘sha', 'osha', 'uchun', 'bilan',
  'va', 'ham', 'endi', 'hozir', 'iltimos', 'menga', 'menga', 'qanday', 'qilib', 'qil', 'qilgin',
  'qilib', 'ber', 'bergin', 'kerak', 'mumkin', 'bo‘ladi', 'boladi', 'tez', 'yaxshi',
  'qilinadi', 'qilish', 'qilsa', 'bo‘lsa', 'bolsa', 'nima', 'nimaga']);

const lower = (t) => String(t == null ? '' : t).toLowerCase().replace(/ʼ|'|`|’/g, '‘');

/** So'zdan o'zbekcha qo'shimchani yechadi (faqat 4+ harfli o'zakda — "ga" so'zi qolsin). */
function stem(w) {
  let s = w;
  for (const suf of SUFFIX) {
    // O'zak kamida 5 harf qolsin: aks holda "proksi" dan "si" kesilib "prok" bo'lardi,
    // ya'ni qo'shimchasiz so'zning o'zi buzilardi.
    if (s.endsWith(suf) && s.length - suf.length >= 5) { s = s.slice(0, -suf.length); break; }
  }
  // "Premiere'da" → "premiere‘" — o'zakda osilib qolgan tutuq belgisi kalitni buzadi.
  return s.replace(/^‘+|‘+$/g, '');
}

/** Vazifadan barqaror kalit: tartiblangan, qo'shimchasiz, ma'noli so'zlar. */
function normKey(task) {
  const words = lower(task)
    .replace(/[^\p{L}\p{N}‘\s]+/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map(stem)
    // Raqam ma'no tashiydi ("1080p", "16:9", "2-chi") — uzunligidan qat'i nazar qoladi.
    .filter(w => (w.length > 2 || /\d/.test(w)) && !STOP.has(w));
  return Array.from(new Set(words)).sort().join(' ').slice(0, 90);
}

/** Ikki vazifa bir xilmi? So'zlar ustma-ustligi (Jaccard) bo'yicha. */
function similarity(a, b) {
  const A = new Set(normKey(a).split(' ').filter(Boolean));
  const B = new Set(normKey(b).split(' ').filter(Boolean));
  if (!A.size || !B.size) return 0;
  // STT va o'zbekcha qo'shimcha so'zni biroz o'zgartiradi ("premierda" ↔ "premiere"):
  // 5+ harfli so'zda prefiks mosligi ham hisoblanadi.
  const near = (w) => {
    if (B.has(w)) return true;
    for (const x of B) {
      const n = Math.min(w.length, x.length);
      if (n >= 5 && w.slice(0, n) === x.slice(0, n)) return true;
    }
    return false;
  };
  let hit = 0;
  for (const w of A) if (near(w)) hit++;
  return hit / Math.max(A.size, B.size);
}

const recipesOf = (mem) => (mem && Array.isArray(mem.recipes) ? mem.recipes : []);

/** Xotiradan mos retsept (0.6 dan yuqori o'xshashlik). Eng o'xshashi yutadi. */
function findRecipe(mem, task) {
  let best = null, score = 0;
  for (const r of recipesOf(mem)) {
    if (!r || !Array.isArray(r.steps) || !r.steps.length) continue;
    const s = r.key && r.key === normKey(task) ? 1 : similarity(r.task || r.key || '', task);
    if (s > score) { score = s; best = r; }
  }
  return score >= 0.6 ? Object.assign({ score: Number(score.toFixed(2)) }, best) : null;
}

function cleanSteps(steps) {
  return (Array.isArray(steps) ? steps : [])
    .map(s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map(s => (s.length > STEP_LEN ? s.slice(0, STEP_LEN - 1) + '…' : s))
    .slice(0, MAX_STEPS);
}

/** Retseptni xotiraga yozadi (bir xili ustiga yoziladi, eng eskisi tushadi). */
function addRecipe(mem, rec) {
  const m = mem && typeof mem === 'object' ? mem : {};
  const steps = cleanSteps(rec && rec.steps);
  const task = String((rec && rec.task) || '').trim();
  if (!task || !steps.length) return m;
  const key = normKey(task);
  const list = recipesOf(m).filter(r => r && r.key !== key);
  list.push({
    id: (rec && rec.id) || 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    key,
    task: task.slice(0, 140),
    app: String((rec && rec.app) || '').trim().slice(0, 40),
    steps,
    source: String((rec && rec.source) || '').slice(0, 200),
    at: (rec && rec.at) || new Date().toISOString(),
    uses: Number(rec && rec.uses) > 0 ? Number(rec.uses) : 1,
    ok: rec && rec.ok === false ? false : true,
  });
  m.recipes = list.slice(-MAX_RECIPES);
  return m;
}

/** Retsept ishlatildi — hisobini oshiradi (ko'p ishlatilgani xotirada qoladi). */
function useRecipe(mem, key) {
  const m = mem && typeof mem === 'object' ? mem : {};
  for (const r of recipesOf(m)) if (r && r.key === key) { r.uses = (Number(r.uses) || 0) + 1; r.at = new Date().toISOString(); }
  return m;
}

/** Qidiruv so'rovlari: avval aniq (dastur nomi bilan), keyin kengroq, keyin inglizcha. */
function buildQueries(task, opts = {}) {
  const app = String(opts.app || '').trim();
  const t = String(task || '').replace(/\s+/g, ' ').trim();
  const out = [];
  if (app) out.push(`${app} ${t} qanday qilinadi`);
  out.push(`${t} qanday qilinadi`);
  out.push(app ? `how to ${t} in ${app}` : `how to ${t}`);
  return out.filter(Boolean).slice(0, 3);
}

/** Qidiruv natijalaridan modelga beriladigan matn. */
function resultsText(results, snip = 400) {
  return (Array.isArray(results) ? results : []).slice(0, 6).map((r, i) => {
    const title = String((r && (r.title || r.name)) || '').trim();
    const text = String((r && (r.snippet || r.text || r.description)) || '').replace(/\s+/g, ' ').trim();
    const url = String((r && (r.url || r.link)) || '').trim();
    return `${i + 1}. ${title}\n${text.slice(0, snip)}\n${url}`;
  }).join('\n\n');
}

function condensePrompt(task, results, opts = {}) {
  const app = String(opts.app || '').trim();
  return [
    'Quyidagi internet natijalaridan AYNAN shu vazifani bajarish qadamlarini ajrat.',
    `VAZIFA: ${task}` + (app ? `\nDASTUR: ${app}` : ''),
    '',
    'QOIDALAR:',
    '- Faqat natijalarda BOR ma’lumotdan foydalan, o‘zingdan to‘qima.',
    '- 3–8 ta qadam, har biri BITTA aniq harakat (menyu nomi, tugma nomi, qisqartma bilan).',
    '- Qadamlar macOS uchun bo‘lsin; Windows yo‘riqnomasi bo‘lsa macOS muqobilini yoz.',
    '- O‘zbekcha yoz, lekin menyu/tugma nomlarini ASL tilida qoldir ("File › Export").',
    '- Natijalar vazifaga umuman aloqasiz bo‘lsa — bo‘sh ro‘yxat qaytar.',
    '',
    'NATIJALAR:',
    resultsText(results, Number(opts.snip) > 0 ? Number(opts.snip) : 400),
  ].join('\n');
}

const STEPS_SCHEMA = {
  type: 'OBJECT',
  properties: {
    steps: { type: 'ARRAY', items: { type: 'STRING' } },
    confidence: { type: 'NUMBER' },
  },
  required: ['steps'],
};

/**
 * Vazifani o'rganadi: avval XOTIRA, bo'lmasa INTERNET.
 *
 * @param {object} o
 * @param {string} o.task      — nima qilish kerak ("Premiere'da proksi yoqish")
 * @param {string} [o.app]     — qaysi dasturda
 * @param {object} [o.mem]     — xotira (recipes shu yerda)
 * @param {function} o.search  — async ({query, limit}) => {ok, results:[{title,snippet,url}], note}
 * @param {function} o.ask     — async ({prompt, schema}) => {steps:[], confidence}
 * @param {function} [o.ground] — zaxira: async ({query, task, app}) => {text, sources:[]}
 * @param {boolean} [o.fresh]  — true bo'lsa xotira o'tkazib yuboriladi (qayta o'rgan)
 * @returns {Promise<{ok, from:'xotira'|'internet', steps, source, ms, note?}>}
 */
async function learnHow(o = {}) {
  const t0 = Date.now();
  const task = String(o.task || '').replace(/\s+/g, ' ').trim();
  if (!task) return { ok: false, from: 'internet', steps: [], ms: 0, note: 'Vazifa aytilmadi.' };

  if (!o.fresh) {
    const hit = findRecipe(o.mem, task);
    if (hit) {
      return { ok: true, from: 'xotira', key: hit.key, steps: hit.steps, source: hit.source || '',
        ms: Date.now() - t0, learnedAt: hit.at };
    }
  }
  if (typeof o.search !== 'function' || typeof o.ask !== 'function') {
    return { ok: false, from: 'internet', steps: [], ms: Date.now() - t0,
      note: 'Internetdan o‘rganish ulanmagan.' };
  }

  const queries = buildQueries(task, { app: o.app });
  let results = [], used = '';
  for (const q of queries) {
    let r = null;
    try { r = await o.search({ query: q, limit: 5 }); } catch (e) { r = { ok: false, note: e.message }; }
    if (r && r.ok && Array.isArray(r.results) && r.results.length) { results = r.results; used = q; break; }
  }
  // Qidiruv sayti javob bermasa (bloklangan, limit, parser buzilgan) — modelning O'Z
  // qidiruvi (Gemini google_search). Brauzer ochilmaydi, qo'lsiz rejimda ham ishlaydi.
  let via = 'qidiruv';
  if (!results.length && typeof o.ground === 'function') {
    let g = null;
    try { g = await o.ground({ query: queries[0], task, app: o.app }); } catch (_) { g = null; }
    const text = String((g && g.text) || '').replace(/\s+/g, ' ').trim();
    const src = (Array.isArray(g && g.sources) ? g.sources : []).filter(Boolean);
    // MANBASIZ javob — modelning xotirasi, ya'ni taxmin. Qabul qilmaymiz.
    if (text && src.length) {
      results = [{ title: task, snippet: text, url: String(src[0]) }];
      used = queries[0];
      via = 'model qidiruvi';
    }
  }
  if (!results.length) {
    return { ok: false, from: 'internet', steps: [], ms: Date.now() - t0,
      note: 'Internetdan javob topilmadi — qadamlarni o‘zingdan to‘qima, egasidan so‘ra.' };
  }

  let ans = null;
  // Model qidiruvining javobi uzun matn (parcha emas) — kesib tashlamaymiz.
  const snip = via === 'qidiruv' ? 400 : 3000;
  try { ans = await o.ask({ prompt: condensePrompt(task, results, { app: o.app, snip }), schema: STEPS_SCHEMA }); }
  catch (e) { ans = null; }
  const steps = cleanSteps(ans && ans.steps);
  if (!steps.length) {
    return { ok: false, from: 'internet', steps: [], ms: Date.now() - t0, query: used,
      note: 'Topilgan sahifalardan aniq qadam chiqmadi.' };
  }
  const source = String((results[0] && (results[0].url || results[0].link)) || '').slice(0, 200);
  return { ok: true, from: 'internet', via, steps, source, query: used, ms: Date.now() - t0,
    confidence: ans && Number.isFinite(ans.confidence) ? ans.confidence : undefined };
}

/** Promptga qo'shiladigan blok: ilova NIMALARNI o'rganib bo'lgan. */
function recipeBlock(mem, opts = {}) {
  const limit = Number(opts.limit) > 0 ? Number(opts.limit) : 12;
  const list = recipesOf(mem).filter(r => r && r.task && Array.isArray(r.steps) && r.steps.length);
  if (!list.length) return '';
  const lines = list.slice(-limit).map(r => `- ${r.task}${r.app ? ` (${r.app})` : ''} — ${r.steps.length} qadam`);
  return ['O‘RGANIB OLGAN ISHLARIM (qadamlari xotirada, qayta qidirish SHART EMAS —',
    'learn_how({task}) ni chaqirsang xotiradan DARHOL qaytadi):', ...lines].join('\n');
}

module.exports = {
  normKey, similarity, findRecipe, addRecipe, useRecipe, buildQueries, condensePrompt,
  resultsText, cleanSteps, learnHow, recipeBlock, STEPS_SCHEMA, MAX_RECIPES, MAX_STEPS,
};
