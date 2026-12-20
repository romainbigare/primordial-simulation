#!/usr/bin/env node
// Read the viewer's monthly EWF frames for fixed map squares. The tape quantises each
// layer to a byte: 0 can mean missing, and logarithmic 0 also means below its display
// minimum. Such values are reported as null, not assumed dry or bare. Linear 255 and
// logarithmic 255 are at or above the maximum. Rain and rise are moving year means.
// Usage: node persistence.mjs WORLD.ewf.gz X,Y [X,Y ...] [--dry-below FRACTION]
// `roots` is the fraction of the drier land's root-reachable liquid held at the start
// of life's month; `filled` is the saturated-land pore fraction where available. A
// user-supplied dry threshold is a screen, not a physiological or biome boundary.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const [path, ...args] = process.argv.slice(2);
if (!path) throw new Error('usage: persistence.mjs WORLD.ewf.gz X,Y [X,Y ...] [--dry-below FRACTION]');
const at = args.indexOf('--dry-below');
let threshold = null;
if (at >= 0) {
  threshold = Number(args[at + 1]);
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) throw new Error('dry threshold must be between 0 and 1');
  args.splice(at, 2);
}
if (!args.length) throw new Error('give at least one X,Y map square');
const raw = gunzipSync(readFileSync(path));
if (raw.toString('ascii', 0, 4) !== 'EWF2') throw new Error('not an EWF2 viewer tape');
const headerLength = raw.readUInt32LE(4), meta = JSON.parse(raw.toString('utf8', 8, 8 + headerLength));
const cells = meta.w * meta.h, frameLength = cells * meta.layers.length, offset = 8 + headerLength;
if (raw.length - offset !== frameLength * meta.frames.length) throw new Error('frame data does not match its header');
const wanted = ['roots', 'filled', 'wet', 'wet_share', 'rain', 'rises', 'plants', 'wood', 'leaf', 'seeds', 'grown', 'flame', 'burnt', 'loose'];
const layer = new Map(meta.layers.map((l, i) => [l.name, { ...l, i }]));
for (const name of wanted) if (!layer.has(name)) throw new Error(`missing tape layer: ${name}`);
const decode = (l, byte) => {
  if (byte === 0) return null;
  if (l.scale === 'raw') return byte / 255;
  if (l.scale === 'lin') return l.min + byte / 255 * (l.max - l.min);
  return Math.exp(Math.log(l.min) + (byte - 1) / 254 * Math.log(l.max / l.min));
};
const sites = args.map(text => {
  const xy = text.split(',').map(Number);
  if (xy.length !== 2 || xy.some(v => !Number.isInteger(v)) || xy[0] < 0 || xy[0] >= meta.w || xy[1] < 0 || xy[1] >= meta.h) throw new Error(`invalid square ${text}`);
  return { square: xy, index: xy[1] * meta.w + xy[0], months: [], years: [], longestDryMonths: null };
});
for (let frame = 0; frame < meta.frames.length; frame++) {
  const base = offset + frame * frameLength;
  for (const site of sites) {
    const values = {};
    for (const name of wanted) {
      const l = layer.get(name), byte = raw[base + l.i * cells + site.index];
      values[name] = { value: decode(l, byte), byte };
    }
    site.months.push({ year: meta.frames[frame].year, ...values });
  }
}
for (const site of sites) {
  const byYear = new Map();
  let run = 0, longest = 0, start = null, longestStart = null, longestEnd = null, lastDay = null;
  for (let i = 0; i < site.months.length; i++) {
    const m = site.months[i], year = Math.floor(m.year), roots = m.roots.value;
    if (!byYear.has(year)) byYear.set(year, { year, frames: 0, rootsKnown: 0, dryMonths: 0, minRoots: null, maxRoots: null, fireMonths: 0 });
    const y = byYear.get(year); y.frames++;
    if (roots !== null) {
      y.rootsKnown++; y.minRoots = y.minRoots === null ? roots : Math.min(y.minRoots, roots); y.maxRoots = y.maxRoots === null ? roots : Math.max(y.maxRoots, roots);
      if (threshold !== null && roots < threshold) y.dryMonths++;
    }
    // Frame days are checked so a missing month or unavailable root value breaks a spell.
    const day = meta.frames[i].day, consecutive = lastDay === null || day - lastDay === meta.days_per_year / 12;
    if (threshold !== null && roots !== null && roots < threshold) {
      if (!consecutive || run === 0) { run = 1; start = m.year; } else run++;
      if (run > longest) { longest = run; longestStart = start; longestEnd = m.year; }
    } else { run = 0; start = null; }
    lastDay = day;
    if (m.flame.value !== null && m.flame.value > 0) y.fireMonths++;
  }
  site.years = [...byYear.values()];
  site.longestDryMonths = threshold === null ? null : longest;
  site.longestDryInterval = threshold === null || longest === 0 ? null : { start: longestStart, end: longestEnd };
}
console.log(JSON.stringify({ source: { path, seed: meta.seed, width: meta.w, height: meta.h, daysPerYear: meta.days_per_year, frames: meta.frames.length, threshold, layerMetadata: wanted.map(n => layer.get(n)) }, sites }));
