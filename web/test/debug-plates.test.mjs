// The debug log's numbers on the map's plates, from made-up readings. Run after `npx tsc -p .`: `node --test test/debug-plates.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const make = (source, events, clock = { now: 0 }) => new Function('source', 'events', 'clock', `
  const performance = { now: () => clock.now };
  ${plain('cost')}\n${plain('debug-plates')}\nreturn { watch: new PlateWatch(source, (k, d) => events.push({ k, ...d })), BOOK, spend, measured };`)(source, events, clock);

const GAUGES = { presentedDpr: 2, uncoveredPx: 0, softPx: [90, 10, 0, 0], displayedSoftPx: [90, 10, 0, 0], settled: false, unsettled: ['job in flight'], roomPx: 1e5, queue: { cover: 0, reach: 4, asset: 0 }, waitingForGround: 1, held: 40, lit: 2, cut: 0, stolen: { trees: 0, water: 0, inUse: { trees: 0, water: 0 } }, msPerMp: 21.34, versions: 1, fades: 0, memoryMb: [['plates', 68.2]] };

/** A page at 60 frames a second whose map composes every `every` frames. */
function play(frames, every, gauges) {
  const state = { composed: 0, gauges: { ...GAUGES, ...gauges } }, events = [];
  const m = make({ composed: () => state.composed, plates: () => state.gauges }, events);
  m.watch.start(0);
  return { ...m, state, events, run(from, to, f = () => {}) { for (let i = from; i < to; i++) { if (i % every === 0) state.composed++; f(i); m.watch.frame(i * 1000 / 60); } } };
}

test('a gesture ends once the finger is up, the view still and the plates settled, and says what the map showed', () => {
  const p = play(0, 2, {});
  p.watch.touched(true, 0); p.watch.moved(0);
  p.run(1, 60, i => { p.watch.moved(i * 1000 / 60); if (i === 30) p.state.gauges = { ...GAUGES, displayedSoftPx: [50, 30, 15, 5], uncoveredPx: 0 }; });
  p.watch.touched(false, 1000);
  p.state.gauges = { ...GAUGES, displayedSoftPx: [100, 0, 0, 0], settled: true };
  p.run(60, 140);
  const [g] = p.events.filter(e => e.k === 'gesture');
  assert.ok(g, 'a gesture event');
  assert.equal(g.worst_soft_levels, 3);
  assert.equal(g.uncovered_px, 0);
  assert.equal(g.worst_gap_ms, 33);
  assert.ok(g.mean_share_2_or_more_soft > 0 && g.mean_share_2_or_more_soft < 0.2);
  assert.ok(g.ms_until_under_2_soft >= 0);
});

test('a gesture waits for the plates to settle, and a perf second holds the sums, the queue and the store', () => {
  const p = play(0, 1, {});
  p.watch.touched(true, 0);
  p.watch.touched(false, 0);
  p.run(1, 120);
  assert.equal(p.events.filter(e => e.k === 'gesture').length, 0, 'not settled: no end');
  for (let k = 0; k < 4; k++) p.spend(p.BOOK.jobs.plate, 1);
  p.spend(p.BOOK.landed[0], 3); p.spend(p.BOOK.landed[1], 1);
  const perf = p.watch.perf(2000);
  assert.deepEqual(perf.jobs, { plate: 4, ground: 0, detail: 0, readback: 0, animals: 0 });
  assert.deepEqual(perf.job_frames_to_land, [3, 1, 0, 0]);
  assert.deepEqual(perf.soft_share, [0.9, 0.1, 0, 0]);
  assert.equal(perf.ms_per_mp, 21.3);
  assert.equal(perf.store.held, 40);
  assert.equal(perf.uncovered_px, 0);
  assert.equal(perf.composed, 119);
  p.state.gauges = { ...GAUGES, settled: true };
  p.run(120, 140);
  assert.equal(p.events.filter(e => e.k === 'gesture').length, 1);
});

test('an uncovered pixel read while the map composes is the most of the second', () => {
  const p = play(0, 1, {});
  p.run(1, 30, i => { if (i === 8) p.state.gauges = { ...GAUGES, uncoveredPx: 7 }; if (i === 20) p.state.gauges = { ...GAUGES, uncoveredPx: 0 }; });
  assert.equal(p.watch.perf(1000).uncovered_px, 7);
  assert.equal(p.watch.perf(2000).uncovered_px, 0);
});

test('perf exposes the last cost window by job, plate part and work unit', () => {
  const clock = { now: 0 }, events = [], p = make({ composed: () => 0, plates: () => GAUGES }, events, clock);
  p.watch.start(0);
  p.spend(p.BOOK.jobs.plate, 2); p.spend(p.BOOK.sendMs.plate, 12);
  p.spend(p.BOOK.batch.sent, 3); p.spend(p.BOOK.units.plate, 9000);
  p.spend(p.BOOK.batch.landed, 2); p.spend(p.BOOK.batch.ms, 50); p.spend(p.BOOK.batch.late, 1);
  p.measured(p.BOOK.plateParts.ground, 2); p.measured(p.BOOK.plateParts.ground, 4);
  p.spend(p.BOOK.units.decide, 25); clock.now = 1000;
  const perf = p.watch.perf(1000);
  assert.deepEqual(perf.job_send.plate, { jobs_per_s: 2, ms_per_s: 12, mean_ms: 6 });
  assert.deepEqual(perf.job_send.ground, { jobs_per_s: 0, ms_per_s: 0, mean_ms: null });
  assert.deepEqual(perf.plate_parts.ground, { calls_per_s: 2, ms_per_s: 6, mean_ms: 3, peak_ms: 4 });
  assert.equal(perf.work_units_per_s.decide, 25);
  assert.deepEqual(perf.batches, { per_s: 3, with_plates_per_s: 2, plate_px_each: 4500, room_px: 1e5, plate_landing_ms: 25, plate_late_per_s: 1 });
});

test('a gesture reports missing plate readings after its last move', () => {
  const p = play(0, 1, {});
  p.watch.moved(0); p.run(1, 10);
  p.watch.moved(200); p.state.gauges = null;
  p.watch.frame(700);
  const [g] = p.events;
  assert.equal(g.end_reason, 'no-map');
  assert.ok(g.soft_readings > 0);
  assert.equal(g.soft_readings_after_move, 0);
  assert.equal(g.ms_until_under_2_soft, null);
});

test('a long gesture times out only after movement stops and says why', () => {
  const p = play(0, 1, {});
  p.watch.moved(0);
  p.watch.moved(19000);
  p.watch.frame(21000);
  assert.equal(p.events.length, 0);
  p.watch.frame(39001);
  assert.equal(p.events[0].end_reason, 'timeout');
  assert.equal(p.events[0].settled_after_ms, 20001);
});

test('the visible gap on resuming a stuck screen counts once without a second freeze flag', () => {
  const doc = { hidden: false };
  const DebugWatch = new Function('document', plain('debug-watch') + '\nreturn DebugWatch;')(doc);
  const events = [];
  const watch = Object.assign(Object.create(DebugWatch.prototype), {
    gaps: [], lastRaf: 1000, shownAt: 0, stuck: true, frames: 0, slow: 0, worst: 0,
    plates: { frame() {} }, marks: [], log: (kind, data) => events.push({ kind, ...data }), flag: () => assert.fail('duplicate flag'),
  });
  watch.frame(3781);
  assert.deepEqual(events, [{ kind: 'screen-resumed', stuck_ms: 2781 }]);
  watch.shownAt = 5500;
  watch.frame(5600);
  assert.deepEqual(watch.gaps, [2781]);
  assert.equal(watch.slow, 1);
  assert.equal(watch.worst, 2781);
});
