'use strict';
// Tushunuvchi qatlam: ovozdan chiqqan xom gapni ijrochi (Claude agent sikli) uchun ANIQ vazifaga
// aylantiradi. Sabab: "claude code bo‘limiga kirib ai control chatiga kirib ber" degan gapni
// agent Telegram'dan "claude code" deb qidirgan — chunki gap ichidagi joy zanjiri
// (dastur › bo‘lim › chat) hech kim tomonidan ochilmagan, prompt esa Telegram misollariga boy.
//
// Ikki bosqich:
//  1) LOKAL (tarmoqsiz, sinovdan o‘tadi): ovoz xatolarini tuzatish, "X bo‘limi / Y chati"
//     zanjirini ajratish, tanish joylar (Claude Code…), o‘rnatilgan dasturga bog‘lash.
//  2) AI (Gemini yoki zaxirada Claude): lokal ishora + kontekst (ochiq dasturlar, oldingi gaplar,
//     xotira, shaxsiy lug‘at) asosida vazifani JSON qilib beradi. Tarmoq yiqilsa — lokal ishora
//     o‘zi yetadi.
const idx = require('./mac-index');
const intents = require('./intents');
const sysvocab = require('./sysvocab');
const webapps = require('./webapps');

// ---------- 1. Lokal qism ----------

/** Barcha apostrof ko‘rinishlari bitta: o‘, o', oʻ, o` → o' */
function unifyApostrophes(s) {
  return String(s || '').replace(/[‘’ʻʼ`´′]/g, "'");
}

// Ovoz → matn xatolari (egasining talaffuzi bo‘yicha). [regex, almashtirish]
// MUHIM: egasi so‘zni HAR DOIM qo‘shimcha bilan aytadi (“premyerni och”, “fotoshopga o‘t”,
// “klodga kir”). Shuning uchun har naqsh qo‘shimchani ham tanishi va SAQLASHI kerak: 1.19.1
// gacha yarmi faqat yalang‘och so‘zda ishlardi (`\b` qo‘shimchada uzilib qolardi) va
// “premiereda” → “premiere proeda” kabi buzuq matn chiqardi (ekranda ham shu ko‘rinardi).
// Qo‘shimchadan oldin bog‘lovchi unli ham bo‘lishi mumkin (“premierani” = premiere + ni);
// u yutiladi, javobga esa faqat QO‘SHIMCHA qo‘shiladi.
const UZ_SUF = "(?:[ae])?(ni|ning|ga|da|dan|dagi|day|dek|cha|niki|si|lar|larni|larga|larda|lardan|larning)?";
// Qo‘shimchadan keyin harf/raqam kelmasligi SHART — aks holda “premier” so‘zi “premiere” ning
// ichidan topilib, tuzatish IKKINCHI marta qo‘llanardi (“premiere proe proda”).
const END = "(?![\\p{L}\\d])";
/** Bir xil shakldagi tuzatish: aytilishi → kanonik nom, qo‘shimcha saqlanadi. */
const say = (alts, to) => [new RegExp("\\b(?:" + alts + ")" + UZ_SUF + END, 'giu'), (_m, suf) => to + (suf || '')];

const STT_FIXES = [
  [/\b(?:kl[oa]u?d|klod|claud|cloud|klaud)\s*(?:kod|code|koud|kot|kud)(ni|ning|ga|da|dan|dagi)?(?![\p{L}\d])/giu, (_m, s) => 'claude code' + (s || '')],
  say("kl[oa]u?d|klod|claud|cloud|klaud|klo'd", 'claude'),
  [/\b(?:ai|ay|ey\s*ay|a\s*i)\s+(?:kontrol|kantrol|kontrul)(ni|ning|ga|da|dan|dagi)?(?![\p{L}\d])/giu, (_m, s) => 'ai control' + (s || '')],
  [/\bchat\s*(?:gpt|jpt|jipiti|gipiti|jipit|gept)(ni|ning|ga|da|dan|dagi)?(?![\p{L}\d])/giu, (_m, s) => 'chatgpt' + (s || '')],
  say('jimeyl|gmeyl|gemail|jimail|gmail', 'gmail'),
  say('jemini|jeminay|gemeni|jemeni', 'gemini'),
  // “premyer/premier/premiere (pro)” — qo‘shimchasi bilan ham, ikkinchi marta ham to‘g‘ri.
  [new RegExp("\\b(?:premiere|premyer|premier|primer|premiyer)(?:\\s+(?:pro|pr))?" + UZ_SUF + END, 'giu'),
    (_m, suf) => 'premiere pro' + (suf || '')],
  say('after\\s*effects|afterefekt|aftereffekt|after\\s*effekts?|aftereffekts', 'after effects'),
  say('fotoshop|fotashop', 'photoshop'),
  say('telegramm|telegrem|telegarm', 'telegram'),
  say('kapkat|kepkat', 'capcut'),
  say('yutub|yutyub|youtub', 'youtube'),
  say('instagramm|instagrem', 'instagram'),
  say('vatsap|votsap|watsap|whatsap|vatsapp|votsapp', 'whatsapp'),
  say("vi\\s*es\\s*kod|vis\\s*kod|vskod|veeskod|vs\\s*kod", 'vs code'),
  say('safariy|safary', 'safari'),
  say('spotifay|ispotifay|spotifi', 'spotify'),
  [/\b(?:skrinshot|skrinshod|screenshod)(?=\w*)/gi, 'screenshot'],
  [/\b(?:desktop|desktob|desktopdagi)\b/gi, (m) => (/dagi$/i.test(m) ? 'desktopdagi' : 'desktop')],
  // Qo'shimcha-bardosh (o'zbekcha ni/ga/da/… qo'shimchasi bilan kelsa ham tanaydi va saqlaydi).
  say('xrom|chrom|krom|xrome', 'chrome'),
  say('feysbuk|feisbuk|facebuk', 'facebook'),
  say('tik\\s*tok', 'tiktok'),
  say('eksel|eksell', 'excel'),
  say('vord', 'word'),
  say('pauer\\s*point|pover\\s*point', 'powerpoint'),
  say('vayber', 'viber'),
  say('diskord|diskort', 'discord'),
  // Joy nomlari: STT ularni ko'p buzadi, keyin ob-havo/qidiruv xato joyni topadi.
  // ("Poshkentni ob-havo qanaqa?" — egasining 1.16.1 sinovidan.)
  say('poshkent|toshkend|toskent|taskent|tashkent', 'toshkent'),
  say('samarqan|samarkand|samarkant', 'samarqand'),
  say('buxara|bukhara|buxaro', 'buxoro'),
  say('andijan|andijon', 'andijon'),
  say("farg[‘’'`]?ona|fergana|fargona", 'farg‘ona'),
  say('namangan|namangon', 'namangan'),
];

// “Chrome’ni”, “Telegram’ga” — nom va qo‘shimcha orasidagi apostrof olib tashlanadi, aks holda
// na dastur nomi, na niyat naqshi mos kelmaydi (4+ harfli lotin so‘zdan keyin — o‘/g‘ tegilmaydi).
const APOS_SUF = /\b([a-z]{4,})'(ni|ning|ga|ka|da|dan|dagi|day|dek|cha|si|lar|larni|larga|larda|lardan|larning)\b/gi;
// Qisqartmalar (PDF, QR, VPN, USB…) 4 harfdan KICHIK, shuning uchun yuqoridagi qoida
// ularni o'tkazib yuborardi: “PDF’ni matnga aylantir” hech qaysi niyatga tushmasdi
// (ilovaning O'Z shabloni shunday yozilgan edi — 1.21.0). Bu ro'yxat — o'zbekcha so'z
// EMAS, shuning uchun “tog‘da”, “to‘da” kabi so'zlarga tegmaydi.
const APOS_ABBR = /\b(pdf|qr|vpn|usb|url|sms|api|cpu|gpu|ram|ssd|hdd|png|jpg|jpeg|gif|svg|mp3|mp4|mov|wav|zip|rar|doc|docx|xls|xlsx|ppt|pptx|csv|txt|html|css|js|ai|id|tv|ip|dns|dvd|cd|gb|mb|kb|tb|fps|hd|4k|ae|ps|pr)'(ni|ning|ga|ka|da|dan|dagi|day|dek|cha|si|lar|larni|larga|larda|lardan|larning)\b/gi;

function normalizeSpeech(text) {
  let s = unifyApostrophes(text).replace(/\s+/g, ' ').trim().replace(APOS_SUF, '$1$2').replace(APOS_ABBR, '$1$2');
  for (const [re, to] of STT_FIXES) s = s.replace(re, to);
  return s;
}

/**
 * Ekranda ko‘rsatish uchun tuzatilgan matn: STT_FIXES ustiga foydalanuvchining shaxsiy lug‘ati
 * (said → meant) ham qo‘llanadi. Model raw matnni ham tushunadi, biroq EGASIGA to‘g‘ri yozilgani
 * ko‘rinishi kerak — dastur eshitganini xato yozsa, ishonch yo‘qoladi. Ma’noni o‘zgartirmaydi,
 * faqat imloni to‘g‘rilaydi.
 */
// O‘zbekcha qo‘shimchalar — ism/so‘z tuzatilganda qo‘shimcha saqlanib qolsin ("sardorga" → "Sardorga").
const UZ_SUFFIX = '(ni|ning|ga|da|dan|day|dek|cha|niki|si|im|ing|ingiz|imiz|lar|larni|larga|larda|lardan|larning)?';
function fixText(text, { lexicon = [] } = {}) {
  let s = normalizeSpeech(text);
  for (const l of lexicon) {
    const said = l && (l.said || l.s);
    const meant = l && (l.meant || l.m);
    if (!said || !meant || said.length < 3) continue;   // juda qisqa stem noto‘g‘ri so‘zga tegadi
    try {
      const re = new RegExp('(^|\\P{L})(' + said.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')' + UZ_SUFFIX + '(?!\\p{L})', 'giu');
      s = s.replace(re, (_m, pre, _stem, suf) => pre + meant + (suf || ''));
    } catch (_) {}
  }
  return s.replace(/\s+/g, ' ').trim();
}

// Joy turlari: "bo‘lim", "chat" … Uzbek qo‘shimchalari (-iga, -ida, -i) \w* bilan ushlanadi.
const PLACE_KINDS = [
  ['section', "bo'lim|bolim|tab|vkladka|varaq|menyu|panel"],
  ['chat', 'chat|suhbat|sessiya|guruh|kanal'],
  ['folder', 'papka'],
  ['file', 'fayl|hujjat'],
  // Notes ichidagi yozuv: “reja degan yozuvga kir” — ilgari bu joy TURI yo‘q edi, shuning uchun
  // zanjir bo‘sh qolib, ijrochi qaysi yozuvga kirishni bilmasdi (eval #11).
  ['note', 'yozuv|qayd|zametka'],
  ['project', 'loyiha|proyekt|project'],
  ['site', 'sayt|sahifa'],
];
const KIND_OF = {};
const PLACE_RE = new RegExp(
  "((?:[\\p{L}\\d'-]+\\s+){0,3}?[\\p{L}\\d'-]+)\\s+(" +
  PLACE_KINDS.map(([k, alts]) => { alts.split('|').forEach(a => { KIND_OF[a] = k; }); return alts; }).join('|') +
  ")[\\p{L}']*",
  'giu');

const LEAD_STOP = new Set([
  'kirib', 'kiring', 'kir', 'keyin', "so'ng", "so'ngra", 'undan', 'shu', "o'sha", 'mana', 'endi', 'yana',
  'va', 'ham', 'hamda', 'ichidagi', 'ichida', 'ichiga', 'dagi', 'ning', 'ni', 'bizning', 'mening', 'hozirgi',
  'ochib', 'och', 'borib', 'bor', 'ga', 'da', 'ko\'rib', 'qarab', 'top', 'topib', 'tanla',
]);

function cleanPlaceName(raw) {
  let w = raw.trim().split(/\s+/);
  while (w.length > 1 && LEAD_STOP.has(w[0].toLowerCase())) w.shift();
  // “chromeda youtube sahifasi” — birinchi so‘z o‘rin kelishigida (-da/-dagi/-dan), ya’ni u
  // IDISH (qaysi dasturda), joyning nomi emas. Nomi keyingi so‘z. Buzuq zanjir “chromeda
  // youtube” bo‘lib chiqardi va place_path bo‘sh qolardi.
  while (w.length > 1 && /^[\p{L}\d'-]{4,}(?:dagi|da|dan)$/iu.test(w[0])) w.shift();
  // “reja degan yozuv”, “hisobot nomli fayl” — oxiridagi bog‘lovchi so‘z nomga kirmaydi.
  while (w.length > 1 && /^(?:degan|deb|nomli|ismli|atalgan)$/i.test(w[w.length - 1])) w.pop();
  let name = w.join(' ');
  // "claude codedagi" → "claude code"
  name = name.replace(/(?<=\p{L}{3,})(?:dagi|ning|ga|da|dan)$/iu, '');
  return name.trim();
}

/** "claude code bo‘limiga kirib ai control chatiga kirib ber" → [{claude code, section}, {ai control, chat}] */
function parsePlaces(text) {
  const s = normalizeSpeech(text).toLowerCase();
  const out = [];
  let m;
  PLACE_RE.lastIndex = 0;
  while ((m = PLACE_RE.exec(s))) {
    const name = cleanPlaceName(m[1]);
    const noun = m[2].toLowerCase();
    if (!name || LEAD_STOP.has(name)) continue;
    out.push({ name, kind: KIND_OF[noun] || 'section', noun });
  }
  return out;
}

// Tanish "joylar": nomi bo‘yicha qaysi dastur va uning qaysi bo‘limi ekani.
// Shu nomli DASTUR bo‘lishi ehtimoli bor (pastda alohida yozilgan) — veb jadvalidan takrorlanmasin.
const APP_FIRST = new Set(['chatgpt', 'claudeweb', 'geminiweb', 'gsearch']);

const SURFACES = [
  { re: /claude\s*code/i, name: 'claude code', app: 'Claude', section: 'Code',
    note: 'Claude ilovasidagi “Code” bo‘limi (chap paneldagi Code tabi). Ichida sessiyalar/suhbatlar ro‘yxati bor.' },
  { re: /\bclaude\b/i, name: 'claude', app: 'Claude', section: '', note: 'Claude ilovasi.' },
  { re: /\bchatgpt\b/i, name: 'chatgpt', app: 'ChatGPT', section: '', web: 'https://chatgpt.com', note: 'ChatGPT (ilova yoki chatgpt.com).' },
  { re: /\bgemini\b/i, name: 'gemini', app: 'Gemini', section: '', web: 'https://gemini.google.com', note: 'Gemini (gemini.google.com).' },
  { re: /\bgmail\b/i, name: 'gmail', app: '', section: '', web: 'https://mail.google.com', note: 'Gmail — brauzerda mail.google.com.' },
  { re: /\byoutube\b/i, name: 'youtube', app: '', section: '', web: 'https://youtube.com', note: 'YouTube — brauzerda.' },
  // 1.21.0 — veb-xizmatlar jadvali `lib/webapps.js` da (66 ta): Instagram, Notion, Canva,
  // Google Docs/Sheets/Drive/Maps/Translate, Uzum, Click, Payme, MyID, Kun.uz… Ularning
  // Mac'da DASTURI yo'q — brauzerdagi varaq. Avval faqat 6 tasi bor edi (1.20.0), ya'ni
  // qolgan 60 ta xizmat uchun ijrochi yana "o'rnatilmagan" deb yolg'on aytardi.
  ...webapps.TABLE.filter(w => !APP_FIRST.has(w.id)).map(w => ({
    re: w.re, name: w.id, app: '', section: '', web: w.url, note: webapps.note(w),
  })),
];

// “chiqib ket”, “yop”, “o‘chir”, “berkit” — yopish niyati.
const CLOSE_RE = /\b(?:chiqib\s*ket|chiq|yop|yopib|o['’]?chir|berkit|tashla|ket)\w*/i;

// INKOR buyruq (egasining videosi, 1.25.3): “ochib bermang”, “ochma”, “qilmang”, “yuborma”
// — AYTILGAN ishni BAJARMA. Yuqori aniqlik: -mang/-manglar/-masin/-masangiz (fe’l-inkor,
// otlarda deyarli uchramaydi), yoki “…ib ber” + ma/mang, yoki MA’LUM fe’l o‘zagi + ma.
// “nima”, “hamma”, “tugma”, “qiyma” kabi otlar tegmasligi uchun yalang‘och “-ma” faqat
// sanab o‘tilgan fe’llar uchun.
const NEG_POLITE = /\b[\p{L}’'ʻ]{2,}(?:mang|manglar|masin|masinlar|masangiz)\b/iu;
const NEG_HELPER = /\b(?:ib|b)\s+ber(?:ma|mang)\b/iu;
const NEG_VERB_MA = /\b(?:och|yop|qil|yubor|yoz|boshla|to['’ʻ]?xtat|kir|chiq|sur|bos|tashla|ber|o['’ʻ]?chir|ko['’ʻ]?rsat|aytib\s+ber|olib\s+kel|olib\s+tashla)ma\b/iu;
function negatedImperative(text) {
  const s = normalizeSpeech(text);
  return NEG_POLITE.test(s) || NEG_HELPER.test(s) || NEG_VERB_MA.test(s);
}

// Sayt ICHIDA qidirish (umumiy web_search EMAS): tanish veb-xizmat aytilgan-u, “qidir/izla”
// bo‘lsa — o‘sha saytni ochib uning qidiruv maydonidan qidir (egasining videosi: “YouTube’ga
// kir … qidir” umumiy internet qidiruviga ketib kun.uz natijasini bergan).
const SITE_SEARCH_RE = /\b(?:qidir|izla|qidirib|qidiryap|qidirsang|search)\w*/i;

/** Gapda tilga olingan tanish joylar (uzunrog‘i birinchi: "claude code" "claude"dan oldin). */
function findSurfaces(text) {
  const s = normalizeSpeech(text);
  const hits = [];
  let rest = s;
  for (const sf of SURFACES) {
    if (sf.re.test(rest)) {
      hits.push(sf);
      rest = rest.replace(sf.re, ' ');     // "claude code" topilgach alohida "claude" qo‘shilmasin
    }
  }
  return hits;
}

const MESSENGER_RE = /telegram|whatsapp|instagram|messenger|imessage|sms/i;
// Aynan iMessage/SMS aytilgan holat (Messages.app + message_send) — odatiy messenjer taxminidan oldin.
const SMS_RE = /\b(?:imessage|aymessage|aymesaj|imesaj|sms|esemes)\w*/i;

const WORD_SUFFIX = /(?<=\p{L}{4,})(?:dagi|ning|dan|ga|da|ni|ka|ki|si|ni)$/iu;

/** Gapdagi so‘zlar orasidan o‘rnatilgan dastur nomiga aniq mos kelganlari ("telegramda" → Telegram). */
// Suhbat so‘zlari — dastur nomi EMAS (“chat” → ChatGPT’ga o‘xshab eshitiladi, lekin dastur emas).
const NOT_APP = new Set(['chat', 'suhbat', 'suhba', 'chatlar', 'suhbatlar', 'xabar', 'yozuv']);

function mentionedApps(text, apps) {
  const words = normalizeSpeech(text).toLowerCase().split(/[^\p{L}\d']+/u).filter(Boolean);
  const found = [];
  const tryName = (q) => {
    const h = idx.resolveApp(q, apps);
    if (h && h.score >= 92 && !found.includes(h.app.name)) found.push(h.app.name);
  };
  for (let i = 0; i < words.length; i++) {
    for (let n = 2; n >= 1; n--) {
      if (i + n > words.length) continue;
      const phrase = words.slice(i, i + n).join(' ');
      const stripped = words.slice(i, i + n - 1).concat(words[i + n - 1].replace(WORD_SUFFIX, '')).join(' ');
      if (phrase.length < 4 && stripped.length < 4) continue;
      if (NOT_APP.has(phrase) || NOT_APP.has(stripped)) continue;  // “chat”/“suhbat” dastur emas
      const before = found.length;
      tryName(stripped);
      if (found.length === before && stripped !== phrase) tryName(phrase);
      if (found.length > before) break;
    }
  }
  return found;
}

/** Gapda xabarlashuv dasturi aytilganmi (aks holda "chat" so‘zi Telegram degani EMAS). */
function mentionsMessenger(text) {
  return MESSENGER_RE.test(normalizeSpeech(text));
}

const TASK_VERB = new RegExp(
  "(?:^|\\s)(?:och|ochib|yop|yopib|top|topib|yoz|yozib|yubor|jo'nat|qil|qilib|ko'rsat|o'chir|o'chirib|ko'chir|nusxa|qidir|" +
  "kir|kirib|tashla|qo'y|qoy|bos|bosib|ayt|ol|oling|ber|bajar|tayyorla|kes|kesib|joyla|saqla|eksport|import|yuklab|" +
  "yarat|tartibla|o'qi|o'qib|tarjima|eslat|qo'ng'iroq|qo'sh|o'zgartir|almashtir|ishga|to'xtat|boshla|tugat|pauza|" +
  "davom|ulab|uzib|ko'tar|pasaytir|oshir|kamaytir|ko'paytir|tovush|ovoz|yorug'lik|tozala|toza|siq|arxivla|bekor|ayiril|kuzat|tekshir|" +
  "yoq|yoqib|qulfla|uxlat|uyg'ot|o'chirib|qayta\\s*ishga|ishlat|ishlatib|kamay|yuklab|chiqar|chiqib|chiq|" +
  "joyla|joylashtir|ajrat|birlashtir|boshqar|tahrirla|saralab|saral|raqam|hisobla|hisobot|" +
  "sur|surib|ko'chirib|yig'|yig'ib|kattalashtir|kichiklashtir|kengaytir|cho'z|kut|kutib|arxivla|" +
  // 1.24.0 — skanerdan chiqqan fe'llar: "hashtag tanla", "papkani yashir", "raqamla", "yech"
  "tanla|tanlab|yashir|yashirib|raqamla|yech|yechib|tuz|tuzib|sozla|kuchaytir|sekinlashtir|tezlashtir|" +
  // 1.25.0 — "savatdan qaytar", "bo'laklarga bo'l", "fayllarni solishtir", "ovozda chal"
  "qaytar|qaytarib|bo'l|bo'lib|solishtir|chal|chalib|o'gir|o'girib|nomla|birlashtir|" +
  "open|close|find|send|delete|move|click|type|play|search|run|show|read|write|create|download|upload)",
  'i');
const META_TASK = new Set(['undo_last', 'continue_task', 'repeat_last', 'that_thing', 'correct_last', 'stop_now', 'explain_last', 'remember_this', 'forget_this']);
const SMALLTALK_RE = /^(?:salom|assalomu alaykum|assalom|hey|hi|hello|rahmat|raxmat|tashakkur|yaxshi|ha|yo'q|yoq|xo'p|mayli|ok|okey|bo'ldi|tushundim|zo'r|barakalla)[\s.!,?]*$/i;

/**
 * Bu gap ish buyrug‘iga o‘xshaydimi? Oddiy salom/rahmat uchun tushunuvchini ishlatmaymiz.
 * `hints` berilsa (localHints natijasi) YALANG‘OCH DASTUR NOMI ham ish deb qabul qilinadi:
 * egasi “ps”, “ae”, “pr”, “tg”, “fotoshop” deb bitta so‘z aytsa — fe’l yo‘q, lekin bu “och”
 * degani. Ilgari bunday gap “chat” deb o‘tkazib yuborilardi va hech narsa bajarilmasdi.
 */
function isTaskLike(text, hints = null) {
  const s = normalizeSpeech(text);
  if (!s) return false;
  if (SMALLTALK_RE.test(s)) return false;
  const low = s.toLowerCase();
  const words = low.split(/\s+/);
  if (TASK_VERB.test(' ' + low)) return true;
  // Bitta-ikkita so‘z va u shu Mac’dagi dasturga yechilsa — ish (uzun gapda emas: “Telegram
  // yaxshi dastur” suhbat bo‘lib qolishi kerak).
  if (hints && words.length <= 2) {
    const named = (hints.app ? 1 : 0) + ((hints.system && hints.system.apps) || []).length +
      ((hints.surfaces || []).length) + ((hints.mentioned || []).length);
    if (named) return true;
  }
  if (parsePlaces(s).length || findSurfaces(s).length) return true;
  // Niyat lug‘ati: “ovoz past”, “qizib ketdi”, “skrinshot”, kirill yozuv — fe’l bo‘lmasa ham ish.
  const it = intents.detectIntents(s, 1)[0];
  if (it && (it.tool || META_TASK.has(it.id))) return true;
  // "ekranni …", "ovozni …" — tushum kelishigidagi so‘z bor, ikki so‘zdan ko‘p: odatda buyruq.
  if (words.length >= 2 && words.some(w => /^\p{L}{3,}ni$/u.test(w))) return true;
  return words.length >= 5 && !/\?\s*$/.test(s);
}

/**
 * Tarmoqsiz ishora: nima aytilgan, qaysi o‘rnatilgan dasturga to‘g‘ri keladi.
 * ctx.apps = [{name, path}], ctx.front = oldingi dastur nomi.
 */
// Gapdagi o‘z-o‘zini tuzatish: “telegramni EMAS, whatsappni och” — maqsad “emas”dan KEYINGI dastur.
// Faqat ikkala tomon ham o‘rnatilgan dasturga yechilsa ishlaydi (oddiy “yaxshi emas” noto‘g‘ri tutmaydi).
function correctionTarget(fixed, apps) {
  const m = /\bemas\b/i.exec(fixed || '');
  if (!m) return null;
  const before = fixed.slice(0, m.index);
  const after = fixed.slice(m.index + m[0].length);
  const drop = mentionedApps(before, apps);
  const keep = mentionedApps(after, apps);
  if (!drop.length || !keep.length) return null;
  const target = keep[0];
  if (drop.includes(target) && keep.length === 1) return null; // “X emas X” — tuzatish emas
  return { keep: target, drop: drop.filter(a => a !== target) };
}

// Odamga xabar uchun odatiy dastur: avval egasi faktlarida nomi tilga olingan messenjer, keyin
// o‘rnatilganlar orasidagi odatiy messenjer (ochig‘i birinchi).
const MSG_IN_FACT = /(telegram|whatsapp|whatsap|vatsap|instagram|imessage)\w*/i;
function preferredMessenger(apps, open, facts) {
  const factText = (facts || []).map(f => (typeof f === 'string' ? f : (f && f.text) || '')).join(' ');
  const fm = MSG_IN_FACT.exec(factText);
  if (fm) {
    const canon = /vatsap|whatsap/i.test(fm[1]) ? 'whatsapp' : (/imessage/i.test(fm[1]) ? 'messages' : fm[1].toLowerCase());
    const h = idx.resolveApp(canon, apps);
    if (h && h.score >= 85) return { app: h.app.name, why: 'siz odatda shu dasturdan yozasiz' };
  }
  const def = sysvocab.defaultFor('messenger', apps, open || []);
  if (def) return { app: def, why: 'o‘rnatilgan odatiy xabarlashuv dasturi' };
  return null;
}

// Oxirgi buyruqni takrorlash — butun gap shu iboradan iborat bo‘lsagina (uzun buyruq ichidagi “yana” emas).
const REPEAT_CMD = /^(?:yana|takrorla|qaytar|qayta\s+qil|yana\s+qil|yana\s+bir\s+marta(?:\s+qil)?|yana\s+shu(?:ni|\s+buyruqni)?|shuni\s+takrorla|o'shani\s+(?:qaytar|takrorla)|o'sha\s+buyruqni\s+(?:qaytar|takrorla|qil))\s*$/i;

function localHints(text, ctx = {}) {
  const fixed = normalizeSpeech(text);
  const places = parsePlaces(fixed);
  const surfaces = findSurfaces(fixed);
  const apps = ctx.apps || [];
  const out = { fixed, places, surfaces: surfaces.map(s => s.name), app: '', appCandidates: [], path: [], notes: [], noMessenger: false, intents: [], params: {}, system: { apps: [], kinds: {} } };

  // Dastur: avval tanish joy (Claude Code → Claude), keyin birinchi joy nomi o‘rnatilgan dasturmi.
  let appHit = null;
  for (const sf of surfaces) {
    if (!sf.app) continue;
    const h = idx.resolveApp(sf.app, apps);
    if (h && h.app.name.toLowerCase() === sf.app.toLowerCase()) { appHit = { app: h.app.name, section: sf.section, note: sf.note }; break; }
    if (h && h.score >= 90) { appHit = { app: h.app.name, section: sf.section, note: sf.note }; break; }
  }
  if (!appHit && places.length) {
    const h = idx.resolveApp(places[0].name, apps);
    if (h && h.score >= 80) appHit = { app: h.app.name, section: '', note: '' };
  }
  if (appHit) {
    out.app = appHit.app;
    if (appHit.note) out.notes.push(appHit.note);
    // zanjir: [dastur-ichidagi bo‘lim, keyingi joylar…]
    if (appHit.section) out.path.push(appHit.section);
  }
  // Dasturi YO'Q veb-xizmat (Instagram, Reels, Gmail, YouTube…) — izoh HAR DOIM beriladi.
  // Ilgari faqat `app` bo'lgan joylarning izohi o'tardi, shuning uchun ijrochi Instagram'ni
  // DASTUR deb qidirib "o'rnatilmagan" degan yolg'on javob berardi (1.20.0, egasining videosi).
  for (const sf of surfaces) {
    if (sf.app || !sf.note) continue;
    out.notes.push(sf.note);
    if (sf.web && !out.web) out.web = sf.web;
    if (CLOSE_RE.test(fixed)) {
      out.notes.push(`Egasi “${sf.name}” ni YOPISHNI so‘rayapti: \`list_tabs\` bilan topib \``
        + `close_tab({match:"${sf.name}"})\` bilan yop. Dasturlar ro‘yxatidan qidirma.`);
    } else if (sf.web && SITE_SEARCH_RE.test(fixed)) {
      const tpl = webapps.SEARCH[sf.name];
      if (tpl) {
        // Qidiruv MANZILI — eng ishonchli yo'l: JS ruxsati ham, klaviatura ham kerak emas
        // (egasining testi: Cmd+F Chrome'ning sahifadan-topish maydoniga yozib qo'ygan).
        out.notes.push(`“${sf.name}” ICHIDA qidirish — BITTA qadam: open_web({url:"`
          + tpl.replace('{q}', 'QIDIRUV_SOZLARI') + `"}) — QIDIRUV_SOZLARI o‘rniga egasi `
          + `aytgan so‘zlarni URL-kodlab qo‘y (bo‘sh joy → %20). Shu manzil natija sahifasini `
          + `DARHOL ochadi. press_keys(Cmd+F) ISHLATMA — u brauzerning sahifadan-topish `
          + `maydoni, sayt qidiruvi EMAS. Umumiy web_search ham ISHLATMA. Ochilgach read_page `
          + `bilan natija chiqqanini TEKSHIRIB keyin “qidirdim” de.`);
      } else {
        out.notes.push(`“${sf.name}” ICHIDA qidir: open_web('${sf.web}') bilan saytni ochib, so‘ng `
          + `fill_web/browser_action bilan ${sf.name} ning QIDIRUV MAYDONIGA yozib qidir. Umumiy `
          + `web_search ISHLATMA — u boshqa saytdan natija beradi. press_keys(Cmd+F) ham ISHLATMA — `
          + `u sahifadan-topish, sayt qidiruvi emas.`);
      }
    }
  }
  // INKOR: “ochib bermang”, “qilmang” — aytilgan ishni BAJARMA (faqat ishora, hech narsani bloklamaydi).
  if (negatedImperative(fixed)) {
    out.negate = true;
    out.notes.push(`INKOR: egasi bu ishni QILMA dedi («${fixed.trim()}»). Aytilgan harakatni BAJARMA — `
      + `hozir qilmoqchi bo‘lsang to‘xta, allaqachon qilgan bo‘lsang qaytarma. Faqat inkor `
      + `qilinmagan boshqa qismlarni bajar; hech narsa qolmasa qisqa “xo‘p” de.`);
  }
  out.mentioned = mentionedApps(fixed, apps);
  // Tizimni o‘rganish: “brauzer”, “xrom”, “vatsap”, kirill nomlar → shu Mac’dagi AYNAN dastur.
  out.system = sysvocab.resolveInText(fixed, apps, ctx.lexicon || [], ctx.open || []);
  for (const a of out.system.apps) if (!out.mentioned.includes(a)) out.mentioned.push(a);
  // “X emas Y” — Y ni ol, X ni tashla.
  const corr = correctionTarget(fixed, apps);
  if (corr) {
    out.app = corr.keep;
    out.mentioned = out.mentioned.filter(a => !corr.drop.includes(a));
    out.notes.push(`Tuzatish: “${corr.drop.join(', ')} emas” — foydalanuvchi fikrini o‘zgartirdi; AYNAN ${corr.keep} bilan ishla, ${corr.drop.join('/')} ga O‘TMA.`);
  }
  if (!out.app && out.mentioned.length === 1) out.app = out.mentioned[0];
  // 500+ ibora lug‘ati: gap ostidagi NIYAT (“ovoz past” = tovushni oshir).
  // Normallashgan matndan (STT tuzatilgan: xrom→chrome) qidiramiz — “xromni och” ham open_app bersin.
  out.intents = intents.detectIntents(fixed, 3);
  out.params = intents.extractParams(fixed);
  // “Takrorla / yana shu / o‘shani qaytar” — xotiradan OXIRGI buyruqni oladi (kam so‘z bilan tez).
  if (!out.app && !out.mentioned.length && !surfaces.length && REPEAT_CMD.test(fixed.trim())) {
    const cmds = ctx.commands || [];
    const last = cmds[cmds.length - 1];
    if (last && (last.goal || last.said)) {
      out.repeat = { goal: last.goal || last.said, app: last.app || '' };
      if (last.app) { out.app = last.app; if (!out.mentioned.includes(last.app)) out.mentioned.push(last.app); }
      out.notes.push(`Takror: oxirgi buyruq — “${out.repeat.goal}”${last.app ? ` (${last.app})` : ''}. Shuni qayta bajar.`);
    }
  }
  // “imessage orqali”, “sms qilib yubor” — dastur AYTILGAN (Messages), taxmin shart emas.
  // Ilgari bu gap ham “dastur aytilmadi” deb hisoblanib Telegram’ga ketardi, ya’ni xabar
  // BOSHQA kanaldan ketib qolardi (egasi aytgan kanal emas).
  if (SMS_RE.test(fixed)) {
    // Niyatlar orasida `imessage_send` bo‘lsa — BIRINCHI o‘ringa (ijrochi birinchisiga qaraydi).
    const k = out.intents.findIndex(x => x.id === 'imessage_send');
    if (k > 0) out.intents.unshift(out.intents.splice(k, 1)[0]);
    const h = idx.resolveApp('Messages', apps);
    if (h && h.score >= 85) {
      out.app = h.app.name;
      if (!out.mentioned.includes(h.app.name)) out.mentioned.push(h.app.name);
      out.notes.push(`Egasi AYNAN iMessage/SMS dedi — ${h.app.name} (message_send vositasi). ` +
        'Telegram/WhatsApp’ga O‘TMA. Raqamni kontaktdan ol, o‘zingdan to‘qima.');
    } else {
      out.notes.push('Egasi iMessage/SMS dedi — message_send vositasi bilan yubor; ' +
        'Telegram/WhatsApp’ga O‘TMA.');
    }
  }
  // “Sanjarga yoz / xabar yubor” — odamga xabar, lekin dastur aytilmagan: egasi odatda qaysi
  // xabarlashuv dasturidan foydalanishiga qarab (faktlar) yoki o‘rnatilgan odatiy messenjerga bog‘laymiz.
  if (!out.app && !out.mentioned.length && !surfaces.length &&
      (out.intents[0] && ['send_message', 'tg_write_exact', 'tg_write_send'].includes(out.intents[0].id))) {
    const m = preferredMessenger(apps, ctx.open || [], ctx.facts || []);
    if (m) {
      out.app = m.app;
      out.mentioned.push(m.app);
      out.notes.push(`Xabar yuborish, dastur aytilmadi — ${m.app} ishlatiladi (${m.why}). Odam va matnni yuborishdan oldin tekshir.`);
    }
  }
  // “ichida yangi chat och”, “shu yerda …”, “bunda …” — dastur aytilmagan bo‘lsa, oldindagi (front) dastur.
  out.front = ctx.front || '';
  out.frontRef = !!(ctx.front && !out.app && !out.mentioned.length && !surfaces.length &&
    /(?:^|\s)(?:ichida|ichiga|ichidan|shu\s+yerda|shu\s+yerga|bunda|shuning\s+ichida|shu\s+dasturda|shu\s+oynada|hozirgi\s+(?:dastur|oyna))(?=\s|$)/i.test(fixed));
  if (out.frontRef) {
    out.app = ctx.front;
    out.notes.push(`“ichida/shu yerda” — hozir oldindagi dastur (${ctx.front}) nazarda tutilgan; boshqa dasturga O‘TMA.`);
  }
  // Gapdagi joylar zanjiri (birinchisi dasturning o‘zi yoki bo‘limi bo‘lsa takrorlama).
  for (let i = 0; i < places.length; i++) {
    const p = places[i];
    // Birinchi joy DASTURNING O‘ZI bo‘lsa zanjirga takrorlanmaydi (“claude code bo‘limi” →
    // app=Claude, path=[Code]). Lekin tanish joy dastur bo‘lmasa (youtube, gmail — brauzerdagi
    // sahifa, `app: ''`) u dastur ICHIDAGI manzil, ya’ni zanjirda QOLISHI kerak: ilgari
    // “chromeda youtube sahifasiga kir” da path bo‘sh chiqib, ijrochi qayerga borishni bilmasdi.
    const sf = surfaces.find(x => x.name === p.name || p.name.includes(x.name));
    const sfIsApp = !!(sf && sf.app);
    const asApp = out.app ? idx.resolveApp(p.name, apps) : null;
    if (i === 0 && (sfIsApp || (asApp && asApp.score >= 80))) continue;
    out.path.push(p.name);
  }
  for (const sf of surfaces) if (sf.app) {
    const h = idx.resolveApp(sf.app, apps);
    if (h && !out.appCandidates.includes(h.app.name)) out.appCandidates.push(h.app.name);
  }
  // "chat" so‘zi bor-u, Telegram/WhatsApp aytilmagan bo‘lsa — Telegram emas.
  if (places.some(p => p.kind === 'chat') && !mentionsMessenger(fixed)) {
    out.noMessenger = true;
    out.notes.push('“chat/suhbat” so‘zi bu yerda xabarlashuv dasturi degani emas — Telegram/WhatsApp’ga O‘TMA, faqat ' + (out.app || 'aytilgan dastur') + ' ichida qidir.');
  }
  return out;
}

// ---------- 2. AI qismi ----------

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    kind: { type: 'STRING', enum: ['task', 'question', 'chat', 'correction'] },
    fixed: { type: 'STRING', description: 'gapning to‘g‘rilangan matni (eshitish xatolari tuzatilgan)' },
    goal: { type: 'STRING', description: 'nima qilinishi kerak — bitta aniq jumla, o‘zbekcha' },
    app: { type: 'STRING', description: 'O‘RNATILGAN dasturlar ro‘yxatidagi AYNAN nom, yoki bo‘sh' },
    place_path: { type: 'ARRAY', items: { type: 'STRING' }, description: 'dastur ichidagi joy: bo‘lim → chat/fayl/sahifa' },
    action: { type: 'STRING', enum: ['open', 'find', 'read', 'send', 'write', 'delete', 'move', 'play', 'control', 'search_web', 'media', 'system', 'other'] },
    entities: { type: 'ARRAY', items: { type: 'STRING' }, description: '"tur: qiymat" — odam, fayl, matn, vaqt, son' },
    steps: { type: 'ARRAY', items: { type: 'STRING' }, description: '3–7 qadam, ijrochi vositalari bilan' },
    not_this: { type: 'ARRAY', items: { type: 'STRING' }, description: 'nima EMAS (xato talqinlar)' },
    ask: { type: 'STRING', description: 'faqat chindan noaniq va xato qimmat bo‘lsa — bitta qisqa savol; aks holda bo‘sh' },
    confidence: { type: 'NUMBER', description: '0..1' },
    learn: { type: 'ARRAY', items: { type: 'OBJECT', properties: { said: { type: 'STRING' }, meant: { type: 'STRING' } }, required: ['said', 'meant'] },
      description: 'foydalanuvchi tuzatganda: u aytgan so‘z → aslida nima nazarda tutgan' },
  },
  required: ['kind', 'fixed', 'goal', 'app', 'place_path', 'action', 'entities', 'steps', 'not_this', 'ask', 'confidence', 'learn'],
};

// Ijrochining HAQIQIY vositalari (lib/mac-actions.js TOOLS). Bu ro‘yxat eskirsa tushunuvchi
// mavjud bo‘lmagan yo‘lni rejaga yozadi: 1.19.1 gacha bu yerda 30 ta nom bor edi, ya’ni reja
// “pauza = press_keys Space” kabi chiqardi, media_control/message_send/window_control esa
// butunlay ko‘rinmasdi. `test/tushunish.test.js` har nomning TOOLS da borligini tekshiradi.
const TOOL_NAMES = [
  // ekran va boshqarish
  'focus_app', 'user_busy', 'see_screen', 'read_window', 'read_text_on_screen', 'find_on_screen',
  'click', 'press_keys', 'type_text', 'scroll', 'menu_list', 'menu_click', 'drag', 'wait', 'wait_for',
  'window_control', 'list_windows', 'arrange_windows', 'take_screenshot',
  // dastur va fayl
  'open_app', 'quit_app', 'list_apps', 'whats_open', 'front_document', 'open_with', 'open_path',
  'reveal_in_finder', 'search_files', 'recent_files', 'list_folder', 'read_text_file', 'list_projects',
  'new_folder', 'move_file', 'rename_file', 'write_text_file', 'trash_file', 'empty_trash',
  'zip_path', 'unzip_path', 'copy_path', 'quick_look', 'eject_disk',
  // macOS ma’lumotlari
  'calendar_events', 'calendar_add', 'reminders_list', 'reminder_add', 'notes_search', 'note_add',
  'contacts_search', 'messages_search', 'clipboard_get', 'clipboard_set', 'clipboard_history',
  // xabar, pochta, media
  'message_send', 'mail_search', 'mail_send', 'media_control', 'now_playing',
  // tizim
  'system_status', 'system_toggle', 'set_volume', 'set_brightness', 'set_appearance', 'lock_screen',
  'sleep_mac', 'power_action', 'run_shortcut', 'list_shortcuts', 'run_applescript', 'run_shell',
  // brauzer
  'open_web', 'list_tabs', 'focus_tab', 'read_web_page', 'click_web', 'fill_web', 'scroll_web',
  'web_search', 'browser_status', 'enable_browser_js', 'run_web_js', 'sheet_fill', 'telegram_write', 'telegram_call',
  // Adobe
  'adobe_status', 'adobe_do', 'adobe_open', 'adobe_open_project', 'premiere_cut', 'premiere_clips',
  'premiere_inspect', 'adobe_script',
  // qolgani
  'learn_how', 'say_progress', 'remember_phrase', 'check_permissions', 'hands_free_mode',
  'queue_status', 'queue_cancel', 'claude_code_check', 'claude_code_task', 'claude_code_ask',
  // 1.21.0 — skanerdan chiqqan 29 yangi vosita. Bu ro'yxat KOD emas, shuning uchun jimgina
  // eskiradi: 1.19.1 da 103 vositadan 30 tasi bor edi va reja mavjud bo'lmagan yo'lni yozardi.
  'close_tab', 'open_web_service', 'browser_action', 'ai_chat_task', 'ai_chat_read',
  'file_info', 'compare_files', 'show_hidden_files', 'set_file_tag', 'download_file',
  'convert_doc', 'ocr_image', 'say_text', 'audio_device', 'mic_mute', 'top_processes',
  'force_quit_app', 'open_settings_pane', 'software_update', 'login_items', 'time_machine',
  'network_speed', 'vpn_toggle', 'disk_usage', 'clean_caches', 'timer_set', 'keyboard_layout',
  'screen_record', 'desktop_control', 'calendar_move', 'mail_action', 'make_call',
  // 1.22.0 — ikkinchi o'lchovdan (577 iltimos) chiqqan vositalar
  'printers', 'print_file', 'cancel_prints', 'bluetooth_devices', 'app_sizes', 'app_uninstall',
  'find_dupes', 'find_by_size', 'display_setting', 'set_wallpaper', 'spaces_action',
  'net_info', 'wifi_password', 'set_dns', 'net_usage', 'site_reachable', 'port_who',
  'grep_files', 'git_action', 'security_status', 'saved_passwords',
  'read_selection', 'replace_selection', 'memory_find', 'memory_forget',
  'pdf_action', 'image_action', 'media_convert', 'media_info', 'screen_time',
  'access_setting', 'file_manage', 'crash_reports', 'icloud_status', 'mic_level',
  'office_doc', 'pick_color', 'photo_place', 'contacts_extra', 'app_status',
  // 1.25.0
  'my_voice_say', 'my_voice_file', 'my_voice_status',
  'sound_check', 'sound_settings', 'play_sound', 'file_tools', 'file_holder',
  'trash_restore', 'text_stat', 'notify_manage', 'world_time', 'tidy_scan',
  // 1.29.0
  'audio_info', 'battery_health',
];
const TOOL_NAMES_TEXT = TOOL_NAMES.join(', ');

function recentTurns(history, n = 6) {
  const out = [];
  for (const h of (history || []).slice(-n)) {
    if (!h || !h.text) continue;
    out.push(`${h.role === 'model' || h.role === 'assistant' ? 'AI' : 'U'}: ${String(h.text).slice(0, 220)}`);
  }
  return out;
}

function buildPrompt({ text, history, ctx = {}, hints, profile = {} }) {
  const apps = (ctx.apps || []).map(a => a.name).filter(Boolean);
  const lex = (profile.lexicon || []).slice(-40).map(l => `“${l.said}” = ${l.meant}`);
  const people = (profile.people || []).slice(0, 40).map(p => p.name + (p.relation ? ` (${p.relation})` : ''));
  const facts = (profile.facts || []).slice(-25).map(f => f.text);
  const cmds = (profile.commands || []).slice(-10).map(c => {
    const where = [c.app].concat(c.place || []).filter(Boolean).join(' › ');
    return `• ${c.goal}${where ? ` [${where}]` : ''}`;
  });
  return [
    'Sen “Tushunuvchi”san. Ovozdan matnga aylangan o‘zbekcha buyruqni (ko‘pincha noto‘g‘ri eshitilgan, kesik, ' +
      'so‘zlashuv tilida, rus/ingliz so‘zlari aralash) ANIQ vazifaga aylantirasan. Ishni O‘ZING bajarmaysan — ' +
      'ijrochi (kompyuterni boshqaruvchi AI) uchun topshiriq tuzasan. Egasining niyatini odamdek tushun: ' +
      'gap shaklidan emas, nima qilmoqchi ekanidan chiq.',
    '',
    'EGASI GAPIRISH USLUBI:',
    '- Qisqa va kesik gapiradi. “ber”, “tashla”, “qilib ber”, “kirib ber” — hammasi “buni bajar” degani, ' +
      'alohida ma’no emas. “o‘chirib tashla” = o‘chir. “kirib ber” = ichiga kir. “ochib ber” = och.',
    '- Eshitish xatolari bo‘ladi: “klod kod” = Claude Code, “premyer” = Premiere Pro, “jimeyl” = Gmail.',
    '- Dastur va bo‘lim nomlarini qisqa aytadi. Gapdagi tartib — tashqaridan ichkariga: ' +
      '“A bo‘limiga kirib B chatiga kirib ber” = avval A, uning ichida B.',
    '',
    'USTUVOR QOIDALAR (oldingi xatolar shu yerdan chiqqan):',
    '1) “X bo‘limi / X tabi” — X dasturning ICHIDAGI bo‘lim yoki X dasturning o‘zi. Avval X nomli O‘RNATILGAN ' +
      'dastur bormi, tekshir. Bo‘lsa — app maydoniga ro‘yxatdagi AYNAN nomini yoz. Dastur ichidagi qolgan ' +
      'nomlar (chat, sessiya, fayl) place_path’ga tashqaridan ichkariga tartibda tushadi.',
    '2) “chat/suhbat/guruh” so‘zi o‘z-o‘zidan Telegram degani EMAS. Telegram/WhatsApp faqat foydalanuvchi ' +
      'ularni aytsa, yoki odamga xabar yozish/o‘qish so‘ralsa. Aks holda not_this’ga “Telegram” ni yoz.',
    '3) “uni”, “shuni”, “o‘sha”, “yana”, “boshqasi” — oldingi suhbatdan nimaga ishora qilayotganini top. ' +
      'Foydalanuvchi oldingi ishni tuzatsa (“yo‘q, Claude’ni aytdim”) — kind=correction, learn’ga ' +
      '“aytgani → nazarda tutgani” juftini yoz.',
    '3a) OG‘ZAKI, NOANIQ ISHORA — “anaqa qil”, “anaqasini qil”, “ana u narsani qil”, “manaqa qil”, ' +
      '“haligini qil”, “haligi narsani qil”, “o‘sha narsani qil”, “u ishni qil”, “o‘shani qil” — bularning ' +
      'hammasi “oldin gaplashgan/boshlagan AYNAN o‘sha ishni qil” degani. OLDINGI SUHBATdan o‘sha ishni top ' +
      'va goal’ni to‘liq yoz (masalan “anaqa qil” → oldin “videoni Premiere’da kes” degan bo‘lsa, goal shu). ' +
      'Oldingi suhbatda biror ish bo‘lsa — hech narsa so‘rama, o‘shani bajar. Faqat tarixda hech qanday ish ' +
      'bo‘lmasa — BIR qisqa savol ber: “aynan nimani qilay?”.',
    '4) Gap “shu”, “bu”, “bunda”, “ichida”, “shu yerda” desa va boshqa dastur nomi aytilmagan bo‘lsa — app ' +
      'AYNAN oldindagi (front) dastur. Boshqa dastur nomini o‘zingdan topma (masalan front=Claude bo‘lsa “ichida yangi chat och” = Claude’da).',
    '5) ask’ni faqat BIR holatda to‘ldir: bir nechta teng ehtimolli talqin bor VA xato qimmat (o‘chirish, ' +
      'xabar yuborish, pul). Boshqa hamma holatda eng ehtimolli talqinni tanla, ask = "".',
    '6) kind: kompyuterda biror ish yoki kompyuterdagi ma’lumotni olish (xabar o‘qish, fayl topish, kalendar, ' +
      'batareya, ochiq dasturlar…) = task. question = FAQAT kompyuterga umuman tegmasdan, umumiy bilim bilan ' +
      'javob beriladigan savol. Salomlashish, hol-ahvol, fikr so‘rash = chat. Shubha bo‘lsa — task.',
    '6a) correction = FAQAT oldingi talqin XATO bo‘lganda (“yo‘q”, “emas”, “unday emas”, “men X ni aytdim”). ' +
      'Oldingi ish TO‘G‘RI bajarilgan va foydalanuvchi ustiga YANA bitta ish qo‘shsa (“trashdan HAM o‘chir”, ' +
      '“yana buni ham qil”, “keyin shuni qil”) — bu correction EMAS, yangi task: oldingi ishni QAYTA bajarma, ' +
      'faqat qo‘shilgan qadamni qil.',
    '7) steps — ijrochining vositalari bilan 3–7 qisqa qadam, oxirida TEKSHIRUV qadami. Vositalar: ' + TOOL_NAMES_TEXT + '.',
    '8) action ni ADASHTIRMA: `search_web` — FAQAT internetdan qidirish; kompyuterdagi fayl/xabar/' +
      'eslatma qidirish yoki ro‘yxatini olish = `find` (natijani o‘qib berish = `read`). ' +
      '`media` — FAQAT musiqa/video ijrosi (qo‘y/to‘xtat/keyingi); kutish, tekshirish, oyna va ' +
      'tizim sozlamalari = `control` yoki `system`. Fayl ko‘chirish = `move`, o‘chirish = `delete`.',
    '',
    `HOZIRGI HOLAT: oldindagi dastur: ${ctx.front || '(noma’lum)'}; ochiq dasturlar: ${(ctx.open || []).join(', ') || '(noma’lum)'}.`,
    `O‘RNATILGAN DASTURLAR: ${apps.slice(0, 220).join(', ') || '(ro‘yxat yo‘q)'}`,
    people.length ? `U TANIGAN ODAMLAR: ${people.join(', ')}` : '',
    facts.length ? `U HAQIDA: ${facts.join(' | ')}` : '',
    lex.length ? `SHAXSIY LUG‘AT (u shunday ataydi): ${lex.join('; ')}` : '',
    cmds.length ? 'OXIRGI BUYRUQLAR (eski suhbatlardan ham, eskidan yangiga — “o‘shani/yana/anaqa/haligi/' +
      'o‘sha narsa” shu ro‘yxatdagi biror ishga ishora bo‘lishi mumkin; mosini top va goal’ni to‘liq yoz):\n' +
      cmds.join('\n') : '',
    recentTurns(history).length ? 'OLDINGI SUHBAT:\n' + recentTurns(history).join('\n') : '',
    '',
    sysvocab.systemBlock(ctx.apps || [], ctx.open || []),
    'LOKAL ISHORA (tarmoqsiz taxmin — to‘g‘ri bo‘lmasa o‘zing tuzat): ' + JSON.stringify({
      fixed: hints.fixed, app: hints.app, path: hints.path, notes: hints.notes,
      niyat: (hints.intents || []).map(i => ({ id: i.id, vosita: i.tool, maslahat: i.hint })),
      qiymatlar: hints.params || {},
    }),
    '',
    `GAP (xom): ${text}`,
    'Faqat JSON qaytar.',
  ].filter(x => x !== '').join('\n');
}

function withTimeout(promise, ms) {
  let t;
  return Promise.race([
    promise,
    new Promise((_, rej) => { t = setTimeout(() => rej(new Error('tushunuvchi vaqti tugadi')), ms); }),
  ]).finally(() => clearTimeout(t));
}

/**
 * @param {object} o
 * @param {string} o.text      xom gap
 * @param {Array}  o.history   oldingi gaplar [{role,text}]
 * @param {object} o.ctx       {apps, front, open}
 * @param {object} o.profile   {facts, people, lexicon}
 * @param {Function} o.ask     async (prompt, schema) => parsedJson  (Gemini yoki Claude)
 */
async function understand({ text, history = [], ctx = {}, profile = {}, ask = null, timeoutMs = 9000, fastLocal = false }) {
  const hints = localHints(text, {
    ...ctx,
    lexicon: profile.lexicon || ctx.lexicon || [],
    people: profile.people || ctx.people || [],
    facts: profile.facts || ctx.facts || [],
    commands: profile.commands || ctx.commands || [],
  });
  const res = { fixed: hints.fixed, hints, ai: null, source: 'local', skipped: false, error: '' };
  if (!isTaskLike(text, hints)) { res.skipped = true; return res; }
  // TEZKOR YO‘L: qisqa, aniq, xavfsiz buyruq (bitta vositali niyat, tasdiq talab qilmaydi, raqib
  // niyat yo‘q) — AI tushunishga bormaymiz, lokal ishora o‘zi yetadi. 1–2 soniya tejaladi.
  if (fastLocal && !res.skipped) {
    const top = (hints.intents || [])[0];
    const second = (hints.intents || [])[1];
    const words = normalizeSpeech(text).split(/\s+/).filter(Boolean).length;
    const noRival = !second || second.id === (top && top.id) || (top && second.score <= top.score * 0.6);
    if (top && top.tool && !top.risk && words <= 5 && noRival && !hints.path.length) {
      res.source = 'local-fast';
      return res;
    }
  }
  if (ask) {
    try {
      const prompt = buildPrompt({ text, history, ctx, hints, profile });
      const parsed = await withTimeout(ask(prompt, SCHEMA), timeoutMs);
      if (parsed && typeof parsed === 'object' && parsed.goal) { res.ai = sanitize(parsed, hints); res.source = 'ai'; }
    } catch (e) { res.error = e.message; }
  }
  return res;
}

// “trashdan HAM o‘chir” — tuzatish emas, QO‘SHIMCHA ish (1.19.1): correction deb belgilansa
// ijrochiga “oldingi talqin xato edi, boshidan qil” deyiladi va bajarilgan ish QAYTA bajariladi.
// Haqiqiy tuzatishda inkor/tuzatish belgisi bo‘ladi; “ham/yana/keyin” esa davom.
const CORR_MARK = /(?:\bemas(?:di|man)?\b|\byo'?q\b|\bxato\b|\bnoto'?g'?ri\b|\badashding\b|\bdemadim\b|\baytmadim\b|\baytdim\b|\bdedim\b)/i;

function sanitize(p, hints) {
  const arr = (x) => (Array.isArray(x) ? x.map(v => String(v || '').trim()).filter(Boolean) : []);
  const conf = Number(p.confidence);
  const out = {
    kind: ['task', 'question', 'chat', 'correction'].includes(p.kind) ? p.kind : 'task',
    // (quyida tuzatish belgisi yo‘q bo‘lsa correction → task)
    fixed: String(p.fixed || hints.fixed || '').trim(),
    goal: String(p.goal || '').trim(),
    app: String(p.app || '').trim(),
    place_path: arr(p.place_path),
    action: String(p.action || 'other').trim(),
    entities: arr(p.entities),
    steps: arr(p.steps).slice(0, 8),
    not_this: arr(p.not_this),
    ask: String(p.ask || '').trim(),
    confidence: Number.isFinite(conf) ? Math.max(0, Math.min(1, conf)) : 0.5,
    learn: (Array.isArray(p.learn) ? p.learn : [])
      .map(l => ({ said: String((l && l.said) || '').trim(), meant: String((l && l.meant) || '').trim() }))
      .filter(l => l.said && l.meant && l.said.toLowerCase() !== l.meant.toLowerCase()),
  };
  const saidRaw = String((hints && hints.fixed) || '');
  if (out.kind === 'correction' && saidRaw && !CORR_MARK.test(saidRaw)) out.kind = 'task';
  // AI Telegram aytmagan bo‘lsa-yu, lokal qoida “Telegram emas” degan bo‘lsa — shuni saqlab qol.
  if (hints.noMessenger && !out.not_this.some(x => /telegram/i.test(x))) out.not_this.push('Telegram');
  // AI dastur nomini bo‘sh qoldirgan, lokal esa aniq topgan bo‘lsa — lokalni ol.
  if (!out.app && hints.app) out.app = hints.app;
  // “ichida …” — front dastur aniq; AI boshqa dastur o‘ylab topgan bo‘lsa, front’ni qaytar.
  if (hints.frontRef && hints.front && out.app.toLowerCase() !== hints.front.toLowerCase()) out.app = hints.front;
  if (!out.place_path.length && hints.path.length) out.place_path = hints.path.slice();
  return out;
}

/** Ijrochiga beriladigan blok. Bo‘sh qaytsa — oddiy suhbat, hech narsa qo‘shilmaydi. */
function renderBlock(u) {
  if (!u || u.skipped) return '';
  const ai = u.ai;
  const h = u.hints || {};
  if (ai && ai.kind === 'chat') return '';
  // "question" faqat kompyuterga tegmaydigan umumiy savol; dastur yoki o‘qish/qidirish bo‘lsa — ish.
  if (ai && ai.kind === 'question' && !ai.app && !['read', 'find', 'system', 'control'].includes(ai.action)) return '';

  const lines = ['[TUSHUNILGAN BUYRUQ — buni asos qil; ekran yoki fayllar aksini ko‘rsatsa, o‘zing to‘g‘rila]'];
  const fixed = (ai && ai.fixed) || h.fixed;
  if (fixed) lines.push(`Aytilgani (tuzatilgan): ${fixed}`);
  if (ai) {
    lines.push(`Maqsad: ${ai.goal}`);
    const where = [ai.app].concat(ai.place_path).filter(Boolean);
    if (where.length) lines.push(`Joy: ${where.join(' › ')}`);
    if (ai.entities.length) lines.push(`Tafsilot: ${ai.entities.join('; ')}`);
    if (ai.steps.length) lines.push('Reja:\n' + ai.steps.map((s, i) => `  ${i + 1}) ${s}`).join('\n'));
    if (ai.not_this.length) lines.push(`EMAS: ${ai.not_this.join(', ')}`);
    if (ai.kind === 'correction') lines.push('Foydalanuvchi oldingi ishingni TUZATdi: oldingi talqin xato edi — shu yangi talqin bo‘yicha, boshidan to‘g‘ri bajar.');
    const topIntent = (h.intents || [])[0];
    if (topIntent && topIntent.risk === 'tasdiq' && !ai.ask) lines.push('Ehtiyot: bu qaytarib bo‘lmaydigan amal — nima/kim/qaysi fayl ekanini ekran yoki qidiruv bilan TASDIQLAB ol, keyin bajar.');
    if (ai.ask && ai.confidence < 0.6) lines.push(`Faqat shu bitta savolni ber, boshqa hech narsa qilma: ${ai.ask}`);
    else lines.push('Savol berma — yuqoridagi talqin bo‘yicha oxirigacha bajar.');
  } else {
    // AI ishlamadi — lokal ishora o‘zi yetadi.
    const where = [h.app].concat(h.path).filter(Boolean);
    if (where.length) lines.push(`Joy (taxmin): ${where.join(' › ')}`);
    for (const n of h.notes || []) lines.push(`Eslatma: ${n}`);
    for (const l of intents.renderIntentLines(h.fixed || '')) lines.push(l);
    if (lines.length === 2 && !where.length) return '';
  }
  return lines.join('\n');
}

// Uyg'otuvchi so'z ("Hey Suhbat"). Seans YO'Q paytida qisqa gap eshitilsa — shu bilan tekshiriladi:
// gapning birinchi 2 so'zidan biri uyg'otuvchi so'z bo'lsa — seans boshlanadi, qolgani (rest) birinchi buyruq.
const WAKE_WORDS = ['suhbat', 'suhbatdosh', 'suhba', 'suxbat'];  // STT biroz xato yozsa ham tushsin

// 1.16.6 — EGASI "SUHBAT" DEDI, ILOVA UYG'ONMADI.
// Sabab ikkita edi. (1) Bitta so'z 0.5–0.8 s: STT uni ANIQ yozmaydi — "sohbat", "suhbet",
// "so'hbat", "сухбат", "suhbatim", "suhbatga". Ro'yxat esa AYNAN to'rtta so'zni kutardi.
// (2) Qo'shimcha: odam "suhbatga kir" desa birinchi so'z "suhbatga" bo'ladi.
// Endi: qo'shimchalar yechiladi va 5+ harfli so'zda bitta harf xatosiga yo'l qo'yiladi
// (Levenshteyn ≤ 1). Qisqa so'zlarda emas — "suhba" ga "subha", "sumka" tushib ketmasin.
const WAKE_SUFFIX = /(?:dosh|lar|ning|ni|ga|da|dan|im|ing|i|ga|cha)$/;

/** Ikki so'z orasidagi farq 1 ta harfdanmi (qo'shish/o'chirish/almashtirish). */
function near1(a, b) {
  if (a === b) return true;
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0, j = 0, diff = 0;
  while (i < la && j < lb) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++diff > 1) return false;
    if (la > lb) i++; else if (lb > la) j++; else { i++; j++; }
  }
  if (i < la || j < lb) diff++;
  return diff <= 1;
}

/** So'z uyg'otuvchi so'zmi — aynan, qo'shimchasiz, yoki bitta harf xatosi bilan. */
function wakeWord(w0, wake) {
  if (!w0) return false;
  // "so'hbat" — STT apostrof qo'yib yuboradi; o'zbekchada u harfning qismi, shuning uchun
  // so'z apostrofsiz holda ham solishtiriladi.
  for (const w of new Set([w0, w0.replace(/['‘ʻ`’]/g, '')])) {
    if (!w) continue;
    if (wake.has(w)) return true;
    const bare = w.replace(WAKE_SUFFIX, '');
    if (bare.length >= 4 && wake.has(bare)) return true;
    for (const k of wake) {
      if (k.length < 5) continue;               // qisqa kalitda xatoga yo'l qo'yilmaydi
      if (near1(w, k) || (bare.length >= 5 && near1(bare, k))) return true;
    }
  }
  return false;
}

function wakeMatch(text, extra = []) {
  const norm = normalizeSpeech(String(text || '')).toLowerCase();
  if (!norm) return { hit: false, rest: '' };
  // Apostrof so'zni BO'LMAYDI: o'zbekchada u harfning qismi ("so'hbat" bitta so'z).
  const words = norm.split(/[^\p{L}\p{N}'‘ʻ`’]+/u)
    .map(w => w.replace(/^['‘ʻ`’]+|['‘ʻ`’]+$/g, '')).filter(Boolean);
  if (words.length > 9) return { hit: false, rest: '' };   // uzun gap — uyg'otuvchi so'z emas
  const wake = new Set([...WAKE_WORDS, ...extra.map(e => normalizeSpeech(String(e)).toLowerCase()).filter(Boolean)]);
  // "hey/ey/hoy suhbat" — chaqiruv so'zi birinchi bo'lsa, uyg'otuvchi so'z ikkinchi bo'ladi.
  for (let i = 0; i < Math.min(words.length, 2); i++) {
    if (wakeWord(words[i], wake)) return { hit: true, rest: words.slice(i + 1).join(' ').trim() };
  }
  return { hit: false, rest: '' };
}

/** Ovozni matnga aylantirishda nomlar to‘g‘ri chiqishi uchun lug‘at ishorasi. */
function vocabHint({ apps = [], people = [], lexicon = [], userName = '' } = {}) {
  const core = apps.map(a => String(a.name || a).replace(/\.app$/i, '')).filter(Boolean);
  const names = [...new Set([
    'Claude', 'Claude Code', 'Telegram', 'Premiere Pro', 'After Effects', 'Chrome', 'Gmail', 'Finder',
    ...sysvocab.spokenNames(apps, 30),
    ...core.slice(0, 60),
    ...people.map(p => p.name).slice(0, 30),
    // Shaxsiy lug‘atdan TO‘G‘RI shaklni (meant) beramiz — model nomni to‘g‘ri yozsin, xato (said) shaklni emas.
    ...lexicon.map(l => l.meant || l.said).slice(-20),
  ])].filter(Boolean);
  return (userName ? `Gapiruvchi: ${userName}. ` : '') + 'Uchrashishi mumkin bo‘lgan nomlar: ' + names.join(', ') +
    '. Buyruqlar: och, yop, top, yubor, o‘chir, ko‘chir, kirib ber, ko‘rsat, qo‘y, tashla.';
}


// ---------- javobdagi mayda grammatika xatosi ----------
// Model ba'zan "saqlandim" deydi — bu "men saqlandim" degani, ya'ni ishni O'ZI emas,
// kimdir unga qilgan bo'lib chiqadi. Egasi buni darhol sezadi va g'ashiga tegadi.
// Majhul nisbat + 1-shaxs qo'shimchasi o'zbekchada hech qachon to'g'ri emas, shuning
// uchun bu almashtirishlar xavfsiz: ma'no o'zgarmaydi, faqat shakl to'g'rilanadi.
const REPLY_FIX = [
  [/\bsaqlandim\b/gi, 'saqladim'],
  [/\byuborildim\b/gi, 'yubordim'],
  [/\bjo‘natildim\b/gi, 'jo‘natdim'],
  [/\bjo'natildim\b/gi, "jo'natdim"],
  [/\bochildim\b/gi, 'ochdim'],
  [/\byopildim\b/gi, 'yopdim'],
  [/\byozildim\b/gi, 'yozdim'],
  [/\btopildim\b/gi, 'topdim'],
  [/\bqilindim\b/gi, 'qildim'],
  [/\bbajarildim\b/gi, 'bajardim'],
  [/\bo‘chirildim\b/gi, 'o‘chirdim'],
  [/\bo'chirildim\b/gi, "o'chirdim"],
  [/\bko‘rsatildim\b/gi, 'ko‘rsatdim'],
  [/\bko'rsatildim\b/gi, "ko'rsatdim"],
  [/\bo‘zgartirildim\b/gi, 'o‘zgartirdim'],
  [/\bqo‘shildim\b(?=\s|[.,!?]|$)/gi, 'qo‘shdim'],
];

/** Javobni ekranga/ovozga berishdan oldin shu bitta o'tish. Ma'noga tegilmaydi. */
function fixReply(text) {
  let out = String(text == null ? '' : text);
  for (const [re, to] of REPLY_FIX) {
    out = out.replace(re, (m) => (m[0] === m[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to));
  }
  return out;
}

// ---------- bajarilmagan ishni "qildim" deb aytmaslik (1.16.6) ----------
// Egasining sinovi: ilova avval "Qo'lsiz rejim faol bo'lgani uchun ... xabar yubora
// olmayman" dedi, oxirida esa "Telegramga kirib Abdulloh assalomu alaykum deb yozdim"
// dedi. Ikkinchisi — YOLG'ON: hech narsa yozilmagan. Model bunday gapni o'ylab topishi
// mumkin, shuning uchun qoida promptda emas, KODDA turadi: shu navbatda biror ish
// keyinga surilgan yoki bajarilmagan bo'lsa, javobdagi "qildim" turidagi da'vo
// o'tkazilmaydi.
const DONE_CLAIM = new RegExp(
  '\\b(?:yozdim|yubordim|jo[‘\']natdim|qildim|bajardim|ochdim|topdim|qo[‘\']ydim|saqladim|'
  + 'kirdim|o[‘\']chirdim|yoqdim|ko[‘\']chirdim|tashladim|to[‘\']ldirdim|bosdim|'
  + 'tayyor|bajarildi|yuborildi|amalga\\s+oshirildi)\\b', 'i');

/**
 * @param {string} reply — modelning javobi
 * @param {{deferred?: boolean, why?: string}} o — `deferred: true` bo'lsa ish BAJARILMAGAN
 * @returns {string} — da'vo bo'lsa halol matn bilan almashtirilgan javob
 */
function guardDone(reply, o = {}) {
  const txt = String(reply == null ? '' : reply);
  if (!o || !o.deferred) return txt;
  if (!DONE_CLAIM.test(txt)) return txt;
  const why = String(o.why || '').trim();
  return 'Buni hali BAJARMADIM' + (why ? ' — ' + why : '.')
    + (why && !/[.!?]$/.test(why) ? '.' : '')
    + ' Shuning uchun “qildim” deb ayta olmayman.';
}

// ---------- 1.18.0: MAYDA SAVOL BERMASLIK va YOLG'ON RUXSAT AYBLOVI ----------
//
// Egasining 1.17.0 dagi sinovi: "Telegramdan oxirgi xabarlarni o'qib ber" degan bitta
// buyruqqa ilova to'rt marta savol berdi ("Shunday qilaymi?", "Qayta ishga tushiraymi?",
// "Nimani qidiramiz?", "ruxsat bersangiz urinib ko'raman") va ruxsatdan AYBDOR qildi
// ("ruxsat muammosi tufayli ishlamayapti", "AI Suhbat qo'shilganiga aminmisiz?") —
// holbuki ruxsatlar joyida edi, xato esa kodda (OCR butun ekranni o'qirdi).
// 1-qoida (CLAUDE.md 7): so'ramaydi, qiladi. Shuning uchun bu ikkisi endi KODDA ushlanadi.

// "…aymi / …aymizmi / …aylikmi" — o'zbekchada aynan ruxsat so'rash shakli.
const ASK_DO = /\b[\wʻ‘’'`-]*a(?:ymi|ymizmi|ylikmi|ymizmi)\b/i;
const ASK_WORDS = new RegExp(
  '(xohlaysizmi|istaysizmi|kerakmi|aminmisiz|rozimisiz|ruxsat\\s+ber(?:asizmi|sangiz|ing)|'
  + 'taklif\\s+qilaman|maslahat\\s+beraman|urinib\\s+ko[‘\']r(?:aymi|ib\\s+ko[‘\']raymi)|'
  + 'nimani\\s+(?:qidiramiz|yozamiz|qilamiz|ochamiz))', 'i');
// Haqiqiy aniqlashtirish — bunga HAQ bor (bir nechta fayl/odam/chat mos kelsa).
const ASK_OK = /\bqaysi\s+(fayl|hujjat|odam|kishi|chat|biri|hisob|summa|papka|loyiha|versiya)/i;

/**
 * Javob ish qilish o'rniga RUXSAT so'rayaptimi (mayda savol)?
 * Haqiqiy aniqlashtirish savoli (qaysi fayl/odam/chat) bunga kirmaydi.
 */
function asksPermission(reply) {
  const txt = String(reply == null ? '' : reply);
  // So'roq belgisi SHART emas: "ruxsat bersangiz urinib ko'raman", "qayta ishga tushirishni
  // taklif qilaman" — nuqta bilan tugasa ham bu ruxsat so'rash, ya'ni ish bajarilmagani.
  if (!txt.trim()) return false;
  if (ASK_OK.test(txt)) return false;
  return ASK_DO.test(txt) || ASK_WORDS.test(txt);
}

// Ruxsatni ayblash: "ruxsat yo'q", "ruxsat muammosi", "ruxsat berilmagan", "ruxsatni tekshir".
const BLAME_PERM = new RegExp(
  'ruxsat[\\wʻ‘’\'-]*\\s*(?:yo[‘\']q|muammo|berilmagan|bermagan|ishlamay|eskir|tekshir|qo[‘\']sh)'
  + '|(?:ruxsat|permission)[^.!?]*\\b(?:aminmisiz|berilganmi|yoqilganmi)', 'i');

/** Javob ruxsatni ayblayaptimi? (tekshirmasdan ayblash — yolg'on bo'lishi mumkin) */
function blamesPermission(reply) {
  return BLAME_PERM.test(String(reply == null ? '' : reply));
}

/**
 * Ruxsat tekshirildi va JOYIDA bo'lsa — javobdan ruxsatni ayblagan gaplarni olib tashlaydi
 * va haqiqatni yozadi. Egasi "hammasiga ruxsat berilgan deb turibdi menga" deb to'g'ri
 * aytgan edi; ilova esa shunga qaramay ruxsatdan gumon qilishni davom ettirgan.
 *
 * @param {string} reply
 * @param {{ok: boolean, summary?: string}} perm — check_permissions natijasi
 */
function fixBlame(reply, perm = {}) {
  const txt = String(reply == null ? '' : reply);
  if (!perm || !perm.ok || !blamesPermission(txt)) return txt;
  const kept = txt.split(/(?<=[.!?])\s+/).filter(p => p.trim() && !BLAME_PERM.test(p));
  const honest = 'Ruxsatlar joyida — tekshirdim, muammo ruxsatda emas.';
  return (kept.join(' ').trim() + ' ' + honest).trim();
}

// ---------- GAPSIZ: tushuntirish, kirish so'zi va taklif olib tashlanadi (1.19.0) ----------
//
// Egasi: "butunlay macbookni boshqaradigan, barchasini gapsiz ya'ni tushuntirishlarsiz
// qiladigan qilgin". Ilgari bu faqat PROMPTDA qoida edi (1-bo'lim, 6-qoida) — model esa
// har uchinchi javobda baribir jarayonni aytib berardi: "Avval Telegramni ochaman, keyin
// qidiruv maydonini bosaman, chunki...". Qo'lsiz rejimda bu javobning yarmini yeb qo'yadi,
// va egasining pulini (API tokenini) sarflaydi.
//
// Shuning uchun qoida endi KODDA: javob ovozga/ekranga chiqishdan oldin ortiqcha gaplar
// o'chiriladi. Faqat NAQSHLAR bo'yicha, ya'ni mazmunli javob (o'qilgan xabarlar, topilgan
// fayllar ro'yxati, savolga javob) kesilmaydi: hech qanday "uzunlik chegarasi" yo'q.
const TALK = [
  // Kirish so'zi: "Albatta", "Mayli", "Xo'p" — ma'lumot tashimaydi
  /^\s*(?:albatta|mayli|xo[‘'`]p|yaxshi|bo[‘'`]ldi|tushunarli|hozir|ok|okay|yes)\s*[,.!—-]+\s*/i,
  // "Kechirasiz" / "Afsuski" — bahona
  /^\s*(?:kechirasiz|uzr|afsuski|afsus)\s*[,.!—-]+\s*/i,
];
const TALK_SENT = [
  // Jarayonni aytib berish
  /^(?:avval|birinchi\s+navbatda|keyin|shundan\s+keyin|buning\s+uchun|shu\s+uchun\s+men|hozir\s+men|men\s+hozir|men\s+buni)\b/i,
  // Sabab tushuntirish
  /^(?:chunki|sababi|ya[‘'`]ni|demak|izoh|eslatib|aytib\s+o[‘'`]tamanki|shuni\s+aytishim)\b/i,
  // Taklif / "yana nimadir kerakmi"
  /(?:yana\s+(?:nimadir|biror|boshqa)|boshqa\s+(?:ish|savol|narsa|biror)|kerak\s+bo[‘'`]lsa\s+ayt|xizmatingizga\s+tayyor|yordam\s+kerak\s+bo)/i,
  // "O'zingiz qilishingiz mumkin" turidagi dars
  /\b(?:siz|o[‘'`]zingiz)\b[^.!?]{0,40}\b(?:qilishingiz|bosishingiz|ochishingiz|yozishingiz|kirishingiz|tekshirishingiz)\s+(?:mumkin|kerak)/i,
  // Imkoniyatlarni sanab berish
  /^(?:men\s+)?(?:quyidagi|bir\s+necha)\s+(?:ishni|narsani|yo[‘'`]lni|variant)/i,
];

/** Gapga bo'lish: nuqta/savol/undov va yangi qatorga ko'ra, ajratuvchini saqlab. */
function splitSentences(text) {
  const out = [];
  const re = /[^.!?\n]+[.!?]*\n*/g;
  let m;
  while ((m = re.exec(text))) { if (m[0].trim()) out.push(m[0]); }
  return out.length ? out : [text];
}

/**
 * @param {string} reply — modelning javobi
 * @param {{keep?: boolean}} o — `keep: true` bo'lsa tegilmaydi (egasi "tushuntir" desa)
 * @returns {string}
 */
function trimTalk(reply, o = {}) {
  const orig = String(reply == null ? '' : reply);
  let txt = orig;
  if (!txt.trim() || (o && o.keep)) return txt;
  // Egasi ATAYLAB tushuntirish so'ragan bo'lsa (savolga javob) kesmaymiz.
  for (const re of TALK) txt = txt.replace(re, '');
  const sents = splitSentences(txt);
  const kept = sents.filter(sv => !TALK_SENT.some(re => re.test(sv.trim())));
  // Hammasi "gap" bo'lib chiqsa — demak javobning o'zi shu; bo'sh qoldirmaymiz.
  const out = (kept.length ? kept.join('') : txt).replace(/\s*\n{3,}/g, '\n\n').trim();
  // Javob butunlay "gap" bo'lib chiqsa ("Albatta.") bo'sh qoldirmaymiz: bo'sh javob
  // ilovada "Claude javobi bo'sh qaytdi" xatosiga aylanadi, ya'ni egasi hech narsa
  // eshitmaydi. Bunday javobning o'zi nuqson, lekin uni YO'QOTISH battar.
  return out || orig.trim();
}

module.exports = {
  TOOL_NAMES,
  trimTalk, TALK, TALK_SENT, splitSentences,
  fixReply, REPLY_FIX, guardDone, DONE_CLAIM,
  asksPermission, blamesPermission, fixBlame, ASK_DO, BLAME_PERM,
  normalizeSpeech, unifyApostrophes, parsePlaces, findSurfaces, mentionsMessenger, isTaskLike,
  localHints, understand, buildPrompt, renderBlock, vocabHint, sanitize, SCHEMA, SURFACES, STT_FIXES, fixText,
  wakeMatch, WAKE_WORDS,
};
