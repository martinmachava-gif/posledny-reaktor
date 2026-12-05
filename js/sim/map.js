// Mapa levelu: mriežka 9 × 13 z dát levelu, trasy (rozvinuté po bunkách), brány, stavebné miesta.
// Bunka (cx, cy) zaberá [cx, cx+1) × [cy, cy+1), stred je (cx+0.5, cy+0.5).
// Trasa je zoznam buniek od brány po reaktor; stroj vo vzdialenosti d je medzi bunkou floor(d) a floor(d)+1
// a „stojí“ v bunke round(d) (podľa nej sa určuje magnetické pole a tunel).

import { GAME } from '../data/config.js';

export const MAP_W = 9;
export const MAP_H = 13;

export const CELL = {
  rock: 0, build: 1, platform: 2, ore: 3, path: 4, magnet: 5, tunnel: 6, gate: 7, reactor: 8,
};
const CHAR_KIND = {
  '#': CELL.rock, '.': CELL.build, '^': CELL.platform, '$': CELL.ore,
  o: CELL.path, '~': CELL.magnet, '=': CELL.tunnel, S: CELL.gate, R: CELL.reactor,
};

export const isBuildKind = (k) => k === CELL.build || k === CELL.platform || k === CELL.ore;
export const isPathKind = (k) => k >= CELL.path;

export const cKey = (cx, cy) => cy * MAP_W + cx;

// Rozvinie zoznam bodov trasy na bunky; pri chybe (šikmý úsek, prázdna trasa) vráti null
export function expandRoute(pts) {
  if (!Array.isArray(pts) || pts.length < 2) return null;
  const cells = [[pts[0][0], pts[0][1]]];
  for (let i = 1; i < pts.length; i++) {
    let [x, y] = pts[i - 1];
    const [x2, y2] = pts[i];
    if (x !== x2 && y !== y2) return null;
    const dx = Math.sign(x2 - x);
    const dy = Math.sign(y2 - y);
    while (x !== x2 || y !== y2) {
      x += dx;
      y += dy;
      cells.push([x, y]);
    }
  }
  return cells;
}

// Kontrola dát levelu: rozmer, znaky, trasy ↔ mriežka, brána a reaktor na koncoch. Vráti zoznam chýb.
export function validateLevel(level) {
  const errs = [];
  const g = level.grid;
  if (!Array.isArray(g) || g.length !== MAP_H) errs.push(`mriežka má ${g && g.length} riadkov`);
  else {
    g.forEach((row, y) => {
      if (row.length !== MAP_W) errs.push(`riadok ${y} má ${row.length} znakov`);
      for (const ch of row) if (!(ch in CHAR_KIND)) errs.push(`neznámy znak „${ch}“ v riadku ${y}`);
    });
  }
  if (errs.length) return errs;
  const at = (x, y) => (x >= 0 && y >= 0 && x < MAP_W && y < MAP_H ? g[y][x] : null);
  const onRoute = new Set();
  const gates = new Map();
  (level.routes || []).forEach((r, i) => {
    const cells = expandRoute(r.pts);
    if (!cells) {
      errs.push(`trasa ${i}: šikmý úsek alebo málo bodov`);
      return;
    }
    const [gx, gy] = cells[0];
    const [rx, ry] = cells[cells.length - 1];
    if (at(gx, gy) !== 'S') errs.push(`trasa ${i}: nezačína na bráne [${gx},${gy}]`);
    if (at(rx, ry) !== 'R') errs.push(`trasa ${i}: nekončí v reaktore [${rx},${ry}]`);
    const prev = gates.get(r.gate);
    if (prev && (prev[0] !== gx || prev[1] !== gy)) errs.push(`trasa ${i}: brána ${r.gate} má dve polohy`);
    gates.set(r.gate, [gx, gy]);
    for (const [x, y] of cells) {
      if (!at(x, y)) errs.push(`trasa ${i}: bunka [${x},${y}] mimo mapy`);
      onRoute.add(x + ',' + y);
    }
  });
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const ch = g[y][x];
      const path = isPathKind(CHAR_KIND[ch]);
      if (path && !onRoute.has(x + ',' + y)) errs.push(`znak „${ch}“ [${x},${y}] nie je na žiadnej trase`);
      if (!path && onRoute.has(x + ',' + y)) errs.push(`trasa ide cez „${ch}“ [${x},${y}]`);
    }
  }
  const gateCount = gates.size;
  for (let k = 0; k < gateCount; k++) if (!gates.has(k)) errs.push(`chýba brána ${k}`);
  if (level.gateOpen && level.gateOpen.length !== gateCount) errs.push('gateOpen nesedí s počtom brán');
  return errs;
}

const cache = new Map();

// Mapa levelu (nemenná, zdieľaná medzi hrami toho istého levelu)
export function buildMap(level) {
  const hit = cache.get(level);
  if (hit) return hit;
  const kind = new Uint8Array(MAP_W * MAP_H);
  const buildCells = [];
  let reactor = null;
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const k = CHAR_KIND[level.grid[y][x]];
      kind[cKey(x, y)] = k;
      if (isBuildKind(k)) buildCells.push({ cx: x, cy: y, kind: k, platform: k === CELL.platform, ore: k === CELL.ore });
      if (k === CELL.reactor) reactor = { cx: x, cy: y };
    }
  }
  const gates = [];
  const routes = level.routes.map((r, i) => {
    const cells = expandRoute(r.pts);
    const n = cells.length;
    const xs = new Float64Array(n);
    const ys = new Float64Array(n);
    const slow = new Float64Array(n);
    const tunnel = new Uint8Array(n);
    for (let j = 0; j < n; j++) {
      const [x, y] = cells[j];
      xs[j] = x + 0.5;
      ys[j] = y + 0.5;
      const k = kind[cKey(x, y)];
      slow[j] = k === CELL.magnet ? 1 - GAME.magnetSlow : 1;
      tunnel[j] = k === CELL.tunnel ? 1 : 0;
    }
    if (!gates[r.gate]) {
      gates[r.gate] = {
        cx: cells[0][0], cy: cells[0][1], routes: [],
        open: level.gateOpen ? level.gateOpen[r.gate] : 1,
      };
    }
    gates[r.gate].routes.push(i);
    return { id: i, gate: r.gate, cells, xs, ys, slow, tunnel, n, len: n - 1 };
  });
  const m = { level, kind, buildCells, routes, gates, reactor };
  cache.set(level, m);
  return m;
}

export function cellKind(map, cx, cy) {
  if (cx < 0 || cy < 0 || cx >= MAP_W || cy >= MAP_H) return -1;
  return map.kind[cKey(cx, cy)];
}

// Index bunky trasy, v ktorej stroj vo vzdialenosti dist práve je
export function routeCell(route, dist) {
  const i = Math.round(dist);
  return i < 0 ? 0 : i > route.len ? route.len : i;
}

// Bod na trase vo vzdialenosti dist; zapíše do out[0], out[1]
export function routePoint(route, dist, out) {
  if (dist <= 0) {
    out[0] = route.xs[0];
    out[1] = route.ys[0];
    return;
  }
  if (dist >= route.len) {
    out[0] = route.xs[route.len];
    out[1] = route.ys[route.len];
    return;
  }
  const i = Math.floor(dist);
  const t = dist - i;
  out[0] = route.xs[i] + (route.xs[i + 1] - route.xs[i]) * t;
  out[1] = route.ys[i] + (route.ys[i + 1] - route.ys[i]) * t;
}

// Je brána otvorená vo vlne `wave`?
export function gateOpenAt(gate, wave) {
  return wave >= gate.open;
}
