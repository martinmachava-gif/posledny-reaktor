// Stavy a reakcie (kapitola 6).

// Poradie stavov = index v poliach stavov na stroji
export const STATUS_ORDER = ['thermo', 'cryo', 'electro', 'acid'];

export const STATUSES = {
  thermo: { duration: 3, dps: 4 },
  cryo: { duration: 2, slow: 0.35 },
  electro: { duration: 2.5 },
  acid: { duration: 3, dps: 5 },
};

export const REACTION_ORDER = ['shock', 'explosion', 'plasma', 'superconductor', 'brittle', 'corrosion'];

export const REACTIONS = {
  shock: { pair: ['thermo', 'cryo'], damage: 45, armorBreak: 5 },
  explosion: { pair: ['thermo', 'acid'], damage: 40, radius: 1.2 },
  plasma: { pair: ['thermo', 'electro'], damage: 25, damageNoShield: 50, shieldBlock: 6 },
  superconductor: { pair: ['cryo', 'electro'], damage: 12, radius: 2.5, maxTargets: 4 },
  brittle: { pair: ['cryo', 'acid'], duration: 6, vuln: 0.3, shatterDamage: 30, shatterRadius: 1.2 },
  corrosion: { pair: ['electro', 'acid'], vuln: 0.2, maxStacks: 3 },
};

// Rýchle vyhľadanie reakcie podľa bitovej masky dvoch stavov
export const REACTION_BY_MASK = {};
for (const id of REACTION_ORDER) {
  const [a, b] = REACTIONS[id].pair;
  REACTION_BY_MASK[(1 << STATUS_ORDER.indexOf(a)) | (1 << STATUS_ORDER.indexOf(b))] = id;
}
