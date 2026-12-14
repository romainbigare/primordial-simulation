// The scripted gestures of the plates' streaming (docs: the plan's 5.1): a fake renderer that finishes `P` megapixels a
// frame and a fake ground that answers after `G` frames, driven by the page's own pure logic (grid, choice, store, queue,
// budget) as the frame of the page drives it: land the job that finished, choose what the screen shows, assert, send the
// next job. Run it by itself for the table: `node test/plate-gesture.mjs` (after `npx tsc -p .`).
import { P, worldOf } from './plate-kit.mjs';
import { FPS, WORLD_CHANGE_AT, LOST_AT, scenarios } from './plate-scripts.mjs';

/** Share of the map's area on screen below which a level counts as absent (rounding of the areas). */
const NO_AREA = 1e-6;
/** Frames after rest by which at most one level may be soft (0.5 s). */
const REST_CHECK_FRAMES = 30;
/** Slots of the plate arrays; drawn pixels a css pixel (a phone at dpr 3 draws at 2). */
const SLOTS = 256, DRAWN_DPR = 2;
/** Frames the ground takes to answer; the farthest a mark reaches past a plate, m; frames the view rests before the script
 * starts; frames a world change fades over; frames after the last move that still count as moving (150 ms). */
const GROUND_FRAMES = 4, REACH_M = 20, WARM_FRAMES = 150, FADE_FRAMES = 30, MOVE_REST_FRAMES = 9;
/** Slots the base takes (depths 0 to 2 of a map one plate holds: 1 + 4 + 16), and slots kept free for the plates in hand. */
const BASE_PLATES = 21, SLACK_SLOTS = 8;
/** A frame of the fake renderer, ms. */
const FRAME_MS = 1000 / 60;
const key = p => P.keyOf(p.depth, p.x, p.y);

/** One run of a scenario at `mp` megapixels a frame the renderer finishes, on a map of `size` squares. */
class Run {
  constructor(size, globe, mp) {
    this.g = worldOf(size, 1);
    this.mp = mp; this.globe = globe;
    this.frame = 0; this.shown = 1; this.pending = null; this.fade = 0; this.due = false; this.begun = 0; this.kept = []; this.evictedAt = 0;
    this.pins = new Set(); this.busy = new Set();
    this.store = new P.PlateStore(SLOTS, s => this.pins.has(key(s.at)) || this.busy.has(key(s.at)) || P.isBase(this.g, s.at));
    this.budget = new P.JobBudget();
    this.ground = new Map(); this.job = null; this.cur = null; this.lastMove = -1e9;
    this.plan = null; this.planDue = true; this.groundReadyAt = 0;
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

  /** The frame: the job that finished lands, a refresh begins where the view rests, the screen is chosen and checked, then the next job is sent. */
  step(sc, motion, record) {
    this.frame++;
    this.budget.frame(this.frame * FRAME_MS);
    if (this.job && this.job.land <= this.frame) { this.budget.landed(this.job.cost, (this.frame - this.job.sentAt) * FRAME_MS); for (const [version, slot, at] of this.job.done) { this.store.whole(slot, at, version); this.busy.delete(key(at)); } this.job = null; this.planDue = true; }
    const moving = Math.abs(motion.vx) + Math.abs(motion.vy) + Math.abs(motion.zoom) > 0;
    if (moving) this.lastMove = this.frame;
    const resting = this.frame - this.lastMove > MOVE_REST_FRAMES;
    this.pins.clear();
    for (const p of P.pyramid(this.g, sc)) this.pins.add(key(p));
    if (this.due && resting && this.pending === null && P.viewHeld(this.g, sc, p => this.store.best(p) !== null)) { this.pending = this.shown + 1; this.due = false; this.begun++; this.store.dropAside(); this.planDue = true; }
    if (this.pending !== null && this.fade === 0 && this.commits(sc)) { this.fade = FADE_FRAMES; }
    if (this.fade > 0 && (!resting || --this.fade === 0)) { this.shown = this.pending; this.pending = null; this.fade = 0; this.store.swap(); this.planDue = true; }
    this.check(sc, record);
    if (!this.job) this.send(sc, motion, !resting);
  }

  /** A month comes: the places kept now are noted, to see that no month throws one away (but for room). */
  keepNow() {
    if (this.kept.length > 0) return;
    for (let i = 0; i < this.store.size; i++) { const slot = this.store.slot(i); if (slot?.whole && !slot.aside) this.kept.push(slot.at); }
    this.evictedAt = this.store.counts().evicted;
  }

  /** The slot the pending version shows at `p`: the plate aside, else the plate kept that is of it. */
  freshSlot(p) {
    const aside = this.store.aside(p);
    if (aside !== null || this.pending === null) return aside;
    const kept = this.store.best(p);
    return kept !== null && this.store.slot(kept).version >= this.pending ? kept : null;
  }

  /** The refresh shows when every cell has a source of it at most one level too soft. */
  commits(sc) {
    const c = P.cover(this.g, sc, P.choose(this.g, sc, p => this.freshSlot(p)));
    return c.uncoveredPx === 0 && c.softPx[2] + c.softPx[3] === 0;
  }

  /** Cover and slots of the frame, asserted; the softness recorded. The screen is the plates kept (and, in a fade, the plates of the refresh over them). */
  check(sc, record) {
    const { g, store } = this, root = P.cellsInView(g, sc, g.meta.depths[0]);
    if (!root.every(p => store.best(p) !== null)) { if (record) this.veil++; return; }
    let soft = [0, 0, 0, 0];
    for (const [name, slotOf] of [['kept', p => store.best(p)], ...(this.fade > 0 ? [['refresh', p => this.freshSlot(p)]] : [])]) {
      const cells = P.choose(g, sc, slotOf), c = P.cover(g, sc, cells);
      if (c.uncoveredPx !== 0) this.fail(`uncovered ${c.uncoveredPx} px of the ${name}`);
      if (name === 'kept') soft = c.softPx;
      for (const cell of cells) for (const [src, asked, used] of [[cell.fine, cell.at, cell.mix < 1], [cell.coarse, cell.at, cell.mix > 0]]) {
        if (!used) continue;
        const slot = store.slot(src.slot), want = P.ancestorAt(asked, asked.depth - src.soft);
        if (!slot || !slot.whole || key(slot.at) !== key(want)) this.fail(`a source names slot ${src.slot}, which does not hold its plate`);
        else store.touch(src.slot, this.frame);
      }
    }
    const area = soft.reduce((a, b) => a + b, 0);
    if (record) this.rec.push({ frame: this.frame, soft: soft.map(a => a / area) });
  }

  /** The plan, made again only as the page makes it (map-frame.ts `replan`): where the camera moved or the view moved or came to rest, a job landed, a version began or was shown, or the ground came. */
  planFor(sc, motion, rest) {
    const { g, store } = this, arrived = [...this.ground.values()].filter(at => at + GROUND_FRAMES <= this.frame).length;
    if (!P.planOld(this.plan, sc, rest) && !this.planDue && arrived === this.groundReadyAt) return this.plan.list;
    this.planDue = false; this.groundReadyAt = arrived;
    const room = Math.floor((SLOTS - BASE_PLATES) / (this.pending === null ? 1 : 2)), behind = [];
    for (let i = 0; i < store.size; i++) { const slot = store.slot(i); if (slot?.whole && !slot.aside && slot.version < this.shown && rest && this.pending === null) behind.push(slot.at); }
    const queued = P.queueFor(g, sc, motion, { kept: p => store.best(p) !== null, fresh: p => this.freshSlot(p) !== null, ready: p => this.ready(p), stale: behind, room, refreshing: this.pending !== null, rest });
    this.plan = { sc, rest, list: queued.map(({ want, aside }) => ({ ...want, version: aside ? this.pending : this.shown, aside })) };
    return this.plan.list;
  }

  /** The next job: the rest of the plate in hand, then the plates wanted in order, as many rows as the budget allows. Kept plates are drawn in place, of the version shown
   * (the plates behind it once a refresh is shown); where the view rests, a pending refresh is drawn aside. */
  send(sc, motion, moving) {
    const { store } = this, list = this.planFor(sc, motion, !moving);
    for (const w of list) if (w.held) store.touch(store.best(w.at) ?? store.aside(w.at), this.frame); else if (!w.ready) this.askGround(w.at);
    const queue = list.filter(w => !w.held && w.ready && !this.busy.has(key(w.at)));
    if (!this.cur && queue.length === 0) return;
    let left = this.budget.units('plate', moving), used = 0;
    const done = [];
    while (left >= P.PLATE_SIDE) {
      if (!this.cur) {
        const w = queue.shift();
        if (!w) break;
        const slot = store.take(w.at, w.version, this.frame, w.aside);
        if (slot === null) { this.fail('every slot is pinned'); break; }
        this.cur = { at: w.at, version: w.version, slot, rows: 0 };
        this.busy.add(key(w.at));
      }
      const rows = Math.min(P.PLATE_SIDE - this.cur.rows, Math.floor(left / P.PLATE_SIDE));
      this.cur.rows += rows; left -= rows * P.PLATE_SIDE; used += rows * P.PLATE_SIDE;
      if (this.cur.rows === P.PLATE_SIDE) { done.push([this.cur.version, this.cur.slot, this.cur.at]); this.cur = null; }
    }
    if (used === 0) return;
    const cost = this.budget.sent('plate', used, moving);
    this.job = { cost, sentAt: this.frame, land: this.frame + Math.max(1, Math.ceil(used / (this.mp * 1e6))), done };
    this.jobs++;
  }

  lose() { this.planDue = true; this.store.clear(); this.ground.clear(); this.cur = null; this.job = null; this.busy.clear(); this.pending = null; this.fade = 0; }
}

/** Play a scenario; the result holds the frames, the violations and the softness. */
export function play(size, sc, mp) {
  const run = new Run(size, sc.globe === true, mp), start = sc.at(0);
  let before = start;
  const total = sc.frames + sc.rest;
  for (let f = -WARM_FRAMES; f < total; f++) {
    const pose = sc.at(Math.min(Math.max(f, 0), sc.frames)), event = sc.events?.[f];
    if (event === 'version') { run.due = true; run.keepNow(); }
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
    begun: run.begun, shown: run.shown, pending: run.pending, monthLost: run.kept.filter(at => run.store.best(at) === null).length - (run.store.counts().evicted - run.evictedAt),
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
