// Limity proti hluku (kapitola 14) – čistá logika bez Web Audio, aby sa dala testovať.
//
// - Rovnaký zvuk sa nespustí častejšie než raz za minGap (predvolene 50 ms skutočného času).
// - Naraz hrá najviac maxVoices krátkych zvukov. Keď je plno, dôležitejšia vrstva vytlačí najstarší
//   hlas menej dôležitej vrstvy (A > B > C); vrstva C sa vtedy nespustí.
// - Vrstva C (textúra) sa stíši, keď sa jej zvuky pokúšajú hrať príliš často (veľa veží).
// Čas `now` je čas zvukového kontextu (skutočné sekundy), nie herný čas – pri rýchlosti ×3 teda
// nie je zvukov trojnásobok.

export const LAYER_RANK = { A: 3, B: 2, C: 1 };

export const DEFAULT_LIMITS = {
  maxVoices: 16, // krátke zvuky; trvalé (plameň, kryo, poplach, hukot) sú najviac 4 ďalšie → spolu ≤ 20
  minGap: 0.05,
  duckWindow: 0.5, // za koľko sekúnd sa počítajú pokusy vrstvy C
  duckFree: 4, // toľko pokusov vrstvy C v okne sa ešte nestišuje
  duckMin: 0.35,
};

export function createLimiter(opts = {}) {
  const o = Object.assign({}, DEFAULT_LIMITS, opts);
  const voices = []; // { id, layer, start, end, handle }
  const lastStart = new Map(); // id → čas posledného spustenia
  const cTimes = new Float64Array(64); // kruhový zoznam časov pokusov vrstvy C
  let cHead = 0;
  let cCount = 0;
  let peak = 0;
  let started = 0;
  let rejected = 0;

  function prune(now) {
    let w = 0;
    for (let i = 0; i < voices.length; i++) {
      const v = voices[i];
      if (v.end > now) voices[w++] = v;
    }
    voices.length = w;
  }

  // Môže zvuk hrať? Vráti { ok, evict } – evict = hlas, ktorý treba stíšiť a uvoľniť (alebo null).
  function request(id, layer, now, gap) {
    if (layer === 'C') {
      cTimes[cHead] = now;
      cHead = (cHead + 1) % cTimes.length;
      if (cCount < cTimes.length) cCount++;
    }
    const g = gap === undefined ? o.minGap : gap;
    const last = lastStart.get(id);
    if (last !== undefined && now - last < g - 1e-9 && now >= last) {
      rejected++;
      return { ok: false, evict: null };
    }
    prune(now);
    if (voices.length < o.maxVoices) return { ok: true, evict: null };
    // plno: vytlač najstarší hlas najmenej dôležitej vrstvy, ktorá je pod touto
    const rank = LAYER_RANK[layer] || 1;
    let victim = -1;
    for (let i = 0; i < voices.length; i++) {
      const r = LAYER_RANK[voices[i].layer] || 1;
      if (r >= rank) continue;
      if (victim < 0) victim = i;
      else {
        const rv = LAYER_RANK[voices[victim].layer] || 1;
        if (r < rv || (r === rv && voices[i].start < voices[victim].start)) victim = i;
      }
    }
    if (victim < 0) {
      rejected++;
      return { ok: false, evict: null };
    }
    const ev = voices[victim];
    voices.splice(victim, 1);
    return { ok: true, evict: ev };
  }

  // Zaznamená spustený hlas (po úspešnom request)
  function add(id, layer, now, end, handle = null) {
    lastStart.set(id, now);
    voices.push({ id, layer, start: now, end, handle });
    started++;
    if (voices.length > peak) peak = voices.length;
  }

  // Hlasitosť vrstvy C podľa toho, koľko sa jej zvukov pokúšalo hrať v poslednom okne
  function cDuck(now) {
    let n = 0;
    for (let i = 0; i < cCount; i++) {
      const t = cTimes[i];
      if (now - t <= o.duckWindow && now >= t) n++;
    }
    if (n <= o.duckFree) return 1;
    return Math.max(o.duckMin, Math.sqrt(o.duckFree / n));
  }

  function active(now) {
    prune(now);
    return voices.length;
  }

  // Vyprázdni zoznam hlasov a vráti ich (stlmenie všetkého zvuku – mixer ich umlčí)
  function drain() {
    const list = voices.slice();
    voices.length = 0;
    return list;
  }

  function reset() {
    voices.length = 0;
    lastStart.clear();
    cCount = 0;
    cHead = 0;
  }

  return {
    request, add, cDuck, active, reset, prune, drain,
    get limits() { return o; },
    stats() { return { peak, started, rejected }; },
  };
}
