'use strict';
// Qo'lsiz (mashina) rejimi, navbat va "mening Claude'imga topshir" — OVOZ LUG'ATI.
//
// NEGA BU FAYL BOR. 1.16 da uchta yangi narsa qo'shilyapti: qo'lsiz rejim (lib/handsfree.js),
// ish navbati (lib/queue.js) va Mac'dagi `claude` CLI'ga ish topshirish (lib/mac-claude.js).
// Ularning MANTIG'I bor, lekin ilova egasining GAPINI tanimaydi: "to'xta" degani ham boshqa
// har qanday buyruq kabi AI'ga ketadi, AI javobini kutadi, keyin bajariladi. Mashinada bu
// yaramaydi — "to'xta" uch soniyadan keyin bajarilsa, egasi yana gapiradi, ikki buyruq ustma-ust
// tushadi. Shuning uchun boshqaruv gaplari LOKAL, tarmoqsiz, AI'ga BORMASDAN tanalishi kerak.
//
// Bu modul sof mantiq: Electron'dan, tarmoqdan, fayl tizimidan mustaqil. Shuning uchun
// test/carvoice.test.js uni Linux konteynerda to'liq tekshiradi (Mac'da sinab bo'lmaydi).
//
// ULASH: docs/ULASH-carvoice.md — qaysi faylga, qaysi joyga, qanday kod qo'shiladi.

const { norm } = require('./intents');            // kirill → lotin, apostroflar bitta, kichik harf
const { normalizeSpeech } = require('./understand'); // STT_FIXES: "klod kod" → "claude code" va h.k.
const { dayKey } = require('./dates');            // "bugun" MAHALLIY kun (UTC emas — 1.13 saboqi)

// ---------------------------------------------------------------------------
// 0. Normallashtirish
// ---------------------------------------------------------------------------
// Qattiq regex'ga tayanmaymiz: avval matnni bir ko'rinishga keltiramiz. Ikki funksiya ham
// loyihada BOR — nusxa olmaymiz, require qilamiz (ikki nusxa bo'lsa biri yangilanib, ikkinchisi
// eskirib qoladi; loyihada shunday xato allaqachon bo'lgan — explainGemini ikki nusxasi).
// Tartib muhim: avval norm() (kirillni lotinga o'giradi), keyin normalizeSpeech() — chunki
// STT_FIXES lotin yozuvi uchun yozilgan, kirill matnda ishlamaydi.
function clean(said) {
  return normalizeSpeech(norm(said)).replace(/\s+/g, ' ').trim();
}

// STT so'zni ikkiga bo'lib yuboradi: "top shir", "yoz dir". Bu AYRIM holat, umumiy tuzatish emas —
// shuning uchun STT_FIXES ga emas, shu yerga yozildi (u fayl hamma yo'lda ishlaydi, bu faqat shu
// yerda kerak).
const SPLIT_FIXES = [
  [/\btop\s+shir/g, 'topshir'],
  [/\byoz\s+dir/g, 'yozdir'],
  [/\btop\s+shiq/g, 'topshir'],
  [/\bso'\s+ra\b/g, "so'ra"],
];

// "Claude" so'zining STT buzgan shakllari. understand.js dagi STT_FIXES bir qismini
// ("klod", "kloud", "cloud") allaqachon tuzatadi, LEKIN faqat qo'shimchasiz holatda:
// uning regex'i \b bilan tugaydi, shuning uchun "klodga", "klaude", "kload" tuzalmaydi.
// O'zbekcha gapda bu so'z deyarli har doim qo'shimcha bilan keladi ("Klod'ga ayt"),
// ya'ni amalda tuzatilmagan shakl KO'PROQ uchraydi. Shu sabab bu yerda qo'shimchani
// saqlab qoladigan alohida ro'yxat bor.
const CLAUDE_STEM = "(?:claude|claud|clode|clod|cloude|cloud|klaude|klaud|klod|klode|kloud|kload|kolod|kalaud|klo'd)";
// Qo'shimchalar UZUNIDAN boshlab yozilgan va orada bo'sh joy bo'lishi mumkin: STT "klod'ga"
// ni ba'zan "kloud ga" deb ikki so'z qilib yozadi. Tartib muhim — "dan" dan oldin "da"
// tursa, "claude'dan" dagi "n" kesilmay qolib vazifa matniga qo'shilib ketardi.
const CLAUDE_SUF = "(?:\\s?'?(?:ingiz|imiz|ing|im))?(?:\\s?'?(?:ning|niki|siga|dan|da|ga|ni))?";
const CLAUDE_RE = new RegExp('\\b' + CLAUDE_STEM + '(' + CLAUDE_SUF + ')(?![a-z])', 'g');

/** Har qanday buzilgan shaklni "claude" + o'zbekcha qo'shimcha ko'rinishiga keltiradi. */
function fixClaudeName(s) {
  let out = s;
  for (const [re, to] of SPLIT_FIXES) out = out.replace(re, to);
  return out.replace(CLAUDE_RE, (_m, suf) => 'claude' + (suf || ''));
}

// ---------------------------------------------------------------------------
// 1. Boshqaruv buyruqlari (qo'lsiz rejim + navbat)
// ---------------------------------------------------------------------------
// Har buyruq uchun bir nechta JONLI variant: buyruq ("mashina rejimini yoq"), holat bayoni
// ("haydayapman"), shikoyat ("ekranga qaray olmayman"), kesik gap ("bo'ldi"), rus/ingliz
// aralash ("stop", "gromche"). Odam qoidaga qarab gapirmaydi — qanday kelsa shunday aytadi.
//
// Format: [regex, 'misol gap'] — lib/intents.js dagi PHRASES bilan bir xil uslub, shuning
// uchun testda har misolning O'Z buyrug'iga tushishi avtomatik tekshiriladi.
//
// MUHIM: "to'xta" (hozir to'xta) va "to'xtadim" (mashinadan tushdim) — ikki xil ma'no.
// Shuning uchun \b chegaralari va (?!...) qo'riqchilari bor, va g'olib ENG UZUN mos kelgan
// ibora bo'yicha tanlanadi (qisqa ibora uzunini o'g'irlab ketmasin).
const CONTROL = {
  // --- Qo'lsiz rejimni yoqish ---
  car_on: [
    [/\b(?:mashina|avto|haydash|qo'lsiz|ovozli)\s*(?:rejim\w*)?\s*(?:ni\s+|ga\s+)?(?:yo[qk]|yoqib|boshla|o'tkaz|o'tir|qo'y|ishlat|o't)\w*/, "mashina rejimini yoq"],
    // Yolg'iz "rejimini yoq" — qaysi rejim ekani aytilmasa, bu O'SHA rejim: boshqa
    // rejim nomi (qorong'i, tungi, parvoz...) aytilsa quyidagi MODE_OTHER uni rad etadi.
    [/\brejim(?:i|ni|ini|ga|iga)?\s*(?:ni\s+)?(?:yo[qk]|yoqib|boshla|o't(?:kaz|ir)?)\w*/, "rejimini yoq"],
    [/\bhayda(?:yap|b\s+ket|yotir|b\s+boryap)\w*|\brulda(?:man)?\b|\brul\s+orqasida\b/, "haydayapman"],
    [/\byo'lda(?:man|miz)?\b|\byo'lga\s+chiqdi\w*/, "yo'ldaman"],
    [/\bqo'l\w*\s+(?:band|bo'sh\s+emas|to'la|ishda)\b/, "qo'lim band"],
    [/\bekran\w*\s+(?:ga\s+)?(?:qara\w*\s+ol?may|qaramay|ko'r\w*\s+ol?may)\w*/, "ekranga qaray olmayman"],
    [/\bmashina(?:da|dagi)\b\w*|\bmashinadaman\b/, "mashinadaman"],
    [/\bza\s+rul\w*|\bv\s+mashine\b|\bya\s+za\s+rulem\b/, "za rulem"],
    [/\bko'zim\s+(?:yo'lda|bandda)\b|\btugma\s+bos\w*\s+ol?may\w*/, "ko'zim yo'lda"],
  ],
  // --- Qo'lsiz rejimni o'chirish ---
  car_off: [
    [/\b(?:mashina|avto|haydash|qo'lsiz|ovozli)\s*(?:rejim\w*)?\s*(?:ni\s+)?(?:o'chir|to'xtat|yop|bekor\s+qil|chiq|kerak\s+emas)\w*/, "mashina rejimini o'chir"],
    [/\brejim(?:i|ni|ini)?\s*(?:ni\s+)?o'chir\w*/, "rejimini o'chir"],
    [/\b(?:yetib\s+)?keldi(?:m|k)\b|\bmanzilga\s+keldim\b/, "keldim"],
    [/\bto'xtadi(?:m|k)\b|\bto'xtatdi(?:m|k)\b|\bmashina\w*\s+qo'ydim\b/, "to'xtadim"],
    [/\b(?:endi\s+)?ekran\w*\s+(?:ga\s+|ni\s+)?(?:qaray|qarayman|qarab|ko'ray|ko'ryapman)(?!\w*\s+ol?may)\w*/, "endi ekranga qarayman"],
    [/\bqo'l\w*\s+bo'sh(?!\s+emas)\w*|\bbo'shadi(?:m|k)\b/, "qo'lim bo'sh"],
    [/\b(?:mashinadan\s+)?tushdi(?:m|k)\b|\bishxona\w*\s+keldim\b|\byetib\s+oldi(?:m|k)\b/, "mashinadan tushdim"],
    [/\boddiy\s+rejim\w*\s*(?:ga)?\s*(?:qayt|o't)\w*|\bnormal\s+rejim\w*/, "oddiy rejimga qaytar"],
    [/\bpriexal\b|\bdoexal\b|\bya\s+na\s+meste\b/, "priexal"],
  ],
  // --- "O'sha to'siqni ol, hozir qil" (1.16.6) ---
  // Egasining sinovida: ilova "Qo'lsiz rejim faol bo'lgani uchun Telegramdagi kontaktni
  // qidira olmayman" dedi, egasi "o'sha sozlamani yoqib qo'y" dedi — ilova esa "Qaysi
  // sozlamani?" deb so'radi. Egasi "YOQ" deyapti, ya'ni "QILA OLADIGAN qil" — qo'lsiz
  // rejimni O'CHIR degani. Bu iboralar faqat TO'SIQ TURGANDA tanaladi (`blocked: true`),
  // aks holda "sozlamani yoq" umumiy gap bo'lib AI'ga ketadi.
  allow_now: [
    [/\b(?:o'sha|shu|u)\s+(?:sozlama|rejim|narsa)\w*\s*(?:ni\s+)?(?:yo[qk]|yoqib|o'chir|yech|ol|bekor\s+qil)\w*/, "o'sha sozlamani yoqib qo'y"],
    [/\b(?:sozlama|rejim)\w*\s*(?:ni\s+)?(?:yech|olib\s+tashla|bekor\s+qil)\w*/, "rejimni yechib tashla"],
    [/\bruxsat\s+(?:ber|berib)\w*|\bruxsat\s+etaman\b/, "ruxsat ber"],
    [/\b(?:o'zing\s+)?qilaver\w*|\bbemalol\s+qil\w*|\bdavom\s+et\w*/, "qilaver"],
    [/\bhozir\s+qil\w*|\bhoziroq\s+(?:qil|bajar)\w*|\bkeyin\s+emas\b/, "hozir qil"],
    [/\bto'siq\w*\s*(?:ni\s+)?(?:ol|yech)\w*|\bnima\s+to'sqinlik\b/, "to'siqni ol"],
  ],
  // --- "Nima qilyapsan" (fonda ketayotgan ish haqida) ---
  what_doing: [
    // Faqat IKKINCHI shaxs: "nima qilyapsan". "bugun nima qildim" — bu egasining O'ZI
    // haqidagi savoli (jurnaldan javob beriladi), boshqaruv emas — tutib qolmasligi kerak.
    [/\bnima\s+qil(?:yap|ib|moqda|yotir|a)(?!di[mk])\w*/, "nima qilyapsan"],
    [/\bqanday\s+ket\w*|\bishlar\s+qalay\b|\bqalay\s+ket\w*|\bishing\s+qanday\b/, "qanday ketyapti"],
    [/\bbo'ldi\s*mi\b|\bbajardi\s*ngmi\b|\bqildi\s*ngmi\b/, "bo'ldimi"],
    [/\btugadi\s*mi\b|\btayyor\s*mi\b|\bbitdi\s*mi\b/, "tugadimi"],
    [/\bqancha\s+(?:qoldi|vaqt|ish|vazifa)\w*/, "qancha qoldi"],
    [/\bqayergacha\s+bor\w*|\bqayerda\s*san\b|\bholat\w*\s+(?:qanday|ayt|nima)\w*/, "qayergacha bordi"],
    [/\bnima\s+bo'l(?:di|yap)\w*|\bhali\s+ham\s+ishlayap\w*/, "nima bo'ldi"],
    [/\bchto\s+delaesh\b|\bkak\s+dela\b|\bgotovo\s*li\b/, "chto delaesh"],
  ],
  // --- Navbatni aytib berish ---
  queue_list: [
    [/\bnavbat\w*\s+(?:da\s+)?(?:nima|nimalar|qancha|necht?a)\w*/, "navbatda nima bor"],
    [/\bnavbat\w*\s+(?:ni\s+)?(?:ayt|o'qi|sana|ko'rsat|ber)\w*/, "navbatni ayt"],
    [/\byana\s+nima\w*\s+(?:qol|bor|bajar)\w*/, "yana nima qolgan"],
    [/\bro'yxat\w*\s+(?:ni\s+)?(?:ayt|o'qi|sana|ko'rsat|ber)\w*/, "ro'yxatni ayt"],
    [/\bnecht?a\s+(?:ish|vazifa|buyruq)\w*\s*(?:qoldi|bor|turibdi)?\b/, "nechta ish qoldi"],
    [/\bqolgan\s+(?:ish|vazifa)\w*/, "qolgan ishlarni ayt"],
    [/\bnavbatda\s+(?:nima\s+)?(?:bor|turibdi|qoldi)\b/, "navbatda nima turibdi"],
    [/\bchto\s+v\s+ocheredi\b|\bochered\w*\s+(?:skaji|pokaji)\w*/, "chto v ocheredi"],
  ],
  // --- Hoziroq to'xtash (gapirishni ham, ishni ham) ---
  stop_now: [
    [/\bto'xta(?:chi|y|ng)?\b(?!\w)/, "to'xta"],
    [/\bto'xtat(?:ing|chi|gin)?\b(?!\w)/, "to'xtat"],
    [/\bbo'ldi\b(?!\s*mi)/, "bo'ldi"],
    // "jim" yolg'iz turgandagina buyruq: "jim xonada ishlayman" — bu boshqaruv emas.
    [/\bjim\s+(?:bo'l|tur|o'tir)\w*|^jim$/, "jim bo'l"],
    [/\bkerak\s+emas\b|\bshart\s+emas\b/, "kerak emas"],
    [/\bbas\b|\byetar(?:li)?\b|\bgapirma\b|\bo'qima\b/, "bas"],
    [/\bstop\b|\bzamolchi\b|\bprekrati\b|\bxvatit\b/, "stop"],
    [/\bhammasini\s+to'xtat\w*|\bish\w*\s+to'xtat\w*/, "hammasini to'xtat"],
  ],
  // --- HAMMA ishni bekor qilish (navbatni tozalash) ---
  // Nega alohida: "hammasini bekor qil" cancel_task ga tushib, FAQAT bittasini bekor
  // qilardi — egasi esa navbat bo'shadi deb o'ylab ketardi va qolgan sakkiz ish keyin
  // o'zidan gapirib qolardi. Sinovda aynan shu bo'ldi (1.16.1).
  cancel_all: [
    [/\bhammasini\s+bekor\s+qil\w*/, "hammasini bekor qil"],
    [/\bhamma\s+(?:ish|vazifa)\w*\s*(?:ni)?\s*bekor\s+qil\w*/, "hamma ishni bekor qil"],
    [/\bhammasini\s+o'chir\w*/, "hammasini o'chir"],
    [/\bnavbatni\s+(?:tozala|bo'shat|o'chir|tashla)\w*/, "navbatni tozala"],
    [/\bro'yxatni\s+tozala\w*/, "ro'yxatni tozala"],
    [/\bhech\s+qaysi\w*\s*(?:ni)?\s*(?:kerak\s+emas|qilma)\b/, "hech qaysini qilma"],
    [/\bhech\s+narsa\s+qilma\b/, "hech narsa qilma"],
    [/\botmeni\s+vsyo\b|\bvsyo\s+otmeni\b/, "otmeni vsyo"],
  ],
  // --- Bitta vazifani bekor qilish (navbatdan olib tashlash) ---
  cancel_task: [
    [/\b(?:buni|bu\s+ishni|shuni|uni|o'shani|oxirgisini|oxirgi\s+ishni|so'nggisini)\s+bekor\s+qil\w*/, "buni bekor qil"],
    [/\bbekor\s+qil\w*\s+(?:buni|shuni|uni|o'shani|oxirgisini)\b/, "bekor qil buni"],
    [/\bo'chir\w*\s+(?:uni|buni|shuni|o'shani)\b|\b(?:uni|buni|shuni)\s+o'chir\w*/, "o'chir uni"],
    [/\b(?:buni|shuni|uni|oxirgisini)\s+(?:ro'yxatdan|navbatdan)\s+(?:o'chir|olib\s+tashla|chiqar)\w*/, "buni navbatdan o'chir"],
    [/\b(?:bu|shu|o'sha|oxirgi)\s+(?:ish|vazifa)\w*\s+kerak\s+emas\b/, "bu ish kerak emas"],
    [/\b(?:buni|shuni|uni)\s+qilma\b|\bqilma\s+(?:buni|shuni|uni)\b/, "buni qilma"],
    [/\bbekor\s+qil\w*(?!\w)/, "bekor qil"],
    [/\botmeni\b|\budali\s+(?:eto|ego)\b/, "otmeni"],
  ],
  // --- Keyingisiga o'tish (bu vazifani keyinroqqa qoldirish) ---
  skip: [
    [/\bkeyingi(?:si|sini|siga|ga)?\s*(?:ish\w*\s*)?(?:ga\s+)?o't\w*/, "keyingisiga o't"],
    [/\b(?:buni|shuni|uni)\s+tashla\w*|\btashlab\s+ket\w*|\bo'tkazib\s+yubor\w*/, "buni tashla"],
    [/\bkeyinroq\b|\bkeyin\s+qil\w*|\bhozir\s+emas\b|\bkeyinga\s+qoldir\w*/, "keyinroq"],
    [/\b(?:buni|shuni)\s+qoldir\w*|\bqoldir\w*\s+(?:buni|shuni)\b/, "buni qoldir"],
    [/\bkeyingisi\b(?!\w)|\bnavbatdagi(?:si|siga)?\s*o't\w*/, "keyingisi"],
    [/\bskip\b|\bpropusti\b|\bdalshe\b|\bsleduyushiy\b/, "skip"],
    [/\bhozir\s+kerak\s+emas\b/, "hozir kerak emas"],
  ],
  // --- Oxirgi javobni qaytarish ---
  repeat: [
    [/\byana\s+(?:bir\s+marta\s+)?ayt\w*/, "yana ayt"],
    [/\btushunmadi(?:m|k)\b|\btushunmay\s+qoldim\b|\btushunolmadim\b/, "tushunmadim"],
    [/\bqaytar(?:ing|chi|gin)?\b|\bqayta\s+ayt\w*/, "qaytar"],
    [/\bnima\s+(?:deding|dedingiz|dedi)\b/, "nima deding"],
    [/\beshitmadi(?:m|k)\b|\beshitolmadim\b|\bo'tkazib\s+yubordim\b/, "eshitmadim"],
    [/\b(?:javobni|gapni|oxirgi\s+gapni)\s+(?:takrorla|qaytar)\w*|\btakrorla\w*\s+ayt\w*/, "javobni takrorla"],
    [/\bpovtori\b|\bne\s+ponyal\b|\bchto\s+ty\s+skazal\b/, "povtori"],
  ],
  // --- Qisqaroq gapirish ---
  shorter: [
    [/\bqisqa(?:cha)?\s*(?:qilib\s+)?(?:ayt|gapir|javob|tushuntir|o'qi)\w*/, "qisqa ayt"],
    [/\bqisqaroq\s+(?:ayt|gapir|qil|bo'l)\w*/, "qisqaroq ayt"],
    [/\buzun\s+(?:ayt|gapir|qil)ma\b|\buzundan\s+uzoq\s+gapirma\b/, "uzun aytma"],
    [/\bfaqat\s+(?:muhim|asosiy|kerakli|natija)\w*\s*(?:ini|ni)?\s*(?:ayt|gapir|ber)?\w*/, "faqat muhimini ayt"],
    [/\bko'p\s+gapirma\b|\bkam\s+gapir\b|\bshunchaki\s+natijani\s+ayt\b/, "ko'p gapirma"],
    [/\bbir\s+(?:og'iz|jumla|gap)\w*\s+(?:bilan\s+)?ayt\w*/, "bir og'iz ayt"],
    [/\btafsilot\w*\s+kerak\s+emas\b|\bbatafsil\s+(?:ayt|gapir)ma\b/, "tafsilot kerak emas"],
    [/\bkorotko\b|\bkoroche\b|\bpo\s+delu\b/, "koroche"],
  ],
  // --- Balandroq gapirish (TTS ovozi, TIZIM ovozi EMAS) ---
  // DIQQAT: "ovozni oshir" bu yerda YO'Q — u tizim ovozi (intents.volume_up) va o'z vositasi
  // bor. Bu yerda faqat "ovozINGni" (egalik qo'shimchasi) yoki gapirishga qaratilgan shakllar,
  // aks holda boshqaruv tizim ovozi buyrug'ini o'g'irlab ketardi.
  louder: [
    [/\bbaland(?:roq)?\s+(?:ayt|gapir|o'qi|qil)(?!ma)\w*/, "balandroq ayt"],
    [/\bovoz(?:ing|ingiz)\w*\s+(?:ni\s+)?(?:baland|oshir|ko'tar|kuchaytir)\w*/, "ovozingni balandroq qil"],
    [/\beshit(?:ol)?may\w*|\beshitilmay\w*/, "eshitmayapman"],
    [/\bqattiqroq\s+(?:ayt|gapir)\w*/, "qattiqroq ayt"],
    [/\bsal\s+balandroq\b/, "sal balandroq"],
    [/\bgromche\b|\bpogromche\b|\bne\s+slyshno\b/, "gromche"],
  ],
  // --- Sekinroq/pastroq gapirish ---
  quieter: [
    [/\bsekin(?:roq)?\s+(?:ayt|gapir|o'qi)\w*/, "sekinroq ayt"],
    [/\bpast(?:roq)?\s+(?:ayt|gapir|qil|o'qi)(?!ma)\w*/, "pastroq ayt"],
    [/\bovoz(?:ing|ingiz)\w*\s+(?:ni\s+)?(?:pasaytir|kamaytir|sekinlat|past)\w*/, "ovozingni pasaytir"],
    [/\bbaland\s+(?:ayt|gapir)ma\b|\bqattiq\s+(?:ayt|gapir)ma\b/, "baland aytma"],
    [/\btinchroq\s+(?:ayt|gapir)\w*|\byumshoqroq\s+(?:ayt|gapir)\w*/, "tinchroq ayt"],
    // "qulog'im" — o'zak o'zgaradi (q → g') va apostrof bor: \w uni ushlamaydi.
    [/\bqulo(?:q|g')[\w']*\s+(?:ketdi|og'ri|qotdi)\w*/, "qulog'im ketdi"],
    [/\btishe\b|\bpotishe\b|\bne\s+tak\s+gromko\b/, "potishe"],
  ],
};

// Teng uzunlikda mos kelsa qaysi buyruq ustun: xavfsizroq va aniqroq ma'noli oldinda.
// "to'xta" ikkilansa — to'xtatish ustun bo'lsin (ish bajarilib ketgandan ko'ra ortiqcha
// to'xtash arzonroq).
const CONTROL_ORDER = [
  'stop_now', 'allow_now', 'car_off', 'car_on', 'cancel_all', 'cancel_task', 'skip', 'queue_list', 'what_doing',
  'repeat', 'shorter', 'louder', 'quieter',
];

// Tasodifiy qisqa moslik (1–2 belgi) buyruq deb hisoblanmaydi — lib/intents.js dagi
// detectIntents ham shunday qiladi. 3 ga tushirildi, chunki eng kuchli buyruqlar aynan
// uch harfli: "bas", "jim". Ulardan qisqasi yo'q, 1–2 harf esa shovqindan keladi.
const MIN_HIT = 3;

// Mac'da "rejim" so'zi ko'p narsaga tegishli. Yolg'iz "rejimni yoq" qo'lsiz rejim deb
// o'qiladi, lekin gapda BOSHQA rejim nomi bo'lsa — bu bizning ishimiz emas, AI'ga ketsin.
const MODE_OTHER = /\b(?:qorong'i|qora|tungi|tun|yorug'|kunduzgi|oq|dark|night|light|parvoz|aviarejim|samolyot|uyqu|jim(?:lik)?|fokus|focus|energiya|tejash|low\s*power|do\s*not\s*disturb|bezovta)\b/;

/** cancel_task uchun: qaysi vazifa — oxirgisi, hozirgisi, yoki aytilmagan. */
function cancelArg(s) {
  if (/\b(?:oxirgi|oxirgisi|so'nggi|so'nggisi)\w*/.test(s)) return 'last';
  if (/\b(?:buni|bu\s+ishni|shuni|hozirgi)\w*/.test(s)) return 'current';
  return null;
}

/**
 * Qo'lsiz rejim va navbat boshqaruv gapini tanaydi.
 *
 * AI'ga BORMASDAN, lokal ishlaydi — shuning uchun main.js da bu chaqiruv agent siklidan
 * OLDIN turishi kerak (docs/ULASH-carvoice.md).
 *
 * @param {string} said — eshitilgan gap (xom STT bo'lsa ham bo'ladi)
 * @param {{blocked?: boolean}} [o] — `blocked: true` bo'lsa "o'sha sozlamani yoq / qilaver /
 *        ruxsat ber" kabi iboralar ham tanaladi (`allow_now`). To'siq yo'q paytda ular
 *        oddiy gap bo'lib AI'ga ketadi — "sozlamani yoq" har doim qo'lsiz rejim emas.
 * @returns {{cmd: string, arg: string|null}|null} — tanilmasa null (ya'ni oddiy buyruq, AI'ga ketadi)
 */
function parseControl(said, o = {}) {
  const s = clean(said);
  if (!s) return null;
  const blocked = !!(o && o.blocked);

  let best = null;
  for (const cmd of CONTROL_ORDER) {
    if (cmd === 'allow_now' && !blocked) continue;
    for (const [re, _example] of CONTROL[cmd]) {
      const m = re.exec(s);
      if (!m) continue;
      const len = (m[0] || '').trim().length;
      if (len < MIN_HIT) continue;              // "jim" kabi qisqa so'z tasodifan tushmasin
      if (!best || len > best.len) best = { cmd, len };
    }
  }
  if (!best) return null;
  // Qisqa so'z uzun gap ichida tasodifan topilgan bo'lishi mumkin ("...bas" so'zi hikoya
  // ichida). Boshqaruv buyrug'i esa har doim qisqa aytiladi — mashinada uzun gap aytilmaydi.
  if (best.len <= 4 && s.split(' ').length > 4) return null;

  // "qorong'i rejimni yoq" — bu ekran rejimi, qo'lsiz rejim emas.
  if ((best.cmd === 'car_on' || best.cmd === 'car_off' || best.cmd === 'allow_now') && MODE_OTHER.test(s)
      && !/\b(?:mashina|avto|haydash|qo'lsiz)\b/.test(s)) return null;

  return { cmd: best.cmd, arg: best.cmd === 'cancel_task' ? cancelArg(s) : null };
}

// ---------------------------------------------------------------------------
// 2. "Mening Claude'imga topshir"
// ---------------------------------------------------------------------------
// Bu buyruq turi eng xavflisi: Claude Code haqiqiy papkada haqiqiy kodni o'zgartiradi.
// Shuning uchun qoida: TAXMIN BILAN ISH BOSHLANMAYDI. Papka aniq bo'lmasa `confident: false`
// qaytadi va ilova bitta qisqa savol beradi ("qaysi loyihada?"). Noto'g'ri papkada
// "testni tuzat" degan ish butun boshqa loyihani buzishi mumkin — bu qaytarib bo'lmaydigan zarar.

// Kirish fe'llari: "Claude'ga AYTIB ...", "Claude'imga KIRIB ...". Bular vazifa matnining
// qismi emas — kesib tashlanadi. Eng uzunidan boshlab yozilgan (aks holda "ayt" "aytib"ni
// yarmida kesib qo'yadi).
const CLAUDE_VERBS = [
  'kirib', 'kirgin', 'kiring', 'kir',
  'aytib', 'aytgin', 'ayting', 'ayt',
  'topshirib', 'topshirgin', 'topshiring', 'topshir',
  'yozdirib', 'yozdirgin', 'yozdiring', 'yozdir',
  "so'rab", "so'ragin", "so'rang", "so'ra",
  'buyurib', 'buyurgin', 'buyur',
  'berib', 'bergin', 'ber',
  'qildirib', 'qildirgin', 'qildir',
  'ishlatib', 'ishlat', 'ochib', 'och',
];

// Gap boshidagi bo'sh so'zlar — ma'no bermaydi, kesiladi.
const FILLER = "(?:iltimos|endi|hozir|mana|shu|bir|ha|xo'p|mening|o'zimning|men|ani)";
const CLAUDE_TOKEN = "claude(?:\\s?'?(?:ingiz|imiz|ing|im))?(?:\\s?'?(?:ning|niki|siga|dan|da|ga|ni))?";
const CONNECT = "(?:bilan|orqali|yordamida)";
const VERB_ALT = '(?:' + CLAUDE_VERBS.map(v => v.replace(/'/g, "'")).join('|') + ')';
// Claude nomi + (bilan) + (kirish fe'llari) — vazifa matnidan OLDINGI qism.
const CLAUDE_SEG = new RegExp(CLAUDE_TOKEN + '\\s*(?:' + CONNECT + '\\s*)?(?:' + VERB_ALT + '\\b\\s*)*', 'i');
// Prompt boshidan faqat ma'nosiz so'zlar kesiladi. "shu"/"bir" bu yerda YO'Q: "shu loyihada"
// dagi "shu" — ishora, uni kessak gap buziladi va ilova noto'g'ri papkada ish boshlashi mumkin.
const FILLER_HEAD = /^(?:(?:iltimos|endi|hozir|mana|mening|o'zimning|men)\s+)+/i;

// Savol ekani: "so'ra", "savol ber", yoki gapning o'zi savol shaklida.
const ASK_VERB = /\bso'ra\w*|\bsavol\s+ber\w*|\bfikr(?:ini|ni)?\s+(?:ol|so'ra|bil)\w*|\bnima\s+dey\w*|\bmaslahat\s+(?:ol|so'ra)\w*/;
// KUCHLI savol belgisi: bu so'zlar turgan gap ish emas, savol ("nega test yiqildi").
// Ish fe'lidan OLDIN tekshiriladi, chunki savol ichida ham ish fe'li bo'ladi
// ("nega TEST yiqildi" — "test" so'zi bor, lekin egasi tushuntirish so'rayapti).
const ASK_STRONG = /\?\s*$|\bnega\b|\bnima\s+uchun\b|\bmumkinmi\b|\bto'g'rimi\b|^(?:qanaqa|qanday)\b/;
// KUCHSIZ savol belgisi: ish fe'li bo'lmaganda hisobga olinadi ("qaysi fayl eskirganini
// topib o'chir" — bu ish, savol emas).
const ASK_SHAPE = /\?|\bqanday\s+qil\w*\s+bo'lad\w*|\bqanaqa\b|\bqaysi\b|\bbormi\b/;
// Ish ekani: biror narsa O'ZGARADI yoki bajariladi.
const TASK_VERB = /\bqilsin\b|\bqil\w*|\btuzat\w*|\byoz(?:sin|ib|gin|ing)?\b|\byugur\w*|\btekshir\w*|\bqo'sh\w*|\bo'zgartir\w*|\byarat\w*|\btop(?:sin|ib|gin)?\b|\bbajar\w*|\bishla\w*|\bo'chir\w*|\bko'chir\w*|\bkomit\w*|\bcommit\b|\bpush\b|\btest\w*|\bsozla\w*|\brefactor\w*|\bqayta\s+yoz\w*|\btartibla\w*|\bsaqla\w*|\bjo'nat\w*|\byubor\w*|\byangila\w*|\bo'rnat\w*|\bnomla\w*|\bo'qi\w*|\bko'r(?:sin|ib)?\b|\bishga\s+tushir\w*|\bchiqar\w*|\bkes\w*|\bulan\w*/;

// Papka/loyiha nomi: "<nom> loyihasida", "<nom> papkasida". Nom ikki so'zgacha bo'lishi mumkin
// ("ai suhbat loyihasida").
const FOLDER_RE = /([\p{L}\d'_-]+(?:[ -][\p{L}\d'_-]+)?)\s+(?:loyiha\w*|papka\w*|proyekt\w*|project\w*|repo\w*|jild\w*|katalog\w*)/u;
// Ishora so'zlari: nom emas, "shu", "bu" — ya'ni qaysi papka ekani AYTILMAGAN.
const VAGUE = new Set([
  'shu', 'bu', "o'sha", 'ushbu', 'mening', 'hozirgi', 'anaqa', 'haligi', 'oldingi', 'ana',
  "o'z", 'birinchi', 'ikkinchi', 'keyingi', 'har', 'hamma', 'qaysi', 'nima', 'bitta',
]);

// Kirish fe'li yoki "claude" nomning o'zi bo'lib qolmasin.
const LEAD_WORDS = new Set([...CLAUDE_VERBS, 'claude', 'bilan', 'orqali', 'yordamida']);

/**
 * Papka nomini ajratadi. Ishora so'zi ("shu loyihada") NOM EMAS — null qaytadi, chunki
 * ilova "shu" degan papkani topa olmaydi; so'rash kerak.
 */
function folderOf(s) {
  const m = FOLDER_RE.exec(s);
  if (!m) return null;
  let name = m[1].trim();
  // Oxirgi so'z ishora bo'lsa — faqat uni tashlab, qolganini olamiz ("mening montaj papkamda").
  const parts = name.split(/[ ]+/).filter(w => !VAGUE.has(w) && !LEAD_WORDS.has(w));
  if (!parts.length) return null;
  name = parts.join(' ');
  // "ai-controldagi" kabi qo'shimchani kesamiz (nom o'zi 3 harfdan uzun bo'lsa).
  name = name.replace(/(?<=[\p{L}\d]{3,})(?:dagi|dagidagi|ning|ga|da|dan|ni|mda|mdagi)$/u, '');
  return name || null;
}

/**
 * "Claude'ga topshirish" gapini tanaydi va bo'laklarga ajratadi.
 *
 * @param {string} said
 * @returns {{mode:'task'|'ask'|'unclear', prompt:string, folder:string|null, confident:boolean}|null}
 *          Claude tilga olinmagan bo'lsa — null (bu gap bizga tegishli emas).
 */
function parseClaudeTask(said) {
  const s0 = fixClaudeName(clean(said));
  if (!/\bclaude/.test(s0)) return null;

  // Claude nomi + kirish fe'llarini kesamiz. Nomi gap o'rtasida bo'lishi mumkin
  // ("ai-control loyihasida claude'ga aytib testni yugur") — shuning uchun kesilgan joydan
  // oldingi va keyingi qismlar ULANADI, oldingisi tashlanmaydi: u papka konteksti.
  const m = CLAUDE_SEG.exec(s0);
  let prompt = s0;
  if (m) prompt = (s0.slice(0, m.index) + ' ' + s0.slice(m.index + m[0].length));
  prompt = prompt.replace(/\s+/g, ' ').trim();
  prompt = prompt.replace(FILLER_HEAD, '').replace(/^[\s:;,.\-–—]+/, '').trim();
  // Vazifa matnini QAYTA YOZMAYMIZ — faqat kirish qismi kesiladi. Model matnni o'zi
  // tushunadi; bizning "tuzatishimiz" ma'noni buzishi mumkin (1.15.0 saboqi: matnni
  // xotiradan qayta yozmaslik).

  // Papkani KESILGAN matndan izlaymiz: aks holda "claude'ga AYTIB ai-control loyihasida"
  // degan gapda nom "aytib ai-control" bo'lib ketadi (kirish fe'li nomga yopishadi).
  const folder = folderOf(prompt);
  const vagueFolder = !folder && /\b(?:loyiha\w*|papka\w*|proyekt\w*|repo\w*|jild\w*)/.test(s0);

  // Tartib: aniq savol fe'li → kuchli savol belgisi → ish fe'li → kuchsiz savol shakli → uzun gap (odam uzundan gapirsa,
  // bu ish) → aniq emas. Fe'llar faqat KESILGAN matnda qidiriladi: kirish qismidagi "ayt",
  // "topshir" ish fe'li emas, u Claude'ga uzatish usuli.
  const words = prompt ? prompt.split(/\s+/).length : 0;
  let mode;
  if (ASK_VERB.test(s0)) mode = 'ask';
  else if (ASK_STRONG.test(prompt)) mode = 'ask';
  else if (TASK_VERB.test(prompt)) mode = 'task';
  else if (ASK_SHAPE.test(prompt)) mode = 'ask';
  else if (words >= 3) mode = 'task';
  else mode = 'unclear';

  // Ishonch. 'task' — fayl O'ZGARADI, shuning uchun papka aniq bo'lishi SHART.
  // 'ask' — hech narsa o'zgarmaydi (savol-javob), papka shart emas: har savolda
  // "qaysi loyihada?" deb so'rash egasini zeriktiradi, foydasi yo'q.
  let confident;
  if (mode === 'unclear') confident = false;
  else if (!prompt || prompt.split(/\s+/).length < 2) confident = false;  // "claude'ga ayt" — nimani?
  else if (mode === 'ask') confident = true;
  else confident = !!folder && !vagueFolder;

  return { mode, prompt, folder, confident };
}

// ---------------------------------------------------------------------------
// 3. Ovozda aytilgan vaqt → "YYYY-MM-DD HH:MM"
// ---------------------------------------------------------------------------
// NEGA. lib/mac-actions.js dagi `reminder_add`/`calendar_add` (1.15.4 dan keyin) aniq
// "YYYY-MM-DD HH:MM" kutadi va tushunmasa ishni BAJARMAYDI ("Vaqtni tushunmadim…").
// Egasi esa "ertaga ertalab sakkizda" deb gapiradi — raqam yo'q. Ilgari bu gap modelga
// borardi va model sanani O'ZIDAN to'qirdi (mintaqa, yil, AM/PM — hammasi taxmin).
// Endi vaqtni KOD hisoblaydi.
//
// lib/dates.js (dayKey) va lib/intents.js (extractParams) BOR narsani qayta yozmaymiz:
// dayKey mahalliy kunni beradi (UTC emas), extractParams esa faqat RAQAMLI shakllarni
// ("soat 9", "9:30") oladi — ovozdagi SO'ZLAR ("to'qqizda") u yerda yo'q, shu bo'shliq
// shu yerda to'ldiriladi.

const ONES = { bir: 1, ikki: 2, uch: 3, "to'rt": 4, besh: 5, olti: 6, yetti: 7, sakkiz: 8, "to'qqiz": 9 };
const TENS = { "o'n": 10, yigirma: 20, "o'ttiz": 30, qirq: 40, ellik: 50 };
const ONE_ALT = "(?:bir|ikki|uch|to'rt|besh|olti|yetti|sakkiz|to'qqiz)";
const TEN_ALT = "(?:o'n|yigirma|o'ttiz|qirq|ellik)";
// Son: raqam ("9", "11") yoki so'z ("to'qqiz", "o'n bir", "yigirma besh").
const NUM = `(?:\\d{1,2}|${TEN_ALT}(?:\\s+${ONE_ALT})?|${ONE_ALT})`;
// O'zbekcha qo'shimcha sonning O'ZIGA yopishib keladi: "to'qqizda", "o'n birga".
const LOC = "(?:\\s*(?:da|ga|larda))";

/** "o'n bir" → 11, "9" → 9, "to'qqizda" → 9 (qo'shimcha kesiladi). */
function numOf(txt) {
  const t = String(txt || '').trim().replace(/\s*(?:da|ga|dan|gacha|larda|ta)$/, '');
  if (/^\d+$/.test(t)) return parseInt(t, 10);
  let sum = 0;
  for (const w of t.split(/\s+/)) {
    if (TENS[w] !== undefined) sum += TENS[w];
    else if (ONES[w] !== undefined) sum += ONES[w];
    else return NaN;
  }
  return sum || NaN;
}

const DAY_ALT = '(?:bugun|ertaga|erta|indinga|indin)';
const PART_ALT = "(?:ertalab|tongda|tong|kunduzi|tushda|kechqurun|kechki|kechga|kechda|kechasi|tunda|tungi)";
const DAY_OFF = { bugun: 0, ertaga: 1, erta: 1, indinga: 2, indin: 2 };

/** Kun bo'lagi: ertalabmi, tushdami, kechqurunmi (vaqtni AM/PM ga solish uchun). */
function partOf(w) {
  if (!w) return '';
  if (/^(?:ertalab|tongda|tong)$/.test(w)) return 'am';
  if (/^(?:tushda|kunduzi)$/.test(w)) return 'noon';
  return 'pm';     // kechqurun, kechki, kechga, kechda, kechasi, tunda, tungi
}

/**
 * Soatni odam ko'zda tutgan ko'rinishga soladi.
 * Sabab: "yarim beshda" — bu ertalabki 4:30 emas, tushdan keyingi 16:30. O'zbek tilida
 * (ruscha "полпятого" kabi) kichik soatlar odatda kunduzgi/kechki vaqt: 1–6 → +12.
 * 7–12 esa ertalab ("to'qqizda" = 09:00). Kun bo'lagi aytilgan bo'lsa — u ustun.
 */
function toHour(h, part) {
  if (part === 'am') return h === 12 ? 0 : h;
  if (part === 'noon') return 12;
  if (part === 'pm') return h < 12 ? h + 12 : h;
  if (h >= 1 && h <= 6) return h + 12;
  return h;
}

const PRE = `(?:(${DAY_ALT})\\s+)?(?:(${PART_ALT})\\s+)?(?:soat\\s+)?`;
const pat = (body, flags) => new RegExp(PRE + body, flags || '');

// Naqshlar tartibi MUHIM: uzun/aniq shakl avval. "o'n birga yigirma kam" ni oddiy
// "<son>ga" naqshi yarmida ushlab, 11:00 deb xato hisoblab qo'ymasligi uchun.
const TIME_PATTERNS = [
  // Nisbiy: "yigirma daqiqadan keyin", "bir soatdan keyin", "yarim soatdan keyin"
  { re: pat(`(?:(${NUM})\\s*(daqiqa|minut|soat)|(yarim)\\s*(soat|daqiqa))\\w*\\s+(?:keyin|so'ng)`),
    use: (m, ctx) => {
      const unit = m[4] || m[6];
      const n = m[5] ? (m[6] === 'soat' ? 0.5 : 0.5) : numOf(m[3]);
      if (!Number.isFinite(n)) return null;
      const mins = /soat/.test(unit) ? Math.round(n * 60) : Math.round(n);
      const d = new Date(ctx.now.getTime() + mins * 60000);
      return { date: dayKey(d), h: d.getHours(), mi: d.getMinutes() };
    } },
  // "yarim beshda" → 4:30 (beshga yarim qolgan emas, to'rtdan yarim o'tgan)
  { re: pat(`yarim\\s+(${NUM})${LOC}?`),
    use: (m, ctx) => {
      const h = numOf(m[3]);
      return Number.isFinite(h) ? { date: ctx.day, h: toHour(h - 1 || 12, m[2] ? partOf(m[2]) : ''), mi: 30 } : null;
    } },
  // "besh yarimda" → 5:30
  { re: pat(`(${NUM})\\s+yarim${LOC}?`),
    use: (m, ctx) => {
      const h = numOf(m[3]);
      return Number.isFinite(h) ? { date: ctx.day, h: toHour(h, m[2] ? partOf(m[2]) : ''), mi: 30 } : null;
    } },
  // "o'n birga yigirma kam" → 10:40
  { re: pat(`(${NUM})\\s*(?:ga|gacha)\\s+(${NUM})\\s*(?:daqiqa\\s*)?kam`),
    use: (m, ctx) => {
      const h = numOf(m[3]); const mi = numOf(m[4]);
      if (!Number.isFinite(h) || !Number.isFinite(mi) || mi > 59) return null;
      return { date: ctx.day, h: toHour((h - 1 + 24) % 24 || 12, m[2] ? partOf(m[2]) : ''), mi: 60 - mi };
    } },
  // "o'ndan yigirma o'tganda" → 10:20
  { re: pat(`(${NUM})\\s*(?:dan|da)\\s+(${NUM})\\s*(?:daqiqa\\s*)?o't\\w*`),
    use: (m, ctx) => {
      const h = numOf(m[3]); const mi = numOf(m[4]);
      if (!Number.isFinite(h) || !Number.isFinite(mi) || mi > 59) return null;
      return { date: ctx.day, h: toHour(h, m[2] ? partOf(m[2]) : ''), mi };
    } },
  // Aniq raqamli vaqt: "9:30", "21.00" — bunda AM/PM taxmin QILINMAYDI, aytilgani olinadi.
  { re: pat('(\\d{1,2})[:.](\\d{2})'),
    use: (m, ctx) => {
      const h = +m[3]; const mi = +m[4];
      if (h > 23 || mi > 59) return null;
      return { date: ctx.day, h: m[2] ? toHour(h, partOf(m[2])) : h, mi };
    } },
  // "to'qqizda", "soat 9", "o'n birda"
  { re: pat(`(${NUM})${LOC}?`),
    use: (m, ctx) => {
      const h = numOf(m[3]);
      if (!Number.isFinite(h) || h > 24) return null;
      const bare = !/^\s*(?:da|ga|larda)/.test(m[0].slice(m[0].length - 3)) && !/(?:da|ga|larda)$/.test(m[0]);
      // Qo'shimchasiz yolg'iz son vaqt emas ("besh fayl topdim"). Faqat "soat" so'zi,
      // kun yoki kun bo'lagi aytilgan bo'lsa ishonamiz.
      if (bare && !/soat/.test(m[0]) && !m[1] && !m[2]) return null;
      // "birga" = "birgalikda" degani ham bo'ladi ("birga ishla") — 1:00 deb olmaymiz,
      // faqat "soat birda" kabi aniq shaklda.
      if (h === 1 && !/soat/.test(m[0]) && !m[2]) return null;
      return { date: ctx.day, h: toHour(h === 24 ? 0 : h, m[2] ? partOf(m[2]) : ''), mi: 0 };
    } },
  // Faqat kun aytilgan: "ertaga", "indinga kechqurun" — soat parseWhen standarti bo'yicha 09:00,
  // kun bo'lagi aytilgan bo'lsa shu bo'lakning odatiy soati.
  { re: new RegExp(`(${DAY_ALT})(?:\\s+(${PART_ALT}))?`),
    dayOnly: true,
    use: (m, ctx) => {
      const p = partOf(m[2]);
      const h = p === 'am' ? 8 : p === 'noon' ? 12 : p === 'pm' ? 19 : 9;
      return { date: ctx.day, h, mi: 0 };
    } },
  // Faqat kun BO'LAGI aytilgan: "kechqurun eslat" → bugun 19:00. Ro'yxat qisqa va ataylab
  // faqat o'rin qo'shimchali shakllar: "kechki" yoki "tong" sifat bo'lib ham keladi
  // ("kechki ovqat") — ularni vaqt deb olsak, ovqat haqidagi gap eslatmaga aylanardi.
  { re: /\b(ertalab|tongda|tushda|kechqurun|kechasi|tunda|kunduzi)\b/,
    dayOnly: true,
    use: (m, ctx) => {
      const p = partOf(m[1]);
      return { date: ctx.day, h: p === 'am' ? 8 : p === 'noon' ? 12 : 19, mi: 0 };
    } },
];

const p2 = (n) => String(n).padStart(2, '0');

/**
 * Ovozda eshitilgan vaqtni "YYYY-MM-DD HH:MM" ga aylantiradi.
 *
 * `iso` HAR DOIM sana bilan qaytadi, faqat soat bilan emas — chunki `mac-actions.parseWhen`
 * sanasiz satrni qabul qilmaydi va ish jim yiqilardi. Kun aytilmagan bo'lsa BUGUN olinadi
 * (o'zidan "ertaga" deb taxmin qilmaydi: ilova o'tib ketgan vaqtni ko'rsa aniqlashtirib
 * so'raydi — yolg'on fakt aytishdan ko'ra bir savol arzon).
 *
 * @param {string} text
 * @param {{now?: Date}} [opts] — test uchun "hozir"ni qo'lda berish mumkin
 * @returns {{text: string, found: Array<{raw: string, iso: string}>}}
 */
function fixSpokenNumbers(text, opts = {}) {
  const now = opts.now instanceof Date ? opts.now : new Date();
  const src = clean(text);
  if (!src) return { text: '', found: [] };

  const hits = [];       // {start, end, iso}
  const taken = [];      // band bo'lgan oraliqlar — bitta joy ikki marta o'qilmasin

  const free = (a, b) => !taken.some(([x, y]) => a < y && b > x);

  for (const p of TIME_PATTERNS) {
    const re = new RegExp(p.re.source, 'g');
    let m;
    while ((m = re.exec(src))) {
      if (!m[0].trim()) { re.lastIndex++; continue; }
      const start = m.index, end = m.index + m[0].length;
      if (!free(start, end)) continue;
      const dayWord = m[1] || '';
      const off = DAY_OFF[dayWord] !== undefined ? DAY_OFF[dayWord] : 0;
      const base = new Date(now.getTime());
      base.setDate(base.getDate() + off);
      const got = p.use(m, { now, day: dayKey(base) });
      if (!got) continue;
      if (!(got.h >= 0 && got.h <= 23 && got.mi >= 0 && got.mi <= 59)) continue;
      taken.push([start, end]);
      hits.push({ start, end, raw: m[0].trim(), iso: `${got.date} ${p2(got.h)}:${p2(got.mi)}` });
    }
  }

  hits.sort((a, b) => a.start - b.start);
  let out = '';
  let pos = 0;
  for (const h of hits) {
    out += src.slice(pos, h.start) + h.iso;
    pos = h.end;
  }
  out += src.slice(pos);

  return { text: out.replace(/\s+/g, ' ').trim(), found: hits.map(h => ({ raw: h.raw, iso: h.iso })) };
}

// ---------------------------------------------------------------------------
// 4. Ovozda javob berish qoidalari (main.js prompt blokiga qo'shiladi)
// ---------------------------------------------------------------------------
// NEGA ALOHIDA RO'YXAT. Ekranda uzun javob — foyda; ovozda uzun javob — azob: egasi
// gapni bo'lolmaydi, qaytib o'qiy olmaydi, mashinada esa diqqati yo'lda. Hozirgi
// jarvisPromptBlock javob uslubini EKRAN uchun yozilgan. Bu qoidalar qo'lsiz rejimda
// ustiga qo'shiladi (docs/ULASH-carvoice.md).
const SPEAK_RULES = [
  'Qo‘lsiz rejimda javob 2 gapdan oshmasin — egasi yo‘lda, uzun gapni eslab qolmaydi.',
  'Fayl yo‘lini to‘liq o‘qima: faqat fayl nomini ayt («Hisobot.pdf», «Yuklamalar papkasida» emas, «Yuklamalarda»).',
  'Ro‘yxatni 3 tadan ko‘p sanama: nechta borligini ayt va eng muhim 2–3 tasini nomla.',
  'Raqamni yumaloqlab ayt: «qirq uch foiz» emas, «qariyb yarmi»; «2,7 gigabayt» emas, «uch gigabaytga yaqin».',
  'Bajarilmagan ishni bajardim dema — nima qilinganini va nima qolganini ayt.',
  'Ekran kerak bo‘lsa (tasdiq, parol, tanlov) «to‘xtaganingizda qilaman» deb ayt va ishni navbatda qoldir.',
  'Texnik atamani, kod bo‘lagini va URL’ni ovozda o‘qima — «havolani keyin ko‘rsataman» de.',
  'Ish uzoq ketsa jim turma: har muhim qadamda bitta qisqa jumla ayt («Premiere ochildi», «kesyapman»).',
  'Savol berishdan avval o‘yla: ovozda har savol egasining diqqatini yo‘ldan oladi — faqat chindan noaniq bo‘lsa so‘ra.',
  'Savol bersang bitta va yopiq bo‘lsin: «ha yoki yo‘q» bilan javob beradigan shaklda ayt.',
  'Xato bo‘lsa sababini bir jumlada ayt, texnik matnni o‘qimaslik kerak («ruxsat yo‘q» yetarli).',
  'Egasi «to‘xta» desa darhol gapirishni to‘xtat — gapni oxiriga yetkazma, javobni qaytarma.',
  'O‘zbekcha gapir va birinchi shaxsda: «ochdim», «topdim», «yubordim».',
  'Navbatni so‘rasa: nechta ish borligini va hozir qaysi biri ketayotganini ayt, hammasini sanama.',
  'Nomalum narsani taxmin qilib aytma — «bilmadim, tekshirmadim» deb ayt.',
];

module.exports = { parseControl, parseClaudeTask, SPEAK_RULES, fixSpokenNumbers, CONTROL, CLAUDE_VERBS };
