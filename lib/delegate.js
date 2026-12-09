// BOSHQA AI CHATIGA ISH TOPSHIRISH (1.20.0) — "o'zing aytgin".
//
// Egasi: "Claude'ga Google orqali kirib, AI control bo'limiga kirib, uni yana qaytadan
// tizimlagin — yoki boshqa chatga kirib mana bu dizaynni to'g'rila. Buni men aytmayman,
// O'ZING aytgin."
//
// Ya'ni ilova brauzerdagi AI chatiga (claude.ai, chatgpt.com, gemini.google.com) kirib,
// kerakli loyiha/suhbatni topib, TOPSHIRIQ MATNINI O'ZI yozib yuboradi va javobni
// o'qib qaytaradi. Egasi faqat maqsadni aytadi ("dizaynni to'g'rila") — to'liq promptni
// ilova tuzadi.
//
// QOIDALAR (loyihaning halollik talabi):
//   1. PAROL YOZILMAYDI. Google/Apple bilan kirishni ilova o'zi bosib o'tmaydi:
//      brauzerdagi mavjud seansdan foydalanadi. Kirilmagan bo'lsa sahifani ochib
//      egasiga BIR MARTA "Continue with Google" ni bosishni aytadi va shu bilan
//      to'xtaydi (`needLogin: true`) — hech narsa to'qimaydi.
//   2. "Yubordim" faqat matn maydoniga tushgani VA yuborilgani tasdiqlangandan keyin.
//   3. Javob bo'sh bo'lsa `ok:false` — bo'sh javob "AI shuni dedi" deb berilmaydi.
//   4. Sahifa tanlagichlari o'zgaradi, shuning uchun har biri RO'YXAT: birinchi mos
//      kelgani ishlatiladi, hech biri bo'lmasa umumiy zaxira yo'l (oxirgi
//      contenteditable / eng katta textarea).

const APOS = /[’‘ʻʼ`´]/g;
const low = (s) => String(s == null ? '' : s).replace(APOS, "'").toLowerCase();

const SERVICES = {
  claude: {
    id: 'claude',
    name: 'Claude',
    host: 'claude.ai',
    newUrl: 'https://claude.ai/new',
    homeUrl: 'https://claude.ai/recents',
    // STT "klod/kloud/cloud" deb yozadi (bo'lim 6.14)
    spoken: ['claude', 'klod', 'kloud', 'cloud', 'klaud', "klo'd", 'claud', 'klaudga'],
    editor: ['div.ProseMirror[contenteditable="true"]', 'div[contenteditable="true"]'],
    send: ['button[aria-label*="Send" i]', 'button[type="submit"]'],
    reply: ['div.font-claude-message', '[data-testid="assistant-message"]', 'div[data-is-streaming]'],
    item: ['a[href*="/project/"]', 'a[href*="/chat/"]', 'nav a', 'aside a'],
  },
  chatgpt: {
    id: 'chatgpt',
    name: 'ChatGPT',
    host: 'chatgpt.com',
    newUrl: 'https://chatgpt.com/',
    homeUrl: 'https://chatgpt.com/',
    spoken: ['chatgpt', 'chat gpt', 'gpt', 'chatjipiti', 'chatgipiti', 'openai'],
    editor: ['#prompt-textarea', 'div[contenteditable="true"]', 'textarea'],
    send: ['button[data-testid="send-button"]', 'button[aria-label*="Send" i]'],
    reply: ['div[data-message-author-role="assistant"]', '.markdown'],
    item: ['nav a[href*="/c/"]', 'nav a', 'aside a'],
  },
  gemini: {
    id: 'gemini',
    name: 'Gemini',
    host: 'gemini.google.com',
    newUrl: 'https://gemini.google.com/app',
    homeUrl: 'https://gemini.google.com/app',
    spoken: ['gemini', 'jemini', 'gemeni', 'jimini', 'bard'],
    editor: ['div.ql-editor[contenteditable="true"]', 'div[contenteditable="true"]', 'textarea'],
    send: ['button.send-button', 'button[aria-label*="Send" i]', 'button[aria-label*="Yuborish" i]'],
    reply: ['.model-response-text', 'message-content', '.response-container'],
    item: ['[data-test-id="conversation"]', 'nav a', 'aside a'],
  },
};

const SIGNED_OUT = /(continue with google|sign in|log in|log into|create account|kirish|войти)/i;

// O'zbekcha qo'shimcha nomga YOPISHIB keladi ("klodga", "chatgptda") — `\b` yoki
// "harf emas" chegarasi bu yerda ishlamaydi (bo'lim 11 saboqi).
const SUF = "(?:[ae])?(?:ni|ning|ga|ka|da|dan|dagi|day|dek|cha|niki|si|lar|larni|larga|larda|lardan|larning)?";

/** Gapdan qaysi AI xizmati nazarda tutilganini topadi. Topilmasa null. */
function pickService(text) {
  const t = low(text);
  for (const s of Object.values(SERVICES)) {
    for (const w of s.spoken) {
      const re = new RegExp('(?:^|[^\\p{L}])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + SUF + '(?![\\p{L}\\d])', 'u');
      if (re.test(t)) return s;
    }
  }
  return null;
}

function svc(service) {
  if (service && typeof service === 'object' && service.host) return service;
  const k = low(service);
  return SERVICES[k] || pickService(k) || null;
}

// ---------- sahifa ichida yuguradigan kod ----------
// Har biri BITTA ifoda qaytaradi (JSON satr): brauzer qatlami `execute javascript`
// natijasini satr qilib beradi.

const jsonOf = (expr) => `(function(){try{return JSON.stringify(${expr})}catch(e){return JSON.stringify({error:String(e&&e.message||e)})}})()`;

function probeJs(s) {
  return jsonOf(`(function(){
    var ed=${JSON.stringify(s.editor)}, found=null;
    for (var i=0;i<ed.length;i++){var e=document.querySelector(ed[i]); if(e){found=ed[i];break;}}
    if(!found){
      var all=document.querySelectorAll('[contenteditable="true"],textarea');
      if(all.length) found='(zaxira)';
    }
    var txt=(document.body&&document.body.innerText||'').slice(0,4000);
    return {url:location.href, title:document.title, editor:found, text:txt};
  })()`);
}

function setTextJs(s, text) {
  return jsonOf(`(function(){
    var sels=${JSON.stringify(s.editor)}, el=null;
    for (var i=0;i<sels.length && !el;i++) el=document.querySelector(sels[i]);
    if(!el){
      var c=document.querySelectorAll('[contenteditable="true"]');
      if(c.length) el=c[c.length-1];
      else { var t=document.querySelectorAll('textarea'); el=t.length?t[t.length-1]:null; }
    }
    if(!el) return {ok:false, note:'matn maydoni topilmadi'};
    var v=${JSON.stringify(String(text))};
    el.focus();
    if('value' in el && el.tagName==='TEXTAREA'){
      el.value=v;
      el.dispatchEvent(new Event('input',{bubbles:true}));
    } else {
      // ProseMirror/Quill kabi muharrirlar textContent o'zgarishini ko'rmaydi —
      // insertText haqiqiy foydalanuvchi kiritishi kabi ishlaydi.
      var ok=false;
      try { ok=document.execCommand('insertText',false,v); } catch(e){ ok=false; }
      if(!ok){
        el.textContent=v;
        el.dispatchEvent(new InputEvent('input',{bubbles:true,data:v,inputType:'insertText'}));
      }
    }
    var now=(('value' in el && el.tagName==='TEXTAREA')?el.value:el.innerText)||'';
    return {ok: now.indexOf(v.slice(0,20))>=0, length: now.length};
  })()`);
}

function sendJs(s) {
  return jsonOf(`(function(){
    var sels=${JSON.stringify(s.send)};
    for (var i=0;i<sels.length;i++){
      var b=document.querySelector(sels[i]);
      if(b && !b.disabled){ b.click(); return {ok:true, by:sels[i]}; }
    }
    var eds=${JSON.stringify(s.editor)}, el=null;
    for (var j=0;j<eds.length && !el;j++) el=document.querySelector(eds[j]);
    if(!el){ var c=document.querySelectorAll('[contenteditable="true"]'); el=c.length?c[c.length-1]:null; }
    if(!el) return {ok:false, note:'yuborish tugmasi ham, maydon ham topilmadi'};
    el.focus();
    var o={key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true};
    el.dispatchEvent(new KeyboardEvent('keydown',o));
    el.dispatchEvent(new KeyboardEvent('keypress',o));
    el.dispatchEvent(new KeyboardEvent('keyup',o));
    return {ok:true, by:'Enter'};
  })()`);
}

function clickItemJs(s, name) {
  return jsonOf(`(function(){
    var want=${JSON.stringify(low(name))};
    var sels=${JSON.stringify(s.item)}, seen=[], list=[];
    for (var i=0;i<sels.length;i++){
      var ns=document.querySelectorAll(sels[i]);
      for (var j=0;j<ns.length;j++) list.push(ns[j]);
    }
    if(!list.length) list=[].slice.call(document.querySelectorAll('a,button,[role="button"]'));
    var norm=function(x){return (x||'').replace(/[\\u2019\\u2018\\u02bb\\u02bc]/g,"'").toLowerCase().replace(/\\s+/g,' ').trim();};
    var best=null;
    for (var k=0;k<list.length;k++){
      var t=norm(list[k].innerText||list[k].textContent||list[k].getAttribute('aria-label'));
      if(!t) continue;
      if(seen.length<60) seen.push(t.slice(0,60));
      if(t===want){ best=list[k]; break; }
      if(!best && t.indexOf(want)>=0) best=list[k];
    }
    if(!best) return {ok:false, note:'ro\\'yxatda topilmadi', seen:seen.slice(0,25)};
    best.click();
    return {ok:true, text:norm(best.innerText||best.textContent).slice(0,80)};
  })()`);
}

function lastReplyJs(s) {
  return jsonOf(`(function(){
    var sels=${JSON.stringify(s.reply)};
    for (var i=0;i<sels.length;i++){
      var ns=document.querySelectorAll(sels[i]);
      if(ns.length){
        var e=ns[ns.length-1];
        var t=(e.innerText||e.textContent||'').trim();
        if(t) return {ok:true, text:t.slice(0,6000), by:sels[i], n:ns.length};
      }
    }
    var body=(document.body&&document.body.innerText||'').trim();
    return {ok:false, text:body.slice(-1500), note:'javob bloki topilmadi'};
  })()`);
}

// ---------- oqim ----------

function parse(raw) {
  try { return JSON.parse(String(raw == null ? '' : raw)); } catch (e) { return { error: 'sahifa javobi o‘qilmadi: ' + String(raw).slice(0, 120) }; }
}
const wait = (ms) => new Promise(r => setTimeout(r, ms));

/**
 * Xizmat varag'ini ochadi/fokuslaydi va kirilganini tekshiradi.
 * @returns {{ok:boolean, needLogin?:boolean, note?:string, url?:string}}
 */
async function open({ service, browser, fresh = false, waitMs = 9000 }) {
  const s = svc(service);
  if (!s) return { ok: false, note: 'Qaysi AI chatiga topshirishni tushunmadim (Claude, ChatGPT, Gemini).' };
  const list = await browser.tabs().catch(() => ({ tabs: [] }));
  const open1 = (list && list.tabs || []).find(t => String(t.url || '').includes(s.host));
  if (open1 && !fresh) await browser.focusTab({ match: s.host }).catch(() => null);
  else await browser.openUrl({ url: fresh ? s.newUrl : s.homeUrl, newTab: !open1 });

  const until = Date.now() + waitMs;
  let p = null;
  for (;;) {
    p = parse(await browser.js(probeJs(s)));
    if (p && p.editor) break;
    if (Date.now() > until) break;
    await wait(700);
  }
  if (p && p.error) return { ok: false, note: `${s.name} sahifasi o‘qilmadi: ${p.error}`, service: s.id };
  if (p && p.editor) return { ok: true, service: s.id, name: s.name, url: p.url };
  const text = (p && p.text) || '';
  if (SIGNED_OUT.test(text)) {
    return {
      ok: false, needLogin: true, service: s.id, name: s.name, url: p && p.url,
      note: `${s.name} hisobiga kirilmagan. Brauzerda sahifa ochildi — BIR MARTA “Continue with Google” ni bosing `
        + '(parolni men yozmayman), keyin yana ayting, qolganini o‘zim qilaman.',
    };
  }
  return { ok: false, service: s.id, name: s.name, note: `${s.name} sahifasida matn maydoni topilmadi (sahifa yuklanmagan bo‘lishi mumkin).` };
}

/** Yon ro'yxatdan loyiha/suhbatni nomi bo'yicha ochadi ("AI control bo'limiga kir"). */
async function openItem({ service, browser, name }) {
  const s = svc(service);
  if (!s) return { ok: false, note: 'xizmat tanilmadi' };
  if (!String(name || '').trim()) return { ok: true, skipped: true };
  const r = parse(await browser.js(clickItemJs(s, name)));
  if (r && r.ok) { await wait(1200); return { ok: true, opened: r.text }; }
  return {
    ok: false,
    note: `“${name}” degan loyiha/suhbat ${s.name} ro‘yxatida topilmadi.`,
    seen: (r && r.seen) || [],
  };
}

/** Topshiriqni yozadi va yuboradi. "Yubordim" faqat tasdiqlangach. */
async function send({ service, browser, text }) {
  const s = svc(service);
  const body = String(text || '').trim();
  if (!s) return { ok: false, note: 'xizmat tanilmadi' };
  if (!body) return { ok: false, note: 'yuboriladigan matn bo‘sh' };
  const put = parse(await browser.js(setTextJs(s, body)));
  if (!put || !put.ok) return { ok: false, note: (put && put.note) || 'matn maydoniga yozilmadi' };
  const go = parse(await browser.js(sendJs(s)));
  // “Yubordim” yolg‘onini oldini olish: matn yozildi, lekin YUBORILMADI — shu aytiladi.
  if (!go || !go.ok) return { ok: false, typed: true, note: 'Yubora olmadim — topshiriq matni maydonda turibdi'
    + (go && go.note ? ` (${go.note})` : '') };
  return { ok: true, sent: true, by: go.by, chars: body.length };
}

/**
 * Javobni kutadi: matn O'SISHDAN to'xtaganda (oqim tugaganda) qaytaradi.
 * Bo'sh javob hech qachon `ok:true` bo'lmaydi.
 */
async function reply({ service, browser, timeoutMs = 120000, stableMs = 4000, pollMs = 2500 }) {
  const s = svc(service);
  if (!s) return { ok: false, note: 'xizmat tanilmadi' };
  const until = Date.now() + timeoutMs;
  let last = '';
  let stableSince = 0;
  let note = '';
  for (;;) {
    const r = parse(await browser.js(lastReplyJs(s)));
    const txt = String((r && r.text) || '').trim();
    if (r && r.note) note = r.note;
    if (txt && txt === last) {
      if (!stableSince) stableSince = Date.now();
      if (Date.now() - stableSince >= stableMs) return { ok: true, text: txt, chars: txt.length };
    } else { stableSince = 0; last = txt; }
    if (Date.now() > until) {
      return last
        ? { ok: true, text: last, chars: last.length, truncated: true, note: 'javob hali oqayotgandi — shu yergacha o‘qidim' }
        : { ok: false, note: note || 'javob kelmadi (vaqt tugadi)' };
    }
    await wait(pollMs);
  }
}

/**
 * Topshiriq matnini ILOVA O'ZI yozadi: egasi faqat maqsadni aytadi.
 * `ask(prompt)` — matn modeli (main.js beradi). Model ishlamasa zaxira: maqsadning
 * o'zi + kontekst (hech narsa to'qilmaydi).
 */
function briefPrompt({ goal, service, chat, ctx = {} }) {
  const s = svc(service);
  return [
    'Sen tajribali muhandisning yordamchisisan. Quyidagi QISQA maqsadni boshqa AI chatiga',
    `yuboriladigan TO‘LIQ topshiriq matniga aylantir (${(s && s.name) || 'AI'}${chat ? `, “${chat}” bo‘limi` : ''}).`,
    '',
    `MAQSAD: ${String(goal || '').trim()}`,
    ctx.app ? `Dastur: ${ctx.app}` : '',
    ctx.project ? `Loyiha: ${ctx.project}` : '',
    ctx.extra ? `Qo‘shimcha: ${ctx.extra}` : '',
    '',
    'QOIDALAR:',
    '1) Faqat topshiriq matnini yoz — izoh, sarlavha, qo‘shtirnoq, “mana” kabi so‘zlar YO‘Q.',
    '2) Birinchi shaxsda, buyruq ohangida yoz (men so‘rayapman degan ma’noda).',
    '3) Aniq bo‘l: nima qilinishi kerak, qayerda, natija nimada ko‘rinadi.',
    '4) Ma’lumot yetmasa — TO‘QIMA, o‘rniga topshiriqda “avval tekshir” deb yoz.',
    '5) 40–120 so‘z. O‘zbek tilida (maqsad boshqa tilda bo‘lsa — o‘sha tilda).',
  ].filter(Boolean).join('\n');
}

async function compose({ goal, service, chat, ctx, ask }) {
  const g = String(goal || '').trim();
  if (!g) return { ok: false, note: 'maqsad bo‘sh' };
  if (typeof ask !== 'function') return { ok: true, text: g, composed: false };
  try {
    const out = await ask(briefPrompt({ goal: g, service, chat, ctx }));
    const t = String(out || '').replace(/^["'«“]+|["'»”]+$/g, '').trim();
    if (t.length >= 20) return { ok: true, text: t, composed: true };
    return { ok: true, text: g, composed: false, note: 'model qisqa javob berdi — maqsadning o‘zi yuborildi' };
  } catch (e) {
    return { ok: true, text: g, composed: false, note: 'topshiriqni yozib berolmadim (' + e.message + ') — maqsadning o‘zi yuborildi' };
  }
}

/** To'liq oqim: och → bo'limni top → topshiriqni yoz → yubor → javobni o'qi. */
async function run({ service, chat, goal, text, browser, ask, newChat = false, waitReply = true, timeoutMs = 120000, ctx }) {
  const s = svc(service) || pickService(`${service || ''} ${goal || ''} ${text || ''}`);
  if (!s) return { ok: false, note: 'Qaysi AI chatiga topshirishni aytmadingiz (Claude, ChatGPT, Gemini).' };

  const opened = await open({ service: s, browser, fresh: newChat && !chat });
  if (!opened.ok) return { ...opened, step: 'open' };

  let where = null;
  if (chat) {
    const it = await openItem({ service: s, browser, name: chat });
    if (!it.ok) return { ...it, ok: false, step: 'chat', service: s.id };
    where = it.opened || chat;
  }

  const msg = text ? { ok: true, text: String(text), composed: false } : await compose({ goal, service: s, chat, ctx, ask });
  if (!msg.ok) return { ...msg, ok: false, step: 'compose' };

  const sent = await send({ service: s, browser, text: msg.text });
  if (!sent.ok) return { ...sent, ok: false, step: 'send', service: s.id, prompt: msg.text };

  const res = { ok: true, service: s.id, name: s.name, chat: where, prompt: msg.text, composed: !!msg.composed, sent: true };
  if (!waitReply) return { ...res, note: 'Yubordim, javobni kutmadim.' };
  const r = await reply({ service: s, browser, timeoutMs });
  if (!r.ok) return { ...res, replied: false, note: `Yubordim, lekin javobni o‘qiy olmadim: ${r.note}` };
  return { ...res, replied: true, reply: r.text, truncated: !!r.truncated };
}

module.exports = {
  SERVICES, SIGNED_OUT, pickService, svc,
  open, openItem, send, reply, compose, briefPrompt, run,
  __js: { probeJs, setTextJs, sendJs, clickItemJs, lastReplyJs },
};
