// Regression tests for the 1.9.2 bug sweep.
//
// One test per defect, named after the symptom a person would have noticed rather than the
// line that was wrong — if one of these fails again, the failure message should say what
// broke for him, not what broke in the code.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

let pass = 0, fail = 0;
const t = (n, f) => { try { f(); console.log('  ok   ' + n); pass++; }
  catch (e) { console.log('  FAIL ' + n + '\n       ' + e.message); fail++; } };
const pending = [];
const ta = (n, f) => pending.push(async () => {
  try { await f(); console.log('  ok   ' + n); pass++; }
  catch (e) { console.log('  FAIL ' + n + '\n       ' + e.message); fail++; }
});

const dates = require('../lib/dates');
const memory = require('../lib/memory');
const sessionsLib = require('../lib/sessions');
const log = require('../lib/log');
const claude = require('../lib/claude');
const edge = require('../lib/edge-tts');
const macUi = require('../lib/mac-ui');
const actions = require('../lib/mac-actions');
const src = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const mainSrc = src('main.js');
const appSrc = src('renderer/app.js');
const engSrc = src('renderer/engines.js');
const storeSrc = src('lib/store.js');
const permSrc = src('lib/permissions.js');
const ttsSrc = src('lib/mac-tts.js');
const gemSrc = src('lib/gemini.js');
const logSrc = src('lib/log.js');

console.log('\nfixes — topilgan kamchiliklar qaytib kelmasligi uchun');

// ---------- dates: a day is the day on his clock ----------

t('kechqurungi suhbat ertangi/kechagi kunga yozilmaydi', () => {
  // 01:00 local in Tashkent is 20:00 UTC the previous day. The journal must say today.
  const late = new Date(2026, 11, 7, 1, 0, 0);
  assert.strictEqual(dates.dayKey(late), '2026-12-07');
  assert.notStrictEqual(dates.dayKey(late), late.toISOString().slice(0, 10) === '2026-12-07' ? 'x' : late.toISOString().slice(0, 10));
});

t('UTC belgisi mahalliy kunga to‘g‘ri aylantiriladi', () => {
  const iso = new Date(2026, 11, 7, 1, 0, 0).toISOString();
  assert.strictEqual(dates.dayKeyOf(iso), '2026-12-07');
  assert.strictEqual(dates.dayKeyOf('2026-03-04'), '2026-03-04');  // already a day key
  assert.strictEqual(dates.dayKeyOf(''), '');
});

t('xotira sanalari mahalliy kun bilan yoziladi', () => {
  assert.strictEqual(memory.makeFact('x').date, dates.dayKey());
  assert.ok(!/toISOString\(\)\.slice\(0, 10\)/.test(src('lib/memory.js')), 'hali ham UTC sanasi');
});

t('ketma-ket kunlar hisobi UTC bilan buzilmaydi', () => {
  const now = new Date(2026, 11, 7, 9, 0, 0);
  const lateLastNight = new Date(2026, 11, 7, 1, 0, 0).toISOString();
  const theDayBefore = new Date(2026, 11, 6, 23, 0, 0).toISOString();
  const st = sessionsLib.stats([{ startedAt: lateLastNight }, { startedAt: theDayBefore }], now);
  assert.strictEqual(st.streak, 2, 'tungi suhbat ketma-ketlikni uzdi');
});

// ---------- memory ----------

t('eski suhbatni qayta o‘rganish hisobni shishirmaydi', () => {
  const base = memory.applyExtraction(memory.empty(), { summary: 'bugun montaj qildik', mood: 'tinch' }).memory;
  assert.strictEqual(base.stats.sessions, 1);
  assert.strictEqual(base.journal.length, 1);
  const again = memory.applyExtraction(base, { summary: 'bugun montaj qildik', mood: 'tinch' }, { replay: true }).memory;
  assert.strictEqual(again.stats.sessions, 1, 'qayta o‘rganish yangi suhbat deb sanaldi');
  assert.strictEqual(again.journal.length, 1, 'kundalikka ikkinchi marta yozildi');
  assert.strictEqual(again.moods.length, base.moods.length, 'kayfiyat ikki marta yozildi');
});

t('bir xil xulosa ikki marta kundalikka tushmaydi', () => {
  let m = memory.applyExtraction(memory.empty(), { summary: 'bir xil gap' }).memory;
  m = memory.applyExtraction(m, { summary: 'bir xil gap' }).memory;
  assert.strictEqual(m.journal.length, 1);
});

t('qo‘lda qo‘shilgan fakt takrorlanmaydi va chegaradan oshmaydi', () => {
  const i = mainSrc.indexOf("ipcMain.handle('memory:addFact'");
  const body = mainSrc.slice(i, mainSrc.indexOf('\n});', i));
  assert.ok(/sameFact/.test(body), 'takror tekshirilmaydi');
  assert.ok(/MAX_FACTS/.test(body), 'chegara qo‘yilmagan');
});

t('xotirani saqlash xatosi tushunarli javob qaytaradi', () => {
  const i = mainSrc.indexOf("ipcMain.handle('memory:export'");
  const body = mainSrc.slice(i, mainSrc.indexOf('\n});', i));
  assert.ok(/try \{[\s\S]*writeFileSync[\s\S]*catch/.test(body), 'yozish xatosi ushlanmagan');
});

// ---------- sessions ----------

ta('bir soniyada boshlangan ikki suhbat bir-birini o‘chirmaydi', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'suhbat-test-'));
  sessionsLib.init(dir);
  const at = new Date().toISOString();
  const a = sessionsLib.save({ transcript: [{ role: 'user', text: 'birinchi' }], startedAt: at });
  const b = sessionsLib.save({ transcript: [{ role: 'user', text: 'ikkinchi' }], startedAt: at });
  assert.notStrictEqual(a.id, b.id, 'ikkala suhbat bir xil nom oldi');
  assert.strictEqual(sessionsLib.get(a.id).transcript[0].text, 'birinchi', 'birinchi suhbat yo‘qoldi');
  assert.strictEqual(sessionsLib.get(b.id).transcript[0].text, 'ikkinchi');
});

t('suhbat nomi papkadan tashqariga chiqa olmaydi', () => {
  sessionsLib.init(fs.mkdtempSync(path.join(os.tmpdir(), 'suhbat-id-')));
  for (const bad of ['../../etc/passwd', 'a/b', '..', 'x/../../y']) {
    assert.throws(() => sessionsLib.get(bad), /bad id/, `${bad} o‘tib ketdi`);
    assert.throws(() => sessionsLib.update(bad, {}), /bad id/, `${bad} yozishga o‘tdi`);
    assert.throws(() => sessionsLib.remove(bad), /bad id/, `${bad} o‘chirishga o‘tdi`);
  }
});

ta('tarix ro‘yxati har safar hamma faylni qayta o‘qimaydi', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'suhbat-test-'));
  sessionsLib.init(dir);
  for (let i = 0; i < 20; i++) {
    sessionsLib.save({ transcript: [{ role: 'user', text: 'x'.repeat(500) }], startedAt: new Date(Date.now() - i * 1000).toISOString() });
  }
  const first = sessionsLib.list();
  let reads = 0;
  const real = fs.readFileSync;
  fs.readFileSync = function (p, ...rest) { if (String(p).endsWith('.json')) reads++; return real.call(fs, p, ...rest); };
  try { sessionsLib.list(); } finally { fs.readFileSync = real; }
  assert.strictEqual(first.length, 20);
  assert.strictEqual(reads, 0, `ikkinchi ro‘yxatda ${reads} fayl qayta o‘qildi`);
});

// ---------- the daily reminder ----------

t('eslatma Mac uyquda bo‘lsa ham yo‘qolmaydi, lekin kuniga bir marta', () => {
  const i = mainSrc.indexOf('function checkReminder');
  const body = mainSrc.slice(i, mainSrc.indexOf('\n}', i));
  assert.ok(!/hhmm !== s\.reminderTime/.test(body), 'hali ham aniq daqiqa talab qilinadi');
  assert.ok(/nowMin < due \|\| nowMin >= due \+ 120/.test(body), 'kechikkan eslatma uchun oyna yo‘q');
  assert.ok(/dates\.dayKey\(now\)/.test(body), 'kun UTC bo‘yicha hisoblanyapti');
});

// ---------- audio ----------

t('mikrofon boshqa chastotada ochilsa ovoz qayta namunalanadi', () => {
  assert.ok(/function resamplePcm16/.test(appSrc), 'qayta namunalash yo‘q');
  const i = appSrc.indexOf('this.node.port.onmessage');
  const body = appSrc.slice(i, i + 900);
  assert.ok(/this\.rateUsed !== this\.rate/.test(body) && /resamplePcm16/.test(body),
    'chastota mos kelmasa ham xom ovoz yuborilyapti');
});

t('qayta namunalash haqiqatan uzunlikni o‘zgartiradi', () => {
  // 48 kHz -> 16 kHz must give a third of the samples, or the WAV header lies again.
  const m = /function resamplePcm16[\s\S]*?\n  }\n/.exec(appSrc);
  assert.ok(m, 'funksiya topilmadi');
  const fn = new Function('return ' + m[0].trim())();
  const src48 = new Int16Array(4800);
  for (let i = 0; i < src48.length; i++) src48[i] = Math.round(Math.sin(i / 10) * 10000);
  const out = new Int16Array(fn(src48.buffer, 48000, 16000));
  assert.strictEqual(out.length, 1600, `48k->16k ${out.length} ta namuna berdi`);
  assert.ok(Math.abs(out[0] - src48[0]) < 200, 'birinchi namuna buzildi');
});

t('80 qatordan keyin jonli subtitr muzlab qolmaydi', () => {
  const i = appSrc.indexOf('function captionLine');
  const body = appSrc.slice(i, appSrc.indexOf('\n  }', i));
  assert.ok(/captions\.userEl === gone/.test(body) && /captions\.aiEl === gone/.test(body),
    'o‘chirilgan elementga havola saqlanib qolyapti');
});

t('ovoz darajasi har kadrda emas, ekran tezligida chiziladi', () => {
  const i = appSrc.indexOf('function orbPulse');
  const body = appSrc.slice(i, appSrc.indexOf('\n  }', i));
  assert.ok(/requestAnimationFrame/.test(body), 'har bir audio bo‘lagida layout qayta hisoblanyapti');
});

// ---------- session lifecycle ----------

t('muvaffaqiyatsiz boshlanish avtopilotni abadiy to‘xtatmaydi', () => {
  const i = appSrc.indexOf('async function startSession');
  const body = appSrc.slice(i, appSrc.indexOf('\n  }\n', i));
  const raise = body.indexOf('markSession(true)');
  assert.ok(raise > 0, 'bayroq umuman ko‘tarilmaydi');
  assert.ok(body.slice(0, raise).includes('return;'), 'bayroq tekshiruvlardan oldin ko‘tarilgan');
  assert.ok(/session = null; markSession\(false\)/.test(body), 'xatolikda bayroq tushirilmaydi');
});

t('yozma rejimdan keyin ovozli suhbatda yozuv qatori chiqmaydi', () => {
  const i = appSrc.indexOf('async function endSession');
  const body = appSrc.slice(i, appSrc.indexOf('\n  }\n', i));
  assert.ok(/typingOn = false/.test(body), 'typingOn tozalanmaydi');
});

t('xotira saqlanayotganda boshlangan yangi suhbat o‘chib ketmaydi', () => {
  const i = appSrc.indexOf('async function endSession');
  const body = appSrc.slice(i, appSrc.indexOf('\n  }\n', i));
  assert.ok(/myEnd === endSeq && !session/.test(body), 'transcript shartsiz tozalanyapti');
});

t('mikrofonni yoqqanda holat qatori tiklanadi', () => {
  const i = appSrc.indexOf('function applyMute');
  const body = appSrc.slice(i, appSrc.indexOf('\n  }', i));
  assert.ok(/else if \(session\)/.test(body), 'yoqilgandan keyin "Mikrofon o‘chiq" qolib ketadi');
});

t('zaxira dvigatel ishga tushgach gapirishga ham, yozishga ham tayyor', () => {
  // The regression that shipped: start() returned early from inside a try and left `busy`
  // stuck on. Test the behaviour itself, not the shape of the code.
  const { BackupSession } = require('../renderer/engines.js');
  const ctx = { setOrb() {}, setStatus() {}, toast() {}, caption() {}, pushTranscript() {},
    player: { playing: false, stop() {} }, settings: () => ({}), api: {} };
  const s2 = new BackupSession({ brain: async () => ({ ok: true, reply: '', lang: 'uz' }) }, ctx);
  return s2.start().then(() => {
    assert.strictEqual(s2.busy, false, 'busy=true qolib ketdi — gapirish ham, yozish ham ishlamaydi');
    assert.strictEqual(s2.active, true);
  });
});

t('yopilgan suhbat busy holatida qolmaydi', () => {
  assert.ok(/close\(\) \{ this\.active = false;[^}]*this\.busy = false/.test(engSrc),
    'close() busy ni tozalamaydi');
});

// ---------- Claude ----------

t('limitga urilganda arzonroq modelga o‘tadi', () => {
  const cl = src('lib/claude.js');
  const i = cl.indexOf('for (const m of models)');
  const body = cl.slice(i, cl.indexOf('\n  }\n  throw lastErr', i));
  assert.ok(/if \(attempt < 2\) \{ await new Promise[\s\S]*?continue; \}\s*\n\s*break;/.test(body),
    '429 da keyingi model sinalmaydi');
});

t('uzun natija modelga buzuq JSON bo‘lib bormaydi', () => {
  const big = { text: 'x'.repeat(20000) };
  const b = claude.toolResultBlock('id1', { result: big });
  assert.ok(b.content.length < 12200);
  assert.ok(/qisqartirildi/.test(b.content), 'qisqartirilgani aytilmagan');
});

t('vositalar siklida tarmoq uzilsa bir marta qayta urinadi', () => {
  const cl = src('lib/claude.js');
  const i = cl.indexOf('async function chatAgent');
  const body = cl.slice(i, cl.indexOf('\n}\n', i));
  assert.ok(/netRetries/.test(body), 'qayta urinish yo‘q');
  assert.ok(/round--/.test(body), 'qayta urinish qadam budjetini yeyapti');
  assert.ok(/timeoutMs: 20000, fallbacks: \[\]/.test(body), 'yakuniy jumla uchun chegara yo‘q');
});

t('javob tokenlar tugab uzilsa shunday deyiladi', () => {
  const cl = src('lib/claude.js');
  assert.ok(/stop_reason === 'max_tokens'/.test(cl), 'uzilgan javob to‘liqdek qaytarilyapti');
});

// ---------- Mac control ----------

t('kichraytirilgan ekran rasmi uchun koordinata izohi to‘g‘ri', () => {
  const ui = src('lib/mac-ui.js');
  const i = ui.indexOf('async function lookScreen');
  const body = ui.slice(i, ui.indexOf('\n}', i));
  assert.ok(/KO‘PAYTIR/.test(body), 'kichraytirilganda ham "koordinata = koordinata" deyilyapti');
  assert.ok(/pixelWidth/.test(body), 'rasm eni o‘lchanmaydi — sips ishlamasa masshtab yolg‘on bo‘ladi');
  assert.ok(/finally \{\s*\n\s*try \{ fs\.unlinkSync\(out\)/.test(body), 'vaqtinchalik rasm o‘chirilmay qolishi mumkin');
});

t('ko‘p qatorli xabar yarmida yuborilmaydi', () => {
  const ui = src('lib/mac-ui.js');
  const i = ui.indexOf('async function type(');
  const body = ui.slice(i, ui.indexOf('\n}', i));
  assert.ok(/split\(\/\\r\?\\n\/\)/.test(body), 'matn qatorlarga bo‘linmaydi');
  // 1.50.0: matn buferxona orqali BIR martada qo'yiladi (yangi qator Enter bo'lib yuborilmaydi);
  // harfma-harf zaxira yo'lida esa shift+Return qoladi.
  assert.ok(/typeExact/.test(body), 'type() aniq yozish yo‘lidan o‘tmayapti');
  assert.ok(/key code 36 using \{shift down\}/.test(ui.slice(ui.indexOf('async function typeByKeyboard'))), 'zaxira yo‘lida yangi qator Enter bo‘lib yuboriladi');
});

t('varaqlash ko‘rinadigan darajada bo‘ladi', () => {
  const ui = src('lib/mac-ui.js');
  const i = ui.indexOf('async function scroll(');
  const body = ui.slice(i, ui.indexOf('\n}', i));
  assert.ok(/\* 40/.test(body), 'g‘ildirak hamon piksel hisobida — 5 piksel hech narsa emas');
});

t('tugma takrorlashda oxirgi kutish yo‘q', () => {
  const ui = src('lib/mac-ui.js');
  assert.ok(/if \(i < n - 1\) await sleep\(40\)/.test(ui), 'oxirgi bosishdan keyin ham kutyapti');
});

t('vaqtinchalik fayllar bir-birini o‘chirmaydi', () => {
  for (const f of ['lib/mac-ui.js', 'lib/mac-ocr.js', 'lib/permissions.js']) {
    const s = src(f);
    assert.ok(/function tmpTag\(\)/.test(s), `${f}: noyob nom yo‘q`);
    assert.ok(!/\$\{Date\.now\(\)\}\.(png|js)`/.test(s), `${f}: hamon faqat vaqt bilan nomlanyapti`);
  }
});

t('ovoz nomi SSML ichida xavfsiz joylashtiriladi', () => {
  const ssml = edge.buildSsml('salom', 'uz-UZ-Sardor"/><x a="', { rate: '+0%', pitch: '+0Hz', volume: '+0%' });
  assert.ok(!/name="uz-UZ-Sardor"\/>/.test(ssml), 'ovoz nomi qochirilmagan');
  assert.ok(/&quot;/.test(ssml), 'qo‘shtirnoq qochirilmagan');
});

// ---------- the sandbox ----------

ta('ruxsat berilgan papkadagi havola orqali maxfiy joyga yozib bo‘lmaydi', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'suhbat-sandbox-'));
  const allowed = path.join(base, 'Desktop');
  const outside = path.join(base, 'maxfiy');
  fs.mkdirSync(allowed); fs.mkdirSync(outside);
  fs.symlinkSync(outside, path.join(allowed, 'havola'));
  const ctx = { writeRoots: () => [allowed], getIndex: () => null, getApps: () => null };
  let escaped = false;
  try {
    await actions.execute('write_text_file', { file: path.join(allowed, 'havola', 'parol.txt'), text: 'x' }, ctx);
    escaped = true;
  } catch (_) {}
  assert.ok(!escaped, 'havola orqali qum qutisidan chiqib ketildi');
  assert.ok(!fs.existsSync(path.join(outside, 'parol.txt')), 'fayl tashqarida yaratildi');
  // and the ordinary case still works
  const r = await actions.execute('write_text_file', { file: path.join(allowed, 'oddiy.txt'), text: 'salom' }, ctx);
  assert.ok(r.written, 'oddiy yozish ham bloklandi');
});

// ---------- performance ----------

ta('diagnostika jurnali butun faylni o‘qimaydi', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'suhbat-log-'));
  log.init(dir);
  for (let i = 0; i < 3000; i++) log.info('t', 'qator ' + i);
  const tail = log.tail(50).split('\n');
  assert.strictEqual(tail.length, 50);
  assert.ok(/qator 2999/.test(tail[49]), 'oxirgi qator emas: ' + tail[49]);
  assert.ok(/readSync/.test(logSrc), 'hamon butun fayl o‘qilyapti');
  assert.ok(!/rotateIfNeeded\(\);\n/.test(logSrc), 'har qatorda statSync qilinyapti');
});

t('ekran ruxsati har chizishda qaytadan tekshirilmaydi', () => {
  assert.ok(/screenProbeCache/.test(permSrc), 'natija saqlanmaydi');
  assert.ok(/probeScreen\(\{ force: true \}\)/.test(permSrc), 'ruxsat so‘ragandan keyin eski natija qaytadi');
  assert.ok(/renderPerms\(\{ force: true \}\)/.test(appSrc), '"Qayta tekshirish" eski natijani ko‘rsatadi');
});

t('har bir jumla uchun ovozlar ro‘yxati qayta o‘qilmaydi', () => {
  assert.ok(/voiceCache/.test(ttsSrc), 'ovozlar ro‘yxati keshlanmaydi');
  assert.ok(/listVoices\(\{ fresh: true \}\)/.test(mainSrc), 'yangi yuklangan ovoz ko‘rinmay qoladi');
});

t('jurnal yozuvi asosiy jarayonni kutib turmaydi', () => {
  assert.ok(/ipcRenderer\.send\('log:write'/.test(src('preload.js')), 'hamon invoke ishlatilyapti');
  assert.ok(/ipcMain\.on\('log:write'/.test(mainSrc), 'asosiy jarayon send ni eshitmaydi');
});

// ---------- startup & lifecycle ----------

t('birinchi ishga tushishda oyna mikrofon so‘rovidan oldin ochiladi', () => {
  const i = mainSrc.indexOf('app.whenReady()');
  const body = mainSrc.slice(i, mainSrc.indexOf('app.on(\'before-quit\'', i));
  assert.ok(body.indexOf('createWindow();') < body.indexOf('askForMediaAccess'),
    'mikrofon so‘rovi oynadan oldin — birinchi ochilishda bo‘sh ekran');
  assert.ok(!/await systemPreferences\.askForMediaAccess/.test(body), 'so‘rov hamon kutilyapti');
});

t('chiqishda taymerlar to‘xtatiladi', () => {
  const i = mainSrc.indexOf("app.on('will-quit'");
  const body = mainSrc.slice(i, mainSrc.indexOf('\n  });', i));
  assert.ok(/clearInterval\(reminderTimer\)/.test(body) && /clearInterval\(autopilotTimer\)/.test(body));
});

t('javobsiz tasdiq kartasi yo‘qoladi', () => {
  assert.ok(/hamdard:confirmExpired/.test(mainSrc), 'asosiy jarayon vaqt tugaganini aytmaydi');
  assert.ok(/hamdard:confirmExpired/.test(appSrc), 'karta ekranda qolib ketadi');
});

t('dastur ro‘yxati kerak bo‘lganda o‘zi yuklanadi', () => {
  const i = mainSrc.indexOf('async function runTool');
  const body = mainSrc.slice(i, mainSrc.indexOf('\n}', i));
  assert.ok(/appsCache = macIndex\.listApps\(\)/.test(body), 'bo‘sh ro‘yxat uzatilyapti');
});

// ---------- settings ----------

t('sozlamalar nusxasi keshni o‘zgartirib yubormaydi', () => {
  assert.ok(/function copy\(o\)/.test(storeSrc), 'chuqur nusxa yo‘q');
  assert.ok(/return copy\(settingsCache\)/.test(storeSrc), 'hamon sayoz nusxa qaytarilyapti');
});

// ---------- Gemini ----------

t('kalitni tekshirish cheksiz osilib qolmaydi', () => {
  const i = gemSrc.indexOf('async function listModels');
  const body = gemSrc.slice(i, gemSrc.indexOf('\n}', i));
  assert.ok(/AbortController/.test(body), 'vaqt chegarasi yo‘q');
});

t('vaqtinchalik Gemini xatosi butun javobni yo‘qotmaydi', () => {
  assert.ok(/res\.status === 429 \|\| res\.status >= 500/.test(gemSrc), 'qayta urinish yo‘q');
});



// ---------- 1.10.2: the permission that broke on every update, and talking too much ----------

t('o‘rnatuvchi ilovani avval yopadi, keyin bundle’ga tegadi', () => {
  // The signature was already stable across builds (self-signed cert, verified on his Mac:
  // the designated requirement is byte-identical in 1.9.4, 1.10.0 and 1.10.1). What broke
  // the grant was replacing and re-signing the bundle UNDER A RUNNING PROCESS.
  const mk = fs.readFileSync(require('path').join(__dirname, '..', 'build', 'mkpkg-update.py'), 'utf8');
  assert.ok(/^PREINSTALL = r/m.test(mk), 'preinstall skripti yo‘q');
  assert.ok(/<preinstall file="preinstall"\/>/.test(mk), 'preinstall paketda e’lon qilinmagan');
  const pre = mk.slice(mk.indexOf('PREINSTALL = r'), mk.indexOf('POSTINSTALL = r'));
  assert.ok(/tell application "AI Suhbat" to quit/.test(pre), 'avval chiroyli yopishga urinmaydi');
  assert.ok(/pkill -9 -x "AI Suhbat"/.test(pre), 'yopilmasa majburlamaydi');
  assert.ok(/pgrep -x "AI Suhbat"/.test(pre), 'yopilganini tekshirmaydi');
});

t('o‘rnatgandan keyin ilova foydalanuvchi nomidan qayta ochiladi', () => {
  const mk = fs.readFileSync(require('path').join(__dirname, '..', 'build', 'mkpkg-update.py'), 'utf8');
  const post = mk.slice(mk.indexOf('POSTINSTALL = r'));
  assert.ok(/launchctl asuser/.test(post), 'root nomidan ochilyapti yoki umuman ochilmayapti');
  assert.ok(/stat -f "%u" \/dev\/console/.test(post), 'kirgan foydalanuvchi aniqlanmayapti');
  // and the relaunch must come after the signing, not before
  assert.ok(post.indexOf('launchctl asuser') > post.indexOf('codesign --verify'),
    'imzolashdan oldin ochilyapti');
});

t('imzo sertifikat bilan qo‘yiladi (DR o‘zgarmasligi uchun)', () => {
  const mk = fs.readFileSync(require('path').join(__dirname, '..', 'build', 'mkpkg-update.py'), 'utf8');
  assert.ok(/--sign "\$CERT"/.test(mk), 'sertifikat bilan imzolanmayapti');
  assert.ok(/--sign - "\$APP"/.test(mk), 'ad-hoc zaxira yo‘li yo‘q');
});

t('javob faqat natijani aytadi — ortiqcha gap taqiqlangan', () => {
  const g = fs.readFileSync(path.join(__dirname, '..', 'lib', 'gemini.js'), 'utf8');
  const i = g.indexOf('const BREVITY');
  const block = g.slice(i, g.indexOf("].join", i));
  assert.ok(/FAQAT BUYURILGAN ISHNING NATIJASI/.test(block), 'asosiy qoida yo‘q');
  for (const banned of ['Albatta', 'Hozir ... qilaman', 'Yana nimadir kerakmi', 'Esda tuting']) {
    assert.ok(block.includes(banned), `taqiqlanmagan: “${banned}”`);
  }
  assert.ok(/Savol berma/.test(block), 'savol berish cheklanmagan');
});

t('qisqalik qoidasi har bir dvigatelga yetadi', () => {
  const g = fs.readFileSync(path.join(__dirname, '..', 'lib', 'gemini.js'), 'utf8');
  const gem = require('../lib/gemini');
  for (const engine of ['live', 'hybrid', 'backup', 'claude-text', 'claude-voice']) {
    const p2 = gem.buildSystemPrompt({ settings: { aiName: 'x', traits: {} }, memory: null, engine });
    assert.ok(/FAQAT BUYURILGAN ISHNING NATIJASI/.test(p2), `${engine}: qoida yetmagan`);
  }
  assert.ok(/lines\.push\('', BREVITY\)/.test(g), 'qoida oxirida qo‘shilmayapti');
});


// ---------- 1.10.3: naming an app the way he says it, and a transcript in the wrong script ----------

t('dastur nomini qanday aytsa ham topiladi', () => {
  const ix = require('../lib/mac-index');
  const apps = ['Adobe Premiere Pro 2026', 'Adobe After Effects 2026', 'Adobe Photoshop 2026',
    'Adobe Media Encoder 2026', 'Google Chrome', 'Telegram', 'Figma', 'AI Suhbat',
    'Montaj Avtopiloti', 'Maxon Cinema 4D 2026'].map(n => ({ name: n, path: '/Applications/' + n + '.app' }));
  const want = {
    'Premier Pro': 'Adobe Premiere Pro 2026',      // his spelling — the one that failed
    'premier': 'Adobe Premiere Pro 2026',
    'Premiere': 'Adobe Premiere Pro 2026',
    'pr': 'Adobe Premiere Pro 2026',
    'Adobe Premiere Pro 2026': 'Adobe Premiere Pro 2026',
    'ae': 'Adobe After Effects 2026',
    'after effects': 'Adobe After Effects 2026',
    'fotoshop': 'Adobe Photoshop 2026',
    'brauzer': 'Google Chrome',
    'telegram': 'Telegram',
    'montaj avtopiloti': 'Montaj Avtopiloti',
  };
  for (const [said, expected] of Object.entries(want)) {
    const r = ix.resolveApp(said, apps);
    assert.ok(r, `"${said}" uchun hech narsa topilmadi`);
    assert.strictEqual(r.app.name, expected, `"${said}" → ${r.app.name}`);
  }
  assert.strictEqual(ix.resolveApp('bunday dastur yo‘q', apps), null, 'yo‘q dastur topildi deb aytyapti');
});

t('open_app nomni o‘zi hal qiladi', () => {
  const m = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-actions.js'), 'utf8');
  const i = m.indexOf('async open_app(');
  const body = m.slice(i, m.indexOf('\n  },', i));
  assert.ok(/idx\.resolveApp/.test(body), 'nom moslashtirilmayapti');
  assert.ok(/asked: want/.test(body), 'qaysi dastur ochilgani aytilmayapti');
  const j = m.indexOf('async quit_app(');
  assert.ok(/idx\.resolveApp/.test(m.slice(j, m.indexOf('\n  },', j))), 'yopishda nom moslashtirilmayapti');
});

t('ko‘rsatma dastur nomini so‘ramaslikni aytadi', () => {
  const i = mainSrc.indexOf('function jarvisPromptBlock');
  const block = mainSrc.slice(i, mainSrc.indexOf('\n}', i));
  assert.ok(/DASTUR NOMI/.test(block), 'qoida yo‘q');
  assert.ok(/to‘liq nomini.*so‘rama/s.test(block), 'to‘liq nom so‘rash taqiqlanmagan');
});

t('o‘zbekcha gap koreyscha bo‘lib yozilmaydi', () => {
  const gem = require('../lib/gemini');
  // What his screenshot actually showed in place of a sentence of Uzbek.
  assert.strictEqual(gem.cleanTranscript({ text: '소미, 국문과 내산', lang: 'uz' }, 'm').text, '');
  assert.strictEqual(gem.cleanTranscript({ text: '你好世界', lang: 'uz' }, 'm').text, '');
  assert.strictEqual(gem.cleanTranscript({ text: 'مرحبا', lang: 'uz' }, 'm').text, '');
  // and real speech is untouched
  assert.strictEqual(gem.cleanTranscript({ text: 'Salom, qalaysan?', lang: 'uz' }, 'm').text, 'Salom, qalaysan?');
  assert.strictEqual(gem.cleanTranscript({ text: 'Open Premiere', lang: 'en' }, 'm').lang, 'en');
});

t('transkripsiya ko‘rsatmasi ikki tilni qat’iy belgilaydi', () => {
  const g = fs.readFileSync(path.join(__dirname, '..', 'lib', 'gemini.js'), 'utf8');
  const i = g.indexOf('async function transcribe');
  const body = g.slice(i, g.indexOf('const schema', i));
  assert.ok(/FAQAT ikki tilda/.test(body), 'til cheklovi yo‘q');
  assert.ok(/taxmin qilma/.test(body), 'shovqinda taxmin qilish taqiqlanmagan');
});

(async () => {
  for (const run of pending) await run();      // keep the count and the exit code honest
  
// ---------- 1.9.4: why replies felt slow ----------

t('asosiy ko‘rsatma va vositalar har safar qaytadan o‘qilmaydi', () => {
  const actions = require('../lib/mac-actions');
  const b = claude.buildBody({
    model: 'claude-sonnet-5-5', maxTokens: 100,
    messages: [{ role: 'user', content: 'salom' }],
    system: 'x'.repeat(5000), tools: claude.toClaudeTools(actions.TOOLS),
  });
  assert.ok(Array.isArray(b.system) && b.system[0].cache_control, 'ko‘rsatma keshlanmayapti');
  assert.ok(b.tools[b.tools.length - 1].cache_control, 'vositalar keshlanmayapti');
  assert.ok(!b.tools[0].cache_control, 'har bir vosita alohida belgilangan — faqat oxirgisi kerak');
});

t('qisqa ko‘rsatma keshlanmaydi (foydasi yo‘q)', () => {
  const b = claude.buildBody({ model: 'm', maxTokens: 10, messages: [], system: 'qisqa gap' });
  assert.strictEqual(typeof b.system, 'string');
});

t('model keshni rad etsa, o‘shanga boshqa yuborilmaydi', () => {
  const cl = src('lib/claude.js');
  assert.ok(/NO_CACHE\.add\(/.test(cl), 'rad etilganda o‘chirilmaydi');
  assert.ok((cl.match(/NO_CACHE\.add\(/g) || []).length >= 2, 'faqat bitta joyda tekshirilyapti');
});

t('ovoz xizmati javob bermasa bir daqiqa kutilmaydi', () => {
  const et = src('lib/edge-tts.js');
  assert.ok(/timeoutMs = 9000/.test(et), 'hamon 30 soniya kutyapti');
  assert.ok(!/timeoutMs = 30000/.test(et), 'eski chegara qolib ketgan');
});

t('ishlamaydigan ovoz manbai har jumlada qayta sinalmaydi', () => {
  const i = mainSrc.indexOf('function ttsOrder');
  const body = mainSrc.slice(i, mainSrc.indexOf('\n}', i));
  assert.ok(/ttsPreferred/.test(body), 'ishlagan manba eslab qolinmaydi');
  assert.ok(/TTS_RETRY_DEMOTED/.test(mainSrc), 'tarmoq tuzalsa ham eski manba qaytmaydi');
  // and an explicit choice must still be honoured exactly
  const explicit = mainSrc.slice(mainSrc.indexOf('function ttsOrder'), mainSrc.indexOf('function ttsWorked'));
  assert.ok(/want !== 'auto'\) return \[want\]/.test(explicit), 'foydalanuvchi tanlovi hurmat qilinmayapti');
});

t('javob birinchi jumladan boshlab aytiladi', () => {
  const { speakChunks } = require('../renderer/engines.js');
  const long = Array.from({ length: 8 }, (_, i) => `Bu ${i + 1}-jumla va u yetarlicha uzun bo‘lsin.`).join(' ');
  const c = speakChunks(long);
  assert.ok(c.length >= 2, 'uzun javob bitta bo‘lak bo‘lib qoldi');
  assert.ok(c[0].length < long.length / 2, 'birinchi bo‘lak juda katta — kutish kamaymaydi');
  assert.strictEqual(c.join(' '), long, 'matn yo‘qoldi yoki o‘zgardi');
});

t('qisqa javob bo‘laklarga bo‘linmaydi', () => {
  const { speakChunks } = require('../renderer/engines.js');
  assert.deepStrictEqual(speakChunks('Ha, qila olaman.'), ['Ha, qila olaman.']);
});

t('keyingi bo‘lak oldingisi yangrayotganda tayyorlanadi', () => {
  const i = engSrc.indexOf('    async speak(text, lang) {');
  const body = engSrc.slice(i, engSrc.indexOf('\n    }', i));
  assert.ok(/let pending = ask\(chunks\[0\]\)/.test(body), 'birinchi so‘rov oldindan yuborilmaydi');
  const nextAt = body.indexOf('pending = i + 1');
  const playAt = body.indexOf('await this.c.player.playMp3');
  assert.ok(nextAt > 0 && nextAt < playAt, 'keyingi bo‘lak faqat ijrodan keyin so‘ralyapti');
});

console.log(`\n${pass} ok, ${fail} fail`);
  process.exitCode = fail ? 1 : 0;
})();
