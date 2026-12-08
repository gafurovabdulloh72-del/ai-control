# ULASH — `lib/queue.js` (navbat) ni ilovaga ulash

Bu hujjat **faqat ko‘rsatma**: `lib/queue.js` va `test/navbat.test.js` yozilgan va o‘tadi
(`node test/navbat.test.js` → 87 ok, 0 fail). Qolgan fayllarga (main.js, preload.js,
renderer/*) shu yerdagi kodni **qo‘lda ko‘chirib** qo‘yasiz — bir vaqtda ikki agent tegsa
to‘qnashadi, shuning uchun ularga tegilmadi.

Ulash tartibi: **1) store.js → 2) main.js → 3) preload.js → 4) renderer/app.js**.
Har qadamdan keyin ilova ishga tushadi; yarim ulangan holat ham ishlaydi (navbat bo‘sh turadi).

---

## 0. Nima o‘zgaradi (bir qarashda)

Hozir: egasi bitta buyruq aytsa, javob kelguncha ikkinchisini aytib bo‘lmaydi.
Keyin: aytilgan hamma gap navbatga tushadi, fonda **birin-ketin bitta-bitta** bajariladi,
har biri tugaganda ovozda qisqa xabar beriladi, navbat diskda saqlanadi.

| Holat | Hozir | Navbat bilan |
|---|---|---|
| ikkinchi buyruq | kutadi / yo‘qoladi | “Qabul qildim — ikkinchi bo‘lib bajaraman” |
| internet uzildi | ish yiqiladi | `pause('internet yo‘q')`, qaytganda davom etadi |
| ilova yopildi | navbat yo‘q | `navbat.json` dan tiklanadi |
| “nima qilyapsan?” | javob yo‘q | `summarize()` ovozda aytadi |
| “to‘xtat” | joriy ish | `cancel`/`cancelAll` + to‘xtatish signali |

---

## 1. Navbat qayerda saqlanadi

Loyihada saqlash **`lib/store.js`** orqali (`app.getPath('userData')`, atomik yozish:
`.tmp` + `rename`). Navbat ham shu yerda — `navbat.json` alohida fayl bo‘ladi.
Nega `settings.json` ichida emas: navbat sekundda bir necha marta o‘zgaradi, sozlamalar esa
kamdan-kam; bitta faylga qo‘shsak har `next()` da butun sozlamalar qayta yozilardi (kalitlar ham).

`lib/store.js` oxiriga (`module.exports` dan OLDIN) qo‘shing:

```js
// ---------- navbat (lib/queue.js) ----------
// Alohida fayl: navbat tez-tez o'zgaradi, settings.json esa kamdan-kam — ikkisini bitta
// faylga qo'shsak har `next()` da kalitlar ham qayta yozilardi (keraksiz xavf va I/O).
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
```

va eksportga qo‘shing:

```js
module.exports = { getSettings, setSettings, getMemory, setMemory, getQueue, setQueue, DEFAULT_SETTINGS };
```

---

## 2. main.js

### 2.1 Modulni ulash va navbatni yaratish

`main.js` boshidagi `require` lar yoniga:

```js
const { Queue } = require('./lib/queue');
const intents = require('./lib/intents');
```

Keyin (IPC bo‘limidan oldin, masalan `activeCancels` e’lon qilingan joy yaqinida):

```js
// ---------- NAVBAT ----------
// Egasi ketma-ket aytadi, ilova fonda birin-ketin bajaradi (lib/queue.js — sof mantiq).
// Bajarilayotgan ishning to'xtatish tutqichi: navbat "bekor qil" deganda shuni bosamiz.
const runningCancels = new Map();     // task.id -> {stop:boolean}
// claude:turn o'z ishining natijasini KUTIB turgan bo'lsa — shu yerda.
const navbatWaiters = new Map();      // task.id -> (natija) => void

const navbat = Queue.fromJSON(store.getQueue(), {
  now: Date.now,
  // Ish bekor qilinsa, ijrochiga (claude.chatAgent) to'xtash signalini beramiz —
  // aks holda navbat "bekor" deb hisoblab turadi, Mac'da esa ish davom etardi.
  onCancel: (task) => { const c = runningCancels.get(task.id); if (c) c.stop = true; },
  // Internet qaytgan-qaytmaganini ilova startda bilmaydi: pauzani ochib qo'yamiz,
  // birinchi tarmoq xatosi bo'lsa pauza o'zi yana yoqiladi (2.4).
  paused: false,
});

function navbatSave() { try { store.setQueue(navbat.toJSON()); } catch (e) { log.error('navbat', e.message); } }
function navbatPush() { sendToRenderer('hamdard:navbat', navbat.status()); }
// Ovozda aytish: seans bo'lsa sayProgress, bo'lmasa renderer o'zi TTS bilan o'qiydi (4-bo'lim).
function navbatSay(text) { if (text) sendToRenderer('hamdard:ayt', { text, speak: true }); }
```

Startda eskirgan ish bor-yo‘qligini bir marta tekshirib, egasidan so‘rash (ovoz bilan emas,
bildirishnoma orqali ham bo‘ladi) — `app.whenReady()` ichiga:

```js
// 24 soatdan oshgan bajarilmagan ish jim yo'qolmasligi kerak.
const eski = navbat.summarizeStale();
if (eski) log.info('navbat', eski);     // + xohlasa: new Notification({ body: eski, silent: true })
```

### 2.2 Gapni ish turiga aylantirish (`classifyTask`)

Navbat `kind`, `label`, `danger`, `needsScreen` ni O‘ZI topmaydi — bu Mac/niyat bilimi.
Lokal niyat lug‘ati (`lib/intents.js`) yetarli: AI chaqirilmaydi, ya’ni **tezkor**.

`lib/handsfree.js` (2-agent) `needsScreen(toolName)` ni beradi — shuni ishlatamiz; u yo'q
bo'lsa ham main.js yiqilmasligi uchun kichik zaxira ro'yxat qoldiriladi.

```js
const handsfree = require('./lib/handsfree');   // needsScreen(toolName)
// Zaxira: handsfree moduli bo'lmasa ham qo'lsiz rejim ishlashi kerak.
const SCREEN_TOOLS = new Set([
  'see_screen', 'read_window', 'read_text_on_screen', 'find_on_screen', 'click', 'scroll',
  'menu_click', 'take_screenshot', 'arrange_windows', 'click_web', 'scroll_web', 'read_web_page',
]);
const ekranKerak = (tool) => {
  try { return !!handsfree.needsScreen(tool); } catch (_) { return SCREEN_TOOLS.has(tool); }
};
const KIND_OF_TOOL = {
  send_message: 'message', reminder_add: 'reminder', note_add: 'note', calendar_add: 'calendar',
};

function classifyTask(said) {
  const hit = intents.detectIntents(said, 1)[0] || null;
  const tool = hit ? hit.tool : '';
  const danger = !!(hit && hit.risk === 'tasdiq');       // o'chirish/yuborish/qayta ishga tushirish
  // "claude'ga ayt / claude code bilan qil" — alohida tur (lib/mac-claude.js bajaradi).
  const claudeTask = /\bclaude\b/i.test(said);
  return {
    kind: claudeTask ? 'claude' : (KIND_OF_TOOL[tool] || (tool ? 'system' : '')),
    label: '',                                            // bo'sh bo'lsa queue.js gapdan oladi
    danger,
    needsScreen: ekranKerak(tool),
    priority: /\b(hoziroq|darhol|tezda|birinchi)\b/i.test(said) ? 'now' : 'normal',
  };
}
```

### 2.3 Ishchi: navbatni surib boruvchi (`navbatPump`)

Bitta ish — bitta `claudeTurn`. **Parallel ishlamaydi**: `pumping` qulfi + navbatning o‘zi
bir vaqtda bitta `running` ishni beradi (ikki ish bir vaqtda Mac’ni boshqarsa fokus, kursor va
klaviatura talashib matn boshqa oynaga yozilib ketardi).

```js
let pumping = false;
const kutib = (ms) => new Promise(r => setTimeout(r, ms));
// Tarmoq xatosi: qayta urinish foydasiz — internet qaytguncha butun navbat to'xtaydi.
const TARMOQ_XATO = /(fetch failed|ENOTFOUND|ECONNRESET|ETIMEDOUT|EAI_AGAIN|network|internet|socket hang up|getaddrinfo)/i;

async function navbatPump() {
  if (pumping) return;
  pumping = true;
  try {
    for (;;) {
      const task = navbat.next();
      if (!task) break;
      navbatSave(); navbatPush();

      const cancel = { stop: false };
      runningCancels.set(task.id, cancel);
      activeCancels.add(cancel);               // "To'xtat" tugmasi/Esc shu ishni ham to'xtatadi
      let out;
      try { out = await claudeTurn(store.getSettings(), cancel, { text: task.said }); }
      catch (e) { out = { ok: false, error: e.message }; }
      finally { activeCancels.delete(cancel); runningCancels.delete(task.id); }

      const waiter = navbatWaiters.get(task.id);
      navbatWaiters.delete(task.id);

      if (out && out.ok) {
        navbat.done(task.id, { reply: out.reply || '' });
      } else {
        const err = (out && out.error) || 'noma’lum xato';
        const r = navbat.fail(task.id, err);
        // Internet yo'q bo'lsa butun navbat to'xtaydi: qolgan ishlar ham xato berib
        // urinishlarini sarflab yuborardi, keyin "bajarilmadi" deb yolg'on hisobot chiqardi.
        if (TARMOQ_XATO.test(err)) { navbat.pause('internet yo‘q'); navbatSay('Internet yo‘q — navbatni to‘xtatib turdim.'); }
        else if (r.willRetry) await kutib(2000);   // darhol qayta urinish odatda yana shu xatoni beradi
      }
      navbatSave(); navbatPush();

      if (waiter) waiter(out);                 // egasi shu javobni kutib turgan — ovozda takrorlamaymiz
      else navbatSay(navbatXabar(task, out));  // fonda bajarildi — qisqa ovozli xabar
    }
  } finally { pumping = false; }
}

// Fonda tugagan ish haqida BIR jumla. Bajarilmaganini yashirmaydi (loyiha qoidasi).
function navbatXabar(task, out) {
  const nom = task.label || task.said;
  if (out && out.ok) {
    const javob = (out.reply || '').trim();
    return javob || `Bajardim: ${nom}.`;
  }
  const holat = navbat.get(task.id);
  if (holat && holat.state === 'pending') return '';       // yana urinamiz — hali gapirmaymiz
  return `Bajarilmadi: ${nom} — ${(out && out.error) || 'sabab noma’lum'}.`;
}
```

### 2.4 `claude:turn` — navbat orqali

Eski `ipcMain.handle('claude:turn', …)` ni shunga almashtiring. Muhim nuqtalar:
transkripsiya **avvalgidek shu yerda** qoladi (quloq main’da), navbatga esa MATN tushadi;
navbat bo‘sh bo‘lsa xulq **o‘zgarmaydi** (egasi javobni darhol oladi), oldida ish bo‘lsa
darhol “navbatga qo‘ydim” javobi qaytadi.

```js
ipcMain.handle('claude:turn', async (_e, { wavBase64, history, text }) => {
  const s = store.getSettings();

  // 1) Ovozni matnga aylantirish (navbatga matn tushadi — audio emas: navbat diskda
  //    saqlanadi, audio esa megabaytlar bo'lib fayl shishib ketardi).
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
    if (!said) return { ok: false, reprompt: true, error: 'Eshitolmadim, yana bir marta ayting.' };
  }
  if (!said) return { ok: false, error: 'Bo‘sh buyruq' };
  const shown = understand.fixText(said, { lexicon: store.getMemory().lexicon || [] }) || said;
  if (wavBase64) sendToRenderer('hamdard:heard', { text: shown });

  // 2) "Nima qilyapsan?" / "to'xtat" — bu navbat haqidagi SAVOL, ish emas: navbatga qo'yilmaydi.
  const meta = navbatBuyrug(said);
  if (meta) return { ok: true, userSaid: shown, reply: meta, navbat: navbat.status(), sttModel };

  // 3) Navbatga qo'yish
  const r = navbat.add({ said, ...classifyTask(said) });
  if (!r.added) {
    // Aks-sado yoki egasi takrorlab yubordi — ikkinchi marta BAJARILMAYDI, lekin jim ham qolmaymiz.
    if (r.reason === 'takror') return { ok: true, userSaid: shown, reply: 'Buni allaqachon qabul qilgandim — navbatda turibdi.', takror: true, navbat: navbat.status(), sttModel };
    return { ok: false, error: 'Navbatga qo‘shilmadi: ' + r.reason };
  }
  navbatSave(); navbatPush();

  const tasdiq = navbat.needsConfirm().find(t => t.id === r.id);
  if (tasdiq) {
    navbatPump();
    return { ok: true, userSaid: shown, reply: `“${r.task.label || said}” — tasdiqlaysizmi? “ha” deng, bajaraman.`, confirmId: r.id, navbat: navbat.status(), sttModel };
  }

  // 4a) Oldida ish bor — darhol javob beramiz, natija tugaganda OVOZDA keladi.
  if (r.ahead > 0) {
    navbatPump();
    const o = ['birinchi', 'ikkinchi', 'uchinchi', 'to‘rtinchi', 'beshinchi'][r.position - 1] || `${r.position}-`;
    return { ok: true, userSaid: shown, reply: `Qabul qildim — ${o} bo‘lib bajaraman.`, queued: true, navbat: navbat.status(), sttModel };
  }

  // 4b) Navbat bo'sh edi — eski xulq: egasi javobni shu turda oladi.
  const natija = new Promise(resolve => navbatWaiters.set(r.id, resolve));
  navbatPump();
  const out = await natija;
  return { ...(out || { ok: false, error: 'Javob kelmadi' }), userSaid: shown, sttModel, navbat: navbat.status() };
});

// "Nima qilyapsan?", "to'xtat", "ha" (tasdiq) — navbat haqidagi buyruqlar.
// Nega bu yerda: bularni navbatga qo'ysak, javob navbat tugagandan KEYIN kelardi — ya'ni
// egasi "to'xtat" deganda ham ish davom etardi.
function navbatBuyrug(said) {
  const q = intents.norm(said);
  if (/^(hammasini |hamma ishni )?(to‘xtat|toxtat|bekor qil|bas qil|kerak emas)/.test(q)) {
    const r = /hamma/.test(q) ? navbat.cancelAll() : (navbat.current() ? navbat.cancel(navbat.current().id) : { cancelled: 0 });
    navbatSave(); navbatPush();
    return r.cancelled > 1 ? `${r.cancelled} ta ishni to‘xtatdim.` : (r.ok || r.cancelled ? 'To‘xtatdim.' : 'To‘xtatadigan ish yo‘q edi.');
  }
  if (/(nima qilyapsan|nima qilib|navbatda nima|qancha ish|nechta ish)/.test(q)) return navbat.summarize();
  if (/(nima bajarildi|hisobot|qaysilari bajarildi|tugadimi)/.test(q)) return navbat.summarizeDone();
  const kut = navbat.needsConfirm()[0];
  if (kut && /^(ha|xo‘p|bo‘ladi|mayli|davom et)\b/.test(q)) { navbat.confirm(kut.id, true); navbatSave(); navbatPump(); return 'Bajaryapman.'; }
  if (kut && /^(yo‘q|yoq|kerak emas)\b/.test(q)) { navbat.confirm(kut.id, false); navbatSave(); navbatPush(); return 'Bekor qildim.'; }
  return '';
}
```

> `claudeTurn` funksiyasining O‘ZI o‘zgarmaydi — faqat endi u navbatdagi ishni bajaradi.
> Ichidagi transkripsiya bloki ishlatilmaydi (navbatdan matn keladi) — tegmasa ham bo‘ladi.

### 2.5 Internet uzilishi va qo‘lsiz rejim

```js
ipcMain.handle('navbat:tarmoq', (_e, online) => {
  // Renderer `online`/`offline` hodisalarini allaqachon tinglaydi (1.13.25) — shuni bizga uzatadi.
  if (online) { navbat.resume(); navbatSave(); navbatPump(); }
  else navbat.pause('internet yo‘q');
  navbatPush();
  return navbat.status();
});

// Qo'lsiz (mashina) rejimi yonsa — ekran kerak bo'lgan ish navbat OXIRIGA suriladi
// ("to'xtaganingizda qilaman"), o'chsa o'z FIFO o'rniga qaytadi.
ipcMain.handle('navbat:qolsiz', (_e, on) => { navbat.setHandsFree(!!on); navbatSave(); navbatPush(); return navbat.status(); });
```

### 2.6 IPC kanallari (to‘liq ro‘yxat)

```js
ipcMain.handle('navbat:holat', () => navbat.status());
ipcMain.handle('navbat:qosh', (_e, said) => {
  const r = navbat.add({ said: String(said || ''), ...classifyTask(String(said || '')) });
  navbatSave(); navbatPush(); navbatPump();
  return r;
});
ipcMain.handle('navbat:bekor', (_e, id) => { const r = id ? navbat.cancel(id) : navbat.cancelAll(); navbatSave(); navbatPush(); return r; });
ipcMain.handle('navbat:tasdiq', (_e, { id, ok }) => { const r = navbat.confirm(id, ok !== false); navbatSave(); navbatPush(); navbatPump(); return r; });
ipcMain.handle('navbat:pauza', (_e, { pause, reason }) => { const r = pause ? navbat.pause(reason || '') : navbat.resume(); navbatSave(); navbatPush(); if (!pause) navbatPump(); return r; });
ipcMain.handle('navbat:aytib', (_e, nima) => (nima === 'tugagan' ? navbat.summarizeDone() : nima === 'eski' ? navbat.summarizeStale() : navbat.summarize()));
```

---

## 3. preload.js

`contextBridge.exposeInMainWorld('hamdard', { … })` ichiga qo‘shing:

```js
  navbat: {
    holat: () => ipcRenderer.invoke('navbat:holat'),
    qosh: (said) => ipcRenderer.invoke('navbat:qosh', said),
    bekor: (id) => ipcRenderer.invoke('navbat:bekor', id),
    tasdiq: (id, ok) => ipcRenderer.invoke('navbat:tasdiq', { id, ok }),
    pauza: (pause, reason) => ipcRenderer.invoke('navbat:pauza', { pause, reason }),
    tarmoq: (online) => ipcRenderer.invoke('navbat:tarmoq', online),
    qolsiz: (on) => ipcRenderer.invoke('navbat:qolsiz', on),
    aytib: (nima) => ipcRenderer.invoke('navbat:aytib', nima),
  },
```

`on:` filtri `^hamdard:` bo‘lgani uchun yangi hodisalar (`hamdard:navbat`, `hamdard:ayt`)
qo‘shimcha ruxsat talab qilmaydi.

---

## 4. renderer/app.js

### 4.1 Ovozli xabar (seans bo‘lmasa ham gapiradi)

`api.on('hamdard:progress', …)` yoniga qo‘shing. Nega alohida hodisa: `hamdard:progress`
faqat **seans bor** paytda ishlaydi (`if (!session) return`), fonda tugagan ish haqidagi
xabar esa seans yopiq bo‘lsa ham aytilishi kerak.

```js
  // Navbatdagi ish fonda tugadi — qisqa ovozli xabar. Seans bo'lsa uning ovozi bilan
  // (barge-in ishlaydi), bo'lmasa to'g'ridan-to'g'ri TTS + Player (1741-satrdagi naqsh).
  api.on('hamdard:ayt', async (p) => {
    if (!p || !p.text) return;
    captionLine('ai', p.text);
    if (session && typeof session.sayProgress === 'function') { session.sayProgress(p.text); return; }
    try {
      const r = await api.tts.speak(p.text, 'uz');
      if (r && r.ok) await player.playMp3(bufferFromB64(r.mp3Base64 || r.wavBase64));
    } catch (_) { /* ovoz bo'lmasa ham matn ekranda qoldi — jim yo'qolmaydi */ }
  });

  // Navbat holati o'zgardi — ko'rsatkichni yangilaymiz.
  api.on('hamdard:navbat', (st) => renderNavbat(st));
```

### 4.2 Navbat ko‘rsatkichi (ixtiyoriy, lekin tavsiya)

`index.html` da pastki qatorga (`.hud-foot`) bitta element yetadi:

```html
<span id="navbatInfo" class="hud-tag" hidden></span>
```

```js
function renderNavbat(st) {
  const el = $('#navbatInfo');
  if (!el || !st) return;
  const n = st.pending + st.running;
  el.hidden = n === 0;
  el.textContent = st.paused ? `NAVBAT ${n} — TO‘XTAB TURDI` : (st.running ? `NAVBAT ${n} — BAJARILYAPTI` : `NAVBAT ${n}`);
  el.title = st.items.filter(t => t.state === 'pending' || t.state === 'running')
    .map(t => (t.label || t.said)).join('\n');
}
```

### 4.3 Internet holatini navbatga aytish

Birlashgan `offline`/`online` ishlovchisiga (1.13.25) bitta satr qo‘shing:

```js
window.addEventListener('offline', () => { /* … bor kod … */ api.navbat.tarmoq(false); });
window.addEventListener('online',  () => { /* … bor kod … */ api.navbat.tarmoq(true); });
```

---

## 5. Hodisa va kanallar jadvali

| yo‘nalish | kanal | nima |
|---|---|---|
| renderer → main | `navbat:holat` | `status()` |
| renderer → main | `navbat:qosh` | matnni navbatga qo‘yish (chip, yozma kiritish) |
| renderer → main | `navbat:bekor` | `cancel(id)` yoki id bo‘lmasa `cancelAll()` |
| renderer → main | `navbat:tasdiq` | xavfli ishni tasdiqlash/bekor qilish |
| renderer → main | `navbat:pauza` | `pause(reason)` / `resume()` |
| renderer → main | `navbat:tarmoq` | internet bor/yo‘q |
| renderer → main | `navbat:qolsiz` | qo‘lsiz rejim yoqildi/o‘chdi |
| renderer → main | `navbat:aytib` | `summarize` / `summarizeDone` / `summarizeStale` matni |
| main → renderer | `hamdard:navbat` | navbat holati o‘zgardi (`status()`) |
| main → renderer | `hamdard:ayt` | ovozda aytiladigan qisqa xabar |

Eski kanallar o‘zgarmaydi: `claude:cancel` navbatdagi joriy ishni ham to‘xtatadi
(`activeCancels` ga qo‘shilgani uchun), lekin navbatni **bo‘shatmaydi** — hammasini
to‘xtatish uchun `navbat:bekor` (id’siz).

---

## 6. Ulagandan keyin tekshirish ro‘yxati

1. `node test/navbat.test.js` → `87 ok, 0 fail`.
2. Ketma-ket uch gap ayt (“Sanjarga yoz…”, “eslatma qo‘y…”, “Claude’ga ayt…”):
   ikkinchisiga “ikkinchi bo‘lib bajaraman”, uchinchisiga “uchinchi bo‘lib bajaraman” deydi.
3. “Nima qilyapsan?” — `summarize()` matnini aytadi (~30 so‘zdan qisqa).
4. Wi-Fi’ni o‘chir: “Internet yo‘q — navbatni to‘xtatib turdim”, ishlar **yo‘qolmaydi**;
   yoqilganda o‘zi davom etadi.
5. Ilovani navbat to‘la holda yop va qayta och: `navbat.json` dan tiklanadi, o‘rtada qolgan
   ish `pending` ga qaytadi (`attempts` saqlanib).
6. Bir gapni ikki marta tez ayt — ikkinchisi **bajarilmaydi** (“allaqachon qabul qilgandim”).
7. “To‘xtat” — joriy ish to‘xtaydi; “hammasini to‘xtat” — navbat bo‘shaydi.
8. Qo‘lsiz rejimda “skrinshotni ko‘rsat” desa — oxiriga suriladi, rejim o‘chganda bajariladi.

---

## 7. Nega shunday qilingan (qaror sabablari)

- **Navbatga MATN tushadi, audio emas.** Navbat diskda saqlanadi; audio bo‘lsa `navbat.json`
  megabaytlarga shishib ketardi va qayta ochilganda eski audio qayta transkripsiya qilinardi.
- **Bir vaqtda bitta ish.** Ikki ish bir vaqtda Mac’ni boshqarsa fokus, kursor va klaviatura
  talashadi — matn boshqa oynaga yozilib ketardi (1.15.0 fon rejimi aynan shu haqida).
- **Navbat bo‘sh bo‘lsa eski xulq.** Bitta buyruq aytganda egasi javobni darhol oladi; aks
  holda har oddiy savolga “qabul qildim” deyilib, javob keyin kelardi — bu orqaga qadam.
- **“To‘xtat” va “nima qilyapsan” navbatga qo‘yilmaydi.** Navbatga qo‘ysak, “to‘xtat” navbat
  tugagandan keyin bajarilardi — ya’ni ish to‘xtamasdi.
- **Uchinchi urinishdan keyin to‘xtash** (`maxAttempts: 3`): `lib/claude.js` `LoopGuard` bilan
  bir xil saboq — cheksiz qayta urinish loyihada allaqachon bo‘lgan xato.
- **Tarmoq xatosida butun navbat pauza.** Aks holda qolgan ishlar ham navbat bilan xato berib
  urinishlarini sarflardi va oxirida “uchtasi bajarilmadi” degan foydasiz hisobot chiqardi.
- **Eskirgan ish o‘chirilmaydi.** 24 soatdan oshgan ish faqat belgilanadi
  (`staleItems`/`summarizeStale`) — egasidan “hali kerakmi?” deb so‘raladi, jim yo‘qotilmaydi.

---

## 8. `Queue` interfeysi (qisqa ma’lumotnoma)

```js
const { Queue } = require('./lib/queue');
const q = new Queue({ now: Date.now, maxAttempts: 3, dupMs: 10000, staleMs: 24*3600*1000,
                      handsFree: false, onCancel: (task) => {} });

q.add({ said, kind, label, danger, needsScreen, priority, id?, confirmed? })
  // -> {added:true, id, position, ahead, task} | {added:false, reason:'takror'|'id_bor', existingId}
q.next()                 // -> running holatiga o'tgan ish (nusxa) yoki null
q.done(id, result)       // -> {ok, state:'done'} | {ok:false, reason:'bekor'|'tugagan'|'topilmadi'|'bajarilmayapti'}
q.fail(id, err)          // -> {ok, state:'pending'|'failed', willRetry, attempts}
q.confirm(id, ok)        // xavfli ish tasdig'i; ok=false -> bekor
q.needsConfirm()         // tasdiq kutayotgan ishlar
q.pause(reason) / q.resume() / q.setHandsFree(bool)
q.cancel(id) / q.cancelAll()
q.status()               // {pending, running, done, failed, cancelled, stale, paused, pauseReason,
                         //  handsFree, current, items}
q.summarize({maxItems, maxWords})   // "Uch ish navbatda: … Hozir ikkinchisini qilyapman."
q.summarizeDone({maxItems})         // "Ikkisi bajarildi, biri bajarilmadi: … — papka topilmadi."
q.summarizeStale({maxItems})        // "Kechadan qolgan bitta ish bor: … Hali kerakmi?"
q.staleItems() / q.items() / q.get(id) / q.current() / q.order() / q.aheadOf(id)
q.toJSON()  /  Queue.fromJSON(obj, { now, onCancel, handsFree?, paused? })
```

Barcha qaytgan ishlar — **nusxa**: ularni o‘zgartirish navbatning ichki holatini buzmaydi.
Vaqt faqat `now()` orqali olinadi (test vaqtni boshqaradi).
