/* AI Suhbat — 1.24.0: KIRISH-QULAYLIK, FAYL BOSHQARUVI, HISOBOTLAR va O'ZINI TEKSHIRISH.
 *
 * NEGA: 977 ta kundalik iltimos skaneri (`test/eval/scan.js`) 100 ta teshik ko'rsatdi —
 * "diktovkani yoq", "papkani yashir", "yorliq yasa", "dastur nega yiqildi",
 * "icloudda joy bo'shat", "mikrofon darajasini ko'rsat", "wordda hujjat och",
 * "ekrandagi rangni ol", "yangi versiya bormi" kabi iltimoslar uchun vosita yo'q edi.
 *
 * MUHIM — HAR BIR YO'L EGASINING HAQIQIY MAC'IDA (macOS 27.2.1, M3 Max) O'LCHANDI.
 * 1.23.0 saboqi bo'yicha kod yozishdan OLDIN o'lchandi. Natijalar:
 *   - `defaults write com.apple.universalaccess …` → "Could not write domain … exiting".
 *     SIP himoyasi. DEMAK: VoiceOver, yopishqoq tugma, harakatni kamaytir, zoom,
 *     ekran klaviaturasi, ovoz bilan boshqarish — KOD BILAN YOQIB BO'LMAYDI.
 *     Faqat tegishli bo'limni ochish mumkin. "Yoqdim" deyish — yolg'on bo'lardi.
 *   - `defaults read` esa ishlaydi: stickyKey=0, slowKey=0, voiceOverOnOffKey=0,
 *     com.apple.HIToolbox AppleDictationAutoEnable=1, -g com.apple.mouse.scaling=3.
 *   - `chflags hidden/nohidden` + `ls -lO` → yashirish TEKSHIRIB BO'LADI.
 *   - `chmod 444 / 644` + stat → faqat-o'qish TEKSHIRIB BO'LADI.
 *   - `ln -s` → yorliq (symlink) yasaldi. Finder alias uchun Automation kerak — qilinmaydi.
 *   - `mdfind "kMDItemUserTags == 'Red'"` ishlaydi, LEKIN yangi teg qo'yilgan fayl
 *     darhol indeksga tushmaydi (`kMDItemUserTags = (null)`) — halol ogohlantirish beriladi.
 *   - `~/Library/Logs/DiagnosticReports`: 30 ta `.diag` fayl, `.ips` YO'Q. `.diag` — JSON,
 *     birinchi satri {"timestamp":…,"bug_type":"226","os_version":"macOS 27.2.1 (26B131)"}.
 *   - `log` zsh'ning ICHKI buyrug'i — `log show` "too many arguments" beradi.
 *     `/usr/bin/log` to'liq yo'li bilan ishlaydi (predikat bilan ham).
 *   - `brctl quota` → "500795553 bytes of quota remaining in personal account".
 *   - `osascript -e "input volume of (get volume settings)"` → 66; o'rnatish ham ishladi.
 *   - `screencapture -x -R x,y,1,1` + JXA `NSBitmapImageRep.colorAtXY` → RGB oldi (182,202,207).
 *     DIQQAT: Retina'da 1x1 so'rov 2x2 png beradi — (0,0) nuqtasi o'qiladi.
 *   - Mac'da **Word/Excel/PowerPoint ham, Pages/Numbers/Keynote ham YO'Q** — faqat TextEdit.
 *     `textutil -convert rtf` ishlaydi. Shuning uchun "wordda hujjat och" iltimosi
 *     o'rnatilgan dasturni TEKSHIRADI va yo'q bo'lsa halol aytadi.
 *   - `mdls -name kMDItemLatitude` ishlaydi; GPS bo'lmasa `(null)` qaytadi — to'qilmaydi.
 */
'use strict';

const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

function run(cmd, args, { timeout = 60000, ignoreFail = false, both = false } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err && !ignoreFail) { err.message = `${err.message}\n${stderr || ''}`.slice(0, 600); return reject(err); }
      resolve(both ? `${String(stdout || '')}\n${String(stderr || '')}` : String(stdout || ''));
    });
  });
}

/** AppleScript/JXA — matn ARGV bilan beriladi, skript ichiga yozilmaydi (1.15.0 saboqi). */
function osaArgs(body, args = [], timeout = 15000) {
  const file = path.join(os.tmpdir(), `ais2-${Date.now()}-${Math.random().toString(36).slice(2)}.scpt`);
  fs.writeFileSync(file, `on run argv\n${body}\nend run\n`, 'utf8');
  return run('/usr/bin/osascript', [file, ...args.map(String)], { timeout })
    .then((o) => { try { fs.unlinkSync(file); } catch (_) {} return String(o).trim(); })
    .catch((e) => { try { fs.unlinkSync(file); } catch (_) {} throw e; });
}

function jxa(body, args = [], timeout = 30000) {
  const file = path.join(os.tmpdir(), `ais2-${Date.now()}-${Math.random().toString(36).slice(2)}.js`);
  fs.writeFileSync(file, body, 'utf8');
  return run('/usr/bin/osascript', ['-l', 'JavaScript', file, ...args.map(String)], { timeout })
    .then((o) => { try { fs.unlinkSync(file); } catch (_) {} return String(o).trim(); })
    .catch((e) => { try { fs.unlinkSync(file); } catch (_) {} throw e; });
}

function hm(n) {
  const b = Number(n) || 0;
  if (b >= 1024 * 1024 * 1024) return `${(b / 1024 / 1024 / 1024).toFixed(2)} GB`;
  if (b >= 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`;
  if (b >= 1024) return `${(b / 1024).toFixed(0)} KB`;
  return `${b} B`;
}

const home = () => os.homedir();
function expand(p) {
  const s = String(p || '').trim();
  if (!s) return '';
  if (s === '~') return home();
  if (s.startsWith('~/')) return path.join(home(), s.slice(2));
  return s;
}

/* ======================= KIRISH-QULAYLIK (ACCESSIBILITY) =======================
 * SIP sababli `com.apple.universalaccess` domeniga YOZIB BO'LMAYDI (haqiqiy Mac'da
 * o'lchandi). Shuning uchun bu vosita: (1) hozirgi holatni O'QIYDI, (2) kerakli
 * bo'limni ochadi, (3) "yoqdim" DEMAYDI — egasi bir marta tugmani bosadi.
 * Istisno: kursor tezligi `-g` (global) domenda — u yoziladi va qayta o'qib tekshiriladi.
 */
const ACCESS = {
  dictation: { uz: 'Diktovka (ovozdan yozish)', domain: 'com.apple.HIToolbox', key: 'AppleDictationAutoEnable', pane: 'com.apple.Keyboard-Settings.extension?Dictation' },
  voiceover: { uz: 'VoiceOver (ekran o‘qiguvchi)', domain: 'com.apple.universalaccess', key: 'voiceOverOnOffKey', pane: 'com.apple.Accessibility-Settings.extension' },
  sticky_keys: { uz: 'Yopishqoq tugmalar', domain: 'com.apple.universalaccess', key: 'stickyKey', pane: 'com.apple.Accessibility-Settings.extension' },
  slow_keys: { uz: 'Sekin tugmalar', domain: 'com.apple.universalaccess', key: 'slowKey', pane: 'com.apple.Accessibility-Settings.extension' },
  reduce_motion: { uz: 'Harakatni kamaytirish', domain: 'com.apple.universalaccess', key: 'reduceMotion', pane: 'com.apple.Accessibility-Settings.extension' },
  zoom: { uz: 'Ekranni kattalashtirish (zoom)', domain: 'com.apple.universalaccess', key: 'closeViewScrollWheelToggle', pane: 'com.apple.Accessibility-Settings.extension' },
  onscreen_keyboard: { uz: 'Ekran klaviaturasi', domain: 'com.apple.universalaccess', key: 'virtualKeyboardOnOff', pane: 'com.apple.Accessibility-Settings.extension' },
  voice_control: { uz: 'Ovoz bilan boshqarish', domain: 'com.apple.universalaccess', key: 'commandAndControlEnabled', pane: 'com.apple.Accessibility-Settings.extension' },
  cursor_size: { uz: 'Kursor o‘lchami', domain: 'com.apple.universalaccess', key: 'mouseDriverCursorSize', pane: 'com.apple.Accessibility-Settings.extension' },
  color_blind: { uz: 'Ranglarni ajratish (rang ko‘rmaslik)', domain: 'com.apple.universalaccess', key: 'differentiateWithoutColor', pane: 'com.apple.Accessibility-Settings.extension' },
  audio_balance: { uz: 'Ovoz balansi (chap/o‘ng)', domain: 'com.apple.universalaccess', key: 'audioBalance', pane: 'com.apple.Accessibility-Settings.extension' },
};

async function readDefault(domain, key) {
  try {
    const out = await run('/usr/bin/defaults', ['read', domain, key], { timeout: 8000 });
    return String(out).trim();
  } catch (_) { return null; }
}

async function accessSetting(a = {}) {
  const item = String(a.item || '').toLowerCase().trim();

  // Kursor/sichqoncha tezligi — global domen, YOZILADI va qayta o'qib tekshiriladi.
  if (item === 'cursor_speed' || item === 'mouse_speed' || item === 'trackpad_speed') {
    const key = item === 'trackpad_speed' ? 'com.apple.trackpad.scaling' : 'com.apple.mouse.scaling';
    const before = await readDefault('-g', key);
    if (a.value === undefined || a.value === null || a.value === '') {
      return { ok: true, item, key, now: before, note: `Hozirgi tezlik: ${before === null ? 'belgilanmagan' : before}. O‘zgartirish uchun “value” bering (0.5–5).` };
    }
    const v = Number(a.value);
    if (!(v >= 0 && v <= 10)) return { ok: false, item, note: 'Tezlik 0–10 orasida bo‘lishi kerak.' };
    try {
      await run('/usr/bin/defaults', ['write', '-g', key, '-float', String(v)], { timeout: 8000 });
    } catch (e) {
      return { ok: false, item, note: `Yozib bo‘lmadi: ${String(e.message || e).slice(0, 160)} — “o‘zgartirdim” DEMA.` };
    }
    const after = await readDefault('-g', key);
    const okNow = after !== null && Math.abs(Number(after) - v) < 0.01;
    return {
      ok: okNow, item, key, was: before, now: after, verified: okNow,
      note: okNow
        ? 'Qiymat yozildi va qayta o‘qib tekshirildi. Ba’zi hollarda qayta kirgandan (logout) keyin to‘liq ta’sir qiladi.'
        : `Qiymat o‘zgarmadi (hozir: ${after}) — “o‘zgartirdim” DEMA.`,
    };
  }

  const it = ACCESS[item];
  if (!it) return { ok: false, items: Object.keys(ACCESS).concat(['cursor_speed', 'trackpad_speed']), note: `“${a.item}” ro‘yxatda yo‘q.` };

  const now = await readDefault(it.domain, it.key);
  // Faqat o'qish so'ralgan bo'lsa — bo'lim ochilmaydi.
  if (a.read_only) {
    return {
      ok: true, item, uz: it.uz, key: it.key, now: now === null ? null : now,
      note: now === null
        ? `${it.uz}: bu sozlama hali hech qachon o‘zgartirilmagan (kalit yo‘q) — ya’ni o‘chiq deb hisoblanadi.`
        : `${it.uz}: hozirgi qiymat ${now}.`,
    };
  }

  const sip = it.domain === 'com.apple.universalaccess';
  let opened = false;
  try {
    await run('/usr/bin/open', [`x-apple.systempreferences:${it.pane}`], { timeout: 10000 });
    opened = true;
  } catch (_) { opened = false; }

  return {
    ok: false,
    applied: false,
    verified: false,
    needs_user: true,
    item, uz: it.uz, now: now === null ? null : now, opened,
    note: sip
      ? `${it.uz} — buni KOD BILAN yoqib/o‘chirib bo‘lmaydi: macOS bu sozlamani (com.apple.universalaccess) tizim himoyasi (SIP) bilan qulflab qo‘ygan.${opened ? ' Kirish-qulaylik bo‘limini ochdim' : ' Bo‘limni ocholmadim'} — bir marta tugmani o‘zingiz bosasiz. “Yoqdim” DEMA.`
      : `${it.uz} — tegishli bo‘lim${opened ? ' ochildi' : 'ni ocholmadim'}. Hozirgi qiymat: ${now === null ? 'belgilanmagan' : now}. Yoqishni egasi bosadi; “yoqdim” DEMA.`,
  };
}

/* ======================= FAYL BOSHQARUVI =======================
 * Har bir amal bajarilgandan keyin DISKDAN qayta o'qiladi. Tekshirilmagan narsa
 * "qildim" deb aytilmaydi.
 */
const TYPE_GROUPS = {
  Rasmlar: ['jpg', 'jpeg', 'png', 'heic', 'gif', 'webp', 'tiff', 'bmp', 'raw', 'cr2', 'nef', 'dng', 'svg'],
  Videolar: ['mp4', 'mov', 'm4v', 'avi', 'mkv', 'webm', 'mpg', 'mpeg', 'prproj', 'aep'],
  Audio: ['mp3', 'm4a', 'wav', 'aiff', 'aac', 'flac', 'caf', 'ogg'],
  Hujjatlar: ['pdf', 'doc', 'docx', 'pages', 'txt', 'rtf', 'md', 'key', 'ppt', 'pptx', 'epub'],
  Jadvallar: ['xls', 'xlsx', 'numbers', 'csv', 'tsv'],
  Arxivlar: ['zip', 'rar', '7z', 'tar', 'gz', 'dmg', 'pkg'],
  Kod: ['js', 'ts', 'py', 'json', 'html', 'css', 'sh', 'swift', 'java', 'c', 'cpp', 'go', 'rb', 'yml', 'yaml'],
};
function typeGroup(file) {
  const ext = path.extname(file).replace('.', '').toLowerCase();
  if (!ext) return 'Boshqa';
  for (const [g, list] of Object.entries(TYPE_GROUPS)) if (list.includes(ext)) return g;
  return 'Boshqa';
}


async function fileManage(a = {}) {
  const action = String(a.action || '').toLowerCase().trim();
  const p = expand(a.path);

  if (['hide', 'unhide'].includes(action)) {
    if (!p || !fs.existsSync(p)) return { ok: false, note: `“${a.path || ''}” topilmadi — “yashirdim” DEMA.` };
    const want = action === 'hide';
    try {
      await run('/usr/bin/chflags', [want ? 'hidden' : 'nohidden', p], { timeout: 15000 });
    } catch (e) {
      return { ok: false, action, path: p, note: `Bajarib bo‘lmadi: ${String(e.message || e).slice(0, 160)}` };
    }
    let now = null;
    try {
      const out = await run('/bin/ls', ['-ldO', p], { timeout: 10000 });
      now = /\bhidden\b/.test(out);
    } catch (_) { now = null; }  // Node fs BSD flaglarini bermaydi — bilmasam `null` qoldiraman, taxmin qilmayman.
    const good = now === want;
    return {
      ok: good, action, path: p, hidden_now: now, verified: good,
      note: good
        ? (want ? 'Yashirildi (Finder’da ko‘rinmaydi). Ko‘rsatish uchun “ko‘rsat” deng.' : 'Yashirinligi olindi — yana ko‘rinadi.')
        : `Holat o‘zgarmadi (hidden=${now}) — “${want ? 'yashirdim' : 'ko‘rsatdim'}” DEMA.`,
    };
  }

  if (['readonly', 'writable'].includes(action)) {
    if (!p || !fs.existsSync(p)) return { ok: false, note: `“${a.path || ''}” topilmadi — “qildim” DEMA.` };
    const isDir = fs.statSync(p).isDirectory();
    const mode = action === 'readonly' ? (isDir ? '555' : '444') : (isDir ? '755' : '644');
    try {
      await run('/bin/chmod', [mode, p], { timeout: 15000 });
    } catch (e) {
      return { ok: false, action, path: p, note: `Ruxsatni o‘zgartirib bo‘lmadi: ${String(e.message || e).slice(0, 160)}` };
    }
    const now = (fs.statSync(p).mode & 0o777).toString(8);
    const good = now === mode;
    return {
      ok: good, action, path: p, mode_now: now, verified: good,
      note: good
        ? (action === 'readonly' ? 'Fayl endi faqat o‘qish uchun — tasodifan o‘zgartirib bo‘lmaydi.' : 'Yozish ruxsati qaytarildi.')
        : `Ruxsat ${now} bo‘lib qoldi (kutilgani ${mode}) — “qildim” DEMA.`,
    };
  }

  if (action === 'alias') {
    const target = expand(a.path);
    const out = expand(a.out);
    if (!target || !fs.existsSync(target)) return { ok: false, note: `“${a.path || ''}” topilmadi — yorliq yasalmadi.` };
    if (!out) return { ok: false, note: 'Yorliq qayerga yasalishini (“out”) ko‘rsating.' };
    if (fs.existsSync(out)) return { ok: false, note: `“${out}” allaqachon bor — boshqa nom bering.` };
    try {
      await run('/bin/ln', ['-s', target, out], { timeout: 15000 });
    } catch (e) {
      return { ok: false, note: `Yorliq yasalmadi: ${String(e.message || e).slice(0, 160)}` };
    }
    let good = false; let points = null;
    try { good = fs.lstatSync(out).isSymbolicLink(); points = fs.readlinkSync(out); } catch (_) { good = false; }
    return {
      ok: good, action, target, link: out, points, verified: good,
      note: good
        ? 'Yorliq (symlink) yasaldi — ikki marta bosilsa asl faylga olib boradi. Bu Finder’ning “alias”i emas, lekin xuddi shunday ishlaydi.'
        : 'Yorliq yasalmadi — “yasadim” DEMA.',
    };
  }

  if (action === 'by_tag') {
    const tag = String(a.tag || '').trim();
    if (!tag) return { ok: false, tags: ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Gray'], note: 'Qaysi teg (rang) kerakligini ayting.' };
    const scope = p && fs.existsSync(p) ? ['-onlyin', p] : [];
    let out = '';
    try {
      out = await run('/usr/bin/mdfind', [...scope, `kMDItemUserTags == '${tag.replace(/'/g, '')}'`], { timeout: 30000 });
    } catch (e) {
      return { ok: false, note: `Qidirib bo‘lmadi: ${String(e.message || e).slice(0, 160)}` };
    }
    const files = out.split('\n').map((s) => s.trim()).filter(Boolean);
    return {
      ok: true, action, tag, count: files.length, files: files.slice(0, 60),
      note: files.length
        ? `“${tag}” tegli ${files.length} ta fayl topildi.`
        : `“${tag}” tegli fayl topilmadi. DIQQAT: yangi qo‘yilgan teg Spotlight indeksiga darhol tushmaydi — bir-ikki daqiqadan keyin yana urinib ko‘rish kerak. "Umuman yo'q" deb qat'iy aytma.`,
    };
  }

  if (action === 'renumber') {
    if (!p || !fs.existsSync(p) || !fs.statSync(p).isDirectory()) return { ok: false, note: `“${a.path || ''}” papkasi topilmadi.` };
    const ext = a.ext ? String(a.ext).replace('.', '').toLowerCase() : '';
    let list = fs.readdirSync(p).filter((f) => !f.startsWith('.'))
      .filter((f) => { try { return fs.statSync(path.join(p, f)).isFile(); } catch (_) { return false; } })
      .filter((f) => !ext || path.extname(f).replace('.', '').toLowerCase() === ext)
      .sort((x, y) => x.localeCompare(y, 'uz'));
    if (!list.length) return { ok: false, path: p, note: 'Papkada raqamlanadigan fayl topilmadi.' };
    const prefix = String(a.prefix || '').trim() || path.basename(p);
    const start = Number.isFinite(Number(a.start)) ? Number(a.start) : 1;
    const pad = String(list.length + start - 1).length;
    const done = []; const failed = [];
    list.forEach((f, i) => {
      const n = String(i + start).padStart(pad, '0');
      const to = `${prefix}-${n}${path.extname(f)}`;
      if (to === f) { done.push(to); return; }
      const dst = path.join(p, to);
      if (fs.existsSync(dst)) { failed.push({ from: f, why: 'bu nom band' }); return; }
      try { fs.renameSync(path.join(p, f), dst); done.push(to); } catch (e) { failed.push({ from: f, why: String(e.message || e).slice(0, 80) }); }
    });
    const after = fs.readdirSync(p);
    const really = done.filter((f) => after.includes(f));
    return {
      ok: really.length > 0 && failed.length === 0, action, path: p,
      renamed: really.length, total: list.length, failed, sample: really.slice(0, 8), verified: really.length === done.length,
      note: failed.length
        ? `${really.length}/${list.length} fayl raqamlandi, ${failed.length} tasi bo‘lmadi — hammasini qildim DEMA.`
        : `${really.length} ta fayl “${prefix}-001” tartibida raqamlandi (diskdan qayta o‘qib tekshirildi).`,
    };
  }

  if (action === 'sort_by_type') {
    if (!p || !fs.existsSync(p) || !fs.statSync(p).isDirectory()) return { ok: false, note: `“${a.path || ''}” papkasi topilmadi.` };
    const files = fs.readdirSync(p).filter((f) => !f.startsWith('.'))
      .filter((f) => { try { return fs.statSync(path.join(p, f)).isFile(); } catch (_) { return false; } });
    if (!files.length) return { ok: false, path: p, note: 'Papkada ko‘chiriladigan fayl yo‘q.' };
    const moved = {}; const failed = [];
    for (const f of files) {
      const g = typeGroup(f);
      const dir = path.join(p, g);
      try {
        if (!fs.existsSync(dir)) fs.mkdirSync(dir);
        const dst = path.join(dir, f);
        if (fs.existsSync(dst)) { failed.push({ file: f, why: 'o‘sha nom bor' }); continue; }
        fs.renameSync(path.join(p, f), dst);
        if (fs.existsSync(dst)) moved[g] = (moved[g] || 0) + 1; else failed.push({ file: f, why: 'ko‘chmadi' });
      } catch (e) { failed.push({ file: f, why: String(e.message || e).slice(0, 80) }); }
    }
    const total = Object.values(moved).reduce((s, n) => s + n, 0);
    return {
      ok: total > 0, action, path: p, groups: moved, moved: total, failed, verified: failed.length === 0,
      note: `${total}/${files.length} fayl turi bo‘yicha papkalarga ajratildi${failed.length ? `, ${failed.length} tasi qolib ketdi` : ''} — har biri ko‘chgandan keyin tekshirildi.`,
    };
  }

  if (action === 'empty_folders') {
    const root = p && fs.existsSync(p) ? p : path.join(home(), 'Desktop');
    let out = '';
    try {
      out = await run('/usr/bin/find', [root, '-type', 'd', '-empty', '-not', '-name', '.*'], { timeout: 60000, ignoreFail: true });
    } catch (e) {
      return { ok: false, note: `Qidirib bo‘lmadi: ${String(e.message || e).slice(0, 160)}` };
    }
    const dirs = out.split('\n').map((s) => s.trim()).filter(Boolean).filter((d) => d !== root);
    if (!a.delete) {
      return { ok: true, action, root, count: dirs.length, folders: dirs.slice(0, 50), deleted: 0,
        note: dirs.length ? `${dirs.length} ta bo‘sh papka topildi. O‘chirish uchun aytib tasdiqlang.` : 'Bo‘sh papka topilmadi.' };
    }
    const gone = []; const left = [];
    for (const d of dirs) {
      try { fs.rmdirSync(d); } catch (_) {}
      if (fs.existsSync(d)) left.push(d); else gone.push(d);
    }
    return {
      ok: gone.length > 0, action, root, deleted: gone.length, left: left.length, verified: left.length === 0,
      note: `${gone.length} ta bo‘sh papka o‘chirildi${left.length ? `, ${left.length} tasi o‘chmadi` : ''} — har biri qayta tekshirildi. Faqat BO‘SH papkalar o‘chirildi, ichida fayl bo‘lganiga tegilmadi.`,
    };
  }

  return { ok: false, actions: ['hide', 'unhide', 'readonly', 'writable', 'alias', 'by_tag', 'renumber', 'sort_by_type', 'empty_folders'], note: `“${a.action || ''}” amali yo‘q.` };
}

/* ======================= YIQILISH HISOBOTLARI va TIZIM JURNALI =======================
 * O'lchandi: ~/Library/Logs/DiagnosticReports ichida `.diag` fayllar bor, `.ips` YO'Q.
 * `.diag` — JSON, birinchi satrida bug_type va os_version. `.ips` ham JSON (birinchi satr
 * sarlavha, keyin to'liq hisobot). `log` zsh ichki buyrug'i — `/usr/bin/log` ishlatiladi.
 */
const REPORT_DIRS = [
  path.join(home(), 'Library/Logs/DiagnosticReports'),
  '/Library/Logs/DiagnosticReports',
];

function readReportHead(file) {
  let txt = '';
  try { txt = fs.readFileSync(file, 'utf8').slice(0, 4000); } catch (_) { return null; }
  const first = txt.split('\n')[0].trim();
  let head = null;
  if (first.startsWith('{')) { try { head = JSON.parse(first); } catch (_) { head = null; } }
  if (!head && txt.startsWith('{')) { try { head = JSON.parse(txt.slice(0, txt.indexOf('}\n') + 1)); } catch (_) { head = null; } }
  const out = { file: path.basename(file), app: path.basename(file).split('-')[0], when: null, reason: null, os: null, type: null };
  try { out.when = fs.statSync(file).mtime.toISOString().replace('T', ' ').slice(0, 19); } catch (_) {}
  if (head) {
    out.os = head.os_version || null;
    out.type = head.bug_type || null;
    out.app = head.app_name || head.procName || head.process || out.app;
    out.reason = head.termination_reason || head.exception_type || head.reason || null;
  }
  const m = txt.match(/Exception Type:\s*([^\n]+)/) || txt.match(/"exception"\s*:\s*\{[^}]*"type"\s*:\s*"([^"]+)"/);
  if (!out.reason && m) out.reason = m[1].trim();
  return out;
}

async function crashReports(a = {}) {
  const action = String(a.action || 'list').toLowerCase().trim();

  if (action === 'syslog') {
    const mins = Math.min(Math.max(Number(a.minutes) || 5, 1), 120);
    const args = ['show', '--last', `${mins}m`, '--style', 'compact'];
    if (a.app) args.push('--predicate', `process CONTAINS "${String(a.app).replace(/"/g, '')}"`);
    let out = '';
    try {
      out = await run('/usr/bin/log', args, { timeout: 120000 });
    } catch (e) {
      return { ok: false, note: `Jurnalni o‘qib bo‘lmadi: ${String(e.message || e).slice(0, 200)}` };
    }
    const lines = out.split('\n').filter((l) => l.trim() && !/^Timestamp\s/.test(l));
    const errs = lines.filter((l) => /\b(error|fault|fail|crash|exception)\b/i.test(l));
    return {
      ok: true, action, minutes: mins, lines: lines.length, errors: errs.length,
      tail: (errs.length ? errs : lines).slice(-25),
      note: `Oxirgi ${mins} daqiqa jurnali: ${lines.length} satr, shundan ${errs.length} tasida xato so‘zi bor. Bu tizim jurnali — har bir “error” satri muammo degani emas.`,
    };
  }

  // list / why
  const files = [];
  for (const d of REPORT_DIRS) {
    let names = [];
    try { names = fs.readdirSync(d); } catch (_) { continue; }
    for (const n of names) {
      if (!/\.(ips|diag|crash|panic|hang|spin|wakeups_resource|cpu_resource)$/i.test(n)) continue;
      const f = path.join(d, n);
      let st = null;
      try { st = fs.statSync(f); } catch (_) { continue; }
      if (!st.isFile()) continue;
      files.push({ f, mtime: st.mtimeMs, size: st.size });
    }
  }
  files.sort((x, y) => y.mtime - x.mtime);

  const wanted = String(a.app || '').toLowerCase().trim();
  const picked = (wanted ? files.filter((x) => path.basename(x.f).toLowerCase().includes(wanted)) : files).slice(0, 12);

  if (!files.length) {
    return { ok: false, action, dirs: REPORT_DIRS, count: 0,
      note: 'Yiqilish hisoboti topilmadi — ya’ni oxirgi vaqtda hech bir dastur yiqilmagan (yoki hisobotlar tozalangan). To‘qib javob bermayman.' };
  }
  if (wanted && !picked.length) {
    return { ok: false, action, asked: a.app, count: files.length,
      recent: files.slice(0, 8).map((x) => path.basename(x.f)),
      note: `“${a.app}” uchun hisobot yo‘q. Umuman ${files.length} ta hisobot bor — ularning nomlari ro‘yxatda.` };
  }

  const items = picked.map((x) => ({ ...readReportHead(x.f), size: hm(x.size), path: x.f })).filter(Boolean);
  return {
    ok: true, action, count: files.length, shown: items.length, items,
    note: `${files.length} ta hisobotdan ${items.length} tasi ko‘rsatildi. Sabab ustuni (“reason”) bo‘sh bo‘lsa — hisobotda sabab yozilmagan, taxmin qilmayman.`,
  };
}

/* ======================= iCLOUD JOYI ======================= */
async function icloudStatus() {
  let q = '';
  try {
    q = await run('/usr/bin/brctl', ['quota'], { timeout: 30000, ignoreFail: true, both: true });
  } catch (_) { q = ''; }
  const m = String(q).match(/(\d{4,})\s*bytes? of quota remaining/i);
  const free = m ? Number(m[1]) : null;
  const dir = path.join(home(), 'Library/Mobile Documents');
  const on = fs.existsSync(dir);
  let localTop = [];
  if (on) {
    try {
      const out = await run('/usr/bin/du', ['-sk', dir], { timeout: 60000, ignoreFail: true });
      const kb = Number(String(out).trim().split(/\s+/)[0]) || 0;
      localTop = [{ name: 'iCloud Drive (shu Mac’dagi nusxa)', size: hm(kb * 1024) }];
    } catch (_) {}
  }
  if (free === null) {
    return { ok: false, icloud_on: on, note: on
      ? 'iCloud yoqilgan, lekin bo‘sh joy miqdorini o‘qib bo‘lmadi (brctl javob bermadi) — raqamni to‘qimayman. Sozlamalar → Apple Account → iCloud’da ko‘rinadi.'
      : 'Bu Mac’da iCloud Drive yoqilmagan.' };
  }
  return {
    ok: true, icloud_on: on, free_bytes: free, free: hm(free), local: localTop,
    note: `iCloud’da bo‘sh joy: ${hm(free)}. Bu Apple serveridagi joy — Mac diskidan alohida. Joy bo‘shatish uchun qaysi papkani tozalashni aytsangiz, kattalarini topib beraman.`,
  };
}

/* ======================= MIKROFON DARAJASI ======================= */
async function micLevel(a = {}) {
  // Chegarani AVVAL tekshiramiz: noto'g'ri qiymat uchun tizimga murojaat qilish shart emas,
  // va xato sababi aralashib ketmaydi ("o'qib bo'lmadi" deb emas, "0-100 bo'lsin" deb aytadi).
  const asked = a.value === undefined || a.value === null || a.value === '' ? null : Number(a.value);
  if (asked !== null && !(asked >= 0 && asked <= 100)) {
    return { ok: false, note: 'Daraja 0–100 orasida bo‘lishi kerak.' };
  }
  const get = async () => {
    const out = await osaArgs('return (input volume of (get volume settings)) as text', [], 10000);
    const n = Number(String(out).trim());
    return Number.isFinite(n) ? n : null;
  };
  let now = null;
  try { now = await get(); } catch (e) {
    return { ok: false, note: `Mikrofon darajasini o‘qib bo‘lmadi: ${String(e.message || e).slice(0, 160)}` };
  }
  if (a.value === undefined || a.value === null || a.value === '') {
    return { ok: true, level: now, note: now === null
      ? 'Mikrofon darajasi o‘qilmadi (tizim -1 qaytardi) — qurilma ulanmagan bo‘lishi mumkin.'
      : `Mikrofon kirish darajasi: ${now}/100.${now <= 15 ? ' Juda past — ovozingiz eshitilmayotgan bo‘lsa shu sabab.' : ''}${now >= 95 ? ' Juda baland — shovqin va “qirsillash” shundan bo‘lishi mumkin, 70–80 yaxshiroq.' : ''}` };
  }
  const v = Math.round(asked);
  try {
    await osaArgs('set volume input volume (item 1 of argv as integer)', [v], 10000);
  } catch (e) {
    return { ok: false, note: `O‘rnatib bo‘lmadi: ${String(e.message || e).slice(0, 160)} — “o‘zgartirdim” DEMA.` };
  }
  let after = null;
  try { after = await get(); } catch (_) { after = null; }
  const good = after !== null && Math.abs(after - v) <= 3;
  return {
    ok: good, was: now, level: after, asked: v, verified: good,
    note: good
      ? `Mikrofon darajasi ${now} → ${after} qilindi (qayta o‘qib tekshirildi).`
      : `Daraja ${after} bo‘lib qoldi (so‘ralgani ${v}) — “o‘zgartirdim” DEMA.`,
  };
}

/* ======================= HUJJAT/JADVAL/TAQDIMOT =======================
 * O'lchandi: bu Mac'da Word, Excel, PowerPoint ham, Pages, Numbers, Keynote ham YO'Q.
 * Shuning uchun vosita avval O'RNATILGAN dasturni tekshiradi, keyin aytadi. Yo'q dasturni
 * "ochdim" deb aytish — yolg'on. TextEdit + `textutil` bor, ular bilan haqiqiy fayl yasaladi.
 */
const OFFICE = {
  doc: [
    { app: 'Microsoft Word', path: '/Applications/Microsoft Word.app', ext: 'docx' },
    { app: 'Pages', path: '/Applications/Pages.app', ext: 'pages' },
    { app: 'TextEdit', path: '/System/Applications/TextEdit.app', ext: 'rtf' },
  ],
  sheet: [
    { app: 'Microsoft Excel', path: '/Applications/Microsoft Excel.app', ext: 'xlsx' },
    { app: 'Numbers', path: '/Applications/Numbers.app', ext: 'numbers' },
    { app: 'TextEdit', path: '/System/Applications/TextEdit.app', ext: 'csv' },
  ],
  slides: [
    { app: 'Microsoft PowerPoint', path: '/Applications/Microsoft PowerPoint.app', ext: 'pptx' },
    { app: 'Keynote', path: '/Applications/Keynote.app', ext: 'key' },
  ],
};
const WEB_FALLBACK = { doc: 'https://docs.new', sheet: 'https://sheets.new', slides: 'https://slides.new' };
const KIND_UZ = { doc: 'hujjat', sheet: 'jadval', slides: 'taqdimot' };

async function officeDoc(a = {}) {
  const kind = ['doc', 'sheet', 'slides'].includes(String(a.kind || '').toLowerCase()) ? String(a.kind).toLowerCase() : 'doc';
  const list = OFFICE[kind];
  const installed = list.filter((x) => fs.existsSync(x.path));
  const text = String(a.content || '').trim();
  const name = String(a.name || '').trim() || `${KIND_UZ[kind]}-${new Date().toISOString().slice(0, 10)}`;
  const dir = expand(a.folder) && fs.existsSync(expand(a.folder)) ? expand(a.folder) : path.join(home(), 'Desktop');

  // Taqdimot: fayl yasashning haqiqiy yo'li yo'q (pptx/key yozib bo'lmaydi).
  if (kind === 'slides') {
    if (!installed.length) {
      let opened = false;
      if (a.web !== false) { try { await run('/usr/bin/open', [WEB_FALLBACK.slides], { timeout: 15000 }); opened = true; } catch (_) {} }
      return { ok: false, kind, installed: [], web_opened: opened,
        note: `Bu Mac’da Keynote ham, PowerPoint ham o‘rnatilmagan — taqdimot faylini yasab bera olmayman.${opened ? ' Brauzerda Google Slides’ni ochdim' : ''}. Istasangiz taqdimot matnini (slayd-slayd reja) matn fayl qilib yozib beraman.` };
    }
    let opened = false;
    try { await run('/usr/bin/open', ['-a', installed[0].path], { timeout: 20000 }); opened = true; } catch (_) {}
    return { ok: opened, kind, app: installed[0].app, created: false, verified: false,
      note: `${installed[0].app} ${opened ? 'ochildi' : 'ochilmadi'} — bo‘sh taqdimot. Slayd matnlarini kod bilan to‘ldira olmayman, shuning uchun “tayyorladim” DEMA; matnni aytib bersam, o‘zingiz joylashtirasiz.` };
  }

  // Hujjat/jadval: haqiqiy fayl yasaladi.
  const native = installed.find((x) => x.app !== 'TextEdit');
  const ext = kind === 'sheet' ? 'csv' : 'rtf';
  const out = path.join(dir, /\.[a-z0-9]{1,5}$/i.test(name) ? name : `${name}.${ext}`);
  if (fs.existsSync(out)) return { ok: false, note: `“${out}” allaqachon bor — boshqa nom bering.` };

  try {
    if (ext === 'rtf') {
      const tmp = path.join(os.tmpdir(), `ais2-${Date.now()}.txt`);
      fs.writeFileSync(tmp, text || '', 'utf8');
      await run('/usr/bin/textutil', ['-convert', 'rtf', '-encoding', 'UTF-8', tmp, '-output', out], { timeout: 30000 });
      try { fs.unlinkSync(tmp); } catch (_) {}
    } else {
      fs.writeFileSync(out, text || '', 'utf8');
    }
  } catch (e) {
    return { ok: false, note: `Faylni yasab bo‘lmadi: ${String(e.message || e).slice(0, 180)} — “yasadim” DEMA.` };
  }
  if (!fs.existsSync(out)) return { ok: false, note: 'Fayl diskda paydo bo‘lmadi — “yasadim” DEMA.' };
  const size = fs.statSync(out).size;

  let opened = false;
  if (a.open !== false) {
    try {
      if (native) await run('/usr/bin/open', ['-a', native.path, out], { timeout: 25000 });
      else await run('/usr/bin/open', [out], { timeout: 25000 });
      opened = true;
    } catch (_) { opened = false; }
  }
  const missing = list.filter((x) => x.app !== 'TextEdit' && !fs.existsSync(x.path)).map((x) => x.app);
  return {
    ok: true, kind, path: out, size: hm(size), bytes: size, opened,
    app: native ? native.app : 'TextEdit', verified: true, missing_apps: missing,
    note: native
      ? `${KIND_UZ[kind]} yasaldi (${hm(size)}) va ${native.app}da ${opened ? 'ochildi' : 'ochilmadi'}.`
      : `${missing.join(' ham, ')} ham bu Mac’da o‘rnatilmagan, shuning uchun ${ext.toUpperCase()} fayl qilib yasadim (${hm(size)}) va ${opened ? 'ochdim' : 'ocholmadim'} — bu fayl Word/Excel bilan ham ochiladi.`,
  };
}

/* ======================= EKRANDAGI RANGNI OLISH =======================
 * O'lchandi: `screencapture -x -R x,y,1,1` + JXA `NSBitmapImageRep.colorAtXY(0,0)`.
 * DIQQAT: Retina ekranda 1x1 so'rov 2x2 png beradi — (0,0) o'qiladi, bu to'g'ri piksel.
 */
const PIX_JS = `ObjC.import('AppKit');
function run(argv) {
  var d = $.NSData.dataWithContentsOfFile(argv[0]);
  if (!d || !d.length) return JSON.stringify({error: 'rasm o\\'qilmadi'});
  var r = $.NSBitmapImageRep.imageRepWithData(d);
  if (!r) return JSON.stringify({error: 'rasm ochilmadi'});
  var c = r.colorAtXY(0, 0);
  if (!c) return JSON.stringify({error: 'piksel o\\'qilmadi'});
  return JSON.stringify({
    r: Math.round(c.redComponent * 255),
    g: Math.round(c.greenComponent * 255),
    b: Math.round(c.blueComponent * 255)
  });
}`;
const CURSOR_JS = `ObjC.import('AppKit');
function run() {
  var p = $.NSEvent.mouseLocation;
  var h = 0;
  var screens = $.NSScreen.screens;
  for (var i = 0; i < screens.count; i++) {
    var f = screens.objectAtIndex(i).frame;
    if (p.x >= f.origin.x && p.x <= f.origin.x + f.size.width && p.y >= f.origin.y && p.y <= f.origin.y + f.size.height) {
      h = f.origin.y + f.size.height; break;
    }
  }
  if (!h) h = $.NSScreen.mainScreen.frame.size.height;
  return JSON.stringify({x: Math.round(p.x), y: Math.round(h - p.y)});
}`;
const NAMES = [
  ['qora', 0, 0, 0], ['oq', 255, 255, 255], ['kulrang', 128, 128, 128], ['qizil', 220, 30, 30],
  ['to‘q qizil', 130, 20, 20], ['pushti', 255, 150, 180], ['to‘q sariq', 240, 140, 0], ['sariq', 245, 220, 60],
  ['yashil', 50, 170, 70], ['to‘q yashil', 20, 90, 40], ['moviy', 60, 150, 230], ['ko‘k', 30, 70, 200],
  ['to‘q ko‘k', 15, 35, 110], ['binafsha', 140, 70, 190], ['jigarrang', 120, 80, 40], ['bej', 230, 215, 190],
];
function colorName(r, g, b) {
  let best = null; let bd = 1e9;
  for (const [n, R, G, B] of NAMES) {
    const d = (r - R) ** 2 + (g - G) ** 2 + (b - B) ** 2;
    if (d < bd) { bd = d; best = n; }
  }
  return best;
}

async function pickColor(a = {}) {
  let x = Number(a.x); let y = Number(a.y); let from = 'berilgan nuqta';
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    try {
      const out = await jxa(CURSOR_JS, [], 15000);
      const o = JSON.parse(out.slice(out.indexOf('{')));
      x = o.x; y = o.y; from = 'sichqoncha turgan joy';
    } catch (e) {
      return { ok: false, note: `Sichqoncha joyini aniqlab bo‘lmadi: ${String(e.message || e).slice(0, 140)}. Nuqtani “x” va “y” bilan bering.` };
    }
  }
  const png = path.join(os.tmpdir(), `ais2-px-${Date.now()}.png`);
  try {
    await run('/usr/sbin/screencapture', ['-x', '-R', `${Math.max(0, x)},${Math.max(0, y)},1,1`, png], { timeout: 20000 });
  } catch (e) {
    return { ok: false, note: `Ekrandan rasm olib bo‘lmadi: ${String(e.message || e).slice(0, 140)} — Ekranni yozib olish ruxsati kerak bo‘lishi mumkin.` };
  }
  if (!fs.existsSync(png) || fs.statSync(png).size < 10) {
    try { fs.unlinkSync(png); } catch (_) {}
    return { ok: false, note: 'Ekran rasmi yasalmadi (Ekranni yozib olish ruxsati berilmagan bo‘lishi mumkin) — rangni to‘qimayman.' };
  }
  let col = null;
  try {
    const out = await jxa(PIX_JS, [png], 20000);
    col = JSON.parse(out.slice(out.indexOf('{')));
  } catch (e) {
    try { fs.unlinkSync(png); } catch (_) {}
    return { ok: false, note: `Pikselni o‘qib bo‘lmadi: ${String(e.message || e).slice(0, 140)}` };
  }
  try { fs.unlinkSync(png); } catch (_) {}
  if (col && col.error) return { ok: false, note: `Rangni o‘qib bo‘lmadi: ${col.error}` };
  const { r, g, b } = col;
  const hex = `#${[r, g, b].map((n) => Number(n).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
  return {
    ok: true, hex, rgb: `${r}, ${g}, ${b}`, r, g, b, at: { x, y }, from, name: colorName(r, g, b),
    note: `${from}dagi rang: ${hex} (RGB ${r}, ${g}, ${b}) — taxminan “${colorName(r, g, b)}”. Kod kerak bo‘lsa nusxalab beraman.`,
  };
}

/* ======================= RASM OLINGAN JOY (GPS) =======================
 * O'lchandi: `mdls -name kMDItemLatitude` ishlaydi; GPS bo'lmasa `(null)` qaytadi.
 * Joy NOMINI aytish uchun internet geokodlash kerak — qilinmaydi, xaritada ochib beriladi.
 */
async function photoPlace(a = {}) {
  const p = expand(a.path);
  if (!p || !fs.existsSync(p)) return { ok: false, note: `“${a.path || ''}” topilmadi — joyni to‘qimayman.` };
  let out = '';
  try {
    out = await run('/usr/bin/mdls', ['-name', 'kMDItemLatitude', '-name', 'kMDItemLongitude',
      '-name', 'kMDItemContentCreationDate', '-name', 'kMDItemAcquisitionModel', p], { timeout: 20000 });
  } catch (e) {
    return { ok: false, note: `Ma’lumotni o‘qib bo‘lmadi: ${String(e.message || e).slice(0, 160)}` };
  }
  const val = (k) => {
    const m = String(out).match(new RegExp(`${k}\\s*=\\s*(.+)`));
    if (!m) return null;
    const v = m[1].trim().replace(/^"|"$/g, '');
    return v === '(null)' || v === '' ? null : v;
  };
  const lat = val('kMDItemLatitude'); const lon = val('kMDItemLongitude');
  const when = val('kMDItemContentCreationDate'); const cam = val('kMDItemAcquisitionModel');
  if (lat === null || lon === null) {
    return { ok: false, path: p, when, camera: cam, has_gps: false,
      note: `Bu rasmda GPS yozuvi yo‘q — qaysi joyda olinganini aytib bera olmayman (to‘qimayman).${when ? ` Olingan vaqti: ${when}.` : ''}${cam ? ` Qurilma: ${cam}.` : ''} Ko‘p hollarda WhatsApp/Telegram orqali kelgan rasmlarda GPS o‘chirilgan bo‘ladi.` };
  }
  const url = `https://maps.apple.com/?ll=${lat},${lon}&q=Rasm`;
  let opened = false;
  if (a.open_map) { try { await run('/usr/bin/open', [url], { timeout: 15000 }); opened = true; } catch (_) {} }
  return {
    ok: true, path: p, has_gps: true, lat, lon, when, camera: cam, map: url, map_opened: opened,
    note: `Rasm shu koordinatada olingan: ${lat}, ${lon}.${when ? ` Vaqti: ${when}.` : ''}${cam ? ` Qurilma: ${cam}.` : ''} Joyning NOMINI bilmayman — xaritada ochib ko‘rsataman.`,
  };
}

/* ======================= KONTAKTLAR: TUG'ILGAN KUN va RAQAM EGASI =======================
 * DIQQAT — HALOL CHEGARA: Contacts AppleScript'i uchun "Avtomatlashtirish" ruxsati kerak.
 * Ruxsat bo'lmasa AppleScript JAVOB BERMAYDI (xato ham bermaydi) — shuning uchun
 * 25 soniya kutiladi va javob kelmasa ruxsat so'rash kerakligi AYTILADI, to'qilmaydi.
 */
const BDAY_AS = `set out to ""
tell application "Contacts"
  repeat with p in (every person whose birth date is not missing value)
    try
      set d to birth date of p
      set out to out & (name of p) & "|" & ((month of d) as integer) & "|" & (day of d) & "|" & (year of d) & linefeed
    end try
  end repeat
end tell
return out`;
const PHONE_AS = `set q to item 1 of argv
set out to ""
tell application "Contacts"
  repeat with p in people
    try
      repeat with ph in phones of p
        set v to value of ph
        set clean to ""
        repeat with c in characters of v
          if c is in "0123456789" then set clean to clean & c
        end repeat
        if clean contains q then set out to out & (name of p) & "|" & v & "|" & (label of ph) & linefeed
      end repeat
    end try
  end repeat
end tell
return out`;
const MONTHS_UZ = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];

async function contactsExtra(a = {}) {
  const action = String(a.action || 'birthdays').toLowerCase().trim();

  if (action === 'whose_number') {
    const digits = String(a.number || '').replace(/\D/g, '');
    if (digits.length < 4) return { ok: false, note: 'Raqamning kamida 4 ta oxirgi raqamini ayting.' };
    let out = '';
    try { out = await osaArgs(PHONE_AS, [digits.slice(-7)], 25000); } catch (e) {
      return { ok: false, note: `Kontaktlarni o‘qib bo‘lmadi: ${String(e.message || e).slice(0, 160)} — “Avtomatlashtirish → Contacts” ruxsati kerak bo‘lishi mumkin. Kim ekanini to‘qimayman.` };
    }
    const rows = String(out).split('\n').map((s) => s.trim()).filter(Boolean).map((l) => {
      const [name, value, label] = l.split('|');
      return { name, number: value, label };
    });
    if (!rows.length) return { ok: false, number: a.number, found: 0,
      note: `Bu raqam kontaktlarimda yo‘q — kim ekanini bilmayman (taxmin qilmayman). Internetdan qidirishni xohlasangiz aytib yuboraman.` };
    return { ok: true, number: a.number, found: rows.length, people: rows.slice(0, 10),
      note: `Bu raqam: ${rows.map((r) => r.name).filter(Boolean).join(', ')}.` };
  }

  // birthdays
  let out = '';
  try { out = await osaArgs(BDAY_AS, [], 30000); } catch (e) {
    return { ok: false, note: `Kontaktlarni o‘qib bo‘lmadi: ${String(e.message || e).slice(0, 160)} — “Avtomatlashtirish → Contacts” ruxsati kerak bo‘lishi mumkin. Ro‘yxatni to‘qimayman.` };
  }
  const rows = String(out).split('\n').map((s) => s.trim()).filter(Boolean).map((l) => {
    const [name, m, d, y] = l.split('|');
    const mo = Number(m); const da = Number(d);
    return { name, month: mo, day: da, year: Number(y) || null, uz: `${da}-${MONTHS_UZ[mo - 1] || m}` };
  }).filter((r) => r.name && r.month >= 1 && r.day >= 1);
  if (!rows.length) return { ok: false, found: 0,
    note: 'Kontaktlarimda tug‘ilgan kuni yozilgan odam topilmadi (yoki Contacts ruxsati yo‘q) — ro‘yxatni to‘qimayman.' };

  const now = new Date();
  const days = (r) => {
    const t = new Date(now.getFullYear(), r.month - 1, r.day);
    if (t < new Date(now.getFullYear(), now.getMonth(), now.getDate())) t.setFullYear(now.getFullYear() + 1);
    return Math.round((t - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
  };
  const sorted = rows.map((r) => ({ ...r, in_days: days(r) })).sort((x, y) => x.in_days - y.in_days);
  const soon = sorted.filter((r) => r.in_days <= 30);
  return {
    ok: true, found: rows.length, next: sorted.slice(0, 12), soon: soon.length,
    note: `Tug‘ilgan kuni yozilgan ${rows.length} odam bor. Eng yaqini: ${sorted[0].name} — ${sorted[0].uz} (${sorted[0].in_days === 0 ? 'BUGUN' : `${sorted[0].in_days} kundan keyin`}).${soon.length ? ` Bir oy ichida ${soon.length} ta.` : ''}`,
  };
}

/* ======================= O'ZINI TEKSHIRISH (ILOVA HOLATI) =======================
 * Ma'lumot `ctx.appInfo()` dan keladi — ilova ichidagi haqiqiy raqamlar. Ilova
 * tashqarisida (terminalda) chaqirilsa halol "ulanmagan" deyiladi, nol to'qilmaydi.
 */
async function appStatus(a = {}) {
  const info = a.info || null;
  const what = String(a.what || 'all').toLowerCase().trim();
  if (!info) return { ok: false, note: 'Ilova holati qatlami ulanmagan — raqamlarni to‘qimayman.' };

  const base = {
    version: info.version || null,
    tools: info.tools || null,
    intents: info.intents || null,
    phrases: info.phrases || null,
    memory: info.memory || null,
    queue: info.queue || null,
    log_path: info.log_path || null,
    plan: info.plan || null,
    usage: info.usage || null,
    update: info.update || null,
    uptime_min: info.uptime_min || null,
    permissions: info.permissions || null,
    // 1.29.0: eshitish statistikasi (gate hisobot + tashxis). Seans ochilmagan bo'lsa null —
    // u holda "eshitish haqida o'lchov yo'q" deyiladi, taxmin emas.
    voice: info.voice || null,
    // 1.38.0: vosita ijrosi (7 kunlik hisob) va Electron qobiq holati.
    tool_stats: info.tool_stats || null,
    shell: info.shell || null,
  };

  if (what === 'version' || what === 'update') {
    const u = info.update;
    return {
      ok: true, what, version: base.version, update: u || null,
      note: u && u.version
        ? `Hozirgi versiya ${base.version}, saytda yangisi bor: ${u.version}. “Yangila” desangiz yuklab o‘rnataman.`
        : `Hozirgi versiya ${base.version}. ${u === null || u === undefined ? 'Yangilanish tekshiruvi hali o‘tmagan — “yangilanishni tekshir” desangiz tekshiraman.' : 'Yangi versiya yo‘q — eng oxirgisi o‘rnatilgan.'}`,
    };
  }
  if (what === 'usage') {
    const u = info.usage;
    if (!u) return { ok: false, note: 'Sarf hisobi serverdan kelmagan (internet yo‘q yoki akkaunt ulanmagan) — raqamni to‘qimayman.' };
    return { ok: true, what, usage: u, plan: base.plan,
      note: `Bugun ${u.today ?? '—'} so‘rov ishlatilgan${u.limit ? `, kunlik chegara ${u.limit}` : ''}${base.plan ? `, tarif: ${base.plan}` : ''}.` };
  }
  if (what === 'hearing' || what === 'voice') {
    const v = base.voice;
    if (!v) return { ok: false, what: 'hearing', note: 'Eshitish o‘lchovi hali yo‘q — mikrofon ochilmagan (seans boshlanmagan). Suhbat boshlangach ~10 soniyada o‘lchov yig‘iladi; taxmin bilan tashxis aytmayman.' };
    return { ok: true, what: 'hearing', voice: v,
      note: `Eshitish o‘lchovi: ${v.frames} kadr, ovozli ${v.voiced_pct}%, gate ${v.opens} marta ochilgan (majburan ${v.forced_opens}), kuchaytirish ${v.gain ?? 1}×, chegara ${v.thresh}. Tashxis: ${v.diagnosis}` };
  }
  if (what === 'tools') {
    // 1.38.0 — "qaysi ishlar yiqilyapti": ilova O'ZI yig'adigan 7 kunlik ijro hisobi.
    const t = base.tool_stats;
    if (!t) return { ok: false, what, note: 'Vosita statistikasi qatlami ulanmagan — raqam to‘qimayman.' };
    const ts = require('./toolstats');
    return { ok: true, what, tool_stats: t, note: ts.describe(t) };
  }
  if (what === 'learned') {
    const m = info.memory || {};
    return { ok: true, what, memory: m,
      note: `Xotiramda: ${m.facts || 0} fakt, ${m.people || 0} odam, ${m.commands || 0} doimiy buyruq, ${m.recipes || 0} o‘rganilgan ish, ${m.lexicon || 0} shaxsiy so‘z. “Nimani bilasan” deb so‘rasangiz ularni o‘qib beraman.` };
  }

  // self-check
  const problems = [];
  if (base.permissions && typeof base.permissions === 'object') {
    for (const [k, v] of Object.entries(base.permissions)) if (v === false) problems.push(`${k} ruxsati yo‘q`);
  }
  if (base.queue && base.queue > 5) problems.push(`navbatda ${base.queue} ta ish turibdi`);
  if (info.update && info.update.version) problems.push(`yangi versiya ${info.update.version} chiqqan`);
  if (!base.usage) problems.push('server bilan aloqa yo‘q (sarf hisobi kelmadi)');
  if (base.voice && base.voice.diagnosis && !/me'yorida|kam o'lchov/.test(base.voice.diagnosis)) problems.push(`eshitish: ${base.voice.diagnosis}`);
  // 1.38.0 — ko'p yiqilayotgan vosita bor-yo'qligi (7 kunlik hisobdan, taxmin emas)
  if (base.tool_stats && Array.isArray(base.tool_stats.failing)) {
    for (const t of base.tool_stats.failing) {
      if (t.fail >= 3) problems.push(`${t.tool} vositasi 7 kunda ${t.fail} marta yiqildi${t.lastError ? ` (oxirgisi: ${t.lastError})` : ''}`);
    }
  }
  // 1.38.0 — Electron qobig'i eskirgan (qobiq faqat TO'LIQ o'rnatishda yangilanadi)
  if (base.shell && base.shell.outdated) problems.push(`ilova qobig‘i eskirgan (Electron ${base.shell.electron}, kerak ≥ ${base.shell.min}) — saytdan to‘liq o‘rnatuvchini bir marta o‘rnatish kerak`);
  return {
    ok: true, what: 'all', ...base, problems,
    note: problems.length
      ? `Holat: versiya ${base.version}, ${base.tools} vosita, ${base.intents} niyat. Diqqat qilsa bo‘ladigan narsalar: ${problems.join('; ')}.`
      : `Holat yaxshi: versiya ${base.version}, ${base.tools} vosita, ${base.intents} niyat, ${base.memory ? base.memory.facts : 0} fakt xotirada, navbat bo‘sh, ruxsatlar joyida.`,
  };
}

module.exports = {
  accessSetting, fileManage, crashReports, icloudStatus, micLevel,
  officeDoc, pickColor, photoPlace, contactsExtra, appStatus,
  ACCESS, OFFICE, TYPE_GROUPS, REPORT_DIRS, typeGroup, colorName, readReportHead,
};
