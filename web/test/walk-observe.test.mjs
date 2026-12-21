// Event observations use the existing keys and kept navigation ground.
// Run after compiling the page's TypeScript: node --test test/walk-observe.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain, navWorld } from './kit.mjs';

const liquidShare = new Function(`${plain('walk/walk-nav-law')}\nreturn liquidShare;`)();
const observe = new Function('liquidShare', `${plain('walk/walk-observe')}\nreturn { motionPoint, mouthPoint, drinkingIn, wadingAt };`)(liquidShare);
const key = { p0: [10, 20], v: [0, 0], t0: 25, t1: 48, heading: 0, pose: 1, phase0: 0, stride: 1, animal: 0, lengthM: 2, alpha: 1 };
const plan = { activity: 2, start: 10, main: { trackLocal: 50, drink: { regroupS: 12 } } };

test('only the stationary, arrived part of a planned drink is observed', () => {
  assert.deepEqual(observe.drinkingIn(plan, key, 30), { start: 25, end: 48, elapsed: 5 });
  assert.equal(observe.drinkingIn(plan, key, 24), null);
  assert.equal(observe.drinkingIn(plan, key, 48), null);
  assert.equal(observe.drinkingIn({ ...plan, activity: 1 }, key, 30), null, 'head-down forage is not drinking');
  assert.equal(observe.drinkingIn(plan, { ...key, v: [0.1, 0] }, 30), null, 'a crossing or regroup is not drinking');
  assert.equal(observe.drinkingIn(plan, { ...key, alpha: 0 }, 30), null);
});

test('the renderer foot anchor follows the key and the estimated mouth follows its heading', () => {
  const moving = { ...key, p0: [10, 20], v: [2, -1], t0: 5, t1: 8, heading: Math.PI / 2 };
  assert.deepEqual(observe.motionPoint(moving, 7), [14, 18]);
  assert.deepEqual(observe.motionPoint(moving, 9), [16, 17]);
  const mouth = observe.mouthPoint(moving, 7);
  assert.ok(Math.abs(mouth[0] - 14) < 1e-10 && Math.abs(mouth[1] - 19) < 1e-10);
});

test('kept nav observations distinguish a flowing river, dry ground and off-map unknown', () => {
  const nav = navWorld(5);
  const river = nav.observeAt(1000, 500), dry = nav.observeAt(500, 500);
  assert.ok(river && river.depth > 0 && river.speed > 0 && river.width > 0);
  assert.ok(dry && dry.depth === 0);
  assert.equal(river.canopy, null, 'missing cover is unknown rather than absent');
  assert.equal(nav.observeAt(-1, 500), null);
});

test('an unread in-map tile stays unknown and observation does not request it', () => {
  const nav = navWorld(0), asks = [];
  nav.ground.clear();
  nav.world.tile = (_x, _y, ask) => { asks.push(ask); return null; };
  assert.equal(nav.observeAt(500, 500), null);
  assert.deepEqual(asks, [false]);
});


test('wading requires a moving animal in real wadeable water, not a stepped-over brook', () => {
  const body = { kg: 60, lengthM: 1.5, standM: 0.9, perMJ: 180, walkMs: 1, restW: 70 };
  const moving = { ...key, pose: 2, v: [1, 0] };
  const water = { depth: 0.2, speed: 0, width: 10, height: 0, canopy: null, undergrowth: null };
  assert.equal(observe.wadingAt(moving, body, water), true);
  assert.equal(observe.wadingAt(moving, body, { ...water, width: 0.1 }), false);
  assert.equal(observe.wadingAt(moving, body, { ...water, depth: 2 }), false);
  assert.equal(observe.wadingAt(key, body, water), false);
  assert.equal(observe.wadingAt(moving, body, null), false);
});
