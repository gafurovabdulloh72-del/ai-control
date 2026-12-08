// NAVBAT (lib/queue.js) — egasi ketma-ket aytgan ishlar yo‘qolmasligi va birin-ketin
// bajarilishi. Mashina haydab turgan odam kutib o‘tirmaydi: aytadi, ketaveradi.
//
// Nega shu test MUHIM: navbat mantig‘ida ikkita “qimmat” xato bor —
//   (1) cheksiz qayta urinish (loyihada ilgari bo‘lgan: LoopGuard shu sabab yozilgan),
//   (2) jim yo‘qolgan ish (egasi aytdi, ilova “bo‘ldi” dedi, hech narsa qilinmadi).
// Ikkisi ham shu yerda qo‘riqlanadi. Vaqt `now()` orqali boshqariladi — 24 soatlik
// eskirishni va 10 soniyalik takror oynasini haqiqiy soat bilan sinab bo‘lmaydi.
const assert = require('assert');
const { Queue } = require('../lib/queue');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); console.log('  ok   ' + name); pass++; }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + e.message); fail++; }
}

// Boshqariladigan soat: `clock.t` ni qo‘lda suramiz.
function clock(start = 1_700_000_000_000) {
  const c = { t: start, now: () => c.t, tick: (ms) => (c.t += ms) };
  return c;
}
const Q = (o = {}) => { const c = clock(o.start); return { q: new Queue({ now: c.now, ...o }), c }; };
const SOAT = 3600 * 1000;

console.log('\n1. add(): qabul qilish, o‘rin va oldidagi ishlar soni');

t('add() id, o‘rin va ahead qaytaradi', () => {
  const { q } = Q();
  const r = q.add({ said: 'Sanjarga yoz' });
  assert.strictEqual(r.added, true);
  assert.ok(r.id, 'id yo‘q');
  assert.strictEqual(r.position, 1);
  assert.strictEqual(r.ahead, 0);
});

t('id berilmasa o‘zi yaratadi va takrorlanmaydi', () => {
  const { q } = Q();
  const a = q.add({ said: 'bir' }).id;
  const b = q.add({ said: 'ikki' }).id;
  assert.notStrictEqual(a, b);
  assert.ok(/\S/.test(a) && /\S/.test(b));
});

t('berilgan id saqlanadi', () => {
  const { q } = Q();
  const r = q.add({ id: 'ish-7', said: 'eslatma qo‘y' });
  assert.strictEqual(r.id, 'ish-7');
  assert.strictEqual(q.get('ish-7').said, 'eslatma qo‘y');
});

t('uchinchi bo‘lib qo‘shilgan ish: ahead 2, position 3', () => {
  const { q } = Q();
  q.add({ said: 'bir' });
  q.add({ said: 'ikki' });
  q.next();                                   // birinchisi bajarilyapti
  const r = q.add({ said: 'uch' });
  assert.strictEqual(r.ahead, 2, 'oldida ikki ish bo‘lishi kerak (bajarilayotgani + kutayotgani)');
  assert.strictEqual(r.position, 3);
});

t('bir xil id ikkinchi marta qabul qilinmaydi', () => {
  const { q } = Q();
  q.add({ id: 'x', said: 'bir' });
  const r = q.add({ id: 'x', said: 'butunlay boshqa gap' });
  assert.strictEqual(r.added, false);
  assert.strictEqual(r.reason, 'id_bor');
  assert.strictEqual(r.existingId, 'x');
  assert.strictEqual(q.status().pending, 1, 'ustiga yozib yuborilgan');
});

console.log('\n2. Tartib: FIFO, “hozir”, ekran kerak bo‘lgan ish, xavfli ish');

t('oddiy holda kelgan tartibda (FIFO)', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' });
  q.add({ id: 'b', said: 'ikki' });
  q.add({ id: 'c', said: 'uch' });
  assert.deepStrictEqual(q.order().map(x => x.id), ['a', 'b', 'c']);
});

t('priority "now" oldinga o‘tadi', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' });
  q.add({ id: 'b', said: 'ikki' });
  q.add({ id: 'shosh', said: 'tezda', priority: 'now' });
  assert.deepStrictEqual(q.order().map(x => x.id), ['shosh', 'a', 'b']);
  assert.strictEqual(q.next().id, 'shosh');
});

t('qo‘lsiz rejimda ekran kerak bo‘lgan ish OXIRIGA suriladi', () => {
  const { q } = Q({ handsFree: true });
  q.add({ id: 'ekran', said: 'skrinshotni ko‘rsat', needsScreen: true });
  q.add({ id: 'xabar', said: 'Sanjarga yoz' });
  assert.deepStrictEqual(q.order().map(x => x.id), ['xabar', 'ekran']);
  assert.strictEqual(q.next().id, 'xabar');
});

t('qo‘lsiz rejim O‘CHIQ bo‘lsa ekran ishi o‘z tartibida qoladi', () => {
  const { q } = Q({ handsFree: false });
  q.add({ id: 'ekran', said: 'skrinshot', needsScreen: true });
  q.add({ id: 'xabar', said: 'yoz' });
  assert.deepStrictEqual(q.order().map(x => x.id), ['ekran', 'xabar']);
});

t('setHandsFree(false) ekran ishini o‘z FIFO o‘rniga qaytaradi', () => {
  const { q } = Q({ handsFree: true });
  q.add({ id: 'ekran', said: 'skrinshot', needsScreen: true });
  q.add({ id: 'xabar', said: 'yoz' });
  assert.deepStrictEqual(q.order().map(x => x.id), ['xabar', 'ekran']);
  q.setHandsFree(false);
  assert.deepStrictEqual(q.order().map(x => x.id), ['ekran', 'xabar'], 'to‘xtagach ekran ishi o‘z joyiga qaytmadi');
});

t('qo‘lsizda "now" bo‘lsa ham ekran ishi oldinga chiqmaydi', () => {
  const { q } = Q({ handsFree: true });
  q.add({ id: 'ekran', said: 'ekranni ko‘rsat', needsScreen: true, priority: 'now' });
  q.add({ id: 'xabar', said: 'yoz' });
  assert.strictEqual(q.next().id, 'xabar', 'mashinada ekranga qaray olmaydi — "hozir" ham mumkin emas');
});

t('danger:true ish tasdiqsiz BAJARILMAYDI', () => {
  const { q } = Q();
  q.add({ id: 'ochir', said: 'hammasini o‘chir', danger: true });
  assert.strictEqual(q.next(), null, 'tasdiqsiz bajarilib ketdi');
  assert.strictEqual(q.needsConfirm().length, 1);
  assert.strictEqual(q.needsConfirm()[0].id, 'ochir');
});

t('tasdiqlangan xavfli ish bajariladi', () => {
  const { q } = Q();
  q.add({ id: 'ochir', said: 'o‘chir', danger: true });
  assert.strictEqual(q.confirm('ochir').ok, true);
  assert.strictEqual(q.next().id, 'ochir');
});

t('tasdiq kutayotgan xavfli ish navbatni qotirmaydi', () => {
  const { q } = Q();
  q.add({ id: 'ochir', said: 'o‘chir', danger: true });
  q.add({ id: 'xabar', said: 'yoz' });
  assert.strictEqual(q.next().id, 'xabar', 'xavfli ish keyingilarini to‘sib qo‘ygan');
});

t('confirm(id, false) ishni bekor qiladi', () => {
  const { q } = Q();
  q.add({ id: 'ochir', said: 'o‘chir', danger: true });
  q.confirm('ochir', false);
  assert.strictEqual(q.get('ochir').state, 'cancelled');
  assert.strictEqual(q.next(), null);
});

t('confirmed:true bilan kelgan xavfli ish darhol tayyor', () => {
  const { q } = Q();
  q.add({ id: 'yub', said: 'xabarni yubor', danger: true, confirmed: true });
  assert.strictEqual(q.needsConfirm().length, 0);
  assert.strictEqual(q.next().id, 'yub');
});

console.log('\n3. next(): bir vaqtda faqat bitta ish');

t('next() ishni running holatiga o‘tkazadi', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' });
  const t1 = q.next();
  assert.strictEqual(t1.id, 'a');
  assert.strictEqual(t1.state, 'running');
  assert.strictEqual(q.current().id, 'a');
});

t('ikkinchi next() null — parallel bajarilmaydi', () => {
  const { q } = Q();
  q.add({ said: 'bir' });
  q.add({ said: 'ikki' });
  assert.ok(q.next());
  assert.strictEqual(q.next(), null, 'ikki ish bir vaqtda Mac‘ni boshqarib bir-birini buzardi');
  assert.strictEqual(q.status().running, 1);
});

t('bo‘sh navbatda next() null', () => {
  const { q } = Q();
  assert.strictEqual(q.next(), null);
});

t('tugagach keyingisi beriladi', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' });
  q.add({ id: 'b', said: 'ikki' });
  q.done(q.next().id, { ok: true });
  assert.strictEqual(q.next().id, 'b');
});

t('next() urinish hisobini oshiradi', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' });
  assert.strictEqual(q.next().attempts, 1);
});

console.log('\n4. done()/fail(): qayta urinish va uchinchidan keyin to‘xtash');

t('done() natijani saqlaydi', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' });
  q.next();
  const r = q.done('a', { sent: true });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(q.get('a').state, 'done');
  assert.deepStrictEqual(q.get('a').result, { sent: true });
});

t('fail() ishni qayta urinish uchun pending ga qaytaradi', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' });
  q.next();
  const r = q.fail('a', 'internet yo‘q');
  assert.strictEqual(r.willRetry, true);
  assert.strictEqual(r.attempts, 1);
  assert.strictEqual(q.get('a').state, 'pending');
  assert.strictEqual(q.get('a').error, 'internet yo‘q');
});

t('uchinchi urinishdan keyin ish failed bo‘lib QOLADI', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' });
  for (let i = 1; i <= 3; i++) {
    const got = q.next();
    assert.ok(got, `${i}-urinish berilmadi`);
    assert.strictEqual(got.attempts, i);
    q.fail('a', 'papka topilmadi');
  }
  assert.strictEqual(q.get('a').state, 'failed');
  assert.strictEqual(q.next(), null, 'cheksiz halqa: failed ish yana urinilyapti');
});

t('failed ishdan keyin navbat davom etadi', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' });
  q.add({ id: 'b', said: 'ikki' });
  for (let i = 0; i < 3; i++) { q.next(); q.fail('a', 'xato'); }
  assert.strictEqual(q.next().id, 'b');
});

t('fail() xato matnini Error obyektidan ham oladi', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' });
  q.next();
  q.fail('a', new Error('Claude kaliti yo‘q'));
  assert.strictEqual(q.get('a').error, 'Claude kaliti yo‘q');
});

t('bajarilmayotgan ishni done qilish rad etiladi', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' });
  const r = q.done('a');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'bajarilmayapti');
  assert.strictEqual(q.get('a').state, 'pending');
});

t('yo‘q ishni done/fail qilish — topilmadi', () => {
  const { q } = Q();
  assert.strictEqual(q.done('yoq').reason, 'topilmadi');
  assert.strictEqual(q.fail('yoq', 'x').reason, 'topilmadi');
});

t('tugagan ishni ikkinchi marta tugatib bo‘lmaydi', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' });
  q.next(); q.done('a');
  assert.strictEqual(q.done('a').reason, 'tugagan');
  assert.strictEqual(q.fail('a', 'x').reason, 'tugagan');
});

console.log('\n5. pause()/resume(): internet uzilishi');

t('pauzada next() null, ishlar YO‘QOLMAYDI', () => {
  const { q } = Q();
  q.add({ said: 'bir' });
  q.add({ said: 'ikki' });
  q.pause('internet yo‘q');
  assert.strictEqual(q.next(), null);
  assert.strictEqual(q.status().pending, 2);
  assert.strictEqual(q.status().paused, true);
  assert.strictEqual(q.status().pauseReason, 'internet yo‘q');
});

t('resume() dan keyin navbat davom etadi', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' });
  q.pause('tunnel');
  assert.strictEqual(q.next(), null);
  q.resume();
  assert.strictEqual(q.status().paused, false);
  assert.strictEqual(q.next().id, 'a');
});

t('pause bajarilayotgan ishga tegmaydi', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' });
  q.next();
  q.pause('internet yo‘q');
  assert.strictEqual(q.current().id, 'a', 'bajarilayotgan ish uzilib ketdi');
  assert.strictEqual(q.done('a').ok, true, 'pauzada tugagan ish qabul qilinmadi');
});

t('pauza tartibni buzmaydi', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' });
  q.add({ id: 'b', said: 'ikki' });
  q.pause('yo‘lda');
  q.add({ id: 'c', said: 'uch' });
  q.resume();
  assert.deepStrictEqual(q.order().map(x => x.id), ['a', 'b', 'c']);
});

console.log('\n6. toJSON()/fromJSON(): ilova yopilib qayta ochilsa');

t('saqlab-qayta o‘qiganda ishlar va tartib saqlanadi', () => {
  const { q, c } = Q();
  q.add({ id: 'a', said: 'bir' });
  q.add({ id: 'b', said: 'ikki' });
  const saved = JSON.parse(JSON.stringify(q.toJSON()));
  const q2 = Queue.fromJSON(saved, { now: c.now });
  assert.deepStrictEqual(q2.order().map(x => x.id), ['a', 'b']);
  assert.strictEqual(q2.get('a').said, 'bir');
});

t('running holatida qolgan ish pending ga qaytadi, attempts saqlanadi', () => {
  const { q, c } = Q();
  q.add({ id: 'a', said: 'bir' });
  q.next();                                 // attempts = 1, keyin ilova yopildi
  const q2 = Queue.fromJSON(JSON.parse(JSON.stringify(q.toJSON())), { now: c.now });
  const a = q2.get('a');
  assert.strictEqual(a.state, 'pending', 'bajarilmagan ish "running" bo‘lib qotib qoldi');
  assert.strictEqual(a.attempts, 1, 'urinish hisobi yo‘qolgan — cheksiz qayta urinish xavfi');
  assert.strictEqual(q2.status().running, 0);
});

t('urinishlari tugagan ish qayta ochilganda failed bo‘ladi', () => {
  const { q, c } = Q();
  q.add({ id: 'a', said: 'ilovani yiqitadigan ish' });
  for (let i = 0; i < 2; i++) { q.next(); q.fail('a', 'xato'); }
  q.next();                                 // 3-urinish boshlandi va ilova yopildi
  const q2 = Queue.fromJSON(JSON.parse(JSON.stringify(q.toJSON())), { now: c.now });
  assert.strictEqual(q2.get('a').state, 'failed');
  assert.ok(/qayta urinilmaydi/.test(q2.get('a').error), 'sabab aytilmagan');
  assert.strictEqual(q2.next(), null);
});

t('tugagan va xato bergan ishlar ham saqlanadi', () => {
  const { q, c } = Q();
  q.add({ id: 'a', said: 'bir' }); q.next(); q.done('a', 'bo‘ldi');
  q.add({ id: 'b', said: 'ikki' });
  for (let i = 0; i < 3; i++) { q.next(); q.fail('b', 'papka topilmadi'); }
  const q2 = Queue.fromJSON(JSON.parse(JSON.stringify(q.toJSON())), { now: c.now });
  const st = q2.status();
  assert.strictEqual(st.done, 1);
  assert.strictEqual(st.failed, 1);
  assert.strictEqual(q2.get('b').error, 'papka topilmadi');
});

t('pauza holati saqlanadi va opts bilan bekor qilinadi', () => {
  const { q, c } = Q();
  q.add({ id: 'a', said: 'bir' });
  q.pause('internet yo‘q');
  const saved = JSON.parse(JSON.stringify(q.toJSON()));
  assert.strictEqual(Queue.fromJSON(saved, { now: c.now }).status().paused, true);
  const q3 = Queue.fromJSON(saved, { now: c.now, paused: false });
  assert.strictEqual(q3.status().paused, false, 'internet qaytgach pauzani ochib bo‘lmadi');
  assert.strictEqual(q3.next().id, 'a');
});

t('funksiyalar (now, onCancel) opts orqali qayta ulanadi', () => {
  const { q, c } = Q();
  q.add({ id: 'a', said: 'bir' });
  let signal = null;
  const q2 = Queue.fromJSON(JSON.parse(JSON.stringify(q.toJSON())), { now: c.now, onCancel: (t2) => { signal = t2.id; } });
  q2.next();
  q2.cancel('a');
  assert.strictEqual(signal, 'a', 'to‘xtatish signali ulanmagan');
});

t('buzuq/bo‘sh saqlangan holatdan yiqilmaydi', () => {
  const { c } = Q();
  const q1 = Queue.fromJSON(null, { now: c.now });
  assert.strictEqual(q1.status().pending, 0);
  const q2 = Queue.fromJSON({ items: [{ said: 'bir', attempts: 'xxx', state: 'allambalo' }] }, { now: c.now });
  const a = q2.items()[0];
  assert.strictEqual(a.state, 'pending');
  assert.strictEqual(a.attempts, 0, 'NaN urinish hisobi cheksiz halqa berardi');
  assert.ok(q2.next());
});

t('qayta o‘qilgan navbatga qo‘shilgan yangi ish id si takrorlanmaydi', () => {
  const { q, c } = Q();
  q.add({ said: 'bir' });
  q.add({ said: 'ikki' });
  const q2 = Queue.fromJSON(JSON.parse(JSON.stringify(q.toJSON())), { now: c.now });
  const r = q2.add({ said: 'uch' });
  const ids = q2.items().map(x => x.id);
  assert.strictEqual(new Set(ids).size, ids.length, 'id takrorlandi');
  assert.strictEqual(r.position, 3);
});

console.log('\n7. Takror: 10 soniya ichida bir xil gap');

t('10 soniya ichida bir xil said qo‘shilmaydi', () => {
  const { q, c } = Q();
  const first = q.add({ said: 'Sanjarga yoz kechikaman' });
  c.tick(3000);
  const r = q.add({ said: 'Sanjarga yoz kechikaman' });
  assert.strictEqual(r.added, false);
  assert.strictEqual(r.reason, 'takror');
  assert.strictEqual(r.existingId, first.id);
  assert.strictEqual(q.status().pending, 1);
});

t('10 soniyadan keyin o‘sha gap yangi ish bo‘ladi', () => {
  const { q, c } = Q();
  q.add({ said: 'eslatma qo‘y' });
  c.tick(10001);
  assert.strictEqual(q.add({ said: 'eslatma qo‘y' }).added, true);
  assert.strictEqual(q.status().pending, 2);
});

t('katta-kichik harf va ortiqcha bo‘shliq takrorni yashirmaydi', () => {
  const { q, c } = Q();
  q.add({ said: 'Sanjarga  yoz' });
  c.tick(1000);
  assert.strictEqual(q.add({ said: 'sanjarga yoz' }).reason, 'takror');
});

t('boshqa gap takror emas', () => {
  const { q, c } = Q();
  q.add({ said: 'Sanjarga yoz' });
  c.tick(500);
  assert.strictEqual(q.add({ said: 'eslatma qo‘y' }).added, true);
});

t('bekor qilingan ishni qayta aytish mumkin', () => {
  const { q, c } = Q();
  const a = q.add({ said: 'xabar yubor' });
  q.cancel(a.id);
  c.tick(1000);
  assert.strictEqual(q.add({ said: 'xabar yubor' }).added, true, 'bekor qilingandan keyin ham "takror" deyilyapti');
});

t('bo‘sh said takror deb hisoblanmaydi', () => {
  const { q } = Q();
  assert.strictEqual(q.add({ kind: 'reminder' }).added, true);
  assert.strictEqual(q.add({ kind: 'reminder' }).added, true);
});

console.log('\n8. cancel()/cancelAll(): “to‘xtat”, “bekor qil”');

t('cancel() kutayotgan ishni bekor qiladi', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' });
  assert.strictEqual(q.cancel('a').ok, true);
  assert.strictEqual(q.get('a').state, 'cancelled');
  assert.strictEqual(q.next(), null);
});

t('bajarilayotgan ish bekor qilinsa onCancel signali keladi', () => {
  const c = clock();
  let got = null;
  const q = new Queue({ now: c.now, onCancel: (t2) => { got = t2; } });
  q.add({ id: 'a', said: 'uzoq ish' });
  q.next();
  const r = q.cancel('a');
  assert.strictEqual(r.wasRunning, true);
  assert.ok(got && got.id === 'a', 'to‘xtatish signali berilmadi');
});

t('kutayotgan ishni bekor qilishda onCancel chaqirilmaydi', () => {
  const c = clock();
  let n = 0;
  const q = new Queue({ now: c.now, onCancel: () => { n++; } });
  q.add({ id: 'a', said: 'bir' });
  q.cancel('a');
  assert.strictEqual(n, 0);
});

t('onCancel ichidagi xato navbatni buzmaydi', () => {
  const c = clock();
  const q = new Queue({ now: c.now, onCancel: () => { throw new Error('ijrochi yiqildi'); } });
  q.add({ id: 'a', said: 'bir' });
  q.add({ id: 'b', said: 'ikki' });
  q.next();
  assert.strictEqual(q.cancel('a').ok, true);
  assert.strictEqual(q.next().id, 'b');
});

t('cancelAll() kutayotgan va bajarilayotganni to‘xtatadi, tugaganiga tegmaydi', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' }); q.next(); q.done('a');
  q.add({ id: 'b', said: 'ikki' });
  q.add({ id: 'c', said: 'uch' });
  q.next();                                  // b bajarilyapti
  const r = q.cancelAll();
  assert.strictEqual(r.cancelled, 2);
  assert.strictEqual(r.wasRunning, true);
  assert.strictEqual(q.get('a').state, 'done');
  assert.strictEqual(q.status().cancelled, 2);
  assert.strictEqual(q.next(), null);
});

t('tugagan ishni bekor qilib bo‘lmaydi', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' }); q.next(); q.done('a');
  const r = q.cancel('a');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'tugagan');
});

t('bekor qilingan ishni tugatish — “bajardim” deb aytilmaydi', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' });
  q.next();
  q.cancel('a');
  const r = q.done('a', 'bo‘ldi');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'bekor');
  assert.strictEqual(q.get('a').state, 'cancelled');
  assert.strictEqual(q.get('a').result, null, 'bekor qilingan ishga natija yozilib qolgan');
});

t('yo‘q ishni bekor qilish — topilmadi', () => {
  const { q } = Q();
  assert.strictEqual(q.cancel('yoq').reason, 'topilmadi');
});

console.log('\n9. status()');

t('status() barcha maydonlarni beradi', () => {
  const { q } = Q();
  const st = q.status();
  for (const k of ['pending', 'running', 'done', 'failed', 'paused', 'items']) {
    assert.ok(k in st, `status() da "${k}" yo‘q`);
  }
  assert.deepStrictEqual([st.pending, st.running, st.done, st.failed], [0, 0, 0, 0]);
  assert.deepStrictEqual(st.items, []);
});

t('status() har holatni to‘g‘ri sanaydi', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' }); q.next(); q.done('a');
  q.add({ id: 'b', said: 'ikki' });
  for (let i = 0; i < 3; i++) { q.next(); q.fail('b', 'xato'); }
  q.add({ id: 'c', said: 'uch' });
  q.add({ id: 'd', said: 'to‘rt' });
  q.add({ id: 'e', said: 'besh' });
  q.next();                                  // c bajarilyapti
  q.cancel('e');
  const st = q.status();
  assert.deepStrictEqual(
    { p: st.pending, r: st.running, d: st.done, f: st.failed, c: st.cancelled },
    { p: 1, r: 1, d: 1, f: 1, c: 1 });
  assert.strictEqual(st.items.length, 5);
  assert.strictEqual(st.current.id, 'c');
});

t('status().items egasi aytgan tartibda', () => {
  const { q } = Q({ handsFree: true });
  q.add({ id: 'ekran', said: 'skrinshot', needsScreen: true });
  q.add({ id: 'xabar', said: 'yoz' });
  assert.deepStrictEqual(q.status().items.map(x => x.id), ['ekran', 'xabar']);
});

t('status() nusxa beradi — tashqaridan o‘zgartirish navbatni buzmaydi', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' });
  const st = q.status();
  st.items[0].state = 'done';
  assert.strictEqual(q.get('a').state, 'pending');
});

console.log('\n10. summarize(): “nima qilyapsan?”');

t('uchta ishning qisqa hisoboti va qaysi biri bajarilyapti', () => {
  const { q } = Q({ handsFree: true });
  q.add({ said: 'skrinshotni ko‘rsat', label: 'Sanjarga xabar', needsScreen: true });
  q.add({ said: 'ertaga 9 ga eslatma qo‘y', label: 'eslatma' });
  q.add({ said: 'Claude‘ga aytib kodni tuzat', label: 'Claude‘ga topshiriq' });
  q.next();                                  // ekran ishi surildi → ikkinchisi bajarilyapti
  const s = q.summarize();
  assert.ok(/^Uch ish navbatda:/.test(s), s);
  assert.ok(/Sanjarga xabar, eslatma, Claude‘ga topshiriq/.test(s), s);
  assert.ok(/Hozir ikkinchisini qilyapman/.test(s), s);
});

t('bitta ish — “bitta” deyiladi', () => {
  const { q } = Q();
  q.add({ said: 'eslatma qo‘y', label: 'eslatma' });
  assert.ok(/^Bitta ish navbatda: eslatma\./.test(q.summarize()), q.summarize());
});

t('bo‘sh navbat: hech narsa qilmayapman', () => {
  const { q } = Q();
  assert.ok(/Navbat bo‘sh/.test(q.summarize()));
});

t('ishlar ko‘p bo‘lsa “va yana N ta”', () => {
  const { q } = Q();
  for (let i = 1; i <= 6; i++) q.add({ said: `ish ${i}`, label: `ish ${i}` });
  const s = q.summarize();
  assert.ok(/va yana 3 ta/.test(s), s);
  assert.ok(/^Olti ish navbatda/.test(s), s);
});

t('ovoz uchun qisqa: ~30 so‘zdan oshmaydi', () => {
  const { q } = Q();
  for (let i = 1; i <= 5; i++) q.add({ said: `ish ${i}`, label: `juda uzun nomli topshiriq raqam ${i}` });
  const s = q.summarize();
  assert.ok(s.trim().split(/\s+/).length <= 30, 'uzun: ' + s);
  assert.ok(/va yana/.test(s), 'qisqartirilganda qolgan ishlar jim yo‘qoldi: ' + s);
});

t('maxItems/maxWords berilsa hisobga olinadi', () => {
  const { q } = Q();
  for (let i = 1; i <= 4; i++) q.add({ said: `ish ${i}`, label: `ish ${i}` });
  const s = q.summarize({ maxItems: 1 });
  assert.ok(/ish 1 va yana 3 ta/.test(s), s);
});

t('pauzada sababi aytiladi', () => {
  const { q } = Q();
  q.add({ said: 'yoz', label: 'xabar' });
  q.pause('internet yo‘q');
  const s = q.summarize();
  assert.ok(/To‘xtab turdim: internet yo‘q/.test(s), s);
});

t('label berilmasa gapning boshidan nom olinadi', () => {
  const { q } = Q();
  q.add({ said: 'Sanjarga yoz kechikaman degin' });
  assert.ok(/Sanjarga yoz kechikaman/.test(q.summarize()), q.summarize());
});

t('label va said bo‘lmasa turi aytiladi', () => {
  const { q } = Q();
  q.add({ kind: 'reminder' });
  assert.ok(/eslatma/.test(q.summarize()), q.summarize());
});

console.log('\n11. summarizeDone(): bajarilmaganini YASHIRMAYDI');

t('ikkisi bajarildi, biri bajarilmadi — sababi bilan', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir', label: 'Sanjarga xabar' }); q.next(); q.done('a');
  q.add({ id: 'b', said: 'ikki', label: 'eslatma' }); q.next(); q.done('b');
  q.add({ id: 'c', said: 'uch', label: 'Claude‘ga topshiriq' });
  for (let i = 0; i < 3; i++) { q.next(); q.fail('c', 'papka topilmadi'); }
  const s = q.summarizeDone();
  assert.strictEqual(s, 'Ikkisi bajarildi, biri bajarilmadi: Claude‘ga topshiriq — papka topilmadi.');
});

t('hali hech narsa tugamagan bo‘lsa shunday aytiladi', () => {
  const { q } = Q();
  q.add({ said: 'bir' });
  q.next();
  assert.strictEqual(q.summarizeDone(), 'Hali hech narsa tugamadi.');
});

t('hammasi bajarilsa xato haqida gap yo‘q', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' }); q.next(); q.done('a');
  q.add({ id: 'b', said: 'ikki' }); q.next(); q.done('b');
  const s = q.summarizeDone();
  assert.strictEqual(s, 'Ikkisi bajarildi.');
  assert.ok(!/bajarilmadi/.test(s));
});

t('sababsiz xato ham aytiladi (yolg‘on to‘qilmaydi)', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir', label: 'xabar' });
  for (let i = 0; i < 3; i++) { q.next(); q.fail('a'); }
  assert.strictEqual(q.summarizeDone(), 'Biri bajarilmadi: xabar.');
});

t('bekor qilingan ishlar alohida aytiladi', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' }); q.next(); q.done('a');
  q.add({ id: 'b', said: 'ikki' }); q.cancel('b');
  const s = q.summarizeDone();
  assert.ok(/biri bekor qilindi/.test(s), s);
});

t('ko‘p xatodan faqat bir nechtasi nomlanadi, soni to‘g‘ri qoladi', () => {
  const { q } = Q();
  for (const id of ['a', 'b', 'c']) {
    q.add({ id, said: id, label: 'ish ' + id });
    for (let i = 0; i < 3; i++) { q.next(); q.fail(id, 'xato ' + id); }
  }
  const s = q.summarizeDone({ maxItems: 2 });
  assert.ok(/uchtasi bajarilmadi/i.test(s), s);
  assert.ok(/va yana 1 ta/.test(s), s);
});

console.log('\n12. Eskirish: 24 soatdan oshgan ish jim yo‘qolmaydi');

t('24 soatdan oshgan pending ish eskirgan deb belgilanadi', () => {
  const { q, c } = Q();
  q.add({ id: 'a', said: 'kechagi topshiriq', label: 'eslatma' });
  c.tick(25 * SOAT);
  const st = q.staleItems();
  assert.strictEqual(st.length, 1);
  assert.strictEqual(st[0].id, 'a');
  assert.strictEqual(q.get('a').stale, true);
  assert.strictEqual(q.status().stale, 1);
});

t('24 soatdan oldin eskirmaydi', () => {
  const { q, c } = Q();
  q.add({ said: 'bir' });
  c.tick(23 * SOAT);
  assert.strictEqual(q.staleItems().length, 0);
});

t('eskirgan ish navbatdan chiqarilmaydi — baribir bajariladi', () => {
  const { q, c } = Q();
  q.add({ id: 'a', said: 'kechagi' });
  c.tick(30 * SOAT);
  q.staleItems();
  assert.strictEqual(q.status().pending, 1);
  assert.strictEqual(q.next().id, 'a', 'eskirgan ish jim yo‘qolgan');
});

t('tugagan/bajarilayotgan ish eskirmaydi', () => {
  const { q, c } = Q();
  q.add({ id: 'a', said: 'bir' }); q.next(); q.done('a');
  q.add({ id: 'b', said: 'ikki' }); q.next();
  c.tick(48 * SOAT);
  assert.strictEqual(q.staleItems().length, 0);
});

t('summarizeStale() so‘rash uchun matn beradi', () => {
  const { q, c } = Q();
  q.add({ said: 'bir', label: 'eslatma' });
  c.tick(26 * SOAT);
  const s = q.summarizeStale();
  assert.ok(/Kechadan qolgan bitta ish bor: eslatma\./.test(s), s);
  assert.ok(/Hali kerakmi\?/.test(s), s);
});

t('eskirgan ish bo‘lmasa summarizeStale() jim (bo‘sh satr)', () => {
  const { q } = Q();
  q.add({ said: 'bir' });
  assert.strictEqual(q.summarizeStale(), '');
});

t('saqlab-qayta o‘qiganda ham eskirish bilinadi', () => {
  const { q, c } = Q();
  q.add({ id: 'a', said: 'kechagi' });
  const saved = JSON.parse(JSON.stringify(q.toJSON()));
  c.tick(26 * SOAT);
  const q2 = Queue.fromJSON(saved, { now: c.now });
  assert.strictEqual(q2.staleItems().length, 1, 'qayta ochilgandan keyin eskirgan ish bilinmadi');
});

console.log('\nChegara holatlari');

t('bo‘sh navbat: hamma chaqiruv xavfsiz', () => {
  const { q } = Q();
  assert.strictEqual(q.next(), null);
  assert.strictEqual(q.current(), null);
  assert.strictEqual(q.get('yoq'), null);
  assert.deepStrictEqual(q.items(), []);
  assert.strictEqual(q.cancelAll().cancelled, 0);
  assert.strictEqual(q.staleItems().length, 0);
  assert.ok(q.summarize());
  assert.ok(q.summarizeDone());
});

t('tasdiq: yo‘q ish va kutmayotgan ish', () => {
  const { q } = Q();
  assert.strictEqual(q.confirm('yoq').reason, 'topilmadi');
  q.add({ id: 'a', said: 'bir', danger: true, confirmed: true });
  q.next();
  assert.strictEqual(q.confirm('a').reason, 'kutmayapti');
});

t('xavfli ish qayta urinishda ham tasdiqni saqlaydi', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'yubor', danger: true });
  q.confirm('a');
  q.next();
  q.fail('a', 'tarmoq');
  assert.strictEqual(q.get('a').confirmed, true);
  assert.strictEqual(q.next().id, 'a', 'tasdiq yo‘qolib ish qotib qoldi');
});

t('aheadOf: bajarilayotgan va yo‘q ish uchun 0', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' });
  q.next();
  assert.strictEqual(q.aheadOf('a'), 0);
  assert.strictEqual(q.aheadOf('yoq'), 0);
});

t('next() qaytargan obyektni o‘zgartirish navbatni buzmaydi', () => {
  const { q } = Q();
  q.add({ id: 'a', said: 'bir' });
  const got = q.next();
  got.state = 'done';
  got.attempts = 99;
  assert.strictEqual(q.get('a').state, 'running');
  assert.strictEqual(q.get('a').attempts, 1);
});

t('ketma-ket uch buyruq: hammasi bajariladi va yo‘qolmaydi', () => {
  const { q, c } = Q();
  const r1 = q.add({ said: 'Sanjarga yoz kechikaman', label: 'Sanjarga xabar' });
  c.tick(1500);
  const r2 = q.add({ said: 'ertaga 9 ga eslatma qo‘y', label: 'eslatma' });
  c.tick(1500);
  const r3 = q.add({ said: 'Claude‘ga aytib kodni tuzat', label: 'Claude‘ga topshiriq' });
  assert.deepStrictEqual([r1.position, r2.position, r3.position], [1, 2, 3]);
  const tartib = [];
  for (let i = 0; i < 5; i++) {
    const got = q.next();
    if (!got) break;
    tartib.push(got.id);
    q.done(got.id, 'ok');
  }
  assert.deepStrictEqual(tartib, [r1.id, r2.id, r3.id]);
  assert.strictEqual(q.status().done, 3);
  assert.strictEqual(q.summarizeDone(), 'Uchtasi bajarildi.');
  assert.ok(/Navbat bo‘sh/.test(q.summarize()));
});

console.log(`\n${pass} ok, ${fail} fail`);
process.exit(fail ? 1 : 0);
