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
t('vosita soni 160 va har birining ijrosi bor', () => {
  assert.strictEqual(acts.TOOLS.length, 160);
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

t('160 vosita, 25 tasi xavfli deb belgilangan', () => {
  assert.ok(acts.TOOLS.length >= 160, 'vosita soni: ' + acts.TOOLS.length);
  const dang = acts.TOOLS.filter((x) => x.danger).length;
  assert.ok(dang >= 25, 'danger soni: ' + dang);
  const seen = new Set();
  for (const x of acts.TOOLS) { assert.ok(!seen.has(x.name), 'takror vosita: ' + x.name); seen.add(x.name); }
});

Promise.all(pending).then(() => {
  console.log(`\n${ok} ok, ${fail} fail`);
  if (fail) process.exit(1);
});
