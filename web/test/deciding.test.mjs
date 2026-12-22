// How the blocks of the trees' tiles a plate reads are decided (web/src/deciding.ts) and what draws a tree (docs/laws.md, the plant cover). Run after `npx tsc -p .`: `node --test test/deciding.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plain } from './kit.mjs';
import { P } from './plate-kit.mjs';

const { decideSome, decidingOf, DECIDED_CELL_PX } = new Function(`${plain('deciding')}\nreturn { decideSome, decidingOf, DECIDED_CELL_PX };`)();
const text = path => readFileSync(new URL(`../shaders/${path}`, import.meta.url), 'utf8');
/** A card that notes each rectangle drawn: the pass's name, its rectangle, and the job it was drawn in (a pass ends a job's draws of one phase). */
function card() {
  const drawn = [];
  return { drawn, pass: targets => ({ draw: (name, d) => drawn.push({ name, rect: d.rect, targets }), end: () => {} }) };
}
/** A decision of rectangles 1000 texels across, the heights `rows`, as `decidingOf` orders them (the marks of all, then the reach words); `landed` counts the rectangles drawn whole. */
function decision(rows, landed = []) {
  const at = h => rows.slice(0, rows.indexOf(h)).reduce((a, b) => a + b, 0), rects = pass => rows.map((h, i) => ({ pass, rect: [0, rows.slice(0, i).reduce((a, b) => a + b, 0), 1000, h], binds: {}, landed: () => landed.push(pass + i) }));
  const todo = [...rects('reach'), ...rects('marks')], cells = rows.reduce((a, b) => a + b, 0) * 1000;
  void at;
  return decidingOf(todo, { words: ['w'], reach: 'r' });
}

test('every cell of a decision is decided once, the marks pass before the reach pass, in batches of the cells asked', () => {
  const landed = [], gpu = card(), d = decision([40, 8, 3], landed);
  let total = 0, jobs = 0;
  while (d.left > 0) {
    const was = gpu.drawn.length, done = decideSome(gpu, d, 5000);
    assert.ok(done > 0 && done <= 5000 + 1000 / 2, 'a batch holds the cells asked, and one row more at most');
    total += done; jobs++;
    assert.ok(gpu.drawn.length > was);
    assert.equal(landed.length === 6, d.left === 0, 'every rectangle has landed once the last cell is decided');
  }
  assert.equal(total, d.cells);
  assert.ok(jobs > 3);
  const rows = name => gpu.drawn.filter(r => r.name === name).reduce((a, r) => a + r.rect[3], 0);
  assert.equal(rows('marks'), 51);
  assert.equal(rows('reach'), 51);
  assert.ok(gpu.drawn.findIndex(r => r.name === 'reach') > gpu.drawn.map(r => r.name).lastIndexOf('marks'), 'the reach pass reads words all decided');
  assert.equal(decideSome(gpu, d, 5000), 0, 'nothing is left to draw');
  assert.deepEqual(landed.map(n => n.slice(0, 5)), ['marks', 'marks', 'marks', 'reach', 'reach', 'reach'], 'each rectangle lands once, the marks before the reach words');
});

test('a batch asking for fewer cells than a row holds still decides one row', () => {
  const gpu = card(), d = decision([2]);
  assert.equal(decideSome(gpu, d, 1), 500);
  assert.deepEqual(gpu.drawn[0].rect, [0, 0, 1000, 1]);
});

/** A batch's plate as `drawPlates` (web/src/map-jobs.ts) makes it in a room of `room` pixels: the marks' cells decided as the pixels they draw (`DECIDED_CELL_PX`), at least a row of cells, then the rows with what is left. */
function batch(room, d) {
  let used = decideSome(card(), d, room / DECIDED_CELL_PX) * DECIDED_CELL_PX, drawn = 0;
  if (d.left <= 0) { drawn = Math.min(P.PLATE_SIDE, Math.floor((room - used) / P.PLATE_SIDE)) * P.PLATE_SIDE; used += drawn; }
  return { drawn, used };
}

test('a batch holds the plate\'s decision, then its rows, within the one room', () => {
  const d = decision([6]), room = P.PLATE_SIDE ** 2, j = batch(room, d);
  assert.equal(DECIDED_CELL_PX, 2, 'a cell is a texel of the marks pass and one of the reach pass');
  assert.equal(d.cells, 6000);
  assert.equal(d.left, 0);
  assert.ok(j.drawn > 0, 'the rows follow the decision in the same batch');
  assert.ok(j.used <= room, 'the cells count as the pixels they draw');
});

test('a decision too large for one batch spans batches, each holding no more than its room and one row of cells over', () => {
  const d = decision([40]), room = 20000, more = DECIDED_CELL_PX * 500;
  let batches = 0;
  while (d.left > 0) {
    const j = batch(room, d);
    assert.ok(j.used <= room + more, 'a batch overruns its room by one row of cells at most');
    if (d.left > 0) assert.equal(j.drawn, 0, 'no row is drawn before the decision is whole');
    batches++;
  }
  assert.ok(batches > 1);
});

test('a tree is its mark from CROWN_FIRST_PX pixels across, the mean of the same cover under that, and nothing else draws one', () => {
  const draw = text('lib/draw.wgsl'), field = text('lib/cover_field.wgsl'), layout = text('lib/layout.wgsl');
  assert.match(layout, /const CROWN_FIRST_PX = 2\.0;/);
  assert.match(draw, /const CROWN_PX = vec2f\(CROWN_FIRST_PX, /);
  assert.doesNotMatch(readFileSync(new URL('../src/textures.ts', import.meta.url), 'utf8'), /CROWN_LEAST_PX/);
  // The field's crowns are the mean: no speck, no dome and no shadow of its own at a place of its own.
  assert.doesNotMatch(field, /\bspecks\(|\bdomes\(|DOME_SHADOW|STANDS_DOME_STREAM/);
});
