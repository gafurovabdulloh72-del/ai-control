// Free text-to-speech via Microsoft Edge's read-aloud service (it has native Uzbek voices).
//
// Written directly against the WebSocket protocol instead of through msedge-tts, because that
// library only knows the old speech.platform.bing.com host, which started answering 403.
// Microsoft moved the service to api.msedgeservices.com; we try the new host first and fall
// back to the old one, so whichever is alive on a given day still speaks.
const WebSocket = require('ws');
const crypto = require('crypto');

const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const GEC_VERSION = '1-143.0.3650.96';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0';
const ORIGIN = 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold';
const OUTPUT_FORMAT = 'audio-24khz-48kbitrate-mono-mp3';

const ENDPOINTS = [
  { name: 'msedgeservices', url: 'wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1' },
  { name: 'bing', url: 'wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1' },
];

const VOICES = {
  uz: [
    { id: 'uz-UZ-SardorNeural', label: 'Sardor (erkak)' },
    { id: 'uz-UZ-MadinaNeural', label: 'Madina (ayol)' },
  ],
  en: [
    { id: 'en-US-AndrewMultilingualNeural', label: 'Andrew (male, warm)' },
    { id: 'en-US-AvaMultilingualNeural', label: 'Ava (female, friendly)' },
    { id: 'en-US-BrianMultilingualNeural', label: 'Brian (male, calm)' },
    { id: 'en-US-EmmaMultilingualNeural', label: 'Emma (female, cheerful)' },
    { id: 'en-GB-RyanNeural', label: 'Ryan (British male)' },
    { id: 'en-GB-SoniaNeural', label: 'Sonia (British female)' },
  ],
};

function escapeXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

// Map the user's detected state to how the voice should sound (SSML prosody).
// valence: -2..2, energy: 0..2
function prosodyFor({ valence = 0, energy = 1 } = {}) {
  let rate = 0, pitch = 0;
  if (valence <= -1) { rate -= 8; pitch -= 3; }          // sad / tired / anxious -> slower, softer
  if (valence >= 2) { rate += 6; pitch += 2; }           // very happy -> livelier
  if (energy === 0) rate -= 6;                            // low energy -> slow down with them
  if (energy === 2 && valence >= 0) rate += 5;            // excited -> match energy
  rate = Math.max(-15, Math.min(12, rate));
  pitch = Math.max(-5, Math.min(4, pitch));
  return { rate: `${rate >= 0 ? '+' : ''}${rate}%`, pitch: `${pitch >= 0 ? '+' : ''}${pitch}Hz`, volume: '+0%' };
}

/** Microsoft's anti-abuse token: SHA-256 of (Windows ticks rounded to 5 min) + the client token. */
function secMsGec(now = Date.now()) {
  const secs = Math.floor(now / 1000) + 11644473600;      // unix -> Windows epoch
  const rounded = secs - (secs % 300);                    // 5-minute bucket
  const ticks = rounded * 10000000;                       // 100-nanosecond ticks
  return crypto.createHash('sha256').update(`${ticks}${TRUSTED_CLIENT_TOKEN}`).digest('hex').toUpperCase();
}

function connectionId() { return crypto.randomUUID().replace(/-/g, ''); }

function synthUrl(base) {
  return `${base}?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}`
    + `&Sec-MS-GEC=${secMsGec()}`
    + `&Sec-MS-GEC-Version=${GEC_VERSION}`
    + `&ConnectionId=${connectionId()}`;
}

function buildSsml(text, voice, prosody) {
  const p = prosody || prosodyFor();
  const lang = /^uz/i.test(voice) ? 'uz-UZ' : 'en-US';
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${lang}">`
    + `<voice name="${escapeXml(voice)}">`
    + `<prosody pitch="${p.pitch}" rate="${p.rate}" volume="${p.volume}">${escapeXml(text)}</prosody>`
    + `</voice></speak>`;
}

/**
 * Each binary frame is: 2-byte big-endian header length, the headers as text, then the payload.
 * Only frames whose headers say `Path:audio` carry sound.
 */
function audioFromFrame(buf) {
  if (buf.length < 2) return null;
  const headerLen = buf.readUInt16BE(0);
  if (headerLen + 2 > buf.length) return null;
  const headers = buf.slice(2, 2 + headerLen).toString('utf8');
  // Must be exactly `Path:audio` — `Path:audio.metadata` frames carry JSON, and letting one
  // through would splice text into the middle of the MP3.
  if (!/(?:^|\r\n)Path:\s*audio\s*(?:\r\n|$)/i.test(headers)) return null;
  return buf.slice(2 + headerLen);
}

function speakOnce(endpoint, text, voice, { timeoutMs = 9000, prosody } = {}) {
  return new Promise((resolve, reject) => {
    let ws;
    try {
      ws = new WebSocket(synthUrl(endpoint.url), {
        headers: {
          'User-Agent': UA,
          Origin: ORIGIN,
          'Accept-Encoding': 'gzip, deflate, br',
          'Accept-Language': 'en-US,en;q=0.9',
          Pragma: 'no-cache',
          'Cache-Control': 'no-cache',
        },
      });
    } catch (e) { return reject(new Error(`${endpoint.name}: ${e.message}`)); }

    const chunks = [];
    let settled = false;
    const finish = (err, buf) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(); } catch (_) {}
      err ? reject(err) : resolve(buf);
    };
    const timer = setTimeout(() => finish(new Error(`${endpoint.name}: vaqt tugadi`)), timeoutMs);

    ws.on('unexpected-response', (_req, res) => {
      finish(new Error(`${endpoint.name}: HTTP ${res.statusCode}`));
    });
    ws.on('error', (e) => finish(new Error(`${endpoint.name}: ${e.message}`)));

    ws.on('open', () => {
      const ts = new Date().toString();
      ws.send(
        `X-Timestamp:${ts}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n`
        + JSON.stringify({
          context: {
            synthesis: {
              audio: {
                metadataoptions: { sentenceBoundaryEnabled: 'false', wordBoundaryEnabled: 'false' },
                outputFormat: OUTPUT_FORMAT,
              },
            },
          },
        })
      );
      ws.send(
        `X-RequestId:${connectionId()}\r\nContent-Type:application/ssml+xml\r\n`
        + `X-Timestamp:${ts}Z\r\nPath:ssml\r\n\r\n${buildSsml(text, voice, prosody)}`
      );
    });

    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        const audio = audioFromFrame(Buffer.from(data));
        if (audio && audio.length) chunks.push(audio);
        return;
      }
      const text = data.toString('utf8');
      if (/Path:\s*turn\.end/i.test(text)) {
        const buf = Buffer.concat(chunks);
        if (!buf.length) return finish(new Error(`${endpoint.name}: bo‘sh audio qaytdi`));
        finish(null, buf);
      }
    });

    ws.on('close', () => {
      if (settled) return;
      const buf = Buffer.concat(chunks);
      buf.length ? finish(null, buf) : finish(new Error(`${endpoint.name}: ulanish uzildi`));
    });
  });
}

/**
 * Try each endpoint in turn; report every failure if none worked.
 *
 * The timeout used to be 30s per endpoint, so on a network where Microsoft refuses (403 is
 * normal from Uzbekistan) the app sat silent for a minute before even starting the fallback
 * voice. Nine seconds is longer than a healthy response ever takes and short enough that the
 * fallback still feels like an answer.
 */
async function synthesize(text, voice, opts = {}) {
  const errors = [];
  for (const endpoint of ENDPOINTS) {
    try {
      return await speakOnce(endpoint, text, voice, opts);
    } catch (e) {
      errors.push(e.message);
    }
  }
  const detail = errors.join(' | ');
  const hint = /HTTP 403/.test(detail)
    ? ' — Microsoft bu tarmoqdan ovozni bermayapti (403). VPN yoqib ko‘ring yoki boshqa ovoz manbasini tanlang.'
    : '';
  throw new Error('Ovoz olinmadi: ' + detail + hint);
}

/** Used by the settings panel: which endpoint actually answers right now. */
async function diagnose() {
  const out = [];
  for (const endpoint of ENDPOINTS) {
    const t0 = Date.now();
    try {
      const buf = await speakOnce(endpoint, 'Salom', VOICES.uz[0].id, { timeoutMs: 15000 });
      out.push({ endpoint: endpoint.name, ok: true, bytes: buf.length, ms: Date.now() - t0 });
    } catch (e) {
      out.push({ endpoint: endpoint.name, ok: false, error: e.message, ms: Date.now() - t0 });
    }
  }
  return out;
}

module.exports = { synthesize, diagnose, VOICES, prosodyFor, escapeXml, secMsGec, buildSsml, audioFromFrame, ENDPOINTS };
