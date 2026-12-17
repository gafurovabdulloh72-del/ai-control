'use strict';
// 1.50.0 — "Firdavs" → "Irdavs" bo'lmasin; Google Sheets va Telegram brauzer-JS'siz ishlasin.
//
// Ildiz sabablar:
//  1) Matn `keystroke` bilan harfma-harf yozilardi. Dastur hali oldinga chiqib ulgurmay
//     boshlangan birinchi harf yo'qolardi, "o‘/g‘" kabi belgilar ham buzilardi.
//     Endi: dastur HAQIQATAN oldinda ekani tekshiriladi, matn buferxona orqali BIR MARTA
//     qo'yiladi (⌘V) — hech qanday harf tushib qolmaydi, o‘/g‘/’ aynan o'zi chiqadi.
//  2) Google Sheets'ni to'ldirish Chrome'ning "Allow JavaScript from Apple Events"iga
//     bog'liq edi. Endi jadval TAB bilan ajratilgan matn sifatida buferxonaga qo'yiladi va
//     Sheets o'zi kataklarga bo'ladi — hech qanday brauzer sozlamasi kerak emas.
const { execFile, spawn } = require('child_process');

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function osa(script, timeout = 15000, argv = []) {
  return new Promise((res, rej) => {
    execFile('osascript', ['-e', script, ...argv], { timeout }, (e, out, err) => {
      if (e) return rej(new Error(String(err || e.message).trim().slice(0, 300)));
      res(String(out).replace(/\n$/, ''));
    });
  });
}
function run(cmd, args, { timeout = 15000 } = {}) {
  return new Promise((res, rej) => {
    execFile(cmd, args, { timeout }, (e, out, err) => (e ? rej(new Error(String(err || e.message).slice(0, 200))) : res(String(out))));
  });
}
function pbcopy(text) {
  return new Promise((res, rej) => {
    const p = spawn('pbcopy', [], { env: { ...process.env, LANG: 'en_US.UTF-8' } });
    p.on('error', rej);
    p.on('close', c => (c === 0 ? res() : rej(new Error('pbcopy: ' + c))));
    p.stdin.end(Buffer.from(String(text), 'utf8'));
  });
}
async function pbpaste() {
  try { return await run('pbpaste', [], { timeout: 4000 }); } catch (_) { return null; }
}

const norm = (s) => String(s || '').toLowerCase().replace(/\.app$/, '').trim();

async function frontmost() {
  try {
    return await osa('tell application "System Events" to get name of first application process whose frontmost is true', 6000);
  } catch (_) { return ''; }
}

/** Dastur oldinga chiqquncha KUTADI (eng ko'pi bilan maxMs), keyin biroz tinchlanadi. */
async function ensureFront(app, { maxMs = 5000, settleMs = 350 } = {}) {
  if (!app) return { ok: true, front: await frontmost() };
  await run('open', ['-a', String(app)], { timeout: 20000 }).catch(async () => {
    await osa(`tell application "${String(app).replace(/"/g, '\\"')}" to activate`, 15000).catch(() => {});
  });
  const want = norm(app);
  const t0 = Date.now();
  let cur = '';
  while (Date.now() - t0 < maxMs) {
    cur = norm(await frontmost());
    if (cur && (cur === want || cur.includes(want) || want.includes(cur))) {
      await sleep(settleMs);
      return { ok: true, front: cur };
    }
    await sleep(150);
  }
  return { ok: false, front: cur };
}

/** Matnni buferxona orqali qo'yadi (⌘V), eski buferxonani qaytaradi. */
async function pasteText(text, { restore = true } = {}) {
  const old = restore ? await pbpaste() : null;
  await pbcopy(text);
  await sleep(120);
  await osa('tell application "System Events" to keystroke "v" using {command down}', 12000);
  await sleep(250);
  if (restore && old != null) { await sleep(250); await pbcopy(old).catch(() => {}); }
  return true;
}

async function key(code, mods = '') {
  const using = mods ? ` using {${mods}}` : '';
  await osa(`tell application "System Events" to key code ${code}${using}`, 10000);
}

// ---------- Google Sheets ----------

/** Kunlik hisob-kitob jadvali: Sana | Izoh | Kategoriya | Daromad | Xarajat | Qoldiq. */
function ledgerRows({ days = 31, start = new Date() } = {}) {
  const rows = [['Sana', 'Izoh', 'Kategoriya', 'Daromad', 'Xarajat', 'Qoldiq']];
  const d0 = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  for (let i = 0; i < days; i++) {
    const d = new Date(d0.getTime() + i * 86400000);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const r = i + 2;
    rows.push([iso, '', '', '', '', `=SUM(D$2:D${r})-SUM(E$2:E${r})`]);
  }
  const last = days + 1;
  rows.push(['JAMI', '', '', `=SUM(D2:D${last})`, `=SUM(E2:E${last})`, `=D${last + 1}-E${last + 1}`]);
  return rows;
}

const toTsv = (rows) => rows.map(r => r.map(c => String(c == null ? '' : c).replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');

/**
 * Google Sheets: yangi jadval ochadi va ma'lumotni A1 dan boshlab qo'yadi.
 * rows — [[...],[...]] (ixtiyoriy); bo'lmasa kunlik hisob-kitob shabloni.
 */
async function sheetFill({ rows, url = 'https://docs.google.com/spreadsheets/create', newSheet = true, waitMs = 9000, browser = '', blank = false } = {}) {
  if (blank) {   // 1.51.0: faqat YANGI BO'SH fayl ochish — JS sozlamasi ham, buferxona ham kerak emas
    await run('open', browser ? ['-a', browser, url] : [url], { timeout: 20000 });
    return { ok: true, blank: true, note: 'Yangi bo‘sh Google Sheets fayli ochildi (brauzer JS sozlamasi kerak emas).' };
  }
  const data = Array.isArray(rows) && rows.length ? rows : ledgerRows();
  const tsv = toTsv(data);
  if (newSheet) {
    const args = browser ? ['-a', browser, url] : [url];
    await run('open', args, { timeout: 20000 });
    await sleep(waitMs);
  } else if (browser) {
    const f = await ensureFront(browser);
    if (!f.ok) return { ok: false, error: `“${browser}” oldinga chiqmadi.` };
  }
  // Sahifa ochilguncha biroz kutiladi; fokus katakda bo'lishi uchun A1 ga o'tamiz.
  await key(115, 'command down');           // ⌘Home → A1
  await sleep(300);
  await pasteText(tsv);
  await sleep(500);
  return {
    ok: true, rows: data.length, cols: data[0].length, how: 'buferxona (TAB) → Sheets kataklarga bo‘ldi',
    note: 'Brauzer JS sozlamasi kerak emas. Agar jadval bo‘sh chiqsa — Google hisobiga kirilganini va sahifa to‘liq ochilganini tekshiring, so‘ng sheet_fill({newSheet:false}) ni qayta ayting.',
  };
}

// ---------- Telegram ----------

/**
 * Telegram: odamni qidirib, chat ochadi va matnni AYNAN yozilganidek qo'yadi.
 * send:false bo'lsa yubormaydi (tasdiq uchun). to bo'sh bo'lsa — ochiq chatga yozadi.
 */
async function telegramWrite({ to = '', text = '', send = false, app = 'Telegram' } = {}) {
  if (!text) throw new Error('matn kerak');
  const f = await ensureFront(app);
  if (!f.ok) throw new Error(`“${app}” oldinga chiqmadi (hozir: ${f.front || 'noma’lum'}).`);
  if (to) {
    await osa('tell application "System Events" to keystroke "f" using {command down}', 8000);
    await sleep(500);
    await pasteText(String(to));
    await sleep(1400);                       // qidiruv natijasi chiqishi uchun
    await key(125);                          // ↓ birinchi natija
    await sleep(150);
    await key(36);                           // Enter — chatni ochadi
    await sleep(900);
  }
  await pasteText(String(text));
  await sleep(250);
  if (send) { await key(36); await sleep(200); }
  return {
    ok: true, to: to || '(ochiq chat)', typed: String(text).slice(0, 80), sent: !!send,
    note: send ? 'Yuborildi.' : 'Matn xabar maydoniga qo‘yildi, YUBORILMADI. Egasi tasdiqlasa send:true bilan qayta ayting yoki Enter bosing.',
  };
}

/**
 * Telegram: odamni qidirib chatini ochadi va sarlavhadagi qo'ng'iroq tugmasini bosadi.
 * video:true → video qo'ng'iroq. Tugma nomi Telegram tiliga qarab farq qiladi, shuning uchun
 * bir necha nom sinaladi; topilmasa HALOL ok:false (qo'ng'iroq qildim DEMAYDI).
 */
async function telegramCall({ to = '', video = false, app = 'Telegram' } = {}) {
  const f = await ensureFront(app);
  if (!f.ok) throw new Error(`“${app}” oldinga chiqmadi (hozir: ${f.front || 'noma’lum'}).`);
  if (to) {
    await osa('tell application "System Events" to keystroke "f" using {command down}', 8000);
    await sleep(500);
    await pasteText(String(to));
    await sleep(1400);
    await key(125); await sleep(150);
    await key(36); await sleep(1000);
  }
  const names = video
    ? ['Video Call', 'Video call', 'Start Video Call', 'Video qo‘ng‘iroq', 'Видеозвонок']
    : ['Call', 'Voice Call', 'Audio Call', 'Start Call', 'Qo‘ng‘iroq', 'Позвонить', 'Звонок'];
  const script = `on run argv
tell application "System Events"
  tell (first application process whose frontmost is true)
    repeat with e in (entire contents of front window)
      try
        set n to (name of e) & "|" & (description of e) & "|" & (title of e)
        repeat with w in argv
          if n contains (w as text) and (role of e is "AXButton") then
            perform action "AXPress" of e
            return "ok:" & (w as text)
          end if
        end repeat
      end try
    end repeat
  end tell
end tell
return "yoq"
end run`;
  let r = '';
  try { r = await osa(script, 30000, names); } catch (e) { r = 'xato:' + e.message; }
  if (!String(r).startsWith('ok:')) {
    return { ok: false, to: to || '(ochiq chat)', error: 'Telegram sarlavhasidagi qo‘ng‘iroq tugmasi topilmadi (' + String(r).slice(0, 120) + '). Chat ochildi — tugmani o‘zingiz bosing yoki ruxsat (Accessibility) tekshirilsin. «Qo‘ng‘iroq qildim» DEMA.' };
  }
  return { ok: true, to: to || '(ochiq chat)', video: !!video, pressed: r.slice(3), note: 'Qo‘ng‘iroq tugmasi bosildi; ulanganini ekrandan tekshir.' };
}

module.exports = { ensureFront, pasteText, sheetFill, ledgerRows, toTsv, telegramWrite, telegramCall, frontmost, _norm: norm };
