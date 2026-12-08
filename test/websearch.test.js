// BRAUZERSIZ QIDIRUV (lib/websearch.js) — Chrome ochmasdan, AppleScript'siz, kalitsiz.
//
// Nega shu test MUHIM: qidiruvda ikkita “qimmat” xato bor —
//   (1) YOLG‘ON FAKT: natija yo‘q bo‘lsa ham `ok:true` qaytsa, model havola va sarlavhani
//       o‘zidan to‘qiydi (loyihaning 1-bo‘lim, 1-qoidasiga qarshi);
//   (2) BITTA SELEKTORGA bog‘lanish: DuckDuckGo/YouTube HTML'ini o‘zgartirsa qidiruv o‘ladi.
// Ikkisi ham shu yerda qo‘riqlanadi.
//
// Parser testlari TARMOQSIZ ishlaydi: `test/fixtures/` dagi fayllar — HAQIQIY javoblardan
// olingan parchalar (kim qayerdan: fixtures/README.md). Tarmoq kerak bo‘lgan 2 ta test
// faqat LIVE=1 bilan yuguradi:   LIVE=1 node test/websearch.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { EventEmitter } = require('events');
const https = require('https');
const ws = require('../lib/websearch');

let pass = 0, fail = 0, skip = 0;
async function t(name, fn) {
  try { await fn(); console.log('  ok   ' + name); pass++; }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + e.message); fail++; }
}
function skipped(name, why) { console.log('  skip ' + name + ' (' + why + ')'); skip++; }

const fx = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8');

// ——— https.request ni vaqtincha almashtirish: 403/429, timeout, gzip, redirect'ni
// tarmoqqa chiqmasdan sinash uchun. (Modul `https.request` ni chaqirilganda izlaydi.)
const realRequest = https.request;
function stub(replies) {
  const queue = replies.slice();
  https.request = (opts, cb) => {
    const r = queue.shift() || { status: 500 };
    const req = new EventEmitter();
    req.write = () => {};
    req.destroy = () => {};
    req.end = () => {
      setTimeout(() => {
        if (r.err) { req.emit('error', new Error(r.err)); return; }
        const res = new EventEmitter();
        res.statusCode = r.status || 200;
        res.headers = r.headers || {};
        res.destroy = () => {};
        cb(res);
        const body = r.body == null ? '' : r.body;
        res.emit('data', Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8'));
        res.emit('end');
      }, r.delay || 0);
    };
    return req;
  };
  return () => { https.request = realRequest; };
}

(async () => {

// ═══════════════════ 1. DuckDuckGo parseri (haqiqiy javoblar)

await t('html.duckduckgo.com: sarlavha + URL + izoh ajratiladi', () => {
  const r = ws.parseDuckDuckGo(fx('ddg-html.html'), 5);
  assert.strictEqual(r.length, 5);
  for (const x of r) {
    assert.ok(x.title.length > 3, 'sarlavha bo‘sh: ' + JSON.stringify(x));
    assert.ok(/^https?:\/\//.test(x.url), 'URL yaroqsiz: ' + x.url);
    assert.ok(x.snippet.length > 10, 'izoh bo‘sh: ' + x.title);
  }
  // Haqiqiy javobdagi birinchi natija
  assert.ok(/goldenpages\.uz/.test(r[0].url), r[0].url);
  assert.ok(/Toshkent restoranlari/.test(r[0].title), r[0].title);
});

await t('lite.duckduckgo.com: bir qo‘shtirnoqli klasslar ham o‘qiladi', () => {
  const r = ws.parseDuckDuckGo(fx('ddg-lite.html'), 5);
  assert.strictEqual(r.length, 5);
  assert.ok(/ob-havo\.com/.test(r[0].url), r[0].url);
  assert.ok(/Buxoro/i.test(r[0].title), r[0].title);
  assert.ok(/harorati/i.test(r[0].snippet), r[0].snippet);
});

await t('izoh o‘z natijasiga tegishli (qo‘shnisiga yopishib ketmaydi)', () => {
  const r = ws.parseDuckDuckGo(fx('ddg-lite.html'), 5);
  const s = new Set(r.map((x) => x.snippet));
  assert.strictEqual(s.size, r.length, 'izohlar takrorlangan — oyna chegarasi buzilgan');
});

await t('o‘ralgan havola (/l/?uddg=…) yechiladi — duckduckgo.com qaytmaydi', () => {
  const raw = fx('ddg-wrapped.html');
  assert.ok(/uddg=/.test(raw), 'fixture o‘ralgan havolasiz — testning ma’nosi yo‘q');
  const r = ws.parseDuckDuckGo(raw, 5);
  assert.ok(r.length >= 3, 'natija: ' + r.length);
  for (const x of r) {
    assert.ok(!/duckduckgo\.com/.test(x.url), 'o‘ralgan havola yechilmadi: ' + x.url);
    assert.ok(!/%3A|%2F/.test(x.url), 'URL kodlangan holida qoldi: ' + x.url);
  }
  assert.ok(/^https:\/\/www\.ob-havo\.com\//.test(r[0].url), r[0].url);
});

await t('HTML entity matnda qolmaydi (&amp; &#39; &quot;)', () => {
  const all = []
    .concat(ws.parseDuckDuckGo(fx('ddg-html.html'), 10))
    .concat(ws.parseDuckDuckGo(fx('ddg-lite.html'), 10))
    .concat(ws.parseYouTube(fx('youtube.html'), 10));
  for (const x of all) {
    const txt = [x.title, x.snippet || '', x.channel || ''].join(' ');
    assert.ok(!/&(amp|lt|gt|quot|apos|nbsp|#\d+|#x[0-9a-f]+);/i.test(txt), 'entity qoldi: ' + txt);
    assert.ok(!/<[a-z/]/i.test(txt), 'teg qoldi: ' + txt);
  }
  // Aynan shu natijada manbada bo&#x27;yicha bor edi
  const uz = ws.parseDuckDuckGo(fx('ddg-html.html'), 1)[0];
  assert.ok(/bo'yicha/.test(uz.snippet), uz.snippet);
});

await t('limit hurmat qilinadi va takror URL tashlanadi', () => {
  assert.strictEqual(ws.parseDuckDuckGo(fx('ddg-html.html'), 2).length, 2);
  assert.strictEqual(ws.parseDuckDuckGo(fx('ddg-html.html'), 1).length, 1);
  const r = ws.parseDuckDuckGo(fx('ddg-wrapped.html'), 10);   // har havola 3 marta takrorlangan
  const u = new Set(r.map((x) => x.url.replace(/[#?].*$/, '')));
  assert.strictEqual(u.size, r.length, 'takror URL qaytdi');
});

await t('bitta selektorga bog‘lanmagan: klasslar o‘chsa ham tashqi havolalar topiladi', () => {
  // Kelajakda DDG klass nomlarini o‘zgartirsa — 3-yo‘l (umumiy havola yig‘ish) ishlaydi.
  const buzuq = fx('ddg-html.html').replace(/result__a/g, 'zzz').replace(/result-link/g, 'zzz');
  const r = ws.parseDuckDuckGo(buzuq, 5);
  assert.ok(r.length > 0, 'klasslar o‘zgarganda hech narsa topilmadi');
  for (const x of r) assert.ok(/^https?:\/\//.test(x.url) && !/duckduckgo\.com/.test(x.url), x.url);
});

// ═══════════════════ 2. YouTube parseri (haqiqiy javob)

await t('YouTube: videoRenderer dan sarlavha/kanal/davomiylik/ko‘rish', () => {
  const r = ws.parseYouTube(fx('youtube.html'), 5);
  assert.strictEqual(r.length, 5);
  for (const x of r) {
    assert.ok(/^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(x.url), x.url);
    assert.ok(x.title.length > 3, x.title);
    assert.ok(x.channel.length > 1, 'kanal yo‘q: ' + x.title);
    assert.ok(/^\d+:\d{2}(:\d{2})?$/.test(x.duration), 'davomiylik: ' + x.duration);
    assert.ok(/\d/.test(x.views), 'ko‘rish soni: ' + x.views);
  }
  assert.ok(/Premiere/i.test(r[0].title), r[0].title);
});

await t('ko‘rish soni o‘lchov so‘zini YO‘QOTMAYDI (1000 barobar yolg‘on bo‘lmasin)', () => {
  const r = ws.parseYouTube(fx('youtube.html'), 6);
  const ustoz = r.find((x) => /Videomontaj kursi/.test(x.title));
  assert.ok(ustoz, 'kutilgan natija yo‘q');
  assert.strictEqual(ustoz.views, '59 695 marta');            // “59 695 m” EMAS
  for (const x of r) assert.ok(!/\s[a-z]$/i.test(x.views), 'o‘lchov so‘zi qirqilgan: ' + x.views);
});

await t('playlist/kurs video deb qaytarilmaydi', () => {
  const raw = fx('youtube.html');
  assert.ok(/LOCKUP_CONTENT_TYPE_(PLAYLIST|COURSE)/.test(raw), 'fixture da lockup yo‘q');
  const r = ws.parseYouTube(raw, 20);
  for (const x of r) {
    assert.ok(!/watch\?v=PL/.test(x.url), 'playlist video bo‘lib qaytdi: ' + x.url);
    assert.strictEqual(new URL(x.url).searchParams.get('v').length, 11, x.url);
  }
});

await t('ytInitialData topilmasa — xom HTML dan regex bilan topadi', () => {
  // JSON tuzilishi/nomi o‘zgargan holat: 3-yo‘l haqiqiy baytlardan baribir video topadi.
  const buzuq = fx('youtube.html').replace(/ytInitialData/g, 'ytBoshqaNarsa');
  const r = ws.parseYouTube(buzuq, 5);
  assert.ok(r.length >= 3, 'xom HTML yo‘li ishlamadi: ' + r.length);
  const toza = ws.parseYouTube(fx('youtube.html'), 5).map((x) => x.url);
  assert.ok(r.some((x) => toza.includes(x.url)), 'topilgan videolar mos kelmadi');
  for (const x of r) assert.ok(x.title.length > 3, x.title);
});

// ═══════════════════ 3. Bo‘sh / buzuq HTML — ok:true + bo‘sh ro‘yxat BO‘LMAYDI

await t('bo‘sh va buzuq HTML: bo‘sh massiv (to‘qima emas)', () => {
  for (const bad of ['', '   ', null, undefined, '<html>', '<html><body>Hech narsa</body></html>',
    '<div class="result__a" href=', '{"videoRenderer":']) {
    assert.deepStrictEqual(ws.parseDuckDuckGo(bad, 5), [], 'DDG: ' + JSON.stringify(bad));
    assert.deepStrictEqual(ws.parseYouTube(bad, 5), [], 'YT: ' + JSON.stringify(bad));
  }
});

await t('yarim kesilgan haqiqiy HTML yiqilmaydi', () => {
  const yarim = fx('ddg-html.html').slice(0, 9000);
  const r = ws.parseDuckDuckGo(yarim, 5);
  assert.ok(Array.isArray(r));
  for (const x of r) assert.ok(/^https?:\/\//.test(x.url), x.url);
  const y = ws.parseYouTube(fx('youtube.html').slice(0, 6000), 5);
  assert.ok(Array.isArray(y));
});

await t('buzuq JSON li YouTube sahifasi yiqilmaydi', () => {
  const r = ws.parseYouTube('<script>var ytInitialData = {"contents":{oops</script>', 5);
  assert.deepStrictEqual(r, []);
});

// ═══════════════════ 4. fetchText: holat, redirect, siqish, timeout

await t('fetchText: gzip yechiladi', async () => {
  const off = stub([{ status: 200, headers: { 'content-encoding': 'gzip' }, body: zlib.gzipSync('salom dunyo') }]);
  try {
    const r = await ws.fetchText({ url: 'https://x.test/a' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.body, 'salom dunyo');
  } finally { off(); }
});

await t('fetchText: deflate va brotli ham yechiladi', async () => {
  let off = stub([{ status: 200, headers: { 'content-encoding': 'deflate' }, body: zlib.deflateSync('ikki') }]);
  try { assert.strictEqual((await ws.fetchText({ url: 'https://x.test/a' })).body, 'ikki'); } finally { off(); }
  off = stub([{ status: 200, headers: { 'content-encoding': 'br' }, body: zlib.brotliCompressSync('uch') }]);
  try { assert.strictEqual((await ws.fetchText({ url: 'https://x.test/a' })).body, 'uch'); } finally { off(); }
});

await t('fetchText: buzuq siqilgan javob yiqilmaydi', async () => {
  const off = stub([{ status: 200, headers: { 'content-encoding': 'gzip' }, body: Buffer.from('bu gzip emas') }]);
  try {
    const r = await ws.fetchText({ url: 'https://x.test/a' });
    assert.strictEqual(r.ok, true);
    assert.ok(typeof r.body === 'string');
  } finally { off(); }
});

await t('fetchText: 3xx redirect kuzatiladi', async () => {
  const off = stub([
    { status: 302, headers: { location: 'https://y.test/b' } },
    { status: 301, headers: { location: '/c' } },
    { status: 200, body: 'oxiri' },
  ]);
  try {
    const r = await ws.fetchText({ url: 'https://x.test/a' });
    assert.strictEqual(r.body, 'oxiri');
    assert.strictEqual(r.url, 'https://y.test/c');
  } finally { off(); }
});

await t('fetchText: cheksiz redirect halqasi to‘xtaydi', async () => {
  const halqa = [];
  for (let i = 0; i < 12; i++) halqa.push({ status: 302, headers: { location: 'https://x.test/' + i } });
  const off = stub(halqa);
  try {
    const r = await ws.fetchText({ url: 'https://x.test/a' });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.status, 302);
  } finally { off(); }
});

await t('fetchText: 403 va 429 — holat qaytadi, throw yo‘q', async () => {
  for (const s of [403, 429, 500]) {
    const off = stub([{ status: s, body: 'yo‘q' }]);
    try {
      const r = await ws.fetchText({ url: 'https://x.test/a' });
      assert.strictEqual(r.ok, false);
      assert.strictEqual(r.status, s);
      assert.strictEqual(r.error, 'holat_' + s);
    } finally { off(); }
  }
});

await t('fetchText: timeout — vaqt_tugadi (osilib qolmaydi)', async () => {
  const off = stub([{ status: 200, body: 'kech', delay: 2500 }]);
  try {
    const boshi = Date.now();
    const r = await ws.fetchText({ url: 'https://x.test/a', timeout: 600 });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.error, 'vaqt_tugadi');
    assert.ok(Date.now() - boshi < 2000, 'timeout ishlamadi: ' + (Date.now() - boshi) + 'ms');
  } finally { off(); }
});

await t('fetchText: tarmoq xatosi ushlanadi', async () => {
  const off = stub([{ err: 'getaddrinfo ENOTFOUND x.test' }]);
  try {
    const r = await ws.fetchText({ url: 'https://x.test/a' });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.error, 'tarmoq_xatosi');
  } finally { off(); }
});

await t('fetchText: yaroqsiz URL va http:// rad etiladi', async () => {
  for (const u of ['', 'bu-url-emas', 'http://x.test/a', 'ftp://x.test']) {
    const r = await ws.fetchText({ url: u });
    assert.strictEqual(r.ok, false, u);
    assert.strictEqual(r.error, 'tarmoq_xatosi', u);
  }
});

// ═══════════════════ 5. search()/youtube() — HALOL javob

await t('search: natija bo‘lsa ok:true, text ovozga mos', async () => {
  const off = stub([{ status: 200, body: fx('ddg-html.html') }]);
  try {
    const r = await ws.search({ query: 'kafelar Toshkent', limit: 3 });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.source, 'duckduckgo');
    assert.strictEqual(r.query, 'kafelar Toshkent');
    assert.strictEqual(r.results.length, 3);
    assert.strictEqual(r.note, undefined);
    const satr = r.text.split('\n');
    assert.strictEqual(satr.length, 4, 'har natija bitta qator bo‘lsin:\n' + r.text);
    assert.ok(/kafelar Toshkent/.test(satr[0]));
    assert.ok(/goldenpages\.uz/.test(satr[1]), satr[1]);     // manba domeni
    assert.ok(!/</.test(r.text), 'text da HTML bor');
  } finally { off(); }
});

await t('search: 403 — “rad etdi”, “topilmadi” DEMAYDI', async () => {
  const off = stub([{ status: 403, body: '' }, { status: 403, body: '' }, { status: 429, body: '' }]);
  try {
    const r = await ws.search({ query: 'havo harorati Buxoro' });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.error, 'rad_etildi');
    assert.deepStrictEqual(r.results, []);
    assert.ok(/rad etdi/i.test(r.note), r.note);
    assert.ok(/TO‘QIMA/.test(r.note), 'to‘qima ogohlantirishi yo‘q: ' + r.note);
    // Note “topilmadi” DEB AYTMASLIGI kerak — aksincha, bu ikkisi boshqa narsa ekanini aytadi.
    assert.ok(/“topilmadi” degani EMAS/.test(r.note), 'rad etish “topilmadi” dan farqlanmadi: ' + r.note);
    assert.ok(/qayta urinib/i.test(r.note), r.note);
  } finally { off(); }
});

await t('search: 200 keldi-yu natija yo‘q — ok:false + “topilmadi”', async () => {
  const bosh = '<html><body><div class="results"></div></body></html>';
  const off = stub([{ status: 200, body: bosh }, { status: 200, body: bosh }, { status: 200, body: bosh }]);
  try {
    const r = await ws.search({ query: 'aaaaa bbbbb ccccc' });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.error, 'natija_yoq');
    assert.deepStrictEqual(r.results, []);
    assert.ok(/topilmadi/i.test(r.note), r.note);
    assert.ok(/TO‘QIMA/.test(r.note), r.note);
  } finally { off(); }
});

await t('search: birinchi endpoint rad etsa — keyingisi sinaladi', async () => {
  const off = stub([{ status: 403, body: '' }, { status: 200, body: fx('ddg-lite.html') }]);
  try {
    const r = await ws.search({ query: 'havo harorati Buxoro', limit: 2 });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.results.length, 2);
    assert.ok(/ob-havo\.com/.test(r.results[0].url));
  } finally { off(); }
});

await t('search: timeout — ok:false, osilib qolmaydi', async () => {
  const off = stub([{ status: 200, body: 'x', delay: 4000 }, { status: 200, body: 'x', delay: 4000 }]);
  try {
    const boshi = Date.now();
    const r = await ws.search({ query: 'test', timeout: 2000 });
    assert.strictEqual(r.ok, false);
    assert.ok(/vaqt|ulanib/i.test(r.note), r.note);
    assert.ok(Date.now() - boshi < 3500, (Date.now() - boshi) + 'ms');
  } finally { off(); }
});

await t('search: captcha/anomaly sahifasi “topilmadi” emas, “rad etildi”', async () => {
  const cap = '<html><body>Our systems have detected unusual traffic from your network</body></html>';
  const off = stub([{ status: 200, body: cap }, { status: 200, body: cap }, { status: 200, body: cap }]);
  try {
    const r = await ws.search({ query: 'test' });
    assert.strictEqual(r.error, 'rad_etildi');
    assert.ok(/rad etdi/i.test(r.note), r.note);
  } finally { off(); }
});

await t('search/youtube: bo‘sh so‘rov — tarmoqqa chiqmaydi', async () => {
  const off = stub([]);   // navbat bo‘sh: bitta so‘rov ketsa ham 500 qaytadi
  try {
    for (const q of ['', '   ', null, undefined]) {
      const r = await ws.search({ query: q });
      assert.strictEqual(r.ok, false);
      assert.strictEqual(r.error, 'bosh_sorov');
      assert.ok(/TO‘QIMA/.test(r.note), r.note);
      const y = await ws.youtube({ query: q });
      assert.strictEqual(y.error, 'bosh_sorov');
      assert.strictEqual(y.source, 'youtube');
    }
    const r2 = await ws.search({});
    assert.strictEqual(r2.error, 'bosh_sorov');
  } finally { off(); }
});

await t('youtube: ok:true, maydonlar to‘liq', async () => {
  const off = stub([{ status: 200, body: fx('youtube.html') }]);
  try {
    const r = await ws.youtube({ query: 'premiere darsi', limit: 3 });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.source, 'youtube');
    assert.strictEqual(r.results.length, 3);
    for (const x of r.results) {
      assert.deepStrictEqual(Object.keys(x).sort(), ['channel', 'duration', 'title', 'url', 'views']);
    }
    assert.ok(/\n/.test(r.text) && /premiere darsi/.test(r.text));
  } finally { off(); }
});

await t('youtube: 403 va natijasiz sahifa farqlanadi', async () => {
  let off = stub([{ status: 403, body: '' }]);
  try {
    const r = await ws.youtube({ query: 'x' });
    assert.strictEqual(r.error, 'rad_etildi');
    assert.ok(/rad etdi/i.test(r.note));
  } finally { off(); }
  off = stub([{ status: 200, body: '<html><body>hech narsa</body></html>' }]);
  try {
    const r = await ws.youtube({ query: 'x' });
    assert.strictEqual(r.error, 'natija_yoq');
    assert.ok(/topilmadi/i.test(r.note) && /TO‘QIMA/.test(r.note));
  } finally { off(); }
});

await t('har bir ok:false javobda note va bo‘sh results bor', async () => {
  const holatlar = [[{ status: 403 }], [{ status: 500 }], [{ err: 'ENOTFOUND' }], [{ status: 200, body: '' }]];
  for (const h of holatlar) {
    const off = stub(h.concat(h, h));
    try {
      for (const r of [await ws.search({ query: 'q' }), await ws.youtube({ query: 'q' })]) {
        assert.strictEqual(r.ok, false, JSON.stringify(h));
        assert.deepStrictEqual(r.results, []);
        assert.ok(r.note && r.note.length > 20, 'note yo‘q: ' + JSON.stringify(r));
        assert.ok(/TO‘QIMA/.test(r.note), 'ogohlantirish yo‘q: ' + r.note);
        assert.strictEqual(r.text, '');
      }
    } finally { off(); }
  }
});

// ═══════════════════ 6. Moduldagi qoidalar

await t('npm paket yo‘q — faqat Node modullari', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'websearch.js'), 'utf8');
  const reqs = [...src.matchAll(/require\(['"]([^'"]+)['"]\)/g)].map((m) => m[1]);
  assert.deepStrictEqual([...new Set(reqs)].sort(), ['https', 'querystring', 'zlib']);
});

await t('brauzer ham, AppleScript ham ishlatilmaydi', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'websearch.js'), 'utf8');
  for (const taqiq of ['osascript', 'AppleScript', 'child_process', 'execSync', 'mac-browser', 'apiKey', 'api_key']) {
    assert.ok(!new RegExp(taqiq, 'i').test(src.replace(/^\/\/.*$/gm, '')), 'kodda bor: ' + taqiq);
  }
});

await t('interfeys o‘zgarmagan (ilovaga ulanadigan nomlar)', () => {
  assert.deepStrictEqual(Object.keys(ws).sort(),
    ['UA', 'fetchText', 'parseDuckDuckGo', 'parseYouTube', 'search', 'youtube']);
  assert.ok(/Mozilla\/5\.0/.test(ws.UA));
  for (const f of ['search', 'youtube', 'fetchText']) assert.strictEqual(typeof ws[f], 'function');
});

await t('fixture fayllari 200 KB dan oshmaydi', () => {
  for (const f of fs.readdirSync(path.join(__dirname, 'fixtures'))) {
    const n = fs.statSync(path.join(__dirname, 'fixtures', f)).size;
    assert.ok(n <= 200 * 1024, f + ' = ' + Math.round(n / 1024) + ' KB');
  }
});

// ═══════════════════ 7. HAQIQIY so‘rovlar (faqat LIVE=1)

if (process.env.LIVE === '1') {
  await t('LIVE: search() haqiqiy natija qaytaradi', async () => {
    const r = await ws.search({ query: 'havo harorati Buxoro', limit: 3, timeout: 15000 });
    assert.strictEqual(r.ok, true, 'xato: ' + (r.note || r.error));
    assert.ok(r.results.length >= 2, 'natija: ' + r.results.length);
    for (const x of r.results) {
      assert.ok(/^https?:\/\//.test(x.url) && !/duckduckgo/.test(x.url), x.url);
      assert.ok(x.title.length > 5, x.title);
    }
    console.log('       → ' + r.results[0].title + '  [' + r.results[0].url + ']');
  });

  await t('LIVE: youtube() haqiqiy natija qaytaradi', async () => {
    const r = await ws.youtube({ query: "Adobe Premiere Pro montaj darsi o'zbek tilida", limit: 3, timeout: 20000 });
    assert.strictEqual(r.ok, true, 'xato: ' + (r.note || r.error));
    assert.ok(r.results.length >= 2, 'natija: ' + r.results.length);
    for (const x of r.results) {
      assert.ok(/^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(x.url), x.url);
      assert.ok(x.channel.length > 0, 'kanal yo‘q: ' + x.title);
    }
    console.log('       → ' + r.results[0].title + '  [' + r.results[0].channel + ']');
  });
} else {
  skipped('LIVE: search() haqiqiy natija', 'LIVE=1 berilmagan');
  skipped('LIVE: youtube() haqiqiy natija', 'LIVE=1 berilmagan');
}

console.log(`\n${pass} ok, ${fail} fail` + (skip ? `, ${skip} skip` : ''));
process.exit(fail ? 1 : 0);

})();
