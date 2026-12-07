// Mayda yordamchilar: JSON tana, javob, id.
const crypto = require('crypto');
const kv = require('./kv');

async function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;   // Vercel ba'zan o'zi o'qiydi
  let b = '';
  for await (const c of req) b += c;
  try { return JSON.parse(b || '{}'); } catch (_) { return {}; }
}

function send(res, code, obj) {
  res.statusCode = code;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  // Ilovadan (file:// yoki app://) kelgan so'rovlar uchun CORS ochiq.
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', 'content-type, authorization, x-token, x-admin');
  res.setHeader('access-control-allow-methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.end(JSON.stringify(kv.demo ? { ...obj, demo: true } : obj));
}

/** OPTIONS preflight'ni o'zi qaytaradi; true = so'rov tugadi. */
function preflight(req, res) {
  if (req.method !== 'OPTIONS') return false;
  send(res, 204, {});
  return true;
}

function id(prefix = 'x') {
  return prefix + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
}

module.exports = { body, send, preflight, id };
