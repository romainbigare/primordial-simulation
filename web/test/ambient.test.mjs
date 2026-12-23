import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
const built = buildSync({ entryPoints: [new URL('../src/ambient-fields.ts', import.meta.url).pathname], bundle: true, format: 'esm', platform: 'node', write: false });
const { ambientMix, VOICES } = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);
const blank = () => ({ pan: 0, surf: 0, river: 0, canopy: 0, meadow: 0, wind: 0, sand: 0, rain: 0, fire: 0 });
test('missing sources do not make sound', () => {
  for (const voice of VOICES) assert.deepEqual(ambientMix([blank()])[voice], { level: 0, pan: 0 });
  for (const voice of VOICES) assert.equal(ambientMix([])[voice].level, 0);
});
test('visible source location sets the stereo balance and area sets the level', () => {
  const left = { ...blank(), pan: -0.8, river: 1 };
  const right = { ...blank(), pan: 0.8, river: 0.5 };
  const mix = ambientMix([left, right]);
  assert.equal(mix.river.level, 0.75);
  assert.ok(Math.abs(mix.river.pan + 0.8 / 3) < 1e-12);
  assert.equal(mix.rain.level, 0);
});
test('bad source values cannot escape the quiet normalized range', () => {
  const mix = ambientMix([{ ...blank(), pan: 4, surf: 100, rain: NaN }]);
  assert.deepEqual(mix.surf, { level: 1, pan: 1 });
  assert.equal(mix.rain.level, 0);
});

test('local surf, flow and rain respond to precipitation, freezing and same-date edits', () => {
  const source = buildSync({
    stdin: { contents: "export { AmbientWorld } from './ambient-world'; export { TABLE_ROW } from './layout';", resolveDir: new URL('../src/', import.meta.url).pathname },
    bundle: true, format: 'iife', globalName: 'fields', platform: 'browser', write: false
  });
  const { AmbientWorld, TABLE_ROW } = new Function('document', source.outputFiles[0].text + ';return fields;')({ hidden: false, addEventListener() {} });
  const world = {
    meta: { w: 2, h: 1, cell_m: 2000, globe: false }, data: Uint8Array.of(1, 0), base: 0, frameBytes: 2,
    index: new Map([['depth', 0]]), lut: [Float32Array.of(0, 5)]
  };
  let flow = 10;
  const land = {
    samples: { across: 32, down: 16 }, sampleM: 125, tiles: {}, atmosphere: {},
    flowAt: i => i === 8 * 32 + 15 ? flow : 0
  };
  const sampler = new AmbientWorld();
  const cells = { of: [0, 0], len: TABLE_ROW.shower + 1, melt: 273, rows: [] };
  cells.rows[TABLE_ROW.t] = 290;
  cells.rows[TABLE_ROW.shower] = 0;
  land.laws = { liquid_m3: 0.000018 };
  const map = { view: () => ({ x: 0.95, y: 0.52, w: 0.04, h: 0.02 }) };
  let burns = false, heard = true;
  const read = () => sampler.sample({ world, frame: 0, land, live: { cells } }, map, { cover: () => null }, null, () => burns, heard);
  const mouth = read();
  assert.ok(mouth.surf.level > 0 && mouth.river.level > 0);
  assert.equal(mouth.rain.level, 0);
  cells.rows[TABLE_ROW.shower] = 0.003;
  assert.ok(read().rain.level > 0 && read().rain.level < 1);
  cells.rows[TABLE_ROW.t] = 265;
  assert.equal(read().rain.level, 0);
  flow = 0;
  assert.equal(read().river.level, 0);
  world.data = Uint8Array.of(0, 0);
  assert.equal(read().surf.level, 0);
  // With the land not heard, only what the tools do is left.
  world.data = Uint8Array.of(1, 0);
  burns = true; heard = false;
  assert.equal(read().fire.level, 1);
  assert.equal(read().surf.level, 0);
});
