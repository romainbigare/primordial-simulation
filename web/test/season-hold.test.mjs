// What season the map shows at each speed (web/src/between.ts `shownSeason`, `keepSeason`): at real time the season of the world's latest frame; at the fast
// gear the one season of the year it held when the player switched, so that the version of the map turns once a year. Run after `npx tsc -p .`:
// `node --test test/season-hold.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { Between, shownSeason } = new Function('document', `${['data', 'gear-law', 'layout', 'scene-clock', 'between'].map(plain).join('\n')}\nreturn { Between, shownSeason };`)({ hidden: false, addEventListener() {} });
const SEASONS = 4;

/** A clock that has been told the seasons `from` to `to - 1`, one frame each (a month's frame of the world is of its season): the epochs it counted, one entry a frame. */
function play(b, from, to) {
  const epochs = [];
  for (let s = from; s < to; s++) { b.arrive(s * 1e6, 0, true, s); epochs.push(b.epoch); }
  return epochs;
}

test('the season shown is the latest, or the one held of the year, and then it changes once a year', () => {
  assert.equal(shownSeason(9, null), 9);
  assert.deepEqual([4, 5, 6, 7, 8, 9, 10, 11, 12].map(s => shownSeason(s, 1)), [1, 5, 5, 5, 5, 9, 9, 9, 9]);
  assert.equal(shownSeason(0, 3), -1, 'before its first, the held season of the year before');
});

test('at real time a version begins with each season', () => {
  const b = new Between();
  const e = play(b, 0, 12);
  assert.equal(e.at(-1) - e[0], 11);
});

test('at fast a version begins once a year, at the held season', () => {
  const b = new Between();
  play(b, 0, 6);
  b.keepSeason(true);
  const before = b.epoch, e = play(b, 6, 6 + 5 * SEASONS);
  assert.equal(e.at(-1) - before, 5, 'five years: five versions');
  // The season shown at the switch is 5, the second of its year: the versions begin at the frames of seasons 9, 13, 17, 21, 25.
  const at = e.map((v, k) => [v, k + 6]).filter(([v, s], k, all) => v !== (all[k - 1]?.[0] ?? before)).map(([, s]) => s);
  assert.deepEqual(at, [9, 13, 17, 21, 25]);
});

test('the switch to fast does not change the season shown, and the switch back shows the world\'s season through a version', () => {
  const b = new Between();
  play(b, 0, 7);
  const same = b.epoch;
  b.keepSeason(true);
  assert.equal(b.epoch, same, 'the switch makes no jump');
  play(b, 7, 10);
  assert.equal(b.epoch, same, 'the season held stays');
  b.keepSeason(false);
  assert.equal(b.epoch, same + 1, 'the seasons show again from the world\'s latest');
  b.keepSeason(false);
  assert.equal(b.epoch, same + 1, 'saying it twice changes nothing');
  assert.equal(play(b, 10, 11)[0], same + 2, 'and the next season turns as it does at real time');
});

test('a tape\'s frame is drawn again where it is not played fast, and at fast only where the season shown turns', () => {
  const b = new Between();
  play(b, 0, 7);
  b.keepSeason(true);
  const e0 = b.epoch;
  b.arrive(0, 0, false, 8, true);
  assert.equal(b.epoch, e0 + 1, 'a scrubbed frame is drawn');
  b.arrive(0, 0, false, 9, false);
  b.arrive(0, 0, false, 9, false);
  assert.equal(b.epoch, e0 + 1, 'played fast, within the year: the version stays');
  b.arrive(0, 0, false, 10, false);
  assert.equal(b.epoch, e0 + 2, 'a year after the season held, it turns');
});

test('a frame that skips the held season (a fast tick of several months) begins the version once, and an edit\'s frame still begins one', () => {
  const b = new Between();
  play(b, 0, 2);
  b.keepSeason(true);
  const e0 = b.epoch;
  b.arrive(0, 0, true, 7);
  assert.equal(b.epoch, e0 + 1, 'seasons 2 to 6 passed in one frame: held season 1 came once, at 5');
  b.arrive(0, 0, true, 8);
  assert.equal(b.epoch, e0 + 1);
  b.arrive(0, 0, false, 8);
  assert.equal(b.epoch, e0 + 2, 'an edit is no month: its version begins');
});

test('a real-time blend runs for 95% of the twenty-second month', () => {
  const b = new Between();
  b.retime(20000);
  assert.ok(Math.abs(b.length() - 19000) < 1e-6);
});

test('an edit\'s frame makes no version of the whole map due; only a season it turns does', () => {
  const b = new Between();
  play(b, 0, 2);
  const before = b.epoch;
  b.edit(1e6, 1);
  assert.equal(b.epoch, before);
  assert.equal(b.edited, true);
  b.edit(2e6, 2);
  assert.equal(b.epoch, before + 1);
});
