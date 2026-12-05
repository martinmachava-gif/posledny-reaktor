// Stav levelu, krok simulácie, akcie hráča, ukladanie/načítanie stavu. Bez DOM, bez Math.random.
//
// Fázy: 'ready' (pred prvou vlnou, spúšťa ju hráč), 'run' (vlny idú na odpočet), 'won', 'lost'.
// state.wave = počet vyslaných vĺn (0 pred prvou). Keď vyjde posledný stroj vlny, beží odpočet
// do ďalšej (state.countdown > 0); vlny sa môžu prekrývať. Bonus po vlne sa pripíše, keď zmizne
// posledný stroj danej vlny (state.waveLeft = živé stroje podľa vlny). Ekonomika: js/sim/modifiers.js.

import { DT, GAME, SAVE_VERSION, MODES, defaultMods, modeMods } from '../data/config.js';
import { TOWERS, TOWER_LEVELS, TARGETING } from '../data/towers.js';
import { REACTION_ORDER } from '../data/reactions.js';
import { ENEMIES } from '../data/enemies.js';
import { STRIKES, STRIKE_DELAY, STRIKE_START_CHARGE } from '../data/strikes.js';
import { levelById } from '../data/levels.js';
import { createRngState } from './rng.js';
import { buildMap, cellKind, isBuildKind, cKey, CELL, MAP_W, MAP_H } from './map.js';
import { planWave, buildSchedule } from './waves.js';
import { spawnEnemy, stepEnemies, stepTowers, stepProjectiles, pushEvent, resolveImpact } from './combat.js';
import {
  towerCost, upgradeCost, sellValue, canRefund, computeTowerStats, waveBonus, oreIncome, callEarlyBonus,
  strikeChargeTime, startCredits, starsFor, killReward, addCredits,
} from './modifiers.js';

export { DT };

const PHASES = ['ready', 'run', 'won', 'lost'];

function emptyStats() {
  const byType = {};
  for (const r of REACTION_ORDER) byType[r] = 0;
  return {
    kills: 0, reactions: 0, reactionsByType: byType, leaked: 0, wavesCleared: 0, firstLeakWave: 0,
    creditsEarned: 0, towersBuilt: 0, strikesUsed: 0, calledEarly: 0, damage: {},
  };
}

// Nový level. mode = 'normal' | 'hard'; options.mods prepíše modifikátory (ladenie, testy).
export function createGame(levelId, mode = 'normal', options = {}) {
  const level = levelById(levelId);
  if (!level) throw new Error('Neznámy level ' + levelId);
  if (!MODES.includes(mode)) throw new Error('Neznámy režim ' + mode);
  const mods = Object.assign(modeMods(mode, level), options.mods || {});
  const map = buildMap(level);
  const seed = level.seed + ':' + mode;
  const state = {
    version: SAVE_VERSION,
    level: level.id,
    mode,
    seed,
    rng: createRngState(seed),
    mods,
    time: 0,
    tick: 0,
    phase: 'ready',
    wave: 0,
    countdown: 0,
    integrity: GAME.integrity,
    credits: startCredits(level, mods),
    towers: [],
    enemies: [],
    projectiles: [],
    puddles: [],
    impacts: [],
    schedule: [],
    schedIdx: 0,
    waveTime: 0,
    waveLeft: new Array(level.waves).fill(0),
    gateAlt: map.gates.map(() => 0),
    strikes: {},
    nextId: 1,
    statusSeq: 0,
    stats: emptyStats(),
    events: [],
  };
  ensureCaches(state);
  for (const k of level.strikes) state.strikes[k] = strikeChargeTime(state, k) * STRIKE_START_CHARGE;
  return state;
}

// Odvodené údaje (kľúče začínajúce „_“ sa neukladajú)
export function ensureCaches(state) {
  state._level = levelById(state.level);
  state._m = buildMap(state._level);
  state._eById = new Map();
  for (const e of state.enemies) state._eById.set(e.id, e);
  refreshTowers(state);
  if (!state.events) state.events = [];
}

export function refreshTowers(state) {
  const occ = new Map();
  for (const t of state.towers) {
    const k = cellKind(state._m, t.cx, t.cy);
    if (!t._s) t._s = {};
    computeTowerStats(state, t, k === CELL.platform, t._s);
    t._ore = k === CELL.ore;
    if (!t._chain) t._chain = new Float64Array(16);
    if (t.chainN === undefined) t.chainN = 0;
    occ.set(cKey(t.cx, t.cy), t);
  }
  for (const t of state.towers) {
    t._amps = [];
    if (t.type === 'amp') continue;
    for (const a of state.towers) {
      if (a.type !== 'amp') continue;
      const dx = a.cx - t.cx;
      const dy = a.cy - t.cy;
      if (dx * dx + dy * dy <= a._s.range * a._s.range + 1e-9) t._amps.push(a);
    }
  }
  state._towerAt = occ;
}

export function towerAt(state, cx, cy) {
  if (cx < 0 || cy < 0 || cx >= MAP_W || cy >= MAP_H) return null;
  return state._towerAt.get(cKey(cx, cy)) || null;
}

export function towerById(state, id) {
  for (const t of state.towers) if (t.id === id) return t;
  return null;
}

// Dá sa na bunku stavať? (stavebné miesto, plošina alebo ložisko bez veže)
export function canBuildAt(state, cx, cy) {
  if (!isBuildKind(cellKind(state._m, cx, cy))) return false;
  return !towerAt(state, cx, cy);
}

export function buildableCells(state) {
  return state._m.buildCells.filter((c) => !state._towerAt.has(cKey(c.cx, c.cy)));
}

export function isOver(state) {
  return state.phase === 'won' || state.phase === 'lost';
}

export function levelOf(state) {
  return state._level;
}

// Plán ďalšej vlny (alebo null, ak už vyšli všetky)
export function nextPlan(state) {
  const w = state.wave + 1;
  return w <= state._level.waves ? planWave(state._level, w) : null;
}

// Je zásah nabitý?
export function strikeReady(state, kind) {
  return state.strikes[kind] !== undefined && state.strikes[kind] >= strikeChargeTime(state, kind) - 1e-9;
}

export function strikeProgress(state, kind) {
  if (state.strikes[kind] === undefined) return 0;
  return Math.min(1, state.strikes[kind] / strikeChargeTime(state, kind));
}

export function stars(state) {
  return state.phase === 'won' ? starsFor(state.integrity) : 0;
}

// ---------------------------------------------------------------- akcie

// Všetky zmeny od hráča (aj od bota) idú cez applyAction, aby rovnaké ťahy dali rovnaký priebeh.
export function applyAction(state, a) {
  if (!a || typeof a !== 'object') return fail('zlá akcia');
  if (isOver(state)) return fail('hra skončila');
  switch (a.type) {
    case 'build': return actBuild(state, a);
    case 'upgrade': return actUpgrade(state, a);
    case 'sell': return actSell(state, a);
    case 'target': return actTarget(state, a);
    case 'callWave': return actCallWave(state);
    case 'strike': return actStrike(state, a);
    default: return fail('neznáma akcia');
  }
}

function fail(reason) { return { ok: false, reason }; }
const OK = { ok: true };

function actBuild(state, a) {
  if (!TOWERS[a.tower] || !state._level.towers.includes(a.tower)) return fail('veža nie je v leveli');
  if (!Number.isInteger(a.cx) || !Number.isInteger(a.cy)) return fail('zlá bunka');
  if (!canBuildAt(state, a.cx, a.cy)) return fail('tu sa nedá stavať');
  const cost = towerCost(state, a.tower);
  if (state.credits < cost) return fail('málo kreditov');
  state.credits -= cost;
  const t = {
    id: state.nextId++, type: a.tower, cx: a.cx, cy: a.cy, level: 1, spent: cost, builtAt: state.time,
    targeting: a.tower === 'rocket' ? 'strongest' : 'first',
    cd: 0, angle: -Math.PI / 2, disabled: 0, flash: 0, ax: a.cx + 0.5, ay: a.cy + 0.5, chainN: 0,
  };
  state.towers.push(t);
  state.stats.towersBuilt++;
  refreshTowers(state);
  return { ok: true, id: t.id };
}

function actUpgrade(state, a) {
  const t = towerById(state, a.id);
  if (!t) return fail('veža neexistuje');
  const cost = upgradeCost(state, t);
  if (cost === null) return fail('max úroveň');
  if (state.credits < cost) return fail('málo kreditov');
  state.credits -= cost;
  t.spent += cost;
  t.level++;
  refreshTowers(state);
  return OK;
}

function actSell(state, a) {
  const idx = state.towers.findIndex((t) => t.id === a.id);
  if (idx < 0) return fail('veža neexistuje');
  const t = state.towers[idx];
  const refund = canRefund(state, t);
  const value = sellValue(t, state);
  state.credits += value;
  state.towers.splice(idx, 1);
  refreshTowers(state);
  return { ok: true, value, refund };
}

function actTarget(state, a) {
  const t = towerById(state, a.id);
  if (!t) return fail('veža neexistuje');
  if (!TARGETING.includes(a.mode)) return fail('zlý cieľ');
  t.targeting = a.mode;
  return OK;
}

// Spustí prvú vlnu, alebo počas odpočtu privolá ďalšiu skôr (+ kredity za ušetrené sekundy)
function actCallWave(state) {
  if (state.phase === 'ready') {
    state.phase = 'run';
    launchWave(state, 1);
    return { ok: true, bonus: 0 };
  }
  if (state.phase !== 'run' || !(state.countdown > 0) || state.wave >= state._level.waves) {
    return fail('vlna sa teraz nedá privolať');
  }
  const bonus = callEarlyBonus(state);
  addCredits(state, bonus);
  state.stats.calledEarly++;
  launchWave(state, state.wave + 1);
  return { ok: true, bonus };
}

function actStrike(state, a) {
  if (state.phase !== 'run') return fail('zásah sa dá použiť počas vĺn');
  if (!STRIKES[a.kind] || state.strikes[a.kind] === undefined) return fail('zásah nie je v leveli');
  if (!Number.isFinite(a.x) || !Number.isFinite(a.y)) return fail('zlé miesto');
  if (a.x < 0 || a.y < 0 || a.x > MAP_W || a.y > MAP_H) return fail('mimo mapy');
  if (!strikeReady(state, a.kind)) return fail('zásah sa nabíja');
  state.strikes[a.kind] = 0;
  state.impacts.push({ kind: a.kind, x: a.x, y: a.y, t: STRIKE_DELAY });
  state.stats.strikesUsed++;
  pushEvent(state, 'strikeFire', a.x, a.y, a.kind, 0);
  return OK;
}

function launchWave(state, w) {
  const plan = planWave(state._level, w);
  state.schedule = buildSchedule(plan);
  state.schedIdx = 0;
  state.waveTime = 0;
  state.wave = w;
  state.countdown = 0;
  pushEvent(state, 'waveStart', 0, 0, w, 0);
}

// ---------------------------------------------------------------- krok

export function step(state) {
  if (state.phase !== 'run') return;
  state.tick++;
  state.time += DT;
  // nabíjanie zásahov
  for (const k in state.strikes) {
    const max = strikeChargeTime(state, k);
    if (state.strikes[k] < max) state.strikes[k] = Math.min(max, state.strikes[k] + DT);
  }
  // vypúšťanie strojov; brána so striedaním trás
  state.waveTime += DT;
  const sch = state.schedule;
  if (state.schedIdx < sch.length && sch[state.schedIdx].t <= state.waveTime) {
    const plan = planWave(state._level, state.wave);
    while (state.schedIdx < sch.length && sch[state.schedIdx].t <= state.waveTime) {
      const s = sch[state.schedIdx++];
      const gate = state._m.gates[s.gate];
      const route = gate.routes[state.gateAlt[s.gate] % gate.routes.length];
      state.gateAlt[s.gate]++;
      spawnEnemy(state, s.type, route, 0, s.immune, state.wave, killReward(state, s.type, plan));
    }
  }
  // odpočet do ďalšej vlny
  if (state.schedIdx >= sch.length && state.wave < state._level.waves) {
    if (state.countdown <= 0) state.countdown = GAME.waveCountdown;
    else {
      state.countdown -= DT;
      if (state.countdown <= 1e-9) launchWave(state, state.wave + 1);
    }
  }
  for (const p of state.projectiles) {
    if (p.kind === 'missile') { p.px = p.x; p.py = p.y; }
  }
  // dopad zásahov
  const imps = state.impacts;
  let w = 0;
  for (let i = 0; i < imps.length; i++) {
    const imp = imps[i];
    imp.t -= DT;
    if (imp.t <= 1e-9) resolveImpact(state, imp);
    else imps[w++] = imp;
  }
  imps.length = w;
  stepEnemies(state);
  stepTowers(state);
  stepProjectiles(state);
  // odstránenie zničených strojov (na mieste, bez alokácie) a bonus po vlne
  const arr = state.enemies;
  w = 0;
  for (let i = 0; i < arr.length; i++) {
    const e = arr[i];
    if (e.dead) {
      state._eById.delete(e.id);
      const k = e.wave - 1;
      if (k >= 0 && k < state.waveLeft.length) {
        state.waveLeft[k]--;
        if (state.waveLeft[k] <= 0 && (e.wave < state.wave || state.schedIdx >= sch.length)) waveCleared(state, e.wave);
      }
    } else arr[w++] = e;
  }
  arr.length = w;

  if (state.integrity <= 0) {
    state.integrity = 0;
    state.phase = 'lost';
    finish(state);
    pushEvent(state, 'gameOver', 0, 0, 0, 0);
    return;
  }
  if (state.wave >= state._level.waves && state.schedIdx >= sch.length && arr.length === 0) {
    state.phase = 'won';
    finish(state);
    pushEvent(state, 'gameOver', 0, 0, 1, 0);
  }
}

// Z vlny nezostal na mape žiadny stroj (zničený alebo uniknutý): bonus po vlne (60 % výnosu) + ložiská
function waveCleared(state, w) {
  state.waveLeft[w - 1] = 0;
  state.stats.wavesCleared++;
  const credits = waveBonus(state, w) + oreIncome(state);
  addCredits(state, credits);
  pushEvent(state, 'waveEnd', 0, 0, w, credits);
}

function finish(state) {
  state.countdown = 0;
  state.projectiles.length = 0;
  state.puddles.length = 0;
  state.impacts.length = 0;
  for (const t of state.towers) { t.flash = 0; t.chainN = 0; t.disabled = 0; }
}

// ---------------------------------------------------------------- ukladanie

export function serialize(state) {
  return JSON.stringify(state, (k, v) => {
    if (k === 'events' || (k.length > 0 && k[0] === '_')) return undefined;
    return v;
  });
}

// Načíta stav zo JSON. Pri poškodených alebo nekompatibilných dátach vyhodí chybu (volajúci ju zachytí).
export function deserialize(json) {
  const s = typeof json === 'string' ? JSON.parse(json) : json;
  if (!s || typeof s !== 'object' || Array.isArray(s)) throw new Error('Prázdne dáta');
  if (s.version !== SAVE_VERSION) throw new Error('Nekompatibilná verzia');
  const level = levelById(s.level);
  if (!level) throw new Error('Neznámy level');
  if (!MODES.includes(s.mode)) throw new Error('Zlý režim');
  const num = (v) => typeof v === 'number' && Number.isFinite(v);
  if (!PHASES.includes(s.phase)) throw new Error('Zlá fáza');
  if (!Number.isInteger(s.wave) || s.wave < 0 || s.wave > level.waves) throw new Error('Zlá vlna');
  if (s.phase === 'run' && s.wave < 1) throw new Error('Zlá vlna');
  for (const k of ['credits', 'integrity', 'time', 'tick', 'nextId', 'countdown', 'waveTime', 'schedIdx', 'statusSeq']) {
    if (!num(s[k])) throw new Error('Zlé číslo ' + k);
  }
  if (!s.rng || !num(s.rng.combat)) throw new Error('Zlý generátor');
  for (const k of ['towers', 'enemies', 'projectiles', 'puddles', 'schedule', 'impacts', 'waveLeft', 'gateAlt']) {
    if (!Array.isArray(s[k])) throw new Error('Chýba ' + k);
  }
  const map = buildMap(level);
  if (s.waveLeft.length !== level.waves || !s.waveLeft.every(num)) throw new Error('Zlé počty vĺn');
  if (s.gateAlt.length !== map.gates.length || !s.gateAlt.every(num)) throw new Error('Zlé brány');
  if (!s.strikes || typeof s.strikes !== 'object') throw new Error('Chýbajú zásahy');
  for (const k of level.strikes) if (!num(s.strikes[k])) throw new Error('Zlý zásah');
  for (const k of Object.keys(s.strikes)) if (!level.strikes.includes(k)) throw new Error('Zásah mimo levelu');
  for (const imp of s.impacts) {
    if (!imp || !STRIKES[imp.kind] || !num(imp.x) || !num(imp.y) || !num(imp.t)) throw new Error('Zlý dopad');
  }
  const seen = new Set();
  for (const t of s.towers) {
    if (!t || !level.towers.includes(t.type) || !Number.isInteger(t.cx) || !Number.isInteger(t.cy)) throw new Error('Zlá veža');
    if (!isBuildKind(cellKind(map, t.cx, t.cy)) || seen.has(cKey(t.cx, t.cy))) throw new Error('Veža na zlom mieste');
    seen.add(cKey(t.cx, t.cy));
    if (!(t.level >= 1 && t.level <= TOWER_LEVELS.length) || !num(t.spent) || !num(t.id) || !TARGETING.includes(t.targeting)) {
      throw new Error('Zlá veža');
    }
    // čas postavenia (poistka proti omylu) je nepovinný – staré uložené hry ho nemajú
    if (t.builtAt !== undefined && !num(t.builtAt)) delete t.builtAt;
  }
  for (const e of s.enemies) {
    if (!e || !ENEMIES[e.type] || !num(e.hp) || !num(e.dist) || !Array.isArray(e.st) || e.st.length !== 4) throw new Error('Zlý stroj');
    if (!Number.isInteger(e.route) || !map.routes[e.route]) throw new Error('Stroj na neexistujúcej trase');
    if (!Number.isInteger(e.wave) || e.wave < 1 || e.wave > level.waves) throw new Error('Zlá vlna stroja');
  }
  for (const it of s.schedule) {
    if (!it || !ENEMIES[it.type] || !num(it.t) || !map.gates[it.gate]) throw new Error('Zlý rozvrh');
  }
  if (s.schedIdx < 0 || s.schedIdx > s.schedule.length) throw new Error('Zlý rozvrh');
  s.mods = Object.assign(defaultMods(), s.mods || {});
  if (!s.stats || typeof s.stats !== 'object') s.stats = emptyStats();
  s.events = [];
  ensureCaches(s);
  return s;
}
