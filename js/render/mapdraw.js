// Kreslenie mapy levelu (svetové súradnice: 1 = bunka). Statická časť (podlaha kolónie, skaly, zapustený
// koridor, stavebné platne, tunel, ložiská, plošiny) sa kreslí raz do pomocného plátna; animované časti
// (šípky v koridore, magnetické pole, brány, svetlá) každú snímku. Používa ho hra aj náhľad mapy.
// Svetlo svieti zľava zhora. Vzhľad (škrabance, káble, svetielka) je rozmiestnený podľa seedu levelu.

import { CELL, MAP_W, MAP_H, buildMap } from '../sim/map.js';
import { ENEMY_COLOR } from './art.js';
import {
  seededRandom, roundRect, poly, pathPts, glow, softShadow, rgba,
} from './gfx.js';

const HW = 0.4; // polovičná šírka koridoru

export const MAP_COLORS = {
  floor: '#152033',
  floorDark: '#0f1826',
  seam: '#0a111c',
  rockL: '#59545f',
  rockM: '#36333d',
  rockD: '#1c1b22',
  trench: '#0a1220',
  trenchLit: '#33507a',
  trenchShadow: '#03060b',
  plate: '#2c3d55',
  plateL: '#6f8bb0',
  plateD: '#111a27',
  mark: '#a9cdf2',
  hazard: '#ffd84a',
  ore: '#ffc94a',
  magnet: '#5a8cff',
  arrow: '#7fc8ff',
};

// ---------------------------------------------------------------- geometria (raz na mapu)

const geoCache = new WeakMap();

export function mapGeo(map) {
  let g = geoCache.get(map);
  if (g) return g;
  const kindAt = (x, y) => (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H ? -1 : map.kind[y * MAP_W + x]);
  const edgeSet = new Set();
  const edges = [];
  const rects = [];
  const links = new Map(); // bunka -> množina smerov
  const addLink = (x, y, d) => {
    const k = y * MAP_W + x;
    if (!links.has(k)) links.set(k, new Set());
    links.get(k).add(d);
  };
  for (const r of map.routes) {
    const c = r.cells;
    for (let i = 0; i + 1 < c.length; i++) {
      const [ax, ay] = c[i];
      const [bx, by] = c[i + 1];
      const dx = bx - ax;
      const dy = by - ay;
      addLink(ax, ay, dx + ',' + dy);
      addLink(bx, by, -dx + ',' + -dy);
      const key = ax + ',' + ay + '>' + bx + ',' + by;
      if (edgeSet.has(key)) continue;
      edgeSet.add(key);
      const tun = kindAt(ax, ay) === CELL.tunnel || kindAt(bx, by) === CELL.tunnel;
      edges.push({ ax: ax + 0.5, ay: ay + 0.5, dx, dy, tunnel: tun, tunA: kindAt(ax, ay) === CELL.tunnel, tunB: kindAt(bx, by) === CELL.tunnel });
      rects.push([Math.min(ax, bx) + 0.5 - HW, Math.min(ay, by) + 0.5 - HW, Math.abs(dx) + HW * 2, Math.abs(dy) + HW * 2]);
    }
  }
  // brána: koridor až po okraj mapy
  const gates = map.gates.map((gt) => {
    const r = map.routes[gt.routes[0]];
    const dx = r.cells[1][0] - r.cells[0][0];
    const dy = r.cells[1][1] - r.cells[0][1];
    const x = gt.cx + 0.5;
    const y = gt.cy + 0.5;
    rects.push([Math.min(x, x - dx * 0.62) - HW, Math.min(y, y - dy * 0.62) - HW, Math.abs(dx) * 0.62 + HW * 2, Math.abs(dy) * 0.62 + HW * 2]);
    return { x, y, dx, dy, a: Math.atan2(dy, dx) };
  });
  const junctions = [];
  for (const [k, set] of links) {
    if (set.size >= 3) junctions.push({ x: (k % MAP_W) + 0.5, y: Math.floor(k / MAP_W) + 0.5, n: set.size });
  }
  const cellsOf = (kind) => {
    const out = [];
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) if (kindAt(x, y) === kind) out.push([x, y]);
    return out;
  };
  const tunnels = cellsOf(CELL.tunnel);
  // vjazdy do tunela: bunka trasy (nie tunel) susediaca s tunelom
  const ramps = [];
  for (const [x, y] of tunnels) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = kindAt(x + dx, y + dy);
      if (k >= CELL.path && k !== CELL.tunnel) ramps.push({ x: x + 0.5, y: y + 0.5, dx, dy });
    }
  }
  g = {
    kindAt, edges, rects, gates, junctions, tunnels, ramps,
    magnets: cellsOf(CELL.magnet), rocks: cellsOf(CELL.rock),
  };
  geoCache.set(map, g);
  return g;
}

function rectsPath(ctx, rects, grow, ox = 0, oy = 0) {
  ctx.beginPath();
  for (const [x, y, w, h] of rects) ctx.rect(x - grow + ox, y - grow + oy, w + grow * 2, h + grow * 2);
}

// ---------------------------------------------------------------- statická vrstva

export function paintStatic(ctx, map, px) {
  const geo = mapGeo(map);
  const rnd = seededRandom('mapa-' + map.level.id);
  drawFrame(ctx, px);
  drawFloor(ctx, map, geo, rnd, px);
  drawCorridor(ctx, map, geo, rnd, px);
  drawRocks(ctx, map, geo, rnd, px);
  drawPlates(ctx, map, rnd, px);
  drawTunnelCovers(ctx, geo, px);
  drawJunctions(ctx, geo, px);
  drawReactorPad(ctx, map, px);
  drawGateFrames(ctx, geo, px);
  // svetlo zľava zhora cez celú mapu
  const lg = ctx.createLinearGradient(0, 0, MAP_W, MAP_H);
  lg.addColorStop(0, 'rgba(150,190,255,0.07)');
  lg.addColorStop(0.5, 'rgba(0,0,0,0)');
  lg.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = lg;
  ctx.fillRect(0, 0, MAP_W, MAP_H);
}

// Okraj plošiny kolónie: hrúbka a tieň do vesmíru
function drawFrame(ctx, px) {
  softShadow(ctx, MAP_W / 2 + 0.25, MAP_H / 2 + 0.35, MAP_W / 2 + 0.9, MAP_H / 2 + 0.9, 0.85);
  // bočná hrana (hrúbka) vpravo dole
  ctx.fillStyle = '#05080e';
  ctx.fillRect(0.12, 0.16, MAP_W, MAP_H);
  ctx.fillStyle = '#0c1422';
  ctx.fillRect(-0.06, -0.06, MAP_W + 0.12, MAP_H + 0.12);
  ctx.strokeStyle = 'rgba(140,180,230,0.35)';
  ctx.lineWidth = 1.5 * px;
  ctx.beginPath();
  ctx.moveTo(-0.06, MAP_H + 0.06);
  ctx.lineTo(-0.06, -0.06);
  ctx.lineTo(MAP_W + 0.06, -0.06);
  ctx.stroke();
}

function drawFloor(ctx, map, geo, rnd, px) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, MAP_W, MAP_H);
  ctx.clip();
  floorInner(ctx, map, geo, rnd, px);
  ctx.restore();
}

function floorInner(ctx, map, geo, rnd, px) {
  ctx.fillStyle = MAP_COLORS.floor;
  ctx.fillRect(0, 0, MAP_W, MAP_H);
  // panely 0,5 × 0,5 s rôznym jasom
  for (let y = 0; y < MAP_H * 2; y++) {
    for (let x = 0; x < MAP_W * 2; x++) {
      const v = rnd();
      if (v < 0.22) ctx.fillStyle = MAP_COLORS.floorDark;
      else if (v > 0.9) ctx.fillStyle = '#1a2740';
      else continue;
      ctx.fillRect(x * 0.5, y * 0.5, 0.5, 0.5);
    }
  }
  // špáry
  ctx.strokeStyle = MAP_COLORS.seam;
  ctx.lineWidth = Math.max(px, 0.018);
  ctx.beginPath();
  for (let x = 0; x <= MAP_W * 2; x++) {
    ctx.moveTo(x * 0.5, 0);
    ctx.lineTo(x * 0.5, MAP_H);
  }
  for (let y = 0; y <= MAP_H * 2; y++) {
    ctx.moveTo(0, y * 0.5);
    ctx.lineTo(MAP_W, y * 0.5);
  }
  ctx.stroke();
  // svetlá hrana panelov (hore vľavo)
  ctx.strokeStyle = 'rgba(120,160,210,0.08)';
  ctx.beginPath();
  for (let x = 0; x < MAP_W * 2; x++) {
    ctx.moveTo(x * 0.5 + 0.02, 0);
    ctx.lineTo(x * 0.5 + 0.02, MAP_H);
  }
  for (let y = 0; y < MAP_H * 2; y++) {
    ctx.moveTo(0, y * 0.5 + 0.02);
    ctx.lineTo(MAP_W, y * 0.5 + 0.02);
  }
  ctx.stroke();
  // nity v rohoch panelov
  ctx.fillStyle = 'rgba(150,180,215,0.16)';
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      ctx.fillRect(x + 0.05, y + 0.05, 0.03, 0.03);
      ctx.fillRect(x + 0.92, y + 0.05, 0.03, 0.03);
      ctx.fillRect(x + 0.05, y + 0.92, 0.03, 0.03);
      ctx.fillRect(x + 0.92, y + 0.92, 0.03, 0.03);
    }
  }
  // škrabance
  ctx.strokeStyle = 'rgba(170,200,235,0.07)';
  ctx.lineWidth = Math.max(px * 0.8, 0.012);
  ctx.beginPath();
  for (let i = 0; i < 70; i++) {
    const x = rnd() * MAP_W;
    const y = rnd() * MAP_H;
    const a = rnd() * Math.PI;
    const l = 0.1 + rnd() * 0.3;
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
  }
  ctx.stroke();
  // vetracie mriežky, káble a svetielka – len na voľnej podlahe pri skalách
  const rocks = geo.rocks;
  for (let i = 0; i < 6 && rocks.length; i++) {
    const [cx, cy] = rocks[Math.floor(rnd() * rocks.length)];
    const vx = cx + 0.2 + rnd() * 0.3;
    const vy = cy + 0.2 + rnd() * 0.3;
    ctx.fillStyle = '#0a0f18';
    ctx.fillRect(vx, vy, 0.3, 0.22);
    ctx.fillStyle = '#26354c';
    for (let k = 0; k < 4; k++) ctx.fillRect(vx + 0.03, vy + 0.03 + k * 0.05, 0.24, 0.02);
  }
  // káble
  ctx.lineCap = 'round';
  for (let i = 0; i < 4; i++) {
    const x0 = 0.5 + rnd() * (MAP_W - 1);
    const y0 = 0.5 + rnd() * (MAP_H - 1);
    const x1 = Math.max(0.3, Math.min(MAP_W - 0.3, x0 + (rnd() - 0.5) * 2.4));
    const y1 = Math.max(0.3, Math.min(MAP_H - 0.3, y0 + (rnd() - 0.5) * 2.4));
    for (const [w, c] of [[0.07, '#05080d'], [0.045, '#24304a'], [0.015, 'rgba(160,190,230,0.25)']]) {
      ctx.strokeStyle = c;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo((x0 + x1) / 2 + (i % 2 ? 0.4 : -0.4), (y0 + y1) / 2 + (i % 2 ? -0.3 : 0.3), x1, y1);
      ctx.stroke();
    }
  }
  ctx.lineCap = 'butt';
  // svetielka
  const prev = ctx.globalCompositeOperation;
  for (let i = 0; i < 10; i++) {
    const x = rnd() * MAP_W;
    const y = rnd() * MAP_H;
    const c = rnd() < 0.7 ? '#4fe3ff' : '#ffd84a';
    ctx.globalCompositeOperation = 'lighter';
    glow(ctx, x, y, 0.18, c, 0.35);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = prev;
    ctx.fillStyle = c;
    ctx.fillRect(x - 0.02, y - 0.02, 0.04, 0.04);
  }
}

// Zapustený koridor: tmavé dno, tieň pri hornej/ľavej stene, osvetlená spodná/pravá stena, svetlé hrany
function drawCorridor(ctx, map, geo, rnd, px) {
  const rects = geo.rects;
  // pery koridoru (svetlá hrana na úrovni podlahy)
  rectsPath(ctx, rects, 0.045);
  ctx.fillStyle = '#4a6287';
  ctx.fill();
  rectsPath(ctx, rects, 0.045, 0.02, 0.02);
  ctx.fillStyle = '#26354d';
  ctx.fill();
  ctx.save();
  rectsPath(ctx, rects, 0);
  ctx.clip();
  // osvetlená stena (spodná/pravá)
  ctx.fillStyle = MAP_COLORS.trenchLit;
  ctx.fillRect(0, 0, MAP_W, MAP_H);
  // tieň (horná/ľavá stena)
  rectsPath(ctx, rects, 0, -0.1, -0.1);
  ctx.fillStyle = MAP_COLORS.trenchShadow;
  ctx.fill();
  // dno
  rectsPath(ctx, rects, -0.09, 0.015, 0.015);
  ctx.fillStyle = MAP_COLORS.trench;
  ctx.fill();
  // rošt na dne: priečne lamely
  ctx.strokeStyle = 'rgba(80,120,170,0.13)';
  ctx.lineWidth = 0.03;
  ctx.beginPath();
  for (const e of geo.edges) {
    for (let k = 0; k < 4; k++) {
      const f = k / 4;
      const cx = e.ax + e.dx * f;
      const cy = e.ay + e.dy * f;
      const nx = -e.dy;
      const ny = e.dx;
      ctx.moveTo(cx - nx * 0.28, cy - ny * 0.28);
      ctx.lineTo(cx + nx * 0.28, cy + ny * 0.28);
    }
  }
  ctx.stroke();
  // pozdĺžne vodiace drážky
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 0.02;
  ctx.beginPath();
  for (const e of geo.edges) {
    const nx = -e.dy;
    const ny = e.dx;
    for (const o of [-0.22, 0.22]) {
      ctx.moveTo(e.ax + nx * o, e.ay + ny * o);
      ctx.lineTo(e.ax + e.dx + nx * o, e.ay + e.dy + ny * o);
    }
  }
  ctx.stroke();
  // magnetické pole: modré dno a cievky na stenách
  for (const [x, y] of geo.magnets) {
    ctx.fillStyle = 'rgba(70,120,255,0.16)';
    ctx.fillRect(x + 0.12, y + 0.12, 0.76, 0.76);
  }
  ctx.restore();
  for (const [x, y] of geo.magnets) {
    // emitory po stranách (kolmo na smer trasy)
    const horiz = geo.kindAt(x - 1, y) >= CELL.path || geo.kindAt(x + 1, y) >= CELL.path;
    for (const s of [-1, 1]) {
      const ex = horiz ? x + 0.5 : x + 0.5 + s * 0.46;
      const ey = horiz ? y + 0.5 + s * 0.46 : y + 0.5;
      roundRect(ctx, ex - 0.13, ey - 0.07, 0.26, 0.14, 0.04);
      ctx.fillStyle = '#1d2c56';
      ctx.fill();
      ctx.lineWidth = 0.02;
      ctx.strokeStyle = '#7da6ff';
      ctx.stroke();
      ctx.fillStyle = '#a9c4ff';
      ctx.fillRect(ex - 0.08, ey - 0.015, 0.16, 0.03);
    }
  }
}

// Skaly: nepravidelné mnohouholníky s plochami rôzneho jasu a vrhnutým tieňom
function drawRocks(ctx, map, geo, rnd, px) {
  const isRock = (x, y) => {
    const k = geo.kindAt(x, y);
    return k === CELL.rock || k === -1;
  };
  const shapes = [];
  for (const [x, y] of geo.rocks) {
    // okraje: k susednej skale sa prekrýva, k podlahe/koridoru sa zúži nepravidelne
    const ins = (dx, dy) => (isRock(x + dx, y + dy) ? -0.04 : 0.1 + rnd() * 0.09);
    const iT = ins(0, -1);
    const iR = ins(1, 0);
    const iB = ins(0, 1);
    const iL = ins(-1, 0);
    const j = () => (rnd() - 0.5) * 0.08;
    const pts = [];
    const corner = (cx, cy, a, b) => {
      // zrezaný roh, ak sú obe strany pri podlahe
      if (a > 0 && b > 0) return null;
      return [cx, cy];
    };
    // hore
    const tl = corner(x + iL, y + iT, iL, iT);
    const tr = corner(x + 1 - iR, y + iT, iR, iT);
    const br = corner(x + 1 - iR, y + 1 - iB, iR, iB);
    const bl = corner(x + iL, y + 1 - iB, iL, iB);
    const cut = 0.14;
    if (tl) pts.push(tl[0], tl[1]); else pts.push(x + iL, y + iT + cut + j(), x + iL + cut + j(), y + iT);
    if (iT > 0) pts.push(x + 0.5 + j() * 2, y + iT + j());
    if (tr) pts.push(tr[0], tr[1]); else pts.push(x + 1 - iR - cut + j(), y + iT, x + 1 - iR, y + iT + cut + j());
    if (iR > 0) pts.push(x + 1 - iR + j(), y + 0.5 + j() * 2);
    if (br) pts.push(br[0], br[1]); else pts.push(x + 1 - iR, y + 1 - iB - cut + j(), x + 1 - iR - cut + j(), y + 1 - iB);
    if (iB > 0) pts.push(x + 0.5 + j() * 2, y + 1 - iB + j());
    if (bl) pts.push(bl[0], bl[1]); else pts.push(x + iL + cut + j(), y + 1 - iB, x + iL, y + 1 - iB - cut + j());
    if (iL > 0) pts.push(x + iL + j(), y + 0.5 + j() * 2);
    shapes.push({ x, y, pts });
  }
  // vrhnutý tieň
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  for (const s of shapes) {
    ctx.save();
    ctx.translate(0.08, 0.1);
    pathPts(ctx, s.pts);
    ctx.fill();
    ctx.restore();
  }
  // masa skaly (tmavý podklad medzi balvanmi)
  for (const s of shapes) {
    pathPts(ctx, s.pts);
    ctx.fillStyle = '#25232b';
    ctx.fill();
  }
  // balvany: nepravidelné kamene s plochami rôzneho jasu (svetlo zľava zhora), orezané na masu skaly
  ctx.save();
  ctx.beginPath();
  for (const s of shapes) {
    const p = s.pts;
    ctx.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
    ctx.closePath();
  }
  ctx.clip();
  const stones = [];
  for (const s of shapes) {
    const n = 2 + Math.floor(rnd() * 2);
    for (let k = 0; k < n; k++) {
      stones.push({ x: s.x + 0.15 + rnd() * 0.7, y: s.y + 0.15 + rnd() * 0.7, r: 0.2 + rnd() * 0.2, v: 5 + Math.floor(rnd() * 3), rot: rnd() * 6.28, sh: (rnd() - 0.5) * 0.3 });
    }
  }
  stones.sort((a, b) => a.y + a.x * 0.3 - (b.y + b.x * 0.3));
  for (const st of stones) {
    const pts = [];
    for (let i = 0; i < st.v; i++) {
      const a = st.rot + (i / st.v) * Math.PI * 2;
      const rr = st.r * (0.75 + rnd() * 0.35);
      pts.push(st.x + Math.cos(a) * rr, st.y + Math.sin(a) * rr * 0.85);
    }
    // tieň kameňa
    ctx.save();
    ctx.translate(0.04, 0.05);
    pathPts(ctx, pts);
    ctx.fillStyle = 'rgba(8,7,12,0.55)';
    ctx.fill();
    ctx.restore();
    pathPts(ctx, pts);
    const g = ctx.createLinearGradient(st.x - st.r, st.y - st.r, st.x + st.r, st.y + st.r);
    const k = st.sh;
    g.addColorStop(0, k > 0.05 ? '#6a6472' : MAP_COLORS.rockL);
    g.addColorStop(0.5, MAP_COLORS.rockM);
    g.addColorStop(1, k < -0.05 ? '#141318' : MAP_COLORS.rockD);
    ctx.fillStyle = g;
    ctx.fill();
    // plocha vrcholu (fazeta) – svetlejší klin
    const n = pts.length / 2;
    const i0 = Math.floor(rnd() * n);
    ctx.beginPath();
    ctx.moveTo(st.x + (rnd() - 0.5) * st.r * 0.3, st.y + (rnd() - 0.5) * st.r * 0.3);
    ctx.lineTo(pts[i0 * 2], pts[i0 * 2 + 1]);
    ctx.lineTo(pts[((i0 + 1) % n) * 2], pts[((i0 + 1) % n) * 2 + 1]);
    ctx.closePath();
    ctx.fillStyle = 'rgba(200,190,215,0.08)';
    ctx.fill();
    // hrany: svetlé hore vľavo, tmavé dole vpravo
    for (let i = 0; i < n; i++) {
      const ax = pts[i * 2];
      const ay = pts[i * 2 + 1];
      const bx = pts[((i + 1) % n) * 2];
      const by = pts[((i + 1) % n) * 2 + 1];
      const nx = by - ay;
      const ny = -(bx - ax);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.lineWidth = Math.max(px, 0.018);
      ctx.strokeStyle = nx + ny > 0 ? 'rgba(6,5,9,0.75)' : 'rgba(170,160,185,0.35)';
      ctx.stroke();
    }
  }
  // praskliny
  ctx.strokeStyle = 'rgba(8,6,12,0.5)';
  ctx.lineWidth = Math.max(px, 0.015);
  ctx.beginPath();
  for (const s of shapes) {
    if (rnd() < 0.5) continue;
    let x = s.x + rnd();
    let y = s.y + rnd();
    ctx.moveTo(x, y);
    for (let k = 0; k < 3; k++) {
      x += (rnd() - 0.5) * 0.3;
      y += (rnd() - 0.5) * 0.3;
      ctx.lineTo(x, y);
    }
  }
  ctx.stroke();
  ctx.restore();
  // svetlá hrana hore vľavo a tmavá dole vpravo
  for (const s of shapes) {
    const p = s.pts;
    const n = p.length / 2;
    for (let i = 0; i < n; i++) {
      const ax = p[i * 2];
      const ay = p[i * 2 + 1];
      const bx = p[((i + 1) % n) * 2];
      const by = p[((i + 1) % n) * 2 + 1];
      // normála hrany (mnohouholník ide v smere hodinových ručičiek)
      const nx = by - ay;
      const ny = -(bx - ax);
      const lit = -(nx + ny);
      // hrany pri inej skale nekresli
      const mx = (ax + bx) / 2;
      const my = (ay + by) / 2;
      const ox = mx + (nx / (Math.hypot(nx, ny) || 1)) * 0.2;
      const oy = my + (ny / (Math.hypot(nx, ny) || 1)) * 0.2;
      if (isRock(Math.floor(ox), Math.floor(oy)) && !(Math.floor(ox) === s.x && Math.floor(oy) === s.y)) continue;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.lineWidth = Math.max(px * 1.2, 0.025);
      ctx.strokeStyle = lit > 0 ? 'rgba(190,180,200,0.5)' : 'rgba(5,4,8,0.8)';
      ctx.stroke();
    }
  }
  // drobné kamienky pri okrajoch
  ctx.fillStyle = '#3b3842';
  for (const s of shapes) {
    for (let k = 0; k < 2; k++) {
      const x = s.x + rnd();
      const y = s.y + rnd();
      if (isRock(Math.floor(x), Math.floor(y)) && rnd() < 0.7) continue;
      poly(ctx, x, y, 0.035 + rnd() * 0.03, 5, rnd() * 3);
      ctx.fill();
    }
  }
}

// Stavebné miesta: kovové platne s rohovými značkami; plošina vyvýšená so žltým lemom; ložisko s kryštálmi
function drawPlates(ctx, map, rnd, px) {
  for (const c of map.buildCells) {
    const x = c.cx;
    const y = c.cy;
    const lift = c.platform ? 0.1 : 0.04;
    const m = c.platform ? 0.04 : 0.08;
    const w = 1 - m * 2;
    // tieň
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    roundRect(ctx, x + m + lift, y + m + lift * 1.2, w, w, 0.1);
    ctx.fill();
    if (c.platform) {
      // bok vyvýšenej plošiny
      ctx.fillStyle = '#1a2230';
      roundRect(ctx, x + m + 0.03, y + m + 0.06, w, w, 0.1);
      ctx.fill();
    }
    // platňa
    roundRect(ctx, x + m, y + m, w, w, 0.1);
    const gr = ctx.createLinearGradient(x, y, x + 1, y + 1);
    gr.addColorStop(0, c.platform ? '#4f6584' : '#3d5272');
    gr.addColorStop(0.5, c.platform ? '#34465f' : MAP_COLORS.plate);
    gr.addColorStop(1, c.platform ? '#1f2a3b' : '#1a2639');
    ctx.fillStyle = gr;
    ctx.fill();
    ctx.lineWidth = Math.max(px, 0.02);
    ctx.strokeStyle = '#070b12';
    ctx.stroke();
    // svetlá hrana hore vľavo
    ctx.beginPath();
    ctx.moveTo(x + m + 0.02, y + 1 - m - 0.12);
    ctx.lineTo(x + m + 0.02, y + m + 0.1);
    ctx.quadraticCurveTo(x + m + 0.02, y + m + 0.02, x + m + 0.1, y + m + 0.02);
    ctx.lineTo(x + 1 - m - 0.12, y + m + 0.02);
    ctx.lineWidth = Math.max(px * 1.2, 0.03);
    ctx.strokeStyle = 'rgba(190,215,245,0.45)';
    ctx.stroke();
    // vnútorný štvorec a mriežka
    ctx.strokeStyle = 'rgba(8,12,20,0.55)';
    ctx.lineWidth = Math.max(px, 0.018);
    roundRect(ctx, x + 0.22, y + 0.22, 0.56, 0.56, 0.06);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + 0.5, y + 0.22);
    ctx.lineTo(x + 0.5, y + 0.78);
    ctx.moveTo(x + 0.22, y + 0.5);
    ctx.lineTo(x + 0.78, y + 0.5);
    ctx.strokeStyle = 'rgba(8,12,20,0.3)';
    ctx.stroke();
    // rohové značky
    ctx.strokeStyle = c.platform ? MAP_COLORS.hazard : MAP_COLORS.mark;
    ctx.lineWidth = Math.max(px * 1.6, 0.04);
    ctx.lineCap = 'square';
    const a = 0.14;
    const k0 = m + 0.08;
    const k1 = 1 - m - 0.08;
    ctx.beginPath();
    for (const [cx, cy, sx, sy] of [[k0, k0, 1, 1], [k1, k0, -1, 1], [k1, k1, -1, -1], [k0, k1, 1, -1]]) {
      ctx.moveTo(x + cx, y + cy + sy * a);
      ctx.lineTo(x + cx, y + cy);
      ctx.lineTo(x + cx + sx * a, y + cy);
    }
    ctx.stroke();
    ctx.lineCap = 'butt';
    if (c.platform) {
      // žltý výstražný lem
      ctx.save();
      roundRect(ctx, x + m, y + m, w, w, 0.1);
      ctx.clip();
      ctx.lineWidth = 0.07;
      ctx.strokeStyle = MAP_COLORS.hazard;
      roundRect(ctx, x + m, y + m, w, w, 0.1);
      ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      roundRect(ctx, x + m, y + m, w, w, 0.1);
      ctx.rect(x + m + 0.055, y + m + 0.055, w - 0.11, w - 0.11);
      ctx.clip('evenodd');
      ctx.strokeStyle = '#1a1608';
      ctx.lineWidth = 0.035;
      ctx.beginPath();
      for (let d = -1; d < 2; d += 0.12) {
        ctx.moveTo(x + d, y);
        ctx.lineTo(x + d + 1, y + 1);
      }
      ctx.stroke();
      ctx.restore();
      // šípka hore (vyvýšené)
      ctx.fillStyle = 'rgba(255,216,74,0.55)';
      pathPts(ctx, [x + 0.5, y + 0.3, x + 0.6, y + 0.42, x + 0.4, y + 0.42]);
      ctx.fill();
    }
    if (c.ore) drawOre(ctx, x, y, rnd);
  }
}

function crystalShape(ctx, x, y, h, w, a) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  pathPts(ctx, [0, -h, w, -h * 0.55, w * 0.8, 0, -w * 0.8, 0, -w, -h * 0.55]);
  const g = ctx.createLinearGradient(-w, -h, w, 0);
  g.addColorStop(0, '#fff2c0');
  g.addColorStop(0.45, MAP_COLORS.ore);
  g.addColorStop(1, '#7a4a0a');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = 0.012;
  ctx.strokeStyle = '#3a2404';
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -h);
  ctx.lineTo(0, 0);
  ctx.strokeStyle = 'rgba(255,255,230,0.7)';
  ctx.stroke();
  ctx.restore();
}

function drawOre(ctx, x, y, rnd) {
  const prev = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';
  glow(ctx, x + 0.2, y + 0.24, 0.3, MAP_COLORS.ore, 0.35);
  glow(ctx, x + 0.8, y + 0.78, 0.3, MAP_COLORS.ore, 0.35);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = prev;
  for (const [cx, cy, n] of [[0.2, 0.3, 3], [0.82, 0.84, 3], [0.82, 0.26, 2], [0.18, 0.86, 2]]) {
    for (let i = 0; i < n; i++) {
      crystalShape(ctx, x + cx + (i - 1) * 0.06, y + cy, 0.12 + rnd() * 0.08, 0.035, (i - (n - 1) / 2) * 0.45);
    }
  }
}

// Tunel: nad koridorom panely podlahy s mriežkou, pri vjazdoch rampa s osvetleným portálom
function drawTunnelCovers(ctx, geo, px) {
  for (const [x, y] of geo.tunnels) {
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(x + 0.06, y + 0.08, 1, 0.98);
    const gr = ctx.createLinearGradient(x, y, x + 1, y + 1);
    gr.addColorStop(0, '#2c3a52');
    gr.addColorStop(1, '#172131');
    ctx.fillStyle = gr;
    ctx.fillRect(x - 0.02, y + 0.02, 1.04, 0.96);
    // mriežka (cez ňu presvitá svetlo stroja)
    ctx.fillStyle = '#060a10';
    const horiz = geo.kindAt(x - 1, y) >= CELL.path || geo.kindAt(x + 1, y) >= CELL.path;
    for (let k = 0; k < 5; k++) {
      if (horiz) ctx.fillRect(x + 0.1 + k * 0.18, y + 0.25, 0.08, 0.5);
      else ctx.fillRect(x + 0.25, y + 0.1 + k * 0.18, 0.5, 0.08);
    }
    ctx.strokeStyle = 'rgba(160,190,230,0.3)';
    ctx.lineWidth = Math.max(px, 0.02);
    ctx.beginPath();
    ctx.moveTo(x - 0.02, y + 0.03);
    ctx.lineTo(x + 1.02, y + 0.03);
    ctx.stroke();
    ctx.strokeStyle = '#05080d';
    ctx.beginPath();
    ctx.moveTo(x - 0.02, y + 0.97);
    ctx.lineTo(x + 1.02, y + 0.97);
    ctx.stroke();
  }
  for (const r of geo.ramps) {
    // portál na hrane tunela (strana smerom k vjazdu)
    const ex = r.x + r.dx * 0.5;
    const ey = r.y + r.dy * 0.5;
    const nx = -r.dy;
    const ny = r.dx;
    // rampa: tmavnúci prechod do tunela
    const g = ctx.createLinearGradient(ex + r.dx * 0.5, ey + r.dy * 0.5, ex, ey);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.85)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(ex + nx * HW, ey + ny * HW);
    ctx.lineTo(ex - nx * HW, ey - ny * HW);
    ctx.lineTo(ex - nx * HW + r.dx * 0.5, ey - ny * HW + r.dy * 0.5);
    ctx.lineTo(ex + nx * HW + r.dx * 0.5, ey + ny * HW + r.dy * 0.5);
    ctx.closePath();
    ctx.fill();
    // rám vjazdu so žlto-čiernymi pruhmi
    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(Math.atan2(ny, nx));
    ctx.fillStyle = '#ffd84a';
    ctx.fillRect(-0.5, -0.07, 1, 0.14);
    ctx.fillStyle = '#16140a';
    for (let k = -0.5; k < 0.5; k += 0.14) {
      ctx.beginPath();
      ctx.moveTo(k, -0.07);
      ctx.lineTo(k + 0.07, -0.07);
      ctx.lineTo(k + 0.0, 0.07);
      ctx.lineTo(k - 0.07, 0.07);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = '#05070b';
    ctx.lineWidth = 0.02;
    ctx.strokeRect(-0.5, -0.07, 1, 0.14);
    ctx.restore();
    // osvetlenie vjazdu
    const prev = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = 'lighter';
    glow(ctx, ex + r.dx * 0.2 + nx * 0.36, ey + r.dy * 0.2 + ny * 0.36, 0.16, '#ffd84a', 0.6);
    glow(ctx, ex + r.dx * 0.2 - nx * 0.36, ey + r.dy * 0.2 - ny * 0.36, 0.16, '#ffd84a', 0.6);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = prev;
  }
}

// Križovatka / rázcestie: vyznačený stred
function drawJunctions(ctx, geo, px) {
  for (const j of geo.junctions) {
    ctx.save();
    ctx.translate(j.x, j.y);
    ctx.strokeStyle = j.n >= 4 ? 'rgba(255,216,74,0.75)' : 'rgba(127,200,255,0.5)';
    ctx.lineWidth = Math.max(px * 1.5, 0.035);
    ctx.setLineDash([0.07, 0.06]);
    ctx.beginPath();
    ctx.arc(0, 0, 0.27, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    if (j.n >= 4) {
      poly(ctx, 0, 0, 0.12, 4, 0);
      ctx.fillStyle = 'rgba(255,216,74,0.55)';
      ctx.fill();
    }
    ctx.restore();
  }
}

// Podstavec reaktora (statický); jadro a prstence sú animované
function drawReactorPad(ctx, map, px) {
  const rc = map.reactor;
  if (!rc) return;
  const x = rc.cx + 0.5;
  const y = rc.cy + 0.5;
  softShadow(ctx, x + 0.08, y + 0.1, 0.62, 0.62, 0.7);
  poly(ctx, x, y, 0.56, 8, Math.PI / 8);
  const g = ctx.createLinearGradient(x - 0.5, y - 0.5, x + 0.5, y + 0.5);
  g.addColorStop(0, '#5d7392');
  g.addColorStop(1, '#141c29');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = Math.max(px, 0.02);
  ctx.strokeStyle = '#05080d';
  ctx.stroke();
  poly(ctx, x, y, 0.45, 8, Math.PI / 8);
  ctx.fillStyle = '#0b121d';
  ctx.fill();
  ctx.strokeStyle = 'rgba(79,227,255,0.35)';
  ctx.stroke();
  // výstražné značky
  ctx.fillStyle = '#ffd84a';
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4;
    ctx.save();
    ctx.translate(x + Math.cos(a) * 0.5, y + Math.sin(a) * 0.5);
    ctx.rotate(a + Math.PI / 2);
    ctx.fillRect(-0.06, -0.02, 0.12, 0.04);
    ctx.restore();
  }
}

// Rám brány (statický): piliere s výstražnými pruhmi
function drawGateFrames(ctx, geo, px) {
  for (const g of geo.gates) {
    ctx.save();
    ctx.translate(g.x, g.y);
    ctx.rotate(g.a);
    // zadná stena portálu
    ctx.fillStyle = '#0a0d14';
    ctx.fillRect(-0.62, -0.5, 0.2, 1);
    for (const s of [-1, 1]) {
      softShadow(ctx, -0.32 + 0.05, s * 0.47 + 0.06, 0.24, 0.16, 0.6);
      roundRect(ctx, -0.55, s * 0.47 - 0.09, 0.5, 0.18, 0.04);
      ctx.fillStyle = '#3a4152';
      ctx.fill();
      ctx.lineWidth = 0.02;
      ctx.strokeStyle = '#05070b';
      ctx.stroke();
      ctx.save();
      roundRect(ctx, -0.53, s * 0.47 - 0.07, 0.46, 0.14, 0.03);
      ctx.clip();
      ctx.fillStyle = '#ffd84a';
      ctx.fillRect(-0.55, s * 0.47 - 0.09, 0.5, 0.18);
      ctx.fillStyle = '#17140a';
      for (let k = -0.6; k < 0; k += 0.1) {
        ctx.beginPath();
        ctx.moveTo(k, s * 0.47 - 0.1);
        ctx.lineTo(k + 0.05, s * 0.47 - 0.1);
        ctx.lineTo(k + 0.12, s * 0.47 + 0.1);
        ctx.lineTo(k + 0.07, s * 0.47 + 0.1);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }
}

// ---------------------------------------------------------------- animované časti

// Šípky v koridore plynulo bežia k reaktoru (každá hrana raz, aj keď ňou ide viac trás)
export function drawFlow(ctx, map, t) {
  const geo = mapGeo(map);
  const f0 = (t * 0.55) % 1;
  ctx.fillStyle = MAP_COLORS.arrow;
  for (let pass = 0; pass < 2; pass++) {
    const f = (f0 + pass * 0.5) % 1;
    // pri okrajoch hrany slabšie (plynulý nábeh)
    ctx.globalAlpha = 0.16 + 0.2 * Math.sin(f * Math.PI);
    ctx.beginPath();
    for (const e of geo.edges) {
      if ((f < 0.5 && e.tunA) || (f >= 0.5 && e.tunB)) continue;
      const x = e.ax + e.dx * f;
      const y = e.ay + e.dy * f;
      const nx = -e.dy;
      const ny = e.dx;
      const s = 0.13;
      ctx.moveTo(x + e.dx * s, y + e.dy * s);
      ctx.lineTo(x - e.dx * s + nx * s * 1.2, y - e.dy * s + ny * s * 1.2);
      ctx.lineTo(x - e.dx * s * 0.35, y - e.dy * s * 0.35);
      ctx.lineTo(x - e.dx * s - nx * s * 1.2, y - e.dy * s - ny * s * 1.2);
      ctx.closePath();
    }
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// Magnetické pole: pulzujúce oblúky nad koridorom
export function drawMagnets(ctx, map, px, t) {
  const geo = mapGeo(map);
  if (!geo.magnets.length) return;
  ctx.lineWidth = Math.max(px * 1.5, 0.03);
  ctx.strokeStyle = '#8fb0ff';
  for (const [x, y] of geo.magnets) {
    const horiz = geo.kindAt(x - 1, y) >= CELL.path || geo.kindAt(x + 1, y) >= CELL.path;
    for (let k = 0; k < 3; k++) {
      const f = (t * 0.8 + k / 3 + (x + y) * 0.13) % 1;
      ctx.globalAlpha = 0.75 * Math.sin(f * Math.PI);
      const bow = 0.12 + f * 0.18;
      ctx.beginPath();
      if (horiz) {
        const ax = x + 0.2 + f * 0.6;
        ctx.moveTo(ax, y + 0.06);
        ctx.quadraticCurveTo(ax + bow, y + 0.5, ax, y + 0.94);
      } else {
        const ay = y + 0.2 + f * 0.6;
        ctx.moveTo(x + 0.06, ay);
        ctx.quadraticCurveTo(x + 0.5, ay + bow, x + 0.94, ay);
      }
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  const prev = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';
  for (const [x, y] of geo.magnets) {
    glow(ctx, x + 0.5, y + 0.5, 0.55, '#4f7bff', 0.18 + 0.08 * Math.sin(t * 4 + x));
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = prev;
}

// Brána: portál s pulzujúcim červeným svetlom; zatvorená brána má zatiahnuté lamely
export function drawGate(ctx, map, gi, t, px, open, warn) {
  const g = mapGeo(map).gates[gi];
  ctx.save();
  ctx.translate(g.x, g.y);
  ctx.rotate(g.a);
  if (open) {
    const prev = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = 'lighter';
    const p = 0.6 + 0.4 * Math.sin(t * 3 + gi);
    glow(ctx, -0.42, 0, 0.8, ENEMY_COLOR, 0.35 + 0.25 * p, 0.15);
    // víriace pole portálu
    ctx.globalAlpha = 1;
    for (let i = 0; i < 3; i++) {
      const k = (t * 0.9 + i / 3) % 1;
      ctx.globalAlpha = 0.8 * (1 - k);
      ctx.strokeStyle = '#ff6a85';
      ctx.lineWidth = Math.max(px * 1.5, 0.03);
      ctx.beginPath();
      ctx.ellipse(-0.45 + k * 0.45, 0, 0.06 + k * 0.08, 0.38 - k * 0.05, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = prev;
    // svetlo na pilieroch
    for (const s of [-1, 1]) {
      ctx.fillStyle = p > 0.7 ? '#ffd0da' : ENEMY_COLOR;
      ctx.fillRect(-0.12, s * 0.47 - 0.05, 0.06, 0.1);
    }
  } else {
    // zatiahnuté lamely
    const blink = warn && Math.sin(t * 8) > 0;
    for (let i = 0; i < 6; i++) {
      const y = -0.4 + i * 0.135;
      ctx.fillStyle = i % 2 ? '#3b4456' : '#4a556a';
      ctx.fillRect(-0.5, y, 0.16, 0.12);
      ctx.fillStyle = 'rgba(200,220,255,0.25)';
      ctx.fillRect(-0.5, y, 0.16, 0.02);
    }
    for (const s of [-1, 1]) {
      ctx.fillStyle = blink ? '#ffd84a' : warn ? '#7a5a10' : '#4a5260';
      ctx.fillRect(-0.12, s * 0.47 - 0.05, 0.06, 0.1);
    }
    if (blink) {
      const prev = ctx.globalCompositeOperation;
      ctx.globalCompositeOperation = 'lighter';
      glow(ctx, -0.35, 0, 0.6, '#ffd84a', 0.35);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = prev;
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------- náhľad mapy (karta levelu, dlaždice)

export function paintMapPreview(canvas, level, cellPx) {
  const map = buildMap(level);
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  const w = MAP_W * cellPx;
  const h = MAP_H * cellPx;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr * cellPx, 0, 0, dpr * cellPx, 0, 0);
  const px = 1 / cellPx;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, MAP_W, MAP_H);
  ctx.clip();
  paintStatic(ctx, map, px);
  drawFlow(ctx, map, 0.25);
  map.gates.forEach((g, i) => drawGate(ctx, map, i, 0.3, px, g.open <= 1, false));
  const rc = map.reactor;
  if (rc) {
    const prev = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = 'lighter';
    glow(ctx, rc.cx + 0.5, rc.cy + 0.5, 0.9, '#4fe3ff', 0.8);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = prev;
    poly(ctx, rc.cx + 0.5, rc.cy + 0.5, 0.26, 6, 0);
    ctx.fillStyle = '#bff8ff';
    ctx.fill();
  }
  ctx.restore();
}
