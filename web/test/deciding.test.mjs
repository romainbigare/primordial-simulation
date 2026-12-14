// How a plate's marks are decided (web/src/deciding.ts) and what draws a tree (docs/laws.md, the plant cover). Run after `npx tsc -p .`: `node --test test/deciding.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plain } from './kit.mjs';

const { decideSome } = new Function(`${plain('deciding')}\nreturn { decideSome };`)();
const text = path => readFileSync(new URL(`../shaders/${path}`, import.meta.url), 'utf8');
/** A card that notes each rectangle drawn: the pass's name, its rectangle, and the job it was drawn in (a pass ends a job's draws of one phase). */
function card() {
  const drawn = [];
  return { drawn, pass: targets => ({ draw: (name, d) => drawn.push({ name, rect: d.rect, targets }), end: () => {} }) };
}
/** A decision of lattices whose rows are 1000 cells across: the rectangles of each pass, as `CoverMarks.decide` lays them. */
function decision(rows) {
  const words = ['w'], reach = 'r', rects = pass => rows.map((h, i) => ({ pass, rect: [0, rows.slice(0, i).reduce((a, b) => a + b, 0), 1000, h] }));
  const todo = [...rects('marks'), ...rects('reach')], cells = rows.reduce((a, b) => a + b, 0) * 1000;
  return { cells, left: cells, todo, binds: { marks: {}, reach: {} }, into: { words, reach, kept: null }, kept: { key: 'k' } };
}

test('every cell of a decision is decided once, the marks pass before the reach pass, in jobs of the cells asked', () => {
  const gpu = card(), d = decision([40, 8, 3]);
  let total = 0, jobs = 0;
  while (d.left > 0) {
    const was = gpu.drawn.length, done = decideSome(gpu, d, 5000);
    assert.ok(done > 0 && done <= 5000 + 1000 / 2, 'a job holds the cells asked, and one row more at most');
    total += done; jobs++;
    assert.ok(gpu.drawn.length > was);
    assert.equal(d.into.kept === d.kept, d.left === 0, 'the decision is kept once its last cell is decided');
  }
  assert.equal(total, d.cells);
  assert.ok(jobs > 3);
  const rows = name => gpu.drawn.filter(r => r.name === name).reduce((a, r) => a + r.rect[3], 0);
  assert.equal(rows('marks'), 51);
  assert.equal(rows('reach'), 51);
  assert.ok(gpu.drawn.findIndex(r => r.name === 'reach') > gpu.drawn.map(r => r.name).lastIndexOf('marks'), 'the reach pass reads words all decided');
  assert.equal(decideSome(gpu, d, 5000), 0, 'nothing is left to draw');
});

test('a job asking for fewer cells than a row holds still decides one row', () => {
  const gpu = card(), d = decision([2]);
  assert.equal(decideSome(gpu, d, 1), 500);
  assert.deepEqual(gpu.drawn[0].rect, [0, 0, 1000, 1]);
});

test('a tree is its mark from CROWN_FIRST_PX pixels across, the mean of the same cover under that, and nothing else draws one', () => {
  const draw = text('lib/draw.wgsl'), field = text('lib/cover_field.wgsl'), layout = text('lib/layout.wgsl');
  assert.match(layout, /const CROWN_FIRST_PX = 2\.0;/);
  assert.match(draw, /const CROWN_PX = vec2f\(CROWN_FIRST_PX, /);
  assert.doesNotMatch(readFileSync(new URL('../src/textures.ts', import.meta.url), 'utf8'), /CROWN_LEAST_PX/);
  // The field's crowns are the mean: no speck, no dome and no shadow of its own at a place of its own.
  assert.doesNotMatch(field, /\bspecks\(|\bdomes\(|DOME_SHADOW|STANDS_DOME_STREAM/);
});
