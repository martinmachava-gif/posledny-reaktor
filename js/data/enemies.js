// Tabuľka strojov (kapitola 7). Život je základ; v leveli sa násobí podľa levels.js (hp.mul, hp.growth).
// level = od ktorého levelu sa stroj smie objaviť (kapitola 2),
// cost = cena v rozpočte vlny (v tomto pomere sa medzi stroje vlny delí odmena za zničenie, kapitola 8),
// gap = rozostup za ďalším strojom pri vypúšťaní (s), size = polomer na kreslenie.
// Bežné stroje nemajú pevnú odmenu (ekonomika verzie 3); reward majú len bossovia.

export const ENEMY_ORDER = ['drone', 'scout', 'swarm', 'tank', 'shieldbearer', 'repairer', 'mothership'];
export const BOSS_ORDER = ['jammer', 'colossus', 'core'];

export const ENEMIES = {
  drone: { hp: 30, speed: 1.2, damage: 1, level: 1, cost: 1, gap: 0.8, size: 0.2 },
  scout: { hp: 18, speed: 2.4, damage: 1, level: 1, cost: 0.9, gap: 0.5, size: 0.17 },
  swarm: {
    hp: 8, speed: 1.6, damage: 1, level: 3, cost: 0.3, gap: 1.0, size: 0.11,
    group: [8, 12], groupGap: 0.14,
  },
  tank: { hp: 110, speed: 0.7, armor: 8, damage: 2, level: 2, cost: 4, gap: 1.4, size: 0.3 },
  shieldbearer: {
    hp: 50, shield: 60, speed: 1.0, damage: 2, level: 4, cost: 4, gap: 1.1, size: 0.25,
  },
  repairer: {
    hp: 60, speed: 1.0, damage: 1, level: 6, cost: 4.5, gap: 1.1, size: 0.24,
    heal: 6, healRange: 1.5,
  },
  mothership: {
    hp: 140, speed: 0.8, damage: 3, level: 7, cost: 7, gap: 1.6, size: 0.34,
    deathSpawn: { type: 'drone', count: 3 },
  },

  // Bossovia: prichádzajú v poslednej vlne svojho levelu; dôjdu k reaktoru = prehra
  jammer: {
    boss: true, hp: 150, speed: 0.55, reward: 80, damage: 999, cost: 0, gap: 2, size: 0.4,
    pulseEvery: 6, pulseRadius: 2.5, pulseDuration: 2.5,
  },
  colossus: {
    boss: true, hp: 250, armor: 12, shield: 120, speed: 0.38, reward: 150, damage: 999, cost: 0, gap: 2, size: 0.46,
    spawnEvery: 8, spawnType: 'drone', spawnCount: 4,
  },
  core: {
    boss: true, hp: 820, speed: 0.45, reward: 250, damage: 999, cost: 0, gap: 2, size: 0.48,
    shiftEvery: 7, shiftEnergies: ['thermo', 'cryo', 'electro', 'acid'],
    swarmAt: [0.75, 0.5, 0.25], swarmCount: 10, swarmType: 'swarm',
  },
};

// Tienený variant: od levelu, voči čomu môže byť imúnny. Odmenu dáva rovnakú ako netienený.
// Šanca na tienený balík je v dátach levelu (levels.js → shielded).
export const SHIELDED_VARIANT = {
  level: 7,
  energies: ['thermo', 'cryo'],
};
