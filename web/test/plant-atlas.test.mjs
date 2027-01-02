import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plain } from './kit.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url));
const specs = JSON.parse(read('textures/bake/sprites.json'));
const strips = JSON.parse(read('textures/strips.json'));
const sprites = read('shaders/lib/sprites.wgsl').toString();
const heights = read('shaders/lib/heights.wgsl').toString();
const views = group => specs[group].sprites.flatMap(s => Array((s.turns?.length ?? 1) * (s.parts?.length ?? 1)).fill(s));
const trees = views('trees'), models = views('models'), all = trees.concat(models);

test('the phone selects the smaller tree strip with the same art revision', () => {
  const files = new Function('TOUCH_SCREEN', 'STRIPS',
    `${plain('detail')}\nreturn stripFiles(DETAIL, SIDE_MOST);`);
  const art = { trees: ['trees7.png?v=bc52'], ground: ['ground.jpg'] };
  assert.deepEqual(files(true, art), [['ground@256.jpg', false, 0], ['trees7@256.png?v=bc52', true, 0]]);
  assert.deepEqual(files(false, art), [['ground.jpg', false, 0], ['trees7.png?v=bc52', true, 0]]);
});

test('tree and model strips keep the same layer addresses at every device size', () => {
  const cells = { trees: trees.length, models: models.length + trees.filter(s => s.bare).length, heights: all.filter(s => s.height).length };
  for (const [group, count] of Object.entries(cells)) {
    const layers = Math.ceil(count / (specs[group]?.per ?? 4));
    for (const side of [512, 256, 128, 64]) {
      let total = 0;
      for (const name of strips[group]) {
        const png = read('textures/' + (side === 512 ? name : name.replace('.png', '@' + side + '.png')));
        assert.equal(png.readUInt32BE(16), side, name);
        assert.equal(png.readUInt32BE(20) % side, 0, name);
        total += png.readUInt32BE(20) / side;
      }
      assert.equal(total, layers, group);
    }
  }
});

test('every leafless twin and submerged stem maps to its own entry in bake order', () => {
  const bare = sprites.match(/const BARE_TABLE: .*?\(([^)]+)\)/)[1].split(',').map(Number);
  let next = all.length;
  assert.deepEqual(bare, trees.map(s => s.bare ? next++ : -1));
  const wet = [];
  for (const [, start, count, first] of heights.matchAll(/vec3i\((\d+), (\d+), (\d+)\)/g)) {
    assert.equal(+first, wet.length);
    for (let k = 0; k < +count; k++) wet.push(+start + k);
  }
  assert.deepEqual(wet, all.flatMap((s, i) => s.height ? [i] : []));
});

test('flower clumps keep a channel for coverage at every device size', () => {
  const recipes = JSON.parse(read('textures/bake/carpets.json'));
  const layer = Object.keys(recipes).indexOf('flowers');
  assert.ok(layer >= 0);
  const file = strips.carpets[Math.floor(layer / 4)];
  assert.match(file, /\.png$/);
  for (const side of [512, 256, 128, 64]) {
    const png = read('textures/' + (side === 512 ? file : file.replace('.png', '@' + side + '.png')));
    assert.equal(png.readUInt32BE(16), side);
    assert.ok(png.readUInt32BE(20) >= (layer % 4 + 1) * side);
    assert.equal(png[25], 6, 'PNG truecolour with alpha');
  }
});

const column = name => sprites.split('const ' + name + ': ')[1].split('(')[1].split(')')[0].split(',').map(Number);

test('painting a denser palm preserves the projected area used to count its stems', () => {
  const ink = column('TREE_INK'), area = column('MODEL_FILL_TABLE');
  assert.equal(ink.length, trees.length);
  assert.ok(ink.every(a => a > 0 && a <= 1));
  // A second coat of paint must not consume the space of two neighbouring palms.
  const palm = trees.findIndex(row => row.model === 'coconut_03');
  assert.equal(area[palm], 0.105);
  assert.ok(ink[palm] > 2 * area[palm]);
});

test('all stone projections have filtered margins and a rounded profile', () => {
  const width = column('MODEL_W_TABLE'), height = column('MODEL_H_TABLE');
  let group;
  const stones = new Set(['ROCK', 'SHORE_ROCK', 'COBBLE']);
  let count = 0;
  for (const [i, row] of models.entries()) {
    group = row.set ?? group;
    if (!stones.has(group)) continue;
    const index = trees.length + i;
    const w = Math.round(width[index] * 256), h = Math.round(height[index] * 256);
    assert.ok(w <= 252 && h <= 252 && h >= w / 2, group + ' ' + index);
    count++;
  }
  assert.equal(count, 33);
});

test('understory allows empty and shared cells while keeping the expected number of candidates', () => {
  const shader = read('shaders/lib/detail_filler.wgsl').toString();
  const cdf = shader.match(/const TUFT_CDF = vec4f\(([^)]+)\)/)[1].split(',').map(Number);
  const ends = [0, ...cdf, 1];
  const probabilities = ends.slice(1).map((x, i) => x - ends[i]);
  assert.ok(probabilities.every(p => p > 0));
  const mean = probabilities.reduce((sum, p, n) => sum + n * p, 0);
  const variance = probabilities.reduce((sum, p, n) => sum + (n - mean) ** 2 * p, 0);
  assert.ok(Math.abs(mean - 1) < 1e-6);
  assert.ok(variance > 0.9 && variance < 1.1);
});

test('a complete leaning tuft stays within reach of the nine neighbouring buckets', () => {
  const shader = read('shaders/lib/detail_filler.wgsl').toString();
  const pair = key => shader.split('const ' + key + ' = vec2f(')[1].split(')')[0].split(',').map(Number);
  const lean = Number(shader.match(/const TUFT_LEAN = ([\d.]+);/)[1]);
  const [x, y] = pair('TUFT_FOOT');
  for (const span of [...pair('FERN_SIZE'), ...pair('BLADE_SIZE')]) {
    assert.ok(span > 0 && span < 2);
    for (const tilt of [-lean, 0, lean]) {
      const width = 1 - 2 * y * Math.abs(tilt);
      assert.ok(width > 0);
      for (const edge of [0, 1]) for (const row of [0, 1]) {
        const tip = x + width * (edge - x) - tilt * (row - y);
        assert.ok(tip >= -1e-8 && tip <= 1 + 1e-8);
      }
    }
  }
});
