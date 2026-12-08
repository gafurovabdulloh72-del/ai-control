# Ulash: `lib/mac-claude.js` — Claude CLI'ga ish topshirish

Bu modul yozildi va testi o'tdi (`node test/mac-claude.test.js` → **91 ok, 0 fail**).
Modulning o'zi hech qayerga ulanmagan: `main.js`, `renderer/*`, `lib/mac-actions.js`
fayllariga TEGILMAGAN (shartnoma, REJA-1.16 § Shartnoma). Pastda aynan nima qo'shilishi
kerakligi — to'liq kod bilan. Ulashni bitta qo'l bajaradi.

---

## 0. Nima ishlaydi — tekshirilgan, taxmin emas

`claude` CLI **v2.1.339** bilan shu konteynerda HAQIQATDA yugurtirib tekshirildi:

| Nima | Natija |
|---|---|
| Faqat o'qish rejimi (`--permission-mode plan` + `--allowedTools Read,Glob,Grep`) | Fayl o'qidi, xatoni topdi, **hech narsa yozmadi** |
| Ish bajarish rejimi (`acceptEdits` + Bash oq ro'yxati) | Testni yugurtirdi → yiqildi → faylni tuzatdi → **qayta yugurtirib tasdiqladi** |
| O'zgargan fayl `git status` dan olinadi | `changed: ["buzuq.js"]`, `changedFrom: "git"` |
| Rad etilgan buyruqlar | `denials` da ko'rinadi va ovozli xulosada aytiladi |

**Topilgan muhim xato (ulashda e'tiborga olinsin):** boshida ish rejimiga faqat
`--permission-mode acceptEdits` berilgan edi. Natija: Claude faylni tuzatdi, lekin
`node` bilan **qayta tekshira olmadi** — `--permission-prompts none` Bash'ni butunlay
rad etdi. Ya'ni "testlarni tuzatib qo'ysin" ishining eng muhim yarmi bajarilmas edi.
Shuning uchun `CLI.writeTools` da xavfsiz Bash naqshlari ataylab ochilgan
(`Bash(node *)`, `Bash(npm test*)`, `Bash(npm run *)`, `Bash(git status*)`,
`Bash(git diff*)`), `rm`/`git push`/`sudo` esa yopiq.

**Hali tekshirilmagan:** modul macOS'da sinalmagan (bu Linux konteyner). Mac'da
tekshirilishi kerak bo'lgan ikki narsa: (1) `claude` yo'lining aniq joyi, (2) login
shell zahirasi (`/bin/zsh -lic`) egasining `.zshrc` si bilan.

---

## 1. `lib/mac-actions.js` — uchta yangi vosita

### 1.1 `TOOLS` massiviga qo'shilsin

`say_progress` ta'rifidan keyin, `// ----- qurilmani chuqur boshqarish` izohidan OLDIN:

```js
  // ----- Claude Code CLI (lib/mac-claude.js) -----
  // Nega alohida vositalar: bu yo'lda EKRAN kerak emas (na skrinshot, na bosish,
  // na oyna fokusi), shuning uchun egasi mashina haydab turganda ham ishlaydi.
  { name: 'claude_code_check', mac: true, danger: false,
    description: 'Mac’da `claude` CLI (Claude Code) bor-yo‘qligini tekshirish va qaysi '
      + 'loyihalarda ish bajarsa bo‘lishini bilish. Qaytaradi: installed, path, version, '
      + 'folders (loyiha papkalari), how (o‘rnatilmagan bo‘lsa yo‘li). `version` yo‘q bo‘lsa '
      + 'CLI bor, lekin versiyasi bilinmadi — “o‘rnatilmagan” DEMA.',
    parameters: { type: 'OBJECT', properties: {} } },

  { name: 'claude_code_task', mac: true, danger: true,
    description: 'Mac’dagi `claude` CLI’ga HAQIQIY ish topshirish: kod yozish, test tuzatish, '
      + 'xatoni topib to‘g‘rilash. “Claude’imga kirib shu ishni qilsin”, “Claude’ga aytib '
      + 'yozdirgin” degan buyruqlar uchun. Uzoq ish (5–20 daqiqa) — davomida say_progress '
      + 'bilan aytib borma, modul o‘zi aytib boradi. MUHIM: `folder` ni ANIQ ber — '
      + 'claude_code_check dagi folders’dan tanla yoki egasidan so‘ra, TAXMIN QILMA. '
      + '`allow_write` standart false (faqat o‘qish/tahlil); fayl o‘zgartirish kerak bo‘lsa '
      + 'ataylab true qil. Natijada `summary` — ovozda aytiladigan matn; `changed` — '
      + 'ROSTDAN o‘zgargan fayllar (git’dan olinadi); `timedOut: true` bo‘lsa ish '
      + 'TUGALLANMAGAN, “bajardim” DEMA; `denials` bo‘sh emas bo‘lsa Claude ba’zi '
      + 'buyruqni bajara olmagan — shuni ham ayt.',
    parameters: { type: 'OBJECT', properties: {
      prompt: { type: 'STRING', description: 'Claude’ga topshiriq — to‘liq va aniq, o‘zbek yoki ingliz tilida' },
      folder: { type: 'STRING', description: 'loyiha papkasining to‘liq yo‘li (.git yoki package.json bo‘lishi shart)' },
      allow_write: { type: 'BOOLEAN', description: 'fayl o‘zgartirishga ruxsat (standart false)' },
      timeout_minutes: { type: 'INTEGER', description: 'vaqt chegarasi, daqiqa (standart 20)' },
      budget_usd: { type: 'NUMBER', description: 'pul chegarasi, dollar (ixtiyoriy)' },
    }, required: ['prompt', 'folder'] } },

  { name: 'claude_code_ask', mac: true, danger: false,
    description: 'Mac’dagi `claude` CLI’dan loyiha haqida QISQA savol so‘rash — kod '
      + 'O‘ZGARTIRMAYDI. “Claude’dan so‘ra: bu xato nimadan bo‘ladi” kabi buyruqlar uchun. '
      + 'Javob ovozda o‘qishga mos qisqa matn (`answer`). `verified: false` — bu Claude’ning '
      + 'javobi, tekshirilmagan. Ketma-ket savol uchun oldingi javobning `sessionId` ini '
      + '`resume` ga ber — shunda Claude oldingi gapni eslaydi.',
    parameters: { type: 'OBJECT', properties: {
      question: { type: 'STRING', description: 'savol' },
      folder: { type: 'STRING', description: 'loyiha papkasining to‘liq yo‘li' },
      resume: { type: 'STRING', description: 'oldingi javobdagi sessionId (ixtiyoriy)' },
    }, required: ['question', 'folder'] } },
```

### 1.2 `impl` obyektiga qo'shilsin

`say_progress` dan keyin (modul yuqorida `const macClaude = require('./mac-claude');` bilan
chaqirilsin — fayl boshidagi `require` lar yoniga):

```js
  claude_code_check: async (a, ctx) => macClaude.detect({ index: ctx.getIndex() }),

  claude_code_task: async (a, ctx) => {
    const r = await macClaude.runTask({
      prompt: a.prompt,
      folder: a.folder,
      // Standart false — egasi ekranga qaramaydi, shuning uchun fayl o‘zgartirish
      // faqat ataylab so‘ralganda (modul izohida sababi yozilgan).
      allowWrite: a.allow_write === true,
      timeout: Math.max(1, Math.min(60, Number(a.timeout_minutes) || 20)) * 60 * 1000,
      budgetUsd: a.budget_usd != null ? Number(a.budget_usd) : null,
      // Uzoq ish davomida jim qolmaslik: har qadam ovozga chiqadi.
      onProgress: ({ phase, text }) => {
        if (ctx && typeof ctx.sayProgress === 'function' && ['step', 'tool', 'ask', 'timeout'].includes(phase)) {
          ctx.sayProgress(text);
        }
        if (ctx && typeof ctx.onProgress === 'function') ctx.onProgress(text);
      },
    });
    // `output` ni modelga BERMAYMIZ: u yuz minglab belgi bo‘lishi mumkin va
    // kontekstni to‘ldirib yuboradi. Model uchun summary + changed yetarli.
    const { output, ...forModel } = r;
    return forModel;
  },

  claude_code_ask: async (a) => macClaude.askQuestion({
    question: a.question, folder: a.folder, resume: a.resume || null,
  }),
```

### 1.3 `describe()` ga qo'shilsin

`switch (name)` ichiga (tasdiq kartasida nima bo'lishini egasi ko'rishi uchun):

```js
    case 'claude_code_task': return a.allow_write
      ? `Claude “${path.basename(a.folder || '')}” loyihasida FAYL O‘ZGARTIRADI. Ruxsat beraymi?`
      : `Claude “${path.basename(a.folder || '')}” loyihasini o‘qib tahlil qilsinmi? (fayl o‘zgarmaydi)`;
```

### 1.4 Nega `claude_code_task` → `danger: true`

Chunki `allow_write: true` bilan u egasining fayllarini o'zgartiradi, va bu
`jarvisAutonomy: 'safe'` da tasdiq so'raladigan sinfga kiradi. `claude_code_ask` va
`claude_code_check` esa `danger: false` — ular hech narsa yozmaydi.

---

## 2. `renderer/app.js` — `TOOL_LABEL` ga holat yozuvlari

```js
  claude_code_check: 'Claude Code tekshirilyapti',
  claude_code_task: 'Claude Code ishlayapti',
  claude_code_ask: 'Claude Code’dan so‘ralyapti',
```

---

## 3. `main.js` — prompt bloki

`jarvisPromptBlock(s)` ichidagi `lines` massiviga, `'HECH QACHON AYTILMAYDIGAN GAPLAR'`
bo'limidan OLDIN qo'shilsin:

```js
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
    '- Natijani AYNAN javobdagidek ayt: `timedOut: true` bo‘lsa “vaqt tugadi, tugatmadi” de, '
      + '“bajardim” DEMA. `changed` bo‘sh bo‘lsa “fayl o‘zgarmadi” de. `denials` bo‘sh emas bo‘lsa '
      + '“ba’zi buyruqqa ruxsat berilmadi” deb ayt. `summary` ni o‘zgartirmasdan ishlat.',
    '- claude_code_ask javobi TEKSHIRILMAGAN (`verified: false`) — “Claude shunday deydi” deb ayt, '
      + '“shunday” deb o‘zingdan tasdiqlama.',
    '- CLI o‘rnatilmagan bo‘lsa (installed: false) `how` ni ayt. Brauzerdagi claude.ai yo‘lini '
      + 'TAKLIF QILMA: u kompyuterdagi fayllarni ko‘rmaydi, kod yozdirib bo‘lmaydi, va egasi '
      + 'haydab turganda brauzer oynasi ochilishi xavfli.',
```

---

## 4. Xavfsizlik tasdig'i — nima kerak

### 4.1 Kod darajasida allaqachon bor (modulda)

| Himoya | Qanday |
|---|---|
| Shell injection | `spawn(..., { shell: false })`, prompt **stdin** orqali. `buildArgs` `prompt` parametrini umuman qabul qilmaydi |
| Matn kodlashi buzilishi | Matn buyruq satriga tushmaydi (loyihadagi "–" → "вАУ" xatosi takrorlanmaydi) |
| Tasodifiy papka | `.git` yoki `package.json` bo'lmasa ish BOSHLANMAYDI |
| Fayl yozilishi | Standart `--permission-mode plan` — yozish butunlay bloklangan |
| Qaytarib bo'lmaydigan buyruq | `--disallowedTools Bash(rm *),Bash(git push *),Bash(sudo *)` |
| Cheksiz kutish | 20 daqiqa taymaut → SIGTERM → 5 s → SIGKILL, natija `timedOut: true` |
| Himoyasiz rejim | `--dangerously-skip-permissions` moduldan BUTUNLAY chiqarilgan (test shuni qo'riqlaydi) |
| Jim ruxsat so'rovi | `--permission-prompts none` — so'rov o'rniga darhol rad etish, `denials` da ko'rinadi |

### 4.2 Ulashda qo'shilishi kerak

**(a) `allow_write: true` uchun bir martalik ovozli tasdiq.**
`claude_code_task` `danger: true` bo'lgani uchun `jarvisAutonomy: 'safe'` da tasdiq
kartasi chiqadi — lekin qo'lsiz rejimda EKRAN kartasi ishlamaydi. Shuning uchun
`lib/handsfree.js` dagi `parseConfirm` bilan OVOZLI tasdiq ishlatilsin:

> "Claude ai-control loyihasida fayllarni o'zgartiradi. Ruxsat beraymi?"

va `parseConfirm` javobi `'yes'` bo'lgandagina `allow_write: true` uzatilsin.
Tasdiq faqat `allow_write: true` da so'ralsin — o'qish rejimi uchun shart emas,
aks holda har savolda to'xtash qo'lsiz rejimni buzadi.

**(b) Papka oq ro'yxati.** `claude_code_task` papkasi `settings.writeRoots` ichida
bo'lishi tekshirilsin (`macActions.assertWritable` bilan): aks holda ovozli buyruq
orqali Mac'ning istalgan papkasida Claude ishga tushishi mumkin bo'ladi.

**(c) Bir vaqtda bitta.** Ikki `claude_code_task` parallel ketmasligi kerak — ikkisi
bir faylga yozsa natija aniqlanmaydi. `lib/queue.js` navbatidan o'tkazilsin.

**(d) `output` jurnalga.** Modul to'liq chiqishni `output` da qaytaradi; u modelga
berilmasin (1.2 dagi kodda allaqachon ajratilgan), lekin `lib/log.js` ga yozilsa
keyin xatoni topish osonlashadi.

---

## 5. Qo'lsiz rejim bilan bog'lanish

| Holat | Qo'lsiz rejimda nima bo'ladi |
|---|---|
| `claude_code_task` boshlandi | `onProgress` → `ctx.sayProgress` → ovozda aytib boradi; ekran kerak emas |
| CLI `needs_action` so'radi | `phase: 'ask'` keladi — ovozda aytilsin, javob `parseConfirm` bilan olinsin |
| Vaqt tugadi | `summary` da "vaqt tugadi, tugatmadi" — halol, ovozda o'qishga tayyor |
| CLI yo'q | `how` ovozda aytilsin; `browserFallback` CHAQIRILMASIN (`handsFree: true` bilan o'zi rad etadi) |

`needsScreen('claude_code_task')` → **false** bo'lishi kerak (`lib/handsfree.js`):
bu vositaga ekran kerak emas, shuning uchun qo'lsiz rejimda chetlab o'tilmasin —
aksincha, u qo'lsiz rejimning eng kuchli vositasi.

---

## 6. Ulashdan keyin tekshirish

```
node test/mac-claude.test.js          # 91 ok, 0 fail bo'lishi kerak
for t in test/*.test.js; do node "$t" | tail -1; done
```

Mac'da bir marta qo'lda: `claude_code_check` → `installed: true` va `version` chiqsinmi;
chiqmasa `path` bor-yo'qligiga qarang (yo'l bor, versiya yo'q = CLI bor, lekin
`claude --version` ishlamadi — modul buni `versionNote` bilan halol aytadi).
