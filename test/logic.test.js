import test from 'node:test';
import assert from 'node:assert/strict';
import { replay, classify, suggest, minFinish } from '../js/engine.js';
import { raw, avg, doubles, merge } from '../js/stats.js';
import { build, resolve, table, addDeciders, locked, podium, rounds, problem, shuffle, roundStart, BYE } from '../js/tournament.js';

const cfg = { start: 501, out: 'double', in: 'single', mode: 'bo', n: 3 };
const dartValue = d => d === 'BULL' ? 50 : +d.replace(/\D/, '') * ({ T: 3, D: 2 }[d[0]] ?? 1);
const at = (left, open = true) => ({ left, open });

test('niemożliwe sumy i przekroczenia', () => {
  for (const s of [163, 166, 169, 172, 173, 175, 176, 178, 179, 181, -1, NaN, 1.5]) assert.equal(classify(at(501), s, 'double').type, 'error');
  assert.equal(classify(at(40), 39, 'double').type, 'error');
  assert.equal(classify(at(40), 39, 'single').type, 'ok');
  assert.equal(classify(at(40), 60, 'double').type, 'error');
  assert.equal(classify(at(159), 159, 'double').type, 'error');
  assert.equal(classify(at(501, false), 180, 'double').type, 'error');
  assert.equal(classify(at(501, false), 170, 'double').type, 'ok');
});
test('pytanie o lotki na double tylko gdy było możliwe', () => {
  assert.equal(classify(at(170), 26, 'double').max, 0);
  assert.equal(classify(at(170), 120, 'double').max, 1);
  assert.equal(classify(at(100), 60, 'double').max, 2);
  assert.equal(classify(at(40), 0, 'double').max, 3);
  assert.deepEqual(classify(at(40), 40, 'double').darts, [{ k: 1, max: 1 }, { k: 2, max: 2 }, { k: 3, max: 3 }]);
  assert.deepEqual(classify(at(170), 170, 'double').darts, [{ k: 3, max: 1 }]);
  assert.equal(classify(at(60), 0, 'double').max, 2);
  assert.equal(classify(at(501), 0, 'double').max, 0);
});
test('podpowiedzi sumują się i kończą poprawnie', () => {
  assert.deepEqual(suggest(121, 'double'), ['T20', 'T11', 'D14']);
  for (const out of ['double', 'master', 'single']) for (let n = 1; n <= 180; n++) {
    const s = suggest(n, out);
    assert.equal(!!s, !!minFinish(n, out), `${out} ${n}`);
    if (!s) continue;
    assert.equal(s.reduce((a, d) => a + dartValue(d), 0), n, `${out} ${n}`);
    assert.ok(s.length <= 3);
    if (out !== 'single') assert.match(s.at(-1), out === 'double' ? /^(D|BULL)/ : /^(D|T|BULL)/);
  }
});
test('mecz: zmiana zaczynającego, koniec i statystyki', () => {
  const v = (s, d = 3, dd = 0) => ({ s, d, dd });
  const leg = [v(180), v(60), v(180), v(60), v(141, 3, 1)];
  const m = { players: ['a', 'b'], cfg, starter: 0, visits: leg };
  let s = replay(m);
  assert.deepEqual(s.wins, [1, 0]); assert.equal(s.leg.turn, 1);
  m.visits = [...leg, v(26), ...leg];
  s = replay(m);
  assert.equal(s.winner, 0);
  const r = raw(m, 0);
  assert.equal(r.best, 9); assert.equal(r.high, 141); assert.equal(r.b180, 4); assert.equal(avg(r), 167); assert.equal(doubles(r), 100);
  assert.equal(merge([r, r]).pts, 2004);
});

const T = (tpl, n) => { const players = Array.from({ length: n }, (_, i) => `p${i}`); const x = { n: 3, mode: 'bo', bo: {}, ...tpl }; return { tpl: x, players, out: [], matches: build(x, players) }; };
function play(t, pick) {
  for (let i = 0; i < 5000; i++) {
    addDeciders(t);
    const view = resolve(t), m = t.matches.find(m => { const v = view.get(m.id); return !v.done && v.a && v.b; });
    if (!m) return view;
    const v = view.get(m.id), w = pick(v.a, v.b);
    m.rec = 'r'; m.res = { w, legs: w === v.a ? [2, 0] : [0, 2], pts: [50, 50], darts: [3, 3] };
  }
  assert.fail('turniej się nie kończy');
}
const better = (a, b) => +a.slice(1) < +b.slice(1) ? a : b;
test('każdy typ turnieju kończy się i wygrywa najlepszy', () => {
  for (let n = 2; n <= 33; n++) for (const tpl of [
    { type: 'cup', third: true }, { type: 'double' }, { type: 'groups', groups: 2, adv: 2 }, { type: 'groups', groups: 3, adv: 2, third: true },
    { type: 'groups', groups: 4, adv: 1 }, { type: 'gsl' }, { type: 'league', rem: 1, playoff: 0 }, { type: 'league', rem: 2, playoff: 4 }]) {
    // Duże ligi mają setki meczów rozgrywanych po jednym, więc powyżej 12 graczy sprawdzamy tylko puchary.
    if (problem(tpl, n) || (n > 12 && !['cup', 'double', 'gsl'].includes(tpl.type))) continue;
    for (const pick of [better, (a, b) => shuffle([a, b])[0]]) {
      const t = T(tpl, n), view = play(t, pick), p = podium(t, view);
      assert.ok(p, `${tpl.type} ${n}`); assert.equal(new Set(p).size, p.length);
      if (pick === better) { assert.equal(p[0], 'p0', `${tpl.type} ${n}`); if (n > 1 && tpl.type === 'double') assert.equal(p[1], 'p1'); }
      for (const m of t.matches) { const v = view.get(m.id); assert.ok(v.a !== v.b || v.a === BYE); }
      if (tpl.type === 'double') { // odpada się dopiero po dwóch porażkach (poza jednym wielkim finałem)
        const lost = {}; t.matches.forEach(m => { if (m.res) { const l = view.get(m.id).l; lost[l] = (lost[l] || 0) + 1; } });
        assert.ok(t.players.filter(x => x !== p[0] && x !== p[1]).every(x => lost[x] === 2), `double ${n}`);
      }
    }
  }
});
test('rywale z grupy nie grają od razu ze sobą', () => {
  for (const [groups, adv] of [[2, 2], [3, 2], [4, 2], [2, 4], [5, 2], [6, 2]]) {
    const t = T({ type: 'groups', groups, adv }, groups * 4);
    for (const m of t.matches) if (m.a.g !== undefined && m.b.g !== undefined && m.stage === 'ko') assert.notEqual(m.a.g, m.b.g, `${groups}/${adv}`);
  }
});
test('liga: każdy z każdym tyle razy, ile trzeba', () => {
  const t = T({ type: 'league', rem: 3, playoff: 0 }, 5), c = {};
  t.matches.forEach(m => { const k = [m.a.p, m.b.p].sort().join(); c[k] = (c[k] || 0) + 1; });
  assert.equal(Object.keys(c).length, 10); assert.ok(Object.values(c).every(x => x === 3));
});
test('remis w tabeli tworzy dogrywkę, a poprawki są blokowane', () => {
  const t = T({ type: 'league', rem: 1, playoff: 2 }, 3), beat = { 'p0,p1': 'p0', 'p1,p2': 'p1', 'p0,p2': 'p2' };
  t.matches.filter(m => m.stage === 'g').forEach(m => { const w = beat[[m.a.p, m.b.p].sort().join()]; m.rec = 'r'; m.res = { w, legs: w === m.a.p ? [2, 1] : [1, 2], pts: [9, 9], darts: [3, 3] }; });
  addDeciders(t); addDeciders(t);
  const dec = t.matches.filter(m => m.stage === 'dec');
  assert.equal(new Set(dec.map(m => m.id)).size, dec.length);
  assert.equal(dec.length, 3);
  assert.equal(locked(t, t.matches[0]), false);
  dec[0].rec = 'r';
  assert.equal(locked(t, t.matches[0]), true);
});
test('rezygnacja daje walkower i nie blokuje turnieju', () => {
  for (const tpl of [{ type: 'cup', third: true }, { type: 'double' }, { type: 'groups', groups: 2, adv: 2 }, { type: 'league', rem: 2, playoff: 0 }]) {
    const t = T(tpl, 8); t.out = ['p0', 'p1', 'p5'];
    const p = podium(t, play(t, better));
    assert.equal(p[0], 'p2', tpl.type);
  }
});
test('grupy po 4: układ jak w edycji wigilijnej', () => {
  const t = T({ type: 'gsl', start: 301, st: { g1: 501 } }, 8), by = k => t.matches.filter(m => m.key === k);
  assert.equal(t.matches.length, 13);
  assert.deepEqual(by('gw')[0], { id: 'm5', stage: 'ko', key: 'gw', label: 'Grupy: o 1. miejsce', g: 0, a: { w: 'm1' }, b: { w: 'm3' } });
  assert.deepEqual([by('gl')[0].a, by('gl')[0].b, by('gd')[0].a, by('gd')[0].b], [{ l: 'm1' }, { l: 'm3' }, { l: 'm5' }, { w: 'm7' }]);
  assert.deepEqual(by('f1').map(m => [m.a, m.b].map(s => `${s.pl + 1}${'AB'[s.g]}`).join()), ['1A,2B', '1B,2A']);
  assert.equal(roundStart(t, 'g1'), 501); assert.equal(roundStart(t, 'f0'), 301);
});
test('BO rund', () => {
  assert.deepEqual(rounds({ type: 'cup' }, 10).map(r => r.label), ['1/8 finału', 'Ćwierćfinał', 'Półfinał', 'Finał']);
});
