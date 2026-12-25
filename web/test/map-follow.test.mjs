// The view stays with what it was sent to until the player acts (web/src/map-camera.ts `lookAt`), and how a view of two places is framed
// (web/src/take-me.ts `framed`). Run after `npx tsc -p .`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

/** The frames asked for, run by hand, and the clock. */
const frames = new Map();
let asked = 0, clock = 0;
const schedule = { next: f => { frames.set(++asked, f); return asked; }, cancel: h => { frames.delete(h); } };
const cam = new Function('schedule', 'performance', `${['view-rest', 'map-camera'].map(plain).join('\n')}\nreturn { lookAt, zoomAt, fit, setCovered, cameraLetGo, viewRest, ownMotion, placeUnder, FOLLOW_MS };`)(schedule, { now: () => clock });

const run = ms => {
  for (let end = clock + ms; clock < end;) {
    clock += 16;
    const due = [...frames.values()];
    frames.clear();
    due.forEach(f => f());
  }
};
const map = () => {
  const st = { cam: { s: 10, ox: 0, oy: 0 }, flight: 0, movedAt: -Infinity, fitted: false, w: 100, h: 100, cellM: 1, covered: [0, 0, 0, 0], cv: { clientWidth: 400, clientHeight: 800 }, fillScreen: false, drawn: 0, fitScale: () => 1, painterMoved() {}, invalidate() { this.drawn++; } };
  return st;
};
const middle = st => cam.placeUnder(st, 200, 400);
/** A place that goes east at `v` squares a second. */
const mover = v => { const since = clock; return () => [20 + v * (clock - since) / 1000, 30]; };

test('the view flies to a moving place and stays with it, its scale the flight\'s, lagging by the easing', () => {
  const st = map(), at = mover(2);
  cam.lookAt(st, at, 20, 200, 400);
  run(5000);
  assert.equal(st.cam.s, 20);
  const lag = at()[0] - middle(st)[0];
  assert.ok(lag > 0 && lag < 2 * cam.FOLLOW_MS / 1000 + 0.05, `lag ${lag}`);
  assert.ok(Math.abs(middle(st)[1] - 30) < 0.05);
  cam.cameraLetGo(st);
});

test('a place at rest draws no frame, and a place that is gone ends the view\'s stay', () => {
  const st = map();
  let gone = false;
  cam.lookAt(st, () => (gone ? null : [20, 30]), 20, 200, 400);
  run(3000);
  const drawn = st.drawn;
  run(3000);
  assert.equal(st.drawn, drawn);
  gone = true;
  run(100);
  assert.equal(frames.size, 0);
});

test('a fixed point is flown to, and no more', () => {
  const st = map();
  cam.lookAt(st, [20, 30], 20, 200, 400);
  run(2000);
  assert.deepEqual(middle(st).map(v => Math.round(v * 100) / 100), [20, 30]);
  assert.equal(frames.size, 0);
});

test('the wheel, a fit, letting go and another flight end the stay', () => {
  for (const act of [st => cam.zoomAt(st, 10, 10, 1.2), st => cam.fit(st), st => cam.cameraLetGo(st), st => cam.lookAt(st, [50, 50], 20, 200, 400)]) {
    for (const after of [100, 3000]) {
      const st = map(), at = mover(2);
      cam.lookAt(st, at, 20, 200, 400);
      run(after);
      act(st);
      run(2000);
      const then = middle(st);
      run(2000);
      assert.deepEqual(middle(st), then);
      assert.equal(cam.ownMotion(), false);
    }
  }
});

test('the camera\'s own motion is no hand on the map and breaks no rest', () => {
  const st = map(), rest = cam.viewRest();
  cam.lookAt(st, mover(2), 20, 200, 400);
  run(3000);
  const was = st.movedAt;
  run(3000);
  assert.equal(st.movedAt, was, 'the hand is off');
  rest.moved(clock);
  assert.ok(rest.rests(clock, 120));
  cam.zoomAt(st, 10, 10, 1.2);
  assert.equal(st.movedAt, clock);
  rest.moved(clock);
  assert.ok(!rest.rests(clock, 120));
});

const framed = new Function(`${plain('take-me')}\nreturn framed;`)();

test('a view of two keeps both about its middle when near, the first in view when far, and never jumps between', () => {
  const room = [4, 6];
  assert.deepEqual(framed([[10, 10]], room), [10, 10]);
  assert.deepEqual(framed([[10, 10], [14, 12]], room), [12, 11]);
  assert.deepEqual(framed([[10, 10], [-90, 110]], room), [6, 16]);
  for (let d = 0; d < 20; d += 0.1) assert.ok(Math.abs(framed([[0, 0], [d + 0.1, 0]], room)[0] - framed([[0, 0], [d, 0]], room)[0]) <= 0.051);
});

test('a control that changes size under a flight from the fitted map lets nothing go', () => {
  const st = Object.assign(map(), { fitted: true, redraw() {} });
  cam.lookAt(st, [20, 30], 20, 200, 400);
  cam.setCovered(st, [0, 0, 300, 0]);
  run(2000);
  assert.deepEqual(middle(st).map(v => Math.round(v * 100) / 100), [20, 30]);
});
