'use strict';
// Tushunuvchi qatlamni HAQIQIY Gemini bilan baholash (tarmoq kerak, odatiy testlarga kirmaydi).
//   NODE_USE_ENV_PROXY=1 node test/eval/run.js [--model gemini-2.5-flash] [--cat joy,xabar] [--only 12] [--out natija.json]
// Har holat: gap + kontekst → understand() → kutilgan dastur/joy/harakat/kind bilan solishtiriladi.
const fs = require('fs');

// Konteynerdagi HTTPS proksi: Node‘ning o‘z `fetch`i `HTTPS_PROXY` ni O‘ZI O‘QIMAYDI —
// `NODE_USE_ENV_PROXY=1` kerak. Bo‘lmasa har so‘rov kalitsiz to‘g‘ridan-to‘g‘ri ketadi va 403
// “Permission denied on the service” qaytadi, ya’ni butun baholash “AI javob bermadi” bo‘lib
// chiqadi (bir marta shunday adashtirdi). Shuning uchun o‘zimizni shu muhit bilan QAYTA yuramiz.
if (!process.env.NODE_USE_ENV_PROXY && (process.env.HTTPS_PROXY || process.env.https_proxy)) {
  const { spawnSync } = require('child_process');
  const r = spawnSync(process.execPath, [__filename, ...process.argv.slice(2)],
    { stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1' } });
  process.exit(r.status == null ? 1 : r.status);
}
const u = require('../../lib/understand');
const { makeAsk } = require('./gemini-ask');
const { CASES, APPS, OPEN, FACTS, PEOPLE } = require('./corpus');

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > -1 ? process.argv[i + 1] : d; };
const model = arg('model', process.env.EVAL_MODEL || 'gemini-3.5-flash-lite');
const cats = arg('cat', '') ? arg('cat', '').split(',') : null;
const only = arg('only', '') ? arg('only', '').split(',').map(Number) : null;
const out = arg('out', '');
const CONC = Number(arg('conc', '4'));

const apps = APPS.map(n => ({ name: n, path: `/Applications/${n}.app` }));

function check(c, r) {
  const e = c.expect, fails = [];
  const kinds = [].concat(e.kind || []);
  if (r.skipped) {
    if (kinds.length && !kinds.some(k => k === 'chat' || k === 'question')) fails.push('tushunuvchi o‘tkazib yubordi (chat deb), lekin vazifa kutilgan edi');
    return fails;
  }
  const ai = r.ai;
  if (!ai) return ['AI javob bermadi: ' + (r.error || '?')];
  if (kinds.length && !kinds.includes(ai.kind)) fails.push(`kind=${ai.kind} (kutilgan ${kinds.join('|')})`);
  const app = (ai.app || '').toLowerCase();
  if (e.app && !app.includes(e.app.toLowerCase())) fails.push(`app="${ai.app}" (kutilgan ~${e.app})`);
  if (e.notApp) {
    if (app.includes(e.notApp.toLowerCase())) fails.push(`app="${ai.app}" bo‘lmasligi kerak edi`);
    if (ai.steps.some(s => s.toLowerCase().includes(e.notApp.toLowerCase())) && !ai.not_this.some(x => x.toLowerCase().includes(e.notApp.toLowerCase())) && e.notApp)
      fails.push(`reja ichida "${e.notApp}" bor`);
  }
  if (e.path) {
    const norm = (x) => x.toLowerCase().replace(/[-_]+/g, ' ');
    const flat = ai.place_path.map(norm);
    let from = 0;
    for (const tok of e.path) {
      const alts = tok.split('|').map(norm);                       // "sound|ovoz" — ikkalasi ham to‘g‘ri
      const j = flat.findIndex((x, i) => i >= from && alts.some(a => x.includes(a)));
      if (j < 0) { fails.push(`place_path=[${ai.place_path.join(' › ')}] da "${tok}" yo‘q (tartib bilan)`); break; }
      from = j + 1;
    }
  }
  if (e.action && !e.action.includes(ai.action)) fails.push(`action=${ai.action} (kutilgan ${e.action.join('|')})`);
  if (e.ask) { if (!ai.ask) fails.push('savol berishi kerak edi'); }
  else if (ai.ask && ai.confidence < 0.6) fails.push(`ortiqcha savol: "${ai.ask}" (ishonch ${ai.confidence})`);
  return fails;
}

async function runCase(c) {
  const history = (c.hist || []).map(([r, t]) => ({ role: r === 'm' ? 'model' : 'user', text: t }));
  const ctx = { apps, front: c.front || '', open: OPEN };
  const t0 = Date.now();
  const r = await u.understand({
    text: c.say, history, ctx, profile: { facts: FACTS.map(t => ({ text: t })), people: PEOPLE, lexicon: [] },
    ask: makeAsk(model), timeoutMs: 240000,
  });
  return { r, ms: Date.now() - t0 };
}

(async () => {
  const list = CASES.map((c, i) => ({ ...c, i })).filter(c => (!cats || cats.includes(c.cat)) && (!only || only.includes(c.i)));
  console.log(`Model: ${model} · ${list.length} holat · parallel ${CONC}`);
  const results = new Array(list.length);
  let next = 0, done = 0;
  await Promise.all(Array.from({ length: CONC }, async () => {
    while (next < list.length) {
      const k = next++;
      const c = list[k];
      try {
        const { r, ms } = await runCase(c);
        results[k] = { c, r, ms, fails: check(c, r) };
      } catch (e) { results[k] = { c, r: { error: e.message }, ms: 0, fails: ['xato: ' + e.message] }; }
      if (++done % 20 === 0) process.stdout.write(`  …${done}/${list.length}\n`);
    }
  }));

  const byCat = {};
  for (const x of results) {
    const b = (byCat[x.c.cat] = byCat[x.c.cat] || { n: 0, ok: 0 });
    b.n++; if (!x.fails.length) b.ok++;
  }
  const total = results.length, okAll = results.filter(x => !x.fails.length).length;
  console.log('\nToifalar bo‘yicha:');
  for (const [k, b] of Object.entries(byCat)) console.log(`  ${k.padEnd(9)} ${b.ok}/${b.n}  ${Math.round(100 * b.ok / b.n)}%`);
  const avg = Math.round(results.reduce((a, x) => a + x.ms, 0) / total);
  console.log(`\nUMUMIY: ${okAll}/${total} = ${Math.round(1000 * okAll / total) / 10}%   (o‘rtacha ${avg} ms)`);

  const bad = results.filter(x => x.fails.length);
  if (bad.length) {
    console.log('\nXATOLAR:');
    for (const x of bad) {
      const ai = x.r.ai;
      console.log(`#${x.c.i} [${x.c.cat}] ${JSON.stringify(x.c.say)}${x.c.front ? ` (front: ${x.c.front})` : ''}`);
      for (const f of x.fails) console.log('     ✗ ' + f);
      if (ai) console.log(`     → kind=${ai.kind} app="${ai.app}" path=[${ai.place_path.join(' › ')}] action=${ai.action} conf=${ai.confidence}${ai.ask ? ` ask="${ai.ask}"` : ''}`);
    }
  }
  if (out) fs.writeFileSync(out, JSON.stringify(results.map(x => ({ i: x.c.i, say: x.c.say, fails: x.fails, ai: x.r.ai })), null, 1));
  process.exit(okAll / total >= Number(arg('min', '0')) ? 0 : 1);
})();
