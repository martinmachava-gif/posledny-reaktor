// Všetky texty v hre (po slovensky). Čísla v popisoch sa berú z dát, aby ostali v súlade s ladením.

import { GAME, hardMods } from './config.js';
import { REACTIONS as R, STATUSES as S } from './reactions.js';
import { STRIKES } from './strikes.js';
import { ENEMIES } from './enemies.js';

const num = (v) => String(Math.round(v * 100) / 100).replace('.', ',');
const pct = (v) => `${Math.round(v * 100)} %`;

export const T = {
  title: 'Posledný reaktor',
  subtitle: 'Obráň reaktor kolónie pred vlnami zdivočených strojov.',
  help: 'Pomocník',
  close: 'Zavrieť',
  menu: 'Menu',
  centerMap: 'Vycentrovať mapu',
  resume: 'Hrať ďalej',
  yes: 'Áno',
  no: 'Nie',

  // výber levelu
  levelSelect: 'Výber levelu',
  starsTotal: (n, max) => `★ ${n} / ${max}`,
  locked: 'Zamknutý',
  levelN: (n) => `Level ${n}`,
  continueGame: 'Pokračovať',
  continueLine: (n, name, w, total, hard) => `Level ${n} – ${name}${hard ? ' (ťažký)' : ''} · vlna ${w}/${total}`,
  confirmReplace: 'Rozohraný level sa stratí. Začať nový?',
  hardShort: 'ťažký',

  // karta levelu
  towersAvail: 'Veže',
  strikesAvail: 'Zásahy',
  news: 'Nové:',
  mode: 'Režim',
  modes: { normal: 'Normálny', hard: 'Ťažký' },
  hardLocked: 'Ťažký režim sa odomkne spolu s levelom.',
  normalDesc: 'Pokojnejšia hra. Ak ti príde ľahká, prepni na ťažký režim.',
  // násobky ťažkého režimu môžu byť po leveloch
  hardDesc: (level) => {
    const h = hardMods(level);
    return `Stroje majú +${pct(h.enemyHp - 1)} života a +${pct(h.enemySpeed - 1)} rýchlosti, ` +
      `štartové kredity −${pct(1 - h.startCredits)}. Hviezdičky sa počítajú zvlášť.`;
  },
  best: 'Najlepší výsledok',
  bestNone: 'Zatiaľ neprejdený',
  bestLine: (stars, integ) => `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)} · integrita ${integ}/${GAME.integrity}`,
  wavesCount: (n) => `${n} vĺn`,
  play: 'Hrať',

  // horná lišta
  integrity: 'Integrita',
  credits: 'Kredity',
  wave: 'Vlna',
  waveOf: (w, n) => `${w}/${n}`,
  speed: 'Rýchlosť',
  pause: 'Pauza',
  resumePlay: 'Pokračovať',
  paused: 'Pozastavené',

  // riadok vlny
  startWave: 'Spustiť vlnu',
  callEarly: (cr) => `Privolať +${cr}`,
  firstWave: (n) => `Vlna 1/${n}`,
  nextIn: (w, s) => `Vlna ${w} o ${s} s`,
  incoming: (w) => `Vlna ${w} prichádza`,
  lastWave: 'Posledná vlna',
  remaining: (n) => `Zostáva ${n}`,
  nextLabel: 'Ďalej:',
  bossWave: 'Boss',
  gateLetter: (i) => 'ABCDEFGH'[i] || '?',
  gateWarn: (w) => `Pozor: vo vlne ${w} sa otvorí ďalšia brána!`,
  gateOpened: 'Otvorila sa ďalšia brána!',
  gateClosed: 'zatvorená',
  themes: {
    warmup: 'rozcvička',
    mixed: 'zmiešaná',
    scouts: 'nápor skautov',
    armored: 'pancierová',
    swarm: 'rojová',
    shield: 'štítová',
    repair: 'opravárska',
  },
  shieldedAgainst: (energy) => `tienený: ${T.energies[energy]}`,
  // bonus po vlne (+ ložiská) sa vyplatí, keď z vlny nezostal na mape žiadny stroj; kredity sa zobrazujú nadol
  waveCleared: (w, cr) => `Koniec vlny ${w} · bonus +${Math.floor(cr + 1e-6)} kreditov`,
  calledEarly: (cr) => `Vlna privolaná · +${cr} kreditov`,

  // stavba a veža
  build: 'Postaviť',
  cancel: 'Zrušiť',
  // kruhová ponuka pri mieste
  ringPick: 'Vyber vežu',
  keyWave: 'Enter alebo medzerník',
  tapAgainBuild: 'Ťukni znova – postaví sa',
  maxShort: 'Max',
  refund: 'Vrátiť',
  targetShort: { first: 'Prvý', last: 'Posl.', strongest: 'Najsil.', closest: 'Najbl.' },
  statDamageShort: 'Pošk.',
  statStrengthShort: 'Sila',
  upgradeTo: (l, d0, d1, r0, r1) => `▲ Úroveň ${l}: pošk. ${d0} → ${d1}, dosah ${r0} → ${r1}`,
  upgradeAmp: (l, p) => `▲ Úroveň ${l}: zrýchlenie +${p} %`,
  targetHint: (a, b) => `Cieľ: ${a} → ${b}`,
  sellHint: (v) => `Predať za +${v} (potvrdíš ešte raz)`,
  refundHint: (v) => `Vrátiť za plnú cenu +${v} (potvrdíš ešte raz)`,
  confirmSell: (v) => `Ešte raz = predať za +${v}`,
  confirmRefund: (v) => `Ešte raz = vrátiť za +${v}`,
  refundLeft: (s) => `Vrátiť za plnú cenu ešte ${s} s`,
  refunded: (v) => `Veža vrátená · +${v} kreditov`,
  sold: (v) => `Veža predaná · +${v} kreditov`,
  noCredits: 'Málo kreditov',
  upgrade: 'Vylepšiť',
  maxLevel: 'Max. úroveň',
  sell: 'Predať',
  level: (l) => `Úroveň ${l}`,
  targeting: 'Cieľ',
  targetModes: { first: 'Prvý', last: 'Posledný', strongest: 'Najsilnejší', closest: 'Najbližší' },
  disabled: 'Vypnutá rušičkou',
  onPlatform: 'Plošina: +25 % dosah',
  onOre: (cr) => `Ložisko: +${cr} kreditov po každej vlne`,

  statRange: 'Dosah',
  statRate: 'Zrýchlenie',
  sec: (v) => `${v} s`,
  cells: (v) => `${v} b.`,
  minRange: (v) => ` (min. ${v})`,

  towers: {
    gun: { name: 'Guľomet', short: 'Guľomet', desc: 'Jeden cieľ. Lacný a spoľahlivý, ale pancier mu veľa uberie.' },
    flame: { name: 'Plameňomet', short: 'Plameň', desc: 'Zasiahne všetkých v kuželi 60°, dáva stav „horí“.' },
    cryo: { name: 'Kryo žiarič', short: 'Kryo', desc: 'Dáva stav „mrzne“ (spomalenie).' },
    arc: { name: 'Oblúková cievka', short: 'Cievka', desc: 'Preskočí na 3 ciele (každý skok −25 %), dáva stav „nabitý“.' },
    acid: { name: 'Kyselinový mínomet', short: 'Mínomet', desc: 'Výbuch 0,8; kaluž na 3 s dáva stav „leptá“. Min. dosah 1.' },
    rocket: { name: 'Raketomet', short: 'Raketa', desc: 'Navádzaná raketa, výbuch 1,0. Prenesie stavy cieľa na všetkých zasiahnutých.' },
    amp: { name: 'Zosilňovač', short: 'Zosilň.', desc: 'Veže v dosahu strieľajú rýchlejšie (nesčíta sa).' },
  },

  // orbitálne zásahy
  strikes: {
    thermo: {
      name: 'Termo úder', short: 'Termo',
      desc: `Polomer ${num(STRIKES.thermo.radius)}: poškodenie a stav „horí“. Nabíjanie ${STRIKES.thermo.charge} s.`,
    },
    cryo: {
      name: 'Kryo impulz', short: 'Kryo',
      desc: `Polomer ${num(STRIKES.cryo.radius)}: stav „mrzne“ a ${num(STRIKES.cryo.stun)} s úplné zastavenie ` +
        `(bossovia sa len spomalia). Nabíjanie ${STRIKES.cryo.charge} s.`,
    },
  },
  aimHint: 'Ťukni na mapu, kam má zásah dopadnúť.',
  strikeCharging: 'Nabíja sa',
  strikeOnlyInWave: 'Zásah sa dá použiť, keď idú vlny.',
  strikeDamage: (d, s) => `V tomto leveli: poškodenie ${Math.round(d)}, sila reakcie ${num(s)}.`,

  energies: {
    kinetic: 'kinetická',
    explosive: 'výbušná',
    thermo: 'termo',
    cryo: 'kryo',
    electro: 'elektro',
    acid: 'kyselina',
  },
  statuses: {
    thermo: { name: 'horí', desc: `${S.thermo.dps} poškodenie/s × sila reakcie, ${num(S.thermo.duration)} s` },
    cryo: { name: 'mrzne', desc: `pohyb −${pct(S.cryo.slow)}, ${num(S.cryo.duration)} s` },
    electro: { name: 'nabitý', desc: `sám nič, ${num(S.electro.duration)} s` },
    acid: { name: 'leptá', desc: `${S.acid.dps} poškodenie/s × sila reakcie, ${num(S.acid.duration)} s` },
  },
  reactions: {
    shock: { name: 'Tepelný šok', desc: `pancier 0 na ${R.shock.armorBreak} s, ${R.shock.damage} poškodenie` },
    explosion: { name: 'Výbuch', desc: `${R.explosion.damage} poškodenie všetkým do ${num(R.explosion.radius)} bunky` },
    plasma: {
      name: 'Plazma',
      desc: `zničí štít (${R.plasma.shieldBlock} s sa neobnovuje), ${R.plasma.damage} poškodenie; bez štítu ${R.plasma.damageNoShield}`,
    },
    superconductor: {
      name: 'Supravodič',
      desc: `výboj do ${R.superconductor.maxTargets} strojov do ${num(R.superconductor.radius)} bunky, ` +
        `každému ${R.superconductor.damage} a stav „nabitý“`,
    },
    brittle: {
      name: 'Krehkosť',
      desc: `${R.brittle.duration} s +${pct(R.brittle.vuln)} poškodenia; zničený praskne: ` +
        `${R.brittle.shatterDamage} do ${num(R.brittle.shatterRadius)} a „leptá“`,
    },
    corrosion: {
      name: 'Korózia',
      desc: `natrvalo +${pct(R.corrosion.vuln)} poškodenia (najviac ${R.corrosion.maxStacks}×), zruší tienenie`,
    },
  },
  discovered: (name) => `Objavená reakcia: ${name}`,
  unknownReaction: '???',
  unknownPair: '??? + ???',

  enemies: {
    drone: 'Dron',
    scout: 'Skaut',
    swarm: 'Roj',
    tank: 'Tank',
    shieldbearer: 'Štítový nosič',
    repairer: 'Opravár',
    mothership: 'Materská loď',
    jammer: 'Rušička',
    colossus: 'Kolos',
    core: 'Jadro roja',
  },
  enemyDesc: {
    drone: 'Bežný stroj.',
    scout: 'Rýchly a krehký.',
    swarm: `Chodí po ${ENEMIES.swarm.group[0]}–${ENEMIES.swarm.group[1]} kusoch.`,
    tank: `Pomalý, pancier ${ENEMIES.tank.armor}. Škoda reaktoru ${ENEMIES.tank.damage}.`,
    shieldbearer: 'Štít pohltí všetko poškodenie, obnoví sa po 2,5 s bez zásahu.',
    repairer: `Lieči stroje do ${num(ENEMIES.repairer.healRange)} bunky (nie seba).`,
    mothership: `Po zničení vypustí ${ENEMIES.mothership.deathSpawn.count} drony. Škoda reaktoru ${ENEMIES.mothership.damage}.`,
    jammer: `Boss: každých ${ENEMIES.jammer.pulseEvery} s vypne veže do ${num(ENEMIES.jammer.pulseRadius)} bunky na ${num(ENEMIES.jammer.pulseDuration)} s.`,
    colossus: `Boss: pancier ${ENEMIES.colossus.armor} a štít, veľmi pomalý, každých ${ENEMIES.colossus.spawnEvery} s vypustí ${ENEMIES.colossus.spawnCount} drony.`,
    core: `Boss: tienený voči jednej energii (podľa farby), každých ${ENEMIES.core.shiftEvery} s ju zmení; pri 75, 50 a 25 % života vypustí roj.`,
  },
  bossNote: 'Ak boss dôjde k reaktoru, je to prehra.',

  // mapa
  mapLegend: [
    ['.', 'Stavebné miesto – sem sa stavia (jedna veža na miesto).'],
    ['^', 'Plošina – veža na nej má +25 % dosah.'],
    ['$', `Ložisko – veža na ňom dáva +${GAME.oreIncome} kreditov po každej vlne.`],
    ['~', `Magnetické pole – stroje sú tu o ${pct(GAME.magnetSlow)} pomalšie.`],
    ['=', 'Tunel – stroj v ňom sa nedá zamerať ani zasiahnuť; vidno len jeho tieň.'],
    ['S', 'Brána – odtiaľto prichádzajú stroje.'],
    ['R', 'Reaktor – každý stroj, ktorý k nemu dôjde, uberie integritu.'],
  ],

  tips: {
    build: 'Ťukni na svietiace miesto pri trase a pri ňom vyber vežu. Myšou stačí jedno kliknutie, na dotyku ťukni na vežu dvakrát.',
    start: 'Keď budeš pripravený, spusti prvú vlnu. Ďalšie prídu samy na odpočet.',
    strike: 'Zásah je nabitý! Ťukni naň a potom na hlúčik strojov na mape.',
    callEarly: 'Mapa je prázdna? Privolaj ďalšiu vlnu skôr a získaš kredity navyše.',
    reaction: 'Reakcia! Dva rôzne stavy na jednom stroji spolu reagujú. Objavené reakcie nájdeš v pomocníkovi (?).',
  },
  ok: 'Rozumiem',

  // koniec levelu
  won: 'Reaktor ubránený!',
  lost: 'Reaktor padol',
  wonSub: (n) => `Level ${n} prejdený.`,
  lostSub: (w, n) => `Vydržal si do vlny ${w}/${n}.`,
  newBest: 'Nový najlepší výsledok!',
  unlockedNext: 'Odomkol sa ďalší level.',
  unlockedHard: 'Odomkol sa ťažký režim tohto levelu.',
  tryHardHint: 'Bez väčších strát! Ťažký režim ťa preverí viac.',
  tryHard: 'Skúsiť ťažký režim',
  statIntegrity: 'Zvyšná integrita',
  statKills: 'Zničené stroje',
  statReactions: 'Spustené reakcie',
  statStrikes: 'Orbitálne zásahy',
  statTime: 'Čas',
  nextLevel: 'Ďalší level',
  retry: 'Znova',
  toLevels: 'Výber levelu',
  campaignDone: 'Kampaň dokončená! Skús ťažký režim.',

  // menu
  restartLevel: 'Začať level znova',
  confirmRestart: 'Začať level od začiatku?',
  saveNote: 'Hra sa ukladá pri štarte každej vlny. Po návrate pokračuješ od toho miesta v pauze.',

  // zvuk
  sound: 'Zvuk',
  soundAll: 'Všetok zvuk',
  soundSfx: 'Efekty',
  soundHum: 'Hukot reaktora',
  soundVolume: 'Hlasitosť',
  soundOn: 'zapnutý',
  soundOff: 'vypnutý',
  sfxOn: 'zapnuté',
  sfxOff: 'vypnuté',
  volumes: { quiet: 'tichá', medium: 'stredná', loud: 'hlasná' },
  soundMuteKey: 'Zvuk zap./vyp. (M)',
  soundUnavailable: 'Tento prehliadač zvuk neprehrá – hra beží potichu.',

  // pomocník
  helpTowers: 'Veže',
  helpStrikes: 'Orbitálne zásahy',
  helpReactions: 'Reakcie',
  helpStatuses: 'Stavy',
  helpEnemies: 'Stroje a obrana',
  helpMap: 'Mapa',
  helpControls: 'Ovládanie',
  helpDefenseText: [
    'Pancier sa odpočíta z každého kinetického a výbušného zásahu (najmenej 1). Stavy a reakcie ho ignorujú.',
    'Štít pohlcuje všetko poškodenie a obnoví sa po 2,5 s bez zásahu. Stavy sa nanášajú aj cez štít.',
    'Tienený stroj (farebný obrys) je imúnny voči jednej energii. Tienenie ruší Korózia.',
    'Reakcia nastane, keď stroj dostane stav a už má iný. Oba stavy sa spotrebujú. Po reakcii má stroj 1 s pauzu.',
  ],
  helpStrikesText: [
    'Ťukni na tlačidlo zásahu a potom na miesto na mape. Zásah dopadne po 0,6 s. Opätovným ťuknutím na tlačidlo mierenie zrušíš.',
    'Zásahy spúšťajú reakcie rovnako ako veže: napr. Kryo impulz na horiace stroje = Tepelný šok.',
    'Na začiatku levelu sú nabité do polovice a nabíjajú sa len počas hry (nie v pauze).',
  ],
  helpWavesText: [
    `Prvú vlnu spúšťaš ty. Keď vyjde posledný stroj vlny, beží ${GAME.waveCountdown} s odpočet do ďalšej – vlny sa môžu prekrývať.`,
    `Kredity: každá vlna má pevný výnos. ${pct(GAME.killShare)} dostávaš postupne za zničené stroje (silnejší stroj ` +
      `dá viac), ${pct(1 - GAME.killShare)} ako bonus, keď z vlny nezostane na mape žiadny stroj. Stroj, ktorý unikne, ` +
      'svoju odmenu nedá. Drony a roj vypustené počas boja odmenu nedávajú; boss má vlastnú odmenu.',
    `Privolať skôr: ďalšia vlna príde hneď a dostaneš ${GAME.callEarlyPerSecond} kredity za každú ušetrenú sekundu.`,
    `Hviezdičky: 3 ★ pri integrite aspoň ${GAME.stars3}, 2 ★ pri aspoň ${GAME.stars2}, 1 ★ za výhru.`,
  ],
  helpControlsText: [
    'Stavba: ťukni (klikni) na svietiace miesto pri trase – priamo pri ňom sa ukáže ponuka veží. Myšou prejdenie ' +
      'nad vežu ukáže dosah a jedno kliknutie ju postaví. Na dotyku prvé ťuknutie vežu vyberie (dosah, ✓), ' +
      'druhé ťuknutie na tú istú vežu ju postaví.',
    'Veža: ťukni na ňu – pri nej sa ukáže Vylepšiť, Cieľ a Predať. Predaj potvrdíš druhým ťuknutím na to isté ' +
      `tlačidlo. Do ${GAME.refundTime} s po postavení môžeš vežu Vrátiť za plnú cenu (ak nebola vylepšená).`,
    'Viac veží rovnakého druhu: vyber kartu veže v paneli a ťukaj na miesta. Myšou kliknutie hneď postaví, ' +
      'na dotyku ťukni na to isté miesto ešte raz alebo na ✓. Zrušíš opätovným ťuknutím na kartu.',
    'Ťuknutie mimo, Esc alebo pravé tlačidlo myši ponuku zavrie. Ťuknutie na iné miesto ju presunie.',
    'Mapa: posun jedným prstom (myšou), priblíženie dvoma prstami alebo kolieskom.',
    'Klávesy: 1–7 veže (pri otvorenej ponuke hneď postavia), U vylepšiť, T cieľ, X predať alebo vrátiť (stlačiť ' +
      'dvakrát), Q a W zásahy, Enter alebo medzerník spustenie / privolanie vlny, P pauza, R rýchlosť (×1 → ×2 → ×3; ' +
      'aj + a − na numerickej klávesnici), M zvuk zap./vyp., Esc zrušenie.',
    'Stavať, vylepšovať a predávať sa dá kedykoľvek, aj počas vlny a v pauze.',
  ],
  levelsHelp: (l2, l3, f) =>
    `Úroveň 2: ${Math.round(l2.costFactor * 100)} % základnej ceny, poškodenie ×${f(l2.damage)}, dosah +${f(l2.range)}, ` +
    `sila reakcie ${f(l2.strength)}. Úroveň 3: ${Math.round(l3.costFactor * 100)} % základnej ceny, poškodenie ×${f(l3.damage)}, ` +
    `dosah +${f(l3.range)}, sila reakcie ${f(l3.strength)}. Predaj vráti 70 % všetkého, čo veža stála; ` +
    `do ${GAME.refundTime} s po postavení (bez vylepšenia) vrátiš vežu za plnú cenu.`,
  colTower: 'Veža',
  colEnergy: 'Energia',
  colCost: 'Cena',
  colRange: 'Dosah',
  colDamage: 'Pošk.',
  colInterval: 'Interval',
  colReaction: 'Reakcia',
  colPair: 'Stavy',
  colEffect: 'Účinok',

  // levely: názov a krátky text, ktorý novinku naučí
  levels: {
    1: {
      name: 'Prvý kontakt',
      news: 'Stroje idú od brány po trase k reaktoru. Stavaj na svetlé miesta pri trase; plošina dáva +25 % dosah. ' +
        'Termo úder z orbity: ťukni naň a potom na hlúčik strojov.',
    },
    2: {
      name: 'Mráz a oheň',
      news: 'Tank má pancier – guľomet mu skoro neublíži. Horiaci stroj, ktorý zamrzne (alebo naopak), utrpí Tepelný šok: ' +
        'príde o pancier a dostane poškodenie. Kryo impulz zastaví stroje na mieste.',
    },
    3: {
      name: 'Dve brány',
      news: 'Stroje prichádzajú z dvoch brán, vlna sa delí medzi ne (náhľad vlny ukazuje A a B). ' +
        'Oblúková cievka preskakuje medzi strojmi – ideálna na roj.',
    },
    4: {
      name: 'Krátka cesta',
      news: 'Krátka trasa a málo miest – každé sa počíta. Štítový nosič pohltí poškodenie štítom; Plazma (termo + elektro) ' +
        'ho zničí. Kyselinový mínomet strieľa ďaleko a nechá kaluž.',
    },
    5: {
      name: 'Rázcestie',
      news: `Trasa sa delí a stroje sa striedajú vľavo a vpravo. Ložisko ($) dáva +${GAME.oreIncome} kreditov po každej vlne. ` +
        'Raketomet prenesie stavy na okolie. Na konci príde Rušička – vypína veže v okolí.',
    },
    6: {
      name: 'Tunel',
      news: 'V tuneli sa stroj nedá zamerať ani zasiahnuť, vidno len jeho tieň – stráž východy. ' +
        'Zosilňovač zrýchli streľbu veží okolo. Opravár lieči stroje v okolí.',
    },
    7: {
      name: 'Špirála',
      news: 'Veľmi dlhá trasa okolo reaktora. Materská loď po zničení vypustí drony. ' +
        'Tienené stroje (farebný obrys) sú imúnne voči jednej energii – Korózia tienenie zruší.',
    },
    8: {
      name: 'Tri brány',
      news: 'Tri brány a málo kreditov – trasy sa stretnú pred reaktorom. ' +
        'Na konci príde Kolos: pancier, štít a každých pár sekúnd vypustí drony.',
    },
    9: {
      name: 'Križovatka',
      news: 'Trasa križuje samu seba: veža pri križovatke strieľa na stroje dvakrát. ' +
        '„Prvý“ = stroj s najkratšou zvyšnou cestou. Magnetické pole stroje spomalí.',
    },
    10: {
      name: 'Jadro roja',
      news: 'Druhá brána sa otvorí vo vlne 6 (hra ťa vopred upozorní). Jadro roja mení tienenie každých 7 s ' +
        '(vidno podľa farby) a pri strate života vypúšťa roj.',
    },
  },
};
