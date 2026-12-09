// Long-term memory model (v2): facts, people, open follow-ups, journal of conversations, mood history.
// Pure functions (no Electron) so they can be unit-tested.

const dates = require('./dates');

const MAX_FACTS = 250;
const MAX_PEOPLE = 80;
const MAX_FOLLOWUPS = 30;
const MAX_JOURNAL = 150;
const MAX_MOODS = 200;
const MAX_LEXICON = 80;
const MAX_COMMANDS = 30;
const MAX_RECIPES = 60;        // o‘rganilgan ish qadamlari (lib/organ.js bilan bir xil)

// Local, not UTC: see lib/dates.js for why this mattered.
function today() { return dates.dayKey(); }

function makeId(prefix = 'f') {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function makeFact(text, date) {
  return { id: makeId('f'), text: String(text).trim(), date: date || today() };
}
function makePerson(p) {
  return { id: p.id || makeId('p'), name: String(p.name || '').trim(), relation: String(p.relation || '').trim(), notes: String(p.notes || '').trim(), date: p.date || today() };
}
function makeFollowUp(text, date) {
  return { id: makeId('u'), text: String(text).trim(), date: date || today() };
}

function empty() {
  return {
    version: 2,
    facts: [], people: [], followUps: [], journal: [], moods: [], lexicon: [], commands: [],
    // O'RGANILGAN ISHLAR (1.17.0): internetdan bir marta o'rganilgan qadamlar shu yerda
    // qoladi — ikkinchi marta internet SHART EMAS va boshqa kompyuterga sinxron bilan
    // o'tadi. Shakli: {id, key, task, app, steps[], source, at, uses, ok}. lib/organ.js.
    recipes: [],
    stats: { sessions: 0, lastSeen: null, firstSeen: null, addressForm: '' },
  };
}

function normalize(mem) {
  const base = empty();
  if (!mem || typeof mem !== 'object') return base;
  const out = { ...base, ...mem, version: 2 };
  out.facts = Array.isArray(mem.facts) ? mem.facts
    .filter(f => f && typeof f.text === 'string' && f.text.trim())
    .map(f => ({ id: f.id || makeId('f'), text: f.text.trim(), date: f.date || today() })) : [];
  out.people = Array.isArray(mem.people) ? mem.people
    .filter(p => p && typeof p.name === 'string' && p.name.trim())
    .map(makePerson) : [];
  out.followUps = Array.isArray(mem.followUps) ? mem.followUps
    .filter(u => u && typeof u.text === 'string' && u.text.trim())
    .map(u => ({ id: u.id || makeId('u'), text: u.text.trim(), date: u.date || today() })) : [];
  out.journal = Array.isArray(mem.journal) ? mem.journal
    .filter(j => j && typeof j.summary === 'string' && j.summary.trim())
    .map(j => ({ date: j.date || today(), mode: j.mode || 'live', summary: j.summary.trim(), mood: j.mood || '', valence: clampInt(j.valence, -2, 2, 0), energy: clampInt(j.energy, 0, 2, 1) })) : [];
  out.moods = Array.isArray(mem.moods) ? mem.moods
    .filter(m => m && m.date)
    .map(m => ({ date: m.date, mood: m.mood || '', valence: clampInt(m.valence, -2, 2, 0), energy: clampInt(m.energy, 0, 2, 1) })) : [];
  // Shaxsiy lug'at: "u shunday desa — aslida mana bu degani" (tushunuvchi qatlam shunga tayanadi).
  out.lexicon = Array.isArray(mem.lexicon) ? mem.lexicon
    .filter(l => l && typeof l.said === 'string' && l.said.trim() && typeof l.meant === 'string' && l.meant.trim())
    .map(l => ({ id: l.id || makeId('l'), said: l.said.trim(), meant: l.meant.trim(), date: l.date || today() }))
    .slice(-MAX_LEXICON) : [];
  // Doimiy buyruqlar xotirasi: egasi oldin nima buyurganini (eski suhbatlardan ham) saqlaydi, shunda
  // "o'shani/yana/anaqa/haligi" kabi ishoralar tez tushuniladi va takror buyruqlar darhol tanaladi.
  out.recipes = Array.isArray(mem.recipes) ? mem.recipes
    .filter(r => r && typeof r.task === 'string' && r.task.trim() && Array.isArray(r.steps) && r.steps.length)
    .map(r => ({
      id: r.id || makeId('r'),
      key: String(r.key || '').trim(),
      task: String(r.task).trim().slice(0, 140),
      app: String(r.app || '').trim().slice(0, 40),
      steps: r.steps.map(x => String(x == null ? '' : x).trim()).filter(Boolean).slice(0, 8),
      source: String(r.source || '').slice(0, 200),
      at: r.at || new Date().toISOString(),
      uses: Number(r.uses) > 0 ? Number(r.uses) : 1,
      ok: r.ok === false ? false : true,
    }))
    .filter(r => r.steps.length)
    .slice(-MAX_RECIPES) : [];
  out.commands = Array.isArray(mem.commands) ? mem.commands
    .filter(c => c && typeof c.goal === 'string' && c.goal.trim())
    .map(c => ({
      id: c.id || makeId('c'),
      said: String(c.said || '').trim(),
      goal: String(c.goal).trim(),
      app: String(c.app || '').trim(),
      place: Array.isArray(c.place) ? c.place.map(x => String(x || '').trim()).filter(Boolean) : [],
      at: c.at || new Date().toISOString(),
    }))
    .slice(-MAX_COMMANDS) : [];
  out.stats = { ...base.stats, ...(mem.stats || {}) };
  return out;
}

const sameSaid = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

/** Lug'atga juft qo'shadi; shu "said" bor bo'lsa yangi ma'noga almashtiradi. Yangi xotira qaytaradi. */
function addLexicon(mem, said, meant, date) {
  const m = normalize(mem);
  const s = String(said || '').trim(), t = String(meant || '').trim();
  if (!s || !t || sameSaid(s, t)) return m;
  m.lexicon = m.lexicon.filter(l => !sameSaid(l.said, s));
  m.lexicon.push({ id: makeId('l'), said: s, meant: t, date: date || today() });
  m.lexicon = m.lexicon.slice(-MAX_LEXICON);
  return m;
}

/** Bajarilgan buyruqni doimiy xotiraga yozadi (eng oxirgi MAX_COMMANDS tasi saqlanadi). Yangi xotira qaytaradi. */
function addCommand(mem, cmd) {
  const m = normalize(mem);
  const goal = String((cmd && cmd.goal) || '').trim();
  if (!goal) return m;
  const entry = {
    id: makeId('c'),
    said: String((cmd && cmd.said) || '').trim(),
    goal,
    app: String((cmd && cmd.app) || '').trim(),
    place: Array.isArray(cmd && cmd.place) ? cmd.place.map(x => String(x || '').trim()).filter(Boolean) : [],
    at: (cmd && cmd.at) || new Date().toISOString(),
  };
  // Ketma-ket bir xil ish (xuddi shu maqsad va dastur) — yangi qator ochmaymiz, faqat vaqtini yangilaymiz.
  const last = m.commands[m.commands.length - 1];
  if (last && sameFact(last.goal, entry.goal) && sameSaid(last.app, entry.app)) {
    last.at = entry.at;
    return m;
  }
  m.commands.push(entry);
  m.commands = m.commands.slice(-MAX_COMMANDS);
  return m;
}

function clampInt(v, lo, hi, dflt) {
  const n = Math.round(Number(v));
  if (Number.isNaN(n)) return dflt;
  return Math.max(lo, Math.min(hi, n));
}

function norm(s) { return String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); }
function sameFact(a, b) { return norm(a) === norm(b); }
function samePerson(a, b) { return norm(a) === norm(b); }

// Apply the JSON returned by the extraction model (see gemini.extractMemory for the schema).
// Returns { memory, added: { facts, people, followUps } }.
function applyExtraction(mem, result, { mode, replay = false } = {}) {
  const out = normalize(mem);
  const r = result || {};
  const added = { facts: [], people: [], followUps: [] };

  // ---- facts ----
  const removeIds = new Set(Array.isArray(r.remove_ids) ? r.remove_ids : []);
  out.facts = out.facts.filter(f => !removeIds.has(f.id));
  if (Array.isArray(r.updated_facts)) {
    for (const u of r.updated_facts) {
      if (!u || !u.id || typeof u.text !== 'string') continue;
      const f = out.facts.find(x => x.id === u.id);
      if (f) { f.text = u.text.trim(); f.date = today(); }
    }
  }
  if (Array.isArray(r.new_facts)) {
    for (const t of r.new_facts) {
      if (typeof t !== 'string' || !t.trim()) continue;
      if (out.facts.some(f => sameFact(f.text, t))) continue;
      const f = makeFact(t); out.facts.push(f); added.facts.push(f);
    }
  }
  if (out.facts.length > MAX_FACTS) out.facts = out.facts.slice(out.facts.length - MAX_FACTS);

  // ---- people ----
  if (Array.isArray(r.people)) {
    for (const p of r.people) {
      if (!p || typeof p.name !== 'string' || !p.name.trim()) continue;
      const existing = out.people.find(x => samePerson(x.name, p.name));
      if (existing) {
        if (p.relation && p.relation.trim()) existing.relation = p.relation.trim();
        if (p.notes && p.notes.trim()) {
          existing.notes = existing.notes && !existing.notes.includes(p.notes.trim()) ? `${existing.notes}; ${p.notes.trim()}` : p.notes.trim();
          if (existing.notes.length > 400) existing.notes = existing.notes.slice(existing.notes.length - 400);
        }
        existing.date = today();
      } else {
        const np = makePerson(p); out.people.push(np); added.people.push(np);
      }
    }
  }
  if (out.people.length > MAX_PEOPLE) out.people = out.people.slice(out.people.length - MAX_PEOPLE);

  // ---- follow-ups (open loops) ----
  const doneIds = new Set(Array.isArray(r.follow_ups_done) ? r.follow_ups_done : []);
  out.followUps = out.followUps.filter(u => !doneIds.has(u.id));
  if (Array.isArray(r.follow_ups_add)) {
    for (const t of r.follow_ups_add) {
      if (typeof t !== 'string' || !t.trim()) continue;
      if (out.followUps.some(u => sameFact(u.text, t))) continue;
      const u = makeFollowUp(t); out.followUps.push(u); added.followUps.push(u);
    }
  }
  if (out.followUps.length > MAX_FOLLOWUPS) out.followUps = out.followUps.slice(out.followUps.length - MAX_FOLLOWUPS);

  // ---- journal + mood ----
  const mood = typeof r.mood === 'string' ? r.mood.trim() : '';
  const valence = clampInt(r.valence, -2, 2, 0);
  const energy = clampInt(r.energy, 0, 2, 1);
  // A replay is re-reading a conversation already in the journal (the "learn again" button).
  // It may correct facts, but it is not a new conversation: counting it again would inflate
  // the session total and file today's date against something said last week.
  const already = out.journal.some(j => j.summary === (r.summary || '').trim());
  if (!replay && !already && typeof r.summary === 'string' && r.summary.trim()) {
    out.journal.push({ date: today(), mode: mode || 'live', summary: r.summary.trim(), mood, valence, energy });
    if (out.journal.length > MAX_JOURNAL) out.journal = out.journal.slice(out.journal.length - MAX_JOURNAL);
  }
  if (mood && !replay) {
    out.moods.push({ date: today(), mood, valence, energy });
    if (out.moods.length > MAX_MOODS) out.moods = out.moods.slice(out.moods.length - MAX_MOODS);
  }

  // ---- stats ----
  if (r.address_form === 'sen' || r.address_form === 'siz') out.stats.addressForm = r.address_form;
  if (!replay) {
    out.stats.sessions = (out.stats.sessions || 0) + 1;
    out.stats.lastSeen = new Date().toISOString();
  }
  if (!out.stats.firstSeen) out.stats.firstSeen = out.stats.lastSeen || new Date().toISOString();
  return { memory: out, added };
}

function mergeImport(current, incoming) {
  const a = normalize(current);
  const b = normalize(incoming);
  for (const f of b.facts) if (!a.facts.some(x => sameFact(x.text, f.text))) a.facts.push(f);
  for (const p of b.people) if (!a.people.some(x => samePerson(x.name, p.name))) a.people.push(p);
  for (const u of b.followUps) if (!a.followUps.some(x => sameFact(x.text, u.text))) a.followUps.push(u);
  const seenJ = new Set(a.journal.map(j => j.date + '|' + j.summary));
  for (const j of b.journal) if (!seenJ.has(j.date + '|' + j.summary)) a.journal.push(j);
  a.journal.sort((x, y) => x.date.localeCompare(y.date));
  for (const l of b.lexicon) {
    const mine = a.lexicon.find(x => sameSaid(x.said, l.said));
    if (!mine) a.lexicon.push(l);
    else if (l.date > mine.date) { mine.meant = l.meant; mine.date = l.date; }   // yangisi ustun
  }
  a.lexicon = a.lexicon.slice(-MAX_LEXICON);
  const seenM = new Set(a.moods.map(m => m.date + '|' + m.mood));
  for (const m of b.moods) if (!seenM.has(m.date + '|' + m.mood)) a.moods.push(m);
  a.moods.sort((x, y) => x.date.localeCompare(y.date));
  // O'rganilgan ishlar: kalit bo'yicha birlashadi, YANGI sanasi yutadi — boshqa
  // kompyuterda o'rganilgani shu Mac'ga ham o'tadi (1.17.0).
  const byKey = new Map(a.recipes.map(r => [r.key, r]));
  for (const r of b.recipes) {
    const old = byKey.get(r.key);
    if (!old) { a.recipes.push(r); byKey.set(r.key, r); continue; }
    if (String(r.at || '') > String(old.at || '')) Object.assign(old, r, { uses: Math.max(old.uses || 1, r.uses || 1) });
    else old.uses = Math.max(old.uses || 1, r.uses || 1);
  }
  a.recipes.sort((x, y) => String(x.at).localeCompare(String(y.at)));
  a.recipes = a.recipes.slice(-MAX_RECIPES);
  const seenC = new Set(a.commands.map(c => c.at + '|' + c.goal));
  for (const c of b.commands) if (!seenC.has(c.at + '|' + c.goal)) a.commands.push(c);
  a.commands.sort((x, y) => String(x.at).localeCompare(String(y.at)));
  a.commands = a.commands.slice(-MAX_COMMANDS);
  a.stats.sessions = Math.max(a.stats.sessions || 0, b.stats.sessions || 0);
  if (!a.stats.firstSeen || (b.stats.firstSeen && b.stats.firstSeen < a.stats.firstSeen)) a.stats.firstSeen = b.stats.firstSeen || a.stats.firstSeen;
  if (!a.stats.lastSeen || (b.stats.lastSeen && b.stats.lastSeen > a.stats.lastSeen)) a.stats.lastSeen = b.stats.lastSeen || a.stats.lastSeen;
  if (!a.stats.addressForm && b.stats.addressForm) a.stats.addressForm = b.stats.addressForm;
  return a;
}

function daysSince(iso) {
  if (!iso) return null;
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
}

// Human-readable block for the system prompt
function renderForPrompt(mem, { maxJournal = 10, maxMoods = 8 } = {}) {
  const m = normalize(mem);
  const lines = [];
  if (m.facts.length) {
    lines.push('FOYDALANUVCHI HAQIDA ESLAB QOLGANLARING:');
    for (const f of m.facts) lines.push(`- ${f.text}`);
  } else {
    lines.push('Hozircha foydalanuvchi haqida hech narsa eslab qolmagansan — bu birinchi suhbatlaringiz. Tanishishga shoshilma, so‘roq qilma; suhbat davomida tabiiy bilib olasan.');
  }
  if (m.people.length) {
    lines.push('', 'UNING HAYOTIDAGI ODAMLAR:');
    for (const p of m.people) lines.push(`- ${p.name}${p.relation ? ` (${p.relation})` : ''}${p.notes ? ` — ${p.notes}` : ''}`);
  }
  if (m.lexicon.length) {
    lines.push('', 'U SHUNDAY ATAYDI (shaxsiy lug‘at — shunga qarab tushun):');
    for (const l of m.lexicon.slice(-30)) lines.push(`- “${l.said}” = ${l.meant}`);
  }
  if (m.followUps.length) {
    lines.push('', 'OCHIQ QOLGAN MASALALAR (o‘rni kelganda bir marta so‘rab qo‘y, so‘roq qilma):');
    for (const u of m.followUps) lines.push(`- [${u.date}] ${u.text}`);
  }
  const recent = m.journal.slice(-maxJournal);
  if (recent.length) {
    lines.push('', 'OLDINGI SUHBATLAR KUNDALIGI (eskidan yangiga):');
    for (const j of recent) lines.push(`- [${j.date}] ${j.summary}${j.mood ? ` (kayfiyat: ${j.mood})` : ''}`);
  }
  const moods = m.moods.slice(-maxMoods);
  if (moods.length >= 2) {
    lines.push('', `KAYFIYAT TARIXI (oxirgi ${moods.length} suhbat): ` + moods.map(x => `${x.date.slice(5)}: ${x.mood}`).join(', ') + '.');
    const avg = moods.reduce((s, x) => s + x.valence, 0) / moods.length;
    const lastThree = moods.slice(-3);
    if (lastThree.length === 3 && lastThree.every(x => x.valence <= -1)) {
      lines.push('DIQQAT: oxirgi uch suhbatda kayfiyat og‘ir bo‘lgan. Buni bir marta, yumshoq va g‘amxo‘rlik bilan tilga ol; agar o‘rinli bo‘lsa ishongan odami yoki mutaxassis bilan gaplashishni yengil eslat — nasihat qilmay.');
    } else if (avg >= 1) {
      lines.push('Umuman kayfiyati yaxshi kelmoqda — buni sez va quvon.');
    }
  }
  const d = daysSince(m.stats.lastSeen);
  if (d !== null) {
    lines.push('');
    lines.push(d === 0 ? 'Oxirgi suhbat: bugun (yana qaytdi — buni tabiiy qabul qil).' : d === 1 ? 'Oxirgi suhbat: kecha.' : d <= 3 ? `Oxirgi suhbat: ${d} kun oldin.` : `Oxirgi suhbat: ${d} kun oldin — ancha vaqt bo‘ldi, buni yengil tilga olib, qanday o‘tganini so‘rash mumkin.`);
  }
  if (m.stats.sessions) lines.push(`Jami suhbatlar: ${m.stats.sessions}.`);
  return lines.join('\n');
}

/**
 * 1.22.0 — XOTIRADAN YOZUVNI O'CHIRISH ("shu faktni o'chir", "buni esingdan chiqar").
 * Ilgari xotiraga faqat YOZIB qo'yish mumkin edi: egasi noto'g'ri yozilgan faktni
 * aytganda ilova hech narsa qila olmasdi. `id` bo'lsa aynan shu yozuv, bo'lmasa
 * matni bo'yicha BITTA eng yaqin moslik o'chiriladi (ko'pini birdan o'chirmaydi).
 */
function forget(memory, { id = '', text = '' } = {}) {
  const m = normalize(memory);
  const needle = String(text || '').trim().toLowerCase();
  const wantId = String(id || '').trim();
  const fields = [['facts', 'fakt', (x) => x.text], ['people', 'odam', (x) => `${x.name || ''} ${x.notes || ''}`],
    ['followUps', 'bajarilmagan ish', (x) => x.text], ['lexicon', 'lug‘at', (x) => `${x.said || ''} ${x.meant || ''}`]];
  for (const [key, label, textOf] of fields) {
    const arr = Array.isArray(m[key]) ? m[key] : [];
    let i = -1;
    if (wantId) i = arr.findIndex((x) => x && String(x.id) === wantId);
    else if (needle) i = arr.findIndex((x) => String(textOf(x) || '').toLowerCase().includes(needle));
    if (i >= 0) {
      const gone = arr[i];
      const next = { ...m, [key]: arr.slice(0, i).concat(arr.slice(i + 1)) };
      return { removed: true, kind: label, text: String(textOf(gone) || '').slice(0, 200), memory: next };
    }
  }
  return { removed: false, kind: '', text: '', memory: m };
}

module.exports = {
  empty, normalize, makeFact, makePerson, makeFollowUp, applyExtraction, mergeImport, addLexicon, addCommand, renderForPrompt, forget,
  sameFact, daysSince, MAX_FACTS, MAX_JOURNAL, MAX_PEOPLE, MAX_FOLLOWUPS, MAX_MOODS, MAX_LEXICON, MAX_COMMANDS,
};
