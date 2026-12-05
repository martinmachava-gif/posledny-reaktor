// Mix: vrstvy A/B/C → efekty zap/vyp → kompresor → hlasitosť → výstup; hukot ide mimo kompresora.
// Funguje s AudioContext aj OfflineAudioContext – čas sa odovzdáva (`when`), takže sa dá celý boj
// vyrenderovať mimo reproduktorov a zmerať (tools/zvuky.html).

import { createLimiter } from './limiter.js';
import { CUES } from './cues.js';
import { RECIPES, LOOP_RECIPES, createVoice } from './synth.js';

// Hlasitosť vrstiev: správy pre hráča vždy zreteľné, textúra tichá
export const LAYER_GAIN = { A: 1, B: 0.75, C: 0.42 };
// Posun do strán: mapa široká `mapW` → −PAN_MAX … +PAN_MAX
export const PAN_MAX = 0.55;
// Náhodná zmena výšky ±
export const PITCH_SPREAD = 0.045;

export function createMixer(ctx, opts = {}) {
  const dest = opts.destination || ctx.destination;
  const mapW = opts.mapW || 10;
  const limiter = createLimiter(opts.limits);

  const master = ctx.createGain();
  master.gain.value = opts.volume === undefined ? 0.6 : opts.volume;
  // Kompresor proti skresleniu. Chromium k nemu pridáva automatické zosilnenie (makeup) – `post` ho vyrovná.
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -12;
  comp.knee.value = 6;
  comp.ratio.value = 4;
  comp.attack.value = 0.002;
  comp.release.value = 0.2;
  const post = ctx.createGain();
  post.gain.value = 0.85;
  const sfx = ctx.createGain();
  sfx.gain.value = 1;
  const layers = {};
  for (const k of ['A', 'B', 'C']) {
    const g = ctx.createGain();
    g.gain.value = LAYER_GAIN[k];
    g.connect(sfx);
    layers[k] = g;
  }
  sfx.connect(comp);
  comp.connect(post);
  post.connect(master);
  master.connect(dest);
  const humBus = ctx.createGain();
  humBus.gain.value = 1;
  humBus.connect(master);

  let duck = 1;
  const canPan = typeof ctx.createStereoPanner === 'function';

  function panFor(x) {
    if (x === null || x === undefined || !Number.isFinite(x)) return 0;
    const v = (x / mapW) * 2 - 1;
    return Math.max(-1, Math.min(1, v)) * PAN_MAX;
  }

  // Spustí krátky zvuk; vráti true, ak hrá (limity ho môžu odmietnuť)
  function play(id, x = null, p = null, when = ctx.currentTime) {
    const c = CUES[id];
    const recipe = RECIPES[id];
    if (!c || !recipe) return false;
    const req = limiter.request(id, c.layer, when, c.gap);
    if (c.layer === 'C') updateDuck(when);
    if (!req.ok) return false;
    if (req.evict && req.evict.handle) req.evict.handle.kill(when);
    const vg = ctx.createGain();
    vg.gain.value = 1;
    const extra = [vg];
    if (canPan && x !== null && x !== undefined) {
      const pn = ctx.createStereoPanner();
      pn.pan.value = panFor(x);
      vg.connect(pn);
      pn.connect(layers[c.layer]);
      extra.push(pn);
    } else vg.connect(layers[c.layer]);
    const b = createVoice(ctx, vg);
    const params = Object.assign({ rate: 1 + (Math.random() * 2 - 1) * PITCH_SPREAD }, p || {});
    let dur;
    try {
      dur = recipe(b, when, params);
    } catch (err) {
      try { vg.disconnect(); } catch { /* nič */ }
      throw err;
    }
    b.finish(when + dur + 0.02, extra);
    limiter.add(id, c.layer, when, when + dur, b);
    return true;
  }

  // Vrstva C sa stíši pri mnohých vežiach
  function updateDuck(when) {
    const d = limiter.cDuck(when);
    if (Math.abs(d - duck) > 0.02) {
      duck = d;
      layers.C.gain.setTargetAtTime(LAYER_GAIN.C * d, when, 0.08);
    }
  }

  // ---------------------------------------------------------------- trvalé zvuky
  const loops = {};
  function loop(name, when) {
    let l = loops[name];
    if (l) return l;
    const g = ctx.createGain();
    g.gain.value = 0;
    g.connect(name === 'hum' ? humBus : layers[name === 'alarm' ? 'A' : 'C']);
    const b = createVoice(ctx, g);
    const full = LOOP_RECIPES[name](b, when);
    l = { g, b, full, level: 0, param: undefined };
    loops[name] = l;
    return l;
  }

  // Nastaví úroveň trvalého zvuku (0 = ticho). Slučka vznikne pri prvej nenulovej úrovni.
  function setLoop(name, level, when = ctx.currentTime, param) {
    if (!LOOP_RECIPES[name]) return;
    if (!loops[name] && !(level > 0)) return;
    const l = loop(name, when);
    // parameter (rozladenie hukotu) len pri zmene – inak by sa každú snímku pridávala udalosť do časovej osi
    if (param !== undefined && l.b.detune && param !== l.param) {
      l.b.detune(param, when);
      l.param = param;
    }
    const v = Math.max(0, Math.min(1, level || 0));
    if (Math.abs(v - l.level) < 0.01) return;
    // nábeh rýchly, dobeh pomalší (bez lupnutia)
    l.g.gain.setTargetAtTime(v * l.full, when, v > l.level ? 0.04 : 0.12);
    l.level = v;
  }

  function loopsActive() {
    let n = 0;
    for (const k in loops) if (loops[k].level > 0) n++;
    return n;
  }

  function silenceLoops(when = ctx.currentTime) {
    for (const k in loops) setLoop(k, 0, when);
  }

  // Umlčí všetko, čo práve hrá alebo je naplánované (vypnutie zvuku). Bez toho by zvyšky rozohraných
  // zvukov dohrali až po opätovnom zapnutí, lebo uspatý kontext ich len zastaví v polovici.
  function stopAll(when = ctx.currentTime) {
    for (const v of limiter.drain()) if (v.handle) v.handle.kill(when);
    for (const k in loops) {
      const l = loops[k];
      l.g.gain.cancelScheduledValues(when);
      l.g.gain.setTargetAtTime(0, when, 0.01);
      l.level = 0;
    }
  }

  return {
    ctx,
    limiter,
    layers,
    play,
    setLoop,
    silenceLoops,
    stopAll,
    loopsActive,
    setVolume(v, when = ctx.currentTime) {
      master.gain.setTargetAtTime(v, when, 0.03);
    },
    setSfx(on, when = ctx.currentTime) {
      sfx.gain.setTargetAtTime(on ? 1 : 0, when, 0.03);
    },
    setHum(on, when = ctx.currentTime) {
      humBus.gain.setTargetAtTime(on ? 1 : 0, when, 0.1);
    },
    voices(when = ctx.currentTime) {
      return limiter.active(when) + loopsActive();
    },
  };
}
