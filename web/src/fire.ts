// Fire on the live map: what the core's layers say fire did on each square (tape/src/layers.rs), sent to the GPU as a
// texture of four planes (web/shaders/lib/fire.wgsl): the burn scars and the cured grass on the ground (land.wgsl,
// lib/burn.wgsl), the flames and the smoke over the plants (fire_ground.wgsl, fire_smoke.wgsl, fire_flames.wgsl, over the squares that burn),
// and the burns of god mode laid about their strikes (burns.ts). Where no fire is known the ground reads none of it
// (`groundBinds`). A plate reads a burn's front at its moment's `fireMs` (its version's), the flames at the scene time now, and draw
// as a thin veil what the front crossed in between (`grounded`); the squares the front sweeps are told to the ground's catch-up (`swept`).
import { World, YEAR_MONTHS, decode } from './data';
import { AGE_SLACK, BURNS, BURN_VEC4S, Burns } from './burns';
import { Draw, Gpu, Texture, Uniforms, notMade } from './gpu';
import { half } from './canopy';
import type { MapLook } from './field-window';
import { type Moment, between } from './between';
import { scene } from './scene-clock';
import { BIND } from './layout';
import { liveS } from './live-time';
import type { Squares } from './plate-grid';

/** What fire did on each square, a number a square (the core's layers, `LAYERS`). */
export interface FirePlanes {
  last: Float32Array; crown: Float32Array; age: Float32Array; flame: Float32Array; length: Float32Array; ash: Float32Array;
  gustEast: Float32Array; gustSouth: Float32Array;
  air: Float32Array; east: Float32Array; north: Float32Array; cured: Float32Array; wet: Float32Array;
}
/** The core's layers of fire, by the planes' names: of the square's last burn the share of its land burnt and the share
 * of the soft tissue standing there killed, the months since it last burnt (at most the layer's top: never), the share
 * burning this month, its flames' mean length (m), the ash on the ground and the gas the flames sent to the air this
 * month (kg/m²), the low wind east and north and the surface wind east and south (m/s), the cured leaves standing (kg/m²), the share of the land saturated. */
const LAYERS: Record<keyof FirePlanes, string> = {
  last: 'burnt_last', crown: 'crown_kill', age: 'burnt_age', flame: 'flame', length: 'flame_len', ash: 'ash',
  gustEast: 'gust_east', gustSouth: 'gust_south',
  air: 'flame_air', east: 'wind_u', north: 'wind_v', cured: 'cured', wet: 'wet_share',
};

/** The smoke reaches this far downwind, m, and spreads this share of the way gone to each side (lib/smoke.wgsl
 * `PLUME_M`, smoke.wgsl `SPREAD`). */
const PLUME_M = 8000, SPREAD = 0.5;
/** The box of a plume reaches this many times its spread to each side, so its soft edge is not cut. */
const SPREAD_BOX = 2.5;
/** A wind under this many m/s has no way of its own for the smoke (smoke.wgsl `smoke_column`). */
const CALM_WIND = 1e-3;
/** A square's numbers are blended into the squares about it (fire.wgsl `fire_plane`): the plume's box and the plates'
 * catch-up reach one square farther. */
const BLEND_SQUARES = 1;
/** A square's flames are blended out to half a square past its edge (between the squares' centres). */
const BLEND_REACH = 0.5;
/** A burn's flames are `FLARE_MOST` times their length as it takes (flame.wgsl, fire_burn.wgsl `FLARE_GAIN`), their glow
 * ahead of the line dies within `GLOW_LENGTHS` of them, or `GLOW_PX` pixels (fire_flames.wgsl `HALO_LENGTHS`,
 * `HALO_PX`, four decay lengths), and the column of smoke over a line leans and rises to `SMOKE_LENGTHS` of them
 * (lib/flame.wgsl `SMOKE_Z`, `SMOKE_SPREAD`): how far beyond the burnt land a burn may be seen. */
const FLARE_MOST = 2.5, GLOW_LENGTHS = 10, GLOW_PX = 24, SMOKE_LENGTHS = 35, GROUND_PX = 4;
/** The smoke's texels a square's side (lib/smoke.wgsl `SMOKE_PER_SQUARE`), worked out once a world frame. */
const SMOKE_PER_SQUARE = 8;
/** The texture's planes (fire.wgsl `FIRE_PLANES`). */
const FIRE_PLANES = 4;
/** The format of the smoke's texture: four bytes (lib/smoke.wgsl `smoke_packed`). */
const SMOKE_FORMAT = 'rgba8unorm';
/** Of the uniforms of fire.wgsl (`Fire`), four-wide members: two, then the burns'. */
const FIRE_VEC4S = 2 + BURNS * BURN_VEC4S;
/** A burn's flames are at least this long where the core keeps none, m. */
const BURN_FLAME_M = 1.5;

/** A box of squares: x0, y0, x1, y1 (x1, y1 past its last square). */
export type Box = [number, number, number, number];

/** The boxes of squares the flames layer's programs draw over (`Fire.boxes`): the burning ground's and the flames' as many
 * as there are burning places (they may overlap), the smoke's one (null: none). */
export interface FireBoxes { ground: Box[]; flames: Box[]; smoke: Box | null }

export class Fire {
  /** The planes of the latest frame as the GPU takes them, and the frame before's (`dataBefore`: what was `data` when the last
   * frame came; null: none known then, the planes of nothing): the texture holds the latest, then the frame before's, and
   * fire.wgsl blends the two by the share between the frames (between.ts). */
  private data: Uint16Array | null = null;
  private dataBefore: Uint16Array | null = null;
  private frameSeen = -1;
  private tex: Texture | null = null;
  private due = false;
  private w = 0;
  private h = 0;
  private cellM = 1;
  /** The months since a burn that mean none (the layer's top). */
  private never = 0;
  /** The box the smoke of the squares that burn or send gas to the air this month reaches (null: none). */
  smokeReach: Box | null = null;
  /** The boxes of the squares with flames in the latest and previous texture planes, and the previous plane's shape. */
  private local: Box[] = [];
  private localBefore: Box[] = [];
  private beforeShape: [number, number] = [0, 0];
  /** The texture of the plant cover's draws where nothing of fire is known: one texel of nothing. */
  private blank: Texture | null = null;
  /** The smoke worked out for the frame shown (smoke.wgsl), till then one texel of none, and whether it is still to
   * work out. */
  private smoke: Texture | null = null;
  private noSmoke: Texture | null = null;
  private smokeDue = false;
  /** How many times planes were put (`put`): what is drawn of fire changed. */
  private written = 0;
  /** The planes last put, as `put` took them. */
  private last: [number, number, number, FirePlanes | null, number, number] = [0, 0, 1, null, 0, 0];
  /** The burns of god mode laid about their strikes (burns.ts). */
  private burns = new Burns();
  /** Whether a burn is about to play (`hold`): the frame after its stroke came, but where it burns is still being found,
   * so the planes shown stay those before it (else its squares would show their shares laid in patches at once); and
   * the planes before it, whose shares burnt this month are not its own. */
  private held = false;
  private before: FirePlanes | null = null;
  /** Told when a burn begins to play (true) and when one has played out or none could (false) (page-parts.ts: the plants it
   * held are let go, and the pictures about the view drawn again). */
  played: (begun: boolean) => void = () => {};
  /** Told the box of squares a burn's play changed the ground on (the ground's catch-up, ground-catchup.ts). */
  swept: (under: Squares) => void = () => {};
  /** The scene time (ms) the fire of the plates shown stands at (null: none shown): the flames draw what the front crossed since as a veil. */
  grounded: number | null = null;

  /** What fire did on world `w`'s squares, from its layers (none on a world whose tape has no fire). */
  set(w: World | null): void {
    const has = w !== null && Object.values(LAYERS).every(name => w.index.has(name));
    if (!w || !has) { this.put(0, 0, 1, null, 0, 0); return; }
    const p = Object.fromEntries(Object.entries(LAYERS).map(([k, name]) => [k, decode(w, 0, name)])) as unknown as FirePlanes;
    // (A frame's day counts from the world's start.)
    const month = Math.floor((w.meta.frames[0].day * YEAR_MONTHS) / w.meta.days_per_year);
    this.put(w.meta.w, w.meta.h, w.meta.cell_m, p, w.meta.layers[w.index.get(LAYERS.age)!].max, month);
  }

  /** What fire did on a map of `w` x `h` squares of `cellM` m in the world's month `month`, `p` (null: nothing), where
   * `never` months since a burn means none. A square's land is under a scar as large as the share its last burn took
   * while that is younger than that: laid about the strike of a burn of god mode that lies on it (`Burns.of`), else in
   * patches over the square. The texture's first plane holds that share, the months since the burn times it, the share
   * burning this month in patches and its flames' length times that share (so the blend between squares gives each its
   * share's mean); its second the ash, the gas sent to the air and the wind east and south; its third the cured leaves
   * standing, the share of the land saturated, the share of the soft tissue standing on the scar its burn killed times
   * the scar's share, and the scar's share in patches (none where its last burn is one of god mode); its fourth, for
   * each burn of god mode by its place among them, how far its mean growth reaches when it has taken the square's share
   * (m; none: it does not lie on the square). */
  put(w: number, h: number, cellM: number, p: FirePlanes | null, never: number, month: number): void {
    this.last = [w, h, cellM, p, never, month];
    if (this.held) return;
    if (this.frameSeen !== between.frames) {
      this.dataBefore = this.data; this.localBefore = this.local; this.beforeShape = [this.w, this.h];
      this.frameSeen = between.frames;
    }
    this.written++;
    this.w = w; this.h = h; this.cellM = cellM; this.never = never;
    if (p) this.burns.keep(p.age, month, never);
    // (Saturated ground does not burn: a scar lies on the dry land alone.)
    const n = w * h, scar = (i: number) => (!p || p.age[i] >= never ? 0 : Math.min(p.last[i], 1 - p.wet[i]));
    this.smokeReach = p ? smokeBox(p, w, h, cellM) : null;
    this.local = [];
    // (Fire that ended in the frame fades out of the frame before's: the planes of nothing are the latest's.)
    if (!p || !(this.smokeReach || this.alight(false, 0).length || p.ash.some((a, i) => a > 0 || p.cured[i] > 0 || scar(i) > 0))) {
      this.data = this.dataBefore && p ? new Uint16Array(4 * FIRE_PLANES * n) : null;
      this.due = this.data !== null;
      return;
    }
    const data = new Uint16Array(4 * FIRE_PLANES * n), limits = new Array<number>(BURNS).fill(0);
    const put = (at: number, a: number, b: number, c: number, d: number) => { data[at] = half(a); data[at + 1] = half(b); data[at + 2] = half(c); data[at + 3] = half(d); };
    for (let i = 0; i < n; i++) {
      const s = scar(i), last = this.burns.of(i, p.age, month, limits);
      // (A burn of god mode draws its own flames: the core's of its square, the same burn, are not drawn again.)
      const f = last ? Math.max(p.flame[i] - p.last[i], 0) : p.flame[i];
      put(4 * i, s, s * Math.min(p.age[i], never), f, f * p.length[i]);
      put(4 * (n + i), p.ash[i], p.air[i], p.gustEast[i], p.gustSouth[i]);
      put(4 * (2 * n + i), p.cured[i], p.wet[i], s * p.crown[i], last ? 0 : s);
      for (let b = 0; b < BURNS; b++) data[4 * (3 * n + i) + b] = half(limits[b]);
    }
    this.data = data;
    this.local = flameBoxes(data, w, h);
    this.due = true;
    this.smokeDue = this.smokeReach !== null;
  }

  /** The boxes of squares the flames layer draws over at a pixel of `mpp` m (none: nothing in the view is alight):
   * `ground` for the burning and hot ground, `flames` for the fronts, `smoke` for the smoke, which seen from far (`far`)
   * reaches down the wind. The core's squares that burn this month (of the frame before too, while it blends) and what the
   * burns of god mode burn now (burns.ts `burning`: a scar is the ground's). */
  boxes(share: number, view: Box, far: boolean, mpp: number): FireBoxes {
    const none: FireBoxes = { ground: [], flames: [], smoke: null };
    if (!this.data) return none;
    const before = share < 1 && this.dataBefore?.length === this.data.length;
    const reshaped = before && (this.beforeShape[0] !== this.w || this.beforeShape[1] !== this.h);
    const reach = this.smokeReach, seen = (boxes: Box[]) => boxes.filter(b => b[0] < b[2] && b[1] < b[3] && b[0] < view[2] && b[2] > view[0] && b[1] < view[3] && b[3] > view[1]);
    const core = !reach ? [] : reshaped ? [reach] : [...this.local, ...(before ? this.localBefore : [])].map(b => clip(b, reach));
    const length = FLARE_MOST * Math.max(BURN_FLAME_M, ...this.burns.list.map(b => b.length));
    const ground = GROUND_PX * mpp, flames = Math.max(GLOW_LENGTHS * length, GLOW_PX * mpp), smoke = SMOKE_LENGTHS * length;
    const fronts = seen([...core, ...this.alight(true, flames)]);
    const plumes = far ? [...(reach ? [reach] : []), ...this.alight(true, smoke)] : [...core, ...this.alight(true, smoke)];
    return { ground: seen([...core, ...this.alight(false, ground)]), flames: fronts, smoke: union(seen(plumes)) };
  }

  /** The boxes of squares of the burns that burn now (with `fronts`, whose front plays), each grown by `margin` m and held
   * within the map. */
  private alight(fronts: boolean, margin: number): Box[] {
    const [w, h, cellM, , , month] = this.last;
    return this.burns.burning(scene.ms(), month, fronts, margin).map(b => clip([b[0] / cellM, b[1] / cellM, b[2] / cellM, b[3] / cellM], [0, 0, w, h]));
  }

  /** Play the burn that took at `seeds` (m; none: at its strike `strike`, squares) and burnt the squares `reached` (1):
   * it grows from where it took in the low wind there over the share of each square's dry land the core says it burnt
   * (less what burnt there this month before it), killing what the core says; the ground within `hot` m of where it
   * took glows hot (`Burns.add`). */
  play(reached: Uint8Array, strike: [number, number], seeds: [number, number][], hot = 0): void {
    const [w, h, cellM, p, , month] = this.last, was = this.before;
    this.held = false; this.before = null;
    if (p && reached.length === p.last.length) {
      const shares = new Map<number, number>();
      let [all, crown, length] = [0, 0, 0];
      reached.forEach((r, i) => {
        if (!r) return;
        const own = Math.max(p.last[i] - (was && was.age[i] <= AGE_SLACK ? was.last[i] : 0), 0);
        shares.set(i, own / Math.max(1 - p.wet[i], 1e-6));
        [all, crown, length] = [all + own, crown + own * p.crown[i], length + own * p.length[i]];
      });
      const sq = Math.min(Math.max(Math.floor(strike[1]), 0), h - 1) * w + Math.min(Math.max(Math.floor(strike[0]), 0), w - 1);
      const damage = { crown: all > 0 ? crown / all : p.crown[sq], length: Math.max(all > 0 ? length / all : p.length[sq], BURN_FLAME_M) };
      const at: [number, number][] = seeds.length ? seeds : [[strike[0] * cellM, strike[1] * cellM]];
      this.burns.add(at, [p.east[sq], p.north[sq]], shares, damage, month, w, cellM, hot);
      this.sweep(this.burns.newest(w));
    }
    this.put(...this.last);
    this.played(this.burns.playing());
  }

  /** When (scene ms) the front of the fire of a stroke reaches the point (`x`, `y`, m) of square `i` (`Burns.arrival`). */
  arrival(i: number, x: number, y: number): number | null { return this.burns.arrival(i, x, y); }

  /** A burn is about to play: the planes shown stay as they are till it does (`play`), or the world steps (`still`). */
  hold(): void { this.held = true; this.before ??= this.last[3]; }

  /** Whether a burn is about to play or plays now. */
  playing(): boolean { return this.held || this.burns.playing(); }

  /** Whether a burn of god mode plays on square `i` now. */
  alightAt(i: number): boolean { return this.burns.alightAt(i); }

  /** What the plants' marks read of fire (`planeBinds`) at moment `m`, as text, but for the time
   * itself (which only the flames read): the planes put and the burns of god mode as they stand at its `fireMs`. */
  contents(m: Moment): string { return [this.written, ...this.burns.uniforms(m.fireMs, this.last[5], m.fireMs, true)].join(); }

  /** The world stepped: the burns whose front is done have burnt out, and the fire shown is the core's own (each burn kept
   * still lies about its strike); a burn whose front still plays goes on over the frames of the months. */
  still(): void { this.burns.still(scene.ms()); this.held = false; this.before = null; }

  /** The stroke was undone: every burn has burnt out. */
  undone(): void { this.burns.endAll(); this.held = false; this.before = null; }

  /** While a burn plays or its hot ground cools, whether the map is to be drawn anew by the scene clock
   * (burns.ts): its front further on, its ground cooler; once one played out, `played` is told. */
  step(): boolean {
    const [w, , cellM] = this.last, { redraw, ended, swept } = this.burns.step(scene.ms(), this.last[5], w, cellM);
    this.sweep(swept);
    if (ended) this.played(false);
    return redraw;
  }

  /** Tell the catch-up of the squares of `box` and the squares about them that a square's numbers are blended into. */
  private sweep(box: Squares | null): void {
    if (box) this.swept([Math.max(box[0] - BLEND_SQUARES, 0), Math.max(box[1] - BLEND_SQUARES, 0), Math.min(box[2] + BLEND_SQUARES, this.last[0]), Math.min(box[3] + BLEND_SQUARES, this.last[1])]);
  }

  /** Work out the smoke of this frame on `gpu` once, before the map's pass (smoke.wgsl), once its program is made
   * (till then, added to `waiting`, no smoke is drawn). */
  prepare(gpu: Gpu, waiting: string[]): void {
    if (!this.smokeDue || !this.data) return;
    const missing = notMade(gpu, ['smoke']);
    if (missing.length) { waiting.push(...missing); return; }
    const w = this.w * SMOKE_PER_SQUARE, h = this.h * SMOKE_PER_SQUARE;
    if (this.smoke?.w !== w || this.smoke.h !== h) {
      if (this.smoke) gpu.drop(this.smoke);
      this.smoke = gpu.texture('fire', w, h, SMOKE_FORMAT, 1, 1, true);
    }
    const p = gpu.pass(this.smoke);
    const now = between.now();
    p.draw('smoke', { rect: [0, 0, w, h], binds: this.binds(gpu, now, now.fireMs)! }, false);
    p.end();
    this.smokeDue = false;
  }

  /** The bindings fire.wgsl read on `gpu` for a draw at moment `m`, the burns' front reading as `m.fireMs` says and the plates' as at `groundMs`; null when nothing of
   * fire is known. */
  binds(gpu: Gpu, m: Moment, groundMs: number, embers = 1): Draw['binds'] | null {
    if (!this.data) return null;
    if (this.tex && (this.tex.w !== this.w || this.tex.h !== 2 * FIRE_PLANES * this.h)) { gpu.drop(this.tex); this.tex = null; }
    this.tex ??= gpu.texture('fire', this.w, 2 * FIRE_PLANES * this.h, 'rgba16float');
    if (this.due) {
      const both = new Uint16Array(2 * this.data.length);
      both.set(this.data, 0);
      both.set(this.dataBefore?.length === this.data.length ? this.dataBefore : this.data, this.data.length);
      gpu.write(this.tex, both);
      this.due = false;
    }
    const u = new Uniforms(FIRE_VEC4S).vec4(this.cellM, this.w, this.h, embers)
      .vec4(liveS(m.ms), this.never, m.share);
    const burns = this.burns.uniforms(m.fireMs, this.last[5], groundMs);
    for (let k = 0; k < burns.length; k += 4) u.vec4(...burns.slice(k, k + 4));
    if (!this.noSmoke) { this.noSmoke = gpu.texture('fire', 1, 1, SMOKE_FORMAT); gpu.write(this.noSmoke, new Uint8Array(4)); }
    return { [BIND.fireTex]: this.tex, [BIND.fireSampler]: 'smooth', [BIND.fire]: u.buffer, [BIND.smokeTex]: this.smoke && !this.smokeDue ? this.smoke : this.noSmoke };
  }

  /** The bindings fire.wgsl reads on `gpu` in the ground's draws (land.wgsl, lib/burn.wgsl), as `binds`; where no fire
   * is known, or in a layer's view, a texture of one texel and squares of side 0: the ground reads none of it. */
  groundBinds(gpu: Gpu, look: MapLook, m: Moment): Draw['binds'] {
    return this.planeBinds(gpu, look.mode !== 'layer', m);
  }

  /** The bindings fire.wgsl reads on `gpu` at moment `m` in a draw of a plate's ground or marks, as `groundBinds` (the burns' front at the plates' own time: `m.fireMs`);
   * where `on` is false, or no fire is known: none of fire. */
  planeBinds(gpu: Gpu, on: boolean, m: Moment): Draw['binds'] {
    const b = on ? this.binds(gpu, m, m.fireMs) : null;
    if (b) return { [BIND.fireTex]: b[BIND.fireTex], [BIND.fireSampler]: b[BIND.fireSampler], [BIND.fire]: b[BIND.fire] };
    const u = new Uniforms(FIRE_VEC4S).vec4(0, 1, 1).vec4(0, 0, 1);
    return { [BIND.fireTex]: this.none(gpu), [BIND.fireSampler]: 'smooth', [BIND.fire]: u.buffer };
  }

  /** A texture of one texel of nothing, where no fire is known. */
  private none(gpu: Gpu): Texture {
    if (!this.blank) { this.blank = gpu.texture('fire', 1, 1, 'rgba16float'); gpu.write(this.blank, new Uint16Array(4)); }
    return this.blank;
  }

  stop(gpu: Gpu | null): void {
    if (gpu) for (const t of [this.tex, this.blank, this.smoke, this.noSmoke]) if (t) gpu.drop(t);
    this.tex = this.blank = this.smoke = this.noSmoke = null;
    this.due = this.data !== null;
    this.smokeDue = this.smokeReach !== null && this.data !== null;
  }
}

/** The boxes of the squares with flames in the planes `data` of a `w` x `h` map (the first plane's third number), grown
 * for the blend and held within the map: each row's runs of such squares, one box for runs that lie alike in rows
 * that follow one another. */
function flameBoxes(data: Uint16Array, w: number, h: number): Box[] {
  const out: Box[] = [];
  let open = new Map<string, Box>();
  for (let y = 0; y < h; y++) {
    const next = new Map<string, Box>();
    for (let x = 0; x < w; x++) {
      if (!data[4 * (y * w + x) + 2]) continue;
      let end = x + 1;
      while (end < w && data[4 * (y * w + end) + 2]) end++;
      const key = `${x},${end}`, box = open.get(key) ?? [x, y, end, y + 1];
      if (!open.has(key)) out.push(box);
      box[3] = y + 1;
      next.set(key, box);
      x = end;
    }
    open = next;
  }
  return out.map(b => clip([b[0] - BLEND_REACH, b[1] - BLEND_REACH, b[2] + BLEND_REACH, b[3] + BLEND_REACH], [0, 0, w, h]));
}

/** Box `b` held within box `within`. */
function clip(b: Box, within: Box): Box {
  return [Math.max(b[0], within[0]), Math.max(b[1], within[1]), Math.min(b[2], within[2]), Math.min(b[3], within[3])];
}

/** The box that holds every box of `boxes` (null: none). */
function union(boxes: Box[]): Box | null {
  return boxes.reduce<Box | null>((a, b) => (a ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : b), null);
}

/** The box of the squares that burn or send gas to the air on a `w` x `h` map of `cellM` m squares, each grown by the
 * reach of its smoke down its own wind (`PLUME_M`) and its spread across, within the map; null: none. */
function smokeBox(p: FirePlanes, w: number, h: number, cellM: number): Box | null {
  const reach = PLUME_M / cellM, side = SPREAD * reach;
  let b: Box | null = null;
  for (let i = 0; i < w * h; i++) {
    if (!(p.flame[i] > 0 || p.air[i] > 0)) continue;
    // (A calm air lays the smoke east, as smoke.wgsl `smoke_column` does: the box follows it, so it cuts no edge.)
    const x = i % w, y = (i / w) | 0, speed = Math.hypot(p.gustEast[i], p.gustSouth[i]), calm = speed <= CALM_WIND;
    const ex = calm ? reach : (p.gustEast[i] / speed) * reach, ey = calm ? 0 : (p.gustSouth[i] / speed) * reach;
    const sx = Math.abs(ey / reach) * SPREAD_BOX * side + BLEND_SQUARES, sy = Math.abs(ex / reach) * SPREAD_BOX * side + BLEND_SQUARES;
    const own: Box = [x + Math.min(ex, 0) - sx, y + Math.min(ey, 0) - sy, x + 1 + Math.max(ex, 0) + sx, y + 1 + Math.max(ey, 0) + sy];
    b = b ? [Math.min(b[0], own[0]), Math.min(b[1], own[1]), Math.max(b[2], own[2]), Math.max(b[3], own[3])] : own;
  }
  return b && [Math.max(Math.floor(b[0]), 0), Math.max(Math.floor(b[1]), 0), Math.min(Math.ceil(b[2]), w), Math.min(Math.ceil(b[3]), h)];
}
