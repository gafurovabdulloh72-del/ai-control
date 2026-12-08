// Mac'dagi `claude` CLI (Claude Code) ga HAQIQIY ish topshirish.
//
// Nega bu modul kerak:
//   lib/claude.js — Claude'ning MIYYASI (Messages API): o'ylaydi, bizning vositalarimizni
//   chaqiradi. Lekin egasining Mac'ida allaqachon `claude` CLI o'rnatilgan va u butun
//   loyihani o'qiydi, testni yuguradi, kodni tuzatadi — ya'ni biz qayta yozishimiz
//   kerak bo'lmagan ishni allaqachon qiladi. Egasi mashina haydab turib "Claude'imga
//   kirib ai-control loyihasidagi testlarni tuzatib qo'ysin" desa, aynan shu yo'l kerak.
//
// Nega bu QO'LSIZ rejimga ideal mos:
//   Bu yo'lda EKRAN umuman kerak emas — na skrinshot, na bosish, na oyna fokusi.
//   Jarayon fonda ishlaydi, biz faqat uning chiqishini o'qiymiz va ovozda aytib boramiz.
//   Shuning uchun egasi ekranga qaramasa ham ish buzilmaydi.
//
// ----------------------------------------------------------------------------------
// CLI BAYROQLARI — HAMMASI TEKSHIRILGAN (claude v2.1.339, /opt/node22/bin/claude)
// ----------------------------------------------------------------------------------
// Bu bayroqlar TAXMIN QILINMADI. Manbasi ikkita: (1) CLI'ning o'z `claude --help`
// chiqishi, (2) shu konteynerda haqiqatda yugurtirib ko'rish. Ikkinchisi muhimroq —
// yordam matni ishlashini isbotlamaydi.
//
// Tekshirilgan (v2.1.339):
//   -p, --print                     interaktiv bo'lmagan rejim
//   --output-format json            → {result, is_error, subtype, session_id,
//                                      num_turns, total_cost_usd, permission_denials}
//                                   DIQQAT: `--verbose` bilan birga berilsa javob
//                                   OBYEKT emas, MASSIV bo'ladi (sinab ko'rilgan) —
//                                   shu sababdan biz `json`ni emas, `stream-json`ni
//                                   ishlatamiz: uning shakli ikki holatda ham bir xil.
//   --output-format stream-json     har hodisa alohida satrda (NDJSON)
//   --verbose                       stream-json bilan MAJBURIY — aks holda CLI xato beradi
//   --allowedTools "Read,Glob,Grep" faqat shu vositalar
//   --disallowedTools "Bash(rm *)"  `rm` ni HAQIQATDA to'xtatdi (sinab ko'rilgan)
//   --permission-mode plan          fayl yozishni BUTUNLAY bloklaydi (sinab ko'rilgan)
//   --permission-mode acceptEdits   tahrirni so'rovsiz qabul qiladi
//   --permission-prompts none       so'rov chiqadigan ish avtomat rad etiladi
//   --max-budget-usd <son>          pul chegarasi (faqat --print bilan)
//   --add-dir <papka>               qo'shimcha o'qiladigan papka
//   --session-id <uuid>/--resume    kontekstni saqlash (ketma-ket ovozli savollar)
//   -v, --version                   "2.1.339 (Claude Code)"
//
// ISH PAPKASI: `--cwd` bayrog'i YO'Q. Papka jarayonning O'Z cwd'si bilan beriladi
// (`spawn(..., { cwd: folder })`) — shuning uchun papka tekshiruvi bu modulning
// vazifasi: CLI buni o'zi tekshirmaydi.
//
// `--dangerously-skip-permissions` BU MODULDA YO'Q va ataylab yo'q. Nega: egasi ovozli
// buyruq berganda ekranga QARAMAYDI, ya'ni himoyasiz ish bajarilsa uni hech kim
// ko'rmaydi va to'xtata olmaydi. Qo'lsiz rejimda eng xavfli bayroq shu bo'lardi.
//
// TEKSHIRILISHI KERAK (egasining Mac'ida bir marta):
//   - CLI versiyasi eski bo'lsa bayroq nomlari boshqacha bo'lishi mumkin; shuning
//     uchun hammasi bitta `CLI` obyektida — tuzatish bir joyda.
//   - Oqimdagi `system/task_summary` hodisasi versiyaga bog'liq bo'lishi mumkin,
//     shuning uchun parser uni MAJBURIY deb bilmaydi (bo'lmasa oddiy yo'ldan boradi).
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFile } = require('child_process');

let browser = null;
try { browser = require('./mac-browser'); } catch (_) { /* Linux'dagi testda shart emas */ }

/**
 * Hamma CLI bayrog'i bitta joyda. Sabab: CLI yangilanib bayroq nomi o'zgarsa,
 * modulning o'n joyini emas, shu obyektni tuzatish kifoya. Yuqoridagi izohda
 * qaysi biri haqiqatda yugurtirib tekshirilgani yozilgan.
 */
const CLI = {
  print: '-p',
  outputFormat: ['--output-format', 'stream-json'],
  // stream-json bilan birga MAJBURIY: `--verbose`siz CLI xato beradi (tekshirilgan).
  verbose: '--verbose',
  // FAQAT O'QISH yo'li. `plan` rejimi fayl yozishni butunlay bloklaydi (tekshirilgan),
  // vositalar ro'yxati esa yana bir qavat: Bash umuman berilmaydi, chunki u orqali
  // fayl yozib yuborish mumkin — ya'ni "faqat o'qish" va'dasi yolg'on bo'lib qolardi.
  planMode: ['--permission-mode', 'plan'],
  readTools: ['--allowedTools', 'Read,Glob,Grep'],
  // ISH BAJARISH yo'li. `acceptEdits` tahrirni so'rovsiz qabul qiladi, lekin
  // qaytarib bo'lmaydigan buyruqlar ATAYLAB taqiqlanadi: egasi haydab turganda
  // `rm`, `git push` yoki `sudo` ni tasdiqlab beradigan odam yo'q.
  editMode: ['--permission-mode', 'acceptEdits'],
  // Bu ro'yxat SINAB TOPILDI, taxmin emas. Birinchi urinishda faqat `acceptEdits` +
  // `--permission-prompts none` berilgan edi va natija shunday bo'ldi: Claude faylni
  // tuzatdi, lekin `node ... ` bilan TEKSHIRA olmadi — Bash butunlay rad etildi
  // (`permission_denials` da ko'rindi). Ya'ni "testlarni tuzatib qo'ysin" degan
  // ishning eng muhim yarmi — tuzatgandan keyin qayta yugurtirib tekshirish —
  // bajarilmas edi. Shuning uchun xavfsiz Bash buyruqlari ataylab ochildi.
  writeTools: ['--allowedTools', 'Read,Glob,Grep,Edit,Write,Bash(node *),Bash(npm test*),Bash(npm run *),Bash(git status*),Bash(git diff*)'],
  // Qaytarib bo'lmaydigan buyruqlar esa yopiq qoladi: egasi haydab turganda
  // `rm`, `git push` yoki `sudo` ni tasdiqlab beradigan odam yo'q.
  denyTools: ['--disallowedTools', 'Bash(rm *),Bash(git push *),Bash(sudo *)'],
  // So'rov chiqadigan ishni avtomat rad etish. Nega: egasi ekranga qaramaydi,
  // ya'ni ruxsat so'rovi chiqsa unga hech kim javob bermaydi va jarayon abadiy
  // kutib turardi — bu "qotib qolish" ning eng oson sababi.
  noPrompts: ['--permission-prompts', 'none'],
  addDir: '--add-dir',
  budget: '--max-budget-usd',
  model: '--model',
  sessionId: '--session-id',
  resume: '--resume',
  version: '--version',
};

// Vosita nomlarini o'zbekcha holatga o'girish — egasi ovozda ESHITADI, shuning uchun
// "Edit" emas, "faylni tahrirlayapti" deyilishi kerak.
const TOOL_SAY = {
  Read: 'faylni o‘qiyapti',
  Glob: 'fayl qidiryapti',
  Grep: 'kod ichidan qidiryapti',
  Edit: 'faylni tahrirlayapti',
  Write: 'yangi fayl yozyapti',
  NotebookEdit: 'daftarni tahrirlayapti',
  Bash: 'buyruq ishlatyapti',
  Task: 'yordamchi agent ishlayapti',
  WebFetch: 'internetdan o‘qiyapti',
  WebSearch: 'internetda qidiryapti',
};
// Bu vositalar ovozda aytilmaydi: ular ichki hisob-kitob, egasiga ma'nosi yo'q.
const TOOL_QUIET = new Set(['TodoWrite', 'ExitPlanMode', 'AskUserQuestion']);
// Fayl o'zgartiradigan vositalar — `changed` ro'yxati shulardan yig'iladi.
const TOOL_WRITES = new Set(['Edit', 'Write', 'NotebookEdit', 'MultiEdit']);

// ---------------------------------------------------------------------------
// SOF MANTIQ — Mac'siz sinaladigan qism
//
// Bu modul Linux konteynerda sinaladi, Mac'da esa sinab bo'lmaydi. Shuning uchun
// qaror qabul qiladigan HAMMA mantiq jarayon chaqirishdan ajratilgan va alohida
// eksport qilingan: test aynan shu funksiyalarni tekshiradi, jarayon chaqirish
// qismi esa faqat shularni ishlatadi.
// ---------------------------------------------------------------------------

/**
 * `claude` qayerda bo'lishi mumkin — barcha ehtimoliy yo'llar.
 *
 * Nega shart: Electron ilovasi Finder'dan (yoki `.pkg` dan keyin `open -a` bilan)
 * ishga tushsa, u login shell'dan O'TMAYDI. PATH esa `/usr/bin:/bin:/usr/sbin:/sbin`
 * dan iborat qisqa ro'yxat bo'lib qoladi. Ya'ni `which claude` HECH NARSA topmaydi,
 * holbuki CLI o'rnatilgan va Terminal'da ishlaydi. Bu klassik Electron xatosi va
 * ilgari shu sababdan "o'rnatilmagan" degan YOLG'ON javob chiqishi mumkin edi.
 * Shuning uchun aniq yo'llar qo'lda ro'yxat qilinadi.
 */
function cliCandidates(home = os.homedir(), env = process.env) {
  const list = [
    '/opt/homebrew/bin/claude',      // Apple Silicon Homebrew
    '/usr/local/bin/claude',         // Intel Homebrew va qo'lda o'rnatish
    path.join(home, '.local/bin/claude'),
    path.join(home, '.claude/local/claude'),  // Claude Code'ning o'z o'rnatuvchisi
    path.join(home, '.bun/bin/claude'),
    path.join(home, '.volta/bin/claude'),
    path.join(home, '.nvm/versions/node/current/bin/claude'),
  ];
  // PATH baribir o'qiladi: uzun PATH bilan ishga tushgan bo'lsa (Terminal'dan)
  // to'g'ri yo'l shundan chiqadi va ro'yxatdan oldin turishi shart emas.
  for (const dir of String(env.PATH || '').split(':')) {
    if (dir) list.push(path.join(dir, 'claude'));
  }
  // Takrorlarni olib tashlaymiz, lekin TARTIBNI saqlaymiz: birinchi topilgani olinadi.
  return [...new Set(list)];
}

/**
 * Ro'yxatdan birinchi haqiqatan bor bo'lgan yo'lni tanlash.
 * `exists` tashqaridan beriladi — shuning uchun testda disk kerak emas.
 */
function pickCliPath(candidates, exists) {
  if (!Array.isArray(candidates)) return null;
  for (const p of candidates) {
    try { if (exists(p)) return p; } catch (_) { /* ruxsat yo'q — keyingisi */ }
  }
  return null;
}

/**
 * `claude --version` chiqishidan versiya raqamini ajratish.
 * Haqiqiy chiqish: "2.1.339 (Claude Code)".
 *
 * Nega null qaytaradi: versiya o'qilmasa biz versiyani TO'QIMAYMIZ. "Topildi, lekin
 * versiyasi bilinmadi" — halol javob; soxta raqam aytish esa yolg'on fakt bo'lardi.
 */
function parseVersion(out) {
  const m = /(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)/.exec(String(out || ''));
  return m ? m[1] : null;
}

/**
 * Papkadagi fayl nomlari ro'yxatiga qarab "bu ishlanadigan loyihami?" deb aytish.
 *
 * Nega kerak: egasi papkani aytmasa yoki noto'g'ri aytsa, tasodifiy papkada
 * `claude` ni yugurtirish eng xavfli xato bo'lardi — u o'z holicha fayllarni
 * o'qib, hatto o'zgartirib yuborishi mumkin. Shuning uchun belgi talab qilinadi.
 */
function isProjectFolder(names) {
  if (!Array.isArray(names)) return false;
  return names.includes('.git') || names.includes('package.json');
}

/**
 * mac-index.js `scan()` natijasidagi `projects` dan FAQAT kod loyihalarini olish.
 * `scan` media papkalarni ham loyiha deb belgilaydi ("ko'p media fayl") — ularda
 * `claude` ga topshiriladigan ish yo'q, shuning uchun ular chiqarib tashlanadi.
 *
 * `exists` — papka hali diskda turganini tekshiradi. Indeks — SURAT: papka
 * o'chirilgan bo'lsa ham ichida qolib ketadi, va ilova "shu papkada ishlayman"
 * deb yolg'on aytishi mumkin edi.
 */
function projectFolders(index, exists = (p) => fs.existsSync(p)) {
  const rows = (index && Array.isArray(index.projects)) ? index.projects : [];
  const out = [];
  for (const r of rows) {
    const p = r && (r.p || r.path);
    if (!p) continue;
    const why = String(r.why || '');
    // Faqat `package.json` yoki `.git` belgisi bilan topilganlar.
    if (!/package\.json|\.git/.test(why)) continue;
    try { if (!exists(p)) continue; } catch (_) { continue; }
    out.push({ path: p, name: r.n || path.basename(p), why });
  }
  return out;
}

/**
 * CLI argumentlari ro'yxatini yasash.
 *
 * MUHIM: bu ro'yxatda PROMPT YO'Q. Prompt stdin orqali beriladi (pastda sababi).
 * Shuning uchun bu funksiya testda ham xavfsiz — ichida foydalanuvchi matni yo'q.
 */
function buildArgs({ folder, allowWrite = false, budgetUsd = null, model = null, sessionId = null, resume = null } = {}) {
  const args = [CLI.print, ...CLI.outputFormat, CLI.verbose, ...CLI.noPrompts];
  if (allowWrite) args.push(...CLI.editMode, ...CLI.writeTools, ...CLI.denyTools);
  else args.push(...CLI.planMode, ...CLI.readTools);
  if (folder) args.push(CLI.addDir, folder);
  if (budgetUsd != null && Number.isFinite(Number(budgetUsd))) args.push(CLI.budget, String(budgetUsd));
  if (model) args.push(CLI.model, String(model));
  // Kontekstni saqlash: egasi ovozda ketma-ket savol beradi ("bu xato nimadan?" →
  // "unda nima qilsam bo'ladi?"). `resume` bo'lsa yangi id berilmaydi — ikkisi
  // birga berilsa CLI qaysi birini olishi aniq emas.
  if (resume) args.push(CLI.resume, String(resume));
  else if (sessionId) args.push(CLI.sessionId, String(sessionId));
  return args;
}

/** NDJSON satrini obyektga aylantirish. Buzuq satr jim tashlanadi — oqim to'xtamasin. */
function parseStreamLine(line) {
  const s = String(line || '').trim();
  if (!s || s[0] !== '{') return null;
  try { return JSON.parse(s); } catch (_) { return null; }
}

/**
 * Bitta hodisadan ovozda aytiladigan qisqa holat yasash.
 * `null` — bu hodisa haqida gapirish shart emas.
 *
 * Nega kerak: uzoq ish (5–20 daqiqa) davomida ilova JIM qolsa, egasi mashina
 * haydab turib "qotib qoldimi?" deb o'ylaydi va ekranga qaraydi — aynan biz
 * oldini olmoqchi bo'lgan narsa.
 */
function progressFrom(ev) {
  if (!ev || typeof ev !== 'object') return null;
  if (ev.type === 'system' && ev.subtype === 'init') {
    return { phase: 'start', text: 'Claude ishni boshladi' };
  }
  // CLI o'zi yasagan qisqa izoh. Bu ovozda aytib borish uchun eng yaxshi manba:
  // biz vosita nomidan taxmin qilmaymiz, CLI o'zi "hozir nima qilyapman" deydi.
  if (ev.type === 'system' && ev.subtype === 'task_summary' && ev.detail) {
    return { phase: 'step', text: clampWords(String(ev.detail), 18) };
  }
  // `needs_action` bo'sh bo'lmasa — Claude egasidan nimadir kutayapti. Qo'lsiz
  // rejimda bu MUHIM: ekranga qaramaydigan odam savolni ko'rmaydi, ovozda eshitishi kerak.
  if (ev.type === 'system' && ev.subtype === 'post_turn_summary') {
    const need = String(ev.needs_action || '').trim();
    if (need) return { phase: 'ask', text: clampWords('Claude so‘rayapti: ' + need, 22) };
    return null;
  }
  if (ev.type === 'assistant' && ev.message && Array.isArray(ev.message.content)) {
    for (const b of ev.message.content) {
      if (b && b.type === 'tool_use') {
        if (TOOL_QUIET.has(b.name)) continue;
        const say = TOOL_SAY[b.name] || `${b.name} ishlatyapti`;
        const file = b.input && (b.input.file_path || b.input.path || b.input.pattern);
        return { phase: 'tool', tool: b.name, text: file ? `${say}: ${path.basename(String(file))}` : say };
      }
    }
    // Vositasiz matn — Claude nima o'ylayotganini aytdi.
    const text = assistantText(ev);
    if (text) return { phase: 'text', text: clampWords(text, 20) };
    return null;
  }
  if (ev.type === 'result') {
    return { phase: 'done', text: ev.is_error ? 'Claude xato bilan tugatdi' : 'Claude ishni tugatdi' };
  }
  return null;
}

/** Assistant hodisasidagi sof matn (tool_use bloklari tashlab). */
function assistantText(ev) {
  const c = ev && ev.message && ev.message.content;
  if (!Array.isArray(c)) return '';
  return c.filter(b => b && b.type === 'text').map(b => String(b.text || '')).join(' ').trim();
}

/**
 * Claude O'ZI tahrirlagan deb aytgan fayllar.
 * DIQQAT: bu Claude'ning NIYATI, diskdagi haqiqat emas — shuning uchun natijada
 * `changedFrom` maydoni bor va git bo'lsa git javobi ustun turadi (pastga qara).
 */
function changedFromEvents(events) {
  const out = [];
  for (const ev of (events || [])) {
    const c = ev && ev.message && ev.message.content;
    if (!Array.isArray(c)) continue;
    for (const b of c) {
      if (b && b.type === 'tool_use' && TOOL_WRITES.has(b.name)) {
        const f = b.input && b.input.file_path;
        if (f && !out.includes(f)) out.push(f);
      }
    }
  }
  return out;
}

/**
 * `git status --porcelain` chiqishidan o'zgargan fayllarni olish.
 *
 * Nega bu Claude'ning so'zidan ko'ra ishonchli: bu DISKDAGI holat. Claude
 * "tuzatdim" deb aytib, aslida hech narsa o'zgartirmagan bo'lishi mumkin —
 * shunda biz egasiga "3 fayl o'zgardi" deb yolg'on aytib qo'yardik.
 */
function parseGitStatus(out) {
  const files = [];
  for (const line of String(out || '').split('\n')) {
    if (line.length < 4) continue;
    // Format: "XY <yo'l>" yoki ko'chirishda "XY <eski> -> <yangi>".
    let p = line.slice(3).trim();
    const arrow = p.indexOf(' -> ');
    if (arrow >= 0) p = p.slice(arrow + 4).trim();
    // Qo'shtirnoqli yo'l (o'zbekcha/bo'shliqli nom) — qo'shtirnoqni olamiz.
    if (p.startsWith('"') && p.endsWith('"') && p.length > 1) p = p.slice(1, -1);
    if (p && !files.includes(p)) files.push(p);
  }
  return files;
}

/** Matnni so'z soni bo'yicha kesish — ovozda uzun gap o'qilmasin. */
function clampWords(text, max = 30) {
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (words.length <= max) return words.join(' ');
  return words.slice(0, max).join(' ') + '…';
}

/**
 * OVOZDA aytiladigan yakuniy xulosa (~30 so'z).
 *
 * Bu funksiya loyihaning asosiy qoidasini kod darajasida qo'riqlaydi: BAJARILMAGAN
 * ISHNI "BAJARDIM" DEMASLIK. Shuning uchun tartib qat'iy:
 *   1) vaqt tugagan bo'lsa — eng avval shu aytiladi, "bajardim" so'zi chiqmaydi;
 *   2) xato bo'lsa — sababi;
 *   3) faqat shundan keyin muvaffaqiyat, va fayl o'zgarmagan bo'lsa shu ham aytiladi.
 */
function summarizeResult(obj = {}) {
  const sec = Number(obj.seconds) || 0;
  const mins = Math.max(1, Math.round(sec / 60));
  const changed = Array.isArray(obj.changed) ? obj.changed : [];
  const names = changed.slice(0, 2).map(f => path.basename(f)).join(', ');

  if (obj.timedOut) {
    return clampWords(`Vaqt tugadi: ${mins} daqiqada tugatmadi, jarayonni to‘xtatdim. `
      + (changed.length ? `Shu paytgacha ${changed.length} fayl o‘zgardi: ${names}.` : 'Fayl o‘zgarmadi.')
      + ' Ish tugallanmagan.', 34);
  }
  if (obj.notFound) {
    return 'Mac’da claude buyrug‘i topilmadi, ish topshirilmadi.';
  }
  if (obj.badFolder) {
    return clampWords(`Papka ishlamadi: ${obj.badFolder}. Qaysi loyihada ishlashim kerak?`, 30);
  }
  if (!obj.ok) {
    const why = clampWords(obj.error || obj.text || 'sabab bilinmadi', 14);
    return clampWords(`Bajarilmadi: ${why}.`, 30);
  }
  // Matn OVOZDA o'qiladi: backtick, yulduzcha va kod bloki o'qilsa g'alati chiqadi
  // ("teskari qo'shtirnoq bir qo'shish nuqta-vergul"). Shuning uchun avval tozalanadi.
  const tail = shortAnswer(obj.text || '', 16);
  // Ruxsat berilmagan ish bo'lgan bo'lsa, buni YASHIRMAYMIZ: Claude tuzatgan
  // bo'lsa-da testni yugurtira olmagan bo'lishi mumkin, ya'ni ish yarim.
  const denied = Array.isArray(obj.denials) && obj.denials.length
    ? ` ${obj.denials.length} ta buyruqqa ruxsat berilmadi.` : '';
  if (changed.length) {
    return clampWords(`Tugadi, ${mins} daqiqa. ${changed.length} fayl o‘zgardi: ${names}.${denied} ${tail}`, 34);
  }
  return clampWords(`Tugadi, ${mins} daqiqa. Fayl o‘zgarmadi — faqat o‘qib tahlil qildi.${denied} ${tail}`, 34);
}

/** Savol-javob uchun qisqa javob: ovozda o'qishga yaroqli bir-ikki jumla. */
function shortAnswer(text, maxWords = 45) {
  let s = String(text || '').replace(/```[\s\S]*?```/g, ' ').replace(/[*#`>]/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  if (!s) return '';
  return clampWords(s, maxWords);
}

/** O'rnatish ko'rsatmasi — terminal talab qilinmasligi uchun havola bilan. */
const HOW_TO_INSTALL = 'Mac’da `claude` CLI topilmadi. claude.ai/download dan Claude Code’ni '
  + 'o‘rnatish kerak (yoki Homebrew bilan: brew install claude-code). O‘rnatilgandan keyin '
  + 'bir marta Terminal’da `claude` deb kirib hisobga ulanish kerak — undan keyin ilova o‘zi chaqiradi.';

// ---------------------------------------------------------------------------
// JARAYON QISMI — yuqoridagi sof funksiyalarni ishlatadi
// ---------------------------------------------------------------------------

function runFile(cmd, args, { timeout = 15000, cwd = undefined, env = undefined } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, cwd, env, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(String(stderr || err.message || '').trim().slice(0, 300) || 'bajarilmadi'));
      resolve(String(stdout));
    });
  });
}

/**
 * Login shell'dan `claude` yo'lini so'rash — eng oxirgi zahira.
 *
 * Nega kerak: `which claude` Electron'da ishlamaydi, chunki GUI launchd minimal
 * PATH beradi va `.zshrc` umuman o'qilmaydi. Egasi CLI'ni nvm/fnm/asdf bilan
 * o'rnatgan bo'lsa, yo'l aynan `.zshrc` ichida yasaladi. `-l` login faylini,
 * `-i` esa `.zshrc` ni yuklaydi.
 *
 * Nega OXIRGI chora: login shell ochish sekin (nvm bo'lsa sekundlar ketadi) va
 * ba'zan umuman javob bermaydi. Shuning uchun 5 soniya taymaut va javob
 * bo'lmasa jim o'tib ketish — ilova bu yerda qotib qolmasligi kerak.
 */
async function loginShellPath(env) {
  try {
    const out = await runFile('/bin/zsh', ['-lic', 'command -v claude'], { timeout: 5000, env });
    const line = String(out).trim().split('\n').pop().trim();
    return (line && line.startsWith('/')) ? line : null;
  } catch (_) { return null; }
}

/**
 * `claude` CLI bor-yo'qligini aniqlash.
 *
 * `index` — ixtiyoriy: main.js dagi mac-index natijasi. Berilmasa papkalar
 * ro'yxati bo'sh qaytadi va buning sababi `foldersNote` da aytiladi — bu yerda ham
 * "papka yo'q" degan yolg'on xulosa chiqmasligi kerak.
 */
async function detect({ index = null, home = os.homedir(), env = process.env } = {}) {
  let cliPath = pickCliPath(cliCandidates(home, env), (p) => {
    try { return fs.statSync(p).isFile() || fs.lstatSync(p).isSymbolicLink(); } catch (_) { return false; }
  });

  // npm global prefix — oldingi ro'yxatda yo'q bo'lishi mumkin (nvm/fnm/asdf).
  // Buni OXIRIDA sinaymiz, chunki `npm` ning o'zi ham sekin va bo'lmasligi mumkin.
  // `env` ataylab uzatiladi: aks holda chaqiruvchining bergan PATH'i chetlab
  // o'tilib ketardi va "topilmadi" holatini sinayotgan test ham CLI'ni topib
  // yuborardi — ya'ni test haqiqiy jarayonni ishga tushirib qo'yardi (shu xato bo'lgan).
  if (!cliPath) {
    try {
      const prefix = (await runFile('npm', ['prefix', '-g'], { timeout: 8000, env })).trim();
      const p = path.join(prefix, 'bin', 'claude');
      if (fs.existsSync(p)) cliPath = p;
    } catch (_) { /* npm yo'q yoki sekin — muhim emas */ }
  }
  // Eng oxirgi zahira: login shell (yuqorida sababi yozilgan).
  if (!cliPath) cliPath = await loginShellPath(env);

  const folders = projectFolders(index);
  const foldersNote = index ? undefined : 'Loyiha ro‘yxati berilmadi (indeks yuklanmagan) — bu “loyiha yo‘q” degani emas.';

  if (!cliPath) {
    return { installed: false, path: null, version: null, folders: [], how: HOW_TO_INSTALL, foldersNote };
  }

  // Versiyani olamiz, lekin olinmasa ham "topildi" deb aytamiz — faqat versiyasiz.
  // Teskarisi xato bo'lardi: yo'l bor turib "o'rnatilmagan" deyish yolg'on fakt.
  let version = null, versionNote;
  try {
    version = parseVersion(await runFile(cliPath, [CLI.version], { timeout: 12000, env }));
    if (!version) versionNote = 'Versiya chiqishi tanilmadi — CLI bor, lekin versiyasini bilmadim.';
  } catch (e) {
    versionNote = 'Versiyani o‘qiy olmadim: ' + String(e.message || '').slice(0, 120);
  }

  return { installed: true, path: cliPath, version, versionNote, folders, foldersNote };
}

/**
 * Papkani tekshirish: mavjudmi va ichida loyiha belgisi (`.git`/`package.json`) bormi.
 * Xato bo'lsa `{ ok: false, why }` — taxmin bilan tasodifiy papkada ish boshlanmaydi.
 */
function checkFolder(folder) {
  if (!folder) return { ok: false, why: 'Papka aytilmadi — qaysi loyihada ishlashim kerak?' };
  let full;
  try { full = fs.realpathSync(path.resolve(String(folder).replace(/^~(?=$|\/)/, os.homedir()))); }
  catch (_) { return { ok: false, why: `“${folder}” papkasi topilmadi — qaysi loyihada ishlashim kerak?` }; }
  let st;
  try { st = fs.statSync(full); } catch (_) { return { ok: false, why: `“${folder}” o‘qilmadi.` }; }
  if (!st.isDirectory()) return { ok: false, why: `“${folder}” papka emas.` };
  let names = [];
  try { names = fs.readdirSync(full); } catch (_) { return { ok: false, why: `“${folder}” ichini o‘qiy olmadim (ruxsat yo‘q).` }; }
  if (!isProjectFolder(names)) {
    return { ok: false, why: `“${path.basename(full)}” loyihaga o‘xshamaydi (.git ham, package.json ham yo‘q). Qaysi loyihada ishlashim kerak?` };
  }
  return { ok: true, folder: full, git: names.includes('.git') };
}

/**
 * Claude'ga HAQIQIY ish topshirish.
 *
 * `allowWrite` STANDART HOLDA `false`. Nega:
 *   Egasi mashina haydab turib ekranga QARAMAYDI. Ya'ni Claude fayllarni
 *   o'zgartirsa, egasi buni ko'rmaydi va tekshira olmaydi — xato o'zgarish jim
 *   qolib ketadi. Qo'lsiz rejimda eng xavfsiz standart: o'qish va tahlil.
 *   Yozish faqat egasi ATAYLAB so'raganda ("tuzatib qo'ysin", "yozdirgin") yoqiladi
 *   va bu qaror ijrochi qatlamda bir marta tasdiqlanadi (docs/ULASH-mac-claude.md).
 */
async function runTask({
  prompt, folder, onProgress = null,
  timeout = 20 * 60 * 1000,       // 20 daqiqa — shartnomadagi standart
  allowWrite = false,
  budgetUsd = null, model = null, sessionId = null, resume = null,
  cliPath = null, env = process.env, home = os.homedir(),
} = {}) {
  const started = Date.now();
  // Hodisalar ro'yxati HAR CHAQIRUVDA yangi: modul darajasida saqlansa, ikkinchi
  // topshiriq birinchisining fayllarini "o'zim o'zgartirdim" deb hisoblab yuborardi.
  const events = [];
  const say = (phase, text, extra) => {
    if (typeof onProgress === 'function' && text) {
      try { onProgress({ phase, text, ...(extra || {}) }); } catch (_) { /* ovoz yiqilsa ish to'xtamasin */ }
    }
  };
  const fin = (o) => {
    const seconds = Math.round((Date.now() - started) / 1000);
    const full = { ...o, seconds };
    return { ...full, summary: summarizeResult(full) };
  };

  const text = String(prompt || '').trim();
  if (!text) return fin({ ok: false, error: 'Topshiriq matni bo‘sh', output: '', exitCode: null, changed: [] });

  const fc = checkFolder(folder);
  if (!fc.ok) return fin({ ok: false, badFolder: fc.why, error: fc.why, output: '', exitCode: null, changed: [] });

  let bin = cliPath;
  if (!bin) {
    const d = await detect({ home, env });
    if (!d.installed) return fin({ ok: false, notFound: true, how: d.how, error: 'claude CLI topilmadi', output: '', exitCode: null, changed: [] });
    bin = d.path;
  }

  // Ish boshlanishidan OLDINGI git holati: oxirida solishtirib, ROSTDAN nima
  // o'zgarganini bilish uchun. Claude'ning "tuzatdim" degan so'ziga ishonmaymiz.
  const before = fc.git ? await gitChanged(fc.folder) : null;

  const args = buildArgs({ folder: fc.folder, allowWrite, budgetUsd, model, sessionId, resume });
  say('start', allowWrite
    ? 'Claude’ga ish topshirdim, fayl o‘zgartirishga ruxsat berilgan'
    : 'Claude’ga ish topshirdim, faqat o‘qish rejimida');

  const res = await spawnStream(bin, args, {
    cwd: fc.folder, timeout, env,
    // PROMPT ARGUMENT SATRIGA YOPISHTIRILMAYDI — stdin orqali boradi.
    //
    // Nega: ikkita alohida xato oldini olinadi.
    //  (1) SHELL INJECTION. Agar matn `sh -c "claude -p '<matn>'"` ko'rinishida
    //      yopishtirilsa, egasining gapidagi qo'shtirnoq, `$`, backtick yoki `;`
    //      butunlay boshqa buyruqqa aylanib ketadi. Biz `spawn` ni shell'siz
    //      chaqiramiz, matn esa umuman argumentga tushmaydi.
    //  (2) KODLASH. Loyihada aynan shu xato bo'lgan (1.15.0): o'zbekcha matn
    //      skript/buyruq ichiga yozilganda "–" belgisi "вАУ" bo'lib ketgan.
    //      lib/mac-quiet.js dagi `osaArgs` shu sababdan matnni `argv` orqali
    //      beradi. Bu modul xuddi shu ruhda: matn — ma'lumot oqimi, buyruq emas.
    stdin: text,
    onLine: (line) => {
      const ev = parseStreamLine(line);
      if (!ev) return;
      events.push(ev);
      const p = progressFrom(ev);
      if (p) say(p.phase, p.text, p.tool ? { tool: p.tool } : null);
    },
  });

  const result = events.filter(e => e && e.type === 'result').pop() || null;
  const lastText = events.filter(e => e && e.type === 'assistant').map(assistantText).filter(Boolean).pop() || '';

  // O'zgargan fayllar: git bo'lsa DISKDAN, bo'lmasa Claude aytganidan.
  let changed = changedFromEvents(events);
  let changedFrom = 'claude-aytdi';
  if (fc.git) {
    const after = await gitChanged(fc.folder);
    if (after && before) {
      const diff = after.filter(f => !before.includes(f));
      // Agar git biror narsa ko'rsatsa — shu ustun. Bo'sh bo'lsa ham ustun:
      // "Claude Edit chaqirdi, lekin diskda hech narsa o'zgarmadi" ham FAKT.
      changed = diff;
      changedFrom = 'git';
    }
  }

  if (res.timedOut) {
    say('timeout', 'Vaqt tugadi, Claude’ni to‘xtatdim');
    return fin({ ok: false, timedOut: true, changed, changedFrom, output: res.output, exitCode: res.code, text: lastText });
  }
  const ok = !!(result && result.subtype === 'success' && !result.is_error) || (!result && res.code === 0);
  if (!ok) {
    const why = (result && (result.result || result.api_error_status)) || res.errText || `chiqish kodi ${res.code}`;
    say('error', 'Claude ishni tugatmadi');
    return fin({ ok: false, error: String(why).slice(0, 300), changed, changedFrom, output: res.output, exitCode: res.code, text: lastText });
  }
  // Oqimdagi `result` hodisasi allaqachon "tugatdi" deb aytgan bo'lsa qayta aytmaymiz:
  // egasi bir xil gapni ikki marta eshitsa, ilova qotgandek taassurot qoladi.
  if (!result) say('done', 'Claude ishni tugatdi');
  return fin({
    ok: true,
    text: (result && result.result) || lastText,
    changed, changedFrom,
    output: res.output, exitCode: res.code,
    costUsd: result && result.total_cost_usd,
    turns: result && result.num_turns,
    // Keyingi savol shu id bilan `resume` qilinsa Claude oldingi gapni eslaydi.
    sessionId: result && result.session_id,
    // Rad etilgan ishlar: "bajardim" demaslik uchun egasiga ko'rinishi kerak.
    denials: (result && result.permission_denials) || [],
  });
}

/**
 * Qisqa savol-javob — kod O'ZGARTIRMAYDI.
 * Shuning uchun `allowWrite` umuman berilmaydi: bu yo'l faqat o'qish.
 */
async function askQuestion({ question, folder, timeout = 3 * 60 * 1000, onProgress = null,
  sessionId = null, resume = null, cliPath = null, env = process.env, home = os.homedir() } = {}) {
  const q = String(question || '').trim();
  if (!q) return { answer: '', ok: false, error: 'Savol bo‘sh' };
  // Javob OVOZDA o'qiladi, shuning uchun modeldan qisqalik so'raladi.
  const wrapped = q + '\n\n(Javobni o‘zbek tilida, 2-3 jumlada ber. Kod bloki yozma — '
    + 'bu javob ovozda o‘qiladi. Bilmasang “bilmadim” deb ayt.)';
  const r = await runTask({
    prompt: wrapped, folder, onProgress, timeout,
    allowWrite: false, sessionId, resume, cliPath, env, home,
  });
  if (!r.ok) return { answer: '', ok: false, error: r.error || r.badFolder || 'javob olinmadi', summary: r.summary, seconds: r.seconds };
  return { answer: shortAnswer(r.text), ok: true, seconds: r.seconds, verified: false,
    sessionId: r.sessionId,
    note: 'Bu Claude’ning javobi — men uni tekshirmadim.' };
}

/**
 * CLI yo'q bo'lsa — claude.ai ni brauzerda ishlatish.
 *
 * BU YO'L MO'RT va qo'lsiz rejimda TAVSIYA ETILMAYDI. Uch sabab:
 *  (1) FAQAT SAVOL-JAVOBGA yaroqli, kod yozishga YARAMAYDI. Brauzerdagi Claude
 *      egasining Mac'idagi fayllarni ko'rmaydi, test yugurtirmaydi, hech narsani
 *      tuzatmaydi. Ya'ni "Claude'imga kirib testlarni tuzatsin" degan ish bu yo'l
 *      bilan BAJARILMAYDI — faqat "bu xato nimadan bo'ladi" kabi savol o'tadi.
 *  (2) Sahifa tuzilishi (DOM) istalgan kuni o'zgaradi — "matnni shu maydonga yoz"
 *      degan tanlagich ertaga ishlamay qolishi mumkin. Javob kelganini o'qib
 *      tekshirish esa yana ham mo'rt, shuning uchun biz umuman tekshirmaymiz va
 *      `verified: false` bilan HALOL aytamiz.
 *  (3) EGASI MASHINA HAYDAYAPTI. Brauzer oynasi ochilishi uning ekranini egallab,
 *      e'tiborini yo'lda tortadi — bu xavfli. Shuning uchun qo'lsiz rejimda bu yo'l
 *      ishlatilmasligi kerak: `claude` CLI yo'q bo'lsa to'g'risini aytib, ishni
 *      egasi mashinadan tushgandan keyinga qoldirish to'g'ri qaror. Chaqiruvchi
 *      qatlam buni `handsFree: true` bilan belgilaydi.
 */
async function browserFallback({ prompt, handsFree = false, newTab = true } = {}) {
  const text = String(prompt || '').trim();
  if (!text) return { ok: false, verified: false, note: 'Topshiriq matni bo‘sh.' };
  if (handsFree) {
    return { ok: false, verified: false, skipped: 'qolsiz',
      note: 'Qo‘lsiz rejimda brauzer ochilmadi — haydab turganda ekranni egallash xavfli. '
        + 'Claude CLI o‘rnatilgandan keyin bu ish ekransiz bajariladi.' };
  }
  if (!browser) return { ok: false, verified: false, note: 'Brauzer moduli yuklanmadi (bu yo‘l faqat macOS’da).' };
  try {
    const opened = await browser.openUrl({ url: 'https://claude.ai/new', newTab });
    // Matn JS orqali qo'yiladi. mac-browser.js `js()` kodni AppleScript `argv`
    // orqali beradi, shuning uchun o'zbekcha matn kodlashda buzilmaydi; matnni
    // esa biz JSON.stringify bilan JS satriga aylantiramiz — qo'shtirnoq va
    // yangi satr kodga aylanib ketmasligi uchun.
    const js = `(function(){
      var box = document.querySelector('div[contenteditable="true"]') || document.querySelector('textarea');
      if (!box) return 'maydon-topilmadi';
      var t = ${JSON.stringify(text)};
      if (box.tagName === 'TEXTAREA') { box.value = t; }
      else { box.focus(); box.textContent = t; }
      box.dispatchEvent(new Event('input', { bubbles: true }));
      return 'yozildi';
    })()`;
    const out = String(await browser.js(js)).trim();
    if (!/yozildi/.test(out)) {
      return { ok: false, verified: false, url: opened.url,
        note: 'claude.ai ochildi, lekin matn maydoni topilmadi — sahifa tuzilishi o‘zgargan bo‘lishi mumkin. Matnni o‘zingiz qo‘yib yuborishingiz kerak.' };
    }
    return { ok: true, verified: false, url: opened.url, onlyQuestions: true,
      note: 'Matnni claude.ai sahifasiga yozdim, lekin YUBORMADIM va javob kelganini TEKSHIRMADIM. '
        + 'Yuborish tugmasini o‘zingiz bosing. Bu yo‘l faqat SAVOL-JAVOBGA yaroqli: '
        + 'brauzerdagi Claude kompyuterdagi fayllarni ko‘rmaydi, kod yozdirib bo‘lmaydi.' };
  } catch (e) {
    return { ok: false, verified: false, note: 'claude.ai ochilmadi: ' + String(e.message || '').slice(0, 200) };
  }
}

// ---------- jarayon yordamchilari ----------

async function gitChanged(folder) {
  try {
    const out = await runFile('git', ['status', '--porcelain'], { timeout: 20000, cwd: folder });
    return parseGitStatus(out);
  } catch (_) { return null; }  // git yo'q yoki repo buzuq — bilmaslik, bo'sh ro'yxat emas
}

/**
 * Jarayonni ishga tushirib chiqishni SATRLAB o'qish.
 *
 * Nega satrlab: stream-json har hodisani alohida satrda beradi. Butun chiqishni
 * oxirida bir yo'la o'qisak, egasi 20 daqiqa jim qolardi — ya'ni "qotib qoldi"
 * degan taassurot. Satr kelishi bilan `onLine` chaqiriladi.
 *
 * Timeout: avval SIGTERM (jarayon o'zini yig'ib olsin), 5 soniyadan keyin SIGKILL.
 * Natijada `timedOut: true` — chaqiruvchi "bajardim" deb aytmaydi.
 */
function spawnStream(bin, args, { cwd, timeout, env, stdin, onLine }) {
  return new Promise((resolve) => {
    let child;
    try {
      // `shell: false` — ATAYLAB. Shell bo'lsa matn va yo'llar qayta tahlil qilinardi.
      child = spawn(bin, args, { cwd, env, shell: false, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (e) {
      return resolve({ output: '', errText: String(e.message || 'ishga tushmadi'), code: null, timedOut: false });
    }
    let output = '', errText = '', buf = '', timedOut = false, done = false;
    const finish = (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer); clearTimeout(killer);
      if (buf.trim()) { try { onLine(buf); } catch (_) {} }
      resolve({ output, errText: errText.slice(0, 2000), code, timedOut });
    };
    let killer = null;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGTERM'); } catch (_) {}
      killer = setTimeout(() => { try { child.kill('SIGKILL'); } catch (_) {} }, 5000);
    }, Math.max(5000, Number(timeout) || 0));

    child.stdout.on('data', (d) => {
      const s = String(d);
      output += s;
      // Chiqish cheksiz o'smasin: 20 daqiqalik ish yuzlab megabayt bo'lishi mumkin.
      if (output.length > 4 * 1024 * 1024) output = output.slice(-2 * 1024 * 1024);
      buf += s;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        try { onLine(line); } catch (_) { /* bitta satr xatosi oqimni to'xtatmasin */ }
      }
    });
    child.stderr.on('data', (d) => { errText += String(d); if (errText.length > 40000) errText = errText.slice(-20000); });
    child.on('error', (e) => { errText += String(e.message || ''); finish(null); });
    child.on('close', (code) => finish(code));

    // Promptni stdin orqali berib, oqimni YOPAMIZ: yopilmasa CLI yana matn
    // kutib cheksiz turib qolardi (klassik "qotish" sababi).
    try { child.stdin.end(stdin == null ? '' : String(stdin)); } catch (_) {}
  });
}

module.exports = {
  // shartnomadagi to'rtlik
  detect, runTask, askQuestion, browserFallback,
  // sof mantiq — test aynan shularni tekshiradi
  cliCandidates, pickCliPath, parseVersion, isProjectFolder, projectFolders,
  buildArgs, parseStreamLine, progressFrom, assistantText,
  changedFromEvents, parseGitStatus, clampWords, summarizeResult, shortAnswer,
  checkFolder,
  CLI, TOOL_SAY, TOOL_WRITES, HOW_TO_INSTALL,
};
