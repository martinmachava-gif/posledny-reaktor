// Seedovaný generátor náhody (mulberry32). Stav je obyčajné číslo => dá sa uložiť do JSON.
// Boj má vlastný prúd; vlny levelu sa generujú z pevného seedu levelu a čísla vlny (sú vždy rovnaké).

export function hashSeed(str) {
  // FNV-1a 32-bit
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h | 0;
}

function mix(h) {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) | 0;
}

export function createRngState(seed) {
  const h = hashSeed(seed);
  return { combat: mix(h ^ 0x165667b1) };
}

// Samostatný generátor (napr. pre jednu vlnu levelu): rnd(rs, 'main')
export function createStream(seed) {
  return { main: mix(hashSeed(seed) ^ 0x27d4eb2f) };
}

// Vráti číslo z intervalu [0, 1) a posunie stav prúdu `stream`.
export function rnd(rs, stream) {
  let t = (rs[stream] = (rs[stream] + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// Celé číslo z [min, max] vrátane
export function rndInt(rs, stream, min, max) {
  return min + Math.floor(rnd(rs, stream) * (max - min + 1));
}

// Vyberie kľúč podľa váh. `keys` je pole, `weightOf(k)` vráti váhu (>= 0).
export function pickWeighted(rs, stream, keys, weightOf) {
  let total = 0;
  for (let i = 0; i < keys.length; i++) total += Math.max(0, weightOf(keys[i]));
  if (total <= 0) return keys.length ? keys[0] : null;
  let r = rnd(rs, stream) * total;
  for (let i = 0; i < keys.length; i++) {
    r -= Math.max(0, weightOf(keys[i]));
    if (r < 0) return keys[i];
  }
  return keys[keys.length - 1];
}
