'use strict';
// Baholash uchun: Gemini'ga kalitsiz (proxy o'zi kalit qo'yadi) JSON so'rov. Faqat dev/test.
// Bepul tarif 15 so'rov/daqiqa/model — shuning uchun so'rovlar orasida interval (RPM) saqlanadi.
const BASE = 'https://generativelanguage.googleapis.com/v1beta';
const RPM = Number(process.env.EVAL_RPM || 12);
let nextSlot = 0;
async function slot() {
  const gap = 60000 / RPM;
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + gap;
  if (at > now) await new Promise(r => setTimeout(r, at - now));
}
function makeAsk(model = process.env.EVAL_MODEL || 'gemini-3.5-flash-lite', think = process.env.EVAL_THINK || 'minimal') {
  const thinkingConfig = think === 'off' ? undefined
    : (/^2\./.test(model) ? { thinkingBudget: think === 'minimal' ? 0 : 512 } : { thinkingLevel: think });
  return async (prompt, schema) => {
    const gc = { temperature: 0.1, responseMimeType: 'application/json', responseSchema: schema };
    if (thinkingConfig) gc.thinkingConfig = thinkingConfig;
    const body = { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: gc };
    let last = '';
    for (let attempt = 0; attempt < 8; attempt++) {
      await slot();
      const res = await fetch(`${BASE}/models/${model}:generateContent`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      if (res.ok) {
        const d = await res.json();
        const t = (d.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
        return JSON.parse(t);
      }
      const txt = await res.text();
      last = 'HTTP ' + res.status;
      if (res.status === 429 || res.status >= 500) {
        const m = txt.match(/retry in ([\d.]+)s/i);
        const wait = m ? Math.min(65, Number(m[1]) + 1) * 1000 : 3000 * (attempt + 1);
        nextSlot = Math.max(nextSlot, Date.now() + wait);
        continue;
      }
      // 403 — deyarli har doim kalit yetib bormagani: proksi muhit o‘zgaruvchisi yo‘q
      // (NODE_USE_ENV_PROXY=1) yoki kalit berilmagan. Qayta urinish foyda bermaydi, sababini AYT.
      if (res.status === 403) {
        throw new Error('HTTP 403 — Gemini kaliti yetib bormadi. Konteynerda: ' +
          'NODE_USE_ENV_PROXY=1 node test/eval/run.js … (proksi kalitni o‘zi qo‘yadi). ' + txt.slice(0, 120));
      }
      throw new Error(last + ' ' + txt.slice(0, 200));
    }
    throw new Error('Gemini javob bermadi (' + last + ')');
  };
}
module.exports = { makeAsk };
