// Tabuľka veží (kapitola 4). Dosah v bunkách, interval v sekundách.
// Zmeny oproti NAVRH.md (ladenie botom) sú uvedené v správe k verzii 2.

export const TOWER_ORDER = ['gun', 'flame', 'cryo', 'arc', 'acid', 'rocket', 'amp'];

export const TOWERS = {
  gun: {
    energy: 'kinetic', cost: 50, range: 2.6, damage: 7, interval: 0.35,
    attack: 'bullet',
  },
  flame: {
    energy: 'thermo', cost: 90, range: 1.7, damage: 6, interval: 0.2,
    attack: 'cone', coneDeg: 60, status: 'thermo',
  },
  cryo: {
    energy: 'cryo', cost: 80, range: 2.2, damage: 4, interval: 0.5,
    attack: 'beam', status: 'cryo',
  },
  arc: {
    energy: 'electro', cost: 110, range: 2.4, damage: 14, interval: 0.9,
    attack: 'chain', chainTargets: 3, chainFalloff: 0.25, chainRange: 1.6, status: 'electro',
  },
  acid: {
    energy: 'acid', cost: 100, range: 3.5, minRange: 1.0, damage: 10, interval: 1.6,
    attack: 'shell', splash: 0.8, flightTime: 0.7, puddleTime: 3, puddleRadius: 0.8, status: 'acid',
  },
  rocket: {
    energy: 'explosive', cost: 140, range: 4.5, minRange: 1.2, damage: 60, interval: 2.5,
    attack: 'missile', splash: 1.0, missileSpeed: 4.5, transfer: true,
  },
  amp: {
    energy: null, cost: 70, range: 2, damage: 0, interval: 0,
    attack: 'aura', rateBonus: [0.35, 0.5, 0.65],
  },
};

// Úrovne: cena vylepšenia ako násobok základnej ceny, poškodenie, dosah, sila reakcie
export const TOWER_LEVELS = [
  { costFactor: 1, damage: 1, range: 0, strength: 1 },
  { costFactor: 0.75, damage: 1.45, range: 0.2, strength: 1.5 },
  { costFactor: 1.25, damage: 2.1, range: 0.4, strength: 2.2 },
];

export const MAX_LEVEL = TOWER_LEVELS.length;
export const SELL_REFUND = 0.7;
export const PLATFORM_RANGE_BONUS = 0.25;
export const TARGETING = ['first', 'last', 'strongest', 'closest'];

// Farby energií – rovnaké všade (mapa, UI, stavy)
export const ENERGY_COLORS = {
  kinetic: '#e8edf2',
  explosive: '#b9c2cc',
  thermo: '#ff8a2a',
  cryo: '#38e0d0',
  electro: '#b46cff',
  acid: '#7be84a',
  none: '#ffd84a',
};
