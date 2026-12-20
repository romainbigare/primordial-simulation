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

test('each stone group and its shadow fit inside its cell inset', () => {
  const get = constants('stone');
  const inset = get('STONE_GAP') * get('GROUP_SIZE_M') * get('GROUP_MARGIN');
  const spread = get('GROUP_SPREAD', true).reduce((a, b) => a + b);
  const scale = get('GROUP_SCALE', true).reduce((a, b) => a + b);
  const reach = get('STONE_REACH');
  const small = get('GROUP_SMALL_M');
  const pieces = [
    [[get('GROUP_HEAD_M'), 0], Math.max(get('GROUP_MAIN_M'), get('GROUP_CLIFF_HEAD_M'))],
    [get('GROUP_MID_A_M', true), small],
    [get('GROUP_MID_B_M', true), small],
    [get('GROUP_TAIL_M', true), Math.max(small, get('GROUP_FAR_M'))],
  ];
  for (const [offset, radius] of pieces) {
    assert.ok(Math.hypot(...offset) * spread + radius * scale * reach <= inset,
      'member and shadow must remain inside the cell');
  }
});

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
