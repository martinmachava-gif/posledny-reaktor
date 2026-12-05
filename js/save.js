// Ukladanie do localStorage: postup kampane (hviezdičky v oboch režimoch), objavené reakcie, videné rady
// a rozohraný level. Rozohraný level má verziu pravidiel (SAVE_VERSION) – po zmene pravidiel sa bez chyby
// zahodí. Profil má vlastnú verziu formátu (PROFILE_VERSION), aby hráč pri zmene pravidiel neprišiel
// o hviezdičky, objavené reakcie a videné rady. Poškodené alebo staré dáta (napr. z verzie 1) sa bez chyby
// zahodia. Bez DOM – storage sa odovzdáva (v testoch náhrada).

import { SAVE_VERSION, PROFILE_VERSION, MODES, GAME } from './data/config.js';
import { REACTION_ORDER } from './data/reactions.js';
import { LEVELS, levelIndex } from './data/levels.js';
import { serialize, deserialize, isOver, stars } from './sim/game.js';

export const KEY_GAME = 'posledny-reaktor.hra';
export const KEY_PROFILE = 'posledny-reaktor.profil';

export function defaultStorage() {
  try {
    const s = globalThis.localStorage;
    if (!s) return null;
    const k = '__pr_test__';
    s.setItem(k, '1');
    s.removeItem(k);
    return s;
  } catch {
    return null;
  }
}

function safeGet(storage, key) {
  try {
    return storage ? storage.getItem(key) : null;
  } catch {
    return null;
  }
}
function safeSet(storage, key, value) {
  if (!storage) return false;
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
function safeRemove(storage, key) {
  try {
    if (storage) storage.removeItem(key);
  } catch {
    /* nič */
  }
}

// ---------------------------------------------------------------- rozohraný level

export function saveGame(storage, state) {
  if (isOver(state)) {
    clearGame(storage);
    return false;
  }
  return safeSet(storage, KEY_GAME, JSON.stringify({ version: SAVE_VERSION, data: serialize(state) }));
}

// Vráti načítaný stav alebo null (poškodené a staré dáta odstráni)
export function loadGame(storage) {
  const raw = safeGet(storage, KEY_GAME);
  if (!raw) return null;
  try {
    const wrap = JSON.parse(raw);
    if (!wrap || wrap.version !== SAVE_VERSION || typeof wrap.data !== 'string') throw new Error('verzia');
    const state = deserialize(wrap.data);
    if (isOver(state)) throw new Error('skončená hra');
    return state;
  } catch {
    safeRemove(storage, KEY_GAME);
    return null;
  }
}

// Krátky popis uloženej hry pre výber levelu (bez načítania celej simulácie do hry)
export function savedGameInfo(storage) {
  const s = loadGame(storage);
  if (!s) return null;
  return { level: s.level, mode: s.mode, wave: Math.max(1, s.wave) };
}

export function clearGame(storage) {
  safeRemove(storage, KEY_GAME);
}

// ---------------------------------------------------------------- profil a kampaň

function emptyResults() {
  return LEVELS.map(() => ({ stars: 0, integrity: 0 }));
}

export function defaultProfile() {
  const results = {};
  for (const m of MODES) results[m] = emptyResults();
  return { version: PROFILE_VERSION, results, discovered: [], tips: [] };
}

export function loadProfile(storage) {
  const raw = safeGet(storage, KEY_PROFILE);
  const p = defaultProfile();
  if (!raw) return p;
  try {
    const o = JSON.parse(raw);
    // staré dáta (verzia 1) a neznáme verzie sa zahodia
    if (!o || o.version !== PROFILE_VERSION) {
      safeRemove(storage, KEY_PROFILE);
      return p;
    }
    if (Array.isArray(o.discovered)) p.discovered = o.discovered.filter((r) => REACTION_ORDER.includes(r));
    if (Array.isArray(o.tips)) p.tips = o.tips.filter((t) => typeof t === 'string');
    if (o.results && typeof o.results === 'object') {
      for (const m of MODES) {
        const list = o.results[m];
        if (!Array.isArray(list)) continue;
        for (let i = 0; i < LEVELS.length; i++) {
          const r = list[i];
          if (!r || typeof r !== 'object') continue;
          const st = Number.isInteger(r.stars) ? Math.max(0, Math.min(3, r.stars)) : 0;
          const integ = Number.isFinite(r.integrity) ? Math.max(0, Math.min(GAME.integrity, r.integrity)) : 0;
          p.results[m][i] = { stars: st, integrity: st > 0 ? integ : 0 };
        }
      }
    }
  } catch {
    /* poškodený profil = predvolený */
  }
  return p;
}

export function saveProfile(storage, profile) {
  return safeSet(storage, KEY_PROFILE, JSON.stringify(profile));
}

export function levelStars(profile, levelId, mode = 'normal') {
  const i = levelIndex(levelId);
  return i < 0 ? 0 : profile.results[mode][i].stars;
}

// Level sa odomkne prejdením predošlého (v ktoromkoľvek režime)
export function isUnlocked(profile, levelId) {
  const i = levelIndex(levelId);
  if (i < 0) return false;
  return i === 0 || MODES.some((m) => profile.results[m][i - 1].stars > 0);
}

// Ťažký režim je dostupný hneď, ako je level odomknutý – hráč si obtiažnosť volí sám
export function isHardUnlocked(profile, levelId) {
  return isUnlocked(profile, levelId);
}

export function totalStars(profile) {
  let n = 0;
  for (const m of MODES) for (const r of profile.results[m]) n += r.stars;
  return n;
}

export function maxStars() {
  return LEVELS.length * 3 * MODES.length;
}

// Zapíše výsledok skončeného levelu. Vráti { stars, best, unlockedNext, unlockedHard }.
export function recordResult(profile, state) {
  const i = levelIndex(state.level);
  const res = { stars: 0, best: false, unlockedNext: false, unlockedHard: false };
  if (i < 0 || state.phase !== 'won') return res;
  const st = stars(state);
  res.stars = st;
  const nextId = LEVELS[i + 1] ? LEVELS[i + 1].id : null;
  const nextWasLocked = nextId !== null && !isUnlocked(profile, nextId);
  const hardWasLocked = !isHardUnlocked(profile, state.level);
  const cur = profile.results[state.mode][i];
  if (st > cur.stars || (st === cur.stars && state.integrity > cur.integrity)) {
    profile.results[state.mode][i] = { stars: st, integrity: state.integrity };
    res.best = true;
  }
  res.unlockedNext = nextWasLocked && nextId !== null && isUnlocked(profile, nextId);
  res.unlockedHard = hardWasLocked && isHardUnlocked(profile, state.level);
  return res;
}
