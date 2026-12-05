// Ktorý zvuk patrí ku ktorej udalosti – čistá logika bez Web Audio (testuje sa v tests/audio.test.mjs).
//
// Zvuk počúva tie isté udalosti simulácie ako efekty grafiky (state.events) a k tomu sleduje stav hry
// rovnako ako kreslenie (výstrel veže = obnovený tw.flash). Simulácia sa kvôli zvuku nemení.

import { ENEMIES } from '../data/enemies.js';

// Katalóg: vrstva (A správy, B boj, C textúra) a najmenší odstup rovnakého zvuku v sekundách
export const CUES = {
  // veže
  gun: { layer: 'C', gap: 0.05 },
  arc: { layer: 'C', gap: 0.07 },
  acidFire: { layer: 'B', gap: 0.08 },
  acidSplash: { layer: 'B', gap: 0.08 },
  rocketFire: { layer: 'B', gap: 0.08 },
  boom: { layer: 'B', gap: 0.07 },
  // stroje
  kill: { layer: 'B', gap: 0.05 },
  shieldHit: { layer: 'B', gap: 0.12 },
  armorBreak: { layer: 'B', gap: 0.15 },
  spawn: { layer: 'B', gap: 0.2 },
  shift: { layer: 'B', gap: 0.3 },
  pulse: { layer: 'A', gap: 0.3 },
  shatter: { layer: 'B', gap: 0.1 },
  bossArrive: { layer: 'A', gap: 1 },
  bossKill: { layer: 'A', gap: 0.5 },
  // reakcie
  // reakcia je správa – jedna rovnaká za 0,25 s stačí (pri ×3 ich býva veľa naraz)
  r_shock: { layer: 'A', gap: 0.25 },
  r_explosion: { layer: 'A', gap: 0.2 },
  r_plasma: { layer: 'A', gap: 0.25 },
  r_superconductor: { layer: 'A', gap: 0.3 },
  r_brittle: { layer: 'A', gap: 0.25 },
  r_corrosion: { layer: 'A', gap: 0.35 },
  // orbitálne zásahy
  chargeThermo: { layer: 'A', gap: 0.2 },
  chargeCryo: { layer: 'A', gap: 0.2 },
  strikeThermo: { layer: 'A', gap: 0.2 },
  strikeCryo: { layer: 'A', gap: 0.2 },
  strikeReady: { layer: 'A', gap: 0.5 },
  // reaktor a vlny
  leak: { layer: 'A', gap: 0.12 },
  waveStart: { layer: 'A', gap: 0.3 },
  waveEnd: { layer: 'A', gap: 0.3 },
  tick: { layer: 'B', gap: 0.3 },
  // koniec levelu
  win: { layer: 'A', gap: 1 },
  star: { layer: 'A', gap: 0.2 },
  lose: { layer: 'A', gap: 1 },
  // rozhranie
  uiOpen: { layer: 'C', gap: 0.06 },
  uiBuild: { layer: 'B', gap: 0.06 },
  uiUpgrade: { layer: 'B', gap: 0.06 },
  uiSell: { layer: 'B', gap: 0.06 },
  uiRefund: { layer: 'B', gap: 0.06 },
  uiDeny: { layer: 'B', gap: 0.15 },
};

// Trvalé zvuky (riadia sa stavom hry)
export const LOOPS = ['flame', 'cryo', 'alarm', 'hum'];

// Veľkosť stroja pre zvuk zničenia (väčší stroj hlbšie a dlhšie): 0,5 – 1,8
export function killSize(type) {
  const d = ENEMIES[type];
  if (!d) return 1;
  return Math.max(0.5, Math.min(1.8, d.size / 0.2));
}

function cue(id, x, y, p) {
  return { id, x, y, p: p || null };
}

// Udalosť simulácie → zvuk (alebo null). `stars` = počet hviezdičiek pri výhre (pre cinknutia).
export function cueForEvent(ev) {
  switch (ev.type) {
    case 'kill':
      return ev.b ? cue('bossKill', ev.x, ev.y) : cue('kill', ev.x, ev.y, { size: killSize(ev.a) });
    case 'splash':
      return cue('acidSplash', ev.x, ev.y);
    case 'boom':
      return cue('boom', ev.x, ev.y);
    case 'shatter':
      return cue('shatter', ev.x, ev.y);
    case 'pulse':
      return cue('pulse', ev.x, ev.y);
    case 'spawn':
      return cue('spawn', ev.x, ev.y);
    case 'shift':
      return cue('shift', ev.x, ev.y);
    case 'leak':
      return cue('leak', ev.x, ev.y, { power: Math.max(1, Math.min(3, ev.b || 1)) });
    case 'reaction':
      return CUES['r_' + ev.a] ? cue('r_' + ev.a, ev.x, ev.y) : null;
    case 'strikeFire':
      return cue(ev.a === 'cryo' ? 'chargeCryo' : 'chargeThermo', ev.x, ev.y);
    case 'strike':
      return cue(ev.a === 'cryo' ? 'strikeCryo' : 'strikeThermo', ev.x, ev.y);
    case 'waveStart':
      return cue('waveStart', null, null);
    case 'waveEnd':
      return cue('waveEnd', null, null);
    case 'gameOver':
      return cue(ev.a ? 'win' : 'lose', null, null);
    // discharge (supravodič) má zvuk v reakcii, spread je len obraz
    default:
      return null;
  }
}

// Výstrel veže → zvuk (plameň a kryo sú trvalé zvuky, zosilňovač je bez zvuku)
export const TOWER_CUE = { gun: 'gun', arc: 'arc', acid: 'acidFire', rocket: 'rocketFire' };

// Sledovanie stavu hry medzi snímkami: výstrely veží (obnovený tw.flash), príchod bossa, zásah do štítu,
// opadnutie panciera, nabitý zásah, tiknutia odpočtu. Vráti zoznam zvukov `out` a úrovne trvalých zvukov.
// `now` = skutočný čas v sekundách (na doznievanie plameňa a kryo lúča medzi výstrelmi).
export function createWatcher() {
  let ref = null;
  let primed = false;
  let flash = new Map();
  let shield = new Map();
  let shock = new Map();
  let flash2 = new Map();
  let shield2 = new Map();
  let shock2 = new Map();
  const bosses = new Set();
  const ready = {};
  let countdown = 0;
  let lastFlame = -1e9;
  let lastCryo = -1e9;
  let nFlame = 0;
  let nCryo = 0;
  const levels = { flame: 0, cryo: 0, alarm: 0, integrity: 10 };

  function reset() {
    ref = null;
    primed = false;
    flash.clear();
    shield.clear();
    shock.clear();
    bosses.clear();
    for (const k in ready) delete ready[k];
    countdown = 0;
    lastFlame = lastCryo = -1e9;
  }

  // strikeReady(state, kind) sa odovzdáva, aby modul nezávisel od game.js (a dal sa testovať samostatne)
  function scan(state, now, out, isReady) {
    if (state !== ref) {
      reset();
      ref = state;
    }
    const prime = !primed;
    primed = true;
    const run = state.phase === 'run';
    // veže
    let fl = 0;
    let cr = 0;
    for (const tw of state.towers) {
      const prev = flash.get(tw.id);
      flash2.set(tw.id, tw.flash);
      if (prime || prev === undefined || !(tw.flash > prev + 1e-4) || tw.disabled > 0) continue;
      if (tw.type === 'flame') fl++;
      else if (tw.type === 'cryo') cr++;
      else if (TOWER_CUE[tw.type]) out.push(cue(TOWER_CUE[tw.type], tw.cx + 0.5, tw.cy + 0.5));
    }
    if (fl > 0) { lastFlame = now; nFlame = fl; }
    if (cr > 0) { lastCryo = now; nCryo = cr; }
    // stroje
    for (const e of state.enemies) {
      if (e.dead) continue;
      const ps = shield.get(e.id);
      const pk = shock.get(e.id);
      shield2.set(e.id, e.shield);
      shock2.set(e.id, e.shockT);
      if (e.boss && !bosses.has(e.id)) {
        bosses.add(e.id);
        if (!prime) out.push(cue('bossArrive', e.x, e.y));
      }
      if (prime || ps === undefined) continue;
      if (e.shield < ps - 0.01) out.push(cue('shieldHit', e.x, e.y));
      if (e.armor > 0 && e.shockT > 0 && !(pk > 0)) out.push(cue('armorBreak', e.x, e.y));
    }
    let t = flash; flash = flash2; flash2 = t; flash2.clear();
    t = shield; shield = shield2; shield2 = t; shield2.clear();
    t = shock; shock = shock2; shock2 = t; shock2.clear();
    // nabitý zásah
    for (const k in state.strikes) {
      const r = !!isReady(state, k);
      if (r && ready[k] === false && run && !prime) out.push(cue('strikeReady', null, null));
      ready[k] = r;
    }
    // tiknutia posledných 3 s odpočtu
    const c = run ? state.countdown : 0;
    if (!prime && c > 0 && countdown > 0) {
      for (const m of [3, 2, 1]) if (countdown > m && c <= m) out.push(cue('tick', null, null, { n: m }));
    }
    countdown = c;
    // trvalé zvuky: plameň a kryo doznievajú 0,3 s po poslednom výstrele (výstrely idú po 0,2 / 0,5 s)
    levels.flame = run && now - lastFlame < 0.3 ? Math.min(1, 0.65 + 0.12 * (nFlame - 1)) : 0;
    levels.cryo = run && now - lastCryo < 0.6 ? Math.min(1, 0.65 + 0.12 * (nCryo - 1)) : 0;
    levels.alarm = run && state.integrity > 0 && state.integrity <= 3 ? 1 : 0;
    levels.integrity = state.integrity;
    return levels;
  }

  return { scan, reset };
}
