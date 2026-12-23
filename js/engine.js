// Zasady X01. Mecz to lista podejść, a cały stan powstaje przez jej odtworzenie, więc cofanie = usunięcie ostatniego podejścia.
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const SINGLES = [...range(1, 20), 25], DOUBLES = [...range(1, 20).map(n => n * 2), 50], TREBLES = range(1, 20).map(n => n * 3);
const DARTS = [...new Set([0, ...SINGLES, ...DOUBLES, ...TREBLES])];
const LAST = { double: new Set(DOUBLES), master: new Set([...DOUBLES, ...TREBLES]), single: new Set(DARTS.filter(Boolean)) };

const add = (set, values) => new Set([...set].flatMap(a => [...values].map(b => a + b)));
const TWO = add(DARTS, DARTS);
const THREE = add(TWO, DARTS);
// Pudła (0) są w DARTS, więc każda pozycja w OPENING to double trafiony dowolną z trzech lotek.
const OPENING = add(LAST.double, TWO);
const FINISH = Object.fromEntries(Object.entries(LAST).map(([out, last]) => [out, [null, last, add(last, DARTS), add(last, TWO)]]));

export const need = cfg => cfg.mode === 'bo' ? Math.ceil(cfg.n / 2) : cfg.n;
export const minFinish = (left, out) => [1, 2, 3].find(k => FINISH[out][k].has(left)) ?? null;

export function replay(m) {
  const count = m.players.length, target = need(m.cfg);
  const wins = Array(count).fill(0), legs = [];
  let leg, winner = null;
  const newLeg = () => {
    const starter = (m.starter + legs.length) % count;
    leg = { starter, turn: starter, winner: null, visits: [],
      left: Array(count).fill(m.cfg.start), open: Array(count).fill(m.cfg.in !== 'double') };
    legs.push(leg);
  };
  newLeg();
  for (const v of m.visits) {
    if (winner !== null) break;
    const p = leg.turn, before = leg.left[p];
    leg.left[p] -= v.s;
    if (v.s) leg.open[p] = true;
    leg.visits.push({ ...v, p, before, left: leg.left[p] });
    if (leg.left[p] === 0) {
      leg.winner = p;
      if (++wins[p] === target) winner = p; else newLeg();
    } else leg.turn = (p + 1) % count;
  }
  return { legs, leg, wins, winner };
}

// Najwięcej lotek, które w podejściu o sumie s mogły polecieć przy stanie do skończenia jedną lotką.
function maxAttempts(left, s, darts, out, finishing) {
  const go = (rem, sum, k) => {
    if (k === 0) return sum === 0 ? 0 : -Infinity;
    let best = -Infinity;
    for (const v of DARTS) {
      if (v > sum || (k === 1 && v !== sum)) continue;
      const next = rem - v, end = finishing && k === 1;
      if (end ? !(next === 0 && LAST[out].has(v)) : next < (out === 'single' ? 1 : 2)) continue;
      best = Math.max(best, go(next, sum - v, k - 1));
    }
    return best + (LAST[out].has(rem) ? 1 : 0);
  };
  return Math.max(0, go(left, s, darts));
}

/** Ocena wpisanej sumy: error | checkout (darts: [{k, max}]) | ok; max = ile lotek mogło iść na double. Przekroczenie wpisuje się jako 0. */
export function classify({ left, open }, s, out) {
  if (!Number.isInteger(s) || s < 0 || !THREE.has(s)) return { type: 'error', msg: 'Takiej sumy nie da się rzucić trzema lotkami' };
  if (!open && s && !OPENING.has(s)) return { type: 'error', msg: 'Ta suma nie zawiera doubla na wejście' };
  const over = { type: 'error', msg: 'Za dużo punktów. Przy przekroczeniu wpisz 0' };
  if (s > left || (left - s === 1 && out !== 'single')) return over;
  const min = minFinish(left, out);
  const max = (k, end) => out === 'single' ? 0 : maxAttempts(left, s, k, out, end);
  if (s === left) {
    if (!min) return over;
    return { type: 'checkout', darts: range(min, 3).map(k => ({ k, max: max(k, true) })) };
  }
  // 0 to także przekroczenie, więc lotki na double mogły polecieć po wcześniejszych trafieniach.
  if (s === 0) return { type: 'ok', max: open && min && out !== 'single' ? 4 - min : 0 };
  return { type: 'ok', max: open ? max(3, false) : 0 };
}

const CHART = {};
const chart = (from, text) => text.split(',').forEach((r, i) => { if (r) CHART[from - i] = r.split(' '); });
chart(170, 'T20 T20 BULL,,,T20 T19 BULL,,,T20 T18 BULL,,,T20 T17 BULL,T20 T20 D20,,T20 T20 D19,T20 T19 D20,T20 T20 D18,T20 T19 D19,T20 T18 D20,T20 T19 D18,T20 T20 D16,T20 T17 D20');
chart(150, 'T20 T18 D18,T20 T19 D16,T20 T20 D14,T20 T17 D18,T20 T18 D16,T20 T15 D20,T20 T20 D12,T20 T17 D16,T20 T14 D20,T20 T19 D12');
chart(140, 'T20 T20 D10,T20 T13 D20,T20 T18 D12,T20 T19 D10,T20 T20 D8,T20 T17 D12,T20 T14 D16,T20 T19 D8,T20 T16 D12,T20 T13 D16');
chart(130, 'T20 T18 D8,T19 T16 D12,T18 T14 D16,T20 T17 D8,T19 T19 D6,T18 T13 D16,T20 T16 D8,T19 T16 D9,T18 T18 D7,T20 T11 D14');
chart(120, 'T20 20 D20,T19 T12 D13,T20 18 D20,T20 17 D20,T20 16 D20,T20 15 D20,T20 14 D20,T20 13 D20,T20 12 D20,T20 11 D20');
chart(110, 'T20 10 D20,T20 9 D20,T20 16 D16,T19 10 D20,T20 6 D20,T20 5 D20,T18 10 D20,T19 6 D20,T20 10 D16,T17 10 D20');
chart(100, 'T20 D20,T19 10 D16,T20 D19,T19 D20,T20 D18,T19 D19,T18 D20,T19 D18,T20 D16,T17 D20,T18 D18,T19 D16,T20 D14,T17 D18,T18 D16,T15 D20,T20 D12,T17 D16,T14 D20,T19 D12');
chart(80, 'T20 D10,T19 D11,T18 D12,T19 D10,T20 D8,T17 D12,T14 D16,T19 D8,T16 D12,T13 D16,T18 D8,T19 D6,T20 D4,T17 D8,T10 D18,T19 D4,T16 D8,T13 D12,T10 D16,T15 D8');
for (let n = 41; n <= 60; n++) CHART[n] = [`${n - 40}`, 'D20'];
for (let n = 2; n <= 40; n++) {
  const even = [32, 16, 8, 4, 2].find(x => x < n);
  CHART[n] = n % 2 ? [`${n - even}`, `D${even / 2}`] : [`D${n / 2}`];
}
const NAMED = [...range(1, 20).reverse().map(n => [`T${n}`, n * 3]), ['BULL', 50], ...range(1, 20).reverse().map(n => [`D${n}`, n * 2]), ['25', 25], ...range(1, 20).reverse().map(n => [`${n}`, n])];

/** Podpowiedź zakończenia, np. ['T20','T11','D14'], albo null. */
export function suggest(left, out) {
  const min = minFinish(left, out);
  if (!min) return null;
  if (out === 'double' || (out === 'master' && CHART[left])) return CHART[left];
  const go = (rem, k) => {
    // Pojedyncze pola są najłatwiejsze, więc przy single out ostatnia lotka szuka ich najpierw.
    for (const [name, v] of k === 1 ? [...NAMED].reverse() : NAMED) {
      if (k === 1 ? v === rem && LAST[out].has(v) && (out === 'single' || !/^\d/.test(name)) : v < rem) {
        const rest = k === 1 ? [] : go(rem - v, k - 1);
        if (rest) return [name, ...rest];
      }
    }
    return null;
  };
  return go(left, min);
}
