// Local conversation history: one JSON file per session in userData/sessions/. Pure fs, no Electron.
const fs = require('fs');
const path = require('path');
const dates = require('./dates');

let dir = null;
const MAX_SESSIONS = 400;

function init(baseDir) {
  dir = path.join(baseDir, 'sessions');
  try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
}

function idFor(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}_${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

const ID_RE = /^[\w-]+$/;
function fileFor(id) {
  if (!dir) throw new Error('sessions not initialised');
  if (!ID_RE.test(String(id || ''))) throw new Error('bad id');
  return path.join(dir, id + '.json');
}

function save({ transcript, mode, engine, startedAt, endedAt, summary, mood, valence, intent }) {
  if (!dir) throw new Error('sessions not initialised');
  // Second-resolution ids collide when two short conversations start in the same second —
  // and a collision silently destroyed the earlier transcript. Take the next free name.
  let id = idFor(new Date(startedAt || Date.now()));
  for (let n = 2; fs.existsSync(path.join(dir, id + '.json')) && n < 100; n++) {
    id = idFor(new Date(startedAt || Date.now())) + '-' + n;
  }
  const rec = {
    id, mode: mode || 'call', engine: engine || 'live', intent: intent || 'free',
    startedAt: startedAt || new Date().toISOString(), endedAt: endedAt || new Date().toISOString(),
    durationSec: Math.max(0, Math.round((new Date(endedAt || Date.now()) - new Date(startedAt || Date.now())) / 1000)),
    turns: (transcript || []).length,
    summary: summary || '', mood: mood || '', valence: Number(valence) || 0,
    transcript: (transcript || []).map(t => ({ role: t.role === 'ai' ? 'ai' : 'user', text: String(t.text || '') })),
  };
  fs.writeFileSync(fileFor(id), JSON.stringify(rec, null, 1), 'utf8');
  prune();
  return rec;
}

function update(id, patch) {
  const p = fileFor(id);
  const rec = JSON.parse(fs.readFileSync(p, 'utf8'));
  Object.assign(rec, patch || {});
  fs.writeFileSync(p, JSON.stringify(rec, null, 1), 'utf8');
  return rec;
}

// Opening the history panel used to read and JSON.parse up to 400 transcript files, on the
// main process, every single time — including the full text of every conversation, only to
// throw it away and keep the header. Keyed by name + mtime, so an edited file is re-read and
// an untouched one is free.
const metaCache = new Map();   // filename -> { mtimeMs, meta }

function list() {
  if (!dir) return [];
  let files = [];
  try { files = fs.readdirSync(dir).filter(f => f.endsWith('.json')); } catch (_) { return []; }
  const out = [];
  const live = new Set(files);
  for (const f of files.sort().reverse()) {
    try {
      const st = fs.statSync(path.join(dir, f));
      const hit = metaCache.get(f);
      if (hit && hit.mtimeMs === st.mtimeMs) { out.push(hit.meta); continue; }
      const rec = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      const { transcript, ...meta } = rec;
      meta.preview = (transcript || []).find(t => t.role === 'user')?.text?.slice(0, 120) || '';
      metaCache.set(f, { mtimeMs: st.mtimeMs, meta });
      out.push(meta);
    } catch (_) {}
  }
  for (const k of metaCache.keys()) if (!live.has(k)) metaCache.delete(k);
  return out;
}

function get(id) {
  return JSON.parse(fs.readFileSync(fileFor(id), 'utf8'));
}

function remove(id) {
  const p = fileFor(id);
  try { fs.unlinkSync(p); } catch (_) {}
  metaCache.delete(path.basename(p));
}

function prune() {
  try {
    const files = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort();
    while (files.length > MAX_SESSIONS) {
      const f = files.shift();
      fs.unlinkSync(path.join(dir, f));
      metaCache.delete(f);
    }
  } catch (_) {}
}

function toText(rec, userName = 'Men', aiName = 'AI Suhbat', appName = 'AI Suhbat') {
  const head = `${appName} — suhbat ${rec.id.replace('_', ' ').replace(/(\d\d)(\d\d)(\d\d)$/, '$1:$2')}\nRejim: ${rec.mode} · Dvigatel: ${rec.engine} · Davomiylik: ${Math.round(rec.durationSec / 60)} daqiqa${rec.mood ? ` · Kayfiyat: ${rec.mood}` : ''}\n${rec.summary ? `Xulosa: ${rec.summary}\n` : ''}\n`;
  return head + rec.transcript.map(t => `${t.role === 'user' ? userName : aiName}: ${t.text}`).join('\n') + '\n';
}

// stats over saved sessions: streak of consecutive days ending today/yesterday, total minutes, count
function stats(items = list(), now = new Date()) {
  // startedAt is a UTC timestamp; the day keys below are local. Comparing the two directly
  // meant a late-night conversation counted as the previous day and broke the streak.
  const days = new Set(items.map(s => dates.dayKeyOf(s.startedAt || s.id)));
  let streak = 0;
  const cur = new Date(now);
  if (!days.has(dates.dayKey(cur))) cur.setDate(cur.getDate() - 1); // today's talk may not have happened yet
  while (days.has(dates.dayKey(cur))) { streak++; cur.setDate(cur.getDate() - 1); }
  const totalSec = items.reduce((s, x) => s + (x.durationSec || 0), 0);
  return { count: items.length, streak, totalMinutes: Math.round(totalSec / 60), days: days.size };
}

module.exports = { init, save, update, list, get, remove, toText, stats, idFor };
