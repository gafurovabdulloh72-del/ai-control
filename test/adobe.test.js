// Premiere Pro / After Effects through his own bridge panels.
//
// The panel cannot run here, so a stand-in plays its part: it rewrites the heartbeat, claims
// command files out of cmd/ and answers into res/, exactly as the real one does (verified
// against his bridge's own lib/bridge.js). That is enough to pin the protocol, the timeouts
// and — most importantly — what the assistant is told when the app simply is not open.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

let pass = 0, fail = 0;
const pending = [];
const t = (n, f) => { try { f(); console.log('  ok   ' + n); pass++; }
  catch (e) { console.log('  FAIL ' + n + '\n       ' + e.message); fail++; } };
const ta = (n, f) => pending.push(async () => {
  try { await f(); console.log('  ok   ' + n); pass++; }
  catch (e) { console.log('  FAIL ' + n + '\n       ' + e.message); fail++; }
});

const adobe = require('../lib/mac-adobe');
const actions = require('../lib/mac-actions');
const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');

console.log('\nadobe — Premiere va After Effects');

// ---------- a stand-in for his bridge panel ----------
function fakePanel({ answer, claim = true, beat = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-'));
  const dir = path.join(root, 'bridge-pr');
  fs.mkdirSync(path.join(dir, 'cmd'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'res'), { recursive: true });
  const writeBeat = (ts = Date.now()) => fs.writeFileSync(path.join(dir, 'heartbeat.json'),
    JSON.stringify({ ts, kind: 'panel', version: '1.2.1', hostReady: true, busy: false,
      project: 'yuksalish_6.prproj', comp: 'YUKSALISH 6' }));
  writeBeat(beat ? Date.now() : Date.now() - 600000);
  const timers = [];
  if (beat) timers.push(setInterval(() => writeBeat(), 1000));
  if (claim) {
    timers.push(setInterval(() => {
      let files = [];
      try { files = fs.readdirSync(path.join(dir, 'cmd')); } catch (_) { return; }
      for (const f of files) {
        if (!f.endsWith('.json')) continue;
        const p = path.join(dir, 'cmd', f);
        let cmd;
        try { cmd = JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { continue; }
        try { fs.unlinkSync(p); } catch (_) {}
        const out = answer ? answer(cmd) : { ok: true, result: { did: cmd.name || 'script', args: cmd.args } };
        if (out) setTimeout(() => {
          try { fs.writeFileSync(path.join(dir, 'res', cmd.id + '.json'), JSON.stringify(out)); } catch (_) {}
        }, 80);
      }
    }, 60));
  }
  adobe.setRoot(root);
  return {
    dir,
    seen: () => { try { return fs.readdirSync(path.join(dir, 'cmd')); } catch (_) { return []; } },
    left: () => { try { return fs.readdirSync(path.join(dir, 'res')); } catch (_) { return []; } },
    stop: () => { timers.forEach(clearInterval); adobe.setRoot(''); fs.rmSync(root, { recursive: true, force: true }); },
  };
}

// ---------- the tools exist and are reachable ----------

t('to‘rtta Adobe vositasi e’lon qilingan', () => {
  for (const n of ['adobe_status', 'adobe_commands', 'adobe_do', 'adobe_script']) {
    assert.ok(actions.BY_NAME[n], `${n} yo‘q`);
    assert.ok(actions.impl[n], `${n} bajarilmaydi`);
  }
});

t('erkin skript xavfli deb belgilangan, qolganlari yo‘q', () => {
  assert.ok(actions.isDanger('adobe_script'), 'ExtendScript xavfsiz deb belgilangan');
  for (const n of ['adobe_status', 'adobe_commands', 'adobe_do']) {
    assert.ok(!actions.isDanger(n), `${n} keraksiz tasdiq so‘raydi`);
  }
});

t('dastur nomi turlicha yozilsa ham tushunadi', () => {
  const s = (v) => actions.impl.adobe_status({ app: v }).app;
  for (const v of ['premiere', 'Premiere', 'Premiere Pro', 'pr', 'premier']) {
    assert.strictEqual(s(v), 'Premiere Pro', `"${v}" tushunilmadi`);
  }
  for (const v of ['ae', 'AE', 'after effects', 'After Effects']) {
    assert.strictEqual(s(v), 'After Effects', `"${v}" tushunilmadi`);
  }
  assert.throws(() => actions.impl.adobe_status({ app: 'photoshop' }), /premiere.*ae|ae.*premiere/i);
});

// ---------- the protocol ----------

ta('buyruq yuboriladi va javob qaytadi', async () => {
  const p = fakePanel();
  try {
    const r = await adobe.run('premiere', 'pr_add_text', { text: 'salom' });
    assert.deepStrictEqual(r, { did: 'pr_add_text', args: { text: 'salom' } });
  } finally { p.stop(); }
});

ta('ExtendScript ham o‘tadi', async () => {
  const p = fakePanel({ answer: (c) => ({ ok: true, result: { script: c.script } }) });
  try {
    const r = await adobe.script('premiere', 'app.project.activeSequence.name');
    assert.strictEqual(r.script, 'app.project.activeSequence.name');
  } finally { p.stop(); }
});

ta('buyruq fayli butun holda yoziladi (yarim o‘qilmaydi)', async () => {
  // The panel watches the folder, so a partially written file would be read as garbage.
  // The real bridge writes .tmp and renames; ours must too.
  const p = fakePanel({ claim: false });
  const seenTmp = [];
  const run = adobe.run('premiere', 'pr_status', {}, { timeoutMs: 2000 }).catch(() => {});
  for (let i = 0; i < 12; i++) {
    seenTmp.push(...p.seen().filter(f => f.endsWith('.tmp')));
    await new Promise(r => setTimeout(r, 25));
  }
  const names = p.seen();
  p.stop(); await run;
  assert.strictEqual(seenTmp.length, 0, '.tmp fayl cmd papkasida ko‘rindi');
  assert.ok(names.every(f => f.endsWith('.json')), 'cmd papkasida .json bo‘lmagan fayl bor');
});

ta('panel xatosi aniq matn bilan qaytadi', async () => {
  const p = fakePanel({ answer: () => ({ ok: false, error: 'sequence topilmadi' }) });
  try {
    await adobe.run('premiere', 'pr_add_text', {});
    assert.fail('xato qaytmadi');
  } catch (e) {
    assert.ok(/sequence topilmadi/.test(e.message), e.message);
  } finally { p.stop(); }
});

ta('javob fayli o‘qilgach qoldirilmaydi', async () => {
  const p = fakePanel();
  try {
    await adobe.run('premiere', 'pr_status');
    await new Promise(r => setTimeout(r, 100));
    assert.strictEqual(p.left().length, 0, 'res papkasida fayl qolib ketdi');
  } finally { p.stop(); }
});

// ---------- the case that actually matters ----------

ta('dastur yopiq bo‘lsa — o‘zi ochishga urinadi, qo‘lga topshirmaydi', async () => {
  // He asked for this explicitly: opening the app is part of the job, not a question.
  const p = fakePanel({ beat: false, claim: false });
  try {
    await adobe.run('premiere', 'pr_status', {}, { timeoutMs: 500 });
    assert.fail('yopiq dasturga buyruq ketdi');
  } catch (e) {
    // There is no Premiere in this container, so it must fail — but on the LAUNCH attempt,
    // never with "go and open it yourself".
    assert.ok(!/o‘zing .*och|qo‘lda oching.*qayta yubor/.test(e.message),
      'foydalanuvchidan ochishni so‘rayapti: ' + e.message);
    assert.ok(/ochilmadi|ishga tushmadi|panel|javob bermayapti|ocholmadim/.test(e.message), e.message);
  } finally { p.stop(); }
});

t('ochish qadamlari ketma-ketligi to‘g‘ri', () => {
  const srcTxt = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-adobe.js'), 'utf8');
  const i = srcTxt.indexOf('async function ensureReady');
  const body = srcTxt.slice(i, srcTxt.indexOf('\n}', i));
  assert.ok(body.indexOf('appRunning') < body.indexOf('launchApp'), 'ishlab turganini tekshirmay ochyapti');
  assert.ok(body.indexOf('launchApp') < body.indexOf('openPanel'), 'dasturni ochmay panel ochyapti');
  assert.ok(/waitAlive/.test(body), 'panel tayyor bo‘lishini kutmaydi');
});

t('qobiq yordamchisi buyruq yuboruvchi bilan to‘qnashmaydi', () => {
  // Both were called `run` and the second declaration silently replaced the first, so every
  // launch went through the command sender with app="open".
  const srcTxt = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-adobe.js'), 'utf8');
  assert.strictEqual((srcTxt.match(/^(?:async )?function run\(/gm) || []).length, 1, 'bitta run() bo‘lishi kerak');
  assert.ok(/^function sh\(/m.test(srcTxt), 'qobiq yordamchisi alohida nomlanmagan');
  assert.ok(!/await run\('open'/.test(srcTxt) && !/run\('osascript'/.test(srcTxt), 'eski nom qolib ketgan');
});

t('After Effects panelsiz ham ishlaydi, Premiere esa panel talab qiladi', () => {
  assert.strictEqual(adobe.APPS.ae.doScript, true, 'AE uchun DoScript yo‘li yopilgan');
  assert.strictEqual(adobe.APPS.premiere.doScript, false, 'Premiere uchun yo‘q imkoniyat yoqilgan');
  assert.strictEqual(adobe.APPS.premiere.panel, 'PR MCP Bridge');
  assert.strictEqual(adobe.APPS.ae.panel, 'AE MCP Bridge');
});

ta('panel buyruqni olmasa cheksiz kutilmaydi', async () => {
  const p = fakePanel({ claim: false });
  const t0 = Date.now();
  try {
    await adobe.run('premiere', 'pr_status', {}, { timeoutMs: 600 });
    assert.fail('javobsiz buyruq muvaffaqiyatli deb qaytdi');
  } catch (e) {
    assert.ok(Date.now() - t0 < 70000, 'juda uzoq kutdi');
  } finally { p.stop(); }
});

ta('vaqt tugaganda buyruq bekor qilinadi', async () => {
  // Otherwise it runs later, out of nowhere, against whatever is open then.
  const p = fakePanel({ answer: () => null });   // claims it, never answers
  try {
    await adobe.run('premiere', 'pr_status', {}, { timeoutMs: 400 });
    assert.fail('vaqt tugamadi');
  } catch (_) {
    const cancels = fs.readdirSync(path.join(p.dir, 'cancel'));
    assert.ok(cancels.length >= 1, 'bekor qilish belgisi qo‘yilmadi');
    assert.strictEqual(p.seen().length, 0, 'buyruq cmd papkasida qoldi');
  } finally { p.stop(); }
});

t('noto‘g‘ri prefiks boshqa dasturga ketmaydi', () => {
  // pr_* into After Effects would be a silent no-op at best.
  return adobe.run('premiere', 'ae_status').then(
    () => { throw new Error('ae_ buyrug‘i Premiere ga yuborildi'); },
    (e) => assert.ok(/pr_/.test(e.message), e.message));
});

ta('ochiq loyiha nomi holatda ko‘rinadi', async () => {
  const p = fakePanel();
  try {
    const st = adobe.status('premiere');
    assert.strictEqual(st.ok, true);
    assert.strictEqual(st.project, 'yuksalish_6.prproj');
    assert.ok(/yuksalish/.test(st.note), st.note);
  } finally { p.stop(); }
});

// ---------- what the model is told ----------

t('ko‘rsatma Premiere’ni ekran orqali emas, ko‘prik orqali boshqarishni aytadi', () => {
  const i = mainSrc.indexOf('function jarvisPromptBlock');
  const block = mainSrc.slice(i, mainSrc.indexOf('\n}', i));
  assert.ok(/adobe_do/.test(block), 'adobe_do eslatilmagan');
  assert.ok(/adobe_script/.test(block), 'ExtendScript yo‘li aytilmagan');
  assert.ok(/adobe_commands/.test(block), 'buyruqni qanday topish aytilmagan');
  assert.ok(/adobe_do o‘zi ochadi/.test(block), 'dastur yopiq bo‘lsa o‘zi ochishi aytilmagan');
  assert.ok(/adobe_open_project/.test(block), 'loyihani ochish yo‘li aytilmagan');
});

t('u eshitgan rad javoblari aniq taqiqlangan', () => {
  const i = mainSrc.indexOf('function jarvisPromptBlock');
  const block = mainSrc.slice(i, mainSrc.indexOf('\n}', i));
  for (const phrase of [
    'ruxsatim yo‘q',
    'o‘zingiz qilishingiz kerak',
    'fayllar bilan ishlashga moslashganman',
    'Qaysi ruxsatni berishni xohlaysiz',
    'Boshqa narsada yordam bera olamanmi',
  ]) {
    assert.ok(block.includes(phrase), `taqiqlanmagan: “${phrase}”`);
  }
  assert.ok(/check_permissions bilan O‘ZING tekshir/.test(block), 'ruxsatni o‘zi hal qilishi aytilmagan');
});

t('savol berish faqat haqiqiy noaniqlikda qoldirilgan', () => {
  const i = mainSrc.indexOf('function jarvisPromptBlock');
  const block = mainSrc.slice(i, mainSrc.indexOf('\n}', i));
  assert.ok(/faqat bitta holatda/.test(block), 'savol berish chegarasi yo‘q');
});


// ---------- the cut that failed, and why ----------

const recipes = require('../lib/adobe-recipes');
const TICKS = recipes.TICKS_PER_SECOND;

/** A stand-in for Premiere's DOM, enough to run the generated ExtendScript for real. */
function mockPremiere({ durationSec = 100, fps = 25, video = 2, audio = 3, razor = true } = {}) {
  const cuts = [];
  const track = (kind, i) => ({ numItems: 3, ...(razor ? { razor: (tc) => cuts.push(kind + (i + 1) + '@' + tc) } : {}) });
  const qseq = { name: 'SEQ', numVideoTracks: video, numAudioTracks: audio,
    getVideoTrackAt: (i) => track('V', i), getAudioTrackAt: (i) => track('A', i) };
  const app = { version: '26.3.0', enableQE() {}, project: { name: 'p.prproj', activeSequence: {
    name: 'SEQ', end: String(durationSec * TICKS),
    getSettings: () => ({ videoFrameRate: { seconds: 1 / fps } }),
    videoTracks: { numTracks: video }, audioTracks: { numTracks: audio } } } };
  return { app, qe: { project: { getActiveSequence: () => qseq } }, cuts };
}
const runJsx = (code, env) => new Function('app', 'qe', 'return ' + code + ';')(env.app, env.qe);

t('kesish vositasi bor — model kod yozishi shart emas', () => {
  for (const n of ['premiere_cut', 'premiere_clips', 'premiere_inspect']) {
    assert.ok(actions.BY_NAME[n], `${n} e’lon qilinmagan`);
    assert.ok(actions.impl[n], `${n} bajarilmaydi`);
  }
  assert.ok(!actions.isDanger('premiere_cut'), 'kesish uchun tasdiq so‘raydi');
});

t('10 ta bo‘lakka bo‘lish — aynan u so‘ragan ish', () => {
  const env = mockPremiere({ durationSec: 100, fps: 25, video: 2, audio: 3 });
  const out = JSON.parse(runJsx(recipes.splitIntoParts(10), env));
  assert.strictEqual(out.cutsMade, 9, '10 bo‘lak uchun 9 kesim kerak');
  assert.deepStrictEqual(out.at.slice(0, 3), ['00:00:10:00', '00:00:20:00', '00:00:30:00']);
  assert.strictEqual(env.cuts.length, 45, 'har bir trek kesilmadi');
  assert.deepStrictEqual(out.problems, []);
});

t('aniq vaqtlarda kesadi, noto‘g‘ri vaqtlarni tashlaydi', () => {
  const env = mockPremiere({ durationSec: 60, fps: 30, video: 1, audio: 1 });
  assert.deepStrictEqual(JSON.parse(runJsx(recipes.razorAt([5, 12.5, 30]), env)).at,
    ['00:00:05:00', '00:00:12:15', '00:00:30:00']);
  const env2 = mockPremiere({});
  assert.deepStrictEqual(JSON.parse(runJsx(recipes.razorAt([-5, 0, 10, NaN]), env2)).at, ['00:00:10:00']);
});

t('razor ishlamasa jimgina muvaffaqiyat deb aytmaydi', () => {
  const env = mockPremiere({ razor: false });
  const out = JSON.parse(runJsx(recipes.splitIntoParts(3), env));
  assert.strictEqual(out.cutsMade, 0);
  assert.ok(out.problems.length, 'muammo yashirildi');
});

t('QE yoki sequence bo‘lmasa — tushunarli xato', () => {
  const a = mockPremiere({}); delete a.app.enableQE;
  assert.throws(() => runJsx(recipes.splitIntoParts(2), a), /QE DOM yo/);
  const b = mockPremiere({}); b.app.project.activeSequence = null;
  assert.throws(() => runJsx(recipes.splitIntoParts(2), b), /sequence yo/);
});

t('kasr fps (29.97) da ham to‘g‘ri hisoblaydi', () => {
  const env = mockPremiere({ durationSec: 60, fps: 29.97, video: 1, audio: 0 });
  assert.strictEqual(JSON.parse(runJsx(recipes.splitIntoParts(4), env)).cutsMade, 3);
});

t('yo‘q metodga urinsa — nima qilish kerakligi aytiladi', () => {
  const src2 = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-adobe.js'), 'utf8');
  assert.ok(/PREMIERE_HINTS/.test(src2), 'maslahatlar yo‘q');
  assert.ok(/performRazorCut/.test(src2), 'aynan o‘sha xato qamrab olinmagan');
  assert.ok(/premiere_inspect bilan nima borligini ko‘r/.test(src2), 'umumiy yo‘l ko‘rsatilmagan');
});

t('ko‘rsatma Premiere skript haqiqatini aytadi', () => {
  assert.ok(/premiere_cut/.test(recipes.PREMIERE_NOTES), 'vosita eslatilmagan');
  assert.ok(/performRazorCut/.test(recipes.PREMIERE_NOTES), 'yo‘q metod ogohlantirilmagan');
  assert.ok(/enableQE/.test(recipes.PREMIERE_NOTES), 'to‘g‘ri yo‘l ko‘rsatilmagan');
  assert.ok(/254016000000/.test(recipes.PREMIERE_NOTES), 'tik haqida aytilmagan');
  assert.ok(/adobeRecipes\.PREMIERE_NOTES/.test(mainSrc), 'ko‘rsatmaga qo‘shilmagan');
});

(async () => {
  for (const run of pending) await run();
  console.log(`\n${pass} ok, ${fail} fail`);
  process.exitCode = fail ? 1 : 0;
})();
