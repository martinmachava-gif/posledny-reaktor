// Čisté funkcie (bez DOM): rozloženie kruhovej ponuky okolo bunky mapy.
//
// Ponuka sa vždy celá zmestí na plochu (pri okraji sa otočí alebo rozvinie do oblúka a posunie dovnútra),
// tlačidlá nezakryjú samotné miesto, susedné tlačidlá sú od seba aspoň `size + gap` px (dotykové ciele ≥ 44 px)
// a štítok (názov, cena) sa nepretína s tlačidlami ani s miestom.

const TAU = Math.PI * 2;

// Smery oblúka (uhol v radiánoch, 0 = doprava, −π/2 = hore) a mierna prednosť: najradšej nad miestom
const DIRS = [
  [-Math.PI / 2, 0], [-Math.PI / 4, 4], [(-3 * Math.PI) / 4, 4], [0, 8], [Math.PI, 8],
  [Math.PI / 4, 12], [(3 * Math.PI) / 4, 12], [Math.PI / 2, 14],
];

// Najmenšia vzdialenosť stredu tlačidla od stredu bunky, aby tlačidlo nezakrylo bunku (ani v rohu)
export function ringMinRadius(cell, size) {
  return (cell / 2) * Math.SQRT2 + size / 2 + 3;
}

// Polomer, pri ktorom sú susedné tlačidlá na oblúku s krokom `step` od seba aspoň `pitch` px
function radiusFor(pitch, step) {
  return pitch / (2 * Math.sin(Math.min(Math.PI / 2, step / 2)));
}

function overflowOf(x0, y0, x1, y1, area) {
  return Math.max(0, area.x0 - x0) + Math.max(0, x1 - area.x1) + Math.max(0, area.y0 - y0) + Math.max(0, y1 - area.y1);
}

function boxesOverlap(a, b) {
  return a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
}

// Body oblúka: n tlačidiel so stredom v smere `dir`, krok `step`, polomer r
function arcPoints(cx, cy, n, dir, step, r) {
  const pts = [];
  const a0 = dir - (step * (n - 1)) / 2;
  for (let i = 0; i < n; i++) {
    const a = a0 + step * i;
    pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return pts;
}

// Kandidáti na štítok: pod/nad miestom, za oblúkom v jeho smere, vľavo/vpravo
function labelSpots(cx, cy, half, r, size, dir, lw, lh, gap) {
  const off = half + gap;
  const far = r + size / 2 + gap;
  const spots = [];
  // za oblúkom (v smere ponuky)
  const fx = cx + Math.cos(dir) * far;
  const fy = cy + Math.sin(dir) * far;
  spots.push({ x: fx - lw / 2 + (Math.cos(dir) * lw) / 2, y: fy - lh / 2 + (Math.sin(dir) * lh) / 2 });
  // na opačnej strane miesta
  spots.push({ x: cx - lw / 2, y: cy + off }); // pod
  spots.push({ x: cx - lw / 2, y: cy - off - lh }); // nad
  spots.push({ x: cx + off, y: cy - lh / 2 }); // vpravo
  spots.push({ x: cx - off - lw, y: cy - lh / 2 }); // vľavo
  // úplne mimo ponuky (pod a nad celým kruhom)
  spots.push({ x: cx - lw / 2, y: cy + far });
  spots.push({ x: cx - lw / 2, y: cy - far - lh });
  return spots;
}

function clampLabel(sp, lw, lh, area) {
  const x = Math.max(area.x0, Math.min(area.x1 - lw, sp.x));
  const y = Math.max(area.y0, Math.min(area.y1 - lh, sp.y));
  return { x, y };
}

// Štítok pre dané (už pevné) tlačidlá: najprv obvyklé miesta pri ponuke, potom ktorékoľvek voľné miesto plochy
// čo najbližšie k bunke. Štítok nikdy neposúva tlačidlá; neprekryje ich ani bunku, ak sa to dá.
function findLabel(cx, cy, half, r, size, dir, pts, area, lw, lh, scan) {
  const cellBox = { x0: cx - half, y0: cy - half, x1: cx + half, y1: cy + half };
  const boxes = pts.map((p) => ({ x0: p.x - size / 2 - 2, y0: p.y - size / 2 - 2, x1: p.x + size / 2 + 2, y1: p.y + size / 2 + 2 }));
  boxes.push(cellBox);
  let best = null;
  const tryAt = (sp, extra) => {
    const lo = overflowOf(sp.x, sp.y, sp.x + lw, sp.y + lh, area);
    const cl = clampLabel(sp, lw, lh, area);
    const cb = { x0: cl.x, y0: cl.y, x1: cl.x + lw, y1: cl.y + lh };
    const hit = boxes.some((b) => boxesOverlap(b, cb));
    const pen = (hit ? 400 : 0) + lo * 0.5 + extra;
    if (!best || pen < best.pen) best = { label: cl, pen };
  };
  for (const sp of labelSpots(cx, cy, half, r, size, dir, lw, lh, 6)) {
    tryAt(sp, 0);
    if (best.pen === 0) return best;
  }
  if (scan) {
    // náhradné miesta: riadky celej plochy, pri bunke, pri ľavom a pravom okraji
    for (let y = area.y0; y + lh <= area.y1; y += 8) {
      for (const x of [cx - lw / 2, area.x0, area.x1 - lw]) {
        const d = Math.hypot(x + lw / 2 - cx, y + lh / 2 - cy);
        tryAt({ x, y }, 10 + d * 0.05);
      }
    }
  }
  return best;
}

// Rozloženie tlačidiel: { items: [{x, y}] (stredy), r, dir, full, shifted, covers, label }
//   cx, cy  – stred bunky na obrazovke (px), cell – veľkosť bunky (px)
//   n       – počet tlačidiel, size – priemer tlačidla, gap – medzera medzi tlačidlami
//   area    – plocha, do ktorej sa ponuka musí zmestiť {x0, y0, x1, y1}
//   label   – rozmery štítka {w, h} alebo null
// Tlačidlá závisia len od polohy bunky, priblíženia, plochy a počtu tlačidiel – NIE od skutočného štítka
// (ten sa mení pri výbere, kreditoch, vrátení…). Pri voľbe rozloženia sa ráta s miestom pre štítok pevnej
// veľkosti `reserve`; skutočný štítok sa umiestni zvlášť (placeLabel), aby sa tlačidlá pod prstom nepohli.
export const LABEL_RESERVE = { w: 200, h: 56 };

export function ringLayout(o) {
  const { cx, cy, cell, n, size } = o;
  const gap = o.gap === undefined ? 6 : o.gap;
  const area = o.area;
  const res = o.reserve === undefined ? LABEL_RESERVE : o.reserve;
  const pitch = size + gap;
  const rMin = ringMinRadius(cell, size);
  const half = cell / 2;
  const cellBox = { x0: cx - half, y0: cy - half, x1: cx + half, y1: cy + half };
  const cands = [];

  // celý kruh (pri 5 a viac tlačidlách je najkompaktnejší); prvé tlačidlo hore, ďalšie v smere hodín
  // (smer `dir` tu určuje len, kam za kruh môže ísť štítok)
  if (n >= 5) {
    const step = TAU / n;
    const r = Math.max(rMin, radiusFor(pitch, step));
    const pts = arcPoints(cx, cy, n, -Math.PI / 2 + (step * (n - 1)) / 2, step, r);
    for (const [dir] of DIRS) cands.push({ pts, r, dir, full: true, pen: 0 });
  }
  // oblúky rôznej šírky v 8 smeroch
  if (n >= 1) {
    const maxSpan = n >= 2 ? (TAU * (n - 1)) / n : 0;
    const compact = n >= 2 ? Math.min(maxSpan, 2 * Math.asin(Math.min(1, pitch / (2 * rMin))) * (n - 1)) : 0;
    const spans = [compact];
    for (const s of [Math.PI * 1.35, Math.PI, Math.PI * 0.75, Math.PI * 0.5]) if (n >= 2 && s < compact) spans.push(s);
    for (const span of spans) {
      const step = n >= 2 ? span / (n - 1) : 0;
      const r = n >= 2 ? Math.max(rMin, radiusFor(pitch, step)) : rMin;
      for (const [dir, pen] of DIRS) {
        cands.push({ pts: arcPoints(cx, cy, n, dir, step, r), r, dir, full: false, pen });
      }
    }
  }

  let best = null;
  for (const c of cands) {
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    for (const p of c.pts) {
      x0 = Math.min(x0, p.x - size / 2); y0 = Math.min(y0, p.y - size / 2);
      x1 = Math.max(x1, p.x + size / 2); y1 = Math.max(y1, p.y + size / 2);
    }
    // pri okraji sa celá ponuka posunie dovnútra plochy; ak je väčšia než plocha, zvyšok trčí
    let dx = 0;
    let dy = 0;
    if (x0 < area.x0) dx = area.x0 - x0; else if (x1 > area.x1) dx = area.x1 - x1;
    if (y0 < area.y0) dy = area.y0 - y0; else if (y1 > area.y1) dy = area.y1 - y1;
    const pts = c.pts.map((p) => ({ x: p.x + dx, y: p.y + dy }));
    const over = overflowOf(x0 + dx, y0 + dy, x1 + dx, y1 + dy, area);
    // posunuté tlačidlo nesmie zakryť samotné miesto
    const r2 = size / 2 + 2;
    let cover = 0;
    for (const p of pts) {
      const nx = Math.max(cellBox.x0, Math.min(cellBox.x1, p.x));
      const ny = Math.max(cellBox.y0, Math.min(cellBox.y1, p.y));
      if ((p.x - nx) ** 2 + (p.y - ny) ** 2 < r2 * r2) cover++;
    }
    // miesto pre štítok pevnej (rezervnej) veľkosti – len na voľbu rozloženia
    const lpen = res ? findLabel(cx, cy, half, c.r, size, c.dir, pts, area, res.w, res.h, false).pen : 0;
    const score = over * 1000 + cover * 3000 + (Math.abs(dx) + Math.abs(dy)) * 0.8 + lpen + c.r * 0.5 + c.pen + (c.full ? 0 : 2);
    if (!best || score < best.score) best = { c, score, pts, dx, dy, shifted: dx !== 0 || dy !== 0, cover };
  }
  const lay = {
    items: best.pts, r: best.c.r, dir: best.c.dir, full: best.c.full, cx, cy, ox: best.dx, oy: best.dy,
    cell, size, area, shifted: best.shifted, covers: best.cover > 0, label: null,
  };
  if (o.label) lay.label = placeLabel(lay, o.label);
  return lay;
}

// Ľavý horný roh skutočného štítka {w, h} k hotovému rozloženiu (tlačidlá sa nemenia)
export function placeLabel(lay, label) {
  const f = findLabel(lay.cx, lay.cy, lay.cell / 2, lay.r, lay.size, lay.dir, lay.items, lay.area,
    label.w, label.h, true);
  return f.label;
}
