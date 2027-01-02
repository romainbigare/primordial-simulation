// Run the map's scheduler, one batch in flight, with fences that the test signals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

function fixture(coastMode = 'baseline', wet = false) {
  const queue = [], commands = [];
  let submitMs = 0, peak = 0, lost = false, months = 0, uploads = 0, polls = 0, layers = 0, cells = 0;
  const samples = [];
  const gpu = {
    sample: (_label, run) => run(), tick() { polls++; }, begin() {}, lost: () => lost, behind: () => queue.filter(j => !j.done).length,
    submit() {
      for (const until = performance.now() + submitMs; performance.now() < until;);
      const job = { commands: commands.splice(0), done: false };
      queue.push(job);
      peak = Math.max(peak, gpu.behind());
      return { landed: () => job.done, ms: () => 1 };
    },
  };
  const noop = () => {};
  let partial = null;
  class PlateDrawing {
    begun = true; decided = true; rows = 0; part = [0, 0, 16, 16];
    constructor(slot, at, version) { Object.assign(this, { slot, at, version }); partial?.(this); }
  }
  const deps = {
    coastMode,
    SLOW_FENCE_MS: 100, cameraSubmitted: noop, TOUCH_SCREEN: false, PLATE_SIDE: 16, refresh: noop, focusStep: st => { st.focusSteps = (st.focusSteps ?? 0) + 1; }, releaseGenerations: noop,
    screenOf: st => ({ camera: st.camera, dpr: st.drawnDpr(), w: 390, h: 675 }), planOld: (p, sc) => !!p?.sc && sc.camera !== p.sc.camera, planFor: st => st.plan,
    plateInView: (_g, _sc, at) => at.visible, immediatePlate: (_g, _sc, at, mirror) => mirror || at.visible, squaresInView: () => true, tileSquares: () => [],
    versionWantsFrame: () => false, seasonDue: () => false, behind: () => false,
    composeScreen: (st, _gpu, _g, sc) => {
      st.composed++;
      st.screenDpr = sc.dpr;
      commands.push(['screen', sc.camera, st.versions.shown.id]);
    },
    clearScreen: () => commands.push('clear'), detailWaiting: () => layers > 0,
    detailUpload: () => (layers > 0 ? (layers--, commands.push('detail'), 1000) : 0),
    pace: () => 1, moving: () => false, momentOf: noop, squaresRank: noop, startPlate: (_st, _gpu, d) => (d.begun = true), decidePlate: () => 0, notMade: () => [], readWindow: () => null, waterLive: () => wet,
    readClasses: st => { commands.push('readback'); st.asked.length = 0; return Promise.resolve(); },
    inHand: hand => hand, plateState: st => st, PlateDrawing, placeKey: p => p.x, plateRank: noop, spares: noop, lacking: () => ({ soft: 0, far: 0 }), between: { epoch: 0 }, monthTurn: sharp => sharp,
    drawPlate: (_st, _gpu, d, rows) => { commands.push(['plate', d.at.x]); d.rows += rows; return true; },
  };
  const source = ['pace', 'debug-screens', 'beat', 'trace', 'cost', 'batch-log', 'deciding', 'job-budget', 'map-jobs', 'map-frame', 'map-surface', 'map-state'].map(plain).join('\n');
  const { plates, wantsFrame, MapState, Beat } = new Function(...Object.keys(deps),
    `${source}\nreturn { plates, wantsFrame, MapState, Beat };`)(...Object.values(deps));
  const tiles = {
    arrivals: 0, waiting: () => true, uploadChoice: () => ({ layer: 5, visible: true }),
    upload: (_gpu, layer) => { commands.push(['ground', layer]); uploads++; return 70_000; },
    delivery: { builtPlate: noop },
  };
  const st = {
    room: MapState.prototype.room, drawnDpr: MapState.prototype.drawnDpr, dpr: () => 2,
    composed: 0, landedComposition: 0, cellM: 2000, gpu, gesture: { size: 0 }, beat: new Beat(), cam: { ox: 0, oy: 0, s: 1 }, grid: {}, frames: 0, camera: 0, sent: null, drawing: null, dirty: true, planDue: false,
    asked: [], windowAsk: null, readGeneration: 0, land: { tiles }, look: { mode: 'layer' }, cv: { clientWidth: 390, clientHeight: 675 },
    plan: { queue: [], dependencies: new Map(), mirror: new Set(), visibleGround: new Set(), arrivals: 0, version: 1 },
    versions: {
      current: { id: 1 }, shown: { id: 1, look: 'layer,' }, pending: null, fade: false, waited: () => 0,
      fading() { return this.fade; },
      endFade() { if (!this.fade) return false; this.fade = false; this.shown = { id: 2, look: 'layer,' }; return true; },
      alive: () => [1], of: v => ({ id: v }),
    },
    store: { slot: () => ({}), take: () => 0, best: () => null, counts: () => ({ evicted: 0 }), release: noop, whole: noop, swap: noop, retire: noop },
    budget: { holds: () => 16 * 16, least: () => 0, targetMs: () => 0, landingMs: () => 25, frameMs: () => 25, landed: (...sample) => { samples.push(sample); return false; } },
    month: { running: () => true, run: () => { months++; return 0; } },
    season: { update: () => false, moving: () => false }, sharp: { moving: () => false }, live: { drawn: new Set(), need: { moves: false }, toSend: () => false, upload: () => 0, budget: { landed() {} } },
    squaresOf: () => ({}), invalidate() { this.dirty = true; },
  };
  return {
    st, queue, samples, counts: () => ({ peak, polls, months, uploads }), detail: n => { layers = n; },
    frame(camera) { st.frames++; if (camera !== undefined) { st.camera = camera; st.dirty = true; } plates(st, gpu, st.grid); },
    wants: () => wantsFrame(st), land: () => { for (const s of queue) s.done = true; },
    lose: () => { lost = true; }, restore: () => { lost = false; MapState.prototype.resetWork.call(st, true); },
    reset: () => MapState.prototype.resetWork.call(st), partial: f => { partial = f; }, waitInSubmit: ms => { submitMs = ms; },
  };
}

test('one batch is in flight: it holds the uploads and the screen behind one fence, and the next waits for it', () => {
  const m = fixture();
  for (let i = 1; i <= 8; i++) m.frame(i);
  assert.deepEqual(m.queue.map(s => s.commands), [[['ground', 5], ['screen', 1, 1]]]);
  assert.deepEqual(m.counts(), { peak: 1, polls: 8, months: 8, uploads: 1 });
  assert.equal(m.wants(), true);
  m.land();
  m.frame();
  assert.deepEqual(m.queue[1].commands, [['ground', 5], ['screen', 8, 1]], 'the latest camera');
  for (let i = 9; i < 20; i++) { m.land(); m.frame(i); }
  assert.equal(m.counts().peak, 1);
  assert.equal(m.counts().uploads, 13, 'uploads progress during continuous camera changes');
});

test('a fade can finish while the card is busy and still submits its final version', () => {
  const m = fixture();
  m.frame(1);
  m.st.versions.fade = true;
  m.frame();
  assert.equal(m.st.versions.shown.id, 2);
  assert.equal(m.queue.length, 1);
  m.land();
  m.frame();
  assert.deepEqual(m.queue.at(-1).commands.at(-1), ['screen', 1, 2]);
});

test('world replacement keeps the batch in flight without its plates and context restoration drops it and redraws', () => {
  const m = fixture();
  m.frame(1);
  m.st.sent.whole.push({ slot: 0, version: 1, at: { x: 5 } });
  m.st.sent.px = 256;
  m.st.drawing = { slot: 0 };
  const replies = [];
  m.st.asked.push(result => replies.push(result));
  m.reset();
  assert.deepEqual(replies, [null]);
  assert.equal(m.st.asked.length, 0);
  assert.deepEqual([m.st.sent.whole, m.st.sent.px], [[], 0]);
  assert.equal(m.st.drawing, null);
  m.frame(2);
  assert.equal(m.queue.length, 1);
  m.lose();
  m.frame(3);
  assert.equal(m.queue.length, 1);
  assert.equal(m.counts().months, 3);
  m.land();
  m.restore();
  assert.equal(m.st.sent, null);
  m.frame();
  assert.deepEqual(m.queue.at(-1).commands.at(-1), ['screen', 3, 1]);
});

test('a plate shows once its batch is seen landed, and the card\'s time goes to the budget with what it held', () => {
  const m = fixture(), whole = [];
  m.st.store.whole = slot => whole.push(slot);
  m.st.store.slot = () => ({ version: 1, at: { x: 5 } });
  m.st.land.tiles.uploadChoice = () => null;
  m.st.plan.queue.push({ ready: true, held: false, at: { x: 5, visible: true }, version: 1 });
  m.frame(1);
  assert.deepEqual(m.queue[0].commands, [['plate', 5], ['screen', 1, 1]]);
  assert.deepEqual([m.st.sent.px, m.st.sent.whole.length, m.samples.length, whole.length], [256, 1, 0, 0]);
  m.st.plan.queue.length = 0;
  m.land();
  m.frame(2);
  assert.deepEqual(whole, [0]);
  assert.equal(m.samples[0][0], 256);
  assert.equal(m.samples[0][2], 25);
});

test('a batch holds a piece of every upload that waits and the plates, whatever goes with them', () => {
  const m = fixture();
  m.st.live = { drawn: new Set(), need: { moves: false }, toSend: () => true, upload: () => 500, budget: { landed() {} } };
  m.detail(3);
  m.st.plan.queue.push({ ready: true, held: false, at: { x: 5, visible: true }, version: 1 });
  m.frame(1);
  assert.deepEqual(m.queue[0].commands, [['ground', 5], 'detail', ['plate', 5], ['screen', 1, 1]]);
  assert.deepEqual(m.st.sent.kinds, ['ground', 'detail', 'animals', 'plate']);
});

test('the page\'s thread waiting in the submit waits for the card: the budget is not told it as the thread\'s own time', () => {
  const m = fixture();
  m.waitInSubmit(60);
  m.frame(1);
  m.land();
  m.frame(2);
  const [, ms, , thread] = m.samples[0];
  assert.ok(ms >= 60, `${ms} ms to land`);
  assert.ok(thread < ms / 2, `${thread} ms of the thread's own`);
});

test('the uploads go on while the thread\'s time for a step lasts', () => {
  const m = fixture();
  let tiles = 3;
  m.st.budget.targetMs = () => Infinity;
  m.st.land.tiles.uploadChoice = () => (tiles > 0 ? { layer: tiles--, visible: true } : null);
  m.detail(2);
  m.frame(1);
  assert.deepEqual(m.queue[0].commands.slice(0, -1), [['ground', 3], 'detail', ['ground', 2], 'detail', ['ground', 1]]);
});

test('a ready plate in view goes before one ahead of it, and a read asked for goes with the batch', async () => {
  const m = fixture();
  const entry = (x, visible) => ({ ready: true, held: false, at: { x, visible }, version: 1 });
  m.st.budget.room = 16 * 16;
  m.st.land.tiles.uploadChoice = () => null;
  m.st.plan.queue.push(entry(40, false), entry(5, true));
  m.st.asked.push(() => {});
  m.frame(1);
  assert.deepEqual(m.queue[0].commands, ['readback', ['plate', 5], ['screen', 1, 1]]);
});

test('a version can draw a ready root while its visible finer plate is waiting', () => {
  const m = fixture();
  m.st.land.tiles.uploadChoice = () => null;
  m.st.plan.mirror.add(2);
  m.st.plan.queue.push({ ready: false, at: { x: 5, visible: true }, version: 1 }, { ready: true, at: { x: 2 }, version: 1 });
  m.frame(1);
  assert.deepEqual(m.queue[0].commands[0], ['plate', 2]);
});

test('a full plate does not start another for a few rows of room', () => {
  const m = fixture();
  m.st.budget.room = 16 * 17;
  m.st.budget.targetMs = () => Infinity;
  m.st.land.tiles.uploadChoice = () => null;
  for (const x of [1, 2]) m.st.plan.queue.push({ ready: true, at: { x, visible: true }, version: 1 });
  m.frame(1);
  assert.deepEqual(m.queue[0].commands.slice(0, -1), [['plate', 1]]);
  assert.equal(m.st.drawing, null);
});

test('uploads out of view only replan, but temporary camera movement and its return both submit', () => {
  const m = fixture();
  m.st.land.tiles.uploadChoice = () => ({ layer: 5, visible: false });
  const screens = () => m.queue.filter(q => q.commands.some(c => c[0] === 'screen')).length;
  m.frame(); m.land(); m.frame();
  assert.equal(screens(), 1);
  m.st.cam.ox = 3;
  m.land(); m.frame();
  assert.equal(screens(), 2);
  m.st.cam.ox = 0;
  m.land(); m.frame();
  assert.equal(screens(), 3);
});

test('continuous terrain frames cannot keep cancelling a due animation beat', () => {
  let now = 0, beats = 0;
  const doc = { hidden: false }, schedule = { cancel() {}, after() {} };
  const { Ticks, betweenSoon } = new Function('performance', 'document', 'schedule',
    plain('ticks') + '\n' + plain('map-clock') + '\nreturn { Ticks, betweenSoon };')({ now: () => now }, doc, schedule);
  const st = { versions: { pending: true }, live: { dueIn: () => Infinity }, beat: { pace: { resumeIn: () => Infinity } },
    ticks: new Ticks([{ fps: () => 10, wants: () => true, run: () => beats++ }]) };
  for (; now < 1000; now += 16) betweenSoon(st);
  assert.equal(beats, 9);
  doc.hidden = true;
  for (; now < 2000; now += 16) betweenSoon(st);
  assert.equal(beats, 9);
});

test('a long fence wakes a blocked map once and leaves gestures and month work immediate', async () => {
  const m = fixture();
  let resolve, wakes = 0;
  const done = new Promise(accept => { resolve = accept; });
  m.st.scheduleFrame = () => wakes++;
  m.st.sent = { fence: { ms: () => 500, done: () => done }, kinds: [] };
  assert.equal(m.wants(), true);
  m.st.month.running = () => false;
  assert.equal(m.wants(), false);
  assert.equal(m.wants(), false);
  m.st.gesture.size = 1;
  assert.equal(m.wants(), true);
  resolve();
  await done;
  assert.equal(wakes, 1);
});

test('unchanged polling frames reuse focus until residency, motion or the camera changes', () => {
  const m = fixture(), st = m.st;
  st.sharp.field = {};
  st.store.revision = 0;
  st.plan.sc = { camera: 1 };
  m.frame(1);
  for (let i = 0; i < 100; i++) m.frame();
  assert.equal(st.focusSteps, 1);
  st.store.revision++;
  m.frame();
  m.frame(2);
  st.plan.sc.camera = 2;
  st.sharp.moving = () => true;
  m.frame();
  assert.equal(st.focusSteps, 4);
});

test('the canvas and the screen are of the plan\'s one density, and the canvas is resized only in the frame that draws it', () => {
  for (const [dpr, drawn] of [[1, 1], [2, 2], [3, 2]]) {
    const m = fixture(), st = m.st;
    st.gpuCv = { width: 1, height: 1 };
    st.dpr = () => dpr;
    st.versions.shown.look = 'earth,,0';
    st.sent = { fence: { landed: () => false, ms: () => 1 }, kinds: [] };
    m.frame(1);
    assert.deepEqual(st.gpuCv, { width: 1, height: 1 }, 'the screen before has not landed');
    st.sent = null;
    m.frame(2);
    assert.equal(st.screenDpr, drawn);
    assert.deepEqual(st.gpuCv, { width: 390 * drawn, height: 675 * drawn });
  }
});

test('water gets one pressure reading per completed screen, even with repeated polls', () => {
  const m = fixture('baseline', true), samples = [];
  m.st.beat.visible.add(1);
  m.st.beat.pace.pressure = (_now, ...sample) => samples.push(sample);
  m.frame(1);
  m.frame(2);
  m.frame(3);
  assert.equal(samples.length, 0);
  m.land();
  m.frame(4);
  assert.equal(samples.length, 1);
  assert.deepEqual(samples[0].slice(0, 4), [true, 1, 1, 2000]);
  assert.ok(Number.isFinite(samples[0][4]) && samples[0][4] >= 0);
  assert.equal(m.st.landedComposition, 1);
  assert.equal(m.st.composed, 2);
});

test('a viewport change keeps the pending screen intact and the overlay at device density', () => {
  const { st } = fixture();
  const resize = new Function(plain('map-camera') + '\nreturn resize;')();
  st.cv = { clientWidth: 390, clientHeight: 675 };
  st.dpr = () => 3;
  st.gpuCv = { width: 1170, height: 2532 };
  st.sent = { screen: true };
  resize(st);
  assert.deepEqual(st.gpuCv, { width: 1170, height: 2532 });
  assert.deepEqual([st.cv.width, st.cv.height], [1170, 2025]);
  st.arrays = { slots: 248 };
  assert.deepEqual(st.room(), { w: 780, h: 1350, slots: 248, oblique: undefined });
});

test('a focus level change retargets pending terrain without camera motion or arrivals', () => {
  let plans = 0;
  const replan = new Function('planOld', 'pendingMirror', 'placeKey', 'planFor', plain('map-frame') + '\nreturn replan;')(
    () => false, st => st.sharp.field, p => p.x,
    st => { plans++; return { ...st.plan, mirror: new Set(st.sharp.field.map(p => p.x)) }; });
  const st = { plan: { version: 2, arrivals: 0, mirror: new Set([0, 1]) },
    versions: { shown: { id: 1 }, pending: { id: 2 }, current: { id: 2 } }, sharp: { field: [] } };
  for (const x of [1, 1, 2, 2, 2]) {
    st.sharp.field = [{ x: 0 }, { x }];
    replan(st, {}, {});
    assert.deepEqual(st.plan.mirror, new Set([0, x]));
  }
  assert.equal(plans, 1);
});
test('failed or obsolete class reads settle every caller', async () => {
  const errors = [];
  const read = new Function('BIND', 'reportError', `${plain('map-readback')}\nreturn readClasses;`)({}, error => errors.push(error));
  const accepted = [], st = { w: 1, h: 1, readGeneration: 0, asked: [c => accepted.push(c)] };
  const gpu = { texture: () => ({ w: 1, h: 1 }), pass: () => ({ draw() {}, end() {} }), read: () => Promise.reject(new Error('lost read')) };
  await read(st, gpu, { binds: () => ({}) });
  assert.deepEqual(accepted, [null]);
  assert.equal(errors.length, 1);
  st.asked.push(c => accepted.push(c));
  gpu.read = () => Promise.resolve(Uint8Array.of(2, 0, 0, 255));
  const pending = read(st, gpu, { binds: () => ({}) });
  st.readGeneration++;
  await pending;
  assert.deepEqual(accepted, [null, null]);
  assert.deepEqual(st.asked, []);
});

test('a plate begun as a copy draws its part alone, and the room counts that part and the copy', () => {
  const m = fixture('baseline', false), begun = [];
  const at = { x: 3, visible: true };
  m.st.drawing = null;
  m.st.plan.queue = [{ at, version: 1, held: false, ready: true, aside: false }];
  m.st.store.take = () => 0;
  m.st.budget.holds = () => 100 * 16;
  m.st.plan.dependencies = new Map();
  m.partial(d => { d.begun = false; d.part = [0, 0, 4, 6]; d.copied = true; begun.push(d); });
  m.frame(1);
  assert.equal(begun.length, 1);
  assert.equal(m.queue[0].commands.filter(c => c[0] === 'plate').length, 1);
  assert.equal(m.st.sent.px, 16 * 16 + 4 * 6, 'the copy and the part');
  assert.deepEqual(m.st.sent.whole, [{ slot: 0, at, version: 1 }]);
});
