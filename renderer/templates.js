/* AI Suhbat — tayyor buyruq shablonlari ("ko'plab shablon").
   Odamlar ko'p ishlatadigan, foydali misollar — toifalarga bo'lingan. Bosh ekranda aylanib
   ko'rinadi va kelajakda yordam oynasida ro'yxat bo'lib chiqishi mumkin. Node'da ham, brauzerda
   ham ishlaydi (test uchun require qilsa bo'ladi). */
(function (root) {
  'use strict';

  // Har toifa — [sarlavha, [misollar…]]. Misollar og'zaki, qisqa, o'zbekcha — odam shunday aytadi.
  const TEMPLATES = [
    ['Xabar va aloqa', [
      'Telegramda Sanjarga “kechikaman” deb yoz',
      'Telegramdan oxirgi xabarlarni o‘qib ber',
      'Gmail’da yangi xatlarni o‘qib ber',
      'Onamga “yetib keldim” deb xabar yubor',
      'WhatsApp’da guruhga rasm tashla',
      'Oxirgi kelgan xatga qisqa javob yoz',
    ]],
    ['Fayl va papka', [
      'Desktopdagi fayllarni tartibla',
      'Yuklanmalar papkasini tozalab, turlarga ajrat',
      'Kecha o‘zgargan fayllarni top',
      '“Hisobot” degan faylni topib och',
      'Shu papkani ZIP qilib ber',
      'Bir xil nomli nusxalarni topib ko‘rsat',
    ]],
    ['Premiere va montaj', [
      'Premiere’ni och va oxirgi loyihamni topib ber',
      'Timeline’dagi jim joylarni kesib tashla',
      'Videoga sarlavha matni qo‘sh',
      'Ketma-ket kliplarga o‘tish effekti qo‘y',
      'Loyihani MP4 qilib eksport qil',
      'Ovoz balandligini bir xil darajaga keltir',
    ]],
    ['Tizim va sozlama', [
      'Kompyuterim holatini ayt: batareya, xotira, Wi-Fi',
      'Ovozni pasaytir',
      'Ekran yorqinligini oshir',
      'Diskda joy ochib ber',
      'Wi-Fi’ni o‘chirib yoq',
      'Bluetooth quloqchinni ulab ber',
    ]],
    ['Veb va qidiruv', [
      'Bugungi ob-havoni ayt',
      'Dollar kursini topib ber',
      'Yaqin atrofdagi kafelarni qidir',
      'Shu so‘zni inglizchaga tarjima qil',
      'YouTube’da montaj darsini qidir',
      'Bu saytni ochib, asosiy fikrini ayt',
    ]],
    ['Ish va reja', [
      'Bugungi uchrashuvlarimni ayt',
      'Ertaga soat 9 ga eslatma qo‘y',
      'Shu haftaga vazifalar ro‘yxatini tuz',
      'Yig‘ilish uchun qisqa eslatma yoz',
      'Oxirgi gaplashganimizni esla',
      'Ertalab 7 da uyg‘otadigan eslatma qo‘y',
    ]],
    ['Ijod va matn', [
      'Shu mavzuda qisqa post yozib ber',
      'Bu matndagi xatolarni to‘g‘rila',
      'Reels uchun 3 ta sarlavha o‘ylab top',
      'Shu g‘oyani 5 ta jumlada tushuntir',
      'Bu xatni rasmiy uslubda qayta yoz',
      'Qisqa tabrik matni tayyorla',
    ]],
    ['Ekran va rasm', [
      'Ekrandan rasm olib saqlab qo‘y',
      'Shu oynaning rasmini ol',
      'Ekrandagi matnni o‘qib ber',
      'Oxirgi skrinshotni topib och',
      'Shu rasmni ko‘rib, nima ekanini ayt',
    ]],
    ['Musiqa va video', [
      'Musiqani to‘xtat',
      'Keyingi qo‘shiqqa o‘t',
      'Hozir nima o‘ynayotganini ayt',
      'Spotify’da oxirgi pleylistni qo‘y',
    ]],
    ['Oyna va ish stoli', [
      'Shu oynani yig‘ib qo‘y',
      'Premiere’ni to‘liq ekran qil',
      'Chrome’ni o‘ng tomonga sur',
      'Mac uxlab qolmasin',
    ]],
    ['Qo‘ng‘iroq va kontakt', [
      'Onamga qo‘ng‘iroq qil',
      'Sanjarning raqamini top',
      'FaceTime’da akamga ulan',
      'Oxirgi qo‘ng‘iroqlarni ko‘rsat',
    ]],
    // 1.21.0 — 29 yangi vosita ko'rinadigan bo'lsin: o'lchanmagan imkoniyat sinovsiz qoladi,
    // ko'rinmagan imkoniyat esa EGASI tomonidan umuman ishlatilmaydi.
    ['Veb-xizmatlar', [
      'Notion’ni och',
      'Google Docs’da yangi hujjat och',
      'Instagram varag‘ini yop',
      'Uzum’dan buyurtmalarimni ko‘rsat',
      'Kun.uz’dan yangiliklarni o‘qib ber',
      'Click’ni ochib to‘lovlarimni ko‘rsat',
    ]],
    ['Brauzer amallari', [
      'Bu sahifani zakladkaga qo‘sh',
      'Yashirin (inkognito) oyna och',
      'Sahifada “narx” so‘zini qidir',
      'Sahifani kattalashtir',
      'Yuklab olishlarni ko‘rsat',
      'Sahifani PDF qilib saqla',
    ]],
    ['Hujjat va matn', [
      'Shu rasmdagi yozuvni matn qilib ber',
      'PDF’ni matnga aylantir',
      'Shu matnni ovozga aylantirib saqla',
      'Bu ikki faylni solishtir',
      'Faylning hajmini ayt',
      'Parol o‘ylab ber va buferga qo‘y',
    ]],
    ['Qurilma va holat', [
      'Ovozni quloqchinga o‘tkaz',
      'Nima protsessorni yeyapti',
      'Internet tezligini o‘lchab ber',
      'Yangilanish bormi tekshir',
      'Mac yonganda ochiladigan dasturlarni ko‘rsat',
      '15 daqiqalik taymer qo‘y',
      'Ekranni videoga yozib ol',
      'Disk joyini nima yeyayotganini ko‘rsat',
    ]],
    // 1.22.0 — 577 iltimos skaneridan chiqqan toifalar
    ['Chop etish va qurilma', [
      'Shu faylni chop et',
      'Printer ro‘yxatini ko‘rsat',
      'Chop etish navbatini tozala',
      'Quloqchin zaryadi qancha qoldi',
      'Bluetooth qurilmalarini ko‘rsat',
      'Ekranni televizorga uzat',
    ]],
    ['Joy tozalash', [
      'Eng katta fayllarni ko‘rsat',
      'Takroriy fayllarni top',
      'Bir yildan beri tegmagan fayllarni top',
      'Nechta dastur o‘rnatilgan',
      'Eng ko‘p joy egallagan dasturni ayt',
      'Kesh qancha joy olgan',
    ]],
    ['Tarmoq va xavfsizlik', [
      'IP manzilimni ayt',
      'Internetni kim yeyapti',
      'DNS’ni Cloudflare qil',
      'Shu saytga ulanish bormi',
      '3000-portni band qilgan narsani top',
      'Xavfsizlik holatini tekshir',
    ]],
    ['Ko‘rinish va ish stoli', [
      'Shriftni kattalashtir',
      'Kursorni kattalashtir',
      'Ish stoli rasmini o‘zgartir',
      'Yangi ish stoli yarat',
      'Boshqa dasturlarni yashir',
      'Menyu panelini yashir',
    ]],
    ['Shikoyat va yordam', [
      'Juda sekin ishlayapti',
      'Ventilyator shovqin qilyapti',
      'Batareya tez tugayapti',
      'Mikrofon ishlamayapti',
      'Ko‘zim charchadi, ko‘zga qulay qil',
      'Nima qila olasan',
    ]],
    // ===== 1.23.0 — 777 iltimos skaneridan chiqqan yangi toifalar =====
    ['PDF va hujjat', [
      'PDF‘ni ikkiga bo‘l',
      'Bu PDF‘larni birlashtir',
      'PDF‘ga parol qo‘y',
      'PDF‘ni rasmga aylantir',
      'Sahifalar tartibini o‘zgartir',
      'Bu maqolani qisqa konspekt qil',
    ]],
    ['Rasm va video', [
      'Rasmni kichraytir',
      'HEIC‘ni jpg qil',
      'Rasmni qirqib ol',
      'Videodan gif yasa',
      'Shu kadrni rasm qilib ol',
      'Videoning o‘lchamini ayt',
    ]],
    ['O‘rganish va matn', [
      'Bu mavzuni oddiy tilda tushuntir',
      'Menga test tuzib ber',
      'Bu kodni qatorma-qator tushuntir',
      'Misol bilan ko‘rsat',
      'Bu matn qaysi tilda ekanini ayt',
      'Talaffuzini ayt',
    ]],
    ['Ulanish va bulut', [
      'iPhone‘ni ekranga chiqar',
      'Telefonga fayl yubor',
      'iCloud‘ga yukla',
      'Boshqa Mac bilan fayl almash',
      'Dockni chapga olib qo‘y',
      'Tizim tilini o‘zgartir',
    ]],
    ['Vaqt va hisobot', [
      'Bugun qancha vaqt Chrome‘da o‘tirdim',
      'Eng ko‘p ishlatgan dasturim qaysi',
      'Bu hafta nechta xat keldi',
      'Yarim soatdan keyin ayt',
      'Yigirma besh daqiqa ishlab tanaffus qilaman',
      'Qancha fayl yaratdim',
    ]],
    // ---- 1.24.0: 977 ta iltimos skaneridan chiqqan toifalar ----
    ['Fayl tartibi', [
      'Bu papkani yashir',
      'Ish stolida yorliq yasa',
      'Fayllarni turi bo‘yicha ajrat',
      'Fayl nomlarini ketma-ket raqamla',
      'Bu faylni faqat o‘qish qilib qo‘y',
      'Qizil tegli fayllarni ko‘rsat',
    ]],
    ['Kirish qulayligi', [
      'Diktovkani yoq',
      'Harakatni kamaytir',
      'Kursorni sekinlashtir',
      'Ekran klaviaturasini ko‘rsat',
      'Ovoz balansini o‘rtaga qo‘y',
      'Mikrofon darajasini ko‘rsat',
    ]],
    ['Hisobot va holat', [
      'Dastur nega yiqildi',
      'Jurnal faylini ko‘rsat',
      'O‘zingni tekshir',
      'Yangi versiya bormi',
      'Qancha so‘rov sarfladim',
      'iCloud‘da qancha joy bor',
    ]],
    ['Hujjat va ish', [
      'Jadval yasab ber',
      'Hujjat yasab ochib ber',
      'Narx hisobini tayyorla',
      'Oylik hisobotni tuz',
      'Shartnomani tekshir',
      'Referat yozib ber',
    ]],
    ['Rang va ijod', [
      'Ekrandagi rangni ol',
      'Logotip uchun g‘oya ber',
      'Hashtag tanla',
      'Sarlavha variantlarini ber',
      'Shrift tavsiya qil',
      'Reels uchun g‘oya ber',
    ]],
    ['Oila va rasm', [
      'Tug‘ilgan kunlarni ro‘yxat qil',
      'Bu raqam kimning',
      'Rasm olingan joyni ayt',
      'Rasmni ish stoliga fon qil',
      'Bir xil rasmlarni top',
      'Tadbirni takrorlanadigan qil',
    ]],
    // ===== 1.25.0 — ovoz, klonlangan ovoz, fayl amallari, tartib =====
    ['Mening ovozim', [
      'Mening ovozim bilan ayt: “Salom, bugun bandman”',
      'Shu matnni mening ovozimda yozib ber',
      'Reelsga ovoz yozib ber',
      'Ovoz limiti qancha qoldi',
      'Ovozim ishlayaptimi',
      'Haqiqiy odam ovozida gapir',
    ]],
    ['Ovoz va karnay', [
      'Ovoz chiqyaptimi tekshir',
      'Mikrofonni sinab ko‘r',
      'Ovozni ellikka qo‘y',
      'Ogohlantirish ovozini pasaytir',
      'Xato ovozini chalib ber',
      'Ovoz darajalarini ko‘rsat',
    ]],
    ['Fayl amallari', [
      'Shu papka qancha joy egallayapti',
      'Bu faylni kim ushlab turibdi',
      'Ikki papkani solishtir',
      'Katta faylni bo‘laklarga bo‘l',
      'Bo‘laklarni birlashtir',
      'Fayllarni nomi bo‘yicha qayta nomla',
    ]],
    ['Savat va tartib', [
      'Savatdan “reja.txt” ni qaytar',
      'Tartib hisobotini ber',
      'Takroriy dasturlarni ko‘rsat',
      'Eski yuklanmalarni ko‘rsat',
      'Katta jurnal fayllarini top',
      'Xotirani ko‘p yeyayotgan dasturni ayt',
    ]],
    ['Matn va yozuv', [
      'Shu matnda nechta so‘z borligini ayt',
      'Matnni kirillga o‘gir',
      'Matnni abzatslarga bo‘l',
      'Shu matnni rasmiy uslubda qayta yoz',
      'Matnni tabiiyroq qilib ber',
      'Qaysi so‘zni ko‘p ishlatganman',
    ]],
    ['Vaqt va dunyo', [
      'Tokioda soat nechaligini ayt',
      'Dubay bilan vaqt farqini ayt',
      'Nyu-Yorkda hozir ish vaqtimi — ko‘rsat',
      'Istanbulda soat nechaligini ayt',
      'Bildirishnomalarni jim qil',
      'Takroriy ogohlantirishni o‘chir',
    ]],
  ];

  function flat() {
    const out = [];
    for (const [, items] of TEMPLATES) for (const s of items) out.push(s);
    return out;
  }

  // Fisher–Yates — har seansda misollar boshqa tartibda, dastur boy va tirik tuyuladi.
  function shuffled(list) {
    const a = (list || flat()).slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  const exported = { TEMPLATES, flat, shuffled };
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
  else root.HamdardTemplates = exported;
})(typeof window !== 'undefined' ? window : globalThis);
