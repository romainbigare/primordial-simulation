// The cell and focus textures used by the plate compositor (web/src/plate-compose.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const plain = name => readFileSync(new URL(`../dist/.js/${name}.js`, import.meta.url), 'utf8').replace(/^import .*$/gm, '').replace(/^export \{\};$/gm, '').replace(/^export /gm, '');
const { BIND, PLATE_CELLS_ACROSS, PlateCompose } = new Function('openSea', 'squaresOf', 'half', 'notMade', `${['layout', 'gpu-noise', 'plate-compose'].map(plain).join('\n')}\nreturn { BIND, PLATE_CELLS_ACROSS, PlateCompose };`)(() => [0, 0, 0], () => 1, x => x, () => []);

function setup() {
  const made = [], writes = [], dropped = [], draws = [];
  const gpu = {
    texture(label, w, h, format) { const t = { label, w, h, format }; made.push(t); return t; },
    write(texture, data) { writes.push({ texture, data: data.slice() }); },
    drop(texture) { dropped.push(texture); },
    pass(target, clear) { return { draw(name, d, blend) { if (name === 'plates' || name === 'plate_trees') draws.push({ name, target, clear, blend, cells: d.binds[BIND.plateCells], field: d.binds[BIND.plateField] }); }, end() {} }; },
  };
  const compose = new PlateCompose({ meta: {}, map: { cell_m: 1, w: 1, h: 1 } });
  const sc = { cam: { s: 1, oy: 0 }, w: 8, h: 8, dpr: 1, copies: [0] };
  const field = { lattice: { cols: 2, rows: 2, n: 0, levels: new Float32Array(4), stamp: 1 } };
  const view = slot => {
    const at = { depth: 0, x: 0, y: 0 }, link = { slot, k: 0, at };
    return { field, cells: [{ at, copy: 0, lx: 0, ly: 0, top: 0, zoom: 0, chain: Array(6).fill(link) }] };
  };
  const screen = (v, alpha, into = null, current = null) => compose.screen(gpu, {}, current, {}, {}, v, sc, alpha, into, {});
  return { gpu, compose, sc, field, view, screen, made, writes, dropped, draws };
}

test('fade versions keep independent uploads while readbacks, trees and changes use their own data', () => {
  const t = setup(), kept = t.view(1), incoming = t.view(2);
  const count = label => t.writes.filter(w => w.texture.label === label).length;
  t.screen(kept, 1);
  t.screen(incoming, 0.2);
  const [base, next] = t.draws;
  assert.notEqual(base.cells, next.cells);
  assert.equal(base.blend, false);
  assert.equal(next.blend, true);
  assert.deepEqual(base.clear, [0, 0, 0, 1]);
  assert.equal(next.clear, undefined);
  assert.equal(base.field, next.field);
  assert.deepEqual(t.writes.filter(w => w.texture === base.cells || w.texture === next.cells).map(w => w.data[12]), [1, 2]);
  for (const alpha of [0.4, 0.7, 0.9]) { t.screen(kept, 1); t.screen(incoming, alpha); }
  assert.equal(count('plate cells'), 1);
  assert.equal(count('incoming plate cells'), 1);
  assert.equal(count('plate field'), 1);
  const picture = { label: 'picture' };
  t.screen(kept, 1, picture);
  t.compose.trees(t.gpu, {}, incoming, t.sc);
  assert.equal(count('plate cells'), 1);
  assert.equal(count('incoming plate cells'), 1);
  assert.equal(count('plate tree cells'), 1);
  assert.equal(count('plate field'), 1);
  assert.equal(t.draws.at(-2).target, picture);
  assert.notEqual(t.draws.at(-1).cells, next.cells);
  t.sc.copies[0] = 1;
  t.screen(kept, 1);
  t.screen(incoming, 0.5);
  assert.equal(count('plate cells'), 2);
  assert.equal(count('incoming plate cells'), 2);
  t.field.lattice.stamp++;
  t.screen(kept, 1);
  assert.equal(count('plate field'), 2);
  const current = { time: 0, step: 1, a: {}, b: {}, layer: slot => slot + 10 };
  t.screen(incoming, 0.5, null, current);
  assert.equal(count('incoming plate cells'), 3);
  assert.deepEqual([...t.writes.filter(w => w.texture === next.cells).at(-1).data.slice(24, 30)], Array(6).fill(12));
  t.screen(incoming, 0.6, null, current);
  assert.equal(count('incoming plate cells'), 3);
});

test('incoming texture is lazy, grows with the cell count, and is released with the compositor', () => {
  const t = setup(), kept = t.view(1), incoming = t.view(2);
  t.screen(kept, 1);
  assert.equal(t.made.filter(x => x.label === 'incoming plate cells').length, 0);
  t.screen(incoming, 0.5);
  const first = t.made.find(x => x.label === 'incoming plate cells');
  assert.equal(first.h, 1);
  incoming.cells = Array(PLATE_CELLS_ACROSS + 1).fill(incoming.cells[0]);
  t.screen(incoming, 0.5);
  const textures = t.made.filter(x => x.label === 'incoming plate cells');
  assert.equal(textures.length, 2);
  assert.equal(textures[1].h, 2);
  assert.deepEqual(t.dropped, [first]);
  t.screen(t.view(3), 0.5);
  assert.equal(t.made.filter(x => x.label === 'incoming plate cells').length, 2);
  t.compose.drop(t.gpu);
  assert.equal(t.dropped.filter(x => x === first).length, 1);
  assert.equal(t.dropped.filter(x => x === textures[1]).length, 1);
  assert.equal(t.dropped.length, t.made.length);
  t.compose.drop(t.gpu);
  assert.equal(t.dropped.length, t.made.length);
  t.screen(incoming, 0.5);
  assert.equal(t.made.filter(x => x.label === 'incoming plate cells').length, 3);
});
