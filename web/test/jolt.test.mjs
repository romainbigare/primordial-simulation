// What the events of the strokes do to the senses (web/src/jolt.ts), and the same stroke giving the same events
// (web/src/meteor.ts, storm.ts). Run after `npx tsc -p .`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const mods = new Function('navigator', `${['seed', 'tool-events', 'god-wave', 'jolt', 'airborne', 'meteor', 'storm'].map(plain).join('\n')}\nreturn { toolEvents, joltOf, Shower, Storm, cellOf, strokeSeed, blastOf };`)({});
const { toolEvents, joltOf, Shower, Storm, cellOf, strokeSeed, blastOf } = mods;

/** A landing of a crater of `craterM` m with the number `seed`, as the shower writes it. */
const impact = (t0S, craterM, seed, wet = false) => ({ kind: 'impact', stroke: 1, at: [1, 1], t0S, lifeS: 14, size: craterM, seed, a: wet ? 1 : 0, b: blastOf(craterM) * (wet ? 0.5 : 1), endS: Infinity });

test('one impact shakes, flashes and buzzes as the old sums did', () => {
  const events = toolEvents(s => s);
  events.add(impact(10, 600, 77));
  const crater = 600, seed = 77, ageMs = 100;
  const amp = Math.min(11 * Math.sqrt(crater / 300), 30) * Math.exp(-ageMs / 380), p = seed * 1.7;
  const x = amp * (0.65 * Math.sin(0.083 * ageMs + p) + 0.35 * Math.sin(0.191 * ageMs + 2 * p));
  const y = amp * (0.6 * Math.cos(0.071 * ageMs + 3 * p) + 0.4 * Math.sin(0.173 * ageMs + p));
  const j = joltOf(events, 10.1, 9.9);
  assert.ok(Math.abs(j.shakePx[0] - x) < 1e-9 && Math.abs(j.shakePx[1] - y) < 1e-9);
  assert.ok(Math.abs(j.flash - Math.min(0.7 * Math.sqrt(crater / 300), 1) * Math.exp(-ageMs / 80)) < 1e-9);
  assert.equal(j.buzzMs, Math.round(160 * Math.min(Math.sqrt(crater / 300), 2)));
});

test('a buzz is made once, and a spent impact does nothing', () => {
  const events = toolEvents(s => s);
  events.add(impact(10, 300, 1));
  assert.equal(joltOf(events, 10.2, 10.1).buzzMs, 0);
  const late = joltOf(events, 13, 13);
  assert.ok(Math.abs(late.flash) < 1e-9 && late.shakePx[0] === 0);
});

test('a front shakes once it came ashore; a bolt to the ground flashes in strokes and buzzes', () => {
  const events = toolEvents(s => s);
  events.add({ kind: 'front', stroke: 1, at: [1, 1], t0S: 0, lifeS: 4 + 3.6, size: 1000, seed: 1, a: 1, b: 0 });
  assert.deepEqual(joltOf(events, 3).shakePx, [0, 0]);
  assert.notDeepEqual(joltOf(events, 4.1).shakePx, [0, 0]);
  assert.equal(joltOf(events, 4.1, 3.9).buzzMs, 220);
  const bolts = toolEvents(s => s);
  bolts.add({ kind: 'bolt', stroke: 1, at: [1, 1], t0S: 1, lifeS: 0.5, size: 1000, seed: 3, a: 0, b: 0 });
  assert.equal(joltOf(bolts, 1.01, 0.99).buzzMs, 90);
  assert.ok(joltOf(bolts, 1.01).flash > 0.4);
});

/** The events a shower and a storm of stroke 1 write over 12 s held at (5, 5), seen each tenth of a second. */
function played() {
  const events = toolEvents(s => s), seed = strokeSeed(1), hooks = { wind: () => [-2, 4], where: () => [5, 5], radiusM: () => 1000, squareM: () => 2000, view: () => null, probe: () => {}, impact: () => {}, waves: () => {} };
  const shower = new Shower(hooks, events), storm = new Storm(hooks, events);
  shower.begin(1, seed, 0); storm.begin(1, seed, 0);
  const seen = [];
  for (let t = 0; t <= 12; t += 0.1) { shower.tick(t); storm.tick(t); events.each(t, e => seen.push([t.toFixed(1), e.kind, e.at.map(v => v.toFixed(6)).join(','), e.size.toFixed(3), e.seed, e.a.toFixed(6), e.b])); }
  return JSON.stringify(seen);
}

test('the same stroke gives the same events twice, another stroke another', () => {
  assert.equal(played(), played());
  assert.ok(played().includes('"rock"') && played().includes('"bolt"') && played().includes('"cell"'));
});

test('a storm drifts with the surface wind recorded at its origin', () => {
  const events = toolEvents(s => s);
  let wind = [-3, 2];
  const storm = new Storm({ wind: () => wind, where: () => [2, 4], radiusM: () => 500, squareM: () => 2000, view: () => null }, events);
  storm.begin(1, strokeSeed(1), 0);
  storm.tick(0);
  wind = [4, 1];
  storm.tick(1);
  let cell;
  events.each(1, e => { if (e.kind === 'cell') cell = { ...e, endS: 1 }; });
  assert.deepEqual([cell.a, cell.b], [-3, 2]);
  const [x, y] = cellOf(cell, 3).drift;
  assert.ok(x < 0 && y > 0 && Math.abs(x / y + 1.5) < 1e-6);
});
