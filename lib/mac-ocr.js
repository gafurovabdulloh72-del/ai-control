// Reading text off the screen as a picture, through macOS's own Vision framework.
//
// Why this exists: lib/mac-ui.js reads a window through the accessibility tree, which is
// exact and cheap — when the app cooperates. Telegram Desktop, Figma, most Electron and all
// Qt apps expose almost nothing, so that path returns an empty window and the assistant
// looks blind in exactly the app he asked about. Vision reads whatever is on screen,
// regardless of how the app was built.
//
// Vision returns normalised coordinates (0..1, origin bottom-left), which is the useful
// part: they survive the retina/logical mismatch, so one multiplication by the logical
// screen size gives a coordinate that can be clicked. That makes "bosib ber, falonchi
// degan chatni" work without any guessing.
//
// It runs through JXA's Objective-C bridge rather than a compiled helper, so there is
// nothing to install and no Xcode dependency — but it means the script is written to a
// file and run, never interpolated into a shell string.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

// Two overlapping captures used to pick the same name, and the first one to finish deleted
// the other's file mid-read. Name every temp file uniquely.
function tmpTag() { return `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; }

function run(cmd, args, { timeout = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(String(stderr || err.message || '').trim().slice(0, 500) || 'OCR bajarilmadi'));
      resolve(String(stdout));
    });
  });
}

// Uzbek is not one of Vision's languages; English plus Russian and Turkish covers the
// Latin and Cyrillic he actually sees, and language correction is off so that Uzbek words
// are not "fixed" into English ones.
const LANGS = ['en-US', 'ru-RU', 'tr-TR'];

// osascript prints the value of a JXA file's LAST expression. A file that only defines a
// function prints nothing — the first version of this did exactly that and every OCR call
// came back empty. So the script is built per call with the image path baked in as a JSON
// literal (safe for any path), runs at top level, and ends with the result.
function buildScript(file) {
  return `ObjC.import('Vision');
ObjC.import('AppKit');
ObjC.import('Foundation');
var out = { lines: [], error: null };
try {
  var img = $.NSImage.alloc.initWithContentsOfFile(${JSON.stringify(file)});
  if (!img || !img.isValid) throw 'rasm ochilmadi';
  var rep = $.NSBitmapImageRep.imageRepWithData(img.TIFFRepresentation);
  if (!rep) throw 'rasm o\\'qilmadi';
  var handler = $.VNImageRequestHandler.alloc.initWithCGImageOptions(rep.CGImage, $());
  var req = $.VNRecognizeTextRequest.alloc.init;
  try { req.recognitionLevel = 0; } catch (e) {}
  try { req.usesLanguageCorrection = false; } catch (e) {}
  try { req.recognitionLanguages = ${JSON.stringify(LANGS)}; } catch (e) {}
  handler.performRequestsError($([req]), $());
  var res = req.results;
  var n = res ? res.count : 0;
  for (var i = 0; i < n; i++) {
    var o = res.objectAtIndex(i);
    var cands = o.topCandidates(1);
    if (!cands || cands.count === 0) continue;
    var c = cands.objectAtIndex(0);
    var txt = ObjC.unwrap(c.string);
    if (!txt) continue;
    var bb = o.boundingBox;
    out.lines.push({
      t: txt,
      c: Math.round(ObjC.unwrap(c.confidence) * 100) / 100,
      x: bb.origin.x, y: bb.origin.y, w: bb.size.width, h: bb.size.height
    });
  }
} catch (e) { out.error = String(e); }
JSON.stringify(out);`;
}

function ensureScript(imagePath) {
  const p = path.join(os.tmpdir(), `suhbat-ocr-${tmpTag()}.js`);
  fs.writeFileSync(p, buildScript(imagePath), 'utf8');
  return p;
}

/**
 * Read all text on screen (or in the front window) with a clickable coordinate per line.
 * @param {{screen:{width:number,height:number}, window?:boolean, minConfidence?:number}} opts
 */
/**
 * screencapture argumentlari.
 *
 * 1.18.0: `windowId` YOLG'IZ ham yetarli. Ilgari sharti `frontOnly && windowId` edi —
 * ya'ni "aynan shu dasturning oynasini o'qi" iltimosi jimgina BUTUN EKRAN rasmiga
 * aylanardi, eng oldinda esa ko'pincha AI Suhbat oynasi turardi: ilova o'z interfeysini
 * "Telegram xabarlari" deb o'qib berardi. `-o` — oyna soyasi olinmaydi (koordinata surilmaydi).
 */
function captureArgs({ windowId = null, frontOnly = false, out }) {
  const args = ['-x', '-t', 'png'];
  if (windowId) args.push('-o', '-l', String(windowId));
  else if (frontOnly) args.push('-o');
  args.push(out);
  return args;
}

/**
 * Vision'ning normallashgan koordinatasi (0..1, pastdan) → bosiladigan ekran nuqtasi.
 *
 * `box` berilsa koordinata OYNAGA nisbatan hisoblanadi: oyna rasmida 0.5 — oynaning
 * o'rtasi, ekranning emas. Buni hisobga olmasa `click` butunlay boshqa joyni bosadi.
 */
function mapLines(raw, { screen = {}, box = null, minConfidence = 0.3 } = {}) {
  const W = screen.width || 1512;
  const H = screen.height || 982;
  const bx = box && Number.isFinite(box.x) ? box.x : 0;
  const by = box && Number.isFinite(box.y) ? box.y : 0;
  const bw = box && Number.isFinite(box.w) && box.w > 0 ? box.w : W;
  const bh = box && Number.isFinite(box.h) && box.h > 0 ? box.h : H;
  return (Array.isArray(raw) ? raw : [])
    .filter(l => l && l.c >= minConfidence && String(l.t).trim())
    .map(l => ({
      text: String(l.t).trim(),
      x: Math.round(bx + (l.x + l.w / 2) * bw),
      y: Math.round(by + (1 - l.y - l.h / 2) * bh),
      confidence: l.c,
    }))
    // Reading order: top to bottom, then left to right. Vision returns them unordered,
    // and an out-of-order chat log is unreadable.
    .sort((a, b) => (Math.abs(a.y - b.y) > 12 ? a.y - b.y : a.x - b.x));
}

async function readScreen({ screen, window: frontOnly = false, minConfidence = 0.3, windowId = null, box = null } = {}) {
  const W = (screen && screen.width) || 1512;
  const H = (screen && screen.height) || 982;
  const shot = path.join(os.tmpdir(), `suhbat-ocr-${tmpTag()}.png`);
  // No -D: picking a display by index fails with "could not create image from display"
  // when that index is not valid, and plain screencapture already takes the main display.
  const args = captureArgs({ windowId, frontOnly, out: shot });
  await run('screencapture', args, { timeout: 25000 });

  const script = ensureScript(shot);
  let raw;
  try {
    raw = await run('osascript', ['-l', 'JavaScript', script], { timeout: 60000 });
  } finally {
    try { fs.unlinkSync(shot); } catch (_) {}
    try { fs.unlinkSync(script); } catch (_) {}
  }

  let parsed;
  try { parsed = JSON.parse(String(raw).trim()); }
  catch (_) {
    throw new Error(`OCR javobi tushunarsiz: ${String(raw).trim().slice(0, 160) || '(bo‘sh)'}`);
  }
  if (parsed.error) throw new Error(`OCR: ${parsed.error}`);

  // Normalised, origin bottom-left → screen points, origin top-left, centre of the line.
  const lines = mapLines(parsed.lines, { screen: { width: W, height: H }, box, minConfidence });
  return { lines, screen: { width: W, height: H }, box: box || null };
}

/**
 * Can this process read the screen at all?
 *
 * This is the permission check, and it is deliberately the capability itself rather than a
 * test of it. Everything cheaper was tried and failed on this Mac: CGPreflightScreenCapture-
 * Access is not in the JXA bridge (undefined), ObjC.deepUnwrap of CGWindowListCopyWindowInfo
 * returns nothing usable, and macOS 26 has no per-user TCC.db to read. Capturing the screen
 * and reading it is the one answer that cannot be wrong — if text comes back, the feature
 * works; if nothing does, the capture held only the wallpaper.
 *
 * The image never leaves the Mac and is deleted straight away.
 */
async function screenHasText({ maxWidth = 1512 } = {}) {
  const shot = path.join(os.tmpdir(), `suhbat-perm-${tmpTag()}.png`);
  try {
    try {
      await run('screencapture', ['-x', '-t', 'png', shot], { timeout: 25000 });
    } catch (e) {
      // Verified on his Mac: without the grant, macOS 26 does not hand back a wallpaper
      // picture, it refuses outright with this message. That makes the cheap check the
      // decisive one — no OCR needed to know the answer, and it comes back in ~40 ms.
      const m = String(e.message || '');
      if (/could not create image from display|not authorized|denied/i.test(m)) {
        return { count: 0, denied: true, error: null };
      }
      return { count: 0, error: m };
    }
    try { await run('sips', ['-Z', String(maxWidth), shot], { timeout: 20000 }); } catch (_) {}
    const script = ensureScript(shot);
    let raw;
    try { raw = await run('osascript', ['-l', 'JavaScript', script], { timeout: 60000 }); }
    finally { try { fs.unlinkSync(script); } catch (_) {} }
    const parsed = JSON.parse(String(raw).trim());
    if (parsed.error) return { count: 0, error: String(parsed.error) };
    const lines = (parsed.lines || []).map(l => String(l.t || '').trim()).filter(Boolean);
    return { count: lines.length, sample: lines.slice(0, 3) };
  } catch (e) {
    return { count: 0, error: e.message };
  } finally {
    try { fs.unlinkSync(shot); } catch (_) {}
  }
}

/** The same read, flattened to text — what to hand a model that just needs to read. */
function toText(lines, limit = 160) {
  return lines.slice(0, limit).map(l => l.text).join('\n');
}

/**
 * Find text on screen and return where to click it. Exact match wins, then
 * case-insensitive contains, then the longest word overlap — so a half-remembered name
 * ("Nasibullah" for "Nasibullah hoca") still lands.
 */
function find(lines, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  const norm = (s) => s.toLowerCase().replace(/[‘’'`]/g, "'").trim();
  const nq = norm(q);
  const scored = lines.map(l => {
    const n = norm(l.text);
    let score = 0;
    if (n === nq) score = 100;
    else if (n.includes(nq)) score = 80 - Math.min(20, n.length - nq.length);
    else {
      const qw = nq.split(/\s+/).filter(w => w.length > 2);
      const hit = qw.filter(w => n.includes(w)).length;
      if (hit) score = 30 * (hit / Math.max(1, qw.length));
    }
    return { ...l, score };
  }).filter(l => l.score > 0);
  scored.sort((a, b) => b.score - a.score || a.y - b.y);
  return scored.slice(0, 8);
}

async function available() {
  try {
    await run('osascript', ['-l', 'JavaScript', '-e',
      'ObjC.import("Vision"); typeof $.VNRecognizeTextRequest === "function" || typeof $.VNRecognizeTextRequest === "object" ? "ok" : "yo\'q"'],
      { timeout: 15000 });
    return true;
  } catch (_) { return false; }
}

/**
 * FAYLDAN matn o'qish (1.21.0) — rasm yoki skanerlangan PDF.
 *
 * Egasi "bu rasmdagi matnni yozib ber" deganda ilgari hech narsa qila olmasdi: OCR faqat
 * EKRANNI o'qiy olardi, ya'ni faylni ochib, ekranga chiqarib, keyin suratga olish kerak
 * edi (ko'p qadam, past sifat). Vision bir xil skript bilan faylni ham o'qiydi.
 */
async function readFile(file) {
  const full = String(file || '');
  if (!fs.existsSync(full)) return { ok: false, note: `Fayl yo'q: ${full}` };
  const script = ensureScript(full);
  let raw;
  try { raw = await run('osascript', ['-l', 'JavaScript', script], { timeout: 90000 }); }
  finally { try { fs.unlinkSync(script); } catch (_) {} }
  let parsed;
  try { parsed = JSON.parse(String(raw).trim()); }
  catch (_) { return { ok: false, note: `OCR javobi tushunarsiz: ${String(raw).trim().slice(0, 160) || '(bo\u2018sh)'}` }; }
  if (parsed.error) return { ok: false, note: `OCR: ${parsed.error}` };
  const lines = (parsed.lines || []).filter(l => (l.c == null || l.c >= 0.3)).map(l => String(l.t || '').trim()).filter(Boolean);
  if (!lines.length) return { ok: true, path: full, text: '', lines: 0, note: 'Rasmda matn topilmadi (qo\u2018lda yozilgan yoki juda past sifat bo\u2018lishi mumkin).' };
  return { ok: true, path: full, lines: lines.length, text: lines.join('\n').slice(0, 6000), truncated: lines.join('\n').length > 6000 };
}

module.exports = { readScreen, readFile, screenHasText, toText, find, available, buildScript, captureArgs, mapLines };
