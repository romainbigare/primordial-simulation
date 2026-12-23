// The snow's line (season.ts, lib/season.wgsl): its shares are the cover's and the melt's, and what is blended between
// squares is the line, so the snow's edge runs between a snowy and a bare square's centres, not along the bare one's.
// Run after `npx tsc -p .`: `node --test test/snow-line.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { coverLine, meltLine, snowShare, lineOf, SNOW_LINE_MOST, SNOW_BARES_MOST, SNOW_PATCHY, COVER_ICE_M } = new Function('document', `${['data', 'gear-law', 'layout', 'scene-clock', 'between', 'canopy', 'season-mix', 'atmosphere', 'season'].map(plain).join('\n')}\nreturn { coverLine, meltLine, snowShare, lineOf, SNOW_LINE_MOST, SNOW_BARES_MOST, SNOW_PATCHY, COVER_ICE_M };`)({ hidden: false, addEventListener() {} });

test('a share is none and all at the ends of the line, and its line is its inverse', () => {
  assert.ok(Math.abs(snowShare(-SNOW_LINE_MOST)) < 1e-12 && Math.abs(snowShare(SNOW_LINE_MOST) - 1) < 1e-12);
  for (const share of [0, 1e-4, 0.3, 0.5, 0.99, 1]) assert.ok(Math.abs(snowShare(lineOf(share)) - share) < 1e-12, `${share}`);
});

test('a line is the log-odds of the share the cover and the melt leave', () => {
  assert.ok(Math.abs(snowShare(coverLine(COVER_ICE_M)) - Math.tanh(1)) < 1e-9);
  assert.ok(Math.abs(coverLine(0) + SNOW_LINE_MOST) < 1e-9 && Math.abs(coverLine(10) - SNOW_LINE_MOST) < 1e-4);
  assert.ok(Math.abs(snowShare(meltLine(273, 273)) - 0.5) < 1e-12);
  assert.equal(meltLine(400, 0), SNOW_LINE_MOST, 'no known melting point: the cover alone');
  assert.ok(Math.abs(lineOf(snowShare(2.5)) - 2.5) < 1e-9);
});

test('between a snowy and a bare square the blended line passes every level of the ground strictly between their centres', () => {
  const snowy = coverLine(1), bare = coverLine(0), most = SNOW_BARES_MOST + SNOW_PATCHY;
  for (let level = -most; level <= most; level += 0.5) {
    const at = (level - snowy) / (bare - snowy);
    assert.ok(at > 0.1 && at < 0.9, `the edge of level ${level} lies at ${at} of the way`);
  }
});
