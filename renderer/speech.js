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
    constructor({ hangMs = 700, onsetFrames = 2, maxSpeechMs = 45000, floor = 0.006, minLoud = 0.012, noiseMult = 3, allowSoft = true } = {}) {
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

    /** Does one frame look like a human voice, given the current room? */
    looksVoiced({ rms = 0, band = 0, zcr = 0 }) {
      const loudEnough = rms > Math.max(this.minLoud, this.noise * this.noiseMult);
      // Speech keeps most of its energy in the voice band; flat noise does not.
      const voiceShaped = band >= 0.45;
      // Zero crossings per second. Voiced speech sits around 1–3 k, fricatives up to ~5 k;
      // hiss is far above that, mains hum far below.
      const zcrOk = zcr >= 300 && zcr <= 6000;
      return loudEnough && voiceShaped && zcrOk;
    }

    /** Past, lekin shakli aniq ovozmi? Faqat JIM xonada ishlaydi (noise tagi pastligida):
        balandlik sharti yumshoq (xonadan 2 barobar), buning evaziga shakl sharti qattiqroq
        va ochilish uchun ko'proq ketma-ket kadr kerak (push ichida). */
    softVoiced({ rms = 0, band = 0, zcr = 0 }) {
      if (!this.allowSoft) return false;
      // minLoud ataylab ko'tarilgan rejimlarda (mashina 0.045, ofis 0.020, qattiq 0.030)
      // yumshoq yo'l yo'q: u yerda radio/yon odam ovozi aynan past ovoz bo'lib keladi.
      if (this.minLoud > 0.015) return false;
      if (this.noise > this.minFloor * 1.8) return false;
      const loudEnough = rms > Math.max(this.minFloor * 1.5, this.noise * 2);
      return loudEnough && band >= 0.5 && zcr >= 300 && zcr <= 5000;
    }

    /**
     * Feed one frame. Returns { speaking, started, ended, voiced }.
     * @param {{rms:number, band:number, zcr:number}} f
     * @param {number} ms  frame length in ms (100 by default)
     */
    push(f, ms = 100) {
      this.frames++;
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

      if (!this.speaking) {
        this.voicedRun = voiced ? this.voicedRun + 1 : 0;
        this.hardRun = hard ? this.hardRun + 1 : 0;
        // Baland ovoz odatdagidek 2 kadrda ochadi; faqat yumshoq (past) ovoz 2 kadr KO'PROQ
        // kutadi — tasodifiy shitirlash ochib yubormasin.
        if (this.hardRun >= this.onsetFrames || this.voicedRun >= this.onsetFrames + 2) {
          this.speaking = true; started = true;
          this.speechMs = this.voicedRun * ms; this.quietMs = 0;
          this.speechRms = rms * this.voicedRun; this.speechFrames = this.voicedRun;
        }
      } else {
        this.speechMs += ms;
        this.speechRms += rms; this.speechFrames++;
        if (voiced) this.quietMs = 0;
        else this.quietMs += ms;
        if (this.quietMs >= this.hangMs) {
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

    reset() { this._end(); }
  }

  const exported = { SpeechGate };
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
  else root.HamdardSpeech = exported;
})(typeof window !== 'undefined' ? window : globalThis);
