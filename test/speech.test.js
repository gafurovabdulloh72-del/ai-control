// Speech detection: the worklet's measurements on synthetic sound, and the gate's decisions
// on top of them. Runs the real pcm-worklet.js under a tiny AudioWorklet shim so the numbers
// the gate is tuned for are the numbers the worklet actually produces.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { SpeechGate } = require('../renderer/speech.js');

let pass = 0, fail = 0;
function check(name, cond, extra = '') {
  if (cond) { console.log('  ok   ' + name + (process.env.VERBOSE && extra ? '  [' + extra + ']' : '')); pass++; }
  else { console.log('  FAIL ' + name + (extra ? '\n       ' + extra : '')); fail++; }
}

// ---------- worklet under a shim ----------
const workletSrc = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'pcm-worklet.js'), 'utf8');
function makeProcessor(sampleRate) {
  const out = [];
  const ctx = {
    sampleRate,
    AudioWorkletProcessor: class { constructor() { this.port = { postMessage: (m) => out.push(m), onmessage: null }; } },
    registerProcessor: (name, cls) => { ctx.__cls = cls; },
    Math, Int16Array, Float32Array,
  };
  vm.runInNewContext(workletSrc, ctx);
  const p = new ctx.__cls();
  return {
    /** Feed a Float32Array of samples in 128-sample blocks, return measurements per 100 ms. */
    measure(samples) {
      out.length = 0;
      for (let i = 0; i < samples.length; i += 128) {
        p.process([[samples.subarray(i, Math.min(i + 128, samples.length))]]);
      }
      return out.map(m => ({ rms: m.rms, band: m.band, zcr: m.zcr, ms: m.ms }));
    },
  };
}

// ---------- synthetic sound ----------
let seed = 12345;
const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
function scaleTo(buf, rms) {
  let s = 0; for (const v of buf) s += v * v;
  const cur = Math.sqrt(s / buf.length) || 1;
  const k = rms / cur;
  for (let i = 0; i < buf.length; i++) buf[i] *= k;
  return buf;
}
const formant = (f) => [500, 1500, 2500].reduce((a, F) => a + Math.exp(-(((f - F) / 220) ** 2)), 0);
function voice(rate, ms, rms, f0 = 120) {
  const n = Math.round(rate * ms / 1000), out = new Float32Array(n);
  const parts = [];
  for (let k = 1; k * f0 < 4000; k++) parts.push({ f: k * f0, a: (1 / Math.sqrt(k)) * (0.25 + 3 * formant(k * f0)), ph: rand() * Math.PI * 2 });
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    let v = 0;
    for (const p of parts) v += p.a * Math.sin(2 * Math.PI * p.f * t + p.ph);
    out[i] = v * (0.75 + 0.25 * Math.sin(2 * Math.PI * 4 * t)); // syllabic envelope
  }
  return scaleTo(out, rms);
}
function white(rate, ms, rms) {
  const n = Math.round(rate * ms / 1000), out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = rand() * 2 - 1;
  return scaleTo(out, rms);
}
function hiss(rate, ms, rms) {
  const w = white(rate, ms, 1), out = new Float32Array(w.length);
  for (let i = 1; i < w.length; i++) out[i] = w[i] - w[i - 1];
  return scaleTo(out, rms);
}
function hum(rate, ms, rms) {
  const n = Math.round(rate * ms / 1000), out = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i / rate; out[i] = Math.sin(2 * Math.PI * 50 * t) + 0.4 * Math.sin(2 * Math.PI * 100 * t); }
  return scaleTo(out, rms);
}
function silence(rate, ms) { return new Float32Array(Math.round(rate * ms / 1000)); }
function mix(a, b) { const out = new Float32Array(a.length); for (let i = 0; i < a.length; i++) out[i] = a[i] + (b[i] || 0); return out; }
function concat(...bufs) {
  const n = bufs.reduce((s, b) => s + b.length, 0), out = new Float32Array(n);
  let o = 0; for (const b of bufs) { out.set(b, o); o += b.length; }
  return out;
}

const fmt = (m) => `rms=${m.rms.toFixed(3)} band=${m.band.toFixed(2)} zcr=${Math.round(m.zcr)}`;

// ---------- 1. what the worklet measures ----------
for (const rate of [16000, 48000]) {
  console.log(`\nWorklet @ ${rate} Hz`);
  const w = makeProcessor(rate);
  const gate = new SpeechGate();
  const v = w.measure(voice(rate, 100, 0.08))[0];
  check('voice: energy sits in the voice band', v.band >= 0.45, fmt(v));
  check('voice: zero-crossing rate in the speech range', v.zcr >= 300 && v.zcr <= 6000, fmt(v));
  check('voice: counts as voiced', gate.looksVoiced(v), fmt(v));
  const low = w.measure(voice(rate, 100, 0.08, 85))[0];
  check('deep voice (85 Hz) still counts as voiced', gate.looksVoiced(low), fmt(low));
  const high = w.measure(voice(rate, 100, 0.08, 220))[0];
  check('high voice (220 Hz) still counts as voiced', gate.looksVoiced(high), fmt(high));
  const wn = w.measure(white(rate, 100, 0.08))[0];
  check('white noise, as loud as speech, is not voiced', !gate.looksVoiced(wn), fmt(wn));
  const hs = w.measure(hiss(rate, 100, 0.08))[0];
  check('hiss is not voiced (crossings far too fast)', !gate.looksVoiced(hs) && hs.zcr > 6000, fmt(hs));
  const hm = w.measure(hum(rate, 100, 0.08))[0];
  check('mains hum is not voiced (crossings far too slow, below the band)', !gate.looksVoiced(hm), fmt(hm));
  const s = w.measure(silence(rate, 100))[0];
  check('silence is silent', s.rms < 1e-6 && !gate.looksVoiced(s), fmt(s));
  const vn = w.measure(mix(voice(rate, 100, 0.08), white(rate, 100, 0.025)))[0];
  check('voice over room noise (10 dB down) is still voiced', gate.looksVoiced(vn), fmt(vn));
  const quiet = w.measure(voice(rate, 100, 0.005))[0];
  check('a whisper below the floor is not voiced', !gate.looksVoiced(quiet), fmt(quiet));
  const frames = w.measure(voice(rate, 1000, 0.08));
  check('about one frame per 100 ms, each reporting its real length', frames.length >= 9 && frames.length <= 10 && frames.every(f => f.ms >= 100 && f.ms < 110),
    `frames=${frames.length} ms=${frames.map(f => f.ms.toFixed(1)).join(',')}`);
}

// ---------- 2. the gate on a stream ----------
console.log('\nGate: a sentence in a quiet room');
{
  const rate = 16000, w = makeProcessor(rate), gate = new SpeechGate();
  const stream = concat(silence(rate, 2000), voice(rate, 1500, 0.08), silence(rate, 300), voice(rate, 800, 0.08), silence(rate, 2000));
  let t = 0;
  const ev = w.measure(stream).map(f => { t += f.ms; return { ...gate.push(f, f.ms), f, t }; });
  const start = ev.find(e => e.started), end = ev.find(e => e.ended);
  check('starts within 250 ms of the first word', start && start.t >= 2000 && start.t <= 2250, 'start=' + (start && start.t));
  check('a 300 ms breath does not end the turn', ev.filter(e => e.t > 2300 && e.t < 4600).every(e => e.speaking), ev.map(e => +e.speaking).join(''));
  check('ends about 700 ms into the silence after the sentence', end && end.t >= 5200 && end.t <= 5450, 'end=' + (end && end.t));
  check('exactly one start and one end', ev.filter(e => e.started).length === 1 && ev.filter(e => e.ended).length === 1);
  check('nothing in the trailing silence is speaking', ev.filter(e => e.t > end.t).every(e => !e.speaking));
}

console.log('\nGate: noise never opens it, voice over noise does');
{
  const rate = 16000, w = makeProcessor(rate);
  let gate = new SpeechGate();
  const ev = w.measure(concat(white(rate, 5000, 0.06), hum(rate, 3000, 0.08), hiss(rate, 3000, 0.08))).map(f => gate.push(f));
  check('11 s of white noise, hum and hiss: never speaking', ev.every(e => !e.speaking));
  gate = new SpeechGate();
  const floorBefore = gate.noise;
  w.measure(white(rate, 4000, 0.03)).forEach(f => gate.push(f));
  check('noise floor rose to the room level', gate.noise > floorBefore * 2 && gate.noise < 0.05, 'noise=' + gate.noise.toFixed(4));
  const bed = white(rate, 1500, 0.03), talk = mix(voice(rate, 1500, 0.1), white(rate, 1500, 0.03));
  const ev2 = w.measure(concat(bed, talk, white(rate, 1500, 0.03))).map(f => gate.push(f));
  check('speech on top of that room opens the gate', ev2.some(e => e.started));
  check('…and the room closes it again', ev2.some(e => e.ended) && !ev2[ev2.length - 1].speaking);
}

console.log('\nGate: synthetic frames');
{
  const V = { rms: 0.1, band: 0.7, zcr: 1500 }, Q = { rms: 0.002, band: 0.3, zcr: 2000 };
  let g = new SpeechGate();
  g.push(V); const r = g.push(Q);
  for (let i = 0; i < 10; i++) g.push(Q);
  check('one loud voiced frame (a bang) does not start a turn', !r.speaking && !g.speaking);

  g = new SpeechGate();
  g.push(V); g.push(V);
  check('two voiced frames start it', g.speaking);
  g.reset();
  check('reset closes it', !g.speaking && g.speechMs === 0);

  g = new SpeechGate();
  const out = [];
  for (let i = 0; i < 600; i++) out.push(g.push({ rms: 0.05, band: 0.65, zcr: 2200 }));
  const forcedEnd = out.findIndex(o => o.ended);
  check('a voice-shaped sound that never pauses is cut at 45 s', forcedEnd > 0 && forcedEnd <= 450, 'end=' + forcedEnd);
  check('…its level is learned as the room', g.noise >= 0.049, 'noise=' + g.noise.toFixed(4));
  check('…so it cannot reopen the gate', out.slice(forcedEnd + 1).every(o => !o.speaking), 'reopened=' + out.slice(forcedEnd + 1).filter(o => o.started).length);
  g.push({ rms: 0.3, band: 0.7, zcr: 1800 }); const loud = g.push({ rms: 0.3, band: 0.7, zcr: 1800 });
  check('…but a clearly louder voice over it does', loud.speaking);

  g = new SpeechGate();
  for (let i = 0; i < 100; i++) g.push({ rms: 0.03, band: 0.2, zcr: 8000 });
  check('after 10 s of a 0.03 room the floor is near 0.03', Math.abs(g.noise - 0.03) < 0.005, 'noise=' + g.noise.toFixed(4));
  check('a 0.05 voice is below 3× that room', !g.looksVoiced({ rms: 0.05, band: 0.7, zcr: 1500 }));
  check('a 0.1 voice is above it', g.looksVoiced({ rms: 0.1, band: 0.7, zcr: 1500 }));
  for (let i = 0; i < 30; i++) g.push({ rms: 0.001, band: 0.2, zcr: 8000 });
  check('the floor falls fast when the room goes quiet', g.noise < 0.01, 'noise=' + g.noise.toFixed(4));

  g = new SpeechGate({ hangMs: 500 });
  g.push(V); g.push(V);
  for (let i = 0; i < 4; i++) g.push(Q);
  const stillOpen = g.speaking;
  const e = g.push(Q);
  check('custom hang time is honoured (500 ms)', stillOpen && e.ended);
}

// ---------- sezgirlik: "qattiq" rejim yon (sekinroq) ovozni rad etadi ----------
{
  // O'rta balandlikdagi ovoz-shaklli kadr (yondagi odam): voiceShaped + zcrOk, lekin unchalik baland emas.
  const far = { rms: 0.02, band: 0.6, zcr: 1500 };
  const normal = new SpeechGate();                                   // minLoud 0.012 — 0.02 o'tadi
  const strict = new SpeechGate({ minLoud: 0.030, noiseMult: 4.5 }); // minLoud 0.030 — 0.02 o'tmaydi
  check('normal rejim o‘rtacha ovozni eshitadi', normal.looksVoiced(far) === true);
  check('qattiq rejim o‘rtacha (yon) ovozni rad etadi', strict.looksVoiced(far) === false);
  // Yaqin, baland ovoz qattiq rejimda ham o'tadi
  const near = { rms: 0.06, band: 0.6, zcr: 1500 };
  check('qattiq rejim yaqin baland ovozni eshitadi', strict.looksVoiced(near) === true);
}

// ---------- yumshoq yo'l: JIM xonada past ovoz ham eshitiladi ----------
{
  // Past, lekin shakli aniq ovoz: minLoud*noiseMult (0.018) ga yetmaydi, soft chegaradan (0.012) o'tadi.
  const soft = { rms: 0.015, band: 0.6, zcr: 1500 };
  let g = new SpeechGate();
  check("past ovoz bitta kadrda 'hard' emas", !g.looksVoiced(soft));
  check("...lekin jim xonada 'soft' hisoblanadi", g.softVoiced(soft) === true);
  const ev = [];
  for (let i = 0; i < 6; i++) ev.push(g.push(soft));
  check('past ovoz 2 kadrda OCHMAYDI (ehtiyot)', !ev[1].speaking);
  check('...4-kadrda ochiladi', ev[3].started === true && g.speaking, ev.map(e => +e.speaking).join(''));

  // strict (allowSoft: false) — yumshoq yo'l butunlay o'chiq
  g = new SpeechGate({ minLoud: 0.030, noiseMult: 4.5, allowSoft: false });
  for (let i = 0; i < 10; i++) g.push(soft);
  check('qattiq rejimda yumshoq yo‘l yo‘q', !g.speaking);

  // Shovqinli xona: tagi ko'tarilgach soft yo'l o'zi yopiladi
  g = new SpeechGate();
  for (let i = 0; i < 100; i++) g.push({ rms: 0.02, band: 0.2, zcr: 8000 });
  check('shovqinli xonada soft o‘chadi', g.softVoiced(soft) === false, 'noise=' + g.noise.toFixed(4));
  for (let i = 0; i < 10; i++) g.push(soft);
  check('...va past ovoz gate’ni ochmaydi', !g.speaking);

  // Juda past shivir (0.005 amp) soft yo'ldan ham o'tmaydi
  g = new SpeechGate();
  check('chuqur shivir baribir eshitilmaydi', g.softVoiced({ rms: 0.005, band: 0.6, zcr: 1500 }) === false);

  // minLoud ko'tarilgan rejimda (mashina/ofis) soft yo'l o'z-o'zidan o'chiq
  g = new SpeechGate({ minLoud: 0.045, noiseMult: 5, floor: 0.012 });
  check('mashina rejimida soft yo‘l yo‘q (minLoud baland)', g.softVoiced({ rms: 0.07, band: 0.6, zcr: 1500 }) === false);

  // Baland ovoz avvalgidek 2 kadrda ochadi (soft yo'l uni sekinlatmaydi)
  g = new SpeechGate();
  g.push({ rms: 0.1, band: 0.7, zcr: 1500 });
  g.push({ rms: 0.1, band: 0.7, zcr: 1500 });
  check('baland ovoz hamon 2 kadrda ochadi', g.speaking);
}

console.log(`\n${pass} ok, ${fail} fail`);
process.exit(fail ? 1 : 0);
