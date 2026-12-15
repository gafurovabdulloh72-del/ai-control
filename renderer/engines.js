/* AI Suhbat — conversation engines.
   - LiveSession: Gemini Live over WebSocket. Audio-out mode (speech-to-speech) or text-out "hybrid"
     mode (Live listens and thinks in real time, Edge TTS speaks with native Uzbek voices).
   - BackupSession: recorded turns -> Gemini generateContent (or Claude via `brain`) -> Edge TTS.
   UI-agnostic: everything (player, api, status callbacks) is injected via `ctx` so it can be unit-tested in Node. */
(function (root) {
  'use strict';

  const LIVE_URL = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

  // ---------- helpers ----------
  function b64FromBuffer(buf) {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function bufferFromB64(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }
  function encodeWav(chunks, sampleRate) {
    let total = 0; for (const c of chunks) total += c.byteLength;
    const buf = new ArrayBuffer(44 + total);
    const v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + total, true); w(8, 'WAVE'); w(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    w(36, 'data'); v.setUint32(40, total, true);
    let o = 44; const u8 = new Uint8Array(buf);
    for (const c of chunks) { u8.set(new Uint8Array(c), o); o += c.byteLength; }
    return buf;
  }

  // ---------- Ovozni kuchaytirish (egasi baqirmasin) ----------
  // Gemini past yozilgan ovozni yomon tushunadi: mikrofon uzoq bo'lsa (noutbuk, telefon
  // stolda) gap -30 dB atrofida keladi va transkripsiya "わかんなかった" kabi to'qima
  // beradi. Shuning uchun MODELGA JO'NATISHDAN OLDIN yozuv kuchaytiriladi: balandligi
  // nishonga ko'tariladi, lekin cho'qqi 0.95 dan oshmaydi (buzilib ketmasin).
  function pcmStats(chunks) {
    let peak = 0, sumSq = 0, n = 0;
    for (const c of chunks) {
      const a = new Int16Array(c);
      for (let i = 0; i < a.length; i++) { const v = Math.abs(a[i]); if (v > peak) peak = v; sumSq += a[i] * a[i]; }
      n += a.length;
    }
    return { peak: peak / 32768, rms: n ? Math.sqrt(sumSq / n) / 32768 : 0, samples: n };
  }
  /** Bitta kuchaytirish koeffitsiyenti: ham nishon balandlik, ham cho'qqi cheklovi. */
  // maxGain 10 → 16 (past ovoz): egasi “past ovozni ham tushunsin” dedi. rms 0.008 lik gap
  // 10× bilan 0.08 ga chiqardi — Gemini uchun hali jim; 16× bilan nishonga (0.13) yetadi.
  // XAVFSIZ: bu faqat YOZIB OLINGAN gapga qo‘llanadi (jimlikka emas) va cho‘qqi `peakCeil`
  // (0.95) bilan cheklangan — buzilish yo‘q, shovqin o‘z-o‘zidan kuchaymaydi. Oddiy ovoz
  // (rms ≳ 0.013) baribir `targetRms/rms` bilan cheklanadi, ya’ni o‘zgarmaydi.
  function gainFor({ peak, rms }, { targetRms = 0.13, peakCeil = 0.95, maxGain = 16 } = {}) {
    if (!rms || !peak) return 1;
    const g = Math.min(targetRms / rms, peakCeil / peak, maxGain);
    return g > 1 ? g : 1;    // pasaytirmaydi: baland ovoz o'zi yaxshi eshitiladi
  }
  /** Yozuvni (ArrayBuffer ro'yxatini) kuchaytirib qaytaradi. gain ~1 bo'lsa o'zini qaytaradi. */
  function boostPcm16(chunks, opts) {
    const st = pcmStats(chunks);
    const gain = gainFor(st, opts);
    if (gain < 1.08) return { chunks, gain: 1, rms: st.rms };
    const out = chunks.map((c) => {
      const src = new Int16Array(c), dst = new Int16Array(src.length);
      for (let i = 0; i < src.length; i++) {
        const v = Math.round(src[i] * gain);
        dst[i] = v > 32767 ? 32767 : (v < -32768 ? -32768 : v);
      }
      return dst.buffer;
    });
    return { chunks: out, gain, rms: st.rms * gain };
  }
  /** Live uchun: oqim davomida silliq kuchaytirish (oldinga qarab ko'rish imkoni yo'q). */
  class AutoGain {
    // Live oqimi uchun ehtiyotkorroq (13×): bu yerda jim kadrlar ham keladi; rms < 0.004
    // bo‘lsa kuchaytirmaydi (pastda), ya’ni xona shovqini 16× ga ko‘tarilib ketmaydi.
    constructor({ targetRms = 0.13, maxGain = 13, peakCeil = 0.95 } = {}) {
      this.o = { targetRms, maxGain, peakCeil }; this.g = 1;
    }
    reset() { this.g = 1; }
    /** Bitta kadrni kuchaytiradi. Koeffitsiyent sekin ko'tariladi, tez tushadi (pompalamasin). */
    frame(buf) {
      const st = pcmStats([buf]);
      if (!st.rms) return buf;
      // 1.17.0 — "to'liq eshitish"da oqimda JIM kadrlar ham ketadi. Ularni kuchaytirish
      // xona shovqinini 10 barobar ko'tarib, Google VAD'ga "odam gapiryapti" deb
      // ko'rsatardi. Jimlikda koeffitsiyent ko'tarilmaydi (sekin 1 ga qaytadi).
      if (st.rms < 0.004) { this.g = this.g > 1 ? Math.max(1, this.g * 0.8) : 1; return buf; }
      const want = gainFor(st, this.o);
      this.g = want > this.g ? this.g + (want - this.g) * 0.2 : this.g + (want - this.g) * 0.5;
      if (this.g < 1.08) return buf;
      const lim = st.peak > 0 ? this.o.peakCeil / st.peak : this.o.maxGain;
      const g = Math.min(this.g, lim);
      if (g < 1.08) return buf;
      const src = new Int16Array(buf), dst = new Int16Array(src.length);
      for (let i = 0; i < src.length; i++) {
        const v = Math.round(src[i] * g);
        dst[i] = v > 32767 ? 32767 : (v < -32768 ? -32768 : v);
      }
      return dst.buffer;
    }
  }

  // Transkripsiyada boshqa yozuv (yapon/xitoy/arab/...) — bu odam gapi emas, modelning
  // to'qimasi: jim kadrlarni "わかんなかった" deb o'qigani ko'rildi. Ko'rsatmaymiz va
  // boshqaruvga bermaymiz. (lib/gemini.js dagi TRANSCRIBE_SCRIPT bilan bir xil ro'yxat.)
  const FOREIGN_SCRIPT = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\u0e00-\u0e7f\u0590-\u05ff\u0600-\u06ff\u0900-\u097f]/;

  // Rough language detection for a sentence (uz vs en) so the right Edge voice is used.
  const UZ_WORDS = /(^|[\s,.!?])(va|bilan|uchun|men|sen|siz|biz|bu|shu|ham|lekin|ammo|yaxshi|nima|qanday|qachon|nega|emas|deb|ha|yo‘q|yoq|juda|hozir|bugun|kecha|ertaga|bo‘ldi|boldi|bo‘lsa|qil\w*|kel\w*|ket\w*|ish\w*|kun|odam|gap\w*|ayt\w*|esh\w*|xo‘p|mayli|albatta|tushun\w*|kerak|mumkin)(?=$|[\s,.!?])/gi;
  const EN_WORDS = /(^|[\s,.!?])(the|and|you|your|that|this|with|what|how|are|is|it|to|of|for|not|but|have|just|really|okay|ok|feel|about|i|i'm|it's|let's|we|can|will|would|there|here|good|sounds|like)(?=$|[\s,.!?])/gi;
  function detectLang(text, fallback = 'uz') {
    const t = String(text || '');
    if (/[‘’ʻ']/.test(t) && /(o[‘’ʻ']|g[‘’ʻ'])/i.test(t)) return 'uz';
    const uz = (t.match(UZ_WORDS) || []).length;
    const en = (t.match(EN_WORDS) || []).length;
    if (uz === 0 && en === 0) return fallback;
    return en > uz ? 'en' : 'uz';
  }

  // Splits streamed text into speakable sentences. Returns { sentences, rest }.
  function splitSentences(buffer) {
    const sentences = [];
    let rest = buffer;
    const re = /[^.!?…]*[.!?…]+["’”)]?\s+/g;
    let m, last = 0;
    while ((m = re.exec(rest)) !== null) { sentences.push(m[0].trim()); last = re.lastIndex; }
    rest = rest.slice(last);
    if (rest.length > 180) { // long run without punctuation: cut at last comma/space to keep latency down
      const cut = Math.max(rest.lastIndexOf(', '), rest.lastIndexOf(' '));
      if (cut > 60) { sentences.push(rest.slice(0, cut + 1).trim()); rest = rest.slice(cut + 1); }
    }
    return { sentences: sentences.filter(Boolean), rest };
  }

  /**
   * Break a finished reply into pieces worth synthesising separately.
   * Short replies stay whole; longer ones get a small first piece (it decides how long he
   * waits) and bigger later ones (fewer seams, and they synthesise while earlier audio plays).
   */
  /**
   * Google's billing, key and quota errors in his own words. The Live socket only hands us a
   * close reason, so the renderer needs its own copy of lib/gemini.js explainError().
   * Returns { kind, text } or null.
   */
  function explainGemini(reason) {
    const r = String(reason || '');
    if (/\b402\b|prepayment|credits are depleted|billing/i.test(r)) {
      return { kind: 'billing', text: 'Gemini hisobida kredit yo‘q — ai.studio/projects sahifasida AYNAN shu kalit tegishli loyihaga pul qo‘shing (to‘lov boshqa loyihaga tushgan bo‘lishi mumkin)' };
    }
    if (/api key not valid|api_key_invalid|unauthenticated|\b401\b|\b403\b|permission_denied|api key/i.test(r)) {
      return { kind: 'key', text: 'Gemini kaliti noto‘g‘ri yoki o‘chirilgan — Sozlamalarda yangi kalit kiriting' };
    }
    if (/\b429\b|resource_exhausted|quota|rate limit/i.test(r)) {
      return { kind: 'quota', text: 'Gemini limiti tugadi — bir oz kuting yoki hisobga pul qo‘shing' };
    }
    return null;
  }

  // Ilova savol bergan/tasdiq so'ragan: "?" bilan tugaydi yoki "qilaymi/bajaraymi/mayli/davom etaymi".
  const ASKS_RE = /\?\s*$|(?:qilaymi|bajaraymi|yuboraymi|ochaymi|o['‘’]?chiraymi|davom\s+etaymi|boshlaymi|tasdiqlaysizmi|maylimi|maylimi|rozimisiz|xohlaysizmi)[\s.!?]*$/i;
  function speakChunks(text, { first = 140, later = 320 } = {}) {
    const t = String(text || '').trim();
    if (t.length <= first) return [t];
    const { sentences, rest } = splitSentences(t + ' ');
    const parts = rest.trim() ? sentences.concat(rest.trim()) : sentences;
    if (parts.length < 2) return [t];
    const out = [];
    for (const p of parts) {
      const limit = out.length <= 1 ? first : later;   // the limit belongs to the chunk being EXTENDED
      const cur = out.length ? out[out.length - 1] : null;
      if (cur !== null && cur.length + p.length + 1 <= limit) out[out.length - 1] = cur + ' ' + p;
      else out.push(p);
    }
    return out;
  }

  // Did the user say goodbye? (conservative: only explicit farewells)
  const FAREWELL = /(^|[\s,.!?])(xayr|hayr|ko[‘’ʻ']?rishguncha|yaxshi qol(ing)?|bugunga (bo[‘’ʻ']?ldi|shu|yetadi|yetarli)|bo[‘’ʻ']?ldi bugunga|shu bilan bo[‘’ʻ']?ldi|rahmat,? bo[‘’ʻ']?ldi|bye|goodbye|good ?night|see you|talk (to you )?later|gotta go|that[’']?s all for today)(?=$|[\s,.!?])/i;
  function isFarewell(text) { return FAREWELL.test(String(text || '').replace(/[`´]/g, '‘')); }

  // ---------- Gemini Live session ----------
  // opts: { apiKey, model, fallbackModel, voice, systemPrompt, textOut, language, autoEnd, tools }
  // ctx:  { player, api, settings(), pushTranscript(role,text), caption(role,text,partial), captionSys(text),
  //         setStatus(text,hint), setOrb(state), toast(msg,kind), onFatal(), checkKey()?, onToolCall?, WebSocket? }
  class LiveSession {
    constructor(opts, ctx) {
      this.o = opts; this.c = ctx;
      this.ws = null; this.ready = false; this.active = true; this.closing = false;
      this.handle = null; this.reconnects = 0; this.triedFallback = false;
      this.pendingUser = ''; this.pendingAi = ''; this.aiStarted = false;
      this.model = opts.model;
      this.transcript = [];
      // hybrid (text-out) state
      this.textBuf = ''; this.ttsQueue = []; this.ttsBusy = false; this.ttsGen = 0;
      // barge-in detection for hybrid mode
      this.loudChunks = 0; this.lastBargeIn = 0;
      this.everReady = false; this.farewell = false;
      // Noise gate: what is not his voice goes to the server as silence (see sendAudio).
      this.silence = null; this.sentFrames = 0;
      // ULANISHDAN OLDIN AYTILGAN GAP (1.16.4). WebSocket ulanishi + setup 1-3 s ketadi;
      // ilgari shu paytdagi har kadr `if (!this.ready) return` bilan JIMGINA tashlanardi,
      // ya'ni egasi mikrofonni yoqib darhol gapirsa birinchi gap YO'Q bo'lardi ("Telegramni
      // och" eshitilmasdi, "yaxshi, endi Telegramni och" esa ishlardi — birinchi so'zlar
      // ulanish vaqtini to'ldirgani uchun). Endi kadrlar shu yerda kutadi va ulanish
      // tugashi bilan tartibi bilan yuboriladi.
      this.preRoll = [];
      this.PRE_MAX = 100;          // ~10 s; undan oshsa eng yangilari qoladi
      // GAPNING BOSHI (1.16.5). Gate ochilgunicha (2 kadr = 200 ms + chegaradan o'tish)
      // o'tgan kadrlar ilgari JIMLIK bo'lib ketardi, shuning uchun Gemini "Telegramga kir"
      // o'rniga "ga kir" eshitardi. Endi jim kadr darhol ketmaydi — LOOK_MAX kadr navbatda
      // kutadi; shu vaqt ichida gate ochilsa, ular ASL ovoz bo'lib, tartibi bilan ketadi.
      this.look = [];
      // 1.16.8 — 800 ms tez aytilgan gapning BIRINCHI SO'ZI uchun kam edi: tez gapirganda
      // gate kechroq ochiladi, ya'ni saqlanishi kerak bo'lgan qism uzunroq. 1.2 s.
      this.LOOK_MAX = 12;          // 1.2 s — tez aytilgan gapning boshi ham sig'adi
      this.preText = [];           // ulanishdan oldin yozilgan/bosilgan buyruqlar
      // Mikrofon past bo'lsa kadrlarni jo'natishdan oldin kuchaytiramiz.
      this.gain = new AutoGain();
      // Server VAD'ning sezgirlik maydonlarini tanimasa — ularsiz qayta ulanamiz.
      this.noVadTune = false;
      // TO'LIQ ESHITISH (1.17.0). Gate — bizning IKKINCHI qo'riqchimiz: Gemini Live'ning
      // o'z VAD'i allaqachon bor. Ikkita qo'riqchidan biri xato qilsa gap umuman
      // bormaydi — egasining videosida aynan shunday bo'ldi (39 soniya, olti gap,
      // "Tinglayapman…" va hech narsa). Endi standart holda MIKROFONDAN KELGAN HAMMA
      // NARSA serverga boradi (tenglashtirilgan holda), qaror esa Google VAD'niki.
      // Ikkita istisno: (1) ilova O'ZI gapirayotganda (o'z ovozini eshitib olmasin),
      // (2) qo'lsiz/mashina rejimi — u yerda radio va yo'lovchi gapi bor, gate SHART.
      this.openEar = opts.openEar !== false;
    }
    buildSetup() {
      const gen = { responseModalities: [this.o.textOut ? 'TEXT' : 'AUDIO'] };
      if (!this.o.textOut) gen.speechConfig = { voiceConfig: { prebuiltVoiceConfig: { voiceName: this.o.voice } } };
      const setup = {
        model: `models/${this.model}`,
        generationConfig: gen,
        systemInstruction: { parts: [{ text: this.o.systemPrompt }] },
        realtimeInputConfig: {
          // prefixPaddingMs 60 edi: server gapning boshini kesib tashlardi ("och" → "ch").
          // startOfSpeechSensitivity HIGH — past ovozni ham gap deb oladi (egasi baqirmasin).
          // Agar server bu maydonlarni tanimasa, onClose bir marta ularsiz qayta ulanadi.
          automaticActivityDetection: Object.assign(
            { disabled: false, silenceDurationMs: 800, prefixPaddingMs: 300 },
            this.noVadTune ? {} : { startOfSpeechSensitivity: 'START_SENSITIVITY_HIGH', endOfSpeechSensitivity: 'END_SENSITIVITY_LOW' },
          ),
        },
        inputAudioTranscription: {},
        contextWindowCompression: { slidingWindow: {} },
        sessionResumption: this.handle ? { handle: this.handle } : {},
      };
      if (!this.o.textOut) setup.outputAudioTranscription = {};
      if (Array.isArray(this.o.tools) && this.o.tools.length) setup.tools = [{ functionDeclarations: this.o.tools }];
      return setup;
    }
    connect() {
      this.ready = false;
      const WS = this.c.WebSocket || root.WebSocket;
      const ws = new WS(`${LIVE_URL}?key=${encodeURIComponent(this.o.apiKey)}`);
      this.ws = ws;
      ws.onopen = () => ws.send(JSON.stringify({ setup: this.buildSetup() }));
      ws.onmessage = async (ev) => {
        let text = ev.data;
        if (typeof Blob !== 'undefined' && text instanceof Blob) text = await text.text();
        else if (text instanceof ArrayBuffer) text = new TextDecoder().decode(text);
        else if (typeof text !== 'string' && text && text.toString) text = text.toString();
        let msg; try { msg = JSON.parse(text); } catch (_) { return; }
        if (this.ws === ws) this.handleMessage(msg);
      };
      ws.onerror = () => {};
      ws.onclose = (ev) => this.onClose(ws, ev || {});
    }
    async onClose(ws, ev) {
      if (this.ws !== ws) return;
      this.ws = null; this.ready = false;
      if (!this.active || this.closing) return;
      const reason = (ev.reason || '').toString();
      if (!reason && this.reconnects === 0 && !this.triedFallback && this.c.checkKey) {
        try {
          const r = await this.c.checkKey();
          if (!this.active) return;
          if (r && r.ok === false) { this.c.toast('API kalit ishlamadi: ' + (r.error || ''), 'err'); this.c.onFatal(); return; }
        } catch (_) {}
      }
      // Sezgirlik maydonlari tanilmasa — modelni almashtirmasdan, ularsiz qayta ulanamiz.
      if (!this.noVadTune && !this.everReady
          && /sensitivity|activity_detection|automaticActivityDetection|unknown name|unknown field|invalid argument/i.test(reason)) {
        this.noVadTune = true;
        setTimeout(() => this.active && this.connect(), 300);
        return;
      }
      if (/not found|not supported|invalid argument|unsupported|does not exist/i.test(reason)
          && !this.triedFallback && this.o.fallbackModel && this.o.fallbackModel !== this.model) {
        this.triedFallback = true; this.model = this.o.fallbackModel; this.handle = null;
        this.c.captionSys(`Model almashtirildi: ${this.model}`);
        this.c.setStatus('Qayta ulanmoqda…'); this.c.setOrb('connecting');
        setTimeout(() => this.active && this.connect(), 300);
        return;
      }
      // No credit or a dead key: reconnecting and the backup engine would hit the same wall,
      // so stop here with the cause, not after three retries and a second failure.
      const why = explainGemini(reason);
      if ((why && why.kind !== 'quota') || (ev.code === 1008 && /key/i.test(reason))) {
        this.c.onAccountProblem ? this.c.onAccountProblem(why || { kind: 'key', text: `Aloqa yopildi: ${reason}` }, reason)
          : (this.c.toast(why ? why.text : `Aloqa yopildi: ${reason}`, 'err'), this.c.onFatal());
        return;
      }
      if (/quota|exceeded|resource_exhausted|rate limit|unavailable|overloaded/i.test(reason) && !this.everReady && this.c.onLiveUnavailable) {
        this.active = false; this.closing = true;
        this.c.onLiveUnavailable(reason);
        return;
      }
      if (this.reconnects < 3) {
        this.reconnects++;
        this.c.setStatus('Aloqa uzildi, qayta ulanmoqda…'); this.c.setOrb('connecting');
        setTimeout(() => this.active && this.connect(), 800 * this.reconnects);
        return;
      }
      if (!this.everReady && this.c.onLiveUnavailable) {
        this.active = false; this.closing = true;
        this.c.onLiveUnavailable(reason || `kod ${ev.code}`);
        return;
      }
      this.c.toast(reason ? `Aloqa yopildi: ${reason}` : `Aloqa yopildi (kod ${ev.code})`, 'err');
      this.c.onFatal();
    }
    idleStatus() { this.c.setStatus('Tinglayapman…', 'Gapiravering — gapini bo‘lsangiz ham bo‘ladi'); }
    async handleMessage(m) {
      if (m.setupComplete) {
        this.ready = true; this.everReady = true; this.reconnects = 0;
        this.idleStatus(); this.c.setOrb('listening');
        this.flushPreRoll();
        return;
      }
      if (m.sessionResumptionUpdate) {
        const u = m.sessionResumptionUpdate;
        if (u.resumable && u.newHandle) this.handle = u.newHandle;
        return;
      }
      if (m.goAway) { this.c.captionSys('Server sessiyani yangilamoqda…'); return; }
      if (m.toolCall && Array.isArray(m.toolCall.functionCalls)) {
        const responses = [];
        for (const fc of m.toolCall.functionCalls) {
          let response;
          try { response = this.c.onToolCall ? await this.c.onToolCall(fc.name, fc.args || {}) : { ok: false, error: 'no handler' }; }
          catch (e) { response = { ok: false, error: e.message }; }
          responses.push({ id: fc.id, name: fc.name, response: response || { ok: true } });
        }
        if (!this.active) return;
        this.send({ toolResponse: { functionResponses: responses } });
        return;
      }
      if (m.toolCallCancellation) return;
      if (m.error) { this.c.toast('Server xatosi: ' + (m.error.message || JSON.stringify(m.error)), 'err'); return; }
      const sc = m.serverContent;
      if (!sc) return;
      const showCaptions = !!this.c.settings().showCaptions;
      if (sc.interrupted) {
        this.farewell = false;
        this.stopSpeaking();
        if (this.pendingAi) this.pushAi(this.pendingAi + ' …');
        this.pendingAi = ''; this.textBuf = ''; this.aiStarted = false;
        this.c.setOrb('listening'); this.c.setStatus('Tinglayapman…');
        return;
      }
      if (sc.inputTranscription && sc.inputTranscription.text) {
        if (this.aiStarted && this.pendingAi) { this.pushAi(this.pendingAi); this.pendingAi = ''; this.textBuf = ''; this.aiStarted = false; }
        if (this.o.textOut && this.c.player.playing && !this.pendingUser) this.bargeIn();
        this.pendingUser += sc.inputTranscription.text;
        if (showCaptions) this.c.caption('user', this.pendingUser, true);
      }
      if (sc.outputTranscription && sc.outputTranscription.text) {
        this.flushUser();
        this.pendingAi += sc.outputTranscription.text;
        this.aiStarted = true;
        if (showCaptions) this.c.caption('ai', this.pendingAi, true);
      }
      const parts = sc.modelTurn && sc.modelTurn.parts;
      if (parts) {
        this.flushUser();
        this.aiStarted = true;
        for (const p of parts) {
          if (p.inlineData && p.inlineData.data) {
            const rateM = /rate=(\d+)/.exec(p.inlineData.mimeType || '');
            this.c.player.playPCM16(bufferFromB64(p.inlineData.data), rateM ? parseInt(rateM[1], 10) : 24000);
          }
          if (this.o.textOut && typeof p.text === 'string' && p.text) {
            this.pendingAi += p.text;
            this.textBuf += p.text;
            if (showCaptions) this.c.caption('ai', this.pendingAi, true);
            const { sentences, rest } = splitSentences(this.textBuf);
            this.textBuf = rest;
            for (const s of sentences) this.enqueueTts(s);
          }
        }
      }
      if (sc.turnComplete) {
        if (this.o.textOut && this.textBuf.trim()) { this.enqueueTts(this.textBuf.trim()); this.textBuf = ''; }
        if (this.pendingAi) this.pushAi(this.pendingAi);
        this.pendingAi = ''; this.aiStarted = false;
        if (this.farewell && this.c.onFarewell) { this.farewell = false; this.c.onFarewell(); }
      }
    }
    // ---- transcript ----
    flushUser() {
      let t = this.pendingUser.trim();
      // To'qima: jim kadrlardan yapon/xitoy matni. Ko'rsatmaymiz, tarixga ham yozmaymiz.
      if (t && FOREIGN_SCRIPT.test(t)) {
        this.pendingUser = '';
        if (this.c.log) this.c.log('warn', `transkripsiya tashlandi (begona yozuv): ${t.slice(0, 40)}`);
        return;
      }
      if (t) {
        this.transcript.push({ role: 'user', text: t });
        this.c.pushTranscript('user', t);
        if (this.c.settings().showCaptions) this.c.caption('user', t, false);
        if (this.o.autoEnd && isFarewell(t)) this.farewell = true;
        // v1.16 — qo'lsiz boshqaruv: "to'xta", "navbatda nima bor" kabi gaplar Live
        // dvigatelda ham ishlashi kerak. main.js parseControl bilan tekshiradi va
        // faqat MOS KELSA bajaradi (aks holda null qaytadi va gap odatdagidek modelga
        // ketadi — bu yerda uni to'xtatmaymiz).
        if (this.c.onControl) { try { this.c.onControl(t); } catch (_) {} }
      }
      this.pendingUser = '';
    }
    pushAi(text) {
      const t = text.trim();
      if (!t) return;
      this.transcript.push({ role: 'ai', text: t });
      this.c.pushTranscript('ai', t);
      if (this.c.settings().showCaptions) this.c.caption('ai', t, false);
    }
    // ---- hybrid: TTS queue ----
    enqueueTts(sentence) {
      if (!sentence) return;
      this.ttsQueue.push({ text: sentence, gen: this.ttsGen });
      this.pumpTts();
    }
    async pumpTts() {
      if (this.ttsBusy) return;
      this.ttsBusy = true;
      try {
        while (this.ttsQueue.length && this.active) {
          const item = this.ttsQueue.shift();
          if (item.gen !== this.ttsGen) continue;
          const forced = this.o.language === 'uz' || this.o.language === 'en' ? this.o.language : null;
          const lang = forced || detectLang(item.text, 'uz');
          let r;
          try { r = await this.c.api.tts.speak(item.text, lang); }
          catch (e) { r = { ok: false, error: e.message }; }
          if (item.gen !== this.ttsGen || !this.active) continue;
          if (!r || !r.ok) { this.c.toast('Ovoz xatosi: ' + ((r && r.error) || ''), 'err'); continue; }
          await this.c.player.playMp3(bufferFromB64(r.mp3Base64 || r.wavBase64));
        }
      } finally { this.ttsBusy = false; }
    }
    get speakingPending() { return this.ttsBusy || this.ttsQueue.length > 0; }
    /** Agent's mid-task note: hybrid speaks it through the Edge queue; Live voice shows it only. */
    sayProgress(text) {
      const t = String(text || '').trim();
      if (!t || !this.active) return;
      if (this.c.settings().showCaptions) this.c.caption('ai', t, false);
      if (this.o.textOut) this.enqueueTts(t);
    }
    stopSpeaking() {
      this.ttsGen++; this.ttsQueue = [];
      this.c.player.stop();
    }
    bargeIn() {
      const now = Date.now();
      if (now - this.lastBargeIn < 1500) return;
      this.lastBargeIn = now;
      this.stopSpeaking();
      this.c.setOrb('listening'); this.c.setStatus('Tinglayapman…');
    }
    /** Hybrid barge-in: his voice (not the room) over Edge TTS playback. */
    noteSpeech(speaking) {
      if (!this.o.textOut) return;
      if (this.c.player.playing && speaking) { if (++this.loudChunks >= 2) { this.loudChunks = 0; this.bargeIn(); } }
      else this.loudChunks = 0;
    }
    // ---- outbound ----
    send(obj) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj)); }
    sendText(text) { this.send({ realtimeInput: { text } }); }
    /**
     * Audio to the server. Frames that are not his voice go as silence of the same length.
     *
     * The server runs its own voice detection on what it receives. Sending the room unfiltered
     * meant a fan or a passing car counted as him starting to talk: the reply was cut off
     * mid-sentence and the assistant "went quiet". The stream stays continuous — the server
     * sees a normal, quiet microphone instead of a noisy one.
     */
    sendAudio(pcmBuffer, speaking = true) {
      if (!this.ready) {
        // Hali ulanmadik — gap yo'qolmasin, navbatda kutsin.
        if (!this.active || this.closing) return;
        this.preRoll.push({ buf: pcmBuffer, speaking: !!speaking });
        if (this.preRoll.length > this.PRE_MAX) this.preRoll.shift();
        return;
      }
      // To'liq eshitish: ilova jim turganda har kadr ASL ovoz bo'lib ketadi.
      const openNow = this.openEar && !(this.c.player && this.c.player.playing);
      if (speaking || openNow) {
        // Gate endi ochildi — navbatda turgan kadrlar aynan gapning BIRINCHI so'zi.
        if (this.look.length) {
          const held = this.look; this.look = [];
          for (const b of held) this._emit(this._amp(b));
        }
        this._emit(this._amp(pcmBuffer));
        return;
      }
      // Jim kadr: darhol jimlik bo'lib ketmaydi, avval navbatda kutadi.
      this.gain.reset();
      this.look.push(pcmBuffer);
      while (this.look.length > this.LOOK_MAX) this._emitSilence(this.look.shift());
    }
    _amp(buf) { try { return this.gain.frame(buf); } catch (_) { return buf; } }
    _emit(buf) {
      this.sentFrames++;
      this.send({ realtimeInput: { audio: { data: b64FromBuffer(buf), mimeType: 'audio/pcm;rate=16000' } } });
    }
    /** Shovqin serverga jimlik bo'lib ketadi (gate tashqarisidagi kadr). */
    _emitSilence(like) {
      if (!this.silence || this.silence.byteLength !== like.byteLength) this.silence = new ArrayBuffer(like.byteLength);
      this._emit(this.silence);
    }
    /**
     * Live umuman ulanmadi va zaxira dvigatelga o'tilyapti — ulanishdan oldin aytilgan gap
     * SHU YERDA turadi. Uni xom bo'laklar sifatida beramiz: zaxira dvigatel o'sha gapni
     * yozuv sifatida qabul qilib javob beradi, egasi qayta aytmaydi (1.16.4).
     * Ovoz bo'lmagan bo'lsa bo'sh ro'yxat qaytadi.
     */
    takePreRollChunks() {
      const frames = this.preRoll; this.preRoll = [];
      let first = -1;
      for (let i = 0; i < frames.length; i++) if (frames[i].speaking) { first = i; break; }
      if (first < 0) return [];
      return frames.slice(Math.max(0, first - 3)).map((f) => f.buf);
    }
    /**
     * Ulanish tugadi — ulanishdan oldin aytilgan gapni serverga beradi (1.16.4).
     * Boshidagi jimlik tashlanadi (faqat 300 ms qoldiriladi — gapning boshi kesilmasin),
     * umuman ovoz bo'lmagan bo'lsa hech narsa yuborilmaydi (xonani serverga bermaymiz).
     */
    flushPreRoll() {
      const frames = this.preRoll; this.preRoll = [];
      const texts = this.preText; this.preText = [];
      let first = -1;
      for (let i = 0; i < frames.length; i++) if (frames[i].speaking) { first = i; break; }
      if (first >= 0) {
        const from = Math.max(0, first - 3);
        for (let i = from; i < frames.length; i++) this.sendAudio(frames[i].buf, frames[i].speaking);
        const sec = ((frames.length - from) / 10).toFixed(1);
        if (this.c.log) this.c.log('info', `ulanishdan oldin aytilgan ${sec} s gap serverga yuborildi`);
      }
      for (const t of texts) this.sendTypedText(t);
    }
    // typed message from the user
    sendTypedText(text) {
      const t = String(text || '').trim();
      if (!t || !this.active) return false;
      if (!this.ready) {
        // Ulanish tugamadi — buyruq yo'qolmaydi, ulanishi bilan yuboriladi.
        this.preText.push(t);
        if (this.preText.length > 3) this.preText.shift();
        this.c.pushTranscript('user', t);
        if (this.c.settings().showCaptions) this.c.caption('user', t, false);
        return true;
      }
      this.stopSpeaking();
      this.flushUser();
      this.transcript.push({ role: 'user', text: t });
      this.c.pushTranscript('user', t);
      if (this.c.settings().showCaptions) this.c.caption('user', t, false);
      if (this.o.autoEnd && isFarewell(t)) this.farewell = true;
      this.sendText(t);
      return true;
    }
    close() {
      this.active = false; this.closing = true;
      this.preRoll = []; this.preText = []; this.look = [];
      this.ttsGen++; this.ttsQueue = [];
      this.flushUser();
      if (this.pendingAi) this.pushAi(this.pendingAi);
      this.pendingAi = ''; this.textBuf = '';
      try { this.ws && this.ws.close(1000); } catch (_) {}
      this.ws = null;
    }
  }

  // ---------- Backup engine (recorded turn -> brain -> Edge TTS) ----------
  // "To'xta / stop / yetar" — ish ketayotganda aytilsa, joriy ishni to'xtatish buyrug'i.
  // Faqat QISQA gap (4 so'zgacha) hisoblanadi: uzun gap ichidagi "to'xtamasdan" kabi so'zlar emas.
  const STOP_WORD = /(?:^|\s)(?:to[‘’'`]?xta\w*|stop|yetar)(?:$|[\s.!,?])/i;
  function isStopPhrase(t) {
    const s = String(t || '').trim();
    if (!s || s.split(/\s+/).length > 4) return false;
    if (/to[\u2018\u2019'`]?xtama/i.test(s)) return false;   // "to'xtamasdan davom et" — bu to'xtatish EMAS
    return STOP_WORD.test(s);
  }

  // opts: { silenceMs, autoEnd, brain? }   brain(wavBase64, history, text) -> { ok, userSaid, lang, reply, ... }
  class BackupSession {
    constructor(opts, ctx) {
      this.o = opts; this.c = ctx;
      this.active = true; this.busy = false; this.recording = false;
      this.rec = []; this.pre = []; this.recMs = 0; this.quietMs = 0; this.voicedMs = 0;
      // Ish ketayotganda (busy) aytilgan/yozilgan buyruqlar shu yerda kutadi — YO'QOLMAYDI.
      this.q = [];
      this.history = [];
      // Bumped every time speech must stop (barge-in, typed turn, close). An in-flight speak()
      // loop compares against it after each await and bails the moment it changes, so the reply
      // does not resume with its next sentence after he has cut in.
      this.speakGen = 0;
    }
    idleStatus() { this.c.setStatus('Tinglayapman…', 'Gapiravering; jim bo‘lsangiz javob beradi'); }
    brain(wavBase64, history, text) {
      const f = this.o.brain || ((w, h, t) => this.c.api.gemini.chatAudio(w, h, t));
      return f(wavBase64, history, text);
    }
    async start() {
      // He speaks first; there is nothing to do until he does. `busy` must still end false —
      // an early return from inside a try once left it stuck on and the engine could neither
      // hear nor be typed to.
      this.busy = false;
      if (this.active) { this.c.setOrb('listening'); this.idleStatus(); }
    }
    /**
     * One 100 ms frame with the gate's verdict. Recording follows `speaking`, which already
     * carries the noise floor and the hysteresis, so the room cannot hold a turn open.
     */
    onChunk({ pcm, speaking, started, ended }) {
      if (!this.active) return;
      if (!this.recording) {
        // 1 s oldingi kadrlar ham yozuvga kiradi: gate kech ochilsa gapning boshi
        // ("och"ning "o"si) kesilib "poch/oce" bo'lib eshitilmasin. 1.16.4 da 600 ms dan
        // 1 s ga oshirildi — mikrofon ochilgandan keyingi ilk gapda gate kechroq ochiladi
        // (brauzerning shovqin bo'g'uvchisi hali sozlanmagan), demak ko'proq zaxira kerak.
        this.pre.push(pcm); if (this.pre.length > 10) this.pre.shift();
        if (started || (speaking && !this.recording)) {
          // busy bo'lsa ham YOZAMIZ: ilgari bu yerda gap indamay tashlab yuborilardi
          // ("Tinglayapman"da qotib turgandek). Endi gap yozib olinib navbatga tushadi.
          if (this.c.player.playing) { this.speakGen++; this.c.player.stop(); }  // talking over the reply: cut it off and listen
          this.recording = true; this.rec = this.pre.slice(); this.pre = [];
          this.recMs = this.rec.length * 100;
          this.c.setOrb('recording'); this.c.setStatus('Eshityapman…');
        }
        return;
      }
      this.rec.push(pcm); this.recMs += 100;
      if (ended || !speaking) {
        this.recording = false;
        const chunks = this.rec; this.rec = [];
        if (this.recMs < (this.c.answerWindow && this.c.answerWindow() ? 200 : 400)) { if (!this.busy) { this.c.setOrb('listening'); this.idleStatus(); } return; }
        if (this.busy) this.enqueue(chunks);   // ish ketyapti — gap navbatga (yo'qolmaydi)
        else this.process(chunks);
      }
    }
    /**
     * Ish ketayotganda aytilgan gap: darhol matnga aylantiriladi — "to'xta" bo'lsa joriy ish
     * shu zahoti to'xtatiladi; boshqa buyruq bo'lsa navbatga yoziladi va joriy ish tugashi
     * bilan bajariladi. Ko'pi bilan 2 ta saqlanadi (eng yangilari).
     */
    async enqueue(chunks) {
      this.c.setOrb('thinking');
      this.c.setStatus('O‘ylayapti…', 'Gapingizni eshitdim — hozirgi ish tugashi bilan bajaraman');
      let item = { chunks, at: Date.now() };
      try {
        if (this.c.api.stt && this.c.api.stt.quick) {
          // Tez transkripsiya ham KUCHAYTIRILGAN yozuvni oladi: past ovozli "to'xta" tanilmasa,
          // joriy ish to'xtamay qolardi (1.16.3).
          const t = await this.c.api.stt.quick(b64FromBuffer(encodeWav(boostPcm16(chunks).chunks, 16000)));
          const txt = t && t.ok ? String(t.text || '').trim() : '';
          if (txt && isStopPhrase(txt)) {
            this.q = [];
            this.c.setStatus('To‘xtatyapman…');
            if (this.c.settings().showCaptions) this.c.caption('user', txt, false);
            if (this.c.api.claude && this.c.api.claude.cancel) await this.c.api.claude.cancel();
            return;
          }
          if (txt) {
            item = { text: txt, at: item.at };
            // 1.38.0 — navbatga olingan gap EKRANDA ko'rinadi: ilgari egasi faqat
            // "O'ylayapti…" statusini ko'rardi va gapi yetib borganiga ishonchi yo'q edi.
            if (this.c.settings().showCaptions) this.c.caption('user', `${txt} (navbatda)`, false);
          }
          else if (t && t.ok) return;   // matnga aylanmadi — shovqin parchasi, navbatga olinmaydi
        }
      } catch (_) { /* tez transkripsiya ishlamasa — xom audio navbatda qoladi */ }
      this.q.push(item);
      if (this.q.length > 2) {
        // 1.38.0 — ilgari eng eskisi JIMGINA tashlanardi; endi aytib qo'yiladi.
        const drop = this.q.shift();
        this.c.toast(`Navbat to‘la — eski gap tushib qoldi${drop.text ? `: “${drop.text.slice(0, 40)}”` : ''}`, 'err');
      }
      if (!this.busy) this._drain();           // poyga: biz tekshirgunimizcha ish tugagan bo'lishi mumkin
    }
    // Navbatdagi gapning umri: uzun ish (30 daqiqagacha) tugaganda yarim soat oldin
    // aytilgan gapni bajarish egasini cho'chitadi — eskirgani BAJARILMAYDI, aytib o'tiladi.
    static get Q_MAX_AGE() { return 10 * 60 * 1000; }
    /** Joriy ish tugadi — navbatda kutgan gap bo'lsa, keyingisini bajarish. */
    _drain() {
      if (!this.active || this.busy || this.recording || !this.q.length) return;
      const n = this.q.shift();
      if (n.at && Date.now() - n.at > BackupSession.Q_MAX_AGE) {
        this.c.toast(`Navbatdagi gap eskirdi (10 daqiqadan oshdi)${n.text ? `: “${n.text.slice(0, 40)}”` : ''} — bajarmadim, kerak bo‘lsa qayta ayting`, 'err');
        this._drain();   // keyingisi yangiroq bo'lishi mumkin
        return;
      }
      setTimeout(() => {
        if (!this.active) return;
        if (this.busy || this.recording) { this.q.unshift(n); return; }
        if (n.text) this.sendTypedText(n.text);
        else this.process(n.chunks);
      }, 60);
    }
    async process(chunks) {
      if (!this.active) return;
      this.busy = true;
      this.c.setOrb('thinking'); this.c.setStatus('O‘ylayapti…');
      try {
        // Past yozilgan gapni modelga baland qilib beramiz — egasi baqirmasligi uchun.
        const b = boostPcm16(chunks);
        if (b.gain > 1.08 && this.c.log) this.c.log('info', `ovoz ${b.gain.toFixed(1)}× kuchaytirildi (rms→${b.rms.toFixed(3)})`);
        const wav = encodeWav(b.chunks, 16000);
        const r = await this.brain(b64FromBuffer(wav), this.history, null);
        if (!this.active) return;
        if (!r.ok) {
          if (r.reprompt) { await this.reprompt(r.error); return; }
          if (!r.silent) this.fail(r.error);
          return;
        }
        if (r.userSaid) {
          this.c.pushTranscript('user', r.userSaid);
          this.history.push({ role: 'user', text: r.userSaid });
          if (this.c.settings().showCaptions) this.c.caption('user', r.userSaid, false);
        }
        const bye = this.o.autoEnd && isFarewell(r.userSaid);
        await this.speak(r.reply, r.lang);
        if (bye && this.active && this.c.onFarewell) this.c.onFarewell();
      } catch (e) {
        this.c.toast(e.message, 'err');
      } finally {
        this.busy = false;
        // A barge-in during the reply has already switched us to recording; don't stomp that
        // back to the idle orb.
        if (this.active && !this.recording) { this.c.setOrb('listening'); this.idleStatus(); }
        this._drain();
      }
    }
    /**
     * He spoke but nothing transcribed. Not an error to toast, not silence either — a short, gentle
     * "say that again" so the app never feels dead. Spoken + captioned, but kept out of the transcript
     * and history (it is not a real turn). A barge-in (speakGen bump) silences a stale prompt.
     */
    async reprompt(text) {
      const t = String(text || 'Eshitolmadim, yana bir marta ayting.').trim();
      if (!this.active) return;
      if (this.c.settings().showCaptions) this.c.caption('ai', t, false);
      const gen = this.speakGen;
      try {
        const r = await this.c.api.tts.speak(t, 'uz');
        if (r && r.ok && this.active && gen === this.speakGen) await this.c.player.playMp3(bufferFromB64(r.mp3Base64 || r.wavBase64));
      } catch (_) {}
    }
    /** A failed turn: a money or key problem ends the session with its cause; anything else is a toast. */
    fail(error) {
      const why = explainGemini(error);
      if (why && why.kind !== 'quota' && this.c.onAccountProblem) { this.c.onAccountProblem(why, error); return; }
      this.c.toast(error || 'Xatolik', 'err');
    }
    async sendTypedText(text) {
      const t = String(text || '').trim();
      if (!t || !this.active) return false;
      if (this.busy) {
        // Band paytda yozilgan buyruq ham yo'qolmaydi — navbatga olinadi.
        this.q.push({ text: t, at: Date.now() });
        if (this.q.length > 2) {
          const drop = this.q.shift();
          this.c.toast(`Navbat to‘la — eski gap tushib qoldi${drop.text ? `: “${drop.text.slice(0, 40)}”` : ''}`, 'err');
        } else this.c.toast('Navbatga oldim — joriy ish tugagach bajaraman', 'ok');
        return true;
      }
      this.speakGen++; this.c.player.stop();
      this.c.pushTranscript('user', t);
      this.history.push({ role: 'user', text: t });
      if (this.c.settings().showCaptions) this.c.caption('user', t, false);
      this.busy = true; this.c.setOrb('thinking'); this.c.setStatus('O‘ylayapti…');
      try {
        const r = await this.brain(null, this.history.slice(0, -1), t);
        if (!this.active) return true;
        if (!r.ok) { this.fail(r.error); return true; }
        const bye = this.o.autoEnd && isFarewell(t);
        await this.speak(r.reply, r.lang);
        if (bye && this.active && this.c.onFarewell) this.c.onFarewell();
      } catch (e) { this.c.toast(e.message, 'err'); }
      finally { this.busy = false; if (this.active && !this.recording) { this.c.setOrb('listening'); this.idleStatus(); } this._drain(); }
      return true;
    }
    /**
     * The agent's one-line note mid-task ("Premiere ochilyapti"). Spoken, captioned, but not
     * part of the transcript or history — it is not a reply.
     */
    sayProgress(text) {
      const t = String(text || '').trim();
      if (!t || !this.active) return;
      if (this.c.settings().showCaptions) this.c.caption('ai', t, false);
      const lang = detectLang(t, 'uz');
      const gen = this.speakGen;              // a barge-in bumps this; a stale note then stays silent
      const prev = this.note || Promise.resolve();
      // Chain each note after the one before it — two notes firing together used to play on top
      // of each other, a garbled double voice. Now the running commentary is spoken in order.
      this.note = (async () => {
        try { await prev; } catch (_) {}
        if (!this.active || gen !== this.speakGen) return;
        try {
          const r = await this.c.api.tts.speak(t, lang);
          if (r && r.ok && this.active && gen === this.speakGen) await this.c.player.playMp3(bufferFromB64(r.mp3Base64 || r.wavBase64));
        } catch (_) {}
      })();
    }
    async speak(text, lang) {
      if (!text) return;
      this.c.pushTranscript('ai', text);
      this.history.push({ role: 'model', text });
      if (this.c.settings().showCaptions) this.c.caption('ai', text, false);
      // Speak the first chunk as soon as it is ready and synthesise the next while it plays:
      // the wait is one sentence, not the whole answer.
      const chunks = speakChunks(text);
      // 1.47.2: javob savol bilan tugasa (yoki tasdiq so'ralsa) gate 15 s "javob kutilmoqda"
      // holatiga o'tadi — "qil"/"ha" kabi bitta so'z eshitilsin. Oyna javob AYTILIB BO'LGANDAN
      // keyin ham ochiq turishi uchun uzunligiga qarab uzaytiriladi.
      try { if (ASKS_RE.test(String(text).trim()) && this.c.expectAnswer) this.c.expectAnswer(15000 + Math.min(20000, String(text).length * 60)); } catch (_) {}
      this.c.setStatus('Ovoz tayyorlanmoqda…');
      const gen = this.speakGen;                    // this turn's speech; barge-in/typed/close bumps it, so the loop below bails
      const ask = (part) => this.c.api.tts.speak(part, lang).catch(e => ({ ok: false, error: e.message }));
      let pending = ask(chunks[0]);
      if (this.note) { await this.note; this.note = null; }   // let a progress note finish first
      if (gen !== this.speakGen) return;            // cut off while the note was finishing
      for (let i = 0; i < chunks.length; i++) {
        const t = await pending;
        if (!this.active || gen !== this.speakGen) return;
        pending = i + 1 < chunks.length ? ask(chunks[i + 1]) : null;
        if (!t.ok) { if (i === 0) this.c.toast('Ovoz xatosi: ' + (t.error || ''), 'err'); continue; }
        if (i === 0) { this.c.setOrb('speaking'); this.c.setStatus('Gapiryapti…'); }
        await this.c.player.playMp3(bufferFromB64(t.mp3Base64 || t.wavBase64));
        if (!this.active || gen !== this.speakGen) return;
      }
    }
    get speakingPending() { return false; }
    close() { this.active = false; this.recording = false; this.busy = false; this.speakGen++; this.rec = []; this.pre = []; this.q = []; }
  }

  const exported = { ASKS_RE, LiveSession, BackupSession, b64FromBuffer, bufferFromB64, encodeWav, boostPcm16, pcmStats, gainFor, AutoGain, FOREIGN_SCRIPT, detectLang, splitSentences, speakChunks, isFarewell, isStopPhrase, explainGemini, LIVE_URL };
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
  else root.HamdardEngines = exported;
})(typeof window !== 'undefined' ? window : globalThis);
