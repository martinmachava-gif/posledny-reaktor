// Nahrané zvuky (kapitola 14, „Nahrané zvuky (verzia 2)“): jediná tabuľka pre prípravu súborov
// (tools/zvuky-priprava.mjs), hru aj vývojovú stránku (tools/zvuky.html) + načítanie a úprava po dekódovaní.
//
// Zdroj: Kenney – Sci-Fi Sounds 1.0 (CC0). Originály ležia len lokálne v tools/kandidati/ogg/, do hry idú
// upravené MP3 v priečinku zvuky/ (mono, 44,1 kHz, 96 kb/s). Výmena nahrávky = zmena riadka nižšie
// a nové spustenie `node tools/zvuky-priprava.mjs`.
//
// Pri importe sa nič nespúšťa ani nesťahuje (Node, testy). Sťahovanie začne až createSampleBank().preload()
// v prehliadači, dekódovanie až decode(ctx) po vzniku zvukového kontextu (prvé gesto hráča).

// ---------------------------------------------------------------- tabuľka
//
// Kľúč = zvuk hry: id z CUES (krátky zvuk) alebo názov trvalého zvuku z LOOPS (loop: true).
//   file   – názov originálu (bez prípony); v hre zvuky/<file>.mp3
//   cut    – úsek originálu { start, len, fadeIn, fadeOut } v sekundách (pri príprave); bez neho celá nahrávka
//   max    – najviac sekúnd v hre (skutočný čas pri danej rýchlosti), potom krátky dobeh
//   rate   – základná rýchlosť (výška); k nej sa pridá malá náhodná zmena
//   gain   – zosilnenie v hre (nameraná zhoda hlasitosti so skladanou verziou, tools/zvuky.html → Nahrané zvuky)
//   xfade  – pri slučke: dĺžka prelínania konca do začiatku (s); slučka má dĺžku cut.len − xfade
//   kill   – zničenie stroja: veľkosť stroja → rýchlosť a trvanie (lineárne)
//   alts   – náhradné možnosti na vypočutie (len vývojová stránka); reťazec alebo { file, cut }
//   label  – názov pre vývojovú stránku a prípravu
// Gain je nameraný pre predvolenú nahrávku – po jej výmene ho treba znova zmerať (vývojová stránka ho ukáže).

const ROCKET_CUT = { start: 1.5, len: 0.4, fadeIn: 0.03, fadeOut: 0.15 };
const LOOP_CUT = { start: 1.5, len: 3.25 };

export const SAMPLES = {
  gun: {
    label: 'Guľomet', file: 'laserSmall_000', max: 0.16, gain: 0.28,
    alts: ['laserSmall_003', 'laserSmall_002', 'laserSmall_004', 'impactMetal_004', 'impactMetal_002', 'laserLarge_003'],
  },
  arc: {
    label: 'Oblúková cievka', file: 'laserSmall_001', max: 0.22, gain: 0.18,
    alts: ['laserSmall_002', 'laserRetro_003', 'laserRetro_002', 'laserRetro_004', 'forceField_002'],
  },
  acidFire: {
    label: 'Mínomet – výstrel', file: 'laserSmall_004', max: 0.3, gain: 0.42,
    alts: ['impactMetal_001', 'impactMetal_003', 'lowFrequency_explosion_001', 'laserLarge_001', 'doorClose_000'],
  },
  acidSplash: {
    label: 'Kyselina – dopad', file: 'slime_000', max: 0.4, gain: 1.17,
    alts: ['doorOpen_000', 'doorClose_002', { file: 'slime_001', cut: { start: 1.0, len: 0.45, fadeIn: 0.005, fadeOut: 0.12 } }, 'impactMetal_000'],
  },
  rocketFire: {
    label: 'Raketomet – výstrel', file: 'thrusterFire_004', cut: ROCKET_CUT, gain: 0.33,
    alts: [{ file: 'thrusterFire_000', cut: ROCKET_CUT }, 'doorOpen_001', 'laserLarge_002', 'laserLarge_004'],
  },
  boom: {
    label: 'Raketa – výbuch', file: 'explosionCrunch_001', max: 0.7, gain: 0.81,
    alts: ['explosionCrunch_000', 'explosionCrunch_002', 'explosionCrunch_003', 'lowFrequency_explosion_001'],
  },
  kill: {
    label: 'Zničenie stroja', file: 'explosionCrunch_000', gain: 0.53,
    kill: { size: [0.5, 1.8], rate: [1.5, 0.85], dur: [0.22, 0.5] },
    alts: ['explosionCrunch_002', 'impactMetal_003', 'impactMetal_000', 'lowFrequency_explosion_001'],
  },
  bossKill: {
    label: 'Zničenie bossa', file: 'explosionCrunch_004', gain: 0.8,
    alts: ['explosionCrunch_003', 'lowFrequency_explosion_000', 'explosionCrunch_001'],
  },
  strikeThermo: {
    label: 'Termo úder – dopad', file: 'explosionCrunch_003', gain: 0.96,
    alts: ['explosionCrunch_004', 'lowFrequency_explosion_000', 'explosionCrunch_001'],
  },
  strikeCryo: {
    label: 'Kryo impulz – dopad', file: 'forceField_000', rate: 1.3, gain: 0.36,
    alts: ['forceField_002', 'doorClose_001', 'lowFrequency_explosion_001', 'laserLarge_003'],
  },
  r_explosion: {
    label: 'Reakcia Výbuch', file: 'explosionCrunch_002', max: 0.6, gain: 0.96,
    alts: ['explosionCrunch_000', 'lowFrequency_explosion_001', 'impactMetal_003'],
  },
  flame: {
    label: 'Plameňomet (slučka)', loop: true, file: 'thrusterFire_001', cut: LOOP_CUT, xfade: 0.25, gain: 0.25,
    alts: ['thrusterFire_003', 'thrusterFire_000', 'thrusterFire_002', 'thrusterFire_004'].map((file) => ({ file, cut: LOOP_CUT })),
  },
  cryo: {
    label: 'Kryo lúč (slučka)', loop: true, file: 'spaceEngineSmall_001', cut: LOOP_CUT, xfade: 0.25, rate: 1.5, gain: 0.29,
    alts: ['spaceEngineSmall_003', 'engineCircular_004', 'engineCircular_003', 'computerNoise_002'].map((file) => ({ file, cut: LOOP_CUT })),
  },
};

// Cieľová špička pripravených súborov (−1 dBFS, aby MP3 neorezávalo)
export const NORMALIZE_PEAK = Math.pow(10, -1 / 20);
// Úvodné ticho: všetko pred prvou vzorkou nad touto časťou špičky (−50 dB) sa odstrihne
export const SILENCE_REL = 0.003;
// Dobeh pri strihu „najviac X s“ v hre: ~12 % dĺžky, 20–80 ms
export function cutFade(dur) {
  return Math.max(0.02, Math.min(0.08, dur * 0.12));
}

// Súbor v priečinku zvuky/ (bez prípony)
export function sampleName(spec) {
  return spec.file;
}

// Náhradné možnosti riadka ako { file, cut } (reťazec = celá nahrávka; slučka zdedí úsek riadka)
export function altSpecs(spec) {
  return (spec.alts || []).map((a) => (typeof a === 'string' ? { file: a, cut: spec.loop ? spec.cut : undefined } : a));
}

const lerp = (a, b, k) => a + (b - a) * k;

// Zničenie stroja: veľkosť (killSize 0,5–1,8) → rýchlosť prehrania a najdlhšie trvanie v skutočnom čase
export function killShape(spec, size = 1) {
  const k = spec.kill;
  const s = Math.max(k.size[0], Math.min(k.size[1], size));
  const t = (s - k.size[0]) / (k.size[1] - k.size[0]);
  return { rate: lerp(k.rate[0], k.rate[1], t), max: lerp(k.dur[0], k.dur[1], t) };
}

// Ako sa krátka nahrávka prehrá: rýchlosť, trvanie v skutočnom čase a dĺžka dobehu (0 = dohrá prirodzene).
// `bufferDur` = dĺžka nahrávky v sekundách, `rnd` = náhodná zmena výšky (p.rate).
export function playShape(spec, bufferDur, p = {}) {
  const rnd = p.rate || 1;
  let rate = (spec.rate || 1) * rnd;
  let max = spec.max || Infinity;
  if (spec.kill) {
    const k = killShape(spec, p.size || 1);
    rate = k.rate * rnd;
    max = k.max;
  }
  const natural = bufferDur / rate;
  if (natural <= max) return { rate, dur: natural, fade: 0 };
  return { rate, dur: max, fade: cutFade(max) };
}

// ---------------------------------------------------------------- úprava signálu (čisté funkcie)

function peakOf(d, from = 0, to = d.length) {
  let p = 0;
  for (let i = from; i < to; i++) {
    const a = Math.abs(d[i]);
    if (a > p) p = a;
  }
  return p;
}

// Index prvej vzorky nad `rel` × špička (úvodné ticho pred ňou)
export function leadingSilence(d, rel = SILENCE_REL) {
  const thr = peakOf(d) * rel;
  if (!(thr > 0)) return 0;
  for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > thr) return i;
  return 0;
}

// Zjemnenie začiatku / konca (polovica kosínusu)
function fadeIn(d, n) {
  n = Math.min(n, d.length);
  for (let i = 0; i < n; i++) d[i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / n);
}
function fadeOut(d, n) {
  n = Math.min(n, d.length);
  const L = d.length;
  for (let i = 0; i < n; i++) d[L - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / n);
}

// Úprava originálu pred uložením do MP3 (príprava) alebo pred vypočutím náhradnej možnosti (vývojová stránka):
// úsek alebo odstrihnutie ticha na začiatku a na konci, nábeh a dobeh, normalizácia špičky na −1 dBFS.
// `d` = mono vzorky, `sr` = vzorkovacia frekvencia, `spec` = { cut, loop }. Vráti nové Float32Array.
export function shapeClip(d, sr, spec) {
  let out;
  if (spec.cut) {
    const a = Math.max(0, Math.round(spec.cut.start * sr));
    const b = Math.min(d.length, a + Math.round(spec.cut.len * sr));
    out = Float32Array.from(d.subarray(a, b));
    if (!spec.loop) {
      fadeIn(out, Math.round((spec.cut.fadeIn || 0.003) * sr));
      fadeOut(out, Math.round((spec.cut.fadeOut || 0.02) * sr));
    }
  } else {
    const p = peakOf(d);
    let a = leadingSilence(d);
    a = Math.max(0, a - Math.round(0.0005 * sr));
    // koniec: posledná vzorka nad −60 dB špičky
    let b = d.length;
    const thr = p * 0.001;
    while (b > a + 1 && Math.abs(d[b - 1]) <= thr) b--;
    out = Float32Array.from(d.subarray(a, b));
    if (!spec.loop) {
      fadeIn(out, Math.round(0.001 * sr));
      fadeOut(out, Math.round(0.01 * sr));
    }
  }
  const p = peakOf(out);
  if (p > 0) {
    const k = NORMALIZE_PEAK / p;
    for (let i = 0; i < out.length; i++) out[i] *= k;
  }
  return out;
}

// Bezšvová slučka: koniec (xfade s za dĺžkou slučky) sa prelína do začiatku s rovnakým výkonom.
// `d` musí mať aspoň loopLen + xfade vzoriek. Vráti Float32Array dĺžky loopLen.
export function makeLoop(d, loopLen, xfade) {
  const L = Math.min(loopLen, d.length - xfade);
  const X = Math.max(0, Math.min(xfade, L));
  const out = Float32Array.from(d.subarray(0, L));
  for (let i = 0; i < X; i++) {
    const th = ((i + 0.5) / X) * (Math.PI / 2);
    out[i] = d[i] * Math.sin(th) + d[L + i] * Math.cos(th);
  }
  return out;
}

// Úprava po dekódovaní (v prehliadači): mono, bez úvodného ticha (MP3 kodér pridáva na začiatok ticho
// a prehliadače ho odstraňujú rôzne), pri slučke prelínanie spoja. Vráti Float32Array.
export function prepareData(channels, sr, spec) {
  let d = channels[0];
  if (channels.length > 1) {
    d = new Float32Array(channels[0].length);
    for (const c of channels) for (let i = 0; i < d.length; i++) d[i] += c[i] / channels.length;
  }
  let a = leadingSilence(d);
  // pri slučke stačí presne nájdený začiatok; pri krátkom zvuku 0,3 ms rezervy pred nábehom
  if (!spec.loop) a = Math.max(0, a - Math.round(0.0003 * sr));
  d = d.subarray(a);
  if (spec.loop) {
    const len = spec.cut ? spec.cut.len : d.length / sr;
    const X = Math.round((spec.xfade || 0.25) * sr);
    const L = Math.min(Math.round(len * sr) - X, d.length - X);
    return makeLoop(d, L, X);
  }
  return Float32Array.from(d);
}

// Najhlasnejšie okno (RMS, predvolene 50 ms) – porovnanie hlasitosti nahrávky so skladaným zvukom
export function loudestWindow(d, sr, win = 0.05) {
  const n = Math.max(1, Math.round(win * sr));
  if (d.length <= n) {
    let s = 0;
    for (let i = 0; i < d.length; i++) s += d[i] * d[i];
    return Math.sqrt(s / Math.max(1, d.length));
  }
  let s = 0;
  for (let i = 0; i < n; i++) s += d[i] * d[i];
  let best = s;
  for (let i = n; i < d.length; i++) {
    s += d[i] * d[i] - d[i - n] * d[i - n];
    if (s > best) best = s;
  }
  return Math.sqrt(Math.max(0, best) / n);
}

export function rmsOf(d, from = 0, to = d.length) {
  let s = 0;
  for (let i = from; i < to; i++) s += d[i] * d[i];
  return Math.sqrt(s / Math.max(1, to - from));
}

// ---------------------------------------------------------------- načítanie v prehliadači

// Dekódovanie: nový tvar (Promise) aj starší s callbackmi (Safari)
export function decodeAudio(ctx, ab) {
  return new Promise((resolve, reject) => {
    let pr;
    try {
      pr = ctx.decodeAudioData(ab, resolve, reject);
    } catch (err) {
      reject(err);
      return;
    }
    if (pr && typeof pr.then === 'function') pr.then(resolve, reject);
  });
}

// Z dekódovaného AudioBufferu spraví upravený mono buffer pre hru
export function prepareBuffer(ctx, decoded, spec) {
  const ch = [];
  for (let c = 0; c < decoded.numberOfChannels; c++) ch.push(decoded.getChannelData(c));
  const d = prepareData(ch, decoded.sampleRate, spec);
  const buf = ctx.createBuffer(1, Math.max(1, d.length), decoded.sampleRate);
  buf.getChannelData(0).set(d);
  return buf;
}

export function sampleUrl(spec, base = new URL('../../zvuky/', import.meta.url)) {
  return new URL(sampleName(spec) + '.mp3', base).href;
}

// Zásobník nahrávok: preload() stiahne súbory (hneď po otvorení stránky), decode(ctx) ich po vzniku
// kontextu dekóduje a upraví. get(id) vráti { buffer, spec } alebo null (vtedy hrá skladaný zvuk).
// Žiadna metóda nevyhodí výnimku ani nečaká – chýbajúci súbor znamená len skladaný zvuk.
export function createSampleBank(opts = {}) {
  const table = opts.table || SAMPLES;
  const fetchFn = opts.fetch || (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);
  const base = opts.base || null;
  const raw = {}; // id → Promise<ArrayBuffer | null>
  const ready = {}; // id → { buffer, spec }
  const failed = {};
  let decoding = null;
  const listeners = new Set();

  function preload() {
    if (!fetchFn) return;
    for (const id in table) {
      if (raw[id]) continue;
      const spec = table[id];
      let url;
      try {
        url = base ? new URL(sampleName(spec) + '.mp3', base).href : sampleUrl(spec);
      } catch {
        failed[id] = true;
        continue;
      }
      raw[id] = Promise.resolve()
        .then(() => fetchFn(url))
        .then((r) => {
          if (!r || !r.ok) throw new Error('súbor ' + url);
          return r.arrayBuffer();
        })
        .catch(() => {
          failed[id] = true;
          return null;
        });
    }
  }

  // Dekóduje všetko stiahnuté (raz). Vráti Promise, ktorý sa vždy splní (nikdy nezlyhá).
  function decode(ctx) {
    if (decoding) return decoding;
    if (!ctx || typeof ctx.decodeAudioData !== 'function' || typeof ctx.createBuffer !== 'function') {
      return Promise.resolve();
    }
    preload();
    const jobs = [];
    for (const id in raw) {
      const spec = table[id];
      jobs.push(raw[id]
        .then((ab) => (ab ? decodeAudio(ctx, ab) : null))
        .then((decoded) => {
          if (!decoded) return;
          ready[id] = { buffer: prepareBuffer(ctx, decoded, spec), spec };
          for (const fn of listeners) {
            try { fn(id); } catch { /* nič */ }
          }
        })
        .catch(() => {
          failed[id] = true;
        }));
    }
    decoding = Promise.all(jobs).then(() => undefined, () => undefined);
    return decoding;
  }

  return {
    preload,
    decode,
    get(id) {
      return ready[id] || null;
    },
    has(id) {
      return !!ready[id];
    },
    // stav pre vývojovú stránku a overenie
    status() {
      const o = {};
      for (const id in table) o[id] = ready[id] ? 'ok' : failed[id] ? 'chyba' : raw[id] ? 'čaká' : 'nie';
      return o;
    },
    onReady(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    table,
  };
}
