# test/fixtures — haqiqiy javoblardan olingan parchalar

Bu fayllar **qo‘lda yozilmagan** — `lib/websearch.js` yozilayotganda haqiqiy so‘rovlardan
olingan javoblar. Parser testlari (`test/websearch.test.js`) shular ustida tarmoqsiz ishlaydi,
shuning uchun test internetga bog‘liq emas va DuckDuckGo/YouTube sahifasini o‘zgartirsa ham
eski tuzilish bo‘yicha regressiya ushlanadi.

| fayl | qayerdan | nimani sinaydi |
|---|---|---|
| `ddg-html.html` | `POST https://html.duckduckgo.com/html/` · `q=yaqin atrofdagi kafelar Toshkent` | 1-yo‘l: `result__a` + `result__snippet` |
| `ddg-lite.html` | `POST https://lite.duckduckgo.com/lite/` · `q=havo harorati Buxoro` | 2-yo‘l: `result-link` + `result-snippet` (BIR qo‘shtirnoqli klasslar) |
| `ddg-wrapped.html` | `GET https://duckduckgo.com/html/?q=havo+harorati+Buxoro` | o‘ralgan havola: `//duckduckgo.com/l/?uddg=…&rut=…` |
| `youtube.html` | `GET https://www.youtube.com/results?search_query=…` (`Accept-Language: uz`) | `ytInitialData` → `videoRenderer`; playlist/kurs `lockupViewModel` tashlanishi |

**Nega uchta DDG fayli:** uchala endpoint HTML'i har xil. `html.` va `lite.` to‘g‘ridan-to‘g‘ri
URL beradi, `duckduckgo.com/html/` esa havolani `/l/?uddg=` bilan o‘raydi — ya’ni o‘rashni
yechish haqiqiy, o‘ylab topilgan holat emas.

**`youtube.html` kesilgan:** xom sahifa ~1.6 MB (fixture chegarasi 200 KB). Shu sababli
haqiqiy javobdan faqat kerakli qism olingan — birinchi 6 ta `videoRenderer` va hamma
`lockupViewModel`, parser o‘qiydigan maydonlar **o‘zgartirilmagan** holida; parser o‘qimaydigan
og‘ir shoxlar (`thumbnail`, `navigationEndpoint`, `clickTrackingParams`) olib tashlangan.
Sarlavha, kanal, davomiylik va ko‘rish soni — haqiqiy qiymatlar.

Yangilash kerak bo‘lsa: so‘rovni qaytadan yuborib javobni shu nomlar bilan saqla, keyin
`node test/websearch.test.js` yugurt. Fixture o‘zgarsa testdagi aniq qiymatlar
(masalan `59 695 marta`) ham yangilanishi kerak.
