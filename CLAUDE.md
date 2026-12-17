# AI Suhbat — to‘liq qo‘llanma (1.13)

Abdulloh G‘afurovning shaxsiy ovozli AI hamrohi va Mac uchun “Jarvis”i. Electron ilova, macOS,
`.pkg` orqali o‘rnatiladi. Bu hujjat kod bilan ishlaydigan har kim (shu jumladan Claude Code)
uchun: nima bor, qayerda, nega shunday qilingan, nimani buzmaslik kerak va keyin nima qilsa bo‘ladi.

---

## 1. Buzilmas qoidalar

Bular egasining talablari. Har qanday o‘zgarish shularga mos bo‘lishi shart.

1. **Hech qachon terminal talab qilinmaydi.** O‘rnatish, yangilash, ruxsat, tuzatish — hammasi
   dastur ichidan yoki `.pkg` orqali, 1–3 bosishda.
2. **Xotira va API kalitlar faqat shu Mac’da.** Hech narsa bulutga ketmaydi (API chaqiruvlaridan
   tashqari). `~/Library/Application Support/AI Suhbat/` — hamma narsa shu yerda.
3. **Eksport sifati pasaymaydi.** Montaj ishlarida sifatni tushiradigan hech qanday “tezlik” yo‘q.
4. **`tccutil` taqiqlangan.** U butun tizim ruxsatini o‘chiradi; buning o‘rniga ilova o‘zi
   `CGRequestScreenCaptureAccess` / System Settings panelini ochadi.
5. **`node_modules` asar ichida qoladi.** 1.9.1/1.9.2 shu sababli ishga tushmagan. Har qadoqdan
   oldin `build/verify_asar.py` yuguriladi.
6. **Javob — faqat natija.** Kirish so‘zi yo‘q (“Albatta”, “Mayli”), jarayonni aytib berish yo‘q,
   “yana nimadir kerakmi?” yo‘q. 1–2 jumla, fakt.
7. **So‘ramaydi.** `jarvisAutonomy = 'full'`: aytilgan ishni oxirigacha qiladi. Faqat bir holatda
   so‘raydi — bir nechta fayl/odam/chat rostdan mos kelsa. Pul bilan bog‘liq ishda summani bir
   marta tasdiqlatadi.
8. **AI birinchi gapirmaydi.** Suhbatni foydalanuvchi boshlaydi.
9. **Dastur o‘zidan ovoz chiqarmaydi.** Chime yo‘q, bildirishnomalar `silent: true`.
10. Yetkazish: `~/Desktop/AI-Suhbat-<versiya>.pkg` + `ai-suhbat-manba-<versiya>.zip`; eskisi
    `~/Desktop/_eski-qadoqlar/` ga ko‘chadi.
11. **Har yig‘ilgan `.pkg` suhbatga tashlanadi.** Egasi so‘rab o‘tirmaydi: `release.sh`
    tugagach qadoq fayli to‘g‘ridan-to‘g‘ri suhbatga yuboriladi (yo‘l aytib qo‘yish emas —
    faylning o‘zi). Saytdagi havola va ilovaning o‘z yangilanishi bundan mustasno emas,
    ularning ustiga qo‘shimcha.

---

## 2. Arxitektura

```
Electron
├── main.js (1071)        asosiy jarayon: IPC, agent sikli, Jarvis, avtopilot, tray, hotkey
├── preload.js (88)       window.hamdard.* — renderer uchun xavfsiz ko‘prik
├── renderer/
│   ├── index.html        bitta oyna: asosiy ekran + 4 panel (Sozlamalar, Xotira, Tarix, Kompyuterim)
│   ├── app.js (1193)     UI, sessiya hayot sikli, Mic/Player, sozlamalar, panellar
│   ├── engines.js (539)  LiveSession (Gemini Live/hybrid), BackupSession (claude-voice/text, backup)
│   ├── speech.js (106)   SpeechGate — odam ovozi vs shovqin
│   ├── pcm-worklet.js    mikrofon → 16-bit PCM + rms/band/zcr o‘lchovlari (~100 ms)
│   └── style.css         dizayn tizimi (4 shkala: bo‘sh joy, radius, shrift, rang)
└── lib/
    ├── gemini.js (388)   Gemini REST: transkripsiya, matn, TTS preview, system prompt, xato izohi
    ├── claude.js (439)   Claude Messages API: chatTurn, chatAgent (tool sikli), caching, fallback
    ├── edge-tts.js       Microsoft Edge TTS (uz-UZ Sardor/Madina), yopishqoq manba tanlash
    ├── mac-tts.js        macOS `say` zaxira ovozi (turkcha Yelda o‘zbek matni uchun)
    ├── memory.js         uzoq muddatli xotira modeli (facts, people, followUps, journal)
    ├── sessions.js       suhbat transkriptlari (sessions/*.json)
    ├── store.js          settings.json + memory.json, migratsiyalar
    ├── dates.js          mahalliy sana (UTC emas!) — dayKey/dayKeyOf/daysAgoKey
    ├── toolstats.js      vosita IJROSI statistikasi: 7 kunlik ok/fail hisobi (1.39.0)
    ├── log.js            ai-suhbat.log (aylanma)
    ├── autopilot.js      o‘zi ishlaydigan rejim: ertalab/kuzatuv/kechqurun
    ├── mac-index.js      Mac’ni o‘rganish: fayl/loyiha/dastur indeksi, resolveApp()
    ├── webapps.js     66 VEB-XIZMAT jadvali: Mac'da dasturi yo'q, brauzerdagi varaq (1.21.0)
    ├── mac-extra.js    1.21.0: skanerdan chiqqan 24 yetishmagan vosita (fayl/tizim/ekran/kalendar)
    ├── mac-file.js     1.23.0: PDF (PDFKit), rasm (sips), audio/video (avconvert+AVFoundation),
    │                     ekran vaqti — hammasi macOS'ning O'Z vositalari, o'rnatishsiz
    ├── mac-sys2.js     1.24.0: kirish-qulaylik (SIP — faqat bo'lim ochadi), fayl tartibi
    │                     (chflags/chmod/ln/mdfind), yiqilish hisobotlari, iCloud, rang olish
    ├── mac-sound.js    1.25.0: ovoz ROSTDAN karnaydan chiqdimi — chalib, AYNI PAYTDA
    │                     mikrofondan yozib dB farqini o'lchaydi (karnay→havo→mikrofon)
    ├── mac-sys3.js     1.25.0: fayl amallari (hajm, egasi, papka farqi, bo'laklash,
    │                     qayta nomlash), savatdan qaytarish, matn statistikasi,
    │                     bildirishnoma, dunyo vaqti, tartib hisoboti
    ├── eleven-tts.js   1.25.0: EGASINING KLONLANGAN OVOZI (ElevenLabs) — haqiqiy odam
    │                     ovozi; oylik limit tugasa ilova o'zi Edge/Mac ovoziga qaytadi
    ├── understand.js     TUSHUNUVCHI QATLAM: gapni agentdan OLDIN vazifaga aylantiradi (bo‘lim 6.7)
    ├── organ.js          O‘RGANISH QATLAMI: bilmagan ishni internetdan o‘rganib xotiraga yozadi (1.17.0)
    ├── chain.js       KETMA-KET VAZIFA: bitta gapdagi bir nechta ishni qadamga bo‘ladi (1.20.0)
    ├── delegate.js    BOSHQA AI CHATIGA TOPSHIRIQ: brauzerdagi Claude/ChatGPT/Gemini (1.20.0)
    ├── mac-system.js     qurilma: holat, ovoz, qulf, oyna joylash, Shortcuts, buferxona tarixi,
    │                     tizim kalitlari (Wi-Fi/Bluetooth/DND/caffeinate), quvvat, arxiv/nusxa (1.19.0)
    ├── mac-comm.js       XABAR VA POCHTA: message_send (iMessage/SMS), mail_search, mail_send (1.19.0)
    ├── mac-media.js      musiqa/video: media_control, now_playing, media tugmasi (1.19.0)
    ├── mac-actions.js    193 ta vosita (TOOLS), sandbox (assertWritable/Readable), execute()
    ├── mac-ui.js         ekran: skrinshot, accessibility daraxti, click/type/keys/menu,
    │                     drag, wait_for, menu_list, window_control (1.19.0)
    ├── mac-ocr.js        macOS Vision OCR (JXA orqali, o‘rnatishsiz)
    ├── mac-browser.js    Chrome VA Safari lug‘ati: open/read/click/fill/search (Safari — 1.19.0)
    ├── mac-adobe.js      Premiere/AE ko‘prik paneli protokoli, auto-ochish
    ├── adobe-recipes.js  sinalgan ExtendScript: razor (QE DOM), kliplar, inspect
    └── permissions.js    TCC tekshiruvlari (Accessibility, Screen Recording, Automation), imzo
├── test/                 45 ta test fayli (bo‘lim 10)
└── build/                release.sh, mkpkg-update.py, verify_asar.py … (bo‘lim 9)
```

Bitta tashqi bog‘liqlik: `msedge-tts` (u `ws` ni olib keladi). Qolgani Node/Electron ichida.

### Ma’lumotlar Mac’da

`~/Library/Application Support/AI Suhbat/`
- `settings.json` — barcha sozlamalar (kalitlar ham shu yerda, shifrlanmagan — faqat shu Mac)
- `memory.json` — xotira
- `sessions/<id>.json` — har suhbat transkripti
- `mac-index.json` — kompyuter indeksi
- `ai-suhbat.log` — diagnostika (Sozlamalar → “Jurnal (log)”)
- `imzo.keychain-db` — o‘z-o‘zidan imzolangan sertifikat (bo‘lim 9)

Ilova: `/Applications/AI Suhbat.app`, bundle id `uz.abdulloh.aisuhbat`. Yangilanish faqat
`Contents/Resources/app.asar` ni almashtiradi — Electron qobig‘i birinchi to‘liq o‘rnatishdan qolgan.

---

## 3. Dvigatellar (rejimlar)

| engine | Quloq | Miya | Og‘iz | Izoh |
|---|---|---|---|---|
| `claude-voice` (standart) | Gemini transkripsiya | Claude (agent sikli) | Edge → Mac | Ikkala kalit kerak. Jarvis to‘liq ishlaydi |
| `claude-text` | — (yozma) | Claude | Edge → Mac | Faqat Claude kaliti. Gemini’siz ishlaydi |
| `live` | Gemini Live (WebSocket) | Gemini Live | Gemini ovozi | Eng tez; tool calling bor |
| `hybrid` | Gemini Live | Gemini Live (matn) | Edge o‘zbek ovozi | Live eshitadi, Sardor gapiradi |
| `backup` | Gemini (audio) | Gemini | Edge → Mac | Live limitisiz, bir martalik so‘rovlar |

Claude eshita olmaydi (Messages API audio qabul qilmaydi) — shuning uchun ovozli Claude rejimida
quloq Gemini. `store.migrate()` eski `openai-*` rejimlarini shu beshtaga xaritalaydi.

**Ovoz manbasi** (`ttsProvider`): `auto` — klon ovoz (sozlangan bo‘lsa) → Edge → Gemini → Mac;
`eleven` — EGASINING KLONLANGAN OVOZI (1.25.0, `lib/eleven-tts.js`): ElevenLabs’da klonlangan
haqiqiy odam ovozi, kalit va `voice_id` Sozlamalar › Ovoz › “Mening ovozim” da, faqat shu
Mac’da. **Oylik limit tugasa** (`why: 'quota'`) ilova JIM QOLMAYDI — zanjir o‘zi Edge/Mac’ga
tushadi va sababi ekranda ko‘rsatiladi. Qolgani: `auto` — Edge, ishlamasa Mac; qaysi biri ishlagani eslab
qolinadi va avval o‘sha sinaladi (10 daqiqada qayta tekshiriladi). Edge timeout 9 s.
Javob bo‘laklarga bo‘linib (`speakChunks`, 140/320 belgi) birinchi bo‘lak o‘qilayotganda keyingisi
sintez qilinadi.

**Modellar** (`settings.json`): `liveModel: gemini-3.1-flash-live-preview`,
`liveModelFallback: gemini-2.5-flash-native-audio-preview-12-2025`, `textModel: gemini-3.8-flash`,
`liteModel: gemini-3.5-flash-lite` (transkripsiya), `claudeModel: claude-sonnet-5-5`
(variantlar: opus-5-5, haiku-5-5). Gemini’da model topilmasa (404) `TEXT_FALLBACKS`/`LITE_FALLBACKS`
ro‘yxati bo‘yicha keyingisi sinaladi.

---

## 4. Ovoz aniqlash (SpeechGate)

`renderer/pcm-worklet.js` har ~100 ms kadr uchun yuboradi: `rms` (balandlik), `band`
(energiyaning 250–3500 Hz ulushi, bir qutbli HP+LP), `zcr` (sekundiga nol kesishishlar,
band-pass qilingan signalda — 16 va 48 kHz da bir xil ma’noda), `ms` (kadrning haqiqiy uzunligi,
16 kHz da 104 ms).

`renderer/speech.js` → `SpeechGate.push(frame, ms)`:
- `looksVoiced`: `rms > thresh()` **va** `band ≥ 0.35` **va** `220 ≤ zcr ≤ 7000`
- `thresh()` = `max(minLoud*sens, noise*max(1.8, noiseMult*sens))`; standart `minLoud 0.008`,
  `noiseMult 2.4` (1.16.2 gacha `0.012`/`3`/`band ≥ 0.45` edi — egasi “baqirishga to‘g‘ri
  kelyapti” dedi, chegara pasaytirildi)
- **o‘z-o‘zini sozlash (1.16.2):** shakli ovozga o‘xshagan, lekin chegaradan sal past (≥ 35 %)
  kadrlar ketma-ket 8 ta kelsa — `sens *= 0.75` (0.3 gacha); ketma-ket 3 ta juda qisqa
  (≤ 250 ms) bo‘lak kelsa — `sens *= 1.4` (1 dan oshmaydi). O‘zgarganini `onSens` bilan
  aytadi (`app.js` jurnalga yozadi va bir marta toast ko‘rsatadi). `strict` rejimda o‘chiq.
- shovqin tagi faqat ovoz bo‘lmagan kadrlardan o‘rganiladi: tez tushadi (0.8/0.2), sekin ko‘tariladi (0.97/0.03)
- boshlanish: 2 ketma-ket ovozli kadr; tugash: 800 ms jimlik; maksimum 45 s
- 45 s to‘xtamasdan “ovozga o‘xshash” tovush (ventilyator, trafik) — xona darajasi sifatida
  o‘rganiladi, keyin u gate’ni ocha olmaydi; undan 3 barobar baland ovoz ochadi

Ishlatilishi: `app.js` `Mic` klassi gate’ni chaqiradi, har kadr `{pcm, speaking, started, ended,
voiced}` bilan dvigatelga boradi. `LiveSession.sendAudio(pcm, speaking)` — ovoz bo‘lmasa o‘sha
uzunlikda nol bufer yuboradi (server VAD xonani eshitmaydi); **hali ulanmagan bo‘lsa kadr
tashlanmaydi, `preRoll` da kutadi** (1.16.4, pastda); **jim kadr ham darhol ketmaydi —
`look` navbatida 800 ms kutadi** (1.16.5, pastda). `BackupSession.onChunk` — faqat
`speaking` paytida yozadi (1 s zaxira kadr bilan), 400 ms dan qisqa yozuvni tashlaydi.

**Gapning boshi (1.16.5).** `LiveSession.look` — oxirgi 8 kadr (800 ms) jim ovoz navbati.
Jim kadr serverga darhol jimlik bo‘lib ketmaydi: navbatda kutadi, navbat to‘lsa eng eskisi
jimlik bo‘lib chiqadi. Gate ochilsa esa butun navbat ASL OVOZ bo‘lib, tartibi bilan
yuboriladi — ya’ni gate ochilgunicha o‘tgan 200–800 ms (gapning birinchi so‘zi) yo‘qolmaydi.
Har kadr serverga baribir bir marta ketadi, faqat kech.

**Majburiy ochilish (1.16.5).** `SpeechGate` da 6 kadr ketma-ket “sal yetmadi” kelsa
(shakli ovoz, xonadan 1.3× baland, lekin chegaradan past) — sezgirlik pasaytiriladi VA
gate o‘sha yerda ochiladi. Avval faqat sezgirlik pasayardi, o‘sha gapning o‘zi esa o‘tib
ketardi. `allowSoft: false` (qattiq/mashina) rejimida yo‘q.

**Kirish darajasini tenglashtirish (1.16.7).** `minLoud` — MUTLAQ qiymat, ya’ni qaror
mikrofon qanday daraja bergani bilan belgilanadi: bir Mac’da egasining oddiy gapi 0.05,
boshqasida (uzoq mikrofon, macOS kirish darajasi past, USB quloqchin) 0.004 bo‘ladi —
shuning uchun chegarani pasaytirish “baqirishga to‘g‘ri kelyapti”ni butunlay yopmadi.
Endi avval DARAJA tenglashtiriladi: `renderer/speech.js` → `InputLevel` har kadrda
cho‘qqini kuzatadi (20 s yarim-yemirilish) va koeffitsiyentni `0.08 / cho‘qqi` ga
(ko‘pi bilan 12×, 1 dan kichik bo‘lmaydi) sekin olib boradi — ko‘tarilish 0.25,
tushish 0.05, shuning uchun bir baland tovush darajani darhol yopmaydi. `amplify(buf, k)`
o‘sha koeffitsiyentni PCM kadrga qo‘llaydi va cho‘qqini 0.95 da to‘xtatadi (buzilmaydi).
`app.js` `Mic` kadrni gate’ga ham, dvigatelga ham TENGLASHGAN darajada beradi
(`rms = d.rms * k`, `pcm = amplify(d.pcm, k)`), xom qiymat esa `rawRms`/`gain` bo‘lib
o‘tadi — mikrofon sinovi hukmini aynan xom daraja asosida aytadi va topilgan
koeffitsiyentni ko‘rsatadi. `band`/`zcr` nisbat bo‘lgani uchun shakl sharti o‘zgarmaydi.
Mutlaq jimlikda koeffitsiyent 12× ga chiqadi, lekin kuchaytirilgan xona shovqini ham
chegaradan past qoladi (o‘lchandi: 0.0036), ya’ni gate o‘zidan ochilmaydi. Qattiq va
mashina rejimida o‘chiq (`soft: false` / `autoSens: false`). Mikrofon qayta ochilganda
(`recalibrate()` — mute’dan chiqish) daraja ham, iliqlanish ham qaytadan boshlanadi.
Shu bilan birga `sensitive` va `normal` da brauzerning `noiseSuppression`i O‘CHIRILDI:
u past va uzoqdan kelgan ovozni shovqin deb yeb qo‘yardi.

**Tez (ulangan) nutq (1.16.8).** Egasi: “dona-dona gapirsam tushunyapti, tez gapirsam
yo‘q”. Ikki sabab, ikkalasi ham gate’da. (a) Gap O‘RTASIDA yopilish: tez gapirilganda
portlovchi undoshlar ([t], [k], [p]) va qisqargan unlilar chegaradan past kadr beradi —
800 ms hangover ichida ham gate yopilib, gap ikkiga bo‘linardi va serverga jimlik ketardi.
Endi gap BOSHLANGANDAN keyin shart yumshaydi: shakli ovoz bo‘lib, xonadan 1.2 barobar
baland kadr ham GAP deb hisoblanadi (`holding`) — shakli ovoz bo‘lmagan tovush esa
cho‘zmaydi, ya’ni 800 ms jimlikdan keyin baribir yopiladi. (b) Ochilish kechikishi:
“sal yetmadi” hisobi 600 ms (6 kadr) yig‘ilguncha tez aytilgan “Telegramni och” tugab
bo‘lardi — endi 300 ms (`nearOpen = 3`). Qattiq/mashina rejimida (allowSoft o‘chiq)
eski 600 ms qoladi: u yerda past ovoz ko‘pincha radio yoki yondagi odam. Live’dagi
zaxira navbat ham 800 ms → **1.2 s** (`LOOK_MAX = 12`): tez gapirilganda gate kechroq
ochiladi, demak saqlanishi kerak bo‘lgan bosh qism uzunroq.

**TO‘LIQ ESHITISH — gate modelni to‘smaydi (1.17.0).** Egasi uchinchi marta “eshitishi
qiyin bo‘lib ketgan, oldingiday emas” dedi — ya’ni chegarani yana sozlash yetarli emas.
Sabab tuzilmada: `SpeechGate` BIR vaqtda ikki ish qilardi — (a) qachon yozib olish
kerakligini aytardi va (b) Gemini Live’ga ketadigan ovozni FILTRLARDI. Gate yanglishsa
(past ovoz, tez nutq, uzoq mikrofon) model gapni umuman ESHITMASDI: unga jimlik ketardi.
Endi `live`/`hybrid` da gate modelga aloqasi yo‘q: `LiveSession.openEar` — har kadr ASL
ovoz bo‘lib serverga boradi, Google’ning o‘z VAD’i qaror qiladi (u shu ish uchun
o‘qitilgan, bizning uch o‘lchovli heuristikadan yaxshiroq). Jim kadr ham ketadi, faqat
ilovaning O‘ZI gapirayotganda yuborilmaydi (aks-sado modelga kirmaydi). Gate o‘chmadi —
u hamon ekranda “eshityapti” holatini ko‘rsatadi, zaxira dvigatelda yozuvni kesadi va
`watchDeaf` uchun o‘lchov beradi; lekin u endi QULOQNI YOPA OLMAYDI. Qattiq (`strict`)
va mashina rejimida `openEar` O‘CHIQ: u yerda egasi ataylab “faqat yaqin, baland ovoz”
degan, shovqinli mashinada hamma kadrni yuborish modelni chalg‘itadi. Bir xavf qoldi:
kuchaytirilgan xona shovqini Google VAD’ini qo‘zg‘atishi mumkin — shuning uchun
`AutoGain.frame` rms 0.004 dan past kadrda koeffitsiyentni KO‘TARMAYDI (jimlikni
12× kuchaytirib shovqinni “gap” qilib qo‘ymaydi).

**Iliqlanish (1.16.4):** mikrofon ochilgandan keyingi ilk 15 kadr (~1.5 s) da chegara 0.6 ga
ko‘paytiriladi — brauzerning `noiseSuppression`/`autoGainControl`i shu vaqtda sozlanib ovozni
bo‘g‘adi va egasining BIRINCHI gapi chegaradan o‘tmasdi. `warmUp()` mikrofon qayta yoqilganda
(mute’dan chiqish, qurilma almashish) qaytadan boshlaydi; `autoSens: false` (qattiq rejim) da yo‘q.

**Modelga ketadigan ovoz kuchaytiriladi (1.16.2).** Gemini past yozilgan gapni yomon tushunadi
(uzoqdagi mikrofon → to‘qima transkripsiya, “わかんなかった” ko‘rilgan). `renderer/engines.js`:
`boostPcm16(chunks)` — butun yozuvni bitta koeffitsiyent bilan ko‘taradi: `min(0.13/rms,
0.95/peak, 10)`, ya’ni balandlik nishonga chiqadi-yu cho‘qqi 0.95 dan oshmaydi (buzilmaydi);
baland yozuv o‘zgarmaydi (koeffitsiyent 1 dan kichik bo‘lmaydi — shovqin kuchaytirilmaydi).
Live uchun `AutoGain.frame()` — o‘sha hisob, lekin oqimda: sekin ko‘tariladi (0.2), tez tushadi
(0.5), jimlikda tiklanadi. Live VAD ham sozlandi: `prefixPaddingMs 60 → 300` (gapning boshi
kesilmaydi), `startOfSpeechSensitivity: HIGH`, `endOfSpeechSensitivity: LOW`; server bu
maydonlarni tanimasa — bir marta ularsiz qayta ulanadi (`noVadTune`).

Sozlamalardagi “Mikrofonni sinash” 10 soniyadan keyin **hukm** aytadi (1.16.2): eng baland
ovoz foizi, modelga qancha kuchaytirilishi, ovoz “gap” deb tanilmagani; 5 % dan past bo‘lsa
sezgirlikni o‘zi “sezgir” ga o‘tkazib saqlaydi, deyarli jim bo‘lsa macOS kirish darajasini
tekshirishni aytadi.

Chegara: bu **odam ovozi vs shovqin**. Egasini boshqa odamdan ajratmaydi (bo‘lim 12, g‘oya 1).

Sinov: `test/speech.test.js` — haqiqiy worklet kodi sintetik signallar bilan (ovoz 85/120/220 Hz,
oq shovqin, shivir, 50 Hz g‘ing‘illash, shovqin ustidagi ovoz) 16 va 48 kHz da.

---

## 5. Xotira

`memory.json`:
```json
{ "facts": [{id,text,date}], "people": [{id,name,relation,notes}],
  "followUps": [{id,text,date,done}], "journal": [{date,text}],
  "stats": { "sessions", "lastSeen", "firstSeen", "addressForm" } }
```
Suhbat tugaganda `memory:learn` → `gemini.extractMemory` (yoki Claude, `textProvider`) faktlarni
ajratadi, jurnalga bir qator yozadi, sessiyani `sessions/` ga saqlaydi, yakun kartasini ko‘rsatadi.
Tarix panelidan istalgan suhbatni qayta o‘rgatish (`sessions:relearn`), eksport (.txt), o‘chirish.
Xotirani eksport/import (.json). Sana har doim `lib/dates.js` orqali — `toISOString().slice(0,10)`
UTC beradi, egasi UTC+5 (tunda kecha sanasiga tushib ketardi).

---

## 6. Jarvis — kompyuterni boshqarish

### 6.1 Agent sikli
`claude:turn` (main.js) → `claude.chatAgent({ tools: macActions.TOOLS, maxRounds: 40,
budgetMs: 420000, onTool: runTool })`. System prompt = `gemini.buildSystemPrompt()` +
`jarvisPromptBlock(s)`. Prompt va oxirgi tool ta’rifi `cache_control: ephemeral` bilan
(`NO_CACHE` fallback). Budjet tugasa javob qayerga yetganini aytadi (“Bajardim” taqiqlangan).

Live dvigatel ham xuddi shu tool ro‘yxatini oladi (`gemini:liveSystemPrompt`, function calling),
`jarvis:runTool` orqali bajaradi.

### 6.7 Tushunuvchi qatlam va qotishdan himoya (1.13)
**Nega:** “claude code bo‘limiga kirib ai control chatiga kirib ber” → eski agent Telegram’dan “claude code”
qidirib, “tugma bosyapti…” da qotib qolgan. Endi:
- `lib/understand.js` — ikki bosqich. (1) LOKAL: nutq tuzatishlari (`STT_FIXES`: “premyer”→Premiere Pro),
  joy zanjiri (`parsePlaces`: “A bo‘limi › B chati”), ma’lum joylar (`SURFACES`: Claude Code = Claude ilovasi ›
  Code tabi), o‘rnatilgan dastur nomlari (o‘zbekcha qo‘shimchasiz), “chat so‘zi ≠ Telegram” eslatmasi.
  (2) AI: Gemini lite, JSON-sxema (enumlar), `thinkingLevel: minimal` (~1 s); 429/taymautda Claude haiku,
  u ham bo‘lmasa faqat lokal. Natija `[TUSHUNILGAN BUYRUQ …]` bloki bo‘lib foydalanuvchi xabariga qo‘shiladi
  (Maqsad, Joy, Reja, EMAS). Salomlashuv/oddiy suhbatda blok bo‘sh — agent chalg‘itilmaydi.
- **Shaxsiy lug‘at** `memory.lexicon` (≤80): foydalanuvchi tuzatsa (“yo‘q, premyer emas, …”) avtomatik
  yoziladi (`addLexicon`), keyingi transkripsiya `vocabHint` bilan, promptda “U SHUNDAY ATAYDI”; sync
  `mergeImport` (yangi sana yutadi). `remember_phrase` vositasi ham yozadi.
- **Qotishdan himoya** (`lib/claude.js`): `LoopGuard` — bir xil qadam 2 marta xato bersa/3 marta bir xil natija
  bersa 3-si bajarilmaydi (“BOSHQA yo‘l”), 6 ketma-ket xato = ogohlantirish, 10 = to‘xtatish; har vosita
  taymauti 90 s (adobe_/premiere_ 20 daq); `shouldStop` + `claude:cancel` IPC + “■ To‘xtat” tugmasi + Esc.
  Tool_use har doim tool_result bilan juftlanadi (API 400 bermasligi uchun).
- **Baholash** (tarmoq kerak, odatiy testga kirmaydi): `node test/eval/run.js --out x.json`
  (proksi muhitini o‘zi qo‘yadi — 1.19.1; kalit konteynerda proksidan keladi)
  — `test/eval/corpus.js` da 153 o‘zbekcha buyruq (shovqinli STT, shevalar, tuzatishlar, kontekst, 1.19.0 vositalari);
  kind/dastur/joy/harakat/savol bo‘yicha ball. Gemini bepul limiti 15 so‘rov/daq/model — sekin yuguradi.
  Promptni o‘zgartirsang shuni qayta yugur.

### 6.9 Odamni tushunish: 700+ ibora, tizimni o‘rganish, tugatguncha ishlash (1.13.4)
- **`lib/intents.js`** — niyat lug‘ati: 2291 niyat × 7979 ibora + STT-shovqin fold-qidiruvi (1.45.0) (buyruq, shikoyat “ovoz past”, “mac qizib
  ketdi”, “ko‘zim og‘riyapti”, kesik “keyingisi”, rus/ingliz aralash, KIRILL yozuv — `norm()` lotinga o‘giradi).
  `detectIntents(text)` → [{id, tool, hint, risk}] eng uzun mos kelgan ibora ustun; `extractParams` foiz,
  davomiylik, soat, email, sayt, fayl nomini ajratadi. `risk:'tasdiq'` (o‘chirish, yuborish, qayta ishga
  tushirish) — ijrochiga “avval tasdiqla” ishorasi. Yangi ibora qo‘shsang: `PHRASES[id]` ga `[regex, misol]`
  yoz — `test/intents.test.js` har misolning o‘z niyatiga tushishini (top-3 100%, top-1 ≥ 88%) tekshiradi.
- **`lib/sysvocab.js`** — tizimni o‘rganish: o‘rnatilgan dasturlardan turkumlar (brauzer, xabarlashuv,
  montaj, kod muharriri…), so‘zlashuv nomlari (“xrom”, “vatsap”, “kapkat”, “viskod”, “premyer”) → shu
  Mac’dagi AYNAN dastur, shaxsiy lug‘at (`memory.lexicon`) ham hisobga olinadi. “musiqa” kabi umumiy so‘z
  dasturga aylantirilmaydi (`GENERIC`). Promptga “BU MAC’DA: brauzer = Google Chrome …” bloki qo‘shiladi.
- `understand.js`: `localHints` → `intents`, `params`, `system`; fe’lsiz gap ham ish deb qabul qilinadi
  (`isTaskLike`); AI ishlamasa `renderBlock` lokal niyat satrlarini beradi; prompt “niyat” va “BU MAC’DA”ni oladi.
- **`lib/persist.js` — buyurilganini bajarmaguncha ishlash:** `chatAgent` qadam/vaqt chegarasida to‘xtasa
  (`stoppedEarly` qadam|vaqt) `runUntilDone` holat hisoboti bilan YANGI davra boshlaydi (≤4 davra, ≤30 daq);
  `bekor` (To‘xtat/Esc) va `takror` (LoopGuard) da DAVOM ETMAYDI. `main.js` `claudeTurn` va `runSiteCommand`
  shu orqali ishlaydi. Jarvis promptida “TUGATMAGUNCHA TO‘XTAMA” qoidalari (natijani tekshir, uch xil yo‘l sina).

### 6.10 Transkripsiya aniqligi (1.13.5)
Ovoz→matn (`gemini.transcribe`): asosiy model birinchi (lite o‘zbekchani turkcha deb eshitardi: “yok kanka Telegram
açık”), `earProvider` endi `textModel`. Turkcha harflar (ç ş ğ ı ö ü) chiqsa — bir marta “gapiruvchi o‘zbek”
ko‘rsatmasi bilan QAYTA eshitadi, baribir chiqsa harflar o‘zbekchaga o‘giriladi. Model to‘qigan oxirgi “No./Thank
you.” (≥4 so‘zli o‘zbekcha gapda) olib tashlanadi. `generate({totalMs})` — umumiy chegara: 4 model × 45 s taymaut
“qotib qolish” edi, endi transkripsiya ko‘pi bilan ~35 s. Test: `test/transcribe.test.js`.

### 6.11 Windows (1.13.5)
`sh build/release-win.sh` → `dist/AI-Suhbat-Setup-<versiya>.exe` (NSIS, ~105 MB, administrator kerak emas,
`%LOCALAPPDATA%\Programs\AI Suhbat`, Start menyu + Desktop yorlig‘i, jim `/S` o‘rnatish yangilashda ilovani
qayta ochadi). Electron win32 (`EV`, standart 45.6.1) GitHub’dan yuklanib `~/.cache/ai-suhbat/` da saqlanadi;
`makensis` kerak (`apt install nsis`). Windows’da ISHLAYDI: ovozli/yozma suhbat (Claude/Gemini, Edge ovozi),
akkaunt, xotira sinxroni, tray, yangilanish. ISHLAMAYDI (faqat macOS): Jarvis — kompyuterni boshqarish
(`process.platform === 'darwin'` bilan o‘chirilgan), Mac ovozi. Fayl katta — git’ga kirmaydi, saytga qo‘yish
uchun GitHub Release’ga yuklab `api/_lib/releases.json` dagi `win` ga `{version,url,notes}` yoziladi;
`/haqida` dagi Windows tugmasi shundan keyin o‘zi chiqadi. Belgi: `assets/icon.ico|png|tray.png`.
Windows’da haqiqiy kompyuterda hali sinalmagan.

### 6.12 O‘RGANISH QATLAMI — bilmaganini internetdan o‘rganib BAJARADI (1.17.0)
Egasi: “har bitta bergan buyrug‘imni soniyalar ichida internetdan qidirib, o‘zi o‘rganib
yechadigan bo‘lsin. 2 soniya, 5 soniya, 10 soniya ketsa farqi yo‘q — o‘rganib, keyin
o‘sha ishni QILSIN.” Ilgari model bilmagan menyuni TAXMIN qilardi (tasodifiy bosish)
yoki “imkonim yo‘q” derdi.

**`lib/organ.js`** — uchta qadam, shu tartibda:
1. **XOTIRA.** `findRecipe` — `memory.recipes` dan Jaccard o‘xshashligi ≥ 0.6 bo‘lgan
   yozuv. Kalit (`normKey`) o‘zbekcha qo‘shimchalarni yechadi (`stem` — o‘zak kamida
   5 harf qolsa kesadi, shuning uchun “proksini” va “proksi” BIR kalit beradi) va
   so‘zlarni saralaydi, ya’ni so‘z tartibi ahamiyatsiz. Topilsa tarmoq UMUMAN
   ishlatilmaydi (0 soniya, internetsiz ham ishlaydi).
2. **INTERNET.** `buildQueries` (o‘zbekcha + inglizcha, dastur nomi bilan) →
   `lib/websearch.js` (brauzersiz) → natijalar `condensePrompt` bilan matn modeliga
   beriladi (`learnAsk` — `text` modeli, `lite` emas: qadam aniq bo‘lishi kerak), JSON
   sxema `{steps, confidence}`. Qidiruv sayti javob bermasa (bloklangan, limit, parser
   buzilgan) **zaxira yo‘l**: modelning o‘z qidiruvi (`gemini.groundedSearch`,
   `google_search` grounding) — brauzer ochilmaydi, qo‘lsiz rejimda ham ishlaydi.
   **Manbasiz javob QABUL QILINMAYDI** (`groundSources` havola topmasa) — u modelning
   xotirasi, ya’ni taxmin.
3. **XOTIRAGA YOZISH.** `addRecipe` — `{key, task, app, steps, source, at, uses}`,
   oxirgi 60 ta, bir xil kalit ikki marta yozilmaydi. Shuning uchun **ikkinchi marta
   qidirish shart emas** va o‘rganilgani `memory.mergeImport` orqali BOSHQA
   kompyuterga ham o‘tadi (akkaunt sinxroni; eksport/import ham o‘z ichiga oladi).

**Vosita:** `learn_how({task, app, fresh})` → `ctx.learn` → `main.learnTask`. Promptda
“BILMASANG — O‘RGAN, TAXMIN QILMA” bo‘limi: aniq bilmasa tasodifiy bosmaydi va “imkonim
yo‘q” demaydi; `say_progress` bilan bir og‘iz (“Bir soniya, o‘rganaman”) aytib, qadamlarni
oladi va BAJARADI (faqat aytib qo‘yish yetarli emas); bir yo‘l ikki marta ishlamasa
uchinchi marta takrorlamaydi — `learn_how` bilan boshqa yo‘lni o‘rganadi; `ok:false`
qaytsa qadam TOPILMAGAN, o‘zidan to‘qimaydi. Promptga `organ.recipeBlock` bilan
“O‘RGANIB OLGAN ISHLARIM” ro‘yxati (oxirgi 12 ta) ham qo‘shiladi.

**Sinalmagan:** haqiqiy uchidan-uchiga o‘rganish bu konteynerda tekshirilmadi —
DuckDuckGo tarmoq siyosati bilan yopilgan, Gemini kaliti esa 429 (kunlik limit) berdi;
zaxira yo‘lning javob SHAKLI (grounding metadata) soxta ma’lumot bilan tekshirilgan,
haqiqiy javob bilan emas. Egasining Mac’ida ikkala yo‘l ham ochiq.

### 6.13 MACBOOK TO‘LIQ QO‘LDA + GAPSIZ ISHLASH (1.19.0)
Egasi: “Yana kamchiliklari top, butunlay macbookni boshqaradigan, barchasini gapsiz
ya’ni tushuntirishlarsiz qiladigan qilgin.” Audit qilindi — 1.18.0 da 86 vosita bor edi,
lekin quyidagi oddiy iltimoslarning BIRORTASI bajarilmasdi. Har biriga vosita qo‘shildi
(86 → 103) va har biri natijani QAYTA O‘QIYDI:

| Yo‘q edi | Endi | Nega muhim |
|---|---|---|
| sichqoncha bilan tortish | `drag` | faylni papkaga, klipni timeline’da surish, slider qo‘yish, oynani ko‘chirish. Harakat bo‘laklarga bo‘lib yuboriladi — bir sakrashni Finder/Premiere sezmaydi |
| natijani kutish | `wait_for({text, app})` | ilgari `wait` bilan KO‘R kutilardi: 2 s kutib, topmasa “bajarilmadi”. Endi natijaning o‘zi kutiladi; `found:false` = ish bitmagan |
| menyuni ko‘rish | `menu_list({app, menu})` | `menu_click` ko‘r edi: “Export” aslida “Export As…” bo‘lsa taxmin bilan bosardi |
| oynani boshqarish | `window_control` | minimize/close/fullscreen/move/resize/center/front/next — “yig‘ib qo‘y”, “yop”, “o‘ngga sur” |
| xabar YUBORISH | `message_send` | faqat `messages_search` (o‘qish) bor edi. Kontaktdan raqam topiladi (**raqam to‘qilmaydi**), yuborilgach `chat.db` dan tasdiqlanadi (`confirmed`) |
| pochta | `mail_search`, `mail_send` | Mail.app umuman yo‘q edi; xat matni 600 belgida kesiladi va `truncated` bilan ochiq aytiladi |
| musiqa/video | `media_control`, `now_playing` | “to‘xtat” deganda ilgari OVOZ pasaytirilardi — bu boshqa ish. Pleyer lug‘ati, bo‘lmasa media tugmasi (`NSSystemDefined`) — brauzerdagi YouTube ham |
| tizim kalitlari | `system_toggle` | wifi, bluetooth, dnd, night_shift, caffeinate, airdrop. Qo‘lidan kelmasa `verified:false` + sabab (DND uchun Shortcuts kerakligi aytiladi) |
| quvvat | `power_action` | restart/shutdown/logout/sleep/screen_off. Majburiy o‘chirish ATAYLAB yo‘q (saqlanmagan ish yo‘qolmaydi), javob “bajarildi” emas, “buyruq berildi” |
| arxiv, nusxa, Quick Look | `zip_path`, `unzip_path`, `copy_path`, `quick_look`, `empty_trash`, `eject_disk` | `ditto` bilan (Finder bilan bir xil natija), hammasi sandbox ichida |
| Safari | `lib/mac-browser.js` | brauzer qatlami faqat Chrome uchun edi — Chrome o‘chirilgan Mac’da 11 vosita birdan ishlamasdi |

**Safari’dagi tuzatilgan KOD xatosi:** o‘rnatilganini tekshirishda shartli ifodaning ikki
tarmog‘i ham Chrome’ning bundle id’sini berardi (nusxa-ko‘chirish xatosi), ya’ni qaysi
brauzer so‘ralsa ham Chrome qidirilardi; topilmasa kod jimgina “Google Chrome” ga qaytib
har chaqiruvda yiqilardi. Endi `BUNDLES` xaritasi va oxirgi chora — Safari (u har macOS’da
bor). Safari lug‘ati boshqacha: `do JavaScript … in current tab`, varaq nomi `name`,
`set current tab of win to tb` — shuning uchun `js`, `openUrl`, `tabs`, `focusTab`,
`currentUrl` da alohida tarmoq bor; qolgan vositalar `js` ustida qurilgani uchun o‘zidan
ishlaydi.

**GAPSIZ (`understand.trimTalk`).** 1-bo‘limning 6-qoidasi (“javob — faqat natija”) ilgari
faqat promptda edi, model esa har uchinchi javobda jarayonni aytib berardi: “Avval
Telegramni ochaman, keyin qidiruvni bosaman, chunki…”. Qo‘lsiz rejimda bu javobning
yarmini yeb qo‘yadi va API pulini sarflaydi. Endi qoida KODDA: javob ekranga/ovozga
chiqishdan oldin kirish so‘zi (“Albatta”, “Mayli”), jarayon bayoni (“avval… keyin…”),
sabab (“chunki”, “ya’ni”, “sababi”), taklif (“yana nimadir kerakmi”) va dars berish
(“siz o‘zingiz bosishingiz mumkin”) olib tashlanadi. Faqat NAQSHLAR bo‘yicha ishlaydi,
uzunlik chegarasi YO‘Q — ya’ni egasi so‘ragan ma’lumot (o‘qilgan xabarlar, fayllar
ro‘yxati, holat raqamlari) kesilmaydi. Javob butunlay “gap” bo‘lib chiqsa bo‘sh
qoldirilmaydi (bo‘sh javob “Claude javobi bo‘sh qaytdi” xatosiga aylanadi). `trimTalk`
uchta javob yo‘liga ulangan: Jarvis sikli, oddiy suhbat, zaxira dvigatel. Promptda ham
yangi “GAPSIZ ISHLA” va “MACBOOK TO‘LIQ SENING QO‘LINGDA” bo‘limlari bor.

**Niyatlar haqiqiy vositaga ulandi (`lib/intents.js`).** Ilgari `restart_mac` →
`run_shortcut`, `toggle_wifi` → `open_app`, `minimize_window` → `press_keys`,
`pause_media` → `press_keys` (Space!), `zip_files` → `run_shell`, `send_email` →
`open_app` edi — ya’ni niyat tanilardi-yu, ijrochiga NOTO‘G‘RI yo‘l ko‘rsatilardi. Endi
har biri o‘z vositasiga ishora qiladi.

**Qo‘lsiz rejim:** `drag`, `window_control`, `quick_look` ekranga bog‘liq deb belgilandi
(mashinada surilади); `wait_for`, `menu_list`, `media_control`, `message_send` esa
BLOKLANMAYDI — ularning natijasi ovozda ham ma’noli.

**Sinalmagan:** hammasi Linux konteynerda yozildi. `drag`ning CoreGraphics hodisalari,
media tugmasi (`NSEvent` + `NSSystemDefined`), `windowControl`ning AX atributlari,
Messages/Mail AppleScript yo‘llari va Safari tarmog‘i haqiqiy Mac’da ishga tushirilmagan —
mantiq va argumentlar soxta `osaArgs`/OCR bilan tekshirilgan (`test/boshqaruv.test.js`,
36 ta). `blueutil` o‘rnatilmagan bo‘lsa Bluetooth kaliti ishlamaydi va buni ochiq aytadi;
DND uchun egasi Shortcuts’da “DND On”/“DND Off” qisqartmasini bir marta yaratishi kerak.

### 6.14 TUSHUNISHNI O‘LCHASH VA TUZATISH (1.19.1)
Egasi: “Yana kamchiliklarini top, hammasini tuzat, hozir faqat sinov qil — tushunishni
yaxshilaydigan qilgin.” Shuning uchun bu safar qadoq yig‘ilmadi: **haqiqiy baholash** (bo‘lim 6.7
dagi `test/eval`) birinchi marta shu konteynerda Gemini bilan yugurtirildi va topilgan kamchiliklar
tuzatildi.

**Baholashning o‘zi yolg‘on natija berardi.** Birinchi urinishda 133 holatning deyarli hammasi
“AI javob bermadi (HTTP 403)” bo‘lib chiqdi va bu “tushunish ishlamayapti” degan xulosaga olib
kelishi mumkin edi. Sabab tushunuvchida emas: Node’ning o‘z `fetch`i `HTTPS_PROXY` ni O‘ZI
o‘qimaydi (`NODE_USE_ENV_PROXY=1` kerak), ya’ni so‘rovlar proksidan o‘tmay, kalitsiz ketardi.
Endi `test/eval/run.js` o‘zini shu muhit bilan QAYTA ishga tushiradi va `gemini-ask.js` 403 da
sababini aytadi (qayta urinib vaqt sarflamaydi).

**O‘lchov:** `gemini-3.5-flash-lite` bilan 133 holat → **97%** (129/133); tuzatishlardan keyin
153 holat (kengaytirilgan korpus) → **98%** (150/153), so‘ngra uchta xato tuzatilib qayta yugurtirildi →
**99.3%** (152/153), `qisqa` va `yangi` toifalari 63%/95% → 100%. Qolgan uchta
xato ham tuzatildi va alohida tekshirildi (3/3): “notesdan reja degan yozuvga kir” (joy turi
“yozuv” yo‘q edi, nomga “degan” qo‘shilib ketardi), “bugun yaratgan fayllarimni ko‘rsat”
(`action=search_web` — kompyuterdagi qidiruv internetga chiqib ketardi) va “eksport tugaganini
kutib tur” (`action=media`). Oxirgi ikkisi uchun promptga 8-qoida qo‘shildi: `search_web` FAQAT
internet, `media` FAQAT musiqa/video ijrosi. Topilgan kamchiliklar:

| Kamchilik | Sabab (kodda) | Tuzatish |
|---|---|---|
| “ps”, “ae”, “pr” — hech narsa bo‘lmasdi | `isTaskLike` fe’l izlaydi; yalang‘och dastur nomi “chat” deb o‘tkazib yuborilardi (`skipped`) | `isTaskLike(text, hints)` — 1–2 so‘zli gap shu Mac’dagi dasturga yechilsa VAZIFA; uzun gap (“telegram yaxshi dastur”) hamon suhbat |
| “chromeda youtube sahifasiga kir” → `place_path` bo‘sh | (a) joy nomiga IDISH qo‘shilardi (“chromeda youtube”); (b) brauzerdagi sahifa (`app: ''`) “dasturning o‘zi” deb zanjirdan tashlanardi | `cleanPlaceName` o‘rin kelishigidagi birinchi so‘zni (-da/-dagi/-dan) tashlaydi; zanjirda faqat dastur bo‘lgan tanish joy takrorlanmaydi |
| “fotoshopni”, “klodga”, “jimeylga” tuzatilmasdi; “premiereda” → **“premiere proeda”** | STT naqshlarining yarmi `\b` bilan tugardi — qo‘shimchada uzilib qolardi; “premier” esa “premiere” ichidan topilib tuzatish IKKINCHI marta qo‘llanardi (“premiere proe proda”) | `STT_FIXES` endi `say()` yordamchisi bilan: qo‘shimchani (va bog‘lovchi unlini) tanaydi va SAQLAYDI, `(?![\p{L}\d])` bilan takror qo‘llanmaydi. Bu matn EKRANDA ham ko‘rinardi |
| reja mavjud bo‘lmagan yo‘lni yozardi | tushunuvchi promptidagi `TOOL_NAMES` eskirgan: 103 vositadan 30 tasi. `media_control`, `message_send`, `window_control`, `wait_for` umuman ko‘rinmasdi | ro‘yxat 100 vositaga yangilandi; test har nomning `mac-actions.TOOLS` da borligini tekshiradi |

**“Trashdan HAM o‘chir” — tuzatish deb tushunilardi.** Oxirgi yugurtirishdagi yakka xato: model
`kind=correction` qaytardi, bu esa ijrochiga “oldingi talqin XATO edi, boshidan to‘g‘ri bajar” deydi —
ya‘ni allaqachon o‘chirilgan Desktop fayllari QAYTA o‘chirilishi mumkin edi, holbuki egasi faqat
ustiga bitta qadam qo‘shgan. Endi `sanitize` da qo‘riq bor: correction FAQAT inkor/tuzatish belgisi
bo‘lganda qoladi (“emas”, “yo‘q”, “aytdim”, “xato”); “ham/yana/keyin” esa davom — yangi `task`.
Promptga 6a qoidasi qo‘shildi. Shu bilan korpus to‘liq o‘tdi (#28 alohida tekshirildi: 1/1).

**Niyat lug‘atidagi yo‘q gaplar (lokal skanerdan).** “hozir nima o‘ynayapti”, “mac uxlab
qolmasin”, “blutusni yoqib qo‘y”, “chromeni o‘ng tomonga sur”, “savatni bo‘shat”, “ochmasdan
ko‘rsat”, “pochtamda o‘qilmagan xat bormi”, “kutib tur” — bularning BIRORTASI hech qaysi niyatga
tushmasdi. Yetti yangi niyat qo‘shildi (`now_playing`, `keep_awake`, `move_window`,
`imessage_send`, `read_email`, `quick_look`, `wait_result`) va “blutus/savat” iboralari
kengaytirildi. **Pochta SMS bazasiga tushmaydi:** “pochtamda o‘qilmagan xatlar bormi” ilgari
`read_messages` → `messages_search` (iMessage bazasi) ga ketardi, endi `read_email` → `mail_search`.

**“imessage orqali yubor” boshqa kanaldan ketardi.** `preferredMessenger` taxmini “dastur
aytilmadi” deb hisoblab Telegram’ni tanlardi — egasi esa AYNAN iMessage/SMS degan edi. Endi
`SMS_RE` bu holatni ushlaydi: app = Messages, izohda `message_send` va “Telegram’ga O‘TMA”.

**“Chrome’ni och” hech qaysi niyatga tushmasdi.** Egasi — va ilovaning O‘Z shablonlari — nom
bilan qo‘shimcha orasiga apostrof qo‘yadi (“Chrome’ni”, “Telegram’ga”, “Premiere’ni”).
Niyat naqshlaridagi `\w*` apostrofda to‘xtab qolardi, ya’ni eng oddiy buyruq ham tanilmasdi
(bosh ekrandagi tayyor shablonning o‘zi ishlamay turgan ekan). Endi `intents.norm` va
`understand.normalizeSpeech` 4+ harfli LOTIN so‘zdan keyingi apostrofni qo‘shimchadan oldin
olib tashlaydi — o‘zbekcha `o‘`/`g‘` (“to‘da”, “bo‘lim”) tegilmaydi. Shu bilan birga
`TASK_VERB` ga yetishmagan fe’llar qo‘shildi (`sur`, `yig‘`, `kut`, `arxivla`,
`kattalashtir`…) va “kalkulyatorni och” endi DASTURNI ochadi (ilgari `calculate` niyatiga
tushib, ilova hisob-kitob qilib berardi).

**Korpus kengaytirildi:** 133 → **153 holat**, yangi `yangi` toifasi 1.19.0 vositalarini o‘lchaydi
(media, xabar/pochta yuborish, tizim kalitlari, oyna boshqaruvi, arxiv, natijani kutish) —
chunki o‘lchanmagan imkoniyat sinovsiz qoladi.

Yangi shablonlar: bosh ekranda “Musiqa va video” va “Oyna va ish stoli” toifalari (1.19.0
vositalari ko‘rinadigan bo‘ldi) — 59 shablon, 11 toifa; har biri test bilan “ish deb
tushuniladi” deb tekshiriladi (bo‘sh va’da yo‘q).

Test: `test/tushunish.test.js` (27 ta) — har bir kamchilikning qaytib kirishini to‘xtatadi, shu
jumladan “korpusdagi HAR BIR vazifa lokal qatlamda chat deb tashlanmaydi” va “har bir niyat
HAQIQIY vositaga ishora qiladi” qo‘riqlari.

### 6.15 KETMA-KET VAZIFA, BOSHQA AI CHATI va EGASINING VIDEOSIDAN TUZATISHLAR (1.20.0)

Ikki iltimos, bitta versiya. **Birinchisi** (egasining so‘zi): “Ketma-ket vazifa buyurish
imkoniyatini ham qo‘sh — Claude’ga Google orqali kirib, AI control bo‘limiga kirib, uni yana
qaytadan tizimlagin; yoki boshqa chatga kirib mana bu dizaynni to‘g‘rila. Buni men aytmayman,
O‘ZING aytgin.” **Ikkinchisi** — 29 soniyalik ekran yozuvi: “Shunaqa kamchiliklar bor, meni
tushunmayapti, baqirishimga to‘g‘ri kelyapti.”

**Videodan aniqlangani (o‘lchangan, taxmin emas).** Yozuvda egasi uch marta gapirdi:
(1) 00:01 “Suhbat” — oddiy ovozda, reaksiya YO‘Q; (2) 00:08 “Instagramdan chiqib ket” —
balandroq, reaksiya YO‘Q; (3) 00:12 shu gapni BAQIRIB aytdi — shundan keyingina transkript
chiqdi (“Siz: Instagramdan chiqib ket”, matn to‘g‘ri). Javob 00:21 da keldi (≈7 s) va
mazmuni XATO edi: “Instagram ochilgan dasturlar ro‘yxatida…” — holbuki Instagram Chrome’da
Reels sahifasi bo‘lib ochiq turardi.

| Nuqson | Sabab (kodda) | Tuzatish |
|---|---|---|
| Faqat baqirganda eshitadi | `watchDeaf` 12 soniyadan keyin FAQAT ogohlantirardi (“Sozlamalar → Mikrofonni sinash”) — ya’ni ilova muammoni KO‘RIB turib hech narsa qilmasdi | `SpeechGate.relax()`: chegarani o‘zi pasaytiradi (minLoud yarmiga, noiseMult 0.75 ga), ko‘pi bilan 3 marta, eng pastda 0.0015 da to‘xtaydi; har marta yana 12 soniya kuzatadi; joy qolmasa sezgirlikni “sezgir” ga o‘tkazib SAQLAYDI |
| Chegara TAXMIN edi | `minLoud` — mutlaq raqam (0.008). Bir Mac’da egasining oddiy gapi 0.05, boshqasida 0.004: taxmin bilan tanlangan raqam ba’zi mikrofonda “baqir” degan ma’noni beradi (1.16.7 da daraja tenglashtirilgan, lekin chegaraning o‘zi taxmin qolgan) | Mikrofonni sinash endi egasining OVOZINI o‘lchab `settings.micFloor = cho‘qqi × 0.25` ni yozadi (0.0015–0.02), gate shu bo‘lsa taxmin o‘rniga O‘SHANI oladi |
| “Instagramdan chiqib ket” bajarilmadi | Instagram Mac’da DASTUR emas — brauzer varag‘i. Varaqni YOPADIGAN vosita umuman yo‘q edi (`list_tabs` o‘qiydi, yopmaydi), `close_tab` niyati esa `press_keys` (Cmd+W) ga ishora qilardi — u OLDINDAGI varaqni yopadi, nomi bo‘yicha emas | `mac-browser.closeTab({match, all})` + `close_tab` vositasi (teskari tartibda yopadi: oldin yopilgan varaq indeksni suradi; nom argv orqali — kodlash buzilmaydi). `SURFACES` ga Instagram/Reels/Facebook/TikTok/X/LinkedIn qo‘shildi va izohi HAR DOIM beriladi; promptda “VEB-XIZMAT DASTUR EMAS” bo‘limi: “o‘rnatilmagan” javobi TAQIQLANDI |

**Dasturi yo‘q joy izohi ILGARI MODELGA YETIB BORMASDI.** `localHints` faqat `app` maydoni
bor joylarning izohini qo‘shardi — Gmail, YouTube, Instagram kabi veb-xizmatlar izohsiz
o‘tardi. Shuning uchun ijrochi ularni DASTUR deb qidirib “topilmadi” degan yolg‘on javob
berardi. Endi veb-xizmat izohi ham, yopish so‘ralgan bo‘lsa `close_tab` ko‘rsatmasi ham
beriladi.

**`lib/chain.js` — ketma-ket vazifa.** Bitta gapdagi bir nechta ish qadamlarga bo‘linib
NAVBATga tartibi bilan tushadi (bir vaqtda bitta ish: ikki ish bir vaqtda Mac’ni boshqarsa
fokus va klaviatura talashadi). Bo‘lish FAQAT lokal regex — tarmoq ham, model ham kerak emas.
Eng muhim qism — NIMANI BO‘LMASLIK:
1. Qo‘shtirnoq ichidagi matn — xabarning o‘zi: “telegramga «ertaga kelaman, keyin aytaman»
   deb yoz” — BITTA ish.
2. “… deb yoz/ayt/yubor” dan oldingi matn ham xabar tanasi (qo‘shtirnoqsiz aytilsa ham).
3. Shart-converb: “tugagandan keyin”, “bo‘lgach”, “ochilguncha” — bu bitta ishning sharti;
   bo‘linsa “eksport tugagandan” degan ma’nosiz bo‘lak chiqadi.
4. Ish bo‘lmagan dum (“rahmat”) alohida vazifa bo‘lmaydi — oldingi qadamga qo‘shiladi.
Har qadamga `stepNote` izohi beriladi: qaysi qadam (2/3), to‘liq buyruq nima edi, bajarilganlar
ro‘yxati va “FAQAT shu qadamni bajar, qolganini TAKRORLAMA”. Ko‘pi bilan 6 qadam. Javob:
oxirgi qadam natijasi shu turda qaytadi, oldingilari bajarilgani sayin ovozda aytiladi —
egasi kutib o‘tirmaydi. Xavfli qadam bo‘lsa navbat uni tasdiqsiz bajarmaydi va javobda
aytiladi.

**`lib/delegate.js` — boshqa AI chatiga topshiriq (“o‘zing aytgin”).** `ai_chat_task({service,
chat, goal})`: brauzerdagi claude.ai / chatgpt.com / gemini.google.com varag‘ini ochadi (ochiq
bo‘lsa fokuslaydi), yon ro‘yxatdan loyiha/suhbatni NOMI bo‘yicha topadi (“AI control”),
topshiriq matnini O‘ZI yozadi (`briefPrompt` → matn modeli: 40–120 so‘z, aniq, ma’lumot
yetmasa “avval tekshir” deydi, TO‘QIMAYDI), yuboradi va javobni o‘qib qaytaradi
(`ai_chat_read` — javob o‘sishdan to‘xtaganda, ya’ni oqim tugaganda). Halollik qoidalari
kodda: **parol yozilmaydi** (hisobga kirilmagan bo‘lsa sahifa ochiladi va egasi bir marta
“Continue with Google” ni bosadi — `needLogin: true`); bo‘lim topilmasa ish YUBORILMAYDI
(noto‘g‘ri chatga tushmaydi); yuborilmasa “yubordim” deyilmaydi (“matn maydonda turibdi”);
javob bo‘sh bo‘lsa “AI shuni dedi” deb berilmaydi. Sahifa tanlagichlari o‘zgarib turadi,
shuning uchun har biri RO‘YXAT va oxirida umumiy zaxira (oxirgi `contenteditable` / eng
oxirgi `textarea`); matn ProseMirror/Quill uchun `execCommand('insertText')` bilan kiritiladi
(`textContent` ni bu muharrirlar ko‘rmaydi).

**Sinalmagan (halol chegara):** hammasi Linux konteynerda yozildi va soxta brauzer bilan
sinaldi. Haqiqiy claude.ai/chatgpt.com sahifasida tanlagichlar tekshirilmagan — egasining
Mac’ida birinchi urinishda bo‘lim topilmasligi mumkin (o‘sha holda ish YUBORILMAYDI va sabab
aytiladi, ya’ni jim xato bo‘lmaydi). Eshitish tuzatishlari ham o‘lchovga asoslangan, lekin
egasining xonasi va mikrofonida sinalmagan: `relax()` ning uch qadami va o‘lchangan
`micFloor` haqiqiy ovoz bilan tekshirilishi kerak.

Test: `test/zanjir.test.js` (32 ta).

### 6.16 349 TA KUNDALIK ILTIMOS O‘LCHANDI — 145 KAMCHILIK TUZATILDI (1.21.0)

Egasi: “Shunaqa kamchiliklar hali juda ko‘p, bularni yana 200 tasini qo‘sh va nimalarni
qo‘shganingni bitta-bitta aytib ber.” 1.20.0 da bitta nuqson (Instagram = varaq) tuzatilgandi;
bu safar avval **O‘LCHOV** qilindi, keyin tuzatildi — chunki “kamchilik ko‘p” degan gapni
taxmin bilan yopib bo‘lmaydi.

**Skaner (`test/eval/kamchilik.js` + `test/eval/scan.js`).** Tarmoq kerak emas, 1 soniyada
yuguradi. Har iltimos lokal qatlamdan o‘tkaziladi va to‘rt hukmdan biri chiqadi:
`MISS` (niyat ham yo‘q, vazifa deb ham tanilmadi — ilova HECH NARSA qilmaydi), `NOINT`
(vazifa deb tanildi, lekin niyat yo‘q — ijrochi TAXMIN bilan ketadi), `NOTOOL` (niyat bor,
lekin ishora qilgan vosita `TOOLS` da yo‘q — 1.19.0 saboqining qaytishi), `ok`.

| o‘lchov | iltimos | kamchilik |
|---|---|---|
| 1-to‘lqin (boshlanishi) | 210 | **97** (NOINT 86, MISS 11) |
| 1-to‘lqin (tuzatilgandan keyin) | 210 | 0 |
| 2-to‘lqin (ro‘yxat 349 ga kengaytirildi) | 349 | **48** |
| hozirgi holat | 349 | **0** |

Jami **145 ta** alohida iltimos “ilova buni qila olmaydi” holatidan chiqdi. Qo‘shilgani:

**1. Veb-xizmatlar jadvali (`lib/webapps.js`) — 66 xizmat.** 1.20.0 da olti xizmat qo‘lda
yozilgandi (Instagram, Facebook, TikTok, X, LinkedIn, Gmail) — qolgan o‘nlab xizmat uchun
ijrochi hamon “Mac’da o‘rnatilmagan” degan YOLG‘ON javobni berardi. Endi bitta jadval:
Notion, Canva, Figma, Google Docs/Sheets/Slides/Drive/Maps/Translate/Photos/Calendar, Trello,
Jira, Asana, Zoom/Meet/Teams (web), GitHub, Stack Overflow, Vercel, npm, Telegram/WhatsApp web,
SoundCloud, Yandex Music, Envato, Freepik, Pexels, Unsplash, Uzum, Click, Payme, MyID, my.gov,
Soliq, Kun.uz, Daryo, Gazeta, OLX, AliExpress, Amazon, Wikipedia, ChatGPT, Claude, Gemini,
Perplexity, Midjourney, Netflix, Vimeo, Twitch, Kinopoisk… Har birining nomi STT xatolari bilan
(`jemini`, `feysbuk`, `kanva`, `fripik`) va o‘zbekcha qo‘shimcha bilan tanaladi. `SURFACES`
ham shu jadvaldan oziqlanadi — ikki joyda ro‘yxat saqlash kerak emas.
**Dasturi BOR xizmatlar atayin tashqarida:** “slackni och”, “zoomni och” veb jadvaliga
TUSHMAYDI (ular faqat “slack web” deyilganda), aks holda o‘rnatilgan dastur o‘rniga brauzer
ochilardi.

**2. 29 yangi vosita (106 → 135).** Har biri skanerdagi aniq iltimosdan chiqdi:

| iltimos (egasining gapi) | yangi vosita |
|---|---|
| “bu faylning hajmini ayt”, “qachon yaratilgan” | `file_info` |
| “bu ikki fayl bir xilmi” | `compare_files` (SHA-256 + `diff`) |
| “yashirin fayllarni ko‘rsat” | `show_hidden_files` |
| “faylga qizil teg qo‘y” | `set_file_tag` |
| “disk to‘lib ketdi, nima joy yeyapti” | `disk_usage` |
| “keshni tozala” | `clean_caches` (faqat AYTILGAN dastur, SAVATGA) |
| “pdfni wordga aylantir” | `convert_doc` (PDF’dan faqat MATN — ochiq aytiladi) |
| “rasmdagi yozuvni matn qil” | `ocr_image` + `mac-ocr.readFile` |
| “shu matnni ovozga aylantir” | `say_text` |
| “ovozni quloqchinga o‘tkaz” | `audio_device` |
| “mikrofonni o‘chir” | `mic_mute` |
| “mac sekinlashdi, nima yeyapti” | `top_processes` |
| “qotib qolgan dasturni majburan yop” | `force_quit_app` |
| “ekranni aylantir”, “parolni o‘zgartir”, “ekran vaqti” | `open_settings_pane` (31 bo‘lim) |
| “yangilanish bormi” | `software_update` (o‘rnatmaydi — ochiq aytadi) |
| “startupda nima bor” | `login_items` |
| “zaxirani boshla” | `time_machine` |
| “internet tezligini o‘lcha” | `network_speed` |
| “vpnni yoq” | `vpn_toggle` |
| “15 daqiqalik taymer qo‘y” | `timer_set` |
| “klaviaturani ruscha qil” | `keyboard_layout` |
| “ekranni videoga yoz” | `screen_record` (start/stop, fayl yo‘li bilan) |
| “mission control”, “dockni yashir” | `desktop_control` |
| “usb diskni chiqar” | `eject_disk` (niyat — vosita bor edi, niyati yo‘q) |
| “yig‘ilishni yarim soatga sur” | `calendar_move` |
| “xatni arxivla / spamga tashla / javob yoz” | `mail_action` |
| “xatga fayl qo‘shib yubor” | `mail_send({attach})` |
| “onamga qo‘ng‘iroq qil” | `make_call` (FaceTime) |
| “zakladkaga qo‘sh”, “inkognito”, “tarixni tozala”, “sahifada qidir”, “yuklanmalar”, “kattalashtir”, “orqaga”, “yangila” | `browser_action` (21 amal) |
| “notionni och”, “uzumni och” | `open_web_service` |
| “internetdan shu faylni yuklab ol” | `download_file` |

**3. Niyat lug‘ati: 131 → 225 niyat (94 yangi), 785 → 1227 ibora (+442).** Veb-xizmat iboralari jadvaldan
YASALADI (66 × 2 naqsh) — qo‘lda yozilsa yarmi esdan chiqadi.

**4. Yana to‘qqiz niyat NOTO‘G‘RI vositaga ishora qilardi** (1.19.0 saboqi uchinchi marta
qaytdi — niyat tanaladi, ijro esa boshqa ish qiladi):

| niyat | eski (xato) | yangi |
|---|---|---|
| `screen_record` | `press_keys` (⇧⌘5 faqat OYNA ochadi, yozmaydi) | `screen_record` |
| `keyboard_layout` | `press_keys` | `keyboard_layout` |
| `call_contact` | `open_web` | `make_call` |
| `timer` | `reminder_add` (eslatma — taymer EMAS) | `timer_set` |
| `find_in_page` | `press_keys` (ko‘r Cmd+F) | `browser_action` |
| `new_tab` | `press_keys` | `open_web` |
| `go_back` / `go_forward` / `reload_page` | `press_keys` | `browser_action` |

**5. Qisqartma + apostrof (“PDF’ni”) hech qaysi niyatga tushmasdi.** 1.19.1 da apostrof
qoidasi qo‘shilgandi, lekin u **4+ harfli** so‘z uchun edi — PDF, QR, VPN, USB, AI, MB
uch-ikki harfli. Ilovaning O‘Z shabloni (“PDF’ni matnga aylantir”) shu sababdan ishlamay
turgan ekan. Endi qisqartmalar ro‘yxati alohida (`APOS_ABBR`); u o‘zbekcha so‘z emas, shuning
uchun “tog‘da”, “to‘da” buzilmaydi.

**6. Prompt va ko‘rinish.** Tushunuvchi promptidagi vositalar ro‘yxati 100 → 132 ga yetdi
(test uni `TOOLS` ga bog‘laydi), Jarvis promptiga “YANGI VOSITALAR (1.21.0)” bo‘limi qo‘shildi,
`renderer/app.js` da 39 vosita UCHUN yorliq yo‘q edi (ekranda vositaning XOM nomi chiqardi) —
hammasiga o‘zbekcha holat yozuvi berildi. Bosh ekranga 4 yangi toifa (26 shablon): Veb-xizmatlar,
Brauzer amallari, Hujjat va matn, Qurilma va holat — 59 → 85 shablon.

**Halol chegaralar (sinalmagan).** Hammasi Linux konteynerda yozildi. `SwitchAudioSource`
o‘rnatilmagan Mac’da `audio_device` faqat Ovoz panelini ochishni taklif qiladi (ochiq aytadi);
`keyboard_layout` menyu orqali ishlaydi va natijani KOD bilan tasdiqlay olmaydi
(`verified: false`); `screen_record` Screen Recording ruxsatiga bog‘liq; `mail_action`ning
“Archive” qutisi har akkauntda bo‘lmaydi (bo‘lmasa ochiq aytadi); `clean_caches` keshni
butunlay o‘chirmaydi — SAVATGA tashlaydi; `calendar_move` va `make_call` haqiqiy Mac’da
ishga tushirilmagan. QR kod uchun macOS’da vosita yo‘q — niyat generator sahifasini ochib
`fill_web` bilan to‘ldirishni ko‘rsatadi, “yasadim” deb YOLG‘ON aytmaydi.

Test: `test/kamchilik.test.js` (22 ta) — jadval, 29 vosita + yorliq + prompt ro‘yxati,
noto‘g‘ri ulangan niyatlar, 349 iltimosning hammasi, apostrof qoidasi.

#### 1.21.1 — HAQIQIY MAC'DA SINALDI (birinchi marta)

1.21.0 gacha hamma narsa Linux konteynerda yozilib, mantiq darajasida sinalgandi. Egasi
Remote Control orqali Mac’ining Desktop papkasini ulashdi va parolini berdi (“keyingilarini
o‘zing qilasan”) — shu bilan 1.21.0 ning yangi vositalari **birinchi marta haqiqiy macOS 27.2.1
(M-seriya, 36 GB)** da ishga tushirildi. Qadoq ham shu yo‘l bilan o‘rnatildi (`.pkg` raw
GitHub’dan yuklab olinib, SHA-256 konteynerdagi fayl bilan tenglashtirildi, keyin ochildi).

Besh xato topildi — ularning hech biri testdan o‘tmagan edi, chunki testlar Linux’da soxta
`osaArgs` bilan ishlaydi:

| vosita | haqiqiy Mac’da nima bo‘ldi | sabab | tuzatish |
|---|---|---|---|
| `login_items` | **QOTIB QOLDI** (osascript javob bermadi, 15 s taymautda yiqildi) | macOS 27’da `System Events … every login item` javob bermaydi | manba LaunchAgents papkalari (`~/Library/LaunchAgents`, `/Library/LaunchAgents`, `/Library/LaunchDaemons`) — ruxsat ham so‘ralmaydi; System Events faqat 2.5 s sinaladi va javob bermasa jim o‘tiladi, izohda “to‘liq ro‘yxat uchun Login Items panelini och” deyiladi |
| `software_update` | `count: 0` VA `up_to_date: false` — ya’ni “bilmayman”ni “yangilanish bor” deb ko‘rsatardi | `softwareupdate -l` ro‘yxatni **stderr**’ga yozadi, kod esa faqat stdout’ni o‘qirdi | `run(..., {both:true})` ikkisini ham oladi; tushunarsiz javobda `ok:false` + “yangilanish yo‘q DEMA” izohi |
| `convert_doc` | PNG faylni “txt” qilib **`ok:true`** qaytardi (130 KB axlat) | `textutil` tanimagan kirishda xato BERMAYDI | kirish kengaytmalari ro‘yxati (`DOC_FROM`); rasm berilsa “bu rasm, `ocr_image` ishlat”; fayl yo‘q bo‘lsa “yo‘lni to‘qima” |
| `calendar_move` | AppleScript **sintaksis xatosi** (-2741) | o‘zgaruvchi nomi `nd` — AppleScript’da band (`2nd` tartib qo‘shimchasi) | `newStart` ga almashtirildi; `st`/`rd`/`th` nomlari ham skanerdan o‘tkazildi |
| `calendar_move`, `mail_action` | ruxsat yo‘q yoki dastur javob bermasa osascript **qotardi**, keyin xom “Command failed: osascript -e …” xabari chiqardi | taymaut 45–60 s, stderr bo‘sh | `osaApp(appName, …)` yordamchisi: 25 s, so‘ng o‘zbekcha halol izoh — ruxsat masalasi bo‘lsa Automation panelini ko‘rsatadi, dastur javob bermasa “ochib qayta urin” deydi, ikkisida ham “Bajardim DEMA” |

**Ishlagani (haqiqiy Mac’da o‘lchangan):** `disk_usage` (Desktop’dagi eng katta papkani 112 GB
deb to‘g‘ri topdi), `top_processes` (959 jarayon), `file_info`, `compare_files` (SHA-256 + diff),
`download_file`, `network_speed` (449/658 Mbit/s), `mic_mute`, `say_text` (faylga yozdi),
`timer_set`, `time_machine` (zaxira sozlanmaganini to‘g‘ri aytdi), `clean_caches` (yo‘q dastur
uchun halol “topilmadi”), `ocr_image` (rasm bo‘lmagan faylni rad etdi), `show_hidden_files`,
`convert_doc` (txt→rtf), `audio_device` (`SwitchAudioSource` YO‘Q — kodda yozilganidek Ovoz
panelini taklif qildi), `vpn_toggle` (VPN profili yo‘qligini aytdi), `login_items` (tuzatilgandan
keyin, 11 element).

**Hamon sinalmagan va NEGA.** macOS Automation ruxsatini **jarayon bo‘yicha** beradi: ilovaga
berilgan ruxsat mening terminaldagi `node` jarayoniga tegishli emas. Shuning uchun Chrome/Safari
(`browser_action`, `close_tab`, `open_web_service`), Mail (`mail_action`, `mail_send`), Messages
(`message_send`), Calendar (`calendar_move`ning haqiqiy ko‘chirishi) va FaceTime (`make_call`)
terminaldan sinab bo‘lmadi — skript ruxsat so‘rab qotib qoladi. Ularning SINTAKSISI va mantig‘i
tekshirildi (aynan shu yo‘l bilan `nd` xatosi topildi), lekin uchidan-uchiga ishlashi ilovaning
o‘zida sinalishi kerak. `tccutil` taqiqlangan (1-bo‘lim, 4-qoida), ruxsatni kod bilan berib
bo‘lmaydi.

**Saboq:** Linux’dagi soxta `osaArgs` AppleScript’ni KOMPILYATSIYA qilmaydi — shuning uchun band
so‘z (`nd`), stderr’ga yozadigan buyruq va “jim muvaffaqiyat” (textutil) testdan o‘tib ketadi.
Yangi AppleScript yozilganda uni haqiqiy Mac’da bir marta yugurtirish SHART.

### 6.17 577 TA ILTIMOS O‘LCHANDI — 102 KAMCHILIK TUZATILDI (1.22.0)

Egasi: “yana kamchiliklarini top, 200 tasini qo‘sh”. 1.21.0 da ro‘yxat 349 ta iltimosdan
iborat edi va nol kamchilik ko‘rsatardi — ya’ni o‘lchov TUGAGAN emas, TORAYGAN edi (11-bo‘lim
saboqi: “o‘lchovning torligi hammasi ishlayapti degan yolg‘on beradi”). Shuning uchun avval
ro‘yxat kengaytirildi, keyin tuzatildi.

| o‘lchov | iltimos | kamchilik |
|---|---|---|
| 1.21.0 yakuni | 349 | 0 |
| ro‘yxat 577 ga kengaytirildi | 577 | **102** (NOINT 83, MISS 19) |
| hozirgi holat | 577 | **0** |

Yangi 250 iltimos 23 toifada: pul (kommunal to‘lov, valyuta, buyurtma), yo‘l (manzil, marshrut,
chipta), til (uslub, sarlavha, imlo), hisob, xavf (parol, kod, FileVault), chop etish, qurilma
(quloqchin zaryadi, AirDrop, AirPlay), dastur (o‘chirish, hajm, yangilanish), tartib (takroriy
va eski fayllar, bo‘sh papkalar, kesh), ovoz, kalendar (tug‘ilgan kun, ishtirokchi, Zoom
havolasi), pochta (flag, hammaga javob, biriktirma), brauzer (guruh, cookie, kengaytma, profil,
pin), ko‘rinish (shrift, kursor, fon, menyu paneli), ish stoli (yangi space, Stage Manager),
kod (grep, git, format), montaj (keyframe, tezlik, maska, Reels, split, render navbati), tarmoq
(IP, trafik, DNS, hotspot, port), o‘zi haqida (nima qila olasan, qanday ishlaysan, orqaga
qaytar, noto‘g‘ri qilding), xotira (men haqimda, odam, o‘chir), zanjir, qisqa boshqaruv
so‘zlari (ha, yo‘q, keyinroq, tezroq, shuni, qaytar), shikoyat (sekin, ventilyator, batareya,
mikrofon, ko‘z charchadi).

**1. 25 yangi vosita (135 → 160, `lib/mac-more.js`).** Har biri skanerdagi aniq iltimosdan:

| iltimos (egasining gapi) | yangi vosita |
|---|---|
| “shu faylni chop et”, “ikki tomonlama chop et” | `print_file` |
| “printer ro‘yxatini ko‘rsat”, “chop etish navbati” | `printers` |
| “chop etishni bekor qil” | `cancel_prints` |
| “quloqchin zaryadi qancha qoldi” | `bluetooth_devices` |
| “eng ko‘p joy egallagan dasturni ayt” | `app_sizes` |
| “bu dasturni butunlay o‘chir” | `app_uninstall` (SAVATGA) |
| “takroriy fayllarni top” | `find_dupes` (SHA-256; hech narsa o‘chirmaydi) |
| “eng katta fayllarni ko‘rsat”, “bir yildan beri tegmagan” | `find_by_size` (o‘chirmaydi) |
| “shriftni kattalashtir”, “kursorni kattalashtir”, “ranglarni teskari qil” | `display_setting` |
| “ish stoli rasmini o‘zgartir” | `set_wallpaper` |
| “yangi ish stoli yarat”, “Stage Manager’ni yoq” | `spaces_action` |
| “IP manzilimni ayt”, “qaysi Wi-Fi’ga ulanganman” | `net_info` |
| “Wi-Fi parolini ayt” | `wifi_password` (HAR DOIM `ok:false` — pastda) |
| “DNS’ni Cloudflare qil” | `set_dns` |
| “internetni kim yeyapti” | `net_usage` |
| “shu saytga ulanish bormi” | `site_reachable` |
| “3000-portni band qilgan narsani top” | `port_who` |
| “loyihada shu so‘z qaysi fayllarda bor” | `grep_files` |
| “oxirgi commitni ko‘rsat”, “nima o‘zgargan” | `git_action` (FAQAT o‘qish) |
| “FileVault yoqilganmi”, “xavfsizlik holati” | `security_status` |
| “parolimni Keychain’dan topib ber” | `saved_passwords` (HAR DOIM `ok:false`) |
| “belgilaganimni o‘qi” | `read_selection` (AX `AXSelectedText`) |
| “belgilagan matnni shunga almashtir” | `replace_selection` (yozib, QAYTA o‘qiydi) |
| “men haqimda nima bilasan”, “do‘stimning tug‘ilgan kuni” | `memory_find` |
| “buni esingdan chiqar” | `memory_forget` (bitta yozuv) |

**2. Brauzer va pochta lug‘ati kengaytirildi.** `browser_action` ga uch yangi JS amali
(`copy_link`, `image_urls`, `link_count`) va `reopen_tab` tugmasi qo‘shildi; sozlamaga tegadigan
sakkiz iltimos (cookie tozalash, kengaytma o‘chirish, parol saqlashni o‘chirish, profil,
tarjima, varaq guruhi) uchun `URL_ACTS` — ular brauzerning tegishli sahifasini OCHADI va
**har doim `ok:false` qaytaradi**, chunki bu sozlamalarni kod bilan o‘zgartirib bo‘lmaydi:
shu bilan “o‘chirdim” degan yolg‘on tuzilma jihatdan mumkin emas. `mail_action` ga `flag`,
`unflag`, `reply_all` qo‘shildi.

**3. Xotirani o‘qish va o‘chirish.** `lib/memory.js` ga `forget(memory, {id, text})` —
`facts`, `people`, `followUps`, `lexicon` bo‘ylab qidiradi va AYNAN BITTA mos yozuvni
o‘chiradi; topilmasa `removed:false` qaytadi va vosita “o‘chirdim” DEMAYDI. `main.js` ctx’ga
`memory()` va `memoryForget()` ulandi.

**4. Niyat lug‘ati: 225 → 325 niyat (100 yangi), 1227 → 1544 ibora (+317).** Shu bilan birga
**yetti niyat ikki marta yozilgan edi** (`big_files`, `confirm_yes`, `currency`, `print_doc`,
`slow_mac`, `undo_last`, `volume_set`): JavaScript’da keyingi kalit oldingisini JIMGINA yeb
qo‘yadi, ya’ni `slow_mac` ning sakkiz iborasi (“mac qizib ketdi”, “qaysi dastur
sekinlashtiryapti”) butunlay yo‘qolgan edi. Endi test ikkala obyektda takror kalit
bo‘lmasligini qo‘riqlaydi. `new_profile` esa mavjud bo‘lmagan `browser_profile` vositasiga
ishora qilardi (NOTOOL) — `browser_action` ga ko‘chirildi.

**5. `recentTurns` ichiga tushib qolgan ro‘yxat.** 25 yangi vosita nomi `TOOL_NAMES` ga
emas, `recentTurns()` funksiyasining `const out = [` massiviga yozilib ketgan edi — ya’ni
promptdagi SUHBAT TARIXI bloki har safar 25 ta vosita nomi bilan boshlanardi, vositalar
ro‘yxatida esa ular YO‘Q edi. Sintaksis xatosi bo‘lmagani uchun hech qaysi test ko‘rmadi.
Endi `TOOL_NAMES` massiv bo‘lib EKSPORT qilinadi (promptga `TOOL_NAMES_TEXT` ketadi) va test
ro‘yxatni manba matnidan emas, eksportdan oladi.

**6. Qo‘lsiz rejim va shablonlar.** `set_wallpaper`, `display_setting`, `spaces_action`,
`read_selection`, `replace_selection` ekranga bog‘liq deb belgilandi (mashinada suriladi);
`printers`, `net_info`, `find_dupes`, `memory_find` kabi o‘qish vositalari BLOKLANMAYDI.
Bosh ekranga 5 yangi toifa (25 shablon): Chop etish va qurilma, Joy tozalash, Tarmoq va
xavfsizlik, Ko‘rinish va ish stoli, Shikoyat va yordam — 85 → 115 shablon, 20 toifa.

**Halol chegaralar (sinalmagan).** Hammasi Linux konteynerda yozildi. `print_file` haqiqiy
printerda sinalmagan (printer yo‘q bo‘lsa vosita buni ochiq aytadi); `bluetooth_devices`
zaryad foizini faqat qurilma bersa ko‘rsatadi; `display_setting` ning bir qismi
(kontrast/teskari rang) `defaults` orqali yoziladi va ba’zi sozlama qayta kirishni talab
qiladi — natija `verified:false` bilan qaytadi; `spaces_action` klaviatura qisqartmalariga
bog‘liq (egasi ularni o‘chirgan bo‘lsa ishlamaydi va shu aytiladi); `read_selection` /
`replace_selection` Accessibility ruxsatiga bog‘liq va terminaldan sinab bo‘lmaydi (6.16
oxiridagi sabab — Automation/AX ruxsati JARAYON bo‘yicha); `set_dns` tarmoq xizmatini
`networksetup` bilan o‘zgartiradi, VPN ustida sinalmagan. **Parol:** `wifi_password` va
`saved_passwords` ATAYLAB hech qachon parol qaytarmaydi — `security find-generic-password`
Keychain ruxsat oynasini chiqaradi va uni kod bilan bosib bo‘lmaydi; ikkisi ham
`needs_user:true` bilan egasiga qayerdan ko‘rishni aytadi. Test parol qaytmasligini
qo‘riqlaydi.

Test: `test/kamchilik.test.js` (22 → **35 ta**) — 577 iltimosning hammasi, 25 yangi vosita
(TOOLS + impl + UI yorlig‘i + prompt ro‘yxati), `TOOL_NAMES` ning haqiqiyligi, niyat
kalitlarida takror yo‘qligi, `URL_ACTS` ning har doim `ok:false` qaytarishi, parolning
to‘qilmasligi, `git_action` ning yozishni rad etishi, `memory.forget` xulqi.

### 6.18 777 TA ILTIMOS O‘LCHANDI — 100 KAMCHILIK TUZATILDI (1.23.0)

Egasi: “yana kamchiliklarini top, 200 tasini qo‘sh”. 1.22.0 da ro‘yxat 577 ta iltimosda nol
kamchilik ko‘rsatardi. Shuning uchun yana 200 iltimos qo‘shildi va skaner darhol **100 ta**
teshik ko‘rsatdi — ro‘yxat uzaygan sari yangi kamchilik chiqishi 11-bo‘lim saboqining
to‘rtinchi marta tasdiqlanishi.

| o‘lchov | iltimos | kamchilik |
|---|---|---|
| 1.22.0 yakuni | 577 | 0 |
| ro‘yxat 777 ga kengaytirildi | 777 | **100** (NOINT 88, MISS 12) |
| hozirgi holat | 777 | **0** |

Yangi 200 iltimos 20 toifada: til (talaffuz, til aniqlash, ikki tilli matn), hujjat (PDF bo‘lish,
birlashtirish, parol, rasmga aylantirish, sahifa tartibi, suv belgisi, berkitish), rasm
(o‘lcham, format, qirqish, burish, EXIF, HEIC, ko‘plab fayl), audio (mp3, tezlik, bo‘lish,
qo‘shish, matnga aylantirish), video (gif, kadr, ma’lumot), sog‘liq (tanaffus, pomodoro),
ta’lim (konspekt, test, kodni tushuntirish, o‘rganish rejasi), moliya (hisob-faktura, shartnoma,
narx jadvali), avtomatlashtirish (har kuni, takrorlanuvchi, qisqartma), sozlama (tizim tili,
klaviatura, hotkey, Dock joyi, sichqoncha, ekran vaqti), ulanish (iPhone Mirroring, Sidecar,
Watch, AirDrop, iCloud), so‘rov (nechta xat, qancha vaqt, eng ko‘p ishlatilgan dastur),
muomala (xafa bo‘ldim, gaplashaymi), tuzatish (boshqasini, oldingi variant, ortiqchasini),
noaniq (“nimadir qil”, “o‘zing ko‘r”, “tartibga keltir”), terminal buyrug‘i, ish stoli
(oynalarni bo‘lish), qidiruv va eslatma.

**0. AVVAL HAQIQIY MAC’DA O‘LCHANDI, KEYIN KOD YOZILDI.** 1.21.1 saboqi (“Linux testi
yetarli emas”) shu safar oldindan qo‘llanildi: yangi modul yozilishidan OLDIN egasining
Mac’ida har bir bog‘liqlik tekshirildi. Natijalar (macOS 27.2.1, M-seriya):

| bor | yo‘q |
|---|---|
| `sips`, `afconvert`, `avconvert`, `mdls`, `mdimport`, `qlmanage`, `afinfo`, `sqlite3`, `python3` | **`ffmpeg`, `ffprobe`, `exiftool`, `qpdf`** |

- JXA + `ObjC.import('Cocoa'); ObjC.import('Quartz')` → **PDFKit ishlaydi**: rasmlardan PDF,
  `pageCount` (satr qaytaradi — `Number()` bilan o‘girish SHART), bo‘lish, sahifa olib tashlash,
  `setRotation`, `writeToFileWithOptions` + `PDFDocumentOwnerPasswordOption` bilan parol,
  `unlockWithPassword`, `thumbnailOfSizeForBox` → PNG.
- `avconvert --listPresets` OLIB TASHLANGAN; preset nomlari `--help` dan olinadi
  (`Preset640x480 … Preset3840x2160`, `PresetHighestQuality`, `PresetAppleM4A`), `--start` /
  `--duration` bilan kesish ishlaydi.
- **`afconvert` mp3 YOZMAYDI** (`ExtAudioFileSetProperty ('cfmt') failed ('fmt?')`) — shuning
  uchun mp3 so‘rovi halol rad etiladi, ffmpeg topilsa (`/opt/homebrew/bin`, `/usr/local/bin`)
  o‘sha ishlatiladi.
- **`mdls` Spotlight indeksiga bog‘liq** — hozir yaratilgan fayl uchun `(null)` qaytaradi;
  `mdimport -d2 -t` esa bog‘liq emas va `kMDItemDurationSeconds`/`PixelWidth` beradi.
- JXA’da **`$.AVURLAsset` KO‘RINMAYDI** — `$.NSClassFromString('AVURLAsset')` kerak, va
  `ObjC.import('CoreMedia')` `AVFoundation`dan OLDIN kelishi shart (aks holda `CMTimeGetSeconds`
  yo‘q). Media turlari xom satr: `'vide'`, `'soun'`.
- **ffmpeg’siz GIF ishlaydi**: `CGImageDestinationCreateWithURL(..., $('com.compuserve.gif'), n)`
  + `GIFDictionary`/`LoopCount`/`DelayTime`, kadrlar `copyCGImageAtTimeActualTimeError` bilan.
  O‘lchangan: 2 s, 640×480 videodan 12 kadrli 63 KB GIF.
- Dispatcher’larning o‘zi ham Mac’da yugurtirildi: `info` (3 sahifa, 600×600), `merge` (4 sahifa),
  `pick [0,2]` (2 sahifa), `to_images` (2 PNG), video `info` (2 s, 640×480, 50 fps), `frame`,
  `gif`. **Shu sinovda bitta teshik topildi:** yo‘q yoki buzuq fayl uchun AVFoundation xato
  BERMAYDI, `{"duration":0}` qaytaradi — ya’ni “0 soniyali video” degan yolg‘on. Endi trek ham,
  davomiylik ham bo‘lmasa JXA o‘zi xato qaytaradi (bu ham Mac’da tekshirildi).

**1. Yangi modul `lib/mac-file.js` va 5 yangi vosita (160 → 165).**

| iltimos (egasining gapi) | yangi vosita |
|---|---|
| “PDF’ni ikkiga bo‘l”, “PDF’larni birlashtir”, “PDF’ga parol qo‘y”, “rasmga aylantir”, “sahifalar tartibini o‘zgartir” | `pdf_action` (12 amal) |
| “rasmni kichraytir”, “jpg qil”, “qirqib ol”, “HEIC’ni jpg qil”, “bir nechta rasmni bir xil o‘lchamga” | `image_action` (7 amal, 40 faylgacha) |
| “videodan gif yasa”, “shu kadrni rasm qilib ol”, “videodan ovozni ajrat”, “kesib ol” | `media_convert` |
| “bu video qancha davom etadi”, “qanday o‘lchamda” | `media_info` |
| “bugun qancha vaqt Chrome’da o‘tirdim”, “eng ko‘p ishlatgan dasturim qaysi” | `screen_time` |

Har bir yozish amali natija faylini **diskdan QAYTA O‘QIYDI** (`fs.existsSync` + hajm > 100) —
“bo‘ldi” degan javob fayl yo‘q bo‘lsa tuzilma jihatdan mumkin emas. `jxaJson` JSON bo‘lmagan
javobni rad etadi (model uchun to‘qima natija yo‘q). Parol (`lock`/`unlock`) egasidan
so‘raladi — kod o‘zi parol o‘ylab topmaydi.

**2. QILA OLMAYDIGANLARI ochiq yozilgan** (har biri `ok:false` + o‘zbekcha sabab, test
qo‘riqlaydi): mp3 (ffmpeg’siz), PDF matnini redact qilish (qora to‘rtburchak ostida matn
QOLADI — shuning uchun umuman qilinmaydi), suv belgisi, fonni olib tashlash, rasm sifatini
“yaxshilash”, audio/video tezligi, videolarni qo‘shish, shovqinni tozalash, subtitr yopish,
stem ajratish. `image_action strip` FAQAT rang profilini oladi — **EXIF/GPS qoladi** va javobda
shu aytiladi (“tozaladim” demaydi).

**3. Dock joyi (`desktop_control`).** `dock_left` / `dock_right` / `dock_bottom` qo‘shildi:
AppleScript `set screen edge` haqiqiy Mac’da sinaldi va natija `get screen edge` bilan QAYTA
O‘QILADI — o‘zgarmagan bo‘lsa `ok:false`. Qolgan sozlama iltimoslari (tizim tili, klaviatura
tezligi, hotkey, avtomatik to‘g‘rilash, sichqoncha, ekran vaqti cheklovi) KOD bilan
o‘zgartirilmaydi: `open_settings_pane` bo‘limni ochadi va niyat izohi “o‘zgartirdim DEMA”
deb ogohlantiradi.

**4. Niyat lug‘ati: 325 → 423 niyat (97 yangi), 1544 → 1841 ibora (+297).** Yangi niyatlarning
yarmi vositasiz (`tool: ''`) — ta’lim, muomala, noaniq iltimoslar: ularga ish emas, JAVOB
kerak, va izohda nima qilmaslik kerakligi yozilgan (“nasihat o‘qima”, “o‘zboshimchalik bilan
ish qilma”, “uzun ro‘yxat o‘qima”). `run_command` niyati allaqachon bor edi — yangisini
qo‘shish o‘rniga unga uch ibora qo‘shildi (takror kalit saboqi, 1.22.0).

**5. Shablonlar va prompt.** Bosh ekranga 5 yangi toifa (30 shablon): PDF va hujjat, Rasm va
video, O‘rganish va matn, Ulanish va bulut, Vaqt va hisobot — 115 → **145 shablon, 25 toifa**.
Jarvis promptiga “FAYL VA MEDIA (1.23.0)” bo‘limi: har bir amal, har bir chegara va “natija
fayli diskdan qayta o‘qiladi” qoidasi bilan.

**6. Topilgan mayda xato: `parsePages('0')` BO‘SH massiv qaytarardi.** Bo‘sh massiv “0 ta
sahifa” degan ma’noni beradi — amal jimgina hech narsa qilmasligi mumkin edi. Endi bo‘sh
natija ham `null`, ya’ni “spec tushunilmadi”.

**Halol chegaralar (sinalmagan).** PDFKit, AVFoundation va `sips` yo‘llari haqiqiy Mac’da
yugurtirildi (yuqoridagi ro‘yxat), lekin **ilovaning ichidan emas** — terminaldagi `node`
jarayoni bilan; `screen_time` esa Full Disk Access talab qiladi va terminaldan sinab bo‘lmadi
(6.16 oxiridagi sabab: TCC JARAYON bo‘yicha). `pdf_action lock/unlock` haqiqiy parolli faylda
sinaldi, `from_images` esa faqat dispatcher darajasida. `avconvert` ning `trim`/`resize`
presetlari ro‘yxatdan olindi, har bir preset bilan haqiqiy konvertatsiya qilinmadi.
`screen_time` ning SQL so‘rovi `knowledgeC.db` ning tuzilmasiga bog‘liq — macOS yangilanishida
o‘zgarishi mumkin, o‘shanda vosita `ok:false` qaytaradi (soat to‘qimaydi).

Test: `test/kamchilik.test.js` (35 → **46 ta**) — 777 iltimos, 5 yangi vosita (TOOLS + impl +
UI yorlig‘i + prompt + danger belgisi), `parsePages`, yo‘q fayl uchun “bajardim” demaslik,
QILA OLMAYDIGAN 7 amalning rad etilishi, mp3 va EXIF chegaralari, `jxaJson` ning JSON
talabi, Dock joyining qayta o‘qilishi, 423 niyat/1841 ibora va har niyatning haqiqiy vositaga
ishora qilishi.

### 6.19 977 TA ILTIMOS O‘LCHANDI — 100 KAMCHILIK TUZATILDI (1.24.0)

Egasi: “yana kamchiliklarini top, 200 tasini qo‘sh”. 1.23.0 da ro‘yxat 777 ta iltimosda nol
kamchilik ko‘rsatardi; 977 ga uzaytirilganda darhol **100 ta** teshik chiqdi — 11-bo‘lim
saboqining **beshinchi** marta tasdiqlanishi.

| o‘lchov | iltimos | kamchilik |
|---|---|---|
| 1.23.0 yakuni | 777 | 0 |
| ro‘yxat 977 ga kengaytirildi | 977 | **100** (NOINT 85, MISS 15) |
| hozirgi holat | 977 | **0** |

Yangi 200 iltimos 20 toifada: ish (Word/Excel/taqdimot, imzo, sahifa raqami), uy (ovqat,
retsept, narx, yaqin dorixona), safar (viza, marshrut, parvoz, yuk ro‘yxati), sog‘liq (qadam,
ko‘z va bo‘yin mashqi), oila (tug‘ilgan kunlar, bu raqam kimning), pul (karta balansi, to‘lov,
obunalar), ijod (logo, rang kodi, shrift, hashtag, ssenariy, ekrandagi rang, reels), dars
(referat, masala, imlo, kartochka, imtihon rejasi), sotuv (mijozlar, prays, hisobot,
shartnoma), montaj (timeline bo‘shliqlari, klip tezligi), kamera (iPhone rasmlari, o‘xshash
rasm, fon rasmi, rasm olingan joy), xabar (guruhdan chiqish, chatni pin qilish), tizim (xotira,
startup, jurnal, nega yiqildi, uptime), dev (venv, branch, diff, xato jurnali, paket versiyasi,
API), audio (balans, kanalga bo‘lish, mikrofon darajasi va shovqini), kirish-qulaylik
(diktovka, VoiceOver, yopishqoq tugma, harakat, kursor, ovozli boshqaruv, ekran klaviaturasi),
fayl (yorliq, yashirish, iCloud joyi, tegli fayllar, raqamlash, turi bo‘yicha ajratish, faqat
o‘qish), vaqt (haftalik ko‘rinish, kalendarni ulash, ketma-ket kunlar, takrorlanuvchi tadbir),
xavf (2FA, brauzer izlari, qurilmalar, yo‘qolgan Mac, parol, kamera, qulf), o‘zi haqida
(nimani o‘rgandingiz, yangi versiya, sarf, o‘zingni tekshir).

**0. YANA AVVAL MAC’DA O‘LCHANDI, KEYIN KOD YOZILDI** (1.23.0 saboqi ikkinchi marta
qo‘llanildi). macOS 27.2.1, M3 Max. Eng muhim topilmalar:

| o‘lchandi | natija |
|---|---|
| `defaults write com.apple.universalaccess …` | **“Could not write domain … exiting”** — SIP himoyasi. Kirish-qulaylik sozlamalarini KOD BILAN YOQIB BO‘LMAYDI |
| `defaults read` (o‘sha domen) | ishlaydi: `stickyKey`=0, `slowKey`=0, `voiceOverOnOffKey`=0; `reduceMotion` kaliti hali YO‘Q (ya’ni o‘chiq) |
| `defaults read com.apple.HIToolbox AppleDictationAutoEnable` | 1 (diktovka yoqilgan) — o‘qish ishlaydi |
| `defaults read -g com.apple.mouse.scaling` / `trackpad.scaling` | 3 / 1.5 — global domen, **yozish ham mumkin** |
| `chflags hidden` + `ls -lO` | yashirish ishlaydi va TEKSHIRIB bo‘ladi |
| `chmod 444` + stat | faqat-o‘qish ishlaydi va tekshiriladi |
| `ln -s` | symlink yasaldi (Finder alias uchun Automation kerak — qilinmaydi) |
| `mdfind "kMDItemUserTags == 'Red'"` | ishlaydi; LEKIN yangi `xattr` bilan qo‘yilgan teg `mdls` da `(null)` — Spotlight indeksi kechikadi |
| `mdfind -onlyin ~/Desktop "kMDItemContentTypeTree == 'public.image'"` | 14 162 rasm — qidiruv ishlaydi |
| `~/Library/Logs/DiagnosticReports` | 30 ta `.diag`, **`.ips` YO‘Q**. `.diag` — JSON, 1-satri `{"timestamp":…,"bug_type":"226","os_version":"macOS 27.2.1 (26B131)"}` |
| `log show …` | **“(eval):log:1: too many arguments”** — `log` zsh’ning ICHKI buyrug‘i. `/usr/bin/log` to‘liq yo‘li bilan ishlaydi (predikat bilan ham) |
| `brctl quota` | “500795553 bytes of quota remaining in personal account” |
| `osascript "input volume of (get volume settings)"` | 66; `set volume input volume` ham ishladi |
| `screencapture -x -R x,y,1,1` + JXA `NSBitmapImageRep.colorAtXY(0,0)` | RGB oldi (182,202,207). Retina’da 1×1 so‘rov **2×2** png beradi |
| `mdls -name kMDItemLatitude` | ishlaydi; GPS bo‘lmasa `(null)` qaytadi |
| o‘rnatilgan dasturlar | **Word, Excel, PowerPoint ham, Pages, Numbers, Keynote ham YO‘Q** — faqat `/System/Applications/TextEdit.app`. `textutil -convert rtf` ishlaydi |
| Photos.app | bor, lekin AppleScript 5 soniyada javob bermadi (Automation ruxsati terminalda yo‘q) |
| sozlama havolalari | `com.apple.Accessibility-Settings.extension`, `com.apple.Lock-Screen-Settings.extension`, `com.apple.systempreferences.AppleIDSettings`, `com.apple.Keyboard-Settings.extension?Dictation` — hammasi ochildi |

Bir o‘lchov **auto-rejim tasniflovchisi tomonidan rad etildi** (`defaults write
com.apple.screensaver askForPasswordDelay` — xavfsizlik sozlamasi). Qayta urinilmadi va
chetlab o‘tilmadi: ekran qulfi uchun faqat BO‘LIM ochiladi.

**1. Yangi modul `lib/mac-sys2.js` va 10 yangi vosita (165 → 175).**

| iltimos (egasining gapi) | yangi vosita |
|---|---|
| “diktovkani yoq”, “voiceoverni yoq”, “harakatni kamaytir”, “kursorni sekinlashtir”, “ekran klaviaturasini ko‘rsat”, “ovoz balansini o‘rtaga qo‘y” | `access_setting` (12 sozlama) |
| “papkani yashir”, “yorliq yasa”, “faqat o‘qish qilib qo‘y”, “qizil tegli fayllarni ko‘rsat”, “ketma-ket raqamla”, “turi bo‘yicha ajrat”, “bo‘sh papkalarni o‘chir” | `file_manage` (9 amal) |
| “dastur nega yiqildi”, “jurnal faylini ko‘rsat”, “xatolik jurnalini o‘qi” | `crash_reports` (list, syslog) |
| “icloudda joy bo‘shat” | `icloud_status` |
| “mikrofon darajasini ko‘rsat”, “mikrofon shovqinini kamaytir” | `mic_level` |
| “wordda hujjat och”, “excelda jadval yasa”, “taqdimot tayyorla” | `office_doc` |
| “ekrandagi rangni ol” | `pick_color` |
| “rasm olingan joyni ayt” | `photo_place` |
| “tug‘ilgan kunlarni ro‘yxat qil”, “bu raqam kimning” | `contacts_extra` |
| “o‘zingni tekshir”, “yangi versiya bormi”, “qancha so‘rov sarfladim”, “nimani o‘rgandingiz” | `app_status` |

**2. SIP: “YOQDIM” DEYISH TUZILMA JIHATDAN MUMKIN EMAS.** `access_setting` SIP qulflangan
sozlama uchun HAR DOIM `ok:false, applied:false, verified:false, needs_user:true` qaytaradi:
hozirgi qiymatni `defaults read` bilan o‘qiydi, tegishli bo‘limni ochadi va “bir marta
o‘zingiz bosasiz” deydi. Test `com.apple.universalaccess` ga `write` chaqirig‘i YO‘Qligini
qo‘riqlaydi. Yagona istisno — `cursor_speed`/`trackpad_speed`: ular `-g` (global) domenda,
yoziladi va **qayta o‘qib** tekshiriladi (`verified`).

**3. Har bir fayl amali diskdan qayta o‘qiladi.** `hide/unhide` — `ls -lO` dagi `hidden`
bayrog‘i; `readonly/writable` — `stat` rejimi; `alias` — `lstat().isSymbolicLink()`;
`renumber` va `sort_by_type` — papkani qayta o‘qib AYNAN nechta fayl ko‘chganini sanaydi
(bir qismi bo‘lmasa “hammasini qildim” DEMAYDI); `empty_folders` — har papka o‘chganini
tekshiradi va faqat BO‘SH papkani o‘chiradi. Node `fs` BSD bayroqlarini bermaydi, shuning
uchun `ls` javob bermasa holat `null` qoladi — taxmin qilinmaydi.

**4. Halol chegaralar KODDA** (test qo‘riqlaydi): taqdimot fayli yasalmaydi (Keynote/PowerPoint
yo‘q — Google Slides ochiladi); hujjat RTF, jadval CSV bo‘lib yasaladi va buni ochiq aytadi;
ovozni kanallarga bo‘lish, shovqin tozalash, diagramma qo‘shish, imzo chekish, sahifa raqami,
2FA va kamerani kod bilan o‘chirish, brauzer cookie’sini tozalash — QILINMAYDI, bo‘lim
ochiladi va sabab aytiladi; `by_tag` topmasa “umuman yo‘q” deb QAT’IY aytmaydi (Spotlight
indeksi kechikadi); `photo_place` GPS bo‘lmasa joyni taxmin qilmaydi va joy NOMINI hech qachon
aytmaydi (internet geokodlash yo‘q); `crash_reports` hisobot bo‘lmasa sababni to‘qimaydi;
`app_status` ma’lumot ulanmagan bo‘lsa raqam qaytarmaydi; “mac xotirasini tozala” — RAM
tozalash kerak emas va mumkin emas, shuni aytadi.

**5. Ilovaning o‘z holati promptga ulandi.** `main.js` ctx’ga `appInfo()` qo‘shildi: versiya,
vosita/niyat/ibora soni, xotira sanoqlari, navbat, jurnal yo‘li, tarif va kunlik sarf,
yangilanish, ishlash vaqti, oxirgi ruxsat tekshiruvi. Ruxsatlar va sarf keshlanadi
(`lastPerms`, `lastUsage`) — `appInfo()` sinxron bo‘lishi kerak. Bilinmagan maydon `null`
qoladi.

**6. `calendar_add` kengaytirildi:** `repeat` (daily/weekly/monthly/yearly) va `all_day`.
Ikkisi ham AYRIM qadamda (`try` ichida) qo‘yiladi — macOS qabul qilmasa tadbirning O‘ZI
baribir qo‘shiladi; keyin `recurrence of ev` va `allday event of ev` QAYTA O‘QILADI,
tasdiqlanmasa `verified:false` va “takrorlanadigan qildim” DEYILMAYDI.

**7. Niyat lug‘ati: 423 → 523 niyat (100 yangi), 1841 → 2149 ibora (+308).** `show_log` kaliti
allaqachon bor edi (ilovaning o‘z jurnali) — yangisi `system_log` deb nomlandi va eski
yozuvning ustiga yozilmadi (1.22.0 takror-kalit saboqi ishladi, test uni ushladi).
`TASK_VERB` ga skanerdan chiqqan fe’llar qo‘shildi: `tanla`, `yashir`, `raqamla`, `yech`,
`tuz`, `sozla`, `tezlashtir`, `sekinlashtir` — “Hashtag tanla” shabloni shu sababdan ish deb
tanilmay turgan ekan. “branchni almashtir” `git_action` ga ULANMADI (u faqat o‘qiydi) —
`run_shell` ga, saqlanmagan o‘zgarishni oldin tekshirish shartini izohga yozib.

**8. Shablonlar va bo‘limlar.** Bosh ekranga 6 yangi toifa (36 shablon): Fayl tartibi, Kirish
qulayligi, Hisobot va holat, Hujjat va ish, Rang va ijod, Oila va rasm — 145 → **181 shablon,
31 toifa**. `PANES` ga uchta o‘lchangan bo‘lim: `appleid`, `lockscreen`, `dictation` (33 bo‘lim).

**Halol chegaralar (sinalmagan).** Barcha o‘lchovlar egasining Mac’ida terminaldagi `node`
jarayoni bilan qilingan — **ilovaning ichidan emas**. Terminalda Automation ruxsati yo‘q
(6.16 oxiridagi sabab), shuning uchun `contacts_extra` (Contacts AppleScript) va
`calendar_add` ning `repeat`/`all_day` qadamlari UCHIDAN-UCHIGA SINALMAGAN — ikkisi ham
javob kelmasa halol `ok:false`/`verified:false` qaytaradi. `pick_color` terminaldan ishladi,
lekin ilovada Ekranni yozib olish ruxsatiga bog‘liq. `office_doc` ning Word/Pages tarmog‘i
sinalmagan, chunki bu Mac’da o‘sha dasturlar yo‘q. `file_manage` ning `renumber`,
`sort_by_type`, `empty_folders` amallari haqiqiy papkada BAJARILMADI (egasining fayllarini
o‘zgartirmaslik uchun) — faqat halol rad etish yo‘llari tekshirildi. `/usr/bin/log` predikat
bilan ishladi; `crash_reports` ning `.ips` tarmog‘i esa sinalmagan, chunki bu Mac’da `.ips`
fayl yo‘q (faqat `.diag`).

Test: `test/kamchilik.test.js` (46 → **67 ta**) — 977 iltimos, 10 yangi vosita (TOOLS + impl +
UI yorlig‘i + `TOOL_NAMES` + danger belgisi), SIP domeniga yozilmasligi, “yoqdim” demaslik,
yo‘q fayl uchun “yashirdim” demaslik, Spotlight ogohlantirishi, `/usr/bin/log` to‘liq yo‘li,
`.diag` sarlavhasining o‘qilishi, iCloud/mikrofon/photo_place/app_status/contacts_extra
halolligi, `calendar_add` ning qayta o‘qishi, 523 niyat/2149 ibora va yangi niyatlarning
AYNAN qayerga ulangani, promptdagi SIP va Office chegaralari.

### 6.20 1187 TA ILTIMOS + OVOZ ROSTDAN CHIQDI + EGASINING OVOZI (1.25.0)

Egasi ikki iltimos berdi. **Birinchisi:** “yana kamchiliklarini top, 200 tasini qo‘sh va bu safar
kompyuterdan ovoz chiqib uni tekshirgin.” **Ikkinchisi** (ish o‘rtasida): “o‘sha klonlashtirgan
ovozimizni ElevenLabs’dan olib, ovozli buyruqlarni yozib, haqiqiy odam tovushi bilan qilsin.
ElevenLabs’da bir oylik limit tugab qoladi baribir.”

| o‘lchov | iltimos | kamchilik |
|---|---|---|
| 1.24.0 yakuni | 977 | 0 |
| ro‘yxat 1177 ga kengaytirildi | 1177 | **102** (NOINT 83, MISS 19) |
| klon ovoz iltimoslari qo‘shildi | 1187 | 0 |

11-bo‘lim saboqining **oltinchi** marta tasdiqlanishi: ro‘yxat uzaygan sari yangi teshik chiqadi.
Yangi 200 iltimos 20 toifada: ovoz (karnay, balans, qurilma), sog‘liq, ish, matn uslubi, xarid,
nazorat, fayl amallari, kod, montaj, ijtimoiy tarmoq, safar, oila, pul, tartib, ogohlantirish,
tezlik, shikoyat, o‘rganish, hujjat, noaniq iltimoslar.

**0. OVOZ ROSTDAN CHIQQANINI ISBOTLASH (egasining asosiy talabi).** Ilgari “ovoz chiqdi” degan
javob `say` buyrug‘i xato bermaganiga asoslanardi — bu ISBOT emas: ovoz o‘chirilgan bo‘lsa ham,
quloqchin ulangan bo‘lsa ham `say` muvaffaqiyat qaytaradi. Shuning uchun yo‘l **karnay → havo →
mikrofon** qilib qurildi: ovoz chalinayotganda mikrofondan yozib olinadi va jimlik bilan
solishtiriladi. Egasining Mac’ida (macOS 27.2.1, M3 Max) to‘rt xil usulda o‘lchandi:

| usul | jimlik | ovoz | farq |
|---|---|---|---|
| Swift AVAudioEngine (sinus ton) | 0.0031 | 0.0577 | **18.6×** |
| `say` + Swift yozuvchi | — | — | ~**40×** |
| JXA `AVAudioRecorder` metering | −44 dB | −20 dB | **+24 dB** |
| Yakuniy `sound_check` vositasi (Ping) | — | — | **+14.5 dB** |
| Yakuniy `sound_check` (gap) | −52.3 dB | −24.1 dB | **+28.2 dB** |
| `sound_check` ovoz O‘CHIRILGANDA | — | — | `heard:false` + sabab |

Topilgan haqiqatlar (hammasi haqiqiy Mac’da, taxmin emas):
- **JXA’dan `AVAudioRecorder` ishlaydi** — ilova ichida Swift kerak emas (`osascript -l JavaScript`,
  `$.AVAudioRecorder.alloc.initWithURLSettingsError`). `r.record` `false` qaytarsa — bu mikrofon
  RUXSATI yo‘qligi, boshqa xato emas.
- **AVAudioRecorder 44 baytli WAV sarlavha yozmaydi** — o‘lchangan offset **4096**. Shuning uchun
  `wavWindows` `data` bo‘lagini QIDIRADI, joyini taxmin qilmaydi (test shuni qo‘riqlaydi).
- `defaults write com.apple.sound.beep.sound` → **“Rep argument is not a dictionary”**: ogohlantirish
  ovozining TURINI kod bilan almashtirib bo‘lmaydi (halol rad etiladi).
- Chap/o‘ng ovoz balansi **SIP qulfida** — faqat bo‘lim ochiladi (`access_setting`).
- Bildirishnoma bazasi (`group.com.apple.usernoted`) **o‘qilmaydi** — sqlite3 “authorization denied”,
  `Assertions.json` “Operation not permitted”. Shuning uchun `notify_manage` HECH QACHON son
  qaytarmaydi.
- Finder AppleScript terminaldan **−1712 (taymaut)** beradi (Automation ruxsati JARAYON bo‘yicha) —
  `trash_restore` buni halol aytadi, “qaytardim” demaydi.

**1. Yangi modullar va 13 yangi vosita (175 → 188).**

| iltimos (egasining gapi) | yangi vosita |
|---|---|
| “ovoz chiqyaptimi tekshir”, “mikrofonni sinab ko‘r” | `sound_check` |
| “ovozni ellikka qo‘y”, “ogohlantirish ovozini pasaytir” | `sound_settings` |
| “xato ovozini chalib ber” | `play_sound` |
| **“mening ovozim bilan ayt”, “haqiqiy odam ovozida gapir”** | **`my_voice_say`** |
| **“shu matnni mening ovozimda yozib ber”, “reelsga ovoz”** | **`my_voice_file`** |
| **“ovoz limiti qancha qoldi”, “ovozim ishlayaptimi”** | **`my_voice_status`** |
| “bu papka qancha joy egallayapti”, “katta faylni bo‘l” | `file_tools` |
| “bu faylni kim ushlab turibdi” | `file_holder` |
| “savatdan reja.txt ni qaytar” | `trash_restore` |
| “matnda nechta so‘z bor”, “kirillga o‘gir” | `text_stat` |
| “bildirishnomalarni jim qil” | `notify_manage` |
| “tokioda soat necha” | `world_time` |
| “tartibga keltir”, “nima joy yeyapti” | `tidy_scan` |

**2. EGASINING KLONLANGAN OVOZI (`lib/eleven-tts.js`).** Edge va macOS `say` — sintetik ovoz;
egasi “haqiqiy odam tovushi” so‘radi va ovozi ElevenLabs’da allaqachon klonlangan. Modul
**yangi paket qo‘shmaydi** (Node’ning o‘z `https` moduli, 1-bo‘lim 5-qoidasi) va halolligi
KODDA:
- Kalit yo‘q → `why:'no_key'`, tarmoqqa HECH NARSA ketmaydi. Ovoz tanlanmagan → `no_voice`.
- Javob mp3 emas (ID3/MPEG imzosi yo‘q) → `not_audio`, “ovoz keldi” DEYILMAYDI.
- **Oylik limit** (egasi: “baribir tugab qoladi”) → `why:'quota'`: `main.js` dagi zanjir
  (`ttsOrder`) o‘zi **Edge → Mac** ga tushadi, ilova jim qolmaydi, sababi esa Sozlamalarda
  ko‘rinadi (`elevenWhyText`). `my_voice_say` esa bu holatda ok:false qaytaradi va `say_text`
  (Mac ovozi) ni taklif qiladi — “ovozingizda aytdim” degan yolg‘on tuzilma jihatdan mumkin emas.
- Kalit faqat `settings.json` da (shu Mac), jurnalga chiqmaydi (`mask()`), repoga kirmaydi.
- **ILOVA OVOZ KLONLAMAYDI** — klonlash ElevenLabs saytida qilinadi; `my_voice_setup` niyati
  shuni ochiq aytadi va “klonladim” demaydi.
- `my_voice_say` matnni klon ovozda sintez qilib **`sound_check` orqali chaladi**, ya’ni haqiqiy
  odam ovozi karnaydan chiqqani ham mikrofon bilan tasdiqlanadi (`heard`).

**3. Niyat lug‘ati: 523 → 638 niyat (115 yangi), 2149 → 2496 ibora (+347).** To‘rt kalit
allaqachon bor edi (`explain_code`, `month_compare`, `pronounce`, `scan_doc`) — yangilari
boshqa nom oldi (1.22.0 takror-kalit saboqi uchinchi marta ishladi). `TASK_VERB` ga skanerdan
chiqqan fe’llar qo‘shildi: `qaytar`, `bo‘l`, `solishtir`, `chal`, `o‘gir`, `nomla`,
`birlashtir` — “Savatdan qaytar” shu sababdan ish deb tanilmay turgan ekan.

**4. Shablonlar: 181 → 217 (31 → 37 toifa).** Yangi toifalar: Mening ovozim, Ovoz va karnay,
Fayl amallari, Savat va tartib, Matn va yozuv, Vaqt va dunyo.

**Halol chegaralar (sinalmagan).** 1.25.0 ning o‘n uchta vositasidan **o‘ntasi** egasining
Mac’ida haqiqatan ishga tushirildi (yuqoridagi o‘lchovlar) — lekin **terminaldagi `node`
jarayoni bilan, ilovaning ichidan emas**. Klonlangan ovoz yo‘li (`my_voice_say`,
`my_voice_file`, `my_voice_status`) esa **hali uchidan-uchiga sinalmagan**: ElevenLabs kaliti
bu konteynerda yo‘q va egasining Mac’idan kalit izlash tasniflovchi tomonidan rad etildi
(to‘g‘ri qaror — kalit izlash). Kalit kiritilgandan keyin birinchi urinishda tekshirilishi
kerak: (a) `eleven_multilingual_v2` modeli o‘zbek matnini qanday o‘qishi — model ro‘yxatida
o‘zbek tili rasmiy emas, shuning uchun talaffuz yoqmasa `elevenModel` ni almashtirish kerak;
(b) oylik limit tugaganda zanjirning Edge’ga tushishi (kod yo‘li testda, haqiqiy 429 javobi
bilan emas); (c) klon ovozdagi mp3 ni `afplay` bilan chalib mikrofon tasdiqlashi.

#### 1.25.1 — “QAYSI TILDA GAPIRYAPSAN?” (ovoz o‘zbekcha bo‘lmagan sabab topildi)

Egasi 1.25.0 ning ovozli hisobotini eshitib: **“qaysi tilda gapiryapsan o‘zbekcha
gapirsin”**. Javob o‘zbekcha YOZILGAN edi, lekin o‘zbekcha AYTILMAGAN. Sabab taxmin
qilinmadi — egasining Mac’ida o‘lchandi (macOS 27.2.1, 2026-12-09):

| o‘lchov | natija |
|---|---|
| `sound_check` dagi `say` chaqirig‘i | ovoz nomi (`-v`) BERILMAGAN — macOS standart INGLIZCHA ovozi o‘qigan |
| `mac-tts.pickVoice(voices, 'uz')` | **Albert (en-US)** — bu Mac’da turkcha/o‘zbekcha ovoz O‘RNATILMAGAN |
| Edge TTS (`uz-UZ-SardorNeural`, `uz-UZ-MadinaNeural`) | **ikkala endpoint ham HTTP 403** — Microsoft bu tarmoqdan ovoz bermaydi |
| Gemini TTS (`gemini-2.5-flash-preview-tts`) | **ishlaydi** (24 kHz xom PCM) |
| uzun hisobotning `say` bilan o‘qilishi | 17 s taymautda O‘LDIRILGAN → `played:false`, gapning dumi yo‘qolgan |

Ya’ni nuqson bitta emas, uchta: (a) ovoz nomi berilmagan; (b) berilsa ham bu Mac’da
o‘zbek ovozi yo‘q; (c) uzun gap kesilgan. Va eng muhimi — **Edge 403 bo‘lgani uchun
ilovaning asosiy o‘zbek ovozi shu Mac’da UMUMAN ishlamaydi**, demak zanjir har safar
Mac ovoziga tushib o‘zbek matnini inglizcha o‘qib bergan.

**Tuzatish.**
1. `lib/mac-sound.js` — `soundCheck` endi matnni AVVAL Edge’ning `uz-UZ-SardorNeural`
   ovozi bilan mp3 qiladi va `afplay` bilan chaladi (vaqtinchalik mp3 chalingach
   o‘chiriladi); Edge bo‘lmasa `say` ga tushadi, LEKIN `-v` bilan va javobda
   `voice_source` / `voice_note` bo‘ladi: ovoz tili `tr`/`uz` bo‘lmasa “talaffuz
   o‘zbekcha EMAS, «o‘zbekcha gapirdim» DEMA” deb ochiq yoziladi. `playMs` —
   fayl uchun 15 daqiqa, gap uchun uzunligiga qarab, ya’ni hisobot kesilmaydi.
2. `main.js` — `ttsToFile(text, lang)`: ilovaning HAQIQIY ovoz zanjiri
   (klon ovoz → Edge → **Gemini** → Mac) bilan sintez qilib faylga yozadi; Gemini xom
   PCM qaytargani uchun 44 baytli WAV sarlavhasi kodda yasaladi. `ctx.ttsFile` bo‘lib
   vositalarga uzatiladi.
3. `lib/mac-actions.js` — `sound_check({say})` endi o‘zi `say` ni chaqirmaydi:
   zanjirdan fayl oladi va o‘sha faylni chaladi, ya’ni **ilova gapiradigan ovozning
   AYNAN o‘zi** o‘lchanadi. Zanjir Mac ovoziga tushsa va u turkcha bo‘lmasa — javobda
   ogohlantirish; zanjir umuman ishlamasa sababi aytiladi (“aytdim” deb o‘tib ketmaydi).

**Egasi uchun amaliy xulosa:** shu Mac’da haqiqiy o‘zbek ovozi uchun uch yo‘ldan biri
kerak — (a) **o‘z Gemini kaliti** Sozlamalarda bo‘lsa zanjir Gemini ovozini oladi
(Edge 403 bo‘lsa ham ishlaydi); (b) **ElevenLabs klon ovozi** (o‘z ovozi — eng yaxshisi);
(c) System Settings › Accessibility › Spoken Content dan Turkish → **Yelda** ovozini
yuklash (sintetik, lekin internetsiz ishlaydi). Edge’ning 403’i tarmoqqa bog‘liq —
VPN bilan qaytishi mumkin.

Test: `test/kamchilik.test.js` (89 → **91 ta**) — Edge tartibi `say` dan OLDIN,
vaqtinchalik mp3 o‘chirilishi, `voice_source`/`voice_note`, zanjirning ulanishi,
Gemini PCM uchun WAV sarlavhasi.

#### 1.25.2 — PAST OVOZNI HAM TUSHUNADI + SO‘Z BILAN AYTILGAN SON

Egasi ikki iltimos berdi. **Birinchisi** — ovozli test o‘tkazildi (karnay→havo→mikrofon
zanjiri ishladi, 6 buyruq yozib olindi), buyruqlar ilovaning O‘Z tushunish qatlamidan
Mac’ning haqiqiy dastur ro‘yxati bilan o‘tkazildi; bunda **toza-signalli kamchilik** topildi
(ovoz sifatiga bog‘liq EMAS — yozib tekshirsa ham xato). **Ikkinchisi:** “odamning past
ovozini ham tushunadigan qilish kerak”.

**1. So‘z bilan aytilgan son o‘qilmasdi (`lib/intents.js` `extractParams`).** “Ovozni **ellik**
foizga tushir” → `set_volume`, lekin foiz BO‘SH; “soat **sakkizda**” → `reminder_add`, lekin
soat BO‘SH edi — `extractParams` faqat RAQAMNI (`\d`) o‘qirdi. Endi o‘zbekcha son-so‘zlar
0–100 oralig‘ida tanaladi (`UZ_ONES`/`UZ_TENS` + `uzSpokenInt`): “ellik foiz” → `percent=50`,
“o‘ttiz besh” → `35`, “yuz” → `100`, “soat sakkizda” → `clock=08:00`, “soat o‘n birda” →
`11:00`. Yolg‘on moslik yo‘q: “bir fayl och” bo‘sh (bir = artikl, foiz emas), chunki son
FAQAT `foiz/protsent/%` oldida yoki `soat` dan keyin olinadi; raqamli yo‘l o‘zgarmaydi.

**2. Past ovoz modelga kuchaytirib beriladi (`renderer/engines.js`).** `boostPcm16` shifti
**10× → 16×**: juda past gap (rms ~0.006) ilgari 10× bilan 0.04 ga chiqardi — Gemini uchun
hali jim; endi nishonga (0.13) yaqinlashadi. **Xavfsiz**, chunki bu FAQAT yozib olingan
gapga qo‘llanadi (jimlikka emas) va cho‘qqi `peakCeil` (0.95) bilan cheklangan — buzilish
(clipping) va xona shovqinining kuchayishi tuzilma jihatdan mumkin emas; oddiy ovoz
(rms ≳ 0.013) `targetRms/rms` bilan cheklanib o‘zgarmaydi. `AutoGain` (Live oqimi) ehtiyotkorroq:
**10× → 13×** (jim kadr rms < 0.004 da baribir kuchaymaydi).

**3. Gate “yumshoq yo‘li” biroz shovqinli xonada ham ishlaydi (`renderer/speech.js`).**
`softVoiced` ilgari faqat deyarli-mutlaq-jim xonada (noise ≤ `minFloor × 2.5`) past, shakli
aniq ovozni o‘tkazardi — real xonada ventilyator/ko‘cha shovqini bor. Endi **× 3**: biroz
shovqinli xonada ham past ovoz o‘tadi, lekin ROSTDAN shovqinli xonada (noise ≫ floor) baribir
o‘chadi — shakl sharti (`band`/`zcr`) va `loudEnough` himoya bo‘lib qoladi (gate shakli
o‘zgarmadi, ya’ni yon odam/radio kirmaydi).

**Halol chegara:** chegaralar va shiftlar `test/speech.test.js` da SINTETIK signallar bilan
o‘lchangan va o‘tdi (112 ok), lekin egasining xonasi va mikrofonida uchidan-uchiga SINALMAGAN
— Gemini kunlik limiti (429) tugagani uchun mikrofon yozuvini o‘sha kuni qayta transkripsiya
qilib bo‘lmadi. Yakuniy tasdiq egasining ovozi bilan kerak.

Test: `test/speech.test.js` (106 → **112 ok**) — past gap 10× dan ko‘proq kuchayishi, cho‘qqi
0.95 da qolishi, oddiy ovoz o‘zgarmasligi, soft yo‘lning 2.5→3× chegarasi; `lib/intents.js`
so‘z-son tuzatishi `extractParams` orqali (kamchilik testida emas, ichki tekshiruvda).

#### 1.25.3 — EGASINING OVOZLI TESTIDAN: BRAUZER BUZUQ EDI (jurnaldan isbot)

Egasi 1.25.2 ni o‘rnatib HAQIQIY ovozli test qildi: “YouTube’ga kir, hafta yangiliklar deb
qidir”. Ilova YouTube’ni ocholmay umumiy internet qidiruviga tushdi (kun.uz natijalari),
keyin bosishga o‘tib “ruxsat kerak — Maxsus imkoniyatlar” dedi (egasi: “men ruxsat
berganman-ku”). Sabab TAXMIN qilinmadi — **ilovaning o‘z jurnali** (`ai-suhbat.log`,
egasining Mac’ida) o‘qildi va aniq xatolar topildi:

| jurnaldagi xato | sabab (kodda) | tuzatish |
|---|---|---|
| `open_web` / `open_web_service`: **`The variable tabs is not defined (-2753)`** | `lib/mac-browser.js` `openUrl`: Chrome tarmog‘ida `tell window 1 to make new tab at end of tabs …` — `tabs` aniqlanmagan o‘zgaruvchi (macOS 27’da bu bir-qatorli `tell … to` shaklida ishlamaydi). Sayt ochish BUTUNLAY buzuq edi, shuning uchun model har safar `web_search` (umumiy qidiruv) yoki ekranga bosishga tushib ketardi | `make new tab with properties {URL:…}` (Safari tarmog‘idagidek — `tabs` ga murojaat yo‘q). Haqiqiy Mac’da `osacompile` bilan tasdiqlandi |
| `mail_search`: **`syntax error: Expected “end” but found “on” (-2741)`** | `lib/mac-comm.js`: `osaArgs` skriptni `on run argv … end run` ichiga o‘raydi, lekin skriptning O‘ZIDA yuqori darajali `on clean(t) … end clean` handler bor edi — handler ICHIDA handler bo‘lmaydi | tozalash inline qilindi (`text item delimiters` bilan bevosita), handler olib tashlandi. `osacompile` bilan tasdiqlandi |
| `click`: “ruxsat yo‘q — Maxsus imkoniyatlar” qayta-qayta | yuqoridagi `open_web` buzuq bo‘lgani uchun model brauzer JS (`click_web`/`fill_web`) o‘rniga EKRANGA bosishga tushardi — bu esa boshqa yo‘l. Asl sabab brauzer qatlami edi, Accessibility emas (egasi aslida bergan) | `open_web` tuzatilgach bu kaskad yo‘qoladi: model saytni ochib brauzer ichida ishlaydi, ekranga bosish shart emas |

**Qo‘shimcha ikki himoya (ishora, hech narsani bloklamaydi, `lib/understand.js`):**
1. **INKOR buyruq** (`negatedImperative`). Egasi “o‘sha tizimni **ochib bermang**” dedi — ilova
   baribir ochdi. Endi inkor-buyruq (-mang/-manglar/-masin/-masangiz, “…ib ber+ma/mang”, yoki
   ma’lum fe’l o‘zagi + ma) aniqlanadi va izoh beriladi: “bu ishni BAJARMA, qilmoqchi bo‘lsang
   to‘xta”. Yuqori aniqlik — “nima/hamma/tugma/qiyma/och” kabi so‘zlarga tegmaydi (test
   qo‘riqlaydi).
2. **Sayt ICHIDA qidirish** (`SITE_SEARCH_RE`). Tanish veb-xizmat (YouTube, Gmail…) aytilib
   “qidir/izla” bo‘lsa — izoh: o‘sha saytni `open_web` bilan ochib, `fill_web` bilan uning
   QIDIRUV MAYDONIGA yozib qidir, umumiy `web_search` ISHLATMA (boshqa saytdan natija beradi).

**Halol chegara:** ikkala AppleScript `osacompile` bilan egasining Mac’ida kompilyatsiyadan
o‘tdi (sintaksis/aniqlanmagan-o‘zgaruvchi xatolari endi mumkin emas), lekin uchidan-uchiga
ishlashi — Chrome’da varaq ochib, qidirib — ilovaning o‘zida, egasining Automation ruxsati
bilan sinalishi kerak: terminaldagi `node` jarayoni Chrome Automation ruxsatiga ega emas
(6.16 saboqi, TCC jarayon bo‘yicha).

Test: `test/understand.test.js` (43 → **47 ok**) — INKOR aniqlash + yolg‘on moslik yo‘qligi,
sayt-ichida-qidirish izohi, `open_web` da `at end of tabs` qaytmasligi, `mail_search` da ikkinchi
handler qolmasligi.

#### 1.26.1 — BRAUZERNING ASL ILDIZI: DINAMIK `tell` LUG‘ATSIZ QOLADI (-1700)

Egasi 1.26.0 ni o‘rnatib yana sinadi: “YouTube’ga kir … qidir” yana umumiy qidiruvga
tushdi. Jurnal (22:17): `open_web: … Can’t make " " into type type. (-1700)`. Ya’ni
1.25.3 dagi tuzatish -2753 ni -1700 ga almashtirgan, xolos — ikkalasining ILDIZI bitta:

**`tell application (item 1 of argv)` — dinamik murojaat.** osascript skriptni ishga
tushirishdan oldin kompilyatsiya qiladi; ilova nomi o‘zgaruvchida bo‘lsa Chrome’ning
AppleScript LUG‘ATI yuklanmaydi. Shunda `tabs` oddiy (aniqlanmagan) o‘zgaruvchi bo‘lib
qoladi (-2753), `tab` esa AppleScript’ning STANDART `tab` konstantasi — "\t" belgisi!
`make new tab` “yangi "\t" yasa” bo‘lib -1700 beradi («" " ni type’ga aylantirolmadim» —
o‘sha " " aslida tab belgisi). `osacompile` buni ko‘rmaydi, chunki dinamik tell’da u ham
atamalarni tekshirmaydi — 1.25.3 dagi “kompilyatsiyadan o‘tdi” isbot EMAS ekan (saboq).

Faylning ISHLAYDIGAN funksiyalari (`tabs()`) nomni statik yozadi (`"${esc(app)}"`) —
buzuqlari (openUrl, js, focusTab, closeTab — 9 joy) dinamik edi. Ya’ni `js` ustiga
qurilgan click_web/fill_web/read_page ham ishlamagan — “YouTube ichida qidir” shu
sababdan ham yiqilardi.

**Tuzatish:** 9 joyda `tell application (item 1 of argv)` → `tell application
"${esc(app)}"` (nom bizning BROWSERS ro‘yxatimizdan, foydalanuvchi matni emas); URL/JS
matni avvalgidek argv orqali. Statik nomli skriptlar egasining Mac’ida `osacompile`
bilan tasdiqlandi (endi lug‘at haqiqatan yuklanadi: OK-newtab, OK-js, OK-safari).
Qo‘shimcha: `openUrl` da **yiqilmas zaxira** — AppleScript xato bersa `open -b <bundle>
<url>` (LaunchServices; Automation ruxsati KERAK EMAS, fon rejimida `-g`), javobda
`via:'open'` bilan ochiq aytiladi. Test: understand.test.js +1 (dinamik tell taqiqi +
zaxira yo‘l mavjudligi).

**Halol chegara:** uchidan-uchiga (Chrome’da varaq ochilib qidirilgani) ilovaning o‘zida
sinalishi kerak — terminal `node` da Chrome Automation ruxsati yo‘q; `open` zaxira yo‘li
esa ruxsatsiz ham ishlaydi, shuning uchun endi “saytni ocholmadim” holati tuzilma
jihatdan deyarli mumkin emas.

#### 1.26.2 — QIDIRUV SAHIFADAN-TOPISHGA YOZILGAN: SAYT QIDIRUVI = QIDIRUV MANZILI

1.26.1 o‘rnatilgach egasi yana sinadi: sayt OCHILDI (1.26.1 tuzatishi ishladi — jurnalda
`open_web ok`), lekin “hafta yangiliklar” YouTube qidiruviga emas, **Chrome’ning
sahifadan-topish (Cmd+F) maydoniga** yozildi va ilova “qidirdim” deb yolg‘on aytdi.
Jurnal: `open_web ok → find_on_screen ok → press_keys ok → type_text ok → press_keys ok`
— model qidiruvni klaviatura bilan qilgan, Cmd+F esa sayt qidiruvi emas.

**Tuzatish — qidiruv MANZILI (uch qatlam):**
1. `lib/webapps.js` `SEARCH` — 35 xizmatning qidiruv URL shabloni (`{q}` o‘rniga
   URL-kodlangan so‘z): YouTube `results?search_query=`, Google, Maps, Gmail, Drive,
   Wikipedia, GitHub, Amazon, AliExpress, OLX, Uzum, Netflix, Twitch, SoundCloud,
   Pinterest, Instagram, TikTok, X, Freepik/Pexels/Unsplash/Envato, Kun.uz, Daryo… +
   `searchUrl(name, q)`. Sayt ichida qidirish = BITTA `open_web` — JS ruxsati ham,
   klaviatura ham, maydon topish ham kerak emas, natija sahifasi darhol ochiladi.
2. `lib/understand.js` sayt-ichida-qidirish izohi endi TAYYOR manzilni beradi
   (QIDIRUV_SOZLARI o‘rnini model to‘ldiradi) va Cmd+F’ni ochiq taqiqlaydi; shablon
   bo‘lmagan sayt uchun eski fill_web yo‘li + Cmd+F taqiqi.
3. `main.js` promptida “SAYT ICHIDA QIDIRISH” qoidasi: Cmd+F sayt qidiruvi uchun HECH
   QACHON; “qidirdim” deyishdan OLDIN read_page/current_url bilan natija sahifasini
   tekshirish SHART.

Test: understand.test.js 48 → 49 (izohda manzil + Cmd+F taqiqi; `searchUrl` kodlashi va
har SEARCH kaliti SERVICES’da borligi).

### 6.21 1387 TA ILTIMOS — «VAQTI YO‘Q ODAM» TO‘LQINI, 80 KAMCHILIK TUZATILDI (1.26.0)

Egasining so‘zi (1.25.3 kechasi): “ovozli buyurilishining sababi — insonning vaqti va
energiyasini tejash; gapirayotganda tushuntirishga vaqti yo‘q, mashinada bo‘lishi mumkin.
Uni yanada tushunarliroq, ongliroq qil, buyurilgan ish HAR QANDAY holatda bajarilsin.”
Shu talabdan 7-to‘lqin: ro‘yxatga aynan VAQTI YO‘Q odam aytadigan 200 qisqa gap qo‘shildi.

| o‘lchov | iltimos | kamchilik |
|---|---|---|
| 1.25.0 yakuni | 1187 | 0 |
| ro‘yxat 1387 ga kengaytirildi (10 toifa × 20) | 1387 | **80** (NOINT 51, MISS 29) |
| hozirgi holat | 1387 | **0** |

11-bo‘lim saboqining **yettinchi** tasdiqlanishi. Yangi 10 toifa: `kesik2` (ikki so‘zli
buyruqlar: “boshidan”, “shuni yop”), `eslat2`, `yolda` (mashinada/qo‘li band), `charchoq`
(“cho‘zma”, “so‘ramasdan qil”), `davom2` (“qolganini tugat”, “men uxlayman sen ishla”),
`vaziyat` (“bola uxlayapti sekin”, “majlisdaman”), `ertaga2` (keyinga qoldirish),
`ishxona`, `tezyordam`, `uyqu2`.

**Bu to‘lqinda YANGI VOSITA YO‘Q (ataylab).** Ish tunda, egasi uxlayotganda qilindi —
yangi Mac-vositani ovozli/ko‘rinadigan sinovsiz qo‘shish 1.21.1 saboqiga zid. Shuning
uchun barcha 80 teshik MAVJUD 188 vositaga yoki vositasiz (javob-niyat) ulanadi.

**1. 25 yangi niyat (638 → 663), +112 ibora (2496 → 2608).** Muhimlari:
- Holat-niyatlar (vositasiz, ijrochiga xulq ko‘rsatmasi): `no_explain` (“cho‘zma”, “faqat
  natijani ayt”), `full_autonomy` (“so‘ramasdan qil”, “o‘zing hal qil”), `busy_now`,
  `good_night`, `speak_it` (“ovozda ayt”), `not_working`, `cold_complaint`.
- Mavjud vositaga ulanganlar: `close_all`→whats_open (+quit_app zanjiri),
  `unfinished_list`→queue_status, `night_work`→system_toggle(caffeinate, “o‘zingdan ish
  to‘qima”), `quiet_please`→set_volume, `screen_off`→power_action, `uptime_q`→system_status,
  `unread_all`→mail_search, `last_msg_from`→messages_search, `work_hours`→screen_time
  (intent kaliti `screen_time` band edi — sozlama paneli niyati, takror-kalit saboqi),
  `plan_tomorrow`→calendar_events, `important_tasks`→reminders_list, `mark_note`/`ready_by`→
  reminder_add, `work_setup`→open_app, `reply_msg`→message_send, `start_over`→media_control,
  `continue_work` (vositasiz: “chala ishni top va TUGAT”).
- `watch_messages` (“muhim xabar bo‘lsa ayt”) — HALOL chegara: ilova fonda doimiy
  kuzatuv qila olmaydi, niyat izohi shuni aytishni va bir martalik tekshiruvni buyuradi.
- `ready_by` izohi ham halol: ilova yopiq bo‘lsa o‘zi ishga tusha olmasligini aytadi.

**2. 14 mavjud niyatga iboralar:** hands_free (“yo‘lda ketyapman”, “mashinadaman”,
“ekranga qarolmayman”, “qo‘lim band”), do_later (9 ta: “dushanbaga qoldir”, “bugun emas
ertaga”, “shoshilinch emas”…), keep_awake (“kompyuter o‘chib qolmasin”, “quvvat
tugamasin”), stop_now (“bo‘ldi yetarli”, “to‘xtat hammasini”), go_faster (“kech qoldim”,
“shoshyapman”), timer (“besh daqiqadan keyin ayt” — so‘z bilan son), force_quit (“qotib
qoldi”), next_event (“yig‘ilish qachon”), morning_brief (“uyg‘ondim”), date_today,
brightness_up (“yorug‘roq”), prev_track (“oldingisi”), close_window (“shuni yop”),
send_message (“javobini yozib yubor”).

**Halol chegara (sinalmagan):** hammasi lokal skaner va testlar bilan tekshirildi
(skaner 0/1387, intents top-1 93.2%, top-3 100%); yangi niyatlarning ijro yo‘llari mavjud
vositalar bo‘lgani uchun alohida Mac-sinov qilinmadi — ovozli uchidan-uchiga sinovni egasi
ertalab qiladi.

### 6.22 1607 TA ILTIMOS — BOSHQARUV VA OVOZ TO‘LQINI, 89 KAMCHILIK TUZATILDI (1.27.0)

Egasi: “yana 200 tadan ko‘p imkoniyatlarni tekshirib chiq, ovoz bo‘yicha muammolarni ham,
boshqaruvdagi muammolarni ham — hammasini tuzatib chiq”; ish o‘rtasida: “macbookda internet
yaxshi emas, o‘zingning ichingda ishlayver” — shuning uchun butun to‘lqin konteynerda qilindi,
Mac’da hech narsa sinalmadi (halol chegara pastda).

| o‘lchov | iltimos | kamchilik |
|---|---|---|
| 1.26.0 yakuni | 1387 | 0 |
| ro‘yxat 1607 ga kengaytirildi (11 toifa × 20) | 1607 | **89** (NOINT 71, MISS 18) |
| hozirgi holat | 1607 | **0** |

11-bo‘lim saboqining **sakkizinchi** tasdiqlanishi. Yangi 11 toifa: `oyna2` (aniq joylash:
yarimga, chorakka, boshqa stolga), `varaq` (tab boshqaruvi: pin, boshqalarini yopish,
yuklanishni to‘xtatish), `qidiruv2` (1.26.2 davomi — 20 saytda qidirish), `ovoz3` (eshitish
va javob shikoyatlari), `bosqich` (qadamma-qadam, tasdiq bilan, reja-avval), `sichqon`
(bosish/aylantirish), `matn2` (o‘chirish, qator, sana), `dok` (Spotlight, Launchpad,
panellar, menyular), `kutish` (jarayon nazorati), `aniq` (noto‘g‘ri bajarilgan ish
shikoyatlari), `ekran2` (ekran haqida savollar).

**1. 38 yangi niyat (663 → 701), +143 ibora (2608 → 2751).** Yangi vosita YO‘Q (1.21.1
saboqi — Mac’da sinab bo‘lmaydi): hammasi mavjud 188 vositaga yoki vositasiz javob-niyatga
ulanadi. Muhimlari:
- Oyna/varaq: `window_to_space` (halol: macOS’da to‘g‘ridan-to‘g‘ri buyruq yo‘q),
  `swap_windows`→arrange_windows, `stop_loading`→press_keys(Esc), `tabs_split`→menu_click.
- Bosish/matn: `double_click`, `open_nth` (ro‘yxatdan N-chisini read_web_page+click_web
  bilan), `delete_last` (tasdiqli), `new_line`, `goto_text_end`, `insert_date` (“sanani
  TO‘QIMA”), `caps_write`.
- Dok/tizim: `press_escape`, `spotlight_open`, `launchpad_open`, `panel_open`,
  `apple_menu`, `context_menu`, `sidebar_toggle` (menu_list bilan AVVAL ko‘rish sharti),
  `about_app`, `menubar_click`.
- Bosqich/nazorat (asosan vositasiz, ijrochiga xulq): `step_by_step`, `one_step`
  (tasdiqsiz keyingisiga o‘tmaslik), `plan_only` (reja ayt, BAJARMA), `which_step`,
  `redo_step`, `timeout_stop`, `still_working`, `why_slow`, `careful_mode`.
- Aniqlik shikoyatlari: `wrong_target` (to‘xtab, ortiqchasini yopib, qayta to‘g‘ri qilish),
  `what_did_you_do`, `verify_first` (“qilmagan ishni qildim deyish TAQIQ”).
- Ovoz: `reply_cut`, `false_hearing` (sezgirlikni «qattiq»qa o‘tkazishni taklif),
  `interrupt_rule`, `show_text_too`, `text_only`, `page_loaded` (dalil bilan “yuklandi”).
- 11 mavjud niyatga iboralar: move_window (chap/o‘ng yarim, chorak), tabs_close_others,
  pin_tab, mic_test (“eshityapsanmi meni”), spell_check, go_faster, queue_status,
  see_screen (7 ta ekran-savoli), read_page (sarlavha), scroll_down (“pastroqqa”),
  click_button (“yopish belgisi”).

**2. Dublikat varaq tuzatildi (`lib/mac-browser.js` `openUrl`).** Egasining skrinshotida
YouTube IKKI varaq bo‘lib ochilgan edi. Endi yangi varaqdan OLDIN o‘sha saytning (host,
www’siz) ochiq varag‘i qidiriladi: topilsa yangi manzil O‘SHA varaqqa yoziladi va u faol
qilinadi (`reused_tab: true`, javob izohida aytiladi), topilmasa yangi ochiladi. AppleScript
yiqilsa eski `open -b` zaxirasi o‘zgarishsiz qoladi — ya’ni eng yomon holatda ham sayt
ochiladi, shunchaki qayta ishlatishsiz.

**3. Uyg‘otuvchi so‘zsiz ANIQ buyruq (`main.js` `wake:check`).** Jurnalda ko‘ringan edi:
“uyg‘otuvchi so‘z emas, eshitilgani: «Chromeni yopib qo‘y»” — real buyruq tashlab
yuborilgan. Endi «Suhbat» deyilmagan bo‘lsa ham gap TEKSHIRILADI: qisqa (≤8 so‘z), niyat
lug‘atida ANIQ vositaga tushadigan va xavfsiz (risk `tasdiq` EMAS) buyruq qabul qilinadi
(`direct: true`, jurnalga “uyg‘otuvchi so‘zsiz ANIQ buyruq qabul qilindi” yoziladi).
Tasodifiy suhbat kirmaydi: niyatga tushmagan yoki uzun gap avvalgidek rad etiladi, xavfli
ish (o‘chirish, yuborish) esa baribir uyg‘otuvchi so‘zni talab qiladi.

**Halol chegaralar (sinalmagan).** Egasining ko‘rsatmasi bilan butun ish konteynerda
qilindi: `openUrl` qayta-ishlatish AppleScript’i Mac’da `osacompile` bilan ham sinalmagan
(statik tell, 1.26.1 qoidasiga mos; sintaksis xato bo‘lsa ham `open -b` zaxirasi ishlaydi,
ya’ni “sayt ochilmadi” holati qaytmaydi — faqat qayta ishlatish ishlamay qolishi mumkin);
wake’ning to‘g‘ridan-to‘g‘ri buyruq yo‘li ham faqat niyat-lug‘at darajasida tekshirildi,
haqiqiy ovoz bilan emas. Skaner 0/1607, intents top-1 93.5% / top-3 100%, understand 51,
kamchilik 91, tushunish 27 — hammasi 0 fail.

Test: `test/understand.test.js` (49 → **51 ok**) — openUrl’da `reused_tab` + host hisobi +
zaxira yo‘l; wake’da `direct` tarmog‘i + `tasdiq` va uzunlik qo‘riqlari + “chromeni yopib
qo‘y” niyatga tushishi + oddiy gap buyruq bo‘lmasligi.

### 6.23 1827 TA ILTIMOS — KUNDALIK HAYOT TO‘LQINI, 72 KAMCHILIK TUZATILDI (1.28.0)

Egasi (1.27.0 yetkazilgach): “Sen mendan ruxsat so‘ramasdan o‘zing ishlayvergin. Natijani
keyin menga aytasan. Juda ham ko‘p o‘zgarishlar qilgin.” Mac shu paytda OFLAYN (internet
yomon) — butun to‘lqin konteynerda, 1.27.0 bilan bir kunda.

| o‘lchov | iltimos | kamchilik |
|---|---|---|
| 1.27.0 yakuni | 1607 | 0 |
| ro‘yxat 1827 ga kengaytirildi (11 toifa × 20) | 1827 | **72** (NOINT 64, MISS 8) |
| hozirgi holat | 1827 | **0** |

11-bo‘lim saboqining **to‘qqizinchi** tasdiqlanishi. Yangi toifalar: `telefon2` (iPhone,
Bluetooth, monitor, AirPlay), `tartib2` (ish stoli/yuklanmalar tozalash), `vaqt2` (so‘z
bilan vaqt, “necha kun qoldi”), `savol2` (internet savollari), `muloqot2`, `montaj2`,
`xavf2` (qulf, ruxsatlar, virus, firibgar sayt), `tarjima2`, `hisob2` (og‘zaki hisob,
valyuta, birlik), `yozish2` (diktovka, matn tuzish), `fon2` (navbat, ustuvorlik, fon ishi).

**1. 27 yangi niyat (701 → 729), +119 ibora (2751 → 2870).** Yangi vosita YO‘Q. Muhim
halollik qoidalari KODDA (hint ichida): `virus_check` — ilova antivirus EMAS, “virus yo‘q”
kafolati TAQIQ; `privacy_who` — mikrofon/kamera ro‘yxatini kod o‘qiy olmaydi, faqat Privacy
bo‘limi ochiladi, “falon dastur ishlatyapti” to‘qilmaydi; `wifi_devices` — Mac tarmoqdagi
qurilmalarni ishonchli ko‘rmaydi; `site_safe` — kafolat berilmaydi; `app_trust` — spctl/
codesign FAQAT o‘qish; `send_to_phone` — raqam to‘qilmaydi; `old_downloads` — tasdiq bilan
SAVATGA; `dictate` — aytilgan AYNAN yoziladi. Boshqalari: ask_web, days_until, grammar_check,
synonym, translate_doc, compose_text (8 ibora: ariza, e’lon, post, bio, slogan…), lock_later,
last_logins, bt_connect, sort_files, queue_add/queue_clear/prioritize/do_in_order/
ready_when_back (navbat boshqaruvi), small_talk2, remember_me, pp_open_project, cuts_show,
video_compress. 14 mavjud niyatga iboralar: calculate (10 ta: og‘zaki qo‘shish, foiz,
o‘rtacha, birlik, soat farqi), currency, fast_lock, rewrite_formal, spell_check, daily_task,
close_all, morning_brief, still_working, date_today, tidy_up, count_files, device_battery,
iphone_mirror.

**2. Jarvis promptiga “ANIQLIK VA HISOBOT (1.28.0)” bo‘limi** — niyat tanilmaganda ham
ishlaydigan umumiy qoidalar: da’vodan oldin tekshirish, yozishdan oldin oynani aniqlash,
dublikat varaq ochmaslik (reused_tab), holat savollariga bir jumlali javob, “rejani ayt
lekin qilma” va “tasdiqlamaguncha o‘tma” rejimlari, xatoni yashirmaslik.

**Halol chegara:** hammasi konteynerda; skaner 0/1827, intents top-1 93.7% / top-3 100%,
understand 52, kamchilik 91, tushunish 27 — 0 fail. Mac’da hech narsa sinalmadi (oflayn edi).

Test: `test/understand.test.js` (51 → **52 ok**) — prompt bo‘limi qo‘rig‘i.

### 6.24 2047 TA ILTIMOS + OVOZ TAHLILI QATLAMI + 2 YANGI MAC VOSITASI (1.29.0)

Egasi: "sinov uchun imkon yo'q — Mac'dagi imkoniyatlarni ko'proq och, ovozni yaxshi analiz
qiladigan qil, ovozdagi kamchiliklarni tuzat." Mac hamon OFLAYN — butun to'lqin konteynerda.

| o'lchov | iltimos | kamchilik |
|---|---|---|
| 1.28.0 yakuni | 1827 | 0 |
| ro'yxat 2047 ga kengaytirildi (11 toifa × 20) | 2047 | **77** (NOINT 45, MISS 32) |
| hozirgi holat | 2047 | **0** |

11-bo'lim saboqining **o'ninchi** tasdiqlanishi. Yangi toifalar: `ovoz4` (eshitish tahlili),
`qurilma2` (batareya salomatligi, model, USB), `eshit2` (eshitish shikoyatlari), `javob2`
(javob ovozi), `holat2` (ilova ichki holati), `ekran3`, `fayl3`, `brauzer3`, `his2`
(muloqot), `reja2`, `ijod2` (montaj/YouTube).

**1. OVOZ TAHLILI QATLAMI — "meni qanday eshityapsan?" ga O'LCHANGAN javob.** Ilgari
eshitish shikoyatiga ilova taxmin bilan javob berardi. Endi zanjir:
- `renderer/speech.js` `SpeechGate` o'zi statistika yig'adi (`this.stat`): kadrlar,
  ovozli kadrlar, ochilishlar, majburiy ochilishlar, segmentlar, qisqa segmentlar,
  o'rtacha rms. Yangi **`report()`** metodi foizlarni hisoblab o'zbekcha TASHXIS beradi:
  "mikrofondan ovoz deyarli kelmayapti" (opens=0, voiced<2%), "ovozning ko'p qismi
  chegara ostida — sezgirlikni «sezgir»ga" (forced/opens>0.4), "qisqa shovqin bo'laklari
  ko'p" (short/segs>0.5), "chegara 3 marta pasaytirildi" (relaxed>=3), aks holda
  "eshitish me'yorida"; 50 kadrdan kam bo'lsa "kam o'lchov — xulosa chiqarishga erta".
- `renderer/app.js` Mic har 100 kadrda (~10 s) hisobotni `api.app.voiceStats` bilan
  yuboradi (gain bilan birga); `preload.js` → `voice:stats` IPC → `main.js` `lastVoice`
  keshi → `appInfo().voice`.
- `lib/mac-sys2.js` `appStatus` yangi tarmoq: `what:'hearing'|'voice'` — o'lchov
  bo'lmasa HALOL `ok:false` ("mikrofon ochilmagan... taxmin bilan tashxis aytmayman"),
  bo'lsa kadr/foiz/ochilishlar/gain/chegara + tashxis. `self_check` muammolar ro'yxatiga
  eshitish tashxisi ham qo'shiladi (me'yorida bo'lmasa).

**2. Ikki yangi vosita (188 → 190, `lib/mac-more.js`).** 1.21.1 saboqiga mos: FAQAT
isbotlangan primitiv (`system_profiler -json`, faqat o'qish, AppleScript yo'q):

| iltimos (egasining gapi) | yangi vosita |
|---|---|
| "qaysi mikrofon ishlayapti", "ovoz qayerdan chiqyapti" | `audio_info` (SPAudioDataType: qurilmalar, standart, sample rate) |
| "batareyam necha sikl bo'lgan", "batareya salomatligi" | `battery_health` (SPPowerDataType: sikl, holat, maksimal sig'im) |

Ikkalasi ham parse qilolmasa/ma'lumot kelmasa `ok:false` + o'zbekcha sabab — "to'qimaydi"
(test qo'riqlaydi). Batareya topilmasa (stol Mac) shuni aytadi.

**3. Niyat lug'ati: 729 → 747 niyat (18 yangi), 2870 → 2982 ibora (+112).** Muhimlari:
`hearing_report`→app_status(hearing), `audio_info_q`, `battery_health_q`, `stt_complaint`
(uzr bir jumla + o'lchov + lexicon tuzatish), `speech_cut_complaint`, `mic_mode_set`
(sezgirlikni egasi tanlaydi — "o'zgartirdim" dema), `hear_ability` (kafolat yo'q),
`tts_complaint` (ovoz manbalarini tushuntirish), `mac_model_q`, `usb_devices` (system_profiler
faqat o'qish), `power_usage_q` (vatt o'lchanmaydi — halol), `reset_app` (tasdiq),
`yt_stats` (Studio ochib O'QIYDI, raqam to'qimaydi), `keep_free` (kalendarni bloklay
olmaydi — halol), `tab_history_find`, `reopen_tab_q`, `current_site_q`, `page_links`.
27 mavjud niyatga iboralar (small_talk2 +10, see_screen +3, reply_cut, next_event...).

**4. Jarvis promptiga "ESHITISH VA QURILMA (1.29.0)" bo'limi** — hearing so'rovida
app_status chaqirish, o'lchovsiz taxmin taqiqi, yangi vositalarning halollik qoidasi.

**Halol chegaralar (sinalmagan).** Hammasi konteynerda: `system_profiler` chiqishi
haqiqiy Mac'da tekshirilmagan (maydon nomlari macOS hujjatidagi odatiy nomlar — kelmasa
vosita ok:false qaytaradi, ya'ni yolg'on tuzilma jihatdan mumkin emas); voice:stats
zanjiri va report() Node'da sintetik kadrlar bilan sinaldi, haqiqiy mikrofon bilan emas.
Skaner 0/2047, intents top-1 93.9% / top-3 100%, understand 54, kamchilik 91, speech 116,
tushunish 27, matn 47 — 0 fail.

Test: `test/speech.test.js` (112 → **116 ok**) — report() jim xonada "kelmayapti",
gapdan keyin "me'yorida"; `test/understand.test.js` (52 → **54 ok**) — voice:stats
zanjirining 5 nuqtasi va yangi vositalarning halolligi.

### 6.25 2267 TA ILTIMOS — XABAR, FINDER, KLAVIATURA VA DAVOM TO'LQINI (1.30.0)

Egasi: "yana davom et, keyingi to'lqinni ham qilavev". Mac hamon oflayn — butun to'lqin
konteynerda, 1.29.0 bilan ketma-ket.

| o'lchov | iltimos | kamchilik |
|---|---|---|
| 1.29.0 yakuni | 2047 | 0 |
| ro'yxat 2267 ga kengaytirildi (11 toifa × 20) | 2267 | **104** (NOINT 88, MISS 16) |
| hozirgi holat | 2267 | **0** |

11-bo'lim saboqining **o'n birinchi** tasdiqlanishi. Yangi toifalar: `xabar3` (Telegram
chuqur: reaksiya, kanal, o'qildi, jim), `finder2` (ko'rinish, yon panel, joyida ko'rsatish),
`tahrir2` (matnni qayta ishlash), `tugma2` (klaviatura amallari), `pochta2` (muhim/spam/eski
xat, imzo), `nazorat2` (uzun ish: qayta urinish, xatolar, tungi jadval), `xavf3` (shubhali
jarayon, sessiyalar, maxfiy rejim), `yozdir2` (diktovka tozalash), `sozlama2` (Dock hajmi,
trackpad, standart dastur), `bilim2` (xato kodi, tushuntirish), `davom3` (kontekstli davom:
"hammasi uchun shunday qil", "boshqa variant", "sekin tushuntir").

**1. 44 yangi niyat (747 → 791), +174 ibora (2982 → 3156).** Yangi vosita YO'Q (1.21.1
saboqi — Mac'da sinab bo'lmaydi): hammasi mavjud 190 vositaga yoki vositasiz javob-niyatga
ulanadi. Muhim halollik qoidalari hint ichida:
- Telegram chuqur ishlari (`msg_react`, `mark_read`, `mute_chat`, `tg_channel_post` [tasdiq])
  — ekran orqali, har qadam KO'RIB tasdiqlanadi, "qildim" faqat natija ko'ringanda.
- `suspicious_proc`→top_processes: jarayon nomidan virus XULOSASI chiqarilmaydi;
  `logout_sessions`/`private_mode` — har xizmatning O'Z sahifasi ochiladi, "chiqardim" faqat
  sahifada ko'rinsa; `kbd_backlight` — yoritish kodidan boshqarilmaydi, halol aytiladi.
- `dock_size`→run_shell (`defaults write com.apple.dock tilesize` + `killall Dock` + qayta
  o'qish); `reveal_file` mavjud niyatga qo'shildi (dublikat kalit testda ushlanib birlashtirildi).
- Kontekstli davom niyatlari vositasiz (`apply_all`, `skip_next`, `another_variant`,
  `make_bigger`, `say_again`, `explain_slow`, `nudge`) — ijrochiga oldingi ish kontekstidan
  foydalanish ko'rsatmasi, taxmin taqiqi bilan.
- `dictate_punct`/`dictate_clean`→type_text: punktuatsiya aytilganda belgi qo'yiladi,
  "ehm/anaqa" tozalanadi — lekin MAZMUN o'zgartirilmaydi.
29 mavjud niyatga iboralar (privacy_who +3, dictate +3, still_working +2, ask_web +2,
keyboard_layout +2, show_hidden, file_size, zip_files, spell_check, new_line, read_email,
unsubscribe, do_in_order, prioritize, unfinished_list, lock_screen, last_logins, app_trust,
keychain_pass, two_factor, memory_delete, delete_last, compose_text, go_faster,
what_did_you_do, open_nth, wrong_target, stop_now, full_autonomy).

**Halol chegara:** hammasi konteynerda; skaner 0/2267, intents top-1 94.1% / top-3 100%,
kamchilik 91, understand 54, tushunish 27, matn 47, speech 116 — 0 fail. Mac'da hech narsa
sinalmadi (oflayn edi); yangi niyatlar faqat mavjud vositalarga ulangan.

### 6.26 2487 TA ILTIMOS — KALENDAR, ZAXIRA, MASLAHAT VA ULASHISH TO'LQINI (1.31.0)

Egasi: "Davom et". Mac hamon oflayn — butun to'lqin konteynerda, 1.30.0 bilan ketma-ket.

| o'lchov | iltimos | kamchilik |
|---|---|---|
| 1.30.0 yakuni | 2267 | 0 |
| ro'yxat 2487 ga kengaytirildi (11 toifa × 20) | 2487 | **103** (NOINT 90, MISS 13) |
| hozirgi holat | 2487 | **0** |

11-bo'lim saboqining **o'n ikkinchi** tasdiqlanishi. Yangi toifalar: `taqvim3` (to'qnashuv,
bo'sh kun, tadbir izohi), `rasm3` (skrinshot va rasm amallari), `musiqa2`, `yangilik2`
(yangiliklar, bayram, kurs, ob-havo), `telefon3` (Find My, Continuity), `shortcut2`
(avtomatlashtirish), `arxiv2` (Time Machine, iCloud, versiyalar), `qaror` (tanlov maslahati),
`mehmon` (ulashish), `kod2` (dasturchi chuqur), `tozalik` (texnik xizmat).

**1. 47 yangi niyat (791 → 838), +186 ibora (3156 → 3342).** Yangi vosita YO'Q (1.21.1
saboqi): hammasi mavjud 190 vositaga yoki vositasiz javob-niyatga ulanadi. Muhim halollik
qoidalari hint ichida:
- `cal_conflict`→calendar_events: to'qnashuvni vaqtlardan O'ZI hisoblaydi, taxmin qilmaydi;
  `event_note` — tadbir izohini kod yoza olmaydi, ekran orqali va faqat KO'RIB tasdiqlanadi.
- Yangiliklar/bayram/sport/ob-havo → web_search: sarlavha MANBASI bilan, sana/hisob/natija
  TO'QILMAYDI; `find_iphone`→open_app: Find My ekranidan O'QIYDI, joy nomini to'qimaydi.
- `daily_auto`/`power_alert`/`sched_shutdown` — ilova yopiq bo'lsa o'zi ishga tusha olmaydi,
  fonda doimiy kuzatuv yo'q, `pmset repeat` root talab qiladi: uchchalasi ham HALOL aytadi
  va Shortcuts Automation / Settings yo'lini ko'rsatadi.
- Zaxira turkumi: `backup_disk_q`/`backup_size_q`→time_machine (son ko'rinmasa to'qimaydi),
  `old_backups_q` — `tmutil delete` XAVFLI, qilinmaydi; `tm_off` tasdiq bilan faqat bo'lim
  ochadi; `icloud_file_q` — kod aniq ayta olmaydi, taxmin taqiqlangan.
- `qaror` turkumi vositasiz: `which_choice` (BITTA tavsiya, sabab bilan), `pros_cons`
  (fakt bilmasa web_search, to'qimaydi), `compare_opts`, `best_three`, `order_advice`.
- `share_link` — havola TO'QILMAYDI, kim ko'rganini Mac bilmaydi (halol); `file_password` —
  PDF'ga pdf_action lock, boshqa faylga macOS parol qo'ymaydi (halol); `delivery_check` —
  "yetib bordi" faqat ilovada belgini KO'RIB.
- Dev: `env_file_check` — kalit QIYMATLARI o'qilmaydi/ko'rsatilmaydi; `db_migrate` [tasdiq];
  `tail_log` — doimiy oqim yo'qligini ochiq aytadi; `outdated_deps` faqat o'qish.
- Tozalik: `app_leftovers` [tasdiq, SAVATGA], `lang_cleanup` — til fayllarini o'chirish
  imzoni buzadi, TAVSIYA ETILMAYDI; `old_ios_backups`/`mem_hog`/`sys_data_q` faqat o'qish.
27 mavjud niyatga iboralar (previous_version +4, screenshot +2, weather +2, you_decide +2,
month_events, next_event, move_event, image_resize, compare_files, image_to_jpg, count_files,
image_rotate, photo_wallpaper, iphone_photos, send_to_phone, hotkey_change,
time_machine_start, project_backup, file_size, port_kill, read_file, explain_error,
cache_size, clean_downloads, unused_apps, dupe_files, tidy_up).

**Halol chegara:** hammasi konteynerda; skaner 0/2487, intents top-1 94.4% / top-3 100%,
kamchilik 91, understand 54, tushunish 27, matn 47, speech 116 — 0 fail. Mac'da hech narsa
sinalmadi (oflayn edi); yangi niyatlar faqat mavjud vositalarga ulangan.

### 6.27 2707 TA ILTIMOS — HUJJAT, OBUNA, OVQAT, TERMINAL VA ALOQA TO'LQINI (1.32.0)

Egasi: "Davom et". Mac hamon oflayn — butun to'lqin konteynerda, 1.31.0 bilan ketma-ket.

| o'lchov | iltimos | kamchilik |
|---|---|---|
| 1.31.0 yakuni | 2487 | 0 |
| ro'yxat 2707 ga kengaytirildi (11 toifa × 20) | 2707 | **106** (NOINT 97, MISS 9) |
| hozirgi holat | 2707 | **0** |

11-bo'lim saboqining **o'n uchinchi** tasdiqlanishi. Yangi toifalar: `hujjat3` (shablon,
format, uslub, ajratish), `montaj3` (sinxron, rang, proxy, bo'shliqlar), `obuna`
(obunalar, tariflar, cheklar), `safar2` (poyezd, viza, marshrut, sug'urta), `ovqat`
(retsept, kaloriya, menyu, xarid ro'yxati), `uxlash` (Night Shift, kechiktirilgan uxlatish),
`oqish` (kitob, atamalar, audiokitob), `raqam` (hisob, CSV, diagramma, budjet), `brauzer4`
(xavfsizlik va sozlamalar), `terminal2` (brew, PATH, cron, hash), `aloqa` (kontaktlar,
bloklash).

**1. 58 yangi niyat (838 → 896), +219 ibora (3342 → 3561).** Yangi vosita YO'Q. Muhim
halollik qoidalari hint ichida:
- `fill_template` — shablondagi yetishmagan ma'lumot (ism, sana, summa) EGASIDAN so'raladi,
  TO'QILMAYDI; `extract_items`→read_text_file — o'qimasdan ajratish taqiqi.
- Montaj niyatlari (`close_gaps`, `trim_intro`, `use_proxy`, `pp_denoise`) — Premiere'da
  ekran orqali, "qildim" faqat natija KO'RINGANDA; `color_grade`/`route_time` yangi emas —
  dublikat kalit chiqdi (quyida).
- Obuna: `sub_downgrade`/`sub_card_q` — pul bilan bog'liq, EGASI qiladi, karta TO'QILMAYDI;
  `sub_price_q`/`free_alt`→web_search MANBA bilan; `appstore_subs`→open_app ekrandan O'QIB.
- `night_shift`→system_toggle (verified bo'lmasa halol); `sleep_later`→timer_set — ilova
  ochiq bo'lishi shartligi aytiladi; `sleep_health_q` — Mac uyquni O'LCHAMAYDI (halol).
- `calorie_q` — aniq shaxsiy norma tibbiy ish ekani aytiladi, ko'rsatma berilmaydi;
  `budget_split`/`jetlag_tips` — maslahat, kafolat yo'q.
- `browser_pass_q` — ilova parollarni O'QIMAYDI (shu javobning o'zi); `browser_reset`
  [tasdiq]; `browser_setting`/`site_notifications` — sahifa ochiladi, "o'zgartirdim" taqiq;
  `block_site` — hosts root talab qiladi, QILINMAYDI, Screen Time ko'rsatiladi.
- `sudo_nopass` — XAVFSIZLIKKA ZID, ilova buni QILMAYDI va sababini tushuntiradi (pam_tid
  muqobili ko'rsatiladi); `path_add` [tasdiq] — zshrc'ga yozishdan oldin qator ko'rsatiladi;
  `env_file_check` o'rniga emas — `shell_history`/`cron_list`/`file_hash`/`brew_check`
  FAQAT o'qish.
- `contact_edit` — yangi raqam EGASIDAN olinadi; `block_number` — bloklash iPhone'da,
  "blokladim" taqiq; `wa_check` — Mac tekshira olmaydi (halol); `number_who`→contacts_extra
  — internetdan shaxs aniqlashga urinilmaydi.
27 mavjud niyatga iboralar (my_subscriptions +4, calculate +4, find_recipe +3,
book_advice +3, summarize_article +2, sign_pdf, pdf_merge, pdf_reorder, word_count,
av_sync, price_calc, mail_find, visa_info, packing_list, keep_free, do_not_disturb,
keep_awake, kbd_backlight, continue_work, night_schedule, add_chart, discount_q,
tab_history_find).

**2. DUBLIKAT KALIT SABOQI BESHINCHI MARTA — endi IKKITA birdan.** `color_grade` va
`route_time` allaqachon bor edi (251/377-qatorlar); yangi yozuvlar eski iboralarni JIMGINA
yeb qo'ydi — skanerning o'zi ushladi (5 eski iltimos birdan NOINT/MISS bo'lib qoldi:
"rang berishni boshla", "yo'lda qancha vaqt ketadi"...). Yangi INTENTS yozuvlari o'chirilib,
yangi iboralar ESKI bloklarga ko'chirildi (eski vositalar — adobe_do, open_web_service —
qoldi). Saboq: yangi kalit qo'yishdan oldin grep SHART; skaner regressiyani darhol
ko'rsatadi.

**Halol chegara:** hammasi konteynerda; skaner 0/2707, intents top-1 94.6% / top-3 100%,
kamchilik 91, understand 54, tushunish 27, matn 47, speech 116 — 0 fail. Mac'da hech narsa
sinalmadi (oflayn edi); yangi niyatlar faqat mavjud vositalarga ulangan.

### 6.28 2927 TA ILTIMOS — VIDEO, TIL, KARYERA, BOLA VA TAQDIMOT TO'LQINI (1.33.0)

Egasi: "Davom et". Mac hamon oflayn — butun to'lqin konteynerda, 1.32.0 bilan ketma-ket.

| o'lchov | iltimos | kamchilik |
|---|---|---|
| 1.32.0 yakuni | 2707 | 0 |
| ro'yxat 2927 ga kengaytirildi (11 toifa × 20) | 2927 | **108** (NOINT 100, MISS 8) |
| hozirgi holat | 2927 | **0** |

11-bo'lim saboqining **o'n to'rtinchi** tasdiqlanishi. Yangi toifalar: `video2` (ko'rish:
tezlik, orqaga, obuna), `til2` (til o'rganish: grammatika, IELTS, dialog, tarjimon rejimi),
`ish2` (karyera: rezyume, intervyu, bayonnoma, grafik), `uy2` (ro'zg'or: dog', texnika xatosi,
ijara, ro'yxat), `sovga` (sovg'a, tabrik, ssenariy), `moliya2` (qarz, harajat, komissiya,
soliq), `bola` (multfilm, o'yin, xavfsiz qidiruv, ism), `matn3` (registr, saralash, dedup,
JSON/sana/telefon formati), `xato2` (disk/kamera/wifi/sichqoncha nosozligi, safe mode),
`taqdimot` (slayd rejasi, nutq, Google Slides), `salomatlik2` (mashq, sport kundaligi, stress).

**1. 63 yangi niyat (896 → 959), +213 ibora (3561 → 3774).** Yangi vosita YO'Q (1.21.1
saboqi — Mac oflayn): hammasi mavjud 190 vositaga yoki vositasiz javob-niyatga ulanadi.
Muhim halollik qoidalari hint ichida:
- Video: `playback_speed`/`video_seek`/`video_back`→press_keys (YouTube qisqartmalari,
  natija EKRANDAN ko'rib tasdiqlanadi), `channel_sub`→click_web (kirilmagan bo'lsa halol,
  parol yozilmaydi).
- Til: `lang_level_q` — bitta suhbatdan ANIQ daraja aytib bo'lmaydi (halol);
  `live_interpreter` — tarjimon rejimi, mazmunga qo'shmaslik; `ielts_prep` — ball kafolati yo'q.
- Karyera: `resume_update` — tajriba/sana TO'QILMAYDI, mavjud rezyume o'qiladi;
  `job_search`→web_search MANBA bilan; `meeting_minutes` — o'qimasdan bayonnoma to'qilmaydi.
- Ro'zg'or: `stain_q` — mato zarari kafolati yo'q, avval ko'rinmas joyda sinash;
  `appliance_error`→web_search model bilan, elektr ochish taklif qilinmaydi;
  `rent_search`→open_web OLX qidiruvi, narx to'qilmaydi; `check_list`→notes_search —
  topilmasa «ro'yxat topilmadi».
- Moliya: `invest_q` — ilova moliyaviy maslahatchi EMAS, kafolat yo'q; `debt_list`/
  `expense_track`→note_add — summa to'qilmaydi, yozuv bo'lmasa «qancha sarfladim»ga halol
  javob; `transfer_fee_q`/`gov_finance_q`→web_search MANBA bilan.
- Bola: `kids_history_q`→screen_time — OCHIQ tekshiruv, yashirin kuzatuv o'rnatilmaydi;
  `safe_search` — kalitni EGASI bosadi, «yoqdim» taqiq; `name_meaning`→web_search MANBA bilan.
- Matn: `text_case`/`text_clean`/`list_ops`/`text_transform`/`format_fix` — FAQAT so'ralgan
  amal, mazmun/qiymatlar o'zgartirilmaydi; buzuq JSON taxmin bilan tuzatilmaydi.
- Nosozlik: `disk_trouble`→run_shell faqat o'qish, FORMATLASH taqiq; `safe_mode_q` — kod
  yoqib bera olmaydi, qadamlar aytiladi; `wifi_trouble`→net_info O'LCHAB keyin aytadi.
- Taqdimot: `slide_plan`/`speech_text` — statistika web_search MANBA bilan, to'qilmaydi;
  `slides_open`→open_web_service «tayyor» faqat ekranda ko'ringanda.
- Salomatlik: `workout_plan`/`stress_q` — shifokor emas, tibbiy da'vo yo'q;
  `run_log`→note_add o'qib javob beradi.
13 mavjud niyatga iboralar: gift_idea +4, saving_plan +2, play_music («davomini qo'y»),
grammar_check, synonym, compose_text («arizasini yoz»), budget_split, breath_exercise,
free_alt («o'rniga nima ishlatsam»), why_crashed («doim yopilib qolyapti»).

**Halol chegara:** hammasi konteynerda; skaner 0/2927, intents top-1 94.8% / top-3 100%,
kamchilik 91, understand 54, tushunish 27, matn 47, speech 116 — 0 fail. Mac'da hech narsa
sinalmadi (oflayn edi); yangi niyatlar faqat mavjud vositalarga ulangan.

### 6.29 3147 TA ILTIMOS — DIN, AVTO, RASMIY, HAYVON, TRANSPORT, BIZNES VA SMART UY TO'LQINI (1.34.0)

Egasi: "Davom et". Mac hamon oflayn — butun to'lqin konteynerda, 1.33.0 bilan ketma-ket.

| o'lchov | iltimos | kamchilik |
|---|---|---|
| 1.33.0 yakuni | 2927 | 0 |
| ro'yxat 3147 ga kengaytirildi (11 toifa × 20) | 3147 | **127** (NOINT 106, MISS 21) |
| hozirgi holat | 3147 | **0** |

11-bo'lim saboqining **o'n beshinchi** tasdiqlanishi. Yangi toifalar: `din` (namoz vaqtlari,
qibla, hayit, duo, masjid), `avto` (jarima, tirbandlik, shina, guvohnoma, parkovka), `rasmiy`
(pasport, propiska, ma'lumotnoma, notarius, sud, subsidiya), `xarid2` (qaytarish, promokod,
originallik, savat, kafolat), `hayvon` (boqish, emlash, veterinar, o'simlik parvarishi),
`musiqa3` (metronom, dars, tabiat tovushlari), `munosabat` (uzr, yarashish, rad etish, ta'ziya),
`transport` (metro, avtobus, yo'l haqi, bagaj), `biznes` (narx, soliq, narxnoma, hamkorlik),
`gadjet` (tanlash, taqqoslash, trade-in), `smartuy` (ulash, Home.app, sahna, smart xarid).

**1. 85 yangi niyat (959 → 1044), +274 ibora (3774 → 4048).** Yangi vosita YO'Q (1.21.1
saboqi — Mac oflayn): hammasi mavjud 190 vositaga yoki vositasiz javob-niyatga ulanadi.
Muhim halollik qoidalari hint ichida:
- Din: `dua_q`/`eid_date_q` — diniy matn va bayram sanasi faqat web_search MANBA bilan,
  TO'QILMAYDI; `qibla_q` — yo'nalish taxmin qilinmaydi; `mosque_near`/`parking_near`/
  `vet_near`/`car_wash_near` — Maps qidiruvi ochiladi, joy nomi va narx to'qilmaydi.
- Avto/rasmiy: `car_fine_check` — rasmiy sayt ochiladi, raqamni EGASI kiritadi, "jarima
  yo'q" sahifani o'qimay aytilmaydi; `gov_doc_q` (15 regex: pasport, ID, propiska, boj,
  imzo, sud, INN, nikoh, subsidiya, harbiy...) — tartib my.gov manbasidan, muddat/narx/
  hujjat ro'yxati TO'QILMAYDI; `biz_tax_q`/`cash_register_q` — soliq stavkasi faqat rasmiy
  manbadan, ilova soliq maslahatchisi emas.
- Xarid: `authenticity_q`/`pay_safe_q` — original/xavfsiz deb KAFOLAT berilmaydi, belgilar
  sanab beriladi; `add_to_cart` — "qo'shdim" faqat natija QAYTA O'QILGANDA; `promo_code_q`
  — "ishlaydi" deb kafolat yo'q; `buy_or_wait_q` — narx bashorati qilinmaydi.
- Hayvon/o'simlik: `pet_sick_q`/`plant_sick_q` — ilova veterinar/agronom EMAS, ko'rmasdan
  tashxis yo'q; `plant_photo_id` — rasmdan aniqlashni ISHONCHLI qila olmasligi halol
  aytiladi; `plant_schedule` → reminder_add QAYTA O'QIB tasdiqlanadi.
- Munosabat: matn niyatlari (`condolence_text`, `polite_decline_text`, `teacher_msg`,
  `leave_group_text`) — ism/fakt EGASIDAN, yolg'on sabab yozilmaydi, yuborishni EGASI
  tasdiqlaydi; maslahat niyatlari qisqa (nasihat cho'zilmaydi), natija kafolatlanmaydi.
- Transport: `bus_arrival_q` — ilovada jonli ma'lumot YO'Qligi halol aytiladi, Maps
  ochiladi; `fare_q`/`transit_hours_q` — tarif/soat MANBA va sana bilan.
- Biznes: `sales_report_make`/`price_list_make` → office_doc (CSV, Excel yo'qligi ochiq
  aytiladi), raqamlar EGASIDAN; `brand_name_idea` — "nom bo'sh" deb kafolat berilmaydi.
- Gadjet: `gadget_pick`/`gadget_compare` — model/narx web_search MANBA bilan, "eng
  yaxshisi" kafolati yo'q; `gadget_tradein_q` — OLX e'lonlaridan oraliq, narx to'qilmaydi.
- Smart uy: `home_app_control`/`smart_scene` → open_app (Home.app macOS'da bor) — "o'chirdim"/
  "yaratdim" faqat EKRANDA ko'ringanda, qurilma ulanmagan bo'lsa halol aytiladi.

**Halol chegara:** hammasi konteynerda; skaner 0/3147, intents top-1 94.9% / top-3 100%,
kamchilik 91, understand 54, tushunish 27, matn 47, speech 116 — 0 fail. Mac'da hech narsa
sinalmadi (oflayn edi); yangi niyatlar faqat mavjud vositalarga ulangan.

### 6.30 3367 TA ILTIMOS — FOTO, TALABA, TO'Y, BOG', SPORT, KIYIM VA MEHNAT TO'LQINI (1.35.0)

Egasi: "Davom et". Mac hamon oflayn — butun to'lqin konteynerda, 1.34.0 bilan ketma-ket.

| o'lchov | iltimos | kamchilik |
|---|---|---|
| 1.34.0 yakuni | 3147 | 0 |
| ro'yxat 3367 ga kengaytirildi (11 toifa × 20) | 3367 | **145** (NOINT 111, MISS 34) |
| hozirgi holat | 3367 | **0** |

11-bo'lim saboqining **o'n oltinchi** tasdiqlanishi. Yangi toifalar: `foto2` (yorug'lik,
kompozitsiya, ISO, preset, saralash), `talaba` (stipendiya, grant, kontrakt, diplom ishi,
plagiat), `toy` (reja, mehmonlar jadvali, narxlar, odatlar), `bog` (ekish vaqti, butash,
zararkunanda, issiqxona), `tabiat` (UV, bosim, toshqin, oy fazasi, smog), `futbol` (hisob,
jadval, transfer, jonli efir), `kripto` (birja, depozit, inflyatsiya), `kiyim` (nima kiyish,
parvarish, tanlash), `ozbek` (maqol, imlo, topishmoq, milliy taom), `periferiya` (skaner,
monitor, USB xab, drayver, navbat), `mehnat` (ta'til, bo'shatish, pensiya, nafaqa).

**1. 68 yangi niyat (1044 → 1112), +245 ibora (4048 → 4293).** Yangi vosita YO'Q (1.21.1
saboqi — Mac oflayn): hammasi mavjud 190 vositaga yoki vositasiz javob-niyatga ulanadi.
Muhim halollik qoidalari hint ichida:
- Foto: `photo_fix_q` — ilova rasmni ISHONCHLI o'tkirlashtira olmasligi halol; `photo_cull_q`
  — badiiy sifatni baholay olmaydi, usul (yulduzcha, find_dupes) taklif qilinadi;
  `golden_hour_q` — vaqt web_search MANBA bilan hisoblanadi.
- Talaba: `student_q` (10 regex) — aniq qoida OLIYGOHNIKI, muddat/summa to'qilmaydi;
  `paper_write_q` — plagiatni CHETLAB O'TISH o'rgatilmaydi, to'g'ri iqtibos aytiladi;
  `contract_pay` → open_web — to'lovni EGASI qiladi.
- To'y: `guest_list_make` → office_doc (ismlar EGASIDAN); `wedding_advice_q` — odat OILAGA
  qarab farq qilishi aytiladi, hukm chiqarilmaydi; narxlar faqat e'lon saytlaridan oraliq.
- Bog': `pest_q` — ko'rmasdan tashxis yo'q, kimyoviy DOZA to'qilmaydi (yorliq ko'rsatmasi);
  `garden_when_q` — sana mintaqaga bog'liq, kafolatlanmaydi; `garden_calendar` → note_add
  QAYTA O'QIB tasdiqlanadi.
- Tabiat: `flood_q` — faqat RASMIY ogohlantirish manbasidan, xavf taxmin qilinmaydi;
  `outdoor_humidity_q` — Mac tashqi namlikni o'lchay olmasligi halol; `pressure_q` — bosh
  og'rig'i haqida tibbiy da'vo yo'q.
- Sport/bozor: `score_q`/`player_q` — hisob/klub TO'QILMAYDI (tez o'zgaradi), natija sanasi
  bilan; `watch_live_q` — qaroqchi saytlar TAKLIF QILINMAYDI; `crypto_q` — ilova moliyaviy
  maslahatchi emas, yo'qotish xavfi ochiq; `inflation_q` — faqat rasmiy statistika.
- Kiyim: `clothes_care_q` — mato zarari kafolati yo'q, ko'rinmas joyda sinash; o'lcham
  kafolatlanmaydi — qaytarish sharti bor do'kon tavsiyasi.
- O'zbek: `proverb_q` — mumtoz matnda «boshqa talqinlar ham bor» halolligi; `word_origin_q`
  — manba topilmasa etimologiya TO'QILMAYDI; `riddle_q` — javob darhol ochilmaydi.
- Periferiya: `driver_q` — drayver FAQAT rasmiy saytdan (xavfsizlik); `print_queue_fix` →
  printers — «chop etildi» faqat navbat bo'shaganda; nosozlik niyatlari apparat aybini
  kafolat bilan aytmaydi.
- Mehnat: `labor_q` (14 regex) — ilova YURIST EMAS, Mehnat kodeksi MANBA bilan, modda
  raqami va summa to'qilmaydi, murakkab holatda mutaxassisga yo'naltiriladi.

**2. Topilgan mayda xato:** `norm()` «urug'ni» dagi apostrofni olib tashlaydi («urugni») —
«urug» 4-harfli lotin so'z qoidasiga tushadi, o'zbekcha g' istisnosi so'z ichidagina ishlaydi.
Regexlar apostrof-ixtiyoriy qilindi (`urug'?ni`).

**Halol chegara:** hammasi konteynerda; skaner 0/3367, intents top-1 95.2% / top-3 100%,
kamchilik 91, understand 54, tushunish 27, matn 47, speech 116 — 0 fail. Mac'da hech narsa
sinalmadi (oflayn edi); yangi niyatlar faqat mavjud vositalarga ulangan.

### 6.31 1.36.0 — o'n yettinchi tasdiqlanish to'lqini (17-to'lqin)

Korpus 3367→3587 (+220, 11 toifa: qurilish/ta'mir, qariya parvarishi, chorvachilik, onlayn kurs, blogerlik, oshxona amaliyoti, maktab/ota-ona, mehmonxona bron, kommunal, iPhone, iste'molchi huquqi). Skaner 129 kamchilik ko'rsatdi (NOINT 113, MISS 16) — 62 yangi niyat (1112→1174) va +215 ibora (4293→4508) bilan 0 ga tushirildi. Yangi Mac-vosita YO'Q — hammasi mavjud 190 vositaga yoki to'g'ridan javobga ('') ulandi.

Halollik chegaralari shu to'lqinda: dori o'zaro ta'siri va doza — SHIFOKOR/FARMATSEVT ishi, ilova tekshirmaydi; tez yordam belgilari shubhada DARHOL 103; gaz past/hidi — o'zi sozlamaydi, 104; iste'molchi huquqida ilova YURIST EMAS, modda-muddat to'qilmaydi; iPhone sozlamalarini TELEFONDA EGASI bosadi (Mac'dan iPhone boshqarilmaydi); Siri o'zbekchani rasmiy bilmasligi halol aytiladi; mehmonxona bronida to'lovni EGASI qiladi, "bron qildim" deyilmaydi; monetizatsiya/narx/daromad raqamlari faqat MANBA bilan, kafolat yo'q; bot-obunachi sotib olish tavsiya etilmaydi.

### 6.32 1.37.0 — o'n sakkizinchi tasdiqlanish to'lqini (18-to'lqin)

Korpus 3587→3807 (+220, 11 toifa: chaqaloq parvarishi, chet el safari, bank/karta, baliq ovi va akvarium, kitobxonlik, til o'rganish, uy xavfsizligi, soch/teri parvarishi, mehmon kutish, tikuvchilik, uyqu). Skaner 155 kamchilik ko'rsatdi (NOINT 135, MISS 20) — 91 yangi niyat (1174→1265) va +293 ibora (4508→4801) bilan 0 ga tushirildi. Yangi Mac-vosita YO'Q — mavjud 190 vositaga yoki to'g'ridan javobga ('') ulandi.

Halollik chegaralari shu to'lqinda: chaqaloq isitmasi/rivoji — PEDIATR ishi, 3 oydan kichikda isitmada darhol shifokor, og'irida 103; soch to'kilishi/qazg'oq tashxisi dermatolog/trixologniki, dori buyurilmaydi; bank PIN/SMS kod HECH KIMGA (shu jumladan ilovaga) aytilmaydi; noto'g'ri o'tkazma/firibgarlikda qaytarish kafolati yo'q — tezlik va rasmiy murojaat; viza kafolatini hech kim bermaydi, 'kafolatli viza' xizmatidan ogohlantiriladi; o'g'ri kirsa qarshilik emas — 102, mol-mulk jondan qimmat emas; omonat foydasi formulada, stavka to'qilmaydi; uyqu maslahatlari tibbiy tashxis emas, davomli muammoda shifokor; piratlik kitob saytlari tavsiya etilmaydi.

### 6.33 1.38.0 — o'n to'qqizinchi tasdiqlanish to'lqini (19-to'lqin)

Korpus 3807→4027 (+220, 11 toifa: uy ijarasi/ko'chish, fitnes, piknik/tog' sayri, parhez/vazn, homiladorlik, bola o'yinlari, uy interneti, sovg'a tanlash, raqamli obunalar, xalqaro pul o'tkazmalari, qishga tayyorgarlik). Skaner 143 kamchilik ko'rsatdi (NOINT 129, MISS 14) — 106 yangi niyat (1265→1371) va +325 ibora (4801→5126) bilan 0 ga tushirildi. Yangi Mac-vosita YO'Q; notes_search (winter_cloth_find) kabi mavjud vositalar ishlatildi.

Halollik chegaralari shu to'lqinda: homiladorlikda O'ZBOSHIMCHALIK BILAN DORI ICHILMAYDI — har qarorda kuzatuvchi shifokor; ilova ginekolog/dietolog/moliyaviy maslahatchi/yurist EMAS; bolada ortiqcha vazn — pediatr birinchi, bola ayblanmaydi; oltin vs dollar — tavakkallar holis, maslahat berilmaydi; pul o'tkazmalari sohasi tez o'zgaradi — faqat web_search MANBA bilan; ijara nizosida tayanch shartnoma, modda to'qilmaydi; tabiatda olov faqat ruxsat etilgan joyda va to'liq o'chiriladi; antivirus Mac'ga odatda shart emas — qo'rqitib sotishdan ogohlantiriladi; konserva sterilizatsiyasi — zahar xavfi alohida aytiladi.
### 6.34 SKANER KO'RMAYDIGAN KAMCHILIKLAR: 5 TA TUZATILDI (1.39.0)

Egasi: "Bunda hozir biz o'ylamagan qanday kamchiliklar bor?" — bu safar iltimos korpusi
kengaytirilMAdi: 18 to'lqin skaneri faqat TUSHUNISHNING RECALL'ini o'lchaydi, shuning uchun
ataylab skaner KO'RA OLMAYDIGAN sinflar tekshirildi (ishlash vaqti, xarajat, infratuzilma,
aniqlik). Kod o'qib TASDIQLANGAN 5 kamchilik topildi va tuzatildi; 3 gumon tekshirilib
YO'Q chiqdi (xotira chegaralari joyida, navbatda 24 soat eskirish bor, buyruqlar execFile+argv
bilan — shell-injeksiya yo'q, sessions MAX 400 bilan kesiladi).

| kamchilik | sabab (kodda) | tuzatish |
|---|---|---|
| Lug'at ANIQLIGI o'lchanmasdi, so'zsiz buyruq esa xavfga aylangan | skaner recall'ni 100% ga haydaydi; 1.27.0 esa ≤8 so'zli niyatli HAR gapni "Suhbat"siz bajaradi, ilova ovoz egasini ajratmaydi — "bu musiqa kimniki juda chiroyli ekan" (mehmon gapi) musiqa qo'yib yuborardi (o'lchandi) | `intents.directCommand` (1.39.0): QAMROV sharti — mos ibora gapning ≥ 50% ini qoplashi kerak; TAQIQ ro'yxati (`DIRECT_DENY`) — xabar/xat/qo'ng'iroq/shell/quvvat/boshqa-AI so'zsiz yo'ldan BUTUNLAY chiqarildi. `test/aniqlik.test.js` — birinchi NEGATIV korpus (20 suhbat/TV/mehmon gapi) + pozitiv qo'riq (haqiqiy buyruqlar o'lib qolmasin) |
| Limit tugasa wake JIMGINA kar bo'lardi | `checkWake` da `r.ok:false` (429/kalit/tarmoq) faqat jurnalga yozilardi — egasi "Suhbat… Suhbat…" deb chaqiraveradi, ilova indamaydi | ketma-ket 3 xatodan keyin toast + status: sabab o'zbekcha (limit/kalit/internet), soatiga bir marta; muvaffaqiyat hisobni nollaydi (`noteWakeFail`, app.js) |
| Git ombori .pkg bilan shishardi (1.37.0 da pack 116 MB) | har reliz ~3.3 MB pkg git TARIXIGA abadiy; public/downloads'da 3 tasi qolsa ham bloblar tarixda qoladi | `release.sh`: qadoq endi **GitHub Releases**'ga yuklanadi (repo ochiq; `lib/account.js` mutlaq URL'ni allaqachon qo'llaydi — sayt redirect ham, ilova yangilanishi ham ishlaydi). Havola `curl -fsIL` bilan ROSTDAN ochilgandagina releases.json'ga yoziladi; gh yo'q/o'tmasa — ESKI yo'l o'z holicha (yetkazish buzilmaydi). Tarixdagi eski bloblar qoladi — ularni olib tashlash tarixni qayta yozishni talab qiladi, bu alohida, egasining roziligi bilan qilinadigan ish |
| Electron QOBIG'I hech qachon yangilanmas edi | yangilanish faqat app.asar ni almashtiradi; Chromium/Node xavfsizlik yamoqlari Accessibility+Screen Recording ruxsatli ilovaga kelmaydi | server `releases.json mac.shellMin` (eng past maqbul Electron major) bersa ilova o'zini solishtiradi: `appInfo().shell`, self_check muammosi, bir martalik toast "to'liq o'rnatuvchi kerak". Hozircha `shellMin` qo'yilmagan (egasining qobiq versiyasi bilinmaydi) — birinchi to'liq o'rnatuvchi yig'ilganda yoziladi |
| Ijro statistikasi yig'ilmasdi — to'lqinlar taxmin bilan mo'ljal olardi | qaysi vosita egasining Mac'ida ROSTDAN yiqilayotganini hech nima sanamasdi | `lib/toolstats.js`: har chaqiriq kunlik chelakka (7 kun, `tool-stats.json`), halol rad (`ok:false`) ham sanaladi; `app_status what:'tools'` / "qaysi ishlar yiqilyapti" (`tool_fails_q` niyati) — hisobdan javob, taxmin taqiq; 3+ xato self_check muammosiga tushadi. KEYINGI TO'LQIN SHU HISOBDAN BOSHLANSIN |

**Mayda tuzatishlar:** band paytda navbatga olingan gap endi EKRANDA ko'rinadi ("… (navbatda)");
navbat to'lib eng eskisi tushsa JIM emas — toast; navbatdagi gapga 10 daqiqa UMR qo'yildi
(30 daqiqalik ish tugaganda yarim soat oldingi gap bajarilib egasini cho'chitmasin — eskirgani
aytib o'tiladi, bajarilmaydi); wake sozlamasi izohida endi MAXFIYLIK ham ochiq aytiladi
(xonadagi har qisqa gap, mehmonlarniki ham, Google'ga ketadi).

**Halol chegaralar (sinalmagan):** hammasi Linux konteynerda; wake karlik toasti va qobiq
ogohlantirishi haqiqiy 429/eski qobiq bilan emas, kod yo'li darajasida sinaldi. GitHub
Releases yo'li bu konteynerda ISHLAMADI: bu konteynerning GitHub kaliti reliz yarata olmaydi
(HTTP 403 "not permitted for this session type") — fallback ishladi, ya'ni 1.39.0 pkg
yana public/downloads orqali ketdi (ombor yana ~3.5 MB oshdi). Mexanizm EGASINING MAC'IDA
ishlaydi: u yerda `gh auth login` qilingan bo'lsa keyingi relizlar o'zi GitHub'ga chiqadi;
gh yo'q bo'lsa hamma narsa eskidek qolaveradi. `shellMin` hali serverda qo'yilmagan —
mexanizm tayyor, raqam birinchi to'liq o'rnatuvchi bilan keladi.

Test: `test/aniqlik.test.js` (5), `test/ijro.test.js` (7), `test/barge.test.js` (14 → 16),
`test/understand.test.js` (54, wake qo'rig'i directCommand'ga ko'chdi), `test/account.test.js`
(checkUpdate yangi shakli `{update, shellMin}` + mutlaq URL).

### 6.35 1.40.0 — yigirmanchi tasdiqlanish to'lqini (20-to'lqin)

Korpus 4027→4267 (+240, 12 toifa: ish qidirish, soliq/tadbirkorlik, bayram tayyorgarligi, qo'shnichilik nizolari, stress/ruhiy holat, kompyuter savodxonligi, televizor, birinchi yordam, velosiped/skuter, restoran/kafe, mobil aloqa, ish muhiti). Skaner 176 kamchilik ko'rsatdi (NOINT 161, MISS 15) — 101 yangi niyat (1371→1472) va +326 ibora (5126→5452) bilan 0 ga tushirildi. Yangi Mac-vosita YO'Q.

Halollik chegaralari shu to'lqinda: birinchi yordam javoblari UMUMIY YO'RIQ, tibbiy maslahat emas — og'ir holatda DARHOL 103 (anafilaksiya, tiqilish, hushdan ketish, zaharlanish — kutmaslik); burun qonashida bosh OLDINGA (keng tarqalgan xatoni tuzatish); zaharlanishda o'zboshimcha qusdirilmaydi; yurak massaji kursda o'rganilishi urg'ulanadi. Ruhiy holatda ilova psixolog emas — his-tuyg'u ayblanmaydi, IKKI HAFTADAN oshgan tushkunlikda mutaxassisga; psixologga borish uyat emasligi iliq aytiladi. Soliqda stavka/muddat to'qilmaydi — faqat rasmiy manba; soliqdan qochishga yordam berilmaydi. USSD kodlar operatorga qarab farq qiladi — kod to'qilmaydi. Restoran broni: 'band qildim' deyilmaydi — qo'ng'iroqni EGASI qiladi. Qo'shni nizosida birinchi qadam muloyim suhbat va mahalla yarashtiruvi.

### 6.36 XALAQIT BERMAY: SICHQONCHA HAM KURSORSIZ, EKRAN FAQAT E'LON BILAN (1.41.0)

Egasi: “macda meni ishimga xalaqit bermasdan ishlay olasanmi butunlay? … o‘zingdagidek qilib
butunlay macbookda ishlay oladigan qilish kerak” — ya’ni Claude’ning computer use’idagidek:
bitta dastur oynasini orqa fonda boshqarish, egasining kursori va klaviaturasini olmaslik,
butun ekranni faqat ish rostdan talab qilganda va OLDIN aytib olish.

1.15.0 (6.8 dagi FON REJIMI) klaviatura va nom bo‘yicha bosishni fonga o‘tkazgan edi. Audit
uchta joy hali egasining kursorini olishini yoki ishni tashlashini ko‘rsatdi:
- **`click` x,y** — fon rejimida egasi 20 s ichida tekkan bo‘lsa ish UMUMAN qilinmasdi
  (“kursorga tegmadim”), bo‘sh bo‘lsa jimgina haqiqiy kursor olinardi. Telegram/Qt kabi
  daraxtini bermaydigan dasturlarda nom bo‘yicha bosish yo‘q — ya’ni egasi ishlab o‘tirganda
  bunday dasturda hech narsa bosilmasdi.
- **`drag`** fon rejimiga umuman qaramasdi: har safar `CGEventPost(0)` bilan haqiqiy kursorni
  olib ketardi, qaytarmasdi ham.
- **`scroll`** da `app` yo‘q edi: tugmalar OLDINDAGI dasturga (egasining ishiga), g‘ildirak esa
  kursor TURGAN oynaga ketardi.
- Bonus xato: `see_screen app` oyna rasmini EKRAN eniga cho‘zardi, rasm koordinatasi esa oynaga
  nisbatan edi — rasmdan olingan nuqta oyna burchagi va masshtab qadar adashardi.

Endi (`lib/mac-quiet.js`, `lib/mac-ui.js`):
1. **Sichqoncha hodisasi pid’ga** — `mouseToPid`/`dragToPid`/`scrollToPid`: `CGEventPostToPid`
   HID’dan o‘tmaydi, ekrandagi kursor siljimaydi, egasining oldidagi dasturga hech narsa tushmaydi.
   Hodisaga oyna raqami yoziladi (91/92-maydonlar `kCGMouseEventWindowUnderMousePointer…`),
   nuqtani o‘z ichiga olgan oyna `windowsOf` + `pickWindow` bilan tanlanadi — oyna boshqa
   oynalar ostida tursa ham.
2. **Yetib bordimi — tizimdan tasdiq** (`windowHash`): hodisadan oldin va keyin oyna rasmining
   sha1’i. O‘zgarmagan = dastur pid hodisasini qabul qilmadi → keyingi pog‘ona. Rasm olinmasa
   (`null`) “bilmaymiz”: ekran olinmaydi, javobda “natijani tekshir” turadi.
3. **Varaqlash fokussiz** (`scrollQuiet`): Accessibility (varaqlash chizig‘iga qiymat yoziladi)
   → g‘ildirak pid’ga oyna o‘rtasida (rasm bilan tekshiriladi) → PgUp/PgDn/Home/End pid’ga.
4. **Ekranni E’LON QILIB olish** (`quiet.takeover`, `borrow` endi shunga boradi): ovoz bilan
   “Ekranni bir lahzaga olaman — …” (`setAnnouncer` → `hamdard:progress` speak; seans bo‘lmasa
   holat satrida), 1.2 s gap eshitilishi uchun, egasi 1.5 s to‘xtashini kutish (ko‘pi bilan 10 s —
   ish osilib qolmaydi), ish, `finally` ichida oldingi dastur va kursor joyiga. Ilgarigi “egasi
   band — qilmadim” yo‘q: egasi ogohlantiriladi va ish bajariladi. `quietMode: 'always'` da
   ekran baribir HECH QACHON olinmaydi.
5. **`in_window`** (`click`, `drag`): `see_screen app` rasmi endi oyna eniga (`--resampleWidth`)
   keltiriladi — 1 piksel = 1 nuqta, `origin` qaytadi, note `click({app,x,y,in_window:true})`
   ni aytadi; `toScreen` oyna burchagini qo‘shadi.

Pog‘ona tartibi (model uchun, promptdagi FON REJIMI): element nomi + app → x,y + app
(kursorsiz) → app’siz (e’lon bilan ekran). Ruxsat so‘ralmaydi (1-bo‘lim, 7-qoida).

**Sinalmagan:** Linux konteynerda yozildi. `CGEventPostToPid` sichqoncha hodisasini qaysi
dasturlar qabul qilishi (Cocoa ko‘pincha ha; Chromium/Electron va ba’zi Qt oynalari fonda
bosishni rad etishi mumkin) haqiqiy Mac’da o‘lchanmagan — aynan shuning uchun `windowHash`
tasdig‘i va e’lonli zaxira bor. Test: `test/xalaqit.test.js` (24 ta, soxta `mac-quiet` bilan
qaysi yo‘l tanlanishi + skriptlarda global `CGEventPost` yo‘qligi).
### 6.37 Yigirma birinchi tasdiqlanish to'lqini (1.42.0)

Korpus 4267→4507 (+240, 12 yangi toifa: interyer dizayni, qarz-qarzdorlik, messenjer ilovalari, odatlar/vaqt boshqaruvi, ichki turizm, frilans, notarius/hujjatlar, kiberxavfsizlik, batareya/quvvat, uy santexnikasi, bolalar salomatligi, meros). Skaner 174 kamchilik ko'rsatdi → 105 yangi niyat (+329 ibora, 1578×5787) bilan 0 ga tushirildi. Top-1 96.1%, top-3 100%. Halollik: bola kasalida PEDIATR/103 va antibiotik o'zboshimcha YO'Q; meros-qarzda yurist-notarius, modda to'qilmaydi; kiberda kod-parol HECH KIMGA; telefon-ilova sozlamalarini EGASI bosadi; gaz kolonkasini o'zi ochmaslik (104). Mac oflayn — real qurilmada sinalmagan.

### 6.38 Yigirma ikkinchi tasdiqlanish to'lqini (1.43.0)

Korpus 4507→4747 (+240, 12 yangi toifa: mashina xaridi, uy ko'chish, go'zallik/parvarish, uy elektri, kiyim dog'lari, telefon tanlash, pensiya/nafaqa, to'y tashkili, uy hayvonlari, xona o'simliklari, tibbiy ko'rik, haydovchilik). Skaner 181 kamchilik → 110 yangi niyat (+339 ibora, 1688×6126) bilan 0 ga tushirildi. Top-1 96.2%, top-3 100%. Halollik: elektr-simni O'ZI TORTMAYDI (yong'in), tok urganda avval tokni o'chirish + 103; ko'krak og'rig'ida DARHOL 103; tahlil-dori faqat shifokor bilan (temir, vitamin D o'zboshimcha YO'Q); hayvon tashxisi — VETERINAR; mast holda rulga o'tirmaslik qat'iy; pensiya-nafaqa aniq summalarini to'qimaydi, MANBA bilan. Mac oflayn — real qurilmada sinalmagan.

### 6.39 Yigirma uchinchi tasdiqlanish to'lqini (1.44.0)

Korpus 4747→4987 (+240, 12 yangi toifa: bozor xaridi, oziq-ovqat saqlash, mehnat huquqi, sudga murojaat, musiqa o'rganish, rasm chizish, suratga olish, mehnat migranti, bola sporti, asalarichilik, bola nutqi, avto parvarish). Skaner 186 kamchilik → 105 yangi niyat (+345 ibora, 1793×6471) bilan 0 ga tushirildi. Top-1 96.3%, top-3 100%. Halollik: qopqog'i bo'rtgan bankani OCHMASLIK (botulizm); muddati o'tgan go'sht-sutda tavakkal YO'Q; sud/mehnat nizosida modda to'qimaydi — YURIST + MANBA; migrant: pasport olib qo'yish huquqbuzarlik (konsullik), ish va'da qilib oldindan pul so'rash firibgarlik belgisi, faqat rasmiy yo'l; 3 yoshda gapirmasa KUTMASDAN logoped-nevrolog, "nutq dorisi" o'zboshimcha YO'Q; ari chaqishida allergiya — 103; tormoz shubhasida darhol usta; asal daromadiga kafolat bermaydi. Mac oflayn — real qurilmada sinalmagan.

### 6.40 STT-shovqin bardoshi va chalkashlik auditi (1.45.0, 24-to'lqin — BOSHQACHA)

Egasi: "bu safar doim qilmaydigan ishlaringni qilgin" — korpus kengaytirilMAdi, sifat o'lchandi.

**1. STT-shovqin bardoshi o'lchandi va 2 barobar yaxshilandi.** 6471 misol iboraning har biriga
7 xil real STT xatosi kiritildi (apostrof yo'qolishi, x↔h, o'→u, g'→g, q→k, kirill). Oldin:
h→x **48.8%**, q→k 60.8%, apostrofsiz 76.6%. Endi `detectIntents` birinchi qidiruv BO'SH qaytsa
"buklangan" (fold) qidiruvni ishlatadi: matn ham, iboralar ham bitta alifboga keltiriladi
(apostrof tashlanadi, x→h, q→k, u→o; `foldText`/`foldCompiled`, dangasa quriladi). Natija:
apostrofsiz 98.1%, x→h 98.9%, h→x 96.2%, o'→u 98.1%, g'→g 99.6%, q→k 97.2%, kirill 100%.
XAVFSIZLIK: fold topilmasi `fuzzy:true` bilan belgilanadi va `directCommand` uni uyg'otuvchi
so'zsiz BAJARMAYDI — shovqinli eshitish o'z-o'zidan ish bajarolmaydi. Tezlik: toza gap 2.6 ms,
fold bilan 3.8 ms — ovoz uchun sezilmas. Doimiy qo'riq: `test/bardosh.test.js` (13 ta).

**2. Chalkashlik auditi.** Har misol top-1 da qaysi niyatga yutqazishi o'lchandi (208 juftlik,
ko'pi ma'nodosh — zararsiz). VOSITASI farq qiladigan zararlilaridan 7 tasi tuzatildi (ochko'z
regexlar toraytirildi): "notesga yoz"→note_add (send_message emas), "kalendarga yoz"→calendar_add,
"sms yubor"→imessage_send, "xabarlarni o'qi"→read_messages (read_page emas), "chrome oynasini
ko'rsat"→switch_app, "vkladkaga o't"→list_tabs (open_site "vk" vkladkani yemaydi),
"sahifaning mazmunini ayt"→read_page. Top-1 96.3→96.4%.

**3. Tezlik o'lchandi:** 1793 niyat × 6471 regex to'liq o'tish o'rtacha 2.64 ms/gap — STT
soniyalar olganda bu sezilmaydi, optimallashtirish kerak emas (o'lchab keyin qaror qilindi).

Mac oflayn — real qurilmada sinalmagan; hammasi konteynerda 6471 ibora ustida o'lchangan.

### 6.41 Yigirma beshinchi tasdiqlanish to'lqini (1.46.0)

Korpus 4987→5227 (+240, 12 yangi toifa: non yopish/xamir, dehqonchilik (dala ekinlari), bola va kompyuter o'yinlari, tish salomatligi, ko'z salomatligi, qarindosh-urug' munosabatlari, taksi, onlayn savdo (instagram do'kon), kvartira sotib olish/ipoteka, uy isitish/IS GAZI, dam olish kuni, telefon buzilishi). Skaner 156 kamchilik ko'rsatdi (NOINT 146, MISS 10) → 156 yangi niyat (+468 ibora, 1949×6939) bilan 0 ga tushirildi. Top-1 96.5%, top-3 100%. Yangi Mac-vosita YO'Q — narx/rasmiyat/joy savollari web_search'ga (ipoteka stavkasi, kadastr, rieltor haqi, subsidiya, tomchilatib sug'orish narxi, zoo ish vaqti), qolgani to'g'ridan javobga ('') ulandi. Band kalitlar yangi nom oldi: crop_fert_q, phone_warranty_q (fertilize_q/warranty_q band edi — grep saboqli ishladi).

Halollik chegaralari shu to'lqinda: IS GAZI — pechka yoqilganda bosh og'rig'i zaharlanish belgisi bo'lishi mumkin: DARHOL shamollatish, tashqariga, og'irida 103; gaz pechini kechasi yoqib uxlamaslik; mo'ri har mavsum oldidan tozalanadi; isitgich uzatma kabelga ulanmaydi (yong'in); gaz bosimi pastida o'zi sozlamaydi — 104. Tish — STOMATOLOG: sut tishidagi karies ham davolanadi, tish chiqishida 38°+ isitma pediatrga. Ko'z — OFTALMOLOG: tomchi o'zboshimcha YO'Q, bozordan tayyor ko'zoynak olinmaydi, "ko'zoynak dangasa qiladi" — afsona. Kvartira — yurist-notarius: foiz/kadastr faqat MANBA bilan, zadatok nizosi yuristniki, pul bank orqali hujjat bilan bir paytda. Telefon kafolati: suvga tushirish kafolatga kirmaydi (halol), zaryad portiga igna tiqilmaydi. Taksi: ayol kechasi — kuzatish havolasi, shaharlararo notanish haydovchi xavfi; tozalash haqi odatda qoidaga mos. O'yin: birdan taqiqlash teskari natija, keys/lutboks — qimor mexanikasi, kibersport ehtimoli halol past deyiladi. Dehqonchilik: o'g'it me'yori qopdagi ko'rsatmadan, kafolatlangan foyda yo'q, sho'r tuproq bir mavsumda tuzalmaydi. Mac oflayn — real qurilmada sinalmagan.

### 6.42 Yigirma oltinchi tasdiqlanish to'lqini (1.47.0)

Korpus 5227→5467 (+240, 12 yangi toifa: bolalar bog'chasi, o'smir tarbiyasi, shamollash/gripp, allergiya, oziq-ovqat saqlash (muzlatgich), kir yuvish/dazmol, uy tozalash, choy-qahva, ish safari (komandirovka), telefonda suratga olish, mashina qishda, sartarosh/soch). Skaner 156 kamchilik ko'rsatdi (NOINT 149, MISS 7) → 157 yangi niyat (+471 ibora, 2106×7410) bilan 0 ga tushirildi. Top-1 96.6%, top-3 100%. Yangi Mac-vosita YO'Q — narx savollari web_search'ga (bog'cha to'lovi, kunlik safar puli, soch mashinkasi), joy qidiruvi open_web'ga (sartaroshxona xaritadan), qolgani to'g'ridan javobga (''). Band kalitlar yangi nom oldi: fridge_potato_q, trip_hotel_pick_q (potato_store_q/hotel_pick_q band edi — grep oldindan ushladi).

Halollik chegaralari shu to'lqinda: TOZALASH VOSITALARINI ARALASHTIRMASLIK — xlor + kislota = zaharli gaz, og'irida 103; kimyo bolali uyda baland/qulfli joyda, ichimlik idishiga quyilmaydi. Gripp/allergiya — ilova shifokor emas: 2 haftalik yo'tal, 3 kunlik isitma, lab-yuz shishi (anafilaksiya — DARHOL 103) — mutaxassisga; antibiotik isitmaga ichilmaydi; tomir toraytiruvchi tomchi 5-7 kundan oshmaydi; soch to'kilishi — trixolog, sartarosh emas; antigistamin rulga ta'siri yo'riqnomadan. 1 yoshgacha bolaga asal MUMKIN EMAS. Oziq xavfsizligi: eritilgan go'sht qayta muzlatilmaydi, xona haroratida tunagan guruchli ovqat tashlanadi, svet o'chganda muzlatgich eshigi ochilmaydi. Mashina qishda: oynaga ISSIQ SUV QUYILMAYDI (yorilish), metanol zaharli; o'smir ovqat yemay ozishga urinsa — jiddiy belgi, shifokor+psixolog kechiktirilmaydi. Taqir oldirish sochni qalinlashtiradi degani — AFSONA. Mac oflayn — real qurilmada sinalmagan.

#### 1.47.1 — O'RNATISH XATOSI TUZATILDI: <domains> olib tashlandi

Egasi 1.47.0 ni o'rnatmoqchi bo'ldi — macOS Installer "Select a Destination" bosqichida
"You cannot install ... in this location. The installer does not allow its software to be
installed here" dedi, "Install for all users" tanlanganda ham. Skrinshot orqa fonida ilova
V1.37.0 — demak 1.38.0+ qadoqlarining birortasi o'rnatilmagan bo'lishi mumkin (hammasi
bir xil Distribution bilan yig'ilgan).

Sabab-tahlil: 1.37.0 (ishlagan) va 1.47.0 qadoqlari bayt-tuzilma jihatdan BIR XIL
(Distribution, PackageInfo solishtirildi — faqat versiya/sarlavha farq qiladi), build
skriptlari 1.15.2 dan beri o'zgarmagan — demak Mac tomoni o'zgargan (ehtimol macOS
yangilanishi). Qadoqdagi `<domains enable_anywhere="false" ... enable_localSystem="true"/>` +
`rootVolumeOnly="true"` kombinatsiyasi ayrim macOS versiyalarida aynan shu xatoni beradi.
Element umuman BO'LMASA macOS standarti kengroq (enable_anywhere=true, enable_localSystem=true),
`rootVolumeOnly` esa baribir faqat tizim diskini qoldiradi — productbuild'ning odatiy
chiqishi ham shunday. Tuzatish (`build/mkpkg-update.py`): `<domains>` qatori olib tashlandi;
Installer sarlavhasi endi reliz nomi emas, "AI Suhbat <versiya> yangilanishi" (reliz nomi
welcome sahifasida qoladi).

Halol chegara: konteynerda macOS Installer yo'q — tuzatish egasining Mac'ida 1.47.1 ni
o'rnatib ko'rilgandagina tasdiqlanadi. Agar bu ham rad etilsa, keyingi gumonlar: (a) egasining
akkaunti admin emasligi (localSystem o'rnatish admin talab qiladi); (b) macOS 26.1+ dagi
qo'l-yig'ilgan pkg'larga qarshi xavfsizlik o'zgarishi — u holda qadoq strukturasi qayta
quriladi yoki ilova ichidan asar-almashtirish yo'li yasaladi.

#### 1.47.2 — BITTA QISQA SO'Z ("qil", "mayli") ESHITILMASLIGI

Egasi: ilova "Mayli, qilaymi?" deb so'raganda javobdagi bitta "qil" so'zi unga yetib bormayapti.
Uch sabab kodda topildi va uchalasi tuzatildi:
1. **Gate ochilmasdi.** `SpeechGate` 2 ta ketma-ket baland kadr (~200 ms) kutadi; "qil" ~250 ms,
   uning ovozli qismi ([i]) 1 kadrga zo'rg'a sig'adi. Endi ilova SAVOL BERGANDA
   (`ASKS_RE`: "?" bilan tugasa yoki "qilaymi/bajaraymi/mayli…") gate **javob oynasiga**
   (`expectAnswer`, 15 s + javob uzunligiga qarab, ko'pi bilan 35 s) o'tadi: oyna ichida 1 kadr
   yetadi, qisqa bo'lak shovqin hisoblanib sezgirlikni qattiqlashtirmaydi (`shortRun` o'chiq),
   minimal yozuv 400 → 200 ms. Oyna YOPIQ paytda eski himoya o'zgarmagan (bitta tasodifiy kadr
   gate ochmaydi — test qo'riqlaydi).
2. **Transkripsiya bo'sh qaytardi.** Prompt "tushunarsiz bo'lsa bo'sh matn qaytar" der edi —
   bitta so'zlik juda qisqa audio shu qoidaga tushardi. Endi promptda "audio juda qisqa bo'lishi
   mumkin, aniq eshitilgan bitta so'zni ham yoz" bor.
3. **"qil" tasdiq iborasi emas edi.** `confirm_yes` faqat "ha/mayli/ha qil…" ni tanirdi; yakka
   "qil/bajar/yubor/qilsang bo'ladi/mayli qil/xo'p bajaring" tushunilmasdi. +2 naqsh (2106×7412).
   Bilib qo'yildi: yakka "och" ATAYLAB tasdiq EMAS (u "ochib ber" buyrug'i bo'lishi mumkin) —
   faqat "mayli, och" tasdiq.

Halol chegara: gate va oyna Node'da sintetik kadrlar bilan sinaldi, egasining mikrofoni va
xonasida sinalmagan; transkripsiya prompti haqiqiy Gemini bilan tekshirilmadi (kalit/limit).
Live/hybrid rejimda gate modelni to'smaydi (1.17.0) — bu tuzatish asosan claude-voice/backup uchun.

### 6.43 Yigirma yettinchi tasdiqlanish to'lqini (1.48.0)

Korpus 5467→5707 (+240, 12 toifa: yangi yil, ramazon, migrant, sug'urta, tadbir, o'qish, do'kon, asbob, kasb-hunar, qishloq, gameplay, poyezd). Skaner 142 kamchilik → 93 yangi niyat (2106→2199) bilan 0 ga tushirildi; 7412→7695 ibora. Top-1 96.5%, top-3 100%. Halollik: ro'za hukmi — din olimi/shifokor (homilador va bola ro'zasi alohida); migrant masalasida rasmiy manba, firibgar vositachidan ogohlantirish, ilova yurist emas; sug'urtada shartnomani o'qimay xulosa yo'q; pirotexnika bolaga xavfli; o'yin qaramligida pediatr/psixolog; uy isitishda CO xavfi, quturish; eshik/plitani masofadan tekshirib bo'lmaydi. Mac oflayn — real qurilmada sinalmagan.

#### 1.47.3 — "O'ZIDAN O'ZI ISHLAB KETYAPTI" (so'zsiz yo'l sukut bo'yicha O'CHIQ)

Egasi skrinshot yubordi: "Suhbat yakunlandi" holatida chatda ikki marta "zoom.us ni och." chiqdi va ilova buyruqni bajardi, holbuki hech kim "Suhbat" demagan. Sabab: 1.27.0/1.38.0 dagi uyg'otuvchi so'zsiz "aniq buyruq" yo'li (`wake:check` → `directCommand`) — ilova ovoz egasini ajratmaydi, xona/televizor/Zoom uchrashuvidagi gap ham buyruq bo'lib ketadi. Tuzatish: `settings.wakeDirect` (sukut `false`, `lib/store.js`); `main.js` so'zsiz yo'lni faqat `wakeDirect === true` bo'lsa qabul qiladi; `renderer/app.js` da takroriy buyruq 30 s ichida ikkinchi marta bajarilmaydi (`lastWakeKey`). Endi "Suhbat" so'zi SHART. Halol chegara: sozlama UI'si yo'q — `wakeDirect` faqat qo'lda yoqiladi; real Mac'da sinalmagan.

#### 1.48.1 — "SUHBAT" DESAM KECH OCHILYAPTI / YONMAYAPTI

Egasi: "suhbat desa yonmayapti, juda ham kech ochilyapti". Sabablar kodda: (a) wake tekshiruvi to'liq `transcribe` (60+ dastur nomli ishora, 20 s taymaut, turkcha va uzun-audio qayta urinishlari) — bitta "Suhbat" uchun bir necha soniya; (b) gate gap tugashini 800 ms kutardi; (c) tekshiruv ketayotganda aytilgan ikkinchi "Suhbat" JIM tashlab yuborilardi (`wakeBusy`). Tuzatish: `transcribe({fast:true})` — qisqa ishora, 6/9 s chegara, qayta urinishsiz (gap 1.8 s dan uzun bo'lsa dastur-nomi ishorasi saqlanadi); `MIC_SENS.wake` (hangMs 500); `wakePending` — eng oxirgi gap navbatda kutadi. Halol chegara: haqiqiy Mac va Gemini kechikishi bilan o'lchanmagan; real tezlik jurnaldan ko'riladi.

### 6.44 Yigirma sakkizinchi tasdiqlanish to'lqini (1.49.0)

Korpus 5707→5947 (+240, 12 toifa × 20: yoz-issiq, maktabga tayyorgarlik, kompyuter yig'ish, dasturlash o'rganish, uy yumushlari, hobbi, oilaviy marosim, ipoteka/uy olish, podkast/video kanal, sog'lom odat, ofis ergonomikasi, oilaviy arxiv). Skaner 5947/0 kamchilik. Niyatlar 2199→2283 (+84), iboralar 7695→7955. Intents testi 10/10 (top-1 96.0%).

Halollik chegaralari (hint matnlarida): issiq urishi — hushidan ketsa/chalkash bo'lsa DARHOL 103, tashxis yo'q; sunnat — tibbiy qism shifokorda; ipoteka/kredit — ilova moliyaviy maslahatchi emas, stavka va shartlar to'qilmaydi (bank/rasmiy MANBA); uy sotib olish — yurist/notarius, juda arzon narx xavf belgisi; ergonomika/sog'lom odat — og'riq oyoqqa tarqalsa, uvishsa, keskin bo'lsa shifokor, tashxis yo'q; podkast/kanal — daromad va o'sish kafolatlanmaydi, bot-obunachi tavsiya etilmaydi; oilaviy arxiv — shaxsiy hujjat begona bulutga yuborilmaydi.

Saboq: self-match testida apostrof (`tomog'im`, `chirog'ini`) `\w*` dan keyingi bo'sh joyni buzadi — `\S*` ishlating; `g/k` almashinuvi (`yorug'ligi`/`yorug'lik`, `konditsioner`) uchun `[kg]` yoki `\S*`.

### 6.45 Aniq yozish va brauzer-JS'siz Sheets/Telegram (1.50.0)

Egasi shikoyati: Google Sheets'da jadval tuzdirganda Chrome “Allow JavaScript from Apple Events” xatosi chiqdi (o‘zi yoqilgan bo‘lsa ham), va Telegramda “Firdavs” deb yozdirganda “Irdavs” chiqdi.

Ildizlar: (1) `type_text` matnni `keystroke` bilan harfma-harf yozardi va dastur oldinga chiqquncha KUTMASDI — birinchi harf yo‘qolardi, o‘/g‘ buzilardi; (2) Sheets to‘ldirish brauzer JS'ga bog‘liq edi.

Tuzatish: yangi `lib/mac-paste.js` — `ensureFront` (dastur haqiqatan oldinda ekani tekshiriladi), `pasteText` (buferxona orqali bir martada ⌘V, eski bufer qaytariladi). `type_text` endi shu yo‘ldan ketadi (harfma-harf — faqat zaxira). Yangi vositalar: `sheet_fill` (yangi Sheets ochib, TAB bilan ajratilgan jadvalni A1 dan qo‘yadi; sukut — kunlik hisob shabloni, formulalar tilga bog‘liq emas) va `telegram_write` (⌘F bilan odamni topib, matnni aynan qo‘yadi; `send:true` bo‘lsagina yuboradi — danger, tasdiq so‘raydi). 6 yangi niyat, `test/paste.test.js`.

Chegara: Mac oflayn — real qurilmada sinalmagan. Telegramda qidiruv birinchi natijani ochadi; bir xil ismli odam bo‘lsa noto‘g‘ri chat ochilishi mumkin, shuning uchun sukut `send:false`.

### 6.46 Tezlik: «Suhbat» va barge-in (1.51.0)

- **Barge-in:** `SpeechGate.fastOpen` — ilova gapirayotganda (`Mic.playingFn = player.playing`) gate birinchi aniq baland+ovoz-shaklli kadrdayoq ochiladi (ilgari 2 kadr). `LiveSession.noteSpeech` 2→1 kadr, `bargeIn` debounce 1500→600 ms.
- **Wake:** `MIC_SENS.wake.hangMs` 500→300 ms; `gemini.transcribe({fast:true})` uchun qisqa tizim ko'rsatmasi (kirish tokenlari kam → javob tezroq).
- **Yangi bo'sh Sheets fayli:** `sheet_fill({blank:true})` — `open <url>`, Chrome JS sozlamasi kerak emas; niyat `sheet_new_blank`.
- Mac'da sinalmagan: aks-sado (echo) bilan soxta to'xtash ehtimoli — kuzatish kerak.

### 6.47 Telegramda qo'ng'iroq (1.51.1)

Egasi: «Telegramdagi Firdavs akaga video qo'ng'iroq qil» → ilova «Telegramda qo'ng'iroq imkoni yo'q» degan (STT «ko'ngroq» yozgan). Endi `telegram_call({to, video})` (danger): chat ochiladi (⌘F → ism → Enter), sarlavhadagi tugma AX orqali bosiladi (`Call`/`Video Call` va mahalliy nomlar). Tugma topilmasa halol `ok:false`. Niyat `tg_call` (`[qk]o\S{2,8}oq` — «ko'ngiroq/ko'ngroq» ham). Mac'da sinalmagan: tugma nomlari Telegram versiyasiga bog'liq.

### 6.8 Akkaunt, tarif va ilova dizayni (1.13)
- **Akkaunt rejimi:** kirgan foydalanuvchiga API kalit shart emas. `lib/account.js`: `claudeKeyFor(s)` /
  `geminiKeyFor(s)` = o‘z kaliti, bo‘lmasa `proxy|<server>|<token>`; `lib/claude.js` → `/api/claude`,
  `lib/gemini.js generate()` → `/api/gemini` (kalit serverda). Gemini **Live** (WebSocket) proxylanmaydi —
  `live`/`hybrid` faqat o‘z Gemini kaliti bilan; akkaunt bilan `claude-voice`, `claude-text`, `backup` ochiq.
- **Tarif/limit (server):** `api/_lib/plan.js` — bepul `FREE_DAILY` (150) / pro `PRO_DAILY` (3000) AI so‘rov
  kuniga, Toshkent (UTC+5) kuni bo‘yicha, oshsa 429 `kunlik_limit`. `/api/me` → `sarf`. Pro’ni admin qo‘yadi
  (`POST /api/admin`, to‘lov integratsiyasi yo‘q). `/api/holat` (→ `api/version.js?x=holat`; Hobby rejada ≤12 funksiya, shuning uchun holat/yuklash `api/_lib/` da) — server sozlamasi tekshiruvi (env bor/yo‘q).
  Vercel env: GEMINI_KEY/CLAUDE_KEY, Upstash Redis, TOKEN_SIR, ixtiyoriy ADMIN_PAROL, FREE_DAILY, PRO_DAILY (+Redeploy).
- **24 soatlik sinov (1.13.6):** `bepul` tarifdagi har kim AI’dan faqat 24 soat foydalanadi (`users.create` →
  `trialEnd`; eski akkauntlarda `trialEnd` yo‘q bo‘lsa birinchi so‘rovdan 24 soat beriladi). Tugagach
  `/api/claude`, `/api/gemini`, `/api/ai` → **402 `sinov_tugadi`** (`plan.SINOV_XABAR`); `/api/me` hali ishlaydi
  (`sarf.sinov {tugaydi, qoldiMs, tugadi}`). Pro — muddatsiz; **`ega`** tarifi (admin panelda “Cheksiz (ega)” yoki env
  `EGA_EMAIL`, vergul bilan) — cheksiz, kodda email yo‘q. Admin sinovni uzaytiradi (`POST /api/admin {email, sinov_soat}`).
  O‘z API kaliti bilan ilova sinovga bog‘liq emas (so‘rov serverdan o‘tmaydi).
- **Egasi ↔ foydalanuvchi suhbati (1.13.6):** KV `inbox:<uid>` (`api/_lib/inbox.js`). Foydalanuvchi: `GET /api/me?what=xabar`
  (ochilganda egasining xabarlari “o‘qildi”), `POST /api/me {action:'xabar', text}` (1 daqiqada ≤5), `/api/me` → `unread`.
  Admin: `GET ?what=chat&email=`, `POST {email, xabar}`; `what=users` → `unread`, `lastMsg`. Sayt: “💬 Egasi bilan suhbat” tabi
  + belgi (20 s polling), Pro taklif tugmasi; admin.html: “Yozish”, shablon, sinov uzaytirish. Ilova: `pollInbox` (main.js, 20 s)
  → bildirishnoma + `hamdard:xabar`; Akkaunt kartasida `#ownerMsgs` chat va “Pro olmoqchiman”. Matn hamma joyda
  textContent/`esc()` bilan chiqadi (XSS yo‘q).
- **Himoya (1.13.7):** `api/_lib/limit.js` — ro‘yxat IP bo‘yicha sutkada ≤ `REGISTER_PER_IP` (5) (sinovni yangi akkaunt bilan
  aylanib o‘tmaslik uchun), kirishda 15 daqiqada ≤ 8 ta noto‘g‘ri parol (email+IP), mehmon IP bo‘yicha soatiga ≤ `MEHMON_IP_LIMIT`
  (12). IP aniqlanmasa (test) cheklov yo‘q. **Uzilgan qurilma tokeni** (`users.tokenOk`) `/api/me|claude|gemini|ai|cmd poll|memory|activity`
  da 401 `uzilgan` beradi; ilova buni ko‘rib o‘zini chiqaradi (`handleRevoked`). Xotira ≤ 900 KB, jurnal meta ≤ 2 KB, ism ≤ 80.
  `intents.norm` matnni 1500 belgiga kesadi (juda uzun matnda regex 5 s qotardi).
- **Ovoz va ong — 6 soatlik kuchaytirish (1.13.8):**
  - **Barge-in (`renderer/engines.js` `BackupSession`, `renderer/app.js` `Player`):** gapirayotganda egasi gapirsa — reply darhol
    to‘xtab, eshitishga o‘tadi. `Player._resolvers` to‘plami: `playMp3` resolverni ro‘yxatga oladi, `stop()` hammasini bo‘shatadi
    (ilgari `stop()` `onended`ni nullga chiqarib va’dani osib qo‘yardi → `speak()` qotardi). `speakGen` avlod raqami: barge-in /
    yozma / `close()` uni oshiradi, `speak()` va `sayProgress()` har `await`dan keyin tekshirib bexato to‘xtaydi.
  - **Mikrofon/quloqchin (`fillDevices`):** ro‘yxatdan oldin bir marta `getUserMedia` bilan ruxsat olinadi — aks holda
    `enumerateDevices` bo‘sh `deviceId` qaytarib, har quloqchin “Standart” kabi ishlardi (faqat ichki mikrofon ochilardi).
    `devicechange` da ro‘yxat o‘zi yangilanadi.
  - **Kinodagidek aytib borish (`jarvisPromptBlock` “KINODAGIDEK”):** har muhim qadamni `say_progress` bilan birinchi shaxsda,
    qisqa, jonli aytadi (“Telegramni ochdim” → “qidiryapman” → “topdim, yozyapman”). `sayProgress()` izohlarni navbatga qo‘yadi
    (ustma-ust tushib g‘ovlamaydi).
  - **Qotishni yo‘qotish (`main.js claudeTurn`):** buyruq tushunilishidan oldin darhol qisqa “qabul qildim” (ACK_LINES) ovozda
    aytiladi; tushunish 4.5 s bilan cheklangan (kechiksa lokal ishoralar bilan ijrochiga o‘tadi).
  - **Yarim-yorti/kontekstli buyruq (`that_thing` intent + understand qoida 3a):** “anaqa qil”, “haligini qil”, “o‘sha narsani
    qil” — oldingi suhbatdan nimani nazarda tutganini topib bajaradi.
  - **Ko‘plab shablon (`renderer/templates.js`):** tayyor buyruqlar toifalarga bo‘lingan, bosh ekranda aralashtirib ko‘rsatiladi; har biri
    testda ish deb tushunilishi tekshiriladi (bo‘sh va’da yo‘q).
- **Tushunish va tezlik (1.13.10):**
  - **Eshitilgan gap to‘g‘ri yoziladi (`understand.fixText`):** caption/transkript endi xom STT’ni emas, tuzatilgan matnni
    ko‘rsatadi. Jarvis yo‘lida AI tuzatgan `fixed`, bo‘lmasa lokal `fixText` (STT_FIXES + shaxsiy lug‘at, o‘zbekcha
    qo‘shimchani saqlab: “sardorga” → “Sardorga”). Oddiy suhbatda ham (`reply.userSaid`). Modelga xom matn boradi (u tushunadi),
    EGASIGA to‘g‘ri yozib ko‘rsatiladi.
  - **Darhol ko‘rsatish (`hamdard:heard`, 1.13.11):** transkripsiya tugashi bilanoq tuzatilgan matn vaqtinchalik (partial)
    caption sifatida chiqadi; javob kelganda o‘sha element yakunlanadi (takror bubble yo‘q — `captionLine` partial elementni
    qayta ishlatadi). Egasi gapirgach darhol to‘g‘ri yozilganini ko‘radi.
  - **STT aniqligi:** transcribe hint’iga “nomni ro‘yxatdagidek AYNAN yoz” qoidasi; STT_FIXES’ga whatsapp/vs code/safari/spotify
    (whatsapp qo‘shimcha bilan: “vatsapda” → “whatsappda”).
  - **Tezkor yo‘l (`understand` `fastLocal`):** qisqa (≤5 so‘z), xavfsiz (tasdiq talab qilmaydigan), bitta vositali, raqibsiz
    buyruq AI tushunishga bormaydi — lokal ishora yetadi, 1–2 s tejaladi (“ovozni pasaytir”, “skrinshot ol”). Xavfli/murakkab
    (“telegramda … yoz”, ko‘p qadamli) baribir to‘liq tushuniladi.
- **Tayyor buyruqni bosib ishga tushirish (1.13.9):** bosh ekranda `#egChips` — 6 ta tasodifiy tayyor buyruq chipi, bosilsa
  `runCommand()` suhbatni (kerak bo‘lsa) boshlab, matnni `sendTypedText` bilan yuboradi. Aylanadigan misol (`#greetEg`) ham
  bosiladi; “Boshqa misollar ↻” (`#egMore`) ro‘yxatni yangilaydi. 51 ta shablon 9 toifada. ui-engine testi chiplarni tekshiradi.
- **Tez tushunish + doimiy xotira + avto-model (1.13.13):**
  - **Doimiy buyruqlar xotirasi (`mem.commands`, `lib/memory.js`):** bajarilgan har vazifa `{said,goal,app,place,at}` ko‘rinishida
    diskda saqlanadi (oxirgi 30 ta, `addCommand`). `understandCommand` uni profilga beradi, `buildPrompt` “OXIRGI BUYRUQLAR”
    bo‘limida ko‘rsatadi — shu sabab “o‘shani/yana/anaqa/haligi” ishoralari ESKI suhbatlardan ham topiladi (sessiya tarixi o‘chsa ham).
    Sinxronda `mergeImport` buyruqlarni ham birlashtiradi.
  - **Kengaytirilgan o‘rganish:** lug‘atga endi faqat tuzatishda emas, muvaffaqiyatli vazifada ham (`kind=task`, ishonch ≥0.7)
    `learn` juftlari yoziladi — bir marta tushuntirilgan nom keyin darhol tanaladi.
  - **Bo‘sh-eshitish javobi:** gapirilib matnga aylanmasa (`main.js` → `{reprompt}`), `BackupSession.reprompt()` qisqa
    “Eshitolmadim, yana bir marta ayting” deydi — jim qolmaydi, tarixga yozilmaydi, barge-in uni to‘xtatadi. Test: `test/barge.test.js`.
  - **Avtomatik model (`gemini.pickBest`, `main.js` `modelFor`/`refreshBestModels`):** model tanlovi endi `'auto'` (standart) —
    kalit AYNAN qo‘llab-quvvatlaydigan eng yangi modelni `listModels`dan topib keshga (`autoText/Lite/LiveModel`) yozadi; shuning uchun
    pullik Gemini kaliti bepuldan farq qiladi (ilgari standart `gemini-3.8-flash` kalitda bo‘lmasa 404 → hammaga 2.5-flash tushardi).
    `text`/`live` uchun flash ustun (tez+o‘zbekchani yaxshi), `lite` uchun flash-lite, `pro` eng kuchli. `generate()` 403’da ham
    keyingi modelga o‘tadi. Sozlamada uchta model endi `<select>` (Avtomatik birinchi); “Mavjud modellar” ro‘yxatni to‘ldiradi;
    `#sAutoModels` topilgan modellarni ko‘rsatadi. Eski standart qiymatlar startda `'auto'`ga migratsiya qilinadi. Test: `test/transcribe.test.js` (pickBest).
- **FON REJIMI — egasi ishlayotganda ekraniga tegmasdan boshqarish (1.15.0):** eng katta
  o‘zgarish. Ilgari har ish `activate` bilan dasturni oldinga tortardi, `keystroke` bilan
  OLDINDAGI dasturga yozardi va `click at {x,y}` kursorni egasining qo‘lidan olardi — ya’ni
  montaj paytida ishlash mumkin emasdi. Endi **`lib/mac-quiet.js`** va to‘rt bosqichli zinapoya:
  1. **Accessibility** — `axPress` tugmani NOMI bo‘yicha bosadi, `axSetValue` matnni to‘g‘ridan-to‘g‘ri
     maydonga yozadi. `System Events` `process "X"` bilan ishlaganda dastur oldinda bo‘lishi SHART EMAS.
  2. **Pid’ga hodisa** — `CGEventPostToPid` klaviatura hodisasini AYNAN o‘sha dasturga yuboradi
     (`keyToPid`, `textToPid`); fokus o‘zgarmaydi.
  3. **Fokusni qarzga olish** — faqat egasi klaviatura/sichqonga tegmayotganda (`idleSeconds`,
     `ioreg HIDIdleTime`). `withBorrowedFocus` oldingi dasturni va kursor joyini eslab qoladi va
     `finally` ichida QAYTARADI (ish yiqilsa ham).
  4. **Rad etish** — hech biri bo‘lmasa ish qilinmaydi va sababi aytiladi.
  Sozlama: Kompyuterim › “Men ishlayotganimda” (`settings.quietMode`: `auto` standart | `always`
  hech qachon tegmasin | `off` eski xulq), `quietIdle` (20 s). `main.applyQuiet` uni `mac-ui` va
  `mac-browser`ga uzatadi.
  Vositalar: `focus_app` endi dasturni FONDA ochadi (`open -g`; `bring_front: true` — ixtiyoriy va
  faqat egasi bo‘sh bo‘lsa); `type_text`/`press_keys`/`see_screen`/`click` `app` parametrini oladi
  (`app` bilan — ko‘rinmas yo‘l, `app`siz — oldindagi dasturga, ya’ni egasining ishiga);
  `see_screen app:` AYNAN o‘sha oyna rasmini oladi (boshqa oynalar ostida tursa ham) — egasining
  qolgan ishi rasmga tushmaydi; yangi **`user_busy`** vositasi “egasi hozir tegayaptimi” deb javob beradi.
  Chrome vositalaridan, `arrange_windows`dan va Adobe panelini ochishdan `activate` olib tashlandi.
  Promptda “FON REJIMI” bo‘limi: `app` ni HAR DOIM ber, koordinata — eng oxirgi chora.
  Test: `test/fon.test.js` (18 ta).
- **Matn buzilishi va takroriy ish (1.15.0):** egasining ssenariysida “–” belgisi “вАУ” bo‘lib
  ketgandi — sabab: matn AppleScript skriptining ICHIGA yozilgani; osascript uni eski Mac
  kirill kodlashi deb o‘qib yuborgan. Endi matn har doim **`argv` orqali** boradi
  (`quiet.osaArgs`, `on run argv`): `keystroke`, `axSetValue`, `note_add`, `reminder_add`,
  `calendar_add`. Shu bilan birga `note_add`/`reminder_add`/`calendar_add` ilgari
  qo‘shtirnoqlarni butunlay O‘CHIRIB tashlardi — endi matn o‘z holicha ketadi.
  Ko‘rsatmalarga qo‘shildi: **MATNNI TAHRIRLASH** (manbadan o‘qi, xotiradan qayta yozma;
  aytilgan o‘zgarishni aynan qil; raqamni olib tashlash gapni buzsa iborani qayta yoz;
  natijani O‘ZING tekshir, o‘zgarmagan bo‘lsa “tuzatdim” dema) va **TAKROR VA TEKSHIRUV**
  (egasi qayta so‘rasa — avval holatini tekshir, bir xil yo‘lni takrorlama, bir xabarni ikki
  marta yuborma). Uzun matnni javobda qaytarish taqiqlandi.
- **Qurilma holati haqidagi yolg‘on raqamlar (1.15.3):** Wi-Fi xatosi yolg‘iz emas ekan —
  `system_status` ning deyarli har maydoni noto‘g‘ri yoki chala edi.
  (1) **Disk foizi.** macOS 11 dan beri `/` muhrlangan TIZIM jildi: uning “Used” ustuni
  ~10 GB, shuning uchun to‘la disk ham “6% ishlatilgan” deb ko‘rinardi. Endi
  `/System/Volumes/Data` o‘qiladi va ishlatilgan joy ustundan emas, `total − avail` dan
  hisoblanadi (APFS‘da ikkalasi bitta konteynerni bo‘lishadi).
  (2) **Xotira umuman yo‘q edi.** Egasi “xotira qancha” desa model o‘rniga DISK haqida
  gapirardi. `parseMemory` (`vm_stat` + `sysctl hw.memsize`) qo‘shildi: Apple‘cha hisob
  (faol + band + siqilgan), `pressure` (past/o‘rtacha/yuqori).
  (3) **To‘la batareya.** “100%, zaryadlanmayapti” derdi. macOS to‘la batareyada
  “AC attached; not charging” deydi (oxirida `;` yo‘q — eski regex ham shuning uchun
  yanglishardi). Endi holat to‘rt xil (`charging|charged|not_charging|discharging`),
  `plugged` alohida, to‘la batareya uchun modelga “‘zaryadlanmayapti’ DEMA” izohi.
  (4) **Ochiq dasturlar ro‘yxati yopishib kelardi.** AppleScript‘da `{"a","b"} as string`
  — “ab”: ajratuvchi standart holda BO‘SH satr. `whats_open` “ChromeTelegramFinder”
  degan bitta satr qaytarardi. Endi `text item delimiters to linefeed`.
  (5) **Ekran ruxsati.** Rasm olinib, ekranda matn topilmasa (fon rasmi, to‘liq ekran video)
  “ruxsat ishlamayapti” deb ko‘rsatilardi — yolg‘on. Endi bu holat “aniqlanmadi”.
  (6) **Yorqinlik.** 107/113 (F14/F15) tugmalari zamonaviy MacBook‘da yorqinlikni
  boshqarmaydi — ish “bajarildi” deyilardi-yu hech narsa o‘zgarmasdi. Endi tizimning o‘z
  funksiyasi (`DisplayServices`) chaqirilib natija QAYTA O‘QIB tekshiriladi; ishlamasa eski
  tugma yo‘liga tushadi va `verified: false` bilan ochiq aytadi.
  (7) `uptime` xom satr emas, o‘qilgan ko‘rinishda (kun/soat/yuklama).
  Test: `test/matn.test.js` (26 ta).
- **Vaqt, bufer va dasturlar ro‘yxati (1.15.4):** o‘sha “aytadi-yu aslida unday emas”
  turkumidan yana yettita.
  (1) **Eslatma/kalendar sanasi mintaqaga qarab buzilardi.** `reminder_add` va
  `calendar_add` AppleScript‘ga `date "Friday, December 11, 2026 at 9:00:00 AM"` deb
  xom SATR berardi — `date "..."` esa sanani tizim MINTAQASI bo‘yicha o‘qiydi. Egasining
  Mac‘i “GB”: 11.12 → 11-dekabr emas, boshqa kun; ba’zan umuman yiqilardi, ilova esa
  “eslatma qo‘ydim” deb aytardi. Endi `parseWhen` sanani o‘zi o‘qiydi (ISO, nuqtali,
  amerikacha, `at` bilan) va AppleScript‘ga RAQAMLAR argv orqali beriladi
  (`set year of d to (item N of argv)`, oyning oshib ketmasligi uchun avval `day to 1`).
  Tushunolmasa jim o‘tmaydi — “Vaqtni tushunmadim… ‘2026-12-11 09:00’ ko‘rinishida ber”.
  Sxemada ham endi shu format yozilgan.
  (2) **Ovoz o‘chiq bo‘lsa daraja qo‘yish hech narsa bermaydi.** `set volume output volume 50`
  mute‘ni yechmaydi: egasi baribir hech narsa eshitmaydi, ilova “50 ga qo‘ydim” deydi.
  Endi daraja berilsa ovoz yoqiladi ham, natija `get volume settings` bilan qayta o‘qiladi.
  (3) **“Qulfladim” yolg‘oni.** `pmset displaysleepnow` faqat ekranni o‘chiradi; “parol
  so‘ralsin” sozlamasi o‘chiq bo‘lsa Mac QULFLANMAYDI. Endi macOS‘ning haqiqiy qulf
  qisqartmasi (⌃⌘Q) yuboriladi; ishlamasa ekran o‘chiriladi va `locked: false` bilan
  ochiq aytiladi.
  (4) **Papka ichidagi dasturlar topilmasdi.** `listApps` faqat `/Applications` ildizini
  o‘qirdi — Adobe dasturlari esa o‘z papkasi ichida
  (`/Applications/Adobe Premiere Pro 2026/…app`), Terminal `Utilities` ichida. Ya’ni
  “Premier Pro‘ni och” deganda ilova “o‘rnatilmagan” derdi. Endi bir qavat ichkariga ham
  kiradi (+ `Utilities`, `CoreServices`).
  (5) **O‘chirilgan fayl “topildi” bo‘lib qaytardi.** Indeks — surat; fayl ko‘chirilsa ham
  ichida qolardi. Endi `search`/`recent` qaytarishdan oldin har bir yo‘lni `stat` qiladi,
  hajm/vaqtni diskdan oladi; hech narsa topilmasa “yo‘lni o‘zingdan to‘qima” izohi.
  (6) **Eskirgan indeks jim o‘tardi.** 10 kun oldin tuzilgan indeks “bugun nima yaratdim”
  savoliga “hech narsa” deb javob berardi. Endi `indexAgeDays` bilan yoshi aytiladi va
  yangilash taklif qilinadi.
  (7) **Bufer va oyna joylash.** Bo‘sh bufer `{text:""}` bo‘lib ketardi (ilova o‘zidan
  to‘qishi mumkin edi) — endi `empty:true` va “rasm/fayl bo‘lishi mumkin” izohi;
  `clipboard_set` endi `pbpaste` bilan tekshiradi; `arrange_windows` yiqilgan dasturni
  `arranged` ro‘yxatiga qo‘shmaydi, `failed` alohida (“hammasini joyladim” yolg‘oni yo‘q).
  Test: `test/matn.test.js` (37 ta).
- **Kalendar, eslatma, xabar va ro‘yxat sonlari (1.15.5):** yana to‘qqizta yolg‘on fakt.
  (1) **Kalendar oynasi `current date` dan boshlanardi.** Soat 14:00 da “bugun nima bor?”
  deganda ertalabki 10:00 yig‘ilish ro‘yxatga TUSHMASDI, kun bo‘yi davom etadigan tadbir
  ham (u 00:00 da boshlanadi) ko‘rinmasdi; `days:1` esa “bugun” emas, “keyingi 24 soat”
  edi — ertangi ertalabki tadbir “bugun” bo‘lib chiqardi. Endi oyna bugun 00:00 dan.
  (2) **Tadbir vaqti `as string`** bilan qaytardi (mintaqaga qarab o‘zgaradigan satr) va
  ro‘yxat kalendarlar bo‘yicha aralash kelardi — “keyingi tadbir” noto‘g‘ri bo‘lardi.
  Endi raqamli `at` (“YYYY-MM-DD HH:MM”), `allDay`, `calendar` va vaqt bo‘yicha saralash.
  (3) **Eslatmalar faqat NOM bilan** kelardi: bugungi eslatma ham, kelasi yilgisi ham bir
  xil ko‘rinardi. Endi `due` ham keladi, vaqt bo‘yicha saralangan, `total` bilan.
  (4) **Notes qidiruvi faqat sarlavha bo‘yicha** edi — so‘z eslatma ichida bo‘lsa
  “topilmadi” degan yolg‘on chiqardi; va faqat sarlavha qaytgani uchun model eslatma
  ICHIDAGINI o‘zidan to‘qirdi. Endi matndan ham qidiradi va matndan parcha qaytaradi.
  (5) **Xabarlar: macOS Ventura’dan beri xabar matni `text` ustunida emas** —
  `attributedBody` ichidagi ikkilik plist’da, `text` esa NULL. Eski so‘rov “xabar
  topilmadi” derdi, holbuki yozishma joyida turardi. Endi ikkalasidan qidiriladi va matn
  plist’dan ajratiladi (`abText`); baza o‘qilmasa “ruxsat yo‘q” deb aytiladi, “xabar yo‘q”
  deb emas. Eski sanalar uchun ham (sekund/nanosekund) hisob to‘g‘rilandi.
  (6) **`read_text_file` har qanday faylni ‘utf8’ deb o‘qirdi.** PDF, .docx, rasm yoki
  video o‘qilganda axlat belgilar chiqardi, model esa shu axlatni MAZMUN deb olib fayl
  haqida to‘qib gapirardi. Endi imzo (magic bytes) va NUL baytlar bo‘yicha ikkilik fayl
  rad etiladi va turi aytiladi; UTF-16 va BOM to‘g‘ri o‘qiladi.
  (7) **Kesilgan ro‘yxatlarning soni yolg‘on edi.** `list_folder` 80 ta bilan kesilib
  `count: 80` qaytarardi — 500 fayllik papka haqida ilova “80 ta fayl bor” derdi. Xuddi
  shu xato `list_apps`, `list_shortcuts`, Adobe buyruqlari va bufer tarixida ham bor edi.
  Endi hammasida `total` bor va “hammasi shu DEMA” izohi.
  (8) **O‘chirilgan loyiha papkasi** indeksda qolib ro‘yxatda ko‘rinardi — endi tekshiriladi.
  (9) **“Egasi 0 soniya oldin tekkan”.** `ioreg` javob bermasa `idleSeconds` `0` qaytarardi,
  ya’ni ilova hech narsa bilmagan holda ANIQ raqam aytardi. Endi bilmaslik `unknown: true`
  (xavfsiz tomon — band deb hisoblanadi, lekin raqam aytilmaydi), va bir nechta qurilma
  bo‘lsa eng kichik qiymat olinadi.
  Test: `test/matn.test.js` (47 ta).
- **QO‘LSIZ (MASHINA) REJIMI va CLAUDE CODE (1.16.0):** egasi haydab turganda ekranga
  qaramaydi, tugma bosmaydi, javobni o‘qimaydi — aytadi va ketadi. Shu talab butun
  ijro yo‘lini o‘zgartirdi. Beshta yangi modul (har biri alohida testli, jami 409 test):
  (1) **`lib/queue.js` (navbat, 87 test).** Har gap navbatga tushadi, ilova birin-ketin
  bajaradi: egasi birinchi ish tugashini KUTMAYDI. Aks-sado va takror (10 s oynasi) rad
  etiladi, xato uch marta qayta urinadi, 24 soatdan oshgan ish `stale` deb BELGILANADI
  (jim yo‘qolmaydi), qo‘lsiz rejimda ekran kerak bo‘lgan ish oxiriga suriladi. Navbat
  `navbat.json` da — `settings.json` ga qo‘shsak har `next()` da API kalitlar qayta
  yozilardi. Suhbat tarixi esa DISKKA YOZILMAYDI (faqat shu seans xotirasida).
  (2) **`lib/handsfree.js` (qo‘lsiz, 78 test).** `CarMode` holat mashinasi: javob ovozga
  qisqartiriladi (`shortenForSpeech` — markdown, ro‘yxat, URL ovozda ma’nosiz), xavfli ish
  tasdig‘i OVOZDA so‘raladi (20 s; javob kelmasa BAJARILMAYDI — ekranli karta 60 s kutadi,
  lekin u ekranda turadi), 3 s ichidagi aynan bir xil gap aks-sado deb tashlanadi,
  mikrofon yoki internet uzilsa JIM QOLMAYDI. `needsScreen(tool)` — 79 vositadan ekranga
  bog‘liqlari; ular qo‘lsiz rejimda bajarilmaydi, “keyin, to‘xtaganingizda qilaman”.
  (3) **`lib/carvoice.js` (ovoz lug‘ati, 153 test).** 11 boshqaruv buyrug‘i (`to‘xta`,
  `oxirgisini bekor qil`, `navbatda nima bor`, `qisqa ayt`, `balandroq`) AI‘ga BORMAYDI:
  `parseControl` sinxron va tarmoqsiz, 1 ms dan kam. Ilgari “to‘xta” ham tushunish+ijro
  yo‘lidan o‘tardi (3–6 s) va ma’nosini yo‘qotardi. `fixSpokenNumbers` — “ertaga ertalab
  sakkizda” ni KOD `2026-12-09 08:00` ga aylantiradi va promptga qo‘shadi, model sanani
  o‘zidan to‘qimaydi. `SPEAK_RULES` faqat qo‘lsiz rejimda promptga qo‘shiladi.
  (4) **`lib/mac-claude.js` (Claude CLI, 91 test).** “Claude‘imga kirib shu ishni qilgin”
  — uchta vosita: `claude_code_check`, `claude_code_task`, `claude_code_ask`. Prompt
  **stdin** orqali (`shell: false`) — kodlash buzilmaydi, injeksiya yo‘q; `.git` yoki
  `package.json` bo‘lmasa ish BOSHLANMAYDI; standart `--permission-mode plan` (yozish
  bloklangan), yozish faqat egasi ataylab so‘raganda va qo‘lsiz rejimda OVOZLI tasdiqdan
  keyin; `rm`/`git push`/`sudo` rad etilgan; `--dangerously-skip-permissions` moduldan
  BUTUNLAY chiqarilgan (test shuni qo‘riqlaydi); 20 daqiqa taymaut → `timedOut: true`
  (“bajardim” deb aytilmaydi); papka `writeRoots` ichida bo‘lishi tekshiriladi, Claude
  ishi navbatdan o‘tadi (ikki ish bir faylga yozmaydi).
  (5) **Ulash (`main.js`, `preload.js`, `renderer/*`).** Quloq endi `claude:turn` ichida —
  navbatga MATN tushadi, audio emas. Tartib: tasdiq javobi → boshqaruv gapi → Claude ishi →
  qo‘lsiz rejim → navbat. `runTool` boshida ekran qo‘rig‘i, `askUser` qo‘lsizda ovozli
  tasdiqqa o‘tadi, `hamdard:ayt` bilan seans bo‘lmasa ham gapiradi, `#navbatBar` nechta ish
  kutayotganini ko‘rsatadi, internet uzilsa navbat to‘xtaydi (ish yo‘qolmaydi), Live
  dvigatel transkripti ham `carvoice:control` dan o‘tadi, ovoz balandligi `GainNode` bilan
  sozlanadi (mashinada shovqin ustidan eshitilishi kerak), mikrofon chegarasi `car` sozlamasi.
  Test: `test/ulash.test.js` (31 ta) — SIM‘lar ulanganini tekshiradi.
  **Mac‘da sinalmagan (halol chegaralar):** ulash kodi Linux konteynerda yozilgan va faqat
  matn/mantiq darajasida sinalgan; `claude` CLI yo‘li va `/bin/zsh -lic` zaxirasi macOS‘da
  tekshirilmagan; `micPreset('car')` qiymatlari hisoblangan, haqiqiy mashinada o‘lchanmagan;
  `CarMode.heard` faqat `claude-voice` yo‘liga ulangan (Live/hybrid faqat boshqaruv gapini
  o‘tkazadi). Brauzersiz (Gemini grounded) qidiruv bu konteynerdan 403 berdi — egasining
  kaliti bilan tekshirilishi kerak.
- **BAND PAYTDAGI GAP YO‘QOLMAYDI (1.16.1, `renderer/engines.js` + `stt:quick`).** Ish
  ketayotganda aytilgan gap ilgari JIMGINA tashlab yuborilardi (`if (this.busy...) return`) —
  ekranda “Tinglayapman” turardi, lekin gap hech qayerga bormasdi. Endi gap yozib olinadi,
  `stt:quick` (yangi IPC, hech narsa bajarmaydi — faqat eshitadi) bilan darhol matnga
  aylantiriladi: “to‘xta/stop/yetar” bo‘lsa (`isStopPhrase` — faqat 4 so‘zgacha qisqa gap,
  “to‘xtamasdan” emas) joriy ish shu zahoti to‘xtatiladi; boshqa buyruq bo‘lsa ichki navbatga
  tushadi (ko‘pi bilan 2 ta, eng yangilari) va joriy ish tugashi bilan bajariladi (`_drain`).
  Yozma buyruq ham band paytda yo‘qolmaydi. Transkripsiyada: tez gapirilganda model gapni
  tashlab yuborardi — endi 2.5 s+ audio deyarli bo‘sh matn bersa “DIQQAT, qayta eshit” bilan
  bir marta takrorlanadi va uzunroq natija yutadi (`lib/gemini.js`). Test: `test/barge.test.js`.
- **EGASINING SINOVIDAN KEYINGI TUZATISHLAR (1.16.1–1.16.2).** Egasi 1.16.0 ni ovozda sinab
  ko‘rdi va aynan nima ishlamaganini aytdi. Har bir nuqsonning SABABI topilib tuzatildi:
  (1) **“Rejimini yok” tanilmadi.** STT “yoq” ni “yok” deb yozadi, `carvoice` da esa faqat
  “yoq” bor edi; qolaversa egasi “mashina” so‘zini aytmay “rejimini yoq” deydi. Endi `yo[qk]`
  va yalang‘och “rejim…yoq” ham tanaladi, lekin `MODE_OTHER` qo‘rig‘i bilan: “qorong‘i/tungi/
  parvoz/uyqu/jim rejim” qo‘lsiz rejimni YOQMAYDI (`null` qaytadi, gap modelga ketadi).
  (2) **Bitta gapga ikki xil javob.** Egasi Live dvigatelda — transkript modelga ham boradi,
  `parseControl` ham bajaradi. Model “Qaysi dastur uchun ‘mashina rejimini’ yoqmoqchisiz?”
  deb so‘rab turgan paytda rejim allaqachon yoqilgan edi. Yechim: model ham shu ishni
  vosita bilan qila olsin — `hands_free_mode`, `queue_status`, `queue_cancel` (85 ta vosita)
  va promptda “QAYSI REJIM deb SO‘RAMA” qoidasi.
  (3) **Navbat qotib qolardi.** `stop_now` yoki bitta tarmoq xatosi navbatni PAUZA qilardi va
  pauza hech qachon ochilmasdi (brauzerning `online` hodisasi kelmasa). Endi yangi buyruq
  kelsa pauza o‘zi ochiladi va `tarmoqQaytaUrin()` har 30 soniyada o‘zi qayta urinib ko‘radi;
  “hammasini bekor qil” (`cancel_all`) qo‘shildi, `#navbatBar` dagi tugma navbatni bo‘shatadi.
  (4) **“Poshkentni ob-havo qanaqa?” javobsiz qoldi.** Qidiruv FAQAT Chrome + AppleScript
  orqali edi (egasining Mac‘ida o‘chiq). Endi `lib/websearch.js` — Node‘ning `https` moduli
  bilan to‘g‘ridan-to‘g‘ri (brauzer ochilmaydi, kalit kerak emas, qo‘lsiz rejimda ham
  ishlaydi, yangi paket yo‘q); DuckDuckGo uch xil parser bilan, YouTube `ytInitialData` dan.
  Natija bo‘lmasa `ok:false` + o‘zbekcha `note` — `ok:true` + bo‘sh ro‘yxat HECH QACHON
  qaytmaydi. Brauzer yo‘li zaxira bo‘lib qoldi. Joy nomlari STT_FIXES‘ga qo‘shildi
  (poshkent→toshkent, samarkand→samarqand, buxara→buxoro, fergana→farg‘ona…).
  (5) **“わかんなかった” modelga yetib bordi.** `lib/gemini.js` dagi `TRANSCRIBE_SCRIPT`
  filtri faqat `claude-voice` yo‘lida ishlaydi, Live esa undan o‘tmaydi. Endi
  `renderer/engines.js` ichida ham `FOREIGN_SCRIPT` bor: begona yozuvli transkript ekranga
  ham, tarixga ham, boshqaruvga ham bermaydi (jurnalga sababi yoziladi). **Chegara:** Live
  modelining o‘zi nima “eshitgani”ni mahalliy filtr to‘xtata olmaydi — buning haqiqiy
  yechimi ovozni kuchaytirish (bo‘lim 4), ya’ni modelga toza, baland yozuv berish.
  (6) **“Baqirishga to‘g‘ri kelyapti”** — eng muhimi, bo‘lim 4 da: chegaralar pasaytirildi,
  gate o‘zini sozlaydi, modelga ketadigan ovoz kuchaytiriladi, mikrofon sinovi hukm aytadi.
  Mashina sozlamasi ikki joyda (`app.js` MIC_SENS.car va `handsfree.micPreset('car')`) endi
  AYNAN bir xil va test shuni qo‘riqlaydi (ilgari 0.018 va 0.045 edi — ikkisi ham noto‘g‘ri).
  **Hamon sinalmagan:** `lib/websearch.js` tarmoqli sinovi ruxsat berilgan konteynerda o‘tdi
  (DuckDuckGo + YouTube), lekin egasining Mac‘idan emas; yangi mikrofon chegaralari sintetik
  signallarda o‘lchangan, egasining xonasida emas — u sinab aytadi.
  (7) **1.16.3:** 1.16.1 (band paytdagi navbat) va 1.16.2 (eshitish) bitta daraxtga
  birlashtirildi; band paytdagi gapni matnga aylantiradigan `stt:quick` ham endi
  KUCHAYTIRILGAN yozuvni oladi — past ovozda aytilgan “to‘xta” tanilmasa, joriy ish
  to‘xtamay qolardi.
  (8) **BIRINCHI GAP YO‘QOLARDI (1.16.4).** Egasi: “mikrofonni yoqqandan keyin gapirishni
  boshlaganimdan 3-4 sekunddan keyin yozishni boshlayapti… ‘Telegramni och’ degan so‘zni
  eshitmayapti; ‘yaxshi, endi Telegramni och’ desam tushunyapti”. Bu eshitish sezgirligi
  emas, **ulanish oynasi** edi: `LiveSession.sendAudio` da `if (!this.ready) return` —
  WebSocket ulanishi va `setup` javobi 1–3 s ketadi, va o‘sha paytdagi HAR KADR jimgina
  tashlab yuborilardi. “Yaxshi, endi…” ishlagani ham shundan: birinchi so‘zlar ulanish
  vaqtini to‘ldirgani uchun asosiy buyruq ulangandan KEYIN aytilgan bo‘lib chiqardi.
  Endi: kadrlar `preRoll` da kutadi (eng yangi ~10 s) va `setupComplete` kelishi bilan
  tartibi bilan yuboriladi — boshidagi jimlik tashlanadi, 300 ms zaxira qoldiriladi,
  faqat jimlik bo‘lsa hech narsa yuborilmaydi. Ulanishdan oldin YOZILGAN buyruq ham
  (`preText`) shu bilan ketadi. Live umuman ulanmasa, o‘sha gap `takePreRollChunks()`
  bilan zaxira dvigatelga xom yozuv sifatida beriladi — egasi qayta aytmaydi. Ekranda
  “Ulanmoqda…” o‘rniga “Ulanyapti… **gapiravering — aytganingiz yo‘qolmaydi**”.
  **Mikrofon iliqlanishi:** brauzerning shovqin bo‘g‘uvchisi va auto-gain’i mikrofon
  ochilgandan keyin ~1.5 s sozlanadi va shu vaqtda ovozni ATAYLAB bo‘g‘adi — ya’ni ilk
  gap chegaradan o‘tmasdi. `SpeechGate.warm` (15 kadr) shu vaqtga chegarani 0.6 ga
  ko‘paytiradi; mikrofon qayta yoqilsa `warmUp()` bilan qaytadan boshlanadi. Qattiq
  rejimda iliqlanish YO‘Q (u yerda egasi ataylab “faqat yaqin, baland ovoz” degan).
  Zaxira yozuv (`pre`) 600 ms dan 1 s ga oshirildi. Test: `test/ulanish.test.js` (21 ta) —
  soxta WebSocket bilan HAQIQIY `LiveSession` ishga tushiriladi, kadrlar tartibi tekshiriladi.
  (9) **GAPNING BIRINCHI SO‘ZI KESILARDI (1.16.5).** Egasi 1.16.4 bilan video yubordi
  (IMG_5709): “Telegramga kir” dedi — ekranda transkript **“ga kir”** bo‘lib chiqdi,
  “Meni eshityapsanmi?” esa umuman chiqmadi, oxirida “Ovozingiz past keldi — mikrofon
  sezgirligi o‘zi oshirildi” ogohlantirishi. Ya’ni 1.16.4 ulanish oynasini yopdi, lekin
  gapning boshi baribir yo‘qolardi — endi boshqa sababdan: `sendAudio` gate yopiq paytdagi
  har kadrni JIMLIKKA almashtirardi, gate esa 2 kadr onset + chegara tufayli gapning
  birinchi 200–800 ms’ini o‘tkazib yuborardi. Ya’ni “Tele-” serverga nol bo‘lib ketardi.
  Ikki tuzatish: (a) `look` navbati — jim kadr 800 ms kutadi, gate ochilsa asl ovoz bo‘lib
  ketadi; (b) 6 kadr “sal yetmadi” kelsa gate majburan ochiladi (avval faqat sezgirlik
  pasayardi, GAP esa o‘tib ketardi — shuning uchun “Meni eshityapsanmi?” ga hech narsa
  bo‘lmagan, faqat toast chiqqan). Xonaning o‘rganilgan shovqini ochmasligi uchun shart:
  `rms > noise * 1.3`. Test: `test/ulanish.test.js` (+7), `test/speech.test.js` (+6).
  (10) **“ISHLAYAPTI, LEKIN ISHLAMAYAPTI” (1.16.6).** Egasi 1.16.5 ni sinab to‘rtta
  alohida nuqsonni ko‘rsatdi. Ularning hech biri ruxsat bilan bog‘liq emas edi —
  egasi esa aynan ruxsatdan gumon qilib “barcha ruxsatlarni bir bo‘limga yig‘, sarson
  bo‘lib yurmaylik” dedi. Ya’ni asl kamchilik: **ilova nima to‘sayotganini aytmasdi.**
  (a) **To‘siqni o‘zi qo‘yib, nomini bilmasdi.** “Telegramga kirib … yozib yubor” →
  “Qo‘lsiz rejim faol bo‘lgani uchun … yubora olmayapman” → egasi “o‘sha sozlamani
  yoqib qo‘y” → ilova **“Qaysi sozlamani yoqishni xohlaysiz?”**. Endi: `runTool` to‘siqni
  `noteBlock('handsfree', …)` bilan eslab qoladi (10 daqiqa, `activeBlock`); shu paytda
  `carvoice.parseControl(said, { blocked: true })` yangi **`allow_now`** guruhini ham
  tanaydi (“o‘sha sozlamani yoq”, “ruxsat ber”, “qilaver”, “hozir qil”, “to‘siqni ol”) va
  qo‘lsiz rejimni o‘chirib navbatni yurgizadi — AI‘ga bormaydi. To‘siq bo‘lmasa bu
  iboralar oddiy gap bo‘lib qoladi (“sozlamani yoq” har doim qo‘lsiz rejim emas). Rad
  javobi ham o‘zgardi: sozlamaning NOMINI aytadi va modelga “Qaysi sozlama? deb SO‘RAMA,
  egasi rozi bo‘lsa `hands_free_mode({on:false})` ni chaqir” deydi.
  (b) **Bajarilmagan ishni “yozdim” dedi.** O‘sha suhbat oxirida ilova “Telegramga kirib
  Abdulloh assalomu alaykum deb yozdim” dedi — hech narsa yozilmagan edi. Qoida endi
  promptda emas, KODDA: `understand.guardDone(reply, {deferred})` — navbatda ish
  surilgan bo‘lsa javobdagi “yozdim/yubordim/qildim/bajardim/tayyor/yuborildi” da’vosi
  halol matn bilan almashtiriladi.
  (c) **“Suhbat” desa uyg‘onmasdi.** Ikki sabab. Uyg‘otuvchi so‘z — gapning BIRINCHI
  so‘zi, ya’ni gate ochilgunicha o‘tgan 200–800 ms aynan o‘sha so‘z; zaxira esa 3 kadr
  (300 ms) edi — “suhbat” Gemini’ga “hbat” bo‘lib borardi. Endi `WAKE_PRE = 8` (800 ms,
  Live yo‘lidagi `look` bilan bir xil) va `WAKE_MAX_MS = 6000` (ilgari 3.2 s dan uzun gap
  BUTUNLAY tashlanardi, ya’ni “suhbat, telegramni och” yo‘qolardi). Ikkinchidan bitta
  qisqa so‘zni STT aynan yozmaydi: `wakeMatch` endi qo‘shimchani yechadi va 5+ harfli
  so‘zda bitta harf xatosiga yo‘l qo‘yadi (`near1`), apostrof so‘zni bo‘lmaydi
  (“so‘hbat”). Eshitib, mos kelmasa JIM O‘TMAYDI — eshitilgan matn jurnalga yoziladi va
  bir marta ekranda ko‘rsatiladi (“Eshitdim: «…» — uyg‘otuvchi so‘z emas”).
  (d) **Hamma to‘siq bitta bo‘limda.** “Kompyuterim” panelining boshida yangi
  **“Tayyormi?”** kartasi (`#jReady`): ruxsatlar BILAN BIRGA ishni to‘xtatadigan
  sozlamalar ham bitta ro‘yxatda (qo‘lsiz rejim yoqiq, Jarvis o‘chiq, mustaqillik
  “hech narsa qilmasin”, zaxira dvigatel), har qatorda bitta tuzatish tugmasi; hech
  narsa to‘smasa “Hammasi joyida” deydi. Test: `test/tosiq.test.js` (24 ta).
  (11) **“BAQIRISHIMGA TO‘G‘RI KELYAPTI” (1.16.7).** Egasi 1.16.6 dan keyin ham shuni
  aytdi — ya’ni muammo chegarada emas edi. 1.16.2 va 1.16.5 chegarani pasaytirdi,
  lekin `minLoud` mutlaq qiymat: mikrofon past daraja bersa, chegarani qancha
  pasaytirsang ham gap ostida qoladi, va pasaytirgan sari xona shovqini gate’ni
  ocha boshlaydi. Yechim boshqa tomondan: **kirish darajasini tenglashtirish**
  (bo‘lim 4) — `InputLevel` + `amplify`, hamda brauzerning shovqin bo‘g‘uvchisini
  o‘chirish. Mikrofon sinovi endi XOM darajani va qo‘llangan koeffitsiyentni aytadi
  (ilgari tenglashgan ovozni o‘lchab “balandlik yaxshi” deb yolg‘on chiqarishi mumkin
  edi). **Sinalmagan:** koeffitsiyentlar sintetik signallarda o‘lchangan, egasining
  Mac’ida va xonasida emas.
  (12) **JIM QOLMASLIK VA TEZ NUTQ (1.16.8).** Egasi 39 soniyalik video yubordi:
  “Salom” va “Telegramni och” deb olti marta gapirdi, ilova esa “Tinglayapman…” da
  turib HECH NARSA demadi — na eshitgani, na eshitmagani bilindi (qadoq 1.16.0 edi,
  ya’ni 1.16.2–1.16.7 dagi eshitish tuzatishlarining BIRORTASI yo‘q). Uch ish qilindi:
  tez nutq uchun gate tuzatildi (bo‘lim 4), **quloq qo‘riqchisi** qo‘shildi
  (`watchDeaf`, `renderer/app.js`) — ovoz kelib turib gate 12 soniya ochilmasa ilova
  buni ochiq aytadi va “Sozlamalar → Qurilma → Mikrofonni sinash” ni ko‘rsatadi; va
  chip/misol buyrug‘i “band” deb o‘lmaydi — kutish 2.4 s dan ~6 s ga uzaytirildi,
  seansning o‘zi o‘lgan bo‘lsa qayta boshlanib yuboriladi. `micPreset` endi `soft`
  maydonini ham qaytaradi (mashinada yumshoq yo‘l yopiq — avval bu faqat
  `renderer/app.js` da bor edi va `lib/handsfree.js` dan foydalangan yo‘l radioni
  ichkariga qo‘yib yuborishi mumkin edi).
- **“Wi-Fi ulanmagan” deb yolg‘on aytardi (1.15.2):** egasi ulangan turib `system_status`
  “Wi-Fi ulanmagan” derdi. Ikki sabab: (1) qurilma `en0` deb QOTIB yozilgandi — har Mac‘da
  Wi-Fi en0 emas; (2) macOS 14 dan beri tarmoq NOMINI (SSID) faqat Joylashuv ruxsati bor
  dastur ko‘radi, ruxsatsiz `networksetup` ulangan holatda ham “not associated” deydi — kod
  esa aynan shu nomga qarab xulosa chiqarardi. Endi qurilma `-listallhardwareports` dan
  topiladi, ulanish `ifconfig` dagi `status: active` + IP bo‘yicha aniqlanadi, SSID esa
  qo‘shimcha ma’lumot; nomi ko‘rinmasa javobga “ulangan, nomi ko‘rinmadi” izohi qo‘shiladi.
  Wi-Fi quvvati (`-getairportpower`) ham qaytariladi.
- **Javobdagi majhul nisbat (1.15.2):** model ba’zan “saqlandim”, “yuborildim”, “qo‘shildim”
  derdi — ya’ni ishni o‘zi emas, kimdir unga qilgan bo‘lib chiqardi. `understand.fixReply`
  (majhul nisbat + 1-shaxs qo‘shimchasi o‘zbekchada hech qachon to‘g‘ri emas, shuning uchun
  almashtirish xavfsiz) javob ekranga/ovozga chiqishdan oldin bir marta o‘tkaziladi —
  Jarvis, oddiy suhbat va zaxira rejimda. “Fayl saqlandi” kabi to‘g‘ri shakllarga tegilmaydi.
- **Matn buzilishining qolgan uchlari va takroriy ish (1.15.1):** 1.15.0 da faqat YOZISH yo‘li
  tuzatilgandi; o‘sha kodlash xatosi yana yettita joyda turgan ekan — foydalanuvchi matni
  AppleScript skriptining ichiga yozilsa, osascript uni eski Mac kodlashi deb o‘qiydi.
  Endi hammasi `argv` orqali: brauzerda JS yurgizish (`js()` — `fill_web` bilan o‘zbekcha matn
  yozilsa buzilardi), sahifa ochish (`openUrl`), varaq qidirish (`focusTab`), tugmani nomi
  bo‘yicha bosish (`click` — “Yuborish”/“Отправить”), menyu bosish (`menu` — “Fayl › Saqlash”),
  `trash_file` (o‘zbekcha nomli faylni Finder topa olmasdi), `quit_app`, `notes_search` va
  `contacts_search` (qidiruv so‘zi buzilsa, yozuv BOR bo‘lsa ham “topilmadi” degan yolg‘on javob).
  `notes_search`/`contacts_search` ilgari qidiruv so‘zidan qo‘shtirnoqni ham o‘chirib tashlardi.
  **Takror:** prompt qoidasi yetarli emas edi — endi `LoopGuard` kod darajasida qo‘riqlaydi
  (`onceOnly`, `this.done`): `note_add`, `reminder_add`, `calendar_add` va 40 belgidan uzun
  `type_text` AYNAN bir xil argumentlar bilan ikkinchi marta BAJARILMAYDI — model
  “allaqachon qilingan, natijani tekshir” javobini oladi. Bu aylanish emas, shuning uchun ish
  to‘xtatilmaydi; xato bergan urinish va bosish/ko‘rish kabi vositalar bloklanmaydi.
  **Jim yiqilgan tugma:** 18 ta `async` ishlovchida `try` yo‘q edi — IPC xato bersa tugma
  bosiladi-yu hech narsa bo‘lmasdi. Endi `unhandledrejection` BITTA joyda ushlanib egasiga
  “Bajarilmadi: …” toast’i ko‘rsatiladi (ataylab bekor qilingan ish bundan mustasno, bitta
  xato uchun bitta xabar). Test: `test/matn.test.js` (18 ta) — naqsh qaytib kirsa qadoq
  yig‘ilmaydi.
- **Mayda nuqsonlar supurildi (1.14.4):** egasi “mayda-mayda muammolar” deb ko‘rsatdi — hammasi tugatildi.
  (1) **Shrift belgilari yo‘q qilindi:** 🔇/🎙 mikrofon, ✕ yopish va o‘chirish, ✓ bajarildi/tarif, ▶ eshitish,
  ■ to‘xtatish, ←/→ strelkalar, ⚠ ogohlantirish, akkaunt nishonidagi `?`, ochish burchagi — barchasi
  chizilgan SVG yoki CSS shaklga almashtirildi (har Mac’da bir xil chiziladi, “soda” ko‘rinmaydi).
  `test/design.test.js` endi butun interfeysni belgi uchun skanerlaydi, shuning uchun qaytib kira olmaydi.
  (2) **Yig‘iladigan sarlavha buzilgandi:** `margin-left:auto` burchakni matndan oldin qo‘yib sarlavhani o‘ngga
  surib yuborardi — `order: 9` bilan burchak o‘z joyiga (o‘ng chet) qaytdi.
  (3) **Model tanlovlari kesilardi:** 440px oynada `grid2` ikki ustun bo‘lib “Sonnet 5.5 — mu…” qolardi;
  `repeat(auto-fit, minmax(200px, 1fr))` bilan tor oynada bitta ustunga tushadi — tanlangan model to‘liq o‘qiladi.
  (4) **“undefined” ekranga chiqmaydi:** ruxsatlar ro‘yxati, vosita soni va imzo satri chala ma’lumotda
  `undefined` yozardi — endi faqat bor qismlar ulanadi.
  (5) **Panel jim o‘lmaydi:** `renderMemory` bitta yo‘q maydonda (`stats`) butun bo‘limni bo‘sh qoldirardi;
  endi obyekt normallashtiriladi va `openPanel` har qanday xatoni ushlab toast beradi.
  (6) Subtitrda aylantirish chizig‘i matn ustiga chiqmaydi (`scrollbar-gutter`), panel pasti keskin kesilmaydi
  (soya), “mikrofon o‘chiq” yozuvi xatodek qizarmaydi — faqat belgisi qizil.
- **Joylashuv tuzatildi: pastki ko‘rsatkich satri (1.14.3):** qadoqdan chiqarib render qilib tekshirilganda ikkita xato
  chiqdi — pastdagi HUD yozuvlari (`TIZIM TAYYOR`, versiya) **mutlaq joylashgan** edi va kontent uzaysa “Suhbatni
  boshlash” tugmasi ustiga chiqib ketardi; sarf satri esa ekrandan tushib qolardi. Endi ular `#hud` qatlamidan olinib,
  boshqaruv ichida **haqiqiy qatorga** (`.hud-foot`: chapda tizim holati, o‘rtada sarf, o‘ngda versiya) joylashtirildi —
  to‘qnashuv tuzilma jihatdan mumkin emas. Yadro bo‘yi derazaga moslashadi (`clamp(126px, 21vh, 208px)`), bosh ekranda
  bo‘sh subtitr maydoni bo‘y talashmaydi. Turkum aniqlash kuchaytirildi (`CMD_RE`: veb/ovoz/fayl/vaqt/tizim/matn
  qoidalari, tartib muhim) va `matn` turkumi qo‘shildi — 40 ta haqiqiy shablonning 30 tasi endi aniq turkum oladi.
- **Bosh ekran: konsol satri va buyruq plitkalari (1.14.2):** yadro ostidagi bo‘lim oddiy iste’molchi ilovasidek edi —
  yirik sarlavha, qo‘shtirnoqdagi misol va oltita bir xil kulrang pilyulya. Uslub yadroga to‘qnashardi. Endi:
  - **Misol — buyruq satri:** `>` belgisi, monospace matn va o‘chib-yonuvchi kursor (`.greet-eg` ichida `.eg-sign`,
    `.eg-text`, `.eg-caret`). Bosilsa o‘sha buyruq bajariladi (avvalgidek).
  - **Bo‘lim sarlavhasi** — `TAYYOR BUYRUQLAR` + chiziq + yangilash tugmasi (`.eg-head`). Avval “Boshqa misollar ↻”
    hech narsaga bog‘lanmay yolg‘iz osilib turardi.
  - **Plitkalar:** bir xil pilyulyalar o‘rniga ikki ustunli grid, har birida **turkum ikonkasi** (chizilgan SVG, emoji
    emas) va buyruq matni. Turkum `cmdKind()` bilan matndan topiladi (xabar / ekran / ovoz / fayl / vaqt / tizim / veb /
    dastur) — odam bir qarashda buyruq nima haqida ekanini ko‘radi. Rang faqat ikonkada: matn oq qoladi, ro‘yxat
    rang-barang bo‘lib ketmaydi. Testlar bog‘langan nomlar (`#egChips .eg-chip`, `#greetEg[role=button]`, `#egMore`)
    o‘zgarmadi.
- **Zarrachali yadro va professional pardoz (1.14.1):** 1.14.0 dagi HUD “oddiy va soda” ko‘rinardi — uch sabab tuzatildi.
  - **Yadro endi haqiqiy 3D zarrachali shar** (`renderer/core.js`, canvas). Sharning sirtiga Fibonachchi spirali bo‘yicha
    teng taqsimlangan 620 nuqta sekin aylanadi; orqadagilari so‘nadi (chuqurlikka qarab shaffoflik va o‘lcham), eng yaqin
    qo‘shnilar ingichka ip bilan bog‘lanadi (bog‘lanishlar bir marta oldindan hisoblanadi — har kadrda qidirish qimmat),
    markazi ichidan yonadi. Har holat o‘z **rangi, aylanish tezligi, yorqinligi va “titrog‘i”** bilan keladi
    (o‘ylaganda sirt titraydi), holatlar orasida **silliq o‘tish** bor. Ovoz balandligi sharni nafas oldiradi
    (`JarvisCore.pulse`). Deraza ko‘rinmay qolsa chizish to‘xtaydi; `prefers-reduced-motion` da aylanish o‘chadi.
    Fayl alohida — yo‘q bo‘lsa ham ilova ishlayveradi, shunchaki shar chizilmaydi.
  - **HUD halqalari sharning tashqarisiga chiqdi** — avval ustma-ust tushib, ikkalasi ham o‘qilmasdi. Endi ichkaridan
    tashqariga: shar › mayda belgilar › uzun belgilar › segmentli yoylar › skanerlovchi yoy.
  - **Emoji olib tashlandi.** `✅/⛔️` o‘rniga chizilgan SVG nishon (`PERM_ICON` + `.perm-mark`): o‘lchami va rangi bizda,
    har Mac’da bir xil. Diagnostika ro‘yxatlarida `OK`/`XATO` yorliqlari (`.m-ok`/`.m-no`).
  - **Vazminlik.** Karta sarlavhalari endi yorqin moviyda baqirmaydi — kulrang matn + kichik moviy belgi + ostida nozik
    chiziq; moviy rang JONLI holat uchun saqlandi. Radiuslar qat’iyroq (r3 14→10px), zichlik oshdi (karta to‘ldirmasi
    s5→s4, maydon balandligi 40→36px, ro‘yxat qatorlari ixcham), statistika kartochkalari tor derazada ham to‘rttasi
    bir qatorda.
- **“JARVIS” HUD interfeysi — to‘liq qayta ishlash (1.14.0):** butun ko‘rinish qorong‘i mashina paneliga aylandi.
  - **Palitra to‘q:** `--bg #04060b` (deyarli qora, ko‘k tagrangli), yuzalar `--surface/--raised`, chiziqlar `--line`.
    Eski iliq amber (`--accent`) va `--teal` olib tashlandi; o‘rniga tizim rangi `--hud #52c7f5` va **holat ranglari**:
    `--calm` (sokin), `--hear` (eshityapti), `--think` (o‘ylayapti), `--speak` (gapiryapti), `--danger` (yozib olmoqda).
  - **Yadro = emotsiya.** `#orb` endi ko‘p qatlamli HUD yadrosi: aylanuvchi segmentli halqalar (`.hud-ring` hr1/hr2/hr3,
    `conic-gradient` + `mask` bilan), skanerlovchi yoy (`.hud-arc`), ovozga javob beruvchi to‘lqinlar (`.ring`) va
    markazdagi “yoy reaktori” (`.core` + `::after` jon nuqtasi). Har holatda rang, porlash VA aylanish tezligi
    o‘zgaradi — o‘ylayotganda tez va siyohrang, eshitayotganda feruza, gapirayotganda yorqin azur.
  - **Holat butun ekranga tarqaladi:** `setOrb()` endi `<body>` ga `st-<holat>` sinfini qo‘yadi va o‘ng burchakdagi
    HUD yozuvini (`#hudState`: SOKIN / ESHITYAPTI / O‘YLAYAPTI / GAPIRYAPTI …) yangilaydi; pastki energiya ufqi
    (`.hud-horizon`) ham shu rangga o‘tadi.
  - **HUD ramkasi:** burchak kronshteynlari (`.hud-cnr`) va monospace texnik yozuvlar (`.hud-tag`) — `#hud` bloki,
    `pointer-events: none`, kontent ostida (z-index 1).
  - **Tugmalar to‘q:** yorqin plomba o‘rniga ichidan yonib turgan HUD tugmasi (shaffof moviy fon + chegara + porlash).
  - **Tuzilma xatolari tuzatildi:** (a) tablar kesilib, ostida xunuk gorizontal scrollbar chiqardi — endi scrollbar
    yashirin, chetlari yumshoq so‘nadi, tor derazada ham silliq suriladi; (b) ovoz ogohlantirishida `<button>` matn
    ichiga qo‘yilgani uchun satr tugma atrofida sinib ketardi — endi `.notice` bloki: xabar o‘z satrida, tugma ostida
    (`showActiveVoice`, app.js); (c) `.eg-chip` mavjud bo‘lmagan `--fg`/`--card` o‘zgaruvchilarini ishlatardi;
    (d) scrollbar ingichka va kontent ustiga chiqmaydi; (e) suhbat pastga yopishadi (`:first-child { margin-top:auto }`).
  - Test: `test/design.test.js` rang shkalasini yangi tokenlar bo‘yicha tekshiradi (`--hud/--hear/--think/--speak`).
- **Kamchiliklarni tugatish — ikki marta toast, offline/online birlashtirildi (1.13.25):** `renderer/app.js` da `offline`/`online`
  hodisalari ikki joyda tinglanardi — biri (eski) faqat toast ko‘rsatardi, ikkinchisi seans holatini boshqarardi — natijada internet
  uzilganda/qaytganda toast IKKI marta chiqardi. Eski dublikat olib tashlandi; bitta birlashgan ishlovchi qoldi: `offline` →
  `toast('Internet uzildi','err')` + `logR` + seans holati + `stopWakeListener()`; `online` → `toast('Internet qaytdi','ok')` + `logR` +
  seans idle + (faqat `settings.wakeWord` yoqilgan bo‘lsa) `startWakeListener()`. `claudeTurn`/agent-sikli xato ishlovi tekshirildi —
  butun oqim `try/catch` ichida, bo‘sh javob va uzilgan sikl (`truncated`) alohida ushlanadi; qo‘shimcha kamchilik topilmadi.
- **Mikrofon sezgirligi — yon ovozlarni rad etish (1.13.24):** `SpeechGate` endi `minLoud`/`noiseMult` parametrlarini oladi;
  `renderer/app.js` `MIC_SENS` uchta daraja beradi — **sensitive** (jim xona), **normal** (standart), **strict** (shovqinli joy:
  minLoud 0.030, noiseMult 4.5, auto-gain O‘CHIQ — uzoq/yon ovozni kuchaytirmaydi). Sozlama: Qurilma tab › “Ovoz sezgirligi”
  (`#sMicSens`, `settings.micSensitivity`). `mic.start` har seansda shu darajani qo‘llaydi (seans, live, mikrofon tiklanishi).
  Maqsad: foydalanuvchi gapirganda yoni-atrofdagilarning ovozi kirib qolmasin — faqat mikrofonga yaqin, baland ovoz eshitiladi.
  Test: `test/speech.test.js`.
- **Ovoz mustahkamligi + “Hey Suhbat” (1.13.14):**
  - **Mikrofon uzilishini tiklash:** `Mic` endi `track` “ended”ni tinglaydi (`onLost`); ish paytida quloqchin uzilsa — `handleMicLost`
    xabar berib standart mikrofonga o‘tadi (`micHandler` ikkala dvigatel uchun umumiy). `track.stop()` “ended” bermaydi, shuning uchun
    oddiy tugatish buni qo‘zg‘atmaydi.
  - **Internet holati:** `startSession` boshида `navigator.onLine===false` bo‘lsa aniq “Internetga ulanmagansiz” deydi; `offline`/`online`
    hodisalari seans holatini yangilaydi va wake tinglovni to‘xtatadi/tiklaydi.
  - **Mikrofon ko‘rsatkichi:** `#micInfo` — seansda faol mikrofon nomi (🎙) yoki “🔇 o‘chiq”.
  - **“Hey Suhbat” uyg‘otuvchi so‘z (ixtiyoriy, standart O‘CHIQ — `settings.wakeWord`, `#sWakeWord`):** seans yo‘q paytda alohida
    `wakeMic` tinglaydi; qisqa gap (0.3–3.2 s) eshitilsa `wake:check` IPC uni transkripsiya qilib `understand.wakeMatch` bilan tekshiradi
    (“suhbat/suhbatdosh/suxbat/suhba”, gapning 1–2 so‘zida). Topilsa seans boshlanadi, qolgan gap (`rest`) birinchi buyruq sifatida
    `sendTypedText` bilan yuboriladi. Seans boshlanganda wake to‘xtaydi, tugaganda tiklanadi. Test: `wakeMatch` (`test/understand.test.js`).
- **Transkripsiya aniqligi (1.13.15):**
  - **Kirill → lotin:** Gemini o‘zbekchani kirillda qaytarsa `cyrillicToLatin` (`lib/gemini.js`) uni lotinga o‘giradi (ташламайди):
    ko‘p harfli almashtirishlar (ё→yo, ж→j, ц→ts, ч→ch, ш→sh, ю→yu, я→ya, ў→o‘, ғ→g‘, қ→q, ҳ→h) oldin, keyin bitta harflar.
    `cleanTranscript` kirill aniqlansa shu funksiyani qo‘llaydi; transkripsiya promptiga kirill taqiqi qatori qo‘shildi.
  - **Sahna teglari va video to‘qimasi:** `[Music]`, `(applause)` kabi teglar (`SOUND_TAG`) va gap oxiridagi “thanks for watching”,
    “subscribe” kabi video-outro (`TRAILING_OUTRO`) olib tashlanadi — ovoz-tanish modeli YouTube’dan o‘rgangan to‘qimalar kirmasin.
  - **Yangi STT_FIXES (qo‘shimchaga mos):** chrome (xrom/chrom/krom), facebook (feysbuk), tiktok, excel (eksel), word (vord),
    powerpoint (pauer point), viber (vayber), discord (diskord) — “xromni/vayberga” kabi qo‘shimchali shakllar ham tuzatiladi.
  - **sysvocab muvofiqligi:** `fixText` so‘zni inglizcha kanonik shaklga (xrom→chrome) o‘girgach ham dastur yechimi ishlashi uchun
    `spokenCanon` endi kanonik qiymatlarning o‘zini (`CANON` to‘plami + viber/discord/facebook/tiktok) ham tanaydi.
    Test: `test/transcribe.test.js` (`cyrillicToLatin`, `cleanTranscript`), `test/sysvocab.test.js`, `test/understand.test.js`.
  - **Ketma-ket takror (1.13.16):** model shovqinda bir so‘zni 3+ marta takrorlaydi (“och och och”) — `collapseRepeats`
    (`REPEAT`) buni bittaga tushiradi; ataylab urg‘u (2 marta, “tez tez”) tegilmaydi.
  - **O‘z-o‘zini tuzatish (1.13.17):** “telegramni EMAS, whatsappni och” — `correctionTarget` (`lib/understand.js`) “emas”dan
    KEYINGI dasturni oladi, oldingisini `mentioned`dan tashlaydi va promptga “Tuzatish: … ga O‘TMA” eslatmasini qo‘shadi.
    Faqat ikkala tomon ham o‘rnatilgan dasturga yechilsa ishlaydi — oddiy “yaxshi emas” noto‘g‘ri tutmaydi.
    Test: `test/understand.test.js`.
  - **Lokal aniqlik tuzatishlari (1.13.18, eval korpusi bo‘yicha 53→55/58):**
    - **“chat”/“suhbat” ≠ ChatGPT:** `mentionedApps` endi suhbat so‘zlarini (`NOT_APP`) dastur deb olmaydi — “ichida yangi chat och”
      oldindagi dasturda qoladi, ChatGPT’ga sakramaydi. Haqiqiy “chatgpt” hamon topiladi.
    - **Qisqa qisqartmalar (ae/ps/pr/tg):** `sysvocab.resolveInText` aniq 2-harfli `SPOKEN` qisqartmasini endi tanaydi
      (“ae ni och” → After Effects); tasodifiy 2-harfli bo‘laklar hamon chetlab o‘tiladi.
    - Lokal topa olmaganlar (ism+fakt yoki tarix kerak bo‘lganlar) to‘g‘ri AI qatlamiga tushadi — soxta ishonch yo‘q.
  - **Odamga xabar → messenjer (1.13.19, eval 55→56/58):** “Sanjarga yoz / xabar yubor” kabi `send_message` niyatida dastur
    aytilmasa, `preferredMessenger` (`lib/understand.js`) egasi faktlarida tilga olingan messenjerni (masalan “Telegramda yozishadi”)
    oladi; bo‘lmasa o‘rnatilgan odatiy messenjer (`sysvocab.defaultFor('messenger')`, ochig‘i birinchi). `localHints` endi
    `people`/`facts` ni ham qabul qiladi (`understand` ularni `profile`dan uzatadi). Dastur aytilgan bo‘lsa taxmin ishlamaydi.
    Yuborishdan oldin odam+matn tasdiqlanadi. Test: `test/understand.test.js`.
  - **Qisqa/minimal buyruqlar (1.13.20):** birlik “eslatma” → Reminders (avval faqat “eslatmalar”), “yutubni/yutubga”
    qo‘shimchali shakl endi `youtube`ga normallashadi. Eval korpusiga “qisqa” toifa qo‘shildi (xromni och, vskod, ps, ae,
    pr, tg, eslatma qo‘sh…). Test: `test/sysvocab.test.js`.
  - **Bosh ekran chiplari tuzatildi + niyat normalizatsiyasi + takror (1.13.22):**
    - **Chip/misol bosilganda ishlamayotgani tuzatildi** (`renderer/app.js` `runCommand`): `sendTypedText` async bo‘lgani uchun
      eski retry (`if(!send())`) hech qachon qayta urinmasdi; endi natija KUTIB tekshiriladi, seans ulanib/bo‘shaguncha
      ~6×0.4s qayta urinadi, umuman boshlanmasa (kirish/kalit yo‘q) aniq toast chiqadi. Live rejimda ulanish tugaguncha
      tushib qolgan buyruq ham endi yetib boradi.
    - **Niyat normalizatsiyasi:** `localHints` endi `detectIntents`/`extractParams` ni NORMALLASHGAN matndan chaqiradi —
      “xromni och” ham `open_app` beradi (avval “chrome” kerak edi).
    - **Oxirgi buyruqni takrorlash:** “takrorla / yana shu / o‘shani qaytar” — `REPEAT_CMD` butun gap shu ibora bo‘lsa
      `mem.commands`dan oxirgisini oladi (`out.repeat`), AI’ga “shuni qayta bajar” eslatmasi. Uzun gap ichidagi “yana” tegilmaydi.
      Test: `test/understand.test.js`.
  - **Yana async-yuborish tuzatishlari (1.13.23):** `sendTyped` (yozma kiritish tugmasi) ham `sendTypedText` natijasini KUTADI —
    muvaffaqiyatsiz bo‘lsa (band) matn endi yo‘qolmaydi va sabab aytiladi. Uyg‘otuvchi so‘z (“Hey Suhbat”) yo‘li ham endi
    ishonchli `runCommand` orqali boshlaydi/yuboradi (retry bilan), avvalgi 500ms fire-and-forget o‘rniga. Butun interfeys
    tugmalar simlanishi audit qilindi — 67 ta interaktiv element, o‘lik tugma yo‘q.
  - **Ruscha/kirill buyruqlar (1.13.21):** O‘zbekistonda ko‘p ishlatiladigan ruscha buyruqlar endi lokal tanaladi
    (`lib/intents.js`, kirill → translit): “громкость/звук прибавь” → volume_up, “звук убавь / сделай потише” → volume_down,
    “открой/otkroy X” → open_app, “закрой это” → close_window, “закрой <dastur>” → quit_app. O‘zbekcha niyatlar o‘zgarmagan.
    Test: `test/intents.test.js`.
- **Ilova UI:** sarlavhada akkaunt chip (`#btnAccount`), “Suhbatni boshlash” tagida sarf qatori (`#usageLine`),
  birinchi ochilishda `#welcome` (kirish/ro‘yxat yoki o‘z kalitlari), Sozlamalar tablarda: Akkaunt · Ovoz · Qurilma ·
  Umumiy · Murakkab (`#setTabs`, `.pane[data-pane]`). O‘z kalitlari kartasi akkaunt bilan kirganda yig‘ilgan.
  `account:status` IPC → `{plan, sarf, devices, loggedIn, email, name, serverUrl, update}`.
- **Bosh ekran (3.0 uslub):** iliq nafas oluvchi shar (`#orb.idle`), vaqtga mos salomlashuv (`#greetTitle`: Xayrli tong/kun/kech,
  ism), aylanib turuvchi namuna iboralar (`EXAMPLES`, `#greetEg`), seansda ular yashiriladi; xotira paneli statistika
  kartochkalari (`.stat-tiles`). Dizayn o‘zgartirilsa `test/ui-engine.test.js` + Playwright skrinshotlar bilan tekshiring.

### 6.2 Vositalar (188 ta, `lib/mac-actions.js` TOOLS) — `*` = danger
- **Fayl/indeks**: search_files, recent_files, list_folder, read_text_file, list_projects,
  new_folder, move_file, rename_file, write_text_file*, trash_file*, open_path, reveal_in_finder
- **Dasturlar**: list_apps, whats_open, front_document, open_app, quit_app, focus_app, list_windows
- **macOS**: calendar_events, calendar_add*, reminders_list, reminder_add, notes_search, note_add,
  messages_search, contacts_search, clipboard_get/set, take_screenshot, run_applescript*, run_shell*
- **Ekran**: see_screen, read_window, read_text_on_screen (accessibility → OCR), find_on_screen,
  click, press_keys, scroll, menu_click, type_text*, wait, **drag** (tortish), **wait_for**
  (matn chiqishini kutish), **menu_list** (menyuni o‘qish), **window_control** (yig‘/yop/to‘liq
  ekran/ko‘chir/o‘lchov) — oxirgi to‘rttasi 1.19.0
- **Xabar va pochta (1.19.0, `lib/mac-comm.js`)**: message_send* (iMessage/SMS, kontaktdan raqam
  topadi, yuborilgani bazadan tasdiqlanadi), mail_search, mail_send*
- **Media (1.19.0, `lib/mac-media.js`)**: media_control (play/pause/next/prev/stop — pleyer
  AppleScript’i yoki media tugmasi), now_playing
- **Tizim va fayl (1.19.0, `lib/mac-system.js`)**: system_toggle (wifi/bluetooth/dnd/night_shift/
  caffeinate/airdrop), power_action* (restart/shutdown/logout/sleep/screen_off), zip_path,
  unzip_path, copy_path, quick_look, empty_trash*, eject_disk
- **1.21.0 (`lib/mac-extra.js`, `lib/webapps.js`)**: file_info, compare_files, show_hidden_files,
  set_file_tag, download_file*, convert_doc, ocr_image, say_text, audio_device, mic_mute,
  top_processes, force_quit_app*, open_settings_pane (31 bo‘lim), software_update, login_items,
  time_machine, network_speed, vpn_toggle, disk_usage, clean_caches*, timer_set, keyboard_layout,
  screen_record, desktop_control, calendar_move*, mail_action*, make_call*, browser_action
  (21 amal), open_web_service (66 veb-xizmat)
- **1.22.0 (`lib/mac-more.js`)**: printers, print_file*, cancel_prints, bluetooth_devices,
  app_sizes, app_uninstall*, find_dupes, find_by_size, display_setting, set_wallpaper,
  spaces_action, net_info, wifi_password (hamisha ok:false), set_dns*, net_usage,
  site_reachable, port_who, grep_files, git_action (faqat o‘qish), security_status,
  saved_passwords (hamisha ok:false), read_selection, replace_selection*, memory_find,
  memory_forget*
- **1.23.0 (`lib/mac-file.js`)**: pdf_action* (info/text/split/pick/drop/rotate/reorder/merge/
  lock/unlock/to_images/from_images — PDFKit, redact QILINMAYDI), image_action* (sips: info/
  resize/convert/crop/rotate/compress/strip — remove_bg va enhance rad etiladi), media_convert*
  (frame/gif/extract_audio/convert_audio/trim/resize/convert — mp3, tezlik, qo‘shish rad
  etiladi), media_info, screen_time
- **1.24.0 (`lib/mac-sys2.js`)**: access_setting (kirish-qulaylik — SIP sababli faqat bo‘lim
  ochadi, `cursor_speed` dan tashqari), file_manage* (hide/unhide/readonly/writable/alias/
  by_tag/renumber/sort_by_type/empty_folders), crash_reports (list/syslog — `/usr/bin/log`),
  icloud_status (brctl quota), mic_level, office_doc* (doc/sheet/slides — Word/Pages/Keynote
  YO‘Q, RTF/CSV yasaydi), pick_color (screencapture + NSBitmapImageRep), photo_place (mdls
  GPS), contacts_extra (tug‘ilgan kunlar, raqam egasi), app_status (ilovaning o‘z holati)
- **1.25.0 (`lib/mac-sound.js`, `lib/mac-sys3.js`, `lib/eleven-tts.js`)**: sound_check (ovoz
  ROSTDAN chiqdimi — chalib, ayni paytda mikrofondan yozadi; `heard:null` = mikrofon ruxsati
  yo‘q), sound_settings (output/input/alert — qayta o‘qiladi; balans SIP qulfida), play_sound,
  **my_voice_say** (EGASINING klonlangan ovozida gapiradi va eshitilgani o‘lchanadi),
  **my_voice_file*** (shu ovozda mp3 — voiceover/Reels), **my_voice_status** (oylik limit),
  file_tools* (folder_size/owner/dir_diff/split/join/rename_pattern — split yig‘indisi asl
  hajmga teng bo‘lmasa “bo‘ldi” DEMAYDI), file_holder (faylni kim ushlab turgani),
  trash_restore* (savatdan — nomsiz TAXMIN bilan qaytarmaydi), text_stat (so‘z/belgi/o‘qish
  vaqti, lotin↔kirill; ikkilik faylni rad etadi), notify_manage (SON hech qachon qaytmaydi —
  Full Disk Access kerak), world_time (shahar tanilmasa vaqtni to‘qimaydi), tidy_scan (tartib
  hisoboti — HECH NARSA O‘CHIRMAYDI)
- **Ruxsat**: check_permissions, request_screen_permission, open_permission_settings
- **Brauzer (Chrome va Safari)**: open_web, list_tabs, focus_tab, **close_tab** (varaqni NOMI
  bo‘yicha yopish — 1.20.0), read_web_page, click_web, fill_web, scroll_web, web_search,
  browser_status, enable_browser_js, run_web_js*
- **Boshqa AI chati (1.20.0, `lib/delegate.js`)**: ai_chat_task (brauzerdagi Claude/ChatGPT/Gemini
  chatiga topshiriq — matnini ILOVA yozadi), ai_chat_read
- **Adobe**: adobe_status, adobe_commands, adobe_do, adobe_open, adobe_open_project,
  premiere_cut, premiere_clips, premiere_inspect, adobe_script*
- **Jarayon**: say_progress — uzoq ish o‘rtasida bitta ovozli jumla (transkriptga tushmaydi)
- **O‘rganish**: learn_how — bilmagan ishning qadamlarini xotiradan yoki internetdan oladi (1.17.0, bo‘lim 6.12)
- **Qurilma** (`lib/mac-system.js`): system_status, set_volume, set_brightness, set_appearance,
  lock_screen, sleep_mac*, arrange_windows, run_shortcut, list_shortcuts, open_with,
  clipboard_history (fon kuzatuvchi `startClipboardWatch`, 20 ta), remember_phrase (lug‘at)

Yangi vosita qo‘shish: `TOOLS` ga ta’rif (Gemini-uslub schema, `claude.js` o‘zi JSON Schema’ga
aylantiradi) + `impl` ga funksiya + `renderer/app.js` `TOOL_LABEL` ga holat yozuvi + test.
`mac: true` — faqat macOS’da (Linux’dagi testlar uchun `mac: false` bo‘lsa ishlaydi).

### 6.3 Sandbox
`writeRoots` (standart: Desktop, Documents, Downloads, Movies, Music, Pictures, iCloud Drive) —
tashqariga yozilmaydi; `realpathSync` bilan symlink tekshiriladi. Indeks denylist: `.ssh`,
`.gnupg`, `Keychains`, `.aws`, `.env`, brauzer profillari. `jarvisAutonomy`: `full` (standart,
so‘ramaydi) | `safe` (danger’da so‘raydi) | `ask` | `suggest` (hech narsa qilmaydi).

### 6.4 Prompt bloklari (`main.js` → `jarvisPromptBlock`)
QOIDALAR → **MURAKKAB ISH** (reja → bajar+tekshir → xato bo‘lsa boshqa yo‘l → say_progress →
bir xabarda bir necha ish → 1–3 jumla hisobot) → PREMIERE/AE → EKRAN → BRAUZER/GMAIL → RUXSAT →
rejimga bog‘liq qism → HECH QACHON AYTILMAYDIGAN GAPLAR (“imkonim yo‘q”, “o‘zingiz qiling”,
“qaysi ruxsatni xohlaysiz?”) → DASTUR NOMI (“premier”, “AE”, “fotoshop” → resolveApp).

### 6.5 Ekran va brauzer
Tartib: `focus_app` → `read_window` (accessibility, koordinata bilan) → ko‘rsatmasa
`read_text_on_screen` (OCR) → `click`/`type_text`/`press_keys` → qayta o‘qib tekshir.
Telegram/Qt/Electron ilovalari accessibility daraxtini bermaydi — faqat OCR.

**O‘Z OYNASINI O‘QIB QO‘YMAYDI (1.18.0).** Egasi “Telegramdan oxirgi xabarlarni o‘qib
ber” dedi; ilova olti marta “ekranda faqat o‘zimizning suhbatimiz ko‘rinyapti” dedi,
ruxsatdan gumon qildi va to‘rt marta mayda savol berdi. Ruxsat aybdor emas edi — kod:
- `screenText({app})` OCR’ga `app` ni BERMASDI: `ocr.readScreen({screen})` har doim
  BUTUN EKRANNI oladi, eng oldinda esa ko‘pincha AI Suhbat oynasi turadi. Ya’ni ilova
  o‘z interfeysini (“Tinglayapman…”, “TIZIM TAYYOR”) Telegram xabari deb o‘qib berardi.
- `ocr.readScreen` da oyna rasmi sharti `frontOnly && windowId` edi — `windowId` yolg‘iz
  kelsa jimgina butun ekranga tushardi.
- `findOnScreen` da `app` parametri UMUMAN yo‘q edi: koordinata eng oldindagi oynadan
  (ya’ni bizdan) kelardi va `click` bizning tugmamizni bosardi — transkriptdagi
  “Qidiruv maydoni ochildi. Nimani qidiramiz?” aynan shu.

Endi: `quiet.windowBox({app})` oynaning **id + joyi + o‘lchamini** beradi;
`ocr.readScreen({windowId, box})` aynan o‘sha oyna rasmini o‘qiydi va normallashgan
koordinatani OYNAGA nisbatan hisoblaydi (`mapLines` — `box.x + nx*box.w`), shuning uchun
qaytgan nuqta bosiladi. `read_text_on_screen({app})` va `find_on_screen({query, app})`
shu yo‘ldan boradi; oyna yig‘ilgan yoki yopiq bo‘lsa `windowTarget` bir marta
`open -a` bilan ochib QAYTA so‘raydi (ilgari “oynasi topilmadi” bilan ish to‘xtardi).
`app`siz chaqirilsa va o‘qilgan matn bizning oynamizga o‘xshasa (`looksLikeSelf` — 10 ta
belgidan kamida 2 tasi) javobda **`self: true`** keladi va izohda “bu matnni egasiga
o‘qib bermaslik kerak, `app` bilan qayta o‘qi” deyiladi. Promptda ham: `app` ni HAR DOIM
ber; “xabarlarni o‘qib ber” — BITTA qadam (`read_text_on_screen({app:"Telegram"})`),
dasturni oldinga chiqarish va ruxsat so‘rash SHART EMAS.
Test: `test/ekran.test.js` (16 ta — soxta OCR bilan haqiqiy `screenText`/`findOnScreen`).

**MAYDA SAVOL BERMAYDI (1.18.0).** “Shunday qilaymi?”, “Qayta ishga tushiraymi?”,
“Nimani qidiramiz?”, “ruxsat bersangiz urinib ko‘raman”, “…ni taklif qilaman” — bular
javob emas, bajarilmagan ish. `understand.asksPermission` shu shakllarni tanaydi
(o‘zbekcha `…aymi/…aymizmi/…aylikmi` + ibora ro‘yxati; so‘roq belgisi shart emas);
haqiqiy aniqlashtirish (“qaysi fayl/odam/chat”) bunga KIRMAYDI — unga haq bor (qoida 7).
`persist.runUntilDone({asks})` bunday javobni ko‘rsa BITTA qo‘shimcha davra beradi va
ijrochiga “SO‘RAMA — QIL” ko‘rsatmasini qo‘shadi (`noAskMessages`); takrorlanmaydi
(`maxAsks = 1`, cheksiz aylanish yo‘q).

**RUXSATNI YOLG‘ON AYBLAMAYDI (1.18.0).** Egasi “hammasiga ruxsat berilgan deb turibdi
menga” dedi, ilova esa ruxsatdan gumon qilishni davom ettirdi. Endi javob ruxsatni
ayblasa (`understand.blamesPermission`) va o‘sha navbatda `check_permissions`
chaqirilmagan bo‘lsa — `main.js` o‘zi ROSTDAN tekshiradi; ruxsatlar joyida bo‘lsa
ayblagan gaplar javobdan olib tashlanadi va “Ruxsatlar joyida — tekshirdim, muammo
ruxsatda emas” yoziladi (`fixBlame`). Rostdan yetishmasa javob o‘zgarmaydi. Chrome’da
“Allow JavaScript from Apple Events” o‘chiq bo‘lsa `enable_browser_js` menyudan o‘zi yoqadi;
bo‘lmasa `read_web_page` OCR’ga tushadi.

### 6.6 Premiere Pro / After Effects ko‘prigi (`lib/mac-adobe.js`)
Egasining o‘z CEP panellari (`~/Desktop/mcp premier pro/`): `bridge-pr/`, `bridge-ae/`.
Protokol: `cmd/<id>.json` (.tmp + rename) → panel faylni o‘chirib ishga oladi →
`res/<id>.json`; `heartbeat.json` bir necha soniyada yangilanadi. `adobe_do` o‘zi dasturni
ochadi (nomni `/Applications` dan topadi), jarayonni kutadi, panel ochilmasa Window → Extensions →
“PR MCP Bridge” / “AE MCP Bridge” ni System Events bilan bosadi (Premiere ~1–2 daqiqa).
AE AppleScript `DoScript` qabul qiladi — panel shart emas; Premiere’da **faqat panel**.

Premiere kesish: public DOM’da kesish yo‘q, faqat QE: `app.enableQE();
qe.project.getActiveSequence().getVideoTrackAt(i).razor("HH:MM:SS:FF")`. Ticks: 254016000000/s.
`premiere_cut({parts | at_seconds})` sinalgan retsept; `adobe_script` xatosi
“X is not a function” bo‘lsa premiere_cut/enableQE’ga yo‘naltiradi.

---

## 7. Avtopilot (`lib/autopilot.js`)
`autopilot` sozlamasi: ertalabki xulosa (08:30), kun davomida Telegram/Gmail kuzatuvi
(har 60 daq, 09:00–21:00), kechqurungi yakun (21:00). Suhbat paytida ishlamaydi
(`app:sessionState`). Bildirishnoma sifatida keladi; bosilsa ovoz bilan aytadi. Aytilganlarning
izi (`told`) saqlanadi — takrorlamaydi; hech narsa topmasa jim. Uxlab qolgan Mac uchun 180 daq
kechikishgacha baribir ishga tushadi. Ilova yopiq bo‘lsa ishlamaydi (tray’da qolishi kerak).

---

## 8. API xatolari — foydalanuvchiga tushunarli
`lib/gemini.js explainError()` va `renderer/engines.js explainGemini()` (ikki nusxa bir xil, test
tekshiradi): 402/“prepayment credits are depleted” → “Gemini hisobida kredit yo‘q — ai.studio/projects …”;
API key invalid/401/403 → kalit noto‘g‘ri; 429/quota → limit. Billing/kalit muammosi sessiyani
sabab bilan yakunlaydi (qayta ulanmaydi, zaxiraga o‘tmaydi), Sozlamalarni ochib kalit tagida
“hisobni ochish” havolasini ko‘rsatadi. `gemini.testKey()` modellar ro‘yxatidan keyin 5 tokenli
haqiqiy so‘rov yuboradi (ro‘yxat pulsiz loyihada ham ishlaydi — shu tufayli 1.12.0 gacha
“Tekshirish” yolg‘on “Ishlayapti” derdi).

Google Prepay: 2026-mart dan yangi akkauntlar faqat Prepay; AI Studio hamyoni Google Cloud
billing’dan alohida, sinxron yo‘q. Kredit `aistudio.google.com/billing` → Buy credits.

---

## 9. Qadoqlash va yetkazish

Build skriptlari loyiha ichida, `build/`:
- `release.sh` — **bitta buyruq**: `sh build/release.sh "Sarlavha"` → versiya o‘zi oshadi (1.13.1 → 1.13.2 …;
  aniq versiya: `sh build/release.sh 1.14.0 "Sarlavha"`), barcha testlar, staging, asar, tekshiruv, `.pkg`, manba zip →
  `dist/`. Testlardan biri yiqilsa qadoq yig‘ilmaydi va versiya raqami sarflanmaydi. Har qadoq o‘ziga xos nom oladi
  (`AI-Suhbat-<versiya>.pkg`, brauzer “(1)” qo‘shmaydi). Qadoq saytga ham qo‘yiladi: `public/downloads/` (oxirgi 3 ta)
  + `api/_lib/releases.json`; sayt havolalari `/yuklash` (→ `api/_lib/yuklash.js` via `api/version.js?x=yuklash`) orqali eng yangisiga yo‘naladi.
  **Yig‘ilgandan keyin `.pkg` faylining o‘zi suhbatga yuboriladi** (1-bo‘lim, 11-qoida) — fayl yo‘lini
  aytib qo‘yish kifoya emas, chunki egasi uzoqdagi konteynerga kira olmaydi.
- `mkpkg-update.py` — yangilanish `.pkg` (preinstall + postinstall, pastda)
- `mkpkg_proven.py` — sof Python xar + BOM + cpio yozuvchi (Xcode/pkgbuild shart emas)
- `verify_asar.py` — asar ichida har bare `require` va har `dependencies` yozuvi bor-yo‘qligi
- `mkpkg.py`, `verify_pkg.py` — to‘liq o‘rnatuvchi (Electron qobig‘i bilan) uchun, kamdan-kam

Kerakli: `node`, `python3`, `npm i` (msedge-tts), `npm i -D @electron/asar playwright`
(ikkisi dev — qadoqqa kirmaydi). Qo‘lda qilinadigan yo‘l (release.sh shuni qiladi):
```
1. package.json versiyasini oshir
2. staging nusxa: assets lib main.js node_modules package-lock.json package.json preload.js renderer
   (test/ va build/ KIRMAYDI, .DS_Store yo‘q, node_modules KIRADI)
3. @electron/asar createPackage(staging, app.asar)
4. python3 build/verify_asar.py app.asar       # o‘tmasa — yetkazma
5. python3 build/mkpkg-update.py app.asar AI-Suhbat-X.pkg X "AI Suhbat X — sarlavha"
6. manba zip (node_modules’siz, test va build bilan) → Desktop; eskisi _eski-qadoqlar/ ga
```
Sog‘lom qadoq ~1.2 MB; ~150 KB bo‘lsa node_modules tushib qolgan.

Skriptlar (`mkpkg-update.py` ichida):
- **preinstall**: ilovani yopadi (osascript quit → pkill → pkill -9, helper jarayonlar) — payload
  tushishidan OLDIN. Sabab: ishlab turgan jarayon ostida bundle o‘zgarsa macOS 26 TCC ruxsatlarni
  bekor qiladi (“har yangilashda qayta yoqish” muammosi shu edi).
- **postinstall**: `app.asar` o‘rnida, bundle `codesign --identifier uz.abdulloh.aisuhbat` bilan
  o‘z sertifikati (“AI Suhbat Imzo”, `imzo.keychain-db`) orqali imzolanadi (ad-hoc fallback),
  keyin `launchctl asuser … open -a` bilan foydalanuvchi nomidan qayta ochiladi.
  Designated requirement har buildda bir xil: `identifier "uz.abdulloh.aisuhbat" and certificate
  leaf = H"daf800ec…"` — shuning uchun Accessibility/Screen Recording ruxsatlari saqlanadi.
  Log: `/tmp/ai-suhbat-update.log`.

Ruxsatlar (macOS 26, System Settings → Privacy → “Device Control and Data Access”):
Accessibility (bosish/yozish/oyna o‘qish), Screen Recording (ekranni ko‘rish), Automation
(dasturlarni boshqarish), Mikrofon. “Kompyuterim” paneli tekshiradi va kerakli oynani ochadi.
Screen Recording tekshiruvi — haqiqiy skrinshot + OCR (4+ qator = ishlaydi).

---

## 10. Testlar
`test/*.test.js` — 44 fayl. Yugurish: `node test/<fayl>`; UI testlari uchun
`PW=<playwright node_modules yo‘li> node test/ui-engine.test.js`. Hammasi:
```
for t in test/*.test.js; do PW=/opt/node-tools/node_modules node "$t" | tail -1; done
```
| fayl | nima |
|---|---|
| adobe | ko‘prik protokoli (soxta panel), auto-ochish, retseptlar (mock Premiere DOM) |
| audio | Mic zanjiri source→worklet→destination, resampling, playback |
| autopilot | jadval, kechikish, takrorlamaslik, jim qolish |
| billing | 402/kalit/limit izohlari, soxta Gemini serveri bilan testKey |
| browser | Chrome vositalari, JS o‘chiq holat, OCR fallback |
| claude | Messages API, tool sikli, caching, fallback, budjet |
| complex | say_progress, MURAKKAB ISH qoidalari, renderer ulanishi |
| design | CSS shkalalar, panel tuzilmasi |
| intents | 7979 ibora/2291 niyat: o‘z misoliga tushish, kirill, parametrlar, xavf belgisi |
| sysvocab | tizim turkumlari, so‘zlashuv nomlari → dastur, TIZIM bloki |
| transcribe | turkcha harf → qayta eshitish, to‘qima “No.”, umumiy taymaut |
| persist | davom etish: qadam/vaqt davom, bekor/takror to‘xtaydi, chegaralar |
| fixes | 1.9.2 dagi 58 bug regressiyalari |
| jarvis | indeks, sandbox, resolveApp, prompt bloklari |
| mac-tts, tts | ovoz manbalari, bo‘laklash, yopishqoq tanlov |
| mac-ui | ekran vositalari, OCR skripti, ruxsat tekshiruvlari |
| speech | SpeechGate + haqiqiy worklet sintetik signallarda; 1.16.2 — pasaytirilgan chegara, o‘z-o‘zini sozlash, `boostPcm16`/`AutoGain`; 1.16.7 — `InputLevel`/`amplify` (kirish darajasi tenglashtiriladi) |
| websearch | brauzersiz qidiruv: DDG/YouTube parserlari haqiqiy sahifa fixture‘larida, 403/5xx/timeout/redirect; `LIVE=1` bilan haqiqiy so‘rov |
| qolsiz | CarMode: ovozga qisqartirish, tasdiq, `needsScreen`, `micPreset` |
| navbat | navbat (`lib/queue.js`): tartib, takror, qayta urinish, saqlanish |
| ulash | besh modulning ILOVAGA ulanganini qo‘riqlaydi (manba matnini tekshiradi) |
| organ | o‘rganish qatlami: xotira→internet tartibi, o‘zbekcha qo‘shimcha, takror yozilmaslik, manbasiz javob rad etilishi, sinxron |
| xalaqit | 1.41.0: sichqoncha/tortish/varaqlash pid’ga (global `CGEventPost` yo‘q), oyna rasmi bilan tasdiq, rasm o‘zgarmasa e’lonli ekran olish, `always` da hech qachon olinmasligi, `in_window` koordinatasi |
| ekran | 1.18.0: oyna rasmidan o‘qish (`windowId`+`box`), o‘z oynasini tanish (`self`), mayda savolni ushlash, yolg‘on ruxsat ayblovi |
| boshqaruv | 1.19.0: tortish/kutish/menyu/oyna, xabar va pochta yuborish (raqam to‘qilmaydi, tasdiq), media, tizim kalitlari va quvvat, sandbox, Safari, `trimTalk` (GAPSIZ), 17 yangi vositaning ulanishi |
| zanjir | 1.20.0: ketma-ket vazifa bo‘linishi (xabar tanasi va shart BO‘LINMAYDI), boshqa AI chatiga topshiriq (yuborilmasa “yubordim” demaslik, parol yozmaslik), Instagram = varaq, gate o‘zi yon berishi, o‘lchangan mikrofon chegarasi |
| kamchilik | **1.25.1**: `sound_check` ovoz ZANJIRIDAN o‘tishi (Edge uz-UZ → Gemini → Mac), vaqtinchalik mp3 ning o‘chirilishi, Mac ovozi inglizcha bo‘lsa “o‘zbekcha gapirdim” demaslik, Gemini xom PCM uchun WAV sarlavhasi; **1.25.0**: 1187 kundalik iltimos skaneri — ovoz ROSTDAN karnaydan chiqqanini mikrofon bilan o‘lchash (`wavWindows` `data` bo‘lagini QIDIRADI, 44 bayt deb taxmin qilmaydi), mikrofon ruxsati yo‘qligida `heard:null`, mute sababi, SIP balansi va ogohlantirish ovozi rad etilishi, 13 yangi vosita, EGASINING KLONLANGAN OVOZI (kalitsiz hech narsa yuborilmaydi, mp3 imzosi tekshiriladi, limit tugasa `quota` → Edge/Mac, kalit jurnalga chiqmaydi, “ovozingizda aytdim” yolg‘oni mumkin emas), split yig‘indisining asl hajmga tengligi, nomsiz savat qaytarishning rad etilishi, ikkilik faylni matn deb o‘qimaslik, bildirishnoma SONINI to‘qimaslik, tanimagan shaharda vaqtni to‘qimaslik, `tidy_scan` hech narsa o‘chirmasligi; 1.21.0 + 1.22.0 + 1.23.0 + 1.24.0: 977 kundalik iltimos skaneri — 10 kirish-qulaylik/fayl/hisobot vositasi, SIP domeniga YOZILMASLIGI va “yoqdim” demaslik, Spotlight teg kechikishi, `/usr/bin/log` to‘liq yo‘li (zsh ichki buyrug‘i), `.diag` sarlavhasi, `calendar_add` takrorlanishini qayta o‘qishi, Office yo‘qligi; 777 kundalik iltimos skaneri: 777 kundalik iltimos skaneri — 5 fayl/media vositasi (pdf_action/image_action/media_convert/media_info/screen_time), `parsePages`, yo‘q fayl uchun “bajardim” demaslik, QILA OLMAYDIGAN amallarning rad etilishi (mp3/redact/remove_bg/speed/join), EXIF chegarasi, `jxaJson` JSON talabi, Dock joyining qayta o‘qilishi; 577 kundalik iltimos skaneri (`test/eval/scan.js`) — 25 yangi vosita, takror niyat kaliti, `TOOL_NAMES` eksporti, `URL_ACTS` ok:false, parol to‘qilmasligi, `git_action` yozishni rad etishi, `memory.forget`; 349 iltimos skaneri (`test/eval/scan.js`) — veb-xizmat jadvali, 29 yangi vosita va ularning UI yorliqlari, promptdagi vositalar ro‘yxatining haqiqiyligi, noto‘g‘ri ulangan niyatlar, “PDF’ni” kabi qisqartma + apostrof |
| tushunish | 1.19.1: baholashdan chiqqan kamchiliklar — yalang‘och dastur nomi (“ps”) vazifa deb tanilishi, STT tuzatishlarining qo‘shimcha bilan ishlashi va takror qo‘llanmasligi, joy zanjiri (“chromeda youtube”), promptdagi vositalar ro‘yxatining haqiqiyligi, yangi niyatlar, baholash harnessining proksi muhiti |
| ulanish | ulanish oynasida aytilgan gap yo‘qolmasligi (soxta WebSocket + haqiqiy LiveSession), mikrofon iliqlanishi, TO‘LIQ ESHITISH (1.17.0 `openEar`) |
| tosiq | 1.16.6: “o‘sha sozlamani yoq” (allow_now), bajarilmagan ishni “qildim” demaslik (guardDone), uyg‘otuvchi so‘z, “Tayyormi?” kartasi |
| ui-engine | Chromium’da haqiqiy index.html, stub ko‘prik: rejim tanlovi, kalit holatlari |

UI ishi uslubi: `index.html` ni Chromium’da stub `window.hamdard` bilan ochib har panelni
skrinshot qilish (ui-engine testidagi stub namuna). Ko‘r dizayn qilinmaydi.

---

## 11. Saboqlar (qayta qadam bosmaslik uchun)

- **“Bajardim” deyish uchun TIZIMDAN tasdiq kerak, buyruqning xato bermasligi yetarli emas**
  (1.25.0). `say` ovoz o‘chirilgan Mac’da ham muvaffaqiyat qaytaradi. Ovoz uchun yagona isbot —
  karnay → havo → mikrofon zanjiri: chalayotganda yozib olib, jimlik bilan solishtirish.
  Shu qoida boshqa joyda ham amal qiladi: natijani O‘SHA tizimdan qayta o‘qimagan javob — taxmin.
- **Audio formatining sarlavha uzunligini TAXMIN QILMA** (1.25.0). WAV uchun “44 bayt” deb
  yozilgan kod `AVAudioRecorder` yozuvida ishlamaydi — o‘lchangan offset 4096. Bo‘lak (`data`)
  QIDIRILADI. Bu turkumdagi xato jim bo‘ladi: raqamlar chiqadi, lekin ular axlat.
- **Tashqi xizmatning LIMITI tugashi — kutilgan holat, xato emas** (1.25.0). Egasi “baribir
  tugab qoladi” dedi; shuning uchun limit tugashi (`quota`) alohida sabab bo‘lib qaytadi va
  zanjir o‘zi zaxiraga tushadi. Bitta xato xabari bilan to‘xtash — ilovani jim qoldirish.
- **Kalit izlash uchun ruxsat so‘ralmaydi, kalit SO‘RALADI** (1.25.0). Egasining Mac’idagi
  fayllardan API kalitini `grep` qilish urinishi tasniflovchi tomonidan rad etildi — to‘g‘ri
  qaror. Yo‘l: ilovada maydon yasash, kalitni egasi bir marta kiritadi, kod uni faqat
  `settings.json` da ko‘radi va jurnalga chiqarmaydi.

- **JXA skripti oxirgi ifoda qiymatini qaytaradi** — `function main(){}` yozib chaqirmaslik
  natijani yo‘qotadi; skript `JSON.stringify(out)` bilan tugasin.
- **`getUserMedia({sampleRate})` so‘rov, va’da emas** — 48 kHz garnitura 48 kHz beradi; Mic har
  bo‘lakni dvigatel kutgan tezlikka resample qiladi. Playback konteksti pin’siz (24000 emas).
- **Capture grafi chiqish qurilmasiga bog‘lanmasin** — `MediaStreamAudioDestinationNode`
  ishlatiladi, `ctx.destination` emas (Jabra tanlanganda mikrofon o‘lgan edi).
- **`store.js` da standart qiymatni o‘zgartirish egasiga yetmaydi** — settings.json eski
  qiymatni saqlab turadi; `migrate()` ga bir martalik migratsiya kerak.
- **Testlar manba daraxtida yuguradi, qadoq esa boshqa narsa** — `verify_asar.py` shart.
- **Bir xil scope’da ikkita `function run()`** — ikkinchisi birinchisini jimgina yeydi (test bor).
- **Pipeline’ni qayta yozganda zanjirni test qil, uchlarini emas** (1.7.6: `src.connect(node)`
  tushib qolgan, hamma mikrofon jim).
- **Gemini Live’ni tekshirish** uchun model nomlari `preview` — o‘zgaradi; 404 fallback bor.
- **Premiere API’ni model o‘ylab topadi** — retseptlar (`adobe-recipes.js`) + xato izohi.
- **System Events oyna sarlavhasi Accessibility orqali o‘qiladi**, Screen Recording emas —
  ruxsat tekshiruvi haqiqiy skrinshot bilan bo‘lsin.
- **OCR butun ekranni o‘qiydi — oyna emas.** `screencapture` ga `-l <windowId>` bermasa
  rasm eng oldindagi oynani (ko‘pincha AI Suhbat’ning o‘zini) oladi, ya’ni ilova o‘z
  interfeysini “Telegram xabarlari” deb o‘qib beradi. Ekrandan o‘qiydigan har yangi yo‘lga
  `app` → `windowBox` → `{windowId, box}` zanjirini uzatish SHART; `box`siz koordinata
  oynadan tashqariga bosadi.
- **“Ishlamadi”ni ruxsatga yozib qo‘yish — eng qimmat yolg‘on.** Ruxsat ayblanishidan
  oldin `check_permissions` bilan tekshirilsin: 1.16.6 va 1.18.0 da ikki marta shu
  sababdan egasi ruxsatlarni qayta-qayta yoqib, vaqt va API puli yo‘qotdi.
- **“Vosita yo‘q” ham kamchilik, nafaqat buzuq vosita.** 1.19.0 da 17 ta oddiy ish
  (tortish, xabar yuborish, musiqani to‘xtatish, Wi-Fi) shunchaki VOSITASI yo‘qligi uchun
  bajarilmasdi, model esa buni “imkonim yo‘q” yoki ekrandan taxmin bilan yopardi. Yangi
  kamchilik izlaganda avval `TOOLS` ni egasining oddiy iltimoslari ro‘yxati bilan solishtir.
- **Niyat lug‘ati noto‘g‘ri vositaga ishora qilsa, niyatni tanish FOYDASIZ.** `pause_media`
  → `press_keys` (Space) edi: gap tanilardi, ijro esa boshqa narsa qilardi. Yangi vosita
  qo‘shsang `lib/intents.js` dagi mos niyatni ham ko‘chir.
- **Shartli ifodaning ikki tarmog‘i bir xil bo‘lishi — jim o‘lim.** `mac-browser` da
  bundle id tanlashda ikki tarmoq ham Chrome berardi: xato ko‘rinmasdi, shunchaki Chrome
  bo‘lmagan Mac’da butun brauzer qatlami ishlamasdi. Test `BUNDLES` qiymatlari takrorlanmasligini
  qo‘riqlaydi.
- **Baholash harnessining o‘zi ham yolg‘on gapirishi mumkin.** 1.19.1 da 133 holat “AI javob
  bermadi (403)” bo‘lib chiqdi va bu “tushunish buzilgan” degan xulosaga olib borishi mumkin edi;
  aslida Node’ning `fetch`i proksini o‘qimagan. Baholash 0 ga yaqin natija bersa — AVVAL bitta
  so‘rovni qo‘lda yubor, keyin kodni ayblang.
- **`\b` o‘zbekcha qo‘shimchada uziladi.** “fotoshop**ni**”, “klod**ga**”, “premiere**da**” —
  `\b...\b` naqsh bunday so‘zni TOPMAYDI, ya’ni tuzatish faqat yalang‘och so‘zda ishlaydi.
  Har bir STT/ibora naqshiga qo‘shimcha (va bog‘lovchi unli) qo‘shilishi shart; natijaga esa
  qo‘shimcha QAYTA ulanadi.
- **Almashtirish naqshi O‘Z natijasiga tushmasin.** “premier” → “premiere pro” qoidasi “premiere”
  ichidan yana topilib “premiere proe proda” yasardi. Har bir tuzatishni IKKI marta qo‘llab
  tekshir: `f(f(x)) === f(x)`.
- **Nomni ikki marta ishlatish — jim buzilish.** `SpeechGate` da `this.minFloor` allaqachon
  SHOVQIN tagi uchun ishlatilgan edi; yangi “eng past chegara” ni ham shu nom bilan yozganda
  yumshoq yo‘l (past ovozni eshitish) buzildi va 7 test yiqildi. Yangi maydon qo‘shishdan
  oldin nomni GREP qil.
- **Egasi muammoni ko‘rsatsa — ogohlantirish yetarli emas.** 1.16.8 da “gap tanilmadi” uchun
  toast qo‘shilgandi; 1.20.0 da egasi yana baqirib ko‘rsatdi. Ilova muammoni KO‘RIB turib
  o‘zi hech narsa qilmasa, bu kamchilikning yarmi tuzatilgani — qolgan yarmi: harakat.
- **“O‘rnatilmagan” javobidan oldin brauzerni tekshir.** Instagram, Reels, Gmail, YouTube —
  Mac’da dastur emas, VARAQ. Egasining eng oddiy iltimosi (“chiqib ket”) shuning uchun
  bajarilmay qolgan edi.
- **“Tuzatish” va “qo‘shimcha ish” bir xil emas.** “Trashdan HAM o‘chir” `kind=correction` bo‘lib
  chiqsa ijrochi oldingi (TO‘G‘RI bajarilgan) ishni boshidan qayta qiladi. Inkor belgisi bo‘lmasa
  (“emas”, “yo‘q”, “aytdim”) — bu correction emas, davom.
- **Promptdagi vositalar ro‘yxati — kod emas, shuning uchun jimgina eskiradi.** Tushunuvchi 103
  vositadan 30 tasini bilardi va rejaga mavjud bo‘lmagan yo‘lni yozardi. Ro‘yxatni test bilan
  haqiqiy `TOOLS` ga bog‘la.
- **“Kamchilik ko‘p” — bu o‘lchov talabi, taxmin emas.** 1.21.0 da 210 ta oddiy iltimosdan
  **97 tasi** hech qanday niyatga/vositaga tushmasligi chiqdi; ro‘yxat 349 ga kengaytirilganda
  yana 48 tasi. Yangi kamchilik izlaganda avval SKANER (`test/eval/scan.js`) yugurtir — u
  tarmoqsiz, 1 soniyada ishlaydi va qaysi iltimos “ilova hech narsa qilmaydi” holatida
  qolganini aytadi.
- **O‘lchovning torligi “hammasi ishlayapti” degan yolg‘on beradi.** Birinchi ro‘yxat 0 ga
  tushgandan keyin 140 ta yangi iltimos qo‘shildi va darhol 48 kamchilik chiqdi. Ro‘yxat
  qisqa bo‘lsa — natija chiroyli, foyda yo‘q.
- **Niyat noto‘g‘ri vositaga ishora qilishi UCHINCHI marta qaytdi** (1.19.0, 1.19.1, 1.21.0):
  `screen_record` → `press_keys`, `timer` → `reminder_add`, `call_contact` → `open_web`.
  Yangi vosita qo‘shganda `lib/intents.js` ni GREP qil: `test/kamchilik.test.js` endi har
  niyatning vositasi `TOOLS` da borligini va shu yettitasining aynan qayerga ulanganini
  qo‘riqlaydi.
- **UI yorlig‘i yo‘q vosita — ekranda xom nom.** 39 vosita uchun `TOOL_LABEL` yozuvi yo‘q
  edi, ya’ni egasi “ocr_image” degan inglizcha nomni ko‘rardi. Yangi vosita = yangi yorliq.
- **Apostrof qoidasi harf soniga bog‘lanib qolgan edi.** “Chrome’ni” uchun yozilgan 4+ harf
  sharti PDF, QR, VPN, USB kabi qisqartmalarni tashlab ketdi — ilovaning O‘Z shabloni
  ishlamay turgan ekan. Harf soni bilan emas, RO‘YXAT bilan hal qilindi.
- **Soxta `osaArgs` AppleScript’ni kompilyatsiya qilmaydi.** 1.21.1 da haqiqiy Mac’da
  bir urinishda beshta xato chiqdi: `nd` AppleScript’da BAND so‘z (`2nd`), `softwareupdate -l`
  natijani **stderr**’ga yozadi, `textutil` tanimagan faylda xato BERMAYDI (PNG’ni “txt” qilib
  `ok:true` qaytardi), `System Events … every login item` macOS 27’da javob bermaydi (osascript
  qotadi), va ruxsat yo‘qligida xom “Command failed” xabari egasiga hech narsa aytmaydi.
  Yangi AppleScript yoki yangi tizim buyrug‘i yozilganda — Linux testi yetarli emas.
- **Terminaldagi test ilovaning ruxsatini olmaydi.** macOS Automation’ni JARAYON bo‘yicha
  beradi: `node` qobiqdan Chrome/Mail/Calendar’ga murojaat qilsa ruxsat so‘raladi va skript
  qotadi. Shuning uchun “terminalda ishlamadi” ≠ “ilovada ishlamaydi”; aksincha ham to‘g‘ri.
- **Bir xil kalit ikki marta — JavaScript JIMGINA yeb qo‘yadi.** 1.22.0 da `lib/intents.js`
  ga yangi niyatlar qo‘shilganda yetti kalit allaqachon bor edi; keyingi yozuv oldingisini
  o‘chirib tashladi va `slow_mac` ning sakkiz iborasi (“mac qizib ketdi”) butunlay yo‘qoldi.
  Katta obyektga yozuv qo‘shsang — kalitni GREP qil, test esa takror kalitni qo‘riqlasin.
- **Ro‘yxatni funksiya ichiga yozib qo‘yish ham sintaksis xatosi bermaydi.** 25 vosita nomi
  `TOOL_NAMES` ga emas, `recentTurns()` ning `const out = [` massiviga tushib ketdi: prompt
  tarixi vosita nomlari bilan boshlanardi, vositalar ro‘yxatida esa ular yo‘q edi. Ro‘yxatni
  manba matnidan `indexOf` bilan kesib tekshirgan test ham shu sababdan yolg‘on gapirdi —
  test ro‘yxatni EKSPORTdan olsin.
- **Asinxron testni `try/catch` bilan o‘ralgan sinxron ishlovchiga bermaslik.** Rad etilgan
  va’da `t()` ichida ushlanmaydi: test “0 fail” deb yozadi, keyin butun fayl
  `unhandledRejection` bilan yiqiladi. 1.22.0 da alohida `ta()` navbati qo‘shildi.
- **O‘lchov yana uzaytirildi — yana 100 kamchilik chiqdi (4-marta).** 577 ta iltimosda nol
  ko‘rsatgan ro‘yxat 777 ga uzaytirilganda 100 teshik chiqdi. “Nol kamchilik” hech qachon
  “hammasi ishlayapti” degani emas — bu “ro‘yxatim shu yergacha” degani.
- **Mac’da OLDIN o‘lcha, keyin yoz — bu safar shunday qilindi va foyda berdi.** 1.23.0 da
  yangi modul yozilishidan oldin har bir bog‘liqlik egasining Mac’ida tekshirildi va
  to‘rtta taxmin darhol yiqildi: `ffmpeg` YO‘Q, `afconvert` mp3 yozmaydi, `avconvert
  --listPresets` olib tashlangan, `mdls` Spotlight indeksiga bog‘liq. Agar kod avval
  yozilganda — to‘rttasi ham “ishlayapti” deb yetkazilib, egasining Mac’ida yiqilardi.
- **JXA’da sinf nomi `$.` orqali ko‘rinmasligi mumkin.** `$.PDFDocument` ishlaydi, lekin
  `$.AVURLAsset` — `undefined`. `$.NSClassFromString('AVURLAsset')` kerak, va `CoreMedia`
  `AVFoundation`dan OLDIN import qilinmasa `CMTimeGetSeconds` ham yo‘q. Yangi JXA framework
  ishlatilganda birinchi qadam — `typeof` ni Mac’da tekshirish.
- **Xato bermaydigan API eng xavflisi.** Buzuq faylda AVFoundation `{"duration":0}` qaytardi:
  bu “bilmayman” emas, “0 soniyali video” degan YOLG‘ON fakt. `textutil` (1.21.1) ham
  shunday edi. Har yangi o‘qish yo‘lida “javob bor, lekin ma’nosiz” holatini ALOHIDA
  tekshirish kerak.
- **Bo‘sh massiv — “hech narsa” emas, “hech narsa qilma” bo‘lib chiqadi.** `parsePages('0')`
  bo‘sh massiv qaytarardi; amal jimgina 0 sahifa bilan ishlardi. Tushunilmagan kiritish
  BO‘SH natija emas, `null` (ya’ni “tushunmadim”) bo‘lishi kerak.
- **macOS ba'zi sozlamalarni UMUMAN yozdirmaydi (SIP) — va buni faqat urinib ko'rsang bilasan.**
  1.24.0 da `defaults write com.apple.universalaccess …` “Could not write domain … exiting”
  berdi: VoiceOver, yopishqoq tugma, harakatni kamaytirish, zoom, ekran klaviaturasi, ovoz
  bilan boshqarish — hammasi KOD BILAN yoqilmaydi. `defaults read` esa ishlaydi. Agar kod
  avval yozilganda, ilova 7 ta iltimos uchun “yoqdim” deb YOLG'ON aytardi. Yangi sozlama
  yo'li yozilganda: avval Mac'da YOZIB ko'r, javobni o'qi, keyin vositani loyihala.
- **Dasturning borligi — taxmin, o'lchov emas.** “Wordda hujjat och” iltimosi uchun kod
  yozishdan oldin `/Applications` tekshirildi: egasining Mac'ida Word, Excel, PowerPoint ham,
  Pages, Numbers, Keynote ham YO'Q — faqat TextEdit. Shuning uchun `office_doc` avval
  o'rnatilganini TEKSHIRADI, keyin RTF/CSV qilib yasaydi va buni ochiq aytadi. “Pages'da
  ochdim” degan javob tuzilma jihatdan mumkin emas.
- **Qobiqning ICHKI buyrug'i tizim buyrug'ini yeb qo'yadi.** `log show …` zsh'da
  “too many arguments” beradi, chunki `log` — zsh'ning o'z buyrug'i. `/usr/bin/log` to'liq
  yo'li bilan ishlaydi. Node `execFile` qobiqsiz ishlaganda bu bilinmaydi, lekin qo'lda
  sinaganda “vosita ishlamayapti” degan noto'g'ri xulosa chiqadi. Tizim buyrug'ini HAR DOIM
  to'liq yo'l bilan chaqir (test shuni qo'riqlaydi).
- **Spotlight indeksi kechikishi ikkinchi marta chiqdi** (1.23.0 da `mdls`, 1.24.0 da
  `mdfind` teglar). Yangi qo'yilgan teg darhol indeksga tushmaydi, ya'ni `by_tag` bo'sh
  qaytishi “teg yo'q” degani EMAS. Indeksga bog'liq har qidiruvda “topilmadi” ni qat'iy
  aytmaslik kerak.
- **O'lchov beshinchi marta uzaytirildi — yana 100 kamchilik chiqdi.** 777 → 977. Bu endi
  tasodif emas, qoida: ro'yxatning oxiri — kamchilikning oxiri emas, o'lchovning oxiri.
- **Takror kalit qo'rig'i O'Z ISHINI QILDI.** 1.22.0 da yetti kalit jimgina yo'qolgandi;
  1.24.0 da `show_log` yana takrorlandi, lekin bu safar niyat soni 523 emas 522 bo'lib
  chiqdi va test uni darhol ko'rsatdi — yangisi `system_log` deb nomlandi. O'lchovga
  qo'yilgan qo'riq keyingi safar vaqtni tejaydi.
- **Shablon ishlamasligi niyat emas, FE'L yetishmasligidan ham bo'ladi.** “Hashtag tanla”
  niyatga tushardi-yu `isTaskLike` uni suhbat deb tashlardi: `tanla` fe'li `TASK_VERB` da yo'q
  edi. Yangi niyat qo'shganda misol iborani `isTaskLike` dan ham o'tkazib ko'r.
- **device_bash (Cowork) Linux VM** — codesign/security yo‘q; Mac holatini AE ko‘prigining
  `ae_exec` orqali ko‘rish mumkin (python3 ruxsatsiz, qolgani panelda tasdiq).

---

## 12. Keyin nimalar qilsa bo‘ladi (g‘oyalar, foydasi bo‘yicha)

### Ovoz va quloq
1. **Faqat egasining ovozi.** Hozir gate odam ovozini shovqindan ajratadi, lekin kim gapirganini
   bilmaydi. Yo‘l: 20–30 s “ovoz namunasi” yozib MFCC/embedding o‘rtachasini `settings.json` da
   saqlash (lokal), har segmentni cosine o‘xshashlik bilan solishtirish; past bo‘lsa e’tiborsiz.
   Oddiy MFCC Node/worklet’da yoziladi, tashqi kutubxona shart emas. Mac’dan tashqariga chiqmaydi.
2. **Uyg‘otuvchi so‘z** (“Suhbat”, “Jarvis”) — ilova doimo tinglab tursin, faqat so‘zdan keyin
   sessiya ochsin. Lokal keyword spotting (kichik model yoki transkripsiyasiz band-energiya
   namunasi). Hotkey ⌃⌥H ga qo‘shimcha.
3. **Lokal transkripsiya** (whisper.cpp / Apple Speech `SFSpeechRecognizer` JXA orqali) —
   Claude rejimi Gemini’siz, internetsiz, 402’siz ishlaydi. Apple Speech o‘zbekchani qo‘llamaydi,
   whisper qo‘llaydi (`small`/`medium`, Apple Silicon’da tez). Bu eng katta mustaqillik qadami.
4. **Oqimli TTS** — Edge TTS chunk’larini audio kelishi bilan o‘ynash (hozir bo‘lak to‘liq
   sintez bo‘lib keyin o‘ynaydi). Birinchi so‘zgacha kechikish yana ~40% kamayadi.
5. **Gapini bo‘lish (barge-in) claude-voice’da** — hozir javob o‘qilayotganda gapirsa to‘xtaydi,
   lekin yangi turn eski turn bilan parallel ketishi mumkin (`busy`); navbatga olish kerak.

### Aql va murakkab ishlar
6. **Nazorat nuqtalari** — uzun ish (10+ qadam) o‘rtasida ilova/Premiere qayta ochilsa davom etsin:
   rejani va bajarilgan qadamlarni `sessions/<id>.plan.json` ga yozib borish.
7. **Retseptlar kutubxonasi** — tez-tez so‘raladigan montaj ishlari uchun tayyor zanjirlar
   (“reelsga moslab kes”, “subtitr qo‘y”, “lower third”), `adobe-recipes.js` kabi sinalgan;
   modelga bitta vosita sifatida ko‘rinsin.
8. **Skrinshot farqi bilan tekshirish** — ekran ishidan oldin/keyin `see_screen`, o‘zgarmagan
   bo‘lsa “bajarilmadi” deb hisoblash (hozir faqat matn o‘qish bilan tekshiradi).
9. **Sarf hisobi** — Sozlamalarda bugungi/oylik token va taxminiy $ (Claude usage maydonlari
   qaytadi; Gemini’da `usageMetadata`). 402 ni oldindan ko‘rish uchun.
10. **Loyiha xotirasi** — har `.prproj`/papka uchun alohida yozuvlar (qaysi sequence, qanday
    uslub, oxirgi holat) — `memory.json` ichida `projects: []`.

### Jarvis / Mac
11. **Shortcuts.app** — `run_shortcut` vositasi (`shortcuts run "nomi" -i`): egasi o‘zi yaratgan
    har qanday avtomatlashtirish ovoz bilan chaqiriladi, kod yozmasdan.
12. **Fayl indeksini jonli yangilash** — FSEvents (`fs.watch` roots ustida) bilan yangi fayl
    darhol topiladi; hozir “O‘rgan” tugmasi yoki avtopilot vaqtida.
13. **Telegram/Gmail’ni sana bo‘yicha qidirish** (“kecha Sanjar nima dedi”) — OCR bilan chat
    bo‘ylab varaqlab to‘plash; Gmail’da `read_web_page` + search so‘rovi (`after:`/`before:`).
14. **Oynalarni joylash** (“Premiere’ni chapga, Chrome’ni o‘ngga”) — `set bounds` AppleScript.
15. **Buferxona tarixi** — oxirgi 20 nusxa, “uchinchi nusxani qo‘y”.

### Montaj
16. **Xom footage → qoralama** — papkani berib, `pr_import` + `premiere_cut` + sahna aniqlash
    (`pr_detect_silence`/`pr_detect_scene_edits` ko‘prikda bor) bilan rough cut; montaj
    avtopiloti loyihasi bilan birlashtirish.
17. **Subtitr** — transkripsiya (Gemini yoki whisper) → `pr_add_captions`; ko‘prikda bor.
18. **Eksport nazorati** — `pr_export` dan keyin faylni `ffprobe` bilan tekshirish (davomiylik,
    bitrate) va sifat pasaymaganini tasdiqlash (qoida 3).
19. **Panelni o‘zi o‘rnatish** — bridge CEP paneli yo‘q Mac’da `.pkg` ichidan nusxa ko‘chirish.

### Avtopilot
20. Uchrashuvdan 10 daqiqa oldin brifing (Kalendar + oxirgi yozishmalar).
21. Xotiradagi `followUps` muddati kelganda eslatish.
22. Haftalik hisobot (nima qilindi, qancha suhbat, qancha montaj ishi) — bildirishnoma.
23. Papka kuzatuvi: yangi footage tushsa “montaj qilaymi?” — bitta bosish bilan boshlash.

### Dizayn / UX
24. **Mini rejim** — menyu paneli ostida kichik oyna (shar + holat + kirish), asosiy oyna shart emas.
25. **Birinchi ishga tushirish ro‘yxati** — kalitlar → ruxsatlar → ko‘prik panellari → mikrofon
    sinovi, har biri yashil/qizil.
26. **Jonli gate ko‘rsatkichi** — shar atrofida “ovoz/shovqin” halqasi (gate nima deyotganini
    ko‘rish, sozlashda foydali).
27. **Sozlamalarda qidiruv** va yorug‘ mavzu (`prefers-color-scheme`).
28. **Klaviatura bilan to‘liq boshqaruv** (Esc panel yopadi, ⌘, sozlamalar, ⌘K yozish).

### Texnik
29. **Yangilanishni o‘zi topish** — Desktop’dagi yangi `.pkg` yoki belgilangan URL’ni tekshirib
    “1.13.0 bor, o‘rnataymi?” — bitta bosish (`open` pkg).
30. **Apple Developer ID bilan imzo + notarizatsiya** ($99/yil) — TCC bilan bog‘liq barcha
    ishqalanish yo‘qoladi, Gatekeeper ogohlantirmaydi. Hozirgi o‘z sertifikati ishlaydi, lekin
    “tasdiqlanmagan dasturchi” qoladi.
31. **Electron qobig‘ini yangilash** — hozirgi bundle 1.0 dan qolgan; yangi `mkpkg.py` to‘liq
    o‘rnatuvchi kerak bo‘ladi (Electron versiyasi, arm64+x64).
32. **Crash hisobot** — `process.on('uncaughtException')` → log + keyingi ochilishda “oxirgi
    safar xato bo‘ldi, jurnalni ko‘rasizmi?”.
33. **`settings.json` dagi kalitlarni macOS Keychain’da saqlash** (`security add-generic-password`
    JXA orqali) — fayl o‘qilsa ham kalit chiqmaydi. Terminal talab qilmaydi.

---

## 13. Claude Code bilan ishlash tartibi (tavsiya)

1. Manba: `ai-suhbat-manba-<versiya>.zip` ni ochib, ichida `npm install` (faqat `msedge-tts`),
   keyin `npm i -D @electron/asar playwright` (qadoq va UI testlari uchun). `PW` ko‘rsatilmasa
   `release.sh` loyihaning `node_modules` ini oladi.
2. O‘zgarishdan oldin tegishli testni yugur; o‘zgarishdan keyin hammasini
   (`for t in test/*.test.js; do node "$t" | tail -1; done`).
3. Yangi xatti-harakat = yangi test (`test/<mavzu>.test.js`, boshqalar namuna).
4. `store.js` standartini o‘zgartirsang — `migrate()` ga bir martalik migratsiya.
5. Prompt matnini o‘zgartirsang — `jarvisPromptBlock` testlari (`jarvis`, `mac-ui`, `complex`,
   `adobe`, `browser`) kalit so‘zlarni tekshiradi; ularni ham yangila.
6. Qadoq: `sh build/release.sh <versiya> "<sarlavha>"` (bo‘lim 9); `verify_asar.py` o‘tmasa yetkazma.
7. Yetkazish: `dist/` dagi `.pkg` + manba zip → Desktop; eskisini `_eski-qadoqlar/` ga.
   O‘rnatish: `.pkg` ni ikki marta bosish — ilova o‘zi yopiladi, yangilanadi, qayta ochiladi.
8. Egasi bilan muloqot o‘zbek tilida; javob qisqa, natija birinchi.

---

## 14. Versiyalar (qisqa)

1.0 Gemini Live · 1.1 kayfiyat/persona/chip (keyin olib tashlandi) · 1.2 tray, eslatma, tarix,
qurilmalar · 1.3 AI Suhbat nomi, o‘yinlar (olib tashlandi) · 1.4 OpenAI (olib tashlandi) ·
1.5 Claude dvigatellari · 1.6 Jarvis 1-bosqich (fayl/dastur/macOS, 30 vosita) · 1.7.x ekran
boshqaruvi, OCR, ruxsat tekshiruvlari, audio qurilma tuzatishlari, dizayn · 1.8.x Chrome/Gmail,
“boshqa yo‘lni sina” · 1.9.x soddalashtirilgan asosiy ekran, mute, avtopilot, 58 bug, verify_asar,
kechikish · 1.10.x Premiere/AE ko‘prigi, auto-ochish, preinstall/relaunch, resolveApp, koreycha
transkripsiya tuzatildi · 1.11.0 Premiere kesish retseptlari · **1.12.0** keraksiz funksiyalar
olib tashlandi, SpeechGate, murakkab ish qoidalari + say_progress, dizayn · **1.12.1** Gemini
402/kalit izohi, haqiqiy kalit testi · **1.13.x** tushunuvchi qatlam, akkaunt/tarif, yangi dizayn,
server proksi, versiyali pkg · **1.13.4** 700+ ibora niyat lug‘ati, tizimni o‘rganish, tugatguncha ishlash · **1.13.5** transkripsiya aniqligi, Windows o‘rnatuvchisi · **1.13.6** 24 soatlik sinov, egasi cheksiz, egasi bilan suhbat · **1.13.7** suiiste’molga qarshi himoya (ro‘yxat/kirish/mehmon limiti, uzilgan token), uzun matnda qotish tuzatildi · **1.13.8** barge-in (gapirayotganda to‘xtab eshitish), tashqi mikrofon/quloqchin tanlash, kinodagidek jarayonni ovozda aytib borish, darhol qabul + tushunishni tezlashtirish, “anaqa qil” kabi kontekstli buyruq, tayyor shablonlar · **1.13.9** tayyor buyruqlarni bosh ekranda bosib ishga tushirish (chiplar + bosiladigan misol), 51 shablon 9 toifada · **1.13.10** eshitilgan gap ekranda to‘g‘ri yoziladi (fixText), STT aniqligi, tezkor lokal yo‘l (qisqa buyruq AI’ga bormaydi) · **1.13.11** eshitilgan gap darhol (partial caption) ko‘rsatiladi · **1.13.12** vocabHint shaxsiy lug‘atdan to‘g‘ri shaklni (meant) beradi — o‘rganilgan ismlarni STT to‘g‘ri yozadi. · **1.13.13** doimiy buyruqlar xotirasi (`mem.commands` — “o‘shani/yana/anaqa” eski suhbatlardan topiladi), muvaffaqiyatli vazifadan ham lug‘at o‘rganadi, bo‘sh-eshitishda “yana ayting” javobi, avtomatik model tanlash (`pickBest` — pullik kalit eng yangi modelni oladi). · **1.13.14** mikrofon uzilishini tiklash (`track` ended), internet holati xabari, mikrofon ko‘rsatkichi (`#micInfo`), “Hey Suhbat” uyg‘otuvchi so‘z (ixtiyoriy). · **1.13.15** transkripsiya aniqligi: kirill→lotin (`cyrillicToLatin`), sahna teglari/video-outro (`SOUND_TAG`/`TRAILING_OUTRO`) olib tashlash, yangi STT_FIXES (chrome/facebook/tiktok/excel/word/powerpoint/viber/discord), `spokenCanon` kanonik shakllarni ham tanaydi. · **1.13.16** ketma-ket 3+ so‘z takrori (“och och och”) bittaga tushiriladi (`collapseRepeats`). · **1.13.17** o‘z-o‘zini tuzatish (“X emas Y” → Y ni oladi, `correctionTarget`). · **1.13.18** lokal aniqlik: “chat”/“suhbat” ChatGPT’ga aylanmaydi (`NOT_APP`), qisqa qisqartma ae/ps/pr/tg tanaladi. · **1.13.19** “Sanjarga yoz” — dastur aytilmasa fakt/odatiy messenjerga lokal bog‘lanadi (`preferredMessenger`). · **1.13.20** qisqa buyruqlar: birlik “eslatma”→Reminders, “yutubni” normallashadi, eval korpusiga “qisqa” toifa. · **1.13.21** ruscha/kirill buyruqlar lokal tanaladi (громкость/звук, открой, закрой). · **1.13.22** bosh ekran chiplari tuzatildi (bosilganda buyruq ishlaydi), niyat normallashgan matndan (“xromni och”→open_app), “takrorla/yana shu” oxirgi buyruqni qaytaradi. · **1.13.23** yozma kiritish va uyg‘otuvchi so‘z yo‘llari ham async-yuborishni to‘g‘ri kutadi (matn yo‘qolmaydi); UI tugmalar auditi. · **1.13.24** mikrofon sezgirligi (Sezgir/O‘rtacha/Qattiq) — shovqinli joyda yon ovozlarni rad etadi (`SpeechGate` minLoud/noiseMult, strict’da AGC o‘chiq). · **1.13.25** kamchilik tugatish: internet uzilish/qaytish toasti ikki marta chiqishi tuzatildi (offline/online ishlovchilari birlashtirildi). · **1.14.0** “Jarvis” HUD interfeysi: to‘q qora/ko‘k palitra, ko‘p qatlamli emotsional yadro (aylanuvchi segmentli halqalar, skanerlovchi yoy, yoy reaktori), holat butun ekranga tarqaladi (st-* + HUD yozuvi + energiya ufqi), to‘q tugmalar; tuzilma xatolari tuzatildi (tab scrollbari, matn ichidagi tugma, ingichka scrollbar). · **1.14.1** yadro — haqiqiy 3D zarrachali shar (canvas, 620 nuqta, qo‘shni iplari, holatga qarab rang/tezlik/titroq), HUD halqalari shar tashqarisiga chiqdi, emoji o‘rniga chizilgan nishonlar, vazmin sarlavhalar va zichroq tuzilma. · **1.14.2** bosh ekran: aylanuvchi misol endi konsol satri (kursor bilan), tayyor buyruqlar — turkum ikonkali ikki ustunli plitkalar, bo‘lim sarlavhasi bilan. · **1.14.3** pastki ko‘rsatkich satri haqiqiy qatorga aylantirildi (tugma bilan to‘qnashmaydi), yadro bo‘yi derazaga moslashadi, turkum aniqlash kuchaytirildi. · **1.14.4** mayda nuqsonlar: barcha shrift belgilari (emoji, yopish/bajarildi/eshitish/strelka) chizilgan SVG’ga, yig‘iladigan sarlavha burchagi o‘z joyiga, model tanlovlari tor oynada kesilmaydi, “undefined” yozuvlari yo‘q, panel chala ma’lumotdan o‘lmaydi. · **1.15.0** FON REJIMI — egasi ishlayotganda ekraniga, kursoriga va klaviaturasiga tegmasdan boshqarish (Accessibility → pid’ga hodisa → fokusni qarzga olish → rad etish), `user_busy`, `app` parametri, oyna rasmi; matn argv orqali — “–” endi “вАУ” bo‘lmaydi; matnni tahrirlash va takrorni tekshirish qoidalari. · **1.15.1–1.15.2** o‘sha kodlash xatosining qolgan yettita joyi (brauzer JS/manzil/varaq, tugma va menyu nomi, fayl o‘chirish, eslatma va kontakt qidiruvi) argv‘ga o‘tkazildi; takror ish endi kod darajasida to‘xtatiladi (bitta eslatma/xabar ikki marta chiqmaydi); jim yiqilgan tugma endi sababini aytadi; “Wi-Fi ulanmagan” yolg‘oni tuzatildi (SSID emas, IP bo‘yicha); javobdagi “saqlandim” → “saqladim”. · **1.15.3** qurilma holatidagi yolg‘on raqamlar: disk foizi (tizim jildi o‘rniga ma’lumot jildi), xotira/RAM qo‘shildi, to‘la batareya, ochiq dasturlar ro‘yxati, ekran ruxsati, yorqinlik tekshiruvi. · **1.15.4** eslatma/kalendar sanasi mintaqadan mustaqil (raqamlar argv orqali), ovoz o‘chiq bo‘lsa yoqiladi, haqiqiy qulf (⌃⌘Q), papka ichidagi dasturlar (Adobe/Utilities) topiladi, o‘chirilgan fayl “topildi” deb aytilmaydi, eskirgan indeks yoshi bilinadi, bufer va oyna joylash halol xabar beradi. · **1.15.5** kalendar oynasi bugundan (o‘tgan tadbir ham ko‘rinadi) va vaqti raqamli, eslatmalar muddati bilan, Notes matnidan qidiradi va parcha qaytaradi, xabarlar `attributedBody`dan o‘qiladi (Ventura+), ikkilik fayl “matn” deb o‘qilmaydi, kesilgan ro‘yxat soni yolg‘on aytilmaydi, “0 soniya oldin tekkan” yolg‘oni yo‘q. · **1.16.0** QO‘LSIZ (mashina) rejimi: navbat (`lib/queue.js`) — aytib ketaverish, ovozga qisqartirilgan javob va ovozli tasdiq (`lib/handsfree.js`), AI‘ga bormaydigan boshqaruv buyruqlari va kod bilan hisoblangan vaqt (`lib/carvoice.js`), Claude CLI‘ga ish topshirish (`lib/mac-claude.js` — `claude_code_check/task/ask`), ekran kerak bo‘lgan ish to‘xtaganda bajariladi, internet uzilsa ish yo‘qolmaydi. · **1.16.2** egasining sinovi bo‘yicha: ovoz chegarasi pasaytirildi va gate o‘zini sozlaydi (`sens`), modelga ketadigan yozuv kuchaytiriladi (`boostPcm16`/`AutoGain`, Live VAD `prefixPadding 300` + sezgirlik HIGH), mikrofon sinovi hukm aytadi, brauzersiz internet qidiruvi (`lib/websearch.js` — ob-havo/YouTube endi Chrome‘siz), “rejimini yok” tanaladi (“qorong‘i rejim” esa yoqmaydi), navbat pauzasi qotib qolmaydi, begona yozuvli to‘qima transkript tashlanadi, joy nomlari STT_FIXES‘da. · **1.16.3** 1.16.1 va 1.16.2 birlashtirildi; band paytdagi gapni eshitadigan `stt:quick` ham kuchaytirilgan yozuvni oladi (past ovozli “to‘xta” tanilmay qolmaydi). · **1.16.4** ULANISH OYNASI: Live ulanmaguncha (1–3 s) aytilgan gap endi tashlanmaydi — `preRoll` da kutib, ulanishi bilan tartibi bilan yuboriladi (yozma buyruq ham); Live umuman ulanmasa o‘sha gap zaxira dvigatelga beriladi; mikrofon ochilgandan keyingi ~1.5 s uchun “iliqlanish” (chegara 0.6×) — birinchi “Telegramni och” endi eshitiladi. · **1.16.5** GAPNING BIRINCHI SO‘ZI: gate ochilgunicha o‘tgan kadrlar jimlikka almashmaydi — `LiveSession.look` navbatida 800 ms kutadi va gate ochilishi bilan asl ovoz bo‘lib yuboriladi (“Telegramga kir” endi “ga kir” bo‘lib tushmaydi); 6 kadr “sal yetmadi” kelsa gate majburan ochiladi — past ovozda aytilgan butun gap endi yo‘qolmaydi. · **1.16.6** TO‘SIQNI AYTADI: qo‘lsiz rejim ishni surganda ilova sozlamaning nomini aytadi va “o‘sha sozlamani yoq / qilaver / ruxsat ber” degan gapni lokal tushunib o‘chiradi (`allow_now`), bajarilmagan ishni “yozdim” deb aytmaydi (`guardDone`), “Suhbat” uyg‘otuvchi so‘zi ishlaydi (zaxira 300 ms → 800 ms, STT xatosiga chidamli, eshitilgani ko‘rsatiladi), “Kompyuterim”da yangi “Tayyormi?” kartasi — ruxsat ham, to‘sayotgan sozlama ham bitta ro‘yxatda, har biriga bitta tugma. · **1.16.7** BAQIRISH SHART EMAS: kirish darajasi tenglashtiriladi (`InputLevel` + `amplify`) — mikrofon qanday daraja bersa ham gate va dvigatel BIR XIL balandlikdagi ovozni ko‘radi (past mikrofon 12× gacha ko‘tariladi, baland o‘zgarmaydi, jimlikdagi shovqin chegaradan o‘tmaydi); brauzerning shovqin bo‘g‘uvchisi o‘chirildi (u past/uzoq ovozni yeb qo‘yardi); mikrofon sinovi xom darajani va koeffitsiyentni aytadi. · **1.16.8** TEZ GAPIRGANDA HAM TUSHUNADI: gap o‘rtasida gate yopilmaydi (ulangan nutqda undoshlar gapni ikkiga bo‘lmaydi), past ovozli gap 600 ms emas 300 ms da ochiladi, Live zaxirasi 1.2 s; ovoz kelib turib 12 soniya hech narsa tanilmasa ilova JIM QOLMAYDI (nima qilish kerakligini aytadi); chip buyrug‘i “band” deb o‘lmaydi — seans kerak bo‘lsa qayta boshlanadi. · **1.17.0** TO‘LIQ ESHITISH + O‘RGANISH: Live rejimda mikrofon gate’i endi modelni TO‘SMAYDI (`openEar`) — har kadr asl ovoz bo‘lib Gemini’ga boradi va qaror Google’ning VAD’iga qoladi (ilova faqat o‘zi gapirganda jim bo‘ladi; qattiq/mashina rejimida eski xulq), kuchaytirgich jimlikda shovqinni ko‘tarmaydi; BILMAGANINI O‘RGANADI — `lib/organ.js` + `learn_how` vositasi: xotira → internet (`websearch`, zaxira sifatida modelning `google_search` qidiruvi) → qadamlar xotiraga yoziladi (`memory.recipes`, 60 ta) va boshqa kompyuterga sinxron bilan o‘tadi; manbasiz javob rad etiladi, “imkonim yo‘q” va taxmin bilan bosish taqiqlandi. · **1.18.0** O‘Z OYNASINI O‘QIMAYDI: “Telegramdan xabarlarni o‘qib ber” ishlamagani ruxsatdan emas edi — OCR har doim BUTUN EKRANNI o‘qirdi va eng oldinda AI Suhbat oynasi turardi, ya’ni ilova o‘z interfeysini xabar deb o‘qib berardi; `find_on_screen` da esa `app` yo‘q edi, shuning uchun `click` bizning tugmamizni bosardi. Endi `app` berilsa AYNAN o‘sha dasturning oyna rasmi o‘qiladi (ostida/yig‘ilgan bo‘lsa ham, oldinga chiqarmasdan), koordinata oynaga nisbatan hisoblanadi, o‘z oynasi o‘qilsa `self:true` bilan tan olinadi. Mayda savol (“Shunday qilaymi?”) endi javob deb qabul qilinmaydi — ish qaytadan ishga solinadi; ruxsat ayblansa rostdan tekshiriladi va yolg‘on ayblov javobdan olib tashlanadi. · **1.19.0** MACBOOK TO‘LIQ QO‘LDA + GAPSIZ: audit qilindi va 17 ta yangi vosita qo‘shildi (86 → 103) — sichqoncha bilan tortish (`drag`), natija chiqishini kutish (`wait_for`), menyuni o‘qib keyin bosish (`menu_list`), oynani yig‘ish/yopish/to‘liq ekran/ko‘chirish (`window_control`), iMessage/SMS xabar YUBORISH (`message_send` — kontaktdan raqam topadi, raqamni o‘zidan to‘qimaydi, yuborilgani bazadan tasdiqlanadi), pochta (`mail_search`/`mail_send`), musiqa-video (`media_control`/`now_playing` — “to‘xtat” endi ovozni pasaytirmaydi), tizim kalitlari (`system_toggle`: Wi-Fi/Bluetooth/DND/caffeinate), quvvat (`power_action`: restart/shutdown/logout), arxiv va nusxa (`zip_path`/`unzip_path`/`copy_path`/`quick_look`/`empty_trash`/`eject_disk`); Safari qo‘shildi va brauzer tanlashdagi buzuq shart tuzatildi (ikki tarmoq ham Chrome’ning bundle id’sini berardi — Chrome o‘chirilgan Mac’da 11 vosita ishlamasdi); niyat lug‘ati haqiqiy vositalarga ulandi (ilgari “pauza” → Space tugmasi edi); va GAPSIZ qoidasi kodga tushdi (`understand.trimTalk` — kirish so‘zi, jarayon bayoni, sabab, taklif va dars berish javobdan olib tashlanadi, egasi so‘ragan ma’lumot esa kesilmaydi). · **1.19.1** TUSHUNISH O‘LCHANDI VA TUZATILDI: haqiqiy baholash (153 o‘zbekcha buyruq, Gemini) birinchi marta yugurtirildi — avval harnessning o‘zi yolg‘on 403 berardi (Node `fetch` proksini o‘qimagan, endi `run.js` o‘zi to‘g‘rilaydi); topilgan kamchiliklar: yalang‘och dastur nomi (“ps”, “ae”, “pr”) “chat” deb o‘tkazib yuborilardi, joy zanjirida idish nomi qolib ketardi (“chromeda youtube” → `place_path` bo‘sh), STT tuzatishlarining yarmi o‘zbekcha qo‘shimchada uzilardi va “premiereda” → “premiere proeda” bo‘lib buzilardi (tuzatish ikkinchi marta qo‘llanardi), tushunuvchi promptida 103 vositadan 30 tasi bor edi, 7 ta oddiy gap (“hozir nima o‘ynayapti”, “mac uxlab qolmasin”, “savatni bo‘shat”, “ochmasdan ko‘rsat”, “pochtada o‘qilmagan xat bormi”, “oynani o‘ngga sur”, “kutib tur”) hech qaysi niyatga tushmasdi, “pochta” SMS bazasidan qidirilardi va “imessage orqali yubor” Telegram’ga ketardi; hammasi tuzatildi, korpus 133 → 153 holat, `test/tushunish.test.js` (27 ta) qo‘riqlaydi; “Chrome’ni och” kabi apostrofli buyruq ham endi tanaladi; “trashdan HAM o‘chir” endi tuzatish deb emas, qo‘shimcha ish deb tushuniladi (bajarilgan ish qayta bajarilmaydi). Baholash: 97% → **99.3%** (152/153), tuzatilgan holat alohida tekshirildi (1/1). · **1.20.0** KETMA-KET VAZIFA va BOSHQA AI CHATI + egasining videosidan uchta tuzatish: bitta gapdagi bir nechta ish endi navbatga qadam bo‘lib tushadi (`lib/chain.js` — xabar tanasi va “tugagandan keyin” kabi shart BO‘LINMAYDI), brauzerdagi Claude/ChatGPT/Gemini chatiga topshiriq berish (`lib/delegate.js` + `ai_chat_task`/`ai_chat_read` — topshiriq matnini ILOVA yozadi, parol yozilmaydi, yuborilmasa “yubordim” deyilmaydi); videoda ko‘rilgani: faqat baqirganda eshitardi — endi gate 12 soniyadan keyin O‘ZI yon beradi (`relax()`, 3 qadam) va mikrofon sinovi chegarani O‘LCHAB saqlaydi (`micFloor`, taxmin emas); “Instagramdan chiqib ket” bajarilmagani vosita yo‘qligidan edi — `close_tab` qo‘shildi (106 vosita) va Instagram/Reels/Facebook/TikTok “dastur emas, varaq” deb tanaladi, “o‘rnatilmagan” javobi taqiqlandi. · **1.21.0** 349 kundalik iltimos O‘LCHANDI (`test/eval/scan.js`) va 145 kamchilik tuzatildi: 66 ta veb-xizmat jadvali (`lib/webapps.js`), 29 yangi vosita (106 → 135), niyat lug‘ati 225 niyatga, to‘qqiz niyat noto‘g‘ri vositadan to‘g‘risiga ko‘chirildi, “PDF’ni” kabi qisqartma + apostrof tanaladi; **1.21.1** birinchi marta HAQIQIY Mac’da sinaldi va beshta xato chiqdi (`nd` AppleScript’da band so‘z, `softwareupdate -l` stderr’ga yozadi, `textutil` tanimagan faylda xato bermaydi, `System Events … login item` macOS 27’da qotadi, ruxsat yo‘qligida xom “Command failed”). · **1.22.0** ro‘yxat 577 iltimosga kengaytirildi va darhol 102 kamchilik chiqdi — hammasi yopildi: 25 yangi vosita (135 → 160, `lib/mac-more.js` — chop etish, Bluetooth zaryadi, dastur hajmi/o‘chirish, takroriy va eski fayllar, shrift/kursor/fon/ish stoli, IP/DNS/trafik/port, grep va git o‘qish, xavfsizlik holati, tanlangan matn, xotirani o‘qish va o‘chirish), brauzer sozlamalari uchun halol rad javobi (`URL_ACTS` har doim `ok:false`), pochtaga flag/hammaga javob, niyat lug‘ati 325 niyat × 1544 ibora; yo‘l-yo‘lakay ikki jim xato topildi — yetti niyat kaliti IKKI marta yozilgani uchun `slow_mac` ning sakkiz iborasi yo‘qolgan edi, 25 vosita nomi esa `TOOL_NAMES` ga emas `recentTurns()` massiviga tushib ketgan edi (prompt tarixi buzilardi); parol vositalari ATAYLAB hech qachon parol qaytarmaydi. · **1.23.0** ro‘yxat 777 iltimosga kengaytirildi va 100 kamchilik chiqdi — hammasi yopildi: yangi `lib/mac-file.js` moduli va 5 vosita (160 → 165) — PDF (PDFKit: bo‘lish, birlashtirish, parol qo‘yish/yechish, burish, tartib, rasmga va rasmdan), rasm (`sips`: o‘lcham, format, qirqish, burish, siqish, 40 faylgacha birdan), audio/video (`avconvert` + AVFoundation: kadr, **ffmpeg’siz GIF**, ovozni ajratish, kesish, o‘lcham), `media_info`, `screen_time`; Dock joyi (`dock_left/right/bottom`, natija qayta o‘qiladi); niyat lug‘ati 423 niyat × 1841 ibora, 145 shablon. Yangilik: kod YOZILISHIDAN OLDIN har bir bog‘liqlik egasining Mac’ida o‘lchandi va to‘rtta taxmin yiqildi (ffmpeg YO‘Q, `afconvert` mp3 yozmaydi, `avconvert --listPresets` olib tashlangan, `mdls` Spotlight indeksiga bog‘liq); buzuq faylda AVFoundation xato bermay “0 soniya” degan yolg‘on qaytarishi ham shu sinovda topildi. QILA OLMAYDIGAN ishlar (mp3, redact, suv belgisi, fonni olib tashlash, sifat oshirish, tezlik, videolarni qo‘shish, subtitr yopish) ochiq rad etiladi va test shuni qo‘riqlaydi. · **1.24.0** ro‘yxat 977 iltimosga kengaytirildi va yana 100 kamchilik chiqdi — hammasi yopildi: yangi `lib/mac-sys2.js` moduli va 10 vosita (165 → 175) — kirish-qulaylik (`access_setting`), fayl tartibi (`file_manage`: yashirish, yorliq, faqat-o‘qish, teg bo‘yicha qidirish, ketma-ket raqamlash, turi bo‘yicha ajratish, bo‘sh papkalar), yiqilish hisobotlari va tizim jurnali (`crash_reports`), iCloud joyi (`icloud_status`), mikrofon darajasi (`mic_level`), hujjat/jadval/taqdimot (`office_doc`), ekrandagi rang (`pick_color`), rasm olingan joy (`photo_place`), tug‘ilgan kunlar va raqam egasi (`contacts_extra`), ilovaning o‘z holati (`app_status`); `calendar_add` ga takrorlanadigan va kun bo‘yi tadbir; niyat lug‘ati 523 niyat × 2149 ibora, 181 shablon, 33 sozlama bo‘limi. Kod yozilishidan OLDIN Mac’da o‘lchandi va ikkita muhim taxmin yiqildi: kirish-qulaylik sozlamalari **SIP bilan qulflangan** (kod bilan yoqib bo‘lmaydi — faqat bo‘lim ochiladi, “yoqdim” deyilmaydi) va Mac’da **Word/Excel/PowerPoint ham, Pages/Numbers/Keynote ham yo‘q** (hujjat RTF, jadval CSV bo‘lib yasaladi, taqdimot esa umuman yasalmaydi); `log` zsh’ning ichki buyrug‘i bo‘lgani uchun `/usr/bin/log` to‘liq yo‘li ishlatiladi. · **1.25.0** ro‘yxat 1177 iltimosga kengaytirildi, 102 kamchilik yopildi va egasining talabi bajarildi — **ovoz ROSTDAN kompyuterdan chiqqani isbotlandi**: `sound_check` ovoz chalayotganda mikrofondan yozib oladi va jimlik bilan solishtiradi (haqiqiy Mac’da o‘lchandi: Ping +14.5 dB, gap +28.2 dB, ovoz o‘chirilganda `heard:false` + sabab); yangi `lib/mac-sound.js` va `lib/mac-sys3.js` modullari, 13 vosita (175 → 188) — ovoz tekshiruvi va darajalari, fayl amallari (hajm, egasi, papka farqi, bo‘laklash, qayta nomlash), savatdan qaytarish, matn statistikasi, bildirishnoma, dunyo vaqti, tartib hisoboti; **EGASINING KLONLANGAN OVOZI** (`lib/eleven-tts.js` + `my_voice_say`/`my_voice_file`/`my_voice_status`): ilova javoblarini ElevenLabs’dagi klonlangan haqiqiy odam ovozida o‘qiydi, oylik limit tugasa o‘zi Edge/Mac ovoziga qaytadi va sababini aytadi, ilova ovoz KLONLAMAYDI (bu ElevenLabs saytida qilinadi); niyat lug‘ati 638 niyat × 2496 ibora, 217 shablon 37 toifada. O‘lchangan yangi haqiqatlar: JXA’dan `AVAudioRecorder` ishlaydi, uning WAV sarlavhasi 44 bayt EMAS (4096 — `data` bo‘lagi qidiriladi), ogohlantirish ovozining turini va ovoz balansini kod bilan o‘zgartirib bo‘lmaydi, bildirishnoma bazasi Full Disk Access’siz o‘qilmaydi. · **1.41.0** XALAQIT BERMAY (6.36): koordinata bilan bosish, tortish va varaqlash endi `app` berilsa dastur oynasiga KURSORSIZ (`CGEventPostToPid`, oyna raqami 91/92-maydonlarda) boradi, yetib borgani oyna rasmi sha1 bilan tasdiqlanadi; varaqlash avval Accessibility, keyin pid g‘ildirak, keyin PgUp/PgDn; fon yo‘li ishlamasa ekran OVOZ BILAN E’LON qilinib (“Ekranni bir lahzaga olaman — …”) olinadi va oldingi dastur hamda kursor joyiga qaytariladi (`always` da hech qachon); `see_screen app` rasmi oyna eniga keltirildi, `in_window` qo‘shildi. Haqiqiy Mac’da hali sinalmagan.
