'use strict';
// Niyat lug‘ati: odam NIMA DEB aytganidan emas, NIMA QILMOQCHI ekanidan chiqib tushunish.
// Har bir niyat (INTENTS) — ijrochi vositasi + qisqa maslahat; har bir ibora (PHRASES) — shu niyatni
// bildiradigan haqiqiy gap shakli: buyruq (“ovozni oshir”), shikoyat (“ovoz past”), kesik gap
// (“keyingisi”), rus/ingliz aralash (“gromche qil”, “mute”), kirill yozuvi (translit orqali).
// Tarmoqsiz ishlaydi: lokal ishora sifatida understand.js ga uzatiladi, AI ishlamasa ham yetadi.
// test/intents.test.js: kamida 500 ibora; har birining misol gapi o‘z niyatiga tushishi tekshiriladi.

const CYR = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l',
  м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 'ts', ч: 'ch', ш: 'sh',
  щ: 'sh', ъ: "'", ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: "o'", қ: 'q', ғ: "g'", ҳ: 'h',
};

/** Kirill yozuvi (o‘zbekcha/ruscha) → lotin. Lotin matn o‘zgarmaydi. */
function translit(s) {
  return String(s || '').replace(/[Ѐ-ӿ]/g, (c) => {
    const low = c.toLowerCase();
    return CYR[low] !== undefined ? CYR[low] : c;
  });
}

/** Barcha apostrof ko‘rinishlari bitta, kichik harf, kirill → lotin, ortiqcha belgilar tozalanadi. */
// Odam gapi qisqa; juda uzun matn (masalan, saytdan kelgan axlat) regex'larni sekinlashtirmasin.
const MAX_TEXT = 1500;
// Dastur nomi + o‘zbekcha qo‘shimcha orasidagi apostrof: egasi (va ilovaning o‘z shablonlari)
// “Chrome’ni och”, “Telegram’ga yoz” deb yozadi/aytadi. Naqshlardagi `\w*` apostrofda to‘xtab
// qolardi, ya’ni “Chrome’ni och” HECH QAYSI niyatga tushmasdi. Faqat 4+ harfli lotin so‘zdan
// keyin olib tashlanadi — o‘zbekcha o‘/g‘ (“to‘da”, “bo‘lim”) tegilmaydi.
const APOS_SUF = /\b([a-z]{4,})'(ni|ning|ga|ka|da|dan|dagi|day|dek|cha|si|lar|larni|larga|larda|lardan|larning)\b/g;
// Qisqartmalar (PDF, QR, VPN, USB…) 4 harfdan KICHIK, shuning uchun yuqoridagi qoida
// ularni o'tkazib yuborardi: “PDF’ni matnga aylantir” hech qaysi niyatga tushmasdi
// (ilovaning O'Z shabloni shunday yozilgan edi — 1.21.0). Bu ro'yxat — o'zbekcha so'z
// EMAS, shuning uchun “tog‘da”, “to‘da” kabi so'zlarga tegmaydi.
const APOS_ABBR = /\b(pdf|qr|vpn|usb|url|sms|api|cpu|gpu|ram|ssd|hdd|png|jpg|jpeg|gif|svg|mp3|mp4|mov|wav|zip|rar|doc|docx|xls|xlsx|ppt|pptx|csv|txt|html|css|js|ai|id|tv|ip|dns|dvd|cd|gb|mb|kb|tb|fps|hd|4k|ae|ps|pr)'(ni|ning|ga|ka|da|dan|dagi|day|dek|cha|si|lar|larni|larga|larda|lardan|larning)\b/g;

function norm(text) {
  return translit(String(text || '').slice(0, MAX_TEXT).toLowerCase())
    .replace(/[‘’ʻʼ`´′]/g, "'")
    .replace(APOS_SUF, '$1$2')
    .replace(APOS_ABBR, '$1$2')
    .replace(/[“”«»"]/g, ' ')
    .replace(/[,;!]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}


// Veb-xizmat iboralari jadvaldan yasaladi (1.21.0): "notionni och", "uzumga kir",
// "kun uzni ko'rsat". `\b` o'zbekcha qo'shimchada uzilgani uchun qo'shimcha guruhi bor.
const webapps = require('./webapps');
const WEB_OPEN = "(?:ni|ga|da|dan|ka)?\\s*(?:ni\\s+)?(?:och|ochib|kir|kirib|boshla|ko'rsat|yuk|ochgin|chiqar)\\w*";
// Misol gapi ham jadvaldan chiqadi: naqshning BIRINCHI variantini odam gapiga qaytaramiz
// ("google\\s*(?:kalendar|calendar)" → "google kalendar"). id (“gcalendar”) hech kim aytmaydi,
// shuning uchun test uni tekshirsa — tekshiruvning o'zi yolg'on bo'ladi.
function spokenOf(alts) {
  let t = String(alts);
  let prev = null;
  while (prev !== t) {                       // avval ICHKI guruhlar ochiladi
    prev = t;
    t = t.replace(/\(\?:([^()|]*)(?:\|[^()]*)?\)/g, '$1');
  }
  t = t.split('|')[0];                       // keyin eng tashqi variant olinadi
  return t.replace(/\\s\*/g, ' ').replace(/\\b/g, '').replace(/\\\./g, '.')
    .replace(/[?*+]/g, '').replace(/\s+/g, ' ').trim();
}
const WEBAPP_PHRASES = webapps.SERVICES.map(([id, alts]) => [
  new RegExp("(?:^|[^\\p{L}\\d])(?:" + alts + ")" + WEB_OPEN, 'iu'),
  `${spokenOf(alts)}ni och`,
]).concat(
  // “uzumdan buyurtmalarimni ko'rsat”, “clickda to'lovni ko'r”, “tarjimonda shu gapni o'gir” —
  // xizmat ichida ISH qilish ham shu yo'ldan boradi: avval varaqni ochish, keyin o'qish/yozish.
  webapps.SERVICES.map(([id, alts]) => [
    new RegExp("(?:^|[^\\p{L}\\d])(?:" + alts + ")(?:[ae])?(?:dan|da|ga)\\s+[^.!?]{0,40}"
      + "(?:ko'rsat|ko'r|o'qi|qidir|top|ol|yoz|to'la|o'gir|tarjima|ber|tashla|yubor|boshla|tekshir)\\w*", 'iu'),
    `${spokenOf(alts)}dan ma'lumotni ko'rsat`,
  ]),
);

// ---------------- Niyatlar ----------------
// id: [vosita, maslahat, xavf]   xavf: 'tasdiq' — qaytarib bo‘lmaydigan, avval so‘ra.
const INTENTS = {
  // Tovush
  volume_up: ['set_volume', 'Tovushni OSHIR (system_status bilan hozirgisini bilib, 15–20 punkt qo‘sh).'],
  volume_down: ['set_volume', 'Tovushni KAMAYTIR (hozirgidan 15–20 punkt pasaytir).'],
  volume_mute: ['set_volume', 'Tovushni butunlay o‘chir (mute).'],
  volume_unmute: ['set_volume', 'Tovushni qayta yoq (mute’ni ol, ~40–50%).'],
  volume_max: ['set_volume', 'Tovushni eng yuqoriga (100) qo‘y.'],
  // Ekran / ko‘rinish
  brightness_up: ['set_brightness', 'Ekran yorug‘ligini oshir.'],
  brightness_down: ['set_brightness', 'Ekran yorug‘ligini kamaytir.'],
  dark_mode: ['set_appearance', 'Qorong‘i (dark) rejimni yoq.'],
  light_mode: ['set_appearance', 'Yorug‘ (light) rejimga o‘tkaz.'],
  lock_screen: ['lock_screen', 'Ekranni qulfla.'],
  sleep_mac: ['sleep_mac', 'Mac’ni uyqu rejimiga o‘tkaz.'],
  restart_mac: ['power_action', 'Qayta ishga tushirish — AVVAL tasdiq so‘ra, saqlanmagan ishlar yo‘qolishi mumkin.', 'tasdiq'],
  shutdown_mac: ['power_action', 'Mac’ni o‘chirish — AVVAL tasdiq so‘ra.', 'tasdiq'],
  // Tizim holati
  battery: ['system_status', 'Batareya foizi va zaryadlanyaptimi — system_status.'],
  disk_space: ['system_status', 'Diskda qancha bo‘sh joy — system_status.'],
  network: ['system_status', 'Internet/Wi-Fi holati — system_status.'],
  empty_trash: ['empty_trash', 'Axlat qutisini bo‘shatish — qaytarib bo‘lmaydi, tasdiq so‘ra.', 'tasdiq'],
  // Ekranni ko‘rish
  screenshot: ['take_screenshot', 'Ekran rasmini ol va saqla.'],
  see_screen: ['see_screen', 'Ekranga qarab nima turganini ayt.'],
  read_screen_text: ['read_text_on_screen', 'Ekrandagi yozuvni o‘qib ber.'],
  screen_record: ['screen_record', 'Ekranni videoga yoz: screen_record({action:"start"}) → to‘xtatish screen_record({action:"stop"}) (fayl yo‘lini qaytaradi). Cmd+Shift+5 faqat OYNA ochadi, yozmaydi.'],
  // Fayllar
  find_file: ['search_files', 'Faylni search_files bilan top; bir nechta chiqsa qaysi biri ekanini so‘ra.'],
  recent_files: ['recent_files', 'Oxirgi ishlangan fayllarni ko‘rsat.'],
  open_downloads: ['open_path', 'Yuklamalar (Downloads) papkasini och.'],
  open_desktop: ['open_path', 'Ish stoli (Desktop) papkasini och.'],
  open_documents: ['open_path', 'Hujjatlar (Documents) papkasini och.'],
  open_folder: ['open_path', 'Aytilgan papkani search_files/list_folder bilan topib och.'],
  open_file: ['open_path', 'Faylni topib och.'],
  reveal_file: ['reveal_in_finder', 'Faylni Finder’da ko‘rsat.'],
  new_folder: ['new_folder', 'Yangi papka yarat.'],
  rename_file: ['rename_file', 'Fayl nomini o‘zgartir.'],
  move_file: ['move_file', 'Faylni boshqa papkaga ko‘chir.'],
  trash_file: ['trash_file', 'Axlat qutisiga tashla — qaysi fayl aniq ekanini tekshir.', 'tasdiq'],
  read_file: ['read_text_file', 'Fayl ichini o‘qib, qisqa ayt.'],
  quick_look: ['quick_look', 'Faylni OCHMASDAN ko‘rsat (Quick Look): quick_look({path}).'],
  organize_folder: ['list_folder', 'Papkani turlariga ko‘ra tartibla: avval list_folder, keyin move_file (hech narsa o‘chirma).'],
  zip_files: ['zip_path', 'Fayllarni arxivla (zip) yoki arxivdan chiqar.'],
  open_with: ['open_with', 'Faylni aytilgan dastur bilan och.'],
  // Dasturlar va oynalar
  open_app: ['open_app', 'Dasturni och va OLDINGA chiqar (open_app vositasi — egasi ko‘rishi kerak, fonda emas).'],
  quit_app: ['quit_app', 'Dasturni yop (quit).'],
  switch_app: ['focus_app', 'Dasturni oldinga chiqar.'],
  whats_open: ['whats_open', 'Qaysi dasturlar ochiq — ro‘yxat qil.'],
  arrange_windows: ['arrange_windows', 'Oynalarni ekranga tartibli joyla.'],
  close_window: ['window_control', 'Oynani yop: window_control({app, action:"close"}).'],
  minimize_window: ['window_control', 'Oynani yig‘: window_control({app, action:"minimize"}).'],
  fullscreen: ['window_control', 'To‘liq ekran: window_control({app, action:"fullscreen"}).'],
  open_settings: ['open_app', 'Tizim sozlamalarini och (System Settings) va kerakli bo‘limga o‘t.'],
  toggle_wifi: ['system_toggle', 'Wi-Fi: system_toggle({what:"wifi", on}).'],
  toggle_bluetooth: ['system_toggle', 'Bluetooth: system_toggle({what:"bluetooth", on}).'],
  do_not_disturb: ['system_toggle', '“Bezovta qilma”: system_toggle({what:"dnd", on}).'],
  keep_awake: ['system_toggle', 'Mac uxlamasin (ekran o‘chmasin): system_toggle({what:"caffeinate", on:true}).'],
  move_window: ['window_control', 'Oynani ko‘chir/o‘lchamini o‘zgartir/markazga qo‘y: window_control({app, action:"move"|"resize"|"center"}, x, y, width, height).'],
  keyboard_layout: ['keyboard_layout', 'Klaviatura tilini almashtir: keyboard_layout({name}) yoki nomsiz — keyingi tilga.'],
  // Brauzer va veb
  new_tab: ['open_web', 'Yangi varaq: open_web({url}) — manzil aytilmasa browser_action({action:"new_window"}).'],
  // 1.20.0 — ilgari `press_keys` (Cmd+W) edi: u OLDINDAGI varaqni yopadi, egasi esa
  // ko'pincha nomini aytadi (“Instagramdan chiqib ket”). Endi haqiqiy vosita.
  close_tab: ['close_tab', 'Varaqni NOMI bo‘yicha yop: close_tab({match:"instagram"}). '
    + 'Instagram/Reels/YouTube/Facebook/TikTok — Mac’da dastur EMAS, brauzerdagi varaq: “o‘rnatilmagan” dema. '
    + 'Faqat oldindagi varaq yopilsa — press_keys Cmd+W.'],
  reload_page: ['browser_action', 'Sahifani yangila: browser_action({action:"reload"}) — sahifa ichida bajariladi, fokus kerak emas.'],
  go_back: ['browser_action', 'Orqaga: browser_action({action:"back"}).'],
  go_forward: ['browser_action', 'Oldinga: browser_action({action:"forward"}).'],
  scroll_down: ['scroll', 'Pastga aylantir.'],
  scroll_up: ['scroll', 'Yuqoriga aylantir.'],
  find_in_page: ['browser_action', 'Sahifada qidir: browser_action({action:"find", value:"so‘z"}).'],
  open_site: ['open_web', 'Saytni brauzerda och.'],
  web_search: ['web_search', 'Internetdan qidirib, natijani qisqa ayt.'],
  youtube_play: ['open_web', 'YouTube’da qidirib, birinchi mos videoni och.'],
  read_page: ['read_web_page', 'Ochiq sahifani o‘qib, qisqa xulosa ber.'],
  list_tabs: ['list_tabs', 'Ochiq tablar ro‘yxati.'],
  translate: ['read_text_on_screen', 'Matnni tarjima qil (ekrandagi yoki aytilgan matnni o‘zing tarjima qil).'],
  // Xabar, pochta, qo‘ng‘iroq
  send_message: ['type_text', 'Xabarni aytilgan odamga yubor: Telegram/WhatsApp — dastur › chat › type_text › Enter; ' +
    'iMessage/SMS — message_send({to, text}). Yuborishdan oldin matn va odamni tekshir.', 'tasdiq'],
  read_messages: ['messages_search', 'Yangi/oxirgi xabarlarni o‘qib ber (iMessage/SMS bazasi).'],
  imessage_send: ['message_send', 'iMessage/SMS yubor: message_send({to, text}) — kontaktdan raqam topiladi, raqamni O‘ZINGDAN TO‘QIMA.', 'tasdiq'],
  read_email: ['mail_search', 'Pochtadagi (Mail.app) xatlarni o‘qi: mail_search({unread_only:true}) — messages_search EMAS, u SMS uchun.'],
  send_email: ['mail_send', 'Pochta (Mail/Gmail): yangi xat, kimga, mavzu, matn — yuborishdan oldin tekshir.', 'tasdiq'],
  call_contact: ['make_call', 'Qo‘ng‘iroq: make_call({who, video}) — raqam kontaktlardan olinadi, O‘ZINGDAN TO‘QIMA.', 'tasdiq'],
  contact_find: ['contacts_search', 'Kontaktni top: raqam yoki email.'],
  // Kalendar, eslatma, qayd
  calendar_today: ['calendar_events', 'Kalendar voqealarini ko‘rsat (bugun/ertaga/hafta).'],
  calendar_add: ['calendar_add', 'Kalendarga voqea qo‘sh (sana, vaqt, nom).'],
  reminder_add: ['reminder_add', 'Eslatma qo‘y (nima va qachon).'],
  reminder_list: ['reminders_list', 'Eslatmalar ro‘yxatini ko‘rsat.'],
  note_add: ['note_add', 'Aytilganini Notes’ga yoz.'],
  note_find: ['notes_search', 'Notes’dan qidir.'],
  timer: ['timer_set', 'Taymer: timer_set({minutes, label}) — bildirishnoma va ovoz. Aniq SANA uchun reminder_add.'],
  // Media
  play_music: ['media_control', 'Musiqa qo‘y: media_control({action:"play"}).'],
  pause_media: ['media_control', 'Pauza: media_control({action:"pause"}) — ovozni PASAYTIRMA.'],
  next_track: ['media_control', 'Keyingi qo‘shiq: media_control({action:"next"}).'],
  prev_track: ['media_control', 'Oldingi qo‘shiq: media_control({action:"previous"}).'],
  now_playing: ['now_playing', 'Hozir nima o‘ynayotganini ayt: now_playing() — pleyer, trek, ijrochi.'],
  // 1.20.0 — brauzerdagi BOSHQA AI chatiga ish topshirish.
  ai_chat: ['ai_chat_task', 'Boshqa AI chatiga (Claude/ChatGPT/Gemini) ish topshir: ai_chat_task({service, chat, goal}) — '
    + 'topshiriq matnini O‘ZING yoz, egasi aytib o‘tirmasin. Hisobga kirilmagan bo‘lsa PAROL YOZMA.'],

  // Adobe
  premiere_cut: ['premiere_cut', 'Premiere timeline’ida kes/bo‘lakla (adobe_status → premiere_cut).'],
  premiere_export: ['adobe_do', 'Premiere’dan eksport/render (timeout_sec kattaroq).'],
  premiere_open_project: ['adobe_open_project', 'Loyihani (.prproj/.aep) topib och.'],
  premiere_add_text: ['adobe_do', 'Videoga matn/titr/subtitr qo‘sh.'],
  adobe_effect: ['adobe_do', 'Effekt/rang/tovush ishlovi — adobe_commands bilan qidir.'],
  photoshop_edit: ['adobe_do', 'Photoshop’da rasmni tahrirla.'],
  // Almashish buferi va tahrir
  clipboard_read: ['clipboard_get', 'Almashish buferida nima borligini ayt.'],
  clipboard_copy: ['clipboard_set', 'Matnni nusxala (buferga qo‘y).'],
  paste: ['press_keys', 'Joylashtir: Cmd+V.'],
  copy_selected: ['press_keys', 'Belgilanganni nusxala: Cmd+C.'],
  undo_action: ['press_keys', 'Oxirgi amalni bekor qil: Cmd+Z (dasturda).'],
  redo_action: ['press_keys', 'Bekor qilinganni qaytar: Cmd+Shift+Z.'],
  save_doc: ['press_keys', 'Saqla: Cmd+S.'],
  select_all: ['press_keys', 'Hammasini belgila: Cmd+A.'],
  // Dasturlash
  open_terminal: ['open_app', 'Terminalni och.'],
  run_command: ['run_shell', 'Terminal buyrug‘ini bajar — xavfli bo‘lsa avval ayt.', 'tasdiq'],
  open_vscode: ['open_app', 'Visual Studio Code’da loyihani och.'],
  git_action: ['run_shell', 'Git amali (status/commit/push) — push/force dan oldin so‘ra.', 'tasdiq'],
  // Shortcuts va ruxsat
  run_shortcut: ['run_shortcut', 'Shortcuts’dagi qisqa buyruqni ishga tushir.'],
  list_shortcuts: ['list_shortcuts', 'Shortcuts ro‘yxatini ko‘rsat.'],
  check_permissions: ['check_permissions', 'Ruxsatlarni tekshir (ekran, accessibility) va yetishmaganini ayt.'],
  wait_result: ['wait_for', 'Natijani kut: wait_for({text, app}) — ko‘r `wait` EMAS; `found:false` bo‘lsa ish BITMAGAN.'],
  // Suhbat boshqaruvi (vosita yo‘q — kontekst bo‘yicha)
  stop_now: ['', 'Hozirgi ishni darhol to‘xtat.'],
  continue_task: ['', 'Oldingi to‘xtagan ishni oxirigacha davom ettir.'],
  repeat_last: ['', 'Oxirgi amalni yana bir marta bajar.'],
  that_thing: ['', 'Og‘zaki ishora (“anaqa/o‘sha/haligi narsani qil”): oldingi suhbatdan nimani nazarda tutganini top va AYNAN o‘shani bajar. Tarixda ish bo‘lmasa — bitta qisqa savol ber.'],
  explain_last: ['', 'Nima qilganingni va natijani qisqa hisobot qil.'],
  confirm_no: ['', 'Oldingi savolga “yo‘q” — bajarma.'],
  correct_last: ['', 'Oldingi talqin XATO edi — boshqacha, yangi aytilgani bo‘yicha qayta bajar.'],
  remember_this: ['remember_phrase', 'Shuni xotiraga yoz.'],
  forget_this: ['', 'Aytilgan narsani xotiradan o‘chir.'],
  capabilities: ['', 'Nimalar qila olishingni qisqa sana (misollar bilan).'],
  // Javob beriladigan savollar (kompyuterga tegmaydi yoki web)
  time_now: ['', 'Hozirgi vaqtni ayt.'],
  date_today: ['', 'Bugungi sana va hafta kunini ayt.'],
  weather: ['web_search', 'Ob-havoni internetdan top va qisqa ayt.'],
  calculate: ['', 'Hisobla va natijani ayt.'],
  // ---- 1.21.0: 210 iltimos skanerdan o'tkazildi, 97 tasi hech qaysi niyatga tushmasdi ----
  // VEB-XIZMAT (Mac'da dasturi yo'q — brauzerdagi varaq)
  open_web_service: ['open_web_service', 'Veb-xizmatni och: open_web_service({name}) — bu xizmatning Mac’da DASTURI YO‘Q, '
    + 'uni dasturlar ro‘yxatidan QIDIRMA va “o‘rnatilmagan” DEMA.'],
  new_ai_chat: ['ai_chat_task', 'Brauzerdagi AI chatida YANGI suhbat: ai_chat_task({service, new_chat:true, goal}).'],
  // FAYL
  compare_files: ['compare_files', 'Ikki faylni solishtir: compare_files({a,b}) — hajm va SHA-256 bo‘yicha.'],
  file_size: ['file_info', 'Fayl haqida: file_info({path}) — hajm, tur, sanalar.'],
  count_files: ['list_folder', 'Papkadagi fayl soni: list_folder({folder}) — javobdagi `total` ni ayt, kesilgan `count` ni EMAS.'],
  file_tag: ['set_file_tag', 'Faylga rangli teg: set_file_tag({path, tag}).'],
  hide_file: ['run_shell', 'Faylni yashirish: run_shell `chflags hidden <yo‘l>` (ko‘rsatish — `chflags nohidden`).'],
  show_hidden: ['show_hidden_files', 'Yashirin fayllarni ko‘rsat/yashir: show_hidden_files({show}).'],
  group_files: ['move_file', 'Fayllarni bitta papkaga yig‘: search_files bilan top → new_folder → har birini move_file. '
    + 'Nechta ko‘chirilganini sanab ayt.'],
  files_yesterday: ['recent_files', 'Kecha/bugun tushgan fayllar: recent_files({days:2}) yoki search_files sana bilan.'],
  // MONTAJ
  pr_new_sequence: ['adobe_do', 'Premiere’da yangi ketma-ketlik: adobe_do bilan ko‘prik buyrug‘i; bo‘lmasa '
    + 'menu_list(“File”) bilan menyuni O‘QIB keyin menu_click.'],
  timeline_zoom: ['press_keys', 'Timeline’ni kattalashtir/kichiklashtir: press_keys({app:"Adobe Premiere Pro", keys:["="]}) '
    + 'yoki ["-"] (Premiere oynasida).'],
  audio_detach: ['adobe_do', 'Audioni klipdan ajrat: Premiere’da Clip → Audio Options; menyuni avval menu_list bilan o‘qi.'],
  color_grade: ['adobe_do', 'Rang berish: Premiere’da Color ish maydoni (Window → Workspaces → Color), Lumetri paneli.'],
  make_proxy: ['adobe_do', 'Proksi yasash: Premiere’da o‘ng tugma → Proxy → Create Proxies (ko‘prik buyrug‘i bo‘lsa shu).'],
  stabilize_clip: ['adobe_do', 'Stabillashtirish: Warp Stabilizer effektini klipga qo‘y (adobe_effect yo‘li).'],
  davinci_switch: ['open_app', 'DaVinci Resolve’ni och. Premiere loyihasini o‘tkazish uchun XML/AAF eksporti kerak — '
    + 'avtomatik “o‘tkazdim” DEMA, qadamni ayt.'],
  // TIZIM
  audio_out_device: ['audio_device', 'Ovoz chiqishini almashtir: audio_device({which:"output", name:"..."}).'],
  mic_off: ['mic_mute', 'Mikrofonni o‘chir/yoq: mic_mute({on}).'],
  update_check: ['software_update', 'macOS yangilanishi: software_update() — o‘rnatishni O‘ZI qilmaydi.'],
  startup_items: ['login_items', 'Mac yonganda ochiladigan dasturlar: login_items().'],
  screen_time: ['open_settings_pane', 'Ekran vaqti: open_settings_pane({pane:"screentime"}) — raqamni KOD bilan o‘qiy olmaydi, panelni och.'],
  screen_zoom: ['press_keys', 'Ekranni kattalashtirish (Zoom): ⌥⌘8 — press_keys({keys:["option","command","8"]}); '
    + 'yoqilmagan bo‘lsa open_settings_pane({pane:"accessibility"}).'],
  rotate_display: ['open_settings_pane', 'Ekranni aylantirish: open_settings_pane({pane:"displays"}) — burchakni egasi tanlaydi.'],
  change_password: ['open_settings_pane', 'Parolni o‘zgartirish: open_settings_pane({pane:"users"}) — parolni ILOVA yozmaydi.'],
  time_machine_start: ['time_machine', 'Zaxira: time_machine({action:"start"}); holati — action:"status".'],
  clear_cache: ['clean_caches', 'Kesh: clean_caches() bilan eng kattalarini ko‘rsat, keyin AYTILGAN dasturni tozala (savatga).', 'tasdiq'],
  trash_look: ['list_folder', 'Savatda nima bor: list_folder({folder:"~/.Trash"}).'],
  net_speed: ['network_speed', 'Internet tezligi: network_speed() — ~30 soniya ketadi.'],
  top_cpu: ['top_processes', 'Nima resurs yeyapti: top_processes({by:"cpu"}) yoki by:"mem".'],
  force_quit: ['force_quit_app', 'Javob bermayotgan dasturni majburan yop: force_quit_app({app}) — avval quit_app bilan urin.', 'tasdiq'],
  vpn_on: ['vpn_toggle', 'VPN: vpn_toggle({name, on}) — nomsiz chaqirsang mavjudlarini ko‘rsatadi.'],
  disk_usage_look: ['disk_usage', 'Qaysi papka joy yeyapti: disk_usage({path}).'],
  settings_pane: ['open_settings_pane', 'Tizim sozlamalarining aynan shu bo‘limini och: open_settings_pane({pane}).'],
  // OYNA VA ISH STOLI
  mission_control: ['desktop_control', 'Mission Control / ish stoli: desktop_control({action:"mission"|"desktop"|"next"|"prev"}).'],
  second_monitor: ['window_control', 'Oynani ikkinchi ekranga sur: window_control({action:"move", app, x, y}) — '
    + 'avval list_windows bilan ekran chegaralarini bil.'],
  dock_hide: ['desktop_control', 'Dock’ni yashir/ko‘rsat: desktop_control({action:"dock_hide"|"dock_show"}).'],
  // XABAR VA POCHTA
  delete_message: ['', 'iMessage xabarini O‘CHIRISH AppleScript bilan mumkin emas. Buni ochiq ayt va qo‘lda o‘chirish '
    + 'qadamini aytib ber — “o‘chirdim” DEMA.'],
  mail_junk: ['mail_action', 'Xatni spamga/arxivga: mail_action({action:"junk"|"archive", subject}) — avval mail_search bilan ko‘r.', 'tasdiq'],
  mail_attach: ['mail_send', 'Xatga fayl qo‘shib yubor: mail_send({to, subject, text, attach:"<yo‘l>"}).', 'tasdiq'],
  meeting_link: ['calendar_events', 'Uchrashuv havolasi: calendar_events bilan tadbirni top, havolasini ol, keyin '
    + 'message_send yoki mail_send bilan yubor. Havolani O‘ZINGDAN TO‘QIMA.'],
  tg_channel: ['learn_how', 'Telegram’da kanal yaratish qadamlarini learn_how bilan ol, keyin ekran orqali bajar.'],
  // BRAUZER
  bookmark_page: ['browser_action', 'Zakladkaga qo‘sh: browser_action({action:"bookmark"}) — saqlash oynasini egasi tasdiqlaydi.'],
  clear_history: ['browser_action', 'Tarix/ma’lumotlarni tozalash oynasi: browser_action({action:"clear_data"}).', 'tasdiq'],
  incognito: ['browser_action', 'Yashirin oyna: browser_action({action:"incognito"}).'],
  downloads_list: ['browser_action', 'Yuklab olishlar varag‘i: browser_action({action:"downloads"}).'],
  zoom_page: ['browser_action', 'Sahifani kattalashtir/kichiklashtir: browser_action({action:"zoom_in"|"zoom_out"|"zoom_reset"}).'],
  save_page_pdf: ['browser_action', 'Sahifani PDF qilish: browser_action({action:"print"}) → oynadagi “Save as PDF”. '
    + 'To‘liq avtomatik EMAS — oxirgi bosishni egasi qiladi, buni ayt.'],
  video_download: ['download_file', 'To‘g‘ridan-to‘g‘ri havola bo‘lsa download_file({url,to}). YouTube/Instagram oqimi '
    + 'bunday yuklanmaydi — maxsus dastur kerakligini ochiq ayt, “yukladim” DEMA.'],
  browser_profile: ['run_shell', 'Boshqa Chrome profili: run_shell `open -na "Google Chrome" --args --profile-directory="Profile 2"`.'],
  // MATN VA HUJJAT
  shorten_text: ['', 'Matnni O‘ZING qisqartir: manbani read_text_file yoki clipboard_get bilan o‘qi, qisqartirilganini '
    + 'write_text_file/clipboard_set bilan qaytar. Vosita kerak emas, lekin matnni O‘YLAB TOPMA.'],
  fix_spelling: ['', 'Imloni O‘ZING to‘g‘rila: manbadan o‘qi, tuzatilganini yoz. Mazmunni o‘zgartirma.'],
  text_to_speech: ['say_text', 'Matnni ovozga: say_text({text, out:"<fayl>.aiff"}) — fayl kerak bo‘lmasa out’siz.'],
  ocr_file: ['ocr_image', 'Rasm/PDF ichidagi matn: ocr_image({path}). PDF MATNLI bo‘lsa convert_doc({to:"txt"}) tezroq va aniqroq; ocr_image skanerlangan (rasm) PDF uchun.'],
  pdf_convert: ['convert_doc', 'PDF→matn: convert_doc({path, to:"txt"}); Word uchun txt’dan keyin to:"docx". '
    + 'Skanerlangan PDF bo‘lsa ocr_image.'],
  sign_pdf: ['open_with', 'PDF’ga imzo: open_with({path, app:"Preview"}) → Markup → Sign. Imzoni ILOVA chizmaydi, '
    + 'qadamni aytib ber.'],
  change_case: ['', 'Katta/kichik harf: matnni O‘ZING o‘zgartirib qaytar (clipboard_get → clipboard_set).'],
  qr_code: ['open_web', 'QR kod: Mac’da buning vositasi yo‘q — open_web bilan generator sahifasini och, '
    + 'fill_web bilan matnni yoz. O‘zingdan “yasadim” DEMA.'],
  gen_password: ['clipboard_set', 'Parol o‘ylab top (12+ belgi, tasodifiy) va clipboard_set bilan buferga qo‘y — '
    + 'parolni ekranda uzun-uzun yozib tashlamay, buferga qo‘yganini ayt.'],
  // BILIM VA ILOVANING O‘ZI
  teach_me: ['learn_how', 'Qadamlarni o‘rgan: learn_how({task, app}) — topilmasa TAXMIN QILMA.'],
  last_action: ['', 'Oxirgi nima qilganim: promptdagi “OXIRGI BUYRUQLAR” ro‘yxatiga qarab ayt, to‘qima.'],
  why_failed: ['', 'Nega bajarilmadi: oxirgi vosita xatosini aynan ayt (sabab, to‘siq nomi). Ruxsatni tekshirmasdan '
    + 'AYBLAMA (check_permissions bor).'],
  show_log: ['open_path', 'Jurnal: open_path({path:"~/Library/Application Support/AI Suhbat/ai-suhbat.log"}).'],
  change_voice: ['', 'Ovozni almashtirish — Sozlamalar › Ovoz bo‘limida (ttsVoice). Buni aytib ber, o‘zing o‘zgartirmaysan.'],
  speak_rate: ['', 'Gapirish tezligi: javobni sekinroq/tezroq AYTISH imkoni yo‘q, lekin qisqaroq va bo‘g‘inlab '
    + 'yozib berishim mumkin — Sozlamalar › Ovozda tezlik bor.'],
  speak_language: ['', 'Boshqa tilda gapirish: shu tilda javob ber (matn ham shu tilda). Sozlama o‘zgarmaydi.'],
  // KOD
  find_bug: ['claude_code_task', 'Koddagi xato: claude_code_task({folder, task}) — papka .git yoki package.json bo‘lsin.'],
  port_kill: ['run_shell', 'Portni band qilgan jarayon: run_shell `lsof -ti:<port>` → keyin `kill <pid>` (tasdiq bilan).', 'tasdiq'],
  // QISQA GAPLAR
  send_front: ['press_keys', 'Oldindagi oynada YUBOR: press_keys({keys:["return"]}) yoki brauzerda click_web("Yuborish"). '
    + 'Nimani yuborish kerakligi aniq bo‘lmasa bitta qisqa savol ber.'],
  save_front: ['press_keys', 'Saqlash: press_keys({app, keys:["command","s"]}) — keyin natijani tekshir.'],
  open_what: ['', 'Nimani ochish kerakligi aytilmadi — bitta qisqa savol ber (taxmin bilan dastur ochma).'],

  // ---- 1.21.0 ikkinchi to'lqin: ro'yxat 210 → 349 ta iltimosga kengaytirilganda chiqqanlar ----
  move_event: ['calendar_move', 'Tadbirni ko‘chir: calendar_move({title, minutes}) yoki at:"YYYY-MM-DD HH:MM". '
    + 'YANGI tadbir YASAMA.', 'tasdiq'],
  morning_brief: ['calendar_events', 'Ertalabki reja: calendar_events + reminders_list (+ kerak bo‘lsa mail_search) '
    + 'ni BIRGA o‘qib, qisqa aytib ber.'],
  memory_use: ['system_status', 'Xotira (RAM): system_status javobidagi `memory` ni ayt — DISK bilan aralashtirma.'],
  toggle_airdrop: ['system_toggle', 'AirDrop: system_toggle({what:"airdrop"}).'],
  low_power: ['open_settings_pane', 'Quvvat tejash: open_settings_pane({pane:"battery"}) — `pmset` uchun '
    + 'administrator paroli kerak, shuning uchun panelni ochib egasi bir marta yoqadi.'],
  clock_fix: ['open_settings_pane', 'Sana va vaqt: open_settings_pane({pane:"datetime"}).'],
  eject_disk: ['eject_disk', 'Tashqi diskni chiqar: eject_disk({name}) — nomini bilmasang list_folder("/Volumes").'],
  window_half: ['window_control', 'Oynani yarmiga: window_control({action:"resize", app, w, h}) yoki arrange_windows '
    + 'bilan chap/o‘ng yarmi.'],
  focus_tab: ['focus_tab', 'Varaqni oldinga chiqar: focus_tab({match}) — avval list_tabs bilan ko‘r.'],
  click_button: ['click_web', 'Tugmani NOMI bilan bos: click_web({text}) — brauzerda; dasturda esa click({app,...}) '
    + 'yoki menu_click. Koordinata — eng oxirgi chora.'],
  fill_field: ['fill_web', 'Maydonga yoz: fill_web({field, value, submit}) — brauzerda; dasturda type_text({app,...}).'],
  browser_status: ['browser_status', 'Brauzer holati: browser_status() — qaysi brauzer, JS ruxsati, varaqlar soni.'],
  premiere_clips: ['premiere_clips', 'Kliplarni sanab ber: premiere_clips() — ko‘prik orqali, ro‘yxat kesilgan '
    + 'bo‘lsa `total` ni ayt.'],
  premiere_inspect: ['premiere_inspect', 'Loyihani tekshir: premiere_inspect() — ketma-ketlik, treklar, davomiylik.'],
  adobe_status: ['adobe_status', 'Ko‘prik ishlayaptimi: adobe_status() — heartbeat vaqtini ayt, “ishlayapti” deb '
    + 'TAXMIN qilma.'],
  mail_find: ['mail_search', 'Pochtadan qidir: mail_search({query}) — SMS bazasidan EMAS (messages_search boshqa ish).'],
  find_on_screen: ['find_on_screen', 'Ekrandan topish: find_on_screen({query, app}) — `app` ni HAR DOIM ber, aks holda '
    + 'o‘z oynamizdan topib bosib qo‘yadi.'],
  menu_read: ['menu_list', 'Menyuni O‘QI: menu_list({app, menu}) — keyin aynan shu nom bilan menu_click.'],
  menu_press: ['menu_click', 'Menyuni bos: menu_click({app, path:["File","Export"]}) — nomini avval menu_list bilan tekshir.'],
  drag_item: ['drag', 'Sichqoncha bilan tort: drag({from_x, from_y, to_x, to_y, app}) — fayl, klip, slider.'],
  queue_status: ['queue_status', 'Navbat: queue_status() — nechta ish kutayotganini ayt.'],
  hands_free: ['hands_free_mode', 'Qo‘lsiz (mashina) rejimi: hands_free_mode({on}).'],
  claude_task: ['claude_code_task', 'Claude Code’ga ish: claude_code_task({folder, task}) — papka .git yoki '
    + 'package.json bo‘lsin; yozish ruxsati faqat egasi ataylab so‘raganda.'],

  // ================= 1.22.0 — 577 iltimos skaneridan chiqqan teshiklar =================
  // PUL, XARID, KURS
  utility_bills: ['open_web_service', 'Kommunal to‘lovlar: open_web_service({name:"click"}) yoki "payme" — '
    + 'to‘lovni O‘ZING qilmaysan, egasi tasdiqlaydi.'],
  currency: ['web_search', 'Valyuta kursi/o‘girish: web_search bilan bugungi kursni top, keyin hisobla. '
    + 'Kursni XOTIRADAN aytma — o‘zgaradi.'],
  order_list: ['open_web_service', 'Buyurtmalar: open_web_service({name:"aliexpress"|"uzum"}) — varaqni ochib ko‘rsat.'],
  // SAYOHAT, JOY
  find_place: ['open_web_service', 'Joy qidirish: open_web_service({name:"gmaps"}) va so‘rovni fill_web bilan yoz, '
    + 'yoki web_search. Manzilni O‘ZINGDAN to‘qima.'],
  route_time: ['open_web_service', 'Yo‘l va vaqt: open_web_service({name:"gmaps"}) — masofa va vaqtni xaritadan o‘qi, '
    + 'taxmin qilma.'],
  ticket_price: ['web_search', 'Chipta narxi: web_search bilan qidir; narxni xotiradan AYTMA.'],
  // TIL VA MATN (manba — TANLANGAN matn)
  rewrite_formal: ['read_selection', 'Uslubni o‘zgartirish: read_selection bilan matnni o‘qi, qayta yoz, '
    + 'replace_selection bilan qaytar. Mazmunni o‘zgartirma.'],
  make_title: ['read_selection', 'Sarlavha: read_selection bilan matnni o‘qi, keyin 3–5 variant ber.'],
  reply_draft: ['mail_action', 'Xatga javob: mail_action({action:"reply", subject, text}) — send:false bo‘lsa '
    + 'QORALAMA qoladi, “yubordim” DEMA.'],
  // XAVFSIZLIK
  keychain_pass: ['saved_passwords', 'Parol so‘ralganda: saved_passwords — parolni O‘QIB BERA OLMAYSAN, '
    + 'qayerdan ko‘rishni ayt. Parolni TO‘QIMA.'],
  otp_code: ['messages_search', 'Tasdiqlash kodi: messages_search({query:"kod"}) — SMS/iMessage’dan oxirgisini o‘qi. '
    + 'Kod topilmasa TO‘QIMA.'],
  security_look: ['security_status', 'FileVault/firewall/Gatekeeper va oxirgi kirishlar: security_status. '
    + 'O‘qilmagan ko‘rsatkichni to‘qima.'],
  // CHOP ETISH
  print_doc: ['print_file', 'Chop etish: print_file({path, copies, duplex}) — avval printers bilan printer borligini '
    + 'tekshir. Qog‘ozga chiqqanini TASDIQLAY OLMAYSAN.'],
  printer_list: ['printers', 'Printerlar va navbat: printers().'],
  print_cancel: ['cancel_prints', 'Chop etish navbatini bekor qil: cancel_prints({all:true}).'],
  scan_doc: ['open_app', 'Skanerdan o‘qish: open_app({name:"Image Capture"}) — skanerni kod bilan boshqarmaysan, '
    + 'dasturni ochib ber.'],
  // QURILMALAR
  device_battery: ['bluetooth_devices', 'Quloqchin/sichqoncha zaryadi: bluetooth_devices() — qurilma daraja bermasa '
    + 'TO‘QIMA.'],
  phone_photo: ['open_app', 'iPhone’dagi rasm: open_app({name:"Image Capture"}) yoki Photos — simdan o‘qish kod bilan '
    + 'emas, dasturni ochib ber.'],
  airdrop_send: ['system_toggle', 'AirDrop: system_toggle({name:"airdrop", on:true}) bilan yoq, keyin faylni '
    + 'reveal_in_finder bilan ko‘rsat — yuborishni egasi bosadi.'],
  airplay_screen: ['open_settings_pane', 'Ekranni televizorga: open_settings_pane({pane:"displays"}) — AirPlay '
    + 'qurilmasini egasi tanlaydi.'],
  main_display: ['open_settings_pane', 'Asosiy ekran: open_settings_pane({pane:"displays"}) — joylashuvni egasi '
    + 'sichqoncha bilan o‘zgartiradi.'],
  // DASTURLAR
  uninstall_app: ['app_uninstall', 'Dasturni o‘chirish: app_uninstall({name}) — SAVATGA ko‘chadi, qolgan fayllar '
    + 'RO‘YXAT qilinadi (o‘zi o‘chirilmaydi).', 'tasdiq'],
  install_app: ['open_app', 'Dastur o‘rnatish: open_app({name:"App Store"}) yoki rasmiy saytini open_web bilan och — '
    + 'o‘rnatishni egasi bosadi.'],
  app_count: ['app_sizes', 'Nechta dastur va eng kattalari: app_sizes().'],
  app_update_look: ['software_update', 'Yangilanish bormi: software_update() — O‘RNATMAYDI.'],
  unused_apps: ['app_sizes', 'Ishlatilmaydigan dastur: app_sizes() bilan hajmini ko‘rsat; “ishlatilmagan” degan '
    + 'ma’lumot macOS’da yo‘q — buni ochiq ayt.'],
  // FAYL TARTIBI
  dupe_files: ['find_dupes', 'Takroriy fayllar: find_dupes({dir}) — hech narsa O‘CHIRMAYDI.'],
  big_files: ['find_by_size', 'Eng katta fayllar: find_by_size({dir, kind:"big", min_mb}).'],
  old_files: ['find_by_size', 'Uzoq tegilmagan fayllar: find_by_size({dir, kind:"old", older_days}).'],
  empty_dirs: ['find_by_size', 'Bo‘sh papkalar: find_by_size({dir, kind:"empty_dirs"}).'],
  junk_files: ['find_by_size', '.DS_Store kabi axlat: find_by_size({dir, kind:"junk"}) — Finder ularni yana yasaydi.'],
  cache_size: ['disk_usage', 'Kesh qancha joy olgan: disk_usage({path:"~/Library/Caches"}).'],
  // OVOZ
  volume_set: ['set_volume', 'Ovozni aniq darajaga qo‘y: set_volume({level}) — 0–100.'],
  audio_panel: ['open_settings_pane', 'Ovoz paneli: open_settings_pane({pane:"sound"}).'],
  // KALENDAR
  next_event: ['calendar_events', 'Keyingi tadbir: calendar_events({days:7}) — vaqti bo‘yicha birinchisini ayt.'],
  month_events: ['calendar_events', 'Oy oxirigacha: calendar_events({days:31}).'],
  birthdays: ['calendar_events', 'Tug‘ilgan kunlar: calendar_events({days:60}) — Birthdays kalendarini ham ko‘r; '
    + 'topilmasa memory_find({kind:"people"}) dan qara.'],
  invite_people: ['calendar_add', 'Tadbirga odam qo‘shish: calendar_add ishtirokchi QO‘SHMAYDI — buni ochiq ayt va '
    + 'Kalendar oynasini ochib ber.'],
  add_meet_link: ['calendar_add', 'Havolani tadbirga: calendar_add({title, when, notes:"<havola>"}) — mavjud tadbirga '
    + 'qo‘shish uchun calendar_move emas, Kalendar oynasi kerak.'],
  // POCHTA
  mail_flag: ['mail_action', 'Xatni belgilash: mail_action({action:"flag"|"unflag", subject}).'],
  mail_all_reply: ['mail_action', 'Hammaga javob: mail_action({action:"reply_all", subject, text}) — send:false '
    + 'QORALAMA qoldiradi.'],
  mail_later: ['', 'Keyinroq yuborish — Mail.app’da bu imkon YO‘Q (Gmail veb’ida bor). Ochiq ayt: qoralama '
    + 'qilib qo‘yaman yoki reminder_add bilan eslatma qo‘yaman.'],
  mail_attach_save: ['mail_search', 'Biriktirilgan faylni saqlash: mail_search bilan xatni top, keyin Mail oynasini '
    + 'ochib ko‘rsat — faylni kod bilan saqlash lug‘atda yo‘q, buni ochiq ayt.'],
  unsubscribe: ['mail_search', 'Obunani bekor qilish: xatdagi “unsubscribe” havolasini mail_search bilan top va '
    + 'open_web bilan och — tugmani egasi bosadi.'],
  // BRAUZER
  tab_group: ['browser_action', 'Varaqlarni guruhlash: browser_action({action:"group_tabs"}) — AppleScript buni '
    + 'QO‘LLAMAYDI, javob ochiq aytadi.'],
  cookies_clear: ['browser_action', 'Cookie tozalash: browser_action({action:"clear_cookies"}) — oynani ochadi, '
    + 'tasdiqni egasi bosadi.'],
  ext_remove: ['browser_action', 'Kengaytmalar: browser_action({action:"extensions"}).'],
  image_save: ['browser_action', 'Sahifadagi rasm: browser_action({action:"image_urls"}) bilan manzilini ol, keyin '
    + 'download_file({url, to}).'],
  pass_save_off: ['browser_action', 'Parol saqlashni so‘ramasin: browser_action({action:"password_off"}) — kalitni '
    + 'egasi o‘chiradi.'],
  new_profile: ['browser_action', 'Profil: browser_action({action:"profile"}) brauzerning profil sahifasini ochadi — profilni KOD bilan almashtirib bo‘lmaydi, ok:false qaytsa “almashtirdim” DEMA.'],
  pin_tab: ['browser_action', 'Varaqni qotirish (pin): Chrome’da qisqartmasi yo‘q — browser_action javobi buni '
    + 'ochiq aytadi, o‘ng tugma menyusi kerak.'],
  tabs_close_others: ['close_tab', 'Boshqa varaqlarni yop: list_tabs bilan ko‘r, keyin close_tab({match}) bilan '
    + 'kerakmaslarini yop — hammasini birdan yopma.', 'tasdiq'],
  copy_page_link: ['browser_action', 'Havolani nusxalash: browser_action({action:"url"}) bilan ol, keyin '
    + 'clipboard_set({text}).'],
  // KO'RINISH
  invert_colors: ['display_setting', 'Ranglarni teskari: display_setting({action:"invert", on:true}).'],
  cursor_bigger: ['display_setting', 'Kursorni kattalashtir: display_setting({action:"cursor_size", size:3}) — '
    + 'macOS darhol qo‘llamaydi, buni ayt.'],
  font_bigger: ['display_setting', 'Shriftni kattalashtirish: display_setting({action:"text_size"}) javobi — macOS’da '
    + 'tizim shrifti kod bilan o‘zgarmaydi; ekran o‘lchami yoki ⌘+ taklif qilinadi.'],
  menubar_hide: ['display_setting', 'Menyu panelini yashir: display_setting({action:"menubar_autohide", on:true}).'],
  screensaver_on: ['display_setting', 'Ekran saqlovchi: display_setting({action:"screensaver"}).'],
  wallpaper_set: ['set_wallpaper', 'Ish stoli rasmi: set_wallpaper({path}) — rasm yo‘li kerak.'],
  // ISH STOLLARI
  new_desktop: ['spaces_action', 'Yangi ish stoli: spaces_action({action:"new_desktop"}) — macOS’da qisqartmasi '
    + 'YO‘Q, javob buni ochiq aytadi.'],
  hide_others: ['spaces_action', 'Boshqalarni yashir: spaces_action({action:"hide_others"}).'],
  space_switch: ['spaces_action', 'Ish stollari orasida: spaces_action({action:"next"|"prev"}).'],
  stage_manager: ['spaces_action', 'Stage Manager: spaces_action({action:"stage_manager"}).'],
  // TARMOQ
  my_ip: ['net_info', 'IP, router, DNS, Wi-Fi nomi: net_info().'],
  net_hogs: ['net_usage', 'Internetni kim yeyapti: net_usage() — bu jamlanma, “hozirgi tezlik” emas.'],
  wifi_pass: ['wifi_password', 'Wi-Fi paroli: wifi_password() — macOS parolni BERMAYDI, qayerdan ko‘rishni ayt.'],
  dns_change: ['set_dns', 'DNS: set_dns({servers:["1.1.1.1"]}) — tiklash uchun ["empty"].', 'tasdiq'],
  hotspot: ['open_settings_pane', 'Hotspot: open_settings_pane({pane:"sharing"}) — kalitni egasi bosadi.'],
  site_check: ['site_reachable', 'Sayt ochiladimi: site_reachable({url}).'],
  download_stop: ['browser_action', 'Yuklanishni to‘xtatish: browser_action({action:"downloads"}) bilan varaqni och — '
    + 'bekor qilishni egasi bosadi.'],
  net_diag: ['network_speed', 'Internet uzilsa: network_speed() bilan o‘lcha, site_reachable bilan saytni tekshir, '
    + 'net_info bilan DNS/IP ni ko‘r — sababni TAXMIN qilma.'],
  // KOD
  port_busy: ['port_who', 'Portni band qilgan: port_who({port}) — o‘zi to‘xtatmaydi, avval egasiga ayt.'],
  grep_project: ['grep_files', 'Fayllar ichidan qidir: grep_files({query, dir, ext}).'],
  git_look: ['git_action', 'Git holati/tarixi: git_action({action:"status"|"log"|"diff"}) — faqat O‘QIYDI.'],
  format_code: ['claude_code_task', 'Kodni formatlash: claude_code_task({folder, task}) — yozish ruxsati egasidan.'],
  // MONTAJ
  keyframe_add: ['adobe_do', 'Keyframe: adobe_do bilan ko‘prik buyrug‘ini ber; buyruq yo‘q bo‘lsa '
    + 'adobe_commands bilan ro‘yxatni ko‘r va TAXMIN qilma.'],
  speed_change: ['adobe_do', 'Tezlik: Premiere’da Speed/Duration — adobe_commands bilan mos buyruqni top.'],
  mask_add: ['adobe_do', 'Maska: adobe_commands bilan ko‘prikda bor-yo‘qligini ko‘r.'],
  audio_normalize: ['adobe_do', 'Ovozni normalizatsiya: adobe_commands bilan tekshir.'],
  reels_format: ['adobe_do', 'Reels (9:16): sekvensiya o‘lchamini o‘zgartirish — adobe_commands bilan mos buyruqni top.'],
  split_clip: ['premiere_cut', 'Klipni bo‘lish: premiere_cut({at_seconds}) — sinalgan retsept.'],
  project_backup: ['copy_path', 'Loyihani zaxiralash: copy_path({from, to}) — nusxani Desktop’ga ol.'],
  render_queue: ['adobe_status', 'Render navbati: adobe_status() bilan ko‘prik holatini ko‘r, keyin adobe_commands.'],
  // O'ZI HAQIDA
  what_can_you: ['', 'Nima qila olasan: asosiy guruhlarni qisqa ayt (fayl, dastur, ekran, brauzer, xabar/pochta, '
    + 'montaj, tizim) — vosita nomlarini sanab chiqma, ro‘yxat o‘qimaydigan narsa.'],
  how_work: ['', 'Qanday ishlaysan: qisqa ayt — eshitaman, gapni vazifaga aylantiraman, vositalar bilan Mac’da '
    + 'bajaraman, natijani tekshiraman. Uzun tushuntirish bermaysan.'],
  undo_last: ['queue_cancel', 'Orqaga qaytarish: ish hali navbatda bo‘lsa queue_cancel; bajarilgan bo‘lsa '
    + 'AYNAN nima qilingani muhim — fayl bo‘lsa savatdan qaytar, matn bo‘lsa press_keys({keys:["command","z"]}). '
    + 'Umumiy “bekor qildim” DEMA.', 'tasdiq'],
  wrong_done: ['', 'Noto‘g‘ri qilingan bo‘lsa: nima qilganingni aniq ayt, qaysi qadam xato bo‘lganini so‘ra, '
    + 'keyin TO‘G‘RILA. Bahslashma, uzr so‘rab cho‘zma.'],
  try_other: ['learn_how', 'Boshqa yo‘l: learn_how({task, app, fresh:true}) bilan boshqa qadamlarni o‘rgan — '
    + 'bir xil yo‘lni takrorlama.'],
  answer_style: ['', 'Javob uslubi (qisqaroq, batafsilroq, yozma): shu suhbatda darhol qo‘lla va bir og‘iz tasdiqla. '
    + 'Sozlamani o‘zgartirsa bo‘ladigan joyini ham ayt.'],
  // XOTIRA
  memory_about_me: ['memory_find', 'Men haqimda nima bilasan: memory_find({kind:"facts"}) va kind:"people" — '
    + 'topilmaganini TO‘QIMA.'],
  memory_person: ['memory_find', 'Odam haqida: memory_find({query:"<ism>", kind:"people"}).'],
  memory_delete: ['memory_forget', 'Xotiradan o‘chir: avval memory_find bilan top, keyin memory_forget({id|text}).', 'tasdiq'],
  todo_list: ['memory_find', 'Bajarilmagan ishlar: memory_find({kind:"followups"}); eslatmalar esa reminders_list.'],
  // SHIKOYAT
  slow_mac: ['top_processes', 'Sekin ishlasa: top_processes({by:"cpu"}) va by:"mem" bilan sababni top, keyin '
    + 'disk_usage. “Qayta ishga tushir” degan maslahat ENG OXIRGI.'],
  fan_noise: ['top_processes', 'Ventilyator shovqini: top_processes({by:"cpu"}) — issiqlik sababi CPU yeyotgan '
    + 'jarayon. Haroratni macOS bermaydi, “harorat shuncha” deb TO‘QIMA.'],
  battery_drain: ['system_status', 'Batareya tez tugasa: system_status bilan holatini ol, top_processes({by:"cpu"}) '
    + 'bilan quvvat yeyotganni top, low_power taklif qil.'],
  screen_flicker: ['open_settings_pane', 'Ekran miltillashi: open_settings_pane({pane:"displays"}) — yangilanish '
    + 'chastotasi va kabelni tekshirishni ayt; sababni TAXMIN qilma.'],
  mic_broken: ['check_permissions', 'Mikrofon ishlamasa: check_permissions bilan ruxsatni ko‘r, keyin '
    + 'open_settings_pane({pane:"sound"}) va Sozlamalar › Mikrofonni sinash ni ayt.'],
  sound_broken: ['audio_device', 'Ovoz chiqmasa: audio_device() bilan qurilmani ko‘r, mic_mute/set_volume bilan '
    + 'darajani tekshir, keyin open_settings_pane({pane:"sound"}).'],
  keyboard_broken: ['open_settings_pane', 'Klaviatura yozmasa: keyboard_layout() bilan tilni, '
    + 'open_settings_pane({pane:"keyboard"}) bilan sozlamani ko‘r.'],
  app_wont_open: ['top_processes', 'Dastur ochilmasa: top_processes bilan qotib qolganini ko‘r, force_quit_app '
    + 'bilan yop, keyin open_app bilan qayta och.'],
  file_missing: ['search_files', 'Fayl topilmasa: search_files bilan nomi bo‘yicha, grep_files bilan ichidagi matn '
    + 'bo‘yicha qidir, trash_look bilan savatni ko‘r. “Yo‘q” deb darhol aytma.'],
  eyes_tired: ['system_toggle', 'Ko‘z charchasa: system_toggle({name:"night_shift", on:true}), set_brightness bilan '
    + 'yorqinlikni pasaytir, tanaffus taklif qil.'],
  // QISQA / BOSHQARUV
  confirm_yes: ['', 'Tasdiq (“ha”, “bo‘ldi”, “qilaver”): oxirgi so‘ralgan ishni BAJAR. Nima tasdiqlanganini '
    + 'qayta so‘ramasdan, oldingi gapdan ol.'],
  decline_no: ['', 'Rad (“yo‘q”, “kerak emas”): oxirgi taklifni BEKOR qil va boshqa ish qilma.'],
  do_later: ['', 'Keyinroq: ishni bajarma, eslatma qo‘yishni taklif qil (reminder_add) — jim qolma.'],
  go_faster: ['', 'Tezroq: qisqa javob ber va ortiqcha qadam qilma. Ijro tezligini o‘zgartira olmasligingni '
    + 'ortiqcha tushuntirmaysan.'],

  // ================= 1.23.0 — 777 iltimos skaneridan chiqqan 100 teshik =================
  // TIL
  pronounce: ['', 'Talaffuz: so‘z qanday aytilishini YOZIB tushuntir (bo‘g‘inlab), kerak bo‘lsa say_text bilan o‘qib ber.'],
  detect_lang: ['', 'Til aniqlash: matn qaysi tilda ekanini ayt. Ishonchsiz bo‘lsang “ehtimol” deb ayt, aniq deb da’vo qilma.'],
  bilingual: ['', 'Ikki tilda: matnni ikki tilda yonma-yon yoz (o‘zbekcha + so‘ralgan til).'],
  // PDF
  pdf_split: ['pdf_action', 'PDF bo‘lish: pdf_action({action:"split", path}) har sahifani alohida fayl qiladi, '
    + 'pdf_action({action:"pick", path, pages:"1,3-5"}) faqat aytilganini oladi. Natija fayli diskda yo‘q bo‘lsa '
    + 'ok:false qaytadi — “bo‘ldi” DEMA.'],
  pdf_merge: ['pdf_action', 'PDF qo‘shish: pdf_action({action:"merge", paths:[...], out}). Fayllarni avval '
    + 'search_files bilan top — yo‘lni O‘ZINGDAN TO‘QIMA.'],
  pdf_lock: ['pdf_action', 'PDF parol: pdf_action({action:"lock", path, new_password}). Parolni O‘ZING o‘ylab TOPMA — '
    + 'egasidan so‘ra. Yangi fayl “-parolli” qo‘shimchasi bilan yaratiladi, asli tegilmaydi.'],
  pdf_unlock: ['pdf_action', 'PDF parolini yechish: pdf_action({action:"unlock", path, password}) — parol egasidan '
    + 'olinadi, taxmin qilinmaydi.'],
  pdf_to_images: ['pdf_action', 'PDF → rasm: pdf_action({action:"to_images", path}) har sahifani PNG qiladi. '
    + 'Teskarisi: pdf_action({action:"from_images", paths:[...]}).'],
  pdf_rotate: ['pdf_action', 'Sahifani burish: pdf_action({action:"rotate", path, degrees:90, pages:"1,2"}).'],
  pdf_reorder: ['pdf_action', 'Sahifa tartibi: pdf_action({action:"reorder", path, order:"3,1,2"}).'],
  pdf_watermark: ['', 'Suv belgisi: macOS’ning o‘z vositalarida PDF ustiga suv belgisi QO‘YIB BO‘LMAYDI. '
    + 'Buni ochiq ayt va yo‘lini ko‘rsat (Preview’da matn qo‘shish yoki tashqi dastur) — “qo‘ydim” DEMA.'],
  pdf_redact: ['', 'Matnni berkitish (redact): PDFKit matnni O‘CHIRIB tashlay olmaydi — ustiga qora to‘rtburchak '
    + 'qo‘yilsa ham matn ichida QOLADI. Shuning uchun bu ish qilinmaydi: ochiq ayt, “berkitdim” DEMA.'],
  // RASM
  image_resize: ['image_action', 'Rasm o‘lchami: image_action({action:"resize", path, max_side:1200}) yoki '
    + 'width/height. Asl fayl tegilmaydi, yangi fayl yaratiladi.'],
  image_to_png: ['image_action', 'PNG qilish: image_action({action:"convert", path, format:"png"}).'],
  image_to_jpg: ['image_action', 'JPG qilish: image_action({action:"convert", path, format:"jpg", quality:85}).'],
  image_crop: ['image_action', 'Qirqish: image_action({action:"crop", path, width, height}) — markazdan qirqadi. '
    + 'Aniq joyini tanlab qirqish uchun Preview kerak, buni ochiq ayt.'],
  image_rotate: ['image_action', 'Rasmni burish: image_action({action:"rotate", path, degrees:90}).'],
  image_batch: ['image_action', 'Bir nechta rasm: image_action({action:"resize", paths:[...], max_side}) — 40 '
    + 'tagacha fayl birdan. Har fayl natijasi alohida qaytadi, yiqilgani ham ko‘rinadi.'],
  image_enhance: ['', 'Rasmni “yaxshilash”: sips’da bunday imkon YO‘Q (AI bilan sifat oshirish ham). Ochiq ayt. '
    + 'O‘lcham, format yoki siqilishni o‘zgartirsa bo‘ladi — shuni taklif qil.'],
  heic_to_jpg: ['image_action', 'HEIC → JPG: image_action({action:"convert", path, format:"jpg"}) — sips HEIC’ni '
    + 'o‘qiydi, qo‘shimcha dastur shart emas.'],
  image_strip_exif: ['image_action', 'EXIF/GPS: image_action({action:"strip"}) FAQAT rang profilini olib tashlaydi, '
    + 'EXIF va GPS QOLADI — buni ochiq ayt, “tozaladim” DEMA. To‘liq tozalash uchun yo‘l ko‘rsat.'],
  // AUDIO
  audio_to_mp3: ['media_convert', 'MP3: macOS’ning afconvert’i mp3 YOZA OLMAYDI. ffmpeg bo‘lmasa vosita ochiq '
    + 'rad etadi — “qildim” DEMA. O‘rniga m4a (AAC) taklif qil: media_convert({action:"convert_audio", format:"m4a"}).'],
  audio_speed: ['', 'Audio tezligi: macOS’ning o‘z vositalarida tezlikni o‘zgartirib bo‘lmaydi (avconvert ham). '
    + 'Ochiq ayt, “tezlashtirdim” DEMA.'],
  audio_split: ['media_convert', 'Audioni bo‘lish: media_convert({action:"trim", path, start, seconds}) bilan '
    + 'bo‘lak-bo‘lak kesib olinadi. Avtomatik “jimlik bo‘yicha bo‘lish” YO‘Q — buni ochiq ayt.'],
  audio_join: ['', 'Audio qo‘shish: macOS’ning o‘z vositalari bir nechta audioni birlashtira olmaydi. Ochiq ayt, '
    + '“birlashtirdim” DEMA.'],
  audio_to_text: ['', 'Faylni matnga aylantirish: ilovaning qulog‘i MIKROFONni eshitadi, FAYLni emas — audio '
    + 'fayldan matn chiqaradigan vosita yo‘q. Ochiq ayt, matnni O‘ZINGDAN TO‘QIMA.'],
  // VIDEO
  video_gif: ['media_convert', 'GIF: media_convert({action:"gif", path, start, seconds, fps}) — ffmpeg SHART EMAS, '
    + 'kadrlar AVFoundation bilan olinadi. 60 kadrdan oshmaydi.'],
  video_frame: ['media_convert', 'Kadrni rasm qilish: media_convert({action:"frame", path, at:12.5}) — PNG yozadi.'],
  video_info: ['media_info', 'Video ma’lumoti: media_info({path}) — davomiylik, o‘lcham, FPS, ovoz bor-yo‘qligi. '
    + 'Raqamni O‘ZINGDAN TO‘QIMA, vosita bermasa “bilmayman” deb ayt.'],
  // SOG‘LIQ
  break_say: ['timer_set', 'Tanaffus: timer_set({minutes}) bilan vaqt qo‘y, kelganda say_text bilan ayt. '
    + 'Taymer ilova yopilsa ishlamasligini bir marta ayt.'],
  pomodoro: ['timer_set', 'Pomodoro: timer_set({minutes:25}), keyin 5 daqiqalik tanaffus. Har siklni o‘zi '
    + 'takrorlab bermaydi — buni ochiq ayt.'],
  // TA’LIM
  summarize_article: ['', 'Konspekt: matnni o‘zing qisqartir. Fayl bo‘lsa avval read_text_file bilan O‘QI — '
    + 'mazmunni to‘qima.'],
  qa_explain: ['', 'Savol-javob: mavzuni savol va javob ko‘rinishida tushuntir.'],
  explain_simple: ['', 'Oddiy tilda: atamalarsiz, kundalik misollar bilan tushuntir.'],
  make_quiz: ['', 'Test: 5–10 savol va javoblari bilan tuz. Javoblarni oxirida alohida ber.'],
  explain_code: ['', 'Kodni tushuntirish: avval read_text_file bilan faylni O‘QI, keyin qatorma-qator izohla. '
    + 'O‘qimagan kodni tushuntirma.'],
  show_example: ['', 'Misol bilan: nazariya emas, aniq ishlaydigan misol ber.'],
  study_plan: ['', 'O‘rganish rejasi: kunlar bo‘yicha qisqa reja tuz. Eslatma kerak bo‘lsa reminder_add taklif qil.'],
  word_a_day: ['reminder_add', 'Har kuni bitta so‘z: reminder_add bilan takrorlanuvchi eslatma qo‘y. Ilova o‘zi '
    + 'har kuni yuboradigan tizim YO‘Q (avtopilot faqat ertalab/kechqurun) — buni ochiq ayt.'],
  // MOLIYA
  invoice_make: ['write_text_file', 'Hisob-faktura: matnini o‘zing tuz va write_text_file bilan Desktop’ga yoz. '
    + 'Raqamlarni egasidan ol — summani O‘ZINGDAN TO‘QIMA.'],
  spend_report: ['', 'Sarf hisoboti: ilovada bank yoki to‘lov ma’lumoti YO‘Q. Raqam aytma; egasi fayl bersa '
    + '(read_text_file) shundan hisobla.'],
  invoice_send: ['mail_send', 'Hisobni yuborish: mail_send({to, subject, body, attach}) — fayl biriktirmasi bilan. '
    + 'Yuborishdan oldin kimga va summani bir marta tasdiqlat.'],
  contract_template: ['write_text_file', 'Shartnoma shabloni: matnini o‘zing yoz va faylga saqla. Bu NAMUNA, '
    + 'yuridik hujjat emas — shuni bir qatorda ayt.'],
  price_table: ['write_text_file', 'Narx jadvali: matnni ustunlar bilan tuz, write_text_file bilan .csv yoki .txt '
    + 'qilib saqla; keyin open_path bilan Numbers’da ochib ber.'],
  // AVTOMATLASHTIRISH
  daily_task: ['', 'Har kuni takrorlanadigan ish: ilovada kod bilan jadval tuzadigan vosita YO‘Q. Ochiq ayt va '
    + 'ikki yo‘lni ko‘rsat — reminder_add (eslatma) yoki Shortcuts’dagi Automation.'],
  repeat_task: ['', 'Takrorlanadigan qilib qo‘yish: avtomatik jadval QO‘YIB BO‘LMAYDI — “qo‘ydim” DEMA. '
    + 'reminder_add yoki Shortcuts Automation’ni taklif qil.'],
  make_shortcut: ['list_shortcuts', 'Qisqartma: Shortcuts qisqartmasini KOD bilan yasab bo‘lmaydi. '
    + 'list_shortcuts bilan borlarini ko‘rsat, yangisini egasi Shortcuts’da yaratishi kerakligini ayt.'],
  memorize_command: ['remember_phrase', 'Buyruqni yod olish: remember_phrase({said, means}) bilan shaxsiy lug‘atga '
    + 'yoz — keyingi marta shu ibora darhol tanaladi.'],
  watch_change: ['', 'Kuzatib turish: ilova fonda doimiy kuzata olmaydi (avtopilot faqat belgilangan vaqtda '
    + 'ishlaydi). Ochiq ayt, “kuzatib turaman” deb VA’DA QILMA.'],
  // SOZLAMALAR
  system_language: ['open_settings_pane', 'Tizim tili: open_settings_pane({pane:"language"}) — tilni KOD bilan '
    + 'almashtirib bo‘lmaydi, bo‘limni ochib ko‘rsat, “o‘zgartirdim” DEMA.'],
  keyboard_speed: ['open_settings_pane', 'Klaviatura tezligi: open_settings_pane({pane:"keyboard"}).'],
  hotkey_change: ['open_settings_pane', 'Qisqartma tugmalar: open_settings_pane({pane:"keyboard"}) → Keyboard '
    + 'Shortcuts. Kod bilan o‘zgartirilmaydi.'],
  dock_position: ['desktop_control', 'Dock joyi: desktop_control({action:"dock_left"|"dock_right"|"dock_bottom"}) — '
    + 'natija qayta o‘qiladi, o‘zgarmagan bo‘lsa ok:false.'],
  autocorrect_off: ['open_settings_pane', 'Avtomatik to‘g‘rilash: open_settings_pane({pane:"keyboard"}) → Text '
    + 'Input. Kod bilan o‘chirilmaydi — bo‘limni ko‘rsat.'],
  mouse_speed: ['open_settings_pane', 'Sichqoncha/trekpad tezligi: open_settings_pane({pane:"mouse"}) yoki '
    + '{pane:"trackpad"}.'],
  screentime_limit: ['open_settings_pane', 'Ekran vaqti cheklovi: open_settings_pane({pane:"screentime"}) — '
    + 'cheklovni kod bilan qo‘yib bo‘lmaydi. Hozirgi holatni screen_time bilan ko‘rsatsa bo‘ladi.'],
  // ULANISH
  iphone_mirror: ['open_app', 'iPhone’ni ekranga chiqarish: open_app({name:"iPhone Mirroring"}) — ulanishni egasi '
    + 'bir marta tasdiqlaydi, kod bilan bo‘lmaydi.'],
  ipad_sidecar: ['open_settings_pane', 'iPad ikkinchi monitor (Sidecar): open_settings_pane({pane:"displays"}) → '
    + 'Add Display. Kod bilan ulanmaydi — bo‘limni ochib ko‘rsat.'],
  watch_unlock: ['open_settings_pane', 'Apple Watch bilan qulfni ochish: open_settings_pane({pane:"touchid"}) — '
    + 'sozlamani egasi yoqadi.'],
  phone_file: ['system_toggle', 'Telefonga fayl: system_toggle({name:"airdrop", on:true}) + reveal_in_finder bilan '
    + 'faylni ko‘rsat — AirDrop’da qurilmani egasi tanlaydi. Kod bilan yuborib bo‘lmaydi, “yubordim” DEMA.'],
  icloud_upload: ['copy_path', 'iCloud’ga yuklash: copy_path yoki move_file bilan iCloud Drive papkasiga ko‘chir '
    + '(~/Library/Mobile Documents/com~apple~CloudDocs) — yuklanishini macOS o‘zi qiladi, bir zumda tugamaydi.'],
  icloud_download: ['open_path', 'iCloud’dan yuklab olish: open_path bilan faylni ochsang macOS o‘zi yuklaydi; '
    + 'keyin file_info bilan hajmini tekshir.'],
  mac_share: ['system_toggle', 'Boshqa Mac bilan fayl: system_toggle({name:"airdrop", on:true}), keyin '
    + 'reveal_in_finder. Yuborishni egasi bosadi.'],
  // SO‘ROV
  mail_count: ['mail_search', 'Nechta xat: mail_search bilan sanab ber, total maydonini ishlat. Raqamni '
    + 'O‘ZINGDAN TO‘QIMA.'],
  who_wrote_most: ['messages_search', 'Kim ko‘p yozdi: messages_search natijasidan sanab ber. Baza o‘qilmasa '
    + '“ruxsat yo‘q” deb ayt, ism TO‘QIMA.'],
  time_in_app: ['screen_time', 'Dasturda qancha vaqt: screen_time({app, days}). Baza ruxsat bermasa ok:false — '
    + 'soat TO‘QIMA.'],
  most_used_app: ['screen_time', 'Eng ko‘p ishlatilgan dastur: screen_time({days}) ro‘yxatning birinchisi.'],
  files_created: ['recent_files', 'Qancha fayl yaratdim: recent_files({days:1}) yoki search_files; sonini '
    + 'total’dan ol, kesilgan ro‘yxatni “hammasi” DEMA.'],
  month_compare: ['', 'Oylar taqqoslash: ilovada bunday statistika saqlanmaydi. Ochiq ayt; screen_time va '
    + 'recent_files bergan oraliqlar bilan cheklanganini ham ayt.'],
  // MUOMALA
  feel_sad: ['', 'Egasi xafa: qisqa, iliq javob. Nasihat o‘qima, vosita ishlatma, “sababini aytasizmi” deb '
    + 'so‘roqqa tutma.'],
  take_break_talk: ['', 'Dam olish: qisqa javob ber. Taymer taklif qilsang bir og‘iz (timer_set).'],
  good_mood: ['', 'Kayfiyat yaxshi: qisqa, iliq javob ber.'],
  you_upset_me: ['', 'Egasi xafa qildingiz dedi: bahslashma, bitta jumlada uzr va NIMANI boshqacha qilish '
    + 'kerakligini so‘ra. Oldingi ishni o‘zboshimchalik bilan qayta qilma.'],
  how_we_work: ['', 'Qanday ishlaymiz: qisqa ayt — gapir, ilova bajaradi; nimalarni qila olishini 2–3 misolda '
    + 'ko‘rsat. Uzun ro‘yxat o‘qima.'],
  lets_talk: ['', 'Gaplashaymi: qisqa, iliq javob; suhbatni egasi boshlaydi.'],
  // TUZATISH
  other_file: ['', 'Boshqa fayl: oldingi ishni o‘sha faylga QAYTA qilma. Qaysi fayl ekanini oldingi gapdan ol, '
    + 'bir nechtasi mos kelsa BITTA marta so‘ra.'],
  previous_version: ['', 'Oldingi variant: ilovada o‘zgarish tarixi saqlanmaydi. Ochiq ayt; Time Machine yoki '
    + 'faylning o‘zidagi “Revert to” yo‘lini ko‘rsat. “Qaytardim” DEMA.'],
  keep_change: ['', 'Uni qoldir, buni o‘zgartir: faqat AYTILGAN qismini o‘zgartir. Qolganini o‘zingdan qayta '
    + 'yozma — avval manbadan o‘qi.'],
  remove_extra: ['', 'Ortiqchasini olib tashla: faqat ortiqcha qismni o‘chir, qolgan matnni qayta yozma; '
    + 'natijani qayta o‘qib tekshir.'],
  rewrite_part: ['', 'Shu joyini qayta yoz: qaysi joy ekani aniq bo‘lmasa BITTA marta so‘ra, keyin faqat o‘sha '
    + 'bo‘lakni o‘zgartir.'],
  // NOANIQ
  do_something: ['', 'Noaniq iltimos (“nimadir qil”): o‘zboshimchalik bilan ish qilma. Oldingi gapdan nimani '
    + 'nazarda tutganini top; topolmasang 2–3 aniq variant taklif qil.'],
  you_decide: ['', 'Egasi “o‘zing ko‘r” dedi: eng xavfsiz va foydali variantni O‘ZING tanlab BAJAR, keyin nima '
    + 'qilganingni bir jumlada ayt. Qaytib so‘ramaydi.'],
  make_easier: ['', 'Osonlashtirish: aniq 2–3 qadam taklif qil, imkoni bo‘lsa birini darhol bajar.'],
  what_should_i_do: ['', 'Nima qilsam yaxshi: bitta tavsiya ber (uzun ro‘yxat emas), sababini bir jumlada ayt.'],
  up_to_you: ['', 'O‘zingga qarab qil: tanlovni o‘zing qil va bajar, keyin natijani ayt.'],
  what_options: ['', 'Qanday varianti bor: 2–4 variantni qisqa ro‘yxat qilib ber, birini tavsiya qil.'],
  start_it: ['', 'Boshlab ber: oldingi gapdagi ishning BIRINCHI qadamini bajar va nimadan boshlaganingni ayt.'],
  tidy_up: ['', 'Tartibga keltirish: avval nimani (fayllar, ish stoli, matn) ekanini oldingi gapdan aniqla; '
    + 'fayl bo‘lsa find_dupes / find_by_size bilan KO‘RSAT, hech narsani so‘ramasdan O‘CHIRMA.'],
  speed_up_work: ['', 'Ishni tezlashtirish: qaysi ish ekanini aniqla, ortiqcha qadamlarni tashla. Mac sekin '
    + 'bo‘lsa top_processes bilan sababini ko‘rsat.'],
  // BUYRUQ (terminal)
  update_node: ['run_shell', 'Yangilash: run_shell bilan avval versiyani ko‘r (node -v, npm -v). O‘rnatish '
    + 'buyrug‘ini egasining tasdig‘isiz bajarma va “yangiladim” DEMA.'],
  list_with_command: ['run_shell', 'Papkani buyruq bilan ko‘rsatish: run_shell({command:"ls -la <yo‘l>"}) yoki '
    + 'list_folder. Yo‘lni to‘qima.'],
  env_var: ['', 'Muhit o‘zgaruvchisi: ilova ishlatadigan qobiq alohida jarayon — qo‘shilgan o‘zgaruvchi keyingi '
    + 'buyruqda saqlanmaydi. Ochiq ayt va ~/.zshrc ga yozish yo‘lini ko‘rsat.'],
  // ISH STOLI
  split_windows: ['arrange_windows', 'Oynalarni ikkiga bo‘lish: arrange_windows({apps:[...], layout:"split"}) — '
    + 'yiqilgan dastur failed ro‘yxatida qaytadi, “hammasini joyladim” DEMA.'],
  place_two_apps: ['arrange_windows', 'Ikki dasturni chap/o‘ngga: arrange_windows({apps:[{name, side:"left"}, '
    + '{name, side:"right"}]}).'],
  keep_needed: ['window_control', 'Faqat keraklisini qoldirish: window_control({app, action:"minimize"}) bilan '
    + 'qolganini yig‘. Dasturni O‘ZBOSHIMCHALIK bilan YOPMA — saqlanmagan ish yo‘qoladi.'],
  // QIDIRUV
  where_is_file: ['search_files', 'Fayl qayerda: search_files({query}) — natijadagi TO‘LIQ yo‘lni ber. '
    + 'Topilmasa grep_files bilan ichidan ham qidir, “yo‘q” deb darhol aytma.'],
  newest_download: ['recent_files', 'Eng yangi fayl: recent_files({dir:"~/Downloads", limit:1}) — vaqtini ham ayt.'],
  // ESLATMA
  remind_after: ['reminder_add', 'Keyin ayt: reminder_add({text, when}) — vaqtni “YYYY-MM-DD HH:MM” ko‘rinishida '
    + 'HISOBLAB ber (hozirgi vaqtdan). Taymer kerak bo‘lsa timer_set.'],

  small_talk: ['', 'Do‘stona qisqa javob ber, vosita ishlatma.'],
  // ================= 1.24.0 — 977 iltimos skaneridan chiqqan 100 teshik =================
  word_doc: ['office_doc', 'Word hujjati: office_doc({kind:"doc", content, name}). EGASINING MAC\'IDA WORD VA PAGES YO\'Q — vosita RTF qilib yasaydi va TextEdit\'da ochadi, buni OCHIQ ayt. "Word\'da ochdim" DEMA.'],
  excel_sheet: ['office_doc', 'Excel jadvali: office_doc({kind:"sheet", content:"ustun1,ustun2\\nqiymat1,qiymat2"}). EXCEL VA NUMBERS O\'RNATILMAGAN — CSV qilib yasaydi (Excel bilan ham ochiladi), shuni ayt.'],
  make_slides: ['office_doc', 'Taqdimot: office_doc({kind:"slides"}). KEYNOTE HAM, POWERPOINT HAM YO\'Q — fayl yasalmaydi, Google Slides ochiladi. Slayd matnlarini yozib berishni taklif qil, "taqdimot tayyorladim" DEMA.'],
  add_chart: ['', 'Jadvalga diagramma: KOD BILAN QILIB BO\'LMAYDI (Excel/Numbers o\'rnatilmagan, CSV diagramma saqlamaydi). Halol ayt va raqamlarni jadval qilib berishni yoki Google Sheets\'da ochib qo\'yishni taklif qil.'],
  add_signature: ['', 'Hujjatga imzo: imzo rasmini hujjatga joylashni kod bilan qilib bo\'lmaydi. Halol ayt: Preview\'da "Markup > Sign" bor — shu yo\'lni ko\'rsat, "qo\'ydim" DEMA.'],
  page_numbers: ['', 'Sahifa raqamlari: PDF yoki hujjatga sahifa raqami qo\'yishning kodli yo\'li yo\'q (PDFKit matn joylamaydi). Halol ayt va dasturda qanday qilinishini qisqa ko\'rsat.'],
  two_columns: ['', 'Ikki ustun: matnni ikki ustunga bo\'lish uchun hujjat muharriri kerak — kod bilan qilinmaydi. Halol ayt; matnni ikki ustunli CSV yoki oddiy matn qilib berishni taklif qil.'],
  cook_today: ['', 'Bugun nima pishirish: xotiradagi retsept va odatlarga qarab 2-3 variant ayt, qisqa. Uzun ro\'yxat O\'QIMA, nasihat qilma.'],
  find_recipe: ['web_search', 'Retsept topish: web_search({query:"<ovqat> retsepti"}) — topilgan 2-3 natijani qisqa ayt, havolasini ber. Retseptni O\'ZINGDAN TO\'QIMA.'],
  market_price: ['web_search', 'Bozor narxi: web_search bilan qidir va manbani ayt. ANIQ RAQAMNI O\'ZINGDAN AYTMA — narx kunlik o\'zgaradi, topilmasa "topolmadim" de.'],
  nearby_place: ['open_web_service', 'Yaqin atrofdagi joy: open_web_service({service:"google maps"}) bilan xaritani ochib qidiruvni ko\'rsat. Mac\'da joylashuv yo\'q — "mana shu yerda bor" deb TO\'QIMA.'],
  visa_info: ['web_search', 'Viza ma\'lumoti: web_search bilan qidir, manbani ayt va rasmiy sayt havolasini ber. Talablarni O\'ZINGDAN TO\'QIMA — ular tez o\'zgaradi.'],
  show_route: ['open_web_service', 'Yo\'l xaritasi: open_web_service({service:"google maps"}) yoki open_web bilan marshrutni ochib ber. Masofani va vaqtni O\'ZINGDAN AYTMA.'],
  flight_time: ['web_search', 'Parvoz vaqti: web_search bilan qidir yoki aviakompaniya saytini och. SOATNI O\'ZINGDAN AYTMA — jadval o\'zgaradi.'],
  packing_list: ['note_add', 'Chemodan ro\'yxati: ro\'yxatni tuzib note_add bilan Notes\'ga yoz (yoki reminder_add). Faqat aytib qo\'yish yetarli emas — YOZIB qo\'y.'],
  step_count: ['', 'Qadam soni: Mac\'da Health ma\'lumoti YO\'Q (u iPhone/Watch\'da). Halol ayt: "Mac\'dan qadamni ko\'rib bo\'lmaydi, iPhone\'dagi Health\'da ko\'rinadi". RAQAM TO\'QIMA.'],
  eye_exercise: ['', 'Ko\'z mashqi: 2-3 ta oddiy mashqni QISQA ayt (20-20-20 qoidasi). Istasa say_text bilan o\'qib ber va timer_set bilan tanaffus qo\'y. Nasihat o\'qima.'],
  neck_exercise: ['', 'Bo\'yin mashqi: 2-3 ta mashqni qisqa ayt. Shifokor emasligingni bir og\'iz ayt, qo\'rqitma.'],
  birthdays_list: ['contacts_extra', 'Tug\'ilgan kunlar: contacts_extra({action:"birthdays"}) — eng yaqinidan boshlab ayt. Contacts ruxsati yo\'q bo\'lsa ok:false qaytadi, ISMNI TO\'QIMA.'],
  whose_number: ['contacts_extra', 'Raqam kimning: contacts_extra({action:"whose_number", number}) — kontaktlardan qidiradi. Topilmasa ok:false, KIM EKANINI TAXMIN QILMA.'],
  card_balance: ['', 'Karta balansi: ilovaning BANK HISOBIGA kirishi YO\'Q. Halol ayt va bank ilovasi/SMS\'ni ko\'rsat. SUMMA TO\'QIMA.'],
  pay_internet: ['open_web_service', 'To\'lov: open_web_service({service:"click"}) yoki payme/uzum sahifasini och. PUL O\'TKAZMASINI O\'ZI QILMA — faqat sahifani ochib beradi, to\'lovni egasi bosadi.'],
  my_subscriptions: ['open_settings_pane', 'Obunalar: open_settings_pane({pane:"appleid"}) — Apple Account > Media va xaridlar bo\'limida obunalar ko\'rinadi. Ro\'yxatni kod bilan o\'qib bo\'lmaydi, TO\'QIMA.'],
  split_price: ['', 'Narxni bo\'lish: hisobni O\'ZING qil va natijani qisqa ayt (kalkulyator ochmaysan). Qancha odamga bo\'linishini bilmasang bir marta so\'ra.'],
  logo_idea: ['', 'Logotip g\'oyasi: 3-4 ta aniq g\'oya ayt (shakl, rang, shrift yo\'nalishi). Rasm YASAB BERMAYSAN — buni ochiq ayt, keyin Canva/Figma ochishni taklif qil.'],
  color_code: ['', 'Rang kodi: so\'ralgan rangning HEX/RGB kodini ayt. Ekrandagi rang kerak bo\'lsa pick_color vositasini ishlat — taxmin qilma.'],
  font_advice: ['', 'Shrift tavsiyasi: 2-3 ta shrift nomini va qayerga mosligini ayt. Mac\'dagi shriftlarni ko\'rish uchun Font Book\'ni ochishni taklif qil.'],
  pick_hashtag: ['', 'Hashtag: 8-12 ta mos hashtag ber, o\'zbek va ingliz aralash. Statistika TO\'QIMA ("bu 1 million marta ishlatilgan" DEMA).'],
  video_script: ['write_text_file', 'Video ssenariysi: matnni yoz va write_text_file bilan faylga saqla (Desktop\'ga), yo\'lini ayt. Faqat gapirib qo\'yish yetarli emas.'],
  title_options: ['', 'Sarlavha variantlari: 5-7 ta variant ber, har biri qisqa. Eng yaxshisini o\'zing belgila va nega shunday deganini bir og\'iz ayt.'],
  screen_color: ['pick_color', 'Ekrandagi rang: pick_color() — sichqoncha turgan nuqtadan rangni oladi, HEX va RGB qaytaradi. Nuqta aytilsa pick_color({x,y}). Ruxsat yo\'q bo\'lsa ok:false — RANG TO\'QIMA.'],
  banner_size: ['', 'Banner o\'lchami: so\'ralgan platforma uchun aniq piksel o\'lchamini ayt (Instagram post 1080x1080, Stories 1080x1920 va h.k.). Bilmasang web_search bilan tekshir.'],
  reels_idea: ['', 'Reels g\'oyasi: 3-5 ta aniq g\'oya ber (ilk kadr, davomi, davomiylik). Umumiy gap aytma, har g\'oya bitta jumla.'],
  write_essay: ['write_text_file', 'Referat: matnni yoz va write_text_file bilan faylga saqla, yo\'lini ayt. Uzun matnni javobda QAYTARMA — faylga yoz.'],
  solve_problem: ['', 'Masala yechish: qadamlarini ko\'rsatib yech, javobni ayt. Ishonchsiz bo\'lsang "tekshirib ko\'r" de — noto\'g\'ri javobni ishonch bilan aytma.'],
  spell_check: ['read_selection', 'Imlo tekshirish: read_selection() bilan belgilangan matnni o\'qi, xatolarni ko\'rsat, so\'rasa replace_selection bilan tuzatilgan matnni qo\'y. O\'ZBOSHIMCHALIK bilan almashtirma.'],
  make_sentence: ['', 'Gap tuzish: so\'ralgan tilda 3-5 ta gap tuz va tarjimasini yon berib yoz. Uzun dars o\'qima.'],
  flashcards: ['write_text_file', 'Kartochka: savol-javob juftliklarini tuzib write_text_file bilan faylga yoz (har qatorda savol;javob). Shunda Anki/Quizlet\'ga ham yuklash mumkin.'],
  exam_plan: ['write_text_file', 'Imtihon rejasi: kunlar bo\'yicha reja tuz va faylga yoz; so\'rasa reminder_add bilan eslatma ham qo\'y. Reja real bo\'lsin, 20 ta band yozib tashlama.'],
  explain_formula: ['', 'Formula tushuntirish: formulani bo\'lak-bo\'lak, bitta misol bilan tushuntir. Uzun matematik chiqarma yozma — qisqa va aniq.'],
  book_advice: ['', 'Kitob tavsiyasi: 3-5 ta kitob nomi va muallifini ayt, nega mosligini bitta jumlada. Mavjud bo\'lmagan kitobni TO\'QIMA.'],
  client_list: ['', 'Mijozlar ro\'yxati: ilovada CRM YO\'Q. Kontaktlardan (contacts_search) yoki papkadagi fayldan (search_files, read_text_file) olishni taklif qil. RO\'YXATNI O\'ZINGDAN TO\'QIMA.'],
  price_calc: ['office_doc', 'Narx hisobi: office_doc({kind:"sheet", content}) bilan CSV jadval yasab ber (xizmat, miqdor, narx, jami). Raqamlarni egasidan ol, O\'ZINGDAN TO\'QIMA.'],
  monthly_report: ['office_doc', 'Oylik hisobot: ma\'lumot qayerdan olinishini aniqlab (fayl, jadval) office_doc bilan hisobot yasab ber. MA\'LUMOT BO\'LMASA raqam to\'qima — qayerdan olishni so\'ra.'],
  check_contract: ['read_text_file', 'Shartnomani tekshirish: read_text_file bilan o\'qi, muhim bandlarni va xavfli joylarni sanab ber. YURIST EMASLIGINGNI bir og\'iz ayt, lekin ishni bajar.'],
  remove_gaps: ['adobe_do', 'Timelinedagi bo\'sh joy: adobe_do bilan Premiere\'da Sequence > Close Gap ni bajar; vosita bermasa menu_click({app:"Adobe Premiere Pro", path:"Sequence > Close Gap"}). Natijani premiere_inspect bilan tekshir.'],
  clip_speed: ['adobe_do', 'Klip tezligi: Premiere\'da Speed/Duration (Cmd+R) — adobe_do yoki press_keys({app:"Adobe Premiere Pro", keys:"cmd+r"}) bilan ochib foizni yoz. Tezlikni O\'ZBOSHIMCHALIK bilan tanlamang — egasidan foizni ol.'],
  iphone_photos: ['open_app', 'iPhone\'dan rasm olish: open_app({name:"Image Capture"}) — iPhone ulangan bo\'lsa shundan ko\'chiriladi. Ko\'chirishni KOD BILAN qilmaysan, buni ochiq ayt.'],
  similar_photos: ['find_dupes', 'O\'xshash rasmlar: find_dupes({dir}) — bir xil (SHA-256 bo\'yicha) fayllarni topadi. DIQQAT: "o\'xshash" emas, AYNAN BIR XIL fayllarni topadi — shu farqni ochiq ayt. Hech narsa o\'chirmaydi.'],
  photo_wallpaper: ['set_wallpaper', 'Fon rasmi: set_wallpaper({path}) — natija qayta o\'qiladi. Fayl topilmasa ok:false, "qo\'ydim" DEMA.'],
  group_selfies: ['file_manage', 'Rasmlarni papkaga yig\'ish: file_manage({action:"sort_by_type", path}) turi bo\'yicha ajratadi. DIQQAT: selfi yoki portretni ajratib bo\'lmaydi (yuzni aniqlash yo\'q) — buni ochiq ayt, "selfilarni yig\'dim" DEMA.'],
  photo_location: ['photo_place', 'Rasm olingan joy: photo_place({path}) — fayldagi GPS yozuvini o\'qiydi, xaritada ochib beradi (open_map:true). GPS bo\'lmasa ok:false — JOYNI TAXMIN QILMA.'],
  leave_group: ['', 'Guruhdan chiqish: bu messenjerning o\'z menyusidan qilinadi, kod bilan qilinmaydi. Guruhni ochib ko\'rsat (open_app/focus_app) va qanday chiqishni bir qatorda ayt. "Chiqdim" DEMA.'],
  pin_chat: ['', 'Chatni yopishtirish (pin): messenjer ichidagi amal — kod bilan bo\'lmaydi. Chatni ochib ber va qanday pin qilinishini bir qatorda ayt, "qildim" DEMA.'],
  search_person_tg: ['open_app', 'Messenjerda odam qidirish: open_app bilan dasturni och, keyin press_keys({app, keys:"cmd+f"}) va type_text({app, text:ism}) bilan qidir. Natijani read_text_on_screen({app}) bilan O\'QIB tekshir, taxmin qilma.'],
  clear_memory: ['clean_caches', 'Xotirani tozalash: operativ xotirani (RAM) tozalash kerak emas va kod bilan bo\'lmaydi — macOS o\'zi boshqaradi. Halol ayt; keshni tozalash (clean_caches) yoki top_processes bilan ko\'p yeyayotgan dasturni topishni taklif qil.'],
  change_startup: ['login_items', 'Ishga tushganda ochiladigan dasturlar: login_items() ro\'yxatni beradi (LaunchAgents papkalaridan). O\'ZGARTIRISH uchun open_settings_pane({pane:"login"}) — ro\'yxatdan olib tashlashni egasi bosadi, "o\'chirdim" DEMA.'],
  system_log: ['crash_reports', 'Jurnal fayli: crash_reports({action:"syslog", minutes}) tizim jurnalini beradi; ilovaning o\'z jurnali uchun app_status({what:"all"}) → log_path, keyin read_text_file. XULOSA TO\'QIMA — satrlarni ko\'rsat.'],
  why_crashed: ['crash_reports', 'Dastur nega yiqilgani: crash_reports({action:"list", app}) — hisobot nomi, vaqti va sababini beradi. Hisobot yo\'q bo\'lsa ok:false qaytadi: SABABNI O\'ZINGDAN TO\'QIMA, "hisobot yo\'q" deb ayt.'],
  uptime_ask: ['system_status', 'Qancha vaqtdan beri yoqilgan: system_status() — uptime maydonini ayt. Raqamni O\'ZINGDAN to\'qima.'],
  make_venv: ['run_shell', 'Virtual muhit: run_shell({command:"python3 -m venv .venv", cwd}) — keyin natijani tekshir (papka paydo bo\'ldimi). Papkani egasidan ol, to\'qima.'],
  git_switch: ['run_shell', 'Branch almashtirish: git_action FAQAT O\'QIYDI — yozish uchun run_shell({command:"git checkout <branch>", cwd}). Avval git_action({action:"status"}) bilan saqlanmagan o\'zgarish yo\'qligini tekshir, bo\'lsa OGOHLANTIR.'],
  git_diff: ['git_action', 'O\'zgarishlar: git_action({action:"diff"}) yoki "status" — faqat o\'qiydi. Uzun diffni to\'liq qaytarma, muhim joyini ayt.'],
  read_error_log: ['crash_reports', 'Xatolik jurnali: crash_reports({action:"syslog", app}) yoki read_text_file bilan loyihaning log faylini o\'qi. Xato satrlarini KO\'RSAT, sababni o\'zingdan to\'qima.'],
  pkg_version: ['run_shell', 'Paket versiyasi: run_shell({command:"npm ls <paket> --depth=0"}) yoki package.json\'ni read_text_file bilan o\'qi. VERSIYANI O\'ZINGDAN AYTMA.'],
  check_api: ['site_reachable', 'API javobini tekshirish: site_reachable({url}) — HTTP kodi va javob vaqtini beradi. Kattaroq tekshiruv kerak bo\'lsa run_shell({command:"curl -s -o /dev/null -w \'%{http_code}\' <url>"}). Javobni TO\'QIMA.'],
  audio_balance: ['access_setting', 'Ovoz balansi: access_setting({item:"audio_balance"}) — bu sozlama SIP bilan qulflangan, KOD BILAN O\'ZGARTIRIB BO\'LMAYDI. Bo\'lim ochiladi va ok:false qaytadi — "o\'rtaga qo\'ydim" DEMA.'],
  split_audio: ['', 'Ovozni kanallarga bo\'lish: macOS\'ning o\'z vositalari bilan stereo faylni chap/o\'ng kanalga bo\'lib bo\'lmaydi (afconvert buni qilmaydi). HALOL rad et va media_convert bilan nima qila olishingni ayt.'],
  mic_level_show: ['mic_level', 'Mikrofon darajasi: mic_level() hozirgisini aytadi, mic_level({value:70}) o\'rnatadi va QAYTA O\'QIB tekshiradi. Juda past/baland bo\'lsa ogohlantiradi.'],
  mic_noise: ['mic_level', 'Mikrofon shovqini: shovqinni TOZALASH imkoni yo\'q (kod bilan filtr qo\'yilmaydi). mic_level bilan darajani 70-80 ga tushirish ko\'pincha qirsillashni kamaytiradi — shuni qil va chegarani ochiq ayt.'],
  dictation_on: ['access_setting', 'Diktovka: access_setting({item:"dictation"}) — hozirgi holatni o\'qiydi va Klaviatura > Diktovka bo\'limini ochadi. KOD BILAN YOQIB BO\'LMAYDI: "yoqdim" DEMA, "bo\'limni ochdim, bir marta bosing" de.'],
  voiceover_on: ['access_setting', 'VoiceOver: access_setting({item:"voiceover"}) — SIP qulfi sababli kod bilan yoqilmaydi, bo\'lim ochiladi va ok:false qaytadi. "Yoqdim" DEMA.'],
  sticky_keys: ['access_setting', 'Yopishqoq tugmalar: access_setting({item:"sticky_keys"}) — SIP qulfi, bo\'lim ochiladi. "Yoqdim" DEMA.'],
  reduce_motion: ['access_setting', 'Harakatni kamaytirish: access_setting({item:"reduce_motion"}) — SIP qulfi, bo\'lim ochiladi va ok:false. "Kamaytirdim" DEMA.'],
  slow_cursor: ['access_setting', 'Kursor tezligi: access_setting({item:"cursor_speed", value}) — bu GLOBAL domenda, YOZILADI va qayta o\'qib tekshiriladi. Qiymatsiz chaqirilsa hozirgisini aytadi.'],
  voice_control: ['access_setting', 'Ovoz bilan boshqarish: access_setting({item:"voice_control"}) — SIP qulfi, bo\'lim ochiladi. "Yoqdim" DEMA.'],
  onscreen_keyboard: ['access_setting', 'Ekran klaviaturasi: access_setting({item:"onscreen_keyboard"}) — SIP qulfi, bo\'lim ochiladi. "Ko\'rsatdim" DEMA.'],
  make_alias: ['file_manage', 'Yorliq: file_manage({action:"alias", path, out}) — symlink yasaydi va lstat bilan TEKSHIRADI. Bu Finder "alias"i emas, lekin xuddi shunday ishlaydi — shuni ayt. Qayerga yasalishini (out) egasidan ol.'],
  hide_folder: ['file_manage', 'Yashirish: file_manage({action:"hide", path}) — chflags bilan yashiradi va `ls -lO` bilan QAYTA TEKSHIRADI. Ko\'rsatish uchun action:"unhide". Tekshirilmasa ok:false, "yashirdim" DEMA.'],
  icloud_space: ['icloud_status', 'iCloud joyi: icloud_status() — brctl bilan bo\'sh joyni aytadi. JOY BO\'SHATISHNI o\'zi qilmaydi: nima joy yeyayotganini ko\'rish uchun find_by_size/disk_usage bilan katta fayllarni top va egasiga ko\'rsat.'],
  tagged_files: ['file_manage', 'Tegli fayllar: file_manage({action:"by_tag", tag:"Red"}) — mdfind bilan qidiradi. DIQQAT: yangi qo\'yilgan teg Spotlight indeksiga darhol tushmaydi — topilmasa "umuman yo\'q" deb QAT\'IY aytma, shuni ogohlantir.'],
  renumber_files: ['file_manage', 'Ketma-ket raqamlash: file_manage({action:"renumber", path, prefix, start}) — har nomni o\'zgartirgandan keyin papkani QAYTA O\'QIYDI. Bir qismi bo\'lmasa "hammasini qildim" DEMA.'],
  sort_by_type: ['file_manage', 'Turi bo\'yicha ajratish: file_manage({action:"sort_by_type", path}) — Rasmlar/Videolar/Audio/Hujjatlar papkalariga ko\'chiradi, har ko\'chirishni tekshiradi. Bir nechtasi qolib ketsa ochiq ayt.'],
  make_readonly: ['file_manage', 'Faqat o\'qish: file_manage({action:"readonly", path}) — chmod bilan qo\'yadi va rejimni QAYTA O\'QIYDI. Qaytarish uchun action:"writable".'],
  week_view: ['open_app', 'Haftalik ko\'rinish: open_app({name:"Calendar"}) keyin press_keys({app:"Calendar", keys:"cmd+2"}) — hafta ko\'rinishi. Natijani read_window bilan tekshir, taxmin qilma.'],
  link_calendar: ['open_settings_pane', 'Kalendarni ulash: open_settings_pane({pane:"users"}) emas — Internet Accounts kerak; open_settings_pane({pane:"appleid"}) yoki Calendar > Settings > Accounts ni ochib ber. Akkauntni KOD BILAN ulab bo\'lmaydi (parol kerak) — "uladim" DEMA.'],
  two_days_busy: ['calendar_add', 'Ketma-ket kunlarni band qilish: calendar_add ni HAR KUN uchun bir marta chaqir (yoki repeat:"daily" bilan). Vaqtni "YYYY-MM-DD HH:MM" ko\'rinishida ber. Natijani calendar_events bilan tekshir.'],
  repeat_event: ['calendar_add', 'Takrorlanadigan tadbir: calendar_add({..., repeat:"daily|weekly|monthly"}) — takrorlanish AppleScript bilan qo\'yiladi va natija qayta o\'qiladi; qo\'yilmasa verified:false qaytadi, "takrorlanadigan qildim" DEMA.'],
  two_factor: ['open_settings_pane', 'Ikki bosqichli tasdiq: open_settings_pane({pane:"appleid"}) — Apple Account > Kirish va xavfsizlik. KOD BILAN yoqib bo\'lmaydi (Apple paroli kerak), "yoqdim" DEMA.'],
  clear_browser_trace: ['browser_action', 'Brauzer izlari: browser_action({action:"clear_history"}) tarixni tozalaydi; cookie va saqlangan ma\'lumot uchun brauzer sozlamalari sahifasi ochiladi va vosita ok:false qaytaradi — kod bilan tozalab bo\'lmaydi, "tozaladim" DEMA.'],
  my_devices: ['open_settings_pane', 'Qurilmalarim: open_settings_pane({pane:"appleid"}) — Apple Account pastida qurilmalar ro\'yxati ko\'rinadi. Ro\'yxatni KOD BILAN o\'qib bo\'lmaydi — TO\'QIMA.'],
  lost_mac: ['', 'Mac yo\'qolsa: qisqa qadamlarni ayt (iCloud Find My, parolni o\'zgartirish, kartalarni bloklash) va open_web bilan icloud.com/find ni ochib ber. QO\'RQITMA, 3-4 qadam yetarli.'],
  password_leak: ['', 'Parol buzilganmi: buni KOD BILAN tekshirib bo\'lmaydi (saved_passwords hech qachon parol qaytarmaydi). Halol ayt: macOS\'ning Parollar ilovasida "Xavfsizlik tavsiyalari" bo\'limi buni ko\'rsatadi — shu yo\'lni ayt.'],
  camera_off: ['', 'Kamerani o\'chirish: macOS\'da kamerani kod bilan o\'chirish YO\'Q (apparat kaliti ham yo\'q). Halol ayt: Sozlamalar > Maxfiylik > Kamera\'da dasturlarga ruxsatni olib tashlash mumkin — open_settings_pane({pane:"privacy"}) bilan ochib ber. "O\'chirdim" DEMA.'],
  fast_lock: ['open_settings_pane', 'Ekran qulfini tezlashtirish: open_settings_pane({pane:"lockscreen"}) — "Parol so\'ralsin" vaqtini egasi tanlaydi. Bu sozlama XAVFSIZLIKKA tegishli, kod bilan o\'zgartirilmaydi — "tezlatdim" DEMA.'],
  what_learned: ['app_status', 'Nimani o\'rgandim: app_status({what:"learned"}) — xotiradagi fakt/odam/buyruq/retsept sonini beradi; batafsil kerak bo\'lsa memory_find bilan o\'qib ber. SONNI TO\'QIMA.'],
  new_version: ['app_status', 'Yangi versiya: app_status({what:"version"}) — hozirgi versiya va yangilanish bor-yo\'qligini aytadi. Tekshiruv o\'tmagan bo\'lsa shuni ochiq ayt, VERSIYA RAQAMINI TO\'QIMA.'],
  my_usage: ['app_status', 'Sarf: app_status({what:"usage"}) — bugungi so\'rov soni va chegarani aytadi. Server bilan aloqa bo\'lmasa ok:false qaytadi — RAQAM TO\'QIMA.'],
  self_check: ['app_status', 'O\'zini tekshirish: app_status({what:"all"}) — versiya, vosita/niyat soni, ruxsatlar, navbat, xotira va muammolar ro\'yxatini beradi. Topilgan muammolarni qisqa sanab ber, yaxshi bo\'lsa bir jumla.'],
  what_improve: ['', 'Nimani yaxshilash kerak: app_status bilan HOLATNI o\'qi, keyin 2-3 aniq taklif ber (ruxsat, yangilanish, xotira, sozlama). Umumiy nasihat aytma, ANIQ narsani ayt.'],
  // ================= 1.25.0 — 1177 iltimos skaneridan chiqqan 102 teshik =================
  sound_test: ['sound_check', 'Ovoz ROSTDAN chiqdimi: sound_check({}) — ovoz chiqarib mikrofon bilan o‘lchaydi. heard:false bo‘lsa sababini (mute, past daraja, boshqa qurilma) AYNAN ayt, “chiqdi” DEMA.'],
  mic_test: ['sound_check', 'Mikrofonni sinash: sound_check({say:"bir ikki uch"}) — gapiradi va o‘z mikrofonidan eshitadi. Mikrofon ruxsati yo‘q bo‘lsa heard:null, TAXMIN QILMA.'],
  speaker_quality: ['sound_check', 'Karnay sifati: sound_check — jimlik va ovoz dB farqini beradi. Bu SIFAT o‘lchovi emas, “ovoz chiqdimi” o‘lchovi — shuni ochiq ayt, bahoni to‘qima.'],
  record_playback: ['sound_check', '“Ovozni yozib eshittir”: sound_check({say}) ovoz chiqarib yozadi va dB beradi. Yozuvni QAYTA CHALMAYDI — shuni ayt; ovoz yozib olish uchun `screen_record` yoki Voice Memos.'],
  sound_loudness: ['sound_settings', 'Ovoz darajasi: sound_settings({}) chiqish/kirish/ogohlantirish darajasini va muted holatini beradi. Rostdan qancha BALAND chiqqanini bilish uchun `sound_check` (dB o‘lchaydi).'],
  audio_pan: ['access_setting', 'Chap/o‘ng ovoz balansi: access_setting({item:"audio_balance"}). SIP qulfida — KOD BILAN SURIB BO‘LMAYDI, faqat bo‘lim ochiladi. “Surdim” DEMA.'],
  alert_sound: ['sound_settings', 'Ogohlantirish ovozi: sound_settings({what:"alert_sound"}) — kod bilan ALMASHTIRIB BO‘LMAYDI (o‘lchandi), bo‘lim ochiladi. Ovozlarni ESHITTIRISH uchun `play_sound`.'],
  breath_exercise: ['', 'Nafas mashqi: ro‘yxat o‘qimasdan BITTA qisqa mashqni ovozda olib bor (4 soniya ol, 4 ushla, 4 chiqar — 3 marta). Nasihat o‘qima, shifokor rolini olma.'],
  sleep_time_q: ['', 'Uyqu vaqti: Mac’da uyqu ma’lumoti YO‘Q (Health faqat iPhone/Watch’da). Soat va ekran vaqtiga qarab ayt, uyqu soatini TO‘QIMA. Eslatma qo‘yishni taklif qil.'],
  eye_check: ['', 'Ko‘z: 20-20-20 qoidasini BITTA jumlada ayt va taymer qo‘yishni taklif qil (`timer_set`). Ko‘rish qobiliyatini TEKSHIRIB BO‘LMAYDI — shuni ayt, tashxis qo‘yma.'],
  body_exercise: ['', 'Yelka/bo‘yin/orqa mashqi: BITTA mashqni qisqa ayt, ro‘yxat o‘qima. Takrorlanuvchi eslatma uchun `reminder_add` taklif qil.'],
  steps_enough: ['', 'Qadamlar: Mac’da qadam ma’lumoti YO‘Q — u iPhone/Watch’dagi Health’da. Raqam TO‘QIMA, qayerdan ko‘rishni ayt.'],
  count_breaks: ['screen_time', 'Tanaffuslar: screen_time ekran oldida qancha o‘tirganini beradi. ANIQ tanaffus soni yo‘q — shuni ayt, son TO‘QIMA.'],
  client_meeting: ['calendar_add', 'Mijoz uchrashuvi: calendar_add({title, start:"YYYY-MM-DD HH:MM"}). Vaqt aytilmasa SO‘RA — sanani to‘qima. Ishtirokchi qo‘shishni kod bilan qilib bo‘lmaydi, shuni ayt.'],
  work_plan: ['', 'Ish rejasi: kalendar va eslatmalardan HAQIQIY ma’lumot ol (calendar_events, reminders_list), keyin 3–5 bandli qisqa reja ayt. Bo‘sh va’da berma, ish TO‘QIMA.'],
  weekly_summary: ['', 'Haftalik yakun: calendar_events, screen_time va xotira jurnalidan HAQIQIY ma’lumot yig‘ va qisqa yakun ayt. Ma’lumot bo‘lmasa “yo‘q” de, raqam to‘qima.'],
  text_natural: ['', 'Matnni tabiiylashtirish: O‘ZING qayta yozasan (vosita yo‘q). Manba matnni so‘ra yoki `read_selection` bilan ol; MAZMUNNI O‘ZGARTIRMA, faqat uslubni.'],
  text_formal: ['', 'Rasmiy uslub: O‘ZING qayta yozasan. Rasmiy xat shakli (murojaat, mazmun, hurmat bilan) — lekin FAKT qo‘shma, bor matndan chiqma.'],
  word_count: ['text_stat', 'So‘z/belgi sanash: text_stat({text}) yoki text_stat({path}). Sonni O‘ZINGDAN HISOBLAMA — vositadan ol.'],
  find_repeats: ['text_stat', 'Takroriy so‘zlar: text_stat({text}) `repeated` ro‘yxatini beradi. Ro‘yxatni UZUN o‘qima — eng ko‘p uchragan 3–5 tasini ayt.'],
  split_paragraphs: ['', 'Abzatslarga bo‘lish: O‘ZING qayta yozasan (vosita yo‘q). So‘zni O‘ZGARTIRMA, faqat qatorlarni ajrat; natijani faylga yozish kerak bo‘lsa `write_text_file`.'],
  fix_punctuation: ['', 'Tinish belgilari: O‘ZING to‘g‘rilaysan. SO‘ZLARNI o‘zgartirma — faqat nuqta, vergul, bosh harf. Natijani ko‘rsat, “tuzatdim” deb faylni jimgina almashtirma.'],
  to_cyrillic: ['text_stat', 'Kirillga o‘girish: text_stat({text, action:"to_cyrillic"}); kirilldan lotinga — action:"to_latin". O‘ZING harf-harf o‘girma, vositadan ol.'],
  compare_prices: ['web_search', 'Narx solishtirish: web_search bilan HAQIQIY natija ol. Narxni XOTIRADAN aytma — narx tez o‘zgaradi; manba saytini ham ayt.'],
  order_status: ['open_web_service', 'Buyurtma holati: do‘kon saytini ochib (open_web_service: uzum, click, aliexpress) buyurtmalar bo‘limini ko‘rsat. Holatni TO‘QIMA — sahifadan o‘qi (read_web_page).'],
  discount_q: ['web_search', 'Chegirma: web_search yoki do‘kon sahifasidan o‘qi. “Chegirma bor” deb TO‘QIMA — topilmasa topilmagan deb ayt.'],
  pick_size: ['', 'O‘lcham tanlash: tanlashni O‘ZIM QILMAYMAN — sahifadagi o‘lcham jadvalini o‘qib (read_web_page) tushuntir. Egasining tanasi haqida TAXMIN qilma.'],
  read_reviews: ['read_web_page', 'Izohlar: read_web_page bilan sahifadan O‘QI va 3–5 jumlada xulosa ayt. Izoh TO‘QIMA, bahoni o‘zingdan chiqarma.'],
  save_for_later: ['note_add', 'Keyinroqqa belgilash: note_add bilan “Keyin olaman” eslatmasiga qo‘sh (havola bilan). Brauzerda “later” ro‘yxati yo‘q — shuni ayt.'],
  sidecar: ['open_settings_pane', 'iPad’ni ikkinchi ekran (Sidecar): open_settings_pane({pane:"displays"}). KOD BILAN ULAB BO‘LMAYDI — bo‘limdan iPad tanlanadi. “Uladim” DEMA.'],
  handoff_toggle: ['open_settings_pane', 'Handoff: open_settings_pane({pane:"general"}) — kaliti umumiy bo‘limda (AirDrop va Handoff). `defaults` kaliti o‘lchovda TOPILMADI, shuning uchun kod bilan yoqilmaydi. “Yoqdim” DEMA.'],
  compare_folders: ['file_tools', 'Papkalarni solishtirish: file_tools({action:"dir_diff", path, path2}). Ro‘yxat 120 qatorda kesiladi — “hammasi shu” DEMA.'],
  split_file: ['file_tools', 'Faylni bo‘lish: file_tools({action:"split", path, size_mb}). Bo‘laklar yig‘indisi asl hajmga teng bo‘lmasa ok:false — “bo‘ldi” DEMA. Qayta yig‘ish: action:"join".'],
  rename_spaces: ['file_tools', 'Nomlardagi belgini almashtirish: file_tools({action:"rename_pattern", path, from:" ", to:"-"}). Bir qismi o‘zgarmasa “hammasini qildim” DEMA — vosita sanab beradi.'],
  folder_size: ['file_tools', 'Papka hajmi: file_tools({action:"folder_size", path}). Katta papkalarni topish uchun `disk_usage`. Hajmni TO‘QIMA.'],
  file_owner: ['file_tools', 'Fayl egasi va ruxsatlari: file_tools({action:"owner", path}). Egasini TO‘QIMA — vosita `stat` dan oladi.'],
  who_holds_file: ['file_holder', 'Faylni ushlab turgan dastur: file_holder({path}) — `lsof`. Bo‘sh natija = hech kim ushlamagan (xato emas). Dasturni O‘ZIM yopmayman, avval aytaman.'],
  restore_deleted: ['trash_restore', 'Savatdan qaytarish: trash_restore({name}). Nomi aytilmasa yoki bir nechta mos kelsa SO‘RAYDI — taxmin bilan qaytarmaydi; Finder javob bermasa “qaytardim” DEMA.'],
  run_tests: ['run_shell', 'Testlar: run_shell bilan loyihadagi haqiqiy buyruqni yurgiz (package.json “test” yoki `node test/...`). Natijani TO‘QIMA — chiqishni o‘qi; yiqilsa yiqilgan deb ayt.'],
  explain_error: ['', 'Xatoni tushuntirish: xato matnini O‘QI (jurnal, terminal, `read_selection`) va sababini 2–3 jumlada ayt. Xato matnini KO‘RMASDAN sabab to‘qima — avval so‘ra yoki o‘qi.'],
  explain_code2: ['', 'Kodni izohlash: faylni `read_text_file` bilan O‘QI, keyin qisqa izohla. Kodni ko‘rmasdan izoh TO‘QIMA. Kodni O‘ZGARTIRMA — so‘ralmagan.'],
  free_port: ['port_who', 'Portni bo‘shatish: avval port_who({port}) bilan JARAYONNI top, PID va dastur nomini AYT, keyin egasi roziligi bilan `run_shell` orqali to‘xtat. O‘ZBOSHIMCHALIK bilan o‘ldirma.'],
  normalize_audio: ['', 'Ovoz balandligini tenglashtirish: KOD BILAN QILIB BO‘LMAYDI (ffmpeg yo‘q, afconvert normalizatsiya bermaydi). Halol ayt va Premiere’dagi Audio Gain → Normalize yo‘lini ko‘rsat. “Tengladim” DEMA.'],
  denoise_audio: ['', 'Shovqinni tozalash: KOD BILAN QILIB BO‘LMAYDI. Premiere’da Effects → Denoise / Adobe Enhance Speech bor — shuni ko‘rsat, “tozaladim” DEMA.'],
  beat_cut: ['', 'Ritmga kesish: avtomatik beat-detect YO‘Q. Halol ayt; `media_info` bilan davomiylikni olib qo‘lda nuqtalarni taklif qil, `premiere_cut` bilan AYTILGAN nuqtalarda kes.'],
  av_sync: ['', 'Ovoz va video mos emas: kod bilan avtomatik moslashtirib bo‘lmaydi. `media_info` bilan ikkisining davomiyligi va kadr tezligini o‘qib FARQNI ayt, keyin Premiere’da surishni ko‘rsat.'],
  find_best_moment: ['', 'Eng yaxshi lahza: ilovada video MAZMUNINI tahlil qiladigan vosita yo‘q. Halol ayt; `media_convert` bilan kadrlar olib ko‘rishni yoki montaj-copilot skilini taklif qil.'],
  likes_count: ['open_web_service', 'Layk soni: hisob ma’lumotiga ilova KIRMAYDI. Sahifani ochib (open_web_service: instagram) sonini sahifadan O‘QI (read_web_page). Raqam TO‘QIMA.'],
  check_profile: ['open_web_service', 'Profil: sahifani ochib KO‘RSAT. Baho berishni so‘rasa — sahifani o‘qib ayt, statistikani TO‘QIMA.'],
  followers_growth: ['open_web_service', 'Obunachilar: ilovada tarix yo‘q, shuning uchun “o‘sdi/kamaydi” deb AYTIB BO‘LMAYDI. Hozirgi sonni sahifadan o‘qi va shu holicha ayt.'],
  clean_hashtags: ['', 'Hashtaglarni tozalash: matndan ortiqchasini O‘ZING olib tashla va natijani KO‘RSAT. Taqiqlangan teglar ro‘yxatini TO‘QIMA — bilmasang bilmayman de.'],
  time_there: ['world_time', 'Boshqa shaharda vaqt: world_time({place}). Shahar tanilmasa vaqtni TO‘QIMA — ok:false qaytadi.'],
  family_calendar: ['calendar_add', 'Oilaviy kalendar: YANGI kalendar yaratishni kod bilan qilib bo‘lmaydi — Kalendar ilovasida qo‘lda yaratiladi. Tadbir qo‘shishni calendar_add qiladi. “Yaratdim” DEMA.'],
  shared_list: ['note_add', 'Umumiy ro‘yxat: note_add bilan eslatma yarat. ULASHISHNI kod bilan qilib bo‘lmaydi (Notes/Reminders ulashish qo‘lda) — shuni ayt, “ulashdim” DEMA.'],
  gift_idea: ['', 'Sovg‘a g‘oyasi: 3 ta aniq variant ayt (narx oralig‘i bilan). Internetdan narx olsa `web_search`; narxni XOTIRADAN aytma.'],
  split_chores: ['', 'Uy ishlarini bo‘lish: oila a’zolarini XOTIRADAN ol (memory_find); bilmasang SO‘RA, odam ismini TO‘QIMA. Qisqa jadval ayt.'],
  guest_plan: ['', 'Mehmon kutish rejasi: qisqa ro‘yxat (ovqat, xarid, vaqt) ayt va eslatma/kalendarga yozishni TAKLIF qil. O‘zboshimchalik bilan buyurtma BERMA.'],
  categorize_spend: ['', 'Chiqimlarni turkumlash: ilovada bank ma’lumoti YO‘Q. Egasi raqamlarni bersa turkumla; bo‘lmasa SO‘RA. Summani TO‘QIMA.'],
  month_spend_compare: ['', 'Oyma-oy solishtirish: tarix ma’lumoti YO‘Q — raqamlarni egasi beradi. “O‘sdi/kamaydi” deb TO‘QIMA, ma’lumot so‘ra.'],
  make_budget: ['', 'Byudjet: daromad va asosiy chiqimlarni SO‘RA, keyin oddiy taqsimot ayt (masalan 50/30/20). Raqamni O‘ZINGDAN O‘YLAB chiqarma.'],
  saving_plan: ['', 'Tejash rejasi: maqsad summasi va muddatni SO‘RA, keyin oyiga qancha kerakligini HISOBLA. Taxminiy daromad TO‘QIMA.'],
  remove_languages: ['open_settings_pane', 'Ortiqcha tillar: KOD BILAN O‘CHIRIB BO‘LMAYDI. tidy_scan o‘rnatilgan tillarni KO‘RSATADI, open_settings_pane({pane:"language"}) bo‘limni ochadi. “O‘chirdim” DEMA.'],
  clean_downloads: ['tidy_scan', 'Eski yuklanmalar: avval tidy_scan({days}) bilan RO‘YXATNI ko‘rsat, keyin egasi roziligi bilan `trash_file` qiladi (SAVATGA). O‘zi O‘CHIRMAYDI.'],
  // --- 1.25.0: EGASINING KLONLANGAN OVOZI (ElevenLabs) ---
  my_voice_speak: ['my_voice_say', 'O‘Z OVOZIDA gapirish: my_voice_say({text}) — ElevenLabs’dagi klonlangan ovoz. Karnaydan chiqqani mikrofon bilan tekshiriladi. Kalit/ovoz sozlanmagan yoki oylik limit tugagan bo‘lsa ok:false — “ovozingizda aytdim” DEMA, Mac ovozini (`say_text`) taklif qil.'],
  my_voice_record: ['my_voice_file', 'O‘Z OVOZIDA FAYL: my_voice_file({text, out}) — mp3 yozadi (voiceover, Reels ovozi). Fayl diskdan qayta o‘qiladi; yo‘q bo‘lsa “yozdim” DEYILMAYDI.'],
  my_voice_limit: ['my_voice_status', 'Klon ovoz limiti: my_voice_status({}) — qancha belgi qolgani va qachon tiklanishi. Ma’lumot kelmasa RAQAM TO‘QIMA.'],
  my_voice_setup: ['', 'Ovozni klonlash: ilova ovoz KLONLAMAYDI — bu ElevenLabs saytida qilinadi. Kalit va klonlangan ovozni Sozlamalar › Ovoz › “Mening ovozim” ga kiritishni ayt; “klonladim” DEMA.'],
  did_twice: ['', 'Ikki marta qilish shikoyati: AVVAL holatni TEKSHIR (xabar/fayl/tadbir rostdan ikki marta ketdimi) — takrorini qaytarib bo‘lsa qaytar, bo‘lmasa ochiq ayt. Yana TAKRORLAMA va uzr so‘rab ketma: bitta jumlada nima bo‘lganini ayt.'],
  duplicate_apps: ['tidy_scan', 'Takroriy dasturlar: tidy_scan `apps.duplicates` beradi. Topilmasa “takror yo‘q” deb AYT — bu ham natija. O‘zi O‘CHIRMAYDI.'],
  review_permissions: ['check_permissions', 'Ruxsatlarni ko‘rib chiqish: check_permissions ILOVANING ruxsatlarini beradi. BOSHQA dasturlarning ruxsatini kod bilan o‘qib bo‘lmaydi — Maxfiylik bo‘limini ochib ko‘rsat.'],
  memory_hogs: ['tidy_scan', 'Xotirani kim yeyapti: tidy_scan `memory_top` yoki `top_processes`. “Xotirani tozalash” KERAK EMAS — macOS bo‘sh RAM’ni o‘zi boshqaradi; shuni ayt.'],
  auto_clean: ['', 'Avtomatik tozalash: ilovada jadval bo‘yicha o‘zi o‘chiradigan vosita ATAYLAB YO‘Q (xato fayl o‘chsa qaytarib bo‘lmaydi). macOS’ning o‘z “Storage → Optimize” bo‘limini ko‘rsat va tidy_scan bilan hisobot berishni taklif qil.'],
  notif_off: ['notify_manage', 'Bildirishnomalarni o‘chirish: notify_manage({action:"off"}) bo‘limni ochadi. KOD BILAN O‘CHIRIB BO‘LMAYDI. Jim rejim uchun system_toggle({what:"dnd"}). “O‘chirdim” DEMA.'],
  notif_important: ['notify_manage', '“Faqat muhimini ko‘rsat”: filtrni kod bilan qo‘yib bo‘lmaydi — notify_manage bo‘limni ochadi, u yerda har dastur alohida sozlanadi. Pochta uchun mail_search.'],
  notif_unread: ['notify_manage', 'O‘qilmagan bildirishnomalar: SANAB BO‘LMAYDI (macOS bazasi Full Disk Access talab qiladi — o‘lchandi). RAQAM TO‘QIMA. Pochta uchun mail_search, xabarlar uchun messages_search.'],
  notif_no_screen: ['notify_manage', '“Ekranda chiqmasin”: banner ko‘rinishini kod bilan o‘zgartirib bo‘lmaydi. Bo‘lim ochiladi; vaqtincha yashirish uchun jim rejim (system_toggle dnd).'],
  notif_mark_read: ['notify_manage', '“Hammasini o‘qilgan qil”: kod bilan qilib bo‘lmaydi — macOS API bermaydi. Halol ayt. Pochtadagi xatlar uchun mail_action bor.'],
  notif_repeat: ['notify_manage', 'Takroriy ogohlantirish: takrorlanishni kod bilan to‘xtatib bo‘lmaydi — bo‘lim ochiladi (dasturni tanlab “Repeat alerts” o‘chiriladi).'],
  say_otherwise: ['', '“Boshqa so‘z bilan ayt”: oldingi javobni BOSHQA iboralar bilan, qisqaroq takrorla. YANGI ish qilma, yangi fakt qo‘shma.'],
  write_it_down: ['', '“Yozib ber”: javobni OVOZDA emas, EKRANDA to‘liq yoz. Faylga yozish so‘ralmagan bo‘lsa fayl YARATMA.'],
  voice_robotic: ['', '“Ovozing sun’iy”: ovoz manbasini aytib ber (Sozlamalar → Ovoz: Sardor/Madina yoki Mac ovozi) va almashtirishni TAKLIF qil. Bahslashma, uzun uzr so‘rama.'],
  too_talkative: ['', '“Juda ko‘p gapiryapsan”: darhol qisqa javobga o‘t (1 jumla). Uzr so‘rab tushuntirma — shunchaki qisqa gapir.'],
  not_understood: ['', '“Meni tushunmadingiz”: TAXMIN QILMA — bitta aniq savol ber (nima, qayerda, qaysi fayl). Oldingi ishni QAYTA bajarma.'],
  wrong_app_opened: ['', 'Noto‘g‘ri dastur ochildi: avval NIMA ochilganini tekshir (whats_open), keraksizini yop (quit_app), keyin TO‘G‘RISINI och. Qaysi dastur kerakligini bilmasang SO‘RA.'],
  not_what_asked: ['', '“Bu men so‘ragan narsa emas”: ishni DAVOM ETTIRMA. Nimani xohlaganini bitta savolda aniqlashtir va qilinganini QAYTARISH kerakmi deb so‘ra.'],
  slow_reply: ['', '“Javobing kech keldi”: sababini qisqa ayt (navbat, internet, model) va keyingi javobni qisqartir. Uzun uzr so‘rama; `queue_status` bilan navbatni ko‘rsat.'],
  screen_frozen: ['force_quit_app', 'Ekran qotib qolgan: avval qaysi dastur javob bermayotganini aniqla (top_processes), keyin force_quit_app. Butun Mac uchun power_action — LEKIN saqlanmagan ish yo‘qolishini AYT.'],
  word_meaning: ['', 'So‘z ma’nosi: BILSANG qisqa javob ber; ishonchsiz bo‘lsang `web_search`. Ma’noni TO‘QIMA.'],
  how_in_english: ['', 'Tarjima: qisqa va bitta variant ber (kerak bo‘lsa 2). Talaffuzni eshittirish uchun `say_text`.'],
  pronounce_it: ['say_text', 'Talaffuz: say_text({text, voice}) bilan kompyuter OVOZDA aytadi. Rostdan chiqqanini tekshirish uchun keyin `sound_check`. Harflar bilan “shunday o‘qiladi” deb YOZIB qo‘yish yetarli emas — ESHITTIR.'],
  explain_example: ['', 'Misol bilan tushuntirish: BITTA aniq misol ber, keyin bir jumlalik xulosa. Uzun ro‘yxat o‘qima.'],
  short_lesson: ['', 'Qisqa dars: 3 bandli mini-dars ayt (ta’rif, misol, mashq). Uzun ma’ruza O‘QIMA, so‘ramasa davom etma.'],
  quiz_me: ['', 'Sinov savoli: BITTA savol ber va javobni kut. Hammasini bir yo‘la o‘qib yuborma; javobdan keyin to‘g‘ri/xato deb ayt.'],
  my_mistakes: ['', 'Xatolar: FAQAT shu suhbatda ko‘rganlaringni ayt. Xotirada yo‘q bo‘lsa “saqlanmaydi” deb ayt, xato TO‘QIMA.'],
  word_of_day: ['', 'Kunning so‘zi: BITTA so‘z, ma’nosi va bitta misol gap. Har kun takrorlanmasligi uchun xotiraga yoz (remember_phrase).'],
  daily_drill: ['', 'Kundalik mashq: BITTA mashq ber. Har kun eslatish kerak bo‘lsa reminder_add bilan takrorlanuvchi eslatma TAKLIF qil.'],
  check_learned: ['', 'O‘rganganini tekshirish: xotiradan (memory_find) oldin o‘rgangan so‘z/ishni ol va 2–3 savol ber. Xotirada yo‘q bo‘lsa shuni ayt, savol TO‘QIMA.'],
  scan_paper: ['', 'Skanerlash: Mac’da skaner YO‘Q bo‘lsa qilib bo‘lmaydi. iPhone’dagi Continuity Camera yoki Notes → Scan Documents yo‘lini ko‘rsat. Rasm bo‘lsa `ocr_image` bilan matn ol. “Skanerladim” DEMA.'],
  signature_place: ['', 'Imzo joyi: PDF’dagi imzo maydonini kod bilan TOPIB BO‘LMAYDI. pdf_action({action:"text"}) bilan matnni o‘qib “imzo/signature” so‘zini izla va sahifasini ayt; imzo CHEKISHNI Preview Markup qiladi.'],
  straighten_page: ['image_action', 'Sahifani to‘g‘rilash: image_action({action:"rotate", degrees}) FAQAT 90/180/270 buradi. Qiyshiq skanni bir necha daraja to‘g‘rilash (deskew) QILIB BO‘LMAYDI — shuni ayt.'],
  bw_document: ['image_action', 'Qora-oq: image_action({action:"convert"}) format o‘zgartiradi, LEKIN rangni qora-oqqa aylantirish `sips` bilan qilinadi — agar vosita bermasa halol ayt. Preview → Adjust Color yo‘lini ko‘rsat.'],
  extract_table: ['', 'Jadvalni ajratib olish: PDF/rasmdagi jadval TUZILMASINI kod bilan olib bo‘lmaydi. pdf_action text yoki ocr_image bilan MATNNI ol va jadval ko‘rinishida O‘ZING yoz — ustunlar adashishi mumkinligini AYT.'],
  fill_form: ['', 'Forma to‘ldirish: PDF forma maydonlarini kod bilan to‘ldirib bo‘lmaydi (PDFKit forma yozmaydi) — halol ayt. VEB formani `fill_web` to‘ldiradi. Ma’lumotni O‘ZIMDAN TO‘QIMAYMAN — so‘rayman.'],
  compare_docs: ['', 'Ikki hujjatni solishtirish: matn fayllari uchun `compare_files` (SHA + diff) bor. PDF/Word uchun avval matnga o‘tkaz (pdf_action text, convert_doc), keyin solishtir. Farqni TO‘QIMA.'],
  handwriting_ocr: ['ocr_image', 'Qo‘lyozmani matnga: ocr_image ishlaydi, LEKIN qo‘lyozmada aniqlik PAST — natijani ko‘rsat va “tekshirib chiqing” deb ayt. Topilmagan so‘zni TO‘QIMA.'],
  similar_thing: ['', '“Shunga o‘xshash narsa qil”: oldingi ishni XOTIRADAN ol (mem.commands) va AYNAN nimani takrorlashni bitta savolda aniqlashtir. Taxmin bilan yangi ish BOSHLAMA.'],
  decide_yourself: ['', '“O‘zingcha hal qil”: eng xavfsiz variantni TANLA va NIMA qilganini ayt. Lekin o‘chirish, yuborish, pul bilan bog‘liq ishni O‘ZBOSHIMCHALIK bilan QILMA — avval bir marta tasdiqlat.'],
  make_comfortable: ['', '“Menga qulay qilib qo‘y”: ANIQ nimani (ovoz, shrift, yorqinlik, bildirishnoma) so‘ra. Hammasini birdan o‘zgartirib tashlama.'],
  what_you_think: ['', '“Nima deb o‘ylaysan”: qisqa va aniq fikr ayt (1–2 jumla). Qarorni egasiga qoldir; ro‘yxat o‘qima.'],
  prepare_all: ['', '“Hammasini tayyorlab qo‘y”: NIMA ekanini aniqlashtir — “hammasi” ko‘p narsani buzishi mumkin. Qilinadigan ishlar ro‘yxatini ayt va tasdiq ol.'],
  next_step: ['', '“Keyingi qadam nima”: HAQIQIY holatdan kelib chiq (navbat, kalendar, oxirgi ish). Bitta keyingi qadamni ayt, uzun reja o‘qima.'],
  do_what_you_know: ['', '“Bilganingni qil”: eng xavfsiz foydali ishni QIL va nima qilganini ayt. Xavfli (o‘chirish, yuborish, to‘lov) ishni O‘ZBOSHIMCHALIK bilan qilma.'],
  need_time: ['', '“Menga vaqt kerak”: ishni TO‘XTAT va kutib tur. Eslatma qo‘yishni taklif qil (reminder_add). Navbatdagi ishni davom ettirma.'],
  dont_forget: ['reminder_add', '“Esimdan chiqmasin”: reminder_add bilan ESLATMA qo‘y. Vaqt aytilmasa SO‘RA — sanani to‘qima. Faqat “esladim” deb qo‘yish YETARLI EMAS.'],
  help_me2: ['', '“Yordam ber”: NIMAGA yordam kerakligini bitta savolda so‘ra. Imkoniyatlar ro‘yxatini UZUN o‘qima — ko‘pi bilan 3 ta misol ayt.'],

  // ===== 1.26.0 — 7-to'lqin: vaqti yo'q odamning qisqa buyruqlari =====
  start_over: ['media_control', "Boshidan: joriy qo'shiq/videoni boshidan qo'y (media_control previous yoki 0 ga qaytar); media yo'q bo'lsa oxirgi ishni qaytadan boshla."],
  not_working: ['', "«Ishlamayapti»: NIMA ishlamayotganini bitta qisqa savolda aniqla yoki oxirgi ishning holatini o'zing tekshir — taxmin bilan tuzatishga urinma."],
  close_all: ['whats_open', "Hammasini yop: whats_open bilan ochiq dasturlarni ko'r, keyin har birini quit_app bilan yop (Finder va AI Suhbatdan tashqari). Saqlanmagan hujjat bo'lsa oldin ayt."],
  speak_it: ['', "Ovozda ayt: javobni QISQA qilib ovozda yetkaz, ekranga uzun matn chiqarma — egasi hozir o'qiy olmaydi."],
  watch_messages: ['', "Muhim xabar kuzatuvi: ilova fonda xabarlarni DOIMIY kuzata olmaydi — buni halol ayt va hozirgi o'qilmaganlarni mail_search/messages_search bilan bir marta tekshirib ber."],
  no_explain: ['', "Faqat natija: javobni 1 jumlaga qisqart, jarayonni aytma, ortiqcha savol berma, nasihat o'qima."],
  full_autonomy: ['', "O'zing hal qil: so'ramasdan eng maqbul variantni tanlab bajar; faqat xavfli ishda (o'chirish/yuborish/pul) bir marta tasdiqla."],
  continue_work: ['', "Davomini qil: oxirgi chala qolgan ishni top (navbat, oxirgi buyruqlar) va TUGAT — yangi ish boshlama, boshidan takrorlama."],
  unfinished_list: ['queue_status', "Chala ishlar: queue_status bilan navbatdagi/tugamagan ishlarni ayt; bo'sh bo'lsa «chala ish yo'q» de — to'qima."],
  night_work: ['system_toggle', "Tunda ishlash: system_toggle({what:'caffeinate', on:true}) — Mac uxlamasin; FAQAT aytilgan ishni qil, o'zingdan ish to'qima; natijani ertalab ayt."],
  quiet_please: ['set_volume', "Jim bo'l: ovoz balandligini pasaytir (set_volume 15–25), javobni qisqa ber; «bola uxlayapti», «telefondaman» — gapirma yoki juda past gapir."],
  busy_now: ['', "Egasi band (darsда, ovqatda): ishni keyinga qoldir, qayta-qayta so'rama; «keyin» desa reminder_add taklif qil."],
  good_night: ['', "Yaxshi tun: bitta jumlada xayrlash; chala ish bo'lsa bitta jumlada ayt; o'zingdan yangi ish boshlama."],
  cold_complaint: ['', "Shikoyat (sovuq, holsizlik): bu Mac ishi emas — qisqa, samimiy javob ber; nasihat o'qima, so'ralmagan ish qilma."],
  ready_by: ['reminder_add', "Muddatga tayyor bo'lsin: ishni hozir boshlash mumkin bo'lsa boshla; bo'lmasa reminder_add bilan o'sha vaqtdan OLDINGA eslatma qo'y; ilova yopiq bo'lsa o'zi ishga tusha olmasligini halol ayt."],
  mark_note: ['reminder_add', "Belgila: aytilgan narsani reminder_add bilan eslatma qilib yoz («muhim» bo'lsa nomiga MUHIM qo'sh); natijani tekshirmay «belgiladim» DEMA."],
  work_setup: ['open_app', "Ishga tayyorla: egasining odatiy ish dasturlarini och (xotira/oxirgi buyruqlardan top); bilmasang bitta savolda so'ra — taxmin bilan o'nta dastur ochma."],
  work_hours: ['screen_time', "Bugun qancha ishladim: screen_time bilan bugungi dastur-vaqtlarni ayt; ma'lumot o'qilmasa (Full Disk Access) halol ayt, raqam to'qima."],
  plan_tomorrow: ['calendar_events', "Ertangi reja: calendar_events({days:2}) dan ertangi tadbirlar + reminders_list dan ertaga muddati kelganlarni ayt."],
  important_tasks: ['reminders_list', "Muhim ishlar: reminders_list dan muddati yaqin eslatmalarni ayt; navbatda ish bo'lsa uni ham qo'sh; ro'yxat bo'sh bo'lsa shuni de."],
  last_msg_from: ['messages_search', "Oxirgi xabar kimdan: messages_search bilan eng so'nggi xabarni top — kimdan, qachon, qisqa mazmuni; baza o'qilmasa «ruxsat yo'q» de, «xabar yo'q» DEMA."],
  unread_all: ['mail_search', "O'qilmagan nima bor: mail_search (o'qilmagan) + messages_search bilan sanab ber; son aniqlanmasa raqam to'qima."],
  uptime_q: ['system_status', "Qachondan yoniq: system_status dagi uptime'ni ayt; «necha soat uxladim» savoliga uptime odam uyqusi EMASligini halol ayt."],
  screen_off: ['power_action', "Ekranni o'chir: power_action({action:'screen_off'}) — Mac ishlashda davom etadi, shuni ayt."],
  reply_msg: ['message_send', "Javobini yozib yubor: oxirgi kelgan xabarga aytilgan matn bilan javob qaytar (message_send / tegishli messenjer); kimga ketayotganini javobda ayt."],

  // ===== 1.27.0 (8-to'lqin): oyna va varaq =====
  window_to_space: ['spaces_action', "Oynani boshqa ish stoliga: macOS'da buni to'g'ridan-to'g'ri qiladigan buyruq yo'q — spaces_action bilan stolga o'tib window_control sinab ko'r; bo'lmasa Mission Control'da qo'lda surish kerakligini halol ayt, «ko'chirdim» DEMA."],
  swap_windows: ['arrange_windows', "Oynalarni almashtir: arrange_windows({apps:[...], layout:'split'}) bilan ikkalasini teskari tartibda qayta joyla; yiqilgani failed ro'yxatida qaytadi."],
  stop_loading: ['press_keys', "Sahifa yuklanishini to'xtat: press_keys({keys:'Escape', app: brauzer}) — Chrome/Safari'da Esc yuklashni to'xtatadi; keyin holatni ayt."],
  tabs_split: ['menu_click', "Varaqlarni ikki oynaga bo'lish: Chrome'da Tab menyusi > Move Tab to New Window (avval menu_list bilan aniq nomini ko'r), keyin arrange_windows split; menyu topilmasa halol ayt."],
  // sichqoncha va bosish
  double_click: ['click', "Ikki marta bosish: click({app, ...}) ni ikki marta ketma-ket chaqir yoki double parametri bo'lsa ishlat; qayerga bosish noaniq bo'lsa AVVAL see_screen bilan ko'r."],
  open_nth: ['click_web', "Ro'yxatdan N-chisini ochish: read_web_page bilan ro'yxatni o'qi, N-chi havolaning NOMINI top, click_web({text}) bilan bos; natijani tekshirmay «ochdim» DEMA."],
  // matn amallari
  delete_last: ['press_keys', "Yozilganni o'chirish: so'z uchun Option+Delete, qator uchun Cmd+Delete, hammasi uchun Cmd+A keyin Delete (press_keys, app bilan); nimani o'chirganingni ayt.", 'tasdiq'],
  new_line: ['press_keys', "Yangi qator: press_keys({keys:'Return', app}); chat maydonida Shift+Return (yalang Return xabarni yuborib yuboradi) — qaysi dastur ekaniga qarab tanla."],
  goto_text_end: ['press_keys', "Matn oxiriga: Cmd+Down (boshiga Cmd+Up) — press_keys({app}) bilan."],
  insert_date: ['type_text', "Sanani yozish: bugungi sanani tizim sanasidan olib type_text bilan yoz; sanani TO'QIMA."],
  caps_write: ['type_text', "Katta harf bilan yozish: matnni KATTA HARFLARGA o'girib type_text bilan yoz."],
  // dok, menyu, tizim elementlari
  press_escape: ['press_keys', "Escape bosish: press_keys({keys:'Escape', app}) — qaysi oynaga ketayotganini bil."],
  spotlight_open: ['press_keys', "Spotlight: press_keys({keys:'Cmd+Space'}) — ochilganini tekshirmay «ochdim» dema."],
  launchpad_open: ['open_app', "Launchpad: open_app({name:'Launchpad'}); ochilmasa press_keys bilan F4."],
  panel_open: ['click', "Bildirishnoma/Boshqaruv markazi: menyu panelining o'ng chetidagi belgini click bilan bos (soat — bildirishnomalar, kalit-tugma belgisi — boshqaruv markazi); topolmasang see_screen bilan avval ko'r."],
  apple_menu: ['menu_click', "Apple menyusi: menu_click bilan birinchi (Apple) menyuni och; aniq band nomini menu_list bilan ko'r."],
  context_menu: ['click', "Kontekst menyusi: o'ng tugma bosish — click({app, right:true} yoki tegishli parametr); qayerga bosish noaniq bo'lsa avval see_screen."],
  sidebar_toggle: ['press_keys', "Yon/asboblar paneli: dasturning View menyusidan (menu_list bilan AVVAL ko'r, taxmin qilma) yoki ma'lum qisqartma bilan; natijani see_screen bilan tekshir."],
  about_app: ['menu_click', "Dastur haqida: dastur nomli birinchi menyuda «About ...» bandi — menu_list bilan aniq nomini ko'rib menu_click bilan bos."],
  menubar_click: ['click', "Menyu panelidagi (tray) belgi: System Events orqali menu bar belgisini click bilan bos; qaysi belgi ekani noaniq bo'lsa see_screen bilan ko'rsat."],
  // bosqichli boshqaruv
  step_by_step: ['', "Qadamma-qadam: ishni bo'lib bajar, HAR muhim qadamni say_progress bilan ayt; hammasini jim qilib tashlama."],
  one_step: ['', "Bitta qadam: FAQAT aytilgan qadamni qil va TO'XTA — keyingisini tasdiqsiz boshlama; «davom et» deguncha kut."],
  plan_only: ['', "Faqat reja: nimalar qilmoqchiligingni qisqa ayt, HECH NARSANI BAJARMA — egasi tasdiqlagandan keyin boshlaysan."],
  which_step: ['queue_status', "Qaysi qadamdasan: hozirgi ish, bajarilgan va qolgan qadamlarni qisqa ayt; taxminiy son aytsang «taxminan» de."],
  redo_step: ['', "Qaytadan qil: oxirgi qadamni (yoki ishni) BOSHIDAN to'g'ri bajar; avval nima xato bo'lganini bir og'iz ayt va bu safar natijani TEKSHIR."],
  timeout_stop: ['', "Vaqt chegarasi: ishni boshla, aytilgan vaqtda tugamasa TO'XTAT va holatni ayt — «tugatdim» dema."],
  still_working: ['queue_status', "Ishlayapsanmi: hozir nima qilayotganingni va qancha qolganini BIR jumlada ayt; qotib qolgan bo'lsang halol ayt, foizni bilmasang to'qima."],
  why_slow: ['', "Nega sekin: hozirgi qadam nima ekanini va nimani kutayotganingni (tarmoq, model, dastur javobi) bir jumlada ayt; bahona cho'zma."],
  careful_mode: ['', "Aniqlik birinchi: shoshma, har qadamdan keyin natijani TEKSHIR (read_page/see_screen), tekshirmay «bo'ldi» DEMA; xato chiqsa to'xtab ayt."],
  // aniqlik shikoyatlari
  wrong_target: ['', "Noto'g'ri bajarilgan: TO'XTA, nima ochganingni/yozganingni ayt, ortiqcha ochilganini yop, keyin aytilganni QAYTADAN to'g'ri qil — bu safar nishonni tekshirib."],
  what_did_you_do: ['', "Nima qilding: oxirgi bajargan qadamlaringni aniq sanab ber (qaysi dastur, qaysi oyna, nima yozilgan) — taxmin emas, qilganing."],
  verify_first: ['', "Avval tekshir: har da'vodan oldin natijani read_page/see_screen bilan TEKSHIR; qilmagan ishni «qildim» deyish TAQIQ; yozishdan oldin qaysi oynada ekaningni aniqla."],
  // ovoz shikoyatlari
  reply_cut: ['', "Javob kesildi: oxirgi javobni TO'LIQ qaytadan ayt (qisqartirmasdan); yana kesilsa yozma ko'rinishda ham chiqar."],
  false_hearing: ['', "O'zidan yozyapti: mikrofon shovqinni gap deb olgan — Sozlamalar > Qurilma > Ovoz sezgirligini «qattiq»qa o'tkazishni taklif qil; uzr so'rab cho'zma."],
  interrupt_rule: ['', "Gapni bo'lmaslik: egasi gapirganda javob to'xtaydi (barge-in bor) va u tugatmaguncha gapirmaysan; shuni bir jumlada tasdiqla."],
  show_text_too: ['', "Yozib ham ko'rsat: javob ekranda to'liq matn bo'lib ham turadi; keyingi javoblarni ham yozma ko'rinishda ber."],
  text_only: ['', "Ovozsiz rejim: javobni gapirma, faqat yozib ko'rsat — egasi qayta ovoz so'ramaguncha shu tartibda."],
  page_loaded: ['read_web_page', "Sahifa yuklandimi: read_web_page/current_url bilan sahifa ochilganini TEKSHIRIB ayt; «yuklandi» deyishdan oldin sarlavha yoki matndan dalil keltir."],

  // ===== 1.28.0 (9-to'lqin): kundalik hayot =====
  ask_web: ['web_search', "Internetdan javob: web_search bilan qidir, MANBA bilan javob ber; natija bo'lmasa «topilmadi» de, o'zingdan to'qima."],
  days_until: ['', "Necha kun qoldi: sanani tizim sanasidan olib O'ZING hisobla (kun farqini), hisobni qisqa ayt; diniy sana (ramazon, hayit) yiliga qarab o'zgaradi — aniq bilmasang web_search bilan tekshir."],
  site_safe: ['web_search', "Sayt xavfsizmi: domen haqida web_search bilan qidir (nomi + scam/отзывы), https va domen yozilishiga qara; KAFOLAT BERMA — «ko'rsatkichlar shuni deydi» uslubida ayt."],
  virus_check: ['file_info', "Virus tekshiruvi: ilova antivirus EMAS — macOS'ning o'z XProtect'i fonda ishlaydi. file_info bilan fayl turini/manbasini ko'rsat, notanish .dmg/.pkg bo'lsa ochmaslikni maslahat ber; «virus yo'q» deb KAFOLAT BERMA."],
  privacy_who: ['open_settings_pane', "Qaysi dastur mikrofon/kamera/joylashuvni ko'radi: tegishli Privacy bo'limini och (microphone/camera/location/advertising) — ro'yxatni EGASI ko'radi; kod bilan ro'yxatni o'qib bo'lmaydi, «falon dastur ishlatyapti» deb TO'QIMA."],
  wifi_devices: ['net_info', "Wi-Fi'dagi qurilmalar: Mac tarmoqdagi boshqa qurilmalarni ishonchli ko'rolmaydi — net_info bilan o'z ulanishini ko'rsat va router admin sahifasini taklif qil; «notanish qurilma yo'q» deb KAFOLAT BERMA."],
  app_trust: ['run_shell', "Dastur ishonchlimi: spctl -a -vv va codesign -dv bilan imzo/notarizatsiyani tekshir (faqat O'QISH); natijani o'zbekcha tushuntir, imzosiz bo'lsa ehtiyot bo'lishni ayt."],
  last_logins: ['run_shell', "Oxirgi kirishlar: `last` buyrug'i bilan kirish tarixini o'qi (faqat o'qish) va sanalari bilan ayt."],
  lock_later: ['lock_screen', "Keyinroq qulflash: aytilgan vaqtni kutib (wait yoki timer) keyin lock_screen; darhol qulflama — egasi hali ishlayapti."],
  grammar_check: ['', "Grammatika: gapni tekshirib xatosini ko'rsat va to'g'ri shaklini ber; uslub haqida so'ralmagan nasihat o'qima."],
  synonym: ['', "Sinonim: so'ralgan so'zga 3-5 ta sinonim ber, har biriga qisqa farq izohi; uzun dars o'qima."],
  translate_doc: ['read_text_file', "Hujjatni tarjima qilish: read_text_file bilan o'qi, tarjimani ayt yoki so'ralsa write_text_file bilan yangi faylga yoz; fayl ikkilik (PDF/docx) bo'lsa convert_doc bilan avval matnga o'gir."],
  dictate: ['type_text', "Diktovka: egasi aytganini AYNAN yoz (type_text, app bilan) — o'zingdan tahrir qilma, tugagach nima yozilganini qisqa tasdiqla."],
  compose_text: ['', "Matn tuzish: so'ralgan matnni (e'lon, ariza, post, bio, slogan, reja) o'zbekcha, qisqa va maqsadga mos yozib ber; so'ralsa write_text_file yoki type_text bilan joyiga qo'y; shaxsiy ma'lumotni to'qima — bilmaganingni so'ra."],
  send_to_phone: ['message_send', "Telefonga yuborish: havolani/matnni egasining O'Z raqamiga iMessage bilan yubor (kontaktdan 'o'zim'/egasining kartasini top); raqam topilmasa so'ra, TO'QIMA."],
  bt_connect: ['open_settings_pane', "Quloqchin/qurilma ulash: Bluetooth bo'limini och — ulanishni kod kafolatlay olmaydi; qurilma ro'yxatda ko'rinmasa juftlash rejimini eslatib ber."],
  old_downloads: ['find_by_size', "Eski yuklanmalar: find_by_size bilan eski fayllar RO'YXATINI ko'rsat, egasi tasdiqlagach trash_file bilan SAVATGA tashla (butunlay o'chirma).", 'tasdiq'],
  sort_files: ['list_folder', "Sana bo'yicha saralash: list_folder natijasini sana bo'yicha tartiblab ko'rsat; Finder ko'rinishini kod o'zgartirmaydi — shuni halol ayt."],
  queue_add: ['', "Navbatga olish: ishni navbatga ol va HOZIR boshlama; nima navbatda turganini bir jumlada tasdiqla."],
  do_in_order: ['', "Ketma-ket: ikkala ishni aytilgan TARTIBDA qil — birinchisi tugamaguncha ikkinchisini boshlama; har biri tugaganda qisqa ayt."],
  ready_when_back: ['', "Qaytguncha tayyor bo'lsin: ishni hozir boshla va oxirigacha olib bor; egasi qaytganda natijani qisqa hisobot qilib ayt."],
  queue_clear: ['queue_cancel', "Navbatni tozalash: queue_cancel({all:true} yoki hammasini) — nechta ish bekor bo'lganini ayt.", 'tasdiq'],
  prioritize: ['', "Birinchi o'ringa: aytilgan ishni navbatning boshiga ol va hozirgisidan keyin DARHOL shuni qil; tartib o'zgarganini bir jumlada tasdiqla."],
  small_talk2: ['', "Samimiy qisqa javob: bitta-ikki jumla, iliq va tabiiy; imkoniyatlar ro'yxatini o'qima, nasihat qilma."],
  remember_me: ['memory_find', "Meni eslaysanmi: memory_find bilan egasi haqida saqlanganini qisqa ayt (ism, muhim faktlar); xotirada yo'q narsani TO'QIMA."],
  pp_open_project: ['open_app', "Premiere + loyiha: Premiere Pro'ni och, keyin File > Open Recent (menu_list bilan AVVAL ko'r) orqali oxirgi loyihani och; qaysi loyiha ochilganini ayt."],
  cuts_show: ['adobe_do', "Kesilgan joylar: adobe_do/inspect bilan timeline'dagi kliplarni o'qib kesish nuqtalarini sanab ber; panel ulanmagan bo'lsa halol ayt."],
  video_compress: ['media_convert', "Videoni kichraytirish: media_convert bilan pastroq preset'ga o'tkaz (masalan 1280x720), natija hajmini aytib ber; sifat pasayishini ochiq ayt."],
  // 1.29.0 — ovoz tahlili va yangi vositalar
  hearing_report: ['app_status', "Eshitish hisoboti: app_status({what:'hearing'}) — mikrofon o'lchovlari va tashxis. O'lchov bo'lmasa (ok:false) sabab aytiladi, TAXMIN QILMA."],
  tool_fails_q: ['app_status', "Ijro hisoboti (1.38.0): app_status({what:'tools'}) — oxirgi 7 kunda qaysi vosita necha marta yiqilgani, HAQIQIY hisob. Raqamni shu javobdan ol, taxmin qilma; hisob bo'sh bo'lsa shuni ayt."],
  audio_info_q: ['audio_info', "Ovoz qurilmalari: audio_info bilan karnay/mikrofon ro'yxati va qaysi biri standart ekanini o'qib ayt; ma'lumot kelmasa to'qima."],
  battery_health_q: ['battery_health', "Batareya salomatligi: battery_health bilan sikl soni, holati va maksimal sig'imni o'qib ayt; batareya topilmasa ochiq ayt."],
  speech_cut_complaint: ['', "Gap kesilyapti shikoyati: uzr bir jumla; app_status({what:'hearing'}) bilan o'lchovni tekshir va sababini ayt (chegara, sezgirlik); «tuzatdim» dema — faqat qilganingni ayt."],
  mic_mode_set: ['', "Mikrofon rejimi: sezgirlikni ilova o'zi Sozlamalar > Qurilma > Ovoz sezgirligi dan oladi — qaysi rejim ('sezgir', 'qattiq') kerakligini tasdiqlab, o'sha bo'limni ko'rsat; sound_check bilan sinab ber. O'zgartirdim dema — sozlamani egasi tanlaydi."],
  stt_complaint: ['', "Noto'g'ri eshitish shikoyati: uzr BIR jumla, cho'zma. app_status({what:'hearing'}) bilan o'lchov; ism noto'g'ri yozilsa to'g'risini so'rab remember_phrase bilan lug'atga yoz; o'zingdan gap to'qima."],
  hear_ability: ['', "Eshitish imkoniyati savoli: halol javob — past/uzoq ovozni kuchaytiradi, lekin juda shovqinli joyda xato bo'lishi mumkin; sezgir rejim va mikrofon sinovini taklif qil; kafolat BERMA."],
  mac_model_q: ['system_status', "Mac modeli/versiyasi: system_status dan macOS versiyasi va qurilma ma'lumotini o'qib ayt; bilmagan maydonni to'qima."],
  usb_devices: ['run_shell', "Ulangan qurilmalar: system_profiler SPUSBDataType (USB) yoki SPDisplaysDataType (monitor) ni -json bilan O'QI va sanab ber — faqat o'qish, hech narsani o'zgartirma; ro'yxat bo'sh bo'lsa shuni ayt."],
  power_usage_q: ['top_processes', "Quvvat sarfi: aniq vattni o'lchab bo'lmaydi — top_processes({by:'cpu'}) bilan eng ko'p ishlatayotgan dasturlarni ayt va battery_health bilan batareya holatini qo'sh; raqam TO'QIMA."],
  tts_complaint: ['', "Talaffuz shikoyati: hozirgi ovoz manbaini ayt (klon/Edge/Gemini/Mac) — o'zbekcha ovoz uchun Gemini kaliti yoki klon ovoz kerakligini tushuntir; Sozlamalar > Ovoz bo'limini ko'rsat; «tuzatdim» dema."],
  reset_app: ['', "Boshidan sozlash: bu xotira va sozlamalarni o'chirishi mumkin — AVVAL nimani tiklash kerakligini aniqlab tasdiq ol; xotirani so'ralmagan holda O'CHIRMA.", 'tasdiq'],
  yt_stats: ['open_web', "Kanal statistikasi: studio.youtube.com ni och, read_web_page bilan ko'rinayotgan raqamlarni o'qib ayt; kirilmagan bo'lsa halol ayt — raqam TO'QIMA."],
  keep_free: ['calendar_events', "Kunni bo'sh qoldirish: ilova kalendarni BLOKLAY olmaydi — calendar_events bilan o'sha kunda nima borligini ko'rsat, tadbir bo'lsa ko'chirishni taklif qil; «bo'sh qoldirdim» DEMA."],
  tab_history_find: ['browser_action', "Tarixdan topish: browser_action({action:'history'}) bilan tarix sahifasini och, read_web_page bilan o'qi; «topdim» faqat ko'rganingda."],
  reopen_tab_q: ['browser_action', "Yopilgan varaqni qaytarish: browser_action({action:'reopen_tab'}) — qaysi varaq qaytganini tabs bilan tekshirib ayt."],
  current_site_q: ['read_web_page', "Hozirgi sayt: read_web_page bilan faol varaq manzili (url) va sarlavhasini o'qib ayt; brauzer yopiq bo'lsa shuni de."],
  page_links: ['browser_action', "Sahifadagi havolalar: browser_action({action:'link_count'}) yoki read_web_page bilan havolalarni chiqar; juda ko'p bo'lsa eng muhimlarini ayt va sonini qo'sh."],
  // 1.30.0 — 11-to'lqin
  msg_react: ['', "Xabarga reaksiya (like/tapback): buni kod bilan qo'yib bo'lmaydi — xabar ustida ekran orqali (see_screen + click) sinab ko'r, bo'lmasa halol ayt; «qo'ydim» faqat ko'rganingda."],
  find_chat: ['messages_search', "Chat/yozishma qidirish: messages_search({query}) bilan top; Telegram/WhatsApp bo'lsa o'sha dasturning O'Z qidiruvida (Cmd+K / qidiruv maydoni) qidir — natijani ko'rib ayt."],
  tg_channel_post: ['open_app', "Kanalga post: Telegramni och, kanalni qidiruvdan top, matnni type_text bilan yoz; YUBORISHDAN oldin tasdiq so'ra (bu ommaga ketadi).", 'tasdiq'],
  mark_read: ['', "O'qilgan qilish: ko'p dasturda bu menyu/kontekst orqali — menu_list bilan AVVAL ko'r, mos bandni bos; topilmasa halol ayt, «qildim» dema."],
  mute_chat: ['', "Chatni jimga qo'yish: chat ustida kontekst menyu (context_menu) yoki dastur menyusidan Mute bandini top va bos; natijani ko'rib tasdiqlab ayt."],
  finder_view: ['press_keys', "Finder ko'rinishi: press_keys({app:'Finder', keys}) — Cmd+1 belgilar, Cmd+2 ro'yxat, Cmd+3 ustunlar, Cmd+4 galereya; qaysi ko'rinishga o'tganingni ayt."],
  sidebar_add: ['', "Yon panelga papka: buni kod bilan ishonchli qilib bo'lmaydi (drag kerak) — papkani ochib File > Add to Sidebar (menu_list bilan AVVAL ko'r) sinab ko'r; bo'lmasa qo'lda surishni ayt, «qo'shdim» faqat ko'rsang."],
  finder_nav: ['press_keys', "Finder'da yurish: press_keys({app:'Finder'}) — orqaga Cmd+[, yuqori papkaga Cmd+ArrowUp; qayerga o'tganingni ayt."],
  text_rework: ['', "Matnni qayta ishlash (qisqartir/uzaytir/formatla/tozala): AVVAL read_selection yoki read_text_file bilan MANBADAN o'qi, qayta ishlangan matnni replace_selection/write_text_file bilan qo'y; xotiradan qayta yozma, natijani qayta o'qib tasdiqlagandan keyin ayt."],
  print_dialog: ['press_keys', "Chop etish oynasi: press_keys({keys:['cmd','p'], app}) — oyna ochilganini see_screen bilan tekshir; chop etishni EGASI bosadi yoki aniq aytsa print_file ishlat."],
  new_doc: ['press_keys', "Yangi hujjat: press_keys({keys:['cmd','n'], app}) — qaysi dasturda ochilganini ayt; dastur aytilmagan bo'lsa so'rama, oldindagi dasturda och."],
  switch_window2: ['window_control', "Oyna almashish: window_control({action:'next'}) yoki press_keys Cmd+` (bir dastur ichida) / Cmd+Tab (dasturlar orasida); qaysi oynaga o'tilganini ayt."],
  kbd_action: ['press_keys', "Klaviatura amali: maydonlar orasida Tab, formani yuborish Return, belgilash Shift+strelka — press_keys({keys, app}); qaysi tugma bosilganini ayt."],
  hotkeys_info: ['', "Tez tugmalar haqida: bilganingni qisqa ayt (skrinshot Shift+Cmd+5, diktovka ikki marta Fn/mikrofon tugmasi, dastur menyusidagi tugmalar menu_list da ko'rinadi); bilmaganingni to'qima — menu_list bilan o'qi."],
  emoji_picker: ['press_keys', "Emoji/maxsus belgilar oynasi: press_keys({keys:['ctrl','cmd','space'], app}) — ochilganini ayt."],
  mail_important: ['mail_search', "Muhim xatlar: mail_search({flagged_only:true}) yoki mavzu bo'yicha saralab ko'rsat; muhimlikni O'ZING hal qilma — belgilangan (flag) va yaqin muddatlilarni ayt."],
  spam_check: ['mail_search', "Spamni ko'rish: mail_search({mailbox:'junk'}) bilan spam qutisini o'qi, muhimga o'xshaganini ayt; o'ZINGDAN «xavfsiz» deb chiqarib yubormaslik — egasi hal qiladi."],
  mail_old_q: ['mail_search', "Eski xatlar: mail_search bilan sanasi bo'yicha eski xatlarni ko'rsat; o'chirish so'ralsa tasdiqdan keyin mail_action bilan arxivla."],
  mail_signature: ['', "Imzo: Mail imzosi Sozlamalarda (Mail > Settings > Signatures) — kod bilan qo'shib bo'lmaydi; xat matnining oxiriga imzo MATNINI yozib qo'yishni taklif qil, «sozladim» dema."],
  retry_rule: ['', "Qayta urinish qoidasi: navbat o'zi 3 martagacha qayta urinadi; to'xtab qolsa sababini ayt va boshqa yo'l bilan urin — jim qolma, «qayta boshladim» faqat rostdan boshlasang."],
  show_errors: ['', "Xatolarni ko'rsatish: ish davomida xato chiqsa YASHIRMA — qaysi qadamda, qanday xato, nima qilganingni ayt; xatoni o'zing hal qilsang ham, bo'lganini ayt."],
  night_schedule: ['', "Kechga rejalashtirish: ilova yopiq bo'lsa o'zi ishga tusha olmaydi — HALOL ayt; reminder_add bilan o'zingga eslatma qo'y va ilova ochiq qolsa navbatga kechki vaqt bilan qo'shishni taklif qil."],
  suspicious_proc: ['top_processes', "Shubhali jarayon: top_processes bilan ro'yxatni ko'rsat, notanish nomlarni ayt — lekin ilova antivirus EMAS, «virus bor/yo'q» deb KAFOLAT berma."],
  logout_sessions: ['', "Boshqa qurilmalardan chiqish: bu har xizmatning O'Z sahifasida (Google/Telegram/iCloud sessiyalari) — qaysi xizmat ekanini so'ra, o'sha sahifani och; «chiqardim» faqat sahifada ko'rsang."],
  private_mode: ['', "Maxfiy rejim: suhbat tarixi va xotiraga yozishni to'xtatish sozlamasi yo'q — HALOL ayt; shu suhbatni Tarix panelidan o'chirish mumkinligini va memory_forget bilan yozuvni o'chirishni taklif qil."],
  dictate_punct: ['type_text', "Diktovka belgilari: «nuqta qo'y», «vergul», «yangi abzats» — mos belgini/Enter'ni type_text yoki press_keys bilan qo'y, matn sifatida yozma («nuqta» so'zini yozib yuborma)."],
  dictate_clean: ['type_text', "Toza diktovka: aytilganni IMLOSINI tuzatib yoz (so'z tartibini va mazmunni o'zgartirmasdan); nimani tuzatganingni so'ralsa ayt."],
  idea_save: ['note_add', "G'oya/ro'yxatga yozish: note_add bilan tegishli eslatmaga qo'sh (yo'q bo'lsa yangi yarat) — yozilganini tasdiqlab ayt; faqat aytib qo'yish yetarli emas."],
  menubar_icons: ['open_settings_pane', "Menyu paneli belgilari: open_settings_pane({pane:'controlcenter'}) — qaysi belgi ko'rinishini EGASI tanlaydi, kod bilan o'zgartirib bo'lmaydi; «chiqardim» DEMA."],
  dock_size: ['run_shell', "Dock o'lchami: `defaults write com.apple.dock tilesize -int <son>` + `killall Dock`, keyin `defaults read` bilan QAYTA O'QIB tekshir; o'zgarmasa halol ayt."],
  lock_delay: ['open_settings_pane', "Qulflash vaqti: open_settings_pane({pane:'lockscreen'}) — xavfsizlik sozlamasi, kod bilan o'zgartirilmaydi; «uzaytirdim» DEMA."],
  trackpad_gesture: ['open_settings_pane', "Trackpad imo-ishoralari: open_settings_pane({pane:'trackpad'}) — imo-ishorani EGASI yoqadi; qaysi bo'limda ekanini ayt."],
  kbd_backlight: ['', "Klaviatura yorug'ligi: ko'p Mac'da bu Control Center yoki F tugmalar orqali — press_keys bilan ishonchli emas; Sozlamalar > Keyboard bo'limini och va qo'lda qadamni ayt, «pasaytirdim» faqat tasdiqlansa."],
  default_apps: ['open_settings_pane', "Standart dastur: brauzer uchun open_settings_pane({pane:'desktop'}) (Desktop & Dock > Default web browser); pochta uchun Mail > Settings > General — kod bilan o'zgartirib bo'lmaydi, yo'lni ko'rsat."],
  scroll_direction: ['open_settings_pane', "G'ildirak yo'nalishi: open_settings_pane({pane:'mouse'}) — Natural scrolling kalitini EGASI bosadi; «o'zgartirdim» DEMA."],
  error_code_q: ['web_search', "Xato kodi ma'nosi: bilsang qisqa ayt, bilmasang web_search bilan qidirib MANBA bilan tushuntir; taxminiy sabab aytsang «taxmin» de."],
  explain_q: ['', "Tushuntirish savoli: 2-4 jumlada sodda o'zbekcha javob ber; aniq bilmasang web_search bilan tekshir; dars o'qima, so'ralganini ayt."],
  apply_all: ['', "Hammasiga qo'llash: oxirgi qilgan amalni QOLGAN elementlarga birma-bir takrorla, har birida natijani tekshir; nechtasiga qilganingni sanab ayt — yarmi bo'lmasa halol ayt."],
  skip_next: ['', "O'tkazib yuborish: joriy elementni qoldirib keyingisiga o't; nimani qoldirganingni bir jumlada ayt."],
  another_variant: ['', "Boshqa variant: oldingi javob/natijadan BOSHQA yo'l yoki variantni ber — avvalgisini takrorlama."],
  make_bigger: ['', "Kattalashtirish (kontekstli): nima haqida ekanini oxirgi ishdan aniqla — oyna bo'lsa window_control, matn/sahifa bo'lsa Cmd+Plus, rasm bo'lsa image_action resize; noaniq bo'lsa BIR savol bilan aniqla."],
  nudge: ['', "Kichik siljitish: oxirgi harakatni (oyna surish, aylantirish, slider) KICHIK qadam bilan o'sha yo'nalishda davom ettir; nima qilganingni qisqa ayt."],
  say_again: ['', "Qaytarish: oxirgi javobingni o'zgartirmasdan qayta ayt (qisqartirmasdan); yozma ham chiqar."],
  explain_slow: ['', "Sekin tushuntirish: oxirgi javobni soddaroq, qadamma-qadam, qisqa jumlalar bilan qayta tushuntir; atamalarni ochib ber."],
  // 1.31.0 — 12-to'lqin
  cal_conflict: ['calendar_events', "To'qnashuvni tekshirish: calendar_events bilan kunning tadbirlarini o'qi va vaqtlari USTMA-UST tushganini O'ZING hisobla; taxmin qilma, to'qnashuv bo'lsa qaysi ikkitasi ekanini ayt."],
  event_note: ['', "Tadbirga izoh/manzil: Calendar'da tadbirni ochib (ekran orqali) izoh yoki joy maydoniga yoz; «qo'shdim» faqat ekranda KO'RSANG — kod bilan to'g'ridan-to'g'ri yozib bo'lmaydi, buni halol ayt."],
  free_day_q: ['calendar_events', "Bo'sh kun/vaqt: calendar_events bilan kelgusi kunlarni o'qib, tadbiri YO'Q yoki kam kunni ayt; «bo'sh» degani faqat kalendar bo'yicha ekanini qo'shib qo'y."],
  day_plan_q: ['calendar_events', "Muayyan kun rejasi: calendar_events({days}) dan o'sha kunning tadbirlarini o'qib ayt; hech narsa bo'lmasa «kalendarda hech narsa yo'q» de, to'qima."],
  cal_new: ['open_app', "Yangi kalendar: Calendar'ni och, File > New Calendar (menu_list bilan AVVAL ko'r), nomini type_text bilan yoz; ro'yxatda ko'rmaguncha «yaratdim» dema."],
  rename_by_date: ['file_manage', "Sana bo'yicha nomlash: fayllarning yaratilgan sanasini o'qib (file_info/mdls) nom ber; O'ZGARTIRISHDAN oldin ro'yxatni ko'rsat, keyin papkani qayta o'qib nechtasi nomlanganini SANAB ayt."],
  play_podcast: ['open_app', "Podkast: Podcasts dasturini och (bo'lmasa web'dan), epizodni chal; qaysi podkast chalinayotganini ayt — o'zingdan nom to'qima."],
  news_today: ['web_search', "Bugungi yangiliklar: web_search bilan qidir (kun.uz/daryo), 3-4 sarlavhani MANBASI bilan ayt; yangilikni TO'QIMA — qidiruv natijasi bo'lmasa shuni ayt."],
  holiday_q: ['web_search', "Bayram sanasi: aniq bilsang ayt, bilmasang web_search bilan tekshir — sanani TO'QIMA; javobda qaysi yil uchun ekanini ayt."],
  sports_scores: ['web_search', "Sport natijalari: web_search bilan qidirib natijani MANBA bilan ayt; eslab qolgan eski hisobni aytma — natija topilmasa halol ayt."],
  find_iphone: ['open_app', "Qurilmani topish: Find My dasturini och va qurilma (iPhone/Watch) joylashuvini EKRANDAN O'QIB ayt; joy nomini to'qima, qurilma ko'rinmasa shuni ayt. Ovoz chalish ham Find My ichida."],
  iphone_backup: ['', "iPhone zaxirasi: telefon kabel/Wi-Fi bilan ulanganda Finder'ning yon panelida chiqadi, zaxira o'sha yerda — ilova buni O'ZI boshlay olmaydi, halol ayt va qadamlarni ko'rsat."],
  continuity_cam: ['', "Telefon kamerasi (Continuity Camera): dastur ichida File/Insert > Import from iPhone menyusi orqali — menu_list bilan AVVAL ko'r, bandni bos; menyuda bo'lmasa halol ayt."],
  daily_auto: ['', "Har kunlik avtomat ish: ilova yopiq bo'lsa o'zi ishga tusha olmaydi — HALOL ayt. Taklif: Shortcuts'da Automation yaratish (yo'lni ko'rsat) yoki ilova ochiq qolsa reminder_add bilan o'zingga eslatma qo'yib o'sha vaqtda bajarish."],
  auto_dark: ['open_settings_pane', "Avtomatik tungi rejim: open_settings_pane({pane:'appearance'}) — «Auto» ni EGASI tanlaydi; «yoqdim» DEMA, bo'lim ochilganini ayt."],
  sched_shutdown: ['open_settings_pane', "Jadval bo'yicha o'chish: `pmset repeat` root talab qiladi — kod buni QILMAYDI, halol ayt; Energy/Battery bo'limini och va qo'lda qadamni ko'rsat, yoki uxlatish uchun timer_set taklif qil."],
  power_alert: ['', "Quvvat ogohlantirishi: ilova fonda doimiy kuzatuv qila olmaydi — HALOL ayt; hozirgi holatni system_status bilan bir marta tekshirib ber va macOS'ning o'z bildirishnomasi borligini ayt."],
  shortcut_delete: ['open_app', "Qisqartmani o'chirish: Shortcuts'ni och, qisqartmani top, kontekst menyudan Delete — O'CHIRISHDAN oldin tasdiq so'ra; ro'yxatdan yo'qolganini ko'rib ayt.", 'tasdiq'],
  backup_disk_q: ['time_machine', "Zaxira diski: time_machine({action:'status'}) — disk ulanganmi, oxirgi zaxira qachon; ko'rinmasa «ulanmagan» deb ayt, taxmin qilma."],
  backup_size_q: ['time_machine', "Zaxira hajmi: time_machine({action:'status'}) dan o'qi; son ko'rinmasa TO'QIMA — «aniq hajmni ko'rsata olmadim» de va Settings > Time Machine'ni taklif qil."],
  icloud_file_q: ['', "Fayl iCloud'dami: Finder'da fayl yonidagi bulut belgisi ko'rsatadi — kod ANIQ ayta olmaydi, taxmin qilma; fayl iCloud Drive papkasida bo'lsa shuni ayt, bo'lmasa qanday tekshirishni ko'rsat."],
  old_backups_q: ['', "Eski zaxiralarni tozalash: Time Machine eski nusxalarni O'ZI o'chirib boradi — qo'lda `tmutil delete` XAVFLI, buni qilma; disk to'lsa kattaroq zaxira diski yoki Settings > Time Machine'ni ko'rsat."],
  icloud_sync_q: ['icloud_status', "iCloud sinxron holati: icloud_status() bilan tekshir; «hammasi sinxron» degan KAFOLATNI berma — brctl nimani ko'rsatsa shuni ayt."],
  redundant_backup: ['', "Ikki joyda saqlash: maslahat ber — Time Machine (tashqi disk) + iCloud Drive birga ishlatilsin; sozlashning o'zini qila olmaysan, qadamlarni ko'rsat va time_machine holatini tekshirib ber."],
  tm_off: ['open_settings_pane', "Time Machine'ni o'chirish: avtomatik zaxirani o'chirish xavfli qaror — TASDIQ so'ra, keyin Settings > General > Time Machine'ni och; kalitni EGASI bosadi, «o'chirdim» DEMA.", 'tasdiq'],
  tm_exclusions: ['open_settings_pane', "Zaxiraga kirmaydiganlar: Settings > Time Machine > Options ro'yxatida — bo'limni och; bitta faylni `tmutil isexcluded` bilan tekshirsa bo'ladi, umumiy ro'yxatni to'qima."],
  which_choice: ['', "Tanlov maslahati: talabini (narx? tezlik? osonlik?) bir savol bilan aniqla yoki kontekstdan ol, BITTA variantni sabab bilan tavsiya qil; uzun ro'yxat o'qima, bilmagan faktni to'qima."],
  pros_cons: ['', "Afzallik/kamchilik: 2-3 afzallik va 2-3 kamchilikni qisqa ayt, oxirida o'z xulosang; aniq bilmasang web_search bilan tekshir, narx/faktni TO'QIMA."],
  compare_opts: ['', "Solishtirish: ikkala variantni 3-4 mezon bo'yicha qisqa solishtir va qaysi holatda qaysi biri yaxshiligini ayt; faktni bilmasang tekshir yoki «bilmayman» de."],
  best_three: ['', "Eng yaxshi 3 ta: aniq ehtiyojiga mos uchta variantni bir jumladan izoh bilan ayt; eskirgan bo'lishi mumkin bo'lsa web_search bilan yangila."],
  order_advice: ['', "Tartib/usul maslahati: eng xavfsiz va samarali tartibni raqamlab qisqa ayt (3-5 qadam); nima uchun shu tartib — bir jumla."],
  share_link: ['', "Havola bilan ulashish: Finder'da fayl ustida Share > Collaborate/Send Copy (ekran orqali) — havolani O'ZING TO'QIMA; kim ko'rganini Mac bilmaydi — so'ralsa halol ayt; ulashishni to'xtatish ham o'sha Share oynasida."],
  guest_user: ['open_settings_pane', "Mehmon foydalanuvchi: open_settings_pane({pane:'users'}) — Guest User kalitini EGASI yoqadi (parol so'raladi); «ochdim» DEMA."],
  file_password: ['pdf_action', "Faylga parol: PDF bo'lsa pdf_action({action:'lock'}) — parolni EGASIDAN so'ra, o'zing o'ylab topma; boshqa fayl turiga macOS'ning o'zi parol qo'ymaydi — halol ayt (zip parolini ham qo'ya olmaysan)."],
  share_window: ['', "Bitta oynani ulashish: Zoom/Meet'ning o'z Share tugmasida Window tanlanadi — ekran orqali o'sha oynani tanla; qaysi oyna ulashilganini ko'rib ayt."],
  delivery_check: ['', "Yetib borganini tekshirish: yuborilgan ILOVADA belgini ko'r (Messages'da Delivered, Telegram'da ikki belgi) — see_screen bilan o'qib ayt; ko'rmasang «bilmayman» de, «yetib bordi» deb to'qima."],
  tail_log: ['run_shell', "Log o'qish: run_shell bilan oxirgi 50 qatorni o'qi (`tail -n 50 <fayl>`); DOIMIY oqim ko'rsata olmaysan — buni ochiq ayt, kerak bo'lsa qayta so'rashni taklif qil."],
  env_file_check: ['run_shell', "Env faylni tekshirish: .env da kalit NOMLARI bor-yo'qligini ayt (`cut -d= -f1`); QIYMATLARNI o'qima va ekranga chiqarma — bu sir."],
  outdated_deps: ['run_shell', "Eskirgan kutubxonalar: loyiha turiga qarab `npm outdated` yoki `pip list --outdated` — FAQAT o'qish; yangilashni so'ramasdan qilma."],
  write_readme: ['', "README yozish: AVVAL loyihani o'qi (package.json, asosiy fayllar — read_file/grep_files), keyin qisqa README matnini yoz; loyihada yo'q narsani yozma. Katta ish bo'lsa claude_code_task taklif qil."],
  db_migrate: ['run_shell', "Migratsiya: ma'lumotlar bazasini O'ZGARTIRADI — avval qaysi buyruq ekanini (package.json scripts) aniqla, TASDIQ so'ra, keyin yugurtir va natijani o'qib ayt.", 'tasdiq'],
  lang_cleanup: ['', "Til fayllarini o'chirish: macOS'da dastur ichidan til fayllarini o'chirish imzoni buzadi va dastur ochilmay qolishi mumkin — TAVSIYA ETILMAYDI, halol ayt; joy uchun find_by_size bilan katta fayllarni ko'rsat."],
  mem_hog: ['top_processes', "Xotirani band qilgan: top_processes natijasidan RAM bo'yicha eng kattalarini ayt; «yopish kerak» deb o'zing qaror qilma — egasi aytsa force_quit_app."],
  old_ios_backups: ['run_shell', "Eski iPhone zaxiralari Mac'da: `du -sh ~/Library/Application\\ Support/MobileSync/Backup/*` — FAQAT o'qib hajmini ko'rsat; o'chirishni so'ramasdan qilma, Finder'da ochishni taklif qil."],
  app_leftovers: ['run_shell', "Dastur qoldiqlari: ~/Library/Application Support va Caches'da O'CHIRILGAN dasturlar papkalarini RO'YXATLA va ko'rsat; o'chirish faqat tasdiqdan keyin va SAVATGA — qaysi papka qaysi dasturniki ekanini taxmin qilma, nomini ko'rsat.", 'tasdiq'],
  sys_data_q: ['disk_usage', "«Tizim ma'lumotlari» nega katta: bu kesh + log + zaxira + Time Machine lokal nusxalari; disk_usage bilan ~/Library ichini o'lchab eng kattalarini ko'rsat; aniq sababni o'lchamasdan aytma."],
  big_attachments: ['mail_search', "Katta biriktirmalar: mail_search bilan biriktirmali xatlarni top va kattalarini ayt; o'chirishni o'zing qilma — egasi tanlaydi."],
  // 1.32.0 — 13-to'lqin
  fill_template: ['', "Shablon to'ldirish: AVVAL shablonni o'qi (read_text_file), qaysi maydonlar borligini ayt va yetishmagan ma'lumotni EGASIDAN so'ra — ism, sana, summa kabi narsani TO'QIMA; to'ldirilganini qayta o'qib ko'rsat."],
  page_format: ['', "Sahifa formati (A4, mo'ljal): bu dasturning Page Setup oynasida (Cmd+Shift+P yoki File menyusi) — ekran orqali qil, kod to'g'ridan-to'g'ri o'zgartira olmaydi; «qildim» faqat oynada ko'rsang."],
  doc_style: ['', "Hujjat uslubi (sarlavha kattaligi, abzats orasi): ochiq hujjatda ekran orqali (menyu/format panel); RTF bo'lsa qayta yozish mumkin — o'zgartirgach QAYTA O'QIB tasdiqlab ayt, bo'lmasa «qildim» dema."],
  insert_table: ['', "Jadval: matn jadvalini (ustunlar | bilan) yoki CSV faylni taklif qil — excel_sheet bilan CSV yasash mumkin; Word/Pages yo'q Mac'da jadval obyektini kod qo'sha olmaydi, halol ayt."],
  extract_items: ['read_text_file', "Matndan ajratish (sanalar, ismlar, raqamlar): read_text_file bilan O'QI, keyin topilganlarini ro'yxat qil; o'qimasdan TO'QIMA, topilmasa «yo'q» de."],
  close_gaps: ['', "Timeline bo'shliqlari: Premiere'da Sequence > Close Gap yoki bo'shliqni tanlab Delete — menu_list bilan AVVAL ko'r; nechta bo'shliq yopilganini ko'rib ayt."],
  trim_intro: ['', "Introni qisqartirish: qaysi klip ekanini aniqla (so'ra yoki ko'r), Premiere'da trim qil — kesilgandan keyin davomiylikni KO'RIB tasdiqlab ayt; fayl bo'lsa media_convert({action:'trim'}) ham bor."],
  use_proxy: ['', "Proxy bilan ishlash: Premiere'da Proxy workflow (Ingest settings yoki Create Proxies) — ekran orqali; fayl darajasida avconvert bilan kichik nusxa yasashni taklif qil (media_convert), originalga TEGMA."],
  pp_denoise: ['', "Premiere'da shovqin tozalash: Essential Sound panelida Dialogue > Repair > Reduce Noise — ekran orqali; «tozaladim» faqat qiymat qo'yilganini ko'rsang, natijani eshitishni egasiga ayt."],
  sub_price_check: ['mail_search', "Obuna narxi oshganmi: pochtadan xizmat nomi bilan chek/xat qidir (mail_search) va oxirgi summalarni solishtir; xat topilmasa «bilmayman» de — narxni TO'QIMA."],
  appstore_subs: ['open_app', "App Store obunalari: App Store'ni och, Account > Subscriptions — ekran orqali; ro'yxatni EKRANDAN o'qib ayt, o'zingdan yozma."],
  sub_downgrade: ['', "Tarifni pasaytirish: bu PUL bilan bog'liq — xizmatning o'z sahifasida EGASI qiladi; sahifani ochib yo'lni ko'rsat, «o'tkazdim» DEMA."],
  sub_card_q: ['', "Qaysi kartadan yechilyapti: Mac buni bilmaydi — App Store obunalari uchun Account sahifasida, boshqa xizmatlar o'z sahifasida ko'rinadi; yo'lni ko'rsat, kartani TO'QIMA."],
  sub_price_q: ['web_search', "Obuna narxi savoli: web_search bilan joriy narxni top va MANBA bilan ayt; eslab qolgan eski narxni aytma — topilmasa halol ayt."],
  free_alt: ['web_search', "Bepul muqobil: web_search bilan qidirib 2-3 variantni ayt; o'zing bilganlaring eskirgan bo'lishi mumkin — tekshirib ayt."],
  train_schedule: ['open_web', "Poyezd jadvali: railway.uz (yoki chipta sayti) ni och va jadvalni SAHIFADAN o'qi; vaqtni to'qima, sahifa ochilmasa halol ayt."],
  itinerary: ['', "Sayohat rejasi: kunlarga bo'lib reja tuz; joy/ish vaqtlari kabi FAKTLARNI bilmasang web_search bilan tekshir, taxminni «taxmin» deb belgila; rejani note_add bilan saqlashni taklif qil."],
  local_apps_q: ['web_search', "Mahalliy ilova/xizmat savoli: web_search bilan o'sha shahar/mamlakat uchun qidir va MANBA bilan ayt; eskirgan bilimdan hukm chiqarma."],
  travel_insurance_q: ['web_search', "Sayohat sug'urtasi: narx va shartlarni web_search bilan top, MANBA bilan ayt; «eng yaxshisi shu» deb kafolat berma."],
  jetlag_tips: ['', "Vaqt farqiga moslashish: 3-4 amaliy maslahat ber (yorug'lik, uyqu vaqtini oldindan surish, suv); tibbiy da'vo qilma."],
  nearby_places: ['open_web', "Yaqin atrofdagi joylar: Google Maps qidiruvini och (searchUrl) va natijalarni SAHIFADAN o'qi; joy nomi/bahosini to'qima."],
  calorie_q: ['web_search', "Kaloriya/suv savoli: umumiy ma'lumotni web_search bilan tekshirib ayt; ANIQ shaxsiy norma yosh-vazn-faollikka bog'liq — buni ayt, tibbiy ko'rsatma berma."],
  meal_plan: ['', "Menyu/taom g'oyasi: qisqa variantlar ber (nechta kishi, vaqt, bor masalliqlarni hisobga ol); retsept kerak bo'lsa find_recipe yo'lini ishlat; ro'yxatni note_add bilan saqlashni taklif qil."],
  shopping_list: ['note_add', "Xarid ro'yxati: aytilganlarni note_add bilan eslatmaga yoz (mavjud «Xaridlar» eslatmasiga qo'sh yoki yarat); yozilganini tasdiqlab ayt."],
  substitute_q: ['', "O'rnini bosuvchi (masalliq): bilsang 2-3 muqobil ayt (nisbati bilan), ishonchsiz bo'lsang web_search bilan tekshir; sog'liqqa oid kafolat berma."],
  night_shift: ['system_toggle', "Night Shift: system_toggle({what:'night_shift'}) — natija tasdiqlanmasa (verified:false) halol ayt va Displays bo'limini ko'rsat."],
  sleep_later: ['timer_set', "Kechiktirilgan uxlatish: timer_set bilan vaqt qo'y va vaqti kelganda power_action({action:'sleep'}) — ILOVA OCHIQ bo'lishi shart, buni ayt; «uxlatdim» faqat vaqti kelib bajarilganda."],
  sleep_health_q: ['', "Uyqu sifati: Mac buni O'LCHAMAYDI — halol ayt; Apple Watch/iPhone Health ilovasi ko'rsatishini va umumiy belgilarni (kun davomida tetiklik) ayt."],
  bedtime_checklist: ['', "Uxlashdan oldin tekshirish: qisqa ro'yxat ber — saqlanmagan ishlar (unfinished), zaryad, eslatma/budilnik, kerak bo'lsa zaxira; so'ralsa har birini tekshirib ber."],
  reading_list: ['note_add', "O'qish ro'yxati: maqola/kitoblarni note_add bilan «O'qish» eslatmasiga yoz; Safari Reading List ham bor (ekran orqali) — qaysi biriga yozganingni ayt."],
  glossary: ['', "Atamalarni izohlash: matnni AVVAL o'qi (read_text_file/read_selection), atamalarni 1-2 jumladan izohla; o'qimasdan izoh to'qima."],
  author_books: ['web_search', "Muallif kitoblari: web_search bilan ro'yxatni top va MANBA bilan ayt; nom/yilni to'qima."],
  pdf_toc: ['pdf_action', "PDF mundarijasi: pdf_action({action:'info'}) va matndan boshini o'qib bo'limlarni ayt; mundarija bo'lmasa «yo'q» de, o'zing tuzib bermoqchi bo'lsang shuni ayt."],
  simplify_text: ['', "Soddalashtirish: matnni o'qib MAZMUNNI saqlagan holda sodda jumlalar bilan qayta yoz; qisqartirganda nimani tashlaganingni bilib tur, so'ralsa ayt."],
  audio_book: ['say_text', "Ovozli o'qish (fayl): matnni o'qib say_text bilan ovozga aylantir (uzun bo'lsa bo'laklab yoki faylga — say_text({to_file:true})); klon ovoz sozlangan bo'lsa my_voice_file ham taklif qil."],
  csv_sort: ['run_shell', "CSV saralash/top qiymatlar: `sort`/`awk` bilan YANGI faylga yoz — aslini O'ZGARTIRMA; natijaning birinchi qatorlarini ko'rsatib ayt."],
  comparison_table: ['', "Taqqoslash jadvali: mezonlarni aniqla va matn jadvali tuz; faktni bilmasang web_search bilan tekshir yoki katakka «aniq emas» yoz — to'qima."],
  budget_split: ['', "Budjetni taqsimlash: umumiy qoidani (ehtiyoj/istak/jamg'arma) taklif qil, egasining raqamlari bilan hisobla; moliyaviy kafolat berma, bu maslahat ekanini ayt."],
  site_notifications: ['browser_action', "Sayt bildirishnomalari: brauzerning content sozlamalari sahifasini och (URL_ACTS) — kalitni EGASI bosadi, «blokladim» DEMA."],
  browser_pass_q: ['', "Brauzer parollari: ilova parollarni O'QIMAYDI va hech qachon ko'rsatmaydi — shuni ayt; ular Keychain/brauzerda himoyalangan, ko'rish faqat egasining qo'lida."],
  browser_setting: ['browser_action', "Brauzer sozlamasi (boshlang'ich sahifa, autofill, yuklab olish papkasi): tegishli sozlama sahifasini och — qiymatni EGASI o'zgartiradi, «o'zgartirdim» DEMA."],
  browser_reset: ['browser_action', "Brauzerni tiklash: settings reset sahifasini och — bu jiddiy qadam, TASDIQ so'ra; tugmani EGASI bosadi, «tikladim» DEMA.", 'tasdiq'],
  adblock_check: ['open_web', "Adblock tekshiruvi: reklama test sahifasini ochib read_page bilan natijani o'qi; «ishlayapti» faqat sahifa shuni ko'rsatsa — kafolat berma."],
  mobile_site: ['open_web', "Mobil versiya: m. subdomen yoki ?mobile parametri bilan och; sayt mobil versiyani bermasa halol ayt (brauzer User-Agent'ini kod o'zgartira olmaydi)."],
  block_site: ['', "Saytni butunlay bloklash: hosts fayli root talab qiladi — kod QILMAYDI, halol ayt; Screen Time > Content & Privacy cheklovini ko'rsat (open_settings_pane screentime)."],
  brew_check: ['run_shell', "Homebrew: `which brew` va `brew --version` — FAQAT o'qish; yo'q bo'lsa o'rnatish buyrug'ini ko'rsat, O'ZING o'rnatma (tasdiqsiz)."],
  path_add: ['run_shell', "PATH ga qo'shish: ~/.zshrc ga `export PATH=...` qatori YOZILADI — avval qatorni ko'rsat va TASDIQ so'ra; yozgach faylni qayta o'qib tasdiqlab ayt, yangi terminalda kuchga kirishini ayt.", 'tasdiq'],
  shell_history: ['run_shell', "Terminal tarixi: ~/.zsh_history dan qidir (grep) — FAQAT o'qish; topilmasa halol ayt."],
  cron_list: ['run_shell', "Cron ishlari: `crontab -l` — FAQAT o'qish; bo'sh bo'lsa «cron ishlari yo'q» de (launchd'da bo'lishi mumkinligini qo'shib)."],
  perm_explain: ['', "Ruxsatlarni tushuntirish (rwx): qisqa tushuntir — o'qish/yozish/bajarish, egasi/guruh/boshqalar; misol bilan. Aniq fayl so'ralsa `ls -l` natijasini o'qib izohla."],
  term_colors: ['', "Terminal ranglari: sababi odatda TERM yoki zsh sozlamasi — tekshirish qadamlarini ko'rsat; zshrc'ga yozish kerak bo'lsa avval qatorni ko'rsatib TASDIQ so'ra."],
  sudo_nopass: ['', "Parolsiz sudo: XAVFSIZLIKKA ZID — buni QILMA va sababini ayt (har qanday dastur root bo'la oladi); muqobil: Touch ID bilan sudo (pam_tid) yo'lini ko'rsat, o'zgartirishni EGASI qiladi."],
  inode_q: ['run_shell', "Inode tugashi: `df -i` bilan ko'rsat va tushuntir — juda ko'p MAYDA fayl (odatda node_modules/kesh); qaysi papkada ko'pligini topishni taklif qil, O'CHIRISHNI so'ramasdan qilma."],
  file_hash: ['run_shell', "Fayl hashi: `shasum -a 256 <fayl>` yoki `md5 <fayl>` — FAQAT o'qish; natijani to'liq ko'rsat."],
  contact_edit: ['', "Kontaktni o'zgartirish/birlashtirish/rasm: Contacts'da ekran orqali qil — YANGI RAQAMNI EGASIDAN ol, o'zing to'qima; natijani kartochkada KO'RIB tasdiqlab ayt; birlashtirishda qaysi ikki kartochka ekanini aniqla."],
  block_number: ['', "Raqamni bloklash: bu iPhone'da (Phone > Recents > i > Block) yoki FaceTime sozlamasida — yo'lni ko'rsat; Mac'dan «blokladim» DEMA, tasdiqlay olmaysan."],
  number_who: ['contacts_extra', "Raqam kimniki: contacts_extra bilan kontaktlardan qidir; topilmasa «kontaktlarda yo'q» de — internetdan shaxs aniqlashga urinma."],
  wa_check: ['', "Raqam WhatsApp'da bormi: Mac buni tekshira olmaydi — halol ayt; telefonda WhatsApp'da yangi chat ochishda ko'rinishini ayt."],
  // 1.33.0 — 14-to'lqin
  playback_speed: ['press_keys', "Video tezligi: YouTube'da Shift+. tezlashtiradi, Shift+, sekinlashtiradi (bir bosish 0.25); boshqa pleyerda menyudan — ekranda tezlik ko'rsatkichini KO'RIB tasdiqla, ko'rmasang «qildim» dema."],
  video_seek: ['press_keys', "Videoda joyga o'tish: YouTube'da 0-9 raqamlari foizga o'tkazadi (5 = o'rtasi), aniq daqiqa uchun progress chizig'ini ishlat; o'tilgan joyni EKRANDAN ko'rib ayt."],
  video_back: ['press_keys', "Orqaga qaytarish: YouTube'da J yoki chap strelka 10 soniya orqaga (30 s uchun uch marta); natijani vaqt ko'rsatkichidan KO'RIB tasdiqla."],
  channel_sub: ['click_web', "Kanalga obuna: sahifadan Obuna/Subscribe tugmasini topib bos — bosilgach tugma holati o'zgarganini KO'RIB tasdiqla; hisobga kirilmagan bo'lsa halol ayt, parol yozma."],
  grammar_q: ['', "Grammatika savoli: qoidani 2-3 jumlada misol bilan tushuntir; uzun dars o'qima, ishonchsiz bo'lsang web_search bilan tekshir."],
  lang_practice: ['', "Til mashqi: darajasiga mos BITTA savol ber, javobini tekshirib xatosini tushuntir, keyin keyingisini ber; nasihat o'qima."],
  vocab_extract: ['', "So'zlarni ajratish: matnni AVVAL o'qi (read_text_file/read_selection yoki bergan matni), qiyin so'zlarni tarjimasi bilan ro'yxat qil; o'qimasdan taxmin qilma."],
  pronun_advice: ['', "Talaffuzni yaxshilash: 3-4 amaliy usul ayt (eshitib takrorlash, yozib solishtirish, qiyin tovushlar); kurs/dastur kerak bo'lsa web_search bilan tekshirib taklif qil."],
  ielts_prep: ['', "Imtihonga tayyorgarlik (IELTS/TOEFL): bo'limlari bo'yicha qisqa reja tuz, darajasini va muddatini SO'RA; ball kafolati BERMA, rasmiy sanalar kerak bo'lsa web_search."],
  make_dialog: ['', "Dialog tuzish: so'ralgan vaziyatga 6-10 qatorli qisqa dialog yoz (kerak bo'lsa tarjimasi bilan); mazmunni vaziyatga mosla."],
  lang_level_q: ['', "Til darajasini baholash: bitta suhbatdan ANIQ daraja aytib bo'lmaydi — buni ayt; 3-5 sinov savoli berib javobiga qarab TAXMINIY baho ayt va baho taxmin ekanini belgila."],
  live_interpreter: ['', "Tarjimon rejimi: har gapni so'ralgan tilga tarjima qilib ayt — qo'shimcha izoh berma, mazmunga qo'shma; qaysi ikki til ekanini aniqla (so'ra)."],
  resume_update: ['', "Rezyume: MAVJUD rezyumeni so'ra yoki o'qi (read_text_file) — tajriba/sanalarni TO'QIMA, yetishmaganini egasidan so'ra; vakansiyaga moslashda e'lon matnini ham o'qi; natijani write_text_file bilan saqlashni taklif qil."],
  interview_prep: ['', "Intervyuga tayyorgarlik: lavozimga mos 8-10 ehtimoliy savol ber, so'ralsa javob namunalarini birga tuz; kompaniya haqida faktlar kerak bo'lsa web_search."],
  career_advice: ['', "Karyera maslahati (maosh so'rash, sinov muddati, profil): amaliy, qisqa maslahat ber; kafolat berma, egasining vaziyatini (tajriba, soha) hisobga olish uchun kerakli savolni so'ra."],
  job_search: ['web_search', "Ish qidirish: web_search bilan e'lonlarni top va MANBA bilan ayt; hh.uz/olx kabi saytni ochib qidiruv ham mumkin (open_web) — maosh raqamini to'qima."],
  portfolio_q: ['', "Portfolio savoli: sohasiga mos 4-6 element ayt (ishlar, tavsif, natija raqamlari); qaysi soha ekanini bilmasang so'ra."],
  meeting_minutes: ['', "Bayonnoma: yig'ilish mazmunini (yozuv, matn) AVVAL ol — o'qimasdan TO'QIMA; qaror/mas'ul/muddat ko'rinishida tuz va write_text_file yoki note_add bilan saqlashni taklif qil."],
  congrat_text: ['', "Tabrik matni: kimga va qaysi munosabat bilan ekanini hisobga olib 2-3 variant yoz (qisqa va iliqroq); ism aytilmagan bo'lsa so'ra, o'zing to'qima."],
  shift_schedule: ['', "Smenali grafik: necha kishi, qaysi kunlar/soatlar ekanini aniqla (so'ra), adolatli taqsimla va jadval qilib ber; office_doc bilan CSV saqlash ham mumkin."],
  time_mgmt_q: ['', "Vaqtni rejalashtirish: 3-4 amaliy usul ayt (bloklar, eng muhim 3 ish, tanaffus); so'ralsa kalendar/eslatma bilan joriy qilishni taklif qil (calendar_events, reminder_add)."],
  find_manual: ['web_search', "Qo'llanma topish: model nomini aniqla (so'ra) va web_search bilan rasmiy qo'llanmani top; MANBA havolasini ber, qadamlarni o'zingdan to'qima."],
  chore_schedule: ['', "Uy ishlari jadvali: ishlar ro'yxatini va kimlar borligini so'ra, kunlarga/odamlarga taqsimla; note_add bilan saqlashni taklif qil."],
  stain_q: ['', "Dog' ketkazish: dog' va mato turini so'ra, keyin usul ayt; ishonchsiz bo'lsang web_search bilan tekshir — kiyimga zarar kafolatini BERMA, avval ko'rinmas joyda sinashni ayt."],
  appliance_error: ['web_search', "Texnika xato kodi: brend/model va kodni aniqlab web_search bilan MANBA topib ayt; ta'mir bo'yicha kafolat berma, xavfli amallarni (elektr ochish) taklif qilma."],
  rent_search: ['open_web', "Uy ijara qidirish: OLX qidiruv manzilini och (searchUrl) va e'lonlarni SAHIFADAN o'qi; narx/manzilni to'qima, sahifa ochilmasa halol ayt."],
  insurance_q: ['', "Sug'urta savoli: foyda/xarajat omillarini neytral tushuntir — «arziydi/arzimaydi» kafolati BERMA; mahalliy narx/shartlar kerak bo'lsa web_search bilan MANBA top."],
  check_list: ['notes_search', "Ro'yxatni o'qish: notes_search bilan tegishli eslatmani (Xaridlar, ro'yxat) top va ICHIDAGINI o'qib ayt; topilmasa «ro'yxat topilmadi» de, o'zingdan yozma."],
  router_place_q: ['', "Router joylashuvi: amaliy qoidalarni ayt (markazda, baland, to'siqsiz, metall/mikroto'lqindan uzoq); signalni tekshirish uchun network_speed taklif qil."],
  event_scenario: ['', "Tadbir ssenariysi/g'oyasi: necha kishi, yosh va joyni so'rab 3-4 g'oya ber (reja ko'rinishida); note_add bilan saqlashni taklif qil."],
  gift_advice: ['', "Sovg'a berish maslahati: topshirish usuli/syurpriz uchun 2-3 aniq g'oya ayt (vaziyatga mos); narx kerak bo'lsa web_search, xotiradan narx aytma."],
  gift_cert_q: ['web_search', "Sovg'a sertifikati: qaysi do'kon/xizmat so'ralganini aniqla va web_search bilan rasmiy sahifani top; MANBA bilan ayt, o'zing sotib olma — bu pul ishi, EGASI qiladi."],
  debt_list: ['note_add', "Qarzlar ro'yxati: kimga qancha ekanini EGASIDAN olib note_add bilan «Qarzlar» eslatmasiga yoz; summa/ism TO'QIMA, yozilganini tasdiqlab ayt."],
  expense_track: ['note_add', "Harajat yuritish: aytilgan sarflarni sana bilan «Harajatlar» eslatmasiga yoz (note_add); «qancha sarfladim» so'ralsa notes_search bilan O'QIB hisobla — yozuv bo'lmasa halol ayt, raqam to'qima."],
  invest_q: ['', "Pulni joylash: ilova moliyaviy maslahatchi EMAS — buni ayt; umumiy variantlarni (omonat, valyuta, davlat obligatsiyasi) neytral tushuntir, kafolat va «aynan shuni qil» yo'q; joriy stavkalar kerak bo'lsa web_search MANBA bilan."],
  income_table: ['office_doc', "Kirim-chiqim jadvali: ma'lumotni egasidan olib office_doc bilan CSV jadval yasa (Word/Excel yo'q Mac'da — halol ayt); raqamlarni TO'QIMA."],
  transfer_fee_q: ['web_search', "O'tkazma komissiyasi: qaysi bank/ilova ekanini so'ra va web_search bilan joriy tarifni MANBA bilan top; eski bilimdan foiz aytma."],
  gov_finance_q: ['web_search', "Soliq/pensiya savoli: web_search bilan rasmiy manbani (soliq.uz va h.k.) top va MANBA bilan ayt; muddat/stavka TO'QILMAYDI, huquqiy maslahat bermayotganingni ayt."],
  play_cartoon: ['open_web', "Multfilm qo'yish: YouTube qidiruv manzilini och (masalan «o'zbekcha multfilm») va natijadan birinchi mosini qo'y — ekranda ijro boshlanganini KO'RIB ayt."],
  kids_game: ['', "Bola uchun o'yin: yoshiga mos 3-4 uy o'yini ayt (buyumsiz/oddiy buyum bilan); yoshini bilmasang so'ra; ekran o'yinini faqat so'ralsa taklif qil."],
  kids_history_q: ['screen_time', "Bola nimani ko'rgan: screen_time bilan ishlatilgan dasturlarni, brauzer tarixini browser_action bilan ko'rsat — bu ochiq tekshiruv ekanini ayt; ma'lumot bo'lmasa halol ayt, YASHIRIN kuzatuv o'rnatma."],
  safe_search: ['open_web', "Xavfsiz qidiruv: Google SafeSearch sozlama sahifasini och — kalitni EGASI bosadi, «yoqdim» DEMA; to'liq cheklov uchun Screen Time bo'limini ham ko'rsat (open_settings_pane)."],
  school_docs_q: ['web_search', "Maktab/bog'cha hujjatlari: web_search bilan rasmiy ro'yxatni (my.gov va h.k.) top va MANBA bilan ayt; ro'yxatni xotiradan to'qima — yillar o'zgaradi."],
  name_meaning: ['web_search', "Ism ma'nosi: web_search bilan top va MANBA bilan ayt; bir nechta talqin bo'lsa shuni ayt, bitta «aniq ma'no» deb kesma."],
  family_movie: ['', "Oilaviy film tanlash: yosh chegarasi va janrni hisobga olib 3-4 variant ayt (yili bilan); qayerda ko'rish mumkinligini bilmasang taxmin qilma — web_search bilan tekshir."],
  kids_lesson: ['open_web', "Bola uchun dars videosi: YouTube qidiruv manzilini och (mavzu + «bolalar uchun») va natijani SAHIFADAN o'qib taklif qil; videoni ko'rmasdan sifatiga kafolat berma."],
  text_case: ['', "Harf registri: berilgan matnni so'ralgandek kichik/katta/bosh harfga o'tkazib QAYTAR — mazmun va so'zlarga TEGMA; matn berilmagan bo'lsa so'ra."],
  text_clean: ['', "Matnni tozalash (bo'shliq, teg, qo'shtirnoq): FAQAT so'ralgan tozalashni qil, so'z va mazmunni o'zgartirma; natijani to'liq qaytar."],
  list_ops: ['', "Ro'yxat amallari (saralash, takrorni olib tashlash, teskari, birlashtirish): berilgan ro'yxat ustida AYNAN so'ralgan amalni qil; nechta qator o'zgarganini ayt; ro'yxat berilmagan bo'lsa so'ra."],
  text_transform: ['', "Matnni o'zgartirish (chegaralash, markdown, bo'lish, havolalarni chiqarish): so'ralgan shaklga keltirib qaytar; qisqartirsang nimani tashlaganingni ayt, ma'noni buzma."],
  format_fix: ['', "Format birxillash (JSON, sana, telefon): berilgan matndagi formatni so'ralgandek birxilla — qiymatlarning O'ZINI o'zgartirma; JSON buzuq bo'lsa qayerdaligini ko'rsat, taxmin bilan tuzatma."],
  disk_trouble: ['run_shell', "Tashqi disk ochilmayapti: `diskutil list` bilan ko'rinishini tekshir (FAQAT o'qish) — ko'rinsa format/mount holatini ayt, ko'rinmasa kabel/portni almashtirishni ayt; FORMATLASHNI taklif qilma, ma'lumot yo'qotadigan buyruq TAQIQ."],
  camera_trouble: ['open_settings_pane', "Kamera ishlamayapti: Privacy > Camera bo'limini och — ruxsat berilganini EGASI tekshiradi; boshqa dastur band qilgan bo'lishi mumkin (dasturlarni yopib qayta urinish); «tuzatdim» faqat kamera ishlagani ko'rinsa."],
  corrupt_file: ['file_info', "Buzilgan fayl: file_info bilan hajm/turini tekshir — 0 bayt yoki turi noto'g'ri bo'lsa shuni ayt; tiklash kafolatini BERMA, zaxira nusxa (Time Machine) bor-yo'qligini tekshirishni taklif qil."],
  wifi_trouble: ['net_info', "Wi-Fi uzilyapti: net_info bilan ulanishni, network_speed bilan tezlikni o'lcha — O'LCHAB keyin ayt; routerni qayta yoqish va kanalni tekshirishni taklif qil, provayder aybini kafolatlab aytma."],
  mouse_trouble: ['open_settings_pane', "Sichqoncha/kursor muammosi: simsiz bo'lsa zaryad va Bluetooth'ni tekshir (bluetooth_devices), sirt/sensor tozaligini ayt; Mouse sozlamasini och — «tuzatdim» dema, sabablarni ko'rsat."],
  safe_mode_q: ['', "Xavfsiz rejim (Safe Mode): kod yoqib bera OLMAYDI — qadamlarni ayt: Apple Silicon'da o'chirib, quvvat tugmasini «Loading startup options» chiqquncha ushlab, Shift bilan Safe Mode tanlanadi; Intel'da yoqishda Shift. Buni egasi qiladi."],
  slide_plan: ['', "Taqdimot rejasi/slayd matni: mavzu va auditoriyani aniqla, slaydlarga bo'lib sarlavha+tezislar yoz; raqam/statistika kerak bo'lsa web_search MANBA bilan, to'qima; Google Slides'da ochish so'ralsa open_web_service."],
  speech_text: ['', "Nutq matni: vaqt chegarasiga mos (daqiqasiga ~120 so'z) nutq yoz — kirish, asosiy fikrlar, yakun; auditoriya savollariga javoblarni mavzudan kelib chiqib tuz, bilmagan faktni to'qima."],
  slides_open: ['open_web_service', "Google Slides: xizmatni och (open_web_service) va yangi taqdimot yaratilganini EKRANDAN ko'rib ayt; matnni fill_web/type_text bilan kirit — «tayyor» faqat slaydda ko'ringanda."],
  workout_plan: ['', "Mashq dasturi: vaqt va darajaga mos oddiy mashqlar ro'yxatini tuz (isinish bilan); SHIFOKOR EMASSAN — og'riq bo'lsa to'xtashni ayt, tibbiy da'vo qilma; eslatma kerak bo'lsa timer_set/reminder_add."],
  run_log: ['note_add', "Sport kundaligi: aytilgan natijani (masofa, vaqt, sana) «Yugurish» eslatmasiga yoz (note_add); o'tgan natijalar so'ralsa notes_search bilan O'QIB ayt — yozuv bo'lmasa halol ayt."],
  stress_q: ['', "Stressni kamaytirish: 3-4 amaliy usul ayt (nafas mashqi — breath_exercise yo'li, tanaffus, yurish); tibbiy maslahat bermayotganingni bil, og'ir holatda mutaxassisni ayt — nasihat o'qima."],
  // ---- 15-to'lqin: din ----
  qibla_q: ['web_search', "Qibla yo'nalishi: joylashuvga qarab web_search bilan top, MANBA bilan ayt; aniq daraja kerak bo'lsa qibla kompas saytini och. Yo'nalishni TO'QIMA."],
  eid_date_q: ['web_search', "Hayit/bayram sanasi: web_search bilan rasmiy e'londan top, MANBA bilan ayt. Sana taxmin qilinmaydi — e'lon oyga qarab o'zgaradi."],
  dua_q: ['web_search', "Duo/niyat matni: ishonchli diniy manbadan web_search bilan top va MANBA bilan ayt. Diniy matnni O'ZINGDAN TO'QIMA."],
  quran_play: ['open_web', "Qur'on tilovati: YouTube yoki Quran.com da tilovat qidiruvini och. Qaysi sura aytilgan bo'lsa shuni qidir."],
  mosque_near: ['open_web', "Yaqin masjid: Google/Yandex Maps da «masjid» qidiruvini och — xaritadan o'zi ko'radi. Masjid nomini to'qima."],
  // ---- 15-to'lqin: avto ----
  car_fine_check: ['open_web', "Jarima tekshirish: rasmiy saytni (my.gov yoki e-jarima) och — raqamni EGASI kiritadi. Jarima bor/yo'qligini sahifadan O'QIMAY turib aytma."],
  traffic_q: ['open_web', "Tirbandlik: Yandex Maps ni och — jonli holat xaritada. «Probka yo'q» deb o'zingdan aytma."],
  car_season_q: ['web_search', "Shina mavsumi: harorat me'yorini web_search bilan top, MANBA bilan ayt. Kafolat berma."],
  car_wash_near: ['open_web', "Mashina yuvish: Maps da «avtomoyka» qidiruvini och. Joy nomi va narxni to'qima."],
  license_renew_q: ['web_search', "Guvohnoma muddati/almashtirish tartibi: my.gov manbasidan web_search bilan top, MANBA bilan ayt. Muddatni to'qima."],
  car_expense_track: ['note_add', "Mashina xarajati: Notes ga sana va summa bilan yozib qo'y. Summani EGASIDAN olingan gapdan ol, TO'QIMA."],
  gas_install_q: ['web_search', "Gaz o'rnatish: narx va shartlarni web_search bilan top, MANBA bilan ayt; «arziydi» deb kafolat berma — hisobni ko'rsat."],
  road_sign_q: ['web_search', "Yo'l belgisi ma'nosi: qoidalar manbasidan web_search bilan top, MANBA bilan tushuntir. Ma'noni taxmin qilma."],
  parking_near: ['open_web', "Parkovka: Maps da «parkovka» qidiruvini och — xaritadan o'zi ko'radi. Bo'sh joy bor/yo'qligini aytma."],
  // ---- 15-to'lqin: rasmiy ----
  gov_doc_q: ['web_search', "Davlat xizmati (pasport, ID, propiska, ma'lumotnoma, boj, imzo, sud, INN, nikoh, subsidiya, harbiy): tartibni my.gov yoki rasmiy manbadan web_search bilan top, MANBA bilan ayt. Muddat, narx va hujjat ro'yxatini TO'QIMA — o'zgarib turadi."],
  mygov_open: ['open_web_service', "my.gov ni och. Shaxsiy kabinetga EGASI kiradi — parol yozilmaydi; ma'lumotnoma olish qadamini ekranda ko'rsat."],
  form_template_q: ['web_search', "Ariza namunasi: rasmiy manbadan web_search bilan top va havolasini ber. Rasmiy matnni o'zingdan tuzma — namunani ko'rsat, moslashtirishni taklif qil."],
  // ---- 15-to'lqin: onlayn xarid ----
  return_refund_q: ['web_search', "Qaytarish tartibi: o'sha do'konning rasmiy qoidasini web_search bilan top, MANBA bilan ayt. Muddat va shartni to'qima."],
  promo_code_q: ['web_search', "Promokod: web_search bilan qidir, lekin «ishlaydi» deb kafolat berma — ko'pi eskirgan bo'ladi; tekshirishni taklif qil."],
  authenticity_q: ['', "Originallikni aniq aytib bo'lmaydi — belgilar (rasmiy do'kon, kafolat varaqasi, seriya raqamini saytda tekshirish) sanab beriladi. «Original» yoki «soxta» deb KAFOLAT BERMA."],
  seller_rating: ['open_web', "Sotuvchi reytingi: mahsulot sahifasini ochib reytingni EKRANDAN o'qi. Raqamni to'qima; sahifa ochilmasa halol ayt."],
  add_to_cart: ['click_web', "Savatga qo'shish: sahifadagi «Savatga» tugmasini click_web bilan bos va natijani QAYTA O'QIB tasdiqla. Ko'rinmasa «qo'shdim» dema."],
  size_q: ['web_search', "O'lcham: o'lcham jadvalini web_search bilan top yoki sahifadagi jadvalini o'qi. Qaysi razmer to'g'ri kelishini kafolatlama — jadvalni ko'rsat."],
  pay_safe_q: ['', "To'lov xavfsizligi: kafolat YO'Q. Belgilar aytiladi (https, tanilgan to'lov tizimi, saytning yoshi); shubha bo'lsa to'lamaslik tavsiya qilinadi."],
  warranty_q: ['web_search', "Kafolat muddati: sotuvchi sahifasidan yoki web_search bilan top, MANBA bilan ayt. Muddatni to'qima."],
  buy_advice_q: ['', "Xariddan oldin nimaga qarash: qisqa ro'yxat (sotuvchi reytingi, sharhlar, kafolat, qaytarish sharti). Nasihat cho'zilmaydi."],
  buy_or_wait_q: ['', "Olish yoki kutish: narx tarixi saytini tekshirishni taklif qil; qaror EGASINIKI — «albatta tushadi» deb bashorat qilma."],
  // ---- 15-to'lqin: uy hayvonlari va o'simliklar ----
  pet_feed_q: ['web_search', "Hayvon ovqati: web_search bilan ishonchli manbadan top, MANBA bilan ayt; zaharli oziqlar ro'yxatida ehtiyot bo'l — shubhada veterinarga yo'naltir."],
  pet_vaccine_q: ['web_search', "Emlash jadvali: web_search MANBA bilan; aniq jadvalni veterinar belgilaydi — buni ayt."],
  vet_near: ['open_web', "Veterinar: Maps da «veterinar klinika» qidiruvini och. Klinika nomi va ish vaqtini to'qima."],
  plant_sick_q: ['', "O'simlik so'lishi: ko'rmasdan aniq tashxis YO'Q — keng tarqalgan 3-4 sabab (suv, yorug'lik, o'g'it, zararkunanda) va tekshirish yo'li aytiladi."],
  plant_pick_q: ['web_search', "O'simlik tanlash: sharoitga (yorug'lik, parvarish) mos variantlarni web_search bilan top, MANBA bilan ayt."],
  pet_care_q: ['web_search', "Parvarish qoidasi: web_search bilan ishonchli manbadan top, MANBA bilan qisqa ayt."],
  pet_shop_q: ['open_web', "Zoomagazin/ozuqa: OLX yoki Maps qidiruvini och, narxni sahifadan O'QI — to'qima."],
  fertilize_q: ['web_search', "O'g'itlash: tur va mavsumga qarab web_search MANBA bilan. Dozani taxmin qilma."],
  new_pet_q: ['', "Yangi hayvon uchun ro'yxat: qisqa, aniq (ozuqa, idish, joy, veterinar ko'rigi). Narxlarni to'qima."],
  pet_breed_q: ['web_search', "Zot tanlash: web_search MANBA bilan; allergiya masalasida «mutlaqo bezarar zot yo'q» deb halol ayt."],
  pet_sick_q: ['', "Hayvon bezovta: ilova veterinar EMAS — xavfli belgilar bo'lsa klinikaga borishni ayt; taxminiy tashxis qo'yma."],
  plant_photo_id: ['', "Rasmdan o'simlik/kasallik aniqlash: ilova buni ISHONCHLI qila olmaydi — halol ayt va PlantNet kabi maxsus xizmatni taklif qil; taxmin bilan davolash aytilmaydi."],
  plant_schedule: ['reminder_add', "Sug'orish jadvali: takrorlanuvchi eslatma qo'y (tur va mavsumga qarab oraliqni ayt). Eslatma qo'yilganini QAYTA O'QIB tasdiqla."],
  // ---- 15-to'lqin: musiqa topish ----
  metronome: ['open_web', "Metronom: brauzerda onlayn metronom och (Google «metronome» o'zi chiqaradi), aytilgan BPM ni qo'y. Ovoz chiqishini da'vo qilma — sahifada Play ni ko'rsat."],
  music_lesson_find: ['open_web', "Musiqa darsi: YouTube da «... darsi boshlang'ich» qidiruvini och. Qaysi video yaxshiligini ko'rmasdan aytma."],
  nature_sounds: ['open_web', "Tabiat tovushlari: YouTube da qidiruv natijasini och (yomg'ir, dengiz, o'rmon). «Qo'ydim» faqat pleer ochilib ijro ko'ringanda."],
  // ---- 15-to'lqin: munosabat ----
  apology_advice: ['', "Uzr so'rash: qisqa, samimiy yo'l aytiladi (aybni tan olish, o'zini oqlamaslik, tuzatishni taklif qilish). Nasihat o'qilmaydi — 2-3 jumla."],
  reconcile_q: ['', "Yarashish: aniq qadamlar qisqa aytiladi; ikkala tomonni ayblamaslik. Natija kafolatlanmaydi."],
  refuse_advice: ['', "Muloyim rad etish: tayyor ibora misoli beriladi, sababi bilan. Qaror EGASINIKI."],
  conflict_advice: ['', "Nizo: qisqa amaliy maslahat (gaplashish vaqti, «men» tili, uchinchi shaxs kerakmi). Hukm chiqarilmaydi."],
  condolence_text: ['', "Ta'ziya matni: qisqa, hurmatli, diniy-madaniy odobga mos matn yoziladi; ism/joy kabi faktlar EGASIDAN olinadi, TO'QILMAYDI."],
  polite_decline_text: ['', "Muloyim rad matni: qisqa, sababli, hurmatli. Yolg'on sabab yozilmaydi — umumiy halol ifoda tanlanadi."],
  teacher_msg: ['', "Ustozga xabar: hurmat ohangida, qisqa va aniq matn. Fakt va savol EGASIDAN olingan gapdan tuziladi."],
  leave_group_text: ['', "Guruhdan chiqish xabari: qisqa, xushmuomala matn (rahmat + sabab, hech kimni ayblamay). Yubormaydi — matn beradi, yuborishni EGASI tasdiqlaydi."],
  guest_etiquette_q: ['', "Mehmon kutish: qisqa amaliy ro'yxat. Oilaviy odat har xil — qoida emas, tavsiya deb ayt."],
  neighbor_meet_q: ['', "Qo'shnilar bilan tanishish: 2-3 oddiy yo'l. Nasihat cho'zilmaydi."],
  // ---- 15-to'lqin: transport ----
  metro_route_q: ['open_web', "Metro marshruti: Yandex Maps marshrutini och — bekatni xizmat ko'rsatadi. Bekat nomini o'zingdan aytsang ham «xaritadan tasdiqla» de."],
  transit_hours_q: ['web_search', "Transport ish vaqti: web_search MANBA bilan. Soatni to'qima — o'zgargan bo'lishi mumkin."],
  bus_arrival_q: ['open_web', "Avtobus qachon keladi: ilovada jonli ma'lumot YO'Q — halol ayt va Yandex Maps jonli harakatni och."],
  bike_rent_q: ['web_search', "Velosiped/samokat ijarasi: web_search bilan xizmatlarni top, MANBA bilan ayt. Narxni to'qima."],
  walk_time_q: ['open_web', "Piyoda vaqt: Maps piyoda marshrutini och — vaqtni xarita beradi. O'zingdan daqiqa aytma."],
  transport_card_q: ['web_search', "Transport kartasi: qayerdan olish va narxini web_search MANBA bilan ayt."],
  taxi_surge_q: ['', "Taksi narxi oshishi: sabab tushuntiriladi (talab, ob-havo, soat) — bu taxmin emas, tizim qoidasi; aniq koeffitsiyentni ilova bilmaydi."],
  fare_q: ['web_search', "Yo'l haqi: joriy tarifni web_search MANBA bilan ayt. Narx o'zgargan bo'lishi mumkin — sanasini ham ayt."],
  baggage_q: ['web_search', "Bagaj qoidasi: aviakompaniya rasmiy saytidan web_search bilan top, MANBA bilan ayt. Kilogrammni to'qima."],
  // ---- 15-to'lqin: kichik biznes ----
  pricing_advice: ['', "Narx qo'yish: usul aytiladi (tannarx + ustama, raqobatchi narxi, qiymat) va hisob taklif qilinadi. Aniq narxni ilova belgilamaydi."],
  smm_plan: ['', "Post rejasi: haftalik jadval tuziladi (kun, mavzu, format). Statistika kerak bo'lsa MANBA bilan; «albatta o'sadi» deyilmaydi."],
  competitor_price: ['open_web', "Raqobatchi narxi: do'kon/sayt qidiruvini ochib narxlarni SAHIFADAN o'qi. Raqam to'qilmaydi."],
  sales_report_make: ['office_doc', "Savdo hisoboti: CSV jadval yasaladi (ustunlar: sana, mahsulot, soni, summa) va ochiq aytiladi — Excel YO'Q bo'lsa CSV. Raqamlarni EGASI beradi."],
  crm_advice: ['', "Mijozlar bazasi: oddiy yo'l (Notes/CSV jadval/kontaktlar) taklif qilinadi va boshlab berish mumkin. Qaysi birini EGASI tanlaydi."],
  biz_tax_q: ['web_search', "Tadbirkor solig'i: joriy stavkani soliq.uz kabi rasmiy manbadan web_search bilan top, MANBA bilan ayt. Stavkani TO'QIMA — ilova soliq maslahatchisi emas."],
  brand_name_idea: ['', "Brend nomi: 5-7 variant beriladi; band emasligini tekshirish uchun qidiruv va domen tekshiruvi taklif qilinadi — «bo'sh» deb kafolat berilmaydi."],
  price_list_make: ['office_doc', "Narxnoma: CSV/RTF jadval yasaladi. Xizmat nomlari va narxlar EGASIDAN — to'qilmaydi."],
  cash_register_q: ['web_search', "Kassa apparati sharti: rasmiy manbadan web_search bilan top, MANBA bilan ayt. Qonun o'zgarib turadi — sanani ayt."],
  ad_budget_q: ['', "Reklama budjeti: yondashuv aytiladi (kichik summa bilan sinash, natijani o'lchash). Aniq summa va natija kafolatlanmaydi."],
  sales_tips_q: ['', "Sotuvni oshirish: 3-4 amaliy yo'l, egasining sohasiga moslab. Umumiy nasihat cho'zilmaydi."],
  partner_offer_text: ['', "Hamkorlik taklifi: qisqa rasmiy matn tuziladi; kompaniya nomi, shartlar EGASIDAN olinadi, TO'QILMAYDI."],
  // ---- 15-to'lqin: gadjet tanlash ----
  gadget_pick: ['web_search', "Gadjet tanlash: byudjet va maqsadga mos 2-3 modelni web_search bilan top, MANBA va narx bilan ayt. Narx va xususiyatni TO'QIMA; «eng yaxshisi» deb kafolat berma."],
  gadget_compare: ['web_search', "Taqqoslash: ikkala modelning xususiyatlarini web_search MANBA bilan top, jadval ko'rinishida qisqa ayt. Yutuq-kamchilikni manba asosida."],
  gadget_specs: ['web_search', "Xarakteristika: rasmiy sahifadan web_search bilan top, MANBA bilan ayt. Raqamlarni yoddan aytma."],
  gadget_tradein_q: ['open_web', "Eski qurilma narxi: OLX qidiruvini ochib o'xshash e'lonlar narxini SAHIFADAN o'qi. Narxni to'qima — oraliq ayt."],
  gadget_deals: ['open_web', "Chegirmalar: do'konning aksiya sahifasini och. «Arzon» deb sahifani ko'rmasdan aytma."],
  gadget_where_buy: ['', "Qayerdan olish: belgilar aytiladi (rasmiy kafolat, qaytarish sharti, to'lov himoyasi). Bitta do'konni reklama qilma."],
  // ---- 15-to'lqin: smart uy ----
  smart_setup_q: ['web_search', "Smart qurilma ulash: rasmiy qo'llanmani web_search bilan top va qadamlarni ayt. Qurilma modeli noma'lum bo'lsa avval so'ra — har brendda boshqacha."],
  home_app_control: ['open_app', "Home ilovasi: Mac'dagi Home.app ni ochib qurilmani EKRANDA ko'rib boshqar. Qurilma ulanmagan bo'lsa halol ayt — «o'chirdim» faqat holati ko'ringanda."],
  smart_scene: ['open_app', "Sahna/avtomatlashtirish: Home.app da sahna yaratish oynasini och — tasdiqlashni EGASI bosadi. «Yaratdim» faqat ro'yxatda ko'ringanda."],
  smart_buy_q: ['web_search', "Smart qurilma tanlash: variantlarni web_search MANBA bilan top; HomeKit mosligini tekshirishni ayt. «Arziydi» deb kafolat berma — foyda/narx ayt."],
  smart_qa: ['', "Smart uy savoli: qisqa, halol javob (lokal/bulutli farqi, internetsiz cheklovlar). Qurilmaning aniq xulqini modelini bilmasdan kafolatlama."],
  // ---- 16-to'lqin: fotografiya ----
  photo_light_q: ['web_search', "Suratga yorug'lik: amaliy yo'lni web_search MANBA bilan yoki qisqa o'z bilimdan ayt (deraza yoni, yumshoq yorug'lik). Texnika reklamasi yo'q."],
  photo_tips_q: ['', "Rasm olish maslahati: 3-4 qisqa amaliy nuqta (yorug'lik, qo'l qimirlamasligi, linzani artish, tark qoidasi). Nasihat cho'zilmaydi."],
  composition_q: ['', "Kompozitsiya: uchdan bir qoidasi, oltin nisbat, yetaklovchi chiziqlar — qisqa, misol bilan tushuntiriladi."],
  preset_find: ['web_search', "Preset: bepul manbalarni web_search bilan top, havola bilan ber. «Eng yaxshisi» deb kafolat berma."],
  photo_fix_q: ['', "Xira/sifatsiz rasm: ilova rasmni ishonchli O'TKIRLASHTIRA OLMAYDI (sips'da bunday amal yo'q) — halol ayt; maxsus dastur (Lightroom, Topaz kabi) va asl faylni qayta olish taklif qilinadi."],
  iso_q: ['', "ISO savoli: qisqa qoida (kam yorug'lik — baland ISO, lekin shovqin ko'payadi; shtativ bo'lsa past ISO + uzun ekspozitsiya). Kameraga qarab farq qiladi."],
  photo_gear_q: ['', "RAW/shtativ savoli: qisqa, vaziyatga qarab javob (RAW — qayta ishlashga keng imkon, joy ko'p oladi; kechki surat — shtativ foydali). Kafolat yo'q."],
  golden_hour_q: ['web_search', "Golden hour: quyosh chiqish/botish vaqtini web_search bilan top va undan hisobla, MANBA bilan. Vaqtni to'qima."],
  product_photo_q: ['', "Mahsulot surati: qisqa amaliy yo'l (oq fon, tabiiy yorug'lik, bir nechta burchak, artilgan linza). Qimmat texnika shart emasligi aytiladi."],
  pose_q: ['', "Poza maslahati: 3-4 oddiy variant qisqa aytiladi. Rasmni ko'rmasdan «yaxshi chiqibdi» deyilmaydi."],
  panorama_q: ['', "Panorama: iPhone kamerasida PANO rejimi qadamlari qisqa aytiladi. Mac bu ishni qilmaydi — telefon kerakligi halol."],
  photo_cull_q: ['', "Rasm saralash: ilova badiiy sifatni BAHOLAY OLMAYDI — halol ayt; usul taklif qilinadi (tez ko'rib yulduzcha qo'yish, takrorlarni find_dupes bilan topish, xiralarini alohida ko'rish)."],
  insta_size_q: ['', "Instagram o'lchami: joriy tavsiya etilgan o'lchamlarni ayt (post 1080×1350, stories 1080×1920) va o'zgargan bo'lishi mumkinligini qo'shib qo'y."],
  // ---- 16-to'lqin: talaba ----
  student_q: ['web_search', "Talaba savoli (stipendiya, grant, akademik ta'til, sirtqi, yotoqxona, magistratura, ko'chirish, qayta topshirish): umumiy tartibni rasmiy manbadan web_search bilan top, MANBA bilan ayt; aniq qoida OLIYGOHNIKI — dekanatdan tasdiqlashni ayt. Muddat/summa TO'QILMAYDI."],
  contract_pay: ['open_web', "Kontrakt to'lovi: to'lov xizmatini (Click/Payme) och — summani va kirishni EGASI qiladi. «To'ladim» deyilmaydi."],
  group_project_q: ['', "Guruh loyihasi: taqsimlash usuli qisqa (rollar, muddat, umumiy hujjat). Kim nimani qilishini EGASI hal qiladi."],
  thesis_topic: ['', "Diplom/kurs ishi mavzusi: yo'nalishga mos 4-5 variant taklif qilinadi; ilmiy rahbar tasdig'i kerakligi aytiladi."],
  paper_write_q: ['', "Ilmiy yozuv: tuzilma va iqtibos qoidasi qisqa aytiladi. Plagiat haqida HALOL: chetlab o'tish yo'li o'rgatilmaydi — o'z so'zi bilan yozish va to'g'ri havola qo'yish aytiladi."],
  cram_q: ['', "Bir kunda imtihonga: real reja (asosiy mavzular, eski savollar, tanaffus, uyqu). «Albatta o'tasan» kafolati yo'q."],
  study_abroad_q: ['web_search', "Xorijda o'qish: grant dasturlarini web_search MANBA bilan top. Shartlar va muddatlarni to'qima; rasmiy sahifaga yo'naltir."],
  // ---- 16-to'lqin: to'y ----
  wedding_plan: ['', "To'y rejasi: bosqichma-bosqich ro'yxat tuziladi (sana, joy, mehmonlar, xizmatlar) va eslatma/jadval qilib berish taklif qilinadi. Narx va sanalarni EGASI beradi."],
  guest_list_make: ['office_doc', "Mehmonlar ro'yxati/joy taqsimoti: CSV jadval yasaladi (ism, tomoni, stol). Ismlarni EGASI beradi — TO'QILMAYDI."],
  wedding_price_q: ['web_search', "To'y xizmati narxi (fotograf, to'yxona): e'lon saytlaridan web_search bilan oraliq top, MANBA bilan ayt. Aniq narxni to'qima."],
  wedding_advice_q: ['', "To'y maslahati (xarajat taqsimoti, davra hajmi, guvohlar, videochi bilan kelishuv, fatiha): odat OILAGA qarab farq qiladi — buni aytib, qisqa umumiy javob beriladi; hukm chiqarilmaydi."],
  // ---- 16-to'lqin: bog' ----
  garden_when_q: ['web_search', "Ekish/yig'ish vaqti: mintaqa va iqlimga bog'liq — web_search MANBA bilan ayt, O'zbekiston sharoitiga mosla. Sanani kafolatlama."],
  garden_how_q: ['web_search', "Bog' ishi usuli (butash, tuproq, go'ng, qishga tayyorlash, tomchilatib sug'orish): web_search MANBA bilan qisqa qadamlar. Hosil kafolati yo'q."],
  pest_q: ['web_search', "Zararkunanda/kasal ko'chat: ko'rmasdan aniq tashxis YO'Q — belgilar bo'yicha ehtimollar web_search MANBA bilan; kimyoviy vosita dozasi TO'QILMAYDI, yorliqdagi ko'rsatma aytiladi."],
  seedling_buy: ['open_web', "Ko'chat/urug' xaridi: OLX yoki bozor qidiruvini och, narxni sahifadan O'QI. Sotuvchini kafolatlama."],
  greenhouse_q: ['web_search', "Issiqxona: narx va farqlarni web_search MANBA bilan ayt. Qurilish narxini to'qima — material va o'lchamga bog'liq."],
  garden_calendar: ['note_add', "Bog' ish kalendari: oylar bo'yicha ro'yxat Notes ga yoziladi va yozilgani QAYTA O'QIB tasdiqlanadi. Mintaqa farqini ayt."],
  // ---- 16-to'lqin: tabiat ----
  uv_q: ['web_search', "UV indeksi: web_search MANBA bilan ayt (ob-havo sayti). Raqamni to'qima; baland bo'lsa himoya choralarini qisqa ayt."],
  outdoor_humidity_q: ['web_search', "Tashqi namlik: ob-havo manbasidan web_search bilan ayt. Mac tashqi namlikni O'LCHAY OLMAYDI — bu halol aytiladi."],
  flood_q: ['web_search', "Toshqin/sel xavfi: faqat rasmiy ogohlantirish manbasidan (favqulodda vaziyatlar xizmati) web_search bilan, MANBA bilan. Xavf haqida taxmin aytilmaydi."],
  pressure_q: ['web_search', "Havo bosimi: ob-havo manbasidan web_search bilan ayt. Bosim bilan bosh og'rig'i bog'liqligi haqida tibbiy da'vo qilinmaydi."],
  week_hot_q: ['web_search', "Haftalik harorat: prognozni web_search MANBA bilan ayt; prognoz o'zgarishi mumkinligini qo'shib qo'y."],
  moon_q: ['web_search', "Oy fazasi / yulduz yomg'iri: astronomik taqvimdan web_search MANBA bilan ayt. Sanani to'qima."],
  smog_q: ['web_search', "Smog/chang: havo sifati manbasidan web_search bilan ayt. «Qachon tozalanadi» — prognoz manbasi bo'lsa MANBA bilan, bo'lmasa halol «aniq aytib bo'lmaydi»."],
  // ---- 16-to'lqin: sport kuzatish ----
  match_when_q: ['web_search', "O'yin qachon/qaysi kanal: web_search MANBA bilan top. Vaqt va kanalni to'qima — o'zgaradi."],
  score_q: ['web_search', "Hisob/natija/jadval: web_search MANBA bilan ayt, qachongi natija ekanini qo'shib qo'y. Hisobni TO'QIMA."],
  player_q: ['web_search', "Futbolchi/transfer: joriy holatni web_search MANBA bilan ayt — klublar tez o'zgaradi, yoddan aytma."],
  watch_live_q: ['web_search', "Jonli efir: rasmiy translyatsiya kanalini web_search MANBA bilan top. Norasmiy/qaroqchi saytlar taklif qilinmaydi."],
  match_rules_q: ['', "Sport qoidasi savoli: qisqa, aniq javob (masalan, uzaytirilgan o'yin 2×15 daqiqa). Bilmasa web_search taklif qilinadi."],
  // ---- 16-to'lqin: bozor va kripto ----
  stock_market_q: ['web_search', "Aksiya bozori: joriy holatni web_search MANBA va sana-vaqti bilan ayt. Narx tez o'zgaradi — yoddan aytilmaydi."],
  deposit_rate_q: ['web_search', "Depozit foizi: banklar stavkasini web_search MANBA bilan ayt. «Eng foydali» deb kafolat berilmaydi — shartlarini o'qishni ayt."],
  crypto_q: ['web_search', "Kripto savoli (birja, staking, NFT, hamyon): web_search MANBA bilan ayt. Ilova moliyaviy maslahatchi EMAS — daromad kafolati yo'q, yo'qotish xavfi ochiq aytiladi."],
  inflation_q: ['web_search', "Inflyatsiya: rasmiy statistika manbasidan web_search bilan, MANBA va davr bilan ayt. Raqamni to'qima."],
  // ---- 16-to'lqin: kiyim ----
  outfit_q: ['', "Nima kiyish: avval ob-havoni tekshirish (weather/web_search) taklif qilinadi, keyin vaziyatga mos qisqa tavsiya (suhbat — ozoda klassik). Did EGASINIKI."],
  color_match_q: ['', "Rang mosligi: 2-3 mos kombinatsiya qisqa aytiladi (ko'k shimga oq/krem/kulrang). Qat'iy qoida emas, tavsiya ekani aytiladi."],
  clothes_care_q: ['web_search', "Kiyim parvarishi (jun yuvish, jinsi, saqlash, g'ijim, tufli): yorliqdagi belgiga qarashni ayt; usulni web_search MANBA bilan tasdiqla. Mato zarari kafolati yo'q — ko'rinmas joyda sinash."],
  clothes_pick_q: ['', "Kiyim tanlash (kurtka, poyabzal o'lchami, forma, sport kiyimi, atir): nimaga qarashni qisqa ayt; o'lchamni kafolatlama — qaytarish sharti bor do'kondan olishni ayt."],
  style_q: ['', "Uslub savoli (kapsula garderob, soat qaysi qo'lda): qisqa javob; qat'iy qoida yo'qligi, qulaylik muhimligi aytiladi."],
  // ---- 16-to'lqin: o'zbek tili va madaniyat ----
  proverb_q: ['', "Maqol/bayt ma'nosi: qisqa tushuntiriladi; mumtoz matn (g'azal) bo'lsa so'zma-so'z va majoziy ma'no ajratiladi. Ishonchsiz talqinda halol «boshqa talqinlar ham bor» deyiladi."],
  uz_culture_q: ['web_search', "Madaniyat savoli (navro'z, sumalak, milliy libos, qadimgi o'yinlar, dasturxon odobi): qisqa javob; sana/fakt kerak bo'lsa web_search MANBA bilan. Odat hududga qarab farq qilishi aytiladi."],
  word_origin_q: ['web_search', "So'z etimologiyasi: web_search MANBA bilan ayt; ishonchli manba topilmasa «aniq manba topilmadi» deb halol ayt — kelib chiqishni to'qima."],
  uz_spelling_q: ['', "Imlo savoli: joriy lotin imlosi bo'yicha to'g'ri variant aytiladi; ikkilanish bo'lsa imlo lug'atini tekshirish taklif qilinadi."],
  names_list: ['web_search', "Ismlar ro'yxati: ma'nosi bilan 5-10 variant web_search MANBA bilan. Tanlov EGASINIKI."],
  riddle_q: ['', "Topishmoq/tez aytish: bitta beriladi, javob so'ralganda aytiladi (darhol ochilmaydi). Bolaga mos, sodda til."],
  uz_food_q: ['web_search', "Milliy taom retsepti: web_search MANBA bilan top va qisqa qadamlar ayt. «To'g'risi» oilaga qarab farq qiladi — buni ayt."],
  // ---- 16-to'lqin: periferiya ----
  scanner_trouble: ['', "Skaner ishlamayapti: qadamlar qisqa (kabel/quvvat, System Settings › Printers & Scanners da ko'rinishi, qayta ulash, drayver). «Tuzatdim» faqat natija tasdiqlanganda."],
  monitor_color_q: ['', "Monitor rangi g'alati: tekshirish qadamlari (kabelni qayta ulash, boshqa port, Displays › Color profili, Night Shift o'chiq). Apparat nosozligini kafolat bilan aytma."],
  mouse_jump_q: ['', "Sichqoncha sakrayapti: sabablarni tekshirish qadamlari (yuza/kovrik, sensor tozalash, batareya, Bluetooth qayta ulash, boshqa port). Natijani so'rab tasdiqlash."],
  usb_hub_q: ['', "USB xab o'lik: qadamlar (boshqa portga ulash, quvvatli xabmi, system_profiler USB da ko'rinishi, boshqa kabel). Apparat aybini kafolatlama."],
  tablet_trouble: ['', "Grafik planshet ishlamayapti: qadamlar (drayver o'rnatilganmi, Input Monitoring/Accessibility ruxsati — bo'limni ochib berish mumkin, qayta ulash, ilovada qurilma tanlanganmi). Ruxsatni EGASI bosadi."],
  ink_change_q: ['web_search', "Siyoh/kartrij almashtirish: printer modeliga mos qo'llanmani web_search MANBA bilan top va qadamlarni ayt. Model noma'lum bo'lsa avval so'ra."],
  driver_q: ['web_search', "Drayver: FAQAT ishlab chiqaruvchining rasmiy saytidan web_search bilan top va havola ber. Notanish saytdan drayver TAKLIF QILINMAYDI — xavfsizlik."],
  device_test_q: ['', "Kabel/qurilma aybini aniqlash: istisno usuli qisqa (boshqa kabel, boshqa port, boshqa qurilmada sinash). Natijasiz hukm chiqarilmaydi."],
  print_queue_fix: ['printers', "Chop etish navbati qotgan: printers bilan navbatni ko'r, kerak bo'lsa cancel_prints bilan tozalab qayta yuborishni taklif qil. «Chop etildi» faqat navbat bo'shaganda."],
  // ---- 16-to'lqin: mehnat huquqi ----
  labor_q: ['web_search', "Mehnat huquqi savoli (ta'til, kasallik varaqasi, sinov muddati, ortiqcha ish, bo'shatish, stavka, pensiya, nafaqa, inspeksiya, safar, bayram to'lovi, tungi ish): Mehnat kodeksi va rasmiy manbadan web_search bilan top, MANBA bilan ayt. Ilova YURIST EMAS — murakkab holatda mutaxassisga yo'naltir; modda raqami va summani TO'QIMA."],
  // ---- 17-to'lqin: qurilish ----
  paint_calc_q: ['', "Bo'yoq hisobi: formulani ayt (devor maydoni × qavat soni × bankadagi sarf m²/litr) va hisoblab ber; aniq sarf BO'YOQ BANKASIDA yozilganini ayt — raqamni kafolatlama."],
  build_pick_q: ['web_search', "Qurilish materiali tanlash (bo'yoq, sement, tom, laminat): web_search MANBA bilan 2-3 variant. «Eng yaxshisi» kafolati yo'q — sharoitga bog'liq."],
  find_master: ['open_web', "Usta/santexnik/elektrik topish: OLX xizmatlar qidiruvini och — sharh va narxni sahifadan o'qi. Ustani kafolatlama; oqava/gaz kabi shoshilinchda avvalo jo'mrakni yopish kabi birinchi chorani ayt."],
  build_how_q: ['web_search', "Ta'mir usuli (oboyi, laminat, yoriq, eshik, radiator): qadamlarni web_search MANBA bilan ayt. ELEKTR va GAZ ishlariga o'zi urinmaslikni, mutaxassis chaqirishni ayt."],
  build_price_q: ['web_search', "Ta'mir narxi/muddati: e'lon saytlaridan oraliq web_search MANBA bilan. Aniq narx ustaga va materialga bog'liq — kafolat yo'q."],
  repair_plan: ['note_add', "Remont rejasi/materiallar ro'yxati: Notes ga yoziladi va QAYTA O'QIB tasdiqlanadi. Miqdorlar taxminiy ekani aytiladi."],
  // ---- 17-to'lqin: qariya parvarishi ----
  med_schedule: ['reminder_add', "Dori jadvali: har dori uchun takrorlanuvchi eslatma qo'yiladi va QAYTA O'QIB tasdiqlanadi. Dori nomi va vaqti EGASIDAN — to'qilmaydi; doza o'zgartirish SHIFOKOR ishi."],
  sugar_diary: ['note_add', "Qand/bosim kundaligi: Notes da sana-vaqt bilan yoziladi. Ko'rsatkichlar EGASIDAN olinadi; tahlil va xulosa SHIFOKORNIKI — ilova tashxis qo'ymaydi."],
  bp_danger_q: ['web_search', "Bosim xavfi: umumiy me'yorni ishonchli tibbiy manbadan web_search MANBA bilan ayt; shaxsiy norma shifokorniki. Juda baland/past bo'lsa shifokorga, keskin yomonlashuvda tez yordamga yo'naltir."],
  emergency_when_q: ['', "Tez yordamni qachon chaqirish: xavfli belgilar qisqa ro'yxati (hushdan ketish, ko'krak og'rig'i, bir tomon falaji, kuchli nafas qisishi) va SHUBHADA DARHOL 103 — kutmaslik. Bu tibbiy maslahat emas, umumiy yo'riq."],
  memory_decline_q: ['', "Xotira pasayishi: ilova tashxis QO'YMAYDI — xavotirli belgilarni qisqa aytadi (kundalik ishlarni unutish, adashish, takror savollar) va nevrolog ko'rigiga yo'naltiradi."],
  elder_phone_q: ['web_search', "Keksalarga telefon: katta tugma/ekran, sodda menyu mezonlari bilan web_search MANBA bilan variantlar. Kafolat yo'q."],
  elder_exercise_q: ['web_search', "Qariyalar mashqi: yengil mashqlarni ishonchli manbadan web_search bilan; boshlashdan oldin shifokor bilan maslahatni ayt — ilova shifokor emas."],
  elder_social_q: ['web_search', "Keksalarga xizmat (nogironlik aravasi, hamshira, pensiya kartasi, davlat yordami): tartibni rasmiy manbadan web_search MANBA bilan ayt. Shart va summalarni TO'QIMA."],
  drug_interact_q: ['web_search', "Dori o'zaro ta'siri: ilova buni ISHONCHLI tekshira olmaydi — halol ayt; umumiy ma'lumot web_search MANBA bilan, yakuniy javob SHIFOKOR yoki FARMATSEVTNIKI. Dori ichish/tashlash maslahati berilmaydi."],
  // ---- 17-to'lqin: chorvachilik ----
  poultry_q: ['web_search', "Parranda (tovuq, jo'ja, kurka): parvarish va yem savollariga web_search MANBA bilan javob. Kasallik tashxisi veterinarniki; daromad kafolati yo'q."],
  cattle_q: ['web_search', "Yirik mol (sigir, qo'y): boqish, bo'g'ozlik belgisi, molxona — web_search MANBA bilan. Veterinar ko'rigisiz tashxis yo'q."],
  livestock_price_q: ['web_search', "Mol/yem bozori narxi: e'lon saytlari va bozor xabarlari web_search MANBA bilan, sana bilan. Narxni to'qima — bozorga qarab farq qiladi."],
  livestock_vet_q: ['web_search', "Mol kasalligi: BELGILARNI aytib veterinarga murojaatni ko'rsat (tuman veterinariya bo'limi) — web_search MANBA bilan. Davolashni o'zi buyurmaydi."],
  farm_biz_q: ['web_search', "Fermerlik hisobi (apparat, kredit, foyda): shart va dasturlarni rasmiy manbadan web_search MANBA bilan. «Foydali» kafolati yo'q — hisob taxminiy."],
  // ---- 17-to'lqin: onlayn kurs ----
  course_pick_q: ['web_search', "Kurs tanlash: maqsad va darajaga mos 2-3 variant web_search MANBA bilan (narx, davomiylik). «Ish topasiz» kafolati yo'q."],
  course_q: ['web_search', "Kurs savoli (chegirma, sertifikat qiymati, diplom tan olinishi, pul qaytarish): web_search MANBA bilan; platforma qoidasini to'qima — rasmiy sahifaga yo'naltir."],
  cert_resume_q: ['', "Sertifikat rezyumeda: qayerga yozish qisqa aytiladi (Education/Certifications bo'limi, yili bilan). Yolg'on malaka qo'shish taklif qilinmaydi."],
  learn_code_q: ['', "Dasturlashni o'rganish: real muddat oralig'i (maqsadga qarab oylar), mashq joylari va mentor topish yo'llari qisqa. «N oyda ishga kirasiz» kafolati yo'q."],
  speed_watch_q: ['', "Darsni tez ko'rish: qisqa javob — mumkin, tushunishga qarab 1.25–1.5×; kod yozish darslarida sekinroq ma'qul. Qat'iy qoida emas."],
  // ---- 17-to'lqin: blogerlik ----
  monetize_q: ['web_search', "Monetizatsiya shartlari: joriy talablarni rasmiy manbadan web_search MANBA bilan ayt — raqamlar o'zgarib turadi, yoddan aytilmaydi. Daromad kafolati yo'q."],
  thumbnail_q: ['', "Preview/muqova: qisqa mezonlar (yirik yuz yoki obyekt, 3-4 so'z matn, kontrast rang, 1280×720). «Albatta bosishadi» deyilmaydi."],
  tg_grow_q: ['', "Telegram kanal o'stirish: halol yo'llar qisqa (muntazam post, o'zaro reklama, foydali kontent); bot-obunachi sotib olish TAVSIYA ETILMAYDI — zarari aytiladi."],
  video_seo_q: ['', "Video SEO: tavsif tuzilmasi qisqa (birinchi 2 qator muhim, kalit so'zlar tabiiy, taymkodlar). Kalit so'z to'ldirish (spam) tavsiya etilmaydi."],
  blog_gear_q: ['web_search', "Blog texnikasi: arzon boshlanish variantlari web_search MANBA bilan (telefon ham yetarli ekanini ayt). Kafolat yo'q."],
  live_prep_q: ['', "Jonli efir tayyorgarligi: qisqa ro'yxat (internet tezligi, yorug'lik, reja, sinov efiri). Texnik uzilish ehtimoli borligini ayt."],
  competitor_channel: ['open_web', "Raqobatchi kanallar: YouTube qidiruvini ochib ko'rsatkichlarni SAHIFADAN o'qi (obunachi, ko'rish). Raqam to'qilmaydi; nusxalash emas, o'rganish ekani aytiladi."],
  intro_q: ['', "Intro: qisqa javob — 3-5 soniyadan oshmasin yoki umuman kerak emas (tomoshabin kutmaydi). Qat'iy qoida emas."],
  // ---- 17-to'lqin: oshxona amaliyoti ----
  cook_temp_q: ['web_search', "Pishirish harorati/vaqti: web_search MANBA bilan ayt (masalan, tovuq to'liq pishgani ichki haroratdan bilinadi). Xom go'sht xavfi haqida qisqa eslatma."],
  food_storage_q: ['web_search', "Saqlash muddati (muzlatish, ochilgan mahsulot): web_search MANBA bilan ayt; shubhali hid/ko'rinishda ISTE'MOL QILMASLIKNI ayt — muddat kafolat emas."],
  kitchen_clean_q: ['', "Oshxona tozalash (muzlatkich hidi, idish dog'i): oddiy uy vositalari (soda, sirka) qisqa aytiladi; kimyoviylarni ARALASHTIRMASLIK ogohlantiriladi."],
  cook_how_q: ['web_search', "Oshxona usuli (charxlash, yopishish, yog' qayta ishlatish, sterilizatsiya, mikroto'lqin taqiqlari, idish xavfsizligi, tuz miqdori): web_search MANBA bilan qisqa; sog'liq da'volari manbasiz aytilmaydi."],
  // ---- 17-to'lqin: maktab ----
  school_routine: ['note_add', "Bola kun tartibi: yoshiga mos reja Notes ga yoziladi va QAYTA O'QIB tasdiqlanadi. Qat'iy emas — oilaga moslab o'zgartirishni ayt."],
  tutor_q: ['', "Repetitor kerakmi: qisqa mezonlar (aniq fan ortda, maktab yordami yetmasa) va tanlash yo'li. Qaror OTA-ONANIKI."],
  exam_kid_q: ['', "Bolani imtihonga tayyorlash: qisqa reja (kichik bo'laklar, takror, uyqu, qo'rqitmaslik). Natija kafolatlanmaydi."],
  school_pick_q: ['', "Maktab tanlash: mezonlar qisqa (masofa, o'qituvchilar, sinf hajmi, muhit). Bitta maktabni reklama qilmaydi."],
  kundalik_check: ['open_web', "Baholar: kundalik.uz ni och — kirishni EGASI qiladi, baholar SAHIFADAN o'qiladi. Baho to'qilmaydi."],
  kid_motivate_q: ['', "O'qishga qiziqtirish: amaliy yo'llar qisqa (qiziqishiga bog'lash, kichik maqsad, ibrat, telefon vaqtini kelishish). Ayblash ohangisiz; har bola har xil ekani aytiladi."],
  // ---- 17-to'lqin: mehmonxona ----
  hotel_book: ['open_web', "Mehmonxona bron: qidiruv saytini och (Booking/mahalliy) — tanlov va TO'LOVNI EGASI qiladi. «Bron qildim» deyilmaydi — sahifa ochildi deyiladi."],
  hotel_q: ['web_search', "Mehmonxona savoli (Booking ishlashi, check-in, hujjat, karta, last minute): web_search MANBA bilan; qoida mehmonxonaga qarab farq qilishini ayt."],
  hotel_pick_q: ['open_web', "Joy tanlash (oilaviy, tog', sanatoriy): qidiruvni ochib variantlarni SAHIFADAN o'qi — reyting va narx to'qilmaydi."],
  hotel_check_q: ['open_web', "Bron sharti (nonushta, depozit): mehmonxona sahifasini ochib shartni SAHIFADAN o'qi; topilmasa «sahifada ko'rsatilmagan — mehmonxonadan so'rang» de."],
  // ---- 17-to'lqin: kommunal ----
  outage_q: ['web_search', "Svet/suv/isitish jadvali: rasmiy e'lon manbasidan web_search MANBA bilan; e'lon topilmasa halol «rasmiy e'lon topilmadi» de — vaqtni to'qima."],
  utility_complaint: ['web_search', "Kommunal shikoyat: qaysi idoraga va qanday murojaat qilishni rasmiy manbadan web_search MANBA bilan ayt (call-markaz raqamlari)."],
  utility_rule_q: ['web_search', "Kommunal qoida (chiqindi to'lovi, hisoblagich): rasmiy manbadan web_search MANBA bilan. Majburiylikni to'qima."],
  power_quality_q: ['', "Kuchlanish past/svet tez o'chadi: qisqa — qimmat texnikani stabilizatorsiz ulamaslik, rasmiy shikoyat yo'li. Elektr ishiga o'zi urinmaslik ogohlantiriladi."],
  energy_save_q: ['', "Elektr/gaz tejash: amaliy ro'yxat qisqa (LED, rejim, izolyatsiya). «N foiz tejaysiz» kafolati yo'q."],
  gas_safety_q: ['', "Gaz bosimi tushganda: XAVFSIZLIK birinchi — o'zi sozlamaslik, ochiq olovni tekshirmaslik, gaz xizmatiga qo'ng'iroq (104). Gaz hidi bo'lsa darhol deraza ochib chiqish va 104."],
  // ---- 17-to'lqin: iPhone ----
  ios_update_q: ['', "iOS yangilash: qisqa javob — xavfsizlik tuzatishlari uchun foydali; eski modelda sekinlashish mumkinligi halol aytiladi. Yangilashni TELEFONDA EGASI bosadi."],
  iphone_slow_q: ['', "iPhone sekin: qadamlar qisqa (qayta yoqish, xotira bo'shatish, fon yangilanishlarni o'chirish, batareya holati). «Yangiday bo'ladi» kafolati yo'q."],
  screen_protect_q: ['', "Ekran himoyasi: qisqa — oddiy foydalanishda foydali, sifatli oyna tanlash mezonlari. Majburiy emas."],
  iphone_repair_q: ['web_search', "iPhone ta'mir narxi: rasmiy va mahalliy servislar oralig'ini web_search MANBA bilan. Norasmiy ehtiyot qism xavfi aytiladi; narx to'qilmaydi."],
  siri_uz_q: ['', "Siri tili: o'zbekcha RASMIY qo'llab-quvvatlanmaydi — halol ayt; qaysi tillarda ishlashini va bu ilova o'zbekcha tushunishini ayt."],
  iphone_how_q: ['', "iPhone sozlamasi (joylashuv, Screen Time, Wallet, AirDrop, dual SIM, originallik): qadamlarni ANIQ ayt — lekin bosishni TELEFONDA EGASI qiladi, Mac'dan iPhone sozlamasi o'zgartirilmaydi. Originallik: sozlamalardagi seriya raqamini Apple saytida tekshirish."],
  // ---- 17-to'lqin: iste'molchi huquqi ----
  consumer_q: ['web_search', "Iste'molchi huquqi (qaytarish, almashtirish, kafolat, chek yo'q, ekspertiza, sud po'pisasi): umumiy tartibni rasmiy manbadan web_search MANBA bilan ayt. Ilova YURIST EMAS — muddat/modda to'qilmaydi, murakkab holatda yuristga yo'naltiriladi."],
  fraud_report: ['web_search', "Firibgarlik: rasmiy murojaat yo'lini web_search MANBA bilan ayt (IIV kiberxavfsizlik, bank). Pulni qaytarish kafolati yo'q; dalillarni (chek, yozishma) saqlashni ayt."],
  service_complaint: ['', "Xizmatdan shikoyat (taksi, yetkazib berish): avval ilovaning O'Z shikoyat bo'limi (safar tarixi › yordam), keyin rasmiy idora. Shikoyat matnini yozib berish taklif qilinadi — faktlar EGASIDAN."],
  // ---- 18-to'lqin: chaqaloq ----
  baby_milestone_q: ['', "Bola rivoji bosqichlari (emaklash, yurish): o'rtacha oy oralig'ini ayt va har bola har xil ekanini qo'sh. Xavotirda pediatr ko'rigi — ilova tashxis qo'ymaydi."],
  baby_feed_q: ['web_search', "Chaqaloq ovqatlanishi (qo'shimcha ovqat qachon, emizikli ona parhezi, aralashma tanlash): ishonchli tibbiy manbadan web_search MANBA bilan; yakuniy qaror PEDIATRNIKI. Brend reklama qilinmaydi."],
  baby_fever_q: ['', "Bola isitmasi: umumiy chegara aytiladi (38 dan yuqorida pediatrga, 3 oydan kichikda har qanday isitmada DARHOL), talvasa/bo'shashishda 103. Bu tibbiy maslahat emas, umumiy yo'riq; dori doza buyurilmaydi."],
  baby_sleep_q: ['web_search', "Chaqaloq uyqusi (qancha uxlaydi, uxlatish usullari): yoshga mos me'yorni web_search MANBA bilan; har bola farq qiladi, kafolat yo'q."],
  baby_care_q: ['web_search', "Chaqaloq parvarishi (cho'miltirish, tagliklar tanlash, vazn kuzatish): web_search MANBA bilan qisqa qadamlar; vazn jadvali pediatr nazoratida o'qiladi, 'normal/normal emas' hukmi ilovaniki emas."],
  doctor_home_q: ['web_search', "Shifokorni uyga chaqirish: poliklinika va xususiy xizmat tartibini web_search MANBA bilan ayt. Narx va shartlarni to'qima."],
  baby_schedule: ['note_add', "Chaqaloq ovqatlanish/kun jadvali: Notes ga yoziladi va QAYTA O'QIB tasdiqlanadi. Yosh va vaqtlar EGASIDAN; jadval taxminiy, pediatr bilan moslashtiriladi."],
  // ---- 18-to'lqin: chet el safari ----
  flight_deal_q: ['', "Arzon aviabilet: halol maslahat — oldindan olish, moslashuvchan sanalar, narx kuzatuv; 'eng arzon kun' afsonasiga kafolat berilmaydi. Qidirishni xohlasa aviasales kabi sayt ochib beriladi."],
  travel_q: ['web_search', "Safar savoli (sug'urta kerakmi, bola bilan chiqish hujjatlari, qo'shni davlatga mashinada, rasmiy ishlashga borish): rasmiy manbadan web_search MANBA bilan. Qoida o'zgarib turadi — sana bilan ayt, migratsiya masalasida rasmiy idoraga yo'naltir."],
  first_flight_q: ['', "Birinchi parvoz: qadamlar qisqa (ro'yxatdan o'tish, bagaj topshirish, tekshiruv, gate). Xalqaroga 3 soat, ichkiga 2 soat oldin kelish tavsiyasi — aeroportga qarab farq qiladi."],
  visa_howto_q: ['web_search', "Viza (shengen olish, rad javobi): tartib va sabablarni rasmiy manbadan web_search MANBA bilan. Viza kafolatini HECH KIM bera olmaydi — 'kafolatli viza' xizmatlaridan ehtiyot bo'lishni ayt."],
  ticket_refund_q: ['web_search', "Aviabilet qaytarish: tarif turiga bog'liq — aviakompaniya qoidasini web_search MANBA bilan; kasallikda spravka bilan imtiyoz bo'lishi mumkinligini ayt, kafolat yo'q."],
  // ---- 18-to'lqin: bank ----
  card_blocked: ['', "Karta bloklandi: qadamlar — bank ilovasida blokdan chiqarish yoki kartadagi raqamga qo'ng'iroq. PIN/SMS kodni HECH KIMGA aytmaslik ogohlantiriladi; ilova karta ma'lumotini so'ramaydi."],
  wrong_transfer_q: ['', "Noto'g'ri o'tkazma: DARHOL bankka murojaat (ilova chat yoki call-markaz), chek raqamini saqlash. Qaytarish oluvchining roziligiga bog'liq — kafolat berilmaydi."],
  loan_q: ['web_search', "Kredit savoli (olish sharti, yana kredit, muddatidan oldin yopish, ipoteka, kredit tarixi): umumiy tartibni web_search MANBA bilan ayt. Stavka va shartlar bankda — 'berishadi' kafolati yo'q, ilova moliyaviy maslahatchi emas."],
  deposit_q: ['', "Omonat: foyda formulasini ayt (summa × yillik stavka × muddat) va misolda hisobla; omonat vs jamg'arma farqini qisqa tushuntir. Aniq stavka bankda — raqam to'qilmaydi."],
  card_service_q: ['web_search', "Karta xizmati (chet el kartasi, onlayn ochish, bolaga karta, o'tkazma limiti): bank shartlarini web_search MANBA bilan; bankka qarab farq qiladi."],
  atm_swallow_q: ['', "Bankomat kartani/pulni yutdi: joyidan uzoqlashmaslik, bankomatdagi bank raqamiga qo'ng'iroq, chek/vaqtni yozib olish. Pul odatda inkassatsiyada qaytariladi — muddat bankniki."],
  card_fraud_q: ['', "Kartadan pul o'g'irlandi: DARHOL kartani bloklash (ilova yoki call-markaz), bankka yozma da'vo, IIV kiberxavfsizlikka murojaat. Qaytarish kafolati yo'q — tezlik muhim."],
  bank_fee_q: ['web_search', "Bank taqqoslash (komissiya, valyuta kursi): joriy ko'rsatkichlarni web_search MANBA bilan, sana bilan. Kurs va tariflar kuniga o'zgaradi — yoddan aytilmaydi."],
  nfc_pay_q: ['', "Telefon orqali to'lov: qadamlar aytiladi (bank ilovasida kartani NFC/to'lov xizmatiga qo'shish) — lekin TELEFONDA EGASI bosadi, Mac'dan telefon sozlanmaydi."],
  bank_app_q: ['', "Bank ilovasiga kirolmaslik: parolni tiklash (SMS orqali), ilovani yangilash, call-markaz. PAROL va SMS kod hech kimga, shu jumladan bu ilovaga ham aytilmaydi."],
  // ---- 18-to'lqin: baliq ----
  fishing_prep_q: ['', "Baliq ovi tayyorgarligi: ro'yxat qisqa (qarmoq, xo'rak, ruxsatnoma, suv, quyoshdan himoya); ovlangan baliqni muzli idishda tashish va tez tozalash aytiladi."],
  fishing_where_q: ['web_search', "Qayerda ovlash mumkin: pullik hovuz va ruxsat etilgan suvliklarni web_search MANBA bilan. Joy va narx o'zgaradi — to'qilmaydi."],
  fishing_season_q: ['web_search', "Ov mavsumi va taqiqlar (urchish davri, tungi ov, qish): rasmiy qoidani web_search MANBA bilan ayt — jarima bo'lmasligi uchun rasmiy manba muhim."],
  bait_q: ['', "Xo'rak: baliq turiga mos keng tarqalgan xo'raklar qisqa (sazanga makka, qurt, boyla). Kafolat yo'q — joy va faslga bog'liq."],
  fishing_gear_q: ['', "Jihoz savoli (spinning vs oddiy qarmoq, echolot arziydimi): farqni halol tushuntir; qimmat jihoz baliqni kafolatlamasligini ayt."],
  aquarium_q: ['', "Akvarium (nima kerak, suv almashtirish, ovqatlantirish, filtr, kasal baliq, boshlovchiga qaysi tur): asosiy qoidalar qisqa — haftasiga qisman suv almashtirish, kuniga 1-2 marta oz-oz ovqat. Kasallikda aniq tashxis mutaxassisniki."],
  fish_biz_q: ['web_search', "Baliqchilik biznesi: boshlang'ich talablar va qo'llab-quvvatlashni web_search MANBA bilan. Foyda kafolati yo'q — hisob taxminiy."],
  // ---- 18-to'lqin: kitob ----
  book_pick_q: ['', "Kitob tavsiyasi (o'zini rivojlantirish, biznes, detektiv, bolalarga ertak): 2-3 taniqli nom janrga mos aytiladi, qisqa sabab bilan. Did'ga bog'liq ekani aytiladi."],
  book_trend_q: ['web_search', "Yilning mashhur kitoblari: web_search MANBA bilan ro'yxat — yoddan 'top' to'qilmaydi."],
  ebook_q: ['web_search', "Elektron kitob qayerdan: QONUNIY manbalar web_search MANBA bilan (asaxiy, kitobxon kabi). Piratlik saytlar tavsiya etilmaydi."],
  read_habit_q: ['', "O'qish odati (odat qilish, tashlab qo'yish, tez o'qish, audiokitob foydasi, qog'oz vs elektron): amaliy maslahat qisqa — kichik kunlik maqsad, qiziq joydan boshlash; audiokitob ham o'qish hisobi, format didga bog'liq. Kafolat yo'q."],
  bookstore_near: ['open_web', "Kitob do'koni: xarita qidiruvi ochiladi — manzil va ish vaqti SAHIFADAN o'qiladi, to'qilmaydi."],
  reading_diary: ['note_add', "Kitobxonlik kundaligi: Notes da sarlavha, muallif, sana ustunlari bilan ochiladi va QAYTA O'QIB tasdiqlanadi."],
  library_q: ['web_search', "Kutubxona a'zoligi: tartibni web_search MANBA bilan ayt (milliy kutubxona, mahalliy AKM). Shartlarni to'qima."],
  memorize_q: ['', "Yod olish (she'r, matn): usullar qisqa — bo'laklab, ovoz chiqarib, interval takror, yozib ko'rish. Tezlik kishiga bog'liq."],
  // ---- 18-to'lqin: til o'rganish ----
  lang_plan: ['note_add', "Kunlik til rejasi: Notes ga daraja va vaqtga mos reja yoziladi va QAYTA O'QIB tasdiqlanadi. Muddat kafolati yo'q."],
  lang_method_q: ['', "Til o'rganish usuli (kuniga qancha vaqt, so'z yodlash, talaffuz, chet tilida o'ylash, ilova bilan o'rganish): amaliy javob qisqa — muntazamlik miqdordan muhim, interval takror, ovozli mashq. 'N oyda bilasiz' kafolati yo'q."],
  ielts_q: ['web_search', "IELTS: bo'lim bo'yicha tayyorlanish va rasmiy resurslarni web_search MANBA bilan. Bal kafolati yo'q — 'kafolatli bal' kurslaridan ehtiyot."],
  eng_level_q: ['', "Til darajasini aniqlash: bepul onlayn testlar borligini ayt (masalan EF SET) va A1-C2 shkalasini qisqa tushuntir. Rasmiy daraja faqat rasmiy imtihonda."],
  speaking_partner_q: ['', "Gaplashish sherigi: yo'llar qisqa — til almashinuv ilovalari, speaking klublar, onlayn guruhlar. Notanish bilan muloqotda shaxsiy ma'lumotni bermaslik eslatiladi."],
  other_lang_q: ['web_search', "Boshqa til (koreys qiyinmi, arab qayerda o'rganiladi, nemis kerakmi): web_search MANBA bilan; 'qiyin/oson' nisbiy ekani, maqsadga bog'liqligi halol aytiladi."],
  // ---- 18-to'lqin: uy xavfsizligi ----
  home_lock_q: ['web_search', "Mexanik himoya (qulf, temir eshik, panjara): turlar va narx oralig'ini web_search MANBA bilan. O'rnatish ustaga — kafolat yo'q. Panjara majburiyati yo'q, yong'inda chiqish yo'lini to'sib qo'ymaslik eslatiladi."],
  home_cam_q: ['web_search', "Kamera/kuzatuv (kamerali eshik ko'zi, yozuv saqlanishi, telefondan kuzatish): imkoniyatlarni web_search MANBA bilan; qo'shnining hududini yozish mumkin emasligi eslatiladi."],
  fire_safety_q: ['', "Yong'in xavfsizligi (o't o'chirgich turi, tutun datchigi joyi, eski simlar): qisqa — uyga kukunli o't o'chirgich, datchik shiftda yotoq va oshxona yo'lagida; eski simlarda elektrik ko'rigi SHART, o'zi ochmaslik."],
  gas_sensor_q: ['', "Gaz sensori: gaz uskunasi bor xonaga, metan uchun shiftga yaqin o'rnatiladi; o'rnatishni mutaxassis qilgani ma'qul. Sensor 104 ni almashtirmaydi."],
  home_away_q: ['', "Safar oldidan uy himoyasi: ro'yxat qisqa — gaz/suvni yopish, ishonchli qo'shniga aytish, taymerli chiroq, ijtimoiy tarmoqda e'lon qilmaslik."],
  burglar_q: ['', "Uyda o'g'ri: XAVFSIZLIK birinchi — qarshilik qilmaslik, iloji bo'lsa xavfsiz xonaga/tashqariga chiqish va DARHOL 102. Mol-mulk jondan qimmat emas."],
  domofon_q: ['', "Domofon ishlamayapti: uy boshqaruvchisi yoki domofon xizmat ko'rsatuvchisiga murojaat — eshikdagi stikerda raqami bo'ladi. O'zi ochib ko'rmaslik ma'qul."],
  safe_q: ['web_search', "Seyf tanlash: hajm, o'rnatish turi (devor/pol), sertifikat darajasini web_search MANBA bilan. Seyf ham mutlaq himoya emasligi halol aytiladi."],
  kids_alone_q: ['', "Bola uyda yolg'iz: qoidalar qisqa — eshikni hech kimga ochmaslik, gaz/olov yoqmaslik, ota-ona raqami yodda, 101/102/103 ni bilish. Yosh chegarasi oilaniki."],
  home_insurance_q: ['web_search', "Uy sug'urtasi (o'g'irlik, yong'in): shartlar va kompaniyalarni web_search MANBA bilan. To'lov shartlari shartnomada — kafolat berilmaydi."],
  neighbor_watch_q: ['', "Qo'shnichilik qo'riqlovi va mahalla posboni: qo'shnilar bilan navbatchilik/ogohlantirish guruhini kelishish mumkinligi, posbon raqamini mahalla fuqarolar yig'inidan olish aytiladi."],
  // ---- 18-to'lqin: soch/teri parvarishi ----
  hair_loss_q: ['web_search', "Soch to'kilishi (kal bo'lish, vitamin, soch ekish narxi): umumiy sabablar web_search MANBA bilan; davomli to'kilishda TRIXOLOG/dermatolog ko'rigi — ilova tashxis qo'ymaydi, dori buyurmaydi. Ekish narxini klinika aytadi."],
  shampoo_q: ['web_search', "Shampun tanlash: soch turiga mos tarkib mezonlarini web_search MANBA bilan; brend reklama qilinmaydi, kafolat yo'q."],
  barber_near: ['open_web', "Sartaroshxona: xarita qidiruvi ochiladi — reyting va manzil SAHIFADAN o'qiladi."],
  beard_care_q: ['', "Soqol parvarishi: qisqa — yumshoq yuvish, moy/balzam, muntazam tekislash. Majburiy mahsulot yo'q."],
  dandruff_q: ['', "Qazg'oq: qazg'oqqa qarshi shampun (tarkibida ketokonazol/sink kabi), issiq suvdan saqlanish; o'tmasa dermatolog. Ilova davolamaydi."],
  hair_care_q: ['', "Soch parvarishi (necha kunda yuvish, bo'yash zarari, oqarish, bola sochini birinchi oldirish, uyda mashinka bilan olish): halol javoblar — yuvish soch turiga bog'liq, tez-tez bo'yash quritadi, oqarish asosan genetika, 'birinchi yoshda oldirish' tibbiy talab emas."],
  hair_style_q: ['web_search', "Soch turmagi modasi: joriy uslublarni web_search MANBA bilan; yuz shakliga mosligi sartarosh maslahati."],
  skin_care_q: ['', "Teri parvarishi (quruq yuz, yorilgan lab, qishda qo'l terisi): oddiy choralar — namlovchi krem, ko'p suv, qishda qo'lqop; yomonlashsa dermatolog. Ilova tashxis qo'ymaydi."],
  teeth_whiten_q: ['', "Tish oqartirish: xavfsizligi usulga bog'liq — stomatolog nazoratidagi usullar ma'qul, uy kislotali usullari emalga zarar berishi mumkin. Avval stomatolog ko'rigi."],
  // ---- 18-to'lqin: mehmon kutish ----
  guest_table_q: ['', "Dasturxon tuzish (nima qo'yiladi, tartibi, issiq ovqatdan oldin nima): o'zbekona tartib qisqa — avval non, shirinlik, meva, choy; keyin yengil taom, so'ng asosiy ovqat. Qat'iy qoida emas, oilaga qarab."],
  osh_calc_q: ['', "Osh hisobi va damlash: kishi boshiga ~100-120 g guruch hisobidan hisoblab ber; katta qozonda nisbat (guruch-sabzi-go'sht teng atrofida) va asosiy bosqichlar qisqa. Ta'm ustaga bog'liq — kafolat yo'q."],
  guest_list: ['note_add', "Mehmon kutish ro'yxati: Notes ga xarid va ishlar ro'yxati yoziladi va QAYTA O'QIB tasdiqlanadi."],
  quick_guest_q: ['', "To'satdan mehmon: 15-30 daqiqalik yechimlar — choy-non-shirinlik darhol, tez salat (bahorgi, olivye tayyor bo'lsa), tuxum/kolbasa qovurma. Bor masalliqdan kelib chiqiladi."],
  guest_custom_q: ['', "Mehmon odatlari (qudalarni kutish, ketayotganda beriladigan narsa, necha soat o'tirish odobi): keng tarqalgan o'zbek odatlari aytiladi, hudud va oilaga qarab farq qilishi halol qo'shiladi — qat'iy diniy/huquqiy qoida sifatida berilmaydi."],
  decor_q: ['', "Bezash (mehmon xonasi, bayram stoli): oddiy g'oyalar — toza dasturxon, salfetka taxlash, sham/gul, issiq yorug'lik. Qimmat buyum shart emas."],
  tea_brew_q: ['', "Choy damlash: qisqa — chaynakni issiq suv bilan chayish, qaynoq suv, 3-5 daqiqa dam, 'qaytarish' odati. Did har xil."],
  guest_menu: ['note_add', "Mehmon taomnomasi: so'ralgan xillar bo'yicha taomnoma Notes ga yoziladi va QAYTA O'QIB tasdiqlanadi. Masalliq miqdorlari taxminiy."],
  feast_q: ['', "Marosim dasturxoni (iftorlik, hashar oshi): keng tarqalgan taomlar aytiladi (iftorlikda xurmo, suv, yengil taomlar; hasharda osh) — hudud odatiga qarab farq qiladi."],
  // ---- 18-to'lqin: tikuvchilik ----
  sewing_machine_q: ['web_search', "Tikuv mashinasi (uyga tanlash, jinsiga qaysi igna): mezonlarni web_search MANBA bilan — boshlovchiga oddiy mexanik yetarli, qalin matoga 90-100 igna. Brend kafolati yo'q."],
  sewing_learn_q: ['', "Tikishni o'rganish (noldan qiyinmi, qo'lda vs mashina, chok turlari): halol javob — asoslari haftalarda chiqadi; asosiy choklar (oldinga qadam, bastirma, yashirin) qisqa tushuntiriladi."],
  sew_fix_q: ['', "Mayda tikuv ishi (shim pochasini kaltalash, tugma qadash, molniya almashtirish, ipni ignaga o'tkazish): qadamlar qisqa aytiladi; molniya kabi qiyinroq ishda tikuvchiga berish ham or emasligi aytiladi."],
  machine_trouble_q: ['', "Mashina ip uzsa: tez-tez sabablar — ip noto'g'ri o'tkazilgan, taranglik baland, igna o'tmas yoki mato ignaga mos emas. Birin-ketin tekshirish aytiladi; tuzalmasa usta."],
  sewing_find_q: ['web_search', "Qayerdan topish (arzon mato, tikuvchilik kursi): bozor/do'kon va kurslarni web_search MANBA bilan. Narx to'qilmaydi."],
  fabric_calc_q: ['', "Mato hisobi (ko'ylak, bolaga ko'ylak, parda): taxminiy formulalar aytiladi — kattalar ko'ylagiga ~2-2.5 m, pardaga karniz eni × 2 burma uchun; aniq hisob andoza va mato eniga bog'liq."],
  sew_income_q: ['', "Tikib pul topish: real yo'llar qisqa — buyurtma guruhlar, OLX, kichik ta'mir xizmatlari; boshida narxni past qo'yib portfel yig'ish. Daromad kafolati yo'q."],
  craft_q: ['', "To'qish/kashta boshlash (ip tanlash, sharf, kashta): boshlovchiga qalin ip + yo'g'on spitsa/ilgak, birinchi ish sifatida sharf; kashtada tayyor sxemadan boshlash aytiladi."],
  upcycle_q: ['', "Eski kiyimni qayta tikish: g'oyalar qisqa — jinsidan sumka/shorti/fartuk, eski ko'ylakdan bolaga narsa. Murakkabi tikuvchiga."],
  // ---- 18-to'lqin: uyqu ----
  sleep_hours_q: ['', "Uyqu me'yori (kattalar, bola): umumiy tavsiya — kattalarga 7-9 soat, bolalarga yoshiga qarab ko'proq; kechki uxlash vaqti maktab yoshida 21-22 atrofida. Shaxsiy ehtiyoj farq qiladi."],
  wake_early_q: ['', "Erta turish: amaliy — yotish vaqtini asta-sekin siljitish, bir xil rejim (dam kuni ham), budilnikni uzoqqa qo'yish, ertalab yorug'lik. Bir kunda o'zgarmaydi."],
  nap_q: ['', "Kunduzgi uyqu (foydalimi, dam kuni tushgacha uxlash): qisqa 20-30 daqiqa foydali, uzun kunduzgi uyqu kechasini buzishi mumkin; dam kuni ko'p uxlash rejimni buzadi — halol ayt, ayblamasdan."],
  screen_sleep_q: ['', "Uyqudan oldin ekran: yorug'lik va qiziqtiruvchi kontent uyquni kechiktirishi aytiladi; yotishdan 30-60 daqiqa oldin qo'yish tavsiyasi. Taqiq emas, tavsiya."],
  wake_tired_q: ['', "Charchab uyg'onish (tush ko'p, ertalab bosh og'rig'i): keng tarqalgan sabablar — rejimsizlik, dim xona, xurrak/apnoe, kechki kofein; DAVOMLI bo'lsa shifokor. Ilova tashxis qo'ymaydi."],
  night_wake_q: ['', "Kechasi uyg'onib ketish: gigiyena choralari — salqin qorong'i xona, kechqurun og'ir ovqat/kofein yo'q, uyg'onganda telefonga qaramaslik. Davomli bo'lsa shifokorga."],
  caffeine_q: ['', "Kofein va uyqu (qahva ta'siri, tinchlantiruvchi damlama): kofein ta'siri 5-6 soat davom etishi, tushdan keyin kamaytirish; moychechak kabi damlamalar yengil yordam — dori emas, davo va'da qilinmaydi."],
  sleep_stress_q: ['', "Stress va uyqu: amaliy — yotishdan oldin yozib qo'yish (tashvish ro'yxati), nafas mashqi 4-7-8, ish yozishmalarini kechqurun o'chirish. Og'ir holatda mutaxassis."],
  sleep_position_q: ['', "Uyqu holati (qaysi tomonda, yostiq): halol — 'eng to'g'ri tomon' hamma uchun bitta emas; yostiq bo'yin tekis turadigan balandlikda. Og'riq davomli bo'lsa shifokor."],
  sleep_track_q: ['', "Uyqu sifatini o'lchash: soat/telefon ilovalari taxminiy o'lchashini halol ayt; eng yaxshi ko'rsatkich — kunduzi tetiklik. Tibbiy tashxis faqat somnologda."],
  // ---- 19-to'lqin: ijara/ko'chish ----
  rent_find_q: ['', "Ijara kvartira topish: aldanmaslik qoidalari — uyni SHAXSAN ko'rmasdan pul bermaslik, egalik hujjatini so'rash, shartnoma tuzish; ko'rishda beriladigan savollar (kommunal kimda, muddat, depozit). Qidirishni xohlasa OLX ochib beriladi."],
  rent_contract_q: ['web_search', "Ijara rasmiyati (shartnoma tuzish, shartnomasiz yashash xavfi, ijara solig'i): tartibni rasmiy manbadan web_search MANBA bilan. Ilova YURIST EMAS — murakkab holatda notarius/yuristga yo'naltiriladi."],
  rent_dispute_q: ['', "Ijara nizosi (haq oshirildi, depozit qaytarilmayapti, egasi xabarsiz kiradi, ijarachi qochib ketdi): birinchi tayanch SHARTNOMA ekani aytiladi; yozma murojaat, dalil saqlash, kelishmasa yurist/sud. Ilova hukm chiqarmaydi, modda to'qimaydi."],
  tenant_pick_q: ['', "Kvartirant tanlash: amaliy mezonlar — hujjat ko'rish, ish joyi, shartnoma va depozit, qo'shnilar bilan tanishtirish. Kafolat yo'q."],
  moving_list: ['note_add', "Ko'chish rejasi/ro'yxati: Notes ga qadamlar ro'yxati yoziladi va QAYTA O'QIB tasdiqlanadi."],
  moving_q: ['', "Ko'chish amaliyoti (jihozlarni o'rash, yangi uyda birinchi ishlar): qisqa maslahat — mo'rt narsalarga qog'oz/mato, qutilarga yozuv; yangi uyda avval tozalash, kommunal hisoblagichlarni yozib olish."],
  mover_find: ['open_web', "Yuk tashish: OLX xizmatlar qidiruvi ochiladi — narx va sharhlar SAHIFADAN o'qiladi, to'qilmaydi."],
  // ---- 19-to'lqin: fitnes ----
  muscle_sore_q: ['', "Mashqdan keyin og'riq: yangi yukdan keyin 1-3 kun yengil og'riq odatiy; KESKIN og'riq, shish yoki uzoq davom etsa shifokor. Ilova tashxis qo'ymaydi."],
  workout_freq_q: ['', "Mashq chastotasi va vaqti (haftada necha marta, ertalab vs kechqurun): boshlovchiga haftada 2-3 marta yetarli; vaqt — qachon muntazam qila olsa o'sha yaxshi. Qat'iy qoida emas."],
  protein_q: ['', "Oqsil kokteyli: oddiy mashqqa SHART EMAS — oddiy ovqatdan yetarli oqsil olish mumkinligi halol aytiladi; qo'shimchaga qaror shaxsiy, shubhada shifokor/dietolog."],
  pullup_q: ['', "Tortilish/otjimaniya oshirish: bosqichli yo'l — negativ tortilish, rezina yordam, kam sondan muntazam oshirish. Muddat kafolati yo'q."],
  gym_plan: ['note_add', "Mashq rejasi: boshlovchiga mos haftalik reja Notes ga yoziladi va QAYTA O'QIB tasdiqlanadi. Og'riq bo'lsa to'xtatish eslatiladi."],
  cardio_q: ['', "Kardio tanlash (ozishga yugurish vs yurish, suzish foydasi): halol javob — asosiysi kaloriya sarfi va muntazamlik; ortiqcha vaznda avval yurish bo'g'imlarga yengilroq; suzish butun tanaga."],
  trainer_q: ['', "Murabbiy kerakmi: halol — texnikani boshida o'rganish uchun bir necha mashg'ulot foydali, keyin o'zi qilsa bo'ladi. Majburiy emas."],
  back_pain_ex_q: ['', "Bel og'rig'ida mashq: yengil cho'zilish va yurish odatda mumkin, lekin OG'RIQ SABABI aniqlanmagan bo'lsa avval SHIFOKOR — ilova mashq buyurmaydi, og'riqni kuchaytiradigan harakatdan saqlanish aytiladi."],
  preworkout_food_q: ['', "Mashqdan oldin ovqat: 1-2 soat oldin yengil uglevodli yegulik; to'q qoringa og'ir mashq noqulay. Shaxsiy farq bor."],
  // ---- 19-to'lqin: piknik/tog' ----
  picnic_list: ['note_add', "Sayr/piknik ro'yxati: Notes ga olib boriladigan narsalar yoziladi va QAYTA O'QIB tasdiqlanadi (suv, quyosh himoyasi, aptechka eslatiladi)."],
  shashlik_q: ['', "Shashlik/kabob (marinad, pishish vaqti, turlari, ko'mir yoqish): keng tarqalgan usullar qisqa — marinad kamida 2-3 soat, cho'g' ustida 15-20 daqiqa atrofida, XOM qolmasligi muhim. Did va go'shtga qarab farq qiladi."],
  picnic_spot_q: ['web_search', "Piknik joyi: shahar yaqinidagi joylarni web_search MANBA bilan; kirish haqi va holatini joyidan aniqlashni ayt."],
  camping_q: ['', "Chodirda tunash: asosiy ro'yxat — chodir, issiq uyqu xalta, fonar, suv, ovqat, birinchi yordam; kechasi sovuq tushishi eslatiladi."],
  hike_cloth_q: ['', "Tog'ga kiyinish: qatlamli kiyinish, qulay poyabzal, shamol/yomg'irdan himoya, quyosh ko'zoynagi. Ob-havoga qarab."],
  nature_safety_q: ['', "Tabiatda xavfsizlik (ilon, adashish, olov qoidasi): ilonga tegmaslik, baland o't ichida ehtiyot; adashganda joyida qolib 101/102 ga qo'ng'iroq, telefon quvvatini tejash; olov faqat ruxsat etilgan joyda va ketishda TO'LIQ o'chiriladi."],
  picnic_kids_q: ['', "Piknikda bolalar o'yini: koptok, arqon tortish, xazina qidirish, badminton kabi oddiy o'yinlar aytiladi."],
  picnic_trash_q: ['', "Piknikdan keyin axlat: hammasi xaltaga yig'ib O'ZI BILAN olib ketiladi yoki qutiga tashlanadi — tabiatda qoldirilmaydi; shisha/choyshab qoldiqlari yong'in xavfi."],
  thermos_q: ['', "Termosga nima: issiq choy, kompot, sho'rva ham mumkin; gazli ichimlik quyilmasligi eslatiladi."],
  drive_time_q: ['open_web', "Yo'l vaqti/masofa: xarita marshruti ochiladi — vaqt va masofa SAHIFADAN o'qiladi, tirbandlikka qarab o'zgarishi aytiladi."],
  // ---- 19-to'lqin: parhez/vazn ----
  kcal_q: ['', "Kunlik kaloriya: taxminiy formula aytiladi (vazn, bo'y, faollikka qarab, o'rtacha 1800-2500 oralig'i) — aniq raqam dietologniki. Ilova dietolog emas."],
  diet_myth_q: ['', "Parhez afsonalari (kechqurun yemaslik, nonni butunlay tashlash, mashqsiz ozish, gazli ichimlik o'rni): halol javob — asosiysi kunlik umumiy kaloriya; keskin taqiqlar o'rniga me'yor; suv/choy shirinliksiz. Mo''jiza va'da qilinmaydi."],
  weight_speed_q: ['', "Ozish tezligi: xavfsiz sur'at oyiga 2-4 kg atrofida ekani, juda tez ozish mushak va sog'liqqa zarar berishi aytiladi. Surunkali kasallikda shifokor bilan."],
  hunger_q: ['', "Ochlik va shirinlik xohishi: amaliy — oqsil va tolali ovqat to'ydiradi, shirinlikni birdan emas asta kamaytirish, uyqu yetishmasa xohish kuchayadi. Iroda ayblanmaydi."],
  diet_menu: ['note_add', "Haftalik parhez taomnomasi: Notes ga yoziladi va QAYTA O'QIB tasdiqlanadi. Taxminiy — allergiya va kasallikda shifokor bilan moslashtiriladi."],
  water_q: ['', "Suv me'yori: umumiy mo'ljal kuniga ~1.5-2 litr, faollik va issiqda ko'proq; '8 stakan' qat'iy qonun emas — chanqoq ham yaxshi ko'rsatkich."],
  plateau_q: ['', "Vazn to'xtashi: odatiy bosqich ekani — organizm moslashadi; kaloriyani qayta hisoblash, faollikni o'zgartirish, sabr. Kafolat yo'q."],
  diet_work_q: ['', "Ishda parhez: amaliy — uydan ovqat olib borish, sog'lom gazak (yong'oq, meva), choyxona taklifida porsiyani kichik qilish."],
  weight_gain_q: ['', "Vazn olish (ozg'inlikka): kaloriyani sog'lom oshirish — tez-tez ovqat, yong'oq/sut mahsulotlari, kuch mashqlari; keskin ozg'inlikda avval shifokor tekshiruvi."],
  fasting_q: ['', "Intervalli ro'za (ochlik oynasi): ba'zilarga qulay usul ekani halol aytiladi, mo''jiza emas — baribir umumiy kaloriya hal qiladi; oshqozon kasalligida shifokor bilan."],
  diet_dinner_q: ['', "Parhez kechki ovqat: yengil variantlar — oqsil + sabzavot (tovuq, baliq, tvorog, salat); uxlashdan 2-3 soat oldin yegan qulay."],
  weight_diary: ['note_add', "Vazn kundaligi: Notes da sana-vazn jadvali ochiladi va QAYTA O'QIB tasdiqlanadi. Haftada bir xil vaqtda o'lchash aniqroq ekani aytiladi."],
  kid_weight_q: ['', "Bolada ortiqcha vazn: ilova baho bermaydi — PEDIATR ko'rigi birinchi; umumiy yo'nalish — shirin ichimlikni kamaytirish, harakat, oilaviy odat. Bolani ayblamaslik, parhezga o'tirg'izish shifokorsiz emas."],
  // ---- 19-to'lqin: homiladorlik ----
  preg_sign_q: ['', "Homiladorlik belgilari: keng tarqalganlari qisqa (hayz kechikishi, ko'ngil aynishi, charchoq) — aniq javobni TEST va SHIFOKOR beradi. Ilova ginekolog emas."],
  preg_food_q: ['web_search', "Homilador taomi (nima yemaslik, qaysi choy mumkin emas): ishonchli tibbiy manbadan web_search MANBA bilan; yakuniy ro'yxat kuzatuvchi SHIFOKORNIKI."],
  preg_symptom_q: ['', "Homiladorlik alomatlari (qusish qachon o'tadi, bel og'rig'i): ko'pincha odatiy ekani va taxminiy muddatlar aytiladi, LEKIN kuchli/davomli alomatda DARHOL shifokor — ilova 'normal' deb hukm chiqarmaydi."],
  preg_checkup_q: ['web_search', "Kuzatuv tartibi (ro'yxatga turish, UZI muddatlari, foliy kislota): umumiy tartib web_search MANBA bilan; DOZA va aniq muddat faqat shifokordan — ilova dori buyurmaydi."],
  preg_fly_q: ['', "Homiladorlikda faollik (samolyot, sport, tish davolash): ko'p holatda mumkin bo'lishi, lekin muddat va holatga qarab FARQ qilishi — har birida kuzatuvchi shifokordan ruxsat olish aytiladi."],
  birth_prep_q: ['', "Tug'ruqqa tayyorgarlik: yo'nalishlar qisqa — tayyorgarlik kurslari, nafas mashqlari, hujjat va sumka, tug'ruqxona tanlash. Tibbiy qarorlar shifokor bilan."],
  birth_bag: ['note_add', "Tug'ruq sumkasi ro'yxati: Notes ga yoziladi va QAYTA O'QIB tasdiqlanadi; tug'ruqxonaning o'z ro'yxati bo'lishi mumkinligi eslatiladi."],
  decree_q: ['web_search', "Dekret: muddat va to'lov tartibini rasmiy manbadan web_search MANBA bilan. Raqamlar to'qilmaydi."],
  maternity_pick_q: ['', "Tug'ruqxona tanlash: mezonlar — yaqinlik, shifokor bilan tanishish, sharoit, sheriklik tug'ruq imkoni; tanishlar tajribasi. Reklama qilinmaydi."],
  preg_cold_q: ['', "Homiladorlikda shamollash: O'ZBOSHIMCHALIK BILAN DORI ICHILMAYDI — ko'p dori mumkin emas; suyuqlik, dam, va SHIFOKORGA qo'ng'iroq. Bu qat'iy halollik chegarasi."],
  baby_shop_q: ['', "Chaqaloq kiyimini qachon olish: amaliy javob — ko'pchilik oxirgi oylarda oladi, eng zarurlaridan boshlash; irim-sirim shaxsiy ish ekani hurmat bilan aytiladi."],
  // ---- 19-to'lqin: bola o'yinlari ----
  play_age_q: ['', "Yoshga mos o'yin/o'yinchoq (2 yosh, 5 yosh, konstruktor yoqtiradiganga): yoshga mos 3-4 g'oya aytiladi — mayda detal kichkintoyga XAVFLI ekani eslatiladi."],
  board_game_q: ['', "Oilaviy stol o'yinlari: keng tarqalganlari aytiladi (loto, domino, shashka, monopoliya kabi) — yoshga mosini tanlash."],
  learn_play_q: ['', "O'yin orqali o'rgatish (harflar, sanash): oddiy usullar — magnit harflar, narsalarni sanash, bo'g'in o'yinlari; majburlamaslik, qisqa mashg'ulot."],
  craft_kids_q: ['', "Bola bilan ijod (qog'oz, plastilin, qo'g'irchoq teatri): oddiy g'oyalar — samolyotcha, applikatsiya, plastilin hayvonlari, quti-teatr; natijani maqtash."],
  travel_kids_q: ['', "Yo'lda/mehmonda bolani band qilish: kichik o'yinlar — 'nima ko'rdim', audio ertak, rasm daftar, mayda o'yinchoq zaxirasi; ekran oxirgi chora sifatida me'yorda."],
  active_game_q: ['', "Harakatli o'yinlar: bekinmachoqdan boshqa — quvlashmachoq, 'dengiz chayqaladi', arqon, koptok o'yinlari, 'issiq-sovuq'."],
  kid_lose_q: ['', "Yutqazganda yig'lash: yoshiga xos ekani — his-tuyg'uni tan olish, ataylab yutqazib bermaslik, kichik g'alaba/mag'lubiyatni almashtirib o'rgatish. Ayblanmaydi."],
  kid_draw_q: ['', "Rasmga qiziqtirish: majburlamaslik — birga chizish, mavzuni bola tanlashi, natijani emas jarayonni maqtash; boshqa ijod turi ham bo'laveradi."],
  calm_game_q: ['', "Uyqudan oldin tinch o'yin: yorug'likni pasaytirish, qurish-buzish o'rniga kitob, pazl, 'sokin o'yin' odati — birdan emas, 30 daqiqa oldin boshlash."],
  // ---- 19-to'lqin: uy interneti ----
  provider_pick_q: ['web_search', "Provayder tanlash: hududda ishlaydiganlarni web_search MANBA bilan; qo'shnilar tajribasi eng ishonchli mezon ekani aytiladi. Reklama yo'q."],
  wifi_leech_q: ['', "Wifi ga begona ulangan: qadamlar — router paneli orqali ulanganlar ro'yxatini ko'rish, parolni almashtirish (WPA2/WPA3), routerni yangilash. Parol qoidalari eslatiladi."],
  tariff_speed_q: ['', "Tarif va tezlik: halol — tarif oshirish faqat provayder kanali keng bo'lsa yordam beradi; avval simli ulanishda tezlikni o'lchab sababni aniqlash."],
  wifi_extend_q: ['', "Katta uyda wifi (kuchaytirgich, ikkinchi router): halol — repeater tezlikni biroz kamaytiradi, imkon bo'lsa simli ulangan ikkinchi nuqta/mesh yaxshiroq."],
  wired_vs_wifi_q: ['', "Sim vs wifi: simli ulanish barqaror va tezroq — o'yin va ish kompyuteriga kabel ma'qul; telefon/planshetga wifi qulay."],
  router_reboot_q: ['', "Routerni qayta yoqish: ko'p mayda muammoni hal qiladi — 10-15 soniya o'chirib yoqish; tez-tez kerak bo'lsa router eskirgan yoki liniya muammosi."],
  parental_net_q: ['', "Bolalarga internet cheklash: router panelida vaqt jadvali va sayt filtri bo'lishi; qurilma darajasida Screen Time kabi vositalar. Sozlashni EGASI qiladi, suhbat ham muhim ekani aytiladi."],
  isp_complaint_q: ['web_search', "Provayderga shikoyat: avval provayderning o'z call-markazi, hal bo'lmasa vakolatli idorani web_search MANBA bilan ayt."],
  // ---- 19-to'lqin: sovg'a ----
  gift_pick_q: ['', "Sovg'a tanlash (xotin, erkak, qaynona kabi): qiziqishidan kelib chiqish — 2-3 yo'nalish g'oya beriladi (xobbi, kerakli buyum, taassurot); 'xafa bo'lmaydi' kafolati yo'q, mehr muhimligi aytiladi."],
  wedding_money_q: ['', "To'y konverti: qat'iy summa YO'Q — davra, yaqinlik va imkoniyatga bog'liq; o'rtacha odat hududda farq qiladi, imkoniyatdan oshmaslik halol maslahat."],
  gift_wrap_q: ['', "Sovg'a o'rash: oddiy usul qadamlari — qog'oz o'lchash, toza buklash, lenta/otkritka; qo'lda o'ralgani samimiy ko'rinishi."],
  housewarming_q: ['', "Uy to'yiga nima: odatiy sovg'alar — non-tuz ramzi, uy-ro'zg'or buyumi, gul; oila ehtiyojini bilsa aniq buyum yaxshi."],
  gift_budget_q: ['', "Kam byudjetda esda qoladigan sovg'a: g'oyalar — qo'lda yasalgan albom, yozilgan xat, birga o'tkaziladigan vaqt, kichik lekin o'ylangan buyum. Narx emas e'tibor qadrlanadi."],
  gift_team_q: ['', "Jamoaga sovg'a: umumiy variantlar — shirinlik to'plami, umumiy foydali buyum, kichik bir xil sovg'alar; byudjetni oldindan kelishish."],
  gift_vs_q: ['', "Gul yoki buyum: halol — vaziyatga bog'liq; gul marosimga, buyum amaliy ehtiyojga; ikkisini kichik qilib qo'shish ham mumkin."],
  gift_list: ['note_add', "Sovg'a ro'yxati (kimga nima): Notes ga yoziladi va QAYTA O'QIB tasdiqlanadi."],
  gift_hide_q: ['', "Sovg'ani yashirish: g'oyalar — shkaf yuqorisi, chamadon, ish joyi, qo'shni/qarindoshnikida saqlash; bola topmasligi uchun ko'z balandligidan yuqori."],
  gift_ask_q: ['', "'Nima olay?' deb so'rashsa: variantlar — yo'nalish aytish (kitob, xobbi), narx oralig'i berish, yoki vishlist; aniq aytish ham ayb emas."],
  gift_card_text: ['', "Otkritka so'zi: qisqa samimiy matn tuzib beriladi — kimga va munosabatga qarab; uzun she'r shart emas, o'z so'zi qadrli."],
  // ---- 19-to'lqin: obunalar ----
  sub_worth_q: ['', "Obuna arziydimi (YouTube Premium, Telegram Premium kabi): nima berishi HOLIS sanab beriladi (reklamasiz, fon rejimi, katta fayllar kabi) — qaror egasiniki, 'arziydi' deb bosim qilinmaydi."],
  sub_list_q: ['', "Obunalarimni ko'rish: qadamlar — iPhone: Sozlamalar › ism › Subscriptions; Android: Play Market › profil › to'lovlar; bank kartasi yozuvlari ham. TELEFONDA EGASI bosadi."],
  family_sub_q: ['', "Oilaviy obuna: ko'p xizmatda kishi boshiga arzon chiqishi halol aytiladi; rasmiy oilaviy rejadan foydalanish — parolni begonaga berish emas."],
  foreign_pay_q: ['web_search', "Chet el obunasiga to'lov: ishlayotgan usullarni web_search MANBA bilan (xalqaro karta, vositachi xizmat); shartlar o'zgarib turadi — sana bilan."],
  streaming_pick_q: ['web_search', "Kino servis tanlash: o'zbekcha/ruscha kontentli variantlarni web_search MANBA bilan; katalog o'zgaradi, kafolat yo'q."],
  sub_charge_q: ['', "Noma'lum obuna to'lovi: qadamlar — obunalar ro'yxatini tekshirish (sub_list yo'li), ilova do'konidan refund so'rash, bank orqali e'tiroz; kartani vaqtincha bloklash mumkinligi."],
  antivirus_q: ['', "Mac'ga antivirus: halol — ko'pchilikka SHART EMAS, macOS himoyasi yetarli; asosiysi noma'lum dastur o'rnatmaslik va yangilanishlar. Qo'rqitib sotadigan ilovalardan ehtiyot."],
  cloud_photo_q: ['web_search', "Bulutga rasm saqlash: variantlar narxini web_search MANBA bilan taqqoslab beriladi; narx o'zgaradi, sana bilan."],
  // ---- 19-to'lqin: pul o'tkazmalari ----
  remit_q: ['web_search', "Xalqaro pul o'tkazmasi (Rossiyadan, qaysi ilova arzon): hozir ishlayotgan yo'llarni web_search MANBA bilan — bu soha TEZ o'zgaradi, yoddan aytilmaydi; komissiyani jo'natishdan oldin solishtirish."],
  swift_q: ['web_search', "O'tkazma muddati/izlash (SWIFT qancha boradi, kelmadi): odatiy muddatlarni web_search MANBA bilan; kelmagan o'tkazmani jo'natgan bank orqali so'ratish (trace) aytiladi."],
  declare_q: ['web_search', "Valyuta chegarasi/deklaratsiya: joriy me'yorni RASMIY manbadan web_search MANBA bilan — bu raqam o'zgargan bo'lishi mumkin, to'qilmaydi."],
  cash_card_q: ['', "Naqd valyutani kartaga: bank kassasi orqali rasmiy kiritish mumkinligi, hujjat kerakligi aytiladi; ko'cha almashuvi XAVFLI va noqonuniy ekani eslatiladi."],
  transfer_info_q: ['', "O'tkazma uchun ma'lumot: odatda oluvchining ism-familiyasi (hujjatdagidek), karta/hisob raqami, xalqaroda bank rekvizitlari; ismni XATO yozmaslik muhim."],
  old_bill_q: ['', "Eski dollar kupyurasi: ko'p joyda past kursda yoki qabul qilinmasligi, banklar odatda qabul qilishi (ba'zan komissiya bilan) aytiladi. Aniq shart bankda."],
  save_gold_q: ['', "Oltin yoki dollar: ilova MOLIYAVIY MASLAHATCHI EMAS — har birining tavakkali borligi holis aytiladi (kurs o'zgaradi, oltin saqlash/sotish xarajati); jamg'armani bir joyga qo'ymaslik umumiy qoida."],
  // ---- 19-to'lqin: qishga tayyorgarlik ----
  winterize_q: ['', "Uyni qishga tayyorlash: ro'yxat qisqa — deraza tirqishlarini bekitish, isitish tizimini tekshirish, suv quvurlarini himoya, shamollatishni unutmaslik."],
  winter_list: ['note_add', "Qishki tayyorgarlik ro'yxati (hovli/uy): Notes ga yoziladi va QAYTA O'QIB tasdiqlanadi."],
  canning_q: ['', "Qishki konserva: keng tarqalganlari aytiladi (pomidor, bodring tuzlamasi, lecho, murabbo, sharbat); STERILIZATSIYA va qopqoq zichligiga alohida urg'u — buzilgan bankadan zahar xavfi."],
  potato_store_q: ['', "Kartoshka saqlash: qorong'i, salqin (+2..+5), quruq joy; ko'kargan va chirigan donalarni ajratish; olma yonida saqlamaslik kabi amaliy maslahat."],
  heater_q: ['web_search', "Isitgich tanlash (kam quvvat): turlar farqini web_search MANBA bilan (konvektor, moyli, infraqizil) — xona hajmiga qarab; tok hisobidan tejamkori va YONG'IN xavfsizligi aytiladi."],
  winter_cloth_find: ['notes_search', "Qayerga qo'yganini eslash: Notes dan qidiriladi — saqlash joyi yozilgan bo'lsa topib o'qiladi; topilmasa halol 'eslatmalarda yo'q' deyiladi."],
  stove_q: ['web_search', "Hovliga pechka: turlari va talablarni web_search MANBA bilan; MO'RI va yong'in xavfsizligi, is gazidan ehtiyot alohida aytiladi — o'rnatish ustaga."],
  greenhouse_heat_q: ['', "Qishki issiqxona (isitish, dekabrda nima ekiladi): amaliy — sovuqqa chidamli ko'katlar (ukrop, petrushka, sarimsoq); isitishda is gazi va namlik nazorati. Hosil kafolati yo'q."],
  car_salt_q: ['', "Tuzli yo'ldan keyin yuvish: HA, foydali — tuz kuzovni zanglatadi; ayniqsa ostki qismni yuvish, qishda quruq kunlarda."],
  houseplant_winter_q: ['', "Uy o'simliklari qishda: kam sug'orish, radiatordan uzoqroq, yorug'lik yetishmasa deraza tokchasi; sovuq shamoldan himoya."],
  dry_outside_q: ['', "Qishda ko'chada quritish: sovuqda kiyim 'muzlab quriydi' — mumkin, lekin sekin; uyda quritganda shamollatish kerakligi (nam mog'or chiqaradi) aytiladi."],
  radiator_air_q: ['', "Radiator havosi: yuqorisi sovuq bo'lsa havo yig'ilgan — Mayevskiy jo'mragi bilan chiqariladi; ko'p qavatlida ehtiyot, ishonchsiz bo'lsa usta/JEK."],
  winter_boot_q: ['', "Qishki etik tanlash: mezonlar — tagcharm sirpanmaydigan, bir o'lcham erkin (issiq paypoq uchun), tabiiy astar; brend kafolati yo'q."],
};

// ---------------- Iboralar ----------------
// Har bir yozuv: [regex, misol-gap]. Regex normallashtirilgan (kichik harf, lotin, ' apostrof) matnga qo‘llanadi.
const PHRASES = {
  volume_up: [
    [/^\s*(?:balandroq|baland\s+qil|qattiqroq)\s*$/, "balandroq"],
    [/\b(?:ovoz|tovush)\w*\s+(?:ni\s+)?(?:oshir|baland\s*lat|ko'tar|kuchaytir|balandroq|ko'paytir)/, "ovozni oshir"],
    [/\b(?:ovoz|tovush)\w*\s+(?:juda\s+|ancha\s+|ham\s+)?past\b|\bovoz\w*\s+(?:yetmay|eshitilmay)/, "ovoz juda past eshitmayapman"],
    [/\bbaland\s+qil\w*\s+(?:ovoz|tovush)|\b(?:ovoz|tovush)\w*\s+baland\s+qil/, "tovushni baland qil"],
    [/\bgromche\b|\bgromkoroq\b|\bpogromche\b|\b(?:gromkost|zvuk)\w*\s+(?:oshir|up|pribav|dobav|podnim|povys)|\bsdelay\s+(?:po)?gromche/, "gromche qil"],
    [/\bvolume\s+up\b|\blouder\b|\bturn\s+(?:it\s+)?up\b/, "volume up"],
    [/\beshitmayapman\b|\beshitolmay\w*\b|\beshitilmayap\w*/, "hech narsa eshitilmayapti"],
    [/\bsal\s+(?:balandroq|baland)\b|\bbalandroq\s+qil/, "sal balandroq qil"],
    [/\bovoz\w*\s+(?:ko'proq|kuchliroq)/, "ovozni kuchliroq qil"],
  ],
  volume_down: [
    [/^\s*(?:pastroq|sekinroq\s+qil|jimroq|ohistaroq)\s*$/, "pastroq"],
    [/\b(?:ovoz|tovush)\w*\s+(?:ni\s+)?(?:pasaytir|kamaytir|sekinlat|tushir|kamroq|pastlat)/, "ovozni pasaytir"],
    [/\bpast\s+qil\w*\s+(?:ovoz|tovush)|\b(?:ovoz|tovush)\w*\s+past\s+qil/, "ovozni past qil"],
    [/\b(?:ovoz|tovush)\w*\s+(?:juda\s+|ancha\s+|ortiqcha\s+)?baland\b(?!\s+qil)/, "ovoz juda baland"],
    [/\bqulog'?\w*\s+(?:ketdi|og'ri|qotdi|tom)|\bqulog'?im\b/, "qulog'im ketdi ovoz baland"],
    [/\btinchroq\b|\bsekinroq\s+qil\w*\s+(?:ovoz|tovush)|\bpastroq\s+qil/, "tinchroq qil"],
    [/\bvolume\s+down\b|\bquieter\b|\bturn\s+(?:it\s+)?down\b/, "volume down"],
    [/\btishchaq\b|\bkarnay\w*\s+(?:baland|qattiq)|\bqattiq\s+gapir/, "juda qattiq gapiryapsan"],
    [/\bgromkost\w*\s+(?:kamay|pasay|tush)|\btishe\b|\btishina\b|\bpotishe\b|\b(?:zvuk|gromkost)\w*\s+(?:ubav|ubery|ubra|snizi|umensh)|\bsdelay\s+(?:po)?tishe/, "tishe qil"],
  ],
  volume_mute: [
    [/\b(?:ovoz|tovush)\w*\s*(?:ni)?\s*(?:butunlay|tamomila|umuman)\s*(?:o'chir|jim\s+qil|kes)/, "ovozni butunlay o'chir"],
    [/\b(?:ovoz|tovush)\w*\s+(?:ni\s+)?(?:o'chir|yo'q\s+qil|off|bekor)/, "ovozni o'chir"],
    [/\bmute\b(?!\s+(?:ni|ni\s+ol))/, "mute qil"],
    [/\bjim\s+qil\b|\bjim\s+tur\b|\bsukut\b/, "jim qil kompyuterni"],
    [/\b(?:ovoz|tovush)\w*\s+kerak\s+emas/, "ovoz kerak emas"],
    [/\b(?:ovoz|tovush)\w*\s+(?:ni\s+)?(?:nolga|0\s*ga|oxirigacha\s+past)/, "ovozni nolga tushir"],
    [/\bbeovoz\b|\bovozsiz\s+qil|\bovozsiz\s+rejim/, "ovozsiz qil"],
    [/\bzvuk\w*\s+(?:o'chir|ot|vykl)|\bzvuksiz/, "zvukni o'chir"],
  ],
  volume_unmute: [
    [/\b(?:ovoz|tovush)\w*\s+(?:ni\s+)?(?:yoq|qaytar|ochib?\s+ber|och\b|qayta\s+yoq)/, "ovozni yoq"],
    [/\bmute\w*\s+(?:ni\s+)?(?:ol|bekor|o'chir|yech)|\bunmute\b/, "unmute"],
    [/\b(?:ovoz|tovush)\w*\s+yo'q\s+(?:eken|ku|ekan)|\bovoz\s+chiqmay|\btovush\s+chiqmay/, "ovoz chiqmayapti"],
    [/\bovozli\s+qil|\bovozini\s+qaytar/, "ovozli qil"],
    [/\bzvuk\w*\s+(?:vkl|yoq|qaytar)/, "zvukni yoq"],
  ],
  volume_max: [
    [/\b(?:ovoz|tovush)\w*\s+(?:ni\s+)?(?:oxirigacha|maksimum|maksimal|eng\s+baland|to'liq|full|yuz\s*foiz|100)/, "ovozni oxirigacha qil"],
    [/\bmaksimal\s+(?:ovoz|tovush)|\beng\s+baland\s+(?:ovoz|tovush)|\bto'liq\s+(?:ovoz|tovush)/, "eng baland ovoz"],
    [/\bvolume\s+(?:max|full)\b|\bfull\s+volume\b/, "volume max"],
    [/\bovozni?\s+qo'yib\s+yubor|\bbor\s+ovozda/, "bor ovozda qo'y"],
  ],
  volume_set: [
    [/\b(?:ovoz|tovush)\w*\s+(?:ni\s+)?\d{1,3}\s*(?:foiz|%|protsent|ga|punkt)/, "ovozni 50 foiz qil"],
    [/\bvolume\s+\d{1,3}\b/, "volume 40"],
    [/\b(?:ovoz|tovush)\w*\s+(?:ni\s+)?(?:yarim\w*|o'rtacha|o'rta\s+qil)/, "ovozni yarimga qo'y"],
    [/\b(?:ovoz|tovush)\w*\s+\d{1,3}\b/, "ovoz 70"],
    [/\b\d{1,3}\s*(?:foiz|%)\s+(?:ovoz|tovush)/, "30 foiz ovoz qo'y"],
    [/\b(?:ovoz|tovush)\w*\s+(?:ni\s+)?(?:chorak|uchdan\s+bir)/, "ovozni chorakka qo'y"],
    [/\b(?:ovoz|tovush)\w*\s*(?:ni)?\s*(?:o'n|yigirma|o'ttiz|qirq|ellik|oltmish|yetmish|sakson|to'qson|yuz)\w*\s*(?:foiz|protsent)?\w*\s*(?:ga)?\s*(?:qo'y|qil|o'rnat|tushir|chiqar)/, "ovozni o'ttiz foizga qo'y"],
  ],
  brightness_up: [
    [/^\s*yorug'roq(?:\s+qil)?\s*$/, "yorug'roq qil"],
    [/\bekran\w*\s*(?:ning)?\s*(?:yorqinli|yoruqli|nurli)\w*\s*(?:ni)?\s*(?:oshir|ko'tar|baland|yorqinroq)/, "ekran yorqinligini oshir"],
    [/\b(?:yorug'?lik|yorqinlik|yorug')\w*\s+(?:ni\s+)?(?:oshir|ko'tar|ko'paytir|balandlat)/, "yorug'likni oshir"],
    [/\bekran\w*\s+(?:juda\s+|ancha\s+|biroz\s+)?(?:qorong'i|xira|tund|qora)\b/, "ekran juda qorong'i"],
    [/\bekran\w*\s+(?:ni\s+)?(?:yorqinroq|yorug'roq|ravshanroq|yorishtir)/, "ekranni yorqinroq qil"],
    [/\bko'rinmayap\w*|\bko'rib\s+bo'lmay\w*/, "ekran ko'rinmayapti"],
    [/\bbrightness\s+up\b|\bbrighter\b|\bmake\s+it\s+brighter/, "brightness up"],
    [/\byorug'?\s+qil\b|\byorit\b|\bravshan\s+qil/, "yorug' qil"],
    [/\bqorong'i\s+bo'lib\s+ketdi|\bqorong'i\s+ku\b/, "qorong'i bo'lib ketdi"],
  ],
  brightness_down: [
    [/\b(?:yorug'?lik|yorqinlik)\w*\s+(?:ni\s+)?(?:kamaytir|pasaytir|tushir|kamroq|pastlat)/, "yorug'likni kamaytir"],
    [/\bekran\w*\s+(?:juda\s+|ancha\s+|ortiqcha\s+)?(?:yorug'|yorqin|yarqirab|oppoq)(?![a-z])(?!\s*qil)/, "ekran juda yorug'"],
    [/\bko'z\w*\s+(?:og'ri|qamash|charchay|achish|yoshlan|qiziy|toliq)/, "ko'zim og'riyapti"],
    [/\bekran\w*\s+(?:ni\s+)?(?:xiraroq|tundroq|qorong'iroq|pastroq)/, "ekranni xiraroq qil"],
    [/\bbrightness\s+down\b|\bdimmer\b|\bdim\s+the\s+screen/, "brightness down"],
    [/\bko'zni\s+(?:qamashtir|og'ritay|charchat)|\bnur\s+(?:ko'zga|ko'p)/, "ekran ko'zni qamashtiryapti"],
    [/\bkechasi\s+(?:ekran|yorug')|\bkechqurun\s+ekran/, "kechasi ekran yorug' ko'zga urilyapti"],
  ],
  dark_mode: [
    [/\bqorong'i\s+(?:rejim|tema|mavzu|ko'rinish)|\bqora\s+(?:rejim|tema|mavzu)/, "qorong'i rejim yoq"],
    [/\bdark\s*mode\b|\bdark\s+theme\b|\bdarkmode\b/, "dark mode yoq"],
    [/\btungi\s+(?:rejim|tema|ko'rinish)|\bkechki\s+rejim/, "tungi rejimga o't"],
    [/\btemn\w*\s*(?:rejim|tema|qil|ga)?\b|\btyomn\w*/, "temniy qil"],
    [/\bqora\s+qil\w*\s+(?:hammasini|tizimni|ekranni)|\btizimni\s+qora/, "tizimni qora qil"],
  ],
  light_mode: [
    [/\byorug'?\s+(?:rejim|tema|mavzu|ko'rinish)|\boq\s+(?:rejim|tema|mavzu)/, "yorug' rejim yoq"],
    [/\blight\s*mode\b|\blight\s+theme\b|\blightmode\b/, "light mode"],
    [/\bkunduzgi\s+(?:rejim|tema)|\bkunduz\s+rejim/, "kunduzgi rejimga o't"],
    [/\bsvetl\w*\s*(?:rejim|tema|qil)?\b|\bsvetliy\b/, "svetliy qil"],
    [/\bdark\s*mode\w*\s+(?:ni\s+)?(?:o'chir|ol|bekor)|\bqorong'i\s+rejim\w*\s+(?:ni\s+)?(?:o'chir|ol|bekor)/, "dark mode ni o'chir"],
  ],
  lock_screen: [
    [/\bekranni\s+qulfab\s+ket\w*/, "ekranni qulfab ket"],
    [/\b(?:ekran|kompyuter|mac|noutbuk|laptop)\w*\s+(?:ni\s+)?(?:qulfla|blokla|bloklab)/, "ekranni qulfla"],
    [/\block\s+(?:qil|screen|the\s+screen|it)\b|\block\s+qil/, "lock qil"],
    [/\bqulfl\w*\s+(?:qo'y|qil|ber|tashla)/, "qulflab qo'y"],
    [/\bboshqalar\s+ko'rmasin|\bhech\s+kim\s+ko'rmasin|\bkimdir\s+kelayap/, "boshqalar ko'rmasin ekranni"],
    [/\bmen\s+(?:ketyapman|chiqyapman|ketdim)\b.*\b(?:qulf|yop)|\bchiqib\s+kelaman\b/, "men ketyapman qulflab qo'y"],
    [/\bparol\s+(?:so'ra|qo'y)\w*\s+(?:ekran|kompyuter)|\bekranni\s+himoya/, "ekranni himoyala parol bilan"],
  ],
  sleep_mac: [
    [/\b(?:kompyuter|mac|noutbuk|laptop|ekran)\w*\s+(?:ni\s+)?(?:uxlat|uyqu)/, "kompyuterni uxlat"],
    [/\buyqu\s+rejim\w*/, "uyqu rejimiga o't"],
    [/\bsleep\s+(?:qil|mode|rejim)|\bsleep\b\s*$/, "sleep qil"],
    [/\bdam\s+(?:ber|olsin)\w*\s+(?:kompyuter|mac|ga)|\bmac\w*\s+dam\s+olsin/, "mac dam olsin"],
    [/\bpastga\s+yop\w*\s+(?:ekran|noutbuk)|\bekranni\s+o'chir\w*\s+(?:uxla|sleep)/, "ekranni o'chirib uxlat"],
  ],
  restart_mac: [
    [/\b(?:kompyuter|mac|noutbuk|laptop)\w*\s+(?:ni\s+)?(?:qayta\s+ishga|restart|reboot|qayta\s+yoq)/, "kompyuterni qayta ishga tushir"],
    [/\brestart\b|\breboot\b|\bperezagruz\w*/, "restart qil"],
    [/\bqayta\s+yoq\w*\s+(?:kompyuter|mac|tizim)|\btizimni\s+qayta\s+yoq/, "tizimni qayta yoq"],
    [/\bqotib\s+qoldi\w*.*\bqayta\s+yoq|\bqayta\s+yuklab\s+ber\s+(?:mac|kompyuter)/, "mac qotib qoldi qayta yoq"],
  ],
  shutdown_mac: [
    [/\b(?:kompyuter|mac|noutbuk|laptop)\w*\s+(?:ni\s+)?(?:o'chir|shutdown|power\s+off)\b/, "kompyuterni o'chir"],
    [/\bshut\s*down\b|\bshutdown\b|\bvykl\w*\s+(?:komp|mac)/, "shutdown qil"],
    [/\bpitaniya\w*\s+(?:o'chir|ot)|\bto'liq\s+o'chir\w*\s+(?:mac|kompyuter)|\b(?:mac|kompyuter)\w*\s+(?:ni\s+)?to'liq\s+o'chir/, "mac ni to'liq o'chir"],
    [/\bishim\s+tugadi\b.*\b(?:kompyuter|mac)\w*\s+(?:ni\s+)?(?:o'chir|yop)/, "ishim tugadi kompyuterni o'chir"],
  ],
  battery: [
    [/\bquvvat\s+simini\s+uladimmi\b/, "quvvat simini uladimmi tekshir"],
    [/\b(?:batareya|batareyka|akkumulyator|akb)\w*\s+(?:necha|qancha|holat|qoldi|foiz)/, "batareya necha foiz"],
    [/\bzaryad\w*\s+(?:qancha|necha|qoldi|tugay|holat|bormi|yetadi)/, "zaryad qancha qoldi"],
    [/\bquvvat\w*\s+(?:qancha|necha|qoldi)|\bzaryadim\b/, "quvvat qancha qoldi"],
    [/\bzaryadlanyap\w*|\bzaryadga\s+(?:qo'y|ulang|ulash)|\bzaryadka\b/, "zaryadlanyaptimi"],
    [/\bbattery\b|\bcharge\s+level\b|\bhow\s+much\s+battery/, "battery level"],
    [/\b(?:batareya|zaryad)\w*\s+(?:tez\s+)?(?:tugab|tugay|o'tir|kam)/, "batareya tez tugayapti"],
    [/\bsimsiz\s+ishlay\w*\s+(?:olamiz|olaman)|\bnecha\s+soat\s+yetadi/, "necha soat yetadi zaryad"],
  ],
  disk_space: [
    [/\b(?:disk|xotira\s+joyi|hdd|ssd)\w*\s*(?:ni)?\s*(?:tekshir|ko'rsat|qara|holati)/, "diskni tekshir"],
    [/\b(?:qancha|necha|qanchalik)\s+joy\s+(?:bo'sh|qoldi|bor)\b|\bbo'sh\s+joy\s+(?:qancha|qoldi|bormi)/, "qancha joy bo'sh diskda"],
    [/\bdisk\w*\s+(?:da\s+)?(?:joy|to'l|bo'sh|holat|hajm)/, "diskda joy qancha"],
    [/\b(?:joy|xotira\s+joyi)\s+(?:qancha|necha|qoldi|yetarlimi|bormi|qolmadi|yetmay)/, "joy qancha qoldi"],
    [/\bxotira\w*\s+(?:to'l\w*|tugay\w*|yetmay\w*|qolmad\w*)/, "xotira to'lib qoldi"],
    [/\bstorage\b|\bfree\s+space\b|\bdisk\s+space\b/, "storage qancha"],
    [/\bgb\s+(?:joy|bo'sh)|\bgigabayt\w*\s+(?:joy|bo'sh|qoldi)/, "necha gb joy qoldi"],
    [/\bmemory\s+full\b|\bjoy\s+yetmayapti|\bjoy\s+qolmadi/, "joy qolmadi"],
  ],
  slow_mac: [
    [/\bprotsessorni\s+kim\s+yeyapti\b/, "protsessorni kim yeyapti"],
    [/\bxotira\s+yetarlimi\b/, "xotira yetarlimi"],
    [/\b(?:mac|kompyuter|noutbuk|laptop)\w*\s+(?:juda\s+|ancha\s+)?(?:sekin|qotib|qotayap|tormoz|osilib|osildi|donib)/, "mac sekin ishlayapti"],
    [/\bnega\s+(?:sekin|qotyap|tormoz|osil)|\bnima\s+uchun\s+sekin/, "nega sekin ishlayapti"],
    [/\b(?:protsessor|cpu|ram|operativ)\w*\s+(?:yuklan|band|qancha|necha|holat|to'l)/, "protsessor yuklanishi qancha"],
    [/\bqaysi\s+(?:dastur|ilova)\w*\s+(?:sekin|og'ir|ko'p\s+(?:ram|xotira|quvvat)|yeb|band|tormoz)/, "qaysi dastur sekinlashtiryapti"],
    [/\b(?:qizib|isib|issiq)\s+(?:ketdi|ketyapti|bo'ldi|ketgan)|\bkompyuter\w*\s+issiq|\bfan\w*\s+(?:shovqin|ishlay|aylan)/, "kompyuter qizib ketdi"],
    [/\btormozla\w*|\bzavis\w*|\bglitch\w*|\bhang\b|\bfreeze\w*/, "kompyuter zavisla"],
    [/\bsekinlashib\s+ketdi|\bishlamay\s+qoldi\s+(?:kompyuter|mac)|\bkompyuter\w*\s+ishlamayapti/, "kompyuter sekinlashib ketdi"],
    [/\bactivity\s+monitor\b|\bfaoliyat\s+monitor\w*/, "activity monitor ko'rsat"],
    [/\bjuda\s+sekin\w*|\bsekin\s+ishlay\w*|\bqotib\s+qolyap\w*|\bosilib\s+qolyap\w*/, "juda sekin ishlayapti"],
  ],
  network: [
    [/\binternet\w*\s+(?:bormi|bor\s+mi|ishlay|yo'q|uzildi|sekin|tez|tezlig|holat|ulan)/, "internet bormi"],
    [/\bwi-?\s?fi\w*\s+(?:ishlay|bormi|ulan|yo'q|sekin|signal|holat)/, "wifi ishlayaptimi"],
    [/\btarmoq\w*\s+(?:holat|bormi|ishlay|uzil|yo'q|tekshir)/, "tarmoq holati"],
    [/\bsetga\s+ulan|\bset\s+(?:yo'q|ishlamay)|\bonline\s+(?:mi|man)/, "setga ulanganmanmi"],
    [/\bping\b|\bspeed\s*test\b|\bspidtest\b/, "speedtest qil"],
    [/\bqaysi\s+(?:wi-?\s?fi|tarmoq)\w*\s*(?:ga\s+|da\s+)?(?:ulan|man|turib)/, "qaysi wifiga ulanganman"],
  ],
  big_files: [
    [/\b(?:eng\s+)?katta\s+(?:fayl|video|papka|hujjat)\w*/, "eng katta fayllarni top"],
    [/\bjoy\w*\s+(?:ni\s+)?nima\s+(?:egallag|yeb|band|olgan)|\bnima\s+(?:joy|xotira)\w*\s+(?:egallay|yeb|olyap)/, "joyni nima egallagan"],
    [/\bgigabayt\w*\s+(?:li\s+)?fayl|\bog'ir\s+fayl\w*|\bhajmi\s+katta\s+fayl/, "gigabaytli fayllarni top"],
    [/\bdiskni\s+(?:tozala|bo'shat|yengillat)|\bjoy\s+(?:ochib|bo'shatib)\s+ber/, "diskni tozala joy och"],
    [/\bkeraksiz\s+(?:katta\s+)?fayl\w*\s+(?:top|ko'rsat|qidir)|\bkerakmas\s+fayl\w*\s+(?:top|ko'rsat)/, "keraksiz fayllarni top"],
    [/\bduplikat\w*|\bbir\s+xil\s+fayl\w*|\bnusxa\s+fayl\w*\s+(?:top|qidir)/, "bir xil fayllarni top"],
  ],
  empty_trash: [
    [/\b(?:axlat|chiqindi|korzina|trash|savat)\w*\s*(?:qutisi\w*\s*)?(?:ni\s+)?(?:bo'shat|bo'shatib|tozala|o'chir|yo'q)/, "axlat qutisini bo'shat"],
    [/\bsavat\w*\s*(?:ni\s+)?(?:bo'shat|tozala)/, "savatni bo'shat"],
    [/\bempty\s+(?:the\s+)?trash\b/, "empty trash"],
    [/\bkorzinani?\s+(?:tozala|bo'shat|och\s+va)/, "korzinani tozala"],
  ],
  screenshot: [
    [/\boynaning\s+rasmini\s+ol\w*/, "shu oynaning rasmini ol"],
    [/\bekranning\s+bir\s+qismini\s+rasm\w*/, "ekranning bir qismini rasmga ol"],
    [/\bfaqat\s+shu\s+qismini\s+rasmga\s+ol\w*/, "ekranning faqat shu qismini rasmga ol"],
    [/\b(?:skrinshot|screenshot|skrin\s*shot|skrinshod)\w*\s*(?:ol|qil|tushir|oling|kerak|saqla)?/, "skrinshot ol"],
    [/\bekran\w*\s+(?:ni\s+)?(?:rasm|surat)\w*\s+(?:ga\s+)?(?:ol|tushir|qil|saqla)/, "ekranni rasmga ol"],
    [/\bekran\w*\s+(?:ning\s+)?(?:rasm|surat)i\w*\s+(?:ol|tushir|saqla)/, "ekran rasmini saqla"],
    [/\bekranni\s+(?:suratga|rasmga)\b/, "ekranni suratga tushir"],
    [/\bshuni\s+(?:rasmga|suratga)\s+(?:ol|tushir)|\bshuni\s+saqlab\s+qo'y\s+(?:rasm|surat)/, "shuni rasmga ol"],
    [/\bcmd\s*\+?\s*shift\s*\+?\s*[34]\b/, "cmd shift 4 bos"],
    [/\bekran\s+(?:tasviri|kadri|kopiyasi)|\bekran\s+nusxasi/, "ekran tasvirini ol"],
  ],
  see_screen: [
    [/\bqaysi\s+oyna\s+oldinda\b/, "qaysi oyna oldinda"],
    [/\bekranning\s+chap\s+tomonida\s+nima\s+bor\b/, "ekranning chap tomonida nima bor"],
    [/\bekrandagi\s+tugmalar\w*\s+sanab\s+ber\w*/, "ekrandagi tugmalarni sanab ber"],
    [/\bekranda\s+qizil\s+tugma\s+bormi\b/, "ekranda qizil tugma bormi"],
    [/\bekrandagi\s+jadvalni\s+o'qi\w*/, "ekrandagi jadvalni o'qi"],
    [/\bpastdagi\s+tugmalar\s+nima\w*/, "pastdagi tugmalar nimalar"],
    [/\bekranni\s+tasvirlab\s+ber\w*/, "ekranni tasvirlab ber menga"],
    [/\bnimadir\s+o'zgardimi\s+ekranda\b/, "nimadir o'zgardimi ekranda"],
    [/\bxato\s+xabari\s+chiqdi\s+nima\b/, "xato xabari chiqdi nima deyapti"],
    [/\bqaysi\s+qatorda\s+kursor\b/, "qaysi qatorda kursor turibdi"],
    [/\bekran\w*\s+(?:da\s+)?nima\s+(?:bor|turibdi|chiqdi|ko'rinyap|yozilgan|ochiq)/, "ekranda nima bor"],
    [/\bnima\s+ko'ryap\w*|\bnimani\s+ko'ryap\w*/, "nima ko'ryapsan"],
    [/\bekran\w*\s+(?:ga\s+)?(?:qara|ko'r|ko'rib\s+chiq|tahlil)/, "ekranga qara"],
    [/\bhozir\s+(?:nima|qaysi\s+(?:oyna|dastur|sahifa))\w*\s+(?:ochiq|turibdi|bor)/, "hozir nima ochiq turibdi"],
    [/\bmana\s+bu\s+(?:nima|nimaligini)|\bbu\s+nima\s+(?:o'zi|degani|ekan)/, "mana bu nima o'zi"],
    [/\bnima\s+bo'lyapti\s+(?:ekran|bu\s+yerda|mana)|\bbu\s+yerda\s+nima\s+bo'lyapti/, "bu yerda nima bo'lyapti"],
    [/\bshuni\s+(?:ko'r|qara|ko'rib\s+chiq)|\bmanabuni\s+(?:ko'r|qara)/, "shuni qara"],
    [/\bwhat'?s\s+on\s+(?:the\s+)?screen|\blook\s+at\s+(?:the\s+)?screen/, "what's on screen"],
  ],
  read_screen_text: [
    [/\b[a-z']{3,}\s+oyna\w*\s*(?:si)?\s*(?:ni)?\s*(?:o'qi|o'qib\s+ber|ko'rsat|ayt)/, "telegram oynasini o'qi"],
    [/\bekran(?:dagi|\s+dagi|da\s+gi)\s+(?:matn|yozuv|so'z|xabar|gap)\w*\s*(?:ni\s+)?(?:o'qi|ayt|o'qib)?/, "ekrandagi matnni o'qi"],
    [/\bbu\s+yerda\s+nima\s+(?:yozilgan|deyilgan|deb\s+yozilgan)|\bnima\s+deb\s+yozilgan/, "bu yerda nima yozilgan"],
    [/\b(?:yozuv|matn)\w*\s+(?:ni\s+)?(?:o'qib\s+ber|o'qi|ovoz\s+chiqarib)/, "yozuvni o'qib ber"],
    [/\bo'qib\s+ber\s+(?:buni|mana|ekran)|\bbuni\s+o'qib\s+ber/, "buni o'qib ber"],
    [/\bnimaligini\s+o'qi|\bnima\s+degan\s+(?:gap|yozuv|xabar)/, "nima degan yozuv bu"],
    [/\bread\s+(?:this|the\s+screen|it\s+aloud)\b|\bocr\b/, "read this"],
  ],
  screen_record: [
    [/\b(?:yozish|yozuv|yozib\s+olish|yozishni)\w*\s*(?:ni)?\s*(?:to'xtat|tugat|bas\s+qil|yakunla)/, "yozishni to'xtat"],
    [/\bekran\w*\s+(?:ni\s+)?(?:video|yozuv|yoz)\w*\s*(?:qil|ol|boshla|yoz)?/, "ekranni video qilib yoz"],
    [/\bscreen\s*record\w*|\bekran\s+yozuvi|\bzapis\w*\s+ekran/, "screen recording boshla"],
    [/\bvideoga\s+(?:ol|yoz|tushir)\w*\s+(?:ekran|nima\s+qilayotg)|\bnima\s+qilayotganimni\s+(?:yoz|video)/, "nima qilayotganimni videoga yoz"],
    [/\bdars\s+(?:yoz|video)\w*\s+(?:ekran|qil)|\bekran\s+(?:darsi|videosi)/, "ekran darsi yoz"],
  ],
  find_file: [
    [/\bpdf\s+fayllar\w*\s+ro'yxatla\w*/, "pdf fayllarimni ro'yxatla"],
    [/\b(?:fayl|hujjat|papka|video|rasm|surat|pdf|prezentatsiya|excel|word)\w*\s+(?:ni\s+)?(?:top|qidir|izla|topib)/, "faylni top"],
    [/\b(?:top|qidir|izla)\s+(?:ber|menga|bir)?\s*(?:fayl|hujjat|video|rasm|pdf)/, "qidir hujjatni"],
    [/\bqayerda\s+(?:turibdi|joylashgan|saqlangan|edi|ekan)\b|\bqayerga\s+saqlagan/, "qayerda turibdi shu fayl"],
    [/\b(?:nomli|degan|nomi)\s+(?:fayl|hujjat|video|rasm|papka)/, "kontrakt nomli fayl"],
    [/\bfayl\w*\s+(?:qayerda|qani|yo'qolib|yo'qoldi|topolmay)/, "fayl qayerda"],
    [/\bfind\s+(?:the\s+)?(?:file|doc|video|pdf)\w*|\bsearch\s+(?:for\s+)?files?\b/, "find the file"],
    [/\bkecha\s+(?:saqlagan|yozgan|yaratgan|ishlagan)\w*\s+(?:fayl|hujjat|video)|\bo'tgan\s+hafta\w*\s+(?:fayl|hujjat)/, "kecha saqlagan faylimni top"],
    [/\b\w+\.(?:pdf|docx?|xlsx?|pptx?|mp4|mov|png|jpe?g|psd|prproj|aep|zip)\b/, "hisobot.pdf ni top"],
    [/\bmenda\s+\w+\s+(?:fayli|hujjati|videosi)\w*\s+bor\s+edi|\bfaylim\w*\s+(?:bor\s+edi|kerak)/, "menda shartnoma fayli bor edi"],
  ],
  recent_files: [
    [/\bbugun\s+o'zgargan\s+fayllar\w*/, "bugun o'zgargan fayllarni ko'rsat"],
    [/\b(?:oxirgi|so'nggi|yaqinda|yaqinda\s+ochilgan)\s+(?:fayl|hujjat|ishlagan|ochgan|loyiha)\w*/, "oxirgi fayllarim"],
    [/\bkecha\s+(?:nima|qaysi)\s+(?:ishlagan|qilgan|ochgan)\w*/, "kecha nima ishlagan edim"],
    [/\bnima\s+(?:ish|fayl)\w*\s+(?:qilgan|ochgan|ishlagan)\w*\s+edim/, "nima ish qilgan edim"],
    [/\boxirgi\s+ochgan\w*|\bso'nggi\s+ochgan\w*/, "oxirgi ochganimni och"],
    [/\brecent\s+(?:files|docs|documents)\b/, "recent files"],
    [/\bishlagan\s+narsam\w*|\bbugun\s+(?:nima\s+)?ishlag\w*/, "bugun ishlagan narsalarim"],
  ],
  open_downloads: [
    [/\b(?:yuklama|yuklab\s+olingan|yuklangan|download)\w*\s*(?:lar\w*)?\s*(?:papka\w*)?\s*(?:ni\s+)?(?:och|ko'rsat|kir|ber)/, "yuklamalarni och"],
    [/\bdownloads?\s+(?:papka\w*|folder|ni|ga)\b/, "downloads papkasi"],
    [/\byuklab\s+olganlarim\w*|\byuklab\s+olgan\s+(?:narsa|fayl)\w*/, "yuklab olganlarimni ko'rsat"],
    [/\bnima\s+(?:yuklab|download)\s+(?:olgan|qilgan)\w*/, "nima yuklab olgan edim"],
    [/\bzagruzk\w*\s*(?:papka|och|ko'rsat)?/, "zagruzkalarni och"],
  ],
  open_desktop: [
    [/\b(?:ish\s*stoli|stol|desktop|rabochiy\s+stol)\w*\s*(?:papka\w*|dagi\s+fayl\w*)?\s*(?:ni\s+)?(?:och|ko'rsat|kir|ber|ga\s+o't)/, "ish stolini och"],
    [/\bdesktop\s+(?:papka\w*|folder)|\bdesktopdagi\s+fayl\w*/, "desktop papkasi"],
    [/\bstolimdagi\s+(?:fayl|narsa)\w*|\bish\s+stolidagi\s+(?:fayl|narsa)\w*/, "stolimdagi fayllarni ko'rsat"],
    [/\bstolga\s+(?:qara|nima|chiq)\w*/, "stolga qara nima bor"],
  ],
  open_documents: [
    [/\b(?:hujjatlar|documents?|dokumentlar)\w*\s*(?:papka\w*)?\s*(?:ni\s+)?(?:och|ko'rsat|kir|ga\s+o't)/, "hujjatlar papkasini och"],
    [/\bdocuments\s+(?:papka|folder|ni)\w*/, "documents papkasi"],
    [/\bhujjatlarim\w*\s*(?:ni\s+)?(?:och|ko'rsat|kir)?/, "hujjatlarimni ko'rsat"],
    [/\bmening\s+hujjatlarim|\bshaxsiy\s+hujjatlar/, "mening hujjatlarim"],
  ],
  open_folder: [
    [/\b(?:papka|katalog|direktoriya|folder)\w*\s*(?:ga|ni|ni\s+)?\s*(?:och|kir|o't|ko'rsat|ochib\s+ber)/, "papkani och"],
    [/\bfinder(?:da|ni|ga|\s+da|\s+ni|\s+ga)\s+(?:och|ko'rsat|kir|o't)/, "finderda och"],
    [/\bpapkaga\s+(?:kir|o't|bor|ket)/, "papkaga kir"],
    [/\b\w+\s+papkasi\w*\s+(?:ni\s+|ga\s+)?(?:och|kir|ko'rsat)/, "loyiha papkasini och"],
    [/\bichiga\s+kir\w*\s+(?:papka|fayl)|\bpapka\s+ichiga\s+kir/, "papka ichiga kir"],
    [/\bopen\s+(?:the\s+)?folder\b|\bgo\s+to\s+(?:the\s+)?folder\b/, "open folder"],
    [/\bfinderni\s+och|\bfinder\s+och/, "finderni och"],
  ],
  open_file: [
    [/\b(?:faylni?|hujjatni?|rasmni?|videoni?|pdfni?|prezentatsiyani?|excelni?|wordni?)\s+(?:och|ochib\s+ber|ko'rsat)/, "faylni och"],
    [/\bochib\s+ber\s+(?:fayl|hujjat|rasm|video|pdf)|\bochib\s+qo'y\s+(?:fayl|hujjat)/, "ochib ber hujjatni"],
    [/\b\w+\.(?:pdf|docx?|xlsx?|pptx?|mp4|mov|png|jpe?g)\s+(?:ni\s+)?(?:och|ko'rsat)/, "hisobot.pdf ni och"],
    [/\bshuni\s+och\b|\bbuni\s+och\b|\bmanabuni\s+och/, "shuni och"],
    [/\bfaylni\s+ishga\s+tushir|\bfayl\w*\s+(?:ga\s+)?kir\b/, "faylga kir"],
    [/\bopen\s+(?:the\s+)?(?:file|document|pdf|video)\b/, "open the file"],
  ],
  reveal_file: [
    [/\bfinder(?:da|\s+da)\s+(?:ko'rsat|och|ayt)\w*/, "finderda ko'rsat"],
    [/\bqayerda\s+joylashgan\w*\s*(?:ko'rsat|ayt)?|\bjoylashuvini\s+(?:ko'rsat|ayt|och)/, "qayerda joylashganini ko'rsat"],
    [/\bfayl\w*\s+(?:turgan|joylashgan)\s+papka\w*\s*(?:ni\s+)?(?:och|ko'rsat)?/, "fayl turgan papkani och"],
    [/\breveal\b|\bshow\s+in\s+finder\b/, "reveal in finder"],
    [/\basl\s+joyida\s+ko'rsat\w*/, "faylni asl joyida ko'rsat"],
    [/\bmanzilini\s+(?:ko'rsat|ayt)|\byo'lini\s+(?:ko'rsat|ayt)/, "yo'lini ko'rsat"],
  ],
  new_folder: [
    [/\byangi\s+papka\w*\s*(?:och|yarat|qil|oching|yaratib)?/, "yangi papka och"],
    [/\bpapka\s+(?:yarat|och|qil|ochib\s+ber|yaratib\s+ber|tuz)\w*/, "papka yarat"],
    [/\b(?:nomli|nomida|degan)\s+papka\w*\s*(?:yarat|och|qil)?/, "montaj nomli papka och"],
    [/\bnew\s+folder\b|\bmake\s+a\s+folder\b|\bcreate\s+a\s+folder\b/, "new folder"],
    [/\bjild\w*\s+(?:yarat|och|qil)|\bpapkacha\s+(?:och|yarat|qil)/, "papkacha yarat"],
  ],
  rename_file: [
    [/\bnomini\s+(?:o'zgartir|almashtir|alishtir|to'g'irla|qo'y)\w*/, "nomini o'zgartir"],
    [/\bqayta\s+nomla\w*|\bnomini\s+boshqa\s+qil/, "qayta nomla"],
    [/\brename\b/, "rename qil"],
    [/\b(?:fayl|papka|hujjat)\w*\s+(?:ning\s+)?nom\w*\s+(?:ni\s+)?(?:\w+\s+)?(?:qil|qo'y|ber|bo'lsin)/, "fayl nomini final qil"],
    [/\b\w+\s+(?:deb|nomi\s+bilan)\s+(?:nomla|ataymiz|o'zgartir|qayta\s+yoz)/, "final deb nomla"],
  ],
  move_file: [
    [/\b(?:fayl|hujjat|rasm|video)\w*\s+(?:ni\s+)?(?:ko'chir|siljit|o'tkaz|surib|olib\s+o't)/, "faylni ko'chir"],
    [/\bko'chirib\s+(?:qo'y|ber|tashla|o't)|\bko'chir\b/, "ko'chirib qo'y"],
    [/\b(?:papka|joy)\w*\s+(?:ga\s+)?(?:tashla|joyla|solib\s+qo'y|olib\s+qo'y|o'tkaz)/, "papkaga tashla"],
    [/\bjoyini\s+(?:o'zgartir|almashtir)|\bboshqa\s+(?:papka|joy)ga\s+(?:o't|ko'chir|qo'y)/, "joyini o'zgartir"],
    [/\bmove\s+(?:the\s+)?(?:file|it)\b|\bcut\s+and\s+paste\s+file/, "move the file"],
    [/\bsolib\s+qo'y\w*\s+(?:papka|ichiga)|\bichiga\s+solib\s+qo'y/, "papka ichiga solib qo'y"],
  ],
  trash_file: [
    [/\b(?:fayl|hujjat|rasm|video|papka)\w*\s+(?:ni\s+)?(?:o'chir|yo'q\s+qil|axlatga|tashlab\s+yubor|olib\s+tashla)/, "faylni o'chir"],
    [/\baxlat\w*\s+(?:(?:ga|qutisiga)\s+)?(?:tashla|yubor|sol|ot)/, "axlatga tashla"],
    [/\btrash\w*\s+(?:ga|ni)?\s*(?:yubor|tashla|ot)|\bmove\s+to\s+trash\b/, "trashga yubor"],
    [/\bkeraksiz\s+(?:fayl|narsa|hujjat)\w*\s+(?:ni\s+)?(?:o'chir|tashla|yo'q)/, "keraksiz fayllarni o'chir"],
    [/\bshuni\s+(?:o'chir|yo'q\s+qil|tashla)\b|\bbuni\s+(?:o'chir|yo'q\s+qil)\b/, "shuni o'chir"],
    [/\bdelete\s+(?:the\s+)?(?:file|folder|it|this)\b/, "delete the file"],
    [/\bkerak\s+emas\w*\s+(?:fayl|hujjat)\w*\s+(?:o'chir|ket)|\bortiqcha\s+fayl\w*\s+(?:o'chir|tashla)/, "ortiqcha fayllarni tashla"],
  ],
  read_file: [
    [/\bpackage\s+json\w*/, "package jsonni ochib ko'rsat"],
    [/\b(?:fayl|hujjat|matn|pdf|txt|word|doc)\w*\s+(?:ni\s+)?(?:o'qi|o'qib\s+ber|o'qib\s+chiq|ichini\s+ko'rsat)/, "faylni o'qi"],
    [/\b(?:fayl|hujjat)\w*\s+ichida\s+nima|\bichida\s+nima\s+(?:yozilgan|bor|deyilgan)/, "fayl ichida nima yozilgan"],
    [/\bmazmuni\s+(?:nima|qanday|ayt)|\bmazmunini\s+(?:ayt|ko'rsat|ber)/, "mazmunini ayt"],
    [/\bqisqacha\s+(?:mazmun|xulosa)\w*\s*(?:ber|ayt|qil)?/, "qisqacha mazmunini ber"],
    [/\bxulosa\s+(?:qil|chiqar|ber)\w*\s+(?:fayl|hujjat|pdf|matn)?/, "xulosa qil hujjatni"],
    [/\bsummari[sz]e\b|\bsummary\s+of\b/, "summarize this file"],
    [/\bko'rib\s+chiq\w*\s+(?:fayl|hujjat|pdf|shartnoma)\w*|\b(?:fayl|hujjat|pdf|shartnoma)\w*\s+(?:ni\s+)?ko'rib\s+chiq/, "hujjatni ko'rib chiq"],
  ],
  organize_folder: [
    [/\b(?:ish\s+stol|desktop|papka|jild)\w*\s*(?:ni)?\s*(?:tartibga\s+keltir|tartibla|saralab\s+ber|yig'ishtir|tozalab\s+ber)/, "ish stolini tartibga keltir"],
    [/\b(?:papka|yuklama|download|stol|ish\s*stoli|desktop)\w*\s+(?:ni\s+)?(?:tartibla|tartibga\s+sol|saralab|yig'ishtir|tozala|sort)/, "yuklamalarni tartibga sol"],
    [/\b(?:fayl)\w*\s+(?:ni\s+)?(?:saralab|tartibla|guruhla|turlarga\s+ajrat|ajratib)\s*(?:ber|qil)?/, "fayllarni saralab ber"],
    [/\bchalkash\w*\s+(?:ketgan\s+)?(?:papka|stol|fayl)\w*|\b(?:papka|stol|fayl)\w*\s+chalkash\w*|\bjuda\s+ko'p\s+fayl\w*\s+(?:to'planib|bor)/, "papka chalkashib ketgan"],
    [/\bstolni\s+(?:yig'ishtir|tartibla|tozala)|\bish\s+stolini\s+(?:yig'ishtir|tartibla|tozala)/, "stolni yig'ishtir"],
    [/\borganize\s+(?:my\s+)?(?:files|folder|desktop|downloads)|\bclean\s+up\s+(?:my\s+)?(?:desktop|downloads)/, "organize my downloads"],
    [/\btoifalarga\s+bo'l|\bturlariga\s+qarab\s+(?:ajrat|joyla|bo'l)/, "turlariga qarab ajrat"],
    [/\btozalab\s+ber\s+(?:papka|stol|yuklama)|\byig'ishtirib\s+ber\b/, "yig'ishtirib ber"],
  ],
  zip_files: [
    [/\bsiqilgan\s+holda\s+yubor\w*/, "faylni siqilgan holda yubor"],
    [/\b(?:arxivla|zip\s+qil|zip\s+ga|siqib\s+ber|siq\b|siqish|ziplab|arxiv\s+qil)/, "arxivla"],
    [/\bzip\w*\s+(?:ni\s+)?(?:och|chiqar|yech|ajrat)|\barxivdan\s+(?:chiqar|och|ajrat)|\barxivni\s+(?:och|oching|yech)/, "zip ni och"],
    [/\bunzip\b|\bextract\b|\brazarxivla\w*/, "unzip qil"],
    [/\bhajmini\s+kichraytir|\bkichikroq\s+qil\w*\s+(?:fayl|papka)/, "hajmini kichraytir"],
    [/\b(?:rar|7z|tar)\s+(?:ni\s+)?(?:qil|och|chiqar)/, "rar ni och"],
    [/\bzipla\w*|\bzip\s*(?:qil|la)\w*|\barxivla\w*/, "faylni zipla keyin pochta bilan yubor"],
  ],
  open_with: [
    [/\b(?:bilan|da|dastur\w*\s+bilan)\s+och\b.*\b(?:preview|quicktime|vlc|word|excel|photoshop|premiere|chrome|safari)|\b(?:preview|quicktime|vlc)\s+bilan\s+och/, "preview bilan och"],
    [/\b(?:preview|quicktime|vlc|word|excel|photoshop|premiere|vscode|safari|chrome)(?:\w*da|\s+da|\s+bilan)\s+(?:och|ko'r)/, "quicktimeda och"],
    [/\bboshqa\s+dastur\w*\s+bilan\s+och/, "boshqa dastur bilan och"],
    [/\bopen\s+(?:it\s+)?with\b/, "open with preview"],
    [/\bshu\s+fayl\w*\s+(?:ni\s+)?\w+\s+(?:da|bilan)\s+och/, "shu faylni preview da och"],
  ],
  open_app: [
    // 1.21.0 — “premiere pro ni och”: ikki so'zli dastur nomi + alohida yozilgan qo'shimcha
    [/\b(?:premiere\s*pro|after\s*effects|visual\s*studio|final\s*cut|davinci\s*resolve|google\s*chrome|vs\s*code)\s*(?:ni|ga|da)?\s*(?:och|ochib|ishga\s+tushir|yoq|chiqar)\w*/, "premiere pro ni och"],
    [/\b(?:dastur|ilova|programma|app)\w*\s+(?:ni\s+)?(?:och|ishga\s+tushir|yoq|ochib\s+ber|boshla)/, "dasturni och"],
    // “kalkulyatorni och” — DASTURNI ochish, hisoblash emas (ilgari `calculate` niyatiga tushardi).
    [/\b(?:kalkulyator|calculator|hisoblagich)\w*\s*(?:ni\s+)?(?:och|ochib\s+ber|ishga\s+tushir|yoq)/, "kalkulyatorni och"],
    [/\bishga\s+tushir\w*|\bishga\s+sol\b|\bzapusk\w*/, "ishga tushir"],
    [/\b(?:telegram|chrome|safari|premiere|photoshop|after\s*effects|figma|zoom|slack|spotify|notes|mail|terminal|vscode|code|whatsapp|capcut|finder|calendar|claude)\w*\s+(?:ni\s+)?(?:och|ochib\s+ber|yoq|ishga|oching)/, "telegramni och"],
    [/\b(?:och|oching|ochib\s+ber|ochib\s+qo'y)\s+(?:telegram|chrome|safari|premiere|photoshop|figma|zoom|slack|spotify|notes|mail|terminal|vscode|whatsapp|capcut|calendar|claude)/, "och chrome"],
    [/\blaunch\b|\bstart\s+(?:the\s+)?app\b|\bopen\s+(?:the\s+)?(?:app|application)\b/, "launch telegram"],
    [/\botkro[yij]\b|\bzapust\w*|\bvklyuchi\s+(?:telegram|chrome|safari|prilojenie)/, "otkroy telegram"],
    [/\bbrauzer\w*\s+(?:ni\s+)?(?:och|ochib|yoq)|\bbrauzerni\s+ishga/, "brauzerni och"],
    [/\bqaytadan\s+och\w*\s+(?:dastur|ilova)|\bqayta\s+och\s+(?:dastur|ilova)|\b(?:dastur|ilova)\w*\s+(?:ni\s+)?qayta\s+(?:och|ishga)/, "dasturni qayta och"],
    [/\bpochta\w*\s+(?:ni\s+)?(?:och|ochib)|\bkalendar\w*\s+(?:ni\s+)?(?:och|ochib)|\beslatmalar\s+(?:ni\s+)?och/, "kalendarni och"],
  ],
  quit_app: [
    [/\b(?:dastur|ilova|programma|app)\w*\s+(?:ni\s+)?(?:yop|yopib|quit|to'xtat|o'chir)/, "dasturni yop"],
    [/\b(?:telegram|chrome|safari|premiere|photoshop|figma|zoom|slack|spotify|notes|mail|terminal|vscode|whatsapp|capcut|claude)\w*\s+(?:ni\s+)?(?:yop|yopib\s+qo'y|quit|to'xtat|o'chir)/, "telegramni yop"],
    [/\b(?:dasturdan|ilovadan)\s+chiq\w*/, "dasturdan chiq"],
    [/\bquit\b|\bclose\s+(?:the\s+)?(?:app|application)\b|\bkill\s+(?:the\s+)?app\b/, "quit chrome"],
    [/\bqotib\s+qolgan\s+(?:dastur|ilova)\w*\s*(?:ni\s+)?(?:yop|o'chir|to'xtat)|\bjavob\s+bermayotgan\s+(?:dastur|ilova)/, "qotib qolgan dasturni yop"],
    [/\bhamma\s+(?:dastur|ilova)\w*\s*(?:ni\s+)?(?:yop|o'chir|quit)/, "hamma dasturlarni yop"],
    [/\bforce\s+quit\b|\bmajburan\s+yop\w*/, "majburan yop"],
    [/\bzakroy\s+(?:telegram|chrome|safari|premiere|photoshop|figma|zoom|slack|spotify|notes|mail|terminal|vscode|whatsapp|capcut|claude|prilojenie|programmu)/, "zakroy telegram"],
  ],
  switch_app: [
    [/\b(?:dastur|oyna|ilova)\w*\s+(?:(?:ga|ni)\s+)?(?:o't|qayt|chiq)/, "dasturga o't"],
    [/\boldinga\s+(?:chiqar|olib\s+chiq|ol)\w*/, "oldinga chiqar"],
    [/\b(?:telegram|chrome|safari|premiere|photoshop|figma|zoom|slack|spotify|notes|mail|terminal|vscode|whatsapp|capcut|claude|finder)(?:\w*ga|\w*ka|\s+ga|\s+ka)\s+(?:o't|qayt|kir|chiq)/, "telegramga o't"],
    [/\b(?:oynasini|oynaga)\s+(?:ko'rsat|o't|chiq|qayt)/, "chrome oynasini ko'rsat"],
    [/\bswitch\s+to\b|\bgo\s+to\s+(?:the\s+)?(?:app|window)\b|\bbring\s+up\b/, "switch to chrome"],
    [/\bkeyingi\s+(?:dastur|oyna|ilova)\w*\s*(?:ga)?|\boldingi\s+(?:dastur|oyna|ilova)\w*\s*(?:ga)?/, "oldingi dasturga qayt"],
    [/\bcmd\s*\+?\s*tab\b|\balt\s*\+?\s*tab\b/, "cmd tab qil"],
  ],
  whats_open: [
    [/\bqaysi\s+(?:dastur|ilova|oyna|app)\w*\s+(?:ochiq|ishlay|yoniq|turibdi)/, "qaysi dasturlar ochiq"],
    [/\b(?:nimalar|nima)\s+(?:ochiq|ishlayap|yoniq|ishga\s+tushgan)/, "nimalar ochiq"],
    [/\bochiq\s+(?:dastur|ilova|oyna)\w*/, "ochiq oynalar"],
    [/\bhozir\s+nima\s+(?:ochiq|ishlayap|yoniq)/, "hozir nima ishlayapti"],
    [/\bwhat'?s\s+(?:running|open)\b|\bwhich\s+apps?\s+(?:are\s+)?open/, "what's running"],
    [/\bishlayotgan\s+(?:dastur|ilova|jarayon)\w*|\bfondagi\s+(?:dastur|ilova)\w*/, "ishlayotgan dasturlar"],
  ],
  arrange_windows: [
    [/\boynalar\w*\s+(?:ni\s+)?(?:tartibla|yonma-?yon|qatorla|joyla|terib|taxla|yig')/, "oynalarni tartibla"],
    [/\bekran\w*\s+(?:ni\s+)?(?:ikkiga|ikki\s+qismga|ikki\s+bo'lakka|yarimiga)\s*(?:bo'l|ajrat)?/, "ekranni ikkiga bo'l"],
    [/\b(?:yonma-?yon|ro'parama-?ro'para)\s+(?:qo'y|joyla|och|qil)/, "yonma-yon qo'y"],
    [/\bsplit\s*(?:view|screen)\b|\btile\s+windows\b/, "split view"],
    [/\bchap\s+(?:tomon|yarm)\w*.*\b(?:o'ng|ong)\s+(?:tomon|yarm)/, "chap tomonga telegram o'ng tomonga chrome"],
    [/\bbirini\s+chapga\s*,?\s*birini\s+o'ngga|\bbiri\s+chapda\s*,?\s*biri\s+o'ngda/, "birini chapga birini o'ngga qo'y"],
    [/\boynalarni\s+(?:bir\s+joyga|markazga)\s+(?:yig'|to'pla|keltir)|\bhamma\s+oyna\w*\s+(?:ni\s+)?(?:yig'ishtir|terib)/, "hamma oynalarni yig'ishtir"],
  ],
  close_window: [
    [/^\s*shuni\s+yop\s*$/, "shuni yop"],
    [/^\s*(?:yop|yopgin|yoping|yopib\s+qo'y)\s*$/, "yop"],
    [/\boyna\w*\s+(?:ni\s+)?(?:yop|yopib\s+qo'y|yopib\s+tashla|berk)/, "oynani yop"],
    [/\bshu\s+oyna\w*\s+(?:ni\s+)?(?:yop|kerak\s+emas)|\bbu\s+oyna\w*\s+(?:ni\s+)?yop/, "shu oynani yop"],
    [/\bclose\s+(?:the\s+)?window\b|\bcmd\s*\+?\s*w\b/, "close window"],
    [/\byopib\s+tashla\s+(?:buni|shuni|oyna)|\bbuni\s+yopib\s+qo'y/, "buni yopib qo'y"],
    [/\bpopup\w*\s+(?:ni\s+)?(?:yop|o'chir)|\breklama\w*\s+(?:ni\s+)?(?:yop|o'chir)|\bdialog\w*\s+(?:ni\s+)?yop/, "reklamani yop"],
    [/\bzakroy\s+(?:eto|okno|ego|vkladku)|\bzakroy\b(?!\s+(?:telegram|chrome|safari|premiere|photoshop|figma|zoom|slack|spotify|notes|mail|terminal|vscode|whatsapp|capcut|claude))/, "zakroy eto"],
  ],
  minimize_window: [
    [/\boyna\w*\s+(?:ni\s+)?(?:kichraytir|yig'|pastga\s+tushir|minimize|yashir)/, "oynani kichraytir"],
    [/\bminimi[sz]e\b|\bhide\s+(?:the\s+)?window\b|\bcmd\s*\+?\s*m\b/, "minimize"],
    [/\byig'ib\s+qo'y\b|\byashirib\s+qo'y\w*\s+(?:oyna|dastur)|\bdockga\s+(?:tushir|yig')/, "yig'ib qo'y"],
    [/\bdasturni\s+yashir\b|\bhide\s+(?:the\s+)?app/, "dasturni yashir"],
  ],
  fullscreen: [
    [/\bto'liq\s+ekran\w*|\btoliq\s+ekran\w*|\bbutun\s+ekran\w*/, "to'liq ekran qil"],
    [/\bfull\s*screen\b|\bfullscreen\b/, "fullscreen"],
    [/\bkattalashtir\w*\s+(?:oyna|ekran)|\boynani\s+(?:kengaytir|kattalashtir|yoy)/, "oynani kengaytir"],
    [/\bekranni\s+(?:to'ldir|egalla)|\bpolniy\s+ekran/, "ekranni to'ldir"],
    [/\bto'liq\s+ekrandan\s+chiq|\bekrandan\s+chiq\s+to'liq|\bexit\s+full\s*screen/, "to'liq ekrandan chiq"],
  ],
  open_settings: [
    [/\bsozlama\w*\s*(?:ni\s+)?(?:och|oching|ko'rsat|kir)?|\bsettings\b|\bnastroyk\w*/, "sozlamalarni och"],
    [/\b(?:displey|monitor|ekran)\s+sozlama\w*|\bekran\s+(?:razreshen|o'lcham|chastota)\w*/, "displey sozlamalari"],
    [/\b(?:tovush|ovoz)\s+sozlama\w*|\bsound\s+settings\b/, "tovush sozlamalari"],
    [/\bsystem\s+settings\b|\bsistem\w*\s+sozlama\w*|\btizim\s+sozlama\w*/, "tizim sozlamalari"],
    [/\bprinter\w*\s+(?:ni\s+)?(?:ula|sozla|qo'sh)|\bklaviatura\s+sozlama\w*|\bmish\w*\s+sozlama\w*|\btrackpad\s+sozlama\w*/, "printer ulash"],
    [/\bprivacy\b|\bmaxfiylik\s+sozlama\w*|\bxavfsizlik\s+sozlama\w*/, "maxfiylik sozlamalari"],
    [/\bhisob\s+sozlama\w*|\bapple\s*id\b|\bicloud\s+sozlama\w*/, "icloud sozlamalari"],
    [/\bfon\s+rasm\w*\s*(?:ni\s+)?(?:o'zgartir|almashtir|qo'y)|\bwallpaper\b|\bobo[iy]\w*\s+(?:ni\s+)?(?:o'zgartir|qo'y)/, "fon rasmini o'zgartir"],
  ],
  toggle_wifi: [
    [/\bwi-?\s?fi\w*\s+(?:ni\s+)?(?:yoq|o'chir|ulan|uz|qayta)/, "wifi ni yoq"],
    [/\bwi-?\s?fi(?:\w*ga|\w*dan|\s+ga|\s+dan)\s+(?:ulan|uz|chiq|ula)/, "wifiga ulan"],
    [/\bboshqa\s+wi-?\s?fi\w*\s+(?:ga)?\s*(?:ulan|o't)?|\bwi-?\s?fi\s+(?:ni\s+)?almashtir/, "boshqa wifiga ulan"],
    [/\bturn\s+(?:on|off)\s+wi-?fi\b|\bwi-?fi\s+(?:on|off)\b/, "turn off wifi"],
    [/\bsetga\s+ulan\w*\s+(?:ber|qil)|\binternetga\s+ula\w*\s+(?:ber|qil)/, "internetga ulab ber"],
    [/\bparolini\s+(?:ko'rsat|ayt)\w*\s+wi-?fi|\bwi-?fi\s+parol\w*/, "wifi parolini ko'rsat"],
  ],
  toggle_bluetooth: [
    [/\bbluetooth\w*\s*(?:ni\s+)?(?:yoq|o'chir|ulan|uz|och|qayta)/, "bluetooth ni yoq"],
    // Egasi “blutus/blyutuz/bluto‘z” deb aytadi, STT ham shunday yozadi.
    [/\b(?:blu|blyu)to?['‘]?[ouz]*[sz]\w*\s*(?:ni\s+)?(?:yoq|yoqib|o'chir|o'chirib|ulan|uz|och)/, "blutusni yoqib qo'y"],
    [/\b(?:blutus|blyutuz|bluetus|blutuz)\b/, "blutus"],
    [/\b(?:quloqchin|naushnik|airpods|kolonka|speaker|klaviatura|sichqoncha|mish)\w*\s*(?:ni\s+)?(?:ula|ulab|ulan|ul\b|bog'la)/, "quloqchinni ulab ber"],
    [/\bbluetooth\b/, "bluetooth"],
    [/\bairpods\w*\s+(?:ni\s+)?(?:ula|ulab|yoq|ishlat)|\bairpods\b/, "airpods ni ula"],
    [/\bsimsiz\s+(?:quloqchin|naushnik|kolonka)\w*\s*(?:ni\s+)?(?:ula|yoq|qidir)/, "simsiz quloqchinni ula"],
  ],
  do_not_disturb: [
    [/\bhech\s+narsa\s+bildirma\b/, "ertalabgacha hech narsa bildirma"],
    [/\bbezovta\s+qil\w*|\bxalaqit\s+ber\w*|\bxalaqit\s+qilma/, "bezovta qilma"],
    [/\bdo\s+not\s+disturb\b|\bdnd\b|\bfocus\s*(?:mode|rejim\w*)/, "do not disturb yoq"],
    [/\bfokus\s*(?:rejim\w*|mode)|\bdiqqat\s+rejim\w*|\bkonsentratsiya\s+rejim\w*/, "fokus rejimini yoq"],
    [/\bbildirishnoma\w*\s+(?:ni\s+)?(?:o'chir|yop|to'xtat|jim)|\bnotifications?\s+(?:off|o'chir)/, "bildirishnomalarni o'chir"],
    [/\bdars\s+qil\w*\s+(?:yotib|yapman|yapman)|\bish\s+qilyapman\s+(?:hech\s+kim|bezovta)|\bhech\s+kim\s+(?:bezovta|xalaqit)/, "ish qilyapman hech kim bezovta qilmasin"],
    [/\bsilent\s+(?:mode|rejim)|\bjim\s+rejim\w*/, "jim rejim yoq"],
  ],
  keyboard_layout: [
    [/\btil\s+qo'shib\s+qo'y\w*\s+klaviatura\w*/, "til qo'shib qo'y klaviaturaga"],
    [/\bo'zbek\s+klaviaturasini\s+qo'sh\w*/, "o'zbek klaviaturasini qo'sh"],
    [/\bklaviatura\w*\s+(?:tilini?|raskladka\w*)\s*(?:ni\s+)?(?:o'zgartir|almashtir|qil|o't)?/, "klaviatura tilini o'zgartir"],
    [/\braskladk\w*\s*(?:ni\s+)?(?:o'zgartir|almashtir|o't|qil)?/, "raskladkani almashtir"],
    [/\bkirill\w*\s+(?:ga|ni)?\s*(?:o't|qil|yoz)|\blotin\w*\s+(?:ga|ni)?\s*(?:o't|qil|yoz)|\binglizcha\s+(?:yozaylik|klaviatura|raskladka)/, "kirillga o't"],
    [/\bharflar\s+(?:chiqmay|noto'g'ri|boshqacha)\s*(?:yozyap|chiqyap)?|\bklaviatura\s+(?:ishlamay|noto'g'ri|boshqa\s+harf)/, "harflar noto'g'ri chiqyapti"],
    [/\bkeyboard\s+(?:layout|language)\b|\bswitch\s+(?:the\s+)?(?:keyboard|input)/, "keyboard layout"],
  ],
  new_tab: [
    [/\byangi\s+(?:tab|vkladka|varaq|sahifa|oyna)\w*\s*(?:och|oching|qil)?/, "yangi tab och"],
    [/\b(?:tab|vkladka|varaq)\w*\s+(?:ni\s+)?(?:och|oching|qo'sh|yarat)/, "tab och"],
    [/\bnew\s+tab\b|\bopen\s+(?:a\s+)?new\s+tab\b|\bcmd\s*\+?\s*t\b/, "new tab"],
    [/\bbo'sh\s+(?:tab|sahifa|vkladka)\w*|\byana\s+bitta\s+(?:tab|vkladka|oyna)/, "yana bitta tab och"],
  ],
  close_tab: [
    [/\b(?:instagram|insta|reels|rils|facebook|feysbuk|tiktok|youtube|yutub|twitter)\w*\s*(?:dan|ni|ga|da)?\s*(?:chiqib\s*ket|chiq|yop|o'chir|berkit)/, "instagramdan chiqib ket"],
    [/\b(?:varaq|tab|zakladka|sahifa)\w*\s*(?:ni|ni\s+)?(?:yop|o'chir|berkit)/, "varaqni yop"],
    [/\b(?:shu|bu|o'sha)\s+(?:varaq|tab|sahifa)\w*\s*(?:ni)?\s*(?:yop|o'chir)/, "shu varaqni yop"],
    [/\bclose\s+(?:this\s+)?tab\b/, "close tab"],
    [/\b(?:tab|vkladka|varaq)\w*\s+(?:ni\s+)?(?:yop|o'chir|yopib|berk)/, "tabni yop"],
    [/\bshu\s+(?:sahifa|sayt|tab|vkladka)\w*\s+(?:ni\s+)?(?:yop|kerak\s+emas)|\bbu\s+(?:sahifa|sayt|tab)\w*\s+(?:ni\s+)?yop/, "shu sahifani yop"],
    [/\bclose\s+(?:the\s+)?(?:tab|page)\b/, "close tab"],
    [/\bortiqcha\s+(?:tab|vkladka)\w*\s*(?:ni\s+)?(?:yop|o'chir)|\bkeraksiz\s+(?:tab|vkladka)\w*\s*(?:ni\s+)?(?:yop|o'chir)/, "keraksiz tablarni yop"],
    [/\bhamma\s+(?:tab|vkladka)\w*\s*(?:ni\s+)?(?:yop|o'chir)|\bboshqa\s+(?:tab|vkladka)\w*\s*(?:ni\s+)?yop/, "boshqa tablarni yop"],
  ],
  reload_page: [
    [/\bsahifa\w*\s+(?:ni\s+)?(?:yangila|qayta\s+yukla|refresh|qayta\s+och)/, "sahifani yangila"],
    [/\brefresh\b|\breload\b|\bobnovi\w*/, "refresh qil"],
    [/\bqayta\s+yukla\b|\byangilab\s+ko'r\w*|\bqayta\s+urinib\s+ko'r\w*\s+sahifa/, "qayta yukla"],
    [/\bsayt\w*\s+(?:ni\s+)?(?:yangila|qayta\s+yukla)|\bsahifa\s+(?:yuklanmay|qotib|ochilmay)/, "sahifa yuklanmayapti"],
    [/\bcmd\s*\+?\s*r\b/, "cmd r bos"],
  ],
  go_back: [
    [/\borqaga\s+(?:qayt|o't|bor|qaytar|ket)\w*/, "orqaga qayt"],
    [/\boldingi\s+(?:sahifa|sayt|oyna)\w*\s*(?:ga)?\s*(?:qayt|o't|bor|kir)?/, "oldingi sahifaga qayt"],
    [/\bgo\s+back\b|\bback\s+(?:please|qil)?\b$|\bbrowser\s+back\b/, "go back"],
    [/\bnazad\b|\bnazadga\s+(?:qayt|o't)|\bavvalgi\s+(?:sahifa|oyna)\w*/, "nazad qayt"],
    [/\bqaytib\s+kel\w*\s+(?:sahifa|sayt)|\bbundan\s+chiq\w*\s+(?:qayt|orqaga)/, "qaytib kel sahifaga"],
  ],
  go_forward: [
    [/\boldinga\s+(?:o't|bor|yur|ket)\b/, "oldinga o't"],
    [/\bkeyingi\s+sahifa\w*\s*(?:ga)?\s*(?:o't|bor|kir)?/, "keyingi sahifaga o't"],
    [/\bgo\s+forward\b|\bforward\s+qil\b/, "go forward"],
    [/\borqaga\s+qaytganimni\s+(?:bekor|ol)|\bqaytadan\s+oldinga/, "qaytadan oldinga"],
  ],
  scroll_down: [
    [/\b(?:biroz\s+)?pastroqqa\s+(?:aylantir|sur|tush)\w*/, "biroz pastroqqa aylantir"],
    [/\bpastga\s+(?:tush|aylantir|sur|scroll|bor|yur|qara)\w*/, "pastga tush"],
    [/\bpastroq\s+(?:aylantir|tush|qara|sur)\w*/, "pastroq aylantir"],
    [/\bscroll\s+down\b|\bscroll\s+qil\b|\bscrolla\w*/, "scroll down"],
    [/\bdavomini\s+(?:ko'rsat|ko'r|qara)|\bkeyingisini\s+ko'rsat\s+(?:sahifa|ro'yxat)|\bnarigi\s+(?:qismi|tomoni)ni\s+ko'rsat/, "davomini ko'rsat"],
    [/\bsahifa\w*\s+(?:ning\s+)?(?:oxiri|pastki|quyi)\w*\s*(?:ga)?\s*(?:tush|bor|o't)?/, "sahifaning oxiriga tush"],
    [/\bquyiga\s+(?:tush|aylantir|bor)\w*/, "quyiga tush"],
  ],
  scroll_up: [
    [/\b(?:tepaga|yuqoriga|tepa\s+ga)\s+(?:ko'tar|chiq|aylantir|sur|scroll|qayt|bor)\w*/, "tepaga ko'tar"],
    [/\byuqoriroq\s+(?:aylantir|chiq|qara|sur)\w*/, "yuqoriroq aylantir"],
    [/\bscroll\s+up\b/, "scroll up"],
    [/\bsahifa\w*\s+(?:ning\s+)?(?:boshi|tepasi|yuqori)\w*\s*(?:ga)?\s*(?:chiq|qayt|bor)?/, "sahifaning boshiga chiq"],
    [/\bboshiga\s+(?:qayt|chiq|o't|bor)\w*/, "boshiga qayt"],
    [/\boldingi\s+(?:qism|gap|joy)ga\s+(?:qayt|chiq|ko'tar)|\bbir\s+oz\s+(?:tepaga|yuqoriga)/, "bir oz tepaga"],
  ],
  find_in_page: [
    [/\bsahifa\w*\s*(?:da|dan)\s*(?:so'z|matn|gap|nom)?\w*\s*(?:ni)?\s*qidir\w*/, "sahifada so'z qidir"],
    [/\bsahifa(?:dan|\s+dan|\s+ichidan|ichidan)\s+(?:qidir|top|izla)\w*/, "sahifadan qidir"],
    [/\bbu\s+(?:sahifa|sayt|hujjat)(?:\w*dan|\w*da|\s+dan|\s+ichidan)\s+(?:qidir|top|izla)\w*/, "bu saytdan qidir"],
    [/\bcmd\s*\+?\s*f\b|\bfind\s+(?:on|in)\s+(?:the\s+)?page\b|\bctrl\s*\+?\s*f\b/, "cmd f"],
    [/\b(?:so'z|gap|iborani?)\w*\s+(?:ni\s+)?(?:sahifadan|hujjatdan|matndan)\s+(?:top|qidir)/, "so'zni sahifadan top"],
    [/\bshu\s+(?:so'z|gap)\w*\s+(?:qayerda|qani)\s*(?:sahifa|matn|hujjat)?|\bqayerda\s+yozilgan\s+(?:sahifa|matn|hujjat)/, "shu so'z qayerda yozilgan"],
  ],
  open_site: [
    [/\b(?:sayt|sahifa|link|havola|ssilka|url|veb)\w*\s*(?:ga|ni|ini)?\s*(?:kir|och|oching|o't|ochib\s+ber|ko'rsat)/, "saytga kir"],
    [/\b\w+\.(?:com|uz|org|net|io|ru|dev|app|ai)\b/, "google.com ga kir"],
    [/\b(?:google|gugl|youtube|yutub|gmail|facebook|instagram|twitter|linkedin|github|wikipedia|vikipediya|olx|kun\.uz|gazeta|telegram\s+web|netflix|amazon|aliexpress|uzum|yandex|bing|vk)\w*\s*(?:ga|ni|ini)?\s*(?:kir|och|oching|o't|ochib\s+ber)/, "youtubega kir"],
    [/\bbrauzer(?:da|\s+da|\s+orqali)\s+(?:och|kir|top)/, "brauzerda och"],
    [/\bgo\s+to\s+\w+\.\w+|\bopen\s+(?:the\s+)?(?:website|site|link|url)\b|\bnavigate\s+to\b/, "go to google.com"],
    [/\bhttps?:\/\/\S+/, "https://example.com ni och"],
    [/\bgmail\w*\s*(?:ga|ni)?\s*(?:kir|och)|\bpochtamga\s+kir/, "gmailga kir"],
  ],
  web_search: [
    [/\b(?:google|gugl|googleda|guglda|internet|internetdan|yandex)\w*\s*(?:da|dan)?\s*(?:qidir|top|izla|qil|ko'r|so'ra)/, "googleda qidir"],
    [/\binternetdan\s+(?:qidirib|top|izlab|ma'lumot|so'rab)\w*/, "internetdan qidirib ber"],
    [/\b(?:haqida|to'g'risida)\s+(?:ma'lumot|malumot|yangilik)\w*\s*(?:top|qidir|ber|ayt)?/, "tesla haqida ma'lumot top"],
    [/\bnarx\w*\s+(?:ni\s+)?(?:qidir|top|ko'r|bilib|aytib)|\bqancha\s+turadi\b|\bnecha\s+pul\b|\bqancha\s+bo'ladi\s+\w+\s+narxi/, "iphone narxini qidir"],
    [/\bgugl\s+qil\w*|\bgoogle\s+qil\w*|\bguglla\w*/, "gugl qil"],
    [/\bsearch\s+(?:for|the\s+web|google|online)\b|\bgoogle\s+it\b|\blook\s+up\b/, "google it"],
    [/\bkim\s+(?:edi|bo'lgan|u)\s+\w+|\bnima\s+(?:u|bu)\s+\w+\s+(?:degani|nima)|\bnima\s+degani\b/, "nima degani"],
    [/\byangilik\w*\s+(?:top|ko'rsat|qidir|ber)|\bso'nggi\s+xabar\w*\s+(?:internet|dunyo|yangilik)/, "yangiliklarni top"],
  ],
  youtube_play: [
    [/\b(?:youtube|yutub|ytub|yutyub)\w*\s*(?:da|dan|ga)?\s*(?:qo'y|qidir|top|och|ko'rsat|chal|qidiring)/, "youtubeda qo'y"],
    [/\bvideo\s+(?:top|qo'y|qidir|ko'rsat|chiqar)\w*\s*(?:youtube)?/, "video top"],
    [/\b(?:klip|kuy|qo'shiq|konsert|film|serial|multfilm|dars|tutorial)\w*\s+(?:ni\s+)?(?:youtube|yutub)\w*\s*(?:dan|da)?\s*(?:qo'y|top|och|chal)?/, "klipni youtubedan qo'y"],
    [/\bplay\s+\w+.*\b(?:on\s+)?youtube\b|\byoutube\s+play\b/, "play on youtube"],
    [/\bko'rmoqchiman\b|\bko'rgim\s+kel\w*|\bko'rsat\w*\s+menga\s+(?:video|film|klip)/, "video ko'rmoqchiman"],
    [/\bvideo\s+dars\w*\s+(?:top|qidir|ko'rsat)|\bo'rgat\w*\s+video\w*\s+(?:top|qidir)/, "video dars top"],
  ],
  read_page: [
    [/\bsahifaning\s+sarlavhasi\s+nima\b/, "bu sahifaning sarlavhasi nima"],
    [/\bsahifa\w*\s*(?:dagi)\s*[^.!?]{0,25}\s*(?:ayt|o'qi|top|ko'rsat)/, "sahifadagi narxni ayt"],
    [/\b(?:sahifa|sayt|maqola|post|xabar|yangilik)\w*\s+(?:ni\s+)?(?:o'qi|o'qib\s+ber|o'qib\s+chiq|tahlil|xulosa|qisqartir|aytib\s+ber)/, "sahifani o'qi"],
    [/\bshu\s+(?:sayt|sahifa|maqola)\w*\s+(?:da|ning)?\s*nima\s+(?:yozilgan|deyilgan|haqida|bor)/, "shu saytda nima yozilgan"],
    [/\bbu\s+(?:maqola|post|sahifa|sayt)\w*\s+(?:nima\s+haqida|nima\s+deydi|nimani\s+aytyapti)/, "bu maqola nima haqida"],
    [/\bsahifa\w*\s+(?:ning\s+)?(?:qisqacha\s+)?(?:mazmun|xulosa|mohiyat)/, "sahifaning mazmunini ayt"],
    [/\bsummari[sz]e\s+(?:this\s+)?(?:page|article|site)|\bwhat\s+does\s+this\s+(?:page|article)\s+say/, "summarize this page"],
    [/\bqisqa\s+qilib\s+ayt\s+(?:sahifa|maqola|sayt)|\bmaqolani\s+qisqacha/, "maqolani qisqacha ayt"],
  ],
  list_tabs: [
    [/\b(?:ochiq\s+)?(?:varaq|tab|sahifa)\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:ayt|sana|ro'yxat|ko'rsat|qara)/, "ochiq varaqlarni ayt"],
    [/\bqaysi\s+(?:tab|vkladka|sayt|sahifa)\w*\s+(?:ochiq|bor|turibdi)/, "qaysi vkladkalar ochiq"],
    [/\bochiq\s+(?:tab|vkladka|sayt|sahifa)\w*/, "ochiq saytlar"],
    [/\b(?:tab|vkladka)\w*\s+(?:ro'yxat|royxat|lar\s+ro'yxati|ni\s+ko'rsat)/, "tablar ro'yxati"],
    [/\bbrauzerda\s+nima\s+(?:ochiq|turibdi|bor)|\bchromeda\s+nima\s+(?:ochiq|bor)/, "brauzerda nima ochiq"],
    [/\bfocus\s+tab\b|\b(?:tab|vkladka)ga\s+(?:o't|kir|qayt)\b/, "vkladkaga o't"],
  ],
  translate: [
    [/\btarjima\s*(?:qil|qilib|qilib\s+ber|qilib\s+ayt|et)?\b/, "tarjima qil"],
    [/\b(?:o'zbekcha|ruscha|inglizcha|turkcha|arabcha|koreyscha)\w*\s+(?:ga|da|qilib)?\s*(?:o'gir|tarjima|ayt|yoz|qil)\b/, "inglizchaga o'gir"],
    [/\b(?:ruschadan|inglizchadan|turkchadan|o'zbekchadan)\s+\w+/, "inglizchadan o'zbekchaga"],
    [/\bbu\s+nima\s+degani\b|\bnima\s+degani\s+(?:bu|o'zi)\b|\bma'nosi\s+nima\b|\bma'nosini\s+(?:ayt|top)/, "bu nima degani"],
    [/\btranslate\b|\bin\s+(?:english|russian|uzbek)\b|\bhow\s+do\s+you\s+say\b/, "translate this"],
    [/\bperevedi\b|\bperevod\b|\bpo\s+russki\b/, "perevedi"],
    [/\b(?:qanday|qanaqa)\s+(?:aytiladi|yoziladi|deyiladi)\s+(?:inglizcha|ruscha|o'zbekcha)?|\b(?:inglizcha|ruscha|o'zbekcha|turkcha)\s+(?:qanday|qanaqa)\s+(?:aytiladi|yoziladi|deyiladi)/, "inglizcha qanday aytiladi"],
  ],
  send_message: [
    [/\b(?:xabar|sms|habar|message|msg)\w*\s+(?:yoz|yubor|jo'nat|jonat|yoz\s+ber|qoldir|tashla)/, "xabar yoz"],
    [/\b\w{3,}(?:ga|ka|qa)\s+(?:yoz|yozib\s+qo'y|yozib\s+yubor|jo'nat|yubor|ayt|xabar)\w*\b/, "Sanjarga yoz"],
    [/\b(?:telegram|whatsapp|vatsap|imessage|instagram|messenger)\w*\s*(?:da|orqali|dan)?\s+.*\b(?:yoz|yubor|jo'nat|ayt)/, "telegramda Sanjarga yoz"],
    [/\bunga\s+(?:ayt|yoz|yubor|jo'nat|javob)\w*|\bshunga\s+(?:ayt|yoz|javob)\w*/, "unga ayt kechikaman"],
    [/\bjavob\s+(?:yoz|qaytar|ber|yubor)\w*/, "javob yoz"],
    [/\bsend\s+(?:a\s+)?(?:message|text|msg)\b|\btext\s+\w+\b|\bmessage\s+\w+\s+(?:that|saying)/, "send a message to Sanjar"],
    [/\bsalom\s+(?:de|degin|ayt|yoz)\w*\s+\w+|\b\w{3,}(?:ga|ka|qa)\s+salom\s+(?:de|degin|ayt|yoz)\w*|\bsalom\s+yubor\w*|\btabrik\w*\s+(?:yoz|yubor|ayt|ber)/, "Sanjarga salom degin"],
    [/\bkechikaman\s+(?:deb|de)\s+(?:yoz|ayt)|\bkelaman\s+(?:deb|de)\s+(?:yoz|ayt)|\bbo'ldi\s+(?:deb|de)\s+(?:yoz|ayt)/, "kechikaman deb yoz"],
    [/\b(?:fayl|rasm|video|hujjat|pdf)\w*\s+(?:ni\s+)?(?:\w+\s+)?\w{3,}(?:ga|ka|qa)\s+(?:yubor|jo'nat|tashla)|\bfayl\w*\s+(?:ni\s+)?(?:yubor|jo'nat|jonat|tashla)\w*\s+(?:ga|ka)/, "faylni Sanjarga yubor"],
  ],
  read_messages: [
    [/\b(?:xabar|sms|habar|message|msg|yozish)\w*\s+(?:lar\w*\s+)?(?:ni\s+)?(?:o'qi|o'qib|ko'rsat|tekshir|ber|bormi)/, "xabarlarni o'qi"],
    [/\bkim\s+(?:yozdi|yozibdi|qo'ng'iroq|chaqirdi|xabar)\w*/, "kim yozdi"],
    [/\byangi\s+(?:xabar|habar|sms|message|bildirishnoma)\w*\s*(?:bormi|bor\s+mi|bor|keldi)?/, "yangi xabarlar bormi"],
    [/\bnima\s+(?:deb|degan)\s+(?:yozdi|yozishdi|yozibdi|jo'natdi)|\bnima\s+yozdi\b|\bnima\s+yozibdi/, "nima deb yozishdi"],
    [/\b(?:telegram|whatsapp|vatsap|imessage|instagram|messenger)\w*\s*(?:ni|dagi|da)?\s*(?:tekshir|ko'r|o'qi|qara|ochib\s+qara)/, "telegramni tekshir"],
    [/\bkelgan\s+(?:xabar|habar|sms|xat|pochta)\w*|\bo'qilmagan\s+(?:xabar|xat|habar)\w*/, "kelgan xabarlarni ko'rsat"],
    [/\bjavob\s+(?:keldimi|berdimi|yozdimi)|\byozdimi\s+\w+|\bjavob\s+kut\w*/, "Sanjar javob yozdimi"],
    [/\bchatni?\s+(?:o'qi|ko'r|qara|tekshir)|\bsuhbatni?\s+(?:o'qi|ko'r|qara)\w*/, "chatni o'qi"],
    [/\bread\s+(?:my\s+)?(?:messages|texts|dms)\b|\bany\s+new\s+messages\b|\bwho\s+(?:texted|messaged)/, "read my messages"],
  ],
  send_email: [
    [/\b(?:email|e-?mail|imeyl|imail|pochta|xat|maktub|gmail|mail)\w*\s+(?:ni\s+)?(?:yubor|yoz|jo'nat|jonat|tayyorla|qoralama|yozib)/, "email yubor"],
    [/\b(?:xat|email|pochta)\s+(?:yozib\s+)?(?:ber|qoldir|tuz)\w*|\bhat\s+yoz/, "xat yozib ber"],
    [/\b\w+@\w+\.\w+/, "sanjar@gmail.com ga yoz"],
    [/\bsend\s+(?:an?\s+)?(?:email|e-?mail|mail)\b|\bdraft\s+(?:an?\s+)?(?:email|mail)\b|\bemail\s+\w+\b/, "send an email"],
    [/\b(?:rasmiy|ish|ariza|rahmat)\s*(?:xat|email|maktub)\w*|\barizani?\s+(?:yoz|tayyorla|tuz)/, "rasmiy xat yoz"],
    [/\bmavzu\w*\s*(?::|ga|bilan)?\s+\w+.*\bxat\b|\bxatning\s+mavzusi/, "mavzusi hisobot xat yoz"],
    [/\bpochtam\w*\s+(?:ga\s+)?(?:yubor|jo'nat)|\bo'zimga\s+(?:yubor|jo'nat)\w*\s*(?:email|pochta)?|\bo'zimga\s+(?:email|pochta|xat|mail)\w*\s+(?:yubor|jo'nat|yoz)/, "o'zimga email yubor"],
  ],
  call_contact: [
    [/\bqo'ng'iroq\w*\s*(?:qil|et|ber|boshla)?|\bqo'ngiroq\w*|\bqongiroq\w*/, "qo'ng'iroq qil"],
    [/\b(?:telefon|tel|zvon|zvonok|call)\s*(?:qil|et|ber|ur|chaq)\w*|\btelefon\s+qil/, "telefon qil"],
    [/\b\w{3,}(?:ga|ka|qa)\s+(?:telefon|tel|qo'ng'iroq|qongiroq|zvon)\w*/, "Sanjarga telefon qil"],
    [/\bfacetime\w*\s*(?:qil|ulan|och|ber)?|\bvideo\s*(?:qo'ng'iroq|qongiroq|chat|aloqa)\w*/, "facetime qil"],
    [/\bulab\s+ber\b|\bulab\s+qo'y\b|\bchaqirib\s+ber\w*|\bchaqir\b/, "Sanjarni ulab ber"],
    [/\bcall\s+\w+\b|\bphone\s+\w+\b|\bring\s+\w+\b|\bdial\b/, "call Sanjar"],
    [/\b(?:zoom|meet|teams)\w*\s+(?:uchrashuv|konferensiya|qo'ng'iroq|meeting)\w*\s*(?:och|boshla|yarat|ulan)|\bzoom\s*ga\s+(?:kir|ulan)/, "zoom uchrashuv boshla"],
  ],
  contact_find: [
    [/\b(?:raqam|nomer|telefon|tel)\w*\s*(?:i|ini|ni)?\s+(?:top|qidir|ayt|ko'rsat|nima|qanday|necha|bormi)/, "raqamini top"],
    [/\bkimning\s+(?:raqami|nomeri|telefoni|emaili)\w*|\bkim\s+(?:raqami|nomeri)\w*/, "kimning raqami bu"],
    [/\b(?:email|pochta|manzil|adres)\w*\s*(?:i|ini|ni)?\s+(?:top|qidir|ayt|ko'rsat|nima)/, "emailini top"],
    [/\bkontakt\w*\s*(?:ni|lar\w*)?\s*(?:top|ko'rsat|qidir|och|ayt)?|\bcontacts?\s+(?:search|find|open)\b/, "kontaktni ko'rsat"],
    [/\bfind\s+(?:the\s+)?(?:number|phone|contact|email)\b|\bwhat'?s\s+\w+'?s?\s+(?:number|email|phone)/, "find the phone number"],
    [/\bkim\s+bu\s+(?:raqam|nomer)|\bbu\s+(?:raqam|nomer)\w*\s+kimniki|\bkimniki\s+bu\s+(?:raqam|nomer)/, "bu raqam kimniki"],
  ],
  calendar_today: [
    [/\bshanba\s+kuni\s+band\s+emasmanmi\b/, "shanba kuni band emasmanmi"],
    [/\b(?:shu|bu|kelasi|keyingi)\s+(?:hafta|oy|kun)\w*\s*(?:da)?\s*(?:nima|nimalar|qanday\s+tadbir)\s*(?:bor|rejalashtirilgan)?/, "shu haftada nima bor"],
    [/\b(?:bugun|ertaga|indinga|hafta|bu\s+hafta|kelasi\s+hafta)\w*\s+.*\b(?:rejam|reja|uchrashuv|tadbir|kalendar|jadval|band|ish)\w*/, "bugun nima rejam bor"],
    [/\bkalendar\w*\s+(?:da|ni|dan|imda)?\s*(?:nima|ko'rsat|tekshir|qara|och|bor)/, "kalendarda nima bor"],
    [/\b(?:uchrashuv|meeting|tadbir|voqea)\w*\s+(?:lar\w*)?\s*(?:ni\s+)?(?:ko'rsat|bormi|bor\s+mi|qaysi|ro'yxat|ayt)/, "uchrashuvlarim bormi"],
    [/\bband\s*(?:mi|miman|man|manmi|emasmi|bo'lamanmi)\b|\bbo'shmi?\s*man\b|\bvaqtim\s+bormi/, "ertaga bandmanmi"],
    [/\bnima\s+(?:rejam|qilishim|ishim|ish)\w*\s+(?:bor|kerak)|\bkun\s+tartibi\w*|\bkunlik\s+reja/, "nima rejam bor"],
    [/\bwhat'?s\s+on\s+my\s+calendar\b|\bmy\s+schedule\b|\bam\s+i\s+free\b|\bagenda\b/, "my schedule"],
    [/\bkeyingi\s+uchrashuv\w*\s*(?:qachon|qaysi|nima)?|\bqachon\s+uchrashuv\w*/, "keyingi uchrashuv qachon"],
  ],
  calendar_add: [
    [/\b(?:kalendar|jadval)\w*\s*(?:ga|imga)\s+(?:yoz|qo'sh|kirit|qo'y|belgila)/, "kalendarga yoz"],
    [/\b(?:uchrashuv|meeting|tadbir|voqea|majlis|yig'ilish)\w*\s*(?:ni\s+)?(?:qo'sh|qo'y|yarat|belgila|tuz|tashkil|rejala)/, "uchrashuv qo'sh"],
    [/\b(?:ertaga|indinga|bugun|dushanba|seshanba|chorshanba|payshanba|juma|shanba|yakshanba)\w*\s+(?:soat\s+)?\d{1,2}(?:[:.]\d{2})?\s*(?:da|ga|dan)?\s+.*\b(?:uchrashuv|meeting|majlis|tadbir|qo'ng'iroq|yig'ilish)/, "ertaga soat 3 da uchrashuv"],
    [/\badd\s+(?:an?\s+)?(?:event|meeting|appointment)\b|\bschedule\s+(?:a\s+)?(?:meeting|call|event)\b|\bbook\s+(?:a\s+)?(?:meeting|slot)/, "schedule a meeting"],
    [/\bsoat\s+\d{1,2}(?:[:.]\d{2})?\s*(?:da|ga)\s+(?:band|uchrashuv|bor|meeting)\w*/, "soat 5 da bandman"],
    [/\bvaqt\s+(?:belgila|ajrat|band\s+qil)\w*|\bband\s+qilib\s+qo'y\b/, "vaqtni band qilib qo'y"],
  ],
  reminder_add: [
    [/\beslat(?:ma)?\w*\s*(?:ni\s+)?(?:qo'y|qo'sh|yarat|qil|yoz|ber)?|\beslat\b/, "eslatma qo'y"],
    [/\beslatib\s+(?:qo'y|tur|yubor|ber)\w*|\beslatib\s+tur/, "eslatib qo'y"],
    [/\b(?:yodimga|esimga)\s+(?:sol|sol\s+qo'y|tushir)\w*|\byodimda\s+tut/, "yodimga sol"],
    [/\bunutib\s+qo'ymay|\bunutmay(?:ligim|san)?|\besimdan\s+chiqmasin|\bunutib\s+qolmay/, "unutmay deb eslat"],
    [/\b\d+\s*(?:daqiqa|minut|soat|soniya|kun)\w*\s+(?:dan\s+)?(?:keyin|so'ng|o'tgach)\s+.*\b(?:eslat|ayt|chaqir|qo'ng'iroq)/, "10 daqiqadan keyin eslat"],
    [/\bremind\s+me\b|\bset\s+(?:a\s+)?reminder\b|\bdon'?t\s+let\s+me\s+forget\b/, "remind me"],
    [/\b(?:ertaga|indinga|bugun|kechqurun|ertalab)\w*\s+.*\b(?:eslat|yodimga|esimga)\w*/, "ertaga eslat dorini ichishni"],
    [/\bto'lov\w*\s+(?:ni\s+)?eslat|\bdori\s+(?:ichish)\w*\s+eslat|\btug'ilgan\s+kun\w*\s+(?:ni\s+)?eslat/, "dori ichishni eslat"],
  ],
  reminder_list: [
    [/\beslatma\w*\s*(?:lar\w*)?\s*(?:im|ni)?\s*(?:ko'rsat|ayt|o'qi|bormi|nima|ro'yxat|tekshir)/, "eslatmalarimni ko'rsat"],
    [/\bnima\s+(?:eslatma|vazifa|topshiriq)\w*\s+bor|\bqanday\s+eslatma\w*/, "qanday eslatmalar bor"],
    [/\bqilishim\s+kerak\s+(?:bo'lgan\s+)?(?:ish|narsa|vazifa)\w*|\bqiladigan\s+ishlar\w*|\bvazifalarim\w*|\btodo\b|\bto-?do\s+list\b/, "qilishim kerak ishlar"],
    [/\bshu\s+kunlar\w*\s+nima\s+qilishim|\bnimalarni\s+unutdim|\bnimalar\s+qoldi\s+qilinishi/, "nimalarni unutdim"],
    [/\bshow\s+(?:my\s+)?reminders\b|\bwhat\s+(?:are\s+)?my\s+reminders\b|\bmy\s+tasks\b/, "show my reminders"],
    [/\bbajarilmagan\s+(?:ish|vazifa|eslatma)\w*|\bqolgan\s+ishlar\w*/, "bajarilmagan ishlarim"],
  ],
  note_add: [
    [/\b(?:yozib\s+qo'y|yozib\s+ol|yozib\s+qo'ying|qayd\s+qil|qayd\s+et|belgilab\s+qo'y|belgilab\s+ol)\w*/, "yozib qo'y"],
    [/\b(?:zametka|zametki|qayd|note|notes|eslatma\s+daftar)\w*\s*(?:ga|qil|yoz|qo'sh|och|yarat)\w*/, "notesga yoz"],
    [/\b(?:yozuv|qaydlar?|zametka)\s+(?:qo'sh|yarat|qil|och)\w*/, "yozuv qo'sh"],
    [/\bshuni\s+(?:saqla|yozib\s+qo'y|yoz\b|esda\s+tut)|\bbuni\s+(?:saqlab\s+qo'y|yozib\s+qo'y)/, "shuni saqla"],
    [/\bnote\s+(?:this|that|down)\b|\bwrite\s+(?:this\s+)?down\b|\btake\s+(?:a\s+)?note\b|\bjot\s+down\b/, "take a note"],
    [/\bg'oya\w*\s+(?:ni\s+)?(?:yoz|saqla|qayd)|\bfikrni\s+(?:yoz|saqla|qayd)|\bro'yxat\w*\s+(?:tuz|yarat|yoz)\b/, "g'oyani yozib qo'y"],
    [/\bdaftar\w*\s*(?:ga|ni)?\s*(?:yoz|qo'sh)|\bblocknot\w*|\bblokno?t\s*(?:ga|ni)?\s*(?:yoz|och)/, "daftarga yoz"],
  ],
  note_find: [
    [/\b(?:qayd|zametka|note|notes|yozuv)\w*\s*(?:lar\w*)?\s*(?:im|ni)?\s*(?:dan|ichidan|ichida)\s*(?:top|qidir|izla|ko'r)?/, "qaydlarimdan top"],
    [/\bnotes\w*\s*(?:dan|da)\s*(?:qidir|top|izla)\w*/, "notesdan qidir"],
    [/\bmen\s+(?:yozgan|yozib\s+qo'ygan|saqlagan)\s+(?:narsa|gap|yozuv|qayd)\w*/, "men yozgan narsani top"],
    [/\b(?:zametka|qayd)\w*\s*(?:larim|im)\s*(?:ni)?\s*(?:ko'rsat|och|ayt)|\bnotes\s*(?:ni|ga)\s*(?:och|kir|qara)/, "zametkalarimni ko'rsat"],
    [/\bsearch\s+(?:my\s+)?notes\b|\bfind\s+(?:my\s+)?note\w*/, "search my notes"],
    [/\bshu\s+haqida\s+(?:yozgan|yozib\s+qo'ygan)\s+edim|\byozib\s+qo'ygan\s+edim\b/, "shu haqida yozib qo'ygan edim"],
  ],
  timer: [
    [/\b(?:bir|ikki|uch|to'rt|besh|olti|yetti|sakkiz|to'qqiz|o'n|yigirma|o'ttiz|\d+)\s+(?:daqiqa|minut|soniya|sekund)\w*\s+(?:keyin|o'tgach)\s+(?:ayt|eslat|chaqir|bildir)\w*/, "besh daqiqadan keyin ayt"],
    [/\b(?:taymer|timer|tayming|sekundomer|budilnik|signal|alarm)\w*\s*(?:ni\s+)?(?:qo'y|qil|yoq|boshla|ber|o'rnat)?/, "taymer qo'y"],
    [/\b\d+\s*(?:daqiqa|minut|soat|soniya|sekund)\w*\s+(?:ga\s+)?(?:taymer|timer|budilnik|signal)|\b\d+\s*(?:daqiqa|minut|soat)\w*\s+(?:dan\s+)?keyin\s+(?:ayt|uyg'ot|signal|chaqir|ovoz\s+ber)/, "5 daqiqadan keyin ayt"],
    [/\bvaqt\s+(?:belgila|o'lcha|hisobla)\w*\s*(?:ber)?|\bvaqtni\s+(?:hisobla|o'lcha)/, "vaqt belgilab ber"],
    [/\b(?:uyg'ot|uyg'otib\s+qo'y|uyg'otsang)\w*\s*(?:meni)?\s*(?:soat|ertalab)?|\bertalab\s+\d+\s*da\s+uyg'ot/, "ertalab 7 da uyg'ot"],
    [/\bset\s+(?:a\s+)?(?:timer|alarm)\b|\bwake\s+me\s+up\b|\bcount\s*down\b/, "set a timer"],
    [/\bpomodoro\b|\b25\s*daqiqa\s+(?:ishlay|ish|fokus)/, "pomodoro boshla"],
  ],
  play_music: [
    [/\bdavomini\s+qo'y\w*/, "davomini qo'y"],
    [/\b(?:musiqa|muzika|kuy|qo'shiq|qoshiq|ashula|playlist|pleylist|trek|albom)\w*\s*(?:ni\s+)?(?:qo'y|yoq|chal|boshla|eshit|tingla|och|play)?/, "musiqa qo'y"],
    [/\bbiror\s+(?:narsa|kuy|qo'shiq|musiqa)\w*\s*(?:chal|qo'y|yoq|eshit)?/, "biror narsa chal"],
    [/\b(?:spotify|apple\s*music|music|yandex\s*music|zvuk)\w*\s*(?:ni|da|dan)?\s*(?:och|yoq|ishga|chal|qo'y)/, "spotifyni och"],
    [/\bplay\s+(?:some\s+)?(?:music|songs?|playlist|\w+\s+by)\b|\bput\s+on\s+(?:some\s+)?music/, "play some music"],
    [/\bdam\s+olay\w*\s+(?:musiqa|kuy)|\bkayfiyat\s+(?:uchun|ko'tar)\w*\s*(?:musiqa|kuy)?|\bxushchaqchaq\s+(?:musiqa|kuy)/, "kayfiyat uchun musiqa qo'y"],
    [/\b(?:musiqa|kuy|qo'shiq|video|film|podcast)\w*\s+(?:ni\s+)?davom\s+ettir|\bresume\s+(?:music|playback|video)\b|\bplay\s+qil\b/, "musiqani davom ettir"],
    [/\bchalib\s+ber\b|\beshitgim\s+kel\w*|\bqo'shiq\s+eshitgim/, "qo'shiq eshitgim keldi"],
    [/\b(?:tinch|sokin|ishlash\s+uchun|fokus|uyqu\s+uchun)\s+(?:musiqa|kuy|trek)\w*/, "ishlash uchun musiqa qo'y"],
  ],
  pause_media: [
    [/\b(?:musiqa|kuy|qo'shiq|video|film|podcast|ovoz)\w*\s*(?:ni\s+)?(?:to'xtat|pauza|pause|o'chir|jim|bos)/, "musiqani to'xtat"],
    [/\bpauza\s*(?:qil|ber|bos|ga\s+qo'y)?\b|\bpause\b/, "pauza qil"],
    [/\bto'xtat\s+(?:buni|shuni|musiqa|kuyni|videoni)\b|\bbuni\s+to'xtat\b/, "buni to'xtat"],
    [/\bpauzada\s+tur|\bpauzaga\s+qo'y|\bpause\s+qil/, "pauzaga qo'y"],
    [/\bmusiqa\s+(?:to'xtasin|jim\s+bo'lsin|yetar)|\bkuy\s+(?:to'xtasin|yetar)|\bshovqin\s+(?:yetar|bas)/, "musiqa to'xtasin"],
    [/\bstop\s+(?:the\s+)?(?:music|video|song|playback)\b/, "stop the music"],
  ],
  next_track: [
    [/\bkeyingi\s+(?:qo'shiq|kuy|trek|musiqa|video|epizod|qism|seriya)\w*/, "keyingi qo'shiq"],
    [/\bkeyingisi\b|\bkeyingisini\s+(?:qo'y|chal|yoq|och)\b/, "keyingisi"],
    [/\bskip\b|\bnext\s+(?:song|track|video|one)\b/, "skip"],
    [/\bo'tkaz(?:ib\s+yubor)?\b.*\b(?:qo'shiq|kuy|trek|reklama)|\bo'tkazib\s+yubor\b/, "o'tkazib yubor"],
    [/\bboshqa\s+(?:qo'shiq|kuy|trek|musiqa)\w*\s*(?:qo'y|chal|yoq)?|\byoqmadi\s+(?:bu\s+)?(?:qo'shiq|kuy)|\bbunisi\s+yoqmadi/, "boshqa qo'shiq qo'y"],
    [/\bkeyingi\s+(?:qism|seriya)ni\s+(?:och|qo'y)|\bnext\s+episode\b/, "keyingi qismni qo'y"],
  ],
  prev_track: [
    [/^\s*oldingisi(?:ni)?(?:\s+(?:qo'y|chal|yoq))?\s*$/, "oldingisi"],
    [/\boldingi\s+(?:qo'shiq|kuy|trek|musiqa|video|epizod|qism)\w*\s*(?:ni)?\s*(?:qo'y|chal|yoq|och)?/, "oldingi qo'shiq"],
    [/\bavvalgi\s+(?:qo'shiq|kuy|trek|musiqa)\w*\s*(?:ni)?\s*(?:qo'y|chal|yoq|qaytar)?/, "avvalgi qo'shiqni qo'y"],
    [/\b(?:qo'shiq|kuy|trek)\w*\s+(?:ni\s+)?(?:orqaga|qaytar|boshidan|qayta)\s*(?:qo'y|chal|ol|qil)?/, "qo'shiqni boshidan qo'y"],
    [/\b(?:avvalgisi|oldingisi|avvalgini|oldingini)\w*\s*(?:ni\s+)?(?:qo'y|chal|yoq)/, "avvalgisini qo'y"],
    [/\bprevious\s+(?:song|track|one)\b|\bgo\s+back\s+a\s+song\b|\bprev\b/, "previous song"],
    [/\bbirinchisini\s+(?:qaytar|qo'y|chal)|\bo'tgan\s+(?:qo'shiq|kuy)ni\s+(?:qo'y|chal)|\bhozirgisini\s+boshidan/, "hozirgisini boshidan qo'y"],
  ],
  premiere_cut: [
    [/\b(?:video|klip|footage|lavha|timeline|montaj|sequence|tayming)\w*\s*(?:ni\s+)?(?:kes|bo'lakla|bo'lak|qirq|kesib|parchala|ajrat)/, "videoni kes"],
    [/\b(?:premiere|premyer|primer|pr)\w*\s*(?:da|ni)?\s+.*\b(?:kes|bo'lakla|montaj\s+qil)/, "premiereda kes"],
    [/\bortiqcha\w*\s+(?:ni\s+)?(?:kes|olib\s+tashla|o'chir|qirq)\w*|\bartiqcha\s+(?:ni\s+)?kes/, "ortiqchasini kesib tashla"],
    [/\b(?:pauza|jimlik|sukut|bo'sh\s+joy)\w*\s*(?:lar\w*)?\s*(?:ni\s+)?(?:olib\s+tashla|kes|o'chir|qirq|qisqartir)|\bjump\s*cut\b/, "pauzalarni olib tashla"],
    [/\bbu\s+joydan\s+kes|\bshu\s+yerdan\s+kes|\bshu\s+joyda\s+(?:kes|bo'lakla)|\bplayhead\w*\s*(?:da|dan)?\s*kes/, "shu yerdan kes"],
    [/\bmontaj\s+(?:qil|qilib\s+ber|qilib\s+chiq|boshla)\w*|\bvideoni\s+montaj/, "videoni montaj qil"],
    [/\bcut\s+(?:the\s+)?(?:clip|video|timeline)\b|\bsplit\s+(?:the\s+)?clip\b|\brazor\b|\btrim\s+(?:the\s+)?clip/, "cut the clip"],
    [/\bklip\w*\s+(?:ni\s+)?(?:qisqartir|uzaytir|siljit|ko'chir|o'chir|almashtir|bir\s+joyga)\w*/, "klipni qisqartir"],
    [/\bvideoni\s+(?:tezlashtir|sekinlashtir|teskari|aylantir|burib)|\btezlik\w*\s+(?:ni\s+)?(?:oshir|o'zgartir)\s*(?:klip|video)?/, "videoni tezlashtir"],
  ],
  premiere_export: [
    [/\b(?:video|loyiha|proyekt|montaj|sequence)\w*\s*(?:ni\s+)?(?:eksport|export|render|chiqar|saqla|tayyorla|yig'|yakunla)/, "videoni eksport qil"],
    [/\brender\w*\s*(?:qil|lab\s+ber|ga\s+qo'y|boshla)?|\brendering\b/, "renderlab ber"],
    [/\b(?:eksport|export)\w*\s*(?:qil|boshla|ber|et)?\b/, "export qil"],
    [/\bmp4\w*\s*(?:qilib|ga|formatda)?\s*(?:chiqar|saqla|eksport|qil)?|\bh\.?264\b|\bprores\b|\bmov\s+formatda/, "mp4 qilib chiqar"],
    [/\btayyor\s+video\w*\s*(?:ni)?\s*(?:chiqar|ber|yig'|saqla)|\bvideoni\s+tayyor\s+qil|\bvideoni\s+yakunla/, "tayyor videoni chiqar"],
    [/\b(?:instagram|reels?|tiktok|youtube|shorts?|telegram)\w*\s+(?:uchun|formatda|ga)\s+(?:eksport|chiqar|render|saqla|tayyorla)/, "reels uchun eksport qil"],
    [/\b(?:media\s+encoder|encoder|ame)\w*\s*(?:ga|da|orqali)?\s*(?:yubor|qo'y|chiqar|render)?/, "media encoderga yubor"],
    [/\bsifat\w*\s+(?:ni\s+)?(?:yuqori|1080|4k|2160)\w*\s*(?:qilib|da)?\s*(?:chiqar|eksport)?|\b(?:1080|720|4k|2160|yuqori)\w*\s+sifat\w*\s*(?:da|li|ga)?\s*(?:chiqar|eksport|qil|saqla)/, "1080 sifatda chiqar"],
  ],
  premiere_open_project: [
    [/\b(?:loyiha|proyekt|project|montaj\s+fayl\w*|prproj|aep)\w*\s*(?:ni\s+)?(?:och|oching|ochib\s+ber|yuklab|kir)/, "loyihani och"],
    [/\b\w+\.(?:prproj|aep|psd|ai|indd)\b/, "hisobot.prproj ni och"],
    [/\bkecha(?:gi)?\s+(?:ishlagan\s+|qilgan\s+)?(?:loyiha|montaj|video)\w*|\boxirgi\s+(?:loyiha|proyekt|montaj)\w*/, "kechagi loyihani och"],
    [/\bmontajni\s+davom\s+ettir\w*|\bloyihani\s+davom\s+ettir\w*|\bishni\s+davom\s+ettir\w*\s+(?:premiere|montaj)/, "montajni davom ettiramiz"],
    [/\bopen\s+(?:the\s+)?(?:project|premiere\s+project)\b/, "open the project"],
    [/\b(?:mijoz|klient|client)\s*(?:ning)?\s+(?:loyiha|proyekt|video)\w*\s*(?:ni\s+)?(?:och|top)/, "mijozning loyihasini och"],
  ],
  premiere_add_text: [
    [/\b(?:matn|tekst|text|yozuv|titr|titl|sarlavha|subtitr|subtitle|caption|sub)\w*\s*(?:ni\s+)?(?:qo'sh|qo'y|yoz|chiqar|ber|joyla|tushir)\w*\s*(?:video|klip|timeline|premiere)?/, "videoga matn qo'sh"],
    [/\bvideo\w*\s*(?:ga|ning\s+ustiga)\s+(?:matn|tekst|titr|yozuv|sarlavha|subtitr)\w*\s*(?:qo'sh|qo'y|yoz)?/, "videoga titr qo'y"],
    [/\bsubtitr\w*\s*(?:qo'y|chiqar|qo'sh|tayyorla|yoz|avtomat)?|\bsubtitle\w*|\bavtomat\s+(?:matn|subtitr)\w*|\bsozlarni\s+(?:matnga|yozib)\s+(?:chiqar|ol)/, "subtitr qo'y"],
    [/\bgapirgan\w*\s+(?:ni\s+)?(?:matn|yozuv|tekst)\w*\s*(?:ga|qilib)?\s*(?:ayirib|chiqar|aylantir|yoz)?|\btranskript\w*|\btranscribe\b/, "gapirganlarni matnga aylantir"],
    [/\badd\s+(?:a\s+)?(?:text|title|caption|subtitles?)\b|\bput\s+text\s+on\b/, "add a title"],
    [/\bpastki\s+(?:yozuv|matn|titr)\w*|\bquyi\s+(?:yozuv|titr)\w*|\blower\s+third\w*|\bnom\s+(?:yozuvi|plashkasi)\w*|\bplashka\w*/, "pastki titr qo'y"],
  ],
  adobe_effect: [
    [/\bintro\s+qismini\s+qisqartir\w*/, "intro qismini qisqartir"],
    [/\b(?:effekt|effect|filtr|filter|o'tish|transition|animatsiya|animation)\w*\s*(?:ni\s+)?(?:qo'sh|qo'y|ber|ur|ishlat|qo'llash|solish)?/, "effekt qo'sh"],
    [/\b(?:rang|color|kolor|ranglar)\w*\s*(?:ni\s+)?(?:to'g'irla|tuzat|sozla|o'zgartir|yaxshila|korreksiya|grading|grade)\w*|\bcolor\s+(?:correct|grade|grading)\w*/, "ranglarni to'g'irla"],
    [/\b(?:tovush|ovoz|audio|shovqin|noise)\w*\s*(?:ni\s+)?(?:tozala|yaxshila|sozla|denoise|pasaytir\s+fon|tekislash|normallash)\w*|\bshovqinni\s+(?:olib\s+tashla|tozala|kamaytir)|\bdenoise\b/, "tovushni tozala shovqinni olib tashla"],
    [/\b(?:stabilizats|barqarorla|silkin)\w*\s*(?:ni|qil|et)?|\bstabili[sz]e\b|\bvideo\s+titray\w*/, "stabilizatsiya qil"],
    [/\b(?:fon|background)\w*\s*(?:ni\s+)?(?:musiqa|musiqani|kuy)\w*\s*(?:qo'y|qo'sh|ber)|\bvideoga\s+(?:musiqa|kuy|fon\s+musiqa)\w*\s*(?:qo'y|qo'sh)?/, "videoga fon musiqa qo'y"],
    [/\bkinematik\w*|\bkinematograf\w*|\bcinematic\b|\bkino\s+(?:uslub|effekt|ko'rinish)\w*|\blut\b|\bneon\s+(?:uslub|effekt)\w*/, "kinematik ko'rinish ber"],
    [/\b(?:blur|xira|xiralashtir|vinyetka|vignette|glow|yorqin\s+effekt|zoom\s+(?:in|effekt)|shake)\w*\s*(?:qil|qo'y|qo'sh|ur)?/, "xiralashtir effekt"],
    [/\bsilliq\w*\s+(?:o'tish|qil)|\bto'g'ri\s+(?:rang|yorug')\s+(?:ber|qil)\w*|\bvideoni\s+(?:chiroyli|yaxshi|go'zal)\s+qil\w*/, "videoni chiroyli qil"],
  ],
  photoshop_edit: [
    [/\b(?:rasm|surat|foto|photo|tasvir|portret)\w*\s*(?:ni\s+)?(?:tahrirla|tuzat|retush|yaxshila|sozla|o'zgartir|kesib|o'lcham)\w*/, "rasmni tahrirla"],
    [/\b(?:fon|background)\w*\s*(?:ni\s+)?(?:olib\s+tashla|o'chir|kes|ayir|almashtir|yo'q\s+qil|transparent)\w*|\bremove\s+(?:the\s+)?background\b/, "fonni olib tashla"],
    [/\b(?:photoshop|fotoshop|ps|fotoshopda)\w*\s*(?:da|ni|ga)?\s*(?:och|ishla|tahrirla|kir|qil)/, "photoshopda och"],
    [/\bretush\w*|\bretouch\b|\bteri\s+(?:silliq|tuzat)\w*|\bpimpl\w*\s+(?:ol|olib)|\bdog'\w*\s+(?:ni\s+)?(?:ol|olib\s+tashla)/, "retush qil"],
    [/\brasmning\s+(?:o'lchami|hajmi|razmeri)\w*\s*(?:ni)?\s*(?:o'zgartir|kichraytir|kattalashtir|qil)?|\b\d{2,4}\s*[xх×]\s*\d{2,4}\s*(?:qil|ga|o'lcham)/, "rasmning o'lchamini 1080x1080 qil"],
    [/\b(?:logo|banner|poster|afisha|obloshka|oblojka|cover|thumbnail|prevyu|preview)\w*\s*(?:ni\s+)?(?:yarat|qil|chiz|tayyorla|yasa|dizayn)\w*/, "logo yarat"],
    [/\bcrop\b|\bresize\s+(?:the\s+)?(?:image|photo)\b|\bedit\s+(?:the\s+)?(?:image|photo|picture)\b/, "edit the photo"],
  ],
  clipboard_read: [
    [/\b(?:bufer|clipboard|almashish\s+buferi|nusxa\s+bufer)\w*\s*(?:da|ni|dagi)?\s*(?:nima|ko'rsat|o'qi|ayt|tekshir|bor)?/, "buferda nima bor"],
    [/\bnusxa\s+(?:olgan|qilgan)\w*\s+(?:narsam|matn|gap)\w*\s*(?:ni)?\s*(?:ko'rsat|ayt|o'qi|nima)?/, "nusxa olgan narsamni ko'rsat"],
    [/\boxirgi\s+nusxa\w*\s*(?:ni)?\s*(?:ko'rsat|ayt|o'qi)?|\bnima\s+nusxa\s+(?:qildim|oldim)/, "oxirgi nusxani ko'rsat"],
    [/\bwhat'?s\s+(?:in\s+)?(?:my\s+)?clipboard\b|\bshow\s+(?:the\s+)?clipboard\b|\bclipboard\s+history\b/, "what's in my clipboard"],
    [/\bbufer\s+(?:tarix|tarixi|tarixini)\w*|\bnusxa\s+tarixi\w*/, "bufer tarixi"],
  ],
  clipboard_copy: [
    [/\b(?:nusxa\s+ol|nusxala|nusxa\s+qil|kopiya\s+qil|kopirla|copy|buferga\s+(?:ol|qo'y|sol|yoz))\w*/, "nusxa ol"],
    [/\bshuni\s+(?:nusxala|kopiya|copy)|\bbuni\s+(?:nusxala|kopiya|copy)|\bmatnni\s+(?:nusxala|kopiya)/, "shuni nusxala"],
    [/\b(?:linkni|havolani|ssilkani|manzilni)\s+(?:nusxala|kopiya|ol|copy)\w*/, "linkni nusxala"],
    [/\bcopy\s+(?:this|that|the\s+link|the\s+text)\b/, "copy this"],
    [/\bbuferga\s+(?:qo'y|sol|yoz)\w*|\bbuferda\s+tur\w*\s+qil/, "buferga qo'y"],
  ],
  paste: [
    [/\b(?:joylashtir|qo'y\s+shu\s+yerga|qistir|paste|vstavi\w*|vstavka)\w*/, "joylashtir"],
    [/\bbuferdagi\w*\s+(?:ni\s+)?(?:qo'y|yoz|joyla|tashla|qistir)\w*|\bnusxa\s+qilganni\s+(?:qo'y|yoz|joyla)/, "buferdagini qo'y"],
    [/\bshu\s+yerga\s+(?:qo'y|yoz|joyla|tashla)\w*\s*(?:nusxa|bufer)?|\bshu\s+yerga\s+qistir/, "shu yerga qo'y"],
    [/\bpaste\s+(?:it|this|here)\b|\bcmd\s*\+?\s*v\b/, "paste here"],
    [/\bnusxani\s+(?:shu\s+yerga\s+)?(?:qo'y|joyla|yoz|tashla)/, "nusxani qo'y"],
  ],
  copy_selected: [
    [/\b(?:belgilangan|tanlangan|ajratilgan)\w*\s*(?:ni|ni\s+)?(?:nusxala|kopiya|copy|ol|qil)?/, "belgilanganni nusxala"],
    [/\bcmd\s*\+?\s*c\b|\bnusxa\s+qilib\s+ol\s+(?:shuni|buni)/, "cmd c bos"],
    [/\bshuni\s+tanla\w*\s+(?:va|keyin)\s+(?:nusxala|copy)|\btanlab\s+(?:nusxa|copy)/, "shuni tanlab nusxala"],
    [/\bselected\s+text\b.*\bcopy|\bcopy\s+(?:the\s+)?selected/, "copy selected text"],
  ],
  undo_action: [
    [/\b(?:bekor\s+qil|bekor\s+et|undo|otmena|otmeni)\w*/, "bekor qil"],
    [/\b(?:oxirgi|so'nggi)\s+(?:amal|harakat|ish|o'zgarish)\w*\s*(?:ni)?\s*(?:bekor|qaytar|ol)\w*/, "oxirgi amalni bekor qil"],
    [/\bcmd\s*\+?\s*z\b|\bctrl\s*\+?\s*z\b/, "cmd z"],
    [/\bavvalgi\s+holat\w*\s*(?:ga)?\s*(?:qaytar|qaytib|ol)?\w*|\bavvalgidek\s+qil/, "avvalgi holatga qaytar"],
    [/\bxato\s+(?:bo'ldi|qildim|qildik|qilding)\w*\s*,?\s*(?:qaytar|bekor|ol|tuzat)?|\bbu\s+emas\s+edi\s*,?\s*(?:qaytar|bekor)/, "xato bo'ldi qaytar"],
    [/\bundo\s+(?:that|it|the\s+last)\b|\brevert\b|\broll\s*back\b/, "undo that"],
  ],
  redo_action: [
    [/\b(?:qayta\s+qil|redo|qaytadan\s+bajar|yana\s+qaytar|qaytarilgan\w*\s+(?:ni\s+)?bekor)\w*/, "redo"],
    [/\bcmd\s*\+?\s*shift\s*\+?\s*z\b|\bctrl\s*\+?\s*y\b/, "cmd shift z"],
    [/\bbekor\s+qilganni\s+(?:qaytar|ol|tikla)\w*|\bbekorni\s+bekor/, "bekor qilganni qaytar"],
    [/\btikla\w*|\bqayta\s+tikla\w*|\brestore\s+(?:it|that)\b/, "tikla"],
  ],
  save_doc: [
    [/\b(?:saqla|saqlab\s+qo'y|saqlab\s+ol|saxrani|save|sohrani\w*)\b/, "saqla"],
    [/\b(?:hujjat|fayl|loyiha|ish)\w*\s*(?:ni\s+)?(?:saqla|saqlab\s+qo'y|save)\w*/, "hujjatni saqla"],
    [/\bcmd\s*\+?\s*s\b|\bctrl\s*\+?\s*s\b/, "cmd s"],
    [/\bsave\s+(?:it|this|the\s+(?:file|document|project))\b|\bsave\s+as\b/, "save it"],
    [/\bboshqa\s+nom\w*\s+(?:bilan|da)\s+saqla|\bnusxa\s+sifatida\s+saqla|\bsaqlab\s+qo'y\s+(?:ishni|loyihani)/, "boshqa nom bilan saqla"],
  ],
  select_all: [
    [/\bhammasini\s+(?:belgila|tanla|ajrat|select)\w*|\bbarchasini\s+(?:belgila|tanla|ajrat)\w*/, "hammasini belgila"],
    [/\bcmd\s*\+?\s*a\b|\bselect\s+all\b|\bvydeli\s+vse|\bvse\s+vydeli/, "select all"],
    [/\bbutun\s+(?:matn|hujjat|sahifa)\w*\s*(?:ni)?\s*(?:belgila|tanla|ajrat)\w*/, "butun matnni belgila"],
    [/\bhamma\s+(?:narsa|fayl|matn)\w*\s*(?:ni)?\s*(?:belgila|tanla|ajrat)\w*/, "hamma narsani belgila"],
  ],
  print_doc: [
    [/\b(?:chop\s+et|chop\s+qil|chiqarib\s+ber|printerga\s+(?:yubor|ber|chiqar)|print|raspechat\w*)\b/, "chop et"],
    [/\b(?:hujjat|fayl|sahifa|pdf)\w*\s*(?:ni\s+)?(?:chop|print|chiqar)\w*/, "hujjatni chop et"],
    [/\bcmd\s*\+?\s*p\b|\bctrl\s*\+?\s*p\b|\bprint\s+(?:this|it|the)\b/, "print this"],
    [/\bqog'ozga\s+(?:chiqar|yoz|tushir)|\bqog'oz\s+(?:ko'rinishida|nusxa)\w*/, "qog'ozga chiqar"],
    [/\bpdf\s*(?:ga|qilib|formatda)\s*(?:saqla|chiqar|aylantir|eksport|qil)|\bpdf\s+qil\w*|\bpdfga\s+aylantir/, "pdf qilib saqla"],
  ],
  open_terminal: [
    [/\bterminal\w*\s*(?:ni|ga)?\s*(?:och|oching|ishga|kir|ochib\s+ber)/, "terminalni och"],
    [/\bkomanda\s+qator\w*|\bbuyruq\s+qator\w*|\bcommand\s+line\b|\bconsole\b|\bkonsol\w*|\bshell\s+(?:och|ochib)/, "buyruq qatorini och"],
    [/\bterminalga\s+kir\b|\bterminalda\s+(?:ish|och)/, "terminalga kir"],
    [/\bopen\s+(?:a\s+)?terminal\b|\bnew\s+terminal\b|\biterm\b/, "open terminal"],
    [/\bterminal\s+(?:oynasi|oyna)\w*\s*(?:och|ko'rsat)?/, "terminal oynasini och"],
  ],
  run_command: [
    [/\b(?:terminal|buyruq|komanda|command|skript|script)\w*\s*(?:da|ni|orqali)?\s*(?:ishga\s+tushir|bajar|yugurt|run|ijro\s+et|yoz)\w*/, "buyruqni bajar"],
    [/\b(?:npm|yarn|pnpm|pip|pip3|brew|node|python3?|curl|ssh|docker|make|cargo|go\s+run)\s+\w+/, "npm install"],
    [/\bterminalda\s+\w+.*\b(?:yoz|bajar|ishga|run|ber)|\bterminalga\s+(?:yoz|kirit|tushir)/, "terminalda ls yoz"],
    [/\bserverni\s+(?:ishga\s+tushir|yoq|ko'tar|start|restart|qayta)|\bdev\s+server\b|\blokal\s+server\b/, "serverni ishga tushir"],
    [/\b(?:paket|kutubxona|library|dependency|dependencies)\w*\s*(?:ni|larni)?\s*(?:o'rnat|yangila|install|update)\w*/, "paketlarni o'rnat"],
    [/\brun\s+(?:the\s+)?(?:command|script|tests?|build)\b|\bexecute\b|\bbuild\s+qil\b|\btest\w*\s+(?:ni\s+)?(?:yugurt|ishga\s+tushir|run)/, "run the tests"],
    [/\bpython\w*\s+(?:skript|fayl)\w*\s*(?:ni)?\s*(?:ishga|run|yugurt)|\bkodni\s+(?:ishga\s+tushir|yugurt|run|sina)/, "kodni ishga tushir"],
    [/\b(?:buyruq|komanda|command|skript)\w*\s*(?:ni)?\s*ishlat\w*/, "bu buyruqni ishlatib ber"],
    [/\b(?:node|npm|yarn|brew|python3?|git|xcode)\w*\s*(?:ni)?\s*(?:yangila|update|upgrade)\w*/, "nodeni yangila"],
    [/\bbuyruq\s*(?:bilan|orqali)\s*(?:ko'rsat|ber|chiqar|ayt)/, "shu papkada nima borligini buyruq bilan ko'rsat"],
  ],
  open_vscode: [
    [/\b(?:vs\s*code|vscode|visual\s+studio\s+code|kod\s+muharrir\w*|code\s+editor|cursor)\w*\s*(?:da|ni|ga)?\s*(?:och|oching|ishga|kir|ochib)?/, "vscodeda och"],
    [/\bloyiha\w*\s*(?:ni)?\s*(?:vscode|vs\s*code|kod\s+muharrir)\w*\s*(?:da|ga)\s*(?:och|kir)|\bkodni\s+(?:och|ko'rsat|ko'r)\b/, "loyihani vscodeda och"],
    [/\bkod\s+(?:yoz|yozamiz|yozaylik|yozib\s+ber|ishla)\w*\s*(?:vscode|editor)?|\bdasturlash\w*\s+(?:boshla|qilamiz)/, "kod yozamiz"],
    [/\bopen\s+(?:in\s+)?(?:vs\s*code|vscode|code|editor)\b|\bcode\s+\.\b/, "open in vscode"],
    [/\bpapkani\s+(?:vscode|kod\s+muharriri)\w*\s*(?:da|ga)\s+(?:och|kir)/, "papkani vscodeda och"],
  ],
  git_action: [
    [/\bgit\w*\s*(?:ning)?\s*(?:holat|status|o'zgarish|commit|branch)\w*\s*(?:ni)?\s*(?:ko'rsat|ayt|qara|qil)/, "git holatini ko'rsat"],
    [/\bgit\s+(?:status|commit|push|pull|log|diff|add|checkout|branch|merge|stash|clone|init)\b/, "git status"],
    [/\bgit\w*\s*(?:ga|dan|ni)?\s+(?:yukla|yuklab|push|commit|pull|saqla|tort)\w*/, "gitga yukla"],
    [/\b(?:commit|push|pull|merge|rebase|branch)\s*(?:qil|ber|et)?\b/, "commit qil"],
    [/\bo'zgarish\w*\s+(?:larni?\s+)?(?:saqla|yukla|yubor)\w*\s*(?:git|github)?|\bgithub\w*\s*(?:ga|dan)\s+(?:yukla|yubor|tort|ol)/, "o'zgarishlarni githubga yukla"],
    [/\bpull\s+request\b|\bpr\s+(?:och|oching|yarat|qil)\b|\bpull\s*request\s+(?:och|yarat)/, "pull request och"],
    [/\bshoxcha\w*\s*(?:ni)?\s*(?:yarat|och|almashtir|o'ch)|\bbranch\s+(?:yarat|och|almashtir)/, "branch yarat"],
  ],
  run_shortcut: [
    [/\b(?:qisqartma|shortcut|avtomatlashtirish)\w*\s*(?:ni)?\s*(?:yurgiz|ishga\s+tushir|bajar|chaqir|yoq)/, "qisqartmani yurgiz"],
    [/\b(?:shortcut|shortkat|shortcuts|qisqa\s+buyruq|avtomatizatsiya|avtomat\w*)\w*\s*(?:ni|ni\s+)?(?:ishga\s+tushir|bajar|run|yugurt|ishlat|qil)/, "shortcutni ishga tushir"],
    [/\b(?:shortcuts?|qisqa\s+buyruq)(?:\w*dagi|\w*da|\s+dagi|\s+da)\s+[\w']+\s*(?:ni)?\s*(?:ishga|bajar|run)/, "shortcutsdagi uyg'onish ni bajar"],
    [/\brun\s+(?:the\s+)?shortcut\b|\bshortcut\s+run\b/, "run shortcut"],
    [/\bshablon\w*\s*(?:ni)?\s*(?:ishga\s+tushir|bajar|run)|\bmakros?\w*\s*(?:ni)?\s*(?:ishga|bajar|run)/, "makrosni ishga tushir"],
    [/\btayyor\s+(?:buyruq|skript)\w*\s*(?:ni)?\s*(?:ishlat|bajar)/, "tayyor buyruqni ishlat"],
  ],
  list_shortcuts: [
    [/\b(?:qisqartma|shortcut)\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:ko'rsat|ro'yxat|ayt|sana|qanday)/, "qisqartmalarni ko'rsat"],
    [/\b(?:shortcut|shortcuts|qisqa\s+buyruq)\w*\s*(?:lar\w*)?\s*(?:ro'yxat|royxat|ni\s+ko'rsat|qaysi|nima|bor|ayt)/, "shortcuts ro'yxati"],
    [/\bqanday\s+(?:shortcut|qisqa\s+buyruq|avtomatizatsiya)\w*\s+(?:bor|mavjud)/, "qanday shortcutlar bor"],
    [/\bmenda\s+(?:qaysi\s+)?(?:shortcut|qisqa\s+buyruq)\w*|\bshortcutlarim\w*/, "menda qaysi shortcutlar bor"],
    [/\blist\s+(?:my\s+)?shortcuts\b|\bwhat\s+shortcuts\b/, "list my shortcuts"],
  ],
  check_permissions: [
    [/\bqaysi\s+ruxsatlar\s+yetishmayapti\b/, "qaysi ruxsatlar yetishmayapti"],
    [/\bruxsat\w*\s*(?:lar\w*)?\s*(?:ni\s+)?(?:tekshir|ko'rsat|so'ra|ber|yoq|sozla|tuzat|qara|kerak)/, "ruxsatlarni tekshir"],
    [/\bnega\s+(?:ko'rmay|ko'ra\s+olmay|bosmay|ishlamay|yozmay|boshqarmay)\w*|\bnima\s+uchun\s+(?:ko'rmay|bosmay|ishlamay)\w*/, "nega ko'rmayapsan ekranni"],
    [/\b(?:ekran|screen)\s+(?:yozish\s+)?(?:ruxsat|permission)\w*|\baccessibility\b|\bmaxsus\s+imkoniyat\w*|\bkirish\s+huquq\w*/, "accessibility ruxsatini yoq"],
    [/\bpermissions?\b|\bpermission\s+(?:denied|kerak|so'ra)/, "permissions tekshir"],
    [/\bishlamayapti\s+(?:ruxsat|huquq)|\bruxsat\s+yo'q\b|\bruxsat\s+berilmagan\b|\bhuquq\s+yetmay/, "ruxsat yo'q ekan"],
    [/\bbosolmay\w*\s*(?:san|man)?|\bko'ra\s+olmayapsan\b|\bboshqara\s+olmayapsan\b/, "nega bosolmayapsan"],
  ],
  undo_last: [
    [/\b(?:oxirgi|so'nggi)\s+(?:qilgan\w*|ish\w*|amal\w*)\s*(?:ing(?:ni)?|ni)?\s*(?:qaytar|bekor|ol|tikla)\w*/, "oxirgi qilganingni qaytar"],
    [/\bqilganingni\s+(?:qaytar|bekor|ol|tikla)\w*|\bqilgan\s+ishingni\s+(?:qaytar|bekor)\w*/, "qilganingni qaytar"],
    [/\bhammasini\s+(?:avvalgidek|oldingidek|qaytar)\w*|\bhammasi\s+(?:avvalgidek|oldingidek)\s+bo'lsin/, "hammasini avvalgidek qil"],
    [/\bnoto'g'ri\s+qilding\w*\s*,?\s*(?:qaytar|bekor|tuzat)|\bbuzding\b|\bbuzib\s+qo'yding/, "buzib qo'yding qaytar"],
    [/\bundo\s+what\s+you\s+did\b|\bchange\s+it\s+back\b|\bput\s+it\s+back\b|\bundo\s+it\b/, "put it back"],
    [/\bo'sha\s+(?:fayl|papka)ni\s+(?:joyiga|avvalgi\s+joyiga)\s+(?:qaytar|qo'y)|\bjoyiga\s+qaytar\w*/, "joyiga qaytar"],
    [/^\s*(?:qaytar|orqaga|orqaga\s+qaytar|bekor\s+qil)\s*$/, "qaytar"],
  ],
  stop_now: [
    [/\byetarli\s+to'xta\b/, "yetarli to'xta shu yerda"],
    [/^\s*bo'ldi\s+yetarli\s*$/, "bo'ldi yetarli"],
    [/\bto'xtat\s+hammasini\b/, "to'xtat hammasini"],
    [/^\s*(?:bo'ldi|yetar|yetadi|to'xta)\s*(?:bas)?\s*$/, "bo'ldi"],
    [/^\s*(?:to'xta|to'xtang|to'xtat|tuxta|stop|bas|yetar|bo'ldi\s+yetar|tashla|qo'y\s+shuni|bas\s+qil|stoy|wait|hold\s+on)[\s.!?]*$/, "to'xta"],
    [/\b(?:to'xta|to'xtat|bas\s+qil|bekor\s+qil)\s*(?:hozir|darhol|shu\s+zahoti|buni|ishni)\b/, "to'xta hozir"],
    [/\bishni\s+(?:to'xtat|bas|tashla|bekor\s+qil)\w*|\bhamma\s+narsani\s+to'xtat\w*/, "ishni to'xtat"],
    [/\bqilma\s+(?:buni|shuni|u\s+ishni)|\bshuni\s+qilma\b|\bbuni\s+qilma\b|\bhech\s+narsa\s+qilma\b/, "buni qilma"],
    [/\bdon'?t\s+do\s+(?:it|that)\b|\bcancel\s+(?:that|it|everything)\b|\babort\b/, "cancel that"],
    [/\bendi\s+yetar\b|\bshu\s+yerda\s+to'xta\w*|\bkeragi\s+yo'q\s+(?:endi|tashla)/, "shu yerda to'xta"],
  ],
  continue_task: [
    [/^\s*(?:davom\s+et|davom\s+ettir|davom\s+eting|davay|prodoljay|continue|go\s+on|keep\s+going|go\s+ahead)[\s.!?]*$/, "davom et"],
    [/\b(?:davom\s+et|davom\s+ettir)\w*\s*(?:ishni|shuni|buni|oxirigacha|tugat)?/, "davom ettir ishni"],
    [/\b(?:tugat|tugatmading|tugatmadingmi|oxiriga\s+yetkaz|oxirigacha\s+(?:bajar|qil|yetkaz|davom))\w*/, "oxirigacha bajar"],
    [/\bto'xtab\s+qolding\b|\bnega\s+to'xtading\b|\bnima\s+uchun\s+to'xtading\b|\bto'liq\s+bajarmading\b|\byarim\s+qoldi\b/, "nega to'xtading davom et"],
    [/\bqolganini\s+(?:ham\s+)?(?:bajar|qil|davom)\w*|\bqolgan\s+(?:qismini|ishni)\s+(?:bajar|qil|tugat)\w*/, "qolganini ham qil"],
    [/\bhali\s+(?:tugamadi|tugatmading|bajarilmadi|tayyor\s+emas)\b|\bhali\s+(?:qilmading|bajarmading)/, "hali tugamadi"],
    [/\bishni\s+tashlama\b|\bto'xtama\b|\bto'xtamay\s+(?:qil|bajar|davom)|\bbajarmaguncha\w*\s+(?:to'xtama|ishla)/, "to'xtama davom et"],
  ],
  repeat_last: [
    [/^\s*(?:o'shani|shuni|o'sha\s+ishni)\s+(?:qaytar|takrorla|yana\s+qil)\s*$/, "o'shani qaytar"],
    [/^\s*yana\s*(?:bir\s+marta)?\s*$/, "yana"],
    [/\b(?:yana\s+bir\s+marta|yana\s+bir\s+bor|bir\s+marta\s+yana|qayta\s+qil|takrorla|qaytadan\s+qil|yana\s+qil|again|repeat)\b/, "yana bir marta"],
    [/\bshuni\s+yana\s+(?:qil|bajar|ber|ayt)\w*|\bbuni\s+yana\s+(?:qil|bajar)\w*|\boldingidek\s+(?:qil|yoz)\w*/, "shuni yana qil"],
    [/\bhuddi\s+shunday(?:ni)?\s+(?:qil|yoz|bajar)\w*|\bbirinchisidek\s+(?:qil|yoz)\w*|\bshunga\s+o'xshash\s+(?:qil|yoz|yarat)\w*/, "huddi shunday qil"],
    [/\bxuddi\s+(?:shunday|shundoq|shu\s+kabi)(?:ni)?\s+(?:qil|yoz|bajar|yarat)\w*|\bshu\s+kabi\s+(?:qil|yoz|yarat)\w*/, "xuddi shunday qil"],
    [/\bdo\s+(?:it|that)\s+again\b|\bone\s+more\s+time\b|\bsame\s+(?:thing\s+)?again\b|\bredo\s+(?:that|it)\b/, "do that again"],
    [/\bboshqa\s+(?:fayl|papka|odam|sayt)\w*\s+uchun\s+ham\s+(?:qil|bajar)|\bu\s+uchun\s+ham\s+(?:qil|bajar)|\bboshqasi\s+uchun\s+ham/, "boshqasi uchun ham qil"],
  ],
  // Og‘zaki, noaniq ishora — "do that thing". Kontekstdan (oldingi suhbat) hal qilinadi.
  that_thing: [
    [/\b(?:anaqa|anaqe|anaqi|anoqa|anaqasi|anaqasini|manaqa|manaqe)\s+(?:narsa\w*\s+)?(?:ni\s+)?(?:qil|qilib\s+ber|bajar|yoz|ber)\w*/, "anaqa narsani qil"],
    [/\b(?:ana\s+u|ana\s+o'sha|ana\s+shu|o'sha|u\s+narsa|shu\s+narsa)\s+(?:narsa\w*\s+)?(?:ni\s+)?(?:qil|qilib\s+ber|bajar|yoz)\w*/, "o'sha narsani qil"],
    [/\bhaligi\w*\s+(?:narsa\w*\s+)?(?:ni\s+)?(?:qil|qilib\s+ber|bajar|yoz)\w*|\bhaligini\s+(?:qil|bajar|yoz)\w*/, "haligi narsani qil"],
    [/\bo'sha\s+(?:ishni|gapni|aytganimni)\s+(?:qil|bajar|yoz)\w*|\bgaplashgan\w*\s+(?:ni\s+)?(?:qil|bajar)\w*/, "o'sha ishni qil"],
    [/^\s*(?:shuni|o'shani|anaqani|haligini|o'sha\s+narsani)\s*(?:qil|bajar|yoz|ber)?\s*$/, "shuni"],
  ],
  explain_last: [
    [/\bnima\s+(?:qilding|qilyapsan|qildi|bo'ldi|bajarding|bo'lyapti)\b/, "nima qilding"],
    [/\b(?:hisobot|natija|xulosa)\s*(?:ber|ayt|ko'rsat|qil)?\b/, "hisobot ber"],
    [/\b(?:bajardingmi|bo'ldimi|tugadimi|tayyormi|tayyor\s+bo'ldimi|qildingmi|topdingmi|yubordingmi)\b/, "bajardingmi"],
    [/\bqayerga\s+(?:yetding|keldi|yetdi|keldik)\b|\bqayergacha\s+(?:keldi|bordi|bordik|yetding)\b|\bqancha\s+qoldi\b|\bnecha\s+foiz\s+bajar/, "qayergacha yetding"],
    [/\bnima\s+(?:uchun|sababdan)\s+(?:bunday|shunday)\s+(?:qilding|qildi|bo'ldi)|\bnega\s+(?:bunday|shunday)\s+(?:qilding|bo'ldi)|\bsabab\w*\s+(?:ayt|nima)/, "nega bunday qilding"],
    [/\bwhat\s+(?:did\s+you\s+do|happened|are\s+you\s+doing)\b|\bstatus\s+(?:update|report)?\b|\bare\s+you\s+done\b|\bis\s+it\s+done\b/, "what did you do"],
    [/\bnima\s+ish\s+qil\w*\s+(?:yotibsan|yuribsan)|\bhozir\s+nima\s+qilyapsan|\bnima\s+bilan\s+band/, "hozir nima qilyapsan"],
  ],
  confirm_yes: [
    [/^\s*(?:ha|xa|aha|ha-ha|hop|hop\s+ha|mayli|xo'p|xop|ma'qul|roziman|albatta|albatta\s+ha|ok|okay|okey|yes|yeah|yep|sure|da|davay|aga)[\s.!?]*$/, "ha"],
    [/\b(?:ha\s*,?\s*(?:qil|bajar|davom|yubor|o'chir|och|ruxsat|tasdiq)|tasdiqlayman|ruxsat\s+beraman|ruxsat\s+bor|qilaver|bajaraver|yuboraver|o'chiraver|davom\s+etaver)\w*/, "ha qil"],
    [/\b(?:ha|xo'p)\s*,?\s*(?:to'g'ri|aynan\s+shu|shunday|shu\s+edi|shu\s+kerak)\b|\baynan\s+shu\b|\bto'g'ri\s+tushunding\b|\bshuni\s+aytdim\b/, "ha to'g'ri aynan shu"],
    [/\bgo\s+ahead\b|\bdo\s+it\b|\bconfirm\w*|\bapproved?\b|\byes\s*,?\s*(?:please|do\s+it|send|delete)/, "yes do it"],
    [/\bhaqiqatan\s+(?:ham\s+)?(?:qil|bajar|yubor)|\bshubhasiz\s+(?:qil|bajar)|\bxavotir\s+olma\s*,?\s*(?:qil|bajar|yubor)/, "xavotir olma qil"],
  ],
  confirm_no: [
    [/^\s*(?:yo'q|yoq|yo'q\s+yo'q|kerak\s+emas|kerakmas|bekor|bekor\s+qil|qilma|no|nope|nah|net|ne\s+nado|stop|hech\s+qachon|yo'qey)[\s.!?]*$/, "yo'q"],
    [/\b(?:yo'q\s*,?\s*(?:kerak\s+emas|qilma|bekor|yuborma|o'chirma|to'xta|rozi\s+emasman)|rozi\s+emasman|ruxsat\s+yo'q|ruxsat\s+bermayman|tasdiqlamayman)\w*/, "yo'q qilma"],
    [/\b(?:yuborma|yuborma|o'chirma|tegma|tegmang|tegmasdan|qilmang|bajarma|ochma|yopma)\b/, "yuborma"],
    [/\bhozircha\s+(?:kerak\s+emas|qilma|bo'lmaydi|to'xta)|\bkeyinroq\s+(?:qilamiz|qil|ko'ramiz)|\bhozir\s+emas\b|\bbiroz\s+(?:kut|to'xta)\b/, "hozircha kerak emas"],
    [/\bdon'?t\b|\bdo\s+not\b|\bno\s*,?\s*(?:thanks|don'?t|cancel)\b|\bnever\s+mind\b|\bforget\s+it\b/, "no don't"],
    [/\bo'zgartirdim\s+(?:fikrimni|rejamni)\b|\bfikrimdan\s+qaytdim\b|\bmaylimi\s+(?:yo'q|bekor)/, "fikrimdan qaytdim"],
  ],
  correct_last: [
    [/\b(?:yo'q|noto'g'ri|xato)\s*,?\s*(?:men\s+)?(?:[\w']+\s+)?(?:ni\s+)?(?:aytdim|nazarda\s+tutdim|demoqchi\s+edim|so'radim|kerak\s+edi)\b/, "yo'q Claude'ni aytdim"],
    [/\bbu\s+emas\b|\bbuni\s+emas\b|\bshuni\s+emas\b|\bboshqasi(?:ni)?\s+(?:kerak|aytdim|nazarda)\w*|\bboshqa\s+(?:narsani|joyni|faylni)\s+(?:aytdim|nazarda|kerak)\w*/, "bu emas boshqasini aytdim"],
    [/\bxato\s+tushun\w*|\bnoto'g'ri\s+tushun\w*|\bto'g'ri\s+tushunmading\w*|\byanglish\s+tushun\w*|\bmen\s+(?:bunday|buni)\s+demadim\b|\bumuman\s+boshqa\w*/, "noto'g'ri tushunding"],
    [/\bmen\s+(?:aslida|aslini|aytmoqchi\s+bo'lganim|nazarda\s+tutganim|demoqchi\s+bo'lganim)\w*/, "men aslida boshqa narsani aytdim"],
    [/\b(?:telegram|chrome|safari|finder|claude|premiere)\w*\s+(?:ni\s+|da\s+)?(?:emas|emas\s+edi|aytmadim|demadim)\b/, "telegramni emas claudeni aytdim"],
    [/\bthat'?s\s+not\s+what\s+i\s+(?:meant|said|asked)\b|\bno\s*,?\s*i\s+meant\b|\byou\s+misunderstood\b|\bwrong\s+(?:one|app|file|person)\b/, "no I meant the other one"],
    [/\bhuddi\s+(?:bu|shu)\s+emas|\bunday\s+emas\b|\bunaqa\s+emas\b|\bmen\s+\w+\s+demadim\b|\bnotug'ri\b|\bnotog'ri\b/, "unaqa emas"],
    [/\bqayta\s+eshit\w*|\bqaytadan\s+tushun\w*|\bboshqacha\s+(?:tushun|qara|qil)\w*|\byana\s+bir\s+bor\s+tushun\w*/, "qaytadan tushun"],
  ],
  remember_this: [
    [/\b(?:bu|shu)\s+so'z\w*\s*(?:ni)?\s*men\s+(?:shunday|shunaqa|bunday)\s*(?:ataym|deym|chaqiram)\w*/, "bu so'zni men shunday ataymab"],
    [/\b(?:eslab\s+qol|yodingda\s+tut|esingda\s+tut|yodlab\s+ol|yodda\s+tut|esda\s+tut|xotiraga\s+(?:yoz|saqla|ol|qo'sh))\w*/, "eslab qol"],
    [/\bshuni\s+(?:bil|bilib\s+qo'y|unutma|yodda\s+tut|ayt\s+qo'yaman)\w*|\bbuni\s+(?:unutma|eslab\s+qol|bilib\s+qo'y)\w*/, "shuni unutma"],
    [/\bkelgusida\s+(?:shunday|shunaqa|shu\s+tarzda)\s+(?:qil|bajar|yoz)\w*|\bendi\s+(?:har\s+doim|doim|har\s+safar)\s+\w+/, "kelgusida shunday qil"],
    [/\bmen\s+(?:\w+\s+)?(?:ni\s+)?(?:\w+\s+)?(?:deb\s+ataymiz|deb\s+aytaman|deb\s+atayman)\b|\b(?:\w+)\s+(?:degani|deganda)\s+(?:\w+\s+)?(?:ni\s+)?(?:nazarda|tushun)\w*/, "men Premierni premyer deb ataymiz"],
    [/\bmening\s+(?:ismim|ish\s+joyim|do'stim|akam|ukam|singlim|opam|otam|onam|xotinim|turmush|mijozim|ustozim|rahbarim)\b/, "mening do'stim Sanjar"],
    [/\bremember\s+(?:that|this|me)\b|\bkeep\s+in\s+mind\b|\bnote\s+to\s+self\b|\balways\s+\w+\s+(?:when|when\s+i)/, "remember that"],
    [/\b(?:doim|har\s+doim|har\s+safar|odatda)\s+(?:shunday|shu\s+tarzda|menga)\s+(?:qil|bajar|yoz|ayt)\w*/, "har doim shunday qil"],
  ],
  forget_this: [
    [/\b(?:unut|unutib\s+yubor|xotiradan\s+(?:o'chir|ol|chiqar|tozala)|eslab\s+qolma|yodingdan\s+chiqar|esingdan\s+chiqar)\w*/, "unut buni"],
    [/\bshuni\s+(?:unut|o'chirib\s+tashla)\w*\s*(?:xotira)?|\bbuni\s+unut\w*|\bbu\s+haqi?da\s+unut\w*/, "bu haqda unut"],
    [/\bforget\s+(?:that|this|it|about)\b|\bdelete\s+(?:from\s+)?memory\b|\bdon'?t\s+remember\b/, "forget that"],
    [/\bxotirani\s+(?:tozala|o'chir|bo'shat|tashla)|\bhamma\s+(?:narsani\s+)?unut\w*/, "xotirani tozala"],
    [/\bshaxsiy\s+(?:ma'lumot|gap)\w*\s*(?:ni)?\s*(?:o'chir|unut|saqlama)/, "shaxsiy ma'lumotni unut"],
  ],
  capabilities: [
    [/\bnima(?:lar(?:ni)?)?\s+(?:qila\s+olasan|qilasan|qilolasan|qilolaman|qilib\s+beraolasan)\b|\bnimalarga\s+qodir/, "nimalarni qila olasan"],
    [/\b(?:yordam|help|qo'llanma|yo'riqnoma|imkoniyat\w*|funksiya\w*|vazifa\w*)\s*(?:ber|ko'rsat|ayt|nima|qaysi|lar\w*)?\b/, "yordam ber"],
    [/\bqanday\s+(?:ish|buyruq|komanda|vazifa)\w*\s+(?:qila\s+olasan|bajarasan|bor|mumkin)|\bqanday\s+(?:qilib|ishlataman|foydalanaman)\b/, "qanday buyruqlar bor"],
    [/\bbirinchi\s+marta\s+(?:ishlat|foydalan)\w*|\bqanday\s+boshlay|\bnimadan\s+boshlay|\bqanday\s+ishlaydi/, "qanday boshlayman"],
    [/\bwhat\s+can\s+you\s+do\b|\bhow\s+do\s+i\s+use\b|\bwhat\s+are\s+your\s+(?:abilities|features|capabilities)\b|\bshow\s+me\s+(?:what\s+you\s+can)|\bhelp\s+me\b/, "what can you do"],
    [/\bsen\s+kimsan\b|\bsening\s+isming\b|\bisming\s+nima\b|\bkim\s+yaratdi\b|\bsen\s+nima\s+(?:san|siz)\b|\bo'zingni\s+tanishtir/, "sen kimsan"],
    [/\bmisol\s+(?:ber|keltir|ayt)\w*|\bnamuna\s+(?:ber|keltir|ayt)\w*|\bbuyruq\s+(?:misol|namuna)\w*/, "misol keltir buyruqlardan"],
  ],
  time_now: [
    // 1.21.0 — yalang'och “vaqtni ayt” hech qaysi niyatga tushmasdi (skaner)
    [/\b(?:hozir\s+)?(?:soat|vaqt)\w*\s*(?:ni)?\s*(?:necha|qancha|ayt|ko'rsat|qancha\s+bo'ldi)/, "vaqtni ayt"],
    [/\bsoat\s+(?:necha|nechchi|qancha|nechada|nechaga)\b|\bnecha\s+(?:bo'ldi|bo'lyapti)\s+soat|\bsoat\s+nechchi/, "soat necha"],
    [/\bvaqt\s+(?:qancha|necha|nechchi|nechada)\b|\bhozir\s+(?:soat|vaqt)\s+(?:necha|qancha|nechchi)\b|\bhozirgi\s+vaqt\w*/, "vaqt qancha"],
    [/\bwhat\s+time\s+is\s+it\b|\bcurrent\s+time\b|\bthe\s+time\b|\bwhat'?s\s+the\s+time\b|\bskolko\s+vremeni\b|\bkotoriy\s+chas\b/, "what time is it"],
    [/\bkech\s+bo'ldimi\b|\btong\s+otdimi\b|\bkun\s+(?:botdi|botmoqda|chiqdi)|\bhozir\s+(?:kunduz|kech|tun|ertalab)mi/, "hozir kechmi"],
    [/\b(?:toshkent|nyu-?york|london|moskva|dubay|seul|tokio|istanbul|parij|berlin)\w*\s*(?:da|vaqti)\s*(?:soat|vaqt)?\s*(?:necha|qancha)?|\bsoat\s+\w+da\s+necha/, "Toshkentda soat necha"],
  ],
  date_today: [
    [/\bqanday\s+sana\b/, "bugun qanday sana"],
    [/^\s*bugun\s+qanday\s+kun\s*$/, "bugun qanday kun"],
    [/\bbugun\s+(?:qaysi\s+kun|nechanchi|sana|necha|haftaning\s+qaysi|nima\s+kun|nechinchi|oyning)\w*/, "bugun qaysi kun"],
    [/\bsana\s+(?:necha|nechchi|nechanchi|qancha|nima)\b|\bhozirgi\s+sana\w*|\bbugungi\s+sana\w*/, "sana nechchi"],
    [/\bhafta(?:ning)?\s+qaysi\s+kuni|\bnechanchi\s+(?:sana|kun|oy|yil)\w*|\bqaysi\s+(?:oy|yil)damiz\b|\bnechanchi\s+yil/, "haftaning qaysi kuni"],
    [/\bwhat\s+(?:day|date)\s+is\s+(?:it|today)\b|\btoday'?s\s+date\b|\bwhat'?s\s+the\s+date\b|\bkakoe\s+chislo\b/, "what's the date"],
    [/\bertaga\s+(?:qaysi\s+kun|nechanchi|sana)\w*|\bindinga\s+(?:qaysi\s+kun|nechanchi)\w*|\byakshanba\s+(?:qachon|nechanchi)|\bjuma\s+(?:qachon|nechanchi)/, "ertaga qaysi kun"],
  ],
  weather: [
    [/\bquyosh\s+nechada\s+bot\w*/, "bugun quyosh nechada botadi"],
    [/\bhavo\s+sifati\b/, "havo sifati qanday bugun"],
    [/\bob[\s-]*havo\w*\s*(?:ni|da)?\s*(?:ayt|qanday|qanaqa|ko'rsat|qara|tekshir)/, "ob havoni ayt"],
    [/\b(?:ob-?havo|havo\s+(?:harorati|qanday|issiq|sovuq|ochiq|buzuq|yaxshi)|harorat|temperatura)\w*\s*(?:qanday|necha|qancha|nima|bugun|ertaga|haqida)?/, "ob-havo qanday"],
    [/\b(?:yomg'ir|qor|shamol|bo'ron|tuman|do'l|jala|chaqmoq)\w*\s*(?:yog'|bormi|bo'ladimi|kutilyap|yog'adimi|esadimi)?/, "yomg'ir yog'adimi"],
    [/\b(?:tashqari|ko'cha|hovli)\w*\s*(?:da|ga)?\s*(?:havo|sovuq|issiq|qanday|necha\s+gradus)\w*/, "tashqarida havo qanday"],
    [/\bnecha\s+gradus\b|\bgradus\w*\s*(?:bor|bo'ladi|qancha)|\bsovuqmi\b|\bissiqmi\b|\bkurtka\s+(?:kerak|kiyay)|\bsoyabon\s+(?:kerak|olay|olishim)/, "necha gradus bor"],
    [/\bweather\b|\bforecast\b|\bwill\s+it\s+rain\b|\bhow\s+(?:hot|cold)\s+is\s+it\b|\bpogoda\b|\bpogodu\b/, "weather today"],
    [/\b(?:haftalik|ertangi|bugungi|kelasi\s+hafta)\s+(?:ob-?havo|havo)\w*/, "ertangi ob-havo"],
  ],
  calculate: [
    [/\bo'lchovlarni\s+grammga\b/, "shu retseptdagi o'lchovlarni grammga o'gir"],
    [/\braqamlarni\s+yig'ib\s+ber\w*/, "jadvaldagi raqamlarni yig'ib ber"],
    [/\bfarq\w*\s+necha\s+foiz\b/, "ikkita son orasidagi farq necha foiz"],
    [/\byillik\s+o'sishni\s+oylikka\b/, "yillik o'sishni oylikka bo'lib ber"],
    [/\bqo'shuv\s+\S+(?:\s+\S+)?\s+qancha\b/, "ikki yuz o'n besh qo'shuv uch yuz qancha"],
    [/\bfoizini\s+(?:chiqar|hisobla)\w*/, "foizini chiqar sakkiz yuzning qirq foizi"],
    [/\bbo'lsak\s+har\s+birimizga\s+qancha\b/, "uchga bo'lsak har birimizga qancha tushadi"],
    [/\bqancha\s+yig'sam\b/, "oyiga qancha yig'sam yilda o'n million bo'ladi"],
    [/\bnecha\s+kilometr\s+yurdim\b/, "necha kilometr yurdim besh soatda o'rtacha oltmishda"],
    [/\bo'rtachasini\s+chiqar\w*/, "o'rtachasini chiqar shu raqamlarning"],
    [/\bsana\s+orasida\s+necha\s+kun\b/, "ikki sana orasida necha kun bor"],
    [/\bnecha\s+megabayt\b/, "bir gigabayt necha megabayt"],
    [/\bmil\s+necha\s+kilometr\b/, "besh mil necha kilometr"],
    [/\bsoat\s+farqi\s+qancha\b/, "soat farqi qancha toshkent bilan london"],
    [/\bhisob[\s-]*(?:kitob|lash)?\w*\s*(?:ni)?\s*qil\w*|\bhisoblab\s+ber\w*/, "hisob kitob qil"],
    [/\b(?:hisobla|hisobla\s+ber|hisoblab\s+ber|hisoblab\s+ko'r|hisoblash|calculate|kalkulyator)\w*/, "hisobla"],
    [/\b\d+(?:[.,]\d+)?\s*(?:ga\s+)?(?:\+|-|\*|\/|x|х|×|÷|plyus|minus|ko'paytir\w*|bo'l\w*|qo'sh\w*|ayir\w*)\s*\d+/, "125 x 4"],
    [/\b\d+(?:[.,]\d+)?\s+(?:ni|ga)\s+\d+\s*(?:ga|ni)?\s+(?:ko'paytir|bo'l|qo'sh|ayir)\w*|\b\d+\s+(?:plyus|minus)\s+\d+/, "125 ni 4 ga ko'paytir"],
    [/\bnecha\s+(?:bo'ladi|chiqadi|chiqdi|yig'indi)\b|\bnatija\s+(?:necha|qancha)\b|\bjami\s+(?:qancha|necha)\b|\bumumiy\s+(?:qancha|necha|summa)\b/, "necha bo'ladi"],
    [/\b\d+(?:[.,]\d+)?\s*(?:foiz|%|protsent)\w*\s+(?:ni|dan|si)?\s*\d+|\b\d+\s+ning\s+\d+\s*(?:foiz|%)\w*|\bfoizini\s+(?:hisobla|top|ayt)\w*/, "200 ning 15 foizi"],
    [/\bqancha\s+(?:qoladi|chiqadi|bo'ladi|to'laydi)\b.*\b\d+|\bnecha\s+(?:pul|so'm|dollar|ming)\w*\s+(?:bo'ladi|chiqadi)/, "qancha chiqadi 500 ming"],
    [/\bwhat'?s\s+\d+\s*(?:\+|-|\*|\/|x|plus|minus|times|divided\s+by)\s*\d+|\bhow\s+much\s+is\s+\d+/, "what's 15 plus 27"],
    [/\bkvadrat\s+(?:ildiz|daraja)\w*|\bildiz\s+(?:ostidan|chiqar)\w*|\bdaraj\w+\s+(?:ga\s+)?ko'tar|\bsin\s*\(|\bcos\s*\(|\blog\s*\(/, "kvadrat ildizini hisobla"],
    [/\bkarra\b|\bko'paytir\w*|\bqo'shib\s+hisobla|\bayirib\s+hisobla|\bbo'lib\s+hisobla|\bfoiz\w*\s*(?:ni)?\s*hisobla/, "ikki yuz qirq besh karra o'n ikki qancha"],
    [/\boradan\s+qancha|\bqancha\s+(?:kun|hafta|oy|yil|soat)\s+(?:o'tdi|o'tgan|qoldi|bor)/, "oradan qancha kun o'tgan"],
  ],
  currency: [
    [/\bdollarni\s+so[m']\w*\s+o'gir\w*/, "yuz dollarni somga o'gir"],
    [/\bso[m']\w*\s+dollarga\s+aylantir\w*/, "ming somni dollarga aylantir"],
    [/\b(?:dollar|yevro|evro|rubl|so'm|som|yuan|funt|tenge|lira|dirham|yen|usd|eur|rub|uzs|kzt)\w*\s*(?:kurs|narx|qancha|necha|qiymat)\w*/, "dollar kursi qancha"],
    [/\bvalyuta\w*\s*(?:kurs|narx|qancha|necha|holat)?\w*|\bkurs\s+(?:qancha|necha|nima)\b|\bpul\s+almashtir\w*\s+kurs/, "valyuta kursi"],
    [/\b\d+\s*(?:dollar|yevro|evro|rubl|usd|eur)\s*(?:necha|qancha|nechta)?\s*(?:so'm|som|uzs)|\b\d+\s*(?:so'm|som)\s*(?:necha|qancha)\s*(?:dollar|yevro|usd)/, "100 dollar necha so'm"],
    [/\bexchange\s+rate\b|\bdollar\s+to\s+(?:som|sum|uzs)\b|\busd\s+(?:to|ga)\s+\w+|\bkurs\s+valyut/, "exchange rate"],
    [/\bbitcoin\w*|\bbtc\b|\bkripto\w*|\bethereum\b|\baksiya\s+narx\w*|\bbirja\s+(?:holat|kurs)\w*/, "bitcoin narxi qancha"],
    [/\b[ao]ltin\s+(?:narx|kurs)\w*|\bneft\s+narx\w*|\bbenzin\s+narx\w*|\bgaz\s+narx\w*/, "oltin narxi"],
    [/\b(?:yuz|ming|million|\d+)?\s*(?:dollar|yevro|evro|rubl|funt|so'm|sum)\w*\s*(?:ni)?\s*(?:so'm|sum|dollar|yevro|evro|rubl)\w*\s*(?:ga)?\s*(?:o'gir|aylantir|hisobla|konvert)\w*/, "yuz dollarni so'mga o'gir"],
  ],
  small_talk: [
    [/^\s*(?:salom|assalomu\s+alaykum|assalom|assalomu\s+aleykum|hey|hi|hello|hay|privet|zdravstvuy\w*|salam|aleykum\s+salom|va\s+alaykum\s+assalom)[\s.!?]*$/, "salom"],
    [/\b(?:qalaysan|qalaysiz|yaxshimisan|yaxshimisiz|ahvoling|ahvollar|nima\s+gap|nima\s+yangilik|tinchmisan|tinchmisiz|holing|ishlar\s+qalay|kayfiyat\s+qalay|how\s+are\s+you|kak\s+dela|chi\s+gap)\w*/, "qalaysan"],
    [/\b(?:rahmat|raxmat|tashakkur|katta\s+rahmat|zo'r|barakalla|molodets|ofarin|thanks|thank\s+you|spasibo|mersi|sag\s+bo'ling|baraka\s+top)\w*/, "rahmat"],
    [/\b(?:xayr|xayrli\s+(?:tun|kun|tong)|ko'rishguncha|salomat\s+bo'l|yaxshi\s+qol|bye|goodbye|good\s+night|see\s+you|poka|do\s+svidaniya|uxlashga\s+ketdim|ketdim)\b/, "xayr"],
    [/\b(?:hazil\s+(?:ayt|qil|ber)|latifa\s+(?:ayt|ber)|ertak\s+(?:ayt|o'qi)|qiziq\s+(?:narsa|gap|fakt)\w*\s+(?:ayt|ber)|tell\s+(?:me\s+)?a\s+(?:joke|story)|anekdot\s+(?:ayt|ber))\w*/, "hazil ayt"],
    [/\b(?:charchadim|zerikdim|xafaman|ko'nglim\s+(?:tushdi|ola)|yolg'izman|kayfiyatim\s+yo'q|stressdaman|asabiylashdim|qiynalyapman|siqildim|tushkunman)\w*/, "charchadim zerikdim"],
    [/\b(?:barakalla|afsus|ajoyib|yaxshi\s+ish|juda\s+yaxshi|a'lo|zo'r\s+ish|awesome|great\s+job|good\s+job|nice)\b/, "barakalla zo'r ish"],
    [/\b(?:nima\s+deb\s+o'ylaysan|fikring\s+qanday|maslahat\s+ber|nima\s+qilay|qanday\s+qilay|nima\s+desang|sen\s+nima\s+deysan|what\s+do\s+you\s+think|any\s+advice)\w*/, "nima deb o'ylaysan"],
  ],

  // ---- 1.19.1: yangi vositalar uchun iboralar (ilgari bu gaplar HECH QAYSI niyatga tushmasdi) ----
  ai_chat: [
    [/\b(?:chatgpt|chat\s*gpt|klod|claude|gemini|jemini|perplexity)\w*\s*(?:ga|da)\s*[^.!?]{0,40}\s*(?:ber|yoz|so'ra|tushuntir|chizdir|yubor|tashla|qil|bajar)\w*/, "chatgptga shu savolni ber"],
    [/\b(?:claude|klod|kloud|klaud|chatgpt|chat\s*gpt|gpt|gemini|jemini)\w*\s*(?:ga|da|ning)?\s*(?:kirib|kir|o'tib)?\s*(?:shu|bu|o'sha)?\s*(?:ish\w*\s*)?(?:ni\s+)?topshir/, "klodga shu ishni topshir"],
    [/\b(?:claude|klod|kloud|klaud|chatgpt|chat\s*gpt|gemini|jemini)\w*\s*(?:ga|da)?\s*(?:kirib|kir(?:gin)?|o'tib)\b.*\b(?:yoz|ayt|so'ra|topshir|qil)/, "klodga kirib ai control bo'limiga yoz"],
    [/\b(?:boshqa|narigi)\s+(?:ai|chat|suhbat)\w*\s*(?:ga|da)?\s*(?:kirib|kir)?\s*(?:yoz|topshir|ayt|so'ra)/, "boshqa chatga kirib yoz"],
    [/\b(?:o'zing|sen)\s+(?:ayt|yoz)(?:gin|ib\s+ber)?\b.*\b(?:chat|claude|klod|gpt|gemini)/, "o'zing aytgin klodga"],
    [/\b(?:ai|sun'iy\s+intellekt)\s*(?:chat\w*)?\s*(?:ga|da)\s*(?:yoz|topshir|so'ra)/, "ai chatiga yoz"],
  ],
  now_playing: [
    [/\b(?:hozir|ayni|shu\s+payt)\s*(?:nima|qaysi)\s*(?:qo'shiq|kuy|musiqa|video|trek)?\w*\s*(?:o'ynayapti|o'ynamoqda|ijro|eshitilyapti|ketyapti|bo'lyapti|qo'yilgan)/, "hozir nima o'ynayapti"],
    [/\b(?:qaysi|nima)\s+(?:qo'shiq|kuy|trek|musiqa)\w*\s*(?:ni\s+)?(?:o'ynayapti|qo'yilgan|eshitilyapti|ijro\s+etilyapti|turibdi)/, "qaysi qo'shiq o'ynayapti"],
    [/\bnow\s+playing\b|\bwhat'?s?\s+playing\b|\bwhat\s+song\s+is\s+this\b/, "now playing"],
    [/\b(?:bu|shu)\s+(?:qo'shiq|kuy|trek)\w*\s+(?:nima|qanday|kimning)\b/, "bu qo'shiq nima"],
  ],
  keep_awake: [
    [/\btun\s+bo'yi\s+yuklab\b/, "tun bo'yi yuklab tur fayllarni"],
    [/\b(?:kompyuter|mac|makbuk)\w*\s+o'chib\s+qolmasin\b/, "kompyuter o'chib qolmasin"],
    [/\bquvvat\s+tugamasin\b/, "quvvat tugamasin kuzatib tur"],
    [/\buxla(?:b\s+qolmasin|masin|may\s+tursin|sin\s+emas)\b/, "mac uxlab qolmasin"],
    [/\bekran\w*\s*(?:ni\s+)?o'ch(?:masin|ib\s+qolmasin)\b|\bekran\s+yoniq\s+tursin\b/, "ekran o'chmasin"],
    [/\buyqu\w*\s*(?:ga|rejimiga)?\s*(?:ketmasin|o'tmasin|tushmasin)\b/, "uyquga ketmasin"],
    [/\bcaffeinate\b|\bstay\s+awake\b|\bkeep\s+(?:it\s+)?awake\b|\bdon'?t\s+sleep\b/, "stay awake"],
  ],
  move_window: [
    [/\bkichik\s+oynada\s+ochib\s+ber\w*/, "kichik oynada ochib ber"],
    [/\bchap\s+(?:tomonga|yarim\w*)\s+(?:qo'y|joyla|sur)\w*/, "chromeni chap tomonga qo'y"],
    [/\bo'ng\s+yarim\w*\s+(?:qo'y|joyla)\w*/, "telegramni o'ng yarimga joyla"],
    [/\boynani\s+tepaga\s+qo'y\w*/, "oynani tepaga qo'y"],
    [/\bchorak\s+qismiga\s+qo'y\w*/, "ekranning chorak qismiga qo'y"],
    [/\b(?:oyna|window)\w*\s*(?:ni\s+)?(?:o'ng|chap|yuqori|past|ustga|pastga)\w*\s*(?:tomon\w*\s*)?(?:ga\s+)?(?:sur|ko'chir|joyla|olib\s+bor|tort)/, "oynani o'ng tomonga sur"],
    [/\b(?:telegram|chrome|safari|premiere|photoshop|after\s*effects|figma|slack|spotify|notes|mail|terminal|vs\s*code|whatsapp|capcut|finder|claude)\w*\s*(?:ni\s+)?(?:o'ng|chap|yuqori|past)\w*\s*(?:tomon\w*\s*)?(?:ga\s+)?(?:sur|ko'chir|joyla|olib)/, "chromeni o'ng tomonga sur"],
    [/\b(?:oyna|window)\w*\s*(?:ni\s+)?(?:markaz|o'rta)\w*\s*(?:ga\s+)?(?:qo'y|joyla|olib|keltir)/, "oynani markazga qo'y"],
    [/\b(?:oyna|window)\w*\s*(?:ni\s+)?(?:kattalashtir|kichiklashtir|kengaytir|o'lchamini\s+o'zgartir|cho'z)/, "oynani kattalashtir"],
    [/\bmove\s+(?:the\s+)?window\b|\bresize\s+(?:the\s+)?window\b|\bcenter\s+(?:the\s+)?window\b/, "move window"],
  ],
  imessage_send: [
    [/\b(?:imessage|aymessage|aymesaj|imesaj)\w*\s*(?:orqali|da|dan|bilan|ga)?\s*[^.!?]{0,60}?(?:yubor|yoz|jo'nat|jonat)/, "imessage orqali yubor"],
    [/\b(?:sms|esemes|es\s*em\s*es)\w*\s*(?:orqali|bilan|qilib)?\s*[^.!?]{0,60}?(?:yubor|yoz|jo'nat|tashla)/, "sms yubor"],
    [/\b(?:xabar|sms)\w*\s+(?:imessage|sms)\s*(?:orqali|bilan)/, "xabarni sms orqali"],
    [/\bsend\s+(?:an?\s+)?(?:imessage|sms|text\s+message)\b|\btext\s+(?:him|her|them)\b/, "send an imessage"],
  ],
  read_email: [
    [/\bo'qilmaganlar\s+nechta\s+pochtamda\b/, "o'qilmaganlar nechta pochtamda"],
    [/\b(?:pochta|email|e-?mail|imeyl|mail|gmail)\w*\s*(?:da|dagi|ni|dan|mda|mni|mga)?\s*(?:o'qilmagan|yangi|kelgan|oxirgi)\w*/, "pochtamda o'qilmagan xatlar bormi"],
    [/\b(?:o'qilmagan|yangi|kelgan|oxirgi)\s+(?:xat|xatlar|maktub|pismo)\w*\s*(?:ni\s+)?(?:bormi|ko'rsat|o'qi|o'qib|tekshir|qara|ayt)?/, "o'qilmagan xatlarni ko'rsat"],
    [/\b(?:pochtam|pochtani|mailni|gmailni|inboxni)\w*\s*(?:ni\s+)?(?:tekshir|qara|ko'r|o'qi|aylan)/, "pochtamni tekshir"],
    [/\bcheck\s+(?:my\s+)?(?:mail|email|inbox)\b|\bunread\s+emails?\b|\bany\s+new\s+emails?\b/, "check my email"],
  ],
  quick_look: [
    [/\bochma(?:sdan|y|sdan\s+turib)\b[^.!?]{0,30}(?:ko'r|ko'rsat|qara)|\b(?:ko'r|ko'rsat|qara)\w*\s+[^.!?]{0,20}ochma(?:sdan|y)\b/, "faylni ochmasdan ko'rsat"],
    [/\bquick\s*look\b|\bpreview\s+(?:this\s+)?(?:file|image|pdf)\b/, "quick look"],
    [/\b(?:fayl|rasm|video|pdf|hujjat)\w*\s*(?:ni\s+)?(?:tez|qisqa|bir)\s*(?:ko'rib\s+ol|ko'rsat|qarab\s+ol)/, "faylni tez ko'rsat"],
    [/\b(?:bu|shu)\s+(?:fayl|rasm|pdf)\w*\s+(?:ichida|nima\s+bor)\b.{0,20}(?:ochma|ko'rsat)/, "shu faylda nima bor ko'rsat"],
  ],
  wait_result: [
    [/\b(?:eksport|render|yuklan|o'rnatil|ko'chiril|arxivlan|tugash|bitish)\w*\s*(?:ini|ni|gani\w*)?\s*(?:kut|kutib\s+tur|kutgin|kuzat)/, "eksport tugashini kutib tur"],
    [/\bkutib\s+tur\b|\bkutib\s+turgin\b|\bkut\s+(?:keyin|so'ng)\b/, "kutib tur"],
    [/\b(?:tugaganda|bitganda|tayyor\s+bo'lganda|chiqqanda)\s*(?:ayt|xabar\s+ber|chaqir|bildir)/, "tugaganda ayt"],
    [/\bwait\s+(?:for|until|till)\b|\blet\s+me\s+know\s+when\s+(?:it'?s?\s+)?(?:done|ready)\b/, "wait until done"],
  ],
  // ---- 1.21.0: skanerdan chiqqan iltimoslar ----
  // Veb-xizmat iboralari jadvaldan (lib/webapps.js) YASALADI: 66 ta xizmat × “och/kir/ko‘rsat”.
  // Qo‘lda yozilsa yarmi esdan chiqadi va yangi xizmat qo‘shilganda ikki joyni yangilash kerak
  // bo‘ladi — jadval esa bitta manba (surfaces ham o‘sha yerdan oziqlanadi).
  open_web_service: WEBAPP_PHRASES,
  new_ai_chat: [
    [/\b(?:chat\s*gpt|chatgpt|klod|claude|gemini|jemini)\w*\s*(?:da|da\s+)?\s*(?:yangi|boshqa)\s*(?:suhbat|chat|dialog)\w*\s*(?:boshla|och|yarat)/, "chat gptda yangi suhbat boshla"],
    [/\b(?:yangi|boshqa)\s+(?:ai\s+)?(?:suhbat|chat)\w*\s+(?:boshla|och)\w*\s+(?:chat\s*gpt|claude|klod|gemini)/, "yangi chat boshla claude da"],
    [/\bnew\s+chat\s+(?:in|on)\s+(?:chatgpt|claude|gemini)\b/, "new chat in chatgpt"],
  ],
  compare_files: [
    [/\bikkita\s+rasm\s+bir\s+xilmi\b/, "bu ikkita rasm bir xilmi solishtir"],
    [/\b(?:ikki|2|ikkita|bu)\s*(?:ta\s*)?fayl\w*\s*(?:ni\s*)?(?:solishtir|taqqosla|farqi\w*\s*(?:ni)?\s*(?:ayt|top|ko'rsat))/, "ikki faylni solishtir"],
    [/\bfayl\w*\s+(?:bir\s*xil|aynan|farq\s*qila)\w*\s*(?:mi|mi\?)?/, "bu fayllar bir xilmi"],
    [/\bcompare\s+(?:these\s+)?(?:two\s+)?files?\b|\bdiff\s+(?:these\s+)?files?\b/, "compare two files"],
  ],
  file_size: [
    [/\boxirgi\s+marta\s+qachon\s+o'zgargan\b/, "bu fayl oxirgi marta qachon o'zgargan"],
    [/\bfayl\s+ma'lumotlarini\s+och\w*/, "fayl ma'lumotlarini och"],
    [/\bfayl\w*\s*(?:ning)?\s*(?:hajmi|og'irligi|razmeri|o'lchami)\w*\s*(?:ni)?\s*(?:ayt|ko'rsat|qancha|necha)?/, "faylning hajmini ayt"],
    [/\b(?:bu|shu)\s+(?:fayl|papka|video|rasm)\w*\s+(?:necha|qancha)\s*(?:mb|gb|kb|megabayt|gigabayt)?/, "bu fayl qancha megabayt"],
    [/\bqachon\s+(?:yaratilgan|yasalgan|yozilgan)\b[^.!?]{0,20}fayl|\bfayl\w*\s+qachon\s+(?:yaratilgan|o'zgargan)/, "fayl qachon yaratilgan"],
    [/\bfile\s+size\b|\bhow\s+big\s+is\s+(?:this|the)\s+file\b/, "file size"],
  ],
  count_files: [
    [/\brasmlarni\s+sanab\s+ber\w*/, "desktopdagi rasmlarni sanab ber"],
    [/\bpapkasida\s+nima\s+bor\b/, "hujjatlar papkasida nima bor"],
    [/\bpapka\w*\s*(?:da|ichida)\s*(?:nechta|necha\s*ta|qancha)\s*(?:fayl|element|narsa)/, "papkada nechta fayl bor"],
    [/\b(?:nechta|necha\s*ta|qancha)\s+fayl\w*\s+(?:bor|bo'lgan|yig'ilgan|turibdi)/, "nechta fayl bor"],
    [/\bhow\s+many\s+files?\b/, "how many files"],
  ],
  file_tag: [
    [/\bfayl\w*\s*(?:ga)?\s*(?:qizil|sariq|yashil|ko'k|binafsha|pushti|kulrang|to'q\s*sariq)?\s*(?:rangli\s*)?teg\w*\s*(?:ni)?\s*(?:qo'y|qo'sh|bel+gila|ber)/, "faylga teg qo'y"],
    [/\b(?:qizil|sariq|yashil|ko'k|binafsha)\s+(?:rang|teg)\w*\s*(?:bilan)?\s*(?:bel+gila|qo'y|ajrat)/, "qizil rang bilan belgila"],
    [/\btag\s+(?:this\s+)?file\b|\blabel\s+this\s+file\b/, "tag this file"],
  ],
  hide_file: [
    [/\bfayl\w*\s*(?:ni)?\s*yashir\w*/, "faylni yashir"],
    [/\b(?:bu|shu)\s+(?:papka|fayl)\w*\s+(?:ko'rinmaydigan|yashirin)\s+qil/, "shu papkani yashirin qil"],
    [/\bhide\s+(?:this\s+)?(?:file|folder)\b/, "hide this file"],
  ],
  show_hidden: [
    [/\byashirin\s+papkalar\w*\s+ham\s+ko'rsat\w*/, "yashirin papkalarni ham ko'rsat"],
    [/\byashirin\s+(?:fayl|papka)\w*\s*(?:ni)?\s*(?:ko'rsat|chiqar|ko'rinadigan\s+qil|och)/, "yashirin fayllarni ko'rsat"],
    [/\bnuqta\w*\s+bilan\s+boshlanadigan\s+fayl\w*/, "nuqta bilan boshlanadigan fayllar"],
    [/\bshow\s+hidden\s+files?\b/, "show hidden files"],
  ],
  group_files: [
    [/\b(?:pdf|rasm|video|hujjat|musiqa|arxiv)\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:bitta|bir)\s*(?:joy|papka|jild)\w*\s*(?:ga)?\s*(?:yig'|to'pla|sol|ko'chir)/, "pdf fayllarni bitta joyga yig'"],
    [/\b(?:ekran\s+rasm|skrinshot|screenshot|rasm|video|hujjat)\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:bitta|bir)\s*papka\w*\s*(?:ga)?\s*(?:yig'|to'pla|ko'chir|sol)/, "ekran rasmlarini bitta papkaga yig'"],
    [/\b(?:hammasini|barchasini)\s+(?:bitta|bir)\s+(?:papka|jild)\w*\s*(?:ga)?\s*(?:yig'|to'pla|sol)/, "hammasini bitta papkaga yig'"],
    [/\b(?:group|move)\s+(?:all\s+)?(?:screenshots?|images?|files?)\s+(?:in)?to\s+(?:one|a)\s+folder\b/, "group screenshots into one folder"],
  ],
  files_yesterday: [
    [/\b(?:kecha|bugun|bu\s+hafta|o'tgan\s+hafta)\s+(?:yuklagan|yuklab\s+olgan|tushgan|kelgan|saqlagan)\s*(?:fayl|rasm|video|hujjat)\w*/, "kecha yuklagan fayllarni ko'rsat"],
    [/\b(?:yangi|oxirgi)\s+(?:tushgan|kelgan|yuklangan)\s+fayl\w*\s*(?:ni)?\s*(?:ko'rsat|ayt|top)/, "oxirgi tushgan fayllarni ko'rsat"],
    [/\bfiles?\s+(?:downloaded|added)\s+(?:yesterday|today)\b/, "files downloaded yesterday"],
  ],
  pr_new_sequence: [
    [/\b(?:yangi\s+)?(?:ketma-?ketlik|sekvens|sequence|timeline|taymlayn)\w*\s*(?:ni)?\s*(?:yarat|och|qo'sh|boshla)/, "premiereda yangi ketma-ketlik yarat"],
    [/\bpremier\w*\s*(?:da)?\s*yangi\s+(?:loyiha|ketma-?ketlik)\w*/, "premiereda yangi ketma-ketlik"],
    [/\bnew\s+sequence\b/, "new sequence"],
  ],
  timeline_zoom: [
    [/\b(?:timeline|taymlayn|ketma-?ketlik|shkala)\w*\s*(?:ni)?\s*(?:katta|kichik)\w*\s*(?:lashtir|roq\s+qil|qil)/, "timelineni kattalashtir"],
    [/\b(?:timeline|taymlayn|ketma-?ketlik)\w*\s*(?:ni)?\s*(?:yaqinlashtir|uzoqlashtir|zoom)\w*/, "timelineni yaqinlashtir"],
    [/\bzoom\s+(?:in|out)\s+(?:the\s+)?timeline\b/, "zoom in the timeline"],
  ],
  audio_detach: [
    [/\b(?:audio|ovoz|tovush)\w*\s*(?:ni)?\s*(?:ajrat|alohida\s+qil|uz|yech|chiqar)\w*/, "audioni ajrat"],
    [/\b(?:klip|video)\w*\s*(?:dan)?\s*(?:ovoz|audio)\w*\s*(?:ni)?\s*(?:ajrat|olib\s+tashla)/, "klipdan ovozni ajrat"],
    [/\b(?:detach|unlink)\s+audio\b/, "detach audio"],
  ],
  color_grade: [
    [/\brangini\s+kinoga\s+o'xshat\w*/, "rangini kinoga o'xshat"],
    [/\brang\s+presetlarim\w*/, "rang presetlarimni ko'rsat"],
    [/\bcolor\s+grading\s+qil\w*/, "color grading qilib ber"],
    [/\blumetri\w*\s+(?:\S+\s+)?(?:och|qo'lla)\w*/, "lumetri presetini qo'lla"],
    [/\b(?:rang|kolor|color)\w*\s*(?:ni)?\s*(?:ber|to'g'rila|sozla|korreksiya|gradin[gk])\w*|\brang\s+berish\w*\s*(?:ni)?\s*boshla/, "rang berishni boshla"],
    [/\blumetri\b|\bcolor\s+(?:grading|correction|workspace)\b/, "lumetri color"],
    [/\b(?:kadr|video|klip|rasm)\w*\s*(?:ning)?\s*(?:rangi|rang)\w*\s*(?:ni)?\s*(?:iliqroq|sovuqroq|to'yintir|yorqin)\w*/, "kadrning rangini iliqroq qil"],
  ],
  make_proxy: [
    [/\bproks\w*\s*(?:ni)?\s*(?:yasa|yarat|qil|tayyorla)/, "proksi yasab ber"],
    [/\b(?:montaj|premier|montajlash)\w*\s*(?:uchun)?\s*(?:yengil|kichik)\s+(?:nusxa|versiya|fayl)\w*/, "montaj uchun yengil nusxa yarat"],
    [/\bcreate\s+prox(?:y|ies)\b/, "create proxies"],
    [/\bprox(?:y|i)\w*\s*(?:fayl)?\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:yarat|yasa|qil|tayyorla|ber)/, "proxy fayllar yarat"],
  ],
  stabilize_clip: [
    [/\b(?:klip|video|kadr)\w*\s*(?:ni)?\s*(?:stabil|tekis|silliq|qaltira\w*\s*ni\s*ol)\w*/, "shu klipni stabillashtir"],
    [/\bqaltira\w*\s*(?:ni)?\s*(?:yo'qot|ol|tuzat)|\btebranish\w*\s*(?:ni)?\s*(?:kamaytir|yo'qot)/, "qaltirashni yo'qot"],
    [/\bwarp\s+stabilizer\b|\bstabili[sz]e\s+(?:this\s+)?(?:clip|video)\b/, "warp stabilizer"],
  ],
  davinci_switch: [
    [/\bdavinci\w*|\bresolve\w*\s*(?:ga|da)?\s*(?:o'tkaz|o'tib|och|ko'chir)/, "davinciga o'tkaz"],
    [/\b(?:loyiha|proyekt)\w*\s*(?:ni)?\s*davinci\w*/, "loyihani davinciga o'tkaz"],
    [/\bopen\s+(?:in\s+)?davinci(?:\s+resolve)?\b/, "open in davinci resolve"],
  ],
  audio_out_device: [
    [/\b(?:ovoz|tovush|audio)\w*\s*(?:chiqishi\w*)?\s*(?:ni)?\s*(?:quloqchin|naushnik|airpods|dinamik|kolonka|televizor|monitor)\w*\s*(?:ga|dan)?\s*(?:o'tkaz|ulа|ula|yo'nalt|almash|ber)?/, "ovoz chiqishini quloqchinga o'tkaz"],
    [/\b(?:quloqchin|naushnik|airpods)\w*\s*(?:ga|dan)?\s*(?:o'tkaz|ulan|ulab\s+ber|almash)/, "quloqchinga o'tkaz"],
    [/\b(?:chiqish|kirish)\s+qurilma\w*\s*(?:ni)?\s*(?:almash|o'zgartir|tanla|ko'rsat)/, "chiqish qurilmasini almashtir"],
    [/\bswitch\s+(?:audio\s+)?output\b|\bchange\s+(?:sound|audio)\s+(?:device|output)\b/, "switch audio output"],
  ],
  mic_off: [
    [/\bmikrofon\w*\s*(?:ni)?\s*(?:o'chir|yop|jim\s+qil|mute|kes)/, "mikrofonni o'chir"],
    [/\bmikrofon\w*\s*(?:ni)?\s*(?:yoq|och|qaytar|unmute)/, "mikrofonni yoq"],
    [/\bmute\s+(?:the\s+)?mic(?:rophone)?\b/, "mute the microphone"],
  ],
  update_check: [
    [/\b(?:yangilanish|obnovleniye|update)\w*\s*(?:bor|bormi|kelgan|kelganmi)?\w*\s*(?:ni)?\s*(?:tekshir|qara|ko'r|bormi)/, "yangilanish bormi tekshir"],
    [/\b(?:mac|makbuk|tizim|macos)\w*\s*(?:ni)?\s*yangila\w*/, "macni yangila"],
    [/\bcheck\s+for\s+updates?\b/, "check for updates"],
  ],
  startup_items: [
    [/\bstartup\w*\s*(?:dan|da)\s*[^.!?]{0,25}\s*(?:olib\s+tashla|o'chir|chiqar)|\b(?:ishga\s+tushish|avtoyuklash)\w*\s*(?:dan)\s*[^.!?]{0,20}(?:olib\s+tashla|o'chir)/, "startupdan spotifyni olib tashla"],
    [/\b(?:ishga\s+tush|yon|och)\w*\s*(?:ganda|ganida)\s+(?:o'zi\s+)?(?:ochiladigan|ishga\s+tushadigan)\s+dastur\w*/, "ishga tushganda ochiladigan dasturlarni ko'rsat"],
    [/\b(?:startup|avtoyuklash|avtozapusk)\w*\s*(?:da)?\s*(?:nima|qaysi)\s*(?:bor|dastur)?/, "startupda nima bor"],
    [/\blogin\s+items?\b|\bstartup\s+(?:apps?|items?|programs?)\b/, "login items"],
  ],
  screen_time: [
    [/\bekran\s+vaqti\w*\s*(?:ni)?\s*(?:ayt|ko'rsat|qancha|och)/, "ekran vaqtini ayt"],
    [/\b(?:bugun|kecha)\s+(?:qancha|necha\s+soat)\s+(?:ekran|kompyuter|telefon)\w*/, "bugun qancha ekranda bo'ldim"],
    [/\bscreen\s+time\b/, "screen time"],
  ],
  screen_zoom: [
    [/\bekran\w*\s*(?:ni)?\s*(?:kattalashtir|yaqinlashtir|lupa|zoom)\w*/, "ekranni kattalashtirib ko'rsat"],
    [/\b(?:ko'rinmayapti|mayda|kichkina)\b[^.!?]{0,25}\bkattalashtir/, "mayda ko'rinyapti kattalashtir"],
    [/\bzoom\s+(?:in\s+)?(?:the\s+)?screen\b|\bmagnifier\b/, "zoom in the screen"],
  ],
  rotate_display: [
    [/\bekran\w*\s*(?:ni)?\s*(?:aylantir|burab|burish|90|tik\s+qil|yon\s+qil)\w*/, "ekranni aylantirib qo'y"],
    [/\b(?:monitor|displey|ekran)\w*\s*(?:ni)?\s*(?:vertikal|gorizontal|portret|albom)\w*/, "monitorni vertikal qil"],
    [/\brotate\s+(?:the\s+)?(?:screen|display)\b/, "rotate the screen"],
  ],
  change_password: [
    [/\bparol\w*\s*(?:ni)?\s*(?:o'zgartir|almash|yangila|qayta\s+qo'y)/, "parolni o'zgartir"],
    [/\b(?:yangi|boshqa)\s+parol\s+(?:qo'y|o'rnat)/, "yangi parol qo'y"],
    [/\bchange\s+(?:my\s+)?password\b/, "change my password"],
  ],
  time_machine_start: [
    [/\bzaxirani\s+hozir\s+boshlat\w*/, "zaxirani hozir boshlat"],
    [/\b(?:time\s*machine|taym\s*mashina|zaxira|bekap|backup|nusxa)\w*\s*(?:ni)?\s*(?:boshla|ol|yarat|qil|yurgiz)/, "time machine zaxirasini boshla"],
    [/\b(?:zaxira|bekap|backup)\w*\s*(?:qachon|oxirgi|holati)\w*/, "oxirgi zaxira qachon bo'lgan"],
    [/\bstart\s+(?:a\s+)?backup\b/, "start a backup"],
  ],
  clear_cache: [
    [/\b(?:kesh|cache|keshlar)\w*\s*(?:ni)?\s*(?:tozala|o'chir|bo'shat|tashla)/, "keshni tozala"],
    [/\b(?:keraksiz|axlat|vaqtinchalik)\s+(?:fayl|ma'lumot)\w*\s*(?:ni)?\s*(?:tozala|o'chir)/, "keraksiz fayllarni tozala"],
    [/\bclear\s+(?:the\s+)?cache\b/, "clear the cache"],
  ],
  trash_look: [
    [/\b(?:chiqindi\s*)?savat\w*\s*(?:da|ichida)\s*(?:nima|nimalar|qancha)\s*(?:bor|turibdi)?/, "chiqindi savatda nima bor"],
    [/\bsavat\w*\s*(?:ni)?\s*(?:ko'rsat|och|qara|ko'r)(?!.*bo'shat)/, "savatni ko'rsat"],
    [/\bwhat'?s?\s+in\s+(?:the\s+)?trash\b/, "what's in the trash"],
    [/\bsavat\w*\s+(?:narsa|fayl|hujjat|nima)\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:ko'rsat|ko'r|qara|ayt|sana)/, "savatdagi narsalarni ko'rsat"],
  ],
  net_speed: [
    [/\b(?:internet|tarmoq|wifi|vayfay)\w*\s*(?:ning)?\s*(?:tezligi|tezlik)\w*\s*(?:ni)?\s*(?:ayt|o'lcha|tekshir|ko'rsat|qancha)?/, "internet tezligini o'lchab ber"],
    [/\b(?:internet|tarmoq)\w*\s+(?:sekin|juda\s+sekin|qotyapti)\b/, "internet juda sekin"],
    [/\b(?:speed\s*test|internet\s+speed)\b/, "speed test"],
  ],
  top_cpu: [
    [/\b(?:nima|qaysi\s+dastur)\w*\s*(?:ko'p|eng\s+ko'p)?\s*(?:protsessor|cpu|xotira|resurs|batareya|quvvat)\w*\s*(?:ni)?\s*(?:yeyapti|yeydi|ishlatyapti|olyapti)/, "nima protsessorni yeyapti"],
    [/\b(?:eng\s+ko'p|ko'p)\s+(?:yuk|resurs)\s*(?:ni)?\s*(?:bera|olayotgan|yeyayotgan)\s*dastur\w*/, "eng ko'p resurs olayotgan dastur"],
    [/\btop\s+(?:cpu|processes)\b|\bwhat'?s?\s+(?:using|eating)\s+(?:my\s+)?(?:cpu|ram|memory)\b/, "what's eating my cpu"],
  ],
  force_quit: [
    [/\bqotib\s+qoldi\b/, "qotib qoldi"],
    [/\b(?:javob\s+bermayapti|qotib\s+qoldi|osilib\s+qoldi|muzlab)\b[^.!?]{0,30}\b(?:yop|o'chir|to'xtat)|\bmajbur\w*\s*(?:an)?\s*(?:yop|o'chir|to'xtat)/, "qotib qolgan dasturni majburan yop"],
    [/\bforce\s*quit\b|\bkill\s+(?:the\s+)?app\b/, "force quit"],
    [/\b(?:dastur|ilova|programma)\w*\s*(?:ni)?\s*(?:majburan|zo'rlab|kuchaytirib)\s*(?:yop|o'chir|to'xtat)/, "dasturni majburan o'chir"],
  ],
  vpn_on: [
    [/\bvpn\w*\s*(?:ni)?\s*(?:yoq|ul|ulab|och|ishga\s+tushir|qo'sh)/, "vpnni yoq"],
    [/\bvpn\w*\s*(?:ni)?\s*(?:o'chir|uz|to'xtat|yop)/, "vpnni o'chir"],
    [/\bturn\s+(?:on|off)\s+(?:the\s+)?vpn\b/, "turn on the vpn"],
  ],
  disk_usage_look: [
    [/\b(?:nima|qaysi\s+papka|nimalar)\w*\s*(?:disk|joy)\w*\s*(?:ni)?\s*(?:yeyapti|band\s+qilyapti|olyapti|to'ldiryapti)/, "nima diskni band qilyapti"],
    [/\b(?:disk|xotira)\w*\s+to'l\w*\s*(?:ib\s+ketdi)?\b[^.!?]{0,30}(?:nima|qaysi|tozala|ko'rsat)?/, "disk to'lib ketdi"],
    [/\b(?:what|which)\s+(?:folder|is)\s+(?:taking|using)\s+(?:up\s+)?(?:space|disk)\b/, "what is taking up space"],
  ],
  settings_pane: [
    [/\b(?:tizim\s+)?sozlama\w*\s*(?:ning)?\s*(?:ovoz|ekran|klaviatura|tarmoq|bluetooth|batareya|bildirishnoma|maxfiylik)\w*\s*(?:bo'lim|panel)?\w*\s*(?:ni)?\s*(?:och|ko'rsat)/, "sozlamalarning ovoz bo'limini och"],
    [/\bopen\s+(?:system\s+)?settings?\s+(?:for|pane)\b/, "open settings pane"],
    [/\b(?:ovoz|ekran|klaviatura|tarmoq|bluetooth|batareya|maxfiylik)\s+sozlama\w*\s*(?:ni)?\s*(?:och|ko'rsat)/, "ovoz sozlamalarini och"],
  ],
  mission_control: [
    [/\bmission\s*control\w*|\bbarcha\s+oyna\w*\s*(?:ni)?\s*(?:ko'rsat|ko'r|yoy)/, "mission controlni och"],
    [/\bish\s+stol\w*\s*(?:ni)?\s*(?:ko'rsat|och|chiqar)|\bhamma\s+oynani\s+yashir/, "ish stolini ko'rsat"],
    [/\b(?:keyingi|oldingi|boshqa)\s+ish\s+stol\w*\s*(?:ga)?\s*(?:o't|sur|ko'ch)/, "keyingi ish stoliga o't"],
  ],
  second_monitor: [
    [/\b(?:ikkinchi|boshqa|tashqi|katta)\s+(?:ekran|monitor|displey)\w*\s*(?:ga)?\s*(?:sur|ko'chir|o'tkaz|chiqar)/, "ikkinchi ekranga sur"],
    [/\boyna\w*\s*(?:ni)?\s*(?:ikkinchi|boshqa|katta|yon)\s*(?:monitor|ekran|displey)\w*\s*(?:ga)?\s*(?:sur|ko'chir|o'tkaz|ol)/, "oynani ikkinchi monitorga sur"],
    [/\b(?:ikkinchi|tashqi)\s+(?:monitor|ekran)\w*\s*(?:ga)?\s*(?:o'tkaz|chiqar|ulab)/, "tashqi monitorga chiqar"],
    [/\bmove\s+(?:this\s+)?window\s+to\s+(?:the\s+)?(?:second|other)\s+(?:screen|display|monitor)\b/, "move window to second display"],
  ],
  dock_hide: [
    [/\bdock\w*\s*(?:ni)?\s*(?:yashir|olib\s+tashla|ko'rsat|chiqar|qaytar)/, "dockni yashir"],
    [/\bpastdagi\s+(?:panel|qator|dastur\s*lar)\w*\s*(?:ni)?\s*(?:yashir|ko'rsat)/, "pastdagi panelni yashir"],
    [/\b(?:hide|show)\s+(?:the\s+)?dock\b/, "hide the dock"],
  ],
  delete_message: [
    [/\bxabar\w*\s*(?:ni)?\s*(?:o'chir|olib\s+tashla|yo'q\s+qil)/, "xabarni o'chir"],
    [/\b(?:yozgan|yuborgan)\s+xabar\w*\s*(?:ni)?\s*(?:o'chir|qaytarib\s+ol)/, "yuborgan xabarimni o'chir"],
    [/\bdelete\s+(?:this\s+|that\s+)?message\b/, "delete this message"],
  ],
  mail_junk: [
    [/\b(?:spam|xlam|keraksiz\s+xat)\w*\s*(?:ni)?\s*(?:tozala|o'chir|tashla|belgila)/, "spamni tozala"],
    [/\bxat\w*\s*(?:ni)?\s*(?:arxivla|arxivga|spamga|keraksizga)\s*(?:tashla|sol|ko'chir)?/, "xatni arxivla"],
    [/\b(?:archive|junk|spam)\s+(?:this\s+)?(?:email|mail|message)\b/, "archive this email"],
  ],
  mail_attach: [
    [/\bxat\w*\s*(?:ga)?\s*(?:fayl|rasm|hujjat|pdf|video)\w*\s*(?:ni)?\s*(?:qo'sh|ilov|biriktir)\w*/, "xatga fayl qo'shib yubor"],
    [/\b(?:fayl|hujjat|rasm)\w*\s*(?:ni)?\s*(?:pochta|email|xat)\w*\s*(?:ga|bilan)\s*(?:yubor|jo'nat)/, "faylni pochta bilan yubor"],
    [/\battach\s+(?:this\s+)?(?:file|document)\b/, "attach this file"],
  ],
  meeting_link: [
    [/\b(?:uchrashuv|yig'ilish|miting|zoom|meet)\w*\s*(?:ning)?\s*(?:havola|link|ssilka)\w*\s*(?:ni)?\s*(?:yubor|ber|top|ayt|nusxala)/, "uchrashuv havolasini yubor"],
    [/\b(?:zoom|meet|teams)\w*\s*(?:ga)?\s*(?:ulan|kir|qo'shil)/, "zoomga ulan"],
    [/\b(?:send|share)\s+(?:the\s+)?meeting\s+link\b/, "send the meeting link"],
  ],
  tg_channel: [
    [/\b(?:telegram|tg)\w*\s*(?:da)?\s*(?:kanal|guruh|grupp)\w*\s*(?:ni)?\s*(?:och|yarat|tuz|qil)/, "telegramda kanal ochib ber"],
    [/\byangi\s+(?:kanal|guruh)\w*\s*(?:ni)?\s*(?:yarat|och)/, "yangi kanal yarat"],
    [/\bcreate\s+(?:a\s+)?(?:telegram\s+)?(?:channel|group)\b/, "create a telegram channel"],
  ],
  bookmark_page: [
    [/\b(?:zakladka|xatcho'p|bookmark|saralangan)\w*\s*(?:ga)?\s*(?:qo'sh|sol|saqla|qo'y)/, "zakladkaga qo'sh"],
    [/\b(?:bu|shu)\s+sahifa\w*\s*(?:ni)?\s*(?:saqlab\s+qo'y|belgilab\s+qo'y|eslab\s+qol)/, "bu sahifani saqlab qo'y"],
    [/\bbookmark\s+(?:this\s+)?page\b/, "bookmark this page"],
  ],
  clear_history: [
    [/\b(?:tarix|istoriya|history)\w*\s*(?:ni)?\s*(?:tozala|o'chir|poklab|bo'shat)/, "tarixni tozala"],
    [/\bbrauzer\w*\s*(?:ni)?\s*(?:tozala|poklab|tarixsiz)/, "brauzerni tozala"],
    [/\bclear\s+(?:my\s+)?(?:browsing\s+)?history\b/, "clear browsing history"],
  ],
  incognito: [
    [/\bkuzatuvsiz\s+\w*\s*och\w*/, "youtubeda kuzatuvsiz video och"],
    [/\b(?:inkognito|yashirin|maxfiy|private)\s*(?:oyna|rejim|varaq)\w*\s*(?:ni)?\s*(?:och|boshla|yoq)/, "inkognito oynasi och"],
    [/\bincognito\b|\bprivate\s+window\b/, "incognito window"],
    [/\b(?:iz\s*qoldirmay|tarixsiz|yashirincha)\s*(?:ochib|och|kir)\w*/, "iz qoldirmay och"],
  ],
  downloads_list: [
    [/\byuklab\s+ol\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:ko'rsat|och|ro'yxat|qara)/, "yuklab olishlarni ko'rsat"],
    [/\b(?:nima|nimalar)\s+yuklan\w*\s*(?:di|yapti)\b/, "nima yuklanyapti"],
    [/\bshow\s+(?:my\s+)?downloads?\b/, "show downloads"],
  ],
  zoom_page: [
    [/\bsahifa\w*\s*(?:ni)?\s*(?:katta|kichik)\w*\s*(?:lashtir|roq\s+qil|qil)/, "sahifani kattalashtir"],
    [/\b(?:matn|harf|yozuv)\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:katta|kichik)\w*\s*(?:lashtir|roq\s+qil)\b[^.!?]{0,20}(?:sahifa|brauzer|saytda)?/, "sahifadagi harflarni kattalashtir"],
    [/\bzoom\s+(?:in|out)\s+(?:the\s+)?page\b/, "zoom in the page"],
  ],
  save_page_pdf: [
    [/\bsahifa\w*\s*(?:ni)?\s*pdf\w*\s*(?:ga|qilib)?\s*(?:saqla|aylantir|chiqar)/, "sahifani pdf qilib saqla"],
    [/\b(?:bu|shu)\s+(?:sahifa|varaq|sayt)\w*\s*(?:ni)?\s*(?:chop\s+et|print|bosib\s+chiqar)/, "bu sahifani chop et"],
    [/\bsave\s+(?:this\s+)?page\s+as\s+pdf\b/, "save page as pdf"],
  ],
  video_download: [
    [/\b(?:bu|shu)?\s*(?:video|klip|rolik|musiqa|qo'shiq)\w*\s*(?:ni)?\s*(?:yuklab\s+ol|yukla|tushir|saqla)/, "shu videoni yuklab ol"],
    [/\b(?:youtube|instagram|tiktok)\w*\s*(?:dan)?\s*(?:video|rasm|audio)\w*\s*(?:ni)?\s*(?:yuklab\s+ol|tushir)/, "youtubedan video yuklab ol"],
    [/\bdownload\s+(?:this\s+)?(?:video|file|song)\b/, "download this video"],
  ],
  browser_profile: [
    [/\b(?:ikkinchi|boshqa|yangi)\s+(?:profil|akkaunt|hisob)\w*\s*(?:ga)?\s*(?:o't|kir|almash|ochib)/, "ikkinchi profilga o't"],
    [/\bprofil\w*\s*(?:ni)?\s*(?:almash|o'zgartir|tanla)/, "profilni almashtir"],
    [/\bswitch\s+(?:chrome\s+)?profiles?\b/, "switch chrome profile"],
  ],
  shorten_text: [
    [/\bmatn\w*\s*(?:ni)?\s*(?:qisqartir|qisqa\s+qil|ixchamlash|xulosala)/, "matnni qisqartir"],
    [/\b(?:qisqacha|xulosa|asosiy\s+fikr)\w*\s*(?:ni)?\s*(?:ayt|yoz|ber|chiqar)\b[^.!?]{0,25}(?:matn|maqola|xat|hujjat)?/, "qisqacha xulosasini yoz"],
    [/\b(?:summari[sz]e|shorten)\s+(?:this\s+)?text\b/, "summarize this text"],
    [/^\s*qisqartir\w*(?:\s+(?:ber|qo'y))?\s*$|\bqisqartirib\s+ber\b/, "qisqartirib ber"],
  ],
  fix_spelling: [
    [/\b(?:xato|imlo|harf)\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:to'g'rila|tuzat|tekshir)/, "xato harflarni to'g'rila"],
    [/\bmatn\w*\s*(?:dagi)?\s*(?:xato|imlo)\w*\s*(?:ni)?\s*(?:tuzat|to'g'rila)/, "matndagi xatolarni tuzat"],
    [/\b(?:fix|check)\s+(?:the\s+)?(?:spelling|grammar)\b/, "fix the spelling"],
    [/\b(?:gap|matn|so'z|xat)\w*\s*(?:ni)?\s*(?:to'g'ri\s+)?yozilgan\w*\s*(?:ni)?\s*tekshir|\bimlo\w*\s*(?:ni)?\s*tekshir/, "shu gapni to'g'ri yozilganini tekshir"],
  ],
  text_to_speech: [
    [/\bmatn\w*\s*(?:ni)?\s*(?:ovoz|audio)\w*\s*(?:ga)?\s*(?:aylantir|o'tkaz|qil|yoz)/, "shu matnni ovozga aylantir"],
    [/\b(?:o'qib\s+ber|ovoz\s+chiqarib\s+o'qi|ovozli\s+qil)\b/, "ovoz chiqarib o'qib ber"],
    [/\btext\s*(?:-|\s)?to\s*(?:-|\s)?speech\b|\bread\s+(?:this\s+)?(?:out\s+)?loud\b/, "read this out loud"],
  ],
  ocr_file: [
    [/\b(?:rasm|skrinshot|surat|foto|pdf|skaner)\w*\s*(?:ni|dagi)?\s*(?:matn|yozuv|so'z)\w*\s*(?:ga|ni)?\s*(?:aylantir|o'tkaz|o'qi|chiqar|ko'chir)/, "rasmni matnga aylantir"],
    [/\b(?:rasm|surat|skrinshot)\w*\s*(?:dagi)?\s*(?:yozuv|matn|raqam)\w*\s*(?:ni)?\s*(?:o'qi|ayt|ko'chir)/, "rasmdagi yozuvni o'qi"],
    [/\bocr\b|\bextract\s+text\s+from\s+(?:the\s+)?(?:image|photo|pdf)\b/, "extract text from image"],
  ],
  pdf_convert: [
    [/\bpdf\w*\s*(?:ni)?\s*(?:word|vord|docx|matn|txt)\w*\s*(?:ga)?\s*(?:aylantir|o'tkaz|o'gir|qil)/, "pdfni wordga aylantir"],
    [/\b(?:word|docx|matn)\w*\s*(?:ni)?\s*pdf\w*\s*(?:ga)?\s*(?:aylantir|o'tkaz|qil)/, "wordni pdfga aylantir"],
    [/\bconvert\s+(?:this\s+)?pdf\s+to\s+word\b/, "convert pdf to word"],
  ],
  sign_pdf: [
    [/\bimzo\s+joyi\s+qoldir\w*/, "hujjatning oxiriga imzo joyi qoldir"],
    [/\b(?:imzo|podpis)\w*\s*(?:ni)?\s*(?:qo'y|chiz|sol|qo'sh)\b[^.!?]{0,20}(?:pdf|hujjat|shartnoma)?|\bpdf\w*\s*(?:ga)?\s*imzo/, "imzo qo'y pdfga"],
    [/\bsign\s+(?:this\s+)?(?:pdf|document)\b/, "sign this pdf"],
    [/\b(?:shartnoma|hujjat|ariza)\w*\s*(?:ga)?\s*imzo\w*/, "shartnomaga imzo"],
  ],
  change_case: [
    [/\bmatn\w*\s*(?:ni)?\s*(?:katta|kichik|bosh)\s*harf\w*\s*(?:ga)?\s*(?:o'tkaz|aylantir|qil)/, "matnni katta harfga o'tkaz"],
    [/\b(?:hammasini|barchasini)\s+(?:katta|kichik)\s+harf\w*/, "hammasini katta harf qil"],
    [/\b(?:uppercase|lowercase)\b/, "make it uppercase"],
  ],
  qr_code: [
    [/\bqr\s*(?:kod|code)\w*\s*(?:ni)?\s*(?:yasa|yarat|qil|chiqar|ber)/, "qr kod yasab ber"],
    [/\b(?:havola|link|matn)\w*\s*(?:ni)?\s*qr\w*/, "havolani qr kod qil"],
    [/\bqr\s*(?:code|kod)\w*\s*(?:generat|yarat)\w*|\bmake\s+(?:a\s+)?qr\s*code\b/, "make a qr code"],
  ],
  gen_password: [
    [/\b(?:parol|parolь|password)\w*\s*(?:ni)?\s*(?:o'ylab\s+ber|o'ylab\s+top|yarat|yasa|tanlab\s+ber|generatsiya)/, "parol o'ylab ber"],
    [/\b(?:kuchli|murakkab|xavfsiz)\s+parol\w*/, "kuchli parol kerak"],
    [/\bgenerate\s+(?:a\s+)?password\b/, "generate a password"],
  ],
  teach_me: [
    [/\b(?:buni|shuni|qanday|qanaqa)\s*(?:qilishni|qilsam|bajarishni)?\s*(?:o'rgat|o'rgatib\s+ber|ko'rsatib\s+ber|tushuntir)/, "buni qanday qilishni o'rgat"],
    [/\bqanday\s+qilib\b[^.!?]{0,40}\?*$/, "qanday qilib eksport qilinadi"],
    [/\b(?:teach|show)\s+me\s+how\b|\bhow\s+do\s+i\b/, "show me how"],
    [/\b(?:buni|shuni|o'shani)\s+qanday\s+qilgan\w*\s*(?:ni)?\s*(?:ko'rsat|ayt|tushuntir)/, "buni qanday qilganingni ko'rsat"],
  ],
  last_action: [
    [/\b(?:oxirgi|eng\s+oxirgi|so'nggi)\s*(?:marta)?\s*nima\s*(?:ish)?\s*(?:qildim|qilding|bajardik|qilgandim)/, "oxirgi nima qildim"],
    [/\b(?:bugun|kecha)\s+nima\w*\s*(?:ish)?\s*qildi(?:m|k|ng)\b/, "bugun nima qildim"],
    [/\bwhat\s+did\s+(?:i|we)\s+do\s+last\b/, "what did i do last"],
    [/\boxirgi\s+(?:qilgan|bajargan)\s+ish\w*\s*(?:ni)?\s*(?:ayt|ko'rsat|hisobot)/, "oxirgi qilgan ishingni ayt"],
  ],
  why_failed: [
    [/\bnega\s+(?:bajarilmadi|ishlamadi|bo'lmadi|qilinmadi|chiqmadi)/, "nega bajarilmadi"],
    [/\b(?:xato|muammo|sabab)\w*\s*(?:i)?\s*(?:nima|nimada|qayerda)\b/, "xato nimada"],
    [/\bwhy\s+(?:did\s+it|didn'?t\s+it)\s+(?:fail|work)\b/, "why did it fail"],
    [/\bnega\s+(?:bajarmadi|qilmadi|ishlatmadi|yubormadi|ochmadi|topmadi)\w*/, "nega bajarmadingiz"],
  ],
  show_log: [
    [/\b(?:jurnal|log|loglar|qayd)\w*\s*(?:ni)?\s*(?:ko'rsat|och|ber|qara)/, "jurnalni ko'rsat"],
    [/\bnima\s+bo'lganini\s+(?:yozib\s+)?(?:ko'rsat|qara)|\bjurnalda\s+nima\s+bor/, "jurnalda nima bor"],
    [/\bshow\s+(?:the\s+)?logs?\b/, "show the log"],
  ],
  change_voice: [
    [/\bovoz(?:ing|ingiz)\w*\s*(?:ni)?\s*(?:o'zgartir|almash|boshqa\s+qil|ayol|erkak)/, "ovozingni o'zgartir"],
    [/\b(?:boshqa|ayol|erkak)\s+ovoz\w*\s*(?:da|bilan)?\s*(?:gapir|o'qi)/, "ayol ovozda gapir"],
    [/\bchange\s+your\s+voice\b/, "change your voice"],
  ],
  speak_rate: [
    [/^\s*(?:sekinroq|astaroq|tezroq)\s*(?:gapir|ayt|o'qi)?\s*$/, "sekinroq gapir"],
    [/\b(?:sekinroq|astaroq|tezroq)\s+(?:gapir|ayt|o'qi|so'zla)/, "tezroq gapir"],
    [/\b(?:speak|talk)\s+(?:slower|faster)\b/, "speak slower"],
  ],
  speak_language: [
    [/\b(?:ingliz|rus|o'zbek|turk)\s*(?:cha|\s*tilida|\s*tilda)\s*(?:gapir|yoz|javob\s+ber|ayt)/, "ingliz tilida gapir"],
    [/\bspeak\s+(?:in\s+)?(?:english|russian|uzbek)\b/, "speak in english"],
    [/\b(?:o'zbekcha|inglizcha|ruscha|turkcha)\s+(?:gapir|javob|yoz)\w*/, "o'zbekcha gapir"],
  ],
  find_bug: [
    [/\b(?:kod|dastur|skript|loyiha)\w*\s*(?:im|imda|da)?\s*(?:gi)?\s*(?:xato|bag|bug|muammo)\w*\s*(?:ni)?\s*(?:top|tuzat|qidir|ko'r)/, "kodimdagi xatoni top"],
    [/\b(?:xato|bag|bug)\w*\s*(?:ni)?\s*(?:top|tuzat)\b[^.!?]{0,20}(?:kod|loyiha|fayl)/, "bugni top loyihada"],
    [/\bfind\s+(?:the\s+)?bug\b|\bdebug\s+(?:my\s+)?code\b/, "find the bug"],
  ],
  port_kill: [
    [/\bportdagi\s+serverni\s+to'xtat\w*/, "uch ming portdagi serverni to'xtat"],
    [/\bport\w*\s*(?:ni)?\s*(?:band\s+qilgan|egallagan|ushlab\s+turgan)\s*(?:jarayon|protsess|dastur)\w*\s*(?:ni)?\s*(?:o'chir|yop|to'xtat|top)?/, "portni band qilgan jarayonni o'chir"],
    [/\b\d{2,5}\s*(?:-?(?:chi|inchi))?\s*port\w*\b[^.!?]{0,25}(?:band|o'chir|bo'shat|yop)|\bport\s*\d{2,5}\b[^.!?]{0,25}(?:band|o'chir|bo'shat|yop)/, "3000 port band uni bo'shat"],
    [/\bkill\s+(?:the\s+)?(?:process\s+)?on\s+port\s*\d+\b/, "kill process on port 3000"],
  ],
  send_front: [
    [/^\s*(?:yubor|jo'nat|yuboring|jo'nating|send)\s*(?:gin|chi)?\s*$/, "yubor"],
    [/^\s*(?:enter|kiritish)\s+bos\w*\s*$/, "enter bos"],
    [/^\s*(?:jo'natib|yuborib)\s+(?:yubor|qo'y|tashla)\s*$/, "yuborib qo'y"],
  ],
  save_front: [
    [/^\s*(?:saqla|saqlab\s+qo'y|saqlang|save)\s*(?:gin|chi)?\s*$/, "saqla"],
    [/\b(?:hujjat|fayl|ish)\w*\s*(?:ni)?\s*saqla\w*\s*$/, "hujjatni saqla"],
    [/^\s*(?:saqlab|yozib)\s+qo'y(?:gin|ing)?\s*$/, "saqlab qo'y"],
  ],
  open_what: [
    [/^\s*(?:och|ochgin|oching|ochib\s+ber)\s*$/, "och"],
    [/^\s*(?:kir|kirgin|kiring)\s*$/, "kir"],
    [/^\s*(?:ochib|ochib\s+yubor|ochib\s+qo'y)\s*$/, "ochib qo'y"],
  ],

  move_event: [
    [/\byig'ilishni\s+(\S+\s+)?keyinga\s+sur\w*/, "ertalabki yig'ilishni tushdan keyinga sur"],
    [/\b(?:yig'ilish|uchrashuv|tadbir|miting|qo'ng'iroq)\w*\s*(?:ni)?\s*(?:yarim\s+soat|bir\s+soat|\d+\s*(?:daqiqa|minut|soat))?\w*\s*(?:ga|ke[ck]in)?\s*(?:sur|ko'chir|o'tkaz|kechiktir)/, "yig'ilishni yarim soatga sur"],
    [/\b(?:tadbir|uchrashuv|yig'ilish)\w*\s*(?:ni)?\s*(?:bekor\s+qil|o'chir|olib\s+tashla)/, "uchrashuvni bekor qil"],
    [/\b(?:move|reschedule)\s+(?:the\s+)?meeting\b/, "reschedule the meeting"],
  ],
  morning_brief: [
    [/\bertalab\s+(?:menga\s+)?kun\s+rejasini\s+ayt\w*/, "ertalab menga kun rejasini ayt"],
    [/^\s*uyg'ondim\s*$/, "uyg'ondim"],
    [/\b(?:ertalab|ertalabki|bugungi|kunlik)\s*(?:ki)?\s*(?:reja|rejam|kun|xulosa|brifing)\w*\s*(?:ni)?\s*(?:ayt|aytib\s+ber|ko'rsat|o'qi)/, "ertalabki rejamni aytib ber"],
    [/\bbugun\s+nima\s+(?:qilishim|ishlarim|rejam)\w*/, "bugun nima qilishim kerak"],
    [/\b(?:morning|daily)\s+(?:brief|summary|plan)\b/, "morning brief"],
  ],
  memory_use: [
    [/\b(?:xotira|ram|operativ)\w*\s*(?:dan)?\s*(?:qancha|necha|qanchasi)\s*(?:ishlatil|band|bo'sh|qoldi)\w*|\bxotira\s+qancha/, "xotira qancha ishlatilyapti"],
    [/\bram\s*(?:ni)?\s*(?:ko'rsat|ayt|tekshir)|\bxotira\w*\s*(?:ni)?\s*(?:tekshir|ko'rsat)/, "xotirani tekshir"],
    [/\b(?:memory|ram)\s+usage\b/, "memory usage"],
  ],
  toggle_airdrop: [
    [/\bairdrop\w*\s*(?:ni)?\s*(?:yoq|och|yop|o'chir|ishga\s+tushir)/, "airdrop ni yoq"],
    [/\berdrop\w*|\bayrdrop\w*/, "ayrdropni yoq"],
    [/\bturn\s+(?:on|off)\s+airdrop\b/, "turn on airdrop"],
  ],
  low_power: [
    [/\b(?:quvvat|energiya|batareya)\s*(?:ni)?\s*tejash?\w*\s*(?:rejim)?\w*\s*(?:ni)?\s*(?:yoq|o'chir|och|qo'y)/, "quvvat tejash rejimini yoq"],
    [/\blow\s*power\s*mode\b/, "low power mode"],
    [/\bbatareya\w*\s+(?:uzoqroq|ko'proq)\s+(?:cho'zilsin|ishlasin|tursin)/, "batareya uzoqroq cho'zilsin"],
  ],
  clock_fix: [
    [/\b(?:soat|vaqt|sana)\w*\s*(?:ni)?\s*(?:to'g'rila|tuzat|sozla|o'zgartir|qo'y)(?!.*taymer)/, "soatni to'g'rila"],
    [/\b(?:vaqt\s+mintaqasi|time\s*zone)\w*/, "vaqt mintaqasini o'zgartir"],
    [/\b(?:fix|set)\s+the\s+(?:clock|time|date)\b/, "set the clock"],
  ],
  eject_disk: [
    [/\b(?:usb|tashqi|fleshka|flash|disk|xotira\s+kartasi|sd)\w*\s*(?:disk)?\w*\s*(?:ni)?\s*(?:chiqar|uzib\s+ol|xavfsiz\s+chiqar|ajrat|olib\s+tashla)/, "usb diskni chiqar"],
    [/\bfleshka\w*\s*(?:ni)?\s*(?:chiqar|olsam\s+bo'ladimi)/, "fleshkani chiqar"],
    [/\beject\s+(?:the\s+)?(?:disk|drive|usb)\b/, "eject the disk"],
  ],
  window_half: [
    [/\boyna\w*\s*(?:ni)?\s*(?:yarmiga|yarim|chap\s+yarmiga|o'ng\s+yarmiga|yonma-?yon)\s*(?:qo'y|joyla|sur)?/, "oynani yarmiga qo'y"],
    [/\b(?:chap|o'ng)\s+(?:tomon|yarmi)\w*\s*(?:ga)?\s*(?:qo'y|joyla|sur)\b[^.!?]{0,15}oyna?/, "chap tomonga qo'y oynani"],
    [/\bsnap\s+(?:the\s+)?window\s+(?:left|right)\b/, "snap window left"],
  ],
  focus_tab: [
    [/\b(?:varaq|varag'|tab|sahifa)\w*\s*(?:iga|ga|ni)?\s*(?:o't|o'tib|kir|ko'rsat|oldinga\s+chiqar|fokusla)\w*/, "youtube varag'iga o't"],
    [/\b(?:ochiq)?\s*(?:varaq|tab)\w*\s*(?:dan)?\s*(?:youtube|gmail|instagram|telegram)\w*\s*(?:ni)?\s*(?:top|ko'rsat|o't)/, "ochiq varaqlardan gmailni top"],
    [/\bswitch\s+to\s+(?:the\s+)?tab\b/, "switch to the tab"],
  ],
  click_button: [
    [/\byopish\s+belgisini\s+bos\w*/, "yopish belgisini bos"],
    [/\b(?:tugma|knopka|button|havola|link)\w*\s*(?:ni)?\s*(?:bos|bosib\s+yubor|chert|tanla)/, "yuborish tugmasini bos"],
    [/\b(?:yubor|saqla|kirish|davom|ok|bekor)\w*\s+(?:degan\s+)?tugma\w*\s*(?:ni)?\s*(?:bos|chert)/, "saqlash tugmasini bos"],
    [/\bclick\s+(?:the\s+)?(?:button|link)\b/, "click the button"],
  ],
  fill_field: [
    [/\b(?:maydon|qator|katak|input|forma)\w*\s*(?:iga|ga)?\s*[^.!?]{0,30}\byoz\w*|\b(?:qidiruv|izlash)\s+maydon\w*\s*(?:iga|ga)/, "qidiruv maydoniga toshkent yoz"],
    [/\b(?:login|parol|email|ism)\w*\s*(?:ni)?\s*(?:maydon|katak)\w*\s*(?:ga)?\s*(?:yoz|kirit|to'ldir)/, "loginni maydonga yoz"],
    [/\b(?:fill|type)\s+(?:in\s+)?the\s+(?:field|form|search\s+box)\b/, "fill in the search box"],
  ],
  browser_status: [
    [/\bbrauzer\w*\s*(?:ning)?\s*(?:holati|ahvoli|ishlayaptimi)\w*\s*(?:ni)?\s*(?:tekshir|ayt|ko'rsat|qara)?/, "brauzer holatini tekshir"],
    [/\bqaysi\s+brauzer\w*\s*(?:ochiq|ishlayapti|bor)/, "qaysi brauzer ochiq"],
    [/\bbrowser\s+status\b/, "browser status"],
  ],
  premiere_clips: [
    [/\bklip\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:sanab\s+ber|sana|ro'yxat|ko'rsat|ayt|nechta)/, "kliplarni sanab ber"],
    [/\b(?:timeline|ketma-?ketlik)\w*\s*(?:da)?\s*(?:nechta|qancha)\s*klip/, "timelineda nechta klip bor"],
    [/\blist\s+(?:the\s+)?clips?\b/, "list the clips"],
  ],
  premiere_inspect: [
    [/\b(?:loyiha|proyekt|montaj)\w*\s*(?:ni)?\s*(?:tekshirib\s+ber|tekshir|ko'rib\s+ber|tahlil\s+qil|holatini\s+ayt)/, "loyihani tekshirib ber"],
    [/\b(?:ketma-?ketlik|sequence)\w*\s*(?:ning)?\s*(?:ma'lumot|xususiyat|holat)\w*/, "ketma-ketlik ma'lumotlarini ayt"],
    [/\binspect\s+(?:the\s+)?(?:project|sequence)\b/, "inspect the project"],
  ],
  adobe_status: [
    [/\b(?:ko'prik|bridge|panel)\w*\s*(?:i)?\s*(?:ishlayaptimi|ulanganmi|holati|tirikmi)\w*\s*(?:ni)?\s*(?:tekshir|ayt|qara)?/, "ko'prik ishlayaptimi tekshir"],
    [/\bpremier\w*\s*(?:bilan)?\s*(?:aloqa|ulanish)\w*\s*(?:ni)?\s*(?:tekshir|bormi)/, "premiere bilan aloqani tekshir"],
    [/\bbridge\s+status\b/, "bridge status"],
  ],
  mail_find: [
    [/\bchekini\s+top\w*\s+pochta\w*/, "obuna chekini top pochtamdan"],
    [/\bpochta\w*\s*(?:dan|da)\s*[^.!?]{0,30}\s*(?:qidir|top|izla)/, "pochtadan hisobotni qidir"],
    [/\b(?:xat|maktub|email)\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:qidir|izla|top)\b/, "xatlarni qidir"],
    [/\bsearch\s+(?:my\s+)?(?:mail|email|inbox)\b/, "search my email"],
  ],
  find_on_screen: [
    [/\b(?:tugma|yozuv|matn|element|belgi)\w*\s*(?:ni)?\s*(?:top|izla|qidir)\w*\s*(?:ekran|oyna)\w*|\b(?:tugma|yozuv|matn|element)\w*\s*(?:ni)?\s*(?:ekran|oyna)\w*\s*(?:da|dan)\s*(?:top|izla|qidir)/, "tugmani top ekranda"],
    [/\bqayerda\s+(?:ekan|turibdi)\b[^.!?]{0,20}ekran|\bekranda\s+qayerda/, "ekranda qayerda turibdi"],
    [/\bfind\s+(?:it\s+)?on\s+(?:the\s+)?screen\b/, "find it on the screen"],
  ],
  menu_read: [
    [/\bmenyu\w*\s*(?:ni)?\s*(?:ko'rsat|o'qi|ayt|ro'yxat|qara)(?!.*bos)/, "menyuni ko'rsat"],
    [/\b(?:fayl|tahrir|ko'rinish|oyna)\s+menyu\w*\s*(?:da)\s*(?:nima|nimalar)\s*bor/, "fayl menyusida nima bor"],
    [/\bshow\s+(?:the\s+)?menu\b|\blist\s+menu\s+items?\b/, "show the menu"],
  ],
  menu_press: [
    [/\b(?:fayl|tahrir|ko'rinish|oyna|yordam|file|edit|view)\s*(?:menyu|menu)\w*\s*(?:si|ni|dan)?\s*(?:ni)?\s*(?:bos|tanla|och|chert)/, "fayl menyusini bos"],
    [/\bmenyu\w*\s*(?:dan)\s*[^.!?]{0,25}\s*(?:tanla|bos)/, "menyudan eksportni tanla"],
    [/\bclick\s+(?:the\s+)?(?:file|edit|view)\s+menu\b/, "click the file menu"],
  ],
  drag_item: [
    [/\b(?:fayl|klip|rasm|video|element|oyna)\w*\s*(?:ni)?\s*[^.!?]{0,25}\s*(?:ga)\s*(?:tort|sudra|ol\s+kel|tashla)/, "shu faylni timelinega tort"],
    [/\b(?:slider|polzunok|regulyator|tugmacha)\w*\s*(?:ni)?\s*(?:o'ngga|chapga|tepaga|pastga)\s*(?:sur|tort)/, "sliderni o'ngga sur"],
    [/\bdrag\s+(?:it|this|the\s+file)\b/, "drag the file"],
  ],
  queue_status: [
    [/\bjarayonni\s+ko'rsat\w*/, "jarayonni ko'rsat"],
    [/\bnavbat\w*\s*(?:da|ni)?\s*(?:nima|nimalar|nechta|qancha)\s*(?:bor|kutyapti|turibdi|ish)?/, "navbatda nima bor"],
    [/\b(?:nechta|qancha)\s+ish\s+(?:kutyapti|navbatda|qoldi)/, "nechta ish kutyapti"],
    [/\bwhat'?s?\s+in\s+(?:the\s+)?queue\b/, "what's in the queue"],
  ],
  hands_free: [
    [/\byo'lda\s+ketyapman\b/, "yo'lda ketyapman"],
    [/^\s*mashinadaman\s*$/, "mashinadaman"],
    [/\bekranga\s+qar(?:olmayman|ay\s+olmayman|amayman)\b/, "ekranga qarolmayman"],
    [/\bqo'lim\s+band\b/, "qo'lim band"],
    [/\bmashina\s+rejimi\b/, "mashina rejimi"],
    [/\byozma\s+o'qiyman\s+deb\s+o'ylama\b/, "yozma o'qiyman deb o'ylama ovozda ayt"],
    [/\b(?:mashina|qo'lsiz|haydash)\s*(?:dagi)?\s*rejim\w*\s*(?:ni)?\s*(?:yoq|o'chir|yok|och|qo'y)/, "mashina rejimini yoq"],
    [/\brejim\w*\s*(?:ni)?\s*(?:yoq|yok)\b(?!.*(?:qorong'i|tungi|parvoz|uyqu|jim))/, "rejimini yoq"],
    [/\bhands\s*free\s+mode\b/, "hands free mode"],
  ],
  // ================= 1.22.0 iboralari =================
  utility_bills: [
    [/\bkommunal\w*|\bto'lov\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:ko'rsat|ko'r|ayt|qara)/, "kommunal to'lovlarimni ko'rsat"],
    [/\b(?:svet|gaz|suv)\w*\s*(?:ning)?\s*(?:to'lov|hisob)\w*/, "svet to'lovini ko'rsat"],
    [/\bhisobim\w*\s*(?:ni)?\s*(?:to'la|ko'rsat)/, "hisobimni to'la"],
  ],
  order_list: [
    [/\b(?:buyurtma|zakaz)\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:ko'r|ko'rsat|qara|tekshir)/, "buyurtmalarimni ko'r"],
    [/\b(?:aliexpress|uzum|amazon)\w*\s*(?:da|dagi)?\s*(?:buyurtma|zakaz)\w*/, "aliexpressda buyurtmalarimni ko'r"],
    [/\bposilka\w*\s*(?:qayerda|qani)/, "posilka qayerda"],
  ],
  find_place: [
    [/\b(?:eng\s+)?yaqin\w*\s+(?:dorixona|apteka|bank|bankomat|kafe|restoran|do'kon|shifoxona|benzin)\w*/, "eng yaqin dorixonani top"],
    [/\b(?:mehmonxona|gostinitsa|otel)\w*\s*(?:ni)?\s*(?:qidir|top|ko'rsat)/, "mehmonxona qidir"],
    [/\batrofda\w*\s+(?:nima|qanday)\w*\s*(?:bor)?/, "atrofda nima bor"],
  ],
  route_time: [
    [/\bqancha\s+vaqtda\s+yetaman\b/, "aeroportgacha qancha vaqtda yetaman"],
    [/\byo'l\s+qancha\s+vaqt\s+oladi\b/, "yo'l qancha vaqt oladi"],
    [/\bnecha\s+daqiqada\s+boraman\b/, "necha daqiqada boraman u yerga"],
    [/\b(?:bu|shu)?\s*manzil\w*\s*(?:ga)?\s*(?:qanday|qanaqa)\s*(?:borish|boraman|yetib)/, "bu manzilga qanday borish kerak"],
    [/\byo'l\w*\s*(?:da)?\s*(?:qancha|necha)\s*(?:vaqt|daqiqa|soat)/, "yo'lda qancha vaqt ketadi"],
    [/\b(?:marshrut|yo'nalish)\w*\s*(?:ni)?\s*(?:ko'rsat|top|qur)/, "marshrutni ko'rsat"],
  ],
  ticket_price: [
    [/\b(?:aviabilet|bilet|chipta)\w*\s*(?:ning)?\s*(?:narx|qiymat)\w*/, "aviabilet narxini qara"],
    [/\b(?:samolyot|poyezd|avtobus)\w*\s*(?:ning)?\s*(?:chipta|bilet)\w*/, "samolyot chiptasini qara"],
    [/\bbilet\w*\s*(?:ni)?\s*(?:qidir|top)/, "bilet qidir"],
  ],
  rewrite_formal: [
    [/\brasmiy\s+uslubda\s+(?:qayta\s+)?yoz\w*/, "rasmiy uslubda qayta yoz"],
    [/\b(?:matn|gap|xat)\w*\s*(?:ni)?\s*(?:rasmiy|ishbilarmon|muloyim|do'stona|oddiy)\w*\s*(?:uslub\w*)?\s*(?:da)?\s*(?:qayta\s+)?(?:yoz|o'zgartir)/, "matnni rasmiy uslubda qayta yoz"],
    [/\b(?:rasmiy|muloyim)\w*\s*(?:qilib)?\s*(?:qayta\s+)?yoz/, "rasmiy qilib yoz"],
    [/\buslub\w*\s*(?:ni)?\s*(?:o'zgartir|almashtir)/, "uslubini o'zgartir"],
  ],
  make_title: [
    [/\bsarlavha\w*\s*(?:o'yla|top|yoz|ber|taklif)/, "sarlavha o'ylab ber"],
    [/\b(?:nom|zagolovok)\w*\s*(?:o'ylab\s+)?ber/, "nom o'ylab ber"],
    [/\bqanday\s+(?:nom|sarlavha)\w*\s*(?:qo'y|bo'lsin)/, "qanday sarlavha qo'yaylik"],
  ],
  reply_draft: [
    [/\b(?:bu|shu)?\s*xat\w*\s*(?:ning)?\s*javob\w*\s*(?:ni)?\s*(?:yoz|tayyorla|ber)/, "bu xatning javobini yozib ber"],
    [/\bjavob\w*\s*(?:ni)?\s*(?:yozib|tayyorlab)\s*(?:ber|qo'y)/, "javobini yozib ber"],
    [/\bpochta\w*\s*(?:ga)?\s*javob\w*\s*(?:yoz|ber)/, "pochtaga javob yoz"],
  ],
  keychain_pass: [
    [/\bparollarim\s+qayerda\s+saqlanadi\b/, "parollarim qayerda saqlanadi"],
    [/\bparol\w*\s*(?:ni)?\s*(?:keychain|kalit)\w*\s*(?:dan)?\s*(?:topib\s+)?(?:ber|ko'rsat|ayt)/, "parolimni keychaindan topib ber"],
    [/\bsaqlangan\w*\s+parol\w*/, "saqlangan parollarni ko'rsat"],
    [/\bparol\w*\s*(?:im)?\w*\s*(?:ni)?\s*(?:eslatib\s+)?(?:ber|ayt|ko'rsat)\b/, "parolimni ayt"],
  ],
  otp_code: [
    [/\b(?:sms|xabar)\w*\s*(?:dagi|da)?\s*(?:kod|parol)\w*\s*(?:ni)?\s*(?:o'qib\s+)?(?:ber|ayt)/, "sms dagi kodni o'qib ber"],
    [/\bikki\s+faktor\w*\s*(?:li)?\s*(?:kod|parol)\w*/, "ikki faktorli kodni ayt"],
    [/\b(?:tasdiqlash|verifikatsiya)\s*kod\w*/, "tasdiqlash kodini ayt"],
  ],
  security_look: [
    [/\bfilevault\w*|\bshifrlash\w*\s*(?:yoqilgan|yoqiq)/, "filevault yoqilganmi"],
    [/\bkim\w*\s*(?:mening)?\s*mac\w*\s*(?:im)?\w*\s*(?:ga)?\s*(?:kirgan|kirdi)/, "kim mening macimga kirgan"],
    [/\b(?:xavfsizlik|firewall|brandmauer|gatekeeper)\w*\s*(?:holat|sozlama)?\w*\s*(?:ni)?\s*(?:tekshir|ko'rsat|ayt)?/, "xavfsizlik holatini tekshir"],
  ],
  printer_list: [
    [/\bprinter\w*\s*(?:lar)?\w*\s*(?:ning)?\s*(?:ro'yxat|holat)\w*/, "printer ro'yxatini ko'rsat"],
    [/\bqaysi\s+printer\w*/, "qaysi printer bor"],
    [/\bchop\s*etish\w*\s*navbat\w*\s*(?:ni)?\s*(?:ko'rsat|ko'r|qara)/, "chop etish navbatini ko'rsat"],
  ],
  print_cancel: [
    [/\bchop\s*etish\w*\s*(?:navbat)?\w*\s*(?:ni)?\s*(?:tozala|bekor|to'xtat)/, "chop etish navbatini tozala"],
    [/\bprinter\w*\s*(?:ni)?\s*(?:to'xtat|bekor)/, "printerni to'xtat"],
    [/\bchop\s*etishni\s*(?:bekor|to'xtat)/, "chop etishni bekor qil"],
  ],
  scan_doc: [
    [/\bskaner\w*\s*(?:dan)?\s*(?:o'qib\s+)?(?:ol|ber|skanerla)/, "skanerdan o'qib ol"],
    [/\b(?:hujjat|qog'oz)\w*\s*(?:ni)?\s*skanerla/, "hujjatni skanerla"],
    [/\bskan\w*\s*(?:qil|ber)/, "skan qil"],
  ],
  device_battery: [
    [/\btelefon\w*\s+zaryadi\s+nechchi\w*/, "telefon zaryadi nechchida"],
    [/\b(?:quloqchin|airpod|naushnik)\w*\s*(?:ning)?\s*(?:zaryad|batareya|quvvat)\w*/, "quloqchin zaryadi qancha qoldi"],
    [/\b(?:sichqoncha|mishka|klaviatura|magic)\w*\s*(?:ning)?\s*(?:batareya|zaryad|quvvat)\w*/, "sichqonchaning batareyasini ayt"],
    [/\bbluetooth\w*\s*(?:qurilma)?\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:ko'rsat|ko'r|ayt)/, "bluetooth qurilmalarini ko'rsat"],
  ],
  phone_photo: [
    [/\b(?:iphone|telefon)\w*\s*(?:dan|dagi)\s*(?:rasm|surat|video|fayl)\w*\s*(?:ni)?\s*(?:ol|olib\s*ber|ko'chir)/, "iphonedan rasmni olib ber"],
    [/\btelefon\w*\s*(?:im)?\w*\s*(?:ni)?\s*ulab\s*(?:rasm|surat)/, "telefonimni ulab rasm ol"],
    [/\b(?:rasm|surat)\w*\s*(?:ni)?\s*telefon\w*\s*(?:dan)\s*(?:ol|ko'chir)/, "rasmni telefondan ol"],
  ],
  airdrop_send: [
    [/\bairdrop\w*\s*(?:bilan|orqali)?\s*(?:yubor|uzat|tashla)/, "airdrop bilan yubor"],
    [/\bairdrop\w*\s*(?:ni)?\s*(?:yoq|och|ishlat)/, "airdropni yoq"],
    [/\b(?:fayl|rasm)\w*\s*(?:ni)?\s*airdrop/, "faylni airdrop qil"],
  ],
  airplay_screen: [
    [/\bekran\w*\s*(?:ni)?\s*(?:televizor|tv|proyektor)\w*\s*(?:ga)?\s*(?:uzat|chiqar|ko'rsat|ulash)/, "ekranni televizorga uzat"],
    [/\bairplay\w*/, "airplayni yoq"],
    [/\bekran\w*\s*(?:ni)?\s*(?:ulash|dublikat|takrorla)\w*\s*(?:qil)?/, "ekranni ulashtir"],
  ],
  main_display: [
    [/\bikkinchi\w*\s*(?:monitor|ekran)\w*\s*(?:ni)?\s*asosiy\w*/, "ikkinchi monitorni asosiy qil"],
    [/\basosiy\w*\s*(?:monitor|ekran)\w*\s*(?:ni)?\s*(?:o'zgartir|almashtir|tanla)/, "asosiy ekranni o'zgartir"],
    [/\bmonitor\w*\s*(?:lar)?\w*\s*(?:ning)?\s*joylashuv\w*/, "monitorlar joylashuvini o'zgartir"],
  ],
  uninstall_app: [
    [/\b(?:bu|shu)?\s*dastur\w*\s*(?:ni)?\s*(?:butunlay|to'liq|umuman)?\s*(?:o'chir|olib\s*tashla|uninstall)/, "bu dasturni butunlay o'chir"],
    [/\b(?:dastur|programma|ilova)\w*\s*(?:ni)?\s*(?:o'chirib\s+)?tashla/, "dasturni o'chirib tashla"],
    [/\buninstall\w*/, "uninstall qil"],
  ],
  install_app: [
    [/\b(?:yangi)?\s*(?:dastur|programma|ilova)\w*\s*(?:ni)?\s*(?:o'rnat|yukla|install)\w*/, "yangi dastur o'rnatmoqchiman"],
    [/\bapp\s*store\w*\s*(?:ni)?\s*(?:och|kir)/, "app storeni och"],
    [/\bbrew\w*\s*(?:bilan)?\s*(?:o'rnat|install)/, "brew bilan o'rnat"],
  ],
  app_count: [
    [/\bnechta\w*\s*(?:dastur|programma|ilova)\w*\s*(?:o'rnatilgan|bor)/, "nechta dastur o'rnatilgan"],
    [/\b(?:eng\s+)?(?:ko'p|katta)\w*\s*joy\w*\s*(?:ni)?\s*(?:egallagan|olgan|yegan)\w*\s*(?:dastur|programma)\w*/, "eng ko'p joy egallagan dasturni ayt"],
    [/\bdastur\w*\s*(?:lar)?\w*\s*(?:ning)?\s*hajm\w*/, "dasturlar hajmini ko'rsat"],
  ],
  app_update_look: [
    [/\bdastur\w*\s*(?:ni|larni)?\s*yangila\w*\s*kerak\w*/, "dasturni yangilash kerakmi"],
    [/\byangilanish\w*\s*(?:bor)?\w*\s*(?:mi)?\b/, "yangilanish bormi"],
    [/\beski\w*\s*(?:versiya|dastur)\w*\s*(?:bor)?\w*(?:mi)?/, "eski versiya bormi"],
  ],
  unused_apps: [
    [/\bochilmagan\s+dasturlar\w*/, "bir yildan beri ochilmagan dasturlarni ayt"],
    [/\bishlat(?:ma|may)\w*\s*(?:digan)?\s*(?:dastur|programma|ilova)\w*/, "ishlatmaydigan dasturlarni top"],
    [/\bkeraksiz\w*\s*(?:dastur|programma)\w*/, "keraksiz dasturlarni top"],
    [/\bqaysi\s+dastur\w*\s*(?:ni)?\s*(?:o'chirsam|o'chirish)/, "qaysi dasturni o'chirsam bo'ladi"],
  ],
  dupe_files: [
    [/\bikki\s+nusxadagi\s+fayl\w*/, "ikki nusxadagi fayllarni ko'rsat o'chirmasdan"],
    [/\btakror\w*\s*(?:iy)?\s*(?:fayl|rasm|hujjat)\w*/, "takroriy fayllarni top"],
    [/\bbir\s+xil\s+(?:fayl|rasm|nusxa)\w*/, "bir xil fayllarni top"],
    [/\bdublikat\w*\s*(?:fayl)?\w*/, "dublikat fayllarni top"],
  ],
  old_files: [
    [/\b(?:bir\s+yil|oy|ko'p\s+vaqt)\w*\s*(?:dan)?\s*(?:beri)?\s*(?:tegmagan|ishlatmagan|ochmagan|foydalanmagan)\w*\s*(?:fayl)?\w*/, "bir yildan beri tegmagan fayllarni top"],
    [/\beski\w*\s*(?:fayl|hujjat|papka)\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:top|ko'rsat)/, "eski fayllarni top"],
    [/\bqachondan\s+beri\s+(?:tegilmagan|ochilmagan)/, "qachondan beri tegilmagan fayllar"],
  ],
  empty_dirs: [
    [/\bbo'sh\w*\s*papka\w*/, "bo'sh papkalarni o'chir"],
    [/\bichi\s*bo'sh\w*\s*(?:papka|jild)\w*/, "ichi bo'sh papkalarni top"],
    [/\bhech\s+narsa\s+yo'q\s+papka\w*/, "hech narsa yo'q papkalarni top"],
  ],
  junk_files: [
    [/\bds_?store\w*/, "ds_store fayllarini tozala"],
    [/\baxlat\w*\s*(?:fayl)?\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:tozala|o'chir|top)/, "axlat fayllarni tozala"],
    [/\bkeraksiz\s+(?:tizim\s+)?fayl\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:tozala|top)/, "keraksiz fayllarni tozala"],
  ],
  cache_size: [
    [/\beng\s+ko'p\s+kesh\b/, "qaysi dastur eng ko'p kesh yig'gan"],
    [/\bkesh\w*\s*(?:qancha|necha)\w*\s*joy\w*/, "kesh qancha joy olgan"],
    [/\bkesh\w*\s*(?:ning)?\s*hajm\w*/, "kesh hajmini ayt"],
    [/\bkesh\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:ko'rsat|ko'r|qara)/, "keshlarni ko'rsat"],
  ],
  audio_panel: [
    [/\bovoz\w*\s*(?:ni)?\s*mikser\w*\s*(?:da)?\s*(?:ko'rsat|ko'r|och)/, "ovozni mikserda ko'rsat"],
    [/\bovoz\w*\s*(?:ning)?\s*(?:panel|sozlama|bo'lim)\w*\s*(?:ni)?\s*och/, "ovoz panelini och"],
    [/\bmikser\w*\s*(?:ni)?\s*och/, "mikserni och"],
  ],
  next_event: [
    [/\beng\s+yaqin\s+tadbirim\s+qachon\b/, "eng yaqin tadbirim qachon va qayerda"],
    [/\byig'ilishim\s+nechada\b/, "yig'ilishim nechada"],
    [/\bqancha\s+vaqtim\s+qoldi\s+yig'ilishgacha\b/, "qancha vaqtim qoldi yig'ilishgacha"],
    [/\byig'ilish\s+qachon\b/, "yig'ilish qachon"],
    [/\bbugungi\s+birinchi\s+yig'ilish\b/, "bugungi birinchi yig'ilish qachon"],
    [/\bkeyingi\w*\s*(?:yig'ilish|uchrashuv|tadbir|meeting)\w*\s*(?:qachon|qanday|nima)?/, "keyingi yig'ilish qachon"],
    [/\b(?:yig'ilish|uchrashuv)\w*\s*(?:im)?\w*\s*(?:ga)?\s*(?:qancha|necha)\s*(?:vaqt|qoldi)/, "yig'ilishga qancha qoldi"],
    [/\bnavbatdagi\w*\s*tadbir\w*/, "navbatdagi tadbirni ayt"],
  ],
  month_events: [
    [/\bnechta\s+yig'ilish\w*\s+bo'lgan\b/, "bu oy nechta yig'ilishim bo'lgan"],
    [/\b(?:oy|hafta)\w*\s*(?:ning)?\s*oxirigacha\w*\s*(?:nima|qanday)?/, "oyning oxirigacha nima bor"],
    [/\b(?:bu|shu)\s*oy\w*\s*(?:da)?\s*(?:nima|qanday)\w*\s*(?:bor|rejalar)/, "bu oyda nima bor"],
    [/\b(?:haftalik|oylik)\w*\s*(?:jadval|reja)\w*\s*(?:im)?\w*\s*(?:ni)?\s*(?:ko'rsat|ayt)/, "haftalik jadvalimni ko'rsat"],
  ],
  birthdays: [
    [/\btug'ilgan\s*kun\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:ko'rsat|ayt|qara)/, "tug'ilgan kunlarni ko'rsat"],
    [/\bkim\w*\s*(?:ning)?\s*tug'ilgan\s*kun\w*/, "kimning tug'ilgan kuni bor"],
    [/\btug'ilgan\s*kun\w*\s*(?:qachon|yaqinmi)/, "tug'ilgan kun qachon"],
  ],
  invite_people: [
    [/\b(?:yig'ilish|uchrashuv|tadbir)\w*\s*(?:ga)?\s*(?:odam|ishtirokchi|kishi|hamkasb)\w*\s*(?:ni)?\s*(?:qo'sh|chaqir|taklif)/, "yig'ilishga odam qo'sh"],
    [/\btadbir\w*\s*(?:ga)?\s*(?:taklif|chaqiruv)\w*\s*(?:yubor|qo'sh)/, "tadbirga taklif yubor"],
    [/\bishtirokchi\w*\s*(?:lar)?\w*\s*(?:ni)?\s*qo'sh/, "ishtirokchilarni qo'sh"],
  ],
  add_meet_link: [
    [/\b(?:tadbir|yig'ilish)\w*\s*(?:ga)?\s*(?:zoom|meet|google\s*meet)\w*\s*(?:havola|link|ssilka)?\w*\s*(?:ni)?\s*qo'sh/, "tadbirga zoom havolasini qo'sh"],
    [/\b(?:zoom|meet)\w*\s*havola\w*\s*(?:ni)?\s*(?:qo'sh|yoz|ber)/, "zoom havolasini qo'sh"],
    [/\bkonferensiya\w*\s*havola\w*/, "konferensiya havolasini qo'sh"],
  ],
  mail_flag: [
    [/\b(?:muhim)?\s*xat\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:yulduzcha|flag|belgi)\w*\s*(?:bilan)?\s*(?:belgila|qo'y)/, "muhim xatlarni yulduzcha bilan belgila"],
    [/\bxat\w*\s*(?:ni)?\s*(?:belgilab\s+)?qo'y/, "xatni belgilab qo'y"],
    [/\bflag\w*\s*(?:qil|qo'y)/, "flag qo'y"],
  ],
  mail_all_reply: [
    [/\bhamma\w*\s*(?:ga)?\s*javob\w*\s*(?:yoz|ber|qaytar)/, "hammaga javob yoz"],
    [/\breply\s*all\w*/, "reply all qil"],
    [/\bbarcha\w*\s*(?:ga)?\s*javob\w*/, "barchaga javob yoz"],
  ],
  mail_later: [
    [/\bxat\w*\s*(?:ni)?\s*keyinroq\w*\s*(?:yubor|jo'nat)/, "xatni keyinroq yuborishga qo'y"],
    [/\bkeyinroq\w*\s*(?:yubor|jo'nat)\w*\s*(?:ga)?\s*qo'y/, "keyinroq yuborishga qo'y"],
    [/\b(?:ertalab|ertaga)\s*yubor\w*\s*(?:ga)?\s*(?:qo'y|rejalashtir)/, "ertaga yuborishga qo'y"],
  ],
  mail_attach_save: [
    [/\b(?:biriktirilgan|qo'shilgan|ilova)\w*\s*(?:fayl|hujjat)\w*\s*(?:ni)?\s*(?:saqla|ol|yukla)/, "biriktirilgan faylni saqlab ol"],
    [/\bxat\w*\s*(?:dagi)?\s*(?:fayl|hujjat)\w*\s*(?:ni)?\s*(?:saqla|yukla)/, "xatdagi faylni saqla"],
    [/\battachment\w*/, "attachmentni saqla"],
  ],
  unsubscribe: [
    [/\bobunalardan\s+chiqish\s+havolasi\w*\s+top\w*/, "obunalardan chiqish havolasini top"],
    [/\bobuna\w*\s*(?:ni)?\s*(?:bekor|to'xtat|o'chir)/, "obunani bekor qil"],
    [/\bunsubscribe\w*/, "unsubscribe qil"],
    [/\bbu\s+(?:xat|reklama)\w*\s*(?:lar)?\w*\s*kelmasin/, "bu xatlar kelmasin"],
  ],
  tab_group: [
    [/\bvaraq\w*\s*(?:lar)?\w*\s*(?:ni)?\s*guruh\w*/, "varaqlarni guruhla"],
    [/\btab\w*\s*(?:lar)?\w*\s*(?:ni)?\s*guruh\w*/, "tablarni guruhla"],
    [/\bguruh\w*\s*(?:ga)?\s*(?:varaq|tab)\w*/, "guruhga varaq qo'sh"],
  ],
  cookies_clear: [
    [/\bcookie\w*|\bkuki\w*/, "cookielarni o'chir"],
    [/\bbrauzer\w*\s*(?:ning)?\s*ma'lumot\w*\s*(?:lar)?\w*\s*(?:ni)?\s*tozala/, "brauzer ma'lumotlarini tozala"],
    [/\bsayt\w*\s*(?:lar)?\w*\s*(?:ning)?\s*ma'lumot\w*\s*(?:ni)?\s*o'chir/, "saytlar ma'lumotini o'chir"],
  ],
  ext_remove: [
    [/\bkengaytma\w*\s*(?:lar)?\w*/, "kengaytmani o'chir"],
    [/\bextension\w*/, "extensionni o'chir"],
    [/\bplagin\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:o'chir|ko'rsat)/, "plaginlarni ko'rsat"],
  ],
  image_save: [
    [/\b(?:shu|bu)\s*rasm\w*\s*(?:ni)?\s*(?:yuklab\s*ol|saqla|yukla)/, "shu rasmni yuklab ol"],
    [/\bsahifa\w*\s*(?:dagi)?\s*(?:rasm|surat)\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:ol|saqla|yukla)/, "sahifadagi rasmlarni saqla"],
    [/\brasm\w*\s*(?:ni)?\s*kompyuter\w*\s*(?:ga)?\s*(?:saqla|yukla)/, "rasmni kompyuterga saqla"],
  ],
  pass_save_off: [
    [/\bparol\w*\s*(?:ni)?\s*saqla\w*\s*(?:ni)?\s*so'ra?(?:ma|masin)/, "parolni saqlashni so'rmasin"],
    [/\bparol\w*\s*saqla\w*\s*(?:ni)?\s*o'chir/, "parol saqlashni o'chir"],
    [/\bparol\w*\s*taklif\w*\s*(?:qilma|qilmasin)/, "parol taklif qilmasin"],
  ],
  new_profile: [
    [/\b(?:yangi|boshqa)\w*\s*profil\w*\s*(?:bilan|da)?\s*(?:och|kir|ishga)/, "yangi profil bilan och"],
    [/\bprofil\w*\s*(?:ni)?\s*(?:almashtir|o'zgartir)/, "profilni almashtir"],
    [/\bikkinchi\w*\s*(?:chrome|brauzer)\w*\s*(?:profil)?\w*/, "ikkinchi chrome profilini och"],
  ],
  pin_tab: [
    [/\bsahifani\s+pin\s+qilib\s+qo'y\w*/, "bu sahifani pin qilib qo'y"],
    [/\bvaraq\w*\s*(?:ni)?\s*(?:qot|qadab|mahkamla|pin)\w*/, "varaqni qotib qo'y"],
    [/\btab\w*\s*(?:ni)?\s*pin\w*/, "tabni pin qil"],
    [/\bbu\s+varaq\w*\s*yopilmasin/, "bu varaq yopilmasin"],
  ],
  tabs_close_others: [
    [/\bboshqa\s+hammasini\s+yop\w*/, "bu varaqdan boshqa hammasini yop"],
    [/\b(?:barcha|hamma)\w*\s*varaq\w*\s*(?:lar)?\w*\s*(?:ni)?\s*yop\w*\s*(?:faqat)?\s*(?:shu|bu)?/, "barcha varaqlarni yop faqat shuni qoldir"],
    [/\bfaqat\s+(?:shu|bu)\s*varaq\w*\s*(?:ni)?\s*qoldir/, "faqat shu varaqni qoldir"],
    [/\bboshqa\w*\s*varaq\w*\s*(?:lar)?\w*\s*(?:ni)?\s*yop/, "boshqa varaqlarni yop"],
  ],
  copy_page_link: [
    [/\b(?:shu|bu)?\s*sahifa\w*\s*(?:ning)?\s*havola\w*\s*(?:si)?\w*\s*(?:ni)?\s*(?:nusxala|ko'chir|ol|ber)/, "shu sahifaning havolasini nusxala"],
    [/\blink\w*\s*(?:ni)?\s*(?:nusxala|ko'chir|ol)/, "linkni nusxala"],
    [/\bmanzil\w*\s*(?:ni)?\s*bufer\w*\s*(?:ga)?\s*(?:ol|qo'y)/, "manzilni buferga qo'y"],
  ],
  invert_colors: [
    [/\b(?:ekran|rang)\w*\s*(?:lar)?\w*\s*(?:ni)?\s*teskari\w*/, "ekran ranglarini teskari qil"],
    [/\binvert\w*/, "invert qil"],
    [/\bqora\s*(?:ustida)?\s*oq\w*\s*(?:qil)?/, "qora ustida oq qil"],
  ],
  cursor_bigger: [
    [/\bkursor\w*\s*(?:ni)?\s*(?:katta|kattalashtir|yirik)\w*/, "kursorni kattalashtir"],
    [/\bsichqoncha\w*\s*(?:ning)?\s*(?:belgisi|strelka)\w*\s*(?:ni)?\s*katta\w*/, "sichqoncha belgisini kattalashtir"],
    [/\bkursor\w*\s*(?:ni)?\s*ko'rinmayapti/, "kursorni ko'rinmayapti kattalashtir"],
  ],
  font_bigger: [
    [/\b(?:shrift|harf|yozuv)\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:katta|kattalashtir|yirik)\w*/, "shriftni kattalashtir"],
    [/\byozuv\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:mayda|kichik)\w*\s*(?:ko'rinyapti|o'qiyolmayman)/, "yozuvlar mayda ko'rinyapti"],
    [/\bmatn\w*\s*(?:ni)?\s*(?:kattaroq|yiriklashtir)/, "matnni kattaroq qil"],
  ],
  menubar_hide: [
    [/\bmenyu\w*\s*panel\w*\s*(?:ni)?\s*(?:yashir|olib\s*tashla|ko'rinmasin)/, "menyu panelini yashir"],
    [/\byuqoridagi\w*\s*panel\w*\s*(?:ni)?\s*yashir/, "yuqoridagi panelni yashir"],
    [/\bmenu\s*bar\w*\s*(?:ni)?\s*(?:yashir|hide)/, "menu barni yashir"],
  ],
  screensaver_on: [
    [/\bekran\w*\s*saqlovchi\w*/, "ekran saqlovchini yoq"],
    [/\bscreensaver\w*/, "screensaverni yoq"],
    [/\bzastavka\w*\s*(?:ni)?\s*(?:yoq|och)/, "zastavkani yoq"],
  ],
  wallpaper_set: [
    [/\bish\s*stol\w*\s*(?:ining)?\s*(?:rasm|fon|orqa\s*fon)\w*\s*(?:ni)?\s*(?:o'zgartir|qo'y|almashtir)/, "ish stoli rasmini o'zgartir"],
    [/\b(?:fon|oboy|wallpaper)\w*\s*(?:ni)?\s*(?:o'zgartir|qo'y|almashtir)/, "fonni o'zgartir"],
    [/\b(?:shu|bu)\s*rasm\w*\s*(?:ni)?\s*(?:ish\s*stol|fon)\w*\s*(?:ga)?\s*qo'y/, "shu rasmni fonga qo'y"],
  ],
  new_desktop: [
    [/\byangi\w*\s*ish\s*stol\w*\s*(?:ni)?\s*(?:yarat|qo'sh|och)/, "yangi ish stoli yarat"],
    [/\byangi\w*\s*(?:desktop|space)\w*/, "yangi desktop yarat"],
    [/\bqo'shimcha\w*\s*ish\s*stol\w*/, "qo'shimcha ish stoli qo'sh"],
  ],
  hide_others: [
    [/\bfaqat\s+(?:shu|bu)\s*dastur\w*\s*(?:ni)?\s*qoldir/, "faqat shu dasturni qoldir"],
    [/\b(?:boshqa|qolgan)\w*\s*(?:dastur|oyna)\w*\s*(?:lar)?\w*\s*(?:ni)?\s*yashir/, "boshqa dasturlarni yashir"],
    [/\bhamma\w*\s*oyna\w*\s*(?:ni)?\s*yashir/, "hamma oynani yashir"],
  ],
  space_switch: [
    [/\bish\s*stol\w*\s*(?:lar)?\w*\s*(?:i)?\s*(?:ning)?\s*(?:orasida|o'rtasida)\w*\s*(?:o't|almash)/, "ish stollari orasida o't"],
    [/\b(?:keyingi|oldingi)\w*\s*ish\s*stol\w*\s*(?:ga)?\s*(?:o't|sur)/, "keyingi ish stoliga o't"],
    [/\bboshqa\w*\s*ish\s*stol\w*\s*(?:ga)?\s*o't/, "boshqa ish stoliga o't"],
  ],
  stage_manager: [
    [/\bstage\s*manager\w*/, "stage managerni yoq"],
    [/\boyna\w*\s*(?:lar)?\w*\s*(?:ni)?\s*(?:stage|sahna)\w*/, "oynalarni stage qil"],
    [/\bstage\w*\s*(?:ni)?\s*(?:yoq|o'chir)/, "stageni yoq"],
  ],
  my_ip: [
    [/\bip\s*(?:manzil|adres)\w*\s*(?:im)?\w*/, "ip manzilimni ayt"],
    [/\bqaysi\w*\s*(?:wifi|vayfay|tarmoq)\w*\s*(?:ga)?\s*ulangan\w*/, "qaysi wifiga ulanganman"],
    [/\b(?:router|dns|shlyuz)\w*\s*(?:ni)?\s*(?:ayt|ko'rsat)/, "dnsni ayt"],
  ],
  net_hogs: [
    [/\binternet\w*\s*(?:ni)?\s*kim\w*\s*(?:yeyapti|ishlatyapti|sarflayapti)/, "internetni kim yeyapti"],
    [/\bqaysi\s+dastur\w*\s*internet\w*/, "qaysi dastur internet yeyapti"],
    [/\btrafik\w*\s*(?:ni)?\s*(?:kim|qaysi)\w*/, "trafikni kim yeyapti"],
  ],
  wifi_pass: [
    [/\bwifi\w*\s*(?:ning)?\s*parol\w*|\bvayfay\w*\s*parol\w*/, "wifi parolini ko'rsat"],
    [/\btarmoq\w*\s*(?:ning)?\s*parol\w*\s*(?:ni)?\s*(?:ayt|ko'rsat)/, "tarmoq parolini ayt"],
    [/\bwifi\w*\s*parol\w*\s*(?:ni)?\s*(?:ayt|ber)/, "wifi parolini ayt"],
  ],
  dns_change: [
    [/\bdns\w*\s*(?:ni)?\s*(?:o'zgartir|almashtir|qo'y|sozla)/, "dnsni o'zgartir"],
    [/\bdns\w*\s*(?:ni)?\s*(?:cloudflare|google|1\.1\.1\.1|8\.8\.8\.8)/, "dnsni cloudflare qil"],
    [/\bdns\w*\s*(?:ni)?\s*(?:tikla|qaytar)/, "dnsni tikla"],
  ],
  hotspot: [
    [/\bhotspot\w*/, "hotspotni yoq"],
    [/\binternet\w*\s*(?:ni)?\s*(?:ulash|tarqat|bo'lish)\w*/, "internetni tarqat"],
    [/\bmodem\s*rejim\w*/, "modem rejimini yoq"],
  ],
  site_check: [
    [/\b(?:shu|bu)\s*sayt\w*\s*(?:ga)?\s*(?:ulanish|kirish)\w*\s*(?:bor)?\w*(?:mi)?/, "shu saytga ulanish bormi"],
    [/\bsayt\w*\s*(?:ishlayapti|ochiladi|javob\s*berayapti)\w*(?:mi)?/, "sayt ishlayaptimi"],
    [/\b(?:sayt|manzil)\w*\s*(?:ni)?\s*tekshir/, "saytni tekshir"],
  ],
  download_stop: [
    [/\byuklanish\w*\s*(?:ni)?\s*to'xtat/, "yuklanishni to'xtat"],
    [/\byuklab\s*olish\w*\s*(?:ni)?\s*(?:to'xtat|bekor)/, "yuklab olishni to'xtat"],
    [/\bdownload\w*\s*(?:ni)?\s*(?:to'xtat|bekor)/, "downloadni to'xtat"],
  ],
  net_diag: [
    [/\binternet\w*\s*(?:uzilib|uzilyapti|o'chib)\w*\s*(?:qolyapti)?\s*(?:nega|nima\s*uchun)?/, "internet uzilib qolyapti nega"],
    [/\binternet\w*\s*(?:yo'q|ishlamayapti|kelmayapti)/, "internet yo'q"],
    [/\btarmoq\w*\s*(?:da)?\s*muammo\w*/, "tarmoqda muammo bor"],
  ],
  port_busy: [
    [/\b\d{2,5}\s*(?:inchi|nchi)?\s*port\w*\s*(?:ni)?\s*(?:band|egallagan|kim|nima)/, "3000 portni band qilgan narsani top"],
    [/\bport\w*\s*(?:ni)?\s*(?:kim|nima)\w*\s*(?:band|egallagan|ushlab)/, "portni kim band qilgan"],
    [/\bport\w*\s*(?:band|ishlatilayapti)\w*/, "port band"],
  ],
  grep_project: [
    [/\b(?:loyiha|papka|kod)\w*\s*(?:da|dagi)?\s*(?:shu|bu)?\s*so'z\w*\s*(?:qaysi|qayerda)/, "loyihada shu so'z qaysi fayllarda bor"],
    [/\bfayl\w*\s*(?:lar)?\w*\s*(?:ning)?\s*ichi\w*\s*(?:dan)?\s*qidir/, "fayllar ichidan qidir"],
    [/\b(?:shu|bu)\s*(?:matn|so'z|funksiya)\w*\s*qayerda\w*\s*(?:ishlatilgan|bor|yozilgan)/, "shu funksiya qayerda ishlatilgan"],
  ],
  git_look: [
    [/\b(?:oxirgi)?\s*commit\w*\s*(?:ni)?\s*(?:ko'rsat|ko'r|ayt)/, "oxirgi commitni ko'rsat"],
    [/\bgit\w*\s*(?:status|log|holat|tarix)\w*/, "git holatini ko'rsat"],
    [/\bnima\w*\s*o'zgargan\w*\s*(?:kodda|loyihada)?/, "nima o'zgargan"],
  ],
  format_code: [
    [/\bkod\w*\s*(?:ni)?\s*(?:formatla|tartibla|chiroyli)\w*/, "kodni formatla"],
    [/\blint\w*\s*(?:ni)?\s*(?:yugurt|ishlat|qil)/, "lintni yugurtir"],
    [/\bprettier\w*|\beslint\w*/, "prettier qil"],
  ],
  keyframe_add: [
    [/\bkeyframe\w*|\bkey\s*frame\w*/, "keyframe qo'y"],
    [/\bkalit\s*kadr\w*/, "kalit kadr qo'y"],
    [/\banimatsiya\w*\s*(?:nuqta|kadr)\w*/, "animatsiya nuqtasi qo'y"],
  ],
  speed_change: [
    [/\btezlik\w*\s*(?:ni)?\s*(?:sekinlashtir|oshir|kamaytir|o'zgartir)/, "tezlikni sekinlashtir"],
    [/\b(?:klip|video)\w*\s*(?:ni)?\s*(?:sekin|tez)\w*\s*(?:qil)/, "klipni sekin qil"],
    [/\bslow\s*motion\w*|\bsekin\s*harakat\w*/, "slow motion qil"],
  ],
  mask_add: [
    [/\bmaska\w*|\bmaskalash\w*|\bmask\w*\s*(?:qo'sh|qil)/, "maskalash qo'sh"],
    [/\b(?:yuz|logotip)\w*\s*(?:ni)?\s*(?:berkit|yashir|xiralashtir)/, "yuzni berkit"],
    [/\bblur\w*\s*(?:qo'sh|qil)/, "blur qo'sh"],
  ],
  audio_normalize: [
    [/\bovoz\w*\s*(?:ni)?\s*normalizatsiya\w*/, "ovozni normalizatsiya qil"],
    [/\bovoz\w*\s*(?:ning)?\s*(?:daraja|balandlik)\w*\s*(?:ni)?\s*tengla\w*/, "ovoz darajasini tenglashtir"],
    [/\bnormalize\w*/, "normalize qil"],
  ],
  reels_format: [
    [/\breels\w*\s*(?:format|o'lcham|ko'rinish)?\w*\s*(?:ga)?\s*(?:o'tkaz|aylantir|qil|moslab)/, "reels formatiga o'tkaz"],
    [/\b(?:vertikal|tik)\w*\s*(?:format|video)\w*\s*(?:ga)?\s*(?:o'tkaz|qil)/, "vertikal formatga o'tkaz"],
    [/\b9\s*(?:ga)?\s*16\w*/, "9 16 ga o'tkaz"],
  ],
  split_clip: [
    [/\bklip\w*\s*(?:ni)?\s*(?:ikkiga|bo'lak|ikki)\w*\s*(?:ga)?\s*(?:bo'l|kes|ajrat)/, "klipni ikkiga bo'l"],
    [/\bshu\s*joy\w*\s*(?:dan)?\s*(?:kes|bo'l)/, "shu joydan kes"],
    [/\bsplit\w*\s*(?:qil)?/, "split qil"],
  ],
  project_backup: [
    [/\bnusxasini\s+tashqi\s+disk\w*/, "loyihaning nusxasini tashqi diskka ol"],
    [/\bloyiha\w*\s*(?:ni)?\s*zaxira\w*/, "loyihani zaxiralab qo'y"],
    [/\bloyiha\w*\s*(?:ning)?\s*nusxa\w*\s*(?:si)?\w*\s*(?:ni)?\s*(?:ol|saqla)/, "loyihaning nusxasini ol"],
    [/\bbackup\w*\s*(?:qil|ol)/, "backup qil"],
  ],
  render_queue: [
    [/\brender\w*\s*navbat\w*/, "render navbatini ko'rsat"],
    [/\brender\w*\s*(?:qancha|necha)\w*\s*(?:qoldi|bo'ldi)/, "render qancha qoldi"],
    [/\brender\w*\s*(?:holat|jarayon)\w*/, "render holatini ayt"],
  ],
  what_can_you: [
    [/\bnima\w*\s*(?:lar)?\w*\s*qila\s*ol\w*(?:asan|asiz)?/, "nima qila olasan"],
    [/\b(?:qanday|qanaqa)\w*\s*(?:ishlar|vazifa)\w*\s*(?:ni)?\s*(?:bajar|qil)\w*\s*ol\w*/, "qanday ishlarni qila olasan"],
    [/\bnechta\w*\s*vosita\w*\s*(?:ng)?\w*\s*(?:bor)?/, "nechta vositang bor"],
    [/\bimkoniyat\w*\s*(?:lar)?\w*\s*(?:ing)?\w*\s*(?:ni)?\s*(?:ayt|ko'rsat|sana)/, "imkoniyatlaringni ayt"],
  ],
  how_work: [
    [/\b(?:qanday|qanaqa|qay\s*yo'sin)\w*\s*ishla\w*(?:ysan|ysiz)/, "qanday ishlaysan"],
    [/\bqanday\s+(?:tushun|eshit)\w*(?:asan|asiz)/, "qanday tushunasan"],
    [/\bich(?:ing|ida)\w*\s*(?:nima|qanday)\w*\s*(?:bor|ishlaydi)/, "ichingda nima bor"],
  ],
  wrong_done: [
    [/\bnoto'g'ri\w*\s*(?:qil|bajar|tushun)\w*/, "noto'g'ri qildingiz"],
    [/\b(?:bu|shu)\s*emas\w*\s*(?:edi)?\b/, "bu emas edi"],
    [/\bxato\w*\s*(?:qil|bajar)\w*(?:din|ding)/, "xato qilding"],
    [/\bmen\w*\s*(?:bunday|unday)\s*(?:demadim|aytmadim)/, "men bunday demadim"],
  ],
  try_other: [
    [/\bboshqa\w*\s*yo'l\w*\s*(?:bilan)?\s*(?:sina|urin|qil)/, "boshqa yo'l bilan sinab ko'r"],
    [/\b(?:boshqacha|boshqa\s*xil)\w*\s*(?:urin|sina|qil|yo'l)\w*|\byana\s+(?:bir\s+)?(?:marta\s+)?(?:boshqacha|boshqa\s*xil)\w*/, "boshqacha urinib ko'r"],
    [/\bishlamadi\w*\s*(?:boshqa|yana)\w*/, "ishlamadi boshqa yo'lni sina"],
  ],
  answer_style: [
    [/\bjavob\w*\s*(?:ni|ingni)?\s*(?:qisqa|qisqartir|batafsil|uzunroq)\w*/, "javobni qisqa qil"],
    [/\b(?:qisqa|batafsil)\w*\s*(?:qilib)?\s*(?:ayt|yoz|javob)\w*/, "qisqa qilib ayt"],
    [/\b(?:endi)?\s*yozma\w*\s*(?:javob|qilib)\w*/, "endi yozma javob ber"],
  ],
  memory_about_me: [
    [/\bmen\w*\s*(?:ing)?\s*(?:haqimda|haqida)\w*\s*nima\w*\s*(?:bilasan|bilasiz|eslaysan)/, "men haqimda nima bilasan"],
    [/\bmeni\w*\s*(?:ni)?\s*(?:qanchalik)?\s*bil\w*(?:asan|asiz)/, "meni bilasanmi"],
    [/\bxotira\w*\s*(?:ng)?\w*\s*(?:da)?\s*(?:nima|nimalar)\w*\s*(?:bor)?/, "xotirangda nima bor"],
  ],
  memory_person: [
    [/\b\w+\s*(?:ning)?\s*tug'ilgan\s*kun\w*\s*(?:i)?\s*qachon/, "do'stimning tug'ilgan kuni qachon"],
    [/\b(?:do'stim|akam|opam|onam|otam|ukam|singlim|xotinim|hamkasbim)\w*\s*(?:haqida|ning)\w*/, "do'stim haqida nima bilasan"],
    [/\b\w+\s*(?:haqida)\s*(?:nima)?\s*(?:yozib\s*qo'ygan|eslaysan|bilasan)/, "sanjar haqida nima bilasan"],
  ],
  memory_delete: [
    [/\bxotirangdan\s+meni\s+o'chir\w*/, "xotirangdan meni o'chir"],
    [/\b(?:shu|bu)\s*(?:fakt|yozuv|ma'lumot)\w*\s*(?:ni)?\s*o'chir/, "shu faktni o'chir"],
    [/\b(?:buni|shuni)\s*esing\w*\s*(?:dan)?\s*chiqar/, "buni esingdan chiqar"],
    [/\bxotira\w*\s*(?:dan)\s*(?:o'chir|olib\s*tashla)/, "xotiradan o'chir"],
  ],
  todo_list: [
    [/\bbajarilmagan\w*\s*(?:ish|vazifa)\w*/, "bajarilmagan ishlarimni ko'rsat"],
    [/\bqilish\w*\s*kerak\w*\s*(?:bo'lgan)?\s*(?:ish|narsa)\w*/, "qilish kerak bo'lgan ishlar"],
    [/\btodo\w*|\bro'yxat\w*\s*(?:im)?\w*\s*(?:dagi)?\s*ish\w*/, "todo ro'yxatim"],
  ],
  fan_noise: [
    [/\bventilyator\w*|\bkuler\w*|\bshamollatgich\w*/, "ventilyator shovqin qilyapti"],
    [/\bshovqin\w*\s*(?:qil|chiqar)\w*(?:yapti)?/, "shovqin qilyapti"],
    [/\bg'ir+illa\w*|\bguvilla\w*/, "g'irillayapti"],
  ],
  battery_drain: [
    [/\bbatareya\w*\s*(?:si)?\w*\s*(?:tez|juda\s*tez)\w*\s*(?:tugayapti|tushayapti|kamayapti)/, "batareya tez tugayapti"],
    [/\bzaryad\w*\s*(?:i)?\w*\s*tez\w*\s*(?:tugayapti|ketyapti)/, "zaryad tez ketyapti"],
    [/\bquvvat\w*\s*(?:tez)?\s*(?:tugayapti|kamayapti)/, "quvvat tugayapti"],
  ],
  screen_flicker: [
    [/\bekran\w*\s*(?:miltilla|lipilla|o'chib\s*yonayapti)\w*/, "ekran miltillayapti"],
    [/\bekran\w*\s*(?:da)?\s*(?:chiziq|dog')\w*\s*(?:bor|chiqyapti)/, "ekranda chiziq bor"],
    [/\bekran\w*\s*(?:ning)?\s*(?:rang|tasvir)\w*\s*(?:buzilgan|g'alati)/, "ekran tasviri buzilgan"],
  ],
  mic_broken: [
    [/\bmikrofon\w*\s*(?:ishlamayapti|ishlamadi|yo'q|o'lgan|eshitmayapti)/, "mikrofon ishlamayapti"],
    [/\b(?:meni)?\s*eshitmayapsan\w*/, "meni eshitmayapsan"],
    [/\bmikrofon\w*\s*(?:da)?\s*muammo\w*/, "mikrofonda muammo bor"],
  ],
  sound_broken: [
    [/\bovoz\w*\s*(?:chiqmayapti|yo'q|kelmayapti|eshitilmayapti)/, "ovoz chiqmayapti"],
    [/\bdinamik\w*\s*(?:lar)?\w*\s*ishlamayapti/, "dinamiklar ishlamayapti"],
    [/\bhech\s*narsa\s*eshitilmayapti/, "hech narsa eshitilmayapti"],
  ],
  keyboard_broken: [
    [/\bklaviatura\w*\s*(?:yozmayapti|ishlamayapti|javob\s*bermayapti)/, "klaviatura yozmayapti"],
    [/\btugma\w*\s*(?:lar)?\w*\s*(?:bosilmayapti|ishlamayapti)/, "tugmalar ishlamayapti"],
    [/\bharf\w*\s*(?:lar)?\w*\s*(?:yozilmayapti|chiqmayapti)/, "harflar chiqmayapti"],
  ],
  app_wont_open: [
    [/\bdastur\w*\s*(?:ochilmayapti|ochilmadi|ishga\s*tushmayapti)/, "dastur ochilmayapti"],
    [/\b\w+\s*(?:ni)?\s*ocholmayapti\w*/, "telegramni ocholmayapti"],
    [/\bdastur\w*\s*(?:javob\s*bermayapti|muzlab\s*qoldi)/, "dastur javob bermayapti"],
  ],
  file_missing: [
    [/\bfayl\w*\s*(?:topilmayapti|topilmadi|yo'qolib\s*qolgan|yo'q)/, "fayl topilmayapti"],
    [/\bfayl\w*\s*(?:im)?\w*\s*(?:ni)?\s*yo'qot\w*/, "faylimni yo'qotdim"],
    [/\bqayerda\w*\s*(?:qolgan|yo'qolgan)\w*\s*fayl\w*/, "qayerda qolgan faylim"],
  ],
  eyes_tired: [
    [/\bko'z\w*\s*(?:im)?\w*\s*(?:charcha|og'ri|qamash)\w*/, "ko'zim charchadi"],
    [/\bekran\w*\s*(?:juda)?\s*(?:yorqin|chaqnayapti)/, "ekran juda yorqin"],
    [/\bko'z\w*\s*(?:ga)?\s*(?:yaxshi|qulay)\s*(?:qil|bo'lsin)/, "ko'zga qulay qil"],
  ],
  decline_no: [
    [/^(?:yo'q|yok|kerak\s*emas|shart\s*emas|qo'y)\s*$/, "yo'q"],
    [/^(?:bekor\s*qil|qilma|tegma)\s*$/, "qilma"],
    [/^(?:hozir)?\s*kerak\s*emas\s*$/, "kerak emas"],
  ],
  do_later: [
    [/\bkeyin\s+qilarsan\b/, "keyin qilarsan"],
    [/\bto'xtaganimda\s+qil\b/, "to'xtaganimda qil"],
    [/\bertaga\s+qilamiz\b/, "ertaga qilamiz"],
    [/\b(?:dushanba|seshanba|chorshanba|payshanba|juma|shanba|yakshanba)\w*ga\s+qoldir\w*/, "dushanbaga qoldir"],
    [/\bkechqurun\s+qil\b/, "kechqurun qil"],
    [/\bbo'sh\s+vaqtingda(?:\s+qil)?\b/, "bo'sh vaqtingda qil"],
    [/\bshoshilinch\s+emas\b/, "shoshilinch emas"],
    [/\bbugun\s+emas\s+ertaga\b/, "bugun emas ertaga"],
    [/\bish\s+vaqtida\s+emas\b/, "ish vaqtida emas keyin"],
    [/^keyinroq\w*\s*$/, "keyinroq"],
    [/\bkeyinroq\w*\s*(?:qil|qilamiz|aytaman)/, "keyinroq qilamiz"],
    [/\bhozir\s*(?:emas|shart\s*emas)/, "hozir emas"],
  ],
  go_faster: [
    [/\bsekin\s+yozyapsan\s+tezroq\b/, "sekin yozyapsan tezroq yoz"],
    [/\btezlashtir\s+iloji\s+bo'lsa\b/, "tezlashtir iloji bo'lsa"],
    [/\bkech\s+qoldim\b/, "kech qoldim tez bo'l"],
    [/\bshoshyapman\b/, "shoshyapman qisqa qil"],
    [/^tezroq\w*\s*$/, "tezroq"],
    [/\btezroq\w*\s*(?:qil|bo'l|ayt|bajar)/, "tezroq qil"],
    [/\bsekin\w*\s*(?:ishlayapsan|qilyapsan)/, "sekin qilyapsan"],
  ],

  // ================= 1.23.0 iboralari =================
  pronounce: [
    [/\btalaffuz\w*\s*(?:ini|ni)?\s*(?:ayt|ko'rsat|yoz|ber)/, "talaffuzini ayt"],
    [/\bqanday\s*(?:o'qiladi|aytiladi|talaffuz)/, "bu qanday o'qiladi"],
    [/\bbu\s*so'z\w*\s*(?:ni)?\s*qanday\s*o'qi\w*/, "bu so'zni qanday o'qiman"],
  ],
  detect_lang: [
    [/\bqaysi\s*til(?:da|ga|dagi)?\b/, "bu matn qaysi tilda"],
    [/\btilini\s*(?:aniqla|top|ayt)/, "tilini aniqla"],
    [/\bqaysi\s*til(?:da)?\s*(?:yozilgan|ekan)/, "qaysi tilda yozilgan"],
  ],
  bilingual: [
    [/\bikki\s*til(?:da|li)\b/, "ikki tilda yozib ber"],
    [/\byonma\s*-?\s*yon\s*tarjima/, "yonma-yon tarjima qil"],
    [/\bikkala\s*tilda\s*(?:yoz|ber|chiqar)/, "ikkala tilda yoz"],
  ],
  pdf_split: [
    [/\bpdf\w*\s*(?:ni)?\s*(?:ikkiga|uchga|qism|bo'lak|sahifa)\w*\s*(?:ga|larga)?\s*bo'l/, "pdf'ni ikkiga bo'l"],
    [/\bpdf\w*\s*(?:ni)?\s*bo'l(?:ib|)\b/, "pdf'ni bo'lib ber"],
    [/\bpdf\w*\s*(?:dan)?\s*(?:faqat)?\s*\d+\s*-?\s*(?:chi)?\s*sahifa\w*\s*(?:ni)?\s*(?:ol|ajrat|chiqar)/, "pdf'dan 3-sahifani ol"],
  ],
  pdf_merge: [
    [/\bikki\s+hujjatni\s+bitta\s+fayl\w*/, "ikki hujjatni bitta faylga birlashtir"],
    [/\bpdf\w*\s*(?:larni|ni)?\s*(?:bir(?:lashtir|ga|ikki)|qo'sh|bitta\s*qil|ulash)\w*/, "bu pdf'larni birlashtir"],
    [/\bikki\s*(?:ta)?\s*pdf\w*\s*(?:ni)?\s*(?:qo'sh|birlashtir)/, "ikki pdfni qo'sh"],
    [/\bpdf\w*\s*(?:ni|larni)?\s*bitta\s*fayl\w*\s*(?:ga)?\s*(?:qil|yig')/, "pdflarni bitta faylga yig'"],
  ],
  pdf_lock: [
    [/\bpdf\w*\s*(?:ga|ni)?\s*parol\w*\s*(?:bilan)?\s*(?:qo'y|o'rnat|ber|himoyala)/, "pdf'ga parol qo'y"],
    [/\bhujjat\w*\s*(?:ga|ni)?\s*parol\w*\s*qo'y/, "hujjatga parol qo'y"],
    [/\bpdf\w*\s*(?:ga)?\s*parol\s*(?:ni)?\s*qo'shib\s*ber/, "pdfga parol qo'shib ber"],
  ],
  pdf_unlock: [
    [/\bpdf\w*\s*(?:ning)?\s*parol\w*\s*(?:ni)?\s*(?:olib\s*tashla|yech|o'chir|ol)/, "pdf'ning parolini olib tashla"],
    [/\bparol\w*\s*(?:ni)?\s*(?:yech|olib\s*tashla)\w*\s*pdf/, "parolni yechib pdf qil"],
    [/\bpdf\w*\s*(?:ni)?\s*parolsiz\s*(?:qil|saqla)/, "pdfni parolsiz qil"],
  ],
  pdf_to_images: [
    [/\bpdf\w*\s*(?:ni)?\s*(?:rasm|png|jpe?g|surat)\w*\s*(?:ga|larga)?\s*(?:aylantir|qil|o'gir|chiqar)/, "pdf'ni rasmga aylantir"],
    [/\bsahifa\w*\s*(?:ni|larni)?\s*(?:rasm|png)\w*\s*qil/, "sahifalarni rasm qil"],
    [/\bpdf\w*\s*(?:ning)?\s*(?:har)?\s*sahifa\w*\s*(?:ni|sini)?\s*(?:png|jpe?g|rasm)/, "pdfning har sahifasini png qil"],
  ],
  pdf_rotate: [
    [/\bsahifa\w*\s*(?:ni|larni)?\s*(?:\d+\s*daraja\s*)?(?:aylantir|bur|o'gir)/, "sahifalarni aylantir"],
    [/\bpdf\w*\s*(?:ni)?\s*(?:aylantir|bur)\w*/, "pdf'ni aylantir"],
    [/\bpdf\w*\s*(?:ning)?\s*sahifa\w*\s*(?:ni|sini)?\s*(?:to'g'rila|teskari)/, "pdf sahifasini to'g'rila"],
  ],
  pdf_reorder: [
    [/\bhujjatdan\s+\S+\s+sahifani\s+olib\s+tashla\w*/, "hujjatdan uchinchi sahifani olib tashla"],
    [/\bsahifa\w*\s*tartib\w*\s*(?:ni)?\s*(?:o'zgartir|almashtir|to'g'rila)/, "sahifalar tartibini o'zgartir"],
    [/\bsahifa\w*\s*(?:ni|larni)?\s*(?:qayta)?\s*joylashtir/, "sahifalarni qayta joylashtir"],
    [/\bsahifa\w*\s*(?:ning)?\s*o'rn\w*\s*(?:ni)?\s*almashtir/, "sahifalarning o'rnini almashtir"],
  ],
  pdf_watermark: [
    [/\bsuv\s*belgi(?:si|)\w*/, "hujjatga suv belgisi qo'y"],
    [/\bwatermark\w*/, "watermark qo'y"],
    [/\bhujjat\w*\s*(?:ga)?\s*belgi\w*\s*(?:ni)?\s*(?:bos|bosib\s*ber)/, "hujjatga belgi bos"],
  ],
  pdf_redact: [
    [/\b(?:ism|raqam|ma'lumot|joy)\w*\s*(?:ni|larni)?\s*(?:berkit|yashir|qorala|o'chir(?:ib)?\s*tashla)/, "hujjatdagi ismlarni berkit"],
    [/\bredact\w*/, "redact qil"],
    [/\bmaxfiy\s*(?:ma'lumot|joy|qism)\w*\s*(?:ni|larni)?\s*(?:berkit|yashir|o'chir)/, "maxfiy ma'lumotlarni berkit"],
  ],
  image_resize: [
    [/\brasmni\s+\S+\s+barobar\s+kichraytir\w*/, "rasmni ikki barobar kichraytir"],
    [/\b(?:rasm|surat|foto|screenshot|skrinshot)\w*\s*(?:ni|larni)?\s*(?:kichraytir|kichik\s*qil|kattalashtir)/, "rasmni kichraytir"],
    [/\b(?:rasm|surat|foto)\w*\s*(?:ning)?\s*o'lcham\w*\s*(?:ni)?\s*(?:o'zgartir|kichraytir|\d+\s*ga)/, "rasmning o'lchamini o'zgartir"],
    [/\b(?:rasm|surat|foto)\w*\s*(?:ni)?\s*\d+\s*(?:px|piksel)\w*\s*(?:ga)?\s*(?:qil|keltir)/, "rasmni 800 pikselga qil"],
  ],
  image_to_png: [
    [/\b(?:rasm|surat|foto|fayl)\w*\s*(?:ni)?\s*png\s*(?:ga)?\s*(?:qil|aylantir|o'gir|saqla)/, "rasmni png qil"],
    [/\bpng\s*format\w*\s*(?:ga|da)\s*(?:saqla|qil|chiqar)/, "png formatda saqla"],
    [/\b(?:rasm|surat|foto)\w*\s*(?:ni)?\s*(?:png|webp)\s*(?:ga)?\s*(?:o'gir|eksport)/, "rasmni png ga o'gir"],
  ],
  image_to_jpg: [
    [/\bpng\s+dan\s+jpg\w*/, "rasmni png dan jpgga o'tkaz"],
    [/\b(?:rasm|surat|foto|fayl)\w*\s*(?:ni)?\s*jpe?g\s*(?:ga)?\s*(?:qil|aylantir|o'gir|saqla)/, "rasmni jpg ga aylantir"],
    [/\bjpe?g\s*format\w*\s*(?:ga|da)\s*(?:saqla|qil|chiqar)/, "jpg formatda saqla"],
    [/\bpng\w*\s*(?:ni)?\s*jpe?g\s*(?:ga)?\s*(?:qil|aylantir|o'gir)/, "pngni jpg qil"],
  ],
  image_crop: [
    [/\b(?:rasm|surat|foto)\w*\s*(?:ni)?\s*(?:qirqib\s*ol|qirq|kesib\s*ol|kropla|crop)/, "rasmni qirqib ol"],
    [/\b(?:rasm|surat|foto)\w*\s*(?:ning)?\s*chet\w*\s*(?:ini|ni)?\s*(?:kes|qirq|olib\s*tashla)/, "rasmning chetini kes"],
    [/\b(?:rasm|surat|foto)\w*\s*(?:ni)?\s*(?:kvadrat|kvadratga|1\s*:\s*1)\s*(?:qil|kes)/, "rasmni kvadrat qil"],
  ],
  image_rotate: [
    [/\b\d+\s+gradus\w*\s+bur\w*/, "rasmni o'ng tomonga 90 gradus bur"],
    [/\b(?:rasm|surat|foto)\w*\s*(?:ni|larni)?\s*(?:\d+\s*daraja\s*)?(?:aylantir|bur|o'gir|to'g'rila)/, "rasmni aylantir"],
    [/\b(?:rasm|surat|foto)\w*\s*(?:ni)?\s*(?:o'ngga|chapga|teskari)\s*(?:aylantir|bur)/, "rasmni o'ngga aylantir"],
    [/\b(?:rasm|surat|foto)\w*\s*(?:ni)?\s*(?:90|180|270)\s*daraja/, "rasmni 90 daraja aylantir"],
  ],
  image_batch: [
    [/\b(?:bir\s*necha|bir\s*nechta|hamma|barcha|bu)\s*(?:ta)?\s*(?:rasm|surat|foto)\w*\s*(?:ni|larni)?\s*bir\s*xil/, "bir nechta rasmni bir xil o'lchamga keltir"],
    [/\b(?:rasm|surat|foto)\w*\s*(?:ni|larni)?\s*(?:hammasini|barchasini)\s*(?:kichraytir|o'lcham)/, "rasmlarni hammasini kichraytir"],
    [/\bbarcha\s*(?:rasm|surat|foto)\w*\s*(?:ni|larni)?\s*(?:kichraytir|konvert|o'zgartir)/, "barcha rasmlarni kichraytir"],
  ],
  image_enhance: [
    [/\b(?:rasm|surat|foto)\w*\s*(?:ni)?\s*(?:chiroyli(?:roq)?|sifatli(?:roq)?|tiniq(?:roq)?|yaxshi(?:roq)?)\s*qil/, "rasmni chiroyliroq qil"],
    [/\b(?:rasm|surat|foto)\w*\s*(?:ning)?\s*sifat\w*\s*(?:ni)?\s*oshir/, "rasm sifatini oshir"],
    [/\b(?:rasm|surat|foto)\w*\s*(?:ni)?\s*(?:ravshanlashtir|yorqinlashtir|tiniqlashtir)/, "rasmni ravshanlashtir"],
  ],
  heic_to_jpg: [
    [/\bheic\w*\s*(?:ni|larni)?\s*(?:jpe?g|png)\s*(?:ga)?\s*(?:qil|aylantir|o'gir)/, "heic'ni jpg qil"],
    [/\biphone\s*(?:dagi)?\s*rasm\w*\s*(?:ni|larni)?\s*jpe?g/, "iphone rasmlarini jpg qil"],
    [/\bheic\s*format\w*/, "heic formatni o'zgartir"],
  ],
  image_strip_exif: [
    [/\bexif\w*/, "rasmdan exif ma'lumotini o'chir"],
    [/\b(?:rasm|surat|foto)\w*\s*(?:dan|ning)?\s*(?:gps|joylashuv|meta)\w*\s*(?:ma'lumot\w*)?\s*(?:ni)?\s*(?:o'chir|olib\s*tashla|tozala)/, "rasmdan gps ma'lumotini o'chir"],
    [/\bmeta\s*(?:ma'lumot|data)\w*\s*(?:ni)?\s*(?:o'chir|tozala|olib\s*tashla)/, "metadatani tozala"],
  ],
  audio_to_mp3: [
    [/\bmp3\s*(?:ga)?\s*(?:qil|aylantir|o'gir|saqla)/, "bu faylni mp3 qil"],
    [/\bmp\s*3\w*\s*(?:ga)?\s*(?:qil|aylantir)/, "mp 3 qil"],
    [/\b(?:audio|ovoz|qo'shiq)\w*\s*(?:ni)?\s*mp\s*-?\s*3\w*/, "ovozni mp3 qil"],
  ],
  audio_speed: [
    [/\b(?:audio|ovoz|qo'shiq|musiqa)\w*\s*(?:ning)?\s*tezlig\w*\s*(?:ni)?\s*(?:oshir|kamaytir|o'zgartir|sekinlashtir)/, "audioning tezligini oshir"],
    [/\b(?:audio|ovoz)\w*\s*(?:ni)?\s*(?:tezlashtir|sekinlashtir)/, "audioni tezlashtir"],
    [/\b(?:audio|ovoz|qo'shiq)\w*\s*(?:ni)?\s*ikki\s*barobar\s*tez/, "audioni ikki barobar tez qil"],
  ],
  audio_split: [
    [/\b(?:audio|ovoz|qo'shiq)\w*\s*(?:ni)?\s*(?:bo'lak|qism|parcha)\w*\s*(?:ga|larga)?\s*bo'l/, "audioni bo'laklarga bo'l"],
    [/\b(?:audio|ovoz)\w*\s*(?:ni)?\s*kesib\s*(?:ol|ber)/, "audioni kesib ol"],
    [/\b(?:audio|ovoz)\w*\s*(?:ni)?\s*(?:yarmidan|o'rtasidan)\s*(?:bo'l|kes)/, "audioni yarmidan bo'l"],
  ],
  audio_join: [
    [/\b(?:ikki|uch|bir\s*necha|bir\s*nechta)\s*(?:ta)?\s*(?:audio|ovoz|qo'shiq)\w*\s*(?:ni|larni)?\s*(?:birlashtir|qo'sh|ulash)/, "ikki audioni birlashtir"],
    [/\b(?:audio|ovoz|qo'shiq)\w*\s*(?:larni)?\s*ketma\s*-?\s*ket\s*(?:qo'sh|ulash|birlashtir)/, "audiolarni ketma-ket qo'sh"],
    [/\b(?:audio|ovoz|qo'shiq)\w*\s*(?:ni|larni)?\s*bitta\s*(?:fayl|audio)\w*\s*(?:ga)?\s*(?:qil|yig')/, "audiolarni bitta faylga yig'"],
  ],
  audio_to_text: [
    [/\b(?:ovoz|audio|yozuv)\w*\s*(?:ni)?\s*matn\w*\s*(?:ga)?\s*(?:aylantir|o'gir|qil)/, "ovozni matnga aylantir"],
    [/\b(?:audio|ovoz)\w*\s*(?:ni)?\s*(?:transkrip|yozib\s*ber)/, "audioni transkripsiya qil"],
    [/\b(?:yozuv|audio|ovoz)\w*\s*(?:dan)?\s*matn\w*\s*(?:ni)?\s*(?:chiqar|ol|yoz)/, "yozuvdan matn chiqar"],
  ],
  video_gif: [
    [/\bgif\w*\s*(?:qil|yasa|aylantir|ber)/, "videodan gif yasa"],
    [/\bvideo\w*\s*(?:dan)?\s*gif\w*/, "videodan gif"],
    [/\bgif\w*\s*(?:ga)?\s*(?:o'gir|aylantir|qilib\s*ber)/, "gifga o'gir"],
  ],
  video_frame: [
    [/\bpreview\s+rasm\s+ol\w*/, "videodan preview rasm ol"],
    [/\bkadr\w*\s*(?:ni)?\s*(?:rasm\s*qilib\s*)?(?:ol|saqla|chiqar)/, "shu kadrni rasm qilib ol"],
    [/\bvideo\w*\s*(?:dan)?\s*(?:bitta)?\s*(?:kadr|rasm|surat)\w*\s*(?:ni)?\s*(?:ol|chiqar)/, "videodan rasm ol"],
    [/\bvideo\w*\s*(?:ning)?\s*\d+\s*-?\s*(?:soniya|sekund|daqiqa)\w*\s*(?:dagi)?\s*(?:kadr|rasm)/, "videoning 5-soniyadagi kadr"],
  ],
  video_info: [
    [/\bvideo\w*\s*(?:ning)?\s*(?:o'lcham|hajm|davomiylig|uzunlig|fps|sifat)\w*\s*(?:ini|ni)?\s*(?:ayt|ko'rsat|ber)/, "videoning o'lchamini ayt"],
    [/\b(?:video|audio)\w*\s*(?:qancha|necha)\s*(?:daqiqa|minut|soniya|vaqt)/, "video qancha daqiqa"],
    [/\bbu\s*(?:video|klip|audio)\w*\s*(?:haqida)?\s*(?:ma'lumot|info)\w*/, "bu video haqida ma'lumot ber"],
  ],
  break_say: [
    [/\btanaffus\w*\s*(?:qilish)?\s*vaqti\s*keldi/, "tanaffus qilish vaqti keldi deb ayt"],
    [/\btanaffus\s*(?:vaqtini|ni)?\s*(?:eslat|ayt)/, "tanaffusni eslat"],
    [/\bdam\s*olish\s*vaqti\s*(?:keldi|bo'ldi)/, "dam olish vaqti keldi"],
  ],
  pomodoro: [
    [/\b(?:yigirma\s*besh|25)\s*daqiqa\w*\s*ishla/, "yigirma besh daqiqa ishlab tanaffus qilaman"],
    [/\bpomodoro\w*/, "pomodoro qo'y"],
    [/\b(?:besh|5)\s*daqiqa\s*tanaffus/, "5 daqiqa tanaffus qo'y"],
  ],
  summarize_article: [
    [/\bbo'limlarga\s+bo'lib\s+tushuntir\w*/, "uzun matnni bo'limlarga bo'lib tushuntir"],
    [/\basosiy\s+raqamlarni\s+ajrat\w*/, "maqoladagi asosiy raqamlarni ajratib ber"],
    [/\b(?:maqola|matn|hujjat|kitob|post)\w*\s*(?:ni)?\s*(?:qisqa\s*)?konspekt/, "bu maqolani qisqa konspekt qil"],
    [/\bkonspekt\s*(?:qil|ber|yoz)/, "konspekt qilib ber"],
    [/\b(?:maqola|matn|hujjat)\w*\s*(?:ning)?\s*mazmun\w*\s*(?:ini|ni)?\s*(?:ayt|yoz|ber)/, "maqolaning mazmunini ayt"],
  ],
  qa_explain: [
    [/\bsavol\s*-?\s*javob\s*(?:qilib|shaklida)?\s*(?:tushuntir|ber|yoz)/, "savol javob qilib tushuntir"],
    [/\bsavol\w*\s*(?:lar)?\s*(?:va)?\s*javob\w*\s*(?:lari)?\s*(?:bilan)?\s*(?:ko'rsat|yoz|tuz)/, "savol va javoblar bilan yoz"],
    [/\bsavol\s*berib\s*(?:tushuntir|o'rgat)/, "savol berib tushuntir"],
  ],
  explain_simple: [
    [/\boddiy\s*(?:til(?:da|ga)|so'z(?:lar)?\s*bilan)\s*tushuntir/, "bu mavzuni oddiy tilda tushuntir"],
    [/\bbolaga\s*tushuntir(?:gandek|)/, "bolaga tushuntirgandek ayt"],
    [/\btushunarli\s*(?:qilib)?\s*tushuntir/, "tushunarli qilib tushuntir"],
  ],
  make_quiz: [
    [/\btest\s*(?:lar)?\s*(?:tuz|yoz|ber|tayyorla)/, "menga test tuzib ber"],
    [/\bsavol\w*\s*(?:lar)?\s*tuz(?:ib)?\s*ber/, "savollar tuzib ber"],
    [/\bviktorina\w*|\bimtihon\s*savol\w*/, "viktorina tuz"],
  ],
  explain_code: [
    [/\bkod\w*\s*(?:ni)?\s*(?:qatorma\s*-?\s*qator|satrma\s*-?\s*satr|batafsil)?\s*tushuntir/, "bu kodni qatorma-qator tushuntir"],
    [/\bbu\s*(?:funksiya|skript|fayl)\s*nima\s*qiladi/, "bu funksiya nima qiladi"],
    [/\b(?:shu|bu)\s*kod\w*\s*nima\s*(?:ish)?\s*qiladi/, "shu kod nima qiladi"],
  ],
  show_example: [
    [/\bmisol\s*(?:bilan|keltirib)?\s*(?:ko'rsat|ber|tushuntir)/, "misol bilan ko'rsat"],
    [/\bbitta\s*misol\s*(?:ber|keltir|ko'rsat)/, "bitta misol ber"],
    [/\bamalda\s*(?:qanday|qanaqa)\s*(?:bo'ladi|ko'rinadi)/, "amalda qanday bo'ladi"],
  ],
  study_plan: [
    [/\b(?:qisqa\s*)?reja\s*tuz(?:ib)?\s*(?:o'rgat|ber)/, "qisqa reja tuzib o'rgat"],
    [/\bo'rganish\s*reja\w*/, "o'rganish rejasi tuz"],
    [/\bo'rganish\s*(?:uchun)?\s*(?:qisqa)?\s*reja\w*/, "o'rganish uchun reja ber"],
  ],
  word_a_day: [
    [/\bhar\s*kuni\s*(?:bitta)?\s*(?:yangi)?\s*so'z\s*o'rgat/, "har kuni bitta yangi so'z o'rgat"],
    [/\bkunlik\s*so'z\w*|\bbir\s*kunda\s*bitta\s*so'z/, "kunlik so'z o'rgat"],
    [/\bhar\s*kun\w*\s*(?:yangi)?\s*(?:so'z|ibora)\w*\s*(?:ni)?\s*(?:yubor|ber|eslat)/, "har kuni yangi so'z yubor"],
  ],
  invoice_make: [
    [/\bhisob\s*-?\s*faktura\w*\s*(?:ni)?\s*(?:yasa|tuz|tayyorla|yoz|ber)/, "hisob-faktura yasab ber"],
    [/\binvoys\w*|\binvoice\w*/, "invoice tayyorla"],
    [/\b(?:to'lov|hisob)\s*(?:varaqa|qog'oz)\w*\s*(?:ni)?\s*(?:tayyorla|yasa|yoz)/, "to'lov varaqasini tayyorla"],
  ],
  spend_report: [
    [/\b(?:bu|o'tgan|shu)\s*(?:oy|hafta)\w*\s*(?:da)?\s*qancha\s*(?:sarfla|pul|xarajat)/, "bu oyda qancha sarfladim"],
    [/\bxarajat\w*\s*(?:im|lar)?\w*\s*(?:ni)?\s*(?:hisobla|ko'rsat|ayt)/, "xarajatlarimni hisobla"],
    [/\bqancha\s*pul\s*(?:ketdi|sarflandi)|\bpul\w*\s*qayerga\s*ketdi/, "qancha pul ketdi"],
  ],
  invoice_send: [
    [/\bmijoz\w*\s*(?:ga)?\s*hisob\w*\s*(?:ni)?\s*(?:yubor|jo'nat)/, "mijozga hisob yubor"],
    [/\bhisob\s*-?\s*faktura\w*\s*(?:ni)?\s*(?:yubor|jo'nat)/, "hisob-fakturani yubor"],
    [/\bhisob\w*\s*(?:ni)?\s*(?:pochta|email)\w*\s*(?:ga)?\s*(?:yubor|jo'nat)/, "hisobni pochtaga yubor"],
  ],
  contract_template: [
    [/\bshartnoma\w*\s*(?:ning)?\s*(?:shablon|namuna|andoza)\w*\s*(?:ni)?\s*(?:tayyorla|yoz|ber|tuz)/, "shartnoma shablonini tayyorla"],
    [/\bshartnoma\s*(?:yoz|tuz)(?:ib)?\s*ber/, "shartnoma yozib ber"],
    [/\bshartnoma\s*(?:ning)?\s*(?:matn|namuna)\w*\s*(?:ni)?\s*(?:ber|yoz|tuz)/, "shartnoma matnini ber"],
  ],
  price_table: [
    [/\bnarx\w*\s*(?:ni|larni)?\s*jadval\w*\s*(?:qilib)?\s*(?:chiqar|ber|tuz|yoz)/, "narxlarni jadval qilib chiqar"],
    [/\bprays\s*list\w*/, "prays list tuz"],
    [/\bnarx\w*\s*(?:ro'yxat|jadval)\w*\s*(?:ni)?\s*(?:tayyorla|yoz|ber|chiqar)/, "narx ro'yxatini tayyorla"],
  ],
  daily_task: [
    [/\bhar\s+kuni\s+qil\b/, "shu ishni har kuni qil avtomatik"],
    [/\bhar\s*kuni\s*(?:ertalab|kechqurun|kunduzi)?\s*(?:shu|bu|o'sha)?\s*ish\w*\s*(?:ni)?\s*qil/, "har kuni ertalab shu ishni qil"],
    [/\bhar\s*(?:kun|hafta|oy)\w*\s*(?:o'zi|avtomatik)\s*(?:qil|bajar|ishla)/, "har kuni o'zi qilsin"],
    [/\bkundalik\s*(?:ish|vazifa)\w*\s*(?:ni)?\s*(?:o'zi)?\s*(?:qil|bajar)/, "kundalik ishni o'zi qilsin"],
  ],
  repeat_task: [
    [/\btakrorlanadigan\s*qil(?:ib)?\s*qo'y/, "bu ishni takrorlanadigan qilib qo'y"],
    [/\bavtomatlashtir\w*|\bavtomatik\s*(?:qilib)?\s*qo'y/, "buni avtomatlashtir"],
    [/\bhar\s*safar\s*(?:shuni|buni)?\s*(?:o'zi)?\s*(?:qil|bajar)/, "har safar o'zi qilsin"],
  ],
  make_shortcut: [
    [/\bqisqartma\w*\s*(?:ni)?\s*(?:yasa|tuz|yarat|ber)/, "qisqartma yasab ber"],
    [/\bshortcut\w*\s*(?:yasa|yarat|tuz)/, "shortcut yarat"],
    [/\b(?:bu|shu)\s*ish\w*\s*(?:ga)?\s*qisqartma\s*(?:qil|yasa|bog'la)/, "bu ishga qisqartma qil"],
  ],
  memorize_command: [
    [/\b(?:bu|shu|o'sha)\s*buyruq\w*\s*(?:ni)?\s*(?:yod\s*ol|eslab\s*qol|yozib\s*ol|o'rgan)/, "bu buyruqni yod ol"],
    [/\bmen\s*shunday\s*ataman\b/, "men shunday ataman"],
    [/\b(?:bu|shu)\s*buyruq\w*\s*(?:ni)?\s*(?:esda|xotira)\w*\s*(?:ga)?\s*(?:saqla|tut|ol)/, "bu buyruqni xotiraga saqla"],
  ],
  watch_change: [
    [/\b(?:o'zing\s*)?qarab\s*tur\w*\s*,?\s*(?:o'zgarsa|bo'lsa|kelsa)\s*ayt/, "o'zing qarab tur, o'zgarsa ayt"],
    [/\bkuzatib\s*tur\w*\s*(?:va)?\s*(?:ayt|xabar)/, "kuzatib tur va ayt"],
    [/\bo'zgarish\w*\s*(?:ni|lar)?\s*(?:bo'lsa)?\s*(?:kuzat|xabar\s*ber)/, "o'zgarishlarni kuzat"],
  ],
  system_language: [
    [/\btizim\s*til\w*\s*(?:ni)?\s*(?:o'zgartir|almashtir|qil)/, "tizim tilini o'zgartir"],
    [/\bmac\w*\s*(?:ni)?\s*(?:o'zbek|rus|ingliz)\w*\s*til\w*\s*(?:ga)?\s*(?:o'tkaz|qil)/, "macni o'zbek tiliga o'tkaz"],
    [/\btil\w*\s*(?:ni)?\s*(?:ingliz|rus|o'zbek)\w*\s*(?:cha)?\s*(?:ga)?\s*(?:o'zgartir|qil|o'tkaz)/, "tilni inglizchaga o'zgartir"],
  ],
  keyboard_speed: [
    [/\bklaviatura\w*\s*(?:ning)?\s*tezlig\w*\s*(?:ni)?\s*(?:oshir|kamaytir|sozla|o'zgartir)/, "klaviatura tezligini oshir"],
    [/\btakrorlash\s*tezlig\w*/, "takrorlash tezligini sozla"],
    [/\btugma\w*\s*(?:ning)?\s*takror\w*\s*(?:ni)?\s*(?:oshir|sozla|kamaytir)/, "tugma takrorini oshir"],
  ],
  hotkey_change: [
    [/\bqisqartmaga\s+tugma\s+biriktir\w*/, "qisqartmaga tugma biriktir"],
    [/\b(?:hotkey|hot\s*key|qisqartma\s*tugma)\w*\s*(?:ni)?\s*(?:o'zgartir|almashtir|sozla)/, "hotkeyni o'zgartir"],
    [/\btugma\s*(?:lar)?\s*(?:birikma|kombinatsiya)\w*\s*(?:ni)?\s*o'zgartir/, "tugma birikmasini o'zgartir"],
    [/\b(?:tezkor|qisqa)\s*tugma\w*\s*(?:ni|larni)?\s*(?:sozla|o'zgartir)/, "tezkor tugmalarni sozla"],
  ],
  dock_position: [
    [/\bdock\w*\s*(?:ni)?\s*(?:chap|o'ng|past|yuqori)\w*\s*(?:ga|tomonga)?\s*(?:olib\s*qo'y|qo'y|sur|o'tkaz)/, "dockni chapga olib qo'y"],
    [/\bdok\w*\s*(?:ni)?\s*(?:chap|o'ng)\w*\s*(?:ga)?\s*(?:qo'y|sur)/, "dokni o'ngga qo'y"],
    [/\bdock\w*\s*(?:ning)?\s*(?:joy|o'rn)\w*\s*(?:ini|ni)?\s*(?:o'zgartir|almashtir)/, "dockning joyini o'zgartir"],
  ],
  autocorrect_off: [
    [/\bavtomatik\s*(?:to'g'rila|tuzat)\w*\s*(?:ni)?\s*o'chir/, "avtomatik to'g'rilashni o'chir"],
    [/\bavtokorrek\w*|\bautocorrect\w*/, "autocorrectni o'chir"],
    [/\bimlo\s*(?:ni)?\s*to'g'rila\w*\s*(?:ni)?\s*o'chir/, "imlo to'g'rilashni o'chir"],
  ],
  mouse_speed: [
    [/\b(?:sichqoncha|mishka|trekpad|trackpad)\w*\s*(?:ning)?\s*tezlig\w*\s*(?:ni)?\s*(?:sozla|oshir|kamaytir|o'zgartir)/, "sichqoncha tezligini sozla"],
    [/\bkursor\s*(?:ning)?\s*tezlig\w*\s*(?:ni)?\s*(?:sozla|oshir|kamaytir)/, "kursor tezligini oshir"],
    [/\b(?:sichqoncha|trekpad|trackpad)\w*\s*(?:ni)?\s*(?:sezgir|tez)\w*\s*(?:roq)?\s*qil/, "sichqonchani sezgirroq qil"],
  ],
  screentime_limit: [
    [/\bekran\s*vaqt\w*\s*(?:ni)?\s*(?:chekla|cheklab\s*qo'y|belgila)/, "ekran vaqtini cheklab qo'y"],
    [/\bdastur\w*\s*(?:ga)?\s*vaqt\s*chekl\w*/, "dasturga vaqt cheklovi qo'y"],
    [/\bekran\s*vaqt\w*\s*(?:ga)?\s*(?:limit|chegara)\w*\s*(?:ni)?\s*(?:qo'y|belgila)/, "ekran vaqtiga limit qo'y"],
  ],
  iphone_mirror: [
    [/\biphone\s+ekranini\s+macda\s+ko'rsat\w*/, "iphone ekranini macda ko'rsat"],
    [/\biphone\w*\s*(?:ni)?\s*(?:ekran\w*\s*(?:ga|da)?\s*)?(?:chiqar|ko'rsat|ulash|ulab\s*ber)/, "iphone'ni ekranga chiqar"],
    [/\biphone\s*mirror\w*/, "iphone mirroring och"],
    [/\btelefon\w*\s*(?:ni)?\s*(?:mac|komputer|kompyuter)\w*\s*(?:ga)?\s*(?:chiqar|ko'rsat|ulash)/, "telefonni macga chiqar"],
  ],
  ipad_sidecar: [
    [/\bipad\w*\s*(?:ni)?\s*(?:ikkinchi)?\s*monitor\w*\s*(?:qil|sifatida)/, "ipad'ni ikkinchi monitor qil"],
    [/\bsidecar\w*/, "sidecar yoq"],
    [/\bipad\w*\s*(?:ni)?\s*(?:ekran|monitor)\w*\s*(?:qilib)?\s*(?:ulash|ulab\s*ber|foydalan)/, "ipadni monitor qilib ulab ber"],
  ],
  watch_unlock: [
    [/\bwatch\w*\s*(?:bilan)?\s*(?:qulf\w*\s*(?:ni)?\s*)?(?:och|ochadigan)/, "watch bilan qulfni ochadigan qil"],
    [/\bsoat\w*\s*bilan\s*qulf\w*/, "soat bilan qulfni och"],
    [/\bapple\s*watch\w*\s*(?:bilan)?\s*(?:qulf|kirish)\w*/, "apple watch bilan qulf"],
  ],
  phone_file: [
    [/\b(?:telefon|iphone|ipad)\w*\s*(?:ga)?\s*(?:fayl|rasm|video|hujjat)\w*\s*(?:ni)?\s*(?:yubor|jo'nat|tashla)/, "telefonga fayl yubor"],
    [/\bairdrop\w*\s*(?:qil|bilan\s*yubor)/, "airdrop qil"],
    [/\b(?:rasm|fayl|video|hujjat)\w*\s*(?:ni)?\s*(?:telefon|iphone|ipad)\w*\s*(?:ga)?\s*(?:o'tkaz|ko'chir)/, "faylni telefonga o'tkaz"],
  ],
  icloud_upload: [
    [/\bicloud\w*\s*(?:ga)?\s*(?:yukla|tashla|ko'chir|saqla)/, "icloud'ga yukla"],
    [/\bbulut\w*\s*(?:ga)?\s*(?:saqla|joyla|yukla|tashla)/, "bulutga saqla"],
    [/\bicloud\s*drive\w*\s*(?:ga)?\s*(?:qo'y|ko'chir|saqla)/, "icloud drive ga qo'y"],
  ],
  icloud_download: [
    [/\bicloud\w*\s*(?:dan)?\s*(?:yuklab\s*ol|tushir|ol)/, "icloud'dan yuklab ol"],
    [/\bbulut\w*\s*(?:dan)?\s*(?:fayl\w*\s*(?:ni)?)?\s*(?:ol|yuklab\s*ol|tushir)/, "bulutdan faylni ol"],
    [/\bicloud\w*\s*(?:dagi)?\s*fayl\w*\s*(?:ni)?\s*(?:mahalliy|diskka)\s*(?:yukla|tushir)/, "icloud dagi faylni diskka tushir"],
  ],
  mac_share: [
    [/\bboshqa\s*mac\w*\s*(?:bilan|ga)\s*(?:fayl\w*\s*)?(?:almash|yubor|ulash|ber)/, "boshqa mac bilan fayl almash"],
    [/\bikkinchi\s*mac\w*\s*(?:ga|bilan)\s*(?:yubor|ulash|almash)/, "ikkinchi macga yubor"],
    [/\bmac\w*\s*(?:lar)?\s*(?:o'rtasida|aro)\s*(?:fayl|ma'lumot)\w*\s*(?:ni)?\s*(?:almash|yubor|ulash)/, "maclar o'rtasida fayl almash"],
  ],
  mail_count: [
    [/\b(?:bu|shu|o'tgan)\s*(?:hafta|oy|kun)\w*\s*(?:da)?\s*nechta\s*xat/, "bu hafta nechta xat keldi"],
    [/\bnechta\s*(?:yangi)?\s*(?:xat|email|pochta)\w*\s*(?:keldi|bor)/, "nechta xat keldi"],
    [/\bpochta\w*\s*(?:da)?\s*nechta\s*(?:xat|xabar)/, "pochtada nechta xat bor"],
  ],
  who_wrote_most: [
    [/\bkim\s*(?:menga)?\s*(?:ko'p|eng\s*ko'p)\s*(?:yoz|xabar|xat)/, "kim menga ko'p yozdi"],
    [/\beng\s*ko'p\s*(?:kim\s*bilan|kim)\s*(?:yozish|gaplash)/, "eng ko'p kim bilan yozishdim"],
    [/\beng\s*ko'p\s*(?:xat|xabar)\w*\s*(?:ni)?\s*kim\s*(?:yoz|yubor)/, "eng ko'p xabarni kim yozdi"],
  ],
  time_in_app: [
    [/\b(?:bugun|kecha|bu\s*hafta)\w*\s*qancha\s*vaqt\s*\w*\s*(?:da)?\s*o'tir/, "bugun qancha vaqt chromeda o'tirdim"],
    [/\bqancha\s*vaqt\s*(?:ishlat|o'tir|sarfla)\w*/, "qancha vaqt ishlatdim"],
    [/\b(?:telegram|chrome|instagram|youtube|premiere|safari)\w*\s*(?:da)?\s*qancha\s*(?:vaqt|soat)/, "telegramda qancha vaqt o'tdi"],
  ],
  most_used_app: [
    [/\beng\s*(?:ko'p|zo'r)\s*ishlat(?:gan|adigan)\s*dastur/, "eng ko'p ishlatgan dasturim qaysi"],
    [/\bqaysi\s*dastur\w*\s*(?:da)?\s*(?:ko'p|eng\s*ko'p)\s*(?:vaqt|o'tir)/, "qaysi dasturda ko'p vaqt o'tdi"],
    [/\bko'p\s*(?:vaqt)?\s*(?:ishlat|band)\w*\s*dastur\w*/, "ko'p ishlatgan dastur"],
  ],
  files_created: [
    [/\bqancha\s*(?:ta)?\s*fayl\w*\s*(?:ni)?\s*(?:yarat|yoz|saqla)/, "qancha fayl yaratdim"],
    [/\bnechta\s*fayl\w*\s*(?:yarat|qo'sh)/, "nechta fayl yaratdim"],
    [/\bbugun\s*(?:qancha|nechta)\s*(?:ta)?\s*(?:fayl|hujjat)\w*/, "bugun nechta fayl"],
  ],
  month_compare: [
    [/\b(?:o'tgan|oldingi)\s*(?:oy|hafta)\w*\s*(?:ga)?\s*nisbatan/, "o'tgan oyga nisbatan qanday ishladim"],
    [/\b(?:oy|hafta)\w*\s*(?:ni|larni)?\s*taqqosla/, "oylarni taqqosla"],
    [/\bo'tgan\s*(?:oy|hafta)\w*\s*(?:ga)?\s*qaraganda/, "o'tgan oyga qaraganda qanday"],
  ],
  feel_sad: [
    [/^\s*xafa\s*bo'ldim\s*$/, "xafa bo'ldim"],
    [/\b(?:charchadim|zerikdim|kayfiyat\w*\s*yo'q|xafaman)\b/, "charchadim"],
    [/\bruhim\s*tushdi|\bko'nglim\s*(?:to'lmadi|xira)/, "ruhim tushdi"],
  ],
  take_break_talk: [
    [/\b(?:biroz|bir\s*oz|sal)\s*dam\s*ola(?:man|y)/, "biroz dam olaman"],
    [/\bdam\s*ola(?:man|y)\s*$/, "dam olaman"],
    [/\b(?:bir\s*oz|biroz)\s*nafas\s*ola/, "biroz nafas olaman"],
  ],
  good_mood: [
    [/\b(?:bugun)?\s*kayfiyat\w*\s*(?:im)?\s*yaxshi/, "bugun kayfiyatim yaxshi"],
    [/\bzo'r\s*kayfiyat\w*/, "zo'r kayfiyatdaman"],
    [/\bo'zimni\s*yaxshi\s*his\s*qil/, "o'zimni yaxshi his qilyapman"],
  ],
  you_upset_me: [
    [/\bmeni\s*xafa\s*qil(?:dingiz|ding)/, "meni xafa qildingiz"],
    [/\bnoto'g'ri\s*qil(?:dingiz|ding)\b/, "noto'g'ri qilding"],
    [/\branjit\w*\s*(?:ding|dingiz)/, "ranjitding"],
  ],
  how_we_work: [
    [/\bqanday\s*(?:ko'rinishda|tarzda|yo'sinda)\s*ishlaymiz/, "qanday ko'rinishda ishlaymiz"],
    [/\bqanday\s*ishlaymiz\s*$/, "qanday ishlaymiz"],
    [/\bqanday\s*(?:foydalan|ishlat)\w*\s*(?:aman|amiz|sa)/, "qanday foydalanaman"],
  ],
  lets_talk: [
    [/^\s*gaplasha(?:ymi|ylik|miz)\s*\??\s*$/, "gaplashaymi"],
    [/\bsuhbatlasha(?:ymi|ylik)\b/, "suhbatlashaymi"],
    [/\bbir\s*oz\s*gaplash\w*/, "bir oz gaplashamiz"],
  ],
  other_file: [
    [/\b(?:u|o'sha|bu)\s*fayl\w*\s*(?:ni)?\s*emas\s*,?\s*boshqa/, "u faylni emas, boshqasini"],
    [/\bboshqa\s*fayl\w*\s*(?:ni|ga)?\s*(?:qil|yoz|ol)/, "boshqa faylga yoz"],
    [/\bbu\s*emas\s*,?\s*(?:boshqa|o'sha)\s*(?:fayl|rasm|hujjat)/, "bu emas, boshqa fayl"],
  ],
  previous_version: [
    [/\bkechagi\s+versiyasini\s+qaytar\w*/, "bu faylning kechagi versiyasini qaytar"],
    [/\boldingi\s+variantini\s+och\w*/, "hujjatning oldingi variantini och"],
    [/\bversiyalar\s+tarixi\w*/, "versiyalar tarixini ko'rsat shu hujjatning"],
    [/\bzaxiradagi\s+\S+\s+qaytar\w*/, "zaxiradagi rasmni qaytarib ber"],
    [/\b(?:oldingi|avvalgi|eski)\s*(?:variant|holat|nusxa|versiya)\w*\s*(?:ga)?\s*(?:qaytar|qayt|tikla)/, "oldingi variantga qaytar"],
    [/\bo'zgarish\w*\s*(?:ni|larni)?\s*bekor\s*qil/, "o'zgarishlarni bekor qil"],
    [/\b(?:eski|avvalgi)\s*(?:holat|nusxa)\w*\s*(?:ni)?\s*(?:tikla|qaytar|ber)/, "eski nusxani tikla"],
  ],
  keep_change: [
    [/\b(?:uni|buni|o'shani)\s*qoldir\w*\s*,?\s*(?:buni|uni|boshqasini)\s*o'zgartir/, "uni qoldir, buni o'zgartir"],
    [/\bfaqat\s*(?:shu|bu)\s*joy\w*\s*(?:ni)?\s*o'zgartir/, "faqat shu joyini o'zgartir"],
    [/\bqolgan\w*\s*(?:ini|ni)?\s*(?:o'zgartirma|tegma)/, "qolganini o'zgartirma"],
  ],
  remove_extra: [
    [/\bortiqcha\s*(?:qism|joy|so'z|gap)\w*\s*(?:ni)?\s*(?:olib\s*tashla|o'chir|chiqar)/, "ortiqcha qismini olib tashla"],
    [/\bkeraksiz\s*(?:qism|so'z|joy|gap)\w*\s*(?:ni|larni)?\s*(?:o'chir|olib\s*tashla)/, "keraksiz so'zlarni o'chir"],
    [/\bortiqcha\s*(?:bo'sh\s*joy|probel|qator)\w*\s*(?:ni|larni)?\s*(?:o'chir|tozala)/, "ortiqcha bo'sh joylarni o'chir"],
  ],
  rewrite_part: [
    [/\b(?:shu|bu|o'sha)\s*joy\w*\s*(?:ni)?\s*qayta\s*yoz/, "shu joyini qayta yoz"],
    [/\bbu\s*(?:gap|jumla|qism)\w*\s*(?:ni)?\s*qayta\s*(?:yoz|tuz)/, "bu jumlani qayta yoz"],
    [/\b(?:shu|bu)\s*(?:paragraf|bo'lim|abzas)\w*\s*(?:ni)?\s*(?:qayta\s*yoz|o'zgartir)/, "shu paragrafni qayta yoz"],
  ],
  do_something: [
    [/^\s*nimadir\s*qil\w*\s*$/, "nimadir qil"],
    [/\bbir\s*(?:nima|narsa)\s*qil\w*\s*$/, "bir narsa qil"],
    [/^\s*(?:biror|bir)\s*ish\s*qil\w*\s*$/, "bir ish qil"],
  ],
  you_decide: [
    [/\byakuniy\s+qaror\s+qil\b/, "yakuniy qaror qil o'zing"],
    [/\bsen\s+bo'lsang\s+nima\b/, "sen bo'lsang nima qilarding"],
    [/\bbilmadim\s*,?\s*o'zing\s*(?:ko'r|qara|bil|hal\s*qil)/, "bilmadim, o'zing ko'r"],
    [/\bo'zing\s*bil\w*\s*$/, "o'zing bilasan"],
    [/\bbilmayman\s*,?\s*o'zing\b/, "bilmayman, o'zing"],
  ],
  make_easier: [
    [/\b(?:shu|bu)\s*ish\w*\s*(?:ni)?\s*osonlashtir/, "shu ishni osonlashtir"],
    [/\bosonroq\s*(?:yo'l|usul)\w*/, "osonroq yo'li bormi"],
    [/\b(?:buni|shuni)\s*(?:soddalashtir|yengillashtir)/, "buni soddalashtir"],
  ],
  what_should_i_do: [
    [/\bnima\s*qilsam\s*(?:yaxshi|bo'ladi|to'g'ri)/, "nima qilsam yaxshi bo'ladi"],
    [/\bmenga\s*nima\s*(?:maslahat|tavsiya)/, "menga nima maslahat berasan"],
    [/\bnimadan\s*boshlasam/, "nimadan boshlasam"],
  ],
  up_to_you: [
    [/\bo'zing(?:ga)?\s*qarab\s*qil/, "o'zingga qarab qil"],
    [/\bqanday\s*to'g'ri\s*bo'lsa\s*(?:shunday)?\s*qil/, "qanday to'g'ri bo'lsa shunday qil"],
    [/\bo'zing\s*bilganingni\s*qil/, "o'zing bilganingni qil"],
  ],
  what_options: [
    [/\bqanday\s*variant\w*\s*(?:i)?\s*bor/, "qanday varianti bor"],
    [/\bqanday\s*yo'l(?:lar)?\s*(?:i)?\s*bor/, "qanday yo'llari bor"],
    [/\bimkoniyat\w*\s*(?:lar)?\s*(?:i)?\s*(?:qanday|nima)/, "imkoniyatlari qanday"],
  ],
  start_it: [
    [/^\s*boshlab\s*ber\w*\s*$/, "boshlab ber"],
    [/\bboshla(?:b\s*ber|ver)\w*\s*$/, "boshlaver"],
    [/\bishni\s*boshla\w*\s*$/, "ishni boshla"],
  ],
  tidy_up: [
    [/\btozalashdan\s+oldin\b/, "tozalashdan oldin nimalarni o'chirishini ko'rsat"],
    [/\bnima\s+o'chirsam\s+bo'ladi\b/, "nima o'chirsam bo'ladi joy uchun"],
    [/^\s*tartibga\s*keltir\w*\s*$/, "tartibga keltir"],
    [/\btartib\w*\s*(?:ga)?\s*(?:keltir|sol)\w*/, "tartibga sol"],
    [/\b(?:ish\s*stol|papka|fayl)\w*\s*(?:ni|larni)?\s*tartib\w*\s*(?:ga)?\s*(?:keltir|sol)/, "ish stolini tartibga keltir"],
  ],
  speed_up_work: [
    [/\bish\w*\s*(?:ni)?\s*tezlashtir/, "ishni tezlashtir"],
    [/\btezroq\s*ishla\w*\s*$/, "tezroq ishla"],
    [/\bjarayon\w*\s*(?:ni)?\s*tezlashtir/, "jarayonni tezlashtir"],
  ],
  update_node: [
    [/\b(?:node|npm|yarn|brew|python3?|git)\w*\s*(?:ni)?\s*(?:yangila|update|upgrade)\w*/, "nodeni yangila"],
    [/\btizim\w*\s*(?:dagi)?\s*(?:node|npm|brew)\w*\s*(?:ni)?\s*(?:yangila|update)/, "tizimdagi brewni yangila"],
    [/\bversiya\w*\s*(?:ni)?\s*(?:eng)?\s*(?:yangi|oxirgi)\w*\s*(?:ga)?\s*(?:ko'tar|yangila)/, "versiyani eng yangisiga ko'tar"],
  ],
  list_with_command: [
    [/\bbuyruq\s*(?:bilan|orqali)\s*(?:ko'rsat|ber|chiqar|ayt)/, "shu papkada nima borligini buyruq bilan ko'rsat"],
    [/\bterminal\w*\s*(?:da|orqali)\s*(?:ro'yxat|papka)\w*\s*(?:ni)?\s*(?:chiqar|ko'rsat)/, "terminalda ro'yxat chiqar"],
    [/\bls\s*-?\s*la?\b|\bpwd\b/, "ls -la qil"],
  ],
  env_var: [
    [/\bmuhit\s*o'zgaruvchi\w*/, "muhit o'zgaruvchisini qo'sh"],
    [/\benv\s*(?:o'zgaruvchi|variable|var)\w*|\bexport\s+[A-Z_]{3,}/, "env variable qo'sh"],
    [/\bzshrc\w*|\bbashrc\w*/, "zshrcga qo'sh"],
  ],
  split_windows: [
    [/\boyna\w*\s*(?:ni|larni)?\s*ikkiga\s*bo'l/, "oynalarni ikkiga bo'lib qo'y"],
    [/\byonma\s*-?\s*yon\s*qo'y\w*/, "yonma-yon qo'y"],
    [/\bekran\w*\s*(?:ni)?\s*ikkiga\s*bo'l/, "ekranni ikkiga bo'l"],
  ],
  place_two_apps: [
    [/\b\w+(?:ni|ni)\s*chap\w*\s*,?\s*\w+(?:ni)?\s*o'ng\w*\s*(?:ga|tomonga)?\s*qo'y/, "premierni chapga, chromeni o'ngga qo'y"],
    [/\b(?:chap|o'ng)\s*tomonga\s*\w+\s*(?:ni)?\s*(?:qo'y|joyla|sur)/, "chap tomonga chromeni qo'y"],
    [/\b(?:ikki|ikkita)\s*dastur\w*\s*(?:ni)?\s*(?:chap|o'ng)\w*\s*(?:ga)?\s*(?:joyla|qo'y|taqsimla)/, "ikki dasturni chapga qo'y"],
  ],
  keep_needed: [
    [/\bfaqat\s*(?:kerakli|zarur)\w*\s*oyna\w*\s*(?:ni|larni)?\s*qoldir/, "faqat kerakli oynalarni qoldir"],
    [/\bkeraksiz\s*oyna\w*\s*(?:ni|larni)?\s*(?:yig'|yop)/, "keraksiz oynalarni yig'"],
    [/\bqolgan\s*oyna\w*\s*(?:ni|larni)?\s*(?:yig'|yop|yashir)/, "qolgan oynalarni yig'"],
  ],
  where_is_file: [
    [/\b(?:shu|bu|o'sha)\s*(?:rasm|fayl|hujjat|video|papka)\w*\s*qaysi\s*(?:papka|joy|yer)/, "shu rasm qaysi papkada"],
    [/\b(?:fayl|rasm|hujjat)\w*\s*qayerda\s*(?:turibdi|saqlangan|yotibdi)/, "fayl qayerda turibdi"],
    [/\bqaysi\s*papkada\s*(?:turibdi|saqlangan|bor|yotibdi)/, "qaysi papkada turibdi"],
  ],
  newest_download: [
    [/\byuklanma\w*\s*(?:dan|da)?\s*(?:eng)?\s*yangi\s*fayl/, "yuklanmalardan eng yangi faylni ber"],
    [/\beng\s*(?:yangi|oxirgi)\s*(?:yuklangan|tushgan)\s*fayl/, "eng oxirgi yuklangan fayl"],
    [/\boxirgi\s*yuklab\s*ol(?:gan|ingan)\s*fayl/, "oxirgi yuklab olgan fayl"],
  ],
  remind_after: [
    [/\b(?:yarim\s*soat|bir\s*soat|\d+\s*(?:daqiqa|minut|soat))\w*\s*(?:dan)?\s*keyin\s*(?:ayt|eslat|xabar)/, "yarim soatdan keyin ayt"],
    [/\bbir\s*ozdan\s*keyin\s*(?:eslat|ayt)/, "bir ozdan keyin eslat"],
    [/\b(?:ertalab|kechqurun|kechroq)\s*(?:menga)?\s*(?:eslat|ayt)\w*/, "kechroq menga eslat"],
  ],


  claude_task: [
    [/\bclaude\s*(?:code)?\w*\s*(?:bilan|ga)\s*[^.!?]{0,40}\s*(?:tekshir|yoz|tuzat|qil|bajar)/, "claude code bilan shu papkani tekshir"],
    [/\b(?:kod|loyiha|papka)\w*\s*(?:ni)?\s*claude\w*\s*(?:ga|bilan)/, "loyihani claudega ber"],
    [/\bclaude\s+code\s+(?:task|run)\b/, "claude code task"],
  ],

  // ================= 1.24.0 iboralari =================
  word_doc: [
    [/\bword\w*\s*(?:da|ga|dan)?\s*(?:yangi\s*)?hujjat\w*\s*(?:ni)?\s*(?:och|yasa|yarat|tayyorla)/, 'wordda yangi hujjat och'],
    [/\bword\s*fayl\w*\s*(?:ni)?\s*(?:yasa|yarat|och)/, 'word fayl yasa'],
    [/\bmatn\s*hujjat\w*\s*(?:ni)?\s*(?:yasa|yarat|tayyorla)/, 'matn hujjati yarat'],
    [/\bdocx\s*(?:fayl\w*)?\s*(?:ni)?\s*(?:yasa|yarat)/, 'docx yasa'],
  ],
  excel_sheet: [
    [/\bexcel\w*\s*(?:da|ga)?\s*jadval\w*\s*(?:ni)?\s*(?:yasa|yarat|tuz|tayyorla)/, 'excelda jadval yasa'],
    [/\bjadval\s*(?:qilib)?\s*(?:ni)?\s*(?:yasa|yarat|tuz)\w*/, 'jadval yasa'],
    [/\bcsv\s*(?:fayl\w*)?\s*(?:ni)?\s*(?:yasa|yarat|tayyorla)/, 'csv yasa'],
    [/\bexcel\s*fayl\w*\s*(?:ni)?\s*(?:yasa|och)/, 'excel fayl yasa'],
  ],
  make_slides: [
    [/\btaqdimot\w*\s*(?:ni)?\s*(?:tayyorla|yasa|yarat|tuz|qil)/, 'taqdimot tayyorlab ber'],
    [/\bprezentatsiya\w*\s*(?:ni)?\s*(?:tayyorla|yasa|qil)/, 'prezentatsiya qil'],
    [/\bslayd\w*\s*(?:lar)?\s*(?:ni)?\s*(?:tayyorla|yasa|yarat)/, 'slaydlar yasa'],
    [/\bkeynote\w*\s*(?:da|ga)?\s*(?:yangi\s*)?(?:taqdimot|fayl)/, 'keynoteda taqdimot'],
  ],
  add_chart: [
    [/\bdiagramma\s+qil\w*/, "oylik sarflarimni diagramma qil"],
    [/\bdiagramma\w*\s*(?:ni)?\s*(?:qo'sh|yasa|chiz|qur)/, 'bu jadvalga diagramma qo\'sh'],
    [/\bgrafik\w*\s*(?:ni)?\s*(?:qo'sh|chiz|yasa)/, 'grafik chiz'],
    [/\bchart\s*(?:ni)?\s*(?:qo'sh|yasa)/, 'chart qo\'sh'],
    [/\bdoira\s*diagramma/, 'doira diagramma yasa'],
  ],
  add_signature: [
    [/\bimzo\w*\s*(?:ni|mni)?\s*(?:hujjat\w*\s*(?:ga)?\s*)?(?:qo'y|joyla|sol|tashla)/, 'imzomni hujjatga qo\'y'],
    [/\bimzo\s*(?:chek|qo'yish)\w*/, 'imzo chekish'],
    [/\bpdf\w*\s*(?:ga|ni)?\s*imzo/, 'pdfga imzo qo\'y'],
  ],
  page_numbers: [
    [/\bsahifa\s*raqam\w*\s*(?:ni|larini)?\s*(?:qo'sh|qo'y|joyla)/, 'sahifa raqamlarini qo\'sh'],
    [/\braqamla\w*\s*sahifa/, 'raqamlangan sahifa qil'],
    [/\bnumeratsiya\w*\s*(?:ni)?\s*(?:qo'sh|qo'y)/, 'numeratsiya qo\'sh'],
  ],
  two_columns: [
    [/\bikki\s*ustun\w*\s*(?:ga)?\s*(?:bo'l|ajrat|qil)/, 'hujjatni ikki ustunga bo\'l'],
    [/\bustun\w*\s*(?:ga)?\s*bo'l\w*/, 'ustunga bo\'l'],
    [/\bikkita\s*ustun/, 'ikkita ustun qil'],
  ],
  cook_today: [
    [/\bbugun\s*nima\s*pishir/, 'bugun nima pishirsam'],
    [/\bnima\s*(?:ovqat\s*)?(?:pishir|tayyorla)\w*\s*(?:sam|aylik)/, 'nima pishiraylik'],
    [/\bovqat\w*\s*(?:ga)?\s*(?:fikr|g'oya|variant)/, 'ovqatga variant ber'],
  ],
  find_recipe: [
    [/\bmasalliqlardan\s+nima\s+pishir\w*/, "shu masalliqlardan nima pishirsa bo'ladi"],
    [/\btez\s+tayyorlanadigan\s+taom\w*/, "tez tayyorlanadigan taom ayt yarim soatda"],
    [/\bvegetarian\s+variant\w*/, "vegetarian variantini top shu taomning"],
    [/\bretsept\w*\s*(?:ini|ni)?\s*(?:top|qidir|ayt|ber)/, 'osh retseptini top'],
    [/\bqanday\s*(?:pishiriladi|tayyorlanadi)/, 'qanday pishiriladi'],
    [/\bretsept\w*\s*(?:ini)?\s*(?:ko'rsat|chiqar)/, 'retseptini ko\'rsat'],
  ],
  market_price: [
    [/\bbozor\w*\s*(?:da|dagi)?\s*\w*\s*qancha/, 'bozorda kartoshka qancha'],
    [/\bnarx\w*\s*(?:i|ini)?\s*qancha\b/, 'narxi qancha'],
    [/\bqanchadan\s*(?:sotil|turibdi)/, 'qanchadan sotiladi'],
  ],
  nearby_place: [
    [/\byaqin\s*(?:atrof\w*|joy\w*)?\s*(?:da|dagi)?\s*\w*\s*bor\s*mi/, 'yaqin atrofda dorixona bormi'],
    [/\byonimda\s*\w*\s*(?:bor|qayerda)/, 'yonimda dorixona bor'],
    [/\beng\s*yaqin\s*\w+\s*(?:ni)?\s*(?:top|ko'rsat|qayerda)/, 'eng yaqin dorixonani top'],
  ],
  visa_info: [
    [/\bviza\s+kerakmi\b/, "viza kerakmi turkiyaga"],
    [/\bviza\w*\s*(?:uchun|ga)?\s*nima\s*kerak/, 'viza uchun nima kerak'],
    [/\bviza\w*\s*(?:ni)?\s*(?:qanday|qayerdan)\s*(?:ol|and)/, 'vizani qanday olaman'],
    [/\bviza\s*(?:talab|shart)\w*/, 'viza talablari'],
  ],
  show_route: [
    [/\byo'l\s*xarita\w*\s*(?:ni)?\s*(?:ko'rsat|och|ber)/, 'yo\'l xaritasini ko\'rsat'],
    [/\bmarshrut\w*\s*(?:ni)?\s*(?:ko'rsat|och|tuz)/, 'marshrutni ko\'rsat'],
    [/\bqanday\s*bor(?:aman|ish\w*|sam|amiz)/, 'qanday boraman'],
  ],
  flight_time: [
    [/\bsamolyot\w*\s*(?:ni)?\s*qachon\s*(?:uch|jo'na)/, 'samolyot qachon uchadi'],
    [/\bparvoz\w*\s*(?:ni|ining)?\s*(?:vaqt\w*|jadval\w*)/, 'parvoz jadvali'],
    [/\bchipta\w*\s*(?:ni)?\s*(?:narx\w*|qancha)/, 'chipta narxi qancha'],
  ],
  packing_list: [
    [/\bsayohat\w*\s+(uchun\s+)?nimalarni\s+olish\w*/, "sayohat uchun nimalarni olishim kerak ro'yxat"],
    [/\bchemodan\w*\s*(?:ga)?\s*nima\s*(?:ol|kerak)/, 'chemodanga nima olishim kerak ro\'yxat qil'],
    [/\bsafar\w*\s*(?:ga)?\s*ro'yxat\w*\s*(?:ni)?\s*(?:qil|tuz|yoz)/, 'safarga ro\'yxat tuz'],
    [/\byuk\w*\s*(?:ni)?\s*ro'yxat/, 'yuk ro\'yxatini qil'],
  ],
  step_count: [
    [/\bqancha\s*qadam\s*(?:yur|bos)/, 'bugun qancha qadam yurdim'],
    [/\bqadam\w*\s*(?:im|imni)?\s*(?:ni)?\s*(?:ayt|ko'rsat|hisobla)/, 'qadamlarimni ko\'rsat'],
    [/\bqadam\s*hisob\w*/, 'qadam hisobi qancha'],
  ],
  eye_exercise: [
    [/\bko'z\s*mashq\w*\s*(?:ni)?\s*(?:ko'rsat|ayt|ber)/, 'ko\'z mashqini ko\'rsat'],
    [/\bko'z\w*\s*(?:im|imni)?\s*(?:uchun)?\s*(?:gimnastika|mashq)/, 'ko\'z uchun mashq'],
    [/\bko'z\w*\s*(?:im)?\s*(?:ni)?\s*dam\s*ol/, 'ko\'zim dam olsin'],
  ],
  neck_exercise: [
    [/\bbo'yin\s*mashq\w*\s*(?:ni)?\s*(?:ayt|ko'rsat|ber)/, 'bo\'yin mashqini ayt'],
    [/\bbo'yn\w*\s*(?:im|imni)?\s*(?:uchun)?\s*mashq/, 'bo\'ynim uchun mashq'],
    [/\bbel\s*mashq\w*/, 'bel mashqini ayt'],
  ],
  birthdays_list: [
    [/\btug'ilgan\s*kun\w*\s*(?:ni|larni)?\s*(?:ro'yxat|ko'rsat|ayt|chiqar)/, 'tug\'ilgan kunlarni ro\'yxat qil'],
    [/\bkim\w*\s*(?:ning)?\s*tug'ilgan\s*kun\w*\s*(?:yaqin|keladi)/, 'kimning tug\'ilgan kuni yaqin'],
    [/\btug'ilgan\s*kun\w*\s*(?:qachon|yaqinmi)/, 'tug\'ilgan kuni qachon'],
  ],
  whose_number: [
    [/\b(?:bu|shu)\s*raqam\w*\s*kim/, 'bu raqam kimning'],
    [/\braqam\w*\s*(?:ni)?\s*(?:egasi|kimga\s*tegishli)/, 'raqam egasi kim'],
    [/\bkim\s*(?:dan)?\s*qo'ng'iroq\s*qil\w*\s*(?:gan)/, 'kim qo\'ng\'iroq qilgan'],
  ],
  card_balance: [
    [/\bkarta\w*\s*(?:da|dagi)?\s*(?:pul\w*|qoldiq\w*|balans\w*)\s*(?:ni)?\s*(?:ayt|ko'rsat|qancha)/, 'kartadagi pulni ayt'],
    [/\bhisob\w*\s*(?:im|imda)?\s*qancha\s*pul/, 'hisobimda qancha pul'],
    [/\bbalans\w*\s*(?:ni|imni)?\s*(?:tekshir|ayt)/, 'balansimni tekshir'],
  ],
  pay_internet: [
    [/\b(?:internet|kommunal|telefon)\w*\s*(?:uchun)?\s*to'lov\w*\s*(?:ni)?\s*(?:qil|amalga)/, 'internet uchun to\'lov qil'],
    [/\bto'lov\w*\s*(?:ni)?\s*(?:qil|bajar|o'tkaz)/, 'to\'lovni qil'],
    [/\bpul\s*(?:ni)?\s*(?:o'tkaz|yubor)\w*/, 'pul o\'tkaz'],
  ],
  my_subscriptions: [
    [/\bqancha\s+obunam\s+bor\b/, "qancha obunam bor umumiy"],
    [/\bobunalarga\s+\S+\s+qancha\s+to'layman\b/, "obunalarga oyiga qancha to'layman"],
    [/\bqaysi\s+obunalarni\s+ishlatmayapman\b/, "qaysi obunalarni ishlatmayapman"],
    [/\bobunalar\s+ro'yxatini\s+(yoz|ko'rsat|tuz)\w*/, "obunalar ro'yxatini yozib ber"],
    [/\bobuna\w*\s*(?:lar)?\s*(?:im|imni|larimni)?\s*(?:ni)?\s*(?:ko'rsat|ayt|chiqar|tekshir)/, 'obunalarimni ko\'rsat'],
    [/\bqaysi\s*obuna\w*\s*(?:ga)?\s*(?:pul|to'l)/, 'qaysi obunaga pul to\'layapman'],
    [/\bsubscription\w*\s*(?:ni)?\s*(?:ko'rsat|tekshir)/, 'subscriptionlarni ko\'rsat'],
  ],
  split_price: [
    [/\bnarx\w*\s*(?:ni)?\s*(?:ikki|uch|to'rt)\w*\s*(?:ga)?\s*bo'l/, 'narxni ikkiga bo\'l'],
    [/\bhisob\w*\s*(?:ni)?\s*(?:teng\s*)?bo'l\w*/, 'hisobni teng bo\'l'],
    [/\bodam\w*\s*(?:ga)?\s*qancha\s*tush/, 'har odamga qancha tushadi'],
  ],
  logo_idea: [
    [/\blogo\w*\s*(?:uchun)?\s*(?:g'oya|fikr|variant|ide)/, 'logotip uchun g\'oya ber'],
    [/\blogotip\w*\s*(?:ni)?\s*(?:o'yla|tavsiya|taklif)/, 'logotip o\'ylab ber'],
    [/\bbelgi\s*(?:uchun)?\s*g'oya/, 'belgi uchun g\'oya'],
  ],
  color_code: [
    [/\brang\s*kod\w*\s*(?:ini)?\s*(?:ayt|ber|ko'rsat)/, 'rang kodini ayt'],
    [/\bhex\s*(?:kod\w*)?\s*(?:ini)?\s*(?:ayt|ber)/, 'hex kodini ber'],
    [/\brgb\s*(?:qiymat\w*|kod\w*)/, 'rgb qiymatini ayt'],
  ],
  font_advice: [
    [/\bshrift\w*\s*(?:ni)?\s*tavsiya/, 'shrift tavsiya qil'],
    [/\bqaysi\s*shrift\w*\s*(?:ni)?\s*(?:ishlat|tanla|yax)/, 'qaysi shriftni ishlataman'],
    [/\bfont\s*(?:ni)?\s*(?:tavsiya|taklif)/, 'font tavsiya qil'],
  ],
  pick_hashtag: [
    [/\bhashtag\w*\s*(?:lar)?\s*(?:ni)?\s*(?:tanla|ber|yoz|top)/, 'hashtag tanla'],
    [/\bxeshteg\w*\s*(?:lar)?\s*(?:ni)?\s*(?:ber|yoz)/, 'xeshteglar ber'],
    [/\bteg\w*\s*(?:lar)?\s*(?:ni)?\s*(?:tanla|ber)\w*\s*(?:post|reels)?/, 'teglar ber'],
  ],
  video_script: [
    [/\b(?:video|reels|roliq)\w*\s*(?:uchun)?\s*ssenariy\w*\s*(?:ni)?\s*(?:yoz|tuz|tayyorla)/, 'video uchun ssenariy yoz'],
    [/\bssenariy\w*\s*(?:ni)?\s*(?:yoz|tuz|tayyorla)/, 'ssenariy yoz'],
    [/\bgapir\w*\s*matn\w*\s*(?:ni)?\s*(?:yoz|tuz|tayyorla)/, 'gapiradigan matn yoz'],
  ],
  title_options: [
    [/\bsarlavha\w*\s*(?:variant\w*)?\s*(?:lar)?\s*(?:ni)?\s*(?:ber|yoz|tanla|o'yla)/, 'sarlavha variantlarini ber'],
    [/\bnom\s*(?:variant\w*|lar)\s*(?:ni)?\s*ber/, 'nom variantlarini ber'],
    [/\bzagolovok\w*\s*(?:ni)?\s*(?:ber|yoz)/, 'zagolovok ber'],
  ],
  screen_color: [
    [/\bekran\w*\s*(?:da|dagi)?\s*rang\w*\s*(?:ni)?\s*(?:ol|ayt|top|tanla)/, 'ekrandagi rangni ol'],
    [/\b(?:shu|bu)\s*rang\w*\s*(?:ni)?\s*(?:ol|aniqla|ayt)/, 'shu rangni aniqla'],
    [/\bpipetka\w*/, 'pipetka bilan rangni ol'],
    [/\b(?:kursor|sichqoncha)\s*(?:ostidagi|turgan|tagidagi)?\s*rang\w*/, 'kursor ostidagi rangni ayt'],
  ],
  banner_size: [
    [/\bbanner\w*\s*(?:ning)?\s*o'lcham\w*\s*(?:ini)?\s*(?:ayt|ber|qancha)/, 'banner o\'lchamini ayt'],
    [/\bqanday\s*o'lcham\w*\s*(?:da)?\s*(?:qil|yasa)/, 'qanday o\'lchamda qilaman'],
    [/\bpost\s*o'lcham\w*/, 'post o\'lchami qancha'],
  ],
  reels_idea: [
    [/\breels\w*\s*(?:uchun)?\s*(?:g'oya|ide|fikr|variant)/, 'reels uchun g\'oya ber'],
    [/\bkontent\s*(?:uchun)?\s*(?:g'oya|fikr|reja)/, 'kontent uchun g\'oya ber'],
    [/\bnima\s*haqida\s*video\s*(?:ol|qil)/, 'nima haqida video olaman'],
  ],
  write_essay: [
    [/\breferat\w*\s*(?:ni)?\s*(?:yoz|tayyorla|tuz)/, 'referat yozib ber'],
    [/\bmaqola\w*\s*(?:ni)?\s*(?:yoz|tayyorla)/, 'maqola yozib ber'],
    [/\bessay\w*\s*(?:ni)?\s*(?:yoz|tayyorla)/, 'essay yoz'],
    [/\binsho\w*\s*(?:ni)?\s*(?:yoz|tuz)/, 'insho yoz'],
  ],
  solve_problem: [
    [/\b(?:bu|shu)\s*masala\w*\s*(?:ni)?\s*yech/, 'bu masalani yech'],
    [/\bmisol\w*\s*(?:ni|larni)?\s*(?:yech|ishla)/, 'misolni yech'],
    [/\btenglama\w*\s*(?:ni)?\s*yech/, 'tenglamani yech'],
  ],
  spell_check: [
    [/\bso'zni\s+almashtir\w*\s+xato\w*/, "so'zni almashtir xatoni to'g'risiga"],
    [/\bxatodan\s+tozalab\s+qayta\s+yoz\w*/, "xatodan tozalab qayta yoz"],
    [/\bxatolarini\s+to'g'irlab\s+ber\w*/, "xatolarini to'g'irlab ber"],
    [/\bimlo\s*xato\w*\s*(?:im|imni|larimni)?\s*(?:ni)?\s*(?:ko'rsat|top|tekshir|tuzat)/, 'imlo xatolarimni ko\'rsat'],
    [/\bxato\w*\s*(?:lar)?\s*(?:ini)?\s*tekshir\w*\s*(?:matn|yozuv)?/, 'matndagi xatolarni tekshir'],
    [/\bto'g'ri\s*yozilgan\w*\s*mi/, 'to\'g\'ri yozilganmi'],
  ],
  make_sentence: [
    [/\b(?:ingliz|rus|turk|arab)\w*\s*(?:tilida|cha)\s*gap\s*tuz/, 'ingliz tilida gap tuz'],
    [/\bgap\s*(?:lar)?\s*tuz\w*\s*(?:ber|chi)?/, 'gap tuzib ber'],
    [/\bmisol\s*gap\w*\s*(?:ni)?\s*(?:ber|yoz)/, 'misol gaplar ber'],
  ],
  flashcards: [
    [/\bkartochka\w*\s*(?:lar)?\s*(?:ni)?\s*(?:qil|yasa|tayyorla|tuz)/, 'yod olishim uchun kartochka qil'],
    [/\byod\s*ol\w*\s*(?:ish|im)?\s*(?:uchun)?\s*(?:kartochka|ro'yxat)/, 'yod olish uchun kartochka'],
    [/\bflashcard\w*/, 'flashcard qil'],
  ],
  exam_plan: [
    [/\bimtihon\w*\s*(?:ga)?\s*(?:tayyorlanish)?\s*reja\w*/, 'imtihonga tayyorlanish rejasi'],
    [/\btayyorlanish\s*reja\w*\s*(?:ni)?\s*(?:tuz|qil|yoz)/, 'tayyorlanish rejasini tuz'],
    [/\bo'qish\s*reja\w*\s*(?:ni)?\s*(?:tuz|qil)/, 'o\'qish rejasini tuz'],
  ],
  explain_formula: [
    [/\bformula\w*\s*(?:ni)?\s*tushuntir/, 'matematik formulani tushuntir'],
    [/\b(?:bu|shu)\s*formula\s*(?:nima|qanday)/, 'bu formula nima'],
    [/\bqanday\s*hisoblanadi\s*(?:bu|shu)?/, 'qanday hisoblanadi'],
  ],
  book_advice: [
    [/\bkitob\s+haqida\s+nima\s+deyishadi\b/, "shu kitob haqida nima deyishadi"],
    [/\bnima\s+o'qisam\s+bo'ladi\b/, "shu mavzuda nima o'qisam bo'ladi"],
    [/\bdaqiqada\s+o'qiydigan\b/, "o'n daqiqada o'qiydigan narsa ber"],
    [/\bkitob\w*\s*(?:ni|lar)?\s*tavsiya/, 'kitob tavsiya qil'],
    [/\bqanday\s*kitob\s*(?:o'qi|olsam)/, 'qanday kitob o\'qisam'],
    [/\bkitob\s*(?:ro'yxat\w*|taklif\w*)/, 'kitob ro\'yxatini ber'],
  ],
  client_list: [
    [/\bmijoz\w*\s*(?:lar)?\s*(?:im|imni|larimni)?\s*(?:ni)?\s*(?:ro'yxat|chiqar|ko'rsat)/, 'mijozlar ro\'yxatini chiqar'],
    [/\bklient\w*\s*(?:lar)?\s*(?:ni)?\s*(?:ko'rsat|chiqar)/, 'klientlarni ko\'rsat'],
    [/\bxaridor\w*\s*(?:lar)?\s*(?:ni)?\s*(?:ro'yxat|ko'rsat)/, 'xaridorlar ro\'yxati'],
  ],
  price_calc: [
    [/\byillik\s+tarifga\s+o'tsam\b/, "yillik tarifga o'tsam qancha tejayman"],
    [/\bnarx\s*hisob\w*\s*(?:ini)?\s*(?:tayyorla|tuz|qil)/, 'narx hisobini tayyorla'],
    [/\bsmeta\w*\s*(?:ni)?\s*(?:tuz|tayyorla|qil)/, 'smeta tuz'],
    [/\bprays\w*\s*(?:ni)?\s*(?:tayyorla|yasa)/, 'prays tayyorla'],
  ],
  monthly_report: [
    [/\boylik\s*hisobot\w*\s*(?:ni)?\s*(?:tuz|tayyorla|qil|yoz)/, 'oylik hisobotni tuz'],
    [/\bhisobot\w*\s*(?:ni)?\s*(?:tayyorla|tuz)/, 'hisobot tayyorla'],
    [/\bhaftalik\s*hisobot/, 'haftalik hisobot tuz'],
  ],
  check_contract: [
    [/\bshartnoma\w*\s*(?:ni)?\s*tekshir/, 'shartnomani tekshir'],
    [/\bshartnoma\w*\s*(?:da)?\s*(?:nima|xato|xavf)/, 'shartnomada nima bor'],
    [/\bhujjat\w*\s*(?:ni)?\s*(?:o'qib)?\s*tekshir/, 'hujjatni tekshir'],
  ],
  remove_gaps: [
    [/\bbo'sh\s*joy\w*\s*(?:lar)?\s*(?:ni)?\s*(?:yo'qot|o'chir|olib|yop)/, 'timelinedagi bo\'sh joylarni yo\'qot'],
    [/\bgap\w*\s*(?:lar)?\s*(?:ni)?\s*(?:yop|yo'qot)/, 'gaplarni yop'],
    [/\btimeline\w*\s*(?:ni)?\s*(?:zich|tozala)/, 'timelineni zichla'],
  ],
  clip_speed: [
    [/\bklip\w*\s*(?:ni)?\s*(?:tezlashtir|sekinlashtir)/, 'klipni tezlashtir'],
    [/\btezlig\w*\s*(?:ini)?\s*(?:o'zgartir|oshir|kamaytir)/, 'tezligini o\'zgartir'],
    [/\b(?:video|klip)\w*\s*(?:ni)?\s*(?:ikki|uch)\s*barobar\s*tez/, 'videoni ikki barobar tez qil'],
  ],
  iphone_photos: [
    [/\brasmlarni\s+macka\s+o'tkaz\w*/, "iphonedagi rasmlarni macka o'tkaz"],
    [/\biphone\w*\s*(?:da|dagi)?\s*rasm\w*\s*(?:lar)?\s*(?:ni)?\s*(?:mac\w*\s*(?:ga)?)?\s*(?:ol|ko'chir|tashla)/, 'iphonedagi rasmlarni macga olib ber'],
    [/\btelefon\w*\s*(?:dagi)?\s*rasm\w*\s*(?:ni|larni)?\s*(?:ko'chir|ol)/, 'telefondagi rasmlarni ko\'chir'],
    [/\brasm\w*\s*(?:ni|larni)?\s*telefon\w*\s*(?:dan)\s*(?:ol|yukla)/, 'rasmlarni telefondan ol'],
  ],
  similar_photos: [
    [/\bo'xshash\s*rasm\w*\s*(?:lar)?\s*(?:ni)?\s*(?:tanla|top|ko'rsat)/, 'o\'xshash rasmlarni tanla'],
    [/\btakror\w*\s*rasm\w*\s*(?:lar)?\s*(?:ni)?\s*top/, 'takroriy rasmlarni top'],
    [/\bbir\s*xil\s*rasm\w*\s*(?:lar)?\s*(?:ni)?\s*(?:top|ko'rsat)/, 'bir xil rasmlarni top'],
  ],
  photo_wallpaper: [
    [/\bfon\s+rasmi\s+qilib\s+qo'y\w*/, "rasmni fon rasmi qilib qo'y"],
    [/\brasm\w*\s*(?:ni)?\s*(?:ish\s*stol\w*\s*(?:i|iga)?\s*)?fon\s*(?:qil|qo'y)/, 'rasmni ish stoliga fon qil'],
    [/\bfon\s*rasm\w*\s*(?:ini)?\s*(?:o'zgartir|qo'y|almash)/, 'fon rasmini o\'zgartir'],
    [/\bish\s*stol\w*\s*(?:i)?\s*rasm\w*\s*(?:ini)?\s*(?:o'zgartir|qo'y)/, 'ish stoli rasmini qo\'y'],
  ],
  group_selfies: [
    [/\bselfi\w*\s*(?:lar)?\s*(?:ni)?\s*(?:alohida)?\s*papka\w*\s*(?:ga)?\s*(?:yig'|to'pla|ko'chir)/, 'selfilarni alohida papkaga yig\''],
    [/\brasm\w*\s*(?:lar)?\s*(?:ni)?\s*papka\w*\s*(?:ga)?\s*(?:yig'|ajrat|to'pla)/, 'rasmlarni papkaga yig\''],
    [/\bportret\w*\s*(?:lar)?\s*(?:ni)?\s*(?:ajrat|yig')/, 'portretlarni ajrat'],
  ],
  photo_location: [
    [/\brasm\w*\s*(?:ni|ning)?\s*(?:olingan)?\s*joy\w*\s*(?:ini)?\s*(?:ayt|top|ko'rsat)/, 'rasm olingan joyni ayt'],
    [/\bqayerda\s*(?:olingan|tushirilgan)/, 'bu rasm qayerda olingan'],
    [/\bgps\s*(?:ma'lumot\w*|joy\w*)/, 'rasmning gps joyini ayt'],
  ],
  leave_group: [
    [/\bguruh\w*\s*(?:dan)?\s*chiq\w*\s*(?:ib)?\s*(?:ket|yubor)/, 'guruhdan chiqib ket'],
    [/\bguruh\w*\s*(?:ni)?\s*(?:tark\s*et|tashla)/, 'guruhni tark et'],
    [/\bkanal\w*\s*(?:dan)?\s*chiq/, 'kanaldan chiq'],
  ],
  pin_chat: [
    [/\bchat\w*\s*(?:ni)?\s*(?:yopishtir|pin\s*qil|tepaga)/, 'chatni yopishtirib qo\'y'],
    [/\bsuhbat\w*\s*(?:ni)?\s*(?:pin|yopishtir)/, 'suhbatni pin qil'],
    [/\bpin\s*qil\w*\s*(?:chat|suhbat)/, 'pin qil chatni'],
  ],
  search_person_tg: [
    [/\b(?:telegram|whatsapp|vatsap)\w*\s*(?:da|dan)?\s*odam\w*\s*(?:ni)?\s*qidir/, 'telegramda odam qidir'],
    [/\b(?:telegram|whatsapp|vatsap)\w*\s*(?:da)?\s*qidiruv\w*\s*(?:ni)?\s*(?:och|ishlat|yoq)/, 'telegramda qidiruvni och'],
    [/\bkontakt\w*\s*(?:ni)?\s*(?:messenjer|telegram)\w*\s*(?:da)?\s*qidir/, 'kontaktni telegramda qidir'],
  ],
  clear_memory: [
    [/\b(?:mac\w*\s*)?xotira\w*\s*(?:ni|sini)?\s*tozala/, 'mac xotirasini tozala'],
    [/\bram\s*(?:ni)?\s*(?:tozala|bo'shat)/, 'ramni tozala'],
    [/\bxotira\w*\s*(?:ni)?\s*bo'shat/, 'xotirani bo\'shat'],
  ],
  change_startup: [
    [/\bishga\s*tush\w*\s*(?:ganda|ganida)?\s*nima\s*(?:ochil|ishga)/, 'ishga tushganda nima ochilishini o\'zgartir'],
    [/\b(?:avto\s*)?ishga\s*tushish\w*\s*(?:ni)?\s*(?:o'zgartir|sozla)/, 'ishga tushishni o\'zgartir'],
    [/\bstartup\w*\s*(?:dagi)?\s*(?:dastur\w*)?\s*(?:ni)?\s*(?:o'zgartir|olib)/, 'startupdagi dasturni olib tashla'],
  ],
  system_log: [
    [/\b(?:jurnal|log)\w*\s*fayl\w*\s*(?:ini|ni)?\s*(?:ko'rsat|och|o'qi|ber)/, 'jurnal faylini ko\'rsat'],
    [/\btizim\s*(?:jurnal|log)\w*\s*(?:ini|lari)?\s*(?:ni)?\s*(?:ko'rsat|o'qi|och|ber)/, 'tizim jurnalini ko\'rsat'],
    [/\bkonsol\w*\s*(?:dagi)?\s*(?:log|xato|yozuv)\w*\s*(?:ni|larni)?\s*(?:ko'rsat|o'qi)/, 'konsoldagi loglarni ko\'rsat'],
  ],
  why_crashed: [
    [/\bdoim\s+yopilib\s+qol\w*/, "dastur doim yopilib qolyapti"],
    [/\bdastur\w*\s*nega\s*(?:yiqil|o'chib|yopil)/, 'dastur nega yiqildi'],
    [/\bnega\s*(?:yiqildi|crash|o'chib\s*qoldi)/, 'nega crash bo\'ldi'],
    [/\byiqilish\s*(?:hisobot\w*|sabab\w*)/, 'yiqilish hisobotini ko\'rsat'],
  ],
  uptime_ask: [
    [/\bqancha\s*vaqt\w*\s*(?:dan)?\s*beri\s*(?:yoqil|ishla)/, 'qancha vaqtdan beri yoqilgan'],
    [/\buptime\w*\s*(?:ni)?\s*(?:ayt|ko'rsat)/, 'uptimeni ayt'],
    [/\bqachon\s*(?:dan\s*beri)?\s*(?:yoniq|ishlab)/, 'qachondan beri yoniq'],
  ],
  make_venv: [
    [/\bvirtual\s*muhit\w*\s*(?:ni)?\s*(?:yarat|qil|och)/, 'virtual muhit yarat'],
    [/\bvenv\w*\s*(?:ni)?\s*(?:yarat|qil)/, 'venv yarat'],
    [/\bmuhit\w*\s*(?:ni)?\s*(?:yarat|tayyorla)\w*\s*(?:python)?/, 'python muhiti yarat'],
  ],
  git_switch: [
    [/\bbranch\w*\s*(?:ni)?\s*(?:almash|o'zgartir|o't)/, 'branchni almashtir'],
    [/\bshox\w*\s*(?:ga)?\s*o't/, 'boshqa shoxga o\'t'],
    [/\bcheckout\s*qil/, 'checkout qil'],
  ],
  git_diff: [
    [/\bo'zgarish\w*\s*(?:lar)?\s*(?:ni)?\s*ko'rsat/, 'o\'zgarishlarni ko\'rsat'],
    [/\bnima\s*o'zgar\w*\s*(?:di|gan)/, 'nima o\'zgargan'],
    [/\bgit\s*(?:diff|status)/, 'git diff ko\'rsat'],
  ],
  read_error_log: [
    [/\bxatolik\s*jurnal\w*\s*(?:ini)?\s*(?:o'qi|ko'rsat)/, 'xatolik jurnalini o\'qi'],
    [/\berror\s*log\w*\s*(?:ni)?\s*(?:o'qi|ko'rsat)/, 'error logni o\'qi'],
    [/\bxato\w*\s*(?:lar)?\s*(?:ni)?\s*jurnal\w*\s*(?:dan)?\s*(?:o'qi|top)/, 'xatolarni jurnaldan top'],
  ],
  pkg_version: [
    [/\bpaket\w*\s*(?:ning)?\s*versiya\w*\s*(?:ini)?\s*(?:ayt|ko'rsat)/, 'paket versiyasini ayt'],
    [/\bqaysi\s*versiya\w*\s*(?:o'rnatil|turibdi)/, 'qaysi versiya o\'rnatilgan'],
    [/\bversion\w*\s*(?:ni)?\s*tekshir/, 'versionni tekshir'],
  ],
  check_api: [
    [/\bapi\s*javob\w*\s*(?:ini)?\s*tekshir/, 'api javobini tekshir'],
    [/\bendpoint\w*\s*(?:ni)?\s*(?:tekshir|sina)/, 'endpointni tekshir'],
    [/\bapi\s*(?:ishlayapti|ishlaydi)\s*mi/, 'api ishlayaptimi'],
  ],
  audio_balance: [
    [/\bovoz\s*balans\w*\s*(?:ini)?\s*(?:o'rtaga)?\s*(?:qo'y|to'g'rila|sozla)/, 'ovoz balansini o\'rtaga qo\'y'],
    [/\bbalans\w*\s*(?:ni)?\s*(?:o'rtaga|teng)/, 'balansni tenglashtir'],
    [/\b(?:chap|o'ng)\s*quloq\w*\s*(?:dan)?\s*(?:ovoz|past|baland)/, 'chap quloqdan ovoz past'],
  ],
  split_audio: [
    [/\bovoz\w*\s*(?:ni)?\s*ikki\w*\s*(?:ga)?\s*bo'l\w*\s*(?:ib)?\s*chiqar/, 'ovozni ikkiga bo\'lib chiqar'],
    [/\bkanal\w*\s*(?:lar)?\s*(?:ga)?\s*(?:ajrat|bo'l)/, 'kanallarga ajrat'],
    [/\bstereo\w*\s*(?:ni)?\s*(?:ajrat|bo'l)/, 'stereoni ajrat'],
  ],
  mic_level_show: [
    [/\bmikrofon\s*(?:ning)?\s*daraja\w*\s*(?:sini)?\s*(?:ko'rsat|ayt|qancha)/, 'mikrofon darajasini ko\'rsat'],
    [/\bmikrofon\w*\s*(?:ni)?\s*(?:kuchli|baland|past)\w*\s*(?:qil|roq)/, 'mikrofonni balandroq qil'],
    [/\bkirish\s*ovoz\w*\s*(?:i|ini)?\s*(?:qancha|sozla)/, 'kirish ovozi qancha'],
  ],
  mic_noise: [
    [/\bmikrofon\s*shovqin\w*\s*(?:ini)?\s*(?:kamaytir|yo'qot|tozala)/, 'mikrofon shovqinini kamaytir'],
    [/\bshovqin\w*\s*(?:ni)?\s*(?:kamaytir|tozala|olib)/, 'shovqinni kamaytir'],
    [/\bovoz\w*\s*(?:im)?\s*(?:da)?\s*(?:shitirla|qirsilla)/, 'ovozim qirsillayapti'],
  ],
  dictation_on: [
    [/\bdiktovka\w*\s*(?:ni)?\s*(?:yoq|och|ishlat|yon)/, 'diktovkani yoq'],
    [/\bovoz\w*\s*(?:dan)?\s*(?:matn|yoz)\w*\s*(?:ga)?\s*(?:o'tkaz\w*)?\s*(?:yoq|funksiya)/, 'ovozdan yozishni yoq'],
    [/\bdictation\w*\s*(?:ni)?\s*(?:yoq|och)/, 'dictationni yoq'],
  ],
  voiceover_on: [
    [/\bvoiceover\w*\s*(?:ni)?\s*(?:yoq|och|ishlat)/, 'voiceoverni yoq'],
    [/\bekran\s*o'qi\w*\s*(?:ni)?\s*(?:yoq|och)/, 'ekran o\'qiguvchini yoq'],
    [/\bvoys\s*over\w*/, 'voys overni yoq'],
  ],
  sticky_keys: [
    [/\btugma\w*\s*(?:lar)?\s*(?:ni)?\s*yopishqoq\s*qil/, 'tugmalarni yopishqoq qil'],
    [/\byopishqoq\s*tugma\w*/, 'yopishqoq tugmalarni yoq'],
    [/\bsticky\s*keys\w*/, 'sticky keysni yoq'],
  ],
  reduce_motion: [
    [/\bharakat\w*\s*(?:ni|larni)?\s*kamaytir/, 'harakatni kamaytir'],
    [/\banimatsiya\w*\s*(?:ni|larni)?\s*(?:kamaytir|o'chir)/, 'animatsiyalarni o\'chir'],
    [/\breduce\s*motion\w*/, 'reduce motionni yoq'],
  ],
  slow_cursor: [
    [/\bkursor\w*\s*(?:ni)?\s*(?:sekinlashtir|tezlashtir|sekin)/, 'kursorni sekinlashtir'],
    [/\bsichqoncha\w*\s*(?:ning)?\s*tezlig\w*\s*(?:ini)?\s*(?:o'zgartir|kamaytir|sozla)/, 'sichqoncha tezligini kamaytir'],
    [/\bkursor\s*tezlig\w*/, 'kursor tezligini ayt'],
  ],
  voice_control: [
    [/\bovoz\s*bilan\s*boshqar\w*\s*(?:ish\w*)?\s*(?:ni)?\s*(?:yoq|och)/, 'ovoz bilan boshqarishni yoq'],
    [/\bvoice\s*control\w*/, 'voice controlni yoq'],
    [/\bovozli\s*boshqaruv\w*\s*(?:ni)?\s*(?:yoq|och)/, 'ovozli boshqaruvni yoq'],
  ],
  onscreen_keyboard: [
    [/\bekran\s*klaviatura\w*\s*(?:sini)?\s*(?:ko'rsat|yoq|och)/, 'ekran klaviaturasini ko\'rsat'],
    [/\bvirtual\s*klaviatura\w*/, 'virtual klaviaturani yoq'],
    [/\bklaviatura\w*\s*(?:ni)?\s*ekran\w*\s*(?:da|ga)?\s*(?:chiqar|ko'rsat)/, 'klaviaturani ekranga chiqar'],
  ],
  make_alias: [
    [/\byorliq\w*\s*(?:ni)?\s*(?:yasa|yarat|qil)/, 'yorliq yasa'],
    [/\balias\w*\s*(?:ni)?\s*(?:yasa|yarat|qil)/, 'alias yasa'],
    [/\bqisqa\s*yo'l\w*\s*(?:ni)?\s*(?:yasa|qil)/, 'qisqa yo\'l yasa'],
    [/\bsymlink\w*/, 'symlink yasa'],
  ],
  hide_folder: [
    [/\bpapka\w*\s*(?:ni|sini)?\s*yashir/, 'papkani yashir'],
    [/\bfayl\w*\s*(?:ni)?\s*yashir/, 'faylni yashir'],
    [/\bko'rinmas\s*qil\w*/, 'ko\'rinmas qil'],
  ],
  icloud_space: [
    [/\bicloud\w*\s*(?:da|dagi)?\s*joy\w*\s*(?:ni)?\s*(?:bo'shat|tozala|qancha|ko'rsat)/, 'icloudda joy bo\'shat'],
    [/\bicloud\w*\s*(?:ni)?\s*(?:to'l|joy)\w*/, 'icloud to\'lib ketdi'],
    [/\bbulut\w*\s*(?:da|dagi)?\s*joy\w*/, 'bulutdagi joyni ayt'],
  ],
  tagged_files: [
    [/\b(?:qizil|yashil|ko'k|sariq)\s*teg\w*\s*(?:li)?\s*fayl\w*\s*(?:lar)?\s*(?:ni)?\s*(?:ko'rsat|top)/, 'qizil tegli fayllarni ko\'rsat'],
    [/\bteg\w*\s*(?:lan)?\w*\s*fayl\w*\s*(?:lar)?\s*(?:ni)?\s*(?:top|ko'rsat)/, 'teglangan fayllarni top'],
    [/\bbelgilagan\s*fayl\w*\s*(?:lar)?\s*(?:ni)?\s*(?:ko'rsat|top)/, 'belgilagan fayllarni ko\'rsat'],
  ],
  renumber_files: [
    [/\bfayl\s*nom\w*\s*(?:lar)?\s*(?:ini)?\s*ketma-ket\s*raqamla/, 'fayl nomlarini ketma-ket raqamla'],
    [/\braqamla\w*\s*(?:b)?\s*(?:chiq|ber)\w*\s*(?:fayl|rasm)?/, 'fayllarni raqamlab chiq'],
    [/\btartib\s*raqam\w*\s*(?:ini)?\s*(?:qo'y|ber)/, 'tartib raqam qo\'y'],
  ],
  sort_by_type: [
    [/\bturi\s*bo'yicha\s*(?:ajrat|saralа|tartib)\w*/, 'papkadagi fayllarni turi bo\'yicha ajrat'],
    [/\bfayl\w*\s*(?:lar)?\s*(?:ni)?\s*(?:turi|tur)\w*\s*(?:ga|bo'yicha)?\s*(?:ajrat|guruh)/, 'fayllarni turlarga ajrat'],
    [/\brasm\w*\s*(?:lar)?\s*(?:ni)?\s*(?:alohida|o'z)\s*papka/, 'rasmlarni alohida papkaga ajrat'],
  ],
  make_readonly: [
    [/\bfaqat\s*o'qish\w*\s*(?:ga|qilib)?\s*(?:qo'y|qil)/, 'faylni faqat o\'qish qilib qo\'y'],
    [/\bo'zgartir\w*\s*(?:ib)?\s*bo'lmaydigan\s*qil/, 'o\'zgartirib bo\'lmaydigan qil'],
    [/\byozish\w*\s*(?:ni)?\s*(?:ta'qiqla|yop|o'chir)\w*\s*(?:fayl)?/, 'faylga yozishni yop'],
  ],
  week_view: [
    [/\bhaftalik\s*ko'rinish\w*\s*(?:ni)?\s*(?:och|ko'rsat)/, 'haftalik ko\'rinishni och'],
    [/\bkalendar\w*\s*(?:ni)?\s*hafta\w*\s*(?:lik)?\s*(?:qil|ko'rinish)/, 'kalendarni haftalik qil'],
    [/\bhafta\s*(?:ni|sini)?\s*ko'rsat\w*\s*(?:kalendar)?/, 'haftani ko\'rsat'],
  ],
  link_calendar: [
    [/\bkalendar\w*\s*(?:ni)?\s*ula\w*/, 'kalendarni ulash'],
    [/\bgoogle\s*kalendar\w*\s*(?:ni)?\s*(?:ula|qo'sh|biriktir)/, 'google kalendarni ula'],
    [/\bkalendar\s*akkaunt\w*\s*(?:ini)?\s*(?:qo'sh|ula)/, 'kalendar akkauntini qo\'sh'],
  ],
  two_days_busy: [
    [/\bikki\s*kun\w*\s*(?:ni)?\s*ketma-ket\s*band/, 'ikki kun ketma-ket band qil'],
    [/\b(?:ikki|uch)\s*kun\w*\s*(?:ga)?\s*band\s*qil/, 'uch kunga band qil'],
    [/\bketma-ket\s*kun\w*\s*(?:lar)?\s*(?:ni)?\s*(?:band|belgila)/, 'ketma-ket kunlarni band qil'],
  ],
  repeat_event: [
    [/\btadbir\w*\s*(?:ni)?\s*takrorlan\w*\s*(?:adigan)?\s*qil/, 'tadbirni takrorlanadigan qil'],
    [/\bhar\s*(?:kuni|hafta|oy)\s*(?:ga)?\s*takrorla/, 'har hafta takrorlansin'],
    [/\btakrorlan\w*\s*(?:uvchi|adigan)\s*(?:tadbir|uchrashuv|eslatma)/, 'takrorlanuvchi tadbir qo\'sh'],
  ],
  two_factor: [
    [/\bikki\s+bosqichli\s+himoya\w*\s+qanday\s+yoq\w*/, "ikki bosqichli himoyani qanday yoqaman"],
    [/\bikki\s*bosqich\w*\s*(?:li)?\s*(?:tasdiq\w*|himoya\w*)\s*(?:ni)?\s*(?:yoq|och|sozla)/, 'ikki bosqichli tasdiqni yoq'],
    [/\b2fa\w*\s*(?:ni)?\s*(?:yoq|sozla)/, '2fani yoq'],
    [/\bikki\s*faktor\w*/, 'ikki faktorli himoyani yoq'],
  ],
  clear_browser_trace: [
    [/\bbrauzer\w*\s*(?:dagi)?\s*iz\w*\s*(?:lar)?\s*(?:ini)?\s*tozala/, 'brauzer izlarini tozala'],
    [/\btarix\w*\s*(?:ni|imni)?\s*tozala/, 'tarixni tozala'],
    [/\bcookie\w*\s*(?:lar)?\s*(?:ni)?\s*(?:tozala|o'chir)/, 'cookielarni tozala'],
  ],
  my_devices: [
    [/\bqurilma\w*\s*(?:lar)?\s*(?:im|imni|larimni)?\s*(?:ni)?\s*ko'rsat/, 'qurilmalarimni ko\'rsat'],
    [/\bqaysi\s*qurilma\w*\s*(?:lar)?\s*(?:ga)?\s*(?:ulan|kir)/, 'qaysi qurilmalarga kirganman'],
    [/\bapple\s*id\w*\s*(?:ga)?\s*ulangan\s*qurilma/, 'apple idga ulangan qurilmalar'],
  ],
  lost_mac: [
    [/\bmac\w*\s*(?:ni|imni)?\s*yo'qot\w*\s*(?:sam)?\s*nima/, 'macni yo\'qotsam nima qilaman'],
    [/\byo'qolgan\s*(?:mac|kompyuter|noutbuk)/, 'yo\'qolgan macni top'],
    [/\bo'g'irla\w*\s*(?:nsa|sh)\s*nima/, 'o\'g\'irlansa nima qilaman'],
  ],
  password_leak: [
    [/\bparol\w*\s*(?:lar)?\s*(?:im|imni|larim)?\s*buzil\w*\s*(?:gan)?\s*mi/, 'parollarim buzilganmi'],
    [/\bparol\w*\s*(?:im)?\s*(?:ni)?\s*(?:o'g'irla|sizib)\w*/, 'parolim sizib chiqdimi'],
    [/\bparol\w*\s*xavfsiz\w*/, 'parolim xavfsizmi'],
  ],
  camera_off: [
    [/\bkamera\w*\s*(?:ni|mni)?\s*o'chir/, 'kamerani o\'chir'],
    [/\bkamera\w*\s*(?:ga)?\s*ruxsat\w*\s*(?:ni)?\s*(?:olib|o'chir|yop)/, 'kameraga ruxsatni yop'],
    [/\bveb\s*kamera\w*\s*(?:ni)?\s*(?:yop|o'chir)/, 'veb kamerani yop'],
  ],
  fast_lock: [
    [/\bparol\s+so'rashni\s+yoq\w*/, "parol so'rashni yoq uyg'onganda"],
    [/\bekran\s*qulf\w*\s*(?:ini)?\s*tezlat/, 'ekran qulfini tezlat'],
    [/\bqulf\w*\s*(?:lanish)?\s*vaqt\w*\s*(?:ini)?\s*(?:kamaytir|o'zgartir|sozla)/, 'qulflanish vaqtini kamaytir'],
    [/\btez\s*qulflan\w*/, 'tez qulflansin'],
  ],
  what_learned: [
    [/\bnima\w*\s*(?:ni|larni)?\s*o'rgan\w*\s*(?:ding|dingiz|dik)/, 'nimani o\'rgandingiz'],
    [/\bnima\s*bilasan\w*\s*(?:men\s*haqimda)?/, 'nima bilasan'],
    [/\bo'rgan\w*\s*(?:gan)\s*(?:lar|narsa)\w*\s*(?:ni)?\s*(?:ayt|ko'rsat)/, 'o\'rganganlaringni ayt'],
  ],
  new_version: [
    [/\byangi\s*versiya\w*\s*(?:si)?\s*bor\s*mi/, 'yangi versiya bormi'],
    [/\byangilanish\w*\s*(?:ni)?\s*(?:tekshir|bor\s*mi)/, 'yangilanish bormi'],
    [/\bqaysi\s*versiya\w*\s*(?:dasan|da\s*ishla)/, 'qaysi versiyadasan'],
  ],
  my_usage: [
    [/\bqancha\s*so'rov\w*\s*(?:ni)?\s*(?:sarfla|ishlat)/, 'qancha so\'rov sarfladim'],
    [/\bsarf\w*\s*(?:im|imni)?\s*(?:ni)?\s*(?:ayt|ko'rsat)/, 'sarfimni ko\'rsat'],
    [/\blimit\w*\s*(?:im|dan)?\s*(?:qancha|qoldi)/, 'limitim qancha qoldi'],
  ],
  self_check: [
    [/\bqaysi\s+dvigatelda\s+ishlayapsan\b/, "qaysi dvigatelda ishlayapsan"],
    [/\bversiyang\s+nechchi\b/, "versiyang nechchi"],
    [/\bo'z\w*\s*(?:ing|ingni|ini)?\s*tekshir/, 'o\'zingni tekshir'],
    [/\bholat\w*\s*(?:ing|ingni)?\s*(?:ni)?\s*(?:ayt|ko'rsat|tekshir)/, 'holatingni ayt'],
    [/\bhammasi\s*(?:joyida|yaxshi)\s*mi/, 'hammasi joyidami'],
    [/\bdiagnostika\w*\s*(?:ni)?\s*(?:qil|o'tkaz)/, 'diagnostika qil'],
  ],
  what_improve: [
    [/\bnima\w*\s*(?:ni)?\s*yaxshila\w*\s*(?:sh)?\s*kerak/, 'nimani yaxshilash kerak deb o\'ylaysan'],
    [/\bnima\w*\s*(?:ni)?\s*(?:tuzat|to'g'rila)\w*\s*kerak/, 'nimani tuzatishim kerak'],
    [/\btavsiya\w*\s*(?:ing|laring)?\s*(?:ni)?\s*(?:ayt|ber)/, 'tavsiyalaringni ayt'],
  ],
  // ================= 1.25.0 iboralari =================
  sound_test: [
    [/\bovoz\w*\s*(?:chiq(?:ar|ayap|yap)\w*|kel(?:ayap|yap)\w*)\s*(?:ti)?\s*mi/, 'ovoz chiqyaptimi'],
    [/\bovoz\w*\s*(?:ni)?\s*(?:chiqib|chiqqan)\w*\s*(?:ini)?\s*tekshir/, 'ovoz chiqqanini tekshir'],
    [/\bkarnay\w*\s*(?:dan)?\s*ovoz\w*\s*(?:kelmay|chiqmay)/, 'karnaydan ovoz kelmayapti'],
  ],
  mic_test: [
    [/\bovozimni\s+yozib\s+ko'rsat\w*/, "ovozimni yozib ko'rsat"],
    [/\beshityapsanmi\s+meni\b/, "eshityapsanmi meni"],
    [/\bmikrofoning\s+ishlayaptimi\b/, "mikrofoning ishlayaptimi"],
    [/\bmikrofon\w*\s*(?:ni)?\s*sina/, 'mikrofonni sinab ko\'r'],
    [/\bmikrofon\w*\s*(?:ni)?\s*tekshir/, 'mikrofonni tekshir'],
    [/\bmeni\s*eshit\w*\s*(?:ayap|yap)?\w*\s*mi/, 'meni eshityapsanmi'],
  ],
  speaker_quality: [
    [/\bkarnay\w*\s*(?:ning)?\s*(?:sifat|holat)\w*\s*(?:ini)?\s*(?:tekshir|ayt|qara)/, 'karnay sifatini tekshir'],
    [/\bkarnay\w*\s*(?:lar)?\s*ishla\w*\s*(?:ayap|yap)?\w*\s*mi/, 'karnaylar ishlayaptimi'],
    [/\bdinamik\w*\s*(?:ni)?\s*tekshir/, 'dinamikni tekshir'],
  ],
  record_playback: [
    [/\bovoz\w*\s*(?:ni)?\s*yozib\s*(?:menga)?\s*(?:eshittir|qo'yib ber|chal)/, 'ovozni yozib menga eshittir'],
    [/\bovoz\w*\s*(?:ni)?\s*yozib\s*ol\w*\s*(?:va)?\s*tekshir/, 'ovozni yozib olib tekshir'],
    [/\bo'z\s*ovoz\w*\s*(?:ni|imni)?\s*eshit\w*\s*(?:moqchi|ib ko'r)/, 'o\'z ovozimni eshitib ko\'ray'],
  ],
  sound_loudness: [
    [/\b(?:bu|hozirgi)?\s*ovoz\w*\s*(?:qanchalik|qancha)\s*baland/, 'bu ovoz qanchalik baland'],
    [/\bovoz\w*\s*(?:ning)?\s*daraja\w*\s*(?:si|ni)?\s*(?:qancha|nechada)/, 'ovoz darajasi qancha'],
    [/\bovoz\w*\s*necha\s*foiz/, 'ovoz necha foiz'],
  ],
  audio_pan: [
    [/\bovoz\w*\s*(?:ni)?\s*(?:o'ng|chap)\s*(?:tomon\w*)?\s*(?:ga)?\s*sur/, 'ovozni o\'ng tomonga sur'],
    [/\bovoz\s*balans\w*\s*(?:ini)?\s*(?:o'rtaga)?\s*(?:qo'y|to'g'rila|sozla)/, 'ovoz balansini o\'rtaga qo\'y'],
    [/\bbir\s*quloq\w*\s*(?:da|dan)?\s*ovoz\w*\s*(?:past|yo'q|kelmay)/, 'bir quloqda ovoz past'],
  ],
  alert_sound: [
    [/\bogohlantirish\w*\s*ovoz\w*\s*(?:ini)?\s*(?:o'zgartir|almashtir|tanla)/, 'ogohlantirish ovozini o\'zgartir'],
    [/\bbildirishnoma\s*ovoz\w*\s*(?:ini)?\s*(?:o'zgartir|almashtir)/, 'bildirishnoma ovozini o\'zgartir'],
    [/\btizim\s*ovoz\w*\s*(?:lar)?\s*(?:ini)?\s*(?:chaldir|eshittir|ko'rsat)/, 'tizim ovozlarini eshittir'],
  ],
  breath_exercise: [
    [/\bnafas\s+mashqini\s+boshqar\w*/, "nafas mashqini boshqar to'rt yetti sakkiz"],
    [/\bnafas\s*mashq\w*\s*(?:ini)?\s*(?:ber|ko'rsat|qil|o'rgat)/, 'nafas mashqi ber'],
    [/\bchuqur\s*nafas\s*ol\w*\s*(?:ni)?\s*(?:o'rgat|ayt)/, 'chuqur nafas olishni o\'rgat'],
    [/\btinchlan\w*\s*(?:ish|moq)?\s*(?:ga)?\s*(?:mashq|usul)\w*\s*ber/, 'tinchlanish mashqi ber'],
  ],
  sleep_time_q: [
    [/\buyqu\s*vaqt\w*\s*(?:im|i)?\s*(?:keldi)?\s*mi/, 'uyqu vaqtim keldimi'],
    [/\buxla\w*\s*(?:sh|digan)?\s*(?:vaqt|payt)\w*\s*(?:im)?\s*(?:bo'ldi)?\s*mi/, 'uxlash vaqtim bo\'ldimi'],
    [/\bqancha\s*uxla\w*\s*(?:dim|ganim)/, 'qancha uxladim'],
  ],
  eye_check: [
    [/\bko'z\w*\s*(?:im|imni)?\s*tekshir/, 'ko\'zimni tekshir'],
    [/\bko'z\w*\s*(?:im)?\s*(?:uchun)?\s*mashq\w*\s*(?:ber|ko'rsat)/, 'ko\'z uchun mashq ber'],
    [/\bko'z\w*\s*(?:im)?\s*charcha\w*/, 'ko\'zim charchadi'],
  ],
  body_exercise: [
    [/\byelka\w*\s*(?:ga|uchun)?\s*mashq\w*\s*(?:ber|ko'rsat)/, 'yelka mashqi ko\'rsat'],
    [/\bbo'yin\w*\s*(?:ga|uchun)?\s*mashq\w*\s*(?:ber|ko'rsat)/, 'bo\'yin mashqi ber'],
    [/\bgimnastika\w*\s*(?:ber|ko'rsat|qil)/, 'gimnastika ko\'rsat'],
  ],
  steps_enough: [
    [/\bqadam\w*\s*(?:im|lari)?\s*yetarli\w*/, 'qadamlarim yetarlimi'],
    [/\bqancha\s*qadam\s*(?:yurdim|bosdim|qildim)/, 'qancha qadam yurdim'],
    [/\bbugun\s*qancha\s*yurdim/, 'bugun qancha yurdim'],
  ],
  count_breaks: [
    [/\btanaffus\w*\s*(?:lar)?\s*(?:im|imni)?\s*(?:sana|ayt|hisobla)/, 'tanaffuslarimni sanab ber'],
    [/\bnecha\s*marta\s*tanaffus/, 'necha marta tanaffus qildim'],
    [/\bqancha\s*(?:vaqt)?\s*ekran\s*oldida\s*(?:o'tir|bo'l)\w*/, 'qancha vaqt ekran oldida o\'tirdim'],
  ],
  client_meeting: [
    [/\bmijoz\w*\s*(?:im)?\s*bilan\s*(?:uchrashuv|yig'ilish)\w*\s*(?:ni)?\s*(?:yoz|qo'y|belgila)/, 'mijoz bilan uchrashuvni yoz'],
    [/\buchrashuv\w*\s*(?:ni)?\s*kalendar\w*\s*(?:ga)?\s*(?:yoz|qo'sh)/, 'uchrashuvni kalendarga yoz'],
    [/\bmijoz\w*\s*(?:ga)?\s*vaqt\s*(?:ajrat|belgila)/, 'mijozga vaqt ajrat'],
  ],
  work_plan: [
    [/\bish\s*reja\w*\s*(?:ni|mni)?\s*(?:tuz|yoz|tayyorla)/, 'ish rejasini tuz'],
    [/\bbugun\s*(?:ga)?\s*reja\s*(?:tuz|yoz)/, 'bugunga reja tuz'],
    [/\bkun\w*\s*(?:ni|imni)?\s*reja\w*\s*(?:lash|shtir)/, 'kunimni rejalashtir'],
  ],
  weekly_summary: [
    [/\bhaftalik\s*yakun\w*\s*(?:ni)?\s*(?:yoz|ayt|tuz|ber)/, 'haftalik yakun yoz'],
    [/\bhafta\w*\s*(?:da|m)?\s*nima\w*\s*(?:ni)?\s*qildim/, 'haftada nimalar qildim'],
    [/\bhafta\s*hisobot\w*\s*(?:ini)?\s*(?:ber|tuz|yoz)/, 'hafta hisobotini ber'],
  ],
  text_natural: [
    [/\bjumla\w*\s*(?:ni|larni)?\s*tabiiy\w*/, 'jumlani tabiiylashtir'],
    [/\bmatn\w*\s*(?:ni)?\s*(?:ravon|silliq|tushunarli)\w*\s*(?:qil|yoz)/, 'matnni ravon qil'],
    [/\bodam\w*\s*(?:cha|dek)\s*(?:qilib)?\s*yoz/, 'odamcha qilib yoz'],
  ],
  text_formal: [
    [/\brasmiy\s*(?:uslub|shakl|til)\w*\s*(?:ga)?\s*(?:o'tkaz|aylantir|yoz)/, 'rasmiy uslubga o\'tkaz'],
    [/\brasmiy\w*\s*(?:qilib)?\s*(?:qayta)?\s*yoz/, 'rasmiy qilib yoz'],
    [/\bidoraviy\s*(?:uslub|xat)\w*/, 'idoraviy uslubda yoz'],
  ],
  word_count: [
    [/\bnecha\s+so'zdan\s+iborat\b/, "hujjat necha so'zdan iborat"],
    [/\bso'z\w*\s*(?:ni|lar)?\s*(?:ni)?\s*sana/, 'so\'zlarni sanab ber'],
    [/\bnecha\s*(?:ta)?\s*so'z\s*(?:bor|yozdim)/, 'necha ta so\'z bor'],
    [/\bbelgi\w*\s*(?:lar)?\s*(?:ini)?\s*(?:sana|hisobla)/, 'belgilarni sanab ber'],
  ],
  find_repeats: [
    [/\btakror\w*\s*so'z\w*\s*(?:lar)?\s*(?:ini|ni)?\s*top/, 'takroriy so\'zlarni top'],
    [/\bqaysi\s*so'z\w*\s*(?:ni)?\s*ko'p\s*(?:ishlat|takrorla)/, 'qaysi so\'zni ko\'p ishlatganman'],
    [/\bbir\s*xil\s*so'z\w*\s*(?:lar)?\s*(?:ni)?\s*(?:top|ko'rsat)/, 'bir xil so\'zlarni ko\'rsat'],
  ],
  split_paragraphs: [
    [/\bmatn\w*\s*(?:ni)?\s*abzats\w*\s*(?:lar)?\s*(?:ga)?\s*bo'l/, 'matnni abzatslarga bo\'l'],
    [/\bparagraf\w*\s*(?:lar)?\s*(?:ga)?\s*(?:ajrat|bo'l)/, 'paragraflarga ajrat'],
    [/\bqator\w*\s*(?:lar)?\s*(?:ga)?\s*ajrat\w*\s*(?:ib)?\s*yoz/, 'qatorlarga ajratib yoz'],
  ],
  fix_punctuation: [
    [/\btinish\s*belgi\w*\s*(?:lar)?\s*(?:ini)?\s*to'g'rila/, 'tinish belgilarini to\'g\'rila'],
    [/\bvergul\w*\s*(?:lar)?\s*(?:ni)?\s*(?:to'g'rila|qo'y)/, 'vergullarni to\'g\'rila'],
    [/\bnuqta\s*vergul\w*\s*(?:ni)?\s*(?:to'g'rila|tekshir)/, 'nuqta vergulni tekshir'],
  ],
  to_cyrillic: [
    [/\bkirill\w*\s*(?:ga|cha)?\s*(?:o'gir|aylantir|yoz)/, 'kirillga o\'gir'],
    [/\bkrill\w*\s*(?:ga|cha)?\s*(?:o'gir|aylantir)/, 'krillga o\'gir'],
    [/\blotin\w*\s*(?:ga|cha)?\s*(?:o'gir|aylantir)/, 'lotinga o\'gir'],
  ],
  compare_prices: [
    [/\bnarx\w*\s*(?:lar)?\s*(?:ni)?\s*solishtir/, 'narxlarni solishtir'],
    [/\bqaysi\w*\s*(?:da|yerda)\s*arzon/, 'qaysi yerda arzon'],
    [/\barzon\w*\s*(?:roq)?\s*(?:joy|variant)\w*\s*(?:ni)?\s*top/, 'arzonroq joy top'],
  ],
  order_status: [
    [/\bbuyurtma\w*\s*(?:m|im)?\s*qayer/, 'buyurtmam qayerda'],
    [/\bbuyurtma\w*\s*(?:ning)?\s*holat\w*\s*(?:ini)?\s*(?:ayt|ko'rsat|tekshir)/, 'buyurtma holatini tekshir'],
    [/\bposilka\w*\s*(?:m|im)?\s*(?:qayer|kelди|keldi)/, 'posilkam qayerda'],
  ],
  discount_q: [
    [/\bchegirmadan\s+keyingi\s+narx\w*/, "chegirmadan keyingi narxni ayt yigirma foiz"],
    [/\bchegirma\w*\s*(?:lar)?\s*bor\w*\s*mi/, 'chegirma bormi'],
    [/\baksiya\w*\s*(?:lar)?\s*(?:ni)?\s*(?:ko'rsat|top|bor)/, 'aksiyalarni ko\'rsat'],
    [/\bskidka\w*\s*bor\w*\s*mi/, 'skidka bormi'],
  ],
  pick_size: [
    [/\bo'lcham\w*\s*(?:ni)?\s*tanla/, 'o\'lchamni tanla'],
    [/\bqaysi\s*o'lcham\w*\s*(?:ni)?\s*(?:ol|tanla|to'g'ri)/, 'qaysi o\'lchamni olaman'],
    [/\brazmer\w*\s*(?:ni)?\s*tanla/, 'razmerni tanla'],
  ],
  read_reviews: [
    [/\bmahsulot\s*izoh\w*\s*(?:lar)?\s*(?:ini)?\s*o'qi/, 'mahsulot izohlarini o\'qi'],
    [/\bsharh\w*\s*(?:lar)?\s*(?:ni)?\s*(?:o'qi|ayt|ko'rsat)/, 'sharhlarni o\'qib ber'],
    [/\bodamlar\s*nima\s*(?:deb)?\s*(?:yoz|ayt)\w*/, 'odamlar nima deb yozgan'],
  ],
  save_for_later: [
    [/\bkeyinroq\s*ol\w*\s*(?:aman)?\s*deb\s*(?:belgila|yoz|qo'y)/, 'keyinroq olaman deb belgila'],
    [/\bkeyinga\s*(?:qo'y|saqla|yoz)/, 'keyinga saqlab qo\'y'],
    [/\bistaklar\s*ro'yxat\w*\s*(?:iga)?\s*(?:qo'sh|yoz)/, 'istaklar ro\'yxatiga qo\'sh'],
  ],
  sidecar: [
    [/\bipad\w*\s*(?:ni)?\s*ikkinchi\s*ekran/, 'ipadni ikkinchi ekran qil'],
    [/\bipad\w*\s*(?:ni)?\s*(?:monitor|ekran)\s*(?:qilib)?\s*(?:ishlat|ulab)/, 'ipadni monitor qilib ishlat'],
    [/\bsidecar\w*\s*(?:ni)?\s*(?:yoq|ulab|ishga)/, 'sidecarni yoq'],
  ],
  handoff_toggle: [
    [/\bhandoff\w*\s*(?:ni)?\s*(?:yoq|o'chir|sozla)/, 'handoffni yoq'],
    [/\bqurilma\w*\s*(?:lar)?\s*orasida\s*(?:davom|ko'chir)\w*/, 'qurilmalar orasida davom etishni yoq'],
    [/\buzatish\s*(?:ni)?\s*(?:handoff|yoq)/, 'uzatishni yoq'],
  ],
  compare_folders: [
    [/\bikki\s*papka\w*\s*(?:ni)?\s*solishtir/, 'ikki papkani solishtir'],
    [/\bpapka\w*\s*(?:lar)?\s*(?:ni)?\s*(?:o'zaro)?\s*solishtir/, 'papkalarni solishtir'],
    [/\bqaysi\s*fayl\w*\s*(?:lar)?\s*(?:yetishmay|yo'q)\w*/, 'qaysi fayllar yetishmayapti'],
  ],
  split_file: [
    [/\bfayl\w*\s*(?:ni)?\s*(?:ikki|uch|bo'lak)\w*\s*(?:ga)?\s*bo'l/, 'faylni ikkiga bo\'l'],
    [/\bkatta\s*fayl\w*\s*(?:ni)?\s*bo'lak\w*\s*(?:lar)?\s*(?:ga)?\s*(?:bo'l|ajrat)/, 'katta faylni bo\'laklarga bo\'l'],
    [/\bbo'lak\w*\s*(?:lar)?\s*(?:ni)?\s*(?:qayta)?\s*birlashtir/, 'bo\'laklarni birlashtir'],
  ],
  rename_spaces: [
    [/\bbo'shliq\w*\s*(?:lar)?\s*(?:ni)?\s*chiziqcha\w*/, 'nomidagi bo\'shliqlarni chiziqchaga aylantir'],
    [/\bfayl\s*nom\w*\s*(?:lar)?\s*(?:idagi)?\s*(?:bo'shliq|probel)\w*\s*(?:ni)?\s*(?:olib|almashtir)/, 'fayl nomlaridagi probellarni olib tashla'],
    [/\bnom\w*\s*(?:lar)?\s*(?:ni|dagi)?\s*(?:belgi|harf)\w*\s*(?:ni)?\s*almashtir/, 'nomlardagi belgini almashtir'],
  ],
  folder_size: [
    [/\bpapka\w*\s*(?:ning)?\s*hajm\w*\s*(?:ini)?\s*(?:ayt|ko'rsat|hisobla)/, 'papka hajmini ayt'],
    [/\bbu\s*papka\s*qancha\s*(?:joy)?\s*(?:egalla|ol)\w*/, 'bu papka qancha joy egallayapti'],
    [/\bloyiha\w*\s*(?:ning)?\s*hajm\w*\s*(?:ini)?\s*(?:ayt|ko'rsat)/, 'loyihaning hajmini ayt'],
  ],
  file_owner: [
    [/\bfayl\w*\s*kim\w*\s*(?:ga)?\s*tegishli/, 'fayl kimga tegishli'],
    [/\bfayl\w*\s*(?:ning)?\s*ega\w*\s*(?:si|sini)?\s*(?:ayt|ko'rsat)/, 'faylning egasini ayt'],
    [/\bruxsat\w*\s*(?:lar)?\s*(?:ini)?\s*ko'rsat/, 'ruxsatlarini ko\'rsat'],
  ],
  who_holds_file: [
    [/\bfaylni\s+kim\s+ochib\s+turibdi\b/, "faylni kim ochib turibdi"],
    [/\bfayl\w*\s*(?:ni)?\s*(?:ushlab|band\s*qilib)\s*turgan\w*\s*(?:dastur|narsa)\w*/, 'bu faylni ushlab turgan dasturni top'],
    [/\bfayl\w*\s*(?:ni)?\s*kim\s*(?:ushlab|band)/, 'faylni kim ushlab turibdi'],
    [/\bfayl\w*\s*(?:ni)?\s*o'chir\w*\s*(?:olmay|bo'lmay)\w*/, 'faylni o\'chirolmayapman'],
  ],
  restore_deleted: [
    [/\bo'chir\w*\s*(?:ilgan|gan)\s*fayl\w*\s*(?:ni)?\s*qaytar/, 'o\'chirilgan faylni qaytar'],
    [/\bsavat\w*\s*(?:dan|dagi)\s*(?:ni)?\s*(?:qaytar|tikla|chiqar)/, 'savatdan qaytar'],
    [/\badashib\s*o'chir\w*\s*(?:dim|ib)/, 'adashib o\'chirdim'],
  ],
  run_tests: [
    [/\btest\w*\s*(?:lar)?\s*(?:ni)?\s*(?:yurgiz|ishga tushir|o'tkaz)/, 'testlarni yurgiz'],
    [/\btest\w*\s*(?:lar)?\s*(?:ni)?\s*(?:qil|tekshir)\w*\s*(?:ib ko'r)?/, 'testlarni tekshir'],
    [/\bnpm\s*test/, 'npm test qil'],
  ],
  explain_error: [
    [/\bxatolikni\s+izohlab\s+ber\w*/, "shu xatolikni izohlab ber stack trace"],
    [/\bxato\w*\s*(?:ni|ning)?\s*(?:ma'nosini)?\s*tushuntir/, 'bu xatoni tushuntir'],
    [/\bnima\s*uchun\s*xato\s*(?:ber|chiq)\w*/, 'nima uchun xato beryapti'],
    [/\bbu\s*error\w*\s*nima/, 'bu error nima'],
  ],
  explain_code2: [
    [/\bkod\w*\s*(?:ni)?\s*izohla/, 'kodni izohla'],
    [/\bkod\w*\s*(?:ni)?\s*tushuntir/, 'kodni tushuntir'],
    [/\bbu\s*funksiya\s*nima\s*(?:qil|ish)\w*/, 'bu funksiya nima qiladi'],
  ],
  free_port: [
    [/\bport\w*\s*(?:ni)?\s*bo'shat/, 'portni bo\'shat'],
    [/\bport\w*\s*band\w*\s*(?:ini)?\s*(?:ol|yech|tozala)/, 'port bandligini yech'],
    [/\bport\w*\s*(?:ni)?\s*egalla\w*\s*(?:gan)?\s*(?:narsa|jarayon)\w*\s*(?:ni)?\s*to'xtat/, 'portni egallagan jarayonni to\'xtat'],
  ],
  normalize_audio: [
    [/\bovoz\s*balandlig\w*\s*(?:ini)?\s*tengla/, 'ovoz balandligini tenglashtir'],
    [/\bovoz\w*\s*(?:ni)?\s*(?:bir xil|teng)\s*(?:qil|darajaga)/, 'ovozni bir xil qil'],
    [/\bnormaliz\w*\s*(?:qil|atsiya)/, 'ovozni normalizatsiya qil'],
  ],
  denoise_audio: [
    [/\bfon\s*shovqin\w*\s*(?:ini)?\s*(?:jimlashtir|tozala|olib)/, 'fon shovqinini jimlashtir'],
    [/\bshovqin\w*\s*(?:ni)?\s*(?:tozala|kamaytir|olib tashla)/, 'shovqinni tozala'],
    [/\bovoz\w*\s*(?:dagi)?\s*g'ing'i\w*/, 'ovozdagi g\'ing\'illashni olib tashla'],
  ],
  beat_cut: [
    [/\bkesish\w*\s*(?:ni)?\s*ritm\w*\s*(?:ga)?\s*(?:qo'y|moslash)/, 'kesishni ritmga qo\'y'],
    [/\bmusiqa\s*ritm\w*\s*(?:iga|ga)\s*(?:qarab)?\s*kes/, 'musiqa ritmiga qarab kes'],
    [/\bbit\w*\s*(?:lar)?\s*(?:ga)?\s*kes/, 'bitlarga kes'],
  ],
  av_sync: [
    [/\bovozni\s+video\s+bilan\s+sinxronla\w*/, "ovozni video bilan sinxronla"],
    [/\bovoz\w*\s*(?:va|bilan)\s*video\w*\s*mos\s*emas/, 'ovoz va video mos emas'],
    [/\bovoz\w*\s*(?:video\w*\s*dan)?\s*(?:kech|oldin)\w*\s*(?:ketayap|kelayap)?/, 'ovoz kechikayapti'],
    [/\bsinxron\w*\s*(?:emas|buzilgan|yo'q)/, 'sinxron emas'],
  ],
  find_best_moment: [
    [/\beng\s*yaxshi\s*lahza\w*\s*(?:ni|larni)?\s*top/, 'eng yaxshi lahzani top'],
    [/\bqiziqarli\s*joy\w*\s*(?:lar)?\s*(?:ini)?\s*top/, 'qiziqarli joylarni top'],
    [/\bvideo\w*\s*(?:dan)?\s*eng\s*(?:yaxshi|zo'r)\s*(?:qism|parcha)\w*/, 'videodan eng yaxshi qismni top'],
  ],
  likes_count: [
    [/\bqancha\s*layk\w*\s*(?:bor|yig'il)\w*/, 'qancha layk bor'],
    [/\blayk\w*\s*(?:lar)?\s*(?:ini|ni)?\s*(?:sana|ko'rsat|ayt)/, 'layklarni ko\'rsat'],
    [/\bnecha\s*(?:ta)?\s*yoqtir\w*/, 'necha ta yoqtirish bor'],
  ],
  check_profile: [
    [/\bprofil\w*\s*(?:im|imni)?\s*tekshir/, 'profilimni tekshir'],
    [/\bprofil\w*\s*(?:im|imni)?\s*(?:ko'r|och)\w*/, 'profilimni ko\'rsat'],
    [/\bsahifa\w*\s*(?:m|mni)?\s*qanday\s*(?:ko'rin|tur)\w*/, 'sahifam qanday ko\'rinyapti'],
  ],
  followers_growth: [
    [/\bobunachi\w*\s*(?:lar)?\s*(?:im)?\s*o's\w*\s*(?:di)?\s*mi/, 'obunachilarim o\'sdimi'],
    [/\bobunachi\w*\s*(?:lar)?\s*(?:im)?\s*(?:soni|qancha)/, 'obunachilarim qancha'],
    [/\bfolower\w*|\bfollower\w*/, 'followerlarim qancha'],
  ],
  clean_hashtags: [
    [/\bhashtag\w*\s*(?:lar)?\s*(?:ni)?\s*tozala/, 'hashtaglarni tozala'],
    [/\bxeshteg\w*\s*(?:lar)?\s*(?:ni)?\s*(?:tozala|kamaytir)/, 'xeshteglarni kamaytir'],
    [/\bortiqcha\s*(?:hashtag|teg)\w*\s*(?:lar)?\s*(?:ni)?\s*(?:olib|o'chir)/, 'ortiqcha teglarni olib tashla'],
  ],
  time_there: [
    [/\bu\s*yer\w*\s*(?:da|dagi)\s*(?:hozir)?\s*soat\s*nech/, 'u yerda hozir soat nechi'],
    [/\b(?:da|dagi)?\s*hozir\s*soat\s*nech\w*\s*(?:bo'ldi)?/, 'unda hozir soat nechi'],
    [/\bvaqt\s*farq\w*\s*(?:i|ini)?\s*(?:qancha|ayt)/, 'vaqt farqi qancha'],
  ],
  family_calendar: [
    [/\boila\w*\s*(?:viy)?\s*kalendar\w*\s*(?:ni)?\s*(?:yarat|yasa|och)/, 'oilaviy kalendar yarat'],
    [/\bumumiy\s*kalendar\w*\s*(?:ni)?\s*(?:yarat|yasa)/, 'umumiy kalendar yarat'],
    [/\bkalendar\w*\s*(?:ni)?\s*(?:oila|hamma)\w*\s*bilan\s*(?:bo'lish|ulash)/, 'kalendarni oila bilan ulash'],
  ],
  shared_list: [
    [/\bxarid\s*ro'yxat\w*\s*(?:ini)?\s*birga\s*tut/, 'xarid ro\'yxatini birga tutaylik'],
    [/\bumumiy\s*ro'yxat\w*\s*(?:ni)?\s*(?:yarat|tuz|och)/, 'umumiy ro\'yxat tuz'],
    [/\bro'yxat\w*\s*(?:ni)?\s*(?:oila|u)\w*\s*bilan\s*(?:bo'lish|ulash)/, 'ro\'yxatni oila bilan ulash'],
  ],
  gift_idea: [
    [/\bsovg'a\s+tanla\w*/, "onamga sovg'a tanla tug'ilgan kuniga"],
    [/\bnima\s+sovg'a\s+ma'qul\b/, "bolaga nima sovg'a ma'qul yetti yosh"],
    [/\bkichik\s+sovg'alar\s+top\w*/, "hamkasblarga kichik sovg'alar top"],
    [/\bma'noli\s+sovg'a\s+g'oya\w*/, "arzon lekin ma'noli sovg'a g'oyalari"],
    [/\bsovg'a\s*g'oya\w*\s*(?:si|lari)?\s*(?:ni)?\s*ber/, 'tug\'ilgan kunga sovg\'a g\'oyasi ber'],
    [/\bnima\s*sovg'a\s*(?:qil|ol)\w*/, 'nima sovg\'a qilsam'],
    [/\bsovg'a\s*(?:uchun)?\s*(?:fikr|variant|maslahat)\w*/, 'sovg\'a uchun variant ber'],
  ],
  split_chores: [
    [/\buy\s*ish\w*\s*(?:lar)?\s*(?:ini)?\s*bo'lib/, 'uy ishlarini bo\'lib ber'],
    [/\buy\s*ish\w*\s*(?:lar)?\s*(?:ini)?\s*taqsimla/, 'uy ishlarini taqsimla'],
    [/\bvazifa\w*\s*(?:lar)?\s*(?:ni)?\s*oila\w*\s*(?:ga)?\s*(?:bo'l|taqsim)/, 'vazifalarni oilaga taqsimla'],
  ],
  guest_plan: [
    [/\bmehmon\s*kut\w*\s*(?:ish)?\s*reja\w*/, 'mehmon kutish rejasini tuz'],
    [/\bmehmon\w*\s*(?:lar)?\s*kel\w*/, 'mehmonlar kelyapti nima qilay'],
    [/\bdasturxon\w*\s*(?:ga)?\s*(?:nima|reja)/, 'dasturxonga nima tayyorlasam'],
  ],
  categorize_spend: [
    [/\bchiqim\w*\s*(?:lar)?\s*(?:im|imni)?\s*turkumla/, 'chiqimlarimni turkumla'],
    [/\bxarajat\w*\s*(?:lar)?\s*(?:im|imni)?\s*(?:turkumla|guruhla|ajrat)/, 'xarajatlarimni guruhla'],
    [/\bpul\w*\s*(?:im)?\s*qayer\w*\s*(?:ga)?\s*ket\w*/, 'pulim qayerga ketyapti'],
  ],
  month_spend_compare: [
    [/\boyma[-\s]*oy\w*\s*(?:ni)?\s*solishtir/, 'oyma-oy solishtir'],
    [/\bo'tgan\s*oy\w*\s*bilan\s*solishtir/, 'o\'tgan oy bilan solishtir'],
    [/\bqaysi\s*oy\w*\s*(?:da)?\s*ko'p\s*(?:sarfla|ishlat)\w*/, 'qaysi oyda ko\'p sarfladim'],
  ],
  make_budget: [
    [/\bbyudjet\w*\s*(?:ni)?\s*(?:tuz|yoz|rejalash)/, 'byudjet tuz'],
    [/\bbudjet\w*\s*(?:ni)?\s*(?:tuz|yoz)/, 'budjet tuz'],
    [/\bpul\w*\s*(?:ni)?\s*(?:qanday)?\s*taqsimla\w*/, 'pulni qanday taqsimlasam'],
  ],
  saving_plan: [
    [/\bjamg'arma\s+rejasini\s+tuz\w*/, "jamg'arma rejasini tuz oyiga million"],
    [/\bnimadan\s+voz\s+kech\w*/, "pul yig'ish uchun nimadan voz kechay"],
    [/\btejash\s*reja\w*\s*(?:si|sini)?\s*(?:ber|tuz)/, 'tejash rejasini ber'],
    [/\bqanday\s*teja\w*/, 'qanday tejasam bo\'ladi'],
    [/\bpul\s*yig'\w*\s*(?:ish)?\s*(?:ga)?\s*reja/, 'pul yig\'ishga reja tuz'],
  ],
  remove_languages: [
    [/\bortiqcha\s*til\w*\s*(?:lar)?\s*(?:ni)?\s*o'chir/, 'ortiqcha tillarni o\'chir'],
    [/\bkeraksiz\s*til\w*\s*(?:lar)?\s*(?:ni)?\s*(?:o'chir|olib)/, 'keraksiz tillarni olib tashla'],
    [/\bqaysi\s*til\w*\s*(?:lar)?\s*o'rnatil\w*/, 'qaysi tillar o\'rnatilgan'],
  ],
  clean_downloads: [
    [/\bo'rnatuvchilarni\s+o'chir\w*/, "o'rnatib bo'lingan o'rnatuvchilarni o'chir"],
    [/\beski\s*yuklanma\w*\s*(?:lar)?\s*(?:ni)?\s*(?:tozala|o'chir|ko'rsat)/, 'eski yuklanmalarni tozala'],
    [/\byuklanma\w*\s*(?:lar)?\s*papka\w*\s*(?:sini)?\s*tozala/, 'yuklanmalar papkasini tozala'],
    [/\bdownload\w*\s*(?:lar)?\s*(?:ni)?\s*tozala/, 'downloadlarni tozala'],
  ],
  my_voice_speak: [
    [/\b(?:mening|o'z)\s*ovoz\w*\s*(?:da|bilan)\s*(?:gapir|ayt|o'qi|javob)/, "mening ovozim bilan ayt"],
    [/\bhaqiqiy\s*(?:odam\s*)?ovoz\w*\s*(?:da|bilan)\s*(?:gapir|ayt|o'qi)/, 'haqiqiy odam ovozida gapir'],
    [/\bklon\w*\s*(?:langan)?\s*ovoz\w*\s*(?:da|bilan)?\s*(?:gapir|ayt|o'qi|ishlat)/, 'klonlangan ovozda gapir'],
    [/\bovoz\w*\s*(?:ni)?\s*(?:meni|mening)\s*ovoz\w*\s*(?:ga)?\s*(?:almashtir|o'zgartir)/, 'ovozni mening ovozimga almashtir'],
  ],
  my_voice_record: [
    [/\b(?:shu\s*)?matn\w*\s*(?:ni)?\s*(?:mening|o'z)\s*ovoz\w*\s*(?:da|bilan)\s*(?:yoz|yasa|tayyorla)/, "shu matnni mening ovozimda yozib ber"],
    [/\bovoz\w*\s*(?:li)?\s*(?:fayl|mp3|voiceover|zakadr)\w*\s*(?:ni)?\s*(?:yoz|yasa|tayyorla|qil)/, 'ovozli fayl yasab ber'],
    [/\breels\w*\s*(?:ga|uchun)\s*ovoz\w*\s*(?:ni)?\s*(?:yoz|yasa|tayyorla|qil)/, 'reelsga ovoz yozib ber'],
  ],
  my_voice_limit: [
    [/\bovoz\w*\s*(?:ning)?\s*limit\w*\s*(?:i|idan)?\s*(?:qancha|necha)?\s*(?:qoldi|bormi|ayt|ko'rsat)/, 'ovoz limiti qancha qoldi'],
    [/\belevenlabs\w*\s*(?:da|dagi)?\s*(?:limit|balans|qoldiq)\w*/, 'elevenlabsda limit qancha'],
    [/\bovoz\w*\s*(?:im|imiz)?\s*ishlayapti\s*mi/, 'ovozim ishlayaptimi'],
  ],
  my_voice_setup: [
    [/\bovoz\w*\s*(?:im|imni)?\s*(?:ni)?\s*klonla/, 'ovozimni klonla'],
    [/\bovoz\w*\s*(?:im|imni)?\s*(?:ni)?\s*(?:o'rgat|yodla|o'rganib\s*ol)/, 'ovozimni o\u2018rgat'],
    [/\bklon\w*\s*ovoz\w*\s*(?:ni)?\s*(?:sozla|ula|qo'sh)/, 'klon ovozni sozla'],
  ],
  did_twice: [
    [/\btakrorla\w*\s*(?:b)?\s*(?:yubor|qil|bajar)\w*/, 'takrorlab yubordingiz'],
    [/\bikki\s*marta\s*(?:yubor|qil|bajar|yoz)\w*/, 'ikki marta yubordingiz'],
    [/\bbir\s*xil\s*ish\w*\s*(?:ni)?\s*ikki\s*marta/, 'bir xil ishni ikki marta qildingiz'],
    [/\bbitta\s*(?:xabar|fayl)\w*\s*(?:ni)?\s*ikki\s*marta/, 'bitta xabarni ikki marta yozdingiz'],
  ],
  duplicate_apps: [
    [/\bikki\s*nusxa\s*dastur\w*\s*(?:lar)?\s*(?:ni)?\s*top/, 'ikki nusxa dasturlarni top'],
    [/\btakroriy\s*dastur\w*\s*(?:lar)?\s*(?:ni)?\s*(?:top|ko'rsat)/, 'takroriy dasturlarni ko\'rsat'],
    [/\bbir\s*dastur\w*\s*(?:ning)?\s*ikki\s*nusxa/, 'bir dasturning ikki nusxasi bormi'],
  ],
  review_permissions: [
    [/\bruxsat\w*\s*(?:lar)?\s*(?:ni)?\s*(?:qayta)?\s*ko'rib\s*chiq/, 'ruxsatlarni qayta ko\'rib chiq'],
    [/\bqaysi\s*dastur\w*\s*(?:lar)?\s*(?:ga)?\s*ruxsat\s*ber\w*/, 'qaysi dasturlarga ruxsat berilgan'],
    [/\bmaxfiylik\s*(?:sozlama|ruxsat)\w*\s*(?:ini)?\s*tekshir/, 'maxfiylik sozlamalarini tekshir'],
  ],
  memory_hogs: [
    [/\bxotira\w*\s*(?:ni)?\s*kim\s*ye\w*/, 'xotirani kim yeyapti'],
    [/\bram\w*\s*(?:ni)?\s*(?:kim|nima)\s*(?:ye|ol|band)\w*/, 'ramni nima band qilyapti'],
    [/\bxotira\w*\s*(?:ni)?\s*ko'p\s*(?:ishlat|ol)\w*\s*(?:gan)?\s*dastur/, 'xotirani ko\'p ishlatgan dastur'],
  ],
  auto_clean: [
    [/\bavtomatik\s*tozala\w*\s*(?:sh)?\s*(?:ni)?\s*(?:yoq|qo'y|sozla)/, 'avtomatik tozalashni yoq'],
    [/\bo'zi\s*tozala\w*\s*(?:digan|sin)/, 'o\'zi tozalaydigan qilib qo\'y'],
    [/\bhar\s*(?:kun|hafta)\s*tozala\w*/, 'har hafta tozalab tur'],
  ],
  notif_off: [
    [/\bbildirishnoma\w*\s*(?:lar)?\s*(?:ni)?\s*o'chir/, 'bildirishnomalarni o\'chir'],
    [/\bxabarnoma\w*\s*(?:lar)?\s*(?:ni)?\s*o'chir/, 'xabarnomalarni o\'chir'],
    [/\bbezovta\s*qilma\w*\s*(?:sin)?/, 'bezovta qilmasin'],
  ],
  notif_important: [
    [/\bfaqat\s*muhim\w*\s*(?:ini|larini)?\s*ko'rsat/, 'faqat muhimini ko\'rsat'],
    [/\bmuhim\s*bildirishnoma\w*\s*(?:lar)?\s*(?:ni)?\s*(?:qoldir|ko'rsat)/, 'muhim bildirishnomalarni qoldir'],
    [/\bkeraksiz\s*(?:bildirishnoma|xabarnoma)\w*\s*(?:lar)?\s*(?:ni)?\s*(?:o'chir|yashir)/, 'keraksiz bildirishnomalarni yashir'],
  ],
  notif_unread: [
    [/\bo'qilmagan\w*\s*(?:lar)?\s*(?:ni)?\s*sana/, 'o\'qilmaganlarni sanab ber'],
    [/\bnecha\s*(?:ta)?\s*bildirishnoma\s*(?:bor|kel)\w*/, 'necha ta bildirishnoma bor'],
    [/\bbildirishnoma\w*\s*(?:lar)?\s*(?:ni)?\s*ko'rsat/, 'bildirishnomalarni ko\'rsat'],
  ],
  notif_no_screen: [
    [/\bekran\w*\s*(?:da|ga)?\s*chiqma\w*\s*(?:sin)?/, 'ekranda chiqmasin'],
    [/\bko'rinma\w*\s*(?:sin)?\s*(?:qilib)?\s*(?:qo'y)?/, 'ko\'rinmasin qilib qo\'y'],
    [/\bustiga\s*chiq\w*\s*(?:ib)?\s*(?:turma|qolma)\w*/, 'ustiga chiqib turmasin'],
  ],
  notif_mark_read: [
    [/\bhammasini\s*o'qilgan\s*qil/, 'hammasini o\'qilgan qil'],
    [/\bo'qilgan\s*deb\s*belgila/, 'o\'qilgan deb belgila'],
    [/\bbildirishnoma\w*\s*(?:lar)?\s*(?:ni)?\s*tozala/, 'bildirishnomalarni tozala'],
  ],
  notif_repeat: [
    [/\btakroriy\s*ogohlantirish\w*\s*(?:ni)?\s*to'xtat/, 'takroriy ogohlantirishni to\'xtat'],
    [/\bqayta\s*qayta\s*(?:chiq|ogohlantir)\w*/, 'qayta qayta chiqayapti'],
    [/\bbir\s*xil\s*(?:ogohlantirish|xabar)\w*\s*(?:ni)?\s*(?:to'xtat|o'chir)/, 'bir xil ogohlantirishni to\'xtat'],
  ],
  say_otherwise: [
    [/\bboshqa\s*so'z\w*\s*(?:lar)?\s*bilan\s*ayt/, 'boshqa so\'z bilan ayt'],
    [/\bboshqacha\s*(?:qilib)?\s*(?:ayt|tushuntir)/, 'boshqacha tushuntir'],
    [/\btushunarli\w*\s*(?:roq)?\s*(?:qilib)?\s*ayt/, 'tushunarliroq ayt'],
  ],
  write_it_down: [
    [/^\s*yozib\s*ber\s*$/, 'yozib ber'],
    [/\bovozda\s*emas\s*yoz/, 'ovozda emas yozib ber'],
    [/\bmatn\s*(?:qilib)?\s*yozib\s*(?:ber|qo'y)/, 'matn qilib yozib ber'],
  ],
  voice_robotic: [
    [/\bovoz\w*\s*(?:ing|ingiz)?\s*sun'iy/, 'ovozing sun\'iy chiqyapti'],
    [/\bovoz\w*\s*(?:ing)?\s*robot\w*/, 'ovozing robotga o\'xshaydi'],
    [/\bovoz\w*\s*(?:ing)?\s*(?:yoqmadi|xunuk|g'alati)/, 'ovozing yoqmadi'],
  ],
  too_talkative: [
    [/\bjuda\s*ko'p\s*gapir\w*/, 'juda ko\'p gapiryapsan'],
    [/\bko'p\s*gapirma\w*/, 'ko\'p gapirma'],
    [/\bqisqa\w*\s*(?:roq)?\s*gapir/, 'qisqaroq gapir'],
  ],
  not_understood: [
    [/\bmeni\s*tushunma\w*/, 'meni tushunmadingiz'],
    [/\bgapimni\s*tushunma\w*/, 'gapimni tushunmadingiz'],
    [/\bmen\s*(?:bunday|shunday)\s*demadim/, 'men bunday demadim'],
  ],
  wrong_app_opened: [
    [/\bnoto'g'ri\s*dastur\w*\s*(?:ni)?\s*(?:och|ochdi)/, 'noto\'g\'ri dastur ochdingiz'],
    [/\bbuni\s*(?:men)?\s*so'ramadim/, 'buni men so\'ramadim'],
    [/\bboshqa\s*dastur\w*\s*(?:ni)?\s*och\w*\s*(?:dingiz|di)/, 'boshqa dastur ochdingiz'],
  ],
  not_what_asked: [
    [/\bmen\s*so'ragan\s*(?:narsa|ish)\w*\s*emas/, 'bu men so\'ragan narsa emas'],
    [/\bbu\s*emas\s*(?:ku|edi)?/, 'bu emas'],
    [/\bmen\s*bunisini\s*so'rama\w*/, 'men bunisini so\'ramadim'],
  ],
  slow_reply: [
    [/\bjavob\w*\s*(?:ing)?\s*kech\s*(?:keldi|bo'ldi)/, 'javobing kech keldi'],
    [/\bsekin\s*javob\s*ber\w*/, 'sekin javob beryapsan'],
    [/\buzoq\s*kut\w*/, 'uzoq kutdirding'],
  ],
  screen_frozen: [
    [/\bekran\w*\s*(?:im)?\s*qotib\s*qol\w*/, 'ekranim qotib qoldi'],
    [/\bdastur\w*\s*(?:im)?\s*javob\s*bermay\w*/, 'dastur javob bermayapti'],
    [/\bqotib\s*qol\w*\s*(?:gan)?\s*(?:dastur)?\w*\s*(?:ni)?\s*(?:yop|to'xtat)/, 'qotib qolganni yop'],
  ],
  word_meaning: [
    [/\bbu\s*so'z\s*nima\s*degani/, 'bu so\'z nima degani'],
    [/\bso'z\w*\s*(?:ning)?\s*ma'no\w*\s*(?:si|sini)?\s*(?:ayt|tushuntir)/, 'so\'zning ma\'nosini ayt'],
    [/\bnima\s*degan\s*so'z/, 'nima degan so\'z'],
  ],
  how_in_english: [
    [/\bingliz\w*\s*(?:cha|tilida)\s*qanday\s*(?:ayt|bo'l|yoz)\w*/, 'ingliz tilida qanday aytiladi'],
    [/\bingliz\w*\s*(?:cha|tiliga)\s*(?:ga)?\s*(?:o'gir|tarjima)/, 'ingliz tiliga tarjima qil'],
    [/\brus\w*\s*(?:cha|tilida)\s*qanday\s*(?:ayt|bo'l)\w*/, 'rus tilida qanday aytiladi'],
  ],
  pronounce_it: [
    [/\btalaffuz\w*\s*(?:ini)?\s*(?:eshittir|ayt|ko'rsat)/, 'talaffuzini eshittir'],
    [/\bqanday\s*(?:o'qil|talaffuz)\w*/, 'qanday o\'qiladi'],
    [/\bovoz\w*\s*(?:ing)?\s*bilan\s*(?:ayt|o'qi)\w*\s*(?:ib ber)?/, 'ovoz bilan aytib ber'],
  ],
  explain_example: [
    [/\bmisol\s*bilan\s*tushuntir/, 'misol bilan tushuntir'],
    [/\bmisol\s*(?:ni)?\s*(?:ber|keltir|ko'rsat)/, 'misol keltir'],
    [/\boddiy\w*\s*(?:roq)?\s*(?:qilib)?\s*tushuntir/, 'oddiyroq tushuntir'],
  ],
  short_lesson: [
    [/\bqisqa\s*dars\w*\s*(?:ni)?\s*(?:ber|o'tkaz)/, 'qisqa dars ber'],
    [/\bdars\w*\s*(?:ni)?\s*(?:boshla|o'tkaz)/, 'darsni boshla'],
    [/\bo'rgat\w*\s*(?:ib ber)?\s*(?:chi)?$/, 'o\'rgatib ber'],
  ],
  quiz_me: [
    [/\bsavol\s*ber\w*\s*(?:meni)?\s*(?:sinab|tekshir)/, 'savol ber meni sinab ko\'r'],
    [/\bmeni\s*(?:sinab|imtihon)\w*\s*(?:ko'r|qil)/, 'meni sinab ko\'r'],
    [/\btest\s*(?:savol)?\w*\s*(?:ni)?\s*ber/, 'test savol ber'],
  ],
  my_mistakes: [
    [/\bxato\w*\s*(?:lar)?\s*(?:im|imni)?\s*ayt/, 'xatolarimni ayt'],
    [/\bqayerda\s*xato\s*qil\w*\s*(?:dim)?/, 'qayerda xato qildim'],
    [/\bnima\w*\s*(?:ni)?\s*(?:noto'g'ri|xato)\s*(?:qil|yoz)\w*\s*(?:dim)/, 'nimani xato qildim'],
  ],
  word_of_day: [
    [/\bbugungi\s*so'z\w*\s*(?:ni)?\s*(?:o'rgat|ayt|ber)/, 'bugungi so\'zni o\'rgat'],
    [/\bkun\w*\s*(?:ning)?\s*so'z\w*\s*(?:i|ini)?\s*(?:ayt|ber)/, 'kunning so\'zini ayt'],
    [/\byangi\s*so'z\s*(?:o'rgat|ber|ayt)/, 'yangi so\'z o\'rgat'],
  ],
  daily_drill: [
    [/\bkundalik\s*mashq\w*\s*(?:ni)?\s*ber/, 'kundalik mashq ber'],
    [/\bhar\s*kun\w*\s*(?:ga)?\s*mashq\s*(?:ber|qo'y)/, 'har kunga mashq ber'],
    [/\bmashq\s*(?:ni)?\s*ber\w*$/, 'mashq ber'],
  ],
  check_learned: [
    [/\bo'rgangan\w*\s*(?:im|imni)?\s*tekshir/, 'o\'rganganimni tekshir'],
    [/\bnima\s*o'rgan\w*\s*(?:dim)\s*(?:esla|tekshir)?/, 'nima o\'rgandim'],
    [/\bbilgan\w*\s*(?:im|imni)?\s*(?:sina|tekshir)/, 'bilganimni sinab ko\'r'],
  ],
  scan_paper: [
    [/\bskanerla\w*/, 'bu qog\'ozni skanerla'],
    [/\bqog'oz\w*\s*(?:ni)?\s*(?:raqamli|fayl)\w*\s*(?:ga)?\s*(?:aylantir|o'tkaz)/, 'qog\'ozni faylga o\'tkaz'],
    [/\bskaner\w*\s*(?:dan)?\s*(?:o'tkaz|qil)/, 'skanerdan o\'tkaz'],
  ],
  signature_place: [
    [/\bimzo\s*joy\w*\s*(?:ini)?\s*(?:ko'rsat|top)/, 'imzo joyini ko\'rsat'],
    [/\bqayerga\s*imzo\s*(?:qo'y|chek)\w*/, 'qayerga imzo qo\'yaman'],
    [/\bimzo\s*(?:ni)?\s*(?:qo'y|chek)\w*/, 'imzo qo\'y'],
  ],
  straighten_page: [
    [/\bsahifa\w*\s*(?:ni)?\s*to'g'rila/, 'sahifani to\'g\'rila'],
    [/\brasm\w*\s*(?:ni)?\s*(?:qiyshiq|burilgan)\w*\s*(?:ini)?\s*to'g'rila/, 'rasm qiyshiq to\'g\'rila'],
    [/\bqiyshiq\w*\s*(?:ini)?\s*(?:to'g'rila|tekisla)/, 'qiyshiqligini to\'g\'rila'],
  ],
  bw_document: [
    [/\bqora[-\s]*oq\w*\s*(?:qil|aylantir)/, 'qora-oq qilib ber'],
    [/\bchorno\s*beli\w*|\boq\s*qora\s*qil/, 'oq qora qil'],
    [/\brang\w*\s*(?:ini|larini)?\s*olib\s*tashla/, 'ranglarini olib tashla'],
  ],
  extract_table: [
    [/\bjadval\w*\s*(?:ni)?\s*(?:matn|fayl)\w*\s*(?:dan)?\s*ajratib\s*ol/, 'jadvalni matndan ajratib ol'],
    [/\bjadval\w*\s*(?:ni)?\s*(?:csv|excel)\w*\s*(?:ga)?\s*(?:o'tkaz|aylantir)/, 'jadvalni csv ga o\'tkaz'],
    [/\bjadval\w*\s*(?:ni)?\s*(?:chiqarib|ajratib)\s*(?:ol|ber)/, 'jadvalni ajratib ber'],
  ],
  fill_form: [
    [/\bforma\w*\s*(?:ni)?\s*to'ldir/, 'formani to\'ldir'],
    [/\banketa\w*\s*(?:ni)?\s*to'ldir/, 'anketani to\'ldir'],
    [/\bmaydon\w*\s*(?:lar)?\s*(?:ni)?\s*to'ldir/, 'maydonlarni to\'ldir'],
  ],
  compare_docs: [
    [/\bikki\s*hujjat\w*\s*(?:ni)?\s*solishtir/, 'ikki hujjatni solishtir'],
    [/\bhujjat\w*\s*(?:lar)?\s*(?:ni)?\s*(?:o'zaro)?\s*solishtir/, 'hujjatlarni solishtir'],
    [/\bnima\s*(?:si)?\s*farq\s*qil\w*/, 'nimasi farq qiladi'],
  ],
  handwriting_ocr: [
    [/\bqo'lyozma\w*\s*(?:ni)?\s*matn\w*\s*(?:ga)?\s*aylantir/, 'qo\'lyozmani matnga aylantir'],
    [/\bqo'l\w*\s*(?:da)?\s*yoz\w*\s*(?:ilgan)?\s*(?:ni)?\s*o'qi/, 'qo\'lda yozilganni o\'qi'],
    [/\bdaftar\w*\s*(?:dagi)?\s*(?:ni)?\s*(?:matn|fayl)\w*\s*(?:ga)?\s*(?:o'tkaz|aylantir)/, 'daftardagini matnga o\'tkaz'],
  ],
  similar_thing: [
    [/\bshunga\s*o'xshash\s*(?:narsa|ish)\w*\s*(?:ni)?\s*qil/, 'shunga o\'xshash narsa qil'],
    [/\bo'shanga\s*o'xshat\w*/, 'o\'shanga o\'xshatib qil'],
    [/\bxuddi\s*(?:shunday|o'shanday)\s*qil/, 'xuddi shunday qil'],
  ],
  decide_yourself: [
    [/\bo'zing\w*\s*(?:cha)?\s*hal\s*qil/, 'o\'zingcha hal qil'],
    [/\bo'zing\s*(?:bil|hal)\w*/, 'o\'zing bilganday qil'],
    [/\bmenga\s*(?:farq|ahamiyat)\w*\s*(?:i)?\s*yo'q/, 'menga farqi yo\'q o\'zing qil'],
  ],
  make_comfortable: [
    [/\bmenga\s*qulay\w*\s*(?:bo'ladigan)?\s*(?:qilib)?\s*qo'y/, 'menga qulay bo\'ladigan qilib qo\'y'],
    [/\bqulay\w*\s*(?:roq)?\s*(?:qilib)?\s*sozla/, 'qulayroq sozla'],
    [/\bo'zim\w*\s*(?:ga)?\s*moslab\s*qo'y/, 'o\'zimga moslab qo\'y'],
  ],
  what_you_think: [
    [/\bnima\s*deb\s*o'ylay\w*/, 'nima deb o\'ylaysan'],
    [/\bsening\s*fikr\w*\s*(?:ing)?\s*(?:qanday|nima)/, 'sening fikring qanday'],
    [/\bmaslahat\s*ber\w*$/, 'maslahat ber'],
  ],
  prepare_all: [
    [/\bhammasini\s*tayyorlab\s*qo'y/, 'hammasini tayyorlab qo\'y'],
    [/\bhammasini\s*(?:o'zing)?\s*(?:qilib|tayyorlab)\s*(?:qo'y|ber)/, 'hammasini qilib qo\'y'],
    [/\bhamma\s*narsa\w*\s*(?:ni)?\s*tayyorla/, 'hamma narsani tayyorla'],
  ],
  next_step: [
    [/\bkeyingi\s*qadam\w*\s*nima/, 'keyingi qadam nima'],
    [/\bendi\s*nima\s*qil\w*/, 'endi nima qilaman'],
    [/\bnima\w*\s*(?:dan)?\s*boshla\w*\s*(?:y|ymiz)/, 'nimadan boshlayman'],
  ],
  do_what_you_know: [
    [/\bbilgan\w*\s*(?:ing|ingni)?\s*qil/, 'bilganingni qil'],
    [/\bqo'ling\w*\s*(?:dan)?\s*kel\w*\s*(?:ganini)?\s*qil/, 'qo\'lingdan kelganini qil'],
    [/\bimkoning\w*\s*(?:dagi)?\s*(?:ni)?\s*qil/, 'imkoningdagini qil'],
  ],
  need_time: [
    [/\bmenga\s*vaqt\s*kerak/, 'menga vaqt kerak'],
    [/\bbir\s*oz\s*kut\w*\s*(?:ib tur)?/, 'bir oz kutib tur'],
    [/\bkeyinroq\s*(?:gaplash|qil)\w*/, 'keyinroq gaplashamiz'],
  ],
  dont_forget: [
    [/\besimdan\s*chiqma\w*\s*(?:sin)?/, 'esimdan chiqmasin'],
    [/\besla\w*\s*(?:tib)?\s*(?:tur|qo'y)\w*$/, 'eslatib tur'],
    [/\byodimda\s*(?:bo'l|qol)\w*\s*(?:sin)?/, 'yodimda qolsin'],
  ],
  help_me2: [
    [/^\s*yordam\s*ber\w*\s*(?:chi)?\s*$/, 'yordam ber'],
    [/\bmenga\s*yordam\s*(?:kerak|ber)/, 'menga yordam kerak'],
    [/\bqanday\s*yordam\s*ber\w*\s*(?:asan|olasan)/, 'qanday yordam berolasan'],
  ],

  // ===== 1.26.0 — 7-to'lqin iboralari =====
  start_over: [
    [/\bboshidan\s+boshla\b/, "boshidan boshla"],
    [/^\s*qaytadan\s+boshla\s*$/, "qaytadan boshla"],
    [/^\s*boshidan(?:\s+(?:boshla|qo'y|qoy))?\s*$/, "boshidan"],
  ],
  not_working: [
    [/\bnima\s+ishlamayapti\s+hozir\b/, "nima ishlamayapti hozir"],
    [/\bnimadir\s+ishlamayapti\b/, "nimadir ishlamayapti"],
    [/^\s*ishlamayapti\s*$/, "ishlamayapti"],
    [/^\s*ishlamay\s+qoldi\s*$/, "ishlamay qoldi"],
  ],
  close_all: [
    [/\buxlashdan\s+oldin\s+hammasini\s+yop\w*/, "uxlashdan oldin hammasini yopib chiq"],
    [/^\s*hammasini\s+yop\s*$/, "hammasini yop"],
    [/\bhamma\s+keraksiz\s+(?:narsa|dastur|oyna)\w*\s*(?:ni\s+)?yop\b/, "hamma keraksiz narsani yop"],
    [/\bish\s+tugadi\W*\s*hammasini\s+yop\w*/, "ish tugadi hammasini yop"],
  ],
  speak_it: [
    [/\bovozda\s+o'qib\s+ber\b/, "ovozda o'qib ber"],
    [/\bovozda\s+ayt\b/, "ovozda ayt"],
    [/\bovoz\s+bilan\s+ayt\b/, "ovoz bilan ayt"],
  ],
  watch_messages: [
    [/\bxabarlarni\s+kuzatib\s+tur\b/, "xabarlarni kuzatib tur"],
    [/\byangi\s+xabar\s+kelsa\s+ayt\b/, "yangi xabar kelsa ayt"],
    [/\bmuhim\s+xabar\s+(?:bo'lsa|kelsa)\s+(?:ayt|bildir|xabar\s+ber)\w*/, "muhim xabar bo'lsa ayt"],
  ],
  no_explain: [
    [/^\s*cho'zma\s*$/, "cho'zma"],
    [/\bfaqat\s+natija(?:ni|sini)?\s+ayt\b/, "faqat natijani ayt"],
    [/\btushuntirmasdan\s+qil\b/, "tushuntirmasdan qil"],
    [/\bbosh\s+og'rig'i\s+qilma\b/, "bosh og'rig'i qilma"],
    [/\bortiqcha\s+savol\s+berma\b/, "ortiqcha savol berma"],
  ],
  full_autonomy: [
    [/\bkeyingi\s+safar\s+o'zing\s+qil\w*/, "keyingi safar o'zing qil so'ramasdan"],
    [/\bso'ramasdan\s+qil\b/, "so'ramasdan qil"],
    [/^\s*o'zing\s+tanla\s*$/, "o'zing tanla"],
    [/\bbaribir\s+o'zing\s+qil\b/, "menga baribir o'zing qil"],
    [/\bishni\s+o'zing\s+boshqar\w*/, "ishni o'zing boshqargin"],
    [/\bo'zing\s+nazorat\s+qil\b/, "o'zing nazorat qil"],
    [/\bo'zing\s+hal\s+qil\b/, "qolganini o'zing hal qil"],
  ],
  continue_work: [
    [/\buxlashdan\s+oldin\s+hamma\s+ish\w*/, "uxlashdan oldin hamma ishni yakunla"],
    [/^\s*davomini\s+qil\s*$/, "davomini qil"],
    [/\bqolgan\s+qismini\s+(?:ham\s+)?(?:qil|tugat|bajar)\w*/, "qolgan qismini ham qil"],
    [/\bishni\s+bitir\b/, "ishni bitir"],
    [/\bqolganini\s+tugat\b/, "qolganini tugat"],
  ],
  unfinished_list: [
    [/\byarmida\s+qolgan\s+ish\w*\s+ko'rsat\w*/, "yarmida qolgan ishni ko'rsat"],
    [/\bchala\s+qolgan\s+ish\w*\s+bormi\b/, "chala qolgan ish bormi"],
    [/\bnimalar\s+chala\s+qoldi\b/, "nimalar chala qoldi"],
    [/\bqaysi\s+ish\w*\s+tugamadi\b/, "qaysi ishlar tugamadi"],
  ],
  night_work: [
    [/\bmen\s+uxlayman\s+sen\s+ishla\b/, "men uxlayman sen ishla"],
    [/\bkechasi\s+ishlab\s+tur\b/, "kechasi ishlab tur"],
    [/\btunda\s+yuklab\s+qo'y\b/, "tunda yuklab qo'y"],
  ],
  quiet_please: [
    [/\bbola\s+uxlayapti\b/, "bola uxlayapti sekin"],
    [/\btelefonda\s+gaplashyapman\b/, "telefonda gaplashyapman"],
    [/^\s*majlisdaman\w*(?:\s+jim\s+tur)?\s*$/, "majlisdaman jim tur"],
    [/\bsekin\s+gapir\b/, "sekin gapir"],
  ],
  busy_now: [
    [/\bhozir\s+bandman\b/, "hozir bandman keyin"],
    [/\bdarsdaman\b/, "darsdaman keyin yoz"],
    [/\bovqatlanyapman\b/, "ovqatlanyapman keyin"],
  ],
  good_night: [
    [/^\s*yaxshi\s+tun\s*$/, "yaxshi tun"],
    [/^\s*men\s+uxlayman\s*$/, "men uxlayman"],
    [/\buxlashga\s+ketyapman\b/, "uxlashga ketyapman"],
  ],
  cold_complaint: [
    [/\bsovqotyapman\b/, "sovqotyapman"],
    [/\bxona\s+sovuq\b/, "xona sovuq"],
    [/\bsovuq\s+qotyapman\b/, "sovuq qotyapman"],
  ],
  ready_by: [
    [/\bkechgacha\s+tayyor\s+(?:bo'lsin|qil)\b/, "kechgacha tayyor qil"],
    [/\bertalabgacha\s+tayyor\s+bo'lsin\b/, "ertalabgacha tayyor bo'lsin"],
    [/\bertaga\s+soat\b.*\bboshla\b/, "ertaga soat to'qqizda boshla"],
  ],
  mark_note: [
    [/\bmuhim\s+deb\s+saqla\b/, "muhim deb saqla"],
    [/\bkeyinga\s+qoldirdim\s+deb\s+belgila\b/, "keyinga qoldirdim deb belgila"],
    [/\bmuhim\s+deb\s+belgila\b/, "muhim deb belgila"],
  ],
  work_setup: [
    [/\bish\s+stolini\s+tayyorla\b/, "ish stolini tayyorla"],
    [/\bishga\s+tayyorla\b/, "ishga tayyorla"],
    [/\bish\s+muhitini\s+tayyorla\b/, "ish muhitini tayyorla"],
  ],
  work_hours: [
    [/\bqancha\s+ishladim\s+bugun\b/, "qancha ishladim bugun"],
    [/\bbugun\s+qancha\s+ishladim\b/, "bugun qancha ishladim"],
    [/\beng\s+ko'p\s+nimaga\s+vaqt\s+ketdi\b/, "eng ko'p nimaga vaqt ketdi"],
  ],
  plan_tomorrow: [
    [/\bertaga\s+nima\s+reja\b/, "ertaga nima reja"],
    [/\bertaga\s+nimalar\s+bor\b/, "ertaga nimalar bor"],
    [/\bertangi\s+reja\w*\s*(?:ni\s+)?(?:ayt|ko'rsat|tuz|nima)\w*/, "ertangi rejani ayt"],
  ],
  important_tasks: [
    [/\bqaysi\s+ishlarim\s+qoldi\b/, "qaysi ishlarim qoldi"],
    [/\bmuhim\s+ish\w*\s*(?:ni|lar\w*)?\s+(?:ayt|ko'rsat)\w*/, "muhim ishlarni ayt"],
    [/\bqaysi\s+ishlar\s+muhim\b/, "qaysi ishlar muhim"],
    [/\bmuhim\s+ish\w*\s+qaysi\b/, "muhim ishlar qaysi"],
  ],
  last_msg_from: [
    [/\boxirgi\s+kim\s+yozdi\b/, "oxirgi kim yozdi"],
    [/\bkimdan\s+xabar\s+keldi\b/, "kimdan xabar keldi"],
    [/\boxirgi\s+xabar\s+kimdan\b/, "oxirgi xabar kimdan"],
  ],
  unread_all: [
    [/\bo'qilmaganlarni\s+ko'rsat\b/, "o'qilmaganlarni ko'rsat"],
    [/\bnima\s+o'qilmagan\b/, "nima o'qilmagan"],
    [/\bo'qilmagan\s+nima\s+bor\b/, "o'qilmagan nima bor"],
  ],
  uptime_q: [
    [/\bmac\w*\s+qachon\s+yoqilgan\b/, "mac qachon yoqilgan"],
    [/\bkompyuter\s+qachondan\s+(?:beri\s+)?yoniq\b/, "kompyuter qachondan yoniq"],
    [/\bnecha\s+soat\s+uxladim\b/, "necha soat uxladim"],
  ],
  screen_off: [
    [/\bekranni\s+o'chirib\s+qo'y\b/, "ekranni o'chirib qo'y"],
    [/\bdispleyni\s+o'chir\b/, "displeyni o'chir"],
    [/^\s*ekran(?:ni|i)?\s+o'chir\s*$/, "ekranni o'chir"],
  ],
  reply_msg: [
    [/\bjavob\s+yozib\s+yubor\w*/, "javob yozib yubor"],
    [/\bo'rnimga\s+javob\s+yoz\w*/, "o'rnimga javob yoz"],
    [/\bjavobini\s+yozib\s+yubor\w*/, "javobini yozib yubor"],
  ],

  // ===== 1.27.0 (8-to'lqin) =====
  window_to_space: [
    [/\boyna\w*\s+boshqa\s+monitorga\b/, "oynani boshqa monitorga o't kaz"],
    [/\boynani\s+boshqa\s+(?:stol|ish\s*stoli|space)\w*\s+(?:olib\s+)?o't\w*/, "bu oynani boshqa stolga olib o't"],
    [/\bboshqa\s+stolga\s+(?:olib\s+)?o'tkaz\w*/, "oynani boshqa stolga o'tkaz"],
    [/\bboshqa\s+ekranga\s+olib\s+o't\w*/, "chromeni boshqa ekranga olib o't"],
  ],
  swap_windows: [
    [/\boynalar(?:ni)?\s+(?:o'rnini\s+)?almashtir\w*/, "oynalarni almashtir"],
    [/\bikkala\s+oynani\s+almashtir\w*/, "ikkala oynani almashtir"],
    [/\boynalar\s+o'rni(?:ni)?\s+almashsin\b/, "oynalar o'rni almashsin"],
  ],
  stop_loading: [
    [/\bsahifa(?:ni)?\s+to'xtat\w*\s+yuklan\w*/, "sahifani to'xtat yuklanishini"],
    [/\byuklanish(?:ini|ni)?\s+to'xtat\w*/, "yuklanishini to'xtat"],
    [/\bsahifa\s+yuklanishini\s+bekor\s+qil\w*/, "sahifa yuklanishini bekor qil"],
  ],
  tabs_split: [
    [/\bvaraqlar(?:ni)?\s+ikki\s+oynaga\s+bo'l\w*/, "varaqlarni ikki oynaga bo'l"],
    [/\btablar(?:ni)?\s+ikki\s+oynaga\s+bo'l\w*/, "tablarni ikki oynaga bo'l"],
    [/\bvaraqlarni\s+alohida\s+oynalarga\s+bo'l\w*/, "varaqlarni alohida oynalarga bo'l"],
  ],
  double_click: [
    [/\bikki\s+marta\s+bos\w*/, "ikki marta bos"],
    [/\bikki\s+marta\s+klik\w*/, "ikki marta klik qil"],
    [/\bdabl\s+klik\w*/, "dabl klik qil"],
  ],
  open_nth: [
    [/\bendi\s+ikkinchisini\s+och\w*/, "endi ikkinchisini och"],
    [/\bbirinchi\s+natijani\s+och\w*/, "birinchi natijani och"],
    [/\bro'yxatdan\s+\w+(?:inchi|nchi)sini\s+(?:tanla|och|bos)\w*/, "ro'yxatdan uchinchisini tanla"],
    [/\bbirinchisini\s+ochib\s+ber\w*/, "birinchisini ochib ber"],
  ],
  delete_last: [
    [/\boxirgi\s+gapni\s+o'chirib\s+qaytadan\b/, "oxirgi gapni o'chirib qaytadan yoz"],
    [/\boxirgi\s+yozgan\w*\s+o'chir\w*/, "oxirgi yozganimni o'chir"],
    [/\bshu\s+so'zni\s+o'chir\w*/, "shu so'zni o'chir"],
    [/\bqator(?:ni)?\s+o'chir\w*/, "qatorni o'chir"],
    [/\bmatnni\s+tozala\w*/, "matnni tozala hammasini o'chir"],
  ],
  new_line: [
    [/\bxatboshidan\s+boshla\w*/, "xatboshidan boshla"],
    [/\byangi\s+qator\s+qo'sh\w*/, "yangi qator qo'sh"],
    [/\byangi\s+qatordan\s+(?:yoz|boshla)\w*/, "yangi qatordan boshla"],
    [/\bqator\s+tashla\w*\s+yoz\w*/, "qator tashlab yoz"],
  ],
  goto_text_end: [
    [/\bmatnning\s+oxiriga\s+o't\w*/, "matnning oxiriga o't"],
    [/\bmatn\s+oxiriga\s+tush\w*/, "matn oxiriga tush"],
    [/\bkursorni\s+oxiriga\s+olib\s+bor\w*/, "kursorni oxiriga olib bor"],
  ],
  insert_date: [
    [/\bsana\s+qo'shib\s+yoz\w*/, "shu joyga sana qo'shib yoz"],
    [/\bbugungi\s+sanani\s+yoz\w*/, "bugungi sanani yozib qo'y"],
    [/\bsanani\s+qo'yib\s+yoz\w*/, "sanani qo'yib yoz"],
  ],
  caps_write: [
    [/\bkatta\s+harf(?:lar)?\s+bilan\s+yoz\w*/, "katta harf bilan yoz"],
    [/\bkatta\s+harflarda\s+yoz\w*/, "katta harflarda yoz"],
    [/\bbosh\s+harflar\s+bilan\s+yoz\w*/, "bosh harflar bilan yoz"],
  ],
  press_escape: [
    [/^\s*escape(?:ni)?\s+bos\w*\s*$/, "escape bos"],
    [/\bescape\s+tugmasini\s+bos\w*/, "escape tugmasini bos"],
    [/\besc\s+bos\w*/, "esc bos"],
  ],
  spotlight_open: [
    [/\bspotlight\w*\s+och\w*/, "spotlightni och"],
    [/\bspotlayt\w*\s+och\w*/, "spotlaytni och"],
    [/\bspotlight\s+qidiruv\w*/, "spotlight qidiruvini och"],
  ],
  launchpad_open: [
    [/\blaunchpad\w*\s+och\w*/, "launchpadni och"],
    [/\blanchpad\w*\s+och\w*/, "lanchpadni och"],
    [/\bdasturlar\s+panelini\s+och\w*/, "dasturlar panelini och"],
  ],
  panel_open: [
    [/\bbildirishnoma(?:lar)?\s+panelini\s+och\w*/, "bildirishnomalar panelini och"],
    [/\bboshqaruv\s+markazini\s+och\w*/, "boshqaruv markazini och"],
    [/\bcontrol\s+center\w*\s+och\w*/, "control centerni och"],
  ],
  apple_menu: [
    [/\bapple\s+menyusini\s+och\w*/, "apple menyusini och"],
    [/\bolma\s+menyusini\s+och\w*/, "olma menyusini och"],
    [/\bapl\s+menyusini\s+och\w*/, "apl menyusini och"],
  ],
  context_menu: [
    [/\bkontekst\s+menyusini\s+och\w*/, "kontekst menyusini och"],
    [/\bo'ng\s+tugma\s+menyusini\s+och\w*/, "o'ng tugma menyusini och"],
    [/\bkontekst\s+menyu(?:ni)?\s+chiqar\w*/, "kontekst menyuni chiqar"],
  ],
  sidebar_toggle: [
    [/\byon\s+panelni\s+(?:yashir|ko'rsat|yop|och)\w*/, "yon panelni yashir"],
    [/\basboblar\s+panelini\s+(?:ko'rsat|yashir|och)\w*/, "asboblar panelini ko'rsat"],
    [/\bsidebar(?:ni)?\s+(?:yashir|ko'rsat)\w*/, "sidebarni yashir"],
  ],
  about_app: [
    [/\bdastur\s+haqida\s+oynasini\s+och\w*/, "dastur haqida oynasini och"],
    [/\bdastur\s+haqidagi\s+ma'lumotni\s+och\w*/, "dastur haqidagi ma'lumotni och"],
    [/\babout\s+oynasini\s+och\w*/, "about oynasini och"],
  ],
  menubar_click: [
    [/\btray\s+belgisini\s+bos\w*/, "tray belgisini bos"],
    [/\bmenyu\s+panelidagi\s+belgini\s+bos\w*/, "menyu panelidagi belgini bos"],
    [/\btepadagi\s+belgini\s+bos\w*/, "tepadagi belgini bos"],
  ],
  step_by_step: [
    [/\bqadamma[-\s]?qadam\s+qil\w*/, "qadamma-qadam qil"],
    [/\bhammasini\s+birdan\s+qilma\w*/, "hammasini birdan qilma bo'lib qil"],
    [/\bishni\s+ikkiga\s+bo'lib\s+qil\w*/, "ishni ikkiga bo'lib qil"],
    [/\bbo'lib\s+bo'lib\s+qil\w*/, "bo'lib bo'lib qil"],
  ],
  one_step: [
    [/\bbirinchi\s+qadamni\s+qil\w*/, "birinchi qadamni qil keyin to'xta"],
    [/\btasdiqlamaguncha\s+(?:keyingisiga\s+)?o'tma\w*/, "men tasdiqlamaguncha keyingisiga o'tma"],
    [/\bbitta\s+qadam\s+qil\w*\s+to'xta\w*/, "bitta qadam qilib to'xta"],
  ],
  plan_only: [
    [/\brejani\s+ayt\w*\s+(?:lekin\s+)?(?:hali\s+)?qilma\b/, "rejani ayt lekin hali qilma"],
    [/\bavval\s+rejani\s+ayt\w*\s+keyin\s+so'ra\w*/, "avval rejani ayt keyin so'ra"],
    [/\breja\s+tuz\w*\s+lekin\s+bajarma\w*/, "reja tuz lekin bajarma"],
  ],
  which_step: [
    [/\bqaysi\s+qadamda(?:san|\s+turibsan)\w*/, "qaysi qadamda turibsan"],
    [/\bnecha\s+qadam\s+qoldi\b/, "necha qadam qoldi"],
    [/\bqaysi\s+bosqichda(?:san)?\b/, "qaysi bosqichdasan"],
  ],
  redo_step: [
    [/\boxirgi\s+qadamni\s+qaytar\w*/, "oxirgi qadamni qaytar"],
    [/\bishni\s+boshqatdan\s+boshla\w*/, "ishni boshqatdan boshla"],
    [/\bqaytadan\s+to'g'ri\s+qil\w*/, "qaytadan to'g'ri qil"],
  ],
  timeout_stop: [
    [/\bdaqiqada\s+tugamasa\s+to'xtat\w*/, "besh daqiqada tugamasa to'xtat"],
    [/\btugamasa\s+(?:keyin\s+)?to'xtat\w*/, "tugamasa to'xtat"],
    [/\buzoq\s+cho'zilsa\s+to'xtat\w*/, "uzoq cho'zilsa to'xtat"],
  ],
  still_working: [
    [/\bjarayon\s+necha\s+foizda\b/, "jarayon necha foizda"],
    [/\bqancha\s+vaqt\s+qoldi\s+tugashiga\b/, "qancha vaqt qoldi tugashiga"],
    [/\bnecha\s+daqiqa\s+ketadi\b/, "necha daqiqa ketadi taxminan"],
    [/\bhali\s+tugamadimi\b/, "hali tugamadimi"],
    [/\bqotib\s+qolmadingmi\b/, "qotib qolmadingmi"],
    [/\bishlayapsanmi\s+hali\b/, "ishlayapsanmi hali"],
    [/\bqachon\s+tugaydi\b/, "qachon tugaydi taxminan"],
    [/\bnecha\s+foiz\s+bo'ldi\b/, "necha foiz bo'ldi"],
    [/\bish\s+bitdimi\b/, "ish bitdimi tekshir"],
  ],
  why_slow: [
    [/\bnega\s+(?:bunaqa|buncha)\s+sekin\b/, "nega bunaqa sekin"],
    [/\bnega\s+sekin\s+ishlayapsan\b/, "nega sekin ishlayapsan"],
    [/\bnimaga\s+cho'zilyapti\b/, "nimaga cho'zilyapti"],
  ],
  careful_mode: [
    [/\bshoshilma\s+to'g'ri\s+qil\w*/, "shoshilma to'g'ri qil"],
    [/\bsekin\s+bo'lsa\s+ham\s+aniq\s+qil\w*/, "sekin bo'lsa ham aniq qil"],
    [/\bdiqqat\s+bilan\s+qil\w*/, "diqqat bilan qil bu muhim"],
    [/\bxato\s+bo'lsa\s+to'xtab\s+ayt\w*/, "xato bo'lsa to'xtab ayt"],
  ],
  wrong_target: [
    [/\bbunisi\s+emas\s+oldingisi\b/, "yo'q bunisi emas oldingisi"],
    [/\bboshqasini\s+ochding\b/, "men aytganni emas boshqasini ochding"],
    [/\bikki\s+marta\s+ochib\s+yubording\b/, "ikki marta ochib yubording"],
    [/\badashding\s+shekilli\b/, "adashding shekilli qayta boshla"],
  ],
  what_did_you_do: [
    [/\byozib\s+bo'ldingmi\s+ko'rsat\w*/, "yozib bo'ldingmi ko'rsat"],
    [/\bnima\s+qilganingni\s+ayt\w*/, "nima qilganingni ayt"],
    [/\bnimalar\s+qilding\s+ayt\w*/, "nimalar qilding aytib ber"],
    [/\bqilgan\s+ishlaringni\s+sanab\s+ber\w*/, "qilgan ishlaringni sanab ber"],
  ],
  verify_first: [
    [/\bishonchim\s+komil\s+emas\s+qayta\s+tekshir\w*/, "ishonchim komil emas qayta tekshir"],
    [/\byolg'on\s+gapirma\b/, "yolg'on gapirma tekshirmasdan aytma"],
    [/\bqilmagan\s+bo'lsang\s+qildim\s+dema\b/, "qilmagan bo'lsang qildim dema"],
    [/\bto'g'ri\s+oynada\s+ekanligingga\s+ishonch\b/, "to'g'ri oynada ekanligingga ishonch hosil qil"],
    [/\byozishdan\s+oldin\s+(?:qayerdaligingni\s+)?tekshir\w*/, "yozishdan oldin qayerdaligingni tekshir"],
  ],
  reply_cut: [
    [/\bjavobing\s+kesilib\s+qol\w*/, "javobing kesilib qolyapti"],
    [/\boxirigacha\s+gapirmayaps\w*/, "oxirigacha gapirmayapsan"],
    [/\bjavobing\s+kesilib\s+qoldi\b/, "javobing kesilib qoldi"],
    [/\bqaytadan\s+ayt\w*\s+tushunmadim\b/, "qaytadan ayt tushunmadim"],
    [/\bjavobing\s+chala\s+(?:keldi|qoldi)\b/, "javobing chala qoldi"],
  ],
  false_hearing: [
    [/\bjim\s+turganimda\s+ham\s+eshitdim\s+de\w*/, "jim turganimda ham eshitdim deyapsan"],
    [/\bboshqa\s+odam\s+gapirganda\s+yozma\b/, "boshqa odam gapirganda yozma"],
    [/\bgapirmasam\s+ham\s+yozib\b/, "men gapirmasam ham yozib ketyapsan"],
    [/\bo'zingdan\s+o'zing\s+yozma\b/, "o'zingdan o'zing yozma"],
  ],
  interrupt_rule: [
    [/\bgapimni\s+bo'lma\b/, "gapimni bo'lma oxirigacha eshit"],
    [/\bmen\s+gapirganda\s+to'xta\b/, "men gapirganda to'xta"],
    [/\bgapirayotganingda\s+to'xtatsam\s+to'xta\b/, "gapirayotganingda to'xtatsam to'xta"],
  ],
  show_text_too: [
    [/\bham\s+yoz\s+ham\s+ayt\b/, "javobni ham yoz ham ayt"],
    [/\bjavobni\s+yozib\s+ham\s+ko'rsat\w*/, "javobni yozib ham ko'rsat"],
    [/\byozma\s+ko'rinishda\s+ham\s+ber\w*/, "yozma ko'rinishda ham ber"],
    [/\bmatn\s+qilib\s+ham\s+chiqar\w*/, "matn qilib ham chiqar"],
  ],
  text_only: [
    [/\bovozda\s+o'qima\s+faqat\s+yoz\b/, "javobni ovozda o'qima faqat yoz"],
    [/\bovozsiz\s+ishla\b/, "ovozsiz ishla faqat yozib ko'rsat"],
    [/\bgapirma\s+faqat\s+yoz\w*/, "gapirma faqat yozib ko'rsat"],
    [/\bfaqat\s+yozma\s+javob\s+ber\w*/, "faqat yozma javob ber"],
  ],
  page_loaded: [
    [/\bsahifa\s+(?:to'liq\s+)?yuklandimi\b/, "sahifa to'liq yuklandimi"],
    [/\bsayt\s+ochildimi\b/, "sayt ochildimi tekshir"],
    [/\bsahifa\s+ochilganini\s+tekshir\w*/, "sahifa ochilganini tekshir"],
  ],

  // ===== 1.28.0 (9-to'lqin) =====
  ask_web: [
    [/\bbugun\s+qanday\s+bayram\b/, "bugun qanday bayram"],
    [/\bbu\s+yil\s+qanday\s+yil\b/, "bu yil qanday yil"],
    [/\bqachon\s+o'ynaydi\b/, "o'zbekiston terma jamoasi qachon o'ynaydi"],
    [/\bnima\s+uchun\s+ishlatiladi\b/, "bu dori nima uchun ishlatiladi"],
    [/\bfarqi\s+nima\b/, "m4 va m3 farqi nima"],
    [/\bqachon\s+chiqadi\b/, "yangi iphone qachon chiqadi"],
    [/\bnimadan\s+kelib\s+chiqadi\s+qidir\w*/, "bu xatolik nimadan kelib chiqadi qidir"],
    [/\bma'lumot\s+yig'ib\s+ber\w*/, "shu mavzuda qisqa ma'lumot yig'ib ber"],
    [/\bo'rganib\s+ayt\w*/, "elektron pochta qanday ochiladi o'rganib ayt"],
    [/\bqachon\s+boshlanadi\b/, "ramazon qachon boshlanadi"],
  ],
  days_until: [
    [/\bnecha\s+kun\s+qoldi\b/, "yangi yilgacha necha kun qoldi"],
    [/gacha\s+qancha\s+vaqt\s+qoldi\b/, "bayramgacha qancha vaqt qoldi"],
    [/\bnecha\s+kun\s+bor\s+hali\b/, "necha kun bor hali"],
  ],
  site_safe: [
    [/\bsayt\s+xavfsizmi\b/, "bu sayt xavfsizmi"],
    [/\bsaytga\s+ishonsa\s+bo'ladimi\b/, "bu saytga ishonsa bo'ladimi"],
    [/\bfiribgar\s+sayt\s+emasmi\b/, "firibgar sayt emasmi"],
  ],
  virus_check: [
    [/\bvirus\s+yo'qmi\b/, "bu faylda virus yo'qmi"],
    [/\bvirusga\s+tekshir\w*/, "faylni virusga tekshir"],
    [/\bfayl\s+xavflimi\b/, "bu fayl xavflimi"],
  ],
  privacy_who: [
    [/\bkamera\s+yoniq\s+turibdimi\b/, "kamera yoniq turibdimi"],
    [/\bmikrofonni\s+kim\s+eshitayotgan\w*/, "mikrofonni kim eshitayotganini tekshir"],
    [/\bjoylashuvimni\s+ko'radi\b/, "qaysi dasturlar joylashuvimni ko'radi"],
    [/\bmikrofonni\s+ishlatyapti\b/, "qaysi dasturlar mikrofonni ishlatyapti"],
    [/\bkameraga\s+kim\s+kirishi\b/, "kameraga kim kirishi mumkin ko'rsat"],
    [/\bjoylashuvni\s+qaysi\s+dastur\b/, "joylashuvni qaysi dastur ko'ryapti"],
    [/\breklama\s+kuzatuvini\s+o'chir\w*/, "reklama kuzatuvini o'chir"],
  ],
  wifi_devices: [
    [/\bnotanish\s+qurilma\s+ulanganmi\b/, "notanish qurilma ulanganmi wifiga"],
    [/\bwifi\w*\s+kim\s+ulangan\b/, "wifiga kim ulangan"],
    [/\btarmoqda\s+qanday\s+qurilmalar\s+bor\b/, "tarmoqda qanday qurilmalar bor"],
  ],
  app_trust: [
    [/\bdasturga\s+ishonsa\s+bo'ladimi\b/, "bu dasturga ishonsa bo'ladimi"],
    [/\bdasturni\s+ishonchlimi\s+tekshir\w*/, "shu dasturni ishonchlimi tekshir"],
    [/\bdastur\s+ishonchlimi\b/, "bu dastur ishonchlimi"],
    [/\bimzosi\s+bormi\s+dasturning\b/, "imzosi bormi dasturning"],
  ],
  last_logins: [
    [/\bkim\s+kompyuterimni\s+ochgan\w*/, "kim kompyuterimni ochganini bilsam bo'ladimi"],
    [/\boxirgi\s+kirishlar\s+qachon\b/, "oxirgi kirishlar qachon bo'lgan"],
    [/\bkim\s+(?:mening\s+)?mac\w*\s+kirgan\b/, "kim mening macimga kirgan"],
    [/\bkirish\s+tarixini\s+ko'rsat\w*/, "kirish tarixini ko'rsat"],
  ],
  lock_later: [
    [/\bdaqiqadan\s+keyin\s+qulflan?\w*/, "besh daqiqadan keyin qulflansin"],
    [/\bkeyin\s+qulfla\b/, "ishim tugagach keyin qulfla"],
    [/\bqulflansin\b/, "kompyuter qulflansin"],
  ],
  grammar_check: [
    [/\bgrammatikamni\s+tekshir\w*/, "grammatikamni tekshir shu gapda"],
    [/\bgrammatik\s+to'g'rimi\b/, "bu gap grammatik to'g'rimi"],
    [/\bgap\s+to'g'ri\s+yozilganmi\b/, "gap to'g'ri yozilganmi"],
    [/\bgrammatikasini\s+tekshir\w*/, "grammatikasini tekshir"],
  ],
  synonym: [
    [/\bsinonimlarini\s+ayt\w*/, "sinonimlarini ayt shu so'zning"],
    [/\bsinonim\s+top\w*/, "sinonim top shu so'zga"],
    [/\bsinonimini\s+ayt\w*/, "sinonimini ayt"],
    [/\bboshqa\s+so'z\s+bilan\s+qanday\s+aytiladi\b/, "boshqa so'z bilan qanday aytiladi"],
  ],
  translate_doc: [
    [/\bhujjatni\s+o'zbekchaga\s+o'gir\w*/, "bu hujjatni o'zbekchaga o'girib ber"],
    [/\bfaylni\s+tarjima\s+qil\w*/, "faylni tarjima qil"],
    [/\bhujjatni\s+tarjima\s+qil\w*/, "hujjatni tarjima qilib ber"],
  ],
  dictate: [
    [/\bso'zma-?so'z\s+yoz\w*/, "aytganimni so'zma-so'z yoz o'zgartirma"],
    [/\bto'xtatmasdan\s+yozib\s+bor\w*/, "o'qiganimni to'xtatmasdan yozib bor"],
    [/\byozdiraman\s+tayyor\s+bo'l\w*/, "kun yakunini yozdiraman tayyor bo'l"],
    [/\baytganimni\s+yozib\s+bor\w*/, "aytganimni yozib bor"],
    [/\baytib\s+turaman\s+yozasan\b/, "aytib turaman yozasan"],
    [/\bdiktovka\s+qil\w*/, "diktovka qilamiz"],
  ],
  compose_text: [
    [/\barizasini\s+yoz\w*/, "ishdan bo'shash arizasini yoz"],
    [/\bxabar\s+qilib\s+yozib\s+ber\w*/, "xabar qilib yozib ber keyin yuboraman"],
    [/\byoutube\s+uchun\s+tavsif\s+yoz\w*/, "youtube uchun tavsif yoz"],
    [/\bthumbnail\s+uchun\s+matn\b/, "thumbnail uchun matn o'ylab top"],
    [/\be'lon\s+matnini\s+tuz\w*/, "e'lon matnini tuzib ber"],
    [/\bariza\s+yozib\s+ber\w*/, "ariza yozib ber ishdan bo'shash haqida"],
    [/\btaklifnoma\s+matni\b/, "taklifnoma matni kerak to'yga"],
    [/\bpost\s+yozib\s+ber\w*/, "post yozib ber yangi xizmat haqida"],
    [/\bbio\s+yozib\s+ber\w*/, "qisqa bio yozib ber profilga"],
    [/\bslogan\s+o'ylab\s+top\w*/, "slogan o'ylab top"],
    [/\bnom\s+tanla\w*/, "nom tanla yangi kanalga"],
    [/\breja\s+yozib\s+ber\w*/, "reja yozib ber haftalik"],
  ],
  send_to_phone: [
    [/\btelefonga\s+(shu\s+)?havolani\s+(yubor|jo'nat)\w*/, "telefonga shu havolani jo'nat"],
    [/\btelefonimga\s+(?:havola|link)\s+yubor\w*/, "telefonimga havola yubor"],
    [/\btelefonimga\s+yuborib\s+qo'y\w*/, "telefonimga yuborib qo'y"],
    [/\bo'zimga\s+xabar\s+qilib\s+yubor\w*/, "o'zimga xabar qilib yubor"],
  ],
  bt_connect: [
    [/\bquloqchinni\s+(?:macga\s+)?ula\b/, "quloqchinni macga ula"],
    [/\bquloqchin\s+ulanmayapti\b/, "quloqchin ulanmayapti nima qilay"],
    [/\bbluetooth\s+qurilmani\s+ula\b/, "bluetooth qurilmani ula"],
  ],
  old_downloads: [
    [/\beski\s+yuklanmalarni\s+savatga\b/, "bir oydan eski yuklanmalarni savatga tashla"],
    [/\beski\s+fayllarni\s+savatga\s+tashla\w*/, "eski fayllarni savatga tashla"],
    [/\bishlatilmagan\s+fayllarni\s+top\w*/, "ishlatilmagan fayllarni top"],
  ],
  sort_files: [
    [/\bsana\s+bo'yicha\s+sarala\w*/, "fayllarni sana bo'yicha sarala"],
    [/\bsana\s+bo'yicha\s+tartibla\w*/, "sana bo'yicha tartibla"],
    [/\bhajmi\s+bo'yicha\s+sarala\w*/, "hajmi bo'yicha sarala"],
  ],
  queue_add: [
    [/\bnavbatga\s+qo'shib\s+qo'y\w*/, "navbatga qo'shib qo'y keyin qilasan"],
    [/\bband\s+bo'lsang\s+keyin\s+qil\w*/, "hozir band bo'lsang keyin qil"],
    [/\bnavbatga\s+olib\s+qo'y\w*/, "navbatga olib qo'y"],
  ],
  do_in_order: [
    [/\bikkita\s+ishni\s+ketma-?ket\s+qil\w*/, "ikkita ishni ketma-ket qil"],
    [/\bketma-?ket\s+qil\w*\s+avval\b/, "ikkalasini ketma-ket qil avval birinchisini"],
    [/\bavval\s+birinchisini\s+keyin\s+ikkinchisini\b/, "avval birinchisini keyin ikkinchisini qil"],
    [/\btartib\s+bilan\s+bajar\w*/, "tartib bilan bajar"],
  ],
  ready_when_back: [
    [/\bkelguncha\s+tayyor\s+bo'lsin\b/, "men kelguncha tayyor bo'lsin"],
    [/\bqaytgunimcha\s+tugat\w*/, "qaytgunimcha tugatib qo'y"],
    [/\bkelgunimcha\s+qilib\s+qo'y\w*/, "kelgunimcha qilib qo'y"],
  ],
  queue_clear: [
    [/\bnavbatni\s+tozala\w*/, "navbatni tozala hammasini"],
    [/\bnavbatdagi\s+hammasini\s+bekor\s+qil\w*/, "navbatdagi hammasini bekor qil"],
    [/\bnavbatni\s+bo'shat\w*/, "navbatni bo'shat"],
  ],
  prioritize: [
    [/\bavval\s+muhimini\s+keyin\b/, "avval muhimini keyin qolganini"],
    [/\bmuhim\s+ishlarim\w*\s+birinchi\s+qo'y\w*/, "muhim ishlarimni birinchi qo'y"],
    [/\bbirinchi\s+o'ringa\s+qo'y\w*/, "bu ishni birinchi o'ringa qo'y"],
    [/\bmuhimroq\s+avval\s+shuni\s+qil\w*/, "shu ish muhimroq avval shuni qil"],
    [/\bavval\s+shuni\s+qil\w*\s+keyin\s+qolganini\b/, "avval shuni qil keyin qolganini"],
  ],
  small_talk2: [
    [/\bishlarim\s+ko'payib\s+ketdi\b/, "ishlarim ko'payib ketdi"],
    [/\bstress\s+bos\w*/, "stress bosyapti"],
    [/\bmenga\s+dalda\s+ber\w*/, "menga dalda ber"],
    [/\bmenga\s+maslahat\s+kerak\b/, "menga maslahat kerak"],
    [/\bsen\s+mening\s+do'stimsan\b/, "sen mening do'stimsan"],
    [/\bjahlim\s+chiq\w*/, "jahlim chiqyapti sendan"],
    [/\byaxshi\s+dam\s+ol\b/, "yaxshi dam ol"],
    [/\bertaga\s+ko'rishamiz\b/, "ertaga ko'rishamiz"],
    [/\bqaytib\s+keldim\b/, "qaytib keldim"],
    [/\bsog'indim\s+seni\b/, "sog'indim seni"],
    [/\byaxshi\s+ishladik\s+bugun\b/, "yaxshi ishladik bugun"],
    [/\bo'zbek\s+tilini\s+yaxshi\s+bilasanmi\b/, "o'zbek tilini yaxshi bilasanmi"],
    [/\bsen\s+charchamaysanmi\b/, "sen charchamaysanmi"],
  ],
  remember_me: [
    [/\bmeni\s+eslaysanmi\b/, "meni eslaysanmi kim ekanimni"],
    [/\bkim\s+ekanimni\s+bilasanmi\b/, "kim ekanimni bilasanmi"],
    [/\bismimni\s+eslaysanmi\b/, "ismimni eslaysanmi"],
  ],
  pp_open_project: [
    [/\bpremyerni\s+ochib\s+loyihani\s+yukla\w*/, "premyerni ochib loyihani yukla"],
    [/\bpremiere\w*\s+ochib\s+loyihani\s+och\w*/, "premiereni ochib loyihani och"],
    [/\boxirgi\s+loyihani\s+premyerda\s+och\w*/, "oxirgi loyihani premyerda och"],
  ],
  cuts_show: [
    [/\btimeline\w*da\s+nima\s+bor\b/, "timeline'da nima bor ko'r"],
    [/\bkesilgan\s+joylarni\s+ko'rsat\w*/, "kesilgan joylarni ko'rsat"],
    [/\bkesish\s+nuqtalarini\s+ayt\w*/, "kesish nuqtalarini ayt"],
    [/\bqayerlardan\s+kesilgan\b/, "qayerlardan kesilgan"],
  ],
  video_compress: [
    [/\btelegramga\s+sig'adigan\s+qil\w*/, "videoni telegramga sig'adigan qil"],
    [/\bvideoni\s+siqib\s+ber\w*/, "videoni siqib ber"],
    [/\bvideo\s+hajmini\s+kichraytir\w*/, "video hajmini kichraytir"],
  ],
  // 1.29.0
  hearing_report: [
    [/\bnega\s+meni\s+yomon\s+eshit\w*/, "nega meni yomon eshityapsan"],
    [/\bovozim\s+senga\s+qanday\s+yetib\b/, "ovozim senga qanday yetib boryapti"],
    [/\bmikrofon\s+darajasi\s+yetarlimi\b/, "mikrofon darajasi yetarlimi"],
    [/\bshovqin\s+ko'pmi\s+xonamda\b/, "shovqin ko'pmi xonamda"],
    [/\bqanday\s+eshityapsan\b/, "meni qanday eshityapsan"],
    [/\beshitish\s+(hisobot|holat|tashxis)\w*/, "eshitish hisobotini ber"],
    [/\bovozimni\s+tahlil\s+qil\w*/, "ovozimni tahlil qil"],
    [/\bmikrofon\s+o'lchov\w*/, "mikrofon o'lchovlarini ko'rsat"],
    [/\beshitishingda\s+muammo\s+bormi\b/, "eshitishingda muammo bormi"],
  ],
  tool_fails_q: [
    [/\bqaysi\s+ish\w*\s+(yiqil|xato|ishlamay)\w*/, "qaysi ishlar yiqilyapti"],
    [/\bnimada\s+xato\s+ko'p\b/, "nimada xato ko'p"],
    [/\bqaysi\s+vosita\w*\s+(yiqil|xato|buzil|ishlamay)\w*/, "qaysi vositalar yiqilyapti"],
    [/\bxato(lar)?\s+hisobot\w*/, "xatolar hisobotini ber"],
    [/\bnecha\s+marta\s+xato\s+qil\w*/, "necha marta xato qilding"],
    [/\bijro\s+hisobot\w*/, "ijro hisobotini ko'rsat"],
  ],
  audio_info_q: [
    [/\bqaysi\s+mikrofon\s+ishlayapti\b/, "qaysi mikrofon ishlayapti"],
    [/\bovoz\s+qayerdan\s+chiqyapti\b/, "ovoz qayerdan chiqyapti"],
    [/\bovoz\s+qurilmalar\w*\s+(ko'rsat|ro'yxat|ayt)\w*/, "ovoz qurilmalarini ko'rsat"],
    [/\bqaysi\s+karnay\s+(ishlayapti|ulangan)\b/, "qaysi karnay ulangan"],
    [/\bstandart\s+mikrofon\s+qaysi\b/, "standart mikrofon qaysi"],
  ],
  battery_health_q: [
    [/\bbatareya\w*\s+(salomatlig|holati\s+qanday|sog'lig)\w*/, "batareya salomatligi qanday"],
    [/\b(batareya\w*\s+)?necha\s+sikl\s+bo'lgan\b/, "batareyam necha sikl bo'lgan"],
    [/\bnecha\s+sikl\b/, "necha sikl ishlatilgan"],
    [/\bsikl\s+soni\w*\s+(ayt|ko'rsat|qancha)\w*/, "sikl sonini ayt"],
    [/\bbatareya\w*\s+(eskirgan|almashtir)\w*/, "batareyam eskirganmi"],
    [/\bmaksimal\s+sig'im\w*/, "batareya maksimal sig'imi qancha"],
  ],
  speech_cut_complaint: [
    [/\bgapim\w*\s+bosh\w*\s+kesib\b/, "gapimning boshini kesib yuboryapsan"],
    [/\bgapim\s+yarmida\s+uzil\w*/, "gapim yarmida uzilyapti"],
    [/\bgapimni\s+oxirigacha\s+eshitmayaps\w*/, "gapimni oxirigacha eshitmayapsan"],
  ],
  mic_mode_set: [
    [/\bsezgirlik\w*\s+o'zing\s+sozla\b/, "sezgirlikni o'zing sozla"],
    [/\bmikrofon\w*\s+qayta\s+sozla\b/, "mikrofonni qayta sozla"],
    [/\bqattiq\s+rejim\w*\s+o't\w*/, "qattiq rejimga o't"],
    [/\bsezgir\s+rejim\w*\s+o't\w*/, "sezgir rejimga o't"],
  ],
  stt_complaint: [
    [/\bkar\s+bo'lib\s+qold\w*/, "sen kar bo'lib qolding"],
    [/\byarmini\s+eshitib\b/, "yarmini eshitib yarmini tashlab yuboryapsan"],
    [/\baytmagan\s+gap\w*\s+yozd\w*/, "men aytmagan gapni yozding"],
    [/\bism\w*\s+noto'g'ri\s+yoz\w*/, "ismlarni noto'g'ri yozyapsan"],
    [/\bo'zingdan\s+gap\s+to'qi\w*/, "o'zingdan gap to'qiyapsan"],
    [/\bturkcha\s+deb\s+eshit\w*/, "o'zbekchani turkcha deb eshityapsan"],
  ],
  hear_ability: [
    [/\bsekin\s+gapirsam\s+ham\s+tushun\w*/, "sekin gapirsam ham tushun"],
    [/\buzoqdan\s+gapirsam\s+eshit\w*/, "uzoqdan gapirsam eshitasanmi"],
    [/\bshovqinda\s+ham\s+ishlay\s+olasanmi\b/, "shovqinda ham ishlay olasanmi"],
  ],
  mac_model_q: [
    [/\bmac\w*\s+model\w*\s+qanaqa\b/, "mac modeli qanaqa"],
    [/\bmacos\s+versiya\w*\s+nechchi\b/, "macos versiyasi nechchi"],
    [/\bqanaqa\s+mac\s+bu\b/, "qanaqa mac bu"],
  ],
  usb_devices: [
    [/\busb\s+qurilma\w*\s+(ro'yxat|ko'rsat|ayt)\w*/, "usb qurilmalar ro'yxati"],
    [/\bmonitor\s+ulanganmi\b/, "monitor ulanganmi"],
    [/\busbga\s+nima\s+ulangan\b/, "usbga nima ulangan"],
  ],
  power_usage_q: [
    [/\bqancha\s+quvvat\s+yeyapti\b/, "mac qancha quvvat yeyapti"],
    [/\bquvvatni\s+nima\s+yeyapti\b/, "quvvatni nima yeyapti"],
    [/\benergiya\s+sarfi\s+qancha\b/, "energiya sarfi qancha"],
  ],
  tts_complaint: [
    [/\btalaffuz\w*\s+noto'g'ri\b/, "talaffuzing noto'g'ri"],
    [/\bo'zbekcha\s+ovozing\s+bormi\b/, "o'zbekcha ovozing bormi"],
    [/\bboshqa\s+tilda\s+gapiryapsan\b/, "boshqa tilda gapiryapsan"],
  ],
  reset_app: [
    [/\bhammasini\s+boshidan\s+sozla\b/, "hammasini boshidan sozla"],
    [/\bsozlamalar\w*\s+tiklab?\s+ber\w*/, "sozlamalarni tiklab ber"],
    [/\bboshidan\s+o'rnat\w*/, "boshidan o'rnatib chiq"],
  ],
  yt_stats: [
    [/\bqaysi\s+videom\s+ko'p\s+ko'rilgan\b/, "qaysi videom ko'p ko'rilgan"],
    [/\bobunachi\s+nechta\s+bo'ldi\b/, "obunachi nechta bo'ldi"],
    [/\bkanalim\s+statistika\w*/, "kanalim statistikasi qanday"],
  ],
  keep_free: [
    [/\bkalendarda\s+joy\s+ajrat\w*/, "safarga kalendarda joy ajrat"],
    [/\bdam\s+olish\s+kunlarim\w*\s+bo'sh\s+qoldir\w*/, "dam olish kunlarimni bo'sh qoldir"],
    [/\bshanbaga\s+hech\s+narsa\s+qo'yma\b/, "shanbaga hech narsa qo'yma"],
    [/\byakshanba\w*\s+band\s+qilinmasin\b/, "yakshanba band qilinmasin"],
  ],
  tab_history_find: [
    [/\btarixidan\s+kechagi\s+sayt\w*/, "brauzer tarixidan kechagi saytni top"],
    [/\btarixdan\s+\w*\s*ochgan\s+sayt\w*\s+top\w*/, "tarixdan kecha ochgan saytimni top"],
    [/\bqaysi\s+saytlarga\s+kirganman\b/, "qaysi saytlarga kirganman kecha"],
    [/\btarixni\s+ochib\s+ber\w*/, "tarixni ochib ber"],
  ],
  reopen_tab_q: [
    [/\byopgan\s+varag'?\w*\s+qaytar\w*/, "yopgan varag'imni qaytar"],
    [/\boxirgi\s+yopilgan\s+varaq\w*\s+och\w*/, "oxirgi yopilgan varaqni och"],
    [/\bbekorga\s+yopdim\s+qaytar\w*/, "bekorga yopdim qaytar"],
  ],
  current_site_q: [
    [/\bqaysi\s+saytdaman\b/, "qaysi saytdaman hozir"],
    [/\bqaysi\s+sahifada\s+turibman\b/, "qaysi sahifada turibman"],
    [/\bhozirgi\s+sayt\s+manzil\w*\s+ayt\w*/, "hozirgi sayt manzilini ayt"],
  ],
  page_links: [
    [/\bsahifadagi\s+(hamma\s+)?havolalar\w*\s+(chiqar|ko'rsat|ber)\w*/, "sahifadagi hamma havolalarni chiqar"],
    [/\bhavolalar\s+ro'yxatini\s+ber\w*/, "havolalar ro'yxatini ber"],
    [/\bsahifadagi\s+linklar\w*\s+ko'rsat\w*/, "sahifadagi linklarni ko'rsat"],
  ],
  // 1.30.0
  msg_react: [
    [/\bxabarga\s+(layk|like|yurakcha)\s+bos\w*/, "xabarga like bos"],
    [/\bxabarga\s+reaksiya\s+qo'y\w*/, "xabarga reaksiya qo'y"],
    [/\btapback\s+qo'y\w*/, "tapback qo'y"],
  ],
  find_chat: [
    [/\bchatni\s+qidirib\s+top\w*/, "chatni qidirib top"],
    [/\beski\s+yozishma\w*\s+top\w*/, "eski yozishmani top"],
    [/\byozishmani\s+qidir\w*/, "yozishmani qidir"],
  ],
  tg_channel_post: [
    [/\bkanalimga\s+post\s+qo'y\w*/, "telegram kanalimga post qo'y"],
    [/\bkanalga\s+post\s+(qo'y|joyla|yubor)\w*/, "kanalga post joyla"],
    [/\bkanalimga\s+e'lon\s+qo'y\w*/, "kanalimga e'lon qo'y"],
  ],
  mark_read: [
    [/\bo'qilgan\s+qilib\s+qo'y\w*/, "o'qilmaganlarni o'qilgan qilib qo'y"],
    [/\bo'qilgan\s+deb\s+belgila\w*/, "hammasini o'qilgan deb belgila"],
    [/\bmark\s+as\s+read\b/, "mark as read qil"],
  ],
  mute_chat: [
    [/\bchatni\s+jimga\s+qo'y\w*/, "chatni jimga qo'y"],
    [/\bchatni\s+mute\s+qil\w*/, "chatni mute qil"],
    [/\bguruhni\s+jimga\s+qo'y\w*/, "guruhni jimga qo'y"],
  ],
  finder_view: [
    [/\bro'yxat\s+ko'rinishida\s+och\w*/, "papkani ro'yxat ko'rinishida och"],
    [/\bkatta\s+belgilar\s+qilib\s+ko'rsat\w*/, "fayllarni katta belgilar qilib ko'rsat"],
    [/\bustun\s+ko'rinishiga\s+o't\w*/, "ustun ko'rinishiga o't"],
  ],
  sidebar_add: [
    [/\byon\s+panelga\s+papka\w*\s+qo'sh\w*/, "yon panelga papkani qo'shib qo'y"],
    [/\btez\s+kirishni\s+sozla\w*/, "bu papkaga tez kirishni sozla"],
    [/\bsidebar\w*\s+qo'sh\w*/, "sidebarga qo'sh"],
  ],
  finder_nav: [
    [/\boxirgi\s+ochilgan\s+papkaga\s+qayt\w*/, "oxirgi ochilgan papkaga qayt"],
    [/\byuqori\s+papkaga\s+chiq\w*/, "yuqori papkaga chiq"],
    [/\bbitta\s+papka\s+orqaga\b/, "bitta papka orqaga qayt"],
  ],
  text_rework: [
    [/\babzats\w*\s+qisqartir\w*/, "bu abzatsni qisqartir"],
    [/\bikki\s+barobar\s+uzaytir\w*/, "matnni ikki barobar uzaytir"],
    [/\bro'yxat\s+qilib\s+formatla\w*/, "ro'yxat qilib formatla"],
    [/\bbo'sh\s+qatorlar\w*\s+olib\s+tashla\w*/, "bo'sh qatorlarni olib tashla"],
  ],
  print_dialog: [
    [/\bchop\s+etish\s+oynasini\s+och\w*/, "chop etish oynasini och"],
    [/\bprint\s+oynasini\s+och\w*/, "print oynasini och"],
    [/\bpechat\s+oynasini\s+chiqar\w*/, "pechat oynasini chiqar"],
  ],
  new_doc: [
    [/\byangi\s+hujjat\s+och\w*/, "yangi hujjat och"],
    [/\byangi\s+fayl\s+yaratib\s+och\w*/, "yangi fayl yaratib och"],
    [/\byangi\s+dokument\s+och\w*/, "yangi dokument och"],
  ],
  switch_window2: [
    [/\boynalar\s+orasida\s+almash\w*/, "oynalar orasida almash"],
    [/\bkeyingi\s+oynaga\s+o't\w*/, "keyingi oynaga o't"],
    [/\boynani\s+almashtir\b/, "oynani almashtir"],
  ],
  kbd_action: [
    [/\bkeyingi\s+maydonga\s+o't\w*/, "keyingi maydonga o't"],
    [/\bformani\s+yubor\w*\s+enter\b/, "formani yubor enter bilan"],
    [/\bshift\s+bilan\s+bosib\s+belgila\w*/, "shift bilan bosib belgila"],
    [/\btab\s+bos\w*/, "tab bos"],
  ],
  hotkeys_info: [
    [/\btez\s+tugmalar\w*\s+ayt\w*/, "shu dasturning tez tugmalarini ayt"],
    [/\bskrinshot\s+tugmalar\w*\s+qanaqa\b/, "skrinshot tugmalari qanaqa"],
    [/\bdiktovka\s+tugmasi\s+qaysi\b/, "diktovka tugmasi qaysi"],
    [/\bhotkey\w*\s+qanaqa\b/, "hotkeylari qanaqa"],
  ],
  emoji_picker: [
    [/\bemoji\s+oynasini\s+och\w*/, "emoji oynasini och"],
    [/\bmaxsus\s+belgilar\s+oynasi\w*\s+ko'rsat\w*/, "maxsus belgilar oynasini ko'rsat"],
    [/\bsmaylik\s+oynasini\s+och\w*/, "smaylik oynasini och"],
  ],
  mail_important: [
    [/\bmuhim\s+xatlar\w*\s+ajratib\s+ko'rsat\w*/, "muhim xatlarni ajratib ko'rsat"],
    [/\bmuhim\s+xatlar\w*\s+ko'rsat\w*/, "muhim xatlarni ko'rsat"],
    [/\bbelgilangan\s+xatlar\w*\s+och\w*/, "belgilangan xatlarni och"],
  ],
  spam_check: [
    [/\bspamga\s+tushgan\s+\w*\s*xat\b/, "spamga tushgan kerakli xat bormi"],
    [/\bspam\s+qutisini\s+ko'r\w*/, "spam qutisini ko'rib ber"],
    [/\bjunk\w*\s+nima\s+bor\b/, "junkda nima bor"],
  ],
  mail_old_q: [
    [/\byildan\s+eski\s+xatlar\w*\s+ko'rsat\w*/, "bir yildan eski xatlarni ko'rsat"],
    [/\beski\s+xatlar\w*\s+ko'rsat\w*/, "eski xatlarni ko'rsat"],
    [/\bqadimgi\s+xatlarni\s+top\w*/, "qadimgi xatlarni top"],
  ],
  mail_signature: [
    [/\bimzoni\s+xat\s+oxiriga\s+qo'sh\w*/, "imzoni xat oxiriga qo'sh"],
    [/\bxatga\s+imzo\s+qo'sh\w*/, "xatga imzo qo'shib qo'y"],
    [/\bpochta\s+imzosini\s+sozla\w*/, "pochta imzosini sozla"],
  ],
  retry_rule: [
    [/\bto'xtab\s+qolsa\s+qayta\s+boshla\w*/, "ish to'xtab qolsa qayta boshla"],
    [/\bqayta\s+urinib\s+ko'r\w*/, "qayta urinib ko'r uch martagacha"],
    [/\bishlamasa\s+yana\s+urin\w*/, "ishlamasa yana urin"],
  ],
  show_errors: [
    [/\bxato\s+chiqsa\s+(menga\s+)?(ko'rsat|ayt)\w*/, "xato chiqsa menga ko'rsat"],
    [/\bxatolarni\s+yashirma\w*/, "xatolarni yashirma"],
    [/\bmuammo\s+bo'lsa\s+darhol\s+ayt\w*/, "muammo bo'lsa darhol ayt"],
  ],
  night_schedule: [
    [/\bertalabga\s+tayyorla\w*/, "tungi ishlarni ro'yxatini ertalabga tayyorla"],
    [/\btungi\s+soatga\s+rejalashtir\w*/, "bu ishni tungi soatga rejalashtir"],
    [/\bkompyuter\s+bo'sh\s+bo'lganda\s+qil\w*/, "kompyuter bo'sh bo'lganda qil"],
    [/\bkechasi\s+qilib\s+qo'y\w*/, "kechasi qilib qo'y"],
  ],
  suspicious_proc: [
    [/\bshubhali\s+jarayon\s+bormi\b/, "shubhali jarayon bormi"],
    [/\bshubhali\s+dastur\s+ishlayaptimi\b/, "shubhali dastur ishlayaptimi"],
    [/\bnotanish\s+jarayonlar\w*\s+ko'rsat\w*/, "notanish jarayonlarni ko'rsat"],
  ],
  logout_sessions: [
    [/\bsessiyalarim\w*(?:\s+\S+){0,2}\s+chiqar\w*/, "sessiyalarimni boshqa qurilmalardan chiqar"],
    [/\bboshqa\s+qurilmalardan\s+chiq\w*/, "boshqa qurilmalardan chiqib qo'y"],
    [/\bhamma\s+sessiyani\s+yop\w*/, "hamma sessiyani yop"],
  ],
  private_mode: [
    [/\bmaxfiy\s+rejimda\s+ishla\w*/, "maxfiy rejimda ishla hech narsa saqlama"],
    [/\bhech\s+narsa\s+saqlama\b/, "hech narsa saqlama"],
    [/\binkognito\s+rejimda\s+gaplash\w*/, "inkognito rejimda gaplashamiz"],
  ],
  dictate_punct: [
    [/\bnuqta\s+qo'y\w*/, "nuqta qo'y va yangi gap boshla"],
    [/\byangi\s+abzats\s+boshla\w*/, "yangi abzats boshla"],
    [/\bshu\s+joyga\s+vergul\s+qo'y\w*/, "shu joyga vergul qo'y"],
  ],
  dictate_clean: [
    [/\bxatolarimni\s+to'g'irlab\s+yoz\w*/, "xatolarimni to'g'irlab yoz"],
    [/\bimlosini\s+tuzatib\s+yoz\w*/, "imlosini tuzatib yoz"],
    [/\btoza\s+qilib\s+yozib\s+bor\w*/, "toza qilib yozib bor"],
  ],
  idea_save: [
    [/\bro'yxatga\s+qo'shib\s+qo'y\w*/, "ro'yxatga qo'shib qo'y aytganimni"],
    [/\bg'oyalar\s+faylimga\s+qo'sh\w*/, "g'oyalar faylimga qo'shib qo'y"],
    [/\bg'oyani\s+yozib\s+qo'y\w*/, "bu g'oyani yozib qo'y"],
  ],
  menubar_icons: [
    [/\bovoz\s+belgisi\s+menyuda\s+ko'rinsin\b/, "ovoz belgisi menyuda ko'rinsin"],
    [/\bsoat\s+sekundlari\s+ko'rinsin\b/, "menyu panelida soat sekundlari ko'rinsin"],
    [/\bmenyu\s+paneliga\s+belgi\s+chiqar\w*/, "menyu paneliga belgi chiqar"],
  ],
  dock_size: [
    [/\bdock\s+o'lchamini\s+(kichraytir|kattalashtir|o'zgartir)\w*/, "dock o'lchamini kichraytir"],
    [/\bdockni\s+kichraytir\w*/, "dockni kichraytir"],
    [/\bdockni\s+kattalashtir\w*/, "dockni kattalashtir"],
  ],
  lock_delay: [
    [/\bqulflash\s+vaqtini\s+(uzaytir|o'zgartir|qisqartir)\w*/, "qulflash vaqtini uzaytir"],
    [/\bqulf\s+vaqtini\s+sozla\w*/, "qulf vaqtini sozla"],
    [/\bekran\s+qulfi\s+vaqtini\s+o'zgartir\w*/, "ekran qulfi vaqtini o'zgartir"],
  ],
  trackpad_gesture: [
    [/\buch\s+barmoqli\s+\w*\s*yoq\w*/, "uch barmoqli surishni yoq"],
    [/\btrackpad\s+imo\w*/, "trackpad imo-ishoralarini sozla"],
    [/\bjest\w*\s+yoq\w*/, "jestlarni yoqib ber"],
  ],
  kbd_backlight: [
    [/\bklaviatura\s+yorug'ini\s+o'chir\w*/, "klaviatura yorug'ini o'chir"],
    [/\bklaviatura\s+yorug'ligini\s+(pasaytir|oshir|o'chir)\w*/, "klaviatura yorug'ligini pasaytir"],
    [/\bklaviatura\s+chirog'ini\s+\w*/, "klaviatura chirog'ini yoq"],
    [/\btugmalar\s+yorug'ligi\w*/, "tugmalar yorug'ligini sozla"],
  ],
  default_apps: [
    [/\bstandart\s+brauzer\w*\s+(almashtir|o'zgartir)\w*/, "standart brauzerni almashtir"],
    [/\bstandart\s+pochta\s+dasturi\w*\s+o'zgartir\w*/, "standart pochta dasturini o'zgartir"],
    [/\bdefault\s+brauzer\w*\s+qil\w*/, "chromeni default brauzer qil"],
  ],
  scroll_direction: [
    [/\bg'ildira\w*\s+teskari\s+aylansin\b/, "sichqoncha g'ildiragi teskari aylansin"],
    [/\bskroll\s+yo'nalishini\s+o'zgartir\w*/, "skroll yo'nalishini o'zgartir"],
    [/\bnatural\s+scrolling\w*\s+o'chir\w*/, "natural scrollingni o'chir"],
  ],
  error_code_q: [
    [/\bxato\s+kodi\s+nimani\s+anglatadi\b/, "bu xato kodi nimani anglatadi"],
    [/\berror\s+kodi\s+nima\s+degani\b/, "error kodi nima degani"],
    [/\bxatolik\s+kodi\w*\s+tushuntir\w*/, "xatolik kodini tushuntir"],
  ],
  explain_q: [
    [/\bnima\s+uchun\s+kerak\b/, "bu dastur nima uchun kerak"],
    [/\bmac\s+va\s+windows\s+farqi\b/, "mac va windows farqi nimada"],
    [/\bqaysi\s+formatda\s+saqlasam\b/, "qaysi formatda saqlasam yaxshi"],
    [/\bssd\s+va\s+hdd\s+farqi\b/, "ssd va hdd farqi"],
    [/\bqancha\s+operativ\s+xotira\s+kerak\b/, "qancha operativ xotira kerak montajga"],
  ],
  apply_all: [
    [/\bhammasiga\s+shunday\s+qil\w*/, "hammasiga shunday qil"],
    [/\bqolganlarini\s+ham\b/, "qolganlarini ham"],
    [/\bhammasiga\s+qo'lla\w*/, "hammasiga qo'lla"],
  ],
  skip_next: [
    [/\bshunisini\s+qoldir\w*/, "shunisini qoldir keyingisiga o't"],
    [/\bbuni\s+o'tkazib\s+yubor\w*/, "buni o'tkazib yubor"],
    [/\bkeyingisiga\s+o't\s+buni\s+qoldir\w*/, "keyingisiga o't buni qoldir"],
  ],
  another_variant: [
    [/\bboshqa\s+variantini\s+(ko'rsat|ber)\w*/, "boshqa variantini ko'rsat"],
    [/\bboshqacha\s+variant\s+ber\w*/, "boshqacha variant ber"],
    [/\byana\s+bitta\s+variant\b/, "yana bitta variant"],
  ],
  make_bigger: [
    [/\bshuni\s+kattaroq\s+qil\w*/, "shuni kattaroq qil"],
    [/\bbuni\s+kattalashtir\b/, "buni kattalashtir"],
    [/\bkichikroq\s+qil\s+shuni\b/, "kichikroq qil shuni"],
  ],
  nudge: [
    [/\bozgina\s+(chapga|o'ngga|pastga|yuqoriga)\b/, "ozgina chapga"],
    [/\byana\s+pastroq\b/, "yana pastroq"],
    [/\byana\s+(ozgina|sal)\s+\w*/, "yana ozgina sur"],
  ],
  say_again: [
    [/\bnima\s+deding\s+qaytar\w*/, "nima deding qaytar"],
    [/\boxirgi\s+javobingni\s+qayta\s+ayt\w*/, "oxirgi javobingni qayta ayt"],
    [/\bqaytarib\s+ayt\w*/, "qaytarib ayt"],
  ],
  explain_slow: [
    [/\bsekinroq\s+tushuntir\w*/, "sekinroq tushuntir"],
    [/\bsoddaroq\s+tushuntir\w*/, "soddaroq tushuntir"],
    [/\bqadamma-?qadam\s+tushuntir\w*/, "qadamma-qadam tushuntir"],
  ],
  // 1.31.0
  cal_conflict: [
    [/\byig'ilish\w*\s+to'qnash\w*/, "ikki yig'ilishim to'qnashyaptimi tekshir"],
    [/\btadbirlar\w*\s+ustma-?ust\b/, "tadbirlar ustma-ust tushib qolmadimi"],
    [/\bvaqtlari\s+to'g'ri\s+kelyaptimi\b/, "uchrashuvlar vaqtlari to'g'ri kelyaptimi"],
  ],
  event_note: [
    [/\byig'ilishga\s+izoh\s+qo'sh\w*/, "yig'ilishga izoh qo'shib qo'y"],
    [/\btadbirga\s+joy\s+manzil\w*/, "tadbirga joy manzilini yoz"],
    [/\btadbirga\s+izoh\s+(yoz|qo'sh)\w*/, "tadbirga izoh yoz"],
  ],
  free_day_q: [
    [/\bqaysi\s+kuni\s+bo'sh\b/, "qaysi kuni bo'sh kunim bor"],
    [/\bbo'sh\s+kunim\s+qachon\b/, "bo'sh kunim qachon"],
    [/\bqachon\s+vaqtim\s+bo'sh\b/, "qachon vaqtim bo'sh bo'ladi"],
  ],
  day_plan_q: [
    [/\b(shanba|yakshanba|dushanba|seshanba|chorshanba|payshanba|juma)\s+kuni\s+nima\s+reja\w*/, "shanba kuni nima rejalashtirilgan"],
    [/\bo'sha\s+kuni\s+nima\s+bor\b/, "o'sha kuni nima bor"],
    [/\b(shanba|yakshanba|juma)\w*\s+nima\s+ish\w*\s+bor\b/, "shanbada nima ishlarim bor"],
  ],
  cal_new: [
    [/\byangi\s+kalendar\s+(yarat|och|qo'sh)\w*/, "yangi kalendar yarat ish uchun"],
    [/\balohida\s+kalendar\s+(yarat|och)\w*/, "ish uchun alohida kalendar och"],
    [/\bkalendar\s+qo'shib\s+ber\w*/, "kalendar qo'shib ber"],
  ],
  rename_by_date: [
    [/\bsana\s+bo'yicha\s+nomla\w*/, "rasmlarni sana bo'yicha nomla"],
    [/\bsanasi\s+bilan\s+nomla\w*/, "fayllarni sanasi bilan nomla"],
    [/\bnomiga\s+sana\w*\s+qo'sh\w*/, "nomiga sanasini qo'sh"],
  ],
  play_podcast: [
    [/\bpodkast\w*\s+(qo'y|chal|och|eshit)\w*/, "podkast qo'yib ber"],
    [/\bpodcast\w*\s+(qo'y|chal|och)\w*/, "podcast qo'yib yubor"],
    [/\bbiror\s+podkast\b/, "biror podkast top"],
  ],
  news_today: [
    [/\bbugungi\s+(asosiy\s+)?yangiliklar\w*/, "bugungi asosiy yangiliklar nima"],
    [/\byangiliklar\w*\s+nima\s+gap\b/, "yangiliklarda nima gap"],
    [/\bso'nggi\s+yangiliklar\w*/, "so'nggi yangiliklarni ayt"],
  ],
  holiday_q: [
    [/\bkeyingi\s+bayram\s+qachon\b/, "keyingi bayram qachon"],
    [/\bqanday\s+kun\s+bayram\w*/, "bugun qanday kun bayrammi"],
    [/\bbayram\s+kuni\s+qachon\b/, "bayram kuni qachon keladi"],
  ],
  sports_scores: [
    [/\bfutbol\s+natija\w*/, "futbol natijalarini ko'r"],
    [/\bo'yin\s+hisobi\s+(qancha|necha|nima)\b/, "o'yin hisobi qancha bo'ldi"],
    [/\bkim\s+yutdi\s+kecha\w*/, "kim yutdi kechagi o'yinda"],
  ],
  find_iphone: [
    [/\btelefonim\s+qayerda\w*/, "telefonim qayerdaligini top"],
    [/\bwatchim\s+qayerda\b/, "watchim qayerda"],
    [/\btelefon\s+yaqinida\w*/, "telefon yaqinidami tekshir"],
    [/\btelefonimni\s+top\w*/, "telefonimni topib ber"],
    [/\btelefon\w*\s+(topish\s+uchun\s+)?ovoz\s+chal\w*/, "telefonni topish uchun ovoz chal"],
  ],
  iphone_backup: [
    [/\biphone\s+zaxirasi\w*/, "iphone zaxirasini macka ol"],
    [/\btelefon\w*\s+zaxirasini\s+(ol|qil)\w*/, "telefonning zaxirasini qil"],
    [/\btelefonni\s+mac\w*\s+zaxirala\w*/, "telefonni macka zaxirala"],
  ],
  continuity_cam: [
    [/\bcontinuity\s+camera\b/, "continuity camera ishlat telefon kamerasini"],
    [/\btelefon\s+kamerasini\s+(ishlat|ula)\w*/, "telefon kamerasini ishlat"],
    [/\biphone\s+kamerasidan\s+(rasm|skan)\w*/, "iphone kamerasidan rasm ol"],
  ],
  daily_auto: [
    [/\bishni\s+o'zi\s+qilsin\b/, "har kuni ertalab shu ishni o'zi qilsin"],
    [/\bketma-?ket\s+ochiladigan\b/, "dasturlar ketma-ket ochiladigan qilib ber ertalab"],
    [/\bhar\s+kuni\s+kun\s+yakuni\w*/, "menga har kuni kun yakunini yuboradigan qil"],
    [/\bavtomatik\s+qilib\s+qo'y\w*\s+har\b/, "avtomatik qilib qo'y har kuniga"],
  ],
  auto_dark: [
    [/\bavtomatik\s+(dark|tungi|qorong'i)\s+rejim\w*/, "avtomatik dark rejim kechqurun yoqilsin"],
    [/\b(dark|tungi)\s+rejim\w*\s+kechqurun\s+(yoqilsin|o'zi)\w*/, "tungi rejim kechqurun o'zi yoqilsin"],
    [/\bkechasi\s+o'zi\s+qorong'i\w*/, "kechasi o'zi qorong'i rejimga o'tsin"],
  ],
  sched_shutdown: [
    [/\bkompyuter\s+o'zi\s+o'chsin\b/, "soat oltida kompyuter o'zi o'chsin"],
    [/\bsoat\s+\S+\s+mac\w*\s+o'chir\w*/, "soat o'nda macni o'chir"],
    [/\bjadval\s+bo'yicha\s+o'chsin\b/, "jadval bo'yicha o'chsin kompyuter"],
  ],
  power_alert: [
    [/\b(ulagichdan|quvvatdan|tokdan)\s+uzilsa\b/, "quvvat ulagichdan uzilsa ogohlantir"],
    [/\bzaryad\s+tugasa\s+(ayt|ogohlantir)\w*/, "zaryad tugasa ayt"],
    [/\bquvvat\s+uzilganda\s+xabar\b/, "quvvat uzilganda xabar ber"],
  ],
  shortcut_delete: [
    [/\bqisqartmani\s+o'chir\w*/, "shu qisqartmani o'chirib tashla"],
    [/\bshortcutni\s+o'chir\w*/, "shortcutni o'chir"],
    [/\bqisqartmani\s+olib\s+tashla\w*/, "qisqartmani olib tashla"],
  ],
  backup_disk_q: [
    [/\bzaxira\s+disk\w*\s+ulan\w*/, "zaxira diskim ulanganini tekshir"],
    [/\btime\s+machine\s+diski\s+(bormi|ulanganmi)\b/, "time machine diski ulanganmi"],
    [/\bzaxira\s+diski\s+ishlayaptimi\b/, "zaxira diski ishlayaptimi"],
  ],
  backup_size_q: [
    [/\bzaxira\w*\s+qancha\s+joy\b/, "zaxiradan qancha joy ketgan"],
    [/\bzaxira\s+hajmi\s+(qancha|necha)\b/, "zaxira hajmi qancha"],
    [/\btime\s+machine\s+qancha\s+(joy|hajm)\w*/, "time machine qancha joy olgan"],
  ],
  icloud_file_q: [
    [/\bicloudda\s+(bu|shu)\s+fayl\b/, "icloudda bu fayl bormi"],
    [/\bfayl\s+icloudga\s+chiqqanmi\b/, "fayl icloudga chiqqanmi"],
    [/\bbulutda\s+bormi\s+(bu|shu)\s+fayl\w*/, "bulutda bormi bu fayl"],
  ],
  old_backups_q: [
    [/\beski\s+zaxiralar\w*/, "eski zaxiralarni tozalasa bo'ladimi"],
    [/\bzaxiralarni\s+tozala\w*/, "zaxiralarni tozalash kerakmi"],
    [/\beski\s+nusxalarni\s+o'chirsa\s+bo'ladimi\b/, "eski nusxalarni o'chirsa bo'ladimi"],
  ],
  icloud_sync_q: [
    [/\bicloud\s+sinxron\w*/, "icloud sinxron bo'lyaptimi hozir"],
    [/\bicloud\s+yangilan\w*\s*(bo'lyaptimi|turibdimi)?/, "icloud yangilanib turibdimi"],
    [/\bsinxron\s+bo'lyaptimi\b/, "fayllarim sinxron bo'lyaptimi"],
  ],
  redundant_backup: [
    [/\bikki\s+joyda\s+saqlan\w*/, "fayllarim ikki joyda saqlanadigan qil"],
    [/\bikki\s+nusxada\s+saqla\w*/, "muhim fayllarni ikki nusxada saqla"],
    [/\bzaxira\s+ustiga\s+zaxira\b/, "zaxira ustiga zaxira bo'lsin"],
  ],
  tm_off: [
    [/\btime\s+machine\w*\s+o'chir\w*/, "time machineni o'chirib qo'y vaqtincha"],
    [/\bavtomatik\s+zaxirani\s+o'chir\w*/, "avtomatik zaxirani o'chir"],
    [/\bzaxirani\s+to'xtatib\s+(tur|qo'y)\w*/, "zaxirani to'xtatib tur"],
  ],
  tm_exclusions: [
    [/\bzaxiraga\s+kirmaydi\b/, "qaysi fayllar zaxiraga kirmaydi"],
    [/\bzaxiradan\s+chiqarib\s+tashla\w*/, "bu papkani zaxiradan chiqarib tashla"],
    [/\bzaxira\s+qilinmaydigan\w*/, "zaxira qilinmaydiganlar ro'yxati"],
  ],
  which_choice: [
    [/\bqaysi\s+birini\s+tanlasam\b/, "qaysi birini tanlasam yaxshi"],
    [/\bsenga\s+qolsa\b/, "senga qolsa qaysi variantni olarding"],
    [/\bqaysi\s+dastur\s+yaxshiroq\b/, "qaysi dastur yaxshiroq shu ish uchun"],
    [/\bmosini\s+tanlab\s+ber\w*/, "menga mosini tanlab ber"],
  ],
  pros_cons: [
    [/\bafzallig\w*\s+va\s+kamchilig\w*/, "afzalligi va kamchiligini ayt"],
    [/\bnarxga\s+arziydimi\b/, "shu narxga arziydimi"],
    [/\bfoydasi\s+bormi\b/, "foydasi bormi shuni qilishning"],
    [/\bolsam\s+xato\s+qilmayman\w*/, "shuni olsam xato qilmaymanmi"],
    [/\barzonroq\s+variant\w*/, "arzonroq varianti bormi"],
    [/\bkutgan\s+ma'qulmi\b/, "kutgan ma'qulmi yoki hozir qilay"],
  ],
  compare_opts: [
    [/\bikkalasini\s+solishtir\w*/, "ikkalasini solishtirib ber"],
    [/\bikkovini\s+solishtir\w*/, "ikkovini solishtir"],
    [/\bqaysi\s+biri\s+kuchli\w*\s+solishtir\w*/, "qaysi biri kuchliroq solishtir"],
  ],
  best_three: [
    [/\beng\s+yaxshi\s+uchtasini\b/, "eng yaxshi uchtasini ayt"],
    [/\beng\s+zo'r\s+uchta\w*/, "eng zo'r uchtasini ko'rsat"],
    [/\btop\s+uchlik\w*/, "top uchlikni ayt"],
  ],
  order_advice: [
    [/\bqaysi\s+tartibda\b/, "qaysi tartibda qilgan ma'qul"],
    [/\btezroq\s+usul\w*/, "tezroq usulini ayt"],
    [/\bxavfsizroq\s+yo'l\w*/, "xavfsizroq yo'li qaysi"],
    [/\bustunlik\s+jadval\w*/, "ustunlik jadvalini tuzib ber"],
  ],
  share_link: [
    [/\bhavola\s+bilan\s+ulash\w*/, "faylni havola bilan ulash qil"],
    [/\bko'ra\s+oladigan\s+qil\w*/, "shu papkani do'stimga ber ko'ra oladigan qil"],
    [/\bicloud\s+havolasini\b/, "icloud havolasini yarat shu hujjatga"],
    [/\bkim\s+ko'rganini\b/, "ulashganlarimni kim ko'rganini bilsa bo'ladimi"],
    [/\bulashishni\s+to'xtat\w*/, "ulashishni to'xtat endi ko'rmasin"],
    [/\bbirga\s+tahrirlaydigan\b/, "hujjatni birga tahrirlaydigan qil"],
    [/\bkirish\s+havolasini\s+o'chir\w*/, "parolsiz kirish havolasini o'chir"],
  ],
  guest_user: [
    [/\bmehmon\s+foydalanuvchi\w*/, "mehmon foydalanuvchi ochib ber kompyuterda"],
    [/\bguest\s+(user|akkaunt)\w*/, "guest user yoq"],
    [/\bmehmon\s+akkaunt\w*/, "mehmon akkaunt och"],
  ],
  file_password: [
    [/\bfaylga\s+parol\s+qo'y\w*/, "faylga parol qo'yib yubor"],
    [/\bparol\s+bilan\s+yubor\w*/, "hujjatni parol bilan yubor"],
    [/\bparolli\s+qilib\s+(yubor|saqla)\w*/, "parolli qilib yubor"],
  ],
  share_window: [
    [/\bbitta\s+oynasini\s+ulash\w*/, "ekranimning faqat bitta oynasini ulash"],
    [/\bfaqat\s+\S+\s+oynani\s+ko'rsat\w*\s+zoom\w*/, "faqat bitta oynani ko'rsat zoomda"],
    [/\boynani\s+ulash\w*\s+(zoom|meet)\w*/, "oynani ulash zoomda"],
  ],
  delivery_check: [
    [/\byetib\s+bordimi\b/, "fayl yuborilganini tasdiqla yetib bordimi"],
    [/\byuborilganini\s+tekshir\w*/, "xabar yuborilganini tekshir"],
    [/\bo'qidimi\s+xabarimni\b/, "o'qidimi xabarimni"],
  ],
  tail_log: [
    [/\blog\s+oqimi\w*/, "log oqimini ko'rsatib tur serverniki"],
    [/\bserver\s+log\w*\s+(ko'rsat|o'qi)\w*/, "server logini ko'rsat"],
    [/\bloglarni\s+kuzatib\s+tur\w*/, "loglarni kuzatib tur"],
  ],
  env_file_check: [
    [/\benv\s+faylini\s+tekshir\w*/, "env faylini tekshir kalit bormi"],
    [/\benv\s+da\s+kalit\s+bormi\b/, "env da kalit bormi"],
    [/\benv\s+faylida\s+nima\s+bor\b/, "env faylida nima bor"],
  ],
  outdated_deps: [
    [/\bkutubxona\s+eskirgan\b/, "qaysi kutubxona eskirgan tekshir"],
    [/\bpaketlar\w*\s+eskirgan\w*\s+(bormi|tekshir)\w*/, "paketlardan eskirganlari bormi"],
    [/\bnpm\s+outdated\b/, "npm outdated qilib ber"],
  ],
  write_readme: [
    [/\breadme\s+yozib\s+ber\w*/, "readme yozib ber loyihaga"],
    [/\breadme\s+(yarat|tuz)\w*/, "readme yaratib ber"],
    [/\bloyihaga\s+hujjat\s+yoz\w*/, "loyihaga hujjat yozib ber"],
  ],
  db_migrate: [
    [/\bmigratsiyasini\s+(yugurtir|yurgiz|ishga)\w*/, "database migratsiyasini yugurtir"],
    [/\bmigration\w*\s+(yugurtir|run)\w*/, "migrationlarni yugurtir"],
    [/\bbaza\s+migratsiya\w*/, "baza migratsiyasini qil"],
  ],
  lang_cleanup: [
    [/\btillarni\s+o'chir\w*/, "ishlatilmayotgan tillarni o'chirsa bo'ladimi"],
    [/\btil\s+fayllarini\s+(o'chir|tozala)\w*/, "til fayllarini tozala"],
    [/\bkeraksiz\s+tillar\w*/, "keraksiz tillarni olib tashla"],
  ],
  mem_hog: [
    [/\bxotirani\s+band\s+qilgan\b/, "xotirani band qilgan jarayonni ayt"],
    [/\bramni\s+(yeb|band)\w*/, "ramni yeb qo'yayotgan nima"],
    [/\boperativni\s+band\s+qil\w*/, "operativni band qilgan dastur qaysi"],
  ],
  old_ios_backups: [
    [/\biphone\s+zaxiralarini\s+top\w*/, "eski iphone zaxiralarini top macda"],
    [/\btelefon\s+zaxiralari\s+qancha\s+joy\w*/, "telefon zaxiralari qancha joy olgan"],
    [/\beski\s+iphone\s+backup\w*/, "eski iphone backuplarni ko'rsat"],
  ],
  app_leftovers: [
    [/\bqoldiqlarini\s+tozala\w*/, "dastur qoldiqlarini tozala o'chirilganlarning"],
    [/\bdastur\s+qoldiqlar\w*/, "dastur qoldiqlari qolganmi"],
    [/\bo'chirilgan\s+dasturlardan\s+qolgan\w*/, "o'chirilgan dasturlardan qolganlarni top"],
  ],
  sys_data_q: [
    [/\btizim\s+ma'lumotlari\s+nega\b/, "tizim ma'lumotlari nega shuncha katta"],
    [/\bsystem\s+data\s+(nega|nima|qancha)\b/, "system data nega katta"],
    [/\btizim\s+ma'lumotlari\s+qancha\b/, "tizim ma'lumotlari qancha joy olgan"],
  ],
  big_attachments: [
    [/\bmail\s+biriktirmalarini\s+top\w*/, "katta mail biriktirmalarini top"],
    [/\bkatta\s+biriktirmali\s+xatlar\w*/, "katta biriktirmali xatlarni ko'rsat"],
    [/\bbiriktirmalar\s+qancha\s+joy\w*/, "biriktirmalar qancha joy olgan"],
  ],
  // 1.32.0
  fill_template: [
    [/\bshablonini\s+to'ldirib\s+ber\w*/, "shartnoma shablonini to'ldirib ber"],
    [/\bshablonni\s+to'ldir\w*/, "shablonni to'ldir"],
    [/\bformani\s+to'ldirib\s+ber\w*/, "formani to'ldirib ber"],
  ],
  page_format: [
    [/\ba4\s+formatga\s+keltir\w*/, "sahifani a4 formatga keltir"],
    [/\bsahifa\s+o'lchamini\s+o'zgartir\w*/, "sahifa o'lchamini o'zgartir"],
    [/\balbom\s+holatiga\s+o'tkaz\w*/, "sahifani albom holatiga o'tkaz"],
  ],
  doc_style: [
    [/\bsarlavhalarni\s+kattaroq\s+qil\w*/, "sarlavhalarni kattaroq qil hujjatda"],
    [/\babzatslar\s+orasini\s+kengaytir\w*/, "abzatslar orasini kengaytir"],
    [/\bqator\s+oralig'ini\s+(oshir|kengaytir)\w*/, "qator oralig'ini oshir"],
  ],
  insert_table: [
    [/\bjadval\s+qo'shib\s+ber\w*/, "jadval qo'shib ber uch ustunli"],
    [/\bmatnni\s+jadvalga\s+aylantir\w*/, "matnni jadvalga aylantir"],
    [/\bjadval\s+joylashtir\w*/, "hujjatga jadval joylashtir"],
  ],
  extract_items: [
    [/\bhamma\s+sanalarni\s+top\w*/, "hujjatdagi hamma sanalarni top"],
    [/\bismlarni\s+ro'yxat\s+qilib\s+ber\w*/, "matndagi ismlarni ro'yxat qilib ber"],
    [/\bmatndagi\s+raqamlarni\s+(ajrat|chiqar)\w*/, "matndagi raqamlarni ajrat"],
  ],
  close_gaps: [
    [/\bbo'shliqlarni\s+yop\w*/, "timeline dagi bo'shliqlarni yop"],
    [/\bkliplar\s+orasidagi\s+bo'shliq\w*/, "kliplar orasidagi bo'shliqni ol"],
    [/\bclose\s+gap\w*/, "close gap qilib ber"],
  ],
  trim_intro: [
    [/\bintro\w*\s+(?:\S+\s+){0,3}qisqartir\w*/, "intro qismini uch soniyaga qisqartir"],
    [/\bboshini\s+qisqartir\w*\s+video\w*/, "boshini qisqartir videoning"],
    [/\bintroni\s+kes\w*/, "introni kesib qisqart"],
  ],
  use_proxy: [
    [/\bproxy\s+fayllar\w*/, "proxy fayllar bilan ishla original og'ir"],
    [/\bproksi\s+bilan\s+montaj\w*/, "proksi bilan montaj qil"],
    [/\bproxy\s+yarat\w*\s+kliplar\w*/, "proxy yarat kliplarga"],
  ],
  pp_denoise: [
    [/\bshovqinini\s+premiere\s*da\s+tozala\w*/, "audio shovqinini premiere da tozala"],
    [/\bpremiere\w*\s+shovqin\w*\s+(tozala|kamaytir)\w*/, "premiereda shovqinni kamaytir"],
    [/\bdenoise\s+(qil|qo'y)\w*/, "denoise qilib ber"],
  ],
  sub_price_check: [
    [/\bobuna\s+narxi\s+oshgan\w*/, "obuna narxi oshganini tekshir"],
    [/\bnarxi\s+ko'tarilganmi\s+obuna\w*/, "narxi ko'tarilganmi obunaning"],
    [/\bobuna\s+summasi\s+o'zgargan\w*/, "obuna summasi o'zgarganmi"],
  ],
  appstore_subs: [
    [/\bapp\s+store\s+obunalarim\w*/, "app store obunalarimni ochib ber"],
    [/\bobunalarim\w*\s+app\s+store\w*/, "obunalarimni app storeda ko'rsat"],
    [/\bapple\s+obunalari\w*/, "apple obunalarini och"],
  ],
  sub_downgrade: [
    [/\barzonroq\s+tarifga\s+o'tkaz\w*/, "obunani arzonroq tarifga o'tkaz"],
    [/\btarifni\s+pasaytir\w*/, "tarifni pasaytir"],
    [/\bobunani\s+to'xtatib\s+tur\w*\s+mumkinmi\b/, "obunani to'xtatib turish mumkinmi"],
  ],
  sub_card_q: [
    [/\bqaysi\s+kartadan\s+yechil\w*/, "qaysi kartadan yechilyapti obuna"],
    [/\bqaysi\s+kartaga\s+ulangan\s+obuna\w*/, "qaysi kartaga ulangan obuna"],
    [/\bto'lov\s+kartasini\s+ko'rsat\w*\s+obuna\w*/, "to'lov kartasini ko'rsat obunaning"],
  ],
  sub_price_q: [
    [/\bobunasi\s+talabalarga\s+arzon\w*/, "spotify obunasi talabalarga arzonmi"],
    [/\bobuna\s+qancha\s+turadi\b/, "obuna qancha turadi"],
    [/\bstudent\s+(tarif|chegirma)\w*/, "student tarifi bormi"],
  ],
  free_alt: [
    [/\bo'rniga\s+nima\s+ishlat\w*/, "keynote o'rniga nima ishlatsam bo'ladi"],
    [/\bbepul\s+muqobili\s+bormi\b/, "shu servisning bepul muqobili bormi"],
    [/\bbepul\s+o'rnini\s+bosadigan\w*/, "bepul o'rnini bosadigani bormi"],
    [/\btekin\s+varianti\s+bormi\b/, "tekin varianti bormi shu dasturning"],
  ],
  train_schedule: [
    [/\bpoyezd\s+jadvalini\s+(ko'r|och)\w*/, "samarqandga poyezd jadvalini ko'r"],
    [/\bpoyezd\s+chiptasi\w*/, "poyezd chiptasini ko'r"],
    [/\btemir\s+yo'l\s+jadval\w*/, "temir yo'l jadvalini och"],
  ],
  itinerary: [
    [/\byo'l\s+xaritasini\s+tuz\w*/, "yo'l xaritasini tuzib ber uch kunlik"],
    [/\bsayohat\s+rejasini\s+tuz\w*/, "sayohat rejasini tuzib ber"],
    [/\bmarshrut\s+tuzib\s+ber\w*/, "marshrut tuzib ber ikki kunlik"],
  ],
  local_apps_q: [
    [/\bu\s+yerdagi\s+taksi\s+ilovasi\b/, "u yerdagi taksi ilovasi qaysi"],
    [/\bqaysi\s+ilova\s+ishlaydi\s+u\s+yerda\b/, "qaysi ilova ishlaydi u yerda"],
    [/\bmahalliy\s+taksi\w*/, "mahalliy taksi qaysi"],
  ],
  travel_insurance_q: [
    [/\bsayohat\s+sug'urtasi\b/, "sayohat sug'urtasi qancha"],
    [/\bsafar\s+sug'urtasi\w*/, "safar sug'urtasi kerakmi"],
    [/\bsug'urta\s+qancha\s+turadi\s+safar\w*/, "sug'urta qancha turadi safarga"],
  ],
  jetlag_tips: [
    [/\bvaqt\s+farqiga\s+\w*\s*moslash\w*/, "vaqt farqiga qanday moslashsam bo'ladi"],
    [/\bjetlag\w*/, "jetlagdan qanday qutulsam"],
    [/\bsoat\s+farqiga\s+o'rganish\w*/, "soat farqiga o'rganish qiyin"],
  ],
  nearby_places: [
    [/\byaqin\s+atrofdagi\s+(oshxona|restoran|kafe|dorixona|do'kon)\w*/, "yaqin atrofdagi oshxonalarni ko'rsat"],
    [/\byaqinimdagi\s+(kafe|restoran|dorixona)\w*/, "yaqinimdagi kafelarni top"],
    [/\batrofda\s+nima\s+bor\s+(yegulik|oshxona)\w*/, "atrofda nima bor yegulik"],
  ],
  calorie_q: [
    [/\bkaloriya\s+norma\w*/, "bir kunlik kaloriya normam qancha"],
    [/\btaomning\s+kaloriyasi\b/, "shu taomning kaloriyasi qancha"],
    [/\bqancha\s+suv\s+ichish\w*/, "qancha suv ichishim kerak kuniga"],
    [/\bnecha\s+kaloriya\b/, "bunda necha kaloriya bor"],
  ],
  meal_plan: [
    [/\bhaftalik\s+menyu\w*/, "haftalik menyu tuzib ber"],
    [/\bnonushta\s+g'oyalar\w*/, "nonushta g'oyalarini ayt"],
    [/\bmehmonlarga\s+nima\s+pishiray\b/, "mehmonlarga nima pishiray o'n kishiga"],
    [/\bnima\s+pishiray\s+bugun\b/, "nima pishiray bugun"],
  ],
  shopping_list: [
    [/\bxarid\s+ro'yxatini\s+(yoz|tuz)\w*/, "xarid ro'yxatini yozib ber bozorga"],
    [/\bbozorlik\s+ro'yxati\w*/, "bozorlik ro'yxatini yozib qo'y"],
    [/\bdo'konga\s+ro'yxat\s+(yoz|qil)\w*/, "do'konga ro'yxat yozib ber"],
  ],
  substitute_q: [
    [/\bo'rniga\s+nima\s+ishlatsa\s+bo'ladi\b/, "shakar o'rniga nima ishlatsa bo'ladi"],
    [/\bo'rnini\s+nima\s+bosadi\b/, "tuxum o'rnini nima bosadi"],
    [/\bnimaga\s+almashtirsa\s+bo'ladi\b/, "yog'ni nimaga almashtirsa bo'ladi"],
  ],
  night_shift: [
    [/\bnight\s+shift\w*/, "night shiftni hozir yoq"],
    [/\biliq\s+rangga\s+o'tkaz\w*/, "ekranni iliq rangga o'tkaz kech bo'ldi"],
    [/\bekran\w*\s+sariq\w*\s+(rejim|qil)\w*/, "ekranni sariq rejimga qil"],
  ],
  sleep_later: [
    [/\b\S+\s+soatdan\s+keyin\s+uxlat\w*/, "kompyuterni bir soatdan keyin uxlat"],
    [/\bkeyinroq\s+uxlat\w*\s+mac\w*/, "keyinroq uxlat macni"],
    [/\b\S+\s+daqiqadan\s+keyin\s+uxlat\w*/, "o'n daqiqadan keyin uxlat"],
  ],
  sleep_health_q: [
    [/\buyqum\s+yetarlimi\b/, "uyqum yetarlimi qanday bilsam bo'ladi"],
    [/\buyqu\s+sifatim\w*/, "uyqu sifatimni qanday bilaman"],
    [/\bqancha\s+uxlashim\s+kerak\b/, "qancha uxlashim kerak"],
  ],
  bedtime_checklist: [
    [/\buxlashdan\s+oldin\s+nimalarni\s+tekshir\w*/, "uxlashdan oldin nimalarni tekshiray"],
    [/\byotishdan\s+oldin\s+nima\s+qilay\b/, "yotishdan oldin nima qilay"],
    [/\buxlash\s+oldidan\s+ro'yxat\w*/, "uxlash oldidan ro'yxatni ayt"],
  ],
  reading_list: [
    [/\bmaqolalarni\s+ro'yxatga\s+sol\w*/, "o'qishim kerak maqolalarni ro'yxatga sol"],
    [/\bo'qish\s+ro'yxatiga\s+qo'sh\w*/, "o'qish ro'yxatiga qo'shib qo'y"],
    [/\bkeyin\s+o'qiyman\s+saqla\w*/, "keyin o'qiyman saqlab qo'y"],
  ],
  glossary: [
    [/\batamalarni\s+izohlab\s+ber\w*/, "matndagi atamalarni izohlab ber"],
    [/\bterminlarni\s+tushuntir\w*/, "terminlarni tushuntirib ber"],
    [/\bso'zlarning\s+ma'nosini\s+(ayt|izohla)\w*\s+matndagi\b/, "so'zlarning ma'nosini ayt matndagi"],
  ],
  author_books: [
    [/\bmuallifning\s+boshqa\s+kitoblari\w*/, "shu muallifning boshqa kitoblarini top"],
    [/\byozuvchining\s+kitoblari\w*/, "yozuvchining kitoblarini ko'rsat"],
    [/\byana\s+nima\s+yozgan\s+bu\s+(muallif|yozuvchi)\w*/, "yana nima yozgan bu muallif"],
  ],
  pdf_toc: [
    [/\bmundarijasini\s+ko'rsat\w*/, "pdf ning mundarijasini ko'rsat"],
    [/\bmundarija\s+bormi\b/, "bu pdfda mundarija bormi"],
    [/\bbo'limlarini\s+ko'rsat\w*\s+pdf\w*/, "bo'limlarini ko'rsat pdfning"],
  ],
  simplify_text: [
    [/\bsoddalashtirib\s+qayta\s+yoz\w*/, "matnni soddalashtirib qayta yoz"],
    [/\bsoddaroq\s+qilib\s+yoz\w*/, "soddaroq qilib yozib ber"],
    [/\boson\s+tilda\s+qayta\s+yoz\w*/, "oson tilda qayta yoz"],
  ],
  audio_book: [
    [/\baudiokitob\s+qilib\b/, "audiokitob qilib eshittir shu faylni"],
    [/\bkitobni\s+ovozda\s+eshittir\w*/, "kitobni ovozda eshittir"],
    [/\bfaylni\s+o'qib\s+eshittir\w*/, "faylni o'qib eshittir"],
  ],
  csv_sort: [
    [/\bcsv\s*\w*\s+ustunni\s+sarala\w*/, "csv dagi ustunni saralab ber"],
    [/\beng\s+katta\s+\S+\s+qiymatni\s+top\w*/, "eng katta uchta qiymatni top jadvaldan"],
    [/\bjadvalni\s+sarala\w*\s+ustun\w*/, "jadvalni sarala ustun bo'yicha"],
  ],
  comparison_table: [
    [/\btaqqoslash\s+jadvalini\s+tuz\w*/, "taqqoslash jadvalini tuz"],
    [/\bsolishtirish\s+jadvali\w*/, "solishtirish jadvalini qil"],
    [/\bjadval\s+qilib\s+solishtir\w*/, "jadval qilib solishtir"],
  ],
  budget_split: [
    [/\bsovg'a\s+byudjetini\s+taqsimla\w*/, "sovg'a byudjetini taqsimla ro'yxatga"],
    [/\bbudjetni\s+toifalarga\s+taqsimla\w*/, "budjetni toifalarga taqsimlab ber"],
    [/\bbyudjetni\s+bo'lib\s+ber\w*/, "byudjetni bo'lib ber"],
    [/\boylikni\s+qanday\s+taqsimlay\b/, "oylikni qanday taqsimlay"],
  ],
  site_notifications: [
    [/\bbildirishnoma\s+so'ragan\s+saytlar\w*/, "bildirishnoma so'ragan saytlarni blokla"],
    [/\bsayt\s+bildirishnomalarini\s+o'chir\w*/, "sayt bildirishnomalarini o'chir"],
    [/\bsaytlardan\s+bildirishnoma\s+kelmasin\b/, "saytlardan bildirishnoma kelmasin"],
  ],
  browser_pass_q: [
    [/\bparollarimni\s+ko'rsatma\b/, "brauzer parollarimni ko'rsatma hech kimga"],
    [/\bbrauzer\s+parollarim\w*\s+(xavfsizmi|himoyalangan)\w*/, "brauzer parollarim xavfsizmi"],
    [/\bparollarimni\s+kim\s+ko'ra\s+oladi\b/, "parollarimni kim ko'ra oladi"],
  ],
  browser_setting: [
    [/\bautofill\s+manzil\w*/, "autofill manzilimni yangila"],
    [/\bboshlang'ich\s+sahifani\s+o'zgartir\w*/, "boshlang'ich sahifani o'zgartir"],
    [/\byuklab\s+olish\s+papkasini\s+o'zgartir\w*/, "yuklab olish papkasini o'zgartir brauzerda"],
    [/\bbosh\s+sahifa\s+qilib\s+qo'y\w*/, "bosh sahifa qilib qo'y shu saytni"],
  ],
  browser_reset: [
    [/\bbrauzerni\s+standart\s+holatiga\b/, "brauzerni standart holatiga qaytar"],
    [/\bbrauzerni\s+tikla\w*/, "brauzerni tiklab ber"],
    [/\bbrauzer\s+sozlamalarini\s+nolga\b/, "brauzer sozlamalarini nolga tushir"],
  ],
  adblock_check: [
    [/\breklama\s+bloklagich\w*/, "reklama bloklagich ishlayaptimi tekshir"],
    [/\badblock\w*\s+(ishlayaptimi|tekshir)\w*/, "adblock ishlayaptimi"],
    [/\breklamalar\s+bloklanyaptimi\b/, "reklamalar bloklanyaptimi"],
  ],
  mobile_site: [
    [/\bmobil\s+versiyasini\s+och\w*/, "saytning mobil versiyasini och"],
    [/\bmobil\s+ko'rinishda\s+och\w*/, "mobil ko'rinishda och saytni"],
    [/\btelefon\s+versiyasini\s+ko'rsat\w*\s+sayt\w*/, "telefon versiyasini ko'rsat saytning"],
  ],
  block_site: [
    [/\bhech\s+qachon\s+kirmaydigan\s+qil\w*/, "bu saytga hech qachon kirmaydigan qil"],
    [/\bsaytni\s+butunlay\s+blokla\w*/, "saytni butunlay blokla"],
    [/\bsaytga\s+kirishni\s+taqiqla\w*/, "bu saytga kirishni taqiqla"],
  ],
  brew_check: [
    [/\bhomebrew\s+o'rnatilganmi\b/, "homebrew o'rnatilganmi tekshir"],
    [/\bbrew\s+bormi\b/, "brew bormi kompyuterda"],
    [/\bbrew\s+bilan\s+\S+\s+o'rnat\w*/, "brew bilan ffmpeg o'rnat"],
  ],
  path_add: [
    [/\bpath\s*ga\s+papka\s+qo'sh\w*/, "path ga papka qo'shib ber"],
    [/\bpathga\s+qo'shib\s+ber\w*/, "pathga qo'shib ber"],
    [/\benvironment\s+pathni\s+o'zgartir\w*/, "environment pathni o'zgartir"],
  ],
  shell_history: [
    [/\bterminal\s+tarixidan\b/, "terminal tarixidan kechagi buyruqni top"],
    [/\bqanday\s+buyruq\s+yozgan\s+edim\b/, "qanday buyruq yozgan edim kecha"],
    [/\bbuyruqlar\s+tarixini\s+ko'rsat\w*/, "buyruqlar tarixini ko'rsat"],
  ],
  cron_list: [
    [/\bcron\s+ishlarini\s+ko'rsat\w*/, "cron ishlarini ko'rsat"],
    [/\bcrontab\w*\s+(?:\S+\s+)?(?:ko'rsat|bor)\w*/, "crontabda nima bor"],
    [/\bavtomatik\s+ishlar\s+ro'yxati\w*\s+terminal\w*/, "avtomatik ishlar ro'yxati terminalda"],
  ],
  perm_explain: [
    [/\bfayl\s+ruxsatlarini\s+tushuntir\w*/, "fayl ruxsatlarini tushuntir ls dagi"],
    [/\brwx\s+nima\s+degani\b/, "rwx nima degani"],
    [/\bchmod\s+raqamlari\w*\s+(nima|tushuntir)\w*/, "chmod raqamlari nima degani"],
  ],
  term_colors: [
    [/\bterminalda\s+rang\s+chiqmayapti\b/, "terminalda rang chiqmayapti to'g'rila"],
    [/\bterminal\s+ranglari\w*\s+(yo'q|buzuq|to'g'rila)\w*/, "terminal ranglari buzuq"],
    [/\brangli\s+chiqmayapti\s+terminal\w*/, "rangli chiqmayapti terminalda"],
  ],
  sudo_nopass: [
    [/\bsudo\s+parolsiz\b/, "sudo parolsiz ishlasin qilib ber"],
    [/\bparolsiz\s+sudo\w*/, "parolsiz sudo qilib ber"],
    [/\bsudo\s+har\s+safar\s+parol\s+so'ra(ma|yap)\w*/, "sudo har safar parol so'ramaydigan qil"],
  ],
  inode_q: [
    [/\binode\w*/, "diskdagi inode tugagan deyapti nima bu"],
    [/\bno\s+space\s+left\b/, "no space left deyapti lekin joy bor"],
    [/\bjoy\s+bor\s+lekin\s+yozilmayapti\b/, "joy bor lekin yozilmayapti"],
  ],
  file_hash: [
    [/\b(md5|sha|hash)\w*\s+(hashini\s+)?chiqar\w*/, "md5 yoki sha hashini chiqar faylning"],
    [/\bchecksum\w*\s+(chiqar|tekshir|hisobla)\w*/, "checksumini tekshir"],
    [/\bsha256\s+(hisobla|chiqar)\w*/, "sha256 hisobla faylga"],
  ],
  contact_edit: [
    [/\braqamini\s+o'zgartir\w*\s+yangi\w*/, "dadamning raqamini o'zgartir yangisiga"],
    [/\bkontaktni\s+(tahrirla|o'zgartir|yangila)\w*/, "kontaktni tahrirla"],
    [/\bkontaktga\s+rasm\s+qo'y\w*/, "kontaktga rasm qo'yib ber"],
    [/\bbir\s+xil\s+kontaktni\s+birlashtir\w*/, "ikkita bir xil kontaktni birlashtir"],
  ],
  block_number: [
    [/\braqamni\s+blokla\w*/, "raqamni bloklab qo'y spam"],
    [/\bspam\s+raqam\w*\s+(blokla|yop)\w*/, "spam raqamni blokla"],
    [/\bqo'ng'iroqlarini\s+blokla\w*/, "bu odamning qo'ng'iroqlarini blokla"],
  ],
  number_who: [
    [/\braqam\s+kimniki\b/, "raqam kimniki ekanini top"],
    [/\bkimning\s+raqami\s+bu\b/, "kimning raqami bu"],
    [/\bnotanish\s+raqam\w*\s+kim\w*/, "notanish raqam kim ekan"],
  ],
  wa_check: [
    [/\bwhatsappda\s+bormi\b/, "whatsappda bormi shu raqam"],
    [/\bvatsapda\s+bormi\b/, "vatsapda bormi bu raqam"],
    [/\braqam\s+whatsapp\w*\s+ro'yxatdan\b/, "raqam whatsappda ro'yxatdan o'tganmi"],
  ],
  // 1.33.0
  playback_speed: [
    [/\bbir\s+yarim\s+barobar\s+tez\w*/, "videoni bir yarim barobar tez qil"],
    [/\bvideoni\s+tezlashtirib\s+qo'y\w*/, "videoni tezlashtirib qo'y"],
    [/\bijro\s+tezligini\s+(oshir|kamaytir|o'zgartir)\w*/, "ijro tezligini oshir"],
  ],
  video_seek: [
    [/\bdaqiqaga\s+o'tkaz\w*\s+videoni\b/, "o'n daqiqaga o'tkaz videoni"],
    [/\bvideoni\s+\S+\s+daqiqaga\s+o'tkaz\w*/, "videoni beshinchi daqiqaga o'tkaz"],
    [/\bvideoning\s+o'rtasiga\s+o't\w*/, "videoning o'rtasiga o't"],
  ],
  video_back: [
    [/\bsoniya\s+orqaga\b/, "shu joyini qayta ko'rsat o'ttiz soniya orqaga"],
    [/\bvideoni\s+orqaga\s+qaytar\w*/, "videoni orqaga qaytar"],
    [/\bbiroz\s+orqaga\s+sur\w*\s+video\w*/, "biroz orqaga sur videoni"],
  ],
  channel_sub: [
    [/\bkanalga\s+obuna\s+bo'l\b/, "shu kanalga obuna bo'l"],
    [/\bobuna\s+tugmasini\s+bos\w*/, "obuna tugmasini bos"],
    [/\bsubscribe\s+(qil|bos)\w*/, "subscribe qilib qo'y"],
  ],
  grammar_q: [
    [/\bqachon\s+ishlatiladi\b/, "present perfect qachon ishlatiladi"],
    [/\bgrammatik\s+qoida\w*\s+tushuntir\w*/, "grammatik qoidani tushuntir"],
    [/\bzamon\w*\s+farqini\s+tushuntir\w*/, "zamonlar farqini tushuntir"],
  ],
  lang_practice: [
    [/\bmashq\s+qilishga\s+savol\s+ber\w*/, "tilimni mashq qilishga savol ber"],
    [/\btil\s+mashq\s+qilaylik\b/, "til mashq qilaylik"],
    [/\bingliz\w*\s+savol\s+berib\s+tur\w*/, "inglizcha savol berib tur menga"],
  ],
  vocab_extract: [
    [/\bbilmagan\s+so'zlarimni\s+chiqar\w*/, "shu matndagi bilmagan so'zlarimni chiqar"],
    [/\bqiyin\s+so'zlarni\s+ajrat\w*/, "matndagi qiyin so'zlarni ajratib ber"],
    [/\byangi\s+so'zlarni\s+ro'yxat\s+qil\w*/, "yangi so'zlarni ro'yxat qil tarjimasi bilan"],
  ],
  pronun_advice: [
    [/\btalaffuzimni\s+qanday\s+yaxshila\w*/, "talaffuzimni qanday yaxshilayman"],
    [/\btalaffuzni\s+yaxshilash\w*\s+maslahat\w*/, "talaffuzni yaxshilashga maslahat ber"],
    [/\baksent\w*\s+qanday\s+yo'qot\w*/, "aksentni qanday yo'qotaman"],
  ],
  ielts_prep: [
    [/\bielts\s*ga\s+qanday\s+tayyorlan\w*/, "ielts ga qanday tayyorlanaman"],
    [/\bieltsga\s+tayyorla\w*/, "ieltsga tayyorlanishga reja tuz"],
    [/\btoefl\s*ga\s+qanday\s+tayyorlan\w*/, "toefl ga qanday tayyorlanaman"],
  ],
  make_dialog: [
    [/\bdialog\s+tuz\w*/, "qisqa dialog tuz do'kondagi vaziyatga"],
    [/\bsuhbat\s+namunasini\s+yoz\w*/, "suhbat namunasini yozib ber"],
    [/\bdialog\s+yozib\s+ber\w*/, "dialog yozib ber intervyu uchun"],
  ],
  lang_level_q: [
    [/\bdarajamni\s+baholab\s+ber\w*/, "so'zlashuv darajamni baholab ber"],
    [/\btil\s+darajam\s+qanday\b/, "til darajam qanday"],
    [/\bdarajamni\s+aniqla\w*/, "ingliz tilida darajamni aniqlab ber"],
  ],
  live_interpreter: [
    [/\btarjimon\s+bo'lib\s+tur\w*/, "tarjimon bo'lib tur suhbatda"],
    [/\bhar\s+gapimni\s+tarjima\s+qilib\s+tur\w*/, "har gapimni tarjima qilib tur"],
    [/\btarjimon\s+rejimi\w*/, "tarjimon rejimiga o't"],
  ],
  resume_update: [
    [/\brezyumemni\s+yangila\w*/, "rezyumemni yangilab ber"],
    [/\brezyumeni\s+\S+\s+vakansiyaga\s+mosla\w*/, "rezyumeni shu vakansiyaga moslashtir"],
    [/\brezyume\s+(yoz|tuz)\w*/, "rezyume yozib ber"],
    [/\bcv\s+(yoz|tuzat|yangila)\w*/, "cv yozib ber"],
  ],
  interview_prep: [
    [/\bintervyuga\s+tayyorgarlik\w*/, "intervyuga tayyorgarlik savollarini ber"],
    [/\bish\s+suhbatiga\s+tayyorla\w*/, "ish suhbatiga tayyorla"],
    [/\bintervyu\s+savollari\w*/, "intervyu savollarini ayt"],
  ],
  career_advice: [
    [/\bmaoshni\s+qanday\s+so'ra\w*/, "maoshni qanday so'rayman oshirishni"],
    [/\bsinov\s+muddatida\s+nimaga\s+e'tibor\w*/, "sinov muddatida nimaga e'tibor beray"],
    [/\blinkedin\s+profilimni\s+yaxshila\w*/, "linkedin profilimni yaxshilashga maslahat"],
    [/\bkaryera\w*\s+(?:\S+\s+){0,2}maslahat\w*/, "karyera bo'yicha maslahat ber"],
  ],
  job_search: [
    [/\bish\s+e'lonlarini\s+qidir\w*/, "ish e'lonlarini qidirib ber dizayner"],
    [/\bvakansiya\w*\s+(top|qidir)\w*/, "vakansiya topib ber"],
    [/\bish\s+topishga\s+yordam\w*/, "ish topishga yordam ber"],
  ],
  portfolio_q: [
    [/\bportfolio\s+uchun\s+nima\w*/, "portfolio uchun nimalar kerak"],
    [/\bportfolio\s+qanday\s+tuz\w*/, "portfolio qanday tuziladi"],
    [/\bportfolioga\s+nima\s+qo'sh\w*/, "portfolioga nima qo'shay"],
  ],
  meeting_minutes: [
    [/\bbayonnoma\w*\s+(tuz|yoz)\w*/, "yig'ilish bayonnomasini tuz"],
    [/\byig'ilish\s+xulosasini\s+yoz\w*/, "yig'ilish xulosasini yozib ber"],
    [/\bprotokol\s+tuzib\s+ber\w*/, "protokol tuzib ber majlisdan"],
  ],
  congrat_text: [
    [/\btabrigi\s+yoz\w*/, "tug'ilgan kun tabrigi yoz do'stimga"],
    [/\btabrik\s+so'zini\s+yoz\w*/, "tabrik so'zini yoz to'ychi uchun"],
    [/\bhamkasb\w*\s+\S+\s+\S+\s+tabrig\w*/, "hamkasbga tug'ilgan kun tabrigi yoz"],
    [/\btabrik\s+matni\w*/, "tabrik matnini yozib ber"],
  ],
  shift_schedule: [
    [/\bsmenali\s+grafik\w*/, "smenali grafik tuzib ber uch kishiga"],
    [/\bnavbatchilik\s+jadvalini\s+tuz\w*/, "navbatchilik jadvalini tuz"],
    [/\bish\s+grafigini\s+tuz\w*/, "ish grafigini tuzib ber"],
  ],
  time_mgmt_q: [
    [/\bvaqtimni\s+qanday\s+rejalashtir\w*/, "vaqtimni qanday rejalashtiray samarali"],
    [/\bvaqtni\s+samarali\s+ishlat\w*/, "vaqtni samarali ishlatish bo'yicha maslahat"],
    [/\bkunimni\s+qanday\s+tashkil\w*/, "kunimni qanday tashkil qilay"],
  ],
  find_manual: [
    [/\byig'ish\s+qo'llanmasini\s+top\w*/, "mebel yig'ish qo'llanmasini top"],
    [/\bqo'llanmasini\s+qidir\w*/, "qo'llanmasini qidirib ber mashinaning"],
    [/\binstruksiyasini\s+top\w*/, "instruksiyasini top shu texnikaning"],
  ],
  chore_schedule: [
    [/\buy\s+ishlari\s+jadvalini\s+tuz\w*/, "uy ishlari jadvalini tuz haftaga"],
    [/\buy\s+ishlarini\s+(?:\S+\s+){0,2}taqsimla\w*/, "uy ishlarini oila a'zolariga taqsimla"],
    [/\btozalash\s+jadvalini\s+tuz\w*/, "tozalash jadvalini tuz"],
  ],
  stain_q: [
    [/\bdog'ni\s+qanday\s+ketkaz\w*/, "dog'ni qanday ketkazaman kiyimdan"],
    [/\bdog'\s+tushdi\b/, "kiyimga dog' tushdi nima qilay"],
    [/\bdog'ni\s+qanday\s+tozala\w*/, "dog'ni qanday tozalayman"],
  ],
  appliance_error: [
    [/\bmashinasi\s+xato\s+kodi\w*/, "kir yuvish mashinasi xato kodi f5"],
    [/\btexnika\w*\s+xato\s+(kod|ko'rsat)\w*/, "texnikam xato kod ko'rsatyapti"],
    [/\bmuzlatgich\w*\s+xato\w*/, "muzlatgich xato beryapti nima degani"],
  ],
  rent_search: [
    [/\bijaraga\s+uy\s+qidir\w*/, "ijaraga uy qidirib ber ikki xonali"],
    [/\bijara\s+e'lonlarini\s+och\w*/, "ijara e'lonlarini och olxda"],
    [/\bkvartira\s+qidir\w*/, "kvartira qidirib ber"],
  ],
  insurance_q: [
    [/\bsug'urtasi\s+arziydimi\b/, "uy sug'urtasi arziydimi"],
    [/\bsug'urta\s+qilish\s+kerakmi\b/, "uyni sug'urta qilish kerakmi"],
    [/\bsug'urta\s+haqida\s+maslahat\w*/, "sug'urta haqida maslahat ber"],
  ],
  check_list: [
    [/\byetishmayapti\s+ro'yxatga\s+qara\w*/, "uyga nima yetishmayapti ro'yxatga qara"],
    [/\bro'yxatni\s+ochib\s+ayt\w*/, "ro'yxatni ochib ayt nimalar bor"],
    [/\bro'yxatimda\s+nima\s+bor\w*/, "xarid ro'yxatimda nima bor"],
  ],
  router_place_q: [
    [/\brouter\w*\s+qayerga\s+qo'y\w*/, "wifi routerini qayerga qo'ygan ma'qul"],
    [/\bwifi\s+signalini\s+qanday\s+kuchaytir\w*/, "wifi signalini qanday kuchaytiraman"],
    [/\brouter\w*\s+joylashuvi\w*/, "router joylashuvi bo'yicha maslahat"],
  ],
  event_scenario: [
    [/\byubileyga\s+ssenariy\w*/, "yubileyga ssenariy g'oyalari ber"],
    [/\btug'ilgan\s+kunini\s+o'tkazishga\s+g'oya\w*/, "bolaning tug'ilgan kunini o'tkazishga g'oya"],
    [/\bbayram\s+ssenariysini\s+tuz\w*/, "bayram ssenariysini tuzib ber"],
  ],
  gift_advice: [
    [/\bsovg'ani\s+qanday\s+topshir\w*/, "sovg'ani qanday topshirsam esda qoladi"],
    [/\bqanday\s+syurpriz\s+qil\w*/, "ota-onamga qanday syurpriz qilay"],
    [/\bto'yga\s+nima\s+olib\s+bor\w*/, "to'yga nima olib boray"],
  ],
  gift_cert_q: [
    [/\bsovg'a\s+sertifikati\s+qayerdan\w*/, "onlayn sovg'a sertifikati qayerdan olaman"],
    [/\bgift\s+card\w*\s+(qayerdan|ol)\w*/, "gift card qayerdan olsam bo'ladi"],
    [/\bsertifikat\s+sovg'a\s+qil\w*/, "sertifikat sovg'a qilmoqchiman qayerdan olay"],
  ],
  debt_list: [
    [/\bqarzlarimni\s+ro'yxat\s+qil\w*/, "qarzlarimni ro'yxat qilib ber kimga qancha"],
    [/\bkimga\s+qancha\s+qarzim\s+bor\w*/, "kimga qancha qarzim borligini yozib bor"],
    [/\bqarz\s+daftarini\s+yurit\w*/, "qarz daftarini yuritib ber"],
  ],
  expense_track: [
    [/\bharajatlarimni\s+yozib\s+bor\w*/, "harajatlarimni yozib bor shu oyda"],
    [/\bqancha\s+sarfladim\s+yozganlarimdan\b/, "bugun qancha sarfladim yozganlarimdan"],
    [/\bortiqcha\s+sarflarni\s+top\w*/, "ortiqcha sarflarni top ro'yxatimdan"],
    [/\bsarflarimni\s+yoz\w*/, "sarflarimni yozib qo'y"],
  ],
  invest_q: [
    [/\bpulni\s+qayerga\s+qo'y\w*/, "pulni qayerga qo'ygan ma'qul maslahat"],
    [/\bqayerga\s+investitsiya\w*/, "qayerga investitsiya qilay"],
    [/\bpulni\s+qanday\s+ko'paytir\w*/, "pulni qanday ko'paytirsam bo'ladi"],
  ],
  income_table: [
    [/\bkirim\s+chiqimni\s+jadval\w*/, "oylik kirim chiqimni jadval qil"],
    [/\bdaromad\s+jadvalini\s+tuz\w*/, "daromad jadvalini tuz"],
    [/\bkirim\s+chiqim\s+hisobini\s+yurit\w*/, "kirim chiqim hisobini yurit"],
  ],
  transfer_fee_q: [
    [/\bo'tkazma\s+komissiyasi\w*/, "kartadan karta o'tkazma komissiyasi qancha"],
    [/\bkomissiya\s+qancha\s+olinadi\b/, "komissiya qancha olinadi o'tkazmada"],
    [/\bpul\s+o'tkazish\s+qancha\s+turadi\b/, "pul o'tkazish qancha turadi"],
  ],
  gov_finance_q: [
    [/\bsoliq\s+deklaratsiyasi\w*/, "soliq deklaratsiyasi qachongacha"],
    [/\bpensiya\s+jamg'armasi\w*/, "pensiya jamg'armasi haqida tushuntir"],
    [/\bsoliq\s+stavkasi\w*/, "soliq stavkasi qancha o'zbekistonda"],
  ],
  play_cartoon: [
    [/\bmultfilm\s+qo'yib\s+ber\w*/, "bolaga multfilm qo'yib ber o'zbekcha"],
    [/\bmultik\s+qo'y\w*/, "multik qo'yib ber bolaga"],
    [/\bbolalar\s+videosini\s+qo'y\w*/, "bolalar videosini qo'y"],
  ],
  kids_game: [
    [/\bbola\s+uchun\s+o'yin\s+o'yla\w*/, "bola uchun o'yin o'ylab top uyda"],
    [/\bbolani\s+nima\s+bilan\s+band\s+qil\w*/, "bolani nima bilan band qilay"],
    [/\buyda\s+o'ynaydigan\s+o'yin\w*/, "uyda o'ynaydigan o'yin ayt"],
  ],
  kids_history_q: [
    [/\bbola\s+\S+\s+nima\s+ko'rganini\b/, "bola kompyuterda nima ko'rganini bilsam bo'ladimi"],
    [/\bbola\s+nimalarga\s+kirgan\w*/, "bola nimalarga kirganini ko'rsat"],
    [/\bbolam\s+qaysi\s+saytlarga\b/, "bolam qaysi saytlarga kiryapti"],
  ],
  safe_search: [
    [/\bxavfsiz\s+qidiruv\w*\s+yoq\w*/, "bolalar uchun xavfsiz qidiruv yoq"],
    [/\bsafesearch\w*/, "safesearch yoqib ber"],
    [/\bbolalar\s+filtrini\s+yoq\w*/, "bolalar filtrini yoq"],
  ],
  school_docs_q: [
    [/\bmaktabga\s+hujjat\s+ro'yxatini\b/, "maktabga hujjat ro'yxatini top"],
    [/\bmaktabga\s+qanday\s+hujjat\w*/, "maktabga qanday hujjat kerak"],
    [/\bbog'chaga\s+hujjat\w*/, "bog'chaga hujjatlar ro'yxati"],
  ],
  name_meaning: [
    [/\bismiga\s+ma'no\s+qidir\w*/, "bola ismiga ma'no qidir"],
    [/\bismning\s+ma'nosi\w*/, "bu ismning ma'nosi nima"],
    [/\bism\s+tanla\w*/, "ism tanlashga yordam ber bolaga"],
  ],
  family_movie: [
    [/\bfilm\s+tanla\w*/, "oilaviy kino kechasiga film tanla"],
    [/\bqanday\s+kino\s+ko'ray\b/, "qanday kino ko'ray bugun"],
    [/\bfilm\s+tavsiya\s+qil\w*/, "film tavsiya qil oilaga"],
  ],
  kids_lesson: [
    [/\brasm\s+chizish\s+darsini\s+top\w*/, "bola uchun rasm chizish darsini top"],
    [/\bbolalar\s+uchun\s+dars\w*\s+top\w*/, "bolalar uchun dars top"],
    [/\bo'rgatadigan\s+video\s+top\w*/, "harf o'rgatadigan video top"],
  ],
  text_case: [
    [/\bkichik\s+harflarga\s+o'tkaz\w*/, "kichik harflarga o'tkaz matnni"],
    [/\bkatta\s+harflarga\s+o'tkaz\w*/, "katta harflarga o'tkaz"],
    [/\bbosh\s+harflarini\s+to'g'rila\w*/, "bosh harflarini to'g'rila"],
  ],
  text_clean: [
    [/\bortiqcha\s+bo'shliqlarni\s+tozala\w*/, "matndagi ortiqcha bo'shliqlarni tozala"],
    [/\bhtml\s+teglar\w*\s+tozala\w*/, "matndan html teglarni tozala"],
    [/\bqo'shtirnoqlarni\s+\S+\s+almashtir\w*/, "qo'shtirnoqlarni to'g'rilariga almashtir"],
  ],
  list_ops: [
    [/\btakrorlangan\s+qatorlarni\s+olib\s+tashla\w*/, "takrorlangan qatorlarni olib tashla"],
    [/\balfavit\s+bo'yicha\s+sarala\w*/, "alfavit bo'yicha sarala ro'yxatni"],
    [/\bteskari\s+tartibda\s+chiqar\w*/, "teskari tartibda chiqar ro'yxatni"],
    [/\bvergul\s+bilan\s+bir\s+qatorga\b/, "ro'yxatni vergul bilan bir qatorga yig'"],
  ],
  text_transform: [
    [/\bbelgilar\s+soni\s+bilan\s+chegarala\w*/, "matnni belgilar soni bilan chegarala ikki yuz"],
    [/\bmarkdown\s*ga\s+aylantir\w*/, "markdown ga aylantir matnni"],
    [/\bikki\s+qismga\s+teng\s+bo'l\w*/, "matnni ikki qismga teng bo'l"],
    [/\bhavolalarni\s+alohida\s+chiqar\w*/, "matndagi havolalarni alohida chiqar"],
  ],
  format_fix: [
    [/\bjson\s*ni\s+chiroyli\s+formatla\w*/, "json ni chiroyli formatla"],
    [/\bsana\s+formatini\s+o'zgartir\w*/, "sana formatini o'zgartir hammasida"],
    [/\btelefon\s+raqamlarini\s+bir\s+xil\s+format\w*/, "telefon raqamlarini bir xil formatga keltir"],
  ],
  disk_trouble: [
    [/\btashqi\s+disk\s+ochilmayapti\b/, "tashqi disk ochilmayapti"],
    [/\bdisk\s+ko'rinmayapti\b/, "disk ko'rinmayapti kompyuterda"],
    [/\bfleshka\s+ochilmayapti\b/, "fleshka ochilmayapti"],
  ],
  camera_trouble: [
    [/\bkamera\s+ishlamayapti\b/, "kamera ishlamayapti zoomda"],
    [/\bkamera\s+ko'rinmayapti\b/, "kamera ko'rinmayapti meetda"],
    [/\bkameram\s+qora\b/, "kameram qora ekran ko'rsatyapti"],
  ],
  corrupt_file: [
    [/\bbuzilgan\s+deyapti\b/, "fayl ochilmayapti buzilgan deyapti"],
    [/\bfayl\s+buzilgan\w*\s+(tekshir|nima)\w*/, "fayl buzilganmi tekshir"],
    [/\bfayl\s+ochilmayapti\b/, "fayl ochilmayapti nima qilay"],
  ],
  wifi_trouble: [
    [/\bwifi\s+tez\s+tez\s+uzilyapti\b/, "wifi tez tez uzilyapti"],
    [/\binternet\s+uzilib\s+qolyapti\b/, "internet uzilib qolyapti"],
    [/\bwifi\s+uzilaveryapti\b/, "wifi uzilaveryapti"],
  ],
  mouse_trouble: [
    [/\bkursori\s+sakrayapti\b/, "sichqoncha kursori sakrayapti"],
    [/\bsichqoncha\s+ishlamayapti\b/, "sichqoncha ishlamayapti"],
    [/\bkursor\s+qotib\s+qolyapti\b/, "kursor qotib qolyapti"],
  ],
  safe_mode_q: [
    [/\bxavfsiz\s+rejimda\s+qanday\s+yoq\w*/, "xavfsiz rejimda qanday yoqaman"],
    [/\bsafe\s+mode\w*\s+(qanday|yoq)\w*/, "safe mode qanday yoqiladi"],
    [/\bxavfsiz\s+rejimga\s+o'tkaz\w*/, "xavfsiz rejimga o'tkazishni ko'rsat"],
  ],
  slide_plan: [
    [/\btaqdimot\s+rejasini\s+tuz\w*/, "taqdimot rejasini tuz o'n slaydga"],
    [/\bslaydga\s+\S+\s+tezis\w*/, "har slaydga uchta tezis yoz"],
    [/\btaqdimotni\s+qisqartir\w*/, "taqdimotni qisqartir beshta slaydga"],
    [/\braqiblar\s+tahlili\s+slayd\w*/, "raqiblar tahlili slaydini tuz"],
    [/\bstatistika\s+slaydini\b/, "statistika slaydini kuchaytir"],
    [/\bdiagramma\s+uchun\s+ma'lumot\w*/, "diagramma uchun ma'lumotni tayyorla"],
  ],
  speech_text: [
    [/\bdaqiqalik\s+nutq\s+yoz\w*/, "besh daqiqalik nutq yozib ber"],
    [/\bboshlash\s+uchun\s+kirish\s+gap\w*/, "taqdimotni boshlash uchun kirish gap"],
    [/\bauditoriya\s+savollariga\s+javob\w*/, "auditoriya savollariga javob tayyorla"],
    [/\bdemo\s+qismini\s+qanday\w*/, "demo qismini qanday ko'rsatay"],
  ],
  slides_open: [
    [/\bgoogle\s+slides\s*da\s+och\w*/, "google slides da ochib ber"],
    [/\bslaydlarni\s+google\s+slides\w*/, "slaydlarni google slides da och"],
    [/\btaqdimotni\s+google\s+slides\w*/, "taqdimotni google slides da boshla"],
  ],
  workout_plan: [
    [/\bmashq\s+dasturini\s+tuz\w*/, "uyda mashq dasturini tuz yigirma daqiqa"],
    [/\bcho'zilish\s+mashqlarini\s+ayt\w*/, "cho'zilish mashqlarini ayt ish orasida"],
    [/\buyda\s+qanday\s+mashq\s+qil\w*/, "uyda qanday mashq qilay"],
  ],
  run_log: [
    [/\byugurish\s+natijalarimni\s+yoz\w*/, "yugurish natijalarimni yozib bor"],
    [/\bmashq\s+natijalarini\s+yozib\s+bor\w*/, "mashq natijalarini yozib bor"],
    [/\bsport\s+kundaligini\s+yurit\w*/, "sport kundaligini yurit"],
  ],
  stress_q: [
    [/\bstress\w*\s+kamaytirish\s+usul\w*/, "stress kamaytirish usullarini ayt"],
    [/\basabiylashyapman\s+nima\s+qil\w*/, "asabiylashyapman nima qilay"],
    [/\bstressni\s+qanday\s+yengaman\b/, "stressni qanday yengaman"],
  ],
  // ---- 15-to'lqin iboralari ----
  qibla_q: [
    [/\bqibla\w*\s+(?:\S+\s+){0,2}tomon\w*/, "qibla qaysi tomonda"],
    [/\bqiblani\s+(?:top|ko'rsat)\w*/, "qiblani ko'rsat"],
    [/\bqibla\s+yo'nalish\w*/, "qibla yo'nalishini ayt"],
  ],
  eid_date_q: [
    [/\bhayit\w*\s+qaysi\s+kun\w*/, "hayit qaysi kunga to'g'ri keladi"],
    [/\bhayit\s+qachon\b/, "hayit qachon boshlanadi"],
    [/\bqurbon\s+hayiti\w*/, "qurbon hayiti qachon"],
  ],
  dua_q: [
    [/\bro'za\s+(?:tutish\s+)?niyat\w*/, "ro'za tutish niyatini ayt"],
    [/\bduo\w*\s+o'rgat\w*/, "duo o'rgatib ber safar duosini"],
    [/\bsafar\s+duosi\w*/, "safar duosini o'qib ber"],
    [/\biftorlik\s+duosi\w*/, "iftorlik duosini ayt"],
  ],
  quran_play: [
    [/\btilovat\w*\s+(?:\S+\s+){0,2}qo'y\w*/, "qur'on tilovatini qo'yib ber"],
    [/\bsura\w*\s+(?:\S+\s+){0,2}qo'y\w*/, "yasin surasini qo'y"],
    [/\bqori\s+ovozida\b/, "qori ovozida qo'yib ber"],
  ],
  mosque_near: [
    [/\bmasjid\w*\s+qayerda\b/, "masjid qayerda yaqin atrofda"],
    [/\byaqin\s+(?:\S+\s+){0,2}masjid\w*/, "yaqin atrofdagi masjidni top"],
    [/\bmasjidni\s+(?:top|ko'rsat)\w*/, "eng yaqin masjidni ko'rsat"],
  ],
  car_fine_check: [
    [/\bjarima\w*\s+(?:\S+\s+){0,2}tekshir\w*/, "jarimalarimni tekshir mashinamda"],
    [/\bjarima\s+bormi\b/, "mashinamda jarima bormi"],
    [/\bjarima\s+tekshirish\s+sayt\w*/, "jarima tekshirish saytini och"],
  ],
  traffic_q: [
    [/\btirbandlik\s+bormi\b/, "yo'lda tirbandlik bormi hozir"],
    [/\bprobka\s+bormi\b/, "probka bormi hozir"],
    [/\btirbandlik\w*\s+(?:\S+\s+){0,3}yo'l\s+top\w*/, "tirbandlikni aylanib o'tadigan yo'l top"],
    [/\btirbandlik\s+qanday\b/, "tirbandlik qanday hozir"],
  ],
  car_season_q: [
    [/\bqishki\s+shina\w*/, "qishki shinaga qachon o'tay"],
    [/\bshina\w*\s+(?:\S+\s+){0,2}almashtir\w*/, "shinani qachon almashtiray"],
    [/\bqishki\s+rezina\w*/, "qishki rezinaga o'tish kerakmi"],
  ],
  car_wash_near: [
    [/\bmashina\s+yuvish\w*/, "mashina yuvish yaqin atrofda qayerda"],
    [/\bavtomoyka\w*/, "avtomoyka top"],
    [/\bmashina\s+yuvadigan\s+joy\w*/, "mashina yuvadigan joy top"],
  ],
  license_renew_q: [
    [/\bguvohnoma\w*\s+(?:\S+\s+){0,2}almashtir\w*/, "haydovchilik guvohnomasini qachon almashtiraman"],
    [/\bprava\w*\s+muddat\w*/, "pravamning muddati qachon tugaydi"],
    [/\bguvohnoma\s+muddat\w*/, "guvohnoma muddatini tekshir"],
  ],
  car_expense_track: [
    [/\bmashina\s+xarajat\w*/, "mashina xarajatlarini yozib bor"],
    [/\bbenzinga\s+(?:\S+\s+){0,2}yozib\s+(?:bor|qo'y)\w*/, "benzinga qancha ketganini yozib qo'y"],
    [/\bmashina\s+harajat\w*/, "mashina harajatini qayd qil"],
  ],
  gas_install_q: [
    [/\bgaz\s+balon\w*/, "gaz balon o'rnatish arziydimi"],
    [/\bmetan\s+o'rnatish\w*/, "metan o'rnatish qancha turadi"],
    [/\bgaz\s+o'rnatish\w*/, "gaz o'rnatish foydalimi"],
  ],
  road_sign_q: [
    [/\byo'l\s+belgi\w*/, "yo'l belgisining ma'nosini tushuntir"],
    [/\bbelgi\w*\s+nimani\s+bildiradi\b/, "bu belgi nimani bildiradi"],
    [/\bbu\s+belgi\s+nima\b/, "bu belgi nima degani"],
  ],
  parking_near: [
    [/\bparkovka\w*\s+(?:qayerda|bormi)\w*/, "parkovka qayerda bor markazda"],
    [/\bmashina\s+qo'yadigan\s+joy\w*/, "mashina qo'yadigan joy top"],
    [/\bparkovkani\s+(?:top|ko'rsat)\w*/, "yaqin parkovkani ko'rsat"],
  ],
  gov_doc_q: [
    [/\bpasport\w*\s+(?:\S+\s+){0,2}yangila\w*/, "pasportni qanday yangilayman"],
    [/\bid\s+karta\w*/, "id karta olish uchun nima kerak"],
    [/\bpropiska\w*/, "propiska qanday qilinadi"],
    [/\btug'ilganlik\s+guvohnoma\w*/, "tug'ilganlik guvohnomasini qayta olish"],
    [/\bnotarius\w*/, "notariusga qanday hujjat olib boray"],
    [/\bma'lumotnoma\w*/, "ish haqi ma'lumotnomasi qayerdan olinadi"],
    [/\bdavlat\s+boji\w*/, "davlat boji qancha pasport uchun"],
    [/\belektron\s+imzo\w*/, "elektron imzo qanday olinadi"],
    [/\bsudga\s+ariza\w*/, "sudga ariza qanday beriladi"],
    [/\binn\s+raqam\w*/, "inn raqamimni qayerdan bilaman"],
    [/\bchet\s+el\s+pasport\w*/, "chet el pasporti necha kunda tayyor bo'ladi"],
    [/\bdavlat\s+xizmatlari\s+markaz\w*/, "davlat xizmatlari markazi ish vaqti"],
    [/\bnikoh\w*\s+(?:\S+\s+){0,2}rasmiylashtir\w*/, "fuqarolik nikohini qanday rasmiylashtiramiz"],
    [/\bsubsidiya\w*/, "subsidiya olish shartlarini ayt"],
    [/\bharbiy\s+xizmat\w*/, "harbiy xizmatga chaqiruv qachon"],
  ],
  mygov_open: [
    [/\bmygov\s+orqali\s+(?:\S+\s+){0,3}ol\w*/, "mygov orqali ma'lumotnoma ol"],
    [/\bmygovni\s+och\w*/, "mygovni och"],
    [/\bmygov\s+saytiga\s+kir\w*/, "mygov saytiga kir"],
  ],
  form_template_q: [
    [/\bariza\s+shablon\w*/, "ariza shablonini yuklab ber rasmiy"],
    [/\bariza\s+namuna\w*/, "ariza namunasini top"],
    [/\bshablon\s+hujjat\s+top\w*/, "shablon hujjat top"],
  ],
  return_refund_q: [
    [/\bbuyurtma\w*\s+(?:\S+\s+){0,2}qaytar\w*/, "buyurtmani qanday qaytaraman"],
    [/\bpulni\s+qaytarib\s+olish\w*/, "pulni qaytarib olish qancha vaqt oladi"],
    [/\btovarni\s+qaytarish\w*/, "tovarni qaytarish tartibi qanday"],
  ],
  promo_code_q: [
    [/\bchegirma\s+kodi\w*/, "chegirma kodi bormi shu do'konga"],
    [/\bpromokod\w*/, "promokod top"],
    [/\bkupon\s+bormi\b/, "kupon bormi shu saytda"],
  ],
  authenticity_q: [
    [/\boriginalmi\b/, "bu mahsulot originalmi qanday bilaman"],
    [/\boriginallig\w*\s+(?:\S+\s+){0,2}tekshir\w*/, "originalligini qanday tekshiraman"],
    [/\basl\s+yoki\s+soxta\w*/, "asl yoki soxtaligini tekshir"],
  ],
  seller_rating: [
    [/\bsotuvchi\w*\s+reyting\w*/, "sotuvchining reytingini ko'r"],
    [/\bsotuvchi\s+ishonchlimi\b/, "sotuvchi ishonchlimi tekshir"],
    [/\bdo'kon\w*\s+bahosini\b/, "do'kon bahosini ko'r"],
  ],
  add_to_cart: [
    [/\bsavat\w*\s+qo'shib\s+qo'y\w*/, "savatimga qo'shib qo'y keyin olaman"],
    [/\bsavatga\s+qo'sh\w*/, "savatga qo'sh shu mahsulotni"],
    [/\bkorzinkaga\s+qo'sh\w*/, "korzinkaga qo'shib qo'y"],
  ],
  size_q: [
    [/\bkattaroq\s+o'lcham\w*/, "kattaroq o'lchamini top shu kiyimning"],
    [/\bo'lcham\s+jadval\w*/, "o'lcham jadvalini tushuntir"],
    [/\brazmer\w*\s+bormi\b/, "boshqa razmeri bormi"],
  ],
  pay_safe_q: [
    [/\bto'lov\s+xavfsizmi\b/, "onlayn to'lov xavfsizmi shu saytda"],
    [/\bkarta\s+kiritsam\b/, "karta kiritsam bo'ladimi bu saytga"],
    [/\bto'lasam\s+xavfsizmi\b/, "shu saytda to'lasam xavfsizmi"],
  ],
  warranty_q: [
    [/\bkafolat\w*\s+(?:muddat|qancha|bormi)\w*/, "kafolat muddati qancha bu texnikada"],
    [/\bgarantiya\w*/, "garantiyasi qancha"],
    [/\bkafolati\s+bormi\b/, "kafolati bormi bu texnikaning"],
  ],
  buy_advice_q: [
    [/\bolishdan\s+oldin\s+nimaga\s+qara\w*/, "sotib olishdan oldin nimaga qarash kerak"],
    [/\bolayotganda\s+nimani\s+tekshir\w*/, "olayotganda nimani tekshiray"],
    [/\bnimasiga\s+e'tibor\s+ber\w*/, "nimasiga e'tibor beray olayotganda"],
  ],
  buy_or_wait_q: [
    [/\bkutaymi\s+yoki\s+olaveraymi\b/, "narxi tushishini kutaymi yoki olaveraymi"],
    [/\bnarxi\s+tushishini\s+kutaymi\b/, "narxi tushishini kutaymi"],
    [/\bhozir\s+olay\s+yoki\b/, "hozir olay yoki chegirma kutay"],
  ],
  pet_feed_q: [
    [/\bmushuk\w*\s+nima\s+bilan\s+boq\w*/, "mushukni nima bilan boqay"],
    [/\bitga\s+nima\s+ber\w*/, "itga nima berish mumkin"],
    [/\bmushukka\s+nima\s+ber\w*/, "mushukka nima berib bo'lmaydi"],
  ],
  pet_vaccine_q: [
    [/\bit\w*\s+(?:\S+\s+){0,2}emlat\w*/, "itni qachon emlatish kerak"],
    [/\bemlash\s+jadval\w*/, "mushuk emlash jadvali qanday"],
    [/\bvaksina\s+qachon\b/, "vaksina qachon qilinadi itga"],
  ],
  vet_near: [
    [/\bveterinar\w*/, "veterinar klinika top yaqin atrofda"],
    [/\bhayvon\s+shifokori\w*/, "hayvon shifokori qayerda"],
    [/\bvetklinika\w*/, "vetklinika qayerda bor"],
  ],
  plant_sick_q: [
    [/\bo'simlik\s+nega\s+so'li\w*/, "bu o'simlik nega so'liyapti"],
    [/\bgulim\s+quri\w*/, "gulim qurib qolyapti nima qilay"],
    [/\bbargi\s+sarg'ay\w*/, "bargi sarg'ayib ketyapti"],
  ],
  plant_pick_q: [
    [/\buy\s+guli\s+tanla\w*/, "uy guli tanla kam yorug' xonaga"],
    [/\bqaysi\s+gul\s+yaxshi\b/, "qaysi gul yaxshi uyga"],
    [/\bparvarishi\s+oson\s+o'simlik\w*/, "parvarishi oson o'simlik tanla"],
  ],
  pet_care_q: [
    [/\bto'ti\w*\s+(?:\S+\s+){0,2}parvarish\w*/, "to'ti qanday parvarish qilinadi"],
    [/\bakvarium\w*\s+(?:\S+\s+){0,2}tozala\w*/, "baliq akvariumini qanday tozalayman"],
    [/\bkatagini\s+(?:\S+\s+){0,3}tozala\w*/, "hamster katagini necha kunda tozalayman"],
    [/\bqush\s+uyasi\w*/, "qush uyasini qayerga qo'yay"],
  ],
  pet_shop_q: [
    [/\bit\s+ovqatini\s+qayerdan\b/, "it ovqatini qayerdan arzon olaman"],
    [/\bzoomagazin\w*/, "zoomagazin top"],
    [/\bhayvon\s+ozuqasi\w*/, "hayvon ozuqasi qayerda sotiladi"],
  ],
  fertilize_q: [
    [/\bo'g'it\s+qachon\b/, "o'g'it qachon solinadi gulga"],
    [/\bqanday\s+o'g'it\b/, "gulga qanday o'g'it kerak"],
    [/\bo'g'itlash\w*/, "o'g'itlash vaqti keldimi"],
  ],
  new_pet_q: [
    [/\bmushukcha\s+olsam\b/, "mushukcha olsam nimalar kerak bo'ladi"],
    [/\bit\s+olishdan\s+oldin\b/, "it olishdan oldin nima kerak"],
    [/\bkuchukcha\s+uchun\b/, "kuchukcha uchun nimalar olay"],
  ],
  pet_breed_q: [
    [/\ballergiya\w*\s+(?:\S+\s+){0,3}zot\w*/, "hayvon allergiyasi bo'lsa qaysi zot ma'qul"],
    [/\bqaysi\s+it\s+zoti\b/, "qaysi it zoti bolaga ma'qul"],
    [/\bzot\s+tanla\w*/, "zot tanlashga yordam ber"],
  ],
  pet_sick_q: [
    [/\bitim\s+bezovta\b/, "itim bezovta nima bo'lgan bo'lishi mumkin"],
    [/\bmushugim\s+yemayapti\b/, "mushugim yemayapti nima qilay"],
    [/\bhayvonim\s+kasal\w*/, "hayvonim kasalga o'xshaydi"],
  ],
  plant_photo_id: [
    [/\bkasalligini\s+rasmdan\s+aniqla\w*/, "o'simlik kasalligini rasmdan aniqla"],
    [/\brasmdan\s+(?:\S+\s+){0,2}aniqla\w*/, "rasmdan gulni aniqlab ber"],
    [/\bqanaqa\s+o'simlik\w*/, "bu qanaqa o'simlik rasmga qarab ayt"],
  ],
  plant_schedule: [
    [/\bsug'orish\s+jadval\w*/, "kaktus sug'orish jadvalini tuz"],
    [/\bsug'orish\s+grafigi\w*/, "o'simliklarga sug'orish grafigi kerak"],
    [/\bsug'orish\s+rejasi\w*/, "gullarni sug'orish rejasini tuz"],
  ],
  metronome: [
    [/\bmetronom\w*/, "metronom qo'yib ber yuz yigirma bpm"],
    [/\bmetronom\s+yoq\w*/, "metronom yoqib ber"],
    [/\bmetronom\s+kerak\b/, "metronom kerak edi"],
  ],
  music_lesson_find: [
    [/\bdoira\s+darsi\w*/, "doira darsini top boshlang'ich"],
    [/\bgitara\s+darsi\w*/, "gitara darsini qo'y"],
    [/\bmusiqa\s+darsi\w*/, "musiqa darsi videosini top"],
  ],
  nature_sounds: [
    [/\btabiat\s+tovushlari\w*/, "uyqu uchun tabiat tovushlarini qo'y"],
    [/\byomg'ir\s+ovozini\s+qo'y\w*/, "yomg'ir ovozini qo'y"],
    [/\bdengiz\s+shovqini\w*/, "dengiz shovqinini qo'yib ber"],
  ],
  apology_advice: [
    [/\bqanday\s+uzr\s+so'ra\w*/, "qanday uzr so'rayman xafa qildim"],
    [/\bxafa\s+qildim\b/, "xafa qildim nima qilay"],
    [/\bkechirim\s+so'rash\w*/, "kechirim so'rashning yaxshi yo'li"],
  ],
  reconcile_q: [
    [/\bqanday\s+yarash\w*/, "janjaldan keyin qanday yarashaman"],
    [/\burushib\s+qoldik\b/, "urushib qoldik qanday yarashamiz"],
    [/\barazlagan\s+(?:\S+\s+){0,2}ko'ndir\w*/, "arazlagan ukamni qanday ko'ndiraman"],
  ],
  refuse_advice: [
    [/\bqarz\s+so'rayapti\b/, "do'stim qarz so'rayapti qanday rad etay"],
    [/\bqanday\s+rad\s+et\w*/, "qanday rad etay xafa qilmasdan"],
    [/\byo'q\s+deyishni\s+bilmayman\b/, "yo'q deyishni bilmayman"],
  ],
  conflict_advice: [
    [/\bkelishmovchilik\w*/, "hamkasb bilan kelishmovchilikni qanday hal qilay"],
    [/\bnizoni\s+(?:\S+\s+){0,2}hal\s+qil\w*/, "nizoni qanday hal qilay"],
    [/\bziddiyat\w*/, "ziddiyatni qanday yechaman"],
  ],
  condolence_text: [
    [/\bta'ziya\w*/, "ta'ziya bildirish so'zlarini yoz"],
    [/\bhamdardlik\s+xabar\w*/, "hamdardlik xabarini yoz"],
    [/\bta'ziya\s+matni\w*/, "ta'ziya matni yozib ber"],
  ],
  polite_decline_text: [
    [/\bmuloyim\s+rad\w*/, "taklifni muloyim rad qilish matni"],
    [/\brad\s+etish\s+xabar\w*/, "rad etish xabarini muloyim yoz"],
    [/\byo'q\s+deb\s+chiroyli\b/, "yo'q deb chiroyli yozib ber"],
  ],
  teacher_msg: [
    [/\bustozga\s+(?:\S+\s+){0,3}yoz\w*/, "ustozga hurmat bilan savol yoz"],
    [/\bo'qituvchiga\s+xabar\w*/, "o'qituvchiga xabar yozib ber"],
    [/\bdomlaga\s+yozadigan\b/, "domlaga yozadigan xabarni tuz"],
  ],
  leave_group_text: [
    [/\bguruhdan\s+chiqishdan\s+oldin\b/, "guruhdan chiqishdan oldin nima deb yozay"],
    [/\bguruhdan\s+chiqish\s+xabar\w*/, "guruhdan chiqish xabarini yoz"],
    [/\bchiqib\s+ketayotganda\s+(?:\S+\s+){0,2}matn\w*/, "chiqib ketayotganda yozadigan matn"],
  ],
  guest_etiquette_q: [
    [/\bmehmonlarni\s+qanday\s+kutib\b/, "mehmonlarni qanday kutib olay birinchi marta"],
    [/\bmehmon\s+kutish\s+odobi\w*/, "mehmon kutish odobi qanday"],
    [/\bdasturxonga\s+nima\s+qo'y\w*/, "dasturxonga nima qo'yay"],
  ],
  neighbor_meet_q: [
    [/\bqo'shnilar\s+bilan\s+(?:\S+\s+){0,2}tanish\w*/, "yangi qo'shnilar bilan qanday tanishay"],
    [/\bqo'shnilarga\s+nima\s+dey\w*/, "ko'chib keldik qo'shnilarga nima deyay"],
    [/\bqo'shnilar\s+bilan\s+tanishish\w*/, "qo'shnilar bilan tanishish yo'li"],
  ],
  metro_route_q: [
    [/\bmetro\w*\s+qaysi\s+bekat\w*/, "metro qaysi bekatda tushaman chorsuga"],
    [/\bmetroda\s+qanday\s+bor\w*/, "metroda qanday boraman"],
    [/\bqaysi\s+bekatga\s+bor\w*/, "qaysi bekatga boraman chorsu uchun"],
  ],
  transit_hours_q: [
    [/\boxirgi\s+metro\b/, "oxirgi metro nechada yopiladi"],
    [/\bmetro\s+nechagacha\b/, "metro nechagacha ishlaydi"],
    [/\bavtobus\w*\s+nechada\s+to'xta\w*/, "avtobuslar nechada to'xtaydi"],
  ],
  bus_arrival_q: [
    [/\bavtobus\s+qachon\s+kel\w*/, "avtobus qachon keladi bekatga"],
    [/\bavtobusni\s+qancha\s+kut\w*/, "avtobusni qancha kutaman"],
    [/\bavtobus\s+qayerda\s+kel\w*/, "avtobus qayerda kelyapti"],
  ],
  bike_rent_q: [
    [/\bvelosiped\s+ijara\w*/, "velosiped ijarasi qayerda bor"],
    [/\bvelik\s+ijara\w*/, "velik ijaraga olsam qayerdan"],
    [/\bsamokat\s+ijara\w*/, "samokat ijarasi bormi"],
  ],
  walk_time_q: [
    [/\bpiyoda\s+qancha\s+vaqt\b/, "piyoda qancha vaqt ketadi bozorgacha"],
    [/\byayov\s+qancha\b/, "yayov qancha yuraman"],
    [/\bpiyoda\s+masofa\w*/, "piyoda masofa qancha"],
  ],
  transport_card_q: [
    [/\btransport\w*\s+karta\w*/, "shahar transporti kartasini qayerdan olaman"],
    [/\batto\s+karta\w*/, "atto kartani qayerdan olaman"],
    [/\bmetro\s+kartasi\w*/, "metro kartasi qayerda sotiladi"],
  ],
  taxi_surge_q: [
    [/\btaksida\s+narx\s+nega\s+osh\w*/, "taksida narx nega oshdi hozir"],
    [/\btaksi\s+nega\s+qimmat\b/, "taksi nega qimmat hozir"],
    [/\bnarx\s+nega\s+ko'tarilgan\b/, "narx nega ko'tarilgan taksida"],
  ],
  fare_q: [
    [/\byo'l\s+haqi\s+qancha\b/, "yo'l haqi qancha metro"],
    [/\bmetro\s+narxi\s+qancha\b/, "metro narxi qancha"],
    [/\bavtobus\s+chiptasi\s+qancha\b/, "avtobus chiptasi qancha turadi"],
  ],
  baggage_q: [
    [/\bbagaj\s+qoida\w*/, "bagaj qoidalarini ayt shu aviakompaniyada"],
    [/\bqo'l\s+yuki\w*/, "qo'l yuki necha kilo bo'lishi mumkin"],
    [/\bbagaj\s+necha\s+kilo\w*/, "bagaj necha kilogacha"],
  ],
  pricing_advice: [
    [/\bnarx\s+qanday\s+qo'y\w*/, "mahsulotimga narx qanday qo'yaman"],
    [/\bnarx\s+belgilash\w*/, "narx belgilashga yordam ber"],
    [/\bqancha\s+narx\s+qo'y\w*/, "qancha narx qo'yay"],
  ],
  smm_plan: [
    [/\bpost\s+reja\w*/, "instagram do'konim uchun post rejasi tuz"],
    [/\bkontent\s+reja\w*/, "kontent reja tuzib ber"],
    [/\bpost\s+jadval\w*/, "post jadvalini tuz"],
  ],
  competitor_price: [
    [/\braqobatchi\w*\s+narx\w*/, "raqobatchilar narxini o'rganib ber"],
    [/\bkonkurent\w*\s+(?:\S+\s+){0,2}sot\w*/, "konkurentlar qancha sotyapti"],
    [/\braqobatchi\s+do'kon\w*/, "raqobatchi do'konlarni ko'r"],
  ],
  sales_report_make: [
    [/\bsavdo\s+hisobot\w*/, "oylik savdo hisobotini jadval qil"],
    [/\bhisobot\s+jadval\w*/, "hisobot jadvalini tuz"],
    [/\bsotuvlarni\s+jadvalga\b/, "sotuvlarni jadvalga sol"],
  ],
  crm_advice: [
    [/\bmijozlar\s+bazasi\w*/, "mijozlar bazasini qanday yuritay"],
    [/\bmijozlarni\s+qayerda\s+saqla\w*/, "mijozlarni qayerda saqlayman"],
    [/\bklientlar\s+ro'yxati\w*/, "klientlar ro'yxatini yuritish"],
  ],
  biz_tax_q: [
    [/\byakka\s+tartibdagi\w*/, "soliq qancha to'layman yakka tartibdagi"],
    [/\btadbirkor\s+soliq\w*/, "tadbirkor soliqlari qancha"],
    [/\bsoliq\s+stavkasi\w*/, "soliq stavkasi qancha"],
  ],
  brand_name_idea: [
    [/\bbrendga\s+nom\b/, "brendga nom o'ylab top"],
    [/\bdo'konimga\s+nom\b/, "do'konimga nom top"],
    [/\bbiznes\s+nomini\b/, "biznes nomini o'ylab ber"],
  ],
  price_list_make: [
    [/\bnarxnoma\w*/, "narxnoma tuzib ber xizmatlarimga"],
    [/\bprays\s+list\w*/, "prays list yasab ber"],
    [/\bxizmatlar\s+narxnoma\w*/, "xizmatlar narxnomasini tuz"],
  ],
  cash_register_q: [
    [/\bkassa\s+apparat\w*/, "kassa apparati kerakmi menga"],
    [/\bonlayn\s+kassa\w*/, "onlayn kassa shartmi"],
    [/\bkassasiz\s+savdo\w*/, "kassasiz savdo qilsa bo'ladimi"],
  ],
  ad_budget_q: [
    [/\breklamaga\s+qancha\b/, "reklamaga qancha ajratay oyiga"],
    [/\breklama\s+budjet\w*/, "reklama budjeti qancha bo'lsin"],
    [/\btargetga\s+qancha\b/, "targetga qancha pul qo'yay"],
  ],
  sales_tips_q: [
    [/\bsotuvni\s+oshirish\w*/, "sotuvni oshirish yo'llarini ayt"],
    [/\bsavdoni\s+(?:\S+\s+){0,2}ko'paytir\w*/, "savdoni qanday ko'paytiraman"],
    [/\bsotuv\s+tushib\s+ketdi\b/, "sotuv tushib ketdi nima qilay"],
  ],
  partner_offer_text: [
    [/\bhamkorlik\s+taklif\w*/, "hamkorlik taklifini yozib ber"],
    [/\bhamkorlikka\s+taklif\b/, "hamkorlikka taklif xati yoz"],
    [/\bbiznes\s+taklif\s+matni\w*/, "biznes taklif matnini tuz"],
  ],
  gadget_pick: [
    [/\b(?:telefon|noutbuk|planshet|monitor|printer|kamera|klaviatura|router|televizor|mikrofon|quloqchin|kompyuter)\w*\s+(?:\S+\s+){0,3}tanla\w*/, "yangi telefon tanla byudjetim besh million"],
    [/\bnoutbuk\s+tanla\w*/, "noutbuk tanla montaj uchun"],
    [/\bquloqchin\s+qaysi\s+yaxshi\b/, "quloqchin qaysi yaxshi shovqin o'chiradigan"],
    [/\bplanshet\w*\s+(?:\S+\s+){0,2}qaysi\s+ma'qul\b/, "planshet bolaga qaysi ma'qul"],
    [/\bprinter\s+qaysi\s+tejamkor\b/, "printer qaysi tejamkor uyga"],
    [/\bsmart\s+soat\s+arziydimi\b/, "smart soat arziydimi olishga"],
  ],
  gadget_compare: [
    [/\biphone\s+bilan\s+samsung\w*/, "iphone bilan samsungni solishtir"],
    [/\bssd\s+qaysi\s+tez\w*/, "ssd qaysi tezroq bu ikkisidan"],
    [/\bikkita\s+telefonni\s+solishtir\w*/, "ikkita telefonni solishtir"],
  ],
  gadget_specs: [
    [/\bxarakteristika\w*\s+(?:ko'r|ayt)\w*/, "bu telefonning xarakteristikasini ko'r"],
    [/\btexnik\s+xususiyat\w*/, "texnik xususiyatlarini ayt"],
    [/\bparametrlarini\s+(?:ko'r|ayt)\w*/, "parametrlarini ko'rsat"],
  ],
  gadget_tradein_q: [
    [/\beski\s+telefonimni\s+qancha\b/, "eski telefonimni qancha baholashadi"],
    [/\btelefonimni\s+qancha\s+olishadi\b/, "telefonimni qancha olishadi"],
    [/\beski\s+noutbukni\s+sotsa\b/, "eski noutbukni sotsa qancha bo'ladi"],
  ],
  gadget_deals: [
    [/\bnarxi\s+tushgan\s+gadjet\w*/, "narxi tushgan gadjetlarni ko'rsat"],
    [/\bchegirmadagi\s+texnika\w*/, "chegirmadagi texnikalarni ko'r"],
    [/\baksiyadagi\s+telefon\w*/, "aksiyadagi telefonlarni ko'rsat"],
  ],
  gadget_where_buy: [
    [/\bkafolatli\s+do'kon\w*/, "kafolatli do'kondan olish qayerdan ma'qul"],
    [/\bqayerdan\s+olganim\s+ma'qul\b/, "qayerdan olganim ma'qul texnikani"],
    [/\brasmiy\s+do'kon\s+qaysi\b/, "rasmiy do'kon qaysi"],
  ],
  smart_setup_q: [
    [/\bsmart\s+lampa\w*/, "smart lampani qanday ulayman"],
    [/\bwifi\s+chiroq\w*/, "wifi chiroq o'chib qoldi qayta ula"],
    [/\bsmart\s+qurilmani\s+qanday\s+ula\w*/, "smart qurilmani qanday ulayman"],
  ],
  home_app_control: [
    [/\bhome\s+ilovasida\b/, "home ilovasida chiroqni o'chir"],
    [/\bchiroq\s+rangini\s+iliq\w*/, "chiroq rangini iliqroq qil yotoqxonada"],
    [/\bchirog'ini\s+o'chir\w*/, "yotoqxona chirog'ini o'chir"],
  ],
  smart_scene: [
    [/\bsahna\s+yarat\w*/, "sahna yarat kino ko'rish rejimi"],
    [/\buydan\s+chiqqanda\s+(?:\S+\s+){0,2}o'chir\w*/, "uydan chiqqanda hammasini o'chiradigan qil"],
    [/\bo'zi\s+yonadigan\s+qil\w*/, "ertalab chiroq o'zi yonadigan qil"],
  ],
  smart_buy_q: [
    [/\bsmart\s+rozetka\w*/, "smart rozetka arziydimi"],
    [/\beshik\s+qo'ng'irog'i\s+kamera\w*/, "eshik qo'ng'irog'i kamerasi qaysi yaxshi"],
    [/\brobot\s+changyutgich\w*/, "robot changyutgich tanla arzonroq"],
    [/\bsmart\s+qulf\w*/, "smart qulf xavfsizmi eshikka"],
  ],
  smart_qa: [
    [/\binternetisiz\s+ishlaydimi\b/, "smart uy internetisiz ishlaydimi"],
    [/\bkonditsioner\w*\s+telefondan\b/, "konditsionerni telefondan boshqarsa bo'ladimi"],
    [/\btelefondan\s+boshqarsa\s+bo'ladimi\b/, "telefondan boshqarsa bo'ladimi chiroqni"],
  ],
  // ---- 16-to'lqin iboralari ----
  photo_light_q: [
    [/\bportret\w*\s+(?:\S+\s+){0,2}yorug'lik\w*/, "portret olishda qanday yorug'lik kerak"],
    [/\byorug'lik\w*\s+qanday\s+qo'y\w*/, "yorug'likni qanday qo'yaman suratga"],
    [/\btabiiy\s+yorug'lik\w*/, "tabiiy yorug'likda olish yaxshimi"],
  ],
  photo_tips_q: [
    [/\brasm\s+olish\s+sir\w*/, "telefonda chiroyli rasm olish sirlari"],
    [/\bchiroyli\s+(?:rasm|surat)\s+olish\w*/, "chiroyli surat olishni o'rgat"],
    [/\brasm\s+olish\s+bo'yicha\s+maslahat\w*/, "rasm olish bo'yicha maslahat ber"],
  ],
  composition_q: [
    [/\bkompozitsiya\s+qoida\w*/, "kompozitsiya qoidalarini tushuntir"],
    [/\boltin\s+nisbat\w*/, "oltin nisbat nima rasmda"],
    [/\buchdan\s+bir\s+qoidasi\w*/, "uchdan bir qoidasi nima"],
  ],
  preset_find: [
    [/\bpreset\w*\s+qayerdan\b/, "preset qayerdan topaman bepul"],
    [/\bbepul\s+preset\w*/, "bepul preset top"],
    [/\blightroom\s+preset\w*/, "lightroom preset kerak"],
  ],
  photo_fix_q: [
    [/\brasm\w*\s+(?:\S+\s+){0,2}o'tkirlashtir\w*/, "rasmni qanday o'tkirlashtiraman"],
    [/\bxira\s+(?:chiqqan|bo'lgan)\s+rasm\w*/, "xira chiqqan rasmni tuzatib bo'ladimi"],
    [/\brasm\s+xira\s+chiqdi\b/, "rasm xira chiqdi tuzatsa bo'ladimi"],
  ],
  iso_q: [
    [/\biso\s+qancha\b/, "kechqurun rasm olishda iso qancha bo'lsin"],
    [/\biso\s+nima\b/, "iso nima suratda"],
    [/\biso\w*\s+qanday\s+qo'y\w*/, "isoni qanday qo'yay kechqurun"],
  ],
  photo_gear_q: [
    [/\braw\s+format\w*/, "raw formatda olish kerakmi"],
    [/\bshtativ\s+kerakmi\b/, "shtativ kerakmi kechki suratga"],
    [/\bshtativsiz\s+(?:\S+\s+){0,2}ol\w*/, "shtativsiz kechqurun olsam bo'ladimi"],
  ],
  golden_hour_q: [
    [/\bgolden\s+hour\w*/, "golden hour qachon bo'ladi bugun"],
    [/\boltin\s+soat\s+qachon\b/, "oltin soat qachon boshlanadi"],
    [/\bquyosh\s+botishidan\s+oldin\s+(?:\S+\s+){0,3}rasm\w*/, "quyosh botishidan oldin qachon rasm olay"],
  ],
  product_photo_q: [
    [/\bmahsulot\s+surat\w*/, "mahsulot suratini qanday olay sotish uchun"],
    [/\btovar\s+rasmini\b/, "tovar rasmini qanday olaman"],
    [/\bsotish\s+uchun\s+rasm\w*/, "sotish uchun rasm olishni o'rgat"],
  ],
  pose_q: [
    [/\bpoza\s+maslahat\w*/, "rasm uchun poza maslahatlari"],
    [/\bqanday\s+poza\b/, "qanday poza beray suratga"],
    [/\bpoza\s+ko'rsat\w*/, "poza ko'rsat rasmga"],
  ],
  panorama_q: [
    [/\bpanorama\s+qanday\s+olin\w*/, "panorama qanday olinadi iphoneda"],
    [/\bpanorama\s+rejimi\w*/, "panorama rejimi qayerda"],
    [/\bkeng\s+rasm\s+olish\w*/, "keng rasm olish qanday"],
  ],
  photo_cull_q: [
    [/\brasm\w*\s+(?:\S+\s+){0,2}saralab\b/, "rasmlarni qanday saralab chiqay mingta rasm bor"],
    [/\beng\s+yaxshi\s+rasm\w*\s+ajrat\w*/, "eng yaxshi rasmlarni ajratib ber papkadan"],
    [/\brasm\w*\s+ichidan\s+tanla\w*/, "rasmlar ichidan tanlab ber"],
  ],
  insta_size_q: [
    [/\binstagram\s+uchun\s+qaysi\s+o'lcham\w*/, "instagram uchun qaysi o'lchamda saqlash kerak"],
    [/\binstagramga\s+(?:\S+\s+){0,2}o'lcham\w*/, "instagramga qanday o'lchamda saqlay"],
    [/\bstories\s+o'lchami\w*/, "stories o'lchami qancha"],
  ],
  student_q: [
    [/\bstipendiya\s+qachon\b/, "stipendiya qachon beriladi"],
    [/\bgrant\s+olish\w*/, "grant olish uchun nima qilish kerak"],
    [/\bakademik\s+ta'til\w*/, "akademik ta'til qanday olinadi"],
    [/\bdars\s+qoldirsam\b/, "dars qoldirsam nima bo'ladi"],
    [/\bsirtqi\s+bo'lim\w*/, "sirtqi bo'limga o'tsa bo'ladimi"],
    [/\bstipendiya\s+karta\w*/, "stipendiya kartam qaysi bankda ochiladi"],
    [/\byotoqxona\w*\s+(?:\S+\s+){0,2}joylash\w*/, "talabalar yotoqxonasiga qanday joylashaman"],
    [/\bmagistratura\w*\s+(?:\S+\s+){0,2}topshir\w*/, "magistraturaga hujjat qachon topshiriladi"],
    [/\bo'qishni\s+ko'chirish\w*/, "o'qishni ko'chirish mumkinmi boshqa oliygohga"],
    [/\bqayta\s+topshirish\s+qachon\b/, "qayta topshirish qachon bo'ladi"],
  ],
  contract_pay: [
    [/\bkontrakt\w*\s+(?:\S+\s+){0,2}to'la\w*/, "kontrakt to'lovini qanday to'layman"],
    [/\bkontrakt\s+pulini\b/, "kontrakt pulini to'lab ber"],
    [/\bkontrakt\s+to'lovi\w*/, "kontrakt to'lovi sahifasini och"],
  ],
  group_project_q: [
    [/\bguruh\s+loyihasi\w*/, "kursdoshlarim bilan guruh loyihasini qanday bo'lamiz"],
    [/\bguruh\s+ishini\s+taqsimla\w*/, "guruh ishini taqsimlab ber"],
    [/\bloyihani\s+bo'lishib\b/, "loyihani bo'lishib olaylik qanday"],
  ],
  thesis_topic: [
    [/\bdiplom\s+ishi\s+mavzu\w*/, "diplom ishi mavzusini tanla"],
    [/\bkurs\s+ishi\s+mavzu\w*/, "kurs ishi mavzusi kerak"],
    [/\bmavzu\s+taklif\s+qil\w*/, "mavzu taklif qil diplomga"],
  ],
  paper_write_q: [
    [/\bilmiy\s+maqola\s+qanday\b/, "ilmiy maqola qanday yoziladi"],
    [/\bmanbalarga\s+havola\w*/, "manbalarga havola qanday qo'yiladi"],
    [/\bplagiat\s+tekshiruv\w*/, "plagiat tekshiruvidan qanday o'taman"],
  ],
  cram_q: [
    [/\bbir\s+kunda\s+(?:\S+\s+){0,2}tayyorlan\w*/, "imtihonga bir kunda qanday tayyorlanaman"],
    [/\bertaga\s+imtihon\s+ulgurmayapman\b/, "ertaga imtihon ulgurmayapman"],
    [/\btez\s+tayyorlanish\s+yo'li\w*/, "tez tayyorlanish yo'lini ayt"],
  ],
  study_abroad_q: [
    [/\bxorijda\s+o'qish\w*/, "xorijda o'qish uchun qanday grant bor"],
    [/\bchet\s+elda\s+o'qis\w*/, "ielts siz chet elda o'qisa bo'ladimi"],
    [/\bchet\s+el\s+granti\w*/, "chet el granti qanday olinadi"],
  ],
  wedding_plan: [
    [/\bto'y\s+rejasi\w*/, "to'y rejasini oyma-oy yozib ber"],
    [/\bto'ydan\s+oldin\s+nima\b/, "to'ydan oldin nima qilish kerak ro'yxat"],
    [/\bto'y\s+sanasini\s+(?:\S+\s+){0,2}tanla\w*/, "to'y sanasini qanday tanlaymiz"],
  ],
  guest_list_make: [
    [/\bmehmonlar\s+ro'yxatini\s+jadval\w*/, "mehmonlar ro'yxatini jadval qil"],
    [/\bjoy\s+taqsimotini\b/, "mehmonlarga joy taqsimotini qil"],
    [/\bmehmonlar\s+jadvalini\b/, "mehmonlar jadvalini tuz"],
  ],
  wedding_price_q: [
    [/\bfotograf\s+qancha\s+oladi\b/, "fotograf qancha oladi to'yga"],
    [/\bvideochi\s+qancha\b/, "videochi qancha oladi"],
    [/\bto'y\s+xizmati\s+narx\w*/, "to'y xizmati narxlarini bilib ber"],
  ],
  wedding_advice_q: [
    [/\bto'y\s+xarajatlarini\s+kim\b/, "to'y xarajatlarini kim ko'taradi odatda"],
    [/\bnikoh\s+guvohlari\w*/, "nikoh guvohlari kim bo'lishi mumkin"],
    [/\bkichik\s+davra\w*/, "kichik davra qilsak qancha tejaymiz"],
    [/\bvideochi\w*\s+bilan\s+nimani\s+kelish\w*/, "to'y videochisi bilan nimani kelishaman"],
    [/\bfatiha\s+to'yi\w*/, "fatiha to'yi qanday o'tadi"],
    [/\bnecha\s+kishi\s+chaqir\w*/, "to'yga necha kishi chaqirsak bo'ladi"],
    [/\btadbirga\s+joy\s+tanlash\w*/, "tadbirga joy tanlashda nimaga qarayman"],
  ],
  garden_when_q: [
    [/\bpomidor\w*\s+qachon\s+ek\w*/, "pomidorni qachon ekish kerak"],
    [/\bkuzda\s+nima\s+ekiladi\b/, "kuzda nima ekiladi"],
    [/\bgul\s+ekish\s+uchun\s+qaysi\s+oy\w*/, "gul ekish uchun qaysi oy ma'qul"],
    [/\bdaraxt\s+orasiga\s+nima\s+ek\w*/, "mevali daraxt orasiga nima ekay"],
    [/\buzum\s+qachon\s+ochiladi\b/, "uzum qachon ochiladi bahorda"],
    [/\bhosilni\s+qachon\s+yig'\w*/, "hosilni qachon yig'aman kartoshka"],
    [/\bsiderat\w*/, "siderat nima va qachon ekiladi"],
  ],
  garden_how_q: [
    [/\burug'?ni\s+qanday\s+tayyor\w*/, "urug'ni qanday tayyorlayman ekishga"],
    [/\bqachon\s+butash\w*/, "olma daraxtini qachon butash kerak"],
    [/\btomchilatib\s+sug'orish\w*/, "tomchilatib sug'orish qanday o'rnatiladi"],
    [/\btuproq\w*\s+qanday\s+yaxshilan\w*/, "tuproq qanday yaxshilanadi"],
    [/\bgo'ngi?\s+qanday\s+ishlatiladi\b/, "tovuq go'ngi qanday ishlatiladi"],
    [/\bqishga\s+daraxt\w*\s+(?:\S+\s+){0,2}tayyorla\w*/, "qishga daraxtni qanday tayyorlayman"],
    [/\bekin\s+aylanishi\w*/, "ekin aylanishi nima uchun kerak"],
  ],
  pest_q: [
    [/\bzararkunanda\w*/, "zararkunandaga qarshi nima sepay"],
    [/\bko'chati?\s+sarg'ayib\b/, "qalampir ko'chati sarg'ayib qoldi"],
    [/\bqurt\s+tushdi\b/, "daraxtga qurt tushdi nima qilay"],
  ],
  seedling_buy: [
    [/\bko'chat\s+qayerdan\b/, "ko'chat qayerdan olsam bo'ladi"],
    [/\bko'chat\s+(?:top|sot)\w*/, "ko'chat topib ber"],
    [/\burug'?\s+qayerdan\s+ol\w*/, "urug' qayerdan olsam arzon"],
  ],
  greenhouse_q: [
    [/\bissiqxona\s+qurish\w*/, "issiqxona qurish qancha turadi"],
    [/\bparnik\s+bilan\s+issiqxona\w*/, "parnik bilan issiqxona farqi nima"],
    [/\bissiqxona\s+qancha\b/, "issiqxona qancha turadi"],
  ],
  garden_calendar: [
    [/\bbog'da\s+ish\s+kalendar\w*/, "bog'da ish kalendarini tuzib ber"],
    [/\bbog'\s+ishlari\s+rejasi\w*/, "bog' ishlari rejasini tuz"],
    [/\bekish\s+kalendarini\b/, "ekish kalendarini yozib ber"],
  ],
  uv_q: [
    [/\buv\s+indeks\w*/, "uv indeksi qancha bugun"],
    [/\bquyosh\s+indeksi\w*/, "quyosh indeksi qancha"],
    [/\buv\s+darajasi\w*/, "uv darajasi baland ekanmi"],
  ],
  outdoor_humidity_q: [
    [/\bnamlik\s+qancha\s+(?:\S+\s+){0,2}tashqarida\b/, "namlik qancha xonada emas tashqarida"],
    [/\btashqarida\s+namlik\w*/, "tashqarida namlik qancha"],
    [/\bhavo\s+namligi\s+qancha\b/, "havo namligi qancha ko'chada"],
  ],
  flood_q: [
    [/\bsuv\s+toshqini\w*/, "suv toshqini xavfi bormi viloyatda"],
    [/\btoshqin\s+(?:xavfi|bormi)\w*/, "toshqin xavfi bormi"],
    [/\bsel\s+xavfi\w*/, "sel xavfi bormi tog'da"],
  ],
  pressure_q: [
    [/\bhavo\s+bosimi\w*/, "havo bosimi qancha bugun boshim og'riyapti"],
    [/\batmosfera\s+bosimi\w*/, "atmosfera bosimi qancha"],
    [/\bbosim\s+baland(?:mi)?\s+bugun\b/, "bosim balandmi bugun"],
  ],
  week_hot_q: [
    [/\beng\s+issiq\s+kun\s+qachon\b/, "eng issiq kun qachon bo'ladi bu hafta"],
    [/\bqachon\s+isiydi\b/, "qachon isiydi havo"],
    [/\bkechasi\s+sovuq\s+bo'ladimi\b/, "kechasi sovuq bo'ladimi ekinlarga"],
  ],
  moon_q: [
    [/\bto'lin\s+oy\w*/, "oy to'lin oymi bugun"],
    [/\boy\s+fazasi\w*/, "oy fazasi qanday bugun"],
    [/\byangi\s+oy\s+qachon\b/, "yangi oy qachon chiqadi"],
  ],
  smog_q: [
    [/\bsmog\s+(?:ketadimi|bormi)\w*/, "havo qachon tozalanadi smog ketadimi"],
    [/\bhavo\s+qachon\s+tozalan\w*/, "havo qachon tozalanadi"],
    [/\btuman\s+qachon\s+tarqa\w*/, "tuman qachon tarqaydi"],
  ],
  match_when_q: [
    [/\bqaysi\s+kanal\s+ko'rsatadi\b/, "o'yinni qaysi kanal ko'rsatadi"],
    [/\bqaysi\s+o'yinlar\s+bor\b/, "bugun kechqurun qaysi o'yinlar bor"],
    [/\bboks\s+jangi\s+qachon\b/, "boks jangi qachon bo'ladi"],
    [/\bolimpiada\s+qachon\b/, "olimpiada qachon va qayerda"],
  ],
  score_q: [
    [/\bsuperliga\s+natija\w*/, "superliga natijalarini ayt"],
    [/\btennis\s+natija\w*/, "tennis natijalarini tekshir"],
    [/\bpenalti\s+seriyasida\b/, "penalti seriyasida kim yutdi"],
    [/\bo'yindan\s+keyin\s+statistika\w*/, "o'yindan keyin statistikani ko'rsat"],
    [/\bturnir\s+jadvalida\s+nechanchi\b/, "turnir jadvalida nechanchi o'rindamiz"],
  ],
  player_q: [
    [/\bmessi\s+qaysi\s+klub\w*/, "messi qaysi klubda hozir"],
    [/\beng\s+yaxshi\s+to'purar\w*/, "eng yaxshi to'purar kim hozir"],
    [/\btransfer\s+yangilik\w*/, "transfer yangiliklari nima bor"],
  ],
  watch_live_q: [
    [/\bjonli\s+efir\w*\s+qayerdan\b/, "o'yin jonli efirini qayerdan ko'raman"],
    [/\bufc\s+(?:\S+\s+){0,2}karta\w*/, "ufc tungi kartani ko'rsat"],
    [/\bo'yinni\s+qayerdan\s+ko'r\w*/, "o'yinni qayerdan ko'raman jonli"],
  ],
  match_rules_q: [
    [/\bnecha\s+daqiqada\s+tugaydi\s+uzaytiril\w*/, "o'yin necha daqiqada tugaydi uzaytirilsa"],
    [/\buzaytirilgan\s+o'yin\w*/, "uzaytirilgan o'yin qancha davom etadi"],
    [/\bofsayd\s+nima\b/, "ofsayd nima qoidasi qanday"],
  ],
  stock_market_q: [
    [/\baksiya\s+bozori\w*/, "aksiya bozori qanday bugun"],
    [/\bbirja\s+indeksi\w*/, "birja indeksi qanday"],
    [/\baksiyalar\s+tushdimi\b/, "aksiyalar tushdimi bugun"],
  ],
  deposit_rate_q: [
    [/\bstavka\s+foizi\s+qancha\b/, "stavka foizi qancha bankda depozit"],
    [/\bdepozit\s+foizi\w*/, "depozit foizi qaysi bankda yuqori"],
    [/\bomonat\s+foizi\w*/, "omonat foizi qancha"],
  ],
  crypto_q: [
    [/\bqaysi\s+birja\s+ishlaydi\b/, "qaysi birja ishlaydi o'zbekistonda"],
    [/\bstaking\s+nima\b/, "staking nima daromadi qancha"],
    [/\bnft\s+(?:\S+\s+){0,2}dolzarbmi\b/, "nft hali ham dolzarbmi"],
    [/\bkripto\s+birja\w*/, "kripto birja qaysi ruxsat etilgan"],
  ],
  inflation_q: [
    [/\binflyatsiya\s+qancha\b/, "inflyatsiya qancha bu yil"],
    [/\bnarxlar\s+necha\s+foiz\s+osh\w*/, "narxlar necha foiz oshdi"],
    [/\binflyatsiya\s+darajasi\w*/, "inflyatsiya darajasi qanday"],
  ],
  outfit_q: [
    [/\bnima\s+kiysam\b/, "bugun nima kiysam bo'ladi sovuqqa"],
    [/\bqanday\s+kiyinib\s+bor\w*/, "suhbatga qanday kiyinib boray"],
    [/\bnima\s+kiyib\s+bor\w*/, "to'yga nima kiyib boray"],
  ],
  color_match_q: [
    [/\brang\s+kombinatsiya\w*/, "rang kombinatsiyasini ayt ko'k shimga"],
    [/\bqaysi\s+rangda\s+olay\b/, "kostyum qaysi rangda olay"],
    [/\bshimga\s+nima\s+mos\b/, "ko'k shimga nima mos keladi"],
  ],
  clothes_care_q: [
    [/\bjun\s+svit[ae]r\w*\s+(?:\S+\s+){0,2}yuv\w*/, "jun svitarni qanday yuvaman"],
    [/\bjinsi\s+qanchada\s+bir\s+yuviladi\b/, "jinsi qanchada bir yuviladi"],
    [/\bkiyimni\s+qanday\s+saqlash\w*/, "kiyimni qanday saqlash kerak mavsum tugagach"],
    [/\bdazmolsiz\s+g'ijim\w*/, "dazmolsiz g'ijimni qanday ketkazaman"],
    [/\btufli\s+qanday\s+parvarish\w*/, "klassik tufli qanday parvarish qilinadi"],
  ],
  clothes_pick_q: [
    [/\bqishki\s+kurtka\s+tanla\w*/, "qishki kurtka tanla yengil va issiq"],
    [/\bpoyabzal\s+o'lcham\w*/, "poyabzal o'lchamini qanday tanlayman onlayn"],
    [/\bmaktab\s+formasi\s+qayerdan\b/, "bolaga maktab formasi qayerdan olay"],
    [/\bsport\s+kiyimida\s+nimaga\b/, "sport kiyimida nimaga e'tibor beray"],
    [/\batir\s+qanday\s+tanlan\w*/, "atir qanday tanlanadi o'zimga"],
  ],
  style_q: [
    [/\bkapsula\s+garderob\w*/, "kapsula garderob nima"],
    [/\bsoat\s+qaysi\s+qo'l\w*/, "soat qaysi qo'lga taqiladi"],
    [/\bqanday\s+uslub\s+menga\b/, "qanday uslub menga mos"],
  ],
  proverb_q: [
    [/\bmaqol\w*\s+ma'nosi\w*/, "bu maqolning ma'nosini tushuntir"],
    [/\bbayt\s+ma'nosi\w*/, "bayt ma'nosini tushuntir g'azaldan"],
    [/\bhikmatli\s+so'zlar\w*/, "hikmatli so'zlar kerak nutqimga"],
    [/\bmaqol\s+nima\s+degani\b/, "bu maqol nima degani"],
  ],
  uz_culture_q: [
    [/\bsumalak\s+qachon\b/, "sumalak qachon qilinadi"],
    [/\bnavro'z\s+qanday\s+nishonlan\w*/, "navro'z qanday nishonlanadi"],
    [/\bmilliy\s+liboslar\w*/, "milliy liboslar qanday ataladi"],
    [/\bqadimgi\s+o'zbek\s+o'yin\w*/, "qadimgi o'zbek o'yinlari qanaqa bo'lgan"],
    [/\bqanday\s+dasturxon\s+yoziladi\b/, "mehmonga qanday dasturxon yoziladi"],
  ],
  word_origin_q: [
    [/\bso'zining\s+kelib\s+chiqishi\w*/, "atirgul so'zining kelib chiqishi"],
    [/\bso'z\s+qayerdan\s+kelgan\b/, "bu so'z qayerdan kelgan"],
    [/\betimologiya\w*/, "etimologiyasini ayt"],
  ],
  uz_spelling_q: [
    [/\blotin\s+imlosida\s+qaysi\b/, "lotin imlosida qaysi to'g'ri tutqich yoki tutqich"],
    [/\bimloda\s+qaysi\s+(?:to'g'ri|varianti)\w*/, "imloda qaysi varianti to'g'ri"],
    [/\bqanday\s+yoziladi\s+imloda\b/, "bu so'z qanday yoziladi imloda"],
  ],
  names_list: [
    [/\bismlar\s+ro'yxatini\b/, "o'zbekcha ismlar ro'yxatini ber qizga"],
    [/\bchaqaloqqa\s+ism\w*/, "chaqaloqqa ism tanla"],
    [/\bqizga\s+ism\s+top\w*/, "qizga ism top chiroyli"],
  ],
  riddle_q: [
    [/\btopishmoqlar?\s+ayt\w*/, "bolalar uchun topishmoqlar ayt"],
    [/\btopishmoq\s+ayt\w*/, "topishmoq ayt javobini keyin ayt"],
    [/\btez\s+aytish\w*/, "tez aytish mashqini ber"],
    [/\btopishmoq\s+ber\w*/, "topishmoq ber bolaga"],
  ],
  uz_food_q: [
    [/\bpalov\s+retsepti\w*/, "palov retsepti qanday to'g'risi"],
    [/\bmilliy\s+taom\s+retsepti\w*/, "milliy taom retseptini top"],
    [/\bosh\s+damlashni\b/, "osh damlashni o'rgat"],
  ],
  scanner_trouble: [
    [/\bskaner\s+ishlamayapti\b/, "skaner ishlamayapti ko'rmayapti"],
    [/\bskaner\w*\s+ko'rmayapti\b/, "skanerni ko'rmayapti mac"],
    [/\bskanerlay\s+olmayapman\b/, "skanerlay olmayapman"],
  ],
  monitor_color_q: [
    [/\bmonitor\s+rangi\s+g'alati\b/, "monitor rangi g'alati chiqyapti"],
    [/\bekran\s+rangi\s+buzil\w*/, "ekran rangi buzilib ko'rinyapti"],
    [/\bmonitor\s+sariq\s+ko'rsat\w*/, "monitor sariq ko'rsatyapti"],
  ],
  mouse_jump_q: [
    [/\bsichqoncha\s+sakrab\b/, "sichqoncha sakrab harakatlanyapti"],
    [/\bkursor\s+sakrayapti\b/, "kursor sakrayapti o'zidan"],
    [/\bsichqoncha\s+o'zi\s+yurib\w*/, "sichqoncha o'zi yuribdi"],
  ],
  usb_hub_q: [
    [/\busb\s+xab\w*/, "usb xab ishlamayapti hamma port o'lik"],
    [/\bhamma\s+port\s+o'lik\b/, "hamma port o'lik nima bo'ldi"],
    [/\bxab\s+ishlamayapti\b/, "xab ishlamayapti ulagan edim"],
  ],
  tablet_trouble: [
    [/\bgrafik\s+planshet\w*/, "grafik planshet ishlamayapti ilovada"],
    [/\bplanshet\s+qalami\w*/, "planshet qalami ishlamayapti"],
    [/\bwacom\s+ishlamayapti\b/, "wacom ishlamayapti"],
  ],
  ink_change_q: [
    [/\bsiyoh\s+tugadi\b/, "printerda siyoh tugadi almashtirishni ko'rsat"],
    [/\bkartrij\w*\s+(?:\S+\s+){0,2}almashtir\w*/, "kartrij qanday almashtiriladi"],
    [/\btoner\s+almashtir\w*/, "toner almashtirishni o'rgat"],
  ],
  driver_q: [
    [/\bdrayver\w*\s+qayerdan\b/, "printer drayverini qayerdan olaman"],
    [/\bdrayver\s+yuklab\b/, "drayver yuklab olish kerak"],
    [/\bdrayver\s+kerak\b/, "drayver kerak printerga"],
  ],
  device_test_q: [
    [/\bkabel\s+aybdormi\b/, "kabel aybdormi qanday tekshiraman"],
    [/\bbuzuqligini\s+qanday\s+aniqla\w*/, "qurilma buzuqligini qanday aniqlayman"],
    [/\bkabeldami\s+portdami\b/, "muammo kabeldami portdami"],
  ],
  print_queue_fix: [
    [/\bchop\s+etmayapti\s+navbatda\b/, "printer chop etmayapti navbatda turibdi"],
    [/\bnavbatda\s+qolib\s+ketdi\b/, "navbatda qolib ketdi chop etish"],
    [/\bprint\s+navbati\s+qotib\b/, "print navbati qotib qoldi"],
  ],
  labor_q: [
    [/\bmehnat\s+ta'tili\w*/, "mehnat ta'tili necha kun beriladi"],
    [/\bkasallik\s+varaqasi\w*/, "kasallik varaqasi qanday olinadi"],
    [/\bsinov\s+muddati\s+qancha\b/, "sinov muddati qancha bo'lishi mumkin"],
    [/\bortiqcha\s+ish\s+haqi\w*/, "ortiqcha ish haqi qanday to'lanadi"],
    [/\bnoqonuniy\s+bo'shat\w*/, "ishdan noqonuniy bo'shatishsa qayerga murojaat"],
    [/\byarim\s+stavka\w*/, "yarim stavka ishlasam ta'til qanday bo'ladi"],
    [/\bishlashga\s+majburlash\w*/, "ish vaqtidan tashqari ishlashga majburlashyapti"],
    [/\bpensiya\s+yoshi\w*/, "pensiya yoshi nechada hozir"],
    [/\bishsizlik\s+nafaqasi\w*/, "ishsizlik nafaqasi qancha va qanday olinadi"],
    [/\bmehnat\s+inspeksiya\w*/, "mehnat inspeksiyasiga qanday shikoyat qilaman"],
    [/\bikki\s+joyda\s+(?:rasmiy\s+)?ishlas\w*/, "ikki joyda rasmiy ishlasa bo'ladimi"],
    [/\bish\s+safari\s+xarajat\w*/, "ish safari xarajatlari qanday qoplanadi"],
    [/\bbayram\s+kunlari\s+ishlasam\b/, "bayram kunlari ishlasam necha barobar to'lanadi"],
    [/\btungi\s+ish\s+qanday\b/, "mehnat kodeksida tungi ish qanday belgilangan"],
  ],
  // ---- 17-to'lqin iboralari ----
  paint_calc_q: [
    [/\bqancha\s+bo'yoq\s+ketadi\b/, "xonani bo'yashga qancha bo'yoq ketadi"],
    [/\bbo'yoq\s+sarfini\b/, "bo'yoq sarfini hisobla"],
    [/\bnecha\s+litr\s+bo'yoq\b/, "necha litr bo'yoq kerak"],
  ],
  build_pick_q: [
    [/\bqaysi\s+bo'yoq\s+yaxshi\b/, "qaysi bo'yoq yaxshi xona uchun"],
    [/\bqaysi\s+sement\s+yaxshi\b/, "qaysi sement yaxshi fundamentga"],
    [/\btom\s+yopish\s+uchun\s+nima\b/, "tom yopish uchun nima yaxshi"],
  ],
  find_master: [
    [/\busta\s+qayerdan\s+top\w*/, "usta qayerdan topaman ta'mirga"],
    [/\bsantexnik\s+chaqir\w*/, "santexnik chaqirish kerak kran oqyapti"],
    [/\belektrik\s+top\w*/, "elektrik topib ber"],
  ],
  build_how_q: [
    [/\boboyi?\s+qanday\s+yopishtir\w*/, "oboyi qanday yopishtiriladi"],
    [/\blaminat\s+o'zim\s+yotqiz\w*/, "laminat o'zim yotqizsam bo'ladimi"],
    [/\byoriqni\s+qanday\s+berkit\w*/, "devordagi yoriqni qanday berkitaman"],
    [/\beshikni\s+o'zim\s+o'rnat\w*/, "eshikni o'zim o'rnatsam bo'ladimi"],
    [/\bradiator\w*\s+qachon\s+almashtir\w*/, "isitish radiatorini qachon almashtirish kerak"],
  ],
  build_price_q: [
    [/\brozetka\w*\s+almashtirsa\s+qancha\b/, "elektrik rozetkani almashtirsa qancha oladi"],
    [/\bgipsokarton\w*\s+(?:\S+\s+){0,3}qancha\b/, "gipsokarton bilan devor qilish qancha"],
    [/\bta'mir\s+qancha\s+vaqt\b/, "ta'mir qancha vaqt oladi ikki xonali uyga"],
  ],
  repair_plan: [
    [/\bremont\s+materiallari\w*\s+ro'yxat\w*/, "remont materiallarini ro'yxat qilib ber"],
    [/\bta'mir\s+rejasini\b/, "ta'mir rejasini tuz"],
    [/\bremont\s+ro'yxatini\b/, "remont ro'yxatini yozib ber"],
  ],
  med_schedule: [
    [/\bdori\s+vaqtlarini\s+jadval\w*/, "dori vaqtlarini jadval qilib ber"],
    [/\bdori\s+jadvalini\b/, "dori jadvalini tuz"],
    [/\bdori\s+ichish\s+vaqtlarini\b/, "dori ichish vaqtlarini eslat"],
  ],
  sugar_diary: [
    [/\bqand\s+o'lchash\s+kundalig\w*/, "qand o'lchash kundaligini tuz"],
    [/\bqand\s+kundalig\w*/, "qand kundaligini yurit"],
    [/\bshakar\s+ko'rsatkich\w*/, "shakar ko'rsatkichlarini yozib bor"],
  ],
  bp_danger_q: [
    [/\bbosim\s+necha\s+bo'lsa\s+xavfli\b/, "bosim necha bo'lsa xavfli"],
    [/\bqon\s+bosimi\s+norma\w*/, "qon bosimi normasi qancha"],
    [/\byuqori\s+bosim\s+qachon\b/, "yuqori bosim qachon xavfli"],
  ],
  emergency_when_q: [
    [/\btez\s+yordamni\s+qachon\b/, "tez yordamni qachon chaqirish kerak"],
    [/\bqachon\s+tez\s+yordam\s+chaqir\w*/, "qachon tez yordam chaqiraman"],
    [/\b103\s+qachon\b/, "103 qachon chaqiriladi"],
  ],
  memory_decline_q: [
    [/\bxotira\s+pasayishi\w*/, "xotira pasayishi qachon xavotirli"],
    [/\bunutchak\s+bo'lib\b/, "otam unutchak bo'lib qolyapti"],
    [/\bkeksalikda\s+unutish\w*/, "keksalikda unutish normalmi"],
  ],
  elder_phone_q: [
    [/\bkeksa\s+odamga\s+(?:\S+\s+){0,2}telefon\w*/, "keksa odamga qanday telefon ma'qul"],
    [/\bqariyaga\s+telefon\w*/, "qariyaga telefon tanla"],
    [/\bkatta\s+tugmali\s+telefon\w*/, "katta tugmali telefon bormi"],
  ],
  elder_exercise_q: [
    [/\bqariyalar\s+uchun\s+mashq\w*/, "qariyalar uchun mashqlar qanaqa bo'ladi"],
    [/\bkeksalarga\s+mashq\w*/, "keksalarga mashq ayt"],
    [/\bqariyalarga\s+yurish\w*/, "qariyalarga yurish foydalimi"],
  ],
  elder_social_q: [
    [/\bnogironlik\s+arava\w*/, "nogironlik arava qayerdan olinadi"],
    [/\buyga\s+hamshira\w*/, "uyga hamshira chaqirsa bo'ladimi"],
    [/\bpensiya\s+kartasini\b/, "pensiya kartasini qanday rasmiylashtiramiz"],
    [/\bkeksalarga\s+davlat\s+yordami\w*/, "keksalarga davlat yordami bormi"],
  ],
  drug_interact_q: [
    [/\bdorilarning\s+o'zaro\s+ta'siri\w*/, "dorilarning o'zaro ta'sirini tekshirsa bo'ladimi"],
    [/\bikki\s+dori\w*\s+birga\b/, "bu ikki dorini birga ichsa bo'ladimi"],
    [/\bdori\s+mosligini\b/, "dori mosligini tekshir"],
  ],
  poultry_q: [
    [/\btovuq\w*\s+(?:\S+\s+){0,2}tuxum\s+qil\w*/, "tovuq qachon tuxum qila boshlaydi"],
    [/\bjo'ja\s+qanday\s+parvarish\w*/, "jo'ja qanday parvarish qilinadi"],
    [/\bparranda\s+katagi\w*/, "parranda katagi qanday bo'lishi kerak"],
    [/\btovuqqa\s+qanday\s+yem\b/, "tovuqqa qanday yem beriladi ko'p tuxum uchun"],
    [/\bkurka\s+boqish\w*/, "kurka boqish foydalimi tovuqdan"],
  ],
  cattle_q: [
    [/\bsigirga\s+(?:\S+\s+){0,2}yem\s+kerak\b/, "sigirga kuniga qancha yem kerak"],
    [/\bsigir\s+qachon\s+bo'g'oz\w*/, "sigir qachon bo'g'oz bo'lgani bilinadi"],
    [/\bqishda\s+molni\s+qanday\s+boq\w*/, "qishda molni qanday boqish kerak"],
    [/\bmolxona\s+qanday\s+quriladi\b/, "molxona qanday quriladi to'g'ri"],
  ],
  livestock_price_q: [
    [/\bmol\s+bozorida\s+narx\w*/, "mol bozorida narxlar qanday"],
    [/\byem\s+narxi\s+qancha\b/, "yem narxi qancha hozir bozorda"],
    [/\bchorva\s+narx\w*/, "chorva narxlari qanday"],
  ],
  livestock_vet_q: [
    [/\bmol\s+kasal\s+bo'lsa\b/, "mol kasal bo'lsa kimga murojaat qilaman"],
    [/\bsigir\w*\s+kasal\w*/, "sigirim kasalga o'xshaydi"],
    [/\bmol\s+kasalligi\s+belgi\w*/, "mol kasalligi belgilari qanaqa"],
  ],
  farm_biz_q: [
    [/\bsog'ish\s+apparati\w*/, "sut sog'ish apparati arziydimi"],
    [/\bchorva\s+uchun\s+kredit\w*/, "chorva uchun kredit bormi"],
    [/\bfermerlikka\s+kredit\w*/, "fermerlikka kredit qanday olinadi"],
  ],
  course_pick_q: [
    [/\bqaysi\s+kursni\s+o'qisam\b/, "qaysi kursni o'qisam dasturlashni o'rganaman"],
    [/\bdizayn\s+kursini\s+tanla\w*/, "dizayn kursini tanla boshlang'ichga"],
    [/\bbolalarga\s+dasturlash\s+kursi\w*/, "bolalarga dasturlash kursi bormi"],
  ],
  course_q: [
    [/\budemy\s+(?:\S+\s+){0,2}arzonga\b/, "udemy kursini arzonga qachon olsa bo'ladi"],
    [/\bcoursera\s+sertifikati\w*/, "coursera sertifikati ish beradimi"],
    [/\bonline\s+diplom\s+tan\s+olinadimi\b/, "online diplom tan olinadimi"],
    [/\bkursim\s+pulini\s+qaytar\w*/, "o'qigan kursim pulini qaytarsa bo'ladimi"],
    [/\bbepul\s+kurslar\s+qayerda\b/, "bepul kurslar qayerda bor ingliz tili"],
  ],
  cert_resume_q: [
    [/\bsertifikatini\s+qayerga\s+qo'sh\w*/, "kurs sertifikatini qayerga qo'shaman rezyumega"],
    [/\bsertifikat\s+rezyumeda\b/, "sertifikat rezyumeda qayerda turadi"],
    [/\bsertifikatni\s+rezyumega\b/, "sertifikatni rezyumega yozish kerakmi"],
  ],
  learn_code_q: [
    [/\bdasturlashni\s+necha\s+oyda\b/, "dasturlashni necha oyda o'rgansa bo'ladi"],
    [/\bmentor\s+qayerdan\b/, "mentor qayerdan topaman dasturlashga"],
    [/\bqayerda\s+mashq\s+qilaman\s+kod\w*/, "o'rganganlarimni qayerda mashq qilaman kod"],
  ],
  speed_watch_q: [
    [/\btezlashtirib\s+ko'rsam\b/, "dars videosini tezlashtirib ko'rsam bo'ladimi"],
    [/\btezlashtirib\s+ko'rish\w*/, "tezlashtirib ko'rish zarari bormi"],
    [/\bvideoni\s+tez\s+ko'rish\w*/, "videoni tez ko'rish foydalimi"],
  ],
  monetize_q: [
    [/\bmonetizatsiya\s+qachon\b/, "monetizatsiya qachon yoqiladi youtubeda"],
    [/\bmonetizatsiya\s+shart\w*/, "monetizatsiya shartlari qanaqa"],
    [/\byoutube\s+pul\s+to'lashi\b/, "youtube pul to'lashi uchun nima kerak"],
  ],
  thumbnail_q: [
    [/\bpreview\s+rasmi\w*/, "preview rasmi qanday bo'lishi kerak"],
    [/\bthumbnail\w*/, "thumbnail qanday qilinadi"],
    [/\bvideo\s+muqovasi\w*/, "video muqovasi qanday bo'lsin"],
  ],
  tg_grow_q: [
    [/\btelegram\s+kanalni\s+(?:\S+\s+){0,2}rivojlantir\w*/, "telegram kanalni qanday rivojlantiraman"],
    [/\bkanalni\s+kattalashtirish\w*/, "telegram kanalni kattalashtirish yo'llari"],
    [/\bkanalga\s+obunachi\s+(?:\S+\s+){0,2}yig'\w*/, "kanalga obunachi qanday yig'aman telegramda"],
  ],
  video_seo_q: [
    [/\btavsifiga\s+nima\s+yoz\w*/, "video tavsifiga nima yozaman seo uchun"],
    [/\btaglar\s+qanday\s+yoziladi\b/, "taglar qanday yoziladi videoga"],
    [/\bseo\s+uchun\s+tavsif\w*/, "seo uchun tavsif yoz"],
  ],
  blog_gear_q: [
    [/\bqaysi\s+kamera\s+bilan\s+boshla\w*/, "qaysi kamera bilan boshlasam bo'ladi arzon"],
    [/\bbloger\s+uchun\s+kamera\w*/, "bloger uchun kamera tanla"],
    [/\bblogga\s+mikrofon\w*/, "blogga mikrofon kerakmi"],
  ],
  live_prep_q: [
    [/\befirga\s+qanday\s+tayyorlan\w*/, "efirga qanday tayyorlanaman jonli"],
    [/\bjonli\s+efir\s+oldidan\b/, "jonli efir oldidan nima qilay"],
    [/\befir\s+rejasini\b/, "efir rejasini tuz"],
  ],
  competitor_channel: [
    [/\braqobatchi\s+kanallarni\b/, "raqobatchi kanallarni tahlil qilib ber"],
    [/\bo'xshash\s+kanallarni\b/, "o'xshash kanallarni ko'rib chiq"],
    [/\bkonkurent\s+kanallar\w*/, "konkurent kanallar nima qilyapti"],
  ],
  intro_q: [
    [/\bintro\s+yasash\s+kerakmi\b/, "kanalga intro yasash kerakmi"],
    [/\bintro\s+qancha\b/, "intro qancha bo'lishi kerak"],
    [/\bintro\s+kerakmi\b/, "intro kerakmi videoga"],
  ],
  cook_temp_q: [
    [/\bnecha\s+gradusda\s+pishir\w*/, "duxovkada necha gradusda pishiraman tovuqni"],
    [/\bnecha\s+gradusda\s+pishiriladi\b/, "necha gradusda pishiriladi non"],
    [/\bduxovka\s+haroratini\b/, "duxovka haroratini ayt pitsaga"],
  ],
  food_storage_q: [
    [/\bqancha\s+muzlatish\s+mumkin\b/, "go'shtni qancha muzlatish mumkin"],
    [/\bochilgan\s+sut\s+necha\b/, "ochilgan sut necha kun turadi"],
    [/\bqanday\s+saqlash\s+kerak\s+qurt\b/, "guruchni qanday saqlash kerak qurt tushmasin"],
    [/\bsabzavotni\s+(?:\S+\s+){0,2}muzlatib\b/, "sabzavotni qanday muzlatib qo'yaman qishga"],
    [/\btuxumning\s+yangiligini\b/, "tuxumning yangiligini qanday tekshiraman"],
  ],
  kitchen_clean_q: [
    [/\bmuzlatkichda\s+qanday\s+hid\b/, "muzlatkichda qanday hid ketadi"],
    [/\bmuzlatkich\s+hidi\w*/, "muzlatkich hidini ketkazish"],
    [/\bidishlarni\s+qanday\s+yuv\w*/, "idishlarni qanday yuvaman dog' qolmasin"],
  ],
  cook_how_q: [
    [/\bpichoqni\s+qanday\s+charxla\w*/, "pichoqni qanday charxlayman uyda"],
    [/\bqovurishda\s+nega\s+yopishadi\b/, "kartoshkani qovurishda nega yopishadi"],
    [/\byog'ni\s+necha\s+marta\b/, "yog'ni necha marta ishlatish mumkin qovurishga"],
    [/\bqancha\s+tuz\s+solinadi\b/, "qancha tuz solinadi bir kilo go'shtga"],
    [/\bsterilizatsiya\w*/, "qaynatmasdan sterilizatsiya qilsa bo'ladimi bankani"],
    [/\bmikroto'lqin\w*\s+nimani\s+isitib\b/, "mikroto'lqinovkada nimani isitib bo'lmaydi"],
    [/\bqaysi\s+idish\s+(?:\S+\s+){0,2}zarar\b/, "qaysi idish sog'liqqa zarar emas"],
  ],
  school_routine: [
    [/\bkundalik\s+rejim\s+tuz\w*/, "bolamga kundalik rejim tuzib ber"],
    [/\bbolaga\s+rejim\s+tuz\w*/, "bolaga rejim tuzib ber"],
    [/\bkun\s+tartibini\s+tuz\w*\s+bola\w*/, "kun tartibini tuz bolamga"],
  ],
  tutor_q: [
    [/\bdarsga\s+berish\s+kerakmi\b/, "qo'shimcha darsga berish kerakmi repetitor"],
    [/\brepetitorni\s+qanday\b/, "repetitorni qanday tanlayman"],
    [/\bqo'shimcha\s+darsga\s+ber\w*/, "qo'shimcha darsga beraymi bolamni"],
  ],
  exam_kid_q: [
    [/\bimtihonga\s+bolamni\b/, "imtihonga bolamni qanday tayyorlayman"],
    [/\bbolani\s+imtihonga\b/, "bolani imtihonga tayyorlash yo'li"],
    [/\btestga\s+bolamni\b/, "testga bolamni tayyorla"],
  ],
  school_pick_q: [
    [/\bmaktab\s+tanlashda\b/, "maktab tanlashda nimaga qarash kerak"],
    [/\bqaysi\s+maktab\s+yaxshi\b/, "qaysi maktab yaxshi bolamga"],
    [/\bxususiy\s+maktab\s+arziydimi\b/, "xususiy maktab arziydimi"],
  ],
  kundalik_check: [
    [/\bkundalik\s+uz\w*/, "bolaning baholarini qanday kuzataman kundalik uz"],
    [/\bbolaning\s+baholarini\b/, "bolaning baholarini ko'r"],
    [/\bbaholarini\s+kuzat\w*/, "baholarini kuzatib bor"],
  ],
  kid_motivate_q: [
    [/\bo'qishga\s+qiziqtirish\w*/, "o'qishga qiziqtirish yo'llarini ayt"],
    [/\btelefondan\s+boshini\s+ko'tarma\w*/, "bolam telefondan boshini ko'tarmayapti darsga"],
    [/\bkitob\s+o'qishga\s+o'rgat\w*/, "kitob o'qishga o'rgatish yo'llari"],
    [/\bbirinchi\s+sinfga\s+(?:\S+\s+){0,2}tayyorla\w*/, "birinchi sinfga qanday tayyorlaymiz"],
  ],
  hotel_book: [
    [/\bmehmonxona\s+bron\s+qil\w*/, "mehmonxona bron qilib ber samarqandda"],
    [/\bmehmonxona\s+band\s+qil\w*/, "mehmonxona band qilib ber"],
    [/\bbron\s+qilib\s+qo'y\s+mehmonxona\w*/, "bron qilib qo'y mehmonxonani"],
  ],
  hotel_q: [
    [/\bbooking\s+ishlaydimi\b/, "booking ishlaydimi o'zbekistonda"],
    [/\berta\s+kirish\s+mumkinmi\b/, "erta kirish mumkinmi mehmonxonaga"],
    [/\bmehmonxonaga\s+nima\s+olib\b/, "mehmonxonaga nima olib borish kerak hujjatdan"],
    [/\bbron\s+qilishda\s+qaysi\s+karta\w*/, "bron qilishda qaysi karta ishlaydi"],
    [/\boxirgi\s+daqiqada\s+bron\w*/, "oxirgi daqiqada bron qilsam arzon bo'ladimi"],
    [/\bhostel\s+bilan\s+mehmonxona\w*/, "hostel bilan mehmonxona farqi qancha narxda"],
  ],
  hotel_pick_q: [
    [/\bqaysi\s+mehmonxona\s+yaxshi\b/, "qaysi mehmonxona yaxshi oilaga bolali"],
    [/\btog'da\s+dam\s+olish\s+joyi\w*/, "tog'da dam olish joyini top chimyonda"],
    [/\boilaviy\s+mehmonxona\w*/, "oilaviy mehmonxona top"],
  ],
  hotel_check_q: [
    [/\bnonushta\s+narxga\s+kiradimi\b/, "nonushta narxga kiradimi tekshir"],
    [/\bdepozit\s+so'rayaptimi\b/, "mehmonxona depozit so'rayaptimi tekshir"],
    [/\bbron\s+shartini\s+tekshir\w*/, "bron shartini tekshirib ber"],
  ],
  outage_q: [
    [/\bsvet\s+o'chdi\s+qachon\b/, "svet o'chdi qachon yonadi bilib ber"],
    [/\bsuv\s+o'chirilishi\w*/, "suv o'chirilishi rejalashtirilganmi bugun"],
    [/\bisitish\s+qachon\s+yoqiladi\b/, "isitish qachon yoqiladi uylarda"],
  ],
  utility_complaint: [
    [/\belektrga\s+shikoyat\w*/, "elektrga shikoyat qayerga qilinadi"],
    [/\bkommunalga\s+shikoyat\w*/, "kommunalga shikoyat qayerga yoziladi"],
    [/\bsvetchilarga\s+shikoyat\w*/, "svetchilarga shikoyat qilmoqchiman"],
  ],
  utility_rule_q: [
    [/\bchiqindi\s+(?:uchun\s+)?to'lov\w*/, "chiqindi uchun to'lov majburiymi"],
    [/\bhisoblagich\s+almashtirish\s+kim\w*/, "hisoblagich almashtirish kimning hisobidan"],
    [/\bkommunal\s+qoida\w*/, "kommunal qoidasini ayt"],
  ],
  power_quality_q: [
    [/\bsvet\s+tez-?tez\s+o'ch\w*/, "svet tez-tez o'chyapti kuchlanish past"],
    [/\bkuchlanish\s+past\b/, "kuchlanish past nima qilay"],
    [/\bsvet\s+kuchsiz\s+kel\w*/, "svet kuchsiz kelyapti"],
  ],
  energy_save_q: [
    [/\belektr\s+tejash\w*/, "elektr tejash yo'llarini ayt"],
    [/\bsvet\s+pulini\s+teja\w*/, "svet pulini tejash yo'li"],
    [/\bgaz\s+tejash\w*/, "gaz tejash yo'llarini ayt"],
  ],
  gas_safety_q: [
    [/\bgaz\s+bosimi\s+tushganda\b/, "qishda gaz bosimi tushganda nima qilish kerak"],
    [/\bgaz\s+past\s+bo'lsa\s+nima\b/, "gaz past bo'lsa nima qilish kerak"],
    [/\bgaz\s+kelmayapti\s+nima\b/, "gaz kelmayapti nima qilay"],
  ],
  ios_update_q: [
    [/\bios\s+yangilash\s+kerakmi\b/, "ios yangilash kerakmi telefonga"],
    [/\byangilansam\s+(?:\S+\s+){0,2}sekinlash\w*/, "yangilansam telefon sekinlashadimi"],
    [/\bios\s+yangilansa\s+nima\b/, "ios yangilansa nima o'zgaradi"],
  ],
  iphone_slow_q: [
    [/\btelefon\s+sekinlashdi\b/, "telefon sekinlashdi tezlashtirsa bo'ladimi"],
    [/\biphone\s+sekin\s+ishla\w*/, "iphone sekin ishlayapti"],
    [/\btelefonni\s+tezlashtirish\w*/, "telefonni tezlashtirish yo'li bormi"],
  ],
  screen_protect_q: [
    [/\bekran\s+himoyasi\s+kerakmi\b/, "ekran himoyasi kerakmi qaysi yaxshi"],
    [/\bhimoya\s+oynasi\w*/, "qaysi himoya oynasi yaxshi"],
    [/\bchexol\s+kerakmi\b/, "chexol kerakmi telefonga"],
  ],
  iphone_repair_q: [
    [/\bekrani\s+singan\s+almashtirish\w*/, "iphone ekrani singan almashtirish qancha"],
    [/\biphone\s+ta'miri\w*/, "iphone ta'miri qancha turadi"],
    [/\bbatareya\s+almashtirish\s+qancha\b/, "batareya almashtirish qancha iphone"],
  ],
  siri_uz_q: [
    [/\bsiri\s+o'zbekcha\b/, "siri o'zbekcha tushunadimi"],
    [/\bsiri\s+qaysi\s+tillarda\b/, "siri qaysi tillarda ishlaydi"],
    [/\bsiri\s+uzbek\w*/, "siri uzbek tilini biladimi"],
  ],
  iphone_how_q: [
    [/\bjoylashuvni\s+qanday\s+o'chir\w*/, "iphone da joylashuvni qanday o'chiraman ilovaga"],
    [/\bbolalar\s+rejimini\s+(?:\S+\s+){0,2}yoq\w*/, "bolalar rejimini qanday yoqaman iphoneda"],
    [/\bhamyonga\s+kartani\b/, "iphone hamyonga kartani qanday qo'shaman"],
    [/\brasmlarni\s+macga\s+(?:\S+\s+){0,2}o'tkaz\w*/, "telefondagi rasmlarni macga qanday o'tkazaman simsiz"],
    [/\bdual\s+sim\w*/, "dual sim ishlaydimi iphoneda"],
    [/\bnusxasini\s+qanday\s+ajrat\w*/, "iphone nusxasini qanday ajrataman asl nusxadan"],
  ],
  consumer_q: [
    [/\bbuzuq\s+chiqdi\s+qaytarish\w*/, "mahsulot buzuq chiqdi qaytarish huquqim bormi"],
    [/\biste'molchi\s+huquq\w*/, "iste'molchi huquqlari qayerda himoya qilinadi"],
    [/\bchek\s+yo'q\s+bo'lsa\b/, "chek yo'q bo'lsa qaytara olamanmi"],
    [/\bsifatsiz\s+xizmat\w*/, "sifatsiz xizmat uchun pul qaytariladimi"],
    [/\byubormadi\s+pulni\s+oldi\b/, "internet magazin yubormadi pulni oldi"],
    [/\bta'mirdan\s+keyin\s+yana\s+buzildi\b/, "telefon ta'mirdan keyin yana buzildi huquqim nima"],
    [/\balmashtirib\s+berishga\s+majburmi\b/, "almashtirib berishga majburmi do'kon"],
    [/\bkiyimni\s+qaytarsam\b/, "onlayn olgan kiyimni qaytarsam bo'ladimi"],
    [/\bekspertizaga\s+qanday\b/, "mahsulotni ekspertizaga qanday beraman"],
    [/\bsud\s+bilan\s+qo'rqit\w*/, "sud bilan qo'rqityapti do'kon haqlimimi"],
    [/\baldamchi\s+reklama\w*/, "aldamchi reklama uchun kimga shikoyat qilaman"],
  ],
  fraud_report: [
    [/\bfiribgarga\s+tushdim\b/, "olx da firibgarga tushdim qayerga murojaat"],
    [/\bfiribgarlikka\s+uchradim\b/, "firibgarlikka uchradim nima qilay"],
    [/\baldashdi\s+pulimni\s+ol\w*/, "aldashdi pulimni olishdi qayerga aytaman"],
  ],
  service_complaint: [
    [/\bhaydovchisidan\s+shikoyat\w*/, "taksi haydovchisidan shikoyat qilmoqchiman"],
    [/\btaksidan\s+shikoyat\w*/, "taksidan shikoyat qilmoqchiman"],
    [/\byetkazib\s+beruvchidan\s+shikoyat\w*/, "yetkazib beruvchidan shikoyat qilaman"],
  ],
  // ---- 18-to'lqin iboralari ----
  baby_milestone_q: [
    [/\bnecha\s+oyda\s+emaklaydi\b/, "bola necha oyda emaklaydi"],
    [/\bnecha\s+oyda\s+yura\s+boshlaydi\b/, "bola necha oyda yura boshlaydi"],
    [/\bchaqaloq\s+rivoji\w*/, "chaqaloq rivoji qanday boradi oylar bo'yicha"],
  ],
  baby_feed_q: [
    [/\bqo'shimcha\s+ovqatni\s+qachon\b/, "chaqaloqqa qo'shimcha ovqatni qachon boshlaymiz"],
    [/\bemizikli\s+ona\s+nima\b/, "emizikli ona nima yemasligi kerak"],
    [/\bsun'iy\s+aralashma\w*/, "sun'iy aralashmani qanday tanlaymiz"],
    [/\bona\s+suti\s+kamay\w*/, "ona suti kamayib qolyapti nima qilay"],
  ],
  baby_fever_q: [
    [/\bisitmasi\s+necha\s+bo'lsa\b/, "bola isitmasi necha bo'lsa shifokorga boramiz"],
    [/\bchaqaloq\s+isitma\w*/, "chaqaloq isitmasi chiqdi nima qilay"],
    [/\bbola\s+isitmasini\s+qachon\b/, "bola isitmasini qachon tushirish kerak"],
  ],
  baby_sleep_q: [
    [/\bchaqaloq\s+uyqusi\s+qancha\b/, "chaqaloq uyqusi qancha bo'lishi kerak"],
    [/\buxlatish\s+usullari\w*/, "bolani uxlatish usullarini ayt"],
    [/\bchaqaloqni\s+qanday\s+uxlat\w*/, "chaqaloqni qanday uxlataman tez"],
  ],
  baby_care_q: [
    [/\bchaqaloqni\s+qanday\s+cho'miltir\w*/, "chaqaloqni qanday cho'miltiramiz"],
    [/\bqaysi\s+pamers\b/, "bolaga qaysi pamers yaxshi"],
    [/\bbola\s+vaznini\s+qanday\b/, "bola vaznini qanday kuzataman normalmi"],
    [/\btagliklar\w*\s+qaysi\b/, "tagliklardan qaysi biri yaxshi"],
  ],
  doctor_home_q: [
    [/\bshifokorini\s+uyga\s+chaqir\w*/, "bolalar shifokorini uyga chaqirsa bo'ladimi"],
    [/\bshifokorni\s+uyga\s+chaqir\w*/, "shifokorni uyga chaqirish qancha turadi"],
    [/\buyga\s+pediatr\w*/, "uyga pediatr keladimi"],
  ],
  baby_schedule: [
    [/\bchaqaloq\s+ovqatlanish\s+jadval\w*/, "chaqaloq ovqatlanish jadvalini tuzib ber"],
    [/\bchaqaloq\s+kun\s+tartibini\b/, "chaqaloq kun tartibini tuzib ber"],
    [/\bemizish\s+jadval\w*/, "emizish jadvalini yozib ber"],
  ],
  flight_deal_q: [
    [/\barzon\s+aviabilet\s+qachon\b/, "arzon aviabilet qachon olinadi"],
    [/\baviabiletni\s+qachon\s+olsam\s+arzon\b/, "aviabiletni qachon olsam arzon bo'ladi"],
    [/\bbilet\s+narxi\s+qachon\s+tushadi\b/, "samolyot bilet narxi qachon tushadi"],
  ],
  travel_q: [
    [/\bsug'urtasi\s+kerakmi\s+safar\w*/, "chet el sug'urtasi kerakmi safarga"],
    [/\bbola\s+bilan\s+chiqishga\s+nima\b/, "chet elga bola bilan chiqishga nima kerak"],
    [/\bmashinada\s+o'tsa\s+bo'ladimi\b/, "qozog'istonga mashinada o'tsa bo'ladimi"],
    [/\bishlashga\s+qanday\s+boriladi\b/, "xorijda ishlashga qanday boriladi rasmiy"],
  ],
  first_flight_q: [
    [/\bbirinchi\s+marta\s+chiqyapman\b/, "samolyotga birinchi marta chiqyapman nima qilaman"],
    [/\baeroportga\s+necha\s+soat\b/, "aeroportga necha soat oldin borish kerak"],
    [/\bsamolyotda\s+(?:\S+\s+){0,2}nima\s+qilinadi\b/, "samolyotda birinchi marta nima qilinadi"],
  ],
  visa_howto_q: [
    [/\bshengen\s+vizasini\b/, "shengen vizasini olish qiyinmi"],
    [/\bvizaga\s+rad\s+javobi\b/, "vizaga rad javobi kelsa nima qilaman"],
    [/\bviza\s+rad\s+etilsa\b/, "viza rad etilsa qayta topshirsa bo'ladimi"],
  ],
  ticket_refund_q: [
    [/\baviabilet\s+qaytariladimi\b/, "aviabilet qaytariladimi kasallanib qoldim"],
    [/\bbiletni\s+qaytarsam\s+pul\w*/, "biletni qaytarsam pulim qaytadimi"],
    [/\baviabiletni\s+bekor\s+qil\w*/, "aviabiletni bekor qilsam jarima bormi"],
  ],
  card_blocked: [
    [/\bkartam\s+bloklandi\b/, "kartam bloklandi nima qilay"],
    [/\bkarta\s+bloklan\w*/, "karta bloklanib qoldi ochish kerak"],
    [/\bkartam\s+ishlamayapti\s+blok\w*/, "kartam ishlamayapti blokka tushganmi"],
  ],
  wrong_transfer_q: [
    [/\bnoto'?g'ri\s+kartaga\s+o'tkazib\b/, "pulni noto'g'ri kartaga o'tkazib yubordim qaytarib bo'ladimi"],
    [/\badashib\s+pul\s+o'tkaz\w*/, "adashib pul o'tkazib yubordim"],
    [/\bboshqa\s+kartaga\s+adashib\b/, "boshqa kartaga adashib tashlab yubordim pulni"],
  ],
  loan_q: [
    [/\bkredit\s+olish\s+uchun\s+nima\b/, "kredit olish uchun nima kerak"],
    [/\bkreditni\s+muddatidan\s+oldin\b/, "kreditni muddatidan oldin yopsa bo'ladimi"],
    [/\bipoteka\s+shartlari\w*/, "ipoteka shartlarini bilib ber"],
    [/\bkredit\s+tarixini\b/, "kredit tarixini qayerdan ko'raman"],
    [/\bkreditim\s+bor\s+yana\b/, "kreditim bor yana kredit beriladimi"],
  ],
  deposit_q: [
    [/\bomonatga\s+qo'ysam\s+qancha\b/, "omonatga qo'ysam qancha foyda bo'ladi"],
    [/\bomonat\s+bilan\s+jamg'arma\b/, "muddatli omonat bilan jamg'arma farqi nima"],
    [/\bomonat\s+foydasini\s+hisobla\w*/, "omonat foydasini hisoblab ber"],
  ],
  card_service_q: [
    [/\bchet\s+el\s+kartasini\b/, "chet el kartasini qanday ochaman"],
    [/\bonlayn\s+karta\s+och\w*/, "onlayn karta ochsa bo'ladimi uydan"],
    [/\bbolaga\s+karta\s+och\w*/, "bolaga karta ochib bersa bo'ladimi"],
    [/\bo'tkazmalar?\s+limiti\b/, "pul o'tkazmalar limiti qancha"],
  ],
  atm_swallow_q: [
    [/\bbankomat\s+pulni\s+yutib\b/, "bankomat pulni yutib yubordi"],
    [/\bbankomat\s+kartani\s+yutib\b/, "bankomat kartani yutib yubordi nima qilay"],
    [/\bbankomat\s+pul\s+bermadi\b/, "bankomat pul bermadi lekin hisobdan yechildi"],
  ],
  card_fraud_q: [
    [/\bpul\s+yechib\s+olishdi\s+men\s+emas\b/, "kartadan pul yechib olishdi men emas"],
    [/\bkartamdan\s+pul\s+yo'qol\w*/, "kartamdan pul yo'qoldi men ishlatmadim"],
    [/\bkartamni\s+o'g'irlash\w*/, "kartamni o'g'irlashdi pul yechishyapti"],
  ],
  bank_fee_q: [
    [/\bqaysi\s+bankda\s+komissiya\b/, "qaysi bankda komissiya kam"],
    [/\bkursini\s+qaysi\s+bank\b/, "valyuta kursini qaysi bank yaxshi beradi"],
    [/\bqaysi\s+bank\s+kursi\s+yaxshi\b/, "qaysi bank kursi yaxshi dollar uchun"],
  ],
  nfc_pay_q: [
    [/\btelefon\s+orqali\s+to'lov\b/, "telefon orqali to'lov qanday ulanadi"],
    [/\btelefon\s+bilan\s+to'lash\w*/, "telefon bilan to'lashni qanday yoqaman"],
    [/\bnfc\s+to'lov\w*/, "nfc to'lovni qanday sozlayman"],
  ],
  bank_app_q: [
    [/\bbank\s+ilovasiga\s+kirolma\w*/, "bank ilovasiga kirolmayapman parol xato deyapti"],
    [/\bbank\s+ilovasi\s+ochilmayapti\b/, "bank ilovasi ochilmayapti nima qilay"],
    [/\bbank\s+parolini\s+unutdim\b/, "bank parolini unutdim qanday tiklayman"],
  ],
  fishing_prep_q: [
    [/\bbaliq\s+oviga\s+qanday\s+tayyorgarlik\b/, "baliq oviga qanday tayyorgarlik kerak"],
    [/\bbaliqni\s+qanday\s+tozalab\b/, "baliqni qanday tozalab saqlayman"],
    [/\bbaliqni\s+qanday\s+tashiyman\b/, "ovlangan baliqni qanday tashiyman buzilmasin"],
    [/\bovga\s+nima\s+olib\s+bor\w*/, "baliq ovga nima olib boraman"],
  ],
  fishing_where_q: [
    [/\bqayerda\s+baliq\s+ovlash\b/, "qayerda baliq ovlash mumkin toshkent yaqinida"],
    [/\bbaliq\s+ovlaydigan\s+joy\w*/, "baliq ovlaydigan joy top yaqin"],
    [/\bpullik\s+hovuz\w*/, "pullik hovuz qayerda bor baliq uchun"],
  ],
  fishing_season_q: [
    [/\bov\w*\s+mavsumi\s+qachon\b/, "baliq ovi mavsumi qachon ochiladi"],
    [/\bovlash\s+taqiqlangan\s+vaqt\w*/, "baliq ovlash taqiqlangan vaqt qachon"],
    [/\btungi\s+baliq\s+ovi\b/, "tungi baliq ovi mumkinmi"],
    [/\bqishda\s+baliq\s+tutiladimi\b/, "qishda baliq tutiladimi"],
  ],
  bait_q: [
    [/\bqanday\s+xo'rak\s+yaxshi\b/, "qanday xo'rak yaxshi sazan uchun"],
    [/\bxo'rak\s+nima\s+ishlataman\b/, "xo'rak nima ishlataman baliqqa"],
    [/\bbaliqqa\s+nima\s+xo'rak\b/, "baliqqa nima xo'rak qo'yiladi"],
  ],
  fishing_gear_q: [
    [/\bspinning\s+bilan\s+oddiy\b/, "spinning bilan oddiy qarmoq farqi nima"],
    [/\bexolot\s+arziydimi\b/, "baliq exolot arziydimi"],
    [/\becholot\s+arziydimi\b/, "baliq echolot arziydimi"],
  ],
  aquarium_q: [
    [/\bakvarium\s+baliqlari\s+uchun\s+nima\b/, "akvarium baliqlari uchun nima kerak"],
    [/\bakvarium\s+suvini\s+qachon\b/, "akvarium suvini qachon almashtiraman"],
    [/\bnecha\s+marta\s+ovqat\s+beriladi\b/, "akvarium baliqlariga necha marta ovqat beriladi"],
    [/\bakvarium\s+filtri\w*/, "akvarium filtri qanday tanlanadi"],
    [/\bakvarium\s+baliqlari\s+kasal\b/, "akvarium baliqlari kasal bo'lsa nima qilay"],
    [/\bqaysi\s+baliq\s+akvariumga\b/, "qaysi baliq akvariumga oson boshlovchiga"],
  ],
  fish_biz_q: [
    [/\bbaliq\s+ko'paytirish\s+biznesi\b/, "baliq ko'paytirish biznesi foydalimi"],
    [/\bbaliqchilik\s+biznes\w*/, "baliqchilik biznesini qanday boshlayman"],
    [/\bbaliq\s+boqish\s+foydalimi\b/, "hovuzda baliq boqish foydalimi"],
  ],
  book_pick_q: [
    [/\bqanday\s+kitob\s+o'qisam\b/, "qanday kitob o'qisam o'zimni rivojlantiraman"],
    [/\bbiznes\s+haqida\s+qaysi\s+kitob\b/, "biznes haqida qaysi kitob yaxshi"],
    [/\bdetektiv\s+janrda\b/, "detektiv janrda nima o'qisam bo'ladi"],
    [/\bertak\s+kitob\s+tanla\w*/, "bolalarga ertak kitob tanlab ber yoshiga qarab"],
  ],
  book_trend_q: [
    [/\bqaysi\s+kitoblar\s+mashhur\b/, "bu yil qaysi kitoblar mashhur bo'ldi"],
    [/\beng\s+ko'p\s+o'qilgan\s+kitob\w*/, "eng ko'p o'qilgan kitoblar qaysi"],
    [/\bmashhur\s+kitoblar\s+ro'yxati\w*/, "mashhur kitoblar ro'yxatini ayt"],
  ],
  ebook_q: [
    [/\belektron\s+kitob\s+qayerdan\b/, "elektron kitob qayerdan yuklab olaman"],
    [/\bkitobni\s+qayerdan\s+yuklab\b/, "kitobni qayerdan yuklab olsam bo'ladi"],
    [/\bkitob\s+ilovasi\s+qaysi\b/, "kitob ilovasi qaysi yaxshi o'qish uchun"],
  ],
  read_habit_q: [
    [/\bo'qishni\s+odat\s+qilish\b/, "kitob o'qishni odat qilish yo'lini ayt"],
    [/\btez\s+o'qish\s+usuli\b/, "kitobni tez o'qish usuli bormi"],
    [/\baudiokitob\s+eshitish\b/, "audiokitob eshitish foydalimi o'qishga teng keladimi"],
    [/\boxirigacha\s+o'qiyolma\w*/, "kitobni tashlab qo'yaman oxirigacha o'qiyolmayman"],
    [/\bqog'oz\s+kitob\s+yaxshimi\b/, "qog'oz kitob yaxshimi elektronmi"],
  ],
  bookstore_near: [
    [/\bkitob\s+do'koni\s+qayerda\b/, "kitob do'koni qayerda yaqin atrofda"],
    [/\byaqin\s+kitob\s+do'kon\w*/, "yaqin kitob do'konini top"],
    [/\bkitob\s+do'konini\s+och\w*/, "kitob do'konini ochib ber xaritada"],
  ],
  reading_diary: [
    [/\bkitobxonlik\s+kunlig\w*/, "kitobxonlik kunligini tuzib ber"],
    [/\bo'qigan\s+kitoblar\w*\s+ro'yxat\w*/, "o'qigan kitoblarim ro'yxatini yurit"],
    [/\bkitob\s+kundalig\w*/, "kitob kundaligini boshlab ber"],
  ],
  library_q: [
    [/\bkutubxonaga\s+a'zo\b/, "kutubxonaga a'zo bo'lish mumkinmi hozir ham"],
    [/\bkutubxona\s+qanday\s+ishlaydi\b/, "kutubxona qanday ishlaydi a'zolik"],
    [/\bkutubxonadan\s+kitob\s+ol\w*/, "kutubxonadan kitob olish tartibi qanday"],
  ],
  memorize_q: [
    [/\bshe'r\s+yod\s+olish\w*/, "she'r yod olishni osonlashtirish yo'li"],
    [/\byod\s+olishni\s+oson\w*/, "matnni yod olishni osonlashtirish usuli"],
    [/\btez\s+yodlash\s+usuli\w*/, "tez yodlash usulini ayt"],
  ],
  lang_plan: [
    [/\bkunlik\s+ingliz\s+tili\s+rejasini\b/, "menga kunlik ingliz tili rejasini tuzib ber"],
    [/\btil\s+o'rganish\s+rejasini\b/, "til o'rganish rejasini tuzib ber"],
    [/\bingliz\s+tili\s+jadvalini\b/, "ingliz tili jadvalini tuz menga"],
  ],
  lang_method_q: [
    [/\bqancha\s+vaqt\s+shug'ullansam\b/, "kuniga qancha vaqt shug'ullansam yetadi til uchun"],
    [/\bso'zlarini\s+qanday\s+yodlayman\b/, "ingliz so'zlarini qanday yodlayman esdan chiqmasin"],
    [/\btalaffuzni\s+qanday\b/, "talaffuzni qanday yaxshilayman"],
    [/\bingliz\s+tilida\s+o'ylash\w*/, "ingliz tilida o'ylashni qanday o'rganaman"],
    [/\bilova\s+bilan\s+o'rgansa\b/, "ingliz tilini ilova bilan o'rgansa bo'ladimi"],
  ],
  ielts_q: [
    [/\bielts\s+balini\b/, "ielts balini qanday oshiraman"],
    [/\bielts\s+ga\s+qanday\s+tayyorlan\w*/, "ielts ga qanday tayyorlanaman"],
    [/\bielts\s+uchun\s+nima\b/, "ielts uchun nima o'qishim kerak"],
  ],
  eng_level_q: [
    [/\btili\s+darajamni\s+qanday\b/, "ingliz tili darajamni qanday bilaman"],
    [/\bdarajamni\s+qanday\s+aniqlayman\b/, "til darajamni qanday aniqlayman"],
    [/\bqaysi\s+darajadaman\b/, "ingliz tilida qaysi darajadaman bilmayman"],
  ],
  speaking_partner_q: [
    [/\bspeaking\s+partner\w*/, "speaking partner qayerdan topaman"],
    [/\bgaplashish\s+sherig\w*/, "gaplashish sherigini qayerdan topaman ingliz"],
    [/\bkim\s+bilan\s+ingliz\w*\s+gaplash\w*/, "kim bilan inglizcha gaplashib mashq qilaman"],
  ],
  other_lang_q: [
    [/\bkoreys\s+tilini\b/, "koreys tilini o'rganish qiyinmi"],
    [/\barab\s+tilini\s+qayerda\b/, "arab tilini qayerda o'rganaman o'qish uchun"],
    [/\bnemis\s+tili\s+kerakmi\b/, "nemis tili kerakmi ishga germaniyaga"],
  ],
  home_lock_q: [
    [/\bqanday\s+qulf\s+yaxshi\b/, "uyga qanday qulf yaxshi"],
    [/\beshigini\s+temirga\b/, "kirish eshigini temirga almashtirish qancha"],
    [/\bderazaga\s+panjara\b/, "derazaga panjara o'rnatish shartmi birinchi qavatda"],
  ],
  home_cam_q: [
    [/\beshik\s+ko'zi\s+kamerali\b/, "eshik ko'zi kamerali arziydimi"],
    [/\bkamera\s+yozuvlari\s+qancha\b/, "kamera yozuvlari qancha saqlanadi"],
    [/\bxavfsizligini\s+telefondan\b/, "uy xavfsizligini telefondan kuzatish mumkinmi"],
  ],
  fire_safety_q: [
    [/\bo't\s+o'chirgich\s+kerakmi\b/, "uyda o't o'chirgich kerakmi qaysi turi"],
    [/\btutun\s+datchigi\w*/, "tutun datchigi qayerga qo'yiladi"],
    [/\bsimlar\s+eskirgan\b/, "elektr simlar eskirgan yong'in xavfi bormi"],
  ],
  gas_sensor_q: [
    [/\bgaz\s+sensori\b/, "gaz sensori qayerga o'rnatiladi"],
    [/\bgaz\s+datchig\w*/, "gaz datchigi kerakmi uyga"],
    [/\bgaz\s+signalizator\w*/, "gaz signalizatori qanday ishlaydi"],
  ],
  home_away_q: [
    [/\bketganda\s+uyni\s+qanday\s+himoya\b/, "uzoq safarga ketganda uyni qanday himoya qilaman"],
    [/\bsafarda\s+uyni\b/, "safarda uyni qanday qoldiraman xavfsiz"],
    [/\buyni\s+tashlab\s+ketsam\b/, "uyni tashlab ketsam nimalarga e'tibor beraman"],
  ],
  burglar_q: [
    [/\bo'g'ri\s+kirsa\s+nima\b/, "o'g'ri kirsa nima qilish kerak uyda bo'lsam"],
    [/\buyga\s+o'g'ri\s+tush\w*/, "uyga o'g'ri tushsa nima qilaman"],
    [/\bo'g'ri\s+kirayotganini\s+sez\w*/, "o'g'ri kirayotganini sezsam nima qilay"],
  ],
  domofon_q: [
    [/\bdomofon\s+ishlamayapti\b/, "domofon ishlamayapti kim tuzatadi"],
    [/\bdomofon\s+buzildi\b/, "domofon buzildi kimga aytaman"],
    [/\bdomofon\s+ochilmayapti\b/, "domofon ochilmayapti nima qilay"],
  ],
  safe_q: [
    [/\bseyf\s+kerakmi\b/, "seyf kerakmi uyga qanaqasini olay"],
    [/\bseyf\s+tanlash\w*/, "seyf tanlashga yordam ber"],
    [/\bqanday\s+seyf\s+ol\w*/, "qanday seyf olay hujjatlar uchun"],
  ],
  kids_alone_q: [
    [/\byolg'iz\s+qolganda\s+qanday\s+qoida\b/, "bolalar uyda yolg'iz qolganda qanday qoida kerak"],
    [/\bbola\s+uyda\s+yolg'iz\b/, "bola uyda yolg'iz qolsa nimani o'rgatay"],
    [/\bbolani\s+yolg'iz\s+qoldirsa\b/, "bolani yolg'iz qoldirsa bo'ladimi uyda"],
  ],
  home_insurance_q: [
    [/\bkvartirani\s+sug'urta\b/, "kvartirani sug'urta qilsa bo'ladimi o'g'irlikdan"],
    [/\buyni\s+sug'urta\s+qil\w*/, "uyni sug'urta qilish qancha turadi"],
    [/\buy\s+sug'urtasi\w*/, "uy sug'urtasi nimalarni qoplaydi"],
  ],
  neighbor_watch_q: [
    [/\bqo'shnilar\s+bilan\s+qo'riqlash\b/, "qo'shnilar bilan qo'riqlash kelishsa bo'ladimi"],
    [/\bmahalla\s+posboni\b/, "mahalla posboni bilan qanday bog'lanaman"],
    [/\bqo'shnichilik\s+nazorati\w*/, "qo'shnichilik nazorati qanday tashkil qilinadi"],
  ],
  hair_loss_q: [
    [/\bsoch\s+to'kilishiga\b/, "soch to'kilishiga nima yordam beradi"],
    [/\bkal\s+bo'lib\b/, "kal bo'lib boryapman nima qilay"],
    [/\bsoch\s+uchun\s+vitamin\b/, "soch uchun vitamin kerakmi"],
    [/\bsoch\s+ekish\s+qancha\b/, "soch ekish qancha turadi toshkentda"],
  ],
  shampoo_q: [
    [/\bqaysi\s+shampun\s+yaxshi\b/, "qaysi shampun yaxshi quruq sochga"],
    [/\bshampun\s+tanla\w*/, "shampun tanlashga yordam ber"],
    [/\bsochimga\s+qanday\s+shampun\b/, "sochimga qanday shampun mos"],
  ],
  barber_near: [
    [/\bsartaroshxona\s+qayerda\b/, "sartaroshxona qayerda yaxshi atrofda"],
    [/\byaqin\s+sartarosh\w*/, "yaqin sartaroshxonani top"],
    [/\bsartaroshxonani\s+och\w*/, "sartaroshxonani ochib ber xaritada"],
  ],
  beard_care_q: [
    [/\bsoqolni\s+qanday\s+parvarish\b/, "soqolni qanday parvarish qilaman"],
    [/\bsoqol\s+parvarishi\w*/, "soqol parvarishi nimadan iborat"],
    [/\bsoqolim\s+o'smayapti\b/, "soqolim o'smayapti nima qilay"],
  ],
  dandruff_q: [
    [/\bqazg'?og'?iga\s+nima\b/, "soch qazg'og'iga nima qilay"],
    [/\bqazg'?oq\w*\s+qanday\s+yo'qot\w*/, "qazg'oqni qanday yo'qotaman"],
    [/\bboshim\s+qichi\w*\s+qazg'?oq\w*/, "boshim qichiyapti qazg'oq bor"],
  ],
  hair_care_q: [
    [/\bsoch\s+necha\s+kunda\s+yuviladi\b/, "soch necha kunda yuviladi normada"],
    [/\bsoch\s+bo'yash\s+zararlimi\b/, "soch bo'yash zararlimi tez-tez"],
    [/\bsoch\s+oqarishini\b/, "soch oqarishini sekinlashtirsa bo'ladimi"],
    [/\bbola\s+sochini\s+birinchi\b/, "bola sochini birinchi marta qachon oldiramiz"],
    [/\bsochni\s+uyda\s+o'zim\b/, "sochni uyda o'zim olsam bo'ladimi mashinka bilan"],
  ],
  hair_style_q: [
    [/\bsoch\s+turmagi\s+qanaqa\s+moda\b/, "erkaklar soch turmagi qanaqa moda hozir"],
    [/\bqanday\s+turmak\s+moda\w*/, "qanday turmak modada hozir"],
    [/\bsoch\s+turmagini\s+tanla\w*/, "soch turmagini tanlashga yordam ber"],
  ],
  skin_care_q: [
    [/\byuz\s+terisi\s+quruq\b/, "yuz terisi quruq nima surtay"],
    [/\blab\s+yorilishiga\b/, "lab yorilishiga uy vositasi bormi"],
    [/\bqo'l\s+terisi\s+qishda\b/, "qo'l terisi qishda yorilyapti"],
  ],
  teeth_whiten_q: [
    [/\btish\s+oqartirish\b/, "tish oqartirish xavfsizmi"],
    [/\btishni\s+oqartirsa\b/, "tishni oqartirsa zarari bormi"],
    [/\btishimni\s+oqartirmoqchiman\b/, "tishimni oqartirmoqchiman qayerda qilinadi"],
  ],
  guest_table_q: [
    [/\bqanday\s+dasturxon\s+tuzayman\b/, "mehmonlarga qanday dasturxon tuzayman"],
    [/\bdasturxonga\s+nima\s+qo'yiladi\b/, "dasturxonga nima qo'yiladi birinchi bo'lib"],
    [/\bissiq\s+ovqatdan\s+oldin\s+nima\b/, "mehmonga issiq ovqatdan oldin nima beriladi"],
  ],
  osh_calc_q: [
    [/\bkishiga\s+osh\s+damlashga\s+qancha\b/, "10 kishiga osh damlashga qancha guruch kerak"],
    [/\bkatta\s+qozonda\s+osh\b/, "katta qozonda osh damlashni ayt"],
    [/\boshga\s+qancha\s+guruch\b/, "oshga qancha guruch solinadi necha kishiga"],
  ],
  guest_list: [
    [/\bmehmon\s+kutishga\s+ro'yxat\b/, "mehmon kutishga ro'yxat tuzib ber"],
    [/\bmehmonga\s+xarid\s+ro'yxat\w*/, "mehmonga xarid ro'yxatini yoz"],
    [/\bmehmondorchilik\s+ro'yxat\w*/, "mehmondorchilik ro'yxatini tuzib ber"],
  ],
  quick_guest_q: [
    [/\bto'satdan\s+mehmon\s+keldi\b/, "to'satdan mehmon keldi tez nima qilsam bo'ladi"],
    [/\bqanday\s+salat\s+qilsam\s+bo'ladi\s+tez\b/, "mehmonga qanday salat qilsam bo'ladi tez"],
    [/\bmehmon\s+kelyapti\s+tez\b/, "mehmon kelyapti tez nima tayyorlay"],
  ],
  guest_custom_q: [
    [/\bqudalarni\s+kutib\s+olish\b/, "qudalarni kutib olish tartibi qanday"],
    [/\bketayotganda\s+nima\s+beriladi\b/, "mehmon ketayotganda nima beriladi odatda"],
    [/\bnecha\s+soat\s+o'tirsa\s+odob\b/, "mehmonlar necha soat o'tirsa odob buziladi deyishadi"],
  ],
  decor_q: [
    [/\bxonasini\s+qanday\s+bezayman\b/, "mehmonxona xonasini qanday bezayman uydagi"],
    [/\bstol\s+bezashni\b/, "stol bezashni qanday qilaman bayramona"],
    [/\bdasturxonni\s+chiroyli\s+beza\w*/, "dasturxonni chiroyli bezash yo'lini ayt"],
  ],
  tea_brew_q: [
    [/\bchoy\s+damlashning\s+to'g'ri\b/, "choy damlashning to'g'ri usuli qanday"],
    [/\bchoy\s+qanday\s+damlanadi\b/, "choy qanday damlanadi to'g'ri"],
    [/\bko'k\s+choy\s+damlash\w*/, "ko'k choy damlash usulini ayt"],
  ],
  guest_menu: [
    [/\btaomnoma\s+tuzib\s+ber\b/, "mehmonlarga taomnoma tuzib ber uch xil ovqat"],
    [/\btaomnomasini\s+yozib\s+ber\b/, "dasturxon taomnomasini yozib ber chiroyli"],
    [/\bmehmonga\s+menyu\s+tuz\w*/, "mehmonga menyu tuzib ber"],
  ],
  feast_q: [
    [/\biftorlikka\s+necha\s+xil\b/, "iftorlikka necha xil taom qilinadi"],
    [/\bhashar\s+oshiga\b/, "hashar oshiga nima tayyorlanadi"],
    [/\biftorlikka\s+nima\s+tayyorla\w*/, "iftorlikka nima tayyorlanadi odatda"],
  ],
  sewing_machine_q: [
    [/\btikuv\s+mashinasini\s+qanday\s+tanla\w*/, "tikuv mashinasini qanday tanlayman uyga"],
    [/\bqaysi\s+igna\s+kerak\s+jinsiga\b/, "tikuv mashinasiga qaysi igna kerak jinsiga"],
    [/\btikuv\s+mashinasi\s+ol\w*/, "tikuv mashinasi olmoqchiman qaysi yaxshi"],
  ],
  sewing_learn_q: [
    [/\btikishni\s+noldan\b/, "tikishni noldan o'rganish qiyinmi"],
    [/\bqo'lda\s+tikish\s+bilan\s+mashina\b/, "qo'lda tikish bilan mashina farqi katta"],
    [/\bchok\s+turlarini\b/, "chok turlarini o'rgatib qo'y asosiylarini"],
  ],
  sew_fix_q: [
    [/\bshim\s+pochasini\b/, "shim pochasini qanday kaltalayman o'zim"],
    [/\btugma\s+qanday\s+qadaladi\b/, "tugma qanday qadaladi mustahkam"],
    [/\bmolniyani\s+qanday\s+almashtir\w*/, "molniyani qanday almashtiraman kurtkada"],
    [/\bipni\s+ignaga\b/, "ipni ignaga oson o'tkazish yo'li"],
  ],
  machine_trouble_q: [
    [/\bmashinasi\s+ip\s+uzyapti\b/, "tikuv mashinasi ip uzyapti nima qilay"],
    [/\btikuv\s+mashinasi\s+chok\s+tashla\w*/, "tikuv mashinasi chok tashlayapti"],
    [/\bmashina\s+ipni\s+uzib\b/, "mashina ipni uzib tashlayapti nega"],
  ],
  sewing_find_q: [
    [/\bmato\s+qayerdan\s+olinadi\b/, "mato qayerdan olinadi arzon"],
    [/\btikuvchilik\s+kursi\s+qayerda\b/, "tikuvchilik kursi qayerda bor"],
    [/\barzon\s+mato\s+top\w*/, "arzon mato topib ber qayerdan olsam"],
  ],
  fabric_calc_q: [
    [/\bbichish\s+uchun\s+qancha\s+mato\b/, "ko'ylak bichish uchun qancha mato kerak"],
    [/\btiksam\s+qancha\s+mato\b/, "bolaga ko'ylak tiksam qancha mato ketadi"],
    [/\bparda\s+tikish\s+uchun\s+o'lcham\w*/, "parda tikish uchun o'lchamni qanday olaman"],
  ],
  sew_income_q: [
    [/\bbuyurtmaga\s+tikib\b/, "buyurtmaga tikib pul topish mumkinmi uyda"],
    [/\btikib\s+pul\s+top\w*/, "uyda tikib pul topsa bo'ladimi"],
    [/\btikuvchilikdan\s+daromad\w*/, "tikuvchilikdan daromad qilish mumkinmi"],
  ],
  craft_q: [
    [/\bkashta\s+tikishni\b/, "kashta tikishni o'rganmoqchiman nimadan boshlayman"],
    [/\bto'qish\s+uchun\s+qanday\s+ip\b/, "to'qish uchun qanday ip olinadi boshlovchiga"],
    [/\bsharf\s+to'qishni\b/, "sharf to'qishni o'rgat oson usulda"],
  ],
  upcycle_q: [
    [/\beski\s+jinsini\s+nima\b/, "eski jinsini nima qilsa bo'ladi qayta tikib"],
    [/\beski\s+kiyimdan\s+nima\b/, "eski kiyimdan nima tikish mumkin"],
    [/\bqayta\s+tikib\s+ishlat\w*/, "eski narsani qayta tikib ishlatsa bo'ladimi"],
  ],
  sleep_hours_q: [
    [/\bnecha\s+soat\s+uxlash\s+kerak\b/, "necha soat uxlash kerak kattalarga"],
    [/\bbolani\s+nechada\s+uxlatish\b/, "bolani nechada uxlatish kerak kechqurun"],
    [/\buyqu\s+me'yori\w*/, "uyqu me'yori qancha kattalarga"],
  ],
  wake_early_q: [
    [/\berta\s+turishga\s+qanday\b/, "erta turishga qanday o'rganaman"],
    [/\berta\s+turolmayapman\b/, "erta turolmayapman nima qilay"],
    [/\bertalab\s+turishni\s+o'rgan\w*/, "ertalab turishni o'rganish yo'li bormi"],
  ],
  nap_q: [
    [/\bkunduzi\s+uxlash\s+foydalimi\b/, "kunduzi uxlash foydalimi"],
    [/\btushgacha\s+uxlayman\b/, "dam olish kuni tushgacha uxlayman zararlimi"],
    [/\bkunduzgi\s+uyqu\w*/, "kunduzgi uyqu qancha bo'lishi kerak"],
  ],
  screen_sleep_q: [
    [/\buyqudan\s+oldin\s+telefon\b/, "uyqudan oldin telefon ko'rish zararlimi"],
    [/\byotishdan\s+oldin\s+telefon\w*/, "yotishdan oldin telefon ko'rsam bo'ladimi"],
    [/\btelefon\s+uyquga\s+ta'sir\w*/, "telefon uyquga ta'sir qiladimi"],
  ],
  wake_tired_q: [
    [/\btush\s+ko'p\s+ko'raman\b/, "tush ko'p ko'raman charchab uyg'onaman"],
    [/\buyg'onganda\s+boshim\b/, "uyg'onganda boshim og'riyapti nimadan"],
    [/\bcharchab\s+uyg'onaman\b/, "uxlasam ham charchab uyg'onaman"],
  ],
  night_wake_q: [
    [/\btez-?tez\s+uyg'onib\b/, "kechasi tez-tez uyg'onib ketaman"],
    [/\bkechasi\s+uyg'onib\s+ket\w*/, "kechasi uyg'onib ketsam qaytib uxlolmayman"],
    [/\byarim\s+kechada\s+uyg'on\w*/, "yarim kechada uyg'onib ketaman nega"],
  ],
  caffeine_q: [
    [/\bqahva\s+uyquga\s+qancha\b/, "qahva uyquga qancha ta'sir qiladi"],
    [/\buyqusizlikka\s+choy\b/, "uyqusizlikka choy yoki damlama bormi"],
    [/\bkofe\s+ichsam\s+uxlolma\w*/, "kofe ichsam uxlolmayman nima qilay"],
  ],
  sleep_stress_q: [
    [/\bstressi\s+uyqumni\b/, "ish stressi uyqumni buzyapti"],
    [/\bstressdan\s+uxlolma\w*/, "stressdan uxlolmayapman"],
    [/\bo'ylayverib\s+uxlolma\w*/, "o'ylayverib uxlolmayman kechasi"],
  ],
  sleep_position_q: [
    [/\bqaysi\s+tomonda\s+uxlagan\b/, "qaysi tomonda uxlagan yaxshi sog'liqqa"],
    [/\byostiq\s+qanday\s+bo'lishi\b/, "yostiq qanday bo'lishi kerak bo'yin og'rimasin"],
    [/\bqanday\s+holatda\s+uxlagan\b/, "qanday holatda uxlagan ma'qul"],
  ],
  sleep_track_q: [
    [/\buyqu\s+sifatini\s+qanday\b/, "uyqu sifatini qanday o'lchayman"],
    [/\buyqu\s+sifatini\s+kuzat\w*/, "uyqu sifatini kuzatsa bo'ladimi"],
    [/\buyqumni\s+o'lcha\w*/, "uyqumni o'lchaydigan narsa bormi"],
  ],
  // ---- 19-to'lqin iboralari ----
  rent_find_q: [
    [/\bijaraga\s+kvartira\s+qanday\s+top\w*/, "ijaraga kvartira qanday topaman aldanmasdan"],
    [/\bijaraga\s+olishda\s+qanday\s+savollar\b/, "ijaraga olishda qanday savollar beriladi"],
    [/\bijara\s+uy\s+top\w*/, "ijara uy topishga yordam ber"],
  ],
  rent_contract_q: [
    [/\bijara\s+shartnomasi\s+qanday\b/, "ijara shartnomasi qanday tuziladi"],
    [/\bshartnomasiz\s+ijarada\b/, "shartnomasiz ijarada yashash xavflimi"],
    [/\bijaraga\s+bergan\s+uyim\s+uchun\s+soliq\w*/, "ijaraga bergan uyim uchun soliq to'laymanmi"],
  ],
  rent_dispute_q: [
    [/\bijara\s+haqini\s+oshirsa\b/, "ijara haqini oshirsa nima qilaman"],
    [/\bdepozitni\s+qaytarib\s+bermayapti\b/, "depozitni qaytarib bermayapti uy egasi"],
    [/\buy\s+egasi\s+xabarsiz\b/, "uy egasi xabarsiz kirishga haqlimi"],
    [/\bijarachi\s+to'lamay\b/, "ijarachi to'lamay qochib ketdi nima qilaman"],
  ],
  tenant_pick_q: [
    [/\bkvartirant\s+yollashda\b/, "kvartirant yollashda nimaga qarash kerak"],
    [/\bkvartirant\s+tanlash\w*/, "kvartirant tanlashda nimaga e'tibor beriladi"],
    [/\bijarachini\s+qanday\s+tanla\w*/, "ijarachini qanday tanlayman ishonchli"],
  ],
  moving_list: [
    [/\bko'chishga\s+qanday\s+tayyorlan\w*\s+ro'yxat\b/, "ko'chishga qanday tayyorlanaman ro'yxat tuz"],
    [/\bko'chish\s+ro'yxatini\b/, "ko'chish ro'yxatini tuzib ber"],
    [/\bko'chish\s+rejasini\b/, "ko'chish rejasini yozib ber"],
  ],
  moving_q: [
    [/\bjihozlarni\s+qanday\s+o'rayman\b/, "ko'chishda jihozlarni qanday o'rayman sinmasin"],
    [/\byangi\s+uyga\s+ko'chganda\s+birinchi\b/, "yangi uyga ko'chganda birinchi nima qilinadi"],
    [/\bko'chishda\s+nimadan\s+boshla\w*/, "ko'chishda nimadan boshlayman"],
  ],
  mover_find: [
    [/\byuk\s+tashish\s+mashinasini\b/, "yuk tashish mashinasini qayerdan topaman"],
    [/\byuk\s+mashina\s+top\w*/, "yuk mashina topib ber ko'chishga"],
    [/\bgruzovoy\s+top\w*/, "gruzovoy topish kerak ko'chamiz"],
  ],
  muscle_sore_q: [
    [/\bmushak\s+og'riyapti\s+normalmi\b/, "mashqdan keyin mushak og'riyapti normalmi"],
    [/\bmashqdan\s+keyin\s+og'riq\w*/, "mashqdan keyin og'riq bo'lishi kerakmi"],
    [/\bmushaklarim\s+og'riyapti\s+zal\w*/, "mushaklarim og'riyapti zaldan keyin"],
  ],
  workout_freq_q: [
    [/\bnecha\s+marta\s+shug'ullanish\b/, "haftada necha marta shug'ullanish kerak"],
    [/\bertalab\s+mashq\s+qilgan\s+yaxshimi\b/, "ertalab mashq qilgan yaxshimi kechqurunmi"],
    [/\bqachon\s+mashq\s+qilgan\s+ma'qul\b/, "qachon mashq qilgan ma'qul kuniga"],
  ],
  protein_q: [
    [/\boqsil\s+kokteyli\s+kerakmi\b/, "oqsil kokteyli kerakmi oddiy mashqqa"],
    [/\bprotein\s+ichish\s+kerakmi\b/, "protein ichish kerakmi zalga yozilsam"],
    [/\bprotein\s+kokteyl\w*/, "protein kokteyl foydasi bormi"],
  ],
  pullup_q: [
    [/\bturnikda\s+tortilishni\b/, "turnikda tortilishni o'rganmoqchiman"],
    [/\botjimaniya\s+sonini\b/, "otjimaniya sonini qanday oshiraman"],
    [/\btortilishni\s+qanday\s+o'rgan\w*/, "tortilishni qanday o'rganaman noldan"],
  ],
  gym_plan: [
    [/\bmashq\s+rejasini\s+tuzib\b/, "mashq rejasini tuzib ber boshlovchiga"],
    [/\bmashq\s+jadvalini\s+tuz\w*/, "mashq jadvalini tuzib ber haftalik"],
    [/\bsport\s+rejasini\s+yoz\w*/, "sport rejasini yozib ber menga"],
  ],
  cardio_q: [
    [/\bozish\s+uchun\s+yugurish\s+yaxshimi\b/, "ozish uchun yugurish yaxshimi yurish"],
    [/\bsuzish\s+qaysi\s+mushak\w*/, "suzish qaysi mushaklarga foydali"],
    [/\byugurish\s+bilan\s+yurish\s+farqi\w*/, "yugurish bilan yurish farqi kattami ozishda"],
  ],
  trainer_q: [
    [/\bmurabbiy\s+kerakmi\b/, "zalda murabbiy kerakmi o'zim qilsam bo'ladimi"],
    [/\btrener\s+kerakmi\b/, "trener kerakmi boshlovchiga"],
    [/\btrenersiz\s+shug'ullan\w*/, "trenersiz shug'ullansam bo'ladimi"],
  ],
  back_pain_ex_q: [
    [/\bbel\s+og'rig'iga\s+qanday\s+mashq\w*/, "bel og'rig'iga qanday mashqlar mumkin"],
    [/\bbelim\s+og'riganda\s+mashq\w*/, "belim og'riganda mashq qilsam bo'ladimi"],
    [/\bbel\s+uchun\s+mashq\w*/, "bel uchun mashqlar ayt"],
  ],
  preworkout_food_q: [
    [/\bmashqdan\s+oldin\s+nima\s+ye\w*/, "mashqdan oldin nima yeyiladi"],
    [/\bzaldan\s+oldin\s+ovqatlan\w*/, "zaldan oldin ovqatlansam bo'ladimi"],
    [/\bmashqdan\s+necha\s+soat\s+oldin\s+ovqat\w*/, "mashqdan necha soat oldin ovqatlanish kerak"],
  ],
  picnic_list: [
    [/\bsayrga\s+nima\s+olib\s+boramiz\s+ro'yxat\b/, "tog'ga sayrga nima olib boramiz ro'yxat qil"],
    [/\bpiknik\s+ro'yxatini\b/, "piknik ro'yxatini tuzib ber"],
    [/\bpiknikka\s+nima\s+olib\b/, "piknikka nima olib boramiz yozib ber"],
  ],
  shashlik_q: [
    [/\bqanday\s+marinad\b/, "shashlik uchun go'shtni qanday marinad qilaman"],
    [/\bshashlik\s+necha\s+daqiqa\b/, "shashlik necha daqiqa pishadi"],
    [/\bkabob\s+turlari\b/, "kabob turlari qanaqa bo'ladi"],
    [/\bko'mir\s+qanday\s+yoqiladi\b/, "ko'mir qanday yoqiladi tez"],
  ],
  picnic_spot_q: [
    [/\bpiknikka\s+qulay\s+joy\b/, "piknikka qulay joy top shahar yaqinida"],
    [/\bpiknik\s+joyi\w*\s+top\w*/, "piknik joyini topib ber"],
    [/\bdam\s+olishga\s+joy\s+top\w*\s+tabiat\w*/, "dam olishga joy top tabiatda"],
  ],
  camping_q: [
    [/\bchodirda\s+tunash\b/, "chodirda tunash uchun nima kerak"],
    [/\bchodir\s+bilan\s+bor\w*/, "chodir bilan borsak nima olamiz"],
    [/\bkemping\w*\s+nima\s+kerak\b/, "kempingga nima kerak bo'ladi"],
  ],
  hike_cloth_q: [
    [/\btog'ga\s+chiqishda\s+qanday\s+kiyin\w*/, "tog'ga chiqishda qanday kiyinish kerak"],
    [/\btog'ga\s+nima\s+kiyib\b/, "tog'ga nima kiyib boramiz"],
    [/\bsayrga\s+qanday\s+kiyin\w*/, "sayrga qanday kiyinamiz tog'da sovuqmi"],
  ],
  nature_safety_q: [
    [/\bilondan\s+qanday\s+saqlan\w*/, "ilondan qanday saqlanamiz tabiatda"],
    [/\btog'da\s+adashib\s+qolsak\b/, "tog'da adashib qolsak nima qilamiz"],
    [/\btabiatda\s+olov\s+yoqish\b/, "tabiatda olov yoqish mumkinmi qoidasi qanday"],
  ],
  picnic_kids_q: [
    [/\bpiknikda\s+nima\s+o'ynaymiz\b/, "bolalar bilan piknikda nima o'ynaymiz"],
    [/\bsayrda\s+bolalar\s+bilan\s+nima\b/, "sayrda bolalar bilan nima o'ynasa bo'ladi"],
    [/\btabiatda\s+bolalar\s+o'yin\w*/, "tabiatda bolalar o'yinlari qanaqa"],
  ],
  picnic_trash_q: [
    [/\baxlatni\s+nima\s+qilamiz\b/, "piknikdan keyin axlatni nima qilamiz"],
    [/\bchiqindini\s+qayerga\s+tashla\w*\s+tabiat\w*/, "chiqindini qayerga tashlaymiz tabiatda"],
    [/\bpiknikdan\s+keyin\s+tozala\w*/, "piknikdan keyin tozalash qanday bo'ladi"],
  ],
  thermos_q: [
    [/\btermosga\s+nima\b/, "termosga nima quyib olamiz sovuq kunda"],
    [/\btermosga\s+sho'rva\b/, "termosga sho'rva quysa bo'ladimi"],
    [/\btermosda\s+nima\s+olib\b/, "termosda nima olib boramiz"],
  ],
  drive_time_q: [
    [/\bmashinada\s+qancha\s+yuriladi\b/, "mashinada qancha yuriladi chimyongacha"],
    [/\bqancha\s+vaqtda\s+yetib\s+boramiz\b/, "qancha vaqtda yetib boramiz mashinada"],
    [/\byo'l\s+qancha\s+vaqt\s+oladi\b/, "yo'l qancha vaqt oladi u yerga"],
  ],
  kcal_q: [
    [/\bqancha\s+kaloriya\s+yeyishim\b/, "kuniga qancha kaloriya yeyishim kerak"],
    [/\bkunlik\s+kaloriya\s+normasi\w*/, "kunlik kaloriya normasi qancha"],
    [/\bmenga\s+qancha\s+kaloriya\b/, "menga qancha kaloriya kerak ozish uchun"],
  ],
  diet_myth_q: [
    [/\bkechqurun\s+yemasa\s+ozadimi\b/, "kechqurun yemasa ozadimi odam"],
    [/\bnon\s+yemasa\s+bo'ladimi\b/, "non yemasa bo'ladimi umuman"],
    [/\bmashqsiz\s+faqat\s+ovqat\b/, "mashqsiz faqat ovqat bilan ozsa bo'ladimi"],
    [/\bgazli\s+ichimlik\s+o'rniga\b/, "gazli ichimlik o'rniga nima ichaman"],
  ],
  weight_speed_q: [
    [/\btez\s+ozish\s+zararlimi\b/, "tez ozish zararlimi oyiga necha kilo normal"],
    [/\boyiga\s+necha\s+kilo\s+tashla\w*/, "oyiga necha kilo tashlash mumkin xavfsiz"],
    [/\bqancha\s+tez\s+ozsa\s+bo'ladi\b/, "qancha tez ozsa bo'ladi zararsiz"],
  ],
  hunger_q: [
    [/\boch\s+qolmasdan\s+qanday\s+oza\w*/, "och qolmasdan qanday ozaman"],
    [/\bshirinlikka\s+bo'lgan\s+xohish\w*/, "shirinlikka bo'lgan xohishni qanday yengaman"],
    [/\bshirinlikni\s+qanday\s+tashla\w*/, "shirinlikni qanday tashlayman yegim kelaveradi"],
  ],
  diet_menu: [
    [/\bparhez\s+taomnomasini\b/, "parhez taomnomasini tuzib ber haftalik"],
    [/\bdieta\s+menyusini\b/, "dieta menyusini tuzib ber"],
    [/\bparhez\s+rejasini\s+tuz\w*/, "parhez rejasini tuzib ber menga"],
  ],
  water_q: [
    [/\bsuvni\s+qancha\s+ichish\b/, "suvni qancha ichish kerak kuniga"],
    [/\bkuniga\s+necha\s+litr\s+suv\b/, "kuniga necha litr suv ichiladi"],
    [/\bsuv\s+ichish\s+normasi\w*/, "suv ichish normasi qancha"],
  ],
  plateau_q: [
    [/\bvazn\s+to'xtab\s+qoldi\b/, "vazn to'xtab qoldi tushmayapti nega"],
    [/\bvazn\s+tushmayapti\b/, "vazn tushmayapti parhezdaman"],
    [/\bozish\s+to'xtab\b/, "ozish to'xtab qoldi nima qilay"],
  ],
  diet_work_q: [
    [/\bish\s+joyida\s+parhez\w*/, "ish joyida parhezni qanday saqlayman"],
    [/\bishda\s+parhez\s+qil\w*/, "ishda parhez qilish qiyin nima qilay"],
    [/\bishxonada\s+nima\s+yey\w*\s+parhez\w*/, "ishxonada nima yeyman parhezda"],
  ],
  weight_gain_q: [
    [/\bvazn\s+olmoqchiman\b/, "vazn olmoqchiman ozg'inman qanday to'layman"],
    [/\bsemirmoqchiman\b/, "semirmoqchiman qanday vazn olaman"],
    [/\bvazn\s+qanday\s+olinadi\b/, "vazn qanday olinadi sog'lom yo'l bilan"],
  ],
  fasting_q: [
    [/\bro'za\s+tutib\s+ozish\b/, "ro'za tutib ozish mumkinmi intervalli"],
    [/\bintervalli\s+ochlik\w*/, "intervalli ochlik foydalimi"],
    [/\bochlik\s+oynasi\w*/, "ochlik oynasi bilan ozsa bo'ladimi"],
  ],
  diet_dinner_q: [
    [/\bparhezda\s+nima\s+yesa\s+bo'ladi\b/, "parhezda nima yesa bo'ladi kechki ovqatga"],
    [/\bkechki\s+ovqatga\s+nima\s+yey\w*\s+parhez\w*/, "kechki ovqatga nima yeyman parhezda"],
    [/\bdietada\s+kechqurun\s+nima\b/, "dietada kechqurun nima yeyiladi"],
  ],
  weight_diary: [
    [/\bvaznimni\s+har\s+kuni\s+yozib\b/, "vaznimni har kuni yozib bor kundalik qil"],
    [/\bvazn\s+kundalig\w*/, "vazn kundaligini boshla"],
    [/\bvaznimni\s+yozib\s+bor\w*/, "vaznimni yozib borishni boshlaylik"],
  ],
  kid_weight_q: [
    [/\bbolalarda\s+ortiqcha\s+vazn\b/, "bolalarda ortiqcha vazn nima qilish kerak"],
    [/\bbolam\s+semirib\b/, "bolam semirib ketyapti nima qilay"],
    [/\bbola\s+vazni\s+ortiq\w*/, "bola vazni ortiqcha bo'lsa nima qilinadi"],
  ],
  preg_sign_q: [
    [/\bhomiladorlikning\s+birinchi\s+belgi\w*/, "homiladorlikning birinchi belgilari qanaqa"],
    [/\bhomiladorlik\s+belgilari\w*/, "homiladorlik belgilari qanday bo'ladi"],
    [/\bhomiladorligimni\s+qanday\s+bil\w*/, "homiladorligimni qanday bilaman"],
  ],
  preg_food_q: [
    [/\bhomilador\s+ayol\s+nima\s+yemasligi\b/, "homilador ayol nima yemasligi kerak"],
    [/\bhomiladorlikda\s+qaysi\s+choy\b/, "homiladorlikda qaysi choy mumkin emas"],
    [/\bhomilador\s+nima\s+yemaydi\b/, "homilador nima yemaydi ro'yxatini ayt"],
  ],
  preg_symptom_q: [
    [/\bqusish\s+qachon\s+o'tadi\b/, "homiladorlikda qusish qachon o'tadi"],
    [/\bhomiladorlikda\s+bel\s+og'ri\w*/, "homiladorlikda bel og'riyapti normalmi"],
    [/\btoksikoz\s+qachon\b/, "toksikoz qachon tugaydi"],
  ],
  preg_checkup_q: [
    [/\bqachon\s+shifokorga\s+ro'yxatga\b/, "homilador qachon shifokorga ro'yxatga turadi"],
    [/\buzi\s+qachon\s+qilinadi\b/, "uzi qachon qilinadi homiladorlikda"],
    [/\bfoliy\s+kislota\b/, "foliy kislota qachon ichiladi"],
    [/\bhomiladorlik\s+haftasini\s+qanday\b/, "homiladorlik haftasini qanday hisoblayman"],
  ],
  preg_fly_q: [
    [/\bhomiladorlikda\s+samolyot\w*/, "homiladorlikda samolyotda uchsa bo'ladimi"],
    [/\bhomilador\s+sport\b/, "homilador sport qilsa bo'ladimi"],
    [/\bhomiladorlikda\s+tish\s+davolat\w*/, "homiladorlikda tish davolatsa bo'ladimi"],
  ],
  birth_prep_q: [
    [/\btug'ruqqa\s+qanday\s+tayyorgarlik\b/, "tug'ruqqa qanday tayyorgarlik ko'riladi"],
    [/\btug'ruqqa\s+tayyorlan\w*/, "tug'ruqqa tayyorlanish nimadan boshlanadi"],
    [/\btug'ruq\s+oldidan\s+nima\b/, "tug'ruq oldidan nima qilish kerak"],
  ],
  birth_bag: [
    [/\btug'ruq\s+sumkasiga\b/, "tug'ruq sumkasiga nima solinadi ro'yxat qil"],
    [/\btug'ruqxonaga\s+nima\s+olib\b/, "tug'ruqxonaga nima olib boriladi yozib ber"],
    [/\btug'ruq\s+sumkasi\s+ro'yxat\w*/, "tug'ruq sumkasi ro'yxatini tuz"],
  ],
  decree_q: [
    [/\bdekret\s+qachon\b/, "homilador ishga qachongacha boradi dekret qachon"],
    [/\bdekretga\s+qachon\s+chiqiladi\b/, "dekretga qachon chiqiladi"],
    [/\bdekret\s+puli\w*/, "dekret puli qancha to'lanadi"],
  ],
  maternity_pick_q: [
    [/\bqaysi\s+tug'ruqxona\s+yaxshi\b/, "qaysi tug'ruqxona yaxshi qanday tanlaymiz"],
    [/\btug'ruqxona\s+tanlash\w*/, "tug'ruqxona tanlashda nimaga qaraymiz"],
    [/\btug'ruqxonani\s+qanday\s+tanla\w*/, "tug'ruqxonani qanday tanlaymiz"],
  ],
  preg_cold_q: [
    [/\bhomiladorlikda\s+shamollasam\b/, "homiladorlikda shamollasam nima ichaman"],
    [/\bhomilador\s+shamollasa\b/, "homilador shamollasa nima qiladi"],
    [/\bhomiladorlikda\s+dori\s+ich\w*/, "homiladorlikda dori ichsa bo'ladimi"],
  ],
  baby_shop_q: [
    [/\bchaqaloq\s+kiyimlarini\s+qachon\b/, "chaqaloq kiyimlarini qachon olamiz"],
    [/\bchaqaloq\s+narsalarini\s+qachon\b/, "chaqaloq narsalarini qachon olsa bo'ladi"],
    [/\btug'ilmasidan\s+oldin\s+ol\w*/, "tug'ilmasidan oldin olsa bo'ladimi kiyimlarni"],
  ],
  play_age_q: [
    [/\bikki\s+yashar\s+bola\s+bilan\b/, "ikki yashar bola bilan nima o'ynayman uyda"],
    [/\brivojlantiruvchi\s+o'yinlar\b/, "rivojlantiruvchi o'yinlar ayt besh yoshga"],
    [/\bqanday\s+o'yinchoq\s+olamiz\b/, "bolaga qanday o'yinchoq olamiz yoshiga mos"],
    [/\bkonstruktor\s+yig'ishni\s+yoqtir\w*/, "bola konstruktor yig'ishni yoqtiradi yana nima olsam"],
  ],
  board_game_q: [
    [/\bstol\s+o'yinlari\s+qanaqa\b/, "stol o'yinlari qanaqa bor oilaviy"],
    [/\boilaviy\s+stol\s+o'yin\w*/, "oilaviy stol o'yinlari tavsiya qil"],
    [/\bqanday\s+stol\s+o'yini\b/, "qanday stol o'yini olamiz uyga"],
  ],
  learn_play_q: [
    [/\bharflarni\s+o'yin\s+bilan\b/, "bola harflarni o'yin bilan qanday o'rganadi"],
    [/\bo'yin\s+orqali\s+o'rgat\w*/, "o'yin orqali o'rgatish usullari qanaqa"],
    [/\bharflarni\s+qanday\s+o'rgata\w*/, "harflarni qanday o'rgataman bolaga zerikarli bo'lmasin"],
  ],
  craft_kids_q: [
    [/\bqog'ozdan\s+nima\s+yasasa\b/, "qog'ozdan nima yasasa bo'ladi bola bilan"],
    [/\bplastilindan\s+nima\s+yasa\w*/, "plastilindan nima yasaymiz bola bilan"],
    [/\bqo'g'irchoq\s+teatri\b/, "qo'g'irchoq teatri qanday qilamiz uyda"],
  ],
  travel_kids_q: [
    [/\buzoq\s+yo'lda\s+bolani\b/, "mashinada uzoq yo'lda bolani nima bilan ovuntiramiz"],
    [/\byo'lda\s+bola\s+zerik\w*/, "yo'lda bola zerikmasligi uchun nima qilamiz"],
    [/\bmashinada\s+bolani\s+ovuntir\w*/, "mashinada bolani ovuntirish yo'llari"],
  ],
  active_game_q: [
    [/\bbekinmachoq\w*\s+(?:\S+\s+)?boshqa\b/, "bekinmachoq dan boshqa qanday harakatli o'yin bor"],
    [/\bharakatli\s+o'yinlar\w*/, "harakatli o'yinlar ayt bolalarga"],
    [/\bhovlida\s+qanday\s+o'yin\w*/, "hovlida qanday o'yinlar o'ynasa bo'ladi"],
  ],
  kid_lose_q: [
    [/\byutqazsa\s+yig'laydi\b/, "bola yutqazsa yig'laydi nima qilay"],
    [/\byutqazishni\s+ko'tarolma\w*/, "bolam yutqazishni ko'tarolmaydi"],
    [/\byutqazganda\s+jahli\s+chiq\w*/, "bola yutqazganda jahli chiqadi nima deyman"],
  ],
  kid_draw_q: [
    [/\brasm\s+chizishni\s+yoqtirmaydi\b/, "bola rasm chizishni yoqtirmaydi qiziqtirsa bo'ladimi"],
    [/\brasmga\s+qiziqtir\w*/, "bolani rasmga qiziqtirish mumkinmi"],
    [/\bchizishni\s+xohlamaydi\b/, "bolam chizishni xohlamaydi majburlaymi"],
  ],
  calm_game_q: [
    [/\btinch\s+o'yinga\s+qanday\b/, "kechki o'yinni tinch o'yinga qanday almashtiraman uyqudan oldin"],
    [/\buyqudan\s+oldin\s+qanday\s+o'yin\b/, "uyqudan oldin qanday o'yin o'ynaymiz"],
    [/\bkechqurun\s+tinch\s+o'yin\w*/, "kechqurun tinch o'yinlar qanaqa bo'ladi"],
  ],
  provider_pick_q: [
    [/\bqaysi\s+provayder\s+yaxshi\b/, "qaysi provayder yaxshi bizning hududda"],
    [/\bprovayder\s+tanla\w*/, "provayder tanlashga yordam ber"],
    [/\bqaysi\s+internet\s+yaxshi\s+uyga\b/, "qaysi internet yaxshi uyga ulash uchun"],
  ],
  wifi_leech_q: [
    [/\bqo'shni\s+ulanib\s+olgan\w*/, "wifi ga qo'shni ulanib olganga o'xshaydi"],
    [/\bwifi\w*\s+begona\s+ulan\w*/, "wifiga begona ulanganini qanday bilaman"],
    [/\bkim\s+ulanganini\s+qanday\s+ko'r\w*/, "wifi ga kim ulanganini qanday ko'raman"],
  ],
  tariff_speed_q: [
    [/\btarifni\s+oshirsam\s+tezlik\b/, "tarifni oshirsam tezlik oshadimi"],
    [/\btarif\s+o'zgartirsam\s+tez\w*/, "tarif o'zgartirsam tezroq bo'ladimi"],
    [/\bqimmat\s+tarif\s+tezmi\b/, "qimmat tarif tezmi arzonidan"],
  ],
  wifi_extend_q: [
    [/\bwifi\s+kuchaytirgich\b/, "wifi kuchaytirgich arziydimi uy katta"],
    [/\bikki\s+router\s+ulasa\b/, "ikki router ulasa bo'ladimi bitta uyda"],
    [/\brepiter\s+arziydimi\b/, "repiter arziydimi signal yetmayapti"],
  ],
  wired_vs_wifi_q: [
    [/\bsimli\s+ulanish\s+wifi\b/, "simli ulanish wifi dan tezmi"],
    [/\bkabel\s+bilan\s+tezmi\b/, "kabel bilan tezmi internet"],
    [/\bsim\s+bilan\s+ulasam\s+tez\w*/, "sim bilan ulasam tezroq bo'ladimi"],
  ],
  router_reboot_q: [
    [/\brouterni\s+qayta\s+yoqish\b/, "routerni qayta yoqish muammoni hal qiladimi"],
    [/\brouterni\s+o'chirib\s+yoqsam\b/, "routerni o'chirib yoqsam tuzaladimi"],
    [/\bmodemni\s+qayta\s+yoq\w*/, "modemni qayta yoqish foyda beradimi"],
  ],
  parental_net_q: [
    [/\binternetni\s+cheklash\s+mumkinmi\s+router\w*/, "bolalarga internetni cheklash mumkinmi routerda"],
    [/\bbolaga\s+internetni\s+chekla\w*/, "bolaga internetni cheklash yo'li bormi"],
    [/\bbolalar\s+uchun\s+internet\s+filtr\w*/, "bolalar uchun internet filtri qanday qo'yiladi"],
  ],
  isp_complaint_q: [
    [/\bprovayderga\s+shikoyat\b/, "provayderga shikoyat qayerga qilinadi"],
    [/\binternetchilarga\s+shikoyat\w*/, "internetchilarga shikoyat qilmoqchiman"],
    [/\bprovayderdan\s+shikoyat\w*/, "provayderdan shikoyat qilsam qayerga"],
  ],
  gift_pick_q: [
    [/\bxotinimga\s+nima\s+olsam\b/, "xotinimga nima olsam xafa bo'lmaydi"],
    [/\berkakka\s+qanday\s+sovg'a\b/, "erkakka qanday sovg'a beriladi odatda"],
    [/\bqanday\s+sovg'a\s+tanla\w*/, "qanday sovg'a tanlayman yoqadiganini"],
  ],
  wedding_money_q: [
    [/\bto'yga\s+qancha\s+pul\s+solinadi\b/, "to'yga qancha pul solinadi konvertga"],
    [/\bkonvertga\s+qancha\s+sol\w*/, "konvertga qancha solish kerak to'yda"],
    [/\bto'yana\s+qancha\b/, "to'yana qancha berilади hozir"],
  ],
  gift_wrap_q: [
    [/\bsovg'ani\s+chiroyli\s+o'rash\b/, "sovg'ani chiroyli o'rash usulini ayt"],
    [/\bsovg'a\s+o'rash\w*/, "sovg'a o'rashni o'rgat"],
    [/\bsovg'ani\s+qanday\s+o'ra\w*/, "sovg'ani qanday o'rayman qog'ozga"],
  ],
  housewarming_q: [
    [/\byangi\s+uyga\s+ko'chganlarga\b/, "yangi uyga ko'chganlarga nima olib boriladi"],
    [/\buy\s+to'yiga\s+nima\b/, "uy to'yiga nima olib boramiz"],
    [/\byangi\s+uy\s+sovg'asi\w*/, "yangi uy sovg'asi nima bo'ladi"],
  ],
  gift_budget_q: [
    [/\bbyudjetim\s+kam\s+nima\b/, "sovg'a byudjetim kam nima qilsam esda qoladi"],
    [/\bqo'lda\s+yasalgan\s+sovg'a\b/, "qo'lda yasalgan sovg'a g'oyalari ayt"],
    [/\barzon\s+lekin\s+esda\s+qoladigan\b/, "arzon lekin esda qoladigan sovg'a nima"],
  ],
  gift_team_q: [
    [/\bhamkasblarga\s+bayramga\b/, "hamkasblarga bayramga nima olamiz jamoaga"],
    [/\bjamoaga\s+sovg'a\w*/, "jamoaga sovg'a nima olsa bo'ladi"],
    [/\bhamkasbga\s+nima\s+sovg'a\b/, "hamkasbga nima sovg'a qilamiz"],
  ],
  gift_vs_q: [
    [/\bgul\s+yaxshimi\s+buyummi\b/, "sovg'aga gul yaxshimi buyummi"],
    [/\bgul\s+olib\s+boray\s+yoki\b/, "gul olib boray yoki boshqa narsa"],
    [/\bgulmi\s+sovg'ami\b/, "gulmi sovg'ami nima olib boray"],
  ],
  gift_list: [
    [/\bsovg'a\s+ro'yxatini\b/, "sovg'a ro'yxatini tuzib ber yangi yilga kimga nima"],
    [/\bkimga\s+nima\s+sovg'a\s+ro'yxat\w*/, "kimga nima sovg'a ro'yxatini yoz"],
    [/\bsovg'alar\s+ro'yxati\w*/, "sovg'alar ro'yxatini tuz bayramga"],
  ],
  gift_hide_q: [
    [/\bqayerga\s+yashiraman\b/, "sovg'ani oldindan olib qo'ysam qayerga yashiraman"],
    [/\bsovg'ani\s+yashir\w*/, "sovg'ani yashirish joyi qayer bo'ladi"],
    [/\bbola\s+topmasin\s+qayerga\b/, "bola topmasin qayerga qo'yay sovg'ani"],
  ],
  gift_ask_q: [
    [/\bsovg'a\s+nima\s+olay\s+deb\b/, "ochiqchasiga so'rasa nima deyman sovg'a nima olay deb"],
    [/\bnima\s+olay\s+deb\s+so'rasa\b/, "nima olay deb so'rasa nima javob beraman"],
    [/\bsovg'ani\s+o'zi\s+so'rasa\b/, "sovg'ani o'zi so'rasa aytsam bo'ladimi"],
  ],
  gift_card_text: [
    [/\bqanday\s+so'z\s+yoziladi\s+otkritka\w*/, "sovg'a bilan birga qanday so'z yoziladi otkritkaga"],
    [/\botkritkaga\s+nima\s+yoz\w*/, "otkritkaga nima yozaman tug'ilgan kunga"],
    [/\btabrik\s+so'zini\s+yozib\s+ber\s+sovg'a\w*/, "tabrik so'zini yozib ber sovg'aga qo'shib"],
  ],
  sub_worth_q: [
    [/\bspotify\b/, "spotify o'zbekistonda ishlaydimi"],
    [/\byoutube\s+premium\s+arziydimi\b/, "youtube premium arziydimi nima beradi"],
    [/\btelegram\s+premium\s+nima\b/, "telegram premium nima beradi oddiy odamga"],
    [/\bpremium\s+olsam\s+arziydimi\b/, "premium olsam arziydimi obunaga"],
  ],
  sub_list_q: [
    [/\bqaysi\s+obunalarim\s+bor\w*/, "qaysi obunalarim borligini qanday ko'raman"],
    [/\bobunalarimni\s+qanday\s+ko'r\w*/, "obunalarimni qanday ko'raman telefonda"],
    [/\bnimalarga\s+obuna\s+bo'lganman\b/, "nimalarga obuna bo'lganman bilmayman"],
  ],
  family_sub_q: [
    [/\boilaviy\s+obuna\b/, "oilaviy obuna arzonroq chiqadimi"],
    [/\bakkauntni\s+oila\s+bilan\b/, "bitta akkauntni oila bilan bo'lishsa bo'ladimi"],
    [/\bbitta\s+obunani\s+hammamiz\b/, "bitta obunani hammamiz ishlatsak bo'ladimi"],
  ],
  foreign_pay_q: [
    [/\bchet\s+el\s+obunasiga\b/, "chet el obunasiga qanday to'layman kartam o'tmayapti"],
    [/\bxorij\s+obunasiga\s+to'la\w*/, "xorij obunasiga to'lash yo'li bormi"],
    [/\bobunaga\s+kartam\s+o'tmayapti\b/, "obunaga kartam o'tmayapti nima qilay"],
  ],
  streaming_pick_q: [
    [/\bkino\s+ko'rish\s+uchun\s+qaysi\s+servis\b/, "kino ko'rish uchun qaysi servis yaxshi o'zbekchada"],
    [/\bqaysi\s+kinoteatr\s+ilovasi\b/, "qaysi kinoteatr ilovasi yaxshi onlayn"],
    [/\bkino\s+obunasi\s+qaysi\b/, "kino obunasi qaysi yaxshi"],
  ],
  sub_charge_q: [
    [/\bpulni\s+yechib\s+olibdi\s+men\s+obuna\b/, "ilova pulni yechib olibdi men obuna bo'lmaganman"],
    [/\bbilmagan\s+obunam\s+pul\b/, "bilmagan obunam pul yechyapti"],
    [/\bobuna\s+pulini\s+qaytar\w*/, "obuna pulini qaytarib olsam bo'ladimi"],
  ],
  antivirus_q: [
    [/\bantivirus\s+obunasi\s+kerakmi\b/, "antivirus obunasi kerakmi macga"],
    [/\bmacga\s+antivirus\b/, "macga antivirus o'rnatish kerakmi"],
    [/\bantivirus\s+kerakmi\s+kompyuter\w*/, "antivirus kerakmi kompyuterga"],
  ],
  cloud_photo_q: [
    [/\bbulutga\s+rasm\s+saqlash\b/, "bulutga rasm saqlash qaysi arzon"],
    [/\brasmlarni\s+bulutda\s+saqla\w*/, "rasmlarni bulutda saqlash qancha turadi"],
    [/\boblakoga\s+rasm\s+saqla\w*/, "oblakoga rasm saqlasam qaysi yaxshi"],
  ],
  remit_q: [
    [/\brossiyadan\s+pul\s+qanday\b/, "rossiyadan pul qanday keladi hozir"],
    [/\bpul\s+jo'natish\s+qaysi\s+ilova\b/, "chet elga pul jo'natish qaysi ilova arzon"],
    [/\bchet\s+eldan\s+pul\s+ol\w*/, "chet eldan pul olish yo'llari qanaqa"],
  ],
  swift_q: [
    [/\bswift\s+o'tkazma\b/, "swift o'tkazma qancha vaqtda yetib boradi"],
    [/\bo'tkazma\s+kelmadi\b/, "o'tkazma kelmadi qayerdan tekshiraman"],
    [/\bo'tkazma\s+qancha\s+vaqtda\b/, "o'tkazma qancha vaqtda tushadi hisobga"],
  ],
  declare_q: [
    [/\bdeklaratsiyasiz\s+jo'natish\b/, "qancha pulgacha deklaratsiyasiz jo'natish mumkin"],
    [/\bdeklaratsiyasiz\s+olib\b/, "qancha pul deklaratsiyasiz olib o'tiladi"],
    [/\bvalyuta\s+deklaratsiya\w*/, "valyuta deklaratsiyasi qachon kerak"],
  ],
  cash_card_q: [
    [/\bnaqd\s+dollarni\s+kartaga\b/, "naqd dollarni kartaga solsa bo'ladimi"],
    [/\bdollarni\s+kartaga\s+sol\w*/, "dollarni kartaga solish mumkinmi"],
    [/\bnaqd\s+valyutani\s+kartaga\b/, "naqd valyutani kartaga qanday solaman"],
  ],
  transfer_info_q: [
    [/\bqanday\s+ma'lumot\s+kerak\s+oluvchi\w*/, "o'tkazma uchun qanday ma'lumot kerak oluvchidan"],
    [/\bpul\s+yuborishga\s+nima\s+kerak\b/, "pul yuborishga nima kerak oluvchidan"],
    [/\brekvizit\w*\s+nima\s+kerak\b/, "rekvizitlardan nima kerak o'tkazmaga"],
  ],
  old_bill_q: [
    [/\beski\s+dollar\s+kupyura\w*/, "eski dollar kupyurasini olishadimi almashtirishda"],
    [/\beski\s+dollarni\s+ol\w*/, "eski dollarni olishadimi bankda"],
    [/\byirtiq\s+dollarni\b/, "yirtiq dollarni almashtirsa bo'ladimi"],
  ],
  save_gold_q: [
    [/\boltin\s+olib\s+qo'ygan\s+yaxshimi\b/, "oltin olib qo'ygan yaxshimi dollar saqlagan"],
    [/\boltinmi\s+dollarmi\b/, "oltinmi dollarmi qaysi birida saqlagan ma'qul"],
    [/\bjamg'armani\s+nimada\s+saqla\w*/, "jamg'armani nimada saqlagan yaxshi"],
  ],
  winterize_q: [
    [/\buyni\s+qishga\s+qanday\s+tayyorla\w*/, "uyni qishga qanday tayyorlaymiz"],
    [/\bqishga\s+tayyorgarlik\s+qanday\b/, "qishga tayyorgarlik qanday ko'riladi uyda"],
    [/\buyni\s+qishga\s+tayyorla\w*/, "uyni qishga tayyorlash nimadan boshlanadi"],
  ],
  winter_list: [
    [/\bqishga\s+tayyorgarlik\s+ro'yxatini\b/, "qishga tayyorgarlik ro'yxatini tuzib ber hovli uchun"],
    [/\bqishki\s+ro'yxat\w*\s+tuz\w*/, "qishki ro'yxatni tuzib ber"],
    [/\bqish\s+uchun\s+ro'yxat\w*/, "qish uchun ro'yxat yozib ber"],
  ],
  canning_q: [
    [/\bqanday\s+konserva\s+qilamiz\b/, "qishga qanday konserva qilamiz ro'yxat ayt"],
    [/\bqishga\s+nima\s+tuzla\w*/, "qishga nima tuzlaymiz"],
    [/\bkonserva\s+qanday\s+qilinadi\b/, "konserva qanday qilinadi uyda"],
  ],
  potato_store_q: [
    [/\bkartoshkani\s+qishda\s+qanday\s+saqla\w*/, "kartoshkani qishda qanday saqlaymiz yerto'lada"],
    [/\bkartoshka\s+saqlash\w*/, "kartoshka saqlash qoidasi qanday"],
    [/\bsabzavotni\s+yerto'?lada\b/, "sabzavotni yerto'lada qanday saqlaymiz"],
  ],
  heater_q: [
    [/\bisitgich\s+qaysi\s+turi\b/, "isitgich qaysi turi kam quvvat yeydi"],
    [/\bqaysi\s+isitgich\s+tejamkor\b/, "qaysi isitgich tejamkor uyga"],
    [/\bobogrevatel\s+tanla\w*/, "obogrevatel tanlashga yordam ber"],
  ],
  winter_cloth_find: [
    [/\bqanday\s+saqlagan\s+edik\s+qayerda\b/, "qish kiyimini qanday saqlagan edik qayerda"],
    [/\bqayerga\s+qo'yganimizni\s+top\w*/, "qayerga qo'yganimizni topib ber eslatmadan"],
    [/\bqayerda\s+saqlaganmiz\s+yozilgan\w*/, "qayerda saqlaganmiz yozilganmi eslatmalarda"],
  ],
  stove_q: [
    [/\bpechka\s+qursa\s+bo'ladimi\b/, "pechka qursa bo'ladimi hovlida qanaqasi yaxshi"],
    [/\bhovliga\s+pechka\w*/, "hovliga pechka qanday quriladi"],
    [/\bqanday\s+pechka\s+yaxshi\b/, "qanday pechka yaxshi uyni isitishga"],
  ],
  greenhouse_heat_q: [
    [/\bissiqxonani\s+qanday\s+isit\w*/, "qishda issiqxonani qanday isitamiz"],
    [/\bdekabrda\s+nima\s+ekiladi\b/, "dekabrda nima ekiladi issiqxonada"],
    [/\bqishda\s+issiqxonada\s+nima\b/, "qishda issiqxonada nima yetishtiramiz"],
  ],
  car_salt_q: [
    [/\btuz\s+sepilgan\s+yo'ldan\b/, "tuz sepilgan yo'ldan keyin mashinani yuvish kerakmi"],
    [/\bqishda\s+mashinani\s+yuvish\b/, "qishda mashinani yuvish kerakmi tuzdan"],
    [/\btuz\s+mashinaga\s+zarar\w*/, "yo'ldagi tuz mashinaga zarar qiladimi"],
  ],
  houseplant_winter_q: [
    [/\bo'simliklari\s+qishda\s+qanday\b/, "uy o'simliklari qishda qanday parvarish qilinadi"],
    [/\bgullar\w*\s+qishda\s+qanday\b/, "uy gullarini qishda qanday parvarish qilaman"],
    [/\bqishda\s+gul\s+sug'orish\w*/, "qishda gul sug'orish qanday bo'ladi"],
  ],
  dry_outside_q: [
    [/\bkiyimni\s+ko'chada\s+qurit\w*/, "qishda kiyimni ko'chada quritsa bo'ladimi"],
    [/\bsovuqda\s+kir\s+qurit\w*/, "sovuqda kir quritsa bo'ladimi tashqarida"],
    [/\bkir\s+qishda\s+qayerda\s+quriydi\b/, "kir qishda qayerda quriydi yaxshi"],
  ],
  radiator_air_q: [
    [/\bradiator\s+kam\s+isityapti\b/, "radiator kam isityapti havosini chiqarish kerakmi"],
    [/\bbatareya\s+havosini\s+chiqar\w*/, "batareya havosini chiqarish qanday qilinadi"],
    [/\bbatareya\s+yarmi\s+sovuq\b/, "batareya yarmi sovuq nima qilay"],
  ],
  winter_boot_q: [
    [/\bqishki\s+etik\s+qanday\s+tanlanadi\b/, "qishki etik qanday tanlanadi sovuq o'tmasin"],
    [/\bqishga\s+etik\s+tanla\w*/, "qishga etik tanlashga yordam ber"],
    [/\bissiq\s+etik\s+qanday\b/, "issiq etik qanday bo'ladi sifatlisi"],
  ],
};

// ---------------- Moslash ----------------
const COMPILED = [];
for (const [id, rows] of Object.entries(PHRASES)) {
  if (!INTENTS[id]) throw new Error('intents: noma’lum niyat ' + id);
  rows.forEach(([re, example], i) => COMPILED.push({ id, re: new RegExp(re.source, 'i'), example, n: i }));
}

/** Kamida 500 ta ibora: sinov shuni tekshiradi. */
function phraseCount() { return COMPILED.length; }
function intentCount() { return Object.keys(INTENTS).length; }

// So‘z bilan aytilgan o‘zbekcha son (0–100): “ellik” = 50, “o‘ttiz besh” = 35, “yuz” = 100.
// Egasi raqamni og‘zaki aytadi (“ovozni ellik foizga tushir”, “soat sakkizda”) — ilgari
// extractParams faqat RAQAMNI (\d) o‘qirdi, shuning uchun foiz/soat bo‘sh qolardi.
const UZ_ONES = { bir: 1, ikki: 2, uch: 3, "to'rt": 4, besh: 5, olti: 6, yetti: 7, sakkiz: 8, "to'qqiz": 9 };
const UZ_TENS = { "o'n": 10, yigirma: 20, "o'ttiz": 30, qirq: 40, ellik: 50, oltmish: 60, yetmish: 70, sakson: 80, "to'qson": 90, yuz: 100 };
const UZ_TEN_RE = "(?:o'n|yigirma|o'ttiz|qirq|ellik|oltmish|yetmish|sakson|to'qson|yuz)";
const UZ_ONE_RE = "(?:bir|ikki|uch|to'rt|besh|olti|yetti|sakkiz|to'qqiz)";
// TEN (+ ONE) | TEN | ONE — eng uzun moslik ustun bo‘lishi uchun qo‘shma birinchi.
const UZ_NUM_RE = `(?:${UZ_TEN_RE}\\s+${UZ_ONE_RE}|${UZ_TEN_RE}|${UZ_ONE_RE})`;
/** “o‘ttiz besh” kabi iboradan butun son (yoki null). Qo‘shimcha (-da, -ga) e’tiborsiz. */
function uzSpokenInt(phrase) {
  if (!phrase) return null;
  const words = phrase.trim().toLowerCase().split(/\s+/);
  const base = w => w.replace(/(o'n|yigirma|o'ttiz|qirq|ellik|oltmish|yetmish|sakson|to'qson|yuz|bir|ikki|uch|to'rt|besh|olti|yetti|sakkiz|to'qqiz).*$/, '$1');
  const w0 = base(words[0] || ''), w1 = base(words[1] || '');
  if (UZ_TENS[w0] != null) return UZ_TENS[w0] + (UZ_ONES[w1] || 0);
  if (UZ_ONES[w0] != null) return UZ_ONES[w0];
  return null;
}

/** Gapdan aniq parametrlar: foiz, davomiylik, qo‘shtirnoqdagi matn, email, sayt, fayl nomi. */
function extractParams(text) {
  const s = norm(text);
  const p = {};
  let m = s.match(/(\d{1,3})\s*(?:foiz|%|protsent|ga\b|punkt)/);
  if (m && +m[1] <= 100) p.percent = +m[1];
  else if (/\byarim\w*/.test(s)) p.percent = 50;
  // Raqam topilmasa — so‘z bilan aytilgan foiz: “ellik foizga”, “o‘ttiz besh protsent”.
  if (p.percent == null) {
    const mw = s.match(new RegExp(`\\b(${UZ_NUM_RE})\\w*\\s*(?:foiz|protsent|%)`));
    const n = mw && uzSpokenInt(mw[1]);
    if (n != null && n <= 100) p.percent = n;
  }
  m = s.match(/(\d+(?:[.,]\d+)?)\s*(soniya|sekund|daqiqa|minut|soat|kun)\w*/);
  if (m) {
    const n = parseFloat(m[1].replace(',', '.'));
    const mult = { soniya: 1, sekund: 1, daqiqa: 60, minut: 60, soat: 3600, kun: 86400 }[m[2]];
    p.seconds = Math.round(n * mult);
  }
  m = s.match(/\b(?:soat\s+)?(\d{1,2})[:.](\d{2})\b/) || s.match(/\bsoat\s+(\d{1,2})\b/);
  if (m) p.clock = m[2] ? `${m[1].padStart(2, '0')}:${m[2]}` : `${m[1].padStart(2, '0')}:00`;
  // So‘z bilan aytilgan soat: “soat sakkizda”, “soat o‘n birda”. Raqamli soat topilmaganda.
  if (p.clock == null) {
    const mh = s.match(new RegExp(`\\bsoat\\s+(${UZ_NUM_RE})\\w*`));
    const h = mh && uzSpokenInt(mh[1]);
    if (h != null && h >= 0 && h <= 23) p.clock = `${String(h).padStart(2, '0')}:00`;
  }
  m = s.match(/[\w.+-]+@[\w-]+\.[\w.]+/);
  if (m) p.email = m[0];
  m = s.match(/\bhttps?:\/\/\S+|\b[\w-]+\.(?:com|uz|org|net|io|ru|dev|app|ai)(?:\/\S*)?/);
  if (m) p.url = m[0];
  m = s.match(/\b[\w-]+\.(?:pdf|docx?|xlsx?|pptx?|mp4|mov|png|jpe?g|psd|prproj|aep|zip|txt|md)\b/);
  if (m) p.file = m[0];
  const days = { bugun: 0, ertaga: 1, indinga: 2 };
  m = s.match(/\b(bugun|ertaga|indinga)\b/);
  if (m) p.dayOffset = days[m[1]];
  if (/\b(?:ertalab|tongda)\b/.test(s)) p.part = 'ertalab';
  else if (/\b(?:kechqurun|kechki|kechga)\b/.test(s)) p.part = 'kechqurun';
  return p;
}

/**
 * Gapni niyatlarga ajratadi. Eng uzun mos kelgan ibora ustun; teng bo‘lsa — ko‘proq ibora mos kelgan niyat.
 * @returns {Array<{id, tool, hint, risk, score, hits, via}>} eng ehtimollisi birinchi (ko‘pi bilan top ta)
 */
function detectIntents(text, top = 3) {
  const s = ' ' + norm(text) + ' ';
  const best = new Map();
  for (const c of COMPILED) {
    const m = c.re.exec(s.trim()) || c.re.exec(s);
    if (!m) continue;
    const len = (m[0] || '').trim().length;
    // Qisqa tasodifiy moslik (1–2 harf) hisobga olinmaydi.
    if (len < 2) continue;
    const cur = best.get(c.id) || { id: c.id, score: 0, hits: 0, via: c.example };
    cur.hits++;
    if (len > cur.score) { cur.score = len; cur.via = c.example; }
    best.set(c.id, cur);
  }
  return [...best.values()]
    .sort((a, b) => b.score - a.score || b.hits - a.hits)
    .slice(0, top)
    .map(h => {
      const [tool, hint, risk] = INTENTS[h.id];
      return { id: h.id, tool, hint, risk: risk || '', score: h.score, hits: h.hits, via: h.via };
    });
}

/* UYG'OTUVCHI SO'ZSIZ BUYRUQ (1.27.0 → 1.38.0 qattiqlashtirildi).
   1.27.0 da ≤8 so'zli, niyatga tushgan har gap uyg'otuvchi so'zsiz bajarilardi. Lug'at
   4801 iboraga yetgach bu xavfli bo'ldi: ilova ovoz EGASINI ajratmaydi, ya'ni mehmon,
   televizor yoki radio gapi ichida ibora uchrasa ham ish BAJARILARDI (aniqlik — precision —
   hech qayerda o'lchanmasdi, skaner faqat recall'ni o'lchaydi). Endi ikki qo'shimcha shart:
   - QAMROV: mos kelgan ibora gapning kamida yarmini qoplashi kerak. "Chromeni yopib qo'y"
     o'tadi; "bugun prezident telegram orqali murojaat qildi" (ichida "telegram" bor) o'tmaydi.
   - TAQIQ RO'YXATI: tashqariga ta'sir qiladigan vositalar (xabar/xat yuborish, qo'ng'iroq,
     shell, quvvat, boshqa AI'ga topshiriq) uyg'otuvchi so'zsiz HECH QACHON — ular "tasdiq"
     belgisiz bo'lsa ham. Egasi ularni "Suhbat" deb boshlab aytadi.
   Sinov: test/aniqlik.test.js — buyruq BO'LMAGAN gaplar (suhbat, yangilik, mehmon gapi)
   direct bo'lmasligi; haqiqiy qisqa buyruqlar direct bo'lib qolishi. */
const DIRECT_DENY = new Set([
  'message_send', 'mail_send', 'mail_action', 'make_call', 'run_shell', 'power_action',
  'ai_chat_task', 'system_toggle', 'app_uninstall', 'empty_trash', 'clean_caches',
]);
const DIRECT_COVER = 0.5;

/**
 * Qisqa gap uyg'otuvchi so'zsiz bajarsa bo'ladigan ANIQ buyruqmi?
 * @returns {{direct:boolean, tool?:string, id?:string, cover?:number, why?:string}}
 */
function directCommand(text) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 8) return { direct: false, why: 'uzun yoki bo‘sh' };
  const top = (detectIntents(text) || [])[0];
  if (!top || !top.tool) return { direct: false, why: 'niyat yo‘q' };
  if (top.risk === 'tasdiq') return { direct: false, tool: top.tool, why: 'tasdiq kerak' };
  if (DIRECT_DENY.has(top.tool)) return { direct: false, tool: top.tool, why: 'taqiq ro‘yxatida' };
  const len = norm(text).trim().length;
  const cover = len ? top.score / len : 0;
  if (cover < DIRECT_COVER) return { direct: false, tool: top.tool, cover: Math.round(cover * 100) / 100, why: 'ibora gapning kichik qismi' };
  return { direct: true, tool: top.tool, id: top.id, cover: Math.round(cover * 100) / 100 };
}

/** Ijrochi uchun qisqa satrlar (bo‘sh bo‘lsa — ishora yo‘q). */
function renderIntentLines(text) {
  const list = detectIntents(text, 2);
  if (!list.length) return [];
  const p = extractParams(text);
  const lines = [];
  const top = list[0];
  lines.push(`Niyat (lokal taxmin): ${top.id}${top.tool ? ` → ${top.tool}` : ''} — ${top.hint}`);
  if (list[1] && list[1].score >= top.score - 3) lines.push(`Ikkinchi ehtimol: ${list[1].id} — ${list[1].hint}`);
  const ps = Object.entries(p).map(([k, v]) => `${k}=${v}`);
  if (ps.length) lines.push(`Aniqlangan qiymatlar: ${ps.join(', ')}`);
  if (top.risk === 'tasdiq') lines.push('Ehtiyot: bu amalni qaytarib bo‘lmaydi — nima va kimga/qaysi faylga ekani aniq bo‘lmasa, avval bitta qisqa savol ber.');
  return lines;
}

module.exports = {
  INTENTS, PHRASES, norm, translit, detectIntents, extractParams, renderIntentLines, phraseCount, intentCount,
  directCommand, DIRECT_DENY, DIRECT_COVER,
};
