// Stavy, reakcie, pancier, štít, tienenie, prenos stavov raketou (kapitoly 6 a 7).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arena, enemyAt, near } from './helpers.mjs';
import { applyStatus, damageEnemy, stepEnemies, stepProjectiles, stepTowers, DMG, ST } from '../js/sim/combat.js';
import { applyAction, towerById } from '../js/sim/game.js';
import { TOWERS } from '../js/data/towers.js';
import { REACTIONS, STATUSES } from '../js/data/reactions.js';
import { GAME, DT } from '../js/data/config.js';

const dur = (k) => STATUSES[k].duration;

test('rovnaký stav sa obnoví a nesčíta, reakcia nenastane', () => {
  const s = arena();
  const e = enemyAt(s, 'drone', 0.5, 0.5, { hp: 1000 });
  applyStatus(s, e, ST.thermo, 1, 1, 'flame');
  applyStatus(s, e, ST.thermo, dur('thermo'), 1, 'flame');
  assert.equal(e.st[ST.thermo], dur('thermo'));
  assert.equal(s.stats.reactions, 0);
  assert.equal(e.hp, 1000);
});

test('Tepelný šok: termo + kryo, oba stavy sa spotrebujú, pancier 0 na 5 s, poškodenie × sila', () => {
  const s = arena();
  const e = enemyAt(s, 'tank', 0.5, 0.5, { hp: 1000, armor: 5 });
  applyStatus(s, e, ST.thermo, dur('thermo'), 1, 'flame');
  applyStatus(s, e, ST.cryo, dur('cryo'), 1.5, 'cryo');
  assert.equal(s.stats.reactionsByType.shock, 1);
  assert.ok(near(e.hp, 1000 - REACTIONS.shock.damage * 1.5));
  assert.deepEqual(e.st, [0, 0, 0, 0]);
  assert.equal(e.shockT, REACTIONS.shock.armorBreak);
  const before = e.hp;
  damageEnemy(s, e, 8, DMG.kinetic, 'gun', 0);
  assert.ok(near(e.hp, before - 8), 'pancier je počas šoku 0');
});

test('Výbuch: termo + kyselina, 40 × sila všetkým do 1,2 bunky', () => {
  const s = arena();
  const a = enemyAt(s, 'drone', 5, 5, { hp: 500 });
  const b = enemyAt(s, 'drone', 6.1, 5, { hp: 500 });
  const c = enemyAt(s, 'drone', 6.3, 5, { hp: 500 });
  applyStatus(s, a, ST.acid, dur('acid'), 1, 'acid');
  applyStatus(s, a, ST.thermo, dur('thermo'), 2.2, 'flame');
  assert.equal(s.stats.reactionsByType.explosion, 1);
  assert.ok(near(a.hp, 500 - 40 * 2.2));
  assert.ok(near(b.hp, 500 - 40 * 2.2));
  assert.equal(c.hp, 500);
});

test('Plazma: zničí štít a 6 s sa neobnovuje, 25 poškodenie; bez štítu 50', () => {
  const s = arena();
  const e = enemyAt(s, 'shieldbearer', 5, 5, { hp: 500, shield: 60 });
  applyStatus(s, e, ST.thermo, dur('thermo'), 1, 'flame');
  applyStatus(s, e, ST.electro, dur('electro'), 1, 'arc');
  assert.equal(e.shield, 0);
  assert.ok(near(e.hp, 500 - 25));
  // štít sa neobnoví ani po 2,5 s bez zásahu, kým trvá blokovanie 6 s
  for (let i = 0; i < Math.round(4 / DT); i++) stepEnemies(s);
  assert.equal(e.shield, 0);
  for (let i = 0; i < Math.round(5 / DT); i++) stepEnemies(s);
  assert.equal(e.shield, 60, 'po 6 s + 2,5 s bez zásahu sa štít obnoví');

  const d = enemyAt(s, 'drone', 5, 5, { hp: 500 });
  applyStatus(s, d, ST.electro, dur('electro'), 1, 'arc');
  applyStatus(s, d, ST.thermo, dur('thermo'), 1, 'flame');
  assert.ok(near(d.hp, 500 - 50));
});

test('Supravodič: výboj do najbližších strojov do 2,5 bunky (limit z dát), poškodenie a stav nabitý', () => {
  const R = REACTIONS.superconductor;
  const s = arena();
  const src = enemyAt(s, 'drone', 10, 10, { hp: 500 });
  const others = [];
  for (let i = 0; i < 7; i++) others.push(enemyAt(s, 'drone', 10 + 0.3 * (i + 1), 10, { hp: 500 }));
  const far = enemyAt(s, 'drone', 13, 10, { hp: 500 });
  applyStatus(s, src, ST.cryo, dur('cryo'), 1, 'cryo');
  applyStatus(s, src, ST.electro, dur('electro'), 1, 'arc');
  assert.equal(s.stats.reactionsByType.superconductor, 1);
  const hit = [src, ...others].filter((e) => e.hp < 500);
  assert.equal(hit.length, R.maxTargets, 'presne maxTargets strojov');
  for (const e of hit) assert.ok(near(e.hp, 500 - R.damage));
  for (const e of hit.filter((x) => x !== src)) assert.ok(e.st[ST.electro] > 0, 'dostal stav nabitý');
  for (const e of others.slice(R.maxTargets - 1)) assert.equal(e.hp, 500, 'vzdialenejšie nič');
  assert.equal(far.hp, 500);
});

test('Krehkosť: +30 % poškodenia 6 s; zničený praskne (30 do 1,2 a leptá)', () => {
  const s = arena();
  const e = enemyAt(s, 'drone', 5, 5, { hp: 100 });
  const n = enemyAt(s, 'drone', 5.8, 5, { hp: 500 });
  applyStatus(s, e, ST.cryo, dur('cryo'), 1, 'cryo');
  applyStatus(s, e, ST.acid, dur('acid'), 1, 'acid');
  assert.equal(e.brittleT, REACTIONS.brittle.duration);
  damageEnemy(s, e, 10, DMG.energy, 'gun', 0);
  assert.ok(near(e.hp, 100 - 13));
  damageEnemy(s, e, 1000, DMG.energy, 'gun', 0);
  assert.ok(e.dead);
  assert.ok(near(n.hp, 500 - 30));
  assert.ok(n.st[ST.acid] > 0, 'okolie dostalo stav leptá');
});

test('Korózia: natrvalo +20 % poškodenia (najviac 3×) a zruší tienenie', () => {
  const s = arena();
  const e = enemyAt(s, 'drone', 5, 5, { hp: 10000, immune: 'thermo' });
  for (let i = 0; i < 4; i++) {
    applyStatus(s, e, ST.electro, dur('electro'), 1, 'arc');
    applyStatus(s, e, ST.acid, dur('acid'), 1, 'acid');
    e.reactCd = 0; // preskoč pauzu
  }
  assert.equal(e.corrosion, 3);
  assert.equal(e.immune, null);
  const before = e.hp;
  damageEnemy(s, e, 10, DMG.energy, 'gun', 0);
  assert.ok(near(e.hp, before - 16));
});

test('reaguje najstarší iný stav; 1 s pauza po reakcii', () => {
  const s = arena();
  const e = enemyAt(s, 'drone', 5, 5, { hp: 10000 });
  e.reactCd = 0.5; // počas pauzy sa stavy len ukladajú
  applyStatus(s, e, ST.cryo, dur('cryo'), 1, 'cryo');
  applyStatus(s, e, ST.electro, dur('electro'), 1, 'arc');
  assert.equal(s.stats.reactions, 0);
  assert.ok(e.st[ST.cryo] > 0 && e.st[ST.electro] > 0);
  e.reactCd = 0;
  applyStatus(s, e, ST.thermo, dur('thermo'), 1, 'flame');
  assert.equal(s.stats.reactionsByType.shock, 1, 'termo reaguje s najstarším (kryo)');
  assert.equal(e.st[ST.cryo], 0);
  assert.ok(e.st[ST.electro] > 0, 'novší stav ostal');
  assert.ok(near(e.reactCd, GAME.reactionCooldown));
  applyStatus(s, e, ST.acid, dur('acid'), 1, 'acid');
  assert.equal(s.stats.reactions, 1, 'počas pauzy ďalšia reakcia nenastane');
  assert.ok(e.st[ST.acid] > 0);
});

test('stavy horí a leptá dávajú poškodenie za sekundu × sila a ignorujú pancier', () => {
  const s = arena();
  const e = enemyAt(s, 'tank', 5, 5, { hp: 1000, armor: 50 });
  applyStatus(s, e, ST.thermo, dur('thermo'), 2, 'flame');
  for (let i = 0; i < 30; i++) stepEnemies(s);
  assert.ok(Math.abs(e.hp - (1000 - 4 * 2)) < 0.01);
});

test('pancier: odpočíta sa z kinetického a výbušného zásahu, najmenej 1; energie ho ignorujú', () => {
  const s = arena();
  const e = enemyAt(s, 'tank', 5, 5, { hp: 1000, armor: 5 });
  damageEnemy(s, e, 8, DMG.kinetic, 'gun', 0);
  assert.equal(e.hp, 997);
  damageEnemy(s, e, 3, DMG.explosive, 'rocket', 0);
  assert.equal(e.hp, 996, 'najmenej 1');
  damageEnemy(s, e, 6, DMG.energy, 'flame', 0);
  assert.equal(e.hp, 990);
  damageEnemy(s, e, 30, DMG.reaction, 'flame', 0);
  assert.equal(e.hp, 960);
});

test('štít pohlcuje všetko poškodenie, obnoví sa po 2,5 s bez zásahu, stavy idú cez štít', () => {
  const s = arena();
  const e = enemyAt(s, 'shieldbearer', 5, 5, { hp: 100, shield: 60 });
  damageEnemy(s, e, 40, DMG.energy, 'arc', 0);
  assert.equal(e.shield, 20);
  assert.equal(e.hp, 100);
  damageEnemy(s, e, 30, DMG.energy, 'arc', 0);
  assert.equal(e.shield, 0);
  assert.equal(e.hp, 90);
  applyStatus(s, e, ST.cryo, dur('cryo'), 1, 'cryo');
  assert.ok(e.st[ST.cryo] > 0);
  for (let i = 0; i < Math.round(2.4 / DT); i++) stepEnemies(s);
  assert.equal(e.shield, 0);
  for (let i = 0; i < Math.round(0.2 / DT); i++) stepEnemies(s);
  assert.equal(e.shield, 60);
});

test('tienenie: stav danej energie sa nenanesie', () => {
  const s = arena();
  const e = enemyAt(s, 'drone', 5, 5, { hp: 100, immune: 'cryo' });
  applyStatus(s, e, ST.cryo, dur('cryo'), 1, 'cryo');
  assert.equal(e.st[ST.cryo], 0);
  applyStatus(s, e, ST.thermo, dur('thermo'), 1, 'flame');
  assert.ok(e.st[ST.thermo] > 0);
});

test('raketa prenesie stavy primárneho cieľa na ostatných zasiahnutých a spustí reakciu', () => {
  const s = arena();
  const p = enemyAt(s, 'drone', 5, 5, { hp: 1000 });
  const a = enemyAt(s, 'drone', 5.5, 5, { hp: 1000 }); // má kryo -> termo spustí Tepelný šok
  const b = enemyAt(s, 'drone', 5, 5.6, { hp: 1000 }); // čistý -> dostane termo
  const c = enemyAt(s, 'drone', 8, 5, { hp: 1000 }); // mimo výbuchu
  applyStatus(s, p, ST.thermo, dur('thermo'), 1, 'flame');
  applyStatus(s, a, ST.cryo, dur('cryo'), 1, 'cryo');
  s.projectiles.push({
    kind: 'missile', x: 5, y: 5, px: 5, py: 5, vx: 1, vy: 0, target: p.id, tx: 5, ty: 5,
    dmg: 50, str: 1.5, src: 'rocket', splash: 1.0, speed: 4.5, life: 6,
  });
  stepProjectiles(s);
  assert.equal(s.projectiles.length, 0);
  assert.equal(s.stats.reactionsByType.shock, 1, 'prenos spustil reakciu');
  assert.ok(b.st[ST.thermo] > 0, 'čistý stroj dostal stav');
  assert.ok(p.st[ST.thermo] > 0, 'primárny cieľ stav nestratil');
  assert.equal(c.st[ST.thermo], 0);
  assert.ok(near(a.hp, 1000 - REACTIONS.shock.damage * 1.5 - 50), 'šok so silou rakety, potom výbuch bez panciera');
  assert.equal(c.hp, 1000);
});

test('opravár nelieči seba, lieči ostatných do 1,5 bunky', () => {
  const s = arena();
  const r = enemyAt(s, 'repairer', 5, 5, { hp: 100 });
  const o = enemyAt(s, 'drone', 5, 5, { hp: 100 });
  r.hp = 50;
  o.hp = 50;
  stepEnemies(s);
  assert.equal(r.hp, 50);
  assert.ok(o.hp > 50);
});

function towerArena(type) {
  const s = arena(7);
  s.credits = 10000;
  const { cx, cy } = s._m.buildCells.find((c) => !c.platform);
  const id = applyAction(s, { type: 'build', tower: type, cx, cy }).id;
  return { s, t: towerById(s, id), x: cx + 0.5, y: cy + 0.5 };
}

test('oblúková cievka zasiahne 3 ciele, každý skok −25 %, a dáva stav nabitý', () => {
  const { s, x, y } = towerArena('arc');
  const a = enemyAt(s, 'drone', x + 1, y, { hp: 1000 });
  const b = enemyAt(s, 'drone', x + 2, y, { hp: 1000 });
  const c = enemyAt(s, 'drone', x + 3, y, { hp: 1000 });
  const d = enemyAt(s, 'drone', x + 4, y, { hp: 1000 });
  stepTowers(s);
  const dmg = TOWERS.arc.damage;
  assert.ok(near(a.hp, 1000 - dmg));
  assert.ok(near(b.hp, 1000 - dmg * 0.75));
  assert.ok(near(c.hp, 1000 - dmg * 0.75 * 0.75));
  assert.equal(d.hp, 1000);
  for (const e of [a, b, c]) assert.ok(e.st[ST.electro] > 0);
});

test('plameňomet zasiahne všetkých v kuželi 60° a dá im stav horí', () => {
  const { s, x, y } = towerArena('flame');
  const a = enemyAt(s, 'drone', x + 1, y, { hp: 1000 });
  const b = enemyAt(s, 'drone', x + 1.4, y + 0.3, { hp: 1000 }); // ~12° od osi
  const c = enemyAt(s, 'drone', x, y + 1, { hp: 1000 }); // 90° mimo kužeľa
  stepTowers(s);
  assert.ok(a.hp < 1000 && b.hp < 1000);
  assert.equal(c.hp, 1000);
  assert.ok(a.st[ST.thermo] > 0 && b.st[ST.thermo] > 0);
  assert.equal(c.st[ST.thermo], 0);
});
