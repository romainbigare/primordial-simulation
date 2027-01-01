// The season on the plates (web/shaders/lib/season.wgsl): a plate is drawn at its version's month without its snow, holding beside its colour the share of each texel the woody
// crowns cover and where the snow comes on its ground, and the compose (web/shaders/plates.wgsl) lays the month shown over the plates at every frame. So the leaves and the snow move
// on a little at every frame, and no plate is drawn again for them; the plates are drawn again as a season turns, for what only a drawing shows (a crown that goes bare, the grass).
//
// The month shown is one blend, from where it stood when it last turned (`start`) to the latest month (`end`), by `u`: from 0 at the turn to 1 as the clock's
// share comes to the end of its blend (between.ts). It turns once the latest month's land and cover are published for the clock's latest frame: the new start
// is where the blend stood (at its end, the month before), so the month shown goes on from where it stood, with no step.
//  - The season now is one texture of a texel a square of the map (`Season.binds`), written here as the month moves (at most `SEASON_FPS` times a second, and where it turns): the
//    compose reads it with filtering at the pixel's place. For a version's plates (the kinds it drew, `KindsShot`) each square holds:
//  - The snow: the line (lib/season.wgsl) of the share ½ mix(a, b, u) + ½ mix(b, c, u) of the cells' dry ground of three months `a`, `b`, `c` (their frozen cover and
//    temperature), and its depth blended alike: a month's snow comes in over
//    two blends of the clock (about 40 s at real time), and at the turn (a, b, c) become (mix(a, b, u), mix(b, c, u), the new month), so the snow goes on where it stood.
//  - The kinds' leaves since the version, each kind of the square by its label (its slot in its cell's cover, kinds_before.ts), weighted by the share of the ground its crowns
//    cover: the mean of their colours drawn by the version and now (their colour from its start to its end by `u`), as the compose reads them in the plates' colour space (season-mix.ts `leavesOf`: the
//    how a crown texel's leaf part is read from its colour, the colour change and the light), the share of the leaves its version drew that its kinds keep (eased from start to end over the
//    blend, `leavesAt`; the compose takes the rest away, and cannot add leaves: where a kind has more leaves now than its version drew, the
//    version turns, `carries`, between.ts `outgrown`), how much snow its crowns hold,
//    and how much of it the snow's depth buries against its height.
// At the fast gear the map holds the season it shows (between.ts `keepSeason`): the month shown holds where it stands (no turn, `u` held), and turns once the gear
// is left, as every turn does, from where it stood.
import type { Draw, Gpu, Texture } from './gpu';
import { Uniforms } from './gpu';
import { between } from './between';
import { type Kinds, STOOD, half } from './canopy';
import { kindHeld, kindSlot, kindTexel } from './kinds_before';
import type { Land } from './land';
import { BIND, SEASON_FALL_LAYER, COVER_ICE_M, LEFT_STEPS, SNOW_LINE_MOST, SNOW_MELT_LINE } from './layout';
import type { GpuLayer } from './map-types';
import { BARK_DIR, leavesOf, storedColour } from './season-mix';
import { BARE_RGB, type Rgb } from './style';
import { airPhase, Atmosphere } from './atmosphere';

/** The compose is drawn again this many times a second while the month shown moves: a month's change takes a blend of about twenty seconds, so a frame moves it
 * by a two-hundredth of a step. */
export const SEASON_FPS = 10;

/** The kinds of a cover as the season reads them, kind `t` of square `i` at `i K + t`: its label (-1: no kind stands there), its colour (linear, the mean of the
 * colours its plants span), the share of its leaves left (in steps of 1 / `LEFT_STEPS`, canopy.ts), the share of its leaves its marks draw (`drew`: the larger of the
 * two ends of a blend, canopy.ts `drawnLeft`), and what `STOOD` says of its plants. */
export interface KindsShot { w: number; h: number; K: number; label: Float32Array; rgb: Float32Array; left: Float32Array; drew: Float32Array; stood: Float32Array }

/** What the season reads of the kinds `k`: taken whole, as the buffers of a frame are laid over again (cover-made.ts). */
export function kindsShot(k: Kinds): KindsShot {
  const n = k.w * k.h, K = k.planes.kinds, P = k.planes;
  const shot: KindsShot = { w: k.w, h: k.h, K, label: new Float32Array(n * K).fill(-1), rgb: new Float32Array(3 * n * K), left: new Float32Array(n * K), drew: new Float32Array(n * K), stood: k.stood.slice(0, STOOD.n * n * K) };
  for (let i = 0; i < n; i++) for (let t = 0; t < K; t++) {
    if (!kindHeld(k, i, t)) continue;
    const at = i * K + t, from = kindTexel(k, P.from + t, i), to = kindTexel(k, P.to + t, i);
    shot.label[at] = kindSlot(k, i, t);
    shot.drew[at] = Math.floor(k.table[kindTexel(k, P.form + t, i)]) / LEFT_STEPS;
    shot.left[at] = Math.round(k.stood[STOOD.n * at + STOOD.left] * LEFT_STEPS) / LEFT_STEPS;
    for (let c = 0; c < 3; c++) shot.rgb[3 * at + c] = 0.5 * (k.table[from + c] + k.table[to + c]);
  }
  return shot;
}

/** The kinds `shown` with the squares `squares` as `latest` has them (both of one map and as many kinds). */
export function patchedShot(shown: KindsShot, latest: KindsShot, squares: Uint32Array): KindsShot {
  const out = { ...shown, label: shown.label.slice(), rgb: shown.rgb.slice(), left: shown.left.slice(), drew: shown.drew.slice(), stood: shown.stood.slice() }, K = shown.K;
  const parts = [[out.label, latest.label, K], [out.rgb, latest.rgb, 3 * K], [out.left, latest.left, K], [out.drew, latest.drew, K], [out.stood, latest.stood, STOOD.n * K]] as const;
  for (const [into, from, n] of parts) for (const i of squares) into.set(from.subarray(i * n, (i + 1) * n), i * n);
  return out;
}

/** The column of the kind labelled `label` among square `i`'s of `s` (-1: none). */
function columnOf(s: KindsShot, i: number, label: number): number {
  for (let t = 0; t < s.K; t++) if (s.label[i * s.K + t] === label) return t;
  return -1;
}

/** Lying snow holds this many times the depth of its ice (settled snow about 300 kg/m³ against ice 917: Paterson 1994, from memory); a plant is buried from this share of its height on. */
const SNOW_PER_ICE = 3, BURIED_FROM = 0.6;
const ease = (a: number, b: number, x: number): number => { const t = Math.min(Math.max((x - a) / (b === a ? 1 : b - a), 0), 1); return t * t * (3 - 2 * t); };
/** Leaf area eases through the whole month. A little colour shows before much leaf area changes. */
const leavesAt = (u: number): number => ease(0, 1, u);
// The snow's line: the page's copy of web/shaders/lib/season.wgsl `snow_share`, `snow_line`, `cover_line` and `melt_line`.
const SNOW_NONE = 1 / (1 + Math.exp(SNOW_LINE_MOST));
const snowShare = (line: number): number => (1 / (1 + Math.exp(-line)) - SNOW_NONE) / (1 - 2 * SNOW_NONE);
const lineOf = (share: number): number => { const p = SNOW_NONE + (1 - 2 * SNOW_NONE) * share; return Math.log(p / (1 - p)); };
const coverLine = (ice: number): number => lineOf(Math.tanh(Math.min(Math.max(ice / COVER_ICE_M, 0), 10)));
const meltLine = (t: number, melt: number): number => (melt > 0 ? Math.min(Math.max((melt - t) * SNOW_MELT_LINE, -SNOW_LINE_MOST), SNOW_LINE_MOST) : SNOW_LINE_MOST);
/** The share of ground of `ice` m of frozen cover at `t` K under snow and ice. */
const snowOf = (ice: number, t: number, melt: number): number => snowShare(Math.min(coverLine(ice), meltLine(t, melt)));
/** The depth of the snow there, m: what the melt leaves of it. */
const snowDepth = (ice: number, t: number, melt: number): number => SNOW_PER_ICE * ice * snowShare(meltLine(t, melt));
/** Depth of snow, m, over which the branches fill. The stock follows the same two-month melt as the floor.
 * A snowy square supplies snow to neighbouring crowns even where it has no trees of its own. */
const CROWN_DEPTH_M = 0.03;
const branchStock = (depth: number): number => Math.tanh(depth / CROWN_DEPTH_M);
/** The share of a plant `height` m tall that shows over snow `depth` m deep (draw.wgsl `above_snow`). */
const aboveSnow = (depth: number, height: number): number => 1 - ease(BURIED_FROM * height, height, depth);
/** The texels of the season now (plates.wgsl `season_tex`): a square and one all round it, in six layers of four numbers. */
const NOW_LAYERS = SEASON_FALL_LAYER + 1;

/** The season now of a version's plates on the card, and what it was written for: the turn of the month, the month's blend `u`, whether the map is a globe and the kinds it was laid from. */
interface Table { texture: Texture; turn: number; u: number; globe: boolean; shot: KindsShot | null }

/** Whether the plates of a version whose kinds are `drawn` can be carried to the month whose kinds are `now`: the compose takes a kind's leaves away and moves its colour,
 * but cannot add leaves the version did not draw, so no kind may have more leaves left now than it drew. A version draws the larger of its two months' leaf shares.
 * It needs a new drawing once growth takes it beyond that. */
function carries(drawn: KindsShot, now: KindsShot): boolean {
  if (drawn.w !== now.w || drawn.h !== now.h) return true;
  for (let i = 0; i < now.w * now.h; i++) for (let t = 0; t < now.K; t++) {
    const at = i * now.K + t, col = now.label[at] < 0 ? -1 : columnOf(drawn, i, now.label[at]);
    if (col >= 0 && now.left[at] > drawn.drew[i * drawn.K + col]) return false;
  }
  return true;
}

/** The share of ground under stands losing leaves during the reported month. */
function crownLoss(end: KindsShot | null, n: number) {
  const loss = new Float32Array(n);
  if (end) for (let i = 0; i < n; i++) {
    for (let t = 0; t < end.K; t++) loss[i] += end.stood[STOOD.n * (i * end.K + t) + STOOD.fell];
    loss[i] = Math.min(loss[i], 1);
  }
  return loss;
}

/** The season bindings and whether this draw can read the cloud projections. */
export interface SeasonDraw { bindings: Draw['binds']; clouds: boolean }

export class Season {
  /** The climate currently shown, interpolated along with the season. */
  private air = new Atmosphere();
  private airSeed = 0;
  private band: [number, number] = [0, 0];
  private hasDunes = false;
  /** The month shown's kinds: the end's (the latest month's) and, column for column with them, the start's colours and leaves left, four numbers a kind (null: no cover). */
  private end: KindsShot | null = null;
  private start = new Float32Array(0);
  /** Standing crown share losing leaves to cold or season, from the cover record. */
  private lossStart = new Float32Array(0);
  private lossEnd = new Float32Array(0);
  private thawStart = new Float32Array(0);
  private thawEnd = new Float32Array(0);
  private dryChangeStart = new Float32Array(0);
  private dryChangeEnd = new Float32Array(0);
  /** The cells' dry ground's frozen cover, m of ice, and temperature, K, of the three months the snow blends, three numbers a square; and the melting point, K. */
  private ice = new Float32Array(0);
  private temp = new Float32Array(0);
  private melt = 0;
  /** The map's squares across and down, and a square's side, m. */
  private squares = { w: 0, h: 0, m: 0 };
  /** The clock's frame the month shown last turned for (-1: none yet), the clock's share then, the turns so far, and `u` where the fast gear holds it (null: it does not). */
  private turnedFor = -1;
  private shareAt = 0;
  private turns = 0;
  private held: number | null = null;
  /** The blend the season now is written for (`update`): `u` as it stood when a frame last took it, at most `SEASON_FPS` times a second, so every compose of a frame reads one season now. */
  private stamped = 0;
  private stampedAt = 0;
  private readonly tables = new Map<number, Table>();
  private blank: Texture | null = null;

  /** How far the month shown has come from its start, 0..1: at its end once a newer frame arrived (the clock's from became what its to was, between.ts), until it turns. */
  u(): number {
    if (this.held !== null) return this.held;
    if (this.turnedFor !== between.frames) return 1;
    const s = between.now().share;
    return this.shareAt >= 1 ? 1 : Math.min(Math.max((s - this.shareAt) / (1 - this.shareAt), 0), 1);
  }

  /** Whether the month shown moves (the compose is drawn again at `SEASON_FPS`). */
  moving(): boolean { return this.turnedFor >= 0 && this.held === null && this.stamped < 1; }

  /** Turn the month shown where the latest month of `land` and of `layer`'s cover is published for the clock's latest frame, or the fast gear was left; hold it at the fast gear. Where the
   * version the plates are of (its cover generation `drawn`) cannot be carried to the new month, its version is due again (`carries`). Whether the texture inputs changed. */
  update(land: Land | null, layer: GpuLayer | null, drawn: number | null): boolean {
    if (land) this.hasDunes = land.hasAnyDunes();
    const turned = this.advance(land, layer, drawn), now = performance.now(), u = this.u();
    if (!turned && (this.turnedFor < 0 || u === this.stamped || (u < 1 && now - this.stampedAt < 1000 / SEASON_FPS))) return false;
    this.stamped = u;
    this.stampedAt = now;
    return true;
  }

  /** `update`'s turn of the month. */
  private advance(land: Land | null, layer: GpuLayer | null, drawn: number | null): boolean {
    if (!land) return false;
    if (between.keeping()) { this.held ??= this.u(); return false; }
    const left = this.held !== null, due = land.frame === between.frames && (!layer || layer.coverFrame() === between.frames) && this.turnedFor !== between.frames;
    if (!left && !due) return false;
    this.turn(land, layer?.cover() ?? null, this.u());
    this.held = null;
    this.turnedFor = between.frames;
    this.shareAt = between.now().share;
    const shot = layer && drawn !== null ? layer.shot(drawn) : null;
    // (Only a month is asked of: what an edit changed is drawn again by the version of its places.)
    if (!between.edited && this.end && shot && !carries(shot, this.end)) between.outgrown();
    return true;
  }

  /** The month shown turns where it stood (`u`): the latest month of `land` and the cover `kinds` are its end. */
  private turn(land: Land, kinds: Kinds | null, u: number): void {
    const n = land.tiles.map.w * land.tiles.map.h, first = this.turnedFor < 0 || this.ice.length !== 3 * n;
    const ice = new Float32Array(n), temp = new Float32Array(n);
    land.dryCover(ice, temp);
    if (first) { this.ice = new Float32Array(3 * n); this.temp = new Float32Array(3 * n); }
    for (let i = 0; i < n; i++) for (const [m, v] of [[this.ice, ice[i]], [this.temp, temp[i]]] as const) {
      const a = first ? v : m[3 * i] + u * (m[3 * i + 1] - m[3 * i]), b = first ? v : m[3 * i + 1] + u * (m[3 * i + 2] - m[3 * i + 1]);
      m[3 * i] = a; m[3 * i + 1] = b; m[3 * i + 2] = v;
    }
    this.melt = land.meltingPoint;
    this.squares = { w: land.tiles.map.w, h: land.tiles.map.h, m: land.tiles.map.cell_m };
    this.air.turn(land.atmosphere ?? { climate: new Float32Array(4 * n), plantCover: new Uint8Array(n) }, u);
    this.airSeed = land.atmosphereSeed ?? 0;
    this.band = land.band;

    const end = kinds ? kindsShot(kinds) : null, start = new Float32Array(end ? 4 * end.left.length : 0), was = this.end;
    if (end) for (let i = 0; i < end.w * end.h; i++) for (let t = 0; t < end.K; t++) {
      const at = i * end.K + t, old = was && was.w === end.w && was.h === end.h ? columnOf(was, i, end.label[at]) : -1;
      const ends = (x: KindsShot, a: number) => [x.rgb[3 * a], x.rgb[3 * a + 1], x.rgb[3 * a + 2], x.left[a]];
      const to = ends(end, at), from = old < 0 ? to : ends(was!, i * was!.K + old);
      for (let c = 0; c < 4; c++) start[4 * at + c] = old < 0 ? to[c] : this.start[4 * (i * was!.K + old) + c] + (c === 3 ? leavesAt(u) : u) * (from[c] - this.start[4 * (i * was!.K + old) + c]);
    }
    // Read the month's measured shedding even if new foliage replaces it or a
    // snapshot was just opened. A change of slot, fire or pruning is not leaf fall.
    const loss = crownLoss(end, n);
    if (this.lossEnd.length !== n) this.lossStart = loss.slice();
    else for (let i = 0; i < n; i++) this.lossStart[i] += u * (this.lossEnd[i] - this.lossStart[i]);
    this.lossEnd = loss;
    const thaw = new Float32Array(n), dryChange = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      thaw[i] = first ? 0 : Math.max(0, 0.5 * (snowOf(this.ice[3 * i], this.temp[3 * i], this.melt) - snowOf(this.ice[3 * i + 2], this.temp[3 * i + 2], this.melt)));
      dryChange[i] = first ? 0 : this.air.dryEnd[i] - this.air.dryStart[i];
    }
    if (this.thawEnd.length !== n) { this.thawStart = thaw.slice(); this.dryChangeStart = dryChange.slice(); }
    else for (let i = 0; i < n; i++) {
      this.thawStart[i] += u * (this.thawEnd[i] - this.thawStart[i]);
      this.dryChangeStart[i] += u * (this.dryChangeEnd[i] - this.dryChangeStart[i]);
    }
    this.thawEnd = thaw; this.dryChangeEnd = dryChange;
    this.end = end;
    this.start = start;
    this.turns++;
  }

  /** The bindings of the compose (plates.wgsl) for the plates of the version whose cover is generation `gen` of `layer` (none: no cover): the season now (`nowTexture`) and whether
   * it is laid; with no season (a tape's map, which lays its own snow, or before a month is published) it is not laid. */
  binds(gpu: Gpu, layer: GpuLayer | null, gen: number, globe: boolean, earth = true, reduced = false): SeasonDraw {
    const on = this.turnedFor >= 0, shot = on && layer ? layer.shot(gen) : null;
    const ms = between.now().ms, phase = airPhase(ms), moving = on && earth && !reduced;
    const u = new Uniforms(5).vec4(on ? 1 : 0, this.squares.w, this.squares.h, this.squares.m).vec4(...storedColour(BARE_RGB), 0).vec4(globe ? 1 : 0, ...this.band, 0).vec4(...BARK_DIR, 0)
      .vec4(((this.airSeed % 65536) + 65536) % 65536, ms / 1000, phase, moving ? (this.hasDunes ? 2 : 1) : 0);
    const bindings = { [BIND.season]: u.buffer, [BIND.seasonTex]: on ? this.nowTexture(gpu, gen, shot, globe) : (this.blank ??= blankOf(gpu)) };
    return { bindings, clouds: moving && phase >= 0 };
  }

  /** The season now of the version of generation `gen` (its kinds `shot`: null where it holds none), on the card: written where the month turned since it was, and while the month moves for the blend
   * the frame took (`update`: at most `SEASON_FPS` times a second, the last write of a blend never skipped). Layer 0 of each square: the line of its snow, how much of the crowns it buries,
   * the share of the leaves the version drew that its kinds keep, how much snow they hold; layer 1: what a texel's distance off the bark line is multiplied by to read its leaf part, then the colour the leaves have taken on since the version;
   * layer 2: what a texel's luminance is multiplied by to read its light, branch snow, crown weight, and dryness; layer 3: wind east and south, m/s, and fog and cloud suitability; layer 4: measured crown leaf loss, snow retreat, signed drying and the cover of surface litter.
   * Layer SEASON_FALL_LAYER holds the local strengths of rain, snowfall, blizzard and thunder. A square's
   * kinds weigh by the share of the ground their crowns cover. */
  private nowTexture(gpu: Gpu, gen: number, shot: KindsShot | null, globe: boolean): Texture {
    const { w, h } = this.squares, held = this.tables.get(gen);
    let table = held && held.texture.w === w + 2 && held.texture.h === h + 2 ? held : null;
    if (!table) { if (held) gpu.drop(held.texture); table = { texture: gpu.texture('season now', w + 2, h + 2, 'rgba16float', NOW_LAYERS), turn: -1, u: -1, globe, shot }; this.tables.set(gen, table); }
    const u = this.stamped;
    if (table.turn === this.turns && table.globe === globe && table.u === u && table.shot === shot) return table.texture;
    const data = this.squaresNow(shot, u, globe);
    for (let l = 0; l < NOW_LAYERS; l++) gpu.write(table.texture, data[l], 0, l);
    Object.assign(table, { turn: this.turns, u, globe, shot });
    return table.texture;
  }

  /** The numbers of the season now (`nowTexture`) at month blend `u` for the kinds `shot`, a texel a square with one all round it, as 16-bit floats of the six layers. */
  private squaresNow(shot: KindsShot | null, u: number, globe: boolean): Uint16Array[] {
    const { w, h } = this.squares, side = w + 2, layers = Array.from({ length: NOW_LAYERS }, () => new Uint16Array(4 * side * (h + 2)));
    const end = this.end, same = shot !== null && end !== null && end.w === shot.w && end.h === shot.h, sq = new Float32Array(4 * NOW_LAYERS);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      this.squareNow(sq, i, u, shot, same ? end : null);
      for (let n = 0; n < sq.length; n++) layers[n >> 2][4 * ((y + 1) * side + x + 1) + (n & 3)] = half(sq[n]);
    }
    // (All round it the squares past the map's edge: east and west round a globe, else the edge's own.)
    for (let y = 0; y < h + 2; y++) for (let x = 0; x < side; x++) {
      if (y >= 1 && y <= h && x >= 1 && x <= w) continue;
      const sx = globe ? (x - 1 + w) % w + 1 : Math.min(Math.max(x, 1), w), sy = Math.min(Math.max(y, 1), h);
      for (const layer of layers) for (let n = 0; n < 4; n++) layer[4 * (y * side + x) + n] = layer[4 * (sy * side + sx) + n];
    }
    return layers;
  }

  /** The numbers of the season now of square `i` into `out` (`nowTexture`). The square's crowns weigh their kinds by the share of the ground they cover; their colours are the mean of the kinds'. */
  private squareNow(out: Float32Array, i: number, u: number, shot: KindsShot | null, end: KindsShot | null): void {
    const mix = (a: number, b: number) => a + u * (b - a), months = (f: (k: number) => number) => 0.5 * mix(f(0), f(1)) + 0.5 * mix(f(1), f(2));
    const share = months((k) => snowOf(this.ice[3 * i + k], this.temp[3 * i + k], this.melt)), depth = months((k) => snowDepth(this.ice[3 * i + k], this.temp[3 * i + k], this.melt));
    out.fill(0);
    out[0] = lineOf(share);
    out[2] = 1;
    out[9] = branchStock(depth);
    if (this.air.dryEnd.length > i) out[11] = mix(this.air.dryStart[i], this.air.dryEnd[i]);
    if (this.air.end.length >= 4 * (i + 1)) for (let c = 0; c < 4; c++) out[12 + c] = mix(this.air.start[4 * i + c], this.air.end[4 * i + c]);
    if (this.lossEnd.length > i) out[16] = mix(this.lossStart[i], this.lossEnd[i]);
    if (this.thawEnd.length > i) out[17] = mix(this.thawStart[i], this.thawEnd[i]);
    if (this.dryChangeEnd.length > i) out[18] = mix(this.dryChangeStart[i], this.dryChangeEnd[i]);
    if (this.air.litterEnd.length > i) out[19] = mix(this.air.litterStart[i], this.air.litterEnd[i]);
    for (let c = 0; c < 4; c++) {
      const k = 4 * i + c;
      out[4 * SEASON_FALL_LAYER + c] = mix(this.air.fallStart[k], this.air.fallEnd[k]);
    }
    if (!shot) return;
    let weight = 0, buried = 0, keep = 0, hold = 0;
    const drawn: Rgb = [0, 0, 0], now: Rgb = [0, 0, 0];
    for (let t = 0; t < shot.K; t++) {
      const k = i * shot.K + t, label = shot.label[k], s = STOOD.n * k, c = shot.stood[s + STOOD.crowns];
      if (label < 0 || c <= 0) continue;
      const col = end ? columnOf(end, i, label) : -1, e = col < 0 ? -1 : i * end!.K + col;
      let left = shot.drew[k];
      for (let n = 0; n < 3; n++) {
        drawn[n] += c * shot.rgb[3 * k + n];
        now[n] += c * (col < 0 ? shot.rgb[3 * k + n] : mix(this.start[4 * e + n], end!.rgb[3 * e + n]));
      }
      if (col >= 0) left = this.start[4 * e + 3] + leavesAt(u) * (end!.left[e] - this.start[4 * e + 3]);
      weight += c; hold += c * shot.stood[s + STOOD.hold];
      keep += c * (left < shot.drew[k] ? left / shot.drew[k] : 1);
      buried += c * (1 - aboveSnow(depth, shot.stood[s + STOOD.height]));
    }
    if (weight <= 0) return;
    const leaves = leavesOf(drawn.map(v => v / weight) as Rgb, now.map(v => v / weight) as Rgb);
    out.set([buried / weight, keep / weight, hold / weight, leaves.off, ...leaves.change, leaves.lit], 1);
    out[10] = 1;
  }

  /** Give up the season now of the generations but those numbered in `keep`. */
  release(gpu: Gpu, keep: number[]): void {
    for (const [gen, t] of this.tables) if (!keep.includes(gen)) { gpu.drop(t.texture); this.tables.delete(gen); }
  }

  /** A new world: what it holds on `gpu` is let go, and the month shown starts again at the next publish. */
  reset(gpu: Gpu | null): void {
    if (gpu) for (const t of [...[...this.tables.values()].map(x => x.texture), this.blank]) if (t) gpu.drop(t);
    this.tables.clear(); this.blank = null;
    this.turnedFor = -1; this.held = null; this.end = null; this.lossStart = new Float32Array(0); this.lossEnd = new Float32Array(0); this.thawStart = new Float32Array(0); this.thawEnd = new Float32Array(0); this.dryChangeStart = new Float32Array(0); this.dryChangeEnd = new Float32Array(0); this.air = new Atmosphere(); this.airSeed = 0; this.hasDunes = false;
  }

  /** Whether a visible square can show the Earth atmosphere. */
  airVisible(x: number, y: number, w: number, h: number, globe: boolean, plants: boolean, sand = false, spindrift = false): boolean {
    return this.air.visible(x, y, w, h, this.squares.w, this.squares.h, globe, this.stamped, plants, sand, spindrift);
  }
}

/** The texture the compose reads where the season is not laid (it reads nothing of it). */
function blankOf(gpu: Gpu): Texture {
  const t = gpu.texture('season blank', 1, 1, 'rgba16float', NOW_LAYERS);
  gpu.write(t, new Uint16Array(4 * NOW_LAYERS));
  return t;
}
