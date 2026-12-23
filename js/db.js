// Wszystko leży w IndexedDB na urządzeniu; w pamięci trzymamy kopię, żeby ekrany rysowały się bez czekania.
const STORES = ['players', 'matches', 'tournaments', 'templates', 'meta'];
export const data = Object.fromEntries(STORES.map(s => [s, new Map()]));
let db;
const tx = (stores, fn) => new Promise((ok, fail) => {
  const t = db.transaction(stores, 'readwrite');
  t.oncomplete = ok; t.onerror = t.onabort = () => fail(t.error);
  fn(t);
});
export async function open() {
  db = await new Promise((ok, fail) => {
    const r = indexedDB.open('dart-tracker', 1);
    r.onupgradeneeded = () => STORES.forEach(s => r.result.createObjectStore(s, { keyPath: 'id' }));
    r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error);
  });
  await Promise.all(STORES.map(s => new Promise((ok, fail) => {
    const r = db.transaction(s).objectStore(s).getAll();
    r.onsuccess = () => { r.result.forEach(x => data[s].set(x.id, x)); ok(); }; r.onerror = () => fail(r.error);
  })));
  navigator.storage?.persist?.();
}
/** put('matches', m, 'tournaments', t) zapisuje wszystko w jednej transakcji. */
export function put(...pairs) {
  const items = [];
  for (let i = 0; i < pairs.length; i += 2) { items.push([pairs[i], pairs[i + 1]]); data[pairs[i]].set(pairs[i + 1].id, pairs[i + 1]); }
  return tx([...new Set(items.map(x => x[0]))], t => items.forEach(([s, x]) => t.objectStore(s).put(x)));
}
export function del(items) {
  items.forEach(([s, id]) => data[s].delete(id));
  return tx([...new Set(items.map(x => x[0]))], t => items.forEach(([s, id]) => t.objectStore(s).delete(id)));
}
export const dump = () => JSON.stringify({ app: 'dart-tracker', version: 1, ...Object.fromEntries(STORES.map(s => [s, [...data[s].values()]])) });
/** Sprawdza plik kopii i zwraca jego dane; rzuca Error z komunikatem dla użytkownika. */
export function parse(text) {
  let d; try { d = JSON.parse(text); } catch { throw Error('To nie jest plik kopii zapasowej'); }
  const ok = d?.app === 'dart-tracker' && d.version === 1 && STORES.every(s => Array.isArray(d[s]) && d[s].every(x => typeof x?.id === 'string'));
  const ids = ok && new Set(d.players.map(p => p.id));
  if (!ok || !d.players.every(p => typeof p.name === 'string' && Number.isInteger(p.color))
    || !d.matches.every(m => Array.isArray(m.visits) && Array.isArray(m.players) && m.cfg && m.players.every(p => ids.has(p)))
    || !d.tournaments.every(t => Array.isArray(t.matches) && Array.isArray(t.players) && t.tpl && t.players.every(p => ids.has(p)))) throw Error('Plik kopii jest uszkodzony albo pochodzi z innej aplikacji');
  return d;
}
export async function restore(d) {
  await tx(STORES, t => STORES.forEach(s => { t.objectStore(s).clear(); d[s].forEach(x => t.objectStore(s).put(x)); }));
  STORES.forEach(s => { data[s].clear(); d[s].forEach(x => data[s].set(x.id, x)); });
}
