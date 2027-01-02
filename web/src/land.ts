// The live map as the GPU draws it (web/shaders/land.wgsl): the ground from its tiles (ground.ts), the state from the
// cells' table the world's worker sends with each frame (view/src/table.rs), what runs through each of the terrain's
// samples (sent when it changed enough to show), and the numbers of the laws the core applies inside a cell. The page
// adds to the table what it decides itself: the ground's own colour and the sea, the land's ice, and the layer drawn.
// The table is made in land-table.ts, the flows and the flood in land-flows.ts, the rock in land-rock.ts and the wind in
// land-wind.ts; this holds what the draws bind of them.
import { Draw, Gpu, Texture, Uniforms } from './gpu';
import { BOOK, spend, timed } from './cost';
import { partsApart, type Rect } from './change-reach';
import { GroundTiles, Preview } from './ground';
import type { Page, Reads } from './ground-types';
import { PARTS, type Part } from './ground-parts';
import { World, decode } from './data';
import { MapLook, earthUniforms } from './field-window';
import { Wet } from './earth';
import type { CellTable } from './cell-table';
import { part, type Steps } from './month-stage';
import { groundDetail } from './detail';
import { type Moment, between } from './between';
import { Fallen } from './flood-fallen';
import type { CourseFrame } from './flood-course';
import { BIND, ROLL_LONGEST_M, ROLL_SHORTEST_M, TABLE_PLANE } from './layout';
import { Generations } from './generations';
import { channelAt, riversReach, type Laws, type SamplesOf } from './land-laws';
import { OVER_FADE, tableOf } from './land-table';
import { LandFlows } from './land-flows';
import type { Logs } from './flood-state';
import { LandRock } from './land-rock';
import { LandWind } from './land-wind';
import { FieldUploads } from './texture-changes';
import { patchedTable } from './gen-patch';
import { mapShadowRun } from './sun';
import { airField, type AirField } from './atmosphere';

/** The ground's slope at the view's depth is read as a square's slope (for its shading and its rock) times its texel's
 * size over a square's to this power, and no less than `SLOPE_LEAST` times it: the slope over a short run is steeper
 * than over a long one, and the map shades and colours slopes as they look from afar. */
const SLOPE_POWER = 0.5, SLOPE_LEAST = 0.15;
/** A sea shore is sand up to this height over the liquid's surface, m (colour_spot.wgsl `beach`). */
const BEACH_M = 5;
/** Of the uniforms of land.wgsl (`Land`), four-wide members. */
const LAND_VEC4S = 10;
/** The surface of water moves with the real time (lib/motion.wgsl, lib/running.wgsl) as far as a pixel can take: a body of
 * standing liquid fades to its still colour at `WATER_SHOWS_E` m a pixel (running.wgsl `SEA_LAST_E`); a channel's rolls (running.wgsl `ROLL_LONGEST_M`) where the longest wave shows on water at least `WATER_PX` pixels wide and as wide as the shortest roll. */
const WATER_SHOWS_E = 75, WATER_PX = 1;
/** The points a side of the grid the liquid of a square is looked for at, in the part of the square in view. */
const LIQUID_GRID = 5;

/** One generation of the live map's month on the card: its table's texture, the rows of it, the melting point, the shadows' run, the sea's level and the layer's fade as the table said them, and the wind with its texture, made with it and given up with it. A version names one (`Land.adopt`) and every plate of the version reads that one alone. */
interface LandGen { id: number; tex: Texture; rows: number; melt: number; run: number; sea: number; fade: number; windTex: Texture }

export class Land {
  /** The page of the ground the live layers over the map read through (map-compose.ts): about the screen, at the depth shown. */
  screen: Page;
  /** The screen's pixels a css pixel, which the detail drawn is chosen by (map-compose.ts): a picture drawn at fewer
   * pixels and stretched is the same picture, and what is sized in css pixels does not change. */
  drawn = devicePixelRatio;
  /** The table's two frames, the latest and under it the frame before (land.wgsl `between_table_rows`): each `TABLE_PLANES`
   * planes of `rows` rows (one frame's `rows`). */
  private data: Float32Array | null = null;
  /** The generations of the month on the card (`adopt`), and the number of the one the screen shows (`show`): the live layers read it. */
  private readonly gens = new Generations<LandGen>();
  private shown = 0;
  private readonly tables = new FieldUploads('land', 'rgba32float');
  private readonly winds = new FieldUploads('land', 'rg16float');
  /** The rows of the table's texture: its planes, then the ponds' levels and fetches. */
  private rows = 0;
  /** The melting point of the frozen cover, K (0: none), and the sea's level, m (the lowest body's), as the table last
   * said. */
  private melt = 0;
  private sea = 0;

  /** Planes the relief mesh and its pointer rays stand on. */
  get waterLevel(): number { return this.sea; }
  channelRadius(sample: number): number { return channelAt(this.laws, this.flows.flowAt(sample)).width / 2; }
  /** How far a thing's shadow runs south and east a metre of its height, in the month of the frame (sun.ts `mapShadowRun` of the table's sun). */
  private run = 0;
  /** The bytes of the layer shown over which an empty point fades into a full one (`OVER_FADE`). */
  private fade = OVER_FADE;
  /** What runs through each sample and what the floods left (`flows`), the rock (`rock`) and the wind (`wind`) as the GPU
   * reads them. */
  private readonly flows: LandFlows;
  private readonly rock: LandRock;
  private readonly wind: LandWind;
  /** The latest square-sized Earth atmosphere field and stable world seed. */
  atmosphere: AirField = { climate: new Float32Array(0), plantCover: new Uint8Array(0) };
  atmosphereSeed = 0;
  /** The share of the tall plants a flood's course has taken (flood-fallen.ts), set by the flood's layer. */
  readonly fallen = new Fallen();
  /** The frame the table was last set for (`between.frames`). */
  private frameSeen = -1;
  /** Squares with any measured depth. A shortcut only for a view containing the entire square. */
  private liquid: Uint8Array = new Uint8Array(0);
  /** The version of the world's samples the core was last told the page's ground shows (`Live.groundShown`): the
   * preview of edits is of what moved since; and the version the tiles draw the preview over (NaN: none). */
  told: number;
  private over: number;
  /** How many times the table was sent to the GPU, or the trees a flood breaks (`lawBinds`). */
  private written = 0;

  /** `version`: the version of the world's samples `tiles` are made of. */
  constructor(readonly tiles: GroundTiles, readonly laws: Laws, readonly samples: SamplesOf, readonly band: [number, number], version: number) {
    this.flows = new LandFlows(samples, laws, (tiles.map.cell_m * tiles.map.w) / samples.across);
    this.rock = new LandRock(tiles, samples);
    this.wind = new LandWind();
    this.told = version;
    this.over = NaN;
    this.screen = tiles.pageFor(tiles.meta.depths[0], [0, 0, tiles.map.w, tiles.map.h]);
  }

  /** The terrain samples resident on the GPU, including height and surface material. */
  surface(gpu: Gpu, gen: number): { rock: Texture; sea: number } {
    return { rock: this.rock.texture(gpu), sea: this.gens.get(gen)?.sea ?? this.sea };
  }

  /** The water the floods left standing and the silt they carried out, as the live layer draws them (flood-state.ts
   * `standingOf`; null: none). */
  get standing(): CourseFrame | null { return this.flows.standing; }

  /** The logs the world keeps (land-flows.ts `logs`). */
  get logs(): Logs { return this.flows.logs; }

  /** The water that stood in the frame before (land-flows.ts `before`). */
  get standingBefore(): CourseFrame | null { return this.flows.before; }

  /** How many times what runs through the samples or what the floods hold changed (the walk's `version` follows it). */
  get flowVersion(): number { return this.flows.version; }

  /** Once the ground in view shows a version of the samples the core was not told of, tell it (`core`): what edits moved
   * since is then drawn. */
  tell(core: { groundShown(version: number): void } | null): void {
    const v = this.tiles.shownVersion();
    if (!core || v === null || v === this.told) return;
    this.told = v;
    core.groundShown(v);
  }

  /** What edits moved the ground since the samples of a version (wasm/src/shown.rs `preview`, `over`): drawn over the
   * tiles made of those samples alone (land.wgsl `moved_at`), till the tiles of the samples built again come. A whole
   * preview takes the place of what was held; a part (a paint's) is set over it, in its window alone, and only that
   * window is sent to the GPU. The boxes of the samples it moves otherwise than before (their ground or their loose
   * ground), one for each part that lies apart. */
  preview(p: Preview): Rect[] {
    const [, , w, h] = p.window, box = w * h > 0 ? p.window : null, changed = new Set<number>(), see = (k: number) => { changed.add(k); };
    this.flows.changedBy(p, see);
    this.rock.changedBy(p, see);
    if (!p.part) { this.flows.clearMoved(); this.rock.clearPreview(); }
    this.flows.preview(p, box);
    // (Over no tile where nothing moved: the map reads none of it.)
    const over = this.flows.hasMoved ? p.over : NaN;
    if (!Object.is(over, this.over)) { this.over = over; this.tiles.previewOver(over); }
    // The loose ground of the samples it moved, set in the rock the GPU holds.
    this.rock.preview(p, box);
    return partsApart(changed, this.samples.across);
  }

  /** Where load came into a body of liquid in the last month, `bytes` (land-flows.ts `plumesIn`). */
  plumesIn(bytes: Uint8Array): void { this.flows.plumesIn(bytes); }

  /** The flood the surges left on the land, `bytes` (land-flows.ts `floodIn`). */
  floodIn(bytes: Uint8Array): void { this.flows.floodIn(bytes); }

  /** What the course under way does to the map's ground now, `f` (land-flows.ts `courseOn`). Whether it changed. */
  courseOn(f: CourseFrame | null): boolean { return this.flows.courseOn(f); }

  /** What runs through sample `k` of the terrain, m³/s, as the GPU reads it (land-flows.ts `flowAt`). */
  flowAt(k: number): number { return this.flows.flowAt(k); }

  /** The depth the liquid of the floods the core left stands over sample `k`'s ground, m (0: none). */
  floodAt(k: number): number { return this.flows.floodAt(k); }

  /** The steps that make the table of frame 0 of world `w`: the core's rows `table`, its wet squares `wet`, and the layer `look` draws (land-table.ts `tableOf`), laid over the table of the frame
   * before (a step is some squares). What they return is called to read the table, with the samples' discharge and load if they came since (`discharge`, else null): the frame before
   * lies under the latest (land.wgsl `between_table_rows`): the latest as it stood where a frame arrived since (`between.frames`), else the frame before as it stood, with the layer shown set anew
   * (a look is not a frame). It is called where no other table was read since the steps began and where the frame is the one they began in. */
  *steps(w: World, table: CellTable, wet: Wet, look: MapLook): Steps<(discharge: Uint16Array | null) => void> {
    const { w: W, h: H } = w.meta, n = W * H;
    const frame = yield* part(BOOK.stepParts.table, tableOf(w, table, this.tiles.meta.row, wet, look, this.laws.liquid_m3, (coarse, fine) => this.rock.grainShift(W, H, coarse, fine)));
    const began = performance.now();
    const data = frame.data, len = data.length, was = this.data, both = new Float32Array(2 * len), turn = this.frameSeen !== between.frames;
    // (Plane 5 of square `i` starts at 4 (5 n + i).)
    const at = (i: number) => 4 * (5 * n + i);
    both.set(data, 0);
    both.set(was?.length === both.length ? was.subarray(turn ? 0 : len, turn ? len : 2 * len) : data, len);
    if (!turn) for (let i = 0; i < n; i++) both[len + at(i)] = data[at(i)];
    spend(BOOK.stepParts.both, performance.now() - began);
    yield n;
    return discharge => {
      if (discharge) this.flows.setDischarge(discharge);
      this.tiles.stand(table.levels);
      this.rows = frame.rows; this.sea = frame.sea; this.fade = frame.fade; this.melt = table.melt; this.run = mapShadowRun(table.sun);
      this.frameSeen = between.frames;
      if (turn) this.flows.turn(between.stepped);
      this.data = both;
      this.gens.published();
      this.liquid = Uint8Array.from(decode(w, 0, 'depth'), depth => depth > 0 ? 1 : 0);
      this.wind.set(w, turn);
      this.atmosphere = airField(w, wet.sea, frame.sea, this.wind.now(), this.melt);
      this.atmosphereSeed = w.meta.seed;
    };
  }

  /** The clock's frame (`between.frames`) the table was last set for. */
  get frame(): number { return this.frameSeen; }

  /** The melting point of the frozen cover, K (0: none), as the latest table said it. */
  get meltingPoint(): number { return this.melt; }

  /** Into `ice` and `t`, of each square of the latest table, the frozen cover on its dry ground, m of ice, and its temperature there, K: its cells' (land_state.wgsl `state_on`:
   * a sea's square, its air's fall marked negative, gives dry ground the land's, the `LAND_ICE` and `VIEW` planes). Zeros where no table is made yet. */
  dryCover(ice: Float32Array, t: Float32Array): void {
    const d = this.data, n = ice.length, at = (plane: number, i: number) => 4 * (plane * n + i);
    if (!d) { ice.fill(0); t.fill(0); return; }
    for (let i = 0; i < n; i++) {
      const g = at(TABLE_PLANE.ground, i), sea = d[g + 2] < 0;
      ice[i] = sea ? d[at(TABLE_PLANE.landIce, i)] : d[g + 3];
      t[i] = sea ? d[at(TABLE_PLANE.view, i) + 2] : d[g + 1];
    }
  }

  /** How many times as steep the tiles' slope is read (colour_spot.wgsl `Earth.look`.x, cells.wgsl `Cover.seen`.y), at the
   * depth `depth` of the page drawn from (`SLOPE_POWER`, `SLOPE_LEAST`). */
  slopeRead(depth: number): number {
    const texel = 2 ** (this.tiles.map.square_depth - depth);
    return Math.max(texel ** SLOPE_POWER, SLOPE_LEAST);
  }

  /** The bindings land.wgsl reads on `gpu` in view `look` (`lawBinds` and colour.wgsl's), for a draw whose pixels lie as
   * `frame` says (field-window.ts `frameOf`), reading the ground from `page` (`GroundTiles.pageFor`), or null before the first
   * table. */
  binds(gpu: Gpu, look: MapLook, frame: number[], page: Page, moment: Moment, gen: number): Draw['binds'] | null {
    const laws = this.lawBinds(gpu, page, moment, gen), g = this.gens.get(gen);
    if (!laws || !g) return null;
    const m = this.tiles.map;
    const read = [this.slopeRead(page.depth), g.melt, BEACH_M, g.fade];
    return { ...laws, [BIND.earth]: earthUniforms(look, read, [0, 0, m.w * m.cell_m, m.h * m.cell_m], this.band, g.sea, frame, this.atmosphereSeed), [BIND.detailTex]: groundDetail(gpu), [BIND.detailSampler]: 'tile' };
  }

  /** The parts of the ground program (ground-parts.ts) a draw that reads `reads` (null: nothing is known, so all) at `e` m a pixel needs: the channels where a point it draws may lie within the reach of a channel
   * (`riversReach` of the discharge the sample a texel names may carry, `GroundTiles.channelNear`), the liquid where a tile holds a pond or the flood's texture (which the draw has just been given, `lawBinds`) holds anything. */
  partsOf(reads: Reads | null, e: number): Part[] {
    if (!reads) return [...PARTS];
    const f = this.flows, reach = (q: number) => riversReach(this.laws, this.drawn, q, e);
    return [...(this.tiles.channelNear(reads.tiles, reads.window, reach(f.dischargeMost), k => reach(f.dischargeNear(k))) ? ['rivers' as const] : []), ...(f.flooded || this.tiles.ponded(reads.tiles) ? ['liquid' as const] : [])];
  }

  /** Whether water that moves lies in the window of squares from (`x`, `y`), `w` x `h` of them, where a pixel takes `e` m, while a pixel takes no
   * more than `WATER_SHOWS_E` m: a square that holds liquid and shows it in the part of it in view (`liquidShows`), or a channel whose bed is as wide as
   * `WATER_PX` pixels and as the shortest roll (`ROLL_SHORTEST_M`; the bed's width by the channel law at the flood's discharge, the water fills most of it). */
  watered(x: number, y: number, w: number, h: number, e: number, tiles?: Reads['tiles']): boolean {
    if (e > WATER_SHOWS_E) return false;
    const s = this.samples, per = s.across / this.tiles.map.w, l = this.laws, W = this.tiles.map.w;
    // A plate must keep motion everywhere its ground program can draw standing liquid, including
    // a shallow corner in a square classified as dry. The same tiles include the interpolation gutter.
    // At display time test the visible rectangle, so a pond outside the camera need not keep it awake.
    if (tiles) {
      if (this.tiles.ponded(tiles)) return true;
    } else {
      const x0 = Math.max(0, Math.floor(x)), x1 = Math.min(W, Math.ceil(x + w));
      const y0 = Math.max(0, Math.floor(y)), y1 = Math.min(this.tiles.map.h, Math.ceil(y + h));
      for (let r = y0; r < y1; r++) for (let c = x0; c < x1; c++) {
        if (this.liquidShows(c, r, x, y, w, h)) return true;
      }
    }
    // shows_at (draw.wgsl) resolves no wave below this size.
    if (e >= 0.75 * ROLL_LONGEST_M) return false;
    // The discharge whose bed is wide enough to roll.
    const least = (Math.max(WATER_PX * e, ROLL_SHORTEST_M) / l.channel_width) ** (1 / l.channel_width_exp) / l.flood;
    const x0 = Math.max(0, Math.floor(x * per)), x1 = Math.min(s.across - 1, Math.ceil((x + w) * per));
    const y0 = Math.max(0, Math.floor(y * per)), y1 = Math.min(s.down - 1, Math.ceil((y + h) * per));
    for (let r = y0; r <= y1; r++) for (let c = x0; c <= x1; c++) if (this.flows.dischargeAt(r * s.across + c) >= least) return true;
    return false;
  }

  /** Whether the liquid of square (`c`, `r`) shows in the part of it the window of squares from (`x`, `y`), `w` x `h`, holds: at once where the window covers
   * the whole square, else where the ground at a grid of `LIQUID_GRID` points of that part stands under liquid (a point no tile holds yet counts as liquid). */
  private liquidShows(c: number, r: number, x: number, y: number, w: number, h: number): boolean {
    const x0 = Math.max(c, x), x1 = Math.min(c + 1, x + w), y0 = Math.max(r, y), y1 = Math.min(r + 1, y + h);
    if (x1 < x0 || y1 < y0) return false;
    if (x0 === c && x1 === c + 1 && y0 === r && y1 === r + 1) return !!this.liquid[r * this.tiles.map.w + c];
    const m = this.tiles.map.cell_m, n = LIQUID_GRID;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const liquid = this.tiles.liquidAt(m * (x0 + ((x1 - x0) * (i + 0.5)) / n), m * (y0 + ((y1 - y0) * (j + 0.5)) / n));
      if (liquid === null || liquid > 0) return true;
    }
    return false;
  }

  /** Whether any retained wind deposit is present. */
  hasAnyDunes(): boolean { return this.samples.dunes && this.rock.hasAnyDunes(); }

  /** Whether the view includes retained wind deposit able to lift. */
  hasDunesIn(x: number, y: number, w: number, h: number, globe: boolean): boolean { return this.samples.dunes && this.rock.hasDunes(x, y, w, h, globe); }

  /** A terrain sample's side, m. */
  get sampleM(): number { return (this.tiles.map.cell_m * this.tiles.map.w) / this.samples.across; }

  /** The bindings of lib/land.wgsl on `gpu` (its uniforms, the tiles read through `page`, and the table), or null before
   * the first table. */
  lawBinds(gpu: Gpu, page: Page, moment: Moment, gen: number = this.shown, treeSlot?: number): Draw['binds'] | null {
    const g = this.gens.get(gen);
    if (!g) return null;
    const m = this.tiles.map;
    const s = this.samples, { flows, floods } = timed(BOOK.landParts.flows, () => this.flows.textures(gpu)), rock = timed(BOOK.landParts.rock, () => this.rock.texture(gpu));
    const fallen = timed(BOOK.landParts.fallen, () => this.fallen.binds(gpu));
    if (fallen.sent) this.written++;
    const t = this.tiles.textures(gpu, page, treeSlot), l = this.laws, tm = this.tiles.meta;
    const u = new Uniforms(LAND_VEC4S).vec4(m.cell_m, m.w, m.h, m.square_depth).vec4(tm.size, tm.gutter, t.page.depth, tm.step_most)
      .vec4(g.melt, l.line, g.sea, s.duneAngle == null ? Number(this.hasAnyDunes()) : 2 + s.duneAngle).vec4(l.soil_m, l.wet_depth, l.rooted_from, l.film).vec4(l.channel_width, l.channel_width_exp, l.channel_depth, l.channel_depth_exp)
      .vec4(s.across, s.down, s.depth, this.drawn).vec4(tm.along_wrap, l.flood, l.flood ** -l.station, l.flood_load).vec4(...l.line_law)
      .vec4(moment.share, moment.flowShare, moment.realS, g.rows).vec4(g.run, ...this.band);
    return { [BIND.land]: u.buffer, [BIND.atlas]: t.atlas, [BIND.pages]: t.pages, [BIND.tileOf]: t.tiles, [BIND.table]: g.tex, [BIND.areas]: t.areas, [BIND.others]: t.others, [BIND.flows]: flows, [BIND.rockField]: rock, [BIND.floodTex]: floods, [BIND.windTex]: timed(BOOK.landParts.wind, () => g.windTex), [BIND.windSampler]: 'smooth', ...fallen.binds };
  }

  /** What the draws that read the live map's laws read (`lawBinds`) as it stands, as text, but for its real time (the
   * water's motion): it changes with what was sent to the GPU, the depth drawn, the pixels the detail is
   * chosen by and the share between the frames (between.ts). */
  contents(moment: Moment, gen: number = this.shown): string { return [gen, this.written + this.flows.written + this.rock.written, this.tiles.contents, this.drawn, moment.share].join(); }

  /** The latest generation of the month on `gpu`, made where a table was published since (a version begins on it, map-clock.ts): its table sent whole and its wind's texture made. Its number
   * (0: no table came yet). */
  adopt(gpu: Gpu): number {
    if (!this.data) return 0;
    return this.gens.adopt(id => {
      const m = this.tiles.map, wind = this.wind.now();
      const windTex = this.winds.write(gpu, wind ? m.w : 1, wind ? wind.length / (2 * m.w) : 2, wind, 1, 2);
      const tex = timed(BOOK.landParts.table, () => this.tables.write(gpu, m.w, 2 * this.rows, this.data, 1, 2));
      const g: LandGen = { id, tex, rows: this.rows, melt: this.melt, run: this.run, sea: this.sea, fade: this.fade, windTex };
      spend(BOOK.generations.land, 1);
      spend(BOOK.generations.landBytes, 16 * m.w * 2 * this.rows + 2 * (wind?.length ?? 0));
      return g;
    });
  }

  /** A generation made from the generation `from`, which reads the squares `squares` as the latest table has them (the rest, and its wind, as `from` has them): what a version of places draws. Its number. */
  patch(gpu: Gpu, from: number, squares: Uint32Array): number {
    const g = this.gens.get(from);
    if (!g) throw new Error(`no generation ${from} of the live map`);
    const held = this.tables.copyOf(g.tex), now = this.data;
    if (!held || !now) return from;
    return this.gens.derive(id => {
      const m = this.tiles.map, data = patchedTable(held as Float32Array, now, m.w, m.h, g.rows, this.rows, squares);
      const tex = timed(BOOK.landParts.table, () => this.tables.write(gpu, m.w, 2 * this.rows, data, 1, 2));
      spend(BOOK.generations.land, 1);
      return { ...g, id, tex, rows: this.rows, sea: this.sea, windTex: this.winds.share(g.windTex) };
    });
  }

  /** Give up the generations but those numbered in `keep`. */
  release(gpu: Gpu, keep: number[]): void {
    this.gens.release(keep, g => { this.tables.retire(gpu, g.tex); this.winds.retire(gpu, g.windTex); });
    this.tables.trim(gpu, keep.length);
    this.winds.trim(gpu, keep.length);
  }

  /** The screen shows the generation `gen` (0: none): the live layers read it. */
  show(gen: number): void { this.shown = gen; }

  stop(gpu: Gpu | null): void {
    this.tiles.stop(gpu);
    if (gpu) {
      this.release(gpu, []);
      this.flows.stop(gpu); this.rock.stop(gpu);
    }
    this.fallen.stop(gpu);
  }
}
