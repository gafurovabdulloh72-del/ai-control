// Working without being asked.
//
// Everything else in this app runs because he pressed a button or spoke. This is the part
// that runs on its own: a brief in the morning, a sweep of his messages through the day,
// a wrap-up in the evening. It is deliberately conservative, because an assistant that
// interrupts or repeats itself gets switched off within a week:
//
//   - It never speaks over a live conversation; a run due during one waits.
//   - It notifies first and speaks only when he clicks — his choice, not an assumption.
//   - The watcher remembers what it already told him, so the same message is never
//     reported twice.
//   - It costs money per run, so the intervals are minutes, not seconds, and a run that
//     finds nothing says nothing at all.
//
// This module owns the schedule and the prompts. Running the agent, notifying and speaking
// belong to main.js, which passes them in — that keeps this file testable off a Mac.

const DEFAULTS = {
  enabled: false,
  morning: true,  morningAt: '08:30',
  evening: true,  eveningAt: '21:00',
  watch: true,    watchEveryMin: 60,
  watchFrom: '09:00', watchTo: '21:00',
};

/** "HH:MM" → minutes since midnight, or null when it is not a time. */
function hhmmToMin(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim());
  if (!m) return null;
  const h = +m[1], mi = +m[2];
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}
const minOfDay = (d) => d.getHours() * 60 + d.getMinutes();
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Which task, if any, is due now.
 * @param {object} cfg   merged autopilot settings
 * @param {object} state { lastRun: { morning: '2026-12-06', evening: '…', watch: <ms> } }
 * @param {Date}   now
 * @returns {'morning'|'evening'|'watch'|null}
 */
function due(cfg, state = {}, now = new Date()) {
  const c = { ...DEFAULTS, ...(cfg || {}) };
  if (!c.enabled) return null;
  const last = state.lastRun || {};
  const nowMin = minOfDay(now);
  const today = dayKey(now);

  // A fixed-time task fires once a day, and still fires if the Mac was asleep at the time —
  // a brief at 09:40 beats no brief because the lid was shut at 08:30.
  const fixed = (on, at, key) => {
    if (!on) return false;
    const t = hhmmToMin(at);
    if (t == null) return false;
    if (last[key] === today) return false;
    return nowMin >= t && nowMin < t + 180;
  };
  if (fixed(c.morning, c.morningAt, 'morning')) return 'morning';
  if (fixed(c.evening, c.eveningAt, 'evening')) return 'evening';

  if (c.watch) {
    const from = hhmmToMin(c.watchFrom), to = hhmmToMin(c.watchTo);
    const inHours = from == null || to == null ? true : (nowMin >= from && nowMin <= to);
    const every = Math.max(15, Number(c.watchEveryMin) || 60) * 60000;
    if (inHours && now.getTime() - (last.watch || 0) >= every) return 'watch';
  }
  return null;
}

/** When the next run would be, as a human sentence — the panel shows this. */
function nextRunText(cfg, state = {}, now = new Date()) {
  const c = { ...DEFAULTS, ...(cfg || {}) };
  if (!c.enabled) return 'O‘chiq';
  const parts = [];
  if (c.morning) parts.push(`ertalab ${c.morningAt}`);
  if (c.watch) parts.push(`har ${Math.max(15, Number(c.watchEveryMin) || 60)} daqiqada (${c.watchFrom}–${c.watchTo})`);
  if (c.evening) parts.push(`kechqurun ${c.eveningAt}`);
  return parts.length ? parts.join(' · ') : 'Hech narsa tanlanmagan';
}

// ---------- what each run asks for ----------

const COMMON = [
  'Bu avtomatik ish — foydalanuvchi so‘ramadi, sen o‘zing bajaryapsan. U hozir yoningda emas.',
  'Vositalardan foydalanib ma’lumotni O‘ZING yig‘. Savol berma, ruxsat so‘rama, hech narsa yozma va yuborma —',
  'bu faqat KUZATISH va XABAR BERISH ishi.',
  'Javobing to‘g‘ridan-to‘g‘ri unga aytiladi: qisqa, tirik gap bilan, 2-4 jumla. Sarlavha, ro‘yxat, belgi yo‘q.',
].join(' ');

const PROMPTS = {
  morning: [
    COMMON,
    '',
    'ERTALABKI XULOSA. Quyidagilarni ko‘r va eng muhimini ayt:',
    '- calendar_events bilan bugungi tadbirlarni;',
    '- reminders_list bilan bajarilmagan eslatmalarni;',
    '- Telegram va Gmail’da tunda kelgan, javob kutayotgan muhim xabar bor-yo‘qligini;',
    '- xotirangdagi ochiq masalalardan bugunga tegishlisini.',
    'Hammasini sanab chiqma — bugun uning diqqatini talab qiladigan 2-3 narsani ayt.',
  ].join('\n'),

  watch: [
    COMMON,
    '',
    'YOZISHMALARNI KUZATISH. Telegram va Gmail’ni ko‘rib chiq: javob kutayotgan yoki muhim',
    'yangi xabar bormi? Faqat HAQIQATAN muhimini ayt — reklama, bildirishnoma, odatiy guruh',
    'gaplari kerak emas.',
    'MUHIM: quyida sanab o‘tilganlar haqida allaqachon aytilgan, ularni QAYTA aytma.',
    'Yangi va muhim narsa bo‘lmasa, javob o‘rniga faqat shu so‘zni yoz: YANGILIK-YO‘Q',
  ].join('\n'),

  evening: [
    COMMON,
    '',
    'KECHQURUNGI YAKUN. Bugun nima bo‘lgani haqida qisqa yakun ayt:',
    '- recent_files bilan bugun ustida ishlagan fayllarini ko‘r;',
    '- bugungi suhbatlaringizdan nima muhim bo‘lganini esla;',
    '- ochiq masalalardan qaysi biri hamon turganini ayt.',
    'Oxirida ertangi kun uchun bitta aniq narsani taklif qil. Maqtov va umumiy gap yo‘q.',
  ].join('\n'),
};

const NOTHING = 'YANGILIK-YO‘Q';

/** The user-facing title of a notification for each kind of run. */
const TITLES = { morning: 'Ertalabki xulosa', watch: 'Yangi xabar', evening: 'Kunlik yakun' };

/**
 * Build the prompt for one run. For the watcher, what was already reported is appended so
 * the model can skip it — repeating yesterday's news is the fastest way to be muted.
 */
function promptFor(kind, { alreadyTold = [] } = {}) {
  let p = PROMPTS[kind] || PROMPTS.watch;
  if (kind === 'watch' && alreadyTold.length) {
    p += '\n\nALLAQACHON AYTILGAN:\n' + alreadyTold.slice(-12).map(t => '- ' + String(t).slice(0, 160)).join('\n');
  }
  return p;
}

/** Is this reply worth showing? A run that found nothing must stay silent. */
function worthTelling(kind, reply) {
  const t = String(reply || '').trim();
  if (!t) return false;
  if (kind === 'watch' && (t.includes(NOTHING) || t.replace(/[^\p{L}]/gu, '').length < 12)) return false;
  return true;
}

/** Short, stable fingerprint of a report, so the same news is not delivered twice. */
function fingerprint(text) {
  const t = String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  let h = 0;
  for (let i = 0; i < t.length; i++) { h = (h * 31 + t.charCodeAt(i)) >>> 0; }
  return `${t.length}:${h}`;
}

module.exports = { DEFAULTS, due, nextRunText, promptFor, worthTelling, fingerprint, hhmmToMin, dayKey, TITLES, NOTHING };
