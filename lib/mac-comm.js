// XABAR YUBORISH VA POCHTA (1.19.0)
//
// Nega bu fayl bor: 1.18.0 gacha ilovada xabar YUBORADIGAN bitta ham vosita yo'q edi —
// faqat `messages_search` (o'qish). Ya'ni egasi "Sanjarga yoz" deganda ijrochi yo
// Telegram oynasini OCR bilan qidirib tugma bosishga urinardi (ko'p qadam, ko'p xato),
// yoki "imkonim yo'q" derdi. Pochta esa butunlay yo'q edi: "pochtamni o'qib ber",
// "javob yoz" — hech biri bajarilmasdi.
//
// Ikkita qoida butun fayl bo'ylab:
//  1. MATN HAR DOIM argv ORQALI (`quiet.osaArgs`). Skript ichiga yopishtirilgan
//     o'zbekcha matn osascript'da buziladi ("–" → "вАУ", 1.15.0 saboqi).
//  2. YUBORGANDAN KEYIN TEKSHIRILADI. "Yubordim" deb aytib, aslida yuborilmagan bo'lishi —
//     bu loyihadagi eng qimmat yolg'on turkumi. Shuning uchun `message_send` yuborilgan
//     xabarni chat.db dan QAYTA O'QIB tasdiqlaydi.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const quiet = require('./mac-quiet');

const HOME = os.homedir();

function run(cmd, args, { timeout = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error((stderr || err.message || '').toString().trim().slice(0, 400)));
      resolve(String(stdout));
    });
  });
}

/** Telefon raqami yoki email — iMessage "handle" shu ikki shakldan biri bo'ladi. */
function looksLikeHandle(s) {
  const v = String(s || '').trim();
  if (/^[+]?[\d\s()-]{7,}$/.test(v)) return true;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}

/**
 * Kontakt nomidan telefon/email topish.
 *
 * Nega kerak: egasi "Sanjarga yoz" deydi, Messages esa raqam yoki email so'raydi.
 * Nom bo'yicha yuborish (`buddy "Sanjar"`) Messages'da ishonchsiz — ko'pincha
 * "Invalid buddy" beradi va ilova "yubordim" deb YOLG'ON aytardi.
 */
async function findHandle({ name } = {}) {
  const want = String(name || '').trim();
  if (!want) throw new Error('kimga yuborish kerakligini ayt');
  if (looksLikeHandle(want)) return { handle: want, via: 'to‘g‘ridan-to‘g‘ri', name: want };
  const body = `set want to item 1 of argv
tell application "Contacts"
  set out to {}
  repeat with p in (every person whose name contains want)
    repeat with ph in phones of p
      set end of out to (name of p) & "\\t" & (value of ph) & "\\ttel"
    end repeat
    repeat with em in emails of p
      set end of out to (name of p) & "\\t" & (value of em) & "\\tmail"
    end repeat
  end repeat
  set text item delimiters to linefeed
  return out as text
end tell`;
  let raw = '';
  try { raw = String(await quiet.osaArgs(body, [want], 25000)); }
  catch (e) {
    throw new Error(`Kontaktlarni o‘qiyolmadim (${String(e.message).slice(0, 120)}). `
      + 'Raqamni yoki emailni to‘g‘ridan-to‘g‘ri ber. Raqamni O‘ZINGDAN TO‘QIMA.');
  }
  const rows = raw.split('\n').map(l => l.split('\t')).filter(r => r.length >= 3 && r[1].trim());
  if (!rows.length) {
    throw new Error(`"${want}" kontaktlarda topilmadi. Raqamni O‘ZINGDAN TO‘QIMA — `
      + 'egasidan raqam/email so‘ra yoki boshqa yozilishini sina (contacts_search).');
  }
  const tel = rows.find(r => r[2] === 'tel') || rows[0];
  return {
    handle: tel[1].trim(),
    name: tel[0].trim(),
    via: 'kontaktlardan',
    others: rows.length > 1 ? rows.slice(0, 6).map(r => `${r[0]}: ${r[1]}`) : undefined,
  };
}

/** chat.db dan oxirgi yuborilgan xabarni o'qib, rostdan ketganini tasdiqlaydi. */
async function lastSent() {
  const db = path.join(HOME, 'Library/Messages/chat.db');
  if (!fs.existsSync(db)) return null;
  const sql = `SELECT COALESCE(substr(m.text,1,200),''),
      datetime(CASE WHEN m.date > 100000000000 THEN m.date/1000000000 ELSE m.date END
      + strftime('%s','2001-01-01'),'unixepoch','localtime')
      FROM message m WHERE m.is_from_me = 1 ORDER BY m.date DESC LIMIT 1;`;
  try {
    const out = await run('sqlite3', ['-readonly', '-separator', '\x01', db, sql], { timeout: 15000 });
    const [text, at] = String(out).trim().split('\x01');
    return { text: (text || '').trim(), at: at || '' };
  } catch (_) { return null; }   // To'liq Disk ruxsati yo'q — tasdiq yo'q, lekin yuborish bo'ldi
}

/**
 * iMESSAGE / SMS YUBORISH.
 *
 * `service` ixtiyoriy: berilmasa iMessage sinaladi, u ishlamasa (qabul qiluvchi
 * iPhone'da emas) SMS orqali. Ilgari bu umuman yo'q edi.
 */
async function messageSend({ to, text, service = '' } = {}) {
  const body = String(text || '').trim();
  if (!body) throw new Error('yuboriladigan matn kerak');
  const who = await findHandle({ name: to });
  const svc = String(service || '').toLowerCase() === 'sms' ? 'SMS' : 'iMessage';
  const script = `set target to item 1 of argv
set msg to item 2 of argv
set svcName to item 3 of argv
tell application "Messages"
  try
    set s to 1st account whose service type = (service type svcName as text)
  on error
    set s to 1st account whose enabled is true
  end try
  set p to participant target of s
  send msg to p
  return "ok"
end tell`;
  let out = '';
  try {
    out = String(await quiet.osaArgs(script, [who.handle, body, svc === 'SMS' ? 'SMS' : 'iMessage'], 30000)).trim();
  } catch (e) {
    const m = String(e.message || '');
    if (/not allowed|-1743|Automation/i.test(m)) {
      throw new Error('Messages’ni boshqarish ruxsati yo‘q (Automation). '
        + 'open_permission_settings bilan och. "Yubordim" DEMA.');
    }
    throw new Error(`Xabar ketmadi: ${m.slice(0, 200)}. "Yubordim" DEMA.`);
  }
  // TASDIQ: bazadan o'qib ko'ramiz. Topilmasa ham yolg'on aytilmaydi — "tasdiqlanmadi" deyiladi.
  await new Promise(r => setTimeout(r, 1500));
  const seen = await lastSent();
  const confirmed = !!(seen && seen.text && body.slice(0, 60).includes(seen.text.slice(0, 40)));
  return {
    ok: out === 'ok',
    to: who.name, handle: who.handle, service: svc, chars: body.length,
    confirmed,
    note: confirmed
      ? 'Bazadan tekshirildi — xabar ketdi.'
      : 'Yuborildi, lekin bazadan tasdiqlanmadi (To‘liq Disk ruxsati yo‘q bo‘lishi mumkin). '
        + 'Ikkinchi marta YUBORMA — avval messages_search bilan tekshir.',
    others: who.others,
  };
}

const MAIL_BOXES = { inbox: 'inbox', sent: 'sent mailbox', drafts: 'drafts mailbox', junk: 'junk mailbox' };

/**
 * POCHTANI O'QISH (Mail.app).
 *
 * `query` berilsa mavzu va yuboruvchi bo'yicha filtr. `unread_only` — faqat
 * o'qilmaganlar. Matn 600 belgiga kesiladi: modelga butun xat kerak emas,
 * kesilganini `truncated` bilan ochiq aytadi (to'qib to'ldirmasin).
 */
async function mailSearch({ query = '', limit = 10, unread_only = false, mailbox = 'inbox' } = {}) {
  const n = Math.min(40, Math.max(1, parseInt(limit, 10) || 10));
  const box = MAIL_BOXES[String(mailbox).toLowerCase()] || 'inbox';
  const cond = unread_only ? 'whose read status is false' : '';
  const script = `set want to item 1 of argv
set cap to (item 2 of argv) as integer
tell application "Mail"
  set out to {}
  set msgs to (messages of ${box} ${cond})
  set total to count of msgs
  set i to 1
  set taken to 0
  repeat while i <= total and taken < cap
    set m to item i of msgs
    set subj to subject of m
    set snd to sender of m
    if want is "" or subj contains want or snd contains want then
      set bodyText to ""
      try
        set bodyText to (content of m)
      end try
      if (count of bodyText) > 600 then set bodyText to (text 1 thru 600 of bodyText)
      set end of out to subj & "\\t" & snd & "\\t" & ((date received of m) as text) & "\\t" & ((read status of m) as text) & "\\t" & my clean(bodyText)
      set taken to taken + 1
    end if
    set i to i + 1
  end repeat
  set text item delimiters to linefeed
  return (total as text) & "\\r" & (out as text)
end tell

on clean(t)
  set AppleScript's text item delimiters to {linefeed, return, tab}
  set parts to text items of t
  set AppleScript's text item delimiters to " "
  return parts as text
end clean`;
  let raw = '';
  try { raw = String(await quiet.osaArgs(script, [String(query || ''), String(n)], 60000)); }
  catch (e) {
    const m = String(e.message || '');
    if (/not allowed|-1743|Automation/i.test(m)) {
      throw new Error('Mail’ni boshqarish ruxsati yo‘q (Automation). open_permission_settings bilan och. '
        + '"Xat yo‘q" DEMA.');
    }
    throw new Error(`Pochtani o‘qiyolmadim: ${m.slice(0, 200)}`);
  }
  const [head, rest = ''] = raw.split('\r');
  const total = parseInt(String(head).trim(), 10) || 0;
  const mails = rest.split('\n').map(l => l.split('\t')).filter(r => r.length >= 4).map(r => ({
    subject: (r[0] || '').trim(),
    from: (r[1] || '').trim(),
    at: (r[2] || '').trim(),
    unread: String(r[3]).trim() === 'false',
    text: (r[4] || '').trim(),
    truncated: (r[4] || '').length >= 600,
  }));
  const res = { count: mails.length, total, mailbox: box, mails };
  if (!mails.length) {
    res.note = query
      ? `"${query}" bo‘yicha xat topilmadi. Xat ICHIDAGINI O‘ZINGDAN TO‘QIMA — `
        + 'boshqa so‘z bilan qidir yoki `unread_only:false` bilan sina.'
      : 'Bu pochta qutisi bo‘sh ko‘rindi. Mail.app ochiq va hisob ulanganini tekshir.';
  } else if (total > mails.length) {
    res.note = `Jami ${total} ta xat bor, shuning ${mails.length} tasi berildi — "hammasi shu" DEMA.`;
  }
  return res;
}

/**
 * POCHTA YUBORISH.
 *
 * `send:false` (standart emas — standart yuboradi) bo'lsa faqat qoralama ochiladi.
 * Yuborishdan oldin `mac-actions` tasdiq so'raydi (`danger: true`), ya'ni bu funksiya
 * o'z-o'zidan chaqirilmaydi.
 */
async function mailSend({ to, subject = '', text = '', cc = '', send = true, attach = '' } = {}) {
  const addr = String(to || '').trim();
  if (!addr) throw new Error('kimga yuborish kerak (email) — manzilni O‘ZINGDAN TO‘QIMA');
  let target = addr;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) {
    const who = await findHandle({ name: addr });
    if (!/@/.test(who.handle)) throw new Error(`"${addr}" uchun email topilmadi (faqat telefon bor). `
      + 'Pochta o‘rniga message_send bilan yubor yoki emailni so‘ra.');
    target = who.handle;
  }
  const script = `set addr to item 1 of argv
set subj to item 2 of argv
set bodyText to item 3 of argv
set ccAddr to item 4 of argv
set doSend to item 5 of argv
set filePath to item 6 of argv
tell application "Mail"
  set m to make new outgoing message with properties {subject:subj, content:bodyText, visible:true}
  tell m
    make new to recipient at end of to recipients with properties {address:addr}
    if ccAddr is not "" then make new cc recipient at end of cc recipients with properties {address:ccAddr}
    -- 1.21.0: "xatga shu faylni qo'shib yubor" — ilgara umuman imkoni yo'q edi.
    if filePath is not "" then
      tell content of m to make new attachment with properties {file name:(POSIX file filePath)} at after last paragraph
      delay 1
    end if
  end tell
  if doSend is "yes" then
    send m
    return "sent"
  end if
  return "draft"
end tell`;
  let out = '';
  try {
    out = String(await quiet.osaArgs(script, [target, String(subject || ''), String(text || ''), String(cc || ''), send ? 'yes' : 'no', String(attach || '')], 60000)).trim();
  } catch (e) {
    const m = String(e.message || '');
    if (/not allowed|-1743|Automation/i.test(m)) {
      throw new Error('Mail’ni boshqarish ruxsati yo‘q (Automation). open_permission_settings bilan och. '
        + '"Yubordim" DEMA.');
    }
    throw new Error(`Xat ketmadi: ${m.slice(0, 200)}. "Yubordim" DEMA.`);
  }
  return {
    ok: true, sent: out === 'sent', to: target, subject: String(subject || ''), chars: String(text || '').length,
    note: out === 'sent' ? 'Xat yuborildi.' : 'Qoralama tayyor, oynada turibdi — YUBORILMADI.',
  };
}

/**
 * Xat bilan amal: o'qilgan deb belgilash, arxivlash, spamga tashlash, javob yozish (1.21.0).
 *
 * Skanerda "bu xatni arxivla", "spamga tashla", "o'qilgan deb belgila", "javob yoz" —
 * hech qaysi vositaga tushmasdi. Mail'ning lug'ati bularni qila oladi, faqat xatni
 * MAVZUSI bo'yicha topish kerak (avval `mail_search` bilan ko'rib, keyin aynan shu
 * mavzuni berish — mavzuni O'ZIDAN TO'QIMASLIK sharti bilan).
 */
// 1.22.0: flag (yulduzcha/belgi) va reply_all qo'shildi — "muhim xatlarni belgila",
// "hammaga javob yoz" degan iltimoslar hech qayerga tushmasdi.
const MAIL_ACTS = { read: 'read', unread: 'unread', archive: 'archive', junk: 'junk', spam: 'junk',
  delete: 'delete', reply: 'reply', flag: 'flag', unflag: 'unflag', reply_all: 'reply_all' };
async function mailAction({ action = '', subject = '', text = '', send = false } = {}) {
  const a = MAIL_ACTS[String(action || '').toLowerCase()];
  if (!a) throw new Error(`Bunday amal yo'q: ${action}. Mumkin: read, unread, archive, junk, delete, reply.`);
  const subj = String(subject || '').trim();
  if (!subj) throw new Error("Qaysi xat? Mavzusini ber (avval mail_search bilan ko'r) — o'zingdan TO'QIMA.");
  const body = `set act to item 1 of argv
set subj to item 2 of argv
set bodyText to item 3 of argv
set doSend to item 4 of argv
tell application "Mail"
  set found to missing value
  repeat with msg in (messages of inbox whose subject contains subj)
    set found to msg
    exit repeat
  end repeat
  if found is missing value then return "topilmadi"
  if act is "read" then
    set read status of found to true
    return "read"
  else if act is "unread" then
    set read status of found to false
    return "unread"
  else if act is "junk" then
    set junk mail status of found to true
    return "junk"
  else if act is "flag" then
    set flagged status of found to true
    return "flag"
  else if act is "unflag" then
    set flagged status of found to false
    return "unflag"
  else if act is "reply_all" then
    set r to reply found opening window with reply to all
    delay 1
    tell r to set content to bodyText & return & return & (content of r)
    if doSend is "yes" then
      send r
      return "replied_all"
    end if
    return "draft_all"
  else if act is "archive" then
    set mailbox of found to mailbox "Archive"
    return "archive"
  else if act is "delete" then
    delete found
    return "delete"
  else
    set r to reply found with opening window
    delay 1
    tell r to set content to bodyText & return & return & (content of r)
    if doSend is "yes" then
      send r
      return "replied"
    end if
    return "draft"
  end if
end tell`;
  let out = '';
  try { out = String(await quiet.osaArgs(body, [a, subj, String(text || ''), send ? 'yes' : 'no'], 60000)).trim(); }
  catch (e) {
    const m = String(e.message || '');
    if (/Archive/i.test(m)) throw new Error('"Archive" pochta qutisi topilmadi — bu akkauntda arxiv yo‘q bo‘lishi mumkin. "Arxivladim" DEMA.');
    // Haqiqiy Mac'da o'lchandi (1.21.1): ruxsat yo'q yoki dastur javob bermasa osascript QOTADI
    // va stderr bo'sh keladi — xom "Command failed" xabari egasiga hech narsa aytmaydi.
    if (/-1743|not allowed|Not authorized/i.test(m)) {
      throw new Error('Mail’ni boshqarishga ruxsat yo‘q — System Settings › Privacy & Security › Automation’da “AI Suhbat” uchun “Mail” yoqilishi kerak (`open_permission_settings`). Ish BAJARILMADI.');
    }
    if (/Command failed|timed? ?out|ETIMEDOUT|null/i.test(m)) {
      throw new Error('Mail javob bermadi (60 s kutildi) — dastur ochiq emas yoki band. `open_app({name:"Mail"})` bilan ochib qayta urin. "Qildim" DEMA.');
    }
    throw new Error(`Bajarilmadi: ${m.slice(0, 200)}. "Qildim" DEMA.`);
  }
  if (out === 'topilmadi') return { ok: false, note: `"${subj}" mavzuli xat Inbox’da topilmadi.` };
  return { ok: true, action: a, subject: subj, result: out,
    note: /^draft/.test(out) ? 'Javob QORALAMA bo‘lib oynada turibdi — YUBORILMADI.' : '' };
}

/** Qo'ng'iroq qilish (FaceTime audio yoki video). */
async function makeCall({ who = '', video = false } = {}) {
  const w = String(who || '').trim();
  if (!w) throw new Error("Kimga qo'ng'iroq qilish kerak?");
  let handle = w;
  if (!looksLikeHandle(w)) { const f = await findHandle({ name: w }); handle = f.handle; }
  const scheme = video ? 'facetime' : 'facetime-audio';
  await quiet.osaArgs('do shell script "open " & quoted form of ((item 1 of argv) & ":" & (item 2 of argv))', [scheme, handle], 20000);
  return { ok: true, to: handle, video: !!video,
    note: "Qo'ng'iroq oynasi ochildi — chaqirish tugmasini egasi bosadi (raqam O'ZIDAN TO'QILMADI)." };
}

module.exports = { messageSend, mailSearch, mailSend, mailAction, makeCall, findHandle, looksLikeHandle, lastSent, MAIL_BOXES, MAIL_ACTS };
