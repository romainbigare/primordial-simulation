// The scripted gestures of the plates' streaming (docs: the plan's 5.1): a fake card that takes a fixed time a batch, a time a
// megapixel of plates and a time for its screen, its fences looked at once a frame, and a fake ground that answers after `G` frames, driven by the page's own pure logic (grid, choice, store, queue,
// budget) as the frame of the page drives it: land the batch that finished, choose what the screen shows, assert, send the
// next batch. Run it by itself for the table: `node test/plate-gesture.mjs` (after `npx tsc -p .`).
import { P, worldOf } from './plate-kit.mjs';
import { FPS, WORLD_CHANGE_AT, LOST_AT, scenarios } from './plate-scripts.mjs';

/** Share of the map's area on screen below which a level counts as absent (rounding of the areas). */
const NO_AREA = 1e-6;
/** Frames after rest by which at most one level may be soft (0.5 s). */
const REST_CHECK_FRAMES = 30;
/** Slots of the plate arrays a phone is given (`LAYERS_TOUCH`, plate-budget.ts); drawn pixels a css pixel (a phone at dpr 3 draws at 2); the phone's screen, drawn pixels. */
const SLOTS = P.slotsFor(P.LAYERS_TOUCH), DRAWN_DPR = 2, SCREEN = { w: 390 * DRAWN_DPR, h: 844 * DRAWN_DPR };
/** Frames the ground takes to answer; the farthest a mark reaches past a plate, m; frames the view rests before the script
 * starts; frames a season fades over (1.5 s); frames after the last move that still count as moving (150 ms). */
const GROUND_FRAMES = 4, REACH_M = 20, WARM_FRAMES = 150, FADE_FRAMES = 90, MOVE_REST_FRAMES = 9;
/** Slots the base may hold (depths 0 to 2 of a map one plate holds: 1 + 4 + 16): the plan leaves them out of its room. */
const BASE_PLATES = 21;
/** A frame of the display, ms. */
const FRAME_MS = 1000 / 60;
const key = p => P.keyOf(p.depth, p.x, p.y);
/** A plate ranks below this where the screen lacks a level at its place (plate-rank.ts: the levels lacking come first in a rank, 32 steps each). */
const RANK_URGENT = 32 * 32;

/** The rows a batch finishes rather than leaves (map-jobs.ts `SLIVER_ROWS`). */
const SLIVER_ROWS = 8;

/** One run of a scenario on the card `card` ({ fixed, perMp, screen }: ms a batch, ms a megapixel of plates, ms of its screen), on a map of `size` squares. */
class Run {
  constructor(size, globe, card) {
    this.g = worldOf(size, 1, undefined, { slots: SLOTS, ...SCREEN });
    this.card = card; this.globe = globe;
    this.frame = 0; this.shown = 1; this.pending = null; this.fade = 0; this.due = false; this.begun = 0; this.arrived = 0; this.shownAt = 0; this.pendingAt = 0; this.mostSlots = 0; this.fadeFrames = 0; this.fadeMoving = 0;
    this.busy = new Set();
    this.lag = null; this.longestWait = 0;
    this.focus = new P.Focus(); this.spared = new Set();
    this.store = new P.PlateStore(SLOTS);
    this.budget = new P.JobBudget();
    this.motion = new P.CameraMotion();
    this.ground = new Map(); this.job = null; this.cur = null; this.lastMove = -1e9;
    this.plan = null; this.planDue = true; this.groundReadyAt = 0;
    this.violations = []; this.rec = []; this.shows = 0; this.dropped = 0; this.newest = this.shown; this.veil = 0; this.jobs = 0; this.sharp = false; this.mpSharp = 0; this.mpAll = 0;
  }

  groundReady(t) { return t.depth < this.g.meta.depths[0] + P.BASE_DEPTHS || (this.ground.has(P.keyOf(t.depth, t.x, t.y)) && this.ground.get(P.keyOf(t.depth, t.x, t.y)) + GROUND_FRAMES <= this.frame); }
  ready(p) { return P.groundUnder(this.g, p, REACH_M).every(t => this.groundReady(t)); }
  askGround(p) { for (const t of P.groundUnder(this.g, p, REACH_M)) if (!this.ground.has(P.keyOf(t.depth, t.x, t.y))) this.ground.set(P.keyOf(t.depth, t.x, t.y), this.frame); }
  fail(what) { if (this.violations.length < 5) this.violations.push(`frame ${this.frame}: ${what}`); }

  screenOf(pose) {
    const cam = { s: pose.s, ox: pose.w / 2 - pose.cx * pose.s, oy: pose.h / 2 - pose.cy * pose.s };
    this.motion.note((this.frame + 1) * FRAME_MS, cam, pose.w, pose.h, this.globe ? this.g.map.w : 0);
    this.size = [pose.w, pose.h];
    return { cam, then: this.motion.ahead(cam, pose.w, pose.h), w: pose.w, h: pose.h, dpr: DRAWN_DPR, copies: P.copiesOf(this.g, cam, pose.w, this.globe), wrap: this.globe };
  }

  /** How long the version shown has been behind the world, ms (map-version.ts `waited`). */
  waited() {
    if (this.arrived === this.shownAt) this.lag = null;
    else if (this.lag?.of !== this.shownAt) this.lag = { of: this.shownAt, frame: this.frame };
    const ms = this.lag ? (this.frame - this.lag.frame) * FRAME_MS : 0;
    this.longestWait = Math.max(this.longestWait, ms);
    return ms;
  }

  /** The frame: the batch that finished lands, a version begins where a season is due, none is pending and it is its turn (map-season.ts `monthTurn`; and is let go where it is not before its fade), the version pending shows (its fade begins) once it holds what the screen reads, it is the one shown when the fade is over, the screen is
   * chosen and checked, then the next batch is sent. */
  step(sc, motion, record) {
    this.frame++;
    if (this.job && this.job.land <= this.frame) { this.budget.landed(this.job.px, (this.frame - this.job.sentAt) * FRAME_MS, this.job.allowed, 0, true); for (const [version, slot, at] of this.job.done) { if (version !== this.shown && version !== this.pending) this.store.release(slot); else this.store.whole(slot, at, version); this.busy.delete(key(at)); } this.job = null; this.planDue = true; }
    const moving = Math.abs(motion.vx) + Math.abs(motion.vy) + Math.abs(motion.zoom) > 0;
    if (moving) this.lastMove = this.frame;
    const resting = this.frame - this.lastMove > MOVE_REST_FRAMES;
    const sharp = this.sharpView(sc), waited = this.waited();
    if (this.pending !== null && this.fade === 0 && !P.monthTurn(sharp, waited)) this.letGo();
    if (this.due && this.pending === null && P.monthTurn(sharp && !this.focus.moving(), waited)) { this.pending = ++this.newest; this.pendingAt = this.arrived; this.due = false; this.begun++; this.store.dropAside(); this.planDue = true; if (this.cur && this.cur.version === this.shown) { this.store.release(this.cur.slot); this.busy.delete(key(this.cur.at)); this.cur = null; } }
    if (this.pending !== null && this.fade === 0 && this.commits(sc)) { this.fade = FADE_FRAMES; }
    if (this.fade > 0 && --this.fade === 0) {
      this.shows++; this.shown = this.pending; this.shownAt = this.pendingAt; this.pending = null; this.store.swap(); this.store.retire(slot => slot.version < this.shown); this.planDue = true;
      if (this.cur && this.cur.version < this.shown) { this.store.release(this.cur.slot); this.busy.delete(key(this.cur.at)); this.cur = null; }
    }
    this.resting = resting;
    this.moveField(sc);
    this.check(sc, record);
    this.mostSlots = Math.max(this.mostSlots, this.store.counts().held);
    if (this.fade > 0) { this.fadeFrames++; if (!resting) this.fadeMoving++; }
    if (!this.job) this.send(sc, !resting);
  }

  /** What the screen lacks (map-plan.ts `lacking`). */
  lacking(sc) { return P.softness(this.g, sc, p => this.store.best(p)); }

  /** Whether every cell in view has a plate at the depth asked (map-plan.ts `viewSharp`). */
  sharpView(sc) { return this.lacking(sc).soft === 0; }

  /** The season drawn aside is given up, due again (map-clock.ts `dropPending`). */
  letGo() {
    if (this.cur && this.cur.version === this.pending) { this.store.release(this.cur.slot); this.busy.delete(key(this.cur.at)); this.cur = null; }
    this.pending = null; this.due = true; this.dropped++; this.store.dropAside(); this.planDue = true;
  }

  /** The focus field, one step: the page's `focusStep` (map-compose.ts). */
  moveField(sc) {
    const { g, store } = this, raw = p => store.best(p), fresh = p => this.freshSlot(p);
    const best = this.fade > 0 ? P.sharedSlot(raw, fresh) : raw;
    this.focus.step(g, sc, P.choose(g, sc, best), best, this.frame * FRAME_MS);
    this.spared = new Set(this.focus.field ? P.fieldReads(g, this.focus.field, best).map(s => key(s.at)) : []);
  }

  fieldCells() { return this.focus.field?.cells ?? []; }

  /** The slot the pending version shows at `p`: the plate aside (none of it due). */
  freshSlot(p) { return this.store.aside(p); }

  /** The version pending shows when it holds every place the screen reads and the roots (map-season.ts `mirrorHeld`). */
  commits(sc) {
    const { g, store } = this, mirror = P.mirrorOf(g, this.focus.field);
    return P.mirrorHeld(g, sc, true, mirror, p => this.freshSlot(p) !== null, p => store.best(p));
  }

  /** Cover and slots of the frame, asserted; the softness recorded. The screen is the plates of the version shown and, in a fade, the plates of the version pending over them: every source of the first is of the version shown, of the second of the version pending. */
  check(sc, record) {
    const { g, store } = this, root = P.cellsInView(g, sc, g.meta.depths[0]);
    if (!root.every(p => store.best(p) !== null)) { if (record) this.veil++; return; }
    let soft = [0, 0, 0, 0];
    const share = this.fade > 0 ? 1 - this.fade / FADE_FRAMES : 0;
    const raw = p => store.best(p), fresh = p => this.freshSlot(p);
    const shownCells = P.choose(g, sc, this.fade > 0 ? P.sharedSlot(raw, fresh) : raw);
    for (const [name, slotOf, version] of [['shown', this.fade > 0 ? P.sharedSlot(raw, fresh) : raw, this.shown], ...(this.fade > 0 ? [['pending', P.sharedSlot(fresh, raw), this.pending]] : [])]) {
      const cells = P.choose(g, sc, slotOf), c = P.cover(g, sc, cells);
      if (name === 'pending') for (const [i, cell] of cells.entries()) if ((cell.resident.at?.depth ?? -1) < (shownCells[i].resident.at?.depth ?? -1)) this.fail(`the pending version reads ${cell.resident.at?.depth ?? 'no'} deep where the shown reads ${shownCells[i].resident.at.depth} (cell ${key(cell.at)})`);
      if (c.uncoveredPx !== 0) this.fail(`uncovered ${c.uncoveredPx} px of the ${name}`);
      if (name === 'shown') soft = c.softPx.map(a => a * (1 - share));
      else soft = soft.map((a, i) => a + c.softPx[i] * share);
      const strays = P.strays(g, this.fieldCells(), slotOf, slot => store.slot(slot).version !== version);
      if (strays) this.fail(`${strays} sources of the ${name} are of another version than ${version}`);
      for (const cell of this.focus.field ? P.drawCells(g, this.focus.field, slotOf) : []) for (const link of cell.chain) {
        if (link.at === null) continue;
        const slot = store.slot(link.slot);
        if (!slot || !slot.whole || key(slot.at) !== key(link.at)) this.fail(`a source names slot ${link.slot}, which does not hold its plate`);
      }
    }
    const area = soft.reduce((a, b) => a + b, 0);
    this.sharp = soft[0] >= area * (1 - NO_AREA);
    if (record) this.rec.push({ frame: this.frame, soft: soft.map(a => a / area), rest: this.resting, pending: this.pending !== null, behind: this.arrived - this.shownAt });
  }

  /** The plan, made again only as the page makes it (map-frame.ts `replan`): where the camera moved or the view moved or came to rest, a job landed, a version began or was shown, or the ground came. */
  planFor(sc, rest) {
    const { g, store } = this, arrived = [...this.ground.values()].filter(at => at + GROUND_FRAMES <= this.frame).length;
    if (!P.planOld(this.plan, sc) && !this.planDue && arrived === this.groundReadyAt) return this.plan.list;
    this.planDue = false; this.groundReadyAt = arrived;
    const room = SLOTS - BASE_PLATES, mirror = this.pending === null ? null : P.mirrorOf(g, this.focus.field);
    const queued = P.queueFor(g, sc, { kept: p => store.best(p) !== null, fresh: p => this.freshSlot(p) !== null, ready: p => this.ready(p), due: [], room, mirror });
    this.plan = { sc, list: queued.map(({ want, aside }) => ({ ...want, version: aside ? this.pending : this.shown, aside })), mirror: new Set((mirror ?? []).map(key)) };
    return this.plan.list;
  }

  /** The next batch: the rest of the plate in hand, then the plates wanted in order, as many rows as the room holds. Plates are drawn in place, of the version shown
   * (the version shown); the version pending is drawn aside, moving or at rest. */
  send(sc, moving) {
    const { g, store } = this, list = this.planFor(sc, !moving), pace = this.motion.pace(this.frame * FRAME_MS, ...this.size);
    for (const w of list) if (!w.held && !w.ready) this.askGround(w.at);
    const queue = list.filter(w => !w.held && w.ready && !this.busy.has(key(w.at)));
    if (!this.cur && queue.length === 0) { this.submit(0, pace, false, []); return; }
    const { soft, far } = this.lacking(sc), awaited = soft > 0;
    let left = this.budget.holds(this.budget.least(awaited, P.framesFirst(pace, far, P.monthTurn(false, this.waited())))), used = 0;
    const done = [];
    while (left >= P.PLATE_SIDE) {
      if (done.length && !this.cur && left < SLIVER_ROWS * P.PLATE_SIDE) break;
      if (!this.cur) {
        const w = queue.shift();
        if (!w) break;
        const rank = P.rankOf(g, sc, p => store.best(p) !== null), slot = store.take(w.at, w.version, p => (P.isBase(g, p) ? -1 : rank(p)), w.aside, p => this.plan.mirror.has(key(p)) || this.spared.has(key(p)));
        if (slot === null) { if (!w.aside && rank(w.at) < RANK_URGENT) this.fail(`every slot holds a plate of less rank (a plate of the screen, ${w.at.depth}/${w.at.x}/${w.at.y}; held ${store.counts().held})`); break; }
        this.cur = { at: w.at, version: w.version, slot, rows: 0 };
        this.busy.add(key(w.at));
      }
      const rest = P.PLATE_SIDE - this.cur.rows, fit = Math.floor(left / P.PLATE_SIDE), rows = rest - fit <= SLIVER_ROWS ? rest : fit;
      this.cur.rows += rows; left -= rows * P.PLATE_SIDE; used += rows * P.PLATE_SIDE;
      if (this.cur.rows === P.PLATE_SIDE) { done.push([this.cur.version, this.cur.slot, this.cur.at]); this.cur = null; }
    }
    if (used === 0) return;
    this.mpAll += used / 1e6; if (this.sharp) this.mpSharp += used / 1e6;
    this.submit(used, pace, awaited, done);
    this.jobs++;
  }

  /** A batch goes to the card: the screen (the live layers draw it every frame) and `used` pixels of plates. */
  submit(used, pace, awaited, done) {
    const { fixed, perMp, screen } = this.card, ms = fixed + screen + used * perMp / 1e6;
    this.job = { px: used, allowed: this.budget.landingMs(pace, awaited), sentAt: this.frame, land: this.frame + Math.max(1, Math.ceil(ms / FRAME_MS)), done };
  }

  lose() { this.planDue = true; this.store.clear(); this.ground.clear(); this.cur = null; this.job = null; this.busy.clear(); this.pending = null; this.fade = 0; }
}

/** Play a scenario; the result holds the frames, the violations and the softness. */
export function play(size, sc, card) {
  const run = new Run(size, sc.globe === true, card), start = sc.at(0);
  let before = start;
  const total = sc.frames + sc.rest;
  for (let f = -WARM_FRAMES; f < total; f++) {
    const pose = sc.at(Math.min(Math.max(f, 0), sc.frames)), event = sc.events?.[f];
    if (event === 'version') { run.due = true; run.arrived++; }
    if (event === 'lost') run.lose();
    const screen = run.screenOf(pose), move = { vx: -(pose.cx - before.cx) * pose.s * FPS, vy: -(pose.cy - before.cy) * pose.s * FPS, zoom: Math.log2(pose.s / before.s) * FPS };
    run.step(screen, f < 0 ? { vx: 0, vy: 0, zoom: 0 } : move, f >= 0);
    before = pose;
  }
  return summary(run, sc);
}

function summary(run, sc) {
  const rec = run.rec, over2 = r => r.soft[2] + r.soft[3], deepest = r => (r.soft[3] > NO_AREA ? 3 : r.soft[2] > NO_AREA ? 2 : r.soft[1] > NO_AREA ? 1 : 0);
  const moving = rec.slice(0, sc.frames), resting = rec.slice(sc.frames), settled = resting.findIndex(r => over2(r) < NO_AREA || r.pending);
  const whole = resting.findIndex(r => r.soft[0] > 1 - NO_AREA && !r.pending);
  return {
    name: sc.name, frames: rec.length, behindAtRest: Math.max(0, ...rec.filter(r => r.rest).map(r => r.behind)), veil: run.veil, violations: run.violations, jobs: run.jobs,
    worst: Math.max(...rec.map(deepest)), peak2: Math.max(...rec.map(over2)), mean2: moving.reduce((a, r) => a + over2(r), 0) / Math.max(moving.length, 1),
    begun: run.begun, dropped: run.dropped, shows: run.shows, shown: run.shown, pending: run.pending, mostSlots: run.mostSlots, fadeFrames: run.fadeFrames, fadeMoving: run.fadeMoving,
    longestWaitS: run.longestWait / 1000, frames2: rec.filter(r => over2(r) > NO_AREA).length, over2Late: Math.max(...resting.slice(REST_CHECK_FRAMES).filter(r => !r.pending).map(over2)), softPending: rec.filter(r => r.pending && over2(r) > NO_AREA).length,
    settleS: settled < 0 ? Infinity : settled / FPS, sharpS: whole < 0 ? Infinity : whole / FPS, totalMp: run.mpAll, sharpMp: run.mpSharp, evicted: run.store.counts().evicted, rec,
  };
}

/** The table of results the lead reads: a row for a scenario, a map size and a card. */
export function table(results) {
  const pct = x => `${(100 * x).toFixed(1)}%`, head = ['scenario', 'squares', 'card', 'frames', 'veil', 'jobs', 'worst soft', 'peak 2+', 'mean 2+ (move)', 'frames 2+', 'to 0-1 soft', 'to sharp', 'evicted'];
  const s = x => (Number.isFinite(x) ? `${x.toFixed(2)} s` : 'never');
  const rows = results.map(r => [r.name, r.size, nameOf(r.card), r.frames, r.veil, r.jobs, r.worst, pct(r.peak2), pct(r.mean2), r.frames2, s(r.settleS), s(r.sharpS), r.evicted]);
  const wide = head.map((h, i) => Math.max(h.length, ...rows.map(r => String(r[i]).length)));
  return [head, ...rows].map(r => r.map((c, i) => String(c).padEnd(wide[i])).join('  ')).join('\n');
}

/** A card as the table names it. */
export const nameOf = ({ fixed, perMp, screen }) => `${fixed}+${screen} ms, ${perMp} ms/Mpx`;

/** Every scenario on each map size on each card. */
export function playAll(sizes, cards) { return sizes.flatMap(size => cards.flatMap(card => scenarios(size).map(sc => ({ ...play(size, sc, card), size, card })))); }

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const results = playAll([32, 128], [{ fixed: 7, perMp: 10, screen: 10 }, { fixed: 2, perMp: 100, screen: 10 }, { fixed: 15, perMp: 30, screen: 10 }, { fixed: 23, perMp: 70, screen: 10 }]);
  console.log(table(results));
  for (const r of results) for (const v of r.violations) console.log(`${r.name} (${r.size}, ${nameOf(r.card)}): ${v}`);
}
