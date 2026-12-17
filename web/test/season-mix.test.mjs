// The colours the season works with on the plates (web/src/season-mix.ts): a crown texel's leaf part read from how far its colour lies off the bark line, and the leaves' change laid on that part alone.
// Run after `npx tsc -p .`: `node --test test/season-mix.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { leavesOf, offBark, storedColour, BARK_DIR } = new Function(`${['layout', 'season-mix'].map(plain).join('\n')}\nreturn { leavesOf, offBark, storedColour, BARK_DIR };`)();

const GREEN = [0.05, 0.12, 0.04], ORANGE = [0.3, 0.14, 0.03], TEAL = [0.02, 0.1, 0.08], BARK = [0.060, 0.051, 0.046];
const scale = (c, k) => c.map(v => v * k);
/** What the compose reads of a texel of colour `c` (plates.wgsl `season_laid`): its light and its leaf part. */
const light = (l, c) => Math.max(0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2], 0) * l.lit;
const part = (l, c) => Math.min(Math.max(offBark(c) * l.off, 0), light(l, c));
/** The texel after the compose with no snow and no fall: its leaf part moves by the change. */
const laid = (l, c) => c.map((v, i) => v + part(l, c) * l.change[i]);

test('the bark line is a unit direction and bark lies on it, at any light', () => {
  assert.ok(Math.abs(Math.hypot(...BARK_DIR) - 1) < 1e-12);
  for (const k of [0.4, 1, 1.3]) assert.ok(offBark(scale(storedColour(BARK), k)) < 1e-12);
});

test('a texel of bark has no leaves, at any light', () => {
  const l = leavesOf(GREEN, ORANGE), bark = storedColour(BARK);
  for (const k of [0.4, 1, 1.3]) assert.ok(part(l, scale(bark, k)) < 1e-9, `at light ${k}`);
});

test('a texel of the square\'s leaf colour has all its light on its leaves', () => {
  const l = leavesOf(GREEN, ORANGE), leaf = storedColour(GREEN);
  for (const k of [0.4, 1, 1.3]) assert.ok(Math.abs(part(l, scale(leaf, k)) - k) < 1e-9, `at light ${k}`);
});

test('a leaf of any colour counts as leaf, in a square whose leaves are another colour', () => {
  const l = leavesOf(ORANGE, ORANGE);
  for (const leaf of [GREEN, TEAL]) assert.ok(part(l, storedColour(leaf)) > 0.5, `${leaf}`);
});

test('the leaves become the colour they have now, lit as they were, and bark keeps its colour', () => {
  const l = leavesOf(GREEN, ORANGE), leaf = storedColour(GREEN), now = storedColour(ORANGE), bark = storedColour(BARK);
  laid(l, scale(leaf, 0.8)).forEach((v, i) => assert.ok(Math.abs(v - 0.8 * now[i]) < 1e-9));
  laid(l, scale(bark, 1.1)).forEach((v, i) => assert.ok(Math.abs(v - 1.1 * bark[i]) < 1e-9, 'twigs keep their colour'));
});

test('where the leaves are as they were drawn, a texel is not changed', () => {
  const l = leavesOf(GREEN, GREEN), leaf = storedColour(GREEN), bark = storedColour(BARK);
  for (const c of [scale(leaf, 0.9), scale(bark, 1.2), leaf.map((v, i) => 0.5 * v + 0.5 * bark[i])]) laid(l, c).forEach((v, i) => assert.ok(Math.abs(v - c[i]) < 1e-12));
});

test('leaves that lie too near the bark line cannot be told from bark: no leaf part', () => {
  assert.equal(leavesOf(BARK, ORANGE).off, 0);
});
