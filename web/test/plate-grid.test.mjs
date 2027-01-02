// The plates' grid: addresses, the ground a plate reads, and the depths a scale shows (web/src/plate-grid.ts). Run after
// `npx tsc -p .`: `node --test test/plate-grid.test.mjs`.
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { P, worldOf } from './plate-kit.mjs';

const g = worldOf(32), [d0] = g.meta.depths;

test('tile keys stay distinct and safe across rows and depths at the closest zoom', () => {
  const large = worldOf(128), [nx, ny] = P.across(large.meta, large.map, large.top);
  assert.ok(nx > 4096 && ny > 4096);
  const tiles = [
    [large.top, 4096, 0], [large.top, 0, 1],
    [large.top, nx - 1, ny - 1], [large.top, nx - 2, ny - 1],
    [large.top, nx - 1, ny - 2], [large.top - 1, nx / 2 - 1, ny / 2 - 1],
  ];
  const keys = tiles.map(([depth, x, y]) => P.keyOf(depth, x, y));
  assert.ok(keys.every(Number.isSafeInteger));
  assert.equal(new Set(keys).size, tiles.length);
});

test('a plate covers the squares of the ground tile with its key, and its parent holds it', () => {
  assert.deepEqual(P.squaresOfPlate(g, { depth: d0, x: 0, y: 0 }), [0, 0, 32, 32]);
  assert.deepEqual(P.squaresOfPlate(g, { depth: d0 + 2, x: 3, y: 1 }), [24, 8, 32, 16]);
  const p = { depth: d0 + 5, x: 21, y: 6 }, up = P.parentOf(p), [a, b, c, d] = P.squaresOfPlate(g, p), [e, f, h, i] = P.squaresOfPlate(g, up);
  assert.deepEqual(up, { depth: d0 + 4, x: 10, y: 3 });
  assert.ok(e <= a && f <= b && h >= c && i >= d);
  assert.equal(P.texelM(g, d0 + 1), P.texelM(g, d0) / 2);
});

test('the finest plate has a texel no larger than a drawn pixel at the closest zoom', () => {
  assert.ok(P.texelM(g, g.top) * 80 * 2 <= 1 + 1e-9 && P.texelM(g, g.top - 1) * 80 * 2 > 1);
});

test('the ground a plate reads is under its squares, grown by the reach, inside the map, at its own depth less the step', () => {
  const plate = { depth: d0 + 4, x: 3, y: 3 }, own = P.groundUnder(g, plate, 0);
  assert.deepEqual(own, [{ depth: d0 + 4, x: 3, y: 3 }]);
  const grown = P.groundUnder(g, plate, 1000 * 2000);
  assert.ok(grown.length > own.length && grown.every(t => t.depth === d0 + 4 && t.x >= 0 && t.y >= 0 && t.x < 16 && t.y < 16));
  assert.equal(P.groundUnder(worldOf(32, 1), plate, 0)[0].depth, d0 + 3);
  assert.equal(P.groundUnder(worldOf(32, 1), { depth: d0, x: 0, y: 0 }, 0)[0].depth, d0);
  assert.equal(P.groundUnder(g, { depth: g.meta.depths[1] + 3, x: 0, y: 0 }, 0)[0].depth, g.meta.depths[1]);
});

test('anchored groups extend close plate ground reads and edit dependencies only', () => {
  const shader = name => readFileSync(new URL(`../shaders/lib/${name}.wgsl`, import.meta.url), 'utf8');
  const number = (text, name) => Number(text.match(new RegExp(`const ${name} = ([0-9.]+)`))[1]);
  const groups = shader('landscape_groups'), draw = shader('draw');
  assert.equal(P.GROUP_GROUND_REACH_M, number(groups, 'FAN_REACH_M'));
  assert.equal(P.GROUP_GROUND_UNTIL_M, number(groups, 'FAN_STONE_M') / Number(draw.match(/const SPECK_PX = vec2f\(([0-9.]+)/)[1]));
  const closeDepth = Array.from({ length: 30 }, (_, i) => d0 + i).find(d => P.texelM(g, d) < P.GROUP_GROUND_UNTIL_M);
  const close = { depth: closeDepth, x: 10, y: 10 }, far = { depth: closeDepth - 1, x: 10, y: 10 };
  const rect = P.plateRect(g, close), reads = P.groundRect(g, close), probeX = rect[2] + 0.5 * P.GROUP_GROUND_REACH_M / g.map.cell_m;
  const y = (rect[1] + rect[3]) / 2, edit = [probeX, y, probeX + 1e-6, y + 1e-6];
  assert.ok(P.overlaps(reads, edit) && !P.overlaps(rect, edit)); // the edit reaches the close plate
  const tiles = P.groundTiles(g, close.depth, reads, 0), tileSide = P.squaresOf(g.meta, g.map, tiles[0].depth);
  assert.ok(tiles.some(t => t.x === Math.floor(probeX / tileSide) && t.y === Math.floor((rect[1] + rect[3]) / (2 * tileSide))));
  assert.deepEqual(P.groundRect(g, far), P.plateRect(g, far));
  const farRect = P.plateRect(g, far), farEdit = [farRect[2] + 1e-6, farRect[1], farRect[2] + 2e-6, farRect[3]];
  assert.ok(!P.overlaps(P.groundRect(g, far), farEdit));
});

const SCALES = Array.from({ length: 4000 }, (_, i) => 1e-2 * 2 ** (i / 100));

test('changing maximum tilt updates the ground margin on the same screen', () => {
  const meta = { size: 256, gutter: 2, depths: [5, 13] }, map = { w: 32, h: 32, cell_m: 2000, square_depth: 2 };
  const room = height => ({ w: 780, h: 1688, slots: 248, oblique: { height, threshold: 18 } });
  const grid = P.gridOf(meta, map, 320000, 2, room(2200));
  assert.equal(P.resizeGrid(grid, room(2800), 320000), true);
  assert.equal(grid.room.oblique.height, 2800);
  assert.equal(P.resizeGrid(grid, room(2800), 320000), false);
});

test('resizing recomputes depth thresholds and preserves mirror capacity', () => {
  const meta = { size: 256, gutter: 2, depths: [5, 13] }, map = { w: 32, h: 32, cell_m: 2000, square_depth: 2 };
  const tall = { w: 390 * 2, h: 844 * 2, slots: 248 }, short = { ...tall, h: 675 * 2 };
  const grid = P.gridOf(meta, map, 320000, 2, { ...tall }), room = grid.room, top = grid.top, scale = 25541.95 * 2;
  const check = depth => {
    assert.equal(P.levelsAt(grid, scale).fine, depth);
    assert.ok(P.baseCount(grid) + 2 * P.mirrorMost(grid, depth, scale) <= grid.room.slots);
  };
  check(17);
  assert.equal(P.resizeGrid(grid, short, 320000), true);
  check(18);
  assert.equal(P.resizeGrid(grid, { ...short }, 320000), false);
  assert.equal(P.resizeGrid(grid, { ...tall, w: 0 }, 1), false);
  assert.equal(P.resizeGrid(grid, { ...tall, h: 0 }, 1), false);
  assert.deepEqual(grid.room, short);
  assert.equal(P.resizeGrid(grid, tall, 320000), true);
  check(17);
  assert.equal(grid.room, room);
  assert.equal(grid.meta, meta);
  assert.equal(grid.map, map);
  assert.equal(grid.groundStep, 2);
  assert.equal(grid.top, top);
  assert.equal(P.resizeGrid(grid, { ...tall, slots: 1000 }, 320000), true);
  check(18);
  assert.equal(P.resizeGrid(grid, tall, 160000), true);
  assert.equal(grid.top, P.gridOf(meta, map, 160000, 2, tall).top);
  assert.equal(grid.top, top - 1);
});

test('the depth shown never falls as the scale grows, and a texel is stretched by at most the softest', () => {
  let last = -1;
  for (const s of SCALES) {
    const lv = P.levelsAt(g, s);
    assert.ok(lv.fine >= last);
    last = lv.fine;
    const texelPx = s * P.squaresOf(g.meta, g.map, lv.fine) / P.PLATE_PX;
    if (lv.fine > d0 && lv.fine < g.top) assert.ok(texelPx <= P.PLATE_SOFTEST_PX + 1e-9 && texelPx > P.PLATE_SOFTEST_PX / 2 - 1e-9);
  }
  assert.equal(P.levelsAt(g, 1e-9).fine, d0);
  assert.equal(P.levelsAt(g, 1e12).fine, g.top);
});

test('the level the zoom asks is in (fine - 1, fine], is fine outside its band and continuous through a zoom', () => {
  let last = P.levelsAt(g, SCALES[0]);
  for (const s of SCALES) {
    const lv = P.levelsAt(g, s), limit = lv.fine === g.top ? P.FINAL_TEXEL_PX : P.PLATE_SOFTEST_PX;
    const since = Math.log2(s / limit) - (lv.fine - 1);
    assert.ok(lv.zoom <= lv.fine && lv.zoom > lv.fine - 1 - 1e-9);
    if (since >= P.ZOOM_BAND) assert.equal(lv.zoom, lv.fine);
    if (lv.fine > d0 && lv.fine < g.top && last.fine > d0 && last.fine < g.top) assert.ok(Math.abs(lv.zoom - last.zoom) < 0.1, `jump at ${s}`);
    last = lv;
  }
});

test('the final depth comes into focus at closest zoom without changing the coarser thresholds', () => {
  const last = 2000 / 0.0125;
  const grid = worldOf(32, 0, last);
  const full = P.levelsAt(grid, last);
  assert.equal(full.fine, grid.top);
  assert.ok(full.zoom > grid.top - 0.25);
  const near = P.levelsAt(grid, last / 2);
  assert.equal(near.zoom, grid.top - 2);
  const start = 2 ** (grid.top - 1) * P.FINAL_TEXEL_PX;
  assert.ok(Math.abs(P.levelsAt(grid, start + 0.01).zoom - P.levelsAt(grid, start - 0.01).zoom) < 1e-5);
});

test('zoom across the overhead boundary retains continuous focus in both directions', () => {
  const room = { slots: 299, w: 2198, h: 1974 };
  const map = worldOf(32, 0, 320000, { ...room, oblique: { height: 2290, threshold: 8 } });
  const plan = worldOf(32, 0, 320000, room);
  let last;
  const samples = [];
  for (let n = 0; n < 900; n++) {
    const mpp = 16 / 2 ** (n / 300), s = 2000 / mpp;
    const z = P.levelsAt(map, s);
    if (last) {
      assert.ok(z.zoom >= last.zoom);
      assert.ok(z.zoom - last.zoom <= 1 / (300 * P.ZOOM_BAND) + 1e-10);
    }
    if (mpp <= 5) assert.deepEqual(z, P.levelsAt(plan, s));
    samples.push([s, z]);
    last = z;
  }
  for (const [s, z] of samples.reverse()) assert.deepEqual(P.levelsAt(map, s), z);
});
