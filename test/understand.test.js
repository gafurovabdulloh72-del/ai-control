// Tushunuvchi qatlam, shaxsiy lug‘at va qurilma vositalari — tarmoqsiz, macOS’siz.
const assert = require('assert');
const u = require('../lib/understand');
const memory = require('../lib/memory');
const sys = require('../lib/mac-system');
const acts = require('../lib/mac-actions');

let pass = 0, fail = 0;
const queue = [];
function t(name, fn) { queue.push([name, fn]); }
async function run() {
  for (const [name, fn] of queue) {
    try { await fn(); console.log('  ok   ' + name); pass++; }
    catch (e) { console.log('  FAIL ' + name + '\n       ' + (e && e.message)); fail++; }
  }
}
const APPS = [{ name: 'Claude', path: '/Applications/Claude.app' }, { name: 'Telegram', path: '/Applications/Telegram.app' }, { name: 'Adobe Premiere Pro 2025', path: '/Applications/Adobe Premiere Pro 2025.app' }];

console.log('lib/understand.js — lokal qism');

t('“claude code bo‘limiga kirib ai control chatiga kirib ber” — Claude › Code › ai control, Telegram emas', () => {
  const h = u.localHints("claude code bo'limiga kirib ai control chatiga kirib ber", { apps: APPS });
  assert.strictEqual(h.app, 'Claude');
  assert.deepStrictEqual(h.path, ['Code', 'ai control']);
  assert.strictEqual(h.noMessenger, true);
  assert.ok(h.notes.some(n => /Telegram/.test(n)));
});

t('“takrorla / yana shu” — xotiradan oxirgi buyruqni oladi', () => {
  const A = [{ name: 'Telegram', path: '/Applications/Telegram.app' }];
  const commands = [{ id: 1, said: 'telegramni och', goal: 'Telegramni ochish', app: 'Telegram', at: Date.now() }];
  for (const say of ['takrorla', 'yana shu', "o'shani qaytar", 'yana']) {
    const h = u.localHints(say, { apps: A, commands });
    assert.ok(h.repeat && /Telegram/.test(h.repeat.goal), say + ' → ' + JSON.stringify(h.repeat));
    assert.strictEqual(h.app, 'Telegram');
  }
  // Uzun gap ichidagi “yana” — takror emas
  assert.ok(!u.localHints('yana bitta chat och', { apps: A, commands }).repeat);
  // Xotira bo‘sh bo‘lsa — xato bermaydi
  assert.ok(!u.localHints('takrorla', { apps: A, commands: [] }).repeat);
});

t('“Sanjarga yoz” — dastur aytilmasa, fakt/odatiy messenjerga bog‘lanadi', () => {
  const A = [{ name: 'Telegram', path: '/Applications/Telegram.app' }, { name: 'WhatsApp', path: '/Applications/WhatsApp.app' }];
  // Fakt Telegram deydi — WhatsApp ochiq bo‘lsa ham Telegram tanlanadi
  const h = u.localHints('sanjarga salom yozib yubor', { apps: A, open: ['WhatsApp'], facts: ['Abdulloh Telegramda mijozlar bilan yozishadi'] });
  assert.strictEqual(h.app, 'Telegram');
  assert.ok(h.notes.some(n => /Xabar yuborish/.test(n)));
  // Faktsiz — o‘rnatilgan odatiy messenjer
  assert.ok(['Telegram', 'WhatsApp'].includes(u.localHints('dilnozaga xabar yubor', { apps: A }).app));
  // Dastur aytilgan bo‘lsa taxmin ishlamaydi (aytilgani qoladi)
  assert.strictEqual(u.localHints('whatsappda azizga yoz', { apps: A, facts: ['Telegramda yozishadi'] }).app, 'WhatsApp');
  // Xabar bo‘lmagan buyruq — messenjerga sakramaydi
  assert.ok(!u.localHints('ovozni oshir', { apps: A }).app);
});

t('o‘z-o‘zini tuzatish: “X emas Y” — Y ni oladi, X ni tashlaydi', () => {
  const A = [{ name: 'Telegram', path: '/Applications/Telegram.app' }, { name: 'WhatsApp', path: '/Applications/WhatsApp.app' }];
  const h = u.localHints('telegramni emas whatsappni och', { apps: A });
  assert.strictEqual(h.app, 'WhatsApp');
  assert.ok(!h.mentioned.includes('Telegram'), 'Telegram tashlanishi kerak');
  assert.ok(h.notes.some(n => /Tuzatish/.test(n) && /WhatsApp/.test(n)));
  // Oddiy “emas” (dastur tuzatishi emas) — tutib qolmasin.
  const h2 = u.localHints('bu yaxshi emas, yaxshiroq qil', { apps: A });
  assert.ok(!h2.notes.some(n => /Tuzatish/.test(n)));
});

t('o‘rnatilgan dastur nomi qo‘shimchasi bilan topiladi (“telegramga”)', () => {
  const h = u.localHints('telegramga kirib sanjarga yoz', { apps: APPS });
  assert.ok(h.mentioned.includes('Telegram'));
  assert.strictEqual(h.noMessenger, false);
});

t('nutq tuzatishlari: “premyer och” → “premiere pro och”', () => {
  assert.strictEqual(u.normalizeSpeech('premyer och'), 'premiere pro och');
  assert.ok(/premiere pro/.test(u.normalizeSpeech('premier pr ni och')));
});

t('fixText: dastur nomi + shaxsiy lug‘at (qo‘shimcha saqlanadi) ekranda to‘g‘ri yoziladi', () => {
  const lex = [{ said: 'sardor', meant: 'Sardor' }];
  assert.ok(/whatsapp/.test(u.fixText('vatsapda yoz', {})), 'vatsap → whatsapp');
  assert.strictEqual(u.fixText('sardorga yoz', { lexicon: lex }), 'Sardorga yoz');
  assert.strictEqual(u.fixText('sardorlarni chaqir', { lexicon: lex }), 'Sardorlarni chaqir');
  // Juda qisqa stem boshqa so‘zga tegmasligi kerak.
  assert.strictEqual(u.fixText('alisher keldi', { lexicon: [{ said: 'al', meant: 'Al' }] }), 'alisher keldi');
});

t('fixText: yangi dastur nomlari (chrome/excel/tiktok/viber) tuzatiladi', () => {
  assert.ok(/chrome/.test(u.fixText('xromni och', {})), 'xrom → chrome');
  assert.ok(/excel/.test(u.fixText('ekselni och', {})), 'eksel → excel');
  assert.ok(/tiktok/.test(u.fixText('tik tok och', {})), 'tik tok → tiktok');
  assert.ok(/viber/.test(u.fixText('vayberga yoz', {})), 'vayber → viber');
});

t('fastLocal: qisqa xavfsiz buyruq AI‘ga bormaydi, xavfli/murakkabi boradi', async () => {
  let ai = 0; const ask = async () => { ai++; return { goal: 'x', confidence: 0.9, kind: 'task' }; };
  const ctx = { apps: APPS, front: '', open: [] };
  const simple = await u.understand({ text: 'ovozni pasaytir', ctx, ask, fastLocal: true });
  assert.strictEqual(simple.source, 'local-fast');
  ai = 0;
  const risky = await u.understand({ text: 'telegramda sanjarga yoz', ctx, ask, fastLocal: true });
  assert.strictEqual(risky.source, 'ai', 'xavfli (tasdiq) buyruq to‘liq tushunilishi kerak');
  assert.strictEqual(ai, 1);
});

t('oddiy salomlashuv vazifa emas, buyruq vazifa', () => {
  assert.strictEqual(u.isTaskLike('salom'), false);
  assert.strictEqual(u.isTaskLike('rahmat'), false);
  assert.strictEqual(u.isTaskLike('telegramni och'), true);
  assert.strictEqual(u.isTaskLike('ekranni qulfla'), true);
  assert.strictEqual(u.isTaskLike('spotify ni yoq'), true);
  // Og‘zaki, noaniq ishora — "do that thing" — ham ish deb qabul qilinishi kerak.
  assert.strictEqual(u.isTaskLike('anaqa qil'), true);
  assert.strictEqual(u.isTaskLike('haligini qil'), true);
  assert.strictEqual(u.isTaskLike('o‘sha narsani qil'), true);
});

t('“kloud kod ga kirib ai kontrol chatini och” — kontrol → control', () => {
  const h = u.localHints('kloud kod ga kirib ai kontrol chatini och', { apps: APPS });
  assert.ok(/ai control/.test(h.fixed), h.fixed);
  assert.strictEqual(h.app, 'Claude');
});

t('“ichida yangi chat och” (front=Claude) — oldindagi dastur, AI adashsa ham tuzatiladi', async () => {
  const h = u.localHints('ichida yangi chat och', { apps: APPS, front: 'Claude' });
  assert.strictEqual(h.frontRef, true);
  assert.strictEqual(h.app, 'Claude');
  const r = await u.understand({ text: 'ichida yangi chat och', ctx: { apps: APPS, front: 'Claude' }, ask: aiReply({ app: 'ChatGPT', place_path: ['yangi chat'] }) });
  assert.strictEqual(r.ai.app, 'Claude');
  // dastur aytilgan bo‘lsa front ishlatilmaydi
  assert.strictEqual(u.localHints('telegramda ichida yangi chat och', { apps: APPS, front: 'Claude' }).frontRef, false);
});

t('“chat”/“suhbat” so‘zi ChatGPT dasturiga aylanmaydi (ChatGPT o‘rnatilgan bo‘lsa ham)', () => {
  const A = [{ name: 'Claude', path: '/Applications/Claude.app' }, { name: 'ChatGPT', path: '/Applications/ChatGPT.app' }];
  const h = u.localHints('ichida yangi chat och', { apps: A, front: 'Claude' });
  assert.ok(!h.mentioned.includes('ChatGPT'), '“chat” ChatGPT emas: ' + JSON.stringify(h.mentioned));
  assert.strictEqual(h.app, 'Claude');
  // Haqiqiy “chatgpt” hamon topiladi
  assert.ok(u.localHints('chatgpt da yangi suhbat och', { apps: A }).mentioned.includes('ChatGPT'));
});

console.log('\nlib/understand.js — AI bilan (soxta ask)');

const aiReply = (o) => async () => Object.assign({
  kind: 'task', fixed: 'x', goal: 'Claude’da Code bo‘limidagi ai control chatini ochish', app: 'Claude',
  place_path: ['Code', 'ai control'], action: 'open', entities: [], steps: ['Claude’ni och', 'Code', 'ai control'],
  not_this: [], ask: '', confidence: 0.9, learn: [],
}, o);

t('AI javobi blokka aylanadi: Joy, Reja, EMAS Telegram', async () => {
  const r = await u.understand({ text: "claude code bo'limiga kirib ai control chatiga kirib ber", ctx: { apps: APPS }, ask: aiReply({}) });
  assert.strictEqual(r.source, 'ai');
  const b = u.renderBlock(r);
  assert.ok(/TUSHUNILGAN BUYRUQ/.test(b));
  assert.ok(/Joy: Claude › Code › ai control/.test(b), b);
  assert.ok(/EMAS: Telegram/.test(b), b);
  assert.ok(/Savol berma/.test(b));
});

t('AI kechiksa — lokal ishora bilan davom (taymaut), osilib qolmaydi', async () => {
  const t0 = Date.now();
  const r = await u.understand({ text: "claude code bo'limiga kirib ai control chatiga kirib ber", ctx: { apps: APPS },
    ask: () => new Promise(() => {}), timeoutMs: 80 });
  assert.ok(Date.now() - t0 < 1500);
  assert.strictEqual(r.source, 'local');
  assert.ok(r.error);
  const b = u.renderBlock(r);
  assert.ok(/Claude › Code › ai control/.test(b), b);
});

t('AI xato bersa (429) — lokal blok, istisno yo‘q', async () => {
  const r = await u.understand({ text: 'telegramda sanjarga salom yoz', ctx: { apps: APPS }, ask: async () => { throw new Error('429 quota'); } });
  assert.strictEqual(r.ai, null);
  assert.ok(/quota/.test(r.error));
});

t('chat va salomlashuv — blok bo‘sh (agentni chalg‘itmaydi)', async () => {
  const r1 = await u.understand({ text: 'salom', ctx: { apps: APPS }, ask: aiReply({}) });
  assert.strictEqual(u.renderBlock(r1), '');
  const r2 = await u.understand({ text: 'bugun ob-havo qanday bo‘ladi deb o‘ylaysan', ctx: { apps: APPS }, ask: aiReply({ kind: 'chat', app: '', place_path: [] }) });
  assert.strictEqual(u.renderBlock(r2), '');
});

t('tuzatish (correction) — blokda “tuzatdi” va lug‘atga o‘rganish ma’lumoti', async () => {
  const r = await u.understand({ text: 'yo‘q men premyer emas, premiere pro dedim', ctx: { apps: APPS },
    ask: aiReply({ kind: 'correction', app: 'Adobe Premiere Pro 2025', place_path: [], learn: [{ said: 'premyer', meant: 'Adobe Premiere Pro' }] }) });
  assert.strictEqual(r.ai.kind, 'correction');
  assert.deepStrictEqual(r.ai.learn, [{ said: 'premyer', meant: 'Adobe Premiere Pro' }]);
  assert.ok(/TUZATdi/.test(u.renderBlock(r)));
});

t('sanitize: buzuq maydonlar, noma’lum kind, ishonch chegaralari', () => {
  const s = u.sanitize({ kind: 'zzz', goal: 'g', confidence: 7, steps: 'x', not_this: null, learn: [{ said: 'a', meant: 'a' }] }, { fixed: 'f', path: [] });
  assert.strictEqual(s.kind, 'task');
  assert.strictEqual(s.confidence, 1);
  assert.deepStrictEqual(s.steps, []);
  assert.deepStrictEqual(s.learn, []);
  assert.strictEqual(s.fixed, 'f');
});

t('past ishonchli savol bloka kiradi, yuqori ishonchda “savol berma”', async () => {
  const r = await u.understand({ text: 'sanjarga yubor', ctx: { apps: APPS }, ask: aiReply({ confidence: 0.3, ask: 'Qaysi Sanjar?' }) });
  assert.ok(/Qaysi Sanjar\?/.test(u.renderBlock(r)));
});

console.log('\nlib/memory.js — shaxsiy lug‘at');

t('addLexicon: qo‘shadi, takror “said” ni yangilaydi, bir xil juftni rad etadi', () => {
  let m = memory.empty();
  m = memory.addLexicon(m, 'premyer', 'Premiere Pro');
  m = memory.addLexicon(m, 'Premyer', 'Adobe Premiere Pro');
  assert.strictEqual(m.lexicon.length, 1);
  assert.strictEqual(m.lexicon[0].meant, 'Adobe Premiere Pro');
  m = memory.addLexicon(m, 'abc', 'abc');
  assert.strictEqual(m.lexicon.length, 1);
});

t('lug‘at MAX_LEXICON dan oshmaydi', () => {
  let m = memory.empty();
  for (let i = 0; i < memory.MAX_LEXICON + 15; i++) m = memory.addLexicon(m, 'so' + i, 'ma' + i);
  assert.strictEqual(m.lexicon.length, memory.MAX_LEXICON);
  assert.strictEqual(m.lexicon[m.lexicon.length - 1].said, 'so' + (memory.MAX_LEXICON + 14));
});

t('mergeImport: boshqa qurilma lug‘ati qo‘shiladi, yangisi yutadi', () => {
  let a = memory.addLexicon(memory.empty(), 'fotoshop', 'Photoshop', '2026-01-01');
  let b = memory.addLexicon(memory.empty(), 'fotoshop', 'Adobe Photoshop 2025', '2026-02-01');
  b = memory.addLexicon(b, 'ae', 'After Effects', '2026-02-01');
  const m = memory.mergeImport(a, b);
  assert.strictEqual(m.lexicon.length, 2);
  assert.strictEqual(m.lexicon.find(l => l.said === 'fotoshop').meant, 'Adobe Photoshop 2025');
});

t('renderForPrompt: “U SHUNDAY ATAYDI” bo‘limi', () => {
  const m = memory.addLexicon(memory.empty(), 'premyer', 'Adobe Premiere Pro');
  const txt = memory.renderForPrompt(m);
  assert.ok(/U SHUNDAY ATAYDI/.test(txt) && /premyer/.test(txt), txt);
});

t('vocabHint lug‘at va ismlarni o‘z ichiga oladi', () => {
  const h = u.vocabHint({ apps: APPS, people: [{ name: 'Sanjar' }], lexicon: [{ said: 'premyer', meant: 'Premiere' }], userName: 'Abdulloh' });
  assert.ok(/Sanjar/.test(h) && /Claude/.test(h) && /Abdulloh/.test(h));
  // Lug‘atdan TO‘G‘RI shakl (meant) berilishi kerak — model nomni to‘g‘ri yozsin.
  assert.ok(/Premiere/.test(h), 'to‘g‘ri shakl (meant) hint‘da yo‘q');
  assert.ok(!/premyer/.test(h), 'xato shakl (said) hint‘ga tushib qolgan');
});

console.log('\nlib/understand.js — uyg‘otuvchi so‘z (wake)');

t('wakeMatch: “suhbat telegramni och” — hit, rest buyruq', () => {
  const r = u.wakeMatch('Suhbat, telegramni och');
  assert.strictEqual(r.hit, true);
  assert.strictEqual(r.rest, 'telegramni och');
});
t('wakeMatch: “hey suhbat” — ikkinchi so‘zda ham tushadi', () => {
  assert.strictEqual(u.wakeMatch('hey suhbat').hit, true);
  assert.strictEqual(u.wakeMatch('hey suhbat qalaysan').rest, 'qalaysan');
});
t('wakeMatch: oddiy gap — hit emas (uzun yoki so‘z boshida emas)', () => {
  assert.strictEqual(u.wakeMatch('bugun ob-havo qanaqa bo‘ladi ekan menimcha').hit, false);
  assert.strictEqual(u.wakeMatch('men bilan suhbat qilib o‘tir').hit, false);  // suhbat 3-so‘z
});
t('wakeMatch: STT biroz xato yozsa ham (suxbat/suhba)', () => {
  assert.strictEqual(u.wakeMatch('suxbat och').hit, true);
  assert.strictEqual(u.wakeMatch('suhba telegram').hit, true);
});

console.log('\nlib/memory.js — doimiy buyruqlar xotirasi');

t('addCommand: buyruqni yozadi, ketma-ket bir xilni takrorlamaydi', () => {
  let m = memory.empty();
  m = memory.addCommand(m, { said: 'premyerni och', goal: 'Premiere Pro dasturini ochish', app: 'Adobe Premiere Pro 2025' });
  m = memory.addCommand(m, { said: 'premyerni och', goal: 'Premiere Pro dasturini ochish', app: 'Adobe Premiere Pro 2025' });
  assert.strictEqual(m.commands.length, 1, 'ketma-ket bir xil ish takror yozilmasligi kerak');
  m = memory.addCommand(m, { said: 'telegramga yoz', goal: 'Telegramда Sanjarga xabar yozish', app: 'Telegram', place: ['Sanjar'] });
  assert.strictEqual(m.commands.length, 2);
  assert.strictEqual(m.commands[1].app, 'Telegram');
  assert.deepStrictEqual(m.commands[1].place, ['Sanjar']);
  // goal bo‘sh bo‘lsa — yozilmaydi
  m = memory.addCommand(m, { said: 'hmm', goal: '' });
  assert.strictEqual(m.commands.length, 2);
});

t('buyruqlar xotirasi MAX_COMMANDS dan oshmaydi', () => {
  let m = memory.empty();
  for (let i = 0; i < memory.MAX_COMMANDS + 10; i++) m = memory.addCommand(m, { goal: 'ish ' + i });
  assert.strictEqual(m.commands.length, memory.MAX_COMMANDS);
  assert.strictEqual(m.commands[m.commands.length - 1].goal, 'ish ' + (memory.MAX_COMMANDS + 9));
});

t('normalize eski xotirani buzmaydi va commands maydonini qo‘shadi', () => {
  const old = { version: 2, facts: [{ id: 'f1', text: 'ishi montajchi' }] };
  const m = memory.normalize(old);
  assert.ok(Array.isArray(m.commands) && m.commands.length === 0);
  assert.strictEqual(m.facts.length, 1);
});

t('mergeImport: buyruqlar birlashtiriladi (takrorsiz)', () => {
  let a = memory.addCommand(memory.empty(), { goal: 'A ishi', at: '2026-01-01T00:00:00Z' });
  let b = memory.addCommand(memory.empty(), { goal: 'B ishi', at: '2026-02-01T00:00:00Z' });
  b = memory.addCommand(b, { goal: 'A ishi', at: '2026-01-01T00:00:00Z' });  // a bilan bir xil
  const m = memory.mergeImport(a, b);
  assert.strictEqual(m.commands.length, 2, 'bir xil (at+goal) ikki marta tushmasligi kerak');
});

t('buildPrompt: oxirgi buyruqlar prompt‘ga tushadi (ishoralar uchun)', () => {
  const m = memory.addCommand(memory.empty(), { goal: 'videoni Premiere’da kesish', app: 'Adobe Premiere Pro 2025' });
  const prompt = u.buildPrompt({
    text: 'anaqa qil', history: [], ctx: { apps: APPS },
    hints: u.localHints('anaqa qil', { apps: APPS }),
    profile: { facts: [], people: [], lexicon: [], commands: m.commands },
  });
  assert.ok(/OXIRGI BUYRUQLAR/.test(prompt), 'oxirgi buyruqlar sarlavhasi yo‘q');
  assert.ok(/videoni Premiere’da kesish/.test(prompt), 'buyruq matni prompt‘da yo‘q');
});

console.log('\nlib/mac-system.js — qurilma vositalari (sof qismlar)');

t('parseBattery: zaryadlanmoqda / batareya', () => {
  const a = sys.parseBattery("Now drawing from 'AC Power'\n -InternalBattery-0 (id=1)\t57%; charging; 1:20 remaining present: true");
  assert.deepStrictEqual([a.percent, a.charging, a.source], [57, true, 'tarmoq']);
  const b = sys.parseBattery("Now drawing from 'Battery Power'\n -InternalBattery-0\t23%; discharging; 2:05 remaining present: true");
  assert.deepStrictEqual([b.percent, b.charging, b.source, b.remaining], [23, false, 'batareya', '2:05']);
  assert.strictEqual(sys.parseBattery("Now drawing from 'AC Power'").present, false);
});

t('parseDisk va parseWifi', () => {
  const d = sys.parseDisk('Filesystem 1024-blocks Used Available Capacity Mounted\n/dev/disk3s1 976490576 600000000 300000000 67% /');
  assert.ok(d.totalGB > 900 && d.freeGB > 300 && d.usedPercent > 60, JSON.stringify(d));
  assert.strictEqual(sys.parseDisk(''), null);
  assert.deepStrictEqual(sys.parseWifi('Current Wi-Fi Network: Uy'), { connected: true, name: 'Uy' });
  assert.strictEqual(sys.parseWifi('You are not associated with an AirPort network.').connected, false);
});

t('layoutBounds: yonma-yon, grid, uchlik, bitta oyna — ekrandan chiqmaydi', () => {
  const S = [0, 25, 1440, 900];
  const lr = sys.layoutBounds('left-right', 2, S);
  assert.deepStrictEqual(lr[0], { l: 0, t: 25, r: 720, b: 900 });
  assert.deepStrictEqual(lr[1], { l: 720, t: 25, r: 1440, b: 900 });
  const g = sys.layoutBounds('grid', 4, S);
  assert.strictEqual(g.length, 4);
  assert.deepStrictEqual(g[3], { l: 720, t: Math.round(25 + 437.5), r: 1440, b: 900 });
  const th = sys.layoutBounds('thirds', 3, S);
  assert.strictEqual(th[2].r, 1440);
  for (const lay of ['full', 'center', 'left', 'right', 'top', 'bottom', 'top-bottom', 'grid', 'thirds', 'left-right', 'zzz']) {
    for (const n of [1, 2, 3, 5]) {
      for (const b of sys.layoutBounds(lay, n, S)) {
        assert.ok(b.l >= 0 && b.t >= 25 && b.r <= 1440 && b.b <= 900 && b.r > b.l && b.b > b.t, `${lay}/${n}: ${JSON.stringify(b)}`);
      }
    }
  }
});

t('buferxona tarixi: takror qo‘shilmaydi, eng yangisi oldinda, 20 tadan oshmaydi', () => {
  sys._clip.items.length = 0; sys._clip.last = null;
  assert.strictEqual(sys.clipPush('bir'), true);
  assert.strictEqual(sys.clipPush('bir'), false);
  assert.strictEqual(sys.clipPush('  '), false);
  sys.clipPush('ikki'); sys.clipPush('bir');
  assert.deepStrictEqual(sys._clip.items.map(x => x.text), ['bir', 'ikki']);
  for (let i = 0; i < 30; i++) sys.clipPush('n' + i);
  assert.strictEqual(sys._clip.items.length, 20);
});

console.log('\nlib/mac-actions.js — yangi vositalar ro‘yxatda');

const NEW = ['system_status', 'set_volume', 'set_brightness', 'set_appearance', 'lock_screen', 'sleep_mac', 'arrange_windows', 'run_shortcut', 'list_shortcuts', 'open_with', 'clipboard_history', 'remember_phrase'];

t('har yangi vosita TOOLS va impl da bor, ta’rifi to‘g‘ri', () => {
  for (const n of NEW) {
    assert.ok(acts.BY_NAME[n], n + ' TOOLS da yo‘q');
    assert.strictEqual(typeof acts.impl[n], 'function', n + ' impl yo‘q');
    assert.ok(acts.BY_NAME[n].description.length > 15 && acts.BY_NAME[n].parameters.type === 'OBJECT');
  }
  assert.strictEqual(acts.isDanger('sleep_mac'), true);
  assert.strictEqual(acts.isDanger('lock_screen'), false);
  const names = require('../lib/mac-actions.js').TOOLS.map(x => x.name);
  assert.strictEqual(new Set(names).size, names.length, 'takroriy vosita nomi');
});

t('macOS’siz mac:true vositalar tushunarli xato beradi', async () => {
  if (process.platform === 'darwin') return;
  await assert.rejects(() => acts.execute('system_status', {}), /macOS/);
});

t('remember_phrase lug‘atga yozadi (ctx orqali), ctx’siz yiqilmaydi', async () => {
  let got = null;
  const r = await acts.execute('remember_phrase', { said: 'premyer', meant: 'Premiere Pro' }, { rememberPhrase: (a, b) => { got = [a, b]; } });
  assert.deepStrictEqual(got, ['premyer', 'Premiere Pro']);
  assert.strictEqual(r.remembered, true);
  const r2 = await acts.execute('remember_phrase', { said: 'a', meant: 'b' });
  assert.strictEqual(r2.remembered, false);
  await assert.rejects(() => acts.execute('remember_phrase', { said: 'a' }), /kerak/);
});

t('main.js: eshitilgan gap ekranda tuzatilib ko‘rsatiladi (fixText)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(/understand\.fixText\(said/.test(src), 'fixText ishlatilmagan');
  assert.ok(/const shownSaid =/.test(src) && /userSaid: shownSaid/.test(src), 'jarvis yo‘lida tuzatilgan matn qaytarilmaydi');
  assert.ok(/if \(wavBase64\) reply\.userSaid = understand\.fixText/.test(src), 'oddiy suhbatda tuzatilmaydi');
});

t('Jarvis prompti: tushunilgan buyruq va qurilma vositalari tilga olingan', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'main.js'), 'utf8');
  for (const k of ['TUSHUNILGAN BUYRUQ', 'arrange_windows', 'system_status', 'run_shortcut', 'clipboard_history', 'remember_phrase', 'BOSHQA yo‘l']) {
    assert.ok(src.includes(k), 'promptda yo‘q: ' + k);
  }
});

// --- 1.25.3: egasining haqiqiy ovozli testidan chiqqan kamchiliklar ---

t('INKOR buyruq aniqlanadi (“ochib bermang”, “qilmang”), otlarga tegmaydi', () => {
  const A = [{ name: 'Google Chrome' }, { name: 'Telegram' }];
  for (const s of ["o'sha tizimni ochib bermang", 'ochma', 'telegramni ochmang', 'yubormang buni']) {
    assert.strictEqual(!!u.localHints(s, { apps: A }).negate, true, 'inkor topilmadi: ' + s);
  }
  for (const s of ['nima qilyapsan', "hamma fayllarni ko'rsat", 'tugmani bos', "Chrome'ni och", 'qiyma retsepti']) {
    assert.strictEqual(!!u.localHints(s, { apps: A }).negate, false, 'yolg‘on inkor: ' + s);
  }
});

t('Sayt ichida qidirish: “youtubega kirib … qidir” — QIDIRUV MANZILI, Cmd+F va web_search EMAS', () => {
  const r = u.localHints('youtubega kirib hafta yangiliklar deb qidir', { apps: [{ name: 'Google Chrome' }] });
  const note = (r.notes || []).find(n => n.includes('ICHIDA qidir'));
  assert.ok(note, 'sayt-ichida-qidirish izohi yo‘q');
  assert.ok(note.includes('results?search_query'), 'YouTube qidiruv MANZILI yo‘q (1.26.2)');
  assert.ok(note.includes('Cmd+F'), 'Cmd+F taqiqi yo‘q (egasining testi: matn sahifadan-topishga yozilgan)');
  assert.ok(/web_search\s+(?:ham\s+)?ISHLATMA/i.test(note), 'web_search taqiqi yo‘q');
});

t('webapps.searchUrl: so‘z URL-kodlanadi, shablon bo‘lmasa null', () => {
  const w = require('../lib/webapps');
  assert.strictEqual(w.searchUrl('youtube', 'hafta yangiliklar'),
    'https://www.youtube.com/results?search_query=hafta%20yangiliklar');
  assert.strictEqual(w.searchUrl('yoqsayt', 'x'), null);
  for (const [id, tpl] of Object.entries(w.SEARCH)) {
    assert.ok(w.TABLE.some(s => s.id === id), 'SEARCH kaliti SERVICES’da yo‘q: ' + id);
    assert.ok(tpl.includes('{q}'), '{q} yo‘q: ' + id);
  }
});

t('mac-browser openUrl: aniqlanmagan `tabs` o‘zgaruvchisi yo‘q (-2753 qaytmaydi)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'lib', 'mac-browser.js'), 'utf8');
  assert.ok(!/at end of tabs\b/.test(src), '“at end of tabs” AppleScript xatosi qaytdi');
});

t('mac-browser: dinamik `tell application (item 1 of argv)` yo‘q (-1700 qaytmaydi)', () => {
  // Dinamik tell’da brauzer lug‘ati yuklanmaydi: `tab` so‘zi "\t" konstantaga aylanib
  // Chrome -1700 («Can't make " " into type type») beradi. Nom STATIK bo‘lishi shart.
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'lib', 'mac-browser.js'), 'utf8');
  assert.ok(!src.includes('tell application (item 1 of argv)'), 'dinamik tell qaytib kirdi');
  assert.ok(src.includes("via = 'open'"), 'openUrl zaxira `open` yo‘li yo‘q');
});

t('1.27.0 openUrl: bir xil saytning ochiq varag‘i qayta ishlatiladi (dublikat tab yo‘q)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'lib', 'mac-browser.js'), 'utf8');
  assert.ok(src.includes('reused_tab'), 'openUrl javobida reused_tab yo‘q');
  assert.ok(/hostname\.replace\(\/\^www\\\.\/,\s*''\)/.test(src), 'host hisoblash yo‘q');
  assert.ok(src.includes('if not reused then'), 'qayta ishlatish tarmog‘i yo‘q');
  assert.ok(src.includes("via = 'open'"), 'zaxira `open` yo‘li yo‘qolgan');
});

t('1.27.0→1.38.0 wake: so‘zsiz ANIQ buyruq — endi directCommand (qamrov + taqiq) orqali', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(src.includes('direct: true'), 'wake:check da to‘g‘ridan-to‘g‘ri buyruq tarmog‘i yo‘q');
  assert.ok(/intents\.directCommand\(text\)/.test(src), 'wake:check directCommand ishlatmayapti');
  assert.ok(/s\.wakeDirect === true/.test(src), '1.47.3: so‘zsiz yo‘l wakeDirect bilan o‘chirilmagan');
// 1.48.1: uyg'otuvchi so'z tez eshitiladi, ikkinchi "Suhbat" tashlab yuborilmaydi
assert.ok(/fast: true/.test(src), "wake:check fast transcribe ishlatishi kerak");
{
  const appSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
  assert.ok(/wakePending/.test(appSrc) && /'wake'\)/.test(appSrc), "wake: navbat va qisqa hangover bo'lishi kerak");
}
  const I = require('../lib/intents');
  // qo'riqlar endi lib/intents.js directCommand ichida:
  assert.ok(I.DIRECT_DENY && I.DIRECT_DENY.has('message_send'), 'taqiq ro‘yxati yo‘q');
  assert.ok(I.DIRECT_COVER >= 0.4, 'qamrov chegarasi yo‘q yoki juda past');
  // jurnal ko‘rsatgan real holat direct bo‘ladi:
  assert.ok(I.directCommand("chromeni yopib qo'y").direct, '"chromeni yopib qo‘y" direct emas');
  // tasodifiy suhbat tushmaydi (to‘liq negativ korpus: test/aniqlik.test.js):
  assert.ok(!I.directCommand('bugun havo juda yaxshi ekan').direct, 'oddiy gap buyruq deb qabul qilinmoqda');
  // tasdiqli (xavfli) niyat so‘zsiz o‘tmaydi:
  assert.ok(!I.directCommand('kompyuterni o‘chir').direct, 'xavfli buyruq so‘zsiz o‘tib ketdi');
});

t('1.28.0 prompt: ANIQLIK VA HISOBOT qoidalari bor', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(src.includes('ANIQLIK VA HISOBOT (1.28.0'), 'prompt bo‘limi yo‘q');
  assert.ok(src.includes('reused_tab'), 'dublikat varaq qoidasi promptda yo‘q');
  assert.ok(/rejani ayt lekin qilma/.test(src), 'reja-faqat qoidasi yo‘q');
});

t('mac-comm mailSearch: `on run` ichida ikkinchi handler yo‘q (-2741 qaytmaydi)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'lib', 'mac-comm.js'), 'utf8');
  assert.ok(!/\non clean\(t\)/.test(src), 'mailSearch ichida `on clean` handler qolgan (sintaksis xatosi)');
  assert.ok(/set bodyText to \(bodyText as text\)/.test(src), 'inline tozalash yo‘q');
});

t('1.29.0 ovoz tahlili: voice:stats zanjiri ulangan (app.js -> preload -> main -> appStatus)', () => {
  const fs = require('fs'); const path = require('path');
  const app = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
  assert.ok(/api\.app\.voiceStats\(/.test(app), 'app.js gate hisobotini yubormaydi');
  const pre = fs.readFileSync(path.join(__dirname, '..', 'preload.js'), 'utf8');
  assert.ok(/voiceStats: \(st\) => ipcRenderer\.send\('voice:stats'/.test(pre), 'preload voiceStats yo\u2018q');
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(/ipcMain\.on\('voice:stats'/.test(mainSrc), 'main voice:stats qabul qilmaydi');
  assert.ok(/voice: lastVoice,/.test(mainSrc), 'appInfo voice maydonini bermaydi');
  const sys2 = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-sys2.js'), 'utf8');
  assert.ok(/what === 'hearing'/.test(sys2), 'appStatus hearing tarmog\u2018i yo\u2018q');
  assert.ok(/taxmin bilan tashxis aytmayman/.test(sys2), 'o\u2018lchovsiz halol rad yo\u2018q');
});

t('1.29.0 yangi vositalar: audio_info va battery_health halol (to\u2018qimaydi)', () => {
  const fs = require('fs'); const path = require('path');
  const more = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-more.js'), 'utf8');
  assert.ok(/SPAudioDataType/.test(more) && /SPPowerDataType/.test(more), 'system_profiler manbalari yo\u2018q');
  assert.ok(/sikl sonini TO\u2018QIMA/.test(more), 'batareya halol rad izohi yo\u2018q');
  assert.ok(/taxmin bilan nom AYTMA/.test(more), 'audio halol rad izohi yo\u2018q');
  const names = require('../lib/mac-actions.js').TOOLS.map((x) => x.name);
  assert.ok(names.includes('audio_info') && names.includes('battery_health'), 'TOOLS da yo\u2018q');
});

run().then(() => {
  console.log(`\n${pass} ok, ${fail} fail`);
  process.exit(fail ? 1 : 0);
});
