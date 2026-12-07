// GET /api/yuklash?platform=mac -> eng yangi qadoqqa yo'naltiradi (versiya nomli fayl: AI-Suhbat-1.13.0.pkg).
// Sayt havolalari shu manzilga qaraydi — yangi versiya chiqqanda havolani o'zgartirish shart emas,
// va har versiya o'z nomi bilan yuklanadi (brauzer "(1)" qo'shmaydi).
const releases = require('./_lib/releases.json');

module.exports = (req, res) => {
  const platform = new URL(req.url, 'http://x').searchParams.get('platform') || 'mac';
  const r = releases[platform];
  if (!r) {
    res.statusCode = 404;
    res.setHeader('content-type', 'text/plain; charset=utf-8');
    return res.end('Bu platforma uchun hali qadoq yo‘q');
  }
  res.statusCode = 302;
  res.setHeader('location', r.url);
  res.setHeader('cache-control', 'no-store');
  res.end();
};
