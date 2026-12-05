// Vlny s odpočtom a prekrývaním, privolanie skôr, zásahy, veže, hviezdičky, odomykanie, ťažký režim,
// ukladanie a načítanie, zhoda dvoch rovnakých hier (kapitoly 4, 5, 8, 10 a 11).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, applyAction, step, serialize, deserialize, isOver, towerById, strikeReady, stars,
} from '../js/sim/game.js';
import { planWave, buildSchedule } from '../js/sim/waves.js';
import {
  starsFor, callEarlyBonus, strikeDamage, strikeChargeTime, waveIncome, killReward, waveBonus, sellValue,
} from '../js/sim/modifiers.js';
import { ENEMIES } from '../js/data/enemies.js';
import { TOWERS } from '../js/data/towers.js';
import { STRIKES, STRIKE_DELAY, STRIKE_START_CHARGE } from '../js/data/strikes.js';
import { GAME, HARD, DT, SAVE_VERSION, hardMods } from '../js/data/config.js';
import { LEVELS, levelById } from '../js/data/levels.js';
import { playLevel, makeBot } from '../tools/bots.mjs';
import {
  saveGame, loadGame, savedGameInfo, clearGame, loadProfile, saveProfile, recordResult, defaultProfile,
  isUnlocked, isHardUnlocked, levelStars, totalStars, KEY_GAME, KEY_PROFILE,
} from '../js/save.js';
import { arena, enemyAt, memoryStorage } from './helpers.mjs';
import * as combat from '../js/sim/combat.js';

const sec = (s, t) => {
  for (let i = 0; i < Math.round(t / DT) && !isOver(s); i++) step(s);
};

// Hra, v ktorej sa nedá prehrať (na testy vĺn bez veží)
function immortal(levelId) {
  const s = createGame(levelId);
  s.integrity = 1e9;
  return s;
}

test('vylepšenie stojí 75 % a 125 %, predaj vráti 70 %; veža mimo levelu sa nedá postaviť', () => {
  const s = createGame(7);
  s.credits = 10000;
  const { cx, cy } = s._m.buildCells.find((c) => !c.platform);
  const id = applyAction(s, { type: 'build', tower: 'arc', cx, cy }).id;
  const c0 = s.credits;
  applyAction(s, { type: 'upgrade', id });
  assert.equal(c0 - s.credits, Math.round(TOWERS.arc.cost * 0.75));
  const c1 = s.credits;
  applyAction(s, { type: 'upgrade', id });
  assert.equal(c1 - s.credits, Math.round(TOWERS.arc.cost * 1.25));
  assert.equal(applyAction(s, { type: 'upgrade', id }).ok, false, 'najviac 3 úrovne');
  const t = towerById(s, id);
  assert.equal(t._s.damage, TOWERS.arc.damage * 2.1);
  assert.ok(Math.abs(t._s.range - (TOWERS.arc.range + 0.4)) < 1e-9);
  assert.equal(t._s.strength, 2.2);
  const spent = t.spent;
  const c2 = s.credits;
  applyAction(s, { type: 'sell', id });
  assert.equal(s.credits - c2, Math.floor(spent * 0.7));
  assert.equal(applyAction(s, { type: 'target', id: 12345, mode: 'first' }).ok, false);
  // level 1 má len guľomet a plameňomet
  const l1 = createGame(1);
  const c = l1._m.buildCells[0];
  assert.equal(applyAction(l1, { type: 'build', tower: 'cryo', cx: c.cx, cy: c.cy }).ok, false);
  assert.equal(applyAction(l1, { type: 'build', tower: 'gun', cx: c.cx, cy: c.cy }).ok, true);
  // na trasu ani na skalu sa stavať nedá
  const r = l1._m.routes[0];
  assert.equal(applyAction(l1, { type: 'build', tower: 'gun', cx: r.xs[3] - 0.5, cy: r.ys[3] - 0.5 }).ok, false);
});

test('poistka proti omylu: do 5 s herného času vrátenie za plnú cenu, po vylepšení alebo neskôr 70 %', () => {
  const s = createGame(1);
  s.credits = 1000;
  const [c1, c2, c3] = s._m.buildCells;
  // pred prvou vlnou herný čas stojí – vrátiť sa dá
  const a = applyAction(s, { type: 'build', tower: 'gun', cx: c1.cx, cy: c1.cy }).id;
  const c0 = s.credits;
  const r = applyAction(s, { type: 'sell', id: a });
  assert.equal(r.refund, true);
  assert.equal(s.credits - c0, TOWERS.gun.cost, 'plná cena');
  // počas vlny: 4,9 s po postavení ešte plná cena, po 5 s už 70 %
  s.integrity = 1e9;
  applyAction(s, { type: 'callWave' });
  const b = applyAction(s, { type: 'build', tower: 'gun', cx: c1.cx, cy: c1.cy }).id;
  sec(s, 4.9);
  assert.equal(sellValue(towerById(s, b), s), TOWERS.gun.cost);
  sec(s, 0.2);
  assert.equal(sellValue(towerById(s, b), s), Math.floor(TOWERS.gun.cost * 0.7));
  const c4 = s.credits;
  assert.equal(applyAction(s, { type: 'sell', id: b }).refund, false);
  assert.equal(s.credits - c4, Math.floor(TOWERS.gun.cost * 0.7));
  // vylepšená veža sa za plnú cenu nevracia ani hneď
  const d = applyAction(s, { type: 'build', tower: 'gun', cx: c2.cx, cy: c2.cy }).id;
  applyAction(s, { type: 'upgrade', id: d });
  const spent = towerById(s, d).spent;
  const c5 = s.credits;
  applyAction(s, { type: 'sell', id: d });
  assert.equal(s.credits - c5, Math.floor(spent * 0.7));
  // uloženie a načítanie zachová čas postavenia; stará uložená hra bez neho funguje (bez vrátenia)
  const e = applyAction(s, { type: 'build', tower: 'gun', cx: c3.cx, cy: c3.cy }).id;
  const back = deserialize(serialize(s));
  assert.equal(sellValue(towerById(back, e), back), TOWERS.gun.cost);
  const old = JSON.parse(serialize(s));
  for (const t of old.towers) delete t.builtAt;
  const loaded = deserialize(JSON.stringify(old));
  assert.equal(sellValue(towerById(loaded, e), loaded), Math.floor(TOWERS.gun.cost * 0.7));
  sec(loaded, 1);
  assert.equal(applyAction(loaded, { type: 'sell', id: e }).ok, true);
});

test('plošina dáva +dosah; ložisko dáva kredity po každej vlne', () => {
  const s = createGame(9);
  s.credits = 10000;
  const plat = s._m.buildCells.find((c) => c.platform);
  const norm = s._m.buildCells.find((c) => !c.platform && !c.ore);
  const ore = s._m.buildCells.find((c) => c.ore);
  const a = towerById(s, applyAction(s, { type: 'build', tower: 'gun', cx: plat.cx, cy: plat.cy }).id);
  const b = towerById(s, applyAction(s, { type: 'build', tower: 'gun', cx: norm.cx, cy: norm.cy }).id);
  assert.ok(a._s.range > b._s.range);
  applyAction(s, { type: 'build', tower: 'gun', cx: ore.cx, cy: ore.cy });
  s.integrity = 1e9;
  applyAction(s, { type: 'callWave' });
  const ends = [];
  while (ends.length < 1 && !isOver(s)) {
    step(s);
    for (const ev of s.events) if (ev.type === 'waveEnd') ends.push(ev);
    s.events.length = 0;
  }
  // bonus po vlne 1 = 60 % výnosu vlny 1 (income.base) + ložisko
  const L = levelById(9);
  assert.ok(Math.abs(ends[0].b - (L.income.base * (1 - GAME.killShare) + GAME.oreIncome)) < 1e-6);
});

test('zosilňovač: +20 % rýchlosť streľby, viac zosilňovačov sa nesčíta', () => {
  const s = arena(7);
  s.credits = 10000;
  const build = s._m.buildCells.map((c) => [c.cx, c.cy]);
  const around = ([gx, gy]) => build.filter(([x, y]) => (x !== gx || y !== gy) && (x - gx) ** 2 + (y - gy) ** 2 <= 2.25);
  const [gx, gy] = build.find((c) => around(c).length >= 2);
  const gid = applyAction(s, { type: 'build', tower: 'gun', cx: gx, cy: gy }).id;
  const nb = around([gx, gy]);
  applyAction(s, { type: 'build', tower: 'amp', cx: nb[0][0], cy: nb[0][1] });
  applyAction(s, { type: 'build', tower: 'amp', cx: nb[1][0], cy: nb[1][1] });
  const g = towerById(s, gid);
  assert.equal(g._amps.length, 2);
  const e = enemyAt(s, 'drone', gx + 0.5, gy + 1.2, { hp: 1e9, armor: 0 });
  let shots = 0;
  let prev = e.hp;
  for (let i = 0; i < 7 * 30; i++) {
    combat.stepTowers(s);
    if (e.hp < prev) shots++;
    prev = e.hp;
  }
  const rate = 1 + TOWERS.amp.rateBonus[0];
  const expected = 7 / (TOWERS.gun.interval / rate);
  assert.ok(Math.abs(shots - expected) <= 1, `výstrely ${shots}, očakávané ${expected.toFixed(1)}`);
});

test('integrita 10: bežný stroj uberie podľa tabuľky, boss pri reaktore = prehra', () => {
  const s = arena(8);
  s.enemies.push(); // nič
  const r = s._m.routes[0];
  combat.spawnEnemy(s, 'tank', 0, r.len - 0.01, null, 1);
  combat.spawnEnemy(s, 'drone', 0, 1, null, 1).speed = 0;
  step(s);
  assert.equal(GAME.integrity, 10);
  assert.equal(s.integrity, GAME.integrity - ENEMIES.tank.damage);
  assert.equal(s.phase, 'run');
  combat.spawnEnemy(s, 'colossus', 0, r.len - 0.01, null, 1);
  step(s);
  assert.equal(s.phase, 'lost');
  assert.equal(s.integrity, 0);
});

test('prvú vlnu spustí hráč; ďalšie prídu samy po odpočte (12 s); privolanie skôr dá 2 kr za sekundu', () => {
  const s = immortal(2);
  sec(s, 5);
  assert.equal(s.wave, 0, 'bez spustenia nič nejde');
  assert.equal(s.time, 0);
  assert.equal(applyAction(s, { type: 'callWave' }).ok, true);
  assert.equal(s.wave, 1);
  assert.equal(applyAction(s, { type: 'callWave' }).ok, false, 'počas vypúšťania sa nedá privolať');
  while (s.schedIdx < s.schedule.length) step(s);
  step(s);
  assert.ok(Math.abs(s.countdown - GAME.waveCountdown) < 2 * DT, 'odpočet začal');
  sec(s, 5);
  assert.equal(s.wave, 1);
  const cr = s.credits;
  const bonus = callEarlyBonus(s);
  assert.equal(bonus, Math.ceil(s.countdown - 1e-9) * GAME.callEarlyPerSecond);
  const left = GAME.waveCountdown - 5;
  assert.ok(bonus >= (left - 1) * GAME.callEarlyPerSecond && bonus <= left * GAME.callEarlyPerSecond);
  const res = applyAction(s, { type: 'callWave' });
  assert.equal(res.ok, true);
  assert.equal(res.bonus, bonus);
  assert.equal(s.credits, cr + bonus);
  assert.equal(s.wave, 2);
  assert.equal(s.countdown, 0);
  // bez privolania príde ďalšia vlna presne po odpočte
  while (s.schedIdx < s.schedule.length) step(s);
  step(s);
  const t0 = s.time;
  while (s.wave === 2) step(s);
  assert.ok(Math.abs(s.time - t0 - GAME.waveCountdown) < 2 * DT);
});

test('vlny sa prekrývajú; bonus a ložisko sa platia raz za vlnu; výhra až po poslednej vlne a prázdnej mape', () => {
  for (const id of [1, 3, 6]) { // levely bez bossa (boss pri reaktore = prehra aj pri „nesmrteľnej“ hre)
    const s = immortal(id);
    const L = levelById(id);
    applyAction(s, { type: 'callWave' });
    const ends = new Map();
    let overlap = false;
    let wonEarly = false;
    while (!isOver(s)) {
      step(s);
      const waves = new Set(s.enemies.map((e) => e.wave));
      if (waves.size > 1) overlap = true;
      for (const ev of s.events) {
        if (ev.type === 'waveEnd') ends.set(ev.a, (ends.get(ev.a) || 0) + 1);
      }
      s.events.length = 0;
      if (s.phase === 'won' && (s.wave < L.waves || s.enemies.length)) wonEarly = true;
    }
    assert.equal(s.phase, 'won', `level ${id}`);
    assert.equal(wonEarly, false);
    assert.ok(overlap, `level ${id}: vlny sa prekrývali`);
    assert.equal(ends.size, L.waves, 'každá vlna skončila');
    for (const [, n] of ends) assert.equal(n, 1, 'bonus raz za vlnu');
    assert.equal(s.stats.wavesCleared, L.waves);
  }
});

test('boss len v poslednej vlne; typy strojov od svojho levelu', () => {
  for (const L of LEVELS) {
    for (let w = 1; w <= L.waves; w++) {
      const plan = planWave(L, w);
      const sch = buildSchedule(plan);
      const bosses = sch.filter((x) => ENEMIES[x.type].boss).map((x) => x.type);
      if (w === L.waves && L.boss) assert.deepEqual(bosses, [L.boss], `level ${L.id}`);
      else assert.deepEqual(bosses, [], `level ${L.id} vlna ${w}`);
      for (const x of sch) {
        if (!ENEMIES[x.type].boss) assert.ok(ENEMIES[x.type].level <= L.id, `${x.type} v leveli ${L.id}`);
      }
    }
  }
});

test('zásahy: na začiatku do polovice, nabíjajú sa len počas hry, dopadnú po 0,6 s', () => {
  const s = createGame(4);
  for (const k of ['thermo', 'cryo']) {
    assert.ok(Math.abs(s.strikes[k] - STRIKES[k].charge * STRIKE_START_CHARGE) < 1e-9);
  }
  assert.equal(applyAction(s, { type: 'strike', kind: 'thermo', x: 4, y: 4 }).ok, false, 'pred vlnou nie');
  sec(s, 30);
  assert.ok(Math.abs(s.strikes.thermo - STRIKES.thermo.charge * STRIKE_START_CHARGE) < 1e-9, 'pred vlnou sa nenabíja');
  s.integrity = 1e9;
  applyAction(s, { type: 'callWave' });
  assert.equal(strikeReady(s, 'thermo'), false);
  assert.equal(applyAction(s, { type: 'strike', kind: 'thermo', x: 4, y: 4 }).ok, false, 'nenabitý');
  sec(s, STRIKES.thermo.charge * (1 - STRIKE_START_CHARGE) + 0.1);
  assert.equal(strikeReady(s, 'thermo'), true);
  // cieľ: stroj na trase
  const e = combat.spawnEnemy(s, 'drone', 0, 3, null, 1);
  e.hp = e.maxHp = 1000;
  e.speed = 0;
  const boss = combat.spawnEnemy(s, 'jammer', 0, 3, null, 1);
  boss.speed = 0;
  assert.equal(applyAction(s, { type: 'strike', kind: 'thermo', x: e.x, y: e.y }).ok, true);
  assert.equal(s.strikes.thermo, 0);
  assert.equal(applyAction(s, { type: 'strike', kind: 'thermo', x: e.x, y: e.y }).ok, false);
  sec(s, STRIKE_DELAY - 2 * DT);
  assert.equal(e.hp, 1000, 'ešte nedopadol');
  sec(s, 3 * DT);
  assert.ok(Math.abs(e.hp - (1000 - strikeDamage(s))) < 1, 'poškodenie z dát levelu');
  assert.ok(e.st[combat.ST.thermo] > 0, 'horí');
  // kryo impulz: reakcia s „horí“ a zastavenie (boss sa nezastaví)
  s.strikes.cryo = strikeChargeTime(s, 'cryo');
  const r0 = s.stats.reactions;
  applyAction(s, { type: 'strike', kind: 'cryo', x: e.x, y: e.y });
  sec(s, STRIKE_DELAY + DT);
  assert.ok(s.stats.reactions > r0, 'zásah spustil reakciu');
  assert.ok(e.stunT > 0);
  assert.equal(boss.stunT, 0);
  const d = e.dist;
  e.speed = 1;
  sec(s, 0.3);
  assert.equal(e.dist, d, 'zastavený stroj stojí');
  // mimo mapy alebo neznámy zásah = chyba
  s.strikes.cryo = 1e9;
  assert.equal(applyAction(s, { type: 'strike', kind: 'cryo', x: -1, y: 4 }).ok, false);
  assert.equal(applyAction(s, { type: 'strike', kind: 'laser', x: 1, y: 4 }).ok, false);
  // level 1 má len termo úder
  assert.deepEqual(Object.keys(createGame(1).strikes), ['thermo']);
});

test('hviezdičky 9+ / 5+ / výhra; odomykanie levelov a ťažkého režimu', () => {
  assert.equal(starsFor(10), 3);
  assert.equal(starsFor(9), 3);
  assert.equal(starsFor(8), 2);
  assert.equal(starsFor(5), 2);
  assert.equal(starsFor(4), 1);
  assert.equal(starsFor(1), 1);
  const p = defaultProfile();
  assert.equal(isUnlocked(p, 1), true);
  assert.equal(isUnlocked(p, 2), false);
  // ťažký režim je dostupný hneď pri odomknutom leveli, pri zamknutom nie
  assert.equal(isHardUnlocked(p, 1), true);
  assert.equal(isHardUnlocked(p, 2), false);
  const s = createGame(1);
  s.phase = 'won';
  s.integrity = 6;
  assert.equal(stars(s), 2);
  const r = recordResult(p, s);
  assert.deepEqual(r, { stars: 2, best: true, unlockedNext: true, unlockedHard: false });
  assert.equal(isUnlocked(p, 2), true);
  assert.equal(isUnlocked(p, 3), false);
  assert.equal(isHardUnlocked(p, 1), true);
  // horší výsledok neprepíše lepší
  s.integrity = 3;
  assert.equal(recordResult(p, s).best, false);
  assert.equal(levelStars(p, 1), 2);
  // prehra nič nezapíše
  const lost = createGame(2);
  lost.phase = 'lost';
  assert.equal(recordResult(p, lost).stars, 0);
  assert.equal(isUnlocked(p, 3), false);
  // ťažký režim sa počíta zvlášť
  const h = createGame(1, 'hard');
  h.phase = 'won';
  h.integrity = 10;
  recordResult(p, h);
  assert.equal(levelStars(p, 1, 'hard'), 3);
  assert.equal(totalStars(p), 5);
  // výhra v ťažkom režime tiež odomkne ďalší level
  const p2 = defaultProfile();
  const h2 = createGame(1, 'hard');
  h2.phase = 'won';
  h2.integrity = 4;
  assert.equal(recordResult(p2, h2).unlockedNext, true);
  assert.equal(isUnlocked(p2, 2), true);
  assert.equal(isHardUnlocked(p2, 2), true);
});

test('ťažký režim: stroje viac života a rýchlejšie, menej štartových kreditov (násobky z configu)', () => {
  for (const L of LEVELS) {
    const H = hardMods(L);
    const n = createGame(L.id);
    const h = createGame(L.id, 'hard');
    assert.equal(h.credits, Math.round(L.startCredits * H.startCredits));
    assert.equal(n.credits, L.startCredits);
    const a = combat.spawnEnemy(n, 'tank', 0, 0, null, 1);
    const b = combat.spawnEnemy(h, 'tank', 0, 0, null, 1);
    assert.ok(Math.abs(b.maxHp / a.maxHp - H.enemyHp) < 1e-6);
    assert.ok(Math.abs(b.speed / a.speed - H.enemySpeed) < 1e-9);
    assert.ok(H.enemyHp > 1 && H.enemySpeed >= 1 && H.startCredits <= 1);
  }
  assert.ok(HARD.enemyHp > 1 && HARD.enemySpeed > 1 && HARD.startCredits < 1);
});

// Ekonomika verzie 3 (kap. 7): výnos vlny = 40 % za zničené stroje (podľa ceny v rozpočte) + 60 % bonus po vlne
const killAll = (s, spare = () => false) => {
  for (const e of s.enemies) if (!e.dead && !spare(e)) combat.damageEnemy(s, e, 1e12, 'test', null, 0);
};

test('ekonomika: odmeny za stroje vlny dajú spolu 40 % výnosu, bonus 60 %; boss má pevnú odmenu', () => {
  for (const L of LEVELS) {
    const s = createGame(L.id);
    for (let w = 1; w <= L.waves; w++) {
      const plan = planWave(L, w);
      let sum = 0;
      for (const it of buildSchedule(plan)) if (!ENEMIES[it.type].boss) sum += killReward(s, it.type, plan);
      const inc = waveIncome(s, w);
      assert.ok(Math.abs(inc - (L.income.base + L.income.perWave * (w - 1))) < 1e-9);
      assert.ok(Math.abs(sum - inc * GAME.killShare) < 1e-6, `L${L.id} vlna ${w}: ${sum} vs ${inc * GAME.killShare}`);
      assert.ok(Math.abs(waveBonus(s, w) - inc * (1 - GAME.killShare)) < 1e-9);
      // tienený stroj dáva rovnako ako netienený (odmena podľa typu, nie podľa tieňa)
    }
    const boss = Object.keys(ENEMIES).find((k) => ENEMIES[k].boss && L.boss === k);
    if (boss) assert.equal(combat.spawnEnemy(s, boss, 0, 0, null, L.waves).reward, ENEMIES[boss].reward);
  }
});

test('ekonomika v hre: zničená vlna dá presne výnos; bonus až keď z vlny nič nezostalo; únik berie len svoj podiel', () => {
  for (const leakOne of [false, true]) {
    const s = immortal(1);
    applyAction(s, { type: 'callWave' });
    const before = s.stats.creditsEarned;
    let spared = null;
    let bonusAt = -1;
    let earnedBeforeBonus = 0;
    for (let i = 0; i < 30 * 120 && bonusAt < 0; i++) {
      if (leakOne && !spared && s.enemies.length) spared = s.enemies[0];
      killAll(s, (e) => e === spared || e.wave !== 1);
      const pre = s.stats.creditsEarned;
      s.events.length = 0;
      step(s);
      const end = s.events.find((ev) => ev.type === 'waveEnd' && ev.a === 1);
      if (end) { bonusAt = i; earnedBeforeBonus = pre - before; }
    }
    assert.ok(bonusAt >= 0, 'vlna skončila');
    const inc = waveIncome(s, 1);
    const plan = planWave(levelById(1), 1);
    const lost = leakOne ? killReward(s, spared.type, plan) : 0;
    if (leakOne) assert.ok(spared.leaked, 'stroj unikol');
    // pred bonusom len odmeny za zničené stroje (najviac 40 %)
    assert.ok(earnedBeforeBonus <= inc * GAME.killShare - lost + 1e-6);
    const earned = s.stats.creditsEarned - before;
    assert.ok(Math.abs(earned - (inc - lost)) < 1e-6, `${earned} vs ${inc - lost}`);
    assert.equal(Math.floor(s.credits + 1e-6), Math.floor(levelById(1).startCredits + inc - lost + 1e-6));
  }
});

test('ekonomika: stroje vypustené počas boja nedávajú nič (materská loď, Kolos, Jadro)', () => {
  const s = immortal(10);
  const m = combat.spawnEnemy(s, 'mothership', 0, 1, null, 1, 7);
  assert.equal(m.reward, 7);
  const ids = new Set(s.enemies.map((e) => e.id));
  const before = s.stats.creditsEarned;
  combat.damageEnemy(s, m, 1e12, 'test', null, 0);
  const born = s.enemies.filter((e) => !ids.has(e.id));
  assert.ok(born.length > 0, 'materská loď vypustila drony');
  assert.ok(born.every((e) => e.reward === 0));
  assert.ok(Math.abs(s.stats.creditsEarned - before - 7) < 1e-9);
  // bossovia vypúšťajú stroje s nulovou odmenou
  for (const k of Object.keys(ENEMIES).filter((t) => ENEMIES[t].boss)) {
    const b = immortal(10);
    const boss = combat.spawnEnemy(b, k, 0, 1, null, 1);
    assert.ok(boss.reward > 0);
    const known = new Set(b.enemies.map((e) => e.id));
    combat.damageEnemy(b, boss, boss.maxHp * 0.8, 'test', null, 0);
    sec(b, 20);
    for (const e of b.enemies) if (!known.has(e.id)) assert.equal(e.reward, 0, k);
  }
});

test('dve hry s rovnakým levelom a rovnakými ťahmi sú zhodné', () => {
  for (const kind of ['naive', 'smart']) {
    const a = playLevel(3, 'normal', kind, 0);
    const b = playLevel(3, 'normal', kind, 0);
    assert.equal(serialize(a.state), serialize(b.state));
  }
  const c = playLevel(3, 'normal', 'smart', 1);
  assert.notEqual(serialize(c.state), serialize(playLevel(3, 'normal', 'smart', 0).state));
});

test('uloženie a načítanie počas odpočtu aj vlny: pokračuje presne rovnako (odpočet, nabitie zásahov, dopady)', () => {
  for (const stop of ['countdown', 'midWave']) {
    const a = createGame(6);
    const bot = makeBot('smart', 0, 6, 'normal');
    const first = playLevel(6, 'normal', 'smart', 0, { state: a, bot, maxTicks: 30 * 40 });
    assert.equal(first.state, a);
    if (stop === 'countdown') {
      while (!(a.countdown > 0) && !isOver(a)) step(a);
      assert.ok(a.countdown > 0);
    } else {
      while (a.schedIdx >= a.schedule.length && !isOver(a)) step(a);
      assert.ok(a.enemies.length > 0);
    }
    a.strikes.cryo = strikeChargeTime(a, 'cryo');
    applyAction(a, { type: 'strike', kind: 'cryo', x: 4, y: 6 });
    step(a);
    assert.equal(a.impacts.length, 1, 'dopad čaká');
    a.events.length = 0;
    const json = serialize(a);
    const b = deserialize(json);
    assert.equal(serialize(b), json);
    assert.equal(b.countdown, a.countdown);
    assert.deepEqual(b.strikes, a.strikes);
    assert.deepEqual(b.impacts, a.impacts);
    assert.deepEqual(b.waveLeft, a.waveLeft);
    const botA = makeBot('smart', 0, 6, 'normal');
    const botB = makeBot('smart', 0, 6, 'normal');
    const ra = playLevel(6, 'normal', 'smart', 0, { state: a, bot: botA });
    const rb = playLevel(6, 'normal', 'smart', 0, { state: b, bot: botB });
    assert.equal(serialize(ra.state), serialize(rb.state));
  }
});

test('ukladanie: poškodené dáta a dáta z verzie 1 sa bez chyby zahodia', () => {
  assert.throws(() => deserialize('nezmysel'));
  assert.throws(() => deserialize('{}'));
  const s = createGame(3);
  const o = JSON.parse(serialize(s));
  assert.throws(() => deserialize({ ...o, version: 1 }));
  assert.throws(() => deserialize({ ...o, level: 99 }));
  assert.throws(() => deserialize({ ...o, mode: 'easy' }));
  assert.throws(() => deserialize({ ...o, towers: [{ type: 'laser', cx: 0, cy: 0, level: 1 }] }));
  assert.throws(() => deserialize({ ...o, wave: 'x' }));
  assert.throws(() => deserialize({ ...o, strikes: { laser: 1 } }));
  assert.throws(() => deserialize({ ...o, waveLeft: [1] }));
  assert.throws(() => deserialize({ ...o, statusSeq: undefined }));

  const st = memoryStorage();
  assert.equal(loadGame(st), null);
  assert.equal(savedGameInfo(st), null);
  assert.ok(saveGame(st, s));
  assert.deepEqual(savedGameInfo(st), { level: 3, mode: 'normal', wave: 1 });
  assert.equal(serialize(loadGame(st)), serialize(s));
  clearGame(st);
  assert.equal(loadGame(st), null);
  // uložená hra z verzie 1 (sektory) a poškodené dáta
  const v1 = JSON.stringify({ version: 1, data: JSON.stringify({ version: 1, seed: 'abc', phase: 'build', sectors: [] }) });
  for (const bad of [v1, '{', '{"version":2,"data":"{}"}', 'null', '[]']) {
    st.store.set(KEY_GAME, bad);
    assert.equal(loadGame(st), null);
    assert.equal(st.store.has(KEY_GAME), false, 'zlá hra sa zmaže');
  }
  // rozohraná hra so starými pravidlami (verzia 2) sa zahodí, profil pritom ostane
  const prof = defaultProfile();
  prof.discovered = ['shock'];
  prof.results.normal[0] = { stars: 2, integrity: 7 };
  saveProfile(st, prof);
  const old = JSON.parse(serialize(s));
  old.version = SAVE_VERSION - 1;
  st.store.set(KEY_GAME, JSON.stringify({ version: SAVE_VERSION - 1, data: JSON.stringify(old) }));
  assert.equal(loadGame(st), null);
  assert.equal(st.store.has(KEY_GAME), false);
  assert.deepEqual(loadProfile(st), prof);
  // profil z verzie 1 sa zahodí, aktuálny profil sa načíta a vyčistí
  st.store.set(KEY_PROFILE, '{"version":1,"discovered":["shock"],"best":{"score":5,"wave":3}}');
  assert.deepEqual(loadProfile(st), defaultProfile());
  assert.equal(st.store.has(KEY_PROFILE), false);
  const p = defaultProfile();
  p.discovered = ['shock', 'xxx'];
  p.results.normal[0] = { stars: 7, integrity: 99 };
  st.store.set(KEY_PROFILE, JSON.stringify(p));
  const q = loadProfile(st);
  assert.deepEqual(q.discovered, ['shock']);
  assert.deepEqual(q.results.normal[0], { stars: 3, integrity: 10 });
  st.store.set(KEY_PROFILE, '}}}');
  assert.deepEqual(loadProfile(st), defaultProfile());
  saveProfile(st, q);
  assert.deepEqual(loadProfile(st), q);
  // skončená hra sa neukladá
  const won = createGame(1);
  won.phase = 'won';
  assert.equal(saveGame(st, won), false);
  assert.equal(loadGame(st), null);
  // bez localStorage (napr. súkromný režim) nič nepadne
  assert.equal(loadGame(null), null);
  assert.equal(saveGame(null, s), false);
});

test('pocit zo streľby: dron vo vlne 1 každého levelu padne do ~2 s pod paľbou dvoch guľometov úrovne 1', () => {
  for (const L of LEVELS) {
    const s = arena(L.id);
    const e = combat.spawnEnemy(s, 'drone', 0, 0, null, 1);
    const dps = 2 * (TOWERS.gun.damage - (ENEMIES.drone.armor || 0)) / TOWERS.gun.interval;
    assert.ok(e.maxHp / dps <= 2.05, `level ${L.id}: ${(e.maxHp / dps).toFixed(2)} s`);
    assert.ok(L.hp.mul <= (L.id === 1 ? 1.3 : 2), `level ${L.id}: násobok života vo vlne 1`);
  }
});
