# 1.16 — "Qo'lsiz" (mashina rejimi) va Claude'ga ish topshirish

## Nimaga
Egasi mashina haydab turganda, yoki qo'li band bo'lganda, ilovaga faqat GAPIRADI.
Ekranga qaramaydi, tugma bosmaydi, javobni o'qimaydi — eshitadi. Ustiga, bitta
buyruqdan keyin kutib o'tirmaydi: aytadi, ilova fonda bajaradi, u keyingisini aytadi.
Va eng kuchli buyruq turi: "mening Claude'imga kirib shu ishni qilgin".

## Uchta yetishmayotgan narsa
1. **Qo'lsiz rejim.** Hozir: uyg'otuvchi so'z bor, lekin javobdan keyin seans tugaydi;
   javoblar uzun (ovozda o'qish uchun yaramaydi); tasdiq ekranda so'raladi.
2. **Navbat.** Hozir bitta buyruq bajarilayotganda ikkinchisini aytib bo'lmaydi.
3. **Claude'ga topshirish.** Hozir Claude faqat MIYYA (lib/claude.js — Messages API).
   Mac'dagi `claude` CLI (Claude Code) bilan haqiqiy ish bajarish yo'li yo'q.

## Shartnoma (har agent faqat O'Z fayllarini yozadi)

| Agent | Fayllar (faqat shular) | Vazifa |
|---|---|---|
| 1 | `docs/TADQIQOT-1.16.md` | izlanish: yana nima qo'shilishi kerak, qanday qilib |
| 2 | `lib/handsfree.js`, `test/qolsiz.test.js` | qo'lsiz rejim mantig'i |
| 3 | `lib/queue.js`, `test/navbat.test.js` | navbat va fonda bajarish |
| 4 | `lib/mac-claude.js`, `test/mac-claude.test.js` | Claude CLI'ga ish topshirish |
| 5 | `docs/ULASH.md`, `test/butun.test.js` | ulash ko'rsatmasi + yaxlit test |

**Hech bir agent `main.js`, `renderer/*`, `CLAUDE.md`, `package.json`, `lib/mac-actions.js`
fayllarini O'ZGARTIRMAYDI** — bir vaqtda tegsa to'qnashadi. O'rniga har agent
`docs/ULASH-<modul>.md` yozadi: aynan qaysi faylga, qaysi joyga, qanday kod qo'shilishi.
Ulashni oxirida bitta qo'l (men) bajaradi.

## Modul interfeyslari (o'zgarmaydi)

```js
// lib/handsfree.js — Electron'dan mustaqil, sof mantiq
module.exports = {
  CarMode,            // class: state machine (off|listening|working|confirming)
  shortenForSpeech,   // (text, {maxWords}) -> ovozda o'qishga yaroqli qisqa matn
  parseConfirm,       // ("ha, bo'ladi") -> 'yes' | 'no' | 'cancel' | null
  needsScreen,        // (toolName) -> bool: ekran kerakmi (qo'lsizda chetlab o'tiladi)
  micPreset,          // ('car'|'quiet'|'office') -> {minLoud, noiseMult, agc}
};

// lib/queue.js — sof mantiq, fayldan o'qib/yozib saqlanadi
module.exports = {
  Queue,              // class: add/next/done/fail/cancel/status/summarize
};

// lib/mac-claude.js — Mac tomoni
module.exports = {
  detect,             // () -> {installed, path, version, folders}
  runTask,            // ({prompt, folder, onProgress}) -> {ok, summary, changed}
  askQuestion,        // ({question, folder}) -> {answer}
  browserFallback,    // ({prompt}) -> claude.ai orqali (CLI yo'q bo'lsa)
};
```

## Loyihaning qoidalari (hamma uchun majburiy)
- Izohlar o'zbekcha va SABABINI yozadi ("nega shunday", "qanday xato bo'lgan edi"),
  shunchaki "nima qilyapti" emas.
- **Yolg'on fakt aytmaslik**: bajarilmagan ishni "bajardim" demaslik; bilmaganini
  "bilmadim" deb aytish. Har qaytgan natijada tekshirilgan/tekshirilmagan ko'rinsin.
- osascript'ga foydalanuvchi matni **argv orqali** beriladi, skript matniga
  yopishtirilmaydi (kodlash buziladi).
- Har modulga test yoziladi va `node test/<fayl>.test.js` bilan O'TADI.
- Mac'da sinab bo'lmaydi (bu Linux konteyner) — shuning uchun mantiq sof funksiyalarga
  ajratiladi va test shularni tekshiradi.
