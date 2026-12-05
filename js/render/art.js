// Vizuálne definície veží a strojov: siluety, farby, úrovne. Kreslí sa v jednotkách bunky so stredom (0, 0);
// hlava veže a stroj smerujú doprava (+x). Tie isté funkcie kreslia hru aj ikony v rozhraní.
// Svetlo svieti zľava zhora (svetlá hrana hore vľavo, tieň dole vpravo).

import { TOWERS, ENERGY_COLORS } from '../data/towers.js';
import { ENEMIES } from '../data/enemies.js';
import { roundRect, poly, pathPts, litGrad, ballGrad, shade, rgba } from './gfx.js';

export const ENEMY_COLOR = '#ff4d6d';
export const BOSS_COLOR = '#ff2d7a';
export const AMP_COLOR = ENERGY_COLORS.none;

export function towerColor(type) {
  const e = TOWERS[type].energy;
  if (e === 'kinetic') return '#ffe2a8'; // guľomet: teplé biele svetlo
  return e ? ENERGY_COLORS[e] : AMP_COLOR;
}

// Farba svetla veže na mape (žiara, stavebné miesta pri výbere)
export const TOWER_LIGHT = {
  gun: '#ffd98a', flame: ENERGY_COLORS.thermo, cryo: ENERGY_COLORS.cryo, arc: ENERGY_COLORS.electro,
  acid: ENERGY_COLORS.acid, rocket: '#ff6a4a', amp: AMP_COLOR,
};

// Kovy
const STEEL_L = '#c3cfdc';
const STEEL_M = '#6f7f93';
const STEEL_D = '#2b3442';
const DARK = '#141b26';
const EDGE = '#070a10';

// Mierka hlavy podľa úrovne (úroveň 2 a 3 je viditeľne mohutnejšia)
export const LEVEL_SCALE = [1, 1.12, 1.24];

// Ktoré veže majú otočnú hlavu
export const ROTATES = { gun: true, flame: true, cryo: true, arc: false, acid: true, rocket: true, amp: false };

// ---------------------------------------------------------------- spoločné kúsky

function bolt(g, x, y, r) {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = '#9fb0c4';
  g.fill();
  g.beginPath();
  g.arc(x + r * 0.3, y + r * 0.3, r * 0.6, 0, Math.PI * 2);
  g.fillStyle = '#2a3340';
  g.fill();
}

// Panel so skosenou hranou (svetlo vľavo hore)
function bevelPoly(g, pts, light, mid, dark, edge = EDGE, lw = 0.025) {
  pathPts(g, pts);
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    minX = Math.min(minX, pts[i]); maxX = Math.max(maxX, pts[i]);
    minY = Math.min(minY, pts[i + 1]); maxY = Math.max(maxY, pts[i + 1]);
  }
  const gr = g.createLinearGradient(minX, minY, maxX, maxY);
  gr.addColorStop(0, light);
  gr.addColorStop(0.45, mid);
  gr.addColorStop(1, dark);
  g.fillStyle = gr;
  g.fill();
  g.lineWidth = lw;
  g.strokeStyle = edge;
  g.stroke();
}

function octPts(r, cut = 0.42) {
  const c = r * cut;
  return [-r + c, -r, r - c, -r, r, -r + c, r, r - c, r - c, r, -r + c, r, -r, r - c, -r, -r + c];
}

function lightDot(g, x, y, r, color) {
  g.beginPath();
  g.arc(x, y, r * 1.9, 0, Math.PI * 2);
  g.fillStyle = rgba(color, 0.25);
  g.fill();
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = shade(color, 0.45);
  g.fill();
}

// ---------------------------------------------------------------- základňa veže (nerotuje, svetlo zľava zhora)

export function drawTowerBase(g, type, level) {
  const col = towerColor(type);
  const r = level === 1 ? 0.35 : level === 2 ? 0.39 : 0.42;
  // spodná hrana (hrúbka podstavca – tieň vpravo dole)
  g.save();
  g.translate(0.035, 0.05);
  pathPts(g, octPts(r));
  g.fillStyle = '#05070b';
  g.fill();
  g.restore();
  // vrchná plocha
  bevelPoly(g, octPts(r), '#56677e', '#2c3748', '#161d29');
  // vnútorný prstenec
  pathPts(g, octPts(r * 0.82));
  g.lineWidth = 0.02;
  g.strokeStyle = 'rgba(160,190,225,0.22)';
  g.stroke();
  // svetlá hrana hore vľavo
  g.beginPath();
  const p = octPts(r);
  g.moveTo(p[12], p[13]);
  g.lineTo(p[14], p[15]);
  g.lineTo(p[0], p[1]);
  g.lineTo(p[2], p[3]);
  g.lineWidth = 0.028;
  g.strokeStyle = 'rgba(210,228,250,0.55)';
  g.stroke();

  if (level >= 2) {
    // pancierové bloky v rohoch
    const q = r * 0.98;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      g.save();
      g.translate(sx * q * 0.72, sy * q * 0.72);
      g.rotate(Math.atan2(sy, sx));
      const w = level === 3 ? 0.13 : 0.1;
      bevelPoly(g, [-w, -w * 0.8, w * 0.7, -w * 0.55, w * 0.7, w * 0.55, -w, w * 0.8], '#7d8ea4', '#3b4759', '#1a212c');
      g.restore();
      if (level === 3) lightDot(g, sx * q * 0.78, sy * q * 0.78, 0.028, col);
    }
  }
  if (level === 3) {
    // zlatý lem
    pathPts(g, octPts(r * 0.93));
    g.lineWidth = 0.022;
    g.strokeStyle = 'rgba(255,214,120,0.75)';
    g.stroke();
  }
  // nity
  const b = r * 0.62;
  for (const [sx, sy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) bolt(g, sx * b, sy * b, 0.022);
  // svetelný pásik vo farbe energie (dole)
  g.fillStyle = rgba(col, 0.9);
  g.fillRect(-r * 0.3, r - 0.055, r * 0.6, 0.03);
  // ložisko otočnej hlavy
  if (ROTATES[type]) {
    g.beginPath();
    g.arc(0, 0, 0.2 * LEVEL_SCALE[level - 1], 0, Math.PI * 2);
    g.fillStyle = '#0b0f16';
    g.fill();
    g.lineWidth = 0.02;
    g.strokeStyle = 'rgba(150,175,205,0.35)';
    g.stroke();
  }
}

// ---------------------------------------------------------------- hlavy veží (smer +x)

export function drawTowerHead(g, type, level) {
  g.save();
  g.scale(LEVEL_SCALE[level - 1], LEVEL_SCALE[level - 1]);
  switch (type) {
    case 'gun': headGun(g, level); break;
    case 'flame': headFlame(g, level); break;
    case 'cryo': headCryo(g, level); break;
    case 'arc': headArc(g, level); break;
    case 'acid': headAcid(g, level); break;
    case 'rocket': headRocket(g, level); break;
    case 'amp': headAmp(g, level); break;
  }
  g.restore();
}

// Dĺžka hlavne (miesto výstrelu) v jednotkách bunky, pred mierkou úrovne
export function muzzleDist(type, level) {
  const k = LEVEL_SCALE[level - 1];
  const m = { gun: level === 1 ? 0.43 : 0.47, flame: level === 3 ? 0.4 : 0.37, cryo: level === 3 ? 0.46 : 0.42, arc: 0, acid: 0.3, rocket: 0.27, amp: 0 };
  return m[type] * k;
}

function barrelRect(g, x0, x1, y, w) {
  const gr = g.createLinearGradient(0, y - w / 2, 0, y + w / 2);
  gr.addColorStop(0, '#aab6c4');
  gr.addColorStop(0.35, '#566273');
  gr.addColorStop(1, '#1a212b');
  g.fillStyle = gr;
  g.fillRect(x0, y - w / 2, x1 - x0, w);
  g.lineWidth = 0.014;
  g.strokeStyle = EDGE;
  g.strokeRect(x0, y - w / 2, x1 - x0, w);
}

function headGun(g, level) {
  const len = level === 1 ? 0.43 : 0.47;
  const ys = level === 3 ? [-0.105, -0.04, 0.04, 0.105] : [-0.055, 0.055];
  const w = level === 3 ? 0.05 : 0.055;
  for (const y of ys) {
    barrelRect(g, 0.02, len, y, w);
    // úsťová brzda
    g.fillStyle = '#2a3340';
    g.fillRect(len - 0.05, y - w * 0.7, 0.05, w * 1.4);
  }
  if (level >= 2) {
    // zásobník nábojov na boku
    bevelPoly(g, [-0.14, -0.27, 0.06, -0.27, 0.06, -0.15, -0.14, -0.15], '#9a9a6a', '#5c5d3c', '#2e2f1e');
    g.fillStyle = '#ffd98a';
    for (let i = 0; i < 4; i++) g.fillRect(-0.12 + i * 0.045, -0.245, 0.02, 0.07);
  }
  // telo
  const bw = level === 3 ? 0.2 : 0.16;
  pathPts(g, [-0.2, -bw, 0.08, -bw, 0.14, -bw * 0.6, 0.14, bw * 0.6, 0.08, bw, -0.2, bw, -0.24, bw * 0.6, -0.24, -bw * 0.6]);
  g.fillStyle = ballGrad(g, -0.04, 0, 0.26, '#dfe6ee', '#7d8a9b', '#323b49');
  g.fill();
  g.lineWidth = 0.022;
  g.strokeStyle = EDGE;
  g.stroke();
  // pancierová čelná platňa (úroveň 3)
  if (level === 3) {
    bevelPoly(g, [0.08, -0.17, 0.17, -0.12, 0.17, 0.12, 0.08, 0.17], '#e8d7a0', '#a08a4e', '#4c3f1f');
  }
  // ryhy a senzor
  g.strokeStyle = 'rgba(20,26,36,0.7)';
  g.lineWidth = 0.014;
  g.beginPath();
  g.moveTo(-0.15, -bw * 0.55);
  g.lineTo(-0.15, bw * 0.55);
  g.moveTo(-0.09, -bw * 0.55);
  g.lineTo(-0.09, bw * 0.55);
  g.stroke();
  lightDot(g, 0.03, 0, 0.032, '#ffd98a');
}

function tank(g, x, y, r, len) {
  g.save();
  g.translate(x, y);
  roundRect(g, -len / 2, -r, len, r * 2, r);
  g.fillStyle = ballGrad(g, 0, 0, Math.max(r, len / 2), '#ffcf9a', '#d85a1c', '#5a1d08');
  g.fill();
  g.lineWidth = 0.018;
  g.strokeStyle = EDGE;
  g.stroke();
  g.fillStyle = 'rgba(30,12,4,0.65)';
  g.fillRect(-len * 0.12, -r, len * 0.1, r * 2);
  g.fillRect(len * 0.14, -r, len * 0.1, r * 2);
  g.restore();
}

function headFlame(g, level) {
  // nádrže vzadu
  if (level === 1) {
    tank(g, -0.17, -0.1, 0.075, 0.22);
    tank(g, -0.17, 0.1, 0.075, 0.22);
  } else {
    tank(g, -0.18, -0.15, 0.07, 0.22);
    tank(g, -0.2, 0, 0.075, 0.24);
    tank(g, -0.18, 0.15, 0.07, 0.22);
  }
  // telo
  pathPts(g, [-0.08, -0.15, 0.1, -0.12, 0.16, -0.07, 0.16, 0.07, 0.1, 0.12, -0.08, 0.15, -0.12, 0]);
  g.fillStyle = ballGrad(g, 0.02, 0, 0.2, '#b9a59a', '#6b4a3c', '#2a1a14');
  g.fill();
  g.lineWidth = 0.022;
  g.strokeStyle = EDGE;
  g.stroke();
  // tryska (rozširuje sa)
  const end = level === 3 ? 0.4 : 0.37;
  const w0 = 0.05;
  const w1 = level === 1 ? 0.075 : 0.09;
  pathPts(g, [0.12, -w0, end, -w1, end, w1, 0.12, w0]);
  g.fillStyle = litGrad(g, 0, -w1, 0, w1, '#cfd6de', '#30363f');
  g.fill();
  g.lineWidth = 0.016;
  g.strokeStyle = EDGE;
  g.stroke();
  // prstence / chladiace rebrá
  g.fillStyle = '#3a2a22';
  const n = level === 3 ? 4 : 2;
  for (let i = 0; i < n; i++) {
    const x = 0.17 + i * ((end - 0.22) / Math.max(1, n - 1));
    const w = w0 + (w1 - w0) * ((x - 0.12) / (end - 0.12));
    g.fillRect(x, -w - (level === 3 ? 0.03 : 0.01), 0.025, (w + (level === 3 ? 0.03 : 0.01)) * 2);
  }
  // ústie
  g.fillStyle = '#1a0a04';
  g.fillRect(end - 0.02, -w1 * 0.75, 0.025, w1 * 1.5);
  lightDot(g, 0.02, 0, 0.03, ENERGY_COLORS.thermo);
}

function crystal(g, x0, x1, w, glowAlpha = 1) {
  pathPts(g, [x0, 0, x0 + (x1 - x0) * 0.35, -w, x1, 0, x0 + (x1 - x0) * 0.35, w]);
  const gr = g.createLinearGradient(x0, -w, x1, w);
  gr.addColorStop(0, '#effffd');
  gr.addColorStop(0.4, '#5ff0e0');
  gr.addColorStop(1, '#0e6f72');
  g.globalAlpha = glowAlpha;
  g.fillStyle = gr;
  g.fill();
  g.globalAlpha = 1;
  g.lineWidth = 0.014;
  g.strokeStyle = '#0a3a3e';
  g.stroke();
  g.beginPath();
  g.moveTo(x0, 0);
  g.lineTo(x1, 0);
  g.strokeStyle = 'rgba(255,255,255,0.75)';
  g.lineWidth = 0.012;
  g.stroke();
}

function headCryo(g, level) {
  // chladiace rebrá vzadu
  g.fillStyle = '#9fb5bd';
  for (let i = -2; i <= 2; i++) {
    g.fillRect(-0.27, i * 0.055 - 0.014, 0.1, 0.028);
  }
  if (level === 3) {
    // vznášajúci sa prstenec okolo kryštálu
    g.beginPath();
    g.ellipse(0.26, 0, 0.05, 0.16, 0, 0, Math.PI * 2);
    g.lineWidth = 0.03;
    g.strokeStyle = '#bff8f2';
    g.stroke();
  }
  if (level >= 2) {
    g.save();
    g.rotate(-0.5);
    crystal(g, 0.08, 0.3, 0.04);
    g.rotate(1);
    crystal(g, 0.08, 0.3, 0.04);
    g.restore();
  }
  // šesťhranné puzdro
  poly(g, -0.04, 0, 0.17, 6, 0);
  g.fillStyle = ballGrad(g, -0.04, 0, 0.17, '#f2fbfb', '#8eb3b8', '#2f4a50');
  g.fill();
  g.lineWidth = 0.022;
  g.strokeStyle = EDGE;
  g.stroke();
  poly(g, -0.04, 0, 0.09, 6, 0);
  g.fillStyle = '#16363a';
  g.fill();
  // hlavný kryštál
  crystal(g, 0.02, level === 3 ? 0.46 : 0.42, level === 1 ? 0.065 : 0.075);
}

function headArc(g, level) {
  // elektródy (úroveň 3)
  if (level === 3) {
    for (let i = 0; i < 3; i++) {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / 3;
      g.save();
      g.rotate(a);
      g.fillStyle = litGrad(g, 0, -0.02, 0, 0.02, '#d8c9e8', '#4a3a5c');
      g.fillRect(0.12, -0.022, 0.24, 0.044);
      g.beginPath();
      g.arc(0.36, 0, 0.045, 0, Math.PI * 2);
      g.fillStyle = ballGrad(g, 0.36, 0, 0.045, '#ffffff', '#c68bff', '#5a2a8a');
      g.fill();
      g.restore();
    }
  }
  // toroid
  const R = level === 1 ? 0.22 : 0.24;
  const th = level === 1 ? 0.075 : 0.085;
  g.beginPath();
  g.arc(0, 0, R + th, 0, Math.PI * 2);
  g.arc(0, 0, R - th, 0, Math.PI * 2, true);
  const gr = g.createRadialGradient(-0.08, -0.1, 0.02, 0, 0, R + th);
  gr.addColorStop(0, '#f0d8a8');
  gr.addColorStop(0.55, '#b0763a');
  gr.addColorStop(1, '#3c2210');
  g.fillStyle = gr;
  g.fill('evenodd');
  g.lineWidth = 0.02;
  g.strokeStyle = EDGE;
  g.stroke();
  // vinutie cievky
  g.strokeStyle = 'rgba(40,20,8,0.75)';
  g.lineWidth = 0.014;
  g.beginPath();
  const n = 18;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    g.moveTo(Math.cos(a) * (R - th), Math.sin(a) * (R - th));
    g.lineTo(Math.cos(a) * (R + th), Math.sin(a) * (R + th));
  }
  g.stroke();
  if (level >= 2) {
    g.beginPath();
    g.arc(0, 0, R + th + 0.035, 0, Math.PI * 2);
    g.lineWidth = 0.022;
    g.strokeStyle = '#8f6bc0';
    g.stroke();
  }
  // stredná guľa
  g.beginPath();
  g.arc(0, 0, 0.1, 0, Math.PI * 2);
  g.fillStyle = ballGrad(g, 0, 0, 0.1, '#ffffff', '#c68bff', '#4a1d78');
  g.fill();
}

function headAcid(g, level) {
  // kanistre s kyselinou
  const cans = level === 1 ? [[-0.16, -0.17]] : [[-0.16, -0.17], [-0.16, 0.17]];
  for (const [x, y] of cans) {
    roundRect(g, x - 0.08, y - 0.06, 0.16, 0.12, 0.03);
    g.fillStyle = litGrad(g, x - 0.08, y - 0.06, x + 0.08, y + 0.06, '#a8b4a0', '#3a4436');
    g.fill();
    g.lineWidth = 0.016;
    g.strokeStyle = EDGE;
    g.stroke();
    g.fillStyle = '#8dff5a';
    g.fillRect(x - 0.05, y - 0.022, 0.1, 0.044);
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.fillRect(x - 0.05, y - 0.022, 0.1, 0.01);
  }
  // otočná veža
  g.beginPath();
  g.arc(-0.03, 0, 0.17, 0, Math.PI * 2);
  g.fillStyle = ballGrad(g, -0.03, 0, 0.17, '#c7d3bf', '#5d6b55', '#232a20');
  g.fill();
  g.lineWidth = 0.022;
  g.strokeStyle = EDGE;
  g.stroke();
  // krátka široká hlaveň (pri úrovni 3 dve)
  const ys = level === 3 ? [-0.085, 0.085] : [0];
  const w = level === 1 ? 0.17 : level === 2 ? 0.2 : 0.15;
  for (const y of ys) {
    roundRect(g, 0.0, y - w / 2, 0.3, w, 0.03);
    g.fillStyle = litGrad(g, 0, y - w / 2, 0, y + w / 2, '#b9c7b2', '#2b3428');
    g.fill();
    g.lineWidth = 0.018;
    g.strokeStyle = EDGE;
    g.stroke();
    g.fillStyle = '#3c4a34';
    g.fillRect(0.12, y - w / 2 - 0.012, 0.035, w + 0.024);
    // ústie s kyselinou
    g.beginPath();
    g.ellipse(0.3, y, 0.03, w * 0.42, 0, 0, Math.PI * 2);
    g.fillStyle = '#0c1a08';
    g.fill();
    g.beginPath();
    g.ellipse(0.3, y, 0.018, w * 0.26, 0, 0, Math.PI * 2);
    g.fillStyle = '#7be84a';
    g.fill();
  }
}

function headRocket(g, level) {
  const rows = level === 1 ? 2 : level === 2 ? 3 : 4;
  const h = 0.085 * rows + 0.05;
  // kontajner
  bevelPoly(g, [-0.22, -h / 2, 0.2, -h / 2, 0.24, -h / 2 + 0.04, 0.24, h / 2 - 0.04, 0.2, h / 2, -0.22, h / 2], '#a3adb8', '#525c69', '#20262f');
  // výstražné pruhy vzadu
  g.save();
  g.beginPath();
  g.rect(-0.22, -h / 2, 0.08, h);
  g.clip();
  g.fillStyle = '#e8c04a';
  g.fillRect(-0.22, -h / 2, 0.08, h);
  g.strokeStyle = '#1a1a1a';
  g.lineWidth = 0.025;
  g.beginPath();
  for (let y = -h / 2 - 0.1; y < h / 2 + 0.1; y += 0.06) {
    g.moveTo(-0.24, y);
    g.lineTo(-0.12, y + 0.1);
  }
  g.stroke();
  g.restore();
  // rúry
  for (let i = 0; i < rows; i++) {
    const y = -h / 2 + 0.05 + i * 0.085 + 0.0175;
    g.fillStyle = '#10151c';
    g.fillRect(-0.1, y - 0.03, 0.34, 0.06);
    g.fillStyle = 'rgba(200,215,230,0.25)';
    g.fillRect(-0.1, y - 0.03, 0.34, 0.012);
  }
}

// Hroty rakiet (kreslia sa zvlášť – pri prebíjaní zmiznú)
export function rocketNoses(g, level, loaded) {
  const rows = level === 1 ? 2 : level === 2 ? 3 : 4;
  const k = LEVEL_SCALE[level - 1];
  const h = 0.085 * rows + 0.05;
  for (let i = 0; i < rows; i++) {
    if (i >= loaded) continue;
    const y = (-h / 2 + 0.05 + i * 0.085 + 0.0175) * k;
    g.beginPath();
    g.moveTo(0.18 * k, y - 0.024 * k);
    g.lineTo(0.27 * k, y);
    g.lineTo(0.18 * k, y + 0.024 * k);
    g.closePath();
    g.fillStyle = '#ff5a3c';
    g.fill();
    g.fillStyle = '#f2f4f6';
    g.fillRect(0.1 * k, y - 0.024 * k, 0.08 * k, 0.048 * k);
  }
}
export const rocketRows = (level) => (level === 1 ? 2 : level === 2 ? 3 : 4);

function headAmp(g, level) {
  // parabola / prstence
  const R = level === 1 ? 0.2 : 0.23;
  g.beginPath();
  g.arc(0, 0, R, 0, Math.PI * 2);
  g.fillStyle = ballGrad(g, 0, 0, R, '#fff4c8', '#a88a2a', '#3c2f0a');
  g.fill();
  g.lineWidth = 0.02;
  g.strokeStyle = EDGE;
  g.stroke();
  for (let i = 1; i <= (level === 3 ? 3 : 2); i++) {
    g.beginPath();
    g.arc(0, 0, R * (0.3 + i * 0.2), 0, Math.PI * 2);
    g.lineWidth = 0.014;
    g.strokeStyle = 'rgba(60,45,10,0.7)';
    g.stroke();
  }
  // stožiar
  g.beginPath();
  g.arc(0, 0, 0.06, 0, Math.PI * 2);
  g.fillStyle = '#2a2410';
  g.fill();
}

// ---------------------------------------------------------------- stroje (smer +x)

// Kreslený polomer stroja (bossovia výrazne väčší, aby boli na prvý pohľad iní)
export function enemyRadius(type) {
  const d = ENEMIES[type];
  return d.size * (d.boss ? 1.6 : 1.3);
}

// Stroje, ktoré letia (tieň ďalej od tela)
export const FLYING = { drone: true, scout: true, swarm: true, jammer: true, core: true };

const HULL_L = '#ff8fa3';
const HULL_M = '#8a2338';
const HULL_D = '#2a0a12';

function hullFill(g, r, tint) {
  if (tint) return ballGrad(g, 0, 0, r * 1.2, shade(tint, 0.6), shade(tint, -0.35), shade(tint, -0.8));
  return ballGrad(g, 0, 0, r * 1.2, HULL_L, HULL_M, HULL_D);
}

function redLight(g, x, y, r, color = '#ff3355') {
  g.beginPath();
  g.arc(x, y, r * 2, 0, Math.PI * 2);
  g.fillStyle = rgba(color, 0.28);
  g.fill();
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = '#ffd6de';
  g.fill();
}

// tint = farba telesa (napr. jadro roja podľa energie), inak červená
export function drawEnemyBody(g, type, tint) {
  const r = enemyRadius(type);
  g.lineJoin = 'round';
  switch (type) {
    case 'drone': {
      // klzák: delta krídlo s gondolami
      pathPts(g, [r * 1.05, 0, -r * 0.55, -r * 0.95, -r * 0.8, -r * 0.85, -r * 0.42, 0, -r * 0.8, r * 0.85, -r * 0.55, r * 0.95]);
      g.fillStyle = hullFill(g, r, tint);
      g.fill();
      g.lineWidth = r * 0.1;
      g.strokeStyle = EDGE;
      g.stroke();
      g.beginPath();
      g.ellipse(-r * 0.05, 0, r * 0.5, r * 0.22, 0, 0, Math.PI * 2);
      g.fillStyle = '#3a0d18';
      g.fill();
      g.fillStyle = '#c23a52';
      g.fillRect(-r * 0.62, -r * 0.72, r * 0.28, r * 0.16);
      g.fillRect(-r * 0.62, r * 0.56, r * 0.28, r * 0.16);
      redLight(g, r * 0.3, 0, r * 0.13);
      break;
    }
    case 'scout': {
      // štíhly šíp
      pathPts(g, [r * 1.45, 0, -r * 0.2, -r * 0.28, -r * 0.85, -r * 0.7, -r * 0.6, -r * 0.12, -r * 0.6, r * 0.12, -r * 0.85, r * 0.7, -r * 0.2, r * 0.28]);
      g.fillStyle = hullFill(g, r, tint);
      g.fill();
      g.lineWidth = r * 0.1;
      g.strokeStyle = EDGE;
      g.stroke();
      g.beginPath();
      g.moveTo(r * 1.2, 0);
      g.lineTo(-r * 0.5, 0);
      g.strokeStyle = 'rgba(255,200,210,0.7)';
      g.lineWidth = r * 0.08;
      g.stroke();
      redLight(g, r * 0.55, 0, r * 0.12);
      break;
    }
    case 'swarm': {
      poly(g, 0, 0, r, 4, 0);
      g.fillStyle = hullFill(g, r, tint);
      g.fill();
      g.lineWidth = r * 0.16;
      g.strokeStyle = EDGE;
      g.stroke();
      redLight(g, 0, 0, r * 0.3);
      break;
    }
    case 'tank': {
      // pásy
      for (const s of [-1, 1]) {
        roundRect(g, -r * 1.05, s > 0 ? r * 0.5 : -r * 0.92, r * 2.1, r * 0.42, r * 0.12);
        g.fillStyle = '#1a1416';
        g.fill();
        g.lineWidth = r * 0.06;
        g.strokeStyle = EDGE;
        g.stroke();
      }
      // trup
      roundRect(g, -r * 0.85, -r * 0.6, r * 1.7, r * 1.2, r * 0.15);
      g.fillStyle = hullFill(g, r, tint);
      g.fill();
      g.lineWidth = r * 0.07;
      g.strokeStyle = EDGE;
      g.stroke();
      break;
    }
    case 'shieldbearer': {
      pathPts(g, [r * 1.0, 0, r * 0.3, -r * 0.9, -r * 0.8, -r * 0.7, -r * 0.8, r * 0.7, r * 0.3, r * 0.9]);
      g.fillStyle = hullFill(g, r, tint);
      g.fill();
      g.lineWidth = r * 0.08;
      g.strokeStyle = EDGE;
      g.stroke();
      // vysielač štítu
      g.beginPath();
      g.arc(-r * 0.05, 0, r * 0.38, 0, Math.PI * 2);
      g.fillStyle = ballGrad(g, -r * 0.05, 0, r * 0.38, '#e6f6ff', '#5a8fc0', '#1a2a44');
      g.fill();
      g.lineWidth = r * 0.06;
      g.strokeStyle = EDGE;
      g.stroke();
      redLight(g, r * 0.62, 0, r * 0.1);
      break;
    }
    case 'repairer': {
      // ramená manipulátorov
      g.strokeStyle = '#3a1820';
      g.lineWidth = r * 0.2;
      g.lineCap = 'round';
      g.beginPath();
      for (const a of [0.8, -0.8, 2.4, -2.4]) {
        g.moveTo(0, 0);
        g.lineTo(Math.cos(a) * r * 1.15, Math.sin(a) * r * 1.15);
      }
      g.stroke();
      g.lineCap = 'butt';
      g.fillStyle = '#9a4252';
      for (const a of [0.8, -0.8, 2.4, -2.4]) {
        g.beginPath();
        g.arc(Math.cos(a) * r * 1.15, Math.sin(a) * r * 1.15, r * 0.16, 0, Math.PI * 2);
        g.fill();
      }
      g.beginPath();
      g.arc(0, 0, r * 0.8, 0, Math.PI * 2);
      g.fillStyle = hullFill(g, r, tint);
      g.fill();
      g.lineWidth = r * 0.08;
      g.strokeStyle = EDGE;
      g.stroke();
      // zelený kríž opravára
      g.fillStyle = '#1a3a12';
      g.fillRect(-r * 0.42, -r * 0.14, r * 0.84, r * 0.28);
      g.fillRect(-r * 0.14, -r * 0.42, r * 0.28, r * 0.84);
      g.fillStyle = '#9dff6a';
      g.fillRect(-r * 0.34, -r * 0.08, r * 0.68, r * 0.16);
      g.fillRect(-r * 0.08, -r * 0.34, r * 0.16, r * 0.68);
      break;
    }
    case 'mothership': {
      // veľká loď s dokmi
      pathPts(g, [r * 1.15, 0, r * 0.7, -r * 0.62, -r * 0.75, -r * 0.8, -r * 1.05, -r * 0.4, -r * 1.05, r * 0.4, -r * 0.75, r * 0.8, r * 0.7, r * 0.62]);
      g.fillStyle = hullFill(g, r, tint);
      g.fill();
      g.lineWidth = r * 0.06;
      g.strokeStyle = EDGE;
      g.stroke();
      // doky
      for (let i = 0; i < 3; i++) {
        const x = -r * 0.62 + i * r * 0.42;
        roundRect(g, x, -r * 0.5, r * 0.3, r * 1.0, r * 0.05);
        g.fillStyle = '#16060b';
        g.fill();
        g.fillStyle = '#ff5a76';
        g.fillRect(x + r * 0.05, -r * 0.42, r * 0.2, r * 0.06);
        g.fillRect(x + r * 0.05, r * 0.36, r * 0.2, r * 0.06);
      }
      // mostík
      g.beginPath();
      g.ellipse(r * 0.72, 0, r * 0.2, r * 0.28, 0, 0, Math.PI * 2);
      g.fillStyle = '#ffc2cc';
      g.fill();
      g.lineWidth = r * 0.05;
      g.strokeStyle = EDGE;
      g.stroke();
      break;
    }
    case 'jammer': {
      // rušička: disk s anténami
      g.strokeStyle = '#4a1a2a';
      g.lineWidth = r * 0.08;
      g.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        g.moveTo(Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.7);
        g.lineTo(Math.cos(a) * r * 1.12, Math.sin(a) * r * 1.12);
      }
      g.stroke();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        g.beginPath();
        g.arc(Math.cos(a) * r * 1.12, Math.sin(a) * r * 1.12, r * 0.07, 0, Math.PI * 2);
        g.fillStyle = '#9fd4ff';
        g.fill();
      }
      g.beginPath();
      g.arc(0, 0, r * 0.82, 0, Math.PI * 2);
      g.fillStyle = hullFill(g, r, tint || BOSS_COLOR);
      g.fill();
      g.lineWidth = r * 0.05;
      g.strokeStyle = EDGE;
      g.stroke();
      g.beginPath();
      g.arc(0, 0, r * 0.62, 0, Math.PI * 2);
      g.lineWidth = r * 0.03;
      g.strokeStyle = 'rgba(255,200,220,0.4)';
      g.stroke();
      // kupola
      g.beginPath();
      g.arc(0, 0, r * 0.36, 0, Math.PI * 2);
      g.fillStyle = ballGrad(g, 0, 0, r * 0.36, '#ffffff', '#7fb8ff', '#1a2a5a');
      g.fill();
      g.lineWidth = r * 0.04;
      g.strokeStyle = EDGE;
      g.stroke();
      break;
    }
    case 'colossus': {
      // kráčajúci kolos: ťažký trup, ramenné pancierové platne, dve delá, svietiace jadro (nohy sa kreslia zvlášť)
      const c = tint || BOSS_COLOR;
      pathPts(g, [r * 0.95, -r * 0.35, r * 0.6, -r * 0.75, -r * 0.55, -r * 0.82, -r * 0.92, -r * 0.45, -r * 0.92, r * 0.45, -r * 0.55, r * 0.82, r * 0.6, r * 0.75, r * 0.95, r * 0.35]);
      g.fillStyle = ballGrad(g, 0, 0, r * 1.1, '#e6a3b3', '#7a2440', '#1e0710');
      g.fill();
      g.lineWidth = r * 0.05;
      g.strokeStyle = EDGE;
      g.stroke();
      // ramenné platne
      for (const s of [-1, 1]) {
        pathPts(g, [r * 0.55, s * r * 0.42, r * 0.35, s * r * 0.95, -r * 0.45, s * r * 1.0, -r * 0.7, s * r * 0.5]);
        g.fillStyle = litGrad(g, -r * 0.7, s * r * 0.4, r * 0.5, s * r, '#d4b3bd', '#4a2430');
        g.fill();
        g.lineWidth = r * 0.04;
        g.strokeStyle = EDGE;
        g.stroke();
        g.strokeStyle = 'rgba(20,6,10,0.6)';
        g.lineWidth = r * 0.025;
        g.beginPath();
        g.moveTo(-r * 0.1, s * r * 0.48);
        g.lineTo(-r * 0.15, s * r * 0.95);
        g.stroke();
        // delo
        g.fillStyle = '#2a1018';
        g.fillRect(r * 0.55, s * r * 0.25 - r * 0.08, r * 0.6, r * 0.16);
        g.fillStyle = '#6a3442';
        g.fillRect(r * 0.55, s * r * 0.25 - r * 0.08, r * 0.6, r * 0.04);
        g.fillStyle = '#0a0406';
        g.fillRect(r * 1.08, s * r * 0.25 - r * 0.06, r * 0.07, r * 0.12);
      }
      // stredné jadro
      g.beginPath();
      g.arc(-r * 0.05, 0, r * 0.3, 0, Math.PI * 2);
      g.fillStyle = '#16060b';
      g.fill();
      g.beginPath();
      g.arc(-r * 0.05, 0, r * 0.2, 0, Math.PI * 2);
      g.fillStyle = ballGrad(g, -r * 0.05, 0, r * 0.2, '#ffffff', c, shade(c, -0.6));
      g.fill();
      break;
    }
    case 'core': {
      // jadro roja: ostnatý segmentovaný obal okolo žiariaceho jadra
      const c = tint || BOSS_COLOR;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        g.save();
        g.rotate(a);
        pathPts(g, [r * 0.6, -r * 0.2, r * 1.12, 0, r * 0.6, r * 0.2]);
        g.fillStyle = litGrad(g, r * 0.6, -r * 0.2, r * 1.1, r * 0.2, '#8a6070', '#1a0c12');
        g.fill();
        g.lineWidth = r * 0.03;
        g.strokeStyle = EDGE;
        g.stroke();
        g.restore();
      }
      g.beginPath();
      g.arc(0, 0, r * 0.78, 0, Math.PI * 2);
      g.fillStyle = ballGrad(g, 0, 0, r * 0.78, '#7a5a68', '#2e1620', '#0c0408');
      g.fill();
      g.lineWidth = r * 0.04;
      g.strokeStyle = EDGE;
      g.stroke();
      // štrbiny obalu (žiaria farbou energie)
      g.strokeStyle = c;
      g.lineWidth = r * 0.07;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.26;
        g.beginPath();
        g.arc(0, 0, r * 0.62, a, a + 0.6);
        g.stroke();
      }
      g.beginPath();
      g.arc(0, 0, r * 0.42, 0, Math.PI * 2);
      g.fillStyle = ballGrad(g, 0, 0, r * 0.42, '#ffffff', shade(c, 0.1), shade(c, -0.7));
      g.fill();
      g.lineWidth = r * 0.03;
      g.strokeStyle = EDGE;
      g.stroke();
      break;
    }
  }
}

// Pancierové platne tanku (pri Tepelnom šoku opadnú)
export function drawTankPlates(g, r) {
  g.save();
  // veža a hlaveň
  g.fillStyle = '#2a1016';
  g.fillRect(r * 0.1, -r * 0.1, r * 0.95, r * 0.2);
  for (const [x, y, w, h] of [[-0.75, -0.52, 0.55, 0.38], [-0.75, 0.14, 0.55, 0.38], [0.25, -0.52, 0.45, 0.38], [0.25, 0.14, 0.45, 0.38]]) {
    roundRect(g, x * r, y * r, w * r, h * r, r * 0.06);
    g.fillStyle = litGrad(g, x * r, y * r, (x + w) * r, (y + h) * r, '#d9a3ad', '#5a2a34');
    g.fill();
    g.lineWidth = r * 0.05;
    g.strokeStyle = EDGE;
    g.stroke();
  }
  g.beginPath();
  g.arc(0, 0, r * 0.36, 0, Math.PI * 2);
  g.fillStyle = ballGrad(g, 0, 0, r * 0.36, '#ffb3c0', '#8a2338', '#2a0a12');
  g.fill();
  g.lineWidth = r * 0.06;
  g.strokeStyle = EDGE;
  g.stroke();
  g.restore();
}

// Odhalený trup tanku bez panciera (po Tepelnom šoku)
export function drawTankBare(g, r) {
  g.fillStyle = '#2a1016';
  g.fillRect(r * 0.1, -r * 0.1, r * 0.95, r * 0.2);
  g.strokeStyle = '#ff9a5a';
  g.lineWidth = r * 0.05;
  g.beginPath();
  g.moveTo(-r * 0.6, -r * 0.3);
  g.lineTo(r * 0.5, -r * 0.3);
  g.moveTo(-r * 0.6, r * 0.3);
  g.lineTo(r * 0.5, r * 0.3);
  g.stroke();
  g.beginPath();
  g.arc(0, 0, r * 0.3, 0, Math.PI * 2);
  g.fillStyle = '#4a1a24';
  g.fill();
}

export { STEEL_L, STEEL_M, STEEL_D, DARK, EDGE };
