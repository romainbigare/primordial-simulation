// The way a herd goes over its home range, on the CPU (web/shaders/lib/herd_way.wgsl `way_at`, which the GPU draws its
// members by): its range, walking speed and day range from what the core sends of its slot (`wayNumbers`), and where its
// middle is at a moment of the world's time and of the page's real clock (`wayAt`). The marks over the map (herd-places.ts)
// and the draw's list of herds in view (creatures.ts) read it.
import { DAY_S } from './between';

/** The day range of a plant-eating mammal of 1 kg, m, and the power of its mass it grows as (Garland 1983: daily movement
 * distance about 0.46 km M^0.25 over 76 species, from memory), and how many times as far a kind that takes prey goes
 * (carnivores range three to four times as far a day as plant-eaters of their mass: Garland 1983; Carbone et al. 2005). */
const DAY_RANGE_M = 456, DAY_RANGE_EXP = 0.25, HUNTER_DAY_RANGE = 3.5;
/** Mirrors of lib/herd_way.wgsl. */
const WAY_SHIFT = 0.4, WAY_SPAN = 0.6, SHIFT_YEARS = [1.0, 4.3], SHIFT_SEASON = 0.6;
const BOUT_S = 3600, CYCLE_S = 7200, CYCLES_A_DAY = 12, TRAVEL_SHARE = 0.4;
const WAY_FREQ = [1.0, 1.618034, 2.618034], WAY_AMP = [0.5, 0.3, 0.2], WAY_RATE = 0.8716;
const TAU = 2 * Math.PI;

/** What a herd's way is made of: the radius of its home range, m (10^`ROAM`, no more than half its square's side), the walking
 * speed of an adult, m/s, and the day range of a mammal of its mass, m. */
export interface WayNumbers { range: number; speed: number; dayM: number }

/** The numbers of the ways of a slot whose adults weigh `kg`, of `ROAM` gene `roam` and walking speed `speed` m/s, that takes
 * prey where `hunter`, on a map of `cellM` m squares. */
export function wayNumbers(kg: number, roam: number, speed: number, hunter: boolean, cellM: number): WayNumbers {
  const dayM = DAY_RANGE_M * Math.pow(Math.max(kg, 0), DAY_RANGE_EXP) * (hunter ? HUNTER_DAY_RANGE : 1);
  return { range: Math.min(10 ** roam, cellM / 2), speed, dayM };
}

/** lib/draw.wgsl `lowbias`: a random word of grid cell (x, y) and stream k. */
export function lowbias(x: number, y: number, k: number): number {
  let h = (Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77) ^ Math.imul(k, 0xc2b2ae3d)) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d) >>> 0; h ^= h >>> 15; h = Math.imul(h, 0x846ca68b) >>> 0; h ^= h >>> 16;
  return h >>> 0;
}
/** lib/draw.wgsl `unit`: a random number 0..1 of grid cell (x, y) and stream k. */
export const unit = (x: number, y: number, k: number): number => lowbias(x, y, k) / 4294967296;

const fract = (v: number) => v - Math.floor(v);

/** The page's real clock at `ms` (performance's ms) as the GPU is told it: its day, counted whole, and the seconds into it. */
export function clockOf(ms: number): [number, number] {
  const day = Math.floor(ms / 1000 / DAY_S);
  return [day, ms / 1000 - day * DAY_S];
}

/** `x` kept within 0..`side` by turning back at each edge (lib/herd_way.wgsl `fold_in`). */
function foldIn(x: number, side: number): number {
  const m = x - 2 * side * Math.floor(x / (2 * side));
  return m <= side ? m : 2 * side - m;
}

/** Where the middle of herd `seed` ([a, b], its draws) whose home is `home` m from its square's corner stands, m from the
 * corner, in a square `side` m wide, its way made of `n`, at the world's time `years` and on the real clock's day `day` and
 * `seconds` into it, and whether it walks to new ground then (lib/herd_way.wgsl `way_at`). */
export function wayAt(seed: [number, number], home: [number, number], side: number, n: WayNumbers, years: number, day: number, seconds: number): { at: [number, number]; travel: boolean } {
  const [a, b] = seed, u1 = (k: number) => unit(a, b, k), span = WAY_SPAN * n.range;
  const boutM = n.dayM / CYCLES_A_DAY, du = boutM / Math.max(span * WAY_RATE, 1e-6);
  const walkS = Math.min(TRAVEL_SHARE * boutM / Math.max(n.speed, 1e-6), 0.5 * BOUT_S);
  const t = seconds + CYCLE_S * u1(96), k = Math.floor(t / CYCLE_S), r = t - k * CYCLE_S;
  const q = r < walkS ? TRAVEL_SHARE * r / walkS : r < BOUT_S ? TRAVEL_SHARE + (1 - TRAVEL_SHARE) * (r - walkS) / (BOUT_S - walkS) : 1;
  const u = (day * CYCLES_A_DAY + k + q) * du;
  const periods = [SHIFT_YEARS[0] * (0.9 + 0.2 * u1(90)), SHIFT_YEARS[1] * (0.9 + 0.2 * u1(91))];
  const at = [0, 1].map(axis => {
    const meander = [0, 1, 2].reduce((sum, i) => sum + WAY_AMP[i] * Math.sin(WAY_FREQ[i] * u + TAU * u1(81 + 2 * i + axis)), 0);
    const season = Math.sin(TAU * (fract(years / periods[0]) + u1(92 + axis))), slow = Math.sin(TAU * (fract(years / periods[1]) + u1(94 + axis)));
    return foldIn(home[axis] + WAY_SHIFT * n.range * (SHIFT_SEASON * season + (1 - SHIFT_SEASON) * slow) + span * meander, side);
  }) as [number, number];
  return { at, travel: r < walkS };
}
