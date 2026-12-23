// The burns of god mode on the live map, kept while the page runs (fire_burn.wgsl `burn_at`). The core burns a stroke's fire
// as a share of each cell it reached, with nothing of where in the cell (a small burn is spread over its patch, the core's
// `cover::hit`), so the page lays each square's share about where the fire took as it would have grown: the brush's heat
// lights the remains at some places under it first (god-fire.ts `litSites`), and from each the fire grows as an ellipse
// downwind, its length over its breadth by the wind at mid-flame (Anderson 1983), its head as far ahead of where it
// took as its length and breadth give (Alexander 1985). Each square's burnt land is the part of it those ellipses reach
// first, as much as its share (`limits`), so the burn's shape is the core's shares, before and after the world plays,
// while its front sweeps them in the order the fire reached them. Up to `BURNS` burns lie on the map, each with its own
// share of a square, age and damage.

import { scene } from './scene-clock';
import { BURN_RAGGED } from './layout';
import { ASH_WARP_SHARE, PLANT_M, type Rect } from './change-reach';
import { BLEND_SQUARES, type Squares, joinSquares } from './plate-grid';

/** What a burn left glowing cools, its embers and its hot ground (an impact's floor): its heat, 1 when fresh, falls by
 * e^-(hours / `HOT_COOL_H`) of the world's time since its front played out (embers smoulder for hours; a melt sheet's
 * crust glows bright at first, dims over hours and is dark after about a day: from memory). The page plays the
 * cooling at `HOT_PLAY_H_S` hours a scene second, as it plays a burn's front; the world's months cool it as they pass. A heat under `HOT_GONE` glows no more (fire_burn.wgsl `burn_at`, `hot_at`). */
const HOT_COOL_H = 8, HOT_PLAY_H_S = 0.5, HOT_GONE = 0.01;
/** Hours in a month of the world (30 days). */
const MONTH_H = 720;
/** While what a burn left glowing cools, the map is drawn anew each time its heat moved by this much (`heat`). */
const HOT_STEP = 0.02;
/** The most burns the map draws at once (fire.wgsl `BURNS`): the newest. */
export const BURNS = 4;
/** The most places a burn grows from (fire.wgsl `SEEDS`). */
export const SEEDS = 8;
/** Of fire.wgsl's uniforms (`Fire.burns`), the four-wide members a burn takes: its shape, its play and damage, the
 * count of its places, its places two a member, and the heat of its hot ground. */
export const BURN_VEC4S = 4 + SEEDS / 2;
/** A front that has passed: its reach, m, past any square's (fire_burn.wgsl `burn_at`). */
const PASSED_M = 1e9;
/** The wind at mid-flame is this share of the low wind (an unsheltered fuel bed's wind adjustment factor, about 0.4:
 * Andrews 2012). */
const MIDFLAME = 0.4;
/** Metres a second in a mile an hour (Anderson's fit is in miles an hour). */
const M_S_PER_MPH = 0.44704;
/** Anderson's (1983) length over breadth of a wind-driven fire: 0.936 e^(0.2566 U) + 0.461 e^(-0.1548 U) - 0.397, U
 * in mph at mid-flame, held to `LB_MOST` (his fits reach about 8). */
const LB_A = 0.936, LB_B = 0.2566, LB_C = 0.461, LB_D = 0.1548, LB_E = 0.397, LB_MOST = 8;
/** A square's burnt land is found from this many points along each of its sides. */
const SIDE_POINTS = 32;
/** A burn plays at `FRONT_M_S` m of its mean growth a second of the scene clock, taking no less than `FRONT_LEAST_MS`
 * and no more than `FRONT_MOST_MS`. */
const FRONT_M_S = 30, FRONT_LEAST_MS = 4000, FRONT_MOST_MS = 15000;
/** Frames a second while a burn plays. */
const FRONT_FPS = 20;
/** A burn flares as it takes (fire.wgsl `BurnAt.flare`): 1 at its start, dying away by e^-(t / this) over this many ms. */
const FLARE_MS = 1500;
/** The flames of a burn stand over the ground this many s of its play behind its front, and no more than this many of
 * their lengths deep (fire.wgsl `BurnAt.band`): the band burning is as deep as the front runs in that time, so a front
 * that sweeps a county in seconds is a wide wall of fire, not a line, but a grass fire's wall is thin and a forest's
 * thick. */
const FLAME_BAND_S = 0.5, FLAME_BAND_LENGTHS = 40;
/** A burn's edge is ragged by up to this many times `BURN_RAGGED` of its reach (lib/fire_burn.wgsl `burn_by`: its patches'
 * number lies within this), of a reach of no less than `BURN_EDGE_LEAST_M` m (`BURN_RAGGED_LEAST_M`); its hot ground
 * reaches no farther than this many times its `hot` (`HOT_RAGGED`, held). */
const BURN_EDGE_MOST = 2, BURN_EDGE_LEAST_M = 20, HOT_EDGE_REACH = 1.35;
/** A square's months since it last burnt are told to within this many months (the tape's levels are a 255th of the
 * layer's top). */
export const AGE_SLACK = 0.5;

/** How a burn grows: the way downwind (east, south; a unit), how far its head runs ahead of its mean growth, its breadth
 * over its length (`shape`), and the places it grows from, m. */
interface Growth { way: [number, number]; ahead: number; breadth: number; seeds: [number, number][] }

/** A burn: how it grows; each square it burnt with how far its mean growth reaches when it has taken that square's
 * share (`limits`, m); the farthest of those; the share of the soft tissue on its land it killed and its flames' length,
 * m (the core's, of its squares); the world's month the core burnt it in; and its play: when it began and was last drawn
 * (scene ms), how long it plays (ms), and whether it played out; how far about its places the ground is
 * hot, m (0: none), and the heat of what it left glowing as last drawn (`heat`). */
interface Burn extends Growth {
  squares: Map<number, number>; end: number; crown: number; length: number; month: number;
  begun: number; drawn: number; ms: number; over: boolean; hot: number; shown: number;
}

/** The shape of a fire in the low wind (`east`, `north`, m/s): the way downwind, how far its head runs ahead of its
 * mean growth (0: none, a circle about where it took), and its breadth over its length. */
function shape(east: number, north: number): Omit<Growth, 'seeds'> {
  const speed = Math.hypot(east, north), mph = (MIDFLAME * speed) / M_S_PER_MPH;
  const lb = Math.min(Math.max(LB_A * Math.exp(LB_B * mph) + LB_C * Math.exp(-LB_D * mph) - LB_E, 1), LB_MOST);
  // (Alexander 1985: the head's speed over the back's, (LB + √(LB² − 1)) / (LB − √(LB² − 1)).)
  const root = Math.sqrt(lb * lb - 1), hb = (lb + root) / (lb - root);
  return { way: speed > 0 ? [east / speed, -north / speed] : [1, 0], ahead: (hb - 1) / (hb + 1), breadth: 1 / lb };
}

/** How far burn `g`'s mean growth has reached when its edge reaches the point (x, y), m (fire.wgsl `burn_time`): the
 * least over its places of the ellipse of semi-axes t along the wind and `breadth` t across it, its centre `ahead` t
 * downwind of the place. */
function reachAt(g: Growth, x: number, y: number): number {
  const c = g.ahead, k = 1 - c * c;
  let least = Infinity;
  for (const [sx, sy] of g.seeds) {
    const dx = x - sx, dy = y - sy, u = dx * g.way[0] + dy * g.way[1], v = g.way[0] * dy - g.way[1] * dx;
    least = Math.min(least, (-u * c + Math.sqrt(u * u * c * c + k * (u * u + (v * v) / (g.breadth * g.breadth)))) / k);
  }
  return least;
}

/** Of burn `g` on squares of `cellM` m on a map `w` squares across: for each square of `shares` (its share burnt of
 * its dry land), how far the burn's mean growth reaches when it has taken that share of the square, m: the share's
 * quantile of the reach over the square's points. */
function limits(g: Growth, shares: Map<number, number>, w: number, cellM: number): Map<number, number> {
  const out = new Map<number, number>(), step = cellM / SIDE_POINTS, at = new Float64Array(SIDE_POINTS * SIDE_POINTS);
  for (const [i, share] of shares) {
    const x0 = (i % w) * cellM, y0 = Math.floor(i / w) * cellM;
    for (let k = 0; k < at.length; k++) at[k] = reachAt(g, x0 + ((k % SIDE_POINTS) + 0.5) * step, y0 + (Math.floor(k / SIDE_POINTS) + 0.5) * step);
    at.sort();
    out.set(i, at[Math.min(Math.round(Math.min(Math.max(share, 0), 1) * at.length), at.length - 1)]);
  }
  return out;
}

/** Of each place burn `b` grew from, the box (m) of the ellipse its land is burnt within at the reach `t` (`reachAt`'s, its
 * edge ragged by no more than `BURN_EDGE_MOST` times `BURN_RAGGED`), grown by `margin` m. */
function ellipses(b: Burn, t: number, margin: number): Rect[] {
  const r = t + BURN_EDGE_MOST * BURN_RAGGED * Math.max(t, BURN_EDGE_LEAST_M), [wx, wy] = b.way;
  const hx = Math.hypot(r * wx, r * b.breadth * wy) + margin, hy = Math.hypot(r * wy, r * b.breadth * wx) + margin;
  return b.seeds.map(([x, y]): Rect => {
    const cx = x + wx * b.ahead * r, cy = y + wy * b.ahead * r;
    return [cx - hx, cy - hy, cx + hx, cy + hy];
  });
}

export class Burns {
  /** The burns kept, oldest first, no more than `BURNS`. */
  list: Burn[] = [];

  /** The box of squares the newest burn lies on, on a map `w` squares across (`add`'s `shares`; null: none kept). */
  newest(w: number): Squares | null {
    const b = this.list[this.list.length - 1];
    return b ? squaresBox([...b.squares.keys()], w) : null;
  }

  /** A burn that took at `seeds` (m, at least one) in the low wind (`east`, `north`, m/s) while the world stands at its
   * month `month`, which burnt the share `shares` of each square's dry land, of a map `w` squares across of `cellM` m,
   * killing the share `crown` of the soft tissue standing there with flames `length` m long: it plays from now. (The
   * core burns an edit's fire in the coming month, the core's `flame::now`: its squares' months since they burnt are none
   * till that month has run.) The ground within `hot` m of its places is itself hot (an impact's floor) and glows as
   * embers do whatever burns on it (fire_burn.wgsl `hot_at`). */
  add(seeds: [number, number][], wind: [number, number], shares: Map<number, number>, damage: { crown: number; length: number }, month: number, w: number, cellM: number, hot = 0): void {
    // (More places than it holds: as many taken evenly among them, so they spread as the lit places did.)
    const taken = seeds.length <= SEEDS ? seeds : Array.from({ length: SEEDS }, (_, k) => seeds[Math.floor((k * seeds.length) / SEEDS)]);
    const g = { ...shape(...wind), seeds: taken }, squares = limits(g, shares, w, cellM);
    const end = Math.max(0, ...squares.values()), now = scene.ms();
    const ms = Math.min(Math.max((end / FRONT_M_S) * 1000, FRONT_LEAST_MS), FRONT_MOST_MS);
    this.list.push({ ...g, ...damage, squares, end, month: month + 1, begun: now, drawn: 0, ms, over: false, hot, shown: 1 });
    this.list.splice(0, this.list.length - BURNS);
  }

  /** Whether a burn plays now. */
  playing(): boolean { return this.list.some(b => !b.over); }

  /** Whether a burn whose front plays lies on square `i`. */
  alightAt(i: number): boolean { return this.list.some(b => !b.over && b.squares.has(i)); }

  /** The world stepped at scene time `now` (ms): the burns whose front is done have burnt out; a burn whose front still plays
   * goes on, whatever the world's frames bring. */
  still(now: number): void { for (const b of this.list) if (this.finished(b, now)) b.over = true; }

  /** The burns are taken back (an undo): every one has burnt out. */
  endAll(): void { this.list.forEach(b => (b.over = true)); }

  /** Whether burn `b`'s front has played out at `now` (scene ms) and its flames burnt on for `FLAME_BAND_S` s after. */
  private finished(b: Burn, now: number): boolean { return now - b.begun > b.ms + FLAME_BAND_S * 1000; }

  /** How far burn `b`'s front has reached at scene time `ms`, m: its farthest reach by the share of its play that has run, past every
   * square's once it has burnt out. The one reach of a time: a plate is drawn of it at its version's time, the flames at the time now. */
  private reached(b: Burn, ms: number): number {
    return b.over || this.finished(b, ms) ? PASSED_M : b.end * Math.min(Math.max((ms - b.begun) / b.ms, 0), 1);
  }

  /** The boxes (m) of the ground burn `b`'s front has crossed by scene time `to` where it went on since `from`: about the
   * places it grew from as far as it has come, as far about that as its marks are read and drawn (change-reach.ts), and no
   * farther than about the squares it lies on. None where it stood still. */
  private swept(b: Burn, from: number, to: number, w: number, cellM: number): Rect[] {
    const t = Math.min(this.reached(b, to), b.end), own = squaresBox([...b.squares.keys()], w);
    if (!own || (!b.over && t <= this.reached(b, from))) return [];
    const [west, north, east, south] = own.map((v, i) => (v + (i < 2 ? -BLEND_SQUARES : BLEND_SQUARES)) * cellM);
    return ellipses(b, t, ASH_WARP_SHARE * cellM + PLANT_M)
      .map((r): Rect => [Math.max(r[0], west), Math.max(r[1], north), Math.min(r[2], east), Math.min(r[3], south)])
      .filter(r => r[0] < r[2] && r[1] < r[3]);
  }

  /** Whether the map is to be drawn anew at time `now` (scene ms) in the world's month `month` as a burn
   * plays (at most `FRONT_FPS` times a second) or what it left glowing cools (`HOT_STEP`); the burns that played out by
   * now (their flames burn on `FLAME_BAND_S` s after their front's last step), which then stop; and the box of squares (a map `w` squares
   * across, of `cellM` m) the front's play since the last step changed on, all of a burn's that played out (null: none). */
  step(now: number, month: number, w: number, cellM: number): { redraw: boolean; ended: boolean; swept: Rect[] } {
    let redraw = false, ended = false;
    const swept: Rect[] = [];
    for (const b of this.list) {
      const heat = this.heat(b, now, month);
      if (Math.abs(heat - b.shown) >= HOT_STEP || (heat === 0 && b.shown > 0)) { redraw = true; b.shown = heat; }
    }
    for (const b of this.list.filter(b => !b.over && now - b.drawn >= 1000 / FRONT_FPS)) {
      redraw = true;
      const from = Math.max(b.drawn, b.begun);
      b.drawn = now;
      if (this.finished(b, now)) { b.over = true; ended = true; }
      swept.push(...this.swept(b, from, now, w, cellM));
    }
    return { redraw, ended, swept };
  }

  /** The burns kept that still lie on some square of a map whose months since each square last burnt are `age`, in the
   * world's month `month` (`never`: the months that mean none): a square holds a burn while it has burnt no earlier
   * since (an undo takes the burn back), and no burn older than `never` months is kept; one whose ground is hot is kept
   * while it glows (`heat`), though nothing on it burnt. */
  keep(age: Float32Array, month: number, never: number): void {
    const now = scene.ms();
    this.list = this.list.filter(b => month - b.month < never && ((b.hot > 0 && this.heat(b, now, month) > 0) || [...b.squares.keys()].some(i => this.holds(b, i, age, month))));
  }

  /** The heat of what burn `b` left glowing at `now` (scene ms) in the world's month `month`, 0..1
   * (`HOT_COOL_H`): 1 while its front plays; then the world's hours since (the core burns in the month after, `add`),
   * and the page's play of the hours while the world stood still. */
  private heat(b: Burn, now: number, month: number): number {
    const hours = Math.max(month - (b.month - 1), 0) * MONTH_H + (Math.max(now - b.begun - b.ms, 0) / 1000) * HOT_PLAY_H_S;
    const heat = Math.exp(-hours / HOT_COOL_H);
    return heat >= HOT_GONE ? heat : 0;
  }

  /** The boxes (m from the map's corner: x0, y0, x1, y1) that hold what the burns that burn at `now` (scene ms) in the world's
   * month `month` may draw, each grown by `margin` m. A burn has two lives, and this is the one place that says which:
   * burning, while its front plays or what it left still glows (`heat`); then a scar, which is the ground's alone (the
   * plates draw it), no work of the live layer's. A box lies about what burns: of each place the burn grew from, the
   * ellipse its land is burnt within at the reach its front has come to (`reachAt`'s, its edge ragged by no more than
   * `BURN_EDGE_MOST` times `BURN_RAGGED`), and, but with `fronts`, the disc its hot ground is in (fire_burn.wgsl
   * `hot_at`). With `fronts`, only the burns whose front plays: flames and smoke stand there. */
  burning(now: number, month: number, fronts: boolean, margin: number): Rect[] {
    return this.list.filter(b => !b.over || (!fronts && this.heat(b, now, month) > 0)).flatMap(b => {
      const hot = fronts || b.hot <= 0 ? 0 : b.hot * HOT_EDGE_REACH + margin;
      const front = ellipses(b, Math.min(this.reached(b, now), b.end), margin);
      return hot ? [...front, ...b.seeds.map(([x, y]): Rect => [x - hot, y - hot, x + hot, y + hot])] : front;
    });
  }

  /** Of square `i`: into `limits` how far each burn kept that lies on it reaches when it has taken the square's share
   * (m, by the burn's place among them; 0: none lies on it); whether its last burn is one of them. */
  of(i: number, age: Float32Array, month: number, limits: number[]): boolean {
    limits.fill(0);
    let last = false;
    this.list.forEach((b, k) => {
      const limit = b.squares.get(i);
      if (limit === undefined || !this.holds(b, i, age, month)) return;
      // (A limit of none would read as no burn: the least is kept above it.)
      limits[k] = Math.max(limit, 1e-3);
      last ||= Math.abs(age[i] - this.since(b, month)) <= AGE_SLACK;
    });
    return last;
  }

  /** When (scene ms) the front of the newest burn kept that lies on square `i` reaches the point (`x`, `y`, m): the front
   * plays its farthest reach over `ms`, so it reaches a point at the share of that time its own reach is of the farthest (none:
   * no burn kept lies on the square). */
  arrival(i: number, x: number, y: number): number | null {
    const b = [...this.list].reverse().find(burn => burn.squares.has(i));
    return b ? b.begun + b.ms * Math.min(reachAt(b, x, y) / Math.max(b.end, 1e-6), 1) : null;
  }

  /** The burns as fire.wgsl reads them (`Fire.burns`) at time `now` (scene ms) in the world's month `month`:
   * of each, the way downwind, its head's lead and its breadth; how far its front has reached (m), the months since it
   * burnt, the share of the soft tissue it killed and its flames' length (m); the count of its places, its flare
   * (`FLARE_MS`), how deep its flaming band is (m, `FLAME_BAND_S`, `FLAME_BAND_LENGTHS`) and how far about its places
   * the ground is hot (m, `add`); its places (m); and the heat of what it left glowing, its embers and hot ground
   * (`heat`), and how far it had reached at scene time `groundMs`, the time the plates shown were drawn at. With `forMarks`, the burns as the plants' marks read them: the flare 0 and the heat 1 (the marks read
   * neither, and both change at each frame), so the text of them changes only when what the marks read does. */
  uniforms(now: number, month: number, groundMs: number, forMarks = false): number[] {
    const out = new Array<number>(BURNS * BURN_VEC4S * 4).fill(0);
    this.list.forEach((b, k) => {
      const seeds = Array.from({ length: SEEDS }, (_, s) => b.seeds[s] ?? [0, 0]).flat();
      const flare = b.over || forMarks ? 0 : Math.exp(-Math.max(now - b.begun, 0) / FLARE_MS), band = Math.min((FLAME_BAND_S * b.end * 1000) / b.ms, FLAME_BAND_LENGTHS * b.length);
      out.splice(k * BURN_VEC4S * 4, BURN_VEC4S * 4, ...b.way, b.ahead, b.breadth, this.reached(b, now), this.since(b, month), b.crown, b.length, b.seeds.length, flare, band, b.hot, ...seeds, forMarks ? 1 : this.heat(b, now, month), this.reached(b, groundMs), 0, 0);
    });
    return out;
  }

  /** The months since burn `b` burnt, in the world's month `month`. */
  private since(b: Burn, month: number): number { return Math.max(month - b.month, 0); }

  /** Whether square `i` still holds burn `b`: it has burnt no earlier since (its months since it last burnt are no more
   * than those since the burn). */
  private holds(b: Burn, i: number, age: Float32Array, month: number): boolean {
    return age[i] <= this.since(b, month) + AGE_SLACK;
  }
}

/** The box of the squares `squares` of a map `w` squares across (null: none). */
function squaresBox(squares: number[], w: number): Squares | null {
  let box: Squares | null = null;
  for (const i of squares) box = joinSquares(box, [i % w, Math.floor(i / w), (i % w) + 1, Math.floor(i / w) + 1]);
  return box;
}
