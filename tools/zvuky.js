// Vývojová stránka zvukov: prehratie každého zvuku, výber nahrávok, overenie cez OfflineAudioContext a test mixu
// v ťažkej scéne. Pre ovládač bezhlavého prehliadača sú funkcie aj na window.__zvuky (renderAll, mixTest,
// chainPeaks, measureSamples, loopSeams).

import { CUES, LOOPS, cueForEvent, createWatcher } from '../js/audio/cues.js';
import { RECIPES, LOOP_RECIPES, createVoice } from '../js/audio/synth.js';
import { createMixer, playSample } from '../js/audio/mixer.js';
import {
  SAMPLES, createSampleBank, altSpecs, shapeClip, prepareData, decodeAudio, loudestWindow, rmsOf, playShape,
  sampleName, sampleUrl,
} from '../js/audio/samples.js';
import { TOWERS } from '../js/data/towers.js';
import { VOLUME_GAIN } from '../js/audio/settings.js';
import { createGame, isOver, strikeReady, applyAction } from '../js/sim/game.js';
import { DT } from '../js/data/config.js';
import { MAP_W } from '../js/sim/map.js';
import { makeBot, playLevel } from './bots.mjs';

const NAMES = {
  gun: 'Guľomet – výstrel', arc: 'Oblúková cievka – výboj', acidFire: 'Kyselinový mínomet – výstrel',
  acidSplash: 'Kyselina – dopad', rocketFire: 'Raketomet – výstrel', boom: 'Raketa – výbuch',
  kill: 'Zničenie stroja', shieldHit: 'Zásah do štítu', armorBreak: 'Opadnutie panciera', spawn: 'Boss vypustil stroje',
  shift: 'Jadro roja – zmena tienenia', pulse: 'Rušička – impulz', shatter: 'Krehký stroj praskol',
  bossArrive: 'Príchod bossa', bossKill: 'Zničenie bossa',
  r_shock: 'Reakcia: Tepelný šok', r_explosion: 'Reakcia: Výbuch', r_plasma: 'Reakcia: Plazma',
  r_superconductor: 'Reakcia: Supravodič', r_brittle: 'Reakcia: Krehkosť', r_corrosion: 'Reakcia: Korózia',
  chargeThermo: 'Termo úder – nabitie', chargeCryo: 'Kryo impulz – nabitie', strikeThermo: 'Termo úder – dopad',
  strikeCryo: 'Kryo impulz – dopad', strikeReady: 'Zásah je nabitý', leak: 'Únik do reaktora',
  waveStart: 'Začiatok vlny', waveEnd: 'Koniec vlny', tick: 'Odpočet – tiknutie', win: 'Výhra – fanfára',
  star: 'Hviezdička', lose: 'Prehra', uiOpen: 'Ponuka – otvorenie', uiBuild: 'Postavenie veže',
  uiUpgrade: 'Vylepšenie', uiSell: 'Predaj', uiRefund: 'Vrátenie', uiDeny: 'Nedá sa (málo kreditov)',
  'loop:flame': 'Plameňomet (trvalý)', 'loop:cryo': 'Kryo lúč (trvalý)', 'loop:alarm': 'Poplach pri integrite ≤ 3 (trvalý)',
  'loop:hum': 'Hukot reaktora (podklad)',
};
// Parametre pre ukážku (veľkosť stroja, sila úniku…)
const DEMO_P = { kill: { size: 1 }, leak: { power: 2 }, star: { i: 0 }, tick: { n: 3 } };
const VARIANTS = [
  ['kill', { size: 0.55 }, 'kill (roj)'], ['kill', { size: 1.5 }, 'kill (tank)'], ['kill', { size: 1.8 }, 'kill (materská loď)'],
  ['leak', { power: 1 }, 'leak (1)'], ['leak', { power: 3 }, 'leak (3)'], ['tick', { n: 1 }, 'tick (posledné)'],
  ['star', { i: 2 }, 'star (3.)'],
];
const LOOP_LEN = 2.0;
const SR = 44100;

const $ = (id) => document.getElementById(id);
let ctx = null;
let mixer = null;
let synthMixer = null;
let mixBuffer = null;

// Nahrávky hry (zvuky/*.mp3) – na tejto stránke sa dekódujú hneď (OfflineAudioContext nepotrebuje gesto)
const bank = createSampleBank();
bank.preload();
const decodeCtx = new OfflineAudioContext(1, 1, SR);
const bankReady = bank.decode(decodeCtx);
// Zvuk hry, ktorý má nahrávku (id z CUES alebo 'loop:flame' / 'loop:cryo')
const sampledKey = (key) => {
  const id = key.startsWith('loop:') ? key.slice(5) : key.split('|')[0];
  return SAMPLES[id] ? id : null;
};

function live() {
  if (!ctx) {
    ctx = new AudioContext();
    mixer = createMixer(ctx, { mapW: MAP_W, volume: VOLUME_GAIN[$('vol').value], samples: bank });
    synthMixer = createMixer(ctx, { mapW: MAP_W, volume: VOLUME_GAIN[$('vol').value] });
  }
  if (ctx.state !== 'running') ctx.resume();
  mixer.setVolume(VOLUME_GAIN[$('vol').value]);
  synthMixer.setVolume(VOLUME_GAIN[$('vol').value]);
  return mixer;
}

function panX() {
  const v = $('pan').value;
  return v === '' ? null : Number(v);
}

// synth = pôvodný skladaný zvuk (aj pri zvukoch, ktoré majú v hre nahrávku)
function playOne(key, synth = false) {
  live();
  const m = synth ? synthMixer : mixer;
  const t = ctx.currentTime + 0.03;
  if (key.startsWith('loop:')) {
    const name = key.slice(5);
    m.setLoop(name, 1, t, name === 'hum' ? 3 : undefined);
    setTimeout(() => m.setLoop(name, 0), 1500);
    return 1.8;
  }
  const [id, p] = key.includes('|') ? [key.split('|')[0], JSON.parse(key.split('|')[1])] : [key, DEMO_P[key] || null];
  // na stránke bez limitov opakovania (rýchle klikanie)
  m.limiter.reset();
  m.play(id, panX(), p, t);
  return 0;
}

function layerOf(key) {
  if (key.startsWith('loop:')) return 'L';
  return CUES[key.split('|')[0]].layer;
}

function allKeys() {
  const keys = Object.keys(CUES);
  for (const [id, p, ] of VARIANTS) keys.push(id + '|' + JSON.stringify(p));
  for (const l of LOOPS) keys.push('loop:' + l);
  return keys;
}
function nameOf(key) {
  if (NAMES[key]) return NAMES[key];
  const v = VARIANTS.find(([id, p]) => id + '|' + JSON.stringify(p) === key);
  return v ? NAMES[v[0]] + ' – ' + v[2].replace(/^.*\(/, '(') : key;
}

function renderList() {
  const box = $('list');
  const groups = [
    ['Veže', ['gun', 'arc', 'acidFire', 'acidSplash', 'rocketFire', 'boom', 'loop:flame', 'loop:cryo']],
    ['Stroje', ['kill', ...VARIANTS.filter((v) => v[0] === 'kill').map((v) => v[0] + '|' + JSON.stringify(v[1])), 'shieldHit', 'armorBreak', 'spawn', 'shift', 'pulse', 'shatter', 'bossArrive', 'bossKill']],
    ['Reakcie', ['r_shock', 'r_explosion', 'r_plasma', 'r_superconductor', 'r_brittle', 'r_corrosion']],
    ['Orbitálne zásahy', ['chargeThermo', 'strikeThermo', 'chargeCryo', 'strikeCryo', 'strikeReady']],
    ['Reaktor a vlny', ['leak', 'leak|{"power":1}', 'leak|{"power":3}', 'loop:alarm', 'loop:hum', 'waveStart', 'tick', 'tick|{"n":1}', 'waveEnd']],
    ['Koniec levelu', ['win', 'star', 'star|{"i":2}', 'lose']],
    ['Rozhranie', ['uiOpen', 'uiBuild', 'uiUpgrade', 'uiSell', 'uiRefund', 'uiDeny']],
  ];
  for (const [title, keys] of groups) {
    const h = document.createElement('h2');
    h.textContent = title;
    box.append(h);
    const g = document.createElement('div');
    g.className = 'grid';
    for (const key of keys) {
      const row = document.createElement('div');
      row.className = 'snd';
      const b = document.createElement('button');
      b.textContent = '▶';
      b.title = 'Prehrať';
      b.dataset.key = key;
      b.addEventListener('click', () => playOne(key));
      const n = document.createElement('div');
      n.className = 'n';
      n.innerHTML = `<span></span><span class="id"></span>`;
      n.children[0].textContent = nameOf(key);
      n.children[1].textContent = key;
      const l = document.createElement('span');
      const lay = layerOf(key);
      l.className = 'lay ' + lay;
      l.textContent = lay === 'L' ? 'trvalý' : 'vrstva ' + lay;
      row.append(b, n);
      // zvuk s nahrávkou: ▶ hrá ako hra (nahrávku), druhé tlačidlo pôvodný skladaný
      if (sampledKey(key)) {
        b.title = 'Prehrať ako v hre (nahrávka ' + SAMPLES[sampledKey(key)].file + ')';
        n.children[0].textContent += ' · nahrávka';
        const sb = document.createElement('button');
        sb.textContent = 'pôvodný skladaný';
        sb.className = 'small';
        sb.dataset.synth = key;
        sb.addEventListener('click', () => playOne(key, true));
        row.append(sb);
      }
      row.append(l);
      g.append(row);
    }
    box.append(g);
  }
}

let seqTimer = 0;
$('all').addEventListener('click', () => {
  clearTimeout(seqTimer);
  const keys = allKeys();
  let i = 0;
  const next = () => {
    if (i >= keys.length) return;
    const key = keys[i++];
    const extra = playOne(key);
    seqTimer = setTimeout(next, 900 + extra * 1000);
  };
  next();
});
$('stop').addEventListener('click', () => {
  clearTimeout(seqTimer);
  if (ctx) ctx.close();
  ctx = null;
  mixer = null;
});

// ---------------------------------------------------------------- overenie jednotlivých zvukov

const T0 = 0.01;

async function renderKey(key) {
  if (key.startsWith('loop:')) {
    const name = key.slice(5);
    const off = new OfflineAudioContext(1, Math.ceil(SR * (LOOP_LEN + 0.6)), SR);
    const g = off.createGain();
    g.gain.value = 0;
    g.connect(off.destination);
    const b = createVoice(off, g);
    const full = LOOP_RECIPES[name](b, 0);
    if (b.detune) b.detune(3, 0);
    // rovnaké nábehy a dobehy ako v mixe (setTargetAtTime 0,04 s / 0,12 s)
    g.gain.setTargetAtTime(full, T0, 0.04);
    g.gain.setTargetAtTime(0, T0 + LOOP_LEN - 0.6, 0.12);
    b.finish(LOOP_LEN + 0.5);
    const buf = await off.startRendering();
    return analyze(buf, T0, LOOP_LEN, true);
  }
  const [id, p] = key.includes('|') ? [key.split('|')[0], JSON.parse(key.split('|')[1])] : [key, DEMO_P[key] || null];
  const off = new OfflineAudioContext(1, Math.ceil(SR * 2.6), SR);
  const g = off.createGain();
  g.connect(off.destination);
  const b = createVoice(off, g);
  const dur = RECIPES[id](b, T0, Object.assign({ rate: 1 }, p || {}));
  b.finish(T0 + dur + 0.02);
  const buf = await off.startRendering();
  return analyze(buf, T0, dur, false);
}

function analyze(buf, t0, dur, loop) {
  const d = buf.getChannelData(0);
  const i0 = Math.round(t0 * SR);
  const iEnd = Math.min(d.length, Math.round((t0 + dur) * SR));
  let peak = 0;
  let sum = 0;
  let last = 0;
  for (let i = 0; i < d.length; i++) {
    const a = Math.abs(d[i]);
    if (a > peak) peak = a;
  }
  for (let i = i0; i < iEnd; i++) sum += d[i] * d[i];
  for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > peak * 0.001) last = i;
  let head = 0;
  for (let i = i0; i < i0 + Math.round(0.00025 * SR); i++) head = Math.max(head, Math.abs(d[i]));
  let pre = 0;
  for (let i = 0; i < i0; i++) pre = Math.max(pre, Math.abs(d[i]));
  // koniec: všetko po deklarovanom konci receptu (u slučky po 0,6 s dobehu)
  let tail = 0;
  const tailFrom = loop ? Math.round((t0 + dur + 0.25) * SR) : iEnd;
  for (let i = tailFrom; i < d.length; i++) tail = Math.max(tail, Math.abs(d[i]));
  const rms = Math.sqrt(sum / Math.max(1, iEnd - i0));
  return {
    dur, audible: (last - i0) / SR, peak, rms,
    head: peak ? head / peak : 0, tail: peak ? tail / peak : 0, pre,
  };
}

async function renderAll() {
  const rows = [];
  for (const key of allKeys()) {
    const r = await renderKey(key);
    const ok = r.peak > 0.01 && r.peak < 1 && r.head < 0.25 && r.tail < 0.01 && r.pre === 0 && r.audible <= r.dur + (key.startsWith('loop:') ? 0.4 : 0.03);
    rows.push(Object.assign({ key, name: nameOf(key), layer: layerOf(key), ok }, r));
  }
  return rows;
}

const f2 = (v) => v.toFixed(2).replace('.', ',');
const f3 = (v) => v.toFixed(3).replace('.', ',');
const pc = (v) => (v * 100).toFixed(1).replace('.', ',') + ' %';

$('check').addEventListener('click', async () => {
  $('table').textContent = 'Renderujem…';
  const rows = await renderAll();
  const t = document.createElement('table');
  t.innerHTML = '<tr><th>Zvuk</th><th>Vrstva</th><th>Trvanie s</th><th>Počuť s</th><th>Špička</th><th>RMS</th><th>Začiatok</th><th>Koniec</th><th>Stav</th></tr>';
  for (const r of rows) {
    const tr = document.createElement('tr');
    const cells = [r.name, r.layer, f2(r.dur), f2(r.audible), f3(r.peak), f3(r.rms), pc(r.head), pc(r.tail), r.ok ? 'OK' : 'POZOR'];
    cells.forEach((c, i) => {
      const td = document.createElement('td');
      td.textContent = c;
      if (i === 8) td.className = r.ok ? 'ok' : 'bad';
      tr.append(td);
    });
    t.append(tr);
  }
  $('table').replaceChildren(t);
});

// ---------------------------------------------------------------- test mixu v ťažkej scéne

// Level 10: rozumný bot dohrá po zadanú vlnu (bez zvuku), vráti stav a bota
function prepareScene(levelId = 10, untilWave = null) {
  const state = createGame(levelId, 'normal');
  const bot = makeBot('smart', 0, levelId, 'normal');
  const target = untilWave || state._level.waves - 1;
  let guard = 0;
  while (state.wave < target && !isOver(state) && guard++ < 2000) {
    playLevel(levelId, 'normal', 'smart', 0, { state, bot, maxTicks: 30 });
  }
  return { state, bot };
}

// Prehrá `seconds` skutočného času pri rýchlosti `speed` do OfflineAudioContext (60 snímok/s ako hra)
async function mixRun(speed, seconds, opts = {}) {
  await bankReady;
  const levelId = opts.level || 10;
  const { state, bot } = prepareScene(levelId, opts.untilWave);
  // záťaž: celá mapa sa zastavia všetkými druhmi veží na úrovni 3 (bot potom len používa zásahy a vlny)
  if (opts.stress) {
    state.credits += 50000;
    for (const t of state.towers.slice()) applyAction(state, { type: 'sell', id: t.id });
    const order = ['gun', 'arc', 'flame', 'cryo', 'gun', 'acid', 'rocket', 'arc', 'gun', 'flame', 'amp'];
    let k = 0;
    for (const c of state._m.buildCells) {
      const r = applyAction(state, { type: 'build', tower: order[k % order.length], cx: c.cx, cy: c.cy });
      if (r.ok) {
        k++;
        const t = state.towers[state.towers.length - 1];
        applyAction(state, { type: 'upgrade', id: t.id });
        applyAction(state, { type: 'upgrade', id: t.id });
      }
    }
  }
  const startWave = state.wave;
  const captured = [];
  const evArr = [];
  evArr.push = function (e) {
    captured.push(e);
    return Array.prototype.push.call(this, e);
  };
  state.events = evArr;
  const off = new OfflineAudioContext(2, Math.ceil(SR * (seconds + 2.5)), SR);
  const useSamples = opts.samples !== false;
  const mix = createMixer(off, { mapW: MAP_W, volume: VOLUME_GAIN.loud, samples: useSamples ? bank : null });
  const watcher = createWatcher();
  const out = [];
  const FPS = 60;
  let acc = 0;
  let maxVoices = 0;
  let maxShort = 0;
  let attempts = 0;
  let played = 0;
  const bySound = {};
  const voicesAt = [];
  let maxPerSecond = 0;
  let secPlayed = 0;
  let enemiesMax = 0;
  let towers = 0;
  for (let f = 0; f < seconds * FPS; f++) {
    const now = 0.05 + f / FPS;
    acc += speed / FPS;
    let n = 0;
    while (acc >= DT) {
      acc -= DT;
      n++;
    }
    if (n > 0 && !isOver(state)) playLevel(levelId, 'normal', 'smart', 0, { state, bot, maxTicks: n });
    const cues = [];
    for (const ev of captured) {
      const c = cueForEvent(ev);
      if (c) cues.push(c);
      if (ev.type === 'gameOver') cues.push(null);
    }
    captured.length = 0;
    out.length = 0;
    const lv = watcher.scan(state, now, out, strikeReady);
    for (const c of out) cues.push(c);
    for (const c of cues) {
      if (!c) continue;
      attempts++;
      if (mix.play(c.id, c.x, c.p, now)) {
        played++;
        secPlayed++;
        bySound[c.id] = (bySound[c.id] || 0) + 1;
      }
    }
    mix.setLoop('flame', lv.flame, now);
    mix.setLoop('cryo', lv.cryo, now);
    mix.setLoop('alarm', lv.alarm, now);
    mix.setLoop('hum', 1, now, 3 + Math.max(0, 10 - state.integrity) * 3);
    const v = mix.voices(now);
    const vs = mix.limiter.active(now);
    if (v > maxVoices) maxVoices = v;
    if (vs > maxShort) maxShort = vs;
    if (f % 30 === 0) voicesAt.push(v);
    if ((f + 1) % FPS === 0) {
      maxPerSecond = Math.max(maxPerSecond, secPlayed);
      secPlayed = 0;
    }
    enemiesMax = Math.max(enemiesMax, state.enemies.length);
    towers = state.towers.length;
  }
  mix.silenceLoops(0.05 + seconds);
  const buf = await off.startRendering();
  let peak = 0;
  let clip = 0;
  let sum = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) {
      const a = Math.abs(d[i]);
      if (a > peak) peak = a;
      if (a >= 0.99) clip++;
      sum += d[i] * d[i];
    }
  }
  return {
    speed, seconds, level: levelId, stress: !!opts.stress, towerTypes: countTypes(state), startWave, endWave: state.wave, waves: state._level.waves, towers, enemiesMax,
    attempts, played, rejected: attempts - played, maxVoices, maxShort, maxPerSecond,
    peak, clip, rms: Math.sqrt(sum / (buf.length * buf.numberOfChannels)), bySound, voicesAt, buf,
    integrity: state.integrity, over: isOver(state),
    samples: useSamples ? Object.keys(SAMPLES).filter((id) => bank.has(id)).length : 0,
  };
}

function countTypes(state) {
  const o = {};
  for (const t of state.towers) o[t.type] = (o[t.type] || 0) + 1;
  return o;
}

// samples = false → len skladané zvuky (porovnanie s verziou pred nahrávkami)
async function mixTest(seconds = 30, samples = true) {
  const fast = await mixRun(3, seconds, { stress: true, samples });
  const slow = await mixRun(1, seconds, { stress: true, samples });
  const normal = await mixRun(3, seconds, { samples });
  return { fast, slow, normal };
}

function describe(r) {
  const top = Object.entries(r.bySound).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k} ${v}`).join(', ');
  const types = r.towerTypes ? ' (' + Object.entries(r.towerTypes).map(([k, v]) => `${k} ${v}`).join(', ') + ')' : '';
  const smp = r.samples ? `nahrávky ${r.samples}/${Object.keys(SAMPLES).length}` : 'len skladané zvuky';
  return `${r.stress ? 'ZÁŤAŽ – ' : 'Bot bez pomoci – '}${smp}, rýchlosť ×${r.speed}, ${r.seconds} s skutočného času, level ${r.level} vlny ${r.startWave}→${r.endWave} z ${r.waves}, ` +
    `veží ${r.towers}${types}, najviac strojov naraz ${r.enemiesMax}\n` +
    `  pokusov o zvuk ${r.attempts}, zahraných ${r.played} (${(r.played / r.seconds).toFixed(1)}/s, najviac ${r.maxPerSecond} za sekundu), odmietnutých ${r.rejected}\n` +
    `  najviac hlasov naraz ${r.maxVoices} (krátkych ${r.maxShort} + trvalé), špička po kompresore ${r.peak.toFixed(3)}, ` +
    `vzoriek ≥ 0,99: ${r.clip}, RMS ${r.rms.toFixed(3)}\n  najčastejšie: ${top}`;
}

$('mix').addEventListener('click', async () => {
  $('mixout').textContent = 'Počítam (môže to chvíľu trvať)…';
  const r = await mixTest();
  mixBuffer = r.fast.buf;
  $('mixplay').disabled = false;
  $('mixout').textContent = describe(r.fast) + '\n\n' + describe(r.slow) + '\n\n' + describe(r.normal);
});
$('mixplay').addEventListener('click', () => {
  if (!mixBuffer) return;
  live();
  const s = ctx.createBufferSource();
  s.buffer = mixBuffer;
  s.connect(ctx.destination);
  s.start();
});

renderList();

// Špička najhlasnejších zvukov cez celý reťazec (vrstva → kompresor → hlasitosť), aj viac naraz
async function chainPeaks(volume = 'loud', samples = true) {
  await bankReady;
  const res = [];
  const sets = [['strikeThermo'], ['bossKill'], ['leak'], ['boom'], ['r_explosion'],
    ['strikeThermo', 'bossKill', 'r_explosion', 'boom', 'leak', 'kill', 'gun', 'r_shock']];
  for (const set of sets) {
    const off = new OfflineAudioContext(2, SR * 3, SR);
    const mix = createMixer(off, { mapW: MAP_W, volume: VOLUME_GAIN[volume], samples: samples ? bank : null });
    for (const id of set) mix.play(id, 5, id === 'leak' ? { power: 3 } : null, 0.05);
    const buf = await off.startRendering();
    let peak = 0;
    let sum = 0;
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < d.length; i++) { peak = Math.max(peak, Math.abs(d[i])); sum += d[i] * d[i]; }
    }
    res.push({ set: set.join(' + '), peak, rms: Math.sqrt(sum / (buf.length * 2)) });
  }
  return res;
}

window.__zvuky = {
  chainPeaks,
  renderAll: async () => (await renderAll()).map((r) => ({
    key: r.key, name: r.name, layer: r.layer, dur: r.dur, audible: r.audible, peak: r.peak, rms: r.rms,
    head: r.head, tail: r.tail, pre: r.pre, ok: r.ok,
  })),
  measureSamples: () => measureSamples(),
  loopSeams: () => loopSeams(),
  status: async () => { await bankReady; return bank.status(); },
  mixTest: async (seconds = 30, samples = true) => {
    const r = await mixTest(seconds, samples);
    const strip = (x) => { const o = Object.assign({}, x); delete o.buf; return o; };
    return {
      fast: strip(r.fast), slow: strip(r.slow), normal: strip(r.normal),
      text: describe(r.fast) + '\n\n' + describe(r.slow) + '\n\n' + describe(r.normal),
    };
  },
};

// ---------------------------------------------------------------- nahrané zvuky: výber

// Tempo veže pre „dávku“ výstrelov
const BURST = {
  gun: { interval: TOWERS.gun.interval, n: 8 },
  arc: { interval: TOWERS.arc.interval, n: 7 },
  acidFire: { interval: TOWERS.acid.interval, n: 6 },
  rocketFire: { interval: TOWERS.rocket.interval, n: 6 },
};
const ALT_DIR = new URL('kandidati/mp3/', import.meta.url);
const altCache = new Map();

function monoOf(buf) {
  if (buf.numberOfChannels === 1) return buf.getChannelData(0);
  const d = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const x = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) d[i] += x[i] / buf.numberOfChannels;
  }
  return d;
}

// Hlasitosť nahrávky tak, ako zaznie: krátky zvuk = najhlasnejších 50 ms z prehranej časti, slučka = RMS
function loudnessOf(smp) {
  const d = smp.buffer.getChannelData(0);
  if (smp.spec.loop) return rmsOf(d);
  const sh = playShape(smp.spec, smp.buffer.duration, { rate: 1, size: 1 });
  const n = Math.min(d.length, Math.round(sh.dur * sh.rate * smp.buffer.sampleRate));
  return loudestWindow(d.subarray(0, n), smp.buffer.sampleRate);
}

// Náhradná možnosť: originál z kandidati/mp3 s rovnakou úpravou ako v príprave a v hre;
// zosilnenie sa dorovná na rovnakú hlasitosť ako predvolená nahrávka
function prepareAlt(id, alt) {
  const key = id + '|' + alt.file + '|' + JSON.stringify(alt.cut || null);
  if (!altCache.has(key)) {
    altCache.set(key, (async () => {
      await bankReady;
      const def = bank.get(id);
      const spec = SAMPLES[id];
      const r = await fetch(new URL(alt.file + '.mp3', ALT_DIR));
      if (!r.ok) throw new Error('chýba ' + alt.file);
      const dec = await decodeAudio(decodeCtx, await r.arrayBuffer());
      const sr = dec.sampleRate;
      const altSpec = Object.assign({}, spec, { file: alt.file, cut: alt.cut });
      const shaped = shapeClip(monoOf(dec), sr, altSpec);
      const data = prepareData([shaped], sr, altSpec);
      const buffer = decodeCtx.createBuffer(1, data.length, sr);
      buffer.getChannelData(0).set(data);
      const smp = { buffer, spec: altSpec };
      altSpec.gain = 1;
      const k = def ? loudnessOf(def) / loudnessOf(smp) : 1;
      altSpec.gain = (spec.gain || 1) * k;
      return smp;
    })());
  }
  return altCache.get(key);
}

// Prehrá jednu možnosť: smp = null → pôvodný skladaný. burst = séria výstrelov v tempe veže.
function audition(id, smp, burst = false) {
  live();
  const m = createMixer(ctx, { mapW: MAP_W, volume: VOLUME_GAIN[$('vol').value], samples: { get: (k) => (k === id ? smp : null) } });
  const t = ctx.currentTime + 0.05;
  if (SAMPLES[id].loop) {
    m.setLoop(id, 1, t);
    setTimeout(() => m.setLoop(id, 0), 3000);
    return;
  }
  const p = id === 'kill' ? { size: 1 } : null;
  if (!burst) {
    m.play(id, panX(), p, t);
    return;
  }
  const b = BURST[id];
  for (let i = 0; i < b.n; i++) m.play(id, panX(), p, t + i * b.interval);
}

async function renderSamplePicker() {
  const box = $('samples');
  await bankReady;
  // náhradné možnosti sú len lokálne (tools/kandidati/ je v .gitignore)
  let altsOk = false;
  try {
    const r = await fetch(new URL(altSpecs(SAMPLES.gun)[0].file + '.mp3', ALT_DIR), { method: 'HEAD' });
    altsOk = r.ok;
  } catch { /* nie sú */ }
  $('smpnote').textContent = altsOk
    ? 'Náhradné možnosti sa čítajú z tools/kandidati/mp3/ a hrajú s rovnakou úpravou ako v hre (strih, rýchlosť); ' +
      'zosilnenie je dorovnané na hlasitosť predvolenej nahrávky.'
    : 'Náhradné možnosti tu nie sú (priečinok tools/kandidati/ je len lokálne – po spustení node tools/zvuky-priprava.mjs). ' +
      'Dajú sa vypočuť len predvolené nahrávky.';
  for (const [id, spec] of Object.entries(SAMPLES)) {
    const row = document.createElement('div');
    row.className = 'pick';
    const h = document.createElement('div');
    h.className = 'ph';
    const extra = [spec.max ? `najviac ${String(spec.max).replace('.', ',')} s` : '', spec.rate ? `rýchlosť ${String(spec.rate).replace('.', ',')}` : '',
      spec.kill ? 'rýchlosť 1,5–0,85 podľa veľkosti' : '', spec.cut ? `úsek ${String(spec.cut.len).replace('.', ',')} s` : '',
      spec.loop ? 'slučka, prehrá ~3 s' : ''].filter(Boolean).join(', ');
    h.innerHTML = '<b></b> <span class="id"></span>';
    h.children[0].textContent = spec.label;
    h.children[1].textContent = `${spec.loop ? 'loop:' : ''}${id}${extra ? ' · ' + extra : ''}`;
    row.append(h);
    const opts = document.createElement('div');
    opts.className = 'opts';
    const addOpt = (label, cls, getSmp) => {
      const wrap = document.createElement('span');
      wrap.className = 'opt';
      const b = document.createElement('button');
      b.textContent = '▶ ' + label;
      if (cls) b.className = cls;
      b.dataset.pick = id + ':' + label;
      b.addEventListener('click', async () => {
        try {
          audition(id, await getSmp());
        } catch (err) {
          b.textContent = '✕ ' + label;
          b.title = String(err && err.message);
        }
      });
      wrap.append(b);
      if (BURST[id]) {
        const bb = document.createElement('button');
        bb.textContent = 'dávka';
        bb.className = 'small';
        bb.title = `${BURST[id].n} výstrelov po ${String(BURST[id].interval).replace('.', ',')} s – ${label}`;
        bb.addEventListener('click', async () => {
          try { audition(id, await getSmp(), true); } catch { /* nič */ }
        });
        wrap.append(bb);
      }
      opts.append(wrap);
    };
    const def = bank.get(id);
    if (def) addOpt(spec.file + ' (predvolená)', 'main', () => def);
    else addOpt(spec.file + ' – súbor v zvuky/ chýba', '', () => { throw new Error('chýba zvuky/' + sampleName(spec) + '.mp3'); });
    addOpt('pôvodný skladaný', 'synth', () => null);
    if (altsOk) {
      for (const alt of altSpecs(spec)) {
        const cut = alt.cut && !spec.loop ? ' (úsek)' : '';
        addOpt(alt.file + cut, '', () => prepareAlt(id, alt));
      }
    }
    row.append(opts);
    box.append(row);
  }
}

// ---------------------------------------------------------------- nahrané zvuky: meranie

async function renderMono(len, build) {
  const off = new OfflineAudioContext(1, Math.ceil(SR * len), SR);
  const g = off.createGain();
  g.connect(off.destination);
  build(off, g);
  return (await off.startRendering()).getChannelData(0);
}

// Hlasitosť nahrávky voči skladanému zvuku toho istého mena (najhlasnejších 50 ms, slučky RMS),
// odporúčané zosilnenie, oneskorenie začiatku (prvá vzorka nad 10 % špičky), trvanie a veľkosť súboru
async function measureSamples() {
  await bankReady;
  const rows = [];
  for (const [id, spec] of Object.entries(SAMPLES)) {
    const smp = bank.get(id);
    let kB = null;
    try {
      const r = await fetch(sampleUrl(spec));
      if (r.ok) kB = (await r.arrayBuffer()).byteLength / 1024;
    } catch { /* nič */ }
    if (!smp) {
      rows.push({ id, file: spec.file, missing: true, kB });
      continue;
    }
    const unit = { buffer: smp.buffer, spec: Object.assign({}, spec, { gain: 1 }) };
    if (spec.loop) {
      const synth = await renderMono(2.6, (off, g) => {
        const b = createVoice(off, g);
        g.gain.value = LOOP_RECIPES[id](b, 0);
        b.finish(2.6);
      });
      const rec = await renderMono(2.6, (off, g) => {
        const b = createVoice(off, g);
        b.sample(smp.buffer, 0, spec.rate || 1, true).connect(g);
        b.finish(2.6);
      });
      const a = rmsOf(synth, SR * 0.4, SR * 2.4);
      const c = rmsOf(rec, SR * 0.4, SR * 2.4);
      rows.push({
        id, file: spec.file, kB, loop: true, rate: spec.rate || 1, gain: spec.gain, dur: smp.buffer.duration / (spec.rate || 1),
        rec: c, synth: a, suggest: a / c, diffDb: 20 * Math.log10((spec.gain * c) / a), latencyMs: 0,
      });
      continue;
    }
    const p = { rate: 1, size: 1 };
    const synth = await renderMono(2.6, (off, g) => {
      const b = createVoice(off, g);
      const dur = RECIPES[id](b, T0, Object.assign({}, DEMO_P[id] || {}, p));
      b.finish(T0 + dur + 0.02);
    });
    let dur = 0;
    const rec = await renderMono(2.6, (off, g) => {
      const b = createVoice(off, g);
      dur = playSample(b, T0, unit, p);
      b.finish(T0 + dur + 0.02);
    });
    const a = loudestWindow(synth, SR);
    const c = loudestWindow(rec, SR);
    let pk = 0;
    for (const v of rec) pk = Math.max(pk, Math.abs(v));
    let first = 0;
    for (let i = 0; i < rec.length; i++) if (Math.abs(rec[i]) > pk * 0.1) { first = i; break; }
    const sh = playShape(spec, smp.buffer.duration, p);
    const row = {
      id, file: spec.file, kB, loop: false, rate: sh.rate, gain: spec.gain, dur,
      rec: c, synth: a, suggest: a / c, diffDb: 20 * Math.log10((spec.gain * c) / a),
      latencyMs: (first / SR - T0) * 1000, peak: pk * spec.gain,
    };
    if (spec.kill) {
      const lo = playShape(spec, smp.buffer.duration, { rate: 1, size: spec.kill.size[0] });
      const hi = playShape(spec, smp.buffer.duration, { rate: 1, size: spec.kill.size[1] });
      row.killRange = { rate: [lo.rate, hi.rate], dur: [lo.dur, hi.dur] };
    }
    rows.push(row);
  }
  return rows;
}

// Spoj slučky: 3 obehy, RMS v 20 ms oknách na spoji voči susedným oknám (dB) a skok vzorky na spoji
async function loopSeams() {
  await bankReady;
  const res = [];
  for (const [id, spec] of Object.entries(SAMPLES)) {
    if (!spec.loop) continue;
    const smp = bank.get(id);
    if (!smp) continue;
    const rate = spec.rate || 1;
    const period = smp.buffer.duration / rate;
    const d = await renderMono(period * 3 + 0.3, (off, g) => {
      const b = createVoice(off, g);
      b.sample(smp.buffer, T0, rate, true).connect(g);
      b.finish(period * 3 + 0.3);
    });
    const w = Math.round(0.02 * SR);
    const win = (c) => 20 * Math.log10(rmsOf(d, Math.round(c - w / 2), Math.round(c + w / 2)) + 1e-12);
    let worst = 0;
    let jump = 0;
    let typical = 0;
    for (let i = 1; i < d.length; i++) typical += Math.abs(d[i] - d[i - 1]);
    typical /= d.length;
    for (let k = 1; k <= 2; k++) {
      const c = (T0 + k * period) * SR;
      const mid = win(c);
      for (const o of [-2, -1, 1, 2]) worst = Math.max(worst, Math.abs(mid - win(c + o * w)));
      const i = Math.round(c);
      for (let j = i - 3; j <= i + 3; j++) jump = Math.max(jump, Math.abs(d[j] - d[j - 1]));
    }
    // pre porovnanie: rovnaké meranie všade inde (prirodzené kolísanie nahrávky v 20 ms oknách)
    const devs = [];
    for (let c = (T0 + 0.1) * SR; c < (T0 + period * 3 - 0.1) * SR; c += w) {
      const mid = win(c);
      devs.push(Math.max(...[-2, -1, 1, 2].map((o) => Math.abs(mid - win(c + o * w)))));
    }
    devs.sort((x, y) => x - y);
    // prepad / nárast výkonu v oblasti prelínania (prvých xfade s slučky) voči celej slučke
    const x = smp.buffer.getChannelData(0);
    const X = Math.round((spec.xfade || 0.25) * smp.buffer.sampleRate);
    const xfDb = 20 * Math.log10(rmsOf(x, 0, X) / rmsOf(x));
    // 100 ms okná: spoj voči susedným
    const w2 = Math.round(0.1 * SR);
    const win2 = (c) => 20 * Math.log10(rmsOf(d, Math.round(c - w2 / 2), Math.round(c + w2 / 2)) + 1e-12);
    let seam100 = 0;
    for (let k = 1; k <= 2; k++) {
      const c = (T0 + k * period) * SR;
      for (const o of [-1, 1]) seam100 = Math.max(seam100, Math.abs(win2(c) - win2(c + o * w2)));
    }
    res.push({
      id, file: spec.file, period, seamDb: worst, innerMedianDb: devs[devs.length >> 1], innerP90Db: devs[Math.floor(devs.length * 0.9)],
      seam100Db: seam100, xfadeDb: xfDb, jump, typicalStep: typical,
    });
  }
  return res;
}

const db = (v) => (v >= 0 ? '+' : '') + v.toFixed(1).replace('.', ',');

$('cal').addEventListener('click', async () => {
  $('caltable').textContent = 'Merám…';
  const rows = await measureSamples();
  const seams = await loopSeams();
  const t = document.createElement('table');
  t.innerHTML = '<tr><th>Zvuk</th><th>Súbor</th><th>kB</th><th>Trvanie s</th><th>Rýchlosť</th><th>Zosilnenie</th><th>Voči skladanému</th><th>Odporúčané</th><th>Začiatok ms</th></tr>';
  for (const r of rows) {
    const tr = document.createElement('tr');
    const cells = r.missing
      ? [SAMPLES[r.id].label, r.file, '–', 'súbor chýba – hrá skladaný', '', '', '', '', '']
      : [SAMPLES[r.id].label, r.file, r.kB ? r.kB.toFixed(1).replace('.', ',') : '?',
        r.killRange ? r.killRange.dur.map(f2).join('–') : f2(r.dur),
        r.killRange ? r.killRange.rate.map(f2).join('–') : f2(r.rate), f2(r.gain), db(r.diffDb) + ' dB', f2(r.suggest),
        r.loop ? 'slučka' : r.latencyMs.toFixed(1).replace('.', ',')];
    cells.forEach((c, i) => {
      const td = document.createElement('td');
      td.textContent = c;
      if (i === 6 && !r.missing) td.className = Math.abs(r.diffDb) <= 2 ? 'ok' : 'bad';
      tr.append(td);
    });
    t.append(tr);
  }
  const p = document.createElement('pre');
  p.textContent = seams.map((s) => `slučka ${s.id} (${s.file}): obeh ${f2(s.period)} s; RMS 20 ms na spoji voči susedným ±${s.seamDb.toFixed(1)} dB ` +
    `(inde v nahrávke medián ±${s.innerMedianDb.toFixed(1)}, 90 % ±${s.innerP90Db.toFixed(1)} dB); 100 ms okná ±${s.seam100Db.toFixed(1)} dB; ` +
    `prelínanie voči celej slučke ${db(s.xfadeDb)} dB; najväčší skok vzorky pri spoji ${f3(s.jump)} (priemerný krok ${f3(s.typicalStep)})`).join('\n');
  $('caltable').replaceChildren(t, p);
});

renderSamplePicker();
