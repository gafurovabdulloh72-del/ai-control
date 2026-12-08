// Anthropic (Claude) Messages API helpers — main process only, so the key never reaches the renderer.
// NOTE: the Messages API accepts text / image / PDF only. There is NO audio input and no realtime
// speech socket, so Claude can be the brain but never the ear. Voice always comes from Edge TTS.
const BASE = 'https://api.anthropic.com/v1';
const API_VERSION = '2023-06-01';

const TEXT_FALLBACKS = ['claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5-5', 'claude-sonnet-5'];

// Shown in the settings dropdown (id + Uzbek label).
const MODELS = [
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5 — muvozanatli (tavsiya)' },
  { id: 'claude-opus-5-5', label: 'Opus 5.5 — eng aqlli, sekinroq' },
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5 — eng tez va arzon' },
];

const DEFAULT_MODEL = 'claude-sonnet-5-5';

function uniq(arr) { return [...new Set(arr.filter(Boolean))]; }

async function errorText(res) {
  let msg = `HTTP ${res.status}`;
  try {
    const j = await res.json();
    if (j && j.error && j.error.message) msg += `: ${j.error.message}`;
  } catch (_) {}
  return msg;
}

// Akkaunt rejimi: kalit "proxy|<server>|<token>" bo'lsa, so'rov to'g'ridan-to'g'ri
// Anthropic'ka emas, AI Suhbat serverining /api/claude passthrough'iga boradi — haqiqiy
// kalit serverda turadi, foydalanuvchi kalit kiritmaydi (lib/account.js proxyKey).
function isProxyKey(k) { return /^proxy\|/.test(String(k || '')); }

async function request(apiKey, path, body, { method = 'POST', timeoutMs = 60000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let url = `${BASE}${path}`;
  let headers = {
    'content-type': 'application/json',
    'x-api-key': apiKey,
    'anthropic-version': API_VERSION,
  };
  if (isProxyKey(apiKey)) {
    const [, server, token] = String(apiKey).split('|');
    url = server.replace(/\/+$/, '') + '/api/claude';
    headers = { 'content-type': 'application/json', authorization: `Bearer ${token}` };
  }
  try {
    return await fetch(url, {
      method,
      signal: ctrl.signal,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'Vaqt tugadi (timeout)' : `Tarmoq xatosi: ${e.message}`);
  } finally { clearTimeout(timer); }
}

async function listModels(apiKey) {
  // Proxy faqat /messages'ni o'tkazadi; akkaunt rejimida ro'yxat — bilingan modellar.
  if (isProxyKey(apiKey)) return MODELS.map(m => m.id);
  const res = await request(apiKey, '/models?limit=100', null, { method: 'GET', timeoutMs: 20000 });
  if (!res.ok) throw new Error(await errorText(res));
  const data = await res.json();
  return (data.data || []).map(m => m.id);
}

// Gemini-style schema (UPPERCASE types, `nullable`) -> JSON Schema that Claude's tool input accepts.
function toJsonSchema(s) {
  if (!s || typeof s !== 'object') return s;
  const out = {};
  if (s.type) out.type = String(s.type).toLowerCase();
  if (s.description) out.description = s.description;
  if (s.nullable && out.type) out.type = [out.type, 'null'];
  if (s.properties) {
    out.properties = {};
    for (const [k, v] of Object.entries(s.properties)) out.properties[k] = toJsonSchema(v);
  }
  if (s.items) out.items = toJsonSchema(s.items);
  if (Array.isArray(s.required)) out.required = s.required;
  if (Array.isArray(s.enum)) out.enum = s.enum;
  if (out.type === 'object' && !out.properties) out.properties = {};
  return out;
}

function textOf(data) {
  const parts = (data && data.content) || [];
  return parts.filter(p => p && p.type === 'text').map(p => p.text || '').join('').trim();
}

function toolInputOf(data, name) {
  const parts = (data && data.content) || [];
  const block = parts.find(p => p && p.type === 'tool_use' && (!name || p.name === name));
  return block ? block.input : null;
}

function parseJsonLoose(s) {
  if (!s) return null;
  try { return JSON.parse(s); } catch (_) {}
  const m = String(s).match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch (_) {} }
  return null;
}

function friendlyError(status, msg) {
  if (status === 401) return new Error('Claude kalit noto‘g‘ri (401). Sozlamalardan tekshiring.');
  if (status === 403) return new Error('Claude kalitida ruxsat yo‘q (403).');
  if (status === 429) return new Error('Claude limiti (429). Bir oz kuting yoki arzonroq modelni tanlang.');
  if (status === 529) return new Error('Claude hozir band (529). Bir necha soniyadan keyin qayta urinadi.');
  if (status >= 500) return new Error(`Claude serverida xato (${status}). Qayta urinib ko‘ring.`);
  return new Error(msg);
}

/**
 * One Messages API call, with model fallback on "unknown model" and one retry on 429/5xx.
 * Pass `schema` (Gemini- or JSON-Schema shaped) to force structured output through a tool call —
 * that is far more reliable than asking Claude for raw JSON in prose.
 */
async function chat({
  apiKey, model, system, messages,
  schema, schemaName = 'javob',
  temperature = 0.7, maxTokens = 1600,
  fallbacks = TEXT_FALLBACKS, timeoutMs = 60000,
}) {
  if (!apiKey) throw new Error('Claude kaliti kiritilmagan');
  const models = uniq([model, ...fallbacks]);
  if (!models.length) models.push(DEFAULT_MODEL);   // never end up with nothing to call
  let lastErr = null;

  for (const m of models) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const body = buildBody({ model: m, maxTokens, messages, system, schema, schemaName, temperature });

      let res;
      try { res = await request(apiKey, '/messages', body, { timeoutMs }); }
      catch (e) { lastErr = e; break; }

      if (res.ok) {
        const data = await res.json();
        return {
          model: m,
          text: textOf(data),
          json: schema ? toolInputOf(data, schemaName) : null,
          usage: data.usage || null,
          data,
        };
      }

      const msg = await errorText(res);

      // Newer models reject `temperature` outright. Remember that and send the same
      // request again without it — this must be checked BEFORE the unknown-model rule,
      // because the message happens to contain the word "model".
      if (res.status === 400 && /temperature/i.test(msg)) {
        NO_TEMPERATURE.add(m);
        if (attempt < 2) continue;
      }
      if (res.status === 400 && /cache_control|cache/i.test(msg)) {
        NO_CACHE.add(m);
        if (attempt < 2) continue;
      }

      lastErr = friendlyError(res.status, msg);
      // unknown / unavailable model -> try the next one in the list
      if (res.status === 404 || (res.status === 400 && /model/i.test(msg))) { lastErr = new Error(msg); break; }
      // transient -> short retry on the same model, then let the fallback list do its job.
      // Throwing here was the bug: a rate-limited Sonnet failed the whole turn while Haiku,
      // sitting right there in the fallback list, was free.
      if (res.status === 429 || res.status >= 500) {
        if (attempt < 2) { await new Promise(r => setTimeout(r, 1200 * (attempt + 1))); continue; }
        break;
      }
      throw lastErr;
    }
  }
  throw lastErr || new Error('Claude modeli topilmadi');
}

function clamp(v, lo, hi, d) { const n = Math.round(Number(v)); return Number.isNaN(n) ? d : Math.max(lo, Math.min(hi, n)); }

// Models that answered "`temperature` is deprecated for this model" — never send it to them again.
const NO_TEMPERATURE = new Set();

// Prompt caching. The system prompt (persona + memory + the Mac index brief) and the 56 tool
// definitions come to roughly 7,000 tokens, and they were being sent again, in full, on every
// turn and on every round of the agent loop — the model re-read all of it before it began to
// answer. They are byte-identical between turns, so marking the end of each block lets the
// server reuse its own work: the first reply of a session costs the same, every one after it
// starts noticeably sooner. If a model ever rejects the marker we stop sending it to that one.
const NO_CACHE = new Set();
const CACHE = { type: 'ephemeral' };

function withCache(model, { system, tools }) {
  if (NO_CACHE.has(model)) return { system, tools };
  const out = {};
  // Only worth a cache block when there is something substantial to cache.
  if (typeof system === 'string' && system.length > 2000) {
    out.system = [{ type: 'text', text: system, cache_control: CACHE }];
  } else if (system) out.system = system;
  if (tools && tools.length) {
    // One marker on the last tool caches the whole array before it.
    out.tools = tools.map((t, i) => (i === tools.length - 1 ? { ...t, cache_control: CACHE } : t));
  }
  return out;
}

function buildBody({ model, maxTokens, messages, system, schema, schemaName, temperature, tools }) {
  const m = model || DEFAULT_MODEL;
  const body = { model: m, max_tokens: maxTokens, messages };
  if (typeof temperature === 'number' && !NO_TEMPERATURE.has(m)) {
    body.temperature = Math.max(0, Math.min(1, temperature));
  }
  let outTools = null;
  if (schema) {
    outTools = [{
      name: schemaName,
      description: 'Natijani shu vosita orqali qaytar. Boshqa matn yozma.',
      input_schema: toJsonSchema(schema),
    }];
    body.tool_choice = { type: 'tool', name: schemaName };
  } else if (tools && tools.length) {
    outTools = tools;
  }
  const cached = withCache(m, { system, tools: outTools });
  if (cached.system) body.system = cached.system;
  if (cached.tools) body.tools = cached.tools;
  return body;
}

function historyToMessages(history, lastText) {
  const out = [];
  for (const h of (history || []).slice(-24)) {
    if (!h || !h.text) continue;
    const role = h.role === 'model' ? 'assistant' : 'user';
    // Claude rejects two messages in a row from the same role — merge them.
    if (out.length && out[out.length - 1].role === role) out[out.length - 1].content += '\n' + h.text;
    else out.push({ role, content: h.text });
  }
  const text = lastText || '(salomlash)';
  if (out.length && out[out.length - 1].role === 'user') out[out.length - 1].content += '\n' + text;
  else out.push({ role: 'user', content: text });
  if (out[0].role !== 'user') out.unshift({ role: 'user', content: '(suhbat boshlandi)' });
  return out;
}

const REPLY_SCHEMA = {
  type: 'OBJECT',
  properties: {
    lang: { type: 'STRING', description: '"uz" yoki "en"' },
    mood: { type: 'STRING', description: 'foydalanuvchining hozirgi holati, 1-2 so‘z, o‘zbekcha, kichik harf' },
    valence: { type: 'INTEGER', description: '-2 (juda yomon) .. 2 (juda yaxshi)' },
    energy: { type: 'INTEGER', description: '0 (holsiz) .. 2 (jo‘shqin)' },
    reply: { type: 'STRING', description: 'og‘zaki javob — tabiiy gap, ro‘yxat yo‘q, belgi yo‘q' },
    game: {
      type: 'OBJECT', nullable: true,
      properties: { score_user: { type: 'INTEGER' }, score_ai: { type: 'INTEGER' }, round: { type: 'INTEGER' }, status: { type: 'STRING' } },
    },
  },
  required: ['lang', 'mood', 'valence', 'energy', 'reply'],
};

/**
 * Brain turn: the user's words are ALREADY text (transcribed by the ear, or typed).
 * Returns the same shape the Gemini/OpenAI backup engines return, so the renderer needs no special case.
 */
async function chatTurn({ apiKey, model, systemPrompt, history, text, maxTokens = 1200 }) {
  const r = await chat({
    apiKey, model,
    system: systemPrompt,
    messages: historyToMessages(history, text),
    schema: REPLY_SCHEMA,
    schemaName: 'javob',
    temperature: 0.9,
    maxTokens,
  });
  const p = r.json || parseJsonLoose(r.text);
  if (!p || typeof p.reply !== 'string' || !p.reply.trim()) throw new Error('Claude javobi tushunarsiz');
  return {
    userSaid: text || '',
    lang: /^en/i.test(p.lang || '') ? 'en' : 'uz',
    reply: p.reply.trim(),
    model: r.model,
    mood: typeof p.mood === 'string' ? p.mood.trim() : '',
    valence: clamp(p.valence, -2, 2, 0),
    energy: clamp(p.energy, 0, 2, 1),
    game: p.game && typeof p.game === 'object' ? p.game : null,
    usage: r.usage,
  };
}

// Gemini-style tool declarations -> Claude tools
function toClaudeTools(decls) {
  return (decls || []).map(d => ({
    name: d.name,
    description: d.description || '',
    input_schema: toJsonSchema(d.parameters || { type: 'OBJECT', properties: {} }),
  }));
}

// A tool result may carry a picture (take_screenshot); Claude accepts an image block here.
function toolResultBlock(id, out) {
  if (out && out.error) return { type: 'tool_result', tool_use_id: id, is_error: true, content: String(out.error).slice(0, 1500) };
  const r = (out && out.result) || {};
  if (r.image && r.image.base64) {
    const rest = { ...r }; delete rest.image;
    const content = [{ type: 'image', source: { type: 'base64', media_type: r.image.mediaType || 'image/png', data: r.image.base64 } }];
    if (Object.keys(rest).length) content.push({ type: 'text', text: JSON.stringify(rest) });
    return { type: 'tool_result', tool_use_id: id, content };
  }
  // Cutting JSON at 12000 characters produced something that was not JSON at all. Say so
  // instead, so the model knows the result was shortened rather than guessing at a dangling
  // brace.
  const json = JSON.stringify(r);
  const content = json.length > 12000
    ? json.slice(0, 12000) + ' …[natija uzun edi, qisqartirildi]'
    : json;
  return { type: 'tool_result', tool_use_id: id, content };
}

/**
 * Agentic turn: Claude may call tools, see their results and keep going until it has an answer.
 * onTool(name, args) must resolve to { ok: true, result } or { ok: false, error } — that is where
 * the app asks the user before anything destructive runs.
 */
// ---------- Qotib qolishdan himoya ----------
// Haqiqiy holat: "tugma bosyapti…" — model bir xil bosishni cheksiz takrorlab, natija o'zgarmasa
// ham yangi yo'l izlamagan. Qoida: bir xil qadam bir xil natija bersa — uchinchisini bajarmaymiz,
// modelga "bu yo'l yopiq, boshqasini tut" deymiz; ogohlantirishlar ko'payib ketsa — to'xtatamiz.
function stableJson(v) {
  if (Array.isArray(v)) return '[' + v.map(stableJson).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stableJson(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}

// Ikki marta qilinmasligi kerak bo'lgan ishlar. Egasi aytmagan bo'lsa, AYNAN shu ish
// (bir xil argumentlar) bir martadan ortiq bajarilmaydi: bitta eslatma ikki marta
// qo'shilsa yoki bitta xabar ikki marta yuborilsa — buni orqaga qaytarib bo'lmaydi.
// Oynaning ichida emas, butun navbat davomida eslanadi (`done`), chunki takror
// 12 qadamdan keyin ham kelishi mumkin.
const ONCE = new Set(['note_add', 'reminder_add', 'calendar_add']);
/** Uzun matnni ikkinchi marta yozish — deyarli har doim takror (qisqa "1", "ha" emas). */
function onceOnly(name, args) {
  if (ONCE.has(name)) return true;
  if (name === 'type_text') return String((args && args.text) || '').length >= 40;
  return false;
}

class LoopGuard {
  constructor({ window = 10, sameFail = 2, sameResult = 3, failStreak = 6, maxBlocks = 3, hardFailStreak = 10 } = {}) {
    Object.assign(this, { window, sameFail, sameResult, failStreak, maxBlocks, hardFailStreak });
    this.recent = [];          // {sig, ok, res}
    this.done = new Set();     // bir marta muvaffaqiyatli bajarilgan "takrorlanmas" ishlar
    this.fails = 0;            // ketma-ket xatolar
    this.blocks = 0;           // nechta qadam rad etildi
    this.stop = false;
  }
  static sig(name, args) { return name + '|' + stableJson(args || {}); }

  /** Bajarishdan oldin. Qaytsa — bajarma, modelga shu xabarni ber. */
  before(name, args) {
    if (name === 'wait' || name === 'say_progress') return null;   // takrori odatiy
    const sig = LoopGuard.sig(name, args);
    // Bu "aylanib qolish" emas, shunchaki takror — shuning uchun ish TO'XTATILMAYDI,
    // modelga "allaqachon qilingan" deb aytiladi va u davom etadi.
    if (this.done.has(sig)) {
      return {
        message: `“${name}” AYNAN shu argumentlar bilan allaqachon bajarildi — ikkinchi marta qilinmaydi ` +
          '(ikkita bir xil eslatma/xabar/fayl chiqib ketmasin). Natijani tekshir: agar joyida bo‘lsa, ' +
          'ishni tugatilgan deb hisobla; biror narsa o‘zgarishi kerak bo‘lsa, BOSHQA argument bilan qil.',
      };
    }
    const same = this.recent.filter(r => r.sig === sig);
    const failed = same.filter(r => !r.ok).length;
    let why = '';
    if (failed >= this.sameFail) {
      why = `“${name}” shu argumentlar bilan ${failed} marta XATO berdi — yana urinish foydasiz.`;
    } else if (same.length >= this.sameResult - 1) {
      const last = same.slice(-(this.sameResult - 1));
      if (last.every(r => r.res === last[0].res)) {
        why = `“${name}” bir xil argumentlar bilan ${same.length} marta bajarildi va natija O‘ZGARMADI.`;
      }
    }
    if (!why) return null;
    this.blocks++;
    if (this.blocks >= this.maxBlocks) this.stop = true;
    return {
      message: why + ' Bu yo‘l ishlamayapti. BOSHQA yo‘l tut: boshqa vosita (masalan click o‘rniga press_keys yoki ' +
        'menu_click; find_on_screen bilan yangi koordinata; read_window/see_screen bilan ekranni qayta o‘qi) ' +
        'yoki boshqa argument. Hech narsa o‘zgarmagan bo‘lsa, ekranni o‘qib, nima to‘sqinlik qilayotganini aniqla.' +
        (this.stop ? ' DIQQAT: bu oxirgi ogohlantirish — ish to‘xtatiladi.' : ''),
    };
  }

  /** Bajarilgandan keyin. out — {ok, result|error}. Ogohlantirish matni qaytishi mumkin. */
  after(name, args, out) {
    const ok = !!(out && out.ok);
    const res = ok ? stableJson(out.result).slice(0, 600) : 'ERR:' + String((out && out.error) || '').slice(0, 200);
    const sig = LoopGuard.sig(name, args);
    if (ok && onceOnly(name, args)) this.done.add(sig);
    this.recent.push({ sig, ok, res });
    if (this.recent.length > this.window) this.recent.shift();
    this.fails = ok ? 0 : this.fails + 1;
    if (this.fails >= this.hardFailStreak) { this.stop = true; }
    if (!ok && this.fails === this.failStreak) {
      return `Ketma-ket ${this.fails} ta vosita xato berdi. To‘xta va o‘yla: nima uchun? Butunlay boshqa usul tanla yoki nima to‘sqinlik qilayotganini ayt.`;
    }
    return '';
  }
}

function withToolTimeout(promise, ms, name) {
  let t;
  return Promise.race([
    promise,
    new Promise(resolve => { t = setTimeout(() => resolve({ ok: false, error: `“${name}” ${Math.round(ms / 1000)} soniyada javob bermadi — boshqa yo‘l tut.` }), ms); }),
  ]).finally(() => clearTimeout(t));
}
const defaultToolTimeout = (name) => (/^(adobe_|premiere_)/.test(name) ? 20 * 60000 : 90000);

async function chatAgent({
  apiKey, model, system, messages, tools,
  onTool, onStep = null, maxRounds = 8, maxTokens = 2000, temperature = 0.7, timeoutMs = 90000,
  budgetMs = 0, shouldStop = null, toolTimeout = defaultToolTimeout,
}) {
  if (!apiKey) throw new Error('Claude kaliti kiritilmagan');
  const convo = messages.slice();
  const claudeTools = toClaudeTools(tools);
  const used = [];
  let lastModel = model;
  // Work on screen takes many more steps than a chat answer: open the app, look, click,
  // type, press, check. Eight rounds ran out in the middle of a Telegram message and the
  // loop returned whatever text it happened to have, so the assistant simply stopped with
  // the chat open and nothing said. A wall-clock budget bounds it by the thing that
  // actually matters — how long the user is waiting — instead of a step count.
  const deadline = budgetMs ? Date.now() + budgetMs : 0;
  let stoppedEarly = '';
  const guard = new LoopGuard();
  const cancelled = () => { try { return !!(shouldStop && shouldStop()); } catch (_) { return false; } };

  let netRetries = 0;
  for (let round = 0; round < maxRounds; round++) {
    if (cancelled()) { stoppedEarly = 'bekor'; break; }
    if (deadline && Date.now() > deadline) { stoppedEarly = 'vaqt'; break; }
    const body = buildBody({ model, maxTokens, messages: convo, system, temperature, tools: claudeTools });

    let res;
    try { res = await request(apiKey, '/messages', body, { timeoutMs }); }
    catch (e) {
      // A dropped connection halfway through a job used to end the whole turn. One retry
      // costs a second and saves the work already done.
      if (netRetries++ < 1) { round--; await new Promise(r => setTimeout(r, 1000)); continue; }
      throw e;
    }

    if (!res.ok) {
      const msg = await errorText(res);
      // These are not real rounds of work — retrying must not eat the step budget.
      if (res.status === 400 && /temperature/i.test(msg) && !NO_TEMPERATURE.has(model)) {
        NO_TEMPERATURE.add(model);
        round--;
        continue;
      }
      if (res.status === 400 && /cache_control|cache/i.test(msg) && !NO_CACHE.has(model)) {
        NO_CACHE.add(model);
        round--;
        continue;
      }
      if ((res.status === 429 || res.status >= 500) && netRetries++ < 2) {
        await new Promise(r => setTimeout(r, 1200 * netRetries));
        round--;
        continue;
      }
      throw friendlyError(res.status, msg);
    }
    netRetries = 0;

    const data = await res.json();
    lastModel = data.model || lastModel;
    const blocks = data.content || [];
    const calls = blocks.filter(b => b.type === 'tool_use');

    if (!calls.length || data.stop_reason !== 'tool_use') {
      // Running out of output tokens mid-thought used to return the fragment as if it were
      // the finished answer. Say it was cut off instead.
      const reply = textOf(data);
      const cut = data.stop_reason === 'max_tokens';
      return {
        reply: cut && reply ? reply + ' …(javob uzilib qoldi)' : reply,
        toolsUsed: used, model: lastModel, rounds: round + 1,
        truncated: cut || undefined, usage: data.usage || null,
      };
    }

    convo.push({ role: 'assistant', content: blocks });
    const results = [];
    for (const call of calls) {
      let out, advice = '';
      if (cancelled()) {
        out = { ok: false, error: 'Foydalanuvchi ishni to‘xtatdi' };
      } else {
        const blocked = guard.before(call.name, call.input);
        if (blocked) {
          out = { ok: false, error: blocked.message };
        } else {
          if (onStep) { try { onStep({ phase: 'call', name: call.name, args: call.input }); } catch (_) {} }
          try { out = await withToolTimeout(Promise.resolve(onTool(call.name, call.input || {})), toolTimeout(call.name), call.name); }
          catch (e) { out = { ok: false, error: e.message }; }
          advice = guard.after(call.name, call.input, out);
        }
      }
      used.push({ name: call.name, args: call.input, ok: !!(out && out.ok), error: out && out.error });
      if (onStep) { try { onStep({ phase: 'result', name: call.name, ok: !!(out && out.ok), error: out && out.error }); } catch (_) {} }
      const block = toolResultBlock(call.id, out && out.ok ? { result: out.result } : { error: (out && out.error) || 'bajarilmadi' });
      if (advice) block.content = typeof block.content === 'string' ? block.content + '\n' + advice : block.content;
      results.push(block);
    }
    convo.push({ role: 'user', content: results });
    // Natijalar to'liq yozilgandan KEYIN to'xtaymiz — har tool_use'ga tool_result bo'lishi shart.
    if (cancelled()) { stoppedEarly = 'bekor'; break; }
    if (guard.stop) { stoppedEarly = 'takror'; break; }
  }

  // Foydalanuvchi o'zi to'xtatdi — model chaqirmaymiz, darhol aniq javob.
  if (stoppedEarly === 'bekor') {
    const last = used.filter(u => u.ok).pop();
    return { reply: last ? `To‘xtatdim. Oxirgi bajarilgani: ${last.name}.` : 'To‘xtatdim.',
             toolsUsed: used, model: lastModel, rounds: used.length, truncated: true, stoppedEarly };
  }

  // Out of budget. Never return silence: say where the work actually got to, so an
  // unfinished job sounds unfinished instead of looking like the assistant gave up.
  // The budget is already spent, so this closing sentence gets a short leash of its own —
  // the default would have allowed another 60s per model across the whole fallback list.
  let finalText = '';
  try {
    const final = await chat({
      apiKey, model, system,
      messages: convo.concat([{ role: 'user', content: stoppedEarly === 'takror'
        ? 'Vositalar to‘xtatildi: bir xil qadamni takrorlab qotib qolding yoki ketma-ket xato berdi. '
          + 'Ishni qayerga yetkazganingni, AYNAN nima ishlamaganini (qaysi vosita, qanday xato) va '
          + 'foydalanuvchi nima qila olishini bir-ikki jumlada ayt. “Bajardim” dema.'
        : 'Vositalar to‘xtatildi (vaqt tugadi). Ishni qayerga yetkazganingni va nima qolganini '
          + 'bir-ikki jumlada ayt. “Bajardim” dema, agar tugatmagan bo‘lsang.' }]),
      temperature, maxTokens: 600, timeoutMs: 20000, fallbacks: [],
    });
    finalText = final.text;
  } catch (_) {
    const last = used[used.length - 1];
    finalText = last
      ? `Vaqt tugadi. Oxirgi bajarganim: ${last.name}. Ishni tugata olmadim.`
      : 'Vaqt tugadi, ishni boshlay olmadim.';
  }
  return { reply: finalText, toolsUsed: used, model: lastModel, rounds: maxRounds, truncated: true,
           stoppedEarly: stoppedEarly || 'qadam' };
}

// Claude cannot hear. Kept so a mis-routed call fails with a clear message instead of a 400.
async function chatWithAudio() {
  throw new Error('Claude ovozni eshitmaydi — avval nutq matnga aylantirilishi kerak (quloq: Gemini yoki OpenAI).');
}

async function testKey(apiKey, model) {
  const r = await chat({
    apiKey, model: model || DEFAULT_MODEL,
    messages: [{ role: 'user', content: 'Javob sifatida faqat shu so‘zni yoz: tayyor' }],
    temperature: 0, maxTokens: 16, timeoutMs: 20000,
  });
  return { ok: true, model: r.model, text: r.text };
}

module.exports = {
  listModels, chat, chatTurn, chatAgent, chatWithAudio, testKey, isProxyKey, LoopGuard, withToolTimeout,
  toJsonSchema, toClaudeTools, toolResultBlock, parseJsonLoose, textOf, toolInputOf, historyToMessages,
  TEXT_FALLBACKS, MODELS, DEFAULT_MODEL, REPLY_SCHEMA, NO_TEMPERATURE, NO_CACHE, buildBody, withCache, onceOnly,
};
