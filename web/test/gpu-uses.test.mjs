// The ways programs are drawn (gpu-uses.ts `USES`): the table holds the programs of the page and no other, every draw is checked against it, and the call sites that can be run
// cheaply draw only declared ways. Run after `npx tsc -p .`: `node --test test/gpu-uses.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { plain } from './kit.mjs';

const U = new Function(`${plain('gpu-uses')}\nreturn { USES, checkDraw, usesOf };`)();
const { BIND, PlateCompose } = new Function('openSea', 'squaresOf', 'half', 'notMade', `${['layout', 'gpu-noise', 'plate-compose'].map(plain).join('\n')}\nreturn { BIND, PlateCompose };`)(() => [0, 0, 0], () => 1, v => v, () => []);
const { LivePass } = new Function(`${['layout', 'live-lod', 'live-time', 'live-view', 'pace', 'live-pass'].map(plain).join('\n')}\nreturn { LivePass };`)();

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
  compose.screen(gpu, tex('rgba8unorm', 4), tex('rgba8unorm', 4), tex('rg8unorm', 4), view, sc, 1, null);
  compose.screen(gpu, tex('rgba8unorm', 4), tex('rgba8unorm', 4), tex('rg8unorm', 4), view, sc, 0.5, null);
  compose.screen(gpu, tex('rgba8unorm', 4), tex('rgba8unorm', 4), tex('rg8unorm', 4), view, sc, 1, gpu.texture('picture', 8, 8, 'rgba8unorm'));
  compose.trees(gpu, tex('rgba8unorm', 4), view, sc);
});

test('a stationary screen reuses its cell upload, clears resident surface inputs for a tape and updates on a pan', () => {
  const gpu = card(), compose = new PlateCompose({ meta: {}, map: { cell_m: 2000, w: 32, h: 16 } });
  const link = { slot: 0, k: 0, at: { x: 0, y: 0, depth: 0 } };
  const cell = { at: link.at, copy: 0, lx: 1, ly: 1, top: 0, zoom: 0, chain: Array(6).fill(link) };
  const view = { cells: [cell], field: { lattice: { cols: 6, rows: 6, n: 0, levels: new Float32Array(36), stamp: 1 } } };
  const sc = { cam: { s: 10, ox: 0, oy: 0 }, w: 8, h: 8, dpr: 2, copies: [0] };
  const colour = tex('rgba8unorm', 4), surface = { rock: tex('rgba16float'), sea: 5, detail: tex('rgba8unorm', 20) };
  let uploads = 0, bindings;
  gpu.write = t => { if (t.label === 'plate cells') uploads++; };
  gpu.pass = () => ({ draw(name, d) { if (name === 'plates') bindings = d.binds; }, end() {} });
  const draw = inputs => compose.screen(gpu, colour, colour, tex('rg8unorm', 4), view, sc, 1, null, {}, inputs);
  draw(surface);
  assert.deepEqual([...new Float32Array(bindings[BIND.surfaceInfo])], [100, 5, 32, 16]);
  assert.equal(bindings[BIND.rockField], surface.rock);
  assert.equal(bindings[BIND.detailTex], surface.detail);
  draw(null);
  assert.equal(new Float32Array(bindings[BIND.surfaceInfo])[0], 0);
  assert.equal(bindings[BIND.rockField], bindings[BIND.fallNoise]);
  assert.equal(bindings[BIND.detailTex], colour);
  assert.equal(uploads, 1);
  sc.copies[0]++;
  draw(surface);
  assert.equal(uploads, 2);
  link.slot++;
  draw(surface);
  assert.equal(uploads, 3);
});

test('the cover is drawn into the picture and the trees, and the water where there is any, as declared', () => {
  const gpu = card(), live = new LivePass(), at = layer => ({ of: tex('rgba8unorm', 8), layer });
  live.coverInto(gpu, { picture: at(0), trees: at(1), motion: null }, p => p.draw('cover', {}, true));
  live.coverInto(gpu, { picture: at(0), trees: at(1), motion: at(2) }, p => p.draw('cover', {}, true));
  assert.throws(() => live.coverInto(gpu, { picture: at(0), trees: at(1), motion: null }, p => p.draw('cover', {}, false)), /does not declare/);
});
