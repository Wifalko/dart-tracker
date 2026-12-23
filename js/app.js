import { replay, classify, suggest, need } from './engine.js';
import * as S from './stats.js';
import * as T from './tournament.js';
import { data, open, put, del, dump, parse, restore } from './db.js';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const uid = () => crypto.randomUUID();
const COLORS = ['#f2a33a', '#ff6f4e', '#3fcaa6', '#6db9ff', '#b9a0ff', '#f3d34a', '#ff93b8', '#a8d650'];
const KINDS = { free: 'Zwykły mecz', cup: 'Turniej', league: 'Liga', solo: 'Trening' };
const OUTS = [['double', 'Double out'], ['single', 'Single out'], ['master', 'Master out']];
const num = (x, d = 2) => x === null || x === undefined ? '–' : x.toLocaleString('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d });
const day = t => new Date(t).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', year: 'numeric' });
const plural = (n, one, few, many) => `${n} ${n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many}`;
const P = id => data.players.get(id);
const name = id => id === T.BYE ? 'wolny los' : esc(P(id)?.name ?? (id[0] === '#' ? `Gracz ${id.slice(1)}` : '?'));
const active = () => [...data.players.values()].filter(p => !p.archived).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
const matches = () => [...data.matches.values()].sort((a, b) => b.created - a.created);
const tournaments = () => [...data.tournaments.values()].sort((a, b) => b.created - a.created);
const go = h => { if (location.hash === h) render(); else location.hash = h; };
const formatName = c => c.mode === 'bo' ? `Best of ${c.n}` : `Pierwszy do ${c.n}`;
const cfgName = c => `${c.start} · ${OUTS.find(o => o[0] === c.out)[1]}${c.in === 'double' ? ' · Double in' : ''}`;
const avatar = (p, cls = '') => `<span class="avatar ${cls}" style="--c:${COLORS[p.color % COLORS.length]}">${esc(p.mark || p.name.slice(0, 1).toUpperCase())}</span>`;

const memo = new Map();
function rawOf(m, p) {
  const key = `${m.id}/${p}/${m.visits.length}`;
  if (!memo.has(key)) memo.set(key, S.raw(m, p));
  return memo.get(key);
}
const save = (...a) => put(...a).catch(e => { console.error(e); toast('Nie udało się zapisać danych! Zrób kopię zapasową.'); });

/* ---------- okna i komunikaty ---------- */
let toastTimer;
function toast(text, label, fn) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(text)}</span>${label ? `<button class="btn small">${esc(label)}</button>` : ''}`;
  el.classList.add('on');
  if (fn) el.querySelector('button').onclick = () => { el.classList.remove('on'); fn(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), label ? 15000 : 3500);
}
/** Pokazuje okno i zwraca wartość wybranego przycisku albo null. */
function ask(title, options, { body = '', cancel = 'Anuluj' } = {}) {
  const d = $('#dlg');
  d.innerHTML = `<form method="dialog"><h2>${title}</h2>${body}<div class="opts">${options.map(([label, , cls], i) => `<button value="${i}" class="btn ${cls ?? ''}">${label}</button>`).join('')}</div>
    <button value="" class="btn ghost" formnovalidate>${cancel}</button></form>`;
  d.returnValue = '';
  d.showModal();
  return new Promise(ok => { d.onclose = () => ok(d.returnValue === '' ? null : options[+d.returnValue][1]); });
}
async function editPlayer(p) {
  let color = p?.color ?? data.players.size % COLORS.length;
  const promise = ask(p ? 'Edytuj profil' : 'Nowy gracz', [['Zapisz', true, 'primary']], { body: `
    <label class="field">Nazwa<input id="pn" required maxlength="20" autocomplete="off" value="${esc(p?.name ?? '')}"></label>
    <label class="field">Znak na avatarze (litera lub emoji, opcjonalnie)<input id="pm" maxlength="4" autocomplete="off" value="${esc(p?.mark ?? '')}"></label>
    <fieldset class="colors"><legend>Kolor</legend>${COLORS.map((c, i) => `<label style="--c:${c}"><input type="radio" name="col" value="${i}" ${i === color ? 'checked' : ''} aria-label="Kolor ${i + 1}"><span></span></label>`).join('')}</fieldset>` });
  $('#pn').focus();
  if (!await promise) return null;
  const nm = $('#pn').value.trim();
  if (!nm) { toast('Podaj nazwę gracza'); return null; }
  if ([...data.players.values()].some(x => x.id !== p?.id && x.name.toLowerCase() === nm.toLowerCase())) { toast('Taki gracz już istnieje'); return null; }
  color = +$('#dlg').querySelector('[name=col]:checked').value;
  const rec = { ...(p ?? { id: uid() }), name: nm, mark: $('#pm').value.trim(), color };
  await save('players', rec);
  return rec;
}

/* ---------- formularze ---------- */
const forms = {
  F: { start: 501, out: 'double', in: 'single', mode: 'bo', n: 3, players: [] },
  T: null,
  H: { tab: 'matches', kind: 'all', player: '' },
  C: { range: 'n50', kind: 'real', start: 'all', n: 20, from: '', to: '' },
};
const get = (o, k) => k.split('.').reduce((a, x) => a?.[x], forms[o]);
function set(o, k, v) {
  const path = k.split('.'), last = path.pop();
  path.reduce((a, x) => a[x] ??= {}, forms[o])[last] = v;
  const f = forms[o];
  if (f?.mode === 'bo') { f.n |= 1; for (const r in f.bo) f.bo[r] |= 1; }
}
const seg = (o, k, opts, label) => `<div class="seg" role="group" aria-label="${label}">${opts.map(([v, l]) => `<button data-act="set" data-o="${o}" data-k="${k}" data-v='${JSON.stringify(v)}' aria-pressed="${get(o, k) === v}">${l}</button>`).join('')}</div>`;
const stepper = (o, k, val, min, max, step, label) => `<div class="stepper" role="group" aria-label="${label}">
  <button data-act="step" data-o="${o}" data-k="${k}" data-v="${Math.max(min, val - step)}" ${val <= min ? 'disabled' : ''} aria-label="Mniej">−</button><output>${val}</output>
  <button data-act="step" data-o="${o}" data-k="${k}" data-v="${Math.min(max, val + step)}" ${val >= max ? 'disabled' : ''} aria-label="Więcej">+</button></div>`;
const select = (o, k, opts, label) => `<label class="sel"><span>${label}</span><select data-o="${o}" data-k="${k}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(get(o, k)) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
const row = (label, control, note = '') => `<div class="row"><div><b>${label}</b>${note ? `<small>${note}</small>` : ''}</div>${control}</div>`;
function cfgRows(o, duel = true) {
  const f = forms[o], std = [301, 501, 701].includes(f.start), bo = duel && f.mode === 'bo';
  return row('Gra', `<div class="inline">${seg(o, 'start', [[301, '301'], [501, '501'], [701, '701']], 'Punkty startowe')}<input class="num" type="number" inputmode="numeric" min="2" max="1001" placeholder="własna" aria-label="Własna liczba punktów" data-o="${o}" data-k="start" value="${std ? '' : f.start}"></div>`)
    + row('Zakończenie', seg(o, 'out', OUTS.map(([v, l]) => [v, l.replace(' out', '')]), 'Zakończenie'))
    + row('Wejście', seg(o, 'in', [['single', 'Dowolne'], ['double', 'Double in']], 'Wejście'))
    + (duel ? row('Liczenie legów', seg(o, 'mode', [['bo', 'Best of'], ['ft', 'Pierwszy do']], 'Liczenie legów')) : '')
    + row(o === 'T' ? 'Domyślnie w rundach' : bo ? 'Best of' : 'Pierwszy do', stepper(o, 'n', f.n, 1, 99, bo ? 2 : 1, 'Liczba legów'), bo ? `wygrywa ${plural(need(f), 'leg', 'legi', 'legów')}` : 'wygranych legów');
}
function picker(o, max) {
  const chosen = get(o, 'players');
  return `<div class="picker">${active().map(p => {
    const i = chosen.indexOf(p.id);
    return `<button data-act="pick" data-o="${o}" data-max="${max}" data-v="${esc(p.id)}" aria-pressed="${i >= 0}">${avatar(p)}<span>${esc(p.name)}</span></button>`;
  }).join('')}<button class="add" data-act="addPlayer" data-o="${o}">+ Nowy gracz</button></div>`;
}

/* ---------- ekrany ---------- */
const NAV = [['#/', 'Graj', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Zm0 4v1'], ['#/turnieje', 'Turnieje', 'M4 5h5v5H4M4 14h5v5H4M9 7.5h4v9H9M13 12h7'], ['#/gracze', 'Gracze', 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-6 9c0-4 3-6 6-6s6 2 6 6M16 4.5a3.5 3.5 0 0 1 0 6.500M18 14.500c2 .8 3 2.700 3 5.500'], ['#/historia', 'Historia', 'M4 19V9M10 19V5M16 19v-7M21 19H3']];
const shell = (title, body, { back, right = '' } = {}) => {
  const root = `#/${location.hash.split('/')[1] ?? ''}`, on = { '#/t': '#/turnieje', '#/nowy-turniej': '#/turnieje', '#/gracz': '#/gracze', '#/wynik': '#/historia' }[root] ?? root;
  return `<nav>${NAV.map(([h, l, d]) => `<button data-act="go" data-v="${h}" ${on === h ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>${l}</button>`).join('')}</nav>
  <main><header>${back ? `<a class="btn ghost small" href="${back}">← Wróć</a>` : ''}<h1>${title}</h1><div class="right">${right}</div></header>${body}</main>`;
};
const matchTitle = m => m.players.map(name).join(' – ');
function matchCard(m) {
  const st = replay(m), live = m.status === 'live', t = m.tid && data.tournaments.get(m.tid);
  const score = m.players.length === 1 ? `śr. ${num(S.avg(rawOf(m, 0)))}` : st.wins.join(' : ');
  return `<a class="item" href="#/${live ? 'mecz' : 'wynik'}/${esc(m.id)}"><div><b>${m.players.map((p, i) => i === m.winner && m.players.length > 1 ? `<mark>${name(p)}</mark>` : name(p)).join(' – ')}</b>
    <small>${day(m.created)} · ${t ? esc(t.name) : KINDS[m.kind]} · ${cfgName(m.cfg)}${m.wo ? ' · walkower' : ''}</small></div><strong>${score}</strong>${live ? '<span class="tag">Wznów</span>' : ''}</a>`;
}

function home() {
  const f = forms.F, live = matches().filter(m => m.status === 'live'), cur = tournaments().filter(t => !t.done);
  const n = f.players.length;
  return shell('Nowy mecz', `<div class="cols"><section>
    <h2>Kto gra? <small>1 gracz to trening, najwięcej 8</small></h2>${picker('F', 8)}
    <div class="panel">${cfgRows('F', n === 2 || !n)}</div>
    <button class="btn primary big" data-act="startFree" ${n ? '' : 'disabled'}>${n === 1 ? 'Zacznij trening' : 'Zacznij mecz'}</button></section>
    <aside>${live.length ? `<h2>Przerwane mecze</h2>${live.map(matchCard).join('')}` : ''}
    <h2>Trwające turnieje</h2>${cur.map(tCard).join('') || '<p class="empty">Nic teraz nie trwa.</p>'}<a class="btn" href="#/turnieje">Nowy turniej lub liga</a></aside></div>`);
}

function scoring(id) {
  const m = data.matches.get(id);
  if (!m) return missing();
  if (m.status !== 'live') { location.replace(`#/wynik/${id}`); return ''; }
  const st = replay(m), { leg } = st, multi = m.players.length > 2, t = m.tid && data.tournaments.get(m.tid);
  const used = new Set();
  const cards = m.players.map((pid, i) => {
    const p = P(pid), r = S.raw(m, i, st), mine = leg.visits.filter(v => v.p === i), last = mine.at(-1);
    let c = p.color % COLORS.length; while (used.has(c)) c = (c + 1) % COLORS.length; used.add(c);
    return `<article class="card ${leg.turn === i ? 'turn' : ''}" style="--c:${COLORS[c]}" ${leg.turn === i ? 'aria-current="true"' : ''}>
      <div class="who">${avatar(p, 'inv')}<b>${esc(p.name)}</b></div>
      <div class="left"><span>${leg.left[i]}</span><div>${leg.starter === i ? '<i title="Zaczynał lega" aria-label="zaczyna lega"></i>' : ''}<em aria-label="wygrane legi">${st.wins[i]}</em></div></div>
      <dl><div><dt>średnia</dt><dd>${num(S.avg(r))}</dd></div><div><dt>ostatni wynik</dt><dd>${last ? last.s : '–'}</dd></div><div><dt>lotki</dt><dd>${mine.reduce((a, v) => a + v.d, 0)}</dd></div></dl></article>`;
  }).join('');
  const left = leg.left[leg.turn], hint = leg.open[leg.turn] && suggest(left, m.cfg.out);
  return `<div class="play"><header><button class="btn ghost small" data-act="leave">Przerwij</button><h1>${formatName(m.cfg)}</h1><div class="right">
    <button class="btn ghost small" data-act="voice">Głos: ${muted() ? 'nie' : 'tak'}</button>
    <a class="btn ghost small" href="#/wynik/${esc(id)}/podglad">Statystyki</a>${t ? `<button class="btn ghost small" data-act="withdrawLive">Rezygnacja</button>` : ''}</div></header>
    <section class="board"><div class="cards ${multi ? 'multi' : ''} n${m.players.length}">${cards}</div>
      <div class="now"><b style="--c:${COLORS[P(m.players[leg.turn]).color % COLORS.length]}">Teraz rzuca ${name(m.players[leg.turn])}</b>
      ${hint ? `<div class="hint" aria-label="Podpowiedź zakończenia">${hint.map(d => `<span>${d}</span>`).join('')}</div>` : !leg.open[leg.turn] ? '<div class="hint"><small>Czeka na double in</small></div>' : ''}</div></section>
    <section class="pad"><div class="entry"><output id="sum" class="${input ? '' : 'ph'}">${input || 'Wpisz sumę'}</output><button class="btn primary" data-act="send">Wyślij</button></div>
      <div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => `<button data-act="key" data-v="${k}">${k}</button>`).join('')}
      <button data-act="undo" ${m.visits.length ? '' : 'disabled'} class="txt">Cofnij</button><button data-act="key" data-v="0">0</button><button data-act="back" class="txt">Usuń</button></div></section></div>`;
}

const ROWS = [['Średnia z 3 lotek', r => num(S.avg(r))], ['Średnia z pierwszych 9', r => num(S.first9(r))], ['Skuteczność na doublach', r => r.att ? `${num(S.doubles(r), 0)}% (${r.hit}/${r.att})` : '–'],
  ['Najwyższe zakończenie', r => r.high || '–'], ['Najlepszy leg', r => r.best ? plural(r.best, 'lotka', 'lotki', 'lotek') : '–'], ['60+', r => r.b60], ['100+', r => r.b100], ['140+', r => r.b140], ['180', r => r.b180], ['Rzucone lotki', r => r.darts]];
const statTable = (heads, raws) => `<div class="scroll"><table class="stats"><thead><tr><th></th>${heads.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${ROWS.map(([l, f]) => `<tr><th>${l}</th>${raws.map(r => `<td>${f(r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;

function result(id, preview) {
  const m = data.matches.get(id);
  if (!m) return missing();
  const st = replay(m), t = m.tid && data.tournaments.get(m.tid), tm = t && t.matches.find(x => x.id === m.mid), live = m.status === 'live';
  const canFix = !live && !m.wo && (!t || !T.locked(t, tm));
  const legs = st.legs.filter(l => l.visits.length);
  const back = live ? `#/mecz/${esc(id)}` : t ? `#/t/${esc(t.id)}` : '#/historia';
  return shell(live ? 'Statystyki meczu' : m.players.length === 1 ? 'Trening zakończony' : `Wygrywa ${name(m.players[m.winner])}`, `
    <div class="score">${m.players.map((p, i) => `<div class="${i === m.winner ? 'win' : ''}">${avatar(P(p))}<b>${name(p)}</b><strong>${st.wins[i]}</strong></div>`).join('')}</div>
    <p class="meta">${day(m.created)} · ${t ? `${esc(t.name)}, ${tm.label.toLowerCase()} · ` : ''}${cfgName(m.cfg)} · ${formatName(m.cfg)}${m.wo ? ' · walkower' : ''}</p>
    ${statTable(m.players.map(name), m.players.map((_, i) => rawOf(m, i)))}
    <h2>Przebieg legów</h2>${legs.map((l, i) => `<details><summary>Leg ${i + 1}<small>${l.winner === null ? 'niedokończony' : `${name(m.players[l.winner])}, ${plural(l.visits.filter(v => v.p === l.winner).reduce((a, v) => a + v.d, 0), 'lotka', 'lotki', 'lotek')}`}</small></summary>${legTable(m, l)}</details>`).join('') || '<p class="empty">Nie rozegrano żadnego lega.</p>'}
    <div class="actions">${canFix ? '<button class="btn" data-act="reopen">Popraw ostatni wynik</button>' : ''}${!live && !t ? '<button class="btn" data-act="rematch">Rewanż</button><button class="btn danger" data-act="delMatch">Usuń mecz</button>' : ''}</div>`,
  { back });
}
function legTable(m, l) {
  const by = m.players.map((_, i) => l.visits.filter(v => v.p === i));
  return `<div class="scroll"><table class="leg"><thead><tr><th></th>${m.players.map(p => `<th colspan="2">${name(p)}</th>`).join('')}</tr></thead><tbody>${Array.from({ length: Math.max(...by.map(b => b.length)) }, (_, r) => `<tr><th>${r + 1}</th>${by.map(b => b[r] ? `<td><b>${b[r].s}</b></td><td>${b[r].left}</td>` : '<td></td><td></td>').join('')}</tr>`).join('')}</tbody></table></div>`;
}

/* ---------- gracze ---------- */
function players() {
  const old = [...data.players.values()].filter(p => p.archived), last = data.meta.get('backup')?.at;
  const item = p => { const rs = history(p.id).filter(x => x.m.kind !== 'solo'); return `<a class="item" href="#/gracz/${esc(p.id)}">${avatar(p)}<div><b>${esc(p.name)}</b><small>${plural(rs.length, 'mecz', 'mecze', 'meczów')}</small></div><strong>${num(S.avg(S.merge(rs.map(x => x.r))))}</strong></a>`; };
  return shell('Gracze', `<div class="cols"><section>${active().map(item).join('') || '<p class="empty">Dodaj pierwszego gracza, żeby zacząć liczyć statystyki.</p>'}
    ${old.length ? `<h2>Zarchiwizowani</h2>${old.map(item).join('')}` : ''}</section>
    <aside><h2>Kopia zapasowa</h2><p>Dane są tylko na tym urządzeniu. Usunięcie aplikacji kasuje historię, więc co jakiś czas zapisz kopię w Plikach.</p><p class="meta">Ostatnia kopia: ${last ? day(last) : 'jeszcze nie było'}</p>
    <button class="btn" data-act="backup">Zapisz kopię</button><button class="btn ghost" data-act="import">Wczytaj kopię</button></aside></div>`, { right: '<button class="btn primary small" data-act="addPlayer">Nowy gracz</button>' });
}
/** Zakończone mecze gracza od najstarszego: [{m, i, r}]. */
const history = pid => matches().filter(m => m.status === 'done' && m.players.includes(pid)).reverse().map(m => { const i = m.players.indexOf(pid); return { m, i, r: rawOf(m, i) }; });

function profile(id) {
  const p = P(id);
  if (!p) return missing();
  const c = forms.C, all = history(id), starts = [...new Set(all.map(x => x.m.cfg.start))].sort((a, b) => a - b);
  let list = all.filter(x => (c.kind === 'real' ? x.m.kind !== 'solo' : x.m.kind === c.kind) && (c.start === 'all' || x.m.cfg.start === +c.start));
  const days = { d7: 7, d30: 30, d365: 365 }[c.range];
  if (days) list = list.filter(x => x.m.created >= Date.now() - days * 864e5);
  if (c.range === 'dates') list = list.filter(x => (!c.from || x.m.created >= new Date(`${c.from}T00:00`)) && (!c.to || x.m.created <= new Date(`${c.to}T23:59:59`)));
  const lastN = { n10: 10, n50: 50, n: +c.n || 1 }[c.range];
  if (lastN) list = list.slice(-lastN);
  const r = S.merge(list.map(x => x.r)), vs = list.filter(x => x.m.players.length > 1), won = vs.filter(x => x.m.winner === x.i).length;
  const rivals = new Map();
  for (const x of vs) if (x.m.players.length === 2) {
    const o = x.m.players[1 - x.i], q = rivals.get(o) ?? { w: 0, l: 0, lw: 0, ll: 0 };
    x.m.winner === x.i ? q.w++ : q.l++; q.lw += x.r.legsW; q.ll += x.r.legsL; rivals.set(o, q);
  }
  const pts = list.filter(x => x.r.darts).map(x => ({ v: S.avg(x.r), t: x.m.created, label: matchTitle(x.m) }));
  const top = pts.length ? Math.max(...pts.map(x => x.v)) : null;
  return shell(`${avatar(p)} ${esc(p.name)}`, `
    <div class="filters">${select('C', 'range', [['n10', 'Ostatnie 10 meczów'], ['n50', 'Ostatnie 50 meczów'], ['n', 'Własna liczba meczów'], ['d7', 'Ostatnie 7 dni'], ['d30', 'Ostatnie 30 dni'], ['d365', 'Ostatni rok'], ['dates', 'Własne daty'], ['all', 'Cała historia']], 'Zakres')}
      ${c.range === 'n' ? `<label class="sel"><span>Ile meczów</span><input type="number" min="1" inputmode="numeric" data-o="C" data-k="n" value="${esc(c.n)}"></label>` : ''}
      ${c.range === 'dates' ? `<label class="sel"><span>Od</span><input type="date" data-o="C" data-k="from" value="${esc(c.from)}"></label><label class="sel"><span>Do</span><input type="date" data-o="C" data-k="to" value="${esc(c.to)}"></label>` : ''}
      ${select('C', 'kind', [['real', 'Bez treningów'], ...Object.entries(KINDS)], 'Rodzaj')}${select('C', 'start', [['all', 'Wszystkie'], ...starts.map(s => [s, s])], 'Gra')}</div>
    <div class="tiles"><div><small>Średnia</small><strong>${num(S.avg(r))}</strong></div><div><small>Wygrane – przegrane</small><strong>${won} – ${vs.length - won}</strong></div><div><small>Doublowanie</small><strong>${r.att ? `${num(S.doubles(r), 0)}%` : '–'}</strong></div><div><small>Najlepsza średnia meczu</small><strong>${num(top)}</strong></div><div><small>180</small><strong>${r.b180}</strong></div></div>
    <h2>Średnia w kolejnych meczach</h2>${chart(pts, S.avg(r))}
    <div class="cols even"><section><h2>Szczegóły</h2>${statTable(['Wartość'], [r])}</section><section><h2>Bilans z rywalami</h2>${rivals.size ? `<div class="scroll"><table><thead><tr><th>Rywal</th><th>Mecze</th><th>Legi</th></tr></thead><tbody>${[...rivals].map(([o, q]) => `<tr><th>${name(o)}</th><td>${q.w} – ${q.l}</td><td>${q.lw} – ${q.ll}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">Brak meczów 1 na 1 w tym zakresie.</p>'}</section></div>
    <h2>Mecze</h2>${[...list].reverse().map(x => matchCard(x.m)).join('') || '<p class="empty">Brak meczów w tym zakresie. Zmień filtry powyżej.</p>'}`,
  { back: '#/gracze', right: `<button class="btn small" data-act="editPlayer">Edytuj</button><button class="btn ghost small" data-act="archive">${p.archived ? 'Przywróć' : 'Archiwizuj'}</button>` });
}
let chartPts = [];
function chart(pts, mean) {
  chartPts = [];
  if (pts.length < 2) return '<p class="empty">Wykres pojawi się po dwóch meczach w tym zakresie.</p>';
  const W = 900, H = 260, L = 44, R = 16, TOP = 16, B = 30, vals = pts.map(p => p.v);
  let lo = Math.floor((Math.min(...vals) - 3) / 10) * 10, hi = Math.ceil((Math.max(...vals) + 3) / 10) * 10;
  lo = Math.max(0, lo);
  const step = hi - lo > 60 ? 20 : 10, x = i => L + i * (W - L - R) / (pts.length - 1), y = v => TOP + (hi - v) * (H - TOP - B) / (hi - lo);
  chartPts = pts.map((p, i) => ({ ...p, x: x(i), y: y(p.v) }));
  const ticks = []; for (let v = lo; v <= hi; v += step) ticks.push(v);
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" id="chart" role="img" aria-label="Wykres średniej z ${pts.length} meczów, od ${num(vals[0])} do ${num(vals.at(-1))}. Te same dane są na liście meczów niżej.">
    ${ticks.map(v => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 8}" y="${y(v) + 5}" text-anchor="end">${v}</text>`).join('')}
    <line class="mean" x1="${L}" x2="${W - R}" y1="${y(mean)}" y2="${y(mean)}"/>
    <polyline points="${chartPts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}"/>${pts.length <= 40 ? chartPts.map(p => `<circle cx="${p.x}" cy="${p.y}" r="4"/>`).join('') : ''}
    <text x="${L}" y="${H - 6}">${day(pts[0].t)}</text><text x="${W - R}" y="${H - 6}" text-anchor="end">${day(pts.at(-1).t)}</text>
    <g id="cur" visibility="hidden"><line class="cross" y1="${TOP}" y2="${H - B}"/><circle r="6"/></g></svg><div id="tip" hidden></div><p class="meta">Linia przerywana to średnia z całego zakresu (${num(mean)}). Dotknij wykresu, żeby zobaczyć mecz.</p></div>`;
}
document.addEventListener('pointermove', hover); document.addEventListener('pointerdown', hover);
function hover(e) {
  const svg = $('#chart');
  if (!svg) return;
  const tip = $('#tip'), cur = $('#cur');
  if (!svg.contains(e.target)) { tip.hidden = true; cur.setAttribute('visibility', 'hidden'); return; }
  const box = svg.getBoundingClientRect(), k = box.width / 900, px = (e.clientX - box.left) / k;
  const p = chartPts.reduce((a, b) => Math.abs(b.x - px) < Math.abs(a.x - px) ? b : a);
  cur.setAttribute('visibility', 'visible');
  cur.children[0].setAttribute('x1', p.x); cur.children[0].setAttribute('x2', p.x);
  cur.children[1].setAttribute('cx', p.x); cur.children[1].setAttribute('cy', p.y);
  tip.innerHTML = `<b>${num(p.v)}</b><span>${p.label}</span><small>${day(p.t)}</small>`;
  tip.hidden = false;
  tip.style.left = `${Math.min(Math.max(p.x * k, 90), box.width - 90)}px`; tip.style.top = `${p.y * k}px`;
  tip.classList.toggle('below', p.y < 100);
}

/* ---------- turnieje ---------- */
const BASE = { start: 501, out: 'double', in: 'single', mode: 'bo', n: 3, bo: {}, st: {}, count: 8, groups: 2, adv: 2, third: false, rem: 1, playoff: 0 };
const BUILTIN = [
  { ...BASE, id: 'b5', name: 'Edycja wigilijna', type: 'gsl', start: 301, bo: { g1: 1, gw: 1, f0: 5 }, st: { g1: 501, gw: 501 } },
  { ...BASE, id: 'b1', name: 'Puchar', type: 'cup', n: 1, bo: { f1: 3, f0: 5 } },
  { ...BASE, id: 'b2', name: 'Puchar z drabinką przegranych', type: 'double', bo: { gf: 5 } },
  { ...BASE, id: 'b3', name: 'Grupy + puchar', type: 'groups', bo: { f1: 5, f0: 7 } },
  { ...BASE, id: 'b4', name: 'Liga', type: 'league', count: 6, rem: 2 }];
const tCard = t => {
  const v = [...T.resolve(t).values()], real = v.filter(x => x.a !== T.BYE && x.b !== T.BYE), pod = T.podium(t);
  return `<a class="item" href="#/t/${esc(t.id)}"><div><b>${esc(t.name)}</b><small>${day(t.created)} · ${T.TYPES[t.tpl.type]} · ${plural(t.players.length, 'gracz', 'gracze', 'graczy')}</small></div><strong>${pod ? `<mark>${name(pod[0])}</mark>` : `${real.filter(x => x.done).length}/${real.length}`}</strong></a>`;
};
function tournamentsView() {
  const tpl = x => `<button class="tpl" data-act="useTpl" data-v="${esc(x.id)}"><b>${esc(x.name)}</b><small>${T.TYPES[x.type]} · ${cfgName(x)}</small></button>`;
  const own = [...data.templates.values()];
  return shell('Turnieje', `<h2>Zacznij z szablonu</h2><div class="tpls">${BUILTIN.map(tpl).join('')}${own.map(tpl).join('')}</div>
    <h2>Twoje turnieje i ligi</h2>${tournaments().map(tCard).join('') || '<p class="empty">Wybierz szablon powyżej, żeby zacząć pierwszy turniej.</p>'}`);
}
const startSelect = (f, r) => `<select data-o="T" data-k="st.${r.key}" aria-label="Gra: ${r.label}">${[...new Set([301, 501, 701, f.start])].map(v => `<option ${v === (f.st?.[r.key] ?? f.start) ? 'selected' : ''}>${v}</option>`).join('')}</select>`;
function newTournament() {
  const f = forms.T;
  if (!f) { location.replace('#/turnieje'); return ''; }
  const n = f.players.length || f.count, err = T.problem(f, n), list = T.rounds(f, n), step = f.mode === 'bo' ? 2 : 1;
  const own = data.templates.has(f.id);
  return shell(esc(f.name), `<div class="cols setup"><section>
    <h2>Kto gra? <small>${f.players.length ? plural(f.players.length, 'gracz', 'gracze', 'graczy') : 'wybierz graczy'}</small></h2>${picker('T', 64)}
    <h2>Format</h2><div class="panel">${row('Typ', seg('T', 'type', Object.entries(T.TYPES).map(([k, v]) => [k, k === 'double' ? 'Podwójna' : k === 'groups' ? 'Grupy' : k === 'gsl' ? 'Grupy po 4' : v]), 'Typ turnieju'), { double: 'odpadasz po dwóch porażkach', gsl: 'po porażce w grupie masz drugą szansę' }[f.type])}
      ${f.players.length ? '' : row('Liczba graczy', stepper('T', 'count', f.count, T.MIN_PLAYERS[f.type], 64, 1, 'Liczba graczy'), 'podgląd rund w szablonie')}
      ${f.type === 'groups' ? row('Liczba grup', stepper('T', 'groups', f.groups, 2, 16, 1, 'Liczba grup'), `podpowiedź: ${T.suggestGroups(n)}`) + row('Awans z grupy', stepper('T', 'adv', f.adv, 1, 8, 1, 'Awans z grupy')) : ''}
      ${f.type === 'league' ? row('Każdy z każdym', stepper('T', 'rem', f.rem, 1, 10, 1, 'Ile razy każdy z każdym'), 'ile razy') + row('Play-off', seg('T', 'playoff', [[0, 'Bez'], [2, 'Top 2'], [4, 'Top 4'], [8, 'Top 8']], 'Play-off')) : ''}
      ${['cup', 'groups', 'gsl'].includes(f.type) || f.playoff > 2 && f.type === 'league' ? row('Mecz o 3. miejsce', seg('T', 'third', [[false, 'Nie'], [true, 'Tak']], 'Mecz o 3. miejsce')) : ''}</div>
    <h2>Zasady</h2><div class="panel">${cfgRows('T')}</div>
    <h2>${f.mode === 'bo' ? 'Best of' : 'Pierwszy do'} i gra w rundach</h2>${err ? `<p class="warn">${err}</p>` : `<div class="panel">${list.map(r => row(r.label, `<div class="inline">${startSelect(f, r)}${stepper('T', `bo.${r.key}`, f.bo[r.key] ?? f.n, 1, 99, step, r.label)}</div>`)).join('')}</div>`}</section>
    <section class="side">
    <label class="field">Nazwa turnieju<input data-o="T" data-k="title" maxlength="40" value="${esc(f.title)}"></label>
    <button class="btn primary big" data-act="startT" ${err || !f.players.length ? 'disabled' : ''}>Losuj i zacznij</button>
    <p class="meta">Pary losuje aplikacja. Po losowaniu nie da się ich przestawić.</p>
    <div class="actions"><button class="btn" data-act="saveTpl">Zapisz szablon</button>${own ? '<button class="btn danger" data-act="delTpl">Usuń szablon</button>' : ''}</div>
    ${err ? '' : preview(f, n)}</section></div>`, { back: '#/turnieje' });
}
const roundName = (t, key) => `${t.tpl.mode === 'bo' ? 'BO' : 'do '}${T.roundN(t, key)} · ${T.roundStart(t, key)}`;
const slotText = (t, s, id) => id ? name(id) : s.g !== undefined ? `${s.pl + 1}. miejsce, ${t.tpl.type === 'league' ? 'liga' : `grupa ${String.fromCharCode(65 + s.g)}`}` : s.l ? 'przegrany meczu' : 'zwycięzca meczu';
function game(t, m, view) {
  const v = view.get(m.id), rec = m.rec && data.matches.get(m.rec), live = rec?.status === 'live', ready = !t.preview && !v.done && v.a && v.b;
  const legs = m.res ? m.res.legs : live ? replay(rec).wins : null;
  const side = (s, id, i) => `<div class="${v.done && v.w === id && id !== T.BYE ? 'win' : ''} ${id ? '' : 'tbd'}"><span>${slotText(t, s, id)}</span>${m.res?.darts[i] ? `<i>${num(m.res.pts[i] / m.res.darts[i] * 3)}</i>` : ''}<b>${v.wo ? v.w === id ? 'w.o.' : '' : legs ? legs[i] : ''}</b></div>`;
  const inner = side(m.a, v.a, 0) + side(m.b, v.b, 1), label = roundName(t, m.key);
  if (rec && !live) return `<a class="game" href="#/wynik/${esc(m.rec)}">${inner}</a>`;
  if (ready) return `<button class="game ready" data-act="playT" data-v="${m.id}">${inner}<small>${live ? 'Wznów' : 'Graj'} · ${label}</small></button>`;
  return `<div class="game ${v.done ? 'done' : ''}">${inner}</div>`;
}
function bracket(t, ms, view) {
  const cols = [...new Set(ms.map(m => m.key))].map(k => ms.filter(m => m.key === k));
  return `<div class="scroll"><div class="bracket">${cols.map((c, i) => `<div class="col ${cols[i + 1] ? cols[i + 1].length < c.length ? 'half' : 'same' : ''}"><h3>${c[0].label}<small>${roundName(t, c[0].key)}</small></h3><div class="cells">${c.map(m => `<div class="cell">${game(t, m, view)}</div>`).join('')}</div></div>`).join('')}</div></div>`;
}
/** Tabele grup i drabinki; to samo rysuje turniej i podgląd w ustawieniach. */
function stages(t, view, pod) {
  const ko = t.matches.filter(m => m.stage === 'ko'), groups = [...new Set(t.matches.filter(m => m.stage !== 'ko').map(m => m.g))];
  const adv = t.tpl.type === 'league' ? t.tpl.playoff : t.tpl.adv;
  const main = ko.filter(m => /^[fw]\d/.test(m.key)), lower = ko.filter(m => /^l\d/.test(m.key)), extra = ko.filter(m => ['gf', 'third'].includes(m.key));
  return `${groups.map(g => { const tb = T.table(t, g, view); return `<h2>${t.tpl.type === 'league' ? 'Tabela' : `Grupa ${String.fromCharCode(65 + g)}`}</h2><div class="scroll"><table class="tab"><thead><tr><th></th><th>Gracz</th><th>M</th><th>W</th><th>P</th><th>Legi</th><th>+/−</th><th>Średnia</th><th>Pkt</th></tr></thead><tbody>${tb.rows.map((r, i) => `<tr class="${i < adv ? 'adv' : ''}"><td>${i + 1}</td><th>${name(r.p)}${r.gone ? ' <small>rezygnacja</small>' : ''}</th><td>${r.played}</td><td>${r.w}</td><td>${r.lost}</td><td>${r.lf}:${r.la}</td><td>${r.lf - r.la}</td><td>${r.darts ? num(r.avg) : '–'}</td><td><b>${r.w * 2}</b></td></tr>`).join('')}</tbody></table></div>
      ${t.preview ? `<p class="meta">Każdy z każdym, ${plural(t.matches.filter(m => m.g === g && m.stage === 'g').length, 'mecz', 'mecze', 'meczów')} · ${roundName(t, 'g')}${adv ? '. Zielone numery awansują' : ''}</p>` : `<details ${pod ? '' : groups.length > 1 ? '' : 'open'}><summary>Mecze<small>${t.matches.filter(m => m.g === g && m.stage !== 'ko' && view.get(m.id).done).length} z ${t.matches.filter(m => m.g === g && m.stage !== 'ko').length}</small></summary><div class="games">${t.matches.filter(m => m.g === g && m.stage !== 'ko').map(m => game(t, m, view)).join('')}</div></details>`}`; }).join('')}
    ${[...new Set(ko.filter(m => m.g !== undefined).map(m => m.g))].map(g => { const ms = ko.filter(m => m.g === g); return `<h2>Grupa ${String.fromCharCode(65 + g)}</h2>${bracket(t, ms.filter(m => m.key === 'g1' || m.key === 'gw'), view)}${bracket(t, ms.filter(m => m.key === 'gl' || m.key === 'gd'), view)}`; }).join('')}
    ${main.length ? `<h2>${lower.length ? 'Drabinka wygranych' : groups.length || t.tpl.type === 'gsl' ? 'Faza pucharowa' : 'Drabinka'}</h2>${bracket(t, main, view)}` : ''}
    ${lower.length ? `<h2>Drabinka przegranych</h2>${bracket(t, lower, view)}` : ''}${extra.length ? bracket(t, extra, view) : ''}`;
}
function preview(tpl, n) {
  const players = Array.from({ length: n }, (_, i) => `#${i + 1}`), t = { tpl, players, out: [], preview: true, matches: T.build(tpl, players) };
  const view = T.resolve(t), count = [...view.values()].filter(v => v.a !== T.BYE && v.b !== T.BYE).length;
  return `<h2>Podgląd <small>${plural(count, 'mecz', 'mecze', 'meczów')}, kolejność graczy wylosuje się po starcie</small></h2><div class="preview">${stages(t, view)}</div>`;
}
function tournament(id) {
  const t = data.tournaments.get(id);
  if (!t) return missing();
  const view = T.resolve(t), pod = T.podium(t, view);
  const next = t.matches.filter(m => { const v = view.get(m.id); return !v.done && v.a && v.b; }).sort((a, b) => (data.matches.get(b.rec)?.status === 'live') - (data.matches.get(a.rec)?.status === 'live'));
  const recs = t.matches.map(m => data.matches.get(m.rec)).filter(m => m?.status === 'done');
  const per = t.players.map(p => ({ p, r: S.merge(recs.filter(m => m.players.includes(p)).map(m => rawOf(m, m.players.indexOf(p)))) })).sort((a, b) => (S.avg(b.r) ?? -1) - (S.avg(a.r) ?? -1));
  return shell(esc(t.name), `
    ${pod ? `<div class="podium"><small>Zwycięzca</small><strong>${name(pod[0])}</strong>${pod.slice(1).map((p, i) => `<span>${i + 2}. ${name(p)}</span>`).join('')}<button class="btn small" data-act="backup">Zapisz kopię danych</button></div>`
      : next.length ? `<h2>Następne mecze</h2><div class="next">${next.slice(0, 4).map(m => `<div><h3>${m.label}${m.g !== undefined && t.tpl.type !== 'league' ? ` ${String.fromCharCode(65 + m.g)}` : ''}</h3>${game(t, m, view)}</div>`).join('')}</div>` : ''}
    ${stages(t, view, pod)}
    ${recs.length ? `<h2>Rekordy turnieju</h2>${records(recs)}<h2>Statystyki graczy</h2>${statTable(per.map(x => name(x.p)), per.map(x => x.r))}` : ''}
    <div class="actions">${pod ? '' : '<button class="btn" data-act="withdraw">Gracz rezygnuje</button>'}${restorable(t, view).length ? '<button class="btn" data-act="unwithdraw">Cofnij rezygnację</button>' : ''}<button class="btn danger" data-act="delT">Usuń turniej</button></div>`, { back: '#/turnieje' });
}
function records(recs) {
  const all = recs.flatMap(m => m.players.map((p, i) => ({ p, r: rawOf(m, i) })));
  const best = (f, show) => { const x = all.filter(a => f(a.r)).sort((a, b) => f(b.r) - f(a.r))[0]; return x ? [show(x.r), name(x.p)] : ['–', '']; };
  const most = new Map(); all.forEach(a => most.set(a.p, (most.get(a.p) ?? 0) + a.r.b180));
  const m180 = [...most].sort((a, b) => b[1] - a[1])[0];
  return `<div class="tiles">${[['Najlepsza średnia meczu', best(r => S.avg(r), r => num(S.avg(r)))], ['Najwyższe zakończenie', best(r => r.high, r => r.high)], ['Najszybszy leg', best(r => r.best && 1 / r.best, r => plural(r.best, 'lotka', 'lotki', 'lotek'))], ['Najwięcej 180', m180?.[1] ? [m180[1], name(m180[0])] : ['–', '']]].map(([l, [v, w]]) => `<div><small>${l}</small><strong>${v}</strong><span>${w}</span></div>`).join('')}</div>`;
}
/** Rezygnację można cofnąć, dopóki żaden mecz zależny od walkoweru nie ruszył. */
const restorable = (t, view) => t.out.filter(p => !t.matches.some(m => { const v = view.get(m.id); return (v.a === p || v.b === p) && v.wo && !m.res && T.locked(t, m); }));

function historyView() {
  const h = forms.H;
  const list = matches().filter(m => m.status === 'done' && (h.kind === 'all' || m.kind === h.kind) && (!h.player || m.players.includes(h.player)));
  return shell('Historia', `<div class="filters">${seg('H', 'tab', [['matches', 'Mecze'], ['tournaments', 'Turnieje i ligi']], 'Widok')}
    ${h.tab === 'matches' ? select('H', 'kind', [['all', 'Wszystkie'], ...Object.entries(KINDS)], 'Rodzaj') + select('H', 'player', [['', 'Wszyscy'], ...[...data.players.values()].map(p => [p.id, esc(p.name)])], 'Gracz') : ''}</div>
    ${h.tab === 'matches' ? list.map(matchCard).join('') || '<p class="empty">Nie ma jeszcze takich meczów.</p>' : tournaments().map(tCard).join('') || '<p class="empty">Nie było jeszcze turnieju.</p>'}`);
}
const missing = () => shell('Nie znaleziono', '<p class="empty">Ten element został usunięty.</p>', { back: '#/' });

/* ---------- mecz: przebieg ---------- */
let input = '', busy = false;
const route = () => location.hash.slice(2).split('/').map(decodeURIComponent);
const current = () => data.matches.get(route()[1]);
const currentT = () => data.tournaments.get(route()[1]);

async function whoStarts(players) {
  if (players.length === 1) return 0;
  const pick = await ask('Kto rzucił bliżej środka?', [...players.map((p, i) => [`${avatar(P(p))} ${name(p)}`, i]), ['Wylosuj', 'random', 'ghost']], { body: '<p>Ta osoba zaczyna pierwszego lega, potem zaczynacie na zmianę.</p>' });
  if (pick !== 'random') return pick;
  const i = T.shuffle(players.map((_, i) => i))[0];
  toast(`Zaczyna ${P(players[i]).name}`);
  return i;
}
const newMatch = (players, cfg, starter, extra) => ({ id: uid(), created: Date.now(), status: 'live', winner: null, players, cfg, starter, visits: [], ...extra });
async function startFree(players, f) {
  const starter = await whoStarts(players);
  if (starter === null) return;
  const cfg = { start: f.start, out: f.out, in: f.in, mode: players.length === 2 ? f.mode : 'ft', n: f.n };
  const m = newMatch([...players], cfg, starter, { kind: players.length === 1 ? 'solo' : 'free' });
  await save('matches', m, 'meta', { id: 'form', ...cfg, mode: f.mode, players });
  input = ''; go(`#/mecz/${m.id}`);
}
function refresh(t) {
  t.matches = t.matches.filter(m => m.stage !== 'dec' || m.rec);
  T.addDeciders(t);
  t.done = !!T.podium(t);
}
function finish(m, winner, wo) {
  Object.assign(m, { status: 'done', winner }, wo ? { wo: true } : {});
  const t = m.tid && data.tournaments.get(m.tid);
  if (!t) return ['matches', m];
  const tm = t.matches.find(x => x.id === m.mid), rs = m.players.map((_, i) => S.raw(m, i));
  tm.res = { w: m.players[winner], legs: replay(m).wins, pts: rs.map(r => r.pts), darts: rs.map(r => r.darts), ...(wo ? { wo: true } : {}) };
  refresh(t);
  return ['matches', m, 'tournaments', t];
}
const muted = () => !!data.meta.get('voice')?.off;
function say(text) {
  if (muted() || !window.speechSynthesis) return;
  speechSynthesis.cancel();
  speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(text), { lang: 'pl-PL' }));
}
async function addVisit(m, v) {
  say(String(v.s));
  const before = replay(m);
  m.visits.push(v); input = '';
  const st = replay(m);
  if (st.winner !== null) { await save(...finish(m, st.winner)); go(`#/wynik/${m.id}`); return; }
  save('matches', m);
  if (st.legs.length > before.legs.length) toast(`Leg dla: ${P(m.players[before.leg.turn]).name}`);
  render();
}
const askDoubles = (max, from = 0) => ask('Ile lotek poszło na double?', Array.from({ length: max - from + 1 }, (_, i) => [String(i + from), i + from]), { cancel: 'Popraw wynik' });
async function send() {
  const m = current(), { leg } = replay(m), state = { left: leg.left[leg.turn], open: leg.open[leg.turn] };
  if (input === '') return toast('Najpierw wpisz sumę');
  const s = +input, c = classify(state, s, m.cfg.out);
  if (c.type === 'error') { input = ''; toast(c.msg); return render(); }
  if (c.type === 'ok') {
    const dd = c.max ? await askDoubles(c.max) : 0;
    return dd === null ? undefined : addVisit(m, { s, d: 3, dd });
  }
  const pick = await ask('Którą lotką skończony leg?', c.darts.map(d => [`${d.k}. lotką`, d]), { cancel: 'Popraw wynik' });
  if (!pick) return;
  const dd = pick.max > 1 ? await askDoubles(pick.max, 1) : pick.max;
  if (dd !== null) await addVisit(m, { s, d: pick.k, dd });
}
async function withdraw(t, p) {
  if (!await ask(`${name(p)} rezygnuje?`, [['Tak, rezygnuje', true, 'danger']], { body: '<p>Rywale dostaną walkowery we wszystkich nierozegranych meczach.</p>' })) return;
  t.out.push(p);
  const live = [...data.matches.values()].find(m => m.tid === t.id && m.status === 'live' && m.players.includes(p));
  if (live) await save(...finish(live, 1 - live.players.indexOf(p), true));
  else { refresh(t); await save('tournaments', t); }
  go(`#/t/${t.id}`); render();
}

const actions = {
  // Przyciski zamiast linków, bo Safari potrafi inaczej kolorować odwiedzone linki.
  go: d => go(d.v),
  set: d => { set(d.o, d.k, JSON.parse(d.v)); render(); },
  step: d => { set(d.o, d.k, +d.v); render(); },
  pick: d => {
    const l = get(d.o, 'players'), i = l.indexOf(d.v);
    if (i >= 0) l.splice(i, 1); else if (l.length >= +d.max) return toast(`Najwięcej ${d.max} graczy`); else l.push(d.v);
    render();
  },
  addPlayer: async d => { const p = await editPlayer(); if (p && d.o && get(d.o, 'players').length < (d.o === 'F' ? 8 : 64)) get(d.o, 'players').push(p.id); render(); },
  editPlayer: async () => { await editPlayer(P(route()[1])); render(); },
  archive: async () => { const p = P(route()[1]); p.archived = !p.archived; forms.F.players = forms.F.players.filter(x => x !== p.id); await save('players', p); render(); },
  startFree: () => startFree(forms.F.players, forms.F),
  rematch: () => { const m = current(); return startFree(m.players, m.cfg); },
  key: d => { if (input.length < 3) input = String(+(input + d.v)); render(); },
  back: () => { input = input.slice(0, -1); render(); },
  undo: async () => { const m = current(); m.visits.pop(); input = ''; save('matches', m); render(); },
  send,
  voice: () => { save('meta', { id: 'voice', off: !muted() }); if (muted()) window.speechSynthesis?.cancel(); render(); },
  leave: () => { const m = current(); input = ''; toast('Mecz zapisany, możesz go wznowić'); go(m.tid ? `#/t/${m.tid}` : '#/'); },
  reopen: async () => {
    const m = current(), t = m.tid && data.tournaments.get(m.tid);
    Object.assign(m, { status: 'live', winner: null }); m.visits.pop(); input = '';
    if (t) { delete t.matches.find(x => x.id === m.mid).res; refresh(t); await save('matches', m, 'tournaments', t); } else await save('matches', m);
    go(`#/mecz/${m.id}`);
  },
  delMatch: async () => { const m = current(); if (await ask('Usunąć ten mecz?', [['Usuń mecz', true, 'danger']], { body: '<p>Zniknie też ze statystyk. Tego nie da się cofnąć.</p>' })) { await del([['matches', m.id]]).catch(() => toast('Nie udało się usunąć')); go('#/historia'); } },
  useTpl: d => { const x = BUILTIN.find(b => b.id === d.v) ?? data.templates.get(d.v); forms.T = { ...structuredClone(x), players: [], title: `${x.name} ${new Date().toLocaleDateString('pl-PL', { day: 'numeric', month: 'numeric' })}` }; go('#/nowy-turniej'); },
  saveTpl: async () => {
    const f = forms.T, own = data.templates.has(f.id);
    const how = ask('Zapisz szablon', [...(own ? [['Nadpisz', 'over', 'primary']] : []), ['Zapisz jako nowy', 'new', own ? '' : 'primary']], { body: `<label class="field">Nazwa szablonu<input id="tn" required maxlength="40" value="${esc(own ? f.name : `${f.name} (mój)`)}"></label>` });
    const r = await how, nm = $('#tn').value.trim();
    if (!r || !nm) return;
    const { players, title, ...x } = structuredClone(f);
    Object.assign(x, { name: nm, count: players.length || f.count, id: r === 'over' ? f.id : uid() });
    await save('templates', x);
    f.id = x.id; f.name = nm; toast('Szablon zapisany'); render();
  },
  delTpl: async () => { if (await ask('Usunąć szablon?', [['Usuń szablon', true, 'danger']])) { await del([['templates', forms.T.id]]).catch(() => toast('Nie udało się usunąć')); go('#/turnieje'); } },
  startT: async () => {
    const { players, title, id, name: tplName, ...tpl } = structuredClone(forms.T);
    if (T.problem(tpl, players.length)) return;
    const order = T.shuffle(players);
    const t = { id: uid(), name: title.trim() || tplName, created: Date.now(), tpl, players: order, out: [], matches: T.build(tpl, order), done: false };
    await save('tournaments', t); forms.T = null; toast('Pary wylosowane'); location.replace(`#/t/${t.id}`);
  },
  playT: async d => {
    const t = currentT(), tm = t.matches.find(m => m.id === d.v);
    input = '';
    if (tm.rec) return go(`#/mecz/${tm.rec}`);
    const v = T.resolve(t).get(tm.id), players = [v.a, v.b], starter = await whoStarts(players);
    if (starter === null) return;
    const { out, in: entry, mode } = t.tpl;
    const m = newMatch(players, { start: T.roundStart(t, tm.key), out, in: entry, mode, n: T.roundN(t, tm.key) }, starter, { kind: t.tpl.type === 'league' ? 'league' : 'cup', tid: t.id, mid: tm.id });
    tm.rec = m.id;
    await save('matches', m, 'tournaments', t);
    go(`#/mecz/${m.id}`);
  },
  withdraw: async () => { const t = currentT(), p = await ask('Kto rezygnuje?', t.players.filter(p => !t.out.includes(p)).map(p => [name(p), p])); if (p) await withdraw(t, p); },
  withdrawLive: async () => { const m = current(), p = await ask('Kto rezygnuje z turnieju?', m.players.map(p => [name(p), p])); if (p) await withdraw(data.tournaments.get(m.tid), p); },
  unwithdraw: async () => { const t = currentT(), p = await ask('Kto wraca do gry?', restorable(t, T.resolve(t)).map(p => [name(p), p])); if (p) { t.out = t.out.filter(x => x !== p); refresh(t); await save('tournaments', t); render(); } },
  delT: async () => { const t = currentT(); if (await ask('Usunąć turniej?', [['Usuń turniej i jego mecze', true, 'danger']], { body: '<p>Mecze znikną też ze statystyk graczy. Tego nie da się cofnąć.</p>' })) { await del([['tournaments', t.id], ...matches().filter(m => m.tid === t.id).map(m => ['matches', m.id])]).catch(() => toast('Nie udało się usunąć')); go('#/turnieje'); } },
  backup: async () => {
    const file = new File([dump()], `dart-tracker-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== 'AbortError') toast('Nie udało się zapisać kopii'); return; }
    } else { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); }
    await save('meta', { id: 'backup', at: Date.now() }); render();
  },
  import: () => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json';
    i.onchange = async () => {
      try {
        const d = parse(await i.files[0].text());
        if (!await ask('Wczytać kopię?', [['Zastąp obecne dane', true, 'danger']], { body: `<p>W kopii jest ${plural(d.players.length, 'gracz', 'graczy', 'graczy')} i ${plural(d.matches.length, 'mecz', 'mecze', 'meczów')}. Wszystko, co jest teraz w aplikacji, zostanie zastąpione.</p>` })) return;
        await restore(d); memo.clear(); forms.F.players = []; toast('Kopia wczytana'); render();
      } catch (e) { toast(e.message || 'Nie udało się wczytać kopii'); }
    };
    i.click();
  },
};

/* ---------- pętla aplikacji ---------- */
const views = { '': home, mecz: scoring, wynik: result, gracze: players, gracz: profile, turnieje: tournamentsView, 'nowy-turniej': newTournament, t: tournament, historia: historyView };
let shown = '';
function render() {
  const [r, ...args] = route(), app = $('#app'), same = shown === location.hash;
  const tops = ['main', '.side'].map(q => app.querySelector(q)?.scrollTop ?? 0), inner = [...app.querySelectorAll('.scroll')].map(x => x.scrollLeft);
  const f = document.activeElement?.dataset, key = f && (f.act || f.k) ? ['act', 'o', 'k', 'v'].filter(k => f[k] !== undefined && !(f.act === 'step' && k === 'v')).map(k => `[data-${k}="${CSS.escape(f[k])}"]`).join('') : null;
  app.innerHTML = (views[r] ?? missing)(...args);
  if (same) {
    ['main', '.side'].forEach((q, i) => { const el = app.querySelector(q); if (el) el.scrollTop = tops[i]; });
    app.querySelectorAll('.scroll').forEach((x, i) => { x.scrollLeft = inner[i] ?? 0; });
    if (key) app.querySelector(key)?.focus({ preventScroll: true });
  }
  shown = location.hash;
  wake(r === 'mecz');
}
let lock = null;
async function wake(on) {
  try {
    if (on && (!lock || lock.released)) lock = await navigator.wakeLock?.request('screen');
    if (!on && lock) { await lock.release(); lock = null; }
  } catch { /* brak zgody systemu, np. tryb oszczędzania baterii */ }
}
async function run(act, d) {
  if (busy) return;
  busy = true;
  try { await actions[act](d); } finally { busy = false; }
}
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) run(b.dataset.act, b.dataset); });
document.addEventListener('change', e => {
  const { o, k } = e.target.dataset;
  if (!o) return;
  let v = e.target.value;
  if (k === 'start' && e.target.type === 'number') { v = Math.round(+v); if (!(v >= 2 && v <= 1001)) { toast('Podaj liczbę od 2 do 1001'); return render(); } }
  set(o, k, k.startsWith('st.') ? +v : v); render();
});
addEventListener('hashchange', () => { if ($('#dlg').open) $('#dlg').close(''); input = ''; render(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(route()[0] === 'mecz'); });

try {
  await open();
  const { id, ...saved } = data.meta.get('form') ?? {};
  Object.assign(forms.F, saved);
  forms.F.players = forms.F.players.filter(p => P(p) && !P(p).archived);
  render();
} catch (e) {
  console.error(e);
  $('#app').innerHTML = '<main><h1>Nie można otworzyć danych</h1><p>Zamknij aplikację i otwórz ją ponownie. Tryb prywatny Safari nie pozwala zapisywać danych.</p></main>';
}
if ('serviceWorker' in navigator) {
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then(reg => {
    const offer = () => reg.waiting && had && toast('Jest nowa wersja aplikacji', 'Odśwież', () => reg.waiting.postMessage('update'));
    offer();
    reg.addEventListener('updatefound', () => reg.installing.addEventListener('statechange', offer));
  }).catch(console.error);
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) location.reload(); });
}
