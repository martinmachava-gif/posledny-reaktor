// Ikony veží a strojov pre rozhranie – kreslia sa tými istými funkciami ako na mape (art.js).

import { ENEMIES } from '../data/enemies.js';
import { ENERGY_COLORS } from '../data/towers.js';
import {
  drawTowerBase, drawTowerHead, drawEnemyBody, drawTankPlates, enemyRadius, rocketNoses, rocketRows, ROTATES,
  ENEMY_COLOR, BOSS_COLOR, AMP_COLOR, towerColor,
} from './art.js';
import { roundRect, poly, softShadow } from './gfx.js';

export { roundRect, poly, ENEMY_COLOR, BOSS_COLOR, AMP_COLOR, towerColor };

const ICON_DPR_MAX = 3;

// Veža vektorovo so stredom (x, y), s = veľkosť bunky (náhľad stavby, ikony)
export function drawTower(ctx, type, x, y, s, angle, level, disabled) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  softShadow(ctx, 0.06, 0.08, 0.46, 0.42, 0.45);
  drawTowerBase(ctx, type, level);
  if (ROTATES[type]) ctx.rotate(angle);
  drawTowerHead(ctx, type, level);
  if (type === 'rocket') rocketNoses(ctx, level, rocketRows(level));
  ctx.restore();
  if (disabled) {
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = '#0a1020';
    ctx.beginPath();
    ctx.arc(x, y, s * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

// Stroj vektorovo so stredom (x, y), s = veľkosť bunky, angle = smer pohybu
export function drawEnemy(ctx, type, x, y, s, angle, tint) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.rotate(angle);
  drawEnemyBody(ctx, type, tint);
  if (type === 'tank') drawTankPlates(ctx, enemyRadius('tank'));
  ctx.restore();
}

function prep(canvas, sizeCss) {
  const dpr = Math.min(ICON_DPR_MAX, globalThis.devicePixelRatio || 1);
  canvas.width = Math.round(sizeCss * dpr);
  canvas.height = Math.round(sizeCss * dpr);
  canvas.style.width = sizeCss + 'px';
  canvas.style.height = sizeCss + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, sizeCss, sizeCss);
  return ctx;
}

// Ikona veže do malého plátna (UI) – rovnaký tvar ako veža v hre
export function paintTowerIcon(canvas, type, sizeCss, level = 1) {
  const ctx = prep(canvas, sizeCss);
  drawTower(ctx, type, sizeCss / 2, sizeCss / 2, sizeCss * 1.12, -Math.PI / 4, level, false);
}

export function paintEnemyIcon(canvas, type, sizeCss, immune) {
  const ctx = prep(canvas, sizeCss);
  const d = ENEMIES[type];
  const r = enemyRadius(type);
  const s = (sizeCss * (d.boss ? 0.36 : 0.4)) / Math.max(0.15, r);
  const tint = type === 'core' ? null : null;
  drawEnemy(ctx, type, sizeCss / 2, sizeCss / 2, s, -Math.PI / 2, tint);
  if (immune) {
    ctx.strokeStyle = ENERGY_COLORS[immune];
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sizeCss / 2, sizeCss / 2, sizeCss * 0.46, 0, Math.PI * 2);
    ctx.stroke();
  }
}
