// Príprava nahraných zvukov (kapitola 14, „Nahrané zvuky (verzia 2)“): node tools/zvuky-priprava.mjs
//
// Potrebuje ffmpeg (s libmp3lame) a originály balíka Kenney Sci-Fi Sounds 1.0 v tools/kandidati/ogg/.
// 1. zvuky/<nahrávka>.mp3 – len nahrávky z tabuľky SAMPLES (js/audio/samples.js): mono, 44,1 kHz, MP3 CBR
//    96 kb/s, úsek alebo odstrihnuté ticho, nábeh a dobeh, špička −1 dBFS. Staré súbory, ktoré tabuľka
//    už nepoužíva, sa zmažú.
// 2. tools/kandidati/mp3/*.mp3 – všetky originály do MP3 (mono, bez úprav) pre vývojovú stránku; len lokálne.
// 3. zvuky/LICENCIA.txt – zdroj a licencia.
// Opakovateľné: výmena nahrávky = zmena riadka v tabuľke a nové spustenie.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SAMPLES, sampleName, shapeClip } from '../js/audio/samples.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OGG = join(ROOT, 'tools', 'kandidati', 'ogg');
const MP3_ALL = join(ROOT, 'tools', 'kandidati', 'mp3');
const OUT = join(ROOT, 'zvuky');
const SR = 44100;
const BITRATE = '96k';

function findFfmpeg() {
  for (const p of [process.env.FFMPEG, '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', 'ffmpeg']) {
    if (!p) continue;
    try {
      execFileSync(p, ['-version'], { stdio: 'ignore' });
      return p;
    } catch { /* skús ďalší */ }
  }
  throw new Error('Nenašiel som ffmpeg (nastav premennú FFMPEG).');
}
const FF = findFfmpeg();

// Originál → mono float vzorky 44,1 kHz
function decode(file) {
  const buf = execFileSync(FF, ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(SR), '-f', 'f32le', 'pipe:1'], {
    maxBuffer: 1 << 28,
  });
  const copy = new Uint8Array(buf);
  return new Float32Array(copy.buffer, 0, copy.length >> 2);
}

// Mono float vzorky → MP3 CBR
function encode(data, file) {
  execFileSync(FF, [
    '-v', 'error', '-y', '-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', 'pipe:0',
    '-map_metadata', '-1', '-id3v2_version', '0', '-write_id3v1', '0',
    '-codec:a', 'libmp3lame', '-b:a', BITRATE, '-ar', String(SR), '-ac', '1', file,
  ], { input: Buffer.from(data.buffer, data.byteOffset, data.byteLength) });
}

if (!existsSync(OGG)) {
  console.error(`Chýbajú originály v ${OGG} (balík Kenney Sci-Fi Sounds 1.0).`);
  process.exit(1);
}
mkdirSync(OUT, { recursive: true });
mkdirSync(MP3_ALL, { recursive: true });

// 1. nahrávky pre hru
const used = new Map(); // názov súboru → riadok tabuľky
for (const [id, spec] of Object.entries(SAMPLES)) {
  const name = sampleName(spec);
  const prev = used.get(name);
  if (prev && JSON.stringify(SAMPLES[prev].cut || null) !== JSON.stringify(spec.cut || null)) {
    throw new Error(`Nahrávka ${name} je v tabuľke dvakrát s rôznym úsekom (${prev}, ${id}).`);
  }
  used.set(name, id);
}
const rows = [];
for (const [name, id] of used) {
  const spec = SAMPLES[id];
  const src = join(OGG, spec.file + '.ogg');
  if (!existsSync(src)) throw new Error(`Chýba originál ${src} (riadok ${id}).`);
  const shaped = shapeClip(decode(src), SR, spec);
  const out = join(OUT, name + '.mp3');
  encode(shaped, out);
  let peak = 0;
  for (const v of shaped) peak = Math.max(peak, Math.abs(v));
  rows.push({ id, name, dur: shaped.length / SR, kB: statSync(out).size / 1024, peak });
}
for (const f of readdirSync(OUT)) {
  if (f.endsWith('.mp3') && !used.has(f.slice(0, -4))) {
    unlinkSync(join(OUT, f));
    console.log('zmazaný nepoužitý súbor', f);
  }
}

// 2. všetky originály do MP3 pre vývojovú stránku (len chýbajúce alebo staršie)
let converted = 0;
for (const f of readdirSync(OGG)) {
  if (!f.endsWith('.ogg')) continue;
  const src = join(OGG, f);
  const dst = join(MP3_ALL, f.replace(/\.ogg$/, '.mp3'));
  if (existsSync(dst) && statSync(dst).mtimeMs >= statSync(src).mtimeMs) continue;
  encode(decode(src), dst);
  converted++;
}

// 3. licencia
writeFileSync(join(OUT, 'LICENCIA.txt'), [
  'Nahrané zvuky hry Posledný reaktor',
  '',
  'Zdroj: Kenney – Sci-Fi Sounds 1.0 (www.kenney.nl)',
  'https://www.kenney.nl/assets/sci-fi-sounds',
  'https://opengameart.org/content/sci-fi-sounds',
  '',
  'Licencia: Creative Commons Zero, CC0 1.0 (voľné dielo, uvedenie autora nie je povinné)',
  'https://creativecommons.org/publicdomain/zero/1.0/',
  '',
  'Súbory sú upravené (mono, výrez, nábeh a dobeh, normalizácia, MP3 96 kb/s) skriptom tools/zvuky-priprava.mjs',
  'podľa tabuľky v js/audio/samples.js.',
  '',
  'Použité nahrávky:',
  ...rows.map((r) => `  ${r.name}.mp3 – ${SAMPLES[r.id].label}`),
  '',
].join('\n'));

let total = 0;
for (const f of readdirSync(OUT)) total += statSync(join(OUT, f)).size;
console.log('zvuk hry'.padEnd(22), 'súbor'.padEnd(24), 'kB'.padStart(6), 'trvanie s'.padStart(10));
for (const r of rows) {
  console.log(SAMPLES[r.id].label.padEnd(22), (r.name + '.mp3').padEnd(24), r.kB.toFixed(1).padStart(6), r.dur.toFixed(3).padStart(10));
}
console.log(`spolu priečinok zvuky/: ${(total / 1024).toFixed(1)} kB; prevedených originálov do kandidati/mp3: ${converted}`);
