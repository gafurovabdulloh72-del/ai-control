// Akkaunt — ilovani AI Suhbat serveriga (sayt) ulaydigan qism. Sof Node, Electron'siz,
// shuning uchun Linux'da ham test qilinadi.
//
// Nima beradi:
//   - login/ro'yxat: xotira GPT/Claude'dagi kabi akkauntda yuradi, 2 qurilma cheklovi serverda
//   - xotira sinxroni: suhbatdan keyin push, kirganda pull + MERGE (lib/memory.mergeImport —
//     hech narsa yo'qolmaydi, server bilan lokal birlashadi)
//   - buyruq polling: saytdagi paneldan berilgan ish shu qurilmaga keladi
//   - yangilanish: /api/version bilan solishtirib ".pkg/.exe chiqdi" deyish
//   - proxyKey: foydalanuvchining o'z Claude kaliti bo'lmasa, lib/claude.js so'rovlari
//     server orqali o'tadi (kalit serverda) — "proxy|<server>|<token>" ko'rinishida.
const DEFAULT_SERVER = 'https://ai-control-uz.vercel.app';

function serverUrl(s) { return String((s && s.serverUrl) || DEFAULT_SERVER).replace(/\/+$/, ''); }

async function api(base, path, { method = 'GET', body, token, timeoutMs = 20000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(base + '/api/' + path, {
      method,
      signal: ctrl.signal,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: 'Bearer ' + token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'Server javob bermadi (timeout)' : 'Tarmoq xatosi: ' + e.message);
  } finally { clearTimeout(timer); }
  let j = null;
  try { j = await res.json(); } catch (_) { j = {}; }
  if (!res.ok) {
    const err = new Error(j.error || `Server xatosi (HTTP ${res.status})`);
    err.status = res.status;
    err.code = j.code;
    err.devices = j.devices;
    throw err;
  }
  return j;
}

/** Kirish. { token, user, device, memory } yoki qurilma limiti xatosi (err.code='qurilma_limiti'). */
function login(s, { email, parol, deviceName, platform }) {
  return api(serverUrl(s), 'login', {
    method: 'POST',
    body: { email, parol, qurilma: { name: deviceName, platform } },
  });
}

function register(s, { name, email, parol }) {
  return api(serverUrl(s), 'register', { method: 'POST', body: { name, email, parol } });
}

function me(s, token) { return api(serverUrl(s), 'me', { token }); }

/** Egasi bilan suhbat: ochilganda egasining xabarlari "o'qildi" bo'ladi. */
function inbox(s, token) { return api(serverUrl(s), 'me?what=xabar', { token }); }
function sendMessage(s, token, text) {
  return api(serverUrl(s), 'me', { method: 'POST', token, body: { action: 'xabar', text } });
}

function detachDevice(s, token, deviceId) {
  return api(serverUrl(s), 'me', { method: 'POST', token, body: { action: 'uzish', device_id: deviceId } });
}

/** Serverdagi xotira. { memory, version } */
function pullMemory(s, token) { return api(serverUrl(s), 'memory', { token }); }

/**
 * Xotirani serverga yozish. Server 409 ('eski_versiya') qaytarsa — serverdagi yangiroq
 * nusxani beradi; chaqiruvchi merge qilib qayta urinadi (pushMerged shuni qiladi).
 */
function pushMemory(s, token, memory, version) {
  return api(serverUrl(s), 'memory', { method: 'PUT', token, body: { memory, version } });
}

/**
 * To'liq sinxron qadam: lokal xotirani serverga yozadi; server yangiroq bo'lsa
 * merge(lokal, serverniki) qilib yana yozadi. Qaytadi: { memory, version } — lokalga
 * saqlanishi kerak bo'lgan yakuniy holat.
 */
async function syncMemory(s, token, localMemory, localVersion, merge) {
  try {
    const r = await pushMemory(s, token, localMemory, localVersion || 0);
    return { memory: localMemory, version: r.version };
  } catch (e) {
    if (e.status !== 409 || !e.message.includes('eski_versiya')) throw e;
    // Serverda yangiroq nusxa bor (boshqa qurilma yozgan). Birlashtiramiz — ikkala
    // tomondagi faktlar ham qoladi — va birlashganini yozamiz.
    const srv = await pullMemory(s, token);
    const merged = merge(localMemory, srv.memory || {});
    const r2 = await pushMemory(s, token, merged, srv.version);
    return { memory: merged, version: r2.version };
  }
}

/** Saytdan kelgan navbatdagi buyruq (yo'q bo'lsa null). */
async function pollCmd(s, token) {
  const r = await api(serverUrl(s), 'cmd', { method: 'POST', token, body: { action: 'poll' }, timeoutMs: 10000 });
  return r.cmd || null;
}

function cmdResult(s, token, id, ok, natija) {
  return api(serverUrl(s), 'cmd', {
    method: 'POST', token,
    body: { action: 'natija', id, ok, natija: String(natija || '').slice(0, 4000) },
  });
}

function sendActivity(s, token, kind, text, meta) {
  return api(serverUrl(s), 'activity', { method: 'POST', token, body: { kind, text, meta }, timeoutMs: 10000 });
}

/** "1.12.1" -> [1,12,1]; yangi versiya katta bo'lsa true. */
function newerVersion(hozirgi, yangi) {
  const p = v => String(v || '').split('.').map(n => parseInt(n, 10) || 0);
  const a = p(hozirgi), b = p(yangi);
  for (let i = 0; i < 3; i++) { if ((b[i] || 0) > (a[i] || 0)) return true; if ((b[i] || 0) < (a[i] || 0)) return false; }
  return false;
}

/**
 * Yangilanish tekshiruvi. 1.38.0 dan javob shakli { update, shellMin }:
 * - update — yangi versiya bo'lsa {version,url,notes}, bo'lmasa null (eski ma'no o'zgarmadi);
 * - shellMin — serverdagi releases.json'da ko'rsatilgan eng past Electron QOBIQ major
 *   versiyasi (oddiy yangilanish faqat app.asar ni almashtiradi, qobiq to'liq
 *   o'rnatishdan qoladi — eskirsa ilova egasiga aytishi uchun shu raqam kerak).
 *   Server bermasa 0.
 */
async function checkUpdate(s, currentVersion, platform) {
  const r = await api(serverUrl(s), 'version?platform=' + (platform === 'win32' || platform === 'win' ? 'win' : 'mac'));
  const shellMin = r && Number(r.shellMin) > 0 ? Math.floor(Number(r.shellMin)) : 0;
  if (!r || !r.version || !newerVersion(currentVersion, r.version)) return { update: null, shellMin };
  const url = /^https?:/.test(r.url) ? r.url : serverUrl(s) + r.url;
  return { update: { version: r.version, url, notes: r.notes || '' }, shellMin };
}

/** lib/claude.js tushunadigan proxy-kalit: so'rovlar server orqali, kalit serverda. */
function proxyKey(s) {
  return s && s.accountToken ? `proxy|${serverUrl(s)}|${s.accountToken}` : '';
}

/** Ishlatiladigan Claude kaliti: o'z kaliti bo'lsa o'sha, bo'lmasa akkaunt orqali server. */
function claudeKeyFor(s) {
  return (s && s.claudeKey) || proxyKey(s);
}

/** Gemini kaliti: o'zi kiritgan bo'lsa o'sha, bo'lmasa akkaunt orqali server (generateContent uchun). */
function geminiKeyFor(s) {
  return (s && s.apiKey) || proxyKey(s);
}

/** Akkaunt holati + bugungi sarf (server /api/me). Xato bo'lsa null. */
async function usage(s) {
  if (!s || !s.accountToken) return null;
  try {
    const r = await me(s, s.accountToken);
    return { plan: (r.user && r.user.plan) || 'bepul', sarf: r.sarf || null, devices: (r.user && r.user.devices) || [], unread: r.unread || 0 };
  } catch (_) { return null; }
}

module.exports = {
  geminiKeyFor, usage,
  DEFAULT_SERVER, serverUrl, api,
  login, register, me, detachDevice, inbox, sendMessage,
  pullMemory, pushMemory, syncMemory,
  pollCmd, cmdResult, sendActivity,
  checkUpdate, newerVersion,
  proxyKey, claudeKeyFor,
};
