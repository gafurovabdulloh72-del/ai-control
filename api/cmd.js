// Buyruq navbati: saytdan berilgan buyruq foydalanuvchining qurilmasiga boradi.
// POST /api/cmd {text, device_id}        — paneldan yangi buyruq
// GET  /api/cmd                          — mening buyruqlarim (holati bilan)
// POST /api/cmd {action:'poll'}          — ILOVA so'raydi: menga buyruq bormi? (token ichida d bor)
// POST /api/cmd {action:'natija', id, ok, natija} — ilova bajarib natijani qaytaradi
const { body, send, preflight, id } = require('./_lib/util');
const auth = require('./_lib/auth');
const kv = require('./_lib/kv');
const users = require('./_lib/users');

module.exports = async (req, res) => {
  if (preflight(req, res)) return;
  const t = auth.fromReq(req);
  if (!t) return send(res, 401, { error: 'Kirish kerak' });
  const key = 'cmds:' + t.u;

  if (req.method === 'GET') {
    const list = (await kv.get(key)) || [];
    return send(res, 200, { cmds: list.slice(-30).reverse() });
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'GET yoki POST' });

  const b = await body(req);

  // Ilova polling: shu qurilmaga (yoki qurilma ko'rsatilmagan) eng eski 'yangi' buyruq.
  if (b.action === 'poll') {
    if (!t.d) return send(res, 400, { error: 'Qurilma tokeni kerak' });
    const u = await users.byId(t.u);
    if (!users.tokenOk(u, t)) return send(res, 401, { error: 'Bu qurilma uzilgan — qayta kiring', code: 'uzilgan' });
    if (u) {
      const d = u.devices.find(x => x.id === t.d);
      // "Oxirgi faollik"ni har pollda emas, 2 daqiqada bir yozamiz — har yozuv KV so'rovi,
      // bepul limit (Upstash ~10k buyruq/kun) polling'ning o'ziga ketib qolmasin.
      if (d && (!d.last || Date.now() - Date.parse(d.last) > 120000)) {
        d.last = new Date().toISOString();
        await users.save(u);
      }
    }
    const list = (await kv.get(key)) || [];
    const cmd = list.find(c => c.status === 'yangi' && (!c.device_id || c.device_id === t.d));
    if (!cmd) return send(res, 200, { cmd: null });
    cmd.status = 'olindi';
    cmd.olindi = new Date().toISOString();
    cmd.device_id = t.d;
    await kv.set(key, list);
    return send(res, 200, { cmd });
  }

  // Ilova natijani qaytaradi.
  if (b.action === 'natija') {
    const list = (await kv.get(key)) || [];
    const cmd = list.find(c => c.id === b.id);
    if (!cmd) return send(res, 404, { error: 'Buyruq topilmadi' });
    cmd.status = b.ok ? 'bajarildi' : 'xato';
    cmd.natija = String(b.natija || '').slice(0, 4000);
    cmd.done = new Date().toISOString();
    await kv.set(key, list);
    await users.logActivity(t.u, {
      kind: 'cmd', text: `Buyruq ${cmd.status}: ${cmd.text.slice(0, 80)}`,
      meta: { natija: cmd.natija.slice(0, 300) },
    });
    return send(res, 200, { ok: true });
  }

  // Paneldan yangi buyruq.
  const text = String(b.text || '').trim();
  if (!text) return send(res, 400, { error: 'Buyruq matni bo‘sh' });
  const list = (await kv.get(key)) || [];
  const cmd = {
    id: id('c'), text: text.slice(0, 2000), device_id: b.device_id ? String(b.device_id).slice(0, 40) : null,
    status: 'yangi', created: new Date().toISOString(),
  };
  list.push(cmd);
  await kv.set(key, list.slice(-50));
  await users.logActivity(t.u, { kind: 'cmd', text: `Buyruq berildi: ${cmd.text.slice(0, 80)}` });
  send(res, 200, { ok: true, cmd });
};
