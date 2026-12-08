/* AI Suhbat — JARVIS yadrosi (zarrachali shar).
 *
 * Nega canvas: CSS bilan chizilgan silliq shar "tirik" ko'rinmaydi. Bu yerda
 * sharning sirtiga teng taqsimlangan yuzlab nuqta sekin aylanadi, orqadagilari
 * so'nadi, qo'shnilari ingichka ip bilan bog'lanadi — mashina ichidagi tarmoq.
 *
 * Tashqi dunyo uchun uchta amal bor:
 *   JarvisCore.mount(canvas)   — bir marta, ishga tushirish
 *   JarvisCore.setState(name)  — idle | connecting | listening | thinking | speaking | recording
 *   JarvisCore.pulse(rms)      — mikrofon balandligi (0..~0.3), shar shunga nafas oladi
 */
(function (global) {
  'use strict';

  const N = 620;                 // nuqtalar soni — zichlik va tezlik o'rtasidagi muvozanat
  const LINK_MAX = 2;            // har nuqta nechta qo'shni bilan bog'lanadi
  const LINK_DIST = 0.17;        // shundan uzoq qo'shni bog'lanmaydi (birlik shar o'lchovida)

  // Har holat: rang, aylanish tezligi, nuqta yorqinligi, "titroq" darajasi.
  const STATES = {
    idle:       { rgb: [122, 165, 205], spin: 0.00042, glow: 0.52, jitter: 0.000, link: 0.16 },
    connecting: { rgb: [110, 200, 245], spin: 0.00120, glow: 0.78, jitter: 0.006, link: 0.26 },
    listening:  { rgb: [ 63, 217, 230], spin: 0.00070, glow: 0.95, jitter: 0.004, link: 0.34 },
    thinking:   { rgb: [139, 123, 240], spin: 0.00190, glow: 0.92, jitter: 0.012, link: 0.30 },
    speaking:   { rgb: [ 88, 180, 255], spin: 0.00058, glow: 1.00, jitter: 0.005, link: 0.36 },
    recording:  { rgb: [255,  90, 106], spin: 0.00098, glow: 0.92, jitter: 0.008, link: 0.30 },
  };

  const pts = [];
  const links = [];
  let cv = null, ctx = null, dpr = 1, W = 0, H = 0;
  let rot = 0, raf = 0, last = 0;
  let cur = STATES.idle, target = STATES.idle, mix = 1;   // holatlar orasida silliq o'tish
  let rms = 0, shown = 0;
  let reduced = false;

  // --- Sharga teng taqsimlangan nuqtalar (Fibonachchi spirali) ---
  function build() {
    const gold = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < N; i++) {
      const y = 1 - (i / (N - 1)) * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const th = i * gold;
      pts.push({
        x: Math.cos(th) * r, y: y, z: Math.sin(th) * r,
        // har nuqta o'z tezligida "nafas oladi" — shar jonli ko'rinadi
        ph: Math.random() * Math.PI * 2,
        sz: 0.6 + Math.random() * 0.9,
      });
    }
    // Qo'shnilarni bir marta hisoblaymiz: har kadrda qidirish qimmat.
    for (let i = 0; i < N; i++) {
      const a = pts[i], near = [];
      for (let j = i + 1; j < N; j++) {
        const b = pts[j];
        const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < LINK_DIST * LINK_DIST) near.push([d2, j]);
      }
      near.sort((p, q) => p[0] - q[0]);
      for (let k = 0; k < Math.min(LINK_MAX, near.length); k++) links.push([i, near[k][1]]);
    }
  }

  function resize() {
    if (!cv) return;
    const r = cv.getBoundingClientRect();
    if (!r.width || !r.height) return;
    dpr = Math.min(global.devicePixelRatio || 1, 2);
    W = Math.round(r.width); H = Math.round(r.height);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function lerp(a, b, t) { return a + (b - a) * t; }

  function draw(now) {
    raf = requestAnimationFrame(draw);
    const dt = Math.min(48, now - (last || now)); last = now;
    if (!ctx || !W) return;

    // Holat o'zgarsa — sakrab emas, oqib o'tadi.
    if (mix < 1) mix = Math.min(1, mix + dt / 420);
    const rgb = [0, 1, 2].map(i => lerp(cur.rgb[i], target.rgb[i], mix));
    const spin  = lerp(cur.spin,  target.spin,  mix);
    const glow  = lerp(cur.glow,  target.glow,  mix);
    const jit   = lerp(cur.jitter, target.jitter, mix);
    const linkA = lerp(cur.link,  target.link,  mix);

    if (!reduced) rot += spin * dt;
    shown += (rms - shown) * 0.18;                 // ovozga yumshoq ergashish
    const breathe = reduced ? 0 : Math.sin(now / 1700) * 0.012;
    const R = Math.min(W, H) * 0.5 * (0.72 + breathe + Math.min(0.17, shown * 1.9));

    const cx = W / 2, cy = H / 2;
    const cos = Math.cos(rot), sin = Math.sin(rot);
    const TILT = 0.32, ct = Math.cos(TILT), st = Math.sin(TILT);
    const D = 2.9;                                  // perspektiva masofasi

    ctx.clearRect(0, 0, W, H);

    // Nuqtalarni ekranga ko'chiramiz
    const sx = new Float32Array(N), sy = new Float32Array(N), sd = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const p = pts[i];
      let x = p.x * cos - p.z * sin;
      let z = p.x * sin + p.z * cos;
      let y = p.y;
      const y2 = y * ct - z * st; z = y * st + z * ct; y = y2;
      if (jit) {                                    // o'ylaganda sirt titraydi
        const w = Math.sin(now / 150 + p.ph) * jit;
        x += x * w; y += y * w; z += z * w;
      }
      const s = D / (D - z);
      sx[i] = cx + x * s * R; sy[i] = cy + y * s * R;
      sd[i] = (z + 1) / 2;                          // 0 = orqa, 1 = old
    }

    // Iplar — avval, nuqtalar ostida qolsin
    ctx.lineWidth = 0.7;
    for (let k = 0; k < links.length; k++) {
      const a = links[k][0], b = links[k][1];
      const d = (sd[a] + sd[b]) / 2;
      if (d < 0.42) continue;                       // orqadagi iplarni chizmaymiz — shovqin bo'ladi
      ctx.strokeStyle = `rgba(${rgb[0]|0},${rgb[1]|0},${rgb[2]|0},${(d - 0.42) * linkA})`;
      ctx.beginPath(); ctx.moveTo(sx[a], sy[a]); ctx.lineTo(sx[b], sy[b]); ctx.stroke();
    }

    // Nuqtalar
    for (let i = 0; i < N; i++) {
      const d = sd[i];
      const a = (0.10 + d * d * 0.9) * glow;
      const r = pts[i].sz * (0.45 + d * 1.15);
      ctx.fillStyle = `rgba(${rgb[0]|0},${rgb[1]|0},${rgb[2]|0},${a})`;
      ctx.beginPath(); ctx.arc(sx[i], sy[i], r, 0, 6.2832); ctx.fill();
    }

    // Markazdagi jon — sharning ichidan yonib turadi
    const gR = R * 0.5;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, gR);
    g.addColorStop(0,   `rgba(255,255,255,${0.5 * glow})`);
    g.addColorStop(0.22, `rgba(${rgb[0]|0},${rgb[1]|0},${rgb[2]|0},${0.42 * glow})`);
    g.addColorStop(1,   'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, gR, 0, 6.2832); ctx.fill();
  }

  const JarvisCore = {
    mount(canvas) {
      if (!canvas || cv) return;
      cv = canvas; ctx = cv.getContext('2d');
      try { reduced = global.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) {}
      if (!pts.length) build();
      resize();
      if (global.ResizeObserver) new ResizeObserver(resize).observe(cv);
      else global.addEventListener('resize', resize);
      // Deraza ko'rinmay qolsa chizmaymiz — batareya bekorga ketmasin.
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) { cancelAnimationFrame(raf); raf = 0; }
        else if (!raf) { last = 0; raf = requestAnimationFrame(draw); }
      });
      raf = requestAnimationFrame(draw);
    },
    setState(name) {
      const s = STATES[name] || STATES.idle;
      if (s === target) return;
      // hozirgi ko'rinishdan boshlab yangisiga oqamiz
      cur = mix < 1
        ? { rgb: [0,1,2].map(i => cur.rgb[i] + (target.rgb[i] - cur.rgb[i]) * mix),
            spin: cur.spin + (target.spin - cur.spin) * mix,
            glow: cur.glow + (target.glow - cur.glow) * mix,
            jitter: cur.jitter + (target.jitter - cur.jitter) * mix,
            link: cur.link + (target.link - cur.link) * mix }
        : target;
      target = s; mix = 0;
    },
    pulse(v) { rms = Math.max(0, Math.min(0.35, v || 0)); },
  };

  global.JarvisCore = JarvisCore;
})(window);
