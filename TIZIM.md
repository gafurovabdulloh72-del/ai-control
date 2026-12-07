# AI Suhbat — tizim arxitekturasi (2.x yo'nalish)

AI Suhbat lokal ilovadan **tizimli mahsulotga** aylanadi: odamlar saytdan ro'yxatdan o'tadi,
dasturni Mac (.pkg) yoki Windows (.exe) ga o'rnatadi, login qiladi, xotirasi GPT/Claude kabi
akkauntida saqlanadi va istalgan qurilmasida davom etadi. Adminlar hamma faoliyatni kuzatadi.

Egasining talablari (2026-12-07):

1. **Login** — odamlar login bilan kiradi; xotira akkauntda qoladi (GPT/Claude kabi).
2. **Qurilmalar** — Mac va Windows'ga o'rnatiladi; telefon KERAK EMAS.
3. **2 ta qurilma cheklovi** — bitta akkaunt faqat 2 ta qurilmada ishlaydi (xavfsizlik).
4. **Admin nazorati** — adminlar foydalanuvchilar nima qilayotganini to'liq ko'radi.
5. **API orqali 2 xil ish**: (a) *maslahat* — suhbat/maslahat beradi; (b) *jarvis* —
   kompyuterda ishni butunlay boshqaradi.
6. **Saytda buyruq berilsa** — buyruq foydalanuvchining qurilmasiga borib, dastur uni bajaradi.
7. **Mukammal ishlash** — 10 ta ishdan 1-2 tasi chiqmasa mayli, lekin tushunishi va tez
   bajarishi shart. Hozirgi qotish/tushunmaslik muammolari tuzatiladi.
8. **Avto-yangilanish** — sayt yangilanganda .exe/.pkg ichida "Yangilash" tugmasi chiqadi;
   yangi kod foydalanuvchilarga o'z-o'zidan yetib boradi.

> Eslatma: bu AI-SUHBAT.md dagi 2-qoidani ("hech narsa bulutga ketmaydi") egasining qarori
> bilan o'zgartiradi — endi xotira va faoliyat server orqali sinxronlanadi. Qolgan qoidalar
> (terminal talab qilinmaydi, so'ramaydi, javob — faqat natija, sifat pasaymaydi) o'z kuchida.

---

## 1. Umumiy ko'rinish (Vercel'da)

Sayt va API **Vercel**'da: `ai-control-uz.vercel.app`, GitHub `main`ga push → o'zi deploy.

```
                    ┌────────────────────────────────────┐
                    │  VERCEL                            │
  public/ ────────► │  statik sayt: / , /app , /admin ,  │
  (sayt)            │  /downloads/*.pkg|.exe             │
                    │                                    │
  api/ ───────────► │  serverless funksiyalar:           │
  (API)             │  register login me memory cmd      │
                    │  activity ai version admin         │
                    │                                    │
                    │  Upstash Redis (KV) — ma'lumotlar  │
                    └──────────┬─────────────────────────┘
                               │ HTTPS (Bearer token)
             ┌─────────────────┴────────────────┐
             │                                  │
   Mac ilova (.pkg)                   Windows ilova (.exe)
   Jarvis to'liq (66 vosita)          1-bosqich: maslahat rejimi
   login · sinxron · buyruq polling   keyin: Windows vositalari
   yangilanish tugmasi                yangilanish tugmasi
```

## 2. API (`api/` — Vercel serverless)

Sof Node, tashqi npm bog'liqliksiz (fetch + crypto). Umumiy kod `api/_lib/` da.

- **Ma'lumotlar** (`_lib/kv.js`): Upstash Redis REST (Vercel Marketplace'dagi bepul
  integratsiya; env: `UPSTASH_REDIS_REST_URL/TOKEN` yoki `KV_REST_API_URL/TOKEN`).
  Ulanmagan bo'lsa DEMO rejim — xotiradagi Map, javoblarda `demo:true`, sahifalar
  ogohlantirish ko'rsatadi.
- **Auth** (`_lib/auth.js`): email+parol (scrypt), token HMAC imzoli (`TOKEN_SIR` env),
  30 kun. `register`, `login`, `me` endpointlari.
- **2 qurilma cheklovi** (`_lib/users.js`): mac/win platformali FAOL qurilmalar ≤ 2;
  veb-sessiya limitga kirmaydi. `me` orqali qurilmani uzish → o'rin bo'shaydi.
- **Xotira sinxroni** (`memory.js`): GET/PUT, versiya raqami bilan; eski versiya yozmoqchi
  bo'lsa 409 + serverdagisi qaytadi.
- **Buyruq navbati** (`cmd.js`): paneldan POST → `yangi`; ilova `{action:'poll'}` bilan
  oladi → `olindi`; bajarib `{action:'natija'}` → `bajarildi`/`xato`. Panel 4 s da yangilab
  turadi.
- **AI proxy** (`ai.js`): kalit SERVERDA (`CLAUDE_KEY` env) — foydalanuvchi kalit
  kiritmaydi. `mode: maslahat` (javob shu yerda) | `jarvis` (ishni qurilma bajaradi,
  buyruq cmd orqali). Sarf `activity`ga yoziladi.
- **Admin** (`admin.js`): `x-admin: <ADMIN_PAROL env>` sarlavha. Foydalanuvchilar,
  har birining faoliyati, buyruqlari, xotirasi.
- **Yangilanish** (`version.js` + `_lib/releases.json`): platforma bo'yicha eng yangi
  versiya + havola. Yangi build chiqarish = `public/downloads/` ga fayl qo'yish +
  `releases.json` ni yangilash + push.

### Vercel'da sozlash (bir marta)

1. **Storage**: Vercel loyihasida Marketplace → **Upstash Redis** (bepul) ulanadi —
   env o'zgaruvchilar o'zi tushadi. Bu bo'lmasa sayt demo rejimda ishlaydi.
2. **Environment Variables**: `TOKEN_SIR` (uzun tasodifiy satr), `ADMIN_PAROL`
   (admin panel paroli), `CLAUDE_KEY` (Anthropic API kaliti).
3. `vercel.json` allaqachon repoda: `public/` statik, `/app` va `/admin` rewrite'lari.

## 3. Sayt (`public/`)

- `/` (`index.html`) — landing: nima bu, yuklab olish (.pkg / .exe), kirish
- `/app` (`app.html`) — login/ro'yxat → panel: 💬 suhbat (maslahat, `api/ai` orqali),
  🖥 qurilmalar + buyruq yuborish/holati, 🧠 xotiram
- `/admin` (`admin.html`) — foydalanuvchilar, faoliyat, buyruqlar, xotira
- `uslub.css` — ilova bilan bir xil qorong'i uslub (#0f1117)

## 4. Klient o'zgarishlari (ilova)

- `lib/account.js` — login/token, xotira sinxron, buyruq polling, yangilanish tekshiruvi.
- Sozlamalarda "Akkaunt" bo'limi: email/parol bilan kirish; kirilgach xotira serverdan tortiladi.
- Suhbat tugaganda (`memory:learn` dan keyin) xotira serverga yuklanadi, faoliyat xulosasi
  adminga boradi.
- **Buyruq polling**: login bo'lgan qurilma 3 s da bir `/api/cmd/poll` so'raydi; buyruq kelsa
  mavjud agent sikli (`claude.chatAgent` + Jarvis vositalari) bajaradi, natija serverga qaytadi.
- **Yangilanish**: ishga tushганда va har 6 soatda `/api/version` tekshiriladi; yangi versiya
  bo'lsa oynada "Yangilash" tugmasi — bosilsa .pkg/.exe yuklab olinib ochiladi (o'rnatuvchi
  o'zi yopib-yangilab-ochadi, 9-bo'lim AI-SUHBAT.md).
- **Windows (.exe)**: 1-bosqichda maslahat (chat+ovoz) rejimi; Jarvis vositalarining Windows
  varianti (PowerShell/UI Automation) — alohida bosqich.

## 5. Qotish/tushunmaslik — ishonchlilik rejasi

- **Navbat**: javob o'qilayotganda yangi gap kelsa turn navbatga olinadi (hozir `busy` bilan
  yo'qolib qotib qolgandek ko'rinardi).
- **Taym-autlar aniq**: har bosqich (quloq, miya, og'iz) o'z taym-autida; biri osilib qolsa
  sabab bilan tugaydi, UI hech qachon "aylanib qolmaydi".
- **Oqimli javob**: birinchi jumla kelishi bilan o'qish boshlanadi (to'liq javobni kutmaydi).
- **Agent sikli**: xato bo'lsa boshqa yo'l (allaqachon bor), + nazorat nuqtalari
  (uzun ish o'rtasida uzilsa davom etadi).

## 6. Bosqichlar

| # | Nima | Holat |
|---|---|---|
| 1 | API (Vercel serverless): auth, 2 qurilma, xotira, buyruqlar, admin, versiya, AI proxy | tayyor |
| 2 | Sayt: landing, login, panel, admin (`public/`) | tayyor |
| 3 | Vercel sozlash: Upstash Redis + TOKEN_SIR/ADMIN_PAROL/CLAUDE_KEY env | egasi (bir marta) |
| 4 | Klient: account.js, login UI, sinxron, polling, yangilanish tugmasi | keyingi |
| 5 | Ishonchlilik: navbat, oqimli javob, nazorat nuqtalari | keyingi |
| 6 | Windows build (.exe) — electron-builder, maslahat rejimi | keyingi |

## 7. Testlar

`test/sayt-api.test.js` — API'ni demo KV rejimida, soxta req/res bilan sinaydi:
ro'yxat/kirish, 2 qurilma cheklovi, uzish, xotira versiyasi, buyruq hayot sikli
(yangi→olindi→bajarildi), faoliyat, versiya, admin, buzilgan token. 16 tekshiruv.
