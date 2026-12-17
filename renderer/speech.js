/* AI Suhbat — is he speaking, or is that the room?
   Pure logic over the per-chunk measurements the worklet sends (rms, band, zcr), so it can be
   unit-tested in Node. One instance per microphone session. */
(function (root) {
  'use strict';

  /**
   * Turns a stream of 100 ms frames into a steady "speaking" state.
   *
   * Three things make it hold up in a noisy room where a plain loudness threshold did not:
   *   - The noise floor adapts. It follows the room when he is quiet, so a louder room just
   *     raises the bar instead of pinning the gate open.
   *   - Loudness is necessary but not sufficient: a frame also has to look like voice (energy
   *     concentrated in the voice band, a plausible zero-crossing rate).
   *   - Hysteresis. Speech starts after two voiced frames in a row and ends only after a run
   *     of quiet ones, so a dropped syllable does not cut a sentence and one bang does not
   *     start one.
   *
   * And one safety net: nobody talks for 45 s without a pause. A "speech" segment that long
   * is a fan or traffic that happens to look voice-shaped, so its level is learned as the
   * room and the gate shuts until something clearly louder than it comes along.
   */
  class SpeechGate {
    constructor({ hangMs = 800, onsetFrames = 2, maxSpeechMs = 45000, floor = 0.005, minLoud = 0.008, noiseMult = 2.4, minFloor = 0.0015,
                  allowSoft = true, bandMin = 0.35, zcrMin = 220, zcrMax = 7000, autoSens = true,
                  warmFrames = 15, onSens = null, nearOpen = null } = {}) {
      this.hangMs = hangMs;
      this.onsetFrames = onsetFrames;
      this.maxSpeechMs = maxSpeechMs;
      this.noise = floor;         // adaptive noise floor (rms)
      this.minFloor = floor;
      // Sezgirlik: yaqin ovozni uzoq (yon-atrofdagi) ovozdan ajratish uchun balandlik chegarasi.
      // minLoud — mutlaq quyi chegara; noiseMult — xona shovqinidan necha baravar baland bo‘lsin.
      this.minLoud = minLoud;
      this.noiseMult = noiseMult;
      // Eng past MUTLAQ chegara: `relax()` shu yergacha pasaytiradi — 1.20.0: egasi videoda
      // yana “baqirishimga to'g'ri kelyapti” dedi, ya'ni OGOHLANTIRISH yetarli emas, gate
      // O'ZI yon berishi kerak. DIQQAT: `minFloor` nomi allaqachon SHOVQIN tagi uchun
      // ishlatilgan (yuqorida) — shuning uchun bu alohida nom, aks holda yumshoq yo'l buziladi.
      this.hardFloor = Math.max(0.0008, Math.min(minFloor, minLoud));
      this.relaxed = 0;
      // Yumshoq yo'l: JIM xonada past ovoz minLoud'ga yetmaydi, lekin shakli aniq ovoz.
      // strict rejimda o'chiq (u ataylab faqat baland, yaqin ovozni oladi).
      this.allowSoft = allowSoft;
      // Shakl chegaralari: uzoqdagi mikrofon (noutbukning o'zi, telefon stolda) ovozning
      // yuqori qismini yo'qotadi — band nisbati pasayadi. 0.45 juda qattiq edi: egasi
      // baqirmasa kadr "ovoz emas" deb rad etilardi. (1.16.2)
      this.bandMin = bandMin;
      this.zcrMin = zcrMin;
      this.zcrMax = zcrMax;
      // O'z-o'zini sozlash: shakli ovozga o'xshagan, lekin chegaradan SAL past kadrlar
      // yig'ilib qolsa (odam gapiryapti, biz eshitmayapmiz) — chegarani o'zi pasaytiradi.
      // Teskarisi ham bor: juda qisqa (shovqin) bo'laklar ketsa — qaytib ko'tariladi.
      this.autoSens = autoSens !== false;
      this.onSens = typeof onSens === 'function' ? onSens : null;
      this.sens = 1;            // minLoud ga ko'paytirgich: 1 → 0.3 gacha pasayadi
      // ILIQLANISH (1.16.4): mikrofon ochilgandan keyingi ~1.5 s da brauzerning shovqin
      // bo'g'uvchisi va auto-gain'i hali sozlanmagan — ovoz ATAYLAB past keladi, ya'ni
      // egasining BIRINCHI gapi chegaradan o'tmaydi. Shu vaqt uchun chegara pasaytiriladi.
      // Qattiq rejimda (autoSens o'chiq — egasi ataylab "faqat baland, yaqin ovoz" degan)
      // iliqlanish ham yo'q: u yerda chegarani 1.5 s ga bo'lsa ham pasaytirish yondagi
      // odam ovozini kiritib yuborardi.
      this.warm = this.autoSens ? warmFrames : 0;
      // TEZ GAPIRGANDA (1.16.8): "sal yetmadi" kadrlar 600 ms yig'ilguncha kutish uzun edi —
      // tez aytilgan "Telegramni och" BUTUNLAY shu oyna ichiga sig'ardi va gate umuman
      // ochilmasdan gap tugardi. Endi 300 ms yetadi.
      // Qattiq/mashina rejimida (allowSoft o'chiq) eski 600 ms qoladi: u yerda past
      // ovoz ko'pincha RADIO yoki yondagi odam — tez pasaytirish ularni ichkariga
      // qo'yib yuborardi.
      this.nearOpen = Number.isFinite(nearOpen) ? nearOpen : (this.allowSoft ? 3 : 6);
      this.near = 0;            // "sal yetmadi" kadrlar soni
      this.shortRun = 0;        // ketma-ket juda qisqa bo'laklar
      this.speaking = false;
      this.voicedRun = 0;
      this.hardRun = 0;
      this.quietMs = 0;
      this.speechMs = 0;
      this.speechRms = 0;         // sum of rms over the current segment, for the safety net
      this.speechFrames = 0;
      this.frames = 0;
      this.lastVoiced = false;
      // ESHITISH STATISTIKASI (1.29.0): ilova o'z qulog'ini O'ZI tahlil qilib aytishi uchun.
      // Hech narsani boshqarmaydi — faqat sanaydi; report() o'zbekcha tashxis beradi.
      this.stat = { opens: 0, forced: 0, segs: 0, shortSegs: 0, voicedFrames: 0, sumRms: 0 };
    }

    /**
     * Eshitish hisoboti: o'lchovlar + o'zbekcha tashxis. Egasi "meni eshitmayapsan" desa
     * ilova taxmin emas, SHU raqamlarga tayanib javob beradi.
     */
    report() {
      const st = this.stat;
      const voicedPct = this.frames ? Math.round((st.voicedFrames * 1000) / this.frames) / 10 : 0;
      const avgRms = this.frames ? st.sumRms / this.frames : 0;
      const d = [];
      if (this.frames < 50) d.push("hali kam o'lchov (5 soniyadan kam) — xulosa chiqarishga erta");
      else {
        if (st.opens === 0 && voicedPct < 2) d.push("mikrofondan ovoz deyarli kelmayapti — macOS kirish darajasi pastligi yoki ruxsat masalasi bo'lishi mumkin");
        if (st.opens > 0 && st.forced / st.opens > 0.4) d.push("ovozning ko'p qismi chegara ostida kelyapti (gate majburan ochilyapti) — sezgirlikni «sezgir»ga qo'yish foyda beradi");
        if (st.segs >= 3 && st.shortSegs / st.segs > 0.5) d.push("qisqa shovqin bo'laklari ko'p — xona shovqinli yoki mikrofon shitirlayapti");
        if (this.relaxed >= 3) d.push("chegara 3 marta pasaytirildi va boshqa joy yo'q — mikrofon darajasi juda past, Sozlamalar > Mikrofonni sinash kerak");
        if (!d.length) d.push("eshitish me'yorida ko'rinadi");
      }
      return {
        frames: this.frames, voiced_pct: voicedPct, opens: st.opens, forced_opens: st.forced,
        segments: st.segs, short_segments: st.shortSegs, relaxed: this.relaxed,
        sens: Math.round(this.sens * 100) / 100, noise: Math.round(this.noise * 10000) / 10000,
        minLoud: Math.round(this.minLoud * 10000) / 10000, thresh: Math.round(this.thresh() * 10000) / 10000,
        avg_rms: Math.round(avgRms * 10000) / 10000,
        diagnosis: d.join('; '),
      };
    }

    /** Hozirgi balandlik chegarasi (xona shovqini + o'z-o'zini sozlash hisobga olingan). */
    /**
     * “Ovoz kelyapti, lekin gap deb tanilmadi” — chegarani O'ZIMIZ pasaytiramiz.
     * Ko'pi bilan 3 marta: har marta mutlaq chegara yarmiga, shovqin ko'paytirgichi
     * 0.75 ga. Shundan keyin pasaytirish shovqinni “gap” qilib qo'yadi.
     * @returns {object|null} o'zgargan qiymatlar, yoki null (boshqa joy yo'q)
     */
    relax(why = '') {
      if (this.relaxed >= 3) return null;
      const before = this.minLoud;
      this.minLoud = Math.max(this.hardFloor, this.minLoud * 0.5);
      this.noiseMult = Math.max(1.5, this.noiseMult * 0.75);
      if (this.minLoud === before && this.noiseMult <= 1.5) return null;
      this.relaxed++;
      const r = { sens: this.sens, minLoud: this.minLoud, noiseMult: this.noiseMult, thresh: this.thresh(), relaxed: this.relaxed, why: why || 'eshitilmadi' };
      if (this.onSens) { try { this.onSens(r); } catch (_) {} }
      return r;
    }
    thresh() {
      const mult = Math.max(1.8, this.noiseMult * this.sens);
      const warm = this.warm > 0 ? 0.6 : 1;   // ilk 1.5 s: mikrofon hali "iliqlanmagan"
      return Math.max(this.minLoud * this.sens * warm, this.noise * mult * warm);
    }

    /** Shakli ovozga o'xshaydimi (balandligidan qat'i nazar)? */
    voiceShaped({ band = 0, zcr = 0 }) {
      // Speech keeps most of its energy in the voice band; flat noise does not.
      // Zero crossings per second. Voiced speech sits around 1–3 k, fricatives up to ~5 k;
      // hiss is far above that, mains hum far below.
      return band >= this.bandMin && zcr >= this.zcrMin && zcr <= this.zcrMax;
    }

    /** Does one frame look like a human voice, given the current room? */
    looksVoiced(f) {
      return (f.rms || 0) > this.thresh() && this.voiceShaped(f);
    }

    /** Past, lekin shakli aniq ovozmi? Faqat JIM xonada ishlaydi (noise tagi pastligida):
        balandlik sharti yumshoq (xonadan 2 barobar), buning evaziga shakl sharti qattiqroq
        va ochilish uchun ko'proq ketma-ket kadr kerak (push ichida). */
    softVoiced({ rms = 0, band = 0, zcr = 0 }) {
      if (!this.allowSoft) return false;
      // minLoud ataylab ko'tarilgan rejimlarda (mashina 0.045, ofis 0.020, qattiq 0.030)
      // yumshoq yo'l yo'q: u yerda radio/yon odam ovozi aynan past ovoz bo'lib keladi.
      if (this.minLoud > 0.02) return false;
      // 2.5 → 3 (past ovoz): egasi “past ovozni ham tushunsin” dedi. Deyarli mutlaq jim
      // xona kam uchraydi (ventilyator, ko‘cha shovqini bor); 3× bilan biroz shovqinli
      // xonada ham past, shakli aniq ovoz o‘tadi. Shovqinli xonada (noise ≫ floor) baribir
      // o‘chadi — shakl sharti (band/zcr) va `loudEnough` himoya bo‘lib qoladi.
      if (this.noise > this.minFloor * 3) return false;
      const loudEnough = rms > Math.max(this.minFloor * 1.3, this.noise * 1.8);
      return loudEnough && band >= this.bandMin + 0.05 && zcr >= this.zcrMin && zcr <= 5500;
    }

    /**
     * Feed one frame. Returns { speaking, started, ended, voiced }.
     * @param {{rms:number, band:number, zcr:number}} f
     * @param {number} ms  frame length in ms (100 by default)
     */
    push(f, ms = 100) {
      this.frames++;
      this.stat.sumRms += (f.rms || 0);
      if (this.warm > 0) this.warm--;
      const hard = this.looksVoiced(f);
      const voiced = hard || this.softVoiced(f);
      if (voiced) this.stat.voicedFrames++;
      this.lastVoiced = voiced;
      let started = false, ended = false;
      const rms = f.rms || 0;

      if (!voiced) {
        // Track the room only from frames that are not speech. Fall fast when it gets
        // quieter, rise slowly when it gets louder, so a shout cannot teach it "loud is normal".
        const r = Math.max(this.minFloor, rms);
        this.noise = r < this.noise ? this.noise * 0.8 + r * 0.2 : this.noise * 0.97 + r * 0.03;
      }

      let forceOpen = false;
      if (!this.speaking) {
        // "Sal yetmadi": shakli ovoz, lekin balandligi chegaradan pastroq. Odam gapiryapti,
        // biz eshitmayapmiz — shunday kadrlar yig'ilsa chegarani o'zi pasaytiradi.
        // `rms > noise * 1.3` sharti muhim: 45 s xavfsizlik kesimidan keyin xonaning
        // o'zi shu darajada o'rganilgan bo'ladi — o'sha tovush gate'ni qayta ochmasin.
        if (!voiced && this.voiceShaped(f) && rms > this.thresh() * 0.35 && rms > this.noise * 1.3) {
          if (++this.near >= this.nearOpen) {
            this._sens(0.7, 'past ovoz eshitilmay qoldi');
            // 1.16.5 — chegarani pasaytirish KELGUSI gap uchun foyda qiladi, bu gap esa
            // shu payt ketyapti. 600 ms davomida shakli ovoz keldi: odam ALLAQACHON
            // gapiryapti. Kutmaymiz — gate'ni shu yerda ochamiz, aks holda butun gap
            // ("Meni eshityapsanmi?") serverga umuman bormaydi. Dvigateldagi 800 ms
            // zaxira tufayli gapning boshi ham yo'qolmaydi.
            // Qattiq/mashina rejimida (allowSoft: false) bu yo'l yopiq — u yerda past
            // ovoz ko'pincha radio yoki yondagi odam bo'ladi.
            if (this.allowSoft) forceOpen = true;
          }
        } else if (!voiced && this.near > 0) {
          // Jim kadr — hisob so'niydi: bitta-yarim kadr emas, GAP (ketma-ket kadrlar)
          // sezgirlikni o'zgartirsin.
          this.near--;
        }
        this.voicedRun = voiced ? this.voicedRun + 1 : 0;
        this.hardRun = hard ? this.hardRun + 1 : 0;
        // Baland ovoz odatdagidek 2 kadrda ochadi; faqat yumshoq (past) ovoz 2 kadr KO'PROQ
        // kutadi — tasodifiy shitirlash ochib yubormasin.
        // 1.47.2 — JAVOB KUTILMOQDA: ilova savol bergan (“Qilaymi?”) — egasining javobi
        // ko'pincha BITTA qisqa so'z (“qil”, “ha”, “mayli”), 250 ms atrofida; unda 2 ta
        // ketma-ket baland kadr chiqmaydi va gate umuman ochilmasdi. Oyna ichida 1 kadr yetadi.
        const need = this.answerWindow() ? 1 : this.onsetFrames;
        // 1.51.0 — barge-in: ilova gapirayotganda egasi gapirsa, BIRINCHI aniq baland kadrdayoq
        // ochiladi (ilgari 2 kadr = ~200 ms ko'proq kutardi). Faqat `hard` (baland + ovoz shakli)
        // kadr hisoblanadi — yumshoq yo'l (voicedRun) o'zgarmadi, shuning uchun aks-sado kamroq xavf.
        const fast = !!this.fastOpen && this.hardRun >= 1;
        if (fast || this.hardRun >= need || this.voicedRun >= need + (this.answerWindow() ? 1 : 2)) {
          this.speaking = true; started = true;
          this.stat.opens++;
          this.near = 0;
          this.speechMs = this.voicedRun * ms; this.quietMs = 0;
          this.speechRms = rms * this.voicedRun; this.speechFrames = this.voicedRun;
        } else if (forceOpen) {
          this.speaking = true; started = true;
          this.stat.opens++; this.stat.forced++;
          this.speechMs = ms; this.quietMs = 0;
          this.speechRms = rms; this.speechFrames = 1;
        }
      } else {
        this.speechMs += ms;
        this.speechRms += rms; this.speechFrames++;
        // ULANGAN NUTQ (1.16.8): tez gapirilganda so'zlar orasidagi portlovchi undoshlar
        // ([t], [k], [p]) va qisqartirilgan unlilar chegaradan PAST kadr beradi — gap
        // o'rtasida gate yopilib, serverga jimlik ketardi va gap ikkiga bo'linardi
        // ("Telegramni och" → "Tele" + "och"). Gap BOSHLANGANDAN keyin shart yumshaydi:
        // shakli ovoz bo'lib, xonadan sezilarli baland kadr — hali ham GAP.
        const holding = voiced
          || (this.voiceShaped(f) && rms > Math.max(this.noise * 1.2, this.minFloor));
        if (holding) this.quietMs = 0;
        else this.quietMs += ms;
        if (this.quietMs >= this.hangMs) {
          // Juda qisqa bo'lak (250 ms dan kam gap) — ko'pincha shovqin portlashi. Ketma-ket
          // uchtasi kelsa, o'z-o'zini sozlash ortga qaytadi.
          this.stat.segs++;
          if (this.speechMs - this.quietMs <= 250) {
            this.stat.shortSegs++;
            // Javob oynasida qisqa bo'lak shovqin emas, javob — chegarani qattiqlashtirmaymiz.
            if (!this.answerWindow() && ++this.shortRun >= 3) this._sens(1.4, 'qisqa shovqin bo‘laklari');
          } else this.shortRun = 0;
          this._end(); ended = true;
        } else if (this.speechMs >= this.maxSpeechMs) {
          // Held open far longer than anyone talks without a pause: that was the room, not
          // him. Learn its level so the same sound cannot reopen the gate.
          this.noise = Math.max(this.noise, this.speechRms / Math.max(1, this.speechFrames));
          this.stat.segs++;
          this._end(); ended = true;
        }
      }
      return { speaking: this.speaking, started, ended, voiced };
    }

    /** Ilova savol berdi: keyingi `ms` ichida bitta qisqa so'z ham gate'ni ochsin (1.47.2). */
    expectAnswer(ms = 15000) { this.answerUntil = Date.now() + ms; }
    answerWindow() { return !!this.answerUntil && Date.now() < this.answerUntil; }

    _end() {
      this.speaking = false;
      this.voicedRun = 0; this.hardRun = 0; this.quietMs = 0; this.speechMs = 0;
      this.speechRms = 0; this.speechFrames = 0;
    }

    /** Chegarani o'zi sozlaydi (k < 1 — sezgirroq, k > 1 — qattiqroq). */
    _sens(k, why) {
      this.near = 0; this.shortRun = 0;
      if (!this.autoSens) return;
      const before = this.sens;
      this.sens = Math.min(1, Math.max(0.3, this.sens * k));
      if (this.sens !== before && this.onSens) {
        try { this.onSens({ sens: this.sens, thresh: this.thresh(), why: why || '' }); } catch (_) {}
      }
    }

    reset() { this._end(); this.near = 0; this.shortRun = 0; }

    /** Mikrofon qayta ochildi — iliqlanish davri yangidan boshlanadi. */
    warmUp(frames) { this.warm = Number.isFinite(frames) ? frames : 15; }
  }

  /**
   * KIRISH DARAJASINI TENGLASHTIRISH (1.16.7) — "baqirishga to'g'ri kelyapti" ning ASL sababi.
   *
   * Gate'ning chegarasi MUTLAQ raqamga tayanadi (`minLoud`, rms 0.008). Lekin rms — bu
   * mikrofondan KELGAN signal, odamning ovozi emas. MacBook'ning o'z mikrofoni, macOS
   * kirish darajasi 30 % da, odam ekrandan yarim metr narida — o'sha aynan ovoz rms 0.003
   * bo'lib keladi. U holda chegaradan o'tishning yagona yo'li — BAQIRISH. Chegarani yana
   * pasaytirish esa yechim emas: boshqa Mac'da yoki quloqchin bilan o'sha raqam shovqinni
   * ichkariga qo'yib yuboradi.
   *
   * To'g'ri yechimi: chegarani emas, SIGNALNI tenglashtirish. Bu sinf oxirgi ~20 soniyadagi
   * eng baland kadrni kuzatadi (so'nuvchi cho'qqi) va signalni nishonga ko'taradigan
   * koeffitsiyent beradi. Shundan keyin gate ham, modelga ketadigan yozuv ham HAR DOIM bir
   * xil darajadagi ovozni ko'radi — mikrofon qanday bo'lishidan qat'i nazar.
   *
   * Shovqin ham birga ko'tariladi, ya'ni gate'ning NISBIY qismi (`noise * mult`) va shakl
   * sharti (`band`, `zcr`) o'zgarishsiz qoladi — himoya yo'qolmaydi, faqat mutlaq chegara
   * endi "mikrofon qanchalik baland ulangan" degan tasodifga bog'liq emas.
   */
  class InputLevel {
    /**
     * @param {object} o
     * @param {number} [o.target]   nishon: tenglashtirilgandan keyingi gap cho'qqisi (rms)
     * @param {number} [o.max]      eng katta koeffitsiyent (shovqinni osmonga ko'tarmaslik uchun)
     * @param {number} [o.decayMs]  cho'qqining yarimlanish vaqti
     */
    constructor({ target = 0.08, max = 12, decayMs = 20000, enabled = true } = {}) {
      this.target = target;
      this.max = max;
      this.enabled = enabled !== false;
      // 100 ms kadr uchun so'nish koeffitsiyenti: decayMs da yarmiga tushsin.
      this.decay = Math.pow(0.5, 100 / Math.max(1000, decayMs));
      this.peak = 0;
      this.g = 1;          // silliq (joriy) koeffitsiyent
      this.frames = 0;
    }
    /** Bitta kadr: xom rms beriladi, qo'llaniladigan koeffitsiyent qaytadi. */
    frame(rms) {
      const r = Number.isFinite(rms) ? Math.max(0, rms) : 0;
      this.frames++;
      this.peak = Math.max(r, this.peak * this.decay);
      if (!this.enabled) { this.g = 1; return 1; }
      // Cho'qqi hali o'lchanmagan (ilk kadrlar) — tegmaymiz, aks holda jimlikda 12× bo'lib ketadi.
      const want = this.peak > 1e-5 ? Math.min(this.max, Math.max(1, this.target / this.peak)) : 1;
      // Tez ko'tariladi (odam gapira boshladi — kechikmaylik), sekin tushadi.
      const k = want > this.g ? 0.25 : 0.05;
      this.g += (want - this.g) * k;
      if (this.g < 1) this.g = 1;
      return this.g;
    }
    /** Mikrofon qayta ochildi / qurilma almashdi — o'lchov yangidan. */
    reset() { this.peak = 0; this.g = 1; this.frames = 0; }
  }

  /**
   * Int16 kadrni koeffitsiyentga ko'paytiradi. Cho'qqi 0.95 dan oshmaydi: kesilgan
   * (clipping) ovozni Gemini yomon eshitadi — "kuchaytirdik" deb buzib qo'ymaymiz.
   * @param {ArrayBuffer} buf
   * @param {number} gain
   * @returns {ArrayBuffer} — koeffitsiyent 1 ga teng bo'lsa AYNAN o'sha bufer
   */
  function amplify(buf, gain) {
    if (!buf || !(gain > 1.02)) return buf;
    const src = new Int16Array(buf);
    let peak = 0;
    for (let i = 0; i < src.length; i++) { const v = src[i] < 0 ? -src[i] : src[i]; if (v > peak) peak = v; }
    if (!peak) return buf;
    const limit = (0.95 * 32767) / peak;
    const g = Math.min(gain, limit);
    if (!(g > 1.02)) return buf;
    const out = new Int16Array(src.length);
    for (let i = 0; i < src.length; i++) {
      const v = Math.round(src[i] * g);
      out[i] = v > 32767 ? 32767 : v < -32768 ? -32768 : v;
    }
    return out.buffer;
  }

  const exported = { SpeechGate, InputLevel, amplify };
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
  else root.HamdardSpeech = exported;
})(typeof window !== 'undefined' ? window : globalThis);
