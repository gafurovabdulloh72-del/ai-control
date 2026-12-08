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
  const ctl = block.indexOf('carvoice.parseControl(said)');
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

t('navbat ko‘rsatkichi ekranda bor', () => {
  assert.ok(/id="navbatBar"/.test(htmlSrc), 'ko‘rsatkich yo‘q');
  assert.ok(/api\.on\('hamdard:navbat'/.test(appSrc), 'yangilanmaydi');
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

run().then(() => {
  console.log(`\n${pass} ok, ${fail} fail`);
  process.exit(fail ? 1 : 0);
});
