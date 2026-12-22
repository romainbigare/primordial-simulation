// A flood's course on the page (web/src/flood-course.ts) against a worker that answers in the order asked: one course at a
// time, each laid once, none dropped, a wave joined at the course time the stroke fixed, and its clock still while the
// page is hidden. Run after `npx tsc -p .`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

/** The page the course runs in: its clock (ms) and whether it is hidden, set by the test, and the scene clock that reads them. */
function page() {
  const doc = { hidden: false, seen: null, addEventListener(_, f) { this.seen = f; } }, clock = { ms: 0, now() { return this.ms; } };
  const m = new Function('document', 'performance', 'unhalf', 'siltAt', `${plain('scene-clock')}\n${plain('flood-course')}\nreturn { FloodCourse, SURGE_PACE, courseTime };`)(doc, clock, () => 0, () => []);
  return { doc, clock, ...m };
}

/** A worker that answers what it was asked when told (`answer`), in the order asked; `joins`: whether a join is taken. */
function worker(joins = true) {
  const asked = [], waiting = [], joinedAt = [];
  const frame = until => ({ first: [0, 0], w: 1, h: 1, time: until, over: false, data: new Float32Array(4), force: new Float32Array(4), silt: [], swollen: [], marked: [] });
  const link = {
    begin: (_, a) => { asked.push('begin'); waiting.push(() => a(true)); },
    join: (_, time, a) => { asked.push('join'); joinedAt.push(time); waiting.push(() => a(joins)); },
    rain: a => { asked.push('rain'); waiting.push(() => a(true)); },
    advance: (until, a) => { asked.push(`advance ${until.toFixed(3)}`); waiting.push(() => a(frame(until))); },
    end: a => { asked.push('end'); waiting.push(() => a(true)); },
  };
  return { link, asked, joinedAt, answer: () => { while (waiting.length) waiting.shift()(); } };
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

test('a wave joins at the course time its coming ashore stands at, however often the page beats', () => {
  const run = beatMs => {
    const p = page(), w = worker(), c = new p.FloodCourse(() => w.link, () => {}), next = 2600;
    c.pending = () => (p.clock.ms < next ? next : null);
    c.start(SPEC, p.SURGE_PACE, 0);
    w.answer();
    for (p.clock.ms = 0; p.clock.ms < next; p.clock.ms += beatMs) { c.tick(p.clock.ms); w.answer(); }
    const ran = Math.max(...w.asked.filter(a => a.startsWith('advance')).map(a => +a.split(' ')[1]));
    c.start(SPEC, p.SURGE_PACE, next);
    return { join: w.joinedAt[0], ran, at: p.courseTime(p.SURGE_PACE, next / 1000) };
  };
  const [fast, slow] = [run(16), run(700)];
  assert.equal(fast.join, slow.join);
  assert.ok(Math.abs(fast.join - fast.at) < 1e-9 && fast.ran <= fast.join + 1e-3 && slow.ran <= slow.join + 1e-3);
});

test('a frame of no course ends it: nothing waits on it any more', () => {
  const p = page(), w = worker(), c = new p.FloodCourse(() => w.link, () => {}), holds = [];
  let done = 0;
  w.link.advance = (_, a) => a(null);
  c.onDone = () => done++;
  c.onHold = on => holds.push(on);
  c.start(SPEC, p.SURGE_PACE, 0);
  w.answer();
  p.clock.ms = 500;
  c.tick();
  assert.deepEqual([c.running(), done, holds.at(-1)], [false, 1, false]);
});

test("a stroke's rain joins the course under way", () => {
  const p = page(), w = worker(), c = new p.FloodCourse(() => w.link, () => {});
  c.start(SPEC, p.SURGE_PACE, 0);
  w.answer();
  c.rain(p.SURGE_PACE, 100);
  assert.deepEqual(w.asked, ['begin', 'rain']);
  assert.ok(c.running());
});
