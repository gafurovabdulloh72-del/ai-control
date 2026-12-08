# ULASH — `lib/carvoice.js` (ovoz lug'ati: qo'lsiz rejim, navbat, Claude'ga topshirish)

Modul tayyor va testdan o'tgan (`node test/carvoice.test.js` → **153 ok, 0 fail**).
Ilovaga ulash uchun pastdagi o'zgarishlar kerak. **Bu fayllarga agent TEGMAGAN** —
ularni bitta qo'l (egasi) qo'shadi, aks holda bir vaqtda tegsa to'qnashadi.

| Fayl | Nima qo'shiladi |
|---|---|
| `main.js` | `carvoice` require, `parseControl` ni AI'dan OLDIN chaqirish, `SPEAK_RULES` promptga, `parseClaudeTask` → `mac-claude` |
| `renderer/app.js` | (ixtiyoriy) `hamdard:carvoice` hodisasida holat yozuvi |

## 0. Nima qaytaradi

```js
const carvoice = require('./lib/carvoice');

carvoice.parseControl("to'xtadim")            // → { cmd: 'car_off', arg: null }
carvoice.parseControl("to'xta")               // → { cmd: 'stop_now', arg: null }
carvoice.parseControl("oxirgisini bekor qil") // → { cmd: 'cancel_task', arg: 'last' }
carvoice.parseControl("telegramni och")       // → null  (oddiy buyruq — AI'ga ketadi)

carvoice.parseClaudeTask("klodga aytib ai-control loyihasida testni yugur")
// → { mode: 'task', prompt: 'ai-control loyihasida testni yugur', folder: 'ai-control', confident: true }

carvoice.fixSpokenNumbers("ertaga ertalab sakkizda yig'ilish")
// → { text: "2026-12-09 08:00 yig'ilish", found: [{ raw: "ertaga ertalab sakkizda", iso: "2026-12-09 08:00" }] }

carvoice.SPEAK_RULES   // 15 ta qoida (matn massivi)
carvoice.CONTROL       // lug'at: { car_on: [[regex, 'misol'], …], … } — 11 buyruq
carvoice.CLAUDE_VERBS  // kirish fe'llari ro'yxati
```

`parseControl` **tarmoqsiz va sinxron**: AI'ga so'rov yubormaydi, 1 ms dan kam ishlaydi.

---

## 1. `main.js` — `parseControl` buyruq AI'ga ketishidan OLDIN

**Nega aynan oldin.** Hozir `ipcMain.handle('claude:turn')` → `claudeTurn()` → transkripsiya →
`understandCommand` (≤4.5 s) → `persist.runUntilDone` → agent sikli. Ya'ni "to'xta" degan
gap ham shu yo'ldan o'tadi: avval Gemini eshitadi, keyin Gemini tushunadi, keyin Claude
o'ylaydi — eng yaxshi holatda 3–6 soniya. Mashinada bu yaramaydi: egasi javob kelmaganini
ko'rib yana gapiradi, ikki buyruq ustma-ust tushadi, "to'xta" esa aslida bajarilayotgan
ishni to'xtatishi kerak edi, lekin o'zi navbatda kutib turadi.

Shu sabab boshqaruv gapi **transkripsiyadan keyin, tushunishdan OLDIN** ushlanadi.

### 1.1. Yuqoridagi require'lar yoniga

```js
const carvoice = require('./lib/carvoice');
const { CarMode } = require('./lib/handsfree');
const { Queue } = require('./lib/queue');
const macClaude = require('./lib/mac-claude');
```

### 1.2. Bitta CarMode va bitta Queue (modul darajasida, `activeCancels` yoniga)

```js
// Qo'lsiz rejim va navbat — ilova bo'yi bitta nusxa. Har turda yangisini yaratsak,
// "navbatda nima bor" degan savol bo'sh navbatni ko'rsatardi.
const carMode = new CarMode({
  speak: (text) => sendToRenderer('hamdard:progress', { text, speak: true }),
  log: (level, msg) => log[level === 'warn' ? 'warn' : 'info']('carvoice', msg),
});
const workQueue = new Queue({ file: path.join(app.getPath('userData'), 'navbat.json') });
```

### 1.3. `claudeTurn` ichida, transkripsiyadan SO'NG

`claudeTurn` da `sendToRenderer('hamdard:heard', …)` qatoridan keyin — ya'ni gap matnga
aylangan, lekin hali hech qanday modelga ketmagan joyda:

```js
    // ——— QO'LSIZ BOSHQARUV: AI'ga BORMAYDI ———
    // "to'xta" AI javobini kutib turmasligi kerak. Bu yerda ushlanmasa, buyruq butun
    // tushunish+ijro yo'lidan o'tadi (3–6 s) va ma'nosini yo'qotadi.
    const ctl = carvoice.parseControl(said);
    if (ctl) {
      const out = await runControl(ctl, s);          // 1.4
      if (out) return out;                            // ishlov topildi — tur tugadi
      // out === null bo'lsa: bu buyruq hozirgi holatda ma'nosiz (masalan navbat bo'sh) —
      // jim o'tmaymiz, pastdagi oddiy yo'l davom etadi.
    }

    // ——— CLAUDE'GA TOPSHIRISH ———
    const ct = carvoice.parseClaudeTask(said);
    if (ct) return await runClaudeTask(ct, s, cancel);  // 2
```

**Diqqat:** `parseControl` `claude:turn` ning ICHIDA emas, `claudeTurn` ichida — chunki
yozma kiritish (`text`) ham, ovoz ham shu funksiyaga keladi, ikkisi uchun bir xil ishlashi kerak.

Live dvigatel (`gemini:liveSystemPrompt` yo'li) alohida: `renderer/engines.js` dan kelgan
transkript ham shu tekshiruvdan o'tishi uchun `jarvis:runTool` dan oldin
`ipcMain.handle('carvoice:control', (_e, said) => { const c = carvoice.parseControl(said);
return c ? runControl(c, store.getSettings()) : null; })` qo'shiladi va renderer buni
transkript kelganda birinchi chaqiradi.

### 1.4. `runControl` — har buyruq qayerga boradi

`jarvisPromptBlock` dan keyin, `claudeTurn` dan oldin qo'shiladi:

```js
// Boshqaruv buyrug'ini bajaradi. Qaytgan qiymat `claude:turn` javobi ko'rinishida
// (renderer o'zgarishsiz ishlaydi), yoki null — "bu buyruq hozir ma'nosiz".
async function runControl(ctl, s) {
  const say = (reply) => ({ ok: true, userSaid: null, reply, lang: 'uz', control: ctl.cmd });

  switch (ctl.cmd) {
    case 'car_on':
      carMode.start({ online: true });
      workQueue.setHandsFree(true);
      store.setSettings({ ...s, carMode: true });
      return say('Qo‘lsiz rejim yoqildi, eshitaman.');

    case 'car_off':
      carMode.stop();
      workQueue.setHandsFree(false);
      store.setSettings({ ...s, carMode: false });
      return say('Qo‘lsiz rejim o‘chdi.');

    case 'stop_now':
      // Eng muhim yo'l: gapirishni ham, ishni ham to'xtatadi.
      for (const c of activeCancels) c.stop = true;
      sendToRenderer('hamdard:stopSpeech', {});      // Player.stop() — barge-in yo'li
      workQueue.pause('egasi to‘xtatdi');
      return say('To‘xtatdim.');

    case 'what_doing': {
      const st = workQueue.status();
      const cur = workQueue.current();
      if (!cur) return say(st.pending ? `Hozir bo‘shman, navbatda ${st.pending} ta ish bor.` : 'Hozir hech narsa qilmayapman.');
      return say(`${cur.label || cur.said} ustida ishlayapman${st.pending ? `, yana ${st.pending} ta kutyapti` : ''}.`);
    }

    case 'queue_list':
      // summarize() ovozga moslab 3 tadan ko'p sanamaydi (SPEAK_RULES bilan bir xil qoida).
      return say(workQueue.summarize({ max: 3 }));

    case 'cancel_task': {
      const target = ctl.arg === 'last'
        ? (workQueue.items().filter(t => t.state === 'pending').pop() || null)
        : workQueue.current();
      if (!target) return null;                       // bekor qilinadigan ish yo'q
      workQueue.cancel(target.id);
      if (ctl.arg !== 'last') for (const c of activeCancels) c.stop = true;
      return say(`${target.label || target.said} bekor qilindi.`);
    }

    case 'skip': {
      const cur = workQueue.current();
      if (!cur) return null;
      workQueue.fail(cur.id, 'keyinroqqa qoldirildi');
      for (const c of activeCancels) c.stop = true;
      return say('Keyingisiga o‘tdim.');
    }

    case 'repeat': {
      const last = lastSpokenReply;                   // claudeTurn oxirida saqlanadi
      if (!last) return null;
      return say(last);
    }

    case 'shorter':
      store.setSettings({ ...s, speakLength: 'short' });
      return say('Xo‘p, qisqa aytaman.');

    case 'louder':
    case 'quieter': {
      const step = ctl.cmd === 'louder' ? 15 : -15;
      const vol = Math.max(20, Math.min(100, (s.ttsVolume || 80) + step));
      store.setSettings({ ...s, ttsVolume: vol });
      sendToRenderer('hamdard:ttsVolume', { volume: vol });
      return say(ctl.cmd === 'louder' ? 'Balandroq aytaman.' : 'Sekinroq aytaman.');
    }
  }
  return null;
}
```

`lastSpokenReply` — `claudeTurn` muvaffaqiyatli javob qaytarganda yoziladigan modul
darajasidagi o'zgaruvchi (`repeat` uchun). Transkriptga ikkinchi marta yozilmaydi.

### 1.5. `renderer/app.js` — ikkita yangi tinglovchi

`runControl` ikkita YANGI kanal yuboradi (`preload.js` har `hamdard:*` ni o'tkazadi, unga
tegish shart emas). Ular `api.on('hamdard:confirm', …)` yoniga, 1845-qator atrofiga qo'yiladi:

```js
  // "To'xta" — gapirishni DARHOL to'xtatadi. Barge-in yo'li bilan bir xil: Player.stop()
  // barcha osilgan va'dalarni bo'shatadi (1.13.8 saboqi — onended'ni nullga chiqarsak
  // speak() qotib qolardi).
  api.on('hamdard:stopSpeech', () => { player.stop(); if (engine && engine.cancelSpeech) engine.cancelSpeech(); });
  api.on('hamdard:ttsVolume', ({ volume }) => { player.volume = Math.max(0, Math.min(100, volume)) / 100; });
```

`player.volume` hozir yo'q — `Player` klassiga bitta maydon qo'shiladi va `playMp3`/`playPCM16`
ichida `audio.volume = this.volume` deb qo'llanadi (standart 0.8).

### 1.6. `shorter` / `louder` sozlamalari

`lib/store.js` da `migrate()` ga bir martalik standart qo'shiladi (CLAUDE.md, 13-bo'lim, 4-band):
`carMode: false`, `speakLength: 'normal'`, `ttsVolume: 80`. Standartni faqat `store.js` da
o'zgartirish egasiga yetmaydi — `settings.json` eski qiymatni saqlab turadi.

---

## 2. `parseClaudeTask` natijasi qaysi vositaga uzatiladi

`mode` ga qarab `lib/mac-claude.js` ning ikki funksiyasidan biri. **`confident: false`
bo'lsa ish BOSHLANMAYDI** — bitta qisqa savol beriladi. Sabab: noto'g'ri papkada
"testni tuzat" degan topshiriq butun boshqa loyihani buzadi, va bu qaytarib bo'lmaydigan zarar.

```js
async function runClaudeTask(ct, s, cancel) {
  const have = macClaude.detect();
  if (!have.installed) {
    // Jim yiqilmaydi: CLI yo'q bo'lsa brauzer yo'li bor (shartnomadagi browserFallback).
    const r = await macClaude.browserFallback({ prompt: ct.prompt });
    return { ok: true, reply: r.summary || 'Claude’ni brauzerda ochdim.', lang: 'uz' };
  }

  // Papkani hal qilish. carvoice faqat NOM beradi ("ai-control"), haqiqiy yo'lni
  // mac-claude topadi — indeks shu modulda.
  let folder = null;
  if (ct.folder) {
    const match = macClaude.projectFolders(loadIndex())
      .find(p => require('path').basename(p).toLowerCase() === ct.folder.toLowerCase());
    if (match) folder = match;
  }
  const ok = macClaude.checkFolder(folder);

  // ASOSIY QO'RIQ: taxmin bilan ish boshlanmaydi.
  if (!ct.confident || !ok.ok) {
    const why = ok.ok ? 'Qaysi loyihada ishlashim kerak?' : ok.why;
    return { ok: true, reply: why, lang: 'uz', needsAnswer: 'claude_folder', pending: ct };
  }

  if (ct.mode === 'ask') {
    const r = await macClaude.askQuestion({
      question: ct.prompt, folder: ok.folder,
      onProgress: (p) => sendToRenderer('hamdard:progress', { text: p.text, speak: true }),
    });
    return { ok: true, reply: r.answer || 'Javob kelmadi.', lang: 'uz' };
  }

  // mode === 'task'
  const r = await macClaude.runTask({
    prompt: ct.prompt, folder: ok.folder, allowWrite: true,
    onProgress: (p) => sendToRenderer('hamdard:progress', { text: p.text, speak: true }),
  });
  return { ok: true, reply: r.summary, lang: 'uz', changed: r.changed };
}
```

**`mode === 'unclear'`** — `confident` har doim `false`, ya'ni yuqoridagi qo'riq uni ushlaydi
va "nima qilsin?" deb so'raladi. Alohida shox kerak emas.

Egasi savolga javob berganda (`needsAnswer: 'claude_folder'`) keyingi turda papka nomi
`pending.folder` ga yozilib shu funksiya qayta chaqiriladi.

---

## 3. `SPEAK_RULES` qaysi prompt blokiga qo'shiladi

`main.js` dagi **`jarvisPromptBlock(s)`** ichiga, "MURAKKAB ISH" bo'limidan KEYIN va
"HECH QACHON AYTILMAYDIGAN GAPLAR" dan OLDIN — ya'ni rejimga bog'liq qism qatorida.
Faqat qo'lsiz rejim YOQILGAN bo'lsa qo'shiladi: ekranda uzun javob foydali, ovozda azob.

`jarvisPromptBlock` oxiridagi `return lines.join('\n');` dan oldin:

```js
  // Ovozda javob berish qoidalari (lib/carvoice.js). Faqat qo'lsiz rejimda: ekranda
  // uzun javob foydali, ovozda esa egasi gapni qaytarib o'qiy olmaydi.
  if (s.carMode) {
    lines.push('', 'OVOZDA JAVOB BERISH (qo‘lsiz rejim — egasi ekranga qaramaydi):');
    for (const r of carvoice.SPEAK_RULES) lines.push('- ' + r);
  }
```

Shu bilan birga `gemini.buildSystemPrompt` dagi Live rejim prompti (`gemini:liveSystemPrompt`
IPC) ham shu bloklarni oladi — u ham `jarvisPromptBlock` ni chaqiradi (main.js 1186 va 1485).

**Testni yangilash kerak:** `test/jarvis.test.js` va `test/complex.test.js` prompt bloki
kalit so'zlarini tekshiradi (CLAUDE.md, 13-bo'lim, 5-band). Qo'lsiz rejim yoqilgan
sozlama bilan `jarvisPromptBlock({carMode: true, …})` ichida `2 gapdan` iborasi borligini
tekshiradigan bitta satr qo'shiladi.

---

## 4. `fixSpokenNumbers` qayerda chaqiriladi

`reminder_add` / `calendar_add` vositalari (1.15.4 dan keyin) aniq `"YYYY-MM-DD HH:MM"`
kutadi va tushunmasa ishni bajarmaydi. Egasi esa "ertaga ertalab sakkizda" deydi.
Ilgari bu gap modelga borardi va model sanani O'ZIDAN to'qirdi.

**Joy:** `understandCommand` natijasiga qo'shiladigan blokda (main.js 468,
`understand.renderBlock(result)` qaytargan matn yoniga):

```js
  // Ovozdagi vaqtni KOD hisoblaydi, model taxmin qilmaydi.
  const tm = carvoice.fixSpokenNumbers(said);
  const timeLine = tm.found.length
    ? `\nVAQT (hisoblangan, aynan shuni ishlat): ${tm.found.map(f => `"${f.raw}" = ${f.iso}`).join('; ')}`
    : '';
  return { block: understand.renderBlock(result) + timeLine, result };
```

Model `reminder_add({when: "2026-12-09 08:00"})` deb chaqiradi — sana mintaqaga, yilga va
AM/PM ga bog'liq emas.

**Bitta chegara, bilib qo'yish kerak:** bitta gapda ikki vaqt bo'lsa va kun faqat
birinchisida aytilsa ("ertaga to'qqizda eslat va soat beshda qo'ng'iroq qil"), ikkinchisi
BUGUN deb hisoblanadi. Modul buni o'zidan "tuzatmaydi" — taxmin qilgandan ko'ra `found`
ikkalasini ochiq ko'rsatadi, prompt esa modelga ikkisini ham beradi, u kerak bo'lsa
aniqlashtirib so'raydi.

---

## 5. Tekshirish tartibi (ulagandan keyin)

```
node test/carvoice.test.js        # 153 ok, 0 fail — bu modul
node test/qolsiz.test.js          # qo'lsiz rejim mantig'i
node test/navbat.test.js          # navbat
node test/mac-claude.test.js      # Claude CLI
node test/jarvis.test.js          # prompt bloki (SPEAK_RULES qo'shilgandan keyin)
for t in test/*.test.js; do node "$t" | tail -1; done
```

Mac'da qo'lda sinaladigan uchta yo'l (Linux konteynerda sinab bo'lmaydi):
1. "Mashina rejimini yoq" → "Telegramni och" → ish ketayotganda "to'xta" (darhol to'xtashi kerak,
   javob kutmasdan).
2. "Navbatda nima bor" — uchtadan ko'p sanamasligi.
3. "Klodga aytib ai-control loyihasida testni yugur" — papka nomi noto'g'ri aytilsa
   "qaysi loyihada?" deb SO'RASHI, o'zi taxmin qilmasligi.
