// IJRO STATISTIKASI QO'RIG'I — 1.38.0.
// Skaner tushunishni o'lchaydi; bu qatlam esa IJRONI sanaydi: qaysi vosita egasining
// Mac'ida necha marta yiqilgani. Bu test sof mantiqni (lib/toolstats.js), app_status
// 'tools' tarmog'ini va Electron qobiq ogohlantirishining self_check'ka tushishini qo'riqlaydi.
'use strict';
const assert = require('assert');
const ts = require('../lib/toolstats');
const { dayKey, daysAgoKey } = require('../lib/dates');
const msys2 = require('../lib/mac-sys2');

let n = 0, bad = 0;
async function ok(name, fn) {
  n++;
  try { await fn(); console.log(`ok ${n} - ${name}`); }
  catch (e) { bad++; console.log(`not ok ${n} - ${name}\n  ${e.message}`); }
}

(async () => {
  await ok('hisob: ok va fail alohida sanaladi, oxirgi xato saqlanadi', () => {
    const st = ts.make();
    ts.record(st, 'open_app', true);
    ts.record(st, 'open_app', false, 'ruxsat yo‘q');
    ts.record(st, 'open_app', false, 'oynasi topilmadi');
    ts.record(st, 'screenshot', true);
    const r = ts.report(st);
    assert.strictEqual(r.calls, 4);
    assert.strictEqual(r.fails, 2);
    assert.strictEqual(r.failing[0].tool, 'open_app');
    assert.strictEqual(r.failing[0].fail, 2);
    assert.ok(/oynasi topilmadi/.test(r.failing[0].lastError), 'oxirgi xato saqlanmadi');
  });

  await ok('7 kundan eski chelak o‘chadi, yangilari qoladi', () => {
    const st = ts.make();
    const old = new Date(Date.now() - 9 * 24 * 3600 * 1000);
    ts.record(st, 'drag', false, 'eski xato', old);
    assert.ok(st.days[dayKey(old)], 'eski kun yozilmadi');
    ts.record(st, 'drag', true);   // bugungi yozuv prune ham qiladi
    assert.ok(!st.days[dayKey(old)], '9 kunlik chelak o‘chmadi');
    assert.ok(st.days[dayKey()], 'bugungi chelak yo‘q');
    // chekka: 7-kun chegarasining o‘zi qoladi
    assert.ok(daysAgoKey(ts.KEEP_DAYS - 1) <= dayKey(), 'chegara hisobi buzilgan');
  });

  await ok('fromJSON buzuq faylni yiqitmaydi', () => {
    for (const raw of [null, 'x', 42, { days: 'x' }, { days: { 'bad-key': { a: {} } } }]) {
      const st = ts.fromJSON(raw);
      assert.ok(st && st.days, JSON.stringify(raw));
      ts.record(st, 'x', true);   // ishlashda davom etadi
    }
  });

  await ok('describe: bo‘sh hisob halol, xatolar o‘zbekcha sanaladi', () => {
    assert.ok(/yozilmagan/.test(ts.describe(ts.report(ts.make()))), 'bo‘sh hisob haqida noto‘g‘ri gap');
    const st = ts.make();
    ts.record(st, 'mail_send', false, 'Automation ruxsati yo‘q');
    const d = ts.describe(ts.report(st));
    assert.ok(/mail_send/.test(d) && /1 xato/.test(d), d);
  });

  await ok("app_status what:'tools' hisobotni beradi, qatlam ulanmagan bo‘lsa to‘qimaydi", async () => {
    const st = ts.make();
    ts.record(st, 'click', false, 'tugma topilmadi');
    const r = await msys2.appStatus({ what: 'tools', info: { tool_stats: ts.report(st) } });
    assert.ok(r.ok && /click/.test(r.note), JSON.stringify(r));
    const yoq = await msys2.appStatus({ what: 'tools', info: {} });
    assert.strictEqual(yoq.ok, false);
    assert.ok(/to‘qimayman|to'qimayman/.test(yoq.note), yoq.note);
  });

  await ok('self_check: ko‘p yiqilgan vosita va eskirgan qobiq muammolar ro‘yxatiga tushadi', async () => {
    const st = ts.make();
    for (let i = 0; i < 3; i++) ts.record(st, 'message_send', false, 'Automation ruxsati yo‘q');
    const r = await msys2.appStatus({ what: 'all', info: {
      version: '1.38.0', tools: 191,
      tool_stats: ts.report(st),
      shell: { electron: '38.2.0', min: 45, outdated: true },
    } });
    assert.ok(r.problems.some(p => /message_send/.test(p) && /3 marta/.test(p)), JSON.stringify(r.problems));
    assert.ok(r.problems.some(p => /qobig‘i eskirgan/.test(p)), JSON.stringify(r.problems));
  });

  await ok('main.js: runTool natijani statistikaga yozadi (noteTool ulangan)', () => {
    const src = require('fs').readFileSync(__dirname + '/../main.js', 'utf8');
    assert.ok(/noteTool\(name, !\(result && result\.ok === false\)/.test(src), 'muvaffaqiyat yo‘li ulanmagan');
    assert.ok(/noteTool\(name, false, e\.message\)/.test(src), 'xato yo‘li ulanmagan');
    assert.ok(/tool_stats: \(\(\) => \{ try \{ return toolstats\.report/.test(src), 'appInfo tool_stats bermaydi');
    assert.ok(/shellMin/.test(src) && /outdated: !!\(shellMin/.test(src), 'qobiq tekshiruvi appInfo da yo‘q');
  });

  console.log(`\n${bad ? 'FAILED' : 'ok'} — ${n - bad}/${n}`);
  process.exit(bad ? 1 : 0);
})();
