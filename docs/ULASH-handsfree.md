# Ulash: `lib/handsfree.js` — qo'lsiz (mashina) rejimi

Bu hujjat AYNAN qanday ulash kerakligini aytadi. Fayllarning o'ziga tegilmagan
(REJA-1.16 shartnomasi: `main.js`, `renderer/*`, `preload.js`, `lib/store.js` ni
bitta qo'l — egasi — o'zgartiradi). Pastdagi kod nusxa olish uchun.

**Yozilgan va sinalgan:** `lib/handsfree.js` + `test/qolsiz.test.js` (78 tekshiruv,
`node test/qolsiz.test.js` → 0 fail).
**Sinalmagan:** pastdagi ulash kodining o'zi — u `main.js`/`renderer/app.js` ichida
yuguradi, bu Linux konteynerda Electron va macOS yo'q. Ya'ni mantiq tekshirilgan,
ULASH esa Mac'da bir marta sinovdan o'tishi kerak (oxirida tekshiruv ro'yxati bor).

---

## 0. Qisqa manzara

| Nima | Qayerda | Nega shu yerda |
|---|---|---|
| `CarMode` holat mashinasi | **`main.js`** | buyruq matni, navbat, vositalar va tasdiq — hammasi main'da. `lib/*` loyihada Node tomoni (renderer `require` qila olmaydi) |
| `needsScreen` qo'riqchisi | `main.js` → `runTool` | vositalar shu yerda bajariladi |
| Ovozli tasdiq | `main.js` → `askUser` | xavfli ish qarori shu yerda so'raladi |
| `shortenForSpeech` | `CarMode` ichida avtomatik | javob matni `taskDone`da qisqartiriladi |
| `micPreset` | `renderer/app.js` → `Mic.start` | mikrofon va `SpeechGate` renderer'da |

Gap oqimi: mikrofon (renderer) → `claude:turn` (main) → transkripsiya → **`CarMode.heard`**
→ navbat (`lib/queue.js`) → `claudeTurn` → `CarMode.taskDone` → `onSay` →
`hamdard:carSay` → renderer TTS.

---

## 1. Sozlamalar — `lib/store.js`

`DEFAULTS` ichiga (`micSensitivity` qatori yoniga):

```js
  // 1.16 — qo'lsiz (mashina) rejimi: egasi ekranga qaramaydi, faqat gapiradi va eshitadi.
  handsFree: false,           // rejim yoqilganmi
  handsFreeMode: 'car',       // mikrofon sozlamasi: car | quiet | office (lib/handsfree.micPreset)
  handsFreeWords: 45,         // ovozda o'qiladigan javobning so'z chegarasi
  handsFreeConfirmMs: 20000,  // xavfli ishda ovozli tasdiqni kutish; javob kelmasa BAJARILMAYDI
```

**Migratsiya KERAK EMAS.** CLAUDE.md saboqi: migratsiya mavjud standart qiymat
*o'zgarganda* kerak. Bular yangi kalitlar, eski `settings.json`da yo'q, shuning
uchun `DEFAULTS` dan o'qiladi.

---

## 2. `main.js` — modul va CarMode

### 2.1 Yuqoridagi `require` lar yoniga

```js
const handsfree = require('./lib/handsfree');
const { Queue } = require('./lib/queue');
```

### 2.2 `askUser` dan KEYIN butun blokni qo'shish (≈ 90-qator atrofi)

```js
// ---------------------------------------------------------------------------
// QO'LSIZ (mashina) REJIMI — lib/handsfree.js + lib/queue.js
// Egasi mashina haydab turganda ekranga qaramaydi, tugma bosmaydi, javobni
// o'qimaydi. Shuning uchun: javob qisqartirib OVOZDA aytiladi, tasdiq ovozda
// so'raladi, ekran kerak bo'lgan ish bajarilmaydi (navbatga suriladi), va hech
// qanday tarmoqda JIM qolinmaydi — jimlik bu rejimda eng yomon holat.
// ---------------------------------------------------------------------------
let car = null;        // handsfree.CarMode
let carQueue = null;   // lib/queue.js Queue

function carOn() { return !!(car && car.state !== 'off'); }

function carSay(text) {
  // Renderer TTS bilan o'qiydi. 'hamdard:' prefiksi SHART — preload.js faqat shu
  // prefiksli kanallarni renderer'ga o'tkazadi.
  if (text) sendToRenderer('hamdard:carSay', { text });
}

function carStart(s = store.getSettings()) {
  if (car) { car.start(); return car.status(); }
  carQueue = new Queue({ handsFree: true });
  car = new handsfree.CarMode({
    confirmMs: s.handsFreeConfirmMs || 20000,
    maxWords: s.handsFreeWords || 45,
    onSay: carSay,
    onAsk: ({ question }) => carSay(question),   // tasdiq savoli OVOZDA beriladi
    onEnqueue: (task) => {
      const r = carQueue.add({ id: task.id, said: task.text, kind: task.kind || 'voice' });
      // Egasiga o'rnini aytamiz — "qabul qildim" yetarli emas, u qancha kutishini bilsin.
      if (r.added && r.ahead > 0) carSay(`${r.ahead + 1}-bo'lib bajaraman.`);
      if (!r.added) log.info('qolsiz', `navbatga qo'shilmadi: ${r.reason}`);
    },
    onRun: (task) => {
      // Birinchi ish ham navbat orqali o'tadi: aks holda queue.done(id) "bu ish
      // bajarilayotgan emas" deb rad etardi va natija yo'qolardi.
      carQueue.add({ id: task.id, said: task.text, kind: task.kind || 'voice' });
      carNext();
    },
    onLog: (level, msg) => (log[level] || log.info)('qolsiz', msg),
  });
  return car.start();
}

function carStop() {
  if (car) car.stop({ silent: true });
  if (carQueue) carQueue.cancelAll();
  car = null; carQueue = null;
}

// Navbatdan keyingi ishni oladi va bajaradi. Bir vaqtda FAQAT BITTA ish:
// ikki ish bir vaqtda Mac'ni boshqarsa fokus/klaviatura bir-birini buzadi.
function carNext() {
  if (!carOn() || !carQueue) return;
  const t = carQueue.next();
  if (!t) return;
  car.taskStarted(t.id);
  carRun({ id: t.id, text: t.said });
}

async function carRun(task) {
  const s = store.getSettings();
  const cancel = { stop: false };
  activeCancels.add(cancel);
  try {
    // fromQueue: true — claudeTurn ichidagi CarMode ilgagi QAYTA ishlamasligi
    // uchun (aks holda cheksiz halqa: heard → onRun → claudeTurn → heard …).
    const r = await claudeTurn(s, cancel, { text: task.text, fromQueue: true });
    if (r && r.ok === false) {
      carQueue.fail(task.id, r.error);
      // Internet uzilganda ish ataylab to'xtatilgan — bu "yiqildi" emas, navbatda
      // turadi va "saqlab qo'ydim" allaqachon aytilgan; ikki marta gapirmaymiz.
      if (car.online) car.taskFailed(task.id, r.error);
    } else {
      carQueue.done(task.id, r && r.reply);
      car.taskDone(task.id, (r && r.reply) || '');
    }
  } catch (e) {
    carQueue.fail(task.id, e);
    if (car.online) car.taskFailed(task.id, e);
  } finally {
    activeCancels.delete(cancel);
    carNext();   // navbat bo'shashi bilan keyingisi
  }
}

// Eshitilgan gapni to'g'ri joyga yo'naltiradi.
// QOIDA: tasdiq kutilayotgan bo'lsa, gap — JAVOB, yangi buyruq emas. CarMode.heard
// uni navbatga qo'yib yuborardi va xavfli ish 20 soniyadan keyin bekor bo'lardi.
function carHeard(said) {
  if (!carOn()) return { handled: false };
  if (car.status().waitingConfirm) { car.confirmAnswer(said); return { handled: true }; }
  car.heard(said);   // ichida: aks-sado filtri, navbat, onRun
  return { handled: true };
}
```

### 2.3 `runTool` — ekran kerak bo'lgan vosita bajarilmaydi

`main.js:43` `async function runTool(name, args, s = store.getSettings()) {` ning
BIRINCHI qatoriga (avtonomiya tekshiruvidan oldin):

```js
  // QO'LSIZ REJIM: ekran yoki klaviatura talab qiladigan vosita BAJARILMAYDI.
  // Nega: egasi yo'lga qarab turib natijani ko'ra olmaydi va noto'g'ri bosilgan
  // tugmani to'g'rilay olmaydi. Ish YO'QOLMAYDI — navbatning oxiriga suriladi
  // (Queue `handsFree: true` bilan `needsScreen` ishlarini keyinga qo'yadi).
  if (carOn() && handsfree.needsScreen(name)) {
    const label = macActions.describe(name, args) || name;
    if (carQueue) carQueue.add({ said: label, kind: 'screen', needsScreen: true });
    log.info('qolsiz', `${name} — ekran kerak, keyinga surildi`);
    return {
      ok: false,
      error: "Qo'lsiz rejim: buni keyin, to'xtaganingizda qilaman — ekranga "
        + "qaramasdan bu ishni bajarib bo'lmaydi. Boshqa yo'li bo'lsa shuni sina.",
    };
  }
```

> `ok: false` + sabab qaytarilgani ataylab: model buni ko'rib egasiga ayta oladi
> va boshqa yo'l sinaydi (`jarvisPromptBlock` da "boshqa yo'lni sina" qoidasi bor).
> "Bajardim" degan yolg'on fakt chiqmaydi.

### 2.4 `askUser` — tasdiq ovozda

`main.js:76` `function askUser(question, name, args) {` ning birinchi qatoriga:

```js
  // QO'LSIZ REJIM: ekranda karta ko'rsatish foydasiz (egasi qaramaydi). Savol
  // ovozda beriladi va 20 soniyada javob kelmasa ish BAJARILMAYDI.
  if (carOn()) return car.confirmNeeded(question).then((r) => r.ok);
```

Qolgan (ekranli) yo'l o'z holida qoladi.

### 2.5 `claudeTurn` — gapni CarMode'ga berish

(a) Imzoga bitta maydon qo'shiladi (`main.js:972`):

```js
async function claudeTurn(s, cancel, { wavBase64, history, text, fromQueue }) {
```

(b) `sendToRenderer('hamdard:heard', …)` qatoridan KEYIN, `const jarvisOn = …`
dan OLDIN (≈ 993-qator):

```js
    // QO'LSIZ REJIM: gap endi matn — holat mashinasiga beramiz. U o'zi qaror
    // qiladi: hoziroq bajarish, navbatga qo'yish, aks-sadoni tashlash yoki
    // tasdiq javobi deb o'qish. Javob OVOZDA keladi (onSay), shuning uchun bu
    // chaqiruv `silent` bilan tugaydi: renderer qo'shimcha hech narsa aytmaydi.
    // `fromQueue` — navbat o'zi chaqirgan ijro; ilgak qayta ishlamasligi kerak.
    if (!fromQueue && carOn()) {
      if (carHeard(said).handled) return { ok: false, silent: true, userSaid: said };
    }
```

> `{ ok: false, silent: true }` — `renderer/engines.js` dagi MAVJUD yo'l
> (`if (!r.silent) this.fail(r.error)`): renderer jim qaytadi, xato ko'rsatmaydi,
> `busy` tozalanadi. Shu sabab engines.js ga TEGISH KERAK EMAS.

### 2.6 IPC kanallari (boshqa `ipcMain.handle` lar yoniga)

```js
// --- qo'lsiz rejim ---
ipcMain.handle('handsfree:set', (_e, on) => {
  store.setSettings({ handsFree: !!on });
  if (on) return carStart(); 
  carStop();
  return { state: 'off' };
});

// Mikrofon chegaralari renderer'ga. (Renderer lib/* ni require qila olmaydi.)
ipcMain.handle('handsfree:preset', (_e, mode) => handsfree.micPreset(mode));

// Internet. Ish BEKOR QILINMAYDI: navbatda saqlanadi va qaytganda davom etadi.
ipcMain.handle('handsfree:network', (_e, online) => {
  if (!carOn()) return null;
  if (!online) {
    const run = carQueue.current();
    // Tarmoqsiz urinishni davom ettirish foydasiz — to'xtatamiz, lekin ishni
    // `pending` ga qaytaramiz (urinish hisobi saqlanadi, ish yo'qolmaydi).
    for (const c of activeCancels) c.stop = true;
    if (run) carQueue.fail(run.id, 'internet uzildi');
    carQueue.pause("internet yo'q");
    car.networkLost();
  } else {
    carQueue.resume();
    car.networkBack();   // onRun → navbatdan davom etadi
  }
  return carQueue.status();
});

// Mikrofon uzildi — JIM QOLMAYMIZ, ovozda aytiladi.
ipcMain.handle('handsfree:micLost', () => (carOn() ? car.micLost() : null));

ipcMain.handle('handsfree:status', () => ({
  on: carOn(),
  mode: car ? car.status() : null,
  queue: carQueue ? carQueue.status() : null,
  // "Nima qoldi?" savoliga ovozda javob berish uchun tayyor matn.
  summary: carQueue ? carQueue.summarize() : null,
}));
```

Yoqilgan rejim ilova qayta ochilganda tiklanishi uchun, `app.whenReady()` ichida
(oyna yaratilgandan keyin):

```js
  if (store.getSettings().handsFree) carStart();
```

---

## 3. `preload.js` — ko'prik

`contextBridge.exposeInMainWorld('hamdard', { … })` ichiga, `jarvis` bloki yoniga:

```js
  handsfree: {
    set: (on) => ipcRenderer.invoke('handsfree:set', on),
    preset: (mode) => ipcRenderer.invoke('handsfree:preset', mode),
    network: (online) => ipcRenderer.invoke('handsfree:network', online),
    micLost: () => ipcRenderer.invoke('handsfree:micLost'),
    status: () => ipcRenderer.invoke('handsfree:status'),
  },
```

main → renderer kanali uchun hech narsa qo'shilmaydi: mavjud `on()` qoidasi
`^hamdard:` prefiksini o'tkazadi, bizda `hamdard:carSay`.

---

## 4. `renderer/app.js` — to'rt kichik joy

### 4.1 Mikrofon: mashina sozlamasi (`MIC_SENS`, ≈ 191-qator)

`MIC_SENS` o'zgarmaydi, lekin `Mic.start` obyekt ham qabul qilsin va `SpeechGate`
ga to'liq sozlama o'tsin (hozir faqat `minLoud`/`noiseMult` beriladi; mashina
uchun `hangMs`, `onsetFrames`, `floor` ham kerak):

```js
  // ≈202-qator, `const sens = MIC_SENS[sensitivity] || MIC_SENS.normal;` o'rniga
  const sens = (sensitivity && typeof sensitivity === 'object')
    ? sensitivity                                  // lib/handsfree.micPreset natijasi
    : (MIC_SENS[sensitivity] || MIC_SENS.normal);
  this.gate = new SpeechGate({
    minLoud: sens.minLoud, noiseMult: sens.noiseMult,
    // Mashinada: pauza uzun (yo'lga qaraydi) va "tiq" ovozlar 1-2 kadr beradi.
    ...(sens.hangMs ? { hangMs: sens.hangMs } : {}),
    ...(sens.onsetFrames ? { onsetFrames: sens.onsetFrames } : {}),
    ...(sens.floor ? { floor: sens.floor } : {}),
  });
```

Boot'da presetni olib qo'yamiz (`settings = await api.settings.get();` dan keyin):

```js
  let carPreset = null;   // yuqorida, boshqa `let` lar yoniga
  if (settings.handsFree) {
    try { carPreset = await api.handsfree.preset(settings.handsFreeMode || 'car'); }
    catch (_) { carPreset = null; }   // olinmasa oddiy sezgirlik bilan ishlaydi
  }
```

`startSession` dagi uchta `mic.start(...)` chaqiruvida (≈587, 600) oxirgi
argumentni almashtiramiz:

```js
      await mic.start(micHandler, settings.micDeviceId, 16000,
        (settings.handsFree && carPreset) ? carPreset : settings.micSensitivity);
```

### 4.2 Ovozda aytish — `hamdard:carSay`

`api.on('hamdard:progress', …)` yoniga:

```js
  // Qo'lsiz rejimda CarMode shu kanal orqali gapiradi. Gap YO'QOLMASLIGI kerak:
  // seans bo'lmasa ham ovoz chiqadi (egasi ekranga qaramaydi — jimlik = xato).
  api.on('hamdard:carSay', (p) => {
    if (!p || !p.text) return;
    setStatus(p.text, 'qo‘lsiz rejim');
    if (session && typeof session.sayProgress === 'function') session.sayProgress(p.text);
    else api.tts.speak(p.text, 'uz');
  });
```

### 4.3 Internet (mavjud birlashgan ishlovchilar, ≈671/676)

```js
  window.addEventListener('offline', () => {
    /* … mavjud kod … */
    if (settings.handsFree) api.handsfree.network(false);
  });
  window.addEventListener('online', () => {
    /* … mavjud kod … */
    if (settings.handsFree) api.handsfree.network(true);
  });
```

### 4.4 Mikrofon uzilishi (`handleMicLost`, ≈434)

Funksiyaning birinchi qatoriga:

```js
    // Standart mikrofonga o'tishga urinishdan OLDIN aytamiz: o'tish ham
    // muvaffaqiyatsiz bo'lishi mumkin va o'shanda egasi jimlikda qolardi.
    if (settings.handsFree) api.handsfree.micLost();
```

---

## 5. Rejimni yoqish (ixtiyoriy UI)

Kodsiz yo'l: `settings.json` da `"handsFree": true`. Sozlamalarda tugma kerak
bo'lsa — Qurilma tabiga (`renderer/index.html`, `#sMicSens` yoniga):

```html
<label class="row">
  <input type="checkbox" id="sHandsFree">
  <span>Qo‘lsiz rejim (mashinada) — javoblar qisqa va ovozda, ekran kerak bo‘lgan
  ishlar to‘xtaganingizda bajariladi</span>
</label>
```

```js
  // renderer/app.js — sozlama ulanishi
  $('#sHandsFree').checked = !!settings.handsFree;
  $('#sHandsFree').addEventListener('change', async (e) => {
    const on = e.target.checked;
    settings.handsFree = on;
    await api.handsfree.set(on);
    if (on) { try { carPreset = await api.handsfree.preset(settings.handsFreeMode || 'car'); } catch (_) {} }
    toast(on ? 'Qo‘lsiz rejim yoqildi' : 'Qo‘lsiz rejim o‘chirildi', 'ok');
  });
```

Ovoz bilan yoqish uchun `lib/intents.js` ga ibora qo'shish mumkin
("qo'lsiz rejim", "mashinadaman", "haydab ketyapman") — u agent 1/5 ning ishi,
bu modul talab qilmaydi.

---

## 6. Nima tekshirilgan, nima yo'q (yolg'on fakt yo'q)

**Tekshirilgan** (`node test/qolsiz.test.js`, 78 ok):
`shortenForSpeech` (markdown, fayl yo'li, URL, uzun ro'yxat, raqam/soat, so'z
chegarasi, bo'sh matn), `parseConfirm` (o'zbek/rus, "yo'q qil" tuzog'i, noaniqlik),
`needsScreen` (har nom `mac-actions.js` TOOLS da borligi ham), `micPreset`
(haqiqiy `SpeechGate` bilan: radio darajasidagi ovoz mashinada gate'ni ochmaydi,
egasining ovozi ochadi), `CarMode` (navbat, aks-sado, 20 s tasdiq, internet,
mikrofon, `stop`, callback yiqilishi).

**Tekshirilmagan — Mac'da sinash kerak:**
1. `hamdard:carSay` → TTS: seans yo'q paytda `api.tts.speak` haqiqatan gapiradimi.
2. `claudeTurn` ning `{ok:false, silent:true}` javobi `renderer/engines.js` dagi
   `BackupSession.process` va `sendTypedText` yo'lida jim o'tadimi (kod bo'yicha
   o'tishi kerak, lekin ishlayotgan ilovada ko'rilmagan).
3. Transkripsiya oqimi: men `claude:turn` ni yagona kirish deb oldim. `live` va
   `hybrid` dvigatellari gapni Gemini Live orqali o'zi eshitadi va `jarvis:runTool`
   ni to'g'ridan-to'g'ri chaqiradi — **o'sha ikki rejimda `CarMode.heard` ishlamaydi**
   (faqat `needsScreen` qo'riqchisi ishlaydi). Qo'lsiz rejim uchun `claude-voice`
   tavsiya qilinadi; Live uchun ilgak `renderer/engines.js` ichida kerak bo'ladi.
4. `Queue` bilan birga ishlashi: men `lib/queue.js` ning `add/next/done/fail/pause/
   resume/current/status/summarize` imzolariga qarab yozdim, lekin ikki modulni
   birga YUGURTIRIB ko'rmaganman (ular alohida testlarda o'tgan).
5. Mikrofon chegaralarining haqiqiy qiymatlari. `micPreset('car')` raqamlari
   `SpeechGate` mantig'i va fizika (mikrofon og'izga yaqin, radio ~1 m) asosida
   tanlangan — haqiqiy mashinada o'lchanmagan. Birinchi sinovda ikki xato bo'lishi
   mumkin: gate ochilmasa `minLoud`/`noiseMult` ni pasaytirish, radio o'tib ketsa
   ko'tarish kerak. Qiymatlar bitta joyda (`PRESETS.car`).

---

## 7. Mac'da tekshirish ro'yxati

1. `settings.json` → `"handsFree": true`, ilovani qayta ochish.
2. Suhbatni boshlash, "diskda qancha joy bor" — javob **qisqa** va ovozda
   ("163 gigabayt", "GB" deb emas) kelishi kerak.
3. Birinchi javob o'qilayotganda ikkinchi buyruqni aytish — **rad etilmasligi**
   va "bo'lib bajaraman" deyishi kerak.
4. Bir xil buyruqni 2 soniya oralatib ikki marta aytish — ikkinchisi **tashlanishi**.
5. "ekranni ko'rsat" / "skrinshot ol" — bajarilmasligi va "keyin, to'xtaganingizda"
   deyishi kerak.
6. Xavfli ish ("shu faylni o'chir") — savol **ovozda** kelishi, javob bermasdan
   20 soniya kutish → "javob kelmadi, bajarmadim" va fayl **joyida** qolishi.
7. Wi-Fi'ni o'chirish → "internet yo'q, saqlab qo'ydim"; yoqish → ish davom etishi.
8. Quloqchinni uzish → "mikrofon uzildi" **ovozda** (ekranda emas).
9. "to'xta" → hammasi to'xtashi.
