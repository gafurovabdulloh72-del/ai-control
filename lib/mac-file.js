/* AI Suhbat — 1.23.0: HUJJAT, RASM, AUDIO-VIDEO va EKRAN VAQTI vositalari.
 *
 * NEGA: 777 ta kundalik iltimos skaneri (`test/eval/scan.js`) ko'rsatdi — "pdf'ni ikkiga bo'l",
 * "rasmni kichraytir", "videodan gif yasa", "bu faylni mp3 qil", "ekran vaqtimni ko'rsat"
 * kabi 100 ta iltimosning bir qismi uchun ilovada VOSITA yo'q edi. Model ularni ekrandan
 * taxmin bilan bajarishga urinardi (Preview'ni ochib menyuni ko'r bosish) yoki "imkonim yo'q"
 * derdi.
 *
 * MUHIM: bu moduldagi har bir yo'l EGASINING HAQIQIY MAC'IDA (macOS 27.2.1, M-seriya)
 * ishga tushirilib tekshirilgan — 1.21.1 saboqi: Linux'dagi soxta `osaArgs` AppleScript/JXA'ni
 * kompilyatsiya qilmaydi. O'lchangani:
 *   - JXA + Quartz/PDFKit: PDF yasash, sahifa soni, bo'lish, sahifa o'chirish, aylantirish,
 *     parol qo'yish/ochish, PDF -> PNG — HAMMASI ishladi.
 *   - sips: HEIC->PNG->JPEG, o'lcham o'zgartirish, sifat, o'lchamni o'qish — ishladi.
 *   - avconvert: Preset bilan o'lcham/format, `--start/--duration` bilan kesish,
 *     PresetAppleM4A bilan videodan ovozni ajratish — ishladi.
 *   - afconvert: m4a/aac/wav/caf — ishladi; **mp3 chiqarishni QO'LLAMAYDI** (`fmt?` xatosi).
 *   - JXA + CoreMedia/AVFoundation (import tartibi: CoreMedia AVFoundation'dan OLDIN,
 *     sinflar `NSClassFromString` orqali — `$.AVURLAsset` JXA'da ko'rinmaydi): davomiylik,
 *     o'lcham, fps, kadrni rasm qilib olish va **animatsion GIF** (ImageIO
 *     CGImageDestination) — ishladi, ffmpeg KERAK EMAS.
 *   - mdimport -d2 -t: Spotlight INDEKSIGA bog'liq emas (mdls yangi faylda `null` berardi).
 */
'use strict';

const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

/** Buyruqni ishga tushirish. `both` — stderr ham qaytadi (softwareupdate saboqi, 1.21.1). */
function run(cmd, args, { timeout = 60000, ignoreFail = false, both = false } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err && !ignoreFail) { err.message = `${err.message}\n${stderr || ''}`.slice(0, 600); return reject(err); }
      resolve(both ? `${String(stdout || '')}\n${String(stderr || '')}` : String(stdout || ''));
    });
  });
}

/** JXA skriptini argv bilan ishga tushirish (matn skript ICHIGA yozilmaydi — 1.15.0 saboqi). */
function jxa(body, args = [], timeout = 120000) {
  const file = path.join(os.tmpdir(), `ais-${Date.now()}-${Math.random().toString(36).slice(2)}.js`);
  fs.writeFileSync(file, body, 'utf8');
  return run('/usr/bin/osascript', ['-l', 'JavaScript', file, ...args.map(String)], { timeout })
    .then((out) => { try { fs.unlinkSync(file); } catch (_) {} return String(out).trim(); })
    .catch((e) => { try { fs.unlinkSync(file); } catch (_) {} throw e; });
}

/** JXA javobi JSON bo'lishi shart; bo'lmasa — HALOL xato (to'qilgan natija yo'q). */
async function jxaJson(body, args, timeout) {
  const out = await jxa(body, args, timeout);
  const i = out.indexOf('{');
  if (i < 0) throw new Error(`skript JSON qaytarmadi: ${out.slice(0, 200)}`);
  return JSON.parse(out.slice(i));
}

function hm(n) {
  const b = Number(n) || 0;
  if (b >= 1024 * 1024 * 1024) return `${(b / 1024 / 1024 / 1024).toFixed(2)} GB`;
  if (b >= 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`;
  if (b >= 1024) return `${(b / 1024).toFixed(0)} KB`;
  return `${b} B`;
}

function sizeOf(p) { try { return fs.statSync(p).size; } catch (_) { return 0; } }

/** "1,3-5" -> [0,2,3,4] (nol asosida). Bo'sh bo'lsa null. */
function parsePages(spec) {
  const s = String(spec || '').trim();
  if (!s) return null;
  const out = [];
  for (const part of s.split(/[,\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if (m) {
      const a = Number(m[1]); const b = Number(m[2]);
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out.push(i - 1);
    } else if (/^\d+$/.test(part)) out.push(Number(part) - 1);
  }
  // DIQQAT: "0" kabi noto'g'ri spec filtrdan keyin BO'SH massiv qoldiradi; bo'sh massiv esa
  // "0 ta sahifa" degan ma'noni beradi va amal jimgina hech narsa qilmaydi. Shuning uchun
  // bo'sh natija ham null — ya'ni "spec tushunilmadi" (1.23.0 testi shuni qo'riqlaydi).
  const uniq = [...new Set(out)].filter((n) => n >= 0);
  return uniq.length ? uniq : null;
}

function outPath(src, suffix, ext) {
  const dir = path.dirname(src);
  const base = path.basename(src, path.extname(src));
  return path.join(dir, `${base}${suffix}${ext || path.extname(src)}`);
}

// ---------------------------------------------------------------------------
// 1. PDF — JXA + PDFKit (haqiqiy Mac'da sinalgan)
// ---------------------------------------------------------------------------
const PDF_JS = `ObjC.import('Cocoa'); ObjC.import('Quartz');
function run(argv) {
  var act = argv[0], src = argv[1], arg2 = argv[2] || '', arg3 = argv[3] || '', arg4 = argv[4] || '';
  function load(p, pass) {
    var d = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(p));
    if (!d) return null;
    if (d.isLocked) { if (!pass || !d.unlockWithPassword(pass)) return 'LOCKED'; }
    return d;
  }
  var out = {};
  if (act === 'info') {
    var d = load(src, arg2); if (d === 'LOCKED') return JSON.stringify({locked: true});
    out.pages = Number(d.pageCount);
    var t = d.string; out.text_len = t && t.js ? t.js.length : 0;
    var p0 = d.pageAtIndex(0);
    if (p0) { var b = p0.boundsForBox(0); out.width = Math.round(b.size.width); out.height = Math.round(b.size.height); out.rotation = Number(p0.rotation); }
    return JSON.stringify(out);
  }
  if (act === 'text') {
    var d = load(src, arg2); if (d === 'LOCKED') return JSON.stringify({locked: true});
    var s = d.string; return JSON.stringify({pages: Number(d.pageCount), text: s && s.js ? s.js : ''});
  }
  if (act === 'split') {
    var d = load(src, arg2); if (d === 'LOCKED') return JSON.stringify({locked: true});
    var n = Number(d.pageCount), at = Math.max(1, Math.min(n - 1, parseInt(arg3 || String(Math.ceil(n / 2)), 10)));
    var files = [];
    [[0, at], [at, n]].forEach(function (r, k) {
      var part = $.PDFDocument.alloc.init, j = 0;
      for (var i = r[0]; i < r[1]; i++) { part.insertPageAtIndex(d.pageAtIndex(i), j); j++; }
      var f = arg4.replace('#', String(k + 1));
      if (part.writeToFile(f)) files.push(f);
    });
    return JSON.stringify({pages: n, at: at, files: files});
  }
  if (act === 'pick') {
    var d = load(src, arg2); if (d === 'LOCKED') return JSON.stringify({locked: true});
    var want = JSON.parse(arg3), part = $.PDFDocument.alloc.init, j = 0;
    want.forEach(function (i) { var pg = d.pageAtIndex(i); if (pg) { part.insertPageAtIndex(pg, j); j++; } });
    if (!j) return JSON.stringify({error: 'sahifa topilmadi'});
    return JSON.stringify({ok: part.writeToFile(arg4), pages: j, file: arg4});
  }
  if (act === 'drop') {
    var d = load(src, arg2); if (d === 'LOCKED') return JSON.stringify({locked: true});
    var want = JSON.parse(arg3).slice().sort(function (a, b) { return b - a; });
    var before = Number(d.pageCount), gone = 0;
    want.forEach(function (i) { if (i < Number(d.pageCount)) { d.removePageAtIndex(i); gone++; } });
    return JSON.stringify({ok: d.writeToFile(arg4), before: before, removed: gone, pages: Number(d.pageCount), file: arg4});
  }
  if (act === 'rotate') {
    var d = load(src, arg2); if (d === 'LOCKED') return JSON.stringify({locked: true});
    var deg = parseInt(arg3 || '90', 10), n = Number(d.pageCount);
    for (var i = 0; i < n; i++) { var pg = d.pageAtIndex(i); pg.setRotation(Number(pg.rotation) + deg); }
    return JSON.stringify({ok: d.writeToFile(arg4), pages: n, degrees: deg, file: arg4});
  }
  if (act === 'reorder') {
    var d = load(src, arg2); if (d === 'LOCKED') return JSON.stringify({locked: true});
    var order = JSON.parse(arg3), np = $.PDFDocument.alloc.init, j = 0;
    order.forEach(function (i) { var pg = d.pageAtIndex(i); if (pg) { np.insertPageAtIndex(pg, j); j++; } });
    if (j !== Number(d.pageCount)) return JSON.stringify({error: 'tartibda sahifalar soni mos emas: ' + j + ' / ' + Number(d.pageCount)});
    return JSON.stringify({ok: np.writeToFile(arg4), pages: j, file: arg4});
  }
  if (act === 'merge') {
    var list = JSON.parse(src), np = $.PDFDocument.alloc.init, j = 0, used = [];
    for (var k = 0; k < list.length; k++) {
      var d = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(list[k]));
      if (!d || d.isLocked) continue;
      var n = Number(d.pageCount);
      for (var i = 0; i < n; i++) { np.insertPageAtIndex(d.pageAtIndex(i), j); j++; }
      used.push(list[k]);
    }
    if (!j) return JSON.stringify({error: 'birorta ham PDF o\\'qilmadi'});
    return JSON.stringify({ok: np.writeToFile(arg4), pages: j, used: used, file: arg4});
  }
  if (act === 'lock') {
    var d = load(src, arg2); if (d === 'LOCKED') return JSON.stringify({locked: true});
    var o = $.NSMutableDictionary.alloc.init;
    o.setObjectForKey($(arg3), $.PDFDocumentOwnerPasswordOption);
    o.setObjectForKey($(arg3), $.PDFDocumentUserPasswordOption);
    return JSON.stringify({ok: d.writeToFileWithOptions(arg4, o), file: arg4});
  }
  if (act === 'unlock') {
    var d = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(src));
    if (!d) return JSON.stringify({error: 'PDF o\\'qilmadi'});
    if (d.isLocked && !d.unlockWithPassword(arg3)) return JSON.stringify({wrong_password: true});
    return JSON.stringify({ok: d.writeToFile(arg4), was_locked: true, file: arg4});
  }
  if (act === 'to_images') {
    var d = load(src, arg2); if (d === 'LOCKED') return JSON.stringify({locked: true});
    var n = Number(d.pageCount), files = [], side = parseInt(arg3 || '1400', 10);
    for (var i = 0; i < n && i < 50; i++) {
      var pg = d.pageAtIndex(i);
      var tiff = pg.thumbnailOfSizeForBox($.NSMakeSize(side, side), 0).TIFFRepresentation;
      var rep = $.NSBitmapImageRep.imageRepWithData(tiff);
      var png = rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $.NSDictionary.dictionary);
      var f = arg4.replace('#', String(i + 1));
      if (png.writeToFileAtomically(f, true)) files.push(f);
    }
    return JSON.stringify({pages: n, files: files});
  }
  if (act === 'from_images') {
    var list = JSON.parse(src), np = $.PDFDocument.alloc.init, j = 0;
    for (var k = 0; k < list.length; k++) {
      var im = $.NSImage.alloc.initWithContentsOfFile(list[k]);
      if (!im || !im.isValid) continue;
      np.insertPageAtIndex($.PDFPage.alloc.initWithImage(im), j); j++;
    }
    if (!j) return JSON.stringify({error: 'birorta rasm o\\'qilmadi'});
    return JSON.stringify({ok: np.writeToFile(arg4), pages: j, file: arg4});
  }
  return JSON.stringify({error: 'noma\\'lum amal: ' + act});
}`;

const PDF_ACTS = new Set(['info', 'text', 'split', 'pick', 'drop', 'rotate', 'reorder', 'merge',
  'lock', 'unlock', 'to_images', 'from_images']);

/**
 * PDF bilan ishlash. Natija HAR DOIM diskdan qayta o'qib tasdiqlanadi.
 * @param {{action:string, path?:string, paths?:string[], pages?:string, at?:number,
 *   password?:string, new_password?:string, degrees?:number, out?:string, order?:string}} a
 */
async function pdfAction(a = {}) {
  const act = String(a.action || 'info').toLowerCase();
  if (!PDF_ACTS.has(act)) {
    return { ok: false, note: `PDF amali noma'lum: ${act}. Bor amallar: ${[...PDF_ACTS].join(', ')}.` };
  }
  if (act === 'redact') return { ok: false, note: 'Matnni BERKITISH (redaction) bu vosita qila olmaydi.' };

  const list = Array.isArray(a.paths) ? a.paths.filter(Boolean) : [];
  const src = String(a.path || '');
  if (act === 'merge' || act === 'from_images') {
    if (list.length < 2) return { ok: false, note: `${act} uchun kamida ikki fayl kerak (paths).` };
    for (const f of list) if (!fs.existsSync(f)) return { ok: false, note: `Fayl yo'q: ${f} — yo'lni O'ZINGDAN TO'QIMA, avval search_files bilan top.` };
  } else {
    if (!src) return { ok: false, note: 'PDF yo\'li berilmadi (path).' };
    if (!fs.existsSync(src)) return { ok: false, note: `Fayl yo'q: ${src} — yo'lni O'ZINGDAN TO'QIMA, avval search_files bilan top.` };
    if (act !== 'from_images' && !/\.pdf$/i.test(src)) {
      return { ok: false, note: `Bu PDF emas: ${path.basename(src)}. Rasm bo'lsa — from_images bilan PDF yasa yoki ocr_image ishlat.` };
    }
  }

  const pages = parsePages(a.pages);
  const target = String(a.out || '');
  let outFile = target;
  if (!outFile) {
    if (act === 'split') outFile = outPath(src, '-qism#', '.pdf');
    else if (act === 'to_images') outFile = outPath(src, '-sahifa#', '.png');
    else if (act === 'merge') outFile = path.join(path.dirname(list[0]), 'birlashgan.pdf');
    else if (act === 'from_images') outFile = path.join(path.dirname(list[0]), 'rasmlar.pdf');
    else if (act === 'lock') outFile = outPath(src, '-parolli', '.pdf');
    else if (act === 'unlock') outFile = outPath(src, '-parolsiz', '.pdf');
    else if (act === 'pick') outFile = outPath(src, '-tanlangan', '.pdf');
    else if (act === 'drop') outFile = outPath(src, '-qisqargan', '.pdf');
    else if (act === 'rotate') outFile = outPath(src, '-aylantirilgan', '.pdf');
    else if (act === 'reorder') outFile = outPath(src, '-tartiblangan', '.pdf');
  }
  if ((act === 'pick' || act === 'drop') && !pages) {
    return { ok: false, note: `${act} uchun sahifa raqamlari kerak (pages, masalan "1,3-5").` };
  }
  if (act === 'lock' && !a.new_password) return { ok: false, note: 'Parol berilmadi (new_password). Parolni O\'ZINGDAN TO\'QIMA — egasidan so\'ra.' };
  if (act === 'unlock' && !a.password) return { ok: false, note: 'Joriy parol berilmadi (password). Parolni TAXMIN QILMA.' };

  const argv = [act,
    (act === 'merge' || act === 'from_images') ? JSON.stringify(list) : src,
    String(a.password || ''),
    act === 'pick' || act === 'drop' ? JSON.stringify(pages)
      : act === 'reorder' ? JSON.stringify(parsePages(a.order) || [])
        : act === 'rotate' ? String(a.degrees || 90)
          : act === 'lock' ? String(a.new_password || '')
            : act === 'unlock' ? String(a.password || '')
              : act === 'split' ? String(a.at || '')
                : act === 'to_images' ? String(a.side || 1400) : '',
    outFile];

  let r;
  try { r = await jxaJson(PDF_JS, argv, 180000); } catch (e) {
    return { ok: false, note: `PDF amali bajarilmadi: ${String(e.message).slice(0, 200)}. “Bajardim” DEMA.` };
  }
  if (r.locked) return { ok: false, locked: true, note: 'PDF parol bilan qulflangan. Parolni egasidan so\'ra (password), O\'ZINGDAN TO\'QIMA.' };
  if (r.wrong_password) return { ok: false, note: 'Parol to\'g\'ri kelmadi. Boshqa parolni TAXMIN QILMA — egasidan so\'ra.' };
  if (r.error) return { ok: false, note: `PDF: ${r.error}` };

  if (act === 'info') return { ok: true, pages: r.pages, width: r.width, height: r.height, rotation: r.rotation, has_text: r.text_len > 20, size: hm(sizeOf(src)) };
  if (act === 'text') {
    const t = String(r.text || '');
    return { ok: true, pages: r.pages, text: t.slice(0, 4000), truncated: t.length > 4000, empty: t.trim().length < 10,
      note: t.trim().length < 10 ? 'PDF ichida MATN yo\'q (skanerlangan rasm bo\'lishi mumkin) — ocr_image bilan o\'qib ko\'r. Mazmunini O\'ZINGDAN TO\'QIMA.' : undefined };
  }
  // Fayllar rostdan paydo bo'lganini QAYTA O'QIB tekshirish
  const made = (act === 'split' || act === 'to_images' ? (r.files || []) : [r.file || outFile])
    .filter((f) => f && fs.existsSync(f) && sizeOf(f) > 100);
  if (!made.length) return { ok: false, note: 'Fayl yozilmadi (diskda topilmadi) — “bajardim” DEMA. Yozish ruxsati bor papkani tanla.' };
  const res = { ok: true, files: made, count: made.length, size: hm(made.reduce((s, f) => s + sizeOf(f), 0)) };
  if (r.pages != null) res.pages = r.pages;
  if (r.removed != null) res.removed = r.removed;
  if (act === 'lock') res.note = 'Parol faylga yozildi. Parolni javobda QAYTARMA va eslatib qo\'y: parol yo\'qolsa faylni ochib bo\'lmaydi.';
  return res;
}

// ---------------------------------------------------------------------------
// 2. RASM — sips (macOS'ning o'zida bor, o'rnatish kerak emas)
// ---------------------------------------------------------------------------
const IMG_FORMATS = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', heic: 'heic', tiff: 'tiff', tif: 'tiff', gif: 'gif', bmp: 'bmp', pdf: 'pdf' };
const IMG_RE = /\.(png|jpe?g|heic|heif|tiff?|gif|bmp|webp)$/i;

/**
 * Rasm bilan ishlash: info, resize, convert, crop, rotate, compress, strip (metadata).
 * Bir nechta fayl berilsa — hammasiga bir xil amal (batch).
 */
async function imageAction(a = {}) {
  const act = String(a.action || 'info').toLowerCase();
  const list = (Array.isArray(a.paths) && a.paths.length ? a.paths : [a.path]).filter(Boolean).map(String);
  if (!list.length) return { ok: false, note: 'Rasm yo\'li berilmadi (path yoki paths).' };
  const missing = list.filter((f) => !fs.existsSync(f));
  if (missing.length) return { ok: false, note: `Fayl yo'q: ${missing.slice(0, 3).join(', ')} — yo'lni O'ZINGDAN TO'QIMA.` };
  const notImg = list.filter((f) => !IMG_RE.test(f));
  if (notImg.length) return { ok: false, note: `Bu rasm emas: ${notImg.slice(0, 3).map((f) => path.basename(f)).join(', ')}. PDF bo'lsa — pdf_action, video bo'lsa — media_convert.` };

  if (act === 'remove_bg') {
    return { ok: false, needs_user: true,
      note: 'Fonni olib tashlashni macOS buyruq qatorida qila olmaydi. Egasi: Finder\'da rasmni o\'ng tugma → Quick Actions → “Remove Background”, yoki Preview\'da ochib Markup. Men faylni ochib beray — “fonini olib tashladim” DEYILMAYDI.' };
  }
  if (act === 'enhance') {
    return { ok: false, needs_user: true,
      note: 'Rasmni “chiroyliroq qilish” uchun bu vositada filtr yo\'q (sips faqat o\'lcham/format/aylantirish). Photos yoki Preview → Tools → Adjust Color orqali qilinadi; sifatni kod bilan “yaxshilab” qo\'ydim DEMA.' };
  }

  const results = [];
  for (const src of list.slice(0, 40)) {
    const args = [];
    let out = String(a.out || '');
    const ext = path.extname(src);
    try {
      if (act === 'info') {
        const txt = await run('/usr/bin/sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', '-g', 'format', '-g', 'dpiWidth', src], { timeout: 20000, both: true });
        const g = (k) => (txt.match(new RegExp(k + ':\\s*([^\\s]+)')) || [])[1];
        results.push({ file: src, width: Number(g('pixelWidth')) || null, height: Number(g('pixelHeight')) || null, format: g('format') || null, size: hm(sizeOf(src)) });
        continue;
      }
      if (act === 'resize') {
        const w = Number(a.width) || 0; const h = Number(a.height) || 0;
        if (!w && !h) return { ok: false, note: 'O\'lcham berilmadi (width yoki height, piksel).' };
        if (w && h) args.push('--resampleHeightWidth', String(h), String(w));
        else if (w) args.push('--resampleWidth', String(w));
        else args.push('--resampleHeight', String(h));
        out = out || outPath(src, `-${w || ''}x${h || ''}`, ext);
      } else if (act === 'convert') {
        const f = IMG_FORMATS[String(a.format || '').toLowerCase().replace('.', '')];
        if (!f) return { ok: false, note: `Format noma'lum: ${a.format}. Bor formatlar: ${Object.keys(IMG_FORMATS).join(', ')}.` };
        args.push('-s', 'format', f);
        if (f === 'jpeg' && a.quality) args.push('-s', 'formatOptions', String(Math.max(1, Math.min(100, Number(a.quality) || 80))));
        out = out || outPath(src, '', `.${String(a.format).toLowerCase().replace('.', '')}`);
      } else if (act === 'rotate') {
        const d = ((Number(a.degrees) || 90) % 360 + 360) % 360;
        if (![90, 180, 270].includes(d)) return { ok: false, note: 'Aylantirish faqat 90, 180 yoki 270 darajaga.' };
        args.push('-r', String(d));
        out = out || outPath(src, `-${d}`, ext);
      } else if (act === 'crop') {
        const w = Number(a.width) || 0; const h = Number(a.height) || 0;
        if (!w || !h) return { ok: false, note: 'Qirqish uchun width va height kerak (piksel).' };
        args.push('-c', String(h), String(w));
        out = out || outPath(src, '-qirqilgan', ext);
      } else if (act === 'compress') {
        const q = Math.max(1, Math.min(100, Number(a.quality) || 60));
        args.push('-s', 'format', 'jpeg', '-s', 'formatOptions', String(q));
        out = out || outPath(src, '-siqilgan', '.jpg');
      } else if (act === 'strip') {
        args.push('-d', 'profile');
        out = out || outPath(src, '-tozalangan', ext);
      } else {
        return { ok: false, note: `Rasm amali noma'lum: ${act}. Bor amallar: info, resize, convert, crop, rotate, compress, strip.` };
      }
      await run('/usr/bin/sips', [...args, src, '--out', out], { timeout: 60000, both: true });
      if (!fs.existsSync(out) || sizeOf(out) < 50) { results.push({ file: src, ok: false, note: 'natija fayli yozilmadi' }); continue; }
      const g2 = await run('/usr/bin/sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', out], { timeout: 20000, both: true });
      const w2 = Number((g2.match(/pixelWidth:\s*(\d+)/) || [])[1]) || null;
      const h2 = Number((g2.match(/pixelHeight:\s*(\d+)/) || [])[1]) || null;
      results.push({ file: out, from: src, width: w2, height: h2, size: hm(sizeOf(out)), was: hm(sizeOf(src)) });
    } catch (e) {
      results.push({ file: src, ok: false, note: String(e.message).slice(0, 160) });
    }
  }
  const done = results.filter((r) => r.ok !== false);
  const res = { ok: done.length > 0, count: done.length, files: results, total: list.length };
  if (!done.length) res.note = 'Birorta rasm o\'zgartirilmadi — “bajardim” DEMA.';
  else if (done.length < list.length) res.note = `${list.length - done.length} fayl bajarilmadi — ularni “qildim” DEMA.`;
  if (act === 'strip') res.note = `${res.note || ''} Faqat rang profili olib tashlandi; EXIF/GPS teglarini sips butunlay o'chirmaydi — to'liq tozalash uchun exiftool kerak.`.trim();
  return res;
}

// ---------------------------------------------------------------------------
// 3. AUDIO-VIDEO — avconvert / afconvert / JXA AVFoundation (ffmpeg KERAK EMAS)
// ---------------------------------------------------------------------------
const AV_JS = `ObjC.import('Cocoa'); ObjC.import('CoreMedia'); ObjC.import('AVFoundation'); ObjC.import('ImageIO');
// DIQQAT: CoreMedia AVFoundation'dan OLDIN import qilinadi va sinflar NSClassFromString
// orqali olinadi — $.AVURLAsset JXA'da ko'rinmaydi (haqiqiy Mac'da o'lchangan).
var AVURLAsset = $.NSClassFromString('AVURLAsset');
var AVGen = $.NSClassFromString('AVAssetImageGenerator');
function asset(p) { return AVURLAsset.URLAssetWithURLOptions($.NSURL.fileURLWithPath(p), $()); }
function run(argv) {
  var act = argv[0], src = argv[1], out = argv[2] || '', n1 = parseFloat(argv[3] || '0'), n2 = parseFloat(argv[4] || '0');
  var a = asset(src);
  if (!a) return JSON.stringify({error: 'fayl o\\'qilmadi'});
  var dur = $.CMTimeGetSeconds(a.duration);
  if (act === 'info') {
    var o = {duration: dur};
    var vt = a.tracksWithMediaType('vide');
    // Buzuq yoki media bo'lmagan fayl: AVFoundation xato bermaydi, 0 qaytaradi.
    // Shuning uchun trek ham yo'q va davomiylik ham 0 bo'lsa — HALOL xato.
    if (!(dur > 0) && Number(vt.count) === 0 && Number(a.tracksWithMediaType('soun').count) === 0) {
      return JSON.stringify({error: 'bu fayl ichida video ham, audio ham yo\'q (buzuq yoki media emas)'});
    }
    if (Number(vt.count) > 0) { var t = vt.objectAtIndex(0); var s = t.naturalSize; o.width = Math.round(s.width); o.height = Math.round(s.height); o.fps = Math.round(Number(t.nominalFrameRate) * 100) / 100; }
    o.has_audio = Number(a.tracksWithMediaType('soun').count) > 0;
    o.has_video = Number(vt.count) > 0;
    return JSON.stringify(o);
  }
  var gen = AVGen.assetImageGeneratorWithAsset(a);
  gen.appliesPreferredTrackTransform = true;
  if (n2 > 0) gen.maximumSize = $.NSMakeSize(n2, n2);
  if (act === 'frame') {
    var cg = gen.copyCGImageAtTimeActualTimeError($.CMTimeMakeWithSeconds(Math.max(0, Math.min(dur - 0.05, n1)), 600), null, null);
    if (!cg) return JSON.stringify({error: 'kadr olinmadi'});
    var rep = $.NSBitmapImageRep.alloc.initWithCGImage(cg);
    var png = rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $.NSDictionary.dictionary);
    return JSON.stringify({ok: png.writeToFileAtomically(out, true), at: n1, file: out});
  }
  if (act === 'gif') {
    var from = parseFloat(argv[5] || '0'), len = parseFloat(argv[6] || '0') || Math.min(5, dur), fps = parseFloat(argv[7] || '8');
    var frames = Math.max(2, Math.min(60, Math.round(len * fps)));
    var dest = $.CGImageDestinationCreateWithURL($.NSURL.fileURLWithPath(out), $('com.compuserve.gif'), frames, $());
    if (!dest) return JSON.stringify({error: 'GIF fayli yaratilmadi'});
    $.CGImageDestinationSetProperties(dest, $.NSDictionary.dictionaryWithObjectForKey(
      $.NSDictionary.dictionaryWithObjectForKey($.NSNumber.numberWithInt(0), 'LoopCount'), 'GIFDictionary'));
    var fp = $.NSDictionary.dictionaryWithObjectForKey(
      $.NSDictionary.dictionaryWithObjectForKey($.NSNumber.numberWithDouble(1 / fps), 'DelayTime'), 'GIFDictionary');
    var got = 0;
    for (var i = 0; i < frames; i++) {
      var tt = from + (i * len) / frames;
      if (tt >= dur) break;
      var c = gen.copyCGImageAtTimeActualTimeError($.CMTimeMakeWithSeconds(tt, 600), null, null);
      if (c) { $.CGImageDestinationAddImage(dest, c, fp); got++; }
    }
    var fin = $.CGImageDestinationFinalize(dest);
    return JSON.stringify({ok: fin && got > 1, frames: got, fps: fps, file: out});
  }
  return JSON.stringify({error: 'noma\\'lum amal: ' + act});
}`;

const V_PRESETS = {
  '480': 'Preset640x480', '540': 'Preset960x540', '720': 'Preset1280x720',
  '1080': 'Preset1920x1080', '2160': 'Preset3840x2160', '4k': 'Preset3840x2160',
  best: 'PresetHighestQuality', hevc: 'PresetHEVCHighestQuality', m4a: 'PresetAppleM4A',
};
const A_FORMATS = { m4a: ['m4af', 'aac'], aac: ['m4af', 'aac'], wav: ['WAVE', 'LEI16'], caf: ['caff', 'LEI16'], aiff: ['AIFF', 'BEI16'] };

/** Fayl haqida: davomiylik, o'lcham, fps, ovoz izi bormi. mdimport Spotlight indeksiga bog'liq EMAS. */
async function mediaInfo(a = {}) {
  const src = String(a.path || '');
  if (!src) return { ok: false, note: 'Fayl yo\'li berilmadi.' };
  if (!fs.existsSync(src)) return { ok: false, note: `Fayl yo'q: ${src} — yo'lni O'ZINGDAN TO'QIMA.` };
  const isAudio = /\.(mp3|m4a|aac|wav|aiff?|caf|flac|ogg)$/i.test(src);
  try {
    const r = await jxaJson(AV_JS, ['info', src], 60000);
    if (r.error) throw new Error(r.error);
    return {
      ok: true, file: src, size: hm(sizeOf(src)),
      duration_sec: Math.round((Number(r.duration) || 0) * 100) / 100,
      duration: fmtDur(r.duration), width: r.width || null, height: r.height || null,
      fps: r.fps || null, has_audio: !!r.has_audio, has_video: !!r.has_video,
    };
  } catch (e) {
    // Zaxira: mdimport (indeksga bog'liq emas), audio uchun afinfo
    try {
      const txt = await run('/usr/bin/mdimport', ['-d2', '-t', src], { timeout: 30000, both: true });
      const g = (k) => Number((txt.match(new RegExp(k + '\\s*=\\s*([\\d.]+)')) || [])[1]) || null;
      const d = g('kMDItemDurationSeconds'); const w = g('kMDItemPixelWidth'); const h = g('kMDItemPixelHeight');
      if (d || w) return { ok: true, file: src, size: hm(sizeOf(src)), duration_sec: d, duration: fmtDur(d), width: w, height: h, source: 'mdimport' };
      if (isAudio) {
        const inf = await run('/usr/bin/afinfo', [src], { timeout: 20000, both: true });
        const dd = Number((inf.match(/estimated duration:\s*([\d.]+)/) || [])[1]) || null;
        if (dd) return { ok: true, file: src, size: hm(sizeOf(src)), duration_sec: dd, duration: fmtDur(dd), has_audio: true, source: 'afinfo' };
      }
    } catch (_) {}
    return { ok: false, note: `Fayl ma'lumoti o'qilmadi: ${String(e.message).slice(0, 150)}. Raqamni O'ZINGDAN TO'QIMA.` };
  }
}

function fmtDur(sec) {
  const s = Math.round(Number(sec) || 0);
  if (!s) return null;
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

/**
 * Audio-video aylantirish. ffmpeg BO'LMASA ham ishlaydi (avconvert/afconvert/AVFoundation),
 * lekin qila olmaydigan ishni ochiq aytadi (masalan mp3 chiqarish).
 */
async function mediaConvert(a = {}) {
  const act = String(a.action || '').toLowerCase();
  const src = String(a.path || '');
  if (!src) return { ok: false, note: 'Fayl yo\'li berilmadi (path).' };
  if (!fs.existsSync(src)) return { ok: false, note: `Fayl yo'q: ${src} — yo'lni O'ZINGDAN TO'QIMA.` };
  const hasFfmpeg = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg'].find((p) => fs.existsSync(p)) || '';

  if (act === 'frame' || act === 'gif') {
    const out = String(a.out || '') || outPath(src, act === 'gif' ? '' : `-kadr`, act === 'gif' ? '.gif' : '.png');
    let r;
    try {
      r = act === 'frame'
        ? await jxaJson(AV_JS, ['frame', src, out, String(a.at || 1), String(a.max_side || 0)], 120000)
        : await jxaJson(AV_JS, ['gif', src, out, '0', String(a.max_side || 480), String(a.start || 0), String(a.seconds || 0), String(a.fps || 8)], 300000);
    } catch (e) { return { ok: false, note: `${act} bajarilmadi: ${String(e.message).slice(0, 180)}. “Bajardim” DEMA.` }; }
    if (r.error) return { ok: false, note: `${act}: ${r.error}` };
    if (!fs.existsSync(out) || sizeOf(out) < 200) return { ok: false, note: 'Fayl yozilmadi (diskda yo\'q) — “bajardim” DEMA.' };
    return { ok: true, file: out, size: hm(sizeOf(out)), frames: r.frames, fps: r.fps, at: r.at };
  }

  if (act === 'audio' || act === 'extract_audio') {
    const out = String(a.out || '') || outPath(src, '', '.m4a');
    try { await run('/usr/bin/avconvert', ['-s', src, '-o', out, '-p', 'PresetAppleM4A'], { timeout: 600000, both: true }); } catch (e) {
      return { ok: false, note: `Ovozni ajratib bo'lmadi: ${String(e.message).slice(0, 160)}` };
    }
    if (!fs.existsSync(out) || sizeOf(out) < 500) return { ok: false, note: 'Ovoz fayli yozilmadi — “ajratdim” DEMA.' };
    return { ok: true, file: out, size: hm(sizeOf(out)), format: 'm4a',
      note: 'Ovoz m4a (AAC) bo‘ldi. MP3 uchun ffmpeg kerak — macOS’da mp3 kodlovchi yo‘q.' };
  }

  if (act === 'convert_audio') {
    const want = String(a.format || 'm4a').toLowerCase().replace('.', '');
    if (want === 'mp3') {
      if (!hasFfmpeg) {
        return { ok: false, needs_user: true,
          note: 'macOS mp3 FAYL YASAy olmaydi: afconvert mp3 chiqarishni qo\'llamaydi (o\'lchandi), ffmpeg ham o\'rnatilmagan. Variantlar: (1) m4a/AAC qilib beraman — deyarli hamma joyda ochiladi; (2) egasi `brew install ffmpeg` qilsa mp3 ham bo\'ladi. “mp3 qildim” DEMA.' };
      }
      const out = String(a.out || '') || outPath(src, '', '.mp3');
      try { await run(hasFfmpeg, ['-y', '-i', src, '-codec:a', 'libmp3lame', '-q:a', '2', out], { timeout: 900000, both: true }); } catch (e) {
        return { ok: false, note: `ffmpeg bajarmadi: ${String(e.message).slice(0, 160)}` };
      }
      return fs.existsSync(out) && sizeOf(out) > 500
        ? { ok: true, file: out, size: hm(sizeOf(out)), format: 'mp3', via: 'ffmpeg' }
        : { ok: false, note: 'mp3 yozilmadi — “qildim” DEMA.' };
    }
    const f = A_FORMATS[want];
    if (!f) return { ok: false, note: `Audio format qo'llanmaydi: ${want}. Bor: ${Object.keys(A_FORMATS).join(', ')} (mp3 uchun ffmpeg kerak).` };
    const out = String(a.out || '') || outPath(src, '', `.${want}`);
    try { await run('/usr/bin/afconvert', ['-f', f[0], '-d', f[1], src, out], { timeout: 600000, both: true }); } catch (e) {
      return { ok: false, note: `afconvert bajarmadi: ${String(e.message).slice(0, 160)}` };
    }
    return fs.existsSync(out) && sizeOf(out) > 300
      ? { ok: true, file: out, size: hm(sizeOf(out)), format: want }
      : { ok: false, note: 'Fayl yozilmadi — “aylantirdim” DEMA.' };
  }

  if (act === 'trim' || act === 'resize' || act === 'convert') {
    const info = await mediaInfo({ path: src });
    const preset = act === 'resize'
      ? (V_PRESETS[String(a.size || '720').toLowerCase()] || 'Preset1280x720')
      : (V_PRESETS[String(a.size || 'best').toLowerCase()] || 'PresetHighestQuality');
    const ext = act === 'convert' ? `.${String(a.format || 'm4v').toLowerCase().replace('.', '')}` : path.extname(src) || '.m4v';
    const out = String(a.out || '') || outPath(src, act === 'trim' ? '-kesilgan' : act === 'resize' ? `-${a.size || 720}` : '', ext);
    const args = ['-s', src, '-o', out, '-p', preset];
    if (act === 'trim') {
      const st = Number(a.start) || 0; const len = Number(a.seconds) || 0;
      if (!len) return { ok: false, note: 'Kesish uchun davomiylik kerak (seconds), boshlanish — start.' };
      args.push('--start', String(st), '--duration', String(len));
    }
    try { await run('/usr/bin/avconvert', args, { timeout: 1800000, both: true }); } catch (e) {
      return { ok: false, note: `avconvert bajarmadi: ${String(e.message).slice(0, 200)}. “Bajardim” DEMA.` };
    }
    if (!fs.existsSync(out) || sizeOf(out) < 1000) return { ok: false, note: 'Natija fayli yozilmadi — “bajardim” DEMA.' };
    const after = await mediaInfo({ path: out });
    return { ok: true, file: out, size: hm(sizeOf(out)), was: hm(sizeOf(src)), preset,
      duration: after.duration || null, width: after.width || null, height: after.height || null,
      source_duration: info.duration || null };
  }

  if (act === 'speed' || act === 'join' || act === 'split' || act === 'denoise' || act === 'subtitle' || act === 'burn_subtitle' || act === 'separate_stems') {
    const need = {
      speed: 'tezlikni o\'zgartirish', join: 'fayllarni birlashtirish', split: 'bir nechta bo\'lakka bo\'lish',
      denoise: 'shovqinni tozalash', subtitle: 'subtitr fayli yasash', burn_subtitle: 'subtitrni videoga yopish',
      separate_stems: 'ovoz va cholg\'uni ajratish',
    }[act];
    if (act === 'split') {
      return { ok: false, note: `Bo'laklarga bo'lish uchun har bo'lakni alohida \`trim\` bilan kes (start/seconds) — men o'zimdan necha bo'lak kerakligini TO'QIMAYMAN. Qancha bo'lak va qayerdan kesishni ayt.` };
    }
    if (hasFfmpeg && (act === 'speed' || act === 'join' || act === 'denoise')) {
      return { ok: false, note: `${need} uchun ffmpeg bor, lekin bu vositada hali ulanmagan. run_shell bilan ffmpeg buyrug'ini ishlatish mumkin (xavfli amal — avval tasdiqla).` };
    }
    return { ok: false, needs_user: true,
      note: `${need} — macOS'ning o'z buyruqlari bilan bo'lmaydi (avconvert/afconvert buni qo'llamaydi) va ffmpeg o'rnatilmagan. Egasi \`brew install ffmpeg\` qilsa mumkin. “Qildim” DEMA.` };
  }

  return { ok: false, note: `Amal noma'lum: ${act}. Bor amallar: info, frame, gif, audio (videodan ovoz), convert_audio, trim, resize, convert.` };
}

// ---------------------------------------------------------------------------
// 4. EKRAN VAQTI va DASTUR SARFI
// ---------------------------------------------------------------------------
/**
 * "Bugun qancha vaqt chrome'da o'tirdim", "eng ko'p ishlatgan dasturim".
 * Manba — macOS'ning Screen Time bazasi (knowledgeC.db). Unga To'liq Disk Ruxsati kerak;
 * bo'lmasa RAQAM TO'QILMAYDI, panelni ochish taklif qilinadi.
 */
async function screenTime(a = {}) {
  const db = path.join(os.homedir(), 'Library/Application Support/Knowledge/knowledgeC.db');
  const days = Math.max(1, Math.min(30, Number(a.days) || 1));
  if (!fs.existsSync(db)) {
    return { ok: false, needs_user: true,
      note: 'Screen Time bazasi topilmadi (knowledgeC.db). Ekran vaqtini System Settings → Screen Time\'da ko\'rish mumkin — open_settings_pane({pane:"screentime"}) bilan ochib beraman. Raqamni O\'ZIMDAN TO\'QIMAYMAN.' };
  }
  const sql = `SELECT ZOBJECT.ZVALUESTRING AS app, SUM(ZOBJECT.ZENDDATE - ZOBJECT.ZSTARTDATE) AS secs
    FROM ZOBJECT WHERE ZSTREAMNAME = '/app/inFocus'
      AND datetime(ZOBJECT.ZSTARTDATE + 978307200, 'unixepoch', 'localtime') > datetime('now','localtime','-${days} day')
    GROUP BY app ORDER BY secs DESC LIMIT 15;`;
  let txt = '';
  try { txt = await run('/usr/bin/sqlite3', ['-readonly', '-separator', '|', db, sql], { timeout: 30000 }); } catch (e) {
    const m = String(e.message || '');
    const perm = /authorization denied|unable to open database|not permitted/i.test(m);
    return { ok: false, needs_user: true,
      note: perm
        ? 'Screen Time bazasini o\'qishga ruxsat yo\'q: macOS buni To\'liq Disk Ruxsati (Full Disk Access) bilan beradi. Egasi: System Settings → Privacy & Security → Full Disk Access → “AI Suhbat”. Shu bo\'lmasa raqamni TO\'QIMAYMAN — Screen Time panelini ochib beraman.'
        : `Baza o'qilmadi: ${m.slice(0, 160)}. Raqamni O'ZIMDAN TO'QIMAYMAN.` };
  }
  const rows = txt.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const [app, secs] = l.split('|');
    return { app: String(app || '').split('.').pop(), bundle: app, minutes: Math.round((Number(secs) || 0) / 60) };
  }).filter((r) => r.minutes > 0);
  if (!rows.length) {
    return { ok: false, note: `Bazada shu ${days} kun uchun yozuv chiqmadi. “Hech narsa ishlatmagansiz” DEMA — ma'lumot yo'q, shuni ayt.` };
  }
  const total = rows.reduce((s, r) => s + r.minutes, 0);
  const want = String(a.app || '').trim().toLowerCase();
  const one = want ? rows.find((r) => (r.app || '').toLowerCase().includes(want) || (r.bundle || '').toLowerCase().includes(want)) : null;
  return {
    ok: true, days, total_minutes: total, total: fmtDur(total * 60),
    top: rows.slice(0, 10).map((r) => ({ app: r.app, minutes: r.minutes, time: fmtDur(r.minutes * 60) })),
    asked: want ? (one ? { app: one.app, minutes: one.minutes, time: fmtDur(one.minutes * 60) } : { app: a.app, minutes: 0, note: 'bu dastur ro\'yxatda yo\'q' }) : undefined,
    note: 'Manba — macOS Screen Time bazasi; faqat fokusda bo\'lgan vaqt hisoblanadi (fonda ishlagan vaqt kirmaydi).',
  };
}

module.exports = {
  pdfAction, imageAction, mediaConvert, mediaInfo, screenTime,
  // test uchun
  parsePages, outPath, hm, fmtDur, PDF_ACTS, V_PRESETS, A_FORMATS, IMG_FORMATS, jxa, jxaJson,
  PDF_JS, AV_JS,
};
