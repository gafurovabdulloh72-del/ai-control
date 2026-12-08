// Qo'lsiz (mashina) rejimi, navbat va "Claude'imga topshir" ovoz lug'ati — lib/carvoice.js.
//
// NIMA QO'RIQLANADI:
// 1. Har buyruqning jonli variantlari tanaladi (odam qoidaga qarab gapirmaydi).
// 2. CHALKASHADIGAN JUFTLAR ajraladi: "to'xta" (hozir to'xta) ≠ "to'xtadim" (mashinadan tushdim),
//    "bo'ldi" (to'xta) ≠ "bo'ldimi" (savol). Bu eng xavfli xato: egasi "to'xtadim" deganda
//    ish to'xtab qolsa — bajarilmagan ish bajarilgandek ko'rinadi.
// 3. ODDIY GAP BOSHQARUV DEB TANILMAYDI: "mashinani yuvdim" — mashina rejimi emas.
//    parseControl AI'dan OLDIN ishlaydi, shuning uchun noto'g'ri tanish buyruqni YO'Q qiladi.
// 4. Claude nomining STT buzgan shakllari ("klod", "kloud", "klaude", "kload") tanaladi.
// 5. Papka aniq bo'lmasa `confident: false` — taxmin bilan kod o'zgartirilmaydi.
// 6. Ovozdagi vaqt ("yarim beshda") mac-actions.parseWhen kutgan "YYYY-MM-DD HH:MM" ga aylanadi.
const assert = require('assert');
const cv = require('../lib/carvoice');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); console.log('  ok   ' + name); pass++; }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + e.message); fail++; }
}

// Yordamchilar: xato matnida AYNAN qaysi gap yiqilganini ko'rsatadi.
function is(said, cmd) {
  const r = cv.parseControl(said);
  assert.ok(r, `"${said}" — hech narsa tanilmadi (kutilgan: ${cmd})`);
  assert.strictEqual(r.cmd, cmd, `"${said}" → ${r.cmd}, kutilgan ${cmd}`);
  return r;
}
function none(said) {
  const r = cv.parseControl(said);
  assert.strictEqual(r, null, `"${said}" boshqaruv deb tanildi (${r && r.cmd}) — bo'lmasligi kerak`);
}

// Vaqt testlari uchun "hozir" qo'lda beriladi: aks holda test tunda yugursa natija o'zgarardi.
const NOW = new Date(2026, 11, 8, 10, 0, 0);   // 2026-12-08, seshanba, 10:00 (mahalliy)
const when = (said) => cv.fixSpokenNumbers(said, { now: NOW });

console.log('\nQo‘lsiz rejim: rejimni yoqish (car_on)');

t('“mashina rejimini yoq” — to‘g‘ridan-to‘g‘ri buyruq', () => {
  is('mashina rejimini yoq', 'car_on');
  is('qo‘lsiz rejimni yoq', 'car_on');
});
t('“haydayapman” — holat bayoni, buyruq shaklida emas', () => {
  is('haydayapman', 'car_on');
  is('haydab ketyapman', 'car_on');
});
t('“yo‘ldaman” va “yo‘lga chiqdim”', () => {
  is('yo‘ldaman', 'car_on');
  is('yo‘lga chiqdim', 'car_on');
});
t('“qo‘lim band” — shikoyat shakli', () => {
  is('qo‘lim band', 'car_on');
  is('qo‘lim bo‘sh emas', 'car_on');
});
t('“ekranga qaray olmayman”', () => is('ekranga qaray olmayman', 'car_on'));
t('“mashinadaman” / “mashinada ketyapman”', () => {
  is('mashinadaman', 'car_on');
  is('mashinada ketyapman', 'car_on');
});
t('ruscha aralash: “za rulem”', () => is('za rulem', 'car_on'));
t('talaffuz buzilishi: “rulda” va “rul orqasida”', () => {
  is('rulda', 'car_on');
  is('rul orqasida', 'car_on');
});

console.log('\nQo‘lsiz rejim: rejimni o‘chirish (car_off)');

t('“mashina rejimini o‘chir”', () => {
  is('mashina rejimini o‘chir', 'car_off');
  is('qo‘lsiz rejimni yop', 'car_off');
});
t('“keldim” / “yetib keldim”', () => {
  is('keldim', 'car_off');
  is('yetib keldim', 'car_off');
});
t('“to‘xtadim” — mashinani to‘xtatdim (ish to‘xtatish EMAS)', () => {
  is('to‘xtadim', 'car_off');
  is('to‘xtatdim', 'car_off');
});
t('“endi ekranga qarayman”', () => {
  is('endi ekranga qarayman', 'car_off');
  is('ekranga qarayman', 'car_off');
});
t('“qo‘lim bo‘sh” / “bo‘shadim”', () => {
  is('qo‘lim bo‘sh', 'car_off');
  is('bo‘shadim', 'car_off');
});
t('“mashinadan tushdim” / “ishxonaga keldim”', () => {
  is('mashinadan tushdim', 'car_off');
  is('ishxonaga keldim', 'car_off');
});
t('“oddiy rejimga qaytar”', () => is('oddiy rejimga qaytar', 'car_off'));
t('ruscha: “priexal”', () => is('priexal', 'car_off'));

console.log('\nFonda ketayotgan ish: nima qilyapsan (what_doing)');

t('“nima qilyapsan” / “nima qilyapti”', () => {
  is('nima qilyapsan', 'what_doing');
  is('nima qilyapti', 'what_doing');
});
t('“qanday ketyapti” / “ishlar qalay”', () => {
  is('qanday ketyapti', 'what_doing');
  is('ishlar qalay', 'what_doing');
});
t('“bo‘ldimi” — savol', () => is('bo‘ldimi', 'what_doing'));
t('“tugadimi” / “tayyormi”', () => {
  is('tugadimi', 'what_doing');
  is('tayyormi', 'what_doing');
});
t('“qancha qoldi” / “qancha vaqt qoldi”', () => {
  is('qancha qoldi', 'what_doing');
  is('qancha vaqt qoldi', 'what_doing');
});
t('“qayergacha bordi”', () => is('qayergacha bordi', 'what_doing'));
t('ruscha: “chto delaesh”, “gotovo li”', () => {
  is('chto delaesh', 'what_doing');
  is('gotovo li', 'what_doing');
});

console.log('\nNavbat: ro‘yxatni aytib berish (queue_list)');

t('“navbatda nima bor”', () => is('navbatda nima bor', 'queue_list'));
t('“navbatni ayt” / “navbatni o‘qi”', () => {
  is('navbatni ayt', 'queue_list');
  is('navbatni o‘qi', 'queue_list');
});
t('“yana nima qolgan”', () => is('yana nima qolgan', 'queue_list'));
t('“ro‘yxatni ayt” / “ro‘yxatni sana”', () => {
  is('ro‘yxatni ayt', 'queue_list');
  is('ro‘yxatni sana', 'queue_list');
});
t('“nechta ish qoldi” / “qolgan ishlarni ayt”', () => {
  is('nechta ish qoldi', 'queue_list');
  is('qolgan ishlarni ayt', 'queue_list');
});
t('ruscha: “chto v ocheredi”', () => is('chto v ocheredi', 'queue_list'));

console.log('\nTo‘xtatish (stop_now)');

t('“to‘xta” — eng muhim buyruq', () => is('to‘xta', 'stop_now'));
t('“to‘xtat” / “to‘xtating”', () => {
  is('to‘xtat', 'stop_now');
  is('to‘xtating', 'stop_now');
});
t('“bo‘ldi” — bitta so‘z bilan to‘xtatish', () => is('bo‘ldi', 'stop_now'));
t('“jim bo‘l” / “jim tur”', () => {
  is('jim bo‘l', 'stop_now');
  is('jim tur', 'stop_now');
});
t('“kerak emas” / “shart emas”', () => {
  is('kerak emas', 'stop_now');
  is('shart emas', 'stop_now');
});
t('“bas” / “yetar” / “gapirma”', () => {
  is('bas', 'stop_now');
  is('yetar', 'stop_now');
  is('gapirma', 'stop_now');
});
t('inglizcha/ruscha: “stop”, “xvatit”', () => {
  is('stop', 'stop_now');
  is('xvatit', 'stop_now');
});

console.log('\nVazifani bekor qilish (cancel_task) va arg');

t('“buni bekor qil” → arg: current', () => {
  assert.strictEqual(is('buni bekor qil', 'cancel_task').arg, 'current');
});
t('“oxirgisini bekor qil” → arg: last', () => {
  assert.strictEqual(is('oxirgisini bekor qil', 'cancel_task').arg, 'last');
});
t('“o‘chir uni” — bekor qilish, mashina rejimi EMAS', () => is('o‘chir uni', 'cancel_task'));
t('“buni navbatdan o‘chir”', () => is('buni navbatdan o‘chir', 'cancel_task'));
t('“buni qilma”', () => is('buni qilma', 'cancel_task'));
t('ruscha: “otmeni”', () => is('otmeni', 'cancel_task'));

console.log('\nKeyingisiga o‘tish (skip)');

t('“keyingisiga o‘t”', () => is('keyingisiga o‘t', 'skip'));
t('“buni tashla” / “o‘tkazib yubor”', () => {
  is('buni tashla', 'skip');
  is('o‘tkazib yubor', 'skip');
});
t('“keyinroq” / “hozir emas”', () => {
  is('keyinroq', 'skip');
  is('hozir emas', 'skip');
});
t('“keyingisi” / “skip”', () => {
  is('keyingisi', 'skip');
  is('skip', 'skip');
});

console.log('\nQaytarish (repeat)');

t('“yana ayt” / “yana bir marta ayt”', () => {
  is('yana ayt', 'repeat');
  is('yana bir marta ayt', 'repeat');
});
t('“tushunmadim”', () => is('tushunmadim', 'repeat'));
t('“qaytar” / “qayta ayt”', () => {
  is('qaytar', 'repeat');
  is('qayta ayt', 'repeat');
});
t('“nima deding” / “eshitmadim”', () => {
  is('nima deding', 'repeat');
  is('eshitmadim', 'repeat');
});
t('ruscha: “povtori”, “ne ponyal”', () => {
  is('povtori', 'repeat');
  is('ne ponyal', 'repeat');
});

console.log('\nJavob uzunligi va ovoz (shorter / louder / quieter)');

t('“qisqa ayt” / “qisqaroq ayt”', () => {
  is('qisqa ayt', 'shorter');
  is('qisqaroq ayt', 'shorter');
});
t('“uzun aytma” / “ko‘p gapirma”', () => {
  is('uzun aytma', 'shorter');
  is('ko‘p gapirma', 'shorter');
});
t('“faqat muhimini ayt”', () => is('faqat muhimini ayt', 'shorter'));
t('ruscha: “koroche”', () => is('koroche', 'shorter'));
t('“balandroq ayt” / “qattiqroq ayt”', () => {
  is('balandroq ayt', 'louder');
  is('qattiqroq ayt', 'louder');
});
t('“eshitmayapman” → balandroq', () => is('eshitmayapman', 'louder'));
t('“ovozingni ko‘tar” (ovozINGni — TTS, tizim ovozi emas)', () => is('ovozingni ko‘tar', 'louder'));
t('“sekinroq ayt” / “pastroq gapir”', () => {
  is('sekinroq ayt', 'quieter');
  is('pastroq gapir', 'quieter');
});
t('“baland aytma” → quieter (louder bilan chalkashmaydi)', () => is('baland aytma', 'quieter'));
t('“qulog‘im ketdi” — apostrofli o‘zak ham tanaladi', () => is('qulog‘im ketdi', 'quieter'));
t('ruscha: “gromche” / “potishe”', () => {
  is('gromche', 'louder');
  is('potishe', 'quieter');
});

console.log('\nCHALKASHADIGAN JUFTLAR — ikki xil ma’no ajralishi');

t('“to‘xta” ≠ “to‘xtadim”', () => {
  is('to‘xta', 'stop_now');
  is('to‘xtadim', 'car_off');
});
t('“to‘xtat” ≠ “to‘xtatdim”', () => {
  is('to‘xtat', 'stop_now');
  is('to‘xtatdim', 'car_off');
});
t('“bo‘ldi” ≠ “bo‘ldimi”', () => {
  is('bo‘ldi', 'stop_now');
  is('bo‘ldimi', 'what_doing');
});
t('“mashina rejimini yoq” ≠ “mashina rejimini o‘chir”', () => {
  is('mashina rejimini yoq', 'car_on');
  is('mashina rejimini o‘chir', 'car_off');
});
t('“ekranga qaray olmayman” ≠ “ekranga qarayman”', () => {
  is('ekranga qaray olmayman', 'car_on');
  is('ekranga qarayman', 'car_off');
});
t('“qo‘lim band” ≠ “qo‘lim bo‘sh”', () => {
  is('qo‘lim band', 'car_on');
  is('qo‘lim bo‘sh', 'car_off');
});
t('“o‘chir uni” (vazifa) ≠ “mashina rejimini o‘chir” (rejim)', () => {
  is('o‘chir uni', 'cancel_task');
  is('mashina rejimini o‘chir', 'car_off');
});
t('“yana ayt” (qaytar) ≠ “yana nima qolgan” (navbat)', () => {
  is('yana ayt', 'repeat');
  is('yana nima qolgan', 'queue_list');
});
t('“kerak emas” (to‘xta) ≠ “bu ish kerak emas” (bekor qil)', () => {
  is('kerak emas', 'stop_now');
  is('bu ish kerak emas', 'cancel_task');
});

console.log('\nNOTO‘G‘RI HOLATLAR — oddiy gap boshqaruv deb tanilmaydi');

t('“mashinani yuvdim” car_on emas', () => none('mashinani yuvdim'));
t('“mashina haqida maqola yoz” car_on emas', () => none('mashina haqida maqola yoz'));
t('“videoni qisqa qil” shorter emas (montaj ishi)', () => none('videoni qisqa qil'));
t('“ovozni oshir” louder emas (tizim ovozi, o‘z vositasi bor)', () => none('ovozni oshir'));
t('“bugun nima qildim” what_doing emas (egasining o‘zi haqidagi savol)', () => none('bugun nima qildim'));
t('“yo‘ldagi faylni och” car_on emas', () => none('yo‘ldagi faylni och'));
t('“jim xonada ishlayman” stop_now emas', () => none('jim xonada ishlayman'));
t('uzun gap ichidagi qisqa so‘z buyruq emas', () => none('men bugun juda charchadim bas'));
t('“telegramda sanjarga yoz” boshqaruv emas', () => none('telegramda sanjarga yoz'));
t('bo‘sh matn va yo‘q qiymat null qaytaradi', () => {
  assert.strictEqual(cv.parseControl(''), null);
  assert.strictEqual(cv.parseControl(null), null);
  assert.strictEqual(cv.parseControl(undefined), null);
});

console.log('\nLug‘at butunligi: har iboraning misoli o‘z buyrug‘iga tushadi');

for (const [cmd, list] of Object.entries(cv.CONTROL)) {
  t(`${cmd}: ${list.length} ibora, har misoli o‘z buyrug‘ida`, () => {
    assert.ok(list.length >= 6, `${cmd} uchun ${list.length} ibora — kamida 6 kerak`);
    for (const [, example] of list) {
      // allow_now faqat TO'SIQ turganda tanaladi (1.16.6) — shu sababli `blocked: true`.
      const r = cv.parseControl(example, { blocked: cmd === 'allow_now' });
      assert.ok(r, `"${example}" tanilmadi`);
      assert.strictEqual(r.cmd, cmd, `"${example}" → ${r.cmd}, kutilgan ${cmd}`);
    }
  });
}

t('kirill yozuvda ham tanaladi (norm lotinga o‘giradi)', () => {
  is('тўхта', 'stop_now');
  is('стоп', 'stop_now');
});

console.log('\nClaude’ga topshirish: nomning STT buzgan shakllari');

t('“klod” shakli', () => assert.ok(cv.parseClaudeTask('klodga ayt testlarni yugur')));
t('“kloud” shakli', () => assert.ok(cv.parseClaudeTask('kloudga ayt testlarni yugur')));
t('“klaud” shakli', () => assert.ok(cv.parseClaudeTask('klaudga ayt testlarni yugur')));
t('“klaude” shakli', () => assert.ok(cv.parseClaudeTask('klaudega ayt testlarni yugur')));
t('“cloud” shakli', () => assert.ok(cv.parseClaudeTask('cloudga ayt testlarni yugur')));
t('“clod” shakli', () => assert.ok(cv.parseClaudeTask('clodga ayt testlarni yugur')));
t('“kload” shakli', () => assert.ok(cv.parseClaudeTask('kloadga ayt testlarni yugur')));
t('bo‘sh joy bilan ajralgan qo‘shimcha: “kloud ga ayt”', () => {
  const r = cv.parseClaudeTask('kloud ga ayt testlarni yugur');
  assert.ok(r, 'tanilmadi');
  assert.strictEqual(r.prompt, 'testlarni yugur');
});
t('“top shir” — STT so‘zni ikkiga bo‘lsa ham', () => {
  const r = cv.parseClaudeTask('klodga top shir ai-control loyihasida testni yugur');
  assert.ok(r, 'tanilmadi');
  assert.strictEqual(r.prompt, 'ai-control loyihasida testni yugur');
});
t('Claude tilga olinmagan gap — null', () => {
  assert.strictEqual(cv.parseClaudeTask('telegramni och'), null);
  assert.strictEqual(cv.parseClaudeTask('mashina rejimini yoq'), null);
  assert.strictEqual(cv.parseClaudeTask(''), null);
});

console.log('\nClaude’ga topshirish: kirish so‘zlari kesiladi, matn o‘zgarmaydi');

t('“Claude’ga aytib …” kirish qismi kesiladi', () => {
  const r = cv.parseClaudeTask('claude’ga aytib ai-control loyihasida testni yugur');
  assert.strictEqual(r.prompt, 'ai-control loyihasida testni yugur');
});
t('“Claude’imga kirib …”', () => {
  const r = cv.parseClaudeTask('claude’imga kirib montaj papkasida fayllarni tartibla');
  assert.strictEqual(r.prompt, 'montaj papkasida fayllarni tartibla');
});
t('“Claude bilan …”', () => {
  const r = cv.parseClaudeTask('claude bilan ai-control loyihasidagi xatoni top');
  assert.strictEqual(r.prompt, 'ai-control loyihasidagi xatoni top');
});
t('“mening Claude’im shuni qilsin” — ega shaklida', () => {
  const r = cv.parseClaudeTask('mening claude’im shu loyihada testni tuzatsin');
  assert.strictEqual(r.prompt, 'shu loyihada testni tuzatsin');
  assert.strictEqual(r.mode, 'task');
});
t('nomi gap o‘rtasida bo‘lsa oldingi qism (papka konteksti) SAQLANADI', () => {
  const r = cv.parseClaudeTask('ai-control loyihasida claude’ga aytib testni tuzat');
  assert.strictEqual(r.prompt, 'ai-control loyihasida testni tuzat');
  assert.strictEqual(r.folder, 'ai-control');
});
t('vazifa matni qayta yozilmaydi (mazmun o‘zgarmaydi)', () => {
  const r = cv.parseClaudeTask('claude’ga ayt readme fayliga o‘rnatish bo‘limini qo‘sh');
  assert.strictEqual(r.prompt, 'readme fayliga o‘rnatish bo‘limini qo‘sh'.replace(/[‘’]/g, "'"));
});

console.log('\nClaude’ga topshirish: mode (task / ask / unclear)');

t('ish buyrug‘i → task', () => {
  assert.strictEqual(cv.parseClaudeTask('claude’ga ayt ai-control loyihasida testni yugur').mode, 'task');
});
t('“so‘ra” → ask', () => {
  assert.strictEqual(cv.parseClaudeTask('claude’dan so‘ra bu kod nega ishlamaydi').mode, 'ask');
});
t('“fikrini ol” → ask', () => {
  assert.strictEqual(cv.parseClaudeTask('claude’ning fikrini ol bu yondashuv to‘g‘rimi').mode, 'ask');
});
t('savol shakli (nega) → ask', () => {
  assert.strictEqual(cv.parseClaudeTask('claude’ga ayt nega test yiqildi').mode, 'ask');
});
t('nima qilish kerakligi aytilmagan → unclear', () => {
  const r = cv.parseClaudeTask('klodga top shir');
  assert.strictEqual(r.mode, 'unclear');
  assert.strictEqual(r.confident, false);
});
t('bir so‘zli noaniq gap → unclear', () => {
  assert.strictEqual(cv.parseClaudeTask('claude bilan gaplash').mode, 'unclear');
});

console.log('\nClaude’ga topshirish: papka va ishonch (confident)');

t('“ai-control loyihasida” → folder ajratiladi, confident', () => {
  const r = cv.parseClaudeTask('claude’ga ayt ai-control loyihasida testni yugur');
  assert.strictEqual(r.folder, 'ai-control');
  assert.strictEqual(r.confident, true);
});
t('“montaj papkasida” → folder: montaj', () => {
  const r = cv.parseClaudeTask('claude’ga ayt montaj papkasida fayllarni tartibla');
  assert.strictEqual(r.folder, 'montaj');
});
t('ikki so‘zli nom: “ai suhbat loyihasida”', () => {
  const r = cv.parseClaudeTask('claude’ga ayt ai suhbat loyihasida testlarni yugur');
  assert.strictEqual(r.folder, 'ai suhbat');
});
t('“shu loyihada” → folder null va confident false (so‘rab aniqlanadi)', () => {
  const r = cv.parseClaudeTask('claude’ga ayt shu loyihada testni tuzat');
  assert.strictEqual(r.folder, null);
  assert.strictEqual(r.confident, false);
});
t('papka umuman aytilmagan ish → confident false', () => {
  const r = cv.parseClaudeTask('claude’ga ayt readme fayliga o‘rnatish bo‘limini qo‘sh');
  assert.strictEqual(r.folder, null);
  assert.strictEqual(r.confident, false);
});
t('savol-javobda papka shart emas → confident true', () => {
  const r = cv.parseClaudeTask('claude’dan so‘ra bu kod nega ishlamaydi');
  assert.strictEqual(r.mode, 'ask');
  assert.strictEqual(r.confident, true);
});
t('qaytgan obyektda to‘rtta maydon bor', () => {
  const r = cv.parseClaudeTask('claude’ga ayt ai-control loyihasida testni yugur');
  assert.deepStrictEqual(Object.keys(r).sort(), ['confident', 'folder', 'mode', 'prompt']);
});

console.log('\nOvozdagi vaqt → "YYYY-MM-DD HH:MM" (mac-actions.parseWhen uchun)');

t('“to‘qqizda” → 09:00', () => {
  const r = when('to‘qqizda eslat');
  assert.strictEqual(r.found[0].iso, '2026-12-08 09:00');
  assert.strictEqual(r.found[0].raw, "to'qqizda");
});
t('“soat uchda” → 15:00 (kichik soat kunduzgi vaqt)', () => {
  assert.strictEqual(when('soat uchda').found[0].iso, '2026-12-08 15:00');
});
t('“yarim beshda” → 16:30', () => {
  assert.strictEqual(when('yarim beshda uchrashuv').found[0].iso, '2026-12-08 16:30');
});
t('“besh yarimda” → 17:30 (“yarim besh”dan boshqa ma’no)', () => {
  assert.strictEqual(when('besh yarimda').found[0].iso, '2026-12-08 17:30');
});
t('“o‘n birga yigirma kam” → 10:40', () => {
  assert.strictEqual(when('o‘n birga yigirma kam eslat').found[0].iso, '2026-12-08 10:40');
});
t('“o‘ndan yigirma o‘tganda” → 10:20', () => {
  assert.strictEqual(when('o‘ndan yigirma o‘tganda').found[0].iso, '2026-12-08 10:20');
});
t('“ertaga ertalab sakkizda” → keyingi kun 08:00', () => {
  assert.strictEqual(when('ertaga ertalab sakkizda yig‘ilish').found[0].iso, '2026-12-09 08:00');
});
t('“indinga” → ikki kundan keyin, soat 09:00 (parseWhen standarti)', () => {
  assert.strictEqual(when('indinga eslat').found[0].iso, '2026-12-10 09:00');
});
t('“bugun kechqurun” → 19:00', () => {
  assert.strictEqual(when('bugun kechqurun qo‘ng‘iroq qil').found[0].iso, '2026-12-08 19:00');
});
t('“tushda” → 12:00', () => {
  assert.strictEqual(when('tushda eslat').found[0].iso, '2026-12-08 12:00');
});
t('“o‘n birda” → 11:00 (ertalab, +12 qilinmaydi)', () => {
  assert.strictEqual(when('o‘n birda yig‘ilish bor').found[0].iso, '2026-12-08 11:00');
});
t('raqamli vaqt “9:30” aynan olinadi (AM/PM taxmin qilinmaydi)', () => {
  assert.strictEqual(when('soat 9:30 da eslat').found[0].iso, '2026-12-08 09:30');
  assert.strictEqual(when('21:00 da eslat').found[0].iso, '2026-12-08 21:00');
});
t('nisbiy vaqt: “yigirma daqiqadan keyin” → 10:20', () => {
  assert.strictEqual(when('yigirma daqiqadan keyin eslat').found[0].iso, '2026-12-08 10:20');
});
t('nisbiy vaqt: “bir soatdan keyin” va “yarim soatdan keyin”', () => {
  assert.strictEqual(when('bir soatdan keyin eslat').found[0].iso, '2026-12-08 11:00');
  assert.strictEqual(when('yarim soatdan keyin eslat').found[0].iso, '2026-12-08 10:30');
});
t('matn almashtiriladi va qolgan qismi buzilmaydi', () => {
  const r = when('to‘qqizda Sanjarga qo‘ng‘iroq qilishni eslat');
  assert.strictEqual(r.text, "2026-12-08 09:00 sanjarga qo'ng'iroq qilishni eslat");
});
t('bitta gapda ikki vaqt — ikkisi ham topiladi', () => {
  const r = when('ertaga to‘qqizda eslat va soat beshda qo‘ng‘iroq qil');
  assert.strictEqual(r.found.length, 2);
  assert.strictEqual(r.found[0].iso, '2026-12-09 09:00');
});
t('NOTO‘G‘RI: “besh fayl topdim” — vaqt emas', () => {
  assert.deepStrictEqual(when('besh fayl topdim').found, []);
});
t('NOTO‘G‘RI: “birga ishla” — “birga” soat emas', () => {
  assert.deepStrictEqual(when('birga ishla').found, []);
});
t('NOTO‘G‘RI: “kechki ovqat” — “kechki” sifat, vaqt emas', () => {
  assert.deepStrictEqual(when('kechki ovqat tayyorla').found, []);
});
t('“soat birda” — “soat” aytilsa birni ham oladi (13:00)', () => {
  assert.strictEqual(when('soat birda eslat').found[0].iso, '2026-12-08 13:00');
});
t('vaqt yo‘q bo‘lsa matn o‘zgarmaydi', () => {
  const r = when('telegramni och');
  assert.strictEqual(r.text, 'telegramni och');
  assert.deepStrictEqual(r.found, []);
});
t('bo‘sh matn xato bermaydi', () => {
  assert.deepStrictEqual(cv.fixSpokenNumbers('').found, []);
  assert.deepStrictEqual(cv.fixSpokenNumbers(null).found, []);
});
t('iso har doim SANA bilan — parseWhen sanasiz satrni qabul qilmaydi', () => {
  for (const s of ['to‘qqizda', 'yarim beshda', 'kechqurun', 'bir soatdan keyin']) {
    const f = when(s).found[0];
    assert.ok(f, `"${s}" uchun vaqt topilmadi`);
    assert.ok(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(f.iso), `"${s}" → ${f.iso} formati noto‘g‘ri`);
  }
});

console.log('\nOvozda javob qoidalari (SPEAK_RULES)');

t('kamida 12 ta qoida bor', () => {
  assert.ok(Array.isArray(cv.SPEAK_RULES));
  assert.ok(cv.SPEAK_RULES.length >= 12, `${cv.SPEAK_RULES.length} ta qoida — kamida 12 kerak`);
});
t('har qoida bitta qisqa gap (ro‘yxat emas, abzas emas)', () => {
  for (const r of cv.SPEAK_RULES) {
    assert.strictEqual(typeof r, 'string');
    assert.ok(r.length > 20 && r.length < 200, `qoida uzunligi mos emas: "${r}"`);
    assert.ok(!r.includes('\n'), `qoida ichida yangi satr bor: "${r}"`);
  }
});
t('muhim qoidalar mavjud: 2 gap, fayl yo‘li, 3 ta ro‘yxat, yolg‘on fakt, ekran', () => {
  const all = cv.SPEAK_RULES.join(' ').toLowerCase();
  assert.ok(/2 gapdan/.test(all), '“2 gapdan oshmasin” qoidasi yo‘q');
  assert.ok(/fayl yo‘lini/.test(all), 'fayl yo‘li qoidasi yo‘q');
  assert.ok(/3 tadan/.test(all), 'ro‘yxat uzunligi qoidasi yo‘q');
  assert.ok(/bajardim dema/.test(all), 'yolg‘on fakt qoidasi yo‘q');
  assert.ok(/to‘xtaganingizda/.test(all), 'ekran kerak bo‘lgan holat qoidasi yo‘q');
});
t('qoidalarda emoji va shrift belgisi yo‘q (1.14.4 qoidasi)', () => {
  for (const r of cv.SPEAK_RULES) {
    assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(r), `belgi bor: "${r}"`);
  }
});

console.log('\nModul shartnomasi');

t('eksportlar REJA’dagidek', () => {
  assert.deepStrictEqual(Object.keys(cv).sort(),
    ['CLAUDE_VERBS', 'CONTROL', 'SPEAK_RULES', 'fixSpokenNumbers', 'parseClaudeTask', 'parseControl']);
});
t('13 ta boshqaruv buyrug‘i bor', () => {
  assert.deepStrictEqual(Object.keys(cv.CONTROL).sort(), [
    'allow_now', 'cancel_all', 'cancel_task', 'car_off', 'car_on', 'louder', 'queue_list', 'quieter',
    'repeat', 'shorter', 'skip', 'stop_now', 'what_doing',
  ]);
});

// 1.16.6 — "o'sha sozlamani yoqib qo'y" (egasining sinovidagi aniq gap).
console.log('\n1.16.6: to‘siq turganda “o‘sha sozlamani yoq”');
t('to‘siq yo‘q paytda bu gap boshqaruv EMAS (AI‘ga ketadi)', () => {
  assert.strictEqual(cv.parseControl('o‘sha sozlamani yoqib qo‘y'), null);
  assert.strictEqual(cv.parseControl('qilaver'), null);
});
t('to‘siq turganda allow_now bo‘ladi', () => {
  for (const g of ['o‘sha sozlamani yoqib qo‘y', 'o‘sha rejimni o‘chir', 'ruxsat ber',
                   'qilaver', 'hozir qil', 'to‘siqni ol', 'rejimni yechib tashla']) {
    const r = cv.parseControl(g, { blocked: true });
    assert.ok(r && r.cmd === 'allow_now', `"${g}" → ${r && r.cmd}`);
  }
});
t('to‘siq turganda ham “qorong‘i rejimni yoq” boshqaruv emas', () => {
  assert.strictEqual(cv.parseControl('qorong‘i rejimni yoq', { blocked: true }), null);
});
t('to‘siq turganda ham “to‘xta” hamon stop_now', () => {
  const r = cv.parseControl('to‘xta', { blocked: true });
  assert.ok(r && r.cmd === 'stop_now', JSON.stringify(r));
});
// 1.16.1: sinovda navbatda 9 ta ish yig‘ilib qoldi va ularni bitta gap bilan tozalab
// bo‘lmasdi — "hammasini bekor qil" faqat bittasini bekor qilardi.
t('“hammasini bekor qil” — bittasini emas, HAMMASINI', () => {
  assert.strictEqual(cv.parseControl('hammasini bekor qil').cmd, 'cancel_all');
  assert.strictEqual(cv.parseControl('hamma ishni bekor qil').cmd, 'cancel_all');
  assert.strictEqual(cv.parseControl('navbatni tozala').cmd, 'cancel_all');
  assert.strictEqual(cv.parseControl('ro‘yxatni tozala').cmd, 'cancel_all');
});
t('bitta ishni bekor qilish hamon cancel_task', () => {
  assert.strictEqual(cv.parseControl('buni bekor qil').cmd, 'cancel_task');
  assert.strictEqual(cv.parseControl('oxirgisini bekor qil').cmd, 'cancel_task');
  assert.strictEqual(cv.parseControl('bekor qil').cmd, 'cancel_task');
});
t('Electron’dan mustaqil: modul ichida electron/ipc yo‘q', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'lib', 'carvoice.js'), 'utf8');
  assert.ok(!/require\('electron'\)/.test(src), 'electron talab qilinyapti');
  assert.ok(!/ipcMain|BrowserWindow/.test(src), 'Electron API ishlatilyapti');
});
t('lug‘at nusxa olinmagan: norm/normalizeSpeech/dayKey require qilingan', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'lib', 'carvoice.js'), 'utf8');
  assert.ok(/require\('\.\/intents'\)/.test(src), 'intents.norm require qilinmagan');
  assert.ok(/require\('\.\/understand'\)/.test(src), 'understand.normalizeSpeech require qilinmagan');
  assert.ok(/require\('\.\/dates'\)/.test(src), 'dates.dayKey require qilinmagan');
});

console.log(`\n${pass} ok, ${fail} fail`);
process.exit(fail ? 1 : 0);
