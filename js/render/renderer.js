// Vykresľovanie hry na Canvas. Číta stav simulácie, nič v ňom nemení (okrem pomocných „_“ polí na kreslenie,
// ktoré sa neukladajú). Kreslí sa vo svetových súradniciach (1 = bunka), texty v súradniciach obrazovky.
//
// Vrstvy odspodu: okolie (hviezdy, hmlovina), statická mapa (podlaha, skaly, koridor, platne – predkreslené),
// animovaná mapa (šípky, magnetické pole, brány), fľaky a kaluže, veže, stroje, strely a lúče, častice,
// reaktor, zásahy, náhľady, okraje obrazovky, texty.
// Výkon: statické vrstvy sa predkreslia raz (pri zmene veľkosti/priblíženia znova), žiary sú predkreslené
// prechody skladané cez 'lighter', bez shadowBlur; pri poklese pod ~45 snímok/s sa kvalita zníži.

import { ENERGY_COLORS, TOWERS } from '../data/towers.js';
import { GAME } from '../data/config.js';
import { STATUS_ORDER, REACTIONS } from '../data/reactions.js';
import { ENEMIES } from '../data/enemies.js';
import { STRIKES, STRIKE_DELAY } from '../data/strikes.js';
import { T } from '../data/texts.js';
import { MAP_W, MAP_H, cKey, gateOpenAt } from '../sim/map.js';
import { towerRange } from '../sim/modifiers.js';
import { createCamera, updateCamera, clampCamera } from './camera.js';
import {
  createEffects, updateEffects, setLowFx, emit, burst, addRing, addFlash, addBolt, addDecal, addText,
  drawDecals, drawParticles, strokeBolt, boltPoints, P,
} from './effects.js';
import {
  drawTowerBase, drawTowerHead, drawEnemyBody, drawTankPlates, drawTankBare, enemyRadius, rocketNoses,
  rocketRows, muzzleDist, ROTATES, LEVEL_SCALE, FLYING, ENEMY_COLOR, BOSS_COLOR, towerColor, TOWER_LIGHT,
} from './art.js';
import { drawTower } from './icons.js';
import { paintStatic, drawMagnets, drawFlow, drawGate, mapGeo } from './mapdraw.js';
import {
  makeCanvas, glow, softShadow, sprite, drawSprite, scaleBucket, frand, frange, roundRect, poly, mix, rgba,
} from './gfx.js';

const STATUS_COLORS = STATUS_ORDER.map((k) => ENERGY_COLORS[k]);
const DPR_MAX = 2;
const CACHE_SCALE_MAX = 170; // strop rozlíšenia statickej vrstvy (px na bunku)
const REACTION_COLOR = {
  shock: '#ffb070',
  explosion: '#ffb347',
  plasma: '#e7a0ff',
  superconductor: '#9fd8ff',
  brittle: '#c8fffa',
  corrosion: '#c4ff6a',
};

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false });
  const mq = globalThis.matchMedia ? globalThis.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const r = {
    canvas, ctx, cam: createCamera(), dpr: 1, fx: createEffects(), lowFx: false, time: 0,
    cache: null, // statická vrstva mapy
    back: null, // okolie (hviezdy) a okraje obrazovky
    perf: { t: 0, n: 0, slow: 0, fast: 0 },
    reducedMotion: !!(mq && mq.matches),
    beams: [], // orbitálne lúče
    stars: null,
    _state: null,
    _lastScale: 0,
    _scaleStable: 0,
  };
  if (mq && mq.addEventListener) mq.addEventListener('change', () => { r.reducedMotion = mq.matches; });
  return r;
}

export function resizeRenderer(r) {
  const rect = r.canvas.getBoundingClientRect();
  const dpr = Math.min(DPR_MAX, globalThis.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.height * dpr));
  if (r.canvas.width !== w) r.canvas.width = w;
  if (r.canvas.height !== h) r.canvas.height = h;
  r.dpr = dpr;
  r.cam.w = Math.max(1, rect.width);
  r.cam.h = Math.max(1, rect.height);
  clampCamera(r.cam);
}

// Sleduje výkon: pri dlhšie pomalých snímkach (< ~45/s) obmedzí efekty, pri rýchlych ich vráti
export function trackPerf(r, frameDt) {
  const p = r.perf;
  if (frameDt <= 0 || frameDt > 0.2) return; // skryté okno, prvá snímka
  p.t += frameDt;
  p.n++;
  if (p.t >= 1.5) {
    const fps = p.n / p.t;
    if (fps < 45) { p.slow++; p.fast = 0; } else if (fps > 54) { p.fast++; p.slow = 0; }
    if (!r.lowFx && p.slow >= 2) {
      r.lowFx = true;
      setLowFx(r.fx, true);
    } else if (r.lowFx && p.fast >= 4) {
      r.lowFx = false;
      setLowFx(r.fx, false);
    }
    p.t = 0;
    p.n = 0;
  }
}

export function setLowQuality(r, low) {
  r.lowFx = low;
  setLowFx(r.fx, low);
}

// Hranice mapy pre kameru (mapa má vždy 9 × 13 buniek)
export function mapBounds() {
  return { minX: 0, minY: 0, maxX: MAP_W, maxY: MAP_H };
}

export function invalidateMapCache(r) {
  r.cache = null;
}

// ---------------------------------------------------------------- statické vrstvy

const PAD = 1.6;

// Statická vrstva mapy v rozlíšení displeja. Počas priblíženia sa len natiahne a prekreslí sa,
// keď sa mierka ustáli.
function staticLayer(r, state, dt) {
  const want = Math.min(CACHE_SCALE_MAX, r.cam.zoom * r.dpr);
  if (Math.abs(want - r._lastScale) > 0.01) {
    r._lastScale = want;
    r._scaleStable = 0;
  } else r._scaleStable += dt;
  const c = r.cache;
  const sameLevel = c && c.level === state.level;
  if (sameLevel) {
    const ratio = want / c.scale;
    const close = ratio > 0.97 && ratio < 1.03;
    if (close || r._scaleStable < 0.25) return c;
  }
  const doc = globalThis.document;
  if (!doc) return null;
  const canvas = (c && c.canvas) || doc.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil((MAP_W + PAD * 2) * want));
  canvas.height = Math.max(1, Math.ceil((MAP_H + PAD * 2) * want));
  const g = canvas.getContext('2d');
  g.setTransform(want, 0, 0, want, PAD * want, PAD * want);
  g.clearRect(-PAD, -PAD, MAP_W + PAD * 2, MAP_H + PAD * 2);
  paintStatic(g, state._m, 1 / (want / r.dpr));
  r.cache = { level: state.level, canvas, scale: want };
  return r.cache;
}

// Okolie: hviezdne pole s hmlovinou (raz na veľkosť obrazovky), jemne sa hýbe
function backLayer(r) {
  const w = Math.ceil(r.cam.w * r.dpr);
  const h = Math.ceil(r.cam.h * r.dpr);
  const key = w + 'x' + h;
  if (r.back && r.back.key === key) return r.back;
  const m = Math.ceil(40 * r.dpr);
  const sky = makeCanvas(w + m * 2, h + m * 2);
  const vig = makeCanvas(w, h);
  if (!sky || !vig) return null;
  const g = sky.getContext('2d');
  const W = sky.width;
  const H = sky.height;
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#060b18');
  bg.addColorStop(0.5, '#03060d');
  bg.addColorStop(1, '#070512');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  // hmlovina
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (const [cx, cy, rad, col] of [
    [0.2, 0.25, 0.55, '40,70,160'], [0.85, 0.7, 0.6, '110,40,140'], [0.55, 0.05, 0.4, '20,110,130'], [0.1, 0.9, 0.45, '90,30,90'],
  ]) {
    const R = rad * Math.max(W, H);
    const gr = g.createRadialGradient(cx * W, cy * H, 0, cx * W, cy * H, R);
    gr.addColorStop(0, `rgba(${col},0.22)`);
    gr.addColorStop(0.5, `rgba(${col},0.08)`);
    gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
  }
  // hviezdy
  const n = Math.round((W * H) / (900 * r.dpr * r.dpr));
  for (let i = 0; i < n; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const b = rnd();
    const s = (b > 0.97 ? 1.6 : b > 0.85 ? 1.1 : 0.7) * r.dpr;
    g.fillStyle = b > 0.93 ? 'rgba(200,230,255,0.9)' : b > 0.6 ? 'rgba(170,190,230,0.55)' : 'rgba(140,160,210,0.35)';
    g.fillRect(x, y, s, s);
  }
  // okraje obrazovky tmavšie
  const v = vig.getContext('2d');
  const vg = v.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.6);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.55)');
  v.fillStyle = vg;
  v.fillRect(0, 0, w, h);
  // blikajúce hviezdy (kreslia sa živo)
  const tw = [];
  for (let i = 0; i < 26; i++) tw.push(rnd(), rnd(), rnd() * 6.28, 0.5 + rnd() * 1.5);
  r.back = { key, sky, vig, m, tw };
  return r.back;
}

// ---------------------------------------------------------------- udalosti simulácie -> efekty

export function handleEvent(r, ev) {
  const fx = r.fx;
  const low = r.lowFx;
  const state = r._state;
  switch (ev.type) {
    case 'reaction':
      reactionFx(r, ev.a, ev.x, ev.y);
      break;
    case 'kill': {
      const d = ENEMIES[ev.a];
      const rad = d ? enemyRadius(ev.a) : 0.2;
      explosion(r, ev.x, ev.y, ev.b ? 1.6 : rad * 2.4, ev.b ? 2 : rad > 0.3 ? 1 : 0.6, ev.b);
      if (ev.b) shake(r, 0.5);
      break;
    }
    case 'splash':
      addFlash(fx, ev.x, ev.y, 0.9, 0.3, ENERGY_COLORS.acid, 0.8);
      addRing(fx, ev.x, ev.y, 0.1, ev.a, 0.35, '#b5ff8a', 2);
      burst(fx, P.drip, ev.x, ev.y, low ? 4 : 12, '#8dff5a', 2.2, 0.45, 0.035, { grav: 3, drag: 0.1 });
      burst(fx, P.glow, ev.x, ev.y, low ? 2 : 6, '#7be84a', 1.4, 0.35, 0.05);
      break;
    case 'boom':
      explosion(r, ev.x, ev.y, ev.a * 1.1, 1.1, false);
      addRing(fx, ev.x, ev.y, 0.1, ev.a, 0.4, '#ffffff', 3);
      shake(r, 0.1);
      break;
    case 'spread':
      addRing(fx, ev.x, ev.y, ev.a * 0.4, ev.a * 1.1, 0.5, STATUS_COLORS[ev.b] || '#fff', 2.5, 0.12);
      burst(fx, P.glow, ev.x, ev.y, low ? 3 : 10, STATUS_COLORS[ev.b] || '#fff', 2.5, 0.4, 0.05);
      break;
    case 'pulse': {
      // rušička: rázová vlna impulzu a výboje do vypnutých veží
      addRing(fx, ev.x, ev.y, 0.3, ev.a, 0.8, '#9fd4ff', 5, 0.12);
      addRing(fx, ev.x, ev.y, 0.2, ev.a * 0.7, 0.6, '#ffffff', 2);
      addFlash(fx, ev.x, ev.y, 1.6, 0.5, '#5aa8ff', 0.9);
      if (state) {
        for (const t of state.towers) {
          const dx = t.cx + 0.5 - ev.x;
          const dy = t.cy + 0.5 - ev.y;
          if (dx * dx + dy * dy <= ev.a * ev.a) addBolt(fx, ev.x, ev.y, t.cx + 0.5, t.cy + 0.5, '#7fc0ff', 0.35, 1, 1);
        }
      }
      shake(r, 0.15);
      break;
    }
    case 'discharge': {
      // supravodič: reťaz bleskov k najbližším strojom
      if (!state) break;
      const R = REACTIONS.superconductor.radius;
      const list = [];
      for (const e of state.enemies) {
        if (e.dead || e.hidden) continue;
        const d2 = (e.x - ev.x) ** 2 + (e.y - ev.y) ** 2;
        if (d2 <= R * R && d2 > 1e-4) list.push([d2, e]);
      }
      list.sort((a, b) => a[0] - b[0]);
      let px = ev.x;
      let py = ev.y;
      for (let i = 0; i < Math.min(ev.a, list.length); i++) {
        const e = list[i][1];
        addBolt(fx, px, py, e.x, e.y, '#9fd8ff', 0.35, 1.3, 2);
        addFlash(fx, e.x, e.y, 0.5, 0.25, '#b46cff', 0.9);
        px = e.x;
        py = e.y;
      }
      addRing(fx, ev.x, ev.y, 0.2, R, 0.45, '#9fd8ff', 2);
      break;
    }
    case 'shatter':
      burst(fx, P.shard, ev.x, ev.y, low ? 6 : 16, '#d8fffb', 3.2, 0.6, 0.06, { drag: 0.2 });
      addRing(fx, ev.x, ev.y, 0.1, ev.a, 0.4, '#bffcff', 2.5);
      addFlash(fx, ev.x, ev.y, 1.0, 0.3, '#38e0d0', 0.8);
      break;
    case 'spawn':
      addRing(fx, ev.x, ev.y, 0.2, 1.3, 0.55, BOSS_COLOR, 3);
      addFlash(fx, ev.x, ev.y, 1.0, 0.4, BOSS_COLOR, 0.7);
      break;
    case 'shift': {
      const c = ENERGY_COLORS[ev.a] || '#fff';
      addRing(fx, ev.x, ev.y, 0.3, 1.4, 0.6, c, 4, 0.1);
      addFlash(fx, ev.x, ev.y, 1.4, 0.5, c, 0.9);
      burst(fx, P.glow, ev.x, ev.y, low ? 4 : 14, c, 2.6, 0.5, 0.05);
      break;
    }
    case 'leak': {
      fx.reactorFlash = 0.7;
      fx.edgeFlash = 0.8;
      shake(r, 0.4);
      if (state && state._m.reactor) {
        const rc = state._m.reactor;
        burst(fx, P.spark, rc.cx + 0.5, rc.cy + 0.5, low ? 6 : 18, '#ff8095', 4, 0.5, 0.05);
        addRing(fx, rc.cx + 0.5, rc.cy + 0.5, 0.2, 1.4, 0.5, '#ff4d6d', 4);
      }
      break;
    }
    case 'strike':
      strikeFx(r, ev.a, ev.x, ev.y);
      break;
  }
}

function shake(r, amount) {
  if (r.reducedMotion || r.lowFx) return;
  r.fx.shake = Math.max(r.fx.shake, amount);
}

// Zničenie: výbuch s úlomkami, rázová vlna a opálený fľak
function explosion(r, x, y, size, power, boss) {
  const fx = r.fx;
  const low = r.lowFx;
  addFlash(fx, x, y, size * 1.6, 0.35, '#ff9a4a', 1);
  addFlash(fx, x, y, size * 0.8, 0.18, '#ffffff', 0.9);
  burst(fx, P.fire, x, y, Math.round((low ? 4 : 12) * power), '', 2.4 * Math.sqrt(size), 0.4, size * 0.35);
  burst(fx, P.debris, x, y, Math.round((low ? 3 : 8) * power), '#4a1a26', 3.2 * Math.sqrt(size), 0.7, 0.045 + size * 0.03, { drag: 0.15 });
  burst(fx, P.debris, x, y, Math.round((low ? 1 : 4) * power), '#ff8095', 3.6 * Math.sqrt(size), 0.5, 0.035, { drag: 0.15 });
  burst(fx, P.spark, x, y, Math.round((low ? 3 : 8) * power), '#ffd6a0', 5, 0.35, 0.04);
  if (!low) burst(fx, P.smoke, x, y, Math.round(4 * power), '', 0.6, 1.1, size * 0.45);
  addRing(fx, x, y, size * 0.2, size * 1.5, 0.4, boss ? BOSS_COLOR : '#ffc08a', boss ? 5 : 2.5);
  addDecal(fx, x, y, size * 0.9, boss ? 10 : 6);
}

// Reakcie: každá má vlastný výrazný efekt a názov
function reactionFx(r, id, x, y) {
  const fx = r.fx;
  const low = r.lowFx;
  const c = REACTION_COLOR[id] || '#fff';
  addText(fx, x, y, T.reactions[id].name, c, true);
  switch (id) {
    case 'shock':
      // praskanie a para
      for (let i = 0; i < (low ? 3 : 6); i++) {
        const a = frand() * Math.PI * 2;
        const l = 0.35 + frand() * 0.3;
        addBolt(fx, x, y, x + Math.cos(a) * l, y + Math.sin(a) * l, i % 2 ? '#ffb070' : '#bff8ff', 0.4, 0.7, 0);
      }
      addRing(fx, x, y, 0.1, 0.7, 0.45, '#ffd0a0', 2.5);
      burst(fx, P.steam, x, y, low ? 4 : 12, '', 0.9, 1.1, 0.14, { grav: -0.6 });
      burst(fx, P.debris, x, y, low ? 2 : 6, '#c98a95', 2.5, 0.8, 0.06, { drag: 0.2 });
      addFlash(fx, x, y, 1.1, 0.45, '#ffb070', 1);
      break;
    case 'explosion':
      // ohnivá guľa
      addFlash(fx, x, y, 2.6, 0.55, '#ff8a2a', 1);
      addFlash(fx, x, y, 1.3, 0.3, '#fff2c0', 1);
      burst(fx, P.fire, x, y, low ? 10 : 28, '', 3.4, 0.6, 0.32);
      if (!low) burst(fx, P.smoke, x, y, 8, '', 1.2, 1.5, 0.35);
      addRing(fx, x, y, 0.2, REACTIONS.explosion.radius, 0.45, '#ffcf7a', 4, 0.18);
      addDecal(fx, x, y, 1.1, 8);
      shake(r, 0.18);
      break;
    case 'plasma':
      // fialovobiely záblesk
      addFlash(fx, x, y, 2.0, 0.55, '#c68bff', 1);
      addFlash(fx, x, y, 1.0, 0.3, '#ffffff', 1);
      addRing(fx, x, y, 0.1, 1.1, 0.5, '#f0d0ff', 3, 0.18);
      for (let i = 0; i < (low ? 2 : 5); i++) {
        const a = frand() * Math.PI * 2;
        addBolt(fx, x, y, x + Math.cos(a) * 0.6, y + Math.sin(a) * 0.6, '#e7a0ff', 0.3, 0.8, 0);
      }
      burst(fx, P.spark, x, y, low ? 6 : 18, '#e7a0ff', 4.5, 0.4, 0.05);
      break;
    case 'superconductor':
      addFlash(fx, x, y, 1.5, 0.5, '#9fd8ff', 1);
      addRing(fx, x, y, 0.1, 0.9, 0.45, '#c8ecff', 3, 0.12);
      burst(fx, P.spark, x, y, low ? 4 : 12, '#c8ecff', 4, 0.4, 0.04);
      break;
    case 'brittle':
      // ľadové črepy
      burst(fx, P.shard, x, y, low ? 5 : 16, '#e0fffc', 2.6, 0.9, 0.07, { drag: 0.25 });
      addRing(fx, x, y, 0.1, 0.85, 0.55, '#c8fffa', 3, 0.15);
      addFlash(fx, x, y, 1.1, 0.45, '#38e0d0', 0.9);
      break;
    case 'corrosion':
      // zelená hmla
      for (let i = 0; i < (low ? 3 : 9); i++) {
        emit(fx, P.glow, x + frange(-0.2, 0.2), y + frange(-0.2, 0.2), frange(-0.4, 0.4), frange(-0.4, 0.2), frange(0.8, 1.4), frange(0.08, 0.14), '#7be84a', { grow: 0.2, drag: 0.3 });
      }
      burst(fx, P.drip, x, y, low ? 2 : 6, '#a8ff6a', 1.2, 0.6, 0.03, { grav: 2.5 });
      addRing(fx, x, y, 0.1, 0.7, 0.5, '#c4ff6a', 2);
      break;
  }
}

// Orbitálne zásahy: Termo úder = lúč zhora, dopad, rázová vlna, otras; Kryo impulz = ľadový prstenec s kryštálmi
function strikeFx(r, kind, x, y) {
  const fx = r.fx;
  const low = r.lowFx;
  const def = STRIKES[kind];
  if (kind === 'thermo') {
    r.beams.push({ x, y, t: 0, life: 0.5 });
    addFlash(fx, x, y, def.radius * 2.4, 0.6, '#ff8a2a', 1);
    addFlash(fx, x, y, def.radius * 1.1, 0.3, '#fff2c0', 1);
    addRing(fx, x, y, 0.2, def.radius * 1.5, 0.55, '#ffd27a', 5, 0.15);
    addRing(fx, x, y, 0.1, def.radius, 0.35, '#ffffff', 2);
    burst(fx, P.fire, x, y, low ? 10 : 30, '', 3.6, 0.6, 0.3);
    burst(fx, P.spark, x, y, low ? 6 : 18, '#ffe0a0', 6, 0.4, 0.05);
    burst(fx, P.debris, x, y, low ? 3 : 10, '#3a2a20', 3.5, 0.8, 0.05);
    if (!low) burst(fx, P.smoke, x, y, 8, '', 1.4, 1.6, 0.4);
    addDecal(fx, x, y, def.radius * 1.1, 9);
    shake(r, 0.35);
  } else {
    addRing(fx, x, y, 0.2, def.radius, 0.7, '#c8fffa', 6, 0.2);
    addRing(fx, x, y, 0.1, def.radius * 1.25, 0.9, '#38e0d0', 2);
    addFlash(fx, x, y, def.radius * 2, 0.6, '#38e0d0', 0.9);
    // kryštály na prstenci
    const n = low ? 8 : 18;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + frand() * 0.2;
      const rr = def.radius * (0.75 + frand() * 0.25);
      emit(fx, P.shard, x + Math.cos(a) * rr * 0.3, y + Math.sin(a) * rr * 0.3, Math.cos(a) * rr * 2.2, Math.sin(a) * rr * 2.2, 0.9, 0.07 + frand() * 0.04, '#e8fffd', { drag: 0.02 });
    }
    burst(fx, P.steam, x, y, low ? 4 : 14, '', 1.6, 1.3, 0.2, { grav: -0.2 });
    shake(r, 0.12);
  }
}

// ---------------------------------------------------------------- kreslenie

// view: { buildType, preview: {cx, cy, type, ok, platform, armed}, selectedTower, aim, menu, hover, rangeNext }
export function draw(r, state, view, alpha, dt) {
  const { ctx, cam } = r;
  r.time += dt;
  r._state = state;
  if (!cam.bounds) cam.bounds = { minX: -1, minY: -1, maxX: MAP_W + 1, maxY: MAP_H + 1 };
  updateCamera(cam, dt);
  updateEffects(r.fx, dt);
  const dpr = r.dpr;
  const t = r.time;

  // 1) okolie
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  const back = backLayer(r);
  if (back) {
    const dx = Math.sin(t * 0.05) * back.m * 0.8 - back.m;
    const dy = Math.cos(t * 0.037) * back.m * 0.8 - back.m;
    ctx.drawImage(back.sky, Math.round(dx), Math.round(dy));
    // blikajúce hviezdy
    const tw = back.tw;
    ctx.fillStyle = '#e8f4ff';
    for (let i = 0; i < tw.length; i += 4) {
      const a = 0.5 + 0.5 * Math.sin(t * tw[i + 3] + tw[i + 2]);
      ctx.globalAlpha = a * 0.8;
      const s = (1 + a) * dpr;
      ctx.fillRect(tw[i] * cam.w * dpr + dx, tw[i + 1] * cam.h * dpr + dy, s, s);
    }
    ctx.globalAlpha = 1;
  } else {
    ctx.fillStyle = '#03050a';
    ctx.fillRect(0, 0, r.canvas.width, r.canvas.height);
  }
  if (!state || !state._m) return;

  const z = cam.zoom;
  let sx = 0;
  let sy = 0;
  if (r.fx.shake > 0 && !r.lowFx && !r.reducedMotion) {
    const k = Math.min(1, r.fx.shake);
    sx = (frand() - 0.5) * 14 * k;
    sy = (frand() - 0.5) * 14 * k;
  }
  const ox = cam.w / 2 - cam.x * z + sx;
  const oy = cam.h / 2 - cam.y * z + sy;
  const px = 1 / z;
  const view0 = {
    x0: cam.x - cam.w / 2 / z - 1, y0: cam.y - cam.h / 2 / z - 1,
    x1: cam.x + cam.w / 2 / z + 1, y1: cam.y + cam.h / 2 / z + 1,
  };
  const map = state._m;
  const S = scaleBucket(z * dpr);

  // 2) statická mapa
  const layer = staticLayer(r, state, dt);
  if (layer) {
    const k = (z * dpr) / layer.scale;
    ctx.drawImage(layer.canvas, Math.round((ox - PAD * z) * dpr), Math.round((oy - PAD * z) * dpr),
      layer.canvas.width * k, layer.canvas.height * k);
  }
  ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * ox, dpr * oy);
  if (!layer) paintStatic(ctx, map, px);

  // 3) animovaná mapa
  drawFlow(ctx, map, t);
  drawMagnets(ctx, map, px, t);
  const nextWave = state.wave + 1;
  map.gates.forEach((g, i) => {
    const open = state.wave > 0 ? gateOpenAt(g, state.wave) : gateOpenAt(g, 1);
    drawGate(ctx, map, i, t, px, open, !open && gateOpenAt(g, nextWave));
  });

  // 4) zem: fľaky, kaluže, stavebné miesta, dosah
  drawDecals(ctx, r.fx);
  drawPuddles(r, ctx, state, t);
  if (!view.aim && !(state.phase === 'won' || state.phase === 'lost')) drawBuildCells(ctx, state, view, t, px);
  drawRanges(ctx, state, view, t, px);

  // 5) reaktor, veže, stroje
  drawReactor(r, ctx, state, t, px, dt);
  drawTowers(r, ctx, state, view, t, px, S, dt);
  drawEnemies(r, ctx, state, alpha, t, px, view0, S, dt);
  drawProjectiles(r, ctx, state, alpha, px, dt);
  drawShots(r, ctx, state, t, px);

  // 6) častice, lúče, zásahy
  drawParticles(ctx, r.fx, px);
  drawImpacts(ctx, state, alpha, t, px, view0);
  drawBeams(r, ctx, dt, view0, px);
  if (view.preview) drawPreview(ctx, state, view, t, px);
  if (view.aim) drawAimFrame(ctx, view, t, px);

  // 7) okraje obrazovky a texty
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  if (back) ctx.drawImage(back.vig, 0, 0);
  if (r.fx.edgeFlash > 0) drawEdgeFlash(r, ctx);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawGateLabels(ctx, state, cam, ox, oy, z);
  drawTexts(r, ctx, ox, oy, z);
}

function lighter(ctx) {
  ctx.globalCompositeOperation = 'lighter';
}
function normal(ctx) {
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
}

// Pri úniku okraje obrazovky bliknú načerveno
function drawEdgeFlash(r, ctx) {
  const w = r.canvas.width;
  const h = r.canvas.height;
  const k = Math.min(1, r.fx.edgeFlash / 0.8);
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) * 0.55);
  g.addColorStop(0, 'rgba(255,40,70,0)');
  g.addColorStop(1, `rgba(255,40,70,${0.55 * k})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

// ---------------------------------------------------------------- reaktor

function drawReactor(r, ctx, state, t, px, dt) {
  const rc = state._m.reactor;
  if (!rc) return;
  const x = rc.cx + 0.5;
  const y = rc.cy + 0.5;
  const ratio = Math.max(0, state.integrity) / GAME.integrity;
  // tyrkysová -> žltá -> červená
  const col = ratio > 0.6 ? mix('#4fe3ff', '#9ff0d0', (1 - ratio) / 0.4 * 0.6)
    : ratio > 0.3 ? mix('#ffd84a', '#9ff0d0', (ratio - 0.3) / 0.3) : mix('#ff3355', '#ffd84a', ratio / 0.3);
  const flash = r.fx.reactorFlash;
  const pulse = 0.5 + 0.5 * Math.sin(t * (2.2 + (1 - ratio) * 4));
  lighter(ctx);
  glow(ctx, x, y, 1.5 + 0.15 * pulse, flash > 0 ? '#ff3355' : col, 0.45 + 0.2 * pulse + flash, 0.2);
  normal(ctx);
  // rotujúce prstence
  ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const rad = 0.24 + i * 0.075;
    const sp = (i % 2 ? -1 : 1) * (0.8 + i * 0.5) * (1 + (1 - ratio));
    const a0 = t * sp + i;
    ctx.strokeStyle = i === 1 ? '#d8f6ff' : col;
    ctx.globalAlpha = 0.85 - i * 0.18;
    ctx.lineWidth = Math.max(px * 2, 0.035);
    for (let k = 0; k < 3; k++) {
      const a = a0 + (k * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.arc(x, y, rad, a, a + 1.3);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  ctx.lineCap = 'butt';
  // jadro
  const cr = 0.15 + 0.03 * pulse;
  const g = ctx.createRadialGradient(x - cr * 0.3, y - cr * 0.3, cr * 0.1, x, y, cr);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.5, col);
  g.addColorStop(1, mix(col, '#000000', 0.5));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, cr, 0, Math.PI * 2);
  ctx.fill();
  lighter(ctx);
  glow(ctx, x, y, 0.5, col, 0.8, 0.3);
  normal(ctx);
  // iskrenie pri nízkej integrite
  if (ratio < 0.5 && frand() < dt * (1 - ratio) * 14) {
    const a = frand() * Math.PI * 2;
    emit(r.fx, P.spark, x + Math.cos(a) * 0.3, y + Math.sin(a) * 0.3, Math.cos(a) * 3, Math.sin(a) * 3, 0.3, 0.04, ratio < 0.3 ? '#ff8095' : '#ffe08a');
  }
}

function drawGateLabels(ctx, state, cam, ox, oy, z) {
  const map = state._m;
  if (map.gates.length < 2) return;
  ctx.font = '800 12px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < map.gates.length; i++) {
    const g = map.gates[i];
    const lx = g.cx + (g.cx < MAP_W / 2 ? 0.95 : 0.05);
    const ly = g.cy + (g.cy < MAP_H / 2 ? 0.95 : 0.05);
    const x = lx * z + ox;
    const y = ly * z + oy;
    if (x < -20 || y < -20 || x > cam.w + 20 || y > cam.h + 20) continue;
    ctx.fillStyle = 'rgba(40,8,18,0.92)';
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = ENEMY_COLOR;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#ffd0da';
    ctx.fillText(T.gateLetter(i), x, y + 0.5);
  }
}

function cellCorners(ctx, cx, cy, inset, a) {
  const x0 = cx + inset;
  const y0 = cy + inset;
  const x1 = cx + 1 - inset;
  const y1 = cy + 1 - inset;
  ctx.moveTo(x0, y0 + a); ctx.lineTo(x0, y0); ctx.lineTo(x0 + a, y0);
  ctx.moveTo(x1 - a, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + a);
  ctx.moveTo(x1, y1 - a); ctx.lineTo(x1, y1); ctx.lineTo(x1 - a, y1);
  ctx.moveTo(x0 + a, y1); ctx.lineTo(x0, y1); ctx.lineTo(x0, y1 - a);
}

// Voľné stavebné miesta: stále jemne zvýraznené rohmi, pri vybranej karte veže svietia v jej farbe,
// miesto pod myšou a miesto s otvorenou ponukou výraznejšie
function drawBuildCells(ctx, state, view, t, px) {
  const sel = view.buildType;
  const col = sel ? (TOWER_LIGHT[sel] || towerColor(sel)) : '#4fe3ff';
  const p = 0.5 + 0.5 * Math.sin(t * 4);
  const occ = state._towerAt;
  if (sel) {
    lighter(ctx);
    for (const c of state._m.buildCells) {
      if (occ.has(cKey(c.cx, c.cy))) continue;
      glow(ctx, c.cx + 0.5, c.cy + 0.5, 0.7, col, 0.25 + 0.2 * p, 0.5);
    }
    normal(ctx);
  }
  ctx.strokeStyle = col;
  ctx.lineWidth = Math.max((sel ? 2 : 1.5) * px, 0.035);
  ctx.globalAlpha = sel ? 0.6 + 0.35 * p : 0.32 + 0.08 * p;
  ctx.beginPath();
  for (const c of state._m.buildCells) {
    if (occ.has(cKey(c.cx, c.cy))) continue;
    cellCorners(ctx, c.cx, c.cy, 0.1, 0.18);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
  // miesto pod myšou (voľné alebo s vežou) a miesto s otvorenou ponukou
  const marks = [];
  const h = view.hover;
  if (h && !view.preview) {
    const free = state._m.buildCells.some((c) => c.cx === h.cx && c.cy === h.cy) && !occ.has(cKey(h.cx, h.cy));
    if (free || occ.has(cKey(h.cx, h.cy))) marks.push([h.cx, h.cy, free ? 0.85 : 0.55]);
  }
  const m = view.menu;
  if (m && m.kind === 'build') marks.push([m.cx, m.cy, 1]);
  for (const [cx, cy, k] of marks) {
    ctx.globalAlpha = 0.14 * k;
    ctx.fillStyle = col;
    roundRect(ctx, cx + 0.06, cy + 0.06, 0.88, 0.88, 0.12);
    ctx.fill();
    ctx.globalAlpha = k;
    ctx.strokeStyle = m && m.kind === 'build' && m.cx === cx && m.cy === cy ? '#ffffff' : col;
    ctx.lineWidth = Math.max(2.5 * px, 0.05);
    ctx.beginPath();
    cellCorners(ctx, cx, cy, 0.04, 0.26);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

// Kaluže kyseliny: zelená bublajúca škvrna
function drawPuddles(r, ctx, state, t) {
  for (const p of state.puddles) {
    const k = Math.max(0, Math.min(1, p.t / p.T));
    const seed = p.x * 7.3 + p.y * 3.1;
    ctx.globalAlpha = 0.18 + 0.32 * k;
    ctx.fillStyle = '#2f7a1a';
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = seed + i * 1.3;
      const rr = p.r * (0.45 + 0.12 * Math.sin(a * 3));
      ctx.moveTo(p.x + Math.cos(a) * p.r * 0.35 + rr, p.y + Math.sin(a) * p.r * 0.35);
      ctx.arc(p.x + Math.cos(a) * p.r * 0.35, p.y + Math.sin(a) * p.r * 0.35, rr, 0, Math.PI * 2);
    }
    ctx.fill();
    lighter(ctx);
    glow(ctx, p.x, p.y, p.r * 1.1, '#7be84a', 0.35 * k, 0.5);
    normal(ctx);
    // bubliny
    ctx.strokeStyle = '#c8ff9a';
    ctx.lineWidth = 0.015;
    for (let i = 0; i < 4; i++) {
      const ph = (t * 1.3 + i * 0.27 + seed) % 1;
      const a = seed * 3 + i * 2.1;
      ctx.globalAlpha = (1 - ph) * k * 0.9;
      ctx.beginPath();
      ctx.arc(p.x + Math.cos(a) * p.r * 0.45, p.y + Math.sin(a) * p.r * 0.45, 0.02 + ph * 0.05, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}

function rangeCircle(ctx, x, y, r, col, px, t, dashed) {
  ctx.globalAlpha = 0.1;
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = col;
  ctx.lineWidth = Math.max(2 * px, 0.035);
  ctx.globalAlpha = 0.9;
  ctx.setLineDash(dashed ? [0.12, 0.1] : [0.35, 0.12]);
  ctx.lineDashOffset = -t * 0.3;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
  ctx.globalAlpha = 1;
}

function drawRanges(ctx, state, view, t, px) {
  // dosah po vylepšení (myš nad „Vylepšiť“)
  const rn = view.rangeNext;
  if (rn) rangeCircle(ctx, rn.cx + 0.5, rn.cy + 0.5, rn.r, '#ffffff', px, t, true);
  for (const tw of state.towers) {
    if (tw.id !== view.selectedTower || !tw._s) continue;
    const col = TOWER_LIGHT[tw.type];
    rangeCircle(ctx, tw.cx + 0.5, tw.cy + 0.5, tw._s.range, col, px, t, false);
    if (tw._s.minRange > 0) rangeCircle(ctx, tw.cx + 0.5, tw.cy + 0.5, tw._s.minRange, '#ff4d6d', px, t, true);
  }
}

// ---------------------------------------------------------------- veže

function baseSprite(type, level, S) {
  return sprite('tb:' + type + level, 0.62, S, (g) => drawTowerBase(g, type, level));
}
function headSprite(type, level, S, variant = '') {
  return sprite('th:' + type + level, 0.66, S, (g) => drawTowerHead(g, type, level), variant);
}

function drawTowers(r, ctx, state, view, t, px, S, dt) {
  const towers = state.towers;
  // tiene a základne
  for (const tw of towers) {
    const x = tw.cx + 0.5;
    const y = tw.cy + 0.5;
    softShadow(ctx, x + 0.08, y + 0.11, 0.5 + tw.level * 0.03, 0.46 + tw.level * 0.03, 0.55);
    drawSprite(ctx, baseSprite(tw.type, tw.level, S), x, y, 0);
  }
  // zosilňovač: pulzy k vežiam, ktoré zrýchľuje
  for (const tw of towers) {
    if (tw.type !== 'amp' || tw.disabled > 0) continue;
    const x = tw.cx + 0.5;
    const y = tw.cy + 0.5;
    lighter(ctx);
    for (const o of towers) {
      if (!o._amps || !o._amps.includes(tw)) continue;
      const tx = o.cx + 0.5;
      const ty = o.cy + 0.5;
      ctx.strokeStyle = '#ffd84a';
      ctx.lineWidth = Math.max(px, 0.02);
      ctx.globalAlpha = 0.18;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      for (let k = 0; k < 2; k++) {
        const f = (t * 0.9 + k * 0.5 + tw.id * 0.17) % 1;
        glow(ctx, x + (tx - x) * f, y + (ty - y) * f, 0.13, '#ffd84a', 0.8 * Math.sin(f * Math.PI));
      }
    }
    // rozpínajúce sa vlny antény
    normal(ctx);
    const R = tw._s ? tw._s.range : 1.5;
    ctx.strokeStyle = '#ffd84a';
    ctx.lineWidth = Math.max(px * 1.2, 0.02);
    for (let k = 0; k < 2; k++) {
      const f = (t * 0.45 + k * 0.5 + tw.id * 0.31) % 1;
      ctx.globalAlpha = 0.35 * (1 - f);
      ctx.beginPath();
      ctx.arc(x, y, 0.3 + f * (R - 0.3), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  // hlavy
  for (const tw of towers) {
    const x = tw.cx + 0.5;
    const y = tw.cy + 0.5;
    // nový výstrel: záblesk sa obnovil
    const lf = tw._lf === undefined ? tw.flash : tw._lf;
    if (tw.flash > lf + 1e-4 && tw.disabled <= 0) onTowerFire(r, tw);
    tw._lf = tw.flash;
    const rot = ROTATES[tw.type];
    const ang = rot ? tw.angle : 0;
    const kick = tw.disabled <= 0 && tw.flash > 0 ? Math.min(1, tw.flash / 0.12) : 0;
    const recoil = (tw.type === 'gun' ? 0.05 : tw.type === 'acid' ? 0.07 : tw.type === 'rocket' ? 0.04 : 0.015) * kick;
    const hx = x - Math.cos(ang) * recoil;
    const hy = y - Math.sin(ang) * recoil;
    // tieň hlavy na základni
    drawSprite(ctx, headSprite(tw.type, tw.level, S, 'shadow'), hx + 0.05, hy + 0.07, ang, 0.4);
    drawSprite(ctx, headSprite(tw.type, tw.level, S), hx, hy, ang);
    if (tw.type === 'rocket') {
      const rows = rocketRows(tw.level);
      const iv = tw._s && tw._s.interval ? tw._s.interval : 2.5;
      const loaded = tw.cd > 0 ? Math.floor(rows * (1 - Math.min(1, tw.cd / iv))) : rows;
      ctx.translate(hx, hy);
      ctx.rotate(ang);
      rocketNoses(ctx, tw.level, loaded);
      ctx.rotate(-ang);
      ctx.translate(-hx, -hy);
    }
    drawTowerLive(r, ctx, tw, x, y, t, px);
    if (tw.disabled > 0) {
      // vypnutá rušičkou: modrý šum
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = '#0a1426';
      ctx.beginPath();
      ctx.arc(x, y, 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      lighter(ctx);
      for (let k = 0; k < 2; k++) {
        const a = frand() * Math.PI * 2;
        strokeBolt(ctx, boltPoints(x + Math.cos(a) * 0.35, y + Math.sin(a) * 0.35, x + Math.cos(a + 2) * 0.3, y + Math.sin(a + 2) * 0.3, 0.3), '#7fc0ff', Math.max(px * 1.5, 0.025), 0.8);
      }
      normal(ctx);
    }
    if (tw.id === view.selectedTower) {
      const s = 0.5 + 0.03 * Math.sin(t * 5);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(2 * px, 0.035);
      const a = 0.16;
      ctx.beginPath();
      for (const [cx, cy, sx, sy] of [[-1, -1, 1, 1], [1, -1, -1, 1], [1, 1, -1, -1], [-1, 1, 1, -1]]) {
        ctx.moveTo(x + cx * s, y + cy * s + sy * a);
        ctx.lineTo(x + cx * s, y + cy * s);
        ctx.lineTo(x + cx * s + sx * a, y + cy * s);
      }
      ctx.stroke();
    }
  }
}

// Živé časti veží: svetlo energie, iskrenie cievky, otáčanie antény, plameň zapaľovača
function drawTowerLive(r, ctx, tw, x, y, t, px) {
  if (tw.disabled > 0) return;
  const col = TOWER_LIGHT[tw.type];
  const k = LEVEL_SCALE[tw.level - 1];
  lighter(ctx);
  switch (tw.type) {
    case 'arc': {
      const p = 0.6 + 0.4 * Math.sin(t * 7 + tw.id);
      glow(ctx, x, y, 0.32 * k, col, 0.55 + 0.3 * p + (tw.flash > 0 ? 0.5 : 0));
      if (frand() < 0.5) {
        const a = frand() * Math.PI * 2;
        const a2 = a + frange(0.6, 1.4);
        const R = 0.24 * k;
        strokeBolt(ctx, boltPoints(x + Math.cos(a) * R, y + Math.sin(a) * R, x + Math.cos(a2) * R, y + Math.sin(a2) * R, 0.5), '#e7c8ff', Math.max(px * 1.4, 0.02), 0.9);
      }
      break;
    }
    case 'amp': {
      const p = 0.5 + 0.5 * Math.sin(t * 6 + tw.id);
      glow(ctx, x, y, 0.2, col, 0.5 + 0.5 * p);
      normal(ctx);
      // otáčajúce sa ramená antény
      const rot = t * 1.6 + tw.id;
      ctx.strokeStyle = '#ffe9a0';
      ctx.lineWidth = Math.max(px * 1.6, 0.03);
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = rot + (i * Math.PI * 2) / 3;
        ctx.moveTo(x + Math.cos(a) * 0.07, y + Math.sin(a) * 0.07);
        ctx.lineTo(x + Math.cos(a) * 0.26 * k, y + Math.sin(a) * 0.26 * k);
      }
      ctx.stroke();
      ctx.fillStyle = p > 0.8 ? '#ffffff' : '#ffd84a';
      ctx.beginPath();
      ctx.arc(x, y, 0.045, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    case 'cryo': {
      const md = muzzleDist('cryo', tw.level) * 0.6;
      glow(ctx, x + Math.cos(tw.angle) * md, y + Math.sin(tw.angle) * md, 0.22 * k, col, 0.45 + 0.2 * Math.sin(t * 3 + tw.id));
      break;
    }
    case 'flame': {
      const md = muzzleDist('flame', tw.level);
      glow(ctx, x + Math.cos(tw.angle) * md, y + Math.sin(tw.angle) * md, 0.08, '#ffb060', 0.6 + 0.3 * Math.sin(t * 20 + tw.id));
      break;
    }
    case 'acid':
      glow(ctx, x + Math.cos(tw.angle) * 0.3 * k, y + Math.sin(tw.angle) * 0.3 * k, 0.12, col, 0.5);
      break;
    default:
      break;
  }
  normal(ctx);
}

// Efekt pri výstrele veže (zo zmeny tw.flash; simulácia sa nemení)
function onTowerFire(r, tw) {
  const fx = r.fx;
  const low = r.lowFx;
  const x = tw.cx + 0.5;
  const y = tw.cy + 0.5;
  const ca = Math.cos(tw.angle);
  const sa = Math.sin(tw.angle);
  const md = muzzleDist(tw.type, tw.level);
  const mx = x + ca * md;
  const my = y + sa * md;
  switch (tw.type) {
    case 'gun': {
      tw._alt = !tw._alt;
      const k = LEVEL_SCALE[tw.level - 1];
      const off = (tw.level === 3 ? (tw._alt ? 0.04 : -0.04) : tw._alt ? 0.055 : -0.055) * k;
      const bx = mx - sa * off;
      const by = my + ca * off;
      addFlash(fx, bx + ca * 0.06, by + sa * 0.06, 0.22, 0.07, '#ffe2a8', 1);
      // svetelná stopa strely
      const dx = tw.ax - bx;
      const dy = tw.ay - by;
      const d = Math.hypot(dx, dy) || 1;
      emit(fx, P.spark, bx, by, (dx / d) * 22, (dy / d) * 22, Math.min(0.12, d / 22), 0.05, '#fff0c8', { drag: 1 });
      burst(fx, P.spark, tw.ax, tw.ay, low ? 1 : 3, '#ffd9a0', 2.5, 0.15, 0.03);
      break;
    }
    case 'flame': {
      const range = tw._s ? tw._s.range : 1.7;
      const n = low ? 4 : 9;
      for (let i = 0; i < n; i++) {
        const a = tw.angle + frange(-0.42, 0.42) * (0.6 + frand() * 0.4);
        const v = (range / 0.38) * frange(0.65, 1.05);
        emit(fx, P.fire, mx, my, Math.cos(a) * v, Math.sin(a) * v, frange(0.3, 0.42), frange(0.07, 0.11), '', { drag: 0.5, grow: 0.3 });
      }
      if (!low && frand() < 0.6) {
        const a = tw.angle + frange(-0.3, 0.3);
        emit(fx, P.smoke, mx + Math.cos(a) * range * 0.8, my + Math.sin(a) * range * 0.8, Math.cos(a) * 0.6, Math.sin(a) * 0.6, 0.9, 0.12, '', { grav: -0.3 });
      }
      break;
    }
    case 'cryo':
      emit(fx, P.steam, tw.ax + frange(-0.1, 0.1), tw.ay + frange(-0.1, 0.1), frange(-0.3, 0.3), frange(-0.3, 0.1), 0.7, 0.08, '');
      burst(fx, P.glow, tw.ax, tw.ay, low ? 1 : 3, '#bffcff', 1.2, 0.35, 0.03);
      break;
    case 'arc': {
      const ch = tw._chain;
      if (!ch || !tw.chainN) break;
      let lx = x;
      let ly = y;
      for (let i = 0; i < tw.chainN; i++) {
        const nx = ch[i * 2];
        const ny = ch[i * 2 + 1];
        addBolt(fx, lx, ly, nx, ny, '#c68bff', 0.16, i === 0 ? 1.2 : 0.9, low ? 0 : 2);
        burst(fx, P.spark, nx, ny, low ? 1 : 4, '#e7c8ff', 3, 0.2, 0.03);
        lx = nx;
        ly = ny;
      }
      addFlash(fx, x, y, 0.5, 0.15, '#c68bff', 1);
      break;
    }
    case 'acid':
      addFlash(fx, mx, my, 0.3, 0.12, '#9dff6a', 0.9);
      if (!low) emit(fx, P.smoke, mx, my, ca * 0.4, sa * 0.4, 0.6, 0.1, '');
      break;
    case 'rocket':
      addFlash(fx, mx, my, 0.35, 0.12, '#ffb070', 1);
      emit(fx, P.smoke, x - ca * 0.25, y - sa * 0.25, -ca * 0.8, -sa * 0.8, 0.8, 0.12, '');
      break;
  }
}

// Lúče počas výstrelu (kryo lúč, svetelné stopy guľometu)
function drawShots(r, ctx, state, t, px) {
  lighter(ctx);
  for (const tw of state.towers) {
    if (tw.flash <= 0 || tw.disabled > 0) continue;
    const k = Math.min(1, tw.flash / 0.12);
    if (tw.type === 'cryo') {
      const x = tw.cx + 0.5;
      const y = tw.cy + 0.5;
      const md = muzzleDist('cryo', tw.level);
      const x0 = x + Math.cos(tw.angle) * md;
      const y0 = y + Math.sin(tw.angle) * md;
      const dx = tw.ax - x0;
      const dy = tw.ay - y0;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      // vlniaci sa mrazivý lúč
      for (const [w, c, a] of [[0.16, '#38e0d0', 0.35], [0.07, '#9ffcf2', 0.7], [0.025, '#ffffff', 0.95]]) {
        ctx.strokeStyle = c;
        ctx.globalAlpha = a * k;
        ctx.lineWidth = Math.max(px, w);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        const n = 8;
        for (let i = 1; i <= n; i++) {
          const f = i / n;
          const off = Math.sin(f * 9 - t * 30 + tw.id) * 0.03 * Math.sin(f * Math.PI);
          ctx.lineTo(x0 + dx * f + nx * off, y0 + dy * f + ny * off);
        }
        ctx.stroke();
      }
      glow(ctx, tw.ax, tw.ay, 0.35, '#38e0d0', 0.8 * k);
      glow(ctx, x0, y0, 0.2, '#bffcff', 0.9 * k);
    } else if (tw.type === 'flame') {
      const md = muzzleDist('flame', tw.level);
      glow(ctx, tw.cx + 0.5 + Math.cos(tw.angle) * md, tw.cy + 0.5 + Math.sin(tw.angle) * md, 0.3, '#ffb060', 0.9 * k);
    }
  }
  normal(ctx);
}

// ---------------------------------------------------------------- stroje

function bodySprite(type, tint, S, variant = '') {
  const r = enemyRadius(type);
  return sprite('e:' + type + ':' + (tint || ''), r * 1.6, S, (g) => drawEnemyBody(g, type, tint), variant);
}

function drawEnemies(r, ctx, state, alpha, t, px, v, S, dt) {
  const arr = state.enemies;
  const fx = r.fx;
  const low = r.lowFx;
  // tiene a stopy (pod všetkými strojmi)
  for (let i = 0; i < arr.length; i++) {
    const e = arr[i];
    if (e.dead) continue;
    const x = e.px + (e.x - e.px) * alpha;
    const y = e.py + (e.y - e.py) * alpha;
    e._x = x;
    e._y = y;
    if (x < v.x0 || x > v.x1 || y < v.y0 || y > v.y1) { e._vis = false; continue; }
    e._vis = true;
    // natáčanie v smere pohybu (plynulo)
    const mdx = e.x - e.px;
    const mdy = e.y - e.py;
    if (mdx * mdx + mdy * mdy > 1e-8) {
      const target = Math.atan2(mdy, mdx);
      if (e._a === undefined) e._a = target;
      let d = target - e._a;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      e._a += d * Math.min(1, dt * 12);
    } else if (e._a === undefined) e._a = 0;
    if (e.hidden) continue;
    const rad = enemyRadius(e.type);
    const fly = FLYING[e.type];
    const so = fly ? 0.14 + rad * 0.2 : 0.06;
    softShadow(ctx, x + so, y + so * 1.3, rad * 1.15, rad * 1.0, fly ? 0.45 : 0.6);
  }
  // stroje v tuneli: len pohybujúce sa svetlo pod mriežkou
  lighter(ctx);
  for (let i = 0; i < arr.length; i++) {
    const e = arr[i];
    if (e.dead || !e._vis || !e.hidden) continue;
    const fl = 0.75 + 0.25 * Math.sin(t * 13 + e.id);
    glow(ctx, e._x, e._y, enemyRadius(e.type) * 2.6, e.boss ? BOSS_COLOR : ENEMY_COLOR, 0.5 * fl, 0.15);
  }
  // motorové stopy
  for (let i = 0; i < arr.length; i++) {
    const e = arr[i];
    if (e.dead || !e._vis || e.hidden) continue;
    const rad = enemyRadius(e.type);
    const ca = Math.cos(e._a);
    const sa = Math.sin(e._a);
    const moving = e.stunT <= 0;
    if (!moving) continue;
    const bx = e._x - ca * rad * 0.95;
    const by = e._y - sa * rad * 0.95;
    const fl = 0.7 + 0.3 * Math.sin(t * 25 + e.id * 3);
    if (e.type === 'scout') {
      ctx.strokeStyle = '#ff7a50';
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = rad * 0.35;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx - ca * 0.45, by - sa * 0.45);
      ctx.stroke();
      glow(ctx, bx, by, rad * 1.1, '#ff8a4a', 0.8 * fl);
    } else if (e.type === 'swarm') {
      glow(ctx, e._x, e._y, rad * 2.5, ENEMY_COLOR, 0.35 + 0.35 * Math.sin(t * 9 + e.id * 1.7));
    } else if (e.type === 'tank' || e.type === 'colossus') {
      // výfuk
      if (!low && frand() < dt * 3) emit(fx, P.smoke, bx, by, -ca * 0.3, -sa * 0.3, 0.9, rad * 0.25, '');
    } else {
      glow(ctx, bx, by, rad * (e.boss ? 0.8 : 0.9), '#ff7a50', 0.75 * fl);
      if (e.type === 'mothership') {
        glow(ctx, bx - sa * rad * 0.45, by + ca * rad * 0.45, rad * 0.6, '#ff7a50', 0.7 * fl);
        glow(ctx, bx + sa * rad * 0.45, by - ca * rad * 0.45, rad * 0.6, '#ff7a50', 0.7 * fl);
      }
      if (!low && frand() < dt * 10) emit(fx, P.glow, bx, by, -ca * 0.6 + frange(-0.2, 0.2), -sa * 0.6 + frange(-0.2, 0.2), 0.3, rad * 0.12, '#ff6a40');
    }
  }
  normal(ctx);
  // telá
  for (let i = 0; i < arr.length; i++) {
    const e = arr[i];
    if (e.dead || !e._vis || e.hidden) continue;
    drawMachine(r, ctx, state, e, t, px, S, dt);
  }
  // pruhy života (nad všetkým)
  for (let i = 0; i < arr.length; i++) {
    const e = arr[i];
    if (e.dead || !e._vis || e.hidden) continue;
    if (!(e.hp < e.maxHp || e.boss || e.shield < e.shieldMax)) continue;
    const rad = enemyRadius(e.type);
    const w = e.boss ? 1.3 : Math.max(0.42, rad * 2.1);
    const h = e.boss ? 0.1 : 0.07;
    const x = e._x - w / 2;
    const y = e._y - rad - (e.boss ? 0.32 : 0.2);
    ctx.fillStyle = 'rgba(3,5,10,0.85)';
    ctx.fillRect(x - 0.02, y - 0.02, w + 0.04, h + 0.04);
    const k = Math.max(0, e.hp / e.maxHp);
    ctx.fillStyle = k > 0.5 ? '#7be84a' : k > 0.25 ? '#ffd84a' : '#ff4d6d';
    ctx.fillRect(x, y, w * k, h);
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.fillRect(x, y, w * k, h * 0.35);
    if (e.shieldMax > 0 && e.shield > 0) {
      ctx.fillStyle = '#9fd4ff';
      ctx.fillRect(x, y - 0.06, w * (e.shield / e.shieldMax), 0.045);
    }
    if (e.corrosion > 0) {
      ctx.fillStyle = '#9dff6a';
      for (let c = 0; c < e.corrosion; c++) ctx.fillRect(x + w + 0.04, y + h - (c + 1) * 0.045, 0.04, 0.035);
    }
  }
}

function drawMachine(r, ctx, state, e, t, px, S, dt) {
  const fx = r.fx;
  const low = r.lowFx;
  const d = ENEMIES[e.type];
  const x = e._x;
  const y = e._y;
  const rad = enemyRadius(e.type);
  let ang = e._a;
  let tint = null;
  if (d.shiftEnergies) tint = e.immune ? ENERGY_COLORS[e.immune] : BOSS_COLOR;
  else if (e.immune) tint = mix(ENERGY_COLORS[e.immune], '#a8b2be', 0.35); // tienený: kovový lesk vo farbe imunity
  if (e.type === 'jammer') ang = t * 0.5 + e.id; // disk sa otáča
  if (e.type === 'core') ang = t * 0.7;
  const pulse = e.type === 'core' ? 1 + 0.06 * Math.sin(t * 5) : 1;

  // nohy kolosu (kroky)
  if (e.type === 'colossus') {
    const ca = Math.cos(e._a);
    const sa = Math.sin(e._a);
    ctx.lineCap = 'round';
    for (let k = 0; k < 4; k++) {
      const sx = k < 2 ? 1 : -1;
      const sy = k % 2 ? 1 : -1;
      const ph = Math.sin(e.dist * 5 + (k === 0 || k === 3 ? 0 : Math.PI));
      const lift = Math.max(0, Math.cos(e.dist * 5 + (k === 0 || k === 3 ? 0 : Math.PI)));
      const hx = sx * rad * 0.42;
      const hy = sy * rad * 0.55;
      const kx = sx * rad * (0.62 + 0.18 * ph);
      const ky = sy * rad * (1.22 + 0.06 * lift);
      const fxl = sx * rad * (0.85 + 0.3 * ph);
      const fyl = sy * rad * 1.1;
      const P0x = x + ca * hx - sa * hy; const P0y = y + sa * hx + ca * hy;
      const P1x = x + ca * kx - sa * ky; const P1y = y + sa * kx + ca * ky;
      const P2x = x + ca * fxl - sa * fyl; const P2y = y + sa * fxl + ca * fyl;
      for (const [w, c] of [[rad * 0.24, '#14070b'], [rad * 0.15, '#7a3a4a']]) {
        ctx.strokeStyle = c;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(P0x, P0y);
        ctx.lineTo(P1x, P1y);
        ctx.lineTo(P2x, P2y);
        ctx.stroke();
      }
      ctx.fillStyle = '#c98a9a';
      ctx.beginPath();
      ctx.arc(P1x, P1y, rad * 0.08, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2a1018';
      ctx.beginPath();
      ctx.arc(P2x, P2y, rad * (0.13 + 0.03 * lift), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.lineCap = 'butt';
    // prach pri kroku
    const step = Math.floor(e.dist * 5 / Math.PI);
    if (e._step !== step) {
      e._step = step;
      if (!low) burst(fx, P.smoke, x - Math.cos(e._a) * rad * 0.6, y - Math.sin(e._a) * rad * 0.6, 3, '', 0.5, 0.8, 0.12);
    }
  }

  // štítová bublina pod telom (spodná časť)
  if (e.type === 'tank') {
    drawSprite(ctx, bodySprite(e.type, tint, S), x, y, ang);
    // pásy sa hýbu
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    ctx.strokeStyle = 'rgba(110,90,95,0.8)';
    ctx.lineWidth = Math.max(px, 0.018);
    ctx.beginPath();
    const ph = (e.dist * 6) % 1;
    for (const s of [-1, 1]) {
      const cy = s * rad * 0.71;
      for (let k = 0; k < 6; k++) {
        const lx = -rad + ((k + ph) / 6) * rad * 2;
        ctx.moveTo(x + ca * lx - sa * (cy - rad * 0.17), y + sa * lx + ca * (cy - rad * 0.17));
        ctx.lineTo(x + ca * lx - sa * (cy + rad * 0.17), y + sa * lx + ca * (cy + rad * 0.17));
      }
    }
    ctx.stroke();
    // pancier (pri Tepelnom šoku opadne)
    const bare = e.shockT > 0;
    if (bare && !e._bare) {
      burst(fx, P.debris, x, y, low ? 3 : 8, '#d9a3ad', 2.2, 0.9, 0.07, { drag: 0.2 });
    }
    e._bare = bare;
    const plates = sprite(bare ? 'tbare' : 'tplates', rad * 1.3, S, (g) => (bare ? drawTankBare(g, rad) : drawTankPlates(g, rad)));
    drawSprite(ctx, plates, x, y, ang);
  } else {
    const spr = bodySprite(e.type, tint, S);
    if (pulse !== 1) {
      const half = spr.size / 2 * pulse;
      ctx.translate(x, y);
      ctx.rotate(ang);
      ctx.drawImage(spr.canvas, -half, -half, half * 2, half * 2);
      ctx.rotate(-ang);
      ctx.translate(-x, -y);
    } else drawSprite(ctx, spr, x, y, ang);
  }

  // detaily podľa typu
  lighter(ctx);
  switch (e.type) {
    case 'swarm':
      glow(ctx, x, y, rad * 1.2, '#ff8095', 0.5 + 0.5 * Math.sin(t * 12 + e.id * 2.3));
      break;
    case 'mothership': {
      // blikajúce doky
      for (let k = 0; k < 3; k++) {
        const on = Math.sin(t * 4 + k * 1.3 + e.id) > 0.3;
        if (!on) continue;
        const lx = (-0.47 + k * 0.42) * rad;
        glow(ctx, x + Math.cos(e._a) * lx, y + Math.sin(e._a) * lx, rad * 0.4, '#ff5a76', 0.6);
      }
      break;
    }
    case 'jammer': {
      // nabíjanie impulzu
      const k = Math.min(1, e.abilT / d.pulseEvery);
      glow(ctx, x, y, rad * (0.8 + k * 0.9), '#5aa8ff', 0.2 + 0.7 * k * k);
      if (k > 0.75 && frand() < 0.5) {
        const a = frand() * 6.28;
        strokeBolt(ctx, boltPoints(x + Math.cos(a) * rad * 0.4, y + Math.sin(a) * rad * 0.4, x + Math.cos(a) * rad * 1.3, y + Math.sin(a) * rad * 1.3, 0.3), '#9fd4ff', Math.max(px * 1.5, 0.03), 0.9);
      }
      break;
    }
    case 'colossus': {
      // otvárajúce sa doky pred vypustením dronov
      const k = Math.max(0, (e.abilT - (d.spawnEvery - 1.4)) / 1.4);
      normal(ctx);
      const ca = Math.cos(e._a);
      const sa = Math.sin(e._a);
      const open = Math.min(1, k * 1.5);
      for (const s of [-1, 1]) {
        const lx = -rad * 0.35;
        const ly = s * rad * (0.12 + open * 0.2);
        ctx.save();
        ctx.translate(x + ca * lx - sa * ly, y + sa * lx + ca * ly);
        ctx.rotate(e._a);
        ctx.fillStyle = '#6a3442';
        ctx.fillRect(-rad * 0.3, -rad * 0.12, rad * 0.6, rad * 0.24);
        ctx.strokeStyle = '#0a0508';
        ctx.lineWidth = Math.max(px, 0.02);
        ctx.strokeRect(-rad * 0.3, -rad * 0.12, rad * 0.6, rad * 0.24);
        ctx.restore();
      }
      lighter(ctx);
      if (open > 0.05) glow(ctx, x - ca * rad * 0.35, y - sa * rad * 0.35, rad * 0.6 * open, BOSS_COLOR, 0.9 * open);
      glow(ctx, x + ca * rad * 0.2, y + sa * rad * 0.2, rad * 0.35, '#ff5a76', 0.6);
      break;
    }
    case 'core': {
      const c = tint || BOSS_COLOR;
      glow(ctx, x, y, rad * (1.6 + 0.2 * Math.sin(t * 5)), c, 0.55, 0.2);
      break;
    }
    case 'repairer': {
      // zelený lúč k opravovaným strojom
      glow(ctx, x, y, rad * 0.9, '#9dff6a', 0.35 + 0.2 * Math.sin(t * 6 + e.id));
      let n = 0;
      const R2 = d.healRange * d.healRange;
      for (const o of state.enemies) {
        if (o === e || o.dead || o.hp >= o.maxHp || o.hidden) continue;
        const ox = o._x === undefined ? o.x : o._x;
        const oy = o._y === undefined ? o.y : o._y;
        if ((ox - x) ** 2 + (oy - y) ** 2 > R2) continue;
        for (const [w, a] of [[0.09, 0.3], [0.03, 0.9]]) {
          ctx.strokeStyle = a > 0.5 ? '#d8ffc0' : '#7be84a';
          ctx.globalAlpha = a * (0.7 + 0.3 * Math.sin(t * 15 + n));
          ctx.lineWidth = Math.max(px, w);
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(ox, oy);
          ctx.stroke();
        }
        glow(ctx, ox, oy, 0.28, '#7be84a', 0.6);
        if (!low && frand() < dt * 6) emit(fx, P.glow, ox + frange(-0.1, 0.1), oy, 0, -0.6, 0.5, 0.04, '#b5ff8a');
        if (++n >= 3) break;
      }
      break;
    }
    default:
      break;
  }
  if (e.immune && !d.shiftEnergies) {
    // tienený: lesklý pruh a obrys vo farbe imunity
    const c = ENERGY_COLORS[e.immune];
    glow(ctx, x, y, rad * 1.5, c, 0.3 + 0.15 * Math.sin(t * 3 + e.id), 0.6);
  }
  normal(ctx);

  // štít: bublina, ktorá sa pri zásahu zvlní
  if (e.shield > 0) {
    const k = e.shield / e.shieldMax;
    const R = rad * (e.boss ? 1.25 : 1.45);
    const wob = e.hitT > 0 ? (e.hitT / 0.08) * 0.05 : 0;
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const rr = R * (1 + wob * Math.sin(a * 5 + t * 40) + 0.015 * Math.sin(a * 3 + t * 2));
      const qx = x + Math.cos(a) * rr;
      const qy = y + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(qx, qy); else ctx.lineTo(qx, qy);
    }
    ctx.closePath();
    const g = ctx.createRadialGradient(x - R * 0.3, y - R * 0.35, R * 0.1, x, y, R);
    g.addColorStop(0, 'rgba(220,240,255,0.22)');
    g.addColorStop(0.75, 'rgba(110,180,255,0.1)');
    g.addColorStop(1, 'rgba(150,210,255,0.45)');
    ctx.globalAlpha = 0.5 + 0.5 * k + (e.hitT > 0 ? 0.3 : 0);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = e.hitT > 0 ? '#ffffff' : '#9fd4ff';
    ctx.lineWidth = Math.max(px * 1.5, 0.025);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  if (e.shieldMax > 0) {
    if (e._sh > 0 && e.shield <= 0) {
      // štít praskol
      burst(fx, P.shard, x, y, low ? 4 : 10, '#9fd4ff', 2.4, 0.5, 0.05);
      addRing(fx, x, y, rad, rad * 2.4, 0.35, '#9fd4ff', 2);
    }
    e._sh = e.shield;
  }

  // stavy na strojoch
  const st = e.st;
  lighter(ctx);
  if (st[0] > 0) {
    // horí: plamienky
    glow(ctx, x, y, rad * 1.4, '#ff8a2a', 0.35 + 0.15 * Math.sin(t * 17 + e.id));
    if (frand() < dt * (low ? 6 : 16)) emit(fx, P.fire, x + frange(-rad, rad) * 0.7, y + frange(-rad, rad) * 0.7, frange(-0.1, 0.1), -0.7, 0.35, rad * 0.35, '', { grow: 0.05, drag: 0.5 });
  }
  if (st[1] > 0) {
    // mrzne: modrý nádych a námraza
    glow(ctx, x, y, rad * 1.5, '#38e0d0', 0.35);
    if (!low && frand() < dt * 5) emit(fx, P.glow, x + frange(-rad, rad), y + frange(-rad, rad), 0, 0.15, 0.5, 0.025, '#e8fffd');
  }
  if (st[2] > 0) {
    // nabitý: iskry
    glow(ctx, x, y, rad * 1.3, '#b46cff', 0.3);
    if (frand() < 0.45) {
      const a = frand() * 6.28;
      const a2 = a + frange(0.8, 2.2);
      strokeBolt(ctx, boltPoints(x + Math.cos(a) * rad * 1.1, y + Math.sin(a) * rad * 1.1, x + Math.cos(a2) * rad * 1.1, y + Math.sin(a2) * rad * 1.1, 0.4), '#e7c8ff', Math.max(px * 1.4, 0.022), 0.95);
    }
  }
  if (st[3] > 0) {
    // leptá: zelené kvapky
    glow(ctx, x, y, rad * 1.3, '#7be84a', 0.3);
    if (frand() < dt * (low ? 3 : 8)) emit(fx, P.drip, x + frange(-rad, rad) * 0.7, y + frange(-rad, rad) * 0.5, frange(-0.2, 0.2), 0.2, 0.5, rad * 0.14, '#9dff6a', { grav: 2.2 });
  }
  normal(ctx);
  if (st[1] > 0 || e.stunT > 0) {
    // námraza: ľadové kryštáliky okolo
    ctx.strokeStyle = '#e8fffd';
    ctx.lineWidth = Math.max(px * 1.2, 0.02);
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + e.id;
      const r0 = rad * 0.75;
      const r1 = rad * (1.05 + 0.15 * (k % 2));
      ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
      ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  if (e.stunT > 0) {
    // zastavený kryo impulzom: ľadový blok
    poly(ctx, x, y, rad * 1.35, 6, 0.3);
    ctx.fillStyle = 'rgba(190,250,255,0.28)';
    ctx.fill();
    ctx.strokeStyle = '#e8fffd';
    ctx.lineWidth = Math.max(px * 1.6, 0.03);
    ctx.stroke();
  }
  if (e.brittleT > 0) {
    // krehkosť: praskliny
    ctx.strokeStyle = '#e0fffc';
    ctx.lineWidth = Math.max(px, 0.018);
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    for (let k = 0; k < 4; k++) {
      const a = k * 1.7 + e.id;
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * rad * 0.5, y + Math.sin(a) * rad * 0.5);
      ctx.lineTo(x + Math.cos(a + 0.4) * rad * 0.95, y + Math.sin(a + 0.4) * rad * 0.95);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  if (e.corrosion > 0) {
    ctx.fillStyle = 'rgba(140,230,80,0.75)';
    for (let k = 0; k < e.corrosion * 2; k++) {
      const a = k * 2.4 + e.id;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * rad * 0.5, y + Math.sin(a) * rad * 0.5, rad * 0.12, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // zásah = krátke biele bliknutie
  if (e.hitT > 0) {
    const spr = e.type === 'tank' ? null : bodySprite(e.type, tint, S, 'flash');
    if (spr) drawSprite(ctx, spr, x, y, ang, Math.min(1, e.hitT / 0.08) * 0.65);
    else {
      lighter(ctx);
      glow(ctx, x, y, rad * 1.2, '#ffffff', 0.5 * Math.min(1, e.hitT / 0.08));
      normal(ctx);
    }
  }
}

// ---------------------------------------------------------------- strely

function drawProjectiles(r, ctx, state, alpha, px, dt) {
  const fx = r.fx;
  const low = r.lowFx;
  for (const p of state.projectiles) {
    if (p.kind === 'shell') {
      // mínomet: strela letí oblúkom, tieň na zemi
      const k = Math.min(1, (p.t + alpha * (1 / 30)) / p.T);
      const x = p.x0 + (p.x - p.x0) * k;
      const gy = p.y0 + (p.y - p.y0) * k;
      const h = Math.sin(Math.PI * k) * 1.1;
      softShadow(ctx, x, gy, 0.12 - h * 0.03, 0.09 - h * 0.02, 0.5);
      lighter(ctx);
      glow(ctx, x, gy - h, 0.28, '#7be84a', 0.7);
      normal(ctx);
      const s = 0.09 + h * 0.03;
      ctx.fillStyle = '#c8ff9a';
      ctx.beginPath();
      ctx.arc(x, gy - h, s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#4ab82a';
      ctx.beginPath();
      ctx.arc(x + s * 0.25, gy - h + s * 0.25, s * 0.65, 0, Math.PI * 2);
      ctx.fill();
      if (!low && frand() < dt * 25) emit(fx, P.drip, x, gy - h, 0, 0, 0.25, 0.02, '#8dff5a', { grav: 0.5 });
    } else {
      // raketa s plameňom a dymovou stopou
      const x = p.px + (p.x - p.px) * alpha;
      const y = p.py + (p.y - p.py) * alpha;
      const a = Math.atan2(p.vy, p.vx);
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      softShadow(ctx, x + 0.12, y + 0.18, 0.12, 0.08, 0.35);
      lighter(ctx);
      glow(ctx, x - ca * 0.2, y - sa * 0.2, 0.32, '#ff8a2a', 0.9);
      ctx.strokeStyle = '#ffe0a0';
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = 0.06;
      ctx.beginPath();
      ctx.moveTo(x - ca * 0.14, y - sa * 0.14);
      ctx.lineTo(x - ca * (0.3 + frand() * 0.1), y - sa * (0.3 + frand() * 0.1));
      ctx.stroke();
      normal(ctx);
      ctx.translate(x, y);
      ctx.rotate(a);
      ctx.fillStyle = '#e8edf2';
      ctx.fillRect(-0.15, -0.04, 0.24, 0.08);
      ctx.fillStyle = '#ff5a3c';
      ctx.beginPath();
      ctx.moveTo(0.09, -0.04);
      ctx.lineTo(0.17, 0);
      ctx.lineTo(0.09, 0.04);
      ctx.fill();
      ctx.fillStyle = '#5a636e';
      ctx.fillRect(-0.16, -0.07, 0.06, 0.14);
      ctx.rotate(-a);
      ctx.translate(-x, -y);
      if (frand() < dt * (low ? 12 : 40)) {
        emit(fx, P.smoke, x - ca * 0.22, y - sa * 0.22, -ca * 0.2 + frange(-0.1, 0.1), -sa * 0.2 + frange(-0.1, 0.1), low ? 0.5 : 0.9, 0.06, '', { grow: 0.3, grav: 0 });
      }
    }
  }
}

// ---------------------------------------------------------------- zásahy

// Pripravené zásahy: kruh účinku, ktorý sa do dopadu vyplní; termo úder má zameriavací lúč zhora
function drawImpacts(ctx, state, alpha, t, px, v) {
  for (const imp of state.impacts) {
    const def = STRIKES[imp.kind];
    const col = ENERGY_COLORS[def.status];
    const k = Math.max(0, Math.min(1, 1 - (imp.t - alpha / 30) / STRIKE_DELAY));
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(2 * px, 0.04);
    ctx.setLineDash([0.18, 0.12]);
    ctx.lineDashOffset = -t;
    ctx.beginPath();
    ctx.arc(imp.x, imp.y, def.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
    ctx.globalAlpha = 0.1 + 0.25 * k;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(imp.x, imp.y, def.radius * k, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.moveTo(imp.x - 0.3, imp.y);
    ctx.lineTo(imp.x + 0.3, imp.y);
    ctx.moveTo(imp.x, imp.y - 0.3);
    ctx.lineTo(imp.x, imp.y + 0.3);
    ctx.stroke();
    lighter(ctx);
    if (imp.kind === 'thermo') {
      // tenký zameriavací lúč z obežnej dráhy
      const w = 0.03 + 0.1 * k;
      const g = ctx.createLinearGradient(0, v.y0, 0, imp.y);
      g.addColorStop(0, 'rgba(255,138,42,0)');
      g.addColorStop(1, `rgba(255,170,90,${0.25 + 0.5 * k})`);
      ctx.fillStyle = g;
      ctx.fillRect(imp.x - w, v.y0, w * 2, imp.y - v.y0);
      glow(ctx, imp.x, imp.y, 0.4 + 0.5 * k, '#ff8a2a', 0.5 + 0.4 * k);
    } else {
      // kryo: sťahujúci sa ľadový kruh
      ctx.strokeStyle = '#c8fffa';
      ctx.globalAlpha = 0.6 * k;
      ctx.lineWidth = Math.max(px * 2, 0.04);
      ctx.beginPath();
      ctx.arc(imp.x, imp.y, def.radius * (1.4 - 0.4 * k), 0, Math.PI * 2);
      ctx.stroke();
      glow(ctx, imp.x, imp.y, 0.5 + 0.4 * k, '#38e0d0', 0.4 + 0.4 * k);
    }
    normal(ctx);
  }
}

// Termo úder: lúč zhora cez celú obrazovku
function drawBeams(r, ctx, dt, v, px) {
  const list = r.beams;
  let w = 0;
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    b.t += dt;
    if (b.t >= b.life) continue;
    list[w++] = b;
    const k = 1 - b.t / b.life;
    lighter(ctx);
    for (const [wd, c, a] of [[0.55, '255,120,40', 0.35], [0.25, '255,190,110', 0.7], [0.08, '255,255,240', 1]]) {
      const ww = wd * (0.4 + 0.6 * k);
      const g = ctx.createLinearGradient(b.x - ww, 0, b.x + ww, 0);
      g.addColorStop(0, `rgba(${c},0)`);
      g.addColorStop(0.5, `rgba(${c},${a * k})`);
      g.addColorStop(1, `rgba(${c},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(b.x - ww, v.y0 - 1, ww * 2, b.y - v.y0 + 1);
    }
    glow(ctx, b.x, b.y, 1.2 * k + 0.3, '#ffd27a', k);
    normal(ctx);
  }
  list.length = w;
}

// Mierenie zásahu: jemný rámik okolo mapy vo farbe zásahu
function drawAimFrame(ctx, view, t, px) {
  const col = ENERGY_COLORS[STRIKES[view.aim].status];
  ctx.strokeStyle = col;
  ctx.globalAlpha = 0.45 + 0.25 * Math.sin(t * 5);
  ctx.lineWidth = Math.max(3 * px, 0.06);
  ctx.setLineDash([0.3, 0.2]);
  ctx.lineDashOffset = -t * 0.5;
  roundRect(ctx, 0.05, 0.05, MAP_W - 0.1, MAP_H - 0.1, 0.25);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
  ctx.globalAlpha = 1;
}

function drawPreview(ctx, state, view, t, px) {
  const p = view.preview;
  const type = p.type;
  if (!type) return;
  const x = p.cx + 0.5;
  const y = p.cy + 0.5;
  const col = p.ok ? TOWER_LIGHT[type] : '#ff4d6d';
  const def = TOWERS[type];
  const range = towerRange(state, type, p.platform, 1);
  rangeCircle(ctx, x, y, range, col, px, t, false);
  if (def.minRange) rangeCircle(ctx, x, y, def.minRange, '#ff4d6d', px, t, true);
  ctx.globalAlpha = 0.8;
  drawTower(ctx, type, x, y, 1, -Math.PI / 2, 1, !p.ok);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = col;
  ctx.lineWidth = Math.max(2 * px, 0.04);
  roundRect(ctx, p.cx + 0.04, p.cy + 0.04, 0.92, 0.92, 0.14);
  ctx.stroke();
}

function drawTexts(r, ctx, ox, oy, z) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const tx of r.fx.texts) {
    const k = tx.t / tx.life;
    const x = tx.x * z + ox;
    const pop = k < 0.12 ? 0.7 + (k / 0.12) * 0.45 : k < 0.2 ? 1.15 - ((k - 0.12) / 0.08) * 0.15 : 1;
    const y = tx.y * z + oy - 20 - k * 24;
    ctx.globalAlpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
    const size = (tx.big ? 17 : 13) * pop;
    ctx.font = `900 ${size.toFixed(1)}px system-ui, sans-serif`;
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(4,6,12,0.92)';
    ctx.strokeText(tx.text, x, y);
    ctx.fillStyle = tx.color;
    ctx.fillText(tx.text, x, y);
  }
  ctx.globalAlpha = 1;
}

export { rgba };
