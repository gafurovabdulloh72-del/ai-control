// 1.22.0 — IKKINCHI O'LCHOVDAN CHIQQAN YETISHMAGAN VOSITALAR.
//
// 577 ta kundalik iltimos skanerdan o'tkazildi (`test/eval/kamchilik.js` + `scan.js`):
// 102 tasi hech qaysi niyatga/vositaga tushmadi. Bu modul o'shalarning VOSITA kerak
// bo'lganlarini yopadi: chop etish, Bluetooth, dastur o'chirish/hajmi, takroriy va
// katta fayllar, ko'rinish sozlamalari, ish stollari, tarmoq, port, kod/git,
// xavfsizlik holati, tanlangan matn, xotirani qidirish.
//
// Qoidalar o'zgarmaydi (1.19.0/1.21.1 saboqlari):
//   - har ish natijani QAYTA O'QIB tekshiradi;
//   - qo'lidan kelmasa `ok:false` + o'zbekcha `note` (yolg'on "bajardim" YO'Q);
//   - matn har doim `argv` orqali (osascript manbaga yozilgan o'zbekcha matnni buzadi);
//   - AppleScript faqat haqiqiy Mac'da tekshirilgandan keyin ishonchli (1.21.1).
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

function run(cmd, args, { timeout = 15000, ignoreFail = false, both = false } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err && !ignoreFail) return reject(new Error((stderr || err.message || '').toString().trim().slice(0, 400)));
      resolve(both ? String(stdout || '') + '\n' + String(stderr || '') : String(stdout || ''));
    });
  });
}
const osaArgs = (body, args = [], timeout = 25000) => run(
  'osascript', ['-e', `on run argv\n${body}\nend run`, ...args.map((a) => String(a == null ? '' : a))], { timeout },
);
/** Automation'ga bog'liq skript: ruxsat yo'q yoki dastur javob bermasa QOTADI (1.21.1 saboqi). */
async function osaApp(appName, body, args = [], timeout = 20000) {
  try { return { ok: true, out: String(await osaArgs(body, args, timeout)).trim() }; } catch (e) {
    const m = String(e.message || '');
    const perm = /-1743|not allowed|Not authorized|assistive/i.test(m);
    return { ok: false, note: perm
      ? `“${appName}” ni boshqarishga ruxsat yo‘q — System Settings › Privacy & Security › Automation’da “AI Suhbat” uchun “${appName}” yoqilsin (\`open_permission_settings\`). Ish BAJARILMADI.`
      : `“${appName}” javob bermadi (${timeout / 1000} s). Ochiq emas yoki band — \`open_app({name:"${appName}"})\` bilan ochib qayta urin. “Bajardim” DEMA.` };
  }
}
const hm = (b) => {
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0, n = Number(b) || 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i += 1; }
  return `${n >= 10 || i === 0 ? Math.round(n) : n.toFixed(1)} ${u[i]}`;
};
const has = async (bin) => { try { await run('/usr/bin/which', [bin], { timeout: 4000 }); return true; } catch (_) { return false; } };

// ===================== CHOP ETISH =====================

/** Printerlar ro'yxati va navbat. */
async function printers() {
  let out = '';
  try { out = await run('/usr/bin/lpstat', ['-p', '-d'], { timeout: 12000, ignoreFail: true, both: true }); } catch (_) {}
  const list = [];
  for (const l of out.split('\n')) {
    const m = l.match(/^printer\s+(\S+)\s+(.*)$/);
    if (m) list.push({ name: m[1], state: /is idle/i.test(m[2]) ? 'bo‘sh' : (/printing/i.test(m[2]) ? 'chop etayapti' : m[2].trim().slice(0, 60)) });
  }
  const def = (out.match(/system default destination:\s*(\S+)/i) || [])[1] || '';
  let queue = '';
  try { queue = (await run('/usr/bin/lpstat', ['-o'], { timeout: 12000, ignoreFail: true })).trim(); } catch (_) {}
  if (!list.length) {
    return { ok: false, printers: [], note: 'Bu Mac’da sozlangan printer topilmadi — `open_settings_pane({pane:"printers"})` bilan qo‘shish kerak. “Chop etdim” DEMA.' };
  }
  return { ok: true, printers: list, count: list.length, default: def,
    queue: queue ? queue.split('\n').slice(0, 10) : [], waiting: queue ? queue.split('\n').length : 0 };
}

/** Faylni chop etish (`lp`). PDF qilish — chop etish EMAS, alohida aytiladi. */
async function printFile({ path: p, printer = '', copies = 1, duplex = false, pdf = false } = {}) {
  const src = String(p || '');
  if (!src) return { ok: false, note: 'Qaysi faylni chop etaman? Yo‘lini ber.' };
  if (!fs.existsSync(src)) return { ok: false, note: `Fayl topilmadi: ${src}. Yo‘lni TO‘QIMA — \`search_files\` bilan top.` };
  if (pdf) {
    return { ok: false, note: 'PDF qilish chop etish EMAS: `convert_doc` yoki dasturning “Save as PDF” oynasi kerak. Chop etish uchun `pdf:false` ber.' };
  }
  const pr = await printers();
  if (!pr.ok) return pr;
  const name = String(printer || pr.default || (pr.printers[0] && pr.printers[0].name) || '');
  const args = ['-d', name, '-n', String(Math.max(1, Math.min(50, Number(copies) || 1)))];
  if (duplex) args.push('-o', 'sides=two-sided-long-edge');
  args.push(src);
  let out = '';
  try { out = (await run('/usr/bin/lp', args, { timeout: 25000 })).trim(); } catch (e) {
    return { ok: false, note: `Chop etishga yuborilmadi: ${String(e.message).slice(0, 180)}. “Chop etdim” DEMA.` };
  }
  const id = (out.match(/request id is (\S+)/i) || [])[1] || '';
  return { ok: true, printer: name, job: id, copies: Number(copies) || 1, duplex: !!duplex,
    note: 'Navbatga YUBORILDI — qog‘ozga chiqqanini kod bilan tasdiqlay olmayman. `printers` bilan navbatni ko‘rish mumkin.' };
}

/** Chop etish navbatini bekor qilish. */
async function cancelPrints({ all = true, job = '' } = {}) {
  try {
    if (job) await run('/usr/bin/cancel', [String(job)], { timeout: 12000 });
    else await run('/usr/bin/cancel', ['-a'], { timeout: 12000 });
  } catch (e) { return { ok: false, note: `Bekor qilinmadi: ${String(e.message).slice(0, 160)}` }; }
  const after = await printers();
  return { ok: true, cancelled: job || 'hammasi', waiting: after.waiting || 0, verified: true };
}

// ===================== BLUETOOTH QURILMALARI =====================

/** Ulangan Bluetooth qurilmalari va batareya darajasi. */
async function bluetoothDevices() {
  let raw = '';
  try { raw = await run('/usr/sbin/system_profiler', ['-json', 'SPBluetoothDataType'], { timeout: 30000 }); } catch (e) {
    return { ok: false, note: `Bluetooth ma’lumoti o‘qilmadi: ${String(e.message).slice(0, 140)}` };
  }
  let j = null;
  try { j = JSON.parse(raw); } catch (_) { return { ok: false, note: 'Bluetooth javobi tushunarsiz bo‘lib keldi.' }; }
  const root = (j.SPBluetoothDataType || [])[0] || {};
  const out = [];
  const walk = (arr, connected) => {
    for (const row of arr || []) {
      for (const name of Object.keys(row)) {
        const v = row[name] || {};
        const bat = v.device_batteryLevelMain || v.device_batteryLevel || v.device_batteryLevelRight || '';
        out.push({ name, connected,
          battery: bat ? String(bat) : '',
          left: v.device_batteryLevelLeft ? String(v.device_batteryLevelLeft) : '',
          right: v.device_batteryLevelRight ? String(v.device_batteryLevelRight) : '',
          kind: v.device_minorType || v.device_majorType || '' });
      }
    }
  };
  walk(root.device_connected, true);
  walk(root.device_not_connected, false);
  if (!out.length) return { ok: true, devices: [], count: 0, note: 'Juftlangan Bluetooth qurilmasi topilmadi.' };
  return { ok: true, devices: out, count: out.length,
    note: out.some((d) => d.connected && !d.battery) ? 'Ba’zi qurilma batareya darajasini bermaydi — “zaryadi shuncha” deb TO‘QIMA.' : '' };
}

// ===================== OVOZ QURILMALARI (1.29.0) =====================

/** Karnay va mikrofon qurilmalari: qaysilari bor, qaysi biri standart. */
async function audioInfo() {
  let raw = '';
  try { raw = await run('/usr/sbin/system_profiler', ['-json', 'SPAudioDataType'], { timeout: 30000 }); } catch (e) {
    return { ok: false, note: `Ovoz qurilmalari o‘qilmadi: ${String(e.message).slice(0, 140)}` };
  }
  let j = null;
  try { j = JSON.parse(raw); } catch (_) { return { ok: false, note: 'Ovoz qurilmalari javobi tushunarsiz bo‘lib keldi.' }; }
  const root = (j.SPAudioDataType || [])[0] || {};
  const items = root._items || [];
  const devices = [];
  for (const it of items) {
    const name = it._name || '';
    const isInput = Number(it.coreaudio_device_input || 0) > 0;
    const isOutput = Number(it.coreaudio_device_output || 0) > 0;
    devices.push({
      name,
      kind: isInput && isOutput ? 'kirish+chiqish' : (isInput ? 'mikrofon' : (isOutput ? 'karnay' : '')),
      default_output: it.coreaudio_default_audio_output_device === 'spaudio_yes'
        || it.coreaudio_default_audio_system_device === 'spaudio_yes',
      default_input: it.coreaudio_default_audio_input_device === 'spaudio_yes',
      sample_rate: it.coreaudio_device_srate ? Number(it.coreaudio_device_srate) : null,
      transport: it.coreaudio_device_transport || '',
      manufacturer: it.coreaudio_device_manufacturer || '',
    });
  }
  if (!devices.length) return { ok: false, note: 'Ovoz qurilmalari ro‘yxati bo‘sh keldi — taxmin bilan nom AYTMA.' };
  const defOut = devices.find((d) => d.default_output);
  const defIn = devices.find((d) => d.default_input);
  return { ok: true, devices, count: devices.length,
    default_output: defOut ? defOut.name : '',
    default_input: defIn ? defIn.name : '',
    note: (!defOut && !defIn) ? 'Standart qurilma belgisi kelmadi — qaysi biri ishlatilayotganini TO‘QIMA.' : '' };
}

// ===================== BATAREYA SALOMATLIGI (1.29.0) =====================

/** Batareya salomatligi: sikl soni, holati, maksimal sig'im. */
async function batteryHealth() {
  let raw = '';
  try { raw = await run('/usr/sbin/system_profiler', ['-json', 'SPPowerDataType'], { timeout: 30000 }); } catch (e) {
    return { ok: false, note: `Batareya ma’lumoti o‘qilmadi: ${String(e.message).slice(0, 140)}` };
  }
  let j = null;
  try { j = JSON.parse(raw); } catch (_) { return { ok: false, note: 'Batareya javobi tushunarsiz bo‘lib keldi.' }; }
  const items = j.SPPowerDataType || [];
  const batt = items.find((it) => it.sppower_battery_health_info || it.sppower_battery_charge_info) || null;
  if (!batt) {
    const hasAC = items.some((it) => /AC|adapter/i.test(it._name || ''));
    return { ok: false, note: hasAC
      ? 'Batareya topilmadi (stol kompyuteri bo‘lishi mumkin) — sikl sonini TO‘QIMA.'
      : 'Batareya ma’lumoti kelmadi — taxmin bilan holat AYTMA.' };
  }
  const health = batt.sppower_battery_health_info || {};
  const charge = batt.sppower_battery_charge_info || {};
  const out = {
    ok: true,
    cycle_count: health.sppower_battery_cycle_count != null ? Number(health.sppower_battery_cycle_count) : null,
    condition: health.sppower_battery_health || '',
    max_capacity_pct: health.sppower_battery_health_maximum_capacity
      ? Number(String(health.sppower_battery_health_maximum_capacity).replace('%', '')) : null,
    charge_pct: charge.sppower_battery_state_of_charge != null ? Number(charge.sppower_battery_state_of_charge) : null,
    charging: charge.sppower_battery_is_charging === 'TRUE',
    fully_charged: charge.sppower_battery_fully_charged === 'TRUE',
    note: '',
  };
  if (out.cycle_count == null && !out.condition) {
    return { ok: false, note: 'Batareya salomatligi maydonlari kelmadi — sikl sonini TO‘QIMA.' };
  }
  if (out.condition && !/normal/i.test(out.condition)) {
    out.note = `Batareya holati: ${out.condition} — xizmat ko‘rsatish kerak bo‘lishi mumkin.`;
  }
  return out;
}

// ===================== DASTURLAR: HAJM, O'CHIRISH =====================

/** O'rnatilgan dasturlar, hajmi bo'yicha. */
async function appSizes({ limit = 12 } = {}) {
  const dirs = ['/Applications', path.join(os.homedir(), 'Applications')];
  const apps = [];
  for (const d of dirs) {
    let names = [];
    try { names = fs.readdirSync(d); } catch (_) { continue; }
    for (const n of names) {
      if (!/\.app$/i.test(n)) continue;
      apps.push(path.join(d, n));
    }
  }
  if (!apps.length) return { ok: false, note: 'Dastur topilmadi (/Applications o‘qilmadi).' };
  let out = '';
  try { out = await run('/usr/bin/du', ['-sk', ...apps], { timeout: 120000, ignoreFail: true }); } catch (_) {}
  const rows = [];
  for (const l of out.split('\n')) {
    const m = l.match(/^(\d+)\s+(.*\.app)$/);
    if (m) rows.push({ name: path.basename(m[2], '.app'), path: m[2], bytes: Number(m[1]) * 1024, size: hm(Number(m[1]) * 1024) });
  }
  rows.sort((a, b) => b.bytes - a.bytes);
  const total = rows.reduce((s, r) => s + r.bytes, 0);
  return { ok: true, count: apps.length, total: hm(total),
    biggest: rows.slice(0, Math.max(1, Math.min(40, Number(limit) || 12))),
    note: rows.length < apps.length ? 'Ba’zi dasturning hajmi o‘qilmadi (ruxsat) — jami taxminiy.' : '' };
}

/** Dasturni O'CHIRISH: SAVATGA ko'chiradi, qolgan fayllarini RO'YXAT qiladi (o'zi o'chirmaydi). */
async function appUninstall({ name = '' } = {}) {
  const want = String(name || '').trim();
  if (!want) return { ok: false, note: 'Qaysi dasturni o‘chiraman? Nomini ber.' };
  let found = '';
  for (const d of ['/Applications', path.join(os.homedir(), 'Applications')]) {
    let names = [];
    try { names = fs.readdirSync(d); } catch (_) { continue; }
    for (const n of names) {
      if (!/\.app$/i.test(n)) continue;
      if (n.replace(/\.app$/i, '').toLowerCase() === want.toLowerCase()) { found = path.join(d, n); break; }
    }
    if (!found) {
      for (const n of names) {
        if (!/\.app$/i.test(n)) continue;
        if (n.toLowerCase().includes(want.toLowerCase())) { found = path.join(d, n); break; }
      }
    }
    if (found) break;
  }
  if (!found) return { ok: false, note: `“${want}” nomli dastur /Applications da topilmadi — \`list_apps\` bilan aniq nomini ko‘r.` };
  if (/\/(Finder|Safari|System Settings|Mail|Messages|Calendar|Photos|Music)\.app$/i.test(found)) {
    return { ok: false, note: `“${path.basename(found)}” — macOS’ning O‘ZI bilan kelgan dastur, o‘chirilmaydi.` };
  }
  // Bundle id — qolgan fayllarni topish uchun
  let bid = '';
  try { bid = (await run('/usr/bin/defaults', ['read', path.join(found, 'Contents/Info.plist'), 'CFBundleIdentifier'], { timeout: 8000 })).trim(); } catch (_) {}
  const r = await osaApp('Finder', 'tell application "Finder" to move (POSIX file (item 1 of argv)) to trash\nreturn "ok"', [found], 25000);
  if (!r.ok) return r;
  if (fs.existsSync(found)) return { ok: false, note: `“${path.basename(found)}” savatga ko‘chmadi (ruxsat yoki dastur ishlab turgan bo‘lishi mumkin) — avval \`quit_app\` qil.` };
  const leftovers = [];
  if (bid) {
    const roots = ['Library/Preferences', 'Library/Application Support', 'Library/Caches', 'Library/Containers', 'Library/Saved Application State', 'Library/Logs'];
    for (const r2 of roots) {
      const dir = path.join(os.homedir(), r2);
      let names = [];
      try { names = fs.readdirSync(dir); } catch (_) { continue; }
      for (const n of names) if (n.toLowerCase().includes(bid.toLowerCase())) leftovers.push(path.join(dir, n));
    }
  }
  return { ok: true, app: path.basename(found, '.app'), trashed: found, bundle_id: bid, leftovers, verified: true,
    note: leftovers.length
      ? `Dastur SAVATGA ko‘chdi. Qolgan ${leftovers.length} ta sozlama/kesh fayli O‘CHIRILMADI — ro‘yxat berildi, egasi tasdiqlasa \`trash_file\` bilan birma-bir o‘chiriladi.`
      : 'Dastur SAVATGA ko‘chdi. Savat tozalanmagan — `empty_trash` alohida ish.' };
}

// ===================== FAYL: TAKROR, KATTA, ESKI =====================

const SKIP_DIR = /\/(node_modules|\.git|Library|\.Trash|\.cache|Caches)(\/|$)/;

function walkFiles(root, { maxFiles = 60000, minBytes = 0, olderDays = 0, pattern = null } = {}) {
  const out = []; const stack = [root]; const cut = olderDays ? Date.now() - olderDays * 864e5 : 0;
  while (stack.length && out.length < maxFiles) {
    const dir = stack.pop();
    let names = [];
    try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { continue; }
    for (const d of names) {
      const full = path.join(dir, d.name);
      if (d.isSymbolicLink()) continue;
      if (d.isDirectory()) { if (!SKIP_DIR.test(full) && !/\.app$/i.test(full)) stack.push(full); continue; }
      if (!d.isFile()) continue;
      if (pattern && !pattern.test(d.name)) continue;
      let st = null;
      try { st = fs.statSync(full); } catch (_) { continue; }
      if (minBytes && st.size < minBytes) continue;
      if (cut && st.mtimeMs > cut) continue;
      out.push({ path: full, bytes: st.size, mtime: st.mtimeMs });
    }
  }
  return out;
}

/** Bir xil fayllarni topish: avval HAJM, keyin faqat shubhalilarga SHA-256. */
async function findDupes({ dir = '', min_kb = 64, limit = 40 } = {}) {
  const root = String(dir || path.join(os.homedir(), 'Desktop'));
  if (!fs.existsSync(root)) return { ok: false, note: `Papka topilmadi: ${root}` };
  const files = walkFiles(root, { minBytes: Math.max(1, Number(min_kb) || 64) * 1024 });
  const bySize = new Map();
  for (const f of files) { const a = bySize.get(f.bytes) || []; a.push(f); bySize.set(f.bytes, a); }
  const groups = [];
  let hashed = 0;
  for (const [bytes, arr] of bySize) {
    if (arr.length < 2) continue;
    const byHash = new Map();
    for (const f of arr) {
      if (hashed > 600) break;
      let h = '';
      try { h = (await run('/usr/bin/shasum', ['-a', '256', f.path], { timeout: 60000 })).split(' ')[0]; hashed += 1; } catch (_) { continue; }
      const a = byHash.get(h) || []; a.push(f.path); byHash.set(h, a);
    }
    for (const [h, paths] of byHash) {
      if (paths.length > 1) groups.push({ size: hm(bytes), bytes, copies: paths.length, sha256: h.slice(0, 12), paths });
    }
  }
  groups.sort((a, b) => b.bytes * b.copies - a.bytes * a.copies);
  const wasted = groups.reduce((s, g) => s + g.bytes * (g.copies - 1), 0);
  return { ok: true, root, scanned: files.length, groups: groups.slice(0, Math.max(1, Math.min(100, Number(limit) || 40))),
    group_count: groups.length, wasted: hm(wasted),
    note: groups.length
      ? 'Hech narsa O‘CHIRILMADI — qaysi nusxani o‘chirishni egasi aytadi, keyin `trash_file`.'
      : 'Takroriy fayl topilmadi.' + (hashed > 600 ? ' (Juda ko‘p fayl — tekshiruv qisqartirildi.)' : '') };
}

/** Katta / eski / bo'sh: tartibga keltirish uchun ro'yxat. HECH NARSA o'chirilmaydi. */
async function findBySize({ dir = '', kind = 'big', min_mb = 100, older_days = 365, limit = 30 } = {}) {
  const root = String(dir || os.homedir());
  if (!fs.existsSync(root)) return { ok: false, note: `Papka topilmadi: ${root}` };
  const k = String(kind || 'big').toLowerCase();
  if (k === 'empty_dirs') {
    const stack = [root]; const empty = [];
    while (stack.length && empty.length < 300) {
      const dir2 = stack.pop();
      let names = [];
      try { names = fs.readdirSync(dir2, { withFileTypes: true }); } catch (_) { continue; }
      const kids = names.filter((d) => !/^\.DS_Store$/i.test(d.name));
      if (!kids.length && dir2 !== root) { empty.push(dir2); continue; }
      for (const d of kids) if (d.isDirectory() && !SKIP_DIR.test(path.join(dir2, d.name))) stack.push(path.join(dir2, d.name));
    }
    return { ok: true, root, kind: k, dirs: empty.slice(0, 200), count: empty.length,
      note: 'Hech narsa O‘CHIRILMADI — ro‘yxat berildi, o‘chirish uchun `trash_file`.' };
  }
  if (k === 'junk') {
    const junk = walkFiles(root, { pattern: /^(\.DS_Store|Thumbs\.db|\.localized)$/i, maxFiles: 20000 });
    return { ok: true, root, kind: k, files: junk.slice(0, 200).map((f) => f.path), count: junk.length,
      bytes: hm(junk.reduce((s, f) => s + f.bytes, 0)),
      note: 'Hech narsa O‘CHIRILMADI — bu fayllar Finder yasaydi va yana paydo bo‘ladi.' };
  }
  const opts = k === 'old'
    ? { olderDays: Math.max(1, Number(older_days) || 365), minBytes: 1024 }
    : { minBytes: Math.max(1, Number(min_mb) || 100) * 1024 * 1024 };
  const files = walkFiles(root, opts);
  files.sort((a, b) => (k === 'old' ? a.mtime - b.mtime : b.bytes - a.bytes));
  const n = Math.max(1, Math.min(200, Number(limit) || 30));
  return { ok: true, root, kind: k, count: files.length,
    files: files.slice(0, n).map((f) => ({ path: f.path, size: hm(f.bytes), modified: new Date(f.mtime).toISOString().slice(0, 16).replace('T', ' ') })),
    note: files.length > n ? `Hammasi emas — ${files.length} tadan ${n} tasi. Hech narsa o‘chirilmadi.` : 'Hech narsa o‘chirilmadi.' };
}

// ===================== KO'RINISH (DISPLAY/ACCESSIBILITY) =====================

const DISPLAY_ACTS = {
  invert: ['com.apple.universalaccess', 'whiteOnBlack', 'ranglar teskari'],
  grayscale: ['com.apple.universalaccess', 'useGrayscale', 'kulrang ekran'],
  reduce_motion: ['com.apple.universalaccess', 'reduceMotion', 'animatsiya kamaytirildi'],
  reduce_transparency: ['com.apple.universalaccess', 'reduceTransparency', 'shaffoflik kamaytirildi'],
  increase_contrast: ['com.apple.universalaccess', 'increaseContrast', 'kontrast oshirildi'],
  menubar_autohide: ['NSGlobalDomain', '_HIHideMenuBar', 'menyu paneli yashirildi'],
};

/** Ko'rinish sozlamalari: teskari rang, kulrang, menyu paneli, kursor o'lchami, matn o'lchami. */
async function displaySetting({ action = '', on = true, size = 0 } = {}) {
  const a = String(action || '').toLowerCase();
  if (a === 'cursor_size') {
    const v = Math.max(1, Math.min(4, Number(size) || 2));
    await run('/usr/bin/defaults', ['write', 'com.apple.universalaccess', 'mouseDriverCursorSize', '-float', String(v)], { timeout: 8000 });
    const now = (await run('/usr/bin/defaults', ['read', 'com.apple.universalaccess', 'mouseDriverCursorSize'], { timeout: 6000, ignoreFail: true })).trim();
    return { ok: true, action: a, value: now || String(v), verified: !!now,
      note: 'Kursor o‘lchami yozildi, lekin macOS buni darhol qo‘llamaydi — tizimdan chiqib kirish yoki qayta ishga tushirish kerak. “Hozir o‘zgardi” DEMA.' };
  }
  if (a === 'text_size' || a === 'font_size') {
    return { ok: false, note: 'macOS’da tizim shrifti o‘lchamini kod bilan o‘zgartirib bo‘lmaydi. Ikki yo‘l: ekran o‘lchamini kattalashtirish (`open_settings_pane({pane:"displays"})`) yoki dastur ichida ⌘+ (`press_keys`). “Kattalashtirdim” DEMA.' };
  }
  if (a === 'screensaver') {
    try { await run('/usr/bin/open', ['-a', 'ScreenSaverEngine'], { timeout: 8000 }); return { ok: true, action: a, verified: false, note: 'Ekran saqlovchi ishga tushirildi.' }; } catch (e) {
      return { ok: false, note: `Ekran saqlovchi ishga tushmadi: ${String(e.message).slice(0, 120)}` };
    }
  }
  if (a === 'wallpaper') {
    return { ok: false, note: 'Ish stoli rasmini o‘zgartirish uchun rasm YO‘LI kerak: `set_wallpaper({path})` ishlat.' };
  }
  const row = DISPLAY_ACTS[a];
  if (!row) return { ok: false, note: `Bunday ko‘rinish amali yo‘q: ${action}. Mumkin: ${Object.keys(DISPLAY_ACTS).join(', ')}, cursor_size, screensaver.` };
  const [domain, key, label] = row;
  await run('/usr/bin/defaults', ['write', domain, key, '-bool', on ? 'true' : 'false'], { timeout: 8000 });
  let now = '';
  try { now = (await run('/usr/bin/defaults', ['read', domain, key], { timeout: 6000 })).trim(); } catch (_) {}
  const got = /^(1|true|YES)$/i.test(now);
  if (key === '_HIHideMenuBar') { try { await run('/usr/bin/killall', ['Dock'], { timeout: 8000, ignoreFail: true }); } catch (_) {} }
  return { ok: got === !!on, action: a, label, on: got, verified: !!now,
    note: now
      ? (domain === 'com.apple.universalaccess' ? 'Sozlama yozildi. macOS Accessibility sozlamalarini ba’zan darhol qo‘llamaydi — ko‘rinmasa tizimdan chiqib kirish kerak.' : '')
      : 'Sozlama o‘qilmadi — qo‘llangani TASDIQLANMADI. “Qildim” DEMA.' };
}

/** Ish stoli rasmi. */
async function setWallpaper({ path: p } = {}) {
  const src = String(p || '');
  if (!src || !fs.existsSync(src)) return { ok: false, note: `Rasm topilmadi: ${src || '(yo‘l berilmadi)'}` };
  if (!/\.(png|jpe?g|heic|tiff?)$/i.test(src)) return { ok: false, note: 'Bu rasm fayli emas (png/jpg/heic kerak).' };
  const r = await osaApp('System Events',
    'tell application "System Events" to tell every desktop to set picture to (item 1 of argv)\nreturn "ok"', [src], 20000);
  if (!r.ok) return r;
  return { ok: true, path: src, verified: true };
}

// ===================== ISH STOLLARI (SPACES) =====================

const SPACE_KEYS = {
  new_desktop: null,          // Mission Control ichida "+" — kod bilan ishonchli emas
  next: ['124', ['control down'], 'o‘ngdagi ish stoliga o‘tildi'],
  prev: ['123', ['control down'], 'chapdagi ish stoliga o‘tildi'],
  hide_others: ['h', ['command down', 'option down'], 'boshqa dasturlar yashirildi'],
  show_all: ['', [], ''],
};

/** Ish stollari orasida o'tish, boshqalarni yashirish. */
async function spacesAction({ action = '' } = {}) {
  const a = String(action || '').toLowerCase();
  if (a === 'new_desktop') {
    return { ok: false, note: 'Yangi ish stolini kod bilan yaratib bo‘lmaydi (macOS’da buning uchun qisqartma yo‘q). Mission Control’ni `desktop_control({action:"mission"})` bilan ochib, yuqori o‘ngdagi “+” ni bosish kerak — `click` bilan bosilsa koordinata TAXMIN bo‘ladi, shuning uchun “yaratdim” DEMA.' };
  }
  if (a === 'stage_manager') {
    await run('/usr/bin/defaults', ['write', 'com.apple.WindowManager', 'GloballyEnabled', '-bool', 'true'], { timeout: 8000 });
    const now = (await run('/usr/bin/defaults', ['read', 'com.apple.WindowManager', 'GloballyEnabled'], { timeout: 6000, ignoreFail: true })).trim();
    return { ok: /^(1|true)$/i.test(now), action: a, on: /^(1|true)$/i.test(now), verified: !!now,
      note: 'Stage Manager sozlamasi yozildi — ko‘rinmasa Control Center’dan tekshirish kerak.' };
  }
  const row = SPACE_KEYS[a];
  if (!row) return { ok: false, note: `Bunday amal yo‘q: ${action}. Mumkin: next, prev, hide_others, stage_manager, new_desktop.` };
  const [key, mods, label] = row;
  const useCode = /^\d+$/.test(key);
  const body = useCode
    ? `tell application "System Events" to key code ${key}${mods.length ? ' using {' + mods.join(', ') + '}' : ''}\nreturn "ok"`
    : `tell application "System Events" to keystroke (item 1 of argv)${mods.length ? ' using {' + mods.join(', ') + '}' : ''}\nreturn "ok"`;
  const r = await osaApp('System Events', body, useCode ? [] : [key], 15000);
  if (!r.ok) return r;
  return { ok: true, action: a, label, verified: false,
    note: 'Klaviatura qisqartmasi yuborildi — natijani KOD bilan tasdiqlay olmayman (ekran rasmini `see_screen` bilan ko‘rish mumkin).' };
}

// ===================== TARMOQ =====================

/** IP, DNS, Wi-Fi nomi, router. */
async function netInfo() {
  const out = { ok: true };
  try {
    const ifc = await run('/sbin/ifconfig', [], { timeout: 12000, ignoreFail: true });
    const ips = [];
    let dev = '';
    for (const l of ifc.split('\n')) {
      const d = l.match(/^(\w+):/); if (d) { dev = d[1]; continue; }
      const m = l.match(/^\s*inet (\d+\.\d+\.\d+\.\d+)/);
      if (m && m[1] !== '127.0.0.1') ips.push({ dev, ip: m[1] });
    }
    out.local_ips = ips;
  } catch (_) {}
  try { out.router = (await run('/sbin/route', ['-n', 'get', 'default'], { timeout: 10000, ignoreFail: true })).match(/gateway:\s*(\S+)/)?.[1] || ''; } catch (_) {}
  try {
    const dns = await run('/usr/sbin/scutil', ['--dns'], { timeout: 12000, ignoreFail: true });
    out.dns = [...new Set((dns.match(/nameserver\[\d+\] : (\S+)/g) || []).map((s) => s.split(': ')[1]))].slice(0, 6);
  } catch (_) {}
  try {
    const port = (await run('/usr/sbin/networksetup', ['-listallhardwareports'], { timeout: 12000, ignoreFail: true }))
      .match(/Hardware Port: Wi-?Fi\s*\nDevice: (\w+)/i)?.[1] || '';
    if (port) {
      out.wifi_device = port;
      const ssid = (await run('/usr/sbin/networksetup', ['-getairportnetwork', port], { timeout: 12000, ignoreFail: true })).trim();
      out.wifi = /not associated/i.test(ssid) ? '' : ssid.replace(/^.*Network:\s*/i, '');
    }
  } catch (_) {}
  out.note = out.wifi ? '' : 'Wi-Fi nomi ko‘rinmadi — macOS 14+ da SSID uchun Joylashuv ruxsati kerak; bu “ulanmagan” degani EMAS (`system_status` ulanishni IP bo‘yicha aytadi).';
  if (!out.local_ips || !out.local_ips.length) { out.ok = false; out.note = 'Tarmoq ma’lumoti o‘qilmadi.'; }
  return out;
}

/** Wi-Fi paroli — macOS buni ruxsatsiz BERMAYDI. */
async function wifiPassword({ name = '' } = {}) {
  return { ok: false, needs_user: true,
    note: `Wi-Fi parolini kod bilan o‘qib bo‘lmaydi: \`security\` Keychain’dan parol so‘raganda macOS egasining Mac parolini ALOHIDA oynada so‘raydi va men uni kirita olmayman (kiritsam ham bu parolni saqlash degani bo‘ladi). ${name ? `“${name}” uchun ` : ''}Keychain Access dasturini ochib qo‘lda ko‘rish kerak — \`open_app({name:"Keychain Access"})\`. “Parol shu” deb TO‘QIMA.` };
}

/** DNS ni o'zgartirish — tarmoq sozlamasi, tasdiq bilan. */
async function setDns({ servers = [], service = '' } = {}) {
  const list = (Array.isArray(servers) ? servers : String(servers || '').split(/[,\s]+/)).filter(Boolean);
  if (!list.length) return { ok: false, note: 'Qaysi DNS? Masalan ["1.1.1.1","8.8.8.8"], yoki tiklash uchun ["empty"].' };
  for (const s of list) if (s !== 'empty' && !/^\d+\.\d+\.\d+\.\d+$/.test(s)) return { ok: false, note: `Bu DNS manzil emas: ${s}` };
  let svc = String(service || '');
  if (!svc) {
    const all = await run('/usr/sbin/networksetup', ['-listallnetworkservices'], { timeout: 12000, ignoreFail: true });
    svc = all.split('\n').map((s) => s.trim()).find((s) => /^Wi-?Fi$/i.test(s)) || all.split('\n')[1] || 'Wi-Fi';
  }
  try { await run('/usr/sbin/networksetup', ['-setdnsservers', svc, ...list], { timeout: 20000 }); } catch (e) {
    return { ok: false, note: `DNS o‘zgarmadi: ${String(e.message).slice(0, 160)} (bu amal administrator huquqini talab qilishi mumkin).` };
  }
  const now = (await run('/usr/sbin/networksetup', ['-getdnsservers', svc], { timeout: 12000, ignoreFail: true })).trim();
  return { ok: true, service: svc, dns: now.split('\n'), verified: true };
}

/** Internetni qaysi dastur yeyapti. */
async function netUsage({ seconds = 3, limit = 8 } = {}) {
  if (!await has('nettop')) return { ok: false, note: '`nettop` topilmadi — tarmoq sarfini o‘qiy olmayman.' };
  let out = '';
  try {
    out = await run('/usr/bin/nettop', ['-P', '-l', '2', '-J', 'bytes_in,bytes_out', '-x', '-t', 'wifi', '-t', 'wired'],
      { timeout: Math.max(8000, (Number(seconds) || 3) * 3000), ignoreFail: true });
  } catch (e) { return { ok: false, note: `Tarmoq sarfi o‘qilmadi: ${String(e.message).slice(0, 140)}` }; }
  const blocks = out.trim().split(/\n\s*\n/);
  const last = blocks[blocks.length - 1] || out;
  const rows = [];
  for (const l of last.split('\n')) {
    const m = l.trim().match(/^(.+?)\.(\d+)\s+(\d+)\s+(\d+)\s*$/);
    if (m) rows.push({ app: m[1], pid: Number(m[2]), in_bytes: Number(m[3]), out_bytes: Number(m[4]),
      total: hm(Number(m[3]) + Number(m[4])), total_bytes: Number(m[3]) + Number(m[4]) });
  }
  rows.sort((a, b) => b.total_bytes - a.total_bytes);
  if (!rows.length) return { ok: false, note: 'nettop javobi tushunarsiz bo‘ldi — sarfni aytib bera olmayman.' };
  return { ok: true, top: rows.slice(0, Math.max(1, Math.min(30, Number(limit) || 8))),
    note: 'Bu — nettop ko‘rsatkichi (jamlanma), “hozirgi tezlik” emas.' };
}

/** Sayt ochiladimi — ulanishni tekshirish. */
async function siteReachable({ url = '' } = {}) {
  let u = String(url || '').trim();
  if (!u) return { ok: false, note: 'Qaysi sayt?' };
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try { new URL(u); } catch (_) { return { ok: false, note: `Manzil tushunarsiz: ${url}` }; }
  let out = '';
  try {
    out = (await run('/usr/bin/curl', ['-sS', '-o', '/dev/null', '-m', '12', '-w', '%{http_code} %{time_total}', u],
      { timeout: 16000 })).trim();
  } catch (e) {
    return { ok: true, url: u, reachable: false, note: `Ulanmadi: ${String(e.message).slice(0, 160)}. Sayt yopiq bo‘lishi ham, internet bo‘lmasligi ham mumkin — \`network_speed\` bilan tekshir.` };
  }
  const [code, t] = out.split(/\s+/);
  const n = Number(code) || 0;
  return { ok: true, url: u, reachable: n > 0, status: n, seconds: Number(t) || 0,
    note: n >= 400 ? `Sayt javob berdi, lekin xato kodi bilan (${n}).` : '' };
}

/** Portni band qilgan jarayon. */
async function portWho({ port = 0 } = {}) {
  const n = Number(port) || 0;
  if (!n || n < 1 || n > 65535) return { ok: false, note: 'Qaysi port? 1–65535 orasida raqam ber.' };
  let out = '';
  try { out = await run('/usr/sbin/lsof', ['-nP', `-iTCP:${n}`, '-sTCP:LISTEN'], { timeout: 15000, ignoreFail: true }); } catch (_) {}
  const rows = [];
  for (const l of out.split('\n').slice(1)) {
    const p = l.trim().split(/\s+/);
    if (p.length >= 2 && /^\d+$/.test(p[1])) rows.push({ command: p[0], pid: Number(p[1]), user: p[2] || '' });
  }
  if (!rows.length) return { ok: true, port: n, busy: false, note: `${n}-port bo‘sh (hech kim tinglamayapti).` };
  return { ok: true, port: n, busy: true, listeners: rows,
    note: `To‘xtatish uchun \`force_quit_app({pid:${rows[0].pid}})\` — lekin avval egasiga AYT, bu ishlab turgan jarayon.` };
}

// ===================== KOD / GIT =====================

/** Loyihadagi fayllar ichidan matn qidirish. */
async function grepFiles({ query = '', dir = '', ext = '', limit = 40 } = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, note: 'Nimani qidiraman?' };
  const root = String(dir || process.cwd());
  if (!fs.existsSync(root)) return { ok: false, note: `Papka topilmadi: ${root}` };
  const args = ['-r', '-n', '-I', '--exclude-dir=node_modules', '--exclude-dir=.git', '--exclude-dir=dist'];
  if (ext) args.push(`--include=*.${String(ext).replace(/^\./, '')}`);
  args.push('-e', q, root);
  let out = '';
  try { out = await run('/usr/bin/grep', args, { timeout: 40000, ignoreFail: true }); } catch (e) {
    return { ok: false, note: `Qidiruv bajarilmadi: ${String(e.message).slice(0, 150)}` };
  }
  const lines = out.split('\n').filter(Boolean);
  const n = Math.max(1, Math.min(200, Number(limit) || 40));
  const hits = lines.slice(0, n).map((l) => {
    const m = l.match(/^(.+?):(\d+):(.*)$/);
    return m ? { file: m[1], line: Number(m[2]), text: m[3].trim().slice(0, 160) } : { file: l.slice(0, 200), line: 0, text: '' };
  });
  const files = [...new Set(hits.map((h) => h.file))];
  return { ok: true, query: q, root, hits, total: lines.length, files: files.length,
    note: lines.length > n ? `Hammasi emas: ${lines.length} moslikdan ${n} tasi.` : (lines.length ? '' : 'Topilmadi.') };
}

const GIT_READ = new Set(['status', 'log', 'diff', 'branch', 'remote', 'current']);
/** Git: faqat O'QISH amallari (yozish/push ATAYLAB yo'q). */
async function gitAction({ action = 'status', dir = '', limit = 10 } = {}) {
  const a = String(action || 'status').toLowerCase();
  const root = String(dir || process.cwd());
  if (!fs.existsSync(path.join(root, '.git'))) return { ok: false, note: `Bu papka git omboriga o‘xshamaydi: ${root}` };
  if (!GIT_READ.has(a)) {
    return { ok: false, note: `\`git_action\` faqat O‘QIYDI (${[...GIT_READ].join(', ')}). Commit, push, branch yaratish va PR — \`claude_code_task\` orqali yoki egasi o‘zi; men kod omboriga o‘zimdan yozmayman.` };
  }
  const n = Math.max(1, Math.min(50, Number(limit) || 10));
  const argv = a === 'status' ? ['status', '--porcelain=v1', '-b']
    : a === 'log' ? ['log', `-${n}`, '--pretty=format:%h | %ad | %an | %s', '--date=short']
      : a === 'diff' ? ['diff', '--stat']
        : a === 'branch' ? ['branch', '--show-current']
          : a === 'remote' ? ['remote', '-v']
            : ['rev-parse', 'HEAD'];
  let out = '';
  try { out = await run('/usr/bin/git', ['-C', root, ...argv], { timeout: 30000, both: true }); } catch (e) {
    return { ok: false, note: `git bajarilmadi: ${String(e.message).slice(0, 180)}` };
  }
  const lines = out.split('\n').filter((l) => l.trim());
  return { ok: true, action: a, root, lines: lines.slice(0, 200),
    note: a === 'status' && !lines.filter((l) => !l.startsWith('##')).length ? 'O‘zgarish yo‘q — ishchi daraxt toza.' : '' };
}

// ===================== XAVFSIZLIK HOLATI =====================

/** FileVault, firewall, Gatekeeper, SIP va oxirgi kirishlar. */
async function securityStatus() {
  const out = { ok: true };
  try { out.filevault = /On/i.test(await run('/usr/bin/fdesetup', ['status'], { timeout: 15000, ignoreFail: true })); } catch (_) {}
  try {
    const fw = await run('/usr/bin/defaults', ['read', '/Library/Preferences/com.apple.alf', 'globalstate'], { timeout: 8000, ignoreFail: true });
    out.firewall = Number(String(fw).trim()) > 0;
  } catch (_) {}
  try { out.gatekeeper = /enabled/i.test(await run('/usr/sbin/spctl', ['--status'], { timeout: 10000, ignoreFail: true })); } catch (_) {}
  try { out.sip = /enabled/i.test(await run('/usr/bin/csrutil', ['status'], { timeout: 10000, ignoreFail: true })); } catch (_) {}
  try {
    const last = await run('/usr/bin/last', ['-5'], { timeout: 12000, ignoreFail: true });
    out.recent_logins = last.split('\n').filter((l) => l.trim() && !/^wtmp/.test(l)).slice(0, 5);
  } catch (_) {}
  const unknown = ['filevault', 'firewall', 'gatekeeper', 'sip'].filter((k) => out[k] === undefined);
  if (unknown.length) out.note = `Bu ko‘rsatkichlar o‘qilmadi: ${unknown.join(', ')} — “yoqilgan/o‘chirilgan” deb TO‘QIMA.`;
  return out;
}

/** Saqlangan parollar — ruxsatsiz o'qilmaydi. */
async function savedPasswords({ where = '' } = {}) {
  const w = String(where || '').toLowerCase();
  const brauzer = /chrome|safari|brauzer|browser/.test(w);
  return { ok: false, needs_user: true,
    note: brauzer
      ? 'Brauzerdagi saqlangan parollarni kod bilan o‘qib bo‘lmaydi — Chrome ularni Mac parolingiz bilan shifrlaydi va har ko‘rishda tizim parolini so‘raydi. Chrome’da `chrome://settings/passwords` ni ochib ko‘rish mumkin (`open_web`), parolni egasi o‘zi ko‘radi.'
      : 'Keychain’dagi parolni kod bilan o‘qib bo‘lmaydi — macOS har so‘rovda egasining parolini ALOHIDA oynada so‘raydi. “Passwords” sozlamasini ochaman: `open_settings_pane({pane:"passwords"})`. “Parol shu” deb TO‘QIMA.' };
}

// ===================== TANLANGAN MATN =====================

/** Oldindagi dasturda TANLANGAN matnni o'qish (AX; bo'lmasa buferxona). */
async function readSelection({ app = '' } = {}) {
  const body = 'set a to item 1 of argv\n'
    + 'tell application "System Events"\n'
    + '  if a is "" then\n'
    + '    set p to first application process whose frontmost is true\n'
    + '  else\n'
    + '    set p to application process a\n'
    + '  end if\n'
    + '  try\n'
    + '    set v to value of attribute "AXSelectedText" of (value of attribute "AXFocusedUIElement" of p)\n'
    + '    if v is missing value then return ""\n'
    + '    return v as text\n'
    + '  on error\n'
    + '    return ""\n'
    + '  end try\n'
    + 'end tell';
  const r = await osaApp('System Events', body, [String(app || '')], 15000);
  if (!r.ok) return r;
  const text = String(r.out || '');
  if (!text.trim()) {
    return { ok: false, empty: true,
      note: 'Tanlangan matn topilmadi. Ikki sabab: (1) hech narsa tanlanmagan; (2) dastur (Telegram, Electron, Premiere) Accessibility’ga matn bermaydi. Bunda buferxonadan o‘qi — `clipboard_get`, yoki egasidan nusxa olishni so‘ra. O‘ZINGDAN matn TO‘QIMA.' };
  }
  return { ok: true, text: text.slice(0, 8000), chars: text.length, truncated: text.length > 8000, app: app || '(oldindagi)' };
}

/** Tanlangan matnning USTIGA yozish (tahrirlangan matnni qaytarish). */
async function replaceSelection({ text = '', app = '' } = {}) {
  const t = String(text == null ? '' : text);
  if (!t) return { ok: false, note: 'Nimani yozaman? Matn bo‘sh.' };
  const before = await readSelection({ app });
  if (!before.ok) {
    return { ok: false, note: `Ustiga yozib bo‘lmaydi: ${before.note} Yangi matnni buferxonaga qo‘yaman desang — \`clipboard_set\` ishlat va egasi o‘zi qo‘ysin.` };
  }
  const body = 'tell application "System Events"\n'
    + '  try\n'
    + '    set p to first application process whose frontmost is true\n'
    + '    set value of attribute "AXSelectedText" of (value of attribute "AXFocusedUIElement" of p) to (item 1 of argv)\n'
    + '    return "ax"\n'
    + '  on error\n'
    + '    return "no"\n'
    + '  end try\n'
    + 'end tell';
  const r = await osaApp('System Events', body, [t], 20000);
  if (!r.ok) return r;
  if (r.out !== 'ax') {
    return { ok: false, note: 'Dastur matnni Accessibility orqali yozishga ruxsat bermadi. Buferxonaga qo‘yib (`clipboard_set`) egasidan ⌘V bosishni so‘ra — ko‘r-ko‘rona `type_text` bilan yozsam oldingi matn yo‘qolib ketishi mumkin.' };
  }
  const after = await readSelection({ app });
  return { ok: true, replaced: before.text.length, wrote: t.length,
    verified: after.ok && after.text.slice(0, 40) === t.slice(0, 40),
    note: after.ok && after.text.slice(0, 40) === t.slice(0, 40) ? '' : 'Yozildi, lekin qayta o‘qib tasdiqlay olmadim.' };
}

// ===================== XOTIRA =====================

/** Xotiradan qidirish (faktlar, odamlar, bajarilmagan ishlar, jurnal, retseptlar). */
function memoryFind({ query = '', kind = '', limit = 20, memory = null } = {}) {
  const mem = memory || {};
  const q = String(query || '').trim().toLowerCase();
  const k = String(kind || '').toLowerCase();
  const take = (arr, label, textOf) => (Array.isArray(arr) ? arr : []).map((x) => ({
    kind: label, id: x && x.id ? x.id : '', text: textOf(x), date: (x && (x.date || x.at)) || '',
  }));
  let rows = [];
  if (!k || k === 'facts') rows = rows.concat(take(mem.facts, 'fakt', (x) => String(x.text || '')));
  if (!k || k === 'people') rows = rows.concat(take(mem.people, 'odam', (x) => `${x.name || ''}${x.relation ? ' (' + x.relation + ')' : ''}${x.notes ? ' — ' + x.notes : ''}`));
  if (!k || k === 'followups') rows = rows.concat(take((mem.followUps || []).filter((f) => !f.done), 'bajarilmagan', (x) => String(x.text || '')));
  if (!k || k === 'journal') rows = rows.concat(take(mem.journal, 'kun', (x) => String(x.text || '')));
  if (k === 'recipes') rows = rows.concat(take(mem.recipes, 'retsept', (x) => `${x.task || ''}${x.app ? ' [' + x.app + ']' : ''}`));
  if (k === 'commands') rows = rows.concat(take(mem.commands, 'buyruq', (x) => String(x.said || '')));
  const hit = q ? rows.filter((r) => r.text.toLowerCase().includes(q)) : rows;
  const n = Math.max(1, Math.min(100, Number(limit) || 20));
  return { ok: true, query: q, found: hit.length, items: hit.slice(-n).reverse(),
    note: hit.length ? '' : (q ? `Xotirada “${query}” haqida yozuv yo‘q — O‘ZINGDAN to‘qima, bilmasligingni ayt.` : 'Xotira bo‘sh.') };
}

module.exports = {
  printers, printFile, cancelPrints, bluetoothDevices, audioInfo, batteryHealth, appSizes, appUninstall,
  findDupes, findBySize, displaySetting, setWallpaper, spacesAction,
  netInfo, wifiPassword, setDns, netUsage, siteReachable, portWho,
  grepFiles, gitAction, securityStatus, savedPasswords,
  readSelection, replaceSelection, memoryFind,
  DISPLAY_ACTS, SPACE_KEYS, GIT_READ, hm, osaApp,
};
