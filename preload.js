const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hamdard', {
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    set: (patch) => ipcRenderer.invoke('settings:set', patch),
  },
  log: {
    // send, not invoke: writing a log line should never make the UI wait on the main process
    write: (level, msg) => ipcRenderer.send('log:write', { level, msg }),
    open: () => ipcRenderer.invoke('log:open'),
    tail: () => ipcRenderer.invoke('log:tail'),
  },
  memory: {
    get: () => ipcRenderer.invoke('memory:get'),
    set: (mem) => ipcRenderer.invoke('memory:set', mem),
    deleteFact: (id) => ipcRenderer.invoke('memory:deleteFact', id),
    addFact: (text) => ipcRenderer.invoke('memory:addFact', text),
    deletePerson: (id) => ipcRenderer.invoke('memory:deletePerson', id),
    doneFollowUp: (id) => ipcRenderer.invoke('memory:doneFollowUp', id),
    addFollowUp: (text) => ipcRenderer.invoke('memory:addFollowUp', text),
    clear: () => ipcRenderer.invoke('memory:clear'),
    exportFile: () => ipcRenderer.invoke('memory:export'),
    importFile: () => ipcRenderer.invoke('memory:import'),
    learn: (transcript, mode, extra) => ipcRenderer.invoke('memory:learn', { transcript, mode, ...(extra || {}) }),
  },
  sessions: {
    list: () => ipcRenderer.invoke('sessions:list'),
    get: (id) => ipcRenderer.invoke('sessions:get', id),
    remove: (id) => ipcRenderer.invoke('sessions:remove', id),
    exportTxt: (id) => ipcRenderer.invoke('sessions:exportTxt', id),
    relearn: (id) => ipcRenderer.invoke('sessions:relearn', id),
  },
  gemini: {
    listModels: () => ipcRenderer.invoke('gemini:listModels'),
    autoModels: () => ipcRenderer.invoke('gemini:autoModels'),
    testKey: (apiKey) => ipcRenderer.invoke('gemini:testKey', apiKey),
    chatAudio: (wavBase64, history, text) => ipcRenderer.invoke('gemini:chatAudio', { wavBase64, history, text }),
    liveSystemPrompt: (engine) => ipcRenderer.invoke('gemini:liveSystemPrompt', { engine }),
    wakeCheck: (wavBase64) => ipcRenderer.invoke('wake:check', wavBase64),
    ttsPreview: (voice) => ipcRenderer.invoke('gemini:ttsPreview', { voice }),
  },
  claude: {
    testKey: (key, model) => ipcRenderer.invoke('claude:testKey', { key, model }),
    listModels: (key) => ipcRenderer.invoke('claude:listModels', key),
    // same signature as gemini.chatAudio so the backup engine can call either
    turn: (wavBase64, history, text) => ipcRenderer.invoke('claude:turn', { wavBase64, history, text }),
    cancel: () => ipcRenderer.invoke('claude:cancel'),
  },
  stt: {
    // Qisqa audio -> matn, javob kutilmaydi. Band paytdagi gapni navbatga olishdan oldin
    // "to'xta"mi yoki buyruqmi bilish uchun.
    quick: (wavBase64) => ipcRenderer.invoke('stt:quick', wavBase64),
  },
  jarvis: {
    status: () => ipcRenderer.invoke('jarvis:status'),
    scan: () => ipcRenderer.invoke('jarvis:scan'),
    cancelScan: () => ipcRenderer.invoke('jarvis:cancelScan'),
    search: (query, kind, limit) => ipcRenderer.invoke('jarvis:search', { query, kind, limit }),
    permissions: (opts) => ipcRenderer.invoke('jarvis:permissions', opts),
    openPane: (which) => ipcRenderer.invoke('jarvis:openPane', which),
    requestScreen: () => ipcRenderer.invoke('jarvis:requestScreen'),
    signature: () => ipcRenderer.invoke('jarvis:signature'),
    relaunch: () => ipcRenderer.invoke('jarvis:relaunch'),
    pickFolder: () => ipcRenderer.invoke('jarvis:pickFolder'),
    runTool: (name, args) => ipcRenderer.invoke('jarvis:runTool', { name, args }),
    selfTest: () => ipcRenderer.invoke('jarvis:selfTest'),
    tools: () => ipcRenderer.invoke('jarvis:tools'),
    confirmReply: (id, ok) => ipcRenderer.invoke('jarvis:confirmReply', { id, ok }),
  },
  // v1.16 — navbat (lib/queue.js) va qo'lsiz (mashina) rejimi (lib/handsfree.js)
  navbat: {
    holat: () => ipcRenderer.invoke('navbat:holat'),
    royxat: () => ipcRenderer.invoke('navbat:royxat'),
    qosh: (said) => ipcRenderer.invoke('navbat:qosh', said),
    bekor: (id) => ipcRenderer.invoke('navbat:bekor', id),
    tasdiq: (id, ok) => ipcRenderer.invoke('navbat:tasdiq', { id, ok }),
    pauza: (pause, reason) => ipcRenderer.invoke('navbat:pauza', { pause, reason }),
    aytib: (nima) => ipcRenderer.invoke('navbat:aytib', nima),
    tarmoq: (online) => ipcRenderer.invoke('navbat:tarmoq', online),
  },
  qolsiz: {
    set: (on) => ipcRenderer.invoke('handsfree:set', on),
    status: () => ipcRenderer.invoke('handsfree:status'),
    preset: (mode) => ipcRenderer.invoke('handsfree:preset', mode),
    micLost: () => ipcRenderer.invoke('handsfree:micLost'),
    control: (said) => ipcRenderer.invoke('carvoice:control', said),
  },
  tts: {
    speak: (text, lang) => ipcRenderer.invoke('tts:speak', { text, lang }),
    preview: (voice, lang, source) => ipcRenderer.invoke('tts:preview', { voice, lang, source }),
    macVoices: () => ipcRenderer.invoke('tts:macVoices'),
    active: () => ipcRenderer.invoke('tts:active'),
    openVoiceSettings: () => ipcRenderer.invoke('tts:openVoiceSettings'),
    diagnose: () => ipcRenderer.invoke('tts:diagnose'),
    elevenVoices: () => ipcRenderer.invoke('eleven:voices'),
    elevenQuota: () => ipcRenderer.invoke('eleven:quota'),
    elevenTest: (key, voiceId) => ipcRenderer.invoke('eleven:test', { key, voiceId }),
  },
  app: {
    info: () => ipcRenderer.invoke('app:info'),
    openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
    openUserData: () => ipcRenderer.invoke('app:openUserData'),
    testNotification: () => ipcRenderer.invoke('app:testNotification'),
    sessionState: (live) => ipcRenderer.invoke('app:sessionState', live),
    voiceStats: (st) => ipcRenderer.send('voice:stats', st),
  },
  autopilot: {
    status: () => ipcRenderer.invoke('autopilot:status'),
    set: (patch) => ipcRenderer.invoke('autopilot:set', patch),
    runNow: (kind) => ipcRenderer.invoke('autopilot:runNow', kind),
  },
  account: {
    status: () => ipcRenderer.invoke('account:status'),
    login: (email, parol, extra) => ipcRenderer.invoke('account:login', { email, parol, ...(extra || {}) }),
    logout: () => ipcRenderer.invoke('account:logout'),
    devices: () => ipcRenderer.invoke('account:devices'),
    sync: () => ipcRenderer.invoke('account:sync'),
    checkUpdate: () => ipcRenderer.invoke('account:checkUpdate'),
    installUpdate: () => ipcRenderer.invoke('account:installUpdate'),
    inbox: () => ipcRenderer.invoke('account:inbox'),
    send: (text) => ipcRenderer.invoke('account:send', text),
  },
  // main -> renderer events: 'hamdard:start' | 'hamdard:toggle' | 'hamdard:openSettings' | 'hamdard:reminder'
  on: (channel, fn) => {
    if (!/^hamdard:/.test(channel)) return;
    ipcRenderer.on(channel, (_e, payload) => fn(payload));
  },
});
