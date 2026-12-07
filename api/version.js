// GET /api/version?platform=mac|win -> eng yangi versiya va yuklab olish havolasi.
// Ilova shuni tekshirib "Yangilash" tugmasini ko'rsatadi.
const { send, preflight } = require('./_lib/util');
const releases = require('./_lib/releases.json');
// Vercel Hobby rejasida ko'pi bilan 12 ta funksiya bo'ladi, shuning uchun /api/holat va
// /api/yuklash alohida fayl emas — vercel.json ularni shu yerga ?x=holat|yuklash bilan yo'naltiradi.
const holat = require('./_lib/holat');
const yuklash = require('./_lib/yuklash');

module.exports = (req, res) => {
  const url = new URL(req.url, 'http://x');
  const x = url.searchParams.get('x');
  if (x === 'holat') return holat(req, res);
  if (x === 'yuklash') return yuklash(req, res);
  if (preflight(req, res)) return;
  const platform = url.searchParams.get('platform');
  if (platform) {
    const r = releases[platform];
    if (!r) return send(res, 404, { error: 'Bu platforma uchun hali build yo‘q', platform });
    return send(res, 200, r);
  }
  send(res, 200, releases);
};
