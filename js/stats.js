import { replay } from './engine.js';

const EMPTY = { pts: 0, darts: 0, f9p: 0, f9d: 0, hit: 0, att: 0, high: 0, best: null, b60: 0, b100: 0, b140: 0, b180: 0, legsW: 0, legsL: 0 };

/** Surowe liczby gracza (indeks p) z jednego meczu; sumowalne przez merge(). */
export function raw(m, p, state = replay(m)) {
  const r = { ...EMPTY };
  for (const leg of state.legs) {
    const mine = leg.visits.filter(v => v.p === p);
    let darts = 0;
    mine.forEach((v, i) => {
      const { s } = v;
      darts += v.d; r.pts += s; r.att += v.dd || 0;
      if (i < 3) { r.f9p += s; r.f9d += v.d; }
      if (s === 180) r.b180++; else if (s >= 140) r.b140++; else if (s >= 100) r.b100++; else if (s >= 60) r.b60++;
      if (v.left === 0) { r.high = Math.max(r.high, s); if (m.cfg.out !== 'single') r.hit++; }
    });
    r.darts += darts;
    if (leg.winner === p) { r.legsW++; r.best = Math.min(r.best ?? Infinity, darts); }
    else if (leg.winner !== null) r.legsL++;
  }
  return r;
}
export const merge = list => list.reduce((a, b) => {
  const r = {};
  for (const k in EMPTY) r[k] = a[k] + b[k];
  r.high = Math.max(a.high, b.high);
  r.best = a.best === null ? b.best : b.best === null ? a.best : Math.min(a.best, b.best);
  return r;
}, { ...EMPTY });

export const avg = r => r.darts ? r.pts / r.darts * 3 : null;
export const first9 = r => r.f9d ? r.f9p / r.f9d * 3 : null;
export const doubles = r => r.att ? r.hit / r.att * 100 : null;
