// Hlavný ovládač: obrazovky (výber levelu, hra, koniec), herná slučka (pevný krok simulácie), akcie hráča,
// mierenie zásahov, ukladanie, rady.

import { DT } from './data/config.js';
import { T } from './data/texts.js';
import { TOWER_ORDER, TARGETING } from './data/towers.js';
import { STRIKE_ORDER } from './data/strikes.js';
import { LEVELS, levelIndex } from './data/levels.js';
import {
  createGame, applyAction, step, canBuildAt, towerAt, towerById, isOver, levelOf, strikeReady,
} from './sim/game.js';
import { MAP_W, MAP_H } from './sim/map.js';
import { towerCost, upgradeCost, towerRange, canRefund } from './sim/modifiers.js';
import {
  defaultStorage, saveGame, loadGame, savedGameInfo, clearGame, loadProfile, saveProfile, recordResult,
} from './save.js';
import {
  createRenderer, resizeRenderer, draw, handleEvent, mapBounds, invalidateMapCache, trackPerf,
} from './render/renderer.js';
import {
  screenToWorld, panBy, zoomAt, animateTo, clampCamera, fitRectIn,
} from './render/camera.js';
import { visibleArea, MAP_FIT_PAD, mapFitRect } from './ui/focus.js';
import { clearEffects } from './render/effects.js';
import { createHud } from './ui/hud.js';
import { attachInput, lockPage } from './ui/input.js';
import { createRingMenu } from './ui/ringmenu.js';
import { createAudio } from './audio/audio.js';

const MAX_STEPS_PER_FRAME = 12;
const ARM_MS = 3500; // ako dlho čaká Predať/Vrátiť na potvrdenie
const CONFIRM_MIN_MS = 300; // druhé ťuknutie skôr je dvojklik, nie potvrdenie
const AFTER_RING_MS = 400; // kliknutie na mapu hneď po tlačidle ponuky je dvojklik – ignoruje sa

const storage = defaultStorage();
// zvuk sa odomkne pri prvom ťuknutí / kliknutí / klávese (pravidlo prehliadačov)
const audio = createAudio(storage);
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
  audio,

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
  // Kruhová ponuka pri mieste (view.menu): { kind: 'build', cx, cy, sel, hover, via } alebo
  // { kind: 'tower', id, arm, armAt, hover, via }. Opakovaná stavba: view.buildType (karta v paneli),
  // na dotyku view.pending = miesto s náhľadom a ✓ (druhé ťuknutie postaví).

  // Karta v paneli alebo klávesa 1–7 bez otvorenej ponuky: vyberie typ na opakovanú stavbu (znova = zrušiť)
  selectTowerType(type) {
    const s = app.state;
    if (!s || isOver(s) || !levelOf(s).towers.includes(type)) return;
    const v = app.view;
    v.menu = null;
    v.aim = null;
    v.pending = null;
    v.buildType = v.buildType === type ? null : type;
    if (v.buildType && s.credits < towerCost(s, type)) deny();
  },

  openBuildMenu(cx, cy, via) {
    const v = app.view;
    v.menu = { kind: 'build', cx, cy, sel: null, hover: null, via };
    audio.ui('uiOpen', cx + 0.5);
  },

  // Opakovaná stavba (vybraná karta) ostáva – po zavretí ponuky veže sa dá stavať ďalej
  openTowerMenu(id, via) {
    const v = app.view;
    v.pending = null;
    v.menu = { kind: 'tower', id, arm: null, armAt: 0, armRefund: false, hover: null, via };
    const t = towerById(app.state, id);
    audio.ui('uiOpen', t ? t.cx + 0.5 : null);
  },

  // Myš nad tlačidlom ponuky (náhľad dosahu, štítok); leave = kľúč, ktorý myš opustila
  ringHover(key, leave) {
    const m = app.view.menu;
    if (!m) return;
    if (key === null && m.hover !== leave) return;
    m.hover = key;
  },

  // Ťuknutie / kliknutie na tlačidlo ponuky (pointer = 'mouse' | 'touch' | 'key')
  ringAction(key, pointer) {
    const s = app.state;
    const v = app.view;
    if (!s || isOver(s)) return;
    if (pointer !== 'key') app.ringAt = performance.now();
    if (key === 'ok') {
      if (v.buildType && v.pending) buildAt(v.buildType, v.pending.cx, v.pending.cy, true);
      return;
    }
    const m = v.menu;
    if (!m) return;
    if (m.kind === 'build') {
      const cost = towerCost(s, key);
      if (s.credits < cost) {
        deny();
        m.sel = null;
        return;
      }
      // myš a klávesa stavajú hneď, dotyk až druhým ťuknutím na tú istú vežu
      if (pointer !== 'touch' || m.sel === key) buildAt(key, m.cx, m.cy, false);
      else m.sel = key;
      return;
    }
    const t = towerById(s, m.id);
    if (!t) return;
    if (key === 'up') {
      m.arm = null;
      const uc = upgradeCost(s, t);
      if (uc === null) return;
      if (s.credits < uc) {
        deny();
        return;
      }
      if (act({ type: 'upgrade', id: t.id }).ok) audio.ui('uiUpgrade', t.cx + 0.5);
    } else if (key === 'target') {
      m.arm = null;
      if (t.type === 'amp') return;
      act({ type: 'target', id: t.id, mode: TARGETING[(TARGETING.indexOf(t.targeting) + 1) % TARGETING.length] });
    } else if (key === 'sell') {
      // predaj aj vrátenie sa potvrdzujú druhým ťuknutím (kliknutím, stlačením X) na to isté tlačidlo
      if (m.arm !== 'sell') {
        m.arm = 'sell';
        m.armAt = performance.now();
        m.armRefund = canRefund(s, t);
        return;
      }
      // dvojklik nie je potvrdenie
      if (pointer !== 'key' && performance.now() - m.armAt < CONFIRM_MIN_MS) return;
      const r = act({ type: 'sell', id: t.id });
      if (r.ok) {
        v.menu = null;
        audio.ui(r.refund ? 'uiRefund' : 'uiSell', t.cx + 0.5);
        hud.toast(r.refund ? T.refunded(r.value) : T.sold(r.value));
      }
    }
  },

  cancel() {
    const v = app.view;
    v.buildType = null;
    v.pending = null;
    v.menu = null;
    v.aim = null;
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
    // mierenie ruší stavbu aj ponuku, aby ťuknutie na mapu znamenalo len jedno
    v.buildType = null;
    v.pending = null;
    v.menu = null;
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

  // dir 0 = dokola ×1 → ×2 → ×3 → ×1 (tlačidlo, klávesa R); +1/−1 = numerická klávesnica (bez pretočenia)
  cycleSpeed(dir = 0) {
    if (dir === 0) app.speed = (app.speed % 3) + 1;
    else app.speed = dir > 0 ? Math.min(3, app.speed + 1) : Math.max(1, app.speed - 1);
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

// Odvodené polia (preview, selectedTower, rangeNext) sa prepočítajú každú snímku v syncView()
function emptyView() {
  return {
    buildType: null, preview: null, selectedTower: null, aim: null,
    menu: null, pending: null, hover: null, rangeNext: null,
  };
}

const hud = createHud(app);
const ring = createRingMenu(app, document.getElementById('stage'), renderer.cam);

// Postaví vežu; pri opakovanej stavbe ostane typ vybraný, kým sú kredity
function buildAt(type, cx, cy, repeat) {
  const s = app.state;
  const v = app.view;
  const r = act({ type: 'build', tower: type, cx, cy });
  if (!r.ok) {
    if (s.credits < towerCost(s, type)) deny();
    return false;
  }
  tipDone('build', true);
  audio.ui('uiBuild', cx + 0.5);
  v.menu = null;
  v.pending = null;
  if (repeat && s.credits < towerCost(s, type)) v.buildType = null;
  return true;
}

// Málo kreditov: oznam a zvuk „nedá sa“
function deny() {
  hud.toast(T.noCredits);
  audio.ui('uiDeny');
}

function cellInfo(s, cx, cy) {
  return s._m.buildCells.find((c) => c.cx === cx && c.cy === cy) || null;
}

// Náhľad stavby, vybraná veža a dosah po vylepšení podľa ponuky a myši
function syncView() {
  const s = app.state;
  const v = app.view;
  const m = v.menu;
  if (m && m.kind === 'build' && !canBuildAt(s, m.cx, m.cy)) v.menu = null;
  if (m && m.kind === 'tower' && !towerById(s, m.id)) v.menu = null;
  // potvrdenie predaja vyprší
  // potvrdenie predaja vyprší; potvrdené „Vrátiť“ sa po uplynutí poistky nesmie zmeniť na predaj za 70 %
  if (v.menu && v.menu.arm) {
    const t = towerById(s, v.menu.id);
    if (performance.now() - v.menu.armAt > ARM_MS || !t || (v.menu.armRefund && !canRefund(s, t))) v.menu.arm = null;
  }
  if (v.pending && (!v.buildType || !canBuildAt(s, v.pending.cx, v.pending.cy))) v.pending = null;
  const mm = v.menu;
  v.selectedTower = mm && mm.kind === 'tower' ? mm.id : null;
  v.rangeNext = null;
  if (mm && mm.kind === 'tower' && mm.hover === 'up') {
    const t = towerById(s, mm.id);
    if (t && upgradeCost(s, t) !== null) {
      const c = cellInfo(s, t.cx, t.cy);
      v.rangeNext = { cx: t.cx, cy: t.cy, type: t.type, r: towerRange(s, t.type, !!(c && c.platform), t.level + 1) };
    }
  }
  let p = null;
  if (mm && mm.kind === 'build' && (mm.hover || mm.sel)) p = { cx: mm.cx, cy: mm.cy, type: mm.hover || mm.sel, armed: !!mm.sel };
  else if (v.buildType && v.pending) p = { cx: v.pending.cx, cy: v.pending.cy, type: v.buildType, armed: true };
  else if (v.buildType && !mm && v.hover && canBuildAt(s, v.hover.cx, v.hover.cy)) {
    p = { cx: v.hover.cx, cy: v.hover.cy, type: v.buildType, armed: false };
  }
  if (p) {
    const c = cellInfo(s, p.cx, p.cy);
    p.platform = !!(c && c.platform);
    p.ore = !!(c && c.ore);
    p.ok = s.credits >= towerCost(s, p.type);
  }
  v.preview = p;
  // kurzor ukazuje, na čo sa dá kliknúť
  let cur = 'default';
  if (v.aim) cur = 'crosshair';
  else if (v.hover && (canBuildAt(s, v.hover.cx, v.hover.cy) || towerAt(s, v.hover.cx, v.hover.cy))) cur = 'pointer';
  if (canvas.style.cursor !== cur) canvas.style.cursor = cur;
}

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
// zmenšovať ani posúvať (hráč by ťukol vedľa). Stavba a veža majú ponuku priamo pri mieste, takže sa
// kvôli nim mapa tiež neposúva.
function fitArea() {
  const cam = renderer.cam;
  return visibleArea(cam.w, cam.h, null);
}

function fitSig() {
  const cam = renderer.cam;
  return Math.round(cam.w) + 'x' + Math.round(cam.h);
}

function fitMap() {
  const cam = renderer.cam;
  const area = fitArea();
  const b = mapFitRect(mapBounds(), area);
  const f = fitRectIn(cam, b.minX, b.minY, b.maxX, b.maxY, area, MAP_FIT_PAD);
  app.fitSize = fitSig();
  cam.anim = null;
  cam.x = f.x;
  cam.y = f.y;
  cam.zoom = f.zoom;
  clampCamera(cam);
}

// ------------------------------------------------ udalosti zo simulácie

function processEvents() {
  const s = app.state;
  const evs = s.events;
  const map = s._m;
  for (let i = 0; i < evs.length; i++) {
    const ev = evs[i];
    handleEvent(renderer, ev);
    audio.onEvent(ev, s);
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

function cellAt(x, y) {
  screenToWorld(renderer.cam, x, y, tmp);
  return { wx: tmp[0], wy: tmp[1], cx: Math.floor(tmp[0]), cy: Math.floor(tmp[1]) };
}

function onTap(x, y, pointer) {
  const s = app.state;
  if (!s || app.screen !== 'game' || app.modalClose) return;
  // druhé kliknutie dvojkliku na tlačidlo ponuky (ponuka sa už zavrela) nesmie otvoriť niečo na mape
  if (performance.now() - (app.ringAt || 0) < AFTER_RING_MS) return;
  const { wx, wy, cx, cy } = cellAt(x, y);
  const v = app.view;
  if (pointer !== 'mouse') v.hover = null;
  if (v.aim) {
    // ťuknutie mimo mapy mierenie nezruší ani nevystrelí
    if (wx < 0 || wy < 0 || wx > MAP_W || wy > MAP_H) return;
    const r = act({ type: 'strike', kind: v.aim, x: wx, y: wy });
    if (r.ok) v.aim = null;
    return;
  }
  if (isOver(s)) return;
  const free = canBuildAt(s, cx, cy);
  const t = towerAt(s, cx, cy);
  // opakovaná stavba (vybraná karta): myš stavia hneď, dotyk druhým ťuknutím na to isté miesto (alebo ✓)
  if (v.buildType) {
    const m0 = v.menu;
    v.menu = null;
    if (m0 && m0.kind === 'tower' && t && t.id === m0.id) return; // ťuknutie na tú istú vežu ponuku zavrie
    if (free) {
      if (pointer === 'mouse' || (v.pending && v.pending.cx === cx && v.pending.cy === cy)) {
        buildAt(v.buildType, cx, cy, true);
      } else v.pending = { cx, cy };
    } else if (t) app.openTowerMenu(t.id, pointer);
    else v.pending = null;
    return;
  }
  const m = v.menu;
  // ťuknutie na to isté miesto ponuku zavrie, na iné ju presunie, mimo ju zavrie
  if (m && m.kind === 'build' && m.cx === cx && m.cy === cy) v.menu = null;
  else if (m && m.kind === 'tower' && t && t.id === m.id) v.menu = null;
  else if (free) app.openBuildMenu(cx, cy, pointer);
  else if (t) app.openTowerMenu(t.id, pointer);
  else v.menu = null;
}

function inGame() {
  return app.screen === 'game' && !app.modalClose && !!app.state;
}

attachInput(canvas, {
  onTap,
  inGame,
  onHover(x, y) {
    if (!app.state || app.screen !== 'game') return;
    if (x === null) {
      app.view.hover = null;
      return;
    }
    const c = cellAt(x, y);
    const h = app.view.hover;
    if (!h || h.cx !== c.cx || h.cy !== c.cy) app.view.hover = { cx: c.cx, cy: c.cy };
  },
  onCancel() {
    if (app.screen === 'game' && !app.modalClose) app.cancel();
  },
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
    if (!inGame()) return false;
    const types = TOWER_ORDER.filter((t) => levelOf(app.state).towers.includes(t));
    const type = types[n - 1];
    if (!type) return false;
    // pri otvorenej ponuke miesta veža hneď vznikne, inak sa vyberie typ na opakovanú stavbu
    if (app.view.menu && app.view.menu.kind === 'build') app.ringAction(type, 'key');
    else app.selectTowerType(type);
    return true;
  },
  // U vylepšiť, T cieľ, X predať/vrátiť (dvakrát) – pre vežu s otvorenou ponukou
  onTowerKey(key) {
    if (!inGame()) return false;
    const m = app.view.menu;
    if (!m || m.kind !== 'tower') return false;
    app.ringAction(key, 'key');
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
    if (!inGame()) return false;
    app.callWave();
    return true;
  },
  onPause() {
    if (app.screen !== 'game' || app.modalClose) return;
    app.togglePause();
  },
  onSpeed(d) {
    if (app.screen === 'game') app.cycleSpeed(d);
  },
  onMute() {
    audio.toggleMute();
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
    ring.repaintIcons();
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
  // trvalé zvuky podľa stavu hry (pauza, okno, iná obrazovka = ticho)
  try {
    audio.update(s, app.screen, app.paused, !!app.modalClose);
  } catch (err) {
    console.error(err);
  }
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
      syncView();
      hud.update(dt);
      resizeRenderer(renderer);
      // zmena plochy (zloženie vlny na dva riadky, otočenie, rada hore zmizla): ak hráč mapou nehýbal, znova ju roztiahni
      if (!app.needFit && app.autoFit && app.fitSize !== fitSig()) {
        app.needFit = true;
      }
      if (app.needFit && renderer.cam.w > 80 && renderer.cam.h > 80) {
        app.needFit = false;
        fitMap();
      }
      draw(renderer, s, app.view, Math.min(1, app.acc / DT), dt);
      ring.update();
    } catch (err) {
      console.error(err);
    }
  }
  requestAnimationFrame(frame);
}

hud.showLevels();
requestAnimationFrame(frame);
