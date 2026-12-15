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
  check('ends about 800 ms into the silence after the sentence', end && end.t >= 5300 && end.t <= 5550, 'end=' + (end && end.t));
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
  const normal = new SpeechGate();                                   // minLoud 0.008 — 0.02 o'tadi
  // strict: autoSens o'chiq — iliqlanish ham yo'q, chegara darhol 0.030
  const strict = new SpeechGate({ minLoud: 0.030, noiseMult: 4.5, autoSens: false });
  check('normal rejim o‘rtacha ovozni eshitadi', normal.looksVoiced(far) === true);
  check('qattiq rejim o‘rtacha (yon) ovozni rad etadi', strict.looksVoiced(far) === false);
  // Yaqin, baland ovoz qattiq rejimda ham o'tadi
  const near = { rms: 0.06, band: 0.6, zcr: 1500 };
  check('qattiq rejim yaqin baland ovozni eshitadi', strict.looksVoiced(near) === true);
}

// ---------- yumshoq yo'l: JIM xonada past ovoz ham eshitiladi ----------
{
  // Past, lekin shakli aniq ovoz: hard chegaradan (0.012) o'tmaydi, soft chegaradan (0.009) o'tadi.
  // (1.16.2 — chegaralar pasaytirilgani uchun namuna ham pastroq olindi.)
  const soft = { rms: 0.010, band: 0.6, zcr: 1500 };
  // 1.16.4 — mikrofon ochilgandan keyingi ilk 1.5 s da chegara ataylab pastroq
  // ("iliqlanish"), shuning uchun bu yerda gate SOVIGAN holatda sinaladi: jim xona
  // kadrlari bilan iliqlanish davri o'tkaziladi.
  const cooled = (o) => { const x = new SpeechGate(o); for (let i = 0; i < 16; i++) x.push({ rms: 0.0005, band: 0.2, zcr: 9000 }); return x; };
  let g = cooled();
  check("past ovoz bitta kadrda 'hard' emas", !g.looksVoiced(soft));
  check("...lekin jim xonada 'soft' hisoblanadi", g.softVoiced(soft) === true);
  const ev = [];
  for (let i = 0; i < 6; i++) ev.push(g.push(soft));
  check('past ovoz 2 kadrda OCHMAYDI (ehtiyot)', !ev[1].speaking);
  check('...4-kadrda ochiladi', ev[3].started === true && g.speaking, ev.map(e => +e.speaking).join(''));

  // strict (allowSoft: false) — yumshoq yo'l butunlay o'chiq
  g = cooled({ minLoud: 0.022, noiseMult: 3.6, allowSoft: false });
  for (let i = 0; i < 10; i++) g.push(soft);
  check('qattiq rejimda yumshoq yo‘l yo‘q', !g.speaking);

  // Shovqinli xona: tagi ko'tarilgach soft yo'l o'zi yopiladi
  g = cooled();
  for (let i = 0; i < 100; i++) g.push({ rms: 0.02, band: 0.2, zcr: 8000 });
  check('shovqinli xonada soft o‘chadi', g.softVoiced(soft) === false, 'noise=' + g.noise.toFixed(4));
  for (let i = 0; i < 10; i++) g.push(soft);
  check('...va past ovoz gate’ni ochmaydi', !g.speaking);

  // Juda past shivir (0.005 amp) soft yo'ldan ham o'tmaydi
  g = cooled();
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

// ---------- 1.16.2 — egasi baqirmasligi uchun ----------
// Muammo (egasining so'zi): "ovozni yaxshi eshitmayapti men baqirishga to'g'ri kelyapti".
// Uch tomondan yechildi: chegara pasaytirildi, gate o'zini sozlaydi, modelga ketadigan
// yozuv kuchaytiriladi.
console.log('\n1.16.2: past/uzoq ovoz');
{
  const g = new SpeechGate();
  // Uzoqdagi mikrofon: band nisbati pasayadi (0.40), balandligi 0.02 — avval 0.45 sharti
  // uni butunlay rad etardi.
  const far = { rms: 0.02, band: 0.40, zcr: 1500 };
  check('uzoqdagi (band 0.40) ovoz endi eshitiladi', g.looksVoiced(far) === true);
  const old = new SpeechGate({ minLoud: 0.012, noiseMult: 3, bandMin: 0.45 });
  check('...avvalgi sozlamada esa eshitilmasdi', old.looksVoiced(far) === false);
  check('chegara avvalgisidan past', new SpeechGate().thresh() < 0.012 + 1e-9 && new SpeechGate().thresh() <= 0.0121,
    'thresh=' + new SpeechGate().thresh().toFixed(4));

  // zcr chegarasi kengaydi: chuqur (bosh) ovoz 250 Hz atrofida ham o'tadi
  check('juda past zcr (250) endi rad etilmaydi', g.voiceShaped({ band: 0.5, zcr: 250 }) === true);
  check('shitirlash (zcr 9000) baribir rad etiladi', g.voiceShaped({ band: 0.5, zcr: 9000 }) === false);
}

console.log('\n1.16.2: gate o‘zini sozlaydi');
{
  // Shakli ovoz, lekin chegaradan sal past kadrlar ketma-ket — gate sezgirligini oshiradi.
  const seen = [];
  const g = new SpeechGate({ onSens: (r) => seen.push(r) });
  // Avval iliqlanish davri o'tsin (1.16.4): u paytda chegara pastroq, ya'ni bu kadrlar
  // "sal yetmadi" emas, to'g'ridan-to'g'ri ovoz bo'lib hisoblanadi.
  for (let i = 0; i < 16; i++) g.push({ rms: 0.0005, band: 0.2, zcr: 9000 });
  const before = g.thresh();
  for (let i = 0; i < 9; i++) g.push({ rms: 0.009, band: 0.5, zcr: 1200 });
  check('past ovoz ketma-ket kelsa sezgirlik oshadi', g.sens < 1 && seen.length === 1, 'sens=' + g.sens);
  check('...chegara ham pasaydi', g.thresh() <= before, `${before.toFixed(4)} → ${g.thresh().toFixed(4)}`);
  check('...sabab aytiladi', seen[0] && typeof seen[0].why === 'string' && seen[0].why.length > 0);

  // Tasodifiy bitta-yarim past kadr hech narsani o'zgartirmasin.
  const h = new SpeechGate();
  for (let i = 0; i < 76; i++) h.push(i % 10 === 0 && i >= 16 ? { rms: 0.009, band: 0.5, zcr: 1200 } : { rms: 0.001, band: 0.2, zcr: 9000 });
  check('siyrak past kadrlar sezgirlikni o‘zgartirmaydi', h.sens === 1);

  // Qattiq rejimda o'z-o'zini sozlash o'chiq (egasi ataylab qattiq qo'ygan).
  const st = new SpeechGate({ minLoud: 0.022, noiseMult: 3.6, autoSens: false });
  for (let i = 0; i < 20; i++) st.push({ rms: 0.02, band: 0.5, zcr: 1200 });
  check('qattiq rejimda o‘z-o‘zini sozlash yo‘q', st.sens === 1);

  // Teskari yo'l: qisqa shovqin bo'laklari ketma-ket kelsa sezgirlik qaytib tushadi.
  const n = new SpeechGate();
  n.sens = 0.5;
  for (let k = 0; k < 3; k++) {
    n.push({ rms: 0.1, band: 0.7, zcr: 1500 }); n.push({ rms: 0.1, band: 0.7, zcr: 1500 });  // ochildi
    for (let i = 0; i < 9; i++) n.push({ rms: 0.001, band: 0.2, zcr: 9000 });                 // yopildi (qisqa bo'lak)
  }
  check('qisqa shovqin bo‘laklari sezgirlikni qaytaradi', n.sens > 0.5, 'sens=' + n.sens.toFixed(2));
  check('...lekin 1 dan oshmaydi', n.sens <= 1);
}


// ---------- 1.16.5 — past ovozli gap butunlay yo'qolmasin ----------
// Egasining videosi (IMG_5709): «Meni eshityapsanmi?» — ekranda hech narsa chiqmadi,
// «Telegramga kir» esa «ga kir» bo'lib tushdi. Gate chegaradan sal past ovozni 8 kadr
// kuzatib, faqat SEZGIRLIKNI pasaytirardi — o'sha gapning o'zi esa o'tib ketardi.
console.log('\n1.16.5: eshitilmagan past gap');
{
  const cold = (o) => { const x = new SpeechGate(o); for (let i = 0; i < 16; i++) x.push({ rms: 0.0004, band: 0.2, zcr: 9000 }); return x; };
  // Chegaradan past, lekin xonadan ancha baland, shakli — ovoz.
  const past = { rms: 0.0072, band: 0.5, zcr: 1400 };
  let g = cold();
  check('bunday kadr "hard" emas', !g.looksVoiced(past));
  const ev = [];
  for (let i = 0; i < 8; i++) ev.push(g.push(past));
  const ochildi = ev.findIndex(e => e.started);
  check('past gap baribir eshitiladi (gate ochiladi)', ochildi >= 0, 'ochilmadi');
  check('...700 ms ichida ochiladi', ochildi >= 0 && ochildi <= 6, 'kadr=' + ochildi);
  check('...sezgirlik ham pasayadi (keyingi gap oson o‘tadi)', g.sens < 1, 'sens=' + g.sens);

  // Qattiq / mashina rejimida bu yo'l yopiq: u yerda past ovoz = radio, yondagi odam.
  g = cold({ minLoud: 0.022, noiseMult: 3.6, allowSoft: false, autoSens: false });
  for (let i = 0; i < 20; i++) g.push(past);
  check('qattiq rejimda majburiy ochilish yo‘q', !g.speaking);

  // Xonaning o'z shovqini (tagi bilan bir xil daraja) ochmaydi.
  g = new SpeechGate();
  for (let i = 0; i < 200; i++) g.push({ rms: 0.012, band: 0.5, zcr: 1400 });
  const tinch = [];
  for (let i = 0; i < 30; i++) tinch.push(g.push({ rms: 0.012, band: 0.5, zcr: 1400 }));
  check('o‘rganilgan xona shovqini gate’ni qayta ochmaydi', !tinch.some(e => e.started), 'noise=' + g.noise.toFixed(4));
}

console.log('\n1.16.2: modelga ketadigan yozuv kuchaytiriladi');
{
  const { boostPcm16, gainFor, AutoGain, FOREIGN_SCRIPT } = require('../renderer/engines.js');
  const tone = (n, amp) => { const a = new Int16Array(n); for (let i = 0; i < n; i++) a[i] = Math.round(Math.sin(i / 8) * amp * 32767); return a.buffer; };
  const quiet = [tone(1600, 0.01), tone(1600, 0.012)];
  const r = boostPcm16(quiet);
  check('past yozuv kuchaytiriladi', r.gain > 3, 'gain=' + r.gain.toFixed(1));
  check('...balandligi nishonga yaqinlashadi', r.rms > 0.05, 'rms=' + r.rms.toFixed(3));
  const peak = Math.max(...new Int16Array(r.chunks[0])) / 32768;
  check('...cho‘qqi 0.96 dan oshmaydi (buzilmaydi)', peak <= 0.96, 'peak=' + peak.toFixed(2));
  check('...uzunligi o‘zgarmaydi', r.chunks.length === 2 && r.chunks[0].byteLength === quiet[0].byteLength);

  const loud = [tone(1600, 0.5)];
  check('baland yozuv o‘zgarmaydi', boostPcm16(loud).gain === 1);
  check('jim yozuv ham o‘zgarmaydi (shovqin kuchaymasin)', gainFor({ peak: 0, rms: 0 }) === 1);

  const ag = new AutoGain();
  let last;
  for (let i = 0; i < 10; i++) last = ag.frame(tone(1600, 0.01));
  check('Live oqimida ham kuchaytiradi', ag.g > 3, 'g=' + ag.g.toFixed(1));
  check('...kadr buzilmaydi (0x7fff ga urilmaydi)', Math.max(...new Int16Array(last)) < 32767);
  ag.reset();
  check('jimlikda koeffitsiyent nolga qaytadi', ag.g === 1);

  check('to‘qima (yapon) transkripsiya tanib olinadi', FOREIGN_SCRIPT.test('わかん なかっ た 。') === true);
  check('o‘zbekcha gap tanib olinmaydi (xato pozitiv yo‘q)', FOREIGN_SCRIPT.test('Toshkentda ob-havo qanaqa?') === false);
}

console.log('\nPast ovozni ham tushunadi (egasi: “past ovozni ham tushunsin”)');
{
  const { boostPcm16, gainFor } = require('../renderer/engines.js');
  const tone = (n, amp) => { const a = new Int16Array(n); for (let i = 0; i < n; i++) a[i] = Math.round(Math.sin(i / 8) * amp * 32767); return a.buffer; };
  // JUDA past gap (amp 0.006 ≈ rms 0.0042): eski shift (10×) uni 0.042 ga ko‘tarardi —
  // Gemini uchun hali jim. Yangi shift (16×) nishonga yaqinlashtiradi.
  const vq = boostPcm16([tone(1600, 0.006), tone(1600, 0.006)]);
  check('juda past gap 10× dan ko‘proq kuchayadi (Gemini eshitadi)', vq.gain > 12, 'gain=' + vq.gain.toFixed(1));
  check('...balandligi nishonga yaqinlashadi', vq.rms > 0.05, 'rms=' + vq.rms.toFixed(3));
  const vpeak = Math.max(...new Int16Array(vq.chunks[0])) / 32768;
  check('...cho‘qqi baribir 0.96 dan oshmaydi (buzilmaydi)', vpeak <= 0.96, 'peak=' + vpeak.toFixed(2));
  // Oddiy ovoz (rms ≈ 0.07) o‘zgarmaydi — faqat `targetRms/rms` bilan cheklanadi.
  const normal = gainFor({ peak: 0.14, rms: 0.07 });
  check('oddiy ovoz ortiqcha kuchaymaydi (≈ nishon/rms)', normal <= 0.13 / 0.07 + 1e-9, 'g=' + normal.toFixed(2));

  // Yumshoq yo‘l: biroz shovqinli xonada (noise = 2.6× floor) past, shakli aniq ovoz endi o‘tadi.
  const g = new SpeechGate();
  g.noise = 0.0005 * 0 + 0.013;   // minFloor (=0.005) ning 2.6 baravari — eski 2.5× chegaradan yuqori
  check('biroz shovqinli xonada past ovoz o‘tadi (2.5→3× floor)', g.softVoiced({ rms: 0.03, band: 0.6, zcr: 1500 }) === true, 'noise=' + g.noise);
  g.noise = 0.0175;               // 3.5× floor — rostdan shovqinli: soft baribir o‘chadi
  check('rostdan shovqinli xonada soft baribir o‘chadi', g.softVoiced({ rms: 0.05, band: 0.6, zcr: 1500 }) === false, 'noise=' + g.noise);
}

// ---------- 1.16.7: kirish darajasini tenglashtirish ----------
// Egasi: "men baqirishimga to'g'ri kelyapti". Chegara pasaytirish bu muammoni
// yopmadi, chunki `minLoud` MUTLAQ qiymat: mikrofon qanday daraja bersa, shunga
// qarab qaror qilinardi. Endi avval DARAJA tenglashtiriladi.
console.log('\n1.16.7: kirish darajasi tenglashtiriladi (baqirish shart emas)');
{
  const { InputLevel, amplify } = require('../renderer/speech.js');

  const run = (lvl, rms, n) => { let k = 1; for (let i = 0; i < n; i++) k = lvl.frame(rms); return k; };

  const quiet = new InputLevel();
  const kq = run(quiet, 0.006, 60);
  check('past mikrofon ko‘tariladi', kq > 6, 'k=' + kq.toFixed(2));
  check('...tenglashgan gap chegaradan o‘tadi', 0.006 * kq > 0.008, 'rms=' + (0.006 * kq).toFixed(4));
  check('...koeffitsiyent chegaradan oshmaydi', kq <= 12, 'k=' + kq.toFixed(2));

  const loud = new InputLevel();
  const kl = run(loud, 0.12, 60);
  check('baland mikrofon kuchaytirilmaydi', Math.abs(kl - 1) < 0.01, 'k=' + kl.toFixed(2));
  check('...koeffitsiyent 1 dan kichik bo‘lmaydi', kl >= 1);

  // Mutlaq jimlikda koeffitsiyent oshadi, lekin kuchaytirilgan shovqin ham chegaradan
  // past qoladi — ya'ni gate xonani "gap" deb ocholmaydi.
  const mute = new InputLevel();
  const km = run(mute, 0.0003, 60);
  const gate = new SpeechGate();
  check('jimlikda shovqin chegaradan past qoladi', 0.0003 * km < gate.thresh() || 0.0003 * km < 0.008,
    'rms=' + (0.0003 * km).toFixed(4));

  // O'chirilgan holat: qattiq/mashina rejimida daraja tenglashtirilmaydi.
  const off = new InputLevel({ enabled: false });
  check('qattiq rejimda o‘chiq (koeffitsiyent 1)', run(off, 0.004, 40) === 1);

  const lvl2 = new InputLevel();
  run(lvl2, 0.006, 40);
  lvl2.reset();
  check('reset: daraja yangidan o‘lchanadi', lvl2.g === 1 && lvl2.peak === 0);

  // amplify: PCM bufer
  const tone = (n, amp) => { const a = new Int16Array(n); for (let i = 0; i < n; i++) a[i] = Math.round(Math.sin(i / 8) * amp * 32767); return a.buffer; };
  const src = tone(1600, 0.01);
  const amp = amplify(src, 8);
  const peakOf = (b) => { let m = 0; const a = new Int16Array(b); for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i])); return m / 32768; };
  check('amplify: ovoz ko‘tariladi', peakOf(amp) > peakOf(src) * 5, 'peak=' + peakOf(amp).toFixed(3));
  check('amplify: uzunlik o‘zgarmaydi', amp.byteLength === src.byteLength);
  check('amplify: cho‘qqi 0.96 dan oshmaydi (buzilmaydi)', peakOf(amplify(tone(1600, 0.4), 12)) <= 0.96);
  check('amplify: koeffitsiyent 1 bo‘lsa o‘sha bufer qaytadi', amplify(src, 1) === src);

  // Butun zanjir: worklet o'lchovi → daraja → gate. Past ovozli gap endi ochadi.
  const soft = voice(16000, 1200, 0.007, 140);
  const frames = makeProcessor(16000).measure(soft);
  const g2 = new SpeechGate();
  const lvl3 = new InputLevel();
  let opened = false;
  for (const f of frames) {
    const k = lvl3.frame(f.rms);
    const r = g2.push({ rms: f.rms * k, band: f.band, zcr: f.zcr }, f.ms);
    if (r.started || r.speaking) opened = true;
  }
  check('past ovozli gap gate’ni ochadi (tenglashtirishdan keyin)', opened);
}

// ---------- 1.16.8: tez (ulangan) nutq ----------
// Egasi: "dona dona gapirsam tushunyapti, tez gapirsam yo'q". Sabab ikkita va ikkalasi
// ham gate'da: (a) gap o'rtasidagi portlovchi undoshlar chegaradan past kadr beradi —
// gate yopilib, gap ikkiga bo'linardi; (b) "sal yetmadi" hisobi 600 ms yig'ilguncha
// tez aytilgan gap tugab bo'lardi.
console.log('\n1.16.8: tez gapirilganda gap bo‘linmaydi');
{
  const loudF = { rms: 0.03, band: 0.6, zcr: 1500 };     // unli — chegaradan baland
  const stopF = { rms: 0.006, band: 0.5, zcr: 1600 };    // [t]/[k] — past, lekin shakli ovoz
  const roomF = { rms: 0.002, band: 0.2, zcr: 60 };      // jim xona

  const g = new SpeechGate();
  let starts = 0, ends = 0;
  for (let i = 0; i < 3; i++) g.push(loudF, 100);
  // "Te-le-gram-ni och" — har ikki kadrda bitta past (undosh) kadr
  for (let i = 0; i < 14; i++) { const r = g.push(i % 3 === 2 ? stopF : loudF, 100); if (r.started) starts++; if (r.ended) ends++; }
  check('gap o‘rtasida gate yopilmaydi', ends === 0 && g.speaking, 'ends=' + ends);
  check('...bitta bo‘lak bo‘lib qoladi', starts === 0, 'starts=' + starts);
  // Gap tugadi — 800 ms jimlikdan keyin yopiladi (cho‘zilib qolmaydi).
  let closed = false;
  for (let i = 0; i < 12; i++) if (g.push(roomF, 100).ended) closed = true;
  check('gap tugagach yopiladi', closed && !g.speaking);

  // Past ovozli TEZ gap: 300 ms "sal yetmadi" yetadi (ilgari 600 ms kerak edi va
  // tez aytilgan butun gap shu oynaga sig'ib ketardi).
  const g2 = new SpeechGate();
  for (let i = 0; i < 20; i++) g2.push(roomF, 100);      // xona tagini o‘rgansin
  const near = { rms: 0.0075, band: 0.5, zcr: 1500 };     // chegaradan past, shakli ovoz
  let opened = 0;
  for (let i = 0; i < 4; i++) if (g2.push(near, 100).started) opened = i + 1;
  check('past, tez gap 300 ms da ochadi', opened > 0 && opened <= 4, 'kadr=' + opened);
  check('ochilish chegarasi 3 kadr', new SpeechGate().nearOpen === 3);

  // Xona shovqini (shakli ovoz emas) gate'ni ushlab turolmaydi.
  const g3 = new SpeechGate();
  for (let i = 0; i < 4; i++) g3.push(loudF, 100);
  let shut = false;
  for (let i = 0; i < 12; i++) if (g3.push({ rms: 0.006, band: 0.15, zcr: 80 }, 100).ended) shut = true;
  check('shakli ovoz bo‘lmagan tovush gapni cho‘zmaydi', shut);
}

// ---- 1.29.0: SpeechGate.report() — eshitish hisoboti ----
{
  const g = new SpeechGate();
  const silent = { rms: 0.0005, band: 0.1, zcr: 50 };
  for (let i = 0; i < 60; i++) g.push(silent, 100);
  const r = g.report();
  check('report: jim xonada opens=0 va tashxis "ovoz kelmayapti"', r.opens === 0 && /kelmayapti|kam o'lchov/.test(r.diagnosis), JSON.stringify(r));
  check('report: frames va voiced_pct bor', r.frames === 60 && typeof r.voiced_pct === 'number');

  const g2 = new SpeechGate();
  for (let i = 0; i < 40; i++) g2.push(silent, 100);
  const voice = { rms: 0.09, band: 0.6, zcr: 1500 };
  for (let i = 0; i < 15; i++) g2.push(voice, 100);
  for (let i = 0; i < 12; i++) g2.push(silent, 100);
  const r2 = g2.report();
  check('report: gapdan keyin opens>=1 va segments>=1', r2.opens >= 1 && r2.segments >= 1, JSON.stringify(r2));
  check('report: me\u2019yorida tashxisi', /me'yorida/.test(r2.diagnosis), r2.diagnosis);
}

// ---- 1.47.2: BITTA QISQA SO'Z ("qil") — javob oynasida gate ochiladi ----
{
  const mk = () => { const g = new SpeechGate(); const sil = { rms: 0.0005, band: 0.1, zcr: 50 }; for (let i = 0; i < 40; i++) g.push(sil, 100); return g; };
  const word = { rms: 0.09, band: 0.6, zcr: 1500 };
  const sil = { rms: 0.0005, band: 0.1, zcr: 50 };
  // Bitta baland kadr (~100 ms) + jimlik: odatdagi holatda gate OCHILMAYDI (shovqin portlashi bilan bir xil)
  const g1 = mk(); let opened1 = false;
  if (g1.push(word, 100).started) opened1 = true;
  for (let i = 0; i < 10; i++) if (g1.push(sil, 100).started) opened1 = true;
  check('1.47.2: oynasiz bitta kadr gate ochmaydi (shovqin himoyasi saqlandi)', !opened1);
  // Javob kutilmoqda: xuddi shu bitta kadr gate'ni OCHADI
  const g2 = mk(); g2.expectAnswer(15000); let opened2 = false;
  if (g2.push(word, 100).started) opened2 = true;
  check('1.47.2: javob oynasida bitta qisqa so‘z gate’ni ochadi', opened2 && g2.answerWindow());
  // Oyna muddati tugaydi
  const g3 = mk(); g3.expectAnswer(1); const t0 = Date.now(); while (Date.now() - t0 < 5) {}
  check('1.47.2: oyna muddati tugagach yopiladi', !g3.answerWindow());
  // Oyna ichida qisqa bo'laklar chegarani qattiqlashtirmaydi
  const g4 = mk(); g4.expectAnswer(15000); const sens0 = g4.sens;
  for (let k = 0; k < 4; k++) { g4.push(word, 100); for (let i = 0; i < 10; i++) g4.push(sil, 100); }
  check('1.47.2: javob oynasida qisqa bo‘laklar sezgirlikni pasaytirmaydi', g4.sens >= sens0, 'sens ' + sens0 + ' → ' + g4.sens);
}

console.log(`\n${pass} ok, ${fail} fail`);
process.exit(fail ? 1 : 0);
