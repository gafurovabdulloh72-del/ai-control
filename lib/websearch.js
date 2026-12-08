// Brauzersiz internet qidiruvi. Chrome OCHILMAYDI, AppleScript ISHLATILMAYDI, API kalit KERAK EMAS.
// Faqat Node'ning o‘zi: https + zlib + querystring. Hech qanday npm paket yo‘q.
//
// Nega: `lib/mac-browser.js` → search() Chrome'ni ochib AppleScript bilan JS yurgizadi. U yo‘l
// uchta sababdan yiqiladi — Chrome'da “Allow JavaScript from Apple Events” o‘chiq, Avtomatlashtirish
// ruxsati yo‘q, brauzer ochiq emas. Mashina haydab turganda esa oyna ochish umuman xavfli.
//
// ASOSIY QOIDA (loyihaning 1-bo‘limi): yolg‘on fakt bo‘lmasin. Natija topilmasa `ok:false` va
// o‘zbekcha `note` qaytadi — `ok:true` + bo‘sh ro‘yxat HECH QACHON qaytmaydi. 403/429 (xizmat rad
// etdi) va “topilmadi” — IKKI XIL narsa, note'da farqlanadi.
'use strict';

const https = require('https');
const zlib = require('zlib');
const qs = require('querystring');

// Oddiy brauzer UA: DDG'ning html/lite varianti “bot” deb rad etmasligi uchun.
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const MAX_BODY = 4 * 1024 * 1024;   // 4 MB — YouTube sahifasi ~1.6 MB
const MAX_REDIRECT = 5;

// ——————————————————————————————————————————— matn tozalash

const ENT = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  laquo: '«', raquo: '»', hellip: '…', mdash: '—', ndash: '–',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', middot: '·', shy: '',
};

function chr(code) {
  if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return '';
  try { return String.fromCodePoint(code); } catch (e) { return ''; }
}

// HTML entity'lar matnda qolmasin: &amp; &#39; &#x27; &quot; … Ikki qavatli kodlash
// (&amp;#39;) ham uchraydi — shuning uchun ko‘pi bilan 2 marta o‘tkaziladi.
function decodeEntities(s) {
  let out = String(s == null ? '' : s);
  for (let pass = 0; pass < 2; pass++) {
    const before = out;
    out = out
      .replace(/&#x([0-9a-fA-F]+);?/g, (m, h) => chr(parseInt(h, 16)) || m)
      .replace(/&#(\d+);?/g, (m, d) => chr(parseInt(d, 10)) || m)
      .replace(/&([a-zA-Z]+);/g, (m, n) => (Object.prototype.hasOwnProperty.call(ENT, n) ? ENT[n] : m));
    if (out === before) break;
  }
  return out;
}

function stripTags(s) {
  return decodeEntities(String(s == null ? '' : s)
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ''))
    .replace(/[\u00a0\u200b\u200e\u200f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cut(s, n) {
  const t = String(s || '').trim();
  return t.length > n ? t.slice(0, n - 1).trim() + '…' : t;
}

// ——————————————————————————————————————————— URL

// DDG natija havolasi ba’zan o‘ralgan bo‘ladi: //duckduckgo.com/l/?uddg=<kodlangan>&rut=…
// Haqiqiy URL ajratib olinadi; ochilmasa null (soxta havola bermaslik uchun).
function unwrapUrl(href) {
  let u = String(href || '').trim();
  if (!u) return null;
  if (u.startsWith('//')) u = 'https:' + u;
  if (/^\/l\/\?/.test(u)) u = 'https://duckduckgo.com' + u;
  const m = /[?&](?:uddg|u3|rurl)=([^&]+)/.exec(u);
  if (m) {
    let dec = m[1];
    for (let i = 0; i < 2; i++) {
      try { const d = decodeURIComponent(dec); if (d === dec) break; dec = d; } catch (e) { break; }
    }
    if (dec.startsWith('//')) dec = 'https:' + dec;
    u = dec;
  }
  if (!/^https?:\/\//i.test(u)) return null;
  try { return new URL(u).href; } catch (e) { return null; }
}

function domainOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
}

// Qidiruv xizmatining o‘z sahifalari (navigatsiya, sozlama, reklama) natija emas.
const OWN_HOST = /(^|\.)(duckduckgo\.com|duck\.co|spreadprivacy\.com)$/i;

// ——————————————————————————————————————————— tarmoq

// Sahifani olib keladi: redirect (3xx), gzip/deflate/brotli, timeout — hammasi shu yerda.
// Hech qachon throw qilmaydi: { ok, status, body, url, error } qaytaradi.
async function fetchText({ url, method = 'GET', body = null, headers = {}, timeout = 12000 } = {}) {
  let cur = url;
  let hops = 0;
  const deadline = Date.now() + Math.max(1000, timeout);

  while (true) {
    const left = deadline - Date.now();
    if (left <= 0) return { ok: false, status: 0, body: '', url: cur, error: 'vaqt_tugadi' };
    let r;
    try {
      r = await once(cur, hops === 0 ? method : 'GET', hops === 0 ? body : null, headers, left);
    } catch (e) {
      const msg = String((e && e.message) || e);
      const err = /timeout|ETIMEDOUT|ESOCKETTIMEDOUT/i.test(msg) ? 'vaqt_tugadi' : 'tarmoq_xatosi';
      return { ok: false, status: 0, body: '', url: cur, error: err, detail: msg };
    }
    if (r.status >= 300 && r.status < 400 && r.headers.location && hops < MAX_REDIRECT) {
      let next;
      try { next = new URL(r.headers.location, cur).href; } catch (e) { next = null; }
      if (next) { cur = next; hops++; continue; }
    }
    return {
      ok: r.status >= 200 && r.status < 300,
      status: r.status, body: r.body, url: cur,
      error: r.status >= 200 && r.status < 300 ? null : 'holat_' + r.status,
    };
  }
}

function once(url, method, body, extra, timeout) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch (e) { return reject(new Error('yaroqsiz URL: ' + url)); }
    if (u.protocol !== 'https:') return reject(new Error('faqat https: ' + url));

    const h = Object.assign({
      'User-Agent': UA,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'uz,en-US;q=0.9,en;q=0.8,ru;q=0.7',
      'Accept-Encoding': 'gzip, deflate, br',
      'Connection': 'close',
    }, extra || {});
    if (body != null) {
      h['Content-Type'] = h['Content-Type'] || 'application/x-www-form-urlencoded';
      h['Content-Length'] = Buffer.byteLength(body);
    }

    let done = false;
    const req = https.request(
      { hostname: u.hostname, port: u.port || 443, path: u.pathname + u.search, method, headers: h },
      (res) => {
        const chunks = [];
        let size = 0;
        res.on('data', (c) => {
          size += c.length;
          if (size > MAX_BODY) { res.destroy(); return; }
          chunks.push(c);
        });
        res.on('end', () => {
          if (done) return; done = true;
          clearTimeout(timer);
          resolve({ status: res.statusCode, headers: res.headers, body: unpack(Buffer.concat(chunks), res.headers) });
        });
        res.on('error', (e) => { if (!done) { done = true; clearTimeout(timer); reject(e); } });
      }
    );
    const timer = setTimeout(() => {
      if (done) return; done = true;
      req.destroy();
      reject(new Error('timeout'));
    }, Math.max(500, timeout));
    req.on('error', (e) => { if (!done) { done = true; clearTimeout(timer); reject(e); } });
    if (body != null) req.write(body);
    req.end();
  });
}

// gzip/deflate/brotli yechish; yechilmasa xom baytlar (yarim javobdan hech bo‘lmasa nimadir chiqadi).
function unpack(buf, headers) {
  const enc = String((headers && headers['content-encoding']) || '').toLowerCase();
  const tries = [];
  if (enc.includes('br')) tries.push(() => zlib.brotliDecompressSync(buf));
  if (enc.includes('gzip')) tries.push(() => zlib.gunzipSync(buf), () => zlib.inflateSync(buf));
  if (enc.includes('deflate')) tries.push(() => zlib.inflateSync(buf), () => zlib.inflateRawSync(buf));
  for (const t of tries) { try { return t().toString('utf8'); } catch (e) { /* keyingisi */ } }
  return buf.toString('utf8');
}

// ——————————————————————————————————————————— DuckDuckGo parseri
//
// Uch xil yo‘l sinaladi — HTML tuzilishi o‘zgarsa ham bittasi ishlab ketishi uchun.
// Hech biri natija bermasa bo‘sh massiv (chaqiruvchi `ok:false` qiladi), to‘qima yo‘q.

// 1-yo‘l: html.duckduckgo.com/html/ — <a class="result__a"> + <a class="result__snippet">
// 2-yo‘l: lite.duckduckgo.com/lite/ — <a class='result-link'> + <td class='result-snippet'>
//         (e’tibor: lite BIR qo‘shtirnoq ishlatadi, shuning uchun atribut regex ikkisini ham oladi)
// 3-yo‘l: umumiy — sahifadagi tashqi havolalarni yig‘ish (selektorlar butunlay o‘zgargan holat)
function parseDuckDuckGo(html, limit = 5) {
  const h = String(html || '');
  if (!h.trim()) return [];
  const n = Math.max(1, Math.min(50, limit | 0 || 5));
  for (const fn of [byClass('result__a', 'result__snippet'), byClass('result-link', 'result-snippet'), anyLink]) {
    const out = fn(h, n);
    if (out.length) return out;
  }
  return [];
}

const RE_ANCHOR = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
function attr(tag, name) {
  const m = new RegExp(name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag);
  return m ? (m[1] != null ? m[1] : m[2] != null ? m[2] : m[3]) : '';
}
function hasClass(tag, cls) {
  const c = attr(tag, 'class');
  return c ? c.split(/\s+/).indexOf(cls) >= 0 : false;
}

// Sarlavha havolasini klass bo‘yicha topadi, izohni shu havoladan KEYIN, keyingi natijaga
// qadar bo‘lgan oynadan oladi — shunda izoh boshqa natijaga yopishib ketmaydi.
function byClass(titleCls, snipCls) {
  return (h, n) => {
    const hits = [];
    RE_ANCHOR.lastIndex = 0;
    let m;
    while ((m = RE_ANCHOR.exec(h))) {
      if (!hasClass(m[1], titleCls)) continue;
      const url = unwrapUrl(attr(m[1], 'href'));
      const title = stripTags(m[2]);
      if (!url || !title) continue;
      if (OWN_HOST.test(domainOf(url))) continue;
      hits.push({ url, title, at: m.index + m[0].length });
    }
    const out = [];
    const seen = new Set();
    for (let i = 0; i < hits.length && out.length < n; i++) {
      const key = hits[i].url.replace(/[#?].*$/, '');
      if (seen.has(key)) continue;
      seen.add(key);
      const stop = i + 1 < hits.length ? hits[i + 1].at : h.length;
      out.push({ title: cut(hits[i].title, 200), url: hits[i].url, snippet: cut(snippetIn(h, hits[i].at, stop, snipCls), 400) });
    }
    return out;
  };
}

function snippetIn(h, from, to, cls) {
  const win = h.slice(from, Math.min(to, from + 12000));
  // class='result-snippet' / class="result__snippet" — ikkala qo‘shtirnoq ham.
  const re = new RegExp('<(a|div|td|span)\\b[^>]*class\\s*=\\s*["\'][^"\']*\\b' + cls + '\\b[^"\']*["\'][^>]*>([\\s\\S]*?)</\\1>', 'i');
  const m = re.exec(win);
  return m ? stripTags(m[2]) : '';
}

// 3-yo‘l: klasslar butunlay o‘zgarsa — sahifadagi tashqi havolalar. Izoh bo‘lmaydi,
// lekin sarlavha+URL bor: “topilmadi” degan yolg‘ondan ko‘ra shu yaxshi.
function anyLink(h, n) {
  const out = [];
  const seen = new Set();
  RE_ANCHOR.lastIndex = 0;
  let m;
  while ((m = RE_ANCHOR.exec(h)) && out.length < n) {
    const raw = attr(m[1], 'href');
    if (!raw || /^(#|javascript:|mailto:)/i.test(raw)) continue;
    if (!/^(https?:)?\/\//i.test(raw) && !/^\/l\/\?/.test(raw)) continue;
    const url = unwrapUrl(raw);
    if (!url) continue;
    const dom = domainOf(url);
    if (!dom || OWN_HOST.test(dom)) continue;
    const title = stripTags(m[2]);
    if (title.length < 8) continue;                       // “Next”, “Settings” kabi tugmalar
    const key = url.replace(/[#?].*$/, '');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ title: cut(title, 200), url, snippet: '' });
  }
  return out;
}

// ——————————————————————————————————————————— YouTube parseri
//
// Sahifa ichida `var ytInitialData = {…}` JSON bor. Uch yo‘l:
// 1-yo‘l: ytInitialData → `videoRenderer` (hozirgi asosiy ko‘rinish)
// 2-yo‘l: ytInitialData → `lockupViewModel` (YouTube asta o‘tayotgan yangi ko‘rinish)
// 3-yo‘l: xom HTML'dan regex bilan videoId+sarlavha (JSON tuzilishi butunlay o‘zgarsa)
function parseYouTube(html, limit = 5) {
  const h = String(html || '');
  if (!h.trim()) return [];
  const n = Math.max(1, Math.min(50, limit | 0 || 5));
  const data = ytInitialData(h);
  if (data) {
    for (const fn of [fromVideoRenderer, fromLockup]) {
      const out = dedupeVideos(fn(data), n);
      if (out.length) return out;
    }
  }
  return dedupeVideos(fromRawHtml(h), n);
}

// `var ytInitialData = {…};` — qavslarni sanab ajratadi (satr ichidagi { } hisobga olinmaydi).
function ytInitialData(h) {
  for (const marker of [/var\s+ytInitialData\s*=\s*/, /window\s*\[\s*["']ytInitialData["']\s*\]\s*=\s*/, /ytInitialData\s*=\s*/]) {
    const m = marker.exec(h);
    if (!m) continue;
    const start = h.indexOf('{', m.index + m[0].length - 1);
    if (start < 0) continue;
    const end = matchBrace(h, start);
    if (end < 0) continue;
    try { return JSON.parse(h.slice(start, end)); } catch (e) { /* keyingi marker */ }
  }
  return null;
}

function matchBrace(s, start) {
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') { if (--depth === 0) return i + 1; }
  }
  return -1;
}

// JSON daraxtidan kalit bo‘yicha hamma qiymatni yig‘adi (natijalar bir necha bo‘limda tarqoq).
function collect(node, key, out = [], depth = 0) {
  if (!node || depth > 40 || out.length > 200) return out;
  if (Array.isArray(node)) { for (const v of node) collect(v, key, out, depth + 1); return out; }
  if (typeof node === 'object') {
    for (const k of Object.keys(node)) {
      if (k === key) out.push(node[k]);
      collect(node[k], key, out, depth + 1);
    }
  }
  return out;
}

function runsText(o) {
  if (!o) return '';
  if (typeof o === 'string') return o;
  if (typeof o.simpleText === 'string') return o.simpleText;
  if (typeof o.content === 'string') return o.content;
  if (Array.isArray(o.runs)) return o.runs.map((r) => (r && r.text) || '').join('');
  if (o.accessibility && o.accessibility.accessibilityData) return String(o.accessibility.accessibilityData.label || '');
  return '';
}

// YouTube ko‘rish sonini TILGA QARAB yozadi: inglizchada “59,722 views”, o‘zbekchada
// “3 620 marta”, “3,6 ming marta”. Faqat inglizcha “views” olib tashlanadi — qolgani o‘z
// holicha qoladi. Nega: “ming/mln” ni qirqib tashlash sonni 1000 barobar YOLG‘ON qiladi
// (“3,6 ming” → “3,6”). Raqam bo‘lmasa bo‘sh satr — o‘zidan son to‘qilmaydi.
function cleanViews(s) {
  const t = stripTags(s);
  if (!/\d/.test(t)) return '';
  return t.replace(/\s*views?$/i, '').trim();
}

function fromVideoRenderer(data) {
  return collect(data, 'videoRenderer').map((v) => {
    if (!v || !v.videoId) return null;
    const title = stripTags(runsText(v.title));
    if (!title) return null;
    return {
      title: cut(title, 200),
      url: 'https://www.youtube.com/watch?v=' + v.videoId,
      channel: cut(stripTags(runsText(v.ownerText) || runsText(v.longBylineText) || runsText(v.shortBylineText)), 120),
      duration: stripTags(runsText(v.lengthText)),
      views: cleanViews(runsText(v.viewCountText) || runsText(v.shortViewCountText)),
    };
  }).filter(Boolean);
}

// lockupViewModel ichidagi metadata qatorlari: [0] — kanal/muallif, keyingilari — ko‘rish soni,
// sana va boshqalar. Tuzilish chuqur, shuning uchun bir joyda tekis massivga aylantiriladi.
function lockupRows(meta) {
  const rows = (((meta || {}).metadata || {}).contentMetadataViewModel || {}).metadataRows || [];
  return rows.map((r) => (r && Array.isArray(r.metadataParts)
    ? r.metadataParts.map((p) => stripTags(runsText(p && p.text))).filter(Boolean)
    : []));
}

function fromLockup(data) {
  return collect(data, 'lockupViewModel').map((v) => {
    if (!v) return null;
    // Playlist/kurs/kanal — video emas: na contentId 11 belgili, na contentType VIDEO.
    if (v.contentType && !/_VIDEO$/i.test(String(v.contentType))) return null;
    const id = String(v.contentId || '');
    if (!/^[\w-]{11}$/.test(id)) return null;
    const meta = (v.metadata && v.metadata.lockupMetadataViewModel) || {};
    const title = stripTags(runsText(meta.title));
    if (!title) return null;
    const rows = lockupRows(meta);
    const parts = rows.reduce((a, r) => a.concat(r), []);
    const duration = collect(v, 'thumbnailBadgeViewModel')
      .map((b) => stripTags((b && b.text) || ''))
      .find((t) => /^\d+:\d{2}(:\d{2})?$/.test(t)) || '';
    return {
      title: cut(title, 200),
      url: 'https://www.youtube.com/watch?v=' + id,
      channel: cut((rows[0] && rows[0][0]) || '', 120),
      views: cleanViews(parts.find((t) => /\d/.test(t) && /(views?|marta|ko[’'‘]ril)/i.test(t)) || ''),
      duration,
    };
  }).filter(Boolean);
}

// Oxirgi chora: JSON tuzilishi o‘zgarsa ham videoId + sarlavha juftligi matnda qoladi.
function fromRawHtml(h) {
  const out = [];
  const re = /"videoId"\s*:\s*"([\w-]{11})"[\s\S]{0,800}?"title"\s*:\s*\{\s*(?:"runs"\s*:\s*\[\s*\{\s*"text"|"simpleText"|"content")\s*:?\s*"((?:[^"\\]|\\.){3,300})"/g;
  let m;
  while ((m = re.exec(h)) && out.length < 60) {
    let title = m[2];
    try { title = JSON.parse('"' + title + '"'); } catch (e) { /* xom holida */ }
    title = stripTags(title);
    if (!title) continue;
    out.push({ title: cut(title, 200), url: 'https://www.youtube.com/watch?v=' + m[1], channel: '', duration: '', views: '' });
  }
  return out;
}

function dedupeVideos(list, n) {
  const out = [];
  const seen = new Set();
  for (const v of list || []) {
    if (!v || seen.has(v.url)) continue;
    seen.add(v.url);
    out.push(v);
    if (out.length >= n) break;
  }
  return out;
}

// ——————————————————————————————————————————— ovoz uchun qisqa matn

// Har natija bitta qator: sarlavha + manba domeni. Modelga shu yetadi (uzun HTML kerak emas).
function speakText(query, results) {
  const lines = results.map((r, i) => {
    const dom = domainOf(r.url);
    const tail = r.channel ? r.channel + (r.duration ? ', ' + r.duration : '') : dom;
    return (i + 1) + '. ' + r.title + (tail ? ' — ' + tail : '');
  });
  return '“' + query + '” bo‘yicha ' + results.length + ' natija:\n' + lines.join('\n');
}

// ——————————————————————————————————————————— note matnlari (o‘zbekcha, to‘qima ogohlantirishi bilan)

const DONT_MAKE_UP = 'Natijani O‘ZINGDAN TO‘QIMA: havola, sarlavha yoki fakt o‘ylab topma.';

function noteFor(error, status) {
  if (error === 'rad_etildi') {
    return 'Qidiruv xizmati so‘rovni vaqtincha rad etdi (' + (status || '403/429') +
      '). Bu “topilmadi” degani EMAS — xizmat javob bermadi. ' + DONT_MAKE_UP +
      ' Bir-ikki daqiqadan keyin qayta urinib ko‘r.';
  }
  if (error === 'vaqt_tugadi') {
    return 'Qidiruvga ulanib bo‘lmadi — vaqt tugadi. Internet yo‘q yoki xizmat sekin. ' + DONT_MAKE_UP;
  }
  if (error === 'tarmoq_xatosi') {
    return 'Qidiruvga ulanib bo‘lmadi (tarmoq xatosi). Internetni tekshir. ' + DONT_MAKE_UP;
  }
  if (error === 'xizmat_ishlamayapti') {
    return 'Qidiruv xizmatida nosozlik (' + (status || '5xx') + '). Bu “topilmadi” degani EMAS — ' +
      'xizmat o‘zi javob bera olmadi. ' + DONT_MAKE_UP + ' Keyinroq qayta urinib ko‘r.';
  }
  if (error === 'natija_yoq') {
    return 'Qidiruv ishladi, lekin bu so‘rov bo‘yicha natija topilmadi. ' + DONT_MAKE_UP +
      ' “Topilmadi” deb ayt yoki so‘rovni boshqacha yoz.';
  }
  if (error === 'bosh_sorov') {
    return 'Qidiruv matni bo‘sh — nimani qidirish kerakligi aytilmadi. ' + DONT_MAKE_UP;
  }
  return 'Qidiruv bajarilmadi (' + (error || 'noma’lum xato') +
    (status ? ', holat ' + status : '') + '). ' + DONT_MAKE_UP;
}

// 403/429 — “rad etildi”; qolgan xatolar o‘z nomi bilan.
function classify(status, error) {
  if (status === 403 || status === 429 || status === 451 || status === 418) return 'rad_etildi';
  if (error === 'vaqt_tugadi' || error === 'tarmoq_xatosi') return error;
  if (status >= 500) return 'xizmat_ishlamayapti';
  return error || 'xato';
}

// ——————————————————————————————————————————— ommaviy API

// Uchta endpoint ketma-ket: biri rad etsa/bo‘sh qaytarsa keyingisi. Hammasi DuckDuckGo'ning
// JS'siz variantlari — kalit ham, brauzer ham kerak emas.
const DDG = [
  { url: 'https://html.duckduckgo.com/html/', post: true },
  { url: 'https://lite.duckduckgo.com/lite/', post: true },
  { url: 'https://duckduckgo.com/html/', post: false },
];

async function search({ query, limit = 5, timeout = 12000 } = {}) {
  const q = String(query == null ? '' : query).trim();
  const base = { ok: false, query: q, source: 'duckduckgo', results: [], text: '' };
  if (!q) return Object.assign({}, base, { error: 'bosh_sorov', note: noteFor('bosh_sorov') });

  const deadline = Date.now() + Math.max(2000, timeout);
  let last = { error: 'natija_yoq', status: 0 };

  for (const ep of DDG) {
    const left = deadline - Date.now();
    if (left < 1200) break;
    const body = ep.post ? qs.stringify({ q, kl: 'wt-wt' }) : null;
    const url = ep.post ? ep.url : ep.url + '?q=' + encodeURIComponent(q);
    const r = await fetchText({
      url, method: ep.post ? 'POST' : 'GET', body,
      headers: ep.post ? { Referer: ep.url, Origin: new URL(ep.url).origin } : {},
      timeout: Math.min(left, timeout),
    });
    if (!r.ok) { last = { error: classify(r.status, r.error), status: r.status }; continue; }
    const results = parseDuckDuckGo(r.body, limit);
    if (results.length) {
      return { ok: true, query: q, source: 'duckduckgo', results, text: speakText(q, results) };
    }
    // 200 keldi-yu natija yo‘q: bu “topilmadi” bo‘lishi ham, tuzilish o‘zgargani ham mumkin.
    last = { error: /anomaly|unusual traffic|captcha/i.test(r.body) ? 'rad_etildi' : 'natija_yoq', status: r.status };
  }

  return Object.assign({}, base, { error: last.error, note: noteFor(last.error, last.status) });
}

async function youtube({ query, limit = 5, timeout = 12000 } = {}) {
  const q = String(query == null ? '' : query).trim();
  const base = { ok: false, query: q, source: 'youtube', results: [], text: '' };
  if (!q) return Object.assign({}, base, { error: 'bosh_sorov', note: noteFor('bosh_sorov') });

  const url = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q);
  const r = await fetchText({ url, timeout, headers: { Cookie: 'SOCS=CAI;', 'Accept-Language': 'uz,en;q=0.8' } });
  if (!r.ok) {
    const e = classify(r.status, r.error);
    return Object.assign({}, base, { error: e, note: noteFor(e, r.status) });
  }
  const results = parseYouTube(r.body, limit);
  if (!results.length) {
    const e = /captcha|unusual traffic|confirm you.re not a robot/i.test(r.body) ? 'rad_etildi' : 'natija_yoq';
    return Object.assign({}, base, { error: e, note: noteFor(e, r.status) });
  }
  return { ok: true, query: q, source: 'youtube', results, text: speakText(q, results) };
}

module.exports = { search, youtube, fetchText, parseDuckDuckGo, parseYouTube, UA };
