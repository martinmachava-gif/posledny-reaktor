// Čisté funkcie (bez DOM): ktorá časť plátna je viditeľná a ako sa do nej zmestí celá mapa.

const MIN_AREA_PX = 120;

// Okraj okolo celej mapy pri úvodnom pohľade a „vycentrovať“ (px) – mapa 9 × 13 má na mobile využiť celú šírku
export const MAP_FIT_PAD = 4;

// Obdĺžnik, do ktorého sa mapa roztiahne: na šírku (počítač) okraj pol bunky, na výšku (mobil) menší,
// aby žiara reaktora a brán nebola orezaná a mapa pritom využila šírku telefónu.
export function mapFitRect(b, area) {
  const wide = area.x1 - area.x0 > area.y1 - area.y0;
  const m = wide ? 0.5 : 0.2;
  return { minX: b.minX - m, minY: b.minY - m, maxX: b.maxX + m, maxY: b.maxY + m };
}

// Viditeľná plocha plátna (CSS px) po odčítaní panelov zhora a zdola.
// Ak by ostalo príliš málo miesta, berie sa celé plátno.
export function visibleArea(w, h, occ) {
  const top = Math.max(0, (occ && occ.top) || 0);
  const bottom = Math.max(0, (occ && occ.bottom) || 0);
  if (h - top - bottom < Math.min(MIN_AREA_PX, h * 0.3)) return { x0: 0, y0: 0, x1: w, y1: h };
  return { x0: 0, y0: top, x1: w, y1: h - bottom };
}
