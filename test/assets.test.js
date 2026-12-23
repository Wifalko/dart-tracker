import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

test('service worker ma komplet plików i aktualną wersję', () => {
  const sw = readFileSync('sw.js', 'utf8');
  const assets = [...sw.match(/ASSETS = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]).filter(a => a !== './');
  for (const dir of ['js', 'icons']) for (const f of readdirSync(dir)) assert.ok(assets.includes(`${dir}/${f}`), `${dir}/${f} brakuje w ASSETS`);
  const h = createHash('sha256');
  assets.forEach(a => h.update(readFileSync(a)));
  assert.equal(sw.match(/VERSION = '([^']*)'/)[1], h.digest('hex').slice(0, 10), 'Wklej oczekiwaną wartość do VERSION w sw.js');
});
