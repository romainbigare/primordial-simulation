// A flood's course on the page (web/src/flood-course.ts) against a worker that answers in the order asked: one course at a
// time, each laid once, none dropped, and its clock still while the page is hidden. Run after `npx tsc -p .`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

/** The page the course runs in: its clock (ms) and whether it is hidden, set by the test. */
function page() {
  const doc = { hidden: false, seen: null, addEventListener(_, f) { this.seen = f; } }, clock = { ms: 0, now() { return this.ms; } };
  const m = new Function('document', 'performance', 'unhalf', `${plain('flood-course')}\nreturn { FloodCourse, SURGE_PACE, courseTime };`)(doc, clock, () => 0);
  return { doc, clock, ...m };
}

/** A worker that answers what it was asked when told (`answer`), in the order asked; `joins`: whether a join is taken. */
function worker(joins = true) {
  const asked = [], waiting = [];
  const frame = until => ({ first: [0, 0], w: 1, h: 1, time: until, over: false, data: new Float32Array(4) });
  const link = {
    begin: (_, a) => { asked.push('begin'); waiting.push(() => a(true)); },
    join: (_, a) => { asked.push('join'); waiting.push(() => a(joins)); },
    rain: a => { asked.push('rain'); waiting.push(() => a(true)); },
    advance: (until, a) => { asked.push(`advance ${until.toFixed(3)}`); waiting.push(() => a(frame(until))); },
    end: a => { asked.push('end'); waiting.push(() => a(true)); },
  };
  return { link, asked, answer: () => { while (waiting.length) waiting.shift()(); } };
}

const SPEC = { at: [1, 1], radiusM: 500, amountM: 5, tool: 0 };

test('a wave joins the course under way; one it cannot join lays that course first, then begins its own', () => {
  const p = page(), w = worker(false), c = new p.FloodCourse(() => w.link, () => {});
  c.start(SPEC, p.SURGE_PACE, 0);
  w.answer();
  c.start(SPEC, p.SURGE_PACE, 100);
  w.answer();
  assert.deepEqual(w.asked, ['begin', 'join', 'end', 'begin']);
  assert.ok(c.running());
});

test('a course is laid once, and what is let go hears no answer', () => {
  const p = page(), w = worker(), c = new p.FloodCourse(() => w.link, () => {});
  let done = 0;
  c.onDone = () => done++;
  c.start(SPEC, p.SURGE_PACE, 0);
  w.answer();
  c.finish();
  c.finish();
  w.answer();
  assert.deepEqual([w.asked.filter(a => a === 'end').length, done, c.running()], [1, 1, false]);
  c.rain(p.SURGE_PACE, 0);
  c.forget();
  w.answer();
  assert.deepEqual([done, c.active()], [1, false]);
});

test('the course\'s clock stands still while the page is hidden', () => {
  const p = page(), w = worker(), c = new p.FloodCourse(() => w.link, () => {});
  c.start(SPEC, p.SURGE_PACE, 0);
  w.answer();
  p.clock.ms = 1000; p.doc.hidden = true; p.doc.seen();
  p.clock.ms = 61000; p.doc.hidden = false; p.doc.seen();
  c.tick(61000);
  w.answer();
  assert.equal(w.asked.at(-1), `advance ${p.courseTime(p.SURGE_PACE, 1.6).toFixed(3)}`);
  assert.equal(c.view(61000).time, p.courseTime(p.SURGE_PACE, 1));
});
