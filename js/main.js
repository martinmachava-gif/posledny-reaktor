// Hlavný ovládač: obrazovky (výber levelu, hra, koniec), herná slučka (pevný krok simulácie), akcie hráča,
// mierenie zásahov, ukladanie, rady.

import { DT } from './data/config.js';
import { T } from './data/texts.js';
import { TOWER_ORDER } from './data/towers.js';
import { STRIKE_ORDER } from './data/strikes.js';
import { LEVELS, levelIndex } from './data/levels.js';
import {
  createGame, applyAction, step, canBuildAt, towerAt, isOver, levelOf, strikeReady,
} from './sim/game.js';
import { MAP_W, MAP_H } from './sim/map.js';
import { towerCost } from './sim/modifiers.js';
import {
  defaultStorage, saveGame, loadGame, savedGameInfo, clearGame, loadProfile, saveProfile, recordResult,
} from './save.js';
import {
  createRenderer, resizeRenderer, draw, handleEvent, mapBounds, invalidateMapCache, trackPerf,
} from './render/renderer.js';
import {
  screenToWorld, panBy, zoomAt, animateTo, clampCamera, fitRectIn, ensureVisible,
} from './render/camera.js';
import { focusRect, visibleArea, MAP_FIT_PAD, mapFitRect } from './ui/focus.js';
import { clearEffects } from './render/effects.js';
import { createHud } from './ui/hud.js';
import { attachInput, lockPage } from './ui/input.js';

const MAX_STEPS_PER_FRAME = 12;

const storage = defaultStorage();
const canvas = document.getElementById('game');
const renderer = createRenderer(canvas);
const tmp = [0, 0];

const app = {
  state: null,
  profile: loadProfile(storage),
  view: emptyView(),
  speed: 1,
  paused: false,
  screen: 'levels',
  acc: 0,
  currentTip: null,
  modalClose: null,
  modalPaused: false,

  savedInfo() {
    return savedGameInfo(storage);
  },

  // ------------------------------------------------ obrazovky
  play(levelId, mode) {
    const saved = savedGameInfo(storage);
    const go = () => {
      clearGame(storage);
      startWith(createGame(levelId, mode), false);
    };
    if (saved) hud.confirm(T.play, T.confirmReplace, go);
    else go();
  },

  continueSaved() {
    const s = loadGame(storage);
    if (!s) {
      hud.showLevels();
      return;
    }
    // po návrate do rozohranej hry sa začína v pauze
    startWith(s, true);
  },

  restart() {
    const s = app.state;
    if (!s) return;
    clearGame(storage);
    startWith(createGame(s.level, s.mode), false);
  },

  nextLevel() {
    const s = app.state;
    if (!s) return;
    const next = LEVELS[levelIndex(s.level) + 1];
    if (!next) {
      app.toLevels();
      return;
    }
    clearGame(storage);
    startWith(createGame(next.id, 'normal'), false);
  },

  toLevels() {
    persist();
    app.state = null;
    app.view = emptyView();
    app.currentTip = null;
    app.screen = 'levels';
    hud.showLevels();
  },

  // ------------------------------------------------ stavba a veže
  selectTowerType(type) {
    const s = app.state;
    if (!s || isOver(s) || !levelOf(s).towers.includes(type)) return;
    const v = app.view;
    v.selectedTower = null;
    v.aim = null;
    v.preview = null;
    v.buildType = v.buildType === type ? null : type;
    if (v.buildType && s.credits < towerCost(s, type)) hud.toast(T.noCredits);
    if (v.buildType) tipDone('build', false);
  },

  confirmBuild() {
    const v = app.view;
    if (!v.buildType || !v.preview) return;
    const r = act({ type: 'build', tower: v.buildType, cx: v.preview.cx, cy: v.preview.cy });
    if (r.ok) {
      v.preview = null;
      tipDone('build', true);
      if (app.state.credits < towerCost(app.state, v.buildType)) v.buildType = null;
    }
  },

  cancel() {
    const v = app.view;
    v.buildType = null;
    v.preview = null;
    v.selectedTower = null;
    v.aim = null;
  },

  upgradeSelected() {
    if (app.view.selectedTower !== null) act({ type: 'upgrade', id: app.view.selectedTower });
  },

  sellSelected() {
    if (app.view.selectedTower === null) return;
    const r = act({ type: 'sell', id: app.view.selectedTower });
    if (r.ok) app.view.selectedTower = null;
  },

  setTargeting(id, mode) {
    act({ type: 'target', id, mode });
  },

  // ------------------------------------------------ zásahy
  aimStrike(kind) {
    const s = app.state;
    if (!s || isOver(s) || s.strikes[kind] === undefined) return;
    const v = app.view;
    if (v.aim === kind) {
      v.aim = null;
      return;
    }
    if (s.phase !== 'run') {
      hud.toast(T.strikeOnlyInWave);
      return;
    }
    if (!strikeReady(s, kind)) {
      hud.toast(`${T.strikes[kind].name}: ${T.strikeCharging.toLowerCase()}`);
      return;
    }
    // mierenie ruší stavbu aj výber veže, aby ťuknutie na mapu znamenalo len jedno
    v.buildType = null;
    v.preview = null;
    v.selectedTower = null;
    v.aim = kind;
    tipDone('strike', true);
  },

  // ------------------------------------------------ vlna, rýchlosť, pauza
  callWave() {
    const s = app.state;
    if (!s || isOver(s)) return;
    const wasReady = s.phase === 'ready';
    const r = act({ type: 'callWave' });
    if (!r.ok) return;
    app.paused = false;
    if (wasReady) tipDone('start', true);
    else {
      tipDone('callEarly', true);
      if (r.bonus > 0) hud.toast(T.calledEarly(r.bonus));
    }
  },

  togglePause() {
    if (!app.state) return;
    app.paused = !app.paused;
    app.modalPaused = false;
  },

  cycleSpeed(dir = 1) {
    app.speed = dir > 0 ? (app.speed % 3) + 1 : Math.max(1, app.speed - 1);
  },

  centerCamera() {
    if (!app.state) return;
    const area = fitArea();
    const b = mapFitRect(mapBounds(), area);
    app.autoFit = true;
    animateTo(renderer.cam, fitRectIn(renderer.cam, b.minX, b.minY, b.maxX, b.maxY, area, MAP_FIT_PAD), 0.4);
  },

  // ------------------------------------------------ rady a okná
  dismissTip() {
    if (app.currentTip) tipDone(app.currentTip, true);
  },

  onModalOpened(close) {
    app.modalClose = close;
    if (app.screen === 'game' && app.state && app.state.phase === 'run' && !app.paused) {
      app.paused = true;
      app.modalPaused = true;
    }
  },

  onModalClosed() {
    app.modalClose = null;
    if (app.modalPaused) {
      app.paused = false;
      app.modalPaused = false;
    }
  },
};

function emptyView() {
  return { buildType: null, preview: null, selectedTower: null, aim: null };
}

const hud = createHud(app);

function act(a) {
  const s = app.state;
  if (!s) return { ok: false };
  return applyAction(s, a);
}

// Uloží rozohraný level (pri štarte vlny, skrytí stránky a odchode); skončený level zmaže
function persist() {
  const s = app.state;
  if (!s || app.screen !== 'game') return;
  // nezačatý level bez veží nie je čo ukladať (inak by sa vo výbere ukazovalo „Pokračovať“)
  if (s.phase === 'ready' && s.towers.length === 0) return;
  saveGame(storage, s);
}

function startWith(state, paused) {
  if (app.modalClose) app.modalClose();
  app.state = state;
  app.view = emptyView();
  app.paused = !!paused && state.phase === 'run';
  app.modalPaused = false;
  app.speed = 1;
  app.acc = 0;
  app.currentTip = null;
  app.screen = 'game';
  clearEffects(renderer.fx);
  invalidateMapCache(renderer);
  hud.setupLevel(state);
  hud.showGame();
  resizeRenderer(renderer);
  renderer.cam.anim = null;
  // úvodný pohľad sa nastaví v slučke, až keď má plátno skutočnú veľkosť a panely sú vykreslené
  app.needFit = true;
  app.autoFit = true;
  app.focusSig = '';
  app.focusBack = null;
  draw(renderer, state, app.view, 1, 0);
  persist();
  pickTip();
}

// ------------------------------------------------ rady pri prvej hre

function tipSeen(key) {
  return app.profile.tips.includes(key);
}

function tipDone(key, seen) {
  if (app.currentTip === key) app.currentTip = null;
  if (seen && !tipSeen(key)) {
    app.profile.tips.push(key);
    saveProfile(storage, app.profile);
  }
  pickTip();
}

function pickTip() {
  const s = app.state;
  if (!s || app.currentTip || isOver(s)) return;
  if (!tipSeen('build') && s.towers.length === 0 && s.phase === 'ready') app.currentTip = 'build';
  else if (!tipSeen('start') && s.phase === 'ready' && s.towers.length > 0) app.currentTip = 'start';
  else if (!tipSeen('strike') && s.phase === 'run' && STRIKE_ORDER.some((k) => strikeReady(s, k))) app.currentTip = 'strike';
  else if (!tipSeen('callEarly') && s.phase === 'run' && s.countdown > 0 && s.enemies.length === 0) app.currentTip = 'callEarly';
}

// ------------------------------------------------ kamera a viditeľná plocha (bez panelov)

// Plocha pre celú mapu je celé plátno. Rada hore mapu len dočasne prekryje – mapa sa kvôli nej nesmie
// zmenšovať ani posúvať (hráč by ťukol vedľa). Spodné panely (karta veže) sa riešia posunom kamery.
function fitArea() {
  const cam = renderer.cam;
  return visibleArea(cam.w, cam.h, null);
}

function fitSig() {
  const cam = renderer.cam;
  return Math.round(cam.w) + 'x' + Math.round(cam.h);
}

function currentArea() {
  const cam = renderer.cam;
  return visibleArea(cam.w, cam.h, hud.occlusion());
}

function fitMap() {
  const cam = renderer.cam;
  const area = fitArea();
  const b = mapFitRect(mapBounds(), area);
  const f = fitRectIn(cam, b.minX, b.minY, b.maxX, b.maxY, area, MAP_FIT_PAD);
  app.fitSize = fitSig();
  app.focusBack = null;
  cam.anim = null;
  cam.x = f.x;
  cam.y = f.y;
  cam.zoom = f.zoom;
  clampCamera(cam);
}

// Keď sa otvorí panel alebo zmení výber, posuň kameru len vtedy, ak to, čoho sa panel týka, nie je vidno.
function updateFocus() {
  const cam = renderer.cam;
  const area = currentArea();
  const f = focusRect(app.state, app.view);
  const sig = (f ? f.key : '-') + '|' + Math.round(area.y0) + '|' + Math.round(area.y1) + '|' + Math.round(cam.w);
  if (sig === app.focusSig) return;
  app.focusSig = sig;
  if (!f) {
    // panel sa zavrel: kamera sa vráti tam, kde bola pred automatickým posunom (mapa neostane odsunutá)
    if (app.focusBack) {
      animateTo(cam, app.focusBack, 0.3);
      app.focusBack = null;
    }
    return;
  }
  // dosah veže trčiaci mimo mapy netreba ukazovať – kvôli nemu sa mapa neposúva
  const mb = mapBounds();
  const minX = Math.max(f.minX, mb.minX);
  const minY = Math.max(f.minY, mb.minY);
  const maxX = Math.min(f.maxX, mb.maxX);
  const maxY = Math.min(f.maxY, mb.maxY);
  const target = ensureVisible(cam, minX, minY, maxX, maxY, area, 10);
  if (target) {
    if (!app.focusBack) app.focusBack = { x: cam.x, y: cam.y, zoom: cam.zoom };
    animateTo(cam, target, 0.35);
  }
}

// ------------------------------------------------ udalosti zo simulácie

function processEvents() {
  const s = app.state;
  const evs = s.events;
  const map = s._m;
  for (let i = 0; i < evs.length; i++) {
    const ev = evs[i];
    handleEvent(renderer, ev);
    if (ev.type === 'waveStart') {
      persist();
      for (const g of map.gates) if (g.open === ev.a && ev.a > 1) hud.toast(T.gateOpened);
    } else if (ev.type === 'waveEnd') {
      hud.toast(T.waveCleared(ev.a, ev.b));
    } else if (ev.type === 'reaction') {
      if (!app.profile.discovered.includes(ev.a)) {
        app.profile.discovered.push(ev.a);
        saveProfile(storage, app.profile);
        hud.toast(T.discovered(T.reactions[ev.a].name));
        if (!tipSeen('reaction') && !app.currentTip) app.currentTip = 'reaction';
      }
    }
  }
  evs.length = 0;
  if (app.view.aim && (s.phase !== 'run' || !strikeReady(s, app.view.aim))) app.view.aim = null;
  if (!app.currentTip) pickTip();
  if (isOver(s) && app.screen === 'game') finishGame();
}

function finishGame() {
  const s = app.state;
  app.screen = 'end';
  app.view = emptyView();
  app.currentTip = null;
  clearGame(storage);
  const rec = recordResult(app.profile, s);
  saveProfile(storage, app.profile);
  setTimeout(() => {
    if (app.state === s && app.screen === 'end') hud.showEnd(s, rec);
  }, 900);
}

// ------------------------------------------------ vstup

function onTap(x, y) {
  const s = app.state;
  if (!s || app.screen !== 'game' || app.modalClose) return;
  screenToWorld(renderer.cam, x, y, tmp);
  const wx = tmp[0];
  const wy = tmp[1];
  const cx = Math.floor(wx);
  const cy = Math.floor(wy);
  const v = app.view;
  if (v.aim) {
    // ťuknutie mimo mapy mierenie nezruší ani nevystrelí
    if (wx < 0 || wy < 0 || wx > MAP_W || wy > MAP_H) return;
    const r = act({ type: 'strike', kind: v.aim, x: wx, y: wy });
    if (r.ok) v.aim = null;
    return;
  }
  if (v.buildType) {
    if (canBuildAt(s, cx, cy)) {
      const cell = s._m.buildCells.find((c) => c.cx === cx && c.cy === cy);
      v.preview = {
        cx, cy, platform: !!(cell && cell.platform), ore: !!(cell && cell.ore),
        ok: s.credits >= towerCost(s, v.buildType),
      };
      return;
    }
    const t = towerAt(s, cx, cy);
    if (t) {
      v.buildType = null;
      v.preview = null;
      v.selectedTower = t.id;
      return;
    }
    v.preview = null;
    return;
  }
  const t = towerAt(s, cx, cy);
  v.selectedTower = t ? t.id : null;
}

attachInput(canvas, {
  onTap,
  onPan(dx, dy) {
    if (!app.state) return;
    panBy(renderer.cam, dx, dy);
    app.autoFit = false;
  },
  onZoom(f, x, y) {
    if (!app.state) return;
    zoomAt(renderer.cam, f, x, y);
    app.autoFit = false;
  },
  onDigit(n) {
    if (app.screen !== 'game' || app.modalClose || !app.state) return false;
    const types = TOWER_ORDER.filter((t) => levelOf(app.state).towers.includes(t));
    const type = types[n - 1];
    if (!type) return false;
    app.selectTowerType(type);
    return true;
  },
  onStrikeKey(i) {
    if (app.screen !== 'game' || app.modalClose || !app.state) return false;
    const kinds = STRIKE_ORDER.filter((k) => levelOf(app.state).strikes.includes(k));
    if (!kinds[i]) return false;
    app.aimStrike(kinds[i]);
    return true;
  },
  onSpace() {
    if (app.screen !== 'game' || app.modalClose || !app.state) return;
    app.callWave();
  },
  onPause() {
    if (app.screen !== 'game' || app.modalClose) return;
    app.togglePause();
  },
  onSpeed(d) {
    if (app.screen === 'game') app.cycleSpeed(d);
  },
  onEscape() {
    if (app.modalClose) {
      app.modalClose();
      return;
    }
    if (app.screen === 'game') app.cancel();
  },
});
lockPage();

// ------------------------------------------------ veľkosť, viditeľnosť

function onResize() {
  resizeRenderer(renderer);
}
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', () => setTimeout(onResize, 200));
if (window.ResizeObserver) new ResizeObserver(onResize).observe(document.getElementById('stage'));
// presun okna na monitor s inou hustotou pixelov
function watchDpr() {
  if (!window.matchMedia) return;
  const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
  const on = () => {
    onResize();
    hud.repaintIcons();
    watchDpr();
  };
  if (mq.addEventListener) mq.addEventListener('change', on, { once: true });
}
watchDpr();

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (app.state && app.state.phase === 'run') {
      app.paused = true;
      app.modalPaused = false;
    }
    persist();
  }
});
window.addEventListener('pagehide', persist);

// ------------------------------------------------ herná slučka

let lastT = performance.now();
function frame(now) {
  const dt = Math.min(0.25, Math.max(0, (now - lastT) / 1000));
  lastT = now;
  trackPerf(renderer, dt);
  const s = app.state;
  if (!s || app.screen === 'levels') hud.update(dt);
  if (s && app.screen !== 'levels') {
    try {
      if (s.phase === 'run' && !app.paused && app.screen === 'game') {
        app.acc += dt * app.speed;
        let n = 0;
        while (app.acc >= DT && n < MAX_STEPS_PER_FRAME && s.phase === 'run') {
          step(s);
          app.acc -= DT;
          n++;
        }
        if (n >= MAX_STEPS_PER_FRAME) app.acc = 0;
        if (s.phase !== 'run') app.acc = 0;
      } else {
        app.acc = 0;
      }
      processEvents();
      // vybraná veža mohla zmiznúť
      if (app.view.selectedTower !== null && !s.towers.some((t) => t.id === app.view.selectedTower)) {
        app.view.selectedTower = null;
      }
      if (app.view.preview && app.view.buildType) {
        app.view.preview.ok = s.credits >= towerCost(s, app.view.buildType) && canBuildAt(s, app.view.preview.cx, app.view.preview.cy);
      }
      hud.update(dt);
      resizeRenderer(renderer);
      // zmena plochy (zloženie vlny na dva riadky, otočenie, rada hore zmizla): ak hráč mapou nehýbal, znova ju roztiahni
      if (!app.needFit && app.autoFit && app.fitSize !== fitSig()) {
        app.needFit = true;
      }
      if (app.needFit && renderer.cam.w > 80 && renderer.cam.h > 80) {
        app.needFit = false;
        fitMap();
      } else if (!app.needFit && app.screen === 'game') {
        updateFocus();
      }
      draw(renderer, s, app.view, Math.min(1, app.acc / DT), dt);
    } catch (err) {
      console.error(err);
    }
  }
  requestAnimationFrame(frame);
}

hud.showLevels();
requestAnimationFrame(frame);
