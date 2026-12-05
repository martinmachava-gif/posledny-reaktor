// HTML rozhranie: horná lišta, riadok vlny, zásahy, karty veží, stavba, karta veže, mierenie, rady, oznamy,
// výber levelu, karta levelu, koncová obrazovka, pomocník, menu.

import { T } from '../data/texts.js';
import { TOWERS, TOWER_ORDER, TARGETING, ENERGY_COLORS, TOWER_LEVELS } from '../data/towers.js';
import { REACTIONS, REACTION_ORDER, STATUS_ORDER } from '../data/reactions.js';
import { ENEMY_ORDER, BOSS_ORDER } from '../data/enemies.js';
import { STRIKES, STRIKE_ORDER } from '../data/strikes.js';
import { GAME } from '../data/config.js';
import { LEVELS, levelById } from '../data/levels.js';
import { summarizePlan } from '../sim/waves.js';
import { gateOpenAt } from '../sim/map.js';
import {
  towerCost, upgradeCost, sellValue, callEarlyBonus, strikeDamage, strikeStrength, shownCredits,
} from '../sim/modifiers.js';
import { towerById, nextPlan, strikeReady, strikeProgress, levelOf } from '../sim/game.js';
import { paintTowerIcon, paintEnemyIcon } from '../render/icons.js';
import { paintMapPreview } from '../render/mapdraw.js';
import { towerColor } from '../render/art.js';
import { createBackdrop } from './backdrop.js';
import {
  levelStars, isUnlocked, isHardUnlocked, totalStars, maxStars,
} from '../save.js';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}

function button(text, cls, onClick) {
  const b = el('button', 'btn' + (cls ? ' ' + cls : ''), text);
  b.type = 'button';
  b.addEventListener('click', (ev) => {
    ev.stopPropagation();
    // bez fokusu, aby medzerník neaktivoval tlačidlo druhýkrát
    if (b.blur) b.blur();
    onClick(ev);
  });
  return b;
}

const fmt = (v) => {
  const r = Math.round(v * 100) / 100;
  return String(r).replace('.', ',');
};

// Ikona karty sa kreslí v 34 px (na počítači), na mobile ju CSS zmenší na 24 px (ostane ostrá)
const CARD_ICON = 34;

const starsText = (n) => '★'.repeat(n) + '☆'.repeat(3 - n);

export function createHud(app) {
  const $ = (id) => document.getElementById(id);
  const root = $('app');
  const topbar = $('topbar');
  const wavebar = $('wavebar');
  const strikebar = $('strikebar');
  const towerbar = $('towerbar');
  const stageTop = $('stage-top');
  const stageBottom = $('stage-bottom');
  const screens = $('screens');
  document.title = T.title;

  // ---------------------------------------------------------------- horná lišta
  const stInt = el('div', 'stat');
  stInt.append(el('span', 'ico ico-int'), el('span', 'lbl', T.integrity));
  const vInt = el('span', 'val');
  stInt.append(vInt);
  const stCr = el('div', 'stat');
  stCr.append(el('span', 'ico ico-cr'), el('span', 'lbl', T.credits));
  const vCr = el('span', 'val');
  stCr.append(vCr);
  const stWave = el('div', 'stat');
  stWave.append(el('span', 'ico ico-wave'), el('span', 'lbl', T.wave));
  const vWave = el('span', 'val');
  stWave.append(vWave);
  const bSpeed = button('×1', 'icon', () => app.cycleSpeed());
  bSpeed.title = T.speed;
  bSpeed.setAttribute('aria-label', T.speed);
  const bPause = button('', 'icon', () => app.togglePause());
  const iPause = el('span', 'i-pause');
  bPause.append(iPause);
  bPause.setAttribute('aria-label', T.pause);
  const bHelp = button('?', 'icon', () => openHelp());
  bHelp.setAttribute('aria-label', T.help);
  const bMenu = button('≡', 'icon', () => openMenu());
  bMenu.setAttribute('aria-label', T.menu);
  topbar.append(stInt, stCr, stWave, el('span', 'spacer'), bSpeed, bPause, bHelp, bMenu);

  // ---------------------------------------------------------------- karty veží a zásahy (podľa levelu)
  let towerCards = {};
  let strikeBtns = {};
  let levelTypes = [];

  function setupLevel(state) {
    const level = levelOf(state);
    towerbar.textContent = '';
    strikebar.textContent = '';
    towerCards = {};
    strikeBtns = {};
    levelTypes = TOWER_ORDER.filter((t) => level.towers.includes(t));
    levelTypes.forEach((type, i) => {
      const c = el('button', 'tcard');
      c.type = 'button';
      c.style.setProperty('--tc', towerColor(type));
      const cv = el('canvas');
      paintTowerIcon(cv, type, CARD_ICON);
      const info = el('span', 'tinfo');
      // na mobile krátky názov (7 kariet vedľa seba), na počítači celý
      const name = el('span', 'tname', T.towers[type].name);
      const short = el('span', 'tshort', T.towers[type].short);
      const cost = el('span', 'tcost', '');
      info.append(name, short, cost);
      c.setAttribute('aria-label', T.towers[type].name);
      c.append(cv, info, el('span', 'key', String(i + 1)));
      c.addEventListener('click', (ev) => {
        ev.stopPropagation();
        app.selectTowerType(type);
      });
      towerbar.append(c);
      towerCards[type] = { el: c, cost, last: '', cv };
    });
    STRIKE_ORDER.filter((k) => level.strikes.includes(k)).forEach((kind, i) => {
      const b = el('button', 'strike ' + kind);
      b.type = 'button';
      const fill = el('span', 'fill');
      b.append(fill, el('span', 'orb'), el('span', 'slbl', T.strikes[kind].name), el('span', 'key', 'QW'[i]));
      b.setAttribute('aria-label', T.strikes[kind].name);
      b.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (b.blur) b.blur();
        app.aimStrike(kind);
      });
      strikebar.append(b);
      strikeBtns[kind] = { el: b, fill, last: '' };
    });
    // najdlhší celý názov (px) – podľa neho sa rozhodne, či sa na kartu zmestí celý názov
    const mc = document.createElement('canvas').getContext('2d');
    mc.font = '600 12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    longName = Math.max(...levelTypes.map((t) => mc.measureText(T.towers[t].name).width));
    cardCheck = 0;
    lastBarW = -1;
    invalidate();
  }

  // Úzke karty (mobil, veľa veží): len krátky názov; široké: len celý názov
  let longName = 0;
  let cardCheck = 0;
  let lastBarW = -1;
  function checkCardWidth(dt) {
    cardCheck -= dt;
    if (cardCheck > 0 || !levelTypes.length) return;
    cardCheck = 0.4;
    const w = towerbar.clientWidth;
    if (w === lastBarW) return;
    lastBarW = w;
    const n = levelTypes.length;
    const card = (w - 4 * (n - 1)) / n;
    towerbar.classList.toggle('wide-cards', card - 10 >= longName);
  }

  // ---------------------------------------------------------------- plocha
  const tipBox = el('div', 'tip hidden');
  const tipText = el('span', 'grow');
  tipBox.append(tipText, button(T.ok, 'small', () => app.dismissTip()));
  const toastBox = el('div', 'toast hidden');
  const pausedLabel = el('div', 'paused-label hidden', T.paused);
  stageTop.append(tipBox, toastBox, pausedLabel);

  // nad mapou nič nepláva: „Vycentrovať mapu“ je v menu
  const actionPanel = el('div', 'panel hidden');
  stageBottom.append(actionPanel);

  // panely nesmú posúvať mapu
  for (const p of [actionPanel, tipBox, wavebar, $('controls')]) {
    p.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  let toastTimer = 0;
  const toastQueue = [];
  function toast(text) {
    if (toastQueue.length > 4) toastQueue.shift();
    toastQueue.push(text);
    if (toastTimer <= 0) nextToast();
  }
  function nextToast() {
    const t = toastQueue.shift();
    if (!t) {
      toastBox.classList.add('hidden');
      toastTimer = 0;
      return;
    }
    toastBox.textContent = t;
    toastBox.classList.remove('hidden');
    toastBox.style.animation = 'none';
    void toastBox.offsetWidth;
    toastBox.style.animation = '';
    toastTimer = 2.6;
  }

  // ---------------------------------------------------------------- riadok vlny (prekreslenie len pri zmene)
  let waveSig = '';

  function chipsFor(plan, map, wave) {
    const box = el('div', 'wave-chips');
    const sum = summarizePlan(plan);
    const multi = map.gates.length > 1;
    sum.forEach((list, gi) => {
      if (!list.length) return;
      if (multi) box.append(el('span', 'entry-tag', T.gateLetter(gi)));
      for (const item of list) {
        const chip = el('span', 'chip' + (item.boss ? ' boss' : ''));
        const cv = el('canvas');
        paintEnemyIcon(cv, item.type, 18, item.immune);
        chip.append(cv, el('span', null, item.boss ? T.bossWave : '×' + item.count));
        const label = T.enemies[item.type] + (item.immune ? ' (' + T.shieldedAgainst(item.immune) + ')' : '');
        chip.title = label;
        // na dotyku: ťuknutie na čip ukáže názov stroja
        chip.addEventListener('click', (ev) => {
          ev.stopPropagation();
          toast(label + (item.boss ? '' : ' ×' + item.count));
        });
        box.append(chip);
      }
    });
    // brána, ktorá sa v tejto vlne otvorí
    if (map.gates.some((g) => !gateOpenAt(g, wave - 1) && gateOpenAt(g, wave) && wave > 1)) {
      box.prepend(el('span', 'gate-warn', '⚠ ' + T.gateLetter(map.gates.findIndex((g) => g.open === wave))));
    }
    return box;
  }

  // Prvky sa stavajú len pri zmene vlny alebo fázy; odpočet a bonus sa menia v existujúcich prvkoch,
  // aby sa tlačidlo „Privolať“ nevymieňalo pod prstom.
  const wv = { b: null, span: null, btn: null, kind: '', text: '', sub: '', btnText: '', dis: null };

  function setWaveTexts(b, sub, btnText, disabled) {
    if (wv.text !== b) { wv.text = b; wv.b.textContent = b; }
    if (wv.sub !== sub) { wv.sub = sub; wv.span.textContent = sub; }
    if (wv.btn && wv.btnText !== btnText) { wv.btnText = btnText; wv.btn.textContent = btnText; }
    if (wv.btn && wv.dis !== disabled) {
      wv.dis = disabled;
      wv.btn.disabled = disabled;
      wv.btn.classList.toggle('primary', !disabled);
    }
  }

  function renderWaveBar(state) {
    const level = levelOf(state);
    const n = level.waves;
    const counting = state.phase === 'run' && state.countdown > 0;
    const last = state.wave >= n;
    const kind = state.phase === 'ready' ? 'ready' : state.phase !== 'run' ? 'none' : last ? 'last' : 'run';
    const map = state._m;
    if (app.view.aim) {
      const asig = 'aim:' + app.view.aim;
      if (asig !== waveSig) {
        waveSig = asig;
        wavebar.textContent = '';
        const status = el('div', 'wave-status grow');
        status.append(el('b', null, T.strikes[app.view.aim].name), el('span', 'wrap', T.aimHint));
        wavebar.append(status, button(T.cancel, '', () => app.cancel()));
      }
      return;
    }
    const sig = kind + ':' + state.wave;
    if (sig !== waveSig) {
      waveSig = sig;
      wavebar.textContent = '';
      wv.kind = kind;
      wv.text = wv.sub = wv.btnText = '';
      wv.dis = null;
      wv.btn = null;
      if (kind === 'none') return;
      const status = el('div', 'wave-status');
      wv.b = el('b');
      wv.span = el('span');
      status.append(wv.b, wv.span);
      const plan = nextPlan(state);
      if (kind === 'ready') {
        wv.btn = button('', 'primary', () => app.callWave());
        wavebar.append(status, chipsFor(plan, map, 1), wv.btn);
      } else if (kind === 'last') {
        wavebar.append(status, el('div', 'wave-chips'));
      } else {
        if (map.gates.some((g) => g.open === state.wave + 1)) status.classList.add('warn');
        wv.btn = button('', '', () => app.callWave());
        wavebar.append(status, chipsFor(plan, map, state.wave + 1), wv.btn);
      }
    }
    if (kind === 'none') return;
    if (kind === 'ready') {
      setWaveTexts(T.firstWave(n), T.themes[nextPlan(state).theme], T.startWave, false);
    } else if (kind === 'last') {
      const alive = state.enemies.length + (state.schedule.length - state.schedIdx);
      setWaveTexts(T.lastWave, T.remaining(alive), '', true);
    } else {
      const next = state.wave + 1;
      const opens = map.gates.some((g) => g.open === next);
      const theme = T.themes[nextPlan(state).theme];
      const secs = counting ? Math.ceil(state.countdown - 1e-9) : 0;
      const b = counting ? T.nextIn(next, secs) : T.incoming(state.wave);
      const sub = opens ? T.gateWarn(next).replace('Pozor: ', '') : counting ? theme : T.nextLabel + ' ' + theme;
      const bonus = counting ? callEarlyBonus(state) : GAME.waveCountdown * GAME.callEarlyPerSecond;
      setWaveTexts(b, sub, T.callEarly(bonus), !counting);
    }
  }

  // ---------------------------------------------------------------- spodný panel na ploche
  let actionSig = '';

  function renderActionPanel(state) {
    const v = app.view;
    let sig = 'none';
    let kind = null;
    if (v.aim) {
      // mierenie: nápoveda je v riadku vlny, plocha mapy ostáva voľná
    } else if (v.buildType && v.preview) {
      // bez vybraného miesta sa panel neukazuje, aby nezakrýval stavebné miesta (karta veže svieti)
      kind = 'build';
      const p = v.preview;
      sig = `b:${v.buildType}:${p ? p.cx + ',' + p.cy + ':' + p.ok : '-'}:${state.credits >= towerCost(state, v.buildType)}`;
    } else if (v.selectedTower !== null) {
      const t = towerById(state, v.selectedTower);
      if (t) {
        kind = 'tower';
        const uc = upgradeCost(state, t);
        sig = `t:${t.id}:${t.level}:${t.targeting}:${uc !== null && state.credits >= uc}:${t.disabled > 0}`;
      }
    }
    if (sig === actionSig) return;
    actionSig = sig;
    actionPanel.textContent = '';
    if (!kind) {
      actionPanel.classList.add('hidden');
      return;
    }
    actionPanel.classList.remove('hidden');
    if (kind === 'build') renderBuild(state);
    else renderTower(state);
  }

  function renderBuild(state) {
    const v = app.view;
    const type = v.buildType;
    const cost = towerCost(state, type);
    const row = el('div', 'row');
    const cv = el('canvas');
    paintTowerIcon(cv, type, 34);
    const info = el('div', 'grow');
    info.append(el('div', 'wave-title', `${T.towers[type].name} · ${cost}`));
    const p = v.preview;
    let hint = state.credits < cost ? T.noCredits : p ? T.towers[type].desc : T.pickCell;
    if (p && p.platform && state.credits >= cost) hint = T.onPlatform;
    if (p && p.ore && state.credits >= cost) hint = T.onOre(GAME.oreIncome);
    info.append(el('div', 'muted', hint));
    row.append(cv, info);
    actionPanel.append(row);
    const btns = el('div', 'row end');
    btns.style.marginTop = '8px';
    const bBuild = button(T.build, 'primary', () => app.confirmBuild());
    bBuild.disabled = !(p && p.ok);
    btns.append(button(T.cancel, '', () => app.cancel()), bBuild);
    actionPanel.append(btns);
  }

  function renderTower(state) {
    const t = towerById(state, app.view.selectedTower);
    const def = TOWERS[t.type];
    const s = t._s;
    const row = el('div', 'row');
    const cv = el('canvas');
    paintTowerIcon(cv, t.type, 34);
    const info = el('div', 'grow');
    info.append(el('div', 'wave-title', `${T.towers[t.type].name} · ${T.level(t.level)}`));
    info.append(el('div', 'muted', t.disabled > 0 ? T.disabled : t._ore ? T.onOre(GAME.oreIncome) : T.towers[t.type].desc));
    row.append(cv, info, button('×', 'icon', () => app.cancel()));
    actionPanel.append(row);
    const stats = el('div', 'stats');
    const add = (k, val) => stats.append(el('span', 'k', k), el('span', null, val));
    if (t.type === 'amp') {
      add(T.statRate, `+${Math.round(s.rateBonus * 100)} %`);
      add(T.statRange, T.cells(fmt(s.range)));
    } else {
      add(T.statDamage, fmt(s.damage));
      add(T.statRange, T.cells(fmt(s.range)) + (s.minRange ? T.minRange(fmt(s.minRange)) : ''));
      add(T.statInterval, T.sec(fmt(s.interval)));
      if (def.status || def.transfer) add(T.statStrength, fmt(s.strength));
    }
    actionPanel.append(stats);
    if (t.type !== 'amp') {
      actionPanel.append(el('div', 'muted', T.targeting));
      const seg = el('div', 'seg');
      for (const m of TARGETING) {
        seg.append(button(T.targetModes[m], 'small' + (t.targeting === m ? ' on' : ''), () => app.setTargeting(t.id, m)));
      }
      actionPanel.append(seg);
    }
    const btns = el('div', 'row end');
    const uc = upgradeCost(state, t);
    const bUp = button(uc === null ? T.maxLevel : `${T.upgrade} · ${uc}`, 'primary', () => app.upgradeSelected());
    bUp.disabled = uc === null || state.credits < uc;
    btns.append(button(`${T.sell} · +${sellValue(t)}`, 'danger', () => app.sellSelected()), bUp);
    actionPanel.append(btns);
  }

  // ---------------------------------------------------------------- aktualizácia každú snímku
  const last = { int: null, cr: null, wave: null, speed: null, paused: null };

  function update(dt) {
    const state = app.state;
    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0) nextToast();
    }
    if (!state) return;
    const level = levelOf(state);
    if (last.int !== state.integrity) {
      last.int = state.integrity;
      vInt.textContent = String(Math.max(0, state.integrity));
      stInt.classList.toggle('low', state.integrity <= 3);
    }
    if (last.cr !== state.credits) {
      last.cr = state.credits;
      vCr.textContent = String(shownCredits(state.credits));
    }
    if (last.wave !== state.wave) {
      last.wave = state.wave;
      vWave.textContent = T.waveOf(Math.max(1, state.wave), level.waves);
    }
    if (last.speed !== app.speed) {
      last.speed = app.speed;
      bSpeed.textContent = '×' + app.speed;
    }
    const paused = app.paused;
    if (last.paused !== paused) {
      last.paused = paused;
      iPause.className = paused ? 'i-play' : 'i-pause';
      bPause.setAttribute('aria-label', paused ? T.resumePlay : T.pause);
      bPause.classList.toggle('on', paused);
    }
    pausedLabel.classList.toggle('hidden', !(paused && state.phase === 'run'));
    checkCardWidth(dt);
    for (const type of levelTypes) {
      const c = towerCards[type];
      const cost = towerCost(state, type);
      const sig = cost + ':' + (state.credits >= cost) + ':' + (app.view.buildType === type);
      if (sig !== c.last) {
        c.last = sig;
        c.cost.textContent = String(cost);
        c.el.classList.toggle('off', state.credits < cost);
        c.el.classList.toggle('sel', app.view.buildType === type);
      }
    }
    for (const kind in strikeBtns) {
      const b = strikeBtns[kind];
      const prog = strikeProgress(state, kind);
      const ready = strikeReady(state, kind);
      const sig = Math.round(prog * 50) + ':' + ready + ':' + (app.view.aim === kind);
      if (sig !== b.last) {
        b.last = sig;
        b.fill.style.width = Math.round(prog * 100) + '%';
        b.el.classList.toggle('ready', ready);
        b.el.classList.toggle('charging', !ready);
        b.el.classList.toggle('aim', app.view.aim === kind);
      }
    }
    renderActionPanel(state);
    renderWaveBar(state);
    const tip = app.currentTip;
    if (tip) {
      if (tipText.textContent !== T.tips[tip]) tipText.textContent = T.tips[tip];
      tipBox.classList.remove('hidden');
    } else tipBox.classList.add('hidden');
  }

  function invalidate() {
    actionSig = '';
    waveSig = '';
    for (const k of Object.keys(last)) last[k] = null;
    for (const type of levelTypes) towerCards[type].last = '';
    for (const k in strikeBtns) strikeBtns[k].last = '';
  }

  // ---------------------------------------------------------------- obrazovky
  const backdrop = createBackdrop();
  function clearScreens() {
    screens.textContent = '';
  }
  // úvod a koniec: animované pozadie pod obrazovkou
  function withBackdrop(scr, tint) {
    backdrop.setTint(tint || '#4fe3ff');
    scr.prepend(backdrop.canvas);
    backdrop.start();
  }

  function stopBubble(node) {
    node.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  function showLevels() {
    clearScreens();
    root.classList.add('hidden');
    const scr = el('div', 'screen intro');
    const box = el('div', 'screen-box levels-box');
    const logo = el('h1', 'logo');
    const words = T.title.split(' ');
    logo.append(el('span', 'logo-a', words[0]), el('span', 'logo-b', words.slice(1).join(' ')));
    box.append(logo, el('p', 'logo-sub', T.subtitle));
    const saved = app.savedInfo();
    if (saved) {
      const lv = levelById(saved.level);
      const cont = el('div', 'continue-box');
      cont.append(el('div', 'muted', T.continueLine(lv.id, T.levels[lv.id].name, saved.wave, lv.waves, saved.mode === 'hard')));
      cont.append(button(T.continueGame, 'primary', () => app.continueSaved()));
      box.append(cont);
    }
    const head = el('div', 'levels-head');
    head.append(el('h2', null, T.levelSelect), el('span', 'stars-total', T.starsTotal(totalStars(app.profile), maxStars())));
    box.append(head);
    const grid = el('div', 'level-grid');
    for (const lv of LEVELS) {
      const open = isUnlocked(app.profile, lv.id);
      const tile = el('button', 'ltile' + (open ? '' : ' locked'));
      tile.type = 'button';
      tile.style.animationDelay = (LEVELS.indexOf(lv) * 0.04).toFixed(2) + 's';
      // malá mapa levelu
      const mapBox = el('span', 'lmap');
      const mcv = el('canvas');
      paintMapPreview(mcv, lv, 6);
      mapBox.append(mcv);
      if (!open) mapBox.append(el('span', 'lock'));
      const txt = el('span', 'ltext');
      txt.append(el('span', 'lnum', T.levelN(lv.id)), el('span', 'lname', T.levels[lv.id].name));
      const st = el('span', 'lstars');
      if (open) {
        const ns = levelStars(app.profile, lv.id, 'normal');
        for (let i = 0; i < 3; i++) st.append(el('span', i < ns ? 'on' : 'off', '★'));
        const hs = levelStars(app.profile, lv.id, 'hard');
        if (hs > 0) st.append(el('span', 'hard', starsText(hs)));
      } else st.textContent = T.locked;
      txt.append(st);
      tile.append(mapBox, txt);
      if (open) {
        tile.addEventListener('click', (ev) => {
          ev.stopPropagation();
          openLevelCard(lv.id);
        });
      } else tile.disabled = true;
      grid.append(tile);
    }
    box.append(grid);
    box.append(button(T.help, '', () => openHelp()));
    scr.append(box);
    stopBubble(scr);
    screens.append(scr);
    withBackdrop(scr);
  }

  function iconRow(level) {
    const row = el('div', 'icon-row');
    for (const type of TOWER_ORDER) {
      if (!level.towers.includes(type)) continue;
      const ic = el('span', 'ic');
      const cv = el('canvas');
      paintTowerIcon(cv, type, 24);
      ic.title = T.towers[type].name;
      ic.append(cv);
      row.append(ic);
    }
    return row;
  }

  function openLevelCard(id) {
    const level = levelById(id);
    const m = modal(`${T.levelN(id)} – ${T.levels[id].name}`, false);
    const body = el('div', 'modal-body');
    const top = el('div', 'lcard-top');
    const cv = el('canvas');
    paintMapPreview(cv, level, 13);
    const info = el('div', 'lcard-info');
    // názvy aj pod ikonami (na dotyku nie je prejdenie myšou)
    const tNames = TOWER_ORDER.filter((t) => level.towers.includes(t)).map((t) => T.towers[t].name).join(', ');
    info.append(el('div', 'muted', T.towersAvail), iconRow(level), el('div', 'icon-names', tNames));
    info.append(el('div', 'muted', T.strikesAvail));
    const sr = el('div', 'icon-row');
    for (const k of STRIKE_ORDER) {
      if (!level.strikes.includes(k)) continue;
      const ic = el('span', 'ic strike-ic ' + k);
      ic.title = T.strikes[k].name;
      ic.append(el('span', 'orb'));
      sr.append(ic);
    }
    const sNames = STRIKE_ORDER.filter((k) => level.strikes.includes(k)).map((k) => T.strikes[k].name).join(', ');
    info.append(sr, el('div', 'icon-names', sNames), el('div', 'muted', T.wavesCount(level.waves)));
    top.append(cv, info);
    body.append(top);
    const news = el('p', 'news');
    news.append(el('b', null, T.news + ' '), document.createTextNode(T.levels[id].news));
    body.append(news);
    // režim
    let mode = 'normal';
    const hardOk = isHardUnlocked(app.profile, id);
    const seg = el('div', 'seg modes');
    const modeNote = el('p', 'muted');
    const best = el('div', 'best-line');
    const bNormal = button(T.modes.normal, 'small on', () => setMode('normal'));
    const bHard = button(T.modes.hard, 'small', () => setMode('hard'));
    bHard.disabled = !hardOk;
    seg.append(bNormal, bHard);
    function setMode(md) {
      mode = md;
      bNormal.classList.toggle('on', md === 'normal');
      bHard.classList.toggle('on', md === 'hard');
      modeNote.textContent = md === 'hard' ? T.hardDesc(level) : hardOk ? T.normalDesc : T.hardLocked;
      const i = LEVELS.indexOf(level);
      const r = app.profile.results[md][i];
      best.textContent = '';
      best.append(el('span', 'muted', T.best + ': '));
      best.append(r.stars > 0 ? el('b', null, T.bestLine(r.stars, r.integrity)) : el('span', null, T.bestNone));
    }
    body.append(el('div', 'muted', T.mode), seg, modeNote, best);
    setMode('normal');
    m.card.append(body);
    m.card.append(button(T.play, 'primary', () => {
      m.close();
      app.play(id, mode);
    }));
  }

  function showGame() {
    backdrop.stop();
    clearScreens();
    root.classList.remove('hidden');
    invalidate();
  }

  function showEnd(state, res) {
    clearScreens();
    const won = state.phase === 'won';
    const level = levelOf(state);
    const scr = el('div', 'screen end ' + (won ? 'won' : 'lost'));
    const box = el('div', 'screen-box');
    box.append(el('h1', 'end-title ' + (won ? 'won' : 'lost'), won ? T.won : T.lost));
    const sub = `${T.levelN(level.id)} – ${T.levels[level.id].name}` + (state.mode === 'hard' ? ` (${T.hardShort})` : '');
    box.append(el('p', 'logo-sub', won ? sub : sub + ' · ' + T.lostSub(state.wave, level.waves)));
    if (won) {
      const st = el('div', 'end-stars');
      // hviezdičky postupne dopadnú
      for (let i = 0; i < 3; i++) {
        const sp = el('span', i < res.stars ? 'on' : 'off', '★');
        sp.style.animationDelay = (0.35 + i * 0.35).toFixed(2) + 's';
        st.append(sp);
      }
      box.append(st);
    }
    const st = el('div', 'end-stats');
    const add = (k, v) => st.append(el('span', null, k), el('b', null, String(v)));
    add(T.statIntegrity, `${Math.max(0, state.integrity)}/${GAME.integrity}`);
    add(T.statKills, state.stats.kills);
    add(T.statReactions, state.stats.reactions);
    add(T.statStrikes, state.stats.strikesUsed);
    const mins = Math.floor(state.time / 60);
    add(T.statTime, `${mins}:${String(Math.floor(state.time % 60)).padStart(2, '0')}`);
    box.append(st);
    if (res.best) box.append(el('div', 'record', T.newBest));
    if (res.unlockedNext) box.append(el('div', 'record', T.unlockedNext));
    if (res.unlockedHard) box.append(el('div', 'muted', T.unlockedHard));
    const idx = LEVELS.indexOf(level);
    const offerHard = won && state.mode === 'normal' && res.stars === 3 && levelStars(app.profile, level.id, 'hard') === 0;
    if (offerHard) {
      box.append(el('div', 'muted', T.tryHardHint));
      box.append(button(T.tryHard, '', () => app.play(level.id, 'hard')));
    }
    if (won && LEVELS[idx + 1]) box.append(button(T.nextLevel, 'primary', () => app.nextLevel()));
    else if (won) box.append(el('div', 'record', T.campaignDone));
    box.append(button(T.retry, won && LEVELS[idx + 1] ? '' : 'primary', () => app.restart()));
    box.append(button(T.toLevels, '', () => app.toLevels()));
    scr.append(box);
    stopBubble(scr);
    screens.append(scr);
    withBackdrop(scr, won ? '#7be84a' : '#ff4d6d');
  }

  function modal(titleText, wide) {
    const scr = el('div', 'screen modal');
    const box = el('div', 'screen-box' + (wide ? ' wide' : ''));
    const card = el('div', 'modal-card');
    const head = el('div', 'modal-head');
    head.append(el('h2', null, titleText));
    const close = () => {
      scr.remove();
      app.onModalClosed();
    };
    head.append(button('×', 'icon', close));
    card.append(head);
    box.append(card);
    scr.append(box);
    scr.addEventListener('click', (e) => {
      if (e.target === scr) close();
    });
    stopBubble(scr);
    screens.append(scr);
    app.onModalOpened(close);
    return { scr, card, close };
  }

  function confirmDialog(title, text, onYes) {
    const m = modal(title, false);
    m.card.append(el('p', null, text));
    const row = el('div', 'row end');
    row.append(button(T.no, '', () => m.close()), button(T.yes, 'primary', () => {
      m.close();
      onYes();
    }));
    m.card.append(row);
  }

  function openMenu() {
    const m = modal(T.menu, false);
    m.card.append(button(T.resume, 'primary', () => m.close()));
    m.card.append(button(T.centerMap, '', () => {
      m.close();
      app.centerCamera();
    }));
    m.card.append(button(T.help, '', () => {
      m.close();
      openHelp();
    }));
    m.card.append(button(T.restartLevel, '', () => {
      m.close();
      confirmDialog(T.restartLevel, T.confirmRestart, () => app.restart());
    }));
    m.card.append(button(T.toLevels, '', () => {
      m.close();
      app.toLevels();
    }));
    m.card.append(el('p', 'muted', T.saveNote));
  }

  function openHelp() {
    const m = modal(T.help, true);
    const body = el('div', 'modal-body');
    // veže
    body.append(el('h3', null, T.helpTowers));
    const tt = el('table', 'help');
    const hr = el('tr');
    for (const h of [T.colTower, T.colEnergy, T.colCost, T.colRange, T.colDamage, T.colInterval]) hr.append(el('th', null, h));
    tt.append(hr);
    for (const type of TOWER_ORDER) {
      const d = TOWERS[type];
      const tr = el('tr');
      const name = el('td');
      const dot = el('span', 'energy-dot');
      dot.style.background = d.energy ? ENERGY_COLORS[d.energy] : ENERGY_COLORS.none;
      const ic = el('canvas', 'help-ico');
      paintTowerIcon(ic, type, 28);
      name.append(ic, dot, document.createTextNode(T.towers[type].name));
      name.append(el('div', 'muted', T.towers[type].desc));
      tr.append(name);
      tr.append(el('td', null, d.energy ? T.energies[d.energy] : '–'));
      tr.append(el('td', 'num', String(d.cost)));
      tr.append(el('td', 'num', fmt(d.range) + (d.minRange ? T.minRange(fmt(d.minRange)) : '')));
      tr.append(el('td', 'num', d.damage ? String(d.damage) : '–'));
      tr.append(el('td', 'num', d.interval ? T.sec(fmt(d.interval)) : '–'));
      tt.append(tr);
    }
    tt.classList.add('help-wide');
    body.append(tt);
    // úzka obrazovka: karty namiesto širokej tabuľky
    const list = el('div', 'help-narrow tower-list');
    for (const type of TOWER_ORDER) {
      const d = TOWERS[type];
      const card = el('div', 'tower-help');
      const head = el('div', 'th-head');
      const dot = el('span', 'energy-dot');
      dot.style.background = d.energy ? ENERGY_COLORS[d.energy] : ENERGY_COLORS.none;
      const ic = el('canvas', 'help-ico');
      paintTowerIcon(ic, type, 28);
      head.append(ic, dot, el('b', null, T.towers[type].name), el('span', 'muted', ' · ' + (d.energy ? T.energies[d.energy] : '–')));
      card.append(head, el('div', 'th-desc', T.towers[type].desc));
      const stats = el('div', 'th-stats');
      const add = (k, v) => {
        const it = el('span', 'th-stat');
        it.append(el('span', 'muted', k + ' '), el('b', null, v));
        stats.append(it);
      };
      add(T.colCost, String(d.cost));
      add(T.colRange, fmt(d.range) + (d.minRange ? T.minRange(fmt(d.minRange)) : ''));
      add(T.colDamage, d.damage ? String(d.damage) : '–');
      add(T.colInterval, d.interval ? T.sec(fmt(d.interval)) : '–');
      card.append(stats);
      list.append(card);
    }
    body.append(list);
    const lv = TOWER_LEVELS;
    body.append(el('p', 'muted', T.levelsHelp(lv[1], lv[2], fmt)));
    // zásahy
    body.append(el('h3', null, T.helpStrikes));
    for (const k of STRIKE_ORDER) {
      const p = el('p');
      const dot = el('span', 'energy-dot');
      dot.style.background = ENERGY_COLORS[STRIKES[k].status];
      p.append(dot, el('b', null, T.strikes[k].name + ': '), document.createTextNode(T.strikes[k].desc));
      body.append(p);
    }
    if (app.state) body.append(el('p', 'muted', T.strikeDamage(strikeDamage(app.state), strikeStrength(app.state))));
    for (const line of T.helpStrikesText) body.append(el('p', null, line));
    for (const line of T.helpWavesText) body.append(el('p', null, line));
    // stavy
    body.append(el('h3', null, T.helpStatuses));
    for (const k of STATUS_ORDER) {
      const p = el('p');
      const dot = el('span', 'energy-dot');
      dot.style.background = ENERGY_COLORS[k];
      p.append(dot, el('b', null, T.statuses[k].name + ': '), document.createTextNode(T.statuses[k].desc));
      body.append(p);
    }
    // reakcie (neobjavené zakryté)
    body.append(el('h3', null, T.helpReactions));
    const rt = el('table', 'help');
    const rh = el('tr');
    for (const h of [T.colReaction, T.colPair, T.colEffect]) rh.append(el('th', null, h));
    rt.append(rh);
    for (const id of REACTION_ORDER) {
      const known = app.profile.discovered.includes(id);
      const tr = el('tr');
      if (known) {
        const [a, b] = REACTIONS[id].pair;
        tr.append(el('td', null, T.reactions[id].name));
        tr.append(el('td', null, `${T.energies[a]} + ${T.energies[b]}`));
        tr.append(el('td', null, T.reactions[id].desc));
      } else {
        tr.append(el('td', 'hidden-r', T.unknownReaction));
        tr.append(el('td', 'hidden-r', T.unknownPair));
        tr.append(el('td', 'hidden-r', T.unknownReaction));
      }
      rt.append(tr);
    }
    body.append(rt);
    // stroje a obrana
    body.append(el('h3', null, T.helpEnemies));
    for (const line of T.helpDefenseText) body.append(el('p', null, line));
    for (const type of ENEMY_ORDER.concat(BOSS_ORDER)) {
      const p = el('p');
      p.append(el('b', null, T.enemies[type] + ': '), document.createTextNode(T.enemyDesc[type]));
      body.append(p);
    }
    body.append(el('p', 'muted', T.bossNote));
    // mapa
    body.append(el('h3', null, T.helpMap));
    for (const [ch, text] of T.mapLegend) {
      const p = el('p');
      p.append(el('b', null, ch + '  '), document.createTextNode(text));
      body.append(p);
    }
    body.append(el('h3', null, T.helpControls));
    for (const line of T.helpControlsText) body.append(el('p', null, line));
    m.card.append(body);
  }

  return {
    update, invalidate, toast, setupLevel, showLevels, openLevelCard, showGame, showEnd, openHelp, openMenu,
    confirm: confirmDialog,
    // Koľko pixelov plátna zhora a zdola zakrývajú otvorené panely (rada, karta veže, stavba…)
    occlusion() {
      const st = document.getElementById('stage').getBoundingClientRect();
      let bottom = st.bottom;
      if (!actionPanel.classList.contains('hidden')) bottom = Math.min(bottom, actionPanel.getBoundingClientRect().top);
      let top = st.top;
      if (!tipBox.classList.contains('hidden')) top = Math.max(top, tipBox.getBoundingClientRect().bottom);
      return { top: Math.max(0, top - st.top), bottom: Math.max(0, st.bottom - bottom) };
    },
    repaintIcons() {
      for (const type of levelTypes) paintTowerIcon(towerCards[type].cv, type, CARD_ICON);
      actionSig = '';
      waveSig = '';
    },
    resetPanels() {
      actionSig = '';
      waveSig = '';
    },
  };
}
