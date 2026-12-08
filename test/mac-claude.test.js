// Claude CLI'ga ish topshirish — sof mantiq testi.
//
// Mac'da sinab bo'lmaydi (bu Linux konteyner), shuning uchun modulning QAROR
// QABUL QILADIGAN qismi jarayon chaqirishdan ajratilgan va bu test aynan shuni
// tekshiradi: yo'l tanlash, versiya o'qish, papka tekshiruvi, oqim tahlili,
// o'zgargan fayllar va eng muhimi — YOLG'ON FAKT CHIQMASLIGI.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); console.log('  ok   ' + name); pass++; }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + e.message); fail++; }
}
// Async testlar navbat bilan yuguradi va yakuniy hisobdan OLDIN tugaydi.
// Ilgari ular `await` qilinmagani uchun "75 ok" hisobi ular tugamasdan chiqib
// ketardi — ya'ni test o'zi ham yolg'on hisobot berardi.
const queue = [];
function ta(name, fn) { queue.push([name, fn]); }
async function runQueue() {
  for (const [name, fn] of queue) {
    try { await fn(); console.log('  ok   ' + name); pass++; }
    catch (e) { console.log('  FAIL ' + name + '\n       ' + e.message); fail++; }
  }
}

const mc = require('../lib/mac-claude');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// ---------------------------------------------------------------------------
console.log('\nCLI yo‘lini topish (Finder’dan ishga tushgan Electron’da PATH qisqa)');

t('cliCandidates Homebrew yo‘llarini beradi (ikki arxitektura)', () => {
  const c = mc.cliCandidates('/Users/a', { PATH: '' });
  assert.ok(c.includes('/opt/homebrew/bin/claude'), 'Apple Silicon yo‘li yo‘q');
  assert.ok(c.includes('/usr/local/bin/claude'), 'Intel yo‘li yo‘q');
});

t('cliCandidates uy papkasidagi yo‘llarni beradi', () => {
  const c = mc.cliCandidates('/Users/a', { PATH: '' });
  for (const p of ['/Users/a/.local/bin/claude', '/Users/a/.claude/local/claude', '/Users/a/.bun/bin/claude']) {
    assert.ok(c.includes(p), 'yo‘q: ' + p);
  }
});

t('cliCandidates PATH’ni ham qo‘shadi', () => {
  const c = mc.cliCandidates('/Users/a', { PATH: '/sbin:/opt/x/bin' });
  assert.ok(c.includes('/opt/x/bin/claude'), 'PATH papkasi hisobga olinmadi');
});

t('cliCandidates takrorlanmaydi, lekin tartib saqlanadi', () => {
  const c = mc.cliCandidates('/Users/a', { PATH: '/opt/homebrew/bin:/usr/local/bin' });
  assert.strictEqual(new Set(c).size, c.length, 'takror yo‘l bor');
  assert.ok(c.indexOf('/opt/homebrew/bin/claude') < c.indexOf('/usr/local/bin/claude'), 'tartib buzildi');
});

t('cliCandidates PATH bo‘sh bo‘lsa ham ro‘yxat bo‘shamaydi', () => {
  // Aynan shu holat Finder’dan ishga tushgan Electron’da bo‘ladi.
  assert.ok(mc.cliCandidates('/Users/a', {}).length >= 5, 'PATH’siz ro‘yxat juda qisqa');
});

t('pickCliPath birinchi bor yo‘lni oladi', () => {
  const got = mc.pickCliPath(['/a/claude', '/b/claude', '/c/claude'], (p) => p === '/b/claude' || p === '/c/claude');
  assert.strictEqual(got, '/b/claude');
});

t('pickCliPath hech biri bo‘lmasa null', () => {
  assert.strictEqual(mc.pickCliPath(['/a', '/b'], () => false), null);
});

t('pickCliPath exists xato bersa yiqilmaydi', () => {
  const got = mc.pickCliPath(['/a', '/b'], (p) => { if (p === '/a') throw new Error('ruxsat yo‘q'); return true; });
  assert.strictEqual(got, '/b');
});

t('pickCliPath buzuq kirishda null', () => {
  assert.strictEqual(mc.pickCliPath(null, () => true), null);
});

// ---------------------------------------------------------------------------
console.log('\nVersiya: o‘qilmasa TO‘QILMAYDI');

t('parseVersion haqiqiy chiqishni o‘qiydi', () => {
  // Aynan shu satr `claude --version` dan olindi (v2.1.339).
  assert.strictEqual(mc.parseVersion('2.1.339 (Claude Code)'), '2.1.339');
});

t('parseVersion pre-release qo‘shimchasini saqlaydi', () => {
  assert.strictEqual(mc.parseVersion('3.0.0-beta.2 (Claude Code)'), '3.0.0-beta.2');
});

t('parseVersion tanimasa null — soxta raqam qaytarmaydi', () => {
  assert.strictEqual(mc.parseVersion('command not found'), null);
  assert.strictEqual(mc.parseVersion(''), null);
  assert.strictEqual(mc.parseVersion(null), null);
});

// ---------------------------------------------------------------------------
console.log('\nPapka tekshiruvi: tasodifiy papkada ish boshlanmaydi');

t('isProjectFolder .git ni taniydi', () => {
  assert.strictEqual(mc.isProjectFolder(['README.md', '.git', 'src']), true);
});

t('isProjectFolder package.json ni taniydi', () => {
  assert.strictEqual(mc.isProjectFolder(['package.json', 'lib']), true);
});

t('isProjectFolder oddiy papkani rad etadi', () => {
  assert.strictEqual(mc.isProjectFolder(['IMG_1.mov', 'IMG_2.mov']), false);
  assert.strictEqual(mc.isProjectFolder([]), false);
  assert.strictEqual(mc.isProjectFolder(null), false);
});

t('checkFolder papka aytilmasa “qaysi loyiha?” deb so‘raydi', () => {
  const r = mc.checkFolder('');
  assert.strictEqual(r.ok, false);
  assert.ok(/qaysi loyihada/i.test(r.why), 'aniq savol yo‘q: ' + r.why);
});

t('checkFolder yo‘q papkani rad etadi', () => {
  const r = mc.checkFolder('/bunday/papka/yoq-12345');
  assert.strictEqual(r.ok, false);
  assert.ok(/topilmadi/.test(r.why));
});

t('checkFolder loyihaga o‘xshamagan papkani rad etadi', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcq-'));
  fs.writeFileSync(path.join(dir, 'a.mov'), 'x');
  const r = mc.checkFolder(dir);
  assert.strictEqual(r.ok, false);
  assert.ok(/\.git/.test(r.why) && /package\.json/.test(r.why), 'sabab aytilmadi: ' + r.why);
});

t('checkFolder haqiqiy loyihani qabul qiladi (shu loyiha)', () => {
  const r = mc.checkFolder(root);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.git, true, '.git topilmadi');
});

t('checkFolder package.json bor papkani git’siz ham qabul qiladi', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcq-'));
  fs.writeFileSync(path.join(dir, 'package.json'), '{}');
  const r = mc.checkFolder(dir);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.git, false);
});

t('checkFolder fayl berilsa papka emas deydi', () => {
  const r = mc.checkFolder(path.join(root, 'package.json'));
  assert.strictEqual(r.ok, false);
  assert.ok(/papka emas/.test(r.why));
});

// ---------------------------------------------------------------------------
console.log('\nLoyiha papkalari: indeks surati tekshiriladi');

t('projectFolders faqat kod loyihalarini oladi (media papka emas)', () => {
  const index = { projects: [
    { p: '/p/kod', n: 'kod', why: 'belgi: package.json' },
    { p: '/p/video', n: 'video', why: 'ko‘p media fayl' },
    { p: '/p/repo', n: 'repo', why: 'belgi: .git' },
  ] };
  const got = mc.projectFolders(index, () => true);
  assert.deepStrictEqual(got.map(r => r.name), ['kod', 'repo']);
});

t('projectFolders o‘chirilgan papkani tashlaydi (indeks — surat)', () => {
  const index = { projects: [
    { p: '/p/bor', n: 'bor', why: 'belgi: .git' },
    { p: '/p/ochirilgan', n: 'ochirilgan', why: 'belgi: .git' },
  ] };
  const got = mc.projectFolders(index, (p) => p === '/p/bor');
  assert.deepStrictEqual(got.map(r => r.name), ['bor']);
});

t('projectFolders bo‘sh/buzuq indeksda yiqilmaydi', () => {
  assert.deepStrictEqual(mc.projectFolders(null, () => true), []);
  assert.deepStrictEqual(mc.projectFolders({}, () => true), []);
  assert.deepStrictEqual(mc.projectFolders({ projects: [{ n: 'yo‘l yo‘q' }] }, () => true), []);
});

// ---------------------------------------------------------------------------
console.log('\nCLI argumentlari: promptni O‘Z ICHIGA OLMAYDI');

t('buildArgs non-interactive oqimli rejimni beradi', () => {
  const a = mc.buildArgs({ folder: '/p' });
  assert.ok(a.includes('-p'), '--print yo‘q');
  assert.ok(a.join(' ').includes('--output-format stream-json'), 'stream-json yo‘q');
  assert.ok(a.includes('--verbose'), 'stream-json uchun --verbose kerak');
});

t('buildArgs standart holda plan rejimi + faqat o‘qish vositalari', () => {
  const a = mc.buildArgs({ folder: '/p' });
  // `plan` fayl yozishni butunlay bloklaydi (CLI v2.1.339 da sinab ko‘rilgan).
  assert.ok(a.join(' ').includes('--permission-mode plan'), 'plan rejimi yo‘q');
  const i = a.indexOf('--allowedTools');
  assert.ok(i >= 0, '--allowedTools yo‘q');
  assert.strictEqual(a[i + 1], 'Read,Glob,Grep');
  // Bash bo‘lsa "faqat o‘qish" va’dasi yolg‘on bo‘lardi: u bilan fayl yozib yuborish mumkin.
  assert.ok(!/Bash|Edit|Write/.test(a[i + 1]), 'o‘qish rejimida yozish vositasi bor');
});

t('buildArgs allowWrite bilan tahrir rejimiga o‘tadi', () => {
  const a = mc.buildArgs({ folder: '/p', allowWrite: true });
  assert.ok(a.join(' ').includes('--permission-mode acceptEdits'), 'tahrir rejimi yo‘q');
  assert.ok(!a.join(' ').includes('--permission-mode plan'), 'plan rejimi qolib ketgan');
});

t('buildArgs yozish rejimida ham qaytarib bo‘lmaydigan buyruqlarni taqiqlaydi', () => {
  // Egasi haydab turganda `rm`, `git push` yoki `sudo` ni tasdiqlab beradigan odam yo‘q.
  const a = mc.buildArgs({ folder: '/p', allowWrite: true });
  const i = a.indexOf('--disallowedTools');
  assert.ok(i >= 0, '--disallowedTools yo‘q');
  for (const pat of ['Bash(rm *)', 'Bash(git push *)', 'Bash(sudo *)']) {
    assert.ok(a[i + 1].includes(pat), 'taqiq yo‘q: ' + pat);
  }
});

t('buildArgs yozish rejimida testni yugurtirishga ruxsat beradi', () => {
  // SINAB TOPILGAN xato: faqat `acceptEdits` berilganda Bash butunlay rad etilgan va
  // Claude tuzatgan faylni QAYTA TEKSHIRA olmagan — ya'ni "testlarni tuzatib qo'ysin"
  // ishining eng muhim yarmi bajarilmagan. Shuning uchun xavfsiz buyruqlar ochiq.
  const a = mc.buildArgs({ folder: '/p', allowWrite: true });
  const i = a.indexOf('--allowedTools');
  assert.ok(i >= 0, 'yozish rejimida vosita ro‘yxati yo‘q');
  for (const pat of ['Bash(node *)', 'Bash(npm test*)', 'Edit', 'Write']) {
    assert.ok(a[i + 1].includes(pat), 'ruxsat yo‘q: ' + pat);
  }
  // Ochilgan Bash naqshlari keng bo‘lmasligi kerak: yalang‘och `Bash` yoki `Bash(*)` yo‘q.
  assert.ok(!/Bash\(\*\)|,Bash,|,Bash$/.test(a[i + 1]), 'Bash juda keng ochilgan: ' + a[i + 1]);
});

t('summarizeResult rad etilgan buyruqlarni YASHIRMAYDI', () => {
  const s = mc.summarizeResult({ ok: true, seconds: 60, changed: ['/p/a.js'], denials: [1, 2], text: 'tuzatdim' });
  assert.ok(/2 ta buyruqqa ruxsat berilmadi/.test(s), 'rad etish aytilmadi: ' + s);
  // Rad etish bo‘lmasa bu gap chiqmasligi kerak.
  assert.ok(!/ruxsat berilmadi/.test(mc.summarizeResult({ ok: true, seconds: 60, changed: [], denials: [] })));
});

t('buildArgs HECH QACHON --dangerously-skip-permissions bermaydi', () => {
  for (const arg of [{ folder: '/p' }, { folder: '/p', allowWrite: true }]) {
    const line = mc.buildArgs(arg).join(' ');
    assert.ok(!/dangerously/.test(line), 'himoyasiz bayroq chiqdi: ' + line);
  }
  assert.ok(!/dangerously/.test(read('lib/mac-claude.js').replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '')),
    'kodda himoyasiz bayroq bor (izohdan tashqari)');
});

t('buildArgs kontekstni saqlash uchun session id va resume beradi', () => {
  assert.ok(mc.buildArgs({ folder: '/p', sessionId: 'u-1' }).join(' ').includes('--session-id u-1'));
  assert.ok(mc.buildArgs({ folder: '/p', resume: 'u-1' }).join(' ').includes('--resume u-1'));
  // Ikkisi birga berilsa qaysi birini CLI olishi aniq emas — faqat resume ketadi.
  const both = mc.buildArgs({ folder: '/p', sessionId: 'a', resume: 'b' }).join(' ');
  assert.ok(both.includes('--resume b') && !both.includes('--session-id'), both);
});

t('buildArgs --cwd bermaydi (bunday bayroq YO‘Q, papka jarayon cwd’si bilan beriladi)', () => {
  assert.ok(!mc.buildArgs({ folder: '/p' }).includes('--cwd'));
  assert.ok(/cwd: fc\.folder/.test(read('lib/mac-claude.js')), 'papka jarayon cwd’si bilan berilmayapti');
});

t('buildArgs so‘rov chiqaradigan ishni avtomat rad etadi', () => {
  // Egasi ekranga qaramaydi: ruxsat so‘rovi chiqsa hech kim javob bermaydi va
  // jarayon abadiy kutib turardi. `none` — so‘rov o‘rniga darhol rad etish.
  assert.ok(mc.buildArgs({ folder: '/p' }).join(' ').includes('--permission-prompts none'));
});

t('buildArgs papkani --add-dir bilan beradi', () => {
  const a = mc.buildArgs({ folder: '/Users/a/loyiha' });
  const i = a.indexOf('--add-dir');
  assert.ok(i >= 0 && a[i + 1] === '/Users/a/loyiha');
});

t('buildArgs pul chegarasi va modelni uzatadi', () => {
  const a = mc.buildArgs({ folder: '/p', budgetUsd: 2.5, model: 'sonnet' });
  assert.ok(a.join(' ').includes('--max-budget-usd 2.5'));
  assert.ok(a.join(' ').includes('--model sonnet'));
});

t('buildArgs foydalanuvchi matnini umuman QABUL QILMAYDI (shell injection oldini olish)', () => {
  // Prompt stdin orqali boradi. Agar u argumentga tushsa, qo‘shtirnoq/`$`/`;`
  // belgilari buyruqqa aylanib ketishi mumkin bo‘lardi. Shuning uchun buildArgs
  // umuman `prompt` nomli parametr OLMAYDI — matn bu yo‘ldan o‘tishi imkonsiz.
  assert.ok(!/prompt/.test(mc.buildArgs.toString().split(')')[0]), 'buildArgs prompt qabul qilyapti');
  // Hatto noto‘g‘ri chaqirilsa ham matn chiqmaydi: ortiqcha maydon jim tashlanadi.
  const a = mc.buildArgs({ folder: '/p', allowWrite: true, prompt: 'rm -rf / ; echo ``' });
  assert.ok(!a.some(x => /rm -rf|echo/.test(String(x))), 'argumentlarga matn tushdi: ' + a.join(' '));
});

// ---------------------------------------------------------------------------
console.log('\nOqim (stream-json) tahlili');

t('parseStreamLine JSON satrini o‘qiydi', () => {
  const ev = mc.parseStreamLine('{"type":"result","subtype":"success"}');
  assert.strictEqual(ev.type, 'result');
});

t('parseStreamLine buzuq satrni jim tashlaydi (oqim to‘xtamaydi)', () => {
  assert.strictEqual(mc.parseStreamLine('{yarim'), null);
  assert.strictEqual(mc.parseStreamLine(''), null);
  assert.strictEqual(mc.parseStreamLine('Debug: ishga tushdi'), null);
});

t('progressFrom boshlanishni aytadi', () => {
  const p = mc.progressFrom({ type: 'system', subtype: 'init', session_id: 'x' });
  assert.strictEqual(p.phase, 'start');
  assert.ok(/boshladi/.test(p.text));
});

t('progressFrom vositani o‘zbekcha aytadi (ovozda eshitiladi)', () => {
  const p = mc.progressFrom({ type: 'assistant', message: { content: [
    { type: 'tool_use', name: 'Edit', input: { file_path: '/p/lib/queue.js' } },
  ] } });
  assert.strictEqual(p.phase, 'tool');
  assert.ok(/tahrirlayapti/.test(p.text), 'o‘zbekcha holat yo‘q: ' + p.text);
  assert.ok(/queue\.js/.test(p.text) && !/\/p\/lib/.test(p.text), 'to‘liq yo‘l o‘qilmasin: ' + p.text);
});

t('progressFrom ichki vositalar haqida gapirmaydi', () => {
  const p = mc.progressFrom({ type: 'assistant', message: { content: [
    { type: 'tool_use', name: 'TodoWrite', input: {} },
  ] } });
  assert.strictEqual(p, null, 'TodoWrite ovozda aytilmasin');
});

t('progressFrom matnni qisqartiradi', () => {
  const long = Array.from({ length: 60 }, (_, i) => 'soz' + i).join(' ');
  const p = mc.progressFrom({ type: 'assistant', message: { content: [{ type: 'text', text: long }] } });
  assert.strictEqual(p.phase, 'text');
  assert.ok(p.text.split(' ').length <= 21, 'uzun matn ovozga ketyapti');
});

t('progressFrom tugashni va xatoni ajratadi', () => {
  assert.ok(/tugatdi/.test(mc.progressFrom({ type: 'result', is_error: false }).text));
  assert.ok(/xato/.test(mc.progressFrom({ type: 'result', is_error: true }).text));
});

t('progressFrom CLI’ning o‘z qisqa izohini (task_summary) oladi', () => {
  const p = mc.progressFrom({ type: 'system', subtype: 'task_summary', detail: 'Testlarni yugurtiryapman' });
  assert.strictEqual(p.phase, 'step');
  assert.ok(/Testlarni/.test(p.text), p.text);
});

t('progressFrom needs_action bo‘lsa egasiga savolni yetkazadi', () => {
  const p = mc.progressFrom({ type: 'system', subtype: 'post_turn_summary', needs_action: 'qaysi faylni tanlaymi?' });
  assert.strictEqual(p.phase, 'ask');
  assert.ok(/so‘rayapti/.test(p.text) && /qaysi faylni/.test(p.text), p.text);
});

t('progressFrom bo‘sh needs_action haqida gapirmaydi', () => {
  assert.strictEqual(mc.progressFrom({ type: 'system', subtype: 'post_turn_summary', needs_action: '' }), null);
});

t('progressFrom keraksiz hodisalarda null (jim)', () => {
  assert.strictEqual(mc.progressFrom({ type: 'stream_event', event: { type: 'content_block_delta' } }), null);
  assert.strictEqual(mc.progressFrom({ type: 'rate_limit_event' }), null);
  assert.strictEqual(mc.progressFrom(null), null);
});

t('assistantText faqat matn bloklarini oladi', () => {
  const ev = { type: 'assistant', message: { content: [
    { type: 'text', text: 'Testlar' }, { type: 'tool_use', name: 'Read', input: {} }, { type: 'text', text: 'o‘tdi' },
  ] } };
  assert.strictEqual(mc.assistantText(ev), 'Testlar o‘tdi');
  assert.strictEqual(mc.assistantText({}), '');
});

// ---------------------------------------------------------------------------
console.log('\nO‘zgargan fayllar: Claude so‘zi vs diskdagi haqiqat');

t('changedFromEvents tahrir qilingan fayllarni yig‘adi', () => {
  const evs = [
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: '/p/a.js' } }] } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: '/p/b.js' } }] } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: '/p/c.js' } }] } },
  ];
  assert.deepStrictEqual(mc.changedFromEvents(evs), ['/p/b.js', '/p/c.js']);
});

t('changedFromEvents bir faylni ikki marta sanamaydi', () => {
  const evs = [
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: '/p/b.js' } }] } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: '/p/b.js' } }] } },
  ];
  assert.deepStrictEqual(mc.changedFromEvents(evs), ['/p/b.js']);
});

t('changedFromEvents bo‘sh kirishda yiqilmaydi', () => {
  assert.deepStrictEqual(mc.changedFromEvents(null), []);
  assert.deepStrictEqual(mc.changedFromEvents([{ type: 'result' }]), []);
});

t('parseGitStatus o‘zgargan fayllarni o‘qiydi', () => {
  const out = ' M lib/queue.js\n?? test/yangi.test.js\nA  docs/a.md\n';
  assert.deepStrictEqual(mc.parseGitStatus(out), ['lib/queue.js', 'test/yangi.test.js', 'docs/a.md']);
});

t('parseGitStatus ko‘chirilgan faylning YANGI nomini oladi', () => {
  assert.deepStrictEqual(mc.parseGitStatus('R  lib/eski.js -> lib/yangi.js\n'), ['lib/yangi.js']);
});

t('parseGitStatus qo‘shtirnoqli (o‘zbekcha/bo‘shliqli) nomni tozalaydi', () => {
  assert.deepStrictEqual(mc.parseGitStatus('?? "docs/yangi hujjat.md"\n'), ['docs/yangi hujjat.md']);
});

t('parseGitStatus bo‘sh chiqishda bo‘sh ro‘yxat', () => {
  assert.deepStrictEqual(mc.parseGitStatus(''), []);
  assert.deepStrictEqual(mc.parseGitStatus(null), []);
});

// ---------------------------------------------------------------------------
console.log('\nOvozli xulosa: YOLG‘ON FAKT YO‘Q');

t('summarizeResult vaqt tugasa “bajardim” DEMAYDI', () => {
  const s = mc.summarizeResult({ ok: false, timedOut: true, seconds: 1200, changed: ['/p/a.js'] });
  assert.ok(/vaqt tugadi/i.test(s), 'vaqt tugaganini aytmadi: ' + s);
  assert.ok(/tugallanmagan|tugatmadi/i.test(s), 'tugatmaganini aytmadi: ' + s);
  assert.ok(!/bajardim/i.test(s), 'YOLG‘ON: bajardim dedi');
});

t('summarizeResult vaqt tugasa shu paytgacha o‘zgarganini ham aytadi', () => {
  const s = mc.summarizeResult({ timedOut: true, seconds: 600, changed: ['/p/a.js', '/p/b.js'] });
  assert.ok(/2 fayl/.test(s), 'o‘zgargan fayl soni yo‘q: ' + s);
});

t('summarizeResult CLI yo‘q bo‘lsa to‘g‘risini aytadi', () => {
  const s = mc.summarizeResult({ ok: false, notFound: true });
  assert.ok(/topilmadi/.test(s) && !/bajardim/i.test(s), s);
});

t('summarizeResult papka xatosida savol beradi', () => {
  const s = mc.summarizeResult({ ok: false, badFolder: '“x” papkasi topilmadi' });
  assert.ok(/qaysi loyihada/i.test(s), 'aniq savol yo‘q: ' + s);
});

t('summarizeResult xato sababini aytadi', () => {
  const s = mc.summarizeResult({ ok: false, error: 'hisobda kredit yo‘q', seconds: 5 });
  assert.ok(/bajarilmadi/i.test(s) && /kredit/.test(s), s);
});

t('summarizeResult fayl o‘zgarmaganini YASHIRMAYDI', () => {
  const s = mc.summarizeResult({ ok: true, seconds: 120, changed: [], text: 'Testlarni o‘qidim' });
  assert.ok(/o‘zgarmadi/.test(s), 'fayl o‘zgarmagani aytilmadi: ' + s);
});

t('summarizeResult muvaffaqiyatda fayl nomlarini aytadi', () => {
  const s = mc.summarizeResult({ ok: true, seconds: 300, changed: ['/p/lib/queue.js', '/p/test/a.test.js'], text: 'tuzatdim' });
  assert.ok(/2 fayl/.test(s), 'soni yo‘q: ' + s);
  assert.ok(/queue\.js/.test(s), 'fayl nomi yo‘q: ' + s);
  assert.ok(!/\/p\/lib/.test(s), 'to‘liq yo‘l ovozda o‘qilmasin: ' + s);
});

t('summarizeResult ovozli xulosaga markdown/kod tushmaydi', () => {
  // Backtick va yulduzcha ovozda o‘qilsa g‘alati chiqadi.
  const s = mc.summarizeResult({ ok: true, seconds: 60, changed: [], text: '`1 + ;` — **xato**' });
  assert.ok(!/[`*#]/.test(s), 'belgilar ovozga ketyapti: ' + s);
});

t('summarizeResult ~30 so‘zdan oshmaydi (ovozda o‘qiladi)', () => {
  const cases = [
    { ok: true, seconds: 300, changed: ['/p/a.js'], text: Array.from({ length: 80 }, (_, i) => 'soz' + i).join(' ') },
    { timedOut: true, seconds: 1200, changed: Array.from({ length: 30 }, (_, i) => '/p/f' + i + '.js') },
    { ok: false, error: Array.from({ length: 50 }, () => 'uzun').join(' ') },
  ];
  for (const c of cases) {
    const n = mc.summarizeResult(c).split(' ').length;
    assert.ok(n <= 35, 'xulosa juda uzun (' + n + ' so‘z)');
  }
});

t('summarizeResult vaqtni daqiqada aytadi', () => {
  assert.ok(/7 daqiqa/.test(mc.summarizeResult({ ok: true, seconds: 420, changed: [] })));
  // 20 soniyalik ish ham "0 daqiqa" bo‘lib ketmaydi.
  assert.ok(/1 daqiqa/.test(mc.summarizeResult({ ok: true, seconds: 20, changed: [] })));
});

t('clampWords qisqa matnga tegmaydi, uzunini kesadi', () => {
  assert.strictEqual(mc.clampWords('bir ikki uch', 10), 'bir ikki uch');
  assert.ok(mc.clampWords('a b c d e', 3).endsWith('…'));
  assert.strictEqual(mc.clampWords('  ko‘p    bo‘shliq  ', 5), 'ko‘p bo‘shliq');
});

t('shortAnswer kod blokini olib tashlaydi (ovozda o‘qilmaydi)', () => {
  const a = mc.shortAnswer('Xato shu: ```js\nconst x = 1;\n```\nqatorni tuzat.');
  assert.ok(!/const x/.test(a), 'kod ovozga ketyapti: ' + a);
  assert.ok(/qatorni tuzat/.test(a));
});

t('shortAnswer markdown belgilarini tozalaydi', () => {
  assert.ok(!/[*#`]/.test(mc.shortAnswer('## **Sabab** — `null` keldi')));
});

t('shortAnswer bo‘sh matnda bo‘sh satr', () => {
  assert.strictEqual(mc.shortAnswer(''), '');
  assert.strictEqual(mc.shortAnswer(null), '');
});

// ---------------------------------------------------------------------------
console.log('\nHaqiqiy chaqiruvlar: xato holatlar Mac’siz ham tekshiriladi (quyida, navbat bilan)');

ta('runTask bo‘sh topshiriqda ish boshlamaydi', async () => {
  const r = await mc.runTask({ prompt: '  ', folder: root });
  assert.strictEqual(r.ok, false);
  assert.ok(/bo‘sh/.test(r.error));
});

ta('runTask noto‘g‘ri papkada ish boshlamaydi va savol beradi', async () => {
  const r = await mc.runTask({ prompt: 'testlarni tuzat', folder: '/yoq/papka-98765' });
  assert.strictEqual(r.ok, false);
  assert.ok(r.badFolder, 'papka xatosi belgilanmadi');
  assert.ok(/qaysi loyihada/i.test(r.summary), 'ovozli xulosada savol yo‘q: ' + r.summary);
  assert.strictEqual(r.exitCode, null, 'jarayon chaqirilgan — chaqirilmasligi kerak edi');
});

ta('runTask CLI yo‘q bo‘lsa halol aytadi va o‘rnatish yo‘lini beradi', async () => {
  const r = await mc.runTask({ prompt: 'ish', folder: root, home: '/yoq/uy', env: { PATH: '/yoq/bin' } });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.notFound, true);
  assert.ok(/claude\.ai\/download|brew/.test(r.how), 'o‘rnatish ko‘rsatmasi yo‘q');
  assert.ok(!/bajardim/i.test(r.summary));
});

ta('runTask natijasida shartnomadagi maydonlar bor', async () => {
  const r = await mc.runTask({ prompt: 'ish', folder: '/yoq/papka-98765' });
  for (const k of ['ok', 'summary', 'changed', 'output', 'exitCode', 'seconds']) {
    assert.ok(k in r, 'maydon yo‘q: ' + k);
  }
  assert.ok(Array.isArray(r.changed), 'changed massiv emas');
  assert.strictEqual(typeof r.seconds, 'number');
});

ta('detect CLI yo‘q bo‘lsa yolg‘on aytmaydi', async () => {
  const d = await mc.detect({ home: '/yoq/uy', env: { PATH: '/yoq/bin' } });
  assert.strictEqual(d.installed, false);
  assert.strictEqual(d.path, null);
  assert.strictEqual(d.version, null);
  assert.ok(d.how && d.how.length > 20, 'o‘rnatish yo‘li aytilmadi');
  assert.deepStrictEqual(d.folders, []);
});

ta('detect indeks berilmasa “loyiha yo‘q” degan xulosa chiqarmaydi', async () => {
  const d = await mc.detect({ home: '/yoq/uy', env: { PATH: '/yoq/bin' } });
  assert.ok(d.foldersNote && /emas/.test(d.foldersNote), 'izoh yo‘q: ' + d.foldersNote);
});

ta('detect shartnomadagi maydonlarni qaytaradi', async () => {
  const d = await mc.detect({ index: { projects: [] }, home: '/yoq/uy', env: { PATH: '/yoq/bin' } });
  for (const k of ['installed', 'path', 'version', 'folders']) assert.ok(k in d, 'maydon yo‘q: ' + k);
});

ta('askQuestion bo‘sh savolda jim yiqilmaydi', async () => {
  const r = await mc.askQuestion({ question: '', folder: root });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.answer, '');
});

ta('askQuestion papka xatosida sababini aytadi', async () => {
  const r = await mc.askQuestion({ question: 'bu xato nimadan?', folder: '/yoq/papka-98765' });
  assert.strictEqual(r.ok, false);
  assert.ok(/qaysi loyihada|topilmadi/i.test(r.error), r.error);
});

ta('browserFallback qo‘lsiz rejimda brauzerni OCHMAYDI', async () => {
  // Egasi haydab turganda oyna ochilishi xavfli — bu yo‘l ataylab o‘chiriladi.
  const r = await mc.browserFallback({ prompt: 'ish', handsFree: true });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.verified, false);
  assert.strictEqual(r.skipped, 'qolsiz');
  assert.ok(/xavfli/.test(r.note), r.note);
});

ta('browserFallback har holatda verified: false qaytaradi', async () => {
  for (const arg of [{ prompt: '' }, { prompt: 'ish', handsFree: true }, { prompt: 'ish' }]) {
    const r = await mc.browserFallback(arg);
    assert.strictEqual(r.verified, false, 'verified yolg‘on bo‘lishi mumkin emas');
    assert.ok(r.note, 'izoh yo‘q');
  }
});

// ---------------------------------------------------------------------------
console.log('\nManba qoidalari (naqsh qaytib kirmasligi uchun)');

t('prompt stdin orqali beriladi, argumentga yopishtirilmaydi', () => {
  const src = read('lib/mac-claude.js');
  assert.ok(/stdin: text/.test(src), 'prompt stdin orqali berilmayapti');
  assert.ok(/child\.stdin\.end\(/.test(src), 'stdin yopilmayapti — CLI matn kutib qotib qolardi');
  assert.ok(!/spawn\([^)]*shell:\s*true/.test(src), 'shell: true — injection yo‘li ochiq');
  assert.ok(/shell: false/.test(src), 'shell: false ataylab yozilmagan');
});

t('bayroqlar bitta CLI obyektida (CLI yangilansa bir joyda tuzatiladi)', () => {
  assert.ok(mc.CLI && mc.CLI.print === '-p', 'CLI obyekti yo‘q');
  for (const k of ['outputFormat', 'verbose', 'planMode', 'readTools', 'editMode', 'denyTools', 'noPrompts', 'sessionId', 'resume']) {
    assert.ok(mc.CLI[k], 'CLI’da yo‘q: ' + k);
  }
  const src = read('lib/mac-claude.js');
  assert.ok(/TEKSHIRILGAN \(claude v2\.1\.339/.test(src), 'tekshirilgan versiya yozilmagan');
  assert.ok(/TEKSHIRILISHI KERAK/.test(src), 'tekshirilmagan narsalar belgilanmagan');
  assert.ok(/MAJBURIY/.test(src), '--verbose majburiyligi yozilmagan');
});

t('login shell zahirasi bor va sababi yozilgan (Electron’da PATH qisqa)', () => {
  const src = read('lib/mac-claude.js');
  assert.ok(/\/bin\/zsh/.test(src) && /-lic/.test(src), 'login shell zahirasi yo‘q');
  assert.ok(/timeout: 5000/.test(src), 'login shell taymauti yo‘q — ilova qotib qolardi');
  assert.ok(/launchd/.test(src), 'nega which ishlamasligi yozilmagan');
});

t('CLI yo‘qligini sinashda jarayon chaqirilmasligi uchun env uzatiladi', () => {
  // Bu xato bo‘lgan: npm zahirasi env’ni chetlab o‘tib, test HAQIQIY claude’ni ishga tushirgan.
  const src = read('lib/mac-claude.js');
  assert.ok(/\{ timeout: 8000, env \}/.test(src), 'npm chaqiruvi env’ni olmayapti');
  assert.ok(/loginShellPath\(env\)/.test(src), 'login shell env’ni olmayapti');
});

t('standart timeout 20 daqiqa (shartnoma)', () => {
  assert.ok(/timeout = 20 \* 60 \* 1000/.test(read('lib/mac-claude.js')), 'standart timeout boshqa');
});

t('allowWrite standart false va sababi izohda asoslangan', () => {
  const src = read('lib/mac-claude.js');
  assert.ok(/allowWrite = false/.test(src), 'standart yozishga ruxsat berilgan');
  assert.ok(/ekranga QARAMAYDI/.test(src), 'qarorning sababi yozilmagan');
});

t('brauzer yo‘li faqat savol-javobga yaroqli deb yozilgan', () => {
  const src = read('lib/mac-claude.js');
  assert.ok(/FAQAT SAVOL-JAVOBGA yaroqli/.test(src), 'cheklov izohda yo‘q');
  assert.ok(/qo‘lsiz rejimda TAVSIYA ETILMAYDI|qo'lsiz rejimda TAVSIYA ETILMAYDI/.test(src), 'tavsiya yozilmagan');
});

t('tugadi degan gap ikki marta aytilmaydi', () => {
  const src = read('lib/mac-claude.js');
  assert.ok(/if \(!result\) say\('done'/.test(src), 'takroriy “tugatdi” qo‘riqlanmayapti');
});

t('shartnoma interfeysi o‘zgarmagan', () => {
  for (const f of ['detect', 'runTask', 'askQuestion', 'browserFallback']) {
    assert.strictEqual(typeof mc[f], 'function', 'yo‘q: ' + f);
  }
});

t('taqiqlangan fayllarga tegilmagan', () => {
  // Bu agent faqat uchta fayl yozadi; qolganini o‘qiydi.
  const src = read('lib/mac-claude.js');
  assert.ok(!/require\(['"]\.\/mac-actions/.test(src), 'mac-actions’ga bog‘lanib qolgan');
  assert.ok(/require\(['"]\.\/mac-browser['"]\)/.test(src), 'mavjud brauzer moduli ishlatilmagan');
});

runQueue().then(() => {
  console.log(`\n${pass} ok, ${fail} fail`);
  process.exit(fail ? 1 : 0);
});
