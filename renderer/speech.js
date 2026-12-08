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
    constructor({ hangMs = 800, onsetFrames = 2, maxSpeechMs = 45000, floor = 0.005, minLoud = 0.008, noiseMult = 2.4,
                  allowSoft = true, bandMin = 0.35, zcrMin = 220, zcrMax = 7000, autoSens = true,
                  warmFrames = 15, onSens = null } = {}) {
      this.hangMs = hangMs;
      this.onsetFrames = onsetFrames;
      this.maxSpeechMs = maxSpeechMs;
      this.noise = floor;         // adaptive noise floor (rms)
      this.minFloor = floor;
      // Sezgirlik: yaqin ovozni uzoq (yon-atrofdagi) ovozdan ajratish uchun balandlik chegarasi.
      // minLoud — mutlaq quyi chegara; noiseMult — xona shovqinidan necha baravar baland bo‘lsin.
      this.minLoud = minLoud;
      this.noiseMult = noiseMult;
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
    }

    /** Hozirgi balandlik chegarasi (xona shovqini + o'z-o'zini sozlash hisobga olingan). */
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
      if (this.noise > this.minFloor * 2.5) return false;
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
      if (this.warm > 0) this.warm--;
      const hard = this.looksVoiced(f);
      const voiced = hard || this.softVoiced(f);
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
          if (++this.near >= 6) {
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
        if (this.hardRun >= this.onsetFrames || this.voicedRun >= this.onsetFrames + 2) {
          this.speaking = true; started = true;
          this.near = 0;
          this.speechMs = this.voicedRun * ms; this.quietMs = 0;
          this.speechRms = rms * this.voicedRun; this.speechFrames = this.voicedRun;
        } else if (forceOpen) {
          this.speaking = true; started = true;
          this.speechMs = ms; this.quietMs = 0;
          this.speechRms = rms; this.speechFrames = 1;
        }
      } else {
        this.speechMs += ms;
        this.speechRms += rms; this.speechFrames++;
        if (voiced) this.quietMs = 0;
        else this.quietMs += ms;
        if (this.quietMs >= this.hangMs) {
          // Juda qisqa bo'lak (250 ms dan kam gap) — ko'pincha shovqin portlashi. Ketma-ket
          // uchtasi kelsa, o'z-o'zini sozlash ortga qaytadi.
          if (this.speechMs - this.quietMs <= 250) {
            if (++this.shortRun >= 3) this._sens(1.4, 'qisqa shovqin bo‘laklari');
          } else this.shortRun = 0;
          this._end(); ended = true;
        } else if (this.speechMs >= this.maxSpeechMs) {
          // Held open far longer than anyone talks without a pause: that was the room, not
          // him. Learn its level so the same sound cannot reopen the gate.
          this.noise = Math.max(this.noise, this.speechRms / Math.max(1, this.speechFrames));
          this._end(); ended = true;
        }
      }
      return { speaking: this.speaking, started, ended, voiced };
    }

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

  const exported = { SpeechGate };
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
  else root.HamdardSpeech = exported;
})(typeof window !== 'undefined' ? window : globalThis);
