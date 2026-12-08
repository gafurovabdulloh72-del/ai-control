// The hands: every concrete thing the assistant can do on this Mac.
// Each tool declares `danger` — anything destructive or outgoing stops and waits for the
// user to say yes. Writes are confined to allowed roots; credential paths are never touched.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile, spawn } = require('child_process');
const idx = require('./mac-index');
const ui = require('./mac-ui');
const adobe = require('./mac-adobe');
const recipes = require('./adobe-recipes');
const perms = require('./permissions');
const web = require('./mac-browser');
const sys = require('./mac-system');
const quiet = require('./mac-quiet');

const HOME = os.homedir();

function defaultWriteRoots() {
  return ['Desktop', 'Documents', 'Downloads', 'Movies', 'Music', 'Pictures']
    .map(n => path.join(HOME, n))
    .concat([path.join(HOME, 'Library/Mobile Documents/com~apple~CloudDocs')]);
}

function expand(p) {
  let s = String(p || '').trim();
  if (s.startsWith('~')) s = path.join(HOME, s.slice(1));
  return path.resolve(s);
}

/**
 * Resolve symlinks before judging a path.
 *
 * path.resolve() only flattens "..", it does not follow links. A symlink sitting in an
 * allowed folder — ~/Desktop/arxiv pointing at ~/.ssh — therefore passed both checks below:
 * the literal path is inside Desktop and is not itself a credential path, so a write
 * through it landed wherever the link pointed. The sandbox is the one guarantee left once
 * he turned confirmations off, so it has to judge the real destination.
 *
 * The file being written usually does not exist yet, so resolve the nearest ancestor that
 * does and re-attach the rest.
 */
function realPath(full) {
  let head = full;
  const tail = [];
  for (let i = 0; i < 64; i++) {
    try { return path.join(fs.realpathSync(head), ...tail.reverse()); }
    catch (_) {
      const parent = path.dirname(head);
      if (parent === head) return full;        // nothing on this path exists; judge it as written
      tail.push(path.basename(head));
      head = parent;
    }
  }
  return full;
}

/** Throws unless `p` sits inside one of the allowed roots and is not a credential path. */
function assertWritable(p, roots) {
  const full = realPath(expand(p));
  if (idx.isForbidden(full)) throw new Error(`Bu joyga tegmayman (maxfiy fayllar): ${full}`);
  const allowed = (roots && roots.length ? roots : defaultWriteRoots()).map(r => realPath(expand(r)));
  const ok = allowed.some(r => full === r || full.startsWith(r + path.sep));
  if (!ok) throw new Error(`"${full}" ruxsat berilgan papkalardan tashqarida. Sozlamalardan papka qo‘shing.`);
  return full;
}

function assertReadable(p) {
  const full = realPath(expand(p));
  if (idx.isForbidden(full)) throw new Error(`Bu faylni o‘qimayman (maxfiy): ${full}`);
  return full;
}

function run(cmd, args, { timeout = 15000, input = null } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile(cmd, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error((stderr || err.message || '').toString().trim().slice(0, 400)));
      resolve(String(stdout));
    });
    if (input != null) { child.stdin.write(input); child.stdin.end(); }
  });
}

const osa = (script) => run('osascript', ['-e', script], { timeout: 20000 });

// ---------- tool implementations ----------
// Every one returns a small plain object: what goes back to the model.

/** "Premiere", "premiere pro", "pr" … all mean the same app; be forgiving about the name. */
function appKey(v) {
  const s2 = String(v || '').toLowerCase().trim();
  if (/^(ae|after|after.?effects?)$/.test(s2) || s2.includes('after')) return 'ae';
  if (/^(pr|premiere|premiere.?pro|premier)$/.test(s2) || s2.includes('premier')) return 'premiere';
  throw new Error(`Qaysi dastur? "premiere" yoki "ae" deb ber (kelgani: "${v}")`);
}
const secs = (v, d) => Math.max(5, Math.min(1800, Number(v) || d)) * 1000;
const step = (ctx) => (ctx && typeof ctx.onProgress === 'function') ? ctx.onProgress : null;
/** The recipes return a JSON string from ExtendScript; hand back an object. */
function parseMaybeJson(v) {
  if (typeof v !== 'string') return v;
  try { return JSON.parse(v); } catch (_) { return { result: v }; }
}

/**
 * Sana/vaqtni AppleScript uchun BO'LAKLARGA ajratish.
 *
 * Nega: AppleScript'da `date "..."` satrni TIZIM MINTAQASI formatida o'qiydi. Mac ingliz
 * (Britaniya) yoki o'zbek mintaqasida bo'lsa "December 11, 2026 at 9:00:00 AM" xato beradi
 * yoki kun/oyni almashtirib yuboradi — eslatma boshqa kunga tushadi, egasi esa "qo'ydim"
 * degan javobni oladi. Shuning uchun satrni Node o'zi o'qiydi va AppleScript'ga faqat
 * RAQAMLAR beradi.
 * Qabul qiladi: "2026-12-11 09:00", "2026-12-11T09:00", "11.12.2026 9:00", "2026-12-11",
 * shuningdek inglizcha yozuvni ham (Date.parse zaxira sifatida).
 */
function parseWhen(input) {
  const s = String(input == null ? '' : input).trim();
  if (!s) return null;
  let y, mo, d, hh = 9, mi = 0;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2}))?/);
  if (m) {
    y = +m[1]; mo = +m[2]; d = +m[3];
    if (m[4] != null) { hh = +m[4]; mi = +m[5]; }
  } else if ((m = s.match(/^(\d{1,2})[.\/](\d{1,2})[.\/](\d{4})(?:[T ,]+(\d{1,2}):(\d{2}))?/))) {
    d = +m[1]; mo = +m[2]; y = +m[3];
    if (m[4] != null) { hh = +m[4]; mi = +m[5]; }
  } else {
    // Inglizcha yozuv ("December 11, 2026 at 9:00:00 AM") — " at " Date.parse'ni yiqitadi.
    const t = new Date(s.replace(/\bat\b/i, ' ').replace(/\s+/g, ' ').trim());
    if (isNaN(t.getTime())) return null;
    y = t.getFullYear(); mo = t.getMonth() + 1; d = t.getDate(); hh = t.getHours(); mi = t.getMinutes();
  }
  if (/\bPM\b/i.test(s) && hh < 12) hh += 12;
  if (/\bAM\b/i.test(s) && hh === 12) hh = 0;
  if (!(y >= 1970 && y <= 2200) || !(mo >= 1 && mo <= 12) || !(d >= 1 && d <= 31)
      || !(hh >= 0 && hh <= 23) || !(mi >= 0 && mi <= 59)) return null;
  return { y, mo, d, hh, mi };
}

/**
 * Bo'laklardan AppleScript sanasi. `set day to 1` birinchi — aks holda 31-kun turganda
 * oyni fevralga qo'ysak sana keyingi oyga sakrab ketadi (klassik AppleScript tuzog'i).
 */
function dateExpr(varName, argIndex) {
  return `set ${varName} to (current date)
set day of ${varName} to 1
set year of ${varName} to (item ${argIndex} of argv as integer)
set month of ${varName} to (item ${argIndex + 1} of argv as integer)
set day of ${varName} to (item ${argIndex + 2} of argv as integer)
set time of ${varName} to ((item ${argIndex + 3} of argv as integer) * hours + (item ${argIndex + 4} of argv as integer) * minutes)`;
}
const whenArgs = (w) => [w.y, w.mo, w.d, w.hh, w.mi];

const impl = {
  // ----- knowing -----
  async search_files({ query, kind, days, limit }, ctx) {
    const index = ctx.getIndex();
    let rows = index ? idx.search(index, query, { kind: kind || null, limit: limit || 15, since: days ? Date.now() - days * 86400000 : null }) : [];
    // Indeksdan hech narsa chiqmasa (yoki indeks eskirgan bo'lsa) Spotlight'dan so'raymiz —
    // u diskdagi HOZIRGI holatni biladi.
    if (!rows.length) rows = await idx.mdfind(query, { limit: limit || 15 });
    if (!rows.length) {
      return {
        count: 0, files: [],
        note: `"${String(query || '')}" bo‘yicha fayl topilmadi. Yo‘l yoki nomni O‘ZINGDAN `
          + 'TO‘QIMA — egasidan aniqroq nom yoki papkani so‘ra.',
      };
    }
    return { count: rows.length, files: rows };
  },

  async recent_files({ days, kind, limit }, ctx) {
    const index = ctx.getIndex();
    if (!index) return { count: 0, files: [], note: 'Indeks hali tuzilmagan' };
    const win = days || 7;
    const rows = idx.recent(index, { days: win, kind: kind || null, limit: limit || 15 });
    const age = idx.indexAgeDays(index);
    const out = { count: rows.length, files: rows };
    // Indeks — surat. 10 kun oldin tuzilgan indeks “oxirgi 1 kun” savoliga javob
    // bera olmaydi: u kundan keyin yaratilgan fayllarni ko'rmaydi. Ilgari bu jim
    // o'tib ketardi va ilova “bugun hech narsa yo'q” deb aytardi.
    if (age != null && age > Math.max(1, win * 0.5)) {
      out.indexAgeDays = Math.round(age * 10) / 10;
      out.note = `Indeks ${out.indexAgeDays} kun oldin tuzilgan — undan keyingi yangi fayllar `
        + 'bu ro‘yxatda YO‘Q. "Hech narsa yo‘q" demasdan, indeksni yangilashni taklif qil.';
    }
    return out;
  },

  async list_folder({ folder, limit }, ctx) {
    const full = assertReadable(folder);
    const entries = fs.readdirSync(full, { withFileTypes: true })
      .filter(e => !e.name.startsWith('.'))
      .slice(0, limit || 80)
      .map(e => ({ name: e.name, type: e.isDirectory() ? 'papka' : 'fayl' }));
    return { folder: full, count: entries.length, entries };
  },

  async read_text_file({ file, maxChars }, ctx) {
    const full = assertReadable(file);
    const st = fs.statSync(full);
    if (st.size > 8 * 1024 * 1024) throw new Error('Fayl juda katta (8 MB dan ortiq)');
    const text = fs.readFileSync(full, 'utf8').slice(0, maxChars || 6000);
    return { file: full, chars: text.length, text };
  },

  async list_projects({ limit }, ctx) {
    const index = ctx.getIndex();
    if (!index) return { count: 0, projects: [] };
    const rows = index.projects.slice().sort((a, b) => b.files - a.files).slice(0, limit || 20);
    return { count: rows.length, projects: rows };
  },

  async list_apps({ query }, ctx) {
    let apps = ctx.getApps() || idx.listApps();
    if (query) { const q = String(query).toLowerCase(); apps = apps.filter(a => a.name.toLowerCase().includes(q)); }
    return { count: apps.length, apps: apps.slice(0, 60) };
  },

  async whats_open() {
    // DIQQAT: AppleScript'da `{"a","b"} as string` — "ab". Ro'yxat ajratuvchisi
    // standart holda BO'SH satr, shuning uchun eski kod "ChromeTelegramFinder" degan
    // bitta yopishgan satr qaytarardi va "qaysi dasturlar ochiq" javobi axlat bo'lardi.
    const script = `
      set AppleScript's text item delimiters to linefeed
      tell application "System Events"
        set frontApp to name of first application process whose frontmost is true
        set outList to {}
        repeat with p in (application processes whose background only is false)
          set end of outList to (name of p)
        end repeat
      end tell
      set outText to outList as text
      set AppleScript's text item delimiters to ""
      return frontApp & linefeed & "--" & linefeed & outText`;
    const out = String(await osa(script)).replace(/\r/g, '\n');
    const [front, rest] = out.split('\n--\n');
    return {
      frontmost: (front || '').trim(),
      running: (rest || '').split('\n').map(x => x.trim()).filter(Boolean),
    };
  },

  async front_document() {
    const script = `
      tell application "System Events"
        set p to first application process whose frontmost is true
        set appName to name of p
        try
          set w to name of front window of p
        on error
          set w to ""
        end try
      end tell
      return appName & "||" & w`;
    const out = (await osa(script)).trim();
    const [app, win] = out.split('||');
    return { app: (app || '').trim(), window: (win || '').trim() };
  },

  async calendar_events({ days }) {
    const n = Math.max(1, Math.min(30, days || 1));
    const script = `
      set outText to ""
      set startDate to current date
      set endDate to startDate + (${n} * days)
      tell application "Calendar"
        repeat with c in calendars
          repeat with e in (every event of c whose start date is greater than startDate and start date is less than endDate)
            set outText to outText & (summary of e) & " @ " & ((start date of e) as string) & linefeed
          end repeat
        end repeat
      end tell
      return outText`;
    const out = await osa(script);
    const events = String(out).split('\n').map(s => s.trim()).filter(Boolean);
    return { days: n, count: events.length, events };
  },

  async reminders_list({ limit }) {
    const script = `
      set outText to ""
      tell application "Reminders"
        repeat with r in (reminders whose completed is false)
          set outText to outText & (name of r) & linefeed
        end repeat
      end tell
      return outText`;
    const out = await osa(script);
    const items = String(out).split('\n').map(s => s.trim()).filter(Boolean).slice(0, limit || 30);
    return { count: items.length, reminders: items };
  },

  async notes_search({ query, limit }) {
    // Qidiruv so'zi argv orqali: "Reels qoidalari" kabi o'zbekcha so'z skript ichida
    // buzilib ketsa, eslatma BOR bo'lsa ham "topilmadi" degan yolg'on javob chiqadi.
    const body = `set q to item 1 of argv
      set outText to ""
      tell application "Notes"
        repeat with n in (notes whose name contains q)
          set outText to outText & (name of n) & linefeed
        end repeat
      end tell
      return outText`;
    const out = await quiet.osaArgs(body, [String(query || '')], 20000);
    const items = String(out).split('\n').map(s => s.trim()).filter(Boolean).slice(0, limit || 20);
    return { count: items.length, notes: items };
  },

  // iMessage / SMS that synced from the iPhone. Read-only, straight from the local database.
  async messages_search({ query, limit }) {
    const db = path.join(HOME, 'Library/Messages/chat.db');
    if (!fs.existsSync(db)) throw new Error('Xabarlar bazasi topilmadi');
    const q = String(query || '').replace(/'/g, "''");
    const sql = `SELECT datetime(m.date/1000000000 + strftime('%s','2001-01-01'),'unixepoch','localtime') AS t,
       COALESCE(h.id,'men') AS who, m.is_from_me, substr(m.text,1,300) AS txt
       FROM message m LEFT JOIN handle h ON m.handle_id=h.ROWID
       WHERE m.text LIKE '%${q}%' ORDER BY m.date DESC LIMIT ${Math.min(50, limit || 15)};`;
    const out = await run('sqlite3', ['-readonly', '-separator', '\u0001', db, sql], { timeout: 20000 });
    const rows = String(out).split('\n').filter(Boolean).map(line => {
      const [t, who, fromMe, txt] = line.split('\u0001');
      return { time: t, who: fromMe === '1' ? 'men' : who, text: txt };
    });
    return { count: rows.length, messages: rows };
  },

  async contacts_search({ query, limit }) {
    const body = `set q to item 1 of argv
      set outText to ""
      tell application "Contacts"
        repeat with p in (people whose name contains q)
          set ph to ""
          try
            set ph to value of first phone of p
          end try
          set outText to outText & (name of p) & " — " & ph & linefeed
        end repeat
      end tell
      return outText`;
    const out = await quiet.osaArgs(body, [String(query || '')], 20000);
    const items = String(out).split('\n').map(s => s.trim()).filter(Boolean).slice(0, limit || 20);
    return { count: items.length, contacts: items };
  },

  // Kept as an alias so older prompts and saved sessions keep working; see_screen is the
  // one the model is told about, because it also reports the coordinate space.
  take_screenshot: () => ui.lookScreen({}),

  async clipboard_get() {
    const out = await run('pbpaste', []);
    const text = String(out);
    // Bufer bo'sh bo'lsa yoki ichida RASM/FAYL bo'lsa, pbpaste bo'sh qaytaradi.
    // Ilgari bu {text:""} bo'lib ketardi va ilova yo jim qolardi, yo o'zidan to'qib
    // aytardi. Endi holat ochiq aytiladi.
    if (!text.trim()) {
      return {
        text: '', empty: true,
        note: 'Nusxa olish buferida MATN yo‘q. Rasm yoki fayl nusxa olingan bo‘lishi '
          + 'mumkin — matnni o‘zingdan to‘qima, shuni aytib qo‘y.',
      };
    }
    return { text: text.slice(0, 4000), chars: text.length, truncated: text.length > 4000 };
  },

  // ----- qurilmani chuqur boshqarish -----
  system_status: () => sys.systemStatus(),
  set_volume: (a) => sys.setVolume(a),
  set_brightness: (a) => sys.setBrightness(a),
  set_appearance: (a) => sys.setAppearance(a),
  lock_screen: () => sys.lockScreen(),
  sleep_mac: () => sys.sleepMac(),
  arrange_windows: (a) => sys.arrangeWindows(a),
  run_shortcut: (a) => sys.runShortcut(a),
  list_shortcuts: (a) => sys.listShortcuts(a),
  open_with: (a) => sys.openWith(a),
  clipboard_history: (a) => sys.clipboardHistory(a),
  async remember_phrase({ said, meant }, ctx) {
    if (!said || !meant) throw new Error('said va meant kerak');
    if (!ctx || typeof ctx.rememberPhrase !== 'function') return { remembered: false, note: 'Bu rejimda lug‘at yozilmaydi' };
    ctx.rememberPhrase(String(said).slice(0, 80), String(meant).slice(0, 120));
    return { remembered: true, said, meant };
  },

  // ----- doing -----
  async open_path({ file }) {
    const full = assertReadable(file);
    if (!fs.existsSync(full)) throw new Error(`Topilmadi: ${full}`);
    await run('open', [full]);
    return { opened: full };
  },

  async reveal_in_finder({ file }) {
    const full = assertReadable(file);
    await run('open', ['-R', full]);
    return { revealed: full };
  },

  // `open -a` is an exact match, so "Premier Pro'ni och" used to fail outright. Match the
  // name the way a person means it, and say which app was actually opened.
  async open_app({ app }, ctx) {
    const want = String(app || '').trim();
    if (!want) throw new Error('dastur nomi kerak');
    const hit = idx.resolveApp(want, (ctx && ctx.getApps && ctx.getApps()) || idx.listApps());
    if (!hit) {
      await run('open', ['-a', want]).catch(() => {
        throw new Error(`"${want}" nomli dastur topilmadi. list_apps bilan o‘rnatilganlarini ko‘r.`);
      });
      return { opened: want };
    }
    await run('open', ['-a', hit.app.path]);
    return hit.app.name.toLowerCase() === want.toLowerCase()
      ? { opened: hit.app.name }
      : { opened: hit.app.name, asked: want };
  },

  async quit_app({ app }, ctx) {
    const want = String(app || '').trim();
    const hit = idx.resolveApp(want, (ctx && ctx.getApps && ctx.getApps()) || idx.listApps());
    const name = hit ? hit.app.name : want;
    await quiet.osaArgs('tell application (item 1 of argv) to quit', [name], 20000);
    return { quit: name };
  },

  async new_folder({ folder }, ctx) {
    const full = assertWritable(folder, ctx.writeRoots());
    fs.mkdirSync(full, { recursive: true });
    return { created: full };
  },

  async move_file({ from, to }, ctx) {
    const src = assertWritable(from, ctx.writeRoots());
    let dst = assertWritable(to, ctx.writeRoots());
    if (fs.existsSync(dst) && fs.statSync(dst).isDirectory()) dst = path.join(dst, path.basename(src));
    if (fs.existsSync(dst)) throw new Error(`Manzilda allaqachon shu nomli fayl bor: ${dst}`);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.renameSync(src, dst);
    return { from: src, to: dst };
  },

  async rename_file({ file, newName }, ctx) {
    const src = assertWritable(file, ctx.writeRoots());
    const clean = String(newName).replace(/[/\\]/g, '');
    const dst = path.join(path.dirname(src), clean);
    if (fs.existsSync(dst)) throw new Error(`Shu nom band: ${clean}`);
    fs.renameSync(src, dst);
    return { from: src, to: dst };
  },

  async write_text_file({ file, text }, ctx) {
    const full = assertWritable(file, ctx.writeRoots());
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, String(text ?? ''), 'utf8');
    return { written: full, bytes: Buffer.byteLength(String(text ?? '')) };
  },

  async trash_file({ file }, ctx) {                                   // danger
    const full = assertWritable(file, ctx.writeRoots());
    // Yo'l argv orqali: o'zbekcha nomli fayl ("Reels — qoida.txt") skript ichida buzilib
    // ketsa Finder uni topmaydi va "o'chirdim" degan yolg'on javob chiqadi.
    await quiet.osaArgs('tell application "Finder" to delete POSIX file (item 1 of argv)', [full], 20000);
    return { trashed: full, note: 'Chiqindi qutisiga tashlandi — qaytarib olish mumkin' };
  },

  async clipboard_set({ text }) {
    const want = String(text ?? '');
    await run('pbcopy', [], { input: want });
    // pbcopy xatoliksiz tugashi nusxa olinganini bildirmaydi (bufer band bo'lishi,
    // boshqa dastur ustidan yozishi mumkin). Shuning uchun o'qib tekshiramiz.
    let got = '';
    try { got = String(await run('pbpaste', [])); } catch (_) { got = ''; }
    const ok = got === want || got.replace(/\n$/, '') === want.replace(/\n$/, '');
    if (!ok) {
      return {
        copied: false, chars: want.length,
        note: 'Buferga yozdim, lekin qayta o‘qiganda mos kelmadi — "nusxa oldim" deb '
          + 'qat’iy aytma.',
      };
    }
    return { copied: true, chars: want.length };
  },


  async reminder_add({ text, when }) {
    const t = String(text);
    if (!when) {
      await quiet.osaArgs('set t to item 1 of argv\ntell application "Reminders" to make new reminder with properties {name:t}', [t], 25000);
      return { added: t, when: null };
    }
    const w = parseWhen(when);
    if (!w) throw new Error(`Vaqtni tushunmadim: "${when}". "2026-12-11 09:00" ko‘rinishida ber.`);
    const body = `set t to item 1 of argv
${dateExpr('dt', 2)}
tell application "Reminders" to make new reminder with properties {name:t, remind me date:dt}`;
    await quiet.osaArgs(body, [t, ...whenArgs(w)], 25000);
    const iso = `${w.y}-${String(w.mo).padStart(2, '0')}-${String(w.d).padStart(2, '0')} ${String(w.hh).padStart(2, '0')}:${String(w.mi).padStart(2, '0')}`;
    return { added: t, when: iso };
  },

  async calendar_add({ title, when, minutes }) {                      // danger
    const t = String(title);
    const dur = Math.max(5, Math.min(600, minutes || 60));
    const w = parseWhen(when);
    if (!w) throw new Error(`Vaqtni tushunmadim: "${when}". "2026-12-11 09:00" ko‘rinishida ber.`);
    await quiet.osaArgs(`set t to item 1 of argv
${dateExpr('dt', 2)}
tell application "Calendar"
  tell calendar 1
    make new event with properties {summary:t, start date:dt, end date:(dt + (${dur} * minutes))}
  end tell
end tell`, [t, ...whenArgs(w)], 25000);
    const iso = `${w.y}-${String(w.mo).padStart(2, '0')}-${String(w.d).padStart(2, '0')} ${String(w.hh).padStart(2, '0')}:${String(w.mi).padStart(2, '0')}`;
    return { added: t, when: iso, minutes: dur };
  },

  async note_add({ title, body }) {
    // Sarlavha va matn argv orqali: ilgari qo'shtirnoqlar O'CHIRIB tashlanardi va
    // UTF-8 belgilar ("–", "’") buzilib ketardi.
    const t = String(title || 'AI Suhbat');
    const b = String(body || '').replace(/\n/g, '<br>');
    await quiet.osaArgs(`set t to item 1 of argv
set b to item 2 of argv
tell application "Notes" to make new note at folder 1 of account 1 with properties {name:t, body:b}`, [t, b], 25000);
    return { added: t };
  },

  // Fon rejimi zinapoyasi mac-ui ichida: maydonga qiymat yozish → dasturga hodisa →
  // (faqat egasi tegmayotganda) fokusni qarzga olish. Ilgari bu yerda to'g'ridan-to'g'ri
  // `keystroke` bor edi, ya'ni matn HAR DOIM egasining oldidagi dasturga tushardi.
  type_text: (a) => ui.type(a),                                        // danger

  // ----- the screen itself -----
  // Thin pass-throughs to lib/mac-ui.js; the interesting logic lives there.
  see_screen: ({ window_only, app }) => ui.lookScreen({ window: !!window_only, app: app || '' }),
  read_window: (a) => ui.uiTree(a),
  read_text_on_screen: (a) => ui.screenText(a),
  find_on_screen: (a) => ui.findOnScreen(a),

  // When a screen tool fails for want of a macOS permission, the assistant should open the
  // right pane itself instead of describing a path the user then has to hunt for.
  async check_permissions() {
    const p = await perms.checkAll();
    if (p.platform !== 'darwin') return { note: p.note || 'faqat macOS' };
    const missing = p.items.filter(i => i.granted === false).map(i => i.title);
    const unknown = p.items.filter(i => i.granted !== true && i.granted !== false).map(i => i.title);
    return {
      permissions: p.items.map(i => ({ id: i.id, title: i.title, granted: i.granted })),
      missing,
      note: missing.length
        ? `Berilmagan: ${missing.join(', ')}. open_permission_settings bilan oynani o'zing och va `
          + `foydalanuvchi yoqqandan keyin ilovani QAYTA ISHGA TUSHIRISH kerakligini ayt.`
        : (unknown.length ? `Aniqlanmadi: ${unknown.join(', ')}` : 'Hamma ruxsat berilgan.'),
    };
  },

  // Ad-hoc signing means every update is a new identity to macOS, so the row in System
  // Settings can read "on" while applying to the previous build. This re-asks properly.
  async request_screen_permission() {
    const r = await perms.requestScreen();
    return { ok: r.ok, note: r.note };
  },

  async open_permission_settings({ which }) {
    const id = ['accessibility', 'screen', 'fullDisk', 'automation'].includes(which) ? which : 'accessibility';
    await perms.openPane(id);
    return {
      opened: id,
      note: 'Sozlamalar oynasi ochildi. Foydalanuvchi AI Suhbat yonidagi tugmani yoqishi, '
        + 'ro‘yxatda bo‘lmasa "+" bilan qo‘shishi, keyin ilovani butunlay yopib qayta ochishi kerak.',
    };
  },
  // Egasi hozir klaviatura/sichqon ustidami? Ekranga tegadigan har qanday ishdan OLDIN
  // shuni so'rash kerak: band bo'lsa ko'rinmas yo'ldan boriladi yoki ish kutib turadi.
  async user_busy({ idle_seconds } = {}) {
    const need = Math.max(3, Math.min(600, Number(idle_seconds) || 20));
    const r = await quiet.userBusy(need);
    return {
      busy: r.busy, idleSeconds: r.idleSeconds, frontApp: await quiet.frontApp(),
      note: r.busy
        ? `Egasi ishlayapti (${r.idleSeconds} s oldin tekkan) — ekraniga TEGMA. Faqat fon usullari: `
          + 'focus_app (fonda ochadi), read_window, click element bilan, type_text app bilan.'
        : `Egasi ${r.idleSeconds} s dan beri tegmagan — zarur bo‘lsa fokusni bir lahzaga olsa bo‘ladi.`,
    };
  },
  click: (a) => ui.click(a),
  press_keys: (a) => ui.press(a),
  scroll: (a) => ui.scroll(a),
  menu_click: (a) => ui.menu(a),
  focus_app: (a) => ui.focusApp(a),
  list_windows: (a) => ui.windows(a),
  wait: (a) => ui.wait(a),

  // One spoken line mid-task ("Premiere ochilyapti"), so a two-minute job is not two minutes
  // of silence. Not a reply: the loop carries on after it.
  say_progress: (a, ctx) => {
    const text = String(a.text || '').trim().replace(/\s+/g, ' ').slice(0, 160);
    if (!text) throw new Error('Matn bo‘sh');
    if (ctx && typeof ctx.sayProgress === 'function') ctx.sayProgress(text);
    return { said: text };
  },

  // ----- Premiere Pro and After Effects -----
  // His own bridge panels are already running inside both apps and watch a command folder.
  // That reaches the timeline itself, so editing work does not have to be mimed through
  // clicks on a screenshot.
  adobe_status: (a) => adobe.status(appKey(a.app)),
  adobe_commands: (a) => adobe.commands(appKey(a.app), a.query || ''),
  // Opening Premiere can take a couple of minutes inside a single tool call, so these pass a
  // progress channel through: silence that long reads as a hang.
  adobe_open: (a, ctx) => adobe.ensureReady(appKey(a.app), { onStep: step(ctx) })
    .then(r => ({ ...r, ...adobe.status(appKey(a.app)) })),
  adobe_open_project: (a) => adobe.openProject(appKey(a.app), a.file),
  adobe_do: (a, ctx) => adobe.run(appKey(a.app), a.command, a.args || {},
    { timeoutMs: secs(a.timeout_sec, 120), onStep: step(ctx) }),
  adobe_script: (a, ctx) => adobe.script(appKey(a.app), a.code,
    { timeoutMs: secs(a.timeout_sec, 120), onStep: step(ctx) }),

  // Cutting is the job he asks for most and the one the model kept inventing methods for,
  // so it is a tool with tested code behind it rather than something written from memory.
  premiere_cut: async (a, ctx) => {
    const parts = Number(a.parts) || 0;
    const at = Array.isArray(a.at_seconds) ? a.at_seconds.map(Number).filter(n => Number.isFinite(n) && n > 0) : [];
    if (!parts && !at.length) throw new Error('parts (nechta bo‘lak) yoki at_seconds (vaqtlar) kerak');
    const code = at.length ? recipes.razorAt(at) : recipes.splitIntoParts(parts);
    const raw = await adobe.script('premiere', code, { timeoutMs: secs(a.timeout_sec, 180), onStep: step(ctx) });
    return parseMaybeJson(raw);
  },
  premiere_clips: async (a, ctx) =>
    parseMaybeJson(await adobe.script('premiere', recipes.listClips(a.track || 0),
      { timeoutMs: 90000, onStep: step(ctx) })),
  premiere_inspect: async (a, ctx) =>
    parseMaybeJson(await adobe.script('premiere', recipes.inspect(),
      { timeoutMs: 90000, onStep: step(ctx) })),

  // ----- the browser -----
  // Chrome answers to scripting, so the web is reached by reading the page and clicking
  // elements by name — not by hunting for them in a screenshot. Gmail, search and any web
  // app become usable this way.
  open_web: (a) => web.openUrl(a),
  list_tabs: () => web.tabs(),
  focus_tab: (a) => web.focusTab(a),
  // Reading a page should never be blocked on a Chrome preference: if scripting is off,
  // read the pixels instead. Less precise, but the answer still arrives.
  async read_web_page(a) {
    try { return await web.readPage(a); }
    catch (e) {
      const r = await ui.screenText({ force_ocr: true, limit: (a && a.limit) || 160 });
      return { ...r, note: 'Sahifa ekrandan o‘qildi (brauzer skripti o‘chiq). '
        + 'Aniqroq bo‘lishi uchun enable_browser_js ishlat.' };
    }
  },
  click_web: (a) => web.clickText(a),
  fill_web: (a) => web.fillField(a),
  scroll_web: (a) => web.scrollPage(a),
  web_search: (a) => web.search(a),
  browser_status: () => web.status(),
  enable_browser_js: () => web.enableJsFromAppleEvents(),
  run_web_js: async ({ code }) => ({ result: String(await web.js(code)).slice(0, 4000) }),

  async run_applescript({ script }) {                                  // danger
    const out = await osa(String(script));
    return { output: String(out).slice(0, 2000) };
  },

  async run_shell({ command }) {                                       // danger
    const out = await run('/bin/sh', ['-c', String(command)], { timeout: 30000 });
    return { output: String(out).slice(0, 4000) };
  },
};

// ---------- declarations handed to the model ----------
// `danger: true` => the app stops and asks the user before running it.
const TOOLS = [
  { name: 'search_files', danger: false, description: 'Kompyuterdan fayl qidirish (nom bo‘yicha). Fayl kerak bo‘lsa doim shuni ishlat, yo‘lni taxmin qilma.',
    parameters: { type: 'OBJECT', properties: { query: { type: 'STRING', description: 'qidiruv so‘zi' }, kind: { type: 'STRING', description: 'video|audio|image|doc|sheet|project|code|archive' }, days: { type: 'INTEGER', description: 'faqat oxirgi N kun' }, limit: { type: 'INTEGER' } }, required: ['query'] } },
  { name: 'recent_files', danger: false, description: 'Oxirgi kunlarda o‘zgargan fayllar.',
    parameters: { type: 'OBJECT', properties: { days: { type: 'INTEGER' }, kind: { type: 'STRING' }, limit: { type: 'INTEGER' } } } },
  { name: 'list_folder', danger: false, description: 'Papka ichidagi fayllar ro‘yxati.',
    parameters: { type: 'OBJECT', properties: { folder: { type: 'STRING' }, limit: { type: 'INTEGER' } }, required: ['folder'] } },
  { name: 'read_text_file', danger: false, description: 'Matnli faylni o‘qish (txt, md, json, kod).',
    parameters: { type: 'OBJECT', properties: { file: { type: 'STRING' }, maxChars: { type: 'INTEGER' } }, required: ['file'] } },
  { name: 'list_projects', danger: false, description: 'Kompyuterdagi loyiha papkalari.',
    parameters: { type: 'OBJECT', properties: { limit: { type: 'INTEGER' } } } },
  { name: 'list_apps', danger: false, description: 'O‘rnatilgan dasturlar.',
    parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' } } } },
  { name: 'whats_open', mac: true, danger: false, description: 'Hozir qaysi dasturlar ochiq va qaysi biri oldinda.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'front_document', mac: true, danger: false, description: 'Hozir oldinda turgan dastur va uning oynasi nomi (qaysi fayl ustida ishlayotgani).', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'calendar_events', mac: true, danger: false, description: 'Kalendardagi yaqin kunlar tadbirlari.',
    parameters: { type: 'OBJECT', properties: { days: { type: 'INTEGER' } } } },
  { name: 'reminders_list', mac: true, danger: false, description: 'Bajarilmagan eslatmalar.', parameters: { type: 'OBJECT', properties: { limit: { type: 'INTEGER' } } } },
  { name: 'notes_search', mac: true, danger: false, description: 'Notes ilovasidan yozuv qidirish.',
    parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' }, limit: { type: 'INTEGER' } }, required: ['query'] } },
  { name: 'messages_search', mac: true, danger: false, description: 'iMessage/SMS yozishmalardan qidirish (telefondan sinxronlangan).',
    parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' }, limit: { type: 'INTEGER' } }, required: ['query'] } },
  { name: 'contacts_search', mac: true, danger: false, description: 'Kontaktlardan odam qidirish.',
    parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' }, limit: { type: 'INTEGER' } }, required: ['query'] } },
  { name: 'take_screenshot', mac: true, danger: false, description: 'Ekran rasmini olib, o‘zing ko‘rish. Foydalanuvchi "ekranimda nima" desa yoki biror narsani ko‘rish kerak bo‘lsa.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'clipboard_get', mac: true, danger: false, description: 'Nusxa olingan matnni o‘qish.', parameters: { type: 'OBJECT', properties: {} } },

  { name: 'open_path', mac: true, danger: false, description: 'Faylni yoki papkani ochish.',
    parameters: { type: 'OBJECT', properties: { file: { type: 'STRING' } }, required: ['file'] } },
  { name: 'reveal_in_finder', mac: true, danger: false, description: 'Faylni Finder’da ko‘rsatish.',
    parameters: { type: 'OBJECT', properties: { file: { type: 'STRING' } }, required: ['file'] } },
  { name: 'open_app', mac: true, danger: false, description: 'Dasturni ochish.',
    parameters: { type: 'OBJECT', properties: { app: { type: 'STRING' } }, required: ['app'] } },
  { name: 'quit_app', mac: true, danger: false, description: 'Dasturni yopish.',
    parameters: { type: 'OBJECT', properties: { app: { type: 'STRING' } }, required: ['app'] } },
  { name: 'new_folder', danger: false, description: 'Yangi papka yaratish.',
    parameters: { type: 'OBJECT', properties: { folder: { type: 'STRING' } }, required: ['folder'] } },
  { name: 'move_file', danger: false, description: 'Faylni ko‘chirish.',
    parameters: { type: 'OBJECT', properties: { from: { type: 'STRING' }, to: { type: 'STRING' } }, required: ['from', 'to'] } },
  { name: 'rename_file', danger: false, description: 'Fayl nomini o‘zgartirish.',
    parameters: { type: 'OBJECT', properties: { file: { type: 'STRING' }, newName: { type: 'STRING' } }, required: ['file', 'newName'] } },
  { name: 'clipboard_set', mac: true, danger: false, description: 'Matnni nusxa olish buferiga qo‘yish.',
    parameters: { type: 'OBJECT', properties: { text: { type: 'STRING' } }, required: ['text'] } },
  { name: 'reminder_add', mac: true, danger: false, description: 'Eslatma qo‘shish.',
    parameters: { type: 'OBJECT', properties: { text: { type: 'STRING' }, when: { type: 'STRING', description: 'Mac vaqti bo‘yicha "YYYY-MM-DD HH:MM", masalan "2026-12-11 09:00"' } }, required: ['text'] } },
  { name: 'note_add', mac: true, danger: false, description: 'Notes ilovasiga yozuv qo‘shish.',
    parameters: { type: 'OBJECT', properties: { title: { type: 'STRING' }, body: { type: 'STRING' } }, required: ['title'] } },

  { name: 'write_text_file', danger: true, description: 'Matnli fayl yozish yoki ustiga yozish.',
    parameters: { type: 'OBJECT', properties: { file: { type: 'STRING' }, text: { type: 'STRING' } }, required: ['file', 'text'] } },
  { name: 'trash_file', mac: true, danger: true, description: 'Faylni chiqindi qutisiga tashlash.',
    parameters: { type: 'OBJECT', properties: { file: { type: 'STRING' } }, required: ['file'] } },
  { name: 'calendar_add', mac: true, danger: true, description: 'Kalendarga tadbir qo‘shish.',
    parameters: { type: 'OBJECT', properties: { title: { type: 'STRING' },
      when: { type: 'STRING', description: 'Mac vaqti bo‘yicha "YYYY-MM-DD HH:MM", masalan "2026-12-11 09:00"' },
      minutes: { type: 'INTEGER' } }, required: ['title', 'when'] } },
  { name: 'type_text', mac: true, danger: true,
    description: 'Matn yozish. `app` BERILSA fon rejimida ishlaydi: matn o‘sha dasturning maydoniga '
      + 'to‘g‘ridan-to‘g‘ri yoziladi, egasining oldidagi dasturga bitta ham harf tushmaydi. '
      + '`app` berilmasa matn OLDINDAGI dasturga ketadi — egasi ishlayotgan bo‘lsa uning ishini buzadi, shuning uchun doim `app` ber. '
      + '`element` — maydon nomi (read_window beradi); `replace: true` — eskisini o‘chirib yozadi.',
    parameters: { type: 'OBJECT', properties: {
      text: { type: 'STRING' }, app: { type: 'STRING', description: 'qaysi dasturga — doim ber' },
      element: { type: 'STRING', description: 'maydon nomi' }, replace: { type: 'BOOLEAN' } }, required: ['text'] } },
  { name: 'run_applescript', mac: true, danger: true, description: 'AppleScript ishga tushirish — boshqa vosita yetmagandagina.',
    parameters: { type: 'OBJECT', properties: { script: { type: 'STRING' } }, required: ['script'] } },
  { name: 'run_shell', danger: true, description: 'Terminal buyrug‘i — eng oxirgi chora.',
    parameters: { type: 'OBJECT', properties: { command: { type: 'STRING' } }, required: ['command'] } },

  // ----- the screen itself: any app, the way a person uses it -----
  // These exist because the tools above only reach apps with a scripting dictionary.
  // Telegram, browsers, Figma, Premiere — most of what he actually uses — are reached here.
  { name: 'see_screen', mac: true, danger: false,
    description: 'Ekranni o‘z ko‘zi bilan ko‘rish (rasm). `app` bersang — FAQAT o‘sha dasturning oynasi olinadi, '
      + 'u boshqa oynalar ostida tursa ham, va oyna oldinga chiqarilmaydi: egasining qolgan ishi rasmga tushmaydi. '
      + 'Shuning uchun egasi ishlayotganda doim `app` bilan ishlat.',
    parameters: { type: 'OBJECT', properties: {
      app: { type: 'STRING', description: 'faqat shu dasturning oynasi (tavsiya)' },
      window_only: { type: 'BOOLEAN', description: 'faqat oldindagi oyna' } } } },
  { name: 'read_window', mac: true, danger: false,
    description: 'Oyna ichidagi tugma/maydon/matnlar ro‘yxati va koordinatalari. `app` bersang dastur FONDA tursa ham o‘qiladi — '
      + 'egasining ekraniga tegilmaydi. Nomi bo‘yicha bosish uchun eng ishonchli yo‘l; fon rejimida koordinata o‘rniga shuni ishlat.',
    parameters: { type: 'OBJECT', properties: { app: { type: 'STRING' }, limit: { type: 'INTEGER' } } } },
  { name: 'read_text_on_screen', mac: true, danger: false,
    description: 'Ekrandagi barcha matnni o‘qish (chat, sahifa, ro‘yxat). Avval oyna ichidan, bo‘lmasa ekran rasmidan (OCR) o‘qiydi — shuning uchun Telegram, brauzer, hamma dasturda ishlaydi. Telegramdan nimadir topish kerak bo‘lsa shuni ishlat.',
    parameters: { type: 'OBJECT', properties: { app: { type: 'STRING' }, limit: { type: 'INTEGER' },
      force_ocr: { type: 'BOOLEAN', description: 'oyna ichini o‘tkazib yuborib to‘g‘ridan-to‘g‘ri ekrandan o‘qish' } } } },
  { name: 'find_on_screen', mac: true, danger: false,
    description: 'Ekrandan matnni topib, bosish koordinatasini qaytaradi. Chatni, qatorni yoki tugmani nomi bo‘yicha bosish kerak bo‘lsa shuni ishlat, keyin click’ga x,y ni ber.',
    parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' }, limit: { type: 'INTEGER' } }, required: ['query'] } },
  { name: 'check_permissions', mac: true, danger: false,
    description: 'macOS ruxsatlarini tekshirish. Ekran vositasi "ruxsat yo‘q" deb xato bersa birinchi shuni ishlat.',
    parameters: { type: 'OBJECT', properties: {} } },
  { name: 'request_screen_permission', mac: true, danger: false,
    description: 'Ekranni yozib olish ruxsatini macOS’ning o‘zidan so‘rash. Sozlamalarda yoqilgan ko‘rinsa ham ishlamayotgan bo‘lsa shuni ishlat — yangilangandan keyin ruxsat eskirib qoladi.',
    parameters: { type: 'OBJECT', properties: {} } },
  { name: 'open_permission_settings', mac: true, danger: false,
    description: 'Kerakli ruxsat oynasini ochish: accessibility (bosish/yozish), screen (ekranni ko‘rish), fullDisk, automation. Ruxsat yo‘q bo‘lsa o‘zing ochib ber, yo‘lni tushuntirib o‘tirma.',
    parameters: { type: 'OBJECT', properties: { which: { type: 'STRING' } } } },
  { name: 'click', mac: true, danger: false,
    description: 'Bosish. `element` (tugma nomi) + `app` bilan bossang — dastur FONDA tursa ham bosiladi, kursor joyidan qimirlamaydi. '
      + 'x,y bilan bosish kursorni egasining qo‘lidan tortib oladi va faqat u tegmayotganda ishlaydi — shuning uchun avval read_window bilan NOMINI top.',
    parameters: { type: 'OBJECT', properties: {
      element: { type: 'STRING', description: 'tugma yoki maydon nomi' },
      x: { type: 'INTEGER' }, y: { type: 'INTEGER' },
      app: { type: 'STRING' }, double: { type: 'BOOLEAN' }, right: { type: 'BOOLEAN' } } } },
  { name: 'press_keys', mac: true, danger: false,
    description: 'Tugma yoki birikma: "cmd+f", "enter", "esc", "down". `app` BERILSA tugma AYNAN o‘sha dasturga yuboriladi '
      + '(fokus o‘zgarmaydi, egasining ishiga tushmaydi) — doim ber. `app`siz tugma OLDINDAGI dasturga ketadi.',
    parameters: { type: 'OBJECT', properties: {
      keys: { type: 'STRING' }, repeat: { type: 'INTEGER' },
      app: { type: 'STRING', description: 'qaysi dasturga — doim ber' } }, required: ['keys'] } },
  { name: 'scroll', mac: true, danger: false,
    description: 'Varaqlash: up, down, left, right, top, bottom.',
    parameters: { type: 'OBJECT', properties: { direction: { type: 'STRING' }, amount: { type: 'INTEGER' }, wheel: { type: 'BOOLEAN' } } } },
  { name: 'menu_click', mac: true, danger: false,
    description: 'Yuqoridagi menyudan band tanlash: "File>New Window" yoki ["Fayl","Saqlash"].',
    parameters: { type: 'OBJECT', properties: { app: { type: 'STRING' }, path: { type: 'STRING' } }, required: ['path'] } },
  { name: 'focus_app', mac: true, danger: false,
    description: 'Dasturni ISHGA TAYYORLASH. Fon rejimida u FONDA ochiladi — egasining ekrani o‘zgarmaydi, '
      + 'keyin read_window / click element / type_text app bilan ishlayverasan. '
      + 'Rostdan oldinga chiqarish kerak bo‘lsa (egasi ko‘rishi shart) bring_front: true — u ham faqat egasi tegmayotganda.',
    parameters: { type: 'OBJECT', properties: {
      app: { type: 'STRING' },
      bring_front: { type: 'BOOLEAN', description: 'oldinga chiqarish shartmi (odatda kerak emas)' } }, required: ['app'] } },

  { name: 'user_busy', mac: true, danger: false,
    description: 'Egasi hozir kompyuterda ishlayaptimi? (klaviatura/sichqonga oxirgi marta qachon tekkan). '
      + 'Ekranga tegadigan ish (bring_front, koordinata bilan bosish, app’siz press_keys) oldidan shuni so‘ra. '
      + 'Band bo‘lsa — faqat fon usullari bilan ishla.',
    parameters: { type: 'OBJECT', properties: { idle_seconds: { type: 'INTEGER', description: 'necha soniya tegmasa “bo‘sh” (standart 20)' } } } },
  { name: 'list_windows', mac: true, danger: false,
    description: 'Dasturning oynalari, joyi va o‘lchami.',
    parameters: { type: 'OBJECT', properties: { app: { type: 'STRING' } } } },
  // ----- the browser -----
  { name: 'open_web', mac: true, danger: false,
    description: 'Brauzerda manzilni ochish (yangi varaqda). Gmail: mail.google.com, YouTube, istalgan sayt.',
    parameters: { type: 'OBJECT', properties: { url: { type: 'STRING' }, newTab: { type: 'BOOLEAN' } }, required: ['url'] } },
  { name: 'list_tabs', mac: true, danger: false,
    description: 'Brauzerdagi ochiq varaqlar: sarlavha va manzil.',
    parameters: { type: 'OBJECT', properties: {} } },
  { name: 'focus_tab', mac: true, danger: false,
    description: 'Sarlavha yoki manzil bo‘yicha varaqni oldinga chiqarish.',
    parameters: { type: 'OBJECT', properties: { match: { type: 'STRING' } }, required: ['match'] } },
  { name: 'read_web_page', mac: true, danger: false,
    description: 'Ochiq sahifani matn sifatida o‘qish. Veb-sahifa bilan ishlashda ekran rasmidan ko‘ra shu aniqroq.',
    parameters: { type: 'OBJECT', properties: { limit: { type: 'INTEGER' } } } },
  { name: 'click_web', mac: true, danger: false,
    description: 'Sahifadagi havola yoki tugmani YOZUVI bo‘yicha bosish. Koordinata kerak emas.',
    parameters: { type: 'OBJECT', properties: { text: { type: 'STRING' }, nth: { type: 'INTEGER' } }, required: ['text'] } },
  { name: 'fill_web', mac: true, danger: false,
    description: 'Sahifadagi maydonni to‘ldirish (nomi, placeholder yoki yorlig‘i bo‘yicha). submit=true bo‘lsa yuboradi.',
    parameters: { type: 'OBJECT', properties: { field: { type: 'STRING' }, value: { type: 'STRING' }, submit: { type: 'BOOLEAN' } }, required: ['field'] } },
  { name: 'scroll_web', mac: true, danger: false,
    description: 'Sahifani varaqlash: up yoki down.',
    parameters: { type: 'OBJECT', properties: { direction: { type: 'STRING' }, amount: { type: 'INTEGER' } } } },
  { name: 'web_search', mac: true, danger: false,
    description: 'Internetdan qidirish va natijalarni o‘qib berish.',
    parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' }, engine: { type: 'STRING' } }, required: ['query'] } },
  { name: 'browser_status', mac: true, danger: false,
    description: 'Brauzer ochiqmi va sahifani o‘qish imkoni bormi. Veb vositasi xato bersa birinchi shuni ishlat.',
    parameters: { type: 'OBJECT', properties: {} } },
  { name: 'enable_browser_js', mac: true, danger: false,
    description: 'Chrome’da “Allow JavaScript from Apple Events”ni yoqish (menyudan o‘zi bosadi).',
    parameters: { type: 'OBJECT', properties: {} } },
  { name: 'run_web_js', mac: true, danger: true,
    description: 'Sahifada JavaScript bajarish — boshqa veb vositalari yetmagandagina.',
    parameters: { type: 'OBJECT', properties: { code: { type: 'STRING' } }, required: ['code'] } },

  { name: 'wait', mac: true, danger: false,
    description: 'Bir oz kutish (dastur yuklanishi, oyna ochilishi uchun). Soniyada.',
    parameters: { type: 'OBJECT', properties: { seconds: { type: 'NUMBER' } } } },
  { name: 'say_progress', mac: false, danger: false,
    description: 'Uzoq ish o‘rtasida foydalanuvchiga BIR qisqa jumla aytish (ovoz bilan): nima bo‘ldi, '
      + 'endi nima bo‘ladi. Masalan “Premiere ochilyapti, bir daqiqa” yoki “5 ta klip kesildi, endi matn”. '
      + 'Faqat 3 qadamdan ko‘p ish yoki 20 soniyadan uzoq kutish bo‘lsa. Bu javob emas — ish davom etadi.',
    parameters: { type: 'OBJECT', properties: { text: { type: 'STRING', description: 'bitta qisqa jumla' } }, required: ['text'] } },

  // ----- qurilmani chuqur boshqarish (lib/mac-system.js) -----
  { name: 'system_status', mac: true, danger: false,
    description: 'Mac holati. Qaytaradi: battery (percent, state: charging|charged|not_charging|discharging, plugged), memory = XOTIRA/RAM (totalGB, usedGB, usedPercent, pressure), disk = qattiq disk, wifi (connected — nomi ko‘rinmasligi ulanmagan degani EMAS), volume, front, uptime. “Xotira” deb so‘ralsa memory’ni ayt, diskni emas. Javobdagi `note` ni o‘qi.',
    parameters: { type: 'OBJECT', properties: {} } },
  { name: 'set_volume', mac: true, danger: false,
    description: 'Mac ovoz balandligini qo‘yish (0–100) yoki ovozni o‘chirish/yoqish (mute).',
    parameters: { type: 'OBJECT', properties: { level: { type: 'INTEGER', description: '0–100' }, mute: { type: 'BOOLEAN', description: 'true = ovozsiz, false = ovozni qaytar' } } } },
  { name: 'set_brightness', mac: true, danger: false,
    description: 'Ekran yorqinligini taxminan qo‘yish (0–100).',
    parameters: { type: 'OBJECT', properties: { level: { type: 'INTEGER' } }, required: ['level'] } },
  { name: 'set_appearance', mac: true, danger: false,
    description: 'Tungi/kunduzgi rejim: dark | light | toggle.',
    parameters: { type: 'OBJECT', properties: { mode: { type: 'STRING', description: 'dark|light|toggle' } } } },
  { name: 'lock_screen', mac: true, danger: false,
    description: 'Ekranni o‘chirib qulflash (“ekranni qulfla”, “ketdim”).',
    parameters: { type: 'OBJECT', properties: {} } },
  { name: 'sleep_mac', mac: true, danger: true,
    description: 'Mac’ni uxlatish (“kompyuterni uxlat”). Ishlayotgan ishlar to‘xtaydi.',
    parameters: { type: 'OBJECT', properties: {} } },
  { name: 'arrange_windows', mac: true, danger: false,
    description: 'Dastur oynalarini ekranga joylash. layout: left-right (yonma-yon, standart) | top-bottom | grid | left | right | top | bottom | thirds | full | center. '
      + 'Masalan “Premiere’ni chapga, Chrome’ni o‘ngga” → apps: ["Adobe Premiere Pro","Google Chrome"], layout: left-right. Dastur nomini aniq bilmasang list_apps.',
    parameters: { type: 'OBJECT', properties: { layout: { type: 'STRING' }, apps: { type: 'ARRAY', items: { type: 'STRING' }, description: 'chapdan o‘ngga tartibda' } }, required: ['apps'] } },
  { name: 'run_shortcut', mac: true, danger: false,
    description: 'Shortcuts.app dagi egasining tayyor avtomatlashtirishini ishga tushirish. Nomini bilmasang avval list_shortcuts.',
    parameters: { type: 'OBJECT', properties: { name: { type: 'STRING' }, input: { type: 'STRING', description: 'ixtiyoriy kirish matni' } }, required: ['name'] } },
  { name: 'list_shortcuts', mac: true, danger: false,
    description: 'Shortcuts.app dagi mavjud avtomatlashtirishlar ro‘yxati.',
    parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' } } } },
  { name: 'open_with', mac: true, danger: false,
    description: 'Faylni yoki havolani ANIQ shu dastur bilan ochish (masalan videoni VLC’da, havolani Safari’da).',
    parameters: { type: 'OBJECT', properties: { app: { type: 'STRING' }, target: { type: 'STRING', description: 'fayl yo‘li yoki URL' } }, required: ['app', 'target'] } },
  { name: 'clipboard_history', mac: true, danger: false,
    description: 'Buferxona tarixi (oxirgi 20 nusxa). index bersangiz — o‘sha nusxa qayta buferga qo‘yiladi (“uchinchi nusxani qo‘y”; keyin press_keys cmd+v).',
    parameters: { type: 'OBJECT', properties: { index: { type: 'INTEGER', description: '1 = eng oxirgisi' }, limit: { type: 'INTEGER' } } } },
  { name: 'remember_phrase', mac: false, danger: false,
    description: 'Foydalanuvchi aytgan so‘z/ibora aslida nimani anglatishini eslab qolish (shaxsiy lug‘at). Masalan said: "premyer", meant: "Adobe Premiere Pro". Foydalanuvchi “men … deganda … ni nazarda tutaman” desa chaqir.',
    parameters: { type: 'OBJECT', properties: { said: { type: 'STRING' }, meant: { type: 'STRING' } }, required: ['said', 'meant'] } },

  // ---- Premiere Pro va After Effects: ko'prik paneli orqali to'g'ridan-to'g'ri ----
  { name: 'adobe_status', mac: true, danger: false,
    description: 'Premiere Pro yoki After Effects ochiqmi, qaysi loyiha va sequence/comp ochiq. '
      + 'Montaj ishini boshlashdan oldin shuni chaqir.',
    parameters: { type: 'OBJECT', properties: { app: { type: 'STRING', description: '"premiere" yoki "ae"' } }, required: ['app'] } },
  { name: 'adobe_commands', mac: true, danger: false,
    description: 'Shu dastur ko‘prigi tushunadigan buyruqlar ro‘yxati va ularning tavsifi. '
      + 'Kerakli buyruqni bilmasang, avval shuni qidir (masalan query: "text", "render", "cut").',
    parameters: { type: 'OBJECT', properties: { app: { type: 'STRING' }, query: { type: 'STRING' } }, required: ['app'] } },
  { name: 'adobe_do', mac: true, danger: false,
    description: 'Premiere/After Effects ichida buyruq bajarish (pr_* yoki ae_*). Timeline, matn, '
      + 'effekt, render — hammasi shu orqali. Buyruq nomini adobe_commands bilan top.',
    parameters: { type: 'OBJECT', properties: {
      app: { type: 'STRING', description: '"premiere" yoki "ae"' },
      command: { type: 'STRING', description: 'masalan pr_add_text, ae_render_deliver' },
      args: { type: 'OBJECT', description: 'buyruq argumentlari' },
      timeout_sec: { type: 'NUMBER', description: 'render kabi uzoq ishlar uchun (standart 120)' },
    }, required: ['app', 'command'] } },
  { name: 'adobe_open', mac: true, danger: false,
    description: 'Premiere/After Effects ni ochish va ko‘prik panelini tayyorlash. Odatda kerak emas — '
      + 'adobe_do o‘zi ochadi; dasturni oldindan ochib qo‘yish kerak bo‘lsa ishlatiladi.',
    parameters: { type: 'OBJECT', properties: { app: { type: 'STRING' } }, required: ['app'] } },
  { name: 'adobe_open_project', mac: true, danger: false,
    description: 'Premiere/After Effects da loyiha faylini ochish (.prproj, .aep). Fayl yo‘lini '
      + 'avval search_files bilan top.',
    parameters: { type: 'OBJECT', properties: { app: { type: 'STRING' }, file: { type: 'STRING' } }, required: ['app', 'file'] } },
  { name: 'premiere_cut', mac: true, danger: false,
    description: 'Premiere timeline’ini kesish. Yo teng bo‘laklarga (parts: 10), yoki aniq '
      + 'vaqtlarda (at_seconds: [5, 12.5, 30]). Hamma video va audio treklar kesiladi. '
      + 'Kesish uchun ExtendScript YOZMA — shu vositani ishlat.',
    parameters: { type: 'OBJECT', properties: {
      parts: { type: 'INTEGER', description: 'nechta teng bo‘lakka bo‘linsin' },
      at_seconds: { type: 'ARRAY', items: { type: 'NUMBER' }, description: 'kesish nuqtalari, soniyada' },
    } } },
  { name: 'premiere_clips', mac: true, danger: false,
    description: 'Timeline’dagi kliplarni ro‘yxatlash (nomi, boshlanishi, tugashi). Kesishdan '
      + 'keyin natijani tekshirish uchun.',
    parameters: { type: 'OBJECT', properties: { track: { type: 'INTEGER', description: '0 = V1' } } } },
  { name: 'premiere_inspect', mac: true, danger: false,
    description: 'Shu Premiere’da qanday skript imkoniyatlari borligini aniqlash (QE bormi, '
      + 'razor ishlaydimi, fps, davomiylik). Skript xato bersa shuni chaqir.',
    parameters: { type: 'OBJECT', properties: {} } },
  { name: 'adobe_script', mac: true, danger: true,
    description: 'Premiere/After Effects ichida ExtendScript bajarish — tayyor buyruq yetmagan '
      + 'HAR QANDAY ish uchun (klip kesish, qatlam qo‘shish, xossa o‘zgartirish). Oxirgi ifoda qiymati qaytadi.',
    parameters: { type: 'OBJECT', properties: {
      app: { type: 'STRING' },
      code: { type: 'STRING', description: 'ExtendScript kodi, masalan: app.project.activeSequence.name' },
      timeout_sec: { type: 'NUMBER' },
    }, required: ['app', 'code'] } },
];

const BY_NAME = Object.fromEntries(TOOLS.map(t => [t.name, t]));

function isDanger(name) { return !!(BY_NAME[name] && BY_NAME[name].danger); }

/** Run one tool. ctx: { getIndex(), getApps(), writeRoots() } */
async function execute(name, args, ctx) {
  const fn = impl[name];
  if (!fn) throw new Error(`Noma'lum vosita: ${name}`);
  // Only the tools that shell out to macOS binaries need macOS; plain file work runs anywhere.
  if (BY_NAME[name] && BY_NAME[name].mac && process.platform !== 'darwin') {
    throw new Error('Bu vosita faqat macOS’da ishlaydi');
  }
  return await fn(args || {}, ctx || { getIndex: () => null, getApps: () => null, writeRoots: () => defaultWriteRoots() });
}

/** One short Uzbek line describing what is about to happen — shown on the confirm card. */
function describe(name, a = {}) {
  switch (name) {
    case 'trash_file': return `“${path.basename(a.file || '')}” faylini chiqindiga tashlaymi?`;
    case 'write_text_file': return `“${path.basename(a.file || '')}” fayliga yozaymi? (${String(a.text || '').length} belgi)`;
    case 'calendar_add': return `Kalendarga “${a.title}” qo‘shaymi? (${a.when})`;
    case 'type_text': return `Klaviaturadan yozaymi: “${String(a.text || '').slice(0, 60)}”?`;
    case 'run_applescript': return `AppleScript ishga tushiraymi?\n${String(a.script || '').slice(0, 200)}`;
    case 'run_shell': return `Terminal buyrug‘ini bajaraymi?\n${String(a.command || '').slice(0, 200)}`;
    default: return `“${name}” vositasini ishlataymi?`;
  }
}

module.exports = { parseWhen, TOOLS, BY_NAME, execute, isDanger, describe, defaultWriteRoots, assertWritable, assertReadable, expand, impl };
