// macOS built-in speech as a voice that needs no key, no account and no internet.
//
// Why this exists: Microsoft's free Edge voices answer 403 on some networks (Uzbekistan among
// them), which left the app mute. macOS always has `say`.
//
// macOS ships no Uzbek voice, so for Uzbek we use a TURKISH voice and rewrite the text into
// Turkish spelling first. Turkish and Uzbek share most sounds and Turkish orthography is
// phonetic, so "yaxshi" spelled "yahşi" comes out close to right. It is an accent, not a
// native voice — but it is understandable, instant and free.
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Voices we prefer, best first. Turkish for Uzbek; natural English voices for English.
const PREFER_UZ = ['Yelda', 'Cem'];                       // Turkish base names
const PREFER_EN = ['Ava', 'Zoe', 'Samantha', 'Alex', 'Daniel', 'Karen', 'Moira'];

// macOS ships the same voice in several qualities: "Yelda", "Yelda (Enhanced)",
// "Yelda (Premium)". The compact one sounds robotic, so always take the best installed.
function tier(name) {
  if (/\(Premium\)/i.test(name)) return 3;
  if (/\(Enhanced\)/i.test(name)) return 2;
  return 1;
}
function baseName(name) { return String(name).replace(/\s*\((Premium|Enhanced)\)\s*$/i, '').trim(); }

function run(cmd, args, timeout = 30000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(String(stderr || err.message).trim().slice(0, 300)));
      resolve(String(stdout));
    });
  });
}

// The installed voice list changes only when the user downloads a voice, but it was being
// re-read by spawning `say -v ?` before every utterance — a process launch and ~100ms added
// to the start of every reply. Cache it; the settings panel clears it after a download.
let voiceCache = null;
let voiceCacheAt = 0;
const VOICE_TTL = 10 * 60 * 1000;

function clearVoiceCache() { voiceCache = null; }

/** Every voice installed on this Mac: [{ name, lang, sample }] */
async function listVoices({ fresh = false } = {}) {
  if (process.platform !== 'darwin') return [];
  if (!fresh && voiceCache && Date.now() - voiceCacheAt < VOICE_TTL) return voiceCache;
  let out;
  try { out = await run('say', ['-v', '?'], 10000); } catch (_) { return voiceCache || []; }
  const parsed = String(out).split('\n').map(line => {
    // "Yelda               tr_TR    # Merhaba, benim adım Yelda."
    const m = /^(.+?)\s{2,}([a-z]{2}(?:[-_][A-Z]{2})?)\s*#\s*(.*)$/.exec(line.trim());
    if (!m) return null;
    return { name: m[1].trim(), lang: m[2].replace('_', '-'), sample: m[3].trim() };
  }).filter(Boolean);
  if (parsed.length) { voiceCache = parsed; voiceCacheAt = Date.now(); }
  return parsed;
}

/** Pick the best installed voice for a language, honouring the user's explicit choice. */
function pickVoice(voices, lang, preferred) {
  if (preferred && voices.some(v => v.name === preferred)) return preferred;
  const best = (list) => list.slice().sort((a, b) => tier(b.name) - tier(a.name))[0];
  const wanted = lang === 'en' ? PREFER_EN : PREFER_UZ;
  for (const name of wanted) {
    const hits = voices.filter(v => baseName(v.name) === name);
    if (hits.length) return best(hits).name;
  }
  // nothing from the shortlist: the best voice of the right language family
  const prefix = lang === 'en' ? 'en' : 'tr';
  const byLang = voices.filter(v => v.lang.startsWith(prefix));
  if (byLang.length) return best(byLang).name;
  const anyEn = voices.filter(v => v.lang.startsWith('en'));
  if (anyEn.length) return best(anyEn).name;
  return (voices[0] || {}).name || null;
}

/**
 * Rewrite Uzbek Latin into Turkish spelling so a Turkish voice pronounces it correctly.
 * Order matters: digraphs first, then the apostrophe letters, then single letters.
 */
function uzbekToTurkish(text) {
  let s = String(text);
  // normalise the several apostrophes Uzbek text uses for oʻ and gʻ
  s = s.replace(/[‘’ʻʼ'´`]/g, '‘');
  const pairs = [
    [/o‘/g, 'ö'], [/O‘/g, 'Ö'],
    [/g‘/g, 'ğ'], [/G‘/g, 'Ğ'],
    [/sh/g, 'ş'], [/Sh/g, 'Ş'], [/SH/g, 'Ş'],
    [/ch/g, 'ç'], [/Ch/g, 'Ç'], [/CH/g, 'Ç'],
    [/ng/g, 'ñ'], [/Ng/g, 'Ñ'],      // Turkish has no ñ; dropped again below, keeps "ng" from becoming "n-g"
    [/x/g, 'h'], [/X/g, 'H'],         // Uzbek x ≈ Turkish h
    [/q/g, 'k'], [/Q/g, 'K'],         // Turkish has no q
    [/j/g, 'c'], [/J/g, 'C'],         // Uzbek j /dʒ/ = Turkish c
    [/ñ/g, 'ng'], [/Ñ/g, 'Ng'],       // put ng back, now safe from the x/q/j passes
  ];
  for (const [re, to] of pairs) s = s.replace(re, to);
  // Whatever apostrophes are left are the tutuq belgisi (ma'lumot, san'at, e'tibor).
  // Turkish has no such letter and the voice stumbles on it, so drop it.
  s = s.replace(/‘/g, '');
  return s;
}

/** Prosody rate (e.g. "-8%") -> words per minute for `say`. */
function rateToWpm(rate) {
  const pct = parseInt(String(rate || '+0%'), 10) || 0;
  return Math.max(120, Math.min(260, Math.round(180 * (1 + pct / 100))));
}

/**
 * Speak `text` and return a WAV buffer the renderer can play directly.
 * lang: 'uz' | 'en'. voice: an explicit voice name, or null to choose automatically.
 */
async function synthesize(text, lang = 'uz', { voice = null, prosody = null, voices = null } = {}) {
  if (process.platform !== 'darwin') throw new Error('macOS ovozi faqat Mac’da ishlaydi');
  const all = voices || await listVoices();
  if (!all.length) throw new Error('Bu Mac’da ovozlar topilmadi');

  const chosen = pickVoice(all, lang, voice);
  if (!chosen) throw new Error('Mos ovoz topilmadi');

  const info = all.find(v => v.name === chosen);
  const turkish = !!(info && info.lang.startsWith('tr'));
  // Only rewrite when a Turkish voice is reading Uzbek; an English voice gets the text as-is.
  const spoken = (lang !== 'en' && turkish) ? uzbekToTurkish(text) : String(text);

  const out = path.join(os.tmpdir(), `suhbat-say-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.wav`);
  const args = ['-v', chosen, '-o', out, '--file-format=WAVE', '--data-format=LEI16@22050'];
  const wpm = rateToWpm(prosody && prosody.rate);
  args.push('-r', String(wpm));
  args.push('--', spoken);

  try {
    await run('say', args, 40000);
    const buf = fs.readFileSync(out);
    if (!buf.length) throw new Error('bo‘sh audio');
    return { wav: buf, voice: chosen, turkish, spoken };
  } finally {
    try { fs.unlinkSync(out); } catch (_) {}
  }
}

module.exports = { listVoices, clearVoiceCache, pickVoice, uzbekToTurkish, rateToWpm, synthesize, tier, baseName, PREFER_UZ, PREFER_EN };
