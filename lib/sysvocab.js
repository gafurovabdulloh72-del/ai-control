'use strict';
// Tizimni o‘rganish: shu Mac’da NIMA o‘rnatilgani va odam ularni qanday ATAYDI.
// Odam “xrom”, “vatsap”, “brauzer”, “kapkat”, “montaj dasturi” deydi — aniq dastur nomi emas.
// Bu modul o‘rnatilgan dasturlar ro‘yxatidan (1) turkumlar (brauzer, xabarlashuv, montaj…),
// (2) so‘zlashuv nomlari → shu Mac’dagi AYNAN dastur, (3) ijrochi uchun “TIZIM” blokini quradi.
// Tarmoqsiz, tez; ro‘yxat o‘zgarsa (yangi dastur o‘rnatilsa) o‘zi yangilanadi.
const idx = require('./mac-index');
const { norm } = require('./intents');

// Turkum: nom namunasi (o‘rnatilgan dastur nomiga), odam aytadigan so‘zlar, so‘zning o‘zi dasturga ishora qiladimi.
const KINDS = {
  browser: { label: 'brauzer', apps: /chrome|safari|firefox|\barc\b|brave|edge|opera|yandex browser|vivaldi/i,
    say: ['brauzer', 'bruzer', 'browser', 'brauzir', 'internet brauzer'], direct: true },
  messenger: { label: 'xabarlashuv', apps: /telegram|whatsapp|signal|viber|messages|messenger|discord|slack|wechat/i,
    say: ['messenjer', 'messenger', 'xabarlashuv dasturi'], direct: false },
  mail: { label: 'pochta', apps: /^mail$|outlook|spark|airmail|thunderbird|gmail/i,
    say: ['pochta', 'poshta', 'pochtam', 'imeyl dasturi', 'email dasturi', 'mail'], direct: true },
  notes: { label: 'qaydlar', apps: /^notes$|notion|obsidian|bear|evernote|craft|simplenote/i,
    say: ['qaydlar', 'zametka', 'zametki', 'bloknot', 'daftar', 'notes'], direct: true },
  calendar: { label: 'kalendar', apps: /calendar|fantastical|busycal/i,
    say: ['kalendar', 'kalendarim', 'taqvim', 'calendar'], direct: true },
  reminders: { label: 'eslatmalar', apps: /reminders|things|todoist|ticktick|omnifocus/i,
    say: ['eslatmalar', 'eslatmalarim', 'reminders'], direct: true },
  music: { label: 'musiqa', apps: /^music$|spotify|yandex music|vox|deezer|tidal|soundcloud/i,
    say: ['pleyer', 'muzika pleyeri'], direct: false },
  editor: { label: 'kod muharriri', apps: /visual studio code|cursor|xcode|sublime|\bzed\b|webstorm|pycharm|intellij|nova|atom/i,
    say: ['kod muharriri', 'muharrir', 'editor', 'kod editor'], direct: true },
  terminal: { label: 'terminal', apps: /terminal|iterm|warp|kitty|alacritty|hyper/i,
    say: ['terminal', 'konsol', 'buyruq qatori'], direct: true },
  video_edit: { label: 'montaj', apps: /premiere|final cut|davinci|capcut|imovie|filmora|after effects|media encoder/i,
    say: ['montaj dasturi', 'montaj programmasi', 'video muharrir'], direct: true },
  image_edit: { label: 'rasm tahrir', apps: /photoshop|pixelmator|affinity|gimp|lightroom|illustrator|sketch|figma|canva/i,
    say: ['rasm dasturi', 'rasm muharriri', 'dizayn dasturi'], direct: true },
  video_call: { label: 'video qo‘ng‘iroq', apps: /zoom|teams|meet|facetime|skype|webex/i,
    say: ['video aloqa dasturi'], direct: false },
  files: { label: 'fayllar', apps: /^finder$/i, say: ['fayl menejer', 'fayllar dasturi'], direct: true },
  settings: { label: 'sozlamalar', apps: /system settings|system preferences/i,
    say: ['sozlamalar', 'nastroyki', 'sozlamalarni', 'settings'], direct: true },
  documents: { label: 'hujjat', apps: /^pages$|^numbers$|^keynote$|microsoft word|microsoft excel|powerpoint|libreoffice|google docs/i,
    say: ['hujjat dasturi', 'word dasturi', 'ofis dasturi'], direct: false },
  viewer: { label: 'ko‘ruvchi', apps: /preview|quicktime|vlc|iina|infuse/i,
    say: ['video pleyer', 'ko‘ruvchi'], direct: false },
  ai: { label: 'AI yordamchi', apps: /claude|chatgpt|gemini|copilot|perplexity/i,
    say: ['ai dastur', 'sun’iy intellekt dasturi'], direct: false },
};

// So‘zlashuv/talaffuz → izlanadigan nom (mac-index.resolveApp shu nom bilan o‘rnatilganlardan topadi).
// Ovozdan matnga chiqqanda shu xatolar bo‘ladi; kirill yozuvi norm() orqali lotinga o‘tadi.
const SPOKEN = {
  xrom: 'chrome', xrome: 'chrome', hrom: 'chrome', krom: 'chrome', gugl: 'chrome', 'gugl xrom': 'chrome', 'google xrom': 'chrome', 'goggle chrome': 'chrome',
  safarey: 'safari', safaria: 'safari', safarida: 'safari', 'saf': 'safari',
  vatsap: 'whatsapp', vatsapp: 'whatsapp', votsap: 'whatsapp', vatsup: 'whatsapp', uotsap: 'whatsapp', 'whats app': 'whatsapp', vhatsap: 'whatsapp',
  telega: 'telegram', telegramm: 'telegram', tg: 'telegram', telegrem: 'telegram', telegrma: 'telegram',
  kapkat: 'capcut', kepkat: 'capcut', 'kap kat': 'capcut', kapcut: 'capcut',
  fiqma: 'figma', figmaa: 'figma',
  zum: 'zoom', zom: 'zoom', 'zoom us': 'zoom.us',
  slak: 'slack', slek: 'slack',
  spotifay: 'spotify', spotifi: 'spotify', spotfy: 'spotify',
  viskod: 'visual studio code', veskod: 'visual studio code', 'vs kod': 'visual studio code', 'vs code': 'visual studio code', vscode: 'visual studio code', 'viesskod': 'visual studio code', 'vi es kod': 'visual studio code',
  kursor: 'cursor',
  premyer: 'premiere', premier: 'premiere', primer: 'premiere', premiyer: 'premiere', 'premyer pro': 'premiere', pr: 'premiere', premiere: 'premiere', premera: 'premiere',
  afterefekt: 'after effects', aftereffekt: 'after effects', 'after efekt': 'after effects', ae: 'after effects', afterefekts: 'after effects',
  fotoshop: 'photoshop', fotashop: 'photoshop', foshop: 'photoshop', ps: 'photoshop', fotoshopda: 'photoshop',
  illyustrator: 'illustrator', ilustrator: 'illustrator',
  devinchi: 'davinci', davinchi: 'davinci', 'davinchi rezolv': 'davinci',
  kalendar: 'calendar', taqvim: 'calendar',
  eslatmalar: 'reminders', eslatma: 'reminders', qaydlar: 'notes', zametka: 'notes', zametki: 'notes', bloknot: 'notes',
  pochta: 'mail', poshta: 'mail', imeyl: 'mail',
  sozlamalar: 'system settings', nastroyki: 'system settings', nastroyka: 'system settings',
  terminal: 'terminal', konsol: 'terminal',
  muzika: 'music', musiqa: 'music', 'apple musiqa': 'music',
  fayllar: 'finder', 'fayl menejer': 'finder',
  'kloud': 'claude', klod: 'claude', 'klod kod': 'claude', klaud: 'claude',
  chatjipiti: 'chatgpt', 'chat gpt': 'chatgpt', 'chat jpt': 'chatgpt',
  jemini: 'gemini', jeminay: 'gemini',
  yandeks: 'yandex', yandx: 'yandex',
  'mikrosoft vord': 'word', vord: 'word', eksel: 'excel', 'pauer point': 'powerpoint', pauerpoynt: 'powerpoint',
  nushin: 'notion', notshn: 'notion', obsidian: 'obsidian',
  'ay mesaj': 'messages', imesaj: 'messages', 'ay mesajlar': 'messages',
  fesstaym: 'facetime', feystaym: 'facetime',
  skayp: 'skype', timz: 'teams', 'maykrosoft timz': 'teams',
  disk: 'finder',
};

// Umumiy so‘zlar: “musiqa qo‘y” — Music dasturini ochish degani emas (qaysi dasturda chalinishi — ijrochi hal qiladi).
const GENERIC = new Set(['musiqa', 'muzika', 'disk', 'fayllar', 'konsol', 'apple musiqa']);

// understand.js STT_FIXES ba’zi so‘zlarni inglizcha kanonik shaklga o‘giradi (xrom→chrome, vayber→viber…).
// Shu kanonik shakllarning o‘zi ham dastur nomiga yechilsin — normalizatsiya va yechim bir-birini buzmasin.
const CANON = new Set(Object.values(SPOKEN));
for (const k of ['viber', 'discord', 'facebook', 'tiktok']) CANON.add(k);

const SUFFIX = /(?<=[a-z]{3})(?:dagi|ning|dan|ga|da|ni|ka|ki|si|qa|ni)$/;

function tokens(text) {
  return norm(text).split(/[^a-z0-9.']+/).filter(Boolean);
}

/** Shu so‘z/ibora uchun SPOKEN dan nom (qo‘shimchani olib tashlab ham sinaydi). */
function spokenCanon(phrase) {
  if (SPOKEN[phrase]) return SPOKEN[phrase];
  if (CANON.has(phrase)) return phrase;
  const stripped = phrase.replace(SUFFIX, '');
  if (stripped !== phrase && SPOKEN[stripped]) return SPOKEN[stripped];
  if (stripped !== phrase && CANON.has(stripped)) return stripped;
  return '';
}

/** O‘rnatilgan dasturlardan turkumlar: { browser: ['Google Chrome','Safari'], … } */
function categorize(apps) {
  const out = {};
  for (const a of apps || []) {
    const name = String(a.name || a);
    for (const [k, def] of Object.entries(KINDS)) {
      if (def.apps.test(name)) (out[k] = out[k] || []).push(name);
    }
  }
  return out;
}

/** Turkumning odatiy dasturi: avval ochiq turgani, bo‘lmasa birinchisi. */
function defaultFor(kind, apps, open = []) {
  const list = categorize(apps)[kind] || [];
  if (!list.length) return '';
  const openSet = new Set((open || []).map(n => String(n).toLowerCase()));
  return list.find(n => openSet.has(n.toLowerCase())) || list[0];
}

function installedByCanon(canon, apps) {
  if (!canon) return '';
  const h = idx.resolveApp(canon, apps);
  return h && h.score >= 80 ? h.app.name : '';
}

/**
 * Gapdagi so‘zlashuv nomlari va turkum so‘zlarini shu Mac’dagi dasturlarga bog‘laydi.
 * @param {string} text
 * @param {Array<{name:string}>} apps
 * @param {Array<{said:string,meant:string}>} [lexicon] foydalanuvchining shaxsiy lug‘ati
 * @returns {{apps: string[], kinds: Object<string,string>, via: Object<string,string>}}
 */
function resolveInText(text, apps, lexicon = [], open = []) {
  const res = { apps: [], kinds: {}, via: {} };
  const words = tokens(text);
  if (!words.length || !(apps || []).length) return res;
  const add = (name, via) => { if (name && !res.apps.includes(name)) { res.apps.push(name); res.via[name] = via; } };
  const lex = new Map((lexicon || []).map(l => [norm(l.said), l.meant]));

  for (let i = 0; i < words.length; i++) {
    for (let n = 3; n >= 1; n--) {
      if (i + n > words.length) continue;
      const phrase = words.slice(i, i + n).join(' ');
      const lastStripped = words.slice(i, i + n - 1).concat(words[i + n - 1].replace(SUFFIX, '')).join(' ');
      // 1) shaxsiy lug‘at (egasi o‘zi o‘rgatgan)
      for (const key of [phrase, lastStripped]) {
        if (lex.has(key)) { add(installedByCanon(lex.get(key), apps), `lug‘at: ${key}`); }
      }
      // 2) so‘zlashuv nomi
      const canon = spokenCanon(phrase) || spokenCanon(lastStripped);
      // Qisqa (2 harfli) bo‘lak odatda tasodif — lekin aniq SPOKEN qisqartmasi (ae, ps, pr, tg) ataylab aytilgan.
      if (canon && (SPOKEN[phrase] || SPOKEN[lastStripped] || !(n === 1 && phrase.length < 3))) {
        // “musiqa”, “fayllar” kabi umumiy so‘z faqat dastur so‘rovi bo‘lsa — SPOKEN dagi bevosita nomlar
        if (!GENERIC.has(phrase) && !GENERIC.has(lastStripped)) add(installedByCanon(canon, apps), `aytilishi: ${phrase}`);
      }
      // 3) turkum so‘zi (“brauzer”, “pochta”) → shu turkumning odatiy dasturi
      for (const [kind, def] of Object.entries(KINDS)) {
        if (def.say.some(w => norm(w) === phrase || norm(w) === lastStripped)) {
          const d = defaultFor(kind, apps, open);
          if (d) {
            res.kinds[kind] = d;
            if (def.direct) add(d, `turkum: ${def.label}`);
          }
        }
      }
    }
  }
  return res;
}

/** Ijrochi promptiga: shu Mac’dagi turkumlar va ochiq dasturlar. Bo‘sh ro‘yxatda — ''. */
function systemBlock(apps, open = []) {
  const cats = categorize(apps);
  const parts = [];
  for (const [kind, def] of Object.entries(KINDS)) {
    const list = cats[kind];
    if (!list || !list.length) continue;
    const shown = list.slice(0, 3).map(n => n + ((open || []).includes(n) ? ' (ochiq)' : '')).join(', ');
    parts.push(`${def.label} = ${shown}`);
  }
  if (!parts.length) return '';
  return 'BU MAC’DA (so‘zlashuvdagi nom → haqiqiy dastur): ' + parts.join('; ') +
    '. Foydalanuvchi “brauzer”, “xrom”, “vatsap”, “montaj dasturi” desa — shu ro‘yxatdagi dasturni ol, boshqasini o‘ylab topma.';
}

/** Ovoz→matn lug‘ati uchun: dastur nomlari va ularning so‘zlashuv shakllari. */
function spokenNames(apps, limit = 40) {
  const out = new Set();
  const cats = categorize(apps);
  for (const list of Object.values(cats)) for (const n of list.slice(0, 2)) out.add(n.replace(/\.app$/i, ''));
  return [...out].slice(0, limit);
}

module.exports = { KINDS, SPOKEN, categorize, defaultFor, resolveInText, systemBlock, spokenNames, spokenCanon, tokens };
