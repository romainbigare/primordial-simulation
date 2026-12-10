// The storm of the Flood tool (god-tools.ts): while the brush is held, a storm cell builds over it (a towering cloud, heavy
// rain, lightning and thunder), and the core lays its deluge on the ground under the brush (the paints of a tool with a
// rate, god.ts). Let go, the rain stops first, then the cloud comes apart and drifts away downwind over a few seconds, and
// the flood the rain made shows under it (the Flood look's). This holds the cell's time (how far it has grown, how hard it
// rains, how far it has come apart) and its bolts, with their flash and their shake (jolt.ts); brush-storm.ts draws it.
import type { StormSpec } from './brush-storm';
import { Flashes } from './jolt';
import { schedule } from './schedule';

/** What the storm asks of god mode: where the brush is (squares; null: nowhere), its radius and a square's side (m); the
 * part of the map in view (squares: west, north, east, south; null: not drawn yet); and the map drawn anew. */
export interface StormHooks {
  where(): [number, number] | null; radiusM(): number; squareM(): number;
  view(): [number, number, number, number] | null;
  redraw(): void;
}

/** The cloud grows over this many s of the hold (from none to its full height), and the rain falls hardest from `RAIN_S`
 * on, `RAIN_FROM_S` after it began. */
const GROW_S = 3.4, RAIN_FROM_S = 1.1, RAIN_S = 4.0;
/** A hold shorter than this is held this long (a tap shows a storm that builds and passes). */
const LEAST_HOLD_S = 3.0;
/** Let go: the rain thins out over `RAIN_END_S`, the cloud comes apart from `DECAY_FROM_S` over `DECAY_S` and thins out
 * over `THIN_S` after that; the storm is over `OVER_S` after it was let go. */
const RAIN_END_S = 3.2, DECAY_FROM_S = 1.2, DECAY_S = 8.0, THIN_FROM_S = 5.0, THIN_S = 4.5, OVER_S = 9.8;
/** The storm's cell follows the brush, its middle closing this share of the way each second it is held. */
const FOLLOW_PER_S = 1.6;
/** The cell drifts downwind after it was let go by this share of its radius for each m/s of the wind each second. */
const DRIFT_RADII_PER_M_S = 0.03;
/** The wind over the cell, m/s east and south. */
const STORM_WIND_M_S: [number, number] = [5, 1.5];
/** The gust: its strength is a noise of the time with this period, s, and the pitch of its second octave. */
const GUST_S = 3.2;
/** A bolt begins every this many ms on average once the cloud has grown past `BOLTS_FROM_GROW` (drawn from an exponential,
 * shorter the harder it rains), but no sooner than the least; this share of them reach the ground, the rest stay in the
 * cloud. */
const BOLT_EVERY_MS = 1300, BOLT_LEAST_MS = 450, BOLTS_FROM_GROW = 0.45, TO_GROUND = 0.62;
/** A bolt's strokes, s after it began, and how bright each is (it is re-struck, as lightning is), each dying away by
 * e^-(t / `STROKE_S`); and the light it keeps while its current flows, until `BOLT_S`. */
const STROKES: [number, number][] = [[0, 1], [0.1, 0.7], [0.23, 0.55]];
const STROKE_S = 0.045, KEEP = 0.16, BOLT_S = 0.5;
/** A bolt strikes within this share of the cell's radius of its middle (in the view, where the view is narrower); it
 * leaves the cloud this many of the brush's radii off its strike, this many up (the cloud's base); and at most this many show. */
const STRIKE_RADII = 0.7, LEAVES_RADII = 0.5, LEAVES_Z = 1.1, BOLTS_SHOWN = 4;
/** The flash of a bolt: its strength for a bolt that reaches the ground, and for one in the cloud. */
const FLASH_GROUND = 0.5, FLASH_CLOUD = 0.2;
/** The rumble after a bolt: it comes this long after, ms (a little more for a farther bolt), shakes the map by this many
 * css px for a bolt to the ground and for one in the cloud, and dies away by e^-(t / `THUNDER_RUMBLE_MS`). */
const THUNDER_MS = 120, RUMBLE_PX = 7, CLOUD_RUMBLE_PX = 2.5, THUNDER_RUMBLE_MS = 340, RUMBLE_SPENT = 6;
/** A phone rumbles for this many ms at a bolt to the ground. */
const VIBRATE_MS = 90;
/** Tries to draw a strike in the view where the view is narrower than the cell. */
const STRIKE_TRIES = 24;

/** A bolt: its own number, when it began (ms), where it strikes and where it leaves the cloud (m), the height of that
 * (m), and whether it stays in the cloud. */
interface Bolt { seed: number; born: number; to: [number, number]; from: [number, number]; z: number; cloud: boolean }

/** A smooth noise of `t`, -1..1 about: two sines (their sum is never 0 for long). */
const wobble = (t: number, seed: number): number => 0.62 * Math.sin(t * 2.1 + seed * 5.7) + 0.38 * Math.sin(t * 5.3 + seed * 1.3);

export class Storm {
  /** The bolts that still show, and the rumbles to come (when, ms; how many css px). */
  private bolts: Bolt[] = [];
  private rumbles: { at: number; px: number; seed: number }[] = [];
  private flashes = new Flashes();
  /** Whether the brush is held, when the storm began and when it was let go (ms; 0: not yet), and the time of its next bolt. */
  private held = false;
  private began = 0;
  private letGo = 0;
  private next = 0;
  /** The cell's middle (m; null: no place yet), the time it was last asked (ms), and the animation frame. */
  private at: [number, number] | null = null;
  private radius = 0;
  private last = 0;
  private frame = 0;
  private seeds = 0;
  private number = 0;

  constructor(private hooks: StormHooks) {}

  /** The brush is held: a storm begins to build over it. */
  begin(): void {
    const now = performance.now();
    this.held = true; this.began = now; this.letGo = 0; this.last = now;
    this.next = now + 1600;
    this.number = (Math.random() * 1024) | 0;
    this.at = null; this.bolts = []; this.rumbles = [];
    this.run();
  }

  /** The brush is let go: the rain stops and the cloud comes apart, after a hold of at least `LEAST_HOLD_S`. */
  release(): void {
    if (!this.held) return;
    this.held = false;
    this.letGo = Math.max(performance.now(), this.began + 1000 * LEAST_HOLD_S);
    this.run();
  }

  /** Nothing of the storm stays (a new world, god mode closed). */
  clear(): void {
    this.held = false; this.at = null; this.bolts = []; this.rumbles = [];
    this.flashes.clear();
    schedule.cancel(this.frame); this.frame = 0;
    this.hooks.redraw();
  }

  /** Whether the cell is there to see (held, or not yet over). */
  private alive(now: number): boolean { return this.at !== null && (this.held || (this.letGo > 0 && now < this.letGo + 1000 * OVER_S) || this.bolts.length > 0); }

  /** What the storm shows at `now` (ms) for the GPU to draw (brush-storm.ts; null: nothing). */
  spec(now: number): StormSpec | null {
    if (!this.alive(now) || !this.at) return null;
    const hold = ((this.held || this.letGo === 0 ? now : Math.min(now, this.letGo)) - this.began) / 1000;
    const gone = this.letGo > 0 && now > this.letGo ? (now - this.letGo) / 1000 : 0;
    const grow = stormEase(0, GROW_S, hold), build = stormEase(RAIN_FROM_S, RAIN_S, hold);
    const rain = build * (1 - stormEase(0, RAIN_END_S, gone));
    const decay = stormEase(DECAY_FROM_S, DECAY_S, gone);
    const t = now / 1000;
    const gust = 0.5 + 0.5 * wobble((t * 2 * Math.PI) / GUST_S, this.number);
    const drift = Math.max(gone, 0) * DRIFT_RADII_PER_M_S * this.radius;
    const at: [number, number] = [this.at[0] + STORM_WIND_M_S[0] * drift, this.at[1] + STORM_WIND_M_S[1] * drift];
    return {
      at, radiusM: this.radius, grow, rain, decay, gust, wind: STORM_WIND_M_S, thin: stormEase(THIN_FROM_S, THIN_FROM_S + THIN_S, gone) * 0.9, seed: this.number,
      bolts: this.bolts.slice(-BOLTS_SHOWN).map(b => {
        const age = (now - b.born) / 1000;
        const power = (KEEP * (1 - stormEase(0.15, BOLT_S, age)) + STROKES.reduce((s, [at, p]) => (age >= at ? s + p * Math.exp(-(age - at) / STROKE_S) : s), 0)) * Math.min(grow * 2, 1);
        return { to: b.to, power: Math.min(power, 1), seed: b.seed, from: b.from, z: b.z, cloud: b.cloud };
      }),
    };
  }

  /** How strong the bolts' flash is at `now` (ms), 0..1 (jolt.ts). */
  flash(now: number): number { return this.flashes.level(now); }

  /** How far the thunder shakes the map at `now` (ms), css px east and south: each rumble a tremor of its own, dying away. */
  shake(now: number): [number, number] {
    let x = 0, y = 0;
    for (const r of this.rumbles) {
      const age = now - r.at;
      if (age < 0 || age > RUMBLE_SPENT * THUNDER_RUMBLE_MS) continue;
      const amp = r.px * Math.exp(-age / THUNDER_RUMBLE_MS), p = r.seed * 1.7;
      x += amp * (0.65 * Math.sin(0.083 * age + p) + 0.35 * Math.sin(0.191 * age + 2 * p));
      y += amp * (0.6 * Math.cos(0.071 * age + 3 * p) + 0.4 * Math.sin(0.173 * age + p));
    }
    return [x, y];
  }

  /** Run the storm's frames while the cell shows. */
  private run(): void {
    if (!this.frame) this.frame = schedule.next(() => this.tick());
  }

  /** A frame: the cell follows the brush while held, a bolt begins when due, what is spent is dropped, and the map is drawn
   * anew; the frames stop once nothing is left to show. */
  private tick(): void {
    this.frame = 0;
    const now = performance.now(), brush = this.hooks.where(), sq = this.hooks.squareM();
    this.radius = this.hooks.radiusM();
    if (this.held && brush) {
      const to: [number, number] = [brush[0] * sq, brush[1] * sq];
      if (this.at === null) this.at = to;
      else {
        const k = 1 - Math.exp((-FOLLOW_PER_S * (now - this.last)) / 1000);
        this.at = [this.at[0] + k * (to[0] - this.at[0]), this.at[1] + k * (to[1] - this.at[1])];
      }
    }
    this.last = now;
    const s = this.spec(now);
    if (s && now >= this.next && s.grow > BOLTS_FROM_GROW && s.rain > 0.15 && s.decay < 0.5) {
      this.strike(now, s);
      this.next = now + Math.max(BOLT_LEAST_MS, -Math.log(1 - Math.random()) * BOLT_EVERY_MS * (1.5 - s.rain * 0.7));
    }
    this.bolts = this.bolts.filter(b => now - b.born < 1000 * BOLT_S);
    this.rumbles = this.rumbles.filter(r => now - r.at < RUMBLE_SPENT * THUNDER_RUMBLE_MS);
    this.hooks.redraw();
    if (this.alive(now) || this.rumbles.length) this.run();
    else if (!this.held) this.at = null;
  }

  /** A bolt begins at `now`: where it strikes (within `STRIKE_RADII` of the cell's radius of its middle, mostly in view), its flash
   * and the rumble that follows it. */
  private strike(now: number, s: StormSpec): void {
    const cloud = Math.random() > TO_GROUND, r = STRIKE_RADII * s.radiusM, sq = this.hooks.squareM();
    const draw = (): [number, number] => {
      const d = r * Math.sqrt(Math.random()), a = Math.random() * 2 * Math.PI;
      return [s.at[0] + d * Math.cos(a), s.at[1] + d * Math.sin(a)];
    };
    const v = this.hooks.view();
    let to = draw();
    if (v && Math.random() < 0.7) {
      for (let k = 0; k < STRIKE_TRIES; k++) {
        const p: [number, number] = [(v[0] + Math.random() * (v[2] - v[0])) * sq, (v[1] + Math.random() * (v[3] - v[1])) * sq];
        if (Math.hypot(p[0] - s.at[0], p[1] - s.at[1]) <= r) { to = p; break; }
      }
    }
    const leave = LEAVES_RADII * s.radiusM, a = Math.random() * 2 * Math.PI;
    this.bolts.push({ seed: this.seeds++ & 1023, born: now, to, from: [to[0] + leave * Math.cos(a), to[1] + leave * Math.sin(a)], z: LEAVES_Z * s.radiusM, cloud });
    for (const [at, p] of STROKES) this.flashes.add(now + 1000 * at, p * (cloud ? FLASH_CLOUD : FLASH_GROUND));
    const far = Math.hypot(to[0] - s.at[0], to[1] - s.at[1]) / Math.max(s.radiusM, 1);
    this.rumbles.push({ at: now + THUNDER_MS * (1 + far), px: cloud ? CLOUD_RUMBLE_PX : RUMBLE_PX, seed: this.seeds });
    if (!cloud) navigator.vibrate?.(VIBRATE_MS);
  }
}

/** 0 at `a` and before, 1 at `b` and after, smooth between. */
function stormEase(a: number, b: number, x: number): number {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
}
