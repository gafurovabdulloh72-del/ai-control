// Audio device handling. The failure it is written against: selecting a USB headset left
// the app silent, with nothing in the log — the output context was pinned to 24 kHz, which
// a 48 kHz device cannot honour, and the one code path that could have reported it
// swallowed its error.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); pass++; }
  catch (e) { console.log(`  FAIL ${name}\n       ${e.message}`); fail++; }
};

const app = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
const player = app.slice(app.indexOf('class Player'), app.indexOf('playPCM16'));

console.log('\naudio — mikrofon va chiqish qurilmalari');

t('chiqish konteksti 24 kHz ga qotirilmaydi', () => {
  assert.ok(!/new AudioContext\(\{ sampleRate: 24000 \}\)/.test(player),
    '48 kHz qurilmada jim qoladi');
  assert.ok(/new AudioContext\(\)/.test(player), 'kontekst qurilma tezligini olsin');
});

t('qurilma almashsa kontekst qaytadan quriladi', () => {
  assert.ok(/this\.sinkId !== want/.test(player), 'eski kontekst qoladi');
  assert.ok(/this\.reset\(\)/.test(player));
});

t('sozlama saqlanganda eski kontekst tashlanadi', () => {
  const i = app.indexOf("$('#sSave').addEventListener");
  const block = app.slice(i, i + 2600);
  assert.ok(/player\.reset\(\)/.test(block), 'saqlagandan keyin eski qurilmada qolib ketadi');
});

t('chiqish qurilmasi o‘rnatilmasa, sabab qaytariladi', () => {
  // The old code logged and returned undefined, so the UI could not tell the user anything.
  assert.ok(/async applySink/.test(player), 'natija kutilmaydi');
  assert.ok(/return \{ ok: false/.test(player), 'xato yuqoriga chiqmaydi');
  assert.ok(/setSinkId !== 'function'/.test(player), 'qo‘llab-quvvatlanmasligi tekshirilmagan');
});

t('eski jim log yo‘li olib tashlangan', () => {
  assert.ok(!/setSinkId\(id \|\| ''\)\.catch/.test(app), 'xato yana log ichida yo‘qoladi');
});

t('ovozni sinash tugmasi bor va haqiqiy yo‘ldan o‘tadi', () => {
  assert.ok(/id="outTest"/.test(html), 'tugma yo‘q');
  assert.ok(/async testTone/.test(player), 'sinov kodi yo‘q');
  assert.ok(/this\.ensure\(\)/.test(player.slice(player.indexOf('async testTone'))),
    'sinov boshqa yo‘ldan o‘tsa, haqiqiy muammoni ko‘rsatmaydi');
});

t('sinov ekrandagi tanlovni sinaydi, saqlanganini emas', () => {
  const i = app.indexOf("$('#outTest')");
  const block = app.slice(i, i + 1400);
  assert.ok(/\$\('#sOut'\)\.value/.test(block), 'saqlanmagan tanlov sinalmaydi');
  assert.ok(/settings\.outputDeviceId = before/.test(block), 'sinovdan keyin tiklanmaydi');
});

t('ohang boshi va oxiri yumshatiladi', () => {
  const tone = player.slice(player.indexOf('async testTone'));
  assert.ok(/env/.test(tone), 'keskin boshlanish shiqillaydi');
});

t('mikrofon haqiqatan qaysi qurilma ochilganini aytadi', () => {
  // getUserMedia silently falls back when the chosen device is gone, which looked exactly
  // like "the headset does not work".
  assert.ok(/this\.actual = track/.test(app), 'ochilgan qurilma saqlanmaydi');
  assert.ok(/getSettings\(\) \|\| \{\}\)\.deviceId/.test(app));
  const i = app.indexOf("$('#micTest')");
  const block = app.slice(i, i + 1800);
  assert.ok(/Diqqat: tanlangan mikrofon ochilmadi/.test(block), 'foydalanuvchiga aytilmaydi');
});

t('qurilma holati uchun joy bor', () => {
  assert.ok(/id="devNote"/.test(html));
});

t('qurilmalar ro‘yxati avval ruxsat oladi — aks holda faqat ichki mikrofon ochiladi', () => {
  // enumerateDevices returns blank ids/labels until the page has held a mic permission once.
  // Without the probe, every headset option had value="" and behaved exactly like "Standart",
  // which is why only the built-in mic ever opened.
  const i = app.indexOf('async function fillDevices');
  const block = app.slice(i, i + 1600);
  const probeAt = block.indexOf('getUserMedia({ audio: true })');
  const enumAt = block.indexOf('enumerateDevices()');
  assert.ok(probeAt > -1, 'ruxsat so‘ralmaydi');
  assert.ok(probeAt < enumAt, 'ruxsat ro‘yxatdan oldin olinishi kerak');
  assert.ok(/!d\.deviceId/.test(block), 'bo‘sh id li yozuvlar tashlanmaydi');
  assert.ok(/probe\.getTracks\(\)\.forEach/.test(block), 'sinov oqimi to‘xtatilmaydi');
});

t('quloqchin ulansa ro‘yxat o‘zi yangilanadi', () => {
  assert.ok(/addEventListener\('devicechange'/.test(app), 'devicechange kuzatilmaydi');
});

t('mikrofon tanlovi mos kelmasa standartga tushadi, lekin jim emas', () => {
  assert.ok(/mic \$\{deviceId\} ochilmadi/.test(app), 'zaxira yo‘li yo‘q');
  assert.ok(/tanlangan mikrofon ishlatilmadi/.test(app), 'almashtirish jim o‘tadi');
});

t('mikrofon worklet\'ga ulangan', () => {
  // The regression this file failed to catch: the rewrite kept the output side and dropped
  // `src.connect(node)`, so the graph ran with nothing flowing into it and EVERY device
  // went silent. Assert the chain itself, not just its endpoints.
  const mic = app.slice(app.indexOf('class Mic'), app.indexOf('class Player'));
  assert.ok(/src\.connect\(this\.node\)/.test(mic), 'manba worklet\'ga ulanmagan — hech narsa eshitilmaydi');
  const i = mic.indexOf('createMediaStreamSource');
  const j = mic.indexOf('src.connect(this.node)');
  const k = mic.indexOf('createMediaStreamDestination');
  assert.ok(i > -1 && j > i && k > j, 'zanjir tartibi: manba → worklet → tugatgich');
});

t('yozib olish chiqish qurilmasiga bog‘liq emas', () => {
  // The capture graph used to terminate at ctx.destination (hardware output) at zero gain.
  // With a USB headset chosen for output, that context could not start, the worklet was
  // never called, and the level meter stayed flat while the mic light was on.
  const mic = app.slice(app.indexOf('class Mic'), app.indexOf('class Player'));
  assert.ok(/createMediaStreamDestination/.test(mic), 'grafik apparat chiqishisiz yurmaydi');
  assert.ok(!/sink\.connect\(this\.ctx\.destination\)/.test(mic), 'eski bog‘lanish qolgan');
  assert.ok(!/createGain\(\); sink\.gain\.value = 0/.test(mic), 'nol kuchaytirgich hiylasi qolgan');
});

t('kontekst so‘ralgan tezlikda ochilmasa ham ishga tushadi', () => {
  const mic = app.slice(app.indexOf('class Mic'), app.indexOf('class Player'));
  assert.ok(/catch \(_\) \{\s*this\.ctx = new AudioContext\(\);/.test(mic), 'zaxira yo‘l yo‘q');
  assert.ok(/this\.rateUsed = this\.ctx\.sampleRate/.test(mic), 'haqiqiy tezlik yozilmaydi');
});

t('ovoz kelgan-kelmagani sanaladi', () => {
  const mic = app.slice(app.indexOf('class Mic'), app.indexOf('class Player'));
  assert.ok(/this\.chunks\+\+/.test(mic), 'kelgan bo‘laklar sanalmaydi');
  assert.ok(/heard\(\)/.test(mic));
});

t('qurilma ochilib, jim qolsa — sababi aytiladi', () => {
  const i = app.indexOf("$('#micTest')");
  const block = app.slice(i, i + 2600);
  assert.ok(/!m\.heard\(\)/.test(block), 'jimlik tekshirilmaydi');
  assert.ok(/o‘chirish tugmasini/.test(block), 'quloqchindagi tugma eslatilmagan');
});

console.log(`\n${pass} ok, ${fail} fail`);
process.exit(fail ? 1 : 0);
