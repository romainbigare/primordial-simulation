import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = file => readFileSync(new URL('../' + file, import.meta.url));
const specs = JSON.parse(read('textures/bake/sprites.json'));
const strips = JSON.parse(read('textures/strips.json'));
const sprites = read('shaders/lib/sprites.wgsl').toString();
const heights = read('shaders/lib/heights.wgsl').toString();
const views = group => specs[group].sprites.flatMap(s => Array((s.turns?.length ?? 1) * (s.parts?.length ?? 1)).fill(s));
const trees = views('trees'), models = views('models'), all = trees.concat(models);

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
