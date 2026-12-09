/* AI Suhbat — 1.25.0: FAYL AMALLARI, MATN O'LCHOVI, BILDIRISHNOMA, DUNYO VAQTI, TARTIB.
 *
 * NEGA: 1177 ta iltimos skaneri 102 teshik ko'rsatdi. Bu moduldagi har bir vosita
 * skanerdagi AYNIQSA bitta iltimosdan chiqdi (pastdagi jadval).
 *
 * HAR BIR YO'L EGASINING MAC'IDA O'LCHANDI (macOS 27.2.1, M3 Max):
 *   - `du -sh <papka>` → "656K" ishlaydi.
 *   - `stat -f "%Su %Sg %Sp %z"` → "macbook staff -rw-r--r-- 45386" ishlaydi.
 *   - `diff -rq A B` → "Only in A: 2.txt" ishlaydi (papkalarni solishtirish).
 *   - `lsof <fayl>` → faylni USHLAB TURGAN jarayonni to'g'ri ko'rsatdi
 *     (sinovda `tail` PID 22031). Hech kim ushlamasa chiqish BO'SH bo'ladi —
 *     bu "xato" emas, "hech kim" degani.
 *   - `split -b N` → bolak_aa, bolak_ab, bolak_ac ishlaydi.
 *   - `defaults read -g AppleLanguages` → ("uz-UZ",en) ishlaydi.
 *   - `find ~/Downloads -mtime +90` → 12 ta eski fayl topdi.
 *   - `top -l 1 -o mem -stats command,mem` → WindowServer 860M, Chrome 841M ishlaydi.
 *   - **Bildirishnoma bazasi O'QILMAYDI**: `group.com.apple.usernoted/db2/db`
 *     sqlite3 bilan "authorization denied" beradi; `~/Library/DoNotDisturb/DB/Assertions.json`
 *     "Operation not permitted"; `com.apple.ncprefs` domeni YO'Q. Hammasi Full Disk
 *     Access talab qiladi. DEMAK o'qilmagan bildirishnomani SANAB BO'LMAYDI —
 *     vosita bo'limni ochadi va shuni ochiq aytadi. Raqam TO'QILMAYDI.
 *   - **Finder AppleScript terminalda javob bermadi** (-1712 AppleEvent timed out):
 *     Automation ruxsati JARAYON bo'yicha (6.16 saboqi). `trash_restore` shuni
 *     halol aytadi, "qaytardim" demaydi.
 *   - `TZ=America/New_York date` → 11:01 EST; `TZ=Europe/Istanbul` → 19:01 ishlaydi.
 *   - Takroriy dastur topilmadi (52 dastur, 0 takror) — "yo'q" ham natija.
 */
'use strict';

const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

function run(cmd, args, { timeout = 60000, ignoreFail = false, both = false } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err && !ignoreFail) { err.message = `${err.message}\n${stderr || ''}`.slice(0, 600); return reject(err); }
      resolve(both ? `${String(stdout || '')}\n${String(stderr || '')}` : String(stdout || ''));
    });
  });
}
function osaArgs(body, args = [], timeout = 20000) {
  return run('/usr/bin/osascript', ['-e', body, ...args.map(String)], { timeout });
}
function expand(p) {
  const s = String(p || '').trim();
  if (!s) return '';
  return s.startsWith('~') ? path.join(os.homedir(), s.slice(1)) : s;
}
function human(n) {
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0, v = Number(n) || 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${Math.round(v * 10) / 10} ${u[i]}`;
}

/* ================= 1. file_tools ================= */
const FILE_ACTS = {
  folder_size: 'papka hajmi',
  owner: 'fayl egasi va ruxsatlari',
  dir_diff: 'ikki papkani solishtirish',
  split: 'faylni bo‘laklarga bo‘lish',
  join: 'bo‘laklarni birlashtirish',
  rename_pattern: 'nomlardagi belgini almashtirish',
};

async function fileTools(a = {}) {
  const action = String(a.action || '').toLowerCase().trim();
  const p = expand(a.path);
  if (!FILE_ACTS[action]) {
    return { ok: false, actions: Object.keys(FILE_ACTS),
      note: `Bilmadim: "${action}". Mumkin: ${Object.keys(FILE_ACTS).join(', ')}.` };
  }
  if (!p) return { ok: false, note: 'Yo‘l berilmadi. Yo‘lni O‘ZIMDAN TO‘QIMAYMAN.' };
  if (!fs.existsSync(p)) return { ok: false, note: `Bunday yo‘l yo‘q: ${p}. "Qildim" DEMAYMAN.` };

  if (action === 'folder_size') {
    const out = await run('/usr/bin/du', ['-sk', p], { timeout: 120000, ignoreFail: true });
    const kb = Number((out.trim().split(/\s+/)[0] || '0'));
    let files = null;
    try {
      const f = await run('/usr/bin/find', [p, '-type', 'f'], { timeout: 120000, ignoreFail: true });
      files = f.trim() ? f.trim().split('\n').length : 0;
    } catch (_) {}
    return { ok: kb > 0 || fs.existsSync(p), path: p, bytes: kb * 1024, size: human(kb * 1024), files,
      note: `${p} — ${human(kb * 1024)}${files !== null ? `, ${files} fayl` : ''}.` };
  }

  if (action === 'owner') {
    const out = await run('/usr/bin/stat', ['-f', '%Su|%Sg|%Sp|%z|%Sm', p], { timeout: 15000 });
    const [user, group, perm, size, mtime] = out.trim().split('|');
    const me = os.userInfo().username;
    return { ok: true, path: p, owner: user, group, perms: perm, bytes: Number(size), size: human(Number(size)),
      changed: mtime, mine: user === me,
      note: `Egasi: ${user} (guruh ${group}), ruxsatlar ${perm}, hajmi ${human(Number(size))}.`
        + (user === me ? ' Bu sizning faylingiz.' : ' Bu fayl BOSHQA foydalanuvchiga tegishli.') };
  }

  if (action === 'dir_diff') {
    const q = expand(a.path2);
    if (!q || !fs.existsSync(q)) return { ok: false, note: 'Ikkinchi papka (`path2`) yo‘q.' };
    const out = await run('/usr/bin/diff', ['-rq', p, q], { timeout: 180000, ignoreFail: true, both: true });
    const lines = out.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 120);
    const onlyA = lines.filter((l) => l.startsWith(`Only in ${p}`)).length;
    const onlyB = lines.filter((l) => l.startsWith(`Only in ${q}`)).length;
    const diff = lines.filter((l) => /^Files .* differ$/.test(l)).length;
    return { ok: true, a: p, b: q, only_in_a: onlyA, only_in_b: onlyB, differ: diff,
      lines, total_lines: lines.length,
      note: lines.length === 0
        ? 'Ikki papka BIR XIL — farq topilmadi.'
        : `Farq: ${p} da faqat ${onlyA} ta, ${q} da faqat ${onlyB} ta, mazmuni boshqa ${diff} ta fayl.`
          + (lines.length >= 120 ? ' Ro‘yxat 120 qatorda kesildi — "hammasi shu" DEMA.' : '') };
  }

  if (action === 'split') {
    if (!fs.statSync(p).isFile()) return { ok: false, note: 'Bo‘lish uchun FAYL kerak, papka emas.' };
    const mb = Math.max(1, Math.min(2048, Number(a.size_mb) || 100));
    const outDir = expand(a.out) || path.dirname(p);
    if (!fs.existsSync(outDir)) return { ok: false, note: `Chiqish papkasi yo‘q: ${outDir}` };
    const prefix = path.join(outDir, `${path.basename(p)}.bolak_`);
    await run('/usr/bin/split', ['-b', String(mb * 1024 * 1024), p, prefix], { timeout: 300000 });
    // QAYTA O'QILADI: bo'laklar rostdan yozildimi va yig'indisi mosmi
    const parts = fs.readdirSync(outDir).filter((f) => f.startsWith(`${path.basename(p)}.bolak_`)).sort();
    const sum = parts.reduce((s, f) => s + fs.statSync(path.join(outDir, f)).size, 0);
    const orig = fs.statSync(p).size;
    const okAll = parts.length > 0 && sum === orig;
    return { ok: okAll, parts: parts.length, files: parts.slice(0, 40), total_parts: parts.length,
      bytes_sum: sum, bytes_original: orig, folder: outDir,
      note: okAll
        ? `${parts.length} bo‘lakka bo‘lindi (${human(mb * 1024 * 1024)} har biri), yig‘indi asl hajmga teng.`
        : `Bo‘laklar yig‘indisi (${human(sum)}) asl hajmga (${human(orig)}) TENG EMAS — "bo‘ldi" DEMA.` };
  }

  if (action === 'join') {
    const dir = fs.statSync(p).isDirectory() ? p : path.dirname(p);
    const base = fs.statSync(p).isDirectory() ? String(a.name || '') : path.basename(p).replace(/\.bolak_\w+$/, '');
    if (!base) return { ok: false, note: 'Qaysi faylning bo‘laklari? `name` bering.' };
    const parts = fs.readdirSync(dir).filter((f) => f.startsWith(`${base}.bolak_`)).sort();
    if (!parts.length) return { ok: false, note: `${base}.bolak_* bo‘laklari topilmadi.` };
    const out = expand(a.out) || path.join(dir, base);
    const w = fs.createWriteStream(out);
    for (const f of parts) w.write(fs.readFileSync(path.join(dir, f)));
    await new Promise((r) => w.end(r));
    const sum = parts.reduce((s, f) => s + fs.statSync(path.join(dir, f)).size, 0);
    const got = fs.existsSync(out) ? fs.statSync(out).size : 0;
    return { ok: got === sum && got > 0, file: out, parts: parts.length, bytes: got,
      note: got === sum && got > 0
        ? `${parts.length} bo‘lak birlashtirildi → ${out} (${human(got)}).`
        : 'Birlashtirilgan fayl hajmi bo‘laklar yig‘indisiga teng emas — "birlashtirdim" DEMA.' };
  }

  if (action === 'rename_pattern') {
    if (!fs.statSync(p).isDirectory()) return { ok: false, note: 'Papka yo‘lini bering.' };
    const from = a.from === undefined ? ' ' : String(a.from);
    const to = a.to === undefined ? '-' : String(a.to);
    if (!from) return { ok: false, note: 'Nimani almashtirish kerak (`from`)?' };
    const names = fs.readdirSync(p).filter((f) => !f.startsWith('.') && f.includes(from));
    const done = []; const failed = [];
    for (const f of names.slice(0, 300)) {
      const nn = f.split(from).join(to);
      if (nn === f || !nn) continue;
      const dst = path.join(p, nn);
      if (fs.existsSync(dst)) { failed.push(`${f} → ${nn} (nom band)`); continue; }
      try { fs.renameSync(path.join(p, f), dst); if (fs.existsSync(dst)) done.push(nn); else failed.push(f); }
      catch (e) { failed.push(`${f}: ${String(e.message).slice(0, 60)}`); }
    }
    return { ok: failed.length === 0 && done.length > 0, renamed: done.length, failed: failed.length,
      names: done.slice(0, 40), errors: failed.slice(0, 10), matched: names.length,
      note: done.length === 0
        ? `"${from}" bor fayl topilmadi — hech narsa o‘zgartirilmadi.`
        : `${done.length} fayl nomi o‘zgardi ("${from}" → "${to}")`
          + (failed.length ? `, ${failed.length} tasi O‘ZGARMADI — "hammasini qildim" DEMA.` : '.') };
  }
  return { ok: false, note: 'Amal bajarilmadi.' };
}

/* ================= 2. file_holder ================= */
async function fileHolder(a = {}) {
  const p = expand(a.path);
  if (!p) return { ok: false, note: 'Yo‘l berilmadi.' };
  if (!fs.existsSync(p)) return { ok: false, note: `Bunday yo‘l yo‘q: ${p}` };
  let out = '';
  try { out = await run('/usr/sbin/lsof', ['--', p], { timeout: 30000, ignoreFail: true }); }
  catch (_) { try { out = await run('/usr/bin/lsof', ['--', p], { timeout: 30000, ignoreFail: true }); } catch (__) { out = ''; } }
  const rows = out.split('\n').slice(1).map((s) => s.trim()).filter(Boolean).map((l) => {
    const c = l.split(/\s+/);
    return { app: c[0], pid: Number(c[1]), user: c[2] };
  }).filter((r) => r.pid);
  const uniq = [];
  for (const r of rows) if (!uniq.some((x) => x.pid === r.pid)) uniq.push(r);
  return { ok: true, path: p, holders: uniq.slice(0, 20), count: uniq.length,
    note: uniq.length === 0
      ? 'Bu faylni hech qaysi dastur ushlab turmagan — bemalol ko‘chirish/o‘chirish mumkin.'
      : `Ushlab turgan: ${uniq.map((r) => `${r.app} (pid ${r.pid})`).join(', ')}. `
        + 'Faylni o‘zgartirishdan oldin shu dasturni yopish kerak.' };
}

/* ================= 3. trash_restore ================= */
async function trashRestore(a = {}) {
  const name = String(a.name || '').trim();
  if (!name) {
    return { ok: false, needs_user: true,
      note: 'Qaysi faylni qaytaraman? Nomini aytmasangiz savatdagi narsani TAXMIN bilan '
        + 'qaytarmayman. Savatni ko‘rish uchun `open_path({path:"~/.Trash"})`.' };
  }
  const trash = path.join(os.homedir(), '.Trash');
  const have = fs.existsSync(trash) ? fs.readdirSync(trash).filter((f) => !f.startsWith('.')) : [];
  const hit = have.filter((f) => f.toLowerCase().includes(name.toLowerCase()));
  if (!hit.length) {
    return { ok: false, in_trash: have.length, note: `Savatda "${name}" nomli narsa yo‘q `
      + `(savatda ${have.length} element bor). "Qaytardim" DEMAYMAN.` };
  }
  if (hit.length > 1) {
    return { ok: false, needs_user: true, matches: hit.slice(0, 15),
      note: `Savatda "${name}" ga ${hit.length} ta narsa mos keldi — qaysi birini qaytaraman? `
        + 'Taxmin bilan qaytarmayman.' };
  }
  // Finder "put back" — asl joyiga qaytaradi. Nom argv orqali (kodlash buzilmasin).
  const body = 'on run argv\n'
    + 'tell application "Finder" to set r to (revert (item (item 1 of argv) of trash))\n'
    + 'return "ok"\nend run';
  try {
    await osaArgs(body, [hit[0]], 25000);
  } catch (e) {
    const msg = String(e.message || '');
    const timedOut = /-1712|timed out/i.test(msg);
    return { ok: false, restored: false, item: hit[0], needs_user: true,
      note: timedOut
        ? `Finder javob bermadi (Automation ruxsati yoki dastur band). "${hit[0]}" QAYTARILMADI — `
          + '"qaytardim" DEMA. Savatni ochib o‘zingiz "Put Back" qilasiz.'
        : `Qaytarilmadi: ${msg.slice(0, 160)}. "Qaytardim" DEMA.` };
  }
  const still = fs.existsSync(path.join(trash, hit[0]));   // QAYTA O'QILADI
  return { ok: !still, restored: !still, item: hit[0],
    note: still
      ? `"${hit[0]}" hamon savatda turibdi — qaytarilmadi, "qaytardim" DEMA.`
      : `"${hit[0]}" savatdan asl joyiga qaytarildi (savat qayta o‘qib tekshirildi).` };
}

/* ================= 4. text_stat ================= */
// Lotin → kirill (o'zbek). Ko'p harfli birikmalar OLDIN almashtiriladi.
const LAT2CYR = [
  ["o'", 'ў'], ['o‘', 'ў'], ['g‘', 'ғ'], ["g'", 'ғ'],
  ['sh', 'ш'], ['ch', 'ч'], ['ng', 'нг'], ['yo', 'ё'],
  ['yu', 'ю'], ['ya', 'я'], ['ts', 'ц'],
  ['a', 'а'], ['b', 'б'], ['d', 'д'], ['e', 'е'], ['f', 'ф'],
  ['g', 'г'], ['h', 'ҳ'], ['i', 'и'], ['j', 'ж'], ['k', 'к'],
  ['l', 'л'], ['m', 'м'], ['n', 'н'], ['o', 'о'], ['p', 'п'],
  ['q', 'қ'], ['r', 'р'], ['s', 'с'], ['t', 'т'], ['u', 'у'],
  ['v', 'в'], ['x', 'х'], ['y', 'й'], ['z', 'з'],
];
function toCyrillic(s) {
  let out = '';
  const low = String(s);
  let i = 0;
  while (i < low.length) {
    let hit = null;
    for (const [lat, cyr] of LAT2CYR) {
      const seg = low.substr(i, lat.length);
      if (seg.toLowerCase() === lat) { hit = [lat, cyr, seg]; break; }
    }
    if (hit) {
      const upper = hit[2][0] === hit[2][0].toUpperCase() && hit[2][0] !== hit[2][0].toLowerCase();
      out += upper ? hit[1].toUpperCase() : hit[1];
      i += hit[0].length;
    } else { out += low[i]; i++; }
  }
  return out;
}

const STOP = new Set(['va', 'bilan', 'uchun', 'ham', 'bu', 'shu', 'u', 'men', 'siz', 'biz',
  'bir', 'the', 'and', 'of', 'to', 'a', 'in', 'is', 'that', 'it']);

async function textStat(a = {}) {
  let text = typeof a.text === 'string' ? a.text : '';
  const p = expand(a.path);
  if (!text && p) {
    if (!fs.existsSync(p)) return { ok: false, note: `Fayl yo‘q: ${p}` };
    const st = fs.statSync(p);
    if (st.size > 4 * 1024 * 1024) return { ok: false, note: 'Fayl 4 MB dan katta — o‘qimadim.' };
    const buf = fs.readFileSync(p);
    if (buf.includes(0)) return { ok: false, note: 'Bu ikkilik (binar) fayl — matn emas. Mazmunini TO‘QIMAYMAN.' };
    text = buf.toString('utf8');
  }
  if (!text.trim()) return { ok: false, note: 'Matn berilmadi (`text` yoki `path`).' };

  const action = String(a.action || 'stat').toLowerCase();
  if (action === 'to_cyrillic') {
    const out = toCyrillic(text);
    return { ok: true, action, chars: out.length, result: out.slice(0, 4000),
      truncated: out.length > 4000, note: 'Lotindan kirillga o‘girildi.' };
  }
  if (action === 'to_latin') {
    const g = require('./gemini');
    const out = typeof g.cyrillicToLatin === 'function' ? g.cyrillicToLatin(text) : null;
    if (out === null) return { ok: false, note: 'Kirilldan lotinga o‘giruvchi topilmadi.' };
    return { ok: true, action, chars: out.length, result: out.slice(0, 4000),
      truncated: out.length > 4000, note: 'Kirilldan lotinga o‘girildi.' };
  }

  const words = text.toLowerCase().match(/[\p{L}\p{N}‘'’-]+/gu) || [];
  const sentences = text.split(/[.!?…]+\s/).filter((s) => s.trim()).length;
  const paras = text.split(/\n\s*\n/).filter((s) => s.trim()).length;
  const freq = new Map();
  for (const w of words) {
    const k = w.replace(/^[-'‘’]+|[-'‘’]+$/g, '');
    if (k.length < 4 || STOP.has(k)) continue;
    freq.set(k, (freq.get(k) || 0) + 1);
  }
  const top = [...freq.entries()].filter(([, c]) => c > 1).sort((x, y) => y[1] - x[1]).slice(0, 15)
    .map(([w, c]) => ({ word: w, count: c }));
  const lines = text.split('\n').length;
  const minutes = Math.max(1, Math.round(words.length / 150));
  return {
    ok: true, action: 'stat', chars: text.length, chars_no_space: text.replace(/\s/g, '').length,
    words: words.length, unique: freq.size + 0, sentences, paragraphs: paras, lines,
    repeated: top, speak_minutes: minutes,
    note: `${words.length} so‘z, ${text.length} belgi, ${sentences} gap, ${paras} abzats. `
      + `Ovoz bilan o‘qishga ~${minutes} daqiqa. `
      + (top.length ? `Eng ko‘p takrorlangan: ${top.slice(0, 5).map((t) => `${t.word} (${t.count})`).join(', ')}.`
        : 'Takroriy so‘z sezilmadi.'),
  };
}

/* ================= 5. notify_manage ================= */
const NOTIF_PANE = 'com.apple.Notifications-Settings.extension';
async function notifyManage(a = {}) {
  const action = String(a.action || 'status').toLowerCase().trim();
  const dnd = path.join(os.homedir(), 'Library/DoNotDisturb/DB/Assertions.json');
  const db = path.join(os.homedir(), 'Library/Group Containers/group.com.apple.usernoted/db2/db');
  let dbSeen = false, dndSeen = false, readable = false;
  try { dbSeen = fs.existsSync(db); } catch (_) {}
  try { dndSeen = fs.existsSync(dnd); } catch (_) {}
  try { fs.readFileSync(dnd, 'utf8'); readable = true; } catch (_) { readable = false; }

  let opened = false;
  if (action !== 'status') {
    try { await run('/usr/bin/open', [`x-apple.systempreferences:${NOTIF_PANE}`], { timeout: 15000 }); opened = true; }
    catch (_) { opened = false; }
  }

  const base = {
    ok: false, applied: false, verified: false, needs_user: true, opened,
    count: null, unread: null, db_exists: dbSeen, readable,
  };
  if (action === 'count' || action === 'unread' || action === 'list' || action === 'status') {
    return { ...base, ok: false,
      note: 'O‘qilmagan bildirishnomalarni SANAB BO‘LMAYDI: macOS ularni '
        + '`group.com.apple.usernoted` bazasida saqlaydi va unga Full Disk Access kerak '
        + '(o‘lchandi: sqlite3 "authorization denied", Assertions.json "Operation not permitted"). '
        + 'Raqam TO‘QILMAYDI. Pochtadagi o‘qilmagan xatlar uchun `mail_search` ishlaydi. '
        + 'Bildirishnoma bo‘limini ochib o‘zingiz ko‘rasiz.' };
  }
  if (action === 'mark_read' || action === 'clear') {
    return { ...base,
      note: 'Bildirishnomalarni kod bilan o‘qilgan qilish yoki tozalash mumkin emas — '
        + 'macOS bunga API bermaydi. Bo‘lim ochildi; Bildirishnoma markazini ochib '
        + 'o‘zingiz tozalaysiz. "Tozaladim" DEMA.' };
  }
  if (action === 'off' || action === 'on' || action === 'dnd') {
    return { ...base,
      note: 'Bildirishnomalarni butunlay o‘chirish kod bilan qilinmaydi. Jim rejim (DND) '
        + 'uchun `system_toggle({what:"dnd"})` ishlatiladi — u Shortcuts qisqartmasini '
        + 'talab qiladi va natijani ochiq aytadi. Bo‘lim ochildi.' };
  }
  if (action === 'app') {
    return { ...base,
      note: 'Bitta dasturning bildirishnomasini kod bilan o‘chirib bo‘lmaydi '
        + '(`com.apple.ncprefs` domeni o‘qilmaydi — o‘lchandi). Bo‘lim ochildi: '
        + 'ro‘yxatdan dasturni tanlab o‘chirasiz.' };
  }
  return { ...base, actions: ['status', 'count', 'mark_read', 'off', 'app'],
    note: `Bilmadim: "${action}".` };
}

/* ================= 6. world_time ================= */
const ZONES = {
  toshkent: 'Asia/Tashkent', samarqand: 'Asia/Samarkand', nukus: 'Asia/Tashkent',
  moskva: 'Europe/Moscow', moscow: 'Europe/Moscow', london: 'Europe/London',
  istanbul: 'Europe/Istanbul', turkiya: 'Europe/Istanbul', ankara: 'Europe/Istanbul',
  dubay: 'Asia/Dubai', dubai: 'Asia/Dubai', nyu: 'America/New_York',
  nyuyork: 'America/New_York', 'new york': 'America/New_York', vashington: 'America/New_York',
  losanjeles: 'America/Los_Angeles', 'los angeles': 'America/Los_Angeles',
  kaliforniya: 'America/Los_Angeles', chikago: 'America/Chicago',
  parij: 'Europe/Paris', berlin: 'Europe/Berlin', rim: 'Europe/Rome',
  madrid: 'Europe/Madrid', kiyev: 'Europe/Kyiv', minsk: 'Europe/Minsk',
  almati: 'Asia/Almaty', bishkek: 'Asia/Bishkek', dushanbe: 'Asia/Dushanbe',
  ashxobod: 'Asia/Ashgabat', boku: 'Asia/Baku', tbilisi: 'Asia/Tbilisi',
  pekin: 'Asia/Shanghai', shanxay: 'Asia/Shanghai', tokio: 'Asia/Tokyo',
  seul: 'Asia/Seoul', dehli: 'Asia/Kolkata', hindiston: 'Asia/Kolkata',
  karachi: 'Asia/Karachi', jakarta: 'Asia/Jakarta', bangkok: 'Asia/Bangkok',
  singapur: 'Asia/Singapore', sidney: 'Australia/Sydney', kair: 'Africa/Cairo',
  riyod: 'Asia/Riyadh', jidda: 'Asia/Riyadh', makka: 'Asia/Riyadh',
  madina: 'Asia/Riyadh', tehron: 'Asia/Tehran', kobul: 'Asia/Kabul',
};

function worldTime(a = {}) {
  const raw = String(a.place || '').toLowerCase().trim()
    .replace(/[‘'’]/g, '').replace(/\s*(da|dagi|de|gi)$/, '');
  const here = 'Asia/Tashkent';
  const fmt = (tz) => {
    const d = new Date();
    const t = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    return { time: t, date: day };
  };
  if (!raw) {
    return { ok: true, places: Object.keys(ZONES).length, here: { zone: here, ...fmt(here) },
      note: 'Qaysi shahar/mamlakat? Masalan: Istanbul, Nyu-York, Dubay, Moskva.' };
  }
  let tz = ZONES[raw];
  if (!tz) {
    const k = Object.keys(ZONES).find((x) => raw.startsWith(x) || x.startsWith(raw));
    tz = k ? ZONES[k] : null;
  }
  if (!tz) {
    return { ok: false, asked: raw,
      note: `"${raw}" uchun vaqt mintaqasini bilmadim — vaqtni O‘ZIMDAN TO‘QIMAYMAN. `
        + 'Shahar nomini boshqacha ayting yoki mamlakatni ayting.' };
  }
  const t = fmt(tz); const h = fmt(here);
  const diff = Math.round((new Date(`${t.date}T${t.time}:00Z`) - new Date(`${h.date}T${h.time}:00Z`)) / 3600000);
  return { ok: true, place: raw, zone: tz, time: t.time, date: t.date,
    here_time: h.time, diff_hours: diff,
    note: `${raw} da hozir ${t.time} (${t.date}). Toshkentda ${h.time} — `
      + (diff === 0 ? 'farq yo‘q.' : `${Math.abs(diff)} soat ${diff > 0 ? 'oldinda' : 'orqada'}.`) };
}

/* ================= 7. tidy_scan ================= */
async function tidyScan(a = {}) {
  const days = Math.max(7, Math.min(3650, Number(a.days) || 90));
  const out = { ok: true, days };

  // Eski yuklanmalar
  try {
    const dl = path.join(os.homedir(), 'Downloads');
    const r = await run('/usr/bin/find', [dl, '-maxdepth', '1', '-mtime', `+${days}`, '-not', '-name', '.*'],
      { timeout: 60000, ignoreFail: true });
    const files = r.trim() ? r.trim().split('\n') : [];
    let bytes = 0;
    for (const f of files) { try { bytes += fs.statSync(f).size; } catch (_) {} }
    out.old_downloads = { count: files.length, bytes, size: human(bytes), sample: files.slice(0, 10).map((f) => path.basename(f)) };
  } catch (_) { out.old_downloads = null; }

  // Takroriy dasturlar
  try {
    const r = await run('/usr/bin/find', ['/Applications', '-maxdepth', '2', '-name', '*.app'],
      { timeout: 60000, ignoreFail: true });
    const names = r.trim() ? r.trim().split('\n').map((p) => path.basename(p)) : [];
    const seen = new Map();
    for (const n of names) seen.set(n, (seen.get(n) || 0) + 1);
    const dupes = [...seen.entries()].filter(([, c]) => c > 1).map(([n, c]) => ({ app: n, copies: c }));
    out.apps = { total: names.length, duplicates: dupes };
  } catch (_) { out.apps = null; }

  // Tillar
  try {
    const r = await run('/usr/bin/defaults', ['read', '-g', 'AppleLanguages'], { timeout: 15000, ignoreFail: true });
    out.languages = (r.match(/"?[a-z]{2}(-[A-Za-z]{2,4})?"?/g) || []).map((s) => s.replace(/"/g, ''))
      .filter((s) => s.length >= 2).slice(0, 12);
  } catch (_) { out.languages = null; }

  // Xotirani kim yeyapti
  try {
    const r = await run('/usr/bin/top', ['-l', '1', '-o', 'mem', '-n', '6', '-stats', 'command,mem'],
      { timeout: 40000, ignoreFail: true });
    const rows = r.split('\n').map((s) => s.trim()).filter((s) => /\s\d+[KMG]\+?$/.test(s)).slice(0, 6)
      .map((s) => { const m = /^(.*?)\s+(\d+[KMG])\+?$/.exec(s); return m ? { app: m[1].trim(), mem: m[2] } : null; })
      .filter(Boolean);
    out.memory_top = rows.length ? rows : null;
  } catch (_) { out.memory_top = null; }

  // Katta jurnal fayllari
  try {
    const lg = path.join(os.homedir(), 'Library/Logs');
    const r = await run('/usr/bin/find', [lg, '-type', 'f', '-size', '+20M'], { timeout: 60000, ignoreFail: true });
    const files = r.trim() ? r.trim().split('\n') : [];
    let bytes = 0;
    for (const f of files) { try { bytes += fs.statSync(f).size; } catch (_) {} }
    out.big_logs = { count: files.length, size: human(bytes), sample: files.slice(0, 6).map((f) => path.basename(f)) };
  } catch (_) { out.big_logs = null; }

  const bits = [];
  if (out.old_downloads) bits.push(`${days} kundan eski yuklanma: ${out.old_downloads.count} ta (${out.old_downloads.size})`);
  if (out.apps) bits.push(out.apps.duplicates.length
    ? `takroriy dastur: ${out.apps.duplicates.map((d) => d.app).join(', ')}`
    : `${out.apps.total} dastur, takror yo‘q`);
  if (out.languages) bits.push(`tillar: ${out.languages.join(', ')}`);
  if (out.memory_top) bits.push(`xotirani ko‘p yeyapti: ${out.memory_top.slice(0, 3).map((m) => `${m.app} ${m.mem}`).join(', ')}`);
  if (out.big_logs) bits.push(`20 MB dan katta jurnal: ${out.big_logs.count} ta (${out.big_logs.size})`);
  out.note = (bits.join('; ') || 'Ma’lumot olinmadi.')
    + '. Bu FAQAT hisobot — hech narsa o‘chirilmadi. O‘chirish uchun aytasiz: '
    + 'eski yuklanmalar `trash_file`, kesh `clean_caches`, dastur `app_uninstall`. '
    + 'Tizim tilini kod bilan o‘chirib bo‘lmaydi — Til bo‘limi ochiladi. '
    + '"Mac xotirasini tozalash" kerak emas: macOS bo‘sh RAM’ni O‘ZI boshqaradi.';
  return out;
}

module.exports = {
  fileTools, fileHolder, trashRestore, textStat, notifyManage, worldTime, tidyScan,
  toCyrillic, human, expand, FILE_ACTS, ZONES, LAT2CYR, NOTIF_PANE,
};
