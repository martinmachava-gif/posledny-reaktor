// Témy vĺn (kapitola 8). Rozpočet, rast a výber tém sú v dátach levelu (levels.js).

// Prvý stroj vlny ide po tomto čase od spustenia (s)
export const WAVE_START_DELAY = 0.6;
// Boss ide za ostatnými strojmi svojej brány s týmto odstupom (s)
export const BOSS_DELAY = 1.5;

// Témy: váhy typov strojov (neuvedený typ má malú váhu 0,15, uvedená 0 = nikdy);
// needs = stroj, bez ktorého téma nemá zmysel (musí byť v leveli dostupný)
export const WAVE_THEMES = {
  // rozcvička na začiatok levelu: len drony a skauti
  warmup: { mix: { drone: 3, scout: 2, swarm: 0, tank: 0, shieldbearer: 0, repairer: 0, mothership: 0 } },
  mixed: { mix: { drone: 3, scout: 2, swarm: 1.2, tank: 1.4, shieldbearer: 1.2, repairer: 0.8, mothership: 0.7 } },
  scouts: { needs: 'scout', mix: { scout: 6, drone: 1, swarm: 0.6 } },
  armored: { needs: 'tank', mix: { tank: 5, drone: 1, mothership: 1.2 } },
  swarm: { needs: 'swarm', mix: { swarm: 6, drone: 1, scout: 1 } },
  shield: { needs: 'shieldbearer', mix: { shieldbearer: 5, drone: 1, tank: 1 } },
  repair: { needs: 'repairer', mix: { repairer: 3, tank: 2, drone: 2, shieldbearer: 1 } },
};

export const THEME_ORDER = Object.keys(WAVE_THEMES);
