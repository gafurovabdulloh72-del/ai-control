// Tests for the hand-written Edge TTS client. The protocol bits (token, SSML, frame parsing,
// endpoint fallback) are checked against a local fake Edge server — no Microsoft, no network.
const assert = require('assert');
const crypto = require('crypto');
const http = require('http');
const { WebSocketServer } = require(require.resolve('ws', { paths: [require('path').join(__dirname, '..')] }));

const tts = require('../lib/edge-tts');

let pass = 0, fail = 0;
const queue = [];
const t = (n, f) => queue.push([n, f]);
async function run() {
  for (const [n, f] of queue) {
    try { await f(); console.log('  ok   ' + n); pass++; }
    catch (e) { console.log('  FAIL ' + n + '\n       ' + (e && e.message)); fail++; }
  }
}

console.log('lib/edge-tts.js — protocol');

t('secMsGec matches the documented Windows-ticks hash', () => {
  const now = 1765000000000;                        // fixed instant
  const secs = Math.floor(now / 1000) + 11644473600;
  const ticks = (secs - (secs % 300)) * 10000000;
  const expect = crypto.createHash('sha256')
    .update(`${ticks}6A5AA1D4EAFF4E9FB37E23D68491D6F4`).digest('hex').toUpperCase();
  assert.strictEqual(tts.secMsGec(now), expect);
  assert.match(tts.secMsGec(now), /^[0-9A-F]{64}$/);
});

t('secMsGec is stable inside a 5-minute bucket and changes across one', () => {
  const base = 1765000000000;
  assert.strictEqual(tts.secMsGec(base), tts.secMsGec(base + 60000), 'same bucket should match');
  assert.notStrictEqual(tts.secMsGec(base), tts.secMsGec(base + 400000), 'next bucket should differ');
});

t('SSML carries the voice, prosody and the right language', () => {
  const s = tts.buildSsml('Salom', 'uz-UZ-SardorNeural', { rate: '-8%', pitch: '-3Hz', volume: '+0%' });
  assert.ok(s.includes('xml:lang="uz-UZ"'), s);
  assert.ok(s.includes('name="uz-UZ-SardorNeural"'));
  assert.ok(s.includes('rate="-8%"') && s.includes('pitch="-3Hz"'));
  const en = tts.buildSsml('Hello', 'en-US-AndrewMultilingualNeural');
  assert.ok(en.includes('xml:lang="en-US"'));
});

t('SSML escapes characters that would break the XML', () => {
  const s = tts.buildSsml('5 < 6 & "ha" <script>', 'uz-UZ-SardorNeural');
  assert.ok(!/<script>/.test(s), 'raw tag leaked into SSML');
  assert.ok(s.includes('&lt;') && s.includes('&amp;') && s.includes('&quot;'));
});

t('prosody follows mood: low valence slows down, high energy speeds up', () => {
  const sad = tts.prosodyFor({ valence: -2, energy: 0 });
  const up = tts.prosodyFor({ valence: 2, energy: 2 });
  assert.ok(parseInt(sad.rate, 10) < 0, 'sad should be slower: ' + sad.rate);
  assert.ok(parseInt(up.rate, 10) > 0, 'excited should be faster: ' + up.rate);
  assert.ok(parseInt(sad.pitch, 10) < 0);
});

t('prosody stays inside safe bounds', () => {
  for (const v of [-2, -1, 0, 1, 2]) for (const e of [0, 1, 2]) {
    const p = tts.prosodyFor({ valence: v, energy: e });
    const r = parseInt(p.rate, 10), pi = parseInt(p.pitch, 10);
    assert.ok(r >= -15 && r <= 12, `rate ${r}`);
    assert.ok(pi >= -5 && pi <= 4, `pitch ${pi}`);
  }
});

t('audio frames are unwrapped, non-audio frames ignored', () => {
  const mk = (headers, body) => {
    const h = Buffer.from(headers, 'utf8');
    const head = Buffer.alloc(2); head.writeUInt16BE(h.length, 0);
    return Buffer.concat([head, h, Buffer.from(body)]);
  };
  const audio = tts.audioFromFrame(mk('X-RequestId:1\r\nPath:audio\r\n\r\n', 'SOUND'));
  assert.strictEqual(audio.toString(), 'SOUND');
  assert.strictEqual(tts.audioFromFrame(mk('Path:audio.metadata\r\n\r\n', 'meta')), null);
  assert.strictEqual(tts.audioFromFrame(Buffer.from([0])), null);
});

t('the new msedgeservices host is tried before the old bing one', () => {
  assert.strictEqual(tts.ENDPOINTS[0].name, 'msedgeservices');
  assert.ok(tts.ENDPOINTS[0].url.includes('api.msedgeservices.com'));
  assert.strictEqual(tts.ENDPOINTS[1].name, 'bing');
});

console.log('\nagainst a fake Edge server');

// A stand-in for Microsoft: speaks the protocol, and can be told to reject like the real one.
function fakeEdge({ reject = 0 } = {}) {
  const server = http.createServer();
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    if (reject) {
      socket.write(`HTTP/1.1 ${reject} Forbidden\r\nConnection: close\r\n\r\n`);
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      server.lastUrl = req.url;
      server.lastHeaders = req.headers;
      let gotConfig = false;
      ws.on('message', (raw) => {
        const msg = raw.toString('utf8');
        if (/Path:speech\.config/.test(msg)) { gotConfig = true; return; }
        if (/Path:ssml/.test(msg)) {
          server.lastSsml = msg.split('\r\n\r\n')[1];
          server.sawConfigFirst = gotConfig;
          const hdr = Buffer.from('X-RequestId:1\r\nPath:audio\r\n\r\n', 'utf8');
          const len = Buffer.alloc(2); len.writeUInt16BE(hdr.length, 0);
          ws.send(Buffer.concat([len, hdr, Buffer.from('AUDIODATA')]), { binary: true });
          ws.send('X-RequestId:1\r\nPath:turn.end\r\n\r\n{}');
        }
      });
    });
  });
  return server;
}

let srv1, srv2, origEndpoints;

t('setup: point the client at local servers', async () => {
  origEndpoints = tts.ENDPOINTS.slice();
});

t('a healthy endpoint returns the audio, config sent before ssml', async () => {
  const srv = fakeEdge();
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  tts.ENDPOINTS.length = 0;
  tts.ENDPOINTS.push({ name: 'local', url: `ws://127.0.0.1:${srv.address().port}/v1` });
  const buf = await tts.synthesize('Salom dunyo', 'uz-UZ-SardorNeural');
  assert.strictEqual(buf.toString(), 'AUDIODATA');
  assert.strictEqual(srv.sawConfigFirst, true, 'speech.config must precede ssml');
  assert.ok(srv.lastSsml.includes('uz-UZ-SardorNeural'));
  assert.ok(/Sec-MS-GEC=[0-9A-F]{64}/.test(srv.lastUrl), 'url must carry the token: ' + srv.lastUrl);
  assert.ok(/Sec-MS-GEC-Version=/.test(srv.lastUrl));
  assert.ok(/TrustedClientToken=/.test(srv.lastUrl));
  assert.strictEqual(srv.lastHeaders.origin, 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold');
  await new Promise(r => srv.close(r));
});

t('a 403 on the first host falls through to the second — the actual 1.6.2 failure', async () => {
  srv1 = fakeEdge({ reject: 403 });
  srv2 = fakeEdge();
  await new Promise(r => srv1.listen(0, '127.0.0.1', r));
  await new Promise(r => srv2.listen(0, '127.0.0.1', r));
  tts.ENDPOINTS.length = 0;
  tts.ENDPOINTS.push({ name: 'dead', url: `ws://127.0.0.1:${srv1.address().port}/v1` });
  tts.ENDPOINTS.push({ name: 'alive', url: `ws://127.0.0.1:${srv2.address().port}/v1` });
  const buf = await tts.synthesize('Salom', 'uz-UZ-SardorNeural');
  assert.strictEqual(buf.toString(), 'AUDIODATA');
  await new Promise(r => srv1.close(r));
  await new Promise(r => srv2.close(r));
});

t('when every host refuses, the error names them and explains 403 in Uzbek', async () => {
  const a = fakeEdge({ reject: 403 });
  const b = fakeEdge({ reject: 403 });
  await new Promise(r => a.listen(0, '127.0.0.1', r));
  await new Promise(r => b.listen(0, '127.0.0.1', r));
  tts.ENDPOINTS.length = 0;
  tts.ENDPOINTS.push({ name: 'bir', url: `ws://127.0.0.1:${a.address().port}/v1` });
  tts.ENDPOINTS.push({ name: 'ikki', url: `ws://127.0.0.1:${b.address().port}/v1` });
  let threw = null;
  await tts.synthesize('Salom', 'uz-UZ-SardorNeural').catch(e => { threw = e; });
  assert.ok(threw, 'should have thrown');
  assert.ok(/bir/.test(threw.message) && /ikki/.test(threw.message), threw.message);
  assert.ok(/403/.test(threw.message));
  assert.ok(/VPN|bermayapti/.test(threw.message), 'should explain, not just dump the code');
  await new Promise(r => a.close(r));
  await new Promise(r => b.close(r));
});

t('diagnose reports per-endpoint health', async () => {
  const good = fakeEdge();
  const bad = fakeEdge({ reject: 403 });
  await new Promise(r => good.listen(0, '127.0.0.1', r));
  await new Promise(r => bad.listen(0, '127.0.0.1', r));
  tts.ENDPOINTS.length = 0;
  tts.ENDPOINTS.push({ name: 'yaxshi', url: `ws://127.0.0.1:${good.address().port}/v1` });
  tts.ENDPOINTS.push({ name: 'yomon', url: `ws://127.0.0.1:${bad.address().port}/v1` });
  const rows = await tts.diagnose();
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(rows[0].ok, true);
  assert.ok(rows[0].bytes > 0);
  assert.strictEqual(rows[1].ok, false);
  assert.ok(/403/.test(rows[1].error));
  await new Promise(r => good.close(r));
  await new Promise(r => bad.close(r));
});

t('teardown', async () => {
  tts.ENDPOINTS.length = 0;
  origEndpoints.forEach(e => tts.ENDPOINTS.push(e));
  assert.strictEqual(tts.ENDPOINTS[0].name, 'msedgeservices');
});

run().then(() => { console.log(`\n${pass} ok, ${fail} fail`); process.exit(fail ? 1 : 0); });
