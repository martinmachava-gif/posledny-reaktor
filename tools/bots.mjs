// Boty pre vyváženie a testy. Hrajú len cez applyAction (rovnako ako hráč) a vidia len to, čo hráč.
//   lazy   – lenivý: minie štartové kredity na dobré miesta, potom nič (žiadne vylepšenia ani zásahy)
//   naive  – naivný: len guľomety (dobré miesta, vylepšuje), bez zásahov
//   casual – bežný (hlavné meradlo, kapitola 11): rozhoduje sa raz za ~5 s herného času a spraví najviac jednu
//            vec; miesto vyberá náhodne z troch najlepších; energie mieša, ale reakcie neplánuje; vylepšuje, keď
//            nemá kam stavať, inak náhodne v jednom prípade z troch; necháva si náhodnú rezervu 0–40 kreditov;
//            zásah použije 3–8 s po nabití na miesto, kde je práve najviac strojov, v jednom prípade z piatich
//            ho minie naslepo; vlnu skôr neprivoláva
//   smart  – rozumný: mieša dostupné energie kvôli reakciám, stavia podľa pokrytia trasy, vylepšuje,
//            používa zásahy na hlúčiky a na stroje pri reaktore, privoláva vlny, keď je mapa prázdna
// Varianty rozumného bota (na overenie cieľov kapitoly 11): noStrikes (bez zásahov), mono (jedna energia),
// noAmp (bez zosilňovača).
// Boty sa líšia náhodou vo voľbách (seed pokusu), vlny levelu sú vždy rovnaké.

import {
  createGame, applyAction, step, isOver, buildableCells, nextPlan, strikeReady,
} from '../js/sim/game.js';
import { TOWERS, TOWER_LEVELS, MAX_LEVEL, PLATFORM_RANGE_BONUS } from '../js/data/towers.js';
import { STRIKES, STRIKE_DELAY } from '../js/data/strikes.js';
import { STATUSES, REACTIONS } from '../js/data/reactions.js';
import { ENEMIES } from '../js/data/enemies.js';
import { GAME } from '../js/data/config.js';
import { LEVELS, levelById } from '../js/data/levels.js';
import { WAVE_THEMES } from '../js/data/waves.js';
import { towerCost, upgradeCost, towerRange, starsFor } from '../js/sim/modifiers.js';
import { buildMap, routePoint, routeCell } from '../js/sim/map.js';
import { createStream, rnd, pickWeighted } from '../js/sim/rng.js';
import { remaining } from '../js/sim/combat.js';

const TABLES = { GAME, TOWERS, TOWER_LEVELS, ENEMIES, STATUSES, REACTIONS, STRIKES, WAVE_THEMES };

// Prepíše čísla v tabuľkách alebo leveloch (len na ladenie), napr. {"L3.startCredits": 150, "TOWERS.amp.cost": 80}
export function applyTune(obj) {
  for (const [path, value] of Object.entries(obj)) {
    const parts = path.split('.');
    const head = parts.shift();
    let o = /^L\d+$/.test(head) ? levelById(Number(head.slice(1))) : TABLES[head];
    while (parts.length > 1) o = o[parts.shift()];
    o[parts[0]] = value;
  }
}

const STATUS_ENERGIES = ['thermo', 'cryo', 'electro', 'acid'];
const SAMPLE = 0.25;

// Odhad účinnosti veže na jednotku pokrytia trasy (zmerané: poškodenie za sekundu / pokrytie, vrátane
// plošného účinku a dobiehajúcich stavov)
const EFFECT = { gun: 2.7, flame: 9, cryo: 1.5, arc: 3.5, acid: 2.4, rocket: 3.4, amp: 0 };
// Odhad prínosu reakcie dvoch energií na jednotku spoločného pokrytia pri sile 1
const PAIR = {
  'thermo+cryo': 6, 'thermo+acid': 7, 'thermo+electro': 5.5,
  'cryo+electro': 14, 'cryo+acid': 3, 'electro+acid': 2,
};
function pairValue(a, b) {
  return PAIR[a + '+' + b] || PAIR[b + '+' + a] || 0;
}

// ---------------------------------------------------------------- pokrytie trasy

// Vzorky trás s váhou podľa podielu strojov, ktoré nimi prejdú. Tunel = 0 (nedá sa zamerať),
// magnetické pole = viac (stroje sú tam dlhšie).
function routeSamples(level) {
  const map = buildMap(level);
  if (map._botSamples) return map._botSamples;
  const xs = [];
  const ys = [];
  const ws = [];
  const nGates = map.gates.length;
  for (const r of map.routes) {
    const gate = map.gates[r.gate];
    const share = 1 / nGates / gate.routes.length;
    const out = [0, 0];
    for (let d = 0; d <= r.len; d += SAMPLE) {
      routePoint(r, d, out);
      const c = routeCell(r, d);
      if (r.tunnel[c]) continue;
      // bližšie k reaktoru o niečo cennejšie (posledná šanca)
      const late = 1 + 0.25 * (d / r.len);
      xs.push(out[0]);
      ys.push(out[1]);
      ws.push(share * late / r.slow[c]);
    }
  }
  map._botSamples = { xs, ys, ws, n: xs.length, cov: new Map() };
  return map._botSamples;
}

// Pokrytie a maska vzoriek pre vežu typu `type` úrovne `lvl` na bunke c
function coverOf(state, c, type, lvl) {
  const S = routeSamples(state._level);
  const key = c.cx + ',' + c.cy + ',' + type + ',' + lvl;
  let v = S.cov.get(key);
  if (v) return v;
  const r = towerRange(state, type, c.platform, lvl);
  const mr = TOWERS[type].minRange || 0;
  const x = c.cx + 0.5;
  const y = c.cy + 0.5;
  const mask = new Uint8Array(S.n);
  let sum = 0;
  for (let i = 0; i < S.n; i++) {
    const dx = S.xs[i] - x;
    const dy = S.ys[i] - y;
    const d2 = dx * dx + dy * dy;
    if (d2 <= r * r && d2 >= mr * mr) {
      mask[i] = 1;
      sum += S.ws[i];
    }
  }
  v = { value: sum * SAMPLE, mask };
  S.cov.set(key, v);
  return v;
}

// ---------------------------------------------------------------- rozumné rozhodovanie o stavbe

function energyOf(type) {
  return TOWERS[type].energy;
}

// Masky pokrytia podľa energie (na odhad, či sa stavy stretnú na trase)
function energyMasks(state) {
  const S = routeSamples(state._level);
  const masks = {};
  for (const e of STATUS_ENERGIES) masks[e] = null;
  for (const t of state.towers) {
    const e = energyOf(t.type);
    if (!STATUS_ENERGIES.includes(e)) continue;
    if (!masks[e]) masks[e] = new Uint8Array(S.n);
    const m = coverOf(state, cellOfTower(state, t), t.type, t.level).mask;
    for (let i = 0; i < S.n; i++) if (m[i]) masks[e][i] = 1;
  }
  return masks;
}

function cellOfTower(state, t) {
  return state._m.buildCells.find((c) => c.cx === t.cx && c.cy === t.cy);
}

// Čo hráč vidí o najbližších vlnách: podiel života obrnených, štítových a rojových strojov
function threatMix(state, bot) {
  if (bot._mixWave === state.wave) return bot._mix;
  let hp = 0;
  let armored = 0;
  let shielded = 0;
  let swarm = 0;
  const add = (type, n) => {
    const d = ENEMIES[type];
    const h = (d.hp + (d.shield || 0)) * n;
    hp += h;
    if (d.armor) armored += h * Math.min(1, d.armor / 8);
    if (d.shield) shielded += h;
    if (d.group) swarm += h;
  };
  const plan = nextPlan(state);
  if (plan) for (const list of plan.gates) for (const p of list) add(p.type, p.count);
  for (const e of state.enemies) add(e.type, 1);
  const k = hp > 0 ? 1 / hp : 0;
  bot._mixWave = state.wave;
  bot._mix = { armored: armored * k, shielded: shielded * k, swarm: swarm * k };
  return bot._mix;
}

// Hodnota veže typu `type` úrovne lvl na bunke c (bez ceny)
function towerValue(state, bot, c, type, lvl, masks) {
  if (type === 'amp') return ampValue(state, bot, c, lvl, masks);
  const cov = coverOf(state, c, type, lvl);
  if (cov.value <= 0) return 0;
  const mix = threatMix(state, bot);
  const L = TOWER_LEVELS[lvl - 1];
  let own = EFFECT[type] * L.damage;
  if (type === 'gun') own *= 1 - 0.7 * mix.armored;
  if (type === 'flame' || type === 'acid' || type === 'rocket') own *= 1 + 0.8 * mix.swarm;
  if (type === 'arc') own *= 1 + 0.5 * mix.swarm + 0.3 * mix.shielded;
  own *= bot.pref[type] || 1;
  let v = cov.value * own;
  const en = energyOf(type);
  if (STATUS_ENERGIES.includes(en) && !bot.mono) {
    // reakcie: stavy inej energie na tej istej časti trasy (a výhľad na partnera, ktorý ešte nestojí)
    const S = routeSamples(state._level);
    const str = L.strength;
    let react = 0;
    let bestFuture = 0;
    for (const e of STATUS_ENERGIES) {
      if (e === en) continue;
      const pv = pairValue(en, e);
      if (!bot.energies.includes(e)) continue;
      if (masks[e]) {
        const m = masks[e];
        let both = 0;
        for (let i = 0; i < S.n; i++) if (m[i] && cov.mask[i]) both += S.ws[i];
        react += pv * Math.min(1, (both * SAMPLE) / cov.value);
      }
      if (pv > bestFuture) bestFuture = pv;
    }
    if (react === 0) react = 0.25 * bestFuture; // partnera ešte len postavím
    v += cov.value * react * str * bot.reactWeight;
  }
  if (type === 'rocket' && !bot.mono) {
    let n = 0;
    for (const e of STATUS_ENERGIES) if (masks[e]) n++;
    v *= 1 + 0.12 * n; // prenos stavov
  }
  return v;
}

// Ako veľmi veži pomôže rýchlejšia streľba (stavové veže hlavne obnovujú stav, ten sa rýchlosťou nepredĺži)
const RATE_GAIN = { gun: 1, arc: 1, rocket: 1, acid: 0.8, flame: 0.7, cryo: 0.3 };

function ampValue(state, bot, c, lvl, masks) {
  const bonus = TOWERS.amp.rateBonus[lvl - 1];
  const range = towerRange(state, 'amp', c.platform, lvl);
  let v = 0;
  for (const t of state.towers) {
    if (t.type === 'amp') continue;
    const dx = t.cx - c.cx;
    const dy = t.cy - c.cy;
    if (dx * dx + dy * dy > range * range + 1e-9) continue;
    // zosilňovače sa nesčítajú: počíta sa len zlepšenie oproti najlepšiemu v dosahu
    let have = 0;
    for (const a of t._amps) if (a._s.rateBonus > have && !(a.cx === c.cx && a.cy === c.cy)) have = a._s.rateBonus;
    if (bonus <= have) continue;
    const tv = towerValue(state, bot, cellOfTower(state, t), t.type, t.level, masks);
    v += tv * RATE_GAIN[t.type] * (bonus - have) / (1 + have);
  }
  // miesto pre zosilňovač je zároveň miesto, kde mohla stáť bojová veža (ušlá hodnota)
  if (v > 0) {
    let lost = 0;
    for (const type of bot.types) {
      if (type === 'amp') continue;
      lost = Math.max(lost, towerValue(state, bot, c, type, 1, masks) / towerCost(state, type));
    }
    v -= lost * towerCost(state, 'amp');
  }
  return Math.max(0, v) * (bot.pref.amp || 1);
}

// Najlepšia akcia: {kind: 'build'|'upgrade', type, cell, id, cost, score}
export function bestAction(state, bot) {
  const masks = energyMasks(state);
  const wavesLeft = state._level.waves - state.wave;
  const cands = [];
  const cells = buildableCells(state);
  for (const type of bot.types) {
    const cost = towerCost(state, type);
    for (const c of cells) {
      let v = towerValue(state, bot, c, type, 1, masks);
      if (type !== 'amp' && v < bot.minValue) continue;
      if (c.ore) v += wavesLeft * GAME.oreIncome * bot.oreWeight;
      const noise = 1 + bot.noise * (rnd(bot.rs, 'main') * 2 - 1);
      cands.push({ kind: 'build', type, cell: c, cost, score: (v / cost) * noise });
    }
  }
  if (bot.upgrades) {
    for (const t of state.towers) {
      if (t.level >= MAX_LEVEL || !bot.types.includes(t.type)) continue;
      const cost = upgradeCost(state, t);
      const c = cellOfTower(state, t);
      const now = towerValue(state, bot, c, t.type, t.level, masks);
      const next = towerValue(state, bot, c, t.type, t.level + 1, masks);
      const noise = 1 + bot.noise * (rnd(bot.rs, 'main') * 2 - 1);
      cands.push({ kind: 'upgrade', type: t.type, id: t.id, cost, score: ((next - now) / cost) * bot.upgradeBias * noise });
    }
  }
  cands.sort((a, b) => b.score - a.score);
  return cands;
}

// Stroj je na poslednej tretine trasy => treba stavať hneď, nie šetriť
function underPressure(state) {
  for (const e of state.enemies) {
    if (!e.dead && e.dist > state._m.routes[e.route].len * 0.6) return true;
  }
  return false;
}

function spendSmart(state, bot) {
  for (let guard = 0; guard < 12; guard++) {
    const cands = bestAction(state, bot);
    if (!cands.length) return;
    const best = cands[0];
    let pick = null;
    if (best.cost <= state.credits) pick = best;
    else {
      // na drahšiu najlepšiu voľbu sa šetrí; lacnejšia sa kúpi, len ak je skoro rovnako dobrá alebo horí
      // lenivý minie všetko hneď (nešetrí), ostatní šetria podľa trpezlivosti
      const need = bot.kind === 'lazy' ? 0 : underPressure(state) ? 0.5 : bot.patience;
      pick = cands.find((c) => c.cost <= state.credits && c.score >= best.score * need) || null;
    }
    if (!pick) return;
    const r = pick.kind === 'build'
      ? applyAction(state, { type: 'build', tower: pick.type, cx: pick.cell.cx, cy: pick.cell.cy })
      : applyAction(state, { type: 'upgrade', id: pick.id });
    if (!r.ok) return;
  }
}

// ---------------------------------------------------------------- zásahy

const pred = [0, 0];

// Poloha stroja o `dt` sekúnd (odhad podľa rýchlosti)
function predict(state, e, dt, out) {
  const r = state._m.routes[e.route];
  const slow = e.stunT > 0 ? 0 : e.st[1] > 0 ? 1 - STATUSES.cryo.slow : 1;
  routePoint(r, e.dist + e.speed * slow * r.slow[routeCell(r, e.dist)] * dt, out);
  return out;
}

function useStrikes(state, bot) {
  const arr = state.enemies;
  if (!arr.length) return;
  for (const kind of state._level.strikes) {
    if (bot.mono && kind !== bot.monoEnergy) continue;
    if (!strikeReady(state, kind)) continue;
    const def = STRIKES[kind];
    const r2 = def.radius * def.radius;
    const statusK = STATUS_ENERGIES.indexOf(def.status);
    let best = null;
    let bestV = 0;
    let urgent = false;
    // kandidáti na stred: predpovedané polohy viditeľných strojov
    const px = bot.px;
    const py = bot.py;
    let n = 0;
    for (const e of arr) {
      if (e.dead) continue;
      predict(state, e, STRIKE_DELAY, pred);
      px[n] = pred[0];
      py[n] = pred[1];
      bot.pe[n] = e;
      n++;
    }
    for (let i = 0; i < n; i++) {
      if (bot.pe[i].hidden) continue;
      let v = 0;
      let near = false;
      for (let j = 0; j < n; j++) {
        const o = bot.pe[j];
        if (o.hidden) continue;
        const dx = px[j] - px[i];
        const dy = py[j] - py[i];
        if (dx * dx + dy * dy > r2) continue;
        let w = (o.hp + o.shield) / (o.maxHp + o.shieldMax || 1) * (ENEMIES[o.type].cost || 3) + 0.3;
        // reakcia: stroj už má iný stav
        for (let k = 0; k < 4; k++) if (k !== statusK && o.st[k] > 0 && o.reactCd <= 0) { w *= 1.8; break; }
        if (o.immune === def.status) w *= 0.3;
        const rem = remaining(state, o);
        if (rem < 3) { w *= 2.5; near = true; }
        if (o.boss) w *= 2;
        v += w;
      }
      if (v > bestV) {
        bestV = v;
        best = i;
        urgent = near;
      }
    }
    if (best === null) continue;
    if (bestV >= bot.strikeThreshold || (urgent && bestV >= bot.strikeThreshold * 0.4)) {
      applyAction(state, { type: 'strike', kind, x: px[best], y: py[best] });
    }
  }
}

// ---------------------------------------------------------------- bežný bot

const CASUAL_DECIDE = [4, 6]; // s herného času medzi rozhodnutiami (~5 s)
const CASUAL_RESERVE = 40;
const CASUAL_STRIKE_WAIT = [3, 8];
const CASUAL_BLIND = 0.2;

function casualReserve(bot) {
  bot.reserve = rnd(bot.rs, 'main') * CASUAL_RESERVE;
}

// Náhodne jeden z troch najlepších kandidátov (zoznam {score, ...})
function pickTop3(bot, cands) {
  cands.sort((a, b) => b.score - a.score);
  const n = Math.min(3, cands.length);
  return cands[Math.floor(rnd(bot.rs, 'main') * n)];
}

// Jedno rozhodnutie bežného hráča: postaví vežu, vylepší, alebo nič (šetrí). Vráti true, ak niečo spravil.
// Vežu, ktorú chce, si vyberie (energie mieša, reakcie neplánuje) a šetrí na ňu. Keď na ňu má, v jednom
// prípade z troch radšej vylepší niektorú postavenú vežu. Keď nemá kam stavať, vylepšuje.
function casualDecide(state, bot) {
  const r = () => rnd(bot.rs, 'main');
  const cells = buildableCells(state);
  const avail = state.credits - bot.reserve;
  const masks = energyMasks(state); // reakcie neplánuje (reactWeight = 0)
  const upgradable = state.towers.filter((t) => t.level < MAX_LEVEL);
  const upgrade = () => {
    if (!upgradable.length) return false;
    const cands = [];
    for (const t of upgradable) {
      const c = cellOfTower(state, t);
      const v = t.type === 'amp' ? 1 : towerValue(state, bot, c, t.type, t.level, masks);
      cands.push({ t, score: v * (0.9 + 0.2 * r()) });
    }
    const pick = pickTop3(bot, cands);
    if (upgradeCost(state, pick.t) > avail) return false;
    const res = applyAction(state, { type: 'upgrade', id: pick.t.id });
    if (res.ok) casualReserve(bot);
    return res.ok;
  };
  if (!cells.length) return upgrade();
  // typ veže: energie mieša – častejšie ten, ktorého má najmenej; zosilňovač až pri aspoň 4 bojových vežiach.
  // Vybraný typ si pamätá, kým ho nepostaví (šetrí naň).
  if (!bot.wish) {
    const count = {};
    let combat = 0;
    for (const t of state.towers) {
      count[t.type] = (count[t.type] || 0) + 1;
      if (t.type !== 'amp') combat++;
    }
    bot.wish = pickWeighted(bot.rs, 'main', bot.types, (k) => {
      if (k === 'amp' && combat < 4) return 0;
      const n = count[k] || 0;
      return (bot.pref[k] || 1) / ((1 + n) * (1 + n));
    });
  }
  const type = bot.wish;
  if (towerCost(state, type) > avail) return false;
  if (r() < 1 / 3 && upgradable.length) return upgrade();
  const cands = [];
  for (const c of cells) {
    const v = towerValue(state, bot, c, type, 1, masks);
    if (v > 0) cands.push({ c, score: v });
  }
  if (!cands.length) {
    bot.wish = null; // tento typ sa tu nedá dobre postaviť – nabudúce iný
    return false;
  }
  const pick = pickTop3(bot, cands);
  const res = applyAction(state, { type: 'build', tower: type, cx: pick.c.cx, cy: pick.c.cy });
  if (res.ok) {
    casualReserve(bot);
    bot.wish = null;
  }
  return res.ok;
}

function casualStrikes(state, bot) {
  for (const kind of state._level.strikes) {
    if (!strikeReady(state, kind)) {
      bot.strikeAt[kind] = null;
      continue;
    }
    if (bot.strikeAt[kind] === null || bot.strikeAt[kind] === undefined) {
      const [a, b] = CASUAL_STRIKE_WAIT;
      bot.strikeAt[kind] = state.time + a + (b - a) * rnd(bot.rs, 'main');
    }
    if (state.time < bot.strikeAt[kind]) continue;
    const vis = state.enemies.filter((e) => !e.dead && !e.hidden);
    if (!vis.length) continue; // čaká, kým niečo príde
    let x;
    let y;
    if (rnd(bot.rs, 'main') < CASUAL_BLIND) {
      // naslepo: niekam na mapu
      x = rnd(bot.rs, 'main') * 9;
      y = rnd(bot.rs, 'main') * 13;
    } else {
      const r2 = STRIKES[kind].radius * STRIKES[kind].radius;
      let best = vis[0];
      let bestN = 0;
      for (const e of vis) {
        let n = 0;
        for (const o of vis) {
          const dx = o.x - e.x;
          const dy = o.y - e.y;
          if (dx * dx + dy * dy <= r2) n++;
        }
        if (n > bestN) {
          bestN = n;
          best = e;
        }
      }
      x = best.x;
      y = best.y;
    }
    applyAction(state, { type: 'strike', kind, x, y });
    bot.strikeAt[kind] = null;
  }
}

// ---------------------------------------------------------------- boty

export function makeBot(kind, attempt = 0, levelId = 1, mode = 'normal', opts = {}) {
  const level = levelById(levelId);
  const rs = createStream(`bot:${kind}:${levelId}:${mode}:${attempt}:${opts.noStrikes ? 'n' : ''}${opts.mono ? 'm' : ''}${opts.noAmp ? 'a' : ''}`);
  const r = () => rnd(rs, 'main');
  const bot = {
    kind, rs, attempt,
    px: new Float64Array(512), py: new Float64Array(512), pe: new Array(512),
    noise: 0.35,
    minValue: 0.3,
    oreWeight: 0.6,
    upgrades: true,
    upgradeBias: 0.8 + 0.5 * r(),
    patience: 0.85 + 0.12 * r(),
    strikes: kind === 'smart' && !opts.noStrikes,
    strikeThreshold: 3 + 3 * r(),
    reactWeight: 0.8 + 0.4 * r(),
    pref: {},
    callEarly: kind === 'smart' ? 0.3 + 0.6 * r() : 0,
    reserve: 0,
    wish: null,
    strikeAt: {},
    nextDecision: 0,
    mono: !!opts.mono,
    types: level.towers.slice(),
  };
  // styl hráča: mierne preferencie veží
  for (const t of level.towers) bot.pref[t] = (0.75 + 0.5 * r()) * ((opts.pref && opts.pref[t]) || 1);
  bot.energies = level.towers.map(energyOf).filter((e) => STATUS_ENERGIES.includes(e));
  if (kind === 'casual') {
    bot.reactWeight = 0; // energie mieša, reakcie neplánuje
    bot.strikes = false;
    bot.upgrades = false;
    casualReserve(bot);
  } else if (kind === 'naive') {
    bot.types = ['gun'];
    bot.noise = 0.25;
  } else if (kind === 'lazy') {
    bot.upgrades = false;
  } else if (opts.mono) {
    // jedna energia: guľomet, raketomet, zosilňovač a jedna energetická veža (podľa pokusu)
    const energies = level.towers.filter((t) => STATUS_ENERGIES.includes(energyOf(t)));
    const one = energies[Math.floor(r() * energies.length)];
    bot.monoTower = one;
    bot.monoEnergy = energyOf(one);
    bot.types = level.towers.filter((t) => t === one || !STATUS_ENERGIES.includes(energyOf(t)));
  }
  if (opts.noAmp) bot.types = bot.types.filter((t) => t !== 'amp');
  return bot;
}

// Odohrá level. Vráti výsledok so štatistikami.
export function playLevel(levelId, mode, kind, attempt = 0, opts = {}) {
  const state = opts.state || createGame(levelId, mode, opts);
  // citlivosť: život strojov × hpMul (napr. 0,9 / 1,1)
  if (!opts.state && opts.hpMul) state.mods.enemyHp *= opts.hpMul;
  const bot = opts.bot || makeBot(kind, attempt, levelId, mode, opts);
  const maxTicks = opts.maxTicks || 30 * 60 * 30;
  let ticks = 0;
  let firstClose = 0;
  let minIntegrity = state.integrity;
  // úniky po vlnách (integrita stratená, kým bola daná vlna posledná vypustená)
  const leaks = new Array(state._level.waves + 1).fill(0);
  let lastInt = state.integrity;
  if (state.phase === 'ready') {
    if (kind === 'casual') {
      // pred prvou vlnou čas nebeží: postaví, na čo má (každé rozhodnutie podľa rovnakých pravidiel)
      for (let guard = 0; guard < 8 && casualDecide(state, bot); guard++);
    } else spendSmart(state, bot);
    applyAction(state, { type: 'callWave' });
  }
  if (kind === 'casual') bot.nextDecision = state.time + CASUAL_DECIDE[0] + (CASUAL_DECIDE[1] - CASUAL_DECIDE[0]) * rnd(bot.rs, 'main');
  while (!isOver(state) && ticks < maxTicks) {
    if (kind === 'casual') {
      if (state.time >= bot.nextDecision) {
        casualDecide(state, bot);
        bot.nextDecision = state.time + CASUAL_DECIDE[0] + (CASUAL_DECIDE[1] - CASUAL_DECIDE[0]) * rnd(bot.rs, 'main');
      }
      if (state.tick % 3 === 0) casualStrikes(state, bot);
    } else if (kind !== 'lazy') {
      if (state.tick % 10 === 0) spendSmart(state, bot);
      if (bot.strikes && state.tick % 3 === 0) useStrikes(state, bot);
      if (bot.callEarly && state.countdown > 0 && state.enemies.length === 0 && state.tick % 15 === 0
        && rnd(bot.rs, 'main') < bot.callEarly) {
        spendSmart(state, bot);
        applyAction(state, { type: 'callWave' });
      }
    }
    step(state);
    ticks++;
    if (!firstClose && state.tick % 5 === 0) {
      for (const e of state.enemies) {
        if (!e.dead && remaining(state, e) < 2.5) { firstClose = e.wave; break; }
      }
    }
    if (state.integrity < lastInt) leaks[Math.max(1, state.wave)] += lastInt - state.integrity;
    lastInt = state.integrity;
    if (state.integrity < minIntegrity) minIntegrity = state.integrity;
    state.events.length = 0;
  }
  const won = state.phase === 'won';
  return {
    state,
    won,
    integrity: won ? state.integrity : 0,
    stars: won ? starsFor(state.integrity) : 0,
    wave: state.wave,
    firstLeak: state.stats.firstLeakWave || 0,
    firstClose: firstClose || state.stats.firstLeakWave || 0,
    time: state.time,
    leaks,
  };
}

export { LEVELS };
