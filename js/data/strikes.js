// Orbitálne zásahy (kapitola 5). Poškodenie a sila reakcie sú v dátach levelu (levels.js → strike).

export const STRIKE_ORDER = ['thermo', 'cryo'];

export const STRIKES = {
  // Termo úder: poškodenie + stav „horí“
  thermo: { radius: 1.3, charge: 22, status: 'thermo', damage: true },
  // Kryo impulz: stav „mrzne“ a úplné zastavenie (bossovia sa len spomalia)
  cryo: { radius: 1.6, charge: 28, status: 'cryo', stun: 1.5 },
};

// Zásah dopadne po tomto čase od odpálenia (s)
export const STRIKE_DELAY = 0.6;
// Na začiatku levelu sú zásahy nabité na túto časť
export const STRIKE_START_CHARGE = 0.5;
