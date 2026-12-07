// Foydalanuvchi modeli KV ustida.
//
// Kalitlar:
//   user:<email>      — {id, email, name, salt, hash, devices:[], created}
//   userid:<id>       — email (token -> foydalanuvchi)
//   users:index       — [email, ...] (admin ro'yxati uchun)
//   memory:<uid>      — {memory, version, updated}
//   cmds:<uid>        — [{id, text, device_id, status, natija, created, done}]
//   activity:<uid>    — [{kind, text, meta, at}]
//   inbox:<uid>       — egasi ↔ foydalanuvchi suhbati (api/_lib/inbox.js)
//
// Qurilma cheklovi: mac/win platformali FAOL qurilmalar soni 2 tadan oshmaydi.
// Veb-sessiya (platform 'web') limitga kirmaydi — sayt paneliga kirish hamisha mumkin.
const kv = require('./kv');
const { id } = require('./util');

const DEVICE_LIMIT = 2;

function emailKey(email) { return 'user:' + String(email || '').toLowerCase().trim(); }

async function byEmail(email) { return kv.get(emailKey(email)); }
async function byId(uid) {
  const email = await kv.get('userid:' + uid);
  return email ? byEmail(email) : null;
}
async function save(u) {
  await kv.set(emailKey(u.email), u);
  await kv.set('userid:' + u.id, u.email.toLowerCase().trim());
  const ix = (await kv.get('users:index')) || [];
  const e = u.email.toLowerCase().trim();
  if (!ix.includes(e)) { ix.push(e); await kv.set('users:index', ix); }
}

async function create({ name, email, salt, hash }) {
  const u = {
    id: id('u'), email: String(email).toLowerCase().trim(), name: String(name || '').trim(),
    salt, hash, devices: [], created: new Date().toISOString(),
    trialEnd: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),   // 24 soatlik bepul sinov
  };
  await save(u);
  return u;
}

/** Qurilmani ulash. Natija: {device} yoki {error, devices} (limit to'lgan). */
function attachDevice(u, { name, platform }) {
  platform = ['mac', 'win', 'web'].includes(platform) ? platform : 'web';
  name = String(name || platform).slice(0, 60);
  // O'sha qurilma qayta login qilsa — yangi o'rin olmaydi.
  let d = u.devices.find(x => x.name === name && x.platform === platform);
  if (d) { d.active = true; d.last = new Date().toISOString(); return { device: d }; }
  if (platform !== 'web') {
    const faol = u.devices.filter(x => x.active && x.platform !== 'web');
    if (faol.length >= DEVICE_LIMIT) {
      return { error: 'qurilma_limiti', devices: faol.map(pub) };
    }
  }
  d = { id: id('d'), name, platform, active: true, created: new Date().toISOString(), last: new Date().toISOString() };
  u.devices.push(d);
  return { device: d };
}

/** Token qurilmasi hali ulanganmi? "Uzish" bosilgan qurilmaning tokeni (30 kun amal qiladi) endi o'tmaydi. */
function tokenOk(u, t) {
  if (!u) return false;
  if (!t || !t.d) return true;                      // qurilmasiz eski token
  const d = u.devices.find(x => x.id === t.d);
  return !!(d && d.active);
}

function pub(d) { return { id: d.id, name: d.name, platform: d.platform, active: d.active, last: d.last }; }
function pubUser(u) {
  return { id: u.id, email: u.email, name: u.name, created: u.created, plan: u.plan || 'bepul', trialEnd: u.trialEnd || null, devices: u.devices.map(pub) };
}

async function logActivity(uid, entry) {
  const list = (await kv.get('activity:' + uid)) || [];
  list.push({ ...entry, at: new Date().toISOString() });
  await kv.set('activity:' + uid, list.slice(-200));
}

module.exports = { byEmail, byId, save, create, attachDevice, tokenOk, pub, pubUser, logActivity, DEVICE_LIMIT };
