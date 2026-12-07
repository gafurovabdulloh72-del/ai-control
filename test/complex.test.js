// Complex, multi-step jobs: the agent plans, verifies each step, reports once — and can say
// one line out loud in the middle of a long job (say_progress) instead of going silent.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const macActions = require('../lib/mac-actions');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const mainSrc = read('main.js');
const appSrc = read('renderer/app.js');
const enginesSrc = read('renderer/engines.js');

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); console.log('  ok   ' + name); pass++; }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + (e.message || e)); fail++; }
}
function block(src, startMarker, endMarker) {
  const i = src.indexOf(startMarker);
  assert.ok(i >= 0, `"${startMarker}" topilmadi`);
  const j = endMarker ? src.indexOf(endMarker, i + startMarker.length) : -1;
  return src.slice(i, j > 0 ? j : i + 20000);
}

(async () => {
  console.log('say_progress vositasi');
  await test('registered, usable on any platform, not dangerous', () => {
    const t = macActions.BY_NAME.say_progress;
    assert.ok(t, 'vosita yo‘q');
    assert.strictEqual(t.mac, false);
    assert.strictEqual(t.danger, false);
    assert.deepStrictEqual(t.parameters.required, ['text']);
    assert.ok(/3 qadam|20 soniya/.test(t.description), 'qachon ishlatish aytilmagan');
  });
  await test('hands the line to the host and returns it', async () => {
    const said = [];
    const r = await macActions.execute('say_progress', { text: '  Premiere   ochilyapti,\n bir daqiqa ' }, { sayProgress: (t) => said.push(t) });
    assert.deepStrictEqual(said, ['Premiere ochilyapti, bir daqiqa']);
    assert.strictEqual(r.said, 'Premiere ochilyapti, bir daqiqa');
  });
  await test('keeps a note short (one sentence, not a speech)', async () => {
    const r = await macActions.execute('say_progress', { text: 'a'.repeat(500) }, { sayProgress: () => {} });
    assert.strictEqual(r.said.length, 160);
  });
  await test('an empty note is an error, not a silent no-op', async () => {
    await assert.rejects(() => macActions.execute('say_progress', { text: '   ' }, {}), /bo‘sh/);
  });
  await test('works without a host hook (tests, autopilot)', async () => {
    const r = await macActions.execute('say_progress', { text: 'salom' }, {});
    assert.strictEqual(r.said, 'salom');
  });

  console.log('\nmain.js ulanishi');
  await test('runTool passes sayProgress that reaches the renderer as a spoken progress event', () => {
    const b = block(mainSrc, 'async function runTool', '\n}\n');
    assert.ok(/sayProgress:\s*\(text\)\s*=>\s*sendToRenderer\('hamdard:progress',\s*\{\s*text,\s*speak:\s*true\s*\}\)/.test(b), b);
  });
  await test('prompt: plan → do+verify → retry differently → progress note → one report', () => {
    const b = block(mainSrc, 'function jarvisPromptBlock', '\n}\n');
    assert.ok(/MURAKKAB ISH/.test(b), 'bo‘lim yo‘q');
    for (const key of ['REJA', 'BAJAR va TEKSHIR', 'XATO BO‘LSA', 'KINODAGIDEK', 'HISOBOT', 'BIR XABARDA BIR NECHA ISH']) {
      assert.ok(b.includes(key), key + ' qoidasi yo‘q');
    }
    assert.ok(/say_progress/.test(b), 'say_progress eslatilmagan');
    assert.ok(/Tekshirmasdan keyingi\s*'?\s*\+?\s*'?\s*qadamga o‘tma/.test(b.replace(/'\s*\+\s*'/g, '')), 'har qadamni tekshirish qoidasi yo‘q');
    assert.ok(/Boshidan boshlama/.test(b), 'xatodan keyin davom etish qoidasi yo‘q');
    assert.ok(/Rejani foydalanuvchiga o‘qib berma/.test(b), 'reja ovoz chiqarib aytilmasin');
  });
  await test('the complex-task rules sit in the shared block, so Live and autopilot get them too', () => {
    const b = block(mainSrc, 'function jarvisPromptBlock', '\n}\n');
    const i = b.indexOf('MURAKKAB ISH'), j = b.indexOf('if (s.jarvisAutonomy');
    assert.ok(i > 0 && j > i, 'rejimga bog‘liq qismdan oldin bo‘lishi kerak');
  });

  console.log('\nrenderer');
  await test('app.js speaks a progress note through the running session', () => {
    const b = block(appSrc, "api.on('hamdard:progress'", '});');
    assert.ok(/p\.speak/.test(b) && /session\.sayProgress\(p\.text\)/.test(b), b);
    assert.ok(/say_progress:/.test(appSrc), 'TOOL_LABEL yo‘q');
  });
  await test('claude-voice engine speaks the note and keeps it out of the transcript', () => {
    const b = block(enginesSrc, 'class BackupSession', '\n  }\n');
    const s = block(b, 'sayProgress(text)', '\n    }\n');
    assert.ok(/tts\.speak/.test(s) && /playMp3/.test(s), 'ovoz chiqarmaydi');
    assert.ok(!/pushTranscript/.test(s) && !/history\.push/.test(s), 'transcriptga tushmasligi kerak');
  });
  await test('the final reply waits for a note that is still playing', () => {
    const b = block(enginesSrc, 'class BackupSession', '\n  }\n');
    const sp = block(b, 'async speak(text, lang)', '\n    }\n');
    assert.ok(/await this\.note/.test(sp), 'javob eslatma ustiga chiqib ketadi');
  });
  await test('hybrid speaks the note via its Edge queue; pure Live only shows it', () => {
    const b = block(enginesSrc, 'class LiveSession', 'class BackupSession');
    const s = block(b, 'sayProgress(text)', '\n    }\n');
    assert.ok(/this\.o\.textOut/.test(s) && /enqueueTts\(t\)/.test(s), s);
  });

  console.log(`\n${pass} ok, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
