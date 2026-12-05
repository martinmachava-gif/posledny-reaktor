// Animované pozadie úvodu a koncovej obrazovky: hviezdne pole v dvoch vrstvách, hmlovina, rotujúci
// reaktor za logom a občas padajúca hviezda. Beží len kým je obrazovka viditeľná; pri „menej pohybu“ stojí.

import { glow, frand, makeCanvas, hexToRgb } from '../render/gfx.js';

// hmlovina: mäkký kruh bez jasného stredu (bežná žiara má jasné jadro, ktoré by sa pri zväčšení ukázalo ako štvorec)
const nebulaCache = new Map();
function nebula(ctx, x, y, r, color, alpha) {
  let c = nebulaCache.get(color);
  if (!c) {
    c = makeCanvas(256, 256);
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    const [R, G, B] = hexToRgb(color);
    grad.addColorStop(0, `rgba(${R},${G},${B},0.6)`);
    grad.addColorStop(0.45, `rgba(${R},${G},${B},0.28)`);
    grad.addColorStop(1, `rgba(${R},${G},${B},0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
    nebulaCache.set(color, c);
  }
  ctx.globalAlpha = alpha;
  ctx.drawImage(c, x - r, y - r, r * 2, r * 2);
}

export function createBackdrop() {
  const canvas = document.createElement('canvas');
  canvas.className = 'backdrop';
  const ctx = canvas.getContext('2d');
  const mq = globalThis.matchMedia ? globalThis.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let raf = 0;
  let last = 0;
  let t = 0;
  let w = 0;
  let h = 0;
  let dpr = 1;
  let stars = [];
  let shoot = null;
  let tint = '#4fe3ff';

  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const W = Math.max(1, Math.round(r.width * dpr));
    const H = Math.max(1, Math.round(r.height * dpr));
    if (W === canvas.width && H === canvas.height && stars.length) return;
    canvas.width = W;
    canvas.height = H;
    w = r.width;
    h = r.height;
    stars = [];
    const n = Math.round((w * h) / 2200);
    for (let i = 0; i < n; i++) stars.push({ x: frand() * w, y: frand() * h, z: 0.2 + frand() * 0.8, p: frand() * 6.28 });
  }

  function frame(now) {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
    last = now;
    const still = mq && mq.matches;
    if (!still) t += dt;
    resize();
    paint(still ? 0 : dt);
    raf = still ? 0 : requestAnimationFrame(frame);
  }

  function paint(dt) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#071126');
    bg.addColorStop(0.55, '#03060d');
    bg.addColorStop(1, '#0c0618');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    // hmlovina (pomaly dýcha)
    ctx.globalCompositeOperation = 'lighter';
    const big = Math.max(w, h);
    nebula(ctx, w * (0.2 + 0.03 * Math.sin(t * 0.1)), h * 0.25, big * 0.55, '#1a3a8a', 0.4);
    nebula(ctx, w * 0.85, h * (0.75 + 0.03 * Math.cos(t * 0.08)), big * 0.6, '#5a1a7a', 0.38);
    nebula(ctx, w * 0.6, h * 0.05, big * 0.4, '#0a5a6a', 0.35);
    // hviezdy (bližšie sa hýbu rýchlejšie)
    for (const s of stars) {
      s.y += dt * 6 * s.z;
      if (s.y > h) { s.y -= h; s.x = frand() * w; }
      const a = 0.35 + 0.5 * s.z * (0.7 + 0.3 * Math.sin(t * 2 + s.p));
      ctx.globalAlpha = a;
      ctx.fillStyle = s.z > 0.85 ? '#ffffff' : '#9fb8e8';
      const sz = s.z > 0.85 ? 1.6 : 1;
      ctx.fillRect(s.x, s.y, sz, sz);
    }
    ctx.globalAlpha = 1;
    // reaktor za logom
    const cx = w / 2;
    const cy = Math.min(h * 0.17, 140);
    const R = Math.min(w, h) * 0.2;
    nebula(ctx, cx, cy, R * 2.2, tint, 0.28 + 0.06 * Math.sin(t * 1.6));
    glow(ctx, cx, cy, R * 0.9, tint, 0.22 + 0.05 * Math.sin(t * 1.6), 0.3);
    ctx.globalCompositeOperation = 'source-over';
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const rad = R * (0.55 + i * 0.22);
      const sp = (i % 2 ? -1 : 1) * (0.25 + i * 0.12);
      ctx.strokeStyle = i === 1 ? 'rgba(220,250,255,0.28)' : 'rgba(79,227,255,0.22)';
      ctx.lineWidth = 2 + (2 - i);
      for (let k = 0; k < 3; k++) {
        const a = t * sp + i + (k * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, a, a + 1.4);
        ctx.stroke();
      }
    }
    // padajúca hviezda
    if (!shoot && frand() < dt * 0.25) shoot = { x: frand() * w, y: frand() * h * 0.5, vx: -260 - frand() * 200, vy: 120 + frand() * 80, life: 0.8 };
    if (shoot) {
      shoot.life -= dt;
      shoot.x += shoot.vx * dt;
      shoot.y += shoot.vy * dt;
      const g = ctx.createLinearGradient(shoot.x, shoot.y, shoot.x - shoot.vx * 0.15, shoot.y - shoot.vy * 0.15);
      g.addColorStop(0, `rgba(255,255,255,${Math.max(0, shoot.life)})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(shoot.x, shoot.y);
      ctx.lineTo(shoot.x - shoot.vx * 0.15, shoot.y - shoot.vy * 0.15);
      ctx.stroke();
      if (shoot.life <= 0) shoot = null;
    }
  }

  return {
    canvas,
    // farba svetla reaktora (výhra zelená, prehra červená)
    setTint(c) { tint = c; },
    start() {
      if (raf) return;
      last = 0;
      raf = requestAnimationFrame(frame);
    },
    stop() {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    },
  };
}
