/* AI Suhbat — renderer UI: audio capture/playback, session lifecycle, settings, memory, Jarvis panel. */
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const api = window.hamdard;
  const { LiveSession, BackupSession, bufferFromB64, b64FromBuffer, encodeWav, explainGemini } = window.HamdardEngines;
  const { SpeechGate, InputLevel, amplify } = window.HamdardSpeech;
  const APP_NAME = 'AI Suhbat';
  const isClaude = (eng) => /^claude-/.test(eng || '');
  const isTextOnly = (eng) => eng === 'claude-text';
  const isBackupEngine = (eng) => eng === 'backup' || isClaude(eng);

  // ---------- Static data ----------
  const LIVE_VOICES = [
    ['Sulafat', 'Sulafat — iliq (ayol)'], ['Achird', 'Achird — do‘stona (erkak)'], ['Aoede', 'Aoede — yengil (ayol)'],
    ['Kore', 'Kore — qat’iy (ayol)'], ['Puck', 'Puck — quvnoq (erkak)'], ['Charon', 'Charon — ma’lumotli (erkak)'],
    ['Leda', 'Leda — yosh (ayol)'], ['Orus', 'Orus — qat’iy (erkak)'], ['Zephyr', 'Zephyr — yorqin (ayol)'],
    ['Fenrir', 'Fenrir — jo‘shqin (erkak)'], ['Callirrhoe', 'Callirrhoe — bemalol (ayol)'], ['Autonoe', 'Autonoe — yorqin (ayol)'],
    ['Enceladus', 'Enceladus — yumshoq (erkak)'], ['Iapetus', 'Iapetus — tiniq (erkak)'], ['Umbriel', 'Umbriel — bemalol (erkak)'],
    ['Algieba', 'Algieba — silliq (erkak)'], ['Despina', 'Despina — silliq (ayol)'], ['Erinome', 'Erinome — tiniq (ayol)'],
    ['Algenib', 'Algenib — bo‘g‘iq (erkak)'], ['Rasalgethi', 'Rasalgethi — ma’lumotli (erkak)'], ['Laomedeia', 'Laomedeia — quvnoq (ayol)'],
    ['Achernar', 'Achernar — mayin (ayol)'], ['Alnilam', 'Alnilam — qat’iy (erkak)'], ['Schedar', 'Schedar — tekis (erkak)'],
    ['Gacrux', 'Gacrux — yetuk (ayol)'], ['Pulcherrima', 'Pulcherrima — dadil (ayol)'], ['Zubenelgenubi', 'Zubenelgenubi — oddiy (erkak)'],
    ['Vindemiatrix', 'Vindemiatrix — mayin (ayol)'], ['Sadachbia', 'Sadachbia — jonli (erkak)'], ['Sadaltager', 'Sadaltager — bilimdon (erkak)'],
  ];
  const CLAUDE_MODELS = [
    ['claude-sonnet-5-5', 'Sonnet 5.5 — muvozanatli (tavsiya)'],
    ['claude-opus-5-5', 'Opus 5.5 — eng aqlli, sekinroq'],
    ['claude-haiku-5-5', 'Haiku 5.5 — eng tez va arzon'],
  ];
  // Gemini model tanlovi. 'auto' — kalit uchun eng yaxshi model o‘zi topiladi (main.js). Qolganlari
  // aniq tanlash uchun; ro‘yxatda bo‘lmagan model 404 bo‘lsa, zanjir avtomatik tushib ketadi.
  const GEMINI_MODELS = {
    text: ['gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-2.5-pro'],
    lite: ['gemini-3.5-flash-lite', 'gemini-2.5-flash-lite', 'gemini-2.5-flash'],
    live: ['gemini-3.1-flash-live-preview', 'gemini-2.5-flash-native-audio-preview-12-2025'],
  };
  function fillModelSelect(el, kind, value) {
    if (!el) return;
    const names = [...GEMINI_MODELS[kind]];
    const v = value || 'auto';
    if (v !== 'auto' && !names.includes(v)) names.unshift(v);     // qo‘lda kiritilgan eski qiymat yo‘qolmasin
    el.innerHTML = '';
    const items = [['auto', 'Avtomatik — eng yaxshisi (tavsiya)'], ...names.map(n => [n, n])];
    for (const [val, label] of items) { const o = document.createElement('option'); o.value = val; o.textContent = label; el.appendChild(o); }
    el.value = v;
  }
  function liveModelOf(s) {
    return (s.liveModel && s.liveModel !== 'auto') ? s.liveModel : (s.autoLiveModel || 'gemini-3.1-flash-live-preview');
  }
  async function showAutoModels() {
    const el = $('#sAutoModels'); if (!el) return;
    el.textContent = '';
    try {
      const a = await api.gemini.autoModels();
      if (a && (a.text || a.lite || a.live)) {
        el.textContent = `Avtomatik tanlangan: matn — ${a.text || '—'}; eshitish — ${a.lite || '—'}; live — ${a.live || '—'}.`;
      }
    } catch (_) {}
  }
  const EDGE_UZ = [['uz-UZ-SardorNeural', 'Sardor (erkak)'], ['uz-UZ-MadinaNeural', 'Madina (ayol)']];
  const EDGE_EN = [
    ['en-US-AndrewMultilingualNeural', 'Andrew (male, warm)'], ['en-US-AvaMultilingualNeural', 'Ava (female, friendly)'],
    ['en-US-BrianMultilingualNeural', 'Brian (male, calm)'], ['en-US-EmmaMultilingualNeural', 'Emma (female, cheerful)'],
    ['en-GB-RyanNeural', 'Ryan (British male)'], ['en-GB-SoniaNeural', 'Sonia (British female)'],
  ];

  // ---------- State ----------
  let settings = null;
  let session = null;          // LiveSession | BackupSession
  let transcript = [];         // [{role:'user'|'ai', text}]
  let sessionStartedAt = null;
  let sessionEngine = 'live';
  let farewellPending = false;
  let fallbackUsed = false;
  let typingOn = false;

  // ---------- diagnostics ----------
  const logR = (level, msg) => { try { api.log.write(level, msg); } catch (_) {} };
  window.addEventListener('error', (e) => logR('error', `${e.message} @${e.filename}:${e.lineno}`));
  // Tugma bosilib hech narsa bo'lmasligi — eng bezor qiluvchi "mayda muammo". Ko'pchilik
  // ishlovchi `async` va ichida `try` yo'q: IPC xato bersa va'da jimgina yiqiladi.
  // Shuning uchun BITTA joyda ushlaymiz va egasiga sababini aytamiz (jurnalga ham yozamiz).
  let lastFail = { msg: '', at: 0 };
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    const full = (r && (r.stack || r.message)) || String(r);
    logR('error', `unhandled: ${full}`);
    const msg = String((r && r.message) || r || '').replace(/^Error:\s*/, '').trim();
    if (!msg || /abort|cancel|bekor/i.test(msg)) return;            // ataylab to'xtatilgan ish
    const now = Date.now();
    if (msg === lastFail.msg && now - lastFail.at < 3000) return;   // bitta xato — bitta xabar
    lastFail = { msg, at: now };
    try { toast('Bajarilmadi: ' + msg.slice(0, 120), 'err'); } catch (_) {}
  });

  // ---------- UI helpers ----------
  let toastTimer = null;
  function toast(msg, kind = '') {
    const t = $('#toast'); t.textContent = msg; t.className = kind; t.classList.remove('hidden');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), kind === 'err' ? 6000 : 3500);
  }
  function setStatus(text, hint = '') { $('#status').textContent = text; $('#hint').textContent = hint || ''; }
  // Yadro holati = butun ekranning kayfiyati. Bitta joydan boshqariladi:
  // yadroning o'zi, <body> dagi st-* sinfi (HUD yozuvi va pastki ufq shunga qaraydi)
  // va o'ngdagi texnik yozuv — hammasi bir vaqtda o'zgaradi.
  const ORB_LABEL = {
    idle: 'SOKIN', connecting: 'ULANMOQDA', listening: 'ESHITYAPTI',
    thinking: 'O‘YLAYAPTI', speaking: 'GAPIRYAPTI', recording: 'YOZIB OLMOQDA',
  };
  let orbState = 'idle';
  function setOrb(state) {
    orbState = state;
    $('#orb').className = state;
    document.body.classList.remove('st-idle', 'st-connecting', 'st-listening', 'st-thinking', 'st-speaking', 'st-recording');
    document.body.classList.add('st-' + state);
    const tag = $('#hudState');
    if (tag) tag.textContent = ORB_LABEL[state] || state.toUpperCase();
    if (global_JarvisCore()) global_JarvisCore().setState(state);
  }
  // Audio chunks arrive ~10x a second; paint on the screen's schedule, not the audio thread's.
  // Zarrachali shar (renderer/core.js). Alohida fayl bo'lgani uchun — yo'q bo'lsa ham
  // ilova ishlayveradi, shunchaki shar chizilmaydi.
  function global_JarvisCore() { return window.JarvisCore || null; }
  try { if (window.JarvisCore) window.JarvisCore.mount(document.getElementById('coreCanvas')); } catch (_) {}

  let pulseRms = 0, pulseQueued = false;
  function orbPulse(rms) {
    pulseRms = rms;
    if (pulseQueued) return;
    pulseQueued = true;
    requestAnimationFrame(() => {
      pulseQueued = false;
      const orb = $('#orb'); if (!orb) return;
      const core = orb.querySelector('.core'); if (!core) return;
      const live = orbState === 'listening' || orbState === 'recording';
      if (global_JarvisCore()) global_JarvisCore().pulse(live ? pulseRms : 0);
      core.style.transform = live ? `scale(${1 + Math.min(0.18, pulseRms * 2)})` : '';
    });
  }

  // ---------- Captions ----------
  const captions = { userEl: null, aiEl: null };
  function captionLine(role, text, partial) {
    const box = $('#captions');
    let el = role === 'user' ? captions.userEl : captions.aiEl;
    if (!el) {
      el = document.createElement('div');
      el.className = `line ${role}`;
      box.appendChild(el);
      if (role === 'user') captions.userEl = el; else captions.aiEl = el;
    }
    el.textContent = text;
    el.classList.toggle('partial', !!partial);
    if (!partial) { if (role === 'user') captions.userEl = null; else captions.aiEl = null; }
    box.scrollTop = box.scrollHeight;
    while (box.children.length > 80) {
      const gone = box.firstChild;
      box.removeChild(gone);
      if (captions.userEl === gone) captions.userEl = null;
      if (captions.aiEl === gone) captions.aiEl = null;
    }
  }
  function captionSys(text) {
    const box = $('#captions');
    const el = document.createElement('div'); el.className = 'line sys'; el.textContent = text; box.appendChild(el);
    box.scrollTop = box.scrollHeight;
  }

  // ---------- Audio: microphone ----------
  /** Linear resample of mono 16-bit PCM. Good enough for speech, cheap enough per chunk. */
  function resamplePcm16(buffer, from, to) {
    if (!from || !to || from === to) return buffer;
    const src = new Int16Array(buffer);
    const n = Math.max(1, Math.round(src.length * to / from));
    const out = new Int16Array(n);
    const step = (src.length - 1) / Math.max(1, n - 1);
    for (let i = 0; i < n; i++) {
      const pos = i * step;
      const j = Math.floor(pos);
      const frac = pos - j;
      const a = src[j] || 0;
      const b = j + 1 < src.length ? src[j + 1] : a;
      out[i] = (a + (b - a) * frac) | 0;
    }
    return out.buffer;
  }

  // Qo'lsiz rejimda mikrofon chegarasi boshqa: mashinada shovqin doimiy.
  function micSens() { return (settings && settings.carMode) ? 'car' : (settings && settings.micSensitivity) || 'normal'; }

  // Mikrofon sezgirligi: yon-atrofdagi (uzoq) ovozni rad etish uchun balandlik chegarasi.
  // “qattiq” — shovqinli joy: faqat yaqin, baland ovoz; auto-gain ham o‘chiriladi (uzoq ovozni kuchaytirmasin).
  // v1.16.2 — egasi "baqirishga to'g'ri kelyapti" dedi: chegaralar pasaytirildi.
  // Shovqinli joyda "qattiq" rejim avvalgidek qoldi (faqat yaqin, baland ovoz).
  const MIC_SENS = {
    // eng sezgir: shovqin bo'g'uvchi (noiseSuppression) ham o'chadi — u past, uzoq ovozni yeb qo'yadi
    sensitive: { minLoud: 0.004, noiseMult: 1.9, agc: true, soft: true, ns: false },
    // 1.16.7 — `ns` bu yerda ham o'chirildi: brauzerning shovqin bo'g'uvchisi past va
    // uzoqdan kelgan ovozni SHOVQIN deb yeb qo'yadi, ya'ni egasini baqirishga majburlaydi.
    // Kirish darajasi endi `InputLevel` bilan tenglashtiriladi, shovqin bo'g'uvchi shart emas.
    normal: { minLoud: 0.008, noiseMult: 2.4, agc: true, soft: true, ns: false },
    // 1.48.1: uyg'otuvchi so'z tinglovi — gap tugashini 800 ms emas 500 ms da sezadi ("Suhbat" bitta qisqa so'z).
    wake: { minLoud: 0.008, noiseMult: 2.4, agc: true, soft: true, ns: false, hangMs: 300 },   // 1.51.0: 500 → 300 ms
    strict: { minLoud: 0.022, noiseMult: 3.6, agc: false, soft: false, autoSens: false },
    // v1.16 — mashina: dvigatel va yo'l shovqini doimiy, lekin egasi mikrofondan uzoq
    // (telefon ushlagichda). `soft: false` — yumshoq yo'l jim xona uchun; mashinada
    // shovqin doimiy, past ovozni qabul qilsa radio gapi buyruq bo'lib ketardi.
    // Qiymatlar lib/handsfree.js dagi micPreset('car') bilan AYNAN BIR XIL (1.16.2 da
    // ikkisi ham pasaytirildi: egasi baqirmasin). HAQIQIY mashinada hamon o'lchanmagan.
    car: { minLoud: 0.022, noiseMult: 4, agc: false, soft: false, onsetFrames: 3, hangMs: 900, floor: 0.012 },
  };

  class Mic {
    constructor() { this.ctx = null; this.stream = null; this.node = null; this.onChunk = null; this.chunks = 0; this.gate = null; this.onLost = null; this.onSens = null; }
    async start(onChunk, deviceId, rate = 16000, sensitivity = 'normal') {
      this.onChunk = onChunk;
      this.rate = rate;
      const sens = MIC_SENS[sensitivity] || MIC_SENS.normal;
      // KIRISH DARAJASINI TENGLASHTIRISH (1.16.7). Qattiq/mashina rejimida O'CHIQ: u yerda
      // egasi ataylab "faqat yaqin, baland ovoz" degan — past ovozni ko'tarsak, o'sha
      // rejimning butun ma'nosi yo'qoladi.
      this.level = new InputLevel({ enabled: sens.autoSens !== false && sens.soft !== false });
      // O'RGANILGAN CHEGARA (1.20.0). `minLoud` MUTLAQ raqam: bir mikrofonda egasining
      // oddiy gapi 0.05, boshqasida 0.004 — shuning uchun taxmin qilingan 0.008 ba'zi
      // Mac'da “baqirishga to'g'ri keladi”. Mikrofon sinovi egasining OVOZINI o'lchab
      // `settings.micFloor` ni yozib qo'yadi; shu bo'lsa taxmin o'rniga O'SHA ishlatiladi.
      const learned = Number(settings && settings.micFloor) > 0 ? Number(settings.micFloor) : 0;
      const floorLoud = learned > 0 && sens.autoSens !== false ? Math.min(sens.minLoud, learned) : sens.minLoud;
      this.gate = new SpeechGate({
        minLoud: floorLoud, noiseMult: sens.noiseMult, allowSoft: sens.soft !== false,
        autoSens: sens.autoSens !== false,
        // Mashina rejimida ochilish 3 kadr, jimlik 900 ms, tag 0.012 — lib/handsfree.js
        // dagi micPreset('car') bilan bir xil bo'lishi uchun shu yerdan beriladi.
        ...(sens.onsetFrames ? { onsetFrames: sens.onsetFrames } : {}),
        ...(sens.hangMs ? { hangMs: sens.hangMs } : {}),
        ...(sens.floor ? { floor: sens.floor } : {}),
        // Gate o'zini sezgirroq qilganda bir marta aytib qo'yadi: egasi nega o'zgardi deb
        // o'ylamasin, va kerak bo'lsa "qattiq" rejimga qaytishni bilsin.
        onSens: (r) => { if (this.onSens) try { this.onSens(r); } catch (_) {} },
      });
      const audio = { channelCount: 1, echoCancellation: true, noiseSuppression: sens.ns !== false, autoGainControl: sens.agc, sampleRate: rate };
      if (deviceId) audio.deviceId = { exact: deviceId };
      try { this.stream = await navigator.mediaDevices.getUserMedia({ audio }); }
      catch (e) {
        if (deviceId) { logR('warn', `mic ${deviceId} ochilmadi (${e.message}), standart mikrofon`); delete audio.deviceId; this.stream = await navigator.mediaDevices.getUserMedia({ audio }); }
        else throw e;
      }
      const track = this.stream.getAudioTracks()[0];
      this.actual = track ? { label: track.label, id: (track.getSettings() || {}).deviceId || '' } : null;
      // Quloqchin/mikrofon ish paytida uzilsa — track "ended" beradi. Dastur sezmay "tinglayapman"da
      // qotib qolmasin: egasini xabardor qilib, standart mikrofonga o'tishga urinamiz. (track.stop()
      // dasturning o'zi chaqirganда "ended" bermaydi, shuning uchun oddiy tugatish buni qo'zg'atmaydi.)
      if (track) track.addEventListener('ended', () => { if (this.onLost) try { this.onLost(); } catch (_) {} });
      if (deviceId && this.actual && this.actual.id && this.actual.id !== deviceId) {
        logR('warn', `tanlangan mikrofon ishlatilmadi, ochilgani: ${this.actual.label}`);
      }
      // A MediaStreamAudioDestinationNode renders the graph without touching output hardware,
      // so capture never depends on which output device is selected.
      try { this.ctx = new AudioContext({ sampleRate: rate }); }
      catch (_) { this.ctx = new AudioContext(); }
      await this.ctx.audioWorklet.addModule('pcm-worklet.js');
      const src = this.ctx.createMediaStreamSource(this.stream);
      this.node = new AudioWorkletNode(this.ctx, 'pcm-capture');
      this.chunks = 0;
      this.node.port.onmessage = (e) => {
        this.chunks++;
        if (this.muted) return;              // a disabled track still emits silent frames
        if (!this.onChunk) return;
        const d = e.data;
        // getUserMedia's sampleRate is a request, not a promise: resample to what the engine was told.
        if (this.rateUsed && this.rateUsed !== this.rate) d.pcm = resamplePcm16(d.pcm, this.rateUsed, this.rate);
        // Is this him, or the room? The gate decides; every engine reads its verdict.
        // Avval kirish darajasi tenglashtiriladi: gate ham, dvigatel ham BIR XIL darajadagi
        // ovozni ko'radi, mikrofon qanday ulangani ahamiyatsiz (1.16.7).
        const k = this.level.frame(d.rms);
        const rms = d.rms * k;
        const pcm = amplify(d.pcm, k);
        // `band` va `zcr` nisbat — koeffitsiyentdan o'zgarmaydi, shuning uchun shakl sharti
        // avvalgidek ishlaydi.
        // 1.51.0: ilova GAPIRAYOTGANDA gate birinchi aniq baland kadrdayoq ochiladi (barge-in tezroq).
        try { this.gate.fastOpen = !!(this.playingFn && this.playingFn()); } catch (_) {}
        const g = this.gate.push({ rms, band: d.band, zcr: d.zcr }, d.ms || 100);
        // 1.29.0: har ~10 soniyada eshitish hisobotini main'ga yuboramiz — "meni
        // eshitmayapsan" savoliga ilova O'LCHOV bilan javob beradi, taxmin bilan emas.
        if (this.gate.frames % 100 === 0) {
          try { api.app.voiceStats({ ...this.gate.report(), gain: Math.round(((this.level && this.level.g) || 1) * 100) / 100 }); } catch (_) {}
        }
        this.onChunk({ pcm, rms, rawRms: d.rms, gain: k, speaking: g.speaking, started: g.started, ended: g.ended, voiced: g.voiced });
      };
      // Microphone → worklet → a destination that is not hardware. Both links matter.
      src.connect(this.node);
      this.node.connect(this.ctx.createMediaStreamDestination());
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      this.rateUsed = this.ctx.sampleRate;
      if (this.rateUsed !== rate) logR('warn', `mikrofon ${this.rateUsed} Hz da ochildi (${rate} so‘ralgandi) — qayta namunalanadi`);
    }
    heard() { return (this.chunks || 0) > 0; }
    /** Mikrofon qayta ochildi — darajani ham, iliqlanishni ham yangidan o'lchaymiz. */
    recalibrate() { try { this.level && this.level.reset(); } catch (_) {} try { this.gate && this.gate.warmUp(); } catch (_) {} }
    setMuted(on) {
      this.muted = !!on;
      try { this.stream && this.stream.getAudioTracks().forEach(t => { t.enabled = !this.muted; }); } catch (_) {}
      // O'chirilgan track jim kadr beradi — qayta yoqilganda brauzerning shovqin
      // bo'g'uvchisi va auto-gain'i yana sozlanadi, demak iliqlanish ham, kirish
      // darajasi ham qaytadan o'lchanadi (1.16.4, 1.16.7).
      if (this.gate) this.gate.reset();
      if (!this.muted) this.recalibrate();
      return this.muted;
    }
    /**
     * “Ovoz kelyapti, lekin gap deb tanilmadi” — gate'ga yon berishni aytadi.
     * @returns {object|null} null — boshqa pasaytirish joyi qolmadi
     */
    relax(why) { return this.gate ? this.gate.relax(why) : null; }

    stop() {
      try { this.node && this.node.disconnect(); } catch (_) {}
      try { this.stream && this.stream.getTracks().forEach(t => t.stop()); } catch (_) {}
      try { this.ctx && this.ctx.close(); } catch (_) {}
      this.ctx = null; this.stream = null; this.node = null; this.onChunk = null; this.gate = null;
    }
  }

  // ---------- Audio: playback ----------
  class Player {
    constructor() { this.ctx = null; this.nextTime = 0; this.sources = new Set(); this.onIdle = null; this.onStart = null; this.sinkId = null; this._resolvers = new Set(); this.volume = 1; }
    // Ovoz balandligi: mashinada dvigatel shovqini ustidan eshitilishi kerak. GainNode
    // orqali — AudioBufferSourceNode'da `volume` maydoni yo'q.
    _out(ctx) {
      if (!(this.volume > 0) || this.volume === 1) return ctx.destination;
      const g = ctx.createGain(); g.gain.value = this.volume; g.connect(ctx.destination); return g;
    }
    ensure() {
      const want = (settings && settings.outputDeviceId) || '';
      if (this.ctx && this.sinkId !== want) this.reset();
      if (!this.ctx) {
        this.ctx = new AudioContext();     // unpinned: a 48 kHz headset cannot honour 24000
        this.sinkId = want;
        this.applySink();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
        this.nextTime = Math.max(this.nextTime, this.ctx.currentTime + 0.08);
      }
      return this.ctx;
    }
    reset() {
      try { this.sources.forEach(s => { try { s.stop(); } catch (_) {} }); } catch (_) {}
      this.sources.clear();
      try { this.ctx && this.ctx.close(); } catch (_) {}
      this.ctx = null; this.nextTime = 0; this.sinkId = null;
    }
    async applySink() {
      const want = (settings && settings.outputDeviceId) || '';
      if (!this.ctx) return { ok: true };
      if (typeof this.ctx.setSinkId !== 'function') {
        if (!want) return { ok: true };
        return { ok: false, error: 'Bu versiyada chiqish qurilmasini ilova ichidan tanlab bo‘lmaydi — macOS ovoz sozlamalaridan tanlang.' };
      }
      try { await this.ctx.setSinkId(want); this.sinkId = want; return { ok: true }; }
      catch (e) { return { ok: false, error: e.message }; }
    }
    async testTone() {
      this.reset();
      const ctx = this.ensure();
      const r = await this.applySink();
      if (!r.ok) return r;
      const dur = 0.5, rate = ctx.sampleRate;
      const buf = ctx.createBuffer(1, Math.floor(dur * rate), rate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) {
        const t = i / rate;
        const env = Math.min(1, t / 0.03, (dur - t) / 0.05);
        d[i] = Math.sin(2 * Math.PI * 440 * t) * 0.25 * Math.max(0, env);
      }
      // Sinov toni ataylab to'g'ridan-to'g'ri: bu javob emas, qurilma tekshiruvi.
      const src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination);
      src.start();
      await new Promise(res => { const t = setTimeout(res, 1500); src.onended = () => { clearTimeout(t); res(); }; });
      return { ok: true, rate: ctx.sampleRate };
    }
    get playing() { return this.sources.size > 0; }
    _track(src) {
      const wasIdle = this.sources.size === 0;
      this.sources.add(src);
      if (wasIdle && this.onStart) this.onStart();
      src.onended = () => { this.sources.delete(src); if (this.sources.size === 0) { this.nextTime = 0; this.onIdle && this.onIdle(); } };
    }
    playPCM16(arrayBuffer, sampleRate = 24000) {
      const ctx = this.ensure();
      const i16 = new Int16Array(arrayBuffer.byteLength % 2 ? arrayBuffer.slice(0, arrayBuffer.byteLength - 1) : arrayBuffer);
      if (!i16.length) return;
      const buffer = ctx.createBuffer(1, i16.length, sampleRate);
      const f32 = buffer.getChannelData(0);
      for (let i = 0; i < i16.length; i++) f32[i] = i16[i] / 32768;
      const src = ctx.createBufferSource(); src.buffer = buffer; src.connect(this._out(ctx));
      const start = Math.max(ctx.currentTime + 0.03, this.nextTime || 0);
      src.start(start);
      this.nextTime = start + buffer.duration;
      this._track(src);
    }
    async playMp3(arrayBuffer) {
      const ctx = this.ensure();
      const buffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
      return new Promise((resolve) => {
        const src = ctx.createBufferSource(); src.buffer = buffer; src.connect(this._out(ctx));
        this._track(src);
        // Register the resolver so a barge-in stop() can release this promise too — otherwise
        // speak() hangs forever waiting on a chunk whose source we just killed.
        const done = () => { this._resolvers.delete(done); resolve(); };
        this._resolvers.add(done);
        const prev = src.onended; src.onended = (e) => { prev && prev(e); done(); };
        src.start();
      });
    }
    stop() {
      for (const s of this.sources) { try { s.onended = null; s.stop(); } catch (_) {} }
      const had = this.sources.size > 0;
      this.sources.clear(); this.nextTime = 0;
      // Release every pending playMp3 promise so the speak loop can see the interruption and bail.
      const waiting = Array.from(this._resolvers); this._resolvers.clear();
      for (const r of waiting) { try { r(); } catch (_) {} }
      if (had && this.onIdle) this.onIdle();
    }
  }

  const mic = new Mic();
  mic.playingFn = () => player.playing;
  const player = new Player();

  // Context handed to the engines
  const engineCtx = {
    expectAnswer: (ms) => { try { mic.gate && mic.gate.expectAnswer(ms); } catch (_) {} },
    answerWindow: () => { try { return !!(mic.gate && mic.gate.answerWindow()); } catch (_) { return false; } },
    player, api,
    log: (lvl, msg) => logR(lvl, msg),
    settings: () => settings,
    pushTranscript: (role, text) => transcript.push({ role, text }),
    caption: captionLine, captionSys, setStatus, setOrb, toast,
    onFatal: () => endSession({ silent: true }),
    checkKey: () => isClaude(settings.engine) ? api.claude.testKey(settings.claudeKey, settings.claudeModel) : api.gemini.testKey(settings.apiKey),
    onFarewell: () => {
      if (!session) return;
      farewellPending = true;
      const busy = player.playing || (session.speakingPending);
      if (!busy) setTimeout(() => { if (farewellPending) endSession({ reason: 'farewell' }); }, 700);
    },
    onLiveUnavailable: (reason) => startBackupFallback(reason),
    onAccountProblem: (why, raw) => accountProblem(why, raw),
    onToolCall: (name, args) => handleToolCall(name, args),
    // v1.16 — Live dvigatelda ham boshqaruv gapi ("to'xta", "navbatda nima bor")
    // AI javobini kutmasdan bajariladi. main.js mos kelmasa null qaytaradi.
    onControl: async (said) => {
      try {
        const r = await api.qolsiz.control(said);
        if (r && r.reply) { setStatus(r.reply); if (session && session.sayProgress) session.sayProgress(r.reply); }
      } catch (_) {}
    },
  };

  // Which tools a Live session gets: the Mac tools when Jarvis is on.
  let macToolCache = null;
  async function liveTools() {
    try {
      const st = await api.jarvis.status();
      if (!st.enabled || st.platform !== 'darwin' || st.autonomy === 'suggest') return [];
      if (!macToolCache) {
        const r = await api.jarvis.tools();
        macToolCache = (r && r.ok ? r.tools : []) || [];
      }
      return macToolCache;
    } catch (_) { return []; }
  }

  // No credit on the Gemini project, or a dead key: every engine on that key fails the same
  // way, so end here with the cause where he will see it — the status line and the key's own
  // status in Settings — instead of a six-second toast with the reason cut off.
  async function accountProblem(why, raw) {
    logR('error', `Gemini hisobi: ${raw || why.text}`);
    await endSession({ silent: true });
    const head = why.kind === 'billing' ? 'Gemini hisobida kredit yo‘q' : why.kind === 'key' ? 'Gemini kaliti ishlamayapti' : 'Gemini xatosi';
    setStatus(head, why.text);
    toast(why.text, 'err');
    openPanel('settingsPanel');
    showKeyStatus($('#sKeyStatus'), { ok: false, error: why.text });
  }

  // Live could not connect (quota / outage): continue this session on the backup engine
  async function startBackupFallback(reason) {
    logR('warn', `Live ishlamadi: ${reason}`);
    const why = explainGemini(reason);
    if (why && why.kind !== 'quota') return accountProblem(why, reason);
    if (!settings || !settings.autoFallback || fallbackUsed || !session) { endSession({ silent: true }); toast('Live ulanmadi: ' + reason, 'err'); return; }
    fallbackUsed = true;
    // Live ulanmaguncha aytilgan gap LiveSession buferida turadi — zaxira dvigatelga
    // o'tganda uni YO'QOTMAYMIZ, o'sha gapni yozuv sifatida beramiz (1.16.4).
    const kutgan = (session && typeof session.takePreRollChunks === 'function') ? session.takePreRollChunks() : [];
    session = new BackupSession({ autoEnd: !!settings.autoEndOnFarewell }, engineCtx);
    sessionEngine = 'backup';
    captionSys('Live ulanmadi — zaxira dvigatelda davom etamiz');
    toast('Live ishlamadi (' + (reason || '').slice(0, 60) + ') — zaxira dvigatelga o‘tildi', 'err');
    mic.onChunk = micHandler;
    session.start();
    if (kutgan.length >= 4) {
      logR('info', `Live ulanmadi, aytilgan ${(kutgan.length / 10).toFixed(1)} s gap zaxira dvigatelga berildi`);
      session.process(kutgan);
    }
  }

  // Bitta mikrofon ishlovchisi — ikkala dvigatel uchun ham (shu sabab mikrofon uzilsa shu bilan
  // qayta ulanamiz). Live: nutqni Gemini’ga uzatadi; Backup: gate bilan yozadi.
  // JIM QOLMASLIK (1.16.8). Egasi 39 soniyalik video yubordi: olti marta gapirdi
  // ("Salom", "Telegramni och"), ilova esa "Tinglayapman…" da turib HECH NARSA demadi —
  // na eshitgani, na eshitmagani bilinmadi. Endi ovoz kelib turib gate 12 soniya
  // ochilmasa, ilova buni OCHIQ aytadi va nima qilish kerakligini ko'rsatadi.
  let heardAt = Date.now(), missFrames = 0, deafNoted = false;
  let deafHard = false;
  function watchDeaf(d) {
    if (d.speaking || d.started) { heardAt = Date.now(); missFrames = 0; deafNoted = false; return; }
    const raw = typeof d.rawRms === 'number' ? d.rawRms : (d.rms || 0);
    if (raw <= 0.004) return;                       // jim xona — kutamiz, bu nuqson emas
    missFrames++;
    if (deafNoted || missFrames < 40 || Date.now() - heardAt < 12000) return;
    // 1.20.0 — FAQAT OGOHLANTIRISH YETARLI EMAS. Egasi videoda uch marta gapirdi:
    // ikkinchisiga ham javob bo'lmadi, uchinchi marta BAQIRDI. Endi ilova o'zi yon beradi:
    // chegarani pasaytiradi va yana 12 soniya kutadi; joy qolmasa sezgirlikni o'zgartiradi.
    const r = mic.relax('ovoz kelyapti, lekin gap deb tanilmadi');
    heardAt = Date.now(); missFrames = 0;      // yana kuzatamiz — kerak bo'lsa yana pasaytiradi
    if (r) {
      logR('warn', `eshitish chegarasi pasaytirildi (${r.relaxed}/3): minLoud=${r.minLoud.toFixed(4)} noiseMult=${r.noiseMult.toFixed(2)}`);
      if (!deafNoted) { deafNoted = true; toast('Ovozingizni ilg‘amadim — eshitishni o‘zim sezgirroq qildim. Yana ayting.', 'ok'); }
      return;
    }
    if (deafNoted && deafHard) return;
    deafNoted = true; deafHard = true;
    logR('warn', 'ovoz kelyapti, lekin “gap” deb tanilmadi — sezgirlik “sezgir” ga o‘tkazildi');
    // Sezgirlik allaqachon “sezgir” bo'lsa qayta yozmaymiz (qattiq rejimni ATAYLAB tanlagan
    // bo'lishi mumkin — uni o'zgartirmaymiz).
    if (settings && settings.micSensitivity !== 'strict' && settings.micSensitivity !== 'sensitive') {
      settings.micSensitivity = 'sensitive';
      api.settings.set({ micSensitivity: 'sensitive' }).catch(() => {});
      toast('Ovozingiz past keldi — mikrofon sezgirligini “sezgir” ga o‘tkazdim.', 'ok');
    } else {
      toast('Ovozingiz kelyapti, lekin “gap” deb tanilmayapti. Sozlamalar → Qurilma → Mikrofonni sinash', 'err');
    }
  }

  function micHandler(d) {
    orbPulse(d.rms);
    watchDeaf(d);
    if (!session) return;
    if (session instanceof BackupSession) { session.onChunk(d); return; }
    session.noteSpeech(d.speaking);
    session.sendAudio(d.pcm, d.speaking);
  }

  // Mikrofon ish paytida uzildi (quloqchin sug‘urildi va h.k.). Jim qotmaymiz: xabar berib,
  // standart mikrofonga o‘tishga urinamiz; u ham bo‘lmasa — qayta boshlashni so‘raymiz.
  let micRecovering = false;
  // Gate o'zini sezgirroq (yoki qattiqroq) qilganda. Birinchi marta egasiga aytib qo'yamiz:
  // "nega o'zgardi" degan savol tug'ilmasin va kerak bo'lsa sozlamadan qaytarsin.
  let sensNoted = false;
  function handleMicSens(r) {
    logR('info', `mikrofon sezgirligi o‘zi o‘zgardi: ×${r.sens.toFixed(2)} — ${r.why}`);
    if (sensNoted) return;
    sensNoted = true;
    if (r.sens < 1) toast('Ovozingiz past keldi — mikrofon sezgirligi o‘zi oshirildi', 'ok');
  }

  async function handleMicLost() {
    if (!session || micRecovering) return;
    micRecovering = true;
    logR('warn', 'mikrofon uzildi — standart mikrofonga o‘tyapman');
    toast('Mikrofon uzildi — standart mikrofonga o‘tdim', 'err');
    // Qo'lsiz rejimda ekrandagi xabar ko'rinmaydi — ovozda aytiladi (main.js).
    try { api.qolsiz.micLost(); } catch (_) {}
    try {
      mic.stop();
      await new Promise(r => setTimeout(r, 300));
      if (!session) return;
      await mic.start(micHandler, '', 16000, micSens());   // bo‘sh = standart qurilma
      mic.onLost = handleMicLost; mic.onSens = handleMicSens;
      if (!micMuted) { setOrb('listening'); session.idleStatus(); }
      updateMicInfo();
    } catch (e) {
      logR('error', 'mikrofonni tiklab bo‘lmadi: ' + e.message);
      toast('Mikrofon topilmadi — suhbatni qayta boshlang', 'err');
      setStatus('Mikrofon yo‘q', 'Qurilmani ulab, suhbatni qayta boshlang');
    } finally { micRecovering = false; }
  }

  // Asosiy ekranda qaysi mikrofon faol ekanini ko‘rsatamiz (seans davomida).
  const MIC_ON_SVG = '<svg viewBox="0 0 16 16"><rect x="6" y="2" width="4" height="7" rx="2"/>'
    + '<path d="M3.6 7.4a4.4 4.4 0 0 0 8.8 0M8 11.8V14"/></svg>';
  const MIC_OFF_SVG = '<svg viewBox="0 0 16 16"><path d="M6 3.6A2 2 0 0 1 10 4v2.6M6 6.2V7a2 2 0 0 0 2.9 1.8"/>'
    + '<path d="M3.6 7.4a4.4 4.4 0 0 0 6.6 3.5M12.4 7.4v.3M8 11.8V14M2.6 2.6l10.8 10.8"/></svg>';
  function updateMicInfo() {
    const el = $('#micInfo'); if (!el) return;
    el.innerHTML = '';
    el.classList.toggle('off', micMuted);
    if (!session && !micMuted) return;              // seans yo'q, mikrofon ham o'chirilmagan — yozuv kerak emas
    const ic = document.createElement('i'); ic.className = 'mi-ic';
    ic.innerHTML = micMuted ? MIC_OFF_SVG : MIC_ON_SVG;
    const tx = document.createElement('span'); tx.className = 'mi-tx';
    tx.textContent = micMuted ? 'Mikrofon o‘chiq' : ((mic.actual && mic.actual.label) || 'Standart mikrofon');
    el.append(ic, tx);
  }

  // ---------- "Hey Suhbat" uyg'otuvchi so'z (ixtiyoriy) ----------
  // Seans yo'q paytda alohida mikrofon ochiq turadi; qisqa gap eshitilsa — uni transkripsiya qilib
  // "Suhbat" bor-yo'qligini tekshiradi (main: wake:check). Topilsa seans boshlanadi va qolgan gap
  // birinchi buyruq bo'ladi. Standart O'CHIQ — yoqilsa har qisqa gapni transkripsiya qiladi (sarf).
  const wakeMic = new Mic();
  let wakeOn = false, wakeBusy = false, wakeRec = null, wakeRecMs = 0, wakePre = [];
  // "Eshitdim, lekin uyg'otuvchi so'z emas" xabari bir marta ko'rsatiladi (g'ovlamasin).
  let wakeMissNoted = false;
  // 1.38.0 — JIM KARLIK tuzatildi: wake tekshiruvi xato bersa (Gemini kunlik limiti 429,
  // kalit, tarmoq) ILGARI faqat jurnalga yozilardi — egasi "Suhbat… Suhbat…" deb
  // chaqiraveradi, ilova "tinglayapman" ko'rinishida JIM turardi. Endi ketma-ket 3 xatodan
  // keyin ekranda sababi aytiladi (soatiga bir marta — g'ovlamasin); muvaffaqiyatli
  // tekshiruv hisobni nollaydi.
  let wakeFails = 0, wakeFailNotedAt = 0;
  let lastWakeKey = '', lastWakeAt = 0;
  function noteWakeFail(err) {
    wakeFails++;
    if (wakeFails < 3) return;
    const now = Date.now();
    if (now - wakeFailNotedAt < 60 * 60 * 1000) return;
    wakeFailNotedAt = now;
    const e = String(err || '');
    const why = /429|quota|resource_exhausted|rate limit|kunlik_limit/i.test(e)
      ? 'AI limiti tugagan ko‘rinadi — limit yangilangach o‘zi tiklanadi'
      : /401|403|api key|kalit/i.test(e) ? 'API kalit ishlamayapti — Sozlamalarni tekshiring'
      : /fetch|network|tarmoq|ENOT|ECONN|timeout/i.test(e) ? 'internet bilan muammo ko‘rinadi'
      : 'sababi jurnalda (Sozlamalar › Jurnal)';
    toast(`“Suhbat” deb chaqirsangiz ham eshitolmayapman: ${why}`, 'err');
    setStatus('Uyg‘otuvchi so‘z ishlamayapti', why);
  }
  async function startWakeListener() {
    if (wakeOn || session) return;
    try { if (!settings) settings = await api.settings.get(); } catch (_) {}
    if (!settings || !settings.wakeWord) return;
    if (navigator.onLine === false) return;
    try {
      wakeRec = null; wakeRecMs = 0; wakePre = []; wakeBusy = false; wakeFails = 0;
      await wakeMic.start(onWakeChunk, settings.micDeviceId, 16000, 'wake');
      wakeOn = true;
      logR('info', 'uyg‘otuvchi so‘z tinglovi yoqildi');
    } catch (e) { logR('warn', 'wake mic: ' + e.message); }
  }
  function stopWakeListener() {
    if (!wakeOn) return;
    wakeOn = false; wakeBusy = false; wakeRec = null; wakeRecMs = 0; wakePre = [];
    try { wakeMic.stop(); } catch (_) {}
  }
  // UYG'OTUVCHI SO'Z: gapning boshi (1.16.6).
  // Egasi: "suhbat rejimi yonganda men suhbat desam ishga tushmayapti". Uyg'otuvchi so'z —
  // gapning BIRINCHI so'zi, ya'ni gate ochilgunicha o'tgan 200–800 ms aynan o'sha so'zning
  // o'zi. Zaxira 3 kadr (300 ms) edi: "suhbat" serverga "hbat" bo'lib borardi va tabiiyki
  // mos kelmasdi. Endi 8 kadr (800 ms) — Live yo'lidagi `look` navbati bilan bir xil.
  const WAKE_PRE = 8;
  // "suhbat, telegramni och" — 3.2 s dan uzun bo'lsa BUTUN gap tashlanardi. Endi 6 s.
  const WAKE_MAX_MS = 6000;
  function onWakeChunk(d) {
    // 1.48.1: tekshiruv ketayotganda ham yozib borilaveradi — ilgari bu paytda aytilgan
    // ikkinchi "Suhbat" JIM tashlab yuborilardi ("yonmayapti").
    if (!wakeOn || session) return;
    if (!wakeRec) {
      wakePre.push(d.pcm); if (wakePre.length > WAKE_PRE) wakePre.shift();
      if (d.started || d.speaking) { wakeRec = wakePre.slice(); wakePre = []; wakeRecMs = wakeRec.length * 100; }
      return;
    }
    wakeRec.push(d.pcm); wakeRecMs += 100;
    if (d.ended || !d.speaking || wakeRecMs > WAKE_MAX_MS) {
      const chunks = wakeRec, ms = wakeRecMs; wakeRec = null; wakeRecMs = 0;
      if (ms >= 300 && ms <= WAKE_MAX_MS) checkWake(chunks);   // uyg'otuvchi so'z qisqa bo'ladi
    }
  }
  let wakePending = null;
  async function checkWake(chunks) {
    if (session) return;
    if (wakeBusy) { wakePending = chunks; return; }   // eng oxirgi gap navbatda kutadi
    wakeBusy = true;
    try {
      const b64 = b64FromBuffer(encodeWav(chunks, 16000));
      const r = await api.gemini.wakeCheck(b64);
      if (r && r.ok && r.hit && !session) {
        logR('info', (r.direct ? 'uyg‘otuvchi so‘zsiz ANIQ buyruq qabul qilindi' : 'uyg‘otuvchi so‘z eshitildi') + (r.rest ? ': ' + r.rest : ''));
        stopWakeListener();
        const rest = (r.rest || '').trim();
        // 1.47.3: aynan shu gap 30 s ichida yana kelsa (takrorlanayotgan yozuv, ovozli video,
        // yon odam) ikkinchi marta bajarilmaydi.
        const key = rest.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
        if (key && key === lastWakeKey && Date.now() - lastWakeAt < 30000) {
          logR('info', 'takroriy uyg‘otuvchi buyruq e’tiborsiz qoldirildi: ' + rest);
          startWakeListener();
          return;
        }
        lastWakeKey = key; lastWakeAt = Date.now();
        if (rest) await runCommand(rest);   // seansni boshlaydi va buyruqni ishonchli yuboradi (retry bilan)
        else await startSession();
        return;
      }
      // Eshitdi-yu mos kelmadi — ILGARI JIM O'TARDI va egasi "ishlamayapti" deb o'ylardi.
      // Endi nima eshitilgani jurnalga yoziladi va bir marta ekranda ko'rsatiladi:
      // shunda egasi STT uni qanday yozganini ko'radi ("sohbat", "suvhat…").
      if (r && r.ok && !r.hit) {
        wakeFails = 0;   // tekshiruvning o'zi ishladi — karlik hisobi nollanadi
        const heard = (r.text || '').trim();
        if (heard) {
          logR('info', `uyg‘otuvchi so‘z emas, eshitilgani: “${heard}”`);
          if (!wakeMissNoted) {
            wakeMissNoted = true;
            toast(`Eshitdim: “${heard.slice(0, 40)}” — uyg‘otuvchi so‘z emas. “Suhbat” deng.`, 'ok');
          }
        } else logR('info', 'uyg‘otuvchi so‘z: ovoz eshitildi, matnga aylanmadi');
      } else if (r && !r.ok) {
        logR('warn', 'wake check ishlamadi' + (r.error ? ': ' + r.error : ''));
        noteWakeFail(r.error);
      }
    } catch (e) { logR('warn', 'wake check: ' + e.message); noteWakeFail(e.message); }
    finally {
      wakeBusy = false;
      const nx = wakePending; wakePending = null;
      if (nx && wakeOn && !session) checkWake(nx);
    }
  }

  // Main only needs to know a conversation is live so the autopilot stays quiet. Raised only
  // once a session really exists, cleared on every way out.
  function markSession(live) { try { api.app.sessionState(!!live); } catch (_) {} if (!live) setTimeout(() => { if (acct.loggedIn) fillAccount(); }, 1500); }

  // ---------- Session lifecycle ----------
  async function startSession() {
    if (session) return;
    stopWakeListener();   // seans mikrofoni bilan to'qnashmasin
    // Internet yo‘q bo‘lsa — chalkash texnik xato o‘rniga aniq ayt (hamma rejim tarmoqqa tayanadi).
    if (navigator.onLine === false) {
      toast('Internetga ulanmagansiz — avval internetni yoqing', 'err');
      setStatus('Internet yo‘q', 'Ulanishni tekshirib, qayta boshlang');
      return;
    }
    settings = await api.settings.get();
    const needClaude = isClaude(settings.engine);
    const loggedIn = !!settings.accountToken;
    if (needClaude) {
      // Akkaunt bilan kirgan bo‘lsa Claude ham, quloq (Gemini) ham server orqali — kalit shart emas.
      if (!settings.claudeKey && !loggedIn) { showWelcome(); return; }
      if (settings.engine === 'claude-voice' && !settings.apiKey && !loggedIn) {
        openPanel('settingsPanel'); unfoldOwnKeys();
        toast('Ovozli rejim uchun Gemini kaliti kerak (quloq). Yoki akkaunt bilan kiring, yoki “Yozma” rejimni tanlang.', 'err');
        return;
      }
    } else if (!settings.apiKey || /^(live|hybrid)$/.test(settings.engine) && !settings.apiKey) {
      // Live rejimlar o‘z Gemini kalitini talab qiladi (server orqali o‘tmaydi).
      const alt = (settings.claudeKey || loggedIn) ? (loggedIn || settings.apiKey ? 'claude-voice' : 'claude-text') : null;
      if (settings.engine === 'backup' && loggedIn) { /* zaxira rejim server orqali ishlaydi */ }
      else if (alt) {
        settings = await api.settings.set({ engine: alt });
        toast(alt === 'claude-voice' ? 'Gemini Live uchun o‘z kalit kerak — Ovozli rejimga o‘tdim' : 'Gemini kaliti yo‘q — Yozma rejimga o‘tdim');
      } else {
        showWelcome();
        return;
      }
    }
    transcript = []; farewellPending = false; fallbackUsed = false;
    sessionStartedAt = new Date().toISOString(); sessionEngine = settings.engine;
    $('#captions').innerHTML = '';
    $('#captions').classList.toggle('hidden', !settings.showCaptions);
    // 1.16.4 — ulanish 1-3 s ketadi, lekin gap endi YO'QOLMAYDI (LiveSession.preRoll /
    // BackupSession darhol yozadi). Egasi buni bilishi kerak: "kutib turing" demaymiz.
    setOrb('connecting'); setStatus('Ulanyapti…', 'Gapiravering — aytganingiz yo‘qolmaydi');
    player.onStart = () => { if (session) { setOrb('speaking'); setStatus('Gapiryapti…', 'Gapini bo‘lish uchun shunchaki gapiring'); } };
    player.onIdle = () => {
      if (!session) return;
      if (farewellPending && !session.speakingPending) { setTimeout(() => { if (farewellPending) endSession({ reason: 'farewell' }); }, 500); return; }
      if (!(session instanceof BackupSession && session.busy)) { setOrb('listening'); session.idleStatus(); }
    };
    player.applySink();
    logR('info', `session start: engine=${settings.engine}`);

    markSession(true);
    try {
      if (settings.engine === 'live' || settings.engine === 'hybrid') {
        const hybrid = settings.engine === 'hybrid';
        const systemPrompt = await api.gemini.liveSystemPrompt(hybrid ? 'hybrid' : 'live');
        session = new LiveSession({
          apiKey: settings.apiKey, model: liveModelOf(settings), fallbackModel: settings.liveModelFallback,
          voice: settings.liveVoice, systemPrompt, textOut: hybrid,
          language: settings.language, autoEnd: !!settings.autoEndOnFarewell,
          tools: await liveTools(),
          // TO'LIQ ESHITISH (1.17.0): qo'lsiz (mashina) rejimida va "qattiq" mikrofon
          // sozlamasida gate SAQLANADI — u yerda radio/yondagi odam ovozi bor. Qolgan
          // hamma holatda qaror Google VAD'niki: biz hech narsani to'smaymiz.
          openEar: !settings.carMode && settings.micSensitivity !== 'strict',
        }, engineCtx);
        await mic.start(micHandler, settings.micDeviceId, 16000, micSens());
        mic.onLost = handleMicLost; mic.onSens = handleMicSens;
        updateMicInfo();
        player.ensure();
        session.connect();
      } else {
        const claudeBrain = isClaude(settings.engine) ? (async (w, h, t) => {
          // Ish davomida "To'xtat" tugmasi ko'rinadi (qotib qolsa yoki noto'g'ri ketsa).
          $('#btnStopTask').classList.remove('hidden');
          try { return await api.claude.turn(w, h, t); }
          finally { $('#btnStopTask').classList.add('hidden'); }
        }) : null;
        const textOnly = isTextOnly(settings.engine);
        session = new BackupSession({ autoEnd: !!settings.autoEndOnFarewell, brain: claudeBrain }, engineCtx);
        if (!textOnly) { await mic.start(micHandler, settings.micDeviceId, 16000, micSens()); mic.onLost = handleMicLost; mic.onSens = handleMicSens; updateMicInfo(); }
        player.ensure();
        if (textOnly) {
          typingOn = true;
          session.idleStatus = () => setStatus('Yozing — javobini ovoz bilan aytadi.', 'Claude yozma rejim: mikrofon ishlatilmaydi');
        }
        session.start();
      }
    } catch (e) {
      logR('error', 'start failed: ' + (e.stack || e.message));
      toast('Mikrofon yoki ulanish xatosi: ' + e.message, 'err');
      session = null; markSession(false); typingOn = false;
      mic.stop(); setOrb('idle'); setStatus('Boshlash uchun tugmani bosing.');
      $('#typeRow').classList.add('hidden');
      return;
    }
    updateButtons(true);
    $('#typeRow').classList.toggle('hidden', !typingOn);
    if (typingOn) $('#typedInput').focus();
  }

  let endSeq = 0;
  async function endSession({ silent, reason } = {}) {
    if (!session) return;
    const myEnd = ++endSeq;
    const s = session; session = null; farewellPending = false;
    markSession(false);
    try { s.close(); } catch (_) {}
    mic.onLost = null; mic.stop(); player.stop();
    updateMicInfo();
    logR('info', `session end: reason=${reason || 'user'} turns=${transcript.length}`);
    if (reason === 'farewell') toast('Xayrlashdingiz — suhbat yakunlandi', 'ok');
    updateButtons(false);
    setOrb('idle');
    $('#typeRow').classList.add('hidden');
    typingOn = false;
    const tr = transcript.filter(t => t.text && t.text.trim());
    const userTurns = tr.filter(t => t.role === 'user').length;
    if (settings && settings.memoryEnabled && userTurns >= 1 && tr.length >= 2) {
      setStatus('Xotira yangilanmoqda…');
      const r = await api.memory.learn(tr, 'call', { engine: sessionEngine, startedAt: sessionStartedAt });
      if (r.ok) { setStatus('Suhbat yakunlandi.'); showSummary(r); }
      else {
        setStatus('Suhbat yakunlandi.');
        if (!silent) toast('Xotira yangilanmadi: ' + r.error + (r.sessionId ? ' — Suhbatlar tarixidan qayta urinib ko‘ring' : ''), 'err');
      }
    } else if (settings && settings.saveTranscripts && tr.length) {
      await api.memory.learn(tr, 'call', { engine: sessionEngine, startedAt: sessionStartedAt }).catch(() => {});
      setStatus('Suhbat yakunlandi.');
    } else {
      setStatus('Suhbat yakunlandi.');
    }
    // A conversation may have started during the await; never wipe its turns.
    if (myEnd === endSeq && !session) transcript = [];
    // Seans tugadi — uyg'otuvchi so'z yoqilgan bo'lsa yana tinglashga qaytamiz.
    setTimeout(() => { if (!session) startWakeListener(); }, 800);
  }

  let micMuted = false;
  function applyMute() {
    const btn = $('#btnMute');
    btn.textContent = micMuted ? 'Mikrofonni yoqish' : 'Mikrofonni o‘chirish';
    btn.classList.toggle('on', micMuted);
    try { mic.setMuted(micMuted); } catch (_) {}
    if (micMuted) setStatus('Mikrofon o‘chiq', 'Yoqish uchun tugmani bosing');
    else if (session) { setOrb('listening'); session.idleStatus(); }
    updateMicInfo();
  }
  $('#btnMute').addEventListener('click', () => { micMuted = !micMuted; applyMute(); });

  // Internet uzilsa/ulansa — aniq xabar (chalkash texnik xato o‘rniga).
  window.addEventListener('offline', () => {
    toast('Internet uzildi', 'err'); logR('warn', 'offline');
    // Navbat to'xtaydi, ish YO'QOLMAYDI — internet qaytganda davom etadi.
    try { api.navbat.tarmoq(false); } catch (_) {}
    if (session) setStatus('Internet uzildi', 'Javob kelmasligi mumkin — ulanishni tekshiring');
    stopWakeListener();
  });
  window.addEventListener('online', () => {
    toast('Internet qaytdi', 'ok'); logR('info', 'online');
    try { api.navbat.tarmoq(true); } catch (_) {}
    if (session && !micMuted) { setOrb('listening'); session.idleStatus(); }
    if (!session && settings && settings.wakeWord) startWakeListener();   // faqat wake yoqilgan bo'lsa
  });

  document.querySelectorAll('.card-title.foldable').forEach(h => {
    h.closest('.card').classList.add('folded');
    h.addEventListener('click', () => h.closest('.card').classList.toggle('folded'));
  });

  function updateButtons(active) {
    $('#btnCall').textContent = active ? 'Suhbatni yakunlash' : 'Suhbatni boshlash';
    $('#btnCall').className = 'big ' + (active ? 'danger' : 'primary');
    $('#liveBar').classList.toggle('hidden', !active);
    document.body.classList.toggle('in-session', !!active);
    if (!active && micMuted) { micMuted = false; applyMute(); }
  }

  // ---------- Session summary card ----------
  const LIST_ICON = {
    del: '<svg viewBox="0 0 16 16"><path d="M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6"/></svg>',
    done: '<svg viewBox="0 0 16 16"><path d="M3.2 8.5l3.1 3.1L12.8 5"/></svg>',
  };
  function fillList(ul, items, render, onRemove, removeKind = 'del') {
    ul.innerHTML = '';
    for (const it of items) {
      const li = document.createElement('li');
      const span = document.createElement('span'); span.append(...render(it));
      li.appendChild(span);
      if (onRemove) {
        const kind = removeKind === 'done' ? 'done' : 'del';
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'li-act ' + kind; b.innerHTML = LIST_ICON[kind];
        b.title = kind === 'done' ? 'Bajarildi' : 'O‘chirish';
        b.setAttribute('aria-label', b.title);
        b.addEventListener('click', async () => { await onRemove(it); li.remove(); });
        li.appendChild(b);
      }
      ul.appendChild(li);
    }
  }
  function showSummary(r) {
    const a = r.added || { facts: [], people: [], followUps: [] };
    // Nothing new learned: no card. A sheet that says "Suhbat yakunlandi" and nothing else is noise.
    if (!a.facts.length && !a.people.length && !a.followUps.length) return;
    $('#sumText').textContent = r.summary || '';
    $('#sumFactsWrap').classList.toggle('hidden', !a.facts.length);
    fillList($('#sumFacts'), a.facts, f => [document.createTextNode(f.text)], f => api.memory.deleteFact(f.id));
    $('#sumPeopleWrap').classList.toggle('hidden', !a.people.length);
    fillList($('#sumPeople'), a.people, p => [document.createTextNode(`${p.name}${p.relation ? ' — ' + p.relation : ''}${p.notes ? ': ' + p.notes : ''}`)], p => api.memory.deletePerson(p.id));
    $('#sumFollowWrap').classList.toggle('hidden', !a.followUps.length);
    fillList($('#sumFollow'), a.followUps, u => [document.createTextNode(u.text)], u => api.memory.doneFollowUp(u.id));
    $('#summaryCard').classList.remove('hidden');
  }
  $('#sumClose').addEventListener('click', () => $('#summaryCard').classList.add('hidden'));
  $('#summaryCard').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.classList.add('hidden'); });

  $('#btnCall').addEventListener('click', () => session ? endSession() : startSession());
  $('#btnStopTask').addEventListener('click', async () => {
    const was = await api.claude.cancel();
    toast(was ? 'To‘xtatilyapti…' : 'To‘xtatadigan ish yo‘q');
  });
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
    if (e.code === 'Escape') {
      if (!$('#btnStopTask').classList.contains('hidden')) api.claude.cancel();   // avval ishni to'xtat
      else if (!$('#summaryCard').classList.contains('hidden')) $('#summaryCard').classList.add('hidden');
      else if (session) endSession();
    }
  });

  // ---------- Tools (Live engines call these; Claude runs them in main) ----------
  async function handleToolCall(name, args) {
    setStatus('Bajarilmoqda…', TOOL_LABEL[name] || name);
    const r = await api.jarvis.runTool(name, args);
    if (!r.ok) { logR('warn', `tool ${name}: ${r.error}`); return { ok: false, error: r.error }; }
    logR('info', `tool ${name} ok`);
    if (r.result && r.result.image) {
      // Live takes only text back from a tool: read the same window as text instead.
      const t = await api.jarvis.runTool('read_window', { limit: 120 });
      const tree = t.ok && t.result && t.result.tree ? t.result.tree : '';
      const gotTree = !!(t.ok && t.result && t.result.elements > 0);
      const x = gotTree ? null : await api.jarvis.runTool('read_text_on_screen', { limit: 150, force_ocr: true });
      const text = x && x.ok && x.result && x.result.text ? x.result.text : '';
      if (!tree && !text) return { ok: false, error: 'Bu rejimda rasmni ko‘ra olmayman va oyna ichi ham o‘qilmadi. Claude rejimiga o‘tilsa ekranni ko‘raman.' };
      return {
        ok: true,
        screen: (r.result.screen ? `ekran ${r.result.screen.width}x${r.result.screen.height}\n` : '') + tree,
        text: text.slice(0, 4000),
        note: 'Bu rejimda rasmni ko‘rmayman, shuning uchun oyna matn ko‘rinishida berildi — koordinatalar bosish uchun yaroqli.',
      };
    }
    return { ok: true, ...r.result };
  }

  // ---------- Typed input ----------
  async function sendTyped() {
    const inp = $('#typedInput'); const t = inp.value.trim();
    if (!t) return;
    if (!session) { toast('Avval suhbatni boshlang'); return; }
    // sendTypedText async bo‘lishi mumkin (Claude) — natijani KUTAMIZ, faqat yuborilsa tozalaymiz.
    let ok = false;
    try { ok = await session.sendTypedText(t); } catch (_) { ok = false; }
    if (ok) inp.value = '';
    else toast('Hozir yuborib bo‘lmadi — suhbat band, biroz kutib qayta urining', 'err');
  }
  $('#typedSend').addEventListener('click', sendTyped);
  $('#typedInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); sendTyped(); } });
  $('#btnKeyboard').addEventListener('click', () => {
    typingOn = !typingOn;
    $('#btnKeyboard').classList.toggle('active', typingOn);
    $('#typeRow').classList.toggle('hidden', !(session && typingOn));
    if (typingOn && session) $('#typedInput').focus();
  });

  // ---------- Akkaunt (sayt bilan ulanish) ----------
  let acct = { loggedIn: false };
  const AVATAR_SVG = '<svg viewBox="0 0 16 16"><circle cx="8" cy="5.7" r="2.5"/>'
    + '<path d="M3 13.6a5 5 0 0 1 10 0"/></svg>';
  const initialOf = (t) => (String(t || '?').trim().charAt(0) || '?');
  const planName = (p) => (p === 'pro' ? 'Pro' : p === 'ega' ? 'Cheksiz' : 'Bepul');
  const sinovText = (ms) => { const m = Math.max(0, Math.floor(ms / 60000)), h = Math.floor(m / 60); return h >= 1 ? `${h} soat ${m % 60} daqiqa` : `${m} daqiqa`; };
  function renderAccount(st) {
    acct = st && typeof st === 'object' ? st : { loggedIn: false };
    const on = !!acct.loggedIn;
    const shown = acct.name || String(acct.email || '').split('@')[0];
    $('#btnAccount').classList.toggle('out', !on);
    const av = $('#chipAvatar');
    if (on) { av.classList.remove('anon'); av.textContent = initialOf(shown); }
    else { av.classList.add('anon'); av.innerHTML = AVATAR_SVG; }
    $('#chipText').textContent = on ? shown : 'Kirish';
    $('#accLoggedOut').classList.toggle('hidden', on);
    $('#accLoggedIn').classList.toggle('hidden', !on);
    const line = $('#usageLine');
    line.className = 'usage-line'; line.textContent = '';
    if (on) {
      $('#accAvatar').textContent = initialOf(shown);
      $('#accName').textContent = shown;
      $('#accWho').textContent = acct.email || '';
      const badge = $('#planBadge');
      const sr = acct.sarf;
      const sn = sr && sr.sinov;
      const fill = $('#usageFill');
      if (sr && sr.cheksiz) {
        badge.textContent = 'Cheksiz'; badge.classList.add('pro');
        $('#usageText').textContent = `${sr.bugun} so‘rov`; fill.style.width = '0%'; fill.className = '';
        $('#usageNote').textContent = 'Egasi hisobi — cheklovsiz.';
        line.textContent = 'Cheksiz';
      } else if (sn && sn.tugadi) {
        badge.textContent = 'Sinov tugadi'; badge.classList.remove('pro');
        $('#usageText').textContent = '24 soat tugadi'; fill.style.width = '100%'; fill.className = 'full';
        $('#usageNote').textContent = 'Bepul 24 soatlik sinov tugadi. Davom etish uchun “Pro olmoqchiman” tugmasini bosing yoki o‘z API kalitingizni kiriting.';
        line.textContent = 'Sinov tugadi — Pro kerak'; line.classList.add('full');
      } else if (sn && acct.plan !== 'pro') {
        badge.textContent = 'Sinov'; badge.classList.remove('pro');
        const pctT = Math.min(100, Math.round(100 * (1 - sn.qoldiMs / 86400000)));
        $('#usageText').textContent = `${sinovText(sn.qoldiMs)} qoldi`; fill.style.width = pctT + '%'; fill.className = pctT >= 80 ? 'warn' : '';
        $('#usageNote').textContent = `24 soatlik bepul sinov · bugun ${sr.bugun} / ${sr.limit} so‘rov. Keyin Pro kerak bo‘ladi.`;
        line.textContent = `Sinov · ${sinovText(sn.qoldiMs)} qoldi`;
        line.classList.toggle('warn', sn.qoldiMs < 3 * 3600000);
      } else {
        badge.textContent = planName(acct.plan); badge.classList.toggle('pro', acct.plan === 'pro');
        if (sr && Number.isFinite(sr.limit) && sr.limit > 0) {
          const pct = Math.min(100, Math.round(100 * sr.bugun / sr.limit));
          $('#usageText').textContent = `${sr.bugun} / ${sr.limit} so‘rov`;
          fill.style.width = pct + '%';
          fill.className = pct >= 100 ? 'full' : pct >= 80 ? 'warn' : '';
          $('#usageNote').textContent = pct >= 100
            ? 'Bugungi limit tugadi — ertaga yangilanadi. O‘z kalitingizni kiritsangiz hozir davom etasiz.'
            : 'Limit har kuni yangilanadi. O‘z kalitingiz bo‘lsa — cheksiz.';
          line.textContent = pct >= 100 ? 'Bugungi limit tugadi — ertaga yangilanadi' : `${planName(acct.plan)} · bugun ${sr.bugun} / ${sr.limit}`;
          line.classList.toggle('warn', pct >= 80 && pct < 100); line.classList.toggle('full', pct >= 100);
        } else { $('#usageText').textContent = '—'; fill.style.width = '0%'; fill.className = ''; }
      }
      const dv = $('#accDevices'); dv.innerHTML = '';
      for (const d of (acct.devices || []).filter(x => x.platform !== 'web')) {
        const row = document.createElement('div');
        row.className = 'acc-dev' + (d.active ? ' on' : '');
        row.innerHTML = '<span class="dot"></span><span></span><i></i>';
        row.children[1].textContent = d.name;
        row.children[2].textContent = d.active ? 'ulangan' : 'uzilgan';
        dv.appendChild(row);
      }
    }
    updateEngineOptions();
  }
  async function fillAccount() {
    try {
      const st = await api.account.status();
      renderAccount(st);
      if (st.loggedIn) {
        if (!$('#settingsPanel').classList.contains('hidden')) loadOwnerMsgs();   // ochiq panelda o'qildi bo'ladi
        else setUnread(st.unread || 0);
      }
      if (st.update) showUpdate(st.update);
    } catch (e) { logR('warn', 'account status: ' + e.message); }
  }
  // Ikki joydan kirish: Sozlamalar → Akkaunt (acc*) va birinchi ochilish (ob*).
  const AUTH_IDS = {
    acc: { email: '#accEmail', parol: '#accParol', status: '#accStatus', name: null },
    ob: { email: '#obEmail', parol: '#obParol', status: '#obStatus', name: '#obName' },
  };
  async function accAuth(royxat, src = 'acc') {
    const ids = AUTH_IDS[src];
    const email = $(ids.email).value.trim();
    const parol = $(ids.parol).value;
    const st = $(ids.status);
    if (!email || !parol) { st.textContent = 'Email va parolni kiriting'; st.className = 'help err'; return; }
    if (royxat && parol.length < 6) { st.textContent = 'Parol kamida 6 belgi bo‘lsin'; st.className = 'help err'; return; }
    st.textContent = royxat ? 'Ro‘yxatdan o‘tilmoqda…' : 'Kirilmoqda…'; st.className = 'help';
    const typed = ids.name ? $(ids.name).value.trim() : '';
    const name = typed || ($('#sUserName').value || '').trim() || email.split('@')[0];
    const r = await api.account.login(email, parol, { royxat, name });
    if (r.ok) {
      st.textContent = ''; $(ids.parol).value = '';
      toast(`Xush kelibsiz, ${r.user.name || r.user.email}!`, 'ok');
      hideWelcome();
      await fillAccount();
      if (settings && !settings.userName) { settings = await api.settings.set({ userName: r.user.name || name }); }
    } else if (r.code === 'qurilma_limiti') {
      st.className = 'help err';
      st.textContent = r.error + ' Ulanganlar: ' +
        (r.devices || []).map(d => `${d.name} (${d.platform})`).join(', ') +
        '. Saytdagi paneldan birini uzing, keyin qayta kiring.';
    } else { st.textContent = r.error || 'Xato'; st.className = 'help err'; }
  }
  $('#accLogin').addEventListener('click', () => accAuth(false));
  $('#accRegister').addEventListener('click', () => accAuth(true));
  $('#accParol').addEventListener('keydown', (e) => { if (e.key === 'Enter') accAuth(false); });
  $('#accLogout').addEventListener('click', async () => { await api.account.logout(); toast('Akkauntdan chiqdingiz'); await fillAccount(); fillSettings(); });
  $('#accPlans').addEventListener('click', async () => {
    const st = await api.account.status().catch(() => ({}));
    api.app.openExternal((st.serverUrl || 'https://ai-control-uz.vercel.app') + '/app#tariflar');
  });
  $('#btnAccount').addEventListener('click', () => {
    openPanel('settingsPanel');
    if (!acct.loggedIn) setTimeout(() => $('#accEmail').focus(), 80);
  });

  // ---------- Xush kelibsiz (birinchi ochilish) ----------
  let obRegister = false;
  function showWelcome() { $('#welcome').classList.remove('hidden'); setTimeout(() => $('#obEmail').focus(), 60); }
  function hideWelcome() { $('#welcome').classList.add('hidden'); }
  function obMode(reg) {
    obRegister = reg;
    $('#obNameRow').classList.toggle('hidden', !reg);
    $('#obGo').textContent = reg ? 'Ro‘yxatdan o‘tish' : 'Kirish';
    $('#obToggle').textContent = reg ? 'Akkauntim bor — kirish' : 'Akkauntim yo‘q — ro‘yxatdan o‘tish';
    $('#obStatus').textContent = '';
  }
  $('#obToggle').addEventListener('click', () => obMode(!obRegister));
  $('#obGo').addEventListener('click', () => accAuth(obRegister, 'ob'));
  $('#obParol').addEventListener('keydown', (e) => { if (e.key === 'Enter') accAuth(obRegister, 'ob'); });
  $('#obLater').addEventListener('click', hideWelcome);
  $('#obOwnKeys').addEventListener('click', () => { hideWelcome(); openPanel('settingsPanel'); unfoldOwnKeys(); setTimeout(() => $('#sClaudeKey').focus(), 100); });
  function unfoldOwnKeys() { $('#ownKeysCard').classList.remove('folded'); }
  $('#accSync').addEventListener('click', async () => {
    $('#accStatus').textContent = 'Sinxronlanmoqda…'; $('#accStatus').className = 'help';
    await api.account.sync();
    $('#accStatus').textContent = 'Xotira sinxronlandi'; $('#accStatus').className = 'help ok';
  });
  $('#accUpdateCheck').addEventListener('click', async () => {
    const r = await api.account.checkUpdate();
    const st = $('#accStatus');
    if (!r.ok) { st.textContent = r.error; st.className = 'help err'; return; }
    if (r.update) { showUpdate(r.update); st.textContent = ''; }
    else { st.textContent = `Eng yangi versiyadasiz (${r.current})`; st.className = 'help ok'; }
  });

  // Yangilanish banneri — sayt yangi .pkg/.exe chiqarsa shu chiqadi.
  function showUpdate(u) {
    $('#updateText').textContent = `Yangi versiya ${u.version} chiqdi${u.notes ? ' — ' + u.notes : ''}`;
    $('#updateBar').classList.remove('hidden');
  }
  $('#updateGo').addEventListener('click', async () => {
    $('#updateText').textContent = 'Yuklab olinmoqda…';
    const r = await api.account.installUpdate();
    if (r.ok) { $('#updateText').textContent = 'O‘rnatuvchi ochildi — ilova o‘zi yangilanib qayta ochiladi.'; }
    else { $('#updateText').textContent = 'Yuklab olinmadi: ' + r.error; }
  });
  $('#updateLater').addEventListener('click', () => $('#updateBar').classList.add('hidden'));
  api.on('hamdard:update', showUpdate);
  api.on('hamdard:loggedOut', () => { toast('Bu qurilma akkauntdan uzildi — qayta kiring', 'err'); fillAccount(); });
  // 1.38.0 — main jarayondan umumiy ogohlantirish (masalan: Electron qobig'i eskirgan).
  api.on('hamdard:toast', (p) => { if (p && p.text) toast(p.text, p.kind === 'err' ? 'err' : 'ok'); });

  // ---------- Egasi bilan suhbat ----------
  function setUnread(n) {
    const d = $('#ownerUnread'); d.textContent = n > 0 ? String(n) : ''; d.classList.toggle('hidden', !(n > 0));
    $('#btnAccount').classList.toggle('has-unread', n > 0);
    let dot = $('#btnAccount .chip-dot');
    if (n > 0 && !dot) { dot = document.createElement('i'); dot.className = 'chip-dot'; $('#btnAccount').appendChild(dot); }
    if (!(n > 0) && dot) dot.remove();
  }
  function renderOwnerMsgs(list) {
    const box = $('#ownerMsgs'); box.innerHTML = '';
    if (!list.length) { const p = document.createElement('div'); p.className = 'help'; p.textContent = 'Hali xabar yo‘q. Pro olish yoki savol uchun shu yerga yozing.'; box.appendChild(p); }
    for (const m of list) {
      const el = document.createElement('div');
      el.className = 'om ' + (m.from === 'admin' ? 'owner' : 'me');
      el.appendChild(document.createTextNode(m.text));                       // textContent — XSS yo'q
      const t = document.createElement('small');
      t.textContent = (m.from === 'admin' ? 'Egasi' : 'Siz') + ' · ' + new Date(m.at).toLocaleString('uz', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      el.appendChild(t); box.appendChild(el);
    }
    box.scrollTop = box.scrollHeight;
  }
  async function loadOwnerMsgs() {
    const r = await api.account.inbox().catch(() => null);
    if (r && r.ok) { renderOwnerMsgs(r.messages); setUnread(0); }
  }
  async function sendOwner(text) {
    text = String(text || '').trim(); if (!text) return;
    const st = $('#ownerStatus'); st.textContent = ''; st.className = 'help';
    const r = await api.account.send(text);
    if (r.ok) { $('#ownerInput').value = ''; renderOwnerMsgs(r.messages); }
    else { st.textContent = r.error; st.className = 'help err'; }
  }
  $('#ownerSend').addEventListener('click', () => sendOwner($('#ownerInput').value));
  $('#ownerInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') sendOwner($('#ownerInput').value); });
  $('#ownerBuy').addEventListener('click', () => { $('#ownerInput').value = 'Pro tarifni olmoqchiman. Qanday to‘lov qilaman?'; $('#ownerInput').focus(); });
  api.on('hamdard:xabar', (p) => {
    if (!p) return;
    if (p.sarf && acct.loggedIn) { acct.sarf = p.sarf; if (p.plan) acct.plan = p.plan; renderAccount(acct); }
    const open = !$('#settingsPanel').classList.contains('hidden');
    if (p.open) openPanel('settingsPanel');
    else if (open && p.unread > 0) loadOwnerMsgs();
    else setUnread(p.unread || 0);
  });

  // Saytdan kelgan buyruqning holati — xalaqit bermaydigan bildirish.
  api.on('hamdard:siteCmd', ({ phase, text, ok, natija }) => {
    if (phase === 'start') toast('Saytdan buyruq: ' + text.slice(0, 70), '');
    else toast(ok ? 'Sayt buyrug‘i bajarildi: ' + (natija || '').slice(0, 70) : 'Sayt buyrug‘i xato: ' + (natija || '').slice(0, 70), ok ? 'ok' : 'err');
  });

  // ---------- Panels ----------
  function openSettingsTab(name) {
    document.querySelectorAll('#setTabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
    document.querySelectorAll('#settingsPanel .pane').forEach(p => p.classList.toggle('hidden', p.dataset.pane !== name));
    const body = document.querySelector('#settingsPanel .panel-body'); if (body) body.scrollTop = 0;
  }
  document.querySelectorAll('#setTabs button').forEach(b => b.addEventListener('click', () => openSettingsTab(b.dataset.tab)));
  // Panel ichini to'ldirish xato bersa — panel jim o'lmasin. Ilgari bitta yo'q
  // maydon butun bo'limni bo'sh qoldirardi va sababi hech qayerda ko'rinmasdi.
  function panelFail(e) {
    logR('err', 'panel to\u2018lmadi: ' + ((e && e.message) || e));
    toast('Bo\u2018lim to\u2018liq ochilmadi \u2014 qaytadan urinib ko\u2018ring', 'err');
  }
  function fillPanel(id) {
    if (id === 'settingsPanel') { openSettingsTab('akkaunt'); return Promise.all([fillSettings(), fillAccount()]); }
    if (id === 'memoryPanel') return renderMemory();
    if (id === 'historyPanel') return renderHistory();
    if (id === 'jarvisPanel') return renderJarvis();
    return null;
  }
  function openPanel(id) {
    $('#' + id).classList.remove('hidden');
    try {
      const r = fillPanel(id);
      if (r && typeof r.catch === 'function') r.catch(panelFail);
    } catch (e) { panelFail(e); }
  }
  function closePanel(id) { $('#' + id).classList.add('hidden'); }
  document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => closePanel(b.dataset.close)));
  $('#btnSettings').addEventListener('click', () => openPanel('settingsPanel'));
  $('#btnMemory').addEventListener('click', () => openPanel('memoryPanel'));

  // ---------- Settings ----------
  function fillSelect(sel, items, value) {
    sel.innerHTML = '';
    for (const [v, label] of items) { const o = document.createElement('option'); o.value = v; o.textContent = label; sel.appendChild(o); }
    sel.value = value;
    if (sel.value !== value && items.length) sel.value = items[0][0];
  }

  async function fillSettings() {
    settings = await api.settings.get();
    $('#sApiKey').value = settings.apiKey || '';
    $('#sClaudeKey').value = settings.claudeKey || '';
    $('#sUserName').value = settings.userName || '';
    fillSelect($('#sClaudeModel'), CLAUDE_MODELS, settings.claudeModel || 'claude-sonnet-5-5');
    $('#sLanguage').value = settings.language || 'auto';
    $('#sEngine').value = settings.engine || 'claude-voice';
    fillSelect($('#sLiveVoice'), LIVE_VOICES, settings.liveVoice);
    $('#sTextProvider').value = settings.textProvider || 'auto';
    $('#sTtsProvider').value = settings.ttsProvider || 'auto';
    $('#sElevenKey').value = settings.elevenKey || '';
    elevenFill(settings.elevenVoiceId || '', settings.elevenVoiceName || '');
    await fillMacVoices(settings);
    await showActiveVoice();
    fillSelect($('#sEdgeUz'), EDGE_UZ, settings.edgeVoiceUz);
    fillSelect($('#sEdgeEn'), EDGE_EN, settings.edgeVoiceEn);
    updateEngineOptions();
    $('#ownKeysCard').classList.toggle('folded', !!acct.loggedIn && !settings.apiKey && !settings.claudeKey);
    $('#sCaptions').checked = !!settings.showCaptions;
    $('#sMemory').checked = !!settings.memoryEnabled;
    if ($('#sWakeWord')) $('#sWakeWord').checked = !!settings.wakeWord;
    fillModelSelect($('#sTextModel'), 'text', settings.textModel || 'auto');
    fillModelSelect($('#sLiteModel'), 'lite', settings.liteModel || 'auto');
    fillModelSelect($('#sLiveModel'), 'live', settings.liveModel || 'auto');
    showAutoModels();
    $('#sPersona2').value = settings.personaExtra || '';
    $('#sFarewell').checked = !!settings.autoEndOnFarewell;
    $('#sFallback').checked = !!settings.autoFallback;
    $('#sTranscripts').checked = !!settings.saveTranscripts;
    $('#sTray').checked = !!settings.keepInTray;
    $('#sLogin').checked = !!settings.launchAtLogin;
    $('#sHotkey').checked = !!settings.globalHotkey;
    $('#sReminder').checked = !!settings.reminderEnabled;
    $('#sReminderTime').value = settings.reminderTime || '21:00';
    if ($('#sMicSens')) $('#sMicSens').value = settings.micSensitivity || 'normal';
    $('#sKeyStatus').textContent = ''; $('#sKeyStatus').className = 'help';
    $('#sClaudeStatus').textContent = ''; $('#sClaudeStatus').className = 'help';
    $('#sModelsOut').textContent = '';
    api.app.info().then(i => { $('#sVersion').textContent = `${APP_NAME} ${i.version} · ${i.arch}`; }).catch(() => {});
    fillDevices();
  }
  async function fillDevices() {
    const mic = $('#sMic'), out = $('#sOut');
    const cur = { mic: settings.micDeviceId || '', out: settings.outputDeviceId || '' };
    mic.innerHTML = '<option value="">Standart mikrofon</option>';
    out.innerHTML = '<option value="">Standart chiqish</option>';
    try {
      // Device ids and labels stay blank until the page has held a microphone permission once
      // in this run. Without this probe every headset option carried an empty id, so selecting
      // it was the same as "Standart" — which is exactly why only the built-in mic ever opened.
      let probe = null;
      try { probe = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (_) {}
      const devs = await navigator.mediaDevices.enumerateDevices();
      for (const d of devs) {
        if (d.kind !== 'audioinput' && d.kind !== 'audiooutput') continue;
        if (!d.deviceId || d.deviceId === 'default' || d.deviceId === 'communications') continue;
        const o = document.createElement('option'); o.value = d.deviceId;
        o.textContent = d.label || ((d.kind === 'audioinput' ? 'Mikrofon ' : 'Chiqish ') + d.deviceId.slice(0, 6));
        (d.kind === 'audioinput' ? mic : out).appendChild(o);
      }
      if (probe) probe.getTracks().forEach(t => { try { t.stop(); } catch (_) {} });
    } catch (e) { logR('warn', 'enumerateDevices: ' + e.message); }
    mic.value = cur.mic; if (mic.value !== cur.mic) mic.value = '';
    out.value = cur.out; if (out.value !== cur.out) out.value = '';
  }
  $('#sSave').addEventListener('click', async () => {
    const patch = {
      apiKey: $('#sApiKey').value.trim(),
      claudeKey: $('#sClaudeKey').value.trim(),
      claudeModel: $('#sClaudeModel').value,
      textProvider: $('#sTextProvider').value,
      ttsProvider: $('#sTtsProvider').value,
      elevenKey: $('#sElevenKey').value.trim(),
      elevenVoiceId: $('#sElevenVoice').value,
      elevenVoiceName: elevenNameOf($('#sElevenVoice').value),
      macVoiceUz: $('#sMacVoiceUz').value,
      macVoiceEn: $('#sMacVoiceEn').value,
      userName: $('#sUserName').value.trim(),
      language: $('#sLanguage').value,
      engine: $('#sEngine').value,
      liveVoice: $('#sLiveVoice').value,
      edgeVoiceUz: $('#sEdgeUz').value,
      edgeVoiceEn: $('#sEdgeEn').value,
      showCaptions: $('#sCaptions').checked,
      memoryEnabled: $('#sMemory').checked,
      wakeWord: $('#sWakeWord') ? $('#sWakeWord').checked : !!(settings && settings.wakeWord),
      liveModel: $('#sLiveModel').value || 'auto',
      textModel: $('#sTextModel').value || 'auto',
      liteModel: $('#sLiteModel').value || 'auto',
      personaExtra: $('#sPersona2').value,
      micDeviceId: $('#sMic').value || '',
      micSensitivity: ($('#sMicSens') && $('#sMicSens').value) || 'normal',
      outputDeviceId: $('#sOut').value || '',
      autoEndOnFarewell: $('#sFarewell').checked,
      autoFallback: $('#sFallback').checked,
      saveTranscripts: $('#sTranscripts').checked,
      keepInTray: $('#sTray').checked,
      launchAtLogin: $('#sLogin').checked,
      globalHotkey: $('#sHotkey').checked,
      reminderEnabled: $('#sReminder').checked,
      reminderTime: /^\d\d:\d\d$/.test($('#sReminderTime').value) ? $('#sReminderTime').value : '21:00',
    };
    const before = settings || {};
    settings = await api.settings.set(patch);
    if (before.outputDeviceId !== settings.outputDeviceId) player.reset();
    // Uyg'otuvchi so'z yoqildi/o'chirildi — tinglovni darhol moslaymiz.
    if (before.wakeWord !== settings.wakeWord) { if (settings.wakeWord && !session) startWakeListener(); else stopWakeListener(); }
    $('#captions').classList.toggle('hidden', !settings.showCaptions);
    closePanel('settingsPanel');
    toast('Saqlandi', 'ok');
    if (!session) setStatus((settings.apiKey || settings.claudeKey || settings.accountToken) ? 'Boshlash uchun tugmani bosing.' : 'API kalit kiritilmagan.');
  });
  $('#sTestKey').addEventListener('click', async () => {
    const key = $('#sApiKey').value.trim();
    const st = $('#sKeyStatus');
    if (!key) { st.textContent = 'Kalit bo‘sh'; st.className = 'help err'; return; }
    st.textContent = 'Tekshirilmoqda…'; st.className = 'help';
    const r = await api.gemini.testKey(key);
    showKeyStatus(st, r);
    updateEngineOptions();
  });
  // The key's verdict, with the billing page one click away when that is the problem.
  function showKeyStatus(st, r) {
    st.textContent = '';
    st.className = 'help ' + (r.ok ? 'ok' : 'err');
    if (r.ok) { st.textContent = `Ishlayapti (${r.count} ta model)`; return; }
    st.appendChild(document.createTextNode(r.error || 'Xato'));
    if (/kredit|hisob|billing|402/i.test(r.error || '')) {
      st.appendChild(document.createTextNode(' — '));
      const a = document.createElement('a'); a.href = '#'; a.textContent = 'hisobni ochish';
      a.addEventListener('click', (e) => { e.preventDefault(); api.app.openExternal('https://ai.studio/projects'); });
      st.appendChild(a);
    }
  }
  $('#sListModels').addEventListener('click', async () => {
    const out = $('#sModelsOut');
    const typed = $('#sApiKey').value.trim();
    if (typed && typed !== settings.apiKey) { settings = await api.settings.set({ apiKey: typed }); }
    out.textContent = 'Yuklanmoqda…';
    const r = await api.gemini.listModels();
    if (!r.ok) { out.textContent = 'Xato: ' + r.error; return; }
    const live = r.models.filter(m => m.methods.includes('bidiGenerateContent')).map(m => m.name);
    const gen = r.models.filter(m => m.methods.includes('generateContent') && /flash/i.test(m.name) && !/tts|image|live|audio/i.test(m.name)).map(m => m.name);
    out.textContent = `LIVE:\n${live.join('\n') || '—'}\n\nMATN:\n${gen.join('\n') || '—'}`;
    // Topilgan haqiqiy modellarni tanlov ro‘yxatlariga ham qo‘shamiz (auto birinchi bo‘lib qoladi).
    const lite = r.models.filter(m => m.methods.includes('generateContent') && /flash-lite|lite/i.test(m.name) && !/tts|image|audio/i.test(m.name)).map(m => m.name);
    const inject = (el, kind, extra) => {
      if (!el) return;
      const cur = el.value;
      const merged = [...new Set([...extra, ...GEMINI_MODELS[kind]])];
      GEMINI_MODELS[kind] = merged;
      fillModelSelect(el, kind, cur);
    };
    inject($('#sTextModel'), 'text', gen);
    inject($('#sLiteModel'), 'lite', lite.length ? lite : gen);
    inject($('#sLiveModel'), 'live', live);
    showAutoModels();
  });
  function bestEngine() {
    const gem = !!$('#sApiKey').value.trim();
    const cla = !!$('#sClaudeKey').value.trim();
    if ((cla || acct.loggedIn) && (gem || acct.loggedIn)) return 'claude-voice';
    if (cla) return 'claude-text';
    return 'live';
  }
  // Only the modes the keys on screen can actually run; never park him on one that cannot.
  function updateEngineOptions() {
    const gem = !!$('#sApiKey').value.trim();
    const cla = !!$('#sClaudeKey').value.trim();
    const acc = !!acct.loggedIn;           // akkaunt: Claude va quloq server orqali, Live — yo‘q
    document.querySelectorAll('#sEngine option').forEach(o => {
      const needGem = o.hasAttribute('data-gemini'), needCla = o.hasAttribute('data-claude');
      const ok = (!needGem || gem || (acc && !o.hasAttribute('data-livekey'))) && (!needCla || cla || acc);
      o.disabled = !ok; o.hidden = !ok;
    });
    const cur = document.querySelector(`#sEngine option[value="${$('#sEngine').value}"]`);
    if (!cur || cur.disabled) $('#sEngine').value = bestEngine();
    $('#liveVoiceRow').classList.toggle('hidden', $('#sEngine').value !== 'live');
  }
  $('#sClaudeKey').addEventListener('input', updateEngineOptions);
  $('#sApiKey').addEventListener('input', updateEngineOptions);
  $('#sEngine').addEventListener('change', updateEngineOptions);
  $('#sTestClaude').addEventListener('click', async () => {
    const key = $('#sClaudeKey').value.trim();
    const st = $('#sClaudeStatus');
    if (!key) { st.textContent = 'Kalit bo‘sh'; st.className = 'help err'; return; }
    st.textContent = 'Tekshirilmoqda…'; st.className = 'help';
    const r = await api.claude.testKey(key, $('#sClaudeModel').value);
    if (r.ok) { st.textContent = `Ishlayapti (${r.model})`; st.className = 'help ok'; }
    else { st.textContent = 'Xato: ' + r.error; st.className = 'help err'; }
    updateEngineOptions();
  });
  $('#linkClaude').addEventListener('click', (e) => { e.preventDefault(); api.app.openExternal('https://platform.claude.com/settings/keys'); });
  $('#linkAiStudio').addEventListener('click', (e) => { e.preventDefault(); api.app.openExternal('https://aistudio.google.com/apikey'); });

  // macOS voices, read from the actual machine
  let macVoiceCache = null;
  async function fillMacVoices(st) {
    if (!macVoiceCache) {
      try {
        const r = api.tts.macVoices ? await api.tts.macVoices() : { ok: false };
        macVoiceCache = (r && r.ok ? r.voices : []) || [];
      } catch (_) { macVoiceCache = []; }
    }
    const tr = macVoiceCache.filter(v => v.lang.startsWith('tr'));
    const en = macVoiceCache.filter(v => v.lang.startsWith('en'));
    const label = (v) => `${v.name} (${v.lang})`;
    const uzList = (tr.length ? tr : macVoiceCache).map(v => [v.name, label(v)]);
    const enList = (en.length ? en : macVoiceCache).map(v => [v.name, label(v)]);
    fillSelect($('#sMacVoiceUz'), [['', 'Avto — eng mos turkcha ovoz']].concat(uzList), st.macVoiceUz || '');
    fillSelect($('#sMacVoiceEn'), [['', 'Avto']].concat(enList), st.macVoiceEn || '');
  }
  async function showActiveVoice() {
    const el = $('#ttsActive'); if (!el) return;
    let a; try { a = await api.tts.active(); } catch (_) { return; }
    if (!a.turkishInstalled) {
      // Xabar va tugma alohida satrda: tugma matn ichida bo'lsa, satr uning
      // atrofida sinib, o'qib bo'lmaydigan ko'rinishga keladi.
      el.className = 'notice warn';
      el.innerHTML = '';
      const p = document.createElement('p');
      const who = document.createElement('b'); who.textContent = a.macVoice || 'inglizcha ovoz';
      const yelda = document.createElement('b'); yelda.textContent = 'Turkish → Yelda';
      p.append('Bu Mac’da turkcha ovoz yo‘q — o‘zbekcha matnni ', who, ' o‘qiyapti. ',
               'Tabiiy o‘zbekcha talaffuz uchun ', yelda, ' ovozini yuklang.');
      const b = document.createElement('button');
      b.className = 'small'; b.type = 'button'; b.textContent = 'Ovoz yuklab olish';
      b.addEventListener('click', () => api.tts.openVoiceSettings());
      el.append(p, b);
    } else {
      el.className = 'help';
      el.textContent = `Mac ovozi: ${a.macVoice} (${a.macLang})`;
    }
    // 1.25.0: klonlangan ovoz holati — ishlayaptimi yoki nega yo'q.
    if (a.hasEleven) {
      const line = document.createElement('div');
      line.className = 'help';
      line.textContent = a.elevenWhy
        ? `Mening ovozim (${a.elevenVoice || 'klon'}) — hozir ishlamadi: ${elevenWhyText(a.elevenWhy)}`
        : `Mening ovozim: ${a.elevenVoice || 'klon'} (ElevenLabs)`;
      el.after(line);
    }
  }

  // ===== 1.25.0 — ElevenLabs klonlangan ovoz =====
  let elevenCache = [];
  function elevenWhyText(why) {
    return ({
      quota: 'oylik limit tugadi', bad_key: 'kalit qabul qilinmadi',
      no_voice: 'ovoz topilmadi', network: 'internet/ulanish',
      not_audio: 'ovoz emas, boshqa javob keldi', too_long: 'matn juda uzun',
    })[why] || why;
  }
  function elevenNameOf(id) {
    const v = elevenCache.find(x => x.id === id);
    return v ? v.name : ($('#sElevenVoice').selectedOptions[0] || {}).textContent || '';
  }
  function elevenFill(id, name) {
    const sel = $('#sElevenVoice'); if (!sel) return;
    const list = elevenCache.length
      ? elevenCache.map(v => [v.id, v.name + (v.cloned ? ' — klon' : '')])
      : (id ? [[id, name || id]] : [['', 'Kalitni kiritib “Ovozlarni olish” ni bos']]);
    fillSelect(sel, list, id || (list[0] && list[0][0]) || '');
  }
  async function elevenLoadVoices() {
    const info = $('#elevenInfo');
    info.textContent = 'Ovozlar olinyapti…';
    await saveSettings();                    // kalit avval diskka yozilsin
    const r = await api.tts.elevenVoices();
    if (!r.ok) { info.textContent = 'Olinmadi: ' + (r.note || r.why); elevenCache = []; return; }
    elevenCache = r.voices;
    const cur = $('#sElevenVoice').value;
    const pick = r.voices.find(v => v.id === cur) || r.voices.find(v => v.cloned) || r.voices[0];
    elevenFill(pick ? pick.id : '', pick ? pick.name : '');
    info.textContent = `${r.total} ovoz, shundan ${r.cloned} ta klonlangan.`;
    await saveSettings();
  }
  $('#elevenLoad').addEventListener('click', elevenLoadVoices);
  $('#elevenTest').addEventListener('click', async () => {
    const info = $('#elevenInfo');
    info.textContent = 'Sinalyapti…';
    await saveSettings();
    const r = await api.tts.elevenTest();
    if (!r.ok) { info.textContent = 'Ishlamadi (' + (r.step || '') + '): ' + (r.note || r.why); return; }
    info.textContent = r.note;
    if (r.voices) { elevenCache = r.voices; elevenFill(r.voiceId, elevenNameOf(r.voiceId)); }
    const p = await api.tts.preview('', 'uz', 'eleven').catch(() => null);
    if (p && p.ok && p.mp3Base64) { player.ensure(); player.stop(); await player.playMp3(bufferFromB64(p.mp3Base64)); }
  });
  $('#elevenQuota').addEventListener('click', async () => {
    const info = $('#elevenInfo');
    info.textContent = 'Limit o‘qilyapti…';
    const r = await api.tts.elevenQuota();
    info.textContent = r.ok
      ? r.note + (r.nearly_out ? ' — TUGAYAPTI.' : '')
      : 'O‘qilmadi: ' + (r.note || r.why);
  });
  async function previewMac(lang) {
    const voice = lang === 'en' ? $('#sMacVoiceEn').value : $('#sMacVoiceUz').value;
    const r = await api.tts.preview(voice, lang, 'mac');
    if (!r.ok) { toast('Xato: ' + r.error, 'err'); return; }
    player.ensure(); player.stop();
    await player.playMp3(bufferFromB64(r.wavBase64 || r.mp3Base64));
  }
  $('#pvMacUz').addEventListener('click', () => previewMac('uz'));
  $('#pvMacEn').addEventListener('click', () => previewMac('en'));
  $('#pvCheck').addEventListener('click', async () => {
    const out = $('#ttsDiag');
    out.textContent = 'Ovoz serverlari tekshirilmoqda…';
    const r = await api.tts.diagnose();
    if (!r.ok) { out.textContent = 'Xato: ' + r.error; return; }
    out.innerHTML = r.rows.map(x => x.ok
      ? `<i class="m-ok">OK</i> ${x.endpoint} — ${x.ms} ms`
      : `<i class="m-no">XATO</i> ${x.endpoint} — ${x.error}`).join('<br>')
      + (r.rows.some(x => x.ok) ? '' : '<br><b>Hech biri ishlamadi</b> — Mac ovozi ishlatiladi.');
  });
  $('#sOpenData').addEventListener('click', () => api.app.openUserData());
  $('#sOpenLog').addEventListener('click', () => api.log.open());
  $('#sTestNotif').addEventListener('click', () => { api.app.testNotification(); toast('Bildirishnoma yuborildi'); });

  async function previewEdge(voice, lang, btn) {
    btn.disabled = true; const old = btn.textContent; btn.textContent = '…';
    try {
      const r = await api.tts.preview(voice, lang);
      if (!r.ok) { toast('Ovoz xatosi: ' + r.error, 'err'); return; }
      player.stop();
      if (r.pcmBase64) player.playPCM16(bufferFromB64(r.pcmBase64), r.sampleRate || 24000);
      else await player.playMp3(bufferFromB64(r.mp3Base64 || r.wavBase64));
    } finally { btn.disabled = false; btn.textContent = old; }
  }
  $('#pvUz').addEventListener('click', (e) => previewEdge($('#sEdgeUz').value, 'uz', e.currentTarget));
  $('#pvEn').addEventListener('click', (e) => previewEdge($('#sEdgeEn').value, 'en', e.currentTarget));
  $('#pvLive').addEventListener('click', async (e) => {
    const btn = e.currentTarget; btn.disabled = true; const old = btn.textContent; btn.textContent = '…';
    try {
      const typed = $('#sApiKey').value.trim();
      if (typed && typed !== settings.apiKey) settings = await api.settings.set({ apiKey: typed });
      const r = await api.gemini.ttsPreview($('#sLiveVoice').value);
      if (!r.ok) { toast('Ovoz namunasi olinmadi: ' + r.error, 'err'); return; }
      player.stop(); player.playPCM16(bufferFromB64(r.pcmBase64), r.sampleRate || 24000);
    } finally { btn.disabled = false; btn.textContent = old; }
  });

  // mic test: level metering plus the gate's verdict, so he can see what counts as his voice
  let micTest = null;
  // 1.16.2 — sinovdan keyin HUKM: ovoz balandligi yetarlimi, yetmasa nima qilish kerak.
  // Egasi "baqirishga to'g'ri kelyapti" dedi — sabab ko'pincha mikrofon uzoq yoki macOS
  // kirish darajasi past; buni o'lchab aytish kerak, taxmin qilmaslik.
  // 1.16.7 — `peak` endi MIKROFONNING XOM darajasi (`rawRms`), `gain` esa kirish
  // darajasini tenglashtirgan koeffitsiyent. Ilgari hukm tenglashtirilgan ovozni
  // o'lchardi va "balandlik yaxshi" deb aytardi — egasi esa baribir baqirardi.
  function micVerdict(peak, voiced, label, gain) {
    const note = $('#devNote');
    if (!note) return;
    const pct = Math.round(peak * 100);
    const dev = label || 'mikrofon';
    if (peak < 0.005) {
      note.textContent = `“${dev}” dan ovoz deyarli kelmadi (${pct}%). macOS → Sozlamalar → Ovoz → Kirish bo‘limida kirish darajasini ko‘taring yoki boshqa mikrofon tanlang.`;
      return;
    }
    const k = gain > 1.02 ? gain : 1;
    const even = peak * k;
    let t = `Eng baland ovozingiz: ${pct}%`;
    if (k > 1.02) t += ` — kirish darajasi ${k.toFixed(1)}× ga tenglashtirildi (${Math.round(even * 100)}%)`;
    t += '. ';
    if (even >= 0.06) t += 'Balandlik yetarli — baqirish shart emas.';
    else t += 'Ovoz juda past — mikrofon uzoqda yoki macOS kirish darajasi past; mikrofonni yaqinlashtiring yoki macOS → Ovoz → Kirish da darajani ko‘taring.';
    if (voiced === 0) t += ' Diqqat: ovozingiz “gap” deb tanilmadi.';
    // O'RGANILGAN CHEGARA (1.20.0): egasining ovozi o'lchandi — endi taxmin shart emas.
    // Gate chegarasi cho'qqining ~25 % i (undoshlar va gap oxiri cho'qqidan ancha past
    // keladi, shuning uchun cho'qqining o'zi chegara bo'lsa gap o'rtasida yopiladi).
    const learned = Math.max(0.0015, Math.min(0.02, peak * 0.25));
    api.settings.set({ micFloor: learned }).then(() => { if (settings) settings.micFloor = learned; }).catch(() => {});
    t += ` Eshitish chegarasi ovozingizga moslandi (${(learned * 100).toFixed(1)}%).`;
    // Xom daraja juda past bo'lsa sezgirlikni o'zi eng sezgir holatga qo'yadi va saqlaydi.
    const sel = $('#sMicSens');
    if (peak < 0.02 && sel && sel.value !== 'sensitive') {
      sel.value = 'sensitive';
      try { $('#sSave').click(); t += ' Sezgirlikni “sezgir” ga o‘tkazdim va saqladim.'; } catch (_) {}
    }
    note.textContent = t;
  }
  $('#micTest').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    if (micTest) { micTest.stop(); micTest = null; btn.textContent = 'Mikrofonni sinash'; $('#micLevel').style.width = '0'; $('#micLevel').classList.remove('voice'); return; }
    if (session) { toast('Avval suhbatni yakunlang'); return; }
    const m = new Mic();
    let peakRms = 0, voicedFrames = 0, lastGain = 1;
    try {
      await m.start(({ rms, rawRms, speaking, gain }) => {
        // Hukm XOM darajani o'lchaydi (tenglashtirilgani har doim nishonga chiqadi),
        // ko'rsatkich chizig'i esa tenglashtirilganini ko'rsatadi — egasi gate nimani
        // ko'rayotganini ko'radi (1.16.7).
        const raw = typeof rawRms === 'number' ? rawRms : rms;
        if (raw > peakRms) peakRms = raw;
        if (typeof gain === 'number' && gain > 0) lastGain = gain;
        if (speaking) voicedFrames++;
        $('#micLevel').style.width = `${Math.min(100, rms * 400)}%`;
        $('#micLevel').classList.toggle('voice', !!speaking);
      }, $('#sMic').value || '');
      micTest = m; btn.textContent = 'To‘xtatish';
      const want = $('#sMic').value || '';
      const got = m.actual || {};
      $('#devNote').textContent = (want && got.id && got.id !== want)
        ? `Diqqat: tanlangan mikrofon ochilmadi, “${got.label || 'standart'}” ishlatilyapti.`
        : `“${got.label || 'standart mikrofon'}” ochildi — gapiring. Chiziq yashil bo‘lsa, ovozingizni tanidi; shovqinda kulrang qoladi.`;
      setTimeout(() => {
        if (micTest !== m) return;
        if (!m.heard()) $('#devNote').textContent = `“${got.label || 'mikrofon'}” ochildi, lekin ovoz kelmayapti. Quloqchin simidagi o‘chirish tugmasini va macOS → Ovoz → Kirish bo‘limini tekshiring.`;
      }, 2000);
      setTimeout(() => {
        if (micTest !== m) return;
        m.stop(); micTest = null; btn.textContent = 'Mikrofonni sinash';
        $('#micLevel').style.width = '0'; $('#micLevel').classList.remove('voice');
        micVerdict(peakRms, voicedFrames, got.label, lastGain);
      }, 10000);
    } catch (err) { toast('Mikrofon ochilmadi: ' + err.message, 'err'); }
  });
  $('#outTest').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    if (session) { toast('Avval suhbatni yakunlang'); return; }
    const chosen = $('#sOut').value || '';
    const name = $('#sOut').selectedOptions[0] ? $('#sOut').selectedOptions[0].textContent : 'standart';
    const before = settings.outputDeviceId;
    settings.outputDeviceId = chosen;
    btn.disabled = true; btn.textContent = 'Chalinyapti…';
    try {
      const r = await player.testTone();
      $('#devNote').textContent = r.ok ? `“${name}” ga ovoz yuborildi (${r.rate} Hz).` : `Ovoz yuborilmadi: ${r.error}`;
      if (!r.ok) toast(r.error, 'err');
    } catch (err) {
      $('#devNote').textContent = 'Ovoz yuborilmadi: ' + err.message;
      toast('Ovoz yuborilmadi: ' + err.message, 'err');
    } finally {
      settings.outputDeviceId = before;
      player.reset();
      btn.disabled = false; btn.textContent = 'Ovozni sinash';
    }
  });

  // ---------- Bosh ekran: salomlashuv va namuna iboralar ----------
  // Ko'plab tayyor shablon (renderer/templates.js) — har seansda aralashtirib ko'rsatamiz, shunda
  // dastur nimalarga qodirligi ko'rinib turadi. Modul yuklanmasa ham qisqa zaxira ro'yxat ishlaydi.
  const EXAMPLES = (window.HamdardTemplates && window.HamdardTemplates.shuffled())
    || [
      'Premiere’ni och va oxirgi loyihamni topib ber',
      'Desktopdagi fayllarni tartibla',
      'Bugungi uchrashuvlarimni ayt',
      'Ovozni pasaytir',
      'Gmail’da yangi xatlarni o‘qib ber',
      'Ertaga soat 9 ga eslatma qo‘y',
      'Kompyuterim holatini ayt: batareya, xotira, Wi-Fi',
    ];
  function greetWord(h = new Date().getHours()) { return h < 5 ? 'Xayrli tun' : h < 11 ? 'Xayrli tong' : h < 18 ? 'Xayrli kun' : 'Xayrli kech'; }
  function renderGreeting() {
    const name = ((settings && (settings.userName || settings.accountName)) || (acct && acct.name) || '').trim().split(/\s+/)[0];
    $('#greetTitle').textContent = name ? `${greetWord()}, ${name}` : greetWord();
  }
  let egTimer = null, egIdx = 0, egCur = EXAMPLES[0];
  function startExamples() {
    const el = $('#greetEg');
    const show = () => {
      el.classList.remove('in');
      setTimeout(() => {
        egCur = EXAMPLES[egIdx % EXAMPLES.length];
        const tx = el.querySelector('.eg-text');
        if (tx) tx.textContent = egCur; else el.textContent = egCur;
        el.classList.add('in'); egIdx++;
      }, 350);
    };
    show();
    clearInterval(egTimer);
    egTimer = setInterval(() => { if (!document.hidden && !session) show(); }, 4600);
    fillEgChips();
  }

  // Tayyor buyruqlar. Bir xil kulrang pilyulyalar o‘rniga — turkumi bo‘yicha ikonkali
  // plitka: odam bir qarashda buyruq NIMA haqida ekanini ko‘radi (xabar? ekran? fayl?).
  // Ikonkalar chizilgan (emoji emas): o‘lcham va rang bizda, har Mac’da bir xil.
  const CMD_ICON = {
    xabar:   '<svg viewBox="0 0 16 16"><path d="M2 4.5h12v8H5.5L2 15z"/></svg>',
    dastur:  '<svg viewBox="0 0 16 16"><path d="M2 3.5h12v9H2zM2 6.2h12"/></svg>',
    ekran:   '<svg viewBox="0 0 16 16"><path d="M2 3.5h12v7.5H2zM6 14h4"/></svg>',
    fayl:    '<svg viewBox="0 0 16 16"><path d="M2 4.5h4.4l1.3 1.6H14v7H2z"/></svg>',
    ovoz:    '<svg viewBox="0 0 16 16"><path d="M3 6.5v3M6 4v8M9 5.5v5M12.5 7v2"/></svg>',
    vaqt:    '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.6"/><path d="M8 4.8V8l2.2 1.4"/></svg>',
    tizim:   '<svg viewBox="0 0 16 16"><path d="M4.5 4.5h7v7h-7zM6.6 2v2.5M9.4 2v2.5M6.6 11.5V14M9.4 11.5V14M2 6.6h2.5M2 9.4h2.5M11.5 6.6H14M11.5 9.4H14"/></svg>',
    matn:    '<svg viewBox="0 0 16 16"><path d="M3.5 2.5h9v11h-9zM5.8 5.5h4.4M5.8 8h4.4M5.8 10.5h2.6"/></svg>',
    veb:     '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.8"/><path d="M2.3 8h11.4M8 2.2c3 3.2 3 8.4 0 11.6-3-3.2-3-8.4 0-11.6"/></svg>',
  };
  // Buyruq matnidan turkum. Tartib muhim: yuqoridagi qoida g'olib chiqadi, shuning
  // uchun aniqroq ishoralar oldinda turadi (masalan "YouTube'da ... qidir" — veb,
  // garchi ichida "montaj" bo'lsa ham).
  const CMD_RE = [
    [/yoz|xabar|telegram|whatsapp|vatsap|gmail|xat\b|pochta|jo['‘’]nat|yubor|javob\s+(yoz|ber)|qo['‘’]ng['‘’]iroq|raqam/i, 'xabar'],
    [/ekran|skrinshot|surat|rasm|yorqinlik/i,                                             'ekran'],
    [/eslatma|reja|kalendar|uchrashuv|taqvim|soat\s*\d|erta(ga)?\b|bugun(gi)?\b|kunlik/i, 'vaqt'],
    [/batareya|xotira|wi-?fi|quvvat|disk|protsessor|tizim\s+holat|kompyuterim\s+holat/i,  'tizim'],
    [/youtube|yutub|sayt|brauzer|google|internet|ob-?havo|kurs|narx|yangilik|qidir(ib)?\s+(top|ber)?/i, 'veb'],
    [/montaj|premiere|after\s*effects|timeline|video|klip|kadr|kesib|kes\b|musiqa|ovoz|karnay|balandlat|pasaytir/i, 'ovoz'],
    [/fayl|papka|hujjat|tartibla|saqla|nusxa|zip|arxiv|yuklanmalar|downloads|o['‘’]chir(ib)?\s+tashla/i, 'fayl'],
    [/tarjima|matn|so['‘’]z|yozuvni|hujjat\s+yoz|xulosa|qisqartir/i,                       'matn'],
  ];
  function cmdKind(t) {
    for (const [re, k] of CMD_RE) if (re.test(t)) return k;
    return 'dastur';
  }

  function fillEgChips() {
    const box = $('#egChips'); if (!box) return;
    const pool = (window.HamdardTemplates && window.HamdardTemplates.shuffled()) || EXAMPLES;
    box.textContent = '';
    for (const text of pool.slice(0, 6)) {
      const kind = cmdKind(text);
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'eg-chip'; b.dataset.kind = kind; b.title = text;
      const ic = document.createElement('span');
      ic.className = 'eg-ic'; ic.innerHTML = CMD_ICON[kind] || CMD_ICON.dastur;
      const tx = document.createElement('span');
      tx.className = 'eg-tx'; tx.textContent = text;
      b.append(ic, tx);
      b.addEventListener('click', () => runCommand(text));
      box.appendChild(b);
    }
  }

  // Buyruqni ishga tushir: suhbat ochiq bo‘lsa yuboradi, bo‘lmasa avval boshlaydi.
  // sendTypedText — async va seans tayyor bo‘lmasa `false` qaytaradi (ulanyapti/band), shuning uchun
  // natijani KUTIB tekshiramiz va bir necha marta qayta urinamiz; umuman boshlanmasa — sabab aytiladi.
  async function runCommand(text) {
    const t = String(text || '').trim(); if (!t) return;
    if (!session) {
      try { await startSession(); } catch (_) {}
      // startSession kirish/kalit bo‘lmasa welcome ko‘rsatib qaytadi — seans ochilmaydi.
      if (!session) { toast('Buyruqni bajarish uchun avval kiring yoki o‘z kalitingizni kiriting', 'err'); return; }
    }
    const trySend = async () => {
      if (session && typeof session.sendTypedText === 'function') { try { return await session.sendTypedText(t); } catch (_) { return false; } }
      return false;
    };
    // 1.16.8 — kutish oynasi 2.4 s edi: Live ulanishi (1–3 s) yoki uzun ish shu oynaga
    // sig'masdi va egasi "band, qayta bosing" degan ko'r javob olardi. Endi ~6 s, va
    // seansning o'zi o'lgan bo'lsa — aybdor qilmasdan QAYTA boshlab yuboramiz.
    let revived = false;
    for (let i = 0; i < 12; i++) {              // ~12×0.5s
      if (await trySend()) return;
      if (!session) { toast('Suhbat yopildi — buyruq yuborilmadi', 'err'); return; }
      if (session.active === false && !revived) {
        revived = true;
        try { await endSession({ silent: true }); } catch (_) {}
        try { await startSession(); } catch (_) {}
        if (!session) { toast('Suhbat yopildi — buyruq yuborilmadi', 'err'); return; }
        continue;
      }
      await new Promise(r => setTimeout(r, 500));
    }
    toast('Buyruqni hozir yuborib bo‘lmadi — suhbat band. Biroz kutib qayta bosing.', 'err');
  }
  (function wireExamples() {
    const eg = $('#greetEg');
    if (eg) {
      eg.addEventListener('click', () => runCommand(egCur));
      eg.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); runCommand(egCur); } });
    }
    const more = $('#egMore');
    if (more) more.addEventListener('click', fillEgChips);
  })();

  // ---------- Memory panel ----------
  function matches(q, ...fields) { if (!q) return true; const n = q.toLowerCase(); return fields.some(f => String(f || '').toLowerCase().includes(n)); }
  async function renderMemory() {
    // Xotira obyekti eski yoki chala kelsa ham panel ishlashi SHART: bitta yo'q maydon
    // ilgari butun panelni jim o'ldirardi (kartalar sarlavhadan boshqa hech narsasiz qolardi).
    const raw = (await api.memory.get()) || {};
    const arr = (v) => (Array.isArray(v) ? v : []);
    const m = {
      facts: arr(raw.facts), people: arr(raw.people), followUps: arr(raw.followUps),
      journal: arr(raw.journal), moods: arr(raw.moods), lexicon: arr(raw.lexicon),
      commands: arr(raw.commands), stats: raw.stats || {},
    };
    const q = ($('#mSearch').value || '').trim();
    $('#mStats').innerHTML = [[m.facts.length, 'fakt'], [m.people.length, 'odam'], [m.followUps.length, 'ochiq masala'], [m.stats.sessions || 0, 'suhbat']]
      .map(([n, l]) => `<div class="stat-tile"><b>${n}</b><span>${l}</span></div>`).join('');
    api.sessions.list().then(r => {
      if (!r.ok) return;
      const st = r.stats || {};
      const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
      $('#mStreak').innerHTML = '';
      if (!n(st.days) && !n(st.totalMinutes)) return;
      const chips = [[`${n(st.streak)}`, ' kun ketma-ket'], [`${n(st.days)}`, ' kun gaplashgan'], [`${n(st.totalMinutes)}`, ' daqiqa jami']];
      for (const [b, t] of chips) { const sp = document.createElement('span'); const bb = document.createElement('b'); bb.textContent = b; sp.appendChild(bb); sp.appendChild(document.createTextNode(t)); $('#mStreak').appendChild(sp); }
    }).catch(() => {});
    m.followUps = m.followUps.filter(u => matches(q, u.text));
    m.facts = m.facts.filter(f => matches(q, f.text));
    m.people = m.people.filter(p => matches(q, p.name, p.relation, p.notes));
    m.journal = m.journal.filter(j => matches(q, j.summary, j.date));

    const follow = $('#mFollow');
    if (!m.followUps.length) { follow.innerHTML = '<li class="empty">Hozircha yo‘q</li>'; }
    else fillList(follow, [...m.followUps].reverse(), u => { const d = document.createElement('div'); d.textContent = u.text; const s = document.createElement('div'); s.className = 'meta'; s.textContent = u.date; return [d, s]; }, async u => { await api.memory.doneFollowUp(u.id); renderMemory(); }, 'done');

    const facts = $('#mFacts');
    if (!m.facts.length) { facts.innerHTML = '<li class="empty">Hozircha bo‘sh — birinchi suhbatdan keyin to‘ladi</li>'; }
    else fillList(facts, [...m.facts].reverse(), f => [document.createTextNode(f.text)], async f => { await api.memory.deleteFact(f.id); renderMemory(); });

    const people = $('#mPeople');
    if (!m.people.length) { people.innerHTML = '<li class="empty">Hozircha yo‘q</li>'; }
    else fillList(people, [...m.people].reverse(), p => { const d = document.createElement('div'); d.textContent = `${p.name}${p.relation ? ' — ' + p.relation : ''}`; const s = document.createElement('div'); s.className = 'meta'; s.textContent = p.notes || ''; return [d, s]; }, async p => { await api.memory.deletePerson(p.id); renderMemory(); });

    const j = $('#mJournal'); j.innerHTML = '';
    if (!m.journal.length) { j.innerHTML = '<li class="empty">Hozircha bo‘sh</li>'; }
    for (const e of [...m.journal].reverse()) {
      const li = document.createElement('li');
      const d = document.createElement('div'); d.className = 'date'; d.textContent = e.date;
      const s = document.createElement('div'); s.textContent = e.summary;
      li.appendChild(d); li.appendChild(s); j.appendChild(li);
    }
  }
  $('#mSearch').addEventListener('input', () => renderMemory());
  $('#mHistory').addEventListener('click', () => openPanel('historyPanel'));

  // ---------- Conversation history panel ----------
  let hCurrent = null;
  async function renderHistory() {
    $('#hView').classList.add('hidden'); $('#hList').classList.remove('hidden'); hCurrent = null;
    const r = await api.sessions.list();
    const ul = $('#hList'); ul.innerHTML = '';
    if (!r.ok) { $('#hStats').textContent = r.error; return; }
    const hs = r.stats || {};
    const hn = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    $('#hStats').textContent = hn(hs.count) ? `${hn(hs.count)} ta suhbat · ${hn(hs.days)} kun · ${hn(hs.totalMinutes)} daqiqa · ${hn(hs.streak)} kun ketma-ket` : '';
    if (!r.items.length) { ul.innerHTML = '<li class="empty">Hozircha saqlangan suhbat yo‘q</li>'; return; }
    for (const it of r.items) {
      const li = document.createElement('li'); li.className = 'clickable';
      const d = document.createElement('div'); d.className = 'date';
      d.textContent = `${it.id.slice(0, 10)} ${it.id.slice(11, 13)}:${it.id.slice(13, 15)} · ${Math.max(1, Math.round((it.durationSec || 0) / 60))} daq · ${it.engine}${it.learned === false ? ' · xotiraga tushmagan' : ''}`;
      const t = document.createElement('div'); t.textContent = it.summary || it.preview || '(bo‘sh)';
      li.appendChild(d); li.appendChild(t);
      li.addEventListener('click', () => openHistoryItem(it.id));
      ul.appendChild(li);
    }
  }
  async function openHistoryItem(id) {
    const r = await api.sessions.get(id);
    if (!r.ok) { toast(r.error, 'err'); return; }
    hCurrent = r.session;
    $('#hList').classList.add('hidden'); $('#hView').classList.remove('hidden');
    const sdt = new Date(hCurrent.startedAt);
    $('#hMeta').textContent = `${sdt.toLocaleString('uz-UZ')} · ${hCurrent.engine} · ${Math.round(hCurrent.durationSec / 60)} daqiqa${hCurrent.summary ? '\n' + hCurrent.summary : ''}`;
    const box = $('#hTranscript'); box.innerHTML = '';
    for (const t of hCurrent.transcript) { const d = document.createElement('div'); d.className = 'line ' + t.role; d.textContent = t.text; box.appendChild(d); }
  }
  $('#hBack').addEventListener('click', () => renderHistory());
  $('#hExport').addEventListener('click', async () => { if (!hCurrent) return; const r = await api.sessions.exportTxt(hCurrent.id); if (r.ok) toast('Saqlandi: ' + r.filePath, 'ok'); else if (r.error) toast(r.error, 'err'); });
  $('#hDelete').addEventListener('click', async () => { if (!hCurrent) return; if (!confirm('Bu suhbat yozuvi o‘chirilsinmi?')) return; await api.sessions.remove(hCurrent.id); renderHistory(); });
  $('#hRelearn').addEventListener('click', async (e) => {
    if (!hCurrent) return; const btn = e.currentTarget; btn.disabled = true;
    try { const r = await api.sessions.relearn(hCurrent.id); if (r.ok) { toast(`Xotira yangilandi: +${r.added.facts.length} fakt`, 'ok'); showSummary(r); } else toast(r.error || 'Xato', 'err'); }
    finally { btn.disabled = false; }
  });

  $('#mAddFact').addEventListener('click', async () => {
    const t = $('#mNewFact').value.trim(); if (!t) return;
    await api.memory.addFact(t); $('#mNewFact').value = ''; renderMemory();
  });
  $('#mNewFact').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#mAddFact').click(); });
  $('#mAddFollow').addEventListener('click', async () => {
    const t = $('#mNewFollow').value.trim(); if (!t) return;
    await api.memory.addFollowUp(t); $('#mNewFollow').value = ''; renderMemory();
  });
  $('#mNewFollow').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#mAddFollow').click(); });
  $('#mExport').addEventListener('click', async () => { const r = await api.memory.exportFile(); if (r.ok) toast('Saqlandi: ' + r.filePath, 'ok'); else if (r.error) toast(r.error, 'err'); });
  $('#mImport').addEventListener('click', async () => { const r = await api.memory.importFile(); if (r.ok) { toast('Xotira yuklandi', 'ok'); renderMemory(); } else if (r.error) toast(r.error, 'err'); });
  $('#mClear').addEventListener('click', async () => {
    if (!confirm('Butun xotira o‘chirilsinmi? Bu qaytarilmaydi.')) return;
    await api.memory.clear(); renderMemory(); toast('Xotira tozalandi');
  });

  // ---------- Events from the menu bar / hotkey / reminder ----------
  const closeAllPanels = () => ['settingsPanel', 'memoryPanel', 'historyPanel', 'jarvisPanel'].forEach(closePanel);
  api.on('hamdard:start', () => { closeAllPanels(); if (!session) startSession(); });
  api.on('hamdard:toggle', () => { closeAllPanels(); session ? endSession() : startSession(); });
  api.on('hamdard:openSettings', () => openPanel('settingsPanel'));
  api.on('hamdard:reminder', () => { closeAllPanels(); if (!session) setStatus('Bugun qalaysiz? Boshlash uchun tugmani bosing.'); });

  // Plug a headset in (or pull it out) while Settings is open and the list refreshes itself,
  // so the new device is there to pick without reopening the panel.
  try {
    navigator.mediaDevices.addEventListener('devicechange', () => {
      if (!$('#settingsPanel').classList.contains('hidden')) fillDevices();
    });
  } catch (_) {}

  // ---------- Jarvis: knowing this Mac and acting on it ----------
  // Holat belgisi emoji emas, chizilgan: har Mac'da bir xil ko'rinadi, HUD tiliga mos
  // va o'lchami/rangi bizda. Emoji bu yerda "o'yinchoq" taassurot qoldirardi.
  const PERM_ICON = {
    ok:  '<svg viewBox="0 0 16 16"><path d="M3.5 8.4l3 3 6-6.2"/></svg>',
    no:  '<svg viewBox="0 0 16 16"><path d="M4.6 4.6l6.8 6.8M11.4 4.6l-6.8 6.8"/></svg>',
    unk: '<svg viewBox="0 0 16 16"><path d="M4.2 8h7.6"/></svg>',
  };

  async function renderJarvis() {
    const st = await api.jarvis.status();
    $('#jEnabled').checked = !!st.enabled;
    $('#jAutonomy').value = st.autonomy || 'full';
    if ($('#jQuiet')) $('#jQuiet').value = (settings && settings.quietMode) || 'auto';
    if ($('#jCarMode')) $('#jCarMode').checked = !!(settings && settings.carMode);
    const banner = $('#jBanner');
    if (banner) {
      banner.className = 'jarvis-banner ' + (st.enabled ? 'on' : 'off');
      banner.textContent = st.enabled ? 'Jarvis yoqilgan — kompyuteringizda ish bajara oladi.' : 'Jarvis o‘chiq — hozir faqat suhbatlashadi.';
    }
    if (st.platform !== 'darwin') {
      $('#jIndexStatus').textContent = 'Bu imkoniyat faqat macOS’da ishlaydi.';
    } else if (st.builtAt) {
      const s = st.stats || {};
      $('#jIndexStatus').innerHTML = `Oxirgi o‘rganish: <b>${st.builtAt.slice(0, 16).replace('T', ' ')}</b> — `
        + `${(s.files || 0).toLocaleString()} fayl, ${(s.folders || 0).toLocaleString()} papka, `
        + `<b>${s.projects || 0}</b> loyiha, ${st.apps} dastur.`;
    } else {
      $('#jIndexStatus').textContent = 'Hali o‘rganilmagan. “O‘rgan” tugmasini bosing — bir necha daqiqa oladi.';
    }
    $('#jProjects').innerHTML = (st.roots || []).map(r => `<div class="mono">· ${r}</div>`).join('');
    $('#jTools').innerHTML = `<b>${Number(st.toolCount) || 0}</b> ta vosita: fayllar, dasturlar, ekran, brauzer va Gmail, Telegram, `
      + `Premiere Pro va After Effects, kalendar, eslatmalar, Notes, kontaktlar, xabarlar, klaviatura.`;
    renderPerms();
    renderAutopilot();
  }

  // ---------- TAYYORLIK: bitta ro'yxatda hamma to'siq (1.16.6) ----------
  // Egasining savoli: "men barcha ruxsatlarni berganman — buni qanday qilaman?". Ruxsatlar
  // rostdan berilgan edi; ishni to'xtatgan narsa QO'LSIZ REJIM sozlamasi edi, lekin buni
  // hech qayerda ko'rsatmasdik. Endi ruxsat ham, sozlama ham bitta joyda va har birini
  // shu yerdan bitta bosishda tuzatsa bo'ladi.
  function readyRows(perms) {
    const rows = [];
    const eng = (settings && settings.engine) || '';
    if (settings && settings.jarvis === false) {
      rows.push({ k: 'no', t: 'Jarvis rejimi o‘chiq',
        d: 'Ilova kompyuterda hech qanday ish bajara olmaydi.', b: 'Yoqish', act: 'jarvis' });
    }
    if (settings && settings.carMode) {
      rows.push({ k: 'no', t: 'Qo‘lsiz (mashina) rejimi yoqiq',
        d: 'Ekran kerak bo‘lgan ish (Telegramda qidirish, yozish, bosish) BAJARILMAYDI — '
           + 'navbatga suriladi.', b: 'O‘chirish', act: 'car' });
    }
    if (settings && settings.jarvisAutonomy === 'suggest') {
      rows.push({ k: 'no', t: 'Mustaqillik: “hech narsa qilmasin”',
        d: 'Faqat aytadi, bajarmaydi.', b: 'Qilsin', act: 'autonomy' });
    }
    if (eng === 'backup' || eng === 'claude-text') {
      rows.push({ k: 'unk', t: 'Zaxira dvigatel',
        d: 'Bu rejimda vositalar (dastur ochish, yozish) ishlamaydi — “Gemini Live” yoki '
           + '“Claude (ovozli)” rejimini tanlang.', b: 'Sozlamalar', act: 'engine' });
    }
    for (const it of (perms && perms.items) || []) {
      if (it.granted === true) continue;
      rows.push({ k: it.granted === false ? 'no' : 'unk',
        t: (it.title || it.id) + (it.granted === false ? ' — berilmagan' : ' — aniqlanmadi'),
        d: it.why || '', b: 'Ochish', act: 'pane:' + it.id });
    }
    return rows;
  }
  function renderReady(perms) {
    const host = $('#jReady'); if (!host) return;
    const rows = readyRows(perms);
    if (!rows.length) {
      host.innerHTML = '<div class="perm-row ok"><span class="perm-mark">' + PERM_ICON.ok
        + '</span><span class="perm-main"><b>Hammasi joyida</b><span class="help">Ruxsatlar berilgan, '
        + 'hech qanday sozlama ishni to‘xtatmayapti.</span></span></div>';
      return;
    }
    host.innerHTML = rows.map((r, i) => `<div class="perm-row ${r.k}">
      <span class="perm-mark">${PERM_ICON[r.k]}</span>
      <span class="perm-main"><b>${r.t}</b><span class="help">${r.d}</span></span>
      <button class="small" data-ready="${i}">${r.b}</button>
    </div>`).join('');
    host.querySelectorAll('[data-ready]').forEach(btn => btn.addEventListener('click', async () => {
      const r = rows[Number(btn.dataset.ready)];
      if (!r) return;
      if (r.act === 'jarvis') { await api.settings.set({ jarvis: true }); settings.jarvis = true; $('#jEnabled').checked = true; }
      else if (r.act === 'car') { await api.qolsiz.set(false); settings = await api.settings.get(); if ($('#jCarMode')) $('#jCarMode').checked = false; }
      else if (r.act === 'autonomy') { await api.settings.set({ jarvisAutonomy: 'full' }); settings.jarvisAutonomy = 'full'; $('#jAutonomy').value = 'full'; }
      else if (r.act === 'engine') { closePanel('jarvisPanel'); openPanel('settingsPanel'); return; }
      else if (r.act.startsWith('pane:')) { api.jarvis.openPane(r.act.slice(5)); return; }
      toast('Tuzatildi', 'ok');
      renderPerms({ force: false });
    }));
  }

  async function renderPerms({ force = false } = {}) {
    const p = await api.jarvis.permissions({ force });
    try { renderReady(p); } catch (e) { logR('warn', 'tayyorlik: ' + e.message); }
    if (p.platform !== 'darwin') { $('#jPerms').innerHTML = `<div class="help">${p.note || ''}</div>`; return; }
    $('#jPerms').innerHTML = (p.items || []).map(it => {
      const k = it.granted === true ? 'ok' : it.granted === false ? 'no' : 'unk';
      const state = k === 'ok' ? 'Berilgan' : k === 'no' ? 'Berilmagan' : 'Aniqlanmadi';
      // Yo'q maydon ekranda "undefined" bo'lib chiqmasin — bor qismlarni ulaymiz.
      const line = [it.why, state + '.', it.detail].filter(Boolean).join(' — ').replace(' — .', '.');
      return `<div class="perm-row ${k}">
        <span class="perm-mark">${PERM_ICON[k]}</span>
        <span class="perm-main"><b>${it.title || it.id || 'Ruxsat'}</b><span class="help">${line}</span></span>
        ${it.id === 'screen' && it.granted !== true ? '<button class="small" data-ask="screen">Ruxsat so‘rash</button>' : ''}
        <button class="small" data-pane="${it.id}">Ochish</button>
      </div>`;
    }).join('');
    $('#jPerms').querySelectorAll('[data-pane]').forEach(b => b.addEventListener('click', () => api.jarvis.openPane(b.dataset.pane)));
    $('#jPerms').querySelectorAll('[data-ask]').forEach(b =>
      b.addEventListener('click', async () => {
        b.disabled = true; b.textContent = 'So‘ralmoqda…';
        const r = await api.jarvis.requestScreen();
        toast(r.note || (r.ok ? 'Berildi' : 'Berilmadi'), r.ok ? 'ok' : '');
        renderPerms({ force: true });
      }));
    const sig = (await api.jarvis.signature()) || {};
    $('#jSignature').textContent = sig.identifier || sig.authority
      ? `Imzo: ${sig.identifier || '—'}${sig.authority ? ` (${sig.authority})` : ''}`
      : '';
  }

  // ---------- Autopilot ----------
  const AP_FIELDS = {
    apEnabled: 'enabled', apMorning: 'morning', apMorningAt: 'morningAt',
    apWatch: 'watch', apEvery: 'watchEveryMin', apFrom: 'watchFrom', apTo: 'watchTo',
    apEvening: 'evening', apEveningAt: 'eveningAt',
  };
  const apTime = (t) => {
    const d = new Date(t), p2 = (n) => String(n).padStart(2, '0');
    const today = new Date().toDateString() === d.toDateString();
    return (today ? 'Bugun' : `${p2(d.getDate())}.${p2(d.getMonth() + 1)}`) + ` ${p2(d.getHours())}:${p2(d.getMinutes())}`;
  };
  async function renderAutopilot() {
    const st = await api.autopilot.status();
    const c = st.cfg || {};
    for (const [id, key] of Object.entries(AP_FIELDS)) {
      const el = $('#' + id); if (!el) continue;
      if (el.type === 'checkbox') el.checked = !!c[key]; else el.value = String(c[key] ?? '');
    }
    $('#apBody').hidden = !c.enabled;
    const apn = $('#apNext');
    apn.className = 'help' + (!c.enabled || st.ready ? '' : ' bad');
    apn.textContent = !c.enabled ? '' : st.ready ? 'Ishlaydi: ' + st.next : (st.why || 'Hozir ishlay olmaydi');
    const box = $('#apReports'); box.innerHTML = '';
    for (const r of (st.reports || [])) {
      const d = document.createElement('div'); d.className = 'ap-report';
      const h = document.createElement('b'); h.textContent = `${r.title || ''} · ${apTime(r.at)}`;
      d.append(h, document.createTextNode(r.text || ''));
      box.appendChild(d);
    }
  }
  async function apSave() {
    const patch = {};
    for (const [id, key] of Object.entries(AP_FIELDS)) {
      const el = $('#' + id); if (!el) continue;
      patch[key] = el.type === 'checkbox' ? el.checked : (id === 'apEvery' ? Number(el.value) : el.value);
    }
    await api.autopilot.set(patch);
    renderAutopilot();
  }
  Object.keys(AP_FIELDS).forEach(id => { const el = $('#' + id); if (el) el.addEventListener('change', apSave); });
  $('#apRun').addEventListener('click', async (e) => {
    const b = e.currentTarget, old = b.textContent;
    b.disabled = true; b.textContent = 'Qaraydi…';
    try {
      const r = await api.autopilot.runNow('watch');
      if (!r.ok) toast(r.error || 'Bo‘lmadi', 'err');
      else if (r.silent) toast('Qaradi — yangilik yo‘q', 'ok');
      renderAutopilot();
    } finally { b.disabled = false; b.textContent = old; }
  });
  api.on('hamdard:autopilot', async ({ text, speak }) => {
    closeAllPanels();
    setStatus(text);
    renderAutopilot();
    if (!speak || !text) return;
    try {
      const lang = window.HamdardEngines.detectLang(text, 'uz');
      const r = await api.tts.speak(text, lang);
      if (r.ok) await player.playMp3(bufferFromB64(r.mp3Base64 || r.wavBase64));
    } catch (_) {}
  });

  $('#btnJarvis').addEventListener('click', () => openPanel('jarvisPanel'));
  $('#jEnabled').addEventListener('change', async () => {
    settings = await api.settings.set({ jarvis: $('#jEnabled').checked });
    toast($('#jEnabled').checked ? 'Jarvis yoqildi' : 'Jarvis o‘chirildi');
    renderJarvis();
  });
  $('#jAutonomy').addEventListener('change', async () => { settings = await api.settings.set({ jarvisAutonomy: $('#jAutonomy').value }); });
  // Qo'lsiz (mashina) rejimi. Mikrofon chegarasi ham o'zgaradi — shuning uchun
  // seans ketayotgan bo'lsa mikrofon yangi sozlama bilan qayta ochiladi.
  if ($('#jCarMode')) $('#jCarMode').addEventListener('change', async () => {
    const on = $('#jCarMode').checked;
    await api.qolsiz.set(on);
    settings = await api.settings.get();
    toast(on ? 'Qo‘lsiz rejim yoqildi — javoblar qisqa va ovozda' : 'Qo‘lsiz rejim o‘chirildi', 'ok');
    if (session && !micMuted) {
      try { mic.stop(); await mic.start(micHandler, settings.micDeviceId, 16000, micSens()); mic.onLost = handleMicLost; mic.onSens = handleMicSens; updateMicInfo(); }
      catch (e) { logR('warn', 'mikrofonni qayta ochib bo‘lmadi: ' + e.message); }
    }
  });
  if ($('#jQuiet')) $('#jQuiet').addEventListener('change', async () => {
    settings = await api.settings.set({ quietMode: $('#jQuiet').value });
    toast($('#jQuiet').value === 'off' ? 'Kerak bo‘lsa dastur oldinga chiqadi' : 'Fon rejimi — ekraningizga tegmayman', 'ok');
  });
  $('#jScan').addEventListener('click', async () => {
    $('#jScan').disabled = true; $('#jCancelScan').classList.remove('hidden');
    $('#jProgress').textContent = 'Skanerlanmoqda…';
    const r = await api.jarvis.scan();
    $('#jScan').disabled = false; $('#jCancelScan').classList.add('hidden');
    $('#jProgress').textContent = '';
    if (!r.ok) { toast(r.error, 'err'); return; }
    toast(r.turnedOn ? `O‘rgandim: ${r.stats.files.toLocaleString()} fayl, ${r.stats.projects} loyiha — Jarvis yoqildi` : `O‘rgandim: ${r.stats.files.toLocaleString()} fayl, ${r.stats.projects} loyiha`);
    renderJarvis();
  });
  $('#jCancelScan').addEventListener('click', () => api.jarvis.cancelScan());
  $('#jAddRoot').addEventListener('click', async () => {
    const r = await api.jarvis.pickFolder();
    if (!r.ok || !r.folders.length) return;
    const cur = (await api.settings.get()).indexRoots || [];
    const next = [...new Set([...cur, ...r.folders])];
    settings = await api.settings.set({ indexRoots: next, writeRoots: next });
    toast(`Qo‘shildi: ${r.folders.length} papka. Endi “O‘rgan”ni bosing.`);
    renderJarvis();
  });
  $('#jSelfTest').addEventListener('click', async () => {
    const out = $('#jTest');
    out.textContent = 'Sinalmoqda…';
    const r = await api.jarvis.selfTest();
    out.innerHTML = r.steps.map(s2 =>
      `<i class="${s2.ok ? 'm-ok' : 'm-no'}">${s2.ok ? 'OK' : 'XATO'}</i> ${s2.name}${s2.detail ? ' — ' + s2.detail : ''}`).join('<br>')
      + (r.ok ? '<br><b>Hammasi joyida.</b>' : '<br><b>XATO belgilangan qadamda muammo bor.</b>');
  });
  $('#jRecheck').addEventListener('click', () => renderPerms({ force: true }));
  // "Hammasini tekshirish" — ruxsatlarni ham, to'sqinlik qilayotgan sozlamalarni ham
  // qaytadan o'qiydi (1.16.6). Sozlama ilova ichidan yoki ovoz bilan o'zgargan bo'lishi
  // mumkin, shuning uchun avval settings yangilanadi.
  if ($('#jReadyCheck')) $('#jReadyCheck').addEventListener('click', async () => {
    const b = $('#jReadyCheck'); b.disabled = true; b.textContent = 'Tekshiryapman…';
    try { settings = await api.settings.get(); await renderPerms({ force: true }); }
    finally { b.disabled = false; b.textContent = 'Hammasini tekshirish'; }
  });
  $('#jRelaunch').addEventListener('click', () => api.jarvis.relaunch());

  // live feedback while the agent works
  api.on('hamdard:scanProgress', (p) => { $('#jProgress').textContent = `${p.scanned.toLocaleString()} fayl… ${p.folder}`; });
  api.on('hamdard:toolStep', (s) => {
    if (s.phase === 'call') setStatus(s.note || 'Bajarilmoqda…', TOOL_LABEL[s.name] || s.name);
    else if (s.phase === 'result' && !s.ok) toast(`${s.name}: ${s.error || 'bajarilmadi'}`, 'err');
  });
  api.on('hamdard:progress', (p) => {
    if (!p || !p.text) return;
    // 1.41.0: "Ekranni bir lahzaga olaman" seanssiz (navbat/avtopilot) ishda ham ko'rinsin.
    if (!session) { setStatus(p.text, 'ishlayapti…'); return; }
    setStatus(p.text, 'ishlayapti…');
    if (p.speak && typeof session.sayProgress === 'function') session.sayProgress(p.text);
  });
  // Eshitilgan gap: tuzatilgan matnni darhol vaqtinchalik (partial) sifatida ko‘rsatamiz. Javob
  // kelganda o‘sha element yakunlanadi — takror bo‘lmaydi (captionLine partial elementni qayta ishlatadi).
  api.on('hamdard:heard', (p) => {
    if (!session || !p || !p.text || !settings.showCaptions) return;
    captionLine('user', p.text, true);
  });

  const TOOL_LABEL = {
  // 1.22.0 — 577 iltimos skaneridan chiqqan yangi vositalar
  printers: 'Printerlarni ko‘rayapman',
  print_file: 'Chop etishga yuborayapman',
  cancel_prints: 'Chop etish navbatini bekor qilayapman',
  bluetooth_devices: 'Bluetooth qurilmalarini ko‘rayapman',
  app_sizes: 'Dasturlar hajmini hisoblayapman',
  app_uninstall: 'Dasturni savatga ko‘chirayapman',
  find_dupes: 'Takroriy fayllarni izlayapman',
  find_by_size: 'Fayllarni saralayapman',
  display_setting: 'Ko‘rinish sozlamasini o‘zgartirayapman',
  set_wallpaper: 'Ish stoli rasmini qo‘yayapman',
  spaces_action: 'Ish stollari bilan ishlayapman',
  net_info: 'Tarmoq ma’lumotini olayapman',
  wifi_password: 'Wi-Fi paroli haqida',
  set_dns: 'DNS ni o‘zgartirayapman',
  net_usage: 'Internetni kim yeyotganini ko‘rayapman',
  site_reachable: 'Saytni tekshirayapman',
  port_who: 'Portni band qilganni izlayapman',
  grep_files: 'Fayllar ichidan qidirayapman',
  git_action: 'Git holatini o‘qiyapman',
  security_status: 'Xavfsizlik holatini tekshirayapman',
  saved_passwords: 'Parollar haqida',
  read_selection: 'Tanlangan matnni o‘qiyapman',
  replace_selection: 'Matnni almashtirayapman',
  memory_find: 'Xotiradan izlayapman',
  memory_forget: 'Xotiradan o‘chirayapman',
  pdf_action: 'PDF bilan ishlayapti',
  image_action: 'Rasmni o‘zgartiryapti',
  media_convert: 'Audio/videoni o‘zgartiryapti',
  media_info: 'Fayl ma’lumotini o‘qiyapti',
  screen_time: 'Ekran vaqtini ko‘ryapti',
  access_setting: 'Kirish-qulaylik bo‘limini ochyapti',
  file_manage: 'Fayllarni tartibga solyapti',
  crash_reports: 'Yiqilish hisobotini o‘qiyapti',
  icloud_status: 'iCloud joyini ko‘ryapti',
  mic_level: 'Mikrofon darajasini ko‘ryapti',
  office_doc: 'Hujjat yasayapti',
  pick_color: 'Ekrandagi rangni olyapti',
  photo_place: 'Rasm olingan joyni qidiryapti',
  contacts_extra: 'Kontaktlarni ko‘ryapti',
  app_status: 'O‘zini tekshiryapti',
  my_voice_say: 'Sizning ovozingizda gapiryapti',
  my_voice_file: 'Sizning ovozingizda mp3 yozyapti',
  my_voice_status: 'Klon ovoz limitini tekshiryapti',
  sound_check: 'Ovoz chiqqanini mikrofon bilan tekshiryapti',
  audio_info: 'Ovoz qurilmalarini o‘qiyapti',
  battery_health: 'Batareya salomatligini o‘qiyapti',
  sound_settings: 'Ovoz darajasini sozlayapti',
  play_sound: 'Ovoz chaldirayapti',
  file_tools: 'Fayllar ustida ishlayapti',
  file_holder: 'Faylni kim ushlab turganini qarayapti',
  trash_restore: 'Savatdan qaytarayapti',
  text_stat: 'Matnni o‘lchayapti',
  notify_manage: 'Bildirishnomalarni ko‘rayapti',
  world_time: 'Boshqa shahardagi vaqtni qarayapti',
  tidy_scan: 'Tartib hisobotini yig‘yapti',

    user_busy: 'Xalaqit bermayapmanmi, tekshiryapman',
    search_files: 'fayl qidiryapti', recent_files: 'oxirgi fayllarni ko‘ryapti', list_folder: 'papkani ochyapti',
    read_text_file: 'faylni o‘qiyapti', list_projects: 'loyihalarni ko‘ryapti', list_apps: 'dasturlarni ko‘ryapti',
    whats_open: 'nima ochiqligini qarayapti', front_document: 'oldingi oynani qarayapti',
    calendar_events: 'kalendarni ko‘ryapti', reminders_list: 'eslatmalarni ko‘ryapti', notes_search: 'Notes’dan qidiryapti',
    messages_search: 'xabarlardan qidiryapti', contacts_search: 'kontaktlardan qidiryapti',
    take_screenshot: 'ekranga qarayapti', open_path: 'ochyapti', open_app: 'dasturni ochyapti',
    adobe_status: 'Premiere/AE holatini qarayapti', adobe_commands: 'buyruqlarni qidiryapti',
    adobe_open: 'montaj dasturini ochyapti', adobe_open_project: 'loyihani ochyapti',
    adobe_do: 'montaj dasturida ishlayapti', adobe_script: 'montaj dasturida ishlayapti',
    premiere_cut: 'timeline’ni kesyapti', premiere_clips: 'kliplarni sanayapti',
    premiere_inspect: 'Premiere imkoniyatlarini tekshiryapti',
    system_status: 'Mac holatini ko‘ryapti', set_volume: 'ovozni sozlayapti', set_brightness: 'yorqinlikni sozlayapti',
    set_appearance: 'rejimni almashtiryapti', lock_screen: 'ekranni qulflayapti', sleep_mac: 'Mac’ni uxlatyapti',
    arrange_windows: 'oynalarni joylayapti', run_shortcut: 'Shortcut ishlayapti', list_shortcuts: 'Shortcutlarni ko‘ryapti',
    open_with: 'dastur bilan ochyapti', clipboard_history: 'buferxona tarixini ko‘ryapti', remember_phrase: 'eslab qolyapti',
    understand: 'gapni tushunyapti',
    move_file: 'ko‘chiryapti', rename_file: 'nomini o‘zgartiryapti', trash_file: 'chiqindiga tashlayapti',
    write_text_file: 'fayl yozyapti', reminder_add: 'eslatma qo‘shyapti', note_add: 'yozuv qo‘shyapti',
    see_screen: 'ekranga qarayapti', read_window: 'oynani o‘qiyapti', read_text_on_screen: 'ekrandagi matnni o‘qiyapti',
    click: 'bosyapti', press_keys: 'tugma bosyapti', scroll: 'varaqlayapti', menu_click: 'menyudan tanlayapti',
    focus_app: 'dasturni ochyapti', list_windows: 'oynalarni qarayapti', wait: 'kutyapti',
    find_on_screen: 'ekrandan qidiryapti', check_permissions: 'ruxsatlarni tekshiryapti',
    open_permission_settings: 'sozlamalarni ochyapti', request_screen_permission: 'ruxsat so‘rayapti',
    open_web: 'saytni ochyapti', list_tabs: 'varaqlarni qarayapti', focus_tab: 'varaqqa o‘tyapti', close_tab: 'varaqni yopyapti',
    // 1.21.0 — 29 yangi vosita holati (yorliq yo'q bo'lsa ekranda vositaning xom nomi chiqadi)
    open_web_service: 'xizmatni ochyapti', browser_action: 'brauzerda ishlayapti',
    file_info: 'fayl ma‘lumotini olyapti', compare_files: 'fayllarni solishtiryapti',
    show_hidden_files: 'yashirin fayllarni ochyapti', set_file_tag: 'teg qo‘yyapti',
    download_file: 'faylni yuklayapti', convert_doc: 'formatni o‘zgartiryapti',
    ocr_image: 'rasmdagi matnni o‘qiyapti', say_text: 'matnni ovozga aylantiryapti',
    audio_device: 'ovoz qurilmasini almashtiryapti', mic_mute: 'mikrofonni sozlayapti',
    top_processes: 'jarayonlarni qarayapti', force_quit_app: 'dasturni majburan yopyapti',
    open_settings_pane: 'sozlama bo‘limini ochyapti', software_update: 'yangilanishni tekshiryapti',
    login_items: 'startup ro‘yxatini olyapti', time_machine: 'zaxirani boshqaryapti',
    network_speed: 'internet tezligini o‘lchayapti', vpn_toggle: 'VPN’ni sozlayapti',
    disk_usage: 'disk joyini hisoblayapti', clean_caches: 'keshni tozalayapti',
    timer_set: 'taymer qo‘yyapti', keyboard_layout: 'klaviatura tilini almashtiryapti',
    screen_record: 'ekranni yozyapti', desktop_control: 'ish stolini boshqaryapti',
    calendar_move: 'tadbirni ko‘chiryapti', mail_action: 'xat bilan ishlayapti',
    make_call: 'qo‘ng‘iroq qilyapti',
    // yorliqsiz qolganlar (1.21.0 auditi): ekranda xom nom chiqmasin
    clipboard_get: 'buferni o‘qiyapti', clipboard_set: 'buferga yozyapti',
    reveal_in_finder: 'Finder’da ko‘rsatyapti', quit_app: 'dasturni yopyapti',
    new_folder: 'papka yasayapti', calendar_add: 'kalendarga qo‘shyapti',
    run_applescript: 'skript yurgizyapti', run_shell: 'buyruq bajaryapti',
    ai_chat_task: 'boshqa AI chatiga topshiryapti', ai_chat_read: 'AI javobini o‘qiyapti',
    read_web_page: 'sahifani o‘qiyapti', click_web: 'sahifada bosyapti', fill_web: 'maydonni to‘ldiryapti',
    scroll_web: 'sahifani varaqlayapti', web_search: 'internetdan qidiryapti',
    browser_status: 'brauzerni tekshiryapti', enable_browser_js: 'brauzerni sozlayapti',
    run_web_js: 'sahifada skript bajaryapti', type_text: 'yozyapti', say_progress: 'xabar beryapti',
    hands_free_mode: 'rejimni almashtiryapti', queue_status: 'navbatni ko‘ryapti',
    queue_cancel: 'navbatni tozalayapti',
    claude_code_check: 'Claude Code tekshirilyapti', claude_code_task: 'Claude Code ishlayapti',
    claude_code_ask: 'Claude Code’dan so‘ralyapti',
    learn_how: 'o‘rganyapti',
    // 1.19.0 — MacBook'ni to'liq boshqarish
    drag: 'tortyapti', wait_for: 'natijani kutyapti', menu_list: 'menyuni ko‘ryapti',
    window_control: 'oynani boshqaryapti',
    message_send: 'xabar yuboryapti', mail_search: 'pochtani o‘qiyapti', mail_send: 'xat yuboryapti',
    media_control: 'pleyerni boshqaryapti', now_playing: 'nima o‘ynayotganini qarayapti',
    system_toggle: 'tizim sozlamasini o‘zgartiryapti', power_action: 'quvvat buyrug‘ini beryapti',
    zip_path: 'arxivlayapti', unzip_path: 'arxivni ochyapti', copy_path: 'nusxa ko‘chiryapti',
    quick_look: 'faylni ko‘rsatyapti', empty_trash: 'chiqindini bo‘shatyapti', eject_disk: 'diskni chiqaryapti',
  };

  // confirm card for a dangerous action
  let confirmId = null;
  function answerConfirm(ok) {
    if (confirmId == null) return;
    api.jarvis.confirmReply(confirmId, ok);
    confirmId = null;
    $('#confirmCard').classList.add('hidden');
  }
  api.on('hamdard:confirmExpired', () => {
    const card = $('#confirmCard');
    if (card && !card.classList.contains('hidden')) { card.classList.add('hidden'); toast('Javob kelmadi — amal bajarilmadi', 'err'); }
  });
  // v1.16 — navbat va qo'lsiz rejim hodisalari.
  // "Ayt": seans bo'lmasa ham gapiradi (fonda tugagan ish, navbat xabari). Jimlik
  // qo'lsiz rejimda eng yomon holat — egasi "bajarildi" deb o'ylab ketadi.
  api.on('hamdard:ayt', async ({ text, speak } = {}) => {
    if (!text) return;
    setStatus(text);
    if (session && typeof session.sayProgress === 'function') { session.sayProgress(text); return; }
    if (speak === false) return;
    try {
      const lang = window.HamdardEngines.detectLang(text, 'uz');
      const r = await api.tts.speak(text, lang);
      if (r.ok) await player.playMp3(bufferFromB64(r.mp3Base64 || r.wavBase64));
    } catch (e) { logR('warn', 'ayt: ' + e.message); }
  });
  // "To'xta" — gapirishni DARHOL to'xtatadi (barge-in yo'li bilan bir xil).
  api.on('hamdard:stopSpeech', () => {
    try { player.stop(); } catch (_) {}
    try { if (session && typeof session.cancelSpeech === 'function') session.cancelSpeech(); } catch (_) {}
  });
  api.on('hamdard:ttsVolume', ({ volume } = {}) => {
    const v = Number(volume);
    if (Number.isFinite(v)) player.volume = Math.max(0.4, Math.min(1.5, v));
  });
  // Navbat ko'rsatkichi: nechta ish kutyapti (ekranga qaraydigan holat uchun).
  api.on('hamdard:navbat', (st) => {
    const el = $('#navbatBar');
    const txt = $('#navbatText');
    if (!el || !txt || !st) return;
    const n = (st.pending || 0) + (st.running || 0);
    el.classList.toggle('hidden', n === 0);
    if (n === 0) return;
    const cur = st.current ? (st.current.label || st.current.said) : '';
    txt.textContent = st.paused
      ? `Navbat to‘xtatilgan (${st.pauseReason || 'sabab yo‘q'}) — ${n} ta ish kutyapti`
      : `${cur ? cur + ' — ' : ''}${n} ta ish navbatda`;
  });
  // Navbatni bitta bosishda tozalash. Ovozda ham bor ("hammasini bekor qil"), lekin
  // ekran oldida o‘tirganda tugma tezroq.
  if ($('#navbatClear')) $('#navbatClear').addEventListener('click', async () => {
    const r = await api.navbat.bekor(null);
    $('#navbatBar').classList.add('hidden');
    toast(r && r.cancelled ? `${r.cancelled} ta ish bekor qilindi` : 'Navbat bo‘sh edi', 'ok');
  });

  api.on('hamdard:confirm', ({ id, question }) => {
    confirmId = id;
    $('#confirmQ').textContent = question;
    $('#confirmCard').classList.remove('hidden');
  });
  $('#confirmYes').addEventListener('click', () => answerConfirm(true));
  $('#confirmNo').addEventListener('click', () => answerConfirm(false));

  // ---------- Boot ----------
  (async () => {
    settings = await api.settings.get();
    // Ovoz balandligi sozlamadan (mashinada egasi "balandroq ayt" deganda saqlanadi).
    const v0 = Number(settings.ttsVolume);
    if (Number.isFinite(v0)) player.volume = Math.max(0.4, Math.min(1.5, v0));
    $('#captions').classList.toggle('hidden', !settings.showCaptions);
    await fillAccount();
    if (!settings.apiKey && !settings.claudeKey && !settings.accountToken) {
      setStatus('Boshlash uchun avval kiring.');
      showWelcome();
    } else {
      setStatus('Boshlash uchun tugmani bosing.');
    }
    // Windows’da svetofor tugmalari yo‘q — sarlavha chap bo‘sh joyi kerak emas (CSS [data-platform]).
    api.app.info().then(i => {
      document.documentElement.dataset.platform = i.platform;
      const v = $('#hudVer'); if (v) v.textContent = 'V' + i.version;   // HUD burchagidagi versiya
    }).catch(() => {});
    renderGreeting();
    startExamples();
    if (settings.wakeWord) startWakeListener();   // "Hey Suhbat" — yoqilgan bo'lsa idle’da tinglaydi
    setInterval(renderGreeting, 5 * 60000);
    // Sarf ko‘rsatkichi yangilanib turadi (har daqiqada, oyna ochiq bo‘lsa).
    setInterval(() => { if (!document.hidden && acct.loggedIn) fillAccount(); }, 60000);
  })();
})();
