// Zvuk (kapitola 14) bez prehliadača: limity proti hluku, strop hlasov, mapovanie udalostí na zvuky, sledovanie
// stavu hry, ukladanie nastavenia. Web Audio nahrádza jednoduchá náhrada AudioContextu.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLimiter, DEFAULT_LIMITS } from '../js/audio/limiter.js';
import { CUES, LOOPS, cueForEvent, createWatcher, killSize, TOWER_CUE } from '../js/audio/cues.js';
import { RECIPES, LOOP_RECIPES } from '../js/audio/synth.js';
import { createMixer } from '../js/audio/mixer.js';
import {
  KEY_AUDIO, defaultAudioSettings, loadAudioSettings, saveAudioSettings, nextVolume, VOLUMES,
} from '../js/audio/settings.js';
import { createAudio } from '../js/audio/audio.js';
import { KEY_PROFILE } from '../js/save.js';
import { REACTION_ORDER } from '../js/data/reactions.js';
import { ENEMY_ORDER } from '../js/data/enemies.js';
import { memoryStorage } from './helpers.mjs';

// ---------------------------------------------------------------- náhrada AudioContextu

class FakeParam {
  constructor(v) { this.value = v; this.events = 0; }
  setValueAtTime() { this.events++; return this; }
  linearRampToValueAtTime() { this.events++; return this; }
  exponentialRampToValueAtTime(v) {
    // Web Audio nedovolí exponenciálny prechod do nuly ani zápornej hodnoty
    if (!(v > 0)) throw new RangeError('exponenciálny prechod na ' + v);
    this.events++;
    return this;
  }
  setTargetAtTime() { this.events++; return this; }
  cancelScheduledValues() { return this; }
}

class FakeNode {
  constructor(ctx) {
    this.ctx = ctx;
    ctx.created++;
    ctx.live.add(this);
  }
  connect(n) { return n; }
  disconnect() { this.ctx.live.delete(this); }
}

class FakeSource extends FakeNode {
  constructor(ctx) {
    super(ctx);
    this.stopAt = Infinity;
    this.onended = null;
    ctx.sources.add(this);
  }
  start() {}
  stop(t) { this.stopAt = t; }
}

function fakeContext() {
  const ctx = {
    currentTime: 0, sampleRate: 8000, state: 'running', created: 0, live: new Set(), sources: new Set(),
    destination: null,
    createGain() { const n = new FakeNode(ctx); n.gain = new FakeParam(1); return n; },
    createOscillator() {
      const n = new FakeSource(ctx);
      n.frequency = new FakeParam(440);
      n.detune = new FakeParam(0);
      return n;
    },
    createBufferSource() { const n = new FakeSource(ctx); n.playbackRate = new FakeParam(1); return n; },
    createBiquadFilter() { const n = new FakeNode(ctx); n.frequency = new FakeParam(350); n.Q = new FakeParam(1); return n; },
    createStereoPanner() { const n = new FakeNode(ctx); n.pan = new FakeParam(0); return n; },
    createDynamicsCompressor() {
      const n = new FakeNode(ctx);
      for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) n[k] = new FakeParam(0);
      return n;
    },
    createBuffer(ch, len) { const d = new Float32Array(len); return { getChannelData: () => d }; },
    // posunie čas a „dohrá“ zdroje, ktoré sa medzitým zastavili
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
  ctx.destination = new FakeNode(ctx);
  return ctx;
}

// ---------------------------------------------------------------- limity

test('rovnaký zvuk najviac raz za 50 ms skutočného času, iný zvuk hneď', () => {
  const L = createLimiter();
  assert.equal(L.request('gun', 'C', 1.0).ok, true);
  L.add('gun', 'C', 1.0, 1.06);
  assert.equal(L.request('gun', 'C', 1.03).ok, false, 'po 30 ms nie');
  assert.equal(L.request('kill', 'B', 1.03).ok, true, 'iný zvuk áno');
  assert.equal(L.request('gun', 'C', 1.05).ok, true, 'po 50 ms áno');
  assert.equal(DEFAULT_LIMITS.minGap, 0.05);
});

test('pri rýchlosti ×3 nie je zvukov trojnásobok: limit je v skutočnom čase', () => {
  // 1 s skutočného času, 60 snímok; pri ×1 vystrelí 1 guľomet za snímku, pri ×3 tri
  const count = (perFrame) => {
    const L = createLimiter();
    let played = 0;
    for (let f = 0; f < 60; f++) {
      const now = f / 60;
      for (let k = 0; k < perFrame; k++) {
        if (L.request('gun', 'C', now).ok) {
          L.add('gun', 'C', now, now + 0.06);
          played++;
        }
      }
    }
    return played;
  };
  const x1 = count(1);
  const x3 = count(3);
  assert.ok(x1 <= 20 && x3 <= 20, `najviac 20 za sekundu (×1 ${x1}, ×3 ${x3})`);
  assert.equal(x3, x1, 'pri ×3 rovnako ako pri ×1');
});

test('strop hlasov: plno → vrstva C sa nespustí, A a B vytlačia najstarší menej dôležitý hlas', () => {
  const L = createLimiter({ maxVoices: 4, minGap: 0 });
  const add = (id, layer, t) => {
    const r = L.request(id, layer, t);
    if (r.ok) L.add(id, layer, t, t + 1, { id });
    return r;
  };
  add('c1', 'C', 0);
  add('c2', 'C', 0.01);
  add('b1', 'B', 0.02);
  add('a1', 'A', 0.03);
  assert.equal(L.active(0.1), 4);
  assert.equal(add('c3', 'C', 0.1).ok, false, 'C pri plnom strope nehrá');
  const rb = add('b2', 'B', 0.1);
  assert.equal(rb.ok, true);
  assert.equal(rb.evict.id, 'c1', 'B vytlačí najstarší hlas vrstvy C');
  const ra = add('a2', 'A', 0.1);
  assert.equal(ra.evict.id, 'c2', 'A vytlačí najprv vrstvu C');
  const ra2 = add('a3', 'A', 0.1);
  assert.equal(ra2.evict.layer, 'B', 'potom vrstvu B');
  assert.ok(L.active(0.1) <= 4);
  // samé A: ďalšie A už nehrá
  const L2 = createLimiter({ maxVoices: 2, minGap: 0 });
  for (const t of [0, 0.01]) { L2.request('x' + t, 'A', t); L2.add('x' + t, 'A', t, t + 1); }
  assert.equal(L2.request('y', 'A', 0.02).ok, false);
  // hlasy po dohraní uvoľnia miesto
  assert.equal(L2.request('y', 'A', 1.5).ok, true);
});

test('vrstva C sa stíši, keď sa jej zvuky pokúšajú hrať veľmi často', () => {
  const L = createLimiter();
  for (let i = 0; i < 3; i++) L.request('gun', 'C', i * 0.1);
  assert.equal(L.cDuck(0.3), 1, 'pár výstrelov nestišuje');
  for (let i = 0; i < 40; i++) L.request('gun', 'C', 1 + i * 0.01);
  const d = L.cDuck(1.4);
  assert.ok(d < 0.6 && d >= DEFAULT_LIMITS.duckMin, `stíšenie ${d}`);
  assert.equal(L.cDuck(5), 1, 'po utíchnutí späť');
});

// ---------------------------------------------------------------- mapovanie udalostí

test('každá udalosť boja má správny zvuk; každý zvuk má recept a vrstvu', () => {
  const ev = (type, a = 0, b = 0) => ({ type, x: 2, y: 3, a, b });
  assert.equal(cueForEvent(ev('kill', 'drone', 0)).id, 'kill');
  assert.equal(cueForEvent(ev('kill', 'core', 1)).id, 'bossKill');
  assert.equal(cueForEvent(ev('splash')).id, 'acidSplash');
  assert.equal(cueForEvent(ev('boom')).id, 'boom');
  assert.equal(cueForEvent(ev('shatter')).id, 'shatter');
  assert.equal(cueForEvent(ev('pulse')).id, 'pulse');
  assert.equal(cueForEvent(ev('strikeFire', 'thermo')).id, 'chargeThermo');
  assert.equal(cueForEvent(ev('strikeFire', 'cryo')).id, 'chargeCryo');
  assert.equal(cueForEvent(ev('strike', 'thermo')).id, 'strikeThermo');
  assert.equal(cueForEvent(ev('strike', 'cryo')).id, 'strikeCryo');
  assert.equal(cueForEvent(ev('waveStart', 3)).id, 'waveStart');
  assert.equal(cueForEvent(ev('waveEnd', 3, 40)).id, 'waveEnd');
  assert.equal(cueForEvent(ev('gameOver', 1)).id, 'win');
  assert.equal(cueForEvent(ev('gameOver', 0)).id, 'lose');
  assert.equal(cueForEvent(ev('discharge', 4)), null, 'supravodič znie v reakcii');
  assert.equal(cueForEvent(ev('spread')), null);
  assert.equal(cueForEvent(ev('neznáma')), null);
  for (const r of REACTION_ORDER) assert.equal(cueForEvent(ev('reaction', r, 1)).id, 'r_' + r, r);
  // únik: sila podľa škody, ohraničená
  assert.equal(cueForEvent(ev('leak', 'drone', 1)).p.power, 1);
  assert.equal(cueForEvent(ev('leak', 'tank', 2)).p.power, 2);
  assert.equal(cueForEvent(ev('leak', 'core', 999)).p.power, 3);
  // poloha pre posun do strán
  assert.equal(cueForEvent(ev('boom')).x, 2);
  for (const id of Object.keys(CUES)) {
    assert.equal(typeof RECIPES[id], 'function', 'recept ' + id);
    assert.ok(['A', 'B', 'C'].includes(CUES[id].layer), 'vrstva ' + id);
    assert.ok(CUES[id].gap >= 0.05, 'odstup ' + id);
  }
  for (const id of Object.keys(RECIPES)) assert.ok(CUES[id], 'katalóg ' + id);
  for (const l of LOOPS) assert.equal(typeof LOOP_RECIPES[l], 'function', 'slučka ' + l);
  // správy pre hráča sú vo vrstve A
  for (const id of ['leak', 'bossArrive', 'strikeThermo', 'strikeCryo', 'r_shock', 'waveStart', 'strikeReady', 'win', 'lose']) {
    assert.equal(CUES[id].layer, 'A', id);
  }
  for (const id of ['gun', 'arc', 'uiOpen']) assert.equal(CUES[id].layer, 'C', id);
});

test('väčší stroj = hlbšie a dlhšie zničenie', () => {
  assert.ok(killSize('swarm') < killSize('drone'));
  assert.ok(killSize('drone') < killSize('tank'));
  assert.ok(killSize('tank') < killSize('mothership'));
  for (const t of ENEMY_ORDER) assert.ok(killSize(t) >= 0.5 && killSize(t) <= 1.8);
  assert.equal(killSize('neznámy'), 1);
});

// ---------------------------------------------------------------- sledovanie stavu hry

function fakeState() {
  return {
    phase: 'run', integrity: 10, countdown: 0, strikes: { thermo: 0 },
    towers: [
      { id: 1, type: 'gun', cx: 1, cy: 1, flash: 0, disabled: 0 },
      { id: 2, type: 'flame', cx: 2, cy: 1, flash: 0, disabled: 0 },
      { id: 3, type: 'amp', cx: 3, cy: 1, flash: 0, disabled: 0 },
      { id: 4, type: 'acid', cx: 4, cy: 1, flash: 0, disabled: 0 },
    ],
    enemies: [{ id: 10, x: 1, y: 2, shield: 50, armor: 8, shockT: 0, boss: false, dead: false }],
  };
}

test('sledovanie stavu: výstrely veží, štít, pancier, boss, nabitý zásah, odpočet, poplach', () => {
  const w = createWatcher();
  const s = fakeState();
  let ready = false;
  const isReady = () => ready;
  const out = [];
  const ids = () => out.map((c) => c.id).sort();
  w.scan(s, 0, out, isReady);
  assert.deepEqual(out, [], 'prvá snímka len zapamätá stav');
  // výstrel guľometu a mínometu = obnovený záblesk; zosilňovač bez zvuku; plameň je trvalý zvuk
  s.towers[0].flash = 0.12;
  s.towers[1].flash = 0.12;
  s.towers[3].flash = 0.12;
  out.length = 0;
  let lv = w.scan(s, 0.1, out, isReady);
  assert.deepEqual(ids(), ['acidFire', 'gun']);
  assert.ok(lv.flame > 0, 'plameň hrá');
  assert.equal(out.find((c) => c.id === 'gun').x, 1.5);
  // záblesk len klesá (pauza alebo ďalšie kroky bez výstrelu) → nič nové
  s.towers[0].flash = 0.05;
  out.length = 0;
  lv = w.scan(s, 0.2, out, isReady);
  assert.deepEqual(out, []);
  lv = w.scan(s, 0.6, out, isReady);
  assert.equal(lv.flame, 0, 'plameň dozneje po 0,3 s bez výstrelu');
  // vypnutá veža (rušička) nestrieľa
  s.towers[0].flash = 0.12;
  s.towers[0].disabled = 1;
  out.length = 0;
  w.scan(s, 0.7, out, isReady);
  assert.deepEqual(out, []);
  // štít, pancier (tepelný šok), boss, nabitý zásah
  s.enemies[0].shield = 30;
  s.enemies[0].shockT = 5;
  s.enemies.push({ id: 11, x: 5, y: 5, shield: 0, armor: 0, shockT: 0, boss: true, dead: false });
  ready = true;
  out.length = 0;
  w.scan(s, 0.8, out, isReady);
  assert.deepEqual(ids(), ['armorBreak', 'bossArrive', 'shieldHit', 'strikeReady']);
  out.length = 0;
  w.scan(s, 0.9, out, isReady);
  assert.deepEqual(out, [], 'každé len raz');
  // odpočet: tiknutia pri 3, 2, 1 s
  s.countdown = 12;
  w.scan(s, 1, out, isReady);
  const ticks = [];
  for (let c = 11.9; c > 0; c -= 1 / 30) {
    s.countdown = c;
    out.length = 0;
    w.scan(s, 2, out, isReady);
    for (const x of out) if (x.id === 'tick') ticks.push(x.p.n);
  }
  assert.deepEqual(ticks, [3, 2, 1]);
  // poplach pri integrite 3 a menej
  s.integrity = 3;
  assert.equal(w.scan(s, 3, out, isReady).alarm, 1);
  s.integrity = 4;
  assert.equal(w.scan(s, 3, out, isReady).alarm, 0);
  s.phase = 'won';
  s.integrity = 2;
  assert.equal(w.scan(s, 3, out, isReady).alarm, 0, 'po konci levelu ticho');
  // nový level: znova len zapamätá
  const s2 = fakeState();
  s2.towers[0].flash = 0.12;
  out.length = 0;
  w.scan(s2, 4, out, isReady);
  assert.deepEqual(out, []);
});

// ---------------------------------------------------------------- mix s náhradou AudioContextu

test('mix: každý recept sa postaví bez chyby, hlasy sa po dohraní odpoja, strop hlasov drží', () => {
  const ctx = fakeContext();
  const mix = createMixer(ctx, { mapW: 10 });
  const base = ctx.live.size;
  const p = { size: 1, power: 2, i: 1, n: 2 };
  let t = 0;
  for (const id of Object.keys(CUES)) {
    t += 0.5;
    ctx.advance(t);
    assert.equal(mix.play(id, 5, p, t), true, id);
  }
  ctx.advance(t + 5);
  assert.equal(ctx.live.size, base, 'všetky uzly krátkych zvukov sa odpojili');
  for (const l of LOOPS) mix.setLoop(l, 1, t + 5, 10);
  assert.equal(mix.loopsActive(), 4);
  mix.silenceLoops(t + 6);
  assert.equal(mix.loopsActive(), 0);
  // veľká vlna: stovky udalostí v jednej snímke
  const ctx2 = fakeContext();
  const mix2 = createMixer(ctx2, { mapW: 10 });
  let maxV = 0;
  for (let f = 0; f < 120; f++) {
    const now = f / 60;
    ctx2.advance(now);
    for (let k = 0; k < 40; k++) {
      const ids = ['gun', 'kill', 'arc', 'boom', 'r_explosion', 'acidSplash', 'leak', 'shieldHit'];
      mix2.play(ids[k % ids.length], k % 10, { size: 1, power: 1 }, now);
      // rovnaký zvuk o kúsok neskôr (iný hlas) – limity ho aj tak stopnú
    }
    mix2.setLoop('flame', 1, now);
    mix2.setLoop('cryo', 1, now);
    mix2.setLoop('alarm', 1, now);
    mix2.setLoop('hum', 1, now, 20);
    maxV = Math.max(maxV, mix2.voices(now));
  }
  assert.ok(maxV <= 20, `najviac 20 hlasov (bolo ${maxV})`);
  const st = mix2.limiter.stats();
  assert.ok(st.peak <= DEFAULT_LIMITS.maxVoices);
  assert.ok(st.rejected > 0);
});

// ---------------------------------------------------------------- nastavenie

test('nastavenie zvuku: predvolené, uloženie pod vlastným kľúčom, poškodené dáta', () => {
  assert.deepEqual(defaultAudioSettings(), { sfx: true, hum: true, volume: 'medium', muted: false });
  const st = memoryStorage();
  st.setItem(KEY_PROFILE, 'profil');
  assert.deepEqual(loadAudioSettings(st), defaultAudioSettings());
  saveAudioSettings(st, { sfx: false, hum: true, volume: 'loud', muted: true });
  assert.deepEqual(loadAudioSettings(st), { sfx: false, hum: true, volume: 'loud', muted: true });
  assert.notEqual(KEY_AUDIO, KEY_PROFILE);
  assert.equal(st.getItem(KEY_PROFILE), 'profil', 'profil hráča sa nemení');
  st.setItem(KEY_AUDIO, '{zlé');
  assert.deepEqual(loadAudioSettings(st), defaultAudioSettings());
  st.setItem(KEY_AUDIO, JSON.stringify({ sfx: 'áno', volume: 'ohlušujúca', hum: false }));
  assert.deepEqual(loadAudioSettings(st), { sfx: true, hum: false, volume: 'medium', muted: false });
  assert.deepEqual(loadAudioSettings(null), defaultAudioSettings());
  assert.equal(saveAudioSettings(null, defaultAudioSettings()), false);
  let v = 'medium';
  const seen = [];
  for (let i = 0; i < 3; i++) { v = nextVolume(v); seen.push(v); }
  assert.deepEqual(seen.sort(), VOLUMES.slice().sort());
});

test('bez Web Audio hra beží potichu a bez chýb; prepínače sa ukladajú', () => {
  const st = memoryStorage();
  const a = createAudio(st);
  assert.equal(a.available, false);
  a.unlock();
  a.onEvent({ type: 'kill', x: 1, y: 1, a: 'drone', b: 0 }, null);
  a.update(fakeState(), 'game', false, false);
  a.ui('uiBuild', 2);
  let changes = 0;
  const off = a.onChange(() => changes++);
  a.toggleMute();
  a.toggleSfx();
  a.toggleHum();
  a.cycleVolume();
  off();
  a.toggleMute();
  assert.equal(changes, 4, 'odber zmien a jeho zrušenie');
  assert.deepEqual(loadAudioSettings(st), { sfx: false, hum: false, volume: 'loud', muted: false });
});
