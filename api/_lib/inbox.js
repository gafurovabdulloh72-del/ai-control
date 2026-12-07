// Egasi (admin) ↔ foydalanuvchi suhbati — Pro tarifni sotish va yordam uchun.
// KV 'inbox:<uid>' = [{id, from:'admin'|'user', text, at, read}]; oxirgi 200 ta xabar.
//   read — qabul qiluvchi o'qiganmi (admin xabari uchun: foydalanuvchi ilova/saytda ochdi;
//          foydalanuvchi xabari uchun: admin suhbatni ochdi).
const kv = require('./kv');
const { id } = require('./util');

const MAX = 200, MAX_TEXT = 1000;
const key = uid => 'inbox:' + uid;

async function list(uid) { return (await kv.get(key(uid))) || []; }

/** from: 'admin' | 'user'. Natija: {ok, msg} yoki {ok:false, error}. */
async function add(uid, from, text, now = Date.now()) {
  text = String(text || '').trim().slice(0, MAX_TEXT);
  if (!text) return { ok: false, error: 'Xabar bo‘sh' };
  const l = await list(uid);
  if (from === 'user') {
    // Spamdan himoya: javob olmasdan 1 daqiqada 5 tadan ko'p yozmasin.
    const yaqin = l.filter(m => m.from === 'user' && now - Date.parse(m.at) < 60000);
    if (yaqin.length >= 5) return { ok: false, error: 'Juda tez yozyapsiz — bir daqiqa kuting', code: 'tez' };
  }
  const msg = { id: id('m'), from, text, at: new Date(now).toISOString(), read: false };
  l.push(msg);
  await kv.set(key(uid), l.slice(-MAX));
  return { ok: true, msg };
}

/** who — kim o'qidi ('user': admin xabarlari o'qildi; 'admin': foydalanuvchi xabarlari o'qildi). */
async function markRead(uid, who) {
  const l = await list(uid);
  const from = who === 'user' ? 'admin' : 'user';
  let o = false;
  for (const m of l) if (m.from === from && !m.read) { m.read = true; o = true; }
  if (o) await kv.set(key(uid), l);
  return l;
}

/** who ning o'qimagan xabarlari soni. */
function unread(l, who) {
  const from = who === 'user' ? 'admin' : 'user';
  return l.filter(m => m.from === from && !m.read).length;
}

module.exports = { list, add, markRead, unread, MAX_TEXT };
