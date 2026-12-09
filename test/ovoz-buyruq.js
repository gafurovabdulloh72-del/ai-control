#!/usr/bin/env node
'use strict';
/**
 * OVOZLI BUYRUQ SINOVI — egasining O'Z (klonlangan) ovozi bilan (1.25.0).
 *
 * Egasi: "o'sha klonlashtirgan ovozimizni ElevenLabs'dan olib, ovozli buyruqlaringni
 * yozib olib, keyin o'qitilgan Suhbat uni olib berilgan vazifalarni qilsin — ya'ni
 * haqiqiy odam tovushi bilan."
 *
 * Bu skript shuni qiladi: har buyruqni egasining klonlangan ovozida mp3 qilib
 * YOZADI, karnaydan CHALADI, mikrofon bilan ROSTDAN chiqqanini TEKSHIRADI va
 * ilovaning jurnalidan o'sha buyruqdan keyin nima bo'lganini O'QIYDI.
 *
 * HALOLLIK: skript ilova buyruqni BAJARDI deb o'zidan aytmaydi — faqat jurnalda
 * paydo bo'lgan yangi satrlarni ko'rsatadi. Jurnal jim bo'lsa "ilova javob
 * bermadi" deb yoziladi.
 *
 * Ishlatish (egasining Mac'ida, ilova OCHIQ va mikrofon yoqilgan bo'lsin):
 *   node test/ovoz-buyruq.js                     # standart 5 buyruq
 *   node test/ovoz-buyruq.js "ovozni pasaytir" "soat nechchi"
 *
 * Kalit: ilovaning o'z sozlamasidan olinadi (`settings.json`, faqat shu Mac).
 * Skript kalitni EKRANGA CHIQARMAYDI va hech qayerga yozmaydi.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const eleven = require('../lib/eleven-tts');
const sound = require('../lib/mac-sound');

const SUPPORT = path.join(os.homedir(), 'Library', 'Application Support', 'AI Suhbat');
const SETTINGS = path.join(SUPPORT, 'settings.json');
const LOG = path.join(SUPPORT, 'ai-suhbat.log');

const DEFAULT_CMDS = [
  'Suhbat, ovoz darajasini ayt',
  'Suhbat, hozir soat nechchi',
  'Suhbat, qanday dasturlar ochiq',
  'Suhbat, ish stolimda nechta fayl bor',
  'Suhbat, ovoz chiqyaptimi tekshir',
];

function cfg() {
  let s = {};
  try { s = JSON.parse(fs.readFileSync(SETTINGS, 'utf8')); } catch (_) { s = {}; }
  return {
    key: s.elevenKey || '',
    voiceId: s.elevenVoiceId || '',
    voiceName: s.elevenVoiceName || '',
    model: s.elevenModel || eleven.DEF_MODEL,
  };
}

function logSize() { try { return fs.statSync(LOG).size; } catch (_) { return 0; } }
function logSince(from) {
  try {
    const b = fs.readFileSync(LOG);
    return b.slice(Math.min(from, b.length)).toString('utf8').trim();
  } catch (_) { return ''; }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const c = cfg();
  if (!c.key || !c.voiceId) {
    console.log('TO‘XTADI: klonlangan ovoz sozlanmagan.');
    console.log('Ilovada: Sozlamalar › Ovoz › “Mening ovozim (ElevenLabs klon)” —');
    console.log('kalitni kirit, “Ovozlarni olish” ni bos, klon ovozni tanla, “Sinab ko‘r”.');
    process.exit(2);
  }
  const q = await eleven.quota({ key: c.key });
  console.log(q.ok ? `Limit: ${q.left} belgi qoldi (${q.used}/${q.limit}).` : 'Limit o‘qilmadi: ' + q.note);
  if (q.ok && q.out) { console.log('TO‘XTADI: oylik limit tugagan — klon ovozda yozib bo‘lmaydi.'); process.exit(3); }

  const cmds = process.argv.slice(2).length ? process.argv.slice(2) : DEFAULT_CMDS;
  const rows = [];
  for (const text of cmds) {
    const out = path.join(os.tmpdir(), `buyruq-${Date.now()}.mp3`);
    const made = await eleven.toFile(text, out, c);
    if (!made.ok) { rows.push({ text, ok: false, step: 'sintez', note: made.note }); continue; }

    const before = logSize();
    const chk = await sound.soundCheck({ file: out, seconds: Math.ceil(text.length / 11) + 4 });
    await wait(9000);                       // ilovaga eshitib, tushunib, bajarishga vaqt
    const fresh = logSince(before);
    try { fs.unlinkSync(out); } catch (_) {}

    rows.push({
      text, ok: true, bytes: made.bytes,
      heard: chk.heard, gain_db: chk.gain_db,
      app_answered: fresh.length > 0,
      log: fresh.split('\n').slice(-6).join('\n'),
      note: chk.note,
    });
    console.log(`\n--- «${text}»`);
    console.log(`   ovoz: ${made.bytes} bayt · karnaydan chiqdi: ${chk.heard} (${chk.gain_db} dB)`);
    console.log(`   ilova jurnali: ${fresh ? 'yangi satrlar bor' : 'JIM — javob bermadi'}`);
    if (fresh) console.log(fresh.split('\n').slice(-6).map((l) => '     ' + l).join('\n'));
  }

  const spoke = rows.filter((r) => r.heard === true).length;
  const answered = rows.filter((r) => r.app_answered).length;
  console.log(`\nYAKUN: ${rows.length} buyruq · karnaydan chiqdi ${spoke} · ilova javob berdi ${answered}`);
  if (answered < spoke) {
    console.log('Ilova jim qolgan buyruqlar bor — mikrofon ilovada ochiqmi va seans boshlanganmi,');
    console.log('tekshir (ilova oynasida “Suhbatni boshlash”). Jurnal: ' + LOG);
  }
}

main().catch((e) => { console.error('XATO: ' + e.message); process.exit(1); });
