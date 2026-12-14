// The one month on the screen (web/src/map-month.ts): which version begins next, what a pending version must hold before it fades in, and that a month is
// never held back by the catch-ups of the ground. Run after `npx tsc -p .`: `node --test test/map-month.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, screenOf, worldOf } from './plate-kit.mjs';
import { plain } from './kit.mjs';

const between = { frames: 0, plate: (flowShare, fireMs) => ({ share: 1, flowShare, fireMs }) };
const V = new Function('between', `${plain('map-version')}\nreturn { Versions, MONTH_FADE_MS, BOX_FADE_MS };`)(between);
const key = p => P.keyOf(p.depth, p.x, p.y);
const g = worldOf(32), S = 400, sc = screenOf(10, 10, S), lv = P.levelsAt(g, S * 2);

test('a month goes before the squares an event swept, a look before both, and nothing begins while one is pending', () => {
  const on = over => P.dueNext({ current: true, lookChanged: false, pending: false, monthDue: false, swept: false, ...over });
  assert.equal(on({}), null);
  assert.equal(on({ swept: true }), 'box');
  assert.equal(on({ swept: true, monthDue: true }), 'month');
  assert.equal(on({ monthDue: true, lookChanged: true }), 'look');
  assert.equal(on({ pending: true, monthDue: true, swept: true }), null);
  assert.equal(on({ pending: true, lookChanged: true }), 'look', 'a look the player asked for is drawn in place of the version pending');
  assert.equal(P.dueNext({ current: false, lookChanged: false, pending: false, monthDue: false, swept: false }), 'month');
});

/** Frames a second, frames a month (every 10 s), frames the card takes to draw what a version needs, and frames between two catch-ups (4 a second). */
const FPS = 60, MONTH = 10 * FPS, DRAW = 40, SWEEP = 15;

test('catch-ups at four a second never hold a month back: the screen is at most one month behind at rest, and the month shows within the draw, the fade and one catch-up', () => {
  const v = new V.Versions();
  let arrived = 0, framesFor = 0, shownMonth = 0, lag = 0, swept = false, behind = 0, drawn = 0, fade = null, begun = [];
  v.begin(0, 'day', 0, 1, 1, null, V.MONTH_FADE_MS); v.commit(0);
  for (let f = 1; f <= 60 * MONTH; f++) {
    if (f % MONTH === 0) { arrived++; between.frames = arrived; }
    if (f % SWEEP === 0) swept = true;
    const now = f * (1000 / FPS), pending = v.pending !== null;
    const due = P.dueNext({ current: true, lookChanged: false, pending, monthDue: framesFor !== arrived, swept });
    if (due === 'month') { v.begin(arrived, 'day', 0, 1, 1, null, V.MONTH_FADE_MS); framesFor = arrived; drawn = 0; begun.push(f); }
    else if (due === 'box') { v.begin(shownMonth, 'day', 0, 1, 1, [0, 0, 1, 1], V.BOX_FADE_MS); swept = false; drawn = 0; }
    if (v.pending) {
      drawn++;
      if (!v.fading() && drawn >= DRAW) v.commit(now);
      if (v.fading() && v.endFade(now)) shownMonth = v.shown.frames;
      if (!v.pending && v.shown.frames > shownMonth) shownMonth = v.shown.frames;
    }
    shownMonth = v.shown.frames;
    behind = arrived - shownMonth;
    lag = Math.max(lag, behind);
  }
  assert.ok(begun.length >= 55, `months began: ${begun.length}`);
  assert.ok(lag <= 1, `the screen was ${lag} months behind`);
});

test('what the pending version must hold: the plates the screen reads and the base; the first version, a covered screen', () => {
  const cells = P.choose(g, sc, p => (P.cellsInView(g, sc, lv.fine).some(c => key(c) === key(p)) ? 1 : null)), mirror = P.mirrorOf(g, cells);
  assert.ok(P.cellsInView(g, sc, lv.fine).every(at => mirror.some(m => key(m) === key(at))), 'every cell of the screen is a place of the mirror');
  assert.ok(P.basePlates(g).every(at => mirror.some(m => key(m) === key(at))), 'so is the base');
  assert.equal(new Set(mirror.map(key)).size, mirror.length);
  const held = new Set(mirror.map(key));
  assert.equal(P.mirrorHeld(g, sc, true, mirror, p => held.has(key(p)), () => null), true);
  held.delete(key(mirror[0]));
  assert.equal(P.mirrorHeld(g, sc, true, mirror, p => held.has(key(p)), () => null), false, 'one place missing: it waits');
  assert.equal(P.mirrorHeld(g, sc, false, [], () => false, () => null), false, 'no version shown, nothing drawn');
});

test('a screen reads one version: the sources not of it are counted', () => {
  const cells = P.choose(g, sc, p => (P.cellsInView(g, sc, lv.fine).some(c => key(c) === key(p)) ? p.x + 1 : null));
  assert.equal(P.strays(cells, () => false), 0);
  assert.ok(P.strays(cells, slot => slot === cells[0].fine.slot) >= 1);
});
