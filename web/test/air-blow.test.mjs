// The draws of Stomp and Flick (web/src/air-blow.ts): each small thing is an instance of its kind's program. Run after
// `npx tsc -p .`: `node --test test/air-blow.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

// (The bake's table of the clods' feet, which the module reads as it loads.)
const CLODS = 'const CLODS = { foot: [[0]] };';
const { drawsOf, onScreen, SPRAY, GUST_LEAVES, BOOT_PUFFS, LANDING_PUFFS, LUMPS_SHAPED } = new Function(`${CLODS}\n${['layout', 'air-frame', 'air-blow'].map(plain).join('\n')}
return { drawsOf, onScreen, SPRAY, GUST_LEAVES, BOOT_PUFFS, LANDING_PUFFS, LUMPS_SHAPED };`)();

const rain = i => ({ at: [i, 0], halfWidthM: 1, halfM: 1, angle: 0, t: 0.1, lifeS: 3, throwM: 0, seed: i });
const boot = { at: [0, 0], sizeM: 20, turn: 0, t: 0.1, contactS: 0.6, lifeS: 3, seed: 1 };
const count = (list, name) => list.find(d => d.name === name)?.instances ?? 0;

test('every rain that shows has its own places, more than the most a flick makes', () => {
  const clods = Array.from({ length: 13 }, (_, i) => rain(i));
  const shown = onScreen({ rect: () => [0, 0, 1, 1] }, { boots: [], gusts: [], clods, aim: null });
  assert.equal(shown.clods.length, 13);
  const d = drawsOf(shown);
  assert.equal(count(d.over, 'blow_soil'), 13 * LUMPS_SHAPED);
  assert.equal(count(d.shadows, 'blow_soil_shadow'), 13 * LUMPS_SHAPED);
  assert.equal(count(d.over, 'blow_dust'), 13 * (LANDING_PUFFS + 1));
});

test('an event off the screen draws nothing, and a kind with no event has no draw', () => {
  const off = { rect: () => null };
  const none = drawsOf(onScreen(off, { boots: [boot], gusts: [], clods: [rain(0)], aim: null }));
  assert.deepEqual([...none.shadows, ...none.over], []);
  const d = drawsOf({ boots: [boot], gusts: [{}], clods: [], aim: null });
  assert.equal(count(d.over, 'blow_leaves'), GUST_LEAVES);
  assert.equal(count(d.over, 'blow_dust'), BOOT_PUFFS + SPRAY);
  assert.equal(count(d.over, 'blow_boot'), 1);
});
