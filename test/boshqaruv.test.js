// 1.19.0 — MACBOOKNI TO'LIQ BOSHQARISH VA GAPSIZ ISHLASH.
//
// Egasi: "Yana kamchiliklari top, butunlay macbookni boshqaradigan, barchasini gapsiz
// ya'ni tushuntirishlarsiz qiladigan qilgin."
//
// Audit natijasi — 1.18.0 da BUTUNLAY YO'Q bo'lgan imkoniyatlar: sichqoncha bilan tortish,
// natijani kutish, menyuni o'qish, oynani boshqarish, xabar YUBORISH (faqat o'qish bor edi),
// pochta, musiqa/video, tizim kalitlari (Wi-Fi/Bluetooth/DND), quvvat (restart/shutdown),
// arxiv/nusxa/Quick Look, Safari (brauzer qatlami faqat Chrome uchun edi va o'rnatilganini
// tekshirish KODDA BUZUQ edi — ikki tarmoq bir xil bundle id berardi).
// Bu testlar o'shalarning borligini va yolg'on "bajardim" demasligini qo'riqlaydi.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ui = require('../lib/mac-ui');
const ocr = require('../lib/mac-ocr');
const quiet = require('../lib/mac-quiet');
const comm = require('../lib/mac-comm');
const media = require('../lib/mac-media');
const sys = require('../lib/mac-system');
const web = require('../lib/mac-browser');
const understand = require('../lib/understand');
const acts = require('../lib/mac-actions');
const hf = require('../lib/handsfree');
const intents = require('../lib/intents');

let pass = 0, fail = 0;
const queue = [];
const t = (n, f) => queue.push([n, f]);
async function runAll() {
  for (const [n, f] of queue) {
    try { await f(); console.log('  ok   ' + n); pass++; }
    catch (e) { console.log('  FAIL ' + n + '\n       ' + e.message); fail++; }
  }
}
const src = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

// ---------- 1. TORTISH (drag) ----------

t('drag koordinatasiz ishlamaydi (tasodifiy joyni tortmaydi)', async () => {
  await assert.rejects(() => ui.drag({ from_x: 10, from_y: 10 }), /kerak/);
  await assert.rejects(() => ui.drag({}), /kerak/);
});

t('drag harakatni BO‘LAKLARGA bo‘ladi — bir sakrashni Finder sezmaydi', () => {
  const code = src('lib/mac-ui.js');
  const fn = code.slice(code.indexOf('async function drag('), code.indexOf('async function waitFor('));
  assert.ok(/for \(var i = 1; i <= \$\{n\}/.test(fn), 'harakat bo‘laklarga bo‘linmayapti');
  // 6 = kCGEventLeftMouseDragged: down/up yolg'iz yetarli emas.
  assert.ok(/dragged = right \? 7 : 6/.test(fn), 'drag hodisasi yuborilmayapti');
  assert.ok(/ev\(5,/.test(fn), 'avval kursor joyiga ko‘chirilmayapti (mouseMoved)');
});

// ---------- 2. NATIJANI KUTISH (wait_for) ----------

t('wait_for matn chiqishini kutadi va topsa darhol qaytadi', async () => {
  const realBox = quiet.windowBox, realRead = ocr.readScreen;
  let looks = 0;
  quiet.windowBox = async () => ({ id: 9, x: 0, y: 0, w: 800, h: 600 });
  ocr.readScreen = async (o) => {
    looks++;
    const txt = looks >= 2 ? 'Eksport tugadi' : 'Rendering 40%';
    return { lines: ocr.mapLines([{ t: txt, c: 0.9, x: 0.5, y: 0.5, w: 0, h: 0 }], { screen: o.screen, box: o.box }) };
  };
  try {
    const r = await ui.waitFor({ text: 'Eksport tugadi', app: 'Premiere Pro', timeout_ms: 5000, every_ms: 200 });
    assert.strictEqual(r.found, true);
    assert.ok(r.looks >= 2, 'bir marta qarab to‘xtab qolgan');
  } finally { quiet.windowBox = realBox; ocr.readScreen = realRead; }
});

t('wait_for topmasa found:false — "bajardim" deyishga yo‘l qoldirmaydi', async () => {
  const realBox = quiet.windowBox, realRead = ocr.readScreen;
  quiet.windowBox = async () => ({ id: 9, x: 0, y: 0, w: 800, h: 600 });
  ocr.readScreen = async (o) => ({ lines: ocr.mapLines([{ t: 'boshqa narsa', c: 0.9, x: 0.5, y: 0.5, w: 0, h: 0 }], { screen: o.screen, box: o.box }) });
  try {
    const r = await ui.waitFor({ text: 'yo‘q matn', app: 'Telegram', timeout_ms: 700, every_ms: 200 });
    assert.strictEqual(r.found, false);
    assert.strictEqual(r.ok, false);
    assert.ok(/BAJARDIM. DEMA|“Bajardim” DEMA/i.test(r.note), 'ogohlantirish yo‘q: ' + r.note);
  } finally { quiet.windowBox = realBox; ocr.readScreen = realRead; }
});

t('wait_for O‘Z oynamizdagi matnni natija deb qabul qilmaydi', async () => {
  const realRead = ocr.readScreen, realBox = quiet.windowBox;
  quiet.windowBox = async () => { throw new Error('oyna topilmadi'); };
  ocr.readScreen = async (o) => ({ lines: ocr.mapLines([
    { t: 'AI Suhbat', c: 0.9, x: 0.1, y: 0.9, w: 0, h: 0 },
    { t: 'Tinglayapman…', c: 0.9, x: 0.1, y: 0.8, w: 0, h: 0 },
    { t: 'TIZIM TAYYOR', c: 0.9, x: 0.1, y: 0.1, w: 0, h: 0 },
  ], { screen: o.screen }) });
  try {
    const r = await ui.waitFor({ text: 'Tinglayapman', timeout_ms: 600, every_ms: 200 });
    assert.strictEqual(r.found, false, 'o‘z oynasidagi matn natija deb olindi');
  } finally { ocr.readScreen = realRead; quiet.windowBox = realBox; }
});

// ---------- 3. MENYUNI O'QISH ----------

t('menu_list menyularni va bandlarni o‘qiydi (taxmin qilmaslik uchun)', async () => {
  const real = quiet.osaArgs;
  const seen = [];
  quiet.osaArgs = async (body, args) => {
    seen.push({ body, args });
    return body.includes('menu item of menu 1') ? 'New Project…\nOpen…\nExport As…\nmissing value' : 'File\nEdit\nView';
  };
  try {
    const tops = await ui.menuList({ app: 'Premiere Pro' });
    assert.deepStrictEqual(tops.menus, ['File', 'Edit', 'View']);
    const items = await ui.menuList({ app: 'Premiere Pro', menu: 'File' });
    assert.deepStrictEqual(items.items, ['New Project…', 'Open…', 'Export As…'], 'missing value tozalanmadi');
    assert.ok(/AYNAN/.test(items.note), 'nomni aynan olish ogohlantirishi yo‘q');
    assert.strictEqual(seen[1].args[1], 'File', 'menyu nomi argv orqali ketmadi');
  } finally { quiet.osaArgs = real; }
});

// ---------- 4. OYNANI BOSHQARISH ----------

t('window_control noma’lum amalni bajarmaydi, kerakli o‘lchovsiz ishlamaydi', async () => {
  await assert.rejects(() => ui.windowControl({ action: 'tashla' }), /minimize/);
  await assert.rejects(() => ui.windowControl({ action: 'move' }), /x va y/);
  await assert.rejects(() => ui.windowControl({ action: 'resize', width: 100 }), /width va height/);
});

t('window_control natijani QAYTA O‘QIYDI (after) — yolg‘on "yig‘dim" bo‘lmaydi', async () => {
  const real = quiet.osaArgs;
  const bodies = [];
  quiet.osaArgs = async (body, args) => {
    bodies.push(body);
    if (body.includes('AXMinimized') && body.includes('position of w')) return 'true,0,0,0,0';
    return 'ok';
  };
  try {
    const r = await ui.windowControl({ app: 'Telegram', action: 'minimize' });
    assert.strictEqual(r.ok, true);
    assert.ok(r.after && r.after.minimized === true, 'holat qayta o‘qilmadi');
    assert.ok(bodies.some(b => /set value of attribute "AXMinimized"[^\n]*to true/.test(b)), 'yig‘ish buyrug‘i yo‘q');
  } finally { quiet.osaArgs = real; }
});

t('window_control tekshiruv o‘qilmasa ham yiqilmaydi (yig‘ilgan oyna)', async () => {
  const real = quiet.osaArgs;
  let n = 0;
  quiet.osaArgs = async () => { n++; if (n === 1) return 'ok'; throw new Error('oyna o‘qilmadi'); };
  try {
    const r = await ui.windowControl({ app: 'Finder', action: 'close' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.after, null);
  } finally { quiet.osaArgs = real; }
});

// ---------- 5. XABAR YUBORISH ----------

t('kontaktda topilmasa raqam O‘ZIDAN TO‘QILMAYDI', async () => {
  const real = quiet.osaArgs;
  quiet.osaArgs = async () => '';
  try {
    await assert.rejects(() => comm.findHandle({ name: 'Sanjar' }), /TO.QIMA/);
  } finally { quiet.osaArgs = real; }
});

t('raqam/email to‘g‘ridan-to‘g‘ri ishlatiladi, kontakt so‘ralmaydi', async () => {
  const real = quiet.osaArgs;
  let called = 0;
  quiet.osaArgs = async () => { called++; return ''; };
  try {
    const a = await comm.findHandle({ name: '+998 90 123 45 67' });
    const b = await comm.findHandle({ name: 'ali@example.com' });
    assert.strictEqual(called, 0, 'raqam uchun ham Kontaktlar so‘raldi');
    assert.ok(a.handle.includes('998') && b.handle === 'ali@example.com');
  } finally { quiet.osaArgs = real; }
});

t('message_send kontaktdan raqam topadi, matn argv orqali ketadi', async () => {
  const real = quiet.osaArgs, realLast = comm.lastSent;
  const calls = [];
  quiet.osaArgs = async (body, args) => {
    calls.push({ body, args });
    if (body.includes('Contacts')) return 'Sanjar Aliyev\t+998901112233\ttel';
    return 'ok';
  };
  try {
    const r = await comm.messageSend({ to: 'Sanjar', text: 'Salom — ertaga uchrashamiz' });
    assert.strictEqual(r.to, 'Sanjar Aliyev');
    assert.strictEqual(r.handle, '+998901112233');
    const send = calls[1];
    assert.ok(send.args.includes('Salom — ertaga uchrashamiz'), 'matn skript ICHIGA yozilgan — kodlash buziladi');
    assert.ok(!/Salom/.test(send.body), 'matn skript matnida turibdi');
  } finally { quiet.osaArgs = real; comm.lastSent = realLast; }
});

t('tasdiqlanmasa "ikkinchi marta yuborma" deb ogohlantiradi', async () => {
  const real = quiet.osaArgs;
  quiet.osaArgs = async (body) => (body.includes('Contacts') ? 'Ali\t+998900000000\ttel' : 'ok');
  try {
    const r = await comm.messageSend({ to: 'Ali', text: 'test' });
    assert.strictEqual(r.confirmed, false);   // chat.db bu konteynerda yo'q
    assert.ok(/IKKINCHI MARTA YUBORMA|Ikkinchi marta YUBORMA/.test(r.note), r.note);
  } finally { quiet.osaArgs = real; }
});

t('Automation ruxsati yo‘q bo‘lsa "yubordim" demaslikka majbur qiladi', async () => {
  const real = quiet.osaArgs;
  quiet.osaArgs = async (body) => {
    if (body.includes('Contacts')) return 'Ali\t+998900000000\ttel';
    throw new Error('Not allowed to send Apple events to Messages (-1743)');
  };
  try {
    await assert.rejects(() => comm.messageSend({ to: 'Ali', text: 'x' }), /Yubordim. DEMA|ruxsati yo/);
  } finally { quiet.osaArgs = real; }
});

// ---------- 6. POCHTA ----------

t('mail_search kesilgan xat va jami sonni HALOL ko‘rsatadi', async () => {
  const real = quiet.osaArgs;
  const long = 'x'.repeat(600);
  quiet.osaArgs = async () => `42\r` + [
    `Shartnoma\tali@b.uz\tMonday, 1 June 2026\tfalse\t${long}`,
    `Hisob\tbank@c.uz\tTuesday, 2 June 2026\ttrue\tqisqa matn`,
  ].join('\n');
  try {
    const r = await comm.mailSearch({ limit: 2 });
    assert.strictEqual(r.total, 42);
    assert.strictEqual(r.count, 2);
    assert.strictEqual(r.mails[0].truncated, true, 'kesilgani aytilmadi — model davomini to‘qiydi');
    assert.strictEqual(r.mails[0].unread, true);
    assert.strictEqual(r.mails[1].unread, false);
    assert.ok(/hammasi shu. DEMA/.test(r.note), r.note);
  } finally { quiet.osaArgs = real; }
});

t('mail_send qoralama va yuborishni ARALASHTIRMAYDI', async () => {
  const real = quiet.osaArgs;
  quiet.osaArgs = async (body, args) => (args[4] === 'yes' ? 'sent' : 'draft');
  try {
    const a = await comm.mailSend({ to: 'a@b.uz', subject: 'Salom', text: 'matn' });
    assert.strictEqual(a.sent, true);
    const b = await comm.mailSend({ to: 'a@b.uz', subject: 'Salom', text: 'matn', send: false });
    assert.strictEqual(b.sent, false);
    assert.ok(/YUBORILMADI/.test(b.note), b.note);
  } finally { quiet.osaArgs = real; }
});

t('pochta manzili yo‘q odamga xat "yuborilmaydi"', async () => {
  const real = quiet.osaArgs;
  quiet.osaArgs = async (body) => (body.includes('Contacts') ? 'Ali\t+998900000000\ttel' : 'sent');
  try {
    await assert.rejects(() => comm.mailSend({ to: 'Ali', text: 'x' }), /email topilmadi/);
  } finally { quiet.osaArgs = real; }
});

// ---------- 7. MUSIQA / VIDEO ----------

t('media_control noma’lum amalni bajarmaydi', async () => {
  await assert.rejects(() => media.mediaControl({ action: 'raqsga tush' }), /play, pause/);
});

t('"to‘xtat" — pauza, ovozni pasaytirish EMAS', () => {
  // Ovoz vositasi va pleyer vositasi aralashmasligi uchun ta'rifda ochiq yozilgan.
  const d = acts.BY_NAME.media_control.description;
  assert.ok(/set_volume/.test(d) && /BOSHQA ish/.test(d), 'ovoz bilan aralashtirish ogohlantirilmagan');
  assert.ok(intents.INTENTS.pause_media[0] === 'media_control', 'pauza niyati hali press_keys‘da');
  assert.ok(intents.INTENTS.play_music[0] === 'media_control');
  assert.ok(intents.INTENTS.next_track[0] === 'media_control');
});

t('pleyer AppleScript‘ga javob bermasa media TUGMASIGA o‘tadi', async () => {
  const realOsa = quiet.osaArgs, realKey = media.mediaKey;
  quiet.osaArgs = async (body) => {
    if (body.includes('System Events')) return 'Finder\nSpotify';
    throw new Error('Spotify javob bermadi');
  };
  let keyed = null;
  media.mediaKey = async (a) => { keyed = a; return { via: 'media tugmasi', verified: false }; };
  try {
    const r = await media.mediaControl({ action: 'next' });
    assert.strictEqual(keyed, 'next', 'zaxira yo‘l ishlamadi');
    assert.ok(/javob bermadi/.test(r.note || ''), 'sabab aytilmadi');
  } finally { quiet.osaArgs = realOsa; media.mediaKey = realKey; }
});

t('now_playing holatni O‘QIYDI, ekrandan taxmin qilmaydi', async () => {
  const real = quiet.osaArgs;
  quiet.osaArgs = async (body) => {
    if (body.includes('every process')) return 'Finder\nMusic';
    return 'playing\tYulduzlar\tSherali';
  };
  try {
    const r = await media.nowPlaying();
    assert.deepStrictEqual([r.app, r.title, r.artist, r.playing], ['Music', 'Yulduzlar', 'Sherali', true]);
  } finally { quiet.osaArgs = real; }
});

// ---------- 8. TIZIM KALITLARI VA QUVVAT ----------

t('system_toggle faqat ma’lum kalitlarni oladi', async () => {
  await assert.rejects(() => sys.systemToggle({ what: 'turbo' }), /wifi/);
  assert.deepStrictEqual(sys.TOGGLES, ['wifi', 'bluetooth', 'dnd', 'night_shift', 'caffeinate', 'airdrop']);
});

t('bajarilmagan kalit "qildim" demaydi (verified:false + sabab)', async () => {
  const r = await sys.systemToggle({ what: 'airdrop', on: true });
  assert.strictEqual(r.verified, false);
  assert.strictEqual(r.on, null);
  assert.ok(/BAJARILMADI/.test(r.note), r.note);
});

t('caffeinate yoqiladi va o‘chiriladi (holat haqiqiy)', async () => {
  const on = await sys.systemToggle({ what: 'caffeinate', on: true });
  // Linux konteynerda `caffeinate` yo'q — shunda ham YOLG'ON aytmaydi.
  assert.strictEqual(typeof on.on, 'boolean');
  assert.strictEqual(on.on, on.verified);
  const off = await sys.systemToggle({ what: 'caffeinate', on: false });
  assert.strictEqual(off.on, false);
});

t('power_action faqat ma’lum amallarni oladi va "buyruq berildi" deydi', async () => {
  await assert.rejects(() => sys.powerAction({ action: 'portlat' }), /restart/);
  assert.deepStrictEqual(sys.POWER, ['restart', 'shutdown', 'logout', 'sleep', 'screen_off']);
  const code = src('lib/mac-system.js');
  const fn = code.slice(code.indexOf('async function powerAction('), code.indexOf('// ---------- FAYL AMALLARI'));
  assert.ok(/buyruq berildi/.test(fn), '“bajarildi” yolg‘oniga yo‘l qolgan');
  assert.ok(!/halt|shutdown -h now|-9/.test(fn), 'majburiy o‘chirish — saqlanmagan ish yo‘qoladi');
});

t('restart/shutdown/empty_trash/zip niyatlari HAQIQIY vositaga ulangan', () => {
  assert.strictEqual(intents.INTENTS.restart_mac[0], 'power_action');
  assert.strictEqual(intents.INTENTS.shutdown_mac[0], 'power_action');
  assert.strictEqual(intents.INTENTS.empty_trash[0], 'empty_trash');
  assert.strictEqual(intents.INTENTS.zip_files[0], 'zip_path');
  assert.strictEqual(intents.INTENTS.toggle_wifi[0], 'system_toggle');
  assert.strictEqual(intents.INTENTS.toggle_bluetooth[0], 'system_toggle');
  assert.strictEqual(intents.INTENTS.minimize_window[0], 'window_control');
  assert.strictEqual(intents.INTENTS.close_window[0], 'window_control');
  assert.strictEqual(intents.INTENTS.fullscreen[0], 'window_control');
  assert.strictEqual(intents.INTENTS.send_email[0], 'mail_send');
});

// ---------- 9. FAYL AMALLARI SANDBOX ICHIDA ----------

t('arxiv/nusxa ruxsat etilgan ildizdan tashqariga chiqmaydi', async () => {
  const ctx = { writeRoots: () => [path.join(process.env.HOME || '/root', 'Desktop')] };
  await assert.rejects(() => acts.impl.copy_path({ source: '/etc/hosts', target: '/etc/hosts2' }, ctx));
  await assert.rejects(() => acts.impl.zip_path({ source: '/etc', out: '/etc/x.zip' }, ctx));
});

// ---------- 10. SAFARI (brauzer faqat Chrome uchun edi) ----------

t('bundle id xaritasi har brauzer uchun BOSHQA (eski xato qaytmasin)', () => {
  const ids = Object.values(web.BUNDLES);
  assert.strictEqual(new Set(ids).size, ids.length, 'ikki brauzer bir xil bundle id oldi');
  assert.strictEqual(web.BUNDLES.Safari, 'com.apple.Safari');
  assert.strictEqual(web.BUNDLES['Brave Browser'], 'com.brave.Browser');
  // Eski kod: `name === 'Google Chrome' ? 'com.google.Chrome' : 'com.google.Chrome'`
  const code = src('lib/mac-browser.js');
  assert.ok(!/\? 'com\.google\.Chrome' : 'com\.google\.Chrome'/.test(code), 'buzuq tarmoq qaytib kirgan');
});

t('Safari o‘z lug‘ati bilan boshqariladi (current tab, do JavaScript, name)', () => {
  const code = src('lib/mac-browser.js');
  assert.ok(/do JavaScript \(item 2 of argv\) in current tab/.test(code), 'Safari’da JS bajarilmaydi');
  assert.ok(/isSafari\(app\) \? 'name' : 'title'/.test(code), 'Safari varaq nomi o‘qilmaydi');
  assert.ok(/set current tab of win to tb/.test(code), 'Safari’da varaqqa o‘tilmaydi');
  assert.ok(/'current tab of window 1' : 'active tab of window 1'/.test(code), 'manzil Safari’da o‘qilmaydi');
});

// ---------- 11. GAPSIZ ----------

t('kirish so‘zi, jarayon, sabab va taklif javobdan olib tashlanadi', () => {
  assert.strictEqual(understand.trimTalk('Albatta, Telegramni ochdim.'), 'Telegramni ochdim.');
  assert.strictEqual(understand.trimTalk('Avval Telegramni ochaman, keyin qidiraman. Telegram ochildi.'), 'Telegram ochildi.');
  assert.strictEqual(understand.trimTalk('Yubordim. Yana nimadir kerakmi?'), 'Yubordim.');
  assert.strictEqual(understand.trimTalk('Chunki ruxsat yo‘q edi. Hozir ishladi.'), 'Hozir ishladi.');
  assert.strictEqual(understand.trimTalk('Xo‘p. Ovozni 40 ga qo‘ydim.'), 'Ovozni 40 ga qo‘ydim.');
});

t('egasi SO‘RAGAN ma’lumot kesilmaydi', () => {
  const msgs = 'Oxirgi 3 xabar: Sanjar — salom; Ali — keldim; Dilshod — ok.';
  assert.strictEqual(understand.trimTalk(msgs), msgs);
  const list = 'Desktop’da 4 fayl bor:\n- reels.mp4\n- hisob.xlsx\n- qoida.txt\n- rasm.png';
  assert.strictEqual(understand.trimTalk(list), list);
  // Tushuntirish SO'RALGAN bo'lsa tegilmaydi.
  const why = 'Chunki Telegram accessibility daraxtini bermaydi.';
  assert.strictEqual(understand.trimTalk(why, { keep: true }), why);
});

t('trimTalk javobni hech qachon BO‘SH qoldirmaydi', () => {
  for (const s of ['Albatta.', 'Yana nimadir kerakmi?', 'Siz o‘zingiz bosishingiz mumkin.', '']) {
    const out = understand.trimTalk(s);
    assert.strictEqual(typeof out, 'string');
    if (s) assert.ok(out.length > 0, `bo‘sh qoldi: ${s}`);
  }
});

t('GAPSIZ qoidasi promptda ham bor va javob yo‘lida qo‘llanadi', () => {
  const m = src('main.js');
  assert.ok(/GAPSIZ ISHLA/.test(m), 'prompt bo‘limi yo‘q');
  assert.ok(/JARAYONNI AYTIB BERMA/.test(m));
  assert.ok(/MACBOOK TO‘LIQ SENING QO‘LINGDA/.test(m), 'yangi vositalar promptda tanishtirilmagan');
  // Uchta javob yo'li: Jarvis sikli, oddiy suhbat, zaxira dvigatel.
  assert.ok((m.match(/understand\.trimTalk\(/g) || []).length >= 3, 'trimTalk hamma javob yo‘liga ulanmagan');
});

// ---------- 12. ULANISH: vosita, yorliq, xavf, qo'lsiz rejim ----------

const NEW_TOOLS = ['drag', 'wait_for', 'menu_list', 'window_control', 'message_send', 'mail_search',
  'mail_send', 'media_control', 'now_playing', 'system_toggle', 'power_action', 'zip_path',
  'unzip_path', 'copy_path', 'quick_look', 'empty_trash', 'eject_disk'];

t('17 yangi vosita ro‘yxatda, ijrosi va yorlig‘i bilan', () => {
  const label = src('renderer/app.js');
  for (const n of NEW_TOOLS) {
    assert.ok(acts.BY_NAME[n], `TOOLS da yo‘q: ${n}`);
    assert.ok(typeof acts.impl[n] === 'function', `impl yo‘q: ${n}`);
    assert.ok(new RegExp(`\\b${n}:\\s*'`).test(label), `TOOL_LABEL da yo‘q: ${n}`);
  }
  // 1.20.0: +close_tab, +ai_chat_task, +ai_chat_read
  assert.strictEqual(acts.TOOLS.length, 193, 'vosita soni o‘zgargan — CLAUDE.md ni ham yangila');  // 1.29.0: 188 → 190; 1.50.0: +sheet_fill, telegram_write → 192
});

t('tashqariga ketadigan va qaytarilmaydigan ishlar tasdiq so‘raydi', () => {
  for (const n of ['message_send', 'mail_send', 'power_action', 'empty_trash']) {
    assert.ok(acts.isDanger(n), `tasdiqsiz bajariladi: ${n}`);
    assert.ok(acts.describe(n, { to: 'Ali', text: 'x', action: 'restart' }).length > 10, `describe yo‘q: ${n}`);
  }
  for (const n of ['drag', 'wait_for', 'menu_list', 'window_control', 'media_control', 'system_toggle']) {
    assert.ok(!acts.isDanger(n), `keraksiz tasdiq: ${n}`);
  }
});

t('qo‘lsiz rejimda ekranga tegadigan yangi ish surilаdi, o‘qish esa ishlaydi', () => {
  assert.ok(hf.needsScreen('drag'), 'tortish mashinada bajarilyapti');
  assert.ok(hf.needsScreen('window_control'));
  assert.ok(!hf.needsScreen('wait_for'), 'kutish bloklangan — mashinada foydali');
  assert.ok(!hf.needsScreen('menu_list'), 'menyuni O‘QISH bloklangan');
  assert.ok(!hf.needsScreen('media_control'), 'musiqa mashinada eng kerakli ish');
  assert.ok(!hf.needsScreen('message_send'), 'ovozli tasdiq bilan yuborilsa bo‘ladi');
});

runAll().then(() => {
  console.log(`${pass} ok, ${fail} fail`);
  process.exit(fail ? 1 : 0);
});
