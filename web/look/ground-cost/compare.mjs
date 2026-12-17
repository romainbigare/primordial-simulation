// The difference between two runs of the plates' bench (plates.js): node web/look/ground-cost/compare.mjs DIR_A DIR_B. Each DIR holds dump/<place>_<size>_<depth>_<x>_<y>_<layer>.b64 and bench.json.
// For each place and size: of the colour layer, over the content texels of its plates (the gutter is drawn the same way and is left out), the texels that differ, the largest and the mean difference of a texel (the
// largest of its four channels, of 255), the 99th percentile over the texels the crowns cover most (alpha of the colour over `UNDER`: the marks' alpha is 0.85 at most) and over the rest; and the largest difference of
// the other layers. The ms a plate of each run.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const SIDE = 258, GUTTER = 1, UNDER = 195;
const [a, b, suffixA = '', suffixB = ''] = process.argv.slice(2);
const bytes = (dir, f, suffix = '') => Buffer.from(readFileSync(join(dir, 'dump', f.replace(/\.b64$/, suffix + '.b64')), 'utf8'), 'base64');
const rows = d => JSON.parse(readFileSync(join(d, 'bench.json'), 'utf8'));
const files = readdirSync(join(a, 'dump')).filter(f => f.endsWith('_colour.b64')).sort();
const q = (xs, p) => { if (!xs.length) return 0; const s = Float64Array.from(xs).sort(); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const by = new Map();
for (const f of files) {
  const [place, size] = f.split('_'), x = bytes(a, f, suffixA), y = bytes(b, f, suffixB), key = `${place} ${size}`;
  const r = by.get(key) ?? { n: 0, changed: 0, max: 0, sum: 0, under: [], rest: [], restChanged: 0, other: {} };
  by.set(key, r);
  for (let j = GUTTER; j < SIDE - GUTTER; j++) for (let i = GUTTER; i < SIDE - GUTTER; i++) {
    const k = 4 * (j * SIDE + i);
    const dif = Math.max(Math.abs(x[k] - y[k]), Math.abs(x[k + 1] - y[k + 1]), Math.abs(x[k + 2] - y[k + 2]), Math.abs(x[k + 3] - y[k + 3]));
    r.n++; r.sum += dif; if (dif) r.changed++; if (dif > r.max) r.max = dif;
    if (x[k + 3] >= UNDER) r.under.push(dif); else { r.rest.push(0); if (dif) r.restChanged++; }
  }
  for (const layer of ['snow', 'motionA', 'motionB', 'trees']) {
    const g = f.replace('_colour', '_' + layer);
    try { const u = bytes(a, g, suffixA), v = bytes(b, g, suffixB); let m = 0; for (let k = 0; k < u.length; k++) m = Math.max(m, Math.abs(u[k] - v[k])); r.other[layer] = Math.max(r.other[layer] ?? 0, m); } catch { /* no such layer */ }
  }
}
const ra = rows(a), rb = rows(b);
// (The ms of a place: the mean over its plates of the best of the repeats; a run with several `least` values has a list of them for each, and the suffix `@value` names the one.)
const ms = (rs, key, suffix) => {
  const [p, s] = key.split(' '), r = rs.find(o => o.place === p && o.size === s);
  if (!r) return NaN;
  const list = Array.isArray(r.ms[0]) ? r.ms[suffix ? r.least.findIndex(l => '@' + l === suffix) : 0] : r.ms;
  return list.reduce((u, v) => u + v, 0) / list.length;
};
console.log('| place size | texels changed | max | mean (all) | under crowns: share of texels, p99, max | outside: changed | other layers max | ms a plate A -> B |');
console.log('|---|---:|---:|---:|---|---:|---|---:|');
for (const [key, r] of by) {
  const ux = r.under.length ? Math.max(...r.under) : 0;
  console.log(`| ${key} | ${(100 * r.changed / r.n).toFixed(1)} % | ${r.max} | ${(r.sum / r.n).toFixed(3)} | ${(100 * r.under.length / r.n).toFixed(0)} %, ${q(r.under, 0.99)}, ${ux} | ${r.restChanged} | ${Object.entries(r.other).map(([l, m]) => `${l} ${m}`).join(', ')} | ${ms(ra, key, suffixA).toFixed(0)} -> ${ms(rb, key, suffixB).toFixed(0)} |`);
}
