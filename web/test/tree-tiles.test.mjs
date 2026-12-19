// The trees' tiles (web/src/tree-tiles.ts): what a plate reads of a tile, and the blocks decided for it. Run after `npx tsc -p .`: `node --test test/tree-tiles.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const T = new Function(`${['layout', 'earth', 'kind_row', 'lattices', 'ground-types', 'plate-grid', 'plate-store', 'tree-tiles'].map(plain).join('\n')}\nreturn { tileGround, texelM, detailWidth, PLATE_SIDE, CROWN_FIRST_PX, TILE_CELLS, BLOCK_CELLS, TILE_BLOCKS, TREE_SLOTS, TreeTiles, blocksRead, cellsOver, tilesOf, LATTICES, REACH, FELL_REACH, ROWS_MOST };`)();
const L = 2, side = T.BLOCK_CELLS * T.TILE_BLOCKS;

test('a cell is in the tile its whole number says, and a draw reads the tiles of its cells and no others', () => {
  assert.equal(T.TILE_CELLS, side);
  const cells = [100000, 100000];
  assert.deepEqual(T.tilesOf(L, [0, side - 1], [0, side - 1], cells).map(t => [t.depth, t.x, t.y]), [[L, 0, 0]]);
  assert.deepEqual(T.tilesOf(L, [side - 2, side + 1], [5, 6], cells).map(t => [t.x, t.y]), [[0, 0], [1, 0]], 'a draw across the edge reads both');
  assert.deepEqual(T.tilesOf(L, [-50, -1], [0, 5], cells), [], 'no tile west of the map');
  assert.deepEqual(T.tilesOf(L, [0, 10 * side], [0, 5], [side, side]).map(t => t.x), [0], 'none past the map\'s last cell');
  const [a, b] = T.cellsOver(L, 100, 110, 2);
  assert.deepEqual([a, b], [Math.floor(100 / T.LATTICES[L]) - 2, Math.floor(110 / T.LATTICES[L]) + 2]);
});

test('a block holds the marks about it a pixel reads: the farthest a pixel looks past a cell, and the cells its size touches, are within a block', () => {
  assert.ok(T.BLOCK_CELLS >= T.FELL_REACH + T.ROWS_MOST + 2);
  const t = { depth: L, x: 3, y: 2 }, first = [3 * side, 2 * side];
  const one = T.blocksRead(t, [first[0] + 45, first[0] + 47], [first[1] + 3, first[1] + 4]);
  assert.deepEqual(one.reach, [1 + 2, 1, 1 + 2, 1], 'the block the cells lie in (the block about the tile before the first)');
  assert.deepEqual(one.marks, [2, 0, 4, 2], 'its reach words wait for the marks of the blocks about it');
  const wide = T.blocksRead(t, [first[0] - 5, first[0] + 3], [first[1], first[1] + side + 7]);
  assert.deepEqual(wide.reach, [1, 1, 1, T.TILE_BLOCKS], 'a draw is read inside its tile');
  assert.equal(T.blocksRead(t, [0, 5], [0, 5]), null, 'a draw far from the tile reads none of it');
});

test('only the blocks not decided are drawn, a row of them a rectangle, and a block is decided once', () => {
  const tiles = new T.TreeTiles(), never = () => false, far = () => 1, t = { depth: L, x: 0, y: 0 };
  const slot = tiles.slot(t, 1, never, far, false);
  assert.notEqual(slot, null);
  assert.equal(tiles.slot(t, 1, never, far, false), slot, 'a tile kept for the version is the same slot');
  const [ox, oy] = tiles.origin(slot), want = [1, 1, 3, 2];
  const rects = tiles.missing(slot, 'marks', want);
  assert.deepEqual(rects.map(r => r.rect), [[ox + T.BLOCK_CELLS, oy + T.BLOCK_CELLS, 3 * T.BLOCK_CELLS, T.BLOCK_CELLS], [ox + T.BLOCK_CELLS, oy + 2 * T.BLOCK_CELLS, 3 * T.BLOCK_CELLS, T.BLOCK_CELLS]]);
  rects[0].landed();
  assert.equal(tiles.missing(slot, 'marks', want).length, 1, 'the row decided is not drawn again');
  assert.equal(tiles.missing(slot, 'reach', want).length, 2, 'the reach words are of their own');
  assert.notEqual(tiles.slot(t, 2, () => true, far, false), slot, 'a tile behind the version is made anew, no block of it decided');
  const again = tiles.slot(t, 2, never, far, false);
  assert.equal(tiles.missing(again, 'marks', want).length, 2);
});

test('a plate resolving the widest crowns fits the four tree tile slots at every offset', () => {
  for (const [l, a] of T.LATTICES.entries()) {
    const mpp = T.detailWidth(l, Infinity) / T.CROWN_FIRST_PX;
    for (let i = 0; i < side; i++) {
      const from = (side + i + 0.5) * a;
      const span = T.cellsOver(l, from, from + T.PLATE_SIDE * mpp, Math.ceil(mpp / a));
      assert.ok(T.tilesOf(l, span, span, [side * 5, side * 5]).length <= 4);
    }
  }
});

test('tree roots sample the same banks on phones and desktops at the scale of their lattice', () => {
  const grid = { meta: { size: 256, depths: [3, 16] }, map: { square_depth: 5, cell_m: 2000, w: 32, h: 32 } };
  for (const [depth, width] of T.LATTICES.entries()) {
    const tile = { depth, x: 10, y: 10 };
    const desktop = T.tileGround({ ...grid, groundStep: 0 }, tile);
    const phone = T.tileGround({ ...grid, groundStep: 2 }, tile);
    assert.deepEqual(phone, desktop);
    assert.ok(phone.tiles.length > 0 && phone.tiles.length <= 9);
    const finest = T.texelM(grid, grid.meta.depths[1]);
    assert.ok(T.texelM(grid, phone.tiles[0].depth) <= Math.max(width, finest));
  }
});
