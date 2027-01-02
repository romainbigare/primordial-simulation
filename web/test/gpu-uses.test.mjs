// The ways programs are drawn (gpu-uses.ts `USES`): the table holds the programs of the page and no other, every draw is checked against it, and the call sites that can be run
// cheaply draw only declared ways. Run after `npx tsc -p .`: `node --test test/gpu-uses.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { plain, UNRECORDED } from './kit.mjs';

const U = new Function(`${plain('gpu-uses')}\nreturn { USES, checkDraw, usesOf };`)();
const { BIND, PlateCompose } = new Function('openSea', 'squaresOf', 'half', 'notMade', `${['layout', 'gpu-noise', 'plate-compose'].map(plain).join('\n')}\nreturn { BIND, PlateCompose };`)(() => [0, 0, 0], () => 1, v => v, () => []);
const { LivePass } = new Function('inFrame', `${['layout', 'live-lod', 'live-time', 'live-view', 'pace', 'soft-target', 'frame-budget', 'live-pass'].map(plain).join('\n')}\nreturn { LivePass };`)(UNRECORDED.inFrame);

/** A card that draws nothing and checks each draw as the renderer does. */
const card = () => ({
  texture: (label, w, h, format, layers = 1) => ({ label, w, h, format, layers }), write() {}, drop() {},
  pass: target => ({ draw: (name, _d, blend) => U.checkDraw(name, target, blend), end() {} }),
});
const tex = (format = 'rgba8unorm', layers = 1) => ({ format, layers });

test('the table holds the programs the shaders make and no other', () => {
  const made = readdirSync(new URL('../shaders/', import.meta.url)).filter(f => f.endsWith('.wgsl')).map(f => f.replace(/\.wgsl$/, '')).sort();
  assert.deepEqual(Object.keys(U.USES).sort(), made);
});

test('a draw is a way the table declares, or it throws', () => {
  for (const [name, uses] of Object.entries(U.USES)) {
    for (const u of uses) {
      const targets = u.to === 'canvas' ? null : Array.from({ length: u.n }, () => tex(u.to));
      U.checkDraw(name, u.n === 1 && targets ? targets[0] : targets, u.blend);
      if (u.to !== 'canvas') assert.throws(() => U.checkDraw(name, targets.length === 1 ? { of: tex('rgba16float', 4), layer: 1 } : targets.map(() => tex('rgba16float')), u.blend), /does not declare/, `${name}: another format`);
      if (!uses.some(o => o.to === u.to && o.n === u.n && o.blend !== u.blend)) assert.throws(() => U.checkDraw(name, targets, !u.blend), /does not declare/, `${name}: the other blend`);
    }
  }
  assert.throws(() => U.checkDraw('land', tex(), false), /land is drawn into rgba8unorm without blending/);
  assert.throws(() => U.usesOf('nothing'), /no use is declared/);
});

test('the plates and their trees are drawn on the screen, in a fade, and into a picture, as declared', () => {
  const gpu = card(), compose = new PlateCompose({ meta: {}, map: {} });
  const link = { slot: 0, k: 0, at: { x: 0, y: 0, depth: 0 } }, cell = { at: link.at, copy: 0, lx: 1, ly: 1, top: 0, zoom: 0, high: 0, chain: Array(6).fill(link) };
  const view = { cells: [cell], field: { n: 0, cells: [cell], lattice: { cols: 6, rows: 6, n: 0, levels: new Float32Array(36), stamp: 1 } } };
  const sc = { cam: { s: 1, ox: 0, oy: 0 }, w: 8, h: 8, dpr: 1, copies: [0] };
  compose.screen(gpu, tex('rgba8unorm', 4), null, tex('rg8unorm', 4), tex('rgba8unorm', 4), view, sc, 1, null, { bindings: {} });
  compose.screen(gpu, tex('rgba8unorm', 4), null, tex('rg8unorm', 4), tex('rgba8unorm', 4), view, sc, 0.5, null, { bindings: {} });
  compose.screen(gpu, tex('rgba8unorm', 4), null, tex('rg8unorm', 4), tex('rgba8unorm', 4), view, sc, 1, gpu.texture('picture', 8, 8, 'rgba8unorm'), { bindings: {} });
  compose.trees(gpu, tex('rgba8unorm', 4), view, sc);
});

test('a stationary screen reuses its cell upload and updates on a pan', () => {
  const gpu = card(), compose = new PlateCompose({ meta: {}, map: { cell_m: 2000, w: 32, h: 16 } });
  const link = { slot: 0, k: 0, at: { x: 0, y: 0, depth: 0 } };
  const cell = { at: link.at, copy: 0, lx: 1, ly: 1, top: 0, zoom: 0, chain: Array(6).fill(link) };
  const view = { cells: [cell], field: { lattice: { cols: 6, rows: 6, n: 0, levels: new Float32Array(36), stamp: 1 } } };
  const sc = { cam: { s: 10, ox: 0, oy: 0 }, w: 8, h: 8, dpr: 2, copies: [0] };
  const colour = tex('rgba8unorm', 4);
  let uploads = 0, bindings, cells;
  gpu.write = (t, data) => { if (t.label === 'plate cells') { uploads++; cells = data.slice(); } };
  gpu.pass = () => ({
    draw(name, d) {
      if (name !== 'plates') return;
      assert.equal(d.least, 200); // metres per CSS pixel, even without a procedural surface
      bindings = d.binds;
    },
    end() {},
  });
  const canopy = tex('rgba8unorm', 4);
  const surface = { rock: tex('rgba16float', 4), sea: 5, detail: tex('rgba8unorm', 20) };
  const draw = (inputs = null, current = null) => compose.screen(gpu, colour, current, tex('rg8unorm', 4), canopy, view, sc, 1, null, {}, inputs);
  draw(surface);
  assert.equal(bindings[BIND.plateCanopy], canopy);
  assert.deepEqual([...new Float32Array(bindings[BIND.surfaceInfo])], [100, 5, 32, 16]);
  assert.equal(bindings[BIND.rockField], surface.rock);
  assert.equal(bindings[BIND.detailTex], surface.detail);
  draw();
  assert.equal(new Float32Array(bindings[BIND.surfaceInfo])[0], 0);
  assert.equal(bindings[BIND.rockField], canopy);
  assert.equal(bindings[BIND.detailTex], colour);
  assert.equal(uploads, 1);
  sc.copies[0]++;
  draw();
  assert.equal(uploads, 2);
  link.slot++;
  draw();
  assert.equal(uploads, 3);
  assert.deepEqual([...cells.slice(24, 30)], Array(6).fill(-1));

  // Only a change of water residency needs new cell data. A new time on
  // the same screen updates a uniform, even when all six levels show water.
  const current = { a: tex('rgba8unorm', 4), b: tex('rg8unorm', 4), time: 2, step: 1 / 60, layer: slot => slot + 1 };
  draw(surface, current);
  assert.equal(bindings[BIND.motionA], current.a);
  assert.equal(bindings[BIND.motionB], current.b);
  assert.deepEqual([...cells.slice(24, 30)], Array(6).fill(2));
  assert.equal(uploads, 4);
  current.time += current.step;
  draw(surface, current);
  assert.deepEqual([...new Float32Array(bindings[BIND.currentTime])], [Math.fround(current.time), Math.fround(current.step), 2000, 0]);
  assert.equal(uploads, 4);
  current.skipLight = true;
  draw(surface, current);
  assert.equal(new Float32Array(bindings[BIND.currentTime])[3], 1);
  assert.equal(bindings[BIND.motionA], current.a);
  assert.equal(uploads, 4);
  draw(surface);
  assert.equal(new Float32Array(bindings[BIND.currentTime])[3], 0);
  assert.equal(uploads, 5);
  assert.equal(bindings[BIND.motionA], colour);
  assert.deepEqual([...cells.slice(24, 30)], Array(6).fill(-1));
});

test('the cover draws into its own colour and depth targets', () => {
  const gpu = card(), live = new LivePass(), at = layer => ({ of: tex('rgba8unorm', 8), layer });
  live.coverInto(gpu, { picture: at(0), trees: at(1) }, p => p.draw('cover', {}, true));
  assert.throws(() => live.coverInto(gpu, { picture: at(0), trees: at(1) }, p => p.draw('cover', {}, false)), /does not declare/);
});

test('water plate textures are allocated only when used', () => {
  const PlateArrays = new Function('TOUCH_SCREEN', 'PLATE_SIDE', `${['plate-side', 'plate-budget', 'plate-arrays'].map(plain).join('\n')}\nreturn PlateArrays;`)(false, 258);
  const made = [], dropped = [];
  const gpu = { maxLayers: () => 2048, texture: (label, w, h, format, layers) => { const t = { label, layers }; made.push(t); return t; }, drop: t => dropped.push(t) };
  const arrays = new PlateArrays(gpu);
  assert.deepEqual(made.map(t => t.label), ['plates', 'plate canopy', 'plate snow', 'plate trees']);
  arrays.release(0);
  assert.equal(arrays.current, null);
  assert.equal(made.length, 4);
  assert.equal(arrays.motionA, arrays.motionA);
  assert.equal(arrays.motionB, arrays.motionB);
  assert.deepEqual(arrays.current, { a: arrays.motionA, b: arrays.motionB });
  assert.deepEqual(made.map(t => t.label), ['plates', 'plate canopy', 'plate snow', 'plate trees', 'plate water', 'plate ripples']);
  arrays.drop(gpu);
  assert.equal(dropped.length, made.length);
});

test('tree composition follows every linked resident layer', () => {
  const PlateArrays = new Function('TOUCH_SCREEN', 'PLATE_SIDE', `${['plate-side', 'plate-budget', 'plate-arrays'].map(plain).join('\n')}\nreturn PlateArrays;`)(false, 258);
  const gpu = { maxLayers: () => 2048, texture: (_label, _w, _h, _format, layers) => ({ layers }) };
  const arrays = new PlateArrays(gpu);
  const cells = [{ chain: [-1, 2, 3, 2, 2, 2].map(slot => ({ slot, k: 1 })) }];
  assert.equal(arrays.treeCells(cells), null);
  const layer = arrays.takeTrees(3, 1);
  assert.deepEqual(arrays.treeCells(cells)[0].chain.map(l => l.slot), [-1, 0, layer, 0, 0, 0]);
  arrays.release(3);
  assert.equal(arrays.treeCells(cells), null);
});

test('the deck covers live water and leaves above-cloud effects visible', () => {
  const live = new LivePass(), gpu = card(), order = [];
  const pass = gpu.pass(null);
  gpu.pass = () => ({ ...pass, draw(name, d, blend) { pass.draw(name, d, blend); order.push(name); } });
  live.f = {};
  live.layers = [{ draw: p => p.draw('moving_flood', {}, true), above: () => order.push('above') }];
  live.drawPrepared(gpu, tex(), { binds: {} });
  assert.deepEqual(order, ['moving_flood', 'overhead', 'above']);
});

test('live layers receive a zero texture when depth is absent', () => {
  const live = new LivePass(), gpu = card(), writes = [], received = [];
  gpu.write = (texture, data) => writes.push([texture, [...data]]);
  live.f = {};
  live.layers = [{ draw: (_pass, _frame, trees) => received.push(trees) }];
  live.drawPrepared(gpu, null);
  live.drawPrepared(gpu, null);
  const depth = tex();
  live.drawPrepared(gpu, depth);
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0][1], [0, 0, 0, 0]);
  assert.equal(received[0].w, 1);
  assert.equal(received[0].h, 1);
  assert.equal(received[1], received[0]);
  assert.equal(received[2], depth);
});

test('a cover slice clears the colour and optional tree attachments together inside its clip', () => {
  const live = new LivePass(), picture = tex(), clip = [0, 11, 258, 18];
  for (const trees of [tex(), null]) {
    const calls = [];
    const gpu = { pass: (...args) => {
      calls.push(args);
      return { draw: () => calls.push('draw'), end: () => calls.push('end') };
    }};
    live.coverInto(gpu, { picture, trees }, p => p.draw(), clip);
    assert.deepEqual(calls, [[[picture, trees], [0, 0, 0, 0], clip], 'draw', 'end']);
  }
});

test('a storm bank projects onto the sky plane after the ground and below the labels', () => {
  const live = new LivePass(), draws = [];
  const gpu = { pass: target => ({ draw: (name, d) => draws.push([target, name, d.rect]), end() {} }) };
  live.f = { ridges: { mesh: { lens: { sin: 0.95 }, h: 400, field: 460 } }, d: 2 };
  live.layers = [{ draw: p => p.draw('river', {}), label: p => p.draw('sign', {}) }];
  live.soft.laid = { rect: [40, 100, 180, 160] };
  live.drawPrepared(gpu, {}, null, 'material');
  live.drawSky(gpu);
  assert.deepEqual(draws, [['material', 'river', undefined], [null, 'soft', [40, 58, 180, 152]], [null, 'sign', undefined]]);
  assert.deepEqual(live.soft.laid.rect, [40, 100, 180, 160]);
});
