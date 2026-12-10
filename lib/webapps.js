// VEB-XIZMATLAR (1.21.0) — Mac'da DASTURI yo'q, brauzerdagi varaq.
//
// Egasi videoda Instagram Chrome'da ochiq turib "Instagramdan chiqib ket" dedi; ilova esa
// DASTURLAR ro'yxatini tekshirib "Instagram ochilgan dasturlar ro'yxatida yo'q" dedi (1.20.0).
// O'sha kamchilik bitta Instagram bilan tugamaydi: egasi kundalik ishda o'nlab shunday
// xizmatni ishlatadi (Notion, Figma, Canva, Google Docs, Uzum, Click...). Shuning uchun
// ularning hammasi BITTA jadvalda: nomi (STT xatolari bilan), manzili, turkumi.
//
// Qoida: agar shu nomli DASTUR Mac'da o'rnatilgan bo'lsa — dastur ustun (masalan Telegram,
// Spotify, Slack ilovasi bo'lishi mumkin). Bu jadval faqat "dastur topilmadi" degan yolg'on
// javobni to'xtatish uchun: ochish = open_web, yopish = close_tab.

const SERVICES = [
  // id, so'zlashuv nomlari (regex bo'lagi), manzil, turkum
  ['instagram', "instagram|insta|reels|rils|instagramm", 'https://www.instagram.com', 'ijtimoiy'],
  ['facebook', "facebook|feysbuk|fb", 'https://www.facebook.com', 'ijtimoiy'],
  ['tiktok', "tiktok|tik\\s*tok|titok", 'https://www.tiktok.com', 'ijtimoiy'],
  ['twitter', "twitter|tvitter|iks\\b|x\\.com", 'https://x.com', 'ijtimoiy'],
  ['linkedin', "linkedin|linkedln|linkdin", 'https://www.linkedin.com', 'ijtimoiy'],
  ['threads', "threads|tredz", 'https://www.threads.net', 'ijtimoiy'],
  ['pinterest', "pinterest|pinterst|pinteres", 'https://www.pinterest.com', 'ijod'],
  ['behance', "behance|behans|bihans", 'https://www.behance.net', 'ijod'],
  ['dribbble', "dribbble|dribble|dribl", 'https://dribbble.com', 'ijod'],
  ['youtube', "youtube|yutub|yutube|yutyub", 'https://www.youtube.com', 'video'],
  ['netflix', "netflix|netfliks", 'https://www.netflix.com', 'video'],
  ['vimeo', "vimeo|vimio", 'https://vimeo.com', 'video'],
  ['twitch', "twitch|tvich", 'https://www.twitch.tv', 'video'],
  ['kinopoisk', "kinopoisk|kinopoysk", 'https://www.kinopoisk.ru', 'video'],
  ['gmail', "gmail|jimeyl|jmeyl|google\\s*mail", 'https://mail.google.com', 'pochta'],
  ['gcalendar', "google\\s*(?:kalendar|calendar|kalendr)", 'https://calendar.google.com', 'reja'],
  ['gdrive', "google\\s*(?:drive|drayv|disk)|gdrive", 'https://drive.google.com', 'fayl'],
  ['gdocs', "google\\s*(?:docs|doks|hujjat)|gdocs", 'https://docs.google.com/document', 'hujjat'],
  ['gsheets', "google\\s*(?:sheets|shits|jadval)|gsheets|eksel\\s*onlayn", 'https://docs.google.com/spreadsheets', 'hujjat'],
  ['gslides', "google\\s*(?:slides|slayd)|gslides", 'https://docs.google.com/presentation', 'hujjat'],
  ['gmaps', "google\\s*(?:maps|mapas|xarita)|gmaps|xarita", 'https://maps.google.com', 'xarita'],
  ['gtranslate', "google\\s*(?:translate|tarjimon)|tarjimon|perevodchik", 'https://translate.google.com', 'tarjima'],
  ['gphotos', "google\\s*(?:photos|foto)|gphotos", 'https://photos.google.com', 'rasm'],
  ['gsearch', "google(?:\\s*qidiruv)?", 'https://www.google.com', 'qidiruv'],
  ['chatgpt', "chatgpt|chat\\s*gpt|chatjipiti|chatgipiti|openai", 'https://chatgpt.com', 'ai'],
  ['claudeweb', "claude\\.ai|klod\\s*sayt", 'https://claude.ai', 'ai'],
  ['geminiweb', "gemini|jemini|jimini", 'https://gemini.google.com', 'ai'],
  ['perplexity', "perplexity|perpleksiti", 'https://www.perplexity.ai', 'ai'],
  ['midjourney', "midjourney|midjorni", 'https://www.midjourney.com', 'ai'],
  ['notion', "notion|noshn|noushn", 'https://www.notion.so', 'ish'],
  ['figma', "figma|figmani|fiqma", 'https://www.figma.com', 'ijod'],
  ['canva', "canva|kanva", 'https://www.canva.com', 'ijod'],
  ['trello', "trello|trelo", 'https://trello.com', 'ish'],
  ['jira', "jira|jirani|djira", 'https://www.atlassian.com/software/jira', 'ish'],
  ['asana', "asana", 'https://app.asana.com', 'ish'],
  ['slackweb', "slack\\s*(?:web|brauzer)", 'https://app.slack.com', 'ish'],
  ['zoom', "zoom\\s*(?:web|brauzer|havola)|zoom\\.us", 'https://zoom.us/join', 'uchrashuv'],
  ['meet', "google\\s*meet|gmeet|meet", 'https://meet.google.com', 'uchrashuv'],
  ['teams', "teams\\s*(?:web|brauzer)|teams\\.microsoft", 'https://teams.microsoft.com', 'uchrashuv'],
  ['github', "github|gitxab|gitxub", 'https://github.com', 'kod'],
  ['stackoverflow', "stack\\s*overflow|stakoverflou", 'https://stackoverflow.com', 'kod'],
  ['vercel', "vercel|versel", 'https://vercel.com', 'kod'],
  ['npmjs', "npm\\s*sayt|npmjs", 'https://www.npmjs.com', 'kod'],
  ['tgweb', "telegram\\s*web|web\\s*telegram", 'https://web.telegram.org', 'xabar'],
  ['waweb', "whatsapp\\s*web|vatsap\\s*web", 'https://web.whatsapp.com', 'xabar'],
  ['spotifyweb', "spotify\\s*(?:web|brauzer)|spotifayni\\s*brauzer", 'https://open.spotify.com', 'musiqa'],
  ['soundcloud', "soundcloud|saundklaud", 'https://soundcloud.com', 'musiqa'],
  ['yandexmusic', "yandex\\s*music|yandeks\\s*muzik", 'https://music.yandex.uz', 'musiqa'],
  ['envato', "envato|envatu|elements", 'https://elements.envato.com', 'ijod'],
  ['freepik', "freepik|fripik", 'https://www.freepik.com', 'ijod'],
  ['pexels', "pexels|peksels", 'https://www.pexels.com', 'ijod'],
  ['unsplash', "unsplash|ansplesh", 'https://unsplash.com', 'ijod'],
  ['uzum', "uzum|o'zum", 'https://uzum.uz', 'xarid'],
  ['click', "click(?:\\.uz)?|klik(?:\\s*uz)?", 'https://click.uz', 'to‘lov'],
  ['payme', "payme|peyme|payma", 'https://payme.uz', 'to‘lov'],
  ['myid', "myid|mayayd|my\\s*id", 'https://myid.uz', 'davlat'],
  ['mygov', "my\\.gov|mygov|davlat\\s*xizmat", 'https://my.gov.uz', 'davlat'],
  ['soliq', "soliq|soliq\\s*uz", 'https://soliq.uz', 'davlat'],
  ['kunuz', "kun\\s*uz|kunuz", 'https://kun.uz', 'yangilik'],
  ['daryo', "daryo(?:\\s*uz)?", 'https://daryo.uz', 'yangilik'],
  ['gazeta', "gazeta(?:\\s*uz)?", 'https://www.gazeta.uz', 'yangilik'],
  ['olx', "olx(?:\\s*uz)?", 'https://www.olx.uz', 'xarid'],
  ['aliexpress', "aliexpress|aliekspress|ali", 'https://www.aliexpress.com', 'xarid'],
  ['amazon', "amazon|amazonni", 'https://www.amazon.com', 'xarid'],
  ['wikipedia', "wikipedia|vikipediya|viki", 'https://uz.wikipedia.org', 'bilim'],
  ['chatgptapi', "platform\\s*openai|openai\\s*platforma", 'https://platform.openai.com', 'ai'],
];

// O'zbekcha qo'shimcha nomga YOPISHIB keladi ("instagramdan", "notionni") — `\b` ishlamaydi.
const SUF = "(?:[ae])?(?:ni|ning|ga|ka|da|dan|dagi|day|dek|cha|niki|si|lar|larni|larga|larda|lardan|larning)?";

const TABLE = SERVICES.map(([id, alts, url, kind]) => ({
  id, url, kind, alts,
  re: new RegExp('(?:^|[^\\p{L}\\d])(?:' + alts + ')' + SUF + '(?![\\p{L}\\d])', 'iu'),
}));

/** Gapda tilga olingan veb-xizmatlar (eng aniq moslik birinchi). */
function find(text) {
  const t = String(text == null ? '' : text).replace(/[’‘ʻʼ]/g, "'");
  const hits = [];
  for (const s of TABLE) if (s.re.test(t)) hits.push(s);
  // Uzunroq nom ustun: "google docs" "google" dan oldin kelsin.
  hits.sort((a, b) => b.alts.length - a.alts.length);
  return hits;
}

/** Bitta xizmatni id yoki nomi bo'yicha topish. */
function get(name) {
  const k = String(name || '').trim().toLowerCase();
  return TABLE.find(s => s.id === k) || find(k)[0] || null;
}

/** Ijrochiga beriladigan izoh. */
function note(s) {
  return `“${s.id}” — Mac’da DASTUR EMAS, brauzerdagi varaq (${s.url}). `
    + '“O‘rnatilmagan”, “ochilgan dasturlar ro‘yxatida yo‘q” deb AYTMA: '
    + `ochish — open_web({url:"${s.url}"}) yoki open_web_service({name:"${s.id}"}), `
    + `yopish — close_tab({match:"${s.id}"}), topish — list_tabs.`;
}

// ===== Sayt ICHIDA qidirish (1.26.2) =====
// Egasining testi: "YouTube'ga kirib hafta yangiliklar deb qidir" — model saytni ochib
// press_keys(Cmd+F) bilan Chrome'ning SAHIFADAN-TOPISH maydoniga yozdi (u sayt qidiruvi
// EMAS) va "qidirdim" dedi. Ma'lum xizmatda qidiruvning ISHONCHLI yo'li — qidiruv
// MANZILI: {q} o'rniga URL-kodlangan so'z qo'yilib open_web bilan ochiladi. JS ruxsati
// ham, klaviatura ham, maydonni topish ham kerak emas — natija sahifasi darhol ochiladi.
const SEARCH = {
  youtube: 'https://www.youtube.com/results?search_query={q}',
  gsearch: 'https://www.google.com/search?q={q}',
  gmaps: 'https://www.google.com/maps/search/{q}',
  gmail: 'https://mail.google.com/mail/u/0/#search/{q}',
  gdrive: 'https://drive.google.com/drive/search?q={q}',
  gphotos: 'https://photos.google.com/search/{q}',
  gtranslate: 'https://translate.google.com/?sl=auto&tl=uz&text={q}',
  wikipedia: 'https://uz.wikipedia.org/w/index.php?search={q}',
  github: 'https://github.com/search?q={q}',
  stackoverflow: 'https://stackoverflow.com/search?q={q}',
  npmjs: 'https://www.npmjs.com/search?q={q}',
  amazon: 'https://www.amazon.com/s?k={q}',
  aliexpress: 'https://www.aliexpress.com/wholesale?SearchText={q}',
  olx: 'https://www.olx.uz/list/q-{q}/',
  uzum: 'https://uzum.uz/uz/search?query={q}',
  netflix: 'https://www.netflix.com/search?q={q}',
  twitch: 'https://www.twitch.tv/search?term={q}',
  vimeo: 'https://vimeo.com/search?q={q}',
  kinopoisk: 'https://www.kinopoisk.ru/index.php?kp_query={q}',
  soundcloud: 'https://soundcloud.com/search?q={q}',
  yandexmusic: 'https://music.yandex.ru/search?text={q}',
  spotifyweb: 'https://open.spotify.com/search/{q}',
  pinterest: 'https://www.pinterest.com/search/pins/?q={q}',
  instagram: 'https://www.instagram.com/explore/search/keyword/?q={q}',
  tiktok: 'https://www.tiktok.com/search?q={q}',
  twitter: 'https://x.com/search?q={q}',
  freepik: 'https://www.freepik.com/search?query={q}',
  pexels: 'https://www.pexels.com/search/{q}/',
  unsplash: 'https://unsplash.com/s/photos/{q}',
  envato: 'https://elements.envato.com/all-items/{q}',
  behance: 'https://www.behance.net/search/projects?search={q}',
  dribbble: 'https://dribbble.com/search/{q}',
  daryo: 'https://daryo.uz/search?q={q}',
  kunuz: 'https://kun.uz/news/search?q={q}',
};

/** Xizmatning qidiruv manzili: so'z URL-kodlanadi; shablon bo'lmasa null. */
function searchUrl(name, q) {
  const t = SEARCH[String(name || '').trim().toLowerCase()];
  if (!t) return null;
  return t.replace('{q}', encodeURIComponent(String(q == null ? '' : q).trim()));
}

module.exports = { SERVICES, TABLE, find, get, note, SUF, SEARCH, searchUrl };
