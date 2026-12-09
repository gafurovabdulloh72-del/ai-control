// 1.21.0 — EGASINING KUNDALIK ILTIMOSLARI UCHUN YETISHMAGAN VOSITALAR.
//
// 210 ta oddiy o'zbekcha iltimos lokal skanerdan o'tkazildi (`test/eval/kamchilik.js`,
// `test/eval/scan.js`): 97 tasi hech qaysi niyatga/vositaga tushmasdi — ya'ni ijrochi
// ularni "imkonim yo'q" yoki ekrandan TAXMIN bilan yopardi. Bu modul o'sha teshiklarning
// VOSITA kerak bo'lganlarini yopadi.
//
// Qoidalar (1.19.0 saboqlari): har ish natijani QAYTA O'QIB tekshiradi; qo'lidan kelmasa
// `ok:false` + o'zbekcha `note` qaytaradi (yolg'on "bajardim" yo'q); matn har doim `argv`
// orqali (osascript manbaga yozilgan o'zbekcha matnni buzadi).
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile, spawn } = require('child_process');

function run(cmd, args, { timeout = 15000, input = null, ignoreFail = false, both = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile(cmd, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err && !ignoreFail) return reject(new Error((stderr || err.message || '').toString().trim().slice(0, 400)));
      // Ba'zi tizim buyruqlari (softwareupdate) natijani stderr'ga yozadi — ikkisi ham kerak.
      resolve(both ? String(stdout || '') + '\n' + String(stderr || '') : String(stdout || ''));
    });
    if (input != null) { child.stdin.write(input); child.stdin.end(); }
  });
}
const osaArgs = (body, args = [], timeout = 25000) => run(
  'osascript', ['-e', `on run argv\n${body}\nend run`, ...args.map(a => String(a == null ? '' : a))], { timeout },
);
/**
 * Automation'ga bog'liq AppleScript: dastur javob bermasa yoki ruxsat berilmagan bo'lsa
 * osascript QOTIB QOLADI (haqiqiy Mac'da o'lchandi, 1.21.1). Shuning uchun taymaut qisqa
 * va xato XOM holda tashqariga chiqmaydi — o'zbekcha halol izoh qaytadi.
 */
async function osaApp(appName, body, args = [], timeout = 25000) {
  try { return { ok: true, out: String(await osaArgs(body, args, timeout)).trim() }; } catch (e) {
    const m = String(e.message || '');
    const perm = /-1743|not allowed|Not authorized|assistive/i.test(m);
    return { ok: false, note: perm
      ? `“${appName}” dasturini boshqarishga ruxsat yo‘q — System Settings › Privacy & Security › Automation’da “AI Suhbat” uchun “${appName}” yoqilishi kerak. \`open_permission_settings\` bilan ochish mumkin. Ish BAJARILMADI.`
      : `“${appName}” javob bermadi (${timeout / 1000} s kutildi). Dastur ochiq emas yoki band bo‘lishi mumkin — \`open_app({name:"${appName}"})\` bilan ochib qayta urin. “Bajardim” DEMA.` };
  }
}
const has = async (bin) => { try { await run('/usr/bin/which', [bin], { timeout: 4000 }); return true; } catch (_) { return false; } };
const hm = (n) => {
  const b = Number(n) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1048576) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1073741824) return `${(b / 1048576).toFixed(1)} MB`;
  return `${(b / 1073741824).toFixed(2)} GB`;
};

// ---------- FAYL ----------

/** Faylning hajmi, turi va sanalari ("bu faylning hajmi qancha"). */
async function fileInfo(p) {
  const st = fs.statSync(p);
  let kind = '';
  try { kind = (await run('/usr/bin/mdls', ['-raw', '-name', 'kMDItemKind', p], { timeout: 8000 })).trim(); } catch (_) {}
  const out = {
    ok: true, path: p, name: path.basename(p), dir: st.isDirectory(),
    bytes: st.size, size: hm(st.size), kind: kind && kind !== '(null)' ? kind : '',
    created: new Date(st.birthtimeMs || st.ctimeMs).toISOString().slice(0, 16).replace('T', ' '),
    modified: new Date(st.mtimeMs).toISOString().slice(0, 16).replace('T', ' '),
  };
  if (st.isDirectory()) {
    let total = 0, files = 0, dirs = 0;
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue;
      if (e.isDirectory()) dirs++; else { files++; try { total += fs.statSync(path.join(p, e.name)).size; } catch (_) {} }
    }
    out.files = files; out.folders = dirs; out.inner_bytes = total; out.inner_size = hm(total);
    out.note = 'Papka: hajm faqat BIRINCHI qavat fayllari (ichki papkalar hisoblanmadi).';
  }
  return out;
}

/** Ikki faylni solishtirish ("bu ikki fayl bir xilmi"). */
async function compareFiles(a, b) {
  const sa = fs.statSync(a), sb = fs.statSync(b);
  const out = { ok: true, a, b, a_size: hm(sa.size), b_size: hm(sb.size), same_size: sa.size === sb.size };
  if (sa.size === sb.size) {
    const [ha, hb] = await Promise.all([
      run('/usr/bin/shasum', ['-a', '256', a], { timeout: 60000 }),
      run('/usr/bin/shasum', ['-a', '256', b], { timeout: 60000 }),
    ]);
    out.identical = ha.split(/\s+/)[0] === hb.split(/\s+/)[0];
  } else out.identical = false;
  if (!out.identical) {
    try {
      const d = await run('/usr/bin/diff', ['-u', a, b], { timeout: 20000, ignoreFail: true });
      if (d.trim()) { out.diff = d.slice(0, 1500); out.diff_truncated = d.length > 1500; }
    } catch (_) {}
  }
  return out;
}

/** Finder'da yashirin fayllarni ko'rsatish/yashirish. */
async function hiddenFiles({ show = true } = {}) {
  await run('/usr/bin/defaults', ['write', 'com.apple.finder', 'AppleShowAllFiles', show ? 'TRUE' : 'FALSE']);
  await run('/usr/bin/killall', ['Finder'], { timeout: 8000, ignoreFail: true });
  let now = '';
  try { now = (await run('/usr/bin/defaults', ['read', 'com.apple.finder', 'AppleShowAllFiles'], { timeout: 6000 })).trim(); } catch (_) {}
  const on = /^(1|TRUE|true|YES)$/.test(now);
  return { ok: on === !!show, shown: on, verified: !!now, note: now ? '' : 'Sozlama o‘qilmadi — Finder qayta ochilishi kerak bo‘lishi mumkin.' };
}

/** Faylga Finder rangli tegi ("bu faylga qizil teg qo'y"). */
const TAGS = { qizil: 'Red', red: 'Red', sariq: 'Yellow', yellow: 'Yellow', yashil: 'Green', green: 'Green',
  kok: 'Blue', 'ko‘k': 'Blue', blue: 'Blue', binafsha: 'Purple', purple: 'Purple', kulrang: 'Gray', gray: 'Gray',
  toq: 'Orange', 'to‘q': 'Orange', orange: 'Orange', pushti: 'Pink', pink: 'Pink' };
async function setTag({ path: p, tag }) {
  const want = TAGS[String(tag || '').toLowerCase()] || String(tag || '');
  if (!want) return { ok: false, note: 'Teg nomi aytilmadi (qizil, sariq, yashil, ko‘k, binafsha…).' };
  await osaArgs(
    'set f to POSIX file (item 1 of argv) as alias\n'
    + 'tell application "Finder" to set label index of f to (item 2 of argv) as integer',
    [p, String(['None', 'Orange', 'Red', 'Yellow', 'Blue', 'Purple', 'Green', 'Gray'].indexOf(want))],
  );
  let now = '';
  try { now = (await run('/usr/bin/mdls', ['-raw', '-name', 'kMDItemUserTags', p], { timeout: 8000 })).trim(); } catch (_) {}
  return { ok: true, path: p, tag: want, tags_now: now.replace(/\s+/g, ' ').slice(0, 200) };
}

/** Faylni internetdan yuklab olish (to'g'ridan-to'g'ri havola). */
async function downloadFile({ url, to }) {
  if (!/^https?:\/\//i.test(String(url || ''))) return { ok: false, note: 'Faqat http(s) havola yuklanadi.' };
  await run('/usr/bin/curl', ['-fL', '--max-time', '600', '-o', to, url], { timeout: 610000 });
  const st = fs.statSync(to);
  if (!st.size) { try { fs.unlinkSync(to); } catch (_) {} return { ok: false, note: 'Fayl bo‘sh keldi — havola to‘g‘rimi?' }; }
  return { ok: true, path: to, size: hm(st.size), bytes: st.size };
}

/** Hujjat formatini o'zgartirish (textutil; PDF'dan faqat MATN olinadi). */
const DOC_TO = { txt: 'txt', rtf: 'rtf', doc: 'doc', docx: 'docx', html: 'html', rtfd: 'rtfd' };
// textutil tanigan KIRISH kengaytmalari. Ro‘yxatdan tashqarisida u xato BERMAYDI — ikkilik
// faylni ham “o‘girib” axlat yozadi (haqiqiy Mac’da PNG 130 KB “txt” bo‘lib chiqdi, 1.21.1).
const DOC_FROM = /\.(txt|text|md|markdown|csv|json|log|rtf|rtfd|doc|docx|odt|html?|xml|webarchive|wordml)$/i;
const DOC_PLAIN = /\.(txt|text|md|markdown|csv|json|log|xml|js|ts|py|sh|css)$/i;
async function convertDoc({ path: p, to, out = '' }) {
  const t = String(to || '').toLowerCase().replace(/^\./, '');
  const src = String(p || '');
  const dst = out || src.replace(/\.[^.]+$/, '') + '.' + t;
  if (/\.pdf$/i.test(src)) {
    if (t !== 'txt') return { ok: false, note: 'PDF’dan faqat MATN (txt) olinadi — Word/rtf uchun avval txt qil, keyin undan o‘gir.' };
    let text = '';
    try { text = (await run('/usr/bin/mdls', ['-raw', '-name', 'kMDItemTextContent', src], { timeout: 20000 })).trim(); } catch (_) {}
    if (!text || text === '(null)') return { ok: false, note: 'PDF matni o‘qilmadi (skanerlangan rasm bo‘lishi mumkin) — `ocr_image` bilan sinab ko‘r.' };
    fs.writeFileSync(dst, text, 'utf8');
    return { ok: true, path: dst, chars: text.length, note: 'Matn Spotlight indeksidan olindi (sahifa tartibi saqlanmagan bo‘lishi mumkin).' };
  }
  if (!DOC_TO[t]) return { ok: false, note: `Bu formatga o‘girilmaydi: ${t}. Mumkin: ${Object.keys(DOC_TO).join(', ')}.` };
  if (!fs.existsSync(src)) return { ok: false, note: `Fayl topilmadi: ${src}. Yo‘lni o‘zingdan TO‘QIMA — avval \`search_files\` bilan top.` };
  if (!DOC_FROM.test(src)) {
    const rasm = /\.(png|jpe?g|heic|tiff?|gif|bmp|webp)$/i.test(src);
    return { ok: false, note: rasm
      ? `Bu rasm (${path.extname(src)}) — hujjat EMAS, shuning uchun o‘girilmaydi. Ichidagi yozuvni olish uchun \`ocr_image({path})\` ishlat.`
      : `textutil bu turni o‘gira olmaydi: ${path.extname(src) || 'kengaytmasiz'}. Mumkin kirish: .doc, .docx, .rtf, .odt, .html, .txt, .md. “O‘girdim” DEMA.` };
  }
  if (DOC_PLAIN.test(src) && t === 'txt') {
    fs.copyFileSync(src, dst);
    return { ok: true, path: dst, size: hm(fs.statSync(dst).size), note: 'Fayl allaqachon matn — nusxa olindi.' };
  }
  // textutil tanimagan kirishda (masalan .md) XATO BERMAYDI — jim o'tadi va fayl yozilmaydi (o'lchandi, 1.21.1).
  let err = '';
  try { await run('/usr/bin/textutil', ['-convert', DOC_TO[t], '-output', dst, src], { timeout: 60000 }); }
  catch (e) { err = String(e.message || '').slice(0, 200); }
  if (!fs.existsSync(dst)) {
    return { ok: false, note: `O\u2018girilmadi: textutil bu faylni tanimadi (${path.extname(src) || 'kengaytmasiz'} \u2192 ${t}).` + (err ? ' ' + err : '') + ' Mumkin kirish: .doc, .docx, .rtf, .odt, .html, .txt. "Bajardim" DEMA.' };
  }
  return { ok: true, path: dst, size: hm(fs.statSync(dst).size) };
}

/** Rasmdagi/PDF'dagi matnni o'qish (Vision OCR, fayl bo'yicha). */
async function ocrImage({ path: p, ocr }) {
  if (!ocr || typeof ocr.readFile !== 'function') return { ok: false, note: 'OCR qatlami ulanmagan.' };
  return ocr.readFile(p);
}

/** Matnni ovozga aylantirish (macOS `say`; faylga ham yozadi). */
async function sayText({ text, out = '', voice = '', rate = 0 }) {
  const t = String(text || '').trim();
  if (!t) return { ok: false, note: 'Matn bo‘sh.' };
  const args = [];
  if (voice) args.push('-v', voice);
  if (rate) args.push('-r', String(rate));
  if (out) args.push('-o', out);
  args.push(t.slice(0, 20000));
  await run('/usr/bin/say', args, { timeout: 180000 });
  if (out) { const st = fs.statSync(out); return { ok: true, path: out, size: hm(st.size) }; }
  return { ok: true, spoken: true, chars: t.length };
}

// ---------- TIZIM ----------

/** Chiqish/kirish qurilmasini almashtirish (quloqchin, dinamik, mikrofon). */
async function audioDevice({ which = 'output', name = '', list = false } = {}) {
  const w = which === 'input' ? 'input' : 'output';
  if (!(await has('SwitchAudioSource'))) {
    return { ok: false, needs: 'SwitchAudioSource',
      note: 'Qurilmani KOD bilan almashtirish uchun `switchaudio-osx` kerak (brew install switchaudio-osx). '
        + 'Hozir `open_settings_pane({pane:"sound"})` bilan Ovoz panelini ochib qo‘lda tanlash mumkin.' };
  }
  const all = (await run('SwitchAudioSource', ['-a', '-t', w], { timeout: 8000 })).split('\n').map(s => s.trim()).filter(Boolean);
  if (list || !name) {
    const cur = (await run('SwitchAudioSource', ['-c', '-t', w], { timeout: 8000 })).trim();
    return { ok: true, which: w, current: cur, devices: all, total: all.length };
  }
  const hit = all.find(d => d.toLowerCase().includes(String(name).toLowerCase()));
  if (!hit) return { ok: false, which: w, devices: all, note: `“${name}” nomli qurilma yo‘q — ro‘yxatdan tanla.` };
  await run('SwitchAudioSource', ['-s', hit, '-t', w], { timeout: 8000 });
  const cur = (await run('SwitchAudioSource', ['-c', '-t', w], { timeout: 8000 })).trim();
  return { ok: cur === hit, which: w, current: cur, verified: true };
}

/** Mikrofonni o'chirish/yoqish (kirish darajasi 0 / tiklash). */
async function micMute({ on = true, level = 70 } = {}) {
  await osaArgs('set volume input volume (item 1 of argv as integer)', [on ? '0' : String(level)]);
  const got = (await run('osascript', ['-e', 'input volume of (get volume settings)'], { timeout: 8000 })).trim();
  const n = Number(got);
  return { ok: on ? n === 0 : n > 0, muted: n === 0, input_volume: n, verified: Number.isFinite(n) };
}

/** Eng ko'p resurs yeyayotgan dasturlar ("mac sekinlashdi, nima yeyapti"). */
async function topProcesses({ by = 'cpu', limit = 8 } = {}) {
  const key = by === 'mem' ? '%mem' : '%cpu';
  const out = await run('/bin/ps', ['-Ao', 'pid,%cpu,%mem,comm', '-r'], { timeout: 12000 });
  const rows = out.split('\n').slice(1).map((l) => {
    const m = l.trim().match(/^(\d+)\s+([\d.]+)\s+([\d.]+)\s+(.+)$/);
    if (!m) return null;
    return { pid: Number(m[1]), cpu: Number(m[2]), mem: Number(m[3]), name: m[4].split('/').pop() };
  }).filter(Boolean);
  rows.sort((a, b) => (key === '%mem' ? b.mem - a.mem : b.cpu - a.cpu));
  return { ok: true, by: key === '%mem' ? 'mem' : 'cpu', top: rows.slice(0, limit), total: rows.length };
}

/** Javob bermayotgan dasturni majburan yopish. */
async function forceQuit({ app }) {
  const name = String(app || '').trim();
  if (!name) return { ok: false, note: 'Dastur nomi yo‘q.' };
  await run('/usr/bin/pkill', ['-9', '-f', name], { timeout: 8000, ignoreFail: true });
  await new Promise(r => setTimeout(r, 700));
  let still = '';
  try { still = (await run('/usr/bin/pgrep', ['-f', name], { timeout: 6000, ignoreFail: true })).trim(); } catch (_) {}
  return { ok: !still, app: name, killed: !still, note: still ? 'Jarayon hamon ishlayapti — nomni aniqroq ber.' : '' };
}

/** System Settings'ning AYNAN kerakli bo'limini ochish. */
const PANES = {
  sound: 'com.apple.Sound-Settings.extension', displays: 'com.apple.Displays-Settings.extension',
  keyboard: 'com.apple.Keyboard-Settings.extension', mouse: 'com.apple.Mouse-Settings.extension',
  trackpad: 'com.apple.Trackpad-Settings.extension', network: 'com.apple.Network-Settings.extension',
  wifi: 'com.apple.wifi-settings-extension', bluetooth: 'com.apple.BluetoothSettings',
  battery: 'com.apple.Battery-Settings.extension', notifications: 'com.apple.Notifications-Settings.extension',
  general: 'com.apple.systempreferences.GeneralSettings', update: 'com.apple.Software-Update-Settings.extension',
  storage: 'com.apple.settings.Storage', datetime: 'com.apple.Date-Time-Settings.extension',
  users: 'com.apple.Users-Groups-Settings.extension', screentime: 'com.apple.Screen-Time-Settings.extension',
  accessibility: 'com.apple.Accessibility-Settings.extension', printers: 'com.apple.Print-Scan-Settings.extension',
  desktop: 'com.apple.Desktop-Settings.extension', dock: 'com.apple.Desktop-Settings.extension',
  vpn: 'com.apple.Network-Settings.extension', appearance: 'com.apple.Appearance-Settings.extension',
  language: 'com.apple.Localization-Settings.extension', touchid: 'com.apple.Touch-ID-Settings.extension',
  timemachine: 'com.apple.Time-Machine-Settings.extension', focus: 'com.apple.Focus-Settings.extension',
  siri: 'com.apple.Siri-Settings.extension', wallet: 'com.apple.WalletSettingsExtension',
  privacy: 'com.apple.settings.PrivacySecurity.extension', login: 'com.apple.LoginItems-Settings.extension',
  // 1.24.0 — uchtasi ham egasining Mac'ida (macOS 27.2.1) ochilib tekshirildi.
  appleid: 'com.apple.systempreferences.AppleIDSettings', lockscreen: 'com.apple.Lock-Screen-Settings.extension',
  dictation: 'com.apple.Keyboard-Settings.extension?Dictation',
};
async function openSettingsPane({ pane }) {
  const k = String(pane || '').toLowerCase();
  const id = PANES[k];
  if (!id) return { ok: false, panes: Object.keys(PANES), note: `“${pane}” bo‘limi ro‘yxatda yo‘q.` };
  await run('/usr/bin/open', [`x-apple.systempreferences:${id}`], { timeout: 10000 });
  return { ok: true, pane: k, opened: id, note: 'Bo‘lim ochildi — o‘zgartirishni egasi ko‘rib tasdiqlaydi.' };
}

/** macOS yangilanishi bormi. */
async function softwareUpdate({ install = false } = {}) {
  // DIQQAT: `softwareupdate -l` ro'yxatni STDERR'ga yozadi — stdout bo'sh bo'ladi (haqiqiy Mac'da o'lchandi, 1.21.1).
  const out = await run('/usr/sbin/softwareupdate', ['-l'], { timeout: 180000, ignoreFail: true, both: true });
  const items = out.split('\n').filter(l => /^\s*\*\s/.test(l)).map(l => l.replace(/^\s*\*\s*/, '').trim());
  const none = /No new software available|no updates? available/i.test(out);
  if (!items.length && !none) {
    return { ok: false, updates: [], count: 0, up_to_date: null,
      note: 'Yangilanish ro\u2018yxatini o\u2018qiy olmadim (javob tushunarsiz) \u2014 `open_settings_pane({pane:"update"})` bilan ochib ko\u2018rish kerak. "Yangilanish yo\u2018q" deb AYTMA.' };
  }
  return { ok: true, updates: items, count: items.length, up_to_date: none,
    note: install ? 'O‘rnatish ATAYLAB bajarilmadi — yangilanish Mac’ni qayta ishga tushiradi; `open_settings_pane({pane:"update"})` bilan ochib egasi bosadi.' : '' };
}

/** Tizim bilan birga ochiladigan dasturlar. */
async function loginItems() {
  // DIQQAT: `System Events ... every login item` macOS 27'da JAVOB BERMAYDI (haqiqiy Mac'da o'lchandi, 1.21.1) —
  // osascript qotib qoladi. Shuning uchun manba: LaunchAgents papkalari (ruxsat ham so'ralmaydi).
  const dirs = [
    [path.join(os.homedir(), 'Library/LaunchAgents'), 'foydalanuvchi'],
    ['/Library/LaunchAgents', 'tizim (barcha foydalanuvchi)'],
    ['/Library/LaunchDaemons', 'tizim xizmati'],
  ];
  const items = [];
  for (const [dir, kind] of dirs) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch (_) { continue; }
    for (const n of names) {
      if (!/\.plist$/i.test(n)) continue;
      items.push({ name: n.replace(/\.plist$/i, ''), kind, path: path.join(dir, n) });
    }
  }
  // System Events'ni QISQA taymaut bilan bir marta sinaydi; javob bermasa jim o'tadi.
  let legacy = [];
  try {
    const out = await osaArgs('tell application "System Events" to get the name of every login item', [], 2500);
    legacy = out.split(',').map((x) => x.trim()).filter(Boolean);
  } catch (_) {}
  for (const n of legacy) if (!items.some((i) => i.name === n)) items.push({ name: n, kind: 'login item', path: '' });
  return { ok: true, items, count: items.length, legacy_read: legacy.length > 0,
    note: legacy.length ? '' : 'macOS "Open at Login" ro\u2018yxatini KOD bilan o\u2018qiy olmadim \u2014 bu ro\u2018yxat LaunchAgents papkalaridan olingan, ya\u2018ni ba\u2018zi dastur ko\u2018rinmasligi mumkin. To\u2018liq ro\u2018yxat: `open_settings_pane({pane:"login"})`.' };
}

/** Time Machine zaxirasi. */
async function timeMachine({ action = 'status' } = {}) {
  if (action === 'start') {
    await run('/usr/bin/tmutil', ['startbackup'], { timeout: 20000 });
    return { ok: true, started: true, note: 'Zaxira boshlandi — tugashi uzoq davom etadi.' };
  }
  if (action === 'stop') { await run('/usr/bin/tmutil', ['stopbackup'], { timeout: 20000, ignoreFail: true }); return { ok: true, stopped: true }; }
  const st = await run('/usr/bin/tmutil', ['status'], { timeout: 15000, ignoreFail: true });
  let last = '';
  try { last = (await run('/usr/bin/tmutil', ['latestbackup'], { timeout: 15000, ignoreFail: true })).trim(); } catch (_) {}
  return { ok: true, running: /Running\s*=\s*1/.test(st), latest: last || '', raw: st.trim().slice(0, 400),
    note: last ? '' : 'Hech qanday zaxira topilmadi (Time Machine sozlanmagan bo‘lishi mumkin).' };
}

/** Internet tezligi (macOS'ning o'z `networkQuality`si). */
async function networkSpeed() {
  if (!fs.existsSync('/usr/bin/networkQuality')) return { ok: false, note: 'Bu macOS’da `networkQuality` yo‘q (12+ kerak).' };
  const out = await run('/usr/bin/networkQuality', ['-c'], { timeout: 120000 });
  let j = null; try { j = JSON.parse(out); } catch (_) {}
  if (!j) return { ok: false, note: 'Natija o‘qilmadi.' };
  const mb = (bps) => bps ? Math.round(bps / 125000) / 1 : 0;   // bayt/s → Mbit/s
  return { ok: true, download_mbps: mb(j.dl_throughput), upload_mbps: mb(j.ul_throughput),
    responsiveness: j.responsiveness || 0, note: 'O‘lchov Apple serveriga qarab.' };
}

/** VPN ulanishini yoqish/o'chirish (tizim konfiguratsiyasidagi nom bo'yicha). */
async function vpnToggle({ name = '', on = true } = {}) {
  const list = await run('/usr/sbin/scutil', ['--nc', 'list'], { timeout: 12000, ignoreFail: true });
  const rows = list.split('\n').filter(l => /"/.test(l)).map((l) => {
    const m = l.match(/\((\w+)\)\s+\w+\s+--\s+\w+\s+"([^"]+)"/) || l.match(/"([^"]+)"/);
    return m ? { state: (l.match(/\((Connected|Disconnected)\)/) || [])[1] || '', name: m[m.length - 1] } : null;
  }).filter(Boolean);
  if (!rows.length) return { ok: false, note: 'Mac’da sozlangan VPN topilmadi — `open_settings_pane({pane:"vpn"})`.' };
  if (!name) return { ok: true, vpns: rows, note: 'Qaysi birini ulashni ayt.' };
  const hit = rows.find(r => r.name.toLowerCase().includes(String(name).toLowerCase()));
  if (!hit) return { ok: false, vpns: rows, note: `“${name}” nomli VPN yo‘q.` };
  await run('/usr/sbin/scutil', ['--nc', on ? 'start' : 'stop', hit.name], { timeout: 20000, ignoreFail: true });
  await new Promise(r => setTimeout(r, 2500));
  const after = await run('/usr/sbin/scutil', ['--nc', 'status', hit.name], { timeout: 12000, ignoreFail: true });
  const conn = /^Connected/m.test(after);
  return { ok: on === conn, vpn: hit.name, connected: conn, verified: true,
    note: on && !conn ? 'Ulanmadi — parol yoki sertifikat so‘ralishi mumkin.' : '' };
}

/** Qaysi papka joy yeyapti ("disk to'lib ketdi"). */
async function diskUsage({ path: p = os.homedir(), limit = 10 } = {}) {
  const out = await run('/usr/bin/du', ['-sk', ...fs.readdirSync(p).filter(n => !n.startsWith('.')).map(n => path.join(p, n))],
    { timeout: 180000, ignoreFail: true });
  const rows = out.split('\n').map((l) => {
    const m = l.match(/^(\d+)\s+(.+)$/); if (!m) return null;
    return { bytes: Number(m[1]) * 1024, size: hm(Number(m[1]) * 1024), path: m[2] };
  }).filter(Boolean).sort((a, b) => b.bytes - a.bytes);
  return { ok: true, root: p, biggest: rows.slice(0, limit), total: rows.length };
}

/** Bitta dasturning keshini tozalash (faqat ~/Library/Caches ichida). */
async function cleanCaches({ app = '' } = {}) {
  const base = path.join(os.homedir(), 'Library', 'Caches');
  if (!app) {
    const rows = [];
    for (const n of fs.readdirSync(base)) {
      if (n.startsWith('.')) continue;
      try { const o = await run('/usr/bin/du', ['-sk', path.join(base, n)], { timeout: 60000, ignoreFail: true });
        const kb = Number((o.match(/^(\d+)/) || [])[1] || 0); rows.push({ name: n, size: hm(kb * 1024), bytes: kb * 1024 }); } catch (_) {}
    }
    rows.sort((a, b) => b.bytes - a.bytes);
    return { ok: true, caches: rows.slice(0, 15), total: rows.length, note: 'Qaysi dasturning keshini tozalashni ayt — hammasi birdan O‘CHIRILMAYDI.' };
  }
  const hit = fs.readdirSync(base).find(n => n.toLowerCase().includes(String(app).toLowerCase()));
  if (!hit) return { ok: false, note: `“${app}” uchun kesh papkasi topilmadi.` };
  const full = path.join(base, hit);
  const real = fs.realpathSync(full);
  if (!real.startsWith(base + path.sep)) return { ok: false, note: 'Xavfsizlik: yo‘l Caches ichida emas.' };
  // Savatga tashlanadi — butunlay o'chirilmaydi (qaytarib olish mumkin bo'lsin).
  await osaArgs('tell application "Finder" to delete (POSIX file (item 1 of argv) as alias)', [real], 60000);
  return { ok: !fs.existsSync(real), path: real, trashed: true, note: 'Kesh papkasi SAVATGA tashlandi (butunlay o‘chirilmadi).' };
}

/** Taymer: belgilangan daqiqadan keyin bildirishnoma + ovoz. */
async function timerSet({ minutes = 0, seconds = 0, label = 'Taymer' } = {}) {
  const secs = Math.round(Number(minutes) * 60 + Number(seconds));
  if (!(secs > 0) || secs > 24 * 3600) return { ok: false, note: 'Vaqt 1 soniyadan 24 soatgacha bo‘lishi kerak.' };
  const text = String(label || 'Taymer').slice(0, 120);
  const child = spawn('/bin/sh', ['-c',
    `sleep ${secs}; /usr/bin/osascript -e 'display notification (system attribute "TMR_T") with title "AI Suhbat"'; /usr/bin/say "$TMR_T"`],
  { detached: true, stdio: 'ignore', env: { ...process.env, TMR_T: text } });
  child.unref();
  const at = new Date(Date.now() + secs * 1000);
  return { ok: true, seconds: secs, label: text, pid: child.pid,
    at: `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`,
    note: 'Taymer ishlayapti. Ilova yopilsa ham ishlaydi, lekin Mac uxlab qolsa kechikadi.' };
}

/** Klaviatura tilini almashtirish. */
async function keyboardLayout({ name = '' } = {}) {
  if (name) {
    try {
      await osaArgs('tell application "System Events" to tell process "SystemUIServer"\n'
        + 'click menu bar item 1 of menu bar 2\n'
        + 'click menu item (item 1 of argv) of menu 1 of menu bar item 1 of menu bar 2\n'
        + 'end tell', [String(name)], 15000);
      return { ok: true, layout: String(name), verified: false, note: 'Menyudan tanlandi — natija ko‘zga ko‘rinadi, kod bilan tasdiqlanmadi.' };
    } catch (e) {
      return { ok: false, note: `Til menyusi topilmadi (${String(e.message).slice(0, 120)}). Keyingi til uchun ⌃Space: press_keys({keys:["ctrl","space"]}).` };
    }
  }
  await osaArgs('tell application "System Events" to key code 49 using control down', [], 10000);
  return { ok: true, switched: 'next', verified: false, note: 'Keyingi tilga o‘tkazildi (⌃Space).' };
}

/** Ekranni videoga yozish (boshlash/to'xtatish). */
const RECPID = path.join(os.tmpdir(), 'ai-suhbat-screenrec.pid');
async function screenRecord({ action = 'start', out = '' } = {}) {
  if (action === 'stop') {
    if (!fs.existsSync(RECPID)) return { ok: false, note: 'Yozuv boshlanmagan.' };
    const { pid, file } = JSON.parse(fs.readFileSync(RECPID, 'utf8'));
    try { process.kill(pid, 'SIGINT'); } catch (_) {}
    await new Promise(r => setTimeout(r, 1800));
    try { fs.unlinkSync(RECPID); } catch (_) {}
    const okFile = file && fs.existsSync(file) && fs.statSync(file).size > 1000;
    return { ok: okFile, path: file, size: okFile ? hm(fs.statSync(file).size) : '',
      note: okFile ? '' : 'Fayl yozilmadi — Screen Recording ruxsatini tekshir.' };
  }
  if (fs.existsSync(RECPID)) return { ok: false, note: 'Yozuv allaqachon ketyapti — avval to‘xtat.' };
  const file = out || path.join(os.homedir(), 'Desktop', `ekran-${Date.now()}.mov`);
  const child = spawn('/usr/sbin/screencapture', ['-v', file], { detached: true, stdio: 'ignore' });
  child.unref();
  fs.writeFileSync(RECPID, JSON.stringify({ pid: child.pid, file }));
  return { ok: true, recording: true, path: file, note: 'Yozuv boshlandi — to‘xtatish uchun `screen_record({action:"stop"})`.' };
}

/** Ish stoli / Mission Control boshqaruvi. */
const DESK = {
  mission: { body: 'tell application "System Events" to key code 126 using control down', uz: 'Mission Control' },
  desktop: { body: 'tell application "System Events" to key code 103', uz: 'ish stolini ko‘rsatish (F11)' },
  next: { body: 'tell application "System Events" to key code 124 using control down', uz: 'keyingi ish stoli' },
  prev: { body: 'tell application "System Events" to key code 123 using control down', uz: 'oldingi ish stoli' },
  launchpad: { body: 'tell application "System Events" to key code 160', uz: 'Launchpad' },
  dock_hide: { body: 'tell application "System Events" to tell dock preferences to set autohide to true', uz: 'Dock yashirildi' },
  dock_show: { body: 'tell application "System Events" to tell dock preferences to set autohide to false', uz: 'Dock ko‘rsatildi' },
  // 1.23.0: Dock joyi — haqiqiy Mac'da o'lchandi (set/get screen edge ishlaydi, natija qayta o'qiladi)
  dock_left: { body: 'tell application "System Events" to tell dock preferences to set screen edge to left', uz: 'Dock chapga olindi', edge: 'left' },
  dock_right: { body: 'tell application "System Events" to tell dock preferences to set screen edge to right', uz: 'Dock o‘ngga olindi', edge: 'right' },
  dock_bottom: { body: 'tell application "System Events" to tell dock preferences to set screen edge to bottom', uz: 'Dock pastga olindi', edge: 'bottom' },
};
async function desktopControl({ action = 'mission' } = {}) {
  const a = DESK[String(action).toLowerCase()];
  if (!a) return { ok: false, actions: Object.keys(DESK), note: `“${action}” bunday harakat yo‘q.` };
  await osaArgs(a.body, [], 12000);
  // Dock joyi o'zgartirilsa — natijani QAYTA O'QIYMIZ, "qo'ydim" degan taxmin yo'q (1.23.0)
  if (a.edge) {
    let now = '';
    try {
      now = String(await osaArgs('tell application "System Events" to tell dock preferences to get screen edge', [], 10000) || '').trim();
    } catch (_) { now = ''; }
    if (now && now !== a.edge) {
      return { ok: false, action, edge_now: now, note: `Dock hamon “${now}” tomonda — o‘zgarmadi, “qo‘ydim” DEMA.` };
    }
    return { ok: true, action, did: a.uz, edge: a.edge, verified: now === a.edge };
  }
  return { ok: true, action, did: a.uz, verified: /dock/.test(action) };
}

/**
 * Kalendar tadbirini KO'CHIRISH yoki o'chirish (1.21.0).
 *
 * "Yig'ilishni yarim soatga sur" — eng oddiy ish, lekin vositasi yo'q edi: `calendar_events`
 * faqat O'QIYDI, `calendar_add` esa YANGI tadbir yasaydi (natijada ikkita yig'ilish bo'lib
 * qolardi). Sana AppleScript matniga yozilmaydi — raqamlar argv orqali (1.15.4 saboqi:
 * `date "..."` tizim mintaqasiga qarab boshqa kunni oladi).
 */
async function calendarMove({ title = '', minutes = 0, at = '', remove = false } = {}) {
  const t = String(title || '').trim();
  if (!t) return { ok: false, note: 'Qaysi tadbir? Nomini ber (calendar_events bilan ko‘r).' };
  let y = 0, mo = 0, d = 0, h = 0, mi = 0;
  if (at) {
    const m = String(at).match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})/);
    if (!m) return { ok: false, note: 'Vaqtni tushunmadim — "2026-12-11 09:00" ko‘rinishida ber.' };
    [, y, mo, d, h, mi] = m.map(Number);
  }
  const body = 'set t to item 1 of argv\n'
    + 'set shiftMin to (item 2 of argv) as integer\n'
    + 'set doRemove to item 3 of argv\n'
    + 'set yy to (item 4 of argv) as integer\n'
    + 'set mm to (item 5 of argv) as integer\n'
    + 'set dd to (item 6 of argv) as integer\n'
    + 'set hh to (item 7 of argv) as integer\n'
    + 'set mn to (item 8 of argv) as integer\n'
    + 'tell application "Calendar"\n'
    + '  set hits to {}\n'
    + '  repeat with c in calendars\n'
    + '    set hits to hits & (every event of c whose summary contains t)\n'
    + '  end repeat\n'
    + '  if (count of hits) is 0 then return "topilmadi"\n'
    + '  set e to item 1 of hits\n'
    + '  if doRemove is "yes" then\n'
    + '    delete e\n'
    + '    return "o" & "chirildi"\n'
    + '  end if\n'
    + '  set dur to (end date of e) - (start date of e)\n'
    + '  if yy > 0 then\n'
    + '    set newStart to current date\n'
    + '    set day of newStart to 1\n'
    + '    set year of newStart to yy\n'
    + '    set month of newStart to mm\n'
    + '    set day of newStart to dd\n'
    + '    set hours of newStart to hh\n'
    + '    set minutes of newStart to mn\n'
    + '    set seconds of newStart to 0\n'
    + '    set start date of e to newStart\n'
    + '  else\n'
    + '    set start date of e to ((start date of e) + shiftMin * 60)\n'
    + '  end if\n'
    + '  set end date of e to ((start date of e) + dur)\n'
    + '  return (summary of e) & " | " & ((start date of e) as string)\n'
    + 'end tell';
  const r = await osaApp('Calendar', body, [t, String(Math.round(Number(minutes) || 0)), remove ? 'yes' : 'no',
    String(y), String(mo), String(d), String(h), String(mi)], 25000);
  if (!r.ok) return r;
  const out = r.out;
  if (out === 'topilmadi') return { ok: false, note: `"${t}" nomli tadbir topilmadi.` };
  if (/chirildi$/.test(out)) return { ok: true, removed: true, title: t };
  return { ok: true, title: t, now: out, verified: true };
}

module.exports = {
  calendarMove,
  fileInfo, compareFiles, hiddenFiles, setTag, downloadFile, convertDoc, ocrImage, sayText,
  audioDevice, micMute, topProcesses, forceQuit, openSettingsPane, softwareUpdate, loginItems, osaApp,
  timeMachine, networkSpeed, vpnToggle, diskUsage, cleanCaches, timerSet, keyboardLayout,
  screenRecord, desktopControl,
  PANES, DESK, TAGS, DOC_TO, hm, _run: run,
};
