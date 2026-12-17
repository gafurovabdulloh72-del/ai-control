// Offline tests for Jarvis: the index, the safety boundaries around writing, the tool
// declarations, and Claude's agent loop against a stub server. No network, no macOS needed.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const idx = require('../lib/mac-index');
const acts = require('../lib/mac-actions');
const claude = require('../lib/claude');

let pass = 0, fail = 0;
const queue = [];
const t = (n, f) => queue.push([n, f]);
async function run() {
  for (const [n, f] of queue) {
    try { await f(); console.log('  ok   ' + n); pass++; }
    catch (e) { console.log('  FAIL ' + n + '\n       ' + (e && e.message)); fail++; }
  }
}

// a throwaway tree that looks a bit like a real home folder
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-'));
const mk = (rel, body = 'x') => { const p = path.join(ROOT, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body); return p; };
mk('Desktop/montaj/intro.mp4');
mk('Desktop/montaj/outro.mp4');
mk('Desktop/montaj/music.mp3');
mk('Desktop/montaj/proyekt.prproj');
mk('Desktop/hisobot-2026.pdf');
mk('Documents/kod/app/package.json', '{}');
mk('Documents/kod/app/index.js', 'console.log(1)');
mk('Documents/kod/app/node_modules/junk/a.js', 'nope');
mk('Documents/xat.txt', 'salom dunyo');
mk('.ssh/id_rsa', 'SECRET');
mk('Library/Keychains/db', 'SECRET');

console.log('lib/mac-index.js');

let index = null;
t('scan finds real files and skips junk', () => {
  index = idx.scan({ roots: [ROOT], maxDepth: 6 });
  const names = index.files.map(f => f.n);
  assert.ok(names.includes('intro.mp4'), 'should index media');
  assert.ok(names.includes('package.json'), 'should index code');
  assert.ok(!names.some(n => n === 'a.js'), 'node_modules must be skipped');
});

t('scan never indexes credential paths', () => {
  const paths = index.files.map(f => f.p);
  assert.ok(!paths.some(p => p.includes('.ssh')), 'indexed an ssh key!');
  assert.ok(!paths.some(p => p.includes('Keychains')), 'indexed a keychain!');
});

t('isForbidden covers the usual secret stores', () => {
  for (const p of ['/Users/a/.ssh/id_rsa', '/Users/a/Library/Keychains/x', '/Users/a/.aws/credentials', '/Users/a/project/.env']) {
    assert.ok(idx.isForbidden(p), 'should be forbidden: ' + p);
  }
  assert.ok(!idx.isForbidden('/Users/a/Desktop/intro.mp4'));
});

t('projects are detected from markers and media density', () => {
  const names = index.projects.map(p => p.n);
  assert.ok(names.includes('montaj'), 'a folder with .prproj is a project');
  assert.ok(names.includes('app'), 'a folder with package.json is a project');
});

t('kindOf classifies by extension', () => {
  assert.strictEqual(idx.kindOf('a.mp4'), 'video');
  assert.strictEqual(idx.kindOf('a.prproj'), 'project');
  assert.strictEqual(idx.kindOf('a.weird'), 'other');
});

t('search ranks an exact name above a path match', () => {
  const rows = idx.search(index, 'intro');
  assert.ok(rows.length >= 1);
  assert.strictEqual(rows[0].name, 'intro.mp4');
});

t('search requires every term to match', () => {
  assert.strictEqual(idx.search(index, 'intro zzzzz').length, 0);
  assert.ok(idx.search(index, 'montaj intro').length >= 1);
});

t('search can filter by kind', () => {
  const vids = idx.search(index, 'montaj', { kind: 'video' });
  assert.ok(vids.length >= 2);
  assert.ok(vids.every(v => v.kind === 'video'));
});

t('brief is short and never dumps the file list', () => {
  const b = idx.brief(index, [{ name: 'Safari' }]);
  assert.ok(b.includes('montaj'), 'should name projects');
  assert.ok(b.length < 4000, 'brief too long: ' + b.length);
  assert.ok(!b.includes('intro.mp4'), 'individual files must not leak into every prompt');
});

console.log('\nlib/mac-actions.js — safety boundaries');

const ctx = { getIndex: () => index, getApps: () => [], writeRoots: () => [path.join(ROOT, 'Desktop'), path.join(ROOT, 'Documents')] };

t('writing outside the allowed roots is refused', () => {
  assert.throws(() => acts.assertWritable('/etc/passwd', ctx.writeRoots()), /tashqarida|maxfiy/);
  assert.throws(() => acts.assertWritable(path.join(ROOT, 'Library/Keychains/db'), ctx.writeRoots()), /tashqarida|maxfiy/);
});

t('writing inside an allowed root is fine', () => {
  const p = acts.assertWritable(path.join(ROOT, 'Desktop/yangi.txt'), ctx.writeRoots());
  assert.ok(p.endsWith('yangi.txt'));
});

t('a path that escapes with .. is still refused', () => {
  assert.throws(() => acts.assertWritable(path.join(ROOT, 'Desktop/../../etc/x'), ctx.writeRoots()), /tashqarida/);
});

t('reading a credential file is refused even by full path', () => {
  assert.throws(() => acts.assertReadable(path.join(ROOT, '.ssh/id_rsa')), /maxfiy/);
});

t('danger flags are set on exactly the destructive tools', () => {
  const danger = acts.TOOLS.filter(x => x.danger).map(x => x.name).sort();
  // Running arbitrary JavaScript in his logged-in browser belongs on this list too, and so
  // does arbitrary ExtendScript inside a project he has open and unsaved.
  // 1.19.0: xabar/xat yuborish (tashqariga ketadi), quvvat (ish yo'qolishi mumkin),
  // chiqindini bo'shatish (qaytarilmaydi) ham shu ro'yxatda.
  // 1.21.0: kalendar tadbirini ko'chirish/o'chirish, kesh tozalash (savatga), internetdan fayl
  // yuklash, dasturni majburan yopish (saqlanmagan ish), xat bilan amal va qo'ng'iroq
  // (tashqariga ketadi) ham shu ro'yxatda.
  // 1.22.0: dasturni butunlay o'chirish, xotiradan fakt o'chirish (qaytarilmaydi), chop etish
  // (qog'oz va siyoh ketadi), tanlangan matnni almashtirish (egasining ishi ustiga yoziladi) va
  // DNS almashtirish (butun tarmoq) ham shu ro'yxatda.
  // 1.23.0: PDF/rasm/media vositalari YANGI fayl yozadi va mavjud faylning ustiga chiqishi
  // mumkin — shuning uchun ular ham danger (media_info va screen_time faqat O'QIYDI, danger emas).
  // 1.24.0: file_manage fayl nomini/ruxsatini o'zgartiradi va fayl ko'chiradi, office_doc esa
  // yangi fayl yozadi — ikkisi ham danger. access_setting, crash_reports, icloud_status,
  // mic_level, pick_color, photo_place, contacts_extra, app_status faqat O'QIYDI yoki bo'lim
  // ochadi — danger EMAS.
  // 1.25.0: file_tools fayl bo'ladi/qo'shadi/nomini o'zgartiradi, trash_restore savatdan
  // qaytaradi (mavjud fayl ustiga chiqishi mumkin), my_voice_file yangi mp3 yozadi —
  // uchtasi ham danger. sound_check/sound_settings/play_sound/my_voice_say/my_voice_status
  // va o'quvchi vositalar (file_holder, text_stat, notify_manage, world_time, tidy_scan)
  // hech narsa yozmaydi — danger EMAS.
  assert.deepStrictEqual(danger, ['adobe_script', 'app_uninstall', 'calendar_add', 'calendar_move',
    'claude_code_task', 'clean_caches', 'download_file', 'empty_trash', 'file_manage', 'file_tools',
    'force_quit_app', 'image_action', 'mail_action', 'mail_send', 'make_call', 'media_convert',
    'memory_forget', 'message_send', 'my_voice_file', 'office_doc', 'pdf_action', 'power_action',
    'print_file', 'replace_selection', 'run_applescript', 'run_shell', 'run_web_js', 'set_dns',
    'sleep_mac', 'telegram_call', 'telegram_write', 'trash_file', 'trash_restore', 'type_text', 'write_text_file']);
  assert.ok(!acts.isDanger('search_files'));
  assert.ok(acts.isDanger('trash_file'));
});

t('every declared tool has an implementation and a schema', () => {
  for (const tool of acts.TOOLS) {
    assert.ok(acts.impl[tool.name], 'no implementation: ' + tool.name);
    assert.ok(tool.description && tool.description.length > 8, 'weak description: ' + tool.name);
    assert.strictEqual(tool.parameters.type, 'OBJECT', tool.name);
    for (const req of (tool.parameters.required || [])) {
      assert.ok(tool.parameters.properties[req], `${tool.name}: required "${req}" is not declared`);
    }
  }
});

t('describe gives a readable Uzbek question for every dangerous tool', () => {
  for (const tool of acts.TOOLS.filter(x => x.danger)) {
    const q = acts.describe(tool.name, { file: '/a/b.txt', title: 'x', when: 'y', text: 'z', script: 's', command: 'c' });
    assert.ok(q && q.length > 8 && /\?/.test(q), tool.name + ': ' + q);
  }
});

t('move_file actually moves inside the sandbox', async () => {
  const from = mk('Desktop/ko-chir.txt', 'hello');
  const r = await acts.execute('move_file', { from, to: path.join(ROOT, 'Documents') }, ctx);
  assert.ok(fs.existsSync(r.to) && !fs.existsSync(from));
});

t('move_file will not overwrite an existing file', async () => {
  mk('Desktop/dup.txt', 'a'); mk('Documents/dup.txt', 'b');
  await assert.rejects(
    acts.execute('move_file', { from: path.join(ROOT, 'Desktop/dup.txt'), to: path.join(ROOT, 'Documents/dup.txt') }, ctx),
    /allaqachon/);
});

t('read_text_file reads inside the sandbox', async () => {
  const r = await acts.execute('read_text_file', { file: path.join(ROOT, 'Documents/xat.txt') }, ctx);
  assert.strictEqual(r.text, 'salom dunyo');
});

t('search_files tool returns index hits', async () => {
  const r = await acts.execute('search_files', { query: 'intro' }, ctx);
  assert.ok(r.count >= 1 && r.files[0].name === 'intro.mp4');
});

t('an unknown tool name is rejected', async () => {
  await assert.rejects(acts.execute('rm_rf_everything', {}, ctx), /Noma/);
});

console.log('\nlib/claude.js — agent loop');

const http = require('http');
let server, scripted = [], seen = [];

t('setup: stub Claude', async () => {
  server = http.createServer((req, res) => {
    let b = ''; req.on('data', c => b += c);
    req.on('end', () => {
      seen.push(JSON.parse(b || '{}'));
      const next = scripted.shift() || { content: [{ type: 'text', text: 'tugadi' }], stop_reason: 'end_turn' };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(next));
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const real = global.fetch;
  global.fetch = (u, i) => real(String(u).replace('https://api.anthropic.com/v1', `http://127.0.0.1:${port}/v1`), i);
});

t('agent calls a tool, sees the result and then answers', async () => {
  scripted = [
    { model: 'claude-sonnet-5-5', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'tu_1', name: 'search_files', input: { query: 'intro' } }] },
    { model: 'claude-sonnet-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Topdim: intro.mp4' }] },
  ];
  seen = [];
  const calls = [];
  const r = await claude.chatAgent({
    apiKey: 'k', model: 'claude-sonnet-5-5', system: 'SYS',
    messages: [{ role: 'user', content: 'intro faylini top' }],
    tools: acts.TOOLS,
    onTool: async (name, args) => { calls.push([name, args]); return { ok: true, result: { count: 1, files: [{ name: 'intro.mp4' }] } }; },
  });
  assert.strictEqual(r.reply, 'Topdim: intro.mp4');
  assert.deepStrictEqual(calls[0], ['search_files', { query: 'intro' }]);
  assert.strictEqual(r.toolsUsed.length, 1);
  // second request must carry the assistant turn and the tool_result
  const second = seen[1];
  assert.strictEqual(second.messages[1].role, 'assistant');
  assert.strictEqual(second.messages[2].content[0].type, 'tool_result');
  assert.strictEqual(second.messages[2].content[0].tool_use_id, 'tu_1');
});

t('a refused tool is reported back as an error, not silently dropped', async () => {
  scripted = [
    { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'tu_2', name: 'trash_file', input: { file: '/x' } }] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Mayli, o‘chirmadim.' }] },
  ];
  seen = [];
  const r = await claude.chatAgent({
    apiKey: 'k', messages: [{ role: 'user', content: 'o‘chir' }], tools: acts.TOOLS,
    onTool: async () => ({ ok: false, error: 'Foydalanuvchi ruxsat bermadi' }),
  });
  const block = seen[1].messages[2].content[0];
  assert.strictEqual(block.is_error, true);
  assert.ok(/ruxsat bermadi/.test(block.content));
  assert.strictEqual(r.toolsUsed[0].ok, false);
});

t('a screenshot result is passed back as an image block', async () => {
  scripted = [
    { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'tu_3', name: 'take_screenshot', input: {} }] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Ko‘rdim.' }] },
  ];
  seen = [];
  await claude.chatAgent({
    apiKey: 'k', messages: [{ role: 'user', content: 'ekranimga qara' }], tools: acts.TOOLS,
    onTool: async () => ({ ok: true, result: { image: { mediaType: 'image/png', base64: 'AAAA' }, note: 'olindi' } }),
  });
  const content = seen[1].messages[2].content[0].content;
  assert.strictEqual(content[0].type, 'image');
  assert.strictEqual(content[0].source.media_type, 'image/png');
});

t('tool declarations convert to Claude input_schema', () => {
  const ct = claude.toClaudeTools(acts.TOOLS);
  assert.strictEqual(ct.length, acts.TOOLS.length);
  for (const c of ct) {
    assert.ok(c.name && c.description);
    assert.strictEqual(c.input_schema.type, 'object');
    assert.ok(c.input_schema.properties, c.name + ' lost its properties');
  }
});

t('the loop stops instead of spinning forever', async () => {
  scripted = Array.from({ length: 30 }, () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'x', name: 'whats_open', input: {} }] }));
  let n = 0;
  const r = await claude.chatAgent({
    apiKey: 'k', messages: [{ role: 'user', content: 'loop' }], tools: acts.TOOLS,
    maxRounds: 4, onTool: async () => { n++; return { ok: true, result: {} }; },
  });
  assert.ok(n <= 4, 'ran ' + n + ' tools');
  assert.ok(r.truncated, 'should report that it was cut short');
});

console.log('\nthe prompt conflict that made Jarvis look dead');

const gemProm = require('../lib/gemini');
const BASE = { settings: { aiName: 'AI Suhbat', language: 'auto', traits: {} }, memory: null, engine: 'claude-text' };

t('agent turns never ask for the non-existent "javob" tool', () => {
  const p2 = gemProm.buildSystemPrompt({ ...BASE, agent: true });
  assert.ok(!/"javob" vositasini ishlat/.test(p2),
    'naming a tool that is not attached makes the model ignore the real ones');
  assert.ok(/oddiy matn bilan javob ber/.test(p2), 'it should just ask for plain text');
});

t('non-agent turns still use the javob tool for structured output', () => {
  const p2 = gemProm.buildSystemPrompt({ ...BASE, agent: false });
  assert.ok(/"javob" vositasini ishlat/.test(p2));
  assert.ok(!/mood/.test(p2), 'mood tracking is gone (1.12) and must not be requested');
});

t('the agent prompt and the Mac tool list do not contradict each other', () => {
  const p2 = gemProm.buildSystemPrompt({ ...BASE, agent: true });
  const names = acts.TOOLS.map(x => x.name);
  assert.ok(!names.includes('javob'), 'there is genuinely no javob tool in agent mode');
  assert.ok(!/vosita/.test(p2.split('JAVOB FORMATI')[1] || ''), 'the format line must not mention a tool');
});

console.log('\nmain.js — what the model is told about its own abilities');

const fs2 = require('fs');
const mainSrc = fs2.readFileSync(require('path').join(__dirname, '..', 'main.js'), 'utf8');

t('when Jarvis is OFF the model is told to point at the switch, not to deny', () => {
  // Anchor on the off-state branch itself; other `if (!s.jarvis` guards exist elsewhere.
  const j = mainSrc.indexOf("if (!s.jarvis && process.platform === 'darwin')");
  const block = mainSrc.slice(j, mainSrc.indexOf('\n    }', j));
  assert.ok(/Jarvis rejimi/.test(block), 'should name the mode');
  assert.ok(/Kompyuterim/.test(block), 'should name the panel the switch lives in');
  assert.ok(/AYTMA/.test(block), 'should forbid the "I cannot" answer');
});

t('when Jarvis is ON the model is forbidden from demurring', () => {
  const i = mainSrc.indexOf('function jarvisPromptBlock');
  const block = mainSrc.slice(i, i + 2200);
  assert.ok(/ROSTDAN ish bajara olasan/.test(block), 'should assert the capability plainly');
  assert.ok(/faqat suhbatdoshman.*aytma|aytma/.test(block));
});

t('kinodagidek: jarayonni birinchi shaxsda qadam-baqadam aytib boradi', () => {
  // He asked for running first-person commentary across the whole workflow, not only Telegram.
  const i = mainSrc.indexOf('function jarvisPromptBlock');
  const block = mainSrc.slice(i, i + 4000);
  assert.ok(/KINODAGIDEK/.test(block), 'kino uslubidagi aytib borish qoidasi yo‘q');
  assert.ok(/say_progress/.test(block), 'say_progress bilan aytishi kerak');
  assert.ok(/birinchi shaxsda/.test(block), 'birinchi shaxs talab qilinmagan');
  assert.ok(/HAR QANDAY/.test(block), 'faqat Telegramga bog‘lanib qolgan');
  // The old "narrate only each stage, keep it rare" wording must be gone — it fought this.
  assert.ok(!/Har qadamda emas — \n?\s*har bosqichda/.test(block), 'eski kamaytiruvchi qoida qolgan');
});

t('buyruq darhol qabul qilinadi — qotib qolgandek tuyulmaydi', () => {
  assert.ok(/ACK_LINES/.test(mainSrc) && /function ackLine/.test(mainSrc), 'darhol javob (ack) yo‘q');
  const i = mainSrc.indexOf('await understandCommand(s, said, history');
  assert.ok(i > 0, 'jarvis ovoz oqimi topilmadi');
  // The ack must be sent before the understand call so it fills the silent gap.
  assert.ok(/hamdard:progress', \{ text: ackLine\(\), speak: true \}/.test(mainSrc.slice(i - 700, i)), 'ack tushunishdan oldin yuborilmaydi');
  assert.ok(/timeoutMs: 4500/.test(mainSrc), 'tushunish vaqti cheklanmagan — uzoq qotishi mumkin');
});

t('the self-test covers the whole chain', () => {
  const i = mainSrc.indexOf("ipcMain.handle('jarvis:selfTest'");
  assert.ok(i > 0, 'self-test handler should exist');
  const block = mainSrc.slice(i, i + 3000);
  for (const probe of ['Jarvis rejimi yoqilgan', 'Claude kaliti', 'Indeks', 'list_folder', 'Claude vositani chaqirdi']) {
    assert.ok(block.includes(probe), 'self-test should check: ' + probe);
  }
});

t('the agent turn passes agent:true so the prompts match the tools', () => {
  assert.ok(/agent: jarvisOn/.test(mainSrc), 'buildSystemPrompt must be told it is an agent turn');
});

t('suhbatni foydalanuvchi boshlaydi, AI emas', () => {
  // Being greeted every time you press the button is noise, and he asked for it gone. With
  // games removed there is no longer any case where the assistant opens.
  const eng = fs2.readFileSync(require('path').join(__dirname, '..', 'renderer', 'engines.js'), 'utf8');
  assert.ok(!/GREETING_TRIGGER/.test(eng), 'salomlashish matni hamon bor');
  assert.ok(!/greeting/.test(eng), 'salomlashish yo‘li hamon bor');
  const app2 = fs2.readFileSync(require('path').join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
  assert.ok(!/greeting/.test(app2), 'app.js da salomlashish qolgan');
});

t('ko‘rsatma ham suhbatni boshlamaslikni aytadi', () => {
  const g = fs2.readFileSync(require('path').join(__dirname, '..', 'lib', 'gemini.js'), 'utf8');
  assert.strictEqual((g.match(/SUHBATNI SEN BOSHLAMAYSAN/g) || []).length, 2,
    'ikkala tarmoqda ham aytilishi kerak');
  assert.ok(!/Suhbat boshlanganda birinchi bo‘lib qisqa, iliq/.test(g), 'eski ko‘rsatma qolgan');
});

t('jimlik turtkisi butunlay olib tashlangan', () => {
  // He asked for it gone in 1.12: the assistant never speaks unprompted in a conversation.
  const eng = fs2.readFileSync(require('path').join(__dirname, '..', 'renderer', 'engines.js'), 'utf8');
  assert.ok(!/checkSilence|SILENCE_NUDGE|nudgeTimer/.test(eng), 'turtki hamon bor');
});

t('the Live engines are given the Mac tools, not just the games', () => {
  const app = fs2.readFileSync(require('path').join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
  assert.ok(/async function liveTools\(\)/.test(app), 'there should be one place that builds the Live tool list');
  assert.ok(/api\.jarvis\.tools\(\)/.test(app), 'it should fetch the Mac tool declarations');
  assert.ok(!/tools: G\.TOOL_DECLARATIONS,/.test(app), 'the Gemini Live call must no longer pass games only');
  assert.ok(/tools: await liveTools\(\)/.test(app), 'Gemini Live should use the combined list');
});

t('tool calls are routed to the Mac tools', () => {
  const app = fs2.readFileSync(require('path').join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
  assert.ok(!/GAME_TOOLS/.test(app), 'games are gone; nothing to tell apart');
  assert.ok(/async function handleToolCall/.test(app), 'the handler has to be async to cross to main');
  assert.ok(/api\.jarvis\.runTool\(name, args\)/.test(app));
});

t('the Live engine awaits tool results instead of replying instantly', () => {
  const eng = fs2.readFileSync(require('path').join(__dirname, '..', 'renderer', 'engines.js'), 'utf8');
  // One Live engine now (OpenAI Realtime was removed in 1.12).
  assert.strictEqual((eng.match(/async handleMessage\(m\)/g) || []).length, 1, 'one Live engine');
  assert.ok(!/response = this\.c\.onToolCall \? this\.c\.onToolCall/.test(eng), 'no synchronous call left');
  assert.strictEqual((eng.match(/await this\.c\.onToolCall/g) || []).length, 1);
});

t('the Live system prompt carries the Jarvis briefing', () => {
  const i = mainSrc.indexOf("ipcMain.handle('gemini:liveSystemPrompt'");
  const block = mainSrc.slice(i, i + 700);
  assert.ok(/jarvisPromptBlock/.test(block), 'Live needs the same briefing Claude gets');
});

t('a finished scan switches Jarvis on by itself', () => {
  const i = mainSrc.indexOf("ipcMain.handle('jarvis:scan'");
  const block = mainSrc.slice(i, i + 2500);
  assert.ok(/patch\.jarvis = true/.test(block), 'scanning should enable the mode');
  assert.ok(/turnedOn/.test(block), 'and report it so the UI can say so');
});

t('teardown', async () => { await new Promise(r => server.close(r)); fs.rmSync(ROOT, { recursive: true, force: true }); });

run().then(() => { console.log(`\n${pass} ok, ${fail} fail`); process.exit(fail ? 1 : 0); });
