# TADQIQOT 1.16 — "Qo'lsiz" rejim va Claude CLI'ga ish topshirish

Bu hujjat **izlanish** natijasi: kod o'qilib yozilgan, taxmin bilan to'ldirilmagan.
Har da'vo ostida `fayl:satr` havolasi bor; bilib bo'lmagani **ANIQ EMAS** deb
belgilangan va qanday tekshirish kerakligi aytilgan. Tekshirish muhiti — Linux
konteyner, lekin `claude` CLI shu yerda mavjud (`/opt/claude-code/bin/claude`,
versiya **2.1.339**), shuning uchun 3-bo'limdagi faktlar **haqiqatda yugurtirib**
tekshirilgan; Mac'ga xos yo'llar esa yo'q (alohida belgilangan).

---

## 1. Hozirgi ovozli yo'l — qanday ishlaydi va qayerda qo'lsizga to'sqinlik qiladi

### 1.1 Uyg'otuvchi so'z ("Hey Suhbat")

**Oqim:** `wakeMic` (alohida mikrofon) → `onWakeChunk` → `checkWake` → `wake:check` IPC →
`gemini.transcribe` → `understand.wakeMatch` → seans boshlanadi.

Joylari: `renderer/app.js:475` (`wakeMic`), `:477-487` (`startWakeListener`),
`:494-506` (`onWakeChunk`, 0.3–3.2 s yozuv), `:507-524` (`checkWake`),
`main.js:900-917` (`wake:check` — transkripsiya), `lib/understand.js:567-577`
(`wakeMatch` — faqat gapning **1–2-so'zida** izlaydi).

**TO'SQINLIK:**

1. **`renderer/app.js:480`** — `if (!settings || !settings.wakeWord) return;` — uyg'otuvchi
   so'z **standart O'CHIQ**. Mashinada egasi uni yoqa olmaydi (tugma bosish kerak).
   → Qo'lsiz rejim yoqilganda `wakeWord` **majburiy yoqilsin**.
2. **`renderer/app.js:481`** — `if (navigator.onLine === false) return;` — internet yo'q
   bo'lsa uyg'otuvchi so'z **umuman tinglamaydi**. Mashinada internet doimiy uzilib turadi
   → tunnelda ilova butunlay o'ladi, egasi buni bilmaydi ham.
3. **`renderer/app.js:498`** — `if (d.ended || !d.speaking || wakeRecMs > 3200)` va
   `renderer/app.js:505` `if (ms >= 300 && ms <= 3200)` — 3.2 s dan uzun gap tashlanadi.
   Mashinada egasi "Hey Suhbat, mening Claude'imga kirib..." deb **uzun** gapiradi →
   gap 3.2 s da kesiladi, `rest` yo'qoladi.
4. **`lib/understand.js:571`** — `if (words.length > 9) return {hit:false}` — 9 so'zdan
   uzun gapda uyg'otuvchi so'z **tanilmaydi**. Yuqoridagi muammoning ikkinchi qulfi.
5. **`renderer/app.js:509`** — `if (wakeBusy || session) return;` — transkripsiya
   ketayotganda (~1–3 s) aytilgan gap **butunlay yo'qoladi**, hech qanday xabar yo'q.
6. **`main.js:903`** — har uyg'otuvchi so'z tekshiruvi **tarmoqqa** boradi (Gemini
   transkripsiyasi). Mashinada bu: har shovqinda pul sarfi + 1–3 s kechikish + internet shart.
   → Lokal keyword-spotting kerak (CLAUDE.md 12-bo'lim, g'oya 2/3).

### 1.2 Mic, SpeechGate, barge-in

Joylari: `renderer/app.js:191-195` (`MIC_SENS` — 3 daraja), `:199-206`
(`Mic.start(onChunk, deviceId, rate, sensitivity)`), `renderer/speech.js:24`
(`minLoud=0.012, noiseMult=3, hangMs=700, maxSpeechMs=45000`), `:45-53`
(`looksVoiced` = `rms > max(minLoud, noise*noiseMult)` + `band≥0.45` + `300≤zcr≤6000`),
`renderer/engines.js:433-434` (barge-in).

**TO'SQINLIK:**

7. **`renderer/app.js:191-195`** — `MIC_SENS` da **mashina presetini yo'q**. `strict`
   (`minLoud: 0.030`) eng yaqini, lekin u mashina uchun mo'ljallangan emas: mashinada
   shovqin **pastki chastotalarda** (dvigatel, g'ildirak), va u `band` o'lchoviga ta'sir
   qiladi. `renderer/speech.js:48` `band >= 0.45` — mashina shovqinida band pasayadi va
   egasining ovozi **rad etilishi** mumkin.
   → **TAKLIF:** `micPreset('car')` → `{minLoud: 0.022, noiseMult: 3.5, agc: false,
   hangMs: 900}`. `hangMs` ni oshirish kerak: mashinada odam sekinroq gapiradi.
   `agc: false` muhim — AGC dvigatel shovqinini **kuchaytiradi**.
   **ANIQ EMAS:** aniq raqamlar haqiqiy mashinada sinalishi kerak. Qanday tekshirish:
   mashinada 2 daqiqa `pcm-worklet` o'lchovlarini (`rms/band/zcr`) jurnalga yozib,
   shovqin tagi va ovoz qiymatlarini solishtirish. Sozlamada "mashinada o'lchash" tugmasi.
8. **`renderer/engines.js:433`** — **eng katta nuqson.** `busy` (o'ylayapti/ish bajaryapti)
   va `player.playing === false` bo'lsa — mikrofon kadri **jim tashlanadi**. Ya'ni:
   ish bajarilayotgan 30 soniya ichida egasi gapirsa, gapi **yo'qoladi**, va ilova
   hech narsa demaydi. Qo'lsizda bu halokatli: egasi gapirdi, javob yo'q, nima bo'lganini
   bilmaydi (ekranga qaramaydi).
9. **`renderer/engines.js:502`** — `sendTypedText`: `if (!t || !this.active || this.busy)
   return false;` — band paytda matn ham rad etiladi. `renderer/app.js:1465-1480`
   `runCommand` buni ~6×0.4 s retry bilan aylanib o'tadi, lekin 30 soniyalik ishda
   retry yetmaydi.

### 1.3 Seans boshlanishi va tugashi

Joylari: `renderer/app.js:526` (`startSession`), `:531` (`stopWakeListener`),
`:532-537` (internet yo'q bo'lsa seans **boshlanmaydi**), `:645-680` (`endSession`),
`:655` (800 ms dan keyin wake tinglovi tiklanadi).

**TO'SQINLIK:**

10. **`renderer/app.js:532-537`** — internet yo'q → `toast(...)` + `setStatus(...)` va
    **chiqib ketadi**. Toast — EKRANDA. Mashinada egasi buni ko'rmaydi: u gapirdi,
    hech narsa bo'lmadi. → Qo'lsizda har rad etish **ovozda** aytilishi shart.
11. **`renderer/app.js:647-660`** — `endSession` javobdan keyin xotira o'rganish
    (`memory:learn`), yakun kartasi (`showSummary`) — hammasi **ekranga**. Qo'lsizda
    seans tugashi kerak emas: egasi ketma-ket buyruq beradi. Hozir `autoEndOnFarewell`
    (`renderer/engines.js:440` `isFarewell`) bilan "xayr" desa tugaydi — bu to'g'ri,
    lekin **javobdan keyin** `player.onIdle` → `setOrb('listening')`
    (`renderer/app.js:566-571`) bilan tinglashga qaytadi. Ya'ni seans aslida tugamaydi.
    **Haqiqiy muammo boshqa:** seans **boshlash** uchun tugma yoki uyg'otuvchi so'z kerak,
    va uyg'otuvchi so'z yo'li 1.1-bo'limdagi 6 ta to'siq bilan o'ralgan.

### 1.4 Ovoz chiqishi (TTS)

Joylari: `renderer/engines.js:89-102` (`speakChunks`, `first:140, later:320`),
`:541-563` (`speak()`), `:527-540` (`sayProgress()` — navbatga qo'yiladi),
`lib/edge-tts.js:94,119` (endpoint taymauti **9 s**), `:177-190` (`synthesize`),
`lib/mac-tts.js:116-143` (`say` zaxirasi), `:84-104` (`uzbekToTurkish`).

**TO'SQINLIK:**

12. **`renderer/engines.js:89`** — `speakChunks` javobni **bo'laklaydi**, lekin
    **qisqartirmaydi**. Javob 2000 belgi bo'lsa — hammasi o'qiladi. Ovozda 30 soniya
    ≈ **70–80 so'z** (`lib/mac-tts.js:107-110` `rateToWpm` → standart 180 wpm).
    Ya'ni **~400 belgidan uzun javob ovozda yaroqsiz**.
    Hozirgi qoida faqat promptda: `lib/gemini.js:293,298` "ro'yxat yo'q, belgilar yo'q" —
    lekin **uzunlik chegarasi yo'q**. Model baribir uzun yozadi.
    → `shortenForSpeech(text, {maxWords: 60})` kerak va u **kod darajasida** qo'llanishi
    kerak, promptga ishonmasdan.
13. **Markdown ovozda o'qiladi.** CLI testimda haqiqiy javob shunday keldi:
    ``Faylda bitta qator bor:\n\n```\nmarker-fayl\n```\n\n(oxirida bo'sh qator bilan…)``
    — ya'ni backtick, ro'yxat belgisi, yulduzcha. `lib/understand.js` dagi `fixReply`
    faqat majhul nisbatni tuzatadi (`lib/understand.js:595-631`), markdownni tozalamaydi.
    → `shortenForSpeech` markdownni (`**`, `` ` ``, `- `, `#`, URL) **tozalashi** shart.
14. **`lib/edge-tts.js:177-190`** — internet yo'q bo'lsa Edge yiqiladi, `lib/mac-tts.js`
    (`say`) zaxira — bu **to'g'ri va internetsiz ishlaydi**. Bu qo'lsiz rejim uchun
    kuchli tomon: og'iz internetsiz ham ishlaydi. Lekin **quloq** (Gemini transkripsiya)
    va **miya** (Claude) ishlamaydi.

### 1.5 Jarvis agent halqasi (main.js)

Joylari: `main.js:964-969` (`claude:turn` IPC), `:972-1063` (`claudeTurn`),
`:979-990` (transkripsiya, bo'sh bo'lsa `{reprompt:true}`), `:1008` ("qabul qildim"
ovozda), `:1013` (`understandCommand`, 4.5 s), `:1020-1046` (`persist.runUntilDone` +
`chatAgent`: `maxRounds:40`, `budgetMs:420000`), `:42-70` (`runTool`), `:73-89`
(`askUser` — **EKRANDA**, 60 s da avto-RAD), `lib/persist.js:42-61` (≤4 davra, ≤30 daq).

**TO'SQINLIK:**

15. **`main.js:73-89` + `renderer/app.js:1849-1855`** — `askUser` tasdiqni
    `win.webContents.send('hamdard:confirm', ...)` bilan **ekranga** yuboradi;
    renderer `$('#confirmCard')` ni ko'rsatadi va `#confirmYes`/`#confirmNo`
    **tugmalarini** kutadi. Mashinada egasi: ko'rmaydi, bosmaydi → **60 soniyada
    avtomatik RAD** (`main.js:81-85`) va u buni bilmaydi ham.
    → Qo'lsizda tasdiq **ovozda** so'ralishi va **ovozda** javob olinishi kerak
    (`parseConfirm`).
16. **`main.js:1026`** — `budgetMs: 420000` (7 daqiqa) + `lib/persist.js:42`
    `totalBudgetMs = 30*60000` — ish 30 daqiqagacha cho'zilishi mumkin. Shu 30 daqiqa
    ichida ovozda nima deyiladi? Hozir faqat `say_progress` (modelning o'z xohishi,
    `lib/mac-actions.js` da vosita) va `onContinue` (`main.js:1024`) →
    `hamdard:toolStep` — bu **ekranga**, ovozga emas.
    → Davriy ovozli holat hisoboti kerak (har 60–90 s).
17. **`main.js:1049`** — `if (!r.reply || !r.reply.trim()) return {ok:false, error:
    'Claude javobi bo'sh qaytdi'}` — `{ok:false}` → `renderer/engines.js:468`
    `this.fail(r.error)` → `renderer/engines.js:495-499` `this.c.toast(...)` —
    **EKRANDA toast**. Qo'lsizda jim o'lim.
18. **`main.js:1019`** — `shouldStop: () => cancel.stop`, va to'xtatish faqat
    `renderer/app.js:735` `#btnStopTask` tugmasi yoki Esc (`renderer/app.js:744`).
    Mashinada **"to'xta" deb aytib** to'xtata olmaydi.
    → Ovozli `to'xta/bekor` → `api.claude.cancel()`.

### 1.6 Avtopilot

Joylari: `lib/autopilot.js:18-24` (`DEFAULTS` — 08:30 / 60 daq / 21:00),
`:44-70` (`due()`), `main.js:605-670` (`runAutopilot`), `:657-665` (natija
**bildirishnoma**; ovozda faqat bosilsa).

**TO'SQINLIK:**

19. **`main.js:657-665`** — natija bildirishnoma; **bosish** kerak. Mashinada bosmaydi.
    `lib/autopilot.js:9` izohida ataylab shunday: "notifies first and speaks only when he
    clicks — his choice". Qo'lsiz rejimda bu qoida **teskari** bo'lishi kerak: darhol
    ovozda, lekin faqat **muhim** narsalar (qo'ng'iroq, uchrashuv).

---

## 2. Aniq nuqsonlar ro'yxati — qo'lsiz ishlatganda nima buziladi

| # | Nuqson | Qayerda | Qanday hal qilinadi |
|---|---|---|---|
| N1 | Javob 400+ belgi → ovozda 30 s dan uzun, yaroqsiz | `renderer/engines.js:89` (bo'laklaydi, qisqartirmaydi); `lib/gemini.js:293` (faqat prompt) | `handsfree.shortenForSpeech(text, {maxWords: 60})`: markdown tozalanadi, birinchi 1–2 gap + "Batafsili ekranda". Kod darajasida, promptga ishonmasdan. `renderer/engines.js:541` `speak()` ichida |
| N2 | Tasdiq ekranda so'raladi, 60 s da avto-RAD | `main.js:73-89`; `renderer/app.js:1849-1855` | `handsfree.parseConfirm(text)` → `'yes'|'no'|'cancel'|null`. Qo'lsizda `askUser` savolni **ovozda** aytib, keyingi gapni `parseConfirm` bilan o'qiydi; 2 marta tushunmasa RAD va **sababini ovozda aytadi** |
| N3 | Ish bajarilayotganda ikkinchi buyruq yo'qoladi | `renderer/engines.js:433` (`busy && !playing → return`); `renderer/engines.js:502` | `lib/queue.js` `Queue`: band paytda kelgan gap **navbatga** qo'yiladi, "qabul qildim, navbatda ikkinchi" deb ovozda tasdiqlanadi. `onChunk` da `busy` tekshiruvi olib tashlanib, yozuv har doim olinadi |
| N4 | Internet uzilsa uyg'otuvchi so'z o'chadi, seans boshlanmaydi | `renderer/app.js:481`, `renderer/app.js:532-537` | Qo'lsizda: `offline` da ham tinglash davom etadi; buyruq **offline navbatga** yoziladi (`lib/queue.js` diskka saqlanadi), internet qaytganda bajariladi va ovozda "ikkita buyruq navbatda edi, bajardim" deyiladi. `lib/mac-tts.js` (`say`) internetsiz ishlaydi — rad etish ovozda aytiladi |
| N5 | Mashina shovqini: ovoz rad etiladi yoki shovqin buyruq deb olinadi | `renderer/speech.js:48` (`band>=0.45`); `renderer/app.js:191-195` (mashina preseti yo'q) | `handsfree.micPreset('car')` → `{minLoud, noiseMult, agc:false, hangMs:900}`. **ANIQ EMAS:** raqamlar mashinada o'lchanishi kerak (yuqoriga qarang) |
| N6 | "ha/yo'q" tushunilmaydi — bunday parser YO'Q | `lib/understand.js:632` (eksportda yo'q); `lib/understand.js:201` `SMALLTALK_RE` da "ha/yo'q" bor, lekin u **salomlashuv** deb olinadi | `parseConfirm`: `ha/xo'p/mayli/bo'ladi/davom et/qani/yes/ok/to'g'ri` → yes; `yo'q/kerak emas/qo'y/to'xta/shart emas/no` → no; `bekor/bekor qil/cancel/kerakmas` → cancel. **MUHIM:** `SMALLTALK_RE` dan oldin ishlashi kerak, aks holda "ha" smalltalk bo'lib ketadi |
| N7 | Ekran kerak bo'ladigan vositalar qo'lsizda ishlamaydi | `lib/mac-actions.js:773` `see_screen`, `:775` `read_text_on_screen`, `:776` `find_on_screen`, `:1024` `click` | `handsfree.needsScreen(toolName)` → `true` for `see_screen, read_text_on_screen, find_on_screen, click, take_screenshot, scroll`. Qo'lsizda bu vositalar **chetlab o'tiladi**: promptga "EKRAN YO'Q — accessibility (`read_window`, `axPress`) va fayl yo'lidan bor" qo'shiladi. 1.15.0 FON REJIMI (`lib/mac-quiet.js`) allaqachon shu yo'lni beradi |
| N8 | Rad etish/xato **toast** bilan (ekranda) aytiladi | `renderer/engines.js:496`; `renderer/app.js:532`; `main.js:1049` | Qo'lsizda har `toast(..., 'err')` **majburiy ovozda** ham aytiladi (`speakError`). `renderer/app.js` da bitta joy: `toast()` funksiyasi qo'lsiz rejimda `api.tts.speak` ni chaqiradi |
| N9 | Javobdan keyin seans "idle"ga qaytadi, lekin uyg'otuvchi so'zni qayta kutadi | `renderer/app.js:655` (800 ms kechikish bilan) | Qo'lsizda seans **ochiq** qoladi (`CarMode` holati `listening`), uyg'otuvchi so'z talab qilinmaydi. Faqat "bo'ldi/xayr" desa yoki 10 daqiqa jimlikda yopiladi |
| N10 | Qo'ng'iroq kelganda ilova gapirishda davom etadi | hech qayerda tekshirilmaydi | macOS'da faol audio sessiyani aniqlash: `lib/mac-system.js` ga `audio_busy` (FaceTime/Phone/Zoom/WhatsApp jarayoni oldinda yoki `coreaudiod` chiqishi band). **ANIQ EMAS:** macOS'da "boshqa dastur mikrofonni egallagan" degan ishonchli belgi bormi — tekshirish: `lsof` orqali `/dev/audio` emas, balki `log stream --predicate 'subsystem == "com.apple.coreaudio"'`. Oddiyroq yo'l: `whats_open` (`lib/mac-actions.js:930`) bilan oldinda FaceTime/Zoom bo'lsa jim bo'lish |
| N11 | Bluetooth/CarPlay mikrofoni tanlanmaydi | `renderer/app.js:205` `audio.deviceId = {exact: deviceId}`; `renderer/app.js:208` — ochilmasa standartga tushadi | Qo'lsizda: `renderer/app.js:1093-1113` `fillDevices` dan **"mashina" profili** — qurilma nomi (`track.label`) `CarPlay|Hands-?Free|Bluetooth|HFP` ga mos kelsa avtomatik tanlanadi. `devicechange` hodisasida (allaqachon bor, `renderer/app.js:1091`) avtomatik qayta ulanadi |
| N12 | Uzun buyruq 3.2 s da kesiladi / 9 so'zdan uzun bo'lsa wake tanilmaydi | `renderer/app.js:498,505`; `lib/understand.js:571` | Qo'lsizda: wake oynasi 6 s, so'z chegarasi 20 ga ko'tariladi. Yaxshisi — qo'lsizda wake **umuman kerak emas** (seans ochiq) |
| N13 | Uyg'otuvchi so'z tekshiruvi har safar tarmoqqa boradi (pul + 1–3 s) | `main.js:903-917` | Lokal birinchi filtr: `pcm-worklet` o'lchovlaridan bo'g'in soni/uzunlik bo'yicha rad etish; yoki CLAUDE.md 12-bo'lim g'oya 3 (whisper.cpp lokal) |
| N14 | "to'xta" deb aytib ishni to'xtatib bo'lmaydi | `renderer/app.js:735,744` (faqat tugma/Esc) | Qo'lsizda `parseConfirm` → `'cancel'` → `api.claude.cancel()` (`main.js:962`). Bu barge-in bilan ishlaydi: `renderer/engines.js:434` allaqachon gapni to'xtatadi |
| N15 | Xato berganda sabab ovozda aytilmaydi | `renderer/engines.js:493-499` `fail()` | `fail()` qo'lsizda `explainGemini` natijasini ovozda aytadi (allaqachon o'zbekcha matn, `renderer/engines.js:76-86`) |

---

## 3. Claude Code CLI bilan ish topshirish (eng muhim bo'lim)

> Bu bo'limdagi hamma narsa **shu konteynerda yugurtirib tekshirilgan**
> (`claude` 2.1.339). Mac'ga xos yo'llar alohida belgilangan.

### 3.1 CLI'ni Mac'da topish

**Tekshirilgan (bu konteyner):** `which claude` → `/opt/node22/bin/claude`,
u `/opt/claude-code/bin/claude` ga **symlink** (`file` bilan tekshirilgan).

**Mac'da sinaladigan yo'llar** (tartib bo'yicha): `~/.local/bin/claude` (native
install — eng ehtimolli), `/opt/homebrew/bin/claude` (Apple Silicon Homebrew),
`/usr/local/bin/claude` (Intel Homebrew / eski npm global), `~/.npm-global/bin/claude`,
`/opt/node*/bin/claude`, `~/.bun/bin/claude`, `~/.claude/local/claude`.

**MUHIM — `which claude` Electron'da ISHLAMAYDI.** Sabab: GUI'dan ishga tushirilgan
Electron ilovasi `launchd` dan **minimal PATH** oladi (odatda
`/usr/bin:/bin:/usr/sbin:/sbin`) — foydalanuvchining `.zshrc` dagi PATH **o'qilmaydi**.
Loyihada barcha jarayonlar `execFile` bilan ishga tushiriladi
(`lib/mac-actions.js:76`, `lib/mac-quiet.js:21`, `lib/mac-system.js:7`) va hech biri
PATH ni to'ldirmaydi. Shuning uchun `detect()` shunday bo'lishi kerak:

1. `settings.claudeCliPath` — egasi qo'lda ko'rsatgan yo'l (eng ustun).
2. Yuqoridagi aniq yo'llarni `fs.existsSync` + `fs.accessSync(X_OK)` bilan tekshirish.
3. Topilmasa: `/bin/zsh -lic 'command -v claude'` — login+interaktiv qobiq
   `.zshrc`/`.zprofile` ni o'qiydi, shuning uchun foydalanuvchining PATH'i keladi.
   **ANIQ EMAS:** `-i` (interaktiv) ba'zi `.zshrc` larda osilib qolishi mumkin
   (masalan `read` so'raydigan plugin). Shuning uchun **taymaut 5 s** va xatoni jim yutish.
4. Versiya: `claude --version` → `2.1.339 (Claude Code)` (tekshirilgan format).

**Ish papkalari** (`detect().folders`): `lib/mac-index.js` `listProjects()` allaqachon
Mac'dagi loyiha papkalarini beradi (`lib/mac-actions.js:926` `list_projects` vositasi
shuni ishlatadi) — `folders` shu ro'yxatdan `.git` yoki `package.json` bor papkalar.

### 3.2 Bir martalik (non-interactive) chaqiruv — TEKSHIRILGAN

```
claude -p "<vazifa>" --output-format json
```

**Haqiqiy natija (shu konteynerda yugurtirilgan)** — JSON bitta satr, muhim maydonlar:

| Maydon | Qiymat (misol) | Nimaga kerak |
|---|---|---|
| `type` | `"result"` | yakuniy obyekt belgisi |
| `subtype` | `"success"` | muvaffaqiyat/xato turi |
| `is_error` | `false` | **shuni tekshirish kerak** |
| `result` | `"SALOM"` yoki uzun markdown matn | `runTask().summary` uchun manba |
| `session_id` | `"663e1b5c-…"` | davom ettirish uchun |
| `num_turns` | `1` … `6` | qancha qadam ketdi |
| `total_cost_usd` | `0.27892` | sarf |
| `duration_ms` | `1754` | qancha vaqt ketdi |
| `permission_denials` | `[]` | nima rad etilgani |
| `terminal_reason` | `"completed"` | qanday tugadi |

**Oqimli (streaming) chiqish — TEKSHIRILGAN:**

```
claude -p "<vazifa>" --output-format stream-json --verbose
```

**`--verbose` MAJBURIY.** Tekshirilgan xato matni:
`Error: When using --print, --output-format=stream-json requires --verbose`

Har satr — bitta JSON. Tekshirilgan hodisa turlari va ulardan nima olinadi:

| Hodisa | Ichida | Ovozda nima qilish |
|---|---|---|
| `{type:"system", subtype:"init"}` | `cwd`, `model`, `tools[]`, `permissionMode`, `session_id` | boshlandi — "Claude ishga tushdi" |
| `{type:"assistant", message.content[].type:"tool_use"}` | `name` (masalan `Read`) | `TOOL_LABEL` kabi o'zbekcha holat |
| **`{type:"system", subtype:"task_summary"}`** | **`detail: "Deleting del.txt via rm"`** | **ENG QIMMATLI — bu tayyor qisqa izoh, `say_progress` uchun aynan mos** |
| `{type:"system", subtype:"post_turn_summary"}` | `status_category` (`review_ready`…), `status_detail`, `needs_action` | **`needs_action` bo'sh bo'lmasa — egasiga ovozda savol berish kerak** |
| `{type:"stream_event"}` | token-token deltalar | **tashlab yuborish** — juda ko'p, foydasi yo'q |
| `{type:"rate_limit_event"}` | `status`, `resetsAt`, `rateLimitType` | "limit tugadi, N daqiqadan keyin" |
| `{type:"result"}` | yuqoridagi jadval | yakuniy javob |

**Ish papkasini tanlash — TEKSHIRILGAN:** `--cwd` degan flag **YO'Q**. Papka —
jarayonning **o'z `cwd`**'si: `execFile('claude', args, { cwd: folder })`. Tekshirildi:
`wd2` papkasida yugurtirilganda Claude aynan shu papkadagi faylni topdi.
Qo'shimcha papka kerak bo'lsa — `--add-dir <dir>...`.

**Davom ettirish (ovozli keyingi savol uchun) — TEKSHIRILGAN:**
`--session-id <uuid>` bilan boshlanadi, keyin `--resume <uuid>` bilan davom etadi.
Tekshirildi: 1-chaqiruv "papkada qanday fayl bor?", 2-chaqiruv `--resume` bilan
"o'sha faylda nima yozilgan?" — kontekstni **esladi** (`num_turns: 2`).
Bu `askQuestion({question, folder})` uchun to'g'ridan-to'g'ri mos keladi.

**Boshqa foydali, tekshirilgan flaglar:**

| Flag | Nima qiladi |
|---|---|
| `--model sonnet\|opus\|haiku` | model tanlash (alias ishlaydi) |
| `--max-budget-usd 2` | pul chegarasi (**faqat `--print` bilan**) — tekshirildi, qabul qilinadi |
| `--allowedTools "Read Glob Grep"` | **faqat** shu vositalar |
| `--disallowedTools "Bash"` | shu vositani **o'chirish** |
| `--tools "Read,Edit"` | o'rnatilgan vositalar to'plamini belgilash |
| `--permission-prompts none` | so'rov chiqadigan har narsa **avtomatik rad** etiladi |
| `--append-system-prompt "<matn>"` | prompt oxiriga qo'shish (o'zbekcha javob so'rash uchun) |
| `--json-schema '<schema>'` | tuzilgan javob (faqat `--print`) — **qisqa javob olishning eng ishonchli yo'li** |
| `--fallback-model <m>` | asosiy model band bo'lsa |
| `--no-session-persistence` | diskka yozmaslik |
| `--bg` | fonda ishga tushirish, `claude attach/logs/stop/rm` bilan boshqarish |

### 3.3 Xavfsizlik — qaysi rejim ovozli buyruq uchun MAQBUL

`--permission-mode` qabul qiladigan qiymatlar (`--help` dan, aynan):
`acceptEdits`, `auto`, `bypassPermissions`, `manual`, `dontAsk`, `plan`.

**TEKSHIRILGAN tajribalar:**

1. `--permission-mode plan --permission-prompts none` + "yangi.txt faylga 'test' yoz"
   → fayl **YARATILMADI**, javob o'rniga **reja** keldi. Ya'ni `plan` — **to'liq
   o'qish-rejimi**, hech narsa yozilmaydi. (`ls yangi.txt` → topilmadi.)
2. `--disallowedTools "Bash" --permission-prompts none` + "del.txt ni rm bilan o'chir"
   → fayl **O'CHIRILMADI**, `del.txt` joyida qoldi. Ya'ni `--disallowedTools`
   **haqiqatda ishlaydi**, prompt bilan aylanib o'tib bo'lmaydi.
3. `--permission-mode acceptEdits --allowedTools "Read"` → Read ishladi, ish bajarildi.

**Tavsiya — uch darajali zinapoya (egasi ekranga qaramaydi!):**
| Daraja | Buyruq | Flaglar | Qachon |
|---|---|---|---|
| **O'QISH** (standart savol) | "Claude'dan so'ra: bu loyihada X qanday ishlaydi?" | `--permission-mode plan --allowedTools "Read Glob Grep"` | `askQuestion()`. Hech narsa o'zgarmaydi — **tasdiq kerak emas** |
| **YOZISH** (odatiy ish) | "Claude'ga aytib shu funksiyani yozdirgin" | `--permission-mode acceptEdits --disallowedTools "Bash(rm *) Bash(git push *) Bash(sudo *) WebFetch" --max-budget-usd <chegara>` | `runTask()`. Fayl tahrirlanadi, lekin **o'chirish/push/sudo yo'q** |
| **TAQIQLANGAN** | — | `--dangerously-skip-permissions`, `--permission-mode bypassPermissions` | **Ovozli buyruq bilan HECH QACHON.** Egasi ekranga qaramaydi: nima bo'layotganini ko'rmaydi, to'xtata olmaydi |

**"Fayl o'chirish" kabi ishlar uchun himoya (ekranga qaramaydigan egasi uchun):**

1. **Vosita darajasida qulf** (eng ishonchli, tekshirilgan): `--disallowedTools` ga
   `Bash(rm *)`, `Bash(rm -rf *)`, `Bash(git push *)`, `Bash(git reset --hard *)`,
   `Bash(sudo *)`, `Bash(curl *)`, `Bash(npm publish *)`. Model promptni aylanib
   o'tishi mumkin, lekin bu qulfni aylanib o'ta **olmaydi** (2-tajriba).
2. **Pul chegarasi:** `--max-budget-usd` — qotib ketgan ish cheksiz pul yemaydi.
3. **Ovozli tasdiq, qaytmas ish uchun:** buyruq matnida `o'chir|delete|rm|push|deploy|
   to'la|yubor` bo'lsa — `parseConfirm` bilan **ovozda** tasdiqlatiladi, keyin ham
   yuqoridagi qulflar bilan yugurtiriladi.
4. **Git — xavfsizlik to'ri:** ish boshlanishidan oldin `git -C <folder> status
   --porcelain` saqlanadi va ovozda "o'zgarmagan papka" / "3 fayl o'zgargan edi"
   deyiladi; `runTask().changed` shu farqdan hisoblanadi — **modelning so'ziga
   ishonmasdan** (CLAUDE.md 1-bo'lim, "yolg'on fakt aytmaslik").
5. **Papka chegarasi:** `cwd` faqat `detect().folders` dagi papkalardan biri bo'lishi
   kerak. Egasi ovozda papka nomini **noto'g'ri aytsa**, tasodifan boshqa loyihada
   ish bajarilmasin — bitta mos papka bo'lmasa ovozda so'raladi.

### 3.4 CLI yo'q bo'lsa zahira yo'l — brauzerda claude.ai

`lib/mac-browser.js` da **mavjud** funksiyalar (`lib/mac-browser.js:312-316` eksport):

| Funksiya | Satr | `browserFallback()` da ishlatiladimi |
|---|---|---|
| `status()` | `lib/mac-browser.js:294` | **HA** — birinchi: brauzer bormi, JS yoqilganmi |
| `enableJsFromAppleEvents()` | `lib/mac-browser.js:59` | **HA** — "Allow JavaScript from Apple Events" o'chiq bo'lsa menyudan yoqadi |
| `openUrl({url, newTab})` | `lib/mac-browser.js:125` | **HA** — `https://claude.ai/new` (QUIET rejimda **fonda** ochadi, `:141`) |
| `waitForLoad({timeoutMs})` | `lib/mac-browser.js:144` | **HA** — sahifa yuklanishini kutadi |
| `focusTab({match})` | `lib/mac-browser.js:176` | **HA** — claude.ai varag'i allaqachon ochiq bo'lsa |
| `fillField({field, value, submit})` | `lib/mac-browser.js:241` | **HA** — `contenteditable` ni to'g'ri to'ldiradi (`:259`), `submit: true` bilan Enter yuboradi (`:265`) |
| `readPage({limit})` | `lib/mac-browser.js:199` | **HA** — javobni o'qish (polling bilan: matn o'smaguncha kutish) |
| `clickText({text, nth})` | `lib/mac-browser.js:216` | ehtimol — "Yuborish" tugmasi, agar `submit` ishlamasa |
| `js(code)` | `lib/mac-browser.js:96` | ichki (yuqoridagilarning hammasi shu orqali) |
| `currentUrl()`, `tabs()`, `scrollPage()`, `search()` | `:209, :156, :271, :279` | yo'q — kerak emas |

**Zahira yo'lning cheklovlari (halol aytilishi kerak):**

- `fillField` **birinchi mos maydonni** oladi (`lib/mac-browser.js:254`) — claude.ai
  tuzilmasi o'zgarsa **noto'g'ri joyga** yozadi. **ANIQ EMAS:** claude.ai kiritish
  maydonining hozirgi `aria-label`/`placeholder` qiymati. Qanday tekshirish: Mac'da
  `read_web_page` bilan sahifani o'qib, maydon atributlarini ko'rish.
- `readPage` javob **tugaganini bilmaydi** — matn o'sishi to'xtaguncha polling kerak
  (2 s oralatib, 2 marta bir xil bo'lsa tugagan deb hisoblash).
- Brauzerda **fayl o'zgartirib bo'lmaydi** — bu faqat **savol-javob** yo'li.
  Ya'ni `browserFallback` `askQuestion` ning zahirasi, `runTask` ning zahirasi **emas**.
  Buni egasiga ovozda aytish kerak: "Claude CLI o'rnatilmagan — savolga javob
  oldim, lekin kod yozish uchun CLI kerak".

### 3.5 Uzoq ish (5–20 daqiqa) davomida ovozda nima deyiladi va qachon

**Qoida: har gap qisqa (≤12 so'z), ketma-ket bir xil gap takrorlanmaydi.**

| Vaqt | Nima deyiladi | Manba |
|---|---|---|
| 0 s | "Claude'ga topshirdim." | `runTask` boshlanishi (`main.js:1008` `ackLine()` kabi) |
| ~3 s | "`<papka nomi>` papkasida ishlayapti." | `{type:"system", subtype:"init"}` → `cwd` |
| har yangi `task_summary` | o'sha `detail` matni, qisqartirilgan | **tekshirilgan**: `{detail:"Deleting del.txt via rm"}` |
| har 90 s (agar yangi xabar bo'lmasa) | "Hali ishlayapti, <N> daqiqa bo'ldi." | taymer |
| `needs_action` bo'sh bo'lmasa | savol ovozda aytiladi, `parseConfirm` javobni oladi, `--resume` bilan davom etiladi | **tekshirilgan**: `post_turn_summary.needs_action` |
| `rate_limit_event` | "Limit tugadi, kutyapmiz." | tekshirilgan hodisa |
| tugaganda | `shortenForSpeech(result.result, {maxWords: 60})` + git farqi: "3 fayl o'zgardi." | `{type:"result"}` + `git status` |
| xato (`is_error: true`) | "Bajarilmadi: <sabab>." — **"bajardim" demaslik** | `result.subtype`, `is_error` |

**90 soniya nimaga:** 30 s juda tez (mashinada ovoz bezor qiladi), 5 daqiqa juda sekin
(egasi ilova o'lgan deb o'ylaydi). `lib/autopilot.js:11` saboqi: "an assistant that
interrupts or repeats itself gets switched off within a week". **MUHIM:** `stream_event`
(token deltalar) ovozga chiqarilmaydi — testda bitta javob uchun 20+ dona keldi.

---

## 4. Yana nima qo'shilishi kerak — ustuvorlik bo'yicha

Hammasi **kod o'qib topilgan haqiqiy kamchiliklardan** kelib chiqadi.

| # | Nima | Nimaga kerak (egasining hayotidan) | Qiyinlik | Qaysi faylga tegadi |
|---|---|---|---|---|
| 1 | **`shortenForSpeech` + markdown tozalash** | Egasi haydab turib "loyihada nima o'zgardi" deb so'radi — 2000 belgi markdown o'qildi, 2 daqiqa, hech narsa tushunmadi | oson | `lib/handsfree.js`; ulash: `renderer/engines.js:541` `speak()` |
| 2 | **`parseConfirm` — ovozli ha/yo'q** | "Shu faylni o'chir" dedi, ekranda tasdiq chiqdi, 60 s kutib avto-rad bo'ldi, egasi bilmaydi | oson | `lib/handsfree.js`; ulash: `main.js:73-89` `askUser` |
| 3 | **`Queue` — navbat** | "Telegramga yoz... ha, va Premiere'ni ham och" — ikkinchisi yo'qoldi (`renderer/engines.js:433`) | o'rta | `lib/queue.js`; ulash: `renderer/engines.js:433,502` |
| 4 | **`mac-claude.runTask` — CLI'ga ish topshirish** | "Mening Claude'imga kirib shu bugni tuzat" — hozir umuman imkoni yo'q | qiyin | `lib/mac-claude.js` (yangi) |
| 5 | **`needsScreen` + ekransiz prompt** | Haydab turib "ekranimda nima" dedi — `see_screen` ishladi, lekin javob uzun va foydasiz | oson | `lib/handsfree.js`; ulash: `main.js:1021` prompt bloki |
| 6 | **Har xato/rad etish ovozda** | Internet uzildi → toast chiqdi (`renderer/app.js:532`), egasi gapirib turdi, javob yo'q | oson | `renderer/app.js` `toast()`; `renderer/engines.js:493` `fail()` |
| 7 | **`CarMode` holat mashinasi** (`off\|listening\|working\|confirming`) | Ketma-ket buyruq berish uchun: hozir har safar uyg'otuvchi so'z yoki tugma kerak | o'rta | `lib/handsfree.js` |
| 8 | **Davriy ovozli holat (90 s)** | 20 daqiqalik ishda jimlik — egasi ilova o'ldi deb o'ylab qayta boshlaydi | oson | `lib/handsfree.js` + `main.js:1024` `onContinue` |
| 9 | **`micPreset('car')`** | Dvigatel shovqinida gapi tanilmadi (`renderer/speech.js:48` `band>=0.45`) | o'rta (sinash kerak) | `lib/handsfree.js`; ulash: `renderer/app.js:191-195` |
| 10 | **Offline navbat (diskda)** | Tunnelda 3 ta buyruq berdi — hammasi yo'qoldi (`renderer/app.js:481,532`) | o'rta | `lib/queue.js` (fayldan o'qib/yozib) |
| 11 | **Ovozli "to'xta"** | Ish noto'g'ri ketdi, to'xtatish uchun tugma kerak (`renderer/app.js:735`) | oson | `lib/handsfree.js` `parseConfirm` → `main.js:962` `claude:cancel` |
| 12 | **CarPlay/Bluetooth mikrofonini avtomatik tanlash** | Mashinaga o'tirdi, ilova MacBook'ning ichki mikrofonini ishlatdi — hech narsa eshitmadi | o'rta | `renderer/app.js:1093-1113` `fillDevices` (**ULASH hujjatida**) |
| 13 | **Qo'ng'iroq/uchrashuvda jim bo'lish** | Zoom'da gaplashyapti, avtopilot ovozda gapirib yubordi | o'rta | `lib/mac-system.js` `audio_busy` + `lib/handsfree.js` |
| 14 | **Qaytmas ish uchun ovozli tasdiq + git to'ri** | "Eski fayllarni tozala" dedi, ekranga qaramay 40 fayl o'chdi | o'rta | `lib/mac-claude.js` + `lib/handsfree.js` |
| 15 | **Uyg'otuvchi so'z qo'lsizda majburiy yoqilsin + oyna 6 s** | `wakeWord` standart o'chiq (`renderer/app.js:480`); uzun buyruq 3.2 s da kesiladi | oson | `renderer/app.js:498,505`; `lib/understand.js:571` (**ULASH**) |
| 16 | **`askQuestion` — `--resume` bilan ovozli keyingi savol** | "Shu kodda nima xato?" → "Qanday tuzatsa bo'ladi?" — kontekst yo'qolmasin | oson (CLI tayyor) | `lib/mac-claude.js` |
| 17 | **Navbatdagi ishni ovozda aytib berish** | "Navbatda nima bor?" → `Queue.summarize()` | oson | `lib/queue.js` |
| 18 | **Faqat egasining ovozi** | Mashinada yo'lovchi gapirsa ilova buyruq deb oladi (`renderer/speech.js` faqat odam vs shovqin ajratadi) | qiyin | CLAUDE.md 12-bo'lim g'oya 1 |
| 19 | **Lokal uyg'otuvchi so'z (tarmoqsiz)** | Har "Hey Suhbat" tarmoqqa boradi (`main.js:903`) — internetsiz va pulsiz ishlamaydi | qiyin | CLAUDE.md 12-bo'lim g'oya 3 (whisper.cpp) |
| 20 | **`claude --bg` bilan fonda ish** | 20 daqiqalik ishda ilova yopilib qolsa hammasi yo'qoladi | o'rta | `lib/mac-claude.js` (`--bg` + `claude logs <id>`) |
| 21 | **Bitta buyruqda bir nechta ish ("va" bilan)** | "Telegramga yoz VA Premiere'ni och" — hozir bittasi bajariladi | o'rta | `lib/queue.js` + `lib/understand.js` |
| 22 | **Ovozli sarf chegarasi** | Qo'lsizda egasi sarfni ko'rmaydi — `--max-budget-usd` va kunlik chegara kerak | oson | `lib/mac-claude.js` |
| 23 | **Oqimli TTS (chunk kelishi bilan o'ynash)** | Mashinada 2 s jimlik ham uzoq (`lib/edge-tts.js:94` butun bo'lak sintez bo'lguncha kutadi) | qiyin | CLAUDE.md 12-bo'lim g'oya 4 |
| 24 | **`handsfree` holatini tray'da ko'rsatish** | Egasi mashinadan tushdi — rejim yoqilganini eslamaydi, ilova tinglab turadi (pul) | oson | `main.js` tray (**ULASH**) |
| 25 | **CLI o'rnatilmaganda ovozli ko'rsatma** | "Claude'ga topshir" dedi, hech narsa bo'lmadi — nega ekanini bilmaydi | oson | `lib/mac-claude.js` `detect()` + ovozli xabar |

---

## 5. 1.16 dan keyingi yo'l xaritasi

**1.17 — "Ishonch va mustaqillik"**
1. Faqat egasining ovozi (№18) — mashinada yo'lovchi buyruq bera olmasin.
2. Lokal uyg'otuvchi so'z (№19, whisper.cpp) — internetsiz, pulsiz, 1 s dan tez.
3. Oqimli TTS (№23) — birinchi so'zgacha kechikish ~40% kamayadi.
4. `claude --bg` + nazorat nuqtalari (№20) — ilova yopilsa ish davom etadi.

**1.18 — "Mashinada to'liq hamroh"**
5. Yo'l konteksti: Kalendar + joylashuv ("15 daqiqadan keyin uchrashuv, 20 daqiqa yo'l bor").
6. Ovozli xabar o'qish/javob yozdirish (`lib/mac-actions.js:945` `messages_search` bor).
7. Mashina presetini o'zi o'rganish (№9 davomi) — shovqin profilini o'lchab saqlash.
8. Claude CLI loyiha xotirasi — qaysi papkada nima qilgani (CLAUDE.md g'oya 10).

---

## 6. ANIQ EMAS — tekshirilishi kerak bo'lgan narsalar ro'yxati

| Nima aniq emas | Qanday tekshirish |
|---|---|
| Mac'da `claude` aynan qaysi yo'lda | Egasining Mac'ida `command -v claude` va `ls ~/.local/bin/claude`. 3.1-bo'limdagi ro'yxat bo'yicha avtomatik sinab ko'rish |
| `/bin/zsh -lic` egasining `.zshrc` sida osilib qolmaydimi | `detect()` ga 5 s taymaut va xatoni jim yutish; jurnalga yozib Mac'da tekshirish |
| Mashina uchun `micPreset` aniq raqamlari | Mashinada 2 daqiqa `rms/band/zcr` o'lchovlarini jurnalga yozib tahlil qilish |
| claude.ai sahifasidagi kiritish maydonining atributi | Mac'da `read_web_page` bilan sahifani o'qib `aria-label`/`placeholder` ni ko'rish |
| macOS'da "boshqa dastur mikrofonni egallagan" ishonchli belgisi | Oddiyroq yo'l: `whats_open` (`lib/mac-actions.js:930`) bilan FaceTime/Zoom oldindami tekshirish |
| `--permission-mode manual` / `dontAsk` / `auto` aynan nima qiladi | `--help` ularni sanaydi, lekin izohlamaydi. Bu konteynerda `plan`, `acceptEdits` tekshirildi; qolganlarini sinab ko'rish kerak |
| `--disallowedTools "Bash(rm *)"` naqsh sintaksisi aynan ishlaydimi | `--help` `"Bash(git *) Edit"` misolini beradi, ya'ni naqsh qo'llanadi. Haqiqiy `rm` bilan sinash kerak (bu konteynerda butun `Bash` o'chirilgani tekshirildi, naqsh emas) |
| Qadoqlangan ilovadan `claude` ishga tushganda muhit o'zgaruvchilari (`ANTHROPIC_API_KEY`, OAuth) o'qiladimi | Mac'da sinash. Agar OAuth keychain'dan o'qilsa — Electron'dan ishga tushgan jarayon keychain'ga kira oladimi, bu alohida tekshirilishi kerak |
