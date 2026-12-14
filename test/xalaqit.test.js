// 1.41.0 — XALAQIT BERMAY: sichqoncha ham kursorsiz (pid'ga), varaqlash fokussiz,
// ekran faqat e'lon qilinib olinadi. macOS chaqiruvlari YO'Q: mac-quiet funksiyalari
// soxtalashtiriladi va mac-ui qaysi yo'lni tanlagani tekshiriladi.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); console.log('  ok   ' + name); pass++; }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + (e && e.message)); fail++; }
}
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const quiet = require('../lib/mac-quiet');
const ui = require('../lib/mac-ui');
const actions = require('../lib/mac-actions');

// Asl funksiyalarni saqlab, har testdan keyin qaytaramiz.
const ORIG = { ...quiet };
function restore() { for (const k of Object.keys(ORIG)) quiet[k] = ORIG[k]; ui.setQuiet('auto', { idleNeeded: 20 }); }
function stubBase({ hashes = ['a', 'b'], wins = [{ id: 7, x: 100, y: 50, w: 800, h: 600 }] } = {}) {
  const log = [];
  let hi = 0;
  quiet.appPid = async () => 4242;
  quiet.launchQuiet = async () => ({ ok: true, pid: 4242 });
  quiet.windowsOf = async () => wins;
  quiet.windowBox = async () => wins[0];
  quiet.windowHash = async () => (hi < hashes.length ? hashes[hi++] : hashes[hashes.length - 1]);
  quiet.mouseToPid = async (o) => { log.push(['mouse', o]); return { ok: true }; };
  quiet.dragToPid = async (o) => { log.push(['drag', o]); return { ok: true }; };
  quiet.scrollToPid = async (o) => { log.push(['scroll', o]); return { ok: true }; };
  quiet.keyToPid = async (o) => { log.push(['key', o]); return { ok: true }; };
  quiet.takeover = async (app, fn, opts) => { log.push(['takeover', app, opts && opts.why]); return { allowed: true, result: { ok: true } }; };
  return log;
}

(async () => {
  console.log('\nSkriptlar: hodisa pid\'ga, kursor qimirlamaydi');
  await t('bosish skripti CGEventPostToPid ishlatadi, global CGEventPost emas', () => {
    const s = quiet.mouseScript({ pid: 99, windowId: 12, x: 10, y: 20 });
    assert.ok(/CGEventPostToPid\(pid, e\)/.test(s));
    assert.ok(!/CGEventPost\(0/.test(s), 'global post — kursor egasining qo‘lidan ketadi');
    assert.ok(/SetIntegerValueField\(e, 91, win\)/.test(s) && /SetIntegerValueField\(e, 92, win\)/.test(s), 'oyna raqami yozilmagan');
    assert.ok(!/CGWarp/.test(s), 'kursor siljitilmasligi kerak');
  });
  await t('ikki marta bosish — click state 1 va 2', () => {
    const s = quiet.mouseScript({ pid: 1, x: 1, y: 1, clicks: 2 });
    assert.ok(/i <= 2/.test(s));
  });
  await t('o‘ng tugma — 3/4 hodisalar, tugma 1', () => {
    const s = quiet.mouseScript({ pid: 1, x: 1, y: 1, button: 'RIGHT' });
    assert.ok(/post\(3, i\)/.test(s) && /post\(4, i\)/.test(s) && /p, 1\)/.test(s));
  });
  await t('tortish va g‘ildirak ham pid’ga', () => {
    const d = quiet.dragScript({ pid: 5, windowId: 3, x1: 0, y1: 0, x2: 50, y2: 50, steps: 4 });
    assert.ok(/CGEventPostToPid/.test(d) && !/CGEventPost\(0/.test(d) && /i <= 4/.test(d));
    const w = quiet.scrollScript({ pid: 5, windowId: 3, x: 10, y: 10, dy: -200 });
    assert.ok(/CGEventSetLocation/.test(w) && /CGEventPostToPid\(5, e\)/.test(w) && /-200/.test(w));
  });
  await t('JXA skriptlari natija ifodasi bilan tugaydi (11-bo‘lim qoidasi)', () => {
    for (const s of [quiet.mouseScript({ pid: 1, x: 1, y: 1 }), quiet.dragScript({ pid: 1, x1: 0, y1: 0, x2: 1, y2: 1 }),
      quiet.scrollScript({ pid: 1, x: 1, y: 1 })]) assert.ok(/"ok"\s*$/.test(s));
  });

  console.log('\nOynalar');
  await t('parseWindows va pickWindow — nuqta qaysi oynada', () => {
    const w = quiet.parseWindows('11,0,0,500,400\n12,600,0,300,300\nbad\n0,1,1,1,1\n');
    assert.equal(w.length, 2);
    assert.equal(quiet.pickWindow(w, 700, 100).id, 12);
    assert.equal(quiet.pickWindow(w, 5000, 5000).id, 11);
    assert.equal(quiet.pickWindow([], 1, 1), null);
  });

  console.log('\nEgasi to‘xtashini kutish');
  await t('to‘xtasa darhol', async () => {
    const r = await quiet.waitForPause({ pauseMs: 1500, maxWaitMs: 2000, _idle: async () => 3 });
    assert.equal(r.paused, true);
  });
  await t('to‘xtamasa vaqt tugaydi — ish osilib qolmaydi', async () => {
    const t0 = Date.now();
    const r = await quiet.waitForPause({ pauseMs: 1500, maxWaitMs: 200, pollMs: 50, _idle: async () => 0 });
    assert.equal(r.paused, false);
    assert.ok(Date.now() - t0 < 1500);
  });
  await t('ekranni olish: avval E’LON, keyin ish, finally’da joyiga qaytarish', () => {
    const src = read('lib/mac-quiet.js');
    const fn = src.slice(src.indexOf('async function takeover'));
    const body = fn.slice(0, fn.indexOf('\n}\n'));
    assert.ok(body.indexOf('ANNOUNCE(line)') < body.indexOf('await fn()'), 'e’lon ishdan keyin');
    assert.ok(/finally \{[\s\S]*set frontmost[\s\S]*warpMouse/.test(body), 'qaytarish finally ichida emas');
    assert.ok(/Ekranni bir lahzaga olaman/.test(body));
  });
  await t('main.js e’lonni ovozli yo‘lga ulaydi', () => {
    assert.ok(/setAnnouncer\(\(text\) => \{\s*sendToRenderer\('hamdard:progress', \{ text, speak: true \}\)/.test(read('main.js')));
  });

  console.log('\nBosish');
  await t('x,y + app → kursorsiz, oyna raqami bilan, tasdiqlangan', async () => {
    const log = stubBase();
    const r = await ui.click({ x: 150, y: 80, app: 'Telegram' });
    assert.equal(r.quiet, true); assert.equal(r.verified, true);
    const m = log.find(l => l[0] === 'mouse');
    assert.ok(m && m[1].pid === 4242 && m[1].windowId === 7 && m[1].x === 150);
    assert.ok(!log.some(l => l[0] === 'takeover'), 'ekran olinmasligi kerak edi');
    restore();
  });
  await t('in_window: rasmdagi nuqta oyna burchagiga qo‘shiladi', async () => {
    const log = stubBase();
    await ui.click({ x: 10, y: 20, app: 'Telegram', in_window: true });
    const m = log.find(l => l[0] === 'mouse');
    assert.deepEqual([m[1].x, m[1].y], [110, 70]);
    restore();
  });
  await t('dastur qabul qilmasa (rasm o‘zgarmadi) → ekran E’LON qilib olinadi', async () => {
    const log = stubBase({ hashes: ['same', 'same'] });
    const r = await ui.click({ x: 150, y: 80, app: 'Telegram' });
    assert.equal(r.quiet, false);
    const tk = log.find(l => l[0] === 'takeover');
    assert.ok(tk && tk[1] === 'Telegram' && /bosish/.test(tk[2]));
    restore();
  });
  await t('rasm olinmasa (bilmaymiz) — ekran olinmaydi, tekshirish so‘raladi', async () => {
    const log = stubBase({ hashes: [null] });
    const r = await ui.click({ x: 150, y: 80, app: 'Telegram' });
    assert.equal(r.quiet, true); assert.ok(!r.verified && /tekshir/.test(r.note));
    assert.ok(!log.some(l => l[0] === 'takeover'));
    restore();
  });
  await t('“hech qachon”: kursorsiz o‘tmasa ham ekran OLINMAYDI', async () => {
    const log = stubBase({ hashes: ['s', 's'] });
    ui.setQuiet('always');
    await assert.rejects(() => ui.click({ x: 1, y: 1, app: 'Telegram' }), /bosilmaydi/);
    assert.ok(!log.some(l => l[0] === 'takeover'));
    restore();
  });

  console.log('\nTortish');
  await t('drag + app → pid’ga', async () => {
    const log = stubBase();
    const r = await ui.drag({ from_x: 120, from_y: 60, to_x: 300, to_y: 60, app: 'Finder' });
    assert.equal(r.quiet, true);
    assert.ok(log.some(l => l[0] === 'drag' && l[1].x2 === 300 && l[1].windowId === 7));
    restore();
  });
  await t('drag app’siz (fon rejimida) → global kursor emas, e’lon qilingan olish', async () => {
    const log = stubBase();
    const r = await ui.drag({ from_x: 1, from_y: 1, to_x: 2, to_y: 2 });
    assert.ok(log.some(l => l[0] === 'takeover' && /tortish/.test(l[2])));
    assert.equal(r.quiet, false);
    restore();
  });

  console.log('\nVaraqlash');
  await t('app bilan → accessibility (klaviatura ham, sichqoncha ham yo‘q)', async () => {
    const log = stubBase();
    quiet.axScroll = async () => ({ ok: true, moved: true, before: 0.1, after: 0.3 });
    const r = await ui.scroll({ direction: 'down', app: 'Safari' });
    assert.equal(r.how, 'fon: accessibility');
    assert.ok(!log.some(l => l[0] === 'scroll' || l[0] === 'key'));
    restore();
  });
  await t('AX bo‘lmasa → g‘ildirak pid’ga, oyna o‘rtasida', async () => {
    const log = stubBase();
    quiet.axScroll = async () => { throw new Error('yo‘q'); };
    const r = await ui.scroll({ direction: 'down', amount: 3, app: 'Telegram' });
    const s = log.find(l => l[0] === 'scroll');
    assert.ok(s && s[1].x === 500 && s[1].y === 350 && s[1].dy === -120);
    assert.equal(r.quiet, true);
    restore();
  });
  await t('g‘ildirak ham o‘tmasa → Page Down tugmasi pid’ga', async () => {
    const log = stubBase({ hashes: ['x', 'x'] });
    quiet.axScroll = async () => { throw new Error('yo‘q'); };
    await ui.scroll({ direction: 'down', amount: 10, app: 'Telegram' });
    const k = log.filter(l => l[0] === 'key');
    assert.equal(k.length, 2); assert.equal(k[0][1].code, 121);
    restore();
  });
  await t('top — Home tugmasi', async () => {
    const log = stubBase();
    quiet.axScroll = async () => { throw new Error('yo‘q'); };
    await ui.scroll({ direction: 'top', app: 'Telegram' });
    assert.equal(log.find(l => l[0] === 'key')[1].code, 115);
    restore();
  });

  console.log('\nVosita va prompt');
  await t('click/scroll/drag sxemalarida app va in_window bor', () => {
    const T = Object.fromEntries(actions.TOOLS.map(x => [x.name, x]));
    assert.ok(T.click.parameters.properties.in_window);
    assert.ok(T.scroll.parameters.properties.app);
    assert.ok(T.drag.parameters.properties.app && T.drag.parameters.properties.in_window);
  });
  await t('prompt: SICHQONCHA HAM KURSORSIZ va ruxsat so‘ramaslik', () => {
    const m = read('main.js');
    assert.ok(/SICHQONCHA HAM KURSORSIZ/.test(m) && /EKRANNI OLISH/.test(m) && /Ruxsat SO‘RAMA/.test(m));
  });
  await t('oyna rasmi oyna eniga keltiriladi va click’ga yo‘l aytiladi', () => {
    const s = read('lib/mac-ui.js');
    assert.ok(/--resampleWidth/.test(s) && /in_window:true/.test(s));
  });

  console.log(`\n${pass} ok, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
