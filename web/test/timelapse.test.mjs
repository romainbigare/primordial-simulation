// The time-lapse of fast play (web/src/timelapse.ts) and the field of where a kind lives (web/src/lapse-field.ts). Run after
// `npx tsc -p .`: `node --test test/timelapse.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { TIMELAPSE_FROM, LAPSE_FADE_S, Lapse, lapseAt, isFast, eased } = new Function(`${plain('timelapse')}\nreturn { TIMELAPSE_FROM, LAPSE_FADE_S, Lapse, lapseAt, isFast, eased };`)();
const field = new Function(`${plain('lapse-field')}\nreturn { KERNEL_SQUARES, kernel, emptyGrid, splat, latticeSum, lineIsDry, patchShare };`)();

test('play is a time-lapse from the threshold up, and only while it plays', () => {
  assert.equal(isFast(TIMELAPSE_FROM, true), true);
  assert.equal(isFast(TIMELAPSE_FROM / 2, true), false);
  assert.equal(isFast(Infinity, true), true);
  assert.equal(isFast(Infinity, false), false);
});

test('the fade is a pure function of the speed history and the real time, and never jumps', () => {
  const turns = [{ t: 10, on: true }, { t: 10.4, on: false }, { t: 20, on: true }];
  const start = { t: -Infinity, share: 0, on: false };
  const at = t => lapseAt(start, turns, t);
  assert.equal(at(9), 0);
  // The same moment gives the same share however often it is asked, and in any order.
  assert.equal(at(10.3), at(10.3));
  assert.equal(at(10.3), lapseAt(start, [turns[0]], 10.3));
  // It goes up while on at 1 / LAPSE_FADE_S a second, turns down at once when off, and is whole after a second.
  assert.ok(Math.abs(at(10.3) - 0.3 / LAPSE_FADE_S) < 1e-12);
  assert.ok(Math.abs(at(10.4) - 0.4 / LAPSE_FADE_S) < 1e-12);
  assert.ok(Math.abs(at(10.5) - 0.3 / LAPSE_FADE_S) < 1e-12);
  assert.equal(at(19.9), 0);
  assert.equal(at(20 + LAPSE_FADE_S), 1);
  // No step larger than the clock's step allows, anywhere.
  let before = at(0);
  for (let t = 0.001; t < 30; t += 0.001) { const now = at(t); assert.ok(Math.abs(now - before) <= 0.001 / LAPSE_FADE_S + 1e-9, `jump at ${t}`); before = now; }
});

test('the page turns the time-lapse on at the threshold, off under it and on a pause, and a scene under way holds it back', () => {
  const l = new Lapse();
  l.watch(TIMELAPSE_FROM / 4, true, false, 0);
  assert.equal(l.share(1), 0);
  l.watch(TIMELAPSE_FROM, true, false, 10);
  assert.equal(l.share(10), 0);
  assert.ok(Math.abs(eased(0.5) - l.share(10.5)) < 1e-12);
  assert.equal(l.share(12), 1);
  assert.equal(l.wants, true);
  // Slower: the bodies come back over a second; a pause too.
  l.watch(TIMELAPSE_FROM / 4, true, false, 20);
  assert.equal(l.share(20), 1);
  assert.equal(l.share(21), 0);
  l.watch(TIMELAPSE_FROM, true, false, 30);
  l.watch(TIMELAPSE_FROM, false, false, 40);
  assert.equal(l.share(41), 0);
  // A chase under way plays to its end first: the time-lapse only starts after it, and a fade never waits.
  const c = new Lapse();
  c.watch(TIMELAPSE_FROM, true, true, 0);
  assert.equal(c.wants, true);
  assert.equal(c.share(5), 0);
  c.watch(TIMELAPSE_FROM, true, false, 6);
  assert.ok(c.share(6.5) > 0);
  assert.equal(c.share(8), 1);
  c.watch(TIMELAPSE_FROM, true, true, 9);
  assert.equal(c.share(10), 1, 'a scene that starts later does not turn it off');
});

/** The field of a lattice of squares `side` m apart, `n` members each, sampled along a line of y = `y` m across x (m) in steps of `dx`. */
function along(spots, side, y, from, to, dx) {
  const grid = field.emptyGrid(Math.round((to - from) / dx) + 1, 3, from, y - dx, dx);
  field.splat(grid, spots, field.KERNEL_SQUARES * side);
  return Array.from({ length: grid.w }, (_, i) => grid.v[grid.w + i]);
}

test('the field of where a kind lives has no edge at a square\'s border', () => {
  const side = 2000, spots = [];
  // Two squares side by side with very different members, in a lattice; a border runs between them at x = 5 * side.
  for (let sy = 0; sy < 10; sy++) for (let sx = 0; sx < 10; sx++) spots.push({ x: (sx + 0.5) * side, y: (sy + 0.5) * side, n: sx < 5 ? 100 : 1 });
  const dx = 25, line = along(spots, side, 5 * side, 3 * side, 7 * side, dx), steps = line.slice(1).map((v, i) => Math.abs(v - line[i]));
  const border = Math.round((5 * side - 3 * side) / dx);
  const across = Math.max(...steps.slice(border - 2, border + 2)), inside = Math.max(...steps.filter((_, i) => Math.abs(i - border) > 2));
  assert.ok(across <= inside, `a step across the border (${across}) is larger than inside a square (${inside})`);
  // Near a square's own middle the field is no steeper than elsewhere either: the kernel is smooth where it ends.
  assert.ok(Math.max(...steps) < 100 * 0.05, 'no step is more than a few hundredths of a square\'s members at 25 m');
});

test('a field of one member in every square has no ripple at the squares\' spacing', () => {
  const side = 2000, spots = [];
  for (let sy = 0; sy < 12; sy++) for (let sx = 0; sx < 12; sx++) spots.push({ x: (sx + 0.5) * side, y: (sy + 0.5) * side, n: 1 });
  const line = along(spots, side, 6 * side, 4 * side, 8 * side, 50), mean = line.reduce((a, b) => a + b, 0) / line.length;
  const ripple = (Math.max(...line) - Math.min(...line)) / mean;
  assert.ok(ripple < 0.04, `a ripple of ${ripple}`);
  assert.ok(Math.abs(field.latticeSum(side) - mean) / mean < 0.04, 'a lattice sum tells what the middle holds');
});

test('the kernel is 1 at its middle and 0 with no slope at its radius', () => {
  assert.equal(field.kernel(0, 100), 1);
  assert.equal(field.kernel(100, 100), 0);
  assert.equal(field.kernel(150, 100), 0);
  assert.ok(field.kernel(99, 100) < 1e-4);
});

test('a straight streak is drawn only where every point of the line is dry', () => {
  // A map of 6 x 3 squares of 100 m with a lake in the squares (2, 1) and (3, 1).
  const wet = new Uint8Array(18); wet[1 * 6 + 2] = wet[1 * 6 + 3] = 1;
  const dry = (a, b) => field.lineIsDry(a, b, 50, wet, 6, 3, 100);
  assert.equal(dry([50, 50], [550, 50]), true);
  assert.equal(dry([50, 150], [550, 150]), false);
  // A line that only grazes the lake's squares between its test points is still refused by the points a half square apart.
  assert.equal(dry([50, 50], [350, 250]), false);
  assert.equal(dry([50, 250], [550, 250]), true);
  // An end in the water is refused, and a line off the map counts by the nearest square.
  assert.equal(dry([250, 50], [250, 150]), false);
  assert.equal(dry([-500, 50], [-400, 50]), true);
});

test('patches are whole at a square of 100 px, gone where a square is wider than the view, and ease between', () => {
  const share = px => field.patchShare(px, 700, 100);
  assert.equal(share(20), 1);
  assert.equal(share(100), 1);
  assert.equal(share(700), 0);
  assert.equal(share(6667), 0);
  let last = 1;
  for (let px = 100; px <= 700; px += 20) { const v = share(px); assert.ok(v <= last + 1e-12); last = v; }
  assert.ok(share(264) > 0.2 && share(264) < 0.8);
});
