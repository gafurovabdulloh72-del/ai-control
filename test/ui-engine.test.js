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
      gemini: { listModels: async () => ({ ok: false }), testKey: async () => ({ ok: false }), chatAudio: noop,
        liveSystemPrompt: async () => '', ttsPreview: noop },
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
  // With no key at all the app opens settings by itself; clicking again would hit the overlay.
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
  const status = await page.$eval('#status', el => el.textContent);
  check('asks for a key, names both providers', /Claude/.test(status) && /Gemini/.test(status), status);
  await ctx.close();

  await browser.close();
  console.log(`\n${pass} ok, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
