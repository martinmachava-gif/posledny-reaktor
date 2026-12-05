// Zvuk hry (kapitola 14): odomknutie pri prvom ťuknutí, udalosti simulácie → zvuky, trvalé zvuky podľa
// stavu hry, nastavenie. Keď prehliadač Web Audio nemá alebo ho zablokuje, všetko je ticho a bez chýb.
// Oddelené od simulácie aj kreslenia: main.js len odovzdáva udalosti a raz za snímku stav.

import { MAP_W } from '../sim/map.js';
import { starsFor } from '../sim/modifiers.js';
import { strikeReady } from '../sim/game.js';
import { cueForEvent, createWatcher } from './cues.js';
import { createMixer } from './mixer.js';
import { createSampleBank } from './samples.js';
import {
  loadAudioSettings, saveAudioSettings, VOLUME_GAIN, nextVolume,
} from './settings.js';

// Hviezdičky na koncovej obrazovke dopadajú po 0,9 s + 0,35 s + i × 0,35 s (hud.js, css)
const STAR_AT = (i) => 0.9 + 0.35 + i * 0.35 + 0.2;

export function createAudio(storage) {
  const settings = loadAudioSettings(storage);
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext || null;
  const doc = globalThis.document || null;
  let ctx = null;
  let mixer = null;
  let broken = !AC;
  let primedIos = false;
  let resumeWanted = true;
  const watcher = createWatcher();
  const out = [];
  const listeners = new Set();
  // Nahrané zvuky: sťahujú sa hneď (na pozadí), dekódujú až po vzniku kontextu. Kým nie sú, hrá skladaný zvuk.
  const bank = createSampleBank();
  if (doc && !broken) safe(() => bank.preload());

  function safe(fn) {
    try {
      return fn();
    } catch {
      return undefined;
    }
  }

  // Kontext vzniká až pri geste hráča (inak ho prehliadač zablokuje a hlási varovanie)
  function ensure() {
    if (broken || settings.muted) return false;
    if (ctx) return true;
    try {
      ctx = new AC({ latencyHint: 'interactive' });
      mixer = createMixer(ctx, { mapW: MAP_W, volume: VOLUME_GAIN[settings.volume], samples: bank });
      mixer.setSfx(settings.sfx);
      mixer.setHum(settings.hum);
      if (ctx.addEventListener) ctx.addEventListener('statechange', notify);
      if (doc) safe(() => bank.decode(ctx));
    } catch {
      ctx = null;
      mixer = null;
      broken = true;
      return false;
    }
    return true;
  }

  // Obsluha gesta: vytvorí / prebudí kontext. resume() musí zaznieť priamo v obsluhe gesta (iOS).
  function unlock() {
    if (!ensure()) return;
    if (doc && doc.hidden) return;
    if (ctx.state !== 'running' && resumeWanted) {
      safe(() => {
        const pr = ctx.resume();
        if (pr && pr.catch) pr.catch(() => {});
      });
    }
    // iOS: krátky tichý zvuk v geste odomkne výstup natrvalo
    if (!primedIos) {
      primedIos = true;
      safe(() => {
        const buf = ctx.createBuffer(1, 1, ctx.sampleRate);
        const s = ctx.createBufferSource();
        s.buffer = buf;
        s.connect(ctx.destination);
        s.start(0);
        s.onended = () => safe(() => s.disconnect());
      });
    }
  }

  if (doc && !broken) {
    for (const type of ['pointerdown', 'touchend', 'keydown', 'click']) {
      doc.addEventListener(type, unlock, { capture: true, passive: true });
    }
    // skrytá záložka: všetko stíchne a kontext sa uspí; po návrate ho prebudí ďalšie gesto alebo hneď
    doc.addEventListener('visibilitychange', () => {
      if (!ctx) return;
      if (doc.hidden) {
        if (mixer) mixer.silenceLoops();
        safe(() => {
          const pr = ctx.suspend();
          if (pr && pr.catch) pr.catch(() => {});
        });
      } else if (!settings.muted) {
        safe(() => {
          const pr = ctx.resume();
          if (pr && pr.catch) pr.catch(() => {});
        });
      }
    });
  }

  function running() {
    return !!(mixer && ctx.state === 'running' && !settings.muted);
  }

  function play(c, when) {
    if (!settings.sfx) return false;
    return safe(() => mixer.play(c.id, c.x, c.p, when)) || false;
  }

  // Udalosť simulácie (volá sa z processEvents pre každú udalosť)
  function onEvent(ev, state) {
    if (!running()) return;
    const c = cueForEvent(ev);
    if (!c) return;
    play(c);
    if (ev.type === 'gameOver' && ev.a && state && settings.sfx) {
      const n = starsFor(state.integrity);
      const t0 = ctx.currentTime;
      for (let i = 0; i < n; i++) safe(() => mixer.play('star', null, { i }, t0 + STAR_AT(i)));
    }
  }

  // Raz za snímku: výstrely veží, bossovia, štíty, tiknutia a trvalé zvuky podľa stavu hry.
  // `active` = hra beží (obrazovka hry, nie pauza, nie okno, viditeľná záložka).
  function update(state, screen, paused, modal) {
    if (!running()) return;
    const inGame = !!state && screen === 'game';
    const active = inGame && !paused && !modal && !(doc && doc.hidden);
    const now = ctx.currentTime;
    let lv = null;
    if (inGame) {
      out.length = 0;
      lv = watcher.scan(state, now, out, strikeReady);
      if (active) for (const c of out) play(c);
    } else watcher.reset();
    const sfxOn = settings.sfx && active && lv;
    safe(() => {
      mixer.setLoop('flame', sfxOn ? lv.flame : 0, now);
      mixer.setLoop('cryo', sfxOn ? lv.cryo : 0, now);
      mixer.setLoop('alarm', sfxOn ? lv.alarm : 0, now);
      const humOn = settings.hum && active && state && (state.phase === 'run' || state.phase === 'ready');
      // rozladenie hukotu: pri plnej integrite 3 centy, pri 1 asi 30 centov
      const detune = state ? 3 + Math.max(0, 10 - state.integrity) * 3 : 3;
      mixer.setLoop('hum', humOn ? 1 : 0, now, detune);
    });
  }

  // Zvuk rozhrania (otvorenie ponuky, stavba, vylepšenie, predaj, vrátenie, nedá sa)
  function ui(id, x = null) {
    if (!running()) return;
    play({ id, x, p: null });
  }

  function apply() {
    if (!mixer) return;
    const now = ctx.currentTime;
    mixer.setVolume(VOLUME_GAIN[settings.volume], now);
    mixer.setSfx(settings.sfx, now);
    mixer.setHum(settings.hum, now);
  }

  function notify() {
    for (const fn of listeners) safe(() => fn(settings));
  }

  function change(patch) {
    Object.assign(settings, patch);
    saveAudioSettings(storage, settings);
    if (settings.muted) {
      if (ctx) {
        resumeWanted = false;
        // všetko rozohrané sa umlčí a kontext sa uspí až po krátkom dobehu – inak by zvyšky zvukov
        // dohrali po opätovnom zapnutí
        if (mixer) safe(() => mixer.stopAll());
        setTimeout(() => {
          if (!settings.muted || !ctx) return;
          safe(() => {
            const pr = ctx.suspend();
            if (pr && pr.catch) pr.catch(() => {});
          });
        }, 90);
      }
    } else {
      resumeWanted = true;
      // zmena prišla z gesta (klávesa M, tlačidlo) – kontext sa smie vytvoriť a prebudiť
      unlock();
      apply();
    }
    notify();
  }

  return {
    onEvent,
    update,
    ui,
    unlock,
    get settings() { return settings; },
    get available() { return !broken; },
    get state() { return ctx ? ctx.state : 'none'; },
    get context() { return ctx; },
    get mixer() { return mixer; },
    get samples() { return bank; },
    toggleMute() { change({ muted: !settings.muted }); },
    toggleSfx() { change({ sfx: !settings.sfx }); },
    toggleHum() { change({ hum: !settings.hum }); },
    cycleVolume() { change({ volume: nextVolume(settings.volume) }); },
    // Odber zmien nastavenia; vráti funkciu na zrušenie odberu
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
