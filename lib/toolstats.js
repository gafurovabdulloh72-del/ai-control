/* AI Suhbat — vosita IJROSI statistikasi (1.38.0).
   Nega: skaner (test/eval) faqat TUSHUNISHNI o'lchaydi; 190 vositaning qaysi biri egasining
   Mac'ida ROSTDAN yiqilayotganini hech nima sanamasdi — keyingi tuzatish to'lqinlari taxmin
   bilan mo'ljal olardi. Endi har chaqiriq kunlik chelakka yoziladi (7 kun saqlanadi) va
   `app_status what:'tools'` hisobot beradi: "oxirgi 7 kunda eng ko'p xato bergan vositalar".
   Sof mantiq — diskka yozishni chaqiruvchi (main.js) qiladi; shuning uchun Node'da testlanadi. */
'use strict';

const { dayKey, daysAgoKey } = require('./dates');

const KEEP_DAYS = 7;
const ERR_MAX = 160;          // oxirgi xato matni qisqa saqlanadi (jurnal emas)

/** Bo'sh holat. */
function make() { return { days: {} }; }

/** JSON'dan (buzuq/eski fayl ham yiqitmaydi). */
function fromJSON(raw) {
  const st = make();
  if (raw && typeof raw === 'object' && raw.days && typeof raw.days === 'object') {
    for (const [day, tools] of Object.entries(raw.days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !tools || typeof tools !== 'object') continue;
      st.days[day] = {};
      for (const [name, t] of Object.entries(tools)) {
        if (!t || typeof t !== 'object') continue;
        st.days[day][name] = {
          ok: Math.max(0, Number(t.ok) || 0),
          fail: Math.max(0, Number(t.fail) || 0),
          lastError: typeof t.lastError === 'string' ? t.lastError.slice(0, ERR_MAX) : '',
        };
      }
    }
  }
  return st;
}

function toJSON(st) { return { days: (st && st.days) || {} }; }

/** 7 kundan eski chelaklar o'chadi. O'ZGARTIRADI (st ni), qulaylik uchun st qaytadi. */
function prune(st, now = new Date()) {
  const edge = daysAgoKey(KEEP_DAYS - 1, now);   // shu kun bilan birga 7 ta kun qoladi
  for (const day of Object.keys(st.days)) if (day < edge) delete st.days[day];
  return st;
}

/** Bitta chaqiriq natijasi. ok=false bo'lsa error matni (bo'lsa) saqlanadi. */
function record(st, tool, ok, error, now = new Date()) {
  const name = String(tool || '').trim();
  if (!name) return st;
  const day = dayKey(now);
  const bucket = st.days[day] || (st.days[day] = {});
  const t = bucket[name] || (bucket[name] = { ok: 0, fail: 0, lastError: '' });
  if (ok) t.ok++;
  else {
    t.fail++;
    const e = String(error || '').trim();
    if (e) t.lastError = e.slice(0, ERR_MAX);
  }
  return prune(st, now);
}

/**
 * 7 kunlik hisobot: jami son, eng ko'p yiqilganlar (fail kamayish tartibida).
 * Hech narsa yozilmagan bo'lsa ham halol shakl qaytadi (null to'qilmaydi).
 */
function report(st, now = new Date(), { top = 5 } = {}) {
  prune(st, now);
  const sum = new Map();
  for (const tools of Object.values(st.days)) {
    for (const [name, t] of Object.entries(tools)) {
      const cur = sum.get(name) || { tool: name, ok: 0, fail: 0, lastError: '' };
      cur.ok += t.ok; cur.fail += t.fail;
      if (t.lastError) cur.lastError = t.lastError;   // keyingi kunniki eskisini yangilaydi
      sum.set(name, cur);
    }
  }
  const all = [...sum.values()];
  const calls = all.reduce((a, t) => a + t.ok + t.fail, 0);
  const fails = all.reduce((a, t) => a + t.fail, 0);
  const failing = all.filter(t => t.fail > 0)
    .sort((a, b) => b.fail - a.fail || (b.fail / (b.ok + b.fail)) - (a.fail / (a.ok + a.fail)))
    .slice(0, top)
    .map(t => ({ tool: t.tool, ok: t.ok, fail: t.fail, lastError: t.lastError }));
  return { days: Object.keys(st.days).length, calls, fails, failing };
}

/** O'zbekcha bir-ikki jumla: app_status / self_check uchun. */
function describe(rep) {
  if (!rep || !rep.calls) return 'Oxirgi 7 kunda vosita chaqirig‘i yozilmagan — hisobot hali bo‘sh.';
  if (!rep.fails) return `Oxirgi ${rep.days} kunda ${rep.calls} ta vosita chaqirig‘i — hammasi muvaffaqiyatli.`;
  const rows = rep.failing.map(t => `${t.tool}: ${t.fail} xato / ${t.ok + t.fail} chaqiriq${t.lastError ? ` (oxirgisi: ${t.lastError})` : ''}`);
  return `Oxirgi ${rep.days} kunda ${rep.calls} chaqiriqdan ${rep.fails} tasi xato. Eng ko‘p yiqilganlar — ${rows.join('; ')}.`;
}

module.exports = { make, fromJSON, toJSON, record, prune, report, describe, KEEP_DAYS };
