'use strict';

/*
  lib/handsfree.js — "Qo'lsiz" (mashina) rejimining SOF MANTIG'I.

  NEGA ALOHIDA FAYL: egasi mashina haydaganda ekranga qaramaydi, tugma bosmaydi,
  javobni O'QIMAYDI — faqat eshitadi. Shu rejimning qarorlari (nimani aytish, nimani
  navbatga qo'yish, nimani umuman bajarmaslik) Electron'ga, mikrofonga va macOS'ga
  bog'liq bo'lmasligi kerak — aks holda uni sinab bo'lmaydi. Bu konteyner Linux,
  Mac'da sinash imkoni yo'q (REJA-1.16 oxirgi band), shuning uchun butun mantiq shu
  faylda sof funksiya va callback'lar ko'rinishida turadi. Electron tomoni faqat
  ulaydi: qarang docs/ULASH-handsfree.md.

  ENG YOMON HOLAT — JIMLIK. Egasi ekranga qaramaganda "hech narsa bo'lmadi" degan
  holat eng xavfli: u ish bajarildi deb o'ylab ketadi. Shuning uchun quyidagi kodda
  har tarmoqda ovozli javob bor (xato ham, internet uzilishi ham, mikrofon uzilishi
  ham), va LOYIHA QOIDASI bo'yicha bajarilmagan ish hech qachon "bajardim" deb
  aytilmaydi — "bajarmadim" + sabab aytiladi.
*/

// ---------------------------------------------------------------------------
// 0. Umumiy yordamchilar
// ---------------------------------------------------------------------------

// STT (Gemini) o'zbekcha tutuq belgisini har xil yozadi: ʻ ʼ ‘ ’ ` ´. Regex'lar
// bitta ASCII apostrof bilan yozilgan, shuning uchun kirishda hammasini bir xil
// qilamiz — aks holda "yo'q" va "yo‘q" ikki xil so'z bo'lib qoladi va tasdiq
// so'zi tanilmay, xavfli ish "noaniq" deb qayta so'raladi (yoki aksincha).
// DIQQAT: backtick (`) bu ro'yxatda YO'Q. U ham tutuq o'rnida ishlatiladi, lekin
// markdown kod belgisi hamdir — uni apostrofga aylantirsak `reel.mp4` matni
// 'reel.mp4' bo'lib qolardi (birinchi yozilganda shu xato bor edi).
// parseConfirm backtickni o'zi alohida tozalaydi (confirmNorm).
const APOS = /[ʻʼ‘’′]/g;
function apos(s) { return String(s).replace(APOS, "'"); }

// Kirill → lotin: O'zbekistonda ruscha tasdiq ("да", "нет", "отмени") juda ko'p
// aytiladi va STT uni kirillda qaytaradi. lib/gemini.js da shunga o'xshash jadval
// bor, lekin bu modul mustaqil bo'lishi kerak (test Electron'siz yuguradi), shuning
// uchun bu yerda faqat tasdiq so'zlari uchun kerakli minimal jadval turadi.
const CYR = [
  ['ё', 'yo'], ['ж', 'j'], ['ц', 'ts'], ['ч', 'ch'], ['ш', 'sh'], ['щ', 'sh'],
  ['ю', 'yu'], ['я', 'ya'], ['ъ', ''], ['ь', ''], ['ы', 'i'], ['э', 'e'],
  ['а', 'a'], ['б', 'b'], ['в', 'v'], ['г', 'g'], ['д', 'd'], ['е', 'e'],
  ['з', 'z'], ['и', 'i'], ['й', 'y'], ['к', 'k'], ['л', 'l'], ['м', 'm'],
  ['н', 'n'], ['о', 'o'], ['п', 'p'], ['р', 'r'], ['с', 's'], ['т', 't'],
  ['у', 'u'], ['ф', 'f'], ['х', 'x'], ['ў', "o'"], ['ғ', "g'"], ['қ', 'q'], ['ҳ', 'h'],
];
function latin(s) {
  let out = String(s).toLowerCase();
  for (const [c, l] of CYR) out = out.split(c).join(l);
  return out;
}

// ---------------------------------------------------------------------------
// 1. sayNumbers — raqamni o'zbekcha o'qiladigan holga keltirish
// ---------------------------------------------------------------------------
/*
  NEGA ALOHIDA FUNKSIYA: ilovaning javoblari ekran uchun yozilgan — "163.3 GB",
  "87%", "09:00". TTS (Edge yoki macOS `say`) bularni o'zbekcha o'qimaydi:
  "GB" ni "ge be" deb, "09:00" ni "nol to'qqiz nol nol" deb o'qiydi va egasi
  mashinada hech narsa tushunmaydi. Shuning uchun matn TTS'ga ketishdan oldin
  raqamlar SO'ZGA aylantiriladi.
*/

const BIRLIK = ['nol', 'bir', 'ikki', 'uch', "to'rt", 'besh', 'olti', 'yetti', 'sakkiz', "to'qqiz"];
const ONLIK = { 10: "o'n", 20: 'yigirma', 30: "o'ttiz", 40: 'qirq', 50: 'ellik' };

// 0..59 — vaqt uchun yetarli (soat 12 gacha, daqiqa 59 gacha).
function sonSoz(n) {
  n = Math.floor(Number(n));
  if (!isFinite(n) || n < 0 || n > 59) return String(n);
  if (n < 10) return BIRLIK[n];
  const o = Math.floor(n / 10) * 10, b = n % 10;
  return b ? ONLIK[o] + ' ' + BIRLIK[b] : ONLIK[o];
}

// O'lchov birligi oldidagi son. NEGA kasr tashlanadi: ovozda "bir yuz oltmish uch
// nuqta uch gigabayt" — shovqin; egasiga "163 gigabayt" yetarli. Kasr PASTGA
// tashlanadi (Math.floor), chunki yuqoriga yumaloqlash bo'lmagan joyni bor deb
// aytish bo'ladi — bu yolg'on fakt. Kichik son (<10) da esa kasr ma'noli
// ("2.5 GB" va "2 GB" farqi katta), shuning uchun u saqlanadi.
function olchovSoni(raw) {
  const num = parseFloat(String(raw).replace(',', '.'));
  if (!isFinite(num)) return String(raw);
  if (num >= 10) return String(Math.floor(num));
  const but = Math.floor(num);
  const kasr = Math.round((num - but) * 10);
  return kasr ? `${but} nuqta ${kasr}` : String(but);
}

const OLCHOV = { gb: 'gigabayt', mb: 'megabayt', kb: 'kilobayt', tb: 'terabayt' };

// Kun qismi: "09:00" ni "to'qqiz nol nol" deb emas, odam gapiradigan shaklda
// ("ertalab to'qqizda") aytish uchun. Chegaralar o'zbekcha kundalik nutqqa qarab:
// 11:00 hali "ertalab", 12:00 esa "kunduzi".
function kunQismi(h) {
  if (h >= 5 && h <= 11) return 'ertalab';
  if (h >= 12 && h <= 16) return 'kunduzi';
  if (h >= 17 && h <= 20) return 'kechqurun';
  return 'tunda';
}

// `kel` — matnda soatdan keyin turgan kelishik qo'shimchasi (da/dan/ga/gacha).
// NEGA kerak: "09:00 da" ni oddiy almashtirsak "ertalab to'qqizda da" bo'lib
// qolardi — qo'shimcha ikki marta aytilardi.
function vaqtSoz(h, m, kel) {
  const qism = kunQismi(h);
  const h12 = (h % 12) || 12;            // 14 → 2, 00 → 12
  const soat = sonSoz(h12);
  const q = kel || 'da';
  if (m === 0) return `${qism} ${soat}${q}`;
  if (m === 30) return `${qism} ${soat} yarim${q}`;   // "ikki yarimda" — tabiiy shakl
  return `${qism} ${soat} ${sonSoz(m)}${q}`;
}

/** Matn ichidagi o'lchov, foiz va soatni ovozda o'qiladigan so'zga aylantiradi. */
function sayNumbers(text) {
  let s = String(text == null ? '' : text);

  // Soat: AYNAN ikki xonali daqiqa talab qilinadi. Nega: "16:9" (kadr nisbati)
  // soat deb o'qilsa "kunduzi to'rt to'qqizda" bo'lib ketadi — soxta fakt.
  s = s.replace(/\b([01]?\d|2[0-3]):([0-5]\d)[ \t]*(dan|gacha|ga|da)?\b/g,
    (_m, h, m, kel) => vaqtSoz(+h, +m, kel));

  // Hajm: 163.3 GB → 163 gigabayt
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*(GB|MB|KB|TB)\b/gi,
    (_m, num, unit) => `${olchovSoni(num)} ${OLCHOV[unit.toLowerCase()]}`);

  // Foiz: 87% → 87 foiz. ("%" belgisi TTS'da ba'zan umuman o'qilmaydi.)
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*%/g, (_m, num) => `${olchovSoni(num)} foiz`);

  return s;
}

// ---------------------------------------------------------------------------
// 2. shortenForSpeech — ekran uchun yozilgan javobni ovozga moslash
// ---------------------------------------------------------------------------
/*
  MUAMMO: hozirgi javoblar ekran uchun — markdown (`**`, `#`, `` ` ``), to'liq fayl
  yo'llari, 12 bandli ro'yxatlar, URL'lar. Mashinada bu o'qilganda egasi hech narsa
  tushunmaydi: TTS yulduzchalarni ham o'qiydi, "/Users/abdulloh/Desktop/montaj/" ni
  bo'g'inlab aytadi, 12 bandni eslab qolish mumkin emas.

  QANDAY XATO BO'LARDI: ilgari uzun javob oxirida "to'liq javobni ekranda ko'rsatdim"
  deyish mumkin edi — bu mashinada FOYDASIZ ko'rsatma (egasi ekranga qaramaydi va
  qaramasligi kerak). Shuning uchun o'rniga "Batafsilini keyin aytaman" deyiladi:
  ya'ni ma'lumot yo'qolmadi, lekin egasi yo'lga qaraydi.

  Natija: { text, cut, dropped }
    text    — ovozda o'qishga yaroqli matn
    cut     — so'z chegarasi oshgani uchun matn kesildimi
    dropped — ro'yxatdan tashlab ketilgan band soni ("yana N tasi bor" dagi N)
  Bo'sh yoki faqat belgi bo'lsa — null (ya'ni "o'qishga hech narsa yo'q"; chaqiruvchi
  o'zidan jumla to'qib qo'ymasin).
*/

// URL ro'yxati ataylab QISQA: ".ai" (Illustrator fayli) va ".me" kabi kengaytmalar
// fayl nomi bo'lib chiqishi mumkin, ularni "havola" deb atash yolg'on bo'ladi.
const TLD = 'com|uz|org|net|ru|io|gov|edu';

function stripMarkdown(s) {
  return String(s)
    // Kod bloki ovozda umuman o'qilmaydi — faqat shovqin.
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/^[ \t]{0,3}#{1,6}[ \t]*/gm, '')
    .replace(/^[ \t]*>[ \t]?/gm, '')
    .replace(/^[ \t]*[-*•][ \t]+/gm, '')
    .replace(/^[ \t]*\d{1,2}[.)][ \t]+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/[*#`]/g, '')
    // Ajratuvchi chiziq va yolg'iz turgan tire. DIQQAT: so'z ichidagi tire
    // ("reel-final") TEGILMAYDI — aks holda fayl nomi buziladi.
    .replace(/^[ \t]*[-–—]{2,}[ \t]*$/gm, '')
    .replace(/(^|\s)[-–—](\s)/g, '$1$2');
}

// Uzun ro'yxatni "eng muhim 3 tasi + yana N tasi bor" ko'rinishiga keltiradi.
function shortenList(s, maxItems) {
  // (a) Raqamli ro'yxat. Bandlar bir qatorda ham bo'lishi mumkin ("1. … 2. … 3. …"),
  //     shuning uchun qator bo'yicha emas, belgi bo'yicha qidiramiz.
  const re = /(^|[\s\n])(\d{1,2})[.)][ \t]+/gm;
  const hits = [];
  let m;
  while ((m = re.exec(s))) {
    hits.push({ n: +m[2], markerAt: m.index + m[1].length, textAt: m.index + m[0].length });
  }
  let ascending = hits.length > 1;
  for (let i = 1; i < hits.length; i++) if (hits[i].n !== hits[i - 1].n + 1) ascending = false;

  if (ascending && hits.length > maxItems) {
    const pre = s.slice(0, hits[0].markerAt).trim();
    const items = hits.map((h, i) =>
      s.slice(h.textAt, i + 1 < hits.length ? hits[i + 1].markerAt : s.length)
        .trim().replace(/[\s;,.]+$/, ''));
    const keep = items.slice(0, maxItems);
    const dropped = items.length - keep.length;
    let out = (pre ? pre + ' ' : '') + keep.join('; ') + '.';
    if (dropped) out += ` Yana ${dropped} tasi bor.`;
    return { text: out, dropped };
  }

  // (b) Belgili (bullet) ro'yxat — har band o'z qatorida.
  const lines = s.split('\n');
  const bullets = [];
  lines.forEach((l, i) => { if (/^[ \t]*[-*•][ \t]+\S/.test(l)) bullets.push(i); });
  if (bullets.length > maxItems) {
    const skip = new Set(bullets.slice(maxItems));
    const dropped = skip.size;
    const out = [];
    lines.forEach((l, i) => {
      if (skip.has(i)) {
        // "Yana N tasi bor" AYNAN tashlangan bandlarning o'rniga qo'yiladi, oxiriga
        // emas: ro'yxatdan keyin boshqa gap bo'lsa ma'no buzilmasin.
        if (i === bullets[maxItems]) out.push(`Yana ${dropped} tasi bor.`);
        return;
      }
      out.push(l);
    });
    return { text: out.join('\n'), dropped };
  }

  return { text: s, dropped: 0 };
}

function shortenForSpeech(text, opts) {
  const o = opts || {};
  const maxWords = o.maxWords || 45;
  const maxItems = o.maxItems || 3;
  if (text == null) return null;

  let s = apos(text).replace(/\r\n?/g, '\n');
  if (!s.trim()) return null;

  // 1. Markdown havola: [matn](url) → faqat matn. URL almashtirishdan OLDIN,
  //    aks holda qavs ichidagi manzil "havola" bo'lib matn ichida qolib ketadi.
  s = s.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1');

  // 2. URL → "havola". NEGA: manzilni ovozda o'qish mumkin emas (egasi yozib
  //    olmaydi ham) — "havola" deb atash aniq va halol.
  s = s.replace(/\bhttps?:\/\/\S+/gi, 'havola')
    .replace(/\bwww\.\S+/gi, 'havola')
    .replace(new RegExp(`\\b[\\w-]+\\.(?:${TLD})\\b(?:/\\S*)?`, 'gi'), 'havola');

  // 3. Fayl yo'li → faqat fayl nomi. URL'dan KEYIN, chunki URL ham "/" bilan
  //    to'la bo'ladi va bu qoida uni bo'lib tashlardi.
  //    Yo'l AYNAN gap boshida yoki bo'sh joydan keyin boshlanishi talab qilinadi:
  //    aks holda "ha/yo'q" va "24/7" kabi yozuvlar ham yo'l deb bo'lib tashlanardi.
  //    `~/` ham qamrab olinadi — ilgari u tushmay qolib "~hisobot.pdf" bo'lardi.
  s = s.replace(/(^|[\s("'[])((?:~)?\/(?:[^\s/]+\/)*)([^\s/]+)/g, '$1$3');

  // 4. Uzun ro'yxat → 3 ta + "yana N tasi bor"
  const lst = shortenList(s, maxItems);
  s = lst.text;
  const dropped = lst.dropped;

  // 5. Markdown belgilari
  s = stripMarkdown(s);

  // 6. Raqamlar o'zbekcha o'qiladigan holga
  s = sayNumbers(s);

  // 7. Qatorlarni jumlaga aylantirish. NEGA: ovozda qator bo'linishi eshitilmaydi —
  //    nuqta qo'yilmasa TTS ikki qatorni bitta uzun gap qilib o'qiydi.
  const rows = s.split('\n').map((x) => x.trim()).filter(Boolean);
  s = rows.map((l, i) => (i === rows.length - 1 || /[.!?,;:]$/.test(l) ? l : l + '.'))
    .join(' ').replace(/[ \t]+/g, ' ').trim();

  // 8. Faqat belgi qolgan bo'lsa — o'qishga hech narsa yo'q.
  if (!/[0-9A-Za-zЀ-ӿÀ-ɏ]/.test(s)) return null;

  // 9. So'z chegarasi
  const words = s.split(/\s+/);
  let cut = false;
  if (words.length > maxWords) {
    cut = true;
    let keep = words.slice(0, maxWords);
    // Jumla o'rtasida kesish ovozda juda yomon eshitiladi, shuning uchun oxirgi
    // tugagan jumlada to'xtaymiz — lekin matnning yarmidan ko'pini yo'qotmasak.
    let endAt = -1;
    for (let i = keep.length - 1; i >= Math.floor(maxWords * 0.55); i--) {
      if (/[.!?]$/.test(keep[i])) { endAt = i; break; }
    }
    if (endAt >= 0) keep = keep.slice(0, endAt + 1);
    s = keep.join(' ').replace(/[,;:\-–—]+$/, '');
    if (!/[.!?]$/.test(s)) s += '.';
    // "To'liq javobni ekranda ko'rsatdim" DEYILMAYDI: egasi ekranga qaramaydi.
    s += ' Batafsilini keyin aytaman.';
  }

  return { text: s, cut, dropped };
}

// ---------------------------------------------------------------------------
// 3. parseConfirm — ovozli tasdiq
// ---------------------------------------------------------------------------
/*
  Qo'lsiz rejimda tasdiq ekranda so'ralmaydi (egasi tugma bosmaydi), faqat ovozda.
  Shuning uchun haqiqiy gaplashuv shakllari kerak: "ha bo'ladi", "mayli", "qani",
  "davom et", "yo'q kerak emas", "to'xta", "bekor qil", "keyin", ruscha "da"/"net".

  ENG MUHIM TUZOQ: "yo'q" so'zi "yo'q qil" (= o'chir, bajar!) ichida ham bor.
  Agar oddiy /yo'q/ qidirilsa, egasi "ha, yo'q qil" deganda ilova "no" deb tushunib
  ishni bajarmaydi; yoki aksincha "yo'q qil" ni "no" deb o'qib, keyin boshqa yo'l
  bilan baribir bajarib qo'yishi mumkin. Shuning uchun:
    - "yo'q qil / yo'q qilib tashla" (inkor emas, BUYRUQ) → 'no' EMAS; o'zi yolg'iz
      bo'lsa noaniq (null) — xavfli ish taxmin bilan bajarilmaydi;
    - "yo'q qilma" (inkor) → 'no'.

  Noaniq bo'lsa HAR DOIM null: ilova qayta so'raydi. Xavfli ishda taxmin qilish —
  qaytarib bo'lmaydigan xato (o'chirilgan fayl, yuborilgan xabar).
*/

// Tasdiq so'zini qidirish uchun matnni eng sodda holga keltiramiz.
// NEGA APOSTROF BUTUNLAY OLIB TASHLANADI: STT bir xil so'zni "yo'q", "yo‘q",
// "yoq", "yo`q" deb yozishi mumkin. Agar regex'da apostrof turса, "yoq" deb
// yozilgan inkor TANILMASDAN null qaytardi — ya'ni ilova qayta so'rab egasini
// bezor qilardi. Shuning uchun pastdagi barcha naqshlar apostrofsiz yozilgan
// ("yoq", "toxta", "qoy", "xop") va matn ham shu holga keltiriladi.
function confirmNorm(said) {
  let t = latin(apos(said == null ? '' : said)).toLowerCase();
  t = t.replace(/['`´]/g, '');                      // tutuq belgisi butunlay tushadi
  t = t.replace(/[^a-z0-9\s]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t;
}

// "yo'q qil" — bu INKOR EMAS, buyruq ("o'chir"). Uni inkor deb hisoblamaslik
// uchun matndan vaqtincha olib tashlaymiz. Inkorli shakli "yo'q qilma" esa
// lookahead bilan chetlab o'tiladi va matnda qoladi — ya'ni 'no' bo'ladi.
const YOQ_QIL = /\byoq qil(ib|ing|inglar|aver|a ber)?\b(?!\s*ma)/g;

const CANCEL = [
  /\bbekor\b/, /\btoxta(t|ng|ting|tin)?\b/, /\bstop\b/, /\botmen(a|i|it)\b/,
  /\bqoy(aver|avergin|ing)?\b/, /\bhozir shart emas\b/,
  /\bperestan\b/, /\bhvatit\b/,
];
const LATER = [
  /\bkeyin(roq|chalik)?\b/, /\bhozir emas\b/, /\bbosh vaqtda\b/, /\bpotom\b/,
  /\bpozje\b/, /\btoxtaganimda\b/, /\byetib borgach\b/, /\byoldan keyin\b/,
];
const NO = [
  /\byoq\b/, /\bkerak emas\b/, /\bkerakmas\b/, /\bshart emas\b/, /\bqilma\b/,
  /\bbajarma\b/, /\byozma\b/, /\byuborma\b/, /\bochirma\b/, /\bochma\b/,
  /\btegma\b/, /\bqoshma\b/, /\bxohlamayman\b/, /\bistamayman\b/,
  /\bnet\b/, /\bne nado\b/, /\bne nujno\b/, /\bnelzya\b/,
];
const YES = [
  /\bha\b/, /\baha\b/, /\bhaa\b/, /\bboladi\b/, /\bmayli\b/, /\bqani\b/,
  /\bdavom et(ing|aver)?\b/, /\bdavom\b/, /\bxop\b/, /\bhop\b/, /\balbatta\b/,
  /\btogri\b/, /\broziman\b/, /\btasdiqlayman\b/, /\bbajar(ing|aver)?\b/,
  /\bqil(ing|aver|avergin|a ber)?\b/, /\byaxshi\b/, /\bok\b/, /\bokey\b/, /\byes\b/,
  /\bda\b/, /\bdavay\b/, /\bladno\b/, /\bxorosho\b/, /\bhorosho\b/, /\bkonechno\b/,
  /\bzor\b/, /\bbopti\b/, /\bbopdi\b/, /\bbosladik\b/,
];

function anyMatch(list, t) { return list.some((re) => re.test(t)); }

function parseConfirm(said) {
  const raw = confirmNorm(said);
  if (!raw) return null;

  // "yo'q qil" ni inkor deb o'qimaslik uchun chetlab o'tamiz; agar gapda shundan
  // boshqa aniq javob bo'lmasa — null (pastda).
  const hadDestroy = YOQ_QIL.test(raw);
  YOQ_QIL.lastIndex = 0;
  const t = raw.replace(YOQ_QIL, ' ').replace(/\s+/g, ' ').trim();

  const cancel = anyMatch(CANCEL, t);
  const later = anyMatch(LATER, t);
  const no = anyMatch(NO, t);
  const yes = anyMatch(YES, t);

  // Tartib SABABI: "to'xta" va "bekor" eng kuchli — ular bilan birga "ha" kelsa
  // ham ("ha, bekor qil") xavfsiz tomoni tanlanadi. Keyin "keyin" (ish yo'qolmaydi,
  // faqat kechiktiriladi). Keyin inkor. Tasdiq — eng oxirida.
  if (cancel) return 'cancel';
  if (later) return 'later';
  // Ikki tomon ham bor ("ha yo'q bilmadim") — taxmin qilmaymiz.
  if (no && yes) return null;
  if (no) return 'no';
  if (yes) return 'yes';
  // Faqat "yo'q qil" aytilgan: bu "ha" ham, "yo'q" ham bo'lishi mumkin
  // ("yo'q qil" = bajar / "yo'q" = rad). Qayta so'raladi.
  if (hadDestroy) return null;
  return null;
}

// ---------------------------------------------------------------------------
// 4. needsScreen — qaysi vosita ekranni talab qiladi
// ---------------------------------------------------------------------------
/*
  lib/mac-actions.js dagi TOOLS (79 ta) ro'yxatidan ekranga bog'liq bo'lganlari.
  NEGA kerak: qo'lsiz rejimda bunday vositani bajarish ikki xil zarar beradi —
    (1) natijasi ovozda ma'nosiz (skrinshot, koordinata, "ekranda nima bor");
    (2) bosish/yozish egasining nazoratini talab qiladi, u esa yo'lga qarab turadi —
        noto'g'ri bosilgan tugmani ko'rib ham to'g'rilay olmaydi.
  Shuning uchun ilova uni BAJARMAYDI: "buni keyin, to'xtaganingizda qilaman" deb
  navbatga qo'yadi (lib/queue.js).

  Ro'yxatga KIRMAGANLAR ataylab: system_status, calendar_events, reminders_list,
  notes_search, search_files, clipboard_get, check_permissions, user_busy,
  say_progress, focus_app (1.15.0 dan beri fonda ochadi), adobe_status va boshqa
  o'qish vositalari — ularning natijasi ovozda to'liq ma'noli.
*/
const SCREEN_TOOLS = new Set([
  // Ekranni ko'rish/o'qish — natijasi rasm yoki koordinata, ovozda foydasi yo'q
  'see_screen', 'take_screenshot', 'read_window', 'read_text_on_screen', 'find_on_screen',
  // Sichqoncha/klaviatura bilan boshqarish — nazoratsiz qilinmaydi
  'click', 'press_keys', 'scroll', 'menu_click', 'type_text',
  // Brauzer ichida bosish/yozish — xuddi shu sabab
  'click_web', 'fill_web', 'scroll_web', 'enable_browser_js', 'run_web_js',
  // Ekranning o'zini o'zgartiradi — qaramaydigan odamga ma'nosiz
  'arrange_windows', 'set_appearance', 'set_brightness', 'reveal_in_finder',
  // Ruxsat oynalari: egasi System Settings'da o'zi bosishi kerak
  'request_screen_permission', 'open_permission_settings',
  // Premiere/AE: GUI loyihasini o'zgartiradi, ochilishi 1-2 daqiqa va natijani
  // faqat ko'rib tekshirish mumkin
  'adobe_open', 'adobe_open_project', 'adobe_do', 'adobe_script', 'premiere_cut',
  // 1.19.0: tortish va oynani boshqarish — egasining ekraniga ta'sir qiladi, qarab
  // turmagan odam natijani tuzata olmaydi. `menu_list` O'QISH, shuning uchun ro'yxatda YO'Q;
  // `wait_for` ham o'qish (ekranni kutadi, hech narsa bosmaydi) — mashinada foydali.
  'drag', 'window_control', 'quick_look',
  // 1.22.0: ekranning o'zini o'zgartiradi yoki egasining FOKUSIDAGI maydoniga yozadi —
  // qarab turmagan odam natijani ko'rmaydi va tuzata olmaydi. `printers`, `net_info`,
  // `find_dupes`, `memory_find` kabi O'QISH vositalari ataylab ro'yxatda YO'Q.
  'set_wallpaper', 'display_setting', 'spaces_action', 'read_selection', 'replace_selection',
]);

/**
 * @param {string} toolName
 * @returns {boolean} ekran (yoki egasining qo'li) kerakmi
 */
function needsScreen(toolName) {
  if (typeof toolName !== 'string') return false;
  // Noma'lum nom uchun `false`: bu 1.16 dan oldingi xulq (vosita bajariladi).
  // `true` qaytarsak yangi qo'shilgan har vosita jimgina bloklanib qolardi va
  // sababi ko'rinmasdi — bu ancha yomon xato.
  return SCREEN_TOOLS.has(toolName.trim());
}

// ---------------------------------------------------------------------------
// 5. micPreset — mashina/jim xona/ofis uchun mikrofon chegaralari
// ---------------------------------------------------------------------------
/*
  renderer/speech.js (SpeechGate) uch narsani ishlatadi:
    minLoud   — mutlaq quyi chegara (rms),
    noiseMult — xona shovqinidan necha baravar baland bo'lsin,
    agc       — getUserMedia'ning autoGainControl'i.
  renderer/app.js dagi MIC_SENS hozir uchta daraja beradi:
    sensitive {0.004, 1.9, agc:true} · normal {0.008, 2.4, true} · strict {0.022, 3.6, false}
    (1.16.2 da pasaytirildi: egasi baqirmasligi uchun).

  MASHINA NEGA ALOHIDA: dvigatel va yo'l shovqini DOIMIY va past chastotali —
  SpeechGate uning darajasini o'rganib oladi (noise floor), lekin radio YOKI
  yo'lovchi gapirsa u "odam ovozi" tekshiruvlaridan (band ≥ 0.45, zcr 300..6000)
  BEMALOL o'tadi. Ya'ni radioni shovqin deb ajratib bo'lmaydi — faqat BALANDLIK
  bo'yicha ajratish qoladi: mikrofon egasining og'ziga yaqin, radio karnayi ~1 metr
  uzoqda, bu esa ancha katta farq beradi. Qo'shimcha: mashinada odam tabiiy ravishda
  balandroq gapiradi (Lombard effekti), shuning uchun qattiq chegara uning o'z
  ovoziga to'sqinlik qilmaydi.
*/
const PRESETS = {
  car: {
    // 1.16.2: 0.045 edi — egasi "baqirishga to'g'ri kelyapti" dedi. 0.045 radio uchun
    // hisoblangan, lekin egasining ovozini ham to'sib qo'ygan. Endi strict bilan bir
    // darajada (0.022): radioni baribir noiseMult (shovqin ustidan 4 barobar) ajratadi.
    // renderer/app.js dagi MIC_SENS.car bilan AYNAN BIR XIL bo'lishi kerak.
    minLoud: 0.022,
    // Doimiy shovqin ustidan 4 barobar (avval 5 edi — chegara bilan birga pasaytirildi).
    noiseMult: 4,
    // AGC O'CHIQ. Egasi jim turgan paytda avto-kuchaytirish radio ovozini uning
    // ovozi darajasiga ko'taradi — ya'ni aynan ajratmoqchi bo'lgan farqni yo'q
    // qiladi. strict rejimda ham shu sababdan o'chirilgan.
    agc: false,
    // 3 kadr (~0.3 s). Yo'l chuquri, eshik taqillashi, "tiq" ovozlar 1-2 kadr
    // beradi va 2 kadrlik standart ostonadan o'tib ketadi.
    onsetFrames: 3,
    // 700 → 900 ms. Mashinada egasi uzilib gapiradi (yo'lga qaraydi), 700 ms
    // jimlik gapini yarmida kesib tashlardi.
    hangMs: 900,
    // Boshlang'ich shovqin tagi yuqoriroq (0.006 → 0.012): yurib turgan mashinada
    // birinchi sekundlarda floor hali o'rganilmagan bo'ladi va gate shovqinga
    // ochilib ketishi mumkin.
    floor: 0.012,
    // YUMSHOQ YO'L YO'Q (1.16.8). SpeechGate'ning "sal yetmadi — o'zi ochilsin"
    // yo'li (allowSoft) jim xona uchun: mashinada past ovoz ko'pincha RADIO yoki
    // yo'lovchi bo'ladi. renderer/app.js dagi MIC_SENS.car `soft: false` bilan
    // bir xil bo'lishi uchun shu yerda ham ochiq yozilgan.
    soft: false,
  },
  quiet: {
    // Jim xona: sezgir. Egasi shivirlab aytsa ham eshitilsin.
    // 1.16.2: 0.010 → 0.005 (renderer MIC_SENS.sensitive bilan bir qatorda).
    minLoud: 0.005, noiseMult: 2.0, agc: true, onsetFrames: 2, hangMs: 800, floor: 0.005, soft: true,
  },
  office: {
    // Yonida odamlar gapiradi: chegara o'rtadan yuqori, AGC o'chiq (yondagi ovozni
    // ko'tarmasligi uchun), lekin mashinachalik qattiq emas — bu yerda doimiy
    // past chastotali shovqin yo'q.
    // 1.16.2: 0.020 → 0.016 (egasi baqirmasin).
    minLoud: 0.016, noiseMult: 3.2, agc: false, onsetFrames: 2, hangMs: 800, floor: 0.008, soft: false,
  },
};

/**
 * @param {'car'|'quiet'|'office'} mode
 * @returns {{mode:string,minLoud:number,noiseMult:number,agc:boolean,onsetFrames:number,hangMs:number,floor:number,soft:boolean}}
 */
function micPreset(mode) {
  const key = typeof mode === 'string' ? mode.trim().toLowerCase() : '';
  // Noma'lum qiymat uchun 'office' — o'rta variant. `mode` maydoni qaytariladi,
  // shuning uchun chaqiruvchi AYNAN qaysi sozlama qo'llanganini ko'radi va
  // "mashina rejimi yoqildi" degan yolg'on holat yuzaga kelmaydi.
  const p = PRESETS[key] || PRESETS.office;
  return Object.assign({ mode: PRESETS[key] ? key : 'office' }, p);
}

// ---------------------------------------------------------------------------
// 6. CarMode — qo'lsiz rejim holat mashinasi
// ---------------------------------------------------------------------------
/*
  Holatlar: off | listening | working | confirming | speaking
  Tashqi dunyo bilan FAQAT callback orqali gaplashadi:
    onSay(text)        — ovozda aytish (TTS)
    onEnqueue(task)    — navbatga qo'yish (lib/queue.js)
    onRun(task)        — hoziroq bajarishga yuborish
    onAsk({question})  — tasdiq savolini egasiga yetkazish (ovozda)
    onLog(level, msg)  — jurnal
  Shu sababli Electron, mikrofon va macOS kerak emas — butun xulq test bilan
  tekshiriladi.

  Vaqt ham tashqaridan beriladi (clock / setTimer / clearTimer): 20 soniyalik
  tasdiq chegarasini testda 20 soniya kutib o'tirmaslik uchun.
*/

function echoKey(t) {
  return latin(apos(t)).replace(/[^a-z0-9']+/g, ' ').replace(/\s+/g, ' ').trim();
}

class CarMode {
  constructor(opts) {
    const o = opts || {};
    this._cb = {
      onSay: o.onSay, onEnqueue: o.onEnqueue, onRun: o.onRun,
      onAsk: o.onAsk, onLog: o.onLog,
    };
    this.clock = o.clock || Date.now;
    this._setTimer = o.setTimer || setTimeout;
    this._clearTimer = o.clearTimer || clearTimeout;
    // Mashina shovqinida mikrofon aks-sadoni (karnaydan qaytgan o'z ovozini)
    // ikkinchi buyruq deb eshitib qoladi — 3 soniya ichidagi aynan bir xil gap
    // tashlanadi.
    this.echoMs = o.echoMs == null ? 3000 : o.echoMs;
    // Xavfli ishda javob kelmasa 20 soniyadan keyin BAJARILMAYDI. main.js dagi
    // ekranli tasdiq 60 soniya kutadi, lekin u yerda karta ekranda turadi; ovozda
    // 60 soniya kutish — egasi savolni butunlay esdan chiqaradi.
    this.confirmMs = o.confirmMs == null ? 20000 : o.confirmMs;
    this.maxWords = o.maxWords || 45;

    this.state = 'off';
    this.online = true;
    this.micOk = true;
    this.current = null;       // hozir bajarilayotgan vazifa id
    this.tasks = new Map();    // id → {id, text, at}
    this.held = [];            // internet yo'qligi sababli saqlangan vazifalar
    this.queued = 0;
    this._seq = 0;
    this._last = null;         // aks-sado tekshiruvi uchun
    this._confirm = null;      // {q, resolve, tries, timer}
  }

  // --- ichki yordamchilar ---

  _log(level, msg) {
    if (!this._cb.onLog) return;
    try { this._cb.onLog(level, msg); } catch (_) { /* jurnal yiqilsa ish to'xtamasin */ }
  }

  _fire(name, arg) {
    const fn = this._cb[name];
    if (!fn) return undefined;
    // Callback'dagi xato butun holat mashinasini yiqitmasligi kerak: yiqilsa
    // ilova JIM qoladi, bu esa qo'lsiz rejimda eng yomon holat.
    try { return fn(arg); } catch (e) { this._log('warn', `${name}: ${e && e.message}`); return undefined; }
  }

  /** Holatni o'zgartirmasdan ovozda aytish (ogohlantirish, qabul qildim). */
  _voice(text) {
    if (!text) return null;
    this._fire('onSay', text);
    return text;
  }

  /** Javobni aytish: holat `speaking` bo'ladi va tugagach `listening` ga qaytadi. */
  _speak(text) {
    if (!text) return null;
    // `off` (mikrofon uzilgan, to'xtatilgan) holatda `speaking` ga o'tmaymiz —
    // gapiramiz, lekin "tinglayapman" degan yolg'on holatga qaytmaymiz.
    if (this.state === 'off' || this.state === 'confirming') { this._voice(text); return text; }
    this.state = 'speaking';
    const done = () => { if (this.state === 'speaking') this.state = 'listening'; };
    const r = this._fire('onSay', text);
    if (r && typeof r.then === 'function') r.then(done, done); else done();
    return text;
  }

  _enqueue(task, sayText) {
    this.queued++;
    this._fire('onEnqueue', task);
    if (sayText) this._voice(sayText);
  }

  // --- hodisalar ---

  /** Rejimni yoqish. `heard` dan oldin chaqirilishi shart (standart holat `off`). */
  start(opts) {
    const o = opts || {};
    if (typeof o.online === 'boolean') this.online = o.online;
    this.micOk = true;
    this.state = 'listening';
    this._last = null;
    this._log('info', "qo'lsiz rejim yoqildi");
    // Ilova o'zidan birinchi gapirmaydi (CLAUDE.md, 8-qoida), shuning uchun
    // standart holda jim yoqiladi; aytish kerak bo'lsa chaqiruvchi so'raydi.
    if (o.say) this._voice(typeof o.say === 'string' ? o.say : "Qo'lsiz rejim yoqildi, eshitaman.");
    return this.status();
  }

  /** Egasi bir gap aytdi. */
  heard(text) {
    const t = String(text == null ? '' : text).trim();
    if (!t) return { ok: false, why: 'bosh' };
    if (this.state === 'off') {
      this._log('info', "qo'lsiz rejim o'chiq — buyruq olinmadi");
      return { ok: false, why: 'off' };
    }

    const key = echoKey(t);
    const now = this.clock();
    if (this._last && this._last.key === key && now - this._last.at < this.echoMs) {
      // Vaqtni YANGILAYMIZ: ketma-ket kelayotgan aks-sadolar (2 s + 2 s) birinchi
      // vaqtga qarab hisoblansa, uchinchisi chegaradan chiqib o'tib ketardi.
      this._last.at = now;
      this._log('info', `aks-sado tashlandi: ${t}`);
      return { ok: false, why: 'echo' };
    }
    this._last = { key, at: now };

    const task = { id: 'h' + (++this._seq), text: t, at: now };
    this.tasks.set(task.id, task);

    if (!this.online) {
      // Ish YO'QOLMAYDI — navbatda saqlanadi, internet qaytganda bajariladi.
      this.held.push(task);
      this._enqueue(task, "Internet yo'q, saqlab qo'ydim.");
      return { ok: true, why: 'offline', id: task.id, queued: true };
    }

    if (this.state !== 'listening') {
      // ASOSIY TALAB: band bo'lsa ham RAD ETILMAYDI. Egasi birinchi buyruq
      // tugashini kutib o'tirmasligi kerak — aytadi va ketadi.
      this._enqueue(task, "Qabul qildim, navbatga qo'ydim.");
      return { ok: true, why: 'busy', id: task.id, queued: true };
    }

    this.state = 'working';
    this.current = task.id;
    this._fire('onRun', task);
    return { ok: true, id: task.id, queued: false };
  }

  /** Navbat vazifani haqiqatan boshladi. */
  taskStarted(id) {
    if (this.state === 'off') return this.status();
    if (id != null && !this.tasks.has(id)) this.tasks.set(id, { id, text: '', at: this.clock() });
    this.current = id == null ? this.current : id;
    if (this.state !== 'confirming') this.state = 'working';
    this._log('info', `boshlandi ${this.current}`);
    return this.status();
  }

  /** Vazifa bajarildi — natija ovozda aytiladi (qisqartirilgan holda). */
  taskDone(id, result) {
    const task = this.tasks.get(id);
    this.tasks.delete(id);
    this.held = this.held.filter((h) => h.id !== id);
    if (this.current === id) this.current = null;

    const raw = typeof result === 'string'
      ? result
      : (result && (result.text || result.summary || result.answer)) || '';
    const short = shortenForSpeech(raw, { maxWords: this.maxWords });
    // Natija matni bo'sh bo'lsa "bajardim" deb aytmaymiz — nima qilinganini
    // bilmaymiz; "Tayyor" faqat vazifa tugaganini bildiradi.
    const text = short ? short.text : 'Tayyor.';
    this._log('info', `bajarildi ${id}${task ? ' — ' + task.text : ''}`);
    this._speak(text);
    return { said: text, short };
  }

  /** Vazifa yiqildi. "Bajardim" DEYILMAYDI — sabab aytiladi. */
  taskFailed(id, err) {
    this.tasks.delete(id);
    this.held = this.held.filter((h) => h.id !== id);
    if (this.current === id) this.current = null;
    const whyRaw = (err && err.message) || String(err == null ? '' : err).trim();
    const short = whyRaw ? shortenForSpeech(whyRaw, { maxWords: 20 }) : null;
    const why = short ? short.text : "sababi noma'lum";
    const text = `Bajarmadim. ${why}`;
    this._log('warn', `yiqildi ${id}: ${whyRaw || '?'}`);
    this._speak(text);
    return { said: text };
  }

  /**
   * Xavfli ish uchun ovozli tasdiq so'raydi.
   * @returns {Promise<{ok:boolean, answer:string}>} 20 soniyada javob kelmasa
   *          {ok:false, answer:'timeout'} — ya'ni ish BAJARILMAYDI.
   */
  confirmNeeded(question) {
    const q = String(question == null ? '' : question).trim() || 'Davom etaymi?';
    if (this.state === 'off') {
      this._log('warn', "qo'lsiz rejim o'chiq — tasdiq so'ralmadi, ish bajarilmadi");
      return Promise.resolve({ ok: false, answer: 'off' });
    }
    if (this._confirm) {
      // Bir vaqtda ikki savol ovozda aralashib ketadi va egasi qaysi biriga
      // javob berganini bilmaydi — ikkinchisi bajarilmaydi.
      this._log('warn', 'allaqachon tasdiq kutilyapti — ikkinchi savol rad etildi');
      return Promise.resolve({ ok: false, answer: 'band' });
    }
    this.state = 'confirming';
    return new Promise((resolve) => {
      this._confirm = { q, resolve, tries: 0, timer: null };
      this._ask();
    });
  }

  _ask() {
    const c = this._confirm;
    if (!c) return;
    if (c.timer) this._clearTimer(c.timer);
    c.timer = this._setTimer(() => this._confirmTimeout(), this.confirmMs);
    this._fire('onAsk', { question: c.q, tries: c.tries });
  }

  _confirmTimeout() {
    const c = this._confirm;
    if (!c) return;
    this._confirm = null;
    if (c.timer) this._clearTimer(c.timer);
    this.state = this.state === 'off' ? 'off' : 'listening';
    this._log('warn', 'tasdiq javobi kelmadi — xavfli ish BAJARILMADI');
    // Jim qolish mumkin emas: egasi ekranga qaramaydi, "bajarildi" deb o'ylab ketadi.
    this._speak('Javob kelmadi, bajarmadim.');
    c.resolve({ ok: false, answer: 'timeout' });
    return { ok: false, answer: 'timeout' };
  }

  /** Egasining tasdiq javobi. */
  confirmAnswer(said) {
    const c = this._confirm;
    if (!c) {
      this._log('info', "tasdiq so'ralmagan — javob e'tiborsiz qoldirildi");
      return { ok: false, answer: 'kutilmagan' };
    }
    const a = parseConfirm(said);

    if (a === null) {
      c.tries++;
      if (c.tries > 2) {
        // Uch marta tushunmadik. Taxmin qilish xavfli ishda qaytarib bo'lmaydigan
        // xato, shuning uchun bajarmaymiz.
        this._log('warn', "tasdiq javobi tushunilmadi (3 marta) — bajarilmadi");
        return this._confirmTimeout();
      }
      this._voice('Tushunmadim. ' + c.q);
      this._ask();
      return { ok: false, answer: null, again: true };
    }

    this._confirm = null;
    if (c.timer) this._clearTimer(c.timer);
    if (this.state === 'confirming') this.state = 'listening';

    if (a === 'yes') {
      this._log('info', 'tasdiqlandi');
      c.resolve({ ok: true, answer: 'yes' });
      return { ok: true, answer: 'yes' };
    }
    if (a === 'later') {
      // Kechiktirildi — ish YO'QOLMAYDI, to'xtaganda qilinadi.
      const task = { id: 'c' + (++this._seq), text: c.q, kind: 'confirm', at: this.clock() };
      this._enqueue(task, "Mayli, buni keyin, to'xtaganingizda qilaman.");
      c.resolve({ ok: false, answer: 'later', task });
      return { ok: false, answer: 'later', task };
    }
    if (a === 'cancel') {
      this._speak('Bekor qildim.');
      c.resolve({ ok: false, answer: 'cancel' });
      return { ok: false, answer: 'cancel' };
    }
    this._speak('Bajarmadim.');
    c.resolve({ ok: false, answer: 'no' });
    return { ok: false, answer: 'no' };
  }

  /** Internet uzildi. */
  networkLost() {
    this.online = false;
    // Ish BEKOR QILINMAYDI: bajarilayotgan vazifa navbatga qaytariladi.
    const cur = this.current && this.tasks.get(this.current);
    if (cur && !this.held.some((h) => h.id === cur.id)) {
      this.held.push(cur);
      this.queued++;
      this._fire('onEnqueue', cur);
    }
    this.current = null;
    if (this.state === 'working' || this.state === 'speaking') this.state = 'listening';
    this._log('warn', `internet uzildi (saqlangan: ${this.held.length})`);
    this._voice("Internet yo'q, saqlab qo'ydim.");
    return { held: this.held.length };
  }

  /** Internet qaytdi — saqlangan ish davom etadi. */
  networkBack() {
    this.online = true;
    this._log('info', `internet qaytdi (saqlangan: ${this.held.length})`);
    const list = this.held.slice();
    this.held = [];
    if (!list.length) {
      this._voice('Internet qaytdi.');
      return { resumed: 0 };
    }
    this._voice("Internet qaytdi, davom etyapman.");
    if (this.state === 'off') return { resumed: 0, queued: list.length };
    // Birinchisini hoziroq boshlaymiz; qolganlari navbatda (ular networkLost
    // paytida onEnqueue bilan allaqachon navbatga berilgan) — bir vaqtda ikki
    // ishni boshlash navbat mantig'ini buzadi.
    const first = list[0];
    this.state = 'working';
    this.current = first.id;
    this._fire('onRun', first);
    return { resumed: 1, queued: list.length - 1 };
  }

  /** Mikrofon uzildi (quloqchin chiqdi, qurilma o'chdi). */
  micLost() {
    const was = this.state;
    this.micOk = false;
    // Eshitmasak "tinglayapman" deb turish yolg'on bo'ladi.
    this.state = 'off';
    this._log('warn', `mikrofon uzildi (holat ${was})`);
    // JIM QOLMAYDI: egasi ekranga qaramaydi, jim qolgan ilovani "ishlayapti" deb
    // o'ylaydi va yo'l bo'yi gapirib ketadi.
    this._voice('Mikrofon uzildi, eshitmayapman.');
    return { state: this.state, micOk: false };
  }

  /** Hammasini to'xtatish. */
  stop(opts) {
    const o = opts || {};
    if (this._confirm) {
      const c = this._confirm;
      this._confirm = null;
      if (c.timer) this._clearTimer(c.timer);
      // Kutib turgan xavfli ish bajarilmaydi.
      c.resolve({ ok: false, answer: 'stopped' });
    }
    this.state = 'off';
    this.current = null;
    this.tasks.clear();
    this.held = [];
    this.queued = 0;
    this._last = null;
    this._log('info', "qo'lsiz rejim to'xtatildi");
    if (!o.silent) this._voice("To'xtatdim.");
    return { state: 'off' };
  }

  status() {
    return {
      state: this.state,
      online: this.online,
      micOk: this.micOk,
      current: this.current,
      queued: this.queued,
      held: this.held.length,
      waitingConfirm: !!this._confirm,
    };
  }
}

module.exports = { CarMode, shortenForSpeech, parseConfirm, needsScreen, micPreset };

// Shartnomadagi interfeys yuqoridagi beshta nom (REJA-1.16). Pastdagi yozuvlar
// shartnomaga kirmaydi va ilova kodida ISHLATILMAYDI — faqat test raqam/vaqt
// o'girishni va vosita ro'yxatini to'g'ridan-to'g'ri tekshirishi uchun, shu sabab
// "_" bilan boshlanadi.
module.exports._sayNumbers = sayNumbers;
module.exports._sonSoz = sonSoz;
module.exports._screenTools = SCREEN_TOOLS;
