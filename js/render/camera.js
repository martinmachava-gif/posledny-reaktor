// Kamera: stred (x, y) vo svetových bunkách a priblíženie (CSS pixely na bunku).

export const MIN_ZOOM = 14;
export const MAX_ZOOM = 110;

export function createCamera() {
  return {
    x: 0, y: 0, zoom: 40,
    w: 1, h: 1, // veľkosť plátna v CSS pixeloch
    anim: null,
    bounds: null, // {minX, minY, maxX, maxY}
  };
}

export function worldToScreen(cam, wx, wy, out) {
  out[0] = (wx - cam.x) * cam.zoom + cam.w / 2;
  out[1] = (wy - cam.y) * cam.zoom + cam.h / 2;
  return out;
}

export function screenToWorld(cam, sx, sy, out) {
  out[0] = (sx - cam.w / 2) / cam.zoom + cam.x;
  out[1] = (sy - cam.h / 2) / cam.zoom + cam.y;
  return out;
}

export function clampCamera(cam) {
  cam.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, cam.zoom));
  const b = cam.bounds;
  if (!b) return;
  // okraj podľa veľkosti obrazovky: mapu sa dá posunúť aj pod panely
  const ex = cam.w / 2 / cam.zoom;
  const ey = cam.h / 2 / cam.zoom;
  cam.x = Math.max(b.minX - ex, Math.min(b.maxX + ex, cam.x));
  cam.y = Math.max(b.minY - ey, Math.min(b.maxY + ey, cam.y));
}

export function panBy(cam, dxPx, dyPx) {
  cam.anim = null;
  cam.x -= dxPx / cam.zoom;
  cam.y -= dyPx / cam.zoom;
  clampCamera(cam);
}

// Priblíženie okolo bodu obrazovky (sx, sy)
export function zoomAt(cam, factor, sx, sy) {
  cam.anim = null;
  const before = [0, 0];
  screenToWorld(cam, sx, sy, before);
  cam.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, cam.zoom * factor));
  const after = [0, 0];
  screenToWorld(cam, sx, sy, after);
  cam.x += before[0] - after[0];
  cam.y += before[1] - after[1];
  clampCamera(cam);
}

// Cieľ kamery tak, aby bol obdĺžnik celý viditeľný (s okrajom v pixeloch)
export function fitRect(cam, minX, minY, maxX, maxY, padPx = 40, maxZoom = 60) {
  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxY - minY);
  const zx = (cam.w - padPx * 2) / w;
  const zy = (cam.h - padPx * 2) / h;
  const zoom = Math.max(MIN_ZOOM, Math.min(maxZoom, zx, zy));
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, zoom };
}

export function animateTo(cam, target, duration = 0.5) {
  cam.anim = { fx: cam.x, fy: cam.y, fz: cam.zoom, tx: target.x, ty: target.y, tz: target.zoom, t: 0, d: duration };
}

export function updateCamera(cam, dt) {
  const a = cam.anim;
  if (!a) return;
  a.t += dt;
  const k = Math.min(1, a.t / a.d);
  const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
  cam.x = a.fx + (a.tx - a.fx) * e;
  cam.y = a.fy + (a.ty - a.fy) * e;
  cam.zoom = a.fz + (a.tz - a.fz) * e;
  if (k >= 1) cam.anim = null;
  clampCamera(cam);
}

// Je obdĺžnik (svetové súradnice) celý na obrazovke?
export function isRectVisible(cam, minX, minY, maxX, maxY, padPx = 10) {
  const hw = (cam.w / 2 - padPx) / cam.zoom;
  const hh = (cam.h / 2 - padPx) / cam.zoom;
  return minX >= cam.x - hw && maxX <= cam.x + hw && minY >= cam.y - hh && maxY <= cam.y + hh;
}

// ---------------------------------------------------------------- viditeľná plocha
// area = časť plátna (CSS px), ktorú nezakrývajú panely: {x0, y0, x1, y1}

export const FIT_MAX_ZOOM = 64; // strop veľkosti bunky pri úvodnom pohľade a „vycentrovať“

export function fullArea(cam) {
  return { x0: 0, y0: 0, x1: cam.w, y1: cam.h };
}

// Cieľ kamery: obdĺžnik (svetové súradnice) roztiahnutý do plochy `area` s okrajom padPx
export function fitRectIn(cam, minX, minY, maxX, maxY, area, padPx = 24, maxZoom = FIT_MAX_ZOOM) {
  const aw = Math.max(1, area.x1 - area.x0 - padPx * 2);
  const ah = Math.max(1, area.y1 - area.y0 - padPx * 2);
  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxY - minY);
  const zoom = Math.max(MIN_ZOOM, Math.min(maxZoom, MAX_ZOOM, aw / w, ah / h));
  return centerIn(cam, (minX + maxX) / 2, (minY + maxY) / 2, area, zoom);
}

// Stred kamery tak, aby bod (wx, wy) bol v strede plochy `area` pri danom priblížení
function centerIn(cam, wx, wy, area, zoom) {
  const ax = (area.x0 + area.x1) / 2;
  const ay = (area.y0 + area.y1) / 2;
  return { x: wx - (ax - cam.w / 2) / zoom, y: wy - (ay - cam.h / 2) / zoom, zoom };
}

// Je obdĺžnik celý vnútri plochy `area`?
export function rectInArea(cam, minX, minY, maxX, maxY, area, padPx = 8) {
  const sx0 = (minX - cam.x) * cam.zoom + cam.w / 2;
  const sy0 = (minY - cam.y) * cam.zoom + cam.h / 2;
  const sx1 = (maxX - cam.x) * cam.zoom + cam.w / 2;
  const sy1 = (maxY - cam.y) * cam.zoom + cam.h / 2;
  return sx0 >= area.x0 + padPx && sy0 >= area.y0 + padPx && sx1 <= area.x1 - padPx && sy1 <= area.y1 - padPx;
}

// Ak obdĺžnik nie je celý v ploche, vráti cieľ kamery, kde bude (posun, prípadne oddialenie);
// inak null (kamerou sa nehýbe).
export function ensureVisible(cam, minX, minY, maxX, maxY, area, padPx = 8) {
  if (rectInArea(cam, minX, minY, maxX, maxY, area, padPx)) return null;
  const aw = Math.max(1, area.x1 - area.x0 - padPx * 2);
  const ah = Math.max(1, area.y1 - area.y0 - padPx * 2);
  const zoom = Math.max(MIN_ZOOM, Math.min(cam.zoom, aw / Math.max(0.01, maxX - minX), ah / Math.max(0.01, maxY - minY)));
  // najmenší posun, ktorý obdĺžnik dostane do plochy
  const halfW = (area.x1 - area.x0) / 2 / zoom - padPx / zoom;
  const halfH = (area.y1 - area.y0) / 2 / zoom - padPx / zoom;
  // stred plochy vo svetových súradniciach pre aktuálny stred kamery
  const c = centerIn(cam, 0, 0, area, zoom); // posun medzi stredom kamery a stredom plochy: cam.x = wx + c.x
  let ax = cam.x - c.x;
  let ay = cam.y - c.y;
  if (maxX - minX > halfW * 2) ax = (minX + maxX) / 2;
  else if (minX < ax - halfW) ax = minX + halfW;
  else if (maxX > ax + halfW) ax = maxX - halfW;
  if (maxY - minY > halfH * 2) ay = (minY + maxY) / 2;
  else if (minY < ay - halfH) ay = minY + halfH;
  else if (maxY > ay + halfH) ay = maxY - halfH;
  return { x: ax + c.x, y: ay + c.y, zoom };
}
