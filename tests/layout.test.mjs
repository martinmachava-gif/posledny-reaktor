// Rozloženie bez prehliadača: mobil na výšku 375 × 812 (celá mapa medzi lištou a spodnými panelmi), šírky
// 320–430 px bez pretečenia, dotykové ciele 44 px, kamera pri paneloch, šírka textov.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createCamera, fitRectIn, ensureVisible, rectInArea, clampCamera, FIT_MAX_ZOOM, MIN_ZOOM,
} from '../js/render/camera.js';
import { visibleArea, focusRect, MAP_FIT_PAD, mapFitRect } from '../js/ui/focus.js';
import { createGame, applyAction, towerById } from '../js/sim/game.js';
import { mapBounds } from '../js/render/renderer.js';
import { MAP_W, MAP_H, buildMap } from '../js/sim/map.js';
import { planWave, summarizePlan } from '../js/sim/waves.js';
import { T } from '../js/data/texts.js';
import { TOWER_ORDER } from '../js/data/towers.js';
import { LEVELS } from '../js/data/levels.js';
import { GAME } from '../js/data/config.js';

const CSS = readFileSync(new URL('../css/style.css', import.meta.url), 'utf8');

// Prvý blok pravidiel pre presný selektor (mimo @media) a číslo vlastnosti v px
function cssPx(selector, prop) {
  const re = new RegExp('(^|\\n)' + selector.replace(/[.#]/g, (c) => '\\' + c) + '\\s*\\{([^}]*)\\}');
  const m = re.exec(CSS);
  assert.ok(m, `CSS ${selector}`);
  const v = new RegExp('(^|[\\s;])' + prop + ':\\s*([^;]+);').exec(m[2]);
  assert.ok(v, `CSS ${selector} ${prop}`);
  const val = v[2].trim();
  if (val === 'var(--touch)') return 44;
  return parseFloat(val);
}

function cam(w, h) {
  const c = createCamera();
  c.w = w;
  c.h = h;
  return c;
}
function apply(c, t) {
  c.x = t.x;
  c.y = t.y;
  c.zoom = t.zoom;
}

// Výška lišty a doku na mobile podľa CSS (bezpečné okraje zadané zvlášť).
// Dok: riadok vlny (stav + tlačidlo, pod nimi zloženie vlny), riadok zásahov, riadok všetkých veží.
const CHIP_LINE = 24;
function mobileChrome(chipLines = 1) {
  const top = Math.max(cssPx('.stat', 'height'), cssPx('.btn', 'min-height')) + 4 + 4 + 1;
  const wave = 4 + 44 + chipLines * CHIP_LINE + (chipLines - 1) * 4 + 4 + 4 + 1;
  const strikes = cssPx('.strike', 'min-height');
  // kompaktná karta veže: padding 3 + 3, ikona 24, krátky názov (11 px × 1,15), cena (12 px × 1,1), okraj
  const card = Math.max(cssPx('.tcard', 'min-height'), 6 + 24 + 2 + 11 * 1.15 + 12 * 1.1 + 2);
  const controls = 6 + strikes + 6 + card + 6;
  return { top, bottom: wave + controls };
}

// Približná šírka textu: priemerná šírka znaku bezpätkového písma ~0,6 em (s rezervou)
const textWidth = (str, px) => str.length * px * 0.6;

// Šírka čipov zloženia vlny (ikona 18, text, padding, okraj) a značiek brán
// (do 350 px podľa CSS menšie: ikona 14, písmo 11, značka brány 18)
function chipItems(plan, multi, narrow = false) {
  const icon = narrow ? 14 : 18;
  const font = narrow ? 11 : 12;
  const items = [];
  summarizePlan(plan).forEach((list, gi) => {
    if (!list.length) return;
    if (multi) items.push(narrow ? 18 : 22);
    for (const it of list) items.push(icon + 1 + textWidth(it.boss ? T.bossWave : '×' + it.count, font) + 5 + 2);
  });
  return items;
}
function lines(items, width, gap = 4) {
  let n = 1;
  let x = 0;
  for (const w of items) {
    if (x > 0 && x + gap + w > width) { n++; x = w; } else x += (x > 0 ? gap : 0) + w;
  }
  return n;
}

test('dotykové ciele: tlačidlá, zásahy a karty veží majú najmenej 44 px', () => {
  assert.equal(cssPx('.btn', 'min-height'), 44);
  assert.equal(cssPx('.btn', 'min-width'), 44);
  assert.ok(cssPx('.tcard', 'min-height') >= 44);
  assert.ok(cssPx('.strike', 'min-height') >= 44);
  assert.ok(cssPx('#wavebar', 'min-height') >= 44 + 8);
  // 7 kariet vedľa seba: šírka karty pri 375 px a viac aspoň 44 px (pri 320 px vychádza ~40 px – viď správu)
  const card = (W) => (W - 2 * 6 - 6 * cssPx('#towerbar', 'gap')) / 7;
  assert.ok(card(375) >= 44, `karta ${card(375).toFixed(1)} px`);
  assert.ok(card(320) >= 40);
});

test('zloženie vlny sa zalomí (nič sa neoreže) najviac na 3 riadky pri 320–430 px, aj v leveli 10', () => {
  let worst = 0;
  for (const W of [320, 375, 430]) {
    for (const L of LEVELS) {
      const multi = buildMap(L).gates.length > 1;
      for (let w = 1; w <= L.waves; w++) {
        const items = chipItems(planWave(L, w), multi, W <= 350);
        const n = lines(items, W - 2 * 6);
        worst = Math.max(worst, n);
        assert.ok(n <= 3, `${W} px, level ${L.id}, vlna ${w}: ${n} riadky`);
      }
    }
  }
  assert.ok(worst >= 1);
});

test('mobil: celá mapa 9 × 13 je vidno medzi lištou a dokom (375×812, 375×667, 320×568)', () => {
  for (const chipLines of [1, 2, 3]) {
    const ch = mobileChrome(chipLines);
    for (const [W, H, sat, sab, minCell] of [
      [375, 812, 0, 0, 34], [375, 812, 47, 34, 30], [375, 667, 0, 0, 24], [430, 932, 59, 34, 36], [320, 568, 0, 0, 17],
    ]) {
      const stageH = H - ch.top - ch.bottom - sat - sab;
      const c = cam(W, stageH);
      const area = visibleArea(W, stageH, null);
      const b = mapFitRect(mapBounds(), area);
      apply(c, fitRectIn(c, b.minX, b.minY, b.maxX, b.maxY, area, MAP_FIT_PAD));
      assert.ok(rectInArea(c, 0, 0, MAP_W, MAP_H, area, 0), `${W}×${H}: celá mapa`);
      assert.ok(c.zoom >= minCell, `${W}×${H} (${chipLines} r. čipov): bunka ${c.zoom.toFixed(1)} px`);
    }
  }
});

test('šírka 320–430 px: horná lišta a prvý riadok vlny sa zmestia bez pretečenia', () => {
  for (const W of [320, 360, 375, 390, 430]) {
    // podľa CSS: do 420 px bez popisov a s ikonou 9 px, do 380 px písmo 13 px, do 350 px bez ikon
    const statPad = W <= 380 ? 3 : 4;
    const statFont = W <= 380 ? 13 : 14;
    const ico = W <= 350 ? 0 : 9 + 2;
    const stats = [String(GAME.integrity), '9999', `${15}/${15}`]
      .reduce((a, v) => a + textWidth(v, statFont) + 2 * statPad + 2 + ico, 0);
    const top = 2 * 4 + stats + 4 * 44 + 7 * 3; // 3 údaje, medzera, 4 tlačidlá = 7 medzier
    assert.ok(top <= W, `${W}: horná lišta ${top.toFixed(0)} px`);
    const status = Math.max(72, textWidth(T.nextIn(15, 12), 14));
    const btn = Math.max(textWidth(T.callEarly(24), 15), textWidth(T.startWave, 15)) + 24 + 2;
    const row = 2 * 6 + status + 6 + btn;
    assert.ok(row <= W, `${W}: riadok vlny ${row.toFixed(0)} px`);
    // zásahy: dve tlačidlá vedľa seba s celým názvom
    const strike = (W - 12 - 6) / 2;
    for (const k of ['thermo', 'cryo']) assert.ok(20 + 8 + textWidth(T.strikes[k].name, 13) + 16 <= strike, `${W}: ${k}`);
    // krátke názvy veží sa zmestia do karty
    const card = (W - 12 - 6 * 4) / 7 - 2;
    const font = W <= 350 ? 9 : 11;
    for (const t of TOWER_ORDER) assert.ok(textWidth(T.towers[t].short, font) <= card + 2, `${W}: ${T.towers[t].short}`);
  }
});

test('viditeľná plocha = plátno bez panelov; pri malom zvyšku celé plátno', () => {
  assert.deepEqual(visibleArea(375, 600, { top: 50, bottom: 250 }), { x0: 0, y0: 50, x1: 375, y1: 350 });
  assert.deepEqual(visibleArea(375, 600, { top: 0, bottom: 590 }), { x0: 0, y0: 0, x1: 375, y1: 600 });
  assert.deepEqual(visibleArea(375, 600, null), { x0: 0, y0: 0, x1: 375, y1: 600 });
});

test('úvodný pohľad: mapa celá a čo najväčšia; na počítači okraj aspoň pol bunky', () => {
  for (const [w, h] of [[375, 560], [1084 - 232, 740], [1440 - 232, 820], [320, 400]]) {
    const c = cam(w, h);
    const area = visibleArea(w, h, null);
    const b = mapFitRect(mapBounds(), area);
    apply(c, fitRectIn(c, b.minX, b.minY, b.maxX, b.maxY, area, MAP_FIT_PAD));
    assert.ok(c.zoom <= FIT_MAX_ZOOM && c.zoom >= MIN_ZOOM);
    assert.ok(rectInArea(c, 0, 0, MAP_W, MAP_H, area, 0));
    if (w > h) {
      // okraj pol bunky okolo mapy (žiara reaktora a brán sa neoreže)
      assert.ok(rectInArea(c, -0.5, -0.5, MAP_W + 0.5, MAP_H + 0.5, area, 0), `${w}×${h}: okraj`);
    }
    const fillW = (MAP_W * c.zoom) / w;
    const fillH = (MAP_H * c.zoom) / h;
    assert.ok(Math.max(fillW, fillH) > 0.85 || c.zoom === FIT_MAX_ZOOM, `${w}×${h}: zoom ${c.zoom.toFixed(1)}`);
  }
});

test('kamera sa nehýbe, keď je vybrané vidno; inak ho posunie nad panel', () => {
  const c = cam(375, 600);
  c.x = 0;
  c.y = 0;
  c.zoom = 40;
  const area = visibleArea(375, 600, { top: 0, bottom: 300 });
  assert.equal(ensureVisible(c, -0.5, -3, 0.5, -2, area), null);
  const t = ensureVisible(c, -1, 4, 1, 6, area);
  assert.ok(t);
  apply(c, t);
  assert.ok(rectInArea(c, -1, 4, 1, 6, area, 0));
  const c2 = cam(375, 600);
  c2.zoom = 60;
  const t2 = ensureVisible(c2, -5, -5, 5, 5, area);
  apply(c2, t2);
  assert.ok(c2.zoom < 60);
  assert.ok(rectInArea(c2, -5, -5, 5, 5, area, 0));
});

test('veža pri dolnom okraji mapy sa dostane nad otvorenú kartu veže (všetky levely)', () => {
  for (const L of LEVELS) {
    const s = createGame(L.id);
    s.credits = 10000;
    const b = mapBounds();
    const { cx, cy } = s._m.buildCells.reduce((a, c) => (c.cy > a.cy ? c : a));
    const type = L.towers.includes('rocket') ? 'rocket' : 'gun';
    const id = applyAction(s, { type: 'build', tower: type, cx, cy }).id;
    const f = focusRect(s, { buildType: null, preview: null, selectedTower: id, aim: null });
    assert.ok(f && f.minX < cx && f.maxY > cy + 1);
    const c = cam(375, 560);
    c.bounds = { minX: b.minX - 3, minY: b.minY - 3, maxX: b.maxX + 3, maxY: b.maxY + 3 };
    apply(c, fitRectIn(c, b.minX, b.minY, b.maxX, b.maxY, visibleArea(375, 560, null), MAP_FIT_PAD));
    const area = visibleArea(375, 560, { top: 0, bottom: 250 });
    const t = ensureVisible(c, f.minX, f.minY, f.maxX, f.maxY, area, 10);
    if (t) apply(c, t);
    clampCamera(c);
    assert.ok(rectInArea(c, cx, cy, cx + 1, cy + 1, area, 0), `level ${L.id}: veža nie je pod kartou`);
    assert.equal(towerById(s, id).type, type);
  }
});

