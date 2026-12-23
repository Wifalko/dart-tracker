// Turniej to lista meczów, w których każde miejsce to gracz albo odnośnik: {w|l: mecz} lub {g: grupa, pl: miejsce}.
export const BYE = 'BYE';
export const TYPES = { cup: 'Puchar', double: 'Drabinka przegranych', groups: 'Grupy + puchar', gsl: 'Grupy po 4 + puchar', league: 'Liga' };
export const MIN_PLAYERS = { cup: 2, double: 3, groups: 4, gsl: 4, league: 2 };

export function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const lim = Math.floor(2 ** 32 / (i + 1)) * (i + 1);
    let r; do r = crypto.getRandomValues(new Uint32Array(1))[0]; while (r >= lim);
    const j = r % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const sizeFor = n => 2 ** Math.ceil(Math.log2(n));
function seeds(size) {
  let s = [1];
  while (s.length < size) s = s.flatMap(x => [x, s.length * 2 + 1 - x]);
  return s;
}
const koName = fromEnd => ['Finał', 'Półfinał', 'Ćwierćfinał'][fromEnd] ?? `1/${2 ** fromEnd} finału`;

export const suggestGroups = n => Math.max(2, Math.round(n / 4));
export function problem(tpl, n) {
  if (n < MIN_PLAYERS[tpl.type]) return `Potrzeba co najmniej ${MIN_PLAYERS[tpl.type]} graczy`;
  if (tpl.type === 'groups') {
    const smallest = Math.floor(n / tpl.groups);
    if (smallest < 2) return 'Za dużo grup dla tej liczby graczy';
    if (tpl.adv > smallest) return `Z grupy może awansować najwyżej ${smallest}`;
  }
  if (tpl.type === 'league' && tpl.playoff > n) return 'Play-off jest większy niż liczba graczy';
  return null;
}

/** Układa mecze; order to gracze w wylosowanej kolejności. */
export function build(tpl, order) {
  const ms = [], n = order.length;
  const push = m => { m.id = `m${ms.length + 1}`; ms.push(m); return m; };

  const knockout = (slots, prefix = '', label = koName) => {
    const size = sizeFor(slots.length), rounds = Math.log2(size), all = [];
    let cur = seeds(size).map(s => slots[s - 1] ?? { p: BYE });
    // Rywale z jednej grupy nie trafiają na siebie w pierwszej rundzie, o ile da się ich zamienić.
    const clash = (a, b) => a.g !== undefined && a.g === b.g;
    for (let i = 0; i < size; i += 2) {
      if (!clash(cur[i], cur[i + 1])) continue;
      for (let j = 1; j < size; j += 2) {
        if (cur[j].p === BYE || clash(cur[i], cur[j]) || clash(cur[j - 1], cur[i + 1])) continue;
        [cur[i + 1], cur[j]] = [cur[j], cur[i + 1]];
        break;
      }
    }
    for (let r = rounds - 1; r >= 0; r--) {
      const round = [];
      for (let i = 0; i < cur.length; i += 2) round.push(push({ stage: 'ko', key: `${prefix || 'f'}${r}`, label: label(r), a: cur[i], b: cur[i + 1] }));
      all.push(round);
      cur = round.map(m => ({ w: m.id }));
    }
    return all;
  };
  const roundRobin = (g, ids, times, label) => {
    const ring = ids.length % 2 ? [...ids, null] : [...ids], half = ring.length / 2;
    const rounds = [];
    for (let t = 0; t < times; t++) for (let r = 0; r < ring.length - 1; r++) {
      const round = [];
      for (let i = 0; i < half; i++) {
        const pair = [ring[i], ring[ring.length - 1 - i]];
        if (pair.includes(null)) continue;
        if (t % 2) pair.reverse();
        round.push({ stage: 'g', key: 'g', label, g, a: { p: pair[0] }, b: { p: pair[1] } });
      }
      rounds.push(round);
      ring.splice(1, 0, ring.pop());
    }
    return rounds;
  };
  const third = rounds => {
    const semi = rounds.at(-2);
    if (tpl.third && semi) push({ stage: 'ko', key: 'third', label: 'Mecz o 3. miejsce', a: { l: semi[0].id }, b: { l: semi[1].id } });
  };

  if (tpl.type === 'cup') third(knockout(order.map(p => ({ p }))));

  if (tpl.type === 'double') {
    const wb = knockout(order.map(p => ({ p })), 'w', r => `Wygrani: ${koName(r).toLowerCase()}`);
    const total = 2 * (wb.length - 1);
    let done = 0, cur;
    const lower = pairs => {
      const left = total - ++done;
      cur = pairs.map(([a, b]) => push({ stage: 'ko', key: `l${left}`, label: left ? `Przegrani: runda ${done}` : 'Przegrani: finał', a, b }));
    };
    const pairUp = list => list.flatMap((x, i) => i % 2 ? [] : [[x, list[i + 1]]]);
    lower(pairUp(wb[0].map(m => ({ l: m.id }))));
    for (let r = 1; r < wb.length; r++) {
      if (r > 1) lower(pairUp(cur.map(m => ({ w: m.id }))));
      const drop = [...wb[r]].reverse();
      lower(cur.map((m, i) => [{ w: m.id }, { l: drop[i].id }]));
    }
    push({ stage: 'ko', key: 'gf', label: 'Wielki finał', a: { w: wb.at(-1)[0].id }, b: { w: cur[0].id } });
  }

  // Grupa po 4: zwycięzcy grają o 1. miejsce, przegrani o szansę na 2.; brakujących graczy zastępuje wolny los.
  if (tpl.type === 'gsl') {
    const gs = Array.from({ length: Math.ceil(n / 4) }, (_, g) => ({ g, p: order.filter((_, i) => i % Math.ceil(n / 4) === g) }));
    const add = (x, key, label, a, b) => push({ stage: 'ko', key, label, g: x.g, a, b });
    const seat = (x, i) => ({ p: x.p[i] ?? BYE });
    for (const x of gs) x.m1 = add(x, 'g1', 'Grupy: otwarcie', seat(x, 0), seat(x, 3)).id;
    for (const x of gs) x.m2 = add(x, 'g1', 'Grupy: otwarcie', seat(x, 1), seat(x, 2)).id;
    for (const x of gs) x.win = add(x, 'gw', 'Grupy: o 1. miejsce', { w: x.m1 }, { w: x.m2 }).id;
    for (const x of gs) x.lose = add(x, 'gl', 'Grupy: przegrani', { l: x.m1 }, { l: x.m2 }).id;
    for (const x of gs) x.dec = add(x, 'gd', 'Grupy: o 2. miejsce', { l: x.win }, { w: x.lose }).id;
    third(knockout([...gs.map(x => ({ w: x.win, g: x.g, pl: 0 })), ...gs.map(x => ({ w: x.dec, g: x.g, pl: 1 }))]));
  }

  const groupCount = tpl.type === 'groups' ? tpl.groups : tpl.type === 'league' ? 1 : 0;
  if (groupCount) {
    const groups = Array.from({ length: groupCount }, (_, g) => order.filter((_, i) => i % groupCount === g));
    const league = tpl.type === 'league';
    const plans = groups.map((ids, g) => roundRobin(g, ids, league ? tpl.rem : 1, league ? 'Liga' : 'Grupy'));
    for (let r = 0; r < Math.max(...plans.map(p => p.length)); r++) plans.forEach(p => p[r]?.forEach(push));
    const adv = league ? tpl.playoff : tpl.adv;
    if (groupCount * adv > 1) {
      const slots = [];
      for (let pl = 0; pl < adv; pl++) for (let g = 0; g < groupCount; g++) slots.push({ g, pl });
      third(knockout(slots));
    }
  }
  return ms;
}

/** Rundy, dla których można ustawić osobne BO. */
export function rounds(tpl, n) {
  if (problem(tpl, n)) return [];
  const seen = new Map();
  build(tpl, Array.from({ length: n }, (_, i) => `x${i}`)).forEach(m => seen.set(m.key, m.label));
  return [...seen].map(([key, label]) => ({ key, label }));
}
export const roundN = (t, key) => key === 'dec' ? 1 : t.tpl.bo[key] ?? t.tpl.n;
export const roundStart = (t, key) => t.tpl.st?.[key] ?? t.tpl.start;

/** Rozwiązuje odnośniki. Wynik: Map id -> {a, b, w, l, done, wo}; a/b/w/l to id gracza, BYE albo null (jeszcze nieznany). */
export function resolve(t) {
  const out = new Map(), gone = p => t.out.includes(p);
  const slot = s => {
    if (s.p) return s.p;
    if (s.w) return out.get(s.w).w;
    if (s.l) return out.get(s.l).l;
    const tb = table(t, s.g, out);
    return tb.final ? tb.rows[s.pl].p : null;
  };
  const stageOrder = { g: 0, dec: 1, ko: 2 };
  for (const m of [...t.matches].sort((x, y) => stageOrder[x.stage] - stageOrder[y.stage])) {
    const a = slot(m.a), b = slot(m.b), v = { a, b, w: null, l: null, done: false, wo: false };
    if (m.res) Object.assign(v, { w: m.res.w, l: m.res.w === a ? b : a, done: true, wo: !!m.res.wo });
    else if (a && b) {
      const ga = a === BYE || gone(a), gb = b === BYE || gone(b);
      if (a === BYE || b === BYE) Object.assign(v, { w: a === BYE ? b : a, l: BYE, done: true });
      else if (ga && gb) Object.assign(v, m.stage === 'ko' ? { w: BYE, l: BYE, done: true, wo: true } : { done: true, wo: true });
      else if (ga || gb) Object.assign(v, { w: ga ? b : a, l: ga ? a : b, done: true, wo: true });
    }
    out.set(m.id, v);
  }
  return out;
}

export function table(t, g, view = resolve(t)) {
  const games = t.matches.filter(m => m.g === g && m.stage === 'g'), decs = t.matches.filter(m => m.g === g && m.stage === 'dec');
  const rows = new Map();
  for (const m of games) for (const s of [m.a, m.b]) rows.set(s.p, { p: s.p, played: 0, w: 0, lost: 0, lf: 0, la: 0, pts: 0, darts: 0, dec: 0, gone: t.out.includes(s.p) ? 1 : 0 });
  const wins = [];
  let complete = true;
  for (const m of games) {
    const v = view.get(m.id);
    if (!v?.done) { complete = false; continue; }
    if (!v.w) continue;
    const a = rows.get(m.a.p), b = rows.get(m.b.p), win = rows.get(v.w), lose = rows.get(v.l);
    a.played++; b.played++; win.w++; lose.lost++;
    wins.push([v.w, v.l]);
    const target = t.tpl.mode === 'bo' ? Math.ceil(roundN(t, m.key) / 2) : roundN(t, m.key);
    const legs = m.res && !m.res.wo ? m.res.legs : v.w === m.a.p ? [target, 0] : [0, target];
    a.lf += legs[0]; a.la += legs[1]; b.lf += legs[1]; b.la += legs[0];
    if (m.res) [a, b].forEach((r, i) => { r.pts += m.res.pts[i]; r.darts += m.res.darts[i]; });
  }
  for (const m of decs) { const v = view.get(m.id); if (!v?.done) complete = false; else if (v.w) rows.get(v.w).dec++; }

  const list = [...rows.values()];
  for (const r of list) r.avg = r.darts ? r.pts / r.darts * 3 : 0;
  for (const r of list) {
    const tied = new Set(list.filter(x => x.w === r.w && x.lf - x.la === r.lf - r.la).map(x => x.p));
    r.h2h = wins.filter(([w, l]) => w === r.p && tied.has(l)).length;
  }
  const cmp = (x, y) => y.w - x.w || (y.lf - y.la) - (x.lf - x.la) || y.h2h - x.h2h || y.avg - x.avg || y.dec - x.dec || x.gone - y.gone;
  list.sort(cmp);
  const ties = [];
  if (complete) list.forEach((r, i) => {
    if (r.gone || !i || cmp(list[i - 1], r)) return;
    if (ties.at(-1)?.includes(list[i - 1].p)) ties.at(-1).push(r.p); else ties.push([list[i - 1].p, r.p]);
  });
  return { rows: list, ties, final: complete && !ties.length };
}

/** Dopisuje dogrywki tam, gdzie wszystkie kryteria tabeli są równe. */
export function addDeciders(t) {
  const groups = new Set(t.matches.filter(m => m.stage === 'g').map(m => m.g));
  let next = Math.max(...t.matches.map(m => +m.id.slice(1))) + 1;
  for (const g of groups) for (const tie of table(t, g).ties)
    tie.forEach((a, i) => tie.slice(i + 1).forEach(b =>
      t.matches.push({ id: `m${next++}`, stage: 'dec', key: 'dec', label: 'Dogrywka', g, a: { p: a }, b: { p: b } })));
}

/** Czy ruszył już mecz zależny od wyniku m (wtedy nie wolno go poprawiać). */
export function locked(t, m) {
  if (m.stage !== 'ko') return t.matches.some(x => x.rec && (x.stage === 'ko' || (x.stage === 'dec' && m.stage === 'g' && x.g === m.g)));
  return t.matches.some(x => [x.a, x.b].some(s => s.w === m.id || s.l === m.id) && (x.rec || locked(t, x)));
}

/** Podium: lista id graczy albo null, gdy turniej trwa. */
export function podium(t, view = resolve(t)) {
  if ([...view.values()].some(v => !v.done)) return null;
  const last = t.matches.find(m => m.key === 'f0' || m.key === 'gf');
  if (!last) { const tb = table(t, 0, view); return tb.final ? tb.rows.slice(0, 3).map(r => r.p) : null; }
  const v = view.get(last.id), res = [v.w, v.l];
  const third = t.matches.find(m => m.key === 'third') ?? t.matches.find(m => m.key === 'l0');
  if (third) { const x = view.get(third.id); res.push(third.key === 'l0' ? x.l : x.w); }
  return res.filter(p => p && p !== BYE);
}
