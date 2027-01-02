// An oblique map and the hand both use the triangles of the visible surface.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plain } from './kit.mjs';

const { RidgeMesh, Heights, MapSurface, aimed, lens, groundHeight, DEFAULT_ISLAND_CAMERA, fieldHeight, fieldPixels } = new Function(
  ['layout', 'seed', 'data', 'fields', 'earth', 'ridge-mesh', 'map-surface'].map(plain).join('\n') +
  '\nreturn { RidgeMesh, Heights, MapSurface, aimed, lens, groundHeight, DEFAULT_ISLAND_CAMERA, fieldHeight, fieldPixels };')();
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.0001, a + ' vs ' + b);
const width = 400, height = 320, cell = 2000;
const camera = m => ({ s: cell * width / m, ox: 0, oy: 0 });
const surface = (m, z, cam = camera(m)) => new RidgeMesh(cam, width, height, {
  cell, sea: 0, at: z,
});

test('the island, lake outlet and bend share a continuous orthographic lens', () => {
  for (const [m, angle, sun] of [[67000, 54, 29], [52000, 54, 29], [182, 90, 44], [9.6, 90, 44]]) {
    near(Math.asin(lens(m).sin) * 180 / Math.PI, angle);
    near(lens(m).sun * 180 / Math.PI, sun);
    const mesh = surface(m, () => 10, { ...camera(m), pivot: [m / (2 * cell), m * height / (2 * width * cell)] });
    near(mesh.row(17, 160), 160);
    near(mesh.row(17, 170), 160 + 10 * lens(m).sin);
  }
  for (let m = 1; m < 100000; m *= 1.1) {
    assert.ok(lens(m).sin >= lens(m * 1.1).sin);
    assert.ok(fieldHeight() * lens(m).sin >= 1.25);
  }
});

test('a whole island shows summit displacement on a phone and a dense desktop', () => {
  // Two points on the same latitude. The 3 km crest must rise visibly
  // above the coast, regardless of marker position or pixel density.
  for (const [w, h, dpr] of [[390, 390, 2], [1170, 1170, 1], [1920, 1080, 2], [2160, 1215, 2]]) {
    const cam = { s: cell * w / 68000, ox: 0, oy: 0 };
    const m = new RidgeMesh(cam, w, h, { cell, at: x => x < 34000 ? 0 : 3000 }, dpr);
    const displacement = m.row(w / 4, h / 2) - m.row(3 * w / 4, h / 2);
    assert.ok(displacement > 0.065 * h && displacement <= 0.125 * h);
    assert.ok(m.lens.sin < 0.82);
  }
});

test('the projected field reaches both screen edges even when pivoting on high ground', () => {
  for (const m of [14001, 24000, 40000, 52000, 67000, 98000]) {
    for (const crest of [true, false]) {
      const cam = { ...camera(m), pivot: [m / (2 * cell), m * height / (2 * width * cell)] };
      const mesh = surface(m, (_, y) => (Math.abs(y * width / m - height / 2) < 20) === crest ? 50000 : 0, cam);
      const margin = (mesh.field - mesh.h) / 2;
      assert.ok(mesh.row(0, -margin) <= 0);
      assert.ok(mesh.row(width, height + margin) >= height);
    }
  }
});

test('the material strip includes both filtered texels of every visible ray', () => {
  for (const span of [14001, 26000, 50000, 67000]) for (const dpr of [1, 1.25, 2]) {
    const cam = { ...camera(span), pivot: [0.5, 0.5] };
    const mesh = new RidgeMesh(cam, width, height, {
      cell, at: (x, y) => 2700 * (1 + Math.sin(x / 2600) * Math.cos(y / 750)),
    }, dpr);
    const [left, top, across, down] = mesh.materialClip;
    assert.equal(left, 0);
    assert.equal(across, width * dpr);
    assert.ok(top >= 0 && top + down <= fieldPixels(height * dpr));
    if (span === 14001) assert.ok(down <= (height + 14) * dpr);
    for (let x = 0; x < width; x += 4) for (let y = 0; y <= height; y += 4) {
      const source = (mesh.planY(x, y) + (mesh.field - height) / 2) * dpr - 0.5;
      assert.ok(Math.floor(source) >= top && Math.ceil(source) < top + down);
    }
  }
});

test('a near slope hides a farther face and every ray returns to its own pixel', () => {
  const mesh = surface(40000, (x, y) => 50 + 5000 * Math.exp(-(((y - 16000) / 310) ** 2)) * Math.sin(x / 5000) ** 2);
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
  const st = { drawnDpr: () => 1, cv: { clientWidth: width, clientHeight: height }, cellM: cell };
  for (const m of [67000, 40000, 19200, 14000, 4000, 182, 65, 9.6]) {
    const cam = aimed(st, 3.3, 1.7, camera(m).s, 119, 72);
    const mesh = surface(m, (x, y) => 100 + 0.013 * x + 0.05 * y, cam);
    near(mesh.row(119, cam.oy + 1.7 * cam.s), 72);
    near((mesh.planY(119, 72) - cam.oy) / cam.s, 1.7);
  }
});

const tilesOf = () => {
  const h = Float32Array.from({length: 32*32}, (_, i) => Math.sin(i) * 4);
  const root = { x: 0, y: 0, lie: { h, pond: new Int16Array(h.length) } };
  return { map: { w: 32, h: 32, cell_m: cell, square_depth: 0 }, meta: {size: 32, depths: [0, 10], gutter: 0},
    reliefVersion: 1, pondLevels: new Float32Array([10]), roots: () => [root] };
};

test('the island controls update a stationary mesh and its footprint, leaving close views overhead', () => {
  const cam = camera(68000), relief = new MapSurface(), tiles = tilesOf();
  const st = { land: { tiles, waterLevel: 0 }, cam, cellM: cell, look: { mode: 'earth' }, drawnDpr: () => 2,
    cv: { clientWidth: width, clientHeight: height }, islandCamera: DEFAULT_ISLAND_CAMERA };
  const initial = relief.mesh(st, cam);
  near(initial.lens.sin, Math.cos(Math.PI / 5));
  near(initial.lens.scale, 3.25);
  st.islandCamera = { tilt: 36, exaggeration: 1 };
  const natural = relief.mesh(st, cam);
  near(natural.lens.scale, 1);
  near(natural.lens.sin, initial.lens.sin);
  st.islandCamera = { tilt: 45, exaggeration: 1 };
  const steep = relief.mesh(st, cam);
  near(steep.lens.sin, Math.SQRT1_2);
  assert.ok(steep.field > initial.field);
  assert.equal(steep.field, groundHeight(st));
  assert.equal(relief.mesh(st, cam), steep);
  st.islandCamera = { tilt: 0, exaggeration: 6 };
  const flat = relief.mesh(st, cam);
  near(flat.lens.scale, 6);
  near(flat.lens.cos, 0);
  near(flat.row(12, 28), 28);
  assert.equal(groundHeight(st), height);
  st.islandCamera = { tilt: 45, exaggeration: 6 };
  const close = lens(1000, width, st.islandCamera);
  near(close.scale, 1);
  near(close.cos, 0);
  const pivot = aimed(st, 3.3, 1.7, cam.s, 119, 72);
  near(relief.mesh(st, pivot).row(119, pivot.oy + 1.7 * cam.s), 72);
});

test('permanent terrain follows lake levels and excludes detail traffic and camera-only changes', () => {
  const tiles = tilesOf(), cam = { ...camera(20000), ox: -500, oy: -500, pivot: [17.5, 16.5] };
  const st = { islandCamera: DEFAULT_ISLAND_CAMERA, land: { tiles, waterLevel: 0 }, cam, cellM: cell, look: { mode: 'earth' }, drawnDpr: () => 1, cv: { clientWidth: width, clientHeight: height } };
  const relief = new MapSurface(), m = relief.mesh(st, cam);
  assert.ok(m.nodes.every(z => z === 0));
  tiles.liquidVersion = 99;
  assert.equal(relief.mesh(st, { ...cam }), m);
  const next = relief.mesh(st, { ...cam, s: cam.s * 0.7 });
  assert.deepEqual([next.cols, next.rows], [m.cols, m.rows]);
  assert.equal(groundHeight(st), fieldPixels(height));
  tiles.pondLevels = new Float32Array([0]);
  const exposed = relief.mesh(st, cam);
  assert.ok(exposed.nodes.some(z => z !== 0));
  tiles.reliefVersion++;
  assert.notEqual(relief.mesh(st, cam), exposed);
  st.cam = camera(1200);
  assert.equal(groundHeight(st), height);
  assert.equal(relief.mesh(st, st.cam), null);
  st.look.mode = 'layer';
  assert.equal(groundHeight(st), height);
  assert.equal(relief.mesh(st, cam), null);
});

test('the elevation spline spans tile edges and ignores the gutters', () => {
  const tiles = tilesOf();
  tiles.meta = { size: 16, depths: [0, 10], gutter: 2 };
  tiles.roots = () => [0, 1].map(x => ({ x, y: 0, lie: { pond: new Int16Array(400).fill(-1),
    h: Float32Array.from({length:400}, (_, i) => i%20 < 2 || i%20 > 17 ? 900 : 16*x + i%20 - 1.5) } }));
  const z = new Heights(tiles, 0);
  for (let i = 13; i < 19; i += 0.03125) near(z.at(i*cell, 5*cell), i);
});

test('the deck follows the sight plane after one triangle strip per row', () => {
  const mesh = surface(67000, x => x/20), calls = [];
  const gpu = { pass: () => ({ draw: (...args) => calls.push(args), end() {} }) };
  const deck = { src: [1, 0, 1, 1], binds: {} };
  new MapSurface().draw(gpu, { mesh, vertices: {} }, 2, null, deck);
  assert.deepEqual(calls.map(c => c[0]), ['ridges', 'overhead']);
  assert.equal(calls[0][1].instances, mesh.rows - 1);
  assert.equal(calls[0][1].stripVertices, mesh.cols * 2);
  assert.deepEqual(calls[1][1].src, [1, mesh.lens.sin, 2 * mesh.field, 1]);
  assert.equal(calls[1][2], true);
  assert.equal(deck.src[1], 0);
});

test('a single high bank sample cannot rise into a peak beside water', () => {
  const tiles = tilesOf(), lie = tiles.roots()[0].lie;
  lie.h.fill(10);
  lie.h[16 * 32 + 15] = 2000;
  const z = new Heights(tiles, 0);
  for (let x = 14; x <= 17; x += 0.05) near(z.at(x * cell, 16.5 * cell), 10);
});

test('resolved crowns, stones and small plants use native pixels on a dense display', () => {
  const tiles = tilesOf(), surface = new MapSurface();
  const st = { cv: { clientWidth: 2160, clientHeight: 1215 }, cellM: cell, drawnDpr: () => 2,
    land: { tiles, waterLevel: 0 }, look: { mode: 'earth' } };
  for (const mpp of [8, 6.25, 5, 1, 0.2, 0.00625]) {
    st.cam = { s: cell / (2*mpp), ox: 0, oy: 0 };
    assert.equal(groundHeight(st), 1215);
    assert.equal(surface.mesh(st, st.cam), null);
  }
  const d = 1.5;
  near((fieldPixels(987*d) - Math.round(987*d)) % 2, 0);
});

test('transferring focus translates the whole surface without changing its shape', () => {
  const z = (x, y) => 2000 + 0.02 * x + 0.01 * y;
  const a = surface(67000, z), b = surface(67000, z, { ...camera(67000), pivot: [5, 8] });
  const delta = a.row(0, 0) - b.row(0, 0);
  for (let y = 0; y < height; y += 11) for (let x = 0; x < width; x += 7) near(a.row(x,y) - b.row(x,y), delta);
});
