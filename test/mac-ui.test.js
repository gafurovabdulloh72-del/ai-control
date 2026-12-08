// What can honestly be tested from Linux: the pure parsing, the tool table's consistency,
// and the wiring that decides whether a confirmation card appears. The AppleScript itself
// only runs on his Mac — that is what the in-app "Sinab ko'rish" button is for, and the
// last block here asserts that button actually probes these primitives.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); console.log(`  ok   ${name}`); pass++; }
  catch (e) { console.log(`  FAIL ${name}\n       ${e.message}`); fail++; }
}

const ui = require('../lib/mac-ui');
const actions = require('../lib/mac-actions');
const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
const appSrc = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
const htmlSrc = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');

console.log('\nmac-ui — ekranni ko‘rish va boshqarish');

// ---- key combinations ----

t('cmd+f modifikator va tugmaga ajraladi', () => {
  const r = ui.parseKeys('cmd+f');
  assert.deepStrictEqual(r.mods, ['command down']);
  assert.strictEqual(r.key, 'f');
  assert.strictEqual(r.code, null, 'harf key code emas, keystroke bilan yuboriladi');
});

t('enter 36 tugma kodiga tushadi', () => {
  assert.strictEqual(ui.parseKeys('enter').code, 36);
  assert.strictEqual(ui.parseKeys('return').code, 36);
});

t('katta-kichik harf va bo‘sh joy muhim emas', () => {
  const r = ui.parseKeys(' CMD + Shift + 4 ');
  assert.deepStrictEqual(r.mods, ['command down', 'shift down']);
  assert.strictEqual(r.key, '4');
});

t('belgili modifikatorlar ham tushuniladi', () => {
  assert.deepStrictEqual(ui.parseKeys('\u2318+\u21e7+s').mods, ['command down', 'shift down']);
});

t('faqat modifikator berilsa xato', () => {
  assert.throws(() => ui.parseKeys('cmd'), /tushunarsiz/);
  assert.throws(() => ui.parseKeys(''), /tushunarsiz/);
});

t('har bir yo‘nalish tugmasi mavjud', () => {
  for (const k of ['up', 'down', 'left', 'right', 'home', 'end', 'pageup', 'pagedown', 'escape', 'tab', 'delete']) {
    assert.ok(ui.KEY_CODES[k] != null, `${k} yo‘q`);
  }
});

// ---- AppleScript injection ----

t('qo‘shtirnoq va teskari chiziq ekranlanadi', () => {
  // A chat name with a quote in it would otherwise end the AppleScript string early —
  // at best the click fails, at worst the rest of the name runs as code.
  assert.strictEqual(ui.esc('Yubor "hoziroq"'), 'Yubor \\"hoziroq\\"');
  assert.strictEqual(ui.esc('C:\\yo\'l'), "C:\\\\yo'l");
  assert.strictEqual(ui.esc('bir\nikki'), 'bir\\nikki');
});

t('ekranlash teskari chiziqni qo‘shtirnoqdan oldin bajaradi', () => {
  // Wrong order turns \" into \\" and breaks the script.
  assert.strictEqual(ui.esc('\\"'), '\\\\\\"');
});

// ---- the tool table ----

const SCREEN_TOOLS = ['see_screen', 'read_window', 'read_text_on_screen', 'click',
  'press_keys', 'scroll', 'menu_click', 'focus_app', 'list_windows', 'wait',
  'find_on_screen', 'check_permissions', 'open_permission_settings', 'request_screen_permission'];

t('ekran vositalari e’lon qilingan va bajariladi', () => {
  for (const n of SCREEN_TOOLS) {
    assert.ok(actions.BY_NAME[n], `${n} e’lon qilinmagan`);
    assert.ok(typeof actions.impl[n] === 'function', `${n} bajarilmaydi`);
  }
});

t('har bir e’lon qilingan vositaning bajaruvchisi bor va aksincha', () => {
  const declared = actions.TOOLS.map(t => t.name).sort();
  const implemented = Object.keys(actions.impl).sort();
  assert.deepStrictEqual(declared, implemented);
});

t('ekranni ko‘rish va o‘qish xavfli deb belgilanmagan', () => {
  // In 'safe' mode a confirm card on every click would make GUI work impossible; looking
  // and clicking are not the destructive steps.
  for (const n of ['see_screen', 'read_window', 'read_text_on_screen', 'click', 'press_keys', 'scroll', 'focus_app', 'wait']) {
    assert.strictEqual(actions.isDanger(n), false, `${n} xavfli deb belgilangan`);
  }
});

t('klaviaturadan yozish va skript hamon xavfli ro‘yxatda', () => {
  for (const n of ['type_text', 'run_applescript', 'run_shell', 'trash_file', 'write_text_file']) {
    assert.strictEqual(actions.isDanger(n), true, `${n} xavfli emas deb qolgan`);
  }
});

t('bosish uchun na nom na koordinata berilmasa aniq xato', () => {
  let msg = '';
  // click() is async; drive it to rejection without awaiting the whole suite.
  ui.click({}).catch(e => { msg = e.message; });
  // The guard is before any osascript call, so the rejection is already queued.
  return new Promise(r => setImmediate(() => {
    try { assert.ok(/element yoki x,y/.test(msg), `xato matni: ${msg}`); } finally { r(); }
  }));
});

// ---- autonomy ----

t('standart rejim — so‘ramasdan bajarish', () => {
  // store.js pulls in electron, so read the default out of the source instead of loading it.
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'store.js'), 'utf8');
  const m = src.match(/jarvisAutonomy:\s*'([a-z]+)'/);
  assert.ok(m, 'jarvisAutonomy standarti topilmadi');
  assert.strictEqual(m[1], 'full');
});

t('to‘liq rejimda hech narsa tasdiq so‘ramaydi', () => {
  const i = mainSrc.indexOf('async function runTool');
  // 1.16: runTool boshida qo'lsiz rejim qo'rig'i turadi — oyna shunga qarab kattalashdi.
  // 1.16.6: rad javobi sozlamaning nomini va keyingi qadamni ham aytadi, shuning uchun yana kattaroq.
  const block = mainSrc.slice(i, i + 2800);
  assert.ok(/mode === 'ask'/.test(block), 'ask rejimi hamon so‘raydi');
  assert.ok(/mode === 'safe' && macActions\.isDanger\(name\)/.test(block),
    'xavflida so‘rash faqat safe rejimida bo‘lishi kerak');
  assert.ok(!/jarvisAutonomy === 'ask' \|\| macActions\.isDanger/.test(block),
    'eski shart qolgan — full rejimda ham so‘raydi');
});

t('sozlamalarda "so‘ramasin" varianti bor va birinchi turadi', () => {
  const i = htmlSrc.indexOf('id="jAutonomy"');
  const sel = htmlSrc.slice(i, i + 420);
  assert.ok(/value="full"/.test(sel), 'full varianti yo‘q');
  assert.ok(sel.indexOf('value="full"') < sel.indexOf('value="safe"'), 'full birinchi bo‘lsin');
});

// ---- the prompt ----

t('ko‘rsatmada ekran bilan ishlash tartibi bor', () => {
  const i = mainSrc.indexOf('function jarvisPromptBlock');
  const block = mainSrc.slice(i, mainSrc.indexOf('\n}', i));
  assert.ok(/focus_app/.test(block) && /read_window/.test(block) && /press_keys/.test(block),
    'tartib tushuntirilmagan');
  assert.ok(/Telegram/.test(block), 'aniq misol bo‘lishi kerak — aks holda model vositani ishlatmaydi');
});

t('to‘liq rejimda ko‘rsatma qayta so‘ramaslikni aytadi', () => {
  const i = mainSrc.indexOf('function jarvisPromptBlock');
  const block = mainSrc.slice(i, mainSrc.indexOf('\n}', i));
  assert.ok(/TASDIQ SO‘RAMAYDI/.test(block));
  assert.ok(/Pul yoki to‘lov/.test(block), 'pul uchun tasdiq istisnosi bo‘lishi kerak');
});

// ---- the Live engines ----

t('rasm qaytsa, Live rejimi oynani matn ko‘rinishida oladi', () => {
  const i = appSrc.indexOf('async function handleToolCall');
  const block = appSrc.slice(i, i + 1800);
  assert.ok(/read_window/.test(block) && /read_text_on_screen/.test(block),
    'rasm o‘rniga matn o‘qilmaydi — Gemini uchun ko‘r nuqta qoladi');
  assert.ok(!/lekin bu rejimda ko‘ra olmayman'\s*\}/.test(block), 'eski boshi berk javob qolgan');
});

t('yangi vositalarning o‘zbekcha nomi bor (holat satrida ko‘rinadi)', () => {
  // Slice to the end of the object, not a fixed number of characters: adding labels used to
  // push the later ones out of the window and fail a test about something else entirely.
  const i = appSrc.indexOf('const TOOL_LABEL');
  const block = appSrc.slice(i, appSrc.indexOf('\n  };', i));
  for (const n of SCREEN_TOOLS) assert.ok(block.includes(n + ':'), `${n} uchun yozuv yo‘q`);
});

// ---- the self-test ----

t('"Sinab ko‘rish" ekran ruxsatlarini ham tekshiradi', () => {
  const i = mainSrc.indexOf("ipcMain.handle('jarvis:selfTest'");
  const block = mainSrc.slice(i, i + 1400);
  assert.ok(/macUi\.selfTest\(\)/.test(block), 'ekran primitivlari tekshirilmaydi');
});

t('o‘z-o‘zini tekshirish har bir primitivni alohida sinaydi', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-ui.js'), 'utf8');
  const i = src.indexOf('async function selfTest');
  const block = src.slice(i);
  for (const probe of ['Ekran o‘lchami', 'Ekranni ko‘rish', 'Oldindagi dastur', 'Oyna ichini o‘qish', 'Klaviatura']) {
    assert.ok(block.includes(probe), `"${probe}" tekshirilmaydi`);
  }
});

t('ruxsat xatosi tushunarli o‘zbekcha gapga aylanadi', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-ui.js'), 'utf8');
  assert.ok(/-1719/.test(src), 'AppleScript ruxsat xatosi ushlanmaydi');
  assert.ok(/Maxsus imkoniyatlar/.test(src), 'foydalanuvchiga nima qilishini aytmaydi');
});

// ---- coordinates ----

t('rasm mantiqiy o‘lchamga keltiriladi (koordinata 1:1 bo‘lsin)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-ui.js'), 'utf8');
  assert.ok(/sips/.test(src), 'retina rasm kichraytirilmasa koordinata 2 barobar xato bo‘ladi');
  assert.ok(/pointsPerPixel/.test(src), 'masshtab modelga aytilmaydi');
});

t('oyna rasmida soya olib tashlanadi', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-ui.js'), 'utf8');
  assert.ok(/'-o', '-l'/.test(src), 'soya koordinatani surib yuboradi');
});

// ---- OCR: reading apps that expose nothing ----

const ocr = require('../lib/mac-ocr');
const ocrSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-ocr.js'), 'utf8');

t('normallangan koordinata ekran nuqtasiga to‘g‘ri aylanadi', () => {
  // Vision: origin bottom-left, 0..1. Screen: origin top-left, points. Getting the Y flip
  // wrong puts every click in the mirror image of where it belongs.
  assert.ok(/\(1 - l\.y - l\.h \/ 2\)/.test(ocrSrc), 'Y o‘qi aylantirilmagan');
  assert.ok(/\(l\.x \+ l\.w \/ 2\)/.test(ocrSrc), 'X markazi olinmagan');
});

t('o‘qilgan qatorlar o‘qish tartibiga keltiriladi', () => {
  assert.ok(/sort\(\(a, b\) =>/.test(ocrSrc), 'tartiblanmagan — chat teskari o‘qiladi');
  assert.ok(/Math\.abs\(a\.y - b\.y\) > 12/.test(ocrSrc), 'bir qatordagi so‘zlar chapdan o‘ngga bo‘lsin');
});

t('qidiruv aniq moslikni afzal ko‘radi, keyin qism, keyin so‘z', () => {
  const lines = [
    { text: 'Nasibullah hoca', x: 100, y: 200, confidence: 0.9 },
    { text: 'Nasibullah', x: 100, y: 300, confidence: 0.9 },
    { text: 'boshqa odam', x: 100, y: 400, confidence: 0.9 },
  ];
  const r = ocr.find(lines, 'Nasibullah');
  assert.strictEqual(r[0].text, 'Nasibullah', 'aniq moslik birinchi bo‘lsin');
  assert.strictEqual(r.length, 2, 'mos kelmaydigani chiqmasin');
});

t('yarim eslangan nom ham topiladi', () => {
  const lines = [{ text: 'Nasibullah hoca', x: 10, y: 20, confidence: 0.9 }];
  assert.strictEqual(ocr.find(lines, 'nasibullah hoca')[0].text, 'Nasibullah hoca');
  assert.ok(ocr.find(lines, 'hoca').length, 'qism bo‘yicha topilmadi');
});

t('tutuq belgisining turli shakllari bir xil hisoblanadi', () => {
  const lines = [{ text: 'G‘olib Real Metall', x: 10, y: 20, confidence: 0.9 }];
  assert.ok(ocr.find(lines, "G'olib").length, 'to‘g‘ri va qiyshiq tutuq farq qilmasligi kerak');
});

t('bo‘sh so‘rov hech narsa qaytarmaydi', () => {
  assert.deepStrictEqual(ocr.find([{ text: 'a', x: 1, y: 1, confidence: 1 }], ''), []);
});

t('ishonchi past qatorlar tashlanadi', () => {
  assert.ok(/l\.c >= minConfidence/.test(ocrSrc), 'shovqin filtrlanmaydi');
});

t('OCR skripti faylga yozilib ishlatiladi (shell ichiga qo‘yilmaydi)', () => {
  // A screen full of arbitrary text goes through this path; interpolating it into a shell
  // string is how a chat message becomes a command.
  assert.ok(/ensureScript\(shot\)/.test(ocrSrc), 'skript fayl sifatida tayyorlanmaydi');
  assert.ok(/'-l', 'JavaScript', script/.test(ocrSrc), 'skript fayl yo‘li bilan chaqirilmaydi');
  assert.ok(!/'-e', SCRIPT/.test(ocrSrc), 'skript -e bilan uzatilmasin');
});

t('vaqtinchalik skript ishdan keyin o‘chiriladi', () => {
  assert.ok(/unlinkSync\(script\)/.test(ocrSrc), 'har chaqiruvda fayl qolib ketmasin');
});

t('matn o‘qish avval oynadan, bo‘lmasa ekrandan oladi', () => {
  const uiSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-ui.js'), 'utf8');
  const i = uiSrc.indexOf('async function screenText');
  const block = uiSrc.slice(i, i + 2600);
  assert.ok(/uiTree/.test(block) && /ocr\.readScreen/.test(block), 'ikki yo‘l ham bo‘lishi kerak');
  assert.ok(/texts\.length >= 4/.test(block), 'bir-ikki qator oyna o‘qilgan hisoblanmasligi kerak');
  assert.ok(/source/.test(block), 'matn qayerdan olinganini aytmasa, ishonib bo‘lmaydi');
});

t('find_on_screen topilmasa nima qilishni aytadi', () => {
  const uiSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-ui.js'), 'utf8');
  const i = uiSrc.indexOf('async function findOnScreen');
  const block = uiSrc.slice(i, i + 1200);
  assert.ok(/scroll/.test(block) && /cmd\+f/.test(block), 'boshi berk javob bermasin');
});

t('o‘z-o‘zini tekshirish OCR’ni ham sinaydi', () => {
  const uiSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-ui.js'), 'utf8');
  assert.ok(/Ekrandagi matnni o‘qish \(OCR\)/.test(uiSrc));
});

// ---- permissions ----

t('ruxsat vositalari bor va xavfli emas', () => {
  for (const n of ['check_permissions', 'open_permission_settings']) {
    assert.ok(actions.BY_NAME[n], `${n} yo‘q`);
    assert.strictEqual(actions.isDanger(n), false);
  }
});

t('ko‘rsatma ruxsatni o‘zi hal qilishni buyuradi', () => {
  const i = mainSrc.indexOf('function jarvisPromptBlock');
  const block = mainSrc.slice(i, mainSrc.indexOf('\n}', i));
  assert.ok(/check_permissions/.test(block) && /open_permission_settings/.test(block),
    'model ruxsat oynasini o‘zi ochishni bilmaydi');
  assert.ok(/qayta ochsin|QAYTA ISHGA TUSHIRISH/.test(block),
    'qayta ishga tushirish kerakligi aytilmagan — ruxsat yoqilsa ham ishlamaydi');
});

t('Telegram oyna ichini ko‘rsatmasligi ko‘rsatmada aytilgan', () => {
  const i = mainSrc.indexOf('function jarvisPromptBlock');
  const block = mainSrc.slice(i, mainSrc.indexOf('\n}', i));
  assert.ok(/KO‘RSATMAYDI/.test(block));
  assert.ok(/find_on_screen/.test(block), 'bosish uchun qanday koordinata olinishi aytilmagan');
});

// ---- the screen-recording probe ----
//
// Three probes were written before this one and all three were wrong. The checks below pin
// down what was verified by running it on the actual Mac, so a future "simplification"
// cannot quietly reintroduce any of them.

const permSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'permissions.js'), 'utf8');
const probeBlock = permSrc.slice(permSrc.indexOf('async function probeScreen'),
                                permSrc.indexOf('async function requestScreen'));

t('ekran ruxsati System Events bilan tekshirilmaydi', () => {
  // System Events reads window titles through the ACCESSIBILITY API, so it reports the
  // wrong permission entirely.
  assert.ok(!/System Events/.test(probeBlock));
});

t('mavjud bo‘lmagan API’larga tayanmaydi', () => {
  // Verified undefined in this Mac's JXA bridge.
  assert.ok(!/\$\.CGPreflightScreenCaptureAccess/.test(probeBlock));
  assert.ok(!/\$\.CGRequestScreenCaptureAccess/.test(permSrc.replace(/\/\/.*$/gm, '')));
  assert.ok(!/deepUnwrap/.test(permSrc.replace(/\/\/.*$/gm, '')), 'oyna ro‘yxati yo‘li ishlamaydi');
});

t('mavjud bo‘lmagan TCC bazasiga tayanmaydi', () => {
  // macOS 26 has no ~/Library/Application Support/com.apple.TCC/TCC.db.
  assert.ok(!/sqlite3/.test(permSrc.replace(/\/\/.*$/gm, '')));
});

t('tekshiruv — qobiliyatning o‘zi: ekranni olib o‘qiydi', () => {
  assert.ok(/ocr\.screenHasText/.test(probeBlock), 'haqiqiy sinov o‘rniga taxmin ishlatilyapti');
  const ocrSrcNow = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-ocr.js'), 'utf8');
  assert.ok(/async function screenHasText/.test(ocrSrcNow));
  assert.ok(/screencapture/.test(ocrSrcNow) && /osascript/.test(ocrSrcNow));
});

t('bir nechta qator o‘qilsa — ruxsat bor', () => {
  assert.ok(/r\.count >= 4/.test(probeBlock), 'chegara yo‘q');
  assert.ok(/granted: true/.test(probeBlock));
});

t('hech narsa o‘qilmasa — ruxsat yo‘q, sababi bilan', () => {
  assert.ok(/granted: false/.test(probeBlock));
  assert.ok(/Ruxsat so‘rash/.test(probeBlock), 'nima qilish kerakligi aytilmagan');
});

t('oraliq holat "yo‘q" deb aytilmaydi', () => {
  assert.ok(/r\.count > 0/.test(probeBlock) && /granted: 'unknown'/.test(probeBlock),
    'bir-ikki qator o‘qilgani yolg‘on "yo‘q"ga aylanmasin');
});

t('vaqtinchalik rasm o‘chiriladi', () => {
  const ocrSrcNow = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-ocr.js'), 'utf8');
  const i = ocrSrcNow.indexOf('async function screenHasText');
  const block = ocrSrcNow.slice(i, i + 2600);
  assert.ok(/finally \{/.test(block) && /unlinkSync\(shot\)/.test(block),
    'ekran rasmi diskda qolib ketmasin');
});

t('ruxsat so‘rash tizim sozlamalarini qaytarmaydi (tccutil ishlatilmaydi)', () => {
  // tccutil reset clears a system privacy service. Whether a bundle id really scopes it on
  // macOS 26 could not be verified, and being wrong strips the grant from every other app.
  assert.ok(!/run\('tccutil'/.test(permSrc), 'tccutil chaqirilyapti — bu butun tizimga tegishi mumkin');
});

t('ruxsat so‘rash: urinish orqali macOS so‘rovini chiqaradi', () => {
  const req = permSrc.slice(permSrc.indexOf('async function requestScreen'));
  assert.ok(/screencapture/.test(req), 'urinishsiz macOS so‘rov oynasini ko‘rsatmaydi');
  assert.ok(/openPane\('screen'\)/.test(req), 'bo‘lmasa sozlamalar ochilsin');
  assert.ok(req.indexOf('probeScreen()') < req.indexOf('screencapture'),
    'ishlayotgan bo‘lsa bezovta qilinmasin');
});

t('xato xabari ruxsatni bir yoqlama ayblamaydi', () => {
  // The same macOS message covers a missing grant and a display it cannot read.
  assert.ok(/ekran o‘chiq/.test(probeBlock), 'ikkinchi sabab aytilmagan');
});

// ---- finishing the job ----

t('vosita sikli qadam soniga emas, vaqtga bog‘langan', () => {
  // Eight rounds ran out in the middle of sending a Telegram message: the chat was open,
  // nothing was typed, and the loop returned quietly.
  const cl = fs.readFileSync(path.join(__dirname, '..', 'lib', 'claude.js'), 'utf8');
  assert.ok(/budgetMs/.test(cl), 'vaqt chegarasi yo‘q');
  assert.ok(/Date\.now\(\) > deadline/.test(cl), 'chegara tekshirilmaydi');
  // Anchor on the interactive turn: other call sites (the autopilot) have their own budget.
  const i = mainSrc.indexOf("async function claudeTurn(");
  const block = mainSrc.slice(i, mainSrc.indexOf('\n}\n', i));
  assert.ok(/maxRounds: 40/.test(block), 'ekran ishi uchun 8 qadam kam');
  assert.ok(/budgetMs: \d{5,}/.test(block));
});

t('budjet tugasa, qayerda to‘xtagani aytiladi', () => {
  const cl = fs.readFileSync(path.join(__dirname, '..', 'lib', 'claude.js'), 'utf8');
  assert.ok(/stoppedEarly/.test(cl), 'to‘xtash sababi qaytarilmaydi');
  assert.ok(/“Bajardim” dema/.test(cl), 'tugatmagan ish tugagandek eshitiladi');
  assert.ok(/r\.truncated/.test(mainSrc), 'jurnalga yozilmaydi');
});

t('aytilgan xabar uchun qayta tasdiq so‘ralmaydi', () => {
  const i = mainSrc.indexOf('function jarvisPromptBlock');
  const block = mainSrc.slice(i, mainSrc.indexOf('\n}', i));
  assert.ok(/bu noaniq emas: yoz va yubor/.test(block),
    'kimga va nima yozish aytilgan bo‘lsa to‘xtamasligi kerak');
  assert.ok(!/boshqa odamga ketadigan xabar bo‘lsa/.test(block), 'eski istisno qolgan');
  assert.ok(/Pul yoki to‘lov/.test(block), 'pul uchun tasdiq qolishi kerak');
});

t('ko‘rsatma ishni oxirigacha olib borishni talab qiladi', () => {
  const i = mainSrc.indexOf('function jarvisPromptBlock');
  const block = mainSrc.slice(i, mainSrc.indexOf('\n}', i));
  assert.ok(/Ishni oxirigacha olib bor/.test(block));
  assert.ok(/kursor qo‘yilishi SHART/.test(block),
    'xabar yozishdan oldin maydonni bosish kerakligi aytilmagan');
});

// ---- the migration ----

t('eski o‘rnatmada ham so‘rash o‘chadi (ko‘chirish)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'store.js'), 'utf8');
  assert.ok(/function migrate/.test(src), 'ko‘chirish yo‘q — yangi standart faqat toza o‘rnatmaga tegadi');
  assert.ok(/autonomyMigrated/.test(src), 'bir martalik belgisi yo‘q');
  const i = src.indexOf('function migrate');
  const block = src.slice(i, i + 500);
  assert.ok(/'safe'/.test(block) && /'full'/.test(block), 'safe → full ko‘chmaydi');
});

t('ko‘chirish bir marta ishlaydi — keyin tanlov hurmat qilinadi', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'store.js'), 'utf8');
  const i = src.indexOf('function migrate');
  const block = src.slice(i, i + 500);
  assert.ok(/if \(!s\.autonomyMigrated\)/.test(block),
    'belgisiz ko‘chirish har safar foydalanuvchi tanlovini bosib ketadi');
});

setTimeout(() => {
  console.log(`\n${pass} ok, ${fail} fail`);
  process.exit(fail ? 1 : 0);
}, 150);
