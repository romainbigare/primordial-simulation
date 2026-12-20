// Water motion must cover the same tiles that supply standing water to the ground shader.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';
const Land = new Function(plain('layout') + '\n' + plain('land') + '\nreturn Land;')();

function coast() {
  return Object.assign(Object.create(Land.prototype), {
    tiles: { map: { cell_m: 2000, w: 24, h: 24 }, ponded: tiles => tiles.some(t => t.pond), liquidAt: () => 0.08 },
    samples: { across: 384, down: 384 }, flows: { dischargeAt: () => 0 },
    laws: { channel_width: 1, channel_width_exp: 0.5, flood: 1 }, liquid: new Uint8Array(24 * 24),
  });
}

test('shallow coastal motion follows adjacent terrain plates even in a dry map square', () => {
  const land = coast();
  for (const y of [18.75, 18.875]) {
    const area = [14.125, y, 0.125, 0.125, 1.25];
    assert.ok(land.watered(...area, [{ pond: true }]));
    assert.ok(land.watered(...area));
    assert.equal(land.watered(...area, [{ pond: false }]), false);
  }
});

test('a dry close view and a view beyond the wave range have no motion', () => {
  const land = coast();
  land.tiles.liquidAt = () => 0;
  assert.equal(land.watered(1, 2, 0.2, 0.2, 1), false);
  assert.equal(land.watered(1, 2, 0.2, 0.2, 100, [{ pond: true }]), false);
});
