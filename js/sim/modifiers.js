// Jediné miesto, kde sa z tabuliek, dát levelu a modifikátorov počítajú skutočné čísla hry.

import { GAME } from '../data/config.js';
import { TOWERS, TOWER_LEVELS, SELL_REFUND, PLATFORM_RANGE_BONUS } from '../data/towers.js';
import { ENEMIES } from '../data/enemies.js';
import { STATUSES } from '../data/reactions.js';
import { STRIKES } from '../data/strikes.js';

export function towerCost(state, type) {
  return Math.round(TOWERS[type].cost * state.mods.towerCost);
}

// Cena vylepšenia z úrovne `level` na level+1 (null = už max)
export function upgradeCost(state, tower) {
  if (tower.level >= TOWER_LEVELS.length) return null;
  return Math.round(TOWERS[tower.type].cost * TOWER_LEVELS[tower.level].costFactor * state.mods.towerCost);
}

// Dá sa veža ešte vrátiť za plnú cenu? (do GAME.refundTime s herného času po postavení, nevylepšená).
// Veža zo starej uloženej hry nemá čas postavenia – tá sa už vrátiť nedá.
export function canRefund(state, tower) {
  return !!state && tower.level === 1 && typeof tower.builtAt === 'number'
    && state.time - tower.builtAt < GAME.refundTime - 1e-9;
}

// Koľko sekúnd herného času ešte zostáva na vrátenie (0 = už nie)
export function refundLeft(state, tower) {
  return canRefund(state, tower) ? GAME.refundTime - (state.time - tower.builtAt) : 0;
}

// Hodnota predaja: 70 % všetkého, čo veža stála; počas poistky proti omylu plná cena
export function sellValue(tower, state = null) {
  if (canRefund(state, tower)) return tower.spent;
  return Math.floor(tower.spent * SELL_REFUND);
}

// Vypočíta efektívne štatistiky veže do objektu `out` (bez alokácie pri opakovanom volaní)
export function computeTowerStats(state, tower, onPlatform, out) {
  const base = TOWERS[tower.type];
  const lvl = TOWER_LEVELS[tower.level - 1];
  const m = state.mods;
  out.range = (base.range + lvl.range) * (onPlatform ? 1 + PLATFORM_RANGE_BONUS : 1) * m.towerRange;
  out.minRange = base.minRange || 0;
  out.damage = base.damage * lvl.damage * m.towerDamage;
  out.interval = base.interval;
  out.strength = lvl.strength * m.reactionStrength;
  out.rateBonus = base.rateBonus ? base.rateBonus[tower.level - 1] : 0;
  return out;
}

// Dosah veže danej úrovne na danom mieste (na náhľad stavby)
export function towerRange(state, type, onPlatform, level = 1) {
  const lvl = TOWER_LEVELS[level - 1];
  return (TOWERS[type].range + lvl.range) * (onPlatform ? 1 + PLATFORM_RANGE_BONUS : 1) * state.mods.towerRange;
}

export function statusDuration(state, status) {
  return STATUSES[status].duration * state.mods.statusDuration;
}

// Život stroja z vlny `wave`: základ × násobok levelu × (1 + rast × (vlna − 1))
export function hpScale(state, wave) {
  const hp = state._level.hp;
  return hp.mul * (1 + hp.growth * (wave - 1)) * state.mods.enemyHp;
}

export function bossHpScale(state, wave) {
  return hpScale(state, wave) * (state._level.hp.boss || 1);
}

export function enemySpeed(state, type) {
  return ENEMIES[type].speed * state.mods.enemySpeed;
}

// ---------------------------------------------------------------- ekonomika (verzia 3)
// Príjem určuje vlna, nie počet strojov. Výnos vlny = income.base + income.perWave × (vlna − 1).
// GAME.killShare (40 %) sa rozdelí medzi stroje vlny v pomere ich ceny v rozpočte vlny (plan.cost),
// zvyšok (60 %) je bonus po vlne. Kredity sú presné (aj zlomky); zobrazujú sa zaokrúhlené nadol.

export function waveIncome(state, wave) {
  const inc = state._level.income;
  return (inc.base + inc.perWave * (wave - 1)) * state.mods.waveIncome;
}

// Odmena za zničenie stroja typu `type` z plánu vlny `plan` (stroj, ktorý unikne, ju nedá)
export function killReward(state, type, plan) {
  if (!plan || !(plan.cost > 0)) return 0;
  return (waveIncome(state, plan.wave) * GAME.killShare * ENEMIES[type].cost) / plan.cost;
}

// Boss má vlastnú pevnú odmenu
export function bossReward(state, type) {
  return (ENEMIES[type].reward || 0) * state.mods.waveIncome;
}

// Bonus po vlne: vyplatí sa, keď z vlny nezostal na mape žiadny stroj
export function waveBonus(state, wave) {
  return waveIncome(state, wave) * (1 - GAME.killShare);
}

// Presné kredity: zlomkové odmeny sa sčítavajú bez zaokrúhľovania; hodnota, ktorá sa od celého čísla líši len
// chybou výpočtu s desatinnými číslami, sa naň pritiahne (aby 179,9999999999 nebolo menej ako 180 – zobrazené
// kredity musia stačiť na nákup).
const CREDIT_SNAP = 1e-6;
function exactCredits(v) {
  const r = Math.round(v);
  return Math.abs(v - r) < CREDIT_SNAP ? r : v;
}
export function addCredits(state, amount) {
  if (!(amount > 0)) return;
  state.credits = exactCredits(state.credits + amount);
  state.stats.creditsEarned = exactCredits(state.stats.creditsEarned + amount);
}

// Kredity na zobrazenie (zaokrúhlené nadol)
export function shownCredits(credits) {
  return Math.floor(credits + CREDIT_SNAP);
}

export function startCredits(level, mods) {
  return Math.round(level.startCredits * mods.startCredits);
}

// Kredity z ložísk po vlne (za každú vežu na ložisku)
export function oreIncome(state) {
  let n = 0;
  for (const t of state.towers) if (t._ore) n++;
  return Math.round(n * GAME.oreIncome * state.mods.oreIncome);
}

export function callEarlyBonus(state) {
  if (!(state.countdown > 0)) return 0;
  return Math.ceil(state.countdown - 1e-9) * GAME.callEarlyPerSecond;
}

// Čas nabíjania zásahu (s)
export function strikeChargeTime(state, kind) {
  return STRIKES[kind].charge * state.mods.strikeCharge;
}

export function strikeDamage(state) {
  return state._level.strike.damage * state.mods.towerDamage;
}

export function strikeStrength(state) {
  return state._level.strike.strength * state.mods.reactionStrength;
}

// Hviezdičky za výhru podľa zvyšnej integrity
export function starsFor(integrity) {
  if (integrity >= GAME.stars3) return 3;
  if (integrity >= GAME.stars2) return 2;
  return integrity > 0 ? 1 : 0;
}
