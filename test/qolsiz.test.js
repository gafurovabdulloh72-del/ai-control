// "Qo'lsiz" (mashina) rejimi — lib/handsfree.js testlari.
//
// NEGA BU TEST MUHIM: egasi mashina haydab turganda ekranga qaramaydi va tugma
// bosmaydi. Ya'ni bu rejimda har xato JIM o'tadi — u xatoni ko'rmaydi, faqat
// keyinroq "ish bajarilmagan" ekanini bilib qoladi. Mac'da sinab bo'lmaydi
// (bu Linux konteyner), shuning uchun butun mantiq sof funksiyalarga ajratilgan
// va shu yerda tekshiriladi.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
// Manbani qoida bo'yicha skanerlaganda IZOHLAR hisobga olinmasligi kerak: izohda
// "Electron kerak emas" yoki "ekranda ko'rsatdim DEYILMAYDI" deb YOZILGAN bo'lsa,
// bu qoidaning buzilishi emas — aksincha, sababi yozilgani.
const code = (p) => read(p)
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .split('\n').map((l) => l.replace(/(^|\s)\/\/.*$/, '')).join('\n');

const hf = require('../lib/handsfree');
const { CarMode, shortenForSpeech, parseConfirm, needsScreen, micPreset } = hf;

// Testlar ketma-ket yuguradi (ba'zilari `await` qiladi — tasdiq javobi Promise),
// shuning uchun navbatga qo'yib keyin bittalab bajaramiz. Chiqish ko'rinishi
// loyihadagi boshqa testlar bilan bir xil.
let pass = 0, fail = 0;
const jobs = [];
function t(name, fn) { jobs.push({ name, fn }); }
function section(title) { jobs.push({ header: title }); }

// ---------------------------------------------------------------------------
section('1. shortenForSpeech — ekran javobini ovozga moslash');

t('markdown belgilari ovozda o‘qilmaydi', () => {
  const r = shortenForSpeech('**Tayyor**, `reel.mp4` *saqlandi*');
  assert.ok(r, 'natija null bo‘lmasligi kerak');
  assert.ok(!/[*`#]/.test(r.text), 'markdown belgisi qolib ketgan: ' + r.text);
  assert.ok(/Tayyor/.test(r.text) && /reel\.mp4/.test(r.text), 'matn yo‘qolgan: ' + r.text);
});

t('sarlavha, iqtibos va kod bloki tashlanadi', () => {
  const r = shortenForSpeech('# Natija\n> izoh\nTayyor.\n```js\nconst x = 1;\n```');
  assert.ok(!/```|#|>/.test(r.text), 'belgilar qolgan: ' + r.text);
  assert.ok(!/const x/.test(r.text), 'kod bloki ovozda o‘qilib qolyapti');
  assert.ok(/Tayyor/.test(r.text));
});

t('fayl yo‘li faqat fayl nomiga aylanadi', () => {
  const r = shortenForSpeech('/Users/abdulloh/Desktop/montaj/reel-final.mp4 saqlandi');
  assert.strictEqual(r.text, 'reel-final.mp4 saqlandi');
});

t('~ bilan boshlangan yo‘l ham qisqaradi', () => {
  const r = shortenForSpeech('~/Documents/hisobot.pdf tayyor');
  assert.ok(/^hisobot\.pdf/.test(r.text), r.text);
  assert.ok(!/Documents/.test(r.text), 'papka nomi qolib ketgan');
});

t('so‘z ichidagi tire buzilmaydi', () => {
  // "reel-final" ni "reel final" qilib yuborsa fayl nomi noto‘g‘ri aytiladi —
  // egasi keyin uni topa olmaydi.
  const r = shortenForSpeech('reel-final.mp4 va lower-third.aep');
  assert.ok(/reel-final\.mp4/.test(r.text) && /lower-third\.aep/.test(r.text), r.text);
});

t('URL "havola" deb ataladi', () => {
  const r = shortenForSpeech('Hisob: https://aistudio.google.com/billing yoki www.example.com');
  assert.ok(!/https?:|www\./.test(r.text), 'manzil hali o‘qilyapti: ' + r.text);
  assert.strictEqual((r.text.match(/havola/g) || []).length, 2);
});

t('markdown havolaning faqat matni qoladi', () => {
  const r = shortenForSpeech('[hisobni ochish](https://aistudio.google.com/billing) kerak');
  assert.strictEqual(r.text, 'hisobni ochish kerak');
});

t('12 bandli ro‘yxat → 3 ta + "yana 9 tasi bor"', () => {
  const list = Array.from({ length: 12 }, (_, i) => `${i + 1}. fayl${i + 1}`).join(' ');
  const r = shortenForSpeech('Topdim: ' + list);
  assert.strictEqual(r.dropped, 9, 'tashlangan band soni noto‘g‘ri');
  assert.ok(/yana 9 tasi bor/i.test(r.text), r.text);
  assert.ok(/fayl1/.test(r.text) && /fayl3/.test(r.text), 'eng muhim 3 tasi yo‘q');
  assert.ok(!/fayl7/.test(r.text), '7-band hali ro‘yxatda');
});

t('belgili (bullet) uzun ro‘yxat ham qisqaradi', () => {
  const r = shortenForSpeech('- bir\n- ikki\n- uch\n- to‘rt\n- besh');
  assert.strictEqual(r.dropped, 2);
  assert.ok(/yana 2 tasi bor/i.test(r.text), r.text);
});

t('qisqa ro‘yxat (3 band) kesilmaydi — hammasi aytiladi', () => {
  const r = shortenForSpeech('1. bir 2. ikki 3. uch');
  assert.strictEqual(r.dropped, 0);
  assert.ok(/bir/.test(r.text) && /ikki/.test(r.text) && /uch/.test(r.text), r.text);
  assert.ok(!/yana/i.test(r.text));
});

t('o‘lchov birligi o‘zbekcha aytiladi: 163.3 GB → 163 gigabayt', () => {
  const r = shortenForSpeech('Diskda 163.3 GB bo‘sh, 87% ishlatilgan.');
  assert.ok(/163 gigabayt/.test(r.text), r.text);
  assert.ok(!/GB|%/.test(r.text), 'birlik belgisi qolgan: ' + r.text);
  assert.ok(/87 foiz/.test(r.text), r.text);
});

t('kichik sondagi kasr saqlanadi (2.5 GB ≠ 2 GB)', () => {
  const r = shortenForSpeech('Fayl 2.5 GB.');
  assert.ok(/2 nuqta 5 gigabayt/.test(r.text), r.text);
});

t('soat tabiiy shaklda: 09:00 → "ertalab to‘qqizda"', () => {
  const r = shortenForSpeech('Yig‘ilish 09:00 da.');
  assert.ok(/ertalab to‘qqizda|ertalab to'qqizda/.test(r.text), r.text);
  // "to'qqiz nol nol" ko'rinishi TAQIQLANGAN — ovozda tushunarsiz.
  assert.ok(!/nol nol/.test(r.text), r.text);
  // Qo'shimcha ikki marta chiqmasin ("to'qqizda da").
  assert.ok(!/da da/.test(r.text), r.text);
});

t('kun qismi va yarim soat to‘g‘ri aytiladi', () => {
  assert.ok(/kunduzi ikki yarim/.test(shortenForSpeech('14:30 da').text));
  assert.ok(/kechqurun olti qirq besh/.test(shortenForSpeech('18:45 da').text));
  assert.ok(/tunda o‘n ikki|tunda o'n ikki/.test(shortenForSpeech('00:15 da').text));
});

t('kadr nisbati (16:9) soat deb o‘qilmaydi', () => {
  // Bir xonali "daqiqa" soat emas — aks holda "kunduzi to‘rt to‘qqizda" degan
  // soxta fakt chiqardi.
  const r = shortenForSpeech('Format 16:9 bo‘ldi');
  assert.ok(/16:9/.test(r.text), r.text);
});

t('chegaradan oshsa kesiladi va "batafsilini keyin aytaman" deyiladi', () => {
  const long = Array.from({ length: 90 }, (_, i) => 'so‘z' + i).join(' ') + '.';
  const r = shortenForSpeech(long, { maxWords: 45 });
  assert.strictEqual(r.cut, true);
  assert.ok(/batafsilini keyin aytaman/i.test(r.text), r.text);
  assert.ok(r.text.split(/\s+/).length <= 50, 'kesilmagan: ' + r.text.split(/\s+/).length);
});

t('kesilganda EKRANGA yo‘llanma berilmaydi', () => {
  // Egasi ekranga qaramaydi — "to‘liq javobni ekranda ko‘rsatdim" foydasiz gap.
  const long = Array.from({ length: 120 }, () => 'gap').join(' ');
  const r = shortenForSpeech(long);
  assert.ok(!/ekran/i.test(r.text), r.text);
  assert.ok(!/ekranda ko/i.test(code('lib/handsfree.js')),
    'kodda "ekranda ko‘rsatdim" iborasi bor');
});

t('chegara ostidagi matn tegilmaydi', () => {
  const r = shortenForSpeech('Telegramga yozdim.');
  assert.strictEqual(r.text, 'Telegramga yozdim.');
  assert.strictEqual(r.cut, false);
  assert.strictEqual(r.dropped, 0);
});

t('bo‘sh yoki faqat belgi bo‘lsa null', () => {
  assert.strictEqual(shortenForSpeech(''), null);
  assert.strictEqual(shortenForSpeech('   '), null);
  assert.strictEqual(shortenForSpeech('***'), null);
  assert.strictEqual(shortenForSpeech('--- ### `` '), null);
  assert.strictEqual(shortenForSpeech(null), null);
  assert.strictEqual(shortenForSpeech(undefined), null);
});

t('ko‘p qatorli javob jumlalarga bo‘linadi', () => {
  // Nuqta qo‘yilmasa TTS ikki qatorni bitta uzun gap qilib o‘qiydi.
  const r = shortenForSpeech('Telegram ochildi\nXabar yozildi');
  assert.ok(/ochildi\. Xabar/.test(r.text), r.text);
});

// ---------------------------------------------------------------------------
section('2. parseConfirm — ovozli tasdiq');

t('oddiy tasdiq shakllari → yes', () => {
  ['ha', 'ha bo‘ladi', 'mayli', 'qani', 'davom et', 'xo‘p', 'bo‘pti', 'albatta', 'yaxshi', 'qilaver']
    .forEach((s) => assert.strictEqual(parseConfirm(s), 'yes', s));
});

t('inkor shakllari → no', () => {
  ['yo‘q', 'yoq', 'yo‘q kerak emas', 'kerak emas', 'kerakmas', 'shart emas', 'qilma', 'yuborma']
    .forEach((s) => assert.strictEqual(parseConfirm(s), 'no', s));
});

t('to‘xtatish → cancel', () => {
  ['to‘xta', 'toxta', 'to‘xtat', 'bekor qil', 'bekor', 'qo‘y', 'stop']
    .forEach((s) => assert.strictEqual(parseConfirm(s), 'cancel', s));
});

t('kechiktirish → later', () => {
  ['keyin', 'keyinroq', 'hozir emas', 'to‘xtaganimda', 'bo‘sh vaqtda']
    .forEach((s) => assert.strictEqual(parseConfirm(s), 'later', s));
});

t('ruscha javoblar ham tanaladi', () => {
  assert.strictEqual(parseConfirm('да'), 'yes');
  assert.strictEqual(parseConfirm('давай'), 'yes');
  assert.strictEqual(parseConfirm('нет'), 'no');
  assert.strictEqual(parseConfirm('не надо'), 'no');
  assert.strictEqual(parseConfirm('потом'), 'later');
  assert.strictEqual(parseConfirm('отмени'), 'cancel');
});

t('"yo‘q qilma" — INKOR, "yo‘q qil" — buyruq', () => {
  // Eng xatarli tuzoq: "yo‘q" so‘zi "yo‘q qil" (= o‘chir!) ichida ham bor.
  assert.strictEqual(parseConfirm('yo‘q qilma'), 'no', 'inkor tanilmadi');
  assert.strictEqual(parseConfirm('yo‘q qilmang'), 'no');
  // "yo‘q qil" ni 'no' deb o‘qish — xato: egasi aslida o‘chirishni so‘rayapti.
  assert.notStrictEqual(parseConfirm('yo‘q qil'), 'no');
  assert.notStrictEqual(parseConfirm('yo‘q qiling'), 'no');
});

t('"yo‘q qil" noaniq — taxmin qilinmaydi (null)', () => {
  // Bu "yo‘q" (rad) ham, "qil" (bajar) ham bo‘lishi mumkin. Xavfli ishda taxmin
  // qaytarib bo‘lmaydigan xato, shuning uchun ilova qayta so‘raydi.
  assert.strictEqual(parseConfirm('yo‘q qil'), null);
});

t('"ha, yo‘q qil" — tasdiq (ha so‘zi bor)', () => {
  assert.strictEqual(parseConfirm('ha, yo‘q qil'), 'yes');
});

t('qarama-qarshi javob → null', () => {
  assert.strictEqual(parseConfirm('ha yo‘q bilmadim'), null);
  assert.strictEqual(parseConfirm('bilmadim'), null);
  assert.strictEqual(parseConfirm('nima dedingiz'), null);
});

t('to‘xtatish tasdiqdan kuchli: "ha, bekor qil" → cancel', () => {
  assert.strictEqual(parseConfirm('ha, bekor qil'), 'cancel');
});

t('"to‘xtamasdan davom et" to‘xtatish deb o‘qilmaydi', () => {
  // So‘z chegarasi bo‘lmasa /to‘xta/ "to‘xtamasdan" ichiga ham tushib ketardi.
  assert.strictEqual(parseConfirm('to‘xtamasdan davom et'), 'yes');
});

t('tutuq belgisining har xil shakli bir xil tushuniladi', () => {
  ['yo‘q', "yo'q", 'yoʻq', 'yo`q', 'yoq'].forEach((s) =>
    assert.strictEqual(parseConfirm(s), 'no', s));
});

t('bo‘sh/noto‘g‘ri kirish → null', () => {
  [null, undefined, '', '   ', '...', 42, {}].forEach((s) =>
    assert.strictEqual(parseConfirm(s), null, String(s)));
});

// ---------------------------------------------------------------------------
section('3. needsScreen — ekran kerak bo‘lgan vositalar');

t('ekranni ko‘rish/rasm vositalari → true', () => {
  ['see_screen', 'take_screenshot', 'read_window', 'read_text_on_screen', 'find_on_screen']
    .forEach((n) => assert.strictEqual(needsScreen(n), true, n));
});

t('bosish/yozish vositalari → true', () => {
  ['click', 'press_keys', 'scroll', 'menu_click', 'type_text', 'click_web', 'fill_web']
    .forEach((n) => assert.strictEqual(needsScreen(n), true, n));
});

t('arrange_windows va ekran ko‘rinishi → true', () => {
  ['arrange_windows', 'set_appearance', 'set_brightness', 'reveal_in_finder']
    .forEach((n) => assert.strictEqual(needsScreen(n), true, n));
});

t('ovozda ma’noli o‘qish vositalari → false', () => {
  ['system_status', 'calendar_events', 'reminders_list', 'notes_search', 'search_files',
    'clipboard_get', 'check_permissions', 'user_busy', 'say_progress', 'adobe_status',
    'whats_open', 'set_volume', 'reminder_add', 'note_add']
    .forEach((n) => assert.strictEqual(needsScreen(n), false, n));
});

t('noma’lum nom va noto‘g‘ri tur → false (eski xulq saqlanadi)', () => {
  // `true` qaytarsak kelajakda qo‘shilgan har vosita jimgina bloklanardi.
  [null, undefined, '', 'yoq_bunday_vosita', 123, {}, []]
    .forEach((n) => assert.strictEqual(needsScreen(n), false, String(n)));
  assert.strictEqual(needsScreen('  click  '), true, 'bo‘sh joy tozalanmayapti');
});

t('ro‘yxatdagi har nom mac-actions.js TOOLS da haqiqatan bor', () => {
  // Nom xato yozilsa (masalan "screenshot" o‘rniga "take_screen") bloklash
  // ISHLAMAYDI va xato jim o‘tadi — mashinada egasi buni sezmaydi.
  const src = read('lib/mac-actions.js');
  const have = new Set((src.match(/name: '([a-z_]+)'/g) || []).map((m) => m.slice(7, -1)));
  const missing = [...hf._screenTools].filter((n) => !have.has(n));
  assert.deepStrictEqual(missing, [], 'TOOLS da yo‘q nomlar: ' + missing.join(', '));
});

// ---------------------------------------------------------------------------
section('4. micPreset — mikrofon chegaralari');

t('uchta rejim ham {minLoud, noiseMult, agc} qaytaradi', () => {
  ['car', 'quiet', 'office'].forEach((m) => {
    const p = micPreset(m);
    assert.strictEqual(typeof p.minLoud, 'number', m);
    assert.strictEqual(typeof p.noiseMult, 'number', m);
    assert.strictEqual(typeof p.agc, 'boolean', m);
  });
});

t('mashina rejimi eng qattiq chegara', () => {
  const car = micPreset('car'), office = micPreset('office'), quiet = micPreset('quiet');
  assert.ok(car.minLoud > office.minLoud, 'mashina ofisdan qattiq bo‘lishi kerak');
  assert.ok(office.minLoud > quiet.minLoud, 'ofis jim xonadan qattiq bo‘lishi kerak');
  assert.ok(car.noiseMult > office.noiseMult, 'shovqin ko‘paytirgichi oshmagan');
  // app.js dagi `strict` darajasida (0.022) — 1.16.2 da ikkisi ham pasaytirildi:
  // 0.045 radio uchun hisoblangan edi, lekin egasining o‘z ovozini ham to‘sib qo‘ydi
  // ("baqirishga to‘g‘ri kelyapti"). Radioni endi noiseMult (4×) ajratadi.
  assert.ok(car.minLoud >= 0.022 && car.minLoud <= 0.030, 'app.js strict darajasida bo‘lishi kerak');
  assert.ok(car.onsetFrames > office.onsetFrames, 'mashinada ochilish kechroq bo‘lishi kerak');
});

t('mashinada AGC o‘chiq', () => {
  // Avto-kuchaytirish egasi jim turganda radio ovozini uning darajasiga
  // ko‘taradi — ya’ni ajratmoqchi bo‘lgan farqni yo‘q qiladi.
  assert.strictEqual(micPreset('car').agc, false);
  assert.strictEqual(micPreset('quiet').agc, true);
});

t('mashinada gap kutish vaqti uzunroq', () => {
  // Yo‘lga qarab gapirgani uchun pauza uzun bo‘ladi; 700 ms gapni yarmida kesardi.
  assert.ok(micPreset('car').hangMs > micPreset('quiet').hangMs);
  assert.ok(micPreset('car').onsetFrames > micPreset('quiet').onsetFrames);
});

t('noma’lum rejim → ofis (va qaysi sozlama qo‘llangani ko‘rinadi)', () => {
  assert.strictEqual(micPreset('samolyot').mode, 'office');
  assert.strictEqual(micPreset(undefined).mode, 'office');
  assert.strictEqual(micPreset('CAR').mode, 'car', 'katta harf qabul qilinmayapti');
});

t('haqiqiy SpeechGate bilan: radio darajasidagi ovoz mashinada gate ochmaydi', () => {
  // renderer/speech.js ning O‘ZI yuklanadi (stub emas) — chegaralar amalda
  // ishlashini tekshiramiz.
  const { SpeechGate } = require('../renderer/speech');
  const mk = (mode) => {
    const p = micPreset(mode);
    // `allowSoft` — renderer/app.js xuddi shunday uzatadi (`sens.soft !== false`):
    // mashinada yumshoq (past ovozli) yo'l yopiq, aks holda radio gapi o'tib ketadi.
    return new SpeechGate({ minLoud: p.minLoud, noiseMult: p.noiseMult, floor: p.floor, allowSoft: p.soft !== false });
  };
  const road = { rms: 0.02, band: 0.30, zcr: 200 };   // dvigatel/yo‘l: ovozga o‘xshamaydi
  const radio = { rms: 0.07, band: 0.60, zcr: 1500 }; // radio gapi: "odam ovozi" ko‘rinishida
  const ega = { rms: 0.25, band: 0.65, zcr: 1800 };   // egasi, mikrofonga yaqin

  const car = mk('car'), quiet = mk('quiet');
  for (let i = 0; i < 200; i++) { car.push(road, 100); quiet.push(road, 100); }

  for (let i = 0; i < 5; i++) car.push(radio, 100);
  assert.strictEqual(car.speaking, false, 'mashinada radio ovozi gate’ni ochib yubordi');

  for (let i = 0; i < 5; i++) quiet.push(radio, 100);
  assert.strictEqual(quiet.speaking, true, 'jim xonada shu ovoz ochishi kerak edi');

  const car2 = mk('car');
  for (let i = 0; i < 200; i++) car2.push(road, 100);
  for (let i = 0; i < 4; i++) car2.push(ega, 100);
  assert.strictEqual(car2.speaking, true, 'egasining ovozi mashinada ham eshitilishi kerak');
});

// ---------------------------------------------------------------------------
section('5. CarMode — holat mashinasi');

// Soat va taymerlar tashqaridan beriladi: 20 soniyalik tasdiq chegarasini testda
// haqiqatan 20 soniya kutib o‘tirmaslik uchun.
function fakeTime() {
  let now = 0;
  const timers = [];
  return {
    now: () => now,
    advance(ms) {
      now += ms;
      timers.filter((x) => !x.done && x.at <= now).forEach((x) => { x.done = true; x.fn(); });
    },
    setTimer(fn, ms) { const x = { fn, at: now + ms, done: false }; timers.push(x); return x; },
    clearTimer(x) { if (x) x.done = true; },
  };
}

function mkCar(extra) {
  const ft = fakeTime();
  const log = { say: [], enq: [], run: [], ask: [], logs: [], states: [] };
  const car = new CarMode(Object.assign({
    clock: ft.now, setTimer: ft.setTimer, clearTimer: ft.clearTimer,
    onSay: (txt) => { log.say.push(txt); log.states.push(car.state); },
    onEnqueue: (task) => log.enq.push(task),
    onRun: (task) => log.run.push(task),
    onAsk: (q) => log.ask.push(q),
    onLog: (lvl, msg) => log.logs.push(lvl + ': ' + msg),
  }, extra || {}));
  car.start();
  return { car, log, ft };
}

t('start → listening, stop → off', () => {
  const { car } = mkCar();
  assert.strictEqual(car.state, 'listening');
  car.stop();
  assert.strictEqual(car.state, 'off');
});

t('o‘chiq holatda eshitilgan gap olinmaydi', () => {
  const { car, log } = mkCar();
  car.stop();
  const r = car.heard('telegramni och');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.why, 'off');
  assert.strictEqual(log.run.length, 0);
});

t('eshitilgan buyruq bajarishga ketadi va holat working bo‘ladi', () => {
  const { car, log } = mkCar();
  const r = car.heard('telegramni och');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(log.run.length, 1);
  assert.strictEqual(log.run[0].text, 'telegramni och');
  assert.strictEqual(car.state, 'working');
});

t('working holatida yangi buyruq RAD ETILMAYDI — navbatga qo‘yiladi', () => {
  // Eng muhim talab: egasi birinchi ish tugashini kutib o‘tirmaydi.
  const { car, log } = mkCar();
  car.heard('telegramni och');
  const r = car.heard('xotiraga yozib qo‘y');
  assert.strictEqual(r.ok, true, 'buyruq rad etilgan');
  assert.strictEqual(r.queued, true);
  assert.strictEqual(log.enq.length, 1, 'onEnqueue chaqirilmagan');
  assert.strictEqual(log.enq[0].text, 'xotiraga yozib qo‘y');
  assert.strictEqual(log.run.length, 1, 'ikkinchi ish parallel ishga tushib ketgan');
  assert.ok(log.say.some((s) => /navbatga/i.test(s)), 'egasiga ovozda aytilmadi');
});

t('navbatga qo‘yilgan buyruq yo‘qolmaydi (matni saqlanadi)', () => {
  const { car, log } = mkCar();
  car.heard('bir');
  car.heard('ikki');
  car.heard('uch');
  assert.deepStrictEqual(log.enq.map((x) => x.text), ['ikki', 'uch']);
  assert.strictEqual(car.status().queued, 2);
});

t('3 soniya ichida takrorlangan bir xil buyruq tashlanadi (aks-sado)', () => {
  const { car, log, ft } = mkCar();
  car.heard('ovozni pasaytir');
  ft.advance(1200);
  const r = car.heard('Ovozni pasaytir!');   // bosh harf/tinish — ayni gap
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.why, 'echo');
  assert.strictEqual(log.enq.length, 0, 'aks-sado navbatga tushib ketgan');
  assert.strictEqual(log.run.length, 1);
});

t('3 soniyadan keyin aytilgan bir xil buyruq qabul qilinadi', () => {
  const { car, log, ft } = mkCar();
  car.heard('ovozni pasaytir');
  ft.advance(4000);
  const r = car.heard('ovozni pasaytir');
  assert.strictEqual(r.ok, true, 'haqiqiy takror buyruq ham tashlangan');
  assert.strictEqual(log.enq.length, 1);
});

t('boshqa buyruq aks-sado deb tashlanmaydi', () => {
  const { car, log } = mkCar();
  car.heard('telegramni och');
  car.heard('chromni och');
  assert.strictEqual(log.enq.length, 1);
});

t('taskDone — javob qisqartirilib ovozda aytiladi', () => {
  const { car, log } = mkCar();
  const r = car.heard('diskni tekshir');
  car.taskDone(r.id, 'Diskda **163.3 GB** bo‘sh.');
  assert.strictEqual(log.say.length, 1);
  assert.ok(/163 gigabayt/.test(log.say[0]), log.say[0]);
  assert.ok(!/\*\*/.test(log.say[0]), 'markdown ovozga ketyapti');
  assert.strictEqual(log.states[0], 'speaking', 'gapirganda holat speaking emas');
  assert.strictEqual(car.state, 'listening', 'gapirgandan keyin tinglashga qaytmadi');
});

t('bo‘sh natijada "bajardim" deb yolg‘on aytilmaydi', () => {
  const { car, log } = mkCar();
  const r = car.heard('nimadir qil');
  car.taskDone(r.id, '');
  assert.ok(!/bajardim/i.test(log.say[0]), log.say[0]);
  assert.strictEqual(log.say[0], 'Tayyor.');
});

t('taskFailed — "bajarmadim" + sabab aytiladi', () => {
  const { car, log } = mkCar();
  const r = car.heard('telegramga yoz');
  car.taskFailed(r.id, new Error('Telegram ochilmadi'));
  assert.ok(/bajarmadim/i.test(log.say[0]), log.say[0]);
  assert.ok(/Telegram ochilmadi/.test(log.say[0]), 'sabab aytilmadi: ' + log.say[0]);
  assert.ok(!/bajardim/i.test(log.say[0]));
  assert.strictEqual(car.state, 'listening');
});

t('sabab bo‘lmasa "bilmadim" ma’nosida aytiladi', () => {
  const { car, log } = mkCar();
  const r = car.heard('nimadir');
  car.taskFailed(r.id, null);
  assert.ok(/noma’lum|noma'lum/.test(log.say[0]), log.say[0]);
});

t('confirmNeeded → confirming holati va savol beriladi', () => {
  const { car, log } = mkCar();
  car.confirmNeeded('Sanjarga xabar yuboraymi?');
  assert.strictEqual(car.state, 'confirming');
  assert.strictEqual(log.ask.length, 1);
  assert.strictEqual(log.ask[0].question, 'Sanjarga xabar yuboraymi?');
});

t('confirming: 20 soniyada javob kelmasa XAVFLI ISH BAJARILMAYDI', async () => {
  const { car, log, ft } = mkCar();
  const p = car.confirmNeeded('Faylni o‘chiraymi?');
  ft.advance(19000);
  assert.strictEqual(car.state, 'confirming', '19 soniyada javob kutilishi kerak');
  ft.advance(1500);
  const res = await p;
  assert.strictEqual(res.ok, false, 'javobsiz holda ish bajarilib ketgan');
  assert.strictEqual(res.answer, 'timeout');
  assert.ok(log.say.some((s) => /javob kelmadi/i.test(s) && /bajarmadim/i.test(s)),
    'jim qolgan: ' + JSON.stringify(log.say));
  assert.strictEqual(car.state, 'listening');
});

t('confirming: "ha bo‘ladi" → ish tasdiqlanadi', async () => {
  const { car } = mkCar();
  const p = car.confirmNeeded('Yuboraymi?');
  car.confirmAnswer('ha bo‘ladi');
  const res = await p;
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.answer, 'yes');
  assert.strictEqual(car.state, 'listening');
});

t('confirming: "yo‘q, kerak emas" → bajarilmaydi', async () => {
  const { car, log } = mkCar();
  const p = car.confirmNeeded('O‘chiraymi?');
  car.confirmAnswer('yo‘q, kerak emas');
  const res = await p;
  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.answer, 'no');
  assert.ok(log.say.some((s) => /bajarmadim/i.test(s)), JSON.stringify(log.say));
});

t('confirming: "bekor qil" → cancel', async () => {
  const { car, log } = mkCar();
  const p = car.confirmNeeded('Yuboraymi?');
  car.confirmAnswer('bekor qil');
  const res = await p;
  assert.strictEqual(res.answer, 'cancel');
  assert.ok(log.say.some((s) => /bekor qildim/i.test(s)));
});

t('confirming: "keyin" → ish yo‘qolmaydi, navbatga tushadi', async () => {
  const { car, log } = mkCar();
  const p = car.confirmNeeded('Reelni eksport qilaymi?');
  car.confirmAnswer('keyin');
  const res = await p;
  assert.strictEqual(res.answer, 'later');
  assert.strictEqual(res.ok, false);
  assert.strictEqual(log.enq.length, 1, 'kechiktirilgan ish navbatga qo‘yilmagan');
  assert.ok(/to‘xtaganingizda|to'xtaganingizda/.test(log.say.join(' ')), JSON.stringify(log.say));
});

t('confirming: noaniq javobda taxmin qilinmaydi — qayta so‘raladi', () => {
  const { car, log } = mkCar();
  car.confirmNeeded('O‘chiraymi?');
  const r = car.confirmAnswer('bilmadim');
  assert.strictEqual(r.answer, null);
  assert.strictEqual(r.again, true);
  assert.strictEqual(car.state, 'confirming', 'noaniq javobdan keyin holat o‘zgarib ketgan');
  assert.strictEqual(log.ask.length, 2, 'qayta so‘ralmadi');
  assert.ok(/tushunmadim/i.test(log.say.join(' ')));
});

t('confirming: uch marta tushunmasa ish BAJARILMAYDI', async () => {
  const { car } = mkCar();
  const p = car.confirmNeeded('O‘chiraymi?');
  car.confirmAnswer('nima');
  car.confirmAnswer('alo');
  car.confirmAnswer('shovqin');
  const res = await p;
  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.answer, 'timeout');
});

t('so‘ralmagan tasdiq javobi e’tiborsiz qoladi', () => {
  const { car } = mkCar();
  const r = car.confirmAnswer('ha');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.answer, 'kutilmagan');
});

t('networkLost — ish BEKOR QILINMAYDI, saqlanadi va aytiladi', () => {
  const { car, log } = mkCar();
  const r = car.heard('xabar yubor');
  car.networkLost();
  assert.strictEqual(log.enq.length, 1, 'bajarilayotgan ish navbatga saqlanmagan');
  assert.strictEqual(log.enq[0].id, r.id);
  assert.ok(log.say.some((s) => /internet yo‘q|internet yo'q/i.test(s) && /saqlab/i.test(s)),
    JSON.stringify(log.say));
  assert.strictEqual(car.status().held, 1);
});

t('internet yo‘q paytda aytilgan buyruq ham saqlanadi', () => {
  const { car, log } = mkCar();
  car.networkLost();
  const r = car.heard('eslatma qo‘sh');
  assert.strictEqual(r.ok, true, 'buyruq rad etilgan');
  assert.strictEqual(r.queued, true);
  assert.strictEqual(log.run.length, 0, 'internetsiz holda ishga tushib ketgan');
  assert.strictEqual(log.enq.length, 1);
});

t('networkBack — saqlangan ish davom etadi', () => {
  const { car, log } = mkCar();
  const r = car.heard('xabar yubor');
  car.networkLost();
  log.run.length = 0;
  car.networkBack();
  assert.strictEqual(log.run.length, 1, 'ish davom etmadi');
  assert.strictEqual(log.run[0].id, r.id);
  assert.strictEqual(car.state, 'working');
  assert.ok(log.say.some((s) => /internet qaytdi/i.test(s)));
});

t('micLost — jim qolmaydi, ovozda aytiladi', () => {
  // Egasi ekranga qaramaydi: jim qolgan ilovani "ishlayapti" deb o‘ylab ketadi.
  const { car, log } = mkCar();
  car.micLost();
  assert.ok(log.say.some((s) => /mikrofon uzildi/i.test(s)), JSON.stringify(log.say));
  assert.strictEqual(car.state, 'off');
  assert.strictEqual(car.status().micOk, false);
});

t('micLost ish o‘rtasida bo‘lsa ham aytiladi', () => {
  const { car, log } = mkCar();
  car.heard('telegramni och');
  car.micLost();
  assert.ok(log.say.some((s) => /mikrofon uzildi/i.test(s)));
  assert.ok(log.logs.some((s) => /working/.test(s)), 'qaysi holatda uzilgani jurnalda yo‘q');
});

t('stop — hamma narsa to‘xtaydi va tozalanadi', () => {
  const { car, log } = mkCar();
  car.heard('bir');
  car.heard('ikki');
  car.stop();
  const st = car.status();
  assert.strictEqual(st.state, 'off');
  assert.strictEqual(st.current, null);
  assert.strictEqual(st.queued, 0);
  assert.strictEqual(st.held, 0);
  assert.strictEqual(st.waitingConfirm, false);
  assert.ok(log.say.some((s) => /to‘xtatdim|to'xtatdim/i.test(s)));
});

t('stop kutib turgan xavfli ishni bajarmaydi', async () => {
  const { car } = mkCar();
  const p = car.confirmNeeded('O‘chiraymi?');
  car.stop();
  const res = await p;
  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.answer, 'stopped');
});

t('stop dan keyin taymer ishga tushib yolg‘on gap aytmaydi', async () => {
  const { car, log, ft } = mkCar();
  const p = car.confirmNeeded('O‘chiraymi?');
  car.stop();
  await p;
  const oldin = log.say.length;
  ft.advance(30000);
  assert.strictEqual(log.say.length, oldin, 'to‘xtatilgandan keyin ham gapirdi');
});

t('callback yiqilsa holat mashinasi o‘lmaydi (jimlik — eng yomon holat)', () => {
  const ft = fakeTime();
  const car = new CarMode({
    clock: ft.now, setTimer: ft.setTimer, clearTimer: ft.clearTimer,
    onRun: () => { throw new Error('IPC uzildi'); },
    onSay: () => { throw new Error('TTS yiqildi'); },
    onLog: () => {},
  });
  car.start();
  const r = car.heard('telegramni och');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(car.state, 'working', 'xatodan keyin holat buzildi');
  car.taskDone(r.id, 'tayyor');
  assert.strictEqual(car.state, 'listening');
});

t('callback berilmasa ham yiqilmaydi', () => {
  const car = new CarMode();
  car.start();
  const r = car.heard('salom');
  assert.strictEqual(r.ok, true);
  car.taskDone(r.id, 'ok');
  car.stop();
  assert.strictEqual(car.state, 'off');
});

t('shartnomadagi beshta nom eksport qilingan', () => {
  ['CarMode', 'shortenForSpeech', 'parseConfirm', 'needsScreen', 'micPreset']
    .forEach((n) => assert.ok(hf[n], 'eksportda yo‘q: ' + n));
  assert.strictEqual(typeof hf.CarMode, 'function');
});

t('modul Electron’siz yuklanadi (sof mantiq)', () => {
  const src = code('lib/handsfree.js');
  // Electron yoki Mac chaqiruvi kirib qolsa bu modulni test qilib bo‘lmaydi.
  assert.ok(!/require\(/.test(src), 'handsfree.js tashqi modulga bog‘lanib qolgan');
  assert.ok(!/electron|osascript|child_process|ipcMain/i.test(src),
    'Electron/Mac bog‘liqligi paydo bo‘lgan');
});

// ---------------------------------------------------------------------------
(async () => {
  for (const j of jobs) {
    if (j.header) { console.log('\n' + j.header); continue; }
    try { await j.fn(); console.log('  ok   ' + j.name); pass++; }
    catch (e) { console.log('  FAIL ' + j.name + '\n       ' + e.message); fail++; }
  }
  console.log(`\n${pass} ok, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
