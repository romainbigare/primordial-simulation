// The season on the plates (web/shaders/lib/season.wgsl): a plate is drawn at its version's month without its snow, each texel's alpha saying what the season
// changes there, and the compose (web/shaders/plates.wgsl) lays the month shown over the plates at every frame. So the leaves and the snow move on a little at every
// frame, and no plate is drawn again for them; the plates are drawn again as a season turns, for what only a drawing shows (a crown that goes bare, the grass).
//
// The month shown is one blend, from where it stood when it last turned (`start`) to the latest month (`end`), by `u`: from 0 at the turn to 1 as the clock's
// share comes to the end of its blend (between.ts). It turns once the latest month's land and cover are published for the clock's latest frame: the new start
// is where the blend stood (at its end, the month before), so the month shown goes on from where it stood, with no step.
//  - The kinds' colours: each kind of each square, by its label (its slot in its cell's cover, kinds_before.ts), from its start colour to its end colour. The
//    compose multiplies a plant's texel by that colour over the colour its version drew it in, each channel in linear light.
//  - The snow: the cells' dry ground's frozen cover and temperature of three months `a`, `b`, `c`, the compose's snow shown ½ mix(a, b, u) + ½ mix(b, c, u)
//    (plates.wgsl `snow_shown`): a month's snow comes in over two blends of the clock (about 20 s at real time), and at the turn (a, b, c) become
//    (mix(a, b, u), mix(b, c, u), the new month), so the snow goes on where it stood.
// At the fast gear the map holds the season it shows (between.ts `keepSeason`): the month shown holds where it stands (no turn, `u` held), and turns once the gear
// is left, as every turn does, from where it stood.
import type { Draw, Gpu, Texture } from './gpu';
import { Uniforms } from './gpu';
import { between } from './between';
import { type Kinds, STOOD } from './canopy';
import { kindHeld, kindSlot, kindTexel } from './kinds_before';
import type { Land } from './land';
import { BIND } from './layout';
import type { GpuLayer } from './map-types';

/** The compose is drawn again this many times a second while the month shown moves: a month's change takes a blend of about ten seconds, so a frame moves it
 * by a hundredth of a step. */
export const SEASON_FPS = 10;

/** The colour a kind's texel is multiplied by is taken over its version's colour at least this bright (linear), so a black kind does not divide by none. */
const COLOUR_LEAST = 1e-4;

/** The kinds of a cover as the season reads them, kind `t` of square `i` at `i K + t`: its label (-1: no kind stands there), its colour (linear, the mean of the
 * colours its plants span), and what `STOOD` says of its plants. */
export interface KindsShot { w: number; h: number; K: number; label: Float32Array; rgb: Float32Array; stood: Float32Array }

/** What the season reads of the kinds `k`: taken whole, as the buffers of a frame are laid over again (cover-made.ts). */
export function kindsShot(k: Kinds): KindsShot {
  const n = k.w * k.h, K = k.planes.kinds, P = k.planes;
  const shot: KindsShot = { w: k.w, h: k.h, K, label: new Float32Array(n * K).fill(-1), rgb: new Float32Array(3 * n * K), stood: k.stood.slice(0, STOOD.n * n * K) };
  for (let i = 0; i < n; i++) for (let t = 0; t < K; t++) {
    if (!kindHeld(k, i, t)) continue;
    const at = i * K + t, from = kindTexel(k, P.from + t, i), to = kindTexel(k, P.to + t, i);
    shot.label[at] = kindSlot(k, i, t);
    for (let c = 0; c < 3; c++) shot.rgb[3 * at + c] = 0.5 * (k.table[from + c] + k.table[to + c]);
  }
  return shot;
}

/** The column of the kind labelled `label` among square `i`'s of `s` (-1: none). */
function columnOf(s: KindsShot, i: number, label: number): number {
  for (let t = 0; t < s.K; t++) if (s.label[i * s.K + t] === label) return t;
  return -1;
}

/** A version's kinds as the month shown sees them, on the card (`kindsTexture`), and the turn they were written at. */
interface Table { texture: Texture; turn: number }

export class Season {
  /** The month shown's kinds: the end's (the latest month's) and, column for column with them, the start's colours (null: no cover). */
  private end: KindsShot | null = null;
  private start = new Float32Array(0);
  /** The cells' dry ground's frozen cover, m of ice, and temperature, K, of the three months the snow blends, three numbers a square; and the melting point, K. */
  private ice = new Float32Array(0);
  private temp = new Float32Array(0);
  private melt = 0;
  private squares = { w: 0, h: 0 };
  /** The clock's frame the month shown last turned for (-1: none yet), the clock's share then, the turns so far, and `u` where the fast gear holds it (null: it does not). */
  private turnedFor = -1;
  private shareAt = 0;
  private turns = 0;
  private held: number | null = null;
  private snow: Texture | null = null;
  private snowTurn = -1;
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
  moving(): boolean { return this.turnedFor >= 0 && this.held === null && this.u() < 1; }

  /** Turn the month shown where the latest month of `land` and of `layer`'s cover is published for the clock's latest frame, or the fast gear was left; hold it at the fast gear. Whether it turned. */
  update(land: Land | null, layer: GpuLayer | null): boolean {
    if (!land) return false;
    if (between.keeping()) { this.held ??= this.u(); return false; }
    const left = this.held !== null, due = land.frame === between.frames && (!layer || layer.coverFrame() === between.frames) && this.turnedFor !== between.frames;
    if (!left && !due) return false;
    this.turn(land, layer?.cover() ?? null, this.u());
    this.held = null;
    this.turnedFor = between.frames;
    this.shareAt = between.now().share;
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
    this.squares = { w: land.tiles.map.w, h: land.tiles.map.h };
    const end = kinds ? kindsShot(kinds) : null, start = new Float32Array(end ? end.rgb.length : 0), was = this.end;
    if (end) for (let i = 0; i < end.w * end.h; i++) for (let t = 0; t < end.K; t++) {
      const at = i * end.K + t, old = was && was.w === end.w && was.h === end.h ? columnOf(was, i, end.label[at]) : -1;
      for (let c = 0; c < 3; c++) start[3 * at + c] = old < 0 ? end.rgb[3 * at + c] : this.start[3 * (i * was!.K + old) + c] + u * (was!.rgb[3 * (i * was!.K + old) + c] - this.start[3 * (i * was!.K + old) + c]);
    }
    this.end = end;
    this.start = start;
    this.turns++;
  }

  /** The bindings of the compose (plates.wgsl) for the plates of the version whose cover is generation `gen` of `layer` (none: no cover): the kinds of the version as the month
   * shown sees them, the snow shown and the month's share; with no season (a tape's map, which lays its own snow) the season is not laid. */
  binds(gpu: Gpu, layer: GpuLayer | null, gen: number, globe: boolean): Draw['binds'] {
    const on = this.turnedFor >= 0, shot = on && layer ? layer.shot(gen) : null, K = shot?.K ?? 0;
    const u = new Uniforms(2).vec4(this.u(), this.melt, K, on ? 1 : 0).vec4(this.squares.w, this.squares.h, globe ? 1 : 0);
    const blank = (this.blank ??= blankOf(gpu));
    return { [BIND.season]: u.buffer, [BIND.seasonKinds]: on && shot ? this.kindsTexture(gpu, gen, shot) : blank, [BIND.seasonSnow]: on ? this.snowTexture(gpu) : blank };
  }

  /** The snow's months on the card (plates.wgsl `season_snow`): the frozen cover, then the temperature, a band each, written at each turn. */
  private snowTexture(gpu: Gpu): Texture {
    const { w, h } = this.squares, n = w * h;
    if (!this.snow || this.snow.w !== w || this.snow.h !== 2 * h) { if (this.snow) gpu.drop(this.snow); this.snow = gpu.texture('season snow', w, 2 * h, 'rgba32float'); this.snowTurn = -1; }
    if (this.snowTurn !== this.turns) {
      const data = new Float32Array(4 * 2 * n);
      for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { data[4 * i + c] = this.ice[3 * i + c]; data[4 * (n + i) + c] = this.temp[3 * i + c]; }
      gpu.write(this.snow, data);
      this.snowTurn = this.turns;
    }
    return this.snow;
  }

  /** The kinds of the version of generation `gen`, `shot`, as the month shown sees them, on the card (plates.wgsl `season_kinds`), written where the month turned since. Of each
   * square `K` + 1 texels across (its kinds, then its far field's crowns: its kinds' by the share of the ground their crowns cover), in three bands: the start colour
   * over the version's and the snow the crowns hold; the end colour over the version's and the plants' height, m; the version's colour. */
  private kindsTexture(gpu: Gpu, gen: number, shot: KindsShot): Texture {
    const { w, h, K } = shot, across = K + 1, held = this.tables.get(gen);
    let table = held && held.texture.w === w * across && held.texture.h === 3 * h ? held : null;
    if (!table) { if (held) gpu.drop(held.texture); table = { texture: gpu.texture('season kinds', w * across, 3 * h, 'rgba32float'), turn: -1 }; this.tables.set(gen, table); }
    if (table.turn === this.turns) return table.texture;
    const data = new Float32Array(4 * w * across * 3 * h), end = this.end, same = end !== null && end.w === w && end.h === h;
    const texel = (i: number, t: number, band: number) => 4 * ((band * h + Math.floor(i / w)) * w * across + (i % w) * across + t);
    for (let i = 0; i < w * h; i++) {
      const field = { v: [0, 0, 0], start: [0, 0, 0], end: [0, 0, 0], hold: 0, height: 0, crowns: 0 };
      for (let t = 0; t < K; t++) {
        const at = i * K + t, label = shot.label[at], s = STOOD.n * at;
        if (label < 0) continue;
        const col = same ? columnOf(end, i, label) : -1, v = [0, 1, 2].map(c => shot.rgb[3 * at + c]);
        const startRgb = v.map((x, c) => (col < 0 ? x : this.start[3 * (i * end!.K + col) + c])), endRgb = v.map((x, c) => (col < 0 ? x : end!.rgb[3 * (i * end!.K + col) + c]));
        const a = texel(i, t, 0), b = texel(i, t, 1), d = texel(i, t, 2), crowns = shot.stood[s + STOOD.crowns];
        for (let c = 0; c < 3; c++) {
          data[a + c] = startRgb[c] / Math.max(v[c], COLOUR_LEAST); data[b + c] = endRgb[c] / Math.max(v[c], COLOUR_LEAST); data[d + c] = v[c];
          field.v[c] += crowns * v[c]; field.start[c] += crowns * startRgb[c]; field.end[c] += crowns * endRgb[c];
        }
        data[a + 3] = shot.stood[s + STOOD.hold]; data[b + 3] = shot.stood[s + STOOD.height];
        field.hold += crowns * shot.stood[s + STOOD.hold]; field.height += crowns * shot.stood[s + STOOD.height]; field.crowns += crowns;
      }
      const a = texel(i, K, 0), b = texel(i, K, 1), d = texel(i, K, 2), f = Math.max(field.crowns, 1e-9);
      for (let c = 0; c < 3; c++) {
        data[a + c] = field.crowns > 0 ? field.start[c] / Math.max(field.v[c], COLOUR_LEAST * f) : 1;
        data[b + c] = field.crowns > 0 ? field.end[c] / Math.max(field.v[c], COLOUR_LEAST * f) : 1;
        data[d + c] = field.v[c] / f;
      }
      data[a + 3] = field.hold / f; data[b + 3] = field.height / f;
    }
    gpu.write(table.texture, data);
    table.turn = this.turns;
    return table.texture;
  }

  /** Give up the kinds' tables of the generations but those numbered in `keep`. */
  release(gpu: Gpu, keep: number[]): void {
    for (const [gen, t] of this.tables) if (!keep.includes(gen)) { gpu.drop(t.texture); this.tables.delete(gen); }
  }

  /** A new world: what it holds on `gpu` is let go, and the month shown starts again at the next publish. */
  reset(gpu: Gpu | null): void {
    if (gpu) for (const t of [...[...this.tables.values()].map(x => x.texture), this.snow]) if (t) gpu.drop(t);
    this.tables.clear(); this.snow = null; this.snowTurn = -1;
    this.turnedFor = -1; this.held = null; this.end = null;
  }
}

/** The texture the compose reads where the season is not laid (it reads nothing of it). */
function blankOf(gpu: Gpu): Texture {
  const t = gpu.texture('season blank', 1, 1, 'rgba32float');
  gpu.write(t, new Float32Array(4));
  return t;
}
