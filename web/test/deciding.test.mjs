// How the blocks of the trees' tiles a plate reads are decided (web/src/deciding.ts) and what draws a tree (docs/laws.md, the plant cover). Run after `npx tsc -p .`: `node --test test/deciding.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plain } from './kit.mjs';
import { P } from './plate-kit.mjs';

const { decideSome, decidingOf } = new Function(`${plain('deciding')}\nreturn { decideSome, decidingOf };`)();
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

test('every cell of a decision is decided once, the marks pass before the reach pass, in jobs of the cells asked', () => {
  const landed = [], gpu = card(), d = decision([40, 8, 3], landed);
  let total = 0, jobs = 0;
  while (d.left > 0) {
    const was = gpu.drawn.length, done = decideSome(gpu, d, 5000);
    assert.ok(done > 0 && done <= 5000 + 1000 / 2, 'a job holds the cells asked, and one row more at most');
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

test('the ground job is decided first, each patch and frame into its own layers, a texel costing many cells', () => {
  const landed = [], gpu = card(), into = [['n0'], ['n1']];
  const ground = into.map((t, i) => ({ pass: 'ground', rect: [0, 8 * i, 32, 8], binds: {}, landed: () => landed.push('ground' + i), into: t, unit: 96 }));
  const marks = { pass: 'marks', rect: [0, 0, 1000, 4], binds: {}, landed: () => landed.push('marks') };
  const d = decidingOf([marks, ...ground], { words: ['w'], reach: 'r' });
  assert.equal(d.cells, 2 * 32 * 8 * 96 + 1000 * 4 * 0.5, 'a texel of the ground job counts for its unit, a marks texel for half a cell');
  while (d.left > 0) decideSome(gpu, d, 1e9);
  assert.deepEqual(gpu.drawn.map(r => r.targets), [['n0'], ['n1'], ['w']], 'each rectangle of the job is drawn into its own layers, before the marks');
  assert.deepEqual(landed, ['ground0', 'ground1', 'marks']);
});

test('a job asking for fewer cells than a row holds still decides one row', () => {
  const gpu = card(), d = decision([2]);
  assert.equal(decideSome(gpu, d, 1), 500);
  assert.deepEqual(gpu.drawn[0].rect, [0, 0, 1000, 1]);
});

/** A plate job as `platesJob` (web/src/map-jobs.ts) makes it: the marks' cells decided as the pixels they cost (`cellPx`), at least a row of cells, then the rows drawn with what is left. */
function job(b, d, rows) {
  let left = b.units('plate', true), used = 0, drawn = 0;
  const cells = decideSome(card(), d, left / b.cellPx());
  left -= cells * b.cellPx(); used += cells * b.cellPx();
  if (d.left <= 0) { const n = Math.min(rows, Math.floor(left / P.PLATE_SIDE)); drawn = n * P.PLATE_SIDE; used += drawn; }
  return { cells, drawn, used, limit: b.units('plate', true) };
}

test('a plate job holds the plate\'s decision, then its rows, within the one budget', () => {
  const b = new P.JobBudget(), d = decision([6]);
  const j = job(b, d, P.PLATE_SIDE);
  assert.equal(b.cellPx(), 5);
  assert.equal(j.cells, 6000);
  assert.ok(j.drawn > 0, 'the rows follow the decision in the same job');
  assert.ok(j.used <= j.limit, 'the cells count as the pixels they cost');
  assert.equal(d.left, 0);
});

test('a decision too large for one job spans jobs, each holding no more than its budget and one row of cells over', () => {
  const b = new P.JobBudget(), d = decision([40]), more = b.cellPx() * 500;
  let jobs = 0;
  while (d.left > 0) {
    const j = job(b, d, P.PLATE_SIDE);
    assert.ok(j.used <= j.limit + more, 'a job overruns its units by one row of cells at most');
    if (d.left > 0) assert.equal(j.drawn, 0, 'no row is drawn before the decision is whole');
    jobs++;
  }
  assert.ok(jobs > 1);
});

test('a tree is its mark from CROWN_FIRST_PX pixels across, the mean of the same cover under that, and nothing else draws one', () => {
  const draw = text('lib/draw.wgsl'), field = text('lib/cover_field.wgsl'), layout = text('lib/layout.wgsl');
  assert.match(layout, /const CROWN_FIRST_PX = 2\.0;/);
  assert.match(draw, /const CROWN_PX = vec2f\(CROWN_FIRST_PX, /);
  assert.doesNotMatch(readFileSync(new URL('../src/textures.ts', import.meta.url), 'utf8'), /CROWN_LEAST_PX/);
  // The field's crowns are the mean: no speck, no dome and no shadow of its own at a place of its own.
  assert.doesNotMatch(field, /\bspecks\(|\bdomes\(|DOME_SHADOW|STANDS_DOME_STREAM/);
});
