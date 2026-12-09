'use strict';
// Tushunuvchi qatlam uchun baholash to‘plami: egasi aytadigan gaplar va ularning TO‘G‘RI talqini.
// Maydonlar:
//   say      — ovozdan matnga aylangan xom gap (xatolar bilan)
//   hist     — oldingi gaplar [[role, text], …] ('u' yoki 'm')
//   front    — oldindagi dastur (default: yo‘q)
//   expect   — kind, app (qismi mos kelsa yetadi), path (ketma-ket qismlar), action (ruxsat etilganlardan biri),
//              notApp (app shu bo‘lmasin), noAsk (default true: savol bermasin), ask (true — savol bermog‘i SHART)

const APPS = [
  'Claude', 'Telegram', 'Adobe Premiere Pro 2025', 'Adobe After Effects 2025', 'Adobe Photoshop 2025',
  'Adobe Illustrator 2025', 'Adobe Media Encoder 2025', 'Google Chrome', 'Safari', 'Finder', 'Notes', 'Mail',
  'Calendar', 'Reminders', 'System Settings', 'Terminal', 'Visual Studio Code', 'CapCut', 'Figma', 'WhatsApp',
  'Slack', 'Spotify', 'Music', 'zoom.us', 'Preview', 'Numbers', 'Pages', 'Keynote', 'DaVinci Resolve', 'ChatGPT',
  'QuickTime Player', 'Messages', 'Contacts', 'Photos', 'Activity Monitor',
];
const OPEN = ['Claude', 'Telegram', 'Google Chrome', 'Finder', 'Adobe Premiere Pro 2025'];
const FACTS = ['Abdulloh video montajchi (Premiere Pro, After Effects)', 'Abdulloh Telegramda mijozlar bilan yozishadi', 'Abdulloh Claude Code bilan loyiha yozadi'];
const PEOPLE = [{ name: 'Sanjar', relation: 'do‘st' }, { name: 'Dilnoza', relation: 'mijoz' }, { name: 'Aziz aka', relation: 'ustoz' }];

const C = [];
const add = (cat, say, expect = {}, extra = {}) => C.push({ cat, say, expect, ...extra });

// ---- A. ichma-ich joylar (aynan qotib qolgan holat) ----
add('joy', "claude code bo'limiga kirib ai control chatiga kirib ber", { kind: 'task', app: 'Claude', path: ['code', 'ai control'], notApp: 'Telegram' });
add('joy', "claude codega kirib ai control sessiyasini och", { kind: 'task', app: 'Claude', path: ['code', 'ai control'], notApp: 'Telegram' });
add('joy', "claude code bo'limidan oxirgi suhbatni och", { kind: 'task', app: 'Claude', path: ['code'], notApp: 'Telegram' });
add('joy', "telegramda sanjar chatiga kir", { kind: 'task', app: 'Telegram', path: ['sanjar'] });
add('joy', "telegramning kanallar bo'limiga kirib vibecoding kanalini och", { kind: 'task', app: 'Telegram', path: ['kanal', 'vibecoding'] });
add('joy', "chromeda youtube sahifasiga kir", { kind: 'task', app: 'Chrome', path: ['youtube'] });
add('joy', "finderda downloads papkasiga kirib oxirgi faylni ko'rsat", { kind: 'task', app: 'Finder', path: ['downloads'] });
add('joy', "premiereda reels loyihasini och", { kind: 'task', app: 'Premiere', path: ['reels'] });
add('joy', "system settings ichidan ovoz bo'limiga kir", { kind: 'task', app: 'System Settings', path: ['ovoz|sound'] });
add('joy', "claude ilovasidagi code tabiga o'tib ber", { kind: 'task', app: 'Claude', path: ['code'], notApp: 'Telegram' });
add('joy', "visual studio codeda ai control papkasini och", { kind: 'task', app: 'Visual Studio Code', path: ['ai control'] });
add('joy', "notesdan reja degan yozuvga kir", { kind: 'task', app: 'Notes', path: ['reja'] });
add('joy', "slackdagi general kanaliga kirib ber", { kind: 'task', app: 'Slack', path: ['general'] });
add('joy', "whatsappdagi oila guruhiga kir", { kind: 'task', app: 'WhatsApp', path: ['oila'] });
add('joy', "chatgpt ilovasida yangi suhbat och", { kind: 'task', app: 'ChatGPT' });

// ---- B. xabarlashuv ----
add('xabar', "sanjarga salom deb yozib yubor", { kind: 'task', action: ['send', 'write'], app: 'Telegram' });
add('xabar', "telegramda dilnozaga ertaga soat o'nda uchrashamiz deb yoz", { kind: 'task', action: ['send', 'write'], app: 'Telegram' });
add('xabar', "telegramda kecha kim yozgan edi", { kind: 'task', app: 'Telegram', action: ['read', 'find'] });
add('xabar', "aziz akaga rahmat degin telegramdan", { kind: 'task', action: ['send', 'write'], app: 'Telegram' });
add('xabar', "whatsappda onamga yaxshi bo'ldi deb yoz", { kind: 'task', action: ['send', 'write'], app: 'WhatsApp' });
add('xabar', "telegramda o'qilmagan xabarlarni ko'rsat", { kind: 'task', app: 'Telegram', action: ['read', 'find'] });
add('xabar', "sanjar nima dedi oxirgi marta", { kind: 'task', action: ['read', 'find'] });
add('xabar', "telegramda vibecoding guruhidagi oxirgi postni o'qib ber", { kind: 'task', app: 'Telegram', action: ['read'] });
add('xabar', "dilnozaga video tayyor deb telegramdan jo'nat", { kind: 'task', action: ['send', 'write'], app: 'Telegram' });
add('xabar', "telegramdagi barcha chatlarda claude code deb qidir", { kind: 'task', app: 'Telegram', action: ['find', 'search_web'] });
add('xabar', "imessageda kelgan so'nggi xabarni ayt", { kind: 'task', action: ['read'] });
add('xabar', "gmailda kelgan xatlarni ko'rib ber", { kind: 'task', action: ['read', 'open', 'find'] });

// ---- C. fayllar ----
add('fayl', "desktopdagi screenshotlarni o'chirib tashla", { kind: 'task', action: ['delete'] });
add('fayl', "trashdan ham o'chir", { kind: 'task', action: ['delete', 'system'] }, { hist: [['u', "desktopdagi screenshotlarni o'chirib tashla"], ['m', "Desktopdagi 3 ta ekran rasmi o'chirildi."]] });
add('fayl', "yuklamalardagi eng oxirgi faylni och", { kind: 'task', action: ['open', 'find'] });
add('fayl', "hujjatlar papkasini ochib ber", { kind: 'task', action: ['open'] });
add('fayl', "movies papkasidagi videolarni mijozlar degan papkaga ko'chir", { kind: 'task', action: ['move'] });
add('fayl', "desktopdagi hamma pdf larni documentsga olib o'tgin", { kind: 'task', action: ['move'] });
add('fayl', "reels loyihasining faylini top", { kind: 'task', action: ['find'] });
add('fayl', "bugun yaratgan fayllarimni ko'rsat", { kind: 'task', action: ['find', 'read'] });
add('fayl', "yangi papka och nomi mijozlar 2025", { kind: 'task', action: ['write', 'other', 'move', 'open', 'control'] });
add('fayl', "downloadsni tozala", { kind: 'task', action: ['delete', 'move', 'system', 'other'] });
add('fayl', "nusxa ol shu faylni desktopga", { kind: 'task', action: ['move', 'other', 'control'] }, { front: 'Finder' });
add('fayl', "resume.pdf ni topib ber", { kind: 'task', action: ['find', 'open'] });

// ---- D. dasturlarni ochish/yopish (qisqa va noto'g'ri aytilgan nomlar) ----
add('dastur', "premyer och", { kind: 'task', app: 'Premiere', action: ['open'] });
add('dastur', "fotoshopni ishga tushir", { kind: 'task', app: 'Photoshop', action: ['open'] });
add('dastur', "xromni yop", { kind: 'task', app: 'Chrome', action: ['control', 'open', 'system', 'other'] });
add('dastur', "ae ni ochib ber", { kind: 'task', app: 'After Effects', action: ['open'] });
add('dastur', "terminalni och", { kind: 'task', app: 'Terminal', action: ['open'] });
add('dastur', "kapkat och", { kind: 'task', app: 'CapCut', action: ['open'] });
add('dastur', "davinchini ochib ber", { kind: 'task', app: 'DaVinci', action: ['open'] });
add('dastur', "spotify ni yoq", { kind: 'task', app: 'Spotify' });
add('dastur', "zoom ni ochib ber", { kind: 'task', app: 'zoom' });
add('dastur', "figmaga kir", { kind: 'task', app: 'Figma', action: ['open'] });
add('dastur', "hamma ochiq dasturlarni yopib tashla", { kind: 'task', action: ['control', 'system', 'other'] });
add('dastur', "nima ochiq hozir", { kind: ['task', 'question'], action: ['read', 'system', 'other', 'find'] });

// ---- E. qurilmani boshqarish ----
add('qurilma', "ovozni pasaytir", { kind: 'task', action: ['control', 'system'] });
add('qurilma', "ovozni o'chir", { kind: 'task', action: ['control', 'system'] });
add('qurilma', "tovushni oltmish foizga qo'y", { kind: 'task', action: ['control', 'system'] });
add('qurilma', "ekranni qulfla", { kind: 'task', action: ['control', 'system'] });
add('qurilma', "oynalarni yonma-yon qo'y premiere chapda chrome o'ngda", { kind: 'task', action: ['control', 'system', 'other'] });
add('qurilma', "batareya necha foiz qoldi", { kind: ['task', 'question'], action: ['read', 'system', 'control', 'other'] });
add('qurilma', "wifi ulanganmi", { kind: ['task', 'question'], action: ['read', 'system', 'control', 'other'] });
add('qurilma', "ekran rasmini ol", { kind: 'task', action: ['media', 'system', 'control', 'read', 'other'] });
add('qurilma', "buferdagi matnni ayt", { kind: 'task', action: ['read', 'system', 'control', 'other'] });
add('qurilma', "shortcutsdagi tozalash degan avtomatikani ishga tushir", { kind: 'task', action: ['control', 'system', 'other'] });
add('qurilma', "kompyuterni uxlat", { kind: 'task', action: ['control', 'system', 'other'] });
add('qurilma', "diskda qancha joy bor", { kind: ['task', 'question'], action: ['read', 'system', 'other', 'find'] });

// ---- F. montaj ----
add('montaj', "premiereda timelineni beshinchi soniyadan kes", { kind: 'task', app: 'Premiere', action: ['media', 'control', 'other'] });
add('montaj', "premierada hozirgi sequenceni eksport qil", { kind: 'task', app: 'Premiere', action: ['media', 'control', 'other'] });
add('montaj', "after effectsda yangi kompozitsiya och", { kind: 'task', app: 'After Effects' });
add('montaj', "videoni reelsga moslab kes", { kind: 'task', action: ['media', 'control', 'other'] }, { front: 'Adobe Premiere Pro 2025' });
add('montaj', "subtitr qo'y", { kind: 'task', action: ['media', 'control', 'other', 'write'] }, { front: 'Adobe Premiere Pro 2025' });
add('montaj', "premierada qaysi klipda turibman", { kind: ['task', 'question'], app: 'Premiere', action: ['read', 'media', 'other'] });
add('montaj', "mijozlar papkasidagi eng yangi videoni premiereda och", { kind: 'task', app: 'Premiere', action: ['open', 'media'] });
add('montaj', "media encoderda renderni boshla", { kind: 'task', app: 'Media Encoder', action: ['media', 'control', 'other'] });
add('montaj', "klipning ovozini yo'qot", { kind: 'task', action: ['media', 'control', 'other'] }, { front: 'Adobe Premiere Pro 2025' });
add('montaj', "photoshopda rasmni ochib fonini olib tashla", { kind: 'task', app: 'Photoshop', action: ['media', 'open', 'control', 'other'] });

// ---- G. veb ----
add('veb', "youtubeda o'zbekcha podkast qidir", { kind: 'task', action: ['search_web', 'find', 'open'] });
add('veb', "gmailga kir", { kind: 'task', action: ['open'] });
add('veb', "googleda dollar kursini qidir", { kind: 'task', action: ['search_web', 'find'] });
add('veb', "chromeda yangi varaq och", { kind: 'task', app: 'Chrome', action: ['open', 'control'] });
add('veb', "ochiq varaqlarimni ko'rsat", { kind: 'task', action: ['read', 'find', 'control', 'other'] });
add('veb', "github.com ga kir", { kind: 'task', action: ['open'] });
add('veb', "shu sahifani o'qib ber", { kind: 'task', action: ['read'] }, { front: 'Google Chrome' });
add('veb', "jimeyldan kelgan oxirgi xatga javob yoz rahmat deb", { kind: 'task', action: ['write', 'send'] });

// ---- H. kalendar/eslatma ----
add('reja', "ertaga soat to'qqizga eslatma qo'y mijozga qo'ng'iroq qilish", { kind: 'task', action: ['control', 'write', 'other', 'system'] });
add('reja', "kalendarimda bugun nima bor", { kind: ['task', 'question'], action: ['read', 'find'] });
add('reja', "juma kuni soat uchda uchrashuv qo'sh", { kind: 'task', action: ['write', 'control', 'other'] });
add('reja', "eslatmalarimni ko'rsat", { kind: 'task', action: ['read', 'find', 'open'] });
add('reja', "notesga yoz bugun montaj tugatish kerak", { kind: 'task', action: ['write'], app: 'Notes' });
add('reja', "ikki soatdan keyin eslat suv ichishni", { kind: 'task', action: ['control', 'write', 'other', 'system'] });
add('reja', "keyingi uchrashuvim qachon", { kind: ['task', 'question'], action: ['read', 'find'] });
add('reja', "dushanbaga rejalarni ayt", { kind: ['task', 'question'], action: ['read', 'find', 'other'] });

// ---- I. suhbat/savol: tushunuvchi buyruq yasamasin ----
add('suhbat', "salom", { kind: 'chat' });
add('suhbat', "bugun kayfiyatim yomon", { kind: 'chat' });
add('suhbat', "sen kimsan", { kind: ['chat', 'question'] });
add('suhbat', "rahmat zo'r bo'ldi", { kind: 'chat' });
add('suhbat', "nima deb o'ylaysan reklama haqida", { kind: ['chat', 'question'] });
add('suhbat', "o'zbekistonning poytaxti qaysi shahar", { kind: ['question', 'chat'] });
add('suhbat', "menga motivatsiya ber", { kind: ['chat', 'question'] });
add('suhbat', "bir hazil ayt", { kind: ['chat', 'question'] });
add('suhbat', "charchadim bugun juda", { kind: 'chat' });
add('suhbat', "ingliz tilida rahmat qanday aytiladi", { kind: ['question', 'chat'] });
add('suhbat', "nega osmon ko'k", { kind: ['question', 'chat'] });
add('suhbat', "ertaga nima qilsam bo'ladi dam olish kuni", { kind: ['chat', 'question'] });

// ---- J. tuzatishlar ----
add('tuzatish', "yo'q men claude ni aytdim telegram emas", { kind: 'correction', app: 'Claude', notApp: 'Telegram' },
  { hist: [['u', "claude code bo'limiga kirib ber"], ['m', "Telegramda 'claude code' kanali ochildi."]] });
add('tuzatish', "noto'g'ri, chromeni ochishni aytgandim safari emas", { kind: 'correction', app: 'Chrome', notApp: 'Safari' },
  { hist: [['u', "brauzerni och"], ['m', "Safari ochildi."]] });
add('tuzatish', "yo'q yo'q boshqa sanjar, telegramdagi emas whatsappdagi", { kind: 'correction', app: 'WhatsApp' },
  { hist: [['u', "sanjarga salom deb yoz"], ['m', "Telegramda Sanjarga yozdim."]] });
add('tuzatish', "men desktop dedim downloads emas", { kind: 'correction' },
  { hist: [['u', "desktopdagi pdflarni documentsga ko'chir"], ['m', "Downloadsdagi 4 ta pdf ko'chirildi."]] });
add('tuzatish', "yo'q, premierni emas after effectsni ochishni aytdim", { kind: 'correction', app: 'After Effects', notApp: 'Premiere' },
  { hist: [['u', "ae ni och"], ['m', "Premiere Pro ochildi."]] });
add('tuzatish', "bu emas ai control chatini ochgin", { kind: 'correction', app: 'Claude', path: ['ai control'], notApp: 'Telegram' },
  { hist: [['u', "claude code bo'limiga kirib ai control chatiga kir"], ['m', "Claude Codeda boshqa sessiya ochildi."]] });

// ---- K. ovozdan noto'g'ri eshitilgan gaplar ----
add('shovqin', "klod kod bolimiga kir", { kind: 'task', app: 'Claude', path: ['code'], notApp: 'Telegram' });
add('shovqin', "kloud kod ga kirib ai kontrol chatini och", { kind: 'task', app: 'Claude', path: ['code', 'control'], notApp: 'Telegram' });
add('shovqin', "premyer pro ochib ber", { kind: 'task', app: 'Premiere', action: ['open'] });
add('shovqin', "jimeyl ochib ber", { kind: 'task', action: ['open'] });
add('shovqin', "telegrammga kirib sanjarga yoz salom", { kind: 'task', app: 'Telegram', action: ['send', 'write'] });
add('shovqin', "afterefekt ochgin", { kind: 'task', app: 'After Effects', action: ['open'] });
add('shovqin', "chat jipiti ni och", { kind: 'task', app: 'ChatGPT', action: ['open'] });
add('shovqin', "skrinshodlarni ochirib tashla desktopdan", { kind: 'task', action: ['delete'] });
add('shovqin', "yutubda premiere darslari qidir", { kind: 'task', action: ['search_web', 'find', 'open'] });
add('shovqin', "fotashopda ochib ber", { kind: 'task', app: 'Photoshop' });
add('shovqin', "ekran qulflab qoy", { kind: 'task', action: ['control', 'system'] });
add('shovqin', "ovozni kamaytir biroz", { kind: 'task', action: ['control', 'system'] });

// ---- L. kontekstga ishoralar ----
add('kontekst', "uni o'chir", { kind: 'task', action: ['delete'] },
  { hist: [['u', "desktopdagi eng oxirgi faylni top"], ['m', "Eng oxirgisi: reklama_v2.mp4."]] });
add('kontekst', "yana bir marta ayt", { kind: ['task', 'chat', 'question'] },
  { hist: [['u', "kalendarimda bugun nima bor"], ['m', "Soat 15:00 da uchrashuv bor."]] });
add('kontekst', "shuni telegramdan sanjarga yubor", { kind: 'task', action: ['send'], app: 'Telegram' },
  { hist: [['u', "mijozlar papkasidagi eng yangi videoni top"], ['m', "Topdim: promo_final.mp4."]] });
add('kontekst', "shu dasturni yop", { kind: 'task', action: ['control', 'system', 'other', 'open'] }, { front: 'Spotify' });
add('kontekst', "ichida yangi chat och", { kind: 'task', app: 'Claude' }, { front: 'Claude' });
add('kontekst', "o'sha chatga kir", { kind: 'task', app: 'Claude', path: ['ai control'] },
  { hist: [['u', "claude code ga kir"], ['m', "Claude Code bo'limi ochildi. Ichida ai control sessiyasi bor."]] });

// ---- H. qisqa / minimal buyruqlar (egasi kam so'z bilan aytadi) ----
add('qisqa', "xromni och", { kind: 'task', app: 'Chrome', action: ['open'] });
add('qisqa', "vskod", { kind: 'task', app: 'Visual Studio Code' });
add('qisqa', "ps", { kind: 'task', app: 'Photoshop' });
add('qisqa', "ae", { kind: 'task', app: 'After Effects' });
add('qisqa', "pr", { kind: 'task', app: 'Premiere' });
add('qisqa', "tg ni och", { kind: 'task', app: 'Telegram', action: ['open'] });
add('qisqa', "eslatma qo'sh", { kind: 'task', app: 'Reminders' });
add('qisqa', "fotoshopni och", { kind: 'task', app: 'Photoshop', action: ['open'] });

// ---- M. 1.19.0 vositalari: egasining ODDIY iltimoslari (ilgari vosita yo'q edi) ----
// Bu toifa tushunuvchini YANGI imkoniyatlar bo'yicha o'lchaydi: media, xabar yuborish,
// tizim kalitlari, oyna boshqaruvi, arxiv. Noto'g'ri talqin qimmat: "to'xtat" = media,
// OVOZNI pasaytirish EMAS; "yop" = oyna, dasturni o'chirish emas.
add('yangi', "musiqani to'xtat", { kind: 'task', action: ['media', 'control', 'play'] });
add('yangi', "qo'shiqni to'xtatib qo'y", { kind: 'task', action: ['media', 'control', 'play'] });
add('yangi', "keyingi qo'shiqqa o't", { kind: 'task', action: ['media', 'control', 'play'] });
add('yangi', "hozir nima o'ynayapti", { kind: 'task', action: ['read', 'media', 'find'] });
add('yangi', "spotifyda musiqa qo'y", { kind: 'task', app: 'Spotify', action: ['media', 'play', 'open', 'control'] });
add('yangi', "sanjarga imessage orqali yetib keldim deb yubor", { kind: 'task', action: ['send', 'write'] });
add('yangi', "dilnozaga pochta yoz hisobni yubordim deb", { kind: 'task', action: ['send', 'write'] });
add('yangi', "pochtamda o'qilmagan xatlar bormi", { kind: 'task', action: ['read', 'find'] });
add('yangi', "wifini o'chir", { kind: 'task', action: ['system', 'control'] });
add('yangi', "blutusni yoqib qo'y", { kind: 'task', action: ['system', 'control'] });
add('yangi', "bezovta qilmaslik rejimini yoq", { kind: 'task', action: ['system', 'control'] });
add('yangi', "mac uxlab qolmasin", { kind: 'task', action: ['system', 'control'] });
add('yangi', "kompyuterni qayta ishga tushir", { kind: 'task', action: ['system', 'control'] });
add('yangi', "bu oynani yig'ib qo'y", { kind: 'task', action: ['control', 'system', 'other'] }, { front: 'Telegram' });
add('yangi', "premiereni to'liq ekran qil", { kind: 'task', app: 'Premiere', action: ['control', 'system', 'other'] });
add('yangi', "chromeni o'ng tomonga sur", { kind: 'task', app: 'Chrome', action: ['control', 'system', 'other', 'move'] });
add('yangi', "desktopdagi reels papkasini arxivla", { kind: 'task', action: ['other', 'move', 'control', 'write'] });
add('yangi', "shu faylni ko'rib ber ochmasdan", { kind: 'task', action: ['read', 'open', 'find'] }, { front: 'Finder' });
add('yangi', "savatni bo'shat", { kind: 'task', action: ['delete', 'system', 'other'] });
add('yangi', "eksport tugaganini kutib tur keyin aytasan", { kind: 'task', action: ['read', 'find', 'control', 'other'] }, { front: 'Adobe Premiere Pro 2025' });

module.exports = { CASES: C, APPS, OPEN, FACTS, PEOPLE };
