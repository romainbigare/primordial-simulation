import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

// Read the literal shader constants that set the geometry, so the bounds follow the drawing.
function constants(file) {
  const source = readFileSync(new URL(`../shaders/lib/${file}.wgsl`, import.meta.url), 'utf8');
  const number = '-?\\d+(?:\\.\\d+)?';
  return (name, vector = false) => {
    const value = vector ? `vec2f\\(\\s*(${number})\\s*,\\s*(${number})\\s*\\)` : `(${number})`;
    const match = source.match(new RegExp(`\\bconst\\s+${name}\\s*=\\s*${value}\\s*;`));
    assert.ok(match, `missing literal ${name} in ${file}.wgsl`);
    return vector ? [Number(match[1]), Number(match[2])] : Number(match[1]);
  };
}

test('inset wood groups, cast shadows and litter fit their blocks and lattice read', () => {
  const get = constants('things');
  const footInset = get('FOOT_INSET');
  const footFarthest = Math.max(footInset + get('FOOT_SPAN'), 1 - footInset);
  const width = get('WOOD_M', true)[1] * get('GROVE_WIDTH', true)[1] / get('BIG_CELL_M');
  const shadow = Math.abs(get('CAST_AT', true)[0]) + get('CAST', true)[0];
  const piece = get('GROVE_REACH') + get('GROUP_SIZE', true)[1] * Math.max(0.5, shadow);
  const litter = get('GROVE_LIT_OFFSET') + get('GROVE_LIT_RADIUS', true)[1];
  assert.ok(footFarthest + width * Math.max(0.5, shadow, piece, litter) <= 2,
    'a group must not extend beyond the neighbouring cells');
  const branchWidth = get('DRIFTWOOD_M', true)[1] / get('DRIFTWOOD_CELL_M');
  assert.ok(footFarthest + branchWidth * Math.max(0.5, shadow) <= 2,
    'a bleached branch and its shadow must not extend beyond the neighbouring cells');
  const source = readFileSync(new URL('../shaders/lib/things.wgsl', import.meta.url), 'utf8');
  const shift = source.match(/\bconst\s+SCENE_BLOCK_SHIFT\s*=\s*(\d+)u\s*;/);
  assert.ok(shift, 'missing block shift');
  assert.equal(2 ** Number(shift[1]), 4, 'the two middle cells must have one border cell per side');
});
