'use strict';
// NAVBAT — egasi ketma-ket aytgan ishlarni yo‘qotmasdan, birin-ketin bajarish uchun.
//
// NEGA KERAK: ilgari bitta buyruq bajarilayotganda ikkinchisini aytib bo‘lmasdi — egasi
// javobni kutib o‘tirishi kerak edi. Mashina haydab turgan odam kutmaydi: u ketma-ket
// aytadi (“Sanjarga yoz kechikaman… ha aytgancha ertaga 9 ga eslatma qo‘y… Claude‘ga
// aytib shu kodni tuzat”). Ilova hammasini QABUL qilib, fonda birin-ketin bajarishi va
// har biri tugaganda ovozda qisqa xabar berishi kerak.
//
// NEGA SOF MANTIQ: bu fayl Electron‘ni ham, Mac‘ni ham, fayl tizimini ham bilmaydi.
// Mac‘da sinab bo‘lmaydi (ishlab chiqish Linux konteynerda), shuning uchun navbatning
// butun mantig‘i shu yerda — test uni to‘liq tekshiradi. Saqlash (disk) va ijro (Mac)
// chaqiruvchining ishi: `toJSON`/`fromJSON` va `next`/`done`/`fail`.
//
// VAQT: hech qayerda `Date.now()` ishlatilmaydi — konstruktorga berilgan `now()` olinadi.
// Sabab: 10 soniyalik takror oynasi va 24 soatlik eskirishni test boshqarishi kerak;
// `Date.now()` bilan bu testlar yoki sekin (24 soat kutish), yoki qaltis bo‘lardi.

// ---------- o‘zbekcha sonlar (ovozda aytish uchun) ----------
// Raqam emas, SO‘Z aytiladi: ovoz sintezatori “3” ni ruscha/inglizcha o‘qib yuborishi mumkin.
const NUM = ['', 'bir', 'ikki', 'uch', 'to‘rt', 'besh', 'olti', 'yetti', 'sakkiz', 'to‘qqiz', 'o‘n'];
const ORD = ['', 'birinchi', 'ikkinchi', 'uchinchi', 'to‘rtinchi', 'beshinchi', 'oltinchi', 'yettinchi', 'sakkizinchi', 'to‘qqizinchi', 'o‘ninchi'];
const NTASI = ['', 'biri', 'ikkisi', 'uchtasi', 'to‘rttasi', 'beshtasi', 'oltitasi', 'yettitasi', 'sakkiztasi', 'to‘qqiztasi', 'o‘ntasi'];
const num = (n) => NUM[n] || String(n);
const ord = (n) => ORD[n] || `${n}-`;
const ntasi = (n) => NTASI[n] || `${n} tasi`;

// Ish turining qisqa nomi — egasi “xabar”, “eslatma” deb tanishi uchun.
const KIND_LABEL = {
  message: 'xabar', send_message: 'xabar',
  reminder: 'eslatma', reminder_add: 'eslatma',
  note: 'eslatma yozuvi', note_add: 'eslatma yozuvi',
  calendar: 'kalendar', calendar_add: 'kalendar',
  claude: 'Claude‘ga topshiriq', claude_task: 'Claude‘ga topshiriq',
  screen: 'ekran ishi', file: 'fayl ishi', app: 'dastur',
  web: 'veb', system: 'tizim',
};

const STATES = new Set(['pending', 'running', 'done', 'failed', 'cancelled']);

const DEFAULTS = {
  maxAttempts: 3,                  // uchinchi urinishdan keyin ish MAJBURAN to‘xtaydi
  dupMs: 10000,                    // shu oyna ichida bir xil gap — aks-sado, qo‘shilmaydi
  staleMs: 24 * 60 * 60 * 1000,    // shundan oshgan bajarilmagan ish “eskirgan”
  handsFree: false,                // qo‘lsiz (mashina) rejimi — ekran kerak bo‘lgan ish oxiriga suriladi
};

function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
function words(s) { return String(s || '').trim().split(/\s+/).filter(Boolean).length; }

// Takrorni solishtirish uchun: katta-kichik harf va ortiqcha bo‘sh joy ahamiyatsiz
// (STT bir xil gapni ikki marta turlicha bo‘shliq bilan qaytarishi mumkin).
function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim(); }

function errText(e) {
  if (!e) return '';
  if (typeof e === 'string') return e.trim();
  if (e instanceof Error) return String(e.message || '').trim();
  if (typeof e === 'object' && e.error) return String(e.error).trim();
  return String(e).trim();
}

function shortSaid(said, maxWords = 3, maxChars = 26) {
  const w = String(said || '').trim().split(/\s+/).filter(Boolean).slice(0, maxWords);
  let s = w.join(' ');
  if (s.length > maxChars) s = s.slice(0, maxChars - 1).trim() + '…';
  return s;
}

/** Ovozda aytiladigan qisqa nom. `label` berilsa — aynan o‘sha (eng aniq). */
function labelOf(t) {
  if (!t) return 'ish';
  return (t.label && String(t.label).trim())
    || shortSaid(t.said)
    || KIND_LABEL[t.kind]
    || (t.kind && String(t.kind))
    || 'ish';
}

// Diskdan o‘qilgan yozuv ishonchsiz: maydonlar yo‘q yoki boshqa turda bo‘lishi mumkin
// (qo‘lda tahrirlangan fayl, eski versiya). Shuning uchun har bir yozuv normallashtiriladi,
// aks holda `t.attempts++` NaN berib ish abadiy qayta urinilardi.
function normTask(raw, i = 0) {
  const t = raw && typeof raw === 'object' ? raw : {};
  const n = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
  return {
    id: t.id != null && String(t.id) ? String(t.id) : `q0-${i + 1}`,
    said: String(t.said == null ? '' : t.said),
    kind: String(t.kind == null ? '' : t.kind),
    label: String(t.label == null ? '' : t.label),
    danger: !!t.danger,
    needsScreen: !!t.needsScreen,
    priority: t.priority === 'now' ? 'now' : 'normal',
    confirmed: t.danger ? !!t.confirmed : true,
    state: STATES.has(t.state) ? t.state : 'pending',
    attempts: Math.max(0, Math.trunc(n(t.attempts, 0))),
    at: n(t.at, 0),
    seq: Math.max(0, Math.trunc(n(t.seq, i + 1))),
    startedAt: n(t.startedAt, 0),
    endedAt: n(t.endedAt, 0),
    result: t.result === undefined ? null : t.result,
    error: String(t.error == null ? '' : t.error),
    stale: !!t.stale,
    meta: t.meta === undefined ? null : t.meta,
  };
}

class Queue {
  /**
   * @param {object} [o]
   * @param {Function} [o.now]          vaqt manbai (standart Date.now) — test uni boshqaradi
   * @param {number}   [o.maxAttempts]  nechta urinishdan keyin ish `failed` bo‘lib qoladi (3)
   * @param {number}   [o.dupMs]        takror oynasi (10000)
   * @param {number}   [o.staleMs]      eskirish chegarasi (24 soat)
   * @param {boolean}  [o.handsFree]    qo‘lsiz rejim — ekran kerak bo‘lgan ish oxiriga suriladi
   * @param {Function} [o.onCancel]     bajarilayotgan ish bekor qilinsa chaqiriladi (to‘xtatish signali)
   */
  constructor(o = {}) {
    const c = { ...DEFAULTS, ...o };
    this.now = typeof c.now === 'function' ? c.now : Date.now;
    this.maxAttempts = Math.max(1, Math.trunc(Number(c.maxAttempts) || DEFAULTS.maxAttempts));
    this.dupMs = Math.max(0, Number(c.dupMs) || 0);
    this.staleMs = Math.max(0, Number(c.staleMs) || 0);
    this.handsFree = !!c.handsFree;
    this.onCancel = typeof c.onCancel === 'function' ? c.onCancel : null;
    this.paused = !!c.paused;
    this.pauseReason = String(c.pauseReason || '');
    this._items = (Array.isArray(c.items) ? c.items : []).map(normTask);
    this._seq = Math.max(0, Math.trunc(Number(c.seq) || 0)) || this._items.reduce((m, t) => Math.max(m, t.seq), 0);
    this._n = Math.max(0, Math.trunc(Number(c.n) || 0)) || this._items.length;
  }

  // ---------- 1. qabul qilish ----------

  /**
   * Ishni navbatga qo‘shadi.
   * @param {object} task {id?, said, kind?, label?, danger?, needsScreen?, priority?, confirmed?, meta?}
   * @returns {object} qo‘shilsa {added:true, id, position, ahead, task}; aks holda {added:false, reason, existingId}
   *   `position` — navbatdagi o‘rni (1 = keyingi), `ahead` — oldida nechta ish bor.
   *   Shu ikkisi bilan ilova “uchinchi bo‘lib bajaraman” deb aytadi.
   */
  add(task = {}) {
    const at = this.now();
    const said = String(task.said == null ? '' : task.said);

    // Bir xil id — chaqiruvchining xatosi. Ustiga yozib yuborsak, eski ish jim yo‘qolardi,
    // shuning uchun ochiq rad etiladi.
    if (task.id != null && String(task.id)) {
      const same = this._items.find(t => t.id === String(task.id));
      if (same) return { added: false, reason: 'id_bor', existingId: same.id };
    }

    // Takror: mashina shovqinida aks-sado, yoki egasi o‘zi takrorlab yuborishi.
    const dup = this._findDup(said, at);
    if (dup) return { added: false, reason: 'takror', existingId: dup.id };

    const t = normTask({
      id: task.id != null && String(task.id) ? String(task.id) : this._newId(at),
      said,
      kind: task.kind,
      label: task.label,
      danger: !!task.danger,
      needsScreen: !!task.needsScreen,
      priority: task.priority,
      // Xavfli ish tasdiqsiz bajarilmaydi. Chaqiruvchi tasdiqni allaqachon olgan bo‘lsa
      // (egasi “ha, yubor” degan) `confirmed: true` beradi.
      confirmed: task.danger ? !!task.confirmed : true,
      state: 'pending',
      attempts: 0,
      at,
      seq: ++this._seq,
      meta: task.meta,
    });
    this._items.push(t);
    const ahead = this.aheadOf(t.id);
    return { added: true, id: t.id, position: ahead + 1, ahead, task: this._copy(t) };
  }

  _newId(at) { return `q${Math.trunc(at || 0).toString(36)}-${++this._n}`; }

  _findDup(said, at) {
    const n = norm(said);
    if (!n) return null;                 // bo‘sh matnli ishlar takror deb hisoblanmaydi
    for (let i = this._items.length - 1; i >= 0; i--) {
      const t = this._items[i];
      if (t.state === 'cancelled') continue;   // bekor qilingan ishni qayta aytish — haqiqiy yangi buyruq
      if (norm(t.said) !== n) continue;
      if (at - t.at <= this.dupMs) return t;
    }
    return null;
  }

  // ---------- 2. tartib ----------

  // Daraja: kichik — oldinroq.
  //  0 — `priority:'now'` (“shuni hozir qil”)
  //  1 — oddiy, kelgan tartibda
  //  2 — qo‘lsiz rejimda ekran kerak bo‘lgan ish: “to‘xtaganingizda qilaman”.
  // Nega 'now' ham 2-darajaga tushadi: mashina haydab turgan odam ekranga QARAY OLMAYDI,
  // ya’ni bu ishni “hozir” qilishning iloji yo‘q — uni oldinga olib chiqish faqat navbatni
  // qotirardi. Qo‘lsiz rejim o‘chganda bu ish o‘z FIFO o‘rniga qaytadi (tartib `seq` bo‘yicha).
  _rank(t) {
    if (this.handsFree && t.needsScreen) return 2;
    if (t.priority === 'now') return 0;
    return 1;
  }

  _cmp(a, b) {
    const ra = this._rank(a), rb = this._rank(b);
    if (ra !== rb) return ra - rb;
    const pa = a.priority === 'now' ? 0 : 1, pb = b.priority === 'now' ? 0 : 1;
    if (pa !== pb) return pa - pb;       // kechiktirilganlar ichida ham 'now' oldinda
    return a.seq - b.seq;                // qolganida — kelgan tartibda (FIFO)
  }

  /** Kutayotgan ishlar bajarilish tartibida (tasdiq kutayotganlar ham ichida). */
  order() { return this._items.filter(t => t.state === 'pending').sort((a, b) => this._cmp(a, b)); }

  _ready(t) {
    if (t.state !== 'pending') return false;
    if (t.danger && !t.confirmed) return false;        // tasdiqsiz bajarilmaydi
    if (t.attempts >= this.maxAttempts) return false;  // urinishlar tugagan
    return true;
  }

  /** Bajarishga tayyor ishlar, tartibda. */
  _readyList() { return this.order().filter(t => this._ready(t)); }

  /** Shu ishdan oldin nechta ish bajariladi (bajarilayotgani ham hisobda). */
  aheadOf(id) {
    const t = this._find(id);
    if (!t) return 0;
    if (t.state !== 'pending') return 0;
    const list = this.order();
    const idx = list.findIndex(x => x.id === t.id);
    return (idx < 0 ? 0 : idx) + (this.current() ? 1 : 0);
  }

  // ---------- 3. bajarish ----------

  /** Hozir bajarilayotgan ish (nusxa) yoki null. */
  current() {
    const t = this._items.find(x => x.state === 'running');
    return t ? this._copy(t) : null;
  }

  /**
   * Bajarishga tayyor ishni beradi va `running` holatiga o‘tkazadi.
   * Bir vaqtda faqat BITTA ish bajariladi: ikki ish bir vaqtda Mac‘ni boshqarsa
   * (fokus, klaviatura, kursor) bir-birini buzadi — matn boshqa oynaga yozilib ketardi.
   * Pauzada yoki tayyor ish bo‘lmasa — null.
   */
  next() {
    if (this.paused) return null;
    if (this._items.some(t => t.state === 'running')) return null;
    const list = this._readyList();
    if (!list.length) return null;
    const t = list[0];
    t.state = 'running';
    t.startedAt = this.now();
    t.attempts++;                        // urinish boshlanishida sanaladi: ilova ish ustida
                                         // yiqilsa ham hisob yo‘qolmaydi (aks holda cheksiz halqa)
    return this._copy(t);
  }

  /** Ish muvaffaqiyatli tugadi. */
  done(id, result) {
    const t = this._find(id);
    const bad = this._closed(t);
    if (bad) return bad;
    t.state = 'done';
    t.result = result === undefined ? null : result;
    t.error = '';
    t.endedAt = this.now();
    return { ok: true, state: 'done', task: this._copy(t) };
  }

  /**
   * Ish xato bilan tugadi. Urinish hisobi (`attempts`) oshadi.
   * Uchinchi urinishdan keyin ish `failed` bo‘lib QOLADI va majburan qayta urinilmaydi —
   * loyihada bu xato ilgari bo‘lgan: agent bir xil qadamni aylanib takrorlab qotib qolardi
   * (`lib/claude.js` LoopGuard shu sabab yozilgan). Navbat ham o‘sha xatoni qaytarmasligi kerak.
   */
  fail(id, err) {
    const t = this._find(id);
    const bad = this._closed(t);
    if (bad) return bad;
    t.error = errText(err);
    t.endedAt = this.now();
    if (t.attempts >= this.maxAttempts) {
      t.state = 'failed';
      return { ok: true, state: 'failed', willRetry: false, attempts: t.attempts, task: this._copy(t) };
    }
    t.state = 'pending';                 // yana urinamiz — lekin o‘z navbatida
    return { ok: true, state: 'pending', willRetry: true, attempts: t.attempts, task: this._copy(t) };
  }

  // done/fail faqat BAJARILAYOTGAN ish uchun. Tugagan yoki bekor qilingan ishni
  // “tugatish” — chaqiruvchining xatosi; jim qabul qilsak, bekor qilingan ish
  // “bajarildi” bo‘lib ovozda aytilardi (yolg‘on fakt).
  _closed(t) {
    if (!t) return { ok: false, reason: 'topilmadi' };
    if (t.state === 'cancelled') return { ok: false, reason: 'bekor', task: this._copy(t) };
    if (t.state === 'done' || t.state === 'failed') return { ok: false, reason: 'tugagan', task: this._copy(t) };
    if (t.state !== 'running') return { ok: false, reason: 'bajarilmayapti', task: this._copy(t) };
    return null;
  }

  // ---------- xavfli ish tasdig‘i ----------

  /** Tasdiq kutayotgan xavfli ishlar. */
  needsConfirm() { return this._items.filter(t => t.state === 'pending' && t.danger && !t.confirmed).map(t => this._copy(t)); }

  /** Egasi “ha” desa — tasdiq; “yo‘q” desa ish bekor qilinadi. */
  confirm(id, ok = true) {
    const t = this._find(id);
    if (!t) return { ok: false, reason: 'topilmadi' };
    if (t.state !== 'pending') return { ok: false, reason: 'kutmayapti', task: this._copy(t) };
    if (!ok) return { ...this.cancel(id), confirmed: false };
    t.confirmed = true;
    return { ok: true, confirmed: true, task: this._copy(t) };
  }

  // ---------- 5. internet uzilishi ----------

  /**
   * Navbatni to‘xtatib turish (internet uzildi, tunnel, qishloq — mashinada bu DOIMIY holat).
   * Ishlar YO‘QOLMAYDI: `next()` null qaytaradi, navbat o‘z joyida turadi.
   * Bajarilayotgan ishga tegilmaydi — u o‘zi tugaydi yoki xato beradi.
   */
  pause(reason = '') {
    this.paused = true;
    this.pauseReason = String(reason || '');
    return { ok: true, paused: true, reason: this.pauseReason };
  }

  resume() {
    this.paused = false;
    this.pauseReason = '';
    return { ok: true, paused: false };
  }

  /** Qo‘lsiz rejim yonishi/o‘chishi — tartib shu zahoti qayta hisoblanadi. */
  setHandsFree(on) { this.handsFree = !!on; return this.handsFree; }

  // ---------- 8. bekor qilish ----------

  /** “To‘xtat”, “bekor qil”. Bajarilayotgan ish bo‘lsa — `onCancel` signali beriladi. */
  cancel(id) {
    const t = this._find(id);
    if (!t) return { ok: false, reason: 'topilmadi' };
    if (t.state === 'cancelled') return { ok: false, reason: 'bekor', task: this._copy(t) };
    if (t.state === 'done' || t.state === 'failed') return { ok: false, reason: 'tugagan', task: this._copy(t) };
    const wasRunning = t.state === 'running';
    t.state = 'cancelled';
    t.endedAt = this.now();
    const copy = this._copy(t);
    // Signal: ijrochi (Mac tomoni) o‘z ishini to‘xtatadi. Xatosi navbatni buzmasligi kerak.
    if (wasRunning && this.onCancel) { try { this.onCancel(copy); } catch (_) {} }
    return { ok: true, wasRunning, task: copy };
  }

  /** Hammasini bekor qilish — “hammasini to‘xtat”. Tugagan ishlarga tegilmaydi. */
  cancelAll() {
    const live = this._items.filter(t => t.state === 'pending' || t.state === 'running');
    let n = 0, wasRunning = false;
    for (const t of live) {
      const r = this.cancel(t.id);
      if (r.ok) { n++; if (r.wasRunning) wasRunning = true; }
    }
    return { ok: true, cancelled: n, wasRunning };
  }

  // ---------- 9. holat ----------

  status() {
    const by = (st) => this._items.filter(t => t.state === st).length;
    const stale = this.staleItems().length;
    return {
      pending: by('pending'),
      running: by('running'),
      done: by('done'),
      failed: by('failed'),
      cancelled: by('cancelled'),
      stale,
      paused: this.paused,
      pauseReason: this.pauseReason,
      handsFree: this.handsFree,
      current: this.current(),
      items: this._items.slice().sort((a, b) => a.seq - b.seq).map(t => this._copy(t)),
    };
  }

  get(id) { const t = this._find(id); return t ? this._copy(t) : null; }
  items() { return this._items.slice().sort((a, b) => a.seq - b.seq).map(t => this._copy(t)); }

  // ---------- 10. ovozda aytish ----------

  /**
   * “Nima qilyapsan?” savoliga javob. Ovoz uchun — qisqa (~30 so‘z).
   * Ro‘yxat egasi AYTGAN tartibda (seq), chunki u shu tartibda eslaydi; bajarilish tartibi
   * boshqa bo‘lishi mumkin (qo‘lsiz rejimda ekran ishi oxiriga surilgan).
   */
  summarize(opts = {}) {
    const maxItems = Math.max(1, Math.trunc(Number(opts.maxItems) || 3));
    const maxWords = Math.max(8, Math.trunc(Number(opts.maxWords) || 30));
    const cur = this.current();
    const live = this._items
      .filter(t => t.state === 'pending' || t.state === 'running')
      .sort((a, b) => a.seq - b.seq);
    const n = live.length;
    if (!n) {
      if (this.paused) return `Navbat bo‘sh. To‘xtab turdim${this.pauseReason ? ': ' + this.pauseReason : ''}.`;
      return 'Navbat bo‘sh — hozir hech narsa qilmayapman.';
    }
    const head = n === 1 ? 'Bitta ish navbatda' : `${cap(num(n))} ish navbatda`;
    const tail = () => {
      if (cur) {
        const idx = live.findIndex(t => t.id === cur.id) + 1;
        return ` Hozir ${ord(idx)}sini qilyapman.`;
      }
      if (this.paused) return ` To‘xtab turdim${this.pauseReason ? ': ' + this.pauseReason : ''}.`;
      return ' Hali boshlamadim.';
    };
    const build = (show) => {
      const labels = live.slice(0, show).map(labelOf);
      const rest = n - show;
      return `${head}: ${labels.join(', ')}${rest > 0 ? ` va yana ${rest} ta` : ''}.${tail()}`;
    };
    // Ovoz uchun uzun matn yaramaydi: egasi tinglab tugatguncha yo‘l burilib ketadi.
    // Chegaradan oshsa ro‘yxat qisqaradi, soni esa “va yana N ta” bo‘lib QOLADI — jim yo‘qolmaydi.
    let show = Math.min(maxItems, n);
    let out = build(show);
    while (words(out) > maxWords && show > 1) out = build(--show);
    return out;
  }

  /**
   * Tugagan ishlar haqida. YOLG‘ON AYTMAYDI: bajarilmaganini aniq nomi va sababi bilan aytadi
   * (loyihaning asosiy qoidasi — bajarilmagan ishni “bajardim” demaslik).
   */
  summarizeDone(opts = {}) {
    const maxItems = Math.max(1, Math.trunc(Number(opts.maxItems) || 2));
    const done = this._items.filter(t => t.state === 'done');
    const failed = this._items.filter(t => t.state === 'failed').sort((a, b) => a.seq - b.seq);
    const cancelled = this._items.filter(t => t.state === 'cancelled');
    if (!done.length && !failed.length && !cancelled.length) return 'Hali hech narsa tugamadi.';
    const parts = [];
    if (done.length) parts.push(`${ntasi(done.length)} bajarildi`);
    if (failed.length) {
      const show = failed.slice(0, maxItems)
        .map(t => `${labelOf(t)}${t.error ? ' — ' + t.error.replace(/\.$/, '') : ''}`);
      const rest = failed.length - show.length;
      parts.push(`${ntasi(failed.length)} bajarilmadi: ${show.join('; ')}${rest > 0 ? ` va yana ${rest} ta` : ''}`);
    }
    if (cancelled.length) parts.push(`${ntasi(cancelled.length)} bekor qilindi`);
    return cap(parts.join(', ')) + '.';
  }

  // ---------- 12. eskirish ----------

  /**
   * 24 soatdan oshgan, hali bajarilmagan ishlar. Jim yo‘qotib yuborilmaydi — belgilanadi,
   * shunda ilova “kechagi topshiriqni hali bajarmaganman, kerakmi?” deb SO‘RAY oladi.
   * Ish navbatdan chiqarilmaydi: egasi “ha” desa, o‘z o‘rnida bajariladi.
   */
  staleItems() {
    const t0 = this.now();
    const out = [];
    for (const t of this._items) {
      if (t.state !== 'pending') continue;
      const old = this.staleMs > 0 && (t0 - t.at) > this.staleMs;
      t.stale = old;
      if (old) out.push(t);
    }
    return out.sort((a, b) => a.seq - b.seq).map(t => this._copy(t));
  }

  /** Eskirgan ishlar haqida ovozli savol. Hech narsa eskirmagan bo‘lsa — bo‘sh satr (jim). */
  summarizeStale(opts = {}) {
    const maxItems = Math.max(1, Math.trunc(Number(opts.maxItems) || 2));
    const st = this.staleItems();
    if (!st.length) return '';
    const show = st.slice(0, maxItems).map(labelOf);
    const rest = st.length - show.length;
    const head = st.length === 1 ? 'Kechadan qolgan bitta ish bor' : `Kechadan qolgan ${num(st.length)} ish bor`;
    return `${head}: ${show.join(', ')}${rest > 0 ? ` va yana ${rest} ta` : ''}. Hali kerakmi?`;
  }

  // ---------- 6. saqlash ----------

  /** Diskka yozish uchun sof obyekt (lib/store.js uslubida JSON). */
  toJSON() {
    return {
      v: 1,
      savedAt: this.now(),
      paused: this.paused,
      pauseReason: this.pauseReason,
      handsFree: this.handsFree,
      seq: this._seq,
      n: this._n,
      items: this._items.slice().sort((a, b) => a.seq - b.seq).map(t => ({ ...t })),
    };
  }

  /**
   * Diskdagi holatdan navbatni tiklash. Ilova yopilib qayta ochilsa navbat yo‘qolmaydi.
   * `now`/`onCancel` kabi FUNKSIYALAR JSON‘da saqlanmaydi — ularni `opts` orqali qayta beriladi.
   */
  static fromJSON(obj, opts = {}) {
    const o = obj && typeof obj === 'object' ? obj : {};
    const q = new Queue({
      paused: !!o.paused,
      pauseReason: o.pauseReason,
      handsFree: o.handsFree,
      seq: o.seq,
      n: o.n,
      ...opts,                                     // chaqiruvchi (now, onCancel, handsFree…) ustun
      items: Array.isArray(o.items) ? o.items : [],
    });
    q._restore();
    return q;
  }

  // Qayta ochilganda `running` holatida qolgan ish ASLIDA bajarilmagan: ilova o‘rtada yopilgan.
  // Shuning uchun u `pending` ga qaytadi — lekin `attempts` SAQLANADI, aks holda ilovani
  // yiqitadigan ish har ochilishda qaytadan urinilib cheksiz halqa bo‘lardi.
  _restore() {
    for (const t of this._items) {
      if (t.state !== 'running') continue;
      t.startedAt = 0;
      if (t.attempts >= this.maxAttempts) {
        t.state = 'failed';
        t.endedAt = this.now();
        // Asl sabab (bor bo'lsa) SAQLANADI — egasi nega bajarilmaganini eshitishi kerak;
        // ustiga nega boshqa urinilmasligi qo'shiladi.
        const why = `ilova ${t.attempts} marta shu ishda yopilib qoldi — qayta urinilmaydi`;
        t.error = t.error ? `${t.error}; ${why}` : why;
      } else {
        t.state = 'pending';
      }
    }
    return this;
  }

  // ---------- ichki ----------

  _find(id) { return this._items.find(t => t.id === String(id)) || null; }
  // Nusxa: tashqaridan o‘zgartirish navbatning ichki holatini buzmasligi uchun.
  _copy(t) { return { ...t }; }
}

module.exports = { Queue };
