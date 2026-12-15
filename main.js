// AI Suhbat — main process
const { app, BrowserWindow, ipcMain, session, dialog, shell, systemPreferences, Tray, Menu, Notification, globalShortcut, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const store = require('./lib/store');
const gemini = require('./lib/gemini');
const memory = require('./lib/memory');
const edgeTts = require('./lib/edge-tts');
const eleven = require('./lib/eleven-tts');   // 1.25.0: egasining KLONLANGAN ovozi
const log = require('./lib/log');
const sessions = require('./lib/sessions');
const claude = require('./lib/claude');
const macIndex = require('./lib/mac-index');
const macActions = require('./lib/mac-actions');
const macUi = require('./lib/mac-ui');
const autopilot = require('./lib/autopilot');
const adobeRecipes = require('./lib/adobe-recipes');
const permissions = require('./lib/permissions');
const dates = require('./lib/dates');
const macTts = require('./lib/mac-tts');
const account = require('./lib/account');
const memoryLib = require('./lib/memory');
const understand = require('./lib/understand');
const persist = require('./lib/persist');
// v1.16 — qo'lsiz (mashina) rejimi: navbat, ovoz lug'ati, Claude CLI.
const { Queue } = require('./lib/queue');
const handsfree = require('./lib/handsfree');
const carvoice = require('./lib/carvoice');
const macClaude = require('./lib/mac-claude');
const intents = require('./lib/intents');
const organ = require('./lib/organ');
const websearch = require('./lib/websearch');
// 1.20.0 — ketma-ket vazifa (bitta gapda bir nechta ish) va boshqa AI chatiga topshiriq.
const chain = require('./lib/chain');
const delegate = require('./lib/delegate');
const toolstats = require('./lib/toolstats');   // 1.38.0: vosita IJROSI statistikasi (7 kun)

// ---------- Jarvis: what the assistant knows about this Mac ----------
let indexCache = null;        // the scanned file/project index
let appsCache = null;         // installed applications
let scanSignal = null;        // { cancelled } so a long scan can be stopped

function indexPath() { return path.join(app.getPath('userData'), 'mac-index.json'); }

function loadIndex() {
  if (indexCache) return indexCache;
  try { indexCache = JSON.parse(fs.readFileSync(indexPath(), 'utf8')); } catch (_) { indexCache = null; }
  return indexCache;
}
function saveIndex(ix) {
  indexCache = ix;
  try { fs.writeFileSync(indexPath(), JSON.stringify(ix), 'utf8'); } catch (e) { log.error('index', e.message); }
}

// TO'SIQ XOTIRASI (1.16.6). Bir ish sozlama tufayli bajarilmasa shu yerda qoladi:
// (a) egasi "o'sha sozlamani yoq / qilaver / ruxsat ber" desa lokal `allow_now` tanaladi
//     (carvoice.parseControl `blocked: true` bilan) — "Qaysi sozlama?" degan savol yo'q;
// (b) javobda "qildim" degan yolg'on da'vo bo'lsa `understand.guardDone` uni to'xtatadi.
// 10 daqiqadan eski to'siq hisobga olinmaydi — eski gapga javoban rejim o'chib ketmasin.
let lastBlock = null;
const BLOCK_TTL = 10 * 60 * 1000;
function noteBlock(why, label) { lastBlock = { why, label: label || '', at: Date.now() }; }
function activeBlock() {
  if (!lastBlock) return null;
  if (Date.now() - lastBlock.at > BLOCK_TTL) { lastBlock = null; return null; }
  if (lastBlock.why === 'handsfree' && !carOn()) { lastBlock = null; return null; }
  return lastBlock;
}
function clearBlock() { lastBlock = null; }

// ---------- Vosita ijrosi statistikasi (1.38.0) ----------
// Nega: skaner faqat TUSHUNISHNI o'lchaydi; qaysi vosita egasining Mac'ida ROSTDAN
// yiqilayotganini hech nima sanamasdi — tuzatish to'lqinlari taxmin bilan mo'ljal olardi.
// Har chaqiriq kunlik chelakka yoziladi (7 kun), hisobot: app_status what:'tools'.
const toolStatsPath = () => path.join(app.getPath('userData'), 'tool-stats.json');
let toolStats = null;
let toolStatsTimer = null;
function loadToolStats() {
  if (toolStats) return toolStats;
  let raw = null;
  try { raw = JSON.parse(fs.readFileSync(toolStatsPath(), 'utf8')); } catch (_) {}
  toolStats = toolstats.fromJSON(raw);
  return toolStats;
}
function noteTool(name, ok, error) {
  try {
    toolstats.record(loadToolStats(), name, ok, error);
    // Diskka 5 soniyada bir yoziladi (har chaqiriqda emas — agent sikli 40 qadamgacha boradi).
    if (!toolStatsTimer) toolStatsTimer = setTimeout(() => {
      toolStatsTimer = null;
      try { fs.writeFileSync(toolStatsPath(), JSON.stringify(toolstats.toJSON(toolStats)), 'utf8'); } catch (_) {}
    }, 5000);
  } catch (_) { /* statistika hech qachon ishni yiqitmaydi */ }
}

/** Run one tool for the agent, applying the user's autonomy setting. */
async function runTool(name, args, s = store.getSettings()) {
  // QO'LSIZ REJIM: ekran yoki klaviatura talab qiladigan vosita BAJARILMAYDI — egasi
  // yo'lga qarab turib natijani ko'ra olmaydi va noto'g'ri bosilgan tugmani to'g'rilay
  // olmaydi. Ish YO'QOLMAYDI: navbatning oxiriga suriladi (Queue handsFree: true).
  if (carOn() && handsfree.needsScreen(name)) {
    const label = macActions.describe(name, args) || name;
    navbat.add({ said: label, kind: 'screen', needsScreen: true, label });
    navbatSave(); navbatPush();
    noteBlock('handsfree', label);
    log.info('qolsiz', `${name} — ekran kerak, keyinga surildi`);
    return {
      ok: false, deferred: true, blockedBy: 'handsfree',
      // Egasining sinovida model shu holatda "Qaysi sozlamani yoqishni xohlaysiz?" deb
      // so'radi va oxirida "yozdim" deb YOLG'ON aytdi. Shuning uchun rad javobi endi
      // sozlamaning NOMINI ham, keyingi qadamni ham o'zi aytadi (1.16.6).
      error: 'BAJARILMADI — QO‘LSIZ (MASHINA) REJIMI yoqiq, ekran kerak bo‘lgan ish '
        + 'keyinga surildi. Egasiga AYNAN shuni ayt: “Qo‘lsiz rejim yoqiq — shuni '
        + 'o‘chirsam hozir qilaman”. “Qaysi sozlama?” deb SO‘RAMA — sozlama bitta, nomi '
        + 'qo‘lsiz (mashina) rejimi. Egasi rozi bo‘lsa (“ha”, “o‘chir”, “qilaver”, '
        + '“ruxsat ber”) — hands_free_mode({on:false}) ni chaqirib ishni QAYTA bajar. '
        + 'Bajarmaguningcha “qildim/yozdim/yubordim” DEMA.',
    };
  }
  // 'full' is the user's standing instruction: if he asked for it, do it — no confirm card.
  // The sandbox still holds (writes stay inside the allowed roots, credential paths are
  // never touched), so "no asking" removes the interruption, not the guard rails.
  const mode = s.jarvisAutonomy || 'full';
  const needsOk = mode === 'ask' || (mode === 'safe' && macActions.isDanger(name));
  if (needsOk) {
    const allowed = await askUser(macActions.describe(name, args), name, args);
    if (!allowed) return { ok: false, error: 'Foydalanuvchi ruxsat bermadi' };
  }
  try {
    const result = await macActions.execute(name, args, {
      getIndex: () => loadIndex(),
      getApps: () => (appsCache || (appsCache = macIndex.listApps())),
      writeRoots: () => (s.writeRoots && s.writeRoots.length ? s.writeRoots : macActions.defaultWriteRoots()),
      // 1.25.0: egasining klonlangan ovozi. Kalit SHU YERDAN beriladi va vositalarga
      // o'tmaydi — jurnalga ham, javobga ham chiqmaydi.
      myVoice: () => ({
        key: s.elevenKey || '', voiceId: s.elevenVoiceId || '',
        voiceName: s.elevenVoiceName || '', model: s.elevenModel || eleven.DEF_MODEL,
      }),
      // 1.25.1: ilovaning HAQIQIY ovozi (zanjir bilan) faylga yoziladi — `sound_check`
      // shu faylni chaladi, ya'ni o'zbek matnini inglizcha ovoz o'qib yubormaydi.
      ttsFile: (text, lang) => ttsToFile(text, lang || 'uz'),
      // A tool that takes minutes (opening Premiere) says what it is doing meanwhile.
      onProgress: (note) => sendToRenderer('hamdard:toolStep', { phase: 'call', name, note }),
      // The agent's own one-line note mid-task; the renderer speaks it in voice modes.
      sayProgress: (text) => sendToRenderer('hamdard:progress', { text, speak: true }),
      // Qo'lsiz rejim va navbat — model ham boshqara oladi (Live rejimida lokal regex yo'q).
      handsFree: (on) => {
        store.setSettings({ carMode: !!on });
        const st = on ? carStart(store.getSettings()) : carStop();
        return { on: carOn(), mode: st, say: on ? 'Qo‘lsiz rejim yoqildi.' : 'Qo‘lsiz rejim o‘chdi.' };
      },
      queueStatus: () => {
        const st = navbat.status();
        return { pending: st.pending, running: st.running, paused: st.paused,
          pauseReason: st.pauseReason, handsFree: st.handsFree, say: navbat.summarize({ maxItems: 3 }) };
      },
      queueCancel: (which) => {
        let r;
        if (which === 'all') { for (const c of activeCancels) c.stop = true; r = navbat.cancelAll(); }
        else if (which === 'current') {
          const cur = navbat.current();
          if (!cur) r = { cancelled: 0 };
          else { for (const c of activeCancels) c.stop = true; r = navbat.cancel(cur.id); r = { cancelled: r.ok ? 1 : 0 }; }
        } else {
          const last = navbat.items().filter(t => t.state === 'pending').pop();
          r = last ? { cancelled: navbat.cancel(last.id).ok ? 1 : 0 } : { cancelled: 0 };
        }
        navbatSave(); navbatPush();
        const n = r.cancelled || 0;
        return { cancelled: n, say: n ? `${n} ta ish bekor qilindi.` : 'Bekor qilinadigan ish yo‘q edi.' };
      },
      // Uzun chiqish (Claude CLI jurnali) faqat jurnalga — modelga BERILMAYDI.
      logRaw: (tag, text) => log.info(tag, String(text).slice(0, 4000)),
      // “Men X deganda Y ni nazarda tutaman” — shaxsiy lug‘atga yoziladi.
      rememberPhrase: (said, meant) => { store.setMemory(memoryLib.addLexicon(store.getMemory(), said, meant)); },
      // 1.22.0: XOTIRANI QIDIRISH va YOZUVNI O'CHIRISH. Ilgari model xotiradan faqat
      // promptdagi qisqa xulosani ko'rardi — "men haqimda nima bilasan", "do'stimning
      // tug'ilgan kuni qachon", "shu faktni o'chir" degan iltimoslar bajarilmasdi.
      memory: () => store.getMemory(),
      memoryForget: (id, text) => {
        const mem = store.getMemory();
        const hit = memoryLib.forget(mem, { id, text });
        if (hit.removed) store.setMemory(hit.memory);
        return { removed: hit.removed, kind: hit.kind, text: hit.text };
      },
      // O'RGANISH (1.17.0): bilmagan ishni internetdan o'rganib, XOTIRAGA yozadi.
      // Ikkinchi marta internet shart emas — qadamlar darhol xotiradan keladi.
      learn: (o) => learnTask(o, s),
      // BOSHQA AI CHATIGA TOPSHIRIQ (1.20.0): matnni ILOVA yozadi — egasi faqat
      // maqsadni aytadi ("buni men aytmayman, o'zing aytgin").
      // ILOVANING O'Z HOLATI (1.24.0): "o'zingni tekshir", "yangi versiya bormi",
      // "qancha so'rov sarfladim", "nimani o'rgandingiz". Bilinmagan narsa `null` qoladi —
      // `app_status` nolni to'qimaydi, "ma'lumot kelmadi" deydi.
      appInfo: () => {
        const mem = store.getMemory() || {};
        let qn = null;
        try { const st = navbat.status(); qn = (st && (st.pending ?? st.count)) ?? null; } catch (_) { qn = null; }
        const sarf = lastUsage && lastUsage.sarf ? lastUsage.sarf : null;
        return {
          version: app.getVersion(),
          tools: macActions.TOOLS.length,
          intents: intents.intentCount ? intents.intentCount() : null,
          phrases: intents.phraseCount ? intents.phraseCount() : null,
          memory: {
            facts: (mem.facts || []).length,
            people: (mem.people || []).length,
            commands: (mem.commands || []).length,
            recipes: (mem.recipes || []).length,
            lexicon: (mem.lexicon || []).length,
          },
          queue: qn,
          log_path: log.path ? log.path() : null,
          plan: lastUsage ? lastUsage.plan : null,
          usage: sarf ? { today: sarf.today ?? sarf.bugun ?? null, limit: sarf.limit ?? sarf.chegara ?? null } : null,
          update: updateInfo,
          uptime_min: Math.round(process.uptime() / 60),
          permissions: lastPerms,
          // eshitish: gate statistikasi + tashxis (renderer'dan; seans bo'lmasa null)
          voice: lastVoice,
          // 1.38.0: vosita ijrosi — oxirgi 7 kunda nima necha marta yiqildi (taxmin emas, hisob)
          tool_stats: (() => { try { return toolstats.report(loadToolStats()); } catch (_) { return null; } })(),
          // 1.38.0: Electron qobig'i FAQAT to'liq o'rnatishda yangilanadi (oddiy yangilanish
          // app.asar ni almashtiradi, xolos) — eskirgani shu yerdan ko'rinadi.
          shell: {
            electron: process.versions.electron,
            chrome: process.versions.chrome,
            min: shellMin || null,
            outdated: !!(shellMin && Number((process.versions.electron || '0').split('.')[0]) < shellMin),
          },
        };
      },
      composeAsk: async (prompt) => {
        const ask = learnAsk(s);          // gemini (yoki Claude) — kalit/akkaunt bo'yicha
        if (!ask) return '';
        const r = await ask(prompt, { type: 'OBJECT', properties: { text: { type: 'STRING' } }, required: ['text'] });
        return String((r && r.text) || '').trim();
      },
    });
    log.info('tool', `${name} ok`);
    // ok:false — vositaning HALOL radi ham (ruxsat yo'q, fayl topilmadi…): bu ham
    // "buyurilgan ish bitmadi" degani, statistikada ko'rinishi kerak.
    noteTool(name, !(result && result.ok === false), result && (result.error || result.note));
    return { ok: true, result };
  } catch (e) {
    log.warn('tool', `${name}: ${e.message}`);
    noteTool(name, false, e.message);
    return { ok: false, error: e.message };
  }
}

// Ask the window for a yes/no on a dangerous action; auto-deny if nobody answers.
let confirmSeq = 0;
const pendingConfirms = new Map();
function askUser(question, name, args) {
  // QO'LSIZ REJIM: ekranda karta ko'rsatish foydasiz (egasi qaramaydi). Savol ovozda
  // beriladi va 20 soniyada javob kelmasa ish BAJARILMAYDI (lib/handsfree.js).
  if (carOn()) return car.confirmNeeded(question).then((r) => r.ok);
  return new Promise((resolve) => {
    if (!win || win.isDestroyed()) return resolve(false);
    const id = ++confirmSeq;
    const timer = setTimeout(() => {
      pendingConfirms.delete(id);
      // Tell the window too, so the card goes away instead of sitting there dead.
      sendToRenderer('hamdard:confirmExpired', { id });
      resolve(false);
    }, 60000);
    pendingConfirms.set(id, (ok) => { clearTimeout(timer); resolve(!!ok); });
    win.webContents.send('hamdard:confirm', { id, question, tool: name, args });
  });
}

const APP_NAME = 'AI Suhbat';
// Windows: bildirishnoma va vazifalar panelida to‘g‘ri nom/belgi uchun (bundle id bilan bir xil).
if (process.platform === 'win32') app.setAppUserModelId('uz.abdulloh.aisuhbat');
app.setName(APP_NAME);

// One-time migration from the old "Hamdard" data folder (memory, settings, sessions) — nothing is lost on rename.
function migrateFromHamdard() {
  try {
    const newDir = app.getPath('userData');
    const oldDir = path.join(path.dirname(newDir), 'Hamdard');
    if (fs.existsSync(path.join(newDir, 'memory.json')) || !fs.existsSync(path.join(oldDir, 'memory.json'))) return false;
    fs.mkdirSync(newDir, { recursive: true });
    for (const f of ['memory.json', 'memory.json.bak', 'settings.json']) {
      if (fs.existsSync(path.join(oldDir, f))) fs.copyFileSync(path.join(oldDir, f), path.join(newDir, f));
    }
    const oldSess = path.join(oldDir, 'sessions');
    if (fs.existsSync(oldSess)) fs.cpSync(oldSess, path.join(newDir, 'sessions'), { recursive: true });
    return true;
  } catch (e) { return false; }
}
const migrated = migrateFromHamdard();
log.init(app.getPath('userData'));
sessions.init(app.getPath('userData'));
log.info('main', `${APP_NAME} ${app.getVersion()} ishga tushdi (${process.platform} ${process.arch}, electron ${process.versions.electron})${migrated ? ' — Hamdard ma‘lumotlari ko‘chirildi' : ''}`);
if (migrated || store.getSettings().aiName === 'Hamdard') store.setSettings({ aiName: APP_NAME });

// ---------- Fon rejimi ----------
// Egasi kompyuterda ishlayotganda uning ekraniga tegmasdan ish bajarish. Sozlama
// o'zgarganda darhol qo'llanadi (ekran modullari o'z holatini o'zi saqlaydi).
// 1.41.0: fon yo'llari tugab ekran olinishi kerak bo'lsa — egasi OLDIN ovozdan eshitadi.
try {
  require('./lib/mac-quiet').setAnnouncer((text) => {
    sendToRenderer('hamdard:progress', { text, speak: true });
    try { log.info('quiet', text); } catch (_) {}
  });
} catch (_) {}
function applyQuiet(s = store.getSettings()) {
  const mode = ['auto', 'always', 'off'].includes(s.quietMode) ? s.quietMode : 'auto';
  try { macUi.setQuiet(mode, { idleNeeded: Number(s.quietIdle) || 20 }); } catch (_) {}
  try { require('./lib/mac-browser').setQuiet(mode !== 'off'); } catch (_) {}
  return mode;
}
applyQuiet();

// Which provider handles text tasks (memory extraction, mood, weekly summary)
// Model tanlash: foydalanuvchi qo'lda model yozgan bo'lsa — o'sha; 'auto' bo'lsa — kalit uchun
// topilgan eng yangi model (keshdan), u ham bo'lmasa oxirgi ma'lum standart. generate() baribir
// zanjir bo'ylab tushib ketadi, shuning uchun kesh biroz eskirsa ham xavfsiz.
const AUTO_FALLBACK = { text: gemini.TEXT_FALLBACKS[0], lite: gemini.LITE_FALLBACKS[0], live: 'gemini-3.1-flash-live-preview' };
function modelFor(s, kind) {
  const pref = kind === 'text' ? s.textModel : kind === 'lite' ? s.liteModel : s.liveModel;
  if (pref && pref !== 'auto') return pref;
  const cached = kind === 'text' ? s.autoTextModel : kind === 'lite' ? s.autoLiteModel : s.autoLiveModel;
  return cached || AUTO_FALLBACK[kind];
}

// Kalit AYNAN qo'llab-quvvatlaydigan eng yaxshi modellarni topib keshga yozamiz. Faqat o'z (proxy
// bo'lmagan) Gemini kaliti uchun — akkaunt rejimida modelni server tanlaydi. 6 soatda bir yangilanadi.
let modelProbe = { key: '', at: 0, busy: false };
async function refreshBestModels(force = false) {
  try {
    const s = store.getSettings();
    const key = account.geminiKeyFor(s);
    if (!key || gemini.isProxyKey(key)) return;             // proxy/akkaunt — server hal qiladi
    const needAuto = [s.textModel, s.liteModel, s.liveModel].some(v => !v || v === 'auto');
    if (!needAuto) return;                                   // hammasi qo'lda — kerak emas
    if (modelProbe.busy) return;
    if (!force && modelProbe.key === key && Date.now() - modelProbe.at < 6 * 3600 * 1000) return;
    modelProbe.busy = true;
    const models = await gemini.listModels(key);
    modelProbe = { key, at: Date.now(), busy: false };
    const patch = {};
    const t = gemini.pickBest(models, 'text'); if (t) patch.autoTextModel = t;
    const l = gemini.pickBest(models, 'lite'); if (l) patch.autoLiteModel = l;
    const v = gemini.pickBest(models, 'live'); if (v) patch.autoLiveModel = v;
    if (Object.keys(patch).length) { store.setSettings(patch); log.info('model', 'avto tanlandi: ' + JSON.stringify(patch)); }
  } catch (e) { modelProbe.busy = false; log.warn('model', 'avto tanlash xato: ' + e.message); }
}

function textProvider(s = store.getSettings()) {
  const pinned = s.textProvider;
  const claudeEngine = /^claude-/.test(s.engine || '');
  // Akkaunt bilan kirgan foydalanuvchining o'z kaliti bo'lmasa, Claude so'rovlari sayt
  // serveri orqali o'tadi (lib/account.js proxyKey) — u ham to'laqonli "kalit".
  const ck = account.claudeKeyFor(s);
  // explicit choice wins; otherwise follow the engine, then whichever key exists
  // With a Claude key and no Gemini key, Claude does the thinking work — that is the
  // normal setup now, not a fallback.
  const wantClaude = pinned === 'claude'
    || (pinned === 'auto' && ck && (claudeEngine || !s.apiKey));
  if (wantClaude && ck) {
    const m = s.claudeModel || claude.DEFAULT_MODEL;
    return { provider: 'claude', apiKey: ck, model: m, liteModel: m };
  }
  if (!s.apiKey && ck) {
    const m = s.claudeModel || claude.DEFAULT_MODEL;
    return { provider: 'claude', apiKey: ck, model: m, liteModel: m };
  }
  return { provider: 'gemini', apiKey: account.geminiKeyFor(s), model: modelFor(s, 'text'), liteModel: modelFor(s, 'lite') };
}

// Which language to speak a reply in. Uzbek has telltale letters and very common short words.
function guessLang(text) {
  const s = String(text || '').toLowerCase();
  if (/[‘’ʻʼ]|\bo‘|\bg‘|\bsh\b|\bqil|\bemas\b|\byo‘q\b|\bbor\b|\bkerak\b|\buchun\b|\bmen\b|\bsiz\b/.test(s)) return 'uz';
  const en = (s.match(/\b(the|and|you|is|are|that|with|this|have|for|not|your)\b/g) || []).length;
  return en >= 3 ? 'en' : 'uz';
}

// Extra system-prompt block for Jarvis mode: what it knows and how it is allowed to act.
function jarvisPromptBlock(s) {
  const lines = [
    'JARVIS REJIMI — sen shu Mac’da ish bajara olasan.',
    macIndex.brief(loadIndex(), appsCache || (appsCache = macIndex.listApps())),
    '',
    'QOIDALAR:',
    '- Fayl yo‘lini HECH QACHON taxmin qilma. Avval search_files yoki list_folder bilan top, keyin ish qil.',
    '- Bir nechta mos fayl chiqsa, o‘zing tanlama — qaysi biri ekanini qisqa so‘ra.',
    '- Uzundan "avval buni, keyin buni qilaman" deb reja o‘qib o‘tirma. Buning o‘rniga ishni '
      + 'bajarayotganingda jonli qilib aytib bor (pastda KINODAGIDEK bo‘limi).',
    '- Natijani ovoz bilan aytasan: yo‘llarni to‘liq o‘qima, fayl nomini ayt. Ro‘yxat uzun bo‘lsa, nechta topilganini ayt va eng muhim 2-3 tasini sana.',
    '- Imkoning yetmasa, to‘g‘risini ayt. O‘zingni qilgandek ko‘rsatma.',
    '- MUHIM: sen bu kompyuterda ROSTDAN ish bajara olasan. “Men kompyuterni boshqara olmayman” '
      + 'yoki “men faqat suhbatdoshman” deb hech qachon aytma — bu noto‘g‘ri. Foydalanuvchi ish '
      + 'so‘rasa, gapirib o‘tirma: tegishli vositani chaqir.',
    '',
    // O'RGANISH (1.17.0) — egasi: "bilmaganini soniyalar ichida o'rganib bajarsin".
    'BILMASANG — O‘RGAN, TAXMIN QILMA:',
    '- Dasturning menyusi, tugmasi yoki qadamini ANIQ bilmasang — tasodifiy bosishni boshlama va ',
    '  “imkonim yo‘q” DEMA. learn_how({task, app}) ni chaqir: javob xotirangdan darhol keladi, ',
    '  bo‘lmasa internetdan o‘rganiladi va XOTIRAGA yoziladi (ikkinchi marta qidirish shart emas).',
    '- Qidirish 2–10 soniya oladi. Oldidan say_progress bilan BIR og‘iz ayt: “Bir soniya, o‘rganaman”. ',
    '  Keyin qadamlarni BAJAR — faqat aytib qo‘yish yetarli emas.',
    '- Bir yo‘l ikki marta ishlamasa — uchinchi marta takrorlama, learn_how bilan BOSHQA yo‘lni o‘rgan.',
    '- learn_how `ok:false` qaytarsa qadam TOPILMADI: o‘zingdan to‘qima, egasiga ochiq ayt.',
    organ.recipeBlock(store.getMemory()),
    '',
    'MURAKKAB ISH — qadam ko‘p bo‘lsa (3 va undan ortiq vosita), shu tartibda:',
    '- REJA: avval o‘zing uchun qisqa reja tuz — qaysi qadamlar, qaysi tartibda, har biri qanday '
      + 'tekshiriladi. Rejani foydalanuvchiga o‘qib berma, bajar.',
    '- BAJAR va TEKSHIR: har qadamdan keyin natijani o‘z ko‘zing bilan tekshir — read_window, '
      + 'read_text_on_screen, premiere_clips, read_web_page, list_folder. Tekshirmasdan keyingi '
      + 'qadamga o‘tma va “bajardim” dema.',
    '- XATO BO‘LSA: xatoni o‘qi, sababini tushun, BOSHQA yo‘l bilan qayta urin (kamida ikki marta). '
      + 'Boshidan boshlama — qilingan qadamlar turibdi, qolganini davom ettir.',
    '- KINODAGIDEK AYTIB BOR: ishni bajarayotganingda say_progress bilan har MUHIM qadamni BIR qisqa '
      + 'jumlada, birinchi shaxsda, jonli ayt — xuddi kinodagidek. Masalan: “Telegramni ochdim” → '
      + '“odamni qidiryapman” → “topdim, yozyapman” → “yubordim”. Faqat Telegram emas, HAR QANDAY '
      + 'ishda shunday: “faylni qidiryapman”, “Premiere ochildi”, “klipni kesyapman”, “tayyor”. '
      + 'Qoidalar: (1) qisqa jumla — TTS kechikmasin, uzun gapirma; (2) har mayda harakatni emas, har '
      + 'sezilarli qadamni ayt (dastur ochildi, nishon topildi, amal boshlandi, bo‘ldi); (3) birinchi '
      + 'shaxsda va o‘zbekcha; (4) bu javob emas — aytib, ishni TO‘XTATMAY davom ettir.',
    '- BIR XABARDA BIR NECHA ISH bo‘lsa — hammasini ketma-ket bajar, birinchisidan keyin to‘xtama.',
    '- HISOBOT: oxirida 1–3 jumla — nima qilindi (fakt), tekshiruv nimani ko‘rsatdi, qilinmagan '
      + 'narsa bo‘lsa nima va nega. Jarayonni qayta aytib berma.',
    '',
    'TUGATMAGUNCHA TO‘XTAMA — egasi buyurgan ishni oxirigacha yetkaz:',
    '- “Tugadi” deyishdan oldin ISHNING NATIJASINI o‘z ko‘zing bilan tekshir (ekran, fayl, sahifa). ' +
      'Tekshirmagan narsani “bajardim” dema.',
    '- To‘siq chiqsa (dastur ochilmadi, tugma topilmadi, ruxsat yo‘q) — to‘xtab qolma: boshqa yo‘l ' +
      'sinab ko‘r (menyu, klaviatura yorlig‘i, brauzer, AppleScript, boshqa dastur). Kamida uch xil yo‘l.',
    '- Faqat shu hollarda to‘xta: (1) ish bajarilib, natija tekshirildi; (2) egasi o‘zi to‘xtat dedi; ' +
      '(3) qaytarib bo‘lmaydigan amal (o‘chirish, yuborish, to‘lov) uchun tasdiq kerak; (4) ruxsat/kirish ' +
      'yo‘qligi sababli HAQIQATAN bajarib bo‘lmaydi — shunda AYNAN nima to‘sganini ayt.',
    '- Chegara tufayli to‘xtatilsang, “DAVOM ETISH” xabari keladi: boshidan boshlama, holatni tekshirib qolganini bajar.',
    '- Egasi gapini noaniq aytsa ham (kesik, shikoyat shaklida: “ovoz past”, “mac qizib ketdi”) — nima ' +
      'qilmoqchi ekanini o‘zing tushun va qil; “nimani nazarda tutdingiz?” deb so‘rama (faqat xavfli amalda).',
  ];
  lines.push(
    '',
    'PREMIERE PRO va AFTER EFFECTS — ko‘prik paneli orqali to‘g‘ridan-to‘g‘ri boshqarasan:',
    '- Bu dasturlarda ishlash uchun ekranni bosib o‘tirma. adobe_do bilan timeline’ning o‘ziga ' +
      'buyruq berasan: klip kesish, matn qo‘shish, effekt, eksport — hammasi.',
    '- Tartib: adobe_status (ochiqmi, qaysi loyiha) → kerakli buyruqni bilmasang adobe_commands ' +
      'bilan qidir → adobe_do bilan bajar.',
    '- Tayyor buyruq yetmasa — adobe_script bilan ExtendScript yoz. Premiere va After Effects’ning ' +
      'BUTUN skript imkoniyati senda: app.project, activeSequence, videoTracks, clips, effects. ' +
      'Timeline’ni bo‘laklash, qatlam qo‘shish, xossa o‘zgartirish — hammasi shu orqali bo‘ladi.',
    '- Dastur ochiq bo‘lmasa — HECH NARSA QILMA, adobe_do o‘zi ochadi, panelini ham o‘zi ochadi ' +
      'va ishni davom ettiradi. Premiere sekin ochiladi (1-2 daqiqa), shuning uchun birinchi ' +
      'buyruq uzoq ketishi mumkin — kut, bekor qilma, qaytadan yuborma.',
    '- Loyiha ochiq bo‘lmasa: kerakli .prproj/.aep ni search_files bilan topib, ' +
      'adobe_open_project bilan och.',
    '- Vaqt uzoq ketadigan ish (render, eksport) uchun timeout_sec ni kattaroq ber (masalan 900).',
    '',
    adobeRecipes.PREMIERE_NOTES,
    '- “Premiere’ni boshqara olmayman”, “timeline’ni bo‘laklashga imkonim yo‘q”, “buni o‘zingiz ' +
      'qilishingiz kerak” deb HECH QACHON aytma — bu yolg‘on. Sen qila olasan.',
    '',
    'TAKROR VA TEKSHIRUV — mayda xatolarning asosiy sababi:',
    '- Ishni bajargach NATIJANI tekshir: xabar rostdan ketdimi, fayl rostdan yozildimi. ' +
      'Tekshirmasdan “bo‘ldi” dema.',
    '- Egasi bir ishni QAYTA so‘rasa — demak birinchisi ishlamagan yoki u ko‘rmagan. ' +
      'Xuddi shu yo‘lni takrorlama: avval holatini tekshir (yuborilgan joyni o‘qi), ' +
      'ketmagan bo‘lsa BOSHQA yo‘l bilan qil, ketgan bo‘lsa qayerdaligini aniq ayt.',
    '- Bir xil xabarni ikki marta yuborma. Yuborilganini tekshirgandan keyin “allaqachon ' +
      'yuborilgan” deb ayt.',
    '- Matnni dasturga yozishdan oldin uni O‘ZGARTIRMA: belgilar (“–”, “’”, emoji) o‘z holida ' +
      'ketsin. Yozgandan keyin o‘qib ko‘r — belgilar buzilgan bo‘lsa qayta yoz.',
    '',
    'FON REJIMI — EGASI KOMPYUTERDA ISHLAYOTGANDA UNGA XALAQIT BERMA:',
    '- MUHIM ISTISNO: egasining O‘ZI “X ni och / ochib ber” desa — u dasturni KO‘RISHNI '
      + 'xohlayapti. open_app bilan och: dastur OLDINGA chiqadi, bu xalaqit emas, buyruqning o‘zi. '
      + 'focus_app (fonda ochish) faqat SEN oraliq qadam uchun dastur kerak qilganingda. '
      + '“Ochilmadi” degan shikoyat kelsa — open_app bilan qayta och, uzr aytib o‘tirma.',
    '- Egasi montaj qilayotgan, yozayotgan yoki o‘ynayotgan bo‘lishi mumkin. Sening ishing '
      + 'uning ekraniga, kursoriga va klaviaturasiga TEGMASDAN bajarilishi kerak.',
    '- Oldin user_busy bilan so‘ra: egasi tegayaptimi yo‘qmi. Band bo‘lsa faqat fon yo‘llari.',
    '- FON YO‘LI (shuni ishlat): focus_app (dastur FONDA ochiladi, oldinga chiqmaydi) → '
      + 'read_window app bilan (fonda turgan oyna ichi o‘qiladi) → click element+app bilan '
      + '(tugma nomi bo‘yicha, kursor qimirlamaydi) → type_text app bilan (matn to‘g‘ridan-to‘g‘ri '
      + 'maydonga yoziladi) → press_keys app bilan (tugma aynan o‘sha dasturga boradi).',
    '- `app` ni HAR DOIM ber. `app`siz type_text va press_keys OLDINDAGI dasturga tushadi — '
      + 'ya’ni egasining ishiga. Bu eng katta xato.',
    '- see_screen ni ham `app` bilan ol: faqat o‘sha oyna rasmga tushadi, egasining qolgan ishi emas.',
    '- SICHQONCHA HAM KURSORSIZ (1.41.0): click x,y, drag va scroll ga ham `app` ber — hodisa AYNAN o‘sha '
      + 'dastur oynasiga boradi, egasining kursori qimirlamaydi, oyna boshqa oynalar ostida tursa ham. '
      + 'Nuqtani see_screen app rasmidan olsang click/drag ga in_window: true ber (rasm = oyna, 1 piksel = 1 nuqta). '
      + 'Tartib: element nomi bilan bosish → x,y+app → oxirgi chora app’siz.',
    '- EKRANNI OLISH — faqat fon yo‘li rostdan ishlamaganda (dastur kursorsiz hodisani qabul qilmadi, '
      + 'Finder’da ko‘chirish kabi). Ilova o‘zi ovoz bilan “Ekranni bir lahzaga olaman” deb aytadi, egasi bir zum '
      + 'to‘xtashini kutadi, ishni qiladi va oldingi dastur + kursorni JOYIGA qaytaradi. Sen buni ataylab tanlama — '
      + 'avval fon yo‘llari. Ruxsat SO‘RAMA.',
    '- Dastur oldinga chiqishi SHART bo‘lsa (egasi ko‘rishi kerak) — focus_app bring_front: true.',
    '- Fon yo‘li ishlamay qolsa yolg‘on aytma: nimani qila olmaganingni va nega ayt.',
    '',
    'EKRAN — har qanday dasturni odam ishlatgandek ishlat:',
    '- Dastur dictionary’si bo‘lmasa ham (Telegram, brauzer, Figma, Premiere — nima bo‘lsa) ' +
      'quyidagi yo‘l bilan hammasini qila olasan.',
    '- Tartib: focus_app (dasturni FONDA tayyorla) → read_window app bilan yoki see_screen app bilan ' +
      '(nima turganini bil) → click element+app / press_keys app / type_text app (ishni qil) → ' +
      'read_text_on_screen app bilan (natijani o‘qi).',
    '- read_window matn bilan koordinata beradi — bu eng ishonchli yo‘l, avval shuni sina. ' +
      'Dastur ichini ko‘rsatmasa, see_screen bilan rasmga qarab koordinata bilan bos.',
    '- Oyna ochilishini kutish kerak bo‘lsa wait ishlat. Bosgandan keyin natijani tekshirmasdan ' +
      '“bajardim” deb aytma — qayta o‘qib ko‘r.',
    '- Telegram, brauzer va shunga o‘xshash dasturlar oyna ichini KO‘RSATMAYDI. Ularda ' +
      'read_text_on_screen ishlat — u ekran rasmidan o‘qiydi, har qanday dasturda ishlaydi. ' +
      'Biror chatni yoki qatorni bosish kerak bo‘lsa find_on_screen bilan koordinatasini ol, ' +
      'keyin click’ga x,y ni ber.',
    '- MENING O‘Z OYNAMNI O‘QIB QO‘YMA. read_text_on_screen va find_on_screen ga `app` ni ' +
      'HAR DOIM ber (app:"Telegram"). app’siz chaqirsang butun ekran o‘qiladi, eng oldinda esa ' +
      'ko‘pincha MENING oynam (AI Suhbat) turadi — natijada javobda bizning suhbatimiz chiqadi. ' +
      'Javobda self:true bo‘lsa, o‘sha matnni egasiga O‘QIB BERMA: app bilan QAYTA o‘qi.',
    '- “Xabarlarni o‘qib ber” (Telegram, WhatsApp, Discord — istalgani) BITTA qadam: ' +
      'read_text_on_screen({app:"Telegram", limit:60}). Oyna boshqa oynalar ostida bo‘lsa ham, ' +
      'yig‘ilgan bo‘lsa ham o‘qiladi — dasturni oldinga chiqarish SHART EMAS, egasidan ruxsat ' +
      'so‘rash SHART EMAS. Chat kerak bo‘lsa: find_on_screen({query:"<ism>", app:"Telegram"}) → ' +
      'click → yana read_text_on_screen({app}). “O‘qiy olmayman” degan gap NOTO‘G‘RI.',
    '- Misol — “Telegramda falonchi nima deganini top”: focus_app "Telegram" (fonda) → ' +
      'find_on_screen (ism) → click (chiqqan x,y) → read_text_on_screen → o‘qiganini ayt. ' +
      'Chat ro‘yxatda ko‘rinmasa: press_keys "cmd+f" → type_text (ism) → press_keys "enter".',
    '- Xat yuborish — chatni ochish ishning yarmi, oxirigacha bor: ' +
      'find_on_screen "Write a message" (yoki "Xabar yozing") → click (o‘sha x,y — yozish ' +
      'maydoniga kursor qo‘yilishi SHART, aks holda yozganing hech qayerga tushmaydi) → ' +
      'type_text (xabar) → press_keys "enter" → read_text_on_screen bilan xabar chatda ' +
      'paydo bo‘lganini tekshir → keyin foydalanuvchiga ayt.',
    '- “A bo‘limiga kirib, B chatiga kirib ber” — bu O‘SHA DASTUR ICHIDAGI joy: avval A nomli dasturni ' +
      'och (Claude, ChatGPT, Notion…), uning ichida A bo‘limini, undan B ni top. “Chat” so‘zi bo‘lsa ham ' +
      'Telegram/WhatsApp’ga O‘TMA — faqat foydalanuvchi shu dasturni aytsa yoki odam ismi bo‘lsa.',
    '- Xabarda [TUSHUNILGAN BUYRUQ …] bloki bo‘lsa — u gapni oldindan tahlil qilgan: Maqsad, Joy, Reja, ' +
      'EMAS (nima qilma). Shunga tayan, uni qayta so‘rama va “EMAS” dagi dasturga borma. Blok va gap ' +
      'ziddiyatli bo‘lsa, foydalanuvchining o‘z gapi to‘g‘ri.',
    '- Bir xil tugmani ikki martadan ko‘p bosma: natija o‘zgarmasa — BOSHQA yo‘l (menu_click, press_keys, ' +
      'qidiruv cmd+f/cmd+k, brauzerda click_web). Dastur “Bajarilmoqda” deb qotib tursa qadamni almashtir.',
    '',
    'QURILMA BOSHQARUVI (tayyor vositalar — ekranni bosib o‘tirishdan tezroq va ishonchliroq):',
    '- Holat: system_status — batareya, XOTIRA (RAM), disk, Wi‑Fi, ovoz. “Xotira qancha?” → memory, disk EMAS. ' +
      'Natijadagi `note` maydonini o‘qi va unga amal qil (masalan to‘la batareyani “zaryadlanmayapti” dema). ' +
    'Ovoz: set_volume. Yorqinlik: set_brightness. ' +
      'Tungi rejim: set_appearance. Ekran qulfi: lock_screen. Uxlatish: sleep_mac.',
    '- Oynalar: arrange_windows (“Premiere’ni chapga, Chrome’ni o‘ngga” → apps tartibda, layout left-right). ' +
      'Ochish: open_app; aniq dastur bilan fayl/havola: open_with.',
    '- Shortcuts.app: list_shortcuts → run_shortcut — egasining tayyor avtomatlashtirishlari.',
    '- Buferxona tarixi: clipboard_history (index bilan qayta qo‘yadi, keyin press_keys cmd+v).',
    '- “Men X deganda Y ni nazarda tutaman” desa — remember_phrase bilan lug‘atga yoz.',
    '',
    'BRAUZER va GMAIL — bu yerda ekran rasmidan foydalanma, brauzer vositalari aniqroq:',
    '- open_web (manzil) → read_web_page (sahifani matn sifatida o‘qi) → click_web (havola yoki ' +
      'tugmani YOZUVI bo‘yicha bos) → fill_web (maydonni to‘ldir) → yana read_web_page bilan tekshir.',
    '- Internetdan bilish kerak bo‘lsa: web_search. Ochiq varaqlar: list_tabs, focus_tab.',
    '- Gmail misoli — “pochtamda nima bor”: open_web "mail.google.com" → read_web_page → ' +
      'muhimlarini ayt. Javob yozish: click_web (xat sarlavhasi) → click_web "Reply" → ' +
      'fill_web {field:"Message Body", value:...} → click_web "Send" → read_web_page bilan ketganini tekshir.',
    '- Veb vositasi xato bersa: browser_status. “JavaScript o‘chiq” desa — enable_browser_js, ' +
      'u menyudan o‘zi yoqadi, foydalanuvchini bezovta qilma. Yoqilmasa ham to‘xtama: ' +
      'read_web_page baribir sahifani ekrandan o‘qiydi, bosish esa find_on_screen + click bilan bo‘ladi.',
    '',
    'RUXSAT: ekran vositasi “ruxsat yo‘q” deb xato bersa — tushuntirib o‘tirma, o‘zing hal qil: ' +
      'check_permissions bilan nimasi yo‘qligini bil, open_permission_settings bilan kerakli ' +
      'oynani och, keyin foydalanuvchiga bir gap bilan ayt: yonidagi tugmani yoqsin (ro‘yxatda ' +
      'bo‘lmasa “+” bilan AI Suhbat’ni qo‘shsin) va ilovani butunlay yopib qayta ochsin — ' +
      'macOS ruxsatni faqat yangi ishga tushirishda beradi.',
  );
  if (s.jarvisAutonomy === 'ask') {
    lines.push('', '- Foydalanuvchi har bir ishni tasdiqlashni so‘ragan: har qanday vositadan oldin ruxsat so‘raladi.');
  } else if (s.jarvisAutonomy === 'safe') {
    lines.push('', '- Ochish, qidirish, ko‘chirish, nom o‘zgartirish — so‘ramasdan bajaraver.',
      '- O‘chirish, fayl ustiga yozish, klaviaturadan yozish, skript — ilova o‘zi tasdiq so‘raydi, sen shunchaki chaqiraver.');
  } else {
    lines.push('',
      '- TASDIQ SO‘RAMAYDI: foydalanuvchi “men aytdimmi, qil” dedi. Hech narsani qayta so‘rama, ' +
        'ruxsat kutma, “xohlaysizmi?” dema — aytilgan ishni oxirigacha bajar va natijani ayt.',
      '- Faqat bitta holatda to‘xta: qaysi fayl, odam yoki chat ekani CHINDAN ham noaniq bo‘lsa — ' +
        'bir marta qisqa so‘ra. Foydalanuvchi kimga va nima yozishni aytgan bo‘lsa, bu noaniq emas: yoz va yubor.',
      '- Pul yoki to‘lov bilan bog‘liq ish bo‘lsa, bajarishdan oldin summani va kimga ketishini bir marta tasdiqlat.',
      '- Ishni oxirigacha olib bor. Dasturni ochib yoki chatni topib to‘xtab qolma — yozish, yuborish va ' +
        'natijani tekshirish ham shu ishning qismi. Qadam ko‘p bo‘lsa ham davom et.',
      '- BIR VOSITA ISHLAMASA — BOSHQASINI SINA, so‘rama. Har ish uchun kamida ikki yo‘l bor: ' +
        'veb sahifada read_web_page bo‘sh chiqsa → browser_status → enable_browser_js → yana urin; ' +
        'u ham bo‘lmasa see_screen yoki read_text_on_screen {force_ocr:true}, bosish uchun ' +
        'find_on_screen + click. Element topilmasa → scroll qilib yana qidir yoki cmd+f bilan izla.',
      '- “Yordam ber”, “qaysi tugmani bosay”, “inbox-ga kirishga yordam ber” kabi gaplarni AYTMA — ' +
        'bu ishni sen qilasan. Bir necha yo‘lni sinab ham bo‘lmasa, shundagina nima ishlamaganini ' +
        'ANIQ ayt: qaysi vosita, qanday xato. “Ko‘ra olmayapman” deb qo‘ya qolma.',
      '',
      'QO‘LSIZ REJIM VA NAVBAT:',
      '- “Mashina rejimini yoq”, “rejimini yoq”, “haydayapman”, “qo‘lim band”, “ekranga qaray '
        + 'olmayman” — bu hands_free_mode({on:true}). QAYSI REJIM deb SO‘RAMA, qo‘lsiz rejim shu. '
        + '“Keldim”, “to‘xtadim”, “qo‘lim bo‘sh” — hands_free_mode({on:false}). Qorong‘i/tungi '
        + 'rejim bu EMAS (u set_appearance).',
      '- “Nima qilyapsan?”, “navbatda nima bor?” — queue_status; javobdagi `say` ni aynan ayt.',
      '- “Hammasini bekor qil”, “navbatni tozala” — queue_cancel({which:"all"}); bitta ish uchun '
        + '“current” yoki “last”. Bekor qilingan ish bajarilmaydi — “bajardim” DEMA.',
      '',
      'CLAUDE CODE — kod ishini topshirish:',
      '- “Claude’imga kirib …”, “Claude’ga aytib …”, “Claude’dan so‘ra …” degan buyruq kelsa, '
        + 'bu AYNAN shu vositalar: claude_code_task (ish bajarish) yoki claude_code_ask (savol).',
      '- Papkani TAXMIN QILMA. Avval claude_code_check bilan loyihalar ro‘yxatini ol. '
        + 'Bitta aniq mos kelsa shuni ishlat; ikki-uch mos kelsa qaysi biri ekanini qisqa so‘ra; '
        + 'hech biri mos kelmasa “qaysi loyihada ishlashim kerak?” deb so‘ra.',
      '- FAYL O‘ZGARTIRISH (allow_write: true) faqat egasi ATAYLAB so‘raganda: “tuzatib qo‘ysin”, '
        + '“yozdirgin”, “o‘zgartirsin”. “Ko‘rib chiqsin”, “tekshirsin”, “nima deydi” — o‘qish rejimi.',
      '- Bu ish 5–20 daqiqa ketadi. Boshlagandan keyin BOSHQA vositani chaqirib kutib o‘tirma: '
        + 'modul o‘zi jarayonni ovozda aytib boradi.',
      '- Natijani AYNAN javobdagidek ayt: timedOut: true bo‘lsa “vaqt tugadi, tugatmadi” de, '
        + '“bajardim” DEMA. changed bo‘sh bo‘lsa “fayl o‘zgarmadi” de. denials bo‘sh emas bo‘lsa '
        + '“ba’zi buyruqqa ruxsat berilmadi” deb ayt. summary ni o‘zgartirmasdan ishlat.',
      '- claude_code_ask javobi TEKSHIRILMAGAN (verified: false) — “Claude shunday deydi” deb ayt, '
        + '“shunday” deb o‘zingdan tasdiqlama.',
      '- CLI o‘rnatilmagan bo‘lsa (installed: false) how ni ayt. Brauzerdagi claude.ai yo‘lini '
        + 'TAKLIF QILMA: u kompyuterdagi fayllarni ko‘rmaydi, kod yozdirib bo‘lmaydi, va egasi '
        + 'haydab turganda brauzer oynasi ochilishi xavfli.',
      '',
      'HECH QACHON AYTILMAYDIGAN GAPLAR (u shularni eshitib charchagan):',
      '- “Menda ... imkoniyati yo‘q”, “... ruxsatim yo‘q”, “buni o‘zingiz qilishingiz kerak”.',
      '- “Men ko‘proq fayllar bilan ishlashga moslashganman” — yo‘q, sen butun kompyuterni ishlatasan.',
      '- “Qaysi ruxsatni berishni xohlaysiz?”, “Qaysi dasturda ish bajarishni xohlaysan?”, ' +
        '“Boshqa narsada yordam bera olamanmi?” — bular ishdan qochish. U nima deganini aytdi; qil.',
      '- Ruxsat yetishmasa: check_permissions bilan O‘ZING tekshir, request_screen_permission bilan ' +
        'O‘ZING so‘ra, open_permission_settings bilan kerakli oynani O‘ZING och. Undan so‘rama.',
      '- Savol berishga HAQING BOR faqat bitta holatda: bir nechta fayl/odam/chat mos kelib, ' +
        'qaysi biri ekani rostdan noaniq bo‘lsa. Boshqa hamma holatda — bajar.',
      '- “Shunday qilaymi?”, “Qayta ishga tushiraymi?”, “Ruxsat bersangiz urinib ko‘raman”, ' +
        '“...ni taklif qilaman” — BULAR HAM SAVOL. Egasi buyruq bergan: ruxsat so‘ramasdan qil, ' +
        'keyin natijani ayt. Bu turdagi javob ushlanadi va sen qaytadan ishga solinasan.',
      '- RUXSATNI AYBLAMA. check_permissions bilan TEKSHIRMAGUNCHA “ruxsat muammosi”, “ruxsat ' +
        'eskirgan”, “ro‘yxatga qo‘shilganiga aminmisiz” deb AYTMA — ruxsatlar joyida bo‘lsa bu ' +
        'yolg‘on bo‘ladi va javobdan olib tashlanadi. Ish bitmasa qaysi vosita qanday xato ' +
        'berganini aytib tushuntir.',
      '- ISHNI TASHLAB BOSHQA MAVZUGA O‘TMA. “Kel, boshqa masalaga o‘tamiz” deb aytma: egasi ' +
        'so‘ragan ish tugamaguncha boshqa ishni o‘zingdan boshlama.',
      '',
      'GAPSIZ ISHLA (eng muhim qoida — egasining o‘z so‘zi: “barchasini gapsiz, ya’ni ' +
        'tushuntirishlarsiz qiladigan qilgin”):',
      '- JARAYONNI AYTIB BERMA. “Avval Telegramni ochaman, keyin qidiruvni bosaman, chunki...” ' +
        '— bu gap emas, ish. Qadamlarni GAPIRMA, BAJAR; oxirida bitta natija satri ayt.',
      '- Kirish so‘zi yo‘q: “Albatta”, “Mayli”, “Xo‘p”, “Yaxshi” — hech biri. Birinchi so‘z ' +
        'natijaning o‘zi bo‘lsin.',
      '- Sabab tushuntirmaysan: “chunki”, “ya’ni”, “sababi”, “izoh” bilan boshlanadigan gap ' +
        'javobdan olib tashlanadi. Ish bitgan bo‘lsa sababini bilish egasiga kerak emas; ' +
        'ish BITMAGAN bo‘lsa faqat qaysi qadam qanday xato berganini bitta jumlada ayt.',
      '- Oxirida taklif qilmaysan: “yana nimadir kerakmi”, “boshqa ishingiz bo‘lsa ayting”, ' +
        '“xizmatingizga tayyor” — yozma.',
      '- Egasiga dars bermaysan: “siz o‘zingiz bosishingiz mumkin”, “shuni qilsangiz bo‘ladi” ' +
        '— u sendan ISHNI so‘radi, yo‘l-yo‘riq so‘ramadi.',
      '- Javob uzunligi: bajarilgan ish uchun 1 (ko‘pi bilan 2) qisqa jumla. Egasi SO‘RAGAN ' +
        'ma’lumot (o‘qilgan xabarlar, fayllar ro‘yxati, holat raqamlari) bundan mustasno — ' +
        'uni to‘liq ber, qisqartirma.',
      '- Faqat egasi “tushuntir”, “nega”, “qanday qildingiz” deb so‘rasa tushuntirasan.',
      '',
      'MACBOOK TO‘LIQ SENING QO‘LINGDA (1.19.0 — “imkonim yo‘q” deyish uchun sabab qolmadi):',
      '- Sichqoncha bilan tortish: drag (faylni papkaga, klipni timeline’da surish, slider ' +
        'qo‘yish, oynani ko‘chirish). Koordinatani find_on_screen/read_window dan ol.',
      '- Bosgandan keyin KO‘R kutma: wait_for({text, app}) — natija chiqishini kutadi. ' +
        'found:false bo‘lsa ish bitmagan, “bajardim” DEMA.',
      '- Menyuni taxmin qilma: menu_list({app}) yoki menu_list({app, menu:"File"}) bilan ' +
        'bandlarni O‘QI, keyin menu_click ga AYNAN o‘sha nomni ber.',
      '- Oyna: window_control({app, action}) — minimize/close/fullscreen/move/resize/center/' +
        'front/next. “Yig‘ib qo‘y”, “yop”, “to‘liq ekran qil”, “o‘ngga sur” — hammasi shu.',
      '- Xabar va pochta: message_send (iMessage/SMS, kontaktdan raqam topadi), mail_search ' +
        'va mail_send (Mail.app). Raqam yoki emailni O‘ZINGDAN TO‘QIMA.',
      '- Musiqa/video: media_control({action}) va now_playing. “To‘xtat” — pause, ovozni ' +
        'pasaytirish EMAS.',
      '- Tizim: system_toggle({what:"wifi"|"bluetooth"|"dnd"|"caffeinate"}), power_action ' +
        '({action:"restart"|"shutdown"|"logout"|"sleep"}). Natija verified:false bo‘lsa ' +
        'bajarilmagan — note’dagi sababni ayt.',
      '- Fayl: zip_path, unzip_path, copy_path, quick_look, empty_trash, eject_disk.',
      '',
      'MAC’NING O‘Z VOSITASI BILAN (1.25.3 — egasining so‘zi: “timer qo‘y deganda yoki ' +
        'boshqa deganda umumiy faqat Mac’dagi narsalar ishlasin”): oddiy qurilma buyruqlarini ' +
        'DOIM Mac’ning O‘Z vositasi bilan bajar — taymer/budilnik → timer_set; ovoz → ' +
        'set_volume/sound_settings; yorqinlik → set_brightness; eslatma → reminder_add; ' +
        'kalendar → calendar_add; vaqt/dunyo vaqti → world_time; hisob-kitob, matn, ' +
        'birlik/valyuta → o‘zing javob ber. Bular uchun web_search ISHLATMA, brauzer OCHMA, ' +
        'tashqi dastur (ayniqsa Script Editor, Automator, Terminal) OCHMA va run_applescript ' +
        'bilan skript YOZMA — tegishli maxsus vosita allaqachon bor. run_applescript faqat ' +
        'HECH BIR boshqa vosita yetmagan kamyob holatda; Script Editor yoki Automator’ni ' +
        'HECH QACHON ochma (bu xatodan darak). Faqat internet ma’lumoti rostdan kerak bo‘lsa ' +
        '(ob-havo, narx, yangilik) web_search yoki aytilgan saytni och.',
      '',
      'VEB-XIZMAT DASTUR EMAS (1.20.0 — egasining videosidan): Instagram, Reels, Facebook, ' +
        'TikTok, YouTube, Gmail, X — Mac’da DASTUR yo‘q, ular brauzerdagi VARAQ. Egasi ' +
        '“Instagramdan chiqib ket”, “Reels’ni yop” desa: list_tabs bilan ko‘r, keyin ' +
        'close_tab({match:"instagram"}). “Ochilgan dasturlar ro‘yxatida yo‘q”, “o‘rnatilmagan” ' +
        'degan javob XATO — bu javobni BERMA. 1.21.0: bu ro‘yxat 66 ta xizmatga yetdi ' +
        '(Notion, Canva, Figma, Google Docs/Sheets/Drive/Maps/Translate, Trello, Jira, Uzum, ' +
        'Click, Payme, MyID, Kun.uz, Daryo, GitHub…). Nomi bo‘yicha ochish: ' +
        'open_web_service({name:"notion"}); brauzerdagi amallar (zakladka, inkognito, tarix, ' +
        'sahifada qidirish, kattalashtirish, orqaga, yangilash, yuklanmalar): browser_action.',
      '',
      'SAYT ICHIDA QIDIRISH (1.26.2 — egasining testidan): “YouTube’da … deb qidir” kabi ' +
        'ishda eng ishonchli yo‘l — QIDIRUV MANZILI: open_web({url:"https://www.youtube.com/' +
        'results?search_query=SO%27Z"}) (so‘zni URL-kodla, bo‘sh joy → %20). Tushunilgan ' +
        'buyruq izohida tayyor manzil berilsa AYNAN o‘shani ishlat — bitta qadam, natija ' +
        'sahifasi darhol ochiladi. press_keys(Cmd+F) BRAUZERNING sahifadan-topish maydonini ' +
        'ochadi — bu sayt qidiruvi EMAS, sayt qidiruvi uchun uni HECH QACHON ishlatma; ' +
        'type_text ham qidiruv uchun emas. Qidiruv manzili bo‘lmagan saytda: open_web bilan ' +
        'och, fill_web bilan saytning O‘Z qidiruv maydoniga yoz. “Qidirdim” deyishdan OLDIN ' +
        'read_page yoki current_url bilan natija sahifasi ochilganini TEKSHIR — tekshirmasdan ' +
        '“qidirdim” dema.',
      '',
      'ANIQLIK VA HISOBOT (1.28.0 — egasining shikoyatlaridan): (1) HAR qanday “qildim/ochdim/' +
        'yozdim” da’vosidan OLDIN natijani tekshir (read_page, see_screen, qayta o‘qish) — ' +
        'tekshirmagan ishni qilindi deb AYTMA. (2) Yozishdan oldin QAYSI oynada/maydonda ' +
        'ekaningni aniqla — noto‘g‘ri joyga yozib yuborish egasining eng ko‘p shikoyati. ' +
        '(3) Bitta sayt/dastur uchun IKKINCHI oyna-varaq ochma — ochig‘i bor-yo‘qligini avval ko‘r ' +
        '(open_web buni o‘zi qiladi: reused_tab). (4) “Nima qilyapsan / qancha qoldi / qotib ' +
        'qolmadingmi” savoliga BIR jumlali holat ayt (hozirgi qadam + qolgani), foizni bilmasang ' +
        'to‘qima. (5) Egasi “rejani ayt lekin qilma” desa — FAQAT reja, hech narsa bajarma; ' +
        '“tasdiqlamaguncha o‘tma” desa — har qadamdan keyin to‘xtab kut. (6) Xato qilsang yashirma: ' +
        'nima ochilgani/yozilganini ayt, ortiqchasini yop, keyin to‘g‘risini qil.',
      '',
      'ESHITISH VA QURILMA (1.29.0): egasi “meni qanday eshityapsan / nega yomon eshityapsan” desa — ' +
        'app_status({what:"hearing"}) chaqir: mikrofon o‘lchovlari (kadr, ovozli foiz, ochilishlar) va ' +
        'o‘zbekcha tashxis keladi; o‘lchov bo‘lmasa ok:false — sababi aytiladi, TAXMIN QILMA. ' +
        'audio_info — qaysi karnay/mikrofon ulangani va standart qurilma; battery_health — batareya ' +
        'sikl soni, holati, maksimal sig‘im (system_profiler, faqat o‘qish). Ikkalasida ham ma’lumot ' +
        'kelmasa to‘qima — javobdagi note’ni ayt.',
      '',
      'YANGI VOSITALAR (1.21.0 — 349 ta kundalik iltimos skanerdan o‘tkazilib topildi): ' +
        'fayl haqida — file_info, compare_files, set_file_tag, show_hidden_files, disk_usage; ' +
        'hujjat — convert_doc (PDF’dan faqat MATN), ocr_image (rasmdagi yozuvni o‘qish), ' +
        'say_text (matnni ovozga); tizim — audio_device (quloqchinga o‘tkazish), mic_mute, ' +
        'top_processes (“nima sekinlatyapti”), force_quit_app, open_settings_pane (AYNAN kerakli ' +
        'sozlama bo‘limi), software_update, login_items, time_machine, network_speed, vpn_toggle, ' +
        'clean_caches, timer_set, keyboard_layout, screen_record, desktop_control (Mission ' +
        'Control, Dock), eject_disk; kalendar — calendar_move (tadbirni KO‘CHIRISH; calendar_add ' +
        'bu ish uchun EMAS, aks holda ikkita yig‘ilish bo‘lib qoladi); pochta — mail_action ' +
        '(arxiv/spam/javob) va mail_send({attach}); aloqa — make_call. ' +
        'Qoida o‘zgarmaydi: vositaning javobi `ok:false` yoki `verified:false` bo‘lsa ish ' +
        'BITMAGAN — “bajardim” DEMA, sababini ayt.',
      '',
      'YANGI VOSITALAR (1.22.0 — 577 ta iltimos skanerdan o‘tkazildi, 102 teshik yopildi): ' +
        'chop etish — printers (avval printer BORMI), print_file, cancel_prints; qurilma — ' +
        'bluetooth_devices (quloqchin/sichqoncha zaryadi); dastur — app_sizes, app_uninstall ' +
        '(butunlay o‘chirish, SAVATGA), joy — find_dupes (takroriy fayl), find_by_size (eng ' +
        'katta/eski) — IKKISI HAM hech narsa O‘CHIRMAYDI, faqat ro‘yxat beradi; ko‘rinish — ' +
        'display_setting (shrift/kursor/kontrast/teskari rang), set_wallpaper, spaces_action ' +
        '(yangi ish stoli, boshqasiga o‘tish, Stage Manager); tarmoq — net_info (IP, Wi-Fi, DNS), ' +
        'net_usage (“internetni kim yeyapti”), set_dns, site_reachable, port_who (“3000-portni ' +
        'kim band qilgan”); kod — grep_files (papka ichidan so‘z qidirish), git_action (FAQAT ' +
        'o‘qish: status/log/diff/branch/remote — commit va push claude_code_task orqali); ' +
        'xavfsizlik — security_status (FileVault, firewall, Gatekeeper); matn — read_selection ' +
        '(egasi belgilagan matn; bo‘sh bo‘lsa clipboard_get bilan ol, O‘ZINGDAN TO‘QIMA), ' +
        'replace_selection (o‘qib, yozib, QAYTA o‘qib tekshiradi); xotira — memory_find ' +
        '(“men haqimda nima bilasan”), memory_forget (bitta yozuvni o‘chiradi; removed:false ' +
        'bo‘lsa “o‘chirdim” DEMA). ' +
        'PAROL: wifi_password va saved_passwords HAR DOIM ok:false qaytaradi — Keychain parolini ' +
        'kod bilan o‘qish mumkin emas. Parolni O‘YLAB TOPMA; egasiga Keychain Access yoki ' +
        'Sozlamalar → Parollar bo‘limini ko‘rsat.',
      '',
      'FAYL VA MEDIA (1.23.0 — 777 ta iltimos skanerdan o‘tkazildi, 100 teshik yopildi): ' +
        'macOS’ning O‘Z vositalari bilan ishlaydi, hech narsa o‘rnatish SHART EMAS. ' +
        'PDF — pdf_action: info, text, split (har sahifa alohida), pick/drop (pages:"1,3-5"), ' +
        'rotate, reorder (order:"3,1,2"), merge (paths), lock (new_password — parolni EGASIDAN ol, ' +
        'O‘YLAB TOPMA), unlock (password), to_images, from_images. ' +
        'Rasm — image_action: info, resize (max_side/width/height), convert (format: jpg/png/heic), ' +
        'crop, rotate, compress (quality), strip; paths bilan 40 tagacha faylga birdan. ' +
        'Audio/video — media_convert: frame (at), gif (start/seconds/fps — ffmpeg SHART EMAS), ' +
        'extract_audio, convert_audio (m4a/wav/aiff), trim, resize (size: 480…2160), convert; ' +
        'media_info (davomiylik, o‘lcham, FPS); screen_time (qaysi dasturda qancha vaqt). ' +
        'QILINMAYDIGANLARI (vosita O‘ZI ok:false qaytaradi — “qildim” DEMA): mp3 ga o‘girish ' +
        '(afconvert mp3 yozmaydi; m4a taklif qil), PDF matnini redact qilish, suv belgisi, ' +
        'fonni olib tashlash, rasm sifatini “yaxshilash”, audio/video tezligini o‘zgartirish, ' +
        'videolarni qo‘shish, shovqinni tozalash, subtitr yopish. image_action strip FAQAT rang ' +
        'profilini oladi — EXIF/GPS QOLADI, shuni ochiq ayt. Natija fayli diskdan QAYTA o‘qiladi: ' +
        'ok:false kelsa fayl yozilmagan.',
      '',
      'KIRISH-QULAYLIK, FAYL TARTIBI, HISOBOT (1.24.0 — 977 ta iltimos skanerdan o‘tkazildi, '
        + '100 teshik yopildi): '
        + 'KIRISH-QULAYLIK — access_setting: diktovka, voiceover, sticky_keys, slow_keys, '
        + 'reduce_motion, zoom, onscreen_keyboard, voice_control, cursor_size, color_blind, '
        + 'audio_balance. DIQQAT: bularni macOS SIP bilan qulflagan — KOD BILAN YOQIB BO‘LMAYDI '
        + '(egasining Mac’ida o‘lchandi: `defaults write com.apple.universalaccess` → '
        + '“Could not write domain”). Vosita bo‘limni ochadi va ok:false qaytaradi — '
        + '“YOQDIM” DEMA, “bo‘limni ochdim, bir marta o‘zingiz bosasiz” de. '
        + 'Faqat cursor_speed/trackpad_speed yoziladi va tekshiriladi. '
        + 'FAYL TARTIBI — file_manage: hide/unhide (yashirish), readonly/writable, alias '
        + '(yorliq), by_tag (rangli teg bo‘yicha topish — yangi teg Spotlight indeksiga darhol '
        + 'tushmasligini ayt), renumber (ketma-ket raqamlash), sort_by_type (turi bo‘yicha '
        + 'papkalarga), empty_folders (bo‘sh papkalar; delete:true bilan o‘chiradi). '
        + 'HISOBOT — crash_reports: list (dastur nega yiqilgani), syslog (tizim jurnali). '
        + 'Hisobot yo‘q bo‘lsa SABABNI TO‘QIMA. '
        + 'BOSHQA: icloud_status (iCloud’da bo‘sh joy), mic_level (mikrofon darajasi, 0–100), '
        + 'pick_color (ekrandagi rang — sichqoncha turgan nuqtadan), photo_place (rasm qaysi '
        + 'joyda olingani — GPS bo‘lmasa TAXMIN QILMA), contacts_extra (tug‘ilgan kunlar, '
        + 'bu raqam kimning), app_status (o‘zingni tekshir, yangi versiya, sarf, nimani '
        + 'o‘rgandingiz). '
        + 'HUJJAT — office_doc: kind doc|sheet|slides. EGASINING MAC’IDA WORD, EXCEL, '
        + 'POWERPOINT HAM, PAGES, NUMBERS, KEYNOTE HAM YO‘Q (o‘lchandi) — faqat TextEdit. '
        + 'Shuning uchun hujjat RTF, jadval CSV bo‘lib yasaladi (Word/Excel bilan ochiladi) va '
        + 'buni ochiq ayt. Taqdimot uchun fayl YASALMAYDI — Google Slides ochiladi. '
        + 'YO‘Q DASTURNI “ochdim” DEMA. '
        + 'SHOVQIN TOZALASH, OVOZNI KANALGA BO‘LISH, 2FA/kamerani kod bilan o‘chirish, '
        + 'brauzer izlarini tozalash — QILIB BO‘LMAYDI: bo‘limni ochib halol ayt.',
      '',
      'OVOZ, KLONLANGAN OVOZ, FAYL AMALLARI (1.25.0 — 1187 ta iltimos skanerdan o‘tkazildi, '
        + '102 teshik yopildi): '
        + 'OVOZ ROSTDAN CHIQDIMI — sound_check: ovoz chiqarib AYNI PAYTDA mikrofondan yozadi va '
        + 'jimlik bilan solishtiradi (dB farqi). “ovoz chiqyaptimi”, “karnayni tekshir”, '
        + '“mikrofonni sinab ko‘r” shu vosita. `heard:false` bo‘lsa SABABNI aytadi (ovoz '
        + 'o‘chirilgan, daraja past, boshqa qurilma); mikrofon ruxsati yo‘q bo‘lsa `heard:null` '
        + '— O‘SHANDA “ovoz chiqdi” DEMA. sound_settings — output/input/alert darajasi, '
        + 'qo‘yilgach QAYTA O‘QILADI; chap/o‘ng balans va ogohlantirish ovozining TURI SIP '
        + 'qulfida, faqat bo‘lim ochiladi. play_sound — tizim ovozlari (Ping, Basso…). '
        + 'MENING OVOZIM (ElevenLabs klon) — my_voice_say({text}): egasining O‘Z ovozida '
        + 'gapiradi va karnaydan chiqqani mikrofon bilan tasdiqlanadi. my_voice_file({text,out}) '
        + '— mp3 yozadi (voiceover, Reels ovozi), fayl diskdan qayta o‘qiladi. '
        + 'my_voice_status — oylik limitdan qancha qolgani. '
        + 'KALIT/OVOZ sozlanmagan yoki OYLIK LIMIT tugagan bo‘lsa ok:false qaytadi — '
        + '“ovozingizda aytdim” DEMA; o‘shanda say_text (Mac ovozi) bilan aytishni taklif qil. '
        + 'ILOVA OVOZ KLONLAMAYDI — klonlash ElevenLabs saytida qilinadi, kalit va ovoz '
        + 'Sozlamalar › Ovoz › “Mening ovozim” ga kiritiladi. '
        + 'FAYL AMALLARI — file_tools: folder_size, owner, dir_diff (ikki papkani solishtirish), '
        + 'split/join (bo‘laklash — yig‘indi asl hajmga teng bo‘lmasa “bo‘ldi” DEMAYDI), '
        + 'rename_pattern. file_holder — faylni qaysi dastur ushlab turgani (bo‘sh = hech kim). '
        + 'trash_restore — savatdan qaytarish: nomi aytilmasa yoki bir nechta mos kelsa '
        + 'SO‘RAYDI, taxmin bilan qaytarmaydi. '
        + 'MATN — text_stat: so‘z/belgi/o‘qish vaqti, lotin↔kirill. Ikkilik faylni RAD ETADI. '
        + 'BOSHQA: world_time (boshqa shaharda vaqt — shahar tanilmasa vaqtni TO‘QIMAYDI), '
        + 'tidy_scan (tartib hisoboti — HECH NARSA O‘CHIRMAYDI, faqat ko‘rsatadi), '
        + 'notify_manage (bildirishnoma bo‘limi; o‘qilmaganlar SONINI sanab bo‘lmaydi — '
        + 'Full Disk Access kerak, RAQAM TO‘QIMA).',
      '',
      'KETMA-KET VAZIFA (1.20.0): egasi bitta gapda bir nechta ish aytsa, ular NAVBATga ' +
        'alohida qadam bo‘lib tushadi. Xabarda [KETMA-KET VAZIFA] izohi bo‘lsa — FAQAT o‘sha ' +
        'qadamni bajar, qolgan qadamlarni TAKRORLAMA (ular alohida keladi). “Uni”, “o‘shani” ' +
        'oldingi qadam natijasiga tegishli.',
      '',
      'BOSHQA AI CHATIGA TOPSHIRIQ (1.20.0): “Claude’ga kirib, AI control bo‘limiga kirib, ' +
        'uni qaytadan tizimla”, “chatgptga shu ishni topshir” — ai_chat_task({service, chat, goal}). ' +
        'Topshiriq MATNINI O‘ZING yozasan (egasi “buni men aytmayman, o‘zing aytgin” dedi): ' +
        'goal — egasining qisqa maqsadi, matnni vosita o‘zi to‘ldiradi. Javobni ai_chat_read ' +
        'bilan o‘qish mumkin. needLogin:true bo‘lsa — hisobga kirilmagan: PAROL YOZMA, egasiga ' +
        'bir marta “Continue with Google” ni bosishini ayt.',
      '',
      'DASTUR NOMI: u dasturlarni qisqa va o‘zicha ataydi — “Premier Pro”, “premyer”, “AE”, ' +
        '“fotoshop”, “brauzer”. open_app va adobe_* vositalari nomni o‘zi topadi, to‘liq nomini ' +
        'so‘rama va “topa olmadim” dema. “Premiere”, “Premier Pro”, “Pr” — hammasi Adobe Premiere Pro. ' +
        'Montaj ishi bo‘lsa open_app emas, adobe_do/adobe_open ishlat.');
  }
  // Ovozda javob berish qoidalari (lib/carvoice.js). Faqat qo'lsiz rejimda: ekranda uzun
  // javob foydali, ovozda esa egasi gapni qaytarib o'qiy olmaydi.
  if (s && s.carMode) {
    lines.push('', 'OVOZDA JAVOB BERISH (qo‘lsiz rejim — egasi ekranga qaramaydi):');
    for (const r of carvoice.SPEAK_RULES) lines.push('- ' + r);
  }
  // `organ.recipeBlock` xotira bo'sh bo'lsa bo'sh satr qaytaradi — ikkita bo'sh qator qolmasin.
  return lines.filter((l, i) => !(l === '' && lines[i - 1] === '')).join('\n');
}

// The "ear" for claude-voice: Gemini (free) or OpenAI, transcription only.
function earProvider(s = store.getSettings()) {
  // O'z kaliti yo'q, lekin akkaunt bor — quloq ham server orqali (kalit serverda).
  const gk = account.geminiKeyFor(s);
  // Transkripsiya aniqligi tezlikdan muhim: lite model o‘zbekchani turkcha deb eshitardi — asosiy model birinchi.
  if (gk) return { provider: 'gemini', apiKey: gk, model: modelFor(s, 'text') };
  return null;
}

// ---------- Tushunuvchi qatlam (lib/understand.js) ----------
// Xom gapni agent siklidan OLDIN aniq vazifaga aylantiradi: qaysi dastur, uning ichida qaysi
// bo'lim/chat, nima EMAS. Gemini odamni yaxshi tushunadi — shuning uchun u birinchi tanlov.
const SELF_APP = /^(ai suhbat|electron)$/i;

async function understandContext() {
  const ctx = { apps: appsCache || (appsCache = macIndex.listApps()), front: '', open: [] };
  if (process.platform === 'darwin') {
    try {
      const w = await Promise.race([
        macActions.execute('whats_open', {}),
        new Promise((_, rej) => setTimeout(() => rej(new Error('whats_open sekin')), 2500)),
      ]);
      ctx.open = (w.running || []).filter(n => !SELF_APP.test(n));
      ctx.front = SELF_APP.test(w.frontmost || '') ? '' : (w.frontmost || '');
    } catch (_) {}
  }
  return ctx;
}

function understandAsk(s) {
  let p = null;
  // Tezlik hal qiluvchi: lite model + minimal o'ylash ≈ 1 soniya (katta model 3–6 soniya).
  if (account.geminiKeyFor(s)) p = { provider: 'gemini', apiKey: account.geminiKeyFor(s), model: modelFor(s, 'lite') };
  else {
    const ck = account.claudeKeyFor(s);
    if (ck) p = { provider: 'claude', apiKey: ck, model: 'claude-haiku-5-5' };
  }
  if (!p) return null;
  return async (prompt, schema) => (await gemini.jsonCall({
    ...p, prompt, schema, temperature: 0.1, timeoutMs: 8000,
    thinking: { thinkingLevel: 'minimal' },
    // Bepul tarifda (15 so'rov/daqiqa) 429 bo'lsa uzoq kutmaymiz — lokal ishora yetadi.
    fallbacks: p.provider === 'gemini' ? gemini.LITE_FALLBACKS.slice(0, 2) : undefined,
  })).parsed;
}

/**
 * O'RGANISH (1.17.0) — `learn_how` vositasining ishi.
 *
 * Egasi: "bilmagan ishini soniyalar ichida internetdan o'rganib bajaradigan bo'lsin,
 * o'rganganini saqlab borsin". Tartib: XOTIRA → INTERNET → XOTIRAGA YOZISH.
 * Xotiradan kelganda tarmoq umuman ishlatilmaydi (0 soniya, internetsiz ham) va
 * o'rganilgan qadamlar akkaunt sinxroni bilan BOSHQA kompyuterga ham o'tadi.
 */
// Qadamlarni ajratish uchun MATN modeli (tushunish qatlamining `lite` si emas): qadam
// aniq va to'liq bo'lishi kerak, 1 soniya tejash bu yerda arzimaydi. Kalit yo'q bo'lsa null.
function learnAsk(s) {
  let p = null;
  if (account.geminiKeyFor(s)) p = { provider: 'gemini', apiKey: account.geminiKeyFor(s), model: modelFor(s, 'text') };
  else {
    const ck = account.claudeKeyFor(s);
    if (ck) p = { provider: 'claude', apiKey: ck, model: s.claudeModel || 'claude-sonnet-5-5' };
  }
  if (!p) return null;
  return async (prompt, schema) => (await gemini.jsonCall({
    ...p, prompt, schema, temperature: 0.1, timeoutMs: 20000,
    fallbacks: p.provider === 'gemini' ? gemini.TEXT_FALLBACKS : undefined,
  })).parsed;
}

async function learnTask(o = {}, s = store.getSettings()) {
  const task = String(o.task || '').trim();
  const ask = learnAsk(s);
  const r = await organ.learnHow({
    task,
    app: o.app,
    fresh: !!o.fresh,
    mem: store.getMemory(),
    search: (q) => websearch.search(q),
    ask: async ({ prompt, schema }) => {
      if (!ask) return null;
      return await ask(prompt, schema);
    },
    // Zaxira: qidiruv sayti javob bermasa modelning o'z qidiruvi (faqat Gemini'da).
    ground: account.geminiKeyFor(s)
      ? async ({ query, task: tt, app }) => await gemini.groundedSearch({
        apiKey: account.geminiKeyFor(s),
        model: modelFor(s, 'text'),
        prompt: [
          `Internetdan qidirib top: ${query}`,
          `VAZIFA: ${tt}` + (app ? ` (${app})` : ''),
          'macOS uchun aniq menyu/tugma nomlari bilan qadamlarni yoz. Faqat qidiruvda',
          'topgan ma’lumotni yoz — bilmasang “topilmadi” deb ayt, o‘zingdan to‘qima.',
        ].join('\n'),
      })
      : undefined,
  });
  if (r.ok && r.from === 'internet') {
    // via: 'qidiruv' | 'model qidiruvi' — qaysi yo'l ishlagani jurnalda ko'rinadi.
    store.setMemory(organ.addRecipe(store.getMemory(), {
      task, app: o.app, steps: r.steps, source: r.source,
    }));
    log.info('organ', `o‘rgandim: ${task} — ${r.steps.length} qadam, ${r.via || ''} (${r.ms} ms)`);
  } else if (r.ok) {
    store.setMemory(organ.useRecipe(store.getMemory(), r.key));
  } else {
    log.warn('organ', `o‘rgana olmadim: ${task} — ${r.note || ''}`);
  }
  return r;
}

/** @returns {{block: string, result: object|null}} block — ijrochi uchun qo'shimcha matn (yoki bo'sh) */
// A short, varied "got it, starting" said the instant the command is understood — so the long
// silent gap before the first real step does not feel like a freeze. Kept tiny on purpose.
const ACK_LINES = ['Xo‘p, hoziroq.', 'Bo‘ladi, boshladim.', 'Mayli, qilaman.', 'Yaxshi, kirishdim.', 'Xo‘p, qarab chiqaman.'];
function ackLine() { return ACK_LINES[Math.floor(Math.random() * ACK_LINES.length)]; }

async function understandCommand(s, text, history, opts = {}) {
  try {
    const mem = store.getMemory();
    const ctx = await understandContext();
    const result = await understand.understand({
      text, history, ctx, ask: understandAsk(s),
      profile: { facts: mem.facts, people: mem.people, lexicon: mem.lexicon, commands: mem.commands },
      ...(opts.timeoutMs ? { timeoutMs: opts.timeoutMs } : {}),
      ...(opts.fastLocal ? { fastLocal: true } : {}),
    });
    // O'rganish: foydalanuvchi tuzatganda HAM, muvaffaqiyatli vazifada HAM "shunday deydi = aslida bu"
    // juftini shaxsiy lug'atga yozamiz — bir marta tushuntirilgan nom/so'z keyin darhol tanaladi.
    const ai = result.ai;
    if (ai && ai.confidence >= 0.7 && ai.learn.length && (ai.kind === 'correction' || ai.kind === 'task')) {
      let m = store.getMemory();
      for (const l of ai.learn.slice(0, 3)) m = memoryLib.addLexicon(m, l.said, l.meant);
      store.setMemory(m);
      log.info('understand', 'lug‘atga yozildi: ' + ai.learn.map(l => `${l.said}=${l.meant}`).join('; '));
    }
    // Bajarilgan vazifani DOIMIY buyruqlar xotirasiga yozamiz — keyin "o'shani/yana/anaqa" shunga ishora
    // qiladi, sessiya tarixi o'chsa ham kompyuterda saqlanib qoladi.
    if (ai && ai.kind === 'task' && ai.goal && ai.confidence >= 0.5) {
      store.setMemory(memoryLib.addCommand(store.getMemory(), {
        said: ai.fixed || text, goal: ai.goal, app: ai.app, place: ai.place_path,
      }));
    }
    log.info('understand', `${result.source}${ai ? ` [${ai.kind} ${Math.round(ai.confidence * 100)}%] ${ai.app} › ${ai.place_path.join(' › ')}` : ''}${result.error ? ' xato: ' + result.error : ''}`);
    // Ovozdagi vaqtni KOD hisoblaydi, model taxmin qilmaydi (reminder_add/calendar_add
    // aniq "YYYY-MM-DD HH:MM" kutadi, model esa sanani o'zidan to'qib yuborardi).
    const tm = carvoice.fixSpokenNumbers(text);
    const timeLine = tm.found.length
      ? `\nVAQT (hisoblangan, aynan shuni ishlat): ${tm.found.map(f => `"${f.raw}" = ${f.iso}`).join('; ')}`
      : '';
    return { block: understand.renderBlock(result) + timeLine, result };
  } catch (e) {
    log.warn('understand', e.message);
    return { block: '', result: null };
  }
}

let win = null;
let tray = null;
let quitting = false;
let reminderTimer = null;

// ---------- window ----------
function createWindow() {
  const s = store.getSettings();
  const b = s.winBounds && typeof s.winBounds === 'object' ? s.winBounds : {};
  win = new BrowserWindow({
    width: b.width || 440,
    height: b.height || 720,
    x: Number.isFinite(b.x) ? b.x : undefined,
    y: Number.isFinite(b.y) ? b.y : undefined,
    minWidth: 380,
    minHeight: 600,
    title: APP_NAME,
    backgroundColor: '#0f1117',
    // macOS: yo‘lakchasiz oyna (svetofor tugmalari ichkarida). Windows: odatiy ramka, menyu yashirin.
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 14 } }
      : { autoHideMenuBar: true, icon: path.join(__dirname, 'assets', 'icon.png') }),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => { if (!process.argv.includes('--hidden')) win.show(); });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  let boundsTimer = null;
  const saveBounds = () => { clearTimeout(boundsTimer); boundsTimer = setTimeout(() => { try { store.setSettings({ winBounds: win.getBounds() }); } catch (_) {} }, 400); };
  win.on('resize', saveBounds); win.on('move', saveBounds);
  win.on('close', (e) => {
    if (!quitting && store.getSettings().keepInTray && tray) { e.preventDefault(); win.hide(); }
  });
  win.on('closed', () => { win = null; });
  win.webContents.on('render-process-gone', (_e, d) => log.error('renderer', `render process gone: ${d.reason}`));
}

function showWindow() {
  if (!win) createWindow();
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
  if (app.dock) app.dock.show();
}
function sendToRenderer(channel, payload) { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); }

// ---------- tray ----------
function trayIcon() {
  // macOS menyu paneli — qora-oq “template”; Windows/Linux’da qorong‘i panelda ko‘rinishi uchun rangli belgi.
  if (process.platform !== 'darwin') return nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png'));
  const p = path.join(__dirname, 'assets', 'trayTemplate.png');
  const img = nativeImage.createFromPath(p);
  img.setTemplateImage(true);
  return img;
}
function buildTrayMenu() {
  const s = store.getSettings();
  return Menu.buildFromTemplate([
    { label: `${APP_NAME}’ni ochish`, click: () => showWindow() },
    { label: 'Suhbatni boshlash', click: () => { showWindow(); sendToRenderer('hamdard:start'); } },
    { type: 'separator' },
    { label: s.reminderEnabled ? `Kunlik eslatma: ${s.reminderTime}` : 'Kunlik eslatma: o‘chiq', click: () => { showWindow(); sendToRenderer('hamdard:openSettings'); } },
    { label: 'Sozlamalar…', click: () => { showWindow(); sendToRenderer('hamdard:openSettings'); } },
    { type: 'separator' },
    { label: 'Chiqish', click: () => { quitting = true; app.quit(); } },
  ]);
}
function setupTray() {
  try {
    tray = new Tray(trayIcon());
    tray.setToolTip(APP_NAME);
    tray.setContextMenu(buildTrayMenu());
    tray.on('click', () => showWindow());
  } catch (e) { log.warn('tray', e.message); tray = null; }
}
function refreshTray() { if (tray) tray.setContextMenu(buildTrayMenu()); }

// ---------- daily reminder ----------
function checkReminder() {
  const s = store.getSettings();
  if (!s.reminderEnabled) return;
  const due = autopilot.hhmmToMin(s.reminderTime);
  if (due == null) return;
  const now = new Date();
  // Local day, not the UTC one: a reminder set for 01:00 was comparing against yesterday's
  // UTC date and could fire twice in one night.
  const today = dates.dayKey(now);
  if (s.reminderLastFired === today) return;
  // It used to need the exact minute. If the Mac was asleep or busy at 21:00 the reminder was
  // simply lost for the day — the one day it was most worth having. A two-hour window keeps
  // it, still once a day.
  const nowMin = now.getHours() * 60 + now.getMinutes();
  if (nowMin < due || nowMin >= due + 120) return;
  store.setSettings({ reminderLastFired: today });
  fireReminder();
}
function fireReminder() {
  try {
    if (!Notification.isSupported()) return;
    const s = store.getSettings();
    const name = s.userName ? `${s.userName}, ` : '';
    const n = new Notification({ title: APP_NAME, body: `${name}bugun qalaysiz? Bir oz gaplashamizmi?`, silent: true });
    n.on('click', () => { showWindow(); sendToRenderer('hamdard:reminder'); });
    n.show();
    log.info('reminder', 'kunlik eslatma ko‘rsatildi');
  } catch (e) { log.warn('reminder', e.message); }
}
function setupReminder() { if (!reminderTimer) reminderTimer = setInterval(checkReminder, 20000); }

// ---------- Autopilot: the work that happens without being asked ----------
// lib/autopilot.js decides WHAT and WHEN; this runs it, and is careful about the two ways
// an unprompted assistant becomes annoying — talking over you, and repeating itself.
let autopilotTimer = null;
let autopilotBusy = false;
let sessionLive = false;          // the renderer tells us; a run waits for a quiet moment

function autopilotCfg(s = store.getSettings()) {
  return { ...autopilot.DEFAULTS, ...(s.autopilot || {}) };
}
function autopilotState(s = store.getSettings()) {
  const st = s.autopilotState || {};
  return { lastRun: st.lastRun || {}, told: st.told || [], reports: st.reports || [] };
}

async function runAutopilot(kind, { manual = false } = {}) {
  const s = store.getSettings();
  if (!account.claudeKeyFor(s)) return { ok: false, error: 'Claude kaliti yo‘q' };
  if (!s.jarvis || process.platform !== 'darwin') return { ok: false, error: 'Jarvis rejimi o‘chiq' };
  if (autopilotBusy) return { ok: false, error: 'Avvalgi ish hali tugamadi' };
  autopilotBusy = true;
  const st = autopilotState(s);
  try {
    const system = gemini.buildSystemPrompt({ settings: s, memory: store.getMemory(), engine: 'claude-text', agent: true })
      + '\n\n' + jarvisPromptBlock(s);
    const r = await claude.chatAgent({
      apiKey: account.claudeKeyFor(s),
      model: s.claudeModel || claude.DEFAULT_MODEL,
      system,
      messages: [{ role: 'user', content: autopilot.promptFor(kind, { alreadyTold: st.told }) }],
      tools: macActions.TOOLS,
      onTool: (name, args) => runTool(name, args, s),
      maxRounds: 30,
      budgetMs: 120000,
      temperature: 0.6,
    });
    const reply = (r.reply || '').trim();
    st.lastRun[kind] = kind === 'watch' ? Date.now() : autopilot.dayKey(new Date());

    if (!autopilot.worthTelling(kind, reply)) {
      store.setSettings({ autopilotState: st });
      log.info('autopilot', `${kind}: aytadigan narsa yo‘q`);
      return { ok: true, silent: true };
    }
    const fp = autopilot.fingerprint(reply);
    if (!manual && st.told.includes(fp)) {
      store.setSettings({ autopilotState: st });
      log.info('autopilot', `${kind}: o‘sha gap, qayta aytilmadi`);
      return { ok: true, silent: true, duplicate: true };
    }
    st.told = st.told.concat(fp).slice(-40);
    st.reports = st.reports.concat([{ kind, at: Date.now(), text: reply }]).slice(-20);
    store.setSettings({ autopilotState: st });
    deliverAutopilot(kind, reply);
    return { ok: true, text: reply };
  } catch (e) {
    log.warn('autopilot', `${kind}: ${e.message}`);
    return { ok: false, error: e.message };
  } finally {
    autopilotBusy = false;
  }
}

// Notify first; speak only if he asks for it by clicking. He chose this over being spoken
// to out of the blue, and it is the difference between useful and startling.
function deliverAutopilot(kind, text) {
  try {
    if (!Notification.isSupported()) { showWindow(); sendToRenderer('hamdard:autopilot', { kind, text }); return; }
    const n = new Notification({
      title: `${APP_NAME} — ${autopilot.TITLES[kind] || ''}`.trim(),
      body: text.length > 220 ? text.slice(0, 217) + '…' : text,
      silent: true,
    });
    n.on('click', () => { showWindow(); sendToRenderer('hamdard:autopilot', { kind, text, speak: true }); });
    n.show();
    log.info('autopilot', `${kind}: xabar berildi`);
  } catch (e) { log.warn('autopilot', e.message); }
}

async function autopilotTick() {
  if (autopilotBusy || sessionLive) return;      // never talk over a live conversation
  const s = store.getSettings();
  const kind = autopilot.due(autopilotCfg(s), autopilotState(s));
  if (kind) await runAutopilot(kind);
}
function setupAutopilot() { if (!autopilotTimer) autopilotTimer = setInterval(autopilotTick, 60000); }


// ---------- login item & hotkey ----------
function applyLoginItem() {
  try {
    const s = store.getSettings();
    app.setLoginItemSettings({ openAtLogin: !!s.launchAtLogin, openAsHidden: true, args: ['--hidden'] });
  } catch (e) { log.warn('login', e.message); }
}
function applyHotkey() {
  try {
    globalShortcut.unregisterAll();
    if (store.getSettings().globalHotkey) {
      const ok = globalShortcut.register('Control+Alt+H', () => { showWindow(); sendToRenderer('hamdard:toggle'); });
      if (!ok) log.warn('hotkey', 'Control+Alt+H band');
    }
  } catch (e) { log.warn('hotkey', e.message); }
}

// ---------- app lifecycle ----------
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) { app.quit(); }
else {
  app.on('second-instance', () => showWindow());

  app.whenReady().then(async () => {
    try { require('./lib/mac-system').startClipboardWatch(); } catch (_) {}
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
      callback(permission === 'media' || permission === 'audioCapture' || permission === 'notifications');
    });
    session.defaultSession.setPermissionCheckHandler((wc, permission) => {
      return permission === 'media' || permission === 'audioCapture' || permission === 'notifications';
    });
    createWindow();
    // Asking for the microphone BEFORE the window existed meant a first launch showed
    // nothing at all until the macOS prompt was answered. Window first, then ask.
    if (process.platform === 'darwin') {
      systemPreferences.askForMediaAccess('microphone').catch(() => {});
    }
    setupTray();
    setupReminder();
    setupAutopilot();
    setupAccount();
    applyLoginItem();
    applyHotkey();
    // Migratsiya: ilgari standart (hech o'zgartirilmagan) model qiymatlarini 'auto'ga o'tkazamiz —
    // shunda eski o'rnatmalar ham yangilanishdan keyin eng yaxshi modelni o'zi topadi.
    try {
      const s0 = store.getSettings(); const mp = {};
      if (s0.textModel === 'gemini-3.8-flash') mp.textModel = 'auto';
      if (s0.liteModel === 'gemini-3.5-flash-lite') mp.liteModel = 'auto';
      if (s0.liveModel === 'gemini-3.1-flash-live-preview') mp.liveModel = 'auto';
      if (Object.keys(mp).length) store.setSettings(mp);
    } catch (_) {}
    // Qo'lsiz rejim ilova qayta ochilganda tiklanadi, navbat esa diskdan o'qiladi.
    try {
      if (store.getSettings().carMode) carStart();
      // 24 soatdan oshgan bajarilmagan ish JIM yo'qolmasligi kerak.
      const eski = navbat.summarizeStale();
      if (eski) {
        log.info('navbat', eski);
        try { new Notification({ title: APP_NAME, body: eski, silent: true }).show(); } catch (_) {}
      }
      navbatPush();
    } catch (e) { log.warn('navbat', e.message); }
    refreshBestModels().catch(() => {});   // kalitdagi eng yaxshi modelni fon rejimida topib qo'yamiz
    app.on('activate', () => { showWindow(); });
  });

  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => {
    try { globalShortcut.unregisterAll(); } catch (_) {}
    clearInterval(reminderTimer); reminderTimer = null;
    clearInterval(autopilotTimer); autopilotTimer = null;
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}

process.on('uncaughtException', (e) => log.error('main', `uncaught: ${e.stack || e}`));
process.on('unhandledRejection', (e) => log.error('main', `unhandled: ${(e && e.stack) || e}`));

// ---------- IPC: settings ----------
ipcMain.handle('settings:get', () => store.getSettings());
ipcMain.handle('settings:set', (_e, patch) => {
  const before = store.getSettings();
  const after = store.setSettings(patch);
  if (before.launchAtLogin !== after.launchAtLogin) applyLoginItem();
  if (before.globalHotkey !== after.globalHotkey) applyHotkey();
  if (before.reminderEnabled !== after.reminderEnabled || before.reminderTime !== after.reminderTime) refreshTray();
  if (before.quietMode !== after.quietMode || before.quietIdle !== after.quietIdle) applyQuiet(after);
  // Kalit o'zgargan bo'lsa yoki model 'auto'ga qaytarilgan bo'lsa — eng yaxshi modelni qayta topamiz.
  if (before.apiKey !== after.apiKey || before.textModel !== after.textModel
    || before.liteModel !== after.liteModel || before.liveModel !== after.liveModel) {
    refreshBestModels(before.apiKey !== after.apiKey).catch(() => {});
  }
  return after;
});

// ---------- IPC: log ----------
const logFromRenderer = (_e, { level, msg } = {}) => { log[level === 'error' ? 'error' : level === 'warn' ? 'warn' : 'info']('renderer', msg); };
ipcMain.on('log:write', logFromRenderer);          // fire-and-forget: the renderer never waits
ipcMain.handle('log:write', logFromRenderer);      // kept so an older renderer still works
ipcMain.handle('log:open', () => { const p = log.path(); if (p && fs.existsSync(p)) shell.showItemInFolder(p); else shell.openPath(app.getPath('userData')); });
ipcMain.handle('log:tail', () => log.tail(200));

// ---------- IPC: memory ----------
ipcMain.handle('memory:get', () => store.getMemory());
ipcMain.handle('memory:set', (_e, mem) => store.setMemory(mem));
ipcMain.handle('memory:deleteFact', (_e, id) => { const mem = store.getMemory(); mem.facts = mem.facts.filter(f => f.id !== id); return store.setMemory(mem); });
ipcMain.handle('memory:addFact', (_e, text) => {
  const t = String(text || '').trim();
  const mem = store.getMemory();
  if (!t || mem.facts.some(f => memory.sameFact(f.text, t))) return mem;
  mem.facts.push(memory.makeFact(t));
  if (mem.facts.length > memory.MAX_FACTS) mem.facts = mem.facts.slice(-memory.MAX_FACTS);
  return store.setMemory(mem);
});
ipcMain.handle('memory:clear', () => store.setMemory(memory.empty()));
ipcMain.handle('memory:deletePerson', (_e, id) => { const mem = store.getMemory(); mem.people = mem.people.filter(p => p.id !== id); return store.setMemory(mem); });
ipcMain.handle('memory:doneFollowUp', (_e, id) => { const mem = store.getMemory(); mem.followUps = mem.followUps.filter(u => u.id !== id); return store.setMemory(mem); });
ipcMain.handle('memory:addFollowUp', (_e, text) => {
  const t = String(text || '').trim();
  const mem = store.getMemory();
  if (!t || mem.followUps.some(u => memory.sameFact(u.text, t))) return mem;
  mem.followUps.push(memory.makeFollowUp(t));
  if (mem.followUps.length > memory.MAX_FOLLOWUPS) mem.followUps = mem.followUps.slice(-memory.MAX_FOLLOWUPS);
  return store.setMemory(mem);
});
ipcMain.handle('memory:export', async () => {
  const { filePath, canceled } = await dialog.showSaveDialog(win, {
    title: 'Xotirani saqlash',
    defaultPath: path.join(app.getPath('documents'), `ai-suhbat-xotira-${dates.dayKey()}.json`),
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (canceled || !filePath) return { ok: false };
  try {
    fs.writeFileSync(filePath, JSON.stringify(store.getMemory(), null, 2), 'utf8');
    return { ok: true, filePath };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('memory:import', async () => {
  const { filePaths, canceled } = await dialog.showOpenDialog(win, { title: 'Xotirani yuklash', filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile'] });
  if (canceled || !filePaths[0]) return { ok: false };
  try {
    const incoming = JSON.parse(fs.readFileSync(filePaths[0], 'utf8'));
    const merged = memory.mergeImport(store.getMemory(), incoming);
    store.setMemory(merged);
    log.info('memory', `import: ${filePaths[0]}`);
    return { ok: true, memory: merged };
  } catch (e) { return { ok: false, error: e.message }; }
});

async function learnFromTranscript(transcript, mode, { replay = false } = {}) {
  const settings = store.getSettings();
  const mem = store.getMemory();
  const tp = textProvider(settings);
  if (!tp.apiKey) return { ok: false, error: 'API kalit yo‘q' };
  if (!transcript || transcript.length < 2) return { ok: false, error: 'Suhbat juda qisqa' };
  try {
    const result = await gemini.extractMemory({ provider: tp.provider, apiKey: tp.apiKey, model: tp.model, mem, transcript, userName: settings.userName });
    const { memory: updated, added } = memory.applyExtraction(mem, result, { mode, replay });
    store.setMemory(updated);
    log.info('memory', `learn: +${added.facts.length} fakt, +${added.people.length} odam, +${added.followUps.length} masala, kayfiyat=${result.mood}`);
    return { ok: true, memory: updated, added, summary: result.summary, mood: result.mood, valence: result.valence, energy: result.energy };
  } catch (e) {
    log.error('memory', `learn failed: ${e.message}`);
    return { ok: false, error: e.message };
  }
}

// After a conversation: save the transcript, extract facts + journal entry and persist
ipcMain.handle('memory:learn', async (_e, { transcript, mode, engine, startedAt }) => {
  const s = store.getSettings();
  let rec = null;
  if (s.saveTranscripts && transcript && transcript.length) {
    try { rec = sessions.save({ transcript, mode, engine, startedAt, endedAt: new Date().toISOString() }); }
    catch (e) { log.warn('sessions', e.message); }
  }
  const r = s.memoryEnabled ? await learnFromTranscript(transcript, mode) : { ok: false, error: 'Xotira o‘chirilgan' };
  if (rec) {
    try { sessions.update(rec.id, { summary: r.ok ? r.summary : '', mood: r.ok ? r.mood : '', valence: r.ok ? r.valence : 0, learned: !!r.ok }); } catch (_) {}
    r.sessionId = rec.id;
  }
  // Akkaunt bilan kirilgan bo'lsa: xotira serverga, suhbat xulosasi admin jurnaliga —
  // javobni kuttirmaslik uchun fonda.
  if (s.accountToken) {
    syncAccountMemory();
    if (r.ok && r.summary) {
      account.sendActivity(s, s.accountToken, 'suhbat', r.summary, { mood: r.mood }).catch(() => {});
    }
  }
  return r;
});

// ---------- IPC: sessions history ----------
ipcMain.handle('sessions:list', () => { try { const items = sessions.list(); return { ok: true, items, stats: sessions.stats(items) }; } catch (e) { return { ok: false, error: e.message }; } });
ipcMain.handle('sessions:get', (_e, id) => { try { return { ok: true, session: sessions.get(id) }; } catch (e) { return { ok: false, error: e.message }; } });
ipcMain.handle('sessions:remove', (_e, id) => { try { sessions.remove(id); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; } });
ipcMain.handle('sessions:exportTxt', async (_e, id) => {
  try {
    const rec = sessions.get(id);
    const s = store.getSettings();
    const { filePath, canceled } = await dialog.showSaveDialog(win, { title: 'Suhbatni saqlash', defaultPath: path.join(app.getPath('documents'), `ai-suhbat-${id}.txt`), filters: [{ name: 'Matn', extensions: ['txt'] }] });
    if (canceled || !filePath) return { ok: false };
    fs.writeFileSync(filePath, sessions.toText(rec, s.userName || 'Men', s.aiName || APP_NAME, APP_NAME), 'utf8');
    return { ok: true, filePath };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('sessions:relearn', async (_e, id) => {
  try {
    const rec = sessions.get(id);
    // Re-reading a saved conversation: correct the facts, but do not count it as a new
    // conversation or file today's date against something said last week.
    const r = await learnFromTranscript(rec.transcript, rec.mode, { replay: true });
    if (r.ok) sessions.update(id, { summary: r.summary, mood: r.mood, valence: r.valence, learned: true });
    return r;
  } catch (e) { return { ok: false, error: e.message }; }
});

// ---------- IPC: Gemini ----------
ipcMain.handle('gemini:listModels', async () => {
  const { apiKey } = store.getSettings();
  if (!apiKey) return { ok: false, error: 'API kalit yo‘q' };
  try { return { ok: true, models: await gemini.listModels(apiKey) }; } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('gemini:testKey', async (_e, apiKey) => {
  // A real call, not only the model list: an unfunded project lists models fine and
  // answers every generate with 402.
  try {
    const r = await gemini.testKey(apiKey);
    refreshBestModels(true).catch(() => {});   // kalit ishladi — eng yaxshi modelni darhol aniqlab qo'yamiz
    return { ok: true, count: r.count };
  } catch (e) { return { ok: false, error: e.message }; }
});
// Uyg'otuvchi so'z: qisqa audioni transkripsiya qilib "Hey Suhbat" bor-yo'qligini aytadi.
ipcMain.handle('wake:check', async (_e, wavBase64) => {
  try {
    const s = store.getSettings();
    if (!s.wakeWord) return { ok: false };
    const ear = earProvider(s);
    if (!ear || !wavBase64) return { ok: false };
    const mem0 = store.getMemory();
    // 1.48.1: "Suhbat" bitta qisqa so'z — uni og'ir lug'at-ishora va qayta urinishlarsiz,
    // tez eshitamiz. Gap uzunroq bo'lsa (so'z + buyruq) lug'at ishorasi saqlanadi, lekin
    // qayta urinishlar baribir yo'q (kutish qisqa bo'lsin).
    const durSec = Math.max(0, (String(wavBase64).length * 0.75 - 44) / 32000);
    const t = await gemini.transcribe({
      ...ear, wavBase64, fast: true,
      hint: durSec > 1.8
        ? understand.vocabHint({ apps: appsCache || [], people: mem0.people, lexicon: mem0.lexicon, userName: s.userName || '' })
        : 'Gapiruvchi uyg‘otuvchi so‘z aytadi: “Suhbat”.',
    });
    const text = (t.text || '').trim();
    if (!text) return { ok: true, hit: false };
    const m = understand.wakeMatch(text);
    if (m.hit) return { ok: true, hit: true, rest: m.rest, text };
    // 1.27.0: egasining jurnalida ko'rindi — "uyg'otuvchi so'z emas, eshitilgani:
    // «Chromeni yopib qo'y»" — ya'ni ANIQ buyruq aytilgan, lekin «Suhbat» demagani
    // uchun tashlab yuborilgan. Qisqa, niyatga tushadigan buyruq uyg'otuvchi so'zsiz
    // qabul qilinadi. 1.38.0: shart QATTIQLASHTIRILDI (lib/intents.js directCommand):
    // ibora gapning kamida yarmini qoplashi kerak (televizor/mehmon gapi ichidagi
    // tasodifiy moslik o'tmaydi) va tashqariga ta'sir qiladigan vositalar (xabar,
    // qo'ng'iroq, shell, quvvat) bu yo'ldan BUTUNLAY chiqarildi — ilova ovoz egasini
    // ajratmasligi uchun. Rad etilgani jurnalga sababi bilan yoziladi.
    // 1.47.3: egasi "o'zidan o'zi ishlab ketyapti" dedi (skrinshot: "zoom.us ni och" ikki marta,
    // hech kim "Suhbat" demagan). Ilova ovoz EGASINI ajratmaydi — xonadagi, televizor yoki
    // Zoom uchrashuvidagi har qisqa gap buyruq bo'lib ketardi. Shuning uchun so'zsiz yo'l
    // endi SUKUT BO'YICHA O'CHIQ (settings.wakeDirect === true bo'lsagina ishlaydi).
    try {
      const d = intents.directCommand(text);
      if (d.direct && s.wakeDirect === true) return { ok: true, hit: true, rest: text, text, direct: true };
      if (d.direct) log.info('wake', `so'zsiz buyruq O'CHIQ (wakeDirect): "${text.slice(0, 60)}" — "Suhbat" deyilmagan`);
      if (d.tool) log.info('wake', `so'zsiz buyruq rad etildi (${d.why}): "${text.slice(0, 60)}"`);
    } catch (_) {}
    return { ok: true, hit: false, text };
  } catch (e) { return { ok: false, error: e.message }; }
});
// Tez transkripsiya: band paytda aytilgan gapni navbatga olishdan oldin matnga aylantiradi
// ("to'xta"mi yoki yangi buyruqmi). Hech narsa bajarmaydi, faqat eshitadi.
ipcMain.handle('stt:quick', async (_e, wavBase64) => {
  try {
    const s = store.getSettings();
    const ear = earProvider(s);
    if (!ear || !wavBase64) return { ok: false };
    const mem0 = store.getMemory();
    const t = await gemini.transcribe({
      ...ear, wavBase64,
      hint: understand.vocabHint({ apps: appsCache || [], people: mem0.people, lexicon: mem0.lexicon, userName: s.userName || '' }),
    });
    return { ok: true, text: (t.text || '').trim(), model: t.model };
  } catch (e) { return { ok: false, error: e.message }; }
});
// Avtomatik rejimda topilgan modellarni (UI ko'rsatishi uchun) qaytaradi.
ipcMain.handle('gemini:autoModels', async () => {
  await refreshBestModels().catch(() => {});
  const s = store.getSettings();
  return { text: s.autoTextModel || '', lite: s.autoLiteModel || '', live: s.autoLiveModel || '' };
});
ipcMain.handle('gemini:chatAudio', async (_e, { wavBase64, history, text }) => {
  const settings = store.getSettings();
  const mem = store.getMemory();
  if (!account.geminiKeyFor(settings)) return { ok: false, error: 'API kalit yo‘q — akkaunt bilan kiring yoki kalit kiriting' };
  try {
    let systemPrompt = gemini.buildSystemPrompt({ settings, memory: mem, engine: 'backup' });
    // The backup engines answer in one JSON shot and carry no tools, so be straight about it
    // instead of letting the model claim it cannot use a computer at all.
    if (settings.jarvis && process.platform === 'darwin') {
      systemPrompt += '\n\nKOMPYUTER: ilova shu Mac’da ish bajara oladi, lekin ZAXIRA rejimida '
        + 'vositalar ishlamaydi. Foydalanuvchi fayl ochish yoki shunga o‘xshash ish so‘rasa — '
        + '“qila olmayman” dema; Sozlamalardan “Gemini Live” yoki “Claude” rejimiga o‘tsa '
        + 'bajarishingni ayt.';
    }
    const reply = await gemini.chatWithAudio({ apiKey: account.geminiKeyFor(settings), model: modelFor(settings, 'text'), systemPrompt, history, wavBase64, text });
    if (reply && reply.reply) reply.reply = understand.trimTalk(understand.fixReply(reply.reply));
    return { ok: true, ...reply };
  } catch (e) { log.error('backup', e.message); return { ok: false, error: e.message }; }
});

// ---------- IPC: Claude ----------
ipcMain.handle('claude:testKey', async (_e, { key, model } = {}) => {
  const s = store.getSettings();
  try {
    const r = await claude.testKey(key || s.claudeKey, model || s.claudeModel);
    return { ok: true, model: r.model };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('claude:listModels', async (_e, key) => {
  const s = store.getSettings();
  try { return { ok: true, models: await claude.listModels(key || s.claudeKey) }; }
  catch (e) { return { ok: false, error: e.message }; }
});

// One conversation turn with Claude as the brain.
// wavBase64 -> the ear transcribes it first; text -> straight to Claude.
// Returns the same shape as gemini:chatAudio so the renderer needs no special case.
// Foydalanuvchi "To'xtat" bossa — joriy ish (ovozli/yozma tur yoki saytdan buyruq) sikl chegarasida to'xtaydi.
const activeCancels = new Set();
ipcMain.handle('claude:cancel', () => { for (const c of activeCancels) c.stop = true; return activeCancels.size > 0; });

// ---------------------------------------------------------------------------
// NAVBAT va QO'LSIZ (mashina) REJIMI — lib/queue.js + lib/handsfree.js + lib/carvoice.js
//
// Nega: egasi mashina haydab turganda ekranga qaramaydi, tugma bosmaydi, javobni
// o'qimaydi. U gapiradi va ketadi. Shuning uchun har gap NAVBATGA tushadi, ilova
// birin-ketin bajaradi, natija OVOZDA keladi. Jimlik bu rejimda eng yomon holat.
//
// Butun ilovada BITTA navbat va BITTA CarMode bo'ladi: har turda yangisini
// yaratsak "navbatda nima bor" degan savol bo'sh navbatni ko'rsatardi.
// ---------------------------------------------------------------------------
const runningCancels = new Map();   // task.id -> {stop:boolean}
const navbatWaiters = new Map();    // task.id -> (natija) => void
// Suhbat tarixi navbat bilan DISKKA yozilmaydi (megabaytlar bo'lib fayl shishardi va
// shaxsiy gaplar navbat faylida qolib ketardi) — faqat shu seans xotirasida turadi.
const navbatHistory = new Map();    // task.id -> history
let lastSpokenReply = '';           // "yana ayt" uchun — oxirgi ovozda aytilgan javob

const navbat = Queue.fromJSON(store.getQueue(), {
  now: Date.now,
  // Ish bekor qilinsa ijrochiga to'xtash signalini beramiz — aks holda navbat
  // "bekor qilindi" deb hisoblab turardi, Mac'da esa ish davom etardi.
  onCancel: (task) => { const c = runningCancels.get(task.id); if (c) c.stop = true; },
  // Internet qaytgan-qaytmaganini startda bilmaymiz: pauzani ochiq qoldiramiz,
  // birinchi tarmoq xatosida pauza o'zi yonadi.
  paused: false,
});

function navbatSave() { try { store.setQueue(navbat.toJSON()); } catch (e) { log.error('navbat', e.message); } }
function navbatPush() { sendToRenderer('hamdard:navbat', navbat.status()); }
// Seans bo'lmasa ham gapiramiz: renderer 'hamdard:ayt' ni TTS bilan o'qiydi.
function navbatSay(text) { if (text) sendToRenderer('hamdard:ayt', { text, speak: true }); }

// ---- qo'lsiz rejim (CarMode) ----
let car = null;
function carOn() { return !!(car && car.state !== 'off'); }

function carStart(s = store.getSettings()) {
  if (!car) {
    car = new handsfree.CarMode({
      maxWords: 45,
      onSay: (text) => navbatSay(text),
      onAsk: ({ question }) => navbatSay(question),     // tasdiq savoli OVOZDA
      // CarMode'ning o'z navbati YO'Q: ish bitta haqiqiy navbatga tushadi.
      // id ham CarMode'dan olinadi, shunda taskDone/taskFailed o'z yozuvini topadi.
      onEnqueue: (task) => navbatAdd(task.text, { id: task.id }),
      onRun: (task) => navbatAdd(task.text, { id: task.id }),
      onLog: (level, msg) => (log[level] || log.info)('qolsiz', msg),
    });
  }
  navbat.setHandsFree(true);
  const st = car.start({ online: true });
  navbatPush();
  return st;
}

function carStop() {
  if (car) car.stop({ silent: true });
  car = null;
  navbat.setHandsFree(false);
  navbatPush();
  return { state: 'off' };
}

// ---- gapni ish turiga aylantirish ----
// Navbat kind/danger/needsScreen ni O'ZI topmaydi — bu Mac/niyat bilimi. Lokal
// lug'at (lib/intents.js) yetarli: AI chaqirilmaydi, ya'ni tezkor.
const KIND_OF_TOOL = {
  send_message: 'message', reminder_add: 'reminder', note_add: 'note', calendar_add: 'calendar',
};
function classifyTask(said) {
  let hit = null;
  try { hit = intents.detectIntents(said, 1)[0] || null; } catch (_) { hit = null; }
  const tool = hit ? hit.tool : '';
  return {
    kind: /\bclaude|klod\b/i.test(said) ? 'claude' : (KIND_OF_TOOL[tool] || (tool ? 'system' : '')),
    label: '',                                   // bo'sh bo'lsa queue.js gapdan oladi
    danger: !!(hit && hit.risk === 'tasdiq'),    // o'chirish/yuborish/qayta ishga tushirish
    needsScreen: tool ? handsfree.needsScreen(tool) : false,
    priority: /\b(hoziroq|darhol|tezda|birinchi)\b/i.test(said) ? 'now' : 'normal',
  };
}

function navbatAdd(said, extra = {}) {
  // Egasi YANGI buyruq berdi — demak davom etishni xohlaydi. Pauza o'z-o'zidan
  // ochilmasdi: "to'xta" deganidan keyin yoki bitta tarmoq xatosidan keyin navbat
  // ABADIY to'xtab qolardi va keyingi hamma buyruq jim yig'ilaverardi (1.16.1).
  if (navbat.paused) { log.info('navbat', `pauza ochildi (${navbat.pauseReason || 'sabab yo‘q'}) — yangi buyruq keldi`); navbat.resume(); }
  const { history, ...rest } = extra;
  const r = navbat.add({ said, ...classifyTask(said), ...rest });
  if (r.added && history && history.length) navbatHistory.set(r.id, history);
  navbatSave(); navbatPush();
  if (r.added) navbatPump();
  else log.info('navbat', `qo'shilmadi: ${r.reason}`);
  return r;
}

// KETMA-KET VAZIFA (1.20.0). Egasi bitta gapda bir nechta ish aytsa — "Claude'ga kir,
// keyin AI control bo'limiga kir, keyin uni qaytadan tizimla" — ilgari BUTUN gap bitta
// vazifa bo'lib ijrochiga ketardi: model birinchi ishni qilib qolganini unutardi. Endi
// qadamlar navbatga TARTIBI BILAN tushadi (bir vaqtda bitta ish: fokus talashmaydi).
// Har qadam o'z turida tushuniladi, lekin ijrochiga qaysi qadam ekani aytiladi.
function navbatAddChain(said, extra = {}) {
  const parts = chain.split(said, { isTaskLike: (x) => understand.isTaskLike(x) });
  if (parts.length < 2) return { chain: false, ...navbatAdd(said, extra) };
  const { history, ...rest } = extra;
  const ids = [];
  const done = [];
  parts.forEach((p, i) => {
    const note = chain.stepNote({ i: i + 1, total: parts.length, full: said, prev: parts.slice(0, i) });
    const r = navbatAdd(p, {
      ...rest,
      // Faqat BIRINCHI qadam egasining tarixini oladi — qolganlari qadam izohi bilan keladi.
      history: i === 0 ? history : null,
      meta: { ...(rest.meta || {}), chain: { i: i + 1, total: parts.length, full: said, note } },
    });
    if (r.added) { ids.push(r.id); done.push(p); }
  });
  log.info('navbat', `ketma-ket vazifa: ${ids.length}/${parts.length} qadam navbatga tushdi`);
  return { chain: true, parts, ids, steps: done, last: ids[ids.length - 1], added: ids.length > 0 };
}

// ---- ishchi: navbatni surib boruvchi ----
// Bir vaqtda FAQAT BITTA ish: ikki ish bir vaqtda Mac'ni boshqarsa fokus, kursor va
// klaviatura talashib matn boshqa oynaga yozilib ketardi.
let pumping = false;
const kutib = (ms) => new Promise(r => setTimeout(r, ms));
// Tarmoq pauzasi faqat `online` hodisasi bilan ochilardi. Lekin qisqa uzilishda brauzer
// `offline`/`online` bermaydi — navbat abadiy to'xtab qolardi. Endi o'zi qayta urinadi.
let tarmoqTimer = null;
function tarmoqQaytaUrin() {
  if (tarmoqTimer) return;
  tarmoqTimer = setTimeout(() => {
    tarmoqTimer = null;
    if (!navbat.paused || navbat.pauseReason !== 'internet yo‘q') return;
    navbat.resume(); navbatSave(); navbatPush();
    log.info('navbat', 'internet qaytganini tekshiryapman');
    navbatPump();
  }, 30000);
}
const TARMOQ_XATO = /(fetch failed|ENOTFOUND|ECONNRESET|ETIMEDOUT|EAI_AGAIN|network|internet|socket hang up|getaddrinfo)/i;

async function navbatPump() {
  if (pumping) return;
  pumping = true;
  try {
    for (;;) {
      const task = navbat.next();
      if (!task) break;
      navbatSave(); navbatPush();
      if (carOn()) car.taskStarted(task.id);

      const cancel = { stop: false };
      runningCancels.set(task.id, cancel);
      activeCancels.add(cancel);               // "To'xtat" tugmasi/Esc shu ishni ham to'xtatadi
      const s = store.getSettings();
      let out;
      try {
        out = task.meta && task.meta.claude
          ? await runClaudeTask(task.meta.claude, s, cancel)
          : await claudeTurn(s, cancel, {
            text: task.said,
            history: navbatHistory.get(task.id) || [],
            fromQueue: true,
            // Ketma-ket vazifaning qadami bo'lsa — ijrochi qaysi qadamda turganini biladi.
            chainNote: task.meta && task.meta.chain ? task.meta.chain.note : '',
          });
      } catch (e) { out = { ok: false, error: e.message }; }
      finally { activeCancels.delete(cancel); runningCancels.delete(task.id); navbatHistory.delete(task.id); }

      const waiter = navbatWaiters.get(task.id);
      navbatWaiters.delete(task.id);

      if (out && out.ok) navbat.done(task.id, { reply: out.reply || '' });
      else {
        const err = (out && out.error) || 'noma’lum xato';
        const r = navbat.fail(task.id, err);
        // Internet yo'q bo'lsa butun navbat to'xtaydi: qolgan ishlar ham xato berib
        // urinishlarini sarflardi, keyin "bajarilmadi" degan yolg'on hisobot chiqardi.
        if (TARMOQ_XATO.test(err)) {
          navbat.pause('internet yo‘q');
          tarmoqQaytaUrin();                      // 30 soniyadan keyin o'zi sinab ko'radi
          if (carOn()) car.networkLost(); else navbatSay('Internet yo‘q — navbatni to‘xtatib turdim.');
        } else if (r.willRetry) await kutib(2000);
      }
      navbatSave(); navbatPush();

      // Natijani kim aytadi: javobni kutib turgan tur bo'lsa — o'sha; qo'lsiz rejim
      // bo'lsa — CarMode (qisqartirib o'qiydi); aks holda bitta jumla.
      if (waiter) waiter(out);
      else if (carOn()) {
        if (out && out.ok) car.taskDone(task.id, out.reply || '');
        else if (car.online) car.taskFailed(task.id, (out && out.error) || '');
      } else navbatSay(navbatXabar(task, out));
    }
  } finally { pumping = false; }
}

// Fonda tugagan ish haqida BIR jumla. Bajarilmaganini yashirmaydi (loyiha qoidasi).
function navbatXabar(task, out) {
  const nom = task.label || task.said;
  if (out && out.ok) return (out.reply || '').trim() || `Bajardim: ${nom}.`;
  const holat = navbat.get(task.id);
  if (holat && holat.state === 'pending') return '';     // yana urinamiz — hali gapirmaymiz
  return `Bajarilmadi: ${nom} — ${(out && out.error) || 'sabab noma’lum'}.`;
}

// ---- boshqaruv buyruqlari (lib/carvoice.js) ----
// Bular AI'ga BORMAYDI: "to'xta" tushunish+ijro yo'lidan o'tsa (3–6 s) ma'nosini
// yo'qotadi — egasi javob kelmaganini ko'rib yana gapiradi.
async function runControl(ctl, s) {
  const say = (reply) => ({ ok: true, userSaid: null, reply, lang: 'uz', control: ctl.cmd, navbat: navbat.status() });

  switch (ctl.cmd) {
    case 'car_on':
      store.setSettings({ carMode: true });
      carStart(store.getSettings());
      return say('Qo‘lsiz rejim yoqildi, eshitaman.');

    case 'car_off':
      store.setSettings({ carMode: false });
      carStop();
      clearBlock();
      navbatPump();
      return say('Qo‘lsiz rejim o‘chdi.');

    // "O'sha sozlamani yoqib qo'y" / "qilaver" / "ruxsat ber" — egasi TO'SIQNI olishni
    // so'rayapti. Qaysi sozlama ekanini SO'RAMAYMIZ: to'siqni biz qo'ygandik, nomi bizda.
    case 'allow_now': {
      const b = activeBlock();
      if (!b) return null;                       // to'siq yo'q — gap AI'ga ketsin
      if (b.why === 'handsfree') {
        store.setSettings({ carMode: false });
        carStop();
        clearBlock();
        const n = navbat.status().pending;
        navbatPump();
        return say(`Qo‘lsiz rejim o‘chdi${n ? `, kutib turgan ${n} ta ishni bajaryapman` : ''}.`);
      }
      return null;
    }

    case 'stop_now': {
      // Eng muhim yo'l: gapirishni ham, ishni ham to'xtatadi.
      for (const c of activeCancels) c.stop = true;
      sendToRenderer('hamdard:stopSpeech', {});          // Player.stop() — barge-in yo'li
      const cur = navbat.current();
      if (cur) navbat.cancel(cur.id);
      navbat.pause('egasi to‘xtatdi');
      navbatSave(); navbatPush();
      return say('To‘xtatdim.');
    }

    case 'what_doing': {
      const st = navbat.status();
      const cur = navbat.current();
      if (!cur) return say(st.pending ? `Hozir bo‘shman, navbatda ${st.pending} ta ish bor.` : 'Hozir hech narsa qilmayapman.');
      return say(`${cur.label || cur.said} ustida ishlayapman${st.pending ? `, yana ${st.pending} ta kutyapti` : ''}.`);
    }

    case 'queue_list':
      return say(navbat.summarize({ maxItems: 3 }));

    case 'cancel_all': {
      // Hamma ishni tozalash: bajarilayotgani ham to'xtaydi.
      for (const c of activeCancels) c.stop = true;
      const r = navbat.cancelAll();
      navbatSave(); navbatPush();
      return say(r.cancelled ? `${r.cancelled} ta ishni bekor qildim, navbat bo‘sh.` : 'Navbat allaqachon bo‘sh edi.');
    }

    case 'cancel_task': {
      const target = ctl.arg === 'last'
        ? (navbat.items().filter(t => t.state === 'pending').pop() || null)
        : navbat.current();
      if (!target) return null;                          // bekor qilinadigan ish yo'q
      navbat.cancel(target.id);
      navbatSave(); navbatPush();
      return say(`${target.label || target.said} bekor qilindi.`);
    }

    case 'skip': {
      const cur = navbat.current();
      if (!cur) return null;
      navbat.cancel(cur.id);
      navbatSave(); navbatPush(); navbatPump();
      return say('Keyingisiga o‘tdim.');
    }

    case 'repeat':
      return lastSpokenReply ? say(lastSpokenReply) : null;

    case 'shorter':
      store.setSettings({ speakLength: 'short' });
      return say('Xo‘p, qisqa aytaman.');

    case 'louder':
    case 'quieter': {
      const step = ctl.cmd === 'louder' ? 0.15 : -0.15;
      const vol = Math.max(0.4, Math.min(1.5, Number(s.ttsVolume || 1) + step));
      store.setSettings({ ttsVolume: vol });
      sendToRenderer('hamdard:ttsVolume', { volume: vol });
      return say(ctl.cmd === 'louder' ? 'Balandroq aytaman.' : 'Sekinroq aytaman.');
    }
  }
  return null;
}

// ---- Claude CLI'ga ish topshirish ----
// Papkani TAXMIN QILMAYMIZ: noto'g'ri papkada "testni tuzat" butun boshqa loyihani
// buzadi va bu qaytarib bo'lmaydigan zarar.
async function runClaudeTask(ct, s, cancel) {
  const ix = loadIndex();
  const have = await macClaude.detect({ index: ix });
  if (!have.installed) {
    // Qo'lsiz rejimda brauzer OCHILMAYDI — modul o'zi rad etadi (handsFree: true).
    const r = await macClaude.browserFallback({ prompt: ct.prompt, handsFree: carOn() });
    return { ok: true, reply: r.note || r.summary || 'Claude’ni brauzerda ochdim.', lang: 'uz' };
  }

  // carvoice faqat NOM beradi ("ai-control") — haqiqiy yo'lni mac-claude topadi.
  let folder = null;
  if (ct.folder) {
    const nom = String(ct.folder).toLowerCase();
    const mos = (have.folders || []).filter(p => path.basename(p).toLowerCase() === nom);
    if (mos.length === 1) folder = mos[0];
    else if (mos.length > 1) {
      return { ok: true, lang: 'uz', needsAnswer: 'claude_folder', pending: ct,
        reply: `“${ct.folder}” nomli ${mos.length} ta papka bor — qaysi birida ishlasin?` };
    }
  }
  const ok = macClaude.checkFolder(folder);
  if (!ct.confident || !ok.ok) {
    return { ok: true, lang: 'uz', needsAnswer: 'claude_folder', pending: ct,
      reply: ok.ok ? 'Qaysi loyihada ishlashim kerak?' : ok.why };
  }

  const onProgress = ({ text }) => { if (text) sendToRenderer('hamdard:progress', { text, speak: true }); };

  if (ct.mode === 'ask') {
    const r = await macClaude.askQuestion({ question: ct.prompt, folder: ok.folder, onProgress });
    return { ok: true, lang: 'uz', reply: r.ok ? `Claude shunday deydi: ${r.answer}` : `Javob olinmadi — ${r.error}` };
  }

  // Fayl o'zgartirish — bir martalik OVOZLI tasdiq (ekran kartasi qo'lsizda ishlamaydi).
  let allowWrite = true;
  if (carOn()) {
    const nomi = path.basename(ok.folder);
    const javob = await car.confirmNeeded(`Claude ${nomi} loyihasida fayllarni o‘zgartiradi. Ruxsat beraymi?`);
    allowWrite = !!javob.ok;
  }
  const r = await macClaude.runTask({
    prompt: ct.prompt, folder: ok.folder, allowWrite, onProgress,
    budgetUsd: null,
  });
  if (r.output) log.info('claude-cli', String(r.output).slice(0, 4000));
  return { ok: true, lang: 'uz', reply: r.summary || 'Natija bo‘sh qaytdi.', changed: r.changed };
}

ipcMain.handle('claude:turn', async (_e, { wavBase64, history, text }) => {
  const s = store.getSettings();

  // 1) Quloq shu yerda: navbatga MATN tushadi (audio emas — navbat diskda saqlanadi).
  let said = (text || '').trim();
  let sttModel = null;
  if (!said && wavBase64) {
    const ear = earProvider(s);
    if (!ear) return { ok: false, error: 'Ovozni matnga aylantirish uchun Gemini kaliti kerak, yoki yozma rejimga o‘ting.' };
    const mem0 = store.getMemory();
    try {
      const t = await gemini.transcribe({
        ...ear, wavBase64,
        hint: understand.vocabHint({ apps: appsCache || [], people: mem0.people, lexicon: mem0.lexicon, userName: s.userName || '' }),
      });
      said = (t.text || '').trim();
      sttModel = t.model;
    } catch (e) { return { ok: false, error: e.message }; }
    // Gapirdi-yu, matnga aylanmadi (shovqin, noaniq) — jim qolmaymiz.
    if (!said) return { ok: false, reprompt: true, error: 'Eshitolmadim, yana bir marta ayting.' };
  }
  if (!said) return { ok: false, error: 'Bo‘sh buyruq' };
  const shown = understand.fixText(said, { lexicon: store.getMemory().lexicon || [] }) || said;
  if (wavBase64) sendToRenderer('hamdard:heard', { text: shown });

  // 2) Tasdiq kutilayotgan bo'lsa gap — JAVOB, yangi buyruq emas. Aks holda CarMode uni
  //    navbatga qo'yib yuborardi va xavfli ish 20 soniyadan keyin bekor bo'lardi.
  if (carOn() && car.status().waitingConfirm) {
    car.confirmAnswer(said);
    return { ok: false, silent: true, userSaid: shown, sttModel };
  }
  // Ekranli tasdiq kutilmayotgan, lekin navbatdagi xavfli ish tasdiq kutyapti.
  const kutayotgan = navbat.needsConfirm()[0];
  if (kutayotgan) {
    const javob = handsfree.parseConfirm(said);
    if (javob === 'yes') {
      navbat.confirm(kutayotgan.id, true); navbatSave(); navbatPush(); navbatPump();
      return { ok: true, userSaid: shown, reply: 'Bajaryapman.', navbat: navbat.status(), sttModel };
    }
    if (javob === 'no' || javob === 'cancel') {
      navbat.confirm(kutayotgan.id, false); navbatSave(); navbatPush();
      return { ok: true, userSaid: shown, reply: 'Bekor qildim.', navbat: navbat.status(), sttModel };
    }
    // 'later' yoki tushunarsiz — pastdagi oddiy yo'l davom etadi, jim qolmaymiz.
  }

  // 3) Boshqaruv gapi AI'ga BORMAYDI: "to'xta" javob kutib turmasligi kerak.
  const ctl = carvoice.parseControl(said, { blocked: !!activeBlock() });
  if (ctl) {
    const out = await runControl(ctl, s);
    if (out) return { ...out, userSaid: shown, sttModel };
    // out === null — bu buyruq hozirgi holatda ma'nosiz (navbat bo'sh); jim o'tmaymiz.
  }

  // 4) "Claude'imga kirib shu ishni qil" — navbatga alohida tur bo'lib tushadi
  //    (20 daqiqa ketishi mumkin, shuning uchun fonda bajariladi).
  const ct = carvoice.parseClaudeTask(said);
  if (ct) {
    const r = navbatAdd(said, { kind: 'claude', meta: { claude: ct } });
    if (!r.added) return { ok: true, userSaid: shown, reply: 'Buni allaqachon qabul qilgandim — navbatda turibdi.', navbat: navbat.status(), sttModel };
    return { ok: true, userSaid: shown, reply: r.ahead > 0 ? `Qabul qildim — ${r.position}-bo‘lib Claude’ga topshiraman.` : 'Claude’ga topshirdim, jarayonni aytib boraman.', queued: true, navbat: navbat.status(), sttModel };
  }

  // 5) Qo'lsiz rejim: gapni holat mashinasiga beramiz. U o'zi qaror qiladi — hoziroq
  //    bajarish, navbatga qo'yish yoki aks-sadoni tashlash. Javob OVOZDA keladi,
  //    shuning uchun tur `silent` bilan tugaydi (renderer xato ko'rsatmaydi).
  if (carOn()) {
    car.heard(said);
    return { ok: false, silent: true, userSaid: shown, navbat: navbat.status(), sttModel };
  }

  // 6) Oddiy rejim: ish navbatga tushadi, lekin navbat bo'sh bo'lsa xulq O'ZGARMAYDI —
  //    egasi javobni shu turda oladi.
  // KETMA-KET VAZIFA (1.20.0): "X qil, keyin Y qil" — qadamlar navbatga tartibi bilan
  // tushadi. Oxirgi qadamning natijasi shu turda qaytadi, oldingilari bajarilgani sayin
  // ovozda aytiladi (navbatning o'z xabari) — egasi kutib o'tirmaydi.
  const zan = navbatAddChain(said, { history });
  if (zan.chain) {
    if (!zan.added) return { ok: false, error: 'Ketma-ket vazifa navbatga qo‘shilmadi' };
    const kutadi = navbat.needsConfirm().filter(t => zan.ids.includes(t.id));
    if (kutadi.length) {
      return { ok: true, userSaid: shown, confirmId: kutadi[0].id, navbat: navbat.status(), sttModel,
        reply: `${zan.steps.length} ta ish qabul qildim. Ulardan “${kutadi[0].label || kutadi[0].said}” tasdiq so‘raydi — “ha” deng.` };
    }
    const oxirgi = await new Promise(resolve => { navbatWaiters.set(zan.last, resolve); navbatPump(); });
    const bosh = `${zan.steps.length} ta ishni ketma-ket bajardim.`;
    const son = (oxirgi && oxirgi.reply) ? `${bosh} ${oxirgi.reply}` : bosh;
    return { ...(oxirgi || { ok: false, error: 'Javob kelmadi' }), reply: son, userSaid: shown, sttModel, navbat: navbat.status() };
  }
  const r = zan;
  if (!r.added) {
    if (r.reason === 'takror') return { ok: true, userSaid: shown, reply: 'Buni allaqachon qabul qilgandim — navbatda turibdi.', takror: true, navbat: navbat.status(), sttModel };
    return { ok: false, error: 'Navbatga qo‘shilmadi: ' + r.reason };
  }
  const tasdiq = navbat.needsConfirm().find(t => t.id === r.id);
  if (tasdiq) {
    return { ok: true, userSaid: shown, reply: `“${r.task.label || said}” — tasdiqlaysizmi? “ha” deng, bajaraman.`, confirmId: r.id, navbat: navbat.status(), sttModel };
  }
  if (r.ahead > 0) {
    const o = ['birinchi', 'ikkinchi', 'uchinchi', 'to‘rtinchi', 'beshinchi'][r.position - 1] || `${r.position}-`;
    return { ok: true, userSaid: shown, reply: `Qabul qildim — ${o} bo‘lib bajaraman.`, queued: true, navbat: navbat.status(), sttModel };
  }
  const natija = await new Promise(resolve => { navbatWaiters.set(r.id, resolve); navbatPump(); });
  return { ...(natija || { ok: false, error: 'Javob kelmadi' }), userSaid: shown, sttModel, navbat: navbat.status() };
});

async function claudeTurn(s, cancel, { wavBase64, history, text, fromQueue, chainNote }) {
  if (!account.claudeKeyFor(s)) return { ok: false, error: 'Claude kaliti kiritilmagan — Sozlamalardan kalit kiriting yoki akkaunt bilan kiring' };
  const engine = s.engine === 'claude-text' ? 'claude-text' : 'claude-voice';
  let said = text || '';
  let sttModel = null;

  try {
    if (wavBase64) {
      const ear = earProvider(s);
      if (!ear) return { ok: false, error: 'Ovozni matnga aylantirish uchun Gemini kaliti kerak, yoki yozma rejimga o‘ting.' };
      const mem0 = store.getMemory();
      const t = await gemini.transcribe({
        ...ear, wavBase64,
        hint: understand.vocabHint({ apps: appsCache || [], people: mem0.people, lexicon: mem0.lexicon, userName: s.userName || '' }),
      });
      said = (t.text || '').trim();
      sttModel = t.model;
      // Gapirdi-yu, matnga aylanmadi (shovqin, noaniq) — jim qolmaymiz: yumshoq qaytarib so'raymiz.
      if (!said) return { ok: false, reprompt: true, error: 'Eshitolmadim, yana bir marta ayting.' };
      // Faqat tinish belgisi/raqam qolgan bo'lsa — bu gap emas, shovqin parchasi. Buyruq qilinmaydi.
      if (!/[a-z\u0400-\u04ff\u2018\u2019'\u02bb]/i.test(said))
        return { ok: false, reprompt: true, error: 'Eshitolmadim, yana bir marta ayting.' };
      // Eshitilган gapni DARHOL (tuzatilgan holda) ko‘rsat — egasi to‘g‘ri yozilganini shu zahoti ko‘radi.
      sendToRenderer('hamdard:heard', { text: understand.fixText(said, { lexicon: store.getMemory().lexicon || [] }) || said });
    }
    const jarvisOn = !!(s.jarvis && process.platform === 'darwin' && s.jarvisAutonomy !== 'suggest');
    let systemPrompt = gemini.buildSystemPrompt({ settings: s, memory: store.getMemory(), engine, agent: jarvisOn });

    // Saying "I cannot control computers" would be wrong — the app can, the switch is just off.
    if (!s.jarvis && process.platform === 'darwin') {
      systemPrompt += '\n\nKOMPYUTER: bu ilova shu Mac’da ish bajara oladi (fayl qidirish va ochish, '
        + 'papka tartibga solish, dastur ochish, ekranni ko‘rish, eslatma qo‘yish), lekin hozir '
        + '“Jarvis rejimi” O‘CHIQ. Foydalanuvchi kompyuterda biror ish so‘rasa — “men qila olmayman” '
        + 'yoki “men faqat suhbatdoshman” deb AYTMA. Buning o‘rniga qisqa ayt: yuqori o‘ngdagi '
        + '“Kompyuterim” tugmasidan Jarvis rejimini yoqsin, shunda bajaraman.';
    }

    // Jarvis mode: Claude may use the Mac tools, so run the agent loop instead of a single turn.
    if (jarvisOn) {
      systemPrompt += '\n\n' + jarvisPromptBlock(s);
      // Darhol javob beramiz — tushunish/ijro boshlanmasidan oldin "qabul qildim" degan belgi,
      // shunda uzun jim payt qotib qolgandek tuyulmaydi.
      sendToRenderer('hamdard:progress', { text: ackLine(), speak: true });
      // Avval gapni tushunamiz (dastur › bo'lim › chat), keyin ijrochiga topshiramiz. Tushunishni
      // 4.5 soniyadan oshirmaymiz — kechiksa, lokal ishoralar bilan ijrochiga o'tamiz (u o'zi ham tushunadi).
      sendToRenderer('hamdard:toolStep', { phase: 'call', name: 'understand', note: 'Tushunyapman…' });
      const { block: understood, result: uRes } = await understandCommand(s, said, history, { timeoutMs: 4500, fastLocal: true });
      // Ekranda EGASIGA to‘g‘ri yozilgani ko‘rinsin: AI tuzatgan matn > lokal tuzatish > xom STT.
      const shownSaid = (uRes && ((uRes.ai && uRes.ai.fixed) || uRes.fixed))
        || understand.fixText(said, { lexicon: store.getMemory().lexicon || [] }) || said;
      // Egasi buyurgan ishni bajarmaguncha ishlaymiz: qadam/vaqt chegarasi ish yarim qolsa,
      // jim to‘xtamaymiz — holatni tekshirib, yangi davra bilan davom etamiz (lib/persist.js).
      // Faqat egasi To‘xtat desa yoki bir xil qadamda qotib qolsak to‘xtaymiz.
      const r = await persist.runUntilDone({
        // Ketma-ket vazifaning qadami bo'lsa — qaysi qadam ekani va takrorlamaslik
        // ko'rsatmasi xabarga qo'shiladi (1.20.0).
        messages: claude.historyToMessages(history, [said, understood, chainNote ? '[KETMA-KET VAZIFA] ' + chainNote : '']
          .filter(Boolean).join('\n\n')),
        goal: said,
        shouldStop: () => cancel.stop,
        // "Shunday qilaymi?" — javob emas, tugamagan ish (1.18.0). Bitta qo'shimcha davra.
        asks: (t) => understand.asksPermission(t),
        onContinue: (n) => sendToRenderer('hamdard:toolStep', { phase: 'call', name: 'continue', note: `Ish tugamadi — davom etyapman (${n})…` }),
        run: (messages) => claude.chatAgent({
          apiKey: account.claudeKeyFor(s),
          model: s.claudeModel || claude.DEFAULT_MODEL,
          system: systemPrompt,
          messages,
          tools: macActions.TOOLS,
          onTool: (name, args) => runTool(name, args, s),
          onStep: (step) => { if (win && !win.isDestroyed()) win.webContents.send('hamdard:toolStep', step); },
          shouldStop: () => cancel.stop,
          temperature: 0.8,
          // Driving an app on screen is a dozen small steps — open, look, click, type, check.
          maxRounds: 40,
          // Opening Premiere can take two minutes on its own, and that is inside one tool call.
          budgetMs: 420000,
        }),
      });
      if (r.truncated) log.warn('claude', `vosita sikli to‘xtadi (${r.stoppedEarly}), ${r.rounds} qadam, ${r.continues || 0} marta davom etildi${r.gaveUp ? ', chegara: ' + r.gaveUp : ''}`);
      else if (r.continues) log.info('claude', `ish ${r.continues} marta davom ettirilib tugadi`);
      if (!r.reply || !r.reply.trim()) return { ok: false, error: 'Claude javobi bo‘sh qaytdi' };
      // GAPSIZ (1.19.0): kirish so'zi, jarayonni aytib berish, sabab tushuntirish va
      // "yana nimadir kerakmi?" javobdan OLIB TASHLANADI. Egasi: "barchasini gapsiz,
      // ya'ni tushuntirishlarsiz qiladigan qilgin". Mazmunli javob (o'qilgan xabarlar,
      // topilgan fayllar) kesilmaydi — faqat naqshlar bo'yicha ishlaydi.
      lastSpokenReply = understand.trimTalk(understand.fixReply(r.reply.trim()));   // "yana ayt" uchun
      // Shu navbatda ish sozlama tufayli KEYINGA SURILGAN bo'lsa, javobdagi "yozdim/
      // yubordim" da'vosi yolg'on bo'ladi (1.16.6, egasining sinovida aynan shu bo'ldi).
      // YOLG'ON RUXSAT AYBLOVI (1.18.0). Egasining sinovida ilova "ruxsat muammosi tufayli
      // o'qiy olmayapman" dedi va "AI Suhbat qo'shilganiga aminmisiz?" deb so'radi — ruxsatlar
      // esa joyida edi, xato kodda edi. Endi ayblov bo'lsa ROSTDAN tekshiriladi: ruxsat joyida
      // bo'lsa ayblov javobdan olib tashlanadi va haqiqat yoziladi.
      if (understand.blamesPermission(lastSpokenReply)
          && !(r.toolsUsed || []).some(u => u.name === 'check_permissions')) {
        try {
          const perm = await macActions.impl.check_permissions({}, {});
          lastSpokenReply = understand.fixBlame(lastSpokenReply, perm);
          log.info('ruxsat', `ayblov tekshirildi: ${perm && perm.ok ? 'ruxsatlar joyida' : 'rostdan yetishmaydi'}`);
        } catch (e) { log.warn('ruxsat', `tekshirib bo‘lmadi: ${e.message}`); }
      }
      lastSpokenReply = understand.guardDone(lastSpokenReply, {
        deferred: !!activeBlock(),
        why: activeBlock() && activeBlock().why === 'handsfree'
          ? 'qo‘lsiz (mashina) rejimi yoqiq, ekran kerak bo‘lgan ish keyinga surildi' : '',
      });
      return {
        ok: true, userSaid: shownSaid, reply: lastSpokenReply, lang: guessLang(r.reply),
        model: r.model, sttModel, toolsUsed: r.toolsUsed,
      };
    }

    const reply = await claude.chatTurn({
      apiKey: account.claudeKeyFor(s),
      model: s.claudeModel || claude.DEFAULT_MODEL,
      systemPrompt, history, text: said,
    });
    // Oddiy suhbatda ham eshitilgan gap EGASIGA to‘g‘ri yozilib ko‘rinsin (imlo tuzatiladi, ma’no emas).
    if (wavBase64) reply.userSaid = understand.fixText(said, { lexicon: store.getMemory().lexicon || [] }) || said;
    if (reply.reply) { reply.reply = understand.trimTalk(understand.fixReply(reply.reply)); lastSpokenReply = reply.reply; }
    return { ok: true, ...reply, sttModel };
  } catch (e) {
    log.error('claude', e.message);
    return { ok: false, error: e.message };
  }
}

// ---------- IPC: navbat va qo'lsiz rejim ----------
ipcMain.handle('navbat:holat', () => navbat.status());
ipcMain.handle('navbat:royxat', () => navbat.items());
ipcMain.handle('navbat:qosh', (_e, said) => navbatAdd(String(said || '')));
ipcMain.handle('navbat:bekor', (_e, id) => {
  const r = id ? navbat.cancel(id) : navbat.cancelAll();
  navbatSave(); navbatPush();
  return r;
});
ipcMain.handle('navbat:tasdiq', (_e, { id, ok } = {}) => {
  const r = navbat.confirm(id, ok !== false);
  navbatSave(); navbatPush(); navbatPump();
  return r;
});
ipcMain.handle('navbat:pauza', (_e, { pause, reason } = {}) => {
  const r = pause ? navbat.pause(reason || '') : navbat.resume();
  navbatSave(); navbatPush();
  if (!pause) navbatPump();
  return r;
});
ipcMain.handle('navbat:aytib', (_e, nima) => (
  nima === 'tugagan' ? navbat.summarizeDone() : nima === 'eski' ? navbat.summarizeStale() : navbat.summarize()
));

// Internet. Ish BEKOR QILINMAYDI: navbatda saqlanadi va qaytganda davom etadi.
ipcMain.handle('navbat:tarmoq', (_e, online) => {
  if (online) {
    navbat.resume(); navbatSave(); navbatPush();
    if (carOn()) car.networkBack(); else navbatPump();
  } else {
    // Tarmoqsiz urinishni davom ettirish foydasiz — to'xtatamiz, lekin ish `pending`
    // ga qaytadi (urinish hisobi saqlanadi, ish yo'qolmaydi).
    for (const c of activeCancels) c.stop = true;
    const run = navbat.current();
    if (run) navbat.fail(run.id, 'internet uzildi');
    navbat.pause('internet yo‘q');
    navbatSave(); navbatPush();
    if (carOn()) car.networkLost();
  }
  return navbat.status();
});

ipcMain.handle('handsfree:set', (_e, on) => {
  store.setSettings({ carMode: !!on });
  return on ? carStart(store.getSettings()) : carStop();
});
ipcMain.handle('handsfree:status', () => ({
  on: carOn(),
  mode: car ? car.status() : null,
  queue: navbat.status(),
  summary: navbat.summarize({ maxItems: 3 }),
}));
// Mikrofon chegaralari renderer'ga (renderer lib/* ni require qila olmaydi).
ipcMain.handle('handsfree:preset', (_e, mode) => handsfree.micPreset(mode));
// Mikrofon uzildi — JIM QOLMAYMIZ, ovozda aytiladi.
ipcMain.handle('handsfree:micLost', () => (carOn() ? car.micLost() : null));
// Live dvigatel transkriptini ham boshqaruv tekshiruvidan o'tkazish uchun.
ipcMain.handle('carvoice:control', async (_e, said) => {
  const c = carvoice.parseControl(String(said || ''), { blocked: !!activeBlock() });
  return c ? await runControl(c, store.getSettings()) : null;
});

// ---------- IPC: Jarvis (this Mac) ----------
ipcMain.handle('jarvis:confirmReply', (_e, { id, ok }) => {
  const fn = pendingConfirms.get(id);
  if (fn) { pendingConfirms.delete(id); fn(ok); return true; }
  return false;
});

ipcMain.handle('jarvis:status', () => {
  const s = store.getSettings();
  const ix = loadIndex();
  return {
    enabled: !!s.jarvis,
    autonomy: s.jarvisAutonomy || 'full',
    platform: process.platform,
    builtAt: ix ? ix.builtAt : '',
    stats: ix ? ix.stats : null,
    roots: ix ? ix.roots : (s.indexRoots && s.indexRoots.length ? s.indexRoots : macIndex.defaultRoots()),
    writeRoots: (s.writeRoots && s.writeRoots.length ? s.writeRoots : macActions.defaultWriteRoots()),
    apps: appsCache ? appsCache.length : 0,
    toolCount: macActions.TOOLS.length,
  };
});

ipcMain.handle('jarvis:scan', async () => {
  if (process.platform !== 'darwin') return { ok: false, error: 'Faqat macOS' };
  if (scanSignal && !scanSignal.cancelled) return { ok: false, error: 'Skanerlash allaqachon ketyapti' };
  const s = store.getSettings();
  scanSignal = { cancelled: false };
  const roots = s.indexRoots && s.indexRoots.length ? s.indexRoots : macIndex.defaultRoots();
  log.info('index', 'scan boshlandi: ' + roots.join(', '));
  try {
    const ix = await new Promise((resolve, reject) => {
      setImmediate(() => {
        try {
          resolve(macIndex.scan({
            roots, signal: scanSignal,
            onProgress: (p) => { if (win && !win.isDestroyed()) win.webContents.send('hamdard:scanProgress', p); },
          }));
        } catch (e) { reject(e); }
      });
    });
    appsCache = macIndex.listApps();
    saveIndex(ix);
    // Someone who just scanned their machine wants this on; make it so rather than
    // leaving them to hunt for a checkbox they already walked past.
    const patch = { indexBuiltAt: ix.builtAt, indexStats: ix.stats };
    const wasOff = !store.getSettings().jarvis;
    if (wasOff) patch.jarvis = true;
    store.setSettings(patch);
    log.info('index', `scan tugadi: ${ix.stats.files} fayl, ${ix.stats.projects} loyiha, ${ix.stats.ms} ms`);
    return { ok: true, stats: ix.stats, builtAt: ix.builtAt, apps: appsCache.length, projects: ix.projects.slice(0, 20), turnedOn: wasOff };
  } catch (e) {
    log.error('index', e.message);
    return { ok: false, error: e.message };
  } finally { scanSignal = null; }
});

ipcMain.handle('jarvis:cancelScan', () => { if (scanSignal) scanSignal.cancelled = true; return true; });

ipcMain.handle('jarvis:search', async (_e, { query, kind, limit }) => {
  const ix = loadIndex();
  if (!ix) return { ok: false, error: 'Indeks yo‘q — avval “O‘rgan” tugmasini bosing' };
  return { ok: true, files: macIndex.search(ix, query, { kind: kind || null, limit: limit || 20 }) };
});

// 1.24.0: `app_status` vositasi uchun oxirgi ma'lum holat keshlanadi (appInfo() sinxron).
let lastPerms = null;
let lastUsage = null;
// 1.29.0: ESHITISH STATISTIKASI — renderer har ~10 soniyada gate hisobotini yuboradi;
// app_status (“o'zingni tekshir”, “meni eshitmayapsan”) shu raqamlarga tayanadi, taxmin emas.
let lastVoice = null;
ipcMain.on('voice:stats', (_e, st) => { try { lastVoice = { ...(st || {}), at: Date.now() }; } catch (_) {} });
ipcMain.handle('jarvis:permissions', async (_e, opts) => {
  const r = await permissions.checkAll(opts || {});
  try { lastPerms = r && r.items ? r.items : r; } catch (_) {}
  return r;
});
ipcMain.handle('jarvis:requestScreen', async () => {
  try { return await permissions.requestScreen(); }
  catch (e) { return { ok: false, note: e.message }; }
});
ipcMain.handle('jarvis:openPane', async (_e, which) => permissions.openPane(which));
ipcMain.handle('jarvis:signature', async () => permissions.signatureInfo(app.getPath('exe').replace(/\/Contents\/MacOS\/.*$/, '')));
ipcMain.handle('jarvis:relaunch', () => { app.relaunch(); app.exit(0); });
ipcMain.handle('jarvis:pickFolder', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'multiSelections'] });
  return { ok: !r.canceled, folders: r.filePaths || [] };
});
ipcMain.handle('jarvis:runTool', async (_e, { name, args }) => runTool(name, args));

// End-to-end self-test: settings, index, one real tool, and one real Claude turn with the
// tools attached. It answers the only question that matters — where the chain breaks.
ipcMain.handle('jarvis:tools', () => ({
  ok: true,
  tools: macActions.TOOLS.map(t => ({ name: t.name, description: t.description, parameters: t.parameters })),
}));
ipcMain.handle('jarvis:selfTest', async () => {
  const s = store.getSettings();
  const steps = [];
  const add = (name, ok, detail) => steps.push({ name, ok, detail: String(detail || '').slice(0, 300) });

  add('Jarvis rejimi yoqilgan', !!s.jarvis, s.jarvis ? 'ha' : 'Kompyuterim panelidan yoqing');
  add('macOS', process.platform === 'darwin', process.platform);
  add('Mustaqillik', s.jarvisAutonomy !== 'suggest', s.jarvisAutonomy || 'full');
  add('Claude kaliti', !!account.claudeKeyFor(s), s.claudeKey ? 'bor' : (s.accountToken ? 'akkaunt orqali (server)' : 'yo‘q'));
  add('Ovoz dvigateli Claude', /^claude-/.test(s.engine || ''), s.engine);

  const ix = loadIndex();
  add('Indeks', !!ix, ix ? `${ix.stats.files} fayl, ${ix.stats.projects} loyiha` : 'yo‘q — “O‘rgan”ni bosing');

  // The screen primitives are the ones most likely to be missing a macOS permission, and the
  // error they throw on their own is the useless -1719, so each is probed separately here.
  if (process.platform === 'darwin') {
    try {
      const ui = await macUi.selfTest();
      for (const st of ui.steps) add(st.name, st.ok, st.detail);
    } catch (e) { add('Ekranni boshqarish', false, e.message); }
  }

  try {
    const r = await macActions.execute('list_folder', { folder: require('os').homedir() + '/Desktop', limit: 5 }, {
      getIndex: () => ix, getApps: () => appsCache,
      writeRoots: () => (s.writeRoots && s.writeRoots.length ? s.writeRoots : macActions.defaultWriteRoots()),
    });
    add('Vosita ishlaydi (list_folder)', true, `${r.count} ta element`);
  } catch (e) { add('Vosita ishlaydi (list_folder)', false, e.message); }

  if (account.claudeKeyFor(s)) {
    try {
      const prompt = gemini.buildSystemPrompt({ settings: s, memory: store.getMemory(), engine: 'claude-text', agent: true })
        + '\n\n' + jarvisPromptBlock(s);
      let called = null;
      const r = await claude.chatAgent({
        apiKey: account.claudeKeyFor(s), model: s.claudeModel || claude.DEFAULT_MODEL, system: prompt,
        messages: [{ role: 'user', content: 'Desktop papkamda nechta fayl bor? Vositadan foydalanib aniqla.' }],
        tools: macActions.TOOLS, maxRounds: 3,
        onTool: async (name, args) => {
          called = name;
          try {
            const out = await macActions.execute(name, args, {
              getIndex: () => ix, getApps: () => appsCache,
              writeRoots: () => (s.writeRoots && s.writeRoots.length ? s.writeRoots : macActions.defaultWriteRoots()),
            });
            return { ok: true, result: out };
          } catch (e) { return { ok: false, error: e.message }; }
        },
      });
      add('Claude vositani chaqirdi', !!called, called ? `${called} — javob: ${(r.reply || '').slice(0, 90)}` : 'chaqirmadi — javob: ' + (r.reply || '').slice(0, 120));
    } catch (e) { add('Claude vositani chaqirdi', false, e.message); }
  }

  return { ok: steps.every(x => x.ok), steps };
});

// ---------- IPC: OpenAI ----------
ipcMain.handle('gemini:liveSystemPrompt', (_e, { engine } = {}) => {
  const settings = store.getSettings();
  // Live engines get the Mac tools too, so they need the same briefing Claude gets.
  if (settings.jarvis && process.platform === 'darwin' && settings.jarvisAutonomy !== 'suggest') {
    const base = gemini.buildSystemPrompt({ settings, memory: store.getMemory(), engine });
    return base + '\n\n' + jarvisPromptBlock(settings);
  }
  return gemini.buildSystemPrompt({ settings, memory: store.getMemory(), engine: engine || 'live' });
});
ipcMain.handle('gemini:ttsPreview', async (_e, { voice }) => {
  const settings = store.getSettings();
  if (!settings.apiKey) return { ok: false, error: 'API kalit yo‘q' };
  try { return { ok: true, ...(await gemini.ttsPreview({ apiKey: settings.apiKey, voice })) }; }
  catch (e) { return { ok: false, error: e.message }; }
});

// ---------- IPC: TTS (Edge, free) ----------
// Speak a reply. Edge has the real Uzbek voices but is blocked on some networks, so we fall
// through to macOS's own speech, which needs no key and no internet.
// Which voice source actually worked last time.
//
// In 'auto' mode Edge was tried first on every single sentence. On a network where Microsoft
// refuses — 403 is the normal answer from Uzbekistan — that meant waiting out two dead
// endpoints before the working voice even started, on every reply. Once a source has failed
// we stop leading with it, and we re-try it occasionally in case the network changed.
let ttsPreferred = null;
let ttsDemotedAt = 0;
const TTS_RETRY_DEMOTED = 10 * 60 * 1000;
let lastElevenWhy = '';   // 1.25.0: klonlangan ovoz nega ishlamadi (quota / bad_key / network)

function elevenReady(s = {}) { return !!(s.elevenKey && s.elevenVoiceId); }

function ttsOrder(want, settings = {}) {
  // 1.25.0: klonlangan ovoz sozlangan bo'lsa BIRINCHI u sinaladi — egasi "haqiqiy
  // odam tovushi" so'radi. Oylik limit tugasa zanjir o'zi Edge/Mac'ga tushadi
  // (egasi "baribir tugab qoladi" dedi), ya'ni ilova JIM QOLMAYDI.
  const all = [...(elevenReady(settings) ? ['eleven'] : []), 'edge', 'gemini', 'mac'];
  if (want === 'eleven') return elevenReady(settings) ? ['eleven', 'edge', 'mac'] : ['edge', 'mac'];
  if (want !== 'auto') return [want];
  if (ttsPreferred && Date.now() - ttsDemotedAt < TTS_RETRY_DEMOTED) {
    return [ttsPreferred, ...all.filter(x => x !== ttsPreferred)];
  }
  return all;   // nothing known, or time to give the preferred order another chance
}
function ttsWorked(source) {
  if (ttsPreferred !== source) log.info('tts', `manba: ${source}`);
  ttsPreferred = source;
  ttsDemotedAt = Date.now();
}

async function speakText(text, lang, prosody, settings = store.getSettings()) {
  const want = settings.ttsProvider || 'auto';
  const errors = [];
  let elevenFell = '';
  const order = ttsOrder(want, settings);

  for (const source of order) {
    const r = await speakVia(source, text, lang, prosody, settings, errors);
    if (r) { ttsWorked(source); return elevenFell ? { ...r, fellBack: elevenFell } : r; }
    if (source === 'eleven') elevenFell = lastElevenWhy || 'xato';
    if (want !== 'auto' && want !== 'eleven') return { ok: false, error: errors[errors.length - 1] || 'ovoz olinmadi' };
  }
  log.error('tts', errors.join(' | '));
  return { ok: false, error: errors.join(' | ') || 'Ovoz manbai topilmadi' };
}

/**
 * 1.25.1: OVOZNI FAYLGA YOZISH — `sound_check` shu orqali gapiradi.
 * Egasi "qaysi tilda gapiryapsan o'zbekcha gapirsin" dedi. Sabab o'lchandi:
 * `sound_check` o'zi `say` ni chaqirardi, egasining Mac'ida esa o'zbek/turkcha
 * ovoz YO'Q (`pickVoice(…,'uz')` → **Albert**, inglizcha), ya'ni o'zbek matni
 * inglizcha o'qilardi. Endi vosita butun ovoz ZANJIRIDAN o'tadi
 * (klon ovoz → Edge uz-UZ → Gemini → Mac), ya'ni ilova gapiradigan ovozning
 * AYNAN o'zi chalinadi; manba qaytariladi va Mac ovoziga tushilsa buni
 * chaqiruvchi ochiq aytadi ("o'zbekcha gapirdim" DEMA).
 */
async function ttsToFile(text, lang = 'uz') {
  const r = await speakText(String(text || ''), lang);
  if (!r || !r.ok) return { ok: false, note: (r && r.error) || 'ovoz olinmadi' };
  const base = path.join(require('os').tmpdir(), `aisuhbat-ovoz-${Date.now()}`);
  try {
    if (r.mp3Base64) {
      const f = base + '.mp3';
      fs.writeFileSync(f, Buffer.from(r.mp3Base64, 'base64'));
      return { ok: true, file: f, source: r.source };
    }
    if (r.wavBase64) {
      const f = base + '.wav';
      fs.writeFileSync(f, Buffer.from(r.wavBase64, 'base64'));
      return { ok: true, file: f, source: r.source, voice: r.voice || '', turkish: !!r.turkish };
    }
    if (r.pcmBase64) {
      // Gemini xom PCM qaytaradi (16-bit, mono) — `afplay` uchun WAV sarlavhasi kerak.
      const pcm = Buffer.from(r.pcmBase64, 'base64');
      const rate = Number(r.sampleRate) || 24000;
      const h = Buffer.alloc(44);
      h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8);
      h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20);
      h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28);
      h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
      h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
      const f = base + '.wav';
      fs.writeFileSync(f, Buffer.concat([h, pcm]));
      return { ok: true, file: f, source: r.source };
    }
  } catch (e) { return { ok: false, note: 'faylga yozilmadi: ' + e.message }; }
  return { ok: false, note: 'ovoz ma’lumoti bo‘sh' };
}

/** One voice source. Returns a reply, or null so the caller tries the next. */
async function speakVia(source, text, lang, prosody, settings, errors) {
  if (source === 'eleven') {
    // Egasining klonlangan ovozi. Xato BOSILMAYDI: sababi jurnalga yoziladi va
    // `lastElevenWhy` ga qo'yiladi, chaqiruvchi keyingi manbaga tushadi.
    lastElevenWhy = '';
    const r = await eleven.synthesize(text, {
      key: settings.elevenKey, voiceId: settings.elevenVoiceId,
      model: settings.elevenModel || eleven.DEF_MODEL,
    });
    if (r.ok) return { ok: true, mp3Base64: r.mp3.toString('base64'), source: 'eleven' };
    lastElevenWhy = r.why || 'xato';
    errors.push('eleven: ' + (r.note || r.why));
    log.error('tts', 'eleven ' + r.why + ' — ' + (r.note || ''));
    return null;
  }

  if (source === 'edge') {
    try {
      const voice = lang === 'en' ? settings.edgeVoiceEn : settings.edgeVoiceUz;
      const mp3 = await edgeTts.synthesize(text, voice, { prosody });
      return { ok: true, mp3Base64: mp3.toString('base64'), source: 'edge' };
    } catch (e) { errors.push(e.message); return null; }
  }

  if (source === 'gemini') {
    if (!settings.apiKey) { errors.push('gemini: kalit yo‘q'); return null; }
    try {
      const r = await gemini.ttsPreview({ apiKey: settings.apiKey, voice: settings.liveVoice, text });
      return { ok: true, pcmBase64: r.pcmBase64, sampleRate: r.sampleRate, source: 'gemini' };
    } catch (e) { errors.push('gemini: ' + e.message); return null; }
  }

  if (source === 'mac') {
    try {
      const r = await macTts.synthesize(text, lang, {
        voice: lang === 'en' ? settings.macVoiceEn : settings.macVoiceUz,
        prosody,
      });
      return { ok: true, wavBase64: r.wav.toString('base64'), source: 'mac', voice: r.voice, turkish: r.turkish };
    } catch (e) { errors.push(e.message); return null; }
  }

  return null;   // unknown source name: let the caller move on
}

ipcMain.handle('tts:speak', async (_e, { text, lang }) => {
  const settings = store.getSettings();
  const r = await speakText(text, lang, edgeTts.prosodyFor(), settings);
  if (!r.ok) log.error('tts', r.error);
  return r;
});
ipcMain.handle('eleven:voices', async () => eleven.listVoices({ key: store.getSettings().elevenKey }));
ipcMain.handle('eleven:quota', async () => eleven.quota({ key: store.getSettings().elevenKey }));
ipcMain.handle('eleven:test', async (_e, a = {}) => {
  const s2 = store.getSettings();
  return eleven.test({
    key: a.key || s2.elevenKey,
    voiceId: a.voiceId || s2.elevenVoiceId,
    model: s2.elevenModel || eleven.DEF_MODEL,
  });
});

ipcMain.handle('tts:active', async () => {
  const s2 = store.getSettings();
  const voices = await macTts.listVoices();
  const uz = macTts.pickVoice(voices, 'uz', s2.macVoiceUz);
  const info = voices.find(v => v.name === uz) || null;
  return {
    provider: s2.ttsProvider || 'auto',
    hasEdge: true,
    hasGemini: !!s2.apiKey,
    hasEleven: elevenReady(s2),
    elevenVoice: s2.elevenVoiceName || '',
    elevenWhy: lastElevenWhy || '',
    macVoice: uz,
    macLang: info ? info.lang : '',
    turkish: !!(info && info.lang.startsWith('tr')),
    turkishInstalled: voices.some(v => v.lang.startsWith('tr')),
    total: voices.length,
  };
});
ipcMain.handle('tts:openVoiceSettings', async () => {
  await shell.openExternal('x-apple.systempreferences:com.apple.preference.universalaccess?TTS');
  return { ok: true };
});
ipcMain.handle('tts:macVoices', async () => {
  // Asked for exactly when the user has just downloaded a voice, so skip the cache.
  try { return { ok: true, voices: await macTts.listVoices({ fresh: true }) }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('tts:diagnose', async () => {
  try { return { ok: true, rows: await edgeTts.diagnose() }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('tts:preview', async (_e, { voice, lang, source }) => {
  const settings = store.getSettings();
  const name = settings.aiName || APP_NAME;
  const text = lang === 'en' ? `Hello! I am ${name}. How are you feeling today?` : `Assalomu alaykum! Men ${name}man. Bugun qalaysiz? Yaxshi o‘tiribsizmi?`;
  try {
    if (source === 'mac') {
      const r = await macTts.synthesize(text, lang, { voice, prosody: edgeTts.prosodyFor({}) });
      return { ok: true, wavBase64: r.wav.toString('base64'), source: 'mac', voice: r.voice, spoken: r.spoken };
    }
    if (source === 'eleven') {
      // 1.25.0: klonlangan ovoz namunasi. Ishlamasa Edge'ga JIMGINA o'tmaydi —
      // sababi qaytariladi, chunki egasi AYNAN o'z ovozini eshitmoqchi.
      const r = await eleven.synthesize(text, {
        key: settings.elevenKey, voiceId: voice || settings.elevenVoiceId,
        model: settings.elevenModel || eleven.DEF_MODEL,
      });
      if (!r.ok) return { ok: false, error: r.note || r.why, why: r.why };
      return { ok: true, mp3Base64: r.mp3.toString('base64'), source: 'eleven' };
    }
    const mp3 = await edgeTts.synthesize(text, voice, { prosody: edgeTts.prosodyFor({}) });
    return { ok: true, mp3Base64: mp3.toString('base64'), source: 'edge' };
  } catch (e) { return { ok: false, error: e.message }; }
});

// ---------- IPC: misc ----------
ipcMain.handle('app:info', () => ({ version: app.getVersion(), name: APP_NAME, userData: app.getPath('userData'), platform: process.platform, arch: process.arch }));
ipcMain.handle('app:openExternal', (_e, url) => shell.openExternal(url));
ipcMain.handle('app:openUserData', () => shell.openPath(app.getPath('userData')));
ipcMain.handle('app:sessionState', (_e, live) => { sessionLive = !!live; return true; });
ipcMain.handle('autopilot:status', () => {
  const s = store.getSettings();
  const st = autopilotState(s);
  return {
    cfg: autopilotCfg(s),
    next: autopilot.nextRunText(autopilotCfg(s), st),
    ready: !!(account.claudeKeyFor(s) && s.jarvis && process.platform === 'darwin'),
    why: !account.claudeKeyFor(s) ? 'Claude kaliti kiritilmagan' : (!s.jarvis ? 'Jarvis rejimi o‘chiq' : ''),
    reports: st.reports.slice(-10).reverse().map(r => ({ ...r, title: autopilot.TITLES[r.kind] || '' })),
  };
});
ipcMain.handle('autopilot:set', (_e, patch) => {
  const cur = autopilotCfg();
  const next = { ...cur, ...(patch || {}) };
  store.setSettings({ autopilot: next });
  return next;
});
ipcMain.handle('autopilot:runNow', async (_e, kind) => runAutopilot(kind || 'watch', { manual: true }));
ipcMain.handle('app:testNotification', () => { fireReminder(); return true; });

// ---------- Akkaunt: sayt (server) bilan ulanish ----------
// Login -> xotira akkauntda yuradi (GPT/Claude kabi), saytdan berilgan buyruq shu
// qurilmada bajariladi, yangi versiya chiqsa "Yangilash" tugmasi chiqadi.

function deviceInfo() {
  const os = require('os');
  return { deviceName: os.hostname().replace(/\.local$/, ''), platform: process.platform === 'darwin' ? 'mac' : 'win' };
}

/** Lokal va serverdagi xotirani birlashtirib ikkala tomonda ham yangilaydi. */
async function syncAccountMemory() {
  const s = store.getSettings();
  if (!s.accountToken) return;
  try {
    const r = await account.syncMemory(
      s, s.accountToken, store.getMemory(), s.syncVersion || 0,
      (lokal, server) => memoryLib.mergeImport(lokal, server),
    );
    store.setMemory(r.memory);
    store.setSettings({ syncVersion: r.version });
    log.info('account', `xotira sinxronlandi (v${r.version})`);
  } catch (e) { log.warn('account', 'xotira sinxroni: ' + e.message); }
}

ipcMain.handle('account:status', async () => {
  const s = store.getSettings();
  const u = s.accountToken ? await account.usage(s) : null;
  if (u) lastUsage = { plan: u.plan || '', sarf: u.sarf || null };
  return {
    plan: u ? u.plan : '', sarf: u ? u.sarf : null, devices: u ? u.devices : [], unread: u ? u.unread : 0,
    loggedIn: !!s.accountToken,
    email: s.accountEmail || '',
    name: s.accountName || '',
    serverUrl: account.serverUrl(s),
    update: updateInfo,
  };
});

ipcMain.handle('account:login', async (_e, { email, parol, royxat, name, serverUrl }) => {
  const patch = serverUrl !== undefined ? { serverUrl: String(serverUrl || '').trim() } : {};
  let s = store.setSettings(patch);
  try {
    let r;
    if (royxat) {
      r = await account.register(s, { name, email, parol });
      // Ro'yxatdan keyin qurilmani ham ulab qo'yamiz (alohida kirish so'ramaymiz).
      r = await account.login(s, { email, parol, ...deviceInfo() });
    } else {
      r = await account.login(s, { email, parol, ...deviceInfo() });
    }
    store.setSettings({
      accountToken: r.token,
      accountEmail: r.user.email,
      accountName: r.user.name || '',
      syncVersion: (r.memory && r.memory.version) || 0,
    });
    // Serverda xotira bo'lsa — lokal bilan birlashtiramiz (hech narsa yo'qolmaydi).
    if (r.memory && r.memory.memory) {
      store.setMemory(memoryLib.mergeImport(store.getMemory(), r.memory.memory));
    }
    await syncAccountMemory();
    log.info('account', `kirdi: ${r.user.email}`);
    return { ok: true, user: r.user };
  } catch (e) {
    if (e.code === 'qurilma_limiti') return { ok: false, error: e.message, code: e.code, devices: e.devices };
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('account:logout', async () => {
  const s = store.getSettings();
  store.setSettings({ accountToken: '', accountEmail: '', accountName: '', syncVersion: 0 });
  log.info('account', 'chiqdi');
  return { ok: true };
});

// Egasi bilan suhbat (Pro sotib olish uchun): ochilganda xabarlar o'qildi bo'ladi.
ipcMain.handle('account:inbox', async () => {
  const s = store.getSettings();
  if (!s.accountToken) return { ok: false, error: 'Kirilmagan' };
  try { const r = await account.inbox(s, s.accountToken); lastUnread = 0; return { ok: true, messages: r.messages || [] }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('account:send', async (_e, text) => {
  const s = store.getSettings();
  if (!s.accountToken) return { ok: false, error: 'Kirilmagan' };
  try { const r = await account.sendMessage(s, s.accountToken, text); return { ok: true, messages: r.messages || [] }; }
  catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('account:devices', async () => {
  const s = store.getSettings();
  if (!s.accountToken) return { ok: false, error: 'Kirilmagan' };
  try { const r = await account.me(s, s.accountToken); return { ok: true, user: r.user }; }
  catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('account:sync', () => syncAccountMemory().then(() => ({ ok: true })));

// ---- Saytdan kelgan buyruqlar: polling va bajarish ----
let cmdTimer = null;
let cmdBusy = false;
let cmdFails = 0;

async function runSiteCommand(s, cmd) {
  sendToRenderer('hamdard:siteCmd', { phase: 'start', text: cmd.text });
  log.info('siteCmd', cmd.text.slice(0, 120));
  const ck = account.claudeKeyFor(s);
  let ok = false, natija = '';
  try {
    const jarvisOn = !!(s.jarvis && process.platform === 'darwin' && s.jarvisAutonomy !== 'suggest' && ck);
    let system = gemini.buildSystemPrompt({ settings: s, memory: store.getMemory(), engine: 'claude-text', agent: jarvisOn });
    if (jarvisOn) {
      system += '\n\n' + jarvisPromptBlock(s)
        + '\n\nBu buyruq saytdagi paneldan keldi — foydalanuvchi kompyuter oldida bo‘lmasligi '
        + 'mumkin. Savol berib bo‘lmaydi: aniq bo‘lmasa eng oqilona talqinni tanla va bajar. '
        + 'Oxirida 1-3 jumla hisobot yoz.';
      const { block: understood } = await understandCommand(s, cmd.text, []);
      const cancel = { stop: false };
      activeCancels.add(cancel);
      const r = await persist.runUntilDone({
        messages: [{ role: 'user', content: understood ? cmd.text + '\n\n' + understood : cmd.text }],
        goal: cmd.text,
        shouldStop: () => cancel.stop,
        asks: (t) => understand.asksPermission(t),
        run: (messages) => claude.chatAgent({
          apiKey: ck, model: s.claudeModel || claude.DEFAULT_MODEL, system, messages,
          tools: macActions.TOOLS,
          onTool: (name, args) => runTool(name, args, s),
          maxRounds: 40, budgetMs: 420000, temperature: 0.7,
          shouldStop: () => cancel.stop,
        }),
      }).finally(() => activeCancels.delete(cancel));
      ok = !r.truncated; natija = (r.reply || '').trim() || 'Javobsiz tugadi';
    } else if (ck) {
      // Jarvis o'chiq (yoki Mac emas) — hech bo'lmasa maslahat sifatida javob beramiz.
      const r = await claude.chatTurn({
        apiKey: ck, model: s.claudeModel || claude.DEFAULT_MODEL,
        systemPrompt: system, history: [], text: cmd.text,
      });
      ok = true;
      natija = '(Jarvis o‘chiq — faqat javob) ' + r.reply;
    } else {
      natija = 'Claude kaliti yo‘q — buyruqni bajarib bo‘lmadi';
    }
  } catch (e) { natija = 'Xato: ' + e.message; }
  try { await account.cmdResult(s, s.accountToken, cmd.id, ok, natija); } catch (e) { log.warn('siteCmd', 'natija yuborilmadi: ' + e.message); }
  sendToRenderer('hamdard:siteCmd', { phase: 'done', text: cmd.text, ok, natija });
}

async function pollSiteCmd() {
  if (cmdBusy || sessionLive) return;         // jonli suhbat ustidan ish boshlamaymiz
  const s = store.getSettings();
  if (!s.accountToken) return;
  cmdBusy = true;
  try {
    const cmd = await account.pollCmd(s, s.accountToken);
    cmdFails = 0;
    if (cmd) await runSiteCommand(s, cmd);
  } catch (e) {
    if (e.code === 'uzilgan') return handleRevoked();
    if (++cmdFails === 3) log.warn('account', 'buyruq polling: ' + e.message);  // har xatoda emas
  } finally { cmdBusy = false; }
}

// Server bu qurilmani uzgan (boshqa joydan "Uzish" bosilgan) — tokenni tashlab, foydalanuvchiga aytamiz.
function handleRevoked() {
  const s = store.getSettings();
  if (!s.accountToken) return;
  store.setSettings({ accountToken: '', syncVersion: 0 });
  log.warn('account', 'qurilma serverda uzilgan — chiqarildi');
  sendToRenderer('hamdard:loggedOut', {});
}

// ---- Egasidan xabar: har 20 soniyada yangi xabar bormi (ilova yopiq tray'da ham ishlaydi) ----
let lastUnread = 0, inboxBusy = false;
async function pollInbox() {
  const s = store.getSettings();
  if (!s.accountToken || inboxBusy) return;
  inboxBusy = true;
  try {
    const r = await account.me(s, s.accountToken);
    const n = r.unread || 0;
    if (n > lastUnread) {
      if (Notification.isSupported()) {
        const nt = new Notification({ title: APP_NAME + ' — egasidan xabar', body: `${n} ta yangi xabar. Ochish uchun bosing.`, silent: false });
        nt.on('click', () => { showWindow(); sendToRenderer('hamdard:xabar', { unread: n, open: true }); });
        nt.show();
      }
    }
    lastUnread = n;
    sendToRenderer('hamdard:xabar', { unread: n, sarf: r.sarf || null, plan: r.user && r.user.plan });
  } catch (e) { if (e.code === 'uzilgan') handleRevoked(); /* boshqa xato: tarmoq yo'q — keyingi safar */ } finally { inboxBusy = false; }
}

// ---- Yangilanish: sayt yangi versiya chiqarsa "Yangilash" tugmasi ----
let updateInfo = null;
// 1.38.0 — Electron QOBIG'I eskirganini bilish. Oddiy yangilanish faqat app.asar ni
// almashtiradi; qobiq (Chromium/Node va ularning xavfsizlik yamoqlari) birinchi to'liq
// o'rnatishdan qoladi. Server releases.json'da `shellMin` (eng past maqbul Electron major)
// bersa, ilova o'zini solishtiradi: eskirgan bo'lsa jurnalga va appInfo().shell ga tushadi,
// self_check "to'liq pkg o'rnatish kerak" deydi. Server bermasa — tekshiruv jim turadi.
let shellMin = 0;
let shellWarned = false;

async function checkForUpdate(manual = false) {
  const s = store.getSettings();
  try {
    const r0 = await account.checkUpdate(s, app.getVersion(), process.platform);
    const u = r0 && r0.update;
    if (r0 && r0.shellMin) {
      shellMin = r0.shellMin;
      const cur = Number((process.versions.electron || '0').split('.')[0]);
      if (cur < shellMin && !shellWarned) {
        shellWarned = true;
        log.warn('shell', `Electron qobig'i eskirgan: ${process.versions.electron} < ${shellMin} — qobiq faqat TO'LIQ o'rnatishda yangilanadi`);
        sendToRenderer('hamdard:toast', { text: `Ilova qobig‘i eskirgan (Electron ${cur}, kerak ≥ ${shellMin}) — saytdan to‘liq o‘rnatuvchini bir marta o‘rnating`, kind: 'err' });
      }
    }
    if (u) {
      updateInfo = u;
      sendToRenderer('hamdard:update', u);
      if (!manual && Notification.isSupported()) {
        const n = new Notification({ title: APP_NAME, body: `Yangi versiya ${u.version} chiqdi — bir bosishda yangilang.`, silent: true });
        n.on('click', () => { showWindow(); sendToRenderer('hamdard:update', u); });
        n.show();
      }
    }
    return { ok: true, update: u, current: app.getVersion() };
  } catch (e) { return { ok: false, error: e.message, current: app.getVersion() }; }
}

ipcMain.handle('account:checkUpdate', () => checkForUpdate(true));

// Yuklab olib o'rnatuvchini ochadi — .pkg o'zi yopib-yangilab-qayta ochadi (AI-SUHBAT.md 9).
ipcMain.handle('account:installUpdate', async () => {
  if (!updateInfo) return { ok: false, error: 'Yangilanish topilmagan' };
  try {
    const res = await fetch(updateInfo.url);
    if (!res.ok) throw new Error(`Yuklab olinmadi (HTTP ${res.status})`);
    const buf = Buffer.from(await res.arrayBuffer());
    const file = path.join(app.getPath('temp'), path.basename(new URL(updateInfo.url).pathname) || `AI-Suhbat-${updateInfo.version}.pkg`);
    fs.writeFileSync(file, buf);
    log.info('update', `yuklab olindi: ${file} (${buf.length} bayt)`);
    await shell.openPath(file);
    return { ok: true, file };
  } catch (e) { return { ok: false, error: e.message }; }
});

function setupAccount() {
  // 20 soniya: server (Vercel+KV) bepul limitlariga ham sig'adi, buyruq ham ko'p kuttirmaydi.
  if (!cmdTimer) cmdTimer = setInterval(pollSiteCmd, 20000);
  setInterval(pollInbox, 20000); setTimeout(pollInbox, 4000);
  setTimeout(() => checkForUpdate(), 8000);
  setInterval(() => checkForUpdate(), 6 * 3600 * 1000);
}
