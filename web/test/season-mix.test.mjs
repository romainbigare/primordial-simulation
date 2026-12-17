// The colours the season works with on the plates (web/src/season-mix.ts): the crowns' texels told into leaf and bark by linear unmixing in the plates' colour space, and the leaves' change laid on the
// leaf part alone. Run after `npx tsc -p .`: `node --test test/season-mix.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { leavesOf, storedColour, BARK_RGB } = new Function(`${['layout', 'season-mix'].map(plain).join('\n')}\nreturn { leavesOf, storedColour, BARK_RGB };`)();

const GREEN = [0.05, 0.12, 0.04], YELLOW = [0.2, 0.16, 0.03], BROWN = [0.07, 0.05, 0.03];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scale = (c, k) => c.map(v => v * k);
/** What the compose does to a crown texel of colour `c` (plates.wgsl `season_laid` with no snow and no fall): its leaves move by the change, as much as they are lit. */
const laid = (leaves, c) => { const m = Math.max(dot(c, leaves.unmix), 0); return c.map((v, i) => v + m * leaves.change[i]); };

test('a texel of pure bark has no leaves in it, at any light', () => {
  const l = leavesOf(GREEN, YELLOW), bark = storedColour(BARK_RGB);
  for (const light of [0.4, 1, 1.3]) assert.ok(Math.abs(dot(scale(bark, light), l.unmix)) < 1e-9, `at light ${light}`);
});

test('a texel of pure leaf, lit as it is, has all its light on its leaves', () => {
  const l = leavesOf(GREEN, YELLOW), leaf = storedColour(GREEN);
  for (const light of [0.4, 1, 1.3]) assert.ok(Math.abs(dot(scale(leaf, light), l.unmix) - light) < 1e-9, `at light ${light}`);
});

test('a mix of leaf and bark gives back the light on its leaves', () => {
  const l = leavesOf(GREEN, YELLOW), leaf = storedColour(GREEN), bark = storedColour(BARK_RGB);
  const c = leaf.map((v, i) => 0.7 * 0.6 * v + 0.9 * bark[i] * 0.3);
  assert.ok(Math.abs(dot(c, l.unmix) - 0.42) < 1e-9);
});

test('the leaves become the colour they have now, lit as they were, and bark keeps its colour', () => {
  const l = leavesOf(GREEN, YELLOW), leaf = storedColour(GREEN), now = storedColour(YELLOW), bark = storedColour(BARK_RGB);
  laid(l, scale(leaf, 0.8)).forEach((v, i) => assert.ok(Math.abs(v - 0.8 * now[i]) < 1e-9));
  laid(l, scale(bark, 1.1)).forEach((v, i) => assert.ok(Math.abs(v - 1.1 * bark[i]) < 1e-9, 'twigs keep their colour'));
});

test('where the leaves are as they were drawn, the texel is not changed', () => {
  const l = leavesOf(GREEN, GREEN), leaf = storedColour(GREEN), bark = storedColour(BARK_RGB);
  for (const c of [scale(leaf, 0.9), scale(bark, 1.2), leaf.map((v, i) => 0.5 * v + 0.5 * bark[i])]) laid(l, c).forEach((v, i) => assert.ok(Math.abs(v - c[i]) < 1e-12));
});

test('a leaf colour that cannot be told from bark has no leaves in it', () => {
  const l = leavesOf(scale(BARK_RGB, 1.0), YELLOW), same = leavesOf(BARK_RGB, BARK_RGB);
  assert.deepEqual(l.unmix, [0, 0, 0]);
  assert.deepEqual(same.unmix, [0, 0, 0]);
  const brown = leavesOf(BROWN, YELLOW);
  assert.ok(brown.unmix.every(Number.isFinite));
});
