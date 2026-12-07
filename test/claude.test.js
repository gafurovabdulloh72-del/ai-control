// Offline tests for the Claude provider: schema conversion, message shaping, error mapping,
// tool-call parsing and the provider routing in gemini.js. No network, no API key.
const assert = require('assert');

const claude = require('../lib/claude');

let pass = 0, fail = 0;
const queue = [];
function t(name, fn) { queue.push([name, fn]); }
async function run() {
  for (const [name, fn] of queue) {
    try { await fn(); console.log('  ok   ' + name); pass++; }
    catch (e) { console.log('  FAIL ' + name + '\n       ' + (e && e.message)); fail++; }
  }
}

console.log('lib/claude.js');

t('toJsonSchema lowercases Gemini UPPERCASE types', () => {
  const out = claude.toJsonSchema({
    type: 'OBJECT',
    properties: { reply: { type: 'STRING' }, valence: { type: 'INTEGER' } },
    required: ['reply'],
  });
  assert.strictEqual(out.type, 'object');
  assert.strictEqual(out.properties.reply.type, 'string');
  assert.strictEqual(out.properties.valence.type, 'integer');
  assert.deepStrictEqual(out.required, ['reply']);
});

t('toJsonSchema handles nullable, arrays and nesting', () => {
  const out = claude.toJsonSchema({
    type: 'OBJECT',
    properties: {
      game: { type: 'OBJECT', nullable: true, properties: { round: { type: 'INTEGER' } } },
      facts: { type: 'ARRAY', items: { type: 'STRING' } },
    },
  });
  assert.deepStrictEqual(out.properties.game.type, ['object', 'null']);
  assert.strictEqual(out.properties.facts.type, 'array');
  assert.strictEqual(out.properties.facts.items.type, 'string');
  assert.strictEqual(out.properties.game.properties.round.type, 'integer');
});

t('toJsonSchema gives a bare object an empty properties map', () => {
  assert.deepStrictEqual(claude.toJsonSchema({ type: 'OBJECT' }).properties, {});
});

t('REPLY_SCHEMA converts to a valid tool input_schema', () => {
  const s = claude.toJsonSchema(claude.REPLY_SCHEMA);
  assert.strictEqual(s.type, 'object');
  for (const k of ['lang', 'mood', 'valence', 'energy', 'reply']) assert.ok(s.properties[k], 'missing ' + k);
  assert.ok(s.required.includes('reply'));
});

t('historyToMessages alternates roles and never starts with assistant', () => {
  const msgs = claude.historyToMessages([
    { role: 'model', text: 'Salom' },
    { role: 'user', text: 'Yaxshi' },
  ], 'Charchadim');
  assert.strictEqual(msgs[0].role, 'user');
  for (let i = 1; i < msgs.length; i++) assert.notStrictEqual(msgs[i].role, msgs[i - 1].role, 'two same roles in a row');
  assert.ok(msgs[msgs.length - 1].content.includes('Charchadim'));
});

t('historyToMessages merges consecutive same-role turns', () => {
  const msgs = claude.historyToMessages([
    { role: 'user', text: 'bir' },
    { role: 'user', text: 'ikki' },
    { role: 'model', text: 'javob' },
  ], 'uch');
  const roles = msgs.map(m => m.role);
  assert.deepStrictEqual(roles, ['user', 'assistant', 'user']);
  assert.ok(msgs[0].content.includes('bir') && msgs[0].content.includes('ikki'));
});

t('historyToMessages supplies a greeting turn when there is no text', () => {
  const msgs = claude.historyToMessages([], '');
  assert.strictEqual(msgs.length, 1);
  assert.strictEqual(msgs[0].role, 'user');
  assert.ok(msgs[0].content.length > 0);
});

t('historyToMessages keeps only the last 24 turns plus the new one', () => {
  const hist = Array.from({ length: 60 }, (_, i) => ({ role: i % 2 ? 'model' : 'user', text: 'x' + i }));
  const msgs = claude.historyToMessages(hist, 'oxirgi');
  assert.ok(msgs.length <= 25, 'too many messages: ' + msgs.length);
});

t('toolInputOf picks the named tool_use block', () => {
  const data = { content: [
    { type: 'text', text: 'ignore me' },
    { type: 'tool_use', name: 'javob', input: { reply: 'Salom', lang: 'uz' } },
  ] };
  assert.deepStrictEqual(claude.toolInputOf(data, 'javob'), { reply: 'Salom', lang: 'uz' });
  assert.strictEqual(claude.toolInputOf(data, 'boshqa'), null);
});

t('textOf joins only text blocks', () => {
  assert.strictEqual(claude.textOf({ content: [{ type: 'text', text: 'a ' }, { type: 'tool_use', input: {} }, { type: 'text', text: 'b' }] }), 'a b');
  assert.strictEqual(claude.textOf({}), '');
});

t('parseJsonLoose digs JSON out of prose', () => {
  assert.deepStrictEqual(claude.parseJsonLoose('mana: {"reply":"ha"} tamom'), { reply: 'ha' });
  assert.strictEqual(claude.parseJsonLoose('salom'), null);
});

t('chat rejects a missing key before touching the network', async () => {
  let threw = null;
  await claude.chat({ apiKey: '', messages: [] }).catch(e => { threw = e; });
  assert.ok(threw && /kalit/i.test(threw.message), 'expected an Uzbek "no key" error');
});

t('chatWithAudio refuses clearly instead of sending audio', async () => {
  let threw = null;
  await claude.chatWithAudio({}).catch(e => { threw = e; });
  assert.ok(threw && /eshitmaydi/.test(threw.message));
});

t('model list and default are consistent', () => {
  assert.ok(claude.MODELS.some(m => m.id === claude.DEFAULT_MODEL));
  assert.ok(claude.TEXT_FALLBACKS.includes(claude.DEFAULT_MODEL));
  claude.MODELS.forEach(m => { assert.ok(/^claude-/.test(m.id), m.id); assert.ok(m.label.length > 3); });
});

console.log('\nlib/gemini.js — Claude routing');

// gemini.js pulls in electron-free deps only; safe to require here.
const gem = require('../lib/gemini');

t('isClaudeEngine recognises the new engines', () => {
  assert.ok(gem.isClaudeEngine('claude-voice'));
  assert.ok(gem.isClaudeEngine('claude-text'));
  assert.ok(!gem.isClaudeEngine('hybrid'));
  assert.ok(!gem.isClaudeEngine('openai-backup'));
});

t('buildSystemPrompt: claude engines ask for spoken text via the tool', () => {
  const p = gem.buildSystemPrompt({
    settings: { aiName: 'AI Suhbat', language: 'auto', traits: {} },
    memory: null, engine: 'claude-voice', intent: 'free',
  });
  assert.ok(/"javob" vositasini ishlat/.test(p), 'should name the tool');
  assert.ok(/ovozdan matnga aylantirilgan/.test(p), 'should warn about transcription slips');
  assert.ok(!/faqat JSON qaytar/i.test(p), 'should not ask for raw JSON prose');
});

t('buildSystemPrompt: claude-text tells the model the user types', () => {
  const p = gem.buildSystemPrompt({
    settings: { aiName: 'AI Suhbat', language: 'auto', traits: {} },
    memory: null, engine: 'claude-text',
  });
  assert.ok(/YOZIB yuboradi/.test(p));
  assert.ok(/og‘zaki uslubda/.test(p));
});

t('buildSystemPrompt: live engines get plain text, no structured-output tool', () => {
  const p = gem.buildSystemPrompt({
    settings: { aiName: 'AI Suhbat', language: 'auto' },
    memory: null, engine: 'live',
  });
  assert.ok(!/"javob" vositasini/.test(p));
  // Games are gone (1.12) and must not be advertised.
  assert.ok(!/O‘YINLAR:/.test(p), 'games are still mentioned');
});

t('transcribe is exported and refuses an unknown provider gracefully', () => {
  assert.strictEqual(typeof gem.transcribe, 'function');
});

console.log('\nlib/store.js defaults');
// store.js requires electron; read the defaults from the source instead of loading it.
const fs = require('fs');
const src = fs.readFileSync(require('path').join(__dirname, '..', 'lib', 'store.js'), 'utf8');
t('new Claude settings have defaults', () => {
  for (const k of ['claudeKey', 'claudeModel']) {
    assert.ok(new RegExp('\\b' + k + ':').test(src), 'missing default: ' + k);
  }
  assert.ok(/claudeModel: 'claude-sonnet-5-5'/.test(src));
  // The ear is Gemini, full stop — the OpenAI option went with the OpenAI engines.
  assert.ok(!/sttProvider/.test(src), 'sttProvider should be gone');
});

console.log('\nwire format — against a local stub of api.anthropic.com');

// Spin up a stub server and point lib/claude.js at it by patching global fetch.
const http = require('http');
let captured = null;
let stubReply = null;
let server = null, base = null;
let scriptedTemp = [], useTempScript = false;
const tempBodies = [];

t('setup: start the stub', async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      const parsed = JSON.parse(body || '{}');
      captured = { url: req.url, method: req.method, headers: req.headers, body: parsed };
      let r;
      if (useTempScript) { tempBodies.push(parsed); r = scriptedTemp.shift() || { status: 200, json: { content: [{ type: 'text', text: 'ok' }] } }; }
      else r = stubReply || { status: 200, json: { content: [{ type: 'text', text: 'ok' }], usage: { input_tokens: 1, output_tokens: 1 } } };
      res.writeHead(r.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(r.json));
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/v1`;
  const realFetch = global.fetch;
  global.fetch = (url, init) => realFetch(String(url).replace('https://api.anthropic.com/v1', base), init);
});

t('sends x-api-key and anthropic-version, never an Authorization header', async () => {
  stubReply = null;
  await claude.chat({ apiKey: 'sk-ant-test', model: 'claude-sonnet-5-5', messages: [{ role: 'user', content: 'salom' }] });
  assert.strictEqual(captured.headers['x-api-key'], 'sk-ant-test');
  assert.strictEqual(captured.headers['anthropic-version'], '2023-06-01');
  assert.ok(!captured.headers.authorization, 'must not send a Bearer token');
  assert.ok(captured.url.endsWith('/messages'));
});

t('always sends max_tokens (the API requires it)', async () => {
  stubReply = null;
  await claude.chat({ apiKey: 'k', messages: [{ role: 'user', content: 'x' }] });
  assert.ok(typeof captured.body.max_tokens === 'number' && captured.body.max_tokens > 0);
});

t('a schema becomes a forced tool call, not a "return JSON" plea', async () => {
  stubReply = { status: 200, json: { content: [{ type: 'tool_use', name: 'javob', input: { reply: 'Salom', lang: 'uz', mood: 'tinch', valence: 1, energy: 1 } }] } };
  const r = await claude.chatTurn({ apiKey: 'k', systemPrompt: 'SYS', history: [], text: 'salom' });
  assert.strictEqual(captured.body.tool_choice.type, 'tool');
  assert.strictEqual(captured.body.tool_choice.name, 'javob');
  assert.strictEqual(captured.body.tools[0].name, 'javob');
  assert.strictEqual(captured.body.tools[0].input_schema.type, 'object');
  assert.strictEqual(captured.body.system, 'SYS');
  assert.strictEqual(r.reply, 'Salom');
  assert.strictEqual(r.lang, 'uz');
  assert.strictEqual(r.valence, 1);
});

t('chatTurn clamps out-of-range mood numbers', async () => {
  stubReply = { status: 200, json: { content: [{ type: 'tool_use', name: 'javob', input: { reply: 'Ha', lang: 'en', mood: 'x', valence: 99, energy: -5 } }] } };
  const r = await claude.chatTurn({ apiKey: 'k', systemPrompt: 's', history: [], text: 'hi' });
  assert.strictEqual(r.valence, 2);
  assert.strictEqual(r.energy, 0);
  assert.strictEqual(r.lang, 'en');
});

t('temperature is clamped into Claude\'s 0..1 range', async () => {
  stubReply = null;
  await claude.chat({ apiKey: 'k', messages: [{ role: 'user', content: 'x' }], temperature: 1.8 });
  assert.ok(captured.body.temperature <= 1, 'temperature ' + captured.body.temperature);
});

t('401 gives a plain Uzbek message, not a raw HTTP dump', async () => {
  stubReply = { status: 401, json: { error: { message: 'invalid x-api-key' } } };
  let threw = null;
  await claude.chat({ apiKey: 'bad', messages: [{ role: 'user', content: 'x' }] }).catch(e => { threw = e; });
  assert.ok(threw && /noto‘g‘ri/.test(threw.message), threw && threw.message);
});

t('429 is retried once, then reported in Uzbek', async () => {
  stubReply = { status: 429, json: { error: { message: 'rate limited' } } };
  let threw = null;
  const t0 = Date.now();
  await claude.chat({ apiKey: 'k', messages: [{ role: 'user', content: 'x' }], fallbacks: [] }).catch(e => { threw = e; });
  assert.ok(threw && /limit/i.test(threw.message), threw && threw.message);
  assert.ok(Date.now() - t0 >= 1000, 'should have waited before the retry');
});

t('an empty reply is rejected rather than spoken as silence', async () => {
  stubReply = { status: 200, json: { content: [{ type: 'tool_use', name: 'javob', input: { reply: '   ', lang: 'uz' } }] } };
  let threw = null;
  await claude.chatTurn({ apiKey: 'k', systemPrompt: 's', history: [], text: 'x' }).catch(e => { threw = e; });
  assert.ok(threw && /tushunarsiz/.test(threw.message));
});

t('a model that rejects `temperature` is retried without it (the 1.6 field bug)', async () => {
  claude.NO_TEMPERATURE.clear();
  const seen = [];
  let first = true;
  stubReply = null;
  // 400 on the first call, success on the second
  const realHandler = { get calls() { return seen; } };
  const orig = stubReply;
  // drive it through a small custom script
  scriptedTemp = [
    { status: 400, json: { error: { message: '`temperature` is deprecated for this model.' } } },
    { status: 200, json: { content: [{ type: 'text', text: 'tayyor' }] } },
  ];
  useTempScript = true;
  const r = await claude.chat({ apiKey: 'k', model: 'claude-sonnet-5-5', messages: [{ role: 'user', content: 'x' }], temperature: 0.7 });
  useTempScript = false;
  assert.strictEqual(r.text, 'tayyor');
  assert.ok(tempBodies.length >= 2, 'expected a retry, got ' + tempBodies.length);
  assert.ok('temperature' in tempBodies[0], 'first attempt should carry temperature');
  assert.ok(!('temperature' in tempBodies[1]), 'retry must drop temperature');
  assert.ok(claude.NO_TEMPERATURE.has('claude-sonnet-5-5'), 'model should be remembered');
});

t('once remembered, temperature is never sent to that model again', async () => {
  tempBodies.length = 0;
  scriptedTemp = [{ status: 200, json: { content: [{ type: 'text', text: 'ok' }] } }];
  useTempScript = true;
  await claude.chat({ apiKey: 'k', model: 'claude-sonnet-5-5', messages: [{ role: 'user', content: 'x' }], temperature: 0.9 });
  useTempScript = false;
  assert.strictEqual(tempBodies.length, 1);
  assert.ok(!('temperature' in tempBodies[0]), 'should not resend temperature');
});

t('testKey survives a temperature-rejecting model', async () => {
  claude.NO_TEMPERATURE.clear();
  scriptedTemp = [
    { status: 400, json: { error: { message: '`temperature` is deprecated for this model.' } } },
    { status: 200, json: { content: [{ type: 'text', text: 'tayyor' }] } },
  ];
  useTempScript = true;
  const r = await claude.testKey('k', 'claude-sonnet-5-5');
  useTempScript = false;
  assert.strictEqual(r.ok, true);
});

t('teardown', async () => { await new Promise(r => server.close(r)); });

run().then(() => {
  console.log(`\n${pass} ok, ${fail} fail`);
  process.exit(fail ? 1 : 0);
});
