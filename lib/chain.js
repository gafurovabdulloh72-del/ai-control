// KETMA-KET VAZIFA (1.20.0) — bitta gapda bir nechta ish.
//
// Egasi: "Ketma-ket vazifa buyurish imkoniyatini ham qo'sh. Ya'ni Claude'ga Google orqali
// kirib, AI control bo'limiga kirib, uni yana qaytadan tizimlagin — yoki boshqa chatga
// kirib mana bu dizaynni to'g'rila."
//
// Ilgari butun gap BITTA vazifa bo'lib ijrochiga ketardi: model birinchi ishni qilib,
// ikkinchisini unutardi yoki hammasini bitta urinishda aralashtirib yuborardi. Endi gap
// qadamlarga bo'linadi va NAVBATga tartibi bilan tushadi (bir vaqtda bitta ish —
// bo'lim 6.13: ikki ish bir vaqtda Mac'ni boshqarsa fokus talashadi).
//
// Bo'lish FAQAT lokal va sinxron (regex): tarmoq ham, model ham kerak emas, shuning uchun
// qo'lsiz rejimda va internetsiz ham ishlaydi.
//
// NIMANI BO'LMAYDI (eng muhim qism — yolg'on bo'lish gapni buzadi):
//   1. Qo'shtirnoq/qavs ichidagi matn — xabarning O'ZI ("«ertaga kelaman, keyin aytaman»
//      deb yoz" → bitta ish).
//   2. "deb yoz/ayt/yubor" dan OLDINGI matn — u ham xabar tanasi.
//   3. Shart-converb: "tugagandan keyin", "bo'lgach", "ochilguncha" — bu BITTA ishning
//      sharti, bo'linsa "eksport tugagandan" degan ma'nosiz bo'lak chiqadi.
//   4. Ish bo'lmagan bo'lak ("rahmat", "shu") — tashlanadi, alohida vazifa bo'lmaydi.

const APOS = /[’‘ʻʼ`´]/g;
function unify(s) { return String(s == null ? '' : s).replace(APOS, "'"); }

// Qadam ajratuvchilar. Tartib muhim: uzunlari oldin (aks holda "undan keyin" dagi
// "keyin" yolg'iz topilib "undan" bo'lagi qolib ketadi).
const MARKERS = [
  "shundan\\s+keyin", "undan\\s+keyin", "ondan\\s+keyin", "bundan\\s+keyin",
  "shundan\\s+so'ng", "undan\\s+so'ng",
  "eng\\s+oxirida", "oxirida", "oxirgisida",
  "keyinchalik", "keyinroq", "keyin",
  "so'ngra", "songra", "so'ng",
];
const SPLIT = new RegExp(
  "(?:\\s*[,;]\\s*|\\s+)(?:va\\s+|hamda\\s+)?(?:" + MARKERS.join("|") + ")(?:\\s*[,:]\\s*|\\s+|$)",
  "giu",
);

// "tugagandan keyin", "bo'lgach", "ochilguncha" — SHART, qadam emas.
const COND_TAIL = /(?:dan|gach|guncha|gunicha|sa)$/iu;

// Bo'lakni tozalash: boshidagi bog'lovchilar va oxiridagi vergul.
const LEAD = /^(?:va|hamda|ham|undan|shundan|bundan|ondan|keyin|so'ng|so'ngra|songra|unda|u\s+holda|esa|avval|birinchi(?:dan)?|ikkinchi(?:dan)?|uchinchi(?:dan)?)\b[\s,:-]*/iu;
const TRIM = /^[\s,;:.\-–—]+|[\s,;:]+$/gu;

// Xabar tanasi: «...» / "..." / '...' / (...) va "… deb yoz/ayt/yubor" dan oldingi qism.
const QUOTED = /(«[^»]*»|“[^”]*”|"[^"]*"|\([^)]*\))/gu;
const DEB = /\bdeb\s+(?:yoz|ayt|yubor|jo'nat|qo'y|xabar)/iu;

/** Matndagi "himoyalangan" oraliqlarni bir xil uzunlikdagi to'ldirgich bilan yashiradi. */
function maskBodies(s) {
  let m = s.replace(QUOTED, (q) => '\u0001'.repeat(q.length));
  // "… deb yoz" — "deb" dan oldingi matn xabarning o'zi. Qaysi joydan boshlanadi?
  // Eng xavfsiz chegara: gap boshi yoki oldingi ajratuvchi vergul/nuqta.
  const d = m.search(DEB);
  if (d > 0) {
    const start = Math.max(
      m.lastIndexOf('.', d), m.lastIndexOf(';', d), m.lastIndexOf(':', d), 0,
    );
    m = m.slice(0, start) + '\u0001'.repeat(d - start) + m.slice(d);
  }
  return m;
}

/**
 * Ishni bajarish mumkinligini LOKAL tekshiradi: bo'lak haqiqatan vazifaga o'xshaydimi.
 * `understand.isTaskLike` ni ishlatamiz — u fe'l, dastur nomi va niyat lug'atini biladi.
 */
function looksLikeStep(seg, isTaskLike) {
  const t = seg.trim();
  if (t.length < 2) return false;
  if (!/[\p{L}\d]/u.test(t)) return false;
  // Egasi "keyin" deb ATAYLAB ajratgan bo'lsa, ikki yoki undan ko'p so'zli bo'lak
  // qadam deb qabul qilinadi: lug'atda yo'q fe'l ("tizimla", "sozla") ham ish bo'ladi.
  if (t.split(/\s+/).length >= 2) return true;
  if (typeof isTaskLike === 'function') return !!isTaskLike(t);
  return true;
}

/**
 * Gapni ketma-ket qadamlarga bo'ladi.
 * @param {string} text egasining gapi (tuzatilgan matn bo'lsa yaxshi)
 * @param {object} [opts] {isTaskLike, max}
 * @returns {string[]} bir yoki bir nechta qadam (bo'linmasa — bitta: asl gap)
 */
function split(text, opts = {}) {
  const raw = unify(text).replace(/\s+/g, ' ').trim();
  if (!raw) return [];
  const max = Number.isFinite(opts.max) ? Math.max(1, opts.max) : 6;
  const masked = maskBodies(raw);

  // Ajratuvchilarni MASKA ustida topamiz, kesishni esa ASL matnda qilamiz:
  // shunday qilib qo'shtirnoq ichidagi "keyin" bo'lmaydi.
  const cuts = [];
  SPLIT.lastIndex = 0;
  let m;
  while ((m = SPLIT.exec(masked))) {
    const at = m.index;
    const before = masked.slice(0, at).trim().split(/\s+/).pop() || '';
    // shart-converb ("tugagandan keyin") — bo'lmaymiz
    if (COND_TAIL.test(before)) continue;
    cuts.push([at, at + m[0].length]);
    if (SPLIT.lastIndex === at) SPLIT.lastIndex++;         // cheksiz halqadan himoya
  }
  if (!cuts.length) return [raw];

  const parts = [];
  let pos = 0;
  for (const [a, b] of cuts) {
    parts.push(raw.slice(pos, a));
    pos = b;
  }
  parts.push(raw.slice(pos));

  const steps = [];
  for (const p of parts) {
    const seg = p.replace(TRIM, '').replace(LEAD, '').replace(TRIM, '');
    if (!looksLikeStep(seg, opts.isTaskLike)) {
      // Ish emas ("rahmat", "shu") — oldingi qadamga qo'shib yuboramiz, yo'qotmaymiz.
      if (steps.length && seg) steps[steps.length - 1] += ' ' + seg;
      continue;
    }
    steps.push(seg);
  }
  if (steps.length < 2) return [raw];
  return steps.slice(0, max);
}

/** Ijrochiga beriladigan izoh: qaysi qadam, nimadan keyin, to'liq buyruq nima edi. */
function stepNote({ i, total, full, prev = [] }) {
  const n = Number(i) || 1;
  const t = Number(total) || 1;
  const lines = [`Bu KETMA-KET vazifaning ${n}/${t}-qadami. Egasining to‘liq buyrug‘i: «${String(full || '').trim()}».`];
  if (prev.length) lines.push(`Bajarilgan qadamlar: ${prev.map((p, k) => `${k + 1}) ${p}`).join('; ')}.`);
  lines.push('FAQAT shu qadamni bajar — qolgan qadamlar alohida navbatda, ularni takrorlama.');
  if (n > 1) lines.push('“uni”, “o‘shani”, “shu” degan ishoralar oldingi qadam natijasiga tegishli.');
  return lines.join(' ');
}

module.exports = { split, stepNote, __mask: maskBodies, MARKERS };
