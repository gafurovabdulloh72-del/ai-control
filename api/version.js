// GET /api/version?platform=mac|win -> eng yangi versiya va yuklab olish havolasi.
// Ilova shuni tekshirib "Yangilash" tugmasini ko'rsatadi.
const { send, preflight } = require('./_lib/util');
const releases = require('./_lib/releases.json');

module.exports = (req, res) => {
  if (preflight(req, res)) return;
  const url = new URL(req.url, 'http://x');
  const platform = url.searchParams.get('platform');
  if (platform) {
    const r = releases[platform];
    if (!r) return send(res, 404, { error: 'Bu platforma uchun hali build yo‘q', platform });
    return send(res, 200, r);
  }
  send(res, 200, releases);
};
