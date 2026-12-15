// lib/intents.js — 500+ ibora lug‘ati: har bir misol gap o‘z niyatiga tushishi, kirill/aralash yozuv, parametrlar.
// Yugurish: node test/intents.test.js
'use strict';
const assert = require('assert');
const I = require('../lib/intents');

let pass = 0, fail = 0;
function ok(name, fn) {
  try { fn(); pass++; } catch (e) { fail++; console.error('XATO: ' + name + '\n  ' + e.message); }
}

ok('kamida 500 ta ibora va 100 ta niyat', () => {
  assert.ok(I.phraseCount() >= 500, 'iboralar: ' + I.phraseCount());
  assert.ok(I.intentCount() >= 100, 'niyatlar: ' + I.intentCount());
});

ok('har bir niyatning kamida 3 ta iborasi bor', () => {
  for (const id of Object.keys(I.INTENTS)) {
    assert.ok((I.PHRASES[id] || []).length >= 3, id + ' da ibora kam: ' + (I.PHRASES[id] || []).length);
  }
});

ok('har bir ibora o‘z misol gapiga mos keladi (o‘z-o‘zini tekshirish)', () => {
  const bad = [];
  for (const [id, rows] of Object.entries(I.PHRASES)) {
    for (const [re, ex] of rows) {
      if (!new RegExp(re.source, 'i').test(I.norm(ex))) bad.push(`${id}: “${ex}”`);
    }
  }
  assert.strictEqual(bad.length, 0, 'mos kelmadi:\n  ' + bad.join('\n  '));
});

// Misol gap AYNAN o‘z niyatiga tushishi (top-3 ichida SHART, top-1 — kamida 88%).
const all = [];
for (const [id, rows] of Object.entries(I.PHRASES)) for (const [, ex] of rows) all.push([id, ex]);
ok('misol gaplar: top-3 da 100%, top-1 da ≥ 88%', () => {
  let top1 = 0; const miss = []; const not1 = [];
  for (const [id, ex] of all) {
    const r = I.detectIntents(ex, 3).map(x => x.id);
    if (!r.includes(id)) miss.push(`${id}: “${ex}” → ${r.join(',') || '—'}`);
    else if (r[0] === id) top1++;
    else not1.push(`${id}: “${ex}” → ${r.join(',')}`);
  }
  const rate = top1 / all.length;
  console.log(`  top-1: ${(rate * 100).toFixed(1)}% (${top1}/${all.length}); top-3 dan tashqari: ${miss.length}`);
  if (process.env.SHOW_NOT1) console.log(not1.join('\n'));
  assert.strictEqual(miss.length, 0, 'top-3 da yo‘q:\n  ' + miss.join('\n  '));
  assert.ok(rate >= 0.88, 'top-1 past: ' + (rate * 100).toFixed(1) + '%');
});

// Odamlar aslida shunday gapiradi: buyruq emas, shikoyat, kesik gap, kirill, aralash til.
const REAL = [
  ['ovoz past ku, eshitmayapman', 'volume_up'],
  ['qulog\'im ketdi, ovoz juda baland', 'volume_down'],
  ['ko\'zim og\'riyapti ekran yorug\'', 'brightness_down'],
  ['ekran qorong\'i bo\'lib ketdi', 'brightness_up'],
  ['mac juda sekin ishlayapti', 'slow_mac'],
  ['kompyuter qizib ketdi', 'slow_mac'],
  ['joy qolmadi diskda', 'disk_space'],
  ['zaryad qancha qoldi', 'battery'],
  ['internet bormi hozir', 'network'],
  ['скриншот ол', 'screenshot'],
  ['овозни пасайтир', 'volume_down'],
  ['telegramni och', 'open_app'],
  ['ҳужжатни топ', 'find_file'],
  ['qotib qolgan dasturni yop', 'quit_app'],
  ['10 daqiqadan keyin eslat', 'reminder_add'],
  ['ertaga soat 3 da uchrashuv qo\'sh', 'calendar_add'],
  ['bugun nima rejam bor', 'calendar_today'],
  ['yo\'q, Claude\'ni aytdim', 'correct_last'],
  ['davom et', 'continue_task'],
  ['to\'xta', 'stop_now'],
  ['ha', 'confirm_yes'],
  ['qil', 'confirm_yes'],
  ['mayli qil', 'confirm_yes'],
  ['mayli, qil', 'confirm_yes'],
  ['bajar', 'confirm_yes'],
  ['xo\'p, bajaring', 'confirm_yes'],
  ['yubor', 'confirm_yes'],
  ['qilsang bo\'ladi', 'confirm_yes'],
  ['yana bir marta', 'repeat_last'],
  ['keyingisi', 'next_track'],
  ['videoni kes', 'premiere_cut'],
  ['pauzalarni olib tashla', 'premiere_cut'],
  ['reels uchun eksport qil', 'premiere_export'],
  ['subtitr qo\'y', 'premiere_add_text'],
  ['bezovta qilma', 'do_not_disturb'],
  ['ekranni qulfla', 'lock_screen'],
  ['yuklamalarni tartibga sol', 'organize_folder'],
  ['eng katta fayllarni top', 'big_files'],
  ['ob-havo qanday', 'weather'],
  ['dollar kursi qancha', 'currency'],
  ['sanjarga yoz kechikaman deb', 'send_message'],
  ['nima qilding', 'explain_last'],
];
ok('real hayotiy gaplar (shikoyat, kesik, kirill) to‘g‘ri tushiniladi', () => {
  const bad = [];
  for (const [say, id] of REAL) {
    const r = I.detectIntents(say, 3).map(x => x.id);
    if (!r.includes(id)) bad.push(`“${say}” kutilgan ${id}, chiqdi ${r.join(',') || '—'}`);
  }
  assert.strictEqual(bad.length, 0, bad.join('\n  '));
});

ok('kirill → lotin', () => {
  assert.strictEqual(I.translit('Қайта ишга туширинг'), 'qayta ishga tushiring');
  // 1.19.1: nom va qo‘shimcha orasidagi apostrof olib tashlanadi (“Chrome’ni och” tanilishi
  // uchun) — “o'zbek'cha” ham to‘g‘ri yozilishiga (“o'zbekcha”) keladi. O‘/g‘ harflari tegilmaydi.
  assert.strictEqual(I.norm('ЎЗБЕК’ча   «gap»'), "o'zbekcha gap");
  assert.strictEqual(I.norm("to‘da bo‘limga kir"), "to'da bo'limga kir");
});

ok('parametrlar: foiz, vaqt, email, sayt, fayl', () => {
  assert.strictEqual(I.extractParams('ovozni 35 foiz qil').percent, 35);
  assert.strictEqual(I.extractParams('ovozni yarimga qo\'y').percent, 50);
  assert.strictEqual(I.extractParams('10 daqiqadan keyin eslat').seconds, 600);
  assert.strictEqual(I.extractParams('2 soatdan keyin').seconds, 7200);
  assert.strictEqual(I.extractParams('ertaga soat 15:30 da').clock, '15:30');
  assert.strictEqual(I.extractParams('ertaga').dayOffset, 1);
  assert.strictEqual(I.extractParams('sanjar@gmail.com ga yoz').email, 'sanjar@gmail.com');
  assert.strictEqual(I.extractParams('youtube.com ga kir').url, 'youtube.com');
  assert.strictEqual(I.extractParams('hisobot.pdf ni top').file, 'hisobot.pdf');
});

ok('xavfli amallar “tasdiq” belgisi bilan chiqadi', () => {
  const r = I.detectIntents('faylni o\'chir', 1)[0];
  assert.strictEqual(r.id, 'trash_file');
  assert.strictEqual(r.risk, 'tasdiq');
  assert.ok(I.renderIntentLines('faylni o\'chir').some(l => /qaytarib bo‘lmaydi/.test(l)));
  assert.strictEqual(I.detectIntents('kompyuterni o\'chir', 1)[0].risk, 'tasdiq');
});

ok('ruscha/kirill buyruqlar ham tanaladi (volume, open, close)', () => {
  const id = (s) => (I.detectIntents(s, 2) || []).map(x => x.id);
  assert.ok(id('громкость прибавь').includes('volume_up'));
  assert.ok(id('звук прибавь').includes('volume_up'));
  assert.ok(id('громче сделай').includes('volume_up'));
  assert.ok(id('звук убавь').includes('volume_down'));
  assert.ok(id('сделай потише').includes('volume_down'));
  assert.ok(id('открой хром').includes('open_app'));
  assert.ok(id('otkroy telegram').includes('open_app'));
  assert.ok(id('закрой это').includes('close_window'));
  assert.ok(id('закрой телеграм').includes('quit_app'));
  // O'zbekcha regress yo'q
  assert.ok(id('ovozni oshir').includes('volume_up'));
  assert.ok(id('ovozni pasaytir').includes('volume_down'));
});

ok('ma’nosiz gap niyat bermaydi', () => {
  assert.deepStrictEqual(I.detectIntents('qwerty zxcv', 3), []);
  assert.deepStrictEqual(I.renderIntentLines('qwerty zxcv'), []);
});

console.log(`intents: ${pass} o‘tdi, ${fail} yiqildi`);
process.exit(fail ? 1 : 0);
