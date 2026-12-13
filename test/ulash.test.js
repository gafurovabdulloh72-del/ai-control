// 1.16 ULASH testlari: beshta modul (queue, handsfree, carvoice, mac-claude, intents)
// ilovaga ROSTDAN ulanganmi. Modullarning o'z testlari alohida (navbat/qolsiz/carvoice/
// mac-claude) — bu fayl faqat SIM'larni tekshiradi: main.js, preload.js, renderer.
//
// Nega matn ustida tekshiriladi: main.js `electron` ni require qiladi, ya'ni Linux
// konteynerda yuklanmaydi. Loyihada shu usul ishlatiladi (test/mac-ui.test.js).
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const R = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const mainSrc = R('main.js');
const preloadSrc = R('preload.js');
const appSrc = R('renderer/app.js');
const enginesSrc = R('renderer/engines.js');
const htmlSrc = R('renderer/index.html');
const storeSrc = R('lib/store.js');
const actsSrc = R('lib/mac-actions.js');

let pass = 0, fail = 0;
const queue = [];
const t = (n, f) => queue.push([n, f]);
async function run() {
  for (const [n, f] of queue) {
    try { await f(); console.log('  ok   ' + n); pass++; }
    catch (e) { console.log('  FAIL ' + n + '\n       ' + (e && e.message)); fail++; }
  }
}

// ---- modullar ulandimi ----

t('beshta modul main.js ga ulangan', () => {
  for (const m of ['./lib/queue', './lib/handsfree', './lib/carvoice', './lib/mac-claude', './lib/intents']) {
    assert.ok(mainSrc.includes(`require('${m}')`), `${m} ulanmagan`);
  }
});

t('navbat bitta — har turda yangisi yaratilmaydi', () => {
  assert.ok(/const navbat = Queue\.fromJSON\(store\.getQueue\(\)/.test(mainSrc), 'navbat diskdan tiklanmaydi');
  assert.strictEqual((mainSrc.match(/new Queue\(/g) || []).length, 0, 'ikkinchi navbat yaratilgan');
  assert.strictEqual((mainSrc.match(/new handsfree\.CarMode\(/g) || []).length, 1, 'CarMode bitta bo‘lishi kerak');
});

t('navbat diskka yoziladi, suhbat tarixi esa YOZILMAYDI', () => {
  assert.ok(/store\.setQueue\(navbat\.toJSON\(\)\)/.test(mainSrc), 'navbat saqlanmaydi');
  assert.ok(/const navbatHistory = new Map\(\)/.test(mainSrc), 'tarix xotirada turmaydi');
  // navbatHistory toJSON ga tushsa shaxsiy gaplar navbat faylida qolib ketardi.
  assert.ok(!/toJSON\(\)[^\n]*navbatHistory/.test(mainSrc), 'tarix navbat fayliga yozilyapti');
  assert.ok(/navbatHistory\.delete\(task\.id\)/.test(mainSrc), 'tarix ish tugagach tozalanmaydi');
});

t('navbat alohida faylda (settings.json qayta-qayta yozilmaydi)', () => {
  assert.ok(/navbat\.json/.test(storeSrc), 'navbat fayli yo‘q');
  assert.ok(/function getQueue\(\)/.test(storeSrc) && /function setQueue\(/.test(storeSrc));
  assert.ok(/getQueue, setQueue/.test(storeSrc), 'eksport qilinmagan');
});

// ---- bir vaqtda bitta ish ----

t('ikki ish parallel ketmaydi', () => {
  assert.ok(/let pumping = false;/.test(mainSrc), 'qulf yo‘q');
  const i = mainSrc.indexOf('async function navbatPump');
  const block = mainSrc.slice(i, i + 400);
  assert.ok(/if \(pumping\) return;/.test(block), 'qulf tekshirilmaydi');
});

t('bekor qilingan ish Mac‘da davom etmaydi', () => {
  assert.ok(/onCancel: \(task\) => \{ const c = runningCancels\.get\(task\.id\)/.test(mainSrc),
    'navbat bekor qilganda ijrochiga to‘xtash signali berilmaydi');
});

// ---- qo'lsiz rejim ----

t('ekran kerak bo‘lgan vosita qo‘lsiz rejimda bajarilmaydi', () => {
  const i = mainSrc.indexOf('async function runTool');
  const block = mainSrc.slice(i, i + 1100);
  assert.ok(/carOn\(\) && handsfree\.needsScreen\(name\)/.test(block), 'qo‘riq yo‘q');
  assert.ok(/ok: false/.test(block), 'yolg‘on "bajardim" qaytishi mumkin');
  assert.ok(/navbat\.add\(/.test(block), 'ish navbatga surilmaydi — yo‘qoladi');
});

t('qo‘lsiz rejimda tasdiq OVOZDA so‘raladi', () => {
  const i = mainSrc.indexOf('function askUser(');
  const block = mainSrc.slice(i, i + 400);
  assert.ok(/if \(carOn\(\)\) return car\.confirmNeeded\(question\)/.test(block),
    'ekranda karta ko‘rsatilyapti — egasi haydab turib ko‘rmaydi');
});

t('tasdiq kutilayotganda gap JAVOB deb o‘qiladi', () => {
  // Aks holda CarMode uni navbatga qo'yardi va xavfli ish 20 soniyada bekor bo'lardi.
  assert.ok(/car\.status\(\)\.waitingConfirm/.test(mainSrc), 'tasdiq holati tekshirilmaydi');
  assert.ok(/car\.confirmAnswer\(said\)/.test(mainSrc), 'javob CarMode‘ga berilmaydi');
  assert.ok(/handsfree\.parseConfirm\(said\)/.test(mainSrc), 'oddiy rejimda ovozli "ha" o‘qilmaydi');
});

t('qo‘lsiz rejim diskda saqlanadi va startda tiklanadi', () => {
  assert.ok(/store\.setSettings\(\{ carMode: !!on \}\)/.test(mainSrc), 'sozlama saqlanmaydi');
  assert.ok(/if \(store\.getSettings\(\)\.carMode\) carStart\(\)/.test(mainSrc), 'start‘da tiklanmaydi');
  assert.ok(/carMode: false/.test(storeSrc) && /typeof s\.carMode !== 'boolean'/.test(storeSrc),
    'eski settings.json uchun migratsiya yo‘q');
});

t('mikrofon mashinada boshqa chegara bilan ishlaydi', () => {
  assert.ok(/car: \{ minLoud:/.test(appSrc), 'mashina uchun mikrofon sozlamasi yo‘q');
  assert.ok(/function micSens\(\)/.test(appSrc), 'sozlama tanlanmaydi');
  assert.ok(!/16000, settings\.micSensitivity\)/.test(appSrc), 'eski chaqiruv qolgan');
  // Halollik: bu qiymatlar haqiqiy mashinada o'lchanmagan — izoh shuni aytib turishi kerak.
  assert.ok(/o'lchanmagan|o‘lchanmagan/.test(appSrc), 'o‘lchanmaganini aytadigan izoh yo‘q');
});

// ---- boshqaruv gapi AI'ga bormaydi ----

t('"to‘xta" tushunish va ijro yo‘lidan O‘TMAYDI', () => {
  const i = mainSrc.indexOf("ipcMain.handle('claude:turn'");
  const block = mainSrc.slice(i, mainSrc.indexOf('async function claudeTurn'));
  // 1.16.6 dan beri chaqiruv `parseControl(said, { blocked })` ko'rinishida.
  const ctl = block.indexOf('carvoice.parseControl(said');
  const add = block.indexOf('navbatAdd(said');
  assert.ok(ctl > 0, 'parseControl chaqirilmaydi');
  assert.ok(add > 0 && ctl < add, 'boshqaruv gapi navbatga tushib ketyapti');
});

t('quloq claude:turn ichida — navbatga MATN tushadi', () => {
  const i = mainSrc.indexOf("ipcMain.handle('claude:turn'");
  const block = mainSrc.slice(i, mainSrc.indexOf('async function claudeTurn'));
  assert.ok(/gemini\.transcribe\(/.test(block), 'transkripsiya navbatdan oldin bo‘lishi kerak');
  assert.ok(/text: task\.said/.test(mainSrc), 'navbatdan matn uzatilmaydi');
});

t('"to‘xta" gapirishni ham to‘xtatadi', () => {
  const i = mainSrc.indexOf("case 'stop_now'");
  const block = mainSrc.slice(i, i + 500);
  assert.ok(/for \(const c of activeCancels\) c\.stop = true/.test(block), 'ish to‘xtamaydi');
  assert.ok(/hamdard:stopSpeech/.test(block), 'gapirish to‘xtamaydi');
  assert.ok(/api\.on\('hamdard:stopSpeech'/.test(appSrc), 'renderer tinglamaydi');
  assert.ok(/player\.stop\(\)/.test(appSrc.slice(appSrc.indexOf("api.on('hamdard:stopSpeech'"), appSrc.indexOf("api.on('hamdard:stopSpeech'") + 260)));
});

t('Live dvigatelda ham boshqaruv gapi ishlaydi', () => {
  assert.ok(/this\.c\.onControl/.test(enginesSrc), 'Live transkripti tekshirilmaydi');
  assert.ok(/onControl: async \(said\)/.test(appSrc), 'renderer ilgagi yo‘q');
  assert.ok(/carvoice:control/.test(mainSrc) && /control: \(said\)/.test(preloadSrc), 'kanal yo‘q');
});

// ---- Claude Code ----

t('uchta Claude vositasi ulangan', () => {
  const acts2 = require('../lib/mac-actions');
  for (const n of ['claude_code_check', 'claude_code_task', 'claude_code_ask']) {
    assert.ok(acts2.BY_NAME[n], `${n} TOOLS da yo‘q`);
    assert.ok(acts2.impl[n], `${n} bajarilmaydi`);
  }
  assert.strictEqual(acts2.isDanger('claude_code_task'), true, 'fayl o‘zgartirish xavfsiz deb belgilangan');
  assert.strictEqual(acts2.isDanger('claude_code_ask'), false);
});

t('Claude ish boshlashi uchun papka ruxsat etilgan bo‘lishi kerak', () => {
  const i = actsSrc.indexOf('claude_code_task: async');
  const block = actsSrc.slice(i, i + 400);
  assert.ok(/assertWritable\(a\.folder/.test(block),
    'ovozli buyruq orqali istalgan papkada Claude ishga tushib ketishi mumkin');
});

t('CLI chiqishi modelga berilmaydi, jurnalga yoziladi', () => {
  const i = actsSrc.indexOf('claude_code_task: async');
  const block = actsSrc.slice(i, i + 1500);
  assert.ok(/const \{ output, \.\.\.forModel \} = r;/.test(block), 'to‘liq chiqish modelga ketyapti');
  assert.ok(/logRaw/.test(block), 'jurnalga yozilmaydi');
});

t('fayl o‘zgartirish qo‘lsiz rejimda bir marta tasdiqlanadi', () => {
  const i = mainSrc.indexOf('async function runClaudeTask');
  const block = mainSrc.slice(i, i + 2600);
  assert.ok(/car\.confirmNeeded\(/.test(block), 'ovozli tasdiq yo‘q');
  assert.ok(/allowWrite = !!javob\.ok/.test(block), 'tasdiq natijasi ishlatilmaydi');
});

t('Claude papkasini TAXMIN qilmaydi', () => {
  const i = mainSrc.indexOf('async function runClaudeTask');
  const block = mainSrc.slice(i, i + 2600);
  assert.ok(/!ct\.confident \|\| !ok\.ok/.test(block), 'ishonchsiz holatda ham ish boshlanyapti');
  assert.ok(/needsAnswer: 'claude_folder'/.test(block), 'qaysi loyiha ekani so‘ralmaydi');
  assert.ok(/mos\.length > 1/.test(block), 'bir xil nomli ikki papka ajratilmaydi');
});

t('Claude ishi navbat orqali o‘tadi (ikkisi bir faylga yozmaydi)', () => {
  assert.ok(/meta: \{ claude: ct \}/.test(mainSrc), 'Claude ishi navbatga qo‘yilmaydi');
  assert.ok(/task\.meta && task\.meta\.claude/.test(mainSrc), 'navbat Claude ishini tanimaydi');
});

t('ko‘rsatmada CLAUDE CODE bo‘limi bor', () => {
  const i = mainSrc.indexOf('function jarvisPromptBlock');
  const block = mainSrc.slice(i, mainSrc.indexOf('function earProvider'));
  assert.ok(/CLAUDE CODE/.test(block), 'bo‘lim yo‘q');
  assert.ok(/Papkani TAXMIN QILMA/.test(block), 'papka qoidasi yo‘q');
  assert.ok(/timedOut: true/.test(block), 'tugamagan ishni "bajardim" deb aytmaslik qoidasi yo‘q');
  assert.ok(/verified: false/.test(block), 'tekshirilmagan javob haqida qoida yo‘q');
});

t('ovozda javob qoidalari faqat qo‘lsiz rejimda qo‘shiladi', () => {
  const i = mainSrc.indexOf('function jarvisPromptBlock');
  const block = mainSrc.slice(i, mainSrc.indexOf('function earProvider'));
  assert.ok(/if \(s && s\.carMode\) \{/.test(block), 'shart yo‘q — ekranli rejimda ham qisqa javob bo‘lardi');
  assert.ok(/carvoice\.SPEAK_RULES/.test(block), 'qoidalar qo‘shilmaydi');
});

// ---- vaqt: kod hisoblaydi, model to'qimaydi ----

t('ovozdagi vaqt KOD bilan hisoblanadi', () => {
  const i = mainSrc.indexOf('async function understandCommand');
  const block = mainSrc.slice(i, i + 2600);
  assert.ok(/carvoice\.fixSpokenNumbers\(text\)/.test(block), 'vaqt hisoblanmaydi');
  assert.ok(/VAQT \(hisoblangan, aynan shuni ishlat\)/.test(block), 'promptga qo‘shilmaydi');
});

// ---- ko'prik va renderer ----

t('preload navbat va qo‘lsiz ko‘priklarini beradi', () => {
  for (const k of ['navbat:holat', 'navbat:qosh', 'navbat:bekor', 'navbat:tasdiq', 'navbat:tarmoq',
    'handsfree:set', 'handsfree:status', 'handsfree:preset', 'handsfree:micLost']) {
    assert.ok(preloadSrc.includes(k), `${k} ko‘prigi yo‘q`);
    assert.ok(mainSrc.includes(`'${k}'`), `${k} main.js da yo‘q`);
  }
});

t('seans bo‘lmasa ham gapiradi (fonda tugagan ish jim qolmaydi)', () => {
  assert.ok(/sendToRenderer\('hamdard:ayt'/.test(mainSrc), 'ovozli xabar yuborilmaydi');
  const i = appSrc.indexOf("api.on('hamdard:ayt'");
  assert.ok(i > 0, 'renderer tinglamaydi');
  const block = appSrc.slice(i, i + 700);
  assert.ok(/api\.tts\.speak\(/.test(block), 'seans bo‘lmasa jim qolyapti');
});

t('internet uzilsa ish yo‘qolmaydi', () => {
  assert.ok(/api\.navbat\.tarmoq\(false\)/.test(appSrc), 'renderer navbatga aytmaydi');
  assert.ok(/api\.navbat\.tarmoq\(true\)/.test(appSrc), 'qaytganini aytmaydi');
  const i = mainSrc.indexOf("ipcMain.handle('navbat:tarmoq'");
  const block = mainSrc.slice(i, i + 800);
  assert.ok(/navbat\.pause\('internet yo‘q'\)/.test(block), 'navbat to‘xtamaydi');
  assert.ok(/navbat\.fail\(run\.id, 'internet uzildi'\)/.test(block), 'ish pending‘ga qaytmaydi');
});

// 1.16.1 — sinovda chiqqan ikki nuqson.
t('pauza abadiy qolib ketmaydi', () => {
  // (a) Yangi buyruq pauzani ochadi: "to'xta" dan keyin ham ilova o'lib qolmasin.
  const i = mainSrc.indexOf('function navbatAdd(');
  const block = mainSrc.slice(i, i + 700);
  assert.ok(/if \(navbat\.paused\)[^\n]*navbat\.resume\(\)/.test(block), 'yangi buyruq pauzani ochmaydi');
  // (b) Tarmoq pauzasi o'zi qayta urinadi — brauzerning 'online' hodisasini kutmaydi.
  assert.ok(/function tarmoqQaytaUrin\(\)/.test(mainSrc), 'tarmoq qayta urinishi yo‘q');
  assert.ok(/tarmoqQaytaUrin\(\);/.test(mainSrc), 'chaqirilmaydi');
});

t('“hammasini bekor qil” navbatni to‘liq tozalaydi', () => {
  const cv = require('../lib/carvoice');
  assert.strictEqual(cv.parseControl('hammasini bekor qil').cmd, 'cancel_all');
  const i = mainSrc.indexOf("case 'cancel_all'");
  assert.ok(i > 0, 'main.js da ishlov yo‘q');
  const block = mainSrc.slice(i, i + 420);
  assert.ok(/navbat\.cancelAll\(\)/.test(block), 'hammasi bekor qilinmaydi');
  assert.ok(/for \(const c of activeCancels\) c\.stop = true/.test(block), 'bajarilayotgan ish to‘xtamaydi');
  // Ekranda ham bir bosishda tozalanadi.
  assert.ok(/id="navbatClear"/.test(htmlSrc), 'tugma yo‘q');
  assert.ok(/api\.navbat\.bekor\(null\)/.test(appSrc), 'tugma hech narsa qilmaydi');
});

// 1.16.1 — Live rejimida lokal regex ishlamaydi (gap to‘g‘ridan-to‘g‘ri modelga ketadi),
// shuning uchun rejim va navbat VOSITA bo‘lib ham beriladi.
t('rejim va navbat — vosita sifatida ham bor (Live rejimi uchun)', () => {
  const acts2 = require('../lib/mac-actions');
  for (const n of ['hands_free_mode', 'queue_status', 'queue_cancel']) {
    assert.ok(acts2.BY_NAME[n], `${n} TOOLS da yo‘q`);
    assert.ok(acts2.impl[n], `${n} bajarilmaydi`);
    assert.strictEqual(acts2.BY_NAME[n].mac, false, `${n} faqat macOS‘da bo‘lmasligi kerak`);
  }
  // main.js ularni navbat va CarMode‘ga ulagan bo‘lishi kerak.
  assert.ok(/handsFree: \(on\) =>/.test(mainSrc), 'hands_free_mode ulanmagan');
  assert.ok(/queueStatus: \(\) =>/.test(mainSrc), 'queue_status ulanmagan');
  assert.ok(/queueCancel: \(which\) =>/.test(mainSrc), 'queue_cancel ulanmagan');
  // Model "qaysi rejim?" deb so'ramasligi uchun ko'rsatmada aniq yozilgan.
  const i = mainSrc.indexOf('function jarvisPromptBlock');
  const block = mainSrc.slice(i, mainSrc.indexOf('function earProvider'));
  assert.ok(/QAYSI REJIM deb SO‘RAMA/.test(block), 'ko‘rsatmada aniqlik yo‘q');
});

t('“rejimini yoq” qo‘lsiz rejim, “qorong‘i rejim” esa EMAS', () => {
  const cv = require('../lib/carvoice');
  assert.strictEqual(cv.parseControl('rejimini yok').cmd, 'car_on');      // STT "q" ni "k" deb yozadi
  assert.strictEqual(cv.parseControl('mashina rejimini yoq').cmd, 'car_on');
  assert.strictEqual(cv.parseControl('qorong‘i rejimni yoq'), null);
  assert.strictEqual(cv.parseControl('tungi rejimni yoq'), null);
});

t('navbat ko‘rsatkichi ekranda bor', () => {
  assert.ok(/id="navbatBar"/.test(htmlSrc), 'ko‘rsatkich yo‘q');
  assert.ok(/api\.on\('hamdard:navbat'/.test(appSrc), 'yangilanmaydi');
  assert.ok(/id="navbatText"/.test(htmlSrc), 'matn maydoni yo‘q');
  assert.ok(/navbat-bar/.test(R('renderer/style.css')), 'uslub yo‘q');
});

t('qo‘lsiz rejim tugmasi sozlamalarda bor', () => {
  assert.ok(/id="jCarMode"/.test(htmlSrc), 'tugma yo‘q');
  assert.ok(/api\.qolsiz\.set\(on\)/.test(appSrc), 'tugma hech narsa qilmaydi');
});

t('ovoz balandligi sozlanadi (mashinada shovqin ustidan eshitilishi kerak)', () => {
  assert.ok(/this\.volume = 1;/.test(appSrc), 'Player‘da balandlik yo‘q');
  assert.ok(/_out\(ctx\)/.test(appSrc), 'GainNode ishlatilmaydi');
  // Sinov signali (test toni) ataylab to'g'ridan-to'g'ri ulanadi — u javob emas.
  const speech = appSrc.slice(appSrc.indexOf('playPCM16('), appSrc.indexOf('    stop() {'));
  assert.ok(!/connect\(ctx\.destination\)/.test(speech), 'eski ulanish qolgan — balandlik ishlamaydi');
  assert.ok(/api\.on\('hamdard:ttsVolume'/.test(appSrc), 'o‘zgarish tinglanmaydi');
});

t('Claude vositalarining o‘zbekcha nomi bor (holat satrida ko‘rinadi)', () => {
  for (const n of ['claude_code_check', 'claude_code_task', 'claude_code_ask']) {
    assert.ok(new RegExp(n + ':').test(appSrc), `${n} uchun yozuv yo‘q`);
  }
});

// ---------------------------------------------------------------------------
// 1.16.2 — "meni yaxshi tushunmayapti, baqirishga to'g'ri kelyapti"
// ---------------------------------------------------------------------------
t('modelga ketadigan yozuv kuchaytiriladi (WAV dan oldin)', () => {
  const i = enginesSrc.indexOf('boostPcm16(chunks)');
  const j = enginesSrc.indexOf('encodeWav(b.chunks, 16000)');
  assert.ok(i > 0 && j > i, 'yozuv kuchaytirilmayapti yoki WAV eski bo‘laklardan yasalyapti');
});

t('Live oqimi ham kuchaytiriladi, jimlik esa yo‘q', () => {
  const send = enginesSrc.slice(enginesSrc.indexOf('sendAudio(pcmBuffer'), enginesSrc.indexOf('sendTypedText('));
  assert.ok(/this\.gain\.frame\(buf\)/.test(send), 'Live kadrlari kuchaytirilmaydi');
  assert.ok(/this\.gain\.reset\(\)/.test(send), 'jimlikda koeffitsiyent tiklanmaydi');
});

t('Live VAD: gap boshi kesilmaydi', () => {
  assert.ok(/prefixPaddingMs: 300/.test(enginesSrc), 'prefixPadding hamon qisqa');
  assert.ok(/START_SENSITIVITY_HIGH/.test(enginesSrc), 'past ovoz uchun sezgirlik berilmagan');
  // Server bu maydonlarni tanimasa — ularsiz qayta ulanishi SHART (aks holda Live o‘lib qoladi).
  assert.ok(/noVadTune = true/.test(enginesSrc), 'zaxira yo‘l yo‘q');
});

t('to‘qima (yapon/xitoy) transkripsiya ko‘rsatilmaydi', () => {
  const i = enginesSrc.indexOf('flushUser() {');
  const flush = enginesSrc.slice(i, i + 900);
  assert.ok(/FOREIGN_SCRIPT\.test\(t\)/.test(flush), 'begona yozuv tekshirilmaydi');
});

t('mikrofon chegaralari pasaytirilgan (baqirish shart emas)', () => {
  const m = /normal: \{ minLoud: ([0-9.]+), noiseMult: ([0-9.]+)/.exec(appSrc);
  assert.ok(m, 'normal sozlama topilmadi');
  assert.ok(parseFloat(m[1]) <= 0.008, 'minLoud hamon baland: ' + m[1]);
  assert.ok(parseFloat(m[2]) <= 2.5, 'noiseMult hamon baland: ' + m[2]);
  assert.ok(/autoSens: sens\.autoSens !== false/.test(appSrc), 'o‘z-o‘zini sozlash ulanmagan');
  assert.ok(/mic\.onSens = handleMicSens/.test(appSrc), 'sezgirlik o‘zgarishi aytilmaydi');
});

// 1.16.7 — chegara pasaytirish yetarli bo'lmadi: `minLoud` MUTLAQ qiymat, mikrofon
// qanday daraja bersa, shunga qarab qaror qilinadi. Endi kadr gate'ga ham,
// dvigatelga ham TENGLASHTIRILGAN darajada boradi.
t('kirish darajasi tenglashtirib beriladi (1.16.7)', () => {
  assert.ok(/InputLevel, amplify/.test(appSrc), 'InputLevel/amplify olinmagan');
  assert.ok(/this\.level = new InputLevel\(/.test(appSrc), 'daraja o‘lchovchi yaratilmagan');
  const i = appSrc.indexOf('this.node.port.onmessage');
  const h = appSrc.slice(i, i + 1800); // 1.29.0: voiceStats bloki qo'shilib oyna kengaydi
  assert.ok(/const k = this\.level\.frame\(d\.rms\)/.test(h), 'kadr darajasi o‘lchanmaydi');
  assert.ok(/const rms = d\.rms \* k/.test(h), 'gate xom darajani ko‘rib turadi');
  assert.ok(/const pcm = amplify\(d\.pcm, k\)/.test(h), 'dvigatelga ketadigan kadr tenglashtirilmaydi');
  assert.ok(/rawRms: d\.rms/.test(h) && /gain: k/.test(h), 'xom daraja/koeffitsiyent uzatilmaydi');
  // Mikrofon qayta ochilganda (mute'dan chiqish) daraja ham yangidan o'lchanadi.
  assert.ok(/recalibrate\(\) \{/.test(appSrc), 'recalibrate yo‘q');
  assert.ok(/if \(!this\.muted\) this\.recalibrate\(\);/.test(appSrc), 'mute’dan chiqishda qayta o‘lchanmaydi');
  // Hukm XOM darajani aytadi, aks holda "balandlik yaxshi" deb yolg'on chiqadi.
  assert.ok(/micVerdict\(peakRms, voicedFrames, got\.label, lastGain\)/.test(appSrc), 'hukmga koeffitsiyent berilmagan');
  assert.ok(/kirish darajasi \$\{k\.toFixed\(1\)\}×/.test(appSrc), 'hukm koeffitsiyentni aytmaydi');
});

t('brauzerning shovqin bo‘g‘uvchisi past ovozni yeb qo‘ymaydi', () => {
  const m = /normal: \{[^}]*\}/.exec(appSrc);
  assert.ok(m && /ns: false/.test(m[0]), 'normal rejimda noiseSuppression hamon yoqiq');
  const sm = /sensitive: \{[^}]*\}/.exec(appSrc);
  assert.ok(sm && /ns: false/.test(sm[0]), 'sezgir rejimda noiseSuppression hamon yoqiq');
});

// 1.16.8 — 39 soniyalik videoda egasi olti marta gapirdi, ilova esa "Tinglayapman…" da
// turib HECH NARSA demadi. Jim qolish — nuqson: eshitilmasa ham aytilishi kerak.
t('ovoz kelib, gap tanilmasa ilova jim qolmaydi (1.16.8)', () => {
  assert.ok(/function watchDeaf\(d\)/.test(appSrc), 'quloq qo‘riqchisi yo‘q');
  assert.ok(/watchDeaf\(d\);/.test(appSrc), 'mikrofon ishlovchisiga ulanmagan');
  const i = appSrc.indexOf('function watchDeaf(d)');
  const w = appSrc.slice(i, i + 2600);   // 1.20.0: watchDeaf endi uzunroq — o'zi yon beradi
  assert.ok(/Date\.now\(\) - heardAt < 12000/.test(w), 'kutish oynasi yo‘q');
  assert.ok(/Mikrofonni sinash/.test(w), 'nima qilish kerakligi aytilmaydi');
  // 1.20.0 — faqat ogohlantirish yetarli emas: gate o'zi yon berishi kerak.
  assert.ok(/mic\.relax\(/.test(w), 'eshitish chegarasi pasaytirilmaydi');
});

t('chip/misol buyrug‘i "band" deb o‘lmaydi — seans tiklanadi (1.16.8)', () => {
  const i = appSrc.indexOf('async function runCommand(text)');
  const r = appSrc.slice(i, i + 1600);
  assert.ok(/for \(let i = 0; i < 12; i\+\+\)/.test(r), 'kutish oynasi hamon qisqa');
  assert.ok(/session\.active === false && !revived/.test(r), 'o‘lgan seans qayta boshlanmaydi');
  assert.ok(/await startSession\(\);/.test(r), 'qayta boshlash yo‘q');
});

t('mashina rejimi sozlamalari ikki joyda bir xil', () => {
  const { micPreset } = require('../lib/handsfree');
  const p = micPreset('car');
  const m = /car: \{ minLoud: ([0-9.]+), noiseMult: ([0-9.]+)[^}]*onsetFrames: (\d+), hangMs: (\d+)/.exec(appSrc);
  assert.ok(m, 'app.js dagi car sozlamasi topilmadi');
  assert.strictEqual(parseFloat(m[1]), p.minLoud, 'minLoud mos emas');
  assert.strictEqual(parseFloat(m[2]), p.noiseMult, 'noiseMult mos emas');
  assert.strictEqual(parseInt(m[3], 10), p.onsetFrames, 'onsetFrames mos emas');
  assert.strictEqual(parseInt(m[4], 10), p.hangMs, 'hangMs mos emas');
});

t('qidiruv brauzersiz ishlaydi (Chrome ochilmaydi)', () => {
  assert.ok(/require\('\.\/websearch'\)/.test(actsSrc), 'websearch ulanmagan');
  const ws = actsSrc.slice(actsSrc.indexOf('web_search: async'), actsSrc.indexOf('browser_status:'));
  const direct = ws.indexOf('websearch.search(');
  const browser = ws.indexOf('web.search(o)');
  assert.ok(direct > 0, 'brauzersiz qidiruv chaqirilmaydi');
  assert.ok(browser > direct, 'brauzer yo‘li zaxira emas — avval u ishlayapti');
  assert.ok(/websearch\.youtube\(/.test(ws), 'YouTube qidiruvi ulanmagan');
});

t('qidiruv natija topmasa yolg‘on fakt qaytmaydi', async () => {
  const ws = require('../lib/websearch');
  const r = await ws.search({ query: '' });
  assert.strictEqual(r.ok, false);
  assert.ok(Array.isArray(r.results) && r.results.length === 0, 'bo‘sh so‘rovga natija qaytdi');
  assert.ok(typeof r.note === 'string' && r.note.length > 0, 'sabab aytilmadi');
});

t('o‘rganish qatlami ilovaga ulangan (1.17.0)', () => {
  // Zanjir: vosita (learn_how) → ctx.learn → learnTask → organ.learnHow → websearch + ask.
  assert.ok(/require\('\.\/lib\/organ'\)/.test(mainSrc), 'organ ulanmagan');
  assert.ok(/require\('\.\/lib\/websearch'\)/.test(mainSrc), 'websearch main.js ga ulanmagan');
  assert.ok(/learn: \(o\) => learnTask\(o, s\)/.test(mainSrc), 'ctx.learn berilmagan');
  assert.ok(/async function learnTask\(/.test(mainSrc), 'learnTask yo‘q');
  const lt = mainSrc.slice(mainSrc.indexOf('async function learnTask('));
  const body = lt.slice(0, lt.indexOf('\n}\n'));
  assert.ok(/organ\.learnHow\(/.test(body), 'organ.learnHow chaqirilmaydi');
  assert.ok(/websearch\.search\(/.test(body), 'internetdan qidirilmaydi');
  assert.ok(/learnAsk\(s\)/.test(body), 'qadamlarni ajratadigan model berilmagan');
  assert.ok(/modelFor\(s, 'text'\)/.test(mainSrc.slice(mainSrc.indexOf('function learnAsk('), mainSrc.indexOf('async function learnTask('))), 'qadamlar lite modelga berilyapti');
  assert.ok(/store\.setMemory\(organ\.addRecipe\(/.test(body), 'o‘rganilgani xotiraga yozilmaydi');
  assert.ok(/organ\.useRecipe\(/.test(body), 'xotiradan ishlatilgani belgilanmaydi');
  // Zaxira yo'l: qidiruv sayti javob bermasa modelning o'z qidiruvi.
  assert.ok(/ground: account\.geminiKeyFor\(s\)/.test(body), 'zaxira qidiruv ulanmagan');
  assert.ok(/gemini\.groundedSearch\(/.test(body), 'groundedSearch chaqirilmaydi');
});

t('learn_how vositasi bor va ctx.learn ga boradi', () => {
  const { TOOLS, impl } = require('../lib/mac-actions');
  const def = TOOLS.find(x => x.name === 'learn_how');
  assert.ok(def, 'learn_how vositasi ro‘yxatda yo‘q');
  assert.ok(/task/.test(JSON.stringify(def.parameters || {})), 'task parametri yo‘q');
  assert.strictEqual(typeof impl.learn_how, 'function', 'learn_how bajarilmaydi');
  assert.ok(/imkonim yo‘q/.test(def.description), 'modelga “imkonim yo‘q dema” aytilmagan');
});

t('learn_how ctx bo‘lmasa jim yiqilmaydi, qadam TO‘QIMAYDI', async () => {
  const { impl } = require('../lib/mac-actions');
  const bosh = await impl.learn_how({}, {});
  assert.strictEqual(bosh.ok, false, 'bo‘sh vazifa qabul qilindi');
  const ulanmagan = await impl.learn_how({ task: 'premiere’da proksi yoqish' }, {});
  assert.strictEqual(ulanmagan.ok, false, 'qatlam ulanmaganda ham ok qaytdi');
  assert.ok(!ulanmagan.steps, 'qadamlar to‘qildi');
  let olingan = null;
  const ok = await impl.learn_how(
    { task: 'premiere’da proksi yoqish', app: 'Premiere Pro' },
    { learn: async (o) => { olingan = o; return { ok: true, steps: ['bir'], from: 'xotira' }; } },
  );
  assert.deepStrictEqual(olingan, { task: 'premiere’da proksi yoqish', app: 'Premiere Pro', fresh: false });
  assert.strictEqual(ok.from, 'xotira');
});

t('“bilmasang — o‘rgan” qoidasi va retseptlar bloki promptda', () => {
  const i = mainSrc.indexOf('BILMASANG — O‘RGAN');
  assert.ok(i > 0, 'o‘rganish qoidasi promptda yo‘q');
  const blok = mainSrc.slice(i, i + 1400);
  assert.ok(/learn_how\(\{task, app\}\)/.test(blok), 'vosita nomi aytilmagan');
  assert.ok(/say_progress/.test(blok), 'o‘rganishdan oldin ovozda aytish yo‘q');
  assert.ok(/BAJAR/.test(blok), 'o‘rgangandan keyin bajarish talab qilinmagan');
  assert.ok(/ok:false/.test(blok), 'topilmaganda to‘qimaslik aytilmagan');
  assert.ok(/organ\.recipeBlock\(store\.getMemory\(\)\)/.test(blok), 'o‘rganilganlar promptga qo‘shilmaydi');
});

t('o‘rganilgan ish boshqa kompyuterga ham o‘tadi', () => {
  const memSrc = R('lib/memory.js');
  assert.ok(/recipes: \[\]/.test(memSrc), 'xotira modelida recipes yo‘q');
  const mi = memSrc.indexOf('function mergeImport');
  const mg = memSrc.slice(mi, mi + 2600);
  assert.ok(/a\.recipes/.test(mg) && /b\.recipes/.test(mg), 'sinxronda retseptlar birlashmaydi');
});

t('mayda savol ushlanadi va ish qaytadan boshlanadi (1.18.0)', () => {
  // Ikki joyda ham: ovozli/yozma Jarvis yo'li va saytdan kelgan buyruq.
  const hits = (mainSrc.match(/asks: \(t\) => understand\.asksPermission\(t\)/g) || []).length;
  assert.ok(hits >= 2, `asks faqat ${hits} joyda ulangan`);
  assert.ok(/function noAskMessages/.test(R('lib/persist.js')), 'qo‘shimcha davra matni yo‘q');
});

t('yolg‘on ruxsat ayblovi ROSTDAN tekshiriladi (1.18.0)', () => {
  const i = mainSrc.indexOf('understand.blamesPermission(lastSpokenReply)');
  assert.ok(i > 0, 'ayblov tekshirilmaydi');
  const blok = mainSrc.slice(i, i + 700);
  assert.ok(/check_permissions/.test(blok), 'ruxsat tekshirilmaydi');
  assert.ok(/understand\.fixBlame\(/.test(blok), 'yolg‘on ayblov olib tashlanmaydi');
  assert.ok(/toolsUsed \|\| \[\]\)\.some/.test(blok), 'allaqachon tekshirilganini bilmaydi');
});

t('promptda “o‘z oynamni o‘qimayman” va “so‘rama” qoidalari bor (1.18.0)', () => {
  assert.ok(/MENING O‘Z OYNAMNI O‘QIB QO‘YMA/.test(mainSrc), 'o‘z oynasi qoidasi yo‘q');
  assert.ok(/self:true/.test(mainSrc), 'self belgisi promptda tushuntirilmagan');
  assert.ok(/read_text_on_screen\(\{app:"Telegram", limit:60\}\)/.test(mainSrc), 'xabar o‘qish yo‘li aytilmagan');
  assert.ok(/BULAR HAM SAVOL/.test(mainSrc), 'mayda savol taqiqi yo‘q');
  assert.ok(/RUXSATNI AYBLAMA/.test(mainSrc), 'ruxsatni ayblash taqiqi yo‘q');
  assert.ok(/ISHNI TASHLAB BOSHQA MAVZUGA O‘TMA/.test(mainSrc), 'mavzu almashtirish taqiqi yo‘q');
});

t('ekran vositalari app parametrini oladi (1.18.0)', () => {
  const { TOOLS } = require('../lib/mac-actions');
  for (const name of ['read_text_on_screen', 'find_on_screen', 'see_screen']) {
    const d = TOOLS.find(x => x.name === name);
    assert.ok(d, `${name} yo‘q`);
    assert.ok(d.parameters.properties.app, `${name} da app yo‘q — o‘z oynam o‘qiladi`);
  }
  const rt = TOOLS.find(x => x.name === 'read_text_on_screen');
  assert.ok(/HAR DOIM ber/.test(rt.description), 'app majburiyligi aytilmagan');
  assert.ok(/self:true/.test(rt.description), 'self belgisi tushuntirilmagan');
});

run().then(() => {
  console.log(`\n${pass} ok, ${fail} fail`);
  process.exit(fail ? 1 : 0);
});
