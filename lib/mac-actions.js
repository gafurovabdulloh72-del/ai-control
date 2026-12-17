// The hands: every concrete thing the assistant can do on this Mac.
// Each tool declares `danger` — anything destructive or outgoing stops and waits for the
// user to say yes. Writes are confined to allowed roots; credential paths are never touched.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile, spawn } = require('child_process');
const idx = require('./mac-index');
const macClaude = require('./mac-claude');
const websearch = require('./websearch');   // brauzersiz internet qidiruvi (1.16.2)
const ui = require('./mac-ui');
const adobe = require('./mac-adobe');
const recipes = require('./adobe-recipes');
const perms = require('./permissions');
const web = require('./mac-browser');
const paste = require('./mac-paste');
const delegate = require('./delegate');
const sys = require('./mac-system');
const quiet = require('./mac-quiet');
const comm = require('./mac-comm');     // xabar yuborish va pochta (1.19.0)
const media = require('./mac-media');   // musiqa/video boshqaruvi (1.19.0)
const extra = require('./mac-extra');
const more = require('./mac-more');    // 1.22.0: ikkinchi o'lchovdan chiqqan 24 ta yetishmagan vosita   // 1.21.0: skanerdan chiqqan 24 ta yetishmagan vosita
const mfile = require('./mac-file');
const msys2 = require('./mac-sys2');  // 1.23.0: PDF, rasm, audio/video va ekran vaqti
const msnd = require('./mac-sound');  // 1.25.0: ovoz ROSTDAN chiqdimi (karnay->mikrofon)
const msys3 = require('./mac-sys3');  // 1.25.0: fayl amallari, matn, bildirishnoma, dunyo vaqti
const eleven = require('./eleven-tts'); // 1.25.0: EGASINING klonlangan ovozi (ElevenLabs)
const ocr = require('./mac-ocr');       // Vision OCR (fayldan o'qish — 1.21.0)
const webapps = require('./webapps');   // veb-xizmatlar jadvali (1.21.0)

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

const osa = (script, timeout = 20000) => run('osascript', ['-e', script], { timeout });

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

// Fayl ikkilikmi? Imzo (magic bytes) va NUL baytlar bo'yicha. Qaytaradigan qiymat —
// odam o'qiydigan tur nomi, yo'q bo'lsa null (ya'ni matn).
const MAGIC = [
  ['%PDF', 'PDF'],
  ['PK\x03\x04', 'ZIP/Office hujjati (docx, xlsx, pptx, key, pages)'],
  ['\x89PNG', 'PNG rasm'],
  ['GIF8', 'GIF rasm'],
  ['\x00\x00\x01\x00', 'ICO'],
  ['Rar!', 'RAR arxiv'],
  ['\x1f\x8b', 'gzip arxiv'],
  ['bplist', 'ikkilik plist'],
  ['SQLite format 3', 'SQLite ma’lumot bazasi'],
];

function binaryKind(full, buf) {
  const head = buf.slice(0, 64).toString('latin1');
  for (const [sig, name] of MAGIC) if (head.startsWith(sig)) return name;
  if (head.slice(0, 3) === '\xff\xd8\xff') return 'JPEG rasm';
  if (head.slice(4, 8) === 'ftyp') return 'video/audio (MP4/MOV)';
  if (head.slice(8, 12) === 'WAVE' || head.slice(0, 4) === 'OggS') return 'audio';
  const ext = (path.extname(full) || '').toLowerCase().replace('.', '');
  if (idx.KIND_BY_EXT.video.includes(ext)) return 'video';
  if (idx.KIND_BY_EXT.audio.includes(ext)) return 'audio';
  if (idx.KIND_BY_EXT.image.includes(ext)) return 'rasm';
  if (['pdf', 'doc', 'docx', 'pages', 'key', 'ppt', 'pptx', 'xls', 'xlsx', 'numbers'].includes(ext)) {
    return `${ext} hujjati`;
  }
  // UTF-16 BOM bor bo'lsa — matn, lekin o'z kodlashida.
  if ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff)) return null;
  // NUL bayt matn faylida bo'lmaydi.
  const probe = buf.slice(0, 4096);
  if (probe.includes(0)) return 'ikkilik fayl';
  return null;
}

// `attributedBody` — NSKeyedArchiver plist'i: ichida sinf nomlari (NSString,
// NSDictionary...) va xabarning o'zi aralash turadi. Matnni ajratish uchun o'qiladigan
// uzun bo'laklar olinadi, arxiv xizmat so'zlari tashlanadi.
const AB_NOISE = new Set([
  'streamtyped', 'NSString', 'NSAttributedString', 'NSMutableAttributedString',
  'NSObject', 'NSDictionary', 'NSMutableDictionary', 'NSNumber', 'NSValue',
  'NSArray', 'NSMutableArray', 'NSMutableString', 'NSAttributeInfo', 'NSColor',
  'NSFont', 'iI', 'bplist00',
]);

function abText(hex) {
  const h = String(hex || '').trim();
  if (!h || !/^[0-9A-Fa-f]+$/.test(h)) return '';
  let buf;
  try { buf = Buffer.from(h, 'hex'); } catch (_) { return ''; }
  const parts = buf.toString('utf8')
    .split(/[\u0000-\u001f\u0080-\u009f\ufffd]+/)
    .map(x => x.trim())
    .filter(x => x.length >= 2
      && !AB_NOISE.has(x)
      && !/^__kIM/.test(x)
      && !/^NS[A-Z]/.test(x));
  if (!parts.length) return '';
  // Xabar — odatda eng uzun o'qiladigan bo'lak.
  return parts.sort((a, b) => b.length - a.length)[0].slice(0, 300);
}

function decodeText(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.slice(2).toString('utf16le');
  if (buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.from(buf.slice(2));
    swapped.swap16();
    return swapped.toString('utf16le');
  }
  let t = buf.toString('utf8');
  if (t.charCodeAt(0) === 0xfeff) t = t.slice(1);   // UTF-8 BOM
  return t;
}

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
    const all = fs.readdirSync(full, { withFileTypes: true }).filter(e => !e.name.startsWith('.'));
    // Ilgari ro'yxat 80 ta bilan kesilib, `count` ham 80 bo'lardi: 500 fayllik papka
    // haqida ilova "papkada 80 ta fayl bor" deb YOLG'ON aytardi.
    const entries = all
      .slice()
      .sort((a, b) => (a.isDirectory() === b.isDirectory()
        ? a.name.localeCompare(b.name)
        : (a.isDirectory() ? -1 : 1)))
      .slice(0, limit || 80)
      .map(e => ({ name: e.name, type: e.isDirectory() ? 'papka' : 'fayl' }));
    const r = { folder: full, count: entries.length, total: all.length, entries };
    if (all.length > entries.length) {
      r.note = `Papkada jami ${all.length} ta element — bu yerda ${entries.length} tasi.`;
    }
    return r;
  },

  async read_text_file({ file, maxChars }, ctx) {
    const full = assertReadable(file);
    const st = fs.statSync(full);
    if (st.isDirectory()) throw new Error('Bu papka, fayl emas — list_folder bilan ko‘r.');
    if (st.size > 8 * 1024 * 1024) throw new Error('Fayl juda katta (8 MB dan ortiq)');
    const buf = fs.readFileSync(full);
    // Ilgari HAR QANDAY fayl 'utf8' deb o'qilardi. PDF, .docx, rasm yoki video
    // o'qilganda ekranga axlat belgilar chiqardi, model esa shu axlatni MAZMUN deb
    // qabul qilib, fayl haqida o'zidan to'qib gapirardi. Endi ikkilik fayl ochiq
    // rad etiladi va turi aytiladi.
    const kind = binaryKind(full, buf);
    if (kind) {
      throw new Error(`"${path.basename(full)}" — matn fayli emas (${kind}). `
        + 'Ichidagini o‘zingdan to‘qima: faylni open_path bilan ochib ko‘rsat, '
        + 'yoki ekrandan o‘qish (see_screen) yo‘lidan foydalan.');
    }
    const text = decodeText(buf).slice(0, maxChars || 6000);
    return { file: full, chars: text.length, bytes: st.size, truncated: st.size > text.length, text };
  },

  async list_projects({ limit }, ctx) {
    const index = ctx.getIndex();
    if (!index) return { count: 0, projects: [], note: 'Indeks hali tuzilmagan' };
    // Ko'chirilgan yoki o'chirilgan loyiha papkasi indeksda qolib ketardi.
    const rows = index.projects.slice()
      .sort((a, b) => b.files - a.files)
      .filter((x) => { try { return fs.statSync(x.p).isDirectory(); } catch (_) { return false; } })
      .slice(0, limit || 20);
    return { count: rows.length, projects: rows };
  },

  async list_apps({ query }, ctx) {
    let apps = ctx.getApps() || idx.listApps();
    if (query) { const q = String(query).toLowerCase(); apps = apps.filter(a => a.name.toLowerCase().includes(q)); }
    // Ilgari `count` BUTUN sonni aytardi-yu ro'yxatda 60 tasi kelardi: model
    // "212 dastur bor: ..." deb 60 tasini sanab, shuni hammasi deb aytardi.
    const shown = apps.slice(0, 60);
    const r = { count: shown.length, total: apps.length, apps: shown };
    if (apps.length > shown.length) {
      r.note = `Jami ${apps.length} dastur — bu yerda ${shown.length} tasi. "Hammasi shu" DEMA.`;
    }
    return r;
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

  // Kalendar: uchta jiddiy xato bor edi.
  // (1) Oyna `current date` dan boshlanardi — ya'ni soat 14:00 da “bugun nima bor?”
  //     deganda ertalabki 10:00 yig'ilish RO'YXATGA TUSHMASDI, kun bo'yi davom etadigan
  //     tadbir ham (u 00:00 da boshlanadi) ko'rinmasdi. Endi oyna bugun yarim kechadan.
  // (2) `days:1` “bugun” emas, “keyingi 24 soat” edi: ertaga ertalabki tadbir ham
  //     “bugun” bo'lib chiqardi.
  // (3) Vaqt `as string` bilan qaytardi — tizim mintaqasiga qarab o'zgaradigan satr,
  //     va ro'yxat kalendarlar bo'yicha aralash kelardi, shuning uchun “birinchisi”
  //     keyingi tadbir emas edi. Endi raqamli ISO va vaqt bo'yicha saralash.
  async calendar_events({ days }) {
    const n = Math.max(1, Math.min(30, days || 1));
    const script = `
      on pad2(v)
        set t to (v as integer) as string
        if (length of t) < 2 then set t to "0" & t
        return t
      end pad2
      set outText to ""
      set dayStart to (current date)
      set hours of dayStart to 0
      set minutes of dayStart to 0
      set seconds of dayStart to 0
      set dayEnd to dayStart + (${n} * days)
      tell application "Calendar"
        repeat with c in calendars
          set cname to (name of c)
          repeat with e in (every event of c whose start date is greater than or equal to dayStart and start date is less than dayEnd)
            set sd to (start date of e)
            set allDay to "0"
            try
              if (whole day event of e) then set allDay to "1"
            end try
            set iso to (year of sd as string) & "-" & my pad2(month of sd as integer) & "-" & my pad2(day of sd) & " " & my pad2(hours of sd) & ":" & my pad2(minutes of sd)
            set outText to outText & (summary of e) & tab & iso & tab & allDay & tab & cname & linefeed
          end repeat
        end repeat
      end tell
      return outText`;
    const out = await osa(script, 45000);
    const rows = String(out).split('\n').map(s => s.trim()).filter(Boolean).map((line) => {
      const [title, at, allDay, calendar] = line.split('\t');
      return {
        title: (title || '').trim(),
        at: (at || '').trim(),
        allDay: allDay === '1',
        calendar: (calendar || '').trim(),
      };
    }).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    const r = { days: n, from: 'bugun 00:00', count: rows.length, events: rows };
    if (!rows.length) {
      r.note = n === 1
        ? 'Bugun uchun tadbir yo‘q. Bu “kalendar ishlamayapti” degani EMAS.'
        : `Keyingi ${n} kunda tadbir yo‘q.`;
    }
    return r;
  },

  // Ilgari faqat NOMLAR qaytardi: “Ejaga qo'ng'iroq” — bugungi eslatma ham, kelasi
  // yilgisi ham bir xil ko'rinardi, shuning uchun “bugun nima eslatma bor?” savoliga
  // ilova butun ro'yxatni o'qib berardi. Endi muddat ham keladi va vaqt bo'yicha
  // saralanadi; muddatsizlar oxirida.
  async reminders_list({ limit, days }) {
    const script = `
      on pad2(v)
        set t to (v as integer) as string
        if (length of t) < 2 then set t to "0" & t
        return t
      end pad2
      set outText to ""
      tell application "Reminders"
        repeat with r in (reminders whose completed is false)
          set dueText to ""
          try
            set dd to (due date of r)
            if dd is not missing value then
              set dueText to (year of dd as string) & "-" & my pad2(month of dd as integer) & "-" & my pad2(day of dd) & " " & my pad2(hours of dd) & ":" & my pad2(minutes of dd)
            end if
          end try
          set outText to outText & (name of r) & tab & dueText & linefeed
        end repeat
      end tell
      return outText`;
    const out = await osa(script, 45000);
    let rows = String(out).split('\n').map(x => x.trim()).filter(Boolean).map((line) => {
      const [text, due] = line.split('\t');
      return { text: (text || '').trim(), due: (due || '').trim() || null };
    });
    // Muddatli — vaqt bo'yicha, muddatsiz — oxirida.
    rows.sort((a, b) => {
      if (a.due && b.due) return a.due < b.due ? -1 : a.due > b.due ? 1 : 0;
      if (a.due) return -1;
      if (b.due) return 1;
      return 0;
    });
    const all = rows.length;
    if (days) {
      const cut = new Date(Date.now() + Math.max(1, Math.min(60, days)) * 86400000)
        .toISOString().slice(0, 16).replace('T', ' ');
      rows = rows.filter(r => r.due && r.due <= cut);
    }
    const take = rows.slice(0, limit || 30);
    const r = { count: take.length, total: all, reminders: take };
    if (all > take.length) r.note = `Jami ${all} ta bajarilmagan eslatma bor — bu yerda ${take.length} tasi.`;
    return r;
  },

  // Ikki xato bor edi:
  // (1) Faqat SARLAVHA qaytarardi. "Reels qoidalari eslatmasida nima yozilgan?" deganda
  //     ilovada mazmun bo'lmasdi — model esa javob berishi kerak, natijada ichidagini
  //     O'ZIDAN TO'QIRDI. Endi matndan parcha ham keladi.
  // (2) Faqat `name contains q` bo'yicha qidirardi: so'z eslatma ICHIDA bo'lsa
  //     "topilmadi" degan yolg'on javob chiqardi. Endi sarlavhadan topilmasa, matndan
  //     qidiradi.
  async notes_search({ query, limit }) {
    const q = String(query || '');
    // Qator ajratuvchisi `linefeed` BO'LMASLIGI kerak: eslatma matnining o'zida
    // qatorlar bor, aks holda bitta eslatma o'nta "topilma" bo'lib ko'rinadi.
    const R = '<<<R>>>';
    const F = '<<<F>>>';
    const mk = (pred) => `set q to item 1 of argv
      set outText to ""
      tell application "Notes"
        repeat with n in (notes whose ${pred})
          set t to ""
          try
            set t to (plaintext of n) as text
          end try
          if (length of t) > 700 then set t to (text 1 thru 700 of t)
          set outText to outText & (name of n) & "${F}" & t & "${R}"
        end repeat
      end tell
      return outText`;

    const parse = (out) => String(out).split(R).map(x => x.trim()).filter(Boolean).map((row) => {
      const k = row.indexOf(F);
      const title = (k < 0 ? row : row.slice(0, k)).trim();
      const excerpt = (k < 0 ? '' : row.slice(k + F.length)).replace(/\s+/g, ' ').trim();
      return { title, excerpt };
    });

    let items = parse(await quiet.osaArgs(mk('name contains q'), [q], 30000));
    let where = 'sarlavha';
    if (!items.length && q.trim()) {
      // Matn bo'yicha qidiruv sekinroq — shuning uchun faqat zarurat bo'lsa.
      try {
        items = parse(await quiet.osaArgs(mk('plaintext contains q'), [q], 60000));
        where = 'matn';
      } catch (_) { /* sekin yoki ruxsat yo'q — pastda izoh beriladi */ }
    }
    const take = items.slice(0, limit || 20);
    const r = { count: take.length, matchedIn: where, notes: take };
    if (!take.length) {
      r.note = `"${q}" bo‘yicha eslatma topilmadi. Eslatma ichidagini O‘ZINGDAN TO‘QIMA — `
        + 'boshqa so‘z bilan qidir yoki egasidan aniqroq nom so‘ra.';
    }
    return r;
  },

  // iMessage / SMS that synced from the iPhone. Read-only, straight from the local database.
  //
  // macOS Ventura'dan beri xabar matni `text` ustunida EMAS, `attributedBody` ichidagi
  // ikkilik plist'da saqlanadi — `text` ko'p xabarlarda NULL. Shuning uchun eski
  // so'rov "xabar topilmadi" deb YOLG'ON javob berardi, holbuki yozishma joyida turardi.
  // Endi ikkalasidan ham qidiriladi va matn kerak bo'lsa plist'dan ajratiladi.
  async messages_search({ query, limit }) {
    const db = path.join(HOME, 'Library/Messages/chat.db');
    if (!fs.existsSync(db)) throw new Error('Xabarlar bazasi topilmadi');
    const q = String(query || '').replace(/'/g, "''");
    const n = Math.min(50, limit || 15);
    const sql = `SELECT datetime(CASE WHEN m.date > 100000000000 THEN m.date/1000000000 ELSE m.date END
         + strftime('%s','2001-01-01'),'unixepoch','localtime') AS t,
       COALESCE(h.id,'men') AS who, m.is_from_me,
       COALESCE(substr(m.text,1,300),'') AS txt,
       CASE WHEN m.text IS NULL OR m.text = '' THEN hex(substr(m.attributedBody,1,1200)) ELSE '' END AS ab
       FROM message m LEFT JOIN handle h ON m.handle_id=h.ROWID
       WHERE (m.text LIKE '%${q}%' OR CAST(m.attributedBody AS TEXT) LIKE '%${q}%')
       ORDER BY m.date DESC LIMIT ${n};`;
    let out;
    try {
      out = await run('sqlite3', ['-readonly', '-separator', '\x01', db, sql], { timeout: 25000 });
    } catch (e) {
      // Eng ko'p uchraydigan sabab — To'liq Disk ruxsati yo'q. "Xabar yo'q" demaslik kerak.
      throw new Error('Xabarlar bazasini o‘qiyolmadim (ko‘pincha To‘liq Disk ruxsati yo‘q). '
        + '"Xabar topilmadi" DEMA — ruxsatni so‘ra: open_permission_settings.');
    }
    const rows = String(out).split('\n').filter(Boolean).map((line) => {
      const [t, who, fromMe, txt, ab] = line.split('\x01');
      return {
        time: t,
        who: fromMe === '1' ? 'men' : who,
        text: (txt && txt.trim()) ? txt : abText(ab),
      };
    }).filter(r => r.text);
    const r = { count: rows.length, messages: rows };
    if (!rows.length) {
      r.note = `"${String(query || '')}" bo‘yicha xabar topilmadi. Yozishmani O‘ZINGDAN TO‘QIMA.`;
    }
    return r;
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

  // 1.24.0: TAKRORLANADIGAN va KUN BO'YI tadbir. Takrorlanish/kun bo'yi AYRIM qadamda
  // qo'yiladi (`try` ichida): agar macOS bu xususiyatni qabul qilmasa tadbirning O'ZI
  // baribir qo'shiladi, keyin holat QAYTA O'QILADI va `verified:false` bilan ochiq aytiladi.
  async calendar_add({ title, when, minutes, repeat, all_day }) {      // danger
    const t = String(title);
    const dur = Math.max(5, Math.min(600, minutes || 60));
    const w = parseWhen(when);
    if (!w) throw new Error(`Vaqtni tushunmadim: "${when}". "2026-12-11 09:00" ko‘rinishida ber.`);
    const REPEAT = { daily: 'FREQ=DAILY;INTERVAL=1', kunlik: 'FREQ=DAILY;INTERVAL=1',
      weekly: 'FREQ=WEEKLY;INTERVAL=1', haftalik: 'FREQ=WEEKLY;INTERVAL=1',
      monthly: 'FREQ=MONTHLY;INTERVAL=1', oylik: 'FREQ=MONTHLY;INTERVAL=1',
      yearly: 'FREQ=YEARLY;INTERVAL=1', yillik: 'FREQ=YEARLY;INTERVAL=1' };
    const rec = REPEAT[String(repeat || '').toLowerCase().trim()] || '';
    if (repeat && !rec) {
      return { ok: false, note: `Takrorlanishni tushunmadim: "${repeat}". daily | weekly | monthly | yearly dan birini ber.` };
    }
    const out = await quiet.osaArgs(`set t to item 1 of argv
${dateExpr('dt', 2)}
set res to ""
tell application "Calendar"
  tell calendar 1
    set ev to make new event with properties {summary:t, start date:dt, end date:(dt + (${dur} * minutes))}
${all_day ? '    try\n      set allday event of ev to true\n    end try' : ''}
${rec ? `    try\n      set recurrence of ev to "${rec}"\n    end try` : ''}
    try
      set res to (recurrence of ev) as text
    end try
    try
      if (allday event of ev) then set res to res & "|ALLDAY"
    end try
  end tell
end tell
return res`, [t, ...whenArgs(w)], 25000);
    const txt = String(out || '');
    const recOk = !rec || /FREQ=/i.test(txt);
    const dayOk = !all_day || /ALLDAY/.test(txt);
    const iso = `${w.y}-${String(w.mo).padStart(2, '0')}-${String(w.d).padStart(2, '0')} ${String(w.hh).padStart(2, '0')}:${String(w.mi).padStart(2, '0')}`;
    const r = { added: t, when: iso, minutes: dur };
    if (rec) { r.repeat = repeat; r.repeat_set = recOk; }
    if (all_day) { r.all_day = true; r.all_day_set = dayOk; }
    if (!recOk || !dayOk) {
      r.verified = false;
      r.note = `Tadbir qo‘shildi, lekin ${!recOk ? 'TAKRORLANISH' : 'kun bo‘yi belgisi'} qo‘yilganini tasdiqlay olmadim — `
        + `“${!recOk ? 'takrorlanadigan qildim' : 'kun bo‘yi qildim'}” DEMA, Kalendarda bir ko‘rib qo‘yish kerak.`;
    } else if (rec || all_day) { r.verified = true; }
    return r;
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
    const base = 'Ekraniga TEGMA. Faqat fon usullari: focus_app (fonda ochadi), '
      + 'read_window, click element bilan, type_text app bilan.';
    return {
      busy: r.busy, idleSeconds: r.idleSeconds, unknown: !!r.unknown,
      frontApp: await quiet.frontApp(),
      note: r.unknown
        ? `Egasi tegdimi-yo‘qmi BILMADIM (tizim javob bermadi) — xavfsiz tomonni tanlab, `
          + `ishlayapti deb hisobladim. "N soniya oldin tekkan" deb raqam AYTMA. ${base}`
        : r.busy
          ? `Egasi ishlayapti (${r.idleSeconds} s oldin tekkan) — ${base}`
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

  // ----- 1.19.0: MacBook'ni TO'LIQ boshqarish -----
  // Bu yettita vosita yo'q bo'lganida quyidagi oddiy iltimoslar bajarilmasdi:
  // faylni papkaga tortish, slider qo'yish, bosgandan keyin natijani kutish, menyuni
  // ko'rib keyin bosish, oynani yig'ish/yopish/to'liq ekran, musiqani to'xtatish,
  // Wi-Fi'ni o'chirish, Mac'ni qayta ishga tushirish, arxivlash.
  drag: (a) => ui.drag(a),
  wait_for: (a) => ui.waitFor(a),
  menu_list: (a) => ui.menuList(a),
  window_control: (a) => ui.windowControl(a),

  message_send: (a) => comm.messageSend(a),                            // danger
  mail_search: (a) => comm.mailSearch(a),
  mail_send: (a) => comm.mailSend(a),                                  // danger

  media_control: (a) => media.mediaControl(a),
  now_playing: () => media.nowPlaying(),

  system_toggle: (a) => sys.systemToggle(a),
  power_action: (a) => sys.powerAction(a),                             // danger

  // Fayl amallari sandbox ichida: `assertWritable` yozish mumkin bo'lgan ildizlardan
  // tashqariga chiqishni to'xtatadi (symlink ham tekshiriladi, 6.3-bo'lim).
  async zip_path({ source, out }, ctx) {
    const src = assertReadable(source);
    const dest = out ? assertWritable(out, ctx.writeRoots()) : assertWritable(`${String(src).replace(/\/$/, '')}.zip`, ctx.writeRoots());
    return await sys.zipPath({ source: src, out: dest });
  },
  async unzip_path({ file, out }, ctx) {
    const src = assertReadable(file);
    const dest = out ? assertWritable(out, ctx.writeRoots()) : '';
    return await sys.unzipPath({ file: src, out: dest || undefined });
  },
  async copy_path({ source, target }, ctx) {
    const src = assertReadable(source);
    const dst = assertWritable(target, ctx.writeRoots());
    if (fs.existsSync(dst)) throw new Error(`Manzilda allaqachon bor: ${dst} — boshqa nom ber yoki avval o‘chir.`);
    return await sys.copyPath({ source: src, target: dst });
  },
  quick_look: ({ file }) => sys.quickLook({ file: assertReadable(file) }),
  empty_trash: () => sys.emptyTrash(),                                 // danger
  eject_disk: (a) => sys.ejectDisk(a),

  // One spoken line mid-task ("Premiere ochilyapti"), so a two-minute job is not two minutes
  // of silence. Not a reply: the loop carries on after it.
  say_progress: (a, ctx) => {
    const text = String(a.text || '').trim().replace(/\s+/g, ' ').slice(0, 160);
    if (!text) throw new Error('Matn bo‘sh');
    if (ctx && typeof ctx.sayProgress === 'function') ctx.sayProgress(text);
    return { said: text };
  },

  // ----- Claude Code CLI (lib/mac-claude.js) -----
  // Nega alohida vositalar: bu yo'lda EKRAN kerak emas (na skrinshot, na bosish, na oyna
  // fokusi) — shuning uchun egasi mashina haydab turganda ham ishlaydi. Qo'lsiz rejimning
  // eng kuchli vositasi shu.
  hands_free_mode: async (a, ctx) => {
    if (!ctx || typeof ctx.handsFree !== 'function') throw new Error('Qo‘lsiz rejim bu yerda ulanmagan.');
    return ctx.handsFree(a.on === true);
  },
  queue_status: async (_a, ctx) => {
    if (!ctx || typeof ctx.queueStatus !== 'function') throw new Error('Navbat bu yerda ulanmagan.');
    return ctx.queueStatus();
  },
  queue_cancel: async (a, ctx) => {
    if (!ctx || typeof ctx.queueCancel !== 'function') throw new Error('Navbat bu yerda ulanmagan.');
    const which = ['all', 'current', 'last'].includes(a.which) ? a.which : 'all';
    return ctx.queueCancel(which);
  },

  claude_code_check: async (a, ctx) => macClaude.detect({ index: ctx && ctx.getIndex ? ctx.getIndex() : null }),

  claude_code_task: async (a, ctx) => {
    // Papka egasining yozish doirasida bo'lishi SHART: aks holda ovozli buyruq orqali
    // Mac'ning istalgan papkasida Claude ishga tushib ketishi mumkin bo'lardi.
    const folder = assertWritable(a.folder, ctx && ctx.writeRoots ? ctx.writeRoots() : undefined);
    const r = await macClaude.runTask({
      prompt: a.prompt,
      folder,
      // Standart false — egasi ekranga qaramaydi, shuning uchun fayl o'zgartirish faqat
      // ataylab so'ralganda.
      allowWrite: a.allow_write === true,
      timeout: Math.max(1, Math.min(60, Number(a.timeout_minutes) || 20)) * 60 * 1000,
      budgetUsd: a.budget_usd != null ? Number(a.budget_usd) : null,
      // Uzoq ish davomida jim qolmaslik: har qadam ovozga chiqadi.
      onProgress: ({ phase, text }) => {
        if (ctx && typeof ctx.sayProgress === 'function' && ['step', 'tool', 'ask', 'timeout'].includes(phase)) {
          ctx.sayProgress(text);
        }
      },
    });
    // To'liq chiqish jurnalga ketadi, MODELGA emas: u yuz minglab belgi bo'lishi mumkin va
    // kontekstni to'ldirib yuboradi. Modelga summary + changed yetarli.
    const { output, ...forModel } = r;
    if (output && ctx && typeof ctx.logRaw === 'function') ctx.logRaw('claude_code_task', output);
    return forModel;
  },

  claude_code_ask: async (a) => macClaude.askQuestion({
    question: a.question, folder: a.folder, resume: a.resume || null,
  }),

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

  // ----- 1.21.0: SKANERDAN CHIQQAN TESHIKLAR -----
  // 210 ta kundalik iltimos skanerdan o'tkazildi va 97 tasi hech qanday vositaga
  // tushmadi (`test/eval/scan.js`). Quyidagilar aynan o'sha iltimoslar uchun.
  file_info: (a) => extra.fileInfo(assertReadable(a.path)),

  // ----- 1.22.0 — 577 iltimos skaneridan chiqqan 102 teshikning vosita talab qilganlari -----
  printers: () => more.printers(),
  print_file: (a) => more.printFile({ ...(a || {}), path: assertReadable(a.path) }),
  cancel_prints: (a) => more.cancelPrints(a || {}),
  bluetooth_devices: () => more.bluetoothDevices(),
  audio_info: () => more.audioInfo(),
  battery_health: () => more.batteryHealth(),
  app_sizes: (a) => more.appSizes(a || {}),
  app_uninstall: (a) => more.appUninstall(a || {}),
  find_dupes: (a) => more.findDupes({ ...(a || {}), dir: a && a.dir ? assertReadable(a.dir) : '' }),
  find_by_size: (a) => more.findBySize({ ...(a || {}), dir: a && a.dir ? assertReadable(a.dir) : '' }),
  display_setting: (a) => more.displaySetting(a || {}),
  set_wallpaper: (a) => more.setWallpaper({ path: assertReadable(a.path) }),
  spaces_action: (a) => more.spacesAction(a || {}),
  net_info: () => more.netInfo(),
  wifi_password: (a) => more.wifiPassword(a || {}),
  set_dns: (a) => more.setDns(a || {}),
  net_usage: (a) => more.netUsage(a || {}),
  site_reachable: (a) => more.siteReachable(a || {}),
  port_who: (a) => more.portWho(a || {}),
  grep_files: (a) => more.grepFiles({ ...(a || {}), dir: a && a.dir ? assertReadable(a.dir) : '' }),
  git_action: (a) => more.gitAction({ ...(a || {}), dir: a && a.dir ? assertReadable(a.dir) : '' }),
  security_status: () => more.securityStatus(),
  // ----- 1.23.0 — 777 iltimos skaneridan chiqqan fayl/media teshiklari -----
  pdf_action: (a) => mfile.pdfAction({
    ...(a || {}),
    path: a && a.path ? assertReadable(a.path) : '',
    paths: a && Array.isArray(a.paths) ? a.paths.map((f) => assertReadable(f)) : undefined,
    out: a && a.out ? assertWritable(a.out) : '',
  }),
  image_action: (a) => mfile.imageAction({
    ...(a || {}),
    path: a && a.path ? assertReadable(a.path) : '',
    paths: a && Array.isArray(a.paths) ? a.paths.map((f) => assertReadable(f)) : undefined,
    out: a && a.out ? assertWritable(a.out) : '',
  }),
  media_convert: (a) => mfile.mediaConvert({
    ...(a || {}),
    path: assertReadable(a.path),
    out: a && a.out ? assertWritable(a.out) : '',
  }),
  media_info: (a) => mfile.mediaInfo({ ...(a || {}), path: assertReadable(a.path) }),
  screen_time: (a) => mfile.screenTime(a || {}),
  // ---- 1.24.0: 977 ta iltimos skaneridan chiqqan teshiklar ----
  access_setting: (a) => msys2.accessSetting(a || {}),
  file_manage: (a) => msys2.fileManage({
    ...(a || {}),
    path: a && a.path ? assertReadable(a.path) : '',
    out: a && a.out ? assertWritable(a.out) : '',
  }),
  crash_reports: (a) => msys2.crashReports(a || {}),
  icloud_status: () => msys2.icloudStatus(),
  mic_level: (a) => msys2.micLevel(a || {}),
  office_doc: (a) => msys2.officeDoc({
    ...(a || {}),
    folder: a && a.folder ? assertWritable(a.folder) : '',
  }),
  pick_color: (a) => msys2.pickColor(a || {}),
  photo_place: (a) => msys2.photoPlace({ ...(a || {}), path: assertReadable(a.path) }),
  contacts_extra: (a) => msys2.contactsExtra(a || {}),
  app_status: (a, ctx) => msys2.appStatus({ ...(a || {}), info: ctx.appInfo ? ctx.appInfo() : null }),

  // ===== 1.25.0 =====
  // 1.25.1: gap ILOVANING OVOZ ZANJIRIDAN o'tadi (klon → Edge uz-UZ → Gemini → Mac).
  // Egasi "qaysi tilda gapiryapsan" dedi: ilgari bu vosita to'g'ridan-to'g'ri `say` ni
  // chaqirardi va bu Mac'da o'zbek/turkcha ovoz YO'Q bo'lgani uchun INGLIZCHA Albert
  // o'zbek matnini o'qib berardi. Zanjir Mac ovoziga tushsa — javobda ochiq aytiladi.
  sound_check: async (a, ctx) => {
    const args = a || {};
    const text = String(args.say || '').trim();
    if (!text || args.file || String(args.voice || '').trim()
      || !ctx || typeof ctx.ttsFile !== 'function') return msnd.soundCheck(args);
    const t = await ctx.ttsFile(text, args.lang || 'uz');
    if (!t.ok) {
      // Zanjir ovoz bermadi — `soundCheck` o'zi Edge/`say` ni sinaydi va
      // o'zbekcha bo'lmasa buni `voice_note` da aytadi.
      const r = await msnd.soundCheck(args);
      return { ...r, voice_note: [`Ovoz zanjiri ishlamadi (${t.note}).`, r.voice_note]
        .filter(Boolean).join(' ') };
    }
    const r = await msnd.soundCheck({ ...args, say: '', file: t.file });
    try { fs.unlinkSync(t.file); } catch (_) {}
    const mac = t.source === 'mac' && !t.turkish;
    return {
      ...r, spoke: text, voice_source: t.source, voice: t.voice || t.source,
      voice_note: mac
        ? 'Ovoz zanjiri Mac ovoziga tushdi va bu Mac’da o‘zbek/turkcha ovoz YO‘Q — '
          + 'matn INGLIZCHA ovoz bilan o‘qildi. “O‘zbekcha gapirdim” DEMA: Edge (internet) '
          + 'yoki klonlangan ovoz kerak.'
        : (r.voice_note || null),
    };
  },

  // --- EGASINING KLONLANGAN OVOZI ---
  // Kalit `ctx.myVoice()` dan keladi (settings.json, faqat shu Mac). Sozlanmagan
  // bo'lsa ish BOSHLANMAYDI: "aytdim" degan yolg'on javob mumkin emas.
  my_voice_say: async (a, ctx) => {
    const cfg = (ctx && typeof ctx.myVoice === 'function') ? (ctx.myVoice() || {}) : {};
    if (!cfg.key || !cfg.voiceId) {
      return { ok: false, spoke: false, needs_user: true,
        note: 'Klonlangan ovoz sozlanmagan — Sozlamalar › Ovoz › “Mening ovozim” da kalit va ovozni tanla. Mening ovozim bilan GAPIRDIM DEMA.' };
    }
    const text = String((a && a.text) || '').trim();
    if (!text) return { ok: false, spoke: false, note: 'Matn bo‘sh.' };
    const out = path.join(os.tmpdir(), `aisuhbat-menovoz-${Date.now()}.mp3`);
    const r = await eleven.toFile(text, out, cfg);
    if (!r.ok) {
      return { ok: false, spoke: false, why: r.why, note: r.note
        + (r.why === 'quota' ? ' Mening ovozim bilan AYTILMADI — `say_text` bilan Mac ovozida aytish mumkin.' : '') };
    }
    // Chaladi VA mikrofon bilan rostdan chiqqanini o'lchaydi (1.25.0 usuli).
    const chk = a && a.verify === false
      ? null
      : await msnd.soundCheck({ file: r.file, seconds: Math.min(12, Math.ceil(text.length / 11) + 3) });
    try { fs.unlinkSync(r.file); } catch (_) {}
    return {
      ok: true, spoke: true, chars: r.chars, bytes: r.bytes,
      heard: chk ? chk.heard : null,
      db_gain: chk ? chk.db_gain : null,
      note: chk
        ? (chk.heard === true ? 'Mening ovozimda aytildi va karnaydan chiqqani mikrofon bilan tasdiqlandi.'
          : (chk.note || 'Aytildi, lekin mikrofon tasdiqlamadi — “eshitildi” DEMA.'))
        : 'Mening ovozimda aytildi (tekshirish so‘ralmadi).',
    };
  },
  my_voice_file: async (a, ctx) => {
    const cfg = (ctx && typeof ctx.myVoice === 'function') ? (ctx.myVoice() || {}) : {};
    if (!cfg.key || !cfg.voiceId) {
      return { ok: false, written: false, needs_user: true,
        note: 'Klonlangan ovoz sozlanmagan — Sozlamalar › Ovoz › “Mening ovozim”. FAYL YASADIM DEMA.' };
    }
    const dest = assertWritable(String((a && a.out) || ''), ctx.writeRoots());
    const r = await eleven.toFile(String((a && a.text) || ''), dest, cfg);
    return r.ok
      ? { ok: true, written: true, file: r.file, bytes: r.bytes, chars: r.chars,
          note: 'Mening ovozimda yozildi: ' + r.bytes + ' bayt (fayl diskdan qayta o‘qildi).' }
      : { ok: false, written: false, why: r.why, note: r.note };
  },
  my_voice_status: async (_a, ctx) => {
    const cfg = (ctx && typeof ctx.myVoice === 'function') ? (ctx.myVoice() || {}) : {};
    if (!cfg.key) return { ok: false, ready: false, needs_user: true, note: 'ElevenLabs kaliti kiritilmagan.' };
    const q = await eleven.quota({ key: cfg.key });
    if (!q.ok) return { ok: false, ready: false, why: q.why, note: q.note };
    return { ok: true, ready: !!cfg.voiceId && !q.out, voice: cfg.voiceName || '', left: q.left,
      used: q.used, limit: q.limit, out: q.out, nearly_out: q.nearly_out, resets_at: q.resets_at, note: q.note };
  },
  sound_settings: (a) => msnd.soundSettings(a || {}),
  play_sound: (a) => msnd.playSound(a || {}),
  file_tools: (a) => msys3.fileTools({
    ...(a || {}),
    path: a && a.path ? assertWritable(a.path) : '',
    path2: a && a.path2 ? assertReadable(a.path2) : '',
    out: a && a.out ? assertWritable(a.out) : '',
  }),
  file_holder: (a) => msys3.fileHolder({ ...(a || {}), path: assertReadable(a.path) }),
  trash_restore: (a) => msys3.trashRestore(a || {}),
  text_stat: (a) => msys3.textStat({
    ...(a || {}), path: a && a.path ? assertReadable(a.path) : '',
  }),
  notify_manage: (a) => msys3.notifyManage(a || {}),
  world_time: (a) => msys3.worldTime(a || {}),
  tidy_scan: (a) => msys3.tidyScan(a || {}),
  saved_passwords: (a) => more.savedPasswords(a || {}),
  read_selection: (a) => more.readSelection(a || {}),
  replace_selection: (a) => more.replaceSelection(a || {}),
  memory_find: (a, ctx) => more.memoryFind({ ...(a || {}), memory: ctx.memory ? ctx.memory() : null }),
  memory_forget: (a, ctx) => {
    if (!ctx.memoryForget) return { ok: false, note: 'Xotira qatlami ulanmagan.' };
    const r = ctx.memoryForget(a && a.id, a && a.text);
    return r.removed
      ? { ok: true, removed: true, kind: r.kind, text: r.text, verified: true }
      : { ok: false, note: `Xotirada bunday yozuv topilmadi (${(a && (a.text || a.id)) || '—'}) — \`memory_find\` bilan avval top. “O‘chirdim” DEMA.` };
  },
  compare_files: (a) => extra.compareFiles(assertReadable(a.a), assertReadable(a.b)),
  show_hidden_files: (a) => extra.hiddenFiles(a || {}),
  set_file_tag: (a, ctx) => extra.setTag({ path: assertWritable(a.path, ctx.writeRoots()), tag: a.tag }),
  download_file: (a, ctx) => extra.downloadFile({ url: a.url, to: assertWritable(a.to, ctx.writeRoots()) }),
  convert_doc: (a, ctx) => extra.convertDoc({
    path: assertReadable(a.path), to: a.to,
    out: a.out ? assertWritable(a.out, ctx.writeRoots()) : '' }),
  ocr_image: (a) => extra.ocrImage({ path: assertReadable(a.path), ocr }),
  say_text: (a, ctx) => extra.sayText({ text: a.text, voice: a.voice, rate: a.rate,
    out: a.out ? assertWritable(a.out, ctx.writeRoots()) : '' }),
  audio_device: (a) => extra.audioDevice(a || {}),
  mic_mute: (a) => extra.micMute(a || {}),
  top_processes: (a) => extra.topProcesses(a || {}),
  force_quit_app: (a) => extra.forceQuit(a || {}),
  open_settings_pane: (a) => extra.openSettingsPane(a || {}),
  software_update: (a) => extra.softwareUpdate(a || {}),
  login_items: () => extra.loginItems(),
  time_machine: (a) => extra.timeMachine(a || {}),
  network_speed: () => extra.networkSpeed(),
  vpn_toggle: (a) => extra.vpnToggle(a || {}),
  disk_usage: (a) => extra.diskUsage({ path: a && a.path ? assertReadable(a.path) : HOME, limit: a && a.limit }),
  clean_caches: (a) => extra.cleanCaches(a || {}),
  timer_set: (a) => extra.timerSet(a || {}),
  keyboard_layout: (a) => extra.keyboardLayout(a || {}),
  screen_record: (a, ctx) => extra.screenRecord({ action: a && a.action,
    out: a && a.out ? assertWritable(a.out, ctx.writeRoots()) : '' }),
  desktop_control: (a) => extra.desktopControl(a || {}),
  calendar_move: (a) => extra.calendarMove(a || {}),
  browser_action: (a) => web.browserAction(a || {}),
  mail_action: (a) => comm.mailAction(a || {}),
  make_call: (a) => comm.makeCall(a || {}),
  // Veb-xizmatni NOMI bo'yicha ochish: "notionni och", "uzumni och", "kun uzni och".
  // Ilgari bunday iltimos DASTUR qidiruviga ketib "o'rnatilmagan" degan yolg'on javob olardi.
  open_web_service: async (a) => {
    const hit = webapps.get(a && a.name);
    if (!hit) return { ok: false, services: webapps.TABLE.map(w => w.id).slice(0, 60),
      note: `"${a && a.name}" jadvalda yo'q — to'liq manzilini bilsang open_web ishlat.` };
    const r = await web.openUrl({ url: hit.url, newTab: a && a.new_tab !== false });
    return { ...r, service: hit.id, url: hit.url, kind: hit.kind };
  },

  // ----- the browser -----
  // Chrome answers to scripting, so the web is reached by reading the page and clicking
  // elements by name — not by hunting for them in a screenshot. Gmail, search and any web
  // app become usable this way.
  open_web: (a) => web.openUrl(a),
  list_tabs: () => web.tabs(),
  focus_tab: (a) => web.focusTab(a),
  // 1.20.0 — “Instagramdan chiqib ket”: veb-xizmat Mac'da dastur emas, VARAQ.
  close_tab: (a) => web.closeTab(a),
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
  // 1.16.2 — avval BRAUZERSIZ qidiruv (lib/websearch.js): Chrome ochilmaydi, AppleScript
  // ruxsati va API kalit kerak emas, qo'lsiz rejimda ham ishlaydi. Egasining sinovida
  // "Poshkentni ob-havo qanaqa?" aynan brauzer yo'li yiqilgani uchun javobsiz qolgan.
  // Brauzersiz yo'l rad etilsa (403/429), eski brauzer yo'li zaxira bo'lib qoladi.
  learn_how: async (a, ctx) => {
    const o = a || {};
    const task = String(o.task || '').trim();
    if (!task) return { ok: false, error: 'Nimani o‘rganish kerakligini ayt (task).' };
    if (!ctx || typeof ctx.learn !== 'function') {
      return { ok: false, error: 'O‘rganish qatlami ulanmagan.' };
    }
    return await ctx.learn({ task, app: String(o.app || '').trim(), fresh: !!o.fresh });
  },
  // BOSHQA AI CHATIGA ISH TOPSHIRISH (1.20.0) — lib/delegate.js.
  // Egasi: "Claude'ga kirib, AI control bo'limiga kirib, uni qaytadan tizimlagin —
  // buni men aytmayman, O'ZING aytgin." Topshiriq matnini ilova yozadi.
  ai_chat_task: async (a, ctx) => {
    const o = a || {};
    const goal = String(o.goal || o.task || '').trim();
    const text = String(o.text || '').trim();
    if (!goal && !text) return { ok: false, error: 'Nima topshirilsin? (goal)' };
    return await delegate.run({
      service: String(o.service || '').trim() || 'claude',
      chat: String(o.chat || '').trim(),
      goal, text,
      newChat: !!o.new_chat,
      waitReply: o.wait !== false,
      timeoutMs: Number(o.timeout_ms) > 0 ? Math.min(300000, Number(o.timeout_ms)) : 120000,
      browser: web,
      ask: ctx && typeof ctx.composeAsk === 'function' ? ctx.composeAsk : null,
      ctx: { app: String(o.app || '') },
    });
  },
  ai_chat_read: async (a) => {
    const o = a || {};
    return await delegate.reply({
      service: String(o.service || '').trim() || 'claude',
      browser: web,
      timeoutMs: Number(o.timeout_ms) > 0 ? Math.min(300000, Number(o.timeout_ms)) : 60000,
    });
  },
  web_search: async (a) => {
    const o = a || {};
    const query = String(o.query || '');
    const limit = Number(o.limit) > 0 ? Math.min(10, Number(o.limit)) : 5;
    const yt = /youtube/i.test(String(o.engine || ''));
    const r = yt ? await websearch.youtube({ query, limit }) : await websearch.search({ query, limit });
    if (r.ok) return Object.assign({ via: 'to‘g‘ridan-to‘g‘ri' }, r);
    try {
      const b = await web.search(o);
      if (b && b.ok !== false) return Object.assign({ via: 'brauzer' }, b);
      return Object.assign({}, r, { note: `${r.note || ''} Brauzer orqali ham bo‘lmadi.`.trim() });
    } catch (e) {
      return Object.assign({}, r, { note: `${r.note || ''} Brauzer orqali ham bo‘lmadi: ${e.message}`.trim() });
    }
  },
  browser_status: () => web.status(),
  enable_browser_js: () => web.enableJsFromAppleEvents(),
  // 1.50.0 — brauzer-JS'siz: buferxona orqali aniq yozish
  sheet_fill: (a) => paste.sheetFill(a || {}),
  telegram_write: (a) => paste.telegramWrite(a || {}),
  telegram_call: (a) => paste.telegramCall(a || {}),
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
  { name: 'calendar_events', mac: true, danger: false,
    description: 'Kalendar tadbirlari. Oyna BUGUN 00:00 dan boshlanadi, shuning uchun '
      + 'days:1 — aynan bugun (o‘tib ketgan tadbirlar ham ko‘rinadi). Har tadbirda '
      + '`at` ("YYYY-MM-DD HH:MM"), `allDay` va `calendar` bor; ro‘yxat vaqt bo‘yicha '
      + 'saralangan — keyingi tadbir = vaqti hozirdan katta birinchisi.',
    parameters: { type: 'OBJECT', properties: { days: { type: 'INTEGER', description: '1 = bugun, 7 = bir hafta' } } } },
  { name: 'reminders_list', mac: true, danger: false,
    description: 'Bajarilmagan eslatmalar, muddati bilan (`due` = "YYYY-MM-DD HH:MM" yoki null). '
      + 'Vaqt bo‘yicha saralangan, muddatsizlar oxirida. `total` — jami soni: '
      + 'ro‘yxat qisqartirilgan bo‘lsa "hammasi shu" DEMA.',
    parameters: { type: 'OBJECT', properties: { limit: { type: 'INTEGER' }, days: { type: 'INTEGER', description: 'faqat shu kun ichida muddati keladiganlar' } } } },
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
  { name: 'open_app', mac: true, danger: false,
    description: 'Dasturni ochish — OLDINGA chiqadi (egasi ko‘radi). Egasi “och” deb so‘ragan dastur uchun AYNAN SHU vosita; focus_app emas.',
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
  { name: 'calendar_add', mac: true, danger: true,
    description: 'Kalendarga tadbir qo‘shish. `repeat` — daily | weekly | monthly | yearly '
      + '(takrorlanadigan tadbir), `all_day: true` — kun bo‘yi. Takrorlanish/kun bo‘yi belgisi '
      + 'alohida qadamda qo‘yiladi va QAYTA O‘QIB tekshiriladi: tasdiqlanmasa verified:false va '
      + '“takrorlanadigan qildim” DEYILMAYDI (tadbirning o‘zi baribir qo‘shiladi).',
    parameters: { type: 'OBJECT', properties: { title: { type: 'STRING' },
      when: { type: 'STRING', description: 'Mac vaqti bo‘yicha "YYYY-MM-DD HH:MM", masalan "2026-12-11 09:00"' },
      minutes: { type: 'INTEGER' },
      repeat: { type: 'STRING', description: 'daily | weekly | monthly | yearly' },
      all_day: { type: 'BOOLEAN' } }, required: ['title', 'when'] } },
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
    description: 'Dastur oynasidagi barcha matnni o‘qish (chat, xabarlar, sahifa, ro‘yxat). '
      + '`app` ni HAR DOIM ber (masalan app:"Telegram") — shunda AYNAN o‘sha dasturning oynasi o‘qiladi, '
      + 'u boshqa oynalar ostida tursa, hatto yig‘ilgan bo‘lsa ham, va oyna oldinga chiqarilmaydi. '
      + 'app’SIZ chaqirsang butun ekran o‘qiladi va eng oldinda MENING o‘z oynam (AI Suhbat) turgan bo‘lishi mumkin — '
      + 'u holda javobda self:true keladi va o‘sha matnni egasiga o‘qib berish TAQIQLANADI, app bilan qayta o‘qish kerak. '
      + 'Telegram/WhatsApp/Discord kabi dasturlar oyna ichini ko‘rsatmaydi — bu vosita ularni rasm orqali o‘qiydi, '
      + 'ya’ni “xabarlarni o‘qiy olmayman” degan gap NOTO‘G‘RI.',
    parameters: { type: 'OBJECT', properties: { app: { type: 'STRING' }, limit: { type: 'INTEGER' },
      force_ocr: { type: 'BOOLEAN', description: 'oyna ichini o‘tkazib yuborib to‘g‘ridan-to‘g‘ri rasmdan o‘qish' } } } },
  { name: 'find_on_screen', mac: true, danger: false,
    description: 'Matnni topib, bosish koordinatasini qaytaradi. Chatni, qatorni yoki tugmani nomi bo‘yicha bosish kerak bo‘lsa '
      + 'shuni ishlat, keyin click’ga x,y ni ber. `app` ni HAR DOIM ber — aks holda koordinata eng oldindagi oynadan '
      + '(ko‘pincha MENING o‘z oynamdan) olinadi va click butunlay boshqa narsani bosadi.',
    parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' },
      app: { type: 'STRING', description: 'qaysi dasturning oynasida qidirilsin (masalan "Telegram")' },
      limit: { type: 'INTEGER' } }, required: ['query'] } },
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
    description: 'Bosish. `element` (tugma nomi) + `app` — dastur FONDA tursa ham bosiladi. '
      + 'x,y + `app` — bosish ham KURSORSIZ: hodisa aynan o‘sha dasturning oynasiga yuboriladi, egasining kursori va '
      + 'oldidagi dasturi tegilmaydi (yetib borgani oyna rasmi bilan tekshiriladi). Nuqtani see_screen app rasmidan olgan '
      + 'bo‘lsang in_window: true ber. `app`siz x,y — oxirgi chora: ekran ovoz bilan e’lon qilinib olinadi va qaytariladi.',
    parameters: { type: 'OBJECT', properties: {
      element: { type: 'STRING', description: 'tugma yoki maydon nomi' },
      x: { type: 'INTEGER' }, y: { type: 'INTEGER' },
      app: { type: 'STRING', description: 'qaysi dasturga — doim ber' },
      in_window: { type: 'BOOLEAN', description: 'x,y see_screen app rasmidan (oynaga nisbatan) olingan' },
      double: { type: 'BOOLEAN' }, right: { type: 'BOOLEAN' } } } },
  { name: 'press_keys', mac: true, danger: false,
    description: 'Tugma yoki birikma: "cmd+f", "enter", "esc", "down". `app` BERILSA tugma AYNAN o‘sha dasturga yuboriladi '
      + '(fokus o‘zgarmaydi, egasining ishiga tushmaydi) — doim ber. `app`siz tugma OLDINDAGI dasturga ketadi.',
    parameters: { type: 'OBJECT', properties: {
      keys: { type: 'STRING' }, repeat: { type: 'INTEGER' },
      app: { type: 'STRING', description: 'qaysi dasturga — doim ber' } }, required: ['keys'] } },
  { name: 'scroll', mac: true, danger: false,
    description: 'Varaqlash: up, down, left, right, top, bottom. `app` BER — shunda aynan o‘sha dastur oynasi varaqlanadi, '
      + 'u boshqa oynalar ostida tursa ham; kursor va egasining oldidagi dastur tegilmaydi. `app`siz tugma OLDINDAGI dasturga ketadi.',
    parameters: { type: 'OBJECT', properties: { direction: { type: 'STRING' }, amount: { type: 'INTEGER' }, wheel: { type: 'BOOLEAN' },
      app: { type: 'STRING', description: 'qaysi dastur oynasi — doim ber' } } } },
  { name: 'menu_click', mac: true, danger: false,
    description: 'Yuqoridagi menyudan band tanlash: "File>New Window" yoki ["Fayl","Saqlash"].',
    parameters: { type: 'OBJECT', properties: { app: { type: 'STRING' }, path: { type: 'STRING' } }, required: ['path'] } },
  { name: 'focus_app', mac: true, danger: false,
    description: 'Dasturni ISHGA TAYYORLASH. Fon rejimida u FONDA ochiladi — egasining ekrani o‘zgarmaydi, '
      + 'keyin read_window / click element / type_text app bilan ishlayverasan. '
      + 'Rostdan oldinga chiqarish kerak bo‘lsa (egasi ko‘rishi shart) bring_front: true — u ham faqat egasi tegmayotganda. '
      + 'DIQQAT: egasi dasturni OCHISHNI so‘ragan bo‘lsa, bu vosita EMAS — open_app ishlat.',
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
  { name: 'close_tab', mac: true, danger: false,
    description: 'Brauzer varag‘ini YOPISH (sarlavha yoki manzil bo‘yicha). “Instagramdan chiqib ket”, '
      + '“YouTube’ni yop”, “Reels’ni o‘chir” — Instagram/Reels/Facebook/TikTok/Gmail Mac’da DASTUR emas, '
      + 'brauzerdagi varaq: “o‘rnatilmagan” deb AYTMA, shu vosita bilan yop. all: true — mos kelgan hammasi.',
    parameters: { type: 'OBJECT', properties: { match: { type: 'STRING' }, all: { type: 'BOOLEAN' } }, required: ['match'] } },
  { name: 'ai_chat_task', mac: true, danger: false,
    description: 'Brauzerdagi BOSHQA AI chatiga (Claude, ChatGPT, Gemini) ish topshirish: kerakli '
      + 'loyiha/suhbatni ochadi, topshiriq matnini O‘ZI yozadi va yuboradi, javobni o‘qib qaytaradi. '
      + '`goal` — egasining qisqa maqsadi (matnni o‘zim yozaman); `text` — tayyor matn (shunday yuboriladi). '
      + '`chat` — loyiha/suhbat nomi ("AI control"). Hisobga kirilmagan bo‘lsa PAROL YOZILMAYDI: '
      + 'sahifa ochiladi va egasi bir marta o‘zi kiradi.',
    parameters: { type: 'OBJECT', properties: {
      service: { type: 'STRING', description: 'claude | chatgpt | gemini' },
      chat: { type: 'STRING' }, goal: { type: 'STRING' }, text: { type: 'STRING' },
      new_chat: { type: 'BOOLEAN' }, wait: { type: 'BOOLEAN' }, timeout_ms: { type: 'INTEGER' },
    } } },
  { name: 'ai_chat_read', mac: true, danger: false,
    description: 'Brauzerdagi AI chatining OXIRGI javobini o‘qish (javob oqishi tugashini kutadi).',
    parameters: { type: 'OBJECT', properties: { service: { type: 'STRING' }, timeout_ms: { type: 'INTEGER' } } } },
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
    description: 'Internetdan qidirish va natijalarni o‘qib berish. Brauzer OCHILMAYDI '
      + '(to‘g‘ridan-to‘g‘ri so‘rov), shuning uchun qo‘lsiz rejimda ham ishlaydi. '
      + '`ok: false` qaytsa natija YO‘Q — javobni o‘zingdan to‘qima, `note`ni egasiga ayt. '
      + 'JOYGA bog‘liq savolda ("yaqin atrofdagi kafe", "eng yaqin shifoxona", ob-havo) '
      + 'shahar nomi SHART: bilmasang avval egasidan so‘ra, tasodifiy shaharni o‘zingdan qo‘yma.',
    parameters: { type: 'OBJECT', properties: {
      query: { type: 'STRING', description: 'qidiruv matni; joyga bog‘liq bo‘lsa shahar nomi bilan' },
      engine: { type: 'STRING', description: 'duckduckgo (standart), google yoki youtube' },
    }, required: ['query'] } },
  // O'RGANISH (1.17.0). Egasi: "bilmagan ishini soniyalar ichida internetdan o'rganib
  // bajaradigan bo'lsin". Avval XOTIRA (0 soniya, internetsiz), bo'lmasa internet —
  // va o'rganilgani xotiraga yoziladi, ya'ni ikkinchi marta darhol.
  { name: 'learn_how', mac: false, danger: false,
    description: 'BILMAGAN ishni O‘RGANISH: vazifaning aniq qadamlarini qaytaradi. '
      + 'Avval o‘z xotirasidan qaraydi (darhol), bo‘lmasa internetdan o‘rganib xotiraga yozadi. '
      + 'QACHON ISHLATASAN: dasturning menyusi/qadamini ANIQ bilmasang, bir yo‘l ikki marta '
      + 'muvaffaqiyatsiz bo‘lsa, yoki yangi/notanish dastur bilan ishlayotgan bo‘lsang — '
      + 'TAXMIN QILIB bosaverma va “imkonim yo‘q” DEMA, avval shuni chaqir. '
      + 'Qidirish 2–10 soniya oladi: oldidan say_progress bilan “O‘rganyapman” deb ayt. '
      + '`ok:false` bo‘lsa qadam TOPILMADI — o‘zingdan to‘qima.',
    parameters: { type: 'OBJECT', properties: {
      task: { type: 'STRING', description: 'nima qilishni o‘rganish kerak, bitta jumla: "Premiere Pro‘da proksi yoqish"' },
      app: { type: 'STRING', description: 'qaysi dasturda (ixtiyoriy)' },
      fresh: { type: 'BOOLEAN', description: 'true — xotiradagisini o‘tkazib yuborib, qaytadan o‘rgan' },
    }, required: ['task'] } },
  { name: 'browser_status', mac: true, danger: false,
    description: 'Brauzer ochiqmi va sahifani o‘qish imkoni bormi. Veb vositasi xato bersa birinchi shuni ishlat.',
    parameters: { type: 'OBJECT', properties: {} } },
  { name: 'sheet_fill', mac: true, danger: false,
    description: 'Google Sheets: yangi jadval ochib, uni A1 dan boshlab TO‘LDIRADI — Chrome’dagi “Allow JavaScript from Apple Events” KERAK EMAS (ma’lumot buferxona orqali TAB bilan qo‘yiladi). '
      + '`rows` berilmasa kunlik hisob-kitob shabloni (Sana, Izoh, Kategoriya, Daromad, Xarajat, Qoldiq + JAMI, formulalar bilan) qo‘yiladi. '
      + '`rows` — [[katak,...],...]; formulani "=SUM(D2:D9)" ko‘rinishida yoz. Mavjud ochiq varaqqa qo‘yish uchun newSheet:false. '
      + 'Brauzer JS xatosi chiqsa ham Sheets uchun enable_browser_js KERAK EMAS — shu vositani ishlat.',
    parameters: { type: 'OBJECT', properties: {
      rows: { type: 'ARRAY', items: { type: 'ARRAY', items: { type: 'STRING' } }, description: 'jadval qatorlari; bo‘sh qolsa kunlik hisob shabloni' },
      blank: { type: 'BOOLEAN', description: 'true — faqat YANGI BO‘SH Sheets fayli ochadi (“yangi fayl och”), hech narsa yozmaydi' },
      newSheet: { type: 'BOOLEAN', description: 'true (standart) — yangi varaq ochadi' },
      browser: { type: 'STRING', description: 'masalan "Google Chrome"; bo‘sh qolsa standart brauzer' } } } },
  { name: 'telegram_call', mac: true, danger: true,
    description: 'Telegram’da odamga QO‘NG‘IROQ qilish: dasturni oldinga chiqaradi, `to` ni qidirib chatini ochadi va sarlavhadagi qo‘ng‘iroq tugmasini bosadi. `video:true` — video qo‘ng‘iroq (“video qo‘ng‘iroq”, “ko‘ngiroq” = qo‘ng‘iroq). '
      + '“Telegramda qo‘ng‘iroq imkoni yo‘q” DEMA — shu vositani ishlat. Tugma topilmasa ok:false qaytadi. Qo‘ng‘iroqdan oldin egasidan tasdiq ol.',
    parameters: { type: 'OBJECT', properties: {
      to: { type: 'STRING', description: 'odam nomi (bo‘sh — hozir ochiq chat)' },
      video: { type: 'BOOLEAN', description: 'true — video qo‘ng‘iroq' } } } },
  { name: 'telegram_write', mac: true, danger: true,
    description: 'Telegram’da odamga yozish: dasturni oldinga chiqaradi, `to` ni qidiradi, chatni ochadi va `text` ni AYNAN aytilganidek (harfma-harf, o‘/g‘ bilan) qo‘yadi. '
      + 'Ismni o‘zgartirma va qisqartirma: “Firdavs” — “Firdavs”. `send:true` bo‘lsagina yuboradi; aks holda xabar maydonida qoladi. '
      + 'Yuborishdan oldin egasidan tasdiq ol.',
    parameters: { type: 'OBJECT', properties: {
      to: { type: 'STRING', description: 'chat/odam nomi (bo‘sh — ochiq chatga yozadi)' },
      text: { type: 'STRING' }, send: { type: 'BOOLEAN', description: 'true — Enter bosib yuboradi' } }, required: ['text'] } },
  { name: 'enable_browser_js', mac: true, danger: false,
    description: 'Chrome’da “Allow JavaScript from Apple Events”ni yoqish (menyudan o‘zi bosadi).',
    parameters: { type: 'OBJECT', properties: {} } },
  { name: 'run_web_js', mac: true, danger: true,
    description: 'Sahifada JavaScript bajarish — boshqa veb vositalari yetmagandagina.',
    parameters: { type: 'OBJECT', properties: { code: { type: 'STRING' } }, required: ['code'] } },

  { name: 'wait', mac: true, danger: false,
    description: 'Bir oz kutish (dastur yuklanishi, oyna ochilishi uchun). Soniyada.',
    parameters: { type: 'OBJECT', properties: { seconds: { type: 'NUMBER' } } } },
  // ----- Qo'lsiz rejim va navbat (har qaysi dvigatelda ishlaydi) -----
  // Nega VOSITA: Live rejimida gap to'g'ridan-to'g'ri modelga ketadi, lokal regex esa
  // faqat claude-voice yo'lida ishlaydi. Vosita bo'lsa — uchala rejimda bir xil, va
  // model "qaysi rejim?" deb qayta so'ramaydi (1.16.1 sinovi).
  { name: 'hands_free_mode', mac: false, danger: false,
    description: 'Qo‘lsiz (mashina) rejimini yoqish yoki o‘chirish. “Mashina rejimini yoq”, '
      + '“haydayapman”, “qo‘lim band”, “ekranga qaray olmayman”, “rejimini yoq” — HAMMASI shu '
      + 'vosita (ekran rejimi EMAS; qorong‘i/tungi rejim boshqa narsa — set_appearance). '
      + '“Keldim”, “to‘xtadim”, “qo‘lim bo‘sh” — o‘chirish. Yoqilganda javoblar qisqaradi, '
      + 'tasdiq ovozda so‘raladi, ekran kerak bo‘lgan ish keyinga suriladi.',
    parameters: { type: 'OBJECT', properties: {
      on: { type: 'BOOLEAN', description: 'true — yoqish, false — o‘chirish' },
    }, required: ['on'] } },

  { name: 'queue_status', mac: false, danger: false,
    description: 'Navbatda nechta ish borligini va hozir nima bajarilayotganini aytadi. '
      + '“Nima qilyapsan?”, “navbatda nima bor?”, “qancha ish qoldi?” uchun. '
      + '`say` — ovozda o‘qishga tayyor qisqa matn; uni O‘ZGARTIRMASDAN ishlat.',
    parameters: { type: 'OBJECT', properties: {} } },

  { name: 'queue_cancel', mac: false, danger: false,
    description: 'Navbatdagi ishni bekor qiladi. `which`: “all” — hammasi (“hammasini bekor '
      + 'qil”, “navbatni tozala”), “current” — hozir bajarilayotgani, “last” — oxirgi qo‘shilgani. '
      + 'Bekor qilingan ish BAJARILMAYDI — “bajardim” dema, nechtasi bekor qilinganini ayt.',
    parameters: { type: 'OBJECT', properties: {
      which: { type: 'STRING', description: 'all | current | last (standart: all)' },
    } } },

  // ----- Claude Code CLI -----
  { name: 'claude_code_check', mac: true, danger: false,
    description: 'Mac’da `claude` CLI (Claude Code) bor-yo‘qligini tekshirish va qaysi '
      + 'loyihalarda ish bajarsa bo‘lishini bilish. Qaytaradi: installed, path, version, '
      + 'folders (loyiha papkalari), how (o‘rnatilmagan bo‘lsa yo‘li). `version` yo‘q bo‘lsa '
      + 'CLI bor, lekin versiyasi bilinmadi — “o‘rnatilmagan” DEMA.',
    parameters: { type: 'OBJECT', properties: {} } },

  { name: 'claude_code_task', mac: true, danger: true,
    description: 'Mac’dagi `claude` CLI’ga HAQIQIY ish topshirish: kod yozish, test tuzatish, '
      + 'xatoni topib to‘g‘rilash. “Claude’imga kirib shu ishni qilsin”, “Claude’ga aytib '
      + 'yozdirgin” degan buyruqlar uchun. MUHIM: `folder` ni ANIQ ber — claude_code_check '
      + 'dagi folders’dan tanla yoki egasidan so‘ra, TAXMIN QILMA. `allow_write` standart '
      + 'false (faqat o‘qish/tahlil); fayl o‘zgartirish kerak bo‘lsa ataylab true qil. '
      + 'Natijada `summary` — ovozda aytiladigan matn; `changed` — ROSTDAN o‘zgargan fayllar '
      + '(git’dan olinadi); `timedOut: true` bo‘lsa ish TUGALLANMAGAN, “bajardim” DEMA; '
      + '`denials` bo‘sh emas bo‘lsa Claude ba’zi buyruqni bajara olmagan — shuni ham ayt.',
    parameters: { type: 'OBJECT', properties: {
      prompt: { type: 'STRING', description: 'Claude’ga topshiriq — to‘liq va aniq' },
      folder: { type: 'STRING', description: 'loyiha papkasining to‘liq yo‘li (.git yoki package.json bo‘lishi shart)' },
      allow_write: { type: 'BOOLEAN', description: 'fayl o‘zgartirishga ruxsat (standart false)' },
      timeout_minutes: { type: 'INTEGER', description: 'vaqt chegarasi, daqiqa (standart 20)' },
      budget_usd: { type: 'NUMBER', description: 'pul chegarasi, dollar (ixtiyoriy)' },
    }, required: ['prompt', 'folder'] } },

  { name: 'claude_code_ask', mac: true, danger: false,
    description: 'Mac’dagi `claude` CLI’dan loyiha haqida QISQA savol so‘rash — kod '
      + 'O‘ZGARTIRMAYDI. “Claude’dan so‘ra: bu xato nimadan bo‘ladi” kabi buyruqlar uchun. '
      + 'Javob ovozda o‘qishga mos qisqa matn (`answer`). `verified: false` — bu Claude’ning '
      + 'javobi, tekshirilmagan. Ketma-ket savol uchun oldingi javobning `sessionId` ini '
      + '`resume` ga ber.',
    parameters: { type: 'OBJECT', properties: {
      question: { type: 'STRING', description: 'savol' },
      folder: { type: 'STRING', description: 'loyiha papkasining to‘liq yo‘li' },
      resume: { type: 'STRING', description: 'oldingi javobdagi sessionId (ixtiyoriy)' },
    }, required: ['question', 'folder'] } },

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

  // ---------- 1.19.0: MacBook'ni to'liq boshqarish ----------
  { name: 'drag', mac: true, danger: false,
    description: 'Sichqoncha bilan TORTISH: faylni papkaga, klipni timeline’da surish, slider (ovoz/yorqinlik/trimmer) '
      + 'qo‘yish, oynani sarlavhasidan ko‘chirish, ro‘yxatda bir nechta elementni belgilash. '
      + 'Koordinatalar ekran bo‘yicha — avval `find_on_screen({query, app})` yoki `read_window` bilan nuqtani ol. '
      + 'Harakat bo‘laklarga bo‘lib yuboriladi, shuning uchun Finder/Premiere ham sezadi. '
      + '`app` ber — tortish avval KURSORSIZ, aynan o‘sha dastur oynasiga yuboriladi; bo‘lmasa ekran ovoz bilan e’lon qilinib olinadi va qaytariladi. '
      + 'Nuqtalar see_screen app rasmidan bo‘lsa in_window: true.',
    parameters: { type: 'OBJECT', properties: {
      app: { type: 'STRING', description: 'qaysi dastur oynasida — doim ber' },
      in_window: { type: 'BOOLEAN', description: 'nuqtalar oynaga nisbatan (see_screen app rasmidan)' },
      from_x: { type: 'NUMBER' }, from_y: { type: 'NUMBER' },
      to_x: { type: 'NUMBER' }, to_y: { type: 'NUMBER' },
      steps: { type: 'INTEGER', description: 'nechta bo‘lakka bo‘linsin (standart 12)' },
      hold_ms: { type: 'INTEGER', description: 'bosib turish vaqti (standart 120)' },
      button: { type: 'STRING', description: 'left (standart) yoki right' },
    }, required: ['from_x', 'from_y', 'to_x', 'to_y'] } },
  { name: 'wait_for', mac: true, danger: false,
    description: 'Ekranda MATN paydo bo‘lguncha kutish — bosgandan keyin chat yuklanishini, dialog chiqishini, '
      + 'eksport tugashini kutish uchun. `wait` bilan ko‘r kutishning o‘rniga shuni ishlat: natijaning O‘ZINI kutadi. '
      + '`found:false` kelsa ISH BAJARILMAGAN — "bajardim" DEMA, boshqa yo‘l sina.',
    parameters: { type: 'OBJECT', properties: {
      text: { type: 'STRING', description: 'kutilayotgan matn (qismi ham bo‘ladi)' },
      app: { type: 'STRING', description: 'qaysi dasturning oynasida — HAR DOIM ber' },
      timeout_ms: { type: 'INTEGER', description: 'standart 15000, ko‘pi bilan 120000' },
      every_ms: { type: 'INTEGER' },
    }, required: ['text'] } },
  { name: 'menu_list', mac: true, danger: false,
    description: 'Dasturning menyularini yoki bitta menyuning BANDLARINI o‘qish. `menu_click` dan OLDIN shuni chaqir: '
      + 'band nomini taxmin qilib bosish (masalan "Export" aslida "Export As…" bo‘lsa) xato qiladi. '
      + '`menu` berilmasa yuqoridagi menyular ro‘yxati qaytadi.',
    parameters: { type: 'OBJECT', properties: {
      app: { type: 'STRING' },
      menu: { type: 'STRING', description: 'masalan "File" — shu menyuning bandlari qaytadi' },
    } } },
  { name: 'window_control', mac: true, danger: false,
    description: 'Oynani boshqarish: minimize (yig‘ish), unminimize, close (yopish), fullscreen, unfullscreen, '
      + 'move (x,y), resize (width,height), center, front (oldinga), next (dasturning ikkinchi oynasiga). '
      + 'Natija QAYTA O‘QILADI (`after`) — o‘zgarmagan bo‘lsa "qildim" DEMA.',
    parameters: { type: 'OBJECT', properties: {
      app: { type: 'STRING', description: 'berilmasa oldindagi dastur' },
      action: { type: 'STRING' },
      x: { type: 'NUMBER' }, y: { type: 'NUMBER' },
      width: { type: 'NUMBER' }, height: { type: 'NUMBER' },
      index: { type: 'INTEGER', description: 'nechanchi oyna (standart 1)' },
    }, required: ['action'] } },

  { name: 'message_send', mac: true, danger: true,
    description: 'iMessage/SMS XABAR YUBORISH. `to` — ism (kontaktlardan raqam topiladi), telefon yoki email. '
      + 'Raqamni O‘ZINGDAN TO‘QIMA: kontaktda topilmasa xato qaytadi, shunda egasidan so‘ra. '
      + 'Yuborilgach baza o‘qib tasdiqlanadi (`confirmed`); `confirmed:false` bo‘lsa IKKINCHI MARTA YUBORMA, '
      + 'avval `messages_search` bilan tekshir. Telegram/WhatsApp uchun bu ishlamaydi — u yerda ekran yo‘li.',
    parameters: { type: 'OBJECT', properties: {
      to: { type: 'STRING' }, text: { type: 'STRING' },
      service: { type: 'STRING', description: 'iMessage (standart) yoki sms' },
    }, required: ['to', 'text'] } },
  { name: 'mail_search', mac: true, danger: false,
    description: 'Mail.app dan xat o‘qish/qidirish (mavzu va yuboruvchi bo‘yicha). `unread_only:true` — faqat '
      + 'o‘qilmaganlar. Xat matni 600 belgida kesiladi (`truncated:true`) — davomini O‘ZINGDAN TO‘QIMA. '
      + '`total` jami sonni beradi: ro‘yxat kesilgan bo‘lsa "hammasi shu" DEMA.',
    parameters: { type: 'OBJECT', properties: {
      query: { type: 'STRING' }, limit: { type: 'INTEGER' },
      unread_only: { type: 'BOOLEAN' },
      mailbox: { type: 'STRING', description: 'inbox (standart), sent, drafts, junk' },
    } } },
  { name: 'mail_send', mac: true, danger: true,
    description: 'Pochta yuborish (Mail.app). `to` — email yoki kontakt ismi. `send:false` bo‘lsa faqat qoralama '
      + 'ochiladi (yuborilmaydi). Manzilni O‘ZINGDAN TO‘QIMA.',
    parameters: { type: 'OBJECT', properties: {
      to: { type: 'STRING' }, subject: { type: 'STRING' }, text: { type: 'STRING' },
      cc: { type: 'STRING' }, send: { type: 'BOOLEAN' },
    }, required: ['to'] } },

  { name: 'media_control', mac: true, danger: false,
    description: 'Musiqa/videoni boshqarish: play, pause, toggle, next, previous, stop. `app` berilmasa ochiq '
      + 'pleyer (Music/Spotify/TV/VLC/IINA) topiladi; pleyer yo‘q bo‘lsa yoki `use_key:true` bo‘lsa '
      + 'klaviaturadagi media tugmasi yuboriladi (brauzerdagi YouTube uchun shu). Ovoz balandligi — `set_volume`, '
      + 'bu BOSHQA ish: "to‘xtat" deganda ovozni pasaytirma.',
    parameters: { type: 'OBJECT', properties: {
      action: { type: 'STRING' }, app: { type: 'STRING' }, use_key: { type: 'BOOLEAN' },
    }, required: ['action'] } },
  { name: 'now_playing', mac: true, danger: false,
    description: 'Hozir nima o‘ynayapti (dastur, qo‘shiq, ijrochi, holat). Ekrandan taxmin qilma — shuni chaqir.',
    parameters: { type: 'OBJECT', properties: {} } },

  { name: 'system_toggle', mac: true, danger: false,
    description: 'Tizim kalitlari: wifi, bluetooth, dnd (bezovta qilmaslik), night_shift, caffeinate (Mac uxlamasin), '
      + 'airdrop. `on` berilmasa holat teskarisiga o‘tadi. Natija qayta o‘qiladi: `verified:false` yoki '
      + '`on:null` bo‘lsa ISH BAJARILMAGAN — `note`da nimaga ekani yozilgan, shuni egasiga AYT.',
    parameters: { type: 'OBJECT', properties: {
      what: { type: 'STRING' }, on: { type: 'BOOLEAN' },
    }, required: ['what'] } },
  { name: 'power_action', mac: true, danger: true,
    description: 'Quvvat: restart (qayta ishga tushirish), shutdown (o‘chirish), logout (hisobdan chiqish), '
      + 'sleep, screen_off. Saqlanmagan ish bo‘lsa macOS o‘zi so‘raydi, shuning uchun "bajarildi" emas, '
      + '"buyruq berildi" deb ayt.',
    parameters: { type: 'OBJECT', properties: { action: { type: 'STRING' } }, required: ['action'] } },

  { name: 'zip_path', mac: true, danger: false,
    description: 'Fayl yoki papkani ZIP arxivga yig‘ish (`ditto`, Finder bilan bir xil natija). '
      + 'Arxiv yaratilmagan bo‘lsa xato qaytadi — "arxivladim" DEMA.',
    parameters: { type: 'OBJECT', properties: { source: { type: 'STRING' }, out: { type: 'STRING' } }, required: ['source'] } },
  { name: 'unzip_path', mac: true, danger: false,
    description: 'ZIP arxivni ochish. `out` berilmasa arxiv yonidagi papkaga chiqadi.',
    parameters: { type: 'OBJECT', properties: { file: { type: 'STRING' }, out: { type: 'STRING' } }, required: ['file'] } },
  { name: 'copy_path', mac: true, danger: false,
    description: 'Fayl/papkani NUSXALASH (asli joyida qoladi). Manzilda shu nomli narsa bo‘lsa xato qaytadi.',
    parameters: { type: 'OBJECT', properties: { source: { type: 'STRING' }, target: { type: 'STRING' } }, required: ['source', 'target'] } },
  { name: 'quick_look', mac: true, danger: false,
    description: 'Faylni Quick Look oynasida ko‘rsatish — dasturni ochmasdan (egasining ishini to‘smaydi).',
    parameters: { type: 'OBJECT', properties: { file: { type: 'STRING' } }, required: ['file'] } },
  { name: 'empty_trash', mac: true, danger: true,
    description: 'Chiqindi qutisini bo‘shatish — QAYTARIB OLINMAYDI.',
    parameters: { type: 'OBJECT', properties: {} } },
  { name: 'eject_disk', mac: true, danger: false,
    description: 'Tashqi diskni chiqarish. `name` berilmasa chiqariladigan disklar ro‘yxati qaytadi.',
    parameters: { type: 'OBJECT', properties: { name: { type: 'STRING' } } } },

  // ----- 1.22.0 — 577 iltimos skaneridan chiqqan 102 teshik (bo'lim 6.17) -----
  { name: 'printers', mac: true, danger: false,
    description: 'Sozlangan printerlar, ularning holati va chop etish navbati. '
      + '“Printer ro‘yxatini ko‘rsat”, “navbatda nima bor”. Printer bo‘lmasa ochiq aytadi.',
    parameters: { type: 'OBJECT', properties: {} } },
  { name: 'print_file', mac: true, danger: true,
    description: 'Faylni printerga YUBORISH (`lp`). “Shu faylni chop et”, “ikki tomonlama chop et”. '
      + 'Qog‘ozga chiqqanini kod bilan tasdiqlay olmaydi — faqat navbatga yuborilganini aytadi. '
      + 'PDF qilish bu vosita EMAS (convert_doc yoki dasturning “Save as PDF” oynasi).',
    parameters: { type: 'OBJECT', properties: { path: { type: 'STRING' }, printer: { type: 'STRING' },
      copies: { type: 'NUMBER' }, duplex: { type: 'BOOLEAN' } }, required: ['path'] } },
  { name: 'cancel_prints', mac: true, danger: false,
    description: 'Chop etish navbatini bekor qilish (hammasi yoki bitta ish).',
    parameters: { type: 'OBJECT', properties: { all: { type: 'BOOLEAN' }, job: { type: 'STRING' } } } },
  { name: 'bluetooth_devices', mac: true, danger: false,
    description: 'Juftlangan Bluetooth qurilmalari: ulanganmi va BATAREYA darajasi (AirPods uchun chap/o‘ng alohida). '
      + '“Quloqchin zaryadi qancha”, “sichqoncha batareyasi”. Qurilma daraja bermasa TO‘QIMAYDI.',
    parameters: { type: 'OBJECT', properties: {} } },
  { name: 'audio_info', mac: true, danger: false,
    description: 'Ovoz qurilmalari ro‘yxati (system_profiler): qaysi karnay/mikrofon bor, qaysi biri STANDART, '
      + 'sample rate, ulanish turi. “Qaysi mikrofon ishlayapti”, “ovoz qayerdan chiqyapti”. Ma’lumot kelmasa TO‘QIMAYDI.',
    parameters: { type: 'OBJECT', properties: {} } },
  { name: 'battery_health', mac: true, danger: false,
    description: 'Batareya SALOMATLIGI (system_profiler): sikl soni, holati (Normal/Service), maksimal sig‘im foizi. '
      + '“Batareyam necha sikl bo‘lgan”, “batareya salomatligi qanday”. Batareya topilmasa yoki maydon kelmasa ochiq aytadi.',
    parameters: { type: 'OBJECT', properties: {} } },
  { name: 'app_sizes', mac: false, danger: false,
    description: 'O‘rnatilgan dasturlar soni va hajmi bo‘yicha eng kattalari. '
      + '“Nechta dastur o‘rnatilgan”, “eng ko‘p joy egallagan dastur qaysi”.',
    parameters: { type: 'OBJECT', properties: { limit: { type: 'NUMBER' } } } },
  { name: 'app_uninstall', mac: true, danger: true,
    description: 'Dasturni SAVATGA ko‘chirish va qolgan sozlama/kesh fayllarini RO‘YXAT qilish (ularni O‘CHIRMAYDI). '
      + '“Bu dasturni butunlay o‘chir”. macOS bilan kelgan dasturlarga tegmaydi.',
    parameters: { type: 'OBJECT', properties: { name: { type: 'STRING' } }, required: ['name'] } },
  { name: 'find_dupes', mac: false, danger: false,
    description: 'Bir xil fayllarni topish: avval hajm, keyin SHA-256. “Takroriy fayllarni top”. '
      + 'HECH NARSA o‘chirmaydi — qaysi nusxani o‘chirishni egasi aytadi.',
    parameters: { type: 'OBJECT', properties: { dir: { type: 'STRING' }, min_kb: { type: 'NUMBER' }, limit: { type: 'NUMBER' } } } },
  { name: 'find_by_size', mac: false, danger: false,
    description: 'Tartibga keltirish uchun ro‘yxat: kind="big" eng katta fayllar, "old" uzoq tegilmaganlar, '
      + '"empty_dirs" bo‘sh papkalar, "junk" .DS_Store kabi axlat. “Eng katta fayllarni ko‘rsat”, '
      + '“bir yildan beri tegmagan fayllar”. HECH NARSA o‘chirmaydi.',
    parameters: { type: 'OBJECT', properties: { dir: { type: 'STRING' }, kind: { type: 'STRING' },
      min_mb: { type: 'NUMBER' }, older_days: { type: 'NUMBER' }, limit: { type: 'NUMBER' } } } },
  { name: 'display_setting', mac: true, danger: false,
    description: 'Ko‘rinish: invert (ranglar teskari), grayscale, reduce_motion, reduce_transparency, '
      + 'increase_contrast, menubar_autohide, cursor_size (1–4), screensaver. '
      + 'Tizim SHRIFTI o‘lchamini macOS kod bilan o‘zgartirmaydi — buni ochiq aytadi.',
    parameters: { type: 'OBJECT', properties: { action: { type: 'STRING' }, on: { type: 'BOOLEAN' }, size: { type: 'NUMBER' } }, required: ['action'] } },
  { name: 'set_wallpaper', mac: true, danger: false,
    description: 'Ish stoli rasmini o‘zgartirish (rasm yo‘li kerak).',
    parameters: { type: 'OBJECT', properties: { path: { type: 'STRING' } }, required: ['path'] } },
  { name: 'spaces_action', mac: true, danger: false,
    description: 'Ish stollari: next/prev (o‘ng/chap ish stoli), hide_others (boshqa dasturlarni yashirish), '
      + 'stage_manager. “Yangi ish stoli yarat” — macOS’da qisqartmasi YO‘Q, buni ochiq aytadi.',
    parameters: { type: 'OBJECT', properties: { action: { type: 'STRING' } }, required: ['action'] } },
  { name: 'net_info', mac: true, danger: false,
    description: 'Tarmoq ma’lumoti: IP manzillar, router, DNS serverlar, Wi-Fi nomi. '
      + '“IP manzilim nima”, “qaysi wifiga ulanganman”. SSID ko‘rinmasa “ulanmagan” DEMAYDI.',
    parameters: { type: 'OBJECT', properties: {} } },
  { name: 'wifi_password', mac: true, danger: false,
    description: 'Wi-Fi paroli so‘ralganda: macOS buni kod bilan BERMAYDI (Keychain egasining parolini alohida '
      + 'oynada so‘raydi). Shu vosita nima qilish kerakligini aytadi — parolni TO‘QIMAYDI.',
    parameters: { type: 'OBJECT', properties: { name: { type: 'STRING' } } } },
  { name: 'set_dns', mac: true, danger: true,
    description: 'DNS serverlarni o‘zgartirish (masalan ["1.1.1.1"]); tiklash uchun ["empty"]. '
      + 'Natijani qayta o‘qib tekshiradi.',
    parameters: { type: 'OBJECT', properties: { servers: { type: 'ARRAY', items: { type: 'STRING' } }, service: { type: 'STRING' } }, required: ['servers'] } },
  { name: 'pdf_action', mac: true, danger: true,
    description: 'PDF bilan ishlash (macOS PDFKit, qo‘shimcha dastur SHART EMAS): info (sahifa soni, '
      + 'o‘lcham), text (matnni olish), split (har sahifa alohida fayl), pick (faqat aytilgan sahifalar), '
      + 'drop (aytilganini olib tashlash), rotate (burish), reorder (tartibni o‘zgartirish), merge '
      + '(bir nechta PDF’ni qo‘shish — `paths`), lock (parol qo‘yish — `new_password`), unlock (parolni '
      + 'yechish — `password`), to_images (sahifalarni PNG qilish), from_images (rasmlardan PDF yasash — '
      + '`paths`). `pages`: "1,3-5" (odam sanaydigan tartibda, 1 dan). Natija fayli DISKDAN qayta '
      + 'o‘qiladi — yozilmagan bo‘lsa ok:false. Matnni O‘CHIRISH (redact) QILINMAYDI va buni ochiq aytadi.',
    parameters: { type: 'OBJECT', properties: {
      action: { type: 'STRING', enum: ['info', 'text', 'split', 'pick', 'drop', 'rotate', 'reorder',
        'merge', 'lock', 'unlock', 'to_images', 'from_images', 'redact'] },
      path: { type: 'STRING' }, paths: { type: 'ARRAY', items: { type: 'STRING' } },
      pages: { type: 'STRING' }, order: { type: 'STRING' }, degrees: { type: 'NUMBER' },
      password: { type: 'STRING' }, new_password: { type: 'STRING' }, out: { type: 'STRING' } },
      required: ['action'] } },
  { name: 'image_action', mac: true, danger: true,
    description: 'Rasm bilan ishlash (`sips` — macOS’ning o‘zida bor): info, resize (`width`/`height` '
      + 'yoki `max_side`), convert (`format`: jpg/png/heic/tiff/gif/bmp), crop, rotate (`degrees`), '
      + 'compress (`quality` 0–100), strip (rang profilini olib tashlash). `paths` bilan bir nechta '
      + 'faylga (40 tagacha) birdan. Natija har fayl uchun alohida qaytadi. Fonni olib tashlash '
      + '(remove_bg) va “sifatini yaxshilash” QILINMAYDI — ochiq rad etadi; `strip` EXIF/GPS ni '
      + 'o‘chirmaydi, faqat rang profilini — buni ham ochiq aytadi.',
    parameters: { type: 'OBJECT', properties: {
      action: { type: 'STRING', enum: ['info', 'resize', 'convert', 'crop', 'rotate', 'compress',
        'strip', 'remove_bg', 'enhance'] },
      path: { type: 'STRING' }, paths: { type: 'ARRAY', items: { type: 'STRING' } },
      width: { type: 'NUMBER' }, height: { type: 'NUMBER' }, max_side: { type: 'NUMBER' },
      format: { type: 'STRING' }, quality: { type: 'NUMBER' }, degrees: { type: 'NUMBER' },
      out: { type: 'STRING' } }, required: ['action'] } },
  { name: 'media_convert', mac: true, danger: true,
    description: 'Audio/video o‘zgartirish (`avconvert` + `afconvert` + AVFoundation — qo‘shimcha dastur '
      + 'SHART EMAS): frame (videodan kadr olish — `at` soniya), gif (qisqa GIF — `start`/`seconds`/`fps`), '
      + 'extract_audio (videodan ovozni m4a qilib ajratish), convert_audio (`format`: m4a/aac/wav/aiff/caf), '
      + 'trim (`start`/`seconds`), resize (`size`: 480/540/720/1080/2160), convert (`format`: mp4/mov/m4v). '
      + 'MP3 ga o‘girish macOS’ning o‘z vositalarida MUMKIN EMAS — ffmpeg bo‘lmasa ochiq rad etadi. '
      + 'Tezlikni o‘zgartirish, videolarni qo‘shish, shovqinni tozalash, subtitr yopish ham qila olmaydi '
      + 'va buni har birida alohida aytadi — “qildim” DEMAYDI.',
    parameters: { type: 'OBJECT', properties: {
      action: { type: 'STRING', enum: ['frame', 'gif', 'extract_audio', 'audio', 'convert_audio',
        'trim', 'resize', 'convert', 'speed', 'join', 'split', 'denoise', 'subtitle',
        'burn_subtitle', 'separate_stems'] },
      path: { type: 'STRING' }, out: { type: 'STRING' }, at: { type: 'NUMBER' },
      start: { type: 'NUMBER' }, seconds: { type: 'NUMBER' }, fps: { type: 'NUMBER' },
      format: { type: 'STRING' }, size: { type: 'NUMBER' }, max_side: { type: 'NUMBER' } },
      required: ['action', 'path'] } },
  { name: 'media_info', mac: true, danger: false,
    description: 'Audio/video ma’lumoti: davomiylik, o‘lcham, FPS, ovoz bor-yo‘qligi, hajm. '
      + '“Bu video qancha davom etadi”, “qanday o‘lchamda”. AVFoundation o‘qiy olmasa `mdimport`/`afinfo` '
      + 'bilan urinadi; hech biri bermasa ok:false — RAQAMNI O‘ZIDAN TO‘QIMAYDI.',
    parameters: { type: 'OBJECT', properties: { path: { type: 'STRING' } }, required: ['path'] } },
  { name: 'screen_time', mac: true, danger: false,
    description: 'Ekran vaqti: qaysi dasturda qancha vaqt o‘tgani (macOS’ning o‘z Knowledge bazasidan, '
      + 'faqat O‘QISH). `days` — oxirgi necha kun (standart 1), `app` — faqat shu dastur. Bazaga ruxsat '
      + 'bo‘lmasa (Full Disk Access) ok:false + needs_user qaytadi va qayerdan ko‘rishni aytadi — '
      + 'SOAT TO‘QIMAYDI.',
    parameters: { type: 'OBJECT', properties: { days: { type: 'NUMBER' }, app: { type: 'STRING' } } } },

  // ================= 1.24.0: 977 ta iltimos skaneridan chiqqan 10 yangi vosita =================
  { name: 'access_setting', mac: true, danger: false,
    description: 'Kirish-qulaylik (Accessibility) sozlamasi: diktovka, VoiceOver, yopishqoq tugmalar, '
      + 'harakatni kamaytirish, zoom, ekran klaviaturasi, ovoz bilan boshqarish, kursor o‘lchami, '
      + 'ovoz balansi. MUHIM: macOS bu sozlamalarni SIP bilan qulflagan — KOD BILAN YOQIB BO‘LMAYDI. '
      + 'Vosita hozirgi qiymatni o‘qiydi va bo‘limni ochadi, ok:false + needs_user qaytaradi: '
      + '“YOQDIM” DEYISH TAQIQLANADI, “bo‘limni ochdim, bir marta bosing” deyiladi. '
      + 'Istisno: `cursor_speed`/`trackpad_speed` — ular global domenda, yoziladi va qayta o‘qib tekshiriladi.',
    parameters: { type: 'OBJECT', properties: {
      item: { type: 'STRING', description: 'dictation | voiceover | sticky_keys | slow_keys | reduce_motion | zoom | onscreen_keyboard | voice_control | cursor_size | color_blind | audio_balance | cursor_speed | trackpad_speed' },
      value: { type: 'NUMBER', description: 'faqat cursor_speed/trackpad_speed uchun (0–10)' },
      read_only: { type: 'BOOLEAN', description: 'true — faqat hozirgi holatni aytadi, bo‘lim ochilmaydi' },
    }, required: ['item'] } },
  { name: 'file_manage', mac: true, danger: true,
    description: 'Fayl/papka boshqaruvi: `hide`/`unhide` (yashirish — chflags), `readonly`/`writable` '
      + '(faqat-o‘qish — chmod), `alias` (yorliq/symlink yasash, `out` — qayerga), `by_tag` (rangli teg '
      + 'bo‘yicha topish — `tag`: Red/Green/Blue…), `renumber` (papkadagi fayllarni ketma-ket raqamlash — '
      + '`prefix`, `start`, `ext`), `sort_by_type` (turi bo‘yicha papkalarga ajratish), `empty_folders` '
      + '(bo‘sh papkalarni topish; `delete:true` bilan o‘chirish). HAR BIR AMAL diskdan qayta o‘qib '
      + 'tekshiriladi; tekshirilmasa ok:false. `by_tag` da yangi teg Spotlight indeksiga darhol '
      + 'tushmasligi haqida ogohlantiradi — “umuman yo‘q” deb qat’iy aytmaydi.',
    parameters: { type: 'OBJECT', properties: {
      action: { type: 'STRING', description: 'hide | unhide | readonly | writable | alias | by_tag | renumber | sort_by_type | empty_folders' },
      path: { type: 'STRING' }, out: { type: 'STRING' }, tag: { type: 'STRING' },
      prefix: { type: 'STRING' }, start: { type: 'NUMBER' }, ext: { type: 'STRING' },
      delete: { type: 'BOOLEAN' },
    }, required: ['action'] } },
  { name: 'crash_reports', mac: true, danger: false,
    description: 'Dastur nega yiqilgani: `list` (oxirgi yiqilish hisobotlari — nomi, vaqti, sababi), '
      + '`app` bilan faqat shu dastur, `syslog` (tizim jurnalining oxirgi `minutes` daqiqasi, '
      + '`app` bilan filtr). Hisobot yo‘q bo‘lsa ok:false — SABABNI TO‘QIMAYDI. '
      + 'Hisobotda sabab yozilmagan bo‘lsa “reason” bo‘sh qoladi va shuni aytadi.',
    parameters: { type: 'OBJECT', properties: {
      action: { type: 'STRING', description: 'list | syslog' }, app: { type: 'STRING' }, minutes: { type: 'NUMBER' },
    } } },
  { name: 'icloud_status', mac: true, danger: false,
    description: 'iCloud’da qancha joy bo‘shligi (`brctl quota`) va shu Mac’dagi iCloud Drive nusxasining '
      + 'hajmi. Raqam o‘qilmasa ok:false — GB TO‘QIMAYDI. Bu Mac diskidagi joy emas, Apple serveridagi joy.',
    parameters: { type: 'OBJECT', properties: {} } },
  { name: 'mic_level', mac: true, danger: false,
    description: 'Mikrofon kirish darajasi: `value` bersa o‘rnatadi (0–100) va qayta o‘qib tekshiradi, '
      + 'bermasa hozirgisini aytadi. Juda past/baland bo‘lsa ogohlantiradi. Bu mikrofonni o‘chirish emas '
      + '(buning uchun `mic_mute`). Shovqin tozalash imkoni YO‘Q — buni ochiq aytadi.',
    parameters: { type: 'OBJECT', properties: { value: { type: 'NUMBER' } } } },
  { name: 'office_doc', mac: true, danger: true,
    description: 'Hujjat/jadval/taqdimot yasash: `kind` — doc | sheet | slides, `content` — matn (jadval '
      + 'uchun CSV satrlari), `name`, `folder`. AVVAL o‘rnatilgan dasturni TEKSHIRADI: Word/Pages bo‘lsa '
      + 'o‘shanda ochadi, bo‘lmasa RTF/CSV qilib yasaydi (Word/Excel bilan ham ochiladi) va buni ochiq '
      + 'aytadi. `slides` uchun Keynote/PowerPoint o‘rnatilmagan bo‘lsa fayl YASAMAYDI — ok:false qaytarib '
      + 'Google Slides’ni ochadi. YO‘Q DASTURNI “ochdim” DEMAYDI.',
    parameters: { type: 'OBJECT', properties: {
      kind: { type: 'STRING', description: 'doc | sheet | slides' }, content: { type: 'STRING' },
      name: { type: 'STRING' }, folder: { type: 'STRING' }, open: { type: 'BOOLEAN' }, web: { type: 'BOOLEAN' },
    } } },
  { name: 'pick_color', mac: true, danger: false,
    description: 'Ekrandagi rangni olish: `x`,`y` berilmasa sichqoncha turgan nuqtadan oladi. '
      + 'HEX, RGB va taxminiy o‘zbekcha nom qaytaradi. Ekran rasmi olinmasa (ruxsat yo‘q) ok:false — '
      + 'RANGNI TO‘QIMAYDI.',
    parameters: { type: 'OBJECT', properties: { x: { type: 'NUMBER' }, y: { type: 'NUMBER' } } } },
  { name: 'photo_place', mac: true, danger: false,
    description: 'Rasm qaysi joyda olingani: fayl ichidagi GPS yozuvini (mdls) o‘qiydi, koordinata, '
      + 'olingan vaqti va qurilma modelini aytadi; `open_map:true` bilan xaritada ochadi. GPS bo‘lmasa '
      + 'ok:false — JOYNI TAXMIN QILMAYDI. Joyning NOMINI aytmaydi (internet geokodlash yo‘q).',
    parameters: { type: 'OBJECT', properties: { path: { type: 'STRING' }, open_map: { type: 'BOOLEAN' } }, required: ['path'] } },
  { name: 'contacts_extra', mac: true, danger: false,
    description: '`birthdays` — kontaktlardagi tug‘ilgan kunlar, eng yaqinidan boshlab (bugun bo‘lsa '
      + 'aytadi); `whose_number` + `number` — bu raqam kimning. Contacts ruxsati bo‘lmasa ok:false — '
      + 'ISMNI TO‘QIMAYDI.',
    parameters: { type: 'OBJECT', properties: {
      action: { type: 'STRING', description: 'birthdays | whose_number' }, number: { type: 'STRING' },
    } } },
  { name: 'app_status', mac: false, danger: false,
    description: 'Ilovaning O‘Z holati: versiya, yangi versiya bormi, vosita/niyat soni, xotirada nima '
      + 'borligi, navbat, ruxsatlar, kunlik sarf. `what` — all | version | update | usage | learned | '
      + 'hearing | tools. “O‘zingni tekshir”, “yangi versiya bormi”, “qancha so‘rov sarfladim”, '
      + '“nimani o‘rgandingiz” shu vosita bilan; “meni qanday eshityapsan” — what:hearing; '
      + '“qaysi ishlar yiqilyapti / nimada xato ko‘p” — what:tools (oxirgi 7 kunlik HAQIQIY hisob, '
      + '1.38.0). Ma’lumot kelmasa ok:false — RAQAM TO‘QIMAYDI.',
    parameters: { type: 'OBJECT', properties: { what: { type: 'STRING', description: 'all | version | update | usage | learned | hearing | tools' } } } },

  // ===== 1.25.0 — 1177 iltimos skaneridan =====
  { name: 'my_voice_say', mac: true, danger: false,
    description: 'EGASINING O‘Z (KLONLANGAN) OVOZIDA GAPIRADI — ElevenLabs. “Mening ovozim bilan ayt”, '
      + '“haqiqiy ovozda gapir”, “o‘z ovozimda aytib ber” shu vosita. Matn klonlangan ovozda '
      + 'sintez qilinib karnaydan chalinadi va `sound_check` bilan ROSTDAN chiqqani o‘lchanadi '
      + '(`heard`). Kalit/ovoz sozlanmagan bo‘lsa yoki OYLIK LIMIT tugagan bo‘lsa ok:false '
      + 'qaytadi — “mening ovozimda aytdim” DEMA, o‘shanda `say_text` (Mac ovozi) taklif qil.',
    parameters: { type: 'OBJECT', properties: {
      text: { type: 'STRING', description: 'aytiladigan matn (2400 belgigacha)' },
      verify: { type: 'BOOLEAN', description: 'false — mikrofon bilan tekshirmasdan faqat chal' },
    }, required: ['text'] } },
  { name: 'my_voice_file', mac: false, danger: true,
    description: 'Matnni EGASINING klonlangan ovozida mp3 FAYL qilib yozadi (voiceover, Reels '
      + 'uchun ovoz, xabar yozib qo‘yish). `out` — mp3 yo‘li (sandbox ichida). Fayl diskdan '
      + 'QAYTA O‘QILADI: yo‘q bo‘lsa ok:false. Limit tugasa sababini aytadi, fayl yasalmaydi.',
    parameters: { type: 'OBJECT', properties: {
      text: { type: 'STRING', description: 'o‘qiladigan matn' },
      out: { type: 'STRING', description: 'natija mp3 fayli' },
    }, required: ['text', 'out'] } },
  { name: 'my_voice_status', mac: false, danger: false,
    description: 'Klonlangan ovoz tayyormi va OYLIK LIMITdan qancha qolgan (ElevenLabs). '
      + '“ovozim ishlayaptimi”, “limit qancha qoldi” shu vosita. Ma’lumot kelmasa RAQAM TO‘QIMAYDI.',
    parameters: { type: 'OBJECT', properties: {} } },
  { name: 'sound_check', mac: true, danger: false,
    description: 'OVOZ ROSTDAN KARNAYDAN CHIQDIMI? Ovoz chiqaradi va AYNI PAYTDA mikrofondan '
      + 'yozib darajani o‘lchaydi (jimlik vs ovoz, dB farqi). `say` — aytiladigan matn (bo‘sh '
      + 'bo‘lsa tizim ovozi chalinadi). “Ovoz chiqyaptimi tekshir”, “karnay sifatini tekshir”, '
      + '“mikrofonni sinab ko‘r”, “bu ovoz qanchalik baland” shu vosita bilan. '
      + 'Mikrofon ruxsati bo‘lmasa `heard: null` + ok:false — “ovoz chiqdi” DEMAYDI. '
      + 'Mute yoki past daraja bo‘lsa sababini AYNAN aytadi.',
    parameters: { type: 'OBJECT', properties: {
      say: { type: 'STRING', description: 'karnaydan aytilsin (bo‘sh — tizim ovozi)' },
      seconds: { type: 'NUMBER', description: '2–12, standart matn uzunligidan' },
      voice: { type: 'STRING', description: 'macOS ovoz nomi; bo‘sh — o‘zbekchaga eng mos ovoz o‘zi tanlanadi' },
      file: { type: 'STRING', description: 'shu audio faylni chal (mp3/aiff/wav) — matn o‘rniga' },
    } } },
  { name: 'sound_settings', mac: true, danger: false,
    description: 'Ovoz darajalari: `what` — output | input | alert, `value` 0–100. Qo‘yilgandan '
      + 'keyin QAYTA O‘QIB tekshiradi (verified). `value` bersiz — hozirgi darajalar + muted. '
      + 'Chiqish darajasi qo‘yilsa ovoz avtomatik YOQILADI (mute ostida daraja ma’nosiz). '
      + '`what: "balance"` — chap/o‘ng balans SIP qulfida, faqat bo‘lim ochiladi; '
      + '`what: "alert_sound"` — ogohlantirish OVOZINI kod bilan almashtirib bo‘lmaydi (o‘lchandi).',
    parameters: { type: 'OBJECT', properties: {
      what: { type: 'STRING', description: 'output | input | alert | balance | alert_sound' },
      value: { type: 'NUMBER', description: '0–100' },
    } } },
  { name: 'play_sound', mac: true, danger: false,
    description: 'Tizim ovozini CHALDIRADI (Ping, Glass, Basso…). `name` bersiz — mavjud ovozlar '
      + 'ro‘yxati. Ovoz o‘chirilgan (muted) bo‘lsa chaldirmaydi va “chaldim” DEMAYDI. '
      + 'Rostdan eshitilganini tekshirish uchun keyin `sound_check` ishlatiladi.',
    parameters: { type: 'OBJECT', properties: { name: { type: 'STRING' } } } },
  { name: 'file_tools', mac: false, danger: true,
    description: '`folder_size` — papka hajmi va fayl soni; `owner` — fayl egasi, guruh, ruxsatlar; '
      + '`dir_diff` + `path2` — ikki papkani solishtirish; `split` + `size_mb` — faylni bo‘laklarga; '
      + '`join` — bo‘laklarni birlashtirish; `rename_pattern` + `from`/`to` — papkadagi nomlardagi '
      + 'belgini almashtirish (“bo‘shliqlarni chiziqchaga”). Har yozish amalidan keyin natija '
      + 'DISKDAN QAYTA O‘QILADI: bo‘laklar yig‘indisi asl hajmga teng bo‘lmasa ok:false, '
      + 'bir qismi ko‘chmasa “hammasini qildim” DEMAYDI.',
    parameters: { type: 'OBJECT', properties: {
      action: { type: 'STRING', description: 'folder_size | owner | dir_diff | split | join | rename_pattern' },
      path: { type: 'STRING' }, path2: { type: 'STRING' }, out: { type: 'STRING' },
      size_mb: { type: 'NUMBER' }, from: { type: 'STRING' }, to: { type: 'STRING' }, name: { type: 'STRING' },
    }, required: ['action', 'path'] } },
  { name: 'file_holder', mac: false, danger: false,
    description: 'Faylni QAYSI DASTUR ushlab turgani (`lsof`) — “bu faylni o‘chirolmayapman”, '
      + '“faylni kim ushlab turibdi”. Bo‘sh natija = hech kim ushlamagan (xato emas).',
    parameters: { type: 'OBJECT', properties: { path: { type: 'STRING' } }, required: ['path'] } },
  { name: 'trash_restore', mac: true, danger: true,
    description: 'Savatdagi faylni asl joyiga qaytaradi. Nomi aytilmasa yoki bir nechta mos kelsa '
      + 'TAXMIN bilan qaytarmaydi — qaysi birini so‘raydi. Qaytargandan keyin savat QAYTA O‘QILADI; '
      + 'Finder javob bermasa (Automation ruxsati) “qaytardim” DEMAYDI.',
    parameters: { type: 'OBJECT', properties: { name: { type: 'STRING' } } } },
  { name: 'text_stat', mac: false, danger: false,
    description: 'Matn o‘lchovi: so‘z/belgi/gap/abzats soni, takroriy so‘zlar, ovozda o‘qish '
      + 'daqiqasi. `action: "to_cyrillic"` — lotindan kirillga, `"to_latin"` — kirilldan lotinga. '
      + '`text` yoki `path` (4 MB gacha; ikkilik fayl rad etiladi — mazmuni TO‘QILMAYDI). '
      + 'Matnni “tabiiylashtirish”, “rasmiy uslubga o‘tkazish” — bu vosita emas, O‘ZING yozasan.',
    parameters: { type: 'OBJECT', properties: {
      text: { type: 'STRING' }, path: { type: 'STRING' },
      action: { type: 'STRING', description: 'stat | to_cyrillic | to_latin' },
    } } },
  { name: 'notify_manage', mac: true, danger: false,
    description: 'Bildirishnomalar. HALOL CHEGARA: o‘qilmaganlarni SANAB BO‘LMAYDI va kod bilan '
      + 'tozalab ham bo‘lmaydi — macOS bazasi Full Disk Access talab qiladi (o‘lchandi: '
      + '“authorization denied”). Shuning uchun RAQAM TO‘QILMAYDI, bo‘lim ochiladi va sabab '
      + 'aytiladi. Jim rejim uchun `system_toggle({what:"dnd"})`, pochta uchun `mail_search`.',
    parameters: { type: 'OBJECT', properties: {
      action: { type: 'STRING', description: 'status | count | mark_read | off | app' },
    } } },
  { name: 'world_time', mac: false, danger: false,
    description: 'Boshqa shaharda hozir soat nechi — “u yerda hozir soat nechi”, “Nyu-Yorkda '
      + 'nechi”. Toshkent bilan farqni ham aytadi. Shahar tanilmasa vaqtni TO‘QIMAYDI, ok:false.',
    parameters: { type: 'OBJECT', properties: { place: { type: 'STRING' } } } },
  { name: 'tidy_scan', mac: true, danger: false,
    description: 'Tartib HISOBOTI: eski yuklanmalar (kun soni `days`), takroriy dasturlar, '
      + 'o‘rnatilgan tillar, xotirani ko‘p yeyayotgan dasturlar, katta jurnal fayllari. '
      + 'HECH NARSA O‘CHIRMAYDI — faqat ko‘rsatadi; o‘chirishni egasi aytadi. '
      + '“Mac xotirasini tozala” kerak emasligini ham ochiq aytadi.',
    parameters: { type: 'OBJECT', properties: { days: { type: 'NUMBER' } } } },

  { name: 'net_usage', mac: true, danger: false,
    description: 'Internetni qaysi dastur yeyapti (`nettop` jamlanmasi). “Internetni kim yeyapti”. '
      + 'Bu “hozirgi tezlik” emas, jamlanma — buni ochiq aytadi.',
    parameters: { type: 'OBJECT', properties: { seconds: { type: 'NUMBER' }, limit: { type: 'NUMBER' } } } },
  { name: 'site_reachable', mac: false, danger: false,
    description: 'Sayt ochiladimi — HTTP holat kodi va javob vaqti. “Shu saytga ulanish bormi”, '
      + '“sayt ishlayaptimi”. Ulanmasa sababini (sayt yoki internet) ajratmaydi va buni aytadi.',
    parameters: { type: 'OBJECT', properties: { url: { type: 'STRING' } }, required: ['url'] } },
  { name: 'port_who', mac: false, danger: false,
    description: 'Portni band qilgan jarayon (`lsof`). “Uch minginchi portni band qilgan narsani top”. '
      + 'O‘zi to‘xtatmaydi — PID beradi va avval egasiga aytishni talab qiladi.',
    parameters: { type: 'OBJECT', properties: { port: { type: 'NUMBER' } }, required: ['port'] } },
  { name: 'grep_files', mac: false, danger: false,
    description: 'Fayllar ICHIDAN matn qidirish (fayl nomi emas — mazmuni). '
      + '“Loyihada shu so‘z qaysi fayllarda bor”. node_modules/.git tashlab ketiladi.',
    parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' }, dir: { type: 'STRING' },
      ext: { type: 'STRING' }, limit: { type: 'NUMBER' } }, required: ['query'] } },
  { name: 'git_action', mac: false, danger: false,
    description: 'Git — faqat O‘QISH: status, log, diff, branch, remote, current. '
      + '“Oxirgi commitni ko‘rsat”, “nima o‘zgargan”. Commit/push/PR bu vosita bilan QILINMAYDI '
      + '(ular `claude_code_task` orqali yoki egasi o‘zi) — buni ochiq aytadi.',
    parameters: { type: 'OBJECT', properties: { action: { type: 'STRING' }, dir: { type: 'STRING' }, limit: { type: 'NUMBER' } } } },
  { name: 'security_status', mac: true, danger: false,
    description: 'Xavfsizlik holati: FileVault, firewall, Gatekeeper, SIP va oxirgi kirishlar. '
      + '“FileVault yoqilganmi”, “kim macimga kirgan”. O‘qilmagan ko‘rsatkichni TO‘QIMAYDI.',
    parameters: { type: 'OBJECT', properties: {} } },
  { name: 'saved_passwords', mac: true, danger: false,
    description: 'Saqlangan parollar so‘ralganda: ularni kod bilan o‘qib bo‘lmaydi (Keychain/Chrome '
      + 'har so‘rovda tizim parolini so‘raydi). Shu vosita qayerdan ko‘rishni aytadi — parolni TO‘QIMAYDI.',
    parameters: { type: 'OBJECT', properties: { where: { type: 'STRING' } } } },
  { name: 'read_selection', mac: true, danger: false,
    description: 'Oldindagi dasturda TANLANGAN matnni o‘qish (Accessibility). “Shu matnni tarjima qil”, '
      + '“buni qisqartir”, “xatolarini to‘g‘rila” degan iltimoslarda matn manbasi SHU. '
      + 'Dastur matn bermasa `clipboard_get` ga o‘tadi va matnni O‘ZIDAN to‘qimaydi.',
    parameters: { type: 'OBJECT', properties: { app: { type: 'STRING' } } } },
  { name: 'replace_selection', mac: true, danger: true,
    description: 'Tanlangan matnning USTIGA tahrirlangan matnni yozish. '
      + 'Avval tanlanganini o‘qiydi, keyin yozadi va QAYTA O‘QIB tekshiradi; dastur ruxsat bermasa '
      + 'ko‘r-ko‘rona yozmaydi — buferxona orqali yo‘lni taklif qiladi.',
    parameters: { type: 'OBJECT', properties: { text: { type: 'STRING' }, app: { type: 'STRING' } }, required: ['text'] } },
  { name: 'memory_find', mac: false, danger: false,
    description: 'XOTIRADAN qidirish: faktlar, odamlar, bajarilmagan ishlar, kun yozuvlari, retseptlar, '
      + 'oxirgi buyruqlar. “Men haqimda nima bilasan”, “do‘stimning tug‘ilgan kuni qachon”, '
      + '“bajarilmagan ishlarim”. Topilmasa — bilmasligini aytadi, TO‘QIMAYDI.',
    parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' }, kind: { type: 'STRING' }, limit: { type: 'NUMBER' } } } },
  { name: 'memory_forget', mac: false, danger: true,
    description: 'Xotiradan BITTA yozuvni o‘chirish (“shu faktni o‘chir”, “buni esingdan chiqar”). '
      + 'Avval `memory_find` bilan topilsin; topilmasa “o‘chirdim” DEMAYDI.',
    parameters: { type: 'OBJECT', properties: { id: { type: 'STRING' }, text: { type: 'STRING' } } } },

  // ----- 1.21.0 —  skanerdan chiqqan 97 teshikning vosita talab qilganlari -----
  { name: 'file_info', mac: false, danger: false,
    description: 'Fayl yoki papka haqida ma’lumot: hajmi, turi, yaratilgan va o‘zgargan vaqti. '
      + 'Papka uchun ichidagi fayl/papka soni ham. “Bu faylning hajmi qancha”, “qachon yaratilgan”.',
    parameters: { type: 'OBJECT', properties: { path: { type: 'STRING' } }, required: ['path'] } },
  { name: 'compare_files', mac: false, danger: false,
    description: 'Ikki faylni solishtirish: hajmi, SHA-256 bo‘yicha AYNAN bir xilmi, matn fayl bo‘lsa farqi. '
      + '“Bu ikki fayl bir xilmi”, “qaysi biri yangi nusxa”.',
    parameters: { type: 'OBJECT', properties: { a: { type: 'STRING' }, b: { type: 'STRING' } }, required: ['a', 'b'] } },
  { name: 'show_hidden_files', mac: true, danger: false,
    description: 'Finder’da yashirin fayllarni ko‘rsatish yoki yashirish (Finder qayta ochiladi).',
    parameters: { type: 'OBJECT', properties: { show: { type: 'BOOLEAN' } } } },
  { name: 'set_file_tag', mac: true, danger: false,
    description: 'Faylga Finder rangli tegi: qizil, sariq, yashil, ko‘k, binafsha, to‘q sariq, kulrang, pushti.',
    parameters: { type: 'OBJECT', properties: { path: { type: 'STRING' }, tag: { type: 'STRING' } }, required: ['path', 'tag'] } },
  { name: 'download_file', mac: false, danger: true,
    description: 'To‘g‘ridan-to‘g‘ri havoladan faylni yuklab olish (curl). YouTube videosi kabi oqim '
      + 'havolalari BUNDAY yuklanmaydi — ularga alohida dastur kerak, buni ochiq ayt.',
    parameters: { type: 'OBJECT', properties: { url: { type: 'STRING' }, to: { type: 'STRING' } }, required: ['url', 'to'] } },
  { name: 'convert_doc', mac: true, danger: false,
    description: 'Hujjat formatini o‘zgartirish (textutil): txt, rtf, doc, docx, html. PDF’dan FAQAT matn '
      + '(txt) olinadi — “pdfni wordga aylantir” deganda avval txt qilib, keyin docx qilish kerak.',
    parameters: { type: 'OBJECT', properties: { path: { type: 'STRING' }, to: { type: 'STRING' }, out: { type: 'STRING' } }, required: ['path', 'to'] } },
  { name: 'ocr_image', mac: true, danger: false,
    description: 'Rasm yoki skanerlangan PDF faylidagi MATNNI o‘qish (macOS Vision). '
      + '“Shu rasmdagi yozuvni matn qilib ber”, “skrinshotdagi raqamlarni o‘qi”.',
    parameters: { type: 'OBJECT', properties: { path: { type: 'STRING' } }, required: ['path'] } },
  { name: 'say_text', mac: true, danger: false,
    description: 'Matnni ovozga aylantirish (macOS `say`). `out` berilsa audio FAYL yoziladi '
      + '(“shu matnni ovozga aylantirib saqla”), berilmasa darhol o‘qib beradi.',
    parameters: { type: 'OBJECT', properties: { text: { type: 'STRING' }, out: { type: 'STRING' },
      voice: { type: 'STRING' }, rate: { type: 'INTEGER' } }, required: ['text'] } },
  { name: 'audio_device', mac: true, danger: false,
    description: 'Ovoz chiqishi yoki mikrofonni almashtirish (“ovozni quloqchinga o‘tkaz”). '
      + 'which: output | input. Nom berilmasa — ro‘yxat va hozirgisi. `SwitchAudioSource` bo‘lmasa '
      + 'ochiq aytadi va Ovoz panelini ochishni taklif qiladi.',
    parameters: { type: 'OBJECT', properties: { which: { type: 'STRING' }, name: { type: 'STRING' }, list: { type: 'BOOLEAN' } } } },
  { name: 'mic_mute', mac: true, danger: false,
    description: 'Mikrofonni o‘chirish (kirish darajasi 0) yoki qaytarish. “Mikrofonni o‘chir”.',
    parameters: { type: 'OBJECT', properties: { on: { type: 'BOOLEAN' }, level: { type: 'INTEGER' } } } },
  { name: 'top_processes', mac: true, danger: false,
    description: 'Eng ko‘p protsessor yoki xotira yeyayotgan dasturlar. “Mac sekinlashdi, nima yeyapti”, '
      + '“batareya tez tugayapti”. by: cpu | mem.',
    parameters: { type: 'OBJECT', properties: { by: { type: 'STRING' }, limit: { type: 'INTEGER' } } } },
  { name: 'force_quit_app', mac: true, danger: true,
    description: 'Javob bermayotgan dasturni MAJBURAN yopish (saqlanmagan ish yo‘qoladi — shuning uchun '
      + 'avval quit_app bilan odob bilan yopishga urin).',
    parameters: { type: 'OBJECT', properties: { app: { type: 'STRING' } }, required: ['app'] } },
  { name: 'open_settings_pane', mac: true, danger: false,
    description: 'System Settings’ning AYNAN kerakli bo‘limini ochish: sound, displays, keyboard, network, '
      + 'wifi, bluetooth, battery, notifications, update, storage, datetime, users, screentime, accessibility, '
      + 'privacy, login, timemachine, vpn, focus, language, appearance, dock, printers. Egasi o‘zgartirishni '
      + 'o‘zi ko‘radigan ishlar (ekranni aylantirish, parol, Touch ID) uchun to‘g‘ri yo‘l.',
    parameters: { type: 'OBJECT', properties: { pane: { type: 'STRING' } }, required: ['pane'] } },
  { name: 'software_update', mac: true, danger: false,
    description: 'macOS yangilanishi bormi (softwareupdate -l). O‘rnatish ATAYLAB bajarilmaydi — '
      + 'u Mac’ni qayta ishga tushiradi; ro‘yxatni aytib, update panelini ochish taklif qilinadi.',
    parameters: { type: 'OBJECT', properties: {} } },
  { name: 'login_items', mac: true, danger: false,
    description: 'Mac yonganda o‘zi ochiladigan dasturlar ro‘yxati. “Startupda nima bor”, “nega sekin yonadi”.',
    parameters: { type: 'OBJECT', properties: {} } },
  { name: 'time_machine', mac: true, danger: false,
    description: 'Time Machine zaxirasi: status (holat va oxirgi zaxira), start, stop.',
    parameters: { type: 'OBJECT', properties: { action: { type: 'STRING' } } } },
  { name: 'network_speed', mac: true, danger: false,
    description: 'Internet tezligini o‘lchash (macOS’ning o‘z networkQuality’si, ~30 soniya). '
      + '“Internet tezligini o‘lchab ber”.',
    parameters: { type: 'OBJECT', properties: {} } },
  { name: 'vpn_toggle', mac: true, danger: false,
    description: 'Tizimda sozlangan VPN’ni ulash yoki uzish. Nom berilmasa — mavjud VPN’lar ro‘yxati. '
      + 'Mac’da VPN sozlanmagan bo‘lsa ochiq aytadi (dastur ichidagi VPN’lar bunga kirmaydi).',
    parameters: { type: 'OBJECT', properties: { name: { type: 'STRING' }, on: { type: 'BOOLEAN' } } } },
  { name: 'disk_usage', mac: true, danger: false,
    description: 'Qaysi papka joy yeyayotganini topish (du). “Disk to‘lib ketdi, nima joy olyapti”.',
    parameters: { type: 'OBJECT', properties: { path: { type: 'STRING' }, limit: { type: 'INTEGER' } } } },
  { name: 'clean_caches', mac: true, danger: true,
    description: 'Bitta dasturning keshini SAVATGA tashlash (~/Library/Caches ichida, butunlay o‘chirmaydi). '
      + 'Dastur nomi berilmasa — eng katta kesh papkalari ro‘yxati. Hammasini birdan tozalamaydi.',
    parameters: { type: 'OBJECT', properties: { app: { type: 'STRING' } } } },
  { name: 'timer_set', mac: true, danger: false,
    description: 'Taymer: belgilangan vaqtdan keyin bildirishnoma va ovoz. “20 daqiqadan keyin eslat”, '
      + '“5 daqiqalik taymer qo‘y”. Aniq SANA uchun reminder_add ishlat.',
    parameters: { type: 'OBJECT', properties: { minutes: { type: 'NUMBER' }, seconds: { type: 'NUMBER' }, label: { type: 'STRING' } } } },
  { name: 'keyboard_layout', mac: true, danger: false,
    description: 'Klaviatura tilini almashtirish. Nom berilsa (“Russian”, “Uzbek”) menyudan tanlanadi, '
      + 'berilmasa keyingi tilga o‘tadi (⌃Space).',
    parameters: { type: 'OBJECT', properties: { name: { type: 'STRING' } } } },
  { name: 'screen_record', mac: true, danger: false,
    description: 'Ekranni VIDEOGA yozish: action start (boshlash) / stop (to‘xtatib faylni qaytarish). '
      + 'Skrinshot emas — “ekranni yozib ol”, “videoga olib ber”.',
    parameters: { type: 'OBJECT', properties: { action: { type: 'STRING' }, out: { type: 'STRING' } } } },
  { name: 'desktop_control', mac: true, danger: false,
    description: 'Ish stoli: mission (Mission Control), desktop (ish stolini ko‘rsatish), next/prev '
      + '(ish stollari orasida), launchpad, dock_hide, dock_show.',
    parameters: { type: 'OBJECT', properties: { action: { type: 'STRING' } }, required: ['action'] } },
  { name: 'browser_action', mac: true, danger: false,
    description: 'Brauzerdagi bitta amal: back, forward, reload, top, bottom, url, title (sahifa ichida — '
      + 'fokus kerak emas); bookmark, bookmarks, history, downloads, incognito, new_window, find, zoom_in, '
      + 'zoom_out, zoom_reset, print, clear_data, save_page (menyu qisqartmasi — oyna oldinga chiqadi). '
      + '“Zakladkaga qo‘sh”, “inkognito och”, “sahifada qidir”, “tarixni tozala”, “sahifani kattalashtir”.',
    parameters: { type: 'OBJECT', properties: { action: { type: 'STRING' }, value: { type: 'STRING' } }, required: ['action'] } },
  { name: 'mail_action', mac: true, danger: true,
    description: 'Xat bilan amal (Mail): read, unread, archive, junk (spam), delete, reply, reply_all, flag, unflag. Xat MAVZUSI '
      + 'bo‘yicha topiladi — avval mail_search bilan ko‘r, mavzuni O‘ZINGDAN TO‘QIMA. reply’da send: true '
      + 'bo‘lmasa javob QORALAMA bo‘lib qoladi.',
    parameters: { type: 'OBJECT', properties: { action: { type: 'STRING' }, subject: { type: 'STRING' },
      text: { type: 'STRING' }, send: { type: 'BOOLEAN' } }, required: ['action', 'subject'] } },
  { name: 'make_call', mac: true, danger: true,
    description: 'FaceTime bilan qo‘ng‘iroq (audio yoki video). Raqam kontaktlardan topiladi, '
      + 'O‘ZIDAN TO‘QILMAYDI; chaqirish tugmasini egasi bosadi.',
    parameters: { type: 'OBJECT', properties: { who: { type: 'STRING' }, video: { type: 'BOOLEAN' } }, required: ['who'] } },
  { name: 'open_web_service', mac: true, danger: false,
    description: 'Veb-xizmatni NOMI bo‘yicha ochish: instagram, notion, canva, figma, gdocs, gsheets, gdrive, '
      + 'gmaps, gtranslate, trello, jira, uzum, click, payme, myid, kunuz, daryo, github va boshqalar (66 ta). '
      + 'Bu xizmatlarning Mac’da DASTURI yo‘q — ularni dasturlar ro‘yxatidan QIDIRMA va “o‘rnatilmagan” DEMA.',
    parameters: { type: 'OBJECT', properties: { name: { type: 'STRING' }, new_tab: { type: 'BOOLEAN' } }, required: ['name'] } },
  { name: 'calendar_move', mac: true, danger: true,
    description: 'Kalendar tadbirini KO‘CHIRISH yoki o‘chirish. “Yig‘ilishni yarim soatga sur” — '
      + 'minutes: 30 (manfiy ham bo‘ladi), yoki aniq vaqt at: "2026-12-11 09:00"; remove: true — o‘chirish. '
      + 'YANGI tadbir YASAMA (calendar_add bu ish uchun EMAS — ikkita yig‘ilish bo‘lib qoladi).',
    parameters: { type: 'OBJECT', properties: { title: { type: 'STRING' }, minutes: { type: 'INTEGER' },
      at: { type: 'STRING', description: 'YYYY-MM-DD HH:MM' }, remove: { type: 'BOOLEAN' } }, required: ['title'] } },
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
    case 'telegram_call': return `Telegramda ${a.to ? '“' + a.to + '”ga ' : ''}${a.video ? 'VIDEO ' : ''}qo‘ng‘iroq qilaymi?`;
    case 'telegram_write': return `Telegramda ${a.to ? '“' + a.to + '”ga ' : ''}yozaymi${a.send ? ' va YUBORAYMI' : ''}: “${String(a.text || '').slice(0, 60)}”?`;
    case 'type_text': return `Klaviaturadan yozaymi: “${String(a.text || '').slice(0, 60)}”?`;
    case 'run_applescript': return `AppleScript ishga tushiraymi?\n${String(a.script || '').slice(0, 200)}`;
    case 'run_shell': return `Terminal buyrug‘ini bajaraymi?\n${String(a.command || '').slice(0, 200)}`;
    case 'message_send': return `${a.to || ''}ga xabar yuboraymi?\n“${String(a.text || '').slice(0, 120)}”`;
    case 'mail_send': return `${a.to || ''}ga xat yuboraymi?\nMavzu: ${String(a.subject || '(yo‘q)').slice(0, 80)}`;
    case 'power_action': return `Mac’ni ${({ restart: 'qayta ishga tushiraymi', shutdown: 'o‘chiraymi', logout: 'hisobdan chiqaraymi', sleep: 'uxlataymi', screen_off: 'ekranini o‘chiraymi' })[String(a.action || '')] || `“${a.action}” qilaymi`}?`;
    case 'empty_trash': return 'Chiqindi qutisini bo‘shataymi? Qaytarib olinmaydi.';
    case 'claude_code_task': return `Claude Code’ga ish topshiraymi?\n${String(a.folder || '')}\n${String(a.prompt || '').slice(0, 160)}`;
    default: return `“${name}” vositasini ishlataymi?`;
  }
}

module.exports = { parseWhen, binaryKind, decodeText, abText, TOOLS, BY_NAME, execute, isDanger, describe, defaultWriteRoots, assertWritable, assertReadable, expand, impl };
