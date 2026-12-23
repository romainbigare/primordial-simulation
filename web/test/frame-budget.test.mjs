// The one budget of the effects: what it lowers, in which order, and when.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { FrameBudget, SOFT_SIDE_PX } = new Function(`${['layout', 'frame-budget'].map(plain).join('\n')}\nreturn { FrameBudget, SOFT_SIDE_PX };`)();
const all = b => [b.softPx, b.march, b.embers];

test('late frames lower the soft picture, then the cloud steps, then the embers, and time in time gives them back slowly', () => {
  const b = new FrameBudget(), whole = [SOFT_SIDE_PX, 1, 1], seen = [];
  assert.deepEqual(all(b), whole);
  for (let k = 0; k < 12; k++) { b.landed(true, false, true, k * 16); seen.push(all(b)); }
  assert.ok(seen[3][0] > SOFT_SIDE_PX && seen[3][1] === 1 && seen[3][2] === 1);
  assert.ok(seen[7][1] === 0 && seen[7][2] === 1);
  assert.equal(seen[11][2], 0);
  b.landed(false, false, true, 11 * 16 + 16);
  assert.ok(b.embers > 0 && b.embers < 0.1 && b.march === 0);
  b.landed(false, false, false, 60000);
  assert.deepEqual(all(b), whole);
});

test('the plates give way first, and frames with no effect playing lower nothing', () => {
  const b = new FrameBudget();
  for (let k = 0; k < 8; k++) { b.landed(true, true, true, k * 16); b.landed(true, false, false, k * 16); }
  assert.deepEqual(all(b), [SOFT_SIDE_PX, 1, 1]);
});
