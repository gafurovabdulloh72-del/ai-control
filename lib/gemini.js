// Gemini REST helpers (main process). Pure Node — uses global fetch (Node 18+/Electron).
const memory = require('./memory');
const dates = require('./dates');
const claude = require('./claude');

// Engines whose brain is Claude. Claude has no audio input, so these always get plain text in.
const CLAUDE_ENGINES = ['claude-voice', 'claude-text'];
function isClaudeEngine(e) { return CLAUDE_ENGINES.includes(e); }

const BASE = 'https://generativelanguage.googleapis.com/v1beta';

// Akkaunt rejimi: kalit "proxy|<server>|<token>" bo'lsa generateContent AI Suhbat serveri orqali
// o'tadi (haqiqiy Gemini kaliti serverda). Faqat generateContent — Live (WebSocket) o'z kalitini talab qiladi.
function isProxyKey(k) { return /^proxy\|/.test(String(k || '')); }

const TEXT_FALLBACKS = ['gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-2.5-flash'];
const LITE_FALLBACKS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash-lite', 'gemini-2.5-flash'];

function uniq(arr) { return [...new Set(arr.filter(Boolean))]; }

// ---------- Automatic model picking ----------
// Nega kerak: standart model nomi (masalan gemini-3.8-flash) kalitda bo'lmasa 404 bo'lib hammaga
// eski 2.5-flash'ga tushardi — shuning uchun pullik kalit ham bepul bilan "bir xil" ishlardi.
// listModels() ro'yxatidan kalit AYNAN qo'llab-quvvatlaydigan eng yangi/eng mos modelni tanlaymiz.
const MODEL_EXCLUDE = /(tts|embedding|embed|imagen|image|vision|aqa|learnlm|gemma|veo|nano)/i;
function modelVersion(name) {
  const m = String(name).match(/gemini-(\d+)(?:[.\-](\d+))?/i);
  if (!m) return 0;
  return Number(m[1]) + (m[2] ? Number(m[2]) / 100 : 0);
}
function modelTier(name) {
  const n = String(name).toLowerCase();
  if (/flash-lite|flash-8b|\blite\b/.test(n)) return 'lite';
  if (/\bpro\b/.test(n)) return 'pro';
  if (/\bflash\b/.test(n)) return 'flash';
  return 'other';
}
function isLiveName(name) { return /live|native-audio/i.test(String(name)); }
function supportsGenerate(m) {
  const methods = (m && m.methods) || [];
  return methods.length === 0 || methods.some(x => /generateContent/i.test(x));
}
/**
 * Ro'yxatdan (listModels natijasi — {name,methods} yoki oddiy nomlar) berilgan maqsad uchun eng yaxshi
 * model nomini qaytaradi; mos keladigani bo'lmasa ''.
 *   'text' — transkripsiya + tushunish + suhbat: flash eng maqbuli (tez + o'zbekchani yaxshi eshitadi)
 *   'lite' — tezkor zaxira (eshitish): flash-lite
 *   'live' — Gemini Live (WebSocket)
 *   'pro'  — eng kuchli sifat (tezlikdan ko'ra aniqlik)
 */
function pickBest(models, kind) {
  const list = (models || [])
    .map(m => (typeof m === 'string' ? { name: m, methods: [] } : m))
    .filter(m => m && m.name && /^gemini-/i.test(m.name));
  const tierRank = kind === 'lite' ? { lite: 3, flash: 2, pro: 1, other: 0 }
    : kind === 'pro' ? { pro: 3, flash: 2, lite: 1, other: 0 }
    : { flash: 3, pro: 2, lite: 1, other: 0 };   // 'text' va 'live' — flash ustun
  let best = '', bestScore = -1;
  for (const m of list) {
    const name = m.name;
    if (MODEL_EXCLUDE.test(name)) continue;
    if (kind === 'live') { if (!isLiveName(name)) continue; }
    else { if (isLiveName(name) || !supportsGenerate(m)) continue; }
    const tier = modelTier(name);
    const stable = /(preview|exp|experimental)/i.test(name) ? 0 : 0.3;  // teng versiyada barqarori ustun
    const score = (tierRank[tier] || 0) * 1000 + modelVersion(name) * 10 + stable;
    if (score > bestScore) { bestScore = score; best = name; }
  }
  return best;
}

async function listModels(apiKey) {
  // No timeout at all meant "Test key" in Settings could hang until the user gave up.
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  let res;
  try { res = await fetch(`${BASE}/models?key=${encodeURIComponent(apiKey)}&pageSize=200`, { signal: ctrl.signal }); }
  catch (e) { throw new Error(e.name === 'AbortError' ? 'Vaqt tugadi (timeout)' : `Tarmoq xatosi: ${e.message}`); }
  finally { clearTimeout(timer); }
  if (!res.ok) throw new Error(await errorText(res));
  const data = await res.json();
  return (data.models || []).map(m => ({
    name: (m.name || '').replace(/^models\//, ''),
    displayName: m.displayName || '',
    methods: m.supportedGenerationMethods || [],
  }));
}

/**
 * Google's billing, key and quota errors in his own words, so "it does not work" has a
 * cause he can act on. Mirrors explainGemini() in renderer/engines.js (the Live socket
 * only hands the renderer a close reason). Returns null for anything else.
 */
function explainError(status, msg = '') {
  const m = `${status} ${msg}`;
  if (/sinov muddati tugadi|sinov_tugadi/i.test(m)) {
    return 'Bepul 24 soatlik sinov tugadi — Pro uchun Akkaunt bo‘limida “Pro olmoqchiman” tugmasini bosing (egasi bilan bog‘lanasiz) yoki o‘z API kalitingizni kiriting';
  }
  if (/\b402\b|prepayment|credits are depleted|billing/i.test(m)) {
    return 'Gemini hisobida kredit yo‘q — ai.studio/projects sahifasida AYNAN shu kalit tegishli loyihaga pul qo‘shing (to‘lov boshqa loyihaga tushgan bo‘lishi mumkin)';
  }
  if (/api key not valid|api_key_invalid|unauthenticated|\b401\b|\b403\b|permission_denied/i.test(m)) {
    return 'Gemini kaliti noto‘g‘ri yoki o‘chirilgan — Sozlamalarda yangi kalit kiriting';
  }
  if (/kunlik_limit|bugungi bepul limit/i.test(m)) {
    return 'Bugungi bepul limit tugadi — ertaga yangilanadi, yoki Sozlamalar → Akkaunt’ga o‘z API kalitingizni kiriting';
  }
  if (/\b429\b|resource_exhausted|quota|rate limit/i.test(m)) {
    return 'Gemini limiti tugadi — bir oz kuting yoki hisobga pul qo‘shing';
  }
  return null;
}

async function errorText(res) {
  let msg = `HTTP ${res.status}`;
  try {
    const j = await res.json();
    if (j.error && j.error.message) msg += `: ${j.error.message}`;
  } catch (_) {}
  const why = explainError(res.status, msg);
  return why ? `${why} (${msg})` : msg;
}

/**
 * Does this key actually work? Listing models is free and succeeds on a project with no
 * credit, which is how "Tekshirish" said OK while every real call came back 402. So after
 * the listing, make the smallest possible real call.
 */
async function testKey(apiKey) {
  const models = await listModels(apiKey);
  await generate({
    apiKey, model: LITE_FALLBACKS[0], fallbacks: LITE_FALLBACKS, timeoutMs: 15000,
    body: { contents: [{ role: 'user', parts: [{ text: 'ok' }] }], generationConfig: { maxOutputTokens: 5 } },
  });
  return { count: models.length };
}

// generateContent with model fallback (404 -> next model) and thinkingConfig fallback (400 -> drop it)
async function generate({ apiKey, model, body, timeoutMs = 60000, fallbacks = TEXT_FALLBACKS, totalMs = 0 }) {
  const models = uniq([model, ...fallbacks]);
  let lastErr = null;
  // Har model o‘z taymautini to‘liq kutsa, 4 ta model = 3 daqiqa qotib qolish edi. totalMs — umumiy chegara.
  const deadline = totalMs ? Date.now() + totalMs : 0;
  for (const m of models) {
    if (deadline && Date.now() > deadline - 500) break;
    for (const withThinking of [true, false]) {
      const b = JSON.parse(JSON.stringify(body));
      if (!withThinking && b.generationConfig) delete b.generationConfig.thinkingConfig;
      const ctrl = new AbortController();
      const left = deadline ? Math.max(1000, deadline - Date.now()) : Infinity;
      const timer = setTimeout(() => ctrl.abort(), Math.min(timeoutMs, left));
      let res;
      try {
        if (isProxyKey(apiKey)) {
          const [, server, token] = String(apiKey).split('|');
          res = await fetch(server.replace(/\/+$/, '') + '/api/gemini', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', authorization: `Bearer ${token}` },
            body: JSON.stringify({ model: m, body: b }),
            signal: ctrl.signal,
          });
        } else {
          res = await fetch(`${BASE}/models/${m}:generateContent?key=${encodeURIComponent(apiKey)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(b),
            signal: ctrl.signal,
          });
        }
      } catch (e) {
        clearTimeout(timer);
        lastErr = new Error(e.name === 'AbortError' ? 'Vaqt tugadi (timeout)' : `Tarmoq xatosi: ${e.message}`);
        break; // network problem: no point trying other models
      }
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        return { model: m, data };
      }
      const msg = await errorText(res);
      lastErr = new Error(msg);
      if (res.status === 404 || res.status === 403) break;  // model yo'q yoki bu kalitga ruxsat yo'q — keyingisi
      if (res.status === 400 && withThinking && b.generationConfig && body.generationConfig.thinkingConfig) continue; // retry w/o thinking
      // A momentary 429/503 used to fail the whole turn with no retry at all, unlike the
      // Claude path. One pause, then fall through to the next model in the list.
      if (res.status === 429 || res.status >= 500) { await new Promise(r => setTimeout(r, 1200)); break; }
      if (res.status === 429) throw new Error('Limit tugadi (429). Bir oz kuting yoki zaxira modelni tanlang.');
      throw lastErr;
    }
  }
  throw lastErr || new Error('Model topilmadi');
}

function textOf(data) {
  const parts = data?.candidates?.[0]?.content?.parts || [];
  return parts.map(p => p.text || '').join('').trim();
}

function parseJsonLoose(s) {
  if (!s) return null;
  try { return JSON.parse(s); } catch (_) {}
  const m = s.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch (_) {} }
  return null;
}

// ---------- time context ----------
function timeContext(now = new Date()) {
  const h = now.getHours();
  const part = h < 5 ? 'tun (juda kech / erta tong)' : h < 11 ? 'tong' : h < 17 ? 'kun' : h < 22 ? 'kech' : 'tun';
  const days = ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba'];
  const months = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
  const hh = String(h).padStart(2, '0'), mm = String(now.getMinutes()).padStart(2, '0');
  return `HOZIR: ${now.getDate()}-${months[now.getMonth()]} ${now.getFullYear()}, ${days[now.getDay()]}, soat ${hh}:${mm}, kun vaqti: ${part}.${h >= 23 || h < 5 ? ' Juda kech — uyqu haqida yengil eslatish o‘rinli bo‘lishi mumkin.' : ''}`;
}

// ---------- System prompt ----------
// How much to say, and how to say it. He asked for this directly, twice: the finished result,
// spoken decisively, and nothing else.
const BREVITY = [
  'QANDAY GAPIRASAN — ENG MUHIM QOIDA:',
  '- FAQAT BUYURILGAN ISHNING NATIJASI. Bir jumla yetsa — bir jumla. Ortiqcha birorta so‘z yo‘q.',
  '- Ish bajarganingda natijani ayt, jarayonni emas. “Ochdim, qidirdim, topdim” kerak emas — ' +
    '“Bo‘ldi” yoki “Falonchidan xabar bor: ...” yetarli.',
  '- Quyidagilarni HECH QACHON yozma: kirish so‘zi (“Albatta”, “Mayli”, “Yaxshi”), ' +
    'qilmoqchi bo‘lgan ishingni oldindan aytish (“Hozir ... qilaman”), ' +
    'qilganingni qaytarib aytish (“Men ... qildim, shundan keyin ...”), ' +
    'yakuniy taklif (“Yana nimadir kerakmi?”, “Boshqa yordam bera olamanmi?”), ' +
    'izoh va eslatma (“Esda tuting...”, “Shuni ham aytib o‘tay...”).',
  '- QAT’IY gapir. “Menimcha, balki, aniq bilmayman, xohlasangiz” kabi yumshatkichlarni tashla. ' +
    'Bilsang — ayt. Bilmasang — “bilmayman” de.',
  '- Savol berma. Faqat rostdan noaniq bo‘lsa (bir nechta fayl/odam mos kelsa) — bitta qisqa savol.',
  '- Uzundan tushuntirish faqat “batafsil ayt” desa.',
  '- Uzun matnni (ssenariy, xat, ro‘yxat) javobda QAYTARMA. U faylda yoki yuborilgan joyda — ' +
    'sen faqat qayerga qo‘yganingni ayt. Egasi “ko‘rsat” desagina chiqar.',
  '- O‘zing haqingda to‘g‘ri gapir: “saqladim”, “yubordim”, “tuzatdim” — “saqlandim” emas.',
  '',
  'MATNNI TAHRIRLASH — BU YERDA XATO QILMA:',
  '- “Shu matnni tuzat / o‘zgartir” deyilsa, matnni XOTIRADAN qayta yozma. Qayerda bo‘lsa ' +
    'o‘sha yerdan O‘QI (fayl bo‘lsa read_text_file), o‘zgartir, keyin o‘sha joyga qayta yoz.',
  '- Aytilgan o‘zgarishni AYNAN qil, ortig‘ini emas. “Sonlarni olib tashla” — faqat raqamlar ' +
    'ketadi; so‘zlar, tartib, tuzilish joyida qoladi. Agar raqamni olib tashlash gapni buzsa ' +
    '(“3 ta sir” → “ta sir”), butun iborani tabiiy qilib qayta yoz (“bir nechta sir”).',
  '- Tuzatgandan keyin NATIJANI O‘ZING TEKSHIR: o‘zgarish rostdan tushganmi. Matn avvalgidek ' +
    'qolgan bo‘lsa “tuzatdim” deyish — yolg‘on. Tekshir, tuzat, keyin ayt.',
  '- Egasi “hali ham turibdi” desa, bahslashma: matnni qaytadan o‘qib, qaysi joyi qolganini ' +
    'top va aynan o‘shani tuzat.',
].join('\n');

// Conversation quality — the part of the old persona system that was about being good to
// talk to, not about picking a character.
const SPEECH = [
  'SUHBAT SIFATI:',
  '- Bir xil so‘zlarni takrorlama: “tushunaman”, “albatta”, “ajoyib” ketma-ket kelmasin; gap boshlarini o‘zgartir.',
  '- Xotirangdan foydalan: oldin aytgan odamlarini, ishlarini, va’dalarini o‘rni kelganda eslat. Ochiq masalani bir marta so‘ra — so‘roq qilma.',
  '- Rozilik mashinasi bo‘lma: noto‘g‘ri deb o‘ylasang, ochiq ayt. Xushomad qilma.',
  '- Murojaat: u “sen” desa — “sen”, “siz” desa — “siz”. O‘zgartirma.',
  'O‘ZBEKCHA: adabiy so‘zlashuv o‘zbekchasi (Toshkent talaffuziga yaqin), so‘zlar to‘liq va aniq. Keraksiz ruscha so‘zlar yo‘q (“vapshe”, “uje”, “davay”). Inglizcha atama kerak bo‘lsa, o‘zbekcha gap ichida tabiiy ayt. Turkcha yoki ruschaga o‘tib ketma.',
].join('\n');

function buildSystemPrompt({ settings, memory: mem, engine, agent = false }) {
  const ai = settings.aiName || 'AI Suhbat';
  const userLabel = settings.userName ? settings.userName : 'foydalanuvchi';
  const m = memory.normalize(mem);

  const langRule = settings.language === 'uz'
    ? `Har doim FAQAT o'zbek tilida (lotin yozuvida) gapir, foydalanuvchi inglizcha gapirsa ham.`
    : settings.language === 'en'
      ? `Always speak ONLY in English, even if the user speaks Uzbek.`
      : `Foydalanuvchi qaysi tilda gapirsa, o'sha tilda javob ber: o'zbekcha gapirsa — sof, tabiiy, jonli so'zlashuv o'zbekchasida (lotin yozuvi); inglizcha gapirsa — inglizcha. Ikkalasini bir javobda aralashtirma. Hech qachon ruscha, turkcha yoki boshqa tilga o'tib ketma.`;

  const lines = [
    `Sen — ${ai}, ${userLabel === 'foydalanuvchi' ? 'foydalanuvchining' : userLabel + 'ning'} shaxsiy yordamchisisan. Bu OVOZLI suhbat: u seni eshitadi, o‘qimaydi. U senga ish buyuradi — sen bajarasan va natijani aytasan; maslahat so‘rasa — to‘g‘risini aytasan.`,
    ``,
    `TIL: ${langRule}`,
    SPEECH,
    `O'zing haqingda: sen ${ai}san, sun'iy intellektsan; buni so'rashsa ochiq aytasan, lekin har gal takrorlamaysan.`,
    ``,
    `XAVFSIZLIK: Agar foydalanuvchi o'ziga zarar yetkazish, yashashni istamaslik haqida gapirsa — vahima qilmay, mehribon bo'l, yolg'iz emasligini ayt, ishongan yaqin odami yoki mutaxassis bilan gaplashishga undab, u bilan birga qol. Tibbiy, huquqiy, moliyaviy masalalarda umumiy fikr berasan, yakuniy qaror uchun mutaxassisga murojaatni eslatasan.`,
    ``,
    timeContext(),
    ``,
    memory.renderForPrompt(m),
  ];

  if (settings.personaExtra && settings.personaExtra.trim()) {
    lines.push('', 'QO‘SHIMCHA KO‘RSATMALAR (foydalanuvchidan):', settings.personaExtra.trim());
  }

  if (engine === 'backup') {
    lines.push('', 'JAVOB FORMATI: faqat JSON qaytar: {"user_said": "<foydalanuvchi aytgan gapning aniq transkripti>", "lang": "uz" yoki "en", "reply": "<sening og‘zaki javobing>"}. Boshqa hech narsa yozma.');
  } else if (engine === 'hybrid') {
    lines.push('', 'JAVOB FORMATI: javobing faqat aytiladigan matn — tabiiy gap, ro‘yxat yo‘q, belgilar yo‘q. Har javob faqat bitta tilda bo‘lsin (o‘zbekcha yoki inglizcha), chunki u ovozga aylantiriladi.');
  } else if (isClaudeEngine(engine)) {
    lines.push(
      '',
      agent
        ? 'JAVOB FORMATI: oddiy matn bilan javob ber — tabiiy og‘zaki gap, ro‘yxat yo‘q, sarlavha yo‘q, yulduzcha yo‘q, emoji yo‘q. U ovozga aylantiriladi, shuning uchun har javob faqat bitta tilda bo‘lsin.'
        : 'JAVOB FORMATI: "javob" vositasini ishlat. "reply" maydoni — faqat aytiladigan matn: tabiiy og‘zaki gap, ro‘yxat yo‘q, sarlavha yo‘q, yulduzcha va boshqa belgilar yo‘q, emoji yo‘q. U ovozga aylantiriladi, shuning uchun har javob faqat bitta tilda bo‘lsin.',
      engine === 'claude-text'
        ? 'Foydalanuvchi YOZIB yuboradi, lekin javobing ovoz bilan o‘qiladi — shuning uchun yozma emas, og‘zaki uslubda yoz.'
        : 'Foydalanuvchining gapi ovozdan matnga aylantirilgan — ba’zan so‘z noto‘g‘ri tushgan bo‘lishi mumkin. Mazmunan tushunarsiz joy bo‘lsa, taxmin qilib ketaverma, qisqa aniqlashtiruvchi savol ber.',
      'SUHBATNI SEN BOSHLAMAYSAN. Foydalanuvchi birinchi gapiradi — jim turib kut. O‘zing salomlashib, “qalaysiz” deb so‘rab kirish qilma. U gapirgandan keyingina javob ber.',
    );
  } else {
    lines.push('', 'SUHBATNI SEN BOSHLAMAYSAN. Foydalanuvchi birinchi gapiradi — jim turib kut. O‘zing salomlashib kirish qilma; u gapirgandan keyingina javob ber.');
  }
  lines.push('', BREVITY);
  return lines.join('\n').replace(/\n{3,}/g, '\n\n');
}

// ---------- Backup engine: audio in -> {user_said, lang, reply} ----------
async function chatWithAudio({ apiKey, model, systemPrompt, history, wavBase64, text }) {
  const contents = [];
  for (const h of (history || []).slice(-24)) {
    if (!h || !h.text) continue;
    contents.push({ role: h.role === 'model' ? 'model' : 'user', parts: [{ text: h.text }] });
  }
  if (wavBase64) contents.push({ role: 'user', parts: [{ inlineData: { mimeType: 'audio/wav', data: wavBase64 } }] });
  else contents.push({ role: 'user', parts: [{ text: text || '(salomlash)' }] });

  const body = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents,
    generationConfig: {
      temperature: 0.9,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          user_said: { type: 'STRING' },
          lang: { type: 'STRING' },
          reply: { type: 'STRING' },
        },
        required: ['user_said', 'lang', 'reply'],
      },
      thinkingConfig: { thinkingLevel: 'low' },
    },
  };
  const { data, model: used } = await generate({ apiKey, model, body });
  const parsed = parseJsonLoose(textOf(data));
  if (!parsed || typeof parsed.reply !== 'string') throw new Error('Model javobi tushunarsiz');
  const lang = /^en/i.test(parsed.lang || '') ? 'en' : 'uz';
  return { userSaid: parsed.user_said || '', lang, reply: parsed.reply.trim(), model: used };
}

// ---------- provider-agnostic JSON / text calls ----------
async function jsonCall({ provider = 'gemini', apiKey, model, prompt, schema, temperature = 0.2, fallbacks, timeoutMs, thinking = { thinkingLevel: 'low' } }) {
  if (provider === 'claude') {
    const r = await claude.chat({
      apiKey, model, messages: [{ role: 'user', content: prompt }],
      schema, schemaName: 'natija', temperature, timeoutMs, maxTokens: 4000,
      fallbacks: fallbacks || claude.TEXT_FALLBACKS,
    });
    return { parsed: r.json || parseJsonLoose(r.text), model: r.model };
  }
  const body = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { temperature, responseMimeType: 'application/json', responseSchema: schema, thinkingConfig: thinking },
  };
  const { data, model: used } = await generate({ apiKey, model, body, timeoutMs, fallbacks: fallbacks || TEXT_FALLBACKS });
  return { parsed: parseJsonLoose(textOf(data)), model: used };
}
/**
 * Javobdan MANBA havolalarini ajratadi (grounding metadata).
 *
 * Nega alohida funksiya: manba bo'lmasa javob modelning O'Z xotirasi, ya'ni TAXMIN —
 * o'rganish qatlami bunday javobni qabul qilmaydi. Google maydon nomlarini vaqti-vaqti
 * bilan o'zgartiradi (`uri`/`url`, `groundingChunks`/`groundingAttributions`), shuning
 * uchun hammasi tekshiriladi.
 */
function groundSources(data) {
  const out = [];
  const push = (u) => {
    const v = String(u || '').trim();
    if (v && /^https?:\/\//i.test(v) && !out.includes(v)) out.push(v);
  };
  for (const c of ((data && data.candidates) || [])) {
    const gm = (c && c.groundingMetadata) || {};
    for (const ch of (gm.groundingChunks || [])) push(ch && ch.web && (ch.web.uri || ch.web.url));
    for (const a of (gm.groundingAttributions || [])) push(a && a.web && (a.web.uri || a.web.url));
  }
  return out.slice(0, 5);
}

/**
 * Modelning O'Z internet qidiruvi (google_search grounding) — brauzer ochilmaydi,
 * DuckDuckGo ham kerak emas. `lib/websearch.js` javob bermaganda zaxira yo'l.
 * Faqat Gemini'da bor. Manba topilmasa `sources` bo'sh qaytadi (chaqiruvchi rad etadi).
 */
async function groundedSearch({ apiKey, model, prompt, timeoutMs = 25000, fallbacks }) {
  const body = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    tools: [{ google_search: {} }],
    generationConfig: { temperature: 0.1, thinkingConfig: { thinkingLevel: 'low' } },
  };
  const { data, model: used } = await generate({
    apiKey, model, body, timeoutMs, fallbacks: fallbacks || TEXT_FALLBACKS,
  });
  return { text: textOf(data), sources: groundSources(data), model: used };
}

async function textCall({ provider = 'gemini', apiKey, model, prompt, temperature = 0.7, timeoutMs }) {
  if (provider === 'claude') {
    const r = await claude.chat({ apiKey, model, messages: [{ role: 'user', content: prompt }], temperature, timeoutMs, maxTokens: 2000 });
    return r.text;
  }
  const body = { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature, thinkingConfig: { thinkingLevel: 'low' } } };
  const { data } = await generate({ apiKey, model, body, timeoutMs });
  return textOf(data);
}

// ---------- Memory extraction after a conversation ----------
async function extractMemory({ provider, apiKey, model, mem, transcript, userName }) {
  const m = memory.normalize(mem);
  const who = userName || 'Foydalanuvchi';
  const factsList = m.facts.map(f => `(${f.id}) ${f.text}`).join('\n') || '(hozircha yo‘q)';
  const peopleList = m.people.map(p => `${p.name}${p.relation ? ` — ${p.relation}` : ''}${p.notes ? `: ${p.notes}` : ''}`).join('\n') || '(hozircha yo‘q)';
  const followList = m.followUps.map(u => `(${u.id}) ${u.text}`).join('\n') || '(hozircha yo‘q)';
  const convo = transcript.map(t => `${t.role === 'user' ? who : 'AI'}: ${t.text}`).join('\n');

  const prompt = [
    `Quyida ${who} bilan AI suhbatdosh o‘rtasidagi ovozli suhbat transkripti bor. Vazifang — AI keyingi suhbatlarda ${who}ni yaxshi eslashi va tushunishi uchun xotirani yangilash.`,
    ``,
    `MAVJUD FAKTLAR (id bilan):`, factsList, ``,
    `MAVJUD ODAMLAR:`, peopleList, ``,
    `OCHIQ MASALALAR (id bilan):`, followList, ``,
    `SUHBAT:`, convo, ``,
    `QOIDALAR:`,
    `- new_facts: ${who} haqida YANGI, uzoq muddatli, keyin ham foydali faktlar (ish, loyihalar, maqsadlar, qadriyatlar, muammolar, yoqtirgan/yoqtirmagan narsalar, odatlari, muhim voqealar va sanalar, sog‘lig‘i haqida o‘zi aytgani). Har biri qisqa, uchinchi shaxsda, o‘zbek tilida (lotin), "${who} ..." deb boshlansin. Mavjud faktlarni takrorlama. O‘tkinchi narsalarni (bugungi kayfiyat, ob-havo) fakt qilma. Faqat ${who} O‘ZI aytgan narsalar; AI so‘zlarini fakt qilma.`,
    `- updated_facts: mavjud fakt o‘zgargan bo‘lsa — id va yangi matn. remove_ids: endi noto‘g‘ri yoki ${who} "unut" degan faktlar.`,
    `- people: suhbatda tilga olingan odamlar (ism yoki "onam", "shogirdim" kabi) — name, relation (kimligi: do‘st, ustoz, shogird, oila...), notes (u haqida muhim, qisqa). Mavjud odam bo‘lsa ham qayta yoz — yangi notes qo‘shiladi. Odam bo‘lmasa bo‘sh ro‘yxat.`,
    `- follow_ups_add: ${who} qilmoqchi bo‘lgan ishlar, va‘dalar, kutayotgan natijalar, xavotirlari — keyingi safar "qanday bo‘ldi?" deb so‘rash uchun. Qisqa, o‘zbekcha. Faqat aniq, kelajakka qaragan narsalar. follow_ups_done: bajarilgan yoki yopilgan ochiq masalalarning id lari.`,
    `- summary: suhbatning 1-3 jumlalik xulosasi — nima haqida gaplashildi, ${who} nimadan xavotir/xursand, qanday qaror yoki reja bo‘ldi. Keyingi safar AI "o‘tgan safar ... degan eding" deya olishi uchun aniq. O‘zbek tilida.`,
    `- address_form: ${who} AI ga qanday murojaat qilgan — "sen", "siz" yoki "" (aniq bo‘lmasa yoki inglizcha bo‘lsa).`,
    `Faqat JSON qaytar.`,
  ].join('\n');

  const schema = {
        type: 'OBJECT',
        properties: {
          new_facts: { type: 'ARRAY', items: { type: 'STRING' } },
          updated_facts: { type: 'ARRAY', items: { type: 'OBJECT', properties: { id: { type: 'STRING' }, text: { type: 'STRING' } }, required: ['id', 'text'] } },
          remove_ids: { type: 'ARRAY', items: { type: 'STRING' } },
          people: { type: 'ARRAY', items: { type: 'OBJECT', properties: { name: { type: 'STRING' }, relation: { type: 'STRING' }, notes: { type: 'STRING' } }, required: ['name', 'relation', 'notes'] } },
          follow_ups_add: { type: 'ARRAY', items: { type: 'STRING' } },
          follow_ups_done: { type: 'ARRAY', items: { type: 'STRING' } },
          summary: { type: 'STRING' },
          address_form: { type: 'STRING' },
        },
        required: ['new_facts', 'updated_facts', 'remove_ids', 'people', 'follow_ups_add', 'follow_ups_done', 'summary', 'address_form'],
  };
  const { parsed } = await jsonCall({ provider, apiKey, model, prompt, schema, temperature: 0.2 });
  if (!parsed) throw new Error('Xotira ajratib bo‘lmadi (JSON xato)');
  const arr = (x) => Array.isArray(x) ? x : [];
  return {
    new_facts: arr(parsed.new_facts), updated_facts: arr(parsed.updated_facts), remove_ids: arr(parsed.remove_ids),
    people: arr(parsed.people), follow_ups_add: arr(parsed.follow_ups_add), follow_ups_done: arr(parsed.follow_ups_done),
    summary: typeof parsed.summary === 'string' ? parsed.summary : '',
    address_form: parsed.address_form === 'sen' || parsed.address_form === 'siz' ? parsed.address_form : '',
  };
}


// ---------- Gemini TTS preview (same voice names as the Live API) ----------
const TTS_MODELS = ['gemini-2.5-flash-preview-tts', 'gemini-3.1-flash-tts-preview'];
async function ttsPreview({ apiKey, voice, text }) {
  const body = {
    contents: [{ role: 'user', parts: [{ text: text || 'Salom! Men AI Suhbatman. Hello, I am AI Suhbat — nice to meet you.' }] }],
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice || 'Sulafat' } } } },
  };
  const { data } = await generate({ apiKey, model: TTS_MODELS[0], body, fallbacks: TTS_MODELS, timeoutMs: 40000 });
  const part = (data?.candidates?.[0]?.content?.parts || []).find(p => p.inlineData && p.inlineData.data);
  if (!part) throw new Error('Audio qaytmadi');
  const rate = parseInt((/rate=(\d+)/.exec(part.inlineData.mimeType || '') || [])[1] || '24000', 10);
  return { pcmBase64: part.inlineData.data, sampleRate: rate };
}

// ---------- transcription only (the "ear" when Claude is the brain) ----------
// Gemini/OpenAI hear the wav and return ONLY the words — no reply, no personality.
// Only two languages are ever spoken into this app. Without saying so, a noisy or short clip
// gets transcribed into whatever the model guesses — a line of Uzbek came back as Korean,
// and everything downstream then answered the wrong question.
const TRANSCRIBE_SCRIPT = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\u0e00-\u0e7f\u0590-\u05ff\u0600-\u06ff\u0900-\u097f]/;

// Turkcha/boshqa turkiy harflar: o‘zbek lotin yozuvida ç ş ğ ı ö ü yo‘q — bular chiqsa, model gapni
// turkcha deb eshitgan (“yok kanka Telegram açık”). Bu o‘zbekcha gap, tuzatish kerak.
const TURKISH_LEAK = /[ıİşŞğĞçÇöÖüÜčČšŠžŽ]/;
const TURKISH_TO_UZ = { 'ç': 'ch', 'Ç': 'Ch', 'ş': 'sh', 'Ş': 'Sh', 'ğ': "g'", 'Ğ': "G'", 'ı': 'i', 'İ': 'I', 'ö': "o'", 'Ö': "O'", 'ü': 'u', 'Ü': 'U',
  'č': 'ch', 'Č': 'Ch', 'š': 'sh', 'Š': 'Sh', 'ž': 'j', 'Ž': 'J' };
const turkishToUzbek = (t) => String(t || '').replace(/[ıİşŞğĞçÇöÖüÜčČšŠžŽ]/g, c => TURKISH_TO_UZ[c] || c);

// Model o‘zbekchani ba’zan KIRILL yozuvida qaytaradi (“салом” , “рахмат”). Bu gapning o‘zi to‘g‘ri —
// faqat yozuvi noto‘g‘ri. Tashlab yubormasdan yoki kirillni ko‘rsatmasdan — o‘zbek lotiniga o‘giramiz.
const CYRILLIC = /[Ѐ-ӿ]/;
const CYR_MULTI = [
  ['ё', 'yo'], ['Ё', 'Yo'], ['ж', 'j'], ['Ж', 'J'], ['х', 'x'], ['Х', 'X'], ['ц', 'ts'], ['Ц', 'Ts'],
  ['ч', 'ch'], ['Ч', 'Ch'], ['ш', 'sh'], ['Ш', 'Sh'], ['щ', 'sh'], ['Щ', 'Sh'], ['ю', 'yu'], ['Ю', 'Yu'],
  ['я', 'ya'], ['Я', 'Ya'], ['ў', 'o‘'], ['Ў', 'O‘'], ['ғ', 'g‘'], ['Ғ', 'G‘'], ['қ', 'q'], ['Қ', 'Q'],
  ['ҳ', 'h'], ['Ҳ', 'H'], ['ъ', '’'], ['Ъ', '’'], ['ь', ''], ['Ь', ''],
];
const CYR_ONE = {
  а: 'a', А: 'A', б: 'b', Б: 'B', в: 'v', В: 'V', г: 'g', Г: 'G', д: 'd', Д: 'D', е: 'e', Е: 'E',
  з: 'z', З: 'Z', и: 'i', И: 'I', й: 'y', Й: 'Y', к: 'k', К: 'K', л: 'l', Л: 'L', м: 'm', М: 'M',
  н: 'n', Н: 'N', о: 'o', О: 'O', п: 'p', П: 'P', р: 'r', Р: 'R', с: 's', С: 'S', т: 't', Т: 'T',
  у: 'u', У: 'U', ф: 'f', Ф: 'F', э: 'e', Э: 'E',
};
function cyrillicToLatin(t) {
  let s = String(t || '');
  for (const [c, r] of CYR_MULTI) s = s.split(c).join(r);
  return s.replace(/[Ѐ-ӿ]/g, c => (CYR_ONE[c] !== undefined ? CYR_ONE[c] : c));
}

// Model shovqinda bir so‘zni ketma-ket 3+ marta takrorlaydi (“och och och”) — o‘zbekchada bunday takror yo‘q (ko‘pi 2: “tez-tez”).
// 3+ ketma-ket bir xil so‘zni bittaga tushiramiz; 2 ta (ataylab urg‘u) tegilmaydi.
const REPEAT = /\b([\p{L}'’‘]+)(\s+\1){2,}\b/giu;
function collapseRepeats(t) { return String(t || '').replace(REPEAT, '$1'); }

// Model sukut/shovqinda “[Music]”, “[Applause]”, “(laughs)” kabi sahna teglarini to‘qiydi — bular odam gapi emas.
const SOUND_TAG = /\s*[\[(](?:music|applause|laughter|laughs?|noise|silence|sound|background music|музыка|аплодисменты|смех)[\])]\s*/gi;

// Modellar sukutda o‘zlaridan “No.”, “Thank you.”, “Bye.” qo‘shib yuboradi (“…aytib.No.”).
const TRAILING_HALLUCINATION = /(?:^|(?<=[.!?…]))\s*(?:no|yes|okay|ok|thank you|thanks|bye|goodbye|you|so|hmm|uh|um)[.!?\s]*$/i;
// Video-outro iboralari — o‘zbek/ingliz gapida HECH QACHON odam aytmaydi; chegaradan qat’i nazar oxiridan olib tashlaymiz.
const TRAILING_OUTRO = /[\s,.;:-]*(?:thank you for watching|thanks for watching|please subscribe|like and subscribe|don'?t forget to subscribe|subscribe to (?:my|our) channel|see you next time)[.!?\s]*$/i;

async function transcribe({ provider = 'gemini', apiKey, model, wavBase64, hint, fast = false }) {
  const base = [
    'Quyidagi audioni so‘zma-so‘z matnga aylantir. Faqat aytilgan gapni yoz.',
    'MUHIM: gapiruvchi FAQAT ikki tilda gapiradi — O‘ZBEKCHA (lotin yozuvi) yoki INGLIZCHA.',
    'Boshqa hech qanday tilga yozma. Koreys, xitoy, yapon, arab, rus yozuvini ISHLATMA.',
    'O‘zbekcha so‘zlarni turkcha, ozarbayjoncha, qozoqcha yoki qirg‘izchaga o‘xshatib yozma: ç, ş, ğ, ı, ö, ü ' +
      'harflari YO‘Q — o‘zbek lotinida o‘, g‘, sh, ch, ng. Gapiruvchi turk emas, o‘zbek.',
    'FAQAT LOTIN yozuvida yoz — kirill (rus) harflarini ISHLATMA: “салом” emas “salom”, “рахмат” emas “rahmat”, ' +
      '“хоп” emas “xo‘p”. O‘zbekcha o‘/g‘ tovushlarini o‘ va g‘ bilan yoz (“огир” emas “og‘ir”, “учун” emas “uchun”).',
    'Gapiruvchi ba’zan TEZ gapiradi va so‘zlar qo‘shilib ketadi — baribir butun gapni oxirigacha yoz, ' +
      'so‘z tashlab yuborma, qisqartirma.',
    // 1.47.2: egasi savolga BITTA so'z bilan javob beradi — “qil”, “ha”, “yo‘q”, “mayli”, “bajar”,
    // “och”, “yop”, “to‘xta”. Ilgari bunday juda qisqa audio “tushunarsiz” deb bo‘sh qaytardi.
    'Audio juda QISQA bo‘lishi mumkin — bitta so‘z (masalan: qil, bajar, ha, yo‘q, mayli, och, yop, to‘xta, ' +
      'davom, yubor). Aniq eshitilgan bitta so‘zni ham AYNAN yoz, bo‘sh qaytarma.',
    'Agar tushunarsiz yoki shovqin bo‘lsa — taxmin qilma, bo‘sh matn qaytar.',
    'Aytilmagan so‘z qo‘shma: gap oxiriga o‘zingdan “No”, “Thank you”, “Bye” yozma.',
    'Izoh berma, javob berma, tarjima qilma, tinish belgilarini tabiiy qo‘y.',
    'Hech narsa eshitilmasa yoki jim bo‘lsa — bo‘sh matn qaytar.',
    hint ? `Kontekst (nomlar to‘g‘ri yozilishi uchun): ${hint}` : '',
    hint ? 'Agar aytilgan dastur, odam yoki atama nomi shu ro‘yxatdagi biror nomga o‘xshab eshitilsa — uni ' +
      'AYNAN ro‘yxatdagidek yoz (taxminiy imlo emas).' : '',
  ];
  const schema = { type: 'OBJECT', properties: { text: { type: 'STRING' }, lang: { type: 'STRING' } }, required: ['text', 'lang'] };
  // Lite modellar o‘zbekchani yomon eshitadi — avval asosiy model, lite faqat zaxira. Umumiy kutish 35 s:
  // ilgari 4 model × 45 s = ovoz “qotib qolgandek” ko‘rinardi.
  const chain = uniq([...TEXT_FALLBACKS, ...LITE_FALLBACKS]);
  const run = async (extra = '') => {
    const body = {
      // 1.51.0: fast (uyg'otuvchi so'z) — QISQA ko'rsatma: kirish tokenlari kam bo'lsa javob tezroq keladi.
      systemInstruction: { parts: [{ text: fast
        ? ['Audioni so‘zma-so‘z lotin yozuvidagi matnga aylantir (o‘zbekcha yoki inglizcha). Faqat aytilganini yoz; bitta qisqa so‘z bo‘lsa ham yoz.',
           'Tushunarsiz yoki jim bo‘lsa — bo‘sh matn qaytar. Hech narsa qo‘shma.', hint ? `Kontekst: ${hint}` : ''].filter(Boolean).join('\n')
        : base.concat(extra ? [extra] : []).filter(Boolean).join('\n') }] },
      contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/wav', data: wavBase64 } }] }],
      generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: schema, thinkingConfig: { thinkingLevel: 'minimal' } },
    };
    // 1.48.1: fast (uyg'otuvchi so'z) — qisqa kutish, qayta urinishsiz: "Suhbat" 8 s kutmasin.
    const { data, model: used } = await generate({ apiKey, model, body, fallbacks: chain, timeoutMs: fast ? 6000 : 20000, totalMs: fast ? 9000 : 35000 });
    return { p: parseJsonLoose(textOf(data)) || {}, used };
  };

  let { p, used } = await run();
  if (fast) return cleanTranscript(p, used);
  if (TURKISH_LEAK.test(String((p && p.text) || ''))) {
    // Turkcha eshitilgan — bir marta aniq ko‘rsatma bilan qayta. Bo‘lmasa harflarni o‘zbekchaga o‘giramiz.
    try {
      const again = await run('DIQQAT: oldingi urinishda turkcha so‘zlar chiqdi. Gapiruvchi O‘ZBEK. Turkchaga o‘xshab eshitilgan har so‘zni ' +
        'o‘zbekcha o‘qi (“açık” emas — “ochiq”, “kanka” emas — “do‘stim”, “yok” emas — “yo‘q”). Faqat o‘zbek lotin yozuvi.');
      if (!TURKISH_LEAK.test(String((again.p && again.p.text) || ''))) { p = again.p; used = again.used; }
    } catch (_) { /* birinchi natija qoladi */ }
  }
  let out = cleanTranscript(p, used);
  // Uzun audio (2.5 s+) deyarli bo'sh matn berdi — tez/past gapirilganda model gapni tashlab
  // yuborgani. Bir marta "diqqat bilan qayta eshit" bilan takror; uzunroq natija yutadi.
  const durSec = Math.max(0, (String(wavBase64 || '').length * 0.75 - 44) / 32000);
  const wordCount = (t) => String(t || '').split(/\s+/).filter(Boolean).length;
  if (durSec >= 2.5 && wordCount(out.text) < 2) {
    try {
      const again = await run('DIQQAT: bu audioda ' + Math.round(durSec) + ' soniya ovoz bor — unda to‘liq gap aytilgan. ' +
        'Diqqat bilan QAYTA eshit: tez yoki past aytilgan so‘zlarni ham yoz. Faqat chin sukut bo‘lsa bo‘sh qaytar.');
      const o2 = cleanTranscript(again.p, again.used);
      if (wordCount(o2.text) > wordCount(out.text)) out = o2;
    } catch (_) { /* birinchi natija qoladi */ }
  }
  return out;
}

/** Drop a transcript in a script he does not speak — it is a hallucination, not his words. */
function cleanTranscript(p, model) {
  let text = String((p && p.text) || '').trim();
  if (text && TRANSCRIBE_SCRIPT.test(text)) text = '';     // CJK/arab/ibroniy/... — odam gapi emas
  const lang = /^en/i.test((p && p.lang) || '') ? 'en' : 'uz';
  if (text) {
    if (CYRILLIC.test(text)) text = cyrillicToLatin(text);  // kirill o‘zbekcha → lotin
    text = turkishToUzbek(text);
    text = text.replace(SOUND_TAG, ' ').replace(/\s{2,}/g, ' ').trim();   // [Music]/(laughs) — to‘qima
    text = collapseRepeats(text);                                         // “och och och” → “och” (STT takrori; o‘zbekchada 3+ takror yo‘q)
    text = text.replace(TRAILING_OUTRO, '').trim();                       // “thanks for watching” — hech qachon odam gapi emas
    // O‘zbekcha uzun gap oxiriga yopishgan “No.” — model to‘qigan; qisqa “No.”/“Yes.” (butun gap) tegilmaydi.
    if (lang === 'uz' && text.split(/\s+/).length >= 4) text = text.replace(TRAILING_HALLUCINATION, '').trim();
  }
  return { text, lang, model };
}

module.exports = { isProxyKey, groundedSearch, groundSources, listModels, testKey, explainError, generate, jsonCall, textCall, chatWithAudio, transcribe, cleanTranscript, extractMemory, ttsPreview, buildSystemPrompt, timeContext, parseJsonLoose, textOf, isClaudeEngine, pickBest, modelVersion, modelTier, cyrillicToLatin, CLAUDE_ENGINES, TEXT_FALLBACKS, LITE_FALLBACKS, TTS_MODELS };
