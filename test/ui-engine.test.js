// Loads the real settings UI in Chromium with a stubbed preload bridge and checks that the
// engine dropdown only ever offers modes the keys on screen can run. This is the bug that
// shipped in 1.6.1: the dropdown stayed on "Gemini Live" and the app refused to start.
const path = require('path');
const { chromium } = require(process.env.PW + '/playwright');

const UI = 'file://' + path.join(__dirname, '..', 'renderer', 'index.html');

function stub(settings) {
  return (s) => {
    const noop = async () => ({ ok: true });
    window.__saved = [];
    window.hamdard = {
      settings: {
        get: async () => ({ ...s }),
        set: async (p) => { window.__saved.push(p); Object.assign(s, p); return { ...s }; },
      },
      log: { write: noop, open: noop, tail: async () => '' },
      memory: { get: async () => ({ facts: [], people: [], followUps: [], journal: [], stats: {} }), set: noop,
        deleteFact: noop, addFact: noop, deletePerson: noop, doneFollowUp: noop, addFollowUp: noop,
        clear: noop, exportFile: noop, importFile: noop, learn: noop },
      sessions: { list: async () => ({ ok: true, items: [], stats: {} }), get: noop, remove: noop, exportTxt: noop, relearn: noop },
      gemini: { listModels: async () => ({ ok: false }), autoModels: async () => ({ text: '', lite: '', live: '' }), testKey: async () => ({ ok: false }), chatAudio: noop,
        liveSystemPrompt: async () => '', ttsPreview: noop, wakeCheck: async () => ({ ok: true, hit: false }) },
      claude: { testKey: async () => ({ ok: true, model: 'claude-sonnet-5-5' }), listModels: async () => ({ ok: true, models: [] }), turn: noop },
      jarvis: {
        requestScreen: async () => ({ ok: true, note: '' }),
        status: async () => ({ enabled: false, autonomy: 'full', platform: 'darwin', builtAt: '', stats: null, roots: [], writeRoots: [], apps: 0, toolCount: 65 }),
        scan: noop, cancelScan: noop, search: noop,
        permissions: async () => ({ platform: 'darwin', items: [] }), openPane: noop,
        signature: async () => ({ identifier: 'uz.abdulloh.aisuhbat', authority: 'AI Suhbat Imzo' }),
        relaunch: noop, pickFolder: noop, runTool: noop, confirmReply: noop, tools: async () => ({ ok: true, tools: [] }) },
      autopilot: { status: async () => ({ cfg: { enabled: false }, ready: false, next: '', reports: [] }), set: noop, runNow: noop },
      tts: { speak: noop, preview: noop, active: async () => ({ turkishInstalled: true, macVoice: 'Yelda', macLang: 'tr-TR' }),
        macVoices: async () => ({ ok: true, voices: [{ name: 'Yelda', lang: 'tr-TR', sample: 'Merhaba' }, { name: 'Samantha', lang: 'en-US', sample: 'Hello' }] }),
        diagnose: noop, openVoiceSettings: noop },
      app: { info: async () => ({ version: '1.12.0', name: 'AI Suhbat', userData: '/tmp', platform: 'darwin', arch: 'arm64' }),
        openExternal: noop, openUserData: noop, testNotification: noop, sessionState: noop },
      account: { status: async () => (window.__acct || { loggedIn: false }), login: async () => ({ ok: false, error: 'stub' }),
        logout: noop, sync: noop, checkUpdate: noop, installUpdate: noop, devices: noop,
        inbox: async () => ({ ok: true, messages: [] }), send: async () => ({ ok: true, messages: [] }) },
      on: () => {},
    };
    navigator.mediaDevices = navigator.mediaDevices || {};
    navigator.mediaDevices.enumerateDevices = async () => [];
  };
}

const BASE = {
  apiKey: '', claudeKey: 'sk-ant-test',
  claudeModel: 'claude-sonnet-5-5', engine: 'live',
  userName: 'Abdulloh', aiName: 'AI Suhbat', language: 'auto', liveVoice: 'Sulafat',
  edgeVoiceUz: 'uz-UZ-SardorNeural', edgeVoiceEn: 'en-US-AndrewMultilingualNeural',
  showCaptions: true, memoryEnabled: true,
  liveModel: '', textModel: '', liteModel: '',
  textProvider: 'auto', personaExtra: '', micDeviceId: '', outputDeviceId: '',
  autoEndOnFarewell: true, autoFallback: true, saveTranscripts: true, keepInTray: true,
  launchAtLogin: false, globalHotkey: true, reminderEnabled: false, reminderTime: '21:00',
  jarvis: false, jarvisAutonomy: 'full', indexRoots: [], writeRoots: [],
};

let pass = 0, fail = 0;
function check(name, cond, extra = '') {
  if (cond) { console.log('  ok   ' + name); pass++; }
  else { console.log('  FAIL ' + name + (extra ? '\n       ' + extra : '')); fail++; }
}

async function open(settings) {
  const ctx = await browser.newContext();
  await ctx.addInitScript(stub(settings), settings);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(UI);
  await page.waitForTimeout(600);
  // Hech qanday kalit/akkaunt yo‘q bo‘lsa xush kelibsiz ekrani chiqadi; sozlamalar uchun uni yopamiz.
  if (await page.$eval('#welcome', el => !el.classList.contains('hidden'))) await page.click('#obLater');
  const open = await page.$eval('#settingsPanel', el => !el.classList.contains('hidden'));
  if (!open) await page.click('#btnSettings');
  await page.waitForTimeout(400);
  return { ctx, page, errors };
}

let browser;
(async () => {
  browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ^NOTFOUND'] });

  // --- case 1: Claude only, saved on a Gemini engine ---
  let { ctx, page, errors } = await open(JSON.parse(JSON.stringify(BASE)));
  console.log('Faqat Claude kaliti, saqlangan rejim Gemini');
  check('no page errors', errors.length === 0, errors.join(' | '));
  let engine = await page.$eval('#sEngine', el => el.value);
  check('engine moved off Gemini', !['live', 'hybrid', 'backup'].includes(engine), 'engine=' + engine);
  check('falls back to claude-text (no ear without Gemini)', engine === 'claude-text', 'engine=' + engine);
  const gemHidden = await page.$$eval('#sEngine option[data-gemini]', els => els.every(e => e.hidden && e.disabled));
  check('every mode needing Gemini is hidden', gemHidden);
  const uzVoices = await page.$$eval('#sMacVoiceUz option', els => els.map(e => e.value));
  check('Mac Uzbek voice list offers the Turkish voice', uzVoices.includes('Yelda'), uzVoices.join(','));
  check('voice source defaults to auto', (await page.$eval('#sTtsProvider', el => el.value)) === 'auto');
  check('nothing removed is still on the page', (await page.$$('#sOpenaiKey, #sSttProvider, #sPersona, #tHumor, #sNudge, #sChimes, #modeSwitch, #intentRow, #btnGames, #mWeekly, #moodBadge')).length === 0);
  await ctx.close();

  // --- case 2: both keys ---
  ({ ctx, page, errors } = await open({ ...JSON.parse(JSON.stringify(BASE)), apiKey: 'AIza-test' }));
  console.log('\nClaude + Gemini');
  check('no page errors', errors.length === 0, errors.join(' | '));
  engine = await page.$eval('#sEngine', el => el.value);
  check('a saved Gemini engine is kept when Gemini has a key', engine === 'live', 'engine=' + engine);
  const allShown = await page.$$eval('#sEngine option', els => els.every(e => !e.hidden));
  check('every mode is offered', allShown);
  const liveRow = await page.$eval('#liveVoiceRow', el => el.classList.contains('hidden'));
  check('Live voice row shown for the Live engine', liveRow === false);
  await ctx.close();

  // --- case 3: no keys ---
  ({ ctx, page, errors } = await open({ ...JSON.parse(JSON.stringify(BASE)), claudeKey: '' }));
  console.log('\nKalit yo‘q');
  check('no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
  // Kalit ham, akkaunt ham yo‘q: birinchi ochilish ekrani chiqadi va kirishni taklif qiladi.
  {
    const noKeys = { ...JSON.parse(JSON.stringify(BASE)), claudeKey: '' };
    const c = await browser.newContext();
    await c.addInitScript(stub(noKeys), noKeys);
    const pg = await c.newPage();
    const errs = []; pg.on('pageerror', e => errs.push(e.message));
    await pg.goto(UI); await pg.waitForTimeout(600);
    check('welcome screen shown on a fresh install', await pg.$eval('#welcome', el => !el.classList.contains('hidden')));
    check('welcome offers sign-in and own keys', !!(await pg.$('#obGo')) && !!(await pg.$('#obOwnKeys')));
    await pg.click('#obToggle');
    check('register mode asks for a name', await pg.$eval('#obNameRow', el => !el.classList.contains('hidden')));
    await pg.click('#obOwnKeys');
    await pg.waitForTimeout(300);
    check('own keys opens settings with the key field visible', await pg.$eval('#sClaudeKey', el => el.offsetParent !== null));
    check('no page errors on welcome flow', errs.length === 0, errs.join(' | '));
    await c.close();
  }

  // --- akkaunt bilan kirgan, o‘z kalitsiz: Claude/zaxira ishlaydi, Live yo‘q ---
  {
    const st = { ...JSON.parse(JSON.stringify(BASE)), claudeKey: '', apiKey: '', accountToken: 't', accountEmail: 'a@b.uz', accountName: 'Abdulloh', engine: 'claude-voice' };
    const c = await browser.newContext();
    await c.addInitScript(() => {
      window.__acct = { loggedIn: true, email: 'a@b.uz', name: 'Abdulloh', plan: 'bepul',
        sarf: { plan: 'bepul', bugun: 42, limit: 150, qoldi: 108 },
        devices: [{ id: 'd1', name: 'MacBook', platform: 'mac', active: true }], serverUrl: 'x' };
    });
    await c.addInitScript(stub(st), st);
    const pg = await c.newPage();
    const errs = []; pg.on('pageerror', e => errs.push(e.message));
    await pg.goto(UI); await pg.waitForTimeout(700);
    check('logged in: no welcome screen', await pg.$eval('#welcome', el => el.classList.contains('hidden')));
    check('chip shows the account name', (await pg.$eval('#chipText', el => el.textContent)) === 'Abdulloh');
    check('usage line shows today use', /42 \/ 150/.test(await pg.$eval('#usageLine', el => el.textContent)));
    await pg.click('#btnSettings'); await pg.waitForTimeout(400);
    check('plan card visible, sign-in form hidden',
      (await pg.$eval('#accLoggedIn', el => !el.classList.contains('hidden'))) && (await pg.$eval('#accLoggedOut', el => el.classList.contains('hidden'))));
    check('usage bar at 28%', (await pg.$eval('#usageFill', el => el.style.width)) === '28%');
    check('device listed', (await pg.$$('.acc-dev')).length === 1);
    await pg.click('#setTabs [data-tab=ovoz]');
    const opts = await pg.$$eval('#sEngine option', els => Object.fromEntries(els.map(e => [e.value, !e.disabled])));
    check('account: voice, text and backup modes available', opts['claude-voice'] && opts['claude-text'] && opts.backup, JSON.stringify(opts));
    check('account: Gemini Live needs an own key', !opts.live && !opts.hybrid, JSON.stringify(opts));
    check('tabs switch panes', (await pg.$eval('[data-pane=ovoz]', el => !el.classList.contains('hidden'))) && (await pg.$eval('[data-pane=akkaunt]', el => el.classList.contains('hidden'))));
    check('no page errors for logged-in account', errs.length === 0, errs.join(' | '));
    await c.close();
  }

  // --- bosh ekran: tayyor buyruq chiplari ko‘rinadi va bosiladi ---
  {
    const st = { ...JSON.parse(JSON.stringify(BASE)), claudeKey: '', apiKey: '', accountToken: 't', accountEmail: 'a@b.uz', accountName: 'Abdulloh', engine: 'claude-voice' };
    const c = await browser.newContext();
    await c.addInitScript(() => { window.__acct = { loggedIn: true, email: 'a@b.uz', name: 'Abdulloh', plan: 'bepul', sarf: { plan: 'bepul', bugun: 1, limit: 150, qoldi: 149 }, devices: [], serverUrl: 'x' }; });
    await c.addInitScript(stub(st), st);
    const pg = await c.newPage();
    const errs = []; pg.on('pageerror', e => errs.push(e.message));
    await pg.goto(UI); await pg.waitForTimeout(700);
    console.log('\nBosh ekran: tayyor buyruq chiplari');
    const chips = await pg.$$eval('#egChips .eg-chip', els => els.map(e => e.textContent.trim()));
    check('oltita tayyor chip ko‘rinadi', chips.length === 6, 'soni=' + chips.length);
    check('chiplar bo‘sh emas', chips.every(t => t.length > 3), JSON.stringify(chips));
    check('misol matni bosiladigan (role=button)', (await pg.$eval('#greetEg', el => el.getAttribute('role'))) === 'button');
    // "Boshqa misollar" bosilganda ro‘yxat yangilanadi (yana 6 ta chiqadi).
    await pg.click('#egMore'); await pg.waitForTimeout(100);
    const after = await pg.$$eval('#egChips .eg-chip', els => els.length);
    check('boshqa misollar ham 6 ta chip beradi', after === 6, 'soni=' + after);
    check('chip bosilsa dastur yiqilmaydi', errs.length === 0, errs.join(' | '));
    await c.close();
  }

  await browser.close();
  console.log(`\n${pass} ok, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
