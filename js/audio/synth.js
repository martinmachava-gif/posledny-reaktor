// Recepty zvukov (kapitola 14) – všetko sa skladá v prehliadači cez Web Audio: oscilátory, šum, filtre, obálky.
// Bez zvukových súborov. Streľba veží, výbuchy a zničenie strojov majú v hre nahrávky (samples.js) – ich
// recepty tu ostávajú ako záloha, kým sa nahrávka nenačíta alebo keď sa načítať nedá.
// Recept dostane stavebnicu hlasu `b`, čas začiatku `t` a parametre `p` (p.rate = malá náhodná zmena výšky)
// a vráti trvanie v sekundách. Po dohraní sa všetky uzly odpoja.
//
// Zásady: šum cez filter s rýchlou obálkou na výstrely a výbuchy, klesajúca sínusovka na údery, FM a píla
// s rýchlym tremolom na výboje, filtrovaný šum na plameň. Každá obálka má nábeh aspoň 1–2 ms a končí
// plynulým dobehom do nuly (bez lupnutia). Radšej tlmené než ostré; žiadne dlhé vysoké tóny.

const noiseCache = new WeakMap();

// Biely šum (2 s) – pripraví sa raz pre každý zvukový kontext a potom sa len opakovane číta
export function noiseBuffer(ctx) {
  let buf = noiseCache.get(ctx);
  if (!buf) {
    const n = Math.floor(ctx.sampleRate * 2);
    buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    noiseCache.set(ctx, buf);
  }
  return buf;
}

// Stavebnica jedného hlasu: eviduje uzly a zdroje, na konci ich zastaví a odpojí
export function createVoice(ctx, out) {
  const nodes = [];
  const srcs = [];
  const b = {
    ctx,
    out,
    osc(type, freq, t) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      o.start(t);
      nodes.push(o);
      srcs.push(o);
      return o;
    },
    noise(t, rate = 1) {
      const s = ctx.createBufferSource();
      s.buffer = noiseBuffer(ctx);
      s.loop = true;
      s.playbackRate.value = rate;
      s.start(t, Math.random() * 1.5);
      nodes.push(s);
      srcs.push(s);
      return s;
    },
    // Nahraný zvuk (js/audio/samples.js): prehrá buffer od začiatku danou rýchlosťou
    sample(buffer, t, rate = 1, loop = false) {
      const s = ctx.createBufferSource();
      s.buffer = buffer;
      s.loop = loop;
      s.playbackRate.value = rate;
      s.start(t);
      nodes.push(s);
      srcs.push(s);
      return s;
    },
    gain(v = 0) {
      const g = ctx.createGain();
      g.gain.value = v;
      nodes.push(g);
      return g;
    },
    filter(type, freq, q = 0.7) {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      nodes.push(f);
      return f;
    },
    // a → b → c …
    to(...list) {
      for (let i = 0; i < list.length - 1; i++) list[i].connect(list[i + 1]);
      return list[list.length - 1];
    },
    // Zastaví zdroje v čase `end` a po dohraní odpojí všetky uzly (aj výstup hlasu)
    finish(end, extra) {
      if (!srcs.length) return;
      for (const s of srcs) s.stop(end);
      srcs[srcs.length - 1].onended = () => {
        for (const n of nodes) {
          try { n.disconnect(); } catch { /* už odpojené */ }
        }
        if (extra) for (const n of extra) {
          try { n.disconnect(); } catch { /* už odpojené */ }
        }
      };
    },
    // Rýchle umlčanie (vytlačený hlas): krátky dobeh, potom stop
    kill(when) {
      try {
        out.gain.cancelScheduledValues(when);
        out.gain.setValueAtTime(out.gain.value, when);
        out.gain.linearRampToValueAtTime(0, when + 0.015);
      } catch { /* nič */ }
      for (const s of srcs) {
        try { s.stop(when + 0.02); } catch { /* nič */ }
      }
    },
  };
  return b;
}

// Obálka: nábeh `a` na `peak`, exponenciálny dobeh `d` o 60 dB a krátke dorovnanie do nuly
export function env(param, t, a, peak, d) {
  param.setValueAtTime(0, t);
  param.linearRampToValueAtTime(peak, t + a);
  param.exponentialRampToValueAtTime(Math.max(peak * 0.001, 1e-6), t + a + d);
  param.linearRampToValueAtTime(0, t + a + d + 0.005);
  return a + d + 0.005;
}

// Obálka s držaním: nábeh, držanie na úrovni `hold`, dobeh
export function envHold(param, t, a, peak, h, d) {
  param.setValueAtTime(0, t);
  param.linearRampToValueAtTime(peak, t + a);
  param.setValueAtTime(peak, t + a + h);
  param.exponentialRampToValueAtTime(Math.max(peak * 0.001, 1e-6), t + a + h + d);
  param.linearRampToValueAtTime(0, t + a + h + d + 0.005);
  return a + h + d + 0.005;
}

function sweep(param, t, f0, f1, d) {
  param.setValueAtTime(f0, t);
  param.exponentialRampToValueAtTime(f1, t + d);
}

const rnd = (a, b) => a + Math.random() * (b - a);

// Úder: klesajúca sínusovka
function thump(b, t, f0, f1, sweepT, peak, d, type = 'sine') {
  const o = b.osc(type, f0, t);
  sweep(o.frequency, t, f0, f1, sweepT);
  const g = b.gain();
  b.to(o, g, b.out);
  return env(g.gain, t, 0.003, peak, d);
}

// Šum cez filter s obálkou; f1 = koncová frekvencia filtra (sweep) alebo null
function noiseHit(b, t, type, f0, f1, q, a, peak, d, rate = 1) {
  const n = b.noise(t, rate);
  const f = b.filter(type, f0, q);
  if (f1) sweep(f.frequency, t, f0, f1, a + d);
  const g = b.gain();
  b.to(n, f, g, b.out);
  return env(g.gain, t, a, peak, d);
}

// Tón s obálkou (cez dolnú priepusť, aby nebol ostrý)
function tone(b, t, type, f, a, peak, d, lp = 3000) {
  const o = b.osc(type, f, t);
  const g = b.gain();
  if (lp) b.to(o, b.filter('lowpass', lp, 0.5), g, b.out);
  else b.to(o, g, b.out);
  return env(g.gain, t, a, peak, d);
}

// Zvonček: niekoľko neharmonických sínusoviek s dlhším dobehom
function bell(b, t, f, peak, d, ratios = [1, 2.76, 5.4], amps = [1, 0.35, 0.12]) {
  let len = 0;
  for (let i = 0; i < ratios.length; i++) {
    len = Math.max(len, tone(b, t, 'sine', f * ratios[i], 0.002, peak * amps[i], d / (1 + i * 0.6), 0));
  }
  return len;
}

// Praskavý výboj: píla s FM (štvorec) cez pásmovú priepusť + krátky praskot šumu s tremolom
function zap(b, t, f, peak, d, fmHz = 53) {
  const o = b.osc('sawtooth', f, t);
  const m = b.osc('square', fmHz, t);
  const mg = b.gain(f * 0.6);
  b.to(m, mg);
  mg.connect(o.frequency);
  const bp = b.filter('bandpass', 1500, 1.1);
  const g = b.gain();
  b.to(o, bp, g, b.out);
  const len = env(g.gain, t, 0.003, peak, d);
  // praskot
  const n = b.noise(t);
  const hp = b.filter('highpass', 2600, 0.7);
  const am = b.gain(0.5);
  const lfo = b.osc('square', 61, t);
  const lg = b.gain(0.5);
  b.to(lfo, lg);
  lg.connect(am.gain);
  const g2 = b.gain();
  b.to(n, hp, am, g2, b.out);
  env(g2.gain, t, 0.002, peak * 0.6, d * 0.6);
  return len;
}

const NOTE = { C5: 523.25, D5: 587.33, E5: 659.25, G4: 392, G5: 783.99, A5: 880, C6: 1046.5 };

// ---------------------------------------------------------------- recepty krátkych zvukov

export const RECIPES = {
  // Guľomet: krátke suché ťuknutie
  gun(b, t, p) {
    const r = p.rate;
    noiseHit(b, t, 'bandpass', 2000 * r, 900 * r, 0.9, 0.002, 0.42, 0.045);
    thump(b, t, 170 * r, 70 * r, 0.04, 0.3, 0.05);
    return 0.06;
  },

  // Oblúková cievka: praskavý výboj
  arc(b, t, p) {
    return zap(b, t, 95 * p.rate, 0.28, 0.14, rnd(45, 60)) + 0.01;
  },

  // Kyselinový mínomet: duté „tup“
  acidFire(b, t, p) {
    const r = p.rate;
    thump(b, t, 150 * r, 72 * r, 0.12, 0.55, 0.16);
    noiseHit(b, t, 'bandpass', 520 * r, null, 4, 0.002, 0.35, 0.07);
    thump(b, t, 330 * r, 180 * r, 0.05, 0.12, 0.06, 'triangle');
    return 0.2;
  },

  // Kyselina dopadla: čľapnutie a kvapky
  acidSplash(b, t, p) {
    const r = p.rate;
    noiseHit(b, t, 'bandpass', 2200 * r, 450 * r, 2.5, 0.004, 0.45, 0.24);
    thump(b, t, 120 * r, 60 * r, 0.1, 0.22, 0.12);
    for (let i = 0; i < 3; i++) {
      const tt = t + 0.04 + i * rnd(0.04, 0.06);
      const f = rnd(800, 1300) * r;
      const o = b.osc('sine', f, tt);
      sweep(o.frequency, tt, f, f * 1.6, 0.03);
      const g = b.gain();
      b.to(o, g, b.out);
      env(g.gain, tt, 0.002, 0.1, 0.05);
    }
    return 0.32;
  },

  // Raketomet: svišť pri výstrele
  rocketFire(b, t, p) {
    const r = p.rate;
    noiseHit(b, t, 'bandpass', 700 * r, 2600 * r, 1.2, 0.05, 0.65, 0.28);
    noiseHit(b, t, 'lowpass', 320 * r, null, 0.7, 0.003, 0.45, 0.12);
    return 0.35;
  },

  // Dopad rakety: výbuch
  boom(b, t, p) {
    const r = p.rate;
    noiseHit(b, t, 'lowpass', 1800 * r, 170 * r, 0.8, 0.004, 0.5, 0.5);
    thump(b, t, 95 * r, 38 * r, 0.35, 0.5, 0.42);
    return 0.53;
  },

  // Zničenie stroja: puknutie, väčší stroj hlbšie a dlhšie (p.size 0,5–1,8)
  kill(b, t, p) {
    const r = p.rate;
    const s = p.size || 1;
    const d1 = noiseHit(b, t, 'bandpass', (1700 / s) * r, (500 / s) * r, 1, 0.003, 0.45, 0.07 + 0.12 * s);
    const d2 = thump(b, t, (230 / s) * r, (70 / s) * r, 0.08 * s + 0.03, 0.4, 0.07 + 0.15 * s);
    return Math.max(d1, d2) + 0.005;
  },

  // Zásah do štítu: cinknutie
  shieldHit(b, t, p) {
    return bell(b, t, 1320 * p.rate, 0.13, 0.16, [1, 2.4], [1, 0.4]) + 0.005;
  },

  // Opadnutie panciera (tepelný šok na pancierovom stroji): kovové cvaknutie a hrkot
  armorBreak(b, t, p) {
    const r = p.rate;
    for (let i = 0; i < 2; i++) {
      const tt = t + i * 0.075;
      const k = i ? 0.55 : 1;
      const o = b.osc('square', (i ? 240 : 180) * r, tt);
      const g = b.gain();
      b.to(o, b.filter('bandpass', 950 * r, 6), g, b.out);
      env(g.gain, tt, 0.002, 0.3 * k, 0.11);
      noiseHit(b, tt, 'bandpass', 3000 * r, null, 7, 0.002, 0.3 * k, 0.12);
    }
    return 0.21;
  },

  // Boss vypustil stroje: krátke otvorenie poklopu
  spawn(b, t, p) {
    const r = p.rate;
    const o = b.osc('triangle', 300 * r, t);
    sweep(o.frequency, t, 300 * r, 520 * r, 0.08);
    const g = b.gain();
    b.to(o, b.filter('lowpass', 1800, 0.5), g, b.out);
    env(g.gain, t, 0.004, 0.2, 0.1);
    noiseHit(b, t + 0.03, 'lowpass', 900, null, 0.7, 0.01, 0.15, 0.1);
    return 0.15;
  },

  // Jadro roja zmenilo tienenie: kĺzavý tón s tremolom
  shift(b, t, p) {
    const r = p.rate;
    const o = b.osc('sine', 440 * r, t);
    sweep(o.frequency, t, 440 * r, 660 * r, 0.25);
    const am = b.gain(0.6);
    const lfo = b.osc('sine', 14, t);
    const lg = b.gain(0.4);
    b.to(lfo, lg);
    lg.connect(am.gain);
    const g = b.gain();
    b.to(o, am, g, b.out);
    return env(g.gain, t, 0.03, 0.18, 0.3);
  },

  // Rušička: elektromagnetický impulz (veže v dosahu stíchnu)
  pulse(b, t, p) {
    const r = p.rate;
    thump(b, t, 150 * r, 35 * r, 0.45, 0.5, 0.5);
    noiseHit(b, t, 'lowpass', 600, 150, 0.8, 0.01, 0.25, 0.4);
    const o = b.osc('sawtooth', 60 * r, t);
    const g = b.gain();
    b.to(o, b.filter('lowpass', 400, 1), g, b.out);
    env(g.gain, t, 0.01, 0.12, 0.4);
    return 0.52;
  },

  // Krehký stroj praskol: menšie rozbité sklo
  shatter(b, t, p) {
    const r = p.rate;
    noiseHit(b, t, 'highpass', 3200, null, 0.7, 0.003, 0.2, 0.06);
    for (let i = 0; i < 4; i++) {
      const tt = t + rnd(0, 0.1);
      tone(b, tt, 'sine', rnd(1800, 3600) * r, 0.002, 0.06, rnd(0.05, 0.1), 0);
    }
    return 0.24;
  },

  // Príchod bossa: hlboký roh
  bossArrive(b, t, p) {
    const r = p.rate;
    const lp = b.filter('lowpass', 300, 1.2);
    lp.frequency.setValueAtTime(300, t);
    lp.frequency.linearRampToValueAtTime(850, t + 0.5);
    lp.frequency.linearRampToValueAtTime(380, t + 1.6);
    const g = b.gain();
    b.to(lp, g, b.out);
    const vib = b.osc('sine', 4.5, t);
    const vg = b.gain(0.8);
    b.to(vib, vg);
    for (const [f, a] of [[55, 0.5], [55 * 1.006, 0.5], [82.5, 0.35]]) {
      const o = b.osc('sawtooth', f * r, t);
      vg.connect(o.frequency);
      const og = b.gain(a);
      b.to(o, og, lp);
    }
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.5, t + 0.25);
    g.gain.linearRampToValueAtTime(0.42, t + 1.1);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 1.8);
    g.gain.linearRampToValueAtTime(0, t + 1.81);
    return 1.82;
  },

  // Zničenie bossa: veľký výbuch s dozvukom
  bossKill(b, t, p) {
    const r = p.rate;
    noiseHit(b, t, 'lowpass', 3000 * r, 120, 0.8, 0.005, 0.44, 1.9);
    thump(b, t, 70 * r, 28 * r, 1.1, 0.45, 1.4);
    noiseHit(b, t + 0.14, 'lowpass', 900 * r, 200, 0.7, 0.02, 0.24, 1.3);
    noiseHit(b, t, 'highpass', 1800, null, 0.7, 0.002, 0.2, 0.05);
    return 1.92;
  },

  // ---------------------------------------------------------------- reakcie

  // Tepelný šok: prasknutie a syčanie pary
  r_shock(b, t, p) {
    const r = p.rate;
    noiseHit(b, t, 'highpass', 1500, null, 0.7, 0.002, 0.42, 0.035);
    thump(b, t, 130 * r, 60 * r, 0.08, 0.3, 0.1);
    const n = b.noise(t + 0.02);
    const f = b.filter('bandpass', 4800 * r, 0.8);
    const g = b.gain();
    b.to(n, b.filter('highpass', 2200, 0.7), f, g, b.out);
    env(g.gain, t + 0.02, 0.03, 0.24, 0.48);
    return 0.54;
  },

  // Výbuch: úder
  r_explosion(b, t, p) {
    const r = p.rate;
    thump(b, t, 120 * r, 42 * r, 0.25, 0.6, 0.36);
    noiseHit(b, t, 'lowpass', 1300 * r, 240, 0.8, 0.003, 0.45, 0.36);
    noiseHit(b, t, 'highpass', 2500, null, 0.7, 0.001, 0.2, 0.012);
    return 0.37;
  },

  // Plazma: stúpajúci elektrický svišť
  r_plasma(b, t, p) {
    const r = p.rate;
    const o = b.osc('sawtooth', 170 * r, t);
    sweep(o.frequency, t, 170 * r, 950 * r, 0.38);
    const lp = b.filter('lowpass', 700, 2);
    sweep(lp.frequency, t, 700, 3600, 0.38);
    const am = b.gain(0.55);
    const lfo = b.osc('square', 42, t);
    const lg = b.gain(0.45);
    b.to(lfo, lg);
    lg.connect(am.gain);
    const g = b.gain();
    b.to(o, lp, am, g, b.out);
    env(g.gain, t, 0.03, 0.3, 0.4);
    thump(b, t, 90 * r, 180 * r, 0.3, 0.18, 0.35);
    return 0.44;
  },

  // Supravodič: rýchla séria výbojov
  r_superconductor(b, t, p) {
    const r = p.rate;
    for (let i = 0; i < 4; i++) zap(b, t + i * 0.065, (110 + i * 35) * r, 0.24, 0.06, 70);
    return 0.33;
  },

  // Krehkosť: rozbité sklo
  r_brittle(b, t, p) {
    const r = p.rate;
    noiseHit(b, t, 'highpass', 3200, null, 0.7, 0.003, 0.28, 0.09);
    const lp = b.filter('lowpass', 6500, 0.5);
    lp.connect(b.out);
    for (let i = 0; i < 7; i++) {
      const tt = t + rnd(0, 0.17);
      const o = b.osc('sine', rnd(1700, 4200) * r, tt);
      const g = b.gain();
      b.to(o, g, lp);
      env(g.gain, tt, 0.002, 0.08, rnd(0.05, 0.13));
    }
    return 0.32;
  },

  // Korózia: škvrčanie
  r_corrosion(b, t, p) {
    const r = p.rate;
    const n = b.noise(t);
    const f = b.filter('bandpass', 3400 * r, 0.8);
    const am = b.gain(0.5);
    const lfo = b.osc('square', 29, t);
    const lg = b.gain(0.5);
    b.to(lfo, lg);
    lg.connect(am.gain);
    const g = b.gain();
    b.to(n, f, am, g, b.out);
    env(g.gain, t, 0.02, 0.32, 0.45);
    // bublanie
    const o = b.osc('sine', 170 * r, t);
    const am2 = b.gain(0.5);
    const l2 = b.osc('sine', 11, t);
    const l2g = b.gain(0.5);
    b.to(l2, l2g);
    l2g.connect(am2.gain);
    const g2 = b.gain();
    b.to(o, am2, g2, b.out);
    env(g2.gain, t, 0.03, 0.12, 0.4);
    return 0.48;
  },

  // ---------------------------------------------------------------- orbitálne zásahy

  // Termo úder: krátke nabitie (dopad príde o 0,6 s)
  chargeThermo(b, t, p) {
    const r = p.rate;
    const o = b.osc('sine', 180 * r, t);
    sweep(o.frequency, t, 180 * r, 720 * r, 0.5);
    const o2 = b.osc('triangle', 270 * r, t);
    sweep(o2.frequency, t, 270 * r, 1080 * r, 0.5);
    const g = b.gain();
    const g2 = b.gain(0.4);
    b.to(o, g, b.out);
    b.to(o2, g2, g);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.2, t + 0.45);
    g.gain.linearRampToValueAtTime(0, t + 0.55);
    const n = b.noise(t);
    const f = b.filter('bandpass', 400, 1.5);
    sweep(f.frequency, t, 400, 2000, 0.5);
    const gn = b.gain();
    b.to(n, f, gn, b.out);
    gn.gain.setValueAtTime(0, t);
    gn.gain.linearRampToValueAtTime(0.14, t + 0.45);
    gn.gain.linearRampToValueAtTime(0, t + 0.55);
    return 0.56;
  },

  // Kryo impulz: ľadové nabitie
  chargeCryo(b, t, p) {
    const r = p.rate;
    const g = b.gain();
    const am = b.gain(0.6);
    const lfo = b.osc('sine', 18, t);
    const lg = b.gain(0.4);
    b.to(lfo, lg);
    lg.connect(am.gain);
    b.to(am, b.filter('lowpass', 3000, 0.5), g, b.out);
    for (const k of [1, 1.5]) {
      const o = b.osc('sine', 600 * k * r, t);
      sweep(o.frequency, t, 600 * k * r, 1200 * k * r, 0.5);
      o.connect(am);
    }
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.1, t + 0.42);
    g.gain.linearRampToValueAtTime(0, t + 0.55);
    const n = b.noise(t);
    const gn = b.gain();
    b.to(n, b.filter('bandpass', 5000, 3), gn, b.out);
    gn.gain.setValueAtTime(0, t);
    gn.gain.linearRampToValueAtTime(0.12, t + 0.42);
    gn.gain.linearRampToValueAtTime(0, t + 0.55);
    return 0.56;
  },

  // Termo úder: mohutný dopad
  strikeThermo(b, t, p) {
    const r = p.rate;
    thump(b, t, 75 * r, 28 * r, 0.8, 0.42, 1.0);
    noiseHit(b, t, 'lowpass', 3500 * r, 150, 0.8, 0.004, 0.42, 1.1);
    noiseHit(b, t, 'highpass', 1500, null, 0.7, 0.002, 0.18, 0.04);
    return 1.11;
  },

  // Kryo impulz: ľadový náraz s doznievaním
  strikeCryo(b, t, p) {
    const r = p.rate;
    noiseHit(b, t, 'bandpass', 3000 * r, 900, 1, 0.003, 0.45, 0.25);
    thump(b, t, 90 * r, 45 * r, 0.25, 0.4, 0.3);
    const lp = b.filter('lowpass', 4500, 0.5);
    lp.connect(b.out);
    const fs = [784, 1175, 1568 * 1.01, 2093 * 0.99];
    for (let i = 0; i < fs.length; i++) {
      const o = b.osc('sine', fs[i] * r, t);
      const g = b.gain();
      b.to(o, g, lp);
      env(g.gain, t, 0.004, 0.08 - i * 0.012, 1.25 - i * 0.2);
    }
    return 1.26;
  },

  // Zásah je nabitý: jemný tón
  strikeReady(b, t, p) {
    const r = p.rate;
    tone(b, t, 'triangle', 660 * r, 0.006, 0.13, 0.22, 2500);
    tone(b, t + 0.09, 'triangle', 990 * r, 0.006, 0.12, 0.32, 2500);
    return 0.42;
  },

  // ---------------------------------------------------------------- reaktor a vlny

  // Únik do reaktora: poplašný úder, silnejší pri väčšej škode (p.power 1–3)
  leak(b, t, p) {
    const r = p.rate;
    const k = p.power || 1;
    thump(b, t, 90 * r, 40 * r, 0.25, 0.36 + 0.07 * k, 0.32);
    noiseHit(b, t, 'lowpass', 900, 200, 0.7, 0.003, 0.28, 0.2);
    const d = 0.28 + 0.08 * k;
    for (const f of [392, 415.3]) tone(b, t, 'square', f * r, 0.006, 0.07 + 0.025 * k, d, 1400);
    return Math.max(0.36, d + 0.012);
  },

  // Začiatok vlny: krátky signál
  waveStart(b, t, p) {
    const r = p.rate;
    tone(b, t, 'triangle', NOTE.G4 * r, 0.008, 0.22, 0.14, 3000);
    tone(b, t + 0.12, 'triangle', NOTE.D5 * r, 0.008, 0.22, 0.28, 3000);
    return 0.41;
  },

  // Koniec vlny: príjemný tón (durový rozklad)
  waveEnd(b, t, p) {
    const r = p.rate;
    const ns = [NOTE.C5, NOTE.E5, NOTE.G5];
    for (let i = 0; i < 3; i++) tone(b, t + i * 0.08, 'triangle', ns[i] * r, 0.01, 0.13, 0.6 - i * 0.08, 2600);
    return 0.62;
  },

  // Posledné 3 sekundy odpočtu: tiché tiknutie (pri poslednom vyššie)
  tick(b, t, p) {
    const f = (p.n === 1 ? 1320 : 1050) * p.rate;
    return tone(b, t, 'sine', f, 0.002, 0.11, 0.045, 0) + 0.005;
  },

  // ---------------------------------------------------------------- koniec levelu

  // Výhra: krátka fanfára
  win(b, t) {
    const ns = [NOTE.C5, NOTE.E5, NOTE.G5, NOTE.C6];
    for (let i = 0; i < 4; i++) {
      tone(b, t + i * 0.11, 'triangle', ns[i], 0.006, 0.14, 0.16, 3000);
      tone(b, t + i * 0.11, 'square', ns[i], 0.006, 0.035, 0.12, 1800);
    }
    for (const f of ns) envHold(toneNode(b, t + 0.45, 'triangle', f), t + 0.45, 0.02, 0.07, 0.2, 0.7);
    return 1.38;
  },

  // Hviezdička: cinknutie (p.i = poradie, každá o kúsok vyššie)
  star(b, t, p) {
    const f = 1175 * Math.pow(1.122, p.i || 0);
    return bell(b, t, f, 0.16, 0.5, [1, 2.76], [1, 0.25]) + 0.005;
  },

  // Prehra: klesajúci tón
  lose(b, t) {
    const lp = b.filter('lowpass', 1200, 0.7);
    sweep(lp.frequency, t, 1200, 280, 1.4);
    const g = b.gain();
    b.to(lp, g, b.out);
    for (const k of [1, 0.995, 0.5]) {
      const o = b.osc('sawtooth', 330 * k, t);
      sweep(o.frequency, t, 330 * k, 98 * k, 1.3);
      o.connect(lp);
    }
    return env(g.gain, t, 0.02, 0.2, 1.5);
  },

  // ---------------------------------------------------------------- rozhranie

  uiOpen(b, t, p) {
    const o = b.osc('sine', 520 * p.rate, t);
    sweep(o.frequency, t, 520 * p.rate, 700 * p.rate, 0.04);
    const g = b.gain();
    b.to(o, g, b.out);
    return env(g.gain, t, 0.003, 0.13, 0.06);
  },

  uiBuild(b, t, p) {
    const r = p.rate;
    thump(b, t, 180 * r, 90 * r, 0.09, 0.38, 0.12);
    noiseHit(b, t, 'bandpass', 1200, null, 1, 0.002, 0.2, 0.04);
    tone(b, t + 0.04, 'triangle', 660 * r, 0.004, 0.1, 0.09, 2500);
    return 0.14;
  },

  uiUpgrade(b, t, p) {
    const r = p.rate;
    const ns = [NOTE.C5, NOTE.E5, NOTE.A5];
    for (let i = 0; i < 3; i++) tone(b, t + i * 0.06, 'triangle', ns[i] * r, 0.004, 0.13, 0.12, 3000);
    return 0.26;
  },

  uiSell(b, t, p) {
    const r = p.rate;
    tone(b, t, 'triangle', 880 * r, 0.004, 0.13, 0.1, 3000);
    tone(b, t + 0.07, 'triangle', 660 * r, 0.004, 0.13, 0.13, 3000);
    noiseHit(b, t, 'bandpass', 2500, null, 2, 0.001, 0.06, 0.03);
    return 0.21;
  },

  uiRefund(b, t, p) {
    const r = p.rate;
    const o = b.osc('triangle', 660 * r, t);
    sweep(o.frequency, t, 660 * r, 420 * r, 0.15);
    const g = b.gain();
    b.to(o, b.filter('lowpass', 2500, 0.5), g, b.out);
    return env(g.gain, t, 0.004, 0.15, 0.17);
  },

  // Nedá sa (málo kreditov): dva tlmené bzučivé pulzy
  uiDeny(b, t, p) {
    const r = p.rate;
    tone(b, t, 'square', 150 * r, 0.005, 0.12, 0.07, 700);
    tone(b, t + 0.1, 'square', 150 * r, 0.005, 0.12, 0.08, 700);
    return 0.19;
  },
};

// Pomocník pre fanfáru: tón s vlastnou obálkou (vráti parameter zosilnenia)
function toneNode(b, t, type, f) {
  const o = b.osc(type, f, t);
  const g = b.gain();
  b.to(o, b.filter('lowpass', 2800, 0.5), g, b.out);
  return g.gain;
}

// ---------------------------------------------------------------- trvalé zvuky
// Slučka sa postaví raz a hrá stále; jej hlasitosť riadi `level` (0 = ticho). Vráti { out, set(level, t), extra }.

export const LOOP_RECIPES = {
  // Plameň: šum ohňa – dolná priepusť, kolísanie a jemné praskanie
  flame(b, t) {
    const n = b.noise(t);
    const lp = b.filter('lowpass', 1000, 0.6);
    const am = b.gain(0.75);
    for (const [hz, d] of [[6.3, 0.15], [9.7, 0.1]]) {
      const l = b.osc('sine', hz, t);
      const lg = b.gain(d);
      b.to(l, lg);
      lg.connect(am.gain);
    }
    b.to(n, lp, am, b.out);
    const n2 = b.noise(t, 0.7);
    const hp = b.filter('bandpass', 2800, 1.2);
    const cg = b.gain(0.5);
    const cl = b.osc('square', 17, t);
    const clg = b.gain(0.5);
    b.to(cl, clg);
    clg.connect(cg.gain);
    const c2 = b.gain(0.12);
    b.to(n2, hp, cg, c2, b.out);
    return 0.32; // hlasitosť pri úrovni 1
  },

  // Kryo lúč: vzdušné ľadové syčanie s veľmi tichým tónom (nie pískanie)
  cryo(b, t) {
    const n = b.noise(t);
    const bp = b.filter('bandpass', 4200, 4);
    const am = b.gain(0.8);
    const l = b.osc('sine', 0.9, t);
    const lg = b.gain(0.2);
    b.to(l, lg);
    lg.connect(am.gain);
    b.to(n, bp, am, b.out);
    const vib = b.osc('sine', 4.5, t);
    const vg = b.gain(6);
    b.to(vib, vg);
    for (const [f, a] of [[1175, 0.05], [1760, 0.025]]) {
      const o = b.osc('sine', f, t);
      vg.connect(o.frequency);
      const og = b.gain(a);
      b.to(o, og, b.out);
    }
    return 0.3;
  },

  // Poplach pri integrite 3 a menej: tichý pulzujúci tón
  alarm(b, t) {
    const o = b.osc('triangle', 370, t);
    const o2 = b.osc('triangle', 277, t);
    const lp = b.filter('lowpass', 900, 0.5);
    // zosilnenie 0,5 ± 0,5 (hodnota parametra + LFO) = pulz 0 až 1
    const am = b.gain(0.5);
    const l = b.osc('sine', 1.6, t);
    const lg = b.gain(0.5);
    b.to(l, lg);
    lg.connect(am.gain);
    const mix = b.gain(0.5);
    b.to(o, mix);
    b.to(o2, mix);
    b.to(mix, lp, am, b.out);
    return 0.12;
  },

  // Hukot reaktora: veľmi tichý hlboký hukot; p.detune (centy) rastie s klesajúcou integritou
  hum(b, t) {
    const lp = b.filter('lowpass', 170, 0.7);
    const sw = b.osc('sine', 0.08, t);
    const swg = b.gain(25);
    b.to(sw, swg);
    swg.connect(lp.frequency);
    const oscs = [];
    for (const [type, f, a] of [['sawtooth', 41.2, 0.5], ['sawtooth', 41.2, 0.5], ['sine', 82.4, 0.35]]) {
      const o = b.osc(type, f, t);
      const g = b.gain(a);
      b.to(o, g, lp);
      oscs.push(o);
    }
    lp.connect(b.out);
    b.detune = (cents, when) => {
      oscs[1].detune.setTargetAtTime(cents, when, 0.5);
      oscs[2].detune.setTargetAtTime(-cents * 0.5, when, 0.5);
    };
    return 0.16;
  },
};
