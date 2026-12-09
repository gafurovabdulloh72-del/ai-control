'use strict';
// “Egasi buyurganini bajarmaguncha ishlayver”: agent sikli qadam yoki vaqt chegarasiga yetib,
// ish yarim qolsa — jim to‘xtamaymiz, qilingan ishni eslatib, YANGI davra bilan davom ettiramiz.
// To‘xtatiladigan holatlar (davom ETILMAYDI):
//   bekor  — foydalanuvchi o‘zi to‘xtatdi (To‘xtat tugmasi / Esc)
//   takror — bir xil qadamni takrorlab qotib qoldi (LoopGuard) — yana urinish foydasiz
// Davom etiladigan: qadam (maxRounds tugadi), vaqt (budgetMs tugadi).
// Umumiy chegara bor: chekli davra soni va umumiy vaqt — cheksiz sikl bo‘lmaydi.

const RESUMABLE = new Set(['qadam', 'vaqt']);

/** Davom davrasi uchun xabarlar: asl xabarlar + ijrochining holat hisoboti + “davom et” ko‘rsatmasi. */
function continuationMessages(base, result, goal, attempt) {
  const done = (result.toolsUsed || []).filter(u => u.ok).slice(-12).map(u => u.name);
  const failed = (result.toolsUsed || []).filter(u => !u.ok).slice(-4).map(u => `${u.name}${u.error ? ` (${String(u.error).slice(0, 60)})` : ''}`);
  const note = [
    `DAVOM ETISH #${attempt}: ish hali TUGAMAGAN — chegara tufayli to‘xtagan eding, bu sening aybing emas.`,
    goal ? `Asl buyruq: ${goal}` : '',
    done.length ? `Hozirgacha muvaffaqiyatli: ${done.join(' → ')}.` : '',
    failed.length ? `Xato bergan: ${failed.join('; ')} — shularni boshqa yo‘l bilan urin.` : '',
    'Boshidan BOSHLAMA. Avval ekran/fayllarni ko‘rib (read_window, see_screen, list_folder) ishning HOZIRGI holatini tekshir, ' +
      'keyin qolgan qismini oxirigacha bajar. Tugagach natijani o‘z ko‘zing bilan tekshir va 1–3 jumlada hisobot ber. ' +
      'Chindan bajarib bo‘lmasa — nima to‘sqinlik qilganini AYNAN ayt.',
  ].filter(Boolean).join('\n');
  const msgs = base.slice();
  // Claude bir xil rolni ketma-ket qabul qilmaydi: hisobotni assistant sifatida, ko‘rsatmani user sifatida.
  msgs.push({ role: 'assistant', content: (result.reply && result.reply.trim()) || 'Ishni davom ettiryapman.' });
  msgs.push({ role: 'user', content: note });
  return msgs;
}

/**
 * SO'RAMA — QIL (1.18.0). Ish qilish o'rniga "Shunday qilaymi?" deb so'ragan javob ham
 * TUGAMAGAN ish: egasi allaqachon buyruq bergan. Bitta qo'shimcha davra beriladi va
 * ijrochiga savol berish taqiqlanadi.
 */
function noAskMessages(base, result, goal) {
  const msgs = base.slice();
  msgs.push({ role: 'assistant', content: (result.reply && result.reply.trim()) || '…' });
  msgs.push({ role: 'user', content: [
    'SO‘RAMA — QIL. Ruxsat so‘rash yoki “shunday qilaymi?” deb so‘rash javob emas:',
    goal ? `egasi allaqachon buyruq bergan: ${goal}` : 'egasi allaqachon buyruq bergan.',
    'Hozir o‘sha ishni O‘ZING oxirigacha bajar. Ruxsat so‘rama, taklif qilma, “…aymi?” deb so‘rama.',
    'Bir yo‘l ishlamasa boshqasini sina: dastur oynasini read_text_on_screen({app:"<nom>"}) bilan',
    'rasmdan o‘qi, kerak bo‘lsa learn_how bilan o‘rgan. Rostdan bajarib bo‘lmasa — nima',
    'to‘sqinlik qilganini AYNAN ayt (qaysi vosita, qanday xato), lekin savol bilan tugatma.',
  ].join('\n') });
  return msgs;
}

/**
 * @param {object} o
 * @param {Array}    o.messages      asl xabarlar (oxirgi — foydalanuvchi buyrug‘i)
 * @param {Function} o.run           async (messages, attempt) => chatAgent natijasi
 * @param {Function} [o.shouldStop]  () => bool — foydalanuvchi to‘xtatdimi
 * @param {Function} [o.onContinue]  (attempt, result) — davom etishdan oldin (UI uchun)
 * @param {string}   [o.goal]        asl buyruq matni
 * @param {number}   [o.maxContinues] qo‘shimcha davralar soni (default 4)
 * @param {number}   [o.totalBudgetMs] umumiy vaqt (default 30 daqiqa)
 */
async function runUntilDone({ messages, run, shouldStop = null, onContinue = null, goal = '', maxContinues = 4, totalBudgetMs = 30 * 60000, now = Date.now, asks = null, maxAsks = 1 }) {
  const started = now();
  let msgs = messages;
  let all = [];
  let attempt = 0;
  let asked = 0;
  let last = null;
  for (;;) {
    last = await run(msgs, attempt);
    all = all.concat(last.toolsUsed || []);
    const stopped = shouldStop ? !!shouldStop() : false;
    const resumable = last.truncated && RESUMABLE.has(last.stoppedEarly);
    // Savol bilan tugagan javob ham tugamagan ish: bitta qo'shimcha davra (budjet ichida).
    if (!resumable && !stopped && typeof asks === 'function' && asked < maxAsks
        && now() - started <= totalBudgetMs) {
      let isAsk = false;
      try { isAsk = !!asks(last.reply); } catch (_) { isAsk = false; }
      if (isAsk) {
        asked++;
        attempt++;
        if (onContinue) { try { onContinue(attempt, last); } catch (_) {} }
        msgs = noAskMessages(messages, last, goal);
        continue;
      }
    }
    if (!resumable || stopped) break;
    if (attempt >= maxContinues) { last = { ...last, gaveUp: 'davra' }; break; }
    if (now() - started > totalBudgetMs) { last = { ...last, gaveUp: 'vaqt' }; break; }
    attempt++;
    if (onContinue) { try { onContinue(attempt, last); } catch (_) {} }
    msgs = continuationMessages(messages, last, goal, attempt);
  }
  return { ...last, toolsUsed: all, continues: attempt, asked };
}

module.exports = { runUntilDone, continuationMessages, RESUMABLE };
