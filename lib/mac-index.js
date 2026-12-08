// "Learn this computer" — a local index of folders, projects, files and installed apps.
// Everything stays in the app's own data folder; nothing is uploaded. When the AI answers a
// question only the handful of matching rows travel to the model, never the whole index.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

// Folders that are noise, enormous, or none of our business.
const SKIP_DIRS = new Set([
  'node_modules', '.git', '.svn', '.hg', '.cache', '.npm', '.Trash', '.DS_Store',
  'Library', 'Applications', 'System', 'Volumes', 'private', 'opt', 'usr', 'bin', 'sbin',
  'venv', '.venv', '__pycache__', 'dist', 'build', 'DerivedData', '.gradle', '.m2',
  'Caches', 'Containers', 'CloudStorage.noindex',
]);

// Never indexed, never written to, never read — whatever the model asks for.
const FORBIDDEN = [
  /\/\.ssh(\/|$)/, /\/\.gnupg(\/|$)/, /\/Library\/Keychains(\/|$)/, /\/\.aws(\/|$)/,
  /\/\.config\/gh(\/|$)/, /\/\.netrc$/, /\/\.npmrc$/, /\/\.env(\.|$)/,
  /\/Library\/Application Support\/(Google|Firefox|com\.apple\.Safari)\//,
  /\/Library\/Cookies(\/|$)/, /\/\.docker\/config\.json$/, /id_rsa|id_ed25519/,
];

const KIND_BY_EXT = {
  video: ['mp4', 'mov', 'avi', 'mkv', 'm4v', 'mxf', 'webm', 'prores'],
  audio: ['mp3', 'wav', 'aiff', 'aac', 'm4a', 'flac', 'caf'],
  image: ['jpg', 'jpeg', 'png', 'gif', 'heic', 'webp', 'tiff', 'bmp', 'svg'],
  doc: ['pdf', 'doc', 'docx', 'pages', 'txt', 'md', 'rtf', 'key', 'ppt', 'pptx'],
  sheet: ['xls', 'xlsx', 'numbers', 'csv', 'tsv'],
  project: ['prproj', 'aep', 'psd', 'ai', 'indd', 'sketch', 'fig', 'blend', 'c4d'],
  code: ['js', 'ts', 'jsx', 'tsx', 'py', 'swift', 'go', 'rs', 'java', 'rb', 'php', 'html', 'css', 'json', 'sh'],
  archive: ['zip', 'rar', '7z', 'tar', 'gz', 'dmg', 'pkg'],
};
const EXT_KIND = {};
for (const [k, exts] of Object.entries(KIND_BY_EXT)) for (const e of exts) EXT_KIND[e] = k;

// Files that mark a folder as a real project
const PROJECT_MARKERS = ['.prproj', '.aep', 'package.json', '.git', '.xcodeproj', 'Cargo.toml', 'go.mod', 'requirements.txt'];

function isForbidden(p) {
  return FORBIDDEN.some(re => re.test(p));
}

function defaultRoots(home = os.homedir()) {
  const names = ['Desktop', 'Documents', 'Downloads', 'Movies', 'Music', 'Pictures',
    'Library/Mobile Documents/com~apple~CloudDocs'];
  return names.map(n => path.join(home, n)).filter(p => { try { return fs.statSync(p).isDirectory(); } catch (_) { return false; } });
}

function kindOf(name) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  return EXT_KIND[ext] || 'other';
}

/**
 * Walk the roots breadth-first with hard caps so a huge disk can never hang the app.
 * onProgress({ scanned, folder }) is called every so often so the UI can show life.
 */
function scan({ roots, maxFiles = 150000, maxDepth = 7, onProgress = null, signal = null } = {}) {
  const started = Date.now();
  const files = [];
  const folders = [];
  const projects = [];
  let scanned = 0, skipped = 0;

  const queue = (roots && roots.length ? roots : defaultRoots()).map(r => ({ dir: r, depth: 0 }));

  while (queue.length) {
    if (signal && signal.cancelled) break;
    if (files.length >= maxFiles) break;
    const { dir, depth } = queue.shift();
    if (isForbidden(dir)) { skipped++; continue; }

    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
    catch (_) { skipped++; continue; }

    let fileCount = 0;
    const names = [];
    for (const e of entries) {
      if (e.name.startsWith('.') && e.name !== '.git') continue;
      const full = path.join(dir, e.name);
      names.push(e.name);
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) { skipped++; continue; }
        if (depth < maxDepth) queue.push({ dir: full, depth: depth + 1 });
      } else if (e.isFile()) {
        if (isForbidden(full)) { skipped++; continue; }
        let st;
        try { st = fs.statSync(full); } catch (_) { continue; }
        files.push({ p: full, n: e.name, k: kindOf(e.name), s: st.size, m: Math.round(st.mtimeMs) });
        fileCount++;
        scanned++;
        if (onProgress && scanned % 2000 === 0) onProgress({ scanned, folder: dir });
      }
    }

    folders.push({ p: dir, d: depth, c: fileCount });

    // does this folder look like a project someone works in?
    const marker = PROJECT_MARKERS.find(m => names.some(n => n === m || n.endsWith(m)));
    const mediaHeavy = fileCount >= 8 && entries.filter(e => e.isFile() && ['video', 'image', 'audio'].includes(kindOf(e.name))).length >= 6;
    if (marker || mediaHeavy) {
      projects.push({
        p: dir,
        n: path.basename(dir),
        why: marker ? `belgi: ${marker}` : 'ko‘p media fayl',
        files: fileCount,
      });
    }
  }

  files.sort((a, b) => b.m - a.m);
  return {
    files, folders, projects,
    stats: { files: files.length, folders: folders.length, projects: projects.length, skipped, ms: Date.now() - started },
    roots: roots && roots.length ? roots : defaultRoots(),
    builtAt: new Date().toISOString(),
  };
}

// ---------- installed applications ----------
//
// Faqat /Applications ildizini o'qish YETMAYDI. Adobe dasturlari o'z papkasi ichida
// turadi: /Applications/Adobe Premiere Pro 2026/Adobe Premiere Pro 2026.app — ya'ni
// “Premier Pro'ni och” deganda ilova dasturni umuman topmasdi va “o‘rnatilmagan”
// deb aytardi, holbuki o'rnatilgan. Utilities (Terminal, Faollik monitori) ham xuddi
// shunday ichkarida. Shuning uchun bir qavat ichkariga ham kiramiz.
const APP_ROOTS = [
  '/Applications',
  '/Applications/Utilities',
  '/System/Applications',
  '/System/Applications/Utilities',
  '/System/Library/CoreServices',
];

function listApps() {
  const seen = new Set();
  const out = [];
  const add = (dir, name) => {
    const full = path.join(dir, name);
    if (seen.has(full)) return;
    seen.add(full);
    out.push({ name: name.replace(/\.app$/, ''), path: full });
  };
  const roots = APP_ROOTS.concat([
    path.join(os.homedir(), 'Applications'),
    path.join(os.homedir(), 'Applications/Chrome Apps.localized'),
  ]);
  for (const dir of roots) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { continue; }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      if (e.name.endsWith('.app')) { add(dir, e.name); continue; }
      // .app bo'lmagan papka — bir qavat ichiga qaraymiz (Adobe, ishlab chiquvchi papkalari).
      if (!e.isDirectory()) continue;
      const sub = path.join(dir, e.name);
      let inner;
      try { inner = fs.readdirSync(sub); } catch (_) { continue; }
      for (const n of inner) if (n.endsWith('.app')) add(sub, n);
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// ---------- search ----------
function score(row, terms, now) {
  const name = row.n.toLowerCase();
  const full = row.p.toLowerCase();
  let s = 0;
  for (const t of terms) {
    if (!t) continue;
    if (name === t) s += 100;
    else if (name.startsWith(t)) s += 60;
    else if (name.includes(t)) s += 40;
    else if (full.includes(t)) s += 15;
    else return -1;                       // every term must appear somewhere
  }
  const ageDays = (now - row.m) / 86400000;
  s += Math.max(0, 30 - ageDays / 3);     // recent files float up
  return s;
}

function search(index, query, { kind = null, limit = 20, since = null } = {}) {
  const terms = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const now = Date.now();
  const out = [];
  for (const row of index.files) {
    if (kind && row.k !== kind) continue;
    if (since && row.m < since) continue;
    const s = score(row, terms, now);
    if (s > 0) out.push({ ...row, _s: s });
  }
  out.sort((a, b) => b._s - a._s);
  return alive(out, limit);
}

// Indeks — suratga olingan holat. Fayl o'chirilgan yoki ko'chirilgan bo'lsa ham
// indeksda qolib ketadi: ilova “topdim” deb yo'lni aytadi, ochishga urinsa yiqiladi.
// Shuning uchun qaytarishdan oldin har bir yo'l borligi tekshiriladi.
function alive(rows, limit) {
  const out = [];
  for (const r of rows) {
    if (out.length >= limit) break;
    let st;
    try { st = fs.statSync(r.p); } catch (_) { continue; }
    out.push({
      path: r.p, name: r.n, kind: r.k,
      size: st.size,
      modified: new Date(st.mtimeMs).toISOString(),
    });
  }
  return out;
}

function recent(index, { days = 7, kind = null, limit = 20 } = {}) {
  const cut = Date.now() - days * 86400000;
  return alive(index.files.filter(r => r.m >= cut && (!kind || r.k === kind)), limit);
}

/** Indeks necha kun oldin tuzilgan? “Oxirgi 7 kun” javobi shunga bog'liq. */
function indexAgeDays(index) {
  const t = index && index.builtAt ? Date.parse(index.builtAt) : NaN;
  if (!Number.isFinite(t)) return null;
  return Math.max(0, (Date.now() - t) / 86400000);
}

// Spotlight as a fallback for anything the index missed (and for file contents).
function mdfind(query, { limit = 20, onlyIn = null } = {}) {
  return new Promise((resolve) => {
    const args = ['-name', query];
    if (onlyIn) args.unshift('-onlyin', onlyIn);
    execFile('mdfind', args, { timeout: 8000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
      if (err) return resolve([]);
      const rows = String(stdout).split('\n').filter(Boolean).filter(p => !isForbidden(p)).slice(0, limit);
      resolve(rows.map(p => ({ path: p, name: path.basename(p), kind: kindOf(p) })));
    });
  });
}

/** A short, human-readable brief the system prompt can carry — never the whole index. */
function brief(index, apps) {
  if (!index) return 'KOMPYUTER: hali o‘rganilmagan.';
  const byKind = {};
  for (const f of index.files) byKind[f.k] = (byKind[f.k] || 0) + 1;
  const topProjects = index.projects
    .slice()
    .sort((a, b) => b.files - a.files)
    .slice(0, 12)
    .map(p => `  - ${p.n} (${p.p}, ${p.files} fayl)`)
    .join('\n');
  const kinds = Object.entries(byKind).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}: ${n}`).join(', ');
  const appNames = (apps || []).slice(0, 60).map(a => a.name).join(', ');
  return [
    'BU KOMPYUTER HAQIDA (lokal indeks):',
    `  Skanerlangan: ${index.stats.files} fayl, ${index.stats.folders} papka, ${index.stats.projects} loyiha. Oxirgi yangilash: ${index.builtAt.slice(0, 16).replace('T', ' ')}`,
    `  Fayl turlari: ${kinds}`,
    '  Asosiy loyihalar:',
    topProjects || '  (topilmadi)',
    appNames ? `  O‘rnatilgan dasturlar: ${appNames}` : '',
    '  Fayl kerak bo‘lsa taxmin qilma — search_files vositasi bilan qidir.',
  ].filter(Boolean).join('\n');
}


// ---------- finding an app by the name a person would say ----------
//
// He says "Premier Pro'ni och". There is no app called that: the bundle is
// "Adobe Premiere Pro 2026". `open -a` is exact, so it failed and the assistant answered
// "Pro dasturini topa olmadim" — which is the kind of answer that makes the whole thing
// feel useless. Nobody says the full name of an application out loud, and he spells
// Premiere the Uzbek way. So the name is matched the way a person would match it.

// Words that carry no identity — a vendor prefix or a year is not what he means.
const APP_NOISE = /^(adobe|apple|microsoft|ms|google|the|app)$/;
const APP_VERSIONISH = /^(\d{4}|\d+(\.\d+)*|cc|cs\d*|v\d+|beta|preview|x|pro)$/;

// How he actually spells things, and the short names he uses.
const APP_ALIASES = {
  premier: 'premiere', premyer: 'premiere', primer: 'premiere', pr: 'premiere',
  ae: 'after effects', aftereffects: 'after effects', afterffects: 'after effects',
  ps: 'photoshop', fotoshop: 'photoshop', photoshop: 'photoshop',
  ai: 'illustrator', illustrator: 'illustrator',
  ame: 'media encoder', encoder: 'media encoder',
  brauzer: 'google chrome', xrom: 'google chrome', chrome: 'google chrome',
  telegram: 'telegram', tg: 'telegram',
  finder: 'finder', pochta: 'mail', mail: 'mail',
  kalendar: 'calendar', eslatmalar: 'reminders', qaydlar: 'notes',
  sozlamalar: 'system settings', settings: 'system settings',
  terminal: 'terminal', figma: 'figma',
};

function appTokens(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\.app$/, '')
    .replace(/[^a-z0-9\u0400-\u04ff]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/** Meaningful tokens only — vendor and version words drop out. */
function appCore(name) {
  const t = appTokens(name).filter(w => !APP_NOISE.test(w) && !APP_VERSIONISH.test(w));
  return t.length ? t : appTokens(name);
}

function expandQuery(q) {
  const raw = appTokens(q);
  const whole = raw.join(' ');
  if (APP_ALIASES[whole]) return appTokens(APP_ALIASES[whole]);
  const out = [];
  for (const w of raw) {
    const a = APP_ALIASES[w];
    if (a) out.push(...appTokens(a)); else out.push(w);
  }
  return out.filter(w => !APP_NOISE.test(w));
}

function editDistance(a, b) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 2) return 3;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let last = prev[0]; prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, last + (a[i - 1] === b[j - 1] ? 0 : 1));
      last = t;
    }
  }
  return prev[b.length];
}

/** Does this candidate token satisfy the query token? Prefix counts: "premier" → "premiere". */
function tokenHit(q, c) {
  if (q === c) return 1;
  if (c.startsWith(q) && q.length >= 3) return 0.92;
  if (q.startsWith(c) && c.length >= 3) return 0.85;
  if (q.length >= 4 && editDistance(q, c) <= 1) return 0.8;
  return 0;
}

function scoreApp(queryTokens, appName) {
  const core = appCore(appName);
  const all = appTokens(appName);
  if (!queryTokens.length) return 0;
  let total = 0;
  for (const q of queryTokens) {
    let best = 0;
    for (const c of core) best = Math.max(best, tokenHit(q, c));
    if (!best) for (const c of all) best = Math.max(best, tokenHit(q, c) * 0.7);
    if (!best) return 0;            // every word he said has to land somewhere
    total += best;
  }
  let score = (total / queryTokens.length) * 100;
  // Prefer the app whose own name is not mostly words he did not say.
  const extra = Math.max(0, core.length - queryTokens.length);
  score -= Math.min(18, extra * 6);
  if (core.join(' ') === queryTokens.join(' ')) score += 25;
  return score;
}

/**
 * Best installed app for a spoken name.
 * @returns {{app, score, alternatives}|null}
 */
function resolveApp(query, apps = listApps()) {
  const q = expandQuery(query);
  if (!q.length) return null;
  const scored = apps
    .map(a => ({ app: a, score: scoreApp(q, a.name) }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score || a.app.name.length - b.app.name.length);
  if (!scored.length) return null;
  return {
    app: scored[0].app,
    score: Math.round(scored[0].score),
    alternatives: scored.slice(1, 4).map(x => x.app.name),
  };
}

module.exports = {
  scan, search, recent, mdfind, listApps, brief, resolveApp, appCore, expandQuery,
  indexAgeDays, APP_ROOTS,
  defaultRoots, kindOf, isForbidden, FORBIDDEN, SKIP_DIRS, KIND_BY_EXT,
};
