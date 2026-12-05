// Pomocné funkcie pre testy pravidiel.

import { createGame } from '../js/sim/game.js';
import { spawnEnemy } from '../js/sim/combat.js';

// Hra bez vĺn, pripravená na ručné scenáre (posledná vlna už „vyšla“, nič sa nevypúšťa ani neodpočítava)
export function arena(levelId = 7, mode = 'normal') {
  const s = createGame(levelId, mode);
  s.phase = 'run';
  s.wave = s._level.waves;
  s.waveLeft.fill(0);
  s.schedule = [];
  s.schedIdx = 0;
  s.countdown = 0;
  return s;
}

// Stroj na danej pozícii s veľkým životom (aby sa dali merať čísla). Poloha platí, kým sa nevolá pohyb strojov.
export function enemyAt(state, type, x, y, opts = {}) {
  const e = spawnEnemy(state, type, opts.route || 0, opts.dist === undefined ? 1 : opts.dist, opts.immune || null, opts.wave || 1);
  e.x = e.px = x;
  e.y = e.py = y;
  e.speed = opts.speed || 0; // v testoch stoja na mieste
  if (opts.hp !== undefined) { e.hp = opts.hp; e.maxHp = opts.hp; }
  if (opts.armor !== undefined) e.armor = opts.armor;
  if (opts.shield !== undefined) { e.shield = opts.shield; e.shieldMax = opts.shield; }
  return e;
}

export function near(a, b, eps = 1e-6) {
  return Math.abs(a - b) <= eps;
}

// Náhrada localStorage
export function memoryStorage() {
  const store = new Map();
  return {
    store,
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
}
