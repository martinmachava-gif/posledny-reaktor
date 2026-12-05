// Generátor vĺn levelu: téma, rozpočet, balíky strojov, delenie medzi otvorené brány, rozvrh vypúšťania.
// Vlna závisí len od levelu a čísla vlny (pevný seed), takže je pri každom hraní rovnaká.

import { createStream, rnd, rndInt, pickWeighted } from './rng.js';
import { ENEMIES, ENEMY_ORDER, SHIELDED_VARIANT } from '../data/enemies.js';
import { WAVE_THEMES, THEME_ORDER, WAVE_START_DELAY, BOSS_DELAY } from '../data/waves.js';
import { buildMap, gateOpenAt } from './map.js';

// Stroje, ktoré sa v leveli smú objaviť
export function levelEnemyTypes(level) {
  return ENEMY_ORDER.filter((t) => ENEMIES[t].level <= level.id);
}

export function waveBudget(level, wave) {
  const b = level.budget;
  const k = wave - 1;
  const shape = (level.waveBudget && level.waveBudget[wave - 1]) || 1;
  return (b.base + b.growth * k + (b.quad || 0) * k * k) * shape;
}

function themeAllowed(level, theme, types) {
  const need = WAVE_THEMES[theme].needs;
  return !need || types.includes(need);
}

function pickTheme(level, wave, rs, types) {
  const fixed = level.waveThemes && level.waveThemes[wave - 1];
  if (fixed && themeAllowed(level, fixed, types)) return fixed;
  return pickWeighted(rs, 'main', THEME_ORDER, (k) =>
    themeAllowed(level, k, types) ? (level.themes[k] || 0) : 0) || 'mixed';
}

const planCache = new Map();

// Plán vlny: { wave, theme, gates: [[{type, count, immune, boss}]], boss, total, cost }
// (cost = cena strojov vlny v rozpočte bez bossa; z nej sa delí odmena za zničenie). Výsledok je čisté JSON a nemení sa.
export function planWave(level, wave) {
  let perLevel = planCache.get(level);
  if (!perLevel) {
    perLevel = new Map();
    planCache.set(level, perLevel);
  }
  const hit = perLevel.get(wave);
  if (hit) return hit;
  const plan = generatePlan(level, wave);
  perLevel.set(wave, plan);
  return plan;
}

function generatePlan(level, wave) {
  const map = buildMap(level);
  const rs = createStream(level.seed + ':' + wave);
  const types = levelEnemyTypes(level);
  const theme = pickTheme(level, wave, rs, types);
  const mix = WAVE_THEMES[theme].mix;
  let budget = waveBudget(level, wave);
  const bossType = wave === level.waves ? level.boss : null;

  const packs = [];
  const minCost = Math.min(...types.map((t) => ENEMIES[t].cost * (ENEMIES[t].group ? ENEMIES[t].group[0] : 1)));
  let guard = 0;
  while (budget >= minCost && guard++ < 500) {
    const t = pickWeighted(rs, 'main', types, (k) => {
      const d = ENEMIES[k];
      const c = d.cost * (d.group ? d.group[0] : 1);
      return c <= budget ? (mix[k] ?? 0.15) : 0;
    });
    const d = ENEMIES[t];
    let count = 1;
    if (d.group) {
      count = rndInt(rs, 'main', d.group[0], d.group[1]);
      count = Math.max(d.group[0], Math.min(count, Math.floor(budget / d.cost)));
    }
    budget -= d.cost * count;
    let immune = null;
    if (level.id >= SHIELDED_VARIANT.level && level.shielded > 0 && rnd(rs, 'main') < level.shielded) {
      immune = SHIELDED_VARIANT.energies[rndInt(rs, 'main', 0, SHIELDED_VARIANT.energies.length - 1)];
    }
    packs.push({ type: t, count, immune });
  }
  if (packs.length === 0) packs.push({ type: types[0], count: 1, immune: null });

  // Premiešanie poradia (Fisher–Yates)
  for (let i = packs.length - 1; i > 0; i--) {
    const j = Math.floor(rnd(rs, 'main') * (i + 1));
    const tmp = packs[i];
    packs[i] = packs[j];
    packs[j] = tmp;
  }

  // Delenie medzi otvorené brány: balík ide na bránu s najmenším rozpočtom (vyvážené)
  const gates = map.gates.map(() => []);
  const open = [];
  map.gates.forEach((g, i) => { if (gateOpenAt(g, wave)) open.push(i); });
  const loads = map.gates.map(() => 0);
  for (const p of packs) {
    let best = open[0];
    for (const g of open) if (loads[g] < loads[best]) best = g;
    gates[best].push(p);
    loads[best] += ENEMIES[p.type].cost * p.count;
  }
  let total = 0;
  let cost = 0;
  for (const p of packs) {
    total += p.count;
    cost += ENEMIES[p.type].cost * p.count;
  }
  if (bossType) {
    gates[open[0]].push({ type: bossType, count: 1, immune: null, boss: true });
    total++;
  }
  const shape = level.waveSpacing && level.waveSpacing[wave - 1];
  const spacing = (level.spacing || 1) * (shape || 1);
  return { wave, theme, gates, boss: bossType, total, cost, spacing };
}

// Súhrn plánu pre náhľad: pre každú bránu zoznam {type, count, immune, boss}
export function summarizePlan(plan) {
  return plan.gates.map((list) => {
    const agg = new Map();
    for (const p of list) {
      const k = p.type + '|' + (p.immune || '');
      const prev = agg.get(k);
      if (prev) prev.count += p.count;
      else agg.set(k, { type: p.type, count: p.count, immune: p.immune || null, boss: !!p.boss });
    }
    return [...agg.values()];
  });
}

// Rozvrh vypúšťania: zoradený zoznam {t, gate, type, immune}. Rozostupy sa násobia plan.spacing (dáta levelu).
export function buildSchedule(plan) {
  const list = [];
  const k = plan.spacing || 1;
  plan.gates.forEach((packs, gate) => {
    let t = WAVE_START_DELAY;
    for (const p of packs) {
      const d = ENEMIES[p.type];
      if (p.boss) {
        t += BOSS_DELAY;
        list.push({ t, gate, type: p.type, immune: null });
        t += d.gap * k;
        continue;
      }
      for (let i = 0; i < p.count; i++) {
        list.push({ t, gate, type: p.type, immune: p.immune || null });
        t += d.group ? d.groupGap : d.gap * k;
      }
      if (d.group) t += d.gap * k;
    }
  });
  list.sort((a, b) => a.t - b.t || a.gate - b.gate);
  return list;
}
