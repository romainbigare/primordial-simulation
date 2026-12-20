// The Earth view's atmosphere follows the world's squares. These are visual tendencies, not simulated clouds.
import { decode, type World } from './data';
import { unhalf } from './canopy';

/** Scales for a sheltered hollow, a high cloud source and a lake's depth, in metres. */
const HOLLOW_M = 250, AIR_HIGH_M = 1000, LAKE_M = 2;
/** The baseline share of a wet lake that can hold a veil, and the influence of damp ground and relief. */
const LAKE_FOG = 0.85, NEAR_WATER_FOG = 0.15, DAMP_FOG = 0.04, HOLLOW_FOG = 0.65, HIGH_CLOUD = 0.45, WET_CLOUD = 0.35;
/** A lake influences land no more than this far above its surface, m. */
const WATER_REACH_M = 300;
/** The weather cycle and its fully clear interval, seconds of presentation time. */
const AIR_CYCLE_SECONDS = 180, AIR_CLEAR_FROM = 155, AIR_CLEAR_TO = 20;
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
export interface AirField { climate: Float32Array; plantCover: Uint8Array; dry?: Float32Array }

/** Build one field from the real square heights, inland water, wetness and wind. Missing heights give no atmosphere. */
export function airField(w: World, sea: Uint8Array, seaLevel: number, wind: Uint16Array | null): AirField {
  const { w: width, h: height, globe } = w.meta, n = width * height, out = new Float32Array(4 * n), plantCover = new Uint8Array(n), dry = new Float32Array(n);
  if (!w.index.has('z')) return { climate: out, plantCover, dry };
  const get = (name: string): Float32Array => w.index.has(name) ? decode(w, 0, name) : new Float32Array(n);
  const z = get('z'), depth = get('depth'), wet = w.index.has('filled') ? get('filled') : get('wet_share');
  const plants = get('plants');
  const at = (x: number, y: number): number => Math.max(0, Math.min(height - 1, y)) * width + (globe ? ((x % width) + width) % width : Math.max(0, Math.min(width - 1, x)));
  let level = seaLevel;
  if (!Number.isFinite(level) || level <= -999) { level = Infinity; for (const height of z) if (Number.isFinite(height)) level = Math.min(level, height); }
  if (!Number.isFinite(level)) return { climate: out, plantCover, dry };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, elevation = Number.isFinite(z[i]) ? z[i] : level;
    let sum = 0, nearWater = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const j = at(x + dx, y + dy); sum += Number.isFinite(z[j]) ? z[j] : elevation;
      if (!sea[j]) {
        const rise = Math.max(elevation - (z[j] + depth[j]), 0);
        nearWater = Math.max(nearWater, airClamp(depth[j] / LAKE_M) * (1 - airClamp(rise / WATER_REACH_M)));
      }
    }
    const lake = sea[i] ? 0 : airClamp(depth[i] / LAKE_M);
    const hollow = airClamp((sum / 9 - elevation) / HOLLOW_M), damp = airClamp(wet[i]);
    const high = airClamp((elevation - level) / AIR_HIGH_M);
    const u = wind ? unhalf(wind[2 * i]) : 0, v = wind ? unhalf(wind[2 * i + 1]) : 0;
    out[4 * i] = Number.isFinite(u) ? u : 0;
    out[4 * i + 1] = Number.isFinite(v) ? v : 0;
    plantCover[i] = !sea[i] && plants[i] > 0 ? 1 : 0;
    dry[i] = !sea[i] && depth[i] <= 0 && (w.index.has('filled') || w.index.has('wet_share')) ? 1 - airClamp(wet[i]) : 0;
    out[4 * i + 2] = sea[i] ? 0 : airClamp(Math.max(LAKE_FOG * lake, NEAR_WATER_FOG * nearWater) + DAMP_FOG * damp * hollow + HOLLOW_FOG * hollow * (0.15 + 0.85 * damp));
    out[4 * i + 3] = sea[i] ? 0 : airClamp(HIGH_CLOUD * high + WET_CLOUD * Math.max(damp, nearWater));
  }
  return { climate: out, plantCover, dry };
}

/** The two fields shown over a month. */
export class Atmosphere {
  start = new Float32Array(0);
  end = new Float32Array(0);
  dryStart = new Float32Array(0);
  dryEnd = new Float32Array(0);
  private plants = new Uint8Array(0);
  private wasPlants = new Uint8Array(0);

  /** Turn at the currently shown field, so a new month never moves the sky abruptly. */
  turn(next: AirField, u: number): void {
    if (this.end.length !== next.climate.length) this.start = next.climate.slice();
    else for (let i = 0; i < next.climate.length; i++) this.start[i] += u * (this.end[i] - this.start[i]);
    this.end = next.climate.slice();
    const dry = next.dry ?? new Float32Array(next.plantCover.length);
    if (this.dryEnd.length !== dry.length) this.dryStart = dry.slice();
    else for (let i = 0; i < dry.length; i++) this.dryStart[i] += u * (this.dryEnd[i] - this.dryStart[i]);
    this.dryEnd = dry.slice();
    this.wasPlants = this.plants.length === next.plantCover.length ? this.plants : next.plantCover.slice();
    this.plants = next.plantCover.slice();
  }

  /** Whether the view in square coordinates includes a square that can show mist or cloud. */
  visible(x: number, y: number, w: number, h: number, cols: number, rows: number, globe: boolean, u: number, plants: boolean, sand = false): boolean {
    if (!this.end.length || cols <= 0 || rows <= 0 || w <= 0 || h <= 0) return false;
    const north = Math.max(0, Math.floor(y) - 1), south = Math.min(rows - 1, Math.ceil(y + h));
    const west = Math.floor(x) - 1, east = Math.ceil(x + w);
    for (let yy = north; yy <= south; yy++) for (let xx = west; xx <= Math.min(east, west + cols + 1); xx++) {
      if (!globe && (xx < 0 || xx >= cols)) continue;
      const i = 4 * (yy * cols + ((xx % cols) + cols) % cols);
      if ((sand && ((Math.hypot(this.end[i], this.end[i + 1]) > 3 && this.dryEnd[i / 4] > 0.5) || (u < 1 && Math.hypot(this.start[i], this.start[i + 1]) > 3 && this.dryStart[i / 4] > 0.5))) || (plants && this.plants[i / 4]) || Math.max(this.end[i + 2], this.end[i + 3]) > 0 || (u < 1 && ((plants && this.wasPlants[i / 4]) || Math.max(this.start[i + 2], this.start[i + 3]) > 0))) return true;
    }
    return false;
  }
}
