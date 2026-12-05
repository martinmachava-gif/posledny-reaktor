// Vývojová galéria grafiky (nie je súčasťou hry). Režimy podľa adresy – viď komentár v galeria.html.
// Používa skutočný vykresľovač a rozhranie; dáta ukladá len do pamäte, hru ani localStorage neovplyvní.

import { DT } from '../js/data/config.js';
import { TOWER_ORDER, TOWERS } from '../js/data/towers.js';
import { ENEMY_ORDER, BOSS_ORDER, ENEMIES } from '../js/data/enemies.js';
import { REACTION_ORDER } from '../js/data/reactions.js';
import { STRIKE_ORDER, STRIKE_DELAY } from '../js/data/strikes.js';
import { LEVELS, levelById } from '../js/data/levels.js';
import { T } from '../js/data/texts.js';
import { createGame, applyAction, step, strikeReady, isOver } from '../js/sim/game.js';
import { MAP_W, MAP_H } from '../js/sim/map.js';
import { defaultProfile, recordResult } from '../js/save.js';
import {
  createRenderer, resizeRenderer, draw, handleEvent, mapBounds, trackPerf, setLowQuality,
} from '../js/render/renderer.js';
import { fitRectIn, clampCamera } from '../js/render/camera.js';
import { visibleArea, MAP_FIT_PAD, mapFitRect } from '../js/ui/focus.js';
import { createHud } from '../js/ui/hud.js';
import { seededRandom } from '../js/render/gfx.js';
import { enemyRadius } from '../js/render/art.js';

const Q = new URLSearchParams(location.search);
const mode = Q.get('rezim') || 'prehlad';
const info = Q.get('info') === '1' ? document.getElementById('galeria-info') : { textContent: '' };
const low = Q.get('nizka') === '1';

// ---------------------------------------------------------------- spoločné: aplikácia pre rozhranie

function makeApp() {
  const app = {
    state: null,
    profile: defaultProfile(),
    view: { buildType: null, preview: null, selectedTower: null, aim: null },
    speed: Number(Q.get('rychlost')) || 1,
    paused: false,
    currentTip: null,
    savedInfo: () => null,
    play() {}, continueSaved() {}, restart() {}, nextLevel() {}, toLevels() { hud.showLevels(); },
    selectTowerType(t) { app.view.buildType = app.view.buildType === t ? null : t; },
    confirmBuild() {}, cancel() { app.view = { buildType: null, preview: null, selectedTower: null, aim: null }; },
    upgradeSelected() {}, sellSelected() {}, setTargeting() {}, aimStrike(k) { app.view.aim = k; },
    callWave() {}, togglePause() { app.paused = !app.paused; }, cycleSpeed() { app.speed = (app.speed % 3) + 1; },
    centerCamera() {}, dismissTip() {}, onModalOpened() {}, onModalClosed() {},
  };
  // ukážkový postup kampane: 8 levelov prejdených
  const stars = [3, 3, 2, 3, 2, 1, 2, 1, 0, 0];
  stars.forEach((s, i) => { app.profile.results.normal[i] = { stars: s, integrity: s ? 9 : 0 }; });
  app.profile.results.hard[0] = { stars: 2, integrity: 6 };
  app.profile.discovered = REACTION_ORDER.slice(0, 4);
  const hud = createHud(app);
  return { app, hud };
}

// ---------------------------------------------------------------- scéna: level s rozumnou obranou

function buildDefense(state, seed) {
  const rnd = seededRandom('obrana-' + seed + '-' + state.level);
  const level = state._level;
  state.credits = 1e7; // len vo vývojovej scéne
  const types = TOWER_ORDER.filter((t) => level.towers.includes(t) && t !== 'amp');
  const cells = state._m.buildCells.slice();
  // náhodné poradie podľa seedu
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }
  const fill = Number(Q.get('plnost')) || 0.8;
  const n = Math.max(2, Math.round(cells.length * fill));
  let amps = level.towers.includes('amp') ? 2 : 0;
  for (let i = 0; i < n; i++) {
    const c = cells[i];
    let type = types[i % types.length];
    if (amps > 0 && i % 5 === 4) { type = 'amp'; amps--; }
    const r = applyAction(state, { type: 'build', tower: type, cx: c.cx, cy: c.cy });
    if (!r.ok) continue;
    const up = rnd();
    const lv = up < 0.35 ? 1 : up < 0.7 ? 2 : 3;
    for (let k = 1; k < lv; k++) applyAction(state, { type: 'upgrade', id: r.id });
  }
  state.credits = 400;
}

// Automatické ťahy počas scény: vlny skôr, zásahy do hlúčikov
function autoPlay(state, rnd) {
  if (state.phase === 'ready') applyAction(state, { type: 'callWave' });
  if (state.phase !== 'run') return;
  if (state.countdown > 0 && state.countdown < 9) applyAction(state, { type: 'callWave' });
  for (const k of STRIKE_ORDER) {
    if (!strikeReady(state, k) || state.enemies.length < 4 || rnd() > 0.02) continue;
    const e = state.enemies[Math.floor(rnd() * state.enemies.length)];
    if (e && !e.hidden && !e.dead) applyAction(state, { type: 'strike', kind: k, x: e.x, y: e.y });
  }
}

function runScene() {
  const { app, hud } = makeApp();
  const levelId = Number(Q.get('level')) || 1;
  const seed = Q.get('seed') || '1';
  const steps = Number(Q.get('kroky')) || 900;
  const state = createGame(levelId, Q.get('tazky') === '1' ? 'hard' : 'normal');
  buildDefense(state, seed);
  const rnd = seededRandom('tahy-' + seed);
  for (let i = 0; i < steps && !isOver(state); i++) {
    autoPlay(state, rnd);
    if (state.integrity < 3 && Q.get('integrita') !== 'skutocna') state.integrity = 3;
    step(state);
    state.events.length = 0;
  }
  if (Q.get('integrita')) {
    const v = Number(Q.get('integrita'));
    if (Number.isFinite(v)) state.integrity = v;
  }
  app.state = state;
  const canvas = document.getElementById('game');
  const r = createRenderer(canvas);
  if (low) setLowQuality(r, true);
  hud.setupLevel(state);
  hud.showGame();
  if (Q.get('stavba')) app.view.buildType = Q.get('stavba');
  if (Q.get('vyber')) {
    const t = state.towers[Number(Q.get('vyber')) % Math.max(1, state.towers.length)];
    if (t) app.view.selectedTower = t.id;
  }
  if (Q.get('ciel')) app.view.aim = Q.get('ciel');
  let fitted = false;
  let last = performance.now();
  let acc = 0;
  let frames = 0;
  let fpsT = 0;
  // predbeh: bezhlavý prehliadač kreslí málo snímok, preto sa prvé sekundy odohrajú hneď
  let preroll = Q.get('predbeh') === null ? 2 : Number(Q.get('predbeh'));
  function frame(now) {
    let dt = Math.min(0.25, Math.max(0, (now - last) / 1000));
    last = now;
    if (preroll > 0) {
      for (let i = 0; i < Math.round(preroll * 60) - 1; i++) tick(1 / 60);
      preroll = 0;
      dt = 1 / 60;
    }
    tick(dt);
    requestAnimationFrame(frame);
  }
  function tick(dt) {
    trackPerf(r, dt);
    try {
      if (state.phase === 'run' && !app.paused) {
        acc += dt * app.speed;
        let n = 0;
        while (acc >= DT && n < 12) {
          autoPlay(state, rnd);
          if (state.integrity < 3 && Q.get('integrita') !== 'skutocna') state.integrity = 3;
          step(state);
          acc -= DT;
          n++;
        }
      }
      for (const ev of state.events) handleEvent(r, ev);
      state.events.length = 0;
      hud.update(dt);
      resizeRenderer(r);
      if (!fitted && r.cam.w > 80 && r.cam.h > 80) {
        fitted = true;
        const area = visibleArea(r.cam.w, r.cam.h, { top: hud.occlusion().top, bottom: 0 });
        const b = mapFitRect(mapBounds(), area);
        const f = fitRectIn(r.cam, b.minX, b.minY, b.maxX, b.maxY, area, MAP_FIT_PAD);
        r.cam.x = f.x; r.cam.y = f.y; r.cam.zoom = f.zoom;
        clampCamera(r.cam);
      }
      draw(r, state, app.view, Math.min(1, acc / DT), dt);
    } catch (err) {
      console.error(err);
    }
    frames++;
    fpsT += dt;
    if (fpsT > 1) {
      info.textContent = `${Math.round(frames / fpsT)} snímok/s · častice ${r.fx.p.n} · ${r.lowFx ? 'nízka kvalita' : 'plná kvalita'}`;
      frames = 0;
      fpsT = 0;
    }
  }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- prehľad: veže, stroje, stavy, efekty

function fakeState() {
  const kind = new Uint8Array(MAP_W * MAP_H).fill(1);
  const map = { level: { id: 'galeria' }, kind, buildCells: [], routes: [], gates: [], reactor: null };
  return {
    level: 'galeria', _m: map, towers: [], enemies: [], projectiles: [], puddles: [], impacts: [],
    integrity: 10, wave: 1, phase: 'run', _towerAt: new Map(), events: [],
  };
}

let nextId = 1;
function fakeTower(type, cx, cy, level) {
  const d = TOWERS[type];
  return {
    id: nextId++, type, cx, cy, level, angle: -Math.PI / 4, flash: 0, disabled: 0, ax: cx + 1.5, ay: cy + 1.5, cd: 0,
    _s: { range: d.range + (level - 1) * 0.2, interval: d.interval || 1, minRange: d.minRange || 0, rateBonus: 0.3 },
    _amps: [], _chain: new Float64Array(16), chainN: 0, _fireT: Math.random(),
  };
}

function fakeEnemy(type, x, y, extra = {}) {
  const d = ENEMIES[type];
  return Object.assign({
    id: nextId++, type, x, y, px: x - 0.001, py: y, dist: 0, hidden: false, dead: false, boss: !!d.boss,
    hp: 80, maxHp: 100, shield: d.shield ? 60 : 0, shieldMax: d.shield ? 60 : 0, st: [0, 0, 0, 0], stunT: 0,
    brittleT: 0, shockT: 0, corrosion: 0, immune: d.shiftEnergies ? 'cryo' : null, abilT: 0, hitT: 0,
  }, extra);
}

function runOverview() {
  const state = fakeState();
  const canvas = document.getElementById('game');
  document.getElementById('app').classList.remove('hidden');
  document.getElementById('topbar').style.display = 'none';
  document.getElementById('dock').style.display = 'none';
  document.getElementById('app').style.gridTemplateColumns = 'minmax(0, 1fr)';
  document.getElementById('app').style.gridTemplateAreas = '"top" "stage"';
  const r = createRenderer(canvas);
  if (low) setLowQuality(r, true);
  const labels = [];
  // veže: stĺpce = typy, riadky = úrovne
  TOWER_ORDER.forEach((type, i) => {
    labels.push([i + 1.5, 0.75, T.towers[type].short, '#dfe8f2']);
    for (let lv = 1; lv <= 3; lv++) state.towers.push(fakeTower(type, i + 1, lv, lv));
  });
  for (let lv = 1; lv <= 3; lv++) labels.push([0.5, lv + 0.5, 'Úr. ' + lv, '#8193ab']);
  // zosilňovač zrýchľuje susedov
  const amps = state.towers.filter((t) => t.type === 'amp');
  for (const t of state.towers) if (t.type === 'rocket') t._amps = amps;
  // stroje
  ENEMY_ORDER.forEach((type, i) => {
    state.enemies.push(fakeEnemy(type, i + 1.5, 5.3, { hp: 100 }));
    labels.push([i + 1.5, 4.65, T.enemies[type], '#ffb3c0']);
  });
  BOSS_ORDER.forEach((type, i) => {
    state.enemies.push(fakeEnemy(type, 1.6 + i * 2.9, 7.0, { hp: 70 }));
    labels.push([1.6 + i * 2.9, 6.05, T.enemies[type], '#ff8fb8']);
  });
  // stavy na strojoch
  const st = [
    ['horí', { st: [9, 0, 0, 0] }], ['mrzne', { st: [0, 9, 0, 0] }], ['nabitý', { st: [0, 0, 9, 0] }], ['leptá', { st: [0, 0, 0, 9] }],
    ['zastavený', { stunT: 99 }], ['krehký', { brittleT: 99 }], ['korózia', { corrosion: 3 }],
  ];
  st.forEach(([name, ex], i) => {
    state.enemies.push(fakeEnemy('drone', i + 1.5, 8.85, ex));
    labels.push([i + 1.5, 8.35, name, '#8193ab']);
  });
  state.enemies.push(fakeEnemy('tank', 1.5, 10.0, { immune: 'thermo', hp: 100 }));
  labels.push([1.5, 9.5, 'tienený', '#8193ab']);
  state.enemies.push(fakeEnemy('scout', 2.5, 10.0, { immune: 'cryo', hp: 100 }));
  state.enemies.push(fakeEnemy('tank', 3.5, 10.0, { shockT: 99 }));
  labels.push([3.5, 9.5, 'bez panciera', '#8193ab']);
  const hitter = fakeEnemy('shieldbearer', 5.5, 10.0);
  state.enemies.push(hitter);
  labels.push([5.5, 9.5, 'zásah do štítu', '#8193ab']);
  state.enemies.push(fakeEnemy('drone', 7.5, 10.0, { hidden: true }));
  labels.push([7.5, 9.5, 'v tuneli', '#8193ab']);
  // opravár lieči
  state.enemies.push(fakeEnemy('repairer', 6.6, 5.3 + 0.001, {}));
  state.enemies.find((e) => e.type === 'mothership').hp = 40;
  // kaluž
  state.puddles.push({ x: 7.6, y: 12.4, r: 0.8, t: 2, T: 3 });

  const cast = Q.get('cast');
  const rect = cast === 'veze' ? [0, 0.3, 9, 4.1] : cast === 'stroje' ? [0.2, 4.3, 8.8, 10.6] : cast === 'efekty' ? [0, 10.3, 9, 13] : [0, 0, MAP_W, MAP_H];
  const effects = [
    ...REACTION_ORDER.map((id, i) => () => handleEvent(r, { type: 'reaction', a: id, x: 1 + i * 1.4, y: 11.3 })),
    () => handleEvent(r, { type: 'kill', a: 'drone', x: 1.2, y: 12.4, b: 0 }),
    () => handleEvent(r, { type: 'boom', a: 1, x: 2.7, y: 12.4 }),
    () => handleEvent(r, { type: 'splash', a: 0.8, x: 4.2, y: 12.4 }),
  ];
  let effT = 0.3;
  let strikeT = 1.0;
  let fitted = false;
  let last = performance.now();
  let preroll = Q.get('predbeh') === null ? 2 : Number(Q.get('predbeh'));
  function frame(now) {
    let dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    if (preroll > 0) {
      for (let i = 0; i < Math.round(preroll * 60) - 1; i++) tick(1 / 60);
      preroll = 0;
      dt = 1 / 60;
    }
    tick(dt);
    requestAnimationFrame(frame);
  }
  function tick(dt) {
    try {
      resizeRenderer(r);
      if (!fitted && r.cam.w > 80) {
        fitted = true;
        const area = visibleArea(r.cam.w, r.cam.h, null);
        const f = fitRectIn(r.cam, rect[0], rect[1], rect[2], rect[3], area, 6, 300);
        r.cam.x = f.x; r.cam.y = f.y; r.cam.zoom = f.zoom;
        r.cam.bounds = { minX: -5, minY: -5, maxX: 15, maxY: 18 };
      }
      const t = r.time;
      // veže mieria na krúžiaci bod a strieľajú
      for (const tw of state.towers) {
        const tx = tw.cx + 0.5 + Math.cos(t * 0.8 + tw.cx) * 1.2;
        const ty = tw.cy + 0.5 + Math.sin(t * 0.8 + tw.cx) * 1.2;
        tw.ax = tx;
        tw.ay = ty;
        tw.angle = Math.atan2(ty - tw.cy - 0.5, tx - tw.cx - 0.5);
        if (tw.flash > 0) tw.flash -= dt;
        tw._fireT -= dt;
        if (tw._fireT <= 0 && tw.type !== 'amp') {
          tw._fireT = Math.max(0.2, tw._s.interval);
          tw.flash = 0.12;
          tw.cd = tw._s.interval;
          if (tw.type === 'arc') {
            tw.chainN = 3;
            const c = tw._chain;
            c[0] = tx; c[1] = ty; c[2] = tx + 0.6; c[3] = ty + 0.3; c[4] = tx + 0.9; c[5] = ty - 0.4;
          }
        }
        tw.cd = Math.max(0, tw.cd - dt);
      }
      for (const e of state.enemies) {
        e.dist += dt * 0.5;
        if (e.abilT !== undefined) e.abilT = (t % 7);
        if (e.hitT > 0) e.hitT -= dt;
      }
      // zásah do štítu každú sekundu
      if ((t % 1) < dt) hitter.hitT = 0.08;
      // efekty reakcií a ďalšie dokola
      effT -= dt;
      if (effT <= 0) {
        effT = 3;
        for (const f of effects) f();
      }
      strikeT -= dt;
      if (strikeT <= 0) {
        strikeT = 4;
        state.impacts.push({ kind: 'thermo', x: 6.3, y: 12.3, t: STRIKE_DELAY });
        state.impacts.push({ kind: 'cryo', x: 8.0, y: 12.3, t: STRIKE_DELAY + 0.8 });
      }
      for (let i = state.impacts.length - 1; i >= 0; i--) {
        const imp = state.impacts[i];
        imp.t -= dt;
        if (imp.t <= 0) {
          handleEvent(r, { type: 'strike', a: imp.kind, x: imp.x, y: imp.y });
          state.impacts.splice(i, 1);
        }
      }
      draw(r, state, { buildType: null, preview: null, selectedTower: null, aim: null }, 1, dt);
      info.textContent = `čas ${r.time.toFixed(1)} s · častice ${r.fx.p.n} · texty ${r.fx.texts.length}`;
      // popisy
      const ctx = r.ctx;
      ctx.setTransform(r.dpr, 0, 0, r.dpr, 0, 0);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '700 12px system-ui, sans-serif';
      for (const [x, y, text, col] of labels) {
        const sx = (x - r.cam.x) * r.cam.zoom + r.cam.w / 2;
        const sy = (y - r.cam.y) * r.cam.zoom + r.cam.h / 2;
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(3,5,10,0.9)';
        ctx.strokeText(text, sx, sy);
        ctx.fillStyle = col;
        ctx.fillText(text, sx, sy);
      }
    } catch (err) {
      console.error(err);
    }
  }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- obrazovky

function runScreen() {
  const { app, hud } = makeApp();
  if (mode === 'uvod') {
    hud.showLevels();
  } else if (mode === 'karta') {
    hud.showLevels();
    hud.openLevelCard(Number(Q.get('level')) || 6);
  } else if (mode === 'pomocnik') {
    hud.showLevels();
    hud.openHelp();
  } else if (mode === 'koniec') {
    const state = createGame(Number(Q.get('level')) || 3);
    const stars = Q.get('hviezdy') === null ? 3 : Number(Q.get('hviezdy'));
    state.phase = stars > 0 ? 'won' : 'lost';
    state.integrity = stars >= 3 ? 10 : stars === 2 ? 6 : stars === 1 ? 2 : 0;
    state.wave = state._level.waves;
    state.time = 412;
    state.stats.kills = 187;
    state.stats.reactions = 42;
    state.stats.strikesUsed = 9;
    app.state = state;
    const rec = recordResult(defaultProfile(), state);
    hud.showEnd(state, rec);
  }
  // bezhlavý prehliadač nedobehne CSS animácie: konečné sa hneď dokončia (okrem hotovo=0)
  if (Q.get('hotovo') !== '0') {
    const finish = () => {
      for (const a of document.getAnimations()) {
        const t = a.effect && a.effect.getTiming ? a.effect.getTiming() : null;
        if (t && t.iterations !== Infinity) { try { a.finish(); } catch { /* nič */ } }
      }
    };
    finish();
    setTimeout(finish, 50);
  }
  // úvod a koniec: rozhranie si samo animuje pozadie
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    try { hud.update(dt); } catch (err) { console.error(err); }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

// ram=375x812: stránka sa zobrazí v ráme veľkosti telefónu (bezhlavý Chrome nejde pod ~500 px šírky)
if (Q.get('ram')) {
  const [w, h] = Q.get('ram').split('x').map(Number);
  const q2 = new URLSearchParams(location.search);
  q2.delete('ram');
  const f = document.createElement('iframe');
  f.src = location.pathname + '?' + q2.toString();
  f.width = w || 375;
  f.height = h || 812;
  f.style.cssText = 'position:fixed;left:calc(50% - ' + (w || 375) / 2 + 'px);top:0;border:0;z-index:100;background:#000';
  document.body.style.background = '#000';
  document.body.append(f);
} else if (mode === 'scena') runScene();
else if (mode === 'prehlad') runOverview();
else runScreen();

export { LEVELS, levelById, enemyRadius };
