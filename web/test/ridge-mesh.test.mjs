// An oblique map and the hand both use the triangles of the visible surface.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plain } from './kit.mjs';

const { RidgeMesh, MapSurface, aimed, lens, groundHeight, FIELD_HEIGHT } = new Function(
  ['layout', 'seed', 'data', 'fields', 'earth', 'ridge-mesh', 'map-surface'].map(plain).join('\n') +
  '\nreturn { RidgeMesh, MapSurface, aimed, lens, groundHeight, FIELD_HEIGHT };')();
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.0001, a + ' vs ' + b);
const width = 400, height = 320, cell = 2000;
const camera = m => ({ s: cell * width / m, ox: 0, oy: 0 });
const surface = (m, z, cam = camera(m)) => new RidgeMesh(cam, width, height, {
  cell, sea: 0, at: (x, y) => ({ height: z(x, y), inland: Infinity, water: false }),
});

test('the island, lake outlet and bend share a continuous orthographic lens', () => {
  for (const [m, angle, sun] of [[67000, 62, 29], [182, 53, 43], [9.6, 46, 51]]) {
    near(Math.asin(lens(m).sin) * 180 / Math.PI, angle);
    near(lens(m).sun * 180 / Math.PI, sun);
    const mesh = surface(m, () => 10, { ...camera(m), pivot: [m / (2 * cell), m * height / (2 * width * cell)] });
    near(mesh.row(17, 160), 160);
    near(mesh.row(17, 170), 160 + 10 * lens(m).sin);
  }
  for (let m = 1; m < 100000; m *= 1.1) {
    assert.ok(lens(m).sin <= lens(m * 1.1).sin);
    assert.ok(FIELD_HEIGHT * lens(m).sin > 1);
  }
});

test('a near slope hides a farther face and every ray returns to its own pixel', () => {
  const mesh = surface(182, (x, y) => 150 + 45 * Math.exp(-(((y - 93) / 7) ** 2)) * Math.sin(x / 30));
  let hidden = false;
  for (let x = 0; x <= width; x += 4.25) for (let y = 0; y <= height; y += 3.75) {
    near(mesh.row(x, mesh.planY(x, y)), y);
    const pick = mesh.planY(x, mesh.row(x, y));
    assert.ok(pick >= y - 0.0001, JSON.stringify({x,y,pick,row:mesh.row(x,y)}));
    hidden ||= pick > y + 1;
  }
  assert.ok(hidden);
});

test('a wheel or pinch keeps its ground anchor even as the pitch changes', () => {
  const st = { cv: { clientWidth: width, clientHeight: height }, cellM: cell };
  for (const m of [67000, 4000, 182, 65, 9.6]) {
    const cam = aimed(st, 3.3, 1.7, camera(m).s, 119, 72);
    const mesh = surface(m, (x, y) => 100 + 0.013 * x + 0.05 * y, cam);
    near(mesh.row(119, cam.oy + 1.7 * cam.s), 72);
    near((mesh.planY(119, 72) - cam.oy) / cam.s, 1.7);
  }
});

test('the water plane ignores the submerged bed and rebuilds only on a new sight or terrain', () => {
  const tiles = { map: { w: 32, h: 32, cell_m: cell }, liquidVersion: 1,
    groundAt(x, y) { const h = Math.sin(x) * Math.cos(y); return { h, liquid: 10 - h }; } };
  const st = { land: { tiles, waterLevel: 0, flowVersion: 0 }, look: { mode: 'earth' }, cv: { clientWidth: width, clientHeight: height } };
  const relief = new MapSurface(), cam = { ...camera(10), ox: -500, oy: -500 };
  const m = relief.mesh(st, cam);
  assert.ok(m.nodes.every(z => z === 0));
  assert.equal(relief.mesh(st, { ...cam }), m);
  tiles.liquidVersion++;
  assert.notEqual(relief.mesh(st, cam), m);
  assert.equal(groundHeight(st), FIELD_HEIGHT * height);
  st.look.mode = 'layer';
  assert.equal(groundHeight(st), height);
  assert.equal(relief.mesh(st, cam), null);
});
