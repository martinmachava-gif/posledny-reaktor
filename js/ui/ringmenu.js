// Kruhová ponuka priamo pri mieste na mape (kapitola 9, verzia 3): veže pri voľnom stavebnom mieste,
// Vylepšiť / Cieľ / Predať pri postavenej veži a ✓ pri opakovanej stavbe na dotyku. Tlačidlá sú HTML nad plátnom,
// poloha sa každú snímku prepočíta z kamery (ponuka sa drží mapy pri posune a priblížení).
//
// Myš: prejdenie nad tlačidlo = náhľad (dosah, štítok), kliknutie = hneď vykoná.
// Dotyk: prvé ťuknutie na vežu ju vyberie (ikona → ✓), druhé ťuknutie na to isté tlačidlo postaví.
// Predať/Vrátiť sa vždy potvrdzuje druhým ťuknutím (kliknutím) na to isté tlačidlo.

import { T } from '../data/texts.js';
import { TOWERS, TOWER_ORDER, TARGETING } from '../data/towers.js';
import { GAME } from '../data/config.js';
import {
  towerCost, upgradeCost, sellValue, refundLeft, towerRange, computeTowerStats,
} from '../sim/modifiers.js';
import { towerById, levelOf } from '../sim/game.js';
import { paintTowerIcon } from '../render/icons.js';
import { towerColor } from '../render/art.js';
import { worldToScreen } from '../render/camera.js';
import { ringLayout, placeLabel } from './ring.js';

export const RING_BTN = 46; // priemer tlačidla (px) – dotykový cieľ aspoň 44 px
const RING_GAP = 6;
const EDGE = 4; // okraj plochy, do ktorej sa ponuka musí zmestiť
const ICON = 28;

const fmt = (v) => String(Math.round(v * 100) / 100).replace('.', ',');

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}

export function createRingMenu(app, stage, cam) {
  const layer = el('div', 'ring hidden');
  layer.id = 'ring';
  stage.append(layer);
  const label = el('div', 'rlabel');
  const l1 = el('div', 'l1');
  const l2 = el('div', 'l2');
  const l3 = el('div', 'l3');
  label.append(l1, l2, l3);

  let identity = '';
  let btns = []; // { key, el, parts..., last }
  let lastType = 'mouse';
  let labelText = '';
  let labelSize = { w: 0, h: 0 };
  let posSig = '';
  let labelSig = '';
  let lay = null;
  const tmp = [0, 0];

  layer.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    app.cancel();
  });
  // ponuka nesmie posúvať mapu ani spúšťať ťuknutie na plátno
  layer.addEventListener('pointerdown', (e) => e.stopPropagation());

  // Čo ponuka práve ukazuje: { kind, cx, cy, keys, menu } alebo null
  function current() {
    const s = app.state;
    const v = app.view;
    if (!s || app.screen !== 'game' || app.modalClose) return null;
    if (v.menu && v.menu.kind === 'build') {
      const keys = TOWER_ORDER.filter((t) => levelOf(s).towers.includes(t));
      return { kind: 'build', cx: v.menu.cx, cy: v.menu.cy, keys, id: `b:${v.menu.cx},${v.menu.cy}:${keys.join(',')}` };
    }
    if (v.menu && v.menu.kind === 'tower') {
      const t = towerById(s, v.menu.id);
      if (!t) return null;
      const keys = t.type === 'amp' ? ['up', 'sell'] : ['up', 'target', 'sell'];
      return { kind: 'tower', cx: t.cx, cy: t.cy, keys, tower: t, id: `t:${t.id}` };
    }
    if (v.buildType && v.pending) {
      return { kind: 'confirm', cx: v.pending.cx, cy: v.pending.cy, keys: ['ok'], id: `c:${v.pending.cx},${v.pending.cy}:${v.buildType}` };
    }
    return null;
  }

  function makeButton(kind, key) {
    const b = el('button', 'rbtn');
    b.type = 'button';
    const o = { key, el: b, last: '', lastC: '' };
    if (kind === 'build') {
      b.classList.add('rtower');
      b.style.setProperty('--tc', towerColor(key));
      o.cv = el('canvas');
      paintTowerIcon(o.cv, key, ICON);
      o.check = el('span', 'rcheck', '✓');
      o.cost = el('span', 'rcost');
      b.append(o.cv, o.check, o.cost);
      b.setAttribute('aria-label', T.towers[key].name);
    } else if (key === 'up') {
      o.glyph = el('span', 'rglyph up', '▲');
      o.cost = el('span', 'rcost');
      b.append(o.glyph, o.cost, el('span', 'key', 'U'));
      b.setAttribute('aria-label', T.upgrade);
    } else if (key === 'target') {
      o.glyph = el('span', 'rglyph', '◎');
      o.cost = el('span', 'rtxt');
      b.append(o.glyph, o.cost, el('span', 'key', 'T'));
      b.setAttribute('aria-label', T.targeting);
    } else if (key === 'sell') {
      b.classList.add('rsell');
      o.glyph = el('span', 'rglyph');
      o.cost = el('span', 'rcost');
      b.append(o.glyph, o.cost, el('span', 'key', 'X'));
    } else {
      b.classList.add('rok');
      b.append(el('span', 'rglyph ok', '✓'));
      b.setAttribute('aria-label', T.build);
    }
    b.addEventListener('pointerdown', (e) => {
      lastType = e.pointerType || 'mouse';
      if (e.pointerType === 'mouse' && e.button === 2) {
        e.preventDefault();
        app.cancel();
      }
    });
    b.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse') app.ringHover(key);
    });
    b.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse') app.ringHover(null, key);
    });
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (b.blur) b.blur();
      // druh ukazovateľa z pointerdown (spoľahlivejší než z click); kliknutie klávesnicou = myš
      const type = (e.detail === 0 ? 'mouse' : lastType) || e.pointerType || 'mouse';
      app.ringAction(key, type === 'pen' ? 'touch' : type);
    });
    return o;
  }

  function rebuild(cur) {
    layer.textContent = '';
    btns = [];
    labelText = '';
    posSig = '';
    if (!cur) {
      layer.classList.add('hidden');
      return;
    }
    layer.classList.remove('hidden');
    for (const k of cur.keys) {
      const o = makeButton(cur.kind, k);
      btns.push(o);
      layer.append(o.el);
    }
    layer.append(label);
    // krátka animácia otvorenia
    layer.classList.remove('pop');
    void layer.offsetWidth;
    layer.classList.add('pop');
  }

  // ---------------------------------------------------------------- obsah tlačidiel a štítka

  function buildContent(cur) {
    const s = app.state;
    const m = app.view.menu;
    for (const o of btns) {
      const cost = towerCost(s, o.key);
      const off = s.credits < cost;
      const sel = m.sel === o.key;
      const sig = cost + ':' + off + ':' + sel + ':' + (m.hover === o.key);
      if (sig === o.last) continue;
      o.last = sig;
      o.cost.textContent = String(cost);
      o.el.classList.toggle('off', off);
      o.el.classList.toggle('sel', sel);
      o.el.classList.toggle('hov', m.hover === o.key);
    }
    const focus = m.hover || m.sel;
    const cell = s._m.buildCells.find((c) => c.cx === cur.cx && c.cy === cur.cy);
    const where = cell && cell.ore ? T.onOre(GAME.oreIncome) : cell && cell.platform ? T.onPlatform : '';
    if (!focus) return [T.ringPick, where, ''];
    const cost = towerCost(s, focus);
    const head = `${T.towers[focus].name} · ${cost}`;
    if (s.credits < cost) return [head, T.noCredits, ''];
    const range = T.statRange + ' ' + T.cells(fmt(towerRange(s, focus, !!(cell && cell.platform), 1)));
    if (m.sel === focus) return [head, range, T.tapAgainBuild];
    return [head, T.towers[focus].desc, where || range];
  }

  function towerContent(cur) {
    const s = app.state;
    const m = app.view.menu;
    const t = cur.tower;
    const uc = upgradeCost(s, t);
    const left = refundLeft(s, t);
    const refund = left > 0;
    const value = sellValue(t, s);
    for (const o of btns) {
      let sig;
      if (o.key === 'up') {
        sig = 'u' + uc + ':' + (uc !== null && s.credits < uc);
        if (sig !== o.lastC) {
          o.cost.textContent = uc === null ? T.maxShort : String(uc);
          o.el.classList.toggle('off', uc === null || s.credits < uc);
        }
      } else if (o.key === 'target') {
        sig = 't' + t.targeting;
        if (sig !== o.lastC) o.cost.textContent = T.targetShort[t.targeting];
      } else {
        sig = 's' + value + ':' + refund + ':' + (m.arm === 'sell');
        if (sig !== o.lastC) {
          o.cost.textContent = '+' + value;
          o.glyph.textContent = m.arm === 'sell' ? '✓' : refund ? '↶' : '¤';
          o.el.classList.toggle('arm', m.arm === 'sell');
          o.el.classList.toggle('refund', refund);
          o.el.setAttribute('aria-label', refund ? T.refund : T.sell);
        }
      }
      o.lastC = sig;
      sig += ':' + (m.hover === o.key);
      if (sig !== o.last) {
        o.last = sig;
        o.el.classList.toggle('hov', m.hover === o.key);
      }
    }
    const def = TOWERS[t.type];
    const st = t._s;
    const head = `${T.towers[t.type].name} · ${T.level(t.level)}`;
    let stats;
    if (t.type === 'amp') stats = `${T.statRate} +${Math.round(st.rateBonus * 100)} % · ${T.statRange} ${T.cells(fmt(st.range))}`;
    else {
      stats = `${T.statDamageShort} ${fmt(st.damage)} · ${T.statRange} ${T.cells(fmt(st.range))} · ${T.sec(fmt(st.interval))}`;
      if (def.status || def.transfer) stats += ` · ${T.statStrengthShort} ${fmt(st.strength)}`;
    }
    let hint = '';
    const focus = m.arm === 'sell' ? 'sell' : m.hover;
    if (focus === 'sell') {
      hint = m.arm === 'sell' ? (refund ? T.confirmRefund(value) : T.confirmSell(value)) : refund ? T.refundHint(value) : T.sellHint(value);
    } else if (focus === 'target') {
      const next = TARGETING[(TARGETING.indexOf(t.targeting) + 1) % TARGETING.length];
      hint = T.targetHint(T.targetModes[t.targeting], T.targetModes[next]);
    } else if (t.disabled > 0) hint = T.disabled;
    else if (uc !== null && (focus === 'up' || m.via !== 'mouse')) {
      // čo sa vylepšením zmení (na dotyku stále, myšou pri prejdení nad Vylepšiť)
      const cell = s._m.buildCells.find((c) => c.cx === t.cx && c.cy === t.cy);
      const nx = computeTowerStats(s, { type: t.type, level: t.level + 1 }, !!(cell && cell.platform), {});
      if (t.type === 'amp') hint = T.upgradeAmp(t.level + 1, Math.round(nx.rateBonus * 100));
      else hint = T.upgradeTo(t.level + 1, fmt(st.damage), fmt(nx.damage), fmt(st.range), fmt(nx.range));
      if (focus === 'up' && s.credits < uc) hint = T.noCredits;
    } else if (uc === null && focus === 'up') hint = T.maxLevel;
    else if (refund) hint = T.refundLeft(Math.ceil(left - 1e-9));
    else if (t._ore) hint = T.onOre(GAME.oreIncome);
    return [head, stats, hint];
  }

  function confirmContent() {
    const s = app.state;
    const type = app.view.buildType;
    const cost = towerCost(s, type);
    return [`${T.towers[type].name} · ${cost}`, s.credits < cost ? T.noCredits : T.tapAgainBuild, ''];
  }

  function setLabel(lines) {
    const text = lines.join('\n');
    if (text === labelText) return;
    labelText = text;
    l1.textContent = lines[0];
    l2.textContent = lines[1];
    l3.textContent = lines[2];
    l2.classList.toggle('hidden', !lines[1]);
    l3.classList.toggle('hidden', !lines[2]);
    labelSize = { w: label.offsetWidth, h: label.offsetHeight };
  }

  // ---------------------------------------------------------------- každú snímku

  function update() {
    const cur = current();
    const id = cur ? cur.id : '';
    if (id !== identity) {
      identity = id;
      rebuild(cur);
    }
    if (!cur) return;
    if (cur.kind === 'build') setLabel(buildContent(cur));
    else if (cur.kind === 'tower') setLabel(towerContent(cur));
    else setLabel(confirmContent());
    // poloha podľa kamery
    worldToScreen(cam, cur.cx + 0.5, cur.cy + 0.5, tmp);
    const sx = tmp[0];
    const sy = tmp[1];
    // tlačidlá sa prepočítajú len pri pohybe mapy (posun, priblíženie, zmena plochy) – nikdy kvôli štítku,
    // výberu, kreditom či vrátení, aby druhé ťuknutie trafilo to isté tlačidlo
    const sig = Math.round(sx * 2) + ',' + Math.round(sy * 2) + ',' + Math.round(cam.zoom * 4) + ',' + Math.round(cam.w) + 'x' + Math.round(cam.h);
    if (sig !== posSig) {
      posSig = sig;
      lay = ringLayout({
        cx: sx, cy: sy, cell: cam.zoom, n: btns.length, size: RING_BTN, gap: RING_GAP,
        area: { x0: EDGE, y0: EDGE, x1: cam.w - EDGE, y1: cam.h - EDGE }, label: null,
      });
      for (let i = 0; i < btns.length; i++) {
        const p = lay.items[i];
        btns[i].el.style.transform = `translate(${(p.x - RING_BTN / 2).toFixed(1)}px, ${(p.y - RING_BTN / 2).toFixed(1)}px)`;
      }
      labelSig = '';
    }
    // štítok si miesto hľadá sám okolo pevných tlačidiel
    const ls = labelSize.w + 'x' + labelSize.h;
    if (ls !== labelSig && labelSize.w > 0) {
      labelSig = ls;
      const p = placeLabel(lay, labelSize);
      label.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
    }
  }

  function repaintIcons() {
    identity = '';
  }

  return { update, repaintIcons, element: layer };
}
