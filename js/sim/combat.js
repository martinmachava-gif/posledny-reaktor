// Boj: stroje (pohyb, tunel, schopnosti), poškodenie (pancier, štít, zraniteľnosť), stavy a reakcie,
// veže (zameriavanie, streľba), strely a kaluže, orbitálne zásahy. Bez DOM, bez Math.random.
//
// Stroj v tuneli (e.hidden) sa nedá zamerať ani zasiahnuť plošným účinkom či zásahom; stavy mu dobiehajú.

import { DT, GAME } from '../data/config.js';
import { TOWERS } from '../data/towers.js';
import { ENEMIES } from '../data/enemies.js';
import { STATUS_ORDER, STATUSES, REACTIONS, REACTION_BY_MASK } from '../data/reactions.js';
import { STRIKES } from '../data/strikes.js';
import { routePoint, routeCell } from './map.js';
import { rndInt } from './rng.js';
import {
  hpScale, bossHpScale, enemySpeed, bossReward, addCredits, statusDuration, strikeDamage, strikeStrength,
} from './modifiers.js';

export const DMG = { kinetic: 0, explosive: 1, energy: 2, status: 3, reaction: 4 };
export const ST = { thermo: 0, cryo: 1, electro: 2, acid: 3 };

const EVENT_CAP = 400;
const tmp2 = [0, 0];
// Pomocné polia pre vyhľadávanie podľa hĺbky reťazenia (bez alokácie v slučkách)
const scratch = [];
function getScratch(d) {
  while (scratch.length <= d) scratch.push([]);
  return scratch[d];
}
const missileOut = [];
const chainHit = [];
const snapT = new Float64Array(4);
const snapOrder = [0, 0, 0, 0];

const IMPORTANT = { reaction: 1, waveEnd: 1, waveStart: 1, gameOver: 1, leak: 1, strike: 1, strikeFire: 1 };

export function pushEvent(state, type, x, y, a, b) {
  if (state.events.length >= EVENT_CAP && !(IMPORTANT[type] && state.events.length < EVENT_CAP * 10)) return;
  state.events.push({ type, x, y, a, b });
}

function addDamageStat(state, src, amount) {
  if (amount <= 0) return;
  const d = state.stats.damage;
  d[src] = (d[src] || 0) + amount;
}

// ---------------------------------------------------------------- stroje

// Nový stroj na trase `route` vo vzdialenosti `dist`; `wave` = vlna, ku ktorej patrí (život, bonus po vlne).
// `reward` = odmena za zničenie (podiel z výnosu vlny); stroje vypustené počas boja dostanú 0, boss pevnú odmenu.
export function spawnEnemy(state, type, route, dist, immune, wave, reward = 0) {
  const d = ENEMIES[type];
  const r = state._m.routes[route];
  const scale = d.boss ? bossHpScale(state, wave) : hpScale(state, wave);
  const hp = d.hp * scale;
  const shield = (d.shield || 0) * scale;
  const e = {
    id: state.nextId++, type, route, wave, dist, hidden: false, stunT: 0,
    x: 0, y: 0, px: 0, py: 0,
    hp, maxHp: hp, armor: d.armor || 0,
    shield, shieldMax: shield, shieldIdle: 0, shieldBlock: 0,
    speed: enemySpeed(state, type), reward: d.boss ? bossReward(state, type) : reward, damage: d.damage,
    boss: !!d.boss,
    st: [0, 0, 0, 0], sa: [0, 0, 0, 0], ss: [1, 1, 1, 1], sk: ['', '', '', ''],
    reactCd: 0, shockT: 0, brittleT: 0, brittleS: 1, brittleK: '', corrosion: 0,
    immune: immune || null, shielded: !!immune,
    abilT: 0, abilN: 0, hitT: 0, dead: false,
  };
  if (d.shiftEnergies) {
    e.immune = d.shiftEnergies[rndInt(state.rng, 'combat', 0, d.shiftEnergies.length - 1)];
  }
  routePoint(r, dist, tmp2);
  e.x = e.px = tmp2[0];
  e.y = e.py = tmp2[1];
  e.hidden = r.tunnel[routeCell(r, dist)] === 1;
  state.enemies.push(e);
  state._eById.set(e.id, e);
  if (state.waveLeft && wave >= 1 && wave <= state.waveLeft.length) state.waveLeft[wave - 1]++;
  return e;
}

export function damageEnemy(state, e, amount, kind, src, depth) {
  if (e.dead || !(amount > 0)) return;
  let dmg = amount;
  if (kind === DMG.kinetic || kind === DMG.explosive) {
    const armor = e.shockT > 0 ? 0 : e.armor;
    dmg = Math.max(1, dmg - armor);
  }
  if (e.brittleT > 0) dmg *= 1 + REACTIONS.brittle.vuln;
  if (e.corrosion > 0) dmg *= 1 + REACTIONS.corrosion.vuln * e.corrosion;
  e.shieldIdle = 0;
  e.hitT = 0.08;
  if (e.shield > 0) {
    const absorbed = Math.min(e.shield, dmg);
    e.shield -= absorbed;
    dmg -= absorbed;
    addDamageStat(state, src, absorbed);
  }
  if (dmg > 0) {
    addDamageStat(state, src, Math.min(dmg, e.hp));
    e.hp -= dmg;
  }
  if (e.hp <= 0) {
    killEnemy(state, e, depth);
    return;
  }
  const d = ENEMIES[e.type];
  if (d.swarmAt) {
    while (e.abilN < d.swarmAt.length && e.hp <= e.maxHp * d.swarmAt[e.abilN]) {
      e.abilN++;
      for (let i = 0; i < d.swarmCount; i++) {
        spawnEnemy(state, d.swarmType, e.route, Math.max(0, e.dist - 0.1 - i * 0.12), null, e.wave);
      }
      pushEvent(state, 'spawn', e.x, e.y, e.type, 0);
    }
  }
}

function killEnemy(state, e, depth) {
  if (e.dead) return;
  e.dead = true;
  e.hp = 0;
  addCredits(state, e.reward);
  state.stats.kills++;
  pushEvent(state, 'kill', e.x, e.y, e.type, e.boss ? 1 : 0);
  if (e.brittleT > 0) {
    const R = REACTIONS.brittle;
    const out = getScratch(depth + 1);
    const n = queryRadius(state, e.x, e.y, R.shatterRadius, out, e);
    pushEvent(state, 'shatter', e.x, e.y, R.shatterRadius, 0);
    for (let i = 0; i < n; i++) {
      const o = out[i];
      damageEnemy(state, o, R.shatterDamage * e.brittleS, DMG.reaction, e.brittleK || 'reaction', depth + 1);
      applyStatus(state, o, ST.acid, statusDuration(state, 'acid'), e.brittleS, e.brittleK || 'reaction', depth + 1);
    }
  }
  const d = ENEMIES[e.type];
  if (d.deathSpawn) {
    for (let i = 0; i < d.deathSpawn.count; i++) {
      spawnEnemy(state, d.deathSpawn.type, e.route, Math.max(0, e.dist - i * 0.22), null, e.wave);
    }
  }
}

// Naplní `out` živými strojmi mimo tunela v okruhu r okolo (x, y); `exclude` sa vynechá. Vráti počet.
export function queryRadius(state, x, y, r, out, exclude) {
  const arr = state.enemies;
  const r2 = r * r;
  let n = 0;
  for (let i = 0; i < arr.length; i++) {
    const e = arr[i];
    if (e.dead || e.hidden || e === exclude) continue;
    const dx = e.x - x;
    const dy = e.y - y;
    if (dx * dx + dy * dy <= r2) out[n++] = e;
  }
  out.length = n;
  return n;
}

// ---------------------------------------------------------------- stavy a reakcie

// Nanesie stav k (index) na stroj. Ak stroj už má iný stav a nie je v pauze po reakcii,
// spustí reakciu s najstarším iným stavom; oba stavy sa spotrebujú.
export function applyStatus(state, e, k, duration, strength, src, depth = 0) {
  if (e.dead) return;
  if (e.immune === STATUS_ORDER[k]) return; // tienenie
  if (e.reactCd <= 0 && depth <= GAME.maxChainDepth) {
    let other = -1;
    let oldest = Infinity;
    for (let j = 0; j < 4; j++) {
      if (j !== k && e.st[j] > 0 && e.sa[j] < oldest) {
        oldest = e.sa[j];
        other = j;
      }
    }
    if (other >= 0) {
      e.st[other] = 0;
      e.st[k] = 0;
      e.reactCd = GAME.reactionCooldown;
      triggerReaction(state, e, k, other, strength, src, depth);
      return;
    }
  }
  if (e.st[k] <= 0) e.sa[k] = ++state.statusSeq;
  if (duration > e.st[k]) e.st[k] = duration;
  e.ss[k] = strength;
  e.sk[k] = src;
}

function triggerReaction(state, e, k, j, s, src, depth) {
  const id = REACTION_BY_MASK[(1 << k) | (1 << j)];
  const R = REACTIONS[id];
  state.stats.reactions++;
  state.stats.reactionsByType[id] = (state.stats.reactionsByType[id] || 0) + 1;
  pushEvent(state, 'reaction', e.x, e.y, id, s);
  const out = getScratch(depth + 1);
  switch (id) {
    case 'shock':
      e.shockT = R.armorBreak;
      damageEnemy(state, e, R.damage * s, DMG.reaction, src, depth + 1);
      break;
    case 'explosion': {
      const n = queryRadius(state, e.x, e.y, R.radius, out, null);
      for (let i = 0; i < n; i++) damageEnemy(state, out[i], R.damage * s, DMG.reaction, src, depth + 1);
      break;
    }
    case 'plasma':
      if (e.shieldMax > 0) e.shieldBlock = R.shieldBlock;
      if (e.shield > 0) {
        e.shield = 0;
        damageEnemy(state, e, R.damage * s, DMG.reaction, src, depth + 1);
      } else {
        damageEnemy(state, e, R.damageNoShield * s, DMG.reaction, src, depth + 1);
      }
      break;
    case 'superconductor': {
      // výboj do najviac maxTargets najbližších strojov (vrátane zasiahnutého) do 2,5 bunky
      let n = queryRadius(state, e.x, e.y, R.radius, out, null);
      if (n > R.maxTargets) {
        const ex = e.x;
        const ey = e.y;
        out.sort((a, b) => {
          const da = (a.x - ex) * (a.x - ex) + (a.y - ey) * (a.y - ey);
          const db = (b.x - ex) * (b.x - ex) + (b.y - ey) * (b.y - ey);
          return da - db || a.id - b.id;
        });
        n = R.maxTargets;
        out.length = n;
      }
      pushEvent(state, 'discharge', e.x, e.y, n, 0);
      const dur = statusDuration(state, 'electro');
      for (let i = 0; i < n; i++) {
        const o = out[i];
        damageEnemy(state, o, R.damage * s, DMG.reaction, src, depth + 1);
        applyStatus(state, o, ST.electro, dur, s, src, depth + 1);
      }
      break;
    }
    case 'brittle':
      e.brittleT = R.duration;
      e.brittleS = s;
      e.brittleK = src;
      break;
    case 'corrosion':
      if (e.corrosion < R.maxStacks) e.corrosion++;
      e.immune = null; // jadro roja si tienenie znova zapne pri ďalšej zmene energie
      break;
  }
}

// ---------------------------------------------------------------- krok strojov

export function stepEnemies(state) {
  const arr = state.enemies;
  const routes = state._m.routes;
  for (let i = 0; i < arr.length; i++) {
    const e = arr[i];
    if (e.dead) continue;
    e.px = e.x;
    e.py = e.y;
    // poškodenie zo stavov
    if (e.st[0] > 0) {
      damageEnemy(state, e, STATUSES.thermo.dps * e.ss[0] * DT, DMG.status, e.sk[0], 0);
    }
    if (!e.dead && e.st[3] > 0) {
      damageEnemy(state, e, STATUSES.acid.dps * e.ss[3] * DT, DMG.status, e.sk[3], 0);
    }
    if (e.dead) continue;
    for (let k = 0; k < 4; k++) {
      if (e.st[k] > 0) {
        e.st[k] -= DT;
        if (e.st[k] < 1e-9) e.st[k] = 0;
      }
    }
    if (e.reactCd > 0) e.reactCd -= DT;
    if (e.shockT > 0) e.shockT -= DT;
    if (e.brittleT > 0) e.brittleT -= DT;
    if (e.hitT > 0) e.hitT -= DT;
    if (e.shieldBlock > 0) e.shieldBlock -= DT;
    if (e.stunT > 0) e.stunT -= DT;
    if (e.shieldMax > 0 && e.shield < e.shieldMax && e.shieldBlock <= 0) {
      e.shieldIdle += DT;
      if (e.shieldIdle >= GAME.shieldRegenDelay) e.shield = e.shieldMax;
    }
    enemyAbility(state, e);
    // pohyb (magnetické pole, mráz, zastavenie kryo impulzom)
    const route = routes[e.route];
    if (e.stunT <= 0) {
      const slow = e.st[1] > 0 ? 1 - STATUSES.cryo.slow : 1;
      e.dist += e.speed * route.slow[routeCell(route, e.dist)] * slow * DT;
    }
    if (e.dist >= route.len) {
      reachReactor(state, e);
      continue;
    }
    routePoint(route, e.dist, tmp2);
    e.x = tmp2[0];
    e.y = tmp2[1];
    e.hidden = route.tunnel[routeCell(route, e.dist)] === 1;
  }
}

function enemyAbility(state, e) {
  const d = ENEMIES[e.type];
  if (d.heal) {
    // lieči aj stroje v tuneli, nie seba
    const amount = d.heal * hpScale(state, e.wave) * DT;
    const r2 = d.healRange * d.healRange;
    const arr = state.enemies;
    for (let i = 0; i < arr.length; i++) {
      const o = arr[i];
      if (o === e || o.dead || o.hp >= o.maxHp) continue;
      const dx = o.x - e.x;
      const dy = o.y - e.y;
      if (dx * dx + dy * dy <= r2) o.hp = Math.min(o.maxHp, o.hp + amount);
    }
    return;
  }
  if (d.pulseEvery) {
    e.abilT += DT;
    if (e.abilT >= d.pulseEvery) {
      e.abilT = 0;
      const r2 = d.pulseRadius * d.pulseRadius;
      for (const t of state.towers) {
        const dx = t.cx + 0.5 - e.x;
        const dy = t.cy + 0.5 - e.y;
        if (dx * dx + dy * dy <= r2) t.disabled = Math.max(t.disabled, d.pulseDuration);
      }
      pushEvent(state, 'pulse', e.x, e.y, d.pulseRadius, 0);
    }
    return;
  }
  if (d.spawnEvery) {
    e.abilT += DT;
    if (e.abilT >= d.spawnEvery) {
      e.abilT = 0;
      for (let i = 0; i < d.spawnCount; i++) {
        spawnEnemy(state, d.spawnType, e.route, Math.max(0, e.dist - 0.25 - i * 0.2), null, e.wave);
      }
      pushEvent(state, 'spawn', e.x, e.y, e.type, 0);
    }
    return;
  }
  if (d.shiftEvery) {
    e.abilT += DT;
    if (e.abilT >= d.shiftEvery) {
      e.abilT = 0;
      const list = d.shiftEnergies;
      const cur = list.indexOf(e.immune);
      let k;
      if (cur < 0) k = rndInt(state.rng, 'combat', 0, list.length - 1);
      else {
        k = rndInt(state.rng, 'combat', 0, list.length - 2);
        if (k >= cur) k++;
      }
      e.immune = list[k];
      pushEvent(state, 'shift', e.x, e.y, e.immune, 0);
    }
  }
}

function reachReactor(state, e) {
  e.dead = true;
  e.leaked = true;
  state.stats.leaked++;
  if (!state.stats.firstLeakWave) state.stats.firstLeakWave = e.wave;
  if (e.boss) state.integrity = 0;
  else state.integrity -= e.damage;
  pushEvent(state, 'leak', e.x, e.y, e.type, e.damage);
}

// ---------------------------------------------------------------- veže

// Zvyšná cesta stroja (pri križovaní trasy rozhoduje o „prvý/posledný“)
export function remaining(state, e) {
  return state._m.routes[e.route].len - e.dist;
}

function findTarget(state, t, s) {
  const arr = state.enemies;
  const tx = t.cx + 0.5;
  const ty = t.cy + 0.5;
  const r2 = s.range * s.range;
  const mr2 = s.minRange * s.minRange;
  let best = null;
  let bestV = Infinity;
  const mode = t.targeting;
  for (let i = 0; i < arr.length; i++) {
    const e = arr[i];
    if (e.dead || e.hidden) continue;
    const dx = e.x - tx;
    const dy = e.y - ty;
    const d2 = dx * dx + dy * dy;
    if (d2 > r2 || d2 < mr2) continue;
    let v;
    if (mode === 'first') v = remaining(state, e);
    else if (mode === 'last') v = -remaining(state, e);
    else if (mode === 'strongest') v = -(e.hp + e.shield);
    else v = d2;
    if (v < bestV) {
      bestV = v;
      best = e;
    }
  }
  return best;
}

export function stepTowers(state) {
  const towers = state.towers;
  const rateMod = state.mods.towerRate;
  for (let i = 0; i < towers.length; i++) {
    const t = towers[i];
    if (t.flash > 0) t.flash -= DT;
    if (t.disabled > 0) {
      t.disabled -= DT;
      continue;
    }
    if (t.type === 'amp') continue;
    const s = t._s;
    let bonus = 0;
    const amps = t._amps;
    for (let a = 0; a < amps.length; a++) {
      const amp = amps[a];
      if (amp.disabled <= 0 && amp._s.rateBonus > bonus) bonus = amp._s.rateBonus;
    }
    t.cd -= DT * (1 + bonus) * rateMod;
    if (t.cd > 0) continue;
    const target = findTarget(state, t, s);
    if (!target) {
      t.cd = 0;
      continue;
    }
    t.angle = Math.atan2(target.y - (t.cy + 0.5), target.x - (t.cx + 0.5));
    t.ax = target.x;
    t.ay = target.y;
    fire(state, t, s, target);
    t.cd += s.interval;
  }
}

function fire(state, t, s, target) {
  const def = TOWERS[t.type];
  const src = t.type;
  t.flash = 0.12;
  switch (def.attack) {
    case 'bullet':
      damageEnemy(state, target, s.damage, DMG.kinetic, src, 0);
      break;
    case 'beam':
      damageEnemy(state, target, s.damage, DMG.energy, src, 0);
      applyStatus(state, target, ST[def.status], statusDuration(state, def.status), s.strength, src, 0);
      break;
    case 'cone': {
      const tx = t.cx + 0.5;
      const ty = t.cy + 0.5;
      const ca = Math.cos(t.angle);
      const sa = Math.sin(t.angle);
      const cosHalf = Math.cos((def.coneDeg / 2) * Math.PI / 180);
      const out = getScratch(0);
      const n = queryRadius(state, tx, ty, s.range, out, null);
      const dur = statusDuration(state, def.status);
      for (let i = 0; i < n; i++) {
        const e = out[i];
        const dx = e.x - tx;
        const dy = e.y - ty;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d > 1e-6 && (dx * ca + dy * sa) / d < cosHalf) continue;
        damageEnemy(state, e, s.damage, DMG.energy, src, 0);
        applyStatus(state, e, ST[def.status], dur, s.strength, src, 0);
      }
      break;
    }
    case 'chain': {
      const chain = t._chain;
      chainHit.length = 0;
      let cur = target;
      let dmg = s.damage;
      let cnt = 0;
      const dur = statusDuration(state, def.status);
      const cr2 = def.chainRange * def.chainRange;
      while (cur && cnt < def.chainTargets) {
        chainHit.push(cur);
        chain[cnt * 2] = cur.x;
        chain[cnt * 2 + 1] = cur.y;
        cnt++;
        damageEnemy(state, cur, dmg, DMG.energy, src, 0);
        applyStatus(state, cur, ST.electro, dur, s.strength, src, 0);
        dmg *= 1 - def.chainFalloff;
        // ďalší skok: najbližší ešte nezasiahnutý stroj
        let next = null;
        let nd = Infinity;
        const arr = state.enemies;
        for (let i = 0; i < arr.length; i++) {
          const e = arr[i];
          if (e.dead || e.hidden || chainHit.indexOf(e) >= 0) continue;
          const dx = e.x - chain[(cnt - 1) * 2];
          const dy = e.y - chain[(cnt - 1) * 2 + 1];
          const d2 = dx * dx + dy * dy;
          if (d2 <= cr2 && d2 < nd) {
            nd = d2;
            next = e;
          }
        }
        cur = next;
      }
      t.chainN = cnt;
      break;
    }
    case 'shell': {
      const route = state._m.routes[target.route];
      const slow = target.stunT > 0 ? 0 : target.st[1] > 0 ? 1 - STATUSES.cryo.slow : 1;
      routePoint(route, target.dist + target.speed * slow * route.slow[routeCell(route, target.dist)] * def.flightTime, tmp2);
      state.projectiles.push({
        kind: 'shell', x0: t.cx + 0.5, y0: t.cy + 0.5, x: tmp2[0], y: tmp2[1], t: 0, T: def.flightTime,
        dmg: s.damage, str: s.strength, src, splash: def.splash,
      });
      break;
    }
    case 'missile': {
      const a = t.angle;
      state.projectiles.push({
        kind: 'missile', x: t.cx + 0.5, y: t.cy + 0.5, px: t.cx + 0.5, py: t.cy + 0.5,
        vx: Math.cos(a), vy: Math.sin(a), target: target.id, tx: target.x, ty: target.y,
        dmg: s.damage, str: s.strength, src, splash: def.splash, speed: def.missileSpeed, life: 6,
      });
      break;
    }
  }
}

// ---------------------------------------------------------------- strely a kaluže

export function stepProjectiles(state) {
  const list = state.projectiles;
  let w = 0;
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    let done = false;
    if (p.kind === 'shell') {
      p.t += DT;
      if (p.t >= p.T) {
        explodeShell(state, p);
        done = true;
      }
    } else {
      p.px = p.x;
      p.py = p.y;
      p.life -= DT;
      let tgt = p.target >= 0 ? state._eById.get(p.target) : null;
      if (!tgt || tgt.dead || tgt.hidden) {
        tgt = null;
        // nový cieľ: najbližší stroj mimo tunela do 2 buniek od rakety
        let nd = 4;
        const arr = state.enemies;
        for (let k = 0; k < arr.length; k++) {
          const e = arr[k];
          if (e.dead || e.hidden) continue;
          const d2 = (e.x - p.x) * (e.x - p.x) + (e.y - p.y) * (e.y - p.y);
          if (d2 < nd) {
            nd = d2;
            tgt = e;
          }
        }
        if (tgt) p.target = tgt.id;
        else p.target = -1;
      }
      if (tgt) {
        p.tx = tgt.x;
        p.ty = tgt.y;
      }
      const dx = p.tx - p.x;
      const dy = p.ty - p.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      const stepLen = p.speed * DT;
      if (d <= stepLen || p.life <= 0) {
        p.x = p.tx;
        p.y = p.ty;
        explodeMissile(state, p, tgt);
        done = true;
      } else {
        p.vx = dx / d;
        p.vy = dy / d;
        p.x += p.vx * stepLen;
        p.y += p.vy * stepLen;
      }
    }
    if (!done) list[w++] = p;
  }
  list.length = w;

  // kaluže
  const pud = state.puddles;
  w = 0;
  const dur = statusDuration(state, 'acid');
  for (let i = 0; i < pud.length; i++) {
    const p = pud[i];
    p.t -= DT;
    if (p.t <= 0) continue;
    const out = getScratch(0);
    const n = queryRadius(state, p.x, p.y, p.r, out, null);
    for (let k = 0; k < n; k++) applyStatus(state, out[k], ST.acid, dur, p.str, p.src, 0);
    pud[w++] = p;
  }
  pud.length = w;
}

function explodeShell(state, p) {
  const def = TOWERS.acid;
  const out = getScratch(0);
  const n = queryRadius(state, p.x, p.y, p.splash, out, null);
  for (let i = 0; i < n; i++) damageEnemy(state, out[i], p.dmg, DMG.energy, p.src, 0);
  state.puddles.push({ x: p.x, y: p.y, r: def.puddleRadius, t: def.puddleTime, T: def.puddleTime, str: p.str, src: p.src });
  pushEvent(state, 'splash', p.x, p.y, p.splash, 0);
}

// Raketa: najprv prenesie stavy primárneho cieľa na ostatných zasiahnutých (môže spustiť reakcie),
// potom dá výbušné poškodenie všetkým v dosahu výbuchu.
function explodeMissile(state, p, primary) {
  const out = missileOut;
  const n = queryRadius(state, p.x, p.y, p.splash, out, null);
  pushEvent(state, 'boom', p.x, p.y, p.splash, 0);
  if (primary && !primary.dead && !primary.hidden) {
    let m = 0;
    for (let k = 0; k < 4; k++) {
      snapT[k] = primary.st[k];
      if (primary.st[k] > 0) snapOrder[m++] = k;
    }
    // od najstaršieho stavu
    for (let a = 1; a < m; a++) {
      const v = snapOrder[a];
      let b = a - 1;
      while (b >= 0 && primary.sa[snapOrder[b]] > primary.sa[v]) {
        snapOrder[b + 1] = snapOrder[b];
        b--;
      }
      snapOrder[b + 1] = v;
    }
    if (m > 0) {
      let spread = 0;
      for (let i = 0; i < n; i++) {
        const o = out[i];
        if (o === primary || o.dead) continue;
        spread++;
        for (let a = 0; a < m; a++) {
          const k = snapOrder[a];
          applyStatus(state, o, k, snapT[k], p.str, p.src, 0);
        }
      }
      if (spread > 0) pushEvent(state, 'spread', p.x, p.y, p.splash, snapOrder[0]);
    }
  }
  for (let i = 0; i < n; i++) damageEnemy(state, out[i], p.dmg, DMG.explosive, p.src, 0);
}

// ---------------------------------------------------------------- orbitálne zásahy

// Dopad zásahu: termo = poškodenie + „horí“; kryo = „mrzne“ + zastavenie (bossovia sa len spomalia).
// Stroje v tuneli zásah nezasiahne.
export function resolveImpact(state, imp) {
  const def = STRIKES[imp.kind];
  const out = missileOut;
  const n = queryRadius(state, imp.x, imp.y, def.radius, out, null);
  const str = strikeStrength(state);
  const src = 'strike-' + imp.kind;
  const k = ST[def.status];
  const dur = statusDuration(state, def.status);
  pushEvent(state, 'strike', imp.x, imp.y, imp.kind, n);
  for (let i = 0; i < n; i++) {
    const e = out[i];
    if (e.dead) continue;
    if (def.damage) damageEnemy(state, e, strikeDamage(state), DMG.energy, src, 0);
    if (e.dead) continue;
    applyStatus(state, e, k, dur, str, src, 0);
    if (def.stun && !e.boss && !e.dead && e.immune !== def.status) e.stunT = Math.max(e.stunT, def.stun);
  }
}
