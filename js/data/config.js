// Globálne čísla hry. Čísla jednotlivých levelov sú v data/levels.js, nie v logike.

// Verzia uloženého rozohraného levelu: mení sa pri každej zmene pravidiel simulácie (verzia 3 = nová ekonomika).
// Starší rozohraný level sa bez chyby zahodí.
export const SAVE_VERSION = 3;
// Verzia profilu (hviezdičky, objavené reakcie, videné rady) – mení sa len pri zmene jeho formátu,
// aby hráč pri zmene pravidiel neprišiel o postup.
export const PROFILE_VERSION = 2;

export const SIM_HZ = 30;
export const DT = 1 / SIM_HZ;

export const GAME = {
  integrity: 10,
  // Hviezdičky: 3 pri integrite aspoň stars3, 2 pri aspoň stars2, 1 za výhru
  stars3: 9,
  stars2: 5,
  // Keď vyjde posledný stroj vlny, beží odpočet do ďalšej (s)
  waveCountdown: 12,
  // Výnos vlny (kapitola 8, ekonomika verzie 3): táto časť sa rozdelí medzi stroje vlny ako odmena
  // za zničenie (v pomere ich ceny v rozpočte vlny), zvyšok je bonus po vlne
  killShare: 0.4,
  // Privolať skôr: kredity za každú ušetrenú sekundu odpočtu
  callEarlyPerSecond: 2,
  // Poistka proti omylu: vežu možno do tohto času (s herného času) po postavení vrátiť za plnú cenu,
  // ak nebola vylepšená
  refundTime: 5,
  // Ložisko: kredity po každej vlne za vežu na ložisku
  oreIncome: 6,
  // Magnetické pole: o koľko sú stroje pomalšie
  magnetSlow: 0.25,
  // Štít sa obnoví po tomto čase bez zásahu
  shieldRegenDelay: 2.5,
  // Pauza medzi reakciami na jednom stroji
  reactionCooldown: 1,
  // Maximálna hĺbka reťazenia reakcií (poistka proti nekonečnému reťazeniu)
  maxChainDepth: 24,
};

// Ťažký režim (kapitola 2). Level môže mať vlastné násobky (levels.js → hard), inak platia tieto.
export const HARD = {
  enemyHp: 1.2,
  enemySpeed: 1.05,
  startCredits: 0.9,
};

export const MODES = ['normal', 'hard'];

// Predvolené modifikátory štatistík. Všetky násobky sa uplatňujú len v js/sim/modifiers.js.
export function defaultMods() {
  return {
    towerDamage: 1,
    towerRange: 1,
    towerRate: 1,
    towerCost: 1,
    reactionStrength: 1,
    statusDuration: 1,
    enemyHp: 1,
    enemySpeed: 1,
    waveIncome: 1,
    oreIncome: 1,
    startCredits: 1,
    strikeCharge: 1,
  };
}

// Násobky ťažkého režimu pre level (vlastné z dát levelu, inak spoločné)
export function hardMods(level) {
  return Object.assign({}, HARD, (level && level.hard) || {});
}

// Modifikátory pre režim (a level – ťažký režim môže mať násobky po leveloch)
export function modeMods(mode, level = null) {
  const m = defaultMods();
  if (mode === 'hard') {
    const h = hardMods(level);
    m.enemyHp = h.enemyHp;
    m.enemySpeed = h.enemySpeed;
    m.startCredits = h.startCredits;
  }
  return m;
}
