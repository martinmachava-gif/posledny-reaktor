// Pomocné nástroje grafiky: vlastná náhoda (nie generátor simulácie), predkreslené žiary a sprity, farby.
// Žiary sú predkreslené radiálne prechody, skladajú sa cez 'lighter' – bez shadowBlur v slučke.

// Deterministická náhoda pre vzhľad mapy (podľa seedu levelu) – mulberry32
export function seededRandom(seed) {
  let a = 0;
  const s = String(seed);
  for (let i = 0; i < s.length; i++) a = (Math.imul(a ^ s.charCodeAt(i), 2654435761) + i) | 0;
  return function rnd() {
    a = (a + 0x6d2b79f5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Rýchla náhoda pre efekty (nezávislá od simulácie)
let fxSeed = 0x9e3779b9;
export function frand() {
  fxSeed ^= fxSeed << 13;
  fxSeed ^= fxSeed >>> 17;
  fxSeed ^= fxSeed << 5;
  return (fxSeed >>> 0) / 4294967296;
}
export const frange = (a, b) => a + (b - a) * frand();

export function makeCanvas(w, h) {
  const doc = globalThis.document;
  if (!doc) return null;
  const c = doc.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

// ---------------------------------------------------------------- farby

export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgba(hex, a) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

// Zmes dvoch farieb (k = 0 → a, 1 → b)
export function mix(a, b, k) {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  const c = A.map((v, i) => Math.round(v + (B[i] - v) * k));
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
}

export const shade = (hex, k) => (k >= 0 ? mix(hex, '#ffffff', k) : mix(hex, '#000000', -k));

// ---------------------------------------------------------------- žiary

const glowCache = new Map();
const GLOW_PX = 64;

// Predkreslená žiara: biely stred prechádza do farby a do priehľadna
export function glowSprite(color, core = 0.25) {
  const key = color + ':' + core;
  let c = glowCache.get(key);
  if (c) return c;
  c = makeCanvas(GLOW_PX, GLOW_PX);
  if (!c) return null;
  const g = c.getContext('2d');
  const r = GLOW_PX / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  const [R, G, B] = hexToRgb(color);
  grad.addColorStop(0, `rgba(${Math.min(255, R + 120)},${Math.min(255, G + 120)},${Math.min(255, B + 120)},1)`);
  grad.addColorStop(core, `rgba(${R},${G},${B},0.55)`);
  grad.addColorStop(0.6, `rgba(${R},${G},${B},0.16)`);
  grad.addColorStop(1, `rgba(${R},${G},${B},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, GLOW_PX, GLOW_PX);
  glowCache.set(key, c);
  return c;
}

// Žiara s polomerom r (svetové jednotky) – volajúci nastaví globalCompositeOperation = 'lighter'
export function glow(ctx, x, y, r, color, alpha = 1, core) {
  const s = glowSprite(color, core);
  if (!s || alpha <= 0.003) return;
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.drawImage(s, x - r, y - r, r * 2, r * 2);
}

// Mäkký tieň (čierny radiálny prechod)
let shadowSpr = null;
export function softShadow(ctx, x, y, rx, ry, alpha) {
  if (!shadowSpr) {
    shadowSpr = makeCanvas(GLOW_PX, GLOW_PX);
    if (!shadowSpr) return;
    const g = shadowSpr.getContext('2d');
    const r = GLOW_PX / 2;
    const grad = g.createRadialGradient(r, r, 0, r, r, r);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(0.55, 'rgba(0,0,0,0.75)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, GLOW_PX, GLOW_PX);
  }
  ctx.globalAlpha = alpha;
  ctx.drawImage(shadowSpr, x - rx, y - ry, rx * 2, ry * 2);
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------- sprity (predkreslené telá veží a strojov)

const spriteCache = new Map();
let spriteCount = 0;
const SPRITE_LIMIT = 600;

// Mierka spritu sa zaokrúhľuje na stupne ~19 %, aby pri priblížení nevznikali stále nové
export function scaleBucket(pxPerUnit) {
  const k = Math.round(Math.log2(Math.max(4, pxPerUnit)) * 4) / 4;
  return Math.pow(2, k);
}

// Sprite: kreslí sa funkciou draw(ctx) v jednotkách (stred 0,0), rozmer `extent` (polovica strany) v jednotkách.
// variant: '' | 'flash' (biely) | 'shadow' (čierny)
export function sprite(key, extent, scale, draw, variant = '') {
  const full = key + '@' + scale + variant;
  let s = spriteCache.get(full);
  if (s) return s;
  if (spriteCount > SPRITE_LIMIT) {
    spriteCache.clear();
    spriteCount = 0;
  }
  const px = Math.ceil(extent * 2 * scale) + 2;
  const c = makeCanvas(px, px);
  if (!c) return null;
  const g = c.getContext('2d');
  g.setTransform(scale, 0, 0, scale, px / 2, px / 2);
  draw(g);
  if (variant) {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = variant === 'flash' ? '#ffffff' : '#000000';
    g.fillRect(0, 0, px, px);
    g.globalCompositeOperation = 'source-over';
  }
  s = { canvas: c, size: px / scale };
  spriteCache.set(full, s);
  spriteCount++;
  return s;
}

export function drawSprite(ctx, s, x, y, angle, alpha = 1) {
  if (!s) return;
  const half = s.size / 2;
  ctx.globalAlpha = alpha;
  if (angle) {
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.drawImage(s.canvas, -half, -half, s.size, s.size);
    ctx.rotate(-angle);
    ctx.translate(-x, -y);
  } else {
    ctx.drawImage(s.canvas, x - half, y - half, s.size, s.size);
  }
  ctx.globalAlpha = 1;
}

export function clearSprites() {
  spriteCache.clear();
  spriteCount = 0;
}

// ---------------------------------------------------------------- tvary

export function poly(ctx, x, y, r, n, rot) {
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

// Cesta z bodov [x0, y0, x1, y1, ...]
export function pathPts(ctx, pts, close = true) {
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  if (close) ctx.closePath();
}

// Lineárny prechod zhora zľava (svetlo) doprava dole (tieň)
export function litGrad(ctx, x0, y0, x1, y1, light, dark) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, light);
  g.addColorStop(1, dark);
  return g;
}

// Radiálny prechod so svetlom posunutým doľava hore
export function ballGrad(ctx, x, y, r, light, mid, dark) {
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r);
  g.addColorStop(0, light);
  g.addColorStop(0.55, mid);
  g.addColorStop(1, dark);
  return g;
}
