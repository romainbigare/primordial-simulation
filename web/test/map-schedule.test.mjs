// Run the map scheduler with fences that the test signals after the card falls behind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

function fixture(coastMode = 'baseline', wet = false) {
  const queue = [], commands = [];
  let peak = 0, lost = false, months = 0, uploads = 0, polls = 0;
  const gpu = {
    batch: run => run(), sample: (_label, run) => run(), tick() { polls++; }, begin() {}, lost: () => lost, behind: () => queue.filter(j => !j.done).length,
    submit() {
      const job = { commands: commands.splice(0), done: false };
      queue.push(job);
      peak = Math.max(peak, gpu.behind());
      return { landed: () => job.done, ms: () => 1 };
    },
  };
  const noop = () => {};
  class PlateDrawing {
    begun = true; decided = true; rows = 0;
    constructor(slot, at, version) { Object.assign(this, { slot, at, version }); }
  }
  const deps = {
    coastMode,
    SLOW_FENCE_MS: 100, cameraSubmitted: noop, TOUCH_SCREEN: false, PLATE_SIDE: 16, refresh: noop, focusStep: st => { st.focusSteps = (st.focusSteps ?? 0) + 1; }, releaseGenerations: noop,
    screenOf: st => ({ camera: st.camera, dpr: 2, w: 390, h: 675 }), planOld: (p, sc) => !!p?.sc && sc.camera !== p.sc.camera, planFor: st => st.plan,
    plateInView: (_g, _sc, at) => at.visible, immediatePlate: (_g, _sc, at, mirror) => mirror || at.visible, squaresInView: () => true, tileSquares: () => [],
    versionWantsFrame: () => false, seasonDue: () => false, behind: () => false,
    composeScreen: (st, _gpu, _g, sc, planned) => {
      st.composed++;
      st.dprs = [sc.dpr, planned.dpr];
      commands.push(['screen', sc.camera, st.versions.shown.id]);
    },
    clearScreen: () => commands.push('clear'), detailWaiting: () => false,
    pace: () => 1, notMade: () => [], readWindow: () => null, waterLive: () => wet,
    readClasses: st => { commands.push('readback'); gpu.submit(); st.asked.length = 0; return Promise.resolve(); },
    inHand: hand => hand, plateState: st => st, PlateDrawing, placeKey: p => p.x, plateRank: noop, spares: noop,
    drawPlate: (_st, _gpu, d, rows) => { commands.push(['plate', d.at.x]); d.rows += rows; return true; },
  };
  const source = ['pace', 'debug-screens', 'beat', 'cost', 'map-order', 'map-jobs', 'map-frame', 'map-state'].map(plain).join('\n');
  const { plates, wantsFrame, SupportOrder, MapState, Beat } = new Function(...Object.keys(deps),
    `${source}\nreturn { plates, wantsFrame, SupportOrder, MapState, Beat };`)(...Object.values(deps));
  const tiles = {
    arrivals: 0, waiting: () => true, uploadChoice: () => ({ layer: 5, visible: true }),
    upload: (_gpu, layer) => { commands.push(['ground', layer]); uploads++; return 70_000; },
  };
  const st = {
    room: MapState.prototype.room, earthDpr: MapState.prototype.earthDpr, drawnDpr: MapState.prototype.drawnDpr,
    composed: 0, landedComposition: 0, cellM: 2000, gpu, density: { landed: noop, reset: noop }, gesture: { size: 0 }, beat: new Beat(), cam: { ox: 0, oy: 0, s: 1 }, grid: {}, frames: 0, camera: 0, screenFence: null, job: null, drawing: null, dirty: true, planDue: false,
    support: new SupportOrder(), asked: [], windowAsk: null, readGeneration: 0, land: { tiles },
    plan: { queue: [], dependencies: new Map(), mirror: new Set(), visibleGround: new Set(), arrivals: 0, version: 1 },
    versions: {
      current: { id: 1 }, shown: { id: 1, look: 'layer,' }, pending: null, fade: false,
      fading() { return this.fade; },
      endFade() { if (!this.fade) return false; this.fade = false; this.shown = { id: 2, look: 'layer,' }; return true; },
      alive: () => [1], of: v => ({ id: v }),
    },
    store: { slot: () => null, take: () => 0, best: () => null, counts: () => ({ evicted: 0 }), release: noop, whole: noop, swap: noop, retire: noop },
    budget: { speculationWait: () => Infinity, speculationWake: noop, speculate: () => true, frame: noop, landed: noop, targetMs: () => 4, units: () => 16, plateRows: (drawn, left) => Math.min(16 - drawn, Math.floor(left / 16)), cellPx: () => 1, sent: (work, units) => ({ work, units }) },
    month: { running: () => true, run: () => { months++; return 0; } },
    season: { update: () => false, moving: () => false }, sharp: { moving: () => false }, live: { need: { moves: false }, toSend: () => false },
    squaresOf: () => ({}), invalidate() { this.dirty = true; },
  };
  return {
    st, queue, counts: () => ({ peak, polls, months, uploads }),
    frame(camera) { st.frames++; if (camera !== undefined) { st.camera = camera; st.dirty = true; } plates(st, gpu, st.grid); },
    wants: () => wantsFrame(st), land: () => { for (const s of queue) s.done = true; },
    lose: () => { lost = true; }, restore: () => { lost = false; MapState.prototype.resetWork.call(st, true); },
    reset: () => MapState.prototype.resetWork.call(st),
  };
}

test('delayed fences coalesce changed frames, keep polling and draw the latest camera', () => {
  const m = fixture();
  for (let i = 1; i <= 8; i++) m.frame(i);
  assert.deepEqual(m.queue.map(s => s.commands), [[['ground', 5]], [['screen', 1, 1]]]);
  assert.deepEqual(m.counts(), { peak: 2, polls: 8, months: 8, uploads: 1 });
  assert.equal(m.wants(), true);
  m.land();
  m.frame();
  assert.deepEqual(m.queue.slice(2).map(s => s.commands), [[['ground', 5]], [['screen', 8, 1]]]);
  for (let i = 9; i < 20; i++) { m.land(); m.frame(i); }
  assert.equal(m.counts().peak, 2);
  assert.equal(m.counts().uploads, 13, 'uploads progress during continuous camera changes');
});

test('a fade can finish while the card is busy and still submits its final version', () => {
  const m = fixture();
  m.frame(1);
  m.st.versions.fade = true;
  m.frame();
  assert.equal(m.st.versions.shown.id, 2);
  assert.equal(m.queue.length, 2);
  m.land();
  m.frame();
  assert.deepEqual(m.queue.at(-1).commands, [['screen', 1, 2]]);
});

test('world replacement retains occupied slots and context restoration drops them and redraws', () => {
  const m = fixture();
  m.frame(1);
  m.st.job.whole.push({ slot: 0, version: 1, at: { x: 5 } });
  m.st.drawing = { slot: 0 };
  const replies = [];
  m.st.asked.push(result => replies.push(result));
  m.reset();
  assert.deepEqual(replies, [null]);
  assert.equal(m.st.asked.length, 0);
  assert.deepEqual(m.st.job.whole, []);
  assert.equal(m.st.drawing, null);
  assert.ok(m.st.screenFence && m.st.job);
  m.frame(2);
  assert.equal(m.queue.length, 2);
  m.lose();
  m.frame(3);
  assert.equal(m.queue.length, 2);
  assert.equal(m.counts().months, 3);
  m.land();
  m.restore();
  assert.equal(m.st.screenFence, null);
  assert.equal(m.st.job, null);
  m.frame();
  assert.deepEqual(m.queue.at(-1).commands, [['screen', 3, 1]]);
});

test('a read then a ready visible plate take precedence over a ground backlog', async () => {
  const m = fixture();
  const entry = (x, visible) => ({ ready: true, held: false, at: { x, visible }, version: 1 });
  m.st.plan.queue.push(entry(40, false), entry(5, true));
  m.st.asked.push(() => {});
  m.frame(1);
  assert.deepEqual(m.queue[0].commands, ['readback']);
  await Promise.resolve();
  m.land();
  m.frame(2);
  assert.deepEqual(m.queue[2].commands, [['plate', 5]]);
  assert.equal(m.counts().uploads, 0);
});

test('a version can draw a ready root while its visible refinement is waiting', () => {
  const m = fixture();
  m.st.plan.mirror.add(2);
  m.st.plan.queue.push({ ready: false, at: { x: 5, visible: true }, version: 1 }, { ready: true, at: { x: 2 }, version: 1 });
  m.frame(1);
  assert.deepEqual(m.queue[0].commands, [['plate', 2]]);
});

test('sustained urgent requests still admit other waiting work', () => {
  const order = fixture().st.support, jobs = [];
  for (let i = 0; i < 18; i++) {
    jobs.push(order.send([{ kind: 'readback', priority: 0 }, { kind: 'ground', priority: 2 }, { kind: 'detail', priority: 5 }], kind => kind));
  }
  assert.deepEqual(jobs.slice(0, 6), Array(6).fill('readback'));
  assert.deepEqual(jobs.slice(6, 8), ['ground', 'detail']);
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

test('offscreen uploads only replan, but temporary camera movement and its return both submit', () => {
  const m = fixture();
  m.st.land.tiles.uploadChoice = () => ({ layer: 5, visible: false });
  const screens = () => m.queue.filter(q => q.commands[0]?.[0] === 'screen').length;
  m.frame(); m.land(); m.frame();
  assert.equal(screens(), 1);
  m.st.cam.ox = 3;
  m.land(); m.frame();
  assert.equal(screens(), 2);
  m.st.cam.ox = 0;
  m.land(); m.frame();
  assert.equal(screens(), 3);
});

test('a long fence wakes a blocked map once and leaves gestures and month work immediate', async () => {
  const m = fixture();
  let resolve, wakes = 0;
  const done = new Promise(accept => { resolve = accept; });
  m.st.scheduleFrame = () => wakes++;
  m.st.screenFence = { ms: () => 500, done: () => done };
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

test('a slow screen keeps its canvas until landing, then presents at reduced density with full detail and restores at rest', () => {
  const m = fixture(), st = m.st;
  const Density = new Function('RENDER_FRAME_MS', plain('screen-density') + '\nreturn ScreenDensity;')(1000 / 60);
  st.gpuCv = { width: 780, height: 1350 };
  st.density = new Density();
  st.land = null;
  st.gesture.size = 1;
  m.frame(1);
  for (let i = 0; i < 4; i++) st.density.landed(45);
  m.frame(2);
  assert.equal(st.gpuCv.width, 780);
  m.land(); m.frame();
  assert.equal(st.gpuCv.width, 585);
  assert.deepEqual(st.dprs, [1.5, 2]);
  st.gesture.size = 0;
  m.land(); m.frame();
  assert.deepEqual(st.dprs, [2, 2]);
  assert.equal(st.gpuCv.width, 780);
  m.land(); m.frame();
  assert.equal(m.queue.length, 3, 'no further idle draws');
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

test('continuous terrain frames cannot keep cancelling a due animation beat', () => {
  let now = 0, beats = 0;
  const doc = { hidden: false }, schedule = { cancel() {}, after() {} };
  const { Ticks, betweenSoon } = new Function('performance', 'document', 'schedule',
    plain('ticks') + '\n' + plain('map-clock') + '\nreturn { Ticks, betweenSoon };')({ now: () => now }, doc, schedule);
  const st = { budget: { speculationWait: () => Infinity }, versions: { pending: true }, live: { dueIn: () => Infinity }, beat: { pace: { resumeIn: () => Infinity } },
    ticks: new Ticks([{ fps: () => 10, wants: () => true, run: () => beats++ }]) };
  for (; now < 1000; now += 16) betweenSoon(st);
  assert.equal(beats, 9);
  doc.hidden = true;
  for (; now < 2000; now += 16) betweenSoon(st);
  assert.equal(beats, 9);
});

test('live Earth keeps a native display grid during gestures independently of plate planning density', () => {
  const m = fixture(), st = m.st;
  st.gpuCv = { width: 780, height: 1350 };
  st.dpr = () => 3;
  st.gesture.size = 2;
  st.versions.shown.look = 'earth,,0';
  st.density.dpr = () => 1.25;
  m.frame(1);
  assert.deepEqual(st.dprs, [3, 2]);
  assert.deepEqual([st.gpuCv.width, st.gpuCv.height], [1170, 2025]);
});

test('the display control caps only Earth output and leaves the device and plate plan unchanged', () => {
  for (const dpr of [1, 2, 3]) {
    const m = fixture('scale'), st = m.st;
    st.gpuCv = { width: 0, height: 0 };
    st.dpr = () => dpr;
    st.versions.shown.look = 'earth,,0';
    m.frame(1);
    assert.deepEqual(st.dprs, [Math.min(2, dpr), 2]);
    assert.equal(st.dpr(), dpr);
  }
});

test('a pending version gets its missing terrain before another visible refinement', () => {
  const m = fixture();
  m.st.land.tiles.uploadChoice = () => ({ layer: 3, visible: true, urgent: true });
  m.st.plan.queue.push({ ready: true, at: { x: 5, visible: true }, version: 1 });
  m.frame(1);
  assert.deepEqual(m.queue[0].commands, [['ground', 3]]);
});

test('two visible uploads can share one fence within a sufficient ground budget', () => {
  const m = fixture();
  m.st.budget.units = () => 140000;
  m.st.budget.targetMs = () => Infinity;
  m.st.land.tiles.uploadChoice = () => ({ layer: 5 + m.counts().uploads, visible: true });
  m.frame(1);
  assert.deepEqual(m.queue[0].commands, [['ground', 5], ['ground', 6]]);
  assert.equal(m.st.job.cost.units, 140000);
  assert.equal(m.queue.length, 2);
});

test('a larger upload allowance admits a third visible tile and stops at background work', () => {
  const m = fixture();
  m.st.budget.units = () => 350000;
  m.st.budget.targetMs = () => Infinity;
  m.st.land.tiles.uploadChoice = () => ({ layer: m.counts().uploads, visible: m.counts().uploads < 3 });
  m.frame(1);
  assert.deepEqual(m.queue[0].commands, [['ground', 0], ['ground', 1], ['ground', 2]]);
  assert.equal(m.st.job.cost.units, 210000);
});

test('a full plate does not start another for a one-row remainder', () => {
  const m = fixture();
  m.st.budget.units = () => 16 * 17;
  m.st.budget.targetMs = () => Infinity;
  for (const x of [1, 2]) m.st.plan.queue.push({ ready: true, at: { x, visible: true }, version: 1 });
  m.frame(1);
  assert.deepEqual(m.queue[0].commands, [['plate', 1]]);
  assert.equal(m.st.drawing, null);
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
  st.screenFence = {};
  resize(st);
  assert.deepEqual(st.gpuCv, { width: 1170, height: 2532 });
  assert.deepEqual([st.cv.width, st.cv.height], [1170, 2025]);
  st.arrays = { slots: 248 };
  assert.deepEqual(st.room(), { w: 780, h: 1350, slots: 248 });
});

test('a focus level change retargets pending terrain without camera motion or arrivals', () => {
  let plans = 0;
  const replan = new Function('planOld', 'mirrorOf', 'placeKey', 'planFor', plain('map-frame') + '\nreturn replan;')(
    () => false, (_, field) => field, p => p.x,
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

test('terrain budgets know whether a screen follows, including continuous camera changes', () => {
  for (const kind of ['ground', 'plate']) {
    const m = fixture(), pending = [];
    m.st.budget.units = (work, _pace, screen) => { if (work === kind) pending.push(screen); return 256; };
    if (kind === 'plate') {
      m.st.land.tiles.uploadChoice = () => null;
      m.st.plan.queue.push({ ready: true, at: { x: 1, visible: true }, version: 1 });
    }
    m.frame(1);
    assert.equal(pending[0], true);
    m.land(); m.frame(2);
    assert.equal(pending[1], true);
    if (m.st.job) { m.st.job.visible = false; for (const p of m.st.job.whole) p.at.visible = false; }
    m.st.land.tiles.uploadChoice = () => kind === 'ground' ? { layer: 5, visible: false } : null;
    m.land(); m.st.dirty = false; m.frame();
    assert.equal(pending[2], false);
  }
});

test('an indivisible ground tile above the shared budget still reaches the screen', () => {
  const m = fixture(), tileBytes = 1362400;
  m.st.budget.units = () => 500000;
  m.st.land.tiles.upload = () => tileBytes;
  m.frame(1);
  assert.equal(m.st.job.cost.units, tileBytes);
  assert.equal(m.queue.length, 2);
  assert.equal(m.queue[1].commands[0][0], 'screen');
});
