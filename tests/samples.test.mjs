// Nahrané zvuky (kapitola 14, verzia 2) bez prehliadača: tabuľka a súbory, záloha na skladaný zvuk, prehratie
// nahrávky cez mixér (limity, dobeh, rýchlosť), zničenie podľa veľkosti, slučky a nečinnosť modulu v Node.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SAMPLES, sampleName, altSpecs, killShape, playShape, shapeClip, makeLoop, prepareData, createSampleBank,
  loudestWindow, rmsOf, NORMALIZE_PEAK,
} from '../js/audio/samples.js';
import { CUES, LOOPS, killSize } from '../js/audio/cues.js';
import { RECIPES, LOOP_RECIPES } from '../js/audio/synth.js';
import { createMixer } from '../js/audio/mixer.js';
import { createAudio } from '../js/audio/audio.js';
import { ENEMY_ORDER } from '../js/data/enemies.js';
import { memoryStorage } from './helpers.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ZVUKY = join(ROOT, 'zvuky');

// ---------------------------------------------------------------- náhrada AudioContextu

class Param {
  constructor(v) { this.value = v; this.events = []; }
  setValueAtTime(v, t) { this.events.push(['set', v, t]); return this; }
  linearRampToValueAtTime(v, t) { this.events.push(['lin', v, t]); return this; }
  exponentialRampToValueAtTime(v, t) {
    if (!(v > 0)) throw new RangeError('exponenciálny prechod na ' + v);
    this.events.push(['exp', v, t]);
    return this;
  }
  setTargetAtTime(v, t, c) { this.events.push(['target', v, t, c]); return this; }
  cancelScheduledValues() { return this; }
}
class Node {
  constructor(ctx) { this.ctx = ctx; ctx.live.add(this); }
  connect(n) { return n; }
  disconnect() { this.ctx.live.delete(this); }
}
class Source extends Node {
  constructor(ctx, kind) {
    super(ctx);
    this.kind = kind;
    this.stopAt = Infinity;
    this.onended = null;
    ctx.sources.add(this);
    ctx.started.push(this);
  }
  start(t) { this.startAt = t; }
  stop(t) { this.stopAt = t; }
}
function fakeContext() {
  const ctx = {
    currentTime: 0, sampleRate: 8000, state: 'running', live: new Set(), sources: new Set(), started: [],
    createGain() { const n = new Node(ctx); n.gain = new Param(1); return n; },
    createOscillator() { const n = new Source(ctx, 'osc'); n.frequency = new Param(440); n.detune = new Param(0); return n; },
    createBufferSource() { const n = new Source(ctx, 'buf'); n.playbackRate = new Param(1); n.loop = false; n.buffer = null; return n; },
    createBiquadFilter() { const n = new Node(ctx); n.frequency = new Param(350); n.Q = new Param(1); return n; },
    createStereoPanner() { const n = new Node(ctx); n.pan = new Param(0); return n; },
    createDynamicsCompressor() {
      const n = new Node(ctx);
      for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) n[k] = new Param(0);
      return n;
    },
    createBuffer(ch, len, sr = 8000) { const d = new Float32Array(len); return { duration: len / sr, getChannelData: () => d }; },
    advance(t) {
      ctx.currentTime = t;
      for (const s of [...ctx.sources]) {
        if (s.stopAt <= t) {
          ctx.sources.delete(s);
          if (s.onended) s.onended();
        }
      }
    },
  };
  ctx.destination = new Node(ctx);
  return ctx;
}

// „nahrávka“ s danou dĺžkou v sekundách
const fakeBuffer = (dur) => ({ duration: dur, getChannelData: () => new Float32Array(8) });
// zásobník, ktorý vie len vybrané zvuky
function fakeBank(ids, dur = 1) {
  const ready = {};
  for (const id of ids) ready[id] = { buffer: fakeBuffer(dur), spec: SAMPLES[id] };
  return { get: (id) => ready[id] || null, ready };
}

// ---------------------------------------------------------------- tabuľka a súbory

test('každý riadok tabuľky patrí existujúcemu zvuku; súbory v zvuky/ existujú a priečinok je malý', () => {
  const ids = Object.keys(SAMPLES);
  assert.ok(ids.length >= 13);
  for (const id of ids) {
    const s = SAMPLES[id];
    if (s.loop) {
      assert.ok(LOOPS.includes(id), 'slučka ' + id);
      assert.equal(typeof LOOP_RECIPES[id], 'function', 'skladaná záloha slučky ' + id);
      assert.ok(s.cut && s.cut.len > s.xfade, 'úsek slučky je dlhší než prelínanie ' + id);
    } else {
      assert.ok(CUES[id], 'zvuk v CUES ' + id);
      assert.equal(typeof RECIPES[id], 'function', 'skladaná záloha ' + id);
    }
    assert.ok(s.gain > 0 && s.gain < 4, 'zosilnenie ' + id);
    assert.ok(typeof s.label === 'string' && s.label, 'názov ' + id);
    const f = join(ZVUKY, sampleName(s) + '.mp3');
    assert.ok(existsSync(f), 'súbor ' + f);
    assert.ok(statSync(f).size > 1000, 'súbor nie je prázdny ' + f);
    for (const a of altSpecs(s)) assert.ok(/^[A-Za-z_]+_\d{3}$/.test(a.file), `náhradná možnosť ${id}: ${a.file}`);
  }
  // hukot a poplach ostávajú skladané
  assert.equal(SAMPLES.hum, undefined);
  assert.equal(SAMPLES.alarm, undefined);
  let total = 0;
  for (const f of readdirSync(ZVUKY)) total += statSync(join(ZVUKY, f)).size;
  assert.ok(total < 400 * 1024, `priečinok zvuky/ má ${Math.round(total / 1024)} kB`);
  assert.ok(existsSync(join(ZVUKY, 'LICENCIA.txt')), 'licencia');
  // v priečinku nie sú staré nahrávky mimo tabuľky
  const names = new Set(Object.values(SAMPLES).map((s) => sampleName(s) + '.mp3'));
  for (const f of readdirSync(ZVUKY)) if (f.endsWith('.mp3')) assert.ok(names.has(f), 'nepoužitý súbor ' + f);
});

test('zničenie stroja: väčší stroj = pomalšia (hlbšia) a dlhšia nahrávka', () => {
  const spec = SAMPLES.kill;
  const small = killShape(spec, 0.5);
  const big = killShape(spec, 1.8);
  assert.ok(Math.abs(small.rate - 1.5) < 1e-9 && Math.abs(big.rate - 0.85) < 1e-9);
  assert.ok(Math.abs(small.max - 0.22) < 1e-9 && Math.abs(big.max - 0.5) < 1e-9);
  let prev = null;
  const sizes = ENEMY_ORDER.map(killSize).sort((a, b) => a - b);
  for (const s of sizes) {
    const k = killShape(spec, s);
    if (prev) {
      assert.ok(k.rate <= prev.rate, `rýchlosť klesá (${s})`);
      assert.ok(k.max >= prev.max, `trvanie rastie (${s})`);
    }
    prev = k;
  }
  // skutočné trvanie pri danej rýchlosti: 0,78 s nahrávky pri rýchlosti 1,5 by trvalo 0,52 s → strih na 0,22 s
  const sh = playShape(spec, 0.777, { rate: 1, size: 0.5 });
  assert.equal(sh.dur, 0.22);
  assert.ok(sh.fade > 0.015 && sh.fade < 0.05);
  // krátka nahrávka bez strihu dohrá prirodzene (trvanie = dĺžka / rýchlosť)
  const g = playShape(SAMPLES.strikeCryo, 0.874, { rate: 1 });
  assert.ok(Math.abs(g.dur - 0.874 / 1.3) < 1e-9);
  assert.equal(g.fade, 0);
});

// ---------------------------------------------------------------- mixér

test('záloha: bez nahrávok hrá skladaný recept, s nahrávkou buffer; obe cesty idú cez limity', () => {
  // bez zásobníka aj s prázdnym zásobníkom = skladané (oscilátory / šum)
  for (const samples of [null, fakeBank([]), { get() { throw new Error('pokazený'); } }]) {
    const ctx = fakeContext();
    const mix = createMixer(ctx, { mapW: 10, samples });
    for (const id of Object.keys(SAMPLES)) if (!SAMPLES[id].loop) assert.equal(mix.play(id, 5, { size: 1 }, 1), true, id);
    assert.ok(ctx.started.some((s) => s.kind === 'osc'), 'skladané zvuky');
    // jediný buffer je 2-sekundový šum skladaných receptov
    assert.ok(ctx.started.filter((s) => s.kind === 'buf').every((s) => s.buffer.duration === 2), 'žiadna nahrávka');
  }
  // s nahrávkou: žiadny oscilátor, buffer z nahrávky, rýchlosť s náhodnou zmenou, trvanie pre limiter = skutočné
  const ctx = fakeContext();
  const bank = fakeBank(['gun', 'kill', 'strikeCryo'], 0.24);
  const mix = createMixer(ctx, { mapW: 10, samples: bank });
  assert.equal(mix.play('gun', 2, null, 1), true);
  const src = ctx.started.find((s) => s.kind === 'buf');
  assert.equal(src.buffer, bank.ready.gun.buffer);
  assert.ok(Math.abs(src.playbackRate.value - 1) <= 0.046, 'náhodná zmena výšky');
  assert.ok(!ctx.started.some((s) => s.kind === 'osc'), 'žiadny skladaný zvuk');
  // „najviac 0,16 s“: zdroj sa zastaví po strihu, nie po celej nahrávke, a pred ním je dobeh do nuly
  assert.ok(src.stopAt <= 1 + 0.16 + 0.03 + 1e-9, `koniec ${src.stopAt}`);
  // limiter: ten istý zvuk o 20 ms neskôr sa nespustí, po 60 ms áno
  assert.equal(mix.play('gun', 2, null, 1.02), false);
  assert.equal(mix.play('gun', 2, null, 1.06), true);
  // zničenie: malý stroj rýchlejšie než veľký
  mix.play('kill', 2, { size: 0.5, rate: 1 }, 2);
  mix.play('kill', 2, { size: 1.8, rate: 1 }, 3);
  const kills = ctx.started.filter((s) => s.kind === 'buf' && s.buffer === bank.ready.kill.buffer);
  assert.equal(kills.length, 2);
  assert.ok(kills[0].playbackRate.value > kills[1].playbackRate.value);
  // vypnutie zvuku umlčí aj nahrávky
  mix.play('strikeCryo', 2, null, 4);
  mix.stopAll(4.01);
  const cryo = ctx.started.filter((s) => s.buffer === bank.ready.strikeCryo.buffer).pop();
  assert.ok(cryo.stopAt <= 4.05);
  // po dohraní sa uzly odpoja
  const base = ctx.live.size;
  ctx.advance(10);
  assert.ok(ctx.live.size < base);
});

test('strop hlasov drží aj s nahrávkami (veľká vlna, 40 zvukov za snímku)', () => {
  const ctx = fakeContext();
  const ids = ['gun', 'kill', 'arc', 'boom', 'r_explosion', 'acidSplash', 'leak', 'shieldHit', 'bossKill'];
  const mix = createMixer(ctx, { mapW: 10, samples: fakeBank(Object.keys(SAMPLES), 1.5) });
  let maxV = 0;
  for (let f = 0; f < 120; f++) {
    const now = f / 60;
    ctx.advance(now);
    for (let k = 0; k < 40; k++) mix.play(ids[k % ids.length], k % 10, { size: 1, power: 1 }, now);
    for (const l of LOOPS) mix.setLoop(l, 1, now, 10);
    maxV = Math.max(maxV, mix.voices(now));
  }
  assert.ok(maxV <= 20, `najviac 20 hlasov (bolo ${maxV})`);
});

test('slučky: plameň a kryo z nahrávky; skladaná sa vymení za nahrávku až po stíchnutí', () => {
  const ctx = fakeContext();
  const bank = fakeBank([]);
  const mix = createMixer(ctx, { mapW: 10, samples: bank });
  mix.setLoop('flame', 1, 0);
  assert.ok(ctx.started.some((s) => s.kind === 'osc'), 'najprv skladaná slučka');
  // nahrávka sa pripraví neskôr – počas hrania sa nič nemení
  bank.ready.flame = { buffer: fakeBuffer(3), spec: SAMPLES.flame };
  mix.setLoop('flame', 0.8, 0.5);
  const loopSrc = () => ctx.started.filter((s) => s.kind === 'buf' && s.buffer === bank.ready.flame.buffer);
  assert.equal(loopSrc().length, 0, 'počas hrania sa nevymieňa');
  mix.setLoop('flame', 0, 1);
  mix.setLoop('flame', 1, 1.3);
  assert.equal(loopSrc().length, 0, 'krátko po stíchnutí ešte nie (dobeh)');
  mix.setLoop('flame', 0, 1.4);
  for (let t = 1.5; t < 2.6; t += 0.1) mix.setLoop('flame', 0, t);
  mix.setLoop('flame', 1, 2.6);
  const s = loopSrc();
  assert.equal(s.length, 1, 'po stíchnutí hrá nahrávka');
  assert.equal(s[0].loop, true);
  assert.equal(mix.loopsActive(), 1);
  // kryo rovno z nahrávky, rýchlosť z tabuľky
  bank.ready.cryo = { buffer: fakeBuffer(3), spec: SAMPLES.cryo };
  mix.setLoop('cryo', 1, 3);
  const c = ctx.started.find((x) => x.buffer === bank.ready.cryo.buffer);
  assert.ok(c && c.loop && c.playbackRate.value === SAMPLES.cryo.rate);
  // hukot a poplach ostávajú skladané aj so zásobníkom
  mix.setLoop('hum', 1, 3, 3);
  mix.setLoop('alarm', 1, 3);
  assert.equal(mix.loopsActive(), 4);
});

// ---------------------------------------------------------------- úprava signálu

function noise(n, amp = 0.5, seed = 1) {
  let x = seed;
  const d = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    d[i] = ((x / 0x7fffffff) * 2 - 1) * amp;
  }
  return d;
}

test('úprava: odstrihnuté úvodné ticho, normalizácia na −1 dBFS, úsek s nábehom a dobehom', () => {
  const sr = 8000;
  const d = new Float32Array(sr);
  d.set(noise(sr / 2, 1.3), 800); // 0,1 s ticha, špička nad 1,0 (mono mix)
  const out = shapeClip(d, sr, {});
  let pk = 0;
  for (const v of out) pk = Math.max(pk, Math.abs(v));
  assert.ok(Math.abs(pk - NORMALIZE_PEAK) < 1e-6, 'špička −1 dBFS');
  assert.ok(out.length <= sr / 2 + 10, 'ticho na začiatku a na konci preč');
  const cut = shapeClip(noise(sr * 2), sr, { cut: { start: 0.5, len: 0.4, fadeIn: 0.03, fadeOut: 0.15 } });
  assert.equal(cut.length, Math.round(0.4 * sr));
  assert.ok(Math.abs(cut[0]) < 1e-9, 'nábeh od nuly');
  assert.ok(Math.abs(cut[cut.length - 1]) < 0.01, 'dobeh do nuly');
  // po dekódovaní: MP3 ticho na začiatku sa odstrihne
  const dec = new Float32Array(1000 + 2000);
  dec.set(noise(2000), 1000);
  const p = prepareData([dec], sr, {});
  assert.ok(p.length <= 2003 && p.length >= 1990, `dĺžka ${p.length}`);
  // stereo sa zmieša do mono
  assert.equal(prepareData([noise(100), noise(100, 0.5, 7)], sr, {}).length <= 100, true);
});

test('slučka: prelínanie s rovnakým výkonom, spoj bez skoku', () => {
  const sr = 8000;
  const d = noise(sr * 3.25);
  const L = sr * 3;
  const X = sr * 0.25;
  const loop = makeLoop(d, L, X);
  assert.equal(loop.length, L);
  const all = 20 * Math.log10(rmsOf(loop));
  const xf = 20 * Math.log10(rmsOf(loop, 0, X));
  assert.ok(Math.abs(all - xf) < 1, `výkon v prelínaní ${xf.toFixed(2)} vs ${all.toFixed(2)} dB`);
  // spoj: posledná vzorka slučky nadväzuje na prvú (prvá ≈ pokračovanie konca v origináli)
  assert.ok(Math.abs(loop[0] - d[L]) < 0.01);
  // cez prepareData so spec slučky z tabuľky
  const p = prepareData([d], sr, { loop: true, cut: { start: 0, len: 3.25 }, xfade: 0.25 });
  assert.equal(p.length, L);
  assert.ok(loudestWindow(p, sr) > 0);
});

// ---------------------------------------------------------------- Node a chyby

test('v Node je modul nečinný: nič nesťahuje, nedekóduje a nespadne', async () => {
  const orig = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (...a) => { calls++; return orig(...a); };
  try {
    const a = createAudio(memoryStorage());
    a.unlock();
    assert.equal(calls, 0, 'createAudio v Node nič nesťahuje');
    // zásobník bez kontextu s decodeAudioData nič nerobí
    const bank = createSampleBank({ fetch: () => { calls++; return Promise.reject(new Error('nie')); } });
    await bank.decode(fakeContext());
    assert.equal(bank.get('gun'), null);
    // zlyhané sťahovanie: žiadna výnimka, žiadna nahrávka
    bank.preload();
    await bank.decode({ decodeAudioData() { throw new Error('nie'); }, createBuffer() {} });
    assert.equal(bank.get('gun'), null);
    assert.equal(bank.status().gun, 'chyba');
    const bank2 = createSampleBank({ fetch: () => Promise.reject(new Error('bez siete')) });
    bank2.preload();
    await bank2.decode({ decodeAudioData() {}, createBuffer() {} });
    assert.equal(bank2.status().gun, 'chyba');
    // 404 a pokazený súbor
    const bank3 = createSampleBank({ fetch: async (u) => (u.includes('laserSmall_000') ? { ok: false } : { ok: true, arrayBuffer: async () => new ArrayBuffer(8) }) });
    bank3.preload();
    await bank3.decode({ decodeAudioData: (ab, ok, err) => err(new Error('zlý súbor')), createBuffer() {} });
    assert.equal(bank3.get('gun'), null);
    assert.equal(bank3.get('kill'), null);
  } finally {
    globalThis.fetch = orig;
  }
});

test('zásobník: dekódovanie novým aj starším spôsobom (callback) pripraví nahrávky', async () => {
  const sr = 8000;
  const decoded = () => {
    const d = new Float32Array(sr);
    d.set(noise(sr / 2), 400);
    return { numberOfChannels: 1, sampleRate: sr, length: sr, getChannelData: () => d };
  };
  const ctx = {
    decodeAudioData(ab, ok) { setTimeout(() => ok(decoded()), 1); }, // starší tvar: bez Promise
    createBuffer(ch, len, rate) { const d = new Float32Array(len); return { duration: len / rate, getChannelData: () => d }; },
  };
  const urls = [];
  const bank = createSampleBank({ fetch: async (u) => { urls.push(u); return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) }; } });
  bank.preload();
  let got = 0;
  bank.onReady(() => got++);
  await bank.decode(ctx);
  assert.equal(urls.length, Object.keys(SAMPLES).length);
  assert.ok(urls.every((u) => /\/zvuky\/[A-Za-z_]+_\d{3}\.mp3$/.test(u)), 'relatívne k modulu: …/zvuky/*.mp3');
  assert.equal(got, Object.keys(SAMPLES).length);
  const g = bank.get('gun');
  // 0,05 s ticha na začiatku preč (zvyšok 0,95 s)
  assert.ok(g && Math.abs(g.buffer.duration - 0.95) < 0.002, 'úvodné ticho odstrihnuté ' + (g && g.buffer.duration));
  assert.equal(bank.get('flame'), bank.get('flame'));
  // slučka: dĺžka úseku − prelínanie (tu je nahrávka kratšia, berie sa, čo je)
  assert.ok(bank.get('flame').buffer.duration > 0);
  // nový tvar s Promise
  const bank2 = createSampleBank({ fetch: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }) });
  bank2.preload();
  await bank2.decode({ decodeAudioData: async () => decoded(), createBuffer: ctx.createBuffer });
  assert.ok(bank2.get('boom'));
});
