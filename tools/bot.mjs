// Hranie bez grafiky: node tools/bot.mjs [pokusov] [levely, napr. 1,2,5] [boty, napr. smart,naive]
// Vypíše tabuľku level × bot × režim: výhry, priemerná zvyšná integrita, hviezdičky,
// vlna prvého úniku, vlna prvej tesnej situácie (stroj menej ako 2,5 bunky od reaktora), vlna prehry,
// úniky po tretinách vĺn (podiel stratenej integrity vo vlnách 1. / 2. / 3. tretiny), dĺžka výhry v minútach.
// Ďalej podiel pokusov s 10/10 (výhra bez úniku), podiel prehier a podiel „medzi“ (výhra s únikmi).
// Ladenie bez úpravy súborov: TUNE='{"L3.startCredits":150,"TOWERS.amp.cost":80}' node tools/bot.mjs
// Len vybrané režimy: MODES=normal node tools/bot.mjs
// Citlivosť (kapitola 11, cieľ 1): SENS=0.9,1,1.1 node tools/bot.mjs 40 1,2 – pre bežného bota vypíše úspešnosť,
// priemernú integritu a podiel krajností (10/10 alebo prehra) pri každom násobku života strojov.

import { playLevel, applyTune } from './bots.mjs';
import { LEVELS } from '../js/data/levels.js';

if (process.env.TUNE) applyTune(JSON.parse(process.env.TUNE));

const count = Number(process.argv[2]) || 10;
const onlyLevels = process.argv[3] ? process.argv[3].split(',').map(Number) : null;
const BOTS = [
  { id: 'lazy', kind: 'lazy', label: 'lenivý' },
  { id: 'naive', kind: 'naive', label: 'naivný' },
  { id: 'casual', kind: 'casual', label: 'bežný' },
  { id: 'smart', kind: 'smart', label: 'rozumný' },
  { id: 'nostrike', kind: 'smart', label: 'rozumný bez zásahov', opts: { noStrikes: true } },
  { id: 'mono', kind: 'smart', label: 'rozumný 1 energia', opts: { mono: true } },
  { id: 'noamp', kind: 'smart', label: 'rozumný bez zosilň.', opts: { noAmp: true } },
];
const onlyBots = process.argv[4] ? process.argv[4].split(',') : null;
const bots = BOTS.filter((b) => !onlyBots || onlyBots.includes(b.id));
const modes = (process.env.MODES || 'normal,hard').split(',');

const pad = (s, n) => String(s).padEnd(n);
const lpad = (s, n) => String(s).padStart(n);
const median = (a) => {
  if (!a.length) return '–';
  const b = a.slice().sort((x, y) => x - y);
  return b[Math.floor((b.length - 1) / 2)];
};

const t0 = Date.now();

if (process.env.SENS) {
  // citlivosť bežného bota na život strojov
  const muls = process.env.SENS.split(',').map(Number);
  console.log(`\nCitlivosť bežného bota, ${count} pokusov; výhry / priem. integrita / krajnosti (10/10 + prehra)\n`);
  console.log(pad('lvl', 4) + pad('režim', 8) + muls.map((m) => lpad('×' + m, 22)).join('') + lpad('Δvýhry', 9) + lpad('Δinteg', 8));
  for (const level of LEVELS) {
    if (onlyLevels && !onlyLevels.includes(level.id)) continue;
    for (const mode of modes) {
      const rows = [];
      for (const m of muls) {
        let wins = 0;
        let integ = 0;
        let ext = 0;
        for (let i = 0; i < count; i++) {
          const r = playLevel(level.id, mode, 'casual', i, { hpMul: m });
          if (r.won) wins++;
          integ += r.integrity;
          if (!r.won || r.integrity === 10) ext++;
        }
        rows.push({ w: (100 * wins) / count, i: integ / count, x: (100 * ext) / count });
      }
      const ws = rows.map((r) => r.w);
      const is = rows.map((r) => r.i);
      console.log(
        pad(level.id, 4) + pad(mode === 'hard' ? 'ťažký' : 'normál', 8) +
        rows.map((r) => lpad(`${Math.round(r.w)}% ${r.i.toFixed(1)} ${Math.round(r.x)}%`, 22)).join('') +
        lpad(Math.round(Math.max(...ws) - Math.min(...ws)), 9) + lpad((Math.max(...is) - Math.min(...is)).toFixed(1), 8),
      );
    }
  }
  console.log(`\n(Δ = najväčší rozdiel medzi násobkami; ${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  process.exit(0);
}

console.log(`\n${count} pokusov na bunku tabuľky\n`);
console.log(
  pad('lvl', 4) + pad('režim', 8) + pad('bot', 21) + lpad('výhry', 9) + lpad('integ.', 8) +
  lpad('★3/★2/★1', 10) + lpad('10/10', 6) + lpad('prehra', 7) + lpad('medzi', 6) + lpad('únik', 6) + lpad('tesno', 7) + lpad('vlna prehry', 12) + lpad('úniky po tretinách', 20) +
  lpad('min', 6),
);
for (const level of LEVELS) {
  if (onlyLevels && !onlyLevels.includes(level.id)) continue;
  for (const mode of modes) {
    for (const b of bots) {
      if (mode === 'hard' && (b.id === 'mono' || b.id === 'noamp')) continue;
      if (b.id === 'noamp' && !level.towers.includes('amp')) continue;
      let wins = 0;
      let perfect = 0;
      let integ = 0;
      const st = [0, 0, 0, 0];
      const leaks = [];
      const close = [];
      const lostAt = [];
      let time = 0;
      let wonTime = 0;
      const thirds = [0, 0, 0];
      for (let i = 0; i < count; i++) {
        const r = playLevel(level.id, mode, b.kind, i, b.opts || {});
        if (r.won) wins++;
        if (r.won && r.integrity === 10) perfect++;
        integ += r.integrity;
        st[r.stars]++;
        if (r.firstLeak) leaks.push(r.firstLeak);
        if (r.firstClose) close.push(r.firstClose);
        if (!r.won) lostAt.push(r.wave);
        time += r.time;
        if (r.won) wonTime += r.time;
        for (let w = 1; w < r.leaks.length; w++) thirds[Math.min(2, Math.floor(((w - 1) * 3) / level.waves))] += r.leaks[w];
      }
      const lt = thirds[0] + thirds[1] + thirds[2];
      const thirdsTxt = lt ? thirds.map((x) => Math.round((100 * x) / lt)).join('/') + ' %' : '–';
      console.log(
        pad(level.id, 4) + pad(mode === 'hard' ? 'ťažký' : 'normál', 8) + pad(b.label, 21) +
        lpad(`${wins}/${count}`, 6) + lpad(`${Math.round((100 * wins) / count)}%`, 5) +
        lpad((integ / count).toFixed(1), 6) +
        lpad(`${st[3]}/${st[2]}/${st[1]}`, 10) +
        lpad(Math.round((100 * perfect) / count) + '%', 6) + lpad(Math.round((100 * (count - wins)) / count) + '%', 7) +
        lpad(Math.round((100 * (wins - perfect)) / count) + '%', 6) +
        lpad(median(leaks), 6) + lpad(median(close), 7) + lpad(lostAt.length ? median(lostAt) + '/' + level.waves : '–', 12) +
        lpad(thirdsTxt, 20) + lpad(wins ? (wonTime / wins / 60).toFixed(1) : '–', 6),
      );
    }
  }
}
console.log(`\n(10/10 = výhra bez úniku, medzi = výhra s únikmi; únik, tesno, vlna prehry = medián; min = priemerná dĺžka výhry v minútach hry; ${((Date.now() - t0) / 1000).toFixed(0)} s)`);
