// Captures mic audio as 16-bit PCM chunks (~100 ms) and measures, per chunk, the things
// that tell a human voice from background noise.
//
// Loudness alone cannot do that: a fan, traffic or a clattering keyboard is as loud as
// speech, so an RMS threshold either hears everything (and never finds the pause that ends
// his turn) or hears nothing. Three cheap measurements separate them well enough:
//
//   rms        how loud
//   band       share of the energy inside the voice band (roughly 250–3500 Hz). Speech
//              lives there; broadband noise spreads evenly, hum sits below it.
//   zcr        zero crossings per second (so the number means the same at 16 kHz and 48 kHz).
//              Voiced speech crosses zero at a modest, varying rate; hiss crosses constantly,
//              hum hardly at all.
//
// The decision itself (is he speaking?) is made on the main thread, where the noise floor
// and the on/off hysteresis live — see SpeechGate in speech.js.
class PCMCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunks = [];
    this.length = 0;
    this.sumSq = 0;
    this.bandSq = 0;
    this.crossings = 0;
    this.prev = 0;
    this.target = Math.round(sampleRate * 0.1); // 100 ms
    // One-pole high-pass (~250 Hz) and low-pass (~3500 Hz), cascaded = the voice band.
    const rc = (f) => 1 / (2 * Math.PI * f);
    const dt = 1 / sampleRate;
    this.aHp = rc(250) / (rc(250) + dt);
    this.aLp = dt / (rc(3500) + dt);
    this.hpY = 0; this.hpX = 0; this.lpY = 0;
    this.port.onmessage = (e) => { if (e.data && e.data.target) this.target = e.data.target; };
  }
  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const ch = input[0];
    const out = new Int16Array(ch.length);
    for (let i = 0; i < ch.length; i++) {
      const s = Math.max(-1, Math.min(1, ch[i]));
      this.sumSq += s * s;
      // voice band
      const hp = this.aHp * (this.hpY + s - this.hpX);
      this.hpX = s; this.hpY = hp;
      this.lpY = this.lpY + this.aLp * (hp - this.lpY);
      this.bandSq += this.lpY * this.lpY;
      // zero crossings on the band-passed signal: DC offset and hum cannot fake them, and
      // high-frequency room hiss cannot inflate them at 44.1/48 kHz.
      if ((this.lpY >= 0) !== (this.prev >= 0)) this.crossings++;
      this.prev = this.lpY;
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    this.chunks.push(out);
    this.length += out.length;
    if (this.length >= this.target) {
      const merged = new Int16Array(this.length);
      let o = 0;
      for (const c of this.chunks) { merged.set(c, o); o += c.length; }
      const rms = Math.sqrt(this.sumSq / this.length);
      const band = this.sumSq > 0 ? Math.min(1, this.bandSq / this.sumSq) : 0;
      const zcr = this.crossings * sampleRate / this.length;
      const ms = this.length * 1000 / sampleRate;   // frames are ~104 ms at 16 kHz, not exactly 100
      this.port.postMessage({ pcm: merged.buffer, rms, band, zcr, ms }, [merged.buffer]);
      this.chunks = []; this.length = 0; this.sumSq = 0; this.bandSq = 0; this.crossings = 0;
    }
    return true;
  }
}
registerProcessor('pcm-capture', PCMCaptureProcessor);
