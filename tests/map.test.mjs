// Mapy levelov (kapitola 3): platnosť všetkých 10 máp, tunel, križovatka, magnetické pole, brány a trasy.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { LEVELS, levelById } from '../js/data/levels.js';
import {
  MAP_W, MAP_H, validateLevel, buildMap, expandRoute, gateOpenAt,
} from '../js/sim/map.js';
import { createGame, applyAction, step, towerById } from '../js/sim/game.js';
import { planWave, buildSchedule } from '../js/sim/waves.js';
import { spawnEnemy, stepTowers, stepProjectiles, stepEnemies, applyStatus, ST, resolveImpact } from '../js/sim/combat.js';
import { GAME } from '../js/data/config.js';
import { arena, enemyAt } from './helpers.mjs';

test('všetkých 10 máp: 9 × 13, mriežka ↔ trasy, trasa začína na bráne a končí v reaktore', () => {
  assert.equal(LEVELS.length, 10);
  for (const level of LEVELS) {
    assert.deepEqual(validateLevel(level), [], `level ${level.id}`);
    assert.equal(level.grid.length, MAP_H);
    for (const row of level.grid) assert.equal(row.length, MAP_W);
    const map = buildMap(level);
    assert.ok(map.reactor, `level ${level.id}: reaktor`);
    assert.equal(level.grid.join('').split('R').length - 1, 1, 'práve jeden reaktor');
    assert.equal(map.gates.length, level.grid.join('').split('S').length - 1, 'každá brána má trasu');
    for (const r of map.routes) {
      const cells = expandRoute(level.routes[map.routes.indexOf(r)].pts);
      assert.equal(r.len, cells.length - 1);
      assert.equal(level.grid[cells[0][1]][cells[0][0]], 'S');
      const [rx, ry] = cells[cells.length - 1];
      assert.equal(level.grid[ry][rx], 'R');
      // susedné bunky sa dotýkajú hranou
      for (let i = 1; i < cells.length; i++) {
        assert.equal(Math.abs(cells[i][0] - cells[i - 1][0]) + Math.abs(cells[i][1] - cells[i - 1][1]), 1);
      }
    }
    assert.ok(map.buildCells.length >= 8, `level ${level.id}: dosť stavebných miest`);
    assert.ok(map.gates.some((g) => g.open === 1), 'aspoň jedna brána je otvorená od začiatku');
  }
});

test('špeciálne bunky: tunel (6, 10), magnetické pole (9, 10), plošiny, ložiská, neskoršia brána (10)', () => {
  const has = (id, fn) => buildMap(levelById(id)).routes.some(fn);
  assert.ok(has(6, (r) => r.tunnel.some((x) => x)));
  assert.ok(has(10, (r) => r.tunnel.some((x) => x)));
  assert.ok(has(9, (r) => r.slow.some((x) => x < 1)));
  assert.ok(has(10, (r) => r.slow.some((x) => x < 1)));
  for (const r of buildMap(levelById(9)).routes) {
    for (let i = 0; i <= r.len; i++) if (r.slow[i] < 1) assert.ok(Math.abs(r.slow[i] - (1 - GAME.magnetSlow)) < 1e-9);
  }
  const m10 = buildMap(levelById(10));
  assert.deepEqual(m10.gates.map((g) => g.open), [1, 6]);
  assert.equal(gateOpenAt(m10.gates[1], 5), false);
  assert.equal(gateOpenAt(m10.gates[1], 6), true);
  assert.ok(buildMap(levelById(5)).gates[0].routes.length === 2, 'level 5: dve trasy z jednej brány');
  assert.equal(buildMap(levelById(8)).gates.length, 3);
  assert.ok(LEVELS.some((l) => buildMap(l).buildCells.some((c) => c.ore)));
  assert.ok(LEVELS.some((l) => buildMap(l).buildCells.some((c) => c.platform)));
});

test('stroj v magnetickom poli ide o 25 % pomalšie', () => {
  const s = arena(9);
  const r = s._m.routes[0];
  const i = r.slow.findIndex((x) => x < 1);
  const free = r.slow.findIndex((x, k) => x === 1 && k > 2 && r.slow[k + 1] === 1);
  const a = spawnEnemy(s, 'drone', 0, i, null, 1);
  const b = spawnEnemy(s, 'drone', 0, free, null, 1);
  stepEnemies(s);
  const da = a.dist - i;
  const db = b.dist - free;
  assert.ok(Math.abs(da / db - (1 - GAME.magnetSlow)) < 1e-9);
});

test('tunel: stroj v ňom sa nedá zamerať, nezasiahne ho plošný účinok ani zásah; letiaca raketa nespadne', () => {
  const s = arena(6);
  s.credits = 100000;
  const r = s._m.routes[0];
  const ti = r.tunnel.findIndex((x) => x);
  const hidden = spawnEnemy(s, 'drone', 0, ti + 0.2, null, 1);
  hidden.speed = 0;
  hidden.hp = hidden.maxHp = 1000;
  assert.equal(hidden.hidden, true);
  // veža pri tuneli: najbližšie stavebné miesto
  const cell = s._m.buildCells.slice().sort((p, q) => Math.hypot(p.cx + 0.5 - hidden.x, p.cy + 0.5 - hidden.y)
    - Math.hypot(q.cx + 0.5 - hidden.x, q.cy + 0.5 - hidden.y))[0];
  for (const type of ['gun', 'arc', 'flame', 'cryo', 'rocket', 'acid']) {
    const id = applyAction(s, { type: 'build', tower: type, cx: cell.cx, cy: cell.cy }).id;
    for (let k = 0; k < 60; k++) {
      stepTowers(s);
      stepProjectiles(s);
    }
    applyAction(s, { type: 'sell', id });
  }
  s.projectiles.length = 0;
  s.puddles.length = 0;
  assert.equal(hidden.hp, 1000, 'veže ho nezasiahnu');
  // kontrola: viditeľný stroj na tom istom mieste by guľomet zasiahol
  const gid = applyAction(s, { type: 'build', tower: 'gun', cx: cell.cx, cy: cell.cy }).id;
  const ctrl = enemyAt(s, 'drone', hidden.x, hidden.y, { hp: 1000, armor: 0 });
  stepTowers(s);
  assert.ok(ctrl.hp < 1000, 'veža je v dosahu');
  ctrl.dead = true;
  applyAction(s, { type: 'sell', id: gid });
  assert.deepEqual(hidden.st, [0, 0, 0, 0]);
  // reakcia s plošným účinkom vedľa tunela
  const v = enemyAt(s, 'drone', hidden.x, hidden.y, { hp: 1000, dist: 1 });
  applyStatus(s, v, ST.acid, 3, 1, 'acid');
  applyStatus(s, v, ST.thermo, 3, 1, 'flame');
  assert.equal(s.stats.reactionsByType.explosion, 1);
  assert.equal(hidden.hp, 1000, 'výbuch ho nezasiahne');
  // orbitálne zásahy
  resolveImpact(s, { kind: 'thermo', x: hidden.x, y: hidden.y, t: 0 });
  resolveImpact(s, { kind: 'cryo', x: hidden.x, y: hidden.y, t: 0 });
  assert.equal(hidden.hp, 1000, 'zásah ho nezasiahne');
  assert.equal(hidden.stunT, 0);
  // raketa letí na stroj, ktorý vojde do tunela
  const t = spawnEnemy(s, 'drone', 0, ti - 1.5, null, 1);
  t.hp = t.maxHp = 1000;
  s.projectiles.push({
    kind: 'missile', x: t.x + 3, y: t.y, px: t.x + 3, py: t.y, vx: -1, vy: 0, target: t.id, tx: t.x, ty: t.y,
    dmg: 50, str: 1, src: 'rocket', splash: 1, speed: 4.5, life: 6,
  });
  t.dist = ti + 0.1;
  t.speed = 0;
  stepEnemies(s);
  assert.equal(t.hidden, true);
  for (let k = 0; k < 120 && s.projectiles.length; k++) stepProjectiles(s);
  assert.equal(s.projectiles.length, 0, 'raketa dopadla bez chyby');
  assert.equal(t.hp, 1000);
  assert.equal(hidden.hp, 1000);
});

test('level 9, križovatka: „prvý/posledný“ sa určuje podľa zvyšnej cesty stroja', () => {
  const s = arena(9);
  s.credits = 100000;
  const r = s._m.routes[0];
  // bunka, cez ktorú trasa ide dvakrát
  let i1 = -1;
  let i2 = -1;
  for (let i = 0; i <= r.len && i1 < 0; i++) {
    for (let j = i + 2; j <= r.len; j++) {
      if (r.xs[i] === r.xs[j] && r.ys[i] === r.ys[j]) { i1 = i; i2 = j; break; }
    }
  }
  assert.ok(i1 >= 0, 'trasa sa kríži');
  const early = spawnEnemy(s, 'drone', 0, i1, null, 1); // prvý prechod = dlhšia zvyšná cesta
  const late = spawnEnemy(s, 'drone', 0, i2, null, 1); // druhý prechod = kratšia zvyšná cesta
  for (const e of [early, late]) { e.hp = e.maxHp = 1000; e.speed = 0; e.armor = 0; }
  assert.equal(early.x, late.x);
  assert.equal(early.y, late.y);
  const cell = s._m.buildCells.slice().sort((p, q) => Math.hypot(p.cx + 0.5 - early.x, p.cy + 0.5 - early.y)
    - Math.hypot(q.cx + 0.5 - early.x, q.cy + 0.5 - early.y))[0];
  const id = applyAction(s, { type: 'build', tower: 'gun', cx: cell.cx, cy: cell.cy }).id;
  const g = towerById(s, id);
  g.targeting = 'first';
  stepTowers(s);
  assert.ok(late.hp < 1000 && early.hp === 1000, 'prvý = bližšie k reaktoru po trase');
  g.targeting = 'last';
  g.cd = 0;
  const before = late.hp;
  stepTowers(s);
  assert.ok(early.hp < 1000 && late.hp === before, 'posledný = najďalej od reaktora po trase');
});

test('brána s dvoma trasami ich strieda; vlna sa delí medzi otvorené brány; neskoršia brána čaká', () => {
  // level 5: jedna brána, dve trasy
  const s = createGame(5);
  s.integrity = 1e9;
  applyAction(s, { type: 'callWave' });
  const seen = new Set();
  const order = [];
  for (let i = 0; i < 30 * 90 && order.length < 6; i++) {
    const n = s.enemies.length;
    step(s);
    for (let k = n; k < s.enemies.length; k++) { seen.add(s.enemies[k].route); order.push(s.enemies[k].route); }
  }
  assert.deepEqual([...seen].sort(), [0, 1]);
  assert.ok(order.slice(0, 4).join() === '0,1,0,1' || order.slice(0, 4).join() === '1,0,1,0', 'striedanie');
  // level 3 a 8: všetky brány dostanú stroje
  for (const id of [3, 8]) {
    const level = levelById(id);
    for (let w = 1; w <= level.waves; w++) {
      const plan = planWave(level, w);
      const sch = buildSchedule(plan);
      const gates = new Set(sch.map((x) => x.gate));
      assert.equal(gates.size, buildMap(level).gates.length, `level ${id} vlna ${w}`);
    }
  }
  // level 10: druhá brána od vlny 6
  const l10 = levelById(10);
  for (let w = 1; w <= l10.waves; w++) {
    const gates = new Set(buildSchedule(planWave(l10, w)).map((x) => x.gate));
    assert.equal(gates.has(1), w >= 6, `vlna ${w}`);
  }
});

test('v kóde ani v textoch nezostali sektory z verzie 1', () => {
  const root = new URL('..', import.meta.url).pathname;
  const files = [];
  const walk = (dir) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(m?js|css|html)$/.test(f)) files.push(p);
    }
  };
  for (const d of ['js', 'css']) walk(join(root, d));
  files.push(join(root, 'index.html'), join(root, 'tools', 'bot.mjs'), join(root, 'tools', 'bots.mjs'));
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    assert.ok(!/sector|sektor/i.test(text), `${f} spomína sektory`);
  }
});
