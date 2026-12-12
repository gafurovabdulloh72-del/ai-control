// Matn buzilishi va takror ish — ikki xil "mayda xato" sinfi.
//
// 1. KODLASH. osascript skript matnini tizim tiliga qarab eski Mac kodlashi deb o'qishi
//    mumkin: egasining ssenariysida "–" belgisi "вАУ" bo'lib ketgan. Shuning uchun
//    FOYDALANUVCHI MATNI (xabar, fayl yo'li, tugma nomi, menyu nomi, JS kodi, manzil)
//    hech qachon skriptning ICHIGA yozilmaydi — `on run argv` orqali beriladi.
//    Bu test shu qoidani kodda qo'riqlaydi: naqsh qaytib kirsa, qadoq yig'ilmaydi.
// 2. TAKROR. Bitta eslatma/xabar ikki marta chiqib ketmasligi kerak.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); console.log('  ok   ' + name); pass++; }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + e.message); fail++; }
}

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const claude = require('../lib/claude');

console.log('\nMatn kodlashi: foydalanuvchi matni skript ichiga yozilmaydi');

// Skript ichiga qo'yilgan `"${...}"` — aynan shu naqsh matnni buzadi. Dastur NOMI
// (esc(app)) istisno: u ASCII va AppleScript `tell application` uchun kerak.
const SOURCE_VAR = /"\$\{(?!esc\(app\)|esc\(await browserApp\(\)\)|esc\(name\))[^}]*\}"/g;

t('mac-browser: manzil, qidiruv so‘zi va JS kodi argv orqali', () => {
  const src = read('lib/mac-browser.js');
  assert.ok(/osaArgs/.test(src), 'osaArgs yordamchisi yo‘q');
  assert.ok(/execute javascript \(item 2 of argv\)/.test(src), 'JS kodi hali skript ichida');
  // 1.27.0: manzil avval `set u to (item 2 of argv)` bilan olinadi (varaq qayta ishlatish
  // uchun), keyin {URL:u} — baribir argv orqali, skript ichiga yozilmaydi.
  assert.ok(/set u to \(item 2 of argv\)/.test(src) && /\{URL:u\}/.test(src),
    'yangi varaq manzili hali skript ichida (argv orqali emas)');
  assert.ok(/set URL of active tab of window 1 to \(item 2 of argv\)/.test(src), 'manzil hali skript ichida');
  assert.ok(/set needle to \(item 2 of argv\)/.test(src), 'varaq qidiruvi hali skript ichida');
  assert.ok(!/execute javascript "\$\{esc\(code\)\}"/.test(src), 'eski JS yo‘li qolib ketgan');
});

t('mac-ui: tugma nomi va menyu nomlari argv orqali', () => {
  const src = read('lib/mac-ui.js');
  assert.ok(/set want to item 2 of argv/.test(src), 'tugma nomi hali skript ichida');
  assert.ok(/const A = \(i\) =>/.test(src), 'menyu nomlari argv’ga bog‘lanmagan');
  assert.ok(/quiet\.osaArgs\(body, \[app, \.\.\.parts\]/.test(src), 'menyu nomlari argv bilan berilmayapti');
  assert.ok(!/every UI element of front window whose name is "\$\{/.test(src), 'eski tugma yo‘li qolib ketgan');
  assert.ok(!/menu bar item "\$\{esc\(parts/.test(src), 'eski menyu yo‘li qolib ketgan');
});

t('mac-actions: fayl yo‘li va dastur nomi argv orqali', () => {
  const src = read('lib/mac-actions.js');
  assert.ok(/delete POSIX file \(item 1 of argv\)/.test(src), 'o‘chiriladigan fayl yo‘li hali skript ichida');
  assert.ok(/tell application \(item 1 of argv\) to quit/.test(src), 'quit hali skript ichida');
  assert.ok(!/delete POSIX file "\$\{/.test(src), 'eski o‘chirish yo‘li qolib ketgan');
});

t('qidiruv so‘zlari argv orqali (eslatma, kontakt)', () => {
  const src = read('lib/mac-actions.js');
  assert.ok(/notes whose \$\{pred\}/.test(src), 'eslatma qidiruvi hali skript ichida');
  assert.ok(/mk\('name contains q'\)/.test(src), 'sarlavha bo‘yicha qidiruv yo‘q');
  assert.ok(/mk\('plaintext contains q'\)/.test(src), 'matn bo‘yicha qidiruv yo‘q');
  assert.ok(/people whose name contains q/.test(src), 'kontakt qidiruvi hali skript ichida');
  assert.ok(!/contains "\$\{q\}"/.test(src), 'eski qidiruv yo‘li qolib ketgan');
});

t('keystroke matni hech qayerda skript ichida emas', () => {
  for (const f of ['lib/mac-ui.js', 'lib/mac-actions.js', 'lib/mac-browser.js', 'lib/mac-system.js']) {
    assert.ok(!/keystroke "\$\{/.test(read(f)), f + ': keystroke matni skript ichida');
  }
});

t('eslatma/kalendar matni qo‘shtirnoqlarini yo‘qotmaydi', () => {
  const src = read('lib/mac-actions.js');
  assert.ok(!/replace\(\/"\/g, ''\)/.test(src), 'matndan qo‘shtirnoq o‘chirilyapti');
});

t('jim yiqilgan tugma egasiga aytiladi', () => {
  const src = read('renderer/app.js');
  const m = src.match(/unhandledrejection[\s\S]{0,900}/);
  assert.ok(m, 'unhandledrejection ishlovchisi yo\u2018q');
  assert.ok(/toast\('Bajarilmadi: '/.test(m[0]), 'xato egasiga ko\u2018rsatilmaydi');
  assert.ok(/abort\|cancel\|bekor/.test(m[0]), 'ataylab to\u2018xtatilgan ish ham xato deb ko\u2018rsatilyapti');
  assert.ok(/lastFail/.test(m[0]), 'bitta xato uchun bitta xabar chegarasi yo\u2018q');
});

t('o‘rnatuvchi matni UTF-8 deb e’lon qilinadi', () => {
  const src = read('build/mkpkg-update.py');
  assert.ok(/<meta charset="utf-8">/.test(src), 'o‘rnatuvchi HTML‘ida charset yo‘q — “o‘ng” buzilib chiqadi');
  assert.ok(/CONCLUSION\.encode\('utf-8'\)/.test(src), 'xulosa sahifasi aniq UTF-8 emas');
  assert.ok(/welcome\.encode\('utf-8'\)/.test(src), 'xush kelibsiz sahifasi aniq UTF-8 emas');
});

console.log('\nTakror: bir ish ikki marta qilinmaydi');

t('onceOnly to‘g‘ri tanlaydi', () => {
  assert.equal(claude.onceOnly('note_add', { text: 'x' }), true);
  assert.equal(claude.onceOnly('reminder_add', { text: 'x' }), true);
  assert.equal(claude.onceOnly('calendar_add', { title: 'x' }), true);
  assert.equal(claude.onceOnly('type_text', { text: 'ha' }), false, 'qisqa matn bloklanmasin');
  assert.equal(claude.onceOnly('type_text', { text: 'a'.repeat(40) }), true);
  assert.equal(claude.onceOnly('click', { element: 'Yuborish' }), false, 'bosish takrorlanishi mumkin');
  assert.equal(claude.onceOnly('see_screen', {}), false);
});

t('bir xil eslatma ikkinchi marta qo‘shilmaydi', () => {
  const g = new claude.LoopGuard();
  const args = { text: 'Soat 5 da qo‘ng‘iroq qil' };
  assert.equal(g.before('reminder_add', args), null, 'birinchi marta o‘tishi kerak');
  g.after('reminder_add', args, { ok: true, result: { added: 1 } });
  const blocked = g.before('reminder_add', args);
  assert.ok(blocked && /allaqachon bajarildi/.test(blocked.message), 'ikkinchi marta bloklanmadi');
  assert.equal(g.stop, false, 'takror ishni butunlay to‘xtatmasligi kerak');
});

t('boshqa argument bilan o‘tadi', () => {
  const g = new claude.LoopGuard();
  g.after('reminder_add', { text: 'A' }, { ok: true, result: {} });
  assert.equal(g.before('reminder_add', { text: 'B' }), null, 'boshqa matn bloklanib qoldi');
});

t('xato bergan ish qayta urinishga ochiq qoladi', () => {
  const g = new claude.LoopGuard();
  const args = { text: 'uzun matn ' + 'x'.repeat(40) };
  g.after('type_text', args, { ok: false, error: 'topilmadi' });
  assert.equal(g.before('type_text', args), null, 'muvaffaqiyatsiz urinish bloklanmasligi kerak');
});

t('bosish va ko‘rish takrorlanaveradi', () => {
  const g = new claude.LoopGuard();
  const args = { element: 'Yuborish', app: 'Telegram' };
  g.after('click', args, { ok: true, result: { ok: true } });
  assert.equal(g.before('click', args), null, 'bosish bloklanib qoldi');
});


console.log('\nWi-Fi: ulangan turib “ulanmagan” demaydi');

const sys = require('../lib/mac-system');

t('Wi-Fi qurilmasi har Mac‘da en0 emas', () => {
  assert.equal(sys.parseWifiDevice('Hardware Port: Ethernet\nDevice: en5\n\nHardware Port: Wi-Fi\nDevice: en0\n'), 'en0');
  assert.equal(sys.parseWifiDevice('Hardware Port: Wi-Fi\nDevice: en1\n'), 'en1');
  assert.equal(sys.parseWifiDevice('Hardware Port: Ethernet\nDevice: en5\n'), null, 'yo‘q bo‘lsa null');
});

t('ulanish IP va faol qatlamdan aniqlanadi (SSID‘dan emas)', () => {
  const on = sys.parseLink('en0: flags=8863 mtu 1500\n\tinet 192.168.1.42 netmask 0xffffff00\n\tstatus: active');
  assert.equal(on.connected, true);
  assert.equal(on.ip, '192.168.1.42');
  assert.equal(sys.parseLink('en0: flags=8863\n\tstatus: inactive').connected, false);
  assert.equal(sys.parseLink('en0: flags=8863\n\tstatus: active').connected, false, 'IP yo‘q — hali ulanmagan');
});

t('SSID yopiq bo‘lsa ham nom o‘qilmagani ulanmagan degani emas', () => {
  assert.deepEqual(sys.parseWifi('You are not associated with an AirPort network.'), { connected: false, name: null });
  assert.deepEqual(sys.parseWifi('Current Wi-Fi Network: Buxoro-Home'), { connected: true, name: 'Buxoro-Home' });
  const src = read('lib/mac-system.js');
  assert.ok(/parseLink\(await run\('ifconfig'/.test(src), 'holat hali faqat SSID‘ga bog‘liq');
  assert.ok(/“Wi-Fi ulanmagan” DEMA/.test(src), 'modelga izoh berilmagan');
  assert.ok(!/'-getairportnetwork', 'en0'/.test(src), 'en0 hali qotib qolgan');
});

console.log('\nJavob grammatikasi');

const understand = require('../lib/understand');

t('majhul nisbat + 1-shaxs tuzatiladi', () => {
  assert.equal(understand.fixReply('Saqlandim.'), 'Saqladim.');
  assert.equal(understand.fixReply('Telegramga yuborildim'), 'Telegramga yubordim');
  assert.equal(understand.fixReply('Ikkita eslatma qo‘shildim.'), 'Ikkita eslatma qo‘shdim.');
  assert.equal(understand.fixReply('Faylni o‘chirildim'), 'Faylni o‘chirdim');
});

t('to‘g‘ri shakllarga tegilmaydi', () => {
  for (const ok of ['Fayl saqlandi.', 'Xabar yuborildi.', 'Saqladim.', 'Hujjat ochildi.', 'Eslatma qo‘shildi.']) {
    assert.equal(understand.fixReply(ok), ok, ok + ' o‘zgarib ketdi');
  }
});

t('javob yo‘lida qo‘llanadi', () => {
  const m = read('main.js');
  assert.ok((m.match(/understand\.fixReply\(/g) || []).length >= 3, 'hamma javob yo‘lida emas');
});


console.log('\nQurilma holati: raqamlar to‘g‘ri bo‘lsin');

t('disk foizi tizim jildidan emas, ma’lumot jildidan', () => {
  const d = sys.parseDisk('Filesystem 1024-blocks      Used Available Capacity  Mounted on\n' +
    '/dev/disk3s5  971350180 807011200 163300000    84%  /System/Volumes/Data');
  assert.equal(d.usedPercent, 83, 'foiz noto‘g‘ri');
  assert.ok(d.freeGB > 160 && d.freeGB < 170, 'bo‘sh joy noto‘g‘ri: ' + d.freeGB);
  assert.ok(d.usedGB > 800, 'ishlatilgan joy noto‘g‘ri: ' + d.usedGB);
  const src = read('lib/mac-system.js');
  assert.ok(/System\/Volumes\/Data/.test(src), 'hali `/` dan o‘qiyapti — foiz yolg‘on chiqadi');
});

t('to‘la batareya “zaryadlanmayapti” deb aytilmaydi', () => {
  const full = sys.parseBattery("Now drawing from 'AC Power'\n -InternalBattery-0\t100%; AC attached; not charging present: true");
  assert.equal(full.percent, 100);
  assert.equal(full.plugged, true);
  assert.equal(full.state, 'not_charging');
  assert.ok(/TO‘LA/.test(full.note || ''), 'to‘la batareya uchun izoh yo‘q');
  const dis = sys.parseBattery("Now drawing from 'Battery Power'\n -InternalBattery-0\t64%; discharging; 3:12 remaining present: true");
  assert.equal(dis.state, 'discharging');
  assert.equal(dis.plugged, false);
  assert.equal(dis.remaining, '3:12');
  assert.equal(dis.note, undefined, 'batareyada ishlayotganda izoh kerak emas');
  const ch = sys.parseBattery("Now drawing from 'AC Power'\n -InternalBattery-0\t43%; charging; 1:05 remaining present: true");
  assert.equal(ch.charging, true);
});

t('xotira (RAM) qaytariladi — disk bilan almashmaydi', () => {
  const m = sys.parseMemory('Mach Virtual Memory Statistics: (page size of 16384 bytes)\n' +
    'Pages free: 100000.\nPages active: 400000.\nPages inactive: 200000.\n' +
    'Pages wired down: 150000.\nPages occupied by compressor: 50000.', 17179869184);
  assert.equal(m.totalGB, 17.2);
  assert.ok(m.usedGB > 9 && m.usedGB < 11, 'ishlatilgan xotira noto‘g‘ri: ' + m.usedGB);
  assert.equal(m.pressure, 'past');
  assert.equal(sys.parseMemory('x', 0), null, 'hajm yo‘q bo‘lsa null');
  assert.ok(/job\('memory'/.test(read('lib/mac-system.js')), 'holатga xotira qo‘shilmagan'.replace('а','a'));
  assert.ok(/XOTIRA\/RAM/.test(read('lib/mac-actions.js')), 'vosita ta’rifida xotira yo‘q');
});

t('ochiq dasturlar ro‘yxati yopishib ketmaydi', () => {
  const src = read('lib/mac-actions.js');
  assert.ok(/text item delimiters to linefeed/.test(src), 'ro‘yxat ajratuvchisi qo‘yilmagan');
  assert.ok(!/\(outList as string\)/.test(src), 'eski yopishtiruvchi koersiya qolib ketgan');
});

t('ekran ruxsati bor turib “yo‘q” deyilmaydi', () => {
  const src = read('lib/permissions.js');
  assert.ok(!/granted: false,\s*\n\s*detail: 'Ekrandan hech narsa/.test(src), 'matn topilmasa hamon ruxsat yo‘q deyilyapti');
  assert.ok(/ekranda matn bo‘lmasligi mumkin/.test(src), 'yangi izoh yo‘q');
});

t('yorqinlik: natija tekshiriladi, tekshirilmasa yashirilmaydi', () => {
  const src = read('lib/mac-system.js');
  assert.ok(/DisplayServicesSetBrightness/.test(src), 'tizim funksiyasi ishlatilmayapti');
  assert.ok(/DisplayServicesGetBrightness/.test(src), 'natija qayta o‘qilmayapti');
  assert.ok(/verified: false/.test(src), 'tekshirilmagan holat belgilanmagan');
});

t('uptime o‘qiladigan ko‘rinishda', () => {
  const u = sys.parseUptime(' 19:07  up 2 days,  3:11, 2 users, load averages: 1.95 2.10 2.30');
  assert.equal(u.days, 2);
  assert.equal(u.hours, 3);
  assert.equal(u.load1, 1.95);
});

// ---------- 1.15.4: vaqt, bufer, dasturlar ro'yxati ----------
const acts = require('../lib/mac-actions');
const mindex = require('../lib/mac-index');

t('vaqt mintaqadan mustaqil o‘qiladi', () => {
  const w = acts.parseWhen('2026-12-11 09:00');
  assert.deepEqual(w, { y: 2026, mo: 12, d: 11, hh: 9, mi: 0 });
  assert.deepEqual(acts.parseWhen('2026-12-11T21:30'), { y: 2026, mo: 12, d: 11, hh: 21, mi: 30 });
  // Egasining Mac'i "GB" mintaqasida: 11.12.2026 — 11-dekabr, 12-noyabr emas.
  assert.deepEqual(acts.parseWhen('11.12.2026 9:00'), { y: 2026, mo: 12, d: 11, hh: 9, mi: 0 });
  // Modelning amerikacha ko'rinishi ham tushunilishi kerak.
  const us = acts.parseWhen('Friday, December 11, 2026 at 9:00:00 AM');
  assert.equal(us.mo, 12); assert.equal(us.d, 11); assert.equal(us.hh, 9);
});

t('tushunarsiz vaqt jim o‘tmaydi', () => {
  assert.equal(acts.parseWhen('ertaga'), null);
  assert.equal(acts.parseWhen('2026-13-01'), null);
  assert.equal(acts.parseWhen('2026-12-11 25:00'), null);
  assert.equal(acts.parseWhen(''), null);
});

t('eslatma sanasi skript MATNIGA yopishtirilmaydi', () => {
  const src = read('lib/mac-actions.js');
  assert.ok(!/remind me date:\(date w\)/.test(src), 'date "..." mintaqaga qarab o‘qiladi');
  assert.ok(/set year of .* to \(item/.test(src), 'sana raqamlar bilan qurilmayapti');
});

t('bo‘sh bufer to‘qima matnga aylanmaydi', () => {
  const src = read('lib/mac-actions.js');
  assert.ok(/empty: true/.test(src), 'bo‘sh holat belgilanmagan');
  assert.ok(/to‘qima/.test(src), 'modelga ogohlantirish yo‘q');
});

t('nusxa olish qayta o‘qib tekshiriladi', () => {
  const src = read('lib/mac-actions.js');
  assert.ok(/copied: false/.test(src), 'nusxa olinmagan holat yo‘q');
  assert.ok(/pbpaste'\]\)\);/.test(src) || /await run\('pbpaste'/.test(src), 'qayta o‘qish yo‘q');
});

t('papka ichidagi dasturlar ham topiladi', () => {
  // /Applications/Adobe Premiere Pro 2026/Adobe Premiere Pro 2026.app
  assert.ok(mindex.APP_ROOTS.includes('/Applications/Utilities'), 'Utilities qaralmayapti');
  const src = read('lib/mac-index.js');
  assert.ok(/bir qavat ichiga qaraymiz/.test(src), 'ichki papkalar o‘qilmayapti');
  const apps = mindex.listApps();
  assert.ok(Array.isArray(apps), 'ro‘yxat massiv emas');
});

t('o‘chirilgan fayl "topildi" deb aytilmaydi', () => {
  const index = {
    builtAt: new Date().toISOString(),
    files: [
      { p: path.join(root, 'package.json'), n: 'package.json', k: 'code', s: 1, m: Date.now() },
      { p: path.join(root, 'yo-q-fayl-12345.json'), n: 'yo-q-fayl-12345.json', k: 'code', s: 1, m: Date.now() },
    ],
  };
  const rows = mindex.search(index, 'json', { limit: 10 });
  assert.equal(rows.length, 1, 'mavjud bo‘lmagan yo‘l ham qaytdi');
  assert.ok(rows[0].path.endsWith('package.json'));
});

t('eskirgan indeks yoshi bilinadi', () => {
  const old = { builtAt: new Date(Date.now() - 10 * 86400000).toISOString(), files: [] };
  assert.ok(mindex.indexAgeDays(old) > 9.9, 'yosh hisoblanmadi');
  assert.equal(mindex.indexAgeDays({}), null);
});

t('ovoz o‘chiq bo‘lsa daraja qo‘yish yetmaydi', () => {
  const src = read('lib/mac-system.js');
  assert.ok(/const unmute = mute !== true && v > 0/.test(src), 'ovoz yoqilmayapti');
  assert.ok(/output muted of \(get volume settings\)/.test(src), 'natija tekshirilmayapti');
});

t('qulflash: haqiqiy qulf, aks holda ochiq aytiladi', () => {
  const src = read('lib/mac-system.js');
  assert.ok(/command down, control down/.test(src), '⌃⌘Q ishlatilmayapti');
  assert.ok(/locked: false/.test(src), 'qulflanmagan holat yo‘q');
  assert.ok(!/locked: true, note: 'Ekran o‘chirildi/.test(src), 'eski yolg‘on javob qolib ketgan');
});

t('joylanmagan oyna "joyladim" bo‘lib ketmaydi', () => {
  const src = read('lib/mac-system.js');
  assert.ok(/r\.failed = failed/.test(src), 'yiqilganlar alohida ajratilmagan');
  assert.ok(!/done\.push\(`\$\{list\[i\]\} \(xato/.test(src), 'xato hamon arranged ichida');
});

// ---------- 1.15.5: kalendar, eslatmalar, fayl va ro'yxat sonlari ----------

t('kalendar oynasi bugun yarim kechadan boshlanadi', () => {
  const src = read('lib/mac-actions.js');
  assert.ok(/set hours of dayStart to 0/.test(src), 'oyna hamon current date dan');
  assert.ok(!/set startDate to current date\n\s*set endDate/.test(src), 'eski oyna qolib ketgan');
  assert.ok(/greater than or equal to dayStart/.test(src), 'boshlangan tadbir tushib qolyapti');
});

t('kalendar vaqti mintaqaga bog‘liq satr emas', () => {
  const src = read('lib/mac-actions.js');
  assert.ok(!/\(\(start date of e\) as string\)/.test(src), 'vaqt hamon `as string`');
  assert.ok(/year of sd as string/.test(src), 'raqamli sana qurilmayapti');
  assert.ok(/whole day event of e/.test(src), 'kun bo‘yi tadbir belgilanmayapti');
});

t('eslatmalar muddati bilan keladi', () => {
  const src = read('lib/mac-actions.js');
  assert.ok(/due date of r/.test(src), 'muddat o‘qilmayapti');
  assert.ok(/total: all/.test(src), 'jami soni aytilmayapti');
});

t('eslatma matnidan parcha ham qaytadi', () => {
  const src = read('lib/mac-actions.js');
  assert.ok(/plaintext of n/.test(src), 'eslatma matni o‘qilmayapti');
  assert.ok(/<<<R>>>/.test(src), 'qator ajratuvchisi linefeed bo‘lib qolgan');
  assert.ok(/TO‘QIMA/.test(src), 'to‘qishga qarshi ogohlantirish yo‘q');
});

t('xabar matni attributedBody dan ham o‘qiladi', () => {
  const src = read('lib/mac-actions.js');
  assert.ok(/CAST\(m\.attributedBody AS TEXT\)/.test(src), 'attributedBody qidirilmayapti');
  const B = Buffer;
  const blob = B.concat([
    B.from('streamtyped'), B.from([0x81, 0xe8, 0x03]),
    B.from('NSMutableAttributedString'), B.from([0x00, 0x84]),
    B.from('NSString'), B.from([0x01, 0x94, 0x84, 0x01, 0x2b, 0x1b]),
    B.from('Salom aka, bugun uchrashamizmi?'), B.from([0x86]),
  ]);
  assert.equal(acts.abText(blob.toString('hex')), 'Salom aka, bugun uchrashamizmi?');
  assert.equal(acts.abText(''), '');
  assert.equal(acts.abText('zzzz'), '');
});

t('ikkilik fayl "matn" deb o‘qilmaydi', () => {
  const B = Buffer;
  assert.equal(acts.binaryKind('a.txt', B.from('salom')), null);
  assert.equal(acts.binaryKind('b.pdf', B.from('%PDF-1.7')), 'PDF');
  assert.equal(acts.binaryKind('d.png', B.from([0x89, 0x50, 0x4e, 0x47])), 'PNG rasm');
  assert.equal(acts.binaryKind('e.jpg', B.from([0xff, 0xd8, 0xff, 0xe0])), 'JPEG rasm');
  assert.equal(acts.binaryKind('f.bin', B.from([1, 2, 0, 3])), 'ikkilik fayl');
  assert.ok(/docx/.test(acts.binaryKind('c.docx', B.from([0x50, 0x4b, 0x03, 0x04]))));
});

t('UTF-16 va BOM to‘g‘ri o‘qiladi', () => {
  const B = Buffer;
  assert.equal(acts.decodeText(B.concat([B.from([0xff, 0xfe]), B.from('salom', 'utf16le')])), 'salom');
  assert.equal(acts.decodeText(B.concat([B.from([0xef, 0xbb, 0xbf]), B.from('salom')])), 'salom');
});

t('kesilgan ro‘yxat soni yolg‘on aytilmaydi', () => {
  const a = read('lib/mac-actions.js');
  assert.ok(/total: all\.length/.test(a), 'papkada jami soni yo‘q');
  assert.ok(/total: apps\.length/.test(a), 'dasturlar jami soni yo‘q');
  const sy = read('lib/mac-system.js');
  assert.ok(/total: items\.length, shortcuts/.test(sy), 'qisqartmalar jami soni yo‘q');
  assert.ok(!/count: items\.length, shortcuts: items\.slice/.test(sy), 'eski yolg‘on son qolgan');
  const ad = read('lib/mac-adobe.js');
  assert.ok(/total: list\.length/.test(ad), 'Adobe buyruqlari jami soni yo‘q');
});

t('o‘chirilgan loyiha papkasi ro‘yxatda qolmaydi', () => {
  const src = read('lib/mac-actions.js');
  assert.ok(/isDirectory\(\); \} catch \(_\) \{ return false; \}/.test(src), 'loyiha yo‘li tekshirilmayapti');
});

t('tegilgan vaqt bilinmasa 0 deb aytilmaydi', () => {
  const q = read('lib/mac-quiet.js');
  assert.ok(/if \(!all\.length\) return null;/.test(q), 'bilmaslik hamon 0');
  assert.ok(/unknown: true/.test(q), 'unknown belgisi yo‘q');
  assert.ok(/Math\.min\(\.\.\.all\)/.test(q), 'qurilmalar bo‘yicha eng kichik olinmayapti');
  const a = read('lib/mac-actions.js');
  assert.ok(/raqam AYTMA/.test(a), 'modelga ogohlantirish yo‘q');
});

console.log(`\n${pass} ok, ${fail} fail`);
process.exit(fail ? 1 : 0);
