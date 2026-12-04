// The animals of the live map (handover 10.4): the takers of each square as the core's frames bring them (herds.ts), drawn by
// the GPU among the plants' marks at every frame (web/shaders/lib/herd_marks.wgsl, drawn by cover.wgsl): far away not at
// all, then single animals, sprites of real animals (web/textures/bake/animals.cjs) seen as the plants are, that walk and
// graze in their shadows, behind the crowns south of them and in front of those north. Two
// clocks drive them and the page never makes either: the world's time and the share of the gap between the frame before
// and the frame now that has passed (where a member's birth or death stands, and where a herd has drifted to), and the
// page's real time (the gait and the small moves, so a slow world still shows walking legs); both come from `clocks`.
// The layer keeps no timer: the map asks `wantsRedraw` when it schedules the redraws of a blend, and draws as often as
// the gait needs (`GAIT_HZ`).
import { World } from './data';
import { Draw, Gpu, Pass, Uniforms } from './gpu';
import { groundDetail } from './detail';
import type { GpuLayer } from './map';
import type { Land } from './land';
import { SITES_SIDE, SLOTS, SLOT_TEXELS, TakerCell, WINDOW, readTakers, slotTable, windowOf } from './herds';
import { baked, lengthOf } from './animal-form';

/** The clocks that move what is drawn at the moment it is drawn: the share of the gap between the frame before and
 * the frame now that has passed (0..1; 1 for a world at rest on its frame), the world's time (years) and the page's
 * real time (seconds). */
export interface Clocks { share: number; world: number; real: number }

/** Animals are drawn where a pixel of the screen takes no more than this many metres: farther, none shows (a herd's
 * patch is under a thousandth of the ground). */
const SHOWN_FAR_M = 40;
/** How strongly the animals cover the map. */
const ANIMAL_ALPHA = 1;
/** How often the map must be drawn anew for the animals' gait while some stand on its own in view, times a second: a walk
 * cycle's frames (`ANIMAL_WALK_FRAMES` of the bake) at a few strides a second (`GAIT_HZ` of them each second). */
export const GAIT_HZ = 10;
/** An animal stands on its own (and so moves at the gait's pace) where its body is this many pixels long at least
 * (swarm.wgsl `ONE_BY_ONE_PX`); under that it melts into its herd's patch, which does not move at the page's pace. */
const SINGLE_FROM_PX = 1.2;

/** The four-wide members of the animals' uniforms before the takers' slots (lib/herd_marks.wgsl `Herds`), and all of them. */
const HEAD_VEC4S = 5;
const UNIFORM_VEC4S = HEAD_VEC4S + WINDOW * WINDOW * SLOTS * SLOT_TEXELS;

/** The animals over the live map: what it reads (`set`), drawn by the GPU at every frame. */
export class Creatures implements GpuLayer {
  /** The live map, whose ground the animals stand on (none: a tape's map, no animal drawn). */
  land: Land | null = null;
  /** The clocks at the moment of a draw: by default the world at rest on its frame, the page's own time. */
  clocks: () => Clocks = () => ({ share: 1, world: this.year, real: performance.now() / 1000 });
  private world: World | null = null;
  private year = 0;
  /** The takers of the frame before and of the frame now, as the core sent them: the buffer of the frame now, to tell a
   * new one by. */
  private before: TakerCell[] | null = null;
  private after: TakerCell[] = [];
  private source: Uint8Array | null = null;
  private table: Float32Array | null = null;
  private due = false;
  /** The bindings the cover's draw reads the animals by, as `prepare` decided (blank ones where no animal is drawn), and the
   * blank ones. */
  private seen: Draw['binds'] = {};
  private blank: Draw['binds'] | null = null;
  private inView = false;
  /** Whether a pixel of the last view takes so little that animals stand on their own in it. */
  private near = false;

  /** The takers `takers` (tape/src/herds.rs; the same buffer while they did not change) of world `w` at its frame, or none
   * (another view than the earth's, or a tape). */
  set(w: World | null, takers: Uint8Array | null): void {
    if (!w || !takers || !w.meta.herds) { this.world = null; this.source = null; this.before = null; this.after = []; return; }
    if (w !== this.world) { this.world = w; this.source = null; this.before = null; this.after = []; }
    this.year = w.meta.frames[0].year;
    if (takers === this.source) return;
    this.before = this.source ? this.after : null;
    this.after = readTakers(takers, w.meta.herds);
    this.source = takers;
    this.due = true;
  }

  /** Make the table of slots of the takers, as they are now (`slotTable`). */
  private upload(w: World): void {
    if (!this.due && this.table) return;
    const m = w.meta;
    this.table = slotTable(this.before, this.after, m.w, m.h, m.herds!.slots);
    this.due = false;
  }

  /** Decide the draw of the animals on a map whose corner is at (ox, oy) and whose square takes `s` css px, `d` px of the
   * target and `seen` px of the screen a css px, in a view `W` x `H` css px of which only the part `clip` of the target
   * (x, y, w, h px) is drawn where given, . */
  prepare(gpu: Gpu, ox: number, oy: number, s: number, d: number, seen: number, W: number, H: number, _now: number, _waiting: string[], clip?: number[]): void {
    this.seen = this.blank ??= { 3: new Uniforms(UNIFORM_VEC4S).buffer };
    this.inView = false; this.near = false;
    const w = this.world, laws = this.land?.lawBinds(gpu);
    if (!w || !laws || !this.source) return;
    const m = w.meta, mpp = m.cell_m / s;
    if (mpp / seen > SHOWN_FAR_M) return;
    // The map's part of the view, on whole device pixels, inside the clip (vegetation.ts `prepare`).
    const c = clip ?? [0, 0, Infinity, Infinity];
    const x0 = Math.max(Math.floor(Math.max(ox, 0) * d), c[0]), y0 = Math.max(Math.floor(Math.max(oy, 0) * d), c[1]);
    const x1 = Math.min(Math.ceil(Math.min(ox + m.w * s, W) * d), c[0] + c[2]), y1 = Math.min(Math.ceil(Math.min(oy + m.h * s, H) * d), c[1] + c[3]);
    if (x1 <= x0 || y1 <= y0) return;
    // Takers stand in view: some cell that holds them meets the squares in sight.
    const [west, north, east, south] = [-ox / s, -oy / s, (W - ox) / s, (H - oy) / s];
    const longest = Math.max(0, ...this.after.filter(cell => cell.east > west && cell.west < east && cell.south > north && cell.north < south)
      .flatMap(cell => cell.slots.map(t => lengthOf(t.adultKg > 0 ? t.adultKg : t.youngKg))));
    this.inView = longest > 0;
    if (!this.inView) return;
    this.near = baked() > 0 && longest >= SINGLE_FROM_PX * mpp / seen;
    // The squares the draw covers are the window of the squares whose takers it holds (a view of more draws none).
    const span = [x0, x1, y0, y1].map((v, i) => Math.floor(((v / d - (i < 2 ? ox : oy)) * mpp) / m.cell_m - (i % 2 ? 1e-9 : 0)));
    if (span[1] - span[0] >= WINDOW || span[3] - span[2] >= WINDOW) return;
    this.upload(w);
    const site = m.cell_m / SITES_SIDE;
    // The draw's corner as a site cell and the metres into it, in double precision, so the GPU's single precision only counts
    // metres inside a site cell.
    const at = [(x0 / d - ox) * mpp, (y0 / d - oy) * mpp], whole = at.map(v => Math.floor(v / site)), into = at.map((v, i) => v - whole[i] * site);
    const clocks = this.clocks(), detail = groundDetail(gpu);
    const u = new Uniforms(UNIFORM_VEC4S).vec4(into[0], into[1], mpp / d, mpp / seen).ivec4(whole[0], whole[1], m.w, m.h)
      .vec4(m.cell_m, SITES_SIDE, this.land!.slopeRead(), ANIMAL_ALPHA).vec4(clocks.share, clocks.world, clocks.real, detail.w > 1 && baked() > 0 ? 1 : 0).ivec4(span[0], span[2]);
    new Float32Array(u.buffer, 16 * HEAD_VEC4S).set(windowOf(this.table!, m.w, m.h, m.herds!.slots, span[0], span[2]));
    this.seen = { 3: u.buffer };
  }

  /** The bindings the cover's draw reads the animals by (vegetation.ts). */
  binds(): Draw['binds'] { return this.seen; }

  /** The animals draw nothing of their own: the cover draws them (`binds`). */
  draw(_p: Pass): void {}

  /** The animals draw nothing into the ground's own draw. */
  under(): Draw['binds'] { return {}; }

  /** Whether the map must be drawn anew for the animals' gait (`GAIT_HZ`): some stand on their own in view. */
  wantsRedraw(): boolean { return this.near; }
}
