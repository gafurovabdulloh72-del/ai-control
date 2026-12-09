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

function norm(text) {
  return translit(String(text || '').slice(0, MAX_TEXT).toLowerCase())
    .replace(/[‘’ʻʼ`´′]/g, "'")
    .replace(APOS_SUF, '$1$2')
    .replace(/[“”«»"]/g, ' ')
    .replace(/[,;!]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------------- Niyatlar ----------------
// id: [vosita, maslahat, xavf]   xavf: 'tasdiq' — qaytarib bo‘lmaydigan, avval so‘ra.
const INTENTS = {
  // Tovush
  volume_up: ['set_volume', 'Tovushni OSHIR (system_status bilan hozirgisini bilib, 15–20 punkt qo‘sh).'],
  volume_down: ['set_volume', 'Tovushni KAMAYTIR (hozirgidan 15–20 punkt pasaytir).'],
  volume_mute: ['set_volume', 'Tovushni butunlay o‘chir (mute).'],
  volume_unmute: ['set_volume', 'Tovushni qayta yoq (mute’ni ol, ~40–50%).'],
  volume_max: ['set_volume', 'Tovushni eng yuqoriga (100) qo‘y.'],
  volume_set: ['set_volume', 'Aytilgan foizga aniq o‘rnat (level = shu son).'],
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
  slow_mac: ['system_status', 'Mac sekin: system_status bilan CPU/RAM/issiqlikni tekshir, eng og‘ir dasturni ayt (yopishni so‘ra).'],
  network: ['system_status', 'Internet/Wi-Fi holati — system_status.'],
  big_files: ['search_files', 'Eng katta fayllarni top (kind/size bo‘yicha) va ro‘yxat qil.'],
  empty_trash: ['empty_trash', 'Axlat qutisini bo‘shatish — qaytarib bo‘lmaydi, tasdiq so‘ra.', 'tasdiq'],
  // Ekranni ko‘rish
  screenshot: ['take_screenshot', 'Ekran rasmini ol va saqla.'],
  see_screen: ['see_screen', 'Ekranga qarab nima turganini ayt.'],
  read_screen_text: ['read_text_on_screen', 'Ekrandagi yozuvni o‘qib ber.'],
  screen_record: ['press_keys', 'Ekran videosi: Cmd+Shift+5 → yozishni boshla.'],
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
  keyboard_layout: ['press_keys', 'Klaviatura tilini almashtir (Ctrl+Space yoki Fn).'],
  // Brauzer va veb
  new_tab: ['press_keys', 'Yangi tab: Cmd+T.'],
  // 1.20.0 — ilgari `press_keys` (Cmd+W) edi: u OLDINDAGI varaqni yopadi, egasi esa
  // ko'pincha nomini aytadi (“Instagramdan chiqib ket”). Endi haqiqiy vosita.
  close_tab: ['close_tab', 'Varaqni NOMI bo‘yicha yop: close_tab({match:"instagram"}). '
    + 'Instagram/Reels/YouTube/Facebook/TikTok — Mac’da dastur EMAS, brauzerdagi varaq: “o‘rnatilmagan” dema. '
    + 'Faqat oldindagi varaq yopilsa — press_keys Cmd+W.'],
  reload_page: ['press_keys', 'Sahifani yangila: Cmd+R.'],
  go_back: ['press_keys', 'Orqaga: Cmd+[.'],
  go_forward: ['press_keys', 'Oldinga: Cmd+].'],
  scroll_down: ['scroll', 'Pastga aylantir.'],
  scroll_up: ['scroll', 'Yuqoriga aylantir.'],
  find_in_page: ['press_keys', 'Sahifadan qidir: Cmd+F, so‘ng so‘zni yoz.'],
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
  call_contact: ['open_web', 'Kontaktga qo‘ng‘iroq (FaceTime/Telegram) — kimga ekanini aniqla.', 'tasdiq'],
  contact_find: ['contacts_search', 'Kontaktni top: raqam yoki email.'],
  // Kalendar, eslatma, qayd
  calendar_today: ['calendar_events', 'Kalendar voqealarini ko‘rsat (bugun/ertaga/hafta).'],
  calendar_add: ['calendar_add', 'Kalendarga voqea qo‘sh (sana, vaqt, nom).'],
  reminder_add: ['reminder_add', 'Eslatma qo‘y (nima va qachon).'],
  reminder_list: ['reminders_list', 'Eslatmalar ro‘yxatini ko‘rsat.'],
  note_add: ['note_add', 'Aytilganini Notes’ga yoz.'],
  note_find: ['notes_search', 'Notes’dan qidir.'],
  timer: ['reminder_add', 'Taymer: aytilgan vaqtdan keyin eslat.'],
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
  print_doc: ['press_keys', 'Chop et: Cmd+P.'],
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
  undo_last: ['', 'Oxirgi qilgan ishingni qaytar (teskari amal).'],
  stop_now: ['', 'Hozirgi ishni darhol to‘xtat.'],
  continue_task: ['', 'Oldingi to‘xtagan ishni oxirigacha davom ettir.'],
  repeat_last: ['', 'Oxirgi amalni yana bir marta bajar.'],
  that_thing: ['', 'Og‘zaki ishora (“anaqa/o‘sha/haligi narsani qil”): oldingi suhbatdan nimani nazarda tutganini top va AYNAN o‘shani bajar. Tarixda ish bo‘lmasa — bitta qisqa savol ber.'],
  explain_last: ['', 'Nima qilganingni va natijani qisqa hisobot qil.'],
  confirm_yes: ['', 'Oldingi savolga “ha” — kutilgan ishni bajar.'],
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
  currency: ['web_search', 'Valyuta kursini internetdan top.'],
  small_talk: ['', 'Do‘stona qisqa javob ber, vosita ishlatma.'],
};

// ---------------- Iboralar ----------------
// Har bir yozuv: [regex, misol-gap]. Regex normallashtirilgan (kichik harf, lotin, ' apostrof) matnga qo‘llanadi.
const PHRASES = {
  volume_up: [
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
  ],
  brightness_up: [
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
    [/\b(?:batareya|batareyka|akkumulyator|akb)\w*\s+(?:necha|qancha|holat|qoldi|foiz)/, "batareya necha foiz"],
    [/\bzaryad\w*\s+(?:qancha|necha|qoldi|tugay|holat|bormi|yetadi)/, "zaryad qancha qoldi"],
    [/\bquvvat\w*\s+(?:qancha|necha|qoldi)|\bzaryadim\b/, "quvvat qancha qoldi"],
    [/\bzaryadlanyap\w*|\bzaryadga\s+(?:qo'y|ulang|ulash)|\bzaryadka\b/, "zaryadlanyaptimi"],
    [/\bbattery\b|\bcharge\s+level\b|\bhow\s+much\s+battery/, "battery level"],
    [/\b(?:batareya|zaryad)\w*\s+(?:tez\s+)?(?:tugab|tugay|o'tir|kam)/, "batareya tez tugayapti"],
    [/\bsimsiz\s+ishlay\w*\s+(?:olamiz|olaman)|\bnecha\s+soat\s+yetadi/, "necha soat yetadi zaryad"],
  ],
  disk_space: [
    [/\bdisk\w*\s+(?:da\s+)?(?:joy|to'l|bo'sh|holat|hajm)/, "diskda joy qancha"],
    [/\b(?:joy|xotira\s+joyi)\s+(?:qancha|necha|qoldi|yetarlimi|bormi|qolmadi|yetmay)/, "joy qancha qoldi"],
    [/\bxotira\w*\s+(?:to'l\w*|tugay\w*|yetmay\w*|qolmad\w*)/, "xotira to'lib qoldi"],
    [/\bstorage\b|\bfree\s+space\b|\bdisk\s+space\b/, "storage qancha"],
    [/\bgb\s+(?:joy|bo'sh)|\bgigabayt\w*\s+(?:joy|bo'sh|qoldi)/, "necha gb joy qoldi"],
    [/\bmemory\s+full\b|\bjoy\s+yetmayapti|\bjoy\s+qolmadi/, "joy qolmadi"],
  ],
  slow_mac: [
    [/\b(?:mac|kompyuter|noutbuk|laptop)\w*\s+(?:juda\s+|ancha\s+)?(?:sekin|qotib|qotayap|tormoz|osilib|osildi|donib)/, "mac sekin ishlayapti"],
    [/\bnega\s+(?:sekin|qotyap|tormoz|osil)|\bnima\s+uchun\s+sekin/, "nega sekin ishlayapti"],
    [/\b(?:protsessor|cpu|ram|operativ)\w*\s+(?:yuklan|band|qancha|necha|holat|to'l)/, "protsessor yuklanishi qancha"],
    [/\bqaysi\s+(?:dastur|ilova)\w*\s+(?:sekin|og'ir|ko'p\s+(?:ram|xotira|quvvat)|yeb|band|tormoz)/, "qaysi dastur sekinlashtiryapti"],
    [/\b(?:qizib|isib|issiq)\s+(?:ketdi|ketyapti|bo'ldi|ketgan)|\bkompyuter\w*\s+issiq|\bfan\w*\s+(?:shovqin|ishlay|aylan)/, "kompyuter qizib ketdi"],
    [/\btormozla\w*|\bzavis\w*|\bglitch\w*|\bhang\b|\bfreeze\w*/, "kompyuter zavisla"],
    [/\bsekinlashib\s+ketdi|\bishlamay\s+qoldi\s+(?:kompyuter|mac)|\bkompyuter\w*\s+ishlamayapti/, "kompyuter sekinlashib ketdi"],
    [/\bactivity\s+monitor\b|\bfaoliyat\s+monitor\w*/, "activity monitor ko'rsat"],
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
    [/\b(?:skrinshot|screenshot|skrin\s*shot|skrinshod)\w*\s*(?:ol|qil|tushir|oling|kerak|saqla)?/, "skrinshot ol"],
    [/\bekran\w*\s+(?:ni\s+)?(?:rasm|surat)\w*\s+(?:ga\s+)?(?:ol|tushir|qil|saqla)/, "ekranni rasmga ol"],
    [/\bekran\w*\s+(?:ning\s+)?(?:rasm|surat)i\w*\s+(?:ol|tushir|saqla)/, "ekran rasmini saqla"],
    [/\bekranni\s+(?:suratga|rasmga)\b/, "ekranni suratga tushir"],
    [/\bshuni\s+(?:rasmga|suratga)\s+(?:ol|tushir)|\bshuni\s+saqlab\s+qo'y\s+(?:rasm|surat)/, "shuni rasmga ol"],
    [/\bcmd\s*\+?\s*shift\s*\+?\s*[34]\b/, "cmd shift 4 bos"],
    [/\bekran\s+(?:tasviri|kadri|kopiyasi)|\bekran\s+nusxasi/, "ekran tasvirini ol"],
  ],
  see_screen: [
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
    [/\bekran(?:dagi|\s+dagi|da\s+gi)\s+(?:matn|yozuv|so'z|xabar|gap)\w*\s*(?:ni\s+)?(?:o'qi|ayt|o'qib)?/, "ekrandagi matnni o'qi"],
    [/\bbu\s+yerda\s+nima\s+(?:yozilgan|deyilgan|deb\s+yozilgan)|\bnima\s+deb\s+yozilgan/, "bu yerda nima yozilgan"],
    [/\b(?:yozuv|matn)\w*\s+(?:ni\s+)?(?:o'qib\s+ber|o'qi|ovoz\s+chiqarib)/, "yozuvni o'qib ber"],
    [/\bo'qib\s+ber\s+(?:buni|mana|ekran)|\bbuni\s+o'qib\s+ber/, "buni o'qib ber"],
    [/\bnimaligini\s+o'qi|\bnima\s+degan\s+(?:gap|yozuv|xabar)/, "nima degan yozuv bu"],
    [/\bread\s+(?:this|the\s+screen|it\s+aloud)\b|\bocr\b/, "read this"],
  ],
  screen_record: [
    [/\bekran\w*\s+(?:ni\s+)?(?:video|yozuv|yoz)\w*\s*(?:qil|ol|boshla|yoz)?/, "ekranni video qilib yoz"],
    [/\bscreen\s*record\w*|\bekran\s+yozuvi|\bzapis\w*\s+ekran/, "screen recording boshla"],
    [/\bvideoga\s+(?:ol|yoz|tushir)\w*\s+(?:ekran|nima\s+qilayotg)|\bnima\s+qilayotganimni\s+(?:yoz|video)/, "nima qilayotganimni videoga yoz"],
    [/\bdars\s+(?:yoz|video)\w*\s+(?:ekran|qil)|\bekran\s+(?:darsi|videosi)/, "ekran darsi yoz"],
  ],
  find_file: [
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
    [/\b(?:fayl|hujjat|matn|pdf|txt|word|doc)\w*\s+(?:ni\s+)?(?:o'qi|o'qib\s+ber|o'qib\s+chiq|ichini\s+ko'rsat)/, "faylni o'qi"],
    [/\b(?:fayl|hujjat)\w*\s+ichida\s+nima|\bichida\s+nima\s+(?:yozilgan|bor|deyilgan)/, "fayl ichida nima yozilgan"],
    [/\bmazmuni\s+(?:nima|qanday|ayt)|\bmazmunini\s+(?:ayt|ko'rsat|ber)/, "mazmunini ayt"],
    [/\bqisqacha\s+(?:mazmun|xulosa)\w*\s*(?:ber|ayt|qil)?/, "qisqacha mazmunini ber"],
    [/\bxulosa\s+(?:qil|chiqar|ber)\w*\s+(?:fayl|hujjat|pdf|matn)?/, "xulosa qil hujjatni"],
    [/\bsummari[sz]e\b|\bsummary\s+of\b/, "summarize this file"],
    [/\bko'rib\s+chiq\w*\s+(?:fayl|hujjat|pdf|shartnoma)\w*|\b(?:fayl|hujjat|pdf|shartnoma)\w*\s+(?:ni\s+)?ko'rib\s+chiq/, "hujjatni ko'rib chiq"],
  ],
  organize_folder: [
    [/\b(?:papka|yuklama|download|stol|ish\s*stoli|desktop)\w*\s+(?:ni\s+)?(?:tartibla|tartibga\s+sol|saralab|yig'ishtir|tozala|sort)/, "yuklamalarni tartibga sol"],
    [/\b(?:fayl)\w*\s+(?:ni\s+)?(?:saralab|tartibla|guruhla|turlarga\s+ajrat|ajratib)\s*(?:ber|qil)?/, "fayllarni saralab ber"],
    [/\bchalkash\w*\s+(?:ketgan\s+)?(?:papka|stol|fayl)\w*|\b(?:papka|stol|fayl)\w*\s+chalkash\w*|\bjuda\s+ko'p\s+fayl\w*\s+(?:to'planib|bor)/, "papka chalkashib ketgan"],
    [/\bstolni\s+(?:yig'ishtir|tartibla|tozala)|\bish\s+stolini\s+(?:yig'ishtir|tartibla|tozala)/, "stolni yig'ishtir"],
    [/\borganize\s+(?:my\s+)?(?:files|folder|desktop|downloads)|\bclean\s+up\s+(?:my\s+)?(?:desktop|downloads)/, "organize my downloads"],
    [/\btoifalarga\s+bo'l|\bturlariga\s+qarab\s+(?:ajrat|joyla|bo'l)/, "turlariga qarab ajrat"],
    [/\btozalab\s+ber\s+(?:papka|stol|yuklama)|\byig'ishtirib\s+ber\b/, "yig'ishtirib ber"],
  ],
  zip_files: [
    [/\b(?:arxivla|zip\s+qil|zip\s+ga|siqib\s+ber|siq\b|siqish|ziplab|arxiv\s+qil)/, "arxivla"],
    [/\bzip\w*\s+(?:ni\s+)?(?:och|chiqar|yech|ajrat)|\barxivdan\s+(?:chiqar|och|ajrat)|\barxivni\s+(?:och|oching|yech)/, "zip ni och"],
    [/\bunzip\b|\bextract\b|\brazarxivla\w*/, "unzip qil"],
    [/\bhajmini\s+kichraytir|\bkichikroq\s+qil\w*\s+(?:fayl|papka)/, "hajmini kichraytir"],
    [/\b(?:rar|7z|tar)\s+(?:ni\s+)?(?:qil|och|chiqar)/, "rar ni och"],
  ],
  open_with: [
    [/\b(?:bilan|da|dastur\w*\s+bilan)\s+och\b.*\b(?:preview|quicktime|vlc|word|excel|photoshop|premiere|chrome|safari)|\b(?:preview|quicktime|vlc)\s+bilan\s+och/, "preview bilan och"],
    [/\b(?:preview|quicktime|vlc|word|excel|photoshop|premiere|vscode|safari|chrome)(?:\w*da|\s+da|\s+bilan)\s+(?:och|ko'r)/, "quicktimeda och"],
    [/\bboshqa\s+dastur\w*\s+bilan\s+och/, "boshqa dastur bilan och"],
    [/\bopen\s+(?:it\s+)?with\b/, "open with preview"],
    [/\bshu\s+fayl\w*\s+(?:ni\s+)?\w+\s+(?:da|bilan)\s+och/, "shu faylni preview da och"],
  ],
  open_app: [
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
    [/\bbezovta\s+qil\w*|\bxalaqit\s+ber\w*|\bxalaqit\s+qilma/, "bezovta qilma"],
    [/\bdo\s+not\s+disturb\b|\bdnd\b|\bfocus\s*(?:mode|rejim\w*)/, "do not disturb yoq"],
    [/\bfokus\s*(?:rejim\w*|mode)|\bdiqqat\s+rejim\w*|\bkonsentratsiya\s+rejim\w*/, "fokus rejimini yoq"],
    [/\bbildirishnoma\w*\s+(?:ni\s+)?(?:o'chir|yop|to'xtat|jim)|\bnotifications?\s+(?:off|o'chir)/, "bildirishnomalarni o'chir"],
    [/\bdars\s+qil\w*\s+(?:yotib|yapman|yapman)|\bish\s+qilyapman\s+(?:hech\s+kim|bezovta)|\bhech\s+kim\s+(?:bezovta|xalaqit)/, "ish qilyapman hech kim bezovta qilmasin"],
    [/\bsilent\s+(?:mode|rejim)|\bjim\s+rejim\w*/, "jim rejim yoq"],
  ],
  keyboard_layout: [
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
    [/\b(?:sahifa|sayt|maqola|post|xabar|yangilik)\w*\s+(?:ni\s+)?(?:o'qi|o'qib\s+ber|o'qib\s+chiq|tahlil|xulosa|qisqartir|aytib\s+ber)/, "sahifani o'qi"],
    [/\bshu\s+(?:sayt|sahifa|maqola)\w*\s+(?:da|ning)?\s*nima\s+(?:yozilgan|deyilgan|haqida|bor)/, "shu saytda nima yozilgan"],
    [/\bbu\s+(?:maqola|post|sahifa|sayt)\w*\s+(?:nima\s+haqida|nima\s+deydi|nimani\s+aytyapti)/, "bu maqola nima haqida"],
    [/\bsahifa\w*\s+(?:ning\s+)?(?:qisqacha\s+)?(?:mazmun|xulosa|mohiyat)/, "sahifaning mazmunini ayt"],
    [/\bsummari[sz]e\s+(?:this\s+)?(?:page|article|site)|\bwhat\s+does\s+this\s+(?:page|article)\s+say/, "summarize this page"],
    [/\bqisqa\s+qilib\s+ayt\s+(?:sahifa|maqola|sayt)|\bmaqolani\s+qisqacha/, "maqolani qisqacha ayt"],
  ],
  list_tabs: [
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
    [/\b(?:taymer|timer|tayming|sekundomer|budilnik|signal|alarm)\w*\s*(?:ni\s+)?(?:qo'y|qil|yoq|boshla|ber|o'rnat)?/, "taymer qo'y"],
    [/\b\d+\s*(?:daqiqa|minut|soat|soniya|sekund)\w*\s+(?:ga\s+)?(?:taymer|timer|budilnik|signal)|\b\d+\s*(?:daqiqa|minut|soat)\w*\s+(?:dan\s+)?keyin\s+(?:ayt|uyg'ot|signal|chaqir|ovoz\s+ber)/, "5 daqiqadan keyin ayt"],
    [/\bvaqt\s+(?:belgila|o'lcha|hisobla)\w*\s*(?:ber)?|\bvaqtni\s+(?:hisobla|o'lcha)/, "vaqt belgilab ber"],
    [/\b(?:uyg'ot|uyg'otib\s+qo'y|uyg'otsang)\w*\s*(?:meni)?\s*(?:soat|ertalab)?|\bertalab\s+\d+\s*da\s+uyg'ot/, "ertalab 7 da uyg'ot"],
    [/\bset\s+(?:a\s+)?(?:timer|alarm)\b|\bwake\s+me\s+up\b|\bcount\s*down\b/, "set a timer"],
    [/\bpomodoro\b|\b25\s*daqiqa\s+(?:ishlay|ish|fokus)/, "pomodoro boshla"],
  ],
  play_music: [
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
  ],
  open_vscode: [
    [/\b(?:vs\s*code|vscode|visual\s+studio\s+code|kod\s+muharrir\w*|code\s+editor|cursor)\w*\s*(?:da|ni|ga)?\s*(?:och|oching|ishga|kir|ochib)?/, "vscodeda och"],
    [/\bloyiha\w*\s*(?:ni)?\s*(?:vscode|vs\s*code|kod\s+muharrir)\w*\s*(?:da|ga)\s*(?:och|kir)|\bkodni\s+(?:och|ko'rsat|ko'r)\b/, "loyihani vscodeda och"],
    [/\bkod\s+(?:yoz|yozamiz|yozaylik|yozib\s+ber|ishla)\w*\s*(?:vscode|editor)?|\bdasturlash\w*\s+(?:boshla|qilamiz)/, "kod yozamiz"],
    [/\bopen\s+(?:in\s+)?(?:vs\s*code|vscode|code|editor)\b|\bcode\s+\.\b/, "open in vscode"],
    [/\bpapkani\s+(?:vscode|kod\s+muharriri)\w*\s*(?:da|ga)\s+(?:och|kir)/, "papkani vscodeda och"],
  ],
  git_action: [
    [/\bgit\s+(?:status|commit|push|pull|log|diff|add|checkout|branch|merge|stash|clone|init)\b/, "git status"],
    [/\bgit\w*\s*(?:ga|dan|ni)?\s+(?:yukla|yuklab|push|commit|pull|saqla|tort)\w*/, "gitga yukla"],
    [/\b(?:commit|push|pull|merge|rebase|branch)\s*(?:qil|ber|et)?\b/, "commit qil"],
    [/\bo'zgarish\w*\s+(?:larni?\s+)?(?:saqla|yukla|yubor)\w*\s*(?:git|github)?|\bgithub\w*\s*(?:ga|dan)\s+(?:yukla|yubor|tort|ol)/, "o'zgarishlarni githubga yukla"],
    [/\bpull\s+request\b|\bpr\s+(?:och|oching|yarat|qil)\b|\bpull\s*request\s+(?:och|yarat)/, "pull request och"],
    [/\bshoxcha\w*\s*(?:ni)?\s*(?:yarat|och|almashtir|o'ch)|\bbranch\s+(?:yarat|och|almashtir)/, "branch yarat"],
  ],
  run_shortcut: [
    [/\b(?:shortcut|shortkat|shortcuts|qisqa\s+buyruq|avtomatizatsiya|avtomat\w*)\w*\s*(?:ni|ni\s+)?(?:ishga\s+tushir|bajar|run|yugurt|ishlat|qil)/, "shortcutni ishga tushir"],
    [/\b(?:shortcuts?|qisqa\s+buyruq)(?:\w*dagi|\w*da|\s+dagi|\s+da)\s+[\w']+\s*(?:ni)?\s*(?:ishga|bajar|run)/, "shortcutsdagi uyg'onish ni bajar"],
    [/\brun\s+(?:the\s+)?shortcut\b|\bshortcut\s+run\b/, "run shortcut"],
    [/\bshablon\w*\s*(?:ni)?\s*(?:ishga\s+tushir|bajar|run)|\bmakros?\w*\s*(?:ni)?\s*(?:ishga|bajar|run)/, "makrosni ishga tushir"],
    [/\btayyor\s+(?:buyruq|skript)\w*\s*(?:ni)?\s*(?:ishlat|bajar)/, "tayyor buyruqni ishlat"],
  ],
  list_shortcuts: [
    [/\b(?:shortcut|shortcuts|qisqa\s+buyruq)\w*\s*(?:lar\w*)?\s*(?:ro'yxat|royxat|ni\s+ko'rsat|qaysi|nima|bor|ayt)/, "shortcuts ro'yxati"],
    [/\bqanday\s+(?:shortcut|qisqa\s+buyruq|avtomatizatsiya)\w*\s+(?:bor|mavjud)/, "qanday shortcutlar bor"],
    [/\bmenda\s+(?:qaysi\s+)?(?:shortcut|qisqa\s+buyruq)\w*|\bshortcutlarim\w*/, "menda qaysi shortcutlar bor"],
    [/\blist\s+(?:my\s+)?shortcuts\b|\bwhat\s+shortcuts\b/, "list my shortcuts"],
  ],
  check_permissions: [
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
  ],
  stop_now: [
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
    [/\bsoat\s+(?:necha|nechchi|qancha|nechada|nechaga)\b|\bnecha\s+(?:bo'ldi|bo'lyapti)\s+soat|\bsoat\s+nechchi/, "soat necha"],
    [/\bvaqt\s+(?:qancha|necha|nechchi|nechada)\b|\bhozir\s+(?:soat|vaqt)\s+(?:necha|qancha|nechchi)\b|\bhozirgi\s+vaqt\w*/, "vaqt qancha"],
    [/\bwhat\s+time\s+is\s+it\b|\bcurrent\s+time\b|\bthe\s+time\b|\bwhat'?s\s+the\s+time\b|\bskolko\s+vremeni\b|\bkotoriy\s+chas\b/, "what time is it"],
    [/\bkech\s+bo'ldimi\b|\btong\s+otdimi\b|\bkun\s+(?:botdi|botmoqda|chiqdi)|\bhozir\s+(?:kunduz|kech|tun|ertalab)mi/, "hozir kechmi"],
    [/\b(?:toshkent|nyu-?york|london|moskva|dubay|seul|tokio|istanbul|parij|berlin)\w*\s*(?:da|vaqti)\s*(?:soat|vaqt)?\s*(?:necha|qancha)?|\bsoat\s+\w+da\s+necha/, "Toshkentda soat necha"],
  ],
  date_today: [
    [/\bbugun\s+(?:qaysi\s+kun|nechanchi|sana|necha|haftaning\s+qaysi|nima\s+kun|nechinchi|oyning)\w*/, "bugun qaysi kun"],
    [/\bsana\s+(?:necha|nechchi|nechanchi|qancha|nima)\b|\bhozirgi\s+sana\w*|\bbugungi\s+sana\w*/, "sana nechchi"],
    [/\bhafta(?:ning)?\s+qaysi\s+kuni|\bnechanchi\s+(?:sana|kun|oy|yil)\w*|\bqaysi\s+(?:oy|yil)damiz\b|\bnechanchi\s+yil/, "haftaning qaysi kuni"],
    [/\bwhat\s+(?:day|date)\s+is\s+(?:it|today)\b|\btoday'?s\s+date\b|\bwhat'?s\s+the\s+date\b|\bkakoe\s+chislo\b/, "what's the date"],
    [/\bertaga\s+(?:qaysi\s+kun|nechanchi|sana)\w*|\bindinga\s+(?:qaysi\s+kun|nechanchi)\w*|\byakshanba\s+(?:qachon|nechanchi)|\bjuma\s+(?:qachon|nechanchi)/, "ertaga qaysi kun"],
  ],
  weather: [
    [/\b(?:ob-?havo|havo\s+(?:harorati|qanday|issiq|sovuq|ochiq|buzuq|yaxshi)|harorat|temperatura)\w*\s*(?:qanday|necha|qancha|nima|bugun|ertaga|haqida)?/, "ob-havo qanday"],
    [/\b(?:yomg'ir|qor|shamol|bo'ron|tuman|do'l|jala|chaqmoq)\w*\s*(?:yog'|bormi|bo'ladimi|kutilyap|yog'adimi|esadimi)?/, "yomg'ir yog'adimi"],
    [/\b(?:tashqari|ko'cha|hovli)\w*\s*(?:da|ga)?\s*(?:havo|sovuq|issiq|qanday|necha\s+gradus)\w*/, "tashqarida havo qanday"],
    [/\bnecha\s+gradus\b|\bgradus\w*\s*(?:bor|bo'ladi|qancha)|\bsovuqmi\b|\bissiqmi\b|\bkurtka\s+(?:kerak|kiyay)|\bsoyabon\s+(?:kerak|olay|olishim)/, "necha gradus bor"],
    [/\bweather\b|\bforecast\b|\bwill\s+it\s+rain\b|\bhow\s+(?:hot|cold)\s+is\s+it\b|\bpogoda\b|\bpogodu\b/, "weather today"],
    [/\b(?:haftalik|ertangi|bugungi|kelasi\s+hafta)\s+(?:ob-?havo|havo)\w*/, "ertangi ob-havo"],
  ],
  calculate: [
    [/\b(?:hisobla|hisobla\s+ber|hisoblab\s+ber|hisoblab\s+ko'r|hisoblash|calculate|kalkulyator)\w*/, "hisobla"],
    [/\b\d+(?:[.,]\d+)?\s*(?:ga\s+)?(?:\+|-|\*|\/|x|х|×|÷|plyus|minus|ko'paytir\w*|bo'l\w*|qo'sh\w*|ayir\w*)\s*\d+/, "125 x 4"],
    [/\b\d+(?:[.,]\d+)?\s+(?:ni|ga)\s+\d+\s*(?:ga|ni)?\s+(?:ko'paytir|bo'l|qo'sh|ayir)\w*|\b\d+\s+(?:plyus|minus)\s+\d+/, "125 ni 4 ga ko'paytir"],
    [/\bnecha\s+(?:bo'ladi|chiqadi|chiqdi|yig'indi)\b|\bnatija\s+(?:necha|qancha)\b|\bjami\s+(?:qancha|necha)\b|\bumumiy\s+(?:qancha|necha|summa)\b/, "necha bo'ladi"],
    [/\b\d+(?:[.,]\d+)?\s*(?:foiz|%|protsent)\w*\s+(?:ni|dan|si)?\s*\d+|\b\d+\s+ning\s+\d+\s*(?:foiz|%)\w*|\bfoizini\s+(?:hisobla|top|ayt)\w*/, "200 ning 15 foizi"],
    [/\bqancha\s+(?:qoladi|chiqadi|bo'ladi|to'laydi)\b.*\b\d+|\bnecha\s+(?:pul|so'm|dollar|ming)\w*\s+(?:bo'ladi|chiqadi)/, "qancha chiqadi 500 ming"],
    [/\bwhat'?s\s+\d+\s*(?:\+|-|\*|\/|x|plus|minus|times|divided\s+by)\s*\d+|\bhow\s+much\s+is\s+\d+/, "what's 15 plus 27"],
    [/\bkvadrat\s+(?:ildiz|daraja)\w*|\bildiz\s+(?:ostidan|chiqar)\w*|\bdaraj\w+\s+(?:ga\s+)?ko'tar|\bsin\s*\(|\bcos\s*\(|\blog\s*\(/, "kvadrat ildizini hisobla"],
  ],
  currency: [
    [/\b(?:dollar|yevro|evro|rubl|so'm|som|yuan|funt|tenge|lira|dirham|yen|usd|eur|rub|uzs|kzt)\w*\s*(?:kurs|narx|qancha|necha|qiymat)\w*/, "dollar kursi qancha"],
    [/\bvalyuta\w*\s*(?:kurs|narx|qancha|necha|holat)?\w*|\bkurs\s+(?:qancha|necha|nima)\b|\bpul\s+almashtir\w*\s+kurs/, "valyuta kursi"],
    [/\b\d+\s*(?:dollar|yevro|evro|rubl|usd|eur)\s*(?:necha|qancha|nechta)?\s*(?:so'm|som|uzs)|\b\d+\s*(?:so'm|som)\s*(?:necha|qancha)\s*(?:dollar|yevro|usd)/, "100 dollar necha so'm"],
    [/\bexchange\s+rate\b|\bdollar\s+to\s+(?:som|sum|uzs)\b|\busd\s+(?:to|ga)\s+\w+|\bkurs\s+valyut/, "exchange rate"],
    [/\bbitcoin\w*|\bbtc\b|\bkripto\w*|\bethereum\b|\baksiya\s+narx\w*|\bbirja\s+(?:holat|kurs)\w*/, "bitcoin narxi qancha"],
    [/\b[ao]ltin\s+(?:narx|kurs)\w*|\bneft\s+narx\w*|\bbenzin\s+narx\w*|\bgaz\s+narx\w*/, "oltin narxi"],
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
    [/\buxla(?:b\s+qolmasin|masin|may\s+tursin|sin\s+emas)\b/, "mac uxlab qolmasin"],
    [/\bekran\w*\s*(?:ni\s+)?o'ch(?:masin|ib\s+qolmasin)\b|\bekran\s+yoniq\s+tursin\b/, "ekran o'chmasin"],
    [/\buyqu\w*\s*(?:ga|rejimiga)?\s*(?:ketmasin|o'tmasin|tushmasin)\b/, "uyquga ketmasin"],
    [/\bcaffeinate\b|\bstay\s+awake\b|\bkeep\s+(?:it\s+)?awake\b|\bdon'?t\s+sleep\b/, "stay awake"],
  ],
  move_window: [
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

/** Gapdan aniq parametrlar: foiz, davomiylik, qo‘shtirnoqdagi matn, email, sayt, fayl nomi. */
function extractParams(text) {
  const s = norm(text);
  const p = {};
  let m = s.match(/(\d{1,3})\s*(?:foiz|%|protsent|ga\b|punkt)/);
  if (m && +m[1] <= 100) p.percent = +m[1];
  else if (/\byarim\w*/.test(s)) p.percent = 50;
  m = s.match(/(\d+(?:[.,]\d+)?)\s*(soniya|sekund|daqiqa|minut|soat|kun)\w*/);
  if (m) {
    const n = parseFloat(m[1].replace(',', '.'));
    const mult = { soniya: 1, sekund: 1, daqiqa: 60, minut: 60, soat: 3600, kun: 86400 }[m[2]];
    p.seconds = Math.round(n * mult);
  }
  m = s.match(/\b(?:soat\s+)?(\d{1,2})[:.](\d{2})\b/) || s.match(/\bsoat\s+(\d{1,2})\b/);
  if (m) p.clock = m[2] ? `${m[1].padStart(2, '0')}:${m[2]}` : `${m[1].padStart(2, '0')}:00`;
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
};
