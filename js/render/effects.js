// Vizuálne efekty mimo simulácie: častice rôznych druhov (pevný strop), rázové vlny, záblesky, blesky,
// opálené fľaky na zemi, plávajúce texty, otrasy. Vlastná náhoda (frand), nie generátor simulácie.
// Bez alokácií v slučkách častíc (typované polia).

import { frand, frange, glowSprite, makeCanvas, glow } from './gfx.js';

const MAX_PARTICLES = 900;
const LOW_PARTICLES = 220;
const MAX_RINGS = 60;
const MAX_TEXTS = 24;
const MAX_DECALS = 46;
const MAX_BOLTS = 40;
const MAX_FLASHES = 50;

// Druhy častíc
export const P = {
  spark: 0, // svietiaca čiarka v smere letu (aditívne)
  glow: 1, // žiariaca bodka (aditívne)
  fire: 2, // plameň: žltá → oranžová → červená, rastie (aditívne)
  smoke: 3, // dym: sivý obláčik, rastie, pomaly mizne
  debris: 4, // úlomok: tmavý otáčajúci sa kúsok
  shard: 5, // ľadový črep
  drip: 6, // kvapka (padá)
  steam: 7, // para: biely obláčik stúpa
};

export function createEffects() {
  const N = MAX_PARTICLES;
  return {
    cap: N,
    low: false,
    p: {
      n: 0,
      x: new Float32Array(N), y: new Float32Array(N), vx: new Float32Array(N), vy: new Float32Array(N),
      life: new Float32Array(N), max: new Float32Array(N), size: new Float32Array(N), grow: new Float32Array(N),
      rot: new Float32Array(N), vr: new Float32Array(N), drag: new Float32Array(N), grav: new Float32Array(N),
      kind: new Uint8Array(N), color: new Array(N).fill('#fff'),
    },
    rings: [],
    flashes: [],
    bolts: [],
    decals: [],
    texts: [],
    reactorFlash: 0,
    edgeFlash: 0,
    shake: 0,
  };
}

export function setLowFx(fx, low) {
  fx.low = low;
  fx.cap = low ? LOW_PARTICLES : MAX_PARTICLES;
  if (fx.p.n > fx.cap) fx.p.n = fx.cap;
}

// Jedna častica; vráti index alebo -1
export function emit(fx, kind, x, y, vx, vy, life, size, color, opts) {
  const p = fx.p;
  if (p.n >= fx.cap) return -1;
  if (fx.low && (kind === P.smoke || kind === P.steam) && frand() < 0.6) return -1;
  const k = p.n++;
  p.kind[k] = kind;
  p.x[k] = x;
  p.y[k] = y;
  p.vx[k] = vx;
  p.vy[k] = vy;
  p.max[k] = p.life[k] = life;
  p.size[k] = size;
  p.color[k] = color;
  p.grow[k] = opts && opts.grow !== undefined ? opts.grow : kind === P.smoke ? 0.3 : kind === P.steam ? 0.35 : kind === P.fire ? 0.25 : 0;
  p.drag[k] = opts && opts.drag !== undefined ? opts.drag : kind === P.debris || kind === P.shard ? 0.25 : 0.06;
  p.grav[k] = opts && opts.grav !== undefined ? opts.grav : kind === P.drip ? 2.2 : kind === P.steam ? -0.5 : kind === P.smoke ? -0.15 : 0;
  p.rot[k] = frand() * 6.283;
  p.vr[k] = kind === P.debris || kind === P.shard ? frange(-9, 9) : 0;
  return k;
}

// Výbuch častíc do všetkých strán
export function burst(fx, kind, x, y, count, color, speed, life, size, opts) {
  for (let i = 0; i < count; i++) {
    const a = frand() * Math.PI * 2;
    const v = speed * (0.25 + frand() * 0.75);
    if (emit(fx, kind, x, y, Math.cos(a) * v, Math.sin(a) * v, life * (0.6 + frand() * 0.4), size * (0.7 + frand() * 0.6), color, opts) < 0) return;
  }
}

// Kompatibilita so starším API
export function spawnParticles(fx, x, y, count, color, speed, life, size) {
  burst(fx, P.glow, x, y, count, color, speed, life, size);
}

export function addRing(fx, x, y, r0, r1, life, color, width = 2, fill = 0) {
  if (fx.rings.length >= MAX_RINGS) fx.rings.shift();
  fx.rings.push({ x, y, r0, r1, t: 0, life, color, width, fill });
}

export function addFlash(fx, x, y, r, life, color, alpha = 1) {
  if (fx.flashes.length >= MAX_FLASHES) fx.flashes.shift();
  fx.flashes.push({ x, y, r, t: 0, life, color, alpha });
}

// Blesk z bodu do bodu (lomená čiara s vetvením, každý raz iný)
export function addBolt(fx, x0, y0, x1, y1, color, life = 0.18, width = 1, branches = 2) {
  if (fx.bolts.length >= MAX_BOLTS) fx.bolts.shift();
  fx.bolts.push({ pts: boltPoints(x0, y0, x1, y1, 0.22), br: makeBranches(x0, y0, x1, y1, branches), t: 0, life, color, width });
}

export function boltPoints(x0, y0, x1, y1, jag) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const n = Math.max(3, Math.min(12, Math.round(len * 6)));
  const nx = -dy / len;
  const ny = dx / len;
  const pts = [x0, y0];
  for (let i = 1; i < n; i++) {
    const f = i / n;
    const off = (frand() - 0.5) * jag * Math.min(1, len) * Math.sin(f * Math.PI) * 1.6;
    pts.push(x0 + dx * f + nx * off, y0 + dy * f + ny * off);
  }
  pts.push(x1, y1);
  return pts;
}

function makeBranches(x0, y0, x1, y1, count) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const f = 0.3 + frand() * 0.5;
    const bx = x0 + (x1 - x0) * f;
    const by = y0 + (y1 - y0) * f;
    const a = Math.atan2(y1 - y0, x1 - x0) + frange(-1.2, 1.2);
    const l = 0.15 + frand() * 0.3;
    out.push(boltPoints(bx, by, bx + Math.cos(a) * l, by + Math.sin(a) * l, 0.25));
  }
  return out;
}

export function addDecal(fx, x, y, r, life, color = '#000000') {
  if (fx.decals.length >= MAX_DECALS) fx.decals.shift();
  fx.decals.push({ x, y, r, t: 0, life, color, rot: frand() * 6.283 });
}

export function addText(fx, x, y, text, color, big) {
  // rovnaký názov na tom istom mieste sa neopakuje (reťaz reakcií)
  for (const t of fx.texts) {
    if (t.text === text && t.t < 0.5 && Math.abs(t.x - x) < 0.9 && Math.abs(t.y - y) < 0.9) return;
  }
  // iný nápis na tom istom mieste sa posunie vyššie, aby sa neprekrývali
  for (let k = 0; k < 4; k++) {
    let hit = false;
    for (const t of fx.texts) {
      if (t.t < 0.7 && Math.abs(t.x - x) < 1.6 && Math.abs(t.y - y) < 0.45) { hit = true; break; }
    }
    if (!hit) break;
    y -= 0.5;
  }
  if (fx.texts.length >= MAX_TEXTS) fx.texts.shift();
  fx.texts.push({ x, y, text, color, t: 0, life: big ? 1.6 : 1.1, big: !!big });
}

export function updateEffects(fx, dt) {
  const p = fx.p;
  let w = 0;
  for (let i = 0; i < p.n; i++) {
    const life = p.life[i] - dt;
    if (life <= 0) continue;
    const drag = Math.pow(p.drag[i], dt);
    p.life[w] = life;
    p.max[w] = p.max[i];
    p.vx[w] = p.vx[i] * drag;
    p.vy[w] = p.vy[i] * drag + p.grav[i] * dt;
    p.x[w] = p.x[i] + p.vx[w] * dt;
    p.y[w] = p.y[i] + p.vy[w] * dt;
    p.size[w] = p.size[i] + p.grow[i] * dt;
    p.grow[w] = p.grow[i];
    p.drag[w] = p.drag[i];
    p.grav[w] = p.grav[i];
    p.rot[w] = p.rot[i] + p.vr[i] * dt;
    p.vr[w] = p.vr[i];
    p.kind[w] = p.kind[i];
    p.color[w] = p.color[i];
    w++;
  }
  p.n = w;
  tick(fx.rings, dt);
  tick(fx.flashes, dt);
  tick(fx.bolts, dt);
  tick(fx.decals, dt);
  tick(fx.texts, dt);
  if (fx.reactorFlash > 0) fx.reactorFlash = Math.max(0, fx.reactorFlash - dt);
  if (fx.edgeFlash > 0) fx.edgeFlash = Math.max(0, fx.edgeFlash - dt);
  if (fx.shake > 0) fx.shake = Math.max(0, fx.shake - dt);
}

function tick(list, dt) {
  let w = 0;
  for (let i = 0; i < list.length; i++) {
    const o = list[i];
    o.t += dt;
    if (o.t < o.life) list[w++] = o;
  }
  list.length = w;
}

export function clearEffects(fx) {
  fx.p.n = 0;
  fx.rings.length = 0;
  fx.flashes.length = 0;
  fx.bolts.length = 0;
  fx.decals.length = 0;
  fx.texts.length = 0;
  fx.reactorFlash = 0;
  fx.edgeFlash = 0;
  fx.shake = 0;
}

// ---------------------------------------------------------------- kreslenie

const puffs = {};
let decalSpr = null;
// Obláčik dymu (tmavý) alebo pary (svetlý)
function puffSprite(rgb) {
  if (puffs[rgb]) return puffs[rgb];
  const c = makeCanvas(48, 48);
  if (!c) return null;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(24, 24, 0, 24, 24, 24);
  gr.addColorStop(0, `rgba(${rgb},0.9)`);
  gr.addColorStop(0.5, `rgba(${rgb},0.45)`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr;
  g.fillRect(0, 0, 48, 48);
  puffs[rgb] = c;
  return c;
}
function decalSprite() {
  if (decalSpr) return decalSpr;
  decalSpr = makeCanvas(64, 64);
  if (!decalSpr) return null;
  const g = decalSpr.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,0.85)');
  gr.addColorStop(0.45, 'rgba(10,6,4,0.6)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  // nepravidelné škvrny
  g.fillStyle = 'rgba(0,0,0,0.35)';
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    g.beginPath();
    g.arc(32 + Math.cos(a) * 16, 32 + Math.sin(a) * 16, 4 + (i % 3) * 3, 0, Math.PI * 2);
    g.fill();
  }
  return decalSpr;
}

// Opálené fľaky na zemi (pod strojmi)
export function drawDecals(ctx, fx) {
  const s = decalSprite();
  if (!s) return;
  for (const d of fx.decals) {
    const k = d.t / d.life;
    ctx.globalAlpha = k < 0.7 ? 0.8 : 0.8 * (1 - (k - 0.7) / 0.3);
    ctx.translate(d.x, d.y);
    ctx.rotate(d.rot);
    ctx.drawImage(s, -d.r, -d.r, d.r * 2, d.r * 2);
    ctx.rotate(-d.rot);
    ctx.translate(-d.x, -d.y);
    // žeravé okraje na začiatku
    if (k < 0.25) {
      ctx.globalCompositeOperation = 'lighter';
      glow(ctx, d.x, d.y, d.r * 0.8, '#ff6a1a', 0.5 * (1 - k / 0.25));
      ctx.globalCompositeOperation = 'source-over';
    }
  }
  ctx.globalAlpha = 1;
}

const FIRE_A = '#ffe7a0';
const FIRE_B = '#ff8a2a';
const FIRE_C = '#c8321a';

// Častice, blesky, záblesky, rázové vlny (nad strojmi)
export function drawParticles(ctx, fx, px) {
  const p = fx.p;
  const smoke = puffSprite('52,54,62');
  const steam = puffSprite('225,240,255');
  // 1) normálne skladanie: dym, para, úlomky, črepy, kvapky
  for (let i = 0; i < p.n; i++) {
    const kind = p.kind[i];
    if (kind !== P.smoke && kind !== P.steam && kind !== P.debris && kind !== P.shard && kind !== P.drip) continue;
    const k = p.life[i] / p.max[i];
    const s = p.size[i];
    if (kind === P.smoke || kind === P.steam) {
      const spr = kind === P.steam ? steam : smoke;
      if (!spr) continue;
      ctx.globalAlpha = (kind === P.steam ? 0.5 : 0.55) * k * Math.min(1, (1 - k) * 6);
      ctx.drawImage(spr, p.x[i] - s, p.y[i] - s, s * 2, s * 2);
      continue;
    }
    ctx.globalAlpha = Math.min(1, k * 2);
    ctx.fillStyle = p.color[i];
    const x = p.x[i];
    const y = p.y[i];
    if (kind === P.drip) {
      ctx.beginPath();
      ctx.arc(x, y, s, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    const c = Math.cos(p.rot[i]) * s;
    const sn = Math.sin(p.rot[i]) * s;
    ctx.beginPath();
    if (kind === P.shard) {
      ctx.moveTo(x + c * 1.6, y + sn * 1.6);
      ctx.lineTo(x - sn * 0.5 - c * 0.6, y + c * 0.5 - sn * 0.6);
      ctx.lineTo(x + sn * 0.5 - c * 0.6, y - c * 0.5 - sn * 0.6);
    } else {
      ctx.moveTo(x + c, y + sn);
      ctx.lineTo(x - sn, y + c);
      ctx.lineTo(x - c * 0.7, y - sn * 0.7);
      ctx.lineTo(x + sn * 0.8, y - c * 0.8);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // 2) aditívne: iskry, žiara, plameň, záblesky, blesky
  ctx.globalCompositeOperation = 'lighter';
  for (const f of fx.flashes) {
    const k = f.t / f.life;
    glow(ctx, f.x, f.y, f.r * (0.6 + 0.6 * k), f.color, f.alpha * (1 - k) * (1 - k), 0.3);
  }
  for (let i = 0; i < p.n; i++) {
    const kind = p.kind[i];
    if (kind !== P.spark && kind !== P.glow && kind !== P.fire) continue;
    const k = p.life[i] / p.max[i];
    const s = p.size[i];
    if (kind === P.spark) {
      ctx.globalAlpha = Math.min(1, k * 1.5);
      ctx.strokeStyle = p.color[i];
      ctx.lineWidth = Math.max(px, s * 0.5);
      ctx.beginPath();
      ctx.moveTo(p.x[i], p.y[i]);
      ctx.lineTo(p.x[i] - p.vx[i] * 0.045, p.y[i] - p.vy[i] * 0.045);
      ctx.stroke();
    } else if (kind === P.fire) {
      const col = k > 0.65 ? FIRE_A : k > 0.35 ? FIRE_B : FIRE_C;
      glow(ctx, p.x[i], p.y[i], s, col, 0.9 * Math.min(1, k * 1.8), 0.35);
    } else {
      glow(ctx, p.x[i], p.y[i], s * 2.2, p.color[i], Math.min(1, k * 1.6), 0.4);
    }
  }
  // blesky: hrubá tlmená žiara + tenké biele jadro
  for (const b of fx.bolts) {
    const k = 1 - b.t / b.life;
    strokeBolt(ctx, b.pts, b.color, Math.max(px * 4, 0.07) * b.width, 0.45 * k);
    strokeBolt(ctx, b.pts, '#ffffff', Math.max(px * 1.4, 0.022) * b.width, 0.95 * k);
    for (const br of b.br) strokeBolt(ctx, br, b.color, Math.max(px * 1.6, 0.03), 0.7 * k);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  // rázové vlny
  for (const g of fx.rings) {
    const k = g.t / g.life;
    const e = 1 - (1 - k) * (1 - k);
    const r = g.r0 + (g.r1 - g.r0) * e;
    if (g.fill) {
      ctx.globalAlpha = g.fill * (1 - k);
      ctx.fillStyle = g.color;
      ctx.beginPath();
      ctx.arc(g.x, g.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1 - k;
    ctx.strokeStyle = g.color;
    ctx.lineWidth = g.width * px * (1.4 - k);
    ctx.beginPath();
    ctx.arc(g.x, g.y, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

export function strokeBolt(ctx, pts, color, width, alpha) {
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.stroke();
}

export { glowSprite };
