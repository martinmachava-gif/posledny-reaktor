// Nastavenie zvuku (kapitola 14): efekty, hukot reaktora, hlasitosť a vypnutie všetkého zvuku (klávesa M,
// tlačidlo reproduktora). Ukladá sa pod vlastným kľúčom – profil hráča a jeho verzia sa nemenia.
// Bez DOM – storage sa odovzdáva (v testoch náhrada).

export const KEY_AUDIO = 'posledny-reaktor.zvuk';

export const VOLUMES = ['quiet', 'medium', 'loud'];
// Hlasitosť celého výstupu za kompresorom
export const VOLUME_GAIN = { quiet: 0.35, medium: 0.6, loud: 0.9 };

export function defaultAudioSettings() {
  return { sfx: true, hum: true, volume: 'medium', muted: false };
}

// Načíta nastavenie; poškodené alebo chýbajúce hodnoty nahradí predvolenými
export function loadAudioSettings(storage) {
  const s = defaultAudioSettings();
  let raw = null;
  try {
    raw = storage ? storage.getItem(KEY_AUDIO) : null;
  } catch {
    raw = null;
  }
  if (!raw) return s;
  let o;
  try {
    o = JSON.parse(raw);
  } catch {
    return s;
  }
  if (!o || typeof o !== 'object') return s;
  if (typeof o.sfx === 'boolean') s.sfx = o.sfx;
  if (typeof o.hum === 'boolean') s.hum = o.hum;
  if (VOLUMES.includes(o.volume)) s.volume = o.volume;
  if (typeof o.muted === 'boolean') s.muted = o.muted;
  return s;
}

export function saveAudioSettings(storage, s) {
  if (!storage) return false;
  try {
    storage.setItem(KEY_AUDIO, JSON.stringify({ sfx: !!s.sfx, hum: !!s.hum, volume: s.volume, muted: !!s.muted }));
    return true;
  } catch {
    return false;
  }
}

export function nextVolume(v) {
  const i = VOLUMES.indexOf(v);
  return VOLUMES[(i + 1) % VOLUMES.length];
}
