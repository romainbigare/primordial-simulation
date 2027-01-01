// The Earth view's atmosphere follows the world's squares. These are visual tendencies, not simulated clouds.
import { decode, type World } from './data';
import { unhalf } from './canopy';

/** Scales for a sheltered hollow, a high cloud source and a lake's depth, in metres. */
const HOLLOW_M = 250, LAKE_M = 2;
/** Ridge height above sea level and upwind rise across one square, metres. */
const AIR_HIGH_M = 1450, AIR_RISE_M = 420;
/** The baseline share of a wet lake that can hold a veil, and the influence of damp ground and relief. */
const LAKE_FOG = 0.85, NEAR_WATER_FOG = 0.15, DAMP_FOG = 0.04, HOLLOW_FOG = 0.65;
/** A lake influences land no more than this far above its surface, m. */
const WATER_REACH_M = 300;
/** Visual scales: vapor column mol/m², rain mol/(m² s), river mol/s, wind m/s and temperature K. */
const VAPOR_COLUMN = 500, RAIN_RATE = 0.004, RIVER_FLOW = 9000, WIND_CLEAR = 12, COOL_K = 285;
/** Relative height of one neighbouring square that gives strong shelter, m. */
const SHELTER_M = 120;
/** The weather cycle and its fully clear interval, seconds of presentation time. */
const AIR_CYCLE_SECONDS = 180, AIR_CLEAR_FROM = 170, AIR_CLEAR_TO = 5;
const airCycle = (ms: number): number => ((ms / 1000) % AIR_CYCLE_SECONDS + AIR_CYCLE_SECONDS) % AIR_CYCLE_SECONDS;
/** Phase sent to the shader; -1 says every local bank has cleared. */
export function airPhase(ms: number): number {
  const phase = airCycle(ms);
  return phase < AIR_CLEAR_TO || phase >= AIR_CLEAR_FROM ? -1 : phase;
}
/** Seconds until a new weather bank may start, while the shared phase is clear. */
export function airUntilWeather(ms: number): number {
  const phase = airCycle(ms);
  return phase < AIR_CLEAR_TO ? AIR_CLEAR_TO - phase : AIR_CYCLE_SECONDS - phase + AIR_CLEAR_TO;
}
const airClamp = (v: number): number => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
/** Climate and whether a square has plants that can show a light response. */
export interface AirField { climate: Float32Array; fall?: Float32Array; plantCover: Uint8Array; dry?: Float32Array; litter?: Float32Array; snow?: Uint8Array }

/** Rising damp air condenses on the windward side of a ridge or where sea meets land.
 * Use the fraction of sea on both sides of the shoreline, so a straight coast and
 * islands both seed banks. Rain alone must not turn a wet ocean into one cloud. */
function cloudSource(seaShare: number, high: number, rise: number, moisture: number, rain: number): number {
  const coast = 4 * seaShare * (1 - seaShare);
  const ridge = 0.66 * high + 0.38 * airClamp(rise / AIR_RISE_M);
  const lift = Math.max(0.76 * coast, ridge);
  return airClamp(lift * (0.54 + 0.46 * moisture) + 0.20 * rain);
}

/** Build one field from the real square heights, inland water, wetness and wind. Missing heights give no atmosphere. */
export function airField(w: World, sea: Uint8Array, seaLevel: number, wind: Uint16Array | null, melt: number): AirField {
  const fall = new Float32Array(4 * w.meta.w * w.meta.h);
  const { w: width, h: height, globe } = w.meta, n = width * height, out = new Float32Array(4 * n), plantCover = new Uint8Array(n), dry = new Float32Array(n), litter = new Float32Array(n), snow = new Uint8Array(n);
  if (!w.index.has('z')) return { climate: out, fall, plantCover, dry, litter, snow };
  const get = (name: string): Float32Array => w.index.has(name) ? decode(w, 0, name) : new Float32Array(n);
  const z = get('z'), depth = get('depth'), wet = w.index.has('filled') ? get('filled') : get('wet_share');
  const plants = get('plants'), frozen = get('ice'), groundT = get('t_ground'), burned = get('flame'), remains = get('litter'), temperature = get('t_air'), rain = get('rain'), vapor = get('vapor'), river = get('flux');
  const hasGust = w.index.has('gust_east') && w.index.has('gust_south');
  const gustEast = get('gust_east'), gustSouth = get('gust_south');
  const at = (x: number, y: number): number => Math.max(0, Math.min(height - 1, y)) * width + (globe ? ((x % width) + width) % width : Math.max(0, Math.min(width - 1, x)));
  let level = seaLevel;
  if (!Number.isFinite(level) || level <= -999) { level = Infinity; for (const height of z) if (Number.isFinite(height)) level = Math.min(level, height); }
  if (!Number.isFinite(level)) return { climate: out, fall, plantCover, dry, litter, snow };
  const ground = (j: number): number => sea[j] || !Number.isFinite(z[j]) ? level : Math.max(level, z[j]);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, elevation = Number.isFinite(z[i]) ? z[i] : level;
    let sum = 0, nearWater = 0, highest = elevation, nearRiver = 0, seaCount = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const j = at(x + dx, y + dy); sum += Number.isFinite(z[j]) ? z[j] : elevation;
      highest = Math.max(highest, Number.isFinite(z[j]) ? z[j] : elevation);
      nearRiver = Math.max(nearRiver, airClamp(river[j] / RIVER_FLOW));
      if (sea[j]) seaCount++;
      else {
        const rise = Math.max(elevation - (z[j] + depth[j]), 0);
        nearWater = Math.max(nearWater, airClamp(depth[j] / LAKE_M) * (1 - airClamp(rise / WATER_REACH_M)));
      }
    }
    const lake = sea[i] ? 0 : airClamp(depth[i] / LAKE_M);
    const hollow = airClamp((sum / 9 - elevation) / HOLLOW_M), damp = airClamp(wet[i]);
    const high = airClamp((elevation - level) / AIR_HIGH_M);
    const u = hasGust ? gustEast[i] : wind ? unhalf(wind[2 * i]) : 0, v = hasGust ? gustSouth[i] : wind ? unhalf(wind[2 * i + 1]) : 0;
    const speed = Math.hypot(Number.isFinite(u) ? u : 0, Number.isFinite(v) ? v : 0);
    const shelter = airClamp((highest - elevation) / SHELTER_M);
    const moisture = w.index.has('vapor') ? airClamp(vapor[i] / VAPOR_COLUMN) : damp;
    const cold = w.index.has('t_air') && Number.isFinite(temperature[i]) ? airClamp((COOL_K - temperature[i]) / 25) : 0.5;
    const raininess = Math.sqrt(airClamp(rain[i] / RAIN_RATE));
    // At the surface a cold mountain and a warm valley can sit under the same air block.
    const surface = w.index.has('t_ground') ? groundT[i] : temperature[i];
    if (raininess > 0 && surface > 0 && Number.isFinite(surface)) {
      precipitation(fall, 4 * i, raininess, surface, melt, moisture, speed);
    }
    const calm = 1 - 0.65 * airClamp(speed / WIND_CLEAR);
    out[4 * i] = Number.isFinite(u) ? u : 0;
    out[4 * i + 1] = Number.isFinite(v) ? v : 0;
    plantCover[i] = !sea[i] && plants[i] > 0 ? 1 : 0;
    // Obscuring ground fog thins over active fire. Litter coverage follows tape::layers.
    const clear = airClamp(burned[i] / 0.12);
    litter[i] = sea[i] || !Number.isFinite(remains[i]) ? 0 : -Math.expm1(-Math.max(0, remains[i]) / 0.3);
    snow[i] = !sea[i] && frozen[i] > 0.001 && (!w.index.has('t_ground') || groundT[i] < 274) ? 1 : 0;
    dry[i] = !sea[i] && depth[i] <= 0 && (w.index.has('filled') || w.index.has('wet_share')) ? 1 - airClamp(wet[i]) : 0;
    const waterside = Math.max(LAKE_FOG * lake, NEAR_WATER_FOG * nearWater, 0.20 * nearRiver);
    const valley = DAMP_FOG * damp * hollow + HOLLOW_FOG * hollow * (0.15 + 0.85 * damp);
    // These are presentation suitability proxies, not relative humidity, observed cloud or a storm diagnosis.
    out[4 * i + 2] = sea[i] ? 0 : (1 - clear) * airClamp((waterside + valley) * (0.75 + 0.25 * moisture) * (0.85 + 0.15 * cold) * (0.65 + 0.35 * shelter) * calm);
    // Central slope along the wind. Use sea level at the coast, never the sea floor.
    const east = sea[i] ? 0 : ground(at(x + 1, y)) - ground(at(x - 1, y));
    const south = sea[i] ? 0 : ground(at(x, y + 1)) - ground(at(x, y - 1));
    const rise = (east * out[4 * i] + south * out[4 * i + 1]) / (2 * Math.max(2, speed));
    out[4 * i + 3] = cloudSource(seaCount / 9, sea[i] ? 0 : high, rise, moisture, raininess);
  }
  return { climate: out, fall, plantCover, dry, litter, snow };
}

/** Half width of the mixed precipitation band in K. Warm, wet updrafts favour thunder.
 * Wind across frozen ground carries flakes in sheets, from a breeze to a fresh wind (m/s). */
const MIXED_K = 2, THUNDER_FROM_K = 290, THUNDER_FULL_K = 298, BLOW_FROM_M_S = 2, BLOW_FULL_M_S = 8;
function precipitation(out: Float32Array, k: number, amount: number, t: number, melt: number, moisture: number, speed: number): void {
  const frozen = melt > 0 ? airClamp(0.5 + (melt - t) / (2 * MIXED_K)) : 0;
  const rain = amount * (1 - frozen), flakes = amount * frozen;
  out[k] = rain;
  out[k + 1] = flakes;
  out[k + 2] = flakes * airClamp((speed - BLOW_FROM_M_S) / (BLOW_FULL_M_S - BLOW_FROM_M_S));
  out[k + 3] = rain * moisture * airClamp((t - THUNDER_FROM_K) / (THUNDER_FULL_K - THUNDER_FROM_K));
}

/** Start each new blend at the value visible when the month turns. */
function airStart(start: Float32Array<ArrayBuffer>, end: Float32Array, next: Float32Array, u: number): Float32Array<ArrayBuffer> {
  if (end.length !== next.length) return next.slice();
  for (let i = 0; i < next.length; i++) start[i] += u * (end[i] - start[i]);
  return start;
}

/** The two fields shown over a month. */
export class Atmosphere {
  start = new Float32Array(0);
  end = new Float32Array(0);
  fallStart = new Float32Array(0);
  fallEnd = new Float32Array(0);
  dryStart = new Float32Array(0);
  dryEnd = new Float32Array(0);
  litterStart = new Float32Array(0);
  litterEnd = new Float32Array(0);
  private snow = new Uint8Array(0);
  private wasSnow = new Uint8Array(0);
  private plants = new Uint8Array(0);
  private wasPlants = new Uint8Array(0);

  /** Turn at the currently shown field, so a new month never moves the sky abruptly. */
  turn(next: AirField, u: number): void {
    this.start = airStart(this.start, this.end, next.climate, u);
    const fall = next.fall ?? new Float32Array(next.climate.length);
    this.fallStart = airStart(this.fallStart, this.fallEnd, fall, u);
    this.fallEnd = fall.slice();
    this.end = next.climate.slice();
    const dry = next.dry ?? new Float32Array(next.plantCover.length);
    this.dryStart = airStart(this.dryStart, this.dryEnd, dry, u);
    this.dryEnd = dry.slice();
    const litter = next.litter ?? new Float32Array(next.plantCover.length);
    this.litterStart = airStart(this.litterStart, this.litterEnd, litter, u);
    this.litterEnd = litter.slice();
    const snow = next.snow ?? new Uint8Array(next.plantCover.length);
    this.wasSnow = this.snow.length === snow.length ? this.snow : snow.slice();
    this.snow = snow.slice();
    this.wasPlants = this.plants.length === next.plantCover.length ? this.plants : next.plantCover.slice();
    this.plants = next.plantCover.slice();
  }

  /** Whether the view in square coordinates includes a square that can show mist or cloud. */
  visible(x: number, y: number, w: number, h: number, cols: number, rows: number, globe: boolean, u: number, plants: boolean, sand = false, spindrift = false): boolean {
    if (!this.end.length || cols <= 0 || rows <= 0 || w <= 0 || h <= 0) return false;
    const north = Math.max(0, Math.floor(y) - 1), south = Math.min(rows - 1, Math.ceil(y + h));
    const west = Math.floor(x) - 1, east = Math.ceil(x + w);
    for (let yy = north; yy <= south; yy++) for (let xx = west; xx <= Math.min(east, west + cols + 1); xx++) {
      if (!globe && (xx < 0 || xx >= cols)) continue;
      const i = 4 * (yy * cols + ((xx % cols) + cols) % cols);
      const square = i / 4, endWind = Math.hypot(this.end[i], this.end[i + 1]), startWind = Math.hypot(this.start[i], this.start[i + 1]);
      const visibleAt = (speed: number, dry: number, leaf: number, snow: number): boolean =>
        (plants && leaf > 0 && speed > 0.2) || (sand && dry > 0.5 && speed > 3) || (spindrift && snow > 0 && speed > 4);
      if (visibleAt(endWind, this.dryEnd[square], this.plants[square], this.snow[square]) || Math.max(this.end[i + 2], this.end[i + 3]) > 0 ||
          (u < 1 && (visibleAt(startWind, this.dryStart[square], this.wasPlants[square], this.wasSnow[square]) || Math.max(this.start[i + 2], this.start[i + 3]) > 0))) return true;
    }
    return false;
  }
}
