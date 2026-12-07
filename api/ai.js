// AI proxy — foydalanuvchi kalit kiritmaydi, kalitlar SERVERDA (Vercel env).
// POST /api/ai {text, history:[{role,text}], mode:'maslahat'|'jarvis'}
// mode 'maslahat' — shu yerda javob beradi (sayt paneli va kalitsiz ilova uchun).
// mode 'jarvis'   — bu endpoint ishlatilmaydi: buyruq /api/cmd orqali qurilmaga boradi.
//
// MEHMON rejimi: akkauntsiz ham ishlaydi — brauzer x-mehmon id yuboradi, soatiga 3 ta
// so'rov bepul. Limit tugagach 402 + code 'mehmon_limit' qaytadi; sayt keyingi gaplarga
// AI'ni CHAQIRMASDAN lokal "top-3 imkoniyat + tariflar" javobini ko'rsatadi.
const { body, send, preflight } = require('./_lib/util');
const auth = require('./_lib/auth');
const users = require('./_lib/users');
const kv = require('./_lib/kv');
const plan = require('./_lib/plan');
const limit = require('./_lib/limit');

const MODELS = ['claude-sonnet-5-5', 'claude-haiku-5-5'];
const MEHMON_LIMIT = 3;
const MEHMON_OYNA = 3600 * 1000;   // 1 soat

module.exports = async (req, res) => {
  if (preflight(req, res)) return;
  if (req.method !== 'POST') return send(res, 405, { error: 'POST kerak' });
  const t = auth.fromReq(req);

  let mehmon = null;
  if (!t) {
    const mid = String(req.headers['x-mehmon'] || '').replace(/[^\w-]/g, '').slice(0, 40);
    if (!mid) return send(res, 401, { error: 'Kirish kerak' });
    // x-mehmon id'ni har safar yangilab limitni aylanib o'tishmasin: IP bo'yicha ham chek (soatiga ≤ 12).
    const addr = limit.ip(req);
    if (addr) {
      const r = await limit.hit('rl:mehmon:' + addr, limit.num(process.env.MEHMON_IP_LIMIT, 12), MEHMON_OYNA);
      if (!r.ok) return send(res, 402, { error: 'Bepul limit tugadi (soatiga 3 ta so‘rov).', code: 'mehmon_limit', resetAt: r.resetAt });
    }
    const key = 'mehmon:' + mid;
    const m = (await kv.get(key)) || { count: 0, resetAt: 0 };
    if (Date.now() > m.resetAt) { m.count = 0; m.resetAt = Date.now() + MEHMON_OYNA; }
    if (m.count >= MEHMON_LIMIT) {
      return send(res, 402, {
        error: 'Bepul limit tugadi (soatiga 3 ta so‘rov).',
        code: 'mehmon_limit', resetAt: m.resetAt,
      });
    }
    m.count++;
    await kv.set(key, m);
    mehmon = { qoldi: MEHMON_LIMIT - m.count, resetAt: m.resetAt };
  }

  const KEY = process.env.CLAUDE_KEY;
  const GKEY = process.env.GEMINI_KEY || process.env.GOOGLE_API_KEY;
  if (!KEY && !GKEY) {
    return send(res, 500, {
      error: 'Server hali sozlanmagan: AI kaliti (CLAUDE_KEY yoki GEMINI_KEY) qo‘shilmagan. Egasi Vercel → Settings → Environment Variables ga qo‘shishi kerak.',
      code: 'sozlanmagan',
    });
  }

  const { text, history, mode } = await body(req);
  if (!String(text || '').trim()) return send(res, 400, { error: 'Matn bo‘sh' });

  const u = t ? await users.byId(t.u) : null;
  // Akkaunt bilan kirgan, lekin 24 soatlik sinovi tugagan (Pro emas) — sayt chati ham to'xtaydi.
  if (t && !users.tokenOk(u, t)) return send(res, 401, { error: 'Bu qurilma uzilgan — qayta kiring', code: 'uzilgan' });
  if (u) {
    const sn = await plan.sinovHolati(u);
    if (sn && sn.tugadi) return send(res, 402, { error: plan.SINOV_XABAR, code: 'sinov_tugadi', holat: await plan.holat(u) });
  }
  const messages = [];
  for (const h of (Array.isArray(history) ? history : []).slice(-20)) {
    if (!h || !h.text) continue;
    const role = h.role === 'model' || h.role === 'assistant' ? 'assistant' : 'user';
    if (messages.length && messages[messages.length - 1].role === role) {
      messages[messages.length - 1].content += '\n' + h.text;
    } else messages.push({ role, content: String(h.text).slice(0, 4000) });
  }
  if (messages.length && messages[messages.length - 1].role === 'user') {
    messages[messages.length - 1].content += '\n' + text;
  } else messages.push({ role: 'user', content: String(text).slice(0, 4000) });
  if (messages[0].role !== 'user') messages.unshift({ role: 'user', content: '(suhbat boshlandi)' });

  const system =
    `Sen "AI Suhbat" yordamchisisan. Foydalanuvchi: ${u ? u.name || u.email : 'noma’lum'}. ` +
    'O‘zbek tilida (foydalanuvchi inglizcha yozsa — inglizcha) qisqa, aniq, natija-birinchi javob ber. ' +
    'Kirish so‘zlari yo‘q. ' +
    'Mahsulot haqida: AI Suhbat — Mac ilovasi (Windows tez orada), akkaunt bilan 2 ta qurilmada ishlaydi. Ilova kompyuterda ' +
    'ishni o‘zi bajaradi: fayl topish/tartiblash, dastur ochish va ekranni odamdek ishlatish, Chrome/Gmail, Telegram’dan o‘qish va yozish, ' +
    'Premiere Pro/After Effects’da montaj (kesish, matn, eksport), kalendar/eslatma, ovoz-ekran-oyna boshqaruvi, Shortcuts. ' +
    'Saytdan qurilmaga buyruq yuborsa bo‘ladi. Bu saytdagi chat faqat maslahat beradi — ishni o‘zi bajarmaydi; ish uchun ilovani yuklab olish kerak. ' +
    'Bunga aniq misollar keltir, lekin bo‘lmagan imkoniyatni va‘da qilma. Javob 4–6 qatordan oshmasin. ' +
    (mode === 'jarvis'
      ? 'Bu jarvis rejimi: kompyuterdagi ishlar ilova o‘rnatilgan qurilmada bajariladi — foydalanuvchiga saytdagi "Qurilmalar" bo‘limidan buyruq yuborishni ayt.'
      : 'Bu maslahat rejimi: savollarga javob berasan, yo‘l ko‘rsatasan.');

  let lastErr = 'Model javob bermadi';

  // Gemini zaxirasi: Claude kaliti yo‘q bo‘lsa (yoki Claude javob bermasa) shu ishlaydi.
  async function viaGemini() {
    for (const model of ['gemini-3.5-flash-lite', 'gemini-2.5-flash']) {
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': GKEY },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
            generationConfig: { maxOutputTokens: 1200 },
          }),
        });
        const data = await r.json();
        if (!r.ok) { lastErr = (data.error && data.error.message) || `HTTP ${r.status}`; continue; }
        const reply = ((((data.candidates || [])[0] || {}).content || {}).parts || []).map(p => p.text || '').join('').trim();
        if (!reply) { lastErr = 'Bo‘sh javob'; continue; }
        return { reply, model };
      } catch (e) { lastErr = e.message; }
    }
    return null;
  }
  if (!KEY) {
    const g = await viaGemini();
    if (g) {
      if (t) await users.logActivity(t.u, { kind: 'ai', text: `${mode || 'maslahat'}: ${String(text).slice(0, 80)}`, meta: { model: g.model } });
      return send(res, 200, { reply: g.reply, model: g.model, ...(mehmon ? { mehmon } : {}) });
    }
    return send(res, 502, { error: 'AI javob bermadi: ' + lastErr });
  }
  for (const model of MODELS) {
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': KEY, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model, max_tokens: 1200, system, messages }),
      });
      const data = await r.json();
      if (!r.ok) {
        lastErr = (data.error && data.error.message) || `HTTP ${r.status}`;
        if (r.status === 404 || (r.status === 400 && /model/i.test(lastErr))) continue;
        if (r.status === 429 || r.status >= 500) continue;
        return send(res, r.status, { error: lastErr });
      }
      const reply = (data.content || []).filter(p => p.type === 'text').map(p => p.text).join('').trim();
      const usage = data.usage || {};
      if (t) {
        await users.logActivity(t.u, {
          kind: 'ai', text: `${mode || 'maslahat'}: ${String(text).slice(0, 80)}`,
          meta: { in: usage.input_tokens, out: usage.output_tokens, model },
        });
      }
      return send(res, 200, { reply, model, usage, ...(mehmon ? { mehmon } : {}) });
    } catch (e) { lastErr = e.message; }
  }
  if (GKEY) {
    const g = await viaGemini();
    if (g) return send(res, 200, { reply: g.reply, model: g.model, ...(mehmon ? { mehmon } : {}) });
  }
  send(res, 502, { error: 'AI javob bermadi: ' + lastErr });
};
