'use strict';
/**
 * ElevenLabs ovozi (1.25.0) — EGASINING KLONLANGAN OVOZI.
 *
 * Nega alohida modul: Edge va macOS `say` sintetik ovoz beradi; egasi esa
 * "haqiqiy odam tovushi" so'radi — ElevenLabs'da uning o'z ovozi klonlangan.
 *
 * HALOLLIK QOIDALARI (kodda, promptda emas):
 *  - Kalit YO'Q bo'lsa hech narsa yuborilmaydi: `ok:false, why:'no_key'`.
 *  - Oylik limit tugasa (egasi "baribir tugab qoladi" dedi) xato YASHIRILMAYDI:
 *    `why:'quota'` qaytadi va ilova Edge/Mac ovoziga O'ZI qaytadi.
 *  - Javob mp3 emas (JSON xato) bo'lsa — "ovoz keldi" DEMAYDI.
 *  - Kalit hech qayerga yozilmaydi, jurnalga ham chiqmaydi (`mask`).
 *  - Yangi paket YO'Q: Node'ning o'z `https` moduli (1-bo'lim, 5-qoida).
 */
const https = require('https');

const HOST = 'api.elevenlabs.io';
const DEF_MODEL = 'eleven_multilingual_v2';
const MAX_CHARS = 2400;            // bir so'rovda; uzuni bo'laklanadi (speakChunks ham bo'laklaydi)

function mask(key) {
  if (!key || key.length < 8) return '***';
  return key.slice(0, 3) + '…' + key.slice(-3);
}

/** Bitta HTTPS so'rov. Javobni XOM baytlarda beradi — turini chaqiruvchi tekshiradi. */
function req({ method = 'GET', path, key, body = null, timeoutMs = 20000 }) {
  return new Promise((resolve, reject) => {
    const headers = { 'xi-api-key': key, accept: '*/*' };
    let data = null;
    if (body != null) {
      data = Buffer.from(JSON.stringify(body), 'utf8');
      headers['content-type'] = 'application/json';
      headers['content-length'] = String(data.length);
    }
    const r = https.request({ host: HOST, path, method, headers }, (res) => {
      const parts = [];
      res.on('data', (c) => parts.push(c));
      res.on('end', () => resolve({
        status: res.statusCode || 0,
        type: String(res.headers['content-type'] || ''),
        buf: Buffer.concat(parts),
      }));
    });
    r.on('error', (e) => reject(e));
    r.setTimeout(timeoutMs, () => { r.destroy(new Error('ElevenLabs javob bermadi (' + timeoutMs + ' ms)')); });
    if (data) r.write(data);
    r.end();
  });
}

function asJson(buf) {
  try { return JSON.parse(buf.toString('utf8')); } catch (_) { return null; }
}

/** Xato javobdan SABABNI topadi — "nimadir bo'ldi" demaslik uchun. */
function reason(status, buf) {
  const j = asJson(buf) || {};
  const d = j.detail || j;
  const st = String((d && d.status) || '').toLowerCase();
  const msg = String((d && d.message) || j.message || '').trim();
  if (status === 401 || st === 'invalid_api_key' || /api[_ ]key/i.test(msg)) {
    return { why: 'bad_key', note: 'ElevenLabs kaliti qabul qilinmadi — Sozlamalar › Ovoz da qayta kirit.' };
  }
  if (st.includes('quota') || /quota|credit|limit/i.test(msg) || status === 429) {
    return { why: 'quota', note: 'ElevenLabs oylik limiti tugadi — ovoz Edge/Mac ovoziga o‘tdi.' };
  }
  if (status === 404 || st === 'voice_not_found') {
    return { why: 'no_voice', note: 'Klonlangan ovoz topilmadi (voice_id boshqacha) — ro‘yxatdan qayta tanla.' };
  }
  return { why: 'http_' + status, note: 'ElevenLabs xatosi (' + status + ')' + (msg ? ': ' + msg : '') };
}

/**
 * Matnni klonlangan ovozda mp3 qilib beradi.
 * @returns {{ok:true, mp3:Buffer, chars:number}} yoki {{ok:false, why, note}}
 */
async function synthesize(text, { key, voiceId, model = DEF_MODEL, stability = 0.45,
  similarity = 0.85, style = 0.2, speed = 1 } = {}) {
  const t = String(text || '').trim();
  if (!t) return { ok: false, why: 'empty', note: 'Matn bo‘sh — yuborilmadi.' };
  if (!key) return { ok: false, why: 'no_key', note: 'ElevenLabs kaliti kiritilmagan.' };
  if (!voiceId) return { ok: false, why: 'no_voice', note: 'Klonlangan ovoz tanlanmagan (voice_id yo‘q).' };
  if (t.length > MAX_CHARS) {
    return { ok: false, why: 'too_long', note: 'Matn ' + t.length + ' belgi — ' + MAX_CHARS + ' dan uzun, bo‘laklab yubor.' };
  }

  let r;
  try {
    r = await req({
      method: 'POST',
      path: '/v1/text-to-speech/' + encodeURIComponent(voiceId) + '?output_format=mp3_44100_128',
      key,
      body: {
        text: t,
        model_id: model,
        voice_settings: {
          stability, similarity_boost: similarity, style,
          use_speaker_boost: true, speed,
        },
      },
      timeoutMs: 25000,
    });
  } catch (e) {
    return { ok: false, why: 'network', note: 'ElevenLabs’ga ulanilmadi: ' + e.message };
  }

  if (r.status !== 200) return { ok: false, ...reason(r.status, r.buf) };

  // mp3 bo'lmasa "ovoz keldi" DEYILMAYDI: ID3 yoki MPEG kadr sarlavhasi tekshiriladi.
  const b = r.buf;
  const isMp3 = b.length > 512 && (
    (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) ||          // "ID3"
    (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)                      // MPEG sync
  );
  if (!isMp3) {
    const j = asJson(b);
    return { ok: false, why: 'not_audio', note: 'ElevenLabs ovoz emas, boshqa javob qaytardi' + (j ? ' (JSON)' : '') + '.' };
  }
  return { ok: true, mp3: b, chars: t.length, model, voiceId };
}

/** Akkauntdagi ovozlar (klonlanganlari ham) — ro'yxatni ilovaning o'zi ko'rsatadi. */
async function listVoices({ key } = {}) {
  if (!key) return { ok: false, why: 'no_key', note: 'ElevenLabs kaliti kiritilmagan.' };
  let r;
  try { r = await req({ path: '/v1/voices', key, timeoutMs: 15000 }); }
  catch (e) { return { ok: false, why: 'network', note: 'ElevenLabs’ga ulanilmadi: ' + e.message }; }
  if (r.status !== 200) return { ok: false, ...reason(r.status, r.buf) };
  const j = asJson(r.buf);
  if (!j || !Array.isArray(j.voices)) return { ok: false, why: 'bad_json', note: 'Ovozlar ro‘yxati tushunarsiz keldi.' };
  const voices = j.voices.map(v => ({
    id: v.voice_id,
    name: v.name || '',
    category: v.category || '',              // 'cloned' | 'professional' | 'premade' …
    cloned: v.category === 'cloned' || v.category === 'professional',
    preview: v.preview_url || '',
  }));
  return { ok: true, voices, total: voices.length, cloned: voices.filter(v => v.cloned).length };
}

/**
 * Oylik limit holati. Egasi: "bir oylik limit tugab qoladi baribir" —
 * shuning uchun qolgan belgi SONI ko'rsatiladi va tugashiga yaqin ogohlantiriladi.
 */
async function quota({ key } = {}) {
  if (!key) return { ok: false, why: 'no_key', note: 'ElevenLabs kaliti kiritilmagan.' };
  let r;
  try { r = await req({ path: '/v1/user/subscription', key, timeoutMs: 15000 }); }
  catch (e) { return { ok: false, why: 'network', note: 'ElevenLabs’ga ulanilmadi: ' + e.message }; }
  if (r.status !== 200) return { ok: false, ...reason(r.status, r.buf) };
  const j = asJson(r.buf);
  if (!j || typeof j.character_count !== 'number' || typeof j.character_limit !== 'number') {
    return { ok: false, why: 'bad_json', note: 'Limit ma’lumoti tushunarsiz keldi — RAQAM TO‘QILMAYDI.' };
  }
  const used = j.character_count;
  const limit = j.character_limit;
  const left = Math.max(0, limit - used);
  const pct = limit > 0 ? Math.round((used / limit) * 100) : null;
  return {
    ok: true, used, limit, left, pct,
    tier: j.tier || '',
    resets_at: j.next_character_count_reset_unix ? j.next_character_count_reset_unix * 1000 : null,
    nearly_out: limit > 0 && left < Math.max(2000, limit * 0.05),
    out: left <= 0,
    note: left <= 0
      ? 'Oylik limit TUGADI — ilova Edge/Mac ovoziga o‘zi qaytadi.'
      : left + ' belgi qoldi (' + used + '/' + limit + ').',
  };
}

/** Kalit + ovoz ishlaydimi: qisqa matn sintez qilib KO'RADI (ro'yxat yetarli emas). */
async function test({ key, voiceId, model = DEF_MODEL } = {}) {
  const v = await listVoices({ key });
  if (!v.ok) return { ok: false, step: 'voices', ...v };
  const picked = voiceId || (v.voices.find(x => x.cloned) || v.voices[0] || {}).id || '';
  if (!picked) return { ok: false, step: 'voices', why: 'no_voice', note: 'Akkauntda ovoz yo‘q.' };
  const s = await synthesize('Salom, bu sinov.', { key, voiceId: picked, model });
  if (!s.ok) return { ok: false, step: 'tts', voiceId: picked, ...s };
  const q = await quota({ key });
  return {
    ok: true, voiceId: picked, bytes: s.mp3.length,
    voices: v.voices, quota: q.ok ? q : null,
    note: 'Ishladi: ' + s.mp3.length + ' bayt mp3' + (q.ok ? ', ' + q.left + ' belgi qoldi' : ''),
  };
}

/**
 * Matnni klonlangan ovozda FAYLGA yozadi va faylni diskdan QAYTA O'QIYDI —
 * "yozdim" degan javob fayl yo'q bo'lsa tuzilma jihatdan mumkin emas (1.23.0 saboqi).
 * @returns {{ok:true, file:string, bytes:number, chars:number}} yoki {{ok:false, why, note}}
 */
async function toFile(text, out, opts = {}) {
  const fs = require('fs');
  const dest = String(out || '').trim();
  if (!dest) return { ok: false, why: 'no_out', note: 'Fayl yo‘li berilmadi.' };
  const r = await synthesize(text, opts);
  if (!r.ok) return r;
  try { fs.writeFileSync(dest, r.mp3); } catch (e) {
    return { ok: false, why: 'write', note: 'Faylga yozilmadi: ' + e.message };
  }
  let bytes = 0;
  try { bytes = fs.statSync(dest).size; } catch (_) { bytes = 0; }
  if (bytes < 512) return { ok: false, why: 'write', note: 'Fayl diskda topilmadi yoki bo‘sh — “yozdim” DEYILMAYDI.' };
  return { ok: true, file: dest, bytes, chars: r.chars, voiceId: r.voiceId, model: r.model };
}

module.exports = { synthesize, toFile, listVoices, quota, test, mask, DEF_MODEL, MAX_CHARS, HOST };
