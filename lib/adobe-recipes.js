// Known-good ExtendScript for the editing jobs he actually asks for.
//
// Why this file exists. He asked for a sequence to be cut into ten pieces. The model wrote
// `seq.performRazorCut(...)` — a method that does not exist — and the panel answered
// "ReferenceError: seq.performRazorCut is not a function". The channel was fine; the model
// was inventing an API. Premiere's scripting surface is unusual enough that guessing at it
// fails nearly every time:
//
//   * The public DOM (app.project.activeSequence) can read, export and set in/out points,
//     but it CANNOT cut. There is no razor, split or trim method on it at all.
//   * Cutting lives in the undocumented QE DOM, reachable only after app.enableQE():
//     qe.project.getActiveSequence().getVideoTrackAt(i).razor("00:00:10:00")
//   * Time is in ticks — 254016000000 per second — and razor wants a timecode string.
//
// So the operations get written here once, correctly, and are exposed as tools. The model
// picks a tool and its arguments; it does not author Premiere code from memory.

const TICKS_PER_SECOND = 254016000000;

/** Seconds → "HH:MM:SS:FF" at a given frame rate, which is what razor() expects. */
function timecode(seconds, fps) {
  const f = Math.max(1, Math.round(fps || 25));
  let total = Math.max(0, Math.round(seconds * f));
  const frames = total % f;
  total = Math.floor(total / f);
  const s = total % 60;
  const m = Math.floor(total / 60) % 60;
  const h = Math.floor(total / 3600);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(h)}:${p(m)}:${p(s)}:${p(frames)}`;
}

/** The preamble every QE recipe needs, with an honest error when QE is unavailable. */
const QE_HEADER = `
if (typeof app.enableQE !== 'function') throw new Error('Bu Premiere versiyasida QE DOM yo\\'q');
app.enableQE();
if (typeof qe === 'undefined' || !qe.project) throw new Error('QE DOM yuklanmadi');
var __seq = app.project.activeSequence;
if (!__seq) throw new Error('Ochiq sequence yo\\'q');
var __qseq = qe.project.getActiveSequence();
if (!__qseq) throw new Error('QE sequence topilmadi');
var __fps = 25;
try { __fps = Math.round(1 / __seq.getSettings().videoFrameRate.seconds); } catch (e) {}
var __durSec = 0;
try { __durSec = Number(__seq.end) / ${TICKS_PER_SECOND}; } catch (e) {}
`;

/**
 * Cut every track at the given times.
 * @param {number[]} seconds  cut points, in seconds from the start of the sequence
 */
function razorAt(seconds) {
  const list = JSON.stringify(seconds.map(Number).filter(n => Number.isFinite(n) && n > 0));
  return `(function(){
${QE_HEADER}
  var want = ${list};
  var cuts = [], failed = [];
  function tc(sec) {
    var f = __fps, total = Math.round(sec * f);
    var fr = total % f; total = Math.floor(total / f);
    var s = total % 60, m = Math.floor(total / 60) % 60, h = Math.floor(total / 3600);
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return p(h) + ':' + p(m) + ':' + p(s) + ':' + p(fr);
  }
  for (var i = 0; i < want.length; i++) {
    var at = tc(want[i]);
    var did = 0;
    for (var v = 0; v < __qseq.numVideoTracks; v++) {
      try { __qseq.getVideoTrackAt(v).razor(at); did++; } catch (e) { failed.push('V' + (v+1) + ' ' + at + ': ' + e); }
    }
    for (var a = 0; a < __qseq.numAudioTracks; a++) {
      try { __qseq.getAudioTrackAt(a).razor(at); did++; } catch (e) { failed.push('A' + (a+1) + ' ' + at + ': ' + e); }
    }
    if (did) cuts.push(at);
  }
  return JSON.stringify({
    sequence: __seq.name, fps: __fps, durationSec: Math.round(__durSec * 100) / 100,
    cutsMade: cuts.length, at: cuts,
    videoTracks: __qseq.numVideoTracks, audioTracks: __qseq.numAudioTracks,
    problems: failed.slice(0, 6)
  });
})()`;
}

/** Cut the sequence into `parts` equal pieces (parts-1 cuts). */
function splitIntoParts(parts) {
  const n = Math.max(2, Math.min(200, Math.round(Number(parts) || 2)));
  return `(function(){
${QE_HEADER}
  if (!__durSec) throw new Error('Sequence uzunligi aniqlanmadi');
  var n = ${n};
  var cuts = [], failed = [];
  function tc(sec) {
    var f = __fps, total = Math.round(sec * f);
    var fr = total % f; total = Math.floor(total / f);
    var s = total % 60, m = Math.floor(total / 60) % 60, h = Math.floor(total / 3600);
    function p(x) { return (x < 10 ? '0' : '') + x; }
    return p(h) + ':' + p(m) + ':' + p(s) + ':' + p(fr);
  }
  for (var i = 1; i < n; i++) {
    var at = tc(__durSec * i / n);
    var did = 0;
    for (var v = 0; v < __qseq.numVideoTracks; v++) {
      try { __qseq.getVideoTrackAt(v).razor(at); did++; } catch (e) { failed.push('V' + (v+1) + ': ' + e); }
    }
    for (var a = 0; a < __qseq.numAudioTracks; a++) {
      try { __qseq.getAudioTrackAt(a).razor(at); did++; } catch (e) { failed.push('A' + (a+1) + ': ' + e); }
    }
    if (did) cuts.push(at);
  }
  return JSON.stringify({
    sequence: __seq.name, parts: n, fps: __fps,
    durationSec: Math.round(__durSec * 100) / 100,
    cutsMade: cuts.length, at: cuts,
    videoTracks: __qseq.numVideoTracks, audioTracks: __qseq.numAudioTracks,
    problems: failed.slice(0, 6)
  });
})()`;
}

/**
 * What this Premiere build actually offers.
 *
 * When something does not work, this answers "which of these methods exists?" instead of
 * leaving the model to guess again.
 */
function inspect() {
  return `(function(){
  var out = { version: app.version };
  var s = app.project.activeSequence;
  out.sequence = s ? s.name : null;
  out.project = app.project.name;
  if (s) {
    out.sequenceMethods = [];
    for (var k in s) { try { if (typeof s[k] === 'function') out.sequenceMethods.push(k); } catch (e) {} }
    try { out.durationSec = Math.round(Number(s.end) / ${TICKS_PER_SECOND} * 100) / 100; } catch (e) {}
    try { out.fps = Math.round(1 / s.getSettings().videoFrameRate.seconds); } catch (e) {}
    try { out.videoTracks = s.videoTracks.numTracks; out.audioTracks = s.audioTracks.numTracks; } catch (e) {}
  }
  out.qe = {};
  try {
    app.enableQE();
    var qs = qe.project.getActiveSequence();
    out.qe.available = true;
    out.qe.sequence = qs.name;
    out.qe.numVideoTracks = qs.numVideoTracks;
    var tr = qs.getVideoTrackAt(0);
    out.qe.trackMethods = [];
    for (var k2 in tr) { try { if (typeof tr[k2] === 'function') out.qe.trackMethods.push(k2); } catch (e) {} }
    out.qe.hasRazor = (typeof tr.razor === 'function');
    out.qe.itemsOnV1 = tr.numItems;
  } catch (e) { out.qe.available = false; out.qe.error = String(e); }
  return JSON.stringify(out);
})()`;
}

/** Clip boundaries on each track — so the model can see what the cut produced. */
function listClips(trackIndex = 0) {
  const t = Math.max(0, Math.min(50, Math.round(Number(trackIndex) || 0)));
  return `(function(){
  var s = app.project.activeSequence;
  if (!s) throw new Error('Ochiq sequence yo\\'q');
  var tr = s.videoTracks[${t}];
  if (!tr) throw new Error('V${t + 1} treki yo\\'q');
  var out = [];
  for (var i = 0; i < tr.clips.numItems; i++) {
    var c = tr.clips[i];
    out.push({
      i: i, name: c.name,
      startSec: Math.round(Number(c.start.ticks) / ${TICKS_PER_SECOND} * 100) / 100,
      endSec: Math.round(Number(c.end.ticks) / ${TICKS_PER_SECOND} * 100) / 100
    });
  }
  return JSON.stringify({ sequence: s.name, track: 'V${t + 1}', count: out.length, clips: out.slice(0, 60) });
})()`;
}

/**
 * The few facts that stop the model inventing methods. Short on purpose — it rides in the
 * system prompt, and the recipes above already cover the common jobs.
 */
const PREMIERE_NOTES = [
  'PREMIERE SKRIPT HAQIQATI (taxmin qilma, shu yozilganidek ishlat):',
  '- Kesish uchun premiere_cut vositasi bor. O‘zing ExtendScript yozma — kesish uchun kerak emas.',
  '- app.project.activeSequence da KESISH METODI YO‘Q. performRazorCut, split, razor, trim — ' +
    'bularning hech biri unda mavjud emas, chaqirsang ReferenceError bo‘ladi.',
  '- Kesish faqat QE DOM orqali: app.enableQE(); qe.project.getActiveSequence()' +
    '.getVideoTrackAt(0).razor("00:00:10:00") — vaqt timecode satri bo‘lishi shart.',
  '- Vaqt tiklarda o‘lchanadi: 1 soniya = 254016000000 tik. sequence.end — tik satri.',
  '- Buyruq nomini o‘ylab topma. Mavjudini adobe_commands bilan qidir; yo‘q bo‘lsa ' +
    'adobe_script bilan yoz yoki premiere_cut/premiere_inspect dan foydalan.',
].join('\n');

module.exports = { razorAt, splitIntoParts, inspect, listClips, timecode, PREMIERE_NOTES, TICKS_PER_SECOND };
