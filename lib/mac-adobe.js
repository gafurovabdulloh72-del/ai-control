// Premiere Pro and After Effects, driven directly.
//
// He already runs his own bridge panels inside both apps (the AE MCP Bridge / PR MCP Bridge
// he had built earlier). They watch a folder: drop a JSON command in `cmd/`, the panel runs
// it inside the app and writes the answer to `res/`. That is a far better channel than
// clicking around the screen — it reaches the timeline itself, not a picture of it.
//
// Two levels are exposed on purpose:
//   run()    — one of the panel's ~79 named commands (pr_add_text, ae_render_deliver, …)
//   script() — arbitrary ExtendScript inside the app, for everything the named commands
//              do not cover. The panel evaluates it and returns the value.
//
// The honest failure mode matters here. When Premiere is closed the panel is not watching,
// and a command would simply sit in the folder forever. So every call checks the heartbeat
// first and says plainly that the app is not open, which lets the assistant open it and try
// again instead of going quiet.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const HOME = os.homedir();

const APPS = {
  premiere: {
    label: 'Premiere Pro', prefix: 'pr_', dirs: ['bridge-pr', 'bridge'],
    match: /^Adobe Premiere Pro/, proc: 'Adobe Premiere Pro', panel: 'PR MCP Bridge',
    doScript: false,                 // Premiere has no AppleScript DoScript — the panel is the only way in
    launchMs: 150000,                // it is slow to start, and the extension loads after the window
  },
  ae: {
    label: 'After Effects', prefix: 'ae_', dirs: ['bridge-ae'],
    match: /^Adobe After Effects/, proc: 'After Effects', panel: 'AE MCP Bridge',
    doScript: true,                  // AE runs ExtendScript straight from AppleScript, panel or no panel
    launchMs: 120000,
  },
};

// Where his bridge folders live. The first that exists wins; a setting can override it.
const ROOTS = [
  path.join(HOME, 'Desktop', 'mcp premier pro'),
  path.join(HOME, 'Documents', 'mcp premier pro'),
  path.join(HOME, 'mcp premier pro'),
];

let overrideRoot = null;
/** Point at a different bridge root (settings). Pass '' to go back to the defaults. */
function setRoot(dir) { overrideRoot = dir ? String(dir) : null; }

function roots() { return overrideRoot ? [overrideRoot, ...ROOTS] : ROOTS; }

/** The bridge folder for an app, or null when the toolkit is not installed. */
function bridgeDir(app) {
  const spec = APPS[app];
  if (!spec) throw new Error(`Noma'lum dastur: ${app}`);
  for (const root of roots()) {
    for (const d of spec.dirs) {
      const full = path.join(root, d);
      try { if (fs.statSync(full).isDirectory()) return full; } catch (_) {}
    }
  }
  return null;
}

function readJson(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return null; }
}

/**
 * Is the panel watching right now?
 *
 * The panel rewrites heartbeat.json every few seconds while the app is open. A stale file
 * means the app was closed, not that the bridge is broken — worth saying differently.
 */
function heartbeat(app) {
  const dir = bridgeDir(app);
  if (!dir) return { installed: false, alive: false };
  // heartbeat.json is the shared one; the panel and the headless host also write their own.
  for (const name of ['heartbeat.json', 'heartbeat-panel.json', 'heartbeat-headless.json']) {
    const h = readJson(path.join(dir, name));
    if (!h || !h.ts) continue;
    const ageMs = Date.now() - h.ts;
    if (ageMs < 20000) {
      return {
        installed: true, alive: true, ageMs, dir,
        version: h.version || '', host: h.hostVersion || '', kind: h.kind || '',
        ready: h.hostReady !== false, busy: !!h.busy,
        project: h.project || '', projectPath: h.projectPath || '',
        sequence: h.comp || '', serverDir: h.serverDir || '',
      };
    }
  }
  const any = readJson(path.join(dir, 'heartbeat.json'));
  return {
    installed: true, alive: false, dir,
    ageMs: any && any.ts ? Date.now() - any.ts : null,
    project: (any && any.project) || '',
  };
}

/** What the model is told when the app is not reachable — always a next step, never a dead end. */
function notRunning(app) {
  const spec = APPS[app];
  const hb = heartbeat(app);
  if (!hb.installed) {
    return `${spec.label} ko‘prigi topilmadi (bridge papkasi yo‘q). Ko‘prik o‘rnatilmagan bo‘lishi mumkin.`;
  }
  const mins = hb.ageMs ? Math.round(hb.ageMs / 60000) : null;
  return `${spec.label} hozir ochiq emas (ko‘prik ${mins != null ? mins + ' daqiqa' : 'ancha'} javob bermayapti). `
    + `Avval focus_app bilan "${spec.appName}" ni och, 15-20 soniya kut, keyin shu buyruqni qayta yubor.`;
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const newId = () => `${Date.now()}-suhbat${Math.random().toString(36).slice(2, 8)}`;

function sh(cmd, args, { timeout = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(String(stderr || err.message || '').trim().slice(0, 400)));
      resolve(String(stdout).trim());
    });
  });
}
const osa = (script, timeout = 25000) => sh('osascript', ['-e', script], { timeout });
const jsStr = (v) => JSON.stringify(String(v));

/** The installed app's real name — he is on 2026 today, he will not be forever. */
function appBundleName(app) {
  const spec = APPS[app];
  for (const dir of ['/Applications', path.join(HOME, 'Applications')]) {
    try {
      const hit = fs.readdirSync(dir).filter(n => spec.match.test(n)).sort().pop();
      if (hit) return hit.replace(/\.app$/, '');
    } catch (_) {}
  }
  return spec.proc;
}

async function appRunning(app) {
  const spec = APPS[app];
  try {
    const r = await osa(`tell application "System Events" to return (name of processes) contains ${jsStr(spec.proc)}`, 12000);
    return r === 'true';
  } catch (_) { return false; }
}

/** Start the app. Returns once the process exists, not once it is usable. */
async function launchApp(app) {
  const name = appBundleName(app);
  try { await sh('open', ['-a', name], { timeout: 25000 }); return true; }
  catch (e) { throw new Error(`${APPS[app].label} ochilmadi: ${e.message}`); }
}

/**
 * Get the bridge panel up.
 *
 * After Effects can be told to open its own panel through DoScript. Premiere cannot be
 * scripted from outside at all, so the panel is opened the way a person opens it —
 * Window → Extensions → PR MCP Bridge — through the accessibility API.
 */
async function openPanel(app) {
  const spec = APPS[app];
  if (spec.doScript) {
    const js = `(function(){ var id = app.findMenuCommandId(${jsStr(spec.panel)}); if (id) { app.executeCommand(id); return "opened"; } return "no-menu"; })()`;
    try { await osa(`tell application ${jsStr(appBundleName(app))} to DoScript ${jsStr(js)}`, 30000); return true; }
    catch (_) { /* fall through to the menu click */ }
  }
  // Menyuni fonda bosib ko'ramiz: ba'zan ishlaydi va egasining ekraniga tegilmaydi.
  // Faqat u bo'lmaganda dasturni oldinga chiqaramiz (menyu satri frontmost dasturniki).
  const menuClick = `tell application "System Events" to tell process ${jsStr(spec.proc)}
  click menu item ${jsStr(spec.panel)} of menu 1 of menu item "Extensions" of menu 1 of menu bar item "Window" of menu bar 1
end tell
return "ok"`;
  try { await osa(menuClick, 20000); return true; } catch (_) {}
  const script = `tell application ${jsStr(appBundleName(app))} to activate
delay 1
${menuClick}`;
  try { await osa(script, 30000); return true; }
  catch (e) { throw new Error(`"${spec.panel}" panelini ocholmadim: ${e.message}`); }
}

/** Wait until the panel's heartbeat goes fresh, or give up. */
async function waitAlive(app, ms) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (heartbeat(app).alive) return true;
    await sleep(1000);
  }
  return false;
}

/**
 * Make the app ready to take commands — opening it and its panel if that is what it takes.
 *
 * This used to return "the app is not open, go open it and try again", which left the job
 * half done and put the work back on him. Opening an application he asked to work in is
 * part of the job, so it happens here.
 */
async function ensureReady(app, { onStep = null } = {}) {
  const spec = APPS[app];
  const say = (m) => { try { onStep && onStep(m); } catch (_) {} };
  if (heartbeat(app).alive) return { ready: true, did: [] };
  if (!bridgeDir(app)) throw new Error(`${spec.label} ko‘prigi o‘rnatilmagan (${spec.dirs[0]} papkasi yo‘q).`);

  const did = [];
  if (!(await appRunning(app))) {
    say(`${spec.label} ochilmoqda…`);
    await launchApp(app);
    did.push('ochildi');
    // Wait for the process itself before asking its menus for anything.
    const until = Date.now() + 90000;
    while (Date.now() < until && !(await appRunning(app))) await sleep(2000);
    if (!(await appRunning(app))) throw new Error(`${spec.label} ishga tushmadi.`);
    // The panel often comes up on its own once the app finishes loading.
    if (await waitAlive(app, 45000)) return { ready: true, did };
  }

  say(`${spec.panel} paneli ochilmoqda…`);
  try { await openPanel(app); did.push('panel ochildi'); } catch (e) { did.push('panel: ' + e.message); }
  if (await waitAlive(app, 40000)) return { ready: true, did };

  throw new Error(
    `${spec.label} ochiq, lekin "${spec.panel}" paneli javob bermayapti. `
    + `${did.join('; ')}. Panelni qo‘lda oching: Window → Extensions → ${spec.panel}.`
  );
}

/** Open a project/composition file in the app. */
async function openProject(app, file) {
  const f = String(file || '').trim();
  if (!f) throw new Error('fayl yo‘li kerak');
  const full = f.startsWith('~') ? path.join(HOME, f.slice(1)) : path.resolve(f);
  if (!fs.existsSync(full)) throw new Error(`Fayl topilmadi: ${full}`);
  await sh('open', ['-a', appBundleName(app), full], { timeout: 30000 });
  await sleep(3000);
  await waitAlive(app, 60000);
  const st = status(app);
  return { opened: path.basename(full), ...st };
}

/**
 * Send one command and wait for its answer.
 *
 * Writes through a .tmp and renames, because the panel watches the folder and would
 * otherwise read a half-written file.
 */
async function send(app, cmd, { timeoutMs = 120000, autoOpen = true, onStep = null } = {}) {
  const spec = APPS[app];
  let hb = heartbeat(app);
  if (!hb.alive) {
    if (!autoOpen) throw new Error(notRunning(app));
    // After Effects can take the command with no panel at all, as long as it is running.
    if (spec.doScript && (await appRunning(app))) {
      const viaScript = await sendViaDoScript(app, cmd, timeoutMs).catch(() => null);
      if (viaScript) return viaScript;
    }
    await ensureReady(app, { onStep });
    hb = heartbeat(app);
    if (!hb.alive) throw new Error(notRunning(app));
  }

  const dir = hb.dir;
  for (const d of ['cmd', 'res', 'tmp', 'cancel']) {
    try { fs.mkdirSync(path.join(dir, d), { recursive: true }); } catch (_) {}
  }
  const id = newId();
  const payload = { id, ts: Date.now(), session: 'ai-suhbat', timeoutMs, ...cmd };
  const cmdFile = path.join(dir, 'cmd', id + '.json');
  const resFile = path.join(dir, 'res', id + '.json');
  fs.writeFileSync(cmdFile + '.tmp', JSON.stringify(payload), 'utf8');
  fs.renameSync(cmdFile + '.tmp', cmdFile);

  const t0 = Date.now();
  let claimedAt = null;
  const queueMax = 60000;              // the panel should pick it up within a minute
  while (true) {
    const res = readJson(resFile);
    if (res) {
      try { fs.unlinkSync(resFile); } catch (_) {}
      if (res.ok === false) throw new Error(String(res.error || 'bajarilmadi').slice(0, 600));
      return res.result !== undefined ? res.result : res;
    }
    const now = Date.now();
    // The panel deletes the command file when it takes the job; that is when its clock starts.
    if (claimedAt === null && !fs.existsSync(cmdFile)) claimedAt = now;
    if (claimedAt === null && now - t0 > queueMax) {
      cancel(app, id);
      throw new Error(`${spec.label} paneli buyruqni olmadi (1 daqiqa kutildi). Dastur ochiqmi?`);
    }
    if (claimedAt !== null && now - claimedAt > timeoutMs) {
      cancel(app, id);
      throw new Error(`${spec.label} javob bermadi (${Math.round(timeoutMs / 1000)}s). Buyruq bekor qilindi.`);
    }
    await sleep(300);
  }
}

/**
 * After Effects only: hand the script straight to the application.
 *
 * AE answers AppleScript's DoScript, so the panel is a convenience there, not a requirement.
 * Premiere has no equivalent — hence the panel dance for that one.
 */
async function sendViaDoScript(app, cmd, timeoutMs) {
  const dir = bridgeDir(app);
  if (!dir) return null;
  for (const d of ['res', 'tmp']) { try { fs.mkdirSync(path.join(dir, d), { recursive: true }); } catch (_) {} }
  const id = newId();
  const resFile = path.join(dir, 'res', id + '.json');
  const jsxFile = path.join(dir, 'tmp', id + '.jsx');
  const body = cmd.script
    ? `var __v = eval(${jsStr(cmd.script)}); __r = JSON.stringify({ok:true, result:(__v===undefined?null:__v)});`
    : `__r = (typeof AEMCP === 'undefined') ? '{"ok":false,"error":"AEMCP host yuklanmagan — panelni oching"}' : AEMCP.run(${jsStr(cmd.name)}, ${jsStr(JSON.stringify(cmd.args || {}))});`;
  const jsx = `var __r; try { ${body} } catch (e) { __r = JSON.stringify({ok:false, error:String(e)}); }\n`
    + `var __f = new File(${jsStr(resFile)}); __f.encoding = 'UTF-8'; __f.open('w'); __f.write(__r); __f.close();`;
  fs.writeFileSync(jsxFile, jsx, 'utf8');
  try {
    await osa(`tell application ${jsStr(appBundleName(app))} to DoScript ${jsStr(`$.evalFile(new File(${jsStr(jsxFile)}))`)}`, Math.min(timeoutMs, 120000));
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      if (fs.existsSync(resFile)) {
        await sleep(60);
        const r = JSON.parse(fs.readFileSync(resFile, 'utf8'));
        try { fs.unlinkSync(resFile); fs.unlinkSync(jsxFile); } catch (_) {}
        if (r.ok === false) throw new Error(String(r.error || 'bajarilmadi').slice(0, 600));
        return r.result !== undefined ? r.result : r;
      }
      await sleep(150);
    }
    return null;
  } finally {
    try { fs.unlinkSync(jsxFile); } catch (_) {}
  }
}

function cancel(app, id) {
  const dir = bridgeDir(app);
  if (!dir) return;
  try { fs.mkdirSync(path.join(dir, 'cancel'), { recursive: true }); } catch (_) {}
  try { fs.writeFileSync(path.join(dir, 'cancel', id), '1'); } catch (_) {}
  try { fs.unlinkSync(path.join(dir, 'cmd', id + '.json')); } catch (_) {}
}

/** One of the panel's named commands. */
async function run(app, name, args = {}, opts = {}) {
  const spec = APPS[app];
  const n = String(name || '').trim();
  if (!n) throw new Error('buyruq nomi kerak');
  if (!n.startsWith(spec.prefix)) {
    throw new Error(`"${n}" — ${spec.label} buyrug‘i emas. Nomi "${spec.prefix}" bilan boshlanishi kerak.`);
  }
  return send(app, { name: n, args: args || {} }, opts);
}

// Methods the model keeps reaching for that Premiere does not have, and what to use instead.
// A bare "X is not a function" tells it nothing; this turns the failure into a next step.
const PREMIERE_HINTS = [
  [/performRazorCut|\brazorCut\b|\bsplit(Clip)?\b|\brazor\b.*activeSequence|activeSequence[^;]*\.razor/i,
    'Kesish uchun premiere_cut vositasini ishlat. app.project.activeSequence da kesish metodi yo‘q — '
    + 'faqat QE DOM: app.enableQE(); qe.project.getActiveSequence().getVideoTrackAt(0).razor("00:00:10:00")'],
  [/\btrim\b|setInPoint|setOutPoint/i,
    'In/out nuqtalari ticklarda: 1 soniya = 254016000000 tik.'],
  [/\bqe\b is (not defined|undefined)/i,
    'Avval app.enableQE() chaqir, keyin qe.project ishlatiladi.'],
];

/** Arbitrary ExtendScript inside the app. The value of the last expression comes back. */
async function script(app, code, opts = {}) {
  const c = String(code || '').trim();
  if (!c) throw new Error('skript kerak');
  try {
    return await send(app, { script: c }, opts);
  } catch (e) {
    if (app === 'premiere') {
      const subject = `${e.message} ${c}`;
      for (const [re, hint] of PREMIERE_HINTS) {
        if (re.test(subject)) throw new Error(`${e.message} — ${hint}`);
      }
      if (/is not a function|is not defined/i.test(e.message)) {
        throw new Error(`${e.message} — bu metod Premiere’da yo‘q. premiere_inspect bilan nima borligini ko‘r.`);
      }
    }
    throw e;
  }
}

/**
 * Which commands this bridge understands.
 *
 * Read from his own server folder at call time rather than baked into the app, so the list
 * is whatever his bridge actually supports today — the toolkit gets updated independently.
 */
function commands(app, query = '') {
  const hb = heartbeat(app);
  const spec = APPS[app];
  const serverDir = hb.serverDir
    || (bridgeDir(app) ? path.join(path.dirname(bridgeDir(app)), 'mcp after effect', 'server') : null);
  const found = new Map();
  if (serverDir) {
    for (const f of ['tools.js', 'tools2.js', 'tools3.js', 'tools4.js', 'pr-tools.js']) {
      let s;
      try { s = fs.readFileSync(path.join(serverDir, 'lib', f), 'utf8'); } catch (_) { continue; }
      const re = new RegExp(`name:\\s*'(${spec.prefix}[a-z0-9_]+)'(?:\\s*,\\s*description:\\s*('(?:[^'\\\\]|\\\\.)*'|\`(?:[^\`\\\\]|\\\\.)*\`))?`, 'g');
      let m;
      while ((m = re.exec(s))) {
        const desc = m[2] ? m[2].slice(1, -1).replace(/\\n/g, ' ').replace(/\s+/g, ' ').trim() : '';
        if (!found.has(m[1]) || (desc && !found.get(m[1]))) found.set(m[1], desc);
      }
    }
  }
  let list = [...found.entries()].map(([name, description]) => ({ name, description }));
  const q = String(query || '').trim().toLowerCase();
  if (q) {
    list = list.filter(x => x.name.includes(q) || x.description.toLowerCase().includes(q));
  }
  list.sort((a, b) => a.name.localeCompare(b.name));
  const shown = list.slice(0, 80);
  return { app: spec.label, count: shown.length, total: list.length, commands: shown };
}

/** Short, honest summary for the model and for the settings panel. */
function status(app) {
  const spec = APPS[app];
  const hb = heartbeat(app);
  if (!hb.installed) return { app: spec.label, ok: false, note: `Ko‘prik o‘rnatilmagan (${spec.dirs[0]} papkasi yo‘q).` };
  if (!hb.alive) return { app: spec.label, ok: false, running: false, note: notRunning(app) };
  return {
    app: spec.label, ok: true, running: true, ready: hb.ready, busy: hb.busy,
    version: hb.version, project: hb.project, sequence: hb.sequence,
    note: `${spec.label} ochiq. Loyiha: ${hb.project || '—'}${hb.sequence ? `, ${hb.sequence}` : ''}.`,
  };
}

module.exports = {
  APPS, setRoot, bridgeDir, heartbeat, status, run, script, commands, cancel, send, notRunning,
  ensureReady, openProject, appRunning, launchApp, openPanel, waitAlive, appBundleName, sendViaDoScript,
};
