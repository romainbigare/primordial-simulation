// Every body that lies dead, of the takers that edits killed (handover 11.3: `slain` of the core's answers) and of those that hunters
// took (walk-chases.ts `takeFallen`): a source of the sprite layer (sprite-layer.ts) that has a carcass lie where each fell, in the
// animal's own sprite lying dead (lib/body_marks.wgsl, web/textures/bake/animals.cjs).
// For the edits' dead the core says how many members of a slot died and how (`Slain`); body-slain.ts makes whole bodies of them, each where a member
// of the slot stood, in steps that the layer gives a share of each frame (`work`), and this source gives each a key that the layer draws at every frame, never faded between two pictures of the world, hidden by
// the trees in front as the animals are, and lets each go by its own decay, by the world's clock. A floating body's drift is a few straight keys.
import { DAY_S } from './between';
import type { WalkSource } from './walk-source';
import { ANIMALS_NEAR_VIEWS } from './walk-source';
import type { Fire } from './fire';
import type { Slain } from './god-types';
import { LiveBox, LiveItem, LiveSource, addItem } from './live-source';
import { Lod, SINGLE_FROM_PX } from './live-lod';
import { slainBodies } from './body-slain';
import { inFrame } from './cost';
import { Stage, Steps } from './month-stage';
import { Body, CAUSE, Flight, Laid, NO_STROKE, isLaid, letGo } from './body-types';
import type { Fallen } from './walk/walk-meal';
import { seedOf, unit } from './seed';
import type { Impact } from './body-slain';
import { scene } from './scene-clock';
import { DeadKey, packDead, riseOf } from './sprite-keys';

/** The bodies kept at most (the hunters' go first, then the oldest): a view of a stroke over a herd shows a few score. */
export const BODIES_KEPT = 256;
/** A body is whole for this many days of the world's time and goes in this many (from its death): a large mammal's carcass in the
 * open lies whole for about a week and is gone, bones apart, in three to five weeks, taken by scavengers, insects and weather (from
 * memory: Carter, Yellowlees and Tibbett 2007; Hewadikaram and Goff 1991; not checked here). It sinks flat, dries dark and fades over
 * the time between (lib/body_marks.wgsl `FLAT_LEFT`, `GONE_BY`). */
export const WHOLE_DAYS = 6, GONE_DAYS = 28;
/** Once the world has stepped this long (s) since a body died, the water has drained or is draining: it stays where it drifted to. */
const STRAND_AFTER_S = DAY_S;
/** The squares about the view whose cells' dead are placed (the rest are not in sight and have no ground to stand on yet). */
const MARGIN_SQUARES = 1;
/** A key of a drifting body goes on for this long, real s, in a straight line, and is made again at this share of it: the drift is a few straight keys. */
const DRIFT_STEP_S = 4, DRIFT_REMAKE = 0.75;
/** A body that lies is made again this often, real s: its decay and the changes the page makes to it are told to the card. */
const LIE_REMAKE_S = 0.5;
/** The decay of body `b` at world time `worldS`, 0 (whole) to 1 (gone). */
export function decayOf(b: Body, worldS: number): number {
  const days = Math.max(worldS - b.worldS, 0) / DAY_S;
  return Math.min(Math.max((days - WHOLE_DAYS) / (GONE_DAYS - WHOLE_DAYS), 0), 1);
}

/** A body that lands in water sinks, flat and dull, and is gone this many s after it landed. */
const SINK_S = 2;

/** How far body `b` has sunk at the scene time `now` (ms), 0 (afloat, or not a body that sinks) to 1 (gone): a thrown body that lands in water decays over `SINK_S` s from its landing. */
export function sunkOf(b: Body, now: number): number {
  const f = b.flight;
  return b.sinks && f ? Math.min(Math.max((now - (f.t0 + f.seconds * 1000)) / (SINK_S * 1000), 0), 1) : 0;
}

/** Where body `b` lies at `now` (scene ms): its place and how it lies, drifted as far as it has gone. */
export function laid(b: Body, now: number): { x: number; y: number; angle: number } {
  const d = b.drift;
  if (!d) return { x: b.x, y: b.y, angle: b.angle };
  const s = Math.min((Math.max(now - b.born, 0) / 1000) / d.seconds, 1), t = b.frozen ?? s, e = t * t * (3 - 2 * t);
  const [dx, dy] = [d.x - b.x, d.y - b.y], bend = Math.sin(Math.PI * e) * d.bend;
  return { x: b.x + dx * e - dy * bend, y: b.y + dy * e + dx * bend, angle: b.angle + d.turn * t * d.seconds };
}

/** The time the key of a body is made at: the scene clock (ms) and how fast it runs against the real one, the real time (s) and the world's (s), and a square's side (m). */
export interface KeyTime { now: number; rate: number; nowS: number; worldS: number; cellM: number }

/** Where thrown body `f` is at the scene time `now` (ms): its place (m), how far along its flight it is (0..1) and how high it is (m). */
export function flightAt(f: Flight, now: number): { x: number; y: number; u: number; z: number } {
  const u = Math.min(Math.max((now - f.t0) / (f.seconds * 1000), 0), 1);
  return { x: f.x0 + (f.x1 - f.x0) * u, y: f.y0 + (f.y1 - f.y0) * u, u, z: 4 * f.apexM * u * (1 - u) };
}

/** Write the key of body `b` at `at` into `out` (`d` is the scratch of its numbers); answers the real time it is to be made again by. A body in flight is one key from now to
 * its landing, its turns spread over the flight (a whole number of them roll its picture, the rest turn it about the vertical, so it lands lying the way it lies); a body that
 * floats is a few straight keys; one that lies is made again often, for its decay. */
export function bodyKey(b: Body, at: KeyTime, d: DeadKey, out: Float32Array): number {
  const { now, rate, nowS, worldS } = at, f = b.flight, flying = !!f && now < f.t0 + f.seconds * 1000;
  const air = f ? flightAt(f, now) : null, place = f && !flying ? { x: f.x1, y: f.y1, angle: b.angle } : laid(b, now);
  const drifting = !flying && !!b.drift && b.frozen === null && now - b.born < b.drift.seconds * 1000, step = drifting ? DRIFT_STEP_S : LIE_REMAKE_S;
  const to = drifting ? laid(b, now + step * rate * 1000) : place;
  const wait = flying ? Math.max(f!.t0 - now, 0) / 1000 / rate : 0;
  const left = flying ? (f!.t0 + f!.seconds * 1000 - Math.max(now, f!.t0)) / 1000 / rate : step;
  const turns = flying ? f!.turns : 0, rolls = Math.round(turns), yaw = 2 * Math.PI * (turns - rolls);
  const x = flying ? air!.x : place.x, y = flying ? air!.y : place.y;
  d.p0[0] = x; d.p0[1] = y;
  d.v[0] = flying ? (f!.x1 - x) / left : (to.x - place.x) / step; d.v[1] = flying ? (f!.y1 - y) / left : (to.y - place.y) / step;
  d.t0 = nowS + wait; d.t1 = d.t0 + left;
  d.angle = flying ? b.angle - yaw * (1 - air!.u) : place.angle; d.turn = flying ? (yaw * (1 - air!.u)) / left : (to.angle - place.angle) / step;
  d.z0 = flying ? air!.z : 0; d.vz = flying ? riseOf(air!.z, left) : 0; d.roll = flying ? (2 * Math.PI * rolls * (1 - air!.u)) / left : 0;
  d.animal = b.ent; d.lengthM = b.len; d.cause = CAUSE[b.cause]; d.decay = Math.max(decayOf(b, worldS), sunkOf(b, now)); d.draw = b.seed;
  // (A body that flew was on the map, alive, before it lay: it has been there all along and does not appear.)
  d.bornS = f ? -Infinity : nowS - (now - b.born) / 1000 / rate;
  d.leaf = b.look === 'tree' ? b.leaf : null;
  return packDead(out, d, at.cellM, nowS) - (drifting ? (1 - DRIFT_REMAKE) * step : 0);
}

/** A slain record waiting for the frame its edit brings, and the stroke it belongs to. */
interface Waiting { rec: Slain; stroke: number; frames: number }
export class SlainSource implements LiveSource {
  /** The bodies the source holds (the picture tool reads and sets them). */
  kept: Body[] = [];
  private waiting: Waiting[] = [];
  /** The strokes whose bodies are to make, in the order their frames came, and the one being made (`stage`). */
  private jobs: { stroke: number; steps: Steps }[] = [];
  private stroke = 0;
  private readonly stage = new Stage();
  /** The bodies tools laid (`lay`) that no record has confirmed yet, by the group of the member each stands for. */
  private laid: Laid[] = [];
  private impacts: Impact[] = [];
  private readonly byId = new Map<number, Body>();
  private ids = 0;
  private moved = 0;
  private seen: { kept: Body[] | null; count: number; layerView: boolean } = { kept: null, count: -1, layerView: false };
  private readonly scratch: DeadKey = { p0: [0, 0], v: [0, 0], t0: 0, t1: 0, angle: 0, turn: 0, animal: 0, lengthM: 0, cause: 0, decay: 0, bornS: 0, draw: 0, z0: 0, vz: 0, roll: 0, leaf: null };

  constructor(private walk: WalkSource, private fire: Fire) {}

  /** A body struck the ground of the map at `at` (m from its corner) with a crater `craterM` m in radius: bodies it broke lie past
   * its blanket. */
  struck(at: [number, number], craterM: number): void { this.impacts.push({ x: at[0], y: at[1], r: craterM }); }

  /** The bodies `laid` a tool made at its own moment (each body of a stroke, `Body.stroke`, standing for the member of a group it names): they are drawn at once.
   * The records of the stroke (`slain`) say how many members of each group died; the bodies of the rest are let go. */
  lay(laid: Laid[]): void {
    this.laid.push(...laid);
    this.place(laid.map(l => l.body));
  }

  /** Hold `bodies`, each under an id of its own: those no record of the core stands behind (trees a flick threw), drawn at once and let go with
   * the stroke's undo, and those made of the records. */
  place(bodies: Body[]): void {
    for (const b of bodies) { b.id = ++this.ids; this.kept.push(b); }
    while (this.kept.length > BODIES_KEPT) this.kept.splice(Math.max(this.kept.findIndex(b => b.stroke === NO_STROKE), 0), 1);
    this.seen.count = -1;
  }

  /** The prey that fell of the chases lie where they fell, and those still eaten at are whole (their death's clock is held at the world's time). */
  private hunted(): void {
    const view = this.walk.last;
    if (!view) return;
    const { nowS, worldS } = view;
    const down = this.walk.chases.takeFallen(nowS);
    if (down.length) this.place(down.map(f => this.fallenBody(f, nowS, worldS)));
    for (const b of this.kept) if (b.eatenUntilS !== undefined && nowS < b.eatenUntilS) b.worldS = worldS;
  }

  /** The body of the caught prey `f` at real time `nowS`: where it comes to lie (a body's angle is clockwise from north), and the flight there from
   * where it was caught, timed from its catch. */
  private fallenBody(f: Fallen, nowS: number, worldS: number): Body {
    const rate = scene.rate, t0 = scene.ms() - (nowS - f.atS) * 1000 * rate;
    const flight = { x0: f.from[0], y0: f.from[1], x1: f.x, y1: f.y, t0, seconds: f.seconds * rate, apexM: f.apexM, turns: f.turns };
    return { id: 0, x: f.x, y: f.y, ent: f.ent, len: f.len, angle: f.heading + Math.PI / 2, cause: 'hunted', born: t0, worldS, stroke: NO_STROKE, seed: unit(seedOf(Math.round(f.x), Math.round(f.y)), 1), drift: null, frozen: null, flight, look: 'animal', leaf: [0, 0, 0], sinks: false, eatenUntilS: f.leftS };
  }

  /** The takers `records` died of the edits of stroke `stroke`: of the bodies a tool laid for a group, as many as its record says died are kept and the rest
   * let go, as are those of a group no record names; the bodies of the other records are made once the next frame of takers shows who vanished. A
   * stroke that laid bodies is told even where no member died. */
  slain(records: Slain[], stroke: number): void {
    const gone = letGo(this.laid, stroke, records);
    this.kept = this.kept.filter(b => !gone.includes(b));
    for (const rec of records) if (rec.members > 0 && !isLaid(this.laid.filter(l => l.body.stroke === stroke), rec)) this.waiting.push({ rec, stroke, frames: this.walk.frames });
    this.laid = this.laid.filter(l => l.body.stroke !== stroke);
  }

  /** The bodies of stroke `stroke` are let go (it was undone). */
  undo(stroke: number): void {
    this.walk.unslay(stroke);
    this.kept = this.kept.filter(b => b.stroke !== stroke);
    this.laid = this.laid.filter(l => l.body.stroke !== stroke);
    this.waiting = this.waiting.filter(w => w.stroke !== stroke);
    this.jobs = this.jobs.filter(j => j.stroke !== stroke);
    if (this.stroke === stroke) this.stage.stop();
  }

  /** All bodies are let go (a new world). */
  clear(): void { this.kept = []; this.waiting = []; this.laid = []; this.impacts = []; this.jobs = []; this.stage.stop(); }

  /** The bodies the source holds (the picture tool reads them). */
  bodies(): readonly Body[] { return this.kept; }

  /** How many of the bodies the layer lists now (`list`) are trees a flick threw, and how many takers' bodies. */
  drawn(): { thrown_trees: number; bodies: number } {
    const trees = [...this.byId.values()].filter(b => b.look === 'tree').length;
    return { thrown_trees: trees, bodies: this.byId.size - trees };
  }

  get version(): number {
    const layerView = this.walk.layerView, seen = this.seen;
    if (seen.kept !== this.kept || seen.count !== this.kept.length || seen.layerView !== layerView) {
      seen.kept = this.kept; seen.count = this.kept.length; seen.layerView = layerView;
      this.moved++;
    }
    return this.moved;
  }

  list(box: LiveBox, lod: Lod, _nowS: number, out: LiveItem[]): void {
    this.byId.clear();
    if (this.walk.layerView) return;
    const worldS = this.walk.last?.worldS ?? 0, [wide, high] = [box[2] - box[0], box[3] - box[1]].map(side => side * ANIMALS_NEAR_VIEWS);
    const inside = (x: number, y: number) => x >= box[0] - wide && x <= box[2] + wide && y >= box[1] - high && y <= box[3] + high;
    for (let i = this.kept.length - 1; i >= 0; i--) if (decayOf(this.kept[i], worldS) >= 1) this.kept.splice(i, 1);
    this.seen.count = this.kept.length;
    for (const b of this.kept) {
      const sizePx = b.len / lod.mpp;
      if (sizePx < SINGLE_FROM_PX || !(inside(b.x, b.y) || (b.drift && inside(b.drift.x, b.drift.y)))) continue;
      this.byId.set(b.id, b);
      addItem(out, b.id, sizePx);
    }
  }

  keyOf(id: number, nowS: number, out: Float32Array): number {
    const b = this.byId.get(id), meta = this.walk.meta(), worldS = this.walk.last?.worldS;
    if (!b || !meta || worldS === undefined) { out.fill(0); return Infinity; }
    // (A floating body whose world stepped on a day since it died stays where it has drifted to.)
    if (b.drift && b.frozen === null && worldS - b.worldS > STRAND_AFTER_S) b.frozen = Math.min(Math.max(scene.ms() - b.born, 0) / 1000 / b.drift.seconds, 1);
    return bodyKey(b, { now: scene.ms(), rate: scene.rate, nowS, worldS, cellM: meta.cell_m }, this.scratch, out);
  }

  /** Make a share of the bodies of the records whose frame of takers came, of what the walk left of the frame's budget (walk-budget.ts; one
   * step at least, however long it is): whether more is to make. */
  work(): boolean {
    this.hunted();
    this.take();
    if (!this.stage.running()) {
      const next = this.jobs.shift();
      if (next) { this.stroke = next.stroke; this.stage.begin(next.steps); }
    }
    const budget = this.stage.running() ? this.walk.walk(this.walk.last?.nowS ?? 0)?.budget : undefined;
    if (budget) inFrame('slain bodies', () => { do budget.charge(() => this.stage.run(0)); while (this.stage.running() && budget.open()); });
    return this.stage.running() || this.jobs.length > 0;
  }

  /** Start a job for each stroke whose records' frame of takers came: it reads that frame's slots now, before the next replaces them,
   * where the last frame's view says what is in sight. */
  private take(): void {
    const view = this.walk.last, ready = this.waiting.filter(w => this.walk.frames > w.frames);
    if (!view || !ready.length) return;
    this.waiting = this.waiting.filter(w => !ready.includes(w));
    const m = MARGIN_SQUARES, cell = view.meta.cell_m;
    const sight = [view.box[0] / cell - m, view.box[1] / cell - m, view.box[2] / cell + m, view.box[3] / cell + m];
    const ctx = { walk: this.walk, impacts: this.impacts.slice(), fire: this.fire, now: scene.ms(), worldS: view.worldS, sight };
    for (const stroke of new Set(ready.map(w => w.stroke))) {
      const records = ready.filter(w => w.stroke === stroke).map(w => w.rec);
      this.jobs.push({ stroke, steps: slainBodies(ctx, stroke, records, BODIES_KEPT, bodies => this.place(bodies)) });
    }
  }
}
