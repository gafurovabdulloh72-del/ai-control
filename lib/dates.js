// One place that decides what "today" means.
//
// Four separate parts of the app were calling `new Date().toISOString().slice(0, 10)` and
// treating the answer as today's date. That is the UTC date, and he is in Tashkent (UTC+5):
// every conversation between midnight and 05:00 local was filed under YESTERDAY. The journal
// showed the wrong day, the mood chart put two evenings in one bucket, and the streak counter
// compared those UTC strings against locally-built day keys, so a run of daily conversations
// could read as broken when it was not.
//
// A day, for a person, is the day on their own clock. Everything date-shaped in this app uses
// these two functions now.

/** Today on this machine's clock, as YYYY-MM-DD. */
function dayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** The local day key `n` days before `from` — for "everything since last week". */
function daysAgoKey(n, from = new Date()) {
  const d = new Date(from);
  d.setDate(d.getDate() - n);
  return dayKey(d);
}

/** The local day key of an ISO timestamp (or of a YYYY-MM-DD string, unchanged). */
function dayKeyOf(iso) {
  if (!iso) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso).slice(0, 10) : dayKey(d);
}

module.exports = { dayKey, daysAgoKey, dayKeyOf };
