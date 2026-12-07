// lib/persist.js — ish yarim qolsa davom etish, lekin bekor/takror/chegarada to‘xtash.
// Yugurish: node test/persist.test.js
'use strict';
const assert = require('assert');
const { runUntilDone, continuationMessages } = require('../lib/persist');

let pass = 0, fail = 0;
async function ok(name, fn) { try { await fn(); pass++; } catch (e) { fail++; console.error('XATO: ' + name + '\n  ' + e.message); } }
const base = [{ role: 'user', content: 'premiereda videoni kes' }];
const step = (n, ok = true) => ({ name: n, ok, error: ok ? undefined : 'xato' });

(async () => {
  await ok('qadam chegarasiga yetsa davom etadi va oxirida tugaydi', async () => {
    const calls = [];
    const r = await runUntilDone({
      messages: base, goal: 'videoni kes',
      run: async (msgs, i) => {
        calls.push(msgs);
        if (i < 2) return { reply: `qism ${i}`, toolsUsed: [step('adobe_do')], truncated: true, stoppedEarly: 'qadam' };
        return { reply: 'tayyor', toolsUsed: [step('premiere_cut')], truncated: undefined };
      },
    });
    assert.strictEqual(r.reply, 'tayyor');
    assert.strictEqual(r.continues, 2);
    assert.strictEqual(r.toolsUsed.length, 3, 'barcha davra vositalari yig‘ilmadi');
    assert.strictEqual(calls.length, 3);
    // davom xabari: asl + assistant hisobot + user ko‘rsatma, rollar almashinib turadi
    const m = calls[1];
    assert.deepStrictEqual(m.map(x => x.role), ['user', 'assistant', 'user']);
    assert.ok(/DAVOM ETISH #1/.test(m[2].content) && /videoni kes/.test(m[2].content) && /adobe_do/.test(m[2].content));
  });

  await ok('vaqt chegarasi ham davom ettiriladi', async () => {
    let n = 0;
    const r = await runUntilDone({ messages: base, run: async () => (++n < 2 ? { reply: 'x', toolsUsed: [], truncated: true, stoppedEarly: 'vaqt' } : { reply: 'ok', toolsUsed: [] }) });
    assert.strictEqual(r.reply, 'ok'); assert.strictEqual(r.continues, 1);
  });

  await ok('foydalanuvchi bekor qilsa DAVOM ETMAYDI', async () => {
    let n = 0;
    const r = await runUntilDone({ messages: base, shouldStop: () => true, run: async () => { n++; return { reply: 'To‘xtatdim', toolsUsed: [], truncated: true, stoppedEarly: 'bekor' }; } });
    assert.strictEqual(n, 1); assert.strictEqual(r.continues, 0);
  });

  await ok('bekor holati stop belgisi bo‘lmasa ham davom etmaydi', async () => {
    let n = 0;
    await runUntilDone({ messages: base, run: async () => { n++; return { reply: 'x', toolsUsed: [], truncated: true, stoppedEarly: 'bekor' }; } });
    assert.strictEqual(n, 1);
  });

  await ok('qotib qolish (takror) DAVOM ETMAYDI — foydasiz urinish', async () => {
    let n = 0;
    const r = await runUntilDone({ messages: base, run: async () => { n++; return { reply: 'qotdi', toolsUsed: [], truncated: true, stoppedEarly: 'takror' }; } });
    assert.strictEqual(n, 1); assert.strictEqual(r.reply, 'qotdi');
  });

  await ok('davralar soni chegaralangan', async () => {
    let n = 0;
    const r = await runUntilDone({ messages: base, maxContinues: 3, run: async () => { n++; return { reply: 'x', toolsUsed: [], truncated: true, stoppedEarly: 'qadam' }; } });
    assert.strictEqual(n, 4); assert.strictEqual(r.gaveUp, 'davra'); assert.strictEqual(r.continues, 3);
  });

  await ok('umumiy vaqt chegaralangan', async () => {
    let t = 0, n = 0;
    const r = await runUntilDone({ messages: base, totalBudgetMs: 1000, now: () => t,
      run: async () => { n++; t += 600; return { reply: 'x', toolsUsed: [], truncated: true, stoppedEarly: 'vaqt' }; } });
    assert.ok(n <= 3, 'ko‘p davra: ' + n); assert.strictEqual(r.gaveUp, 'vaqt');
  });

  await ok('onContinue chaqiriladi, uning xatosi siklni buzmaydi', async () => {
    const seen = []; let n = 0;
    const r = await runUntilDone({ messages: base, onContinue: (i) => { seen.push(i); throw new Error('ui'); },
      run: async () => (++n < 3 ? { reply: 'x', toolsUsed: [], truncated: true, stoppedEarly: 'qadam' } : { reply: 'ok', toolsUsed: [] }) });
    assert.deepStrictEqual(seen, [1, 2]); assert.strictEqual(r.reply, 'ok');
  });

  await ok('continuationMessages: xato bergan vositalar tilga olinadi', () => {
    const m = continuationMessages(base, { reply: '', toolsUsed: [step('click', false), step('focus_app')] }, 'g', 2);
    assert.ok(/Xato bergan: click/.test(m[2].content) && /focus_app/.test(m[2].content));
    assert.strictEqual(m[1].content, 'Ishni davom ettiryapman.');
  });

  console.log(`persist: ${pass} o‘tdi, ${fail} yiqildi`);
  process.exit(fail ? 1 : 0);
})();
