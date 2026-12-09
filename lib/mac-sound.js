/* AI Suhbat — 1.25.0: OVOZ ROSTDAN CHIQDIMI? (karnay → havo → mikrofon halqasi)
 *
 * NEGA: egasi "bu safar kompyuterdan ovoz chiqib uni tekshirgin" dedi. 1177 ta iltimos
 * skaneri ham shuni ko'rsatdi: "ovoz chiqyaptimi tekshir", "karnay sifatini tekshir",
 * "mikrofonni sinab ko'r", "bu ovoz qanchalik baland" — birorta vosita yo'q edi.
 * Ilgari ilova "ovozni 50 ga qo'ydim" deb aytardi-yu, ovoz ROSTDAN chiqqanini
 * hech qachon tekshirmasdi (mute, o'lik karnay, boshqa qurilmaga ketgan ovoz).
 *
 * HAR BIR YO'L EGASINING HAQIQIY MAC'IDA O'LCHANDI (macOS 27.2.1, M3 Max):
 *   - JXA + ObjC `AVAudioRecorder` MIKROFONDAN YOZADI va `averagePowerForChannel`
 *     dB beradi. O'lchangan: jim xona -45 dB, `say` gapirganda -20 dB (24 dB farq).
 *     Swift KERAK EMAS (swiftc ilovada yo'q) — osascript -l JavaScript yetarli.
 *   - `recorder.record` `false` qaytarsa — mikrofon ruxsati yo'q. Jim yiqilmaydi.
 *   - Yozilgan WAV'ni Node O'ZI o'qiydi: `data` bo'lagi offseti 4096 bo'lib chiqdi
 *     (AVAudioRecorder katta sarlavha yozadi) — shuning uchun offset QIDIRILADI,
 *     44 deb taxmin qilinmaydi. O'lchangan: RMS 0.0306, cho'qqi 0.166.
 *   - `osascript "get volume settings"` → output/input/alert darajasi + muted.
 *     `set volume alert volume 30` ishladi va qayta o'qib tasdiqlandi.
 *   - `afplay /System/Library/Sounds/Ping.aiff` chaldi. 14 ta tizim ovozi bor.
 *   - **`defaults write com.apple.sound.beep.sound` ISHLAMAYDI**: "Rep argument is
 *     not a dictionary". DEMAK ogohlantirish ovozini KOD BILAN almashtirib bo'lmaydi —
 *     faqat Ovoz bo'limi ochiladi. "O'zgartirdim" deyish yolg'on bo'lardi.
 *   - Ovoz balansi (chap/o'ng) — `com.apple.universalaccess` domenida, ya'ni SIP
 *     qulfida (1.24.0 o'lchovi). `access_setting({item:'audio_balance'})` ga yo'naltiriladi.
 */
'use strict';

const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

function run(cmd, args, { timeout = 60000, ignoreFail = false, both = false } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err && !ignoreFail) { err.message = `${err.message}\n${stderr || ''}`.slice(0, 600); return reject(err); }
      resolve(both ? `${String(stdout || '')}\n${String(stderr || '')}` : String(stdout || ''));
    });
  });
}

// Matn HAR DOIM argv orqali (1.15.0 saboqi: skript ichidagi matn kodlashi buziladi).
function osaArgs(body, args = [], timeout = 20000) {
  return run('/usr/bin/osascript', ['-e', body, ...args.map(String)], { timeout });
}
function jxa(body, args = [], timeout = 40000) {
  return run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', body, ...args.map(String)], { timeout });
}

const SOUND_DIR = '/System/Library/Sounds';

/* ---------- WAV o'qish (Node o'zi, bog'liqliksiz) ---------- */
// AVAudioRecorder 44 baytli sarlavha YOZMAYDI — o'lchangan offset 4096.
// Shuning uchun `data` bo'lagi QIDIRILADI, taxmin qilinmaydi.
function wavWindows(file, winMs = 100) {
  const b = fs.readFileSync(file);
  if (b.length < 64 || b.toString('ascii', 0, 4) !== 'RIFF') return null;
  let o = 12, dataOff = -1, dataLen = 0, rate = 16000, bits = 16, ch = 1;
  while (o + 8 <= b.length) {
    const id = b.toString('ascii', o, o + 4);
    const sz = b.readUInt32LE(o + 4);
    if (id === 'fmt ') {
      ch = b.readUInt16LE(o + 10) || 1;
      rate = b.readUInt32LE(o + 12) || 16000;
      bits = b.readUInt16LE(o + 22) || 16;
    } else if (id === 'data') { dataOff = o + 8; dataLen = sz; break; }
    o += 8 + sz + (sz % 2);
  }
  if (dataOff < 0 || bits !== 16) return null;
  const end = Math.min(b.length, dataOff + (dataLen || b.length - dataOff));
  const step = Math.max(1, Math.round((rate * ch * winMs) / 1000)) * 2;
  const out = [];
  for (let p = dataOff; p + step <= end; p += step) {
    let acc = 0, n = 0, mx = 0;
    for (let i = p; i + 1 < p + step; i += 2) {
      const v = b.readInt16LE(i) / 32768;
      acc += v * v; n++; if (Math.abs(v) > mx) mx = Math.abs(v);
    }
    if (n) out.push({ rms: Math.sqrt(acc / n), peak: mx });
  }
  return { rate, ch, bits, windows: out };
}

function db(x) { return x > 0 ? Math.round(20 * Math.log10(x) * 10) / 10 : -120; }

// JXA yozuvchi: mikrofondan N soniya WAV'ga yozadi. `record` false bo'lsa — ruxsat yo'q.
const REC_JS = `ObjC.import('AVFoundation'); ObjC.import('Foundation');
function run(argv) {
  var url = $.NSURL.fileURLWithPath($(argv[0]));
  var secs = parseFloat(argv[1]);
  var d = $.NSMutableDictionary.alloc.init;
  d.setObjectForKey($(1819304813), $('AVFormatIDKey'));
  d.setObjectForKey($(16000), $('AVSampleRateKey'));
  d.setObjectForKey($(1), $('AVNumberOfChannelsKey'));
  d.setObjectForKey($(16), $('AVLinearPCMBitDepthKey'));
  d.setObjectForKey($(false), $('AVLinearPCMIsFloatKey'));
  var e = Ref();
  var r = $.AVAudioRecorder.alloc.initWithURLSettingsError(url, d, e);
  if (!r) return JSON.stringify({ok:false, why:'recorder'});
  r.prepareToRecord;
  if (!r.record) return JSON.stringify({ok:false, why:'mic_denied'});
  $.NSThread.sleepForTimeInterval(secs);
  r.stop;
  return JSON.stringify({ok:true});
}`;

/* ---------- 1. sound_check — ovoz ROSTDAN chiqdimi ---------- */
async function soundCheck(a = {}) {
  const text = String(a.say || '').trim();
  const secs = Math.min(12, Math.max(2, Number(a.seconds) || (text ? Math.ceil(text.length / 11) + 3 : 4)));
  const tmp = path.join(os.tmpdir(), `aisuhbat-ovoz-${Date.now()}.wav`);

  // Avval ovoz holati — mute bo'lsa sababi SHU, karnay buzilgani emas.
  let vol = null, muted = null, alert = null;
  try {
    const s = await osaArgs('get volume settings');
    const m = /output volume:(\d+).*?input volume:(\d+).*?alert volume:(\d+).*?output muted:(true|false)/i.exec(s);
    if (m) { vol = Number(m[1]); alert = Number(m[3]); muted = m[4] === 'true'; }
  } catch (_) {}

  // Ovozni chiqarish: aytilgan matn, yoki tizim ovozi (Ping) — ikkisi ham karnayga boradi.
  // 1.25.0: `file` berilsa AYNAN o'sha audio chaladi — egasining klonlangan
  // ovozidagi mp3 ham shu yo'ldan karnayga chiqadi va mikrofon bilan o'lchanadi.
  const audio = String(a.file || '').trim();
  // 1.25.1: `say` ga OVOZ NOMI berilishi SHART. Egasi 1.25.0 ni eshitib
  // "qaysi tilda gapiryapsan?" dedi — sabab: ovoz nomi berilmagani uchun
  // Mac'ning standart INGLIZCHA ovozi o'zbek matnini o'qib yuborgan.
  // Endi `lib/mac-tts.js` ning tanlovi (eng mos turkcha ovoz, masalan Yelda)
  // ishlatiladi — u o'zbekchani tushunarli o'qiydi. Haqiqiy o'zbek ovozi
  // uchun esa chaqiruvchi Edge bilan mp3 yasab `file` orqali beradi.
  // 1.25.1: AVVAL HAQIQIY O'ZBEK OVOZI. Egasining Mac'ida turkcha ovoz YO'Q —
  // `mac-tts.pickVoice(…, 'uz')` o'lchandi: **Albert** (INGLIZCHA) qaytaradi, ya'ni
  // `say` o'zbek matnini inglizcha o'qiydi va egasi "qaysi tilda gapiryapsan?" deydi.
  // Shuning uchun matn avval Edge'ning uz-UZ ovozi (Sardor/Madina) bilan mp3 qilinadi
  // va `afplay` bilan chalinadi; Edge ishlamasa `say` ga tushadi va o'shanda ovozning
  // o'zbekcha EMASLIGI javobda ochiq aytiladi ("o'zbekcha gapirdim" DEMA).
  let sayVoice = String(a.voice || '').trim();
  let voiceSource = '';
  let voiceWarn = '';
  let uzMp3 = '';
  if (text && !sayVoice && a.edge !== false) {
    try {
      const edge = require('./edge-tts');
      const mp3 = await edge.synthesize(text, String(a.uz_voice || 'uz-UZ-SardorNeural'),
        { prosody: edge.prosodyFor(), timeoutMs: 12000 });
      if (mp3 && mp3.length > 512) {
        uzMp3 = path.join(os.tmpdir(), `aisuhbat-uz-${Date.now()}.mp3`);
        fs.writeFileSync(uzMp3, mp3);
        voiceSource = 'edge';
        sayVoice = String(a.uz_voice || 'uz-UZ-SardorNeural');
      }
    } catch (e) { voiceWarn = 'Edge o‘zbek ovozi olinmadi: ' + e.message; }
  }
  if (text && !uzMp3 && !String(a.voice || '').trim()) {
    try {
      const mtts = require('./mac-tts');
      const list = await mtts.listVoices();
      sayVoice = mtts.pickVoice(list, 'uz') || '';
      const row = list.find((v) => v.name === sayVoice);
      voiceSource = 'say';
      if (row && !/^(tr|uz)/i.test(row.lang || '')) {
        voiceWarn = (voiceWarn ? voiceWarn + ' ' : '')
          + `Bu Mac’da o‘zbek/turkcha ovoz YO‘Q — “${sayVoice}” (${row.lang}) o‘qidi, `
          + 'ya’ni talaffuz o‘zbekcha EMAS. “O‘zbekcha gapirdim” DEMA: haqiqiy '
          + 'o‘zbek ovozi uchun internet (Edge) kerak, yoki System Settings › Accessibility '
          + '› Spoken Content dan Turkish → Yelda ovozini yuklash kerak.';
      }
    } catch (_) { sayVoice = ''; voiceSource = 'say'; }
  } else if (text && String(a.voice || '').trim()) { voiceSource = 'say'; }
  const sayArgs = ['-r', '170'];
  if (sayVoice) sayArgs.push('-v', sayVoice);
  sayArgs.push('--', text);
  const toPlay = audio || uzMp3;
  const player = toPlay
    ? ['/usr/bin/afplay', [toPlay]]
    : (text
      ? ['/usr/bin/say', sayArgs]
      : ['/usr/bin/afplay', [path.join(SOUND_DIR, 'Ping.aiff')]]);

  // Uzun matn yarmida KESILMASIN: yozuv oynasi o'lchov uchun 12 soniya yetadi,
  // lekin gapning O'ZI oxirigacha aytilishi kerak (1.25.0 da `say` 17 soniyada
  // o'ldirilib `played:false` qaytardi va gapning dumi yo'qoldi).
  const playMs = (audio || uzMp3)
    ? 15 * 60 * 1000
    : Math.max((secs + 5) * 1000, (Math.ceil((text.length || 1) / 9) + 12) * 1000);

  // 1 soniya jimlik (tag), keyin ovoz — ikkisi BIR yozuvda, shuning uchun
  // xona shovqini ikkisiga ham bir xil ta'sir qiladi.
  let recErr = null;
  const recP = jxa(REC_JS, [tmp, secs], (secs + 15) * 1000).catch((e) => { recErr = e; return ''; });
  await new Promise((r) => setTimeout(r, 1000));
  let played = true;
  try { await run(player[0], player[1], { timeout: playMs }); }
  catch (_) { played = false; }
  // Edge'dan yasalgan vaqtinchalik o'zbek mp3 chalingach o'chiriladi (fayl qolib ketmasin).
  if (uzMp3) { try { fs.unlinkSync(uzMp3); } catch (_) {} }
  const recOut = await recP;

  let rj = null;
  try { rj = JSON.parse(String(recOut).trim().split('\n').pop()); } catch (_) {}
  if (!rj || rj.ok !== true) {
    try { fs.unlinkSync(tmp); } catch (_) {}
    const denied = rj && rj.why === 'mic_denied';
    return {
      ok: false, heard: null, needs_user: denied, output_volume: vol, muted,
      note: denied
        ? 'Mikrofon ruxsati yo‘q, shuning uchun ovoz chiqqanini TEKSHIRIB BO‘LMADI. '
          + 'Sozlamalar → Maxfiylik → Mikrofon da AI Suhbat’ga ruxsat bering. '
          + '"Ovoz chiqdi" DEMA — buni hali bilmayman.'
        : 'Mikrofondan yozib bo‘lmadi' + (recErr ? ` (${String(recErr.message).slice(0, 120)})` : '')
          + '. Ovoz chiqqanini tasdiqlay olmadim — "chiqdi" DEMA.',
    };
  }

  const w = wavWindows(tmp);
  try { fs.unlinkSync(tmp); } catch (_) {}
  if (!w || w.windows.length < 8) {
    return { ok: false, heard: null, output_volume: vol, muted,
      note: 'Yozuv juda qisqa yoki o‘qilmadi — ovoz chiqqanini tasdiqlay olmadim.' };
  }

  const all = w.windows.map((x) => x.rms);
  const nBase = Math.max(4, Math.min(10, Math.floor(all.length * 0.22)));
  const base = all.slice(0, nBase).sort((x, y) => x - y)[Math.floor(nBase / 2)];
  const rest = all.slice(nBase);
  const loud = rest.slice().sort((x, y) => y - x).slice(0, Math.max(1, Math.round(rest.length / 4)));
  const active = loud.reduce((s, v) => s + v, 0) / loud.length;
  const ratio = base > 0 ? active / base : 0;
  const dbGain = Math.round((db(active) - db(base)) * 10) / 10;
  const heard = active > 0.008 && dbGain >= 6;

  let note;
  if (heard) {
    note = `Ovoz ROSTDAN karnaydan chiqdi va mikrofon uni eshitdi: jimlik ${db(base)} dB, `
      + `ovoz ${db(active)} dB — ${dbGain} dB balandroq.`;
  } else if (muted) {
    note = 'Ovoz chiqmadi: tizim ovozi O‘CHIRILGAN (muted). Avval ovozni yoqish kerak.';
  } else if (vol !== null && vol <= 8) {
    note = `Ovoz chiqmadi yoki juda past: chiqish darajasi ${vol}. Darajani ko‘tarib qayta sinang.`;
  } else {
    note = `Mikrofon ovozni ESHITMADI (jimlik ${db(base)} dB, eng baland ${db(active)} dB, farq ${dbGain} dB). `
      + 'Sabab: ovoz boshqa qurilmaga (quloqchin/HDMI) ketgan, karnay ishlamayapti, '
      + 'yoki mikrofon o‘chirilgan. "Ovoz chiqdi" DEMA.';
  }

  return {
    ok: true, heard, played, spoke: text || null, voice: sayVoice || null,
    voice_source: voiceSource || null, voice_note: voiceWarn || null,
    played_file: audio || null,
    silence_db: db(base), sound_db: db(active), gain_db: dbGain,
    ratio: Math.round(ratio * 10) / 10,
    output_volume: vol, alert_volume: alert, muted,
    windows: all.length, note,
  };
}

/* ---------- 2. sound_settings — darajalarni o'qish/qo'yish ---------- */
const SOUND_WHAT = {
  output: { uz: 'chiqish ovozi', get: 'output volume', set: 'output volume' },
  input: { uz: 'mikrofon darajasi', get: 'input volume', set: 'input volume' },
  alert: { uz: 'ogohlantirish ovozi darajasi', get: 'alert volume', set: 'alert volume' },
};

async function readVolumes() {
  const s = await osaArgs('get volume settings');
  const m = /output volume:(-?\d+).*?input volume:(-?\d+).*?alert volume:(-?\d+).*?output muted:(true|false)/i.exec(s);
  if (!m) return null;
  return { output: Number(m[1]), input: Number(m[2]), alert: Number(m[3]), muted: m[4] === 'true' };
}

async function soundSettings(a = {}) {
  const what = String(a.what || '').toLowerCase().trim();

  if (what === 'balance') {
    return { ok: false, applied: false, verified: false, needs_user: true,
      note: 'Chap/o‘ng ovoz balansi `com.apple.universalaccess` domenida — uni macOS '
        + 'tizim himoyasi (SIP) qulflagan, KOD BILAN o‘zgartirib bo‘lmaydi. '
        + '`access_setting({item:"audio_balance"})` bo‘limni ochadi. "Surdim" DEMA.' };
  }
  if (what === 'alert_sound') {
    return { ok: false, applied: false, verified: false, needs_user: true,
      sounds: fs.existsSync(SOUND_DIR) ? fs.readdirSync(SOUND_DIR).map((f) => f.replace(/\.aiff$/i, '')) : [],
      note: 'Ogohlantirish OVOZINI (Ping/Glass/…) kod bilan almashtirib bo‘lmaydi — '
        + 'o‘lchandi: `defaults write com.apple.sound.beep.sound` "Rep argument is not a dictionary" '
        + 'xatosini beradi. Ovoz bo‘limini ochib o‘zingiz tanlaysiz. "O‘zgartirdim" DEMA. '
        + 'Ovozni ESHITIB ko‘rish uchun `play_sound` ishlatiladi.' };
  }

  const now = await readVolumes();
  if (!now) return { ok: false, note: 'Ovoz sozlamalari o‘qilmadi.' };

  if (a.value === undefined || a.value === null || a.value === '' || !what) {
    return { ok: true, ...now, note: 'Hozirgi darajalar (0–100).' + (now.muted ? ' Ovoz O‘CHIRILGAN.' : '') };
  }

  const it = SOUND_WHAT[what];
  if (!it) return { ok: false, note: `Bilmadim: "${what}". Mumkin: output, input, alert, balance, alert_sound.` };
  const val = Number(a.value);
  if (!(val >= 0 && val <= 100)) return { ok: false, note: 'Daraja 0–100 orasida bo‘lishi kerak.' };

  // Daraja qo'yilganda ovoz ham YOQILADI (1.15.4 saboqi: mute ostida daraja ma'nosiz).
  if (what === 'output' && now.muted && val > 0) {
    try { await osaArgs('set volume without output muted'); } catch (_) {}
  }
  try { await osaArgs(`set volume ${it.set} ${val}`); }
  catch (e) { return { ok: false, applied: false, note: `Qo‘yilmadi: ${String(e.message).slice(0, 140)}` }; }

  const after = await readVolumes();          // QAYTA O'QILADI
  const got = after ? after[what] : null;
  const verified = got !== null && Math.abs(got - val) <= 3;
  return {
    ok: verified, applied: true, verified, item: it.uz, asked: val, now: got, ...(after || {}),
    note: verified
      ? `${it.uz} ${got} ga qo‘yildi (qayta o‘qib tekshirildi).`
      : `${it.uz} ${val} ga qo‘yilishi so‘raldi, lekin qayta o‘qiganda ${got} chiqdi — `
        + '"qo‘ydim" DEMA. Ovoz boshqa qurilmaga ketgan bo‘lishi mumkin.',
  };
}

/* ---------- 3. play_sound — tizim ovozini ESHITTIRISH ---------- */
async function playSound(a = {}) {
  const have = fs.existsSync(SOUND_DIR) ? fs.readdirSync(SOUND_DIR).filter((f) => /\.aiff$/i.test(f)) : [];
  const names = have.map((f) => f.replace(/\.aiff$/i, ''));
  const want = String(a.name || '').trim();
  if (!want) return { ok: true, sounds: names, note: 'Mavjud tizim ovozlari. Birini `name` bilan chaldiraman.' };

  const hit = names.find((n) => n.toLowerCase() === want.toLowerCase())
    || names.find((n) => n.toLowerCase().startsWith(want.toLowerCase()));
  if (!hit) return { ok: false, sounds: names, note: `"${want}" nomli tizim ovozi yo‘q. Yo‘lni TO‘QIMAYMAN.` };

  const vols = await readVolumes().catch(() => null);
  if (vols && vols.muted) {
    return { ok: false, played: false, muted: true, sound: hit,
      note: `${hit} chaldirilmadi: tizim ovozi O‘CHIRILGAN. "Chaldim" DEMA.` };
  }
  try { await run('/usr/bin/afplay', [path.join(SOUND_DIR, `${hit}.aiff`)], { timeout: 15000 }); }
  catch (e) { return { ok: false, played: false, sound: hit, note: `Chaldirilmadi: ${String(e.message).slice(0, 140)}` }; }
  return { ok: true, played: true, sound: hit, output_volume: vols ? vols.output : null,
    note: `${hit} chaldirildi. Rostdan eshitilganini tekshirish uchun — `
      + '`sound_check` (mikrofon bilan o‘lchaydi).' };
}

module.exports = {
  soundCheck, soundSettings, playSound,
  wavWindows, db, readVolumes, SOUND_DIR, SOUND_WHAT, REC_JS,
};
