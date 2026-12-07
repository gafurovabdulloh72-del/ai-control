// GET /api/holat — server to'g'ri sozlanganmi? Kalit QIYMATLARI hech qachon qaytmaydi, faqat bor/yo'q.
// Vercel'da env o'zgartirgach QAYTA DEPLOY kerak — shu sahifa deploy ishlaganini ko'rsatadi.
const { send, preflight } = require('./_lib/util');
const kv = require('./_lib/kv');
const auth = require('./_lib/auth');

module.exports = async (req, res) => {
  if (preflight(req, res)) return;
  const claude = !!process.env.CLAUDE_KEY;
  const gemini = !!(process.env.GEMINI_KEY || process.env.GOOGLE_API_KEY);
  const tuzatish = [];
  if (!claude && !gemini) tuzatish.push('AI kaliti yo‘q: Vercel → Settings → Environment Variables → GEMINI_KEY (yoki CLAUDE_KEY) qo‘shing, so‘ng Redeploy.');
  if (kv.demo) tuzatish.push('Ma’lumotlar bazasi ulanmagan: Vercel → Storage → Upstash Redis (bepul) ulang, so‘ng Redeploy.');
  if (auth.sirDemo) tuzatish.push('TOKEN_SIR qo‘yilmagan: istalgan uzun tasodifiy matn kiriting (akkaunt xavfsizligi uchun).');
  send(res, 200, {
    ai: { claude, gemini, ishlaydi: claude || gemini },
    baza: !kv.demo,
    tokenSir: !auth.sirDemo,
    admin: !!process.env.ADMIN_PAROL,
    tayyor: (claude || gemini) && !kv.demo && !auth.sirDemo,
    tuzatish,
  });
};
