// The live map as the GPU draws it (web/shaders/land.wgsl): the ground from its tiles (ground.ts), the state from the
// cells' table the world's worker sends with each frame (tape/src/table.rs), what runs through each of the terrain's
// samples (sent when it changed enough to show), and the numbers of the laws the core applies inside a cell. The page
// adds to the table what it decides itself: the ground's own colour and the sea, the land's ice, and the layer drawn.
import { Box, Draw, Gpu, Texture, Uniforms } from './gpu';
import { GroundTiles, Preview, TILE_FADE_MS } from './ground';
import { World, plane, decode } from './data';
import { MapLook, earthUniforms } from './field-window';
import { Wet, seaSquares } from './earth';
import { half, unhalf } from './canopy';
import type { CellTable } from './cell-table';
import { groundDetail } from './detail';
import { DAY_S, between } from './between';
import { floodSamples, floodSilt, floodSwollen, standingOf } from './flood-state';
import type { Swollen } from './flood-state';
import type { CourseFrame } from './flood-course';
import { Felling } from './flood-felling';
import { BIND, TABLE_PLANE, TABLE_PLANES, TABLE_ROW, TABLE_SATURATED_AT } from './layout';

/** The numbers of the laws inside a cell as the core sends them (wasm/src/lib.rs `meta`, `Physics`), the discharge per
 * metre a css pixel takes past which a channel shows as a line, m³/s per m, and that line's law (its css pixels, the
 * power it widens by, the most times: tape/src/ground/channels.rs `LINE_PX`), and the volume of a mol of the key
 * liquid, m³. */
export interface Laws { soil_m: number; wet_depth: number; rooted_from: number; channel_width: number; channel_width_exp: number; channel_depth: number; channel_depth_exp: number; line: number; line_law: [number, number, number]; flood: number; station: number; film: number; flood_load: number; liquid_m3: number }
/** How many times its mean depth a channel's water is deepest in its thread (a parabola across: land.wgsl `BED_MIDDLE`). */
export const THREAD_DEEP = 1.5;
/** A channel that carries `q` m³/s as the map draws it (rock_channel.wgsl `banks_of`, `channel_of`): the width of its water at that
 * flow, m (the bed its floods cut, `Laws.flood` times the flow wide, of which the water takes `flood` to the power minus
 * `station`), and its mean depth, m; the water is `THREAD_DEEP` times as deep in its thread. */
export function channelAt(l: Laws, q: number): { width: number; depth: number } {
  return { width: l.channel_width * (l.flood * q) ** l.channel_width_exp * l.flood ** -l.station, depth: l.channel_depth * q ** l.channel_depth_exp };
}
/** The least metres a pixel takes that the live map's draws say (draw.wgsl `least_e`), the most first: a draw whose
 * pixels take `e` m says the largest no more than `LEAST_SPARE` of `e` (else none), so its detail is chosen in these
 * steps and the picture of a view does not change with each step of a zoom. */
const LEAST_STEPS_M = [30, 3, 1, 0.5];
/** The share of the metres a pixel takes that the least is chosen within, so every pixel of the draw takes at least
 * that many (they differ by a pixel's rounding). */
const LEAST_SPARE = 0.99;
/** The most winds of frames before that are kept on the GPU (`Land.pastWind`): one to each picture that may be shown with
 * its moving water (the pictures drawn whole and the sharp ones, each in turn, map.ts `PICTURE_TURNS`). */
const PAST_WINDS = 6;
/** The least metres a pixel takes that a draw of the live map whose pixels take `e` m says (`LEAST_STEPS_M`). */
export function leastOf(e: number): number { return LEAST_STEPS_M.find(m => m <= e * LEAST_SPARE) ?? 0; }

/** The terrain's samples: across, down, and their depth. */
export interface SamplesOf { across: number; down: number; depth: number }

/** The ground's slope at the view's depth is read as a square's slope (for its shading and its rock) times its texel's
 * size over a square's to this power, and no less than `SLOPE_LEAST` times it: the slope over a short run is steeper
 * than over a long one, and the map shades and colours slopes as they look from afar. */
const SLOPE_POWER = 0.5, SLOPE_LEAST = 0.15;
/** A sea shore is sand up to this height over the liquid's surface, m (colour_spot.wgsl `beach`). */
const BEACH_M = 5;
/** The bytes of a layer view over which an empty point fades into a full one (colour.wgsl `in_view_of`): of a log layer,
 * whose least bytes are next to nothing; a layer of another scale fades over its first byte alone, as its least value
 * is a value like any other (a share of none). */
const OVER_FADE = 64;
/** The level a pond no body holds is drawn at, m below 0 (land.wgsl `NO_LIQUID_M`): under any ground. */
const NO_POND_M = 1000;
/** Before the rock of the samples came, the ground is drawn as if its loose ground were this deep, m: no bed shows. */
const NO_ROCK_YET_M = 1;
/** The planes of the rock of the samples, one under the other (rock.wgsl `LOOSE_PLANE`...). */
const ROCK_PLANES = 4;
/** Of the uniforms of land.wgsl (`Land`), four-wide members. */
const LAND_VEC4S = 9;
/** The open low ground freezes cell by cell, and its cells are blocks of squares (8 km: the core's coarse low ground), so
 * an open sea square's ice and temperature are drawn blurred over the open sea squares about it, by a Gaussian of
 * `SEA_BLUR` squares out to `SEA_REACH`: the ice's edge follows a smooth field through the blocks' values, and the same
 * ice is drawn on the mean. A square is open sea where it is the sea's and its ground lies `OPEN_SEA_M` under its
 * surface on the mean: a coast's squares hold land, whose ice is its snow. */
const SEA_BLUR = 1.5, SEA_REACH = 4, OPEN_SEA_M = 20;
/** The surface of water moves with the real time (lib/motion.wgsl, lib/running.wgsl) as far as a pixel can take: a body of
 * standing liquid's gust lanes (water.wgsl `GUST_LANE_M`, 450 m wide) show from 6 pixels wide (`SWAY_PX`), so to `WATER_SHOWS_E`
 * m a pixel; a channel's rolls (running.wgsl `ROLL_LONGEST_M`) to the same on water at least `WATER_PX` pixels wide. */
const WATER_SHOWS_E = 75, WATER_PX = 1;
/** A plume (drawing only: the core moves no currents in a body of liquid): what a river brings into standing liquid,
 * kg/s, is in the river's own water at its mouth, its discharge (no less than `MUD_Q_LEAST` m³/s): its load there, g/m³,
 * held to `MUD_PLUME_MOST_G`. That water spreads over the body as a layer `MUD_PLUME_DEEP_M` thick for
 * `MUD_PLUME_DAYS` before its load is mixed down and settled (a river's plume is a fresh layer a metre or so thick over
 * the body's water, its mud settling out within hours to days; from memory): the load falls by e over the radius of the
 * area the river fills in that time, no more than `MUD_PLUME_MOST_M`, out to where it falls to `MUD_CLEAR_G` g/m³; a
 * plume narrower than a sample (125 m) is drawn as its mean over the sample. So a river's plume is as wide as its
 * discharge makes it, and it shows the farther the more load it brings. */
const MUD_Q_LEAST = 0.01, MUD_PLUME_MOST_G = 2e4, MUD_PLUME_DEEP_M = 1, MUD_PLUME_DAYS = 1, MUD_PLUME_MOST_M = 8000, MUD_CLEAR_G = 1;

export class Land {
  /** The screen's pixels a css pixel, which the detail drawn is chosen by (map.ts `drawMap`): a picture drawn at fewer
   * pixels and stretched is the same picture, and what is sized in css pixels does not change. */
  drawn = devicePixelRatio;
  /** The table's two frames, the latest and under it the frame before (land.wgsl `between_table_rows`): each `TABLE_PLANES`
   * planes of `rows` rows (one frame's `rows`). */
  private data: Float32Array | null = null;
  private tex: Texture | null = null;
  private due = false;
  /** The rows of the table's texture: its planes, then the ponds' levels and fetches. */
  private rows = 0;
  /** The melting point of the frozen cover, K (0: none), and the sea's level, m (the lowest body's), as the table last
   * said. */
  private melt = 0;
  private sea = 0;
  /** The bytes of the layer shown over which an empty point fades into a full one (`OVER_FADE`). */
  private fade = OVER_FADE;
  /** What runs through each sample, m³/s, and what its channel's liquid carries, g/m³, as 16-bit floats, a texel a
   * sample (none before the world's worker sent them); the plumes spread into the bodies of liquid (`plumesIn`); how far
   * edits moved each sample's ground since the samples the core was told the page shows (`preview`), m, and the box of
   * samples that holds what moved (null: none); the three and the plumes' load as the GPU reads them, whether they are
   * to be made and sent anew (a new discharge) and whether the plumes are to be laid anew, the windows of samples the
   * plumes were laid in (rows from, to, columns from, to), and the box of them to send where only what edits moved
   * changed (null: none). */
  private flows: Texture | null = null;
  private discharge: Uint16Array;
  private plumes: Uint8Array = new Uint8Array(0);
  /** The flood the surges left (wasm/src/lib.rs `flood`): its samples' depth standing, deepest and wrack, and its swollen
   * channels' width and depth; the flood's texels as the GPU holds them, the latest and under it the frame before
   * (`floodOf`). */
  private flood: Uint8Array = new Uint8Array(0);
  /** The water the floods left standing and the silt they carried out, as the live layer draws them (flood-state.ts
   * `standingOf`; null: none). */
  standing: CourseFrame | null = null;
  private floods: Texture | null = null;
  private floodData: Uint16Array | null = null;
  private floodDue = true;
  /** The trees a flood's course breaks as its front passes (flood-felling.ts), set by the flood's layer. */
  readonly felling = new Felling();
  /** The channels the course under way swells and the samples it marks as flooded (`CourseFrame.swollen`, `marked`), set
   * by the flood's layer (`courseOn`). */
  private courseSwollen: Swollen[] = [];
  private courseMarked: number[] = [];
  /** The frame the table was last set for (`between.frames`), and whether the flows and the flood are to turn their
   * latest into the frame before when they are next made (a frame arrived since). */
  private frameSeen = -1;
  private turnDue = false;
  private moved: Float32Array;
  private movedIn: Box | null = null;
  private flowsData: Uint16Array | null = null;
  /** The wind of the world's squares (m/s east, south; a half float each) as the GPU reads it, the latest frame's over
   * the frame before's (lib/motion.wgsl `wind_in`), the texture, and whether it is to be sent; and the squares that hold
   * liquid (`Wet.wet`), over which standing liquid's waves move. */
  private wind: Texture | null = null;
  private windData: Uint16Array | null = null;
  private windDue = false;
  /** The winds of frames before, each in a texture of its own, the latest last: a picture's moving water is lit by the
   * wind it was drawn with (`stillBinds`). */
  private pastWinds: { data: Uint16Array; t: Texture }[] = [];
  private liquid: Uint8Array = new Uint8Array(0);
  private flowsDue = true;
  private plumesDue = false;
  private plumed: [number, number, number, number][] = [];
  private movedBox: Box | null = null;
  /** The version of the world's samples the core was last told the page's ground shows (`Live.groundShown`): the
   * preview of edits is of what moved since; and the version the tiles draw the preview over (NaN: none). */
  told: number;
  private over: number;
  /** The rock of each sample on the GPU (ground.ts `rock`), and the version of the ground's rock it holds (ground.ts
   * `rockVersion`; before it came: loose ground of `NO_ROCK_YET_M` everywhere). */
  private rock: Texture | null = null;
  private rockAt = -1;
  /** The rock as the GPU holds it: the ground's own (ground.ts `rock`, one copy on the page), in which the loose ground
   * of the samples edits moved since it came is set as the core will build them (`preview`). Of each sample, whether
   * the preview sets it (`laid`), the loose ground it sets, m, and the ground's own loose ground there that it took the
   * place of (to put back; known once the rock came); the box of the samples it sets (null: none); the box of the
   * rock's first plane still to send, and the rows of all four planes a build laid anew still to send (`rockLaid`;
   * none: null). */
  private rockShown: Uint16Array | null = null;
  private laid: Uint8Array;
  private loose: Float32Array;
  private own: Uint16Array;
  private looseIn: Box | null = null;
  private rockBox: Box | null = null;
  private laidRows: [number, number] | null = null;
  /** Of each square, the mean of its samples' shares of coarse and fine grain (the rock's third plane), and the version
   * of the rock they are of (`grainShift`). */
  private grainOf: { version: number; coarse: Float32Array; fine: Float32Array } | null = null;
  /** The rows of samples a build laid anew in the rock since the grain was last summed (`grainShift`; none: null). */
  private grainRows: [number, number] | null = null;
  /** How many times the table, the flows or the rock were sent to the GPU (`lawBinds`): what is drawn from them changed. */
  private written = 0;

  /** `version`: the version of the world's samples `tiles` are made of. */
  constructor(readonly tiles: GroundTiles, readonly laws: Laws, readonly samples: SamplesOf, version: number) {
    const n = samples.across * samples.down;
    this.discharge = new Uint16Array(2 * n);
    this.moved = new Float32Array(n);
    this.laid = new Uint8Array(n); this.loose = new Float32Array(n); this.own = new Uint16Array(n);
    this.told = this.over = version;
    tiles.onRows = rows => this.rockLaid(rows);
  }

  /** A build laid the rows of samples `rows` [from, to) anew in the rock (ground.ts `rebuilt`, in place: the rock the
   * GPU holds is the same array): the preview's loose ground is set again over those rows, all four planes of them are
   * sent, and the grain of their squares is summed again. */
  private rockLaid(rows: [number, number]): void {
    this.grainRows = rowsOf(rows, this.grainRows);
    if (!this.rockShown) return;
    if (this.looseIn) this.overlay(this.looseIn, rows);
    this.laidRows = rowsOf(rows, this.laidRows);
  }

  /** Once the ground in view shows a version of the samples the core was not told of, tell it (`core`): what edits moved
   * since is then drawn. */
  tell(core: { groundShown(version: number): void } | null): void {
    const v = this.tiles.shownVersion();
    if (!core || v === null || v === this.told) return;
    this.told = v;
    core.groundShown(v);
  }

  /** What edits moved the ground since the samples of a version (wasm/src/edit.rs `preview`, `over`): drawn over the
   * tiles made of those samples alone (land_cells.wgsl `moved_at`), till the tiles of the samples built again come. A whole
   * preview takes the place of what was held; a part (a paint's) is set over it, in its window alone, and only that
   * window is sent to the GPU. */
  preview(p: Preview): void {
    const across = this.samples.across, [x0, y0, w, h] = p.window, box: Box | null = w * h > 0 ? p.window : null;
    if (!p.part) this.clearPreview();
    for (let y = 0; y < h; y++) this.moved.set(p.dh.subarray(y * w, (y + 1) * w), (y0 + y) * across + x0);
    this.movedIn = boxOf(this.movedIn, box);
    this.movedSent(box);
    // (Over no tile where nothing moved: the map reads none of it.)
    const over = this.movedIn ? p.over : NaN;
    if (!Object.is(over, this.over)) { this.over = over; this.tiles.previewOver(over); }
    // The loose ground of the samples it moved, set in the rock the GPU holds.
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) this.layLoose((y0 + y) * across + x0 + x, p.loose[y * w + x]);
    this.looseIn = boxOf(this.looseIn, box);
    if (this.rockShown) this.rockBox = boxOf(this.rockBox, box);
  }

  /** The preview held taken away: what edits moved back to none, and the ground's own loose ground put back in the rock
   * the GPU holds. */
  private clearPreview(): void {
    const across = this.samples.across, was = this.movedIn, rock = this.rockShown;
    forBox(was, across, k => { this.moved[k] = 0; });
    this.movedSent(was);
    this.movedIn = null;
    forBox(this.looseIn, across, k => {
      if (rock && this.laid[k]) rock[4 * k] = this.own[k];
      this.laid[k] = 0;
    });
    if (rock) this.rockBox = boxOf(this.rockBox, this.looseIn);
    this.looseIn = null;
  }

  /** Of the flows the GPU holds, the samples of box `box` take what edits moved now, and are sent. */
  private movedSent(box: Box | null): void {
    const d = this.flowsData;
    if (!d || !box) return;
    forBox(box, this.samples.across, k => { d[4 * k + 2] = half(this.moved[k]); });
    this.movedBox = boxOf(this.movedBox, box);
  }

  /** The preview sets the loose ground of sample `k` to `m` m: in the rock the GPU holds, the ground's own kept first. */
  private layLoose(k: number, m: number): void {
    const rock = this.rockShown;
    if (rock && !this.laid[k]) this.own[k] = rock[4 * k];
    this.laid[k] = 1; this.loose[k] = m;
    if (rock) rock[4 * k] = half(m);
  }

  /** In the rock the GPU holds (`rockShown`), anew from the ground's own, the loose ground of the samples of box `box`
   * the preview sets, the ground's own there kept; only in the rows of samples `rows` [from, to) where given. */
  private overlay(box: Box, rows?: [number, number]): void {
    const rock = this.rockShown!, [x0, y0, w, h] = box, from = rows ? Math.max(rows[0], y0) : y0, to = rows ? Math.min(rows[1], y0 + h) : y0 + h;
    forBox([x0, from, w, to - from], this.samples.across, k => {
      if (!this.laid[k]) return;
      this.own[k] = rock[4 * k];
      rock[4 * k] = half(this.loose[k]);
    });
  }

  /** Where load came into a body of liquid in the last month, `bytes` (a sample, u32, and kg/s, f32, each: wasm/src/lib.rs
   * `plumes`): spread into the flows the GPU reads when they are new (`plumesAgain`). */
  plumesIn(bytes: Uint8Array): void {
    // (Each frame brings its own bytes: only new plumes make the flows again.)
    if (bytes.length === this.plumes.length && bytes.every((b, i) => b === this.plumes[i])) return;
    this.plumes = bytes;
    this.plumesDue = true;
  }

  /** The flood the surges left on the land, `bytes` (wasm/src/lib.rs `flood`): laid into the flows (the swollen channels) and
   * the flood's texture (`floodOf`) the GPU reads when it is new. */
  floodIn(bytes: Uint8Array): void {
    if (bytes.length === this.flood.length && bytes.every((b, i) => b === this.flood[i])) return;
    this.flood = bytes;
    this.standing = standingOf(floodSamples(bytes), floodSilt(bytes), this.samples.across);
    this.flowsDue = this.floodDue = true;
    this.flowVersion++;
    this.reads = null;
  }

  /** What the course under way does to the map's ground now, `f` (null: no course, the map shows the laid world): the
   * channels it swells, laid into the flows, and the samples it marks as flooded, laid into the flood's texture as the
   * laid flood's mark (`floodOf`), when they are next made. Whether they changed. */
  courseOn(f: CourseFrame | null): boolean {
    const swollen = f?.swollen ?? [], marked = f?.marked ?? [];
    const swell = swollen !== this.courseSwollen && (swollen.length > 0 || this.courseSwollen.length > 0);
    const mark = marked !== this.courseMarked && (marked.length > 0 || this.courseMarked.length > 0);
    [this.courseSwollen, this.courseMarked] = [swollen, marked];
    if (swell) { this.flowsDue = true; this.flowVersion++; this.reads = null; }
    if (mark) this.floodDue = true;
    return swell || mark;
  }

  /** Into the flows `out`: each swollen channel's discharge, of the floods laid and of the course under way, the one
   * whose width the law gives it (so the page draws the channel the core says, by one rule while a course runs and once
   * it is laid: `flow::swollen`), and its load, the flood's in the share of that discharge the flood adds. */
  private layChannels(out: Uint16Array): void {
    const n = this.samples.across * this.samples.down, l = this.laws;
    for (const { k, width } of [...floodSwollen(this.flood), ...this.courseSwollen]) {
      if (k >= n || !(width > 0)) continue;
      const q = this.swollenFlow(width), was = unhalf(out[4 * k]);
      if (q <= was) continue;
      out[4 * k] = half(q);
      out[4 * k + 1] = half(unhalf(out[4 * k + 1]) + (l.flood_load - unhalf(out[4 * k + 1])) * (q - was) / q);
    }
  }

  /** The discharge of a channel swollen to the width `width`, m³/s: the bed is the channel law at `flood` times the flow,
   * and that flow's width is the swollen channel's. */
  private swollenFlow(width: number): number { return (width / this.laws.channel_width) ** (1 / this.laws.channel_width_exp) / this.laws.flood; }

  /** How many times what runs through the samples or what the floods hold changed (the walk's `version` follows it). */
  flowVersion = 0;
  /** What the CPU reads of the flows (`flowAt`, `floodAt`), made of the latest numbers once asked (null: to be made). */
  private reads: { flow: Map<number, number>; stands: Map<number, number> } | null = null;

  /** What runs through sample `k` of the terrain, m³/s, as the GPU reads it (`flowsOf`): the discharge, or the flow of a
   * channel a flood swells where that is more. */
  flowAt(k: number): number { return this.flowReads().flow.get(k) ?? unhalf(this.discharge[2 * k]); }

  /** The depth the liquid of the floods the core left stands over sample `k`'s ground, m (0: none). */
  floodAt(k: number): number { return this.flowReads().stands.get(k) ?? 0; }

  private flowReads(): { flow: Map<number, number>; stands: Map<number, number> } {
    if (this.reads) return this.reads;
    const n = this.samples.across * this.samples.down, flow = new Map<number, number>(), stands = new Map<number, number>();
    for (const { k, width } of [...floodSwollen(this.flood), ...this.courseSwollen]) {
      if (k < n && width > 0) flow.set(k, Math.max(flow.get(k) ?? 0, this.swollenFlow(width), unhalf(this.discharge[2 * k])));
    }
    for (const f of floodSamples(this.flood)) if (f.k < n && f.stands > 0) stands.set(f.k, f.stands);
    return (this.reads = { flow, stands });
  }

  /** The flood's texture, a texel a sample, of the latest frame, then under it the frame before (`turnDue`: the latest as
   * it was; else the frame before as it stood): the depth its liquid stands over the sample's ground, m, the debris it laid
   * there, kg/m², the third left 0, and 1 where it stood (its mark, `FloodSample.deepest`, and where the course under way
   * has flooded so far, `courseOn`; lib/rock_flows.wgsl `flood_at`). The silt it carried out is the live layer's to draw
   * (`standing`). */
  private floodOf(): Uint16Array {
    const s = this.samples, n = s.across * s.down, out = new Uint16Array(8 * n), was = this.floodData, flood = floodSamples(this.flood);
    if (was?.length === out.length) out.set(was.subarray(this.turnDue ? 0 : 4 * n, this.turnDue ? 4 * n : 8 * n), 4 * n);
    for (const f of flood.filter(f => f.k < n)) { out[4 * f.k] = half(f.stands); out[4 * f.k + 1] = half(f.wrack); out[4 * f.k + 3] = half(f.deepest > 0 ? 1 : 0); }
    for (const k of this.courseMarked.filter(k => k < n)) out[4 * k + 3] = half(1);
    if (was?.length !== out.length) out.copyWithin(4 * n, 0, 4 * n);
    return out;
  }

  /** The flows the GPU reads (`flowsData`), made whole: the samples' discharge and load, how far edits moved each
   * sample's ground (`preview`), and the plumes' load (`layPlumes`), of the latest frame, then under it the frame before
   * (the latest as it was where `turnDue`, else as it stood). */
  private flowsOf(): Uint16Array {
    const s = this.samples, n = s.across * s.down, first = !this.flowsData, out = this.flowsData ?? new Uint16Array(8 * n);
    if (this.turnDue) out.copyWithin(4 * n, 0, 4 * n);
    for (let k = 0; k < n; k++) { out[4 * k] = this.discharge[2 * k]; out[4 * k + 1] = this.discharge[2 * k + 1]; out[4 * k + 2] = half(this.moved[k]); out[4 * k + 3] = 0; }
    this.plumed = [];
    this.layPlumes(out);
    this.layChannels(out);
    if (first) out.copyWithin(4 * n, 0, 4 * n);
    return out;
  }

  /** In the flows the GPU reads, the plumes laid anew: the windows the last were laid in cleared, then the new laid
   * (`layPlumes`); the rows of samples [from, to) they span (null: none). */
  private plumesAgain(out: Uint16Array): [number, number] | null {
    const across = this.samples.across, was = this.plumed;
    for (const [y0, y1, x0, x1] of was) for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) out[4 * (j * across + i) + 3] = 0;
    this.plumed = [];
    this.layPlumes(out);
    const all = [...was, ...this.plumed];
    return all.length ? [Math.min(...all.map(p => p[0])), Math.max(...all.map(p => p[1])) + 1] : null;
  }

  /** Into the flows `out`, each plume's load (`MUD_PLUME_DAYS`) where it is more than another's there, and the window
   * of samples each is laid in (`plumed`). */
  private layPlumes(out: Uint16Array): void {
    const s = this.samples, view = new DataView(this.plumes.buffer, this.plumes.byteOffset, this.plumes.byteLength);
    const sampleM = (this.tiles.map.cell_m * this.tiles.map.w) / s.across;
    for (let p = 0; p + 8 <= this.plumes.byteLength; p += 8) {
      const k = view.getUint32(p, true), kg = view.getFloat32(p + 4, true), x = k % s.across, y = Math.floor(k / s.across);
      if (!(kg > 0) || k >= s.across * s.down) continue;
      // The river's discharge at its mouth: the most of the sample and those about it (under a body none runs).
      let q = 0;
      for (let j = Math.max(0, y - 1); j <= Math.min(s.down - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(s.across - 1, x + 1); i++) q = Math.max(q, unhalf(this.discharge[2 * (j * s.across + i)]));
      const flow = Math.max(q, MUD_Q_LEAST), at = Math.min((1000 * kg) / flow, MUD_PLUME_MOST_G);
      const fall = Math.min(Math.sqrt((flow * MUD_PLUME_DAYS * DAY_S) / (Math.PI * MUD_PLUME_DEEP_M)), MUD_PLUME_MOST_M) / sampleM;
      // A plume narrower than a sample is its mean over the sample: its e-fold's area, 2π fall², over the sample's.
      // and is drawn falling by e over a sample at least, so no sample's square shows.
      const mean = at * Math.min(1, 2 * Math.PI * fall * fall), spread = Math.max(fall, 1);
      const r = Math.ceil(spread * Math.log(Math.max(mean / MUD_CLEAR_G, 1)));
      const y0 = Math.max(0, y - r), y1 = Math.min(s.down - 1, y + r), x0 = Math.max(0, x - r), x1 = Math.min(s.across - 1, x + r);
      this.plumed.push([y0, y1, x0, x1]);
      for (let j = y0; j <= y1; j++) {
        for (let i = x0; i <= x1; i++) {
          const d = Math.hypot(i - x, j - y), c = mean * Math.exp(-d / spread), t = 4 * (j * s.across + i) + 3;
          if (d <= r && c > unhalf(out[t])) out[t] = half(c);
        }
      }
    }
  }

  /** The table of frame 0 of world `w`: the core's rows `rows` (the melting point, then a row a square, then each
   * square's kinds of cover, the places of its patches and their dead walls, which canopy.ts reads, then the level of
   * each pond, then its
   * fetch, last the kinds a square holds), the samples'
   * discharge and load if they came since (`discharge`, else null), its wet squares `wet`, and the layer `look` draws. The ponds
   * lie in rows under the planes, two a texel, each its level and its fetch (land_tile.wgsl `pond_texel`; a level no body
   * holds far below any ground); the tiles draw their shores at these levels (ground.ts `stand`). */
  set(w: World, table: CellTable, discharge: Uint16Array | null, wet: Wet, look: MapLook): void {
    if (discharge) { this.discharge = discharge; this.flowsDue = true; this.flowVersion++; this.reads = null; }
    const { w: W, h: H } = w.meta, n = W * H, { row } = this.tiles.meta, { levels, fetches } = table, count = levels.length;
    // Number `k` of square `i`'s row: its cell's.
    const rowAt = (i: number, k: number) => table.rows[table.of[i] * table.len + k];
    this.tiles.stand(levels);
    this.rows = TABLE_PLANES * H + Math.ceil(count / 2 / W);
    const data = new Float32Array(4 * W * this.rows);
    for (let p = 0, at = 4 * TABLE_PLANES * n; p < count; p++, at += 2) { data[at] = Number.isNaN(levels[p]) ? -NO_POND_M : levels[p]; data[at + 1] = fetches[p]; }
    this.sea = levels.reduce((low, l) => (l < low ? l : low), Infinity);
    if (!Number.isFinite(this.sea)) this.sea = -NO_POND_M;
    const sea = seaSquares(wet, w.meta), ground = fromLand(['ground_r', 'ground_g', 'ground_b'].map(name => plane(w, 0, name)), wet.sea, W, H);
    // The land's mean height, ground temperature and ice of each square (the sea's squares' from the land nearest): the land a
    // coastal square of the open low ground holds is the land's, not its 8 km cell's.
    const [landZ, landT, landIce] = fromLand([TABLE_ROW.z, TABLE_ROW.t, TABLE_ROW.ice].map(k => { const v = new Float32Array(n); for (let i = 0; i < n; i++) v[i] = rowAt(i, k); return v; }), wet.sea, W, H);
    // The share of organic matter of each square's loose ground, which the Earth view darkens it by (land.wgsl).
    const organic = w.index.has('organic') ? decode(w, 0, 'organic') : new Float32Array(n);
    // The soil's grain the laws read, each cell's (`World::soil`), over its samples' as the rock draws them: what the
    // page adds to the samples' grain (land.wgsl `GRAIN_SHIFT`), so the ground drawn has the world's soil on its mean
    // and the samples' pattern inside a square.
    const coarse = w.index.has('coarse') ? decode(w, 0, 'coarse') : new Float32Array(n), fine = w.index.has('fine') ? decode(w, 0, 'fine') : new Float32Array(n);
    const samplesGrain = this.grainShift(W, H, coarse, fine);
    // The wetness index from which each square's land is saturated (the core's `inside::wet_ground`). The layer holds no
    // level where none of the land is saturated or the core has not yet told (both a share of none): there the index of
    // saturation is the layer's top, which only a channel reaches; where all of it is, its bottom.
    const saturated = decode(w, 0, 'lambda_sat'), wetShare = decode(w, 0, 'wet_share');
    const twiScale = w.meta.layers[w.index.get('lambda_sat')!];
    const saturatedFrom = (i: number) => (wetShare[i] <= 0 ? twiScale.max : wetShare[i] >= 1 ? twiScale.min : saturated[i]);
    // The year's rain on each square, m (`World::rain`, mol/m²/s, by the liquid's molar volume): where it is drawn as
    // a desert's ground (mark_plant.wgsl `desert_share`).
    const rain = w.index.has('rain') ? decode(w, 0, 'rain') : new Float32Array(n);
    const rainYearM = this.laws.liquid_m3 * w.meta.days_per_year * DAY_S;
    const shown = look.mode === 'layer' && w.index.has(look.layer) ? plane(w, 0, look.layer) : null;
    this.fade = shown && w.meta.layers[w.index.get(look.layer)!].scale !== 'log' ? 1 : OVER_FADE;
    // (Plane `k` of square `i` starts at 4 (k n + i); the data starts at 0 everywhere.)
    const at = (k: number, i: number) => 4 * (k * n + i);
    this.melt = table.melt;
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < row; c++) data[at(c >> 2, i) + (c & 3)] = rowAt(i, c);
      let a = at(TABLE_PLANE.surface, i);
      data[a] = ground[0][i] / 255; data[a + 1] = ground[1][i] / 255; data[a + 2] = ground[2][i] / 255; data[a + 3] = sea[i];
      data[at(TABLE_PLANE.landIce, i)] = landIce[i];
      data[at(TABLE_PLANE.landIce, i) + 2] = rain[i] * rainYearM;
      a = at(TABLE_PLANE.view, i);
      data[a] = shown ? shown[i] / 255 : 0; data[a + 1] = organic[i]; data[a + 2] = landT[i]; data[a + 3] = landZ[i];
      a = at(TABLE_PLANE.grainShift, i);
      data[a] = coarse[i] - samplesGrain.coarse[i]; data[a + 1] = fine[i] - samplesGrain.fine[i];
      data[at(TABLE_SATURATED_AT >> 2, i) + (TABLE_SATURATED_AT & 3)] = saturatedFrom(i);
    }
    const open = new Uint8Array(n);
    for (let i = 0; i < n; i++) open[i] = sea[i] > 0 && data[4 * i] < this.sea - OPEN_SEA_M ? 1 : 0;
    blurSea(data, open, W, H);
    // The sea's squares are marked by their air's fall with height as -(it + 1) (land_state.wgsl `state_on`): only a point
    // with one of them about it reads the land's own numbers.
    for (let i = 0; i < n; i++) if (wet.sea[i]) data[4 * i + 2] = -(data[4 * i + 2] + 1);
    // The frame before lies under the latest (land.wgsl `between_table_rows`): the latest as it stood where a frame arrived
    // since (`between.frames`), else the frame before as it stood, with the layer shown set anew (a look is not a frame).
    const len = data.length, was = this.data, both = new Float32Array(2 * len), turn = this.frameSeen !== between.frames;
    this.frameSeen = between.frames;
    both.set(data, 0);
    both.set(was?.length === both.length ? was.subarray(turn ? 0 : len, turn ? len : 2 * len) : data, len);
    if (!turn) for (let i = 0; i < n; i++) both[len + at(5, i)] = data[at(5, i)];
    if (turn) this.turnDue = this.flowsDue = this.floodDue = true;
    this.data = both;
    this.due = true;
    this.liquid = wet.wet;
    this.windIn(w, turn);
  }

  /** The wind of frame 0 of world `w` as the GPU reads it: the latest frame's squares over the frame before's (the latest
   * as it was where a frame arrived since, `turn`), calm where the world holds no wind. */
  private windIn(w: World, turn: boolean): void {
    const n = w.meta.w * w.meta.h, out = new Uint16Array(4 * n), was = this.windData;
    if (w.index.has('wind_u') && w.index.has('wind_v')) {
      const u = decode(w, 0, 'wind_u'), v = decode(w, 0, 'wind_v');
      for (let i = 0; i < n; i++) { out[2 * i] = half(u[i]); out[2 * i + 1] = half(v[i]); }
    }
    out.set(was?.length === out.length ? was.subarray(turn ? 0 : 2 * n, turn ? 2 * n : 4 * n) : out.subarray(0, 2 * n), 2 * n);
    this.windData = out;
    this.windDue = true;
  }

  /** Of each square of a map `W` x `H`, the mean of its samples' shares of coarse and fine grain as the rock draws
   * them; before the rock came, the cells' own (`coarse`, `fine`: no shift). */
  private grainShift(W: number, H: number, coarse: Float32Array, fine: Float32Array): { coarse: Float32Array; fine: Float32Array } {
    const r = this.tiles.rock, s = this.samples;
    if (!r) return { coarse, fine };
    const per = s.across / W, plane = 2 * 4 * s.across * s.down;
    // The squares of the samples' rows [from, to) summed anew: all of them where the rock came whole, else those of the
    // rows a build laid anew.
    let rows = this.grainRows;
    if (this.grainOf?.version !== this.tiles.rockVersion) { this.grainOf = { version: this.tiles.rockVersion, coarse: new Float32Array(W * H), fine: new Float32Array(W * H) }; rows = [0, s.down]; }
    this.grainRows = null;
    const out = this.grainOf;
    if (!rows) return out;
    const y0 = Math.floor(Math.floor(rows[0] / per) * per), y1 = Math.min(Math.ceil(Math.ceil(rows[1] / per) * per), s.down);
    out.coarse.fill(0, Math.floor(y0 / per) * W, Math.ceil(y1 / per) * W);
    out.fine.fill(0, Math.floor(y0 / per) * W, Math.ceil(y1 / per) * W);
    for (let y = y0; y < y1; y++) for (let x = 0; x < s.across; x++) {
      const i = Math.floor(y / per) * W + Math.floor(x / per), t = plane + 4 * (y * s.across + x);
      out.coarse[i] += unhalf(r[t]) / (per * per);
      out.fine[i] += unhalf(r[t + 1]) / (per * per);
    }
    return out;
  }

  /** How many times as steep the tiles' slope is read (colour.wgsl `Earth.look`.x, cells.wgsl `Cover.seen`.y), at the
   * depth of the tiles drawn (`SLOPE_POWER`, `SLOPE_LEAST`). */
  slopeRead(): number {
    const texel = 2 ** (this.tiles.map.square_depth - this.tiles.depth);
    return Math.max(texel ** SLOPE_POWER, SLOPE_LEAST);
  }

  /** The bindings land.wgsl reads on `gpu` in view `look` (`lawBinds` and colour.wgsl's), for a draw whose pixels lie as
   * `frame` says (field-window.ts `frameOf`), or null before the first table. */
  binds(gpu: Gpu, look: MapLook, frame: number[]): Draw['binds'] | null {
    const laws = this.lawBinds(gpu);
    if (!laws) return null;
    const m = this.tiles.map;
    const read = [this.slopeRead(), this.melt, BEACH_M, this.fade];
    return { ...laws, [BIND.earth]: earthUniforms(look, read, [0, 0, m.w * m.cell_m, m.h * m.cell_m], this.sea, frame), [BIND.detailTex]: groundDetail(gpu), [BIND.detailSampler]: 'tile' };
  }

  /** The wind the map draws with now (`windOf`'s numbers; null before any came): a picture keeps it beside its moving
   * water (beat.ts `Motion.wind`). */
  windNow(): Uint16Array | null { return this.windData; }

  /** The bindings the light pass of the moving water reads (shaders/still.wgsl) besides its picture and its two data
   * textures: the wind `wind` the picture was drawn with (`windNow`), and the ground's detail (the pass's own uniform is
   * the beat's, beat.ts). The light the picture was drawn with is taken away, so it is worked out with the wind it was
   * drawn with, never a later frame's. Null before the first table. */
  stillBinds(gpu: Gpu, wind: Uint16Array | null): Draw['binds'] | null {
    if (!this.data) return null;
    return { [BIND.detailTex]: groundDetail(gpu), [BIND.detailSampler]: 'tile', [BIND.windTex]: wind && wind !== this.windData ? this.pastWind(gpu, wind) : this.windOf(gpu), [BIND.windSampler]: 'smooth' };
  }

  /** The texture of the wind of a frame before, `data` (`windNow` as it was), made where none holds it; the oldest let go
   * past `PAST_WINDS`. */
  private pastWind(gpu: Gpu, data: Uint16Array): Texture {
    const found = this.pastWinds.find(p => p.data === data);
    if (found) return found.t;
    const w = this.tiles.map.w, t = gpu.texture('land', w, data.length / (2 * w), 'rg16float');
    gpu.write(t, data);
    this.pastWinds.push({ data, t });
    if (this.pastWinds.length > PAST_WINDS) gpu.drop(this.pastWinds.shift()!.t);
    return t;
  }

  /** Whether water that moves lies in the window of squares from (`x`, `y`), `w` x `h` of them, where a pixel takes `e` m:
   * a channel whose bed is `WATER_PX` pixels wide (the bed's width by the channel law at the flood's discharge; the
   * water fills most of it), or a square that holds liquid, while a pixel takes no more than `WATER_SHOWS_E` m. */
  watered(x: number, y: number, w: number, h: number, e: number): boolean {
    if (e > WATER_SHOWS_E) return false;
    const s = this.samples, per = s.across / this.tiles.map.w, l = this.laws, W = this.tiles.map.w;
    const sx0 = Math.max(0, Math.floor(x)), sx1 = Math.min(W - 1, Math.ceil(x + w)), sy0 = Math.max(0, Math.floor(y)), sy1 = Math.min(this.tiles.map.h - 1, Math.ceil(y + h));
    for (let r = sy0; r <= sy1; r++) for (let c = sx0; c <= sx1; c++) if (this.liquid[r * W + c]) return true;
    // The discharge whose bed is `WATER_PX` pixels wide.
    const least = (WATER_PX * e / l.channel_width) ** (1 / l.channel_width_exp) / l.flood;
    const x0 = Math.max(0, Math.floor(x * per)), x1 = Math.min(s.across - 1, Math.ceil((x + w) * per));
    const y0 = Math.max(0, Math.floor(y * per)), y1 = Math.min(s.down - 1, Math.ceil((y + h) * per));
    for (let r = y0; r <= y1; r++) for (let c = x0; c <= x1; c++) if (unhalf(this.discharge[2 * (r * s.across + c)]) >= least) return true;
    return false;
  }

  /** A terrain sample's side, m. */
  get sampleM(): number { return (this.tiles.map.cell_m * this.tiles.map.w) / this.samples.across; }

  /** The bindings of lib/land.wgsl on `gpu` (its uniforms, the tiles and the table), or null before the first table. */
  lawBinds(gpu: Gpu): Draw['binds'] | null {
    if (!this.data) return null;
    const m = this.tiles.map;
    if (this.tex && this.tex.h !== 2 * this.rows) { gpu.drop(this.tex); this.tex = null; }
    this.tex ??= gpu.texture('land', m.w, 2 * this.rows, 'rgba32float');
    if (this.due) { gpu.write(this.tex, this.data); this.due = false; this.written++; }
    const s = this.samples;
    this.flows ??= gpu.texture('land', s.across, 2 * s.down, 'rgba16float');
    if (this.flowsDue || !this.flowsData) { this.flowsData = this.flowsOf(); gpu.write(this.flows, this.flowsData); this.flowsDue = this.plumesDue = false; this.movedBox = null; this.written++; }
    if (this.plumesDue) {
      const rows = this.plumesAgain(this.flowsData);
      if (rows) this.movedBox = boxOf(this.movedBox, [0, rows[0], s.across, rows[1] - rows[0]]);
      this.plumesDue = false;
    }
    if (this.movedBox && this.flowsData) { gpu.writeBox(this.flows, this.flowsData, this.movedBox); this.movedBox = null; this.written++; }
    this.floods ??= gpu.texture('land', s.across, 2 * s.down, 'rgba16float');
    if (this.floodDue) { this.floodData = this.floodOf(); gpu.write(this.floods, this.floodData); this.floodDue = false; this.written++; }
    this.turnDue = false;
    this.rock ??= gpu.texture('land', s.across, ROCK_PLANES * s.down, 'rgba16float');
    if (this.rockAt !== this.tiles.rockVersion) {
      // (A new rock holds the ground's own everywhere: the preview is set in it anew.)
      const r = this.tiles.rock;
      this.rockShown = r;
      if (r && this.looseIn) this.overlay(this.looseIn);
      gpu.write(this.rock, this.rockShown ?? Uint16Array.from({ length: 4 * ROCK_PLANES * s.across * s.down }, (_, i) => (i % 4 || i >= 4 * s.across * s.down ? 0 : half(NO_ROCK_YET_M))));
      this.rockAt = this.tiles.rockVersion;
      this.rockBox = this.laidRows = null;
      this.written++;
    }
    if (this.laidRows && this.rockShown) {
      const [from, to] = this.laidRows;
      for (let p = 0; p < ROCK_PLANES; p++) gpu.writeBox(this.rock, this.rockShown, [0, p * s.down + from, s.across, to - from]);
      this.laidRows = null;
      this.written++;
    }
    if (this.rockBox && this.rockShown) {
      gpu.writeBox(this.rock, this.rockShown, this.rockBox);
      this.rockBox = null;
      this.written++;
    }
    const felled = this.felling.binds(gpu);
    if (felled.sent) this.written++;
    const t = this.tiles.textures(gpu), l = this.laws, tm = this.tiles.meta, moment = between.now();
    const u = new Uniforms(LAND_VEC4S).vec4(m.cell_m, m.w, m.h, m.square_depth).vec4(tm.size, tm.gutter, t.page.depth, tm.step_most)
      .vec4(t.now, TILE_FADE_MS, this.melt, l.line).vec4(l.soil_m, l.wet_depth, l.rooted_from, l.film).vec4(l.channel_width, l.channel_width_exp, l.channel_depth, l.channel_depth_exp)
      .vec4(s.across, s.down, s.depth, this.drawn).vec4(tm.along_wrap, l.flood, l.flood ** -l.station, l.flood_load).vec4(...l.line_law)
      .vec4(moment.share, moment.worldS / DAY_S, moment.realS, this.rows);
    return { [BIND.land]: u.buffer, [BIND.atlas]: t.atlas, [BIND.pages]: t.pages, [BIND.tileOf]: t.tiles, [BIND.table]: this.tex, [BIND.areas]: t.areas, [BIND.others]: t.others, [BIND.flows]: this.flows, [BIND.rockField]: this.rock, [BIND.floodTex]: this.floods, [BIND.windTex]: this.windOf(gpu), [BIND.windSampler]: 'smooth', ...felled.binds };
  }

  /** The wind's texture on `gpu` (a calm 1 x 2 texel one before any came), sent where it is new. */
  private windOf(gpu: Gpu): Texture {
    const m = this.tiles.map;
    if (this.wind && this.windData && this.wind.h !== 2 * m.h) { gpu.drop(this.wind); this.wind = null; this.windDue = true; }
    this.wind ??= gpu.texture('land', this.windData ? m.w : 1, this.windData ? 2 * m.h : 2, 'rg16float');
    if (this.windDue && this.windData) { gpu.write(this.wind, this.windData); this.windDue = false; this.written++; }
    return this.wind;
  }

  /** What the draws that read the live map's laws read (`lawBinds`) as it stands, as text, but for its real time (the
   * tiles' fade, the water's motion): it changes with what was sent to the GPU, the depth drawn, the pixels the detail is
   * chosen by and the share between the frames (between.ts). */
  contents(): string { return [this.written, this.tiles.written, this.tiles.depth, this.drawn, between.now().share].join(); }

  stop(gpu: Gpu | null): void {
    this.tiles.stop(gpu);
    if (gpu) for (const t of [this.tex, this.flows, this.rock, this.floods, this.wind, ...this.pastWinds.map(p => p.t)]) if (t) gpu.drop(t);
    this.felling.stop(gpu);
  }
}

/** The rows [from, to) that hold the rows `a` and `b` (null: none). */
function rowsOf(a: [number, number], b: [number, number] | null): [number, number] {
  return b ? [Math.min(a[0], b[0]), Math.max(a[1], b[1])] : a;
}

/** The box that holds boxes `a` and `b` (null: none). */
function boxOf(a: Box | null, b: Box | null): Box | null {
  if (!a || !b) return a ?? b;
  const x0 = Math.min(a[0], b[0]), y0 = Math.min(a[1], b[1]);
  return [x0, y0, Math.max(a[0] + a[2], b[0] + b[2]) - x0, Math.max(a[1] + a[3], b[1] + b[3]) - y0];
}

/** Run `f` on each sample of box `box` (null: none) of a grid `across` wide, row by row. */
function forBox(box: Box | null, across: number, f: (k: number) => void): void {
  if (!box) return;
  const [x0, y0, w, h] = box;
  for (let y = y0; y < y0 + h; y++) for (let k = y * across + x0; k < y * across + x0 + w; k++) f(k);
}

/** The open sea squares' ground temperature and ice (the first plane's second and fourth numbers) of the table `data`, `w`
 * x `h` squares, `open` 1 where open sea, blurred over the open sea squares about each (`SEA_BLUR`). */
function blurSea(data: Float32Array, open: ArrayLike<number>, w: number, h: number): void {
  const k = Array.from({ length: 2 * SEA_REACH + 1 }, (_, d) => Math.exp(-0.5 * ((d - SEA_REACH) / SEA_BLUR) ** 2));
  const was = data.slice(0, 4 * w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (open[i] <= 0) continue;
    let t = 0, ice = 0, sum = 0;
    for (let dy = -SEA_REACH; dy <= SEA_REACH; dy++) for (let dx = -SEA_REACH; dx <= SEA_REACH; dx++) {
      const yy = y + dy, xx = x + dx;
      if (yy < 0 || yy >= h || xx < 0 || xx >= w) continue;
      const j = yy * w + xx, wt = k[dx + SEA_REACH] * k[dy + SEA_REACH] * open[j];
      if (wt <= 0) continue;
      t += wt * was[4 * j + 1]; ice += wt * was[4 * j + 3]; sum += wt;
    }
    data[4 * i + 1] = t / sum; data[4 * i + 3] = ice / sum;
  }
}

/** Planes `planes` (a number a square) of the map's `w` x `h` squares with the squares marked in `other` (1 where
 * marked) taken from the nearest squares not marked, ring by ring (each the mean of its neighbours already found). The
 * open low ground is cells of 8 km, whose numbers are their liquid surface's: the land a coastal square of one holds is
 * the land's, so no 8 km square of the sea's numbers shows on a coast. */
function fromLand(planes: ArrayLike<number>[], other: ArrayLike<number>, w: number, h: number): Float32Array[] {
  const out = planes.map(p => Float32Array.from(p)), known = new Uint8Array(w * h), sum = [0, 0, 0];
  for (let i = 0; i < w * h; i++) known[i] = other[i] ? 0 : 1;
  // The ring found next: the squares not known with a known one about them, each once (`queued`).
  const queued = new Uint8Array(w * h);
  let ring: number[] = [];
  const queueAbout = (i: number) => {
    const x = i % w, y = (i / w) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy, j = yy * w + xx;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h || known[j] || queued[j]) continue;
      queued[j] = 1; ring.push(j);
    }
  };
  for (let i = 0; i < w * h; i++) if (known[i]) queueAbout(i);
  while (ring.length) {
    // Each square of the ring takes the mean of its neighbours known before the ring, then all of them are known.
    for (const i of ring) {
      const x = i % w, y = (i / w) | 0;
      let n = 0;
      sum[0] = sum[1] = sum[2] = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy, j = yy * w + xx;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h || !known[j]) continue;
        out.forEach((p, c) => (sum[c] += p[j]));
        n++;
      }
      out.forEach((p, c) => (p[i] = sum[c] / n));
    }
    const done = ring;
    ring = [];
    for (const i of done) known[i] = 1;
    for (const i of done) queueAbout(i);
  }
  return out;
}
