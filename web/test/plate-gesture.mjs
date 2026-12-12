// The scripted gestures of the plates' streaming (docs: the plan's 5.1): a fake renderer that finishes `P` megapixels a
// frame and a fake ground that answers after `G` frames, driven by the page's own pure logic (grid, choice, store, queue,
// budget) as the frame of the page drives it: land the job that finished, choose what the screen shows, assert, send the
// next job. Run it by itself for the table: `node test/plate-gesture.mjs` (after `npx tsc -p .`).
import { P, worldOf } from './plate-kit.mjs';

/** Share of the map's area on screen below which a level counts as absent (rounding of the areas). */
const NO_AREA = 1e-6;
/** Frames after rest by which at most one level may be soft (0.5 s). */
const REST_CHECK_FRAMES = 30;
/** Frames a second; slots of the plate arrays; drawn pixels a css pixel (a phone at dpr 3 draws at 2). */
const FPS = 60, SLOTS = 256, DRAWN_DPR = 2;
/** Frames the ground takes to answer; the farthest a mark reaches past a plate, m; frames the view rests before the script
 * starts; frames a world change fades over; frames after the last move that still count as moving (150 ms). */
const GROUND_FRAMES = 4, REACH_M = 20, WARM_FRAMES = 150, FADE_FRAMES = 30, MOVE_REST_FRAMES = 9;
/** Slots the base takes (depths 0 to 2 of a map one plate holds: 1 + 4 + 16), and slots kept free for the plates in hand. */
const BASE_PLATES = 21, SLACK_SLOTS = 8;
/** The phone's screen, css px, and the squares' scale at the closest zoom the script goes to, css px a square (0.02 m a css
 * pixel of a 2000 m square). */
const PHONE = { w: 390, h: 844 }, CLOSE = 100000;
/** A pinch takes 1.2 s; a fling goes along this direction (not along an axis, so plates of both rows and columns come in);
 * the pan over a globe's seam is at 3000 css px a square (0.7 m a pixel), about the middle of the island's rows. */
const PINCH_FRAMES = Math.round(1.2 * FPS), FLING = [0.92, 0.39], SEAM_S = 3000;
/** The frame of a gesture at which the rotation, the world change and the lost context happen, in the middle of a pan. */
const ROTATE_AT = 15, WORLD_CHANGE_AT = 20, LOST_AT = 30;
const VERSION_KEY = 2 ** 30;
const key = (version, p) => version * VERSION_KEY + P.keyOf(p.depth, p.x, p.y);
const smooth = t => { const u = Math.min(Math.max(t, 0), 1); return u * u * (3 - 2 * u); };

/** One run of a scenario at `mp` megapixels a frame the renderer finishes, on a map of `size` squares. */
class Run {
  constructor(size, globe, mp) {
    this.g = worldOf(size, 1);
    this.mp = mp; this.globe = globe;
    this.frame = 0; this.shown = 1; this.pending = null; this.old = null; this.fade = 0;
    this.pins = new Set(); this.busy = new Set();
    this.store = new P.PlateStore(SLOTS, s => this.pins.has(key(s.version, s.at)) || this.busy.has(key(s.version, s.at)) || (s.version >= this.shown && P.isBase(this.g, s.at)));
    this.budget = new P.PlateBudget();
    this.ground = new Map(); this.job = null; this.cur = null; this.lastMove = -1e9;
    this.violations = []; this.rec = []; this.veil = 0; this.jobs = 0; 
  }

  groundReady(t) { return t.depth < this.g.meta.depths[0] + P.BASE_DEPTHS || (this.ground.has(P.keyOf(t.depth, t.x, t.y)) && this.ground.get(P.keyOf(t.depth, t.x, t.y)) + GROUND_FRAMES <= this.frame); }
  ready(p) { return P.groundUnder(this.g, p, REACH_M).every(t => this.groundReady(t)); }
  askGround(p) { for (const t of P.groundUnder(this.g, p, REACH_M)) if (!this.ground.has(P.keyOf(t.depth, t.x, t.y))) this.ground.set(P.keyOf(t.depth, t.x, t.y), this.frame); }
  fail(what) { if (this.violations.length < 5) this.violations.push(`frame ${this.frame}: ${what}`); }

  screenOf(pose) {
    const cam = { s: pose.s, ox: pose.w / 2 - pose.cx * pose.s, oy: pose.h / 2 - pose.cy * pose.s };
    return { cam, w: pose.w, h: pose.h, dpr: DRAWN_DPR, copies: P.copiesOf(this.g, cam, pose.w, this.globe), wrap: this.globe };
  }

  /** The frame: the job that finished lands, the screen is chosen and checked, then the next job is sent. */
  step(sc, motion, record) {
    this.frame++;
    if (this.job && this.job.land <= this.frame) { this.budget.landed(this.frame); for (const [version, slot] of this.job.done) { this.store.whole(slot); this.busy.delete(key(version, this.store.slot(slot).at)); } this.job = null; }
    const live = this.old === null ? [this.shown, this.pending] : [this.shown, this.old];
    this.pins.clear();
    for (const v of live) if (v !== null) for (const p of P.pyramid(this.g, sc)) this.pins.add(key(v, p));
    if (this.pending !== null && this.commits(sc)) { this.old = this.shown; this.shown = this.pending; this.pending = null; this.fade = FADE_FRAMES; }
    this.check(sc, record);
    if (this.fade > 0 && --this.fade === 0) { this.store.retire(this.shown); this.old = null; }
    const moving = Math.abs(motion.vx) + Math.abs(motion.vy) + Math.abs(motion.zoom) > 0;
    if (moving) this.lastMove = this.frame;
    if (!this.job) this.send(sc, motion, this.frame - this.lastMove <= MOVE_REST_FRAMES);
  }

  /** The new version shows when every cell has a source of it at most one level too soft. */
  commits(sc) {
    const c = P.cover(this.g, sc, P.choose(this.g, sc, p => this.store.best(p, this.pending)));
    return c.uncoveredPx === 0 && c.softPx[2] + c.softPx[3] === 0;
  }

  /** Cover, versions and slots of the frame, asserted; the softness recorded. */
  check(sc, record) {
    const { g, store } = this, root = P.cellsInView(g, sc, g.meta.depths[0]);
    if (!root.every(p => store.best(p, this.shown) !== null)) { if (record) this.veil++; return; }
    const allowed = new Set(this.old === null ? [this.shown] : [this.shown, this.old]);
    let soft = [0, 0, 0, 0];
    for (const v of allowed) {
      const cells = P.choose(g, sc, p => store.best(p, v)), c = P.cover(g, sc, cells);
      if (c.uncoveredPx !== 0) this.fail(`uncovered ${c.uncoveredPx} px of version ${v}`);
      if (v === this.shown) soft = c.softPx;
      for (const cell of cells) for (const [src, asked, used] of [[cell.fine, cell.at, cell.mix < 1], [cell.coarse, P.parentOf(cell.at), cell.mix > 0]]) {
        if (!used) continue;
        const slot = store.slot(src.slot), want = P.ancestorAt(asked, asked.depth - src.soft);
        if (!slot || !slot.whole || slot.version !== v || key(v, slot.at) !== key(v, want)) this.fail(`a source names slot ${src.slot}, which does not hold its plate of version ${v}`);
        else store.touch(src.slot, this.frame);
      }
    }
    const area = soft.reduce((a, b) => a + b, 0);
    if (record) this.rec.push({ frame: this.frame, soft: soft.map(a => a / area) });
  }

  /** The next job: the rest of the plate in hand, then the plates wanted in order, as many rows as the budget allows. */
  send(sc, motion, moving) {
    const { g, store } = this, has = v => p => store.best(p, v) !== null;
    const room = Math.floor((SLOTS - BASE_PLATES - SLACK_SLOTS) / (this.pending === null ? 1 : 2));
    let list = P.wants(g, sc, motion, has(this.shown), p => this.ready(p), [], room).map(w => ({ ...w, version: this.shown }));
    if (this.pending !== null) list = [...list.filter(w => w.why === 'cover'), ...P.wants(g, sc, motion, has(this.pending), p => this.ready(p), [], room).map(w => ({ ...w, version: this.pending }))];
    for (const w of list) if (w.held) store.touch(store.best(w.at, w.version), this.frame); else if (!w.ready) this.askGround(w.at);
    const queue = list.filter(w => !w.held && w.ready && !this.busy.has(key(w.version, w.at)));
    if (!this.cur && queue.length === 0) return;
    const depth = this.cur ? this.cur.at.depth : queue[0].at.depth;
    let left = this.budget.slicePx(depth, moving), used = 0;
    const done = [];
    while (left >= P.PLATE_SIDE) {
      if (!this.cur) {
        const w = queue.shift();
        if (!w) break;
        const slot = store.take(w.at, w.version, 0, this.frame);
        if (slot === null) { this.fail('every slot is pinned'); break; }
        this.cur = { at: w.at, version: w.version, slot, rows: 0 };
        this.busy.add(key(w.version, w.at));
      }
      const rows = Math.min(P.PLATE_SIDE - this.cur.rows, Math.floor(left / P.PLATE_SIDE));
      this.cur.rows += rows; left -= rows * P.PLATE_SIDE; used += rows * P.PLATE_SIDE;
      if (this.cur.rows === P.PLATE_SIDE) { done.push([this.cur.version, this.cur.slot]); this.cur = null; }
    }
    if (used === 0) return;
    this.budget.sent(used, depth, this.frame);
    this.job = { land: this.frame + Math.max(1, Math.ceil(used / (this.mp * 1e6))), done };
    this.jobs++;
  }

  lose() { this.store.clear(); this.ground.clear(); this.cur = null; this.job = null; this.busy.clear(); }
}

/** The camera of a fling: 2500 css px/s for 0.4 s, then 0.6 s of decay, along (`dx`, `dy`); css px moved by `t` s. */
function flung(t) { const u = Math.min(t, 1); return u <= 0.4 ? 2500 * u : 1000 + 2500 * (u - 0.4) - (2500 * (u - 0.4) ** 2) / 1.2; }
const pan = (s, from, dx, dy, screen = () => ({})) => ({
  frames: FPS, rest: FPS, at: f => { const d = flung(f / FPS) / s, n = Math.hypot(dx, dy); return { cx: from[0] + (d * dx) / n, cy: from[1] + (d * dy) / n, s, ...PHONE, ...screen(f) }; },
});
const lerpPose = (a, b, e) => ({ cx: a.cx + (b.cx - a.cx) * e, cy: a.cy + (b.cy - a.cy) * e, s: Math.exp(Math.log(a.s) + (Math.log(b.s) - Math.log(a.s)) * e), ...PHONE });

/** The scenarios, for a map of `size` squares: a name, whether the map is a globe, its frames, the poses and the events. */
export function scenarios(size) {
  const close = { cx: size * 0.4, cy: size * 0.5, s: CLOSE, ...PHONE }, whole = { cx: size / 2, cy: size / 2, s: PHONE.w / size, ...PHONE };
  // (A pinch zooms about the fingers: the point between them stays where it is, here the middle of the screen.)
  const pinched = { ...close, cx: whole.cx, cy: whole.cy };
  const swap = f => (f >= ROTATE_AT ? { w: PHONE.h, h: PHONE.w } : {});
  return [
    { name: 'fling at 0.02 m/px', ...pan(CLOSE, [close.cx, close.cy], ...FLING) },
    { name: 'pinch out', frames: PINCH_FRAMES, rest: FPS, at: f => lerpPose(pinched, whole, smooth(f / PINCH_FRAMES)) },
    { name: 'pinch in', frames: PINCH_FRAMES, rest: FPS, at: f => lerpPose(whole, pinched, smooth(f / PINCH_FRAMES)) },
    { name: 'rotation in a pan', ...pan(CLOSE, [close.cx, close.cy], ...FLING, swap) },
    { name: 'pan over the seam', globe: true, ...pan(SEAM_S, [size - 0.3, size / 2], 1, 0.2) },
    { name: 'world change in a pan', ...pan(CLOSE, [close.cx, close.cy], ...FLING), events: { [WORLD_CHANGE_AT]: 'version' } },
    { name: 'lost context in a pan', ...pan(CLOSE, [close.cx, close.cy], ...FLING), events: { [LOST_AT]: 'lost' } },
  ];
}

/** Play a scenario; the result holds the frames, the violations and the softness. */
export function play(size, sc, mp) {
  const run = new Run(size, sc.globe === true, mp), start = sc.at(0);
  let before = start;
  const total = sc.frames + sc.rest;
  for (let f = -WARM_FRAMES; f < total; f++) {
    const pose = sc.at(Math.min(Math.max(f, 0), sc.frames)), event = sc.events?.[f];
    if (event === 'version') run.pending = run.shown + 1;
    if (event === 'lost') run.lose();
    const screen = run.screenOf(pose), move = { vx: -(pose.cx - before.cx) * pose.s * FPS, vy: -(pose.cy - before.cy) * pose.s * FPS, zoom: Math.log2(pose.s / before.s) * FPS };
    run.step(screen, f < 0 ? { vx: 0, vy: 0, zoom: 0 } : move, f >= 0);
    before = pose;
  }
  return summary(run, sc);
}

function summary(run, sc) {
  const rec = run.rec, over2 = r => r.soft[2] + r.soft[3], deepest = r => (r.soft[3] > NO_AREA ? 3 : r.soft[2] > NO_AREA ? 2 : r.soft[1] > NO_AREA ? 1 : 0);
  const moving = rec.slice(0, sc.frames), resting = rec.slice(sc.frames), settled = resting.findIndex(r => over2(r) < NO_AREA);
  return {
    name: sc.name, frames: rec.length, veil: run.veil, violations: run.violations, jobs: run.jobs,
    worst: Math.max(...rec.map(deepest)), peak2: Math.max(...rec.map(over2)), mean2: moving.reduce((a, r) => a + over2(r), 0) / Math.max(moving.length, 1),
    frames2: rec.filter(r => over2(r) > NO_AREA).length, over2Late: Math.max(...resting.slice(REST_CHECK_FRAMES).map(over2)),
    settleS: settled < 0 ? Infinity : settled / FPS, evicted: run.store.counts().evicted, rec,
  };
}

/** The table of results the lead reads: a row for a scenario, a map size and a renderer speed. */
export function table(results) {
  const pct = x => `${(100 * x).toFixed(1)}%`, head = ['scenario', 'squares', 'MP/frame', 'frames', 'veil', 'jobs', 'worst soft', 'peak 2+', 'mean 2+ (move)', 'frames 2+', 'to 0-1 soft', 'evicted'];
  const rows = results.map(r => [r.name, r.size, r.mp, r.frames, r.veil, r.jobs, r.worst, pct(r.peak2), pct(r.mean2), r.frames2, Number.isFinite(r.settleS) ? `${r.settleS.toFixed(2)} s` : '> 1 s', r.evicted]);
  const wide = head.map((h, i) => Math.max(h.length, ...rows.map(r => String(r[i]).length)));
  return [head, ...rows].map(r => r.map((c, i) => String(c).padEnd(wide[i])).join('  ')).join('\n');
}

/** Every scenario on each map size at each renderer speed. */
export function playAll(sizes, speeds) { return sizes.flatMap(size => speeds.flatMap(mp => scenarios(size).map(sc => ({ ...play(size, sc, mp), size, mp })))); }

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const results = playAll([32, 128], [0.05, 0.15, 0.4]);
  console.log(table(results));
  for (const r of results) for (const v of r.violations) console.log(`${r.name} (${r.size}, ${r.mp} MP): ${v}`);
}
