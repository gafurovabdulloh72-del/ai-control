// Persistent local storage (settings.json + memory.json in the app's user data folder)
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const memory = require('./memory');

const DEFAULT_SETTINGS = {
  apiKey: '',
  userName: '',
  aiName: 'AI Suhbat',
  // Engine: 'claude-voice' | 'claude-text' | 'live' (Gemini Live) | 'hybrid' (Live + Edge Uzbek voice) | 'backup'
  engine: 'claude-voice',
  // 'auto' — kalit AYNAN qo'llab-quvvatlaydigan eng yangi modelni o'zi topib ishlatadi (pullik kalit shunda
  // bepuldan farq qiladi). Qo'lda model nomini yozsa — o'sha ishlatiladi. auto*Model — topilgan model keshi.
  liveModel: 'auto',
  liveModelFallback: 'gemini-2.5-flash-native-audio-preview-12-2025',
  textModel: 'auto',
  liteModel: 'auto',
  autoTextModel: '',
  autoLiteModel: '',
  autoLiveModel: '',
  liveVoice: 'Sulafat',
  edgeVoiceUz: 'uz-UZ-SardorNeural',
  edgeVoiceEn: 'en-US-AndrewMultilingualNeural',
  language: 'auto', // auto | uz | en
  showCaptions: true,
  memoryEnabled: true,
  wakeDirect: false,          // 1.47.3: uyg'otuvchi so'zsiz "aniq buyruq" (xonadagi gap o'zidan ishga tushmasin) — sukut O'CHIQ
  wakeWord: false,            // "Hey Suhbat" deb aytib qo'l tegizmay boshlash (ixtiyoriy; har gapni transkripsiya qiladi)
  // v1.16 — QO'LSIZ (mashina) rejimi: egasi haydab turganda ekranga qaramaydi, tugma
  // bosmaydi, javobni o'qimaydi. Shuning uchun javob qisqaradi, tasdiq OVOZDA so'raladi,
  // ekran kerak bo'ladigan ish esa navbatda to'xtaguncha kutadi.
  carMode: false,
  speakLength: 'normal',      // normal | short — qo'lsizda 'short' avtomatik qo'llanadi
  ttsVolume: 1,               // 0.4–1.5: mashinada balandroq kerak bo'ladi
  personaExtra: '',
  // v1.2 — devices, background behaviour, reminders, automation
  micDeviceId: '',            // '' = system default
  micSensitivity: 'normal',   // ovoz sezgirligi: sensitive | normal | strict (shovqinli joy — yon ovozlarni rad etadi)
  // 1.20.0 — mikrofon sinovida O'LCHANGAN chegara (rms). 0 = hali o'lchanmagan, taxmin
  // ishlatiladi. `minLoud` mutlaq raqam bo'lgani uchun har Mac'da boshqacha: egasi
  // “baqirishimga to'g'ri kelyapti” deganida aybdor aynan shu taxmin edi.
  micFloor: 0,
  outputDeviceId: '',
  keepInTray: true,           // closing the window keeps the app in the menu bar
  launchAtLogin: false,
  // Autopilot: work the app does without being asked. See lib/autopilot.js.
  autopilot: {
    enabled: false,
    morning: true, morningAt: '08:30',
    evening: true, eveningAt: '21:00',
    watch: true, watchEveryMin: 60, watchFrom: '09:00', watchTo: '21:00',
  },
  autopilotState: { lastRun: {}, told: [], reports: [] },
  reminderEnabled: false,
  reminderTime: '21:00',
  reminderLastFired: '',
  globalHotkey: true,         // ⌃⌥H shows the app and starts/ends a conversation
  autoEndOnFarewell: true,    // "xayr" / "bye" ends the session after the AI's reply
  autoFallback: true,         // if Live can't connect, use the backup engine for this session
  saveTranscripts: true,
  winBounds: null,
  textProvider: 'auto',       // auto | gemini | claude — who does memory extraction
  // v1.5 — Claude provider. Claude has no audio input, so:
  //   'claude-text'  = type, Claude answers, Edge speaks  -> ONLY the Claude key is needed
  //   'claude-voice' = ear (Gemini/OpenAI transcription) -> Claude -> Edge voice
  claudeKey: '',
  claudeModel: 'claude-sonnet-5-5',
  // v1.6 — "Jarvis": knows this Mac and can act on it
  jarvis: false,              // master switch; off until the user turns it on
  jarvisAutonomy: 'full',     // full = never ask | safe = confirm destructive | ask = confirm everything | suggest = never act
  // v1.15 — fon rejimi: egasi kompyuterda ishlayotganda uning ekraniga tegmasdan ish bajarish.
  // auto   = avval ko'rinmas yo'llar; ular bo'lmasa, egasi tegmayotgan bo'lsa fokus qarzga olinadi
  // always = hech qachon xalaqit berilmaydi (ko'rinmas yo'l bo'lmasa ish bajarilmaydi)
  // off    = eski xulq (dastur oldinga chiqadi, klaviatura bilan yoziladi)
  quietMode: 'auto',
  quietIdle: 20,              // egasi shuncha soniya tegmasa "bo'sh" deb hisoblanadi
  autonomyMigrated: false,    // set once by migrate(); see lib/store.js
  indexRoots: [],             // [] = the sensible defaults (Desktop, Documents, Downloads, Movies, Music, Pictures, iCloud)
  writeRoots: [],             // [] = same defaults; nothing outside these is ever written
  // v1.6.4 — voice source. Edge has native Uzbek voices but is blocked on some networks;
  // 'mac' uses this Mac's own speech (a Turkish voice reads Uzbek), which always works.
  ttsProvider: 'auto',        // auto = Edge, then macOS | edge | mac | eleven
  // v1.25.0 — EGASINING KLONLANGAN OVOZI (ElevenLabs). Kalit FAQAT shu Mac'da
  // (1-bo'lim, 2-qoida) va hech qachon jurnalga/repoga chiqmaydi. Oylik limit
  // tugasa ilova o'zi Edge/Mac ovoziga qaytadi.
  elevenKey: '',
  elevenVoiceId: '',
  elevenVoiceName: '',
  elevenModel: 'eleven_multilingual_v2',
  macVoiceUz: '',             // '' = pick the best Turkish voice installed
  macVoiceEn: '',
  indexBuiltAt: '',
  indexStats: null,
  // v2.0 — akkaunt (sayt bilan ulanish): xotira akkauntda yuradi, saytdan buyruq keladi,
  // yangilanish o'zi aytadi. serverUrl bo'sh = standart (lib/account.js DEFAULT_SERVER).
  serverUrl: '',
  accountToken: '',
  accountEmail: '',
  accountName: '',
  syncVersion: 0,             // serverdagi xotira versiyasi (sinxron uchun)
};

function dir() { return app.getPath('userData'); }
function settingsPath() { return path.join(dir(), 'settings.json'); }
function memoryPath() { return path.join(dir(), 'memory.json'); }

function readJson(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return fallback; }
}
function writeJson(p, obj) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, p);
}

let settingsCache = null;
let memoryCache = null;

// One-time migrations. A new default only reaches a fresh install — anyone who has used the
// app already has the old value written to disk, so a changed default silently does nothing
// for the only person who uses this app.
function migrate(s) {
  // He asked for no confirmation prompts ("men aytdimmi qilsin"), so the saved 'safe' has to
  // move too. Marked done so that choosing 'safe' again later is respected.
  if (!s.autonomyMigrated) {
    if (s.jarvisAutonomy === 'safe' || !s.jarvisAutonomy) s.jarvisAutonomy = 'full';
    s.autonomyMigrated = true;
  }
  // 1.12: the OpenAI engines are gone. Anyone saved on one lands on the nearest kept mode.
  if (/^openai-/.test(s.engine || '')) {
    s.engine = s.claudeKey ? (s.apiKey ? 'claude-voice' : 'claude-text') : 'live';
  }
  if (s.textProvider === 'openai') s.textProvider = 'auto';
  // 1.16: qo'lsiz rejim maydonlari. DEFAULT_SETTINGS ga qo'shish YETARLI EMAS — eski
  // settings.json diskda turadi va {...DEFAULT, ...onDisk} eski obyektni ustiga yozadi
  // emas, lekin yangi kalitlar yo'qligi uchun `undefined` bo'lib qolishi mumkin bo'lgan
  // joylarda aniq qiymat kerak (loyiha saboqlari, 11-bo'lim).
  if (typeof s.carMode !== 'boolean') s.carMode = false;
  if (s.speakLength !== 'short' && s.speakLength !== 'normal') s.speakLength = 'normal';
  const v = Number(s.ttsVolume);
  s.ttsVolume = Number.isFinite(v) && v >= 0.4 && v <= 1.5 ? v : 1;
  return s;
}

// A shallow {...copy} shares every nested object with the cache: `traits`, `autopilot`,
// `autopilotState`, `indexRoots`. A caller that did `s.autopilotState.lastRun[k] = …` was
// editing the live cache, so the change took effect even when the write that was supposed
// to persist it never happened — settings on screen and settings on disk could disagree
// with nothing to show for it. Hand out a real copy.
function copy(o) {
  try { return structuredClone(o); } catch (_) { return JSON.parse(JSON.stringify(o)); }
}

function getSettings() {
  if (!settingsCache) {
    const onDisk = readJson(settingsPath(), {});
    const fresh = !onDisk || Object.keys(onDisk).length === 0;
    settingsCache = migrate({ ...DEFAULT_SETTINGS, ...onDisk });
    // Persist the migration so it runs once, not on every launch.
    if (!fresh) { try { writeJson(settingsPath(), settingsCache); } catch (_) {} }
  }
  return copy(settingsCache);
}
function setSettings(patch) {
  settingsCache = { ...settingsCache || getSettings(), ...copy(patch || {}) };
  writeJson(settingsPath(), settingsCache);
  return copy(settingsCache);
}

function getMemory() {
  if (!memoryCache) memoryCache = memory.normalize(readJson(memoryPath(), null));
  return JSON.parse(JSON.stringify(memoryCache));
}
function setMemory(mem) {
  memoryCache = memory.normalize(mem);
  // keep a rolling backup of the previous file, just in case
  try { if (fs.existsSync(memoryPath())) fs.copyFileSync(memoryPath(), memoryPath() + '.bak'); } catch (_) {}
  writeJson(memoryPath(), memoryCache);
  return getMemory();
}

// ---------- navbat (lib/queue.js) ----------
// Alohida fayl: navbat sekundda bir necha marta o'zgaradi, settings.json esa kamdan-kam.
// Ikkisini bitta faylga qo'shsak har `next()` da butun sozlamalar — API kalitlar bilan
// birga — qayta yozilardi: keraksiz I/O va keraksiz xavf.
function queuePath() { return path.join(dir(), 'navbat.json'); }
let queueCache = null;

function getQueue() {
  if (!queueCache) queueCache = readJson(queuePath(), null) || { v: 1, items: [] };
  return copy(queueCache);
}
function setQueue(obj) {
  queueCache = copy(obj || { v: 1, items: [] });
  writeJson(queuePath(), queueCache);
  return copy(queueCache);
}

module.exports = { getSettings, setSettings, getMemory, setMemory, getQueue, setQueue, DEFAULT_SETTINGS };
