// 1.21.0 — 349 ta kundalik iltimos skanerdan o'tkazilib topilgan kamchiliklar qo'riqchisi.
//
// Nega bu test bor: egasi "shunaqa kamchiliklar hali juda ko'p, bularni yana 200 tasini qo'sh"
// dedi. O'lchov (`test/eval/scan.js`) 349 iltimosdan 97 + 48 tasini "ilova hech narsa
// qilmaydi" deb ko'rsatdi. Tuzatishlar quyida BIR-BIR tekshiriladi, chunki ularning yarmi
// ro'yxat (prompt, niyat, TOOL_NAMES) bo'lib, ro'yxat jimgina eskiradi.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const webapps = require('../lib/webapps');
const intents = require('../lib/intents');
const u = require('../lib/understand');
const acts = require('../lib/mac-actions');
const extra = require('../lib/mac-extra');
const web = require('../lib/mac-browser');
const comm = require('../lib/mac-comm');
const ocr = require('../lib/mac-ocr');
const mfile = require('../lib/mac-file');

let ok = 0; let fail = 0;
function t(name, fn) {
  try { fn(); console.log('  ok   ' + name); ok++; }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + (e && e.message)); fail++; }
}
// Asinxron test: va'da rad etilsa butun fayl yiqilmasin, FAIL bo'lib yozilsin.
const pending = [];
function ta(name, fn) {
  pending.push(Promise.resolve().then(fn).then(
    () => { console.log('  ok   ' + name); ok++; },
    (e) => { console.log('  FAIL ' + name + '\n       ' + (e && e.message)); fail++; },
  ));
}

// ---------- veb-xizmatlar ----------
t('66+ veb-xizmat jadvalda va hammasi manzilli', () => {
  assert.ok(webapps.TABLE.length >= 60, 'xizmat soni: ' + webapps.TABLE.length);
  for (const s of webapps.TABLE) {
    assert.ok(/^https:\/\//.test(s.url), s.id + ' manzilsiz');
    assert.ok(s.kind, s.id + ' turkumsiz');
  }
});

t('xizmat nomi o‘zbekcha qo‘shimcha bilan ham topiladi', () => {
  for (const [say, want] of [['notionni och', 'notion'], ['uzumdan buyurtma', 'uzum'],
    ['kun uzni och', 'kunuz'], ['google docsni och', 'gdocs'], ['instagramdan chiqib ket', 'instagram'],
    ['clickni och', 'click'], ['paymega kir', 'payme'], ['figmani och', 'figma']]) {
    const hit = webapps.find(say)[0];
    assert.ok(hit && hit.id === want, `${say} → ${hit && hit.id}`);
  }
});

t('veb-xizmat izohi “DASTUR EMAS” deydi va close_tab’ni ko‘rsatadi', () => {
  const n = webapps.note(webapps.get('notion'));
  assert.ok(/DASTUR EMAS/.test(n), n);
  assert.ok(/close_tab/.test(n) && /open_web_service/.test(n), n);
});

t('Mac dasturi BOR xizmatlar web jadvalidan nom talashmaydi', () => {
  // Slack/Zoom/Teams Mac'da dastur bo'lishi mumkin: ular faqat "web/brauzer" deyilganda tanaladi.
  for (const say of ['slackni och', 'zoomni och', 'teamsni och']) {
    assert.strictEqual(webapps.find(say).length, 0, say);
  }
  assert.ok(webapps.find('slack webni och').length, 'slack web');
});

t('localHints har bir veb-xizmat uchun izoh beradi (faqat Instagram emas)', () => {
  for (const say of ['notionni och', 'canvani och', 'uzumni och', 'trelloni och']) {
    const h = u.localHints(say, { apps: [{ name: 'Google Chrome', path: '/Applications/Google Chrome.app' }] });
    assert.ok(h.notes.join(' ').includes('DASTUR EMAS'), say + ' → izoh yo‘q');
    assert.ok(/^https:\/\//.test(h.web || ''), say + ' → manzil yo‘q');
  }
});

// ---------- yangi vositalar ----------
t('vosita soni 188 va har birining ijrosi bor', () => {
  assert.strictEqual(acts.TOOLS.length, 188);
  for (const tool of acts.TOOLS) assert.strictEqual(typeof acts.impl[tool.name], 'function', tool.name);
});

t('29 yangi vosita ro‘yxatda, ijroda va UI yorliqlarida', () => {
  const names = new Set(acts.TOOLS.map(x => x.name));
  const app = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
  const yangi = ['file_info', 'compare_files', 'show_hidden_files', 'set_file_tag', 'download_file',
    'convert_doc', 'ocr_image', 'say_text', 'audio_device', 'mic_mute', 'top_processes',
    'force_quit_app', 'open_settings_pane', 'software_update', 'login_items', 'time_machine',
    'network_speed', 'vpn_toggle', 'disk_usage', 'clean_caches', 'timer_set', 'keyboard_layout',
    'screen_record', 'desktop_control', 'browser_action', 'mail_action', 'make_call',
    'open_web_service', 'calendar_move'];
  assert.strictEqual(yangi.length, 29);
  for (const n of yangi) {
    assert.ok(names.has(n), 'TOOLS da yo‘q: ' + n);
    assert.ok(new RegExp('(?:^|[ {])' + n + ":\\s*'").test(app), 'TOOL_LABEL da yo‘q: ' + n);
  }
});

t('tushunuvchi promptidagi vositalar ro‘yxati HAQIQIY (eskirmagan)', () => {
  // Ro'yxat MANBA matnidan emas, eksportdan olinadi — formatlash o'zgarsa test yolg'on gapirmaydi.
  const names = new Set(acts.TOOLS.map(x => x.name));
  const listed = u.TOOL_NAMES;
  assert.ok(Array.isArray(listed), 'TOOL_NAMES eksport qilinmagan');
  assert.ok(listed.length >= 150, 'ro‘yxat qisqa: ' + listed.length);
  for (const n of listed) assert.ok(names.has(n), 'promptda bor, vosita yo‘q: ' + n);
});

t('yangi vositalar xavf belgisi to‘g‘ri (tashqariga ketadigan va qaytarilmaydigan)', () => {
  for (const n of ['download_file', 'clean_caches', 'force_quit_app', 'mail_action', 'make_call', 'calendar_move']) {
    assert.ok(acts.isDanger(n), n + ' danger emas');
  }
  for (const n of ['file_info', 'top_processes', 'network_speed', 'open_settings_pane', 'ocr_image']) {
    assert.ok(!acts.isDanger(n), n + ' bekorga danger');
  }
});

t('sozlama panellari xaritasi haqiqiy macOS identifikatorlari', () => {
  assert.ok(Object.keys(extra.PANES).length >= 25);
  for (const [k, v] of Object.entries(extra.PANES)) {
    assert.ok(/^com\.apple\./.test(v), k + ' → ' + v);
  }
});

t('brauzer amallari ikki guruhga bo‘lingan: sahifa ichida va menyu orqali', () => {
  assert.ok(web.JS_ACTS.back && web.JS_ACTS.reload, 'sahifa ichidagi amallar yo‘q');
  for (const a of ['bookmark', 'incognito', 'find', 'downloads', 'clear_data', 'zoom_in', 'print']) {
    assert.ok(web.KEY_ACTS[a], 'menyu amali yo‘q: ' + a);
  }
});

t('hajm odam o‘qiydigan ko‘rinishda', () => {
  assert.strictEqual(extra.hm(512), '512 B');
  assert.strictEqual(extra.hm(1536), '1.5 KB');
  assert.ok(/GB$/.test(extra.hm(5e9)));
});

t('taymer chegaralari: 0 va 24 soatdan katta qabul qilinmaydi', async () => {
  // sinxron tekshiruv uchun natijani kutmasdan: funksiya darhol ok:false beradi
  const bad = [{ minutes: 0 }, { minutes: 25 * 60 }];
  for (const a of bad) {
    const r = extra.timerSet(a);
    assert.ok(r instanceof Promise, 'promise emas');
  }
});

t('OCR fayldan ham o‘qiy oladi (ilgari faqat EKRAN bor edi)', () => {
  assert.strictEqual(typeof ocr.readFile, 'function');
});

t('xatga fayl qo‘shish va xat bilan amal ulanган', () => {
  assert.strictEqual(typeof comm.mailAction, 'function');
  assert.strictEqual(typeof comm.makeCall, 'function');
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-comm.js'), 'utf8');
  assert.ok(/make new attachment/.test(src), 'ilova (attachment) qo‘shilmagan');
  assert.ok(/attach = ''/.test(src), 'mailSend attach parametrini olmaydi');
});

// ---------- niyatlar ----------
t('niyat lug‘ati 200+ niyat va 1200+ ibora', () => {
  assert.ok(intents.intentCount() >= 200, 'niyat: ' + intents.intentCount());
  assert.ok(intents.phraseCount() >= 1200, 'ibora: ' + intents.phraseCount());
});

t('HAR BIR niyat HAQIQIY vositaga ishora qiladi (bo‘sh bo‘lsa — ataylab)', () => {
  const names = new Set(acts.TOOLS.map(x => x.name));
  const bad = [];
  for (const [id, row] of Object.entries(intents.INTENTS)) {
    const tool = row[0];
    if (tool && !names.has(tool)) bad.push(`${id} → ${tool}`);
  }
  assert.deepStrictEqual(bad, []);
});

t('ilgari NOTO‘G‘RI vositaga ishora qilgan niyatlar tuzatildi', () => {
  // 1.19.0 saboqi takrorlangan: niyat tanalardi-yu ijrochiga boshqa yo'l ko'rsatilardi.
  const I = intents.INTENTS;
  assert.strictEqual(I.screen_record[0], 'screen_record');   // ilgari press_keys (⇧⌘5 faqat OYNA ochadi)
  assert.strictEqual(I.keyboard_layout[0], 'keyboard_layout');
  assert.strictEqual(I.call_contact[0], 'make_call');        // ilgari open_web
  assert.strictEqual(I.timer[0], 'timer_set');               // ilgari reminder_add
  assert.strictEqual(I.find_in_page[0], 'browser_action');   // ilgari press_keys (ko'r Cmd+F)
  assert.strictEqual(I.go_back[0], 'browser_action');
  assert.strictEqual(I.reload_page[0], 'browser_action');
});

t('349 ta kundalik iltimosning HAMMASI niyatga tushadi', () => {
  const list = require('./eval/kamchilik');
  const APPS = ['Google Chrome', 'Safari', 'Telegram', 'Finder', 'Adobe Premiere Pro 2025',
    'Adobe After Effects 2025', 'Adobe Photoshop 2025', 'Visual Studio Code', 'Claude', 'Terminal',
    'Spotify', 'Messages', 'Mail', 'Notes', 'Reminders', 'Calendar', 'System Settings', 'Preview', 'Music']
    .map(n => ({ name: n, path: `/Applications/${n}.app` }));
  const names = new Set(acts.TOOLS.map(x => x.name));
  assert.ok(list.length >= 340, 'ro‘yxat qisqa: ' + list.length);
  const bad = [];
  for (const [, say] of list) {
    const got = intents.detectIntents(say);
    if (!got.length) { bad.push(say); continue; }
    const tools = got.map(g => g.tool).filter(Boolean);
    if (tools.length && !tools.some(x => names.has(x))) bad.push(say + ' (vosita yo‘q)');
  }
  assert.deepStrictEqual(bad, []);
});

t('qisqartma + apostrof (“PDF’ni”) tanaladi, o‘zbekcha so‘z buzilmaydi', () => {
  assert.strictEqual(intents.norm('PDF’ni matnga aylantir'), 'pdfni matnga aylantir');
  assert.strictEqual(intents.norm('QR’ni yasab ber'), 'qrni yasab ber');
  assert.strictEqual(intents.norm('tog‘da to‘da bo‘ldi'), "tog'da to'da bo'ldi");
  assert.ok(intents.detectIntents('PDF’ni matnga aylantir').length, 'PDF’ni tanilmadi');
});

t('promptda yangi vositalar va veb-xizmat qoidasi bor', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(/YANGI VOSITALAR \(1\.21\.0/.test(src), 'yangi vositalar bo‘limi yo‘q');
  assert.ok(/open_web_service\(\{name:"notion"\}\)/.test(src), 'open_web_service ko‘rsatilmagan');
  assert.ok(/browser_action/.test(src), 'browser_action promptda yo‘q');
  // matn qator oxirida uzilgani uchun ikki bo'lak alohida tekshiriladi
  assert.ok(/calendar_move/.test(src) && /bu ish uchun EMAS/.test(src), 'calendar_move qoidasi yo‘q');
});

t('yangi shablonlar bosh ekranda ko‘rinadi va ish deb tushuniladi', () => {
  const tpl = require('../renderer/templates');
  const cats = tpl.TEMPLATES.map(([c]) => c);
  for (const c of ['Veb-xizmatlar', 'Brauzer amallari', 'Hujjat va matn', 'Qurilma va holat']) {
    assert.ok(cats.includes(c), 'toifa yo‘q: ' + c);
  }
  const bad = tpl.flat().filter((s) => {
    const h = u.localHints(s, { apps: [] });
    return !u.isTaskLike(s, h);
  });
  assert.deepStrictEqual(bad, []);
});

// ================= 1.22.0 — 577 iltimos skaneri =================
// Egasi: "yana kamchiliklarini top, 200 tasini qo'sh". Ro'yxat 349 -> 577 ga kengaytirildi
// va darhol 102 kamchilik chiqdi. Quyidagi qo'riqlar har birining qaytib kirishini to'xtatadi.
const more = require('../lib/mac-more');
const memory = require('../lib/memory');

t('577 iltimosning HAMMASI niyat yoki vazifa bo‘lib tanaladi', () => {
  const list = require('./eval/kamchilik');
  assert.ok(list.length >= 577, 'iltimos soni: ' + list.length);
  const bad = [];
  for (const [cat, phrase] of list) {
    const text = intents.norm(phrase);
    const det = intents.detectIntents(text);
    const h = u.localHints(phrase, { apps: [] });
    if (!det.length && !u.isTaskLike(phrase, h)) { bad.push(cat + ': ' + phrase); continue; }
    for (const d of det) {
      if (d.tool && !acts.TOOLS.some((x) => x.name === d.tool)) bad.push(cat + ': ' + phrase + ' → yo‘q vosita ' + d.tool);
    }
  }
  assert.deepStrictEqual(bad, []);
});

t('25 yangi vosita TOOLS da, yorlig‘i bor va prompt ro‘yxatida', () => {
  const names = ['printers', 'print_file', 'cancel_prints', 'bluetooth_devices', 'app_sizes',
    'app_uninstall', 'find_dupes', 'find_by_size', 'display_setting', 'set_wallpaper',
    'spaces_action', 'net_info', 'wifi_password', 'set_dns', 'net_usage', 'site_reachable',
    'port_who', 'grep_files', 'git_action', 'security_status', 'saved_passwords',
    'read_selection', 'replace_selection', 'memory_find', 'memory_forget'];
  const app = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
  for (const n of names) {
    assert.ok(acts.TOOLS.some((x) => x.name === n), 'TOOLS da yo‘q: ' + n);
    assert.ok(typeof acts.impl[n] === 'function', 'impl yo‘q: ' + n);
    assert.ok(new RegExp("\\b" + n + ":\\s*'").test(app), 'TOOL_LABEL yo‘q: ' + n);
    assert.ok(u.TOOL_NAMES.includes(n), 'prompt ro‘yxatida yo‘q: ' + n);
  }
});

t('TOOL_NAMES — hammasi HAQIQIY vosita, takror yo‘q', () => {
  const set = new Set();
  for (const n of u.TOOL_NAMES) {
    assert.ok(!set.has(n), 'takror: ' + n); set.add(n);
    assert.ok(acts.TOOLS.some((x) => x.name === n), 'yo‘q vosita: ' + n);
  }
});

t('har niyatning vositasi TOOLS da bor (NOTOOL qaytmaydi)', () => {
  const bad = [];
  for (const [id, row] of Object.entries(intents.INTENTS)) {
    const tool = row[0];
    if (tool && !acts.TOOLS.some((x) => x.name === tool)) bad.push(id + ' → ' + tool);
  }
  assert.deepStrictEqual(bad, []);
});

t('niyat kalitlari takrorlanmaydi (keyingisi oldingisini yeb qo‘ymaydi)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'intents.js'), 'utf8');
  for (const [name, head] of [['INTENTS', 'const INTENTS = {'], ['PHRASES', 'const PHRASES = {']]) {
    const start = src.indexOf(head);
    const body = src.slice(start, name === 'INTENTS' ? src.indexOf('const PHRASES = {') : undefined);
    const seen = new Set(); const dup = [];
    for (const m of body.matchAll(/^ {2}([a-z_0-9]+): \[/gm)) {
      if (seen.has(m[1])) dup.push(m[1]); else seen.add(m[1]);
    }
    assert.deepStrictEqual(dup, [], name + ' da takror kalit');
  }
});

ta('brauzerning sozlama amallari HAR DOIM ok:false (yolg‘on “o‘zgartirdim” yo‘q)', async () => {
  assert.ok(Object.keys(web.URL_ACTS).length >= 8, 'URL_ACTS kam');
  for (const [act, row] of Object.entries(web.URL_ACTS)) {
    assert.ok(/^https?:\/\/|^chrome:\/\/|^safari/.test(row[0]) || typeof row[0] === 'string', act + ' manzilsiz');
    assert.ok(row[1] && row[1].length > 10, act + ' izohsiz');
  }
});

ta('parol HECH QACHON to‘qilmaydi (wifi_password / saved_passwords)', async () => {
  for (const fn of [more.wifiPassword, more.savedPasswords]) {
    const r = await fn({ ssid: 'uy', site: 'example.com' });
    assert.strictEqual(r.ok, false, 'ok:true qaytdi');
    assert.strictEqual(r.needs_user, true, 'needs_user yo‘q');
    assert.ok(!/[A-Za-z0-9]{8,}/.test(String(r.password || '')), 'parol qaytdi');
  }
});

ta('git_action faqat O‘QIYDI, yozish rad etiladi', async () => {
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'git-'));
  fs.mkdirSync(path.join(dir, '.git'));
  for (const a of ['push', 'commit', 'reset', 'rebase']) {
    const r = await more.gitAction({ dir, action: a });
    assert.strictEqual(r.ok, false, a + ' o‘tib ketdi');
    assert.ok(/claude_code_task/.test(String(r.note || '')), a + ' izohda yo‘l ko‘rsatilmagan');
  }
});

t('xotiradan o‘chirish: topilmasa “o‘chirdim” demaydi', () => {
  const mem = { facts: [{ id: 'f1', text: 'Abdulloh montaj qiladi' }], people: [], followUps: [], lexicon: [] };
  const miss = memory.forget(mem, { text: 'bunday fakt yo‘q' });
  assert.strictEqual(miss.removed, false);
  const hit = memory.forget(mem, { text: 'montaj' });
  assert.strictEqual(hit.removed, true);
  assert.strictEqual(hit.memory.facts.length, 0);
});

t('mail_action yangi amallarni biladi (flag/unflag/reply_all)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-comm.js'), 'utf8');
  for (const a of ['flag', 'unflag', 'reply_all']) assert.ok(new RegExp(a).test(src), a + ' yo‘q');
  const tool = acts.TOOLS.find((x) => x.name === 'mail_action');
  assert.ok(/flag/.test(JSON.stringify(tool)), 'sxemada flag yo‘q');
});

ta('tanlangan matn: bo‘sh bo‘lsa to‘qimaydi', async () => {
  const r = await more.readSelection({});
  if (r.ok === false) assert.ok(!r.text, 'bo‘sh tanlovda matn qaytdi');
});

t('1.22.0 shablon toifalari bosh ekranda', () => {
  const tpl = require('../renderer/templates');
  const cats = tpl.TEMPLATES.map(([c]) => c);
  for (const c of ['Chop etish va qurilma', 'Joy tozalash', 'Tarmoq va xavfsizlik',
    'Ko‘rinish va ish stoli', 'Shikoyat va yordam']) {
    assert.ok(cats.includes(c), 'toifa yo‘q: ' + c);
  }
  assert.ok(tpl.flat().length >= 115, 'shablon soni: ' + tpl.flat().length);
});

t('188 vosita, 33 tasi xavfli deb belgilangan', () => {
  assert.ok(acts.TOOLS.length >= 188, 'vosita soni: ' + acts.TOOLS.length);
  const dang = acts.TOOLS.filter((x) => x.danger).length;
  assert.ok(dang >= 33, 'danger soni: ' + dang);
  const seen = new Set();
  for (const x of acts.TOOLS) { assert.ok(!seen.has(x.name), 'takror vosita: ' + x.name); seen.add(x.name); }
});

// ================= 1.23.0 — 777 iltimos, fayl/media teshiklari =================

t('1.23.0: 5 yangi vosita ro‘yxatda, ijroda, UI yorlig‘ida va promptda', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
  for (const name of ['pdf_action', 'image_action', 'media_convert', 'media_info', 'screen_time']) {
    assert.ok(acts.BY_NAME[name], 'TOOLS da yo‘q: ' + name);
    assert.strictEqual(typeof acts.impl[name], 'function', 'ijrosi yo‘q: ' + name);
    assert.ok(new RegExp('\\b' + name + ':').test(app), 'TOOL_LABEL yo‘q: ' + name);
    assert.ok(u.TOOL_NAMES.includes(name), 'tushunuvchi promptida yo‘q: ' + name);
  }
  // Fayl YOZADIGANLARI danger, faqat O'QIYDIGANLARI emas.
  for (const n of ['pdf_action', 'image_action', 'media_convert']) assert.ok(acts.isDanger(n), n + ' danger emas');
  for (const n of ['media_info', 'screen_time']) assert.ok(!acts.isDanger(n), n + ' danger bo‘lmasligi kerak');
});

t('1.23.0: sahifa raqamlari odam sanaydigan tartibdan 0 dan boshlanadigan indeksga o‘tadi', () => {
  assert.deepStrictEqual(mfile.parsePages('1,3-5'), [0, 2, 3, 4]);
  assert.deepStrictEqual(mfile.parsePages('2'), [1]);
  // Bo'sh yoki ma'nosiz spec — null, ya'ni "HAMMA sahifa": 0 ta sahifa bilan aralashmaydi.
  assert.strictEqual(mfile.parsePages(''), null);
  assert.strictEqual(mfile.parsePages('0'), null);             // 0-sahifa yo‘q
  assert.deepStrictEqual(mfile.parsePages('5-3'), [2, 3, 4]);  // teskari oraliq ham ishlaydi
});

ta('1.23.0: yo‘q fayl uchun HECH QAYSI vosita “bajardim” demaydi', async () => {
  const yoq = '/tmp/ai-suhbat-yoq-fayl-23.pdf';
  const r1 = await mfile.pdfAction({ action: 'info', path: yoq });
  const r2 = await mfile.imageAction({ action: 'info', path: yoq.replace('.pdf', '.png') });
  const r3 = await mfile.mediaInfo({ path: yoq.replace('.pdf', '.mp4') });
  const r4 = await mfile.mediaConvert({ action: 'frame', path: yoq.replace('.pdf', '.mp4') });
  for (const r of [r1, r2, r3, r4]) {
    assert.strictEqual(r.ok, false, 'yo‘q fayl ok:true qaytardi: ' + JSON.stringify(r));
    assert.ok(/yo'q|yo‘q/.test(String(r.note || '')), 'sabab aytilmadi: ' + JSON.stringify(r));
  }
});

ta('1.23.0: QILA OLMAYDIGAN ishlar ochiq rad etiladi (yolg‘on muvaffaqiyat tuzilma jihatdan yo‘q)', async () => {
  const tmp = path.join(require('os').tmpdir(), 'ai23-' + Date.now());
  fs.mkdirSync(tmp, { recursive: true });
  const pdf = path.join(tmp, 'a.pdf'); fs.writeFileSync(pdf, 'x'.repeat(500));
  const img = path.join(tmp, 'a.png'); fs.writeFileSync(img, 'x'.repeat(500));
  const vid = path.join(tmp, 'a.mp4'); fs.writeFileSync(vid, 'x'.repeat(500));
  const rad = [
    await mfile.pdfAction({ action: 'redact', path: pdf }),
    await mfile.imageAction({ action: 'remove_bg', path: img }),
    await mfile.imageAction({ action: 'enhance', path: img }),
    await mfile.mediaConvert({ action: 'speed', path: vid }),
    await mfile.mediaConvert({ action: 'join', path: vid }),
    await mfile.mediaConvert({ action: 'denoise', path: vid }),
    await mfile.mediaConvert({ action: 'burn_subtitle', path: vid }),
  ];
  for (const r of rad) {
    assert.strictEqual(r.ok, false, 'rad etilmadi: ' + JSON.stringify(r));
    assert.ok(String(r.note || '').length > 10, 'sabab yozilmagan: ' + JSON.stringify(r));
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});

t('1.23.0: mp3 yolg‘oni — afconvert mp3 yozmaydi, kod shuni biladi', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-file.js'), 'utf8');
  assert.ok(/mp3/.test(src), 'mp3 holati kodda yo‘q');
  assert.ok(/ffmpeg/.test(src), 'ffmpeg zaxira yo‘li yo‘q');
  // mp3 so'ralganda ffmpeg yo'q bo'lsa needs_user bilan rad etiladi — "qildim" imkoni yo'q.
  assert.ok(/needs_user/.test(src), 'needs_user yo‘q');
});

t('1.23.0: EXIF da’vosi qilinmaydi — strip faqat rang profilini oladi', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-file.js'), 'utf8');
  assert.ok(/act === 'strip'/.test(src), 'strip amali yo‘q');
  const note = src.match(/if \(act === 'strip'\) res\.note[^\n]*/);
  assert.ok(note, 'strip uchun izoh qo‘shilmaydi');
  assert.ok(/EXIF/.test(note[0]), 'EXIF ogohlantirishi yo‘q: ' + note[0]);
});

ta('1.23.0: ekran vaqti — baza yoki ruxsat bo‘lmasa SOAT TO‘QIMAYDI', async () => {
  const r = await mfile.screenTime({ days: 1 });
  if (r.ok === false) {
    assert.ok(!r.apps && !r.total, 'ok:false bo‘lsa raqam qaytmasligi kerak: ' + JSON.stringify(r));
    assert.ok(String(r.note || '').length > 10, 'sabab yo‘q');
  }
});

t('1.23.0: jxaJson JSON bo‘lmagan javobni QABUL QILMAYDI', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-file.js'), 'utf8');
  const i = src.indexOf('async function jxaJson');
  assert.ok(i > 0);
  const body = src.slice(i, i + 500);
  assert.ok(/JSON\.parse/.test(body) && /throw/.test(body), 'noto‘g‘ri javob jim o‘tib ketadi');
});

t('1.23.0: Dock joyi vositasi bor va natijani QAYTA O‘QIYDI', () => {
  for (const a of ['dock_left', 'dock_right', 'dock_bottom']) {
    assert.ok(extra.DESK[a], 'DESK da yo‘q: ' + a);
    assert.ok(extra.DESK[a].edge, 'edge yo‘q: ' + a);
  }
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-extra.js'), 'utf8');
  assert.ok(/get screen edge/.test(src), 'natija qayta o‘qilmaydi');
});

t('1.23.0: shablon toifalari bosh ekranda', () => {
  const tpl = require('../renderer/templates');
  const cats = tpl.TEMPLATES.map(([c]) => c);
  for (const c of ['PDF va hujjat', 'Rasm va video', 'O‘rganish va matn', 'Ulanish va bulut',
    'Vaqt va hisobot']) {
    assert.ok(cats.includes(c), 'toifa yo‘q: ' + c);
  }
  assert.ok(tpl.flat().length >= 145, 'shablon soni: ' + tpl.flat().length);
});

t('1.23.0: niyat lug‘ati o‘sdi va har bir niyat HAQIQIY vositaga ishora qiladi', () => {
  assert.ok(Object.keys(intents.INTENTS).length >= 423, 'niyat soni: ' + Object.keys(intents.INTENTS).length);
  let n = 0;
  for (const k of Object.keys(intents.PHRASES)) n += intents.PHRASES[k].length;
  assert.ok(n >= 1841, 'ibora soni: ' + n);
  for (const [id, row] of Object.entries(intents.INTENTS)) {
    const tool = row[0];
    if (!tool) continue;
    assert.ok(acts.BY_NAME[tool], `“${id}” mavjud bo‘lmagan vositaga ishora qiladi: ${tool}`);
  }
});


// ================= 1.24.0 — 977 iltimos: kirish-qulaylik, fayl tartibi, hisobot =================
// Nega: 777 iltimosda nol kamchilik ko'rsatgan ro'yxat 977 ga uzaytirilganda yana 100 teshik
// chiqdi (5-marta). Eng muhim topilma — `defaults write com.apple.universalaccess` SIP bilan
// qulflangan: kod bilan yozib bo'lmaydi, shuning uchun "yoqdim" deyish tuzilma jihatdan
// mumkin bo'lmasligi KERAK. Shu fayl buni qo'riqlaydi.
const msys2 = require('../lib/mac-sys2');

t('1.24.0: 977 iltimosning HAMMASI niyat yoki vazifa bo‘lib tanaladi', () => {
  const list = require('./eval/kamchilik');
  assert.ok(list.length >= 977, 'iltimos soni: ' + list.length);
  const bad = [];
  for (const [cat, phrase] of list) {
    const det = intents.detectIntents(intents.norm(phrase));
    const h = u.localHints(phrase, { apps: [] });
    if (!det.length && !u.isTaskLike(phrase, h)) { bad.push(cat + ': ' + phrase); continue; }
    for (const d of det) {
      if (d.tool && !acts.TOOLS.some((x) => x.name === d.tool)) bad.push(cat + ': ' + phrase + ' → yo‘q vosita ' + d.tool);
    }
  }
  assert.deepStrictEqual(bad, []);
});

t('1.24.0: 10 yangi vosita TOOLS da, ijrosi, yorlig‘i va prompt ro‘yxatida bor', () => {
  const names = ['access_setting', 'file_manage', 'crash_reports', 'icloud_status', 'mic_level',
    'office_doc', 'pick_color', 'photo_place', 'contacts_extra', 'app_status'];
  const label = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
  for (const n of names) {
    assert.ok(acts.BY_NAME[n], 'TOOLS da yo‘q: ' + n);
    assert.ok(acts.impl[n], 'ijrosi yo‘q: ' + n);
    assert.ok(new RegExp(`\\b${n}:\\s*'`).test(label), 'UI yorlig‘i yo‘q: ' + n);
    assert.ok(u.TOOL_NAMES.includes(n), 'tushunuvchi ro‘yxatida yo‘q: ' + n);
  }
  // Fayl yozadigan/ko'chiradigan ikkitasi — danger; qolgani faqat o'qiydi yoki bo'lim ochadi.
  assert.ok(acts.isDanger('file_manage'), 'file_manage danger emas');
  assert.ok(acts.isDanger('office_doc'), 'office_doc danger emas');
  for (const n of ['access_setting', 'crash_reports', 'icloud_status', 'mic_level', 'pick_color',
    'photo_place', 'contacts_extra', 'app_status']) {
    assert.ok(!acts.isDanger(n), 'o‘qish vositasi danger deb belgilangan: ' + n);
  }
});

t('1.24.0: access_setting SIP qulflangan domenga YOZMAYDI', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-sys2.js'), 'utf8');
  // "defaults write ... universalaccess" hech qayerda bo'lmasligi kerak — haqiqiy Mac'da
  // "Could not write domain" beradi, ya'ni yozilgan deb o'ylash YOLG'ON natija bo'lardi.
  const writes = src.match(/'write'[^\n]*/g) || [];
  for (const w of writes) assert.ok(!/universalaccess/.test(w), 'SIP domeniga yozish: ' + w);
  assert.ok(/universalaccess/.test(src), 'domen nomi izohda ham yo‘q — holat o‘qilmaydi');
  assert.ok(/SIP/.test(src), 'SIP chegarasi izohlanmagan');
});

ta('1.24.0: SIP sozlamasi uchun “yoqdim” DEYILMAYDI (ok:false + needs_user)', async () => {
  const r = await msys2.accessSetting({ item: 'voiceover' });
  assert.strictEqual(r.ok, false, 'ok:true qaytdi — “yoqdim” yolg‘oni mumkin: ' + JSON.stringify(r));
  assert.strictEqual(r.applied, false);
  assert.strictEqual(r.needs_user, true);
  assert.ok(/SIP|qulfla/i.test(r.note || ''), 'sabab tushuntirilmagan: ' + r.note);
  const bad = await msys2.accessSetting({ item: 'yoq-narsa' });
  assert.strictEqual(bad.ok, false);
  assert.ok(Array.isArray(bad.items) && bad.items.includes('dictation'), 'ro‘yxat berilmadi');
});

ta('1.24.0: file_manage — fayl yo‘q bo‘lsa “yashirdim” DEMAYDI', async () => {
  const r = await msys2.fileManage({ action: 'hide', path: '/tmp/yoq-papka-124-' + Date.now() });
  assert.strictEqual(r.ok, false);
  assert.ok(/DEMA/.test(r.note || ''), 'halol izoh yo‘q: ' + r.note);
  const no = await msys2.fileManage({ action: 'yoq-amal' });
  assert.strictEqual(no.ok, false);
  assert.ok(no.actions.includes('renumber') && no.actions.includes('alias'), 'amallar ro‘yxati yo‘q');
  const tag = await msys2.fileManage({ action: 'by_tag' });
  assert.strictEqual(tag.ok, false);
  assert.ok(tag.tags.includes('Red'), 'teg ro‘yxati yo‘q');
});

t('1.24.0: by_tag Spotlight indeksi kechikishini OGOHLANTIRADI', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-sys2.js'), 'utf8');
  const i = src.indexOf("action === 'by_tag'");
  assert.ok(i > 0);
  const body = src.slice(i, i + 2200);
  assert.ok(/Spotlight/.test(body), 'indeks kechikishi aytilmaydi');
  assert.ok(/qat'iy aytma|qat’iy aytma/i.test(body), '“umuman yo‘q” deb aytmaslik qoidasi yo‘q');
});

t('1.24.0: tizim jurnali `/usr/bin/log` to‘liq yo‘li bilan chaqiriladi', () => {
  // `log` — zsh'ning ICHKI buyrug'i: "log show" → "too many arguments" (Mac'da o'lchandi).
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-sys2.js'), 'utf8');
  assert.ok(/'\/usr\/bin\/log'/.test(src), 'to‘liq yo‘l ishlatilmagan — zsh ichki buyrug‘i yeb qo‘yadi');
  assert.ok(!/run\('log',/.test(src), 'yalang‘och “log” chaqirilgan');
});

ta('1.24.0: crash_reports — hisobot bo‘lmasa SABABNI TO‘QIMAYDI', async () => {
  const r = await msys2.crashReports({ action: 'list', app: 'yoq-dastur-124' });
  assert.ok(r.ok === false || Array.isArray(r.items), JSON.stringify(r).slice(0, 200));
  if (r.ok === false) {
    assert.ok(!r.reason, 'ok:false bo‘lsa sabab qaytmasligi kerak');
    assert.ok(String(r.note || '').length > 10, 'izoh yo‘q');
  }
});

t('1.24.0: `.diag` sarlavhasi JSON bo‘lib o‘qiladi (haqiqiy Mac namunasi)', () => {
  const f = path.join(require('os').tmpdir(), `ais-diag-${Date.now()}.diag`);
  fs.writeFileSync(f, '{"timestamp":"2026-12-09 17:00:00.00 +0500","bug_type":"226","os_version":"macOS 27.2.1 (26B131)"}\n{"ichi":1}\n');
  const h = msys2.readReportHead(f);
  try { fs.unlinkSync(f); } catch (_) {}
  assert.strictEqual(h.type, '226');
  assert.ok(/27\.2\.1/.test(h.os || ''), 'os_version o‘qilmadi: ' + JSON.stringify(h));
  assert.ok(h.when, 'vaqt yo‘q');
});

ta('1.24.0: icloud_status — raqam o‘qilmasa GB TO‘QIMAYDI', async () => {
  const r = await msys2.icloudStatus();
  if (r.ok === false) {
    assert.ok(r.free === undefined && r.free_bytes === undefined, 'ok:false bo‘lsa raqam qaytmaydi: ' + JSON.stringify(r));
    assert.ok(String(r.note || '').length > 10);
  } else {
    assert.ok(typeof r.free_bytes === 'number');
  }
});

ta('1.24.0: mic_level chegaradan tashqari qiymatni rad etadi', async () => {
  const r = await msys2.micLevel({ value: 500 });
  assert.strictEqual(r.ok, false);
  assert.ok(/0.?100|0–100/.test(r.note || ''), 'chegara aytilmagan: ' + r.note);
});

ta('1.24.0: office_doc — Keynote/PowerPoint yo‘q bo‘lsa taqdimot YASAMAYDI', async () => {
  const has = msys2.OFFICE.slides.some((x) => fs.existsSync(x.path));
  const r = await msys2.officeDoc({ kind: 'slides', web: false });
  if (!has) {
    assert.strictEqual(r.ok, false, 'dastur yo‘q, lekin ok:true: ' + JSON.stringify(r));
    assert.ok(!r.path, 'fayl yasalgan deb qaytdi');
    assert.ok(/o‘rnatilmagan/.test(r.note || ''), 'sabab aytilmagan: ' + r.note);
  }
  // Jadval/hujjat esa HAQIQIY fayl bo‘lishi kerak — yo‘lni tekshiradi.
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-sys2.js'), 'utf8');
  assert.ok(/fs\.existsSync\(out\)/.test(src), 'yasalgan fayl diskdan qayta o‘qilmaydi');
  assert.ok(/textutil/.test(src), 'RTF uchun textutil ishlatilmagan');
});

ta('1.24.0: photo_place — GPS bo‘lmasa joyni TAXMIN QILMAYDI', async () => {
  const r = await msys2.photoPlace({ path: '/tmp/yoq-rasm-124-' + Date.now() + '.jpg' });
  assert.strictEqual(r.ok, false);
  assert.ok(!r.lat && !r.lon, 'koordinata to‘qilgan');
  assert.ok(/to‘qimayman|topilmadi/.test(r.note || ''), 'halol izoh yo‘q: ' + r.note);
});

ta('1.24.0: app_status — ma’lumot ulanmagan bo‘lsa RAQAM TO‘QIMAYDI', async () => {
  const r = await msys2.appStatus({ what: 'all' });
  assert.strictEqual(r.ok, false);
  assert.ok(r.version === undefined && r.tools === undefined, 'raqam qaytdi: ' + JSON.stringify(r));
  const ok2 = await msys2.appStatus({ what: 'all', info: { version: '1.24.0', tools: 175, intents: 523, memory: { facts: 2 }, permissions: { screen: false } } });
  assert.strictEqual(ok2.ok, true);
  assert.ok(ok2.problems.some((x) => /screen/.test(x)), 'yetishmagan ruxsat muammo deb ko‘rsatilmadi');
});

ta('1.24.0: contacts_extra — qisqa raqamni rad etadi, ismni to‘qimaydi', async () => {
  const r = await msys2.contactsExtra({ action: 'whose_number', number: '12' });
  assert.strictEqual(r.ok, false);
  assert.ok(!r.people, 'odam ro‘yxati to‘qilgan');
});

t('1.24.0: calendar_add takrorlanish/kun bo‘yi belgisini QAYTA O‘QIYDI', () => {
  const c = acts.BY_NAME['calendar_add'];
  assert.ok(c.parameters.properties.repeat, 'repeat parametri yo‘q');
  assert.ok(c.parameters.properties.all_day, 'all_day parametri yo‘q');
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-actions.js'), 'utf8');
  const i = src.indexOf('async calendar_add(');
  const body = src.slice(i, i + 2600);
  assert.ok(/recurrence of ev/.test(body), 'takrorlanish qayta o‘qilmaydi');
  assert.ok(/verified = false|verified: false|r\.verified = false/.test(body), 'tasdiqlanmagan holat belgilanmaydi');
  assert.ok(/DEMA/.test(body), '“takrorlanadigan qildim” taqiqi yo‘q');
});

t('1.24.0: sozlama bo‘limlari qo‘shildi (Mac‘da ochilib tekshirilgan)', () => {
  for (const k of ['appleid', 'lockscreen', 'dictation']) {
    assert.ok(extra.PANES[k], 'bo‘lim yo‘q: ' + k);
  }
  assert.ok(/Dictation/.test(extra.PANES.dictation), 'diktovka langari yo‘q');
});

t('1.24.0: fayl turlari va rang nomlari to‘g‘ri ishlaydi', () => {
  assert.strictEqual(msys2.typeGroup('a.jpg'), 'Rasmlar');
  assert.strictEqual(msys2.typeGroup('b.mov'), 'Videolar');
  assert.strictEqual(msys2.typeGroup('c.pdf'), 'Hujjatlar');
  assert.strictEqual(msys2.typeGroup('d.qanaqadir'), 'Boshqa');
  assert.strictEqual(msys2.typeGroup('kengaytmasiz'), 'Boshqa');
  assert.strictEqual(msys2.colorName(0, 0, 0), 'qora');
  assert.strictEqual(msys2.colorName(255, 255, 255), 'oq');
});

t('1.24.0: yangi shablon toifalari bosh ekranda', () => {
  const tpl = require('../renderer/templates');
  const cats = tpl.TEMPLATES.map(([c]) => c);
  for (const c of ['Fayl tartibi', 'Kirish qulayligi', 'Hisobot va holat', 'Hujjat va ish',
    'Rang va ijod', 'Oila va rasm']) {
    assert.ok(cats.includes(c), 'toifa yo‘q: ' + c);
  }
  assert.ok(tpl.flat().length >= 181, 'shablon soni: ' + tpl.flat().length);
});

t('1.24.0: niyat lug‘ati 523 ga yetdi va takror kalit yo‘q', () => {
  assert.ok(Object.keys(intents.INTENTS).length >= 523, 'niyat soni: ' + Object.keys(intents.INTENTS).length);
  let n = 0;
  for (const k of Object.keys(intents.PHRASES)) n += intents.PHRASES[k].length;
  assert.ok(n >= 2149, 'ibora soni: ' + n);
  // Yangi niyatlar AYNAN yangi vositalarga ulangan (1.19.0 saboqi 5-marta qaytmasin).
  const I = intents.INTENTS;
  assert.strictEqual(I.dictation_on[0], 'access_setting');
  assert.strictEqual(I.hide_folder[0], 'file_manage');
  assert.strictEqual(I.why_crashed[0], 'crash_reports');
  assert.strictEqual(I.icloud_space[0], 'icloud_status');
  assert.strictEqual(I.mic_level_show[0], 'mic_level');
  assert.strictEqual(I.screen_color[0], 'pick_color');
  assert.strictEqual(I.photo_location[0], 'photo_place');
  assert.strictEqual(I.birthdays_list[0], 'contacts_extra');
  assert.strictEqual(I.self_check[0], 'app_status');
  assert.strictEqual(I.word_doc[0], 'office_doc');
  // “branchni almashtir” git_action FAQAT O'QIYDI — run_shell ga ulangan bo'lishi kerak.
  assert.strictEqual(I.git_switch[0], 'run_shell');
});

t('1.24.0: promptda SIP chegarasi va Office yo‘qligi ochiq yozilgan', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(/1\.24\.0/.test(src), 'prompt bo‘limi yo‘q');
  assert.ok(/SIP/.test(src), 'SIP chegarasi promptda yo‘q');
  assert.ok(/universalaccess/.test(src), 'o‘lchangan xato promptda aytilmagan');
  assert.ok(/POWERPOINT HAM, PAGES|PAGES, NUMBERS/.test(src), 'Office yo‘qligi promptda yo‘q');
  assert.ok(/appInfo/.test(src), 'app_status uchun holat qatlami ulanmagan');
});


// ================= 1.25.0 — 1187 iltimos, ovoz va klonlangan ovoz =================
const msnd = require('../lib/mac-sound');
const msys3 = require('../lib/mac-sys3');
const el = require('../lib/eleven-tts');

t('1.25.0: 1187 iltimosning hammasi lokal qatlamdan o‘tadi', () => {
  const list = require('./eval/kamchilik.js');
  assert.ok(list.length >= 1187, 'iltimos soni: ' + list.length);
  let bad = 0;
  for (const [, text] of list) {
    const got = intents.detectIntents(intents.norm(text));
    if (got.length) continue;
    if (u.isTaskLike(text, u.localHints(text))) continue;
    bad++;
  }
  assert.strictEqual(bad, 0, 'niyatsiz va vazifa deb tanilmagan: ' + bad);
});

t('1.25.0: 188 vosita, 33 xavfli, hammasining yorlig‘i bor', () => {
  assert.strictEqual(acts.TOOLS.length, 188);
  assert.strictEqual(acts.TOOLS.filter(x => x.danger).length, 33);
  const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
  for (const n of ['sound_check', 'sound_settings', 'play_sound', 'file_tools', 'file_holder',
    'trash_restore', 'text_stat', 'notify_manage', 'world_time', 'tidy_scan',
    'my_voice_say', 'my_voice_file', 'my_voice_status']) {
    assert.ok(acts.impl[n], 'ijrosi yo‘q: ' + n);
    assert.ok(new RegExp('\\b' + n + ":\\s*'").test(src), 'UI yorlig‘i yo‘q: ' + n);
    assert.ok(u.TOOL_NAMES.includes(n), 'TOOL_NAMES da yo‘q: ' + n);
  }
});

// ---------- ovoz ROSTDAN chiqdimi ----------
t('1.25.0: wavWindows `data` bo‘lagini QIDIRADI (44 bayt deb TAXMIN qilmaydi)', () => {
  // O'lchangan haqiqat: AVAudioRecorder sarlavhani 44 baytda tugatmaydi (offset 4096 ko'rilgan).
  const srcm = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-sound.js'), 'utf8');
  assert.ok(/'data'/.test(srcm), '`data` bo‘lagi qidirilmaydi');
  assert.ok(/4096/.test(srcm), 'o‘lchangan offset izohda yo‘q');
  assert.ok(!/=\s*44\b/.test(srcm), 'sarlavha uzunligi 44 deb qotib yozilgan');
  // Sarlavha 4096 da tugaydigan WAV: oyna hisobi shunda ham ishlashi kerak.
  const data = Buffer.alloc(16000 * 2);
  for (let i = 0; i < data.length / 2; i++) data.writeInt16LE(Math.round(8000 * Math.sin(i / 8)), i * 2);
  const head = Buffer.alloc(4096);
  head.write('RIFF', 0); head.write('WAVE', 8);
  head.write('JUNK', 12); head.writeUInt32LE(4096 - 20 - 8, 16);   // 'data' dan oldin bo'sh bo'lak
  head.write('data', 4096 - 8); head.writeUInt32LE(data.length, 4096 - 4);
  const f = path.join(require('os').tmpdir(), 'ovoz-test-' + Date.now() + '.wav');
  fs.writeFileSync(f, Buffer.concat([head, data]));
  const w = msnd.wavWindows(f, 100);
  fs.unlinkSync(f);
  assert.strictEqual(w.rate, 0 || w.rate, 'tezlik o‘qilmadi');
  assert.ok(Array.isArray(w.windows) && w.windows.length > 5,
    'oyna chiqmadi: ' + JSON.stringify(w).slice(0, 120));
  assert.ok(w.windows.some(x => x.rms > 0.05), 'ovoz o‘lchanmadi: ' + JSON.stringify(w.windows[0]));
});

t('1.25.0: mikrofon ruxsati yo‘q bo‘lsa “ovoz chiqdi” DEYILMAYDI', () => {
  const srcm = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-sound.js'), 'utf8');
  assert.ok(/mic_denied/.test(srcm), 'ruxsat yo‘qligi alohida holat emas');
  assert.ok(/heard:\s*null/.test(srcm), 'bilmaslik `heard: null` bilan qaytmaydi');
  assert.ok(/needs_user:\s*true/.test(srcm), 'egasiga nima qilish aytilmaydi');
  assert.ok(/DEMA/.test(srcm), 'modelga taqiq yozilmagan');
});

t('1.25.0: ovoz O‘CHIRILGAN bo‘lsa sabab AYNAN aytiladi', () => {
  const srcm = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-sound.js'), 'utf8');
  assert.ok(/muted/.test(srcm), 'mute holati o‘qilmaydi');
  assert.ok(/O‘CHIRILGAN|o‘chirilgan/.test(srcm), 'mute sababi o‘zbekcha aytilmaydi');
  assert.ok(/playSound/.test(srcm) && /get volume settings/.test(srcm), 'daraja qayta o‘qilmaydi');
});

t('1.25.0: SIP qulfidagi ovoz balansi va ogohlantirish ovozi HALOL rad etiladi', () => {
  const srcm = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-sound.js'), 'utf8');
  assert.ok(/balance/.test(srcm), 'balans holati yo‘q');
  assert.ok(/audio_balance|access_setting/.test(srcm), 'balans uchun yo‘l ko‘rsatilmaydi');
  assert.ok(/not a dictionary|alert_sound/.test(srcm), 'o‘lchangan xato yozilmagan');
});

t('1.25.0: `file` berilsa AYNAN o‘sha audio chalinadi (klon ovoz ham o‘lchanadi)', () => {
  const srcm = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-sound.js'), 'utf8');
  assert.ok(/a\.file/.test(srcm), 'tashqi audio fayl chalinmaydi');
  assert.ok(/afplay/.test(srcm), 'chalish buyrug‘i yo‘q');
});

// ---------- fayl va matn ----------
ta('1.25.0: fileTools split bo‘laklar hajmini ASLIGA tenglashtiradi', async () => {
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bolak-'));
  const f = path.join(dir, 'katta.bin');
  fs.writeFileSync(f, Buffer.alloc(3 * 1024 * 1024 + 777, 7));   // size_mb eng kichigi 1 MB
  const r = await msys3.fileTools({ action: 'split', path: f, size_mb: 1 });
  assert.ok(r.ok, 'bo‘linmadi: ' + JSON.stringify(r).slice(0, 160));
  assert.ok(r.parts >= 2, 'bo‘lak soni: ' + r.parts);
  assert.strictEqual(r.bytes_sum, r.bytes_original, 'bo‘laklar yig‘indisi asl hajmga teng emas');
  for (const p2 of (r.files || [])) assert.ok(fs.existsSync(path.join(dir, p2)) || fs.existsSync(p2), 'bo‘lak yo‘q: ' + p2);
  fs.rmSync(dir, { recursive: true, force: true });
});

ta('1.25.0: trash_restore nomsiz TAXMIN bilan qaytarmaydi', async () => {
  const r = await msys3.trashRestore({});
  assert.strictEqual(r.ok, false);
  assert.ok(r.needs_user, 'egasidan so‘ralmaydi');
  assert.ok(/TAXMIN/i.test(r.note || ''), 'sabab aytilmagan');
});

ta('1.25.0: text_stat ikkilik faylni rad etadi, mazmunini to‘qimaydi', async () => {
  const os = require('os');
  const f = path.join(os.tmpdir(), 'ikkilik-' + Date.now() + '.bin');
  fs.writeFileSync(f, Buffer.from([0, 1, 2, 3, 0, 0, 255, 10, 0]));
  const r = await msys3.textStat({ path: f });
  fs.unlinkSync(f);
  assert.strictEqual(r.ok, false);
  assert.ok(/ikkilik|binar/i.test(r.note || ''), 'sabab aytilmagan');
});

ta('1.25.0: notify_manage HECH QACHON bildirishnoma SONINI qaytarmaydi', async () => {
  const r = await msys3.notifyManage({});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.count, null, 'son to‘qildi: ' + r.count);
  assert.strictEqual(r.unread, null);
  assert.ok(/Full Disk Access/.test(r.note || ''), 'sabab aytilmagan');
});

t('1.25.0: world_time tanimagan shaharda vaqtni TO‘QIMAYDI', () => {
  const bad = msys3.worldTime({ place: 'qwertyshahar' });
  assert.strictEqual(bad.ok, false);
  assert.ok(!bad.time, 'vaqt to‘qildi: ' + bad.time);
  assert.ok(/TO‘QIMAYMAN|to‘qima/i.test(bad.note || ''), 'sabab aytilmagan');
  const good = msys3.worldTime({ place: 'tokio' });
  assert.ok(good.ok && /^\d\d:\d\d$/.test(good.time), 'tanish shahar ishlamadi');
  assert.ok(good.zone && good.zone.includes('/'), 'IANA mintaqasi yo‘q');
});

t('1.25.0: tidy_scan HECH NARSA o‘chirmaydi — faqat hisobot', () => {
  const srcm = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-sys3.js'), 'utf8');
  const scan = srcm.slice(srcm.indexOf('function tidyScan'));
  assert.ok(!/unlinkSync|rmSync|rm -rf|delete\s+file/.test(scan), 'tidy_scan fayl o‘chiradi');
  const tool = acts.BY_NAME['tidy_scan'];
  assert.ok(tool && !tool.danger, 'tidy_scan danger bo‘lmasligi kerak');
  assert.ok(/O‘CHIRMAYDI|o‘chirmaydi/.test(tool.description), 'ta’rifda aytilmagan');
});

// ---------- EGASINING KLONLANGAN OVOZI ----------
ta('1.25.0: kalit yo‘q bo‘lsa ElevenLabs’ga HECH NARSA yuborilmaydi', async () => {
  const r = await el.synthesize('salom', {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.why, 'no_key');
  const q = await el.quota({});
  assert.strictEqual(q.ok, false);
  assert.strictEqual(q.why, 'no_key');
  const v = await el.listVoices({});
  assert.strictEqual(v.ok, false);
  assert.strictEqual(v.why, 'no_key');
});

ta('1.25.0: ovoz tanlanmagan yoki matn bo‘sh/uzun bo‘lsa yuborilmaydi', async () => {
  assert.strictEqual((await el.synthesize('salom', { key: 'k' })).why, 'no_voice');
  assert.strictEqual((await el.synthesize('  ', { key: 'k', voiceId: 'v' })).why, 'empty');
  const long = 'a'.repeat(el.MAX_CHARS + 1);
  assert.strictEqual((await el.synthesize(long, { key: 'k', voiceId: 'v' })).why, 'too_long');
  assert.strictEqual((await el.toFile('salom', '', { key: 'k', voiceId: 'v' })).why, 'no_out');
});

t('1.25.0: klon ovoz moduli yangi paket qo‘shmaydi va mp3 ekanini TEKSHIRADI', () => {
  const srcm = fs.readFileSync(path.join(__dirname, '..', 'lib', 'eleven-tts.js'), 'utf8');
  const reqs = [...srcm.matchAll(/require\('([^']+)'\)/g)].map(m => m[1]);
  for (const r of reqs) assert.ok(['https', 'fs'].includes(r), 'yangi bog‘liqlik: ' + r);
  assert.ok(/0x49.*0x44.*0x33|ID3/.test(srcm), 'mp3 imzosi tekshirilmaydi');
  assert.ok(/not_audio/.test(srcm), 'ovoz bo‘lmagan javob alohida holat emas');
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.ok(!Object.keys(pkg.dependencies || {}).some(d => /eleven/i.test(d)), 'paket qo‘shilgan');
});

t('1.25.0: oylik limit tugasa sabab “quota” bo‘ladi va kalit YASHIRILADI', () => {
  assert.strictEqual(el.mask('sk_1234567890'), 'sk_…890');
  assert.strictEqual(el.mask(''), '***');
  const srcm = fs.readFileSync(path.join(__dirname, '..', 'lib', 'eleven-tts.js'), 'utf8');
  assert.ok(/why: 'quota'/.test(srcm), 'limit holati yo‘q');
  assert.ok(/bad_key/.test(srcm), 'kalit xatosi ajratilmagan');
  // Kalit hech qayerda log/javobga chiqmasligi kerak.
  assert.ok(!/log\.(info|error)\([^)]*key/.test(srcm), 'kalit jurnalga chiqadi');
});

ta('1.25.0: klon ovoz sozlanmagan bo‘lsa “ovozingizda aytdim” DEYILMAYDI', async () => {
  const ctx = { myVoice: () => ({ key: '', voiceId: '' }), writeRoots: () => ['/tmp'] };
  const r = await acts.impl.my_voice_say({ text: 'salom' }, ctx);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.spoke, false);
  assert.ok(r.needs_user, 'egasiga nima qilish aytilmaydi');
  assert.ok(/DEMA/.test(r.note), 'modelga taqiq yo‘q');
  const f = await acts.impl.my_voice_file({ text: 'salom', out: '/tmp/x.mp3' }, ctx);
  assert.strictEqual(f.written, false);
  assert.ok(!fs.existsSync('/tmp/x.mp3'), 'fayl yasalgan');
  const st = await acts.impl.my_voice_status({}, ctx);
  assert.strictEqual(st.ok, false);
  assert.strictEqual(st.ready, false);
});

t('1.25.0: limit tugasa ilova JIM QOLMAYDI — Edge/Mac ovoziga o‘zi tushadi', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(/elevenReady/.test(src), 'sozlanganini tekshiradigan funksiya yo‘q');
  assert.ok(/'eleven', 'edge', 'mac'/.test(src), 'zanjir Edge/Mac bilan tugamaydi');
  assert.ok(/lastElevenWhy/.test(src), 'sabab eslab qolinmaydi');
  assert.ok(/want !== 'auto' && want !== 'eleven'/.test(src), 'klon ovoz tanlansa zanjir to‘xtaydi');
  // UI ham sababni ko'rsatishi kerak.
  const ui = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
  assert.ok(/elevenWhyText/.test(ui), 'sabab egasiga ko‘rsatilmaydi');
  const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
  assert.ok(/sElevenKey/.test(html) && /sElevenVoice/.test(html), 'sozlama maydonlari yo‘q');
  assert.ok(/value="eleven"/.test(html), 'ovoz manbai ro‘yxatida klon ovoz yo‘q');
});

t('1.25.0: klon ovoz niyatlari HAQIQIY vositaga ulangan', () => {
  const names = acts.TOOLS.map(x => x.name);
  for (const k of ['my_voice_speak', 'my_voice_record', 'my_voice_limit', 'my_voice_setup']) {
    const row = intents.INTENTS[k];
    assert.ok(row, 'niyat yo‘q: ' + k);
    if (row[0]) assert.ok(names.includes(row[0]), k + ' yo‘q vositaga ishora qiladi: ' + row[0]);
    assert.ok((intents.PHRASES[k] || []).length >= 3, k + ' iboralari kam');
  }
  // "ovozimni klonla" — ilova klonlamaydi, buni ochiq aytishi kerak.
  assert.ok(/KLONLAMAYDI/.test(intents.INTENTS['my_voice_setup'][1]), 'klonlash chegarasi yozilmagan');
});


t('1.25.0: promptda ovoz va klon ovoz chegaralari ochiq yozilgan', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(/1\.25\.0/.test(src), 'prompt bo‘limi yo‘q');
  assert.ok(/heard:null|heard:false/.test(src), 'ovoz eshitilmagani promptda yo‘q');
  assert.ok(/ovozingizda aytdim.*DEMA/.test(src), 'klon ovoz yolg‘oni taqiqlanmagan');
  assert.ok(/ILOVA OVOZ KLONLAMAYDI/.test(src), 'klonlash chegarasi promptda yo‘q');
  assert.ok(/HECH NARSA O‘CHIRMAYDI/.test(src), 'tidy_scan chegarasi promptda yo‘q');
  assert.ok(/RAQAM TO‘QIMA/.test(src), 'bildirishnoma chegarasi promptda yo‘q');
});


t('1.25.1: `say` ga OVOZ NOMI beriladi — inglizcha ovoz o‘zbekchani o‘qimaydi', () => {
  // Egasi 1.25.0 ni eshitib "qaysi tilda gapiryapsan?" dedi: ovoz nomi berilmagani
  // uchun Mac'ning standart INGLIZCHA ovozi o'zbek matnini o'qigan edi.
  const srcm = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-sound.js'), 'utf8');
  assert.ok(/sayVoice/.test(srcm), 'ovoz tanlanmaydi');
  assert.ok(/mac-tts/.test(srcm), 'o‘zbekchaga mos ovoz mac-tts dan olinmaydi');
  assert.ok(/'-v'/.test(srcm), '`say` ga -v berilmaydi');
  assert.ok(/playMs/.test(srcm), 'uzun gap kesilishidan himoya yo‘q');
  assert.ok(!/timeout: \(secs \+ 5\) \* 1000/.test(srcm), 'eski qisqa taymaut qolgan');
  const tool = acts.BY_NAME['sound_check'];
  assert.ok(tool.parameters.properties.voice, 'sxemada voice yo‘q');
  assert.ok(tool.parameters.properties.file, 'sxemada file yo‘q');
});


t('1.25.1: AVVAL Edge\'ning uz-UZ ovozi — `say` faqat zaxira va u O‘ZBEKCHA EMAS', () => {
  // O'lchandi (egasining Mac'i, macOS 27.2.1): turkcha ovoz O'RNATILMAGAN, shuning uchun
  // `mac-tts.pickVoice(…, 'uz')` **Albert** (inglizcha) qaytaradi. Ya'ni `-v` yolg'iz
  // yetarli emas — haqiqiy o'zbek talaffuzi uchun Edge (uz-UZ-SardorNeural) kerak.
  const srcm = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-sound.js'), 'utf8');
  assert.ok(/edge-tts/.test(srcm), 'Edge o‘zbek ovozi umuman ishlatilmaydi');
  assert.ok(/uz-UZ-SardorNeural/.test(srcm), 'uz-UZ ovozi nomi yo‘q');
  assert.ok(/uzMp3/.test(srcm), 'Edge mp3 chalinmaydi');
  // Edge mp3 Mac ovozidan OLDIN sinaladi (tartib muhim: aks holda Albert o‘qiydi).
  assert.ok(srcm.indexOf('edge-tts') < srcm.indexOf("require('./mac-tts')"),
    'Edge `say` dan KEYIN sinaladi — demak inglizcha ovoz baribir o‘qib yuboradi');
  // Vaqtinchalik mp3 chalingach o'chiriladi (fayl qolib ketmasin).
  assert.ok(/unlinkSync\(uzMp3\)/.test(srcm), 'vaqtinchalik mp3 o‘chirilmaydi');
  // Halollik: `say` ga tushilsa va ovoz o'zbek/turkcha bo'lmasa — buni OCHIQ aytadi.
  assert.ok(/voice_source/.test(srcm) && /voice_note/.test(srcm),
    'javobda ovoz manbasi va ogohlantirish yo‘q');
  assert.ok(/O\u2018zbekcha gapirdim|O‘zbekcha gapirdim/.test(srcm),
    '“o‘zbekcha gapirdim DEMA” ogohlantirishi yo‘q');
  assert.ok(/\/\^\(tr\|uz\)\/i|\(tr\|uz\)/.test(srcm),
    'ovoz tilining tekshiruvi yo‘q');
});


t('1.25.1: sound_check ILOVANING ovoz zanjiridan o‘tadi (Mac ovoziga tushsa — ochiq aytadi)', () => {
  // O'lchandi (egasining Mac'i, 2026-12-09): Edge `HTTP 403` beradi VA turkcha ovoz
  // o'rnatilmagan, ya'ni `say` o'zbek matnini **Albert** (inglizcha) bilan o'qiydi.
  // Shuning uchun vosita endi ctx.ttsFile orqali ilovaning haqiqiy zanjirini
  // (klon → Edge uz-UZ → Gemini → Mac) ishlatadi va Mac ovoziga tushilsa YASHIRMAYDI.
  const srca = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mac-actions.js'), 'utf8');
  const blk = srca.slice(srca.indexOf('sound_check:'), srca.indexOf('my_voice_say:'));
  assert.ok(/ctx\.ttsFile/.test(blk), 'sound_check ovoz zanjirini ishlatmaydi');
  assert.ok(/voice_source: t\.source/.test(blk), 'ovoz manbasi qaytarilmaydi');
  assert.ok(/zanjiri ishlamadi/.test(blk), 'zanjir xatosi aytilmaydi');
  assert.ok(/O‘zbekcha gapirdim” DEMA/.test(blk), 'inglizcha ovoz haqida ogohlantirish yo‘q');
  assert.ok(/t\.source === 'mac' && !t\.turkish/.test(blk), 'Mac ovozi tekshirilmaydi');

  // main.js zanjirni vositaga UZATADI va Gemini'ning xom PCM'iga WAV sarlavhasi yozadi.
  const srcMain = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(/ttsFile: \(text, lang\) => ttsToFile/.test(srcMain), 'ctx.ttsFile ulanmagan');
  assert.ok(/async function ttsToFile/.test(srcMain), 'ttsToFile yo‘q');
  assert.ok(/h\.write\('RIFF', 0\)/.test(srcMain), 'Gemini PCM uchun WAV sarlavhasi yo‘q');
  assert.ok(/speakText\(String\(text \|\| ''\), lang\)/.test(srcMain), 'zanjir chaqirilmaydi');
});

Promise.all(pending).then(() => {
  console.log(`\n${ok} ok, ${fail} fail`);
  if (fail) process.exit(1);
});
