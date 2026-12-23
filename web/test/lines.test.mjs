// The list of lines the lines' layer draws (web/src/line-list.ts). Run after `npx tsc -p .`: `node --test test/lines.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const kit = new Function(`${['layout', 'live-time', 'live-rows', 'row-sync', 'line-list'].map(plain).join('\n')}\nreturn { LineList, rowStore, RowSync, LINE_TEXELS, LINE_FADE_S, REAL_WRAP_S, LINE_TREK, LINE_PATH };`)();
const { LineList, LINE_TEXELS, LINE_FADE_S, REAL_WRAP_S, LINE_TREK, LINE_PATH } = kit;
const line = (key, points, extra = {}) => ({ key, points, seed: 0.25, startS: 77, used: 0.5, kind: LINE_PATH, ...extra });
/** A list on a store of a fake card that counts the bytes sent: `table.flush()` sends what changed, `table.rows()` the rows in use. */
function tableOf() {
  const gpu = { texture: (label, w, h) => ({ label, w, h }), write() {}, writeBox() {} }, store = kit.rowStore(gpu, LINE_TEXELS, 200), sync = new kit.RowSync(store);
  return { store, sync, flush: () => store.flush(gpu, 1e9), rows: () => Array.from({ length: sync.top }, (_, i) => Array.from(store.row(i))) };
}
const ROW_BYTES = 16 * LINE_TEXELS;

test('a line is cut into segments that know their neighbours, their distance along the line and its length', () => {
  const list = new LineList(), t = tableOf();
  list.origin = [101.5, 102];
  list.replace([line('a', [[100, 100], [103, 100], [103, 104]])], 10);
  list.sync(t.sync);
  const [a, b] = t.rows();
  assert.equal(t.sync.top, 2);
  // First: from (100,100) to (103,100); no point before it (its own start), the point after is the next end; places are from the origin.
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
  assert.equal(a[15], LINE_PATH + 1, 'the class plus one: a row of zeros is no line');
});

test('a trek\'s segments carry the time its walk began where a path\'s carry its seed', () => {
  const list = new LineList(), t = tableOf();
  list.replace([line('t', [[0, 0], [10, 0]], { kind: LINE_TREK })], 80);
  list.sync(t.sync);
  assert.equal(t.rows()[0][11], 77);
  assert.equal(t.rows()[0][15], LINE_TREK + 1);
});

test('a set that holds the same lines changes nothing; a changed line goes and a new one comes, fading over LINE_FADE_S, and only their rows are sent', () => {
  const list = new LineList(), t = tableOf(), keep = line('keep', [[0, 0], [10, 0]]);
  list.replace([keep, line('old', [[0, 5], [10, 5]])], 0);
  list.sync(t.sync);
  assert.equal(t.flush(), 2 * ROW_BYTES);
  list.replace([keep, line('old', [[0, 5], [10, 5]])], 1);
  assert.equal(list.due, false, 'the same lines: no change');
  list.replace([keep, line('new', [[0, 9], [10, 9]])], 5);
  assert.equal(list.due, true);
  list.sync(t.sync);
  assert.equal(t.flush(), 2 * ROW_BYTES, 'the line that goes and the line that comes: the kept line\'s row is not sent');
  const born = t.rows().map(r => r.slice(13, 15));
  assert.equal(born.length, 3, 'the line that goes is kept to fade out');
  assert.ok(born.some(b => b[0] === 0 && b[1] === -1), 'the line that stays keeps its birth');
  assert.ok(born.some(b => b[0] === 0 && b[1] === 5), 'the old line goes at the time of the set');
  assert.ok(born.some(b => b[0] === 5 && b[1] === -1), 'the new line is born then');
  // Not settled before its fade is over, and then the old line is dropped and the others stand whole.
  list.settle(5 + LINE_FADE_S / 2);
  assert.equal(list.due, false);
  list.settle(5 + LINE_FADE_S + 0.5);
  assert.equal(list.due, true);
  list.sync(t.sync);
  const left = t.rows().filter(r => r[15] !== 0);
  assert.equal(left.length, 2);
  for (const r of left) assert.deepEqual(r.slice(13, 15), [-1, -1]);
});

test('the clock\'s wrap does not bring a settled line in again, and the rows hold times wrapped', () => {
  const list = new LineList(), t = tableOf();
  list.replace([line('a', [[0, 0], [1, 0]])], REAL_WRAP_S + 3.5);
  list.sync(t.sync);
  assert.equal(t.rows()[0][13], 3.5);
  list.settle(REAL_WRAP_S + 5);
  list.sync(t.sync);
  assert.deepEqual(t.rows()[0].slice(13, 15), [-1, -1]);
});

test('a new origin changes every row; a line of segments takes its rows in order and a table that is full leaves the rest out', () => {
  const list = new LineList(), t = tableOf();
  list.replace([line('a', [[0, 0], [10, 0]])], 0);
  list.sync(t.sync);
  t.flush();
  list.origin = [5, 5];
  assert.equal(list.due, true);
  list.sync(t.sync);
  assert.equal(t.flush(), ROW_BYTES);
  const points = Array.from({ length: 300 }, (_, i) => [i, (i % 2) * 3]);
  list.replace([line('long', points)], 1);
  list.sync(t.sync);
  assert.equal(t.sync.top, 200, 'the store holds 200 rows');
});

// The layer on a card that counts what it is asked: the rules of speed (plan 4.10) as counts.
const layer = new Function('matchMedia', 'document', `${['cost', 'layout', 'scene-clock', 'between', 'gpu', 'live-time', 'live-rows', 'row-sync', 'view-rest', 'live-lod', 'live-view', 'animal-view', 'line-list', 'lines'].map(plain).join('\n')}\nreturn { Lines, between, AnimalView };`)(() => ({ matches: false }), { hidden: false, addEventListener: () => {} });

/** A card that counts the textures made and the bytes written into them. */
function card() {
  const c = { made: 0, bytes: 0, warms: 0 };
  Object.assign(c, { texture: () => { c.made++; return { w: 1, h: 1 }; }, write: () => {}, writeBox: (_t, _d, [, , w, h]) => { c.bytes += 16 * w * h; }, drop: () => {}, ready: () => true, warm: () => { c.warms++; } });
  return c;
}
const frame = (gpu, ox, oy, s) => ({ gpu, ox, oy, s, d: 1, w: 400, h: 400, map: { w: 32, h: 32, cellM: 2000 }, layerView: false, moment: layer.between.now(), waiting: [], binds: {} });

test('a pan and a zoom send no bytes and make no texture and draw once; only the rows of lines that change are sent', () => {
  const { Lines, between, AnimalView } = layer, look = new AnimalView(), gpu = card();
  look.watch(true, 60, -100);
  const set = [line('trek', [[1e4, 1e4], [1.2e4, 1.1e4], [1.4e4, 1e4]], { kind: LINE_TREK }), line('path', [[2e4, 2e4], [2.1e4, 2.1e4]])];
  const l = new Lines(look, () => {}), row = 16 * LINE_TEXELS;
  l.put('test', set);
  between.hold(1, 1000);
  l.frame(frame(gpu, -300, -300, 100));
  assert.equal(gpu.made, 1);
  assert.equal(gpu.bytes, 3 * row, 'a row for each segment');
  // The set's lines come in over a second and are settled after it: their rows are sent once more.
  between.hold(1, 3000);
  l.frame(frame(gpu, -300, -300, 100));
  assert.equal(gpu.bytes, 6 * row);
  const sent = gpu.bytes, draws = [];
  const pass = { draw: (name, d) => draws.push([name, d.instances]), end() {} };
  // (A pan and a zoom inside the margin about the view the list was laid for: the view moves by a fifth of itself and zooms in by a fifth.)
  for (let i = 0; i < 120; i++) {
    between.hold(1, 3000 + 70 * i);
    l.frame(frame(gpu, -300 - (80 * i) / 120, -300 + (40 * i) / 120, 100 * Math.exp((0.2 * i) / 120)));
    l.above(pass);
  }
  assert.equal(gpu.bytes, sent, 'a pan and a zoom inside the margin send nothing');
  assert.equal(gpu.made, 1);
  assert.equal(draws.length, 120, 'one draw a frame');
  assert.ok(draws.every(d => d[0] === 'lines' && d[1] === 3), 'one program, one instance a segment');
  assert.equal(l.frame(frame(gpu, -300, -300, 100)).moves, true, 'lines that show move');
  // The same set again sends nothing; a set without the path sends the rows of the path alone.
  l.put('test', set); l.frame(frame(gpu, -300, -300, 100));
  assert.equal(gpu.bytes, sent);
  l.put('test', [set[0]]); l.frame(frame(gpu, -300, -300, 100));
  assert.equal(gpu.bytes, sent + row, 'the path goes: its row is sent');
  // A view that has left the margin finds the lines of the place it is at, and the lines out of its margin are not on the list.
  const before = gpu.bytes;
  l.frame(frame(gpu, -1500, -300, 100));
  assert.equal(l.shown.length, 0, 'no line within the margin of the new view');
  assert.ok(gpu.bytes > before);
  l.frame(frame(gpu, -300, -300, 100));
  assert.equal(l.shown.length, 1);
  // At real time (no look of lines) nothing is drawn and no beat is asked.
  look.watch(false, 60, 5000);
  between.hold(1, 5000 * 1000 + 2000);
  l.frame(frame(gpu, -300, -300, 100));
  l.above(pass);
  assert.equal(draws.length, 120);
  assert.equal(l.frame(frame(gpu, -300, -300, 100)).moves, false);
});
