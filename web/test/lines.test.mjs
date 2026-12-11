// The list of lines the lines' layer draws (web/src/line-list.ts). Run after `npx tsc -p .`: `node --test test/lines.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { LineList, LINES_ACROSS, LINE_TEXELS, LINE_FADE_S, REAL_WRAP_S, LINE_WAY } = new Function(`${['layout', 'line-list'].map(plain).join('\n')}\nreturn { LineList, LINES_ACROSS, LINE_TEXELS, LINE_FADE_S, REAL_WRAP_S, LINE_WAY };`)();
const SEG = 4 * LINE_TEXELS;
const line = (key, points, extra = {}) => ({ key, points, seed: 0.25, used: 0.5, animal: 0, kind: LINE_WAY, ...extra });
const seg = (list, i) => Array.from(list.data.slice(i * SEG, (i + 1) * SEG));

test('a line is cut into segments that know their neighbours, their distance along the line and its length', () => {
  const list = new LineList();
  list.replace([line('a', [[100, 100], [103, 100], [103, 104]])], 10);
  assert.equal(list.segments, 2);
  // The origin is the middle of the box of the points, so the numbers stay small far from the map's corner.
  assert.deepEqual(list.origin, [101.5, 102]);
  const [a, b] = [seg(list, 0), seg(list, 1)];
  // First: from (100,100) to (103,100); no point before it (its own start), the point after is the next end.
  assert.deepEqual(a.slice(0, 8), [-1.5, -2, 1.5, -2, -1.5, -2, 1.5, 2]);
  assert.deepEqual(a.slice(8, 12), [0, 3, 7, 0.25]);
  // Second: its point before is the first's start, and it ends the line.
  assert.deepEqual(b.slice(0, 8), [1.5, -2, 1.5, 2, -1.5, -2, 1.5, 2]);
  assert.deepEqual(b.slice(8, 12), [3, 7, 7, 0.25]);
  // The two share the joint's three points, so they cut along one line.
  assert.deepEqual(a.slice(2, 4), b.slice(0, 2));
  assert.deepEqual(b.slice(4, 6), a.slice(0, 2));
  assert.equal(a[12], 0.5);
  assert.equal(a[13], 10);
  assert.equal(a[14], -1);
  assert.equal(a[15], LINE_WAY);
});

test('a set that holds the same lines changes nothing; a changed line goes and a new one comes, fading over LINE_FADE_S', () => {
  const list = new LineList(), keep = line('keep', [[0, 0], [10, 0]]);
  list.replace([keep, line('old', [[0, 5], [10, 5]])], 0);
  list.due = false;
  list.replace([keep, line('old', [[0, 5], [10, 5]])], 1);
  assert.equal(list.due, false, 'the same lines: no change');
  list.replace([keep, line('new', [[0, 9], [10, 9]])], 5);
  assert.equal(list.due, true);
  const born = Array.from({ length: list.segments }, (_, i) => seg(list, i).slice(13, 15));
  assert.equal(born.length, 3, 'the line that goes is kept to fade out');
  assert.ok(born.some(b => b[0] === 0 && b[1] === -1), 'the line that stays keeps its birth');
  assert.ok(born.some(b => b[0] === 0 && b[1] === 5), 'the old line goes at the time of the set');
  assert.ok(born.some(b => b[0] === 5 && b[1] === -1), 'the new line is born then');
  // Not settled before its fade is over, and then the old line is dropped and the others stand whole.
  list.due = false;
  list.settle(5 + LINE_FADE_S / 2);
  assert.equal(list.due, false);
  list.settle(5 + LINE_FADE_S + 0.5);
  assert.equal(list.due, true);
  assert.equal(list.segments, 2);
  for (let i = 0; i < 2; i++) assert.deepEqual(seg(list, i).slice(13, 15), [-1, -1]);
});

test('the clock\'s wrap does not bring a settled line in again, and a settle is found across the wrap', () => {
  const list = new LineList();
  list.replace([line('a', [[0, 0], [1, 0]])], REAL_WRAP_S - 0.5);
  list.settle(0.9);
  assert.equal(list.due, true);
  assert.deepEqual(seg(list, 0).slice(13, 15), [-1, -1]);
});

test('the list grows by doubling and holds no more than its most', () => {
  const list = new LineList(), first = list.capacity;
  const points = Array.from({ length: LINES_ACROSS * first + 50 }, (_, i) => [i, (i % 2) * 3]);
  list.replace([line('long', points)], 0);
  assert.equal(list.capacity, first * 2);
  assert.equal(list.segments, points.length - 1);
  assert.equal(list.data.length, list.capacity * LINES_ACROSS * SEG);
});

// The layer on a card that counts what it is asked: the rules of speed (plan 4.10) as counts.
const layer = new Function('matchMedia', `${['layout', 'between', 'gpu', 'animal-view', 'line-list', 'line-riders', 'lines'].map(plain).join('\n')}\nreturn { Lines, between, AnimalView };`)(() => ({ matches: false }));

/** A card that counts the textures made and written, and the programs it has. */
function card() {
  const c = { made: 0, writes: 0, warms: 0, drawn: [] };
  Object.assign(c, { texture: () => { c.made++; return { w: 1, h: 1 }; }, write: () => { c.writes++; }, drop: () => {}, ready: () => true, warm: () => { c.warms++; } });
  return c;
}
const frame = (gpu, ox, oy, s) => ({ gpu, ox, oy, s, d: 1, w: 400, h: 400, map: { w: 32, h: 32, cellM: 2000 }, layerView: false, waiting: [], depth: {} });

test('a pan and a zoom write no texture, make no texture and draw once; the layer asks for no more than its beats', () => {
  const { Lines, between, AnimalView } = layer, look = new AnimalView(), gpu = card();
  look.watch(true, 60, -100);
  const set = [line('way', [[1e4, 1e4], [1.2e4, 1.1e4], [1.4e4, 1e4]]), line('path', [[2e4, 2e4], [2.1e4, 2.1e4]], { kind: 1 })];
  const l = new Lines(look, () => set, () => {}, () => {});
  between.hold(1, 1000);
  l.prepare(frame(gpu, -300, -300, 100));
  assert.equal(gpu.made, 1);
  assert.equal(gpu.writes, 1);
  // The set's lines come in over a second and are settled after it: that is its second and last write.
  between.hold(1, 3000);
  l.prepare(frame(gpu, -300, -300, 100));
  assert.equal(gpu.writes, 2);
  const draws = [];
  const pass = { draw: (name, d) => draws.push([name, d.instances]), end() {} };
  for (let i = 0; i < 120; i++) {
    between.hold(1, 3000 + 70 * i);
    l.prepare(frame(gpu, -300 - 7 * i, -300 + 3 * i, 100 * Math.exp(0.02 * i)));
    l.draw(pass);
  }
  assert.equal(gpu.writes, 2, 'a pan and a zoom write nothing');
  assert.equal(gpu.made, 1);
  assert.equal(draws.length, 120, 'one draw a frame');
  assert.ok(draws.every(d => d[0] === 'lines' && d[1] === 3), 'one program, one instance a segment');
  assert.equal(l.moving(), 1000 / 15);
  assert.equal(l.slow(), 1000 / 8);
  // A new set writes once; the same set again writes nothing.
  l.set(set); l.prepare(frame(gpu, -300, -300, 100));
  assert.equal(gpu.writes, 2);
  l.set([set[0]]); l.prepare(frame(gpu, -300, -300, 100));
  assert.equal(gpu.writes, 3);
  // At real time (no look of lines) nothing is drawn and no beat is asked.
  look.watch(false, 60, 5000);
  between.hold(1, 5000 * 1000 + 2000);
  l.prepare(frame(gpu, -300, -300, 100));
  l.draw(pass);
  assert.equal(draws.length, 120);
  assert.equal(l.moving(), null);
});

const riders = new Function(`${['layout', 'line-riders'].map(plain).join('\n')}\nreturn { ridersOf, RIDER_LOOP_S, RIDER_SHOWS };`)();

test('a rider goes along its line and back, stays on it, shows only while its class shows, and the less used of two close ones is left out', () => {
  const herd = animal => ({ animal, members: 5 });
  const a = { ...line('a', [[0, 0], [100, 0]], { used: 0.9, seed: 0 }), herd: herd(1) }, b = { ...line('b', [[0, 1], [100, 1]], { used: 0.1, seed: 0 }), herd: herd(2) };
  const full = () => 1, none = () => 0;
  assert.equal(riders.ridersOf([a], 0, none, 10).length, 0);
  const at = t => riders.ridersOf([a], t, full, 10)[0];
  assert.equal(at(0).x, 0);
  assert.ok(Math.abs(at(riders.RIDER_LOOP_S / 2).x - 100) < 1e-9);
  assert.ok(Math.abs(at(riders.RIDER_LOOP_S / 4).x - 50) < 1e-9);
  assert.ok(Math.abs(at(riders.RIDER_LOOP_S).x) < 1e-9);
  // Two at the same place: the more used stays; far apart both stay.
  const two = riders.ridersOf([b, a], 10, full, 10);
  assert.equal(two.length, 1);
  assert.equal(two[0].animal, 1);
  assert.equal(riders.ridersOf([b, a], 10, full, 0.5).length, 2);
  assert.equal(riders.ridersOf([{ ...a, herd: null }], 10, full, 10).length, 0);
});
