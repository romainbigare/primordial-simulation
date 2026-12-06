// The way a herd goes over its home range, on the CPU (web/shaders/lib/herd_way.wgsl, which the GPU draws its members by,
// line for line): its range, walking speed, day range and food from what the core sends of its slot (`wayNumbers`), and
// where its middle is at a moment of the world's time and of the page's real clock (`wayAt`, `hunterWay`), over the ground
// of its square (herd-ground.ts, the same bytes the GPU reads). The marks over the map (herd-places.ts) and the draw's list
// of herds in view (creatures.ts) read it.
import { DAY_S } from './between';
import { GRID, GROUND_NONE, SHORES, SquareGround } from './herd-ground';

/** The day range of a plant-eating mammal of 1 kg, m, and the power of its mass it grows as (Garland 1983: daily movement
 * distance about 0.46 km M^0.25 over 76 species, from memory), and how many times as far a kind that takes prey goes
 * (carnivores range three to four times as far a day as plant-eaters of their mass: Garland 1983; Carbone et al. 2005). */
const DAY_RANGE_M = 456, DAY_RANGE_EXP = 0.25, HUNTER_DAY_RANGE = 3.5;
/** A kind browses wholly where it feeds this many of its body lengths up or more, and grazes wholly where it feeds no
 * higher than the second (the library: cattle, sheep and wildebeest feed under an eighth of their length up; roe deer,
 * goats and giraffes from four tenths of it; animal-form.ts `LIBRARY`). */
const BROWSE_FROM = [0.15, 0.45];
/** The numbers of lib/herd_way.wgsl and lib/herd_ground.wgsl the CPU repeats, by the shaders' names (a test reads them
 * against the shaders). */
export const WAY_MIRRORS = {
  WAY_SHIFT: 0.4, WAY_SPAN: 0.6, SHIFT_YEARS: [1.0, 4.3], SHIFT_SEASON: 0.6, BOUT_S: 3600, CYCLE_S: 7200, CYCLES_A_DAY: 12,
  TRAVEL_SHARE: 0.4, WAY_FREQ: [1.0, 1.618034, 2.618034], WAY_AMP: [0.5, 0.3, 0.2], WAY_RATE: 0.8716, STOP_TRIES: 4,
  STOP_REACH: 0.5, DETOUR: [0.6, 1.2, 2.4], WATER_RANGES: 1.5, BOUT_STRIDE: 92821,
  SCORE_LUSH: 1.0, SCORE_STEEP: [1.5, 0.6, 2.5], SCORE_DRIFT: 0.3, SCORE_WET: 10.0, SCORE_WET_WAY: 3.0, PATH_CHECKS: 6,
};
const M = WAY_MIRRORS, TAU = 2 * Math.PI;

/** What a herd's way is made of: the radius of its home range, m (10^`ROAM`, no more than half its square's side), the
 * walking speed of an adult, m/s, the day range of a mammal of its mass, m, and what it feeds on: a plant-eater's share of
 * browse (0..1), or, below 0, a hunter's prey (the table's row of the slot it follows, plus 1, negated; herds.ts). */
export interface WayNumbers { range: number; speed: number; dayM: number; feed: number }

/** The numbers of the ways of a slot whose adults weigh `kg` and are `length` m long, of `ROAM` gene `roam`, `REACH` gene
 * `reach` (log10 of the height it feeds at, m) and walking speed `speed` m/s, that takes prey where `hunter` (its prey's row
 * `prey`, -1: none), on a map of `cellM` m squares. */
export function wayNumbers(kg: number, length: number, roam: number, reach: number, speed: number, hunter: boolean, prey: number, cellM: number): WayNumbers {
  const dayM = DAY_RANGE_M * Math.pow(Math.max(kg, 0), DAY_RANGE_EXP) * (hunter ? HUNTER_DAY_RANGE : 1);
  const up = (10 ** reach / Math.max(length, 1e-6) - BROWSE_FROM[0]) / (BROWSE_FROM[1] - BROWSE_FROM[0]), t = Math.min(Math.max(up, 0), 1);
  return { range: Math.min(10 ** roam, cellM / 2), speed, dayM, feed: hunter && prey >= 0 ? -(prey + 1) : t * t * (3 - 2 * t) };
}

/** lib/draw.wgsl `lowbias`: a random word of grid cell (x, y) and stream k. */
export function lowbias(x: number, y: number, k: number): number {
  let h = (Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77) ^ Math.imul(k, 0xc2b2ae3d)) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d) >>> 0; h ^= h >>> 15; h = Math.imul(h, 0x846ca68b) >>> 0; h ^= h >>> 16;
  return h >>> 0;
}
/** lib/draw.wgsl `unit`: a random number 0..1 of grid cell (x, y) and stream k. */
export const unit = (x: number, y: number, k: number): number => lowbias(x, y, k) / 4294967296;

type V = [number, number];
const fract = (v: number) => v - Math.floor(v);
const dist = (a: V, b: V) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mixV = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const clampV = (p: V, side: number): V => [Math.min(Math.max(p[0], 0), side), Math.min(Math.max(p[1], 0), side)];

/** The page's real clock at `ms` (performance's ms) as the GPU is told it: its day, counted whole, and the seconds into it. */
export function clockOf(ms: number): [number, number] {
  const day = Math.floor(ms / 1000 / DAY_S);
  return [day, ms / 1000 - day * DAY_S];
}

/** What a herd's way is made of (lib/herd_way.wgsl `Roam`): its draws, its home, m from its square's corner, the ground of
 * its square (none: flat dry ground), the square's side, m, and its numbers. */
export interface Roam { seed: V; home: V; ground: SquareGround | null; side: number; n: WayNumbers }
/** Where a herd's way has it at a moment: m from its square's corner, and whether it walks, grazes or rests. */
export interface WayPoint { at: V; travel: boolean; graze: boolean; rest: boolean }
interface Bout { n: number; r: number }

const u = (s: V, k: number) => unit(s[0], s[1], k);
const boutSeed = (s: V, n: number): V => [s[0] ^ Math.imul(n, M.BOUT_STRIDE), s[1]];
const browseOf = (r: Roam) => Math.max(r.n.feed, 0);

function boutAt(seed: V, day: number, seconds: number): Bout {
  const t = seconds + M.CYCLE_S * u(seed, 96), k = Math.floor(t / M.CYCLE_S);
  return { n: day * M.CYCLES_A_DAY + k, r: t - k * M.CYCLE_S };
}

function foldIn(x: number, side: number): number {
  const m = x - 2 * side * Math.floor(x / (2 * side));
  return m <= side ? m : 2 * side - m;
}

function meanderAt(r: Roam, years: number, n: number, q: number): V {
  const du = r.n.dayM / M.CYCLES_A_DAY / Math.max(M.WAY_SPAN * r.n.range * M.WAY_RATE, 1e-6), w = (n + q) * du, mid = wayMiddle(r, years);
  return [0, 1].map(axis => {
    const meander = [0, 1, 2].reduce((sum, i) => sum + M.WAY_AMP[i] * Math.sin(M.WAY_FREQ[i] * w + TAU * u(r.seed, 81 + 2 * i + axis)), 0);
    return foldIn(r.home[axis] + mid[axis] + M.WAY_SPAN * r.n.range * meander, r.side);
  }) as V;
}

function wayMiddle(r: Roam, years: number): V {
  const periods = [M.SHIFT_YEARS[0] * (0.9 + 0.2 * u(r.seed, 90)), M.SHIFT_YEARS[1] * (0.9 + 0.2 * u(r.seed, 91))];
  return [0, 1].map(axis => {
    const season = Math.sin(TAU * (fract(years / periods[0]) + u(r.seed, 92 + axis))), slow = Math.sin(TAU * (fract(years / periods[1]) + u(r.seed, 94 + axis)));
    return M.WAY_SHIFT * r.n.range * (M.SHIFT_SEASON * season + (1 - M.SHIFT_SEASON) * slow);
  }) as V;
}

/** lib/herd_ground.wgsl `ground_cell`, `ground_wet`, `ground_score`, `path_wet`. */
function groundCell(r: Roam, p: V): number {
  if (!r.ground) return GROUND_NONE;
  const [i, j] = p.map(v => Math.min(Math.max(Math.floor((v / r.side) * GRID), 0), GRID - 1));
  return r.ground.cells[j * GRID + i];
}
const groundWet = (b: number) => (b & 1) === 1;
const groundScore = (b: number, steep: number) => M.SCORE_LUSH * ((b >> 4) & 15) / 15 - steep * ((b >> 1) & 7) / 7 - (groundWet(b) ? M.SCORE_WET : 0);
function pathWet(r: Roam, a: V, b: V): number {
  let wet = 0;
  for (let i = 1; i <= M.PATH_CHECKS; i++) if (groundWet(groundCell(r, mixV(a, b, i / (M.PATH_CHECKS + 1))))) wet++;
  return wet;
}

function stopNear(r: Roam, n: number, rest: boolean, anchor: V, start: V): V {
  const reach = M.STOP_REACH * r.n.dayM / M.CYCLES_A_DAY, steep = rest ? M.SCORE_STEEP[2] : M.SCORE_STEEP[0] + (M.SCORE_STEEP[1] - M.SCORE_STEEP[0]) * browseOf(r);
  const s = boutSeed(r.seed, n), k = rest ? 120 : 110;
  let best = anchor, top = -1e9;
  for (let i = 0; i < M.STOP_TRIES; i++) {
    const d = i === 0 ? 0 : reach * Math.sqrt(u(s, k + 2 * i)), a = TAU * u(s, k + 2 * i + 1);
    const c = clampV([anchor[0] + d * Math.cos(a), anchor[1] + d * Math.sin(a)], r.side);
    let score = groundScore(groundCell(r, c), steep) - M.SCORE_DRIFT * d / Math.max(reach, 1e-6);
    if (!rest && pathWet(r, start, c) > 0) score -= M.SCORE_WET_WAY;
    if (score > top) { top = score; best = c; }
  }
  for (let i = 1; i <= M.PATH_CHECKS && groundWet(groundCell(r, best)); i++) best = mixV(best, r.home, i / M.PATH_CHECKS);
  return best;
}

/** lib/herd_way.wgsl `water_of`: the shore herd `r` drinks at in bout `n` ([x, y, to the liquid x, y]), or none. */
function waterOf(r: Roam, years: number, n: number): number[] | null {
  const day = Math.floor(n / M.CYCLES_A_DAY);
  if (n - day * M.CYCLES_A_DAY !== Math.floor(u(boutSeed(r.seed, day), 97) * M.CYCLES_A_DAY) || !r.ground) return null;
  const mid = wayMiddle(r, years), middle: V = [r.home[0] + mid[0], r.home[1] + mid[1]];
  let best: number[] | null = null, near = M.WATER_RANGES * r.n.range;
  for (let i = 0; i < SHORES; i++) {
    const s = Array.from(r.ground.shores.subarray(4 * i, 4 * i + 4)), d = dist([s[0], s[1]], middle);
    if (s[2] * s[2] + s[3] * s[3] > 0 && d < near) { near = d; best = s; }
  }
  return best;
}

interface Anchors { restBefore: V; stop: V; rest: V }
const meanderAnchors = (r: Roam, years: number, n: number): Anchors => ({ restBefore: meanderAt(r, years, n - 1, 1), stop: meanderAt(r, years, n, M.TRAVEL_SHARE), rest: meanderAt(r, years, n, 1) });

function restOf(r: Roam, years: number, n: number, anchor: V): V {
  const w = waterOf(r, years, n);
  return w ? [w[0], w[1]] : stopNear(r, n, true, anchor, anchor);
}

function detour(r: Roam, a: V, b: V): V {
  let best = mixV(a, b, 0.5), least = pathWet(r, a, b);
  const aside: V = [(b[1] - a[1]) * 0.5, (a[0] - b[0]) * 0.5];
  for (let i = 0; i < 6 && least > 0; i++) {
    const f = M.DETOUR[Math.floor(i / 2)] * (i % 2 === 1 ? -1 : 1), w = clampV([(a[0] + b[0]) / 2 + aside[0] * f, (a[1] + b[1]) / 2 + aside[1] * f], r.side);
    const wet = pathWet(r, a, w) + pathWet(r, w, b) + (groundWet(groundCell(r, w)) ? M.PATH_CHECKS : 0);
    if (wet < least) { least = wet; best = w; }
  }
  return best;
}

/** lib/herd_way.wgsl `along_legs`: the point `d` m along the way from `a` through `m` to `b`. */
function alongLegs(a: V, m: V, b: V, d: number): V {
  const first = dist(a, m);
  if (d < first) return mixV(a, m, d / first);
  const rest = dist(m, b);
  return rest > 0 ? mixV(m, b, (d - first) / rest) : b;
}

/** lib/herd_way.wgsl `way_in`: where herd `r` is at moment `b` of its clock, about the anchors `a`. */
function wayIn(r: Roam, years: number, b: Bout, a: Anchors): WayPoint {
  const start = restOf(r, years, b.n - 1, a.restBefore), water = waterOf(r, years, b.n);
  const stop: V = water ? [water[0], water[1]] : stopNear(r, b.n, false, a.stop, start);
  const rest: V = water ? [water[0], water[1]] : stopNear(r, b.n, true, a.rest, a.rest);
  const cell = r.side / GRID, mid = detour(r, start, water ? [stop[0] - water[2] * cell, stop[1] - water[3] * cell] : stop);
  const walkM = dist(start, mid) + dist(mid, stop), walkS = Math.min(walkM / Math.max(r.n.speed, 1e-3), 0.5 * M.BOUT_S);
  if (b.r < walkS) return { at: alongLegs(start, mid, stop, walkM * b.r / walkS), travel: true, graze: false, rest: false };
  const turn = detour(r, stop, rest), creepM = dist(stop, turn) + dist(turn, rest);
  const at = alongLegs(stop, turn, rest, creepM * Math.min((b.r - walkS) / (M.BOUT_S - walkS), 1));
  return { at, travel: false, graze: b.r < M.BOUT_S, rest: b.r >= M.BOUT_S };
}

/** Where herd `r`'s middle is at `seconds` into day `day` of the page's real clock and the world's time `years` (lib/
 * herd_way.wgsl `way_at`). */
export function wayAt(r: Roam, years: number, day: number, seconds: number): WayPoint {
  const b = boutAt(r.seed, day, seconds);
  return wayIn(r, years, b, meanderAnchors(r, years, b.n));
}

/** lib/herd_way.wgsl `prey_near`. */
function preyNear(r: Roam, prey: Roam, years: number, day: number, n: number): V {
  const reach = M.STOP_REACH * r.n.dayM / M.CYCLES_A_DAY, start = (n - day * M.CYCLES_A_DAY) * M.CYCLE_S - M.CYCLE_S * u(r.seed, 96);
  const a = TAU * u(boutSeed(r.seed, n), 99), at = wayAt(prey, years, day, start).at;
  return clampV([at[0] + reach * Math.cos(a), at[1] + reach * Math.sin(a)], r.side);
}

/** Where hunter `r` is (lib/herd_way.wgsl `hunter_way`), following the prey herd `preyOf` gives for each day (none: its
 * own way that day). */
export function hunterWay(r: Roam, preyOf: (day: number) => Roam | null, years: number, day: number, seconds: number): WayPoint {
  const b = boutAt(r.seed, day, seconds), a = meanderAnchors(r, years, b.n);
  const before = preyOf(Math.floor((b.n - 1) / M.CYCLES_A_DAY)), now = preyOf(Math.floor(b.n / M.CYCLES_A_DAY));
  if (before) a.restBefore = preyNear(r, before, years, day, b.n - 1);
  if (now) { a.stop = preyNear(r, now, years, day, b.n); a.rest = a.stop; }
  return wayIn(r, years, b, a);
}

/** The rank of the prey herd a hunter of draws `seed` follows on day `day`, of `herds` (herd_flock.wgsl `prey_roam`). */
export const preyRank = (seed: V, day: number, herds: number): number => Math.min(Math.floor(u(boutSeed(seed, day), 98) * herds), herds - 1);
