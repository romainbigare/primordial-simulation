// The Meteor shower, a layer of the live layer (live-pass.ts): each landing's flash, shock and splash on the ground
// (shaders/meteor.wgsl), its cloud in the soft picture (cloud.wgsl, soft-target.ts), and each body falling over the
// clouds (meteor.wgsl). What burns after is the fire's (flames.ts), its waves in liquid the Tsunami's (air-wave.ts),
// its crater the ground's. Each draw covers its own thing's box.
import { spend } from './cost';
import { Draw, Gpu, Pass, Texture, Uniforms, notMade } from './gpu';
import {
  BIND, CLOUD_CAP_CREEP, CLOUD_CAP_FIRST, CLOUD_CAP_LOW, CLOUD_CAP_OVER, CLOUD_CAP_RISE, CLOUD_CAP_ROUND, CLOUD_CAP_SWELL, CLOUD_ERODE_REACH, CLOUD_FLARE,
  CLOUD_HIGH_WIND, CLOUD_NEAR_RATE, CLOUD_REACH_CAPS, CLOUD_S, CLOUD_STEM_CAPS, CRATER_GLOW_RADII, LIGHT_SIDE, LIGHT_UP, METEOR_COVER_MOST, METEOR_NEAR_MOST, NEAR_RADII, SHOCK_REACH, SHOCK_SEEN_S, TRAIL_SIDE_HEADS,
  TRAIL_SIDE_SHARE,
} from './layout';
import { AirFrame, AirGround, Box, boxAround, joinedBox } from './air-frame';
import type { LiveFrame, LiveLayer, LiveNeed } from './live-pass';

/** What the shower shows (tool-specs.ts `meteorSpec`), places in m from the map's corner: each body falling (where its
 * head is drawn, its radius, m, the share of its fall done; where the top of its trail is drawn, its whole fall, s,
 * its own number; the points on the ground under its head and under the top of its trail), and each landing (where,
 * its crater's radius, m, its age, s; whether in liquid, how strong what it left still is, 0..1, its own number); the
 * wind, m/s east and south. */
export interface MeteorSpec {
  falling: { head: [number, number]; headM: number; done: number; top: [number, number]; fallS: number; seed: number; under: [number, number]; underTop: [number, number] }[];
  landed: { at: [number, number]; craterM: number; age: number; wet: boolean; strong: number; seed: number }[];
  wind: [number, number];
}

/** The most bodies and landings the programs hold (lib/shower.wgsl): the newest are kept. */
const SHOWER_MOST = 8;
/** A splash reaches this many crater radii to each side and above, more by this many a second of its steam's clock,
 * beside the way the wind carries it (lib/splash.wgsl). */
const SPLASH_REACH_RADII = 4, SPLASH_GROWS = 0.15;

/** How far a height's shadow runs along each axis of the ground, a share of the height. */
const SUN_RUN = LIGHT_SIDE / LIGHT_UP;

/** The box of the cloud of landing `h` and of its shadow, `clock` seconds into its cloud's time, in `wind`, m/s. */
function cloudBox(h: MeteorSpec['landed'][number], clock: number, wind: [number, number]): Box {
  const cap = h.craterM * (CLOUD_CAP_FIRST + CLOUD_CAP_SWELL + CLOUD_CAP_CREEP * clock);
  const top = h.craterM * (CLOUD_CAP_LOW + CLOUD_CAP_RISE) + (CLOUD_CAP_ROUND + CLOUD_CAP_OVER) * cap;
  // (lib/blast.wgsl `blast_reach`.)
  const shape = Math.max(CLOUD_REACH_CAPS * cap, CLOUD_ERODE_REACH * (CLOUD_STEM_CAPS * cap + CLOUD_FLARE * h.craterM));
  const reach = shape + Math.hypot(...wind) * clock * CLOUD_HIGH_WIND;
  const [x, y] = h.at, far = reach + SUN_RUN * top;
  return [x - reach, y - reach - top, x + far, y + far];
}

/** The part of a landing's draws: the box of what it shows on the ground now (null: nothing). */
function groundBox(h: MeteorSpec['landed'][number], near: number, wind: [number, number]): Box | null {
  const clock = h.age * (CLOUD_NEAR_RATE + (1 - CLOUD_NEAR_RATE) * near);
  if (!h.wet) return boxAround(h.at, (clock < SHOCK_SEEN_S ? 1.15 * SHOCK_REACH : CRATER_GLOW_RADII) * h.craterM);
  if (clock >= CLOUD_S) return null;
  const b = boxAround(h.at, h.craterM * (SPLASH_REACH_RADII + SPLASH_GROWS * clock));
  return [b[0] + Math.min(wind[0] * clock, 0), b[1] + Math.min(wind[1] * clock, 0), b[2] + Math.max(wind[0] * clock, 0), b[3] + Math.max(wind[1] * clock, 0)];
}

/** The box of a falling body, its trail and the shadows of both. */
function fallBox(b: MeteorSpec['falling'][number]): Box {
  const len = Math.hypot(b.top[0] - b.head[0], b.top[1] - b.head[1]);
  const side = TRAIL_SIDE_HEADS * b.headM + TRAIL_SIDE_SHARE * len;
  return joinedBox([b.head, b.top, b.under, b.underTop].map(p => boxAround(p, side)))!;
}

export class MeteorLayer implements LiveLayer {
  readonly name = 'meteor';
  readonly effect = true;
  private readonly need: LiveNeed = { moves: false, nextMs: Infinity };
  /** The draws `frame` decided: the landings' on the ground and the bodies' in the air, each over its box. */
  private readonly under: { rect: number[]; k: number }[] = [];
  private readonly over: { rect: number[]; k: number }[] = [];
  private binds: Draw['binds'] = {};

  /** `read`: what the shower shows now, for a view `viewM` m tall (null: nothing); `coming`: whether a body or a landing
   * is still to show; `ground`: the ground window the shock reads. */
  constructor(private read: (nowMs: number, viewM: number) => MeteorSpec | null, private coming: (nowMs: number) => boolean, private ground: AirGround) {}

  warm(gpu: Gpu): void { notMade(gpu, ['meteor', 'cloud', 'soft', 'shore']); }

  frame(f: LiveFrame): LiveNeed {
    this.under.length = this.over.length = 0;
    const a = new AirFrame(f), spec = this.read(a.nowMs, a.viewM);
    const clouds = spec ? this.prepare(f, a, spec) : 0;
    this.need.moves = this.under.length + this.over.length + clouds > 0 || this.coming(a.nowMs);
    this.need.trees = this.under.length > 0;
    return this.need;
  }

  /** Decide the draws and ask the soft picture for the clouds: how many clouds. */
  private prepare(f: LiveFrame, a: AirFrame, spec: MeteorSpec): number {
    const falls = spec.falling.slice(-SHOWER_MOST), hits = spec.landed.slice(-SHOWER_MOST);
    const near = (craterM: number) => Math.min(1, Math.max(0, a.viewM / (NEAR_RADII * craterM)));
    const clouds: { rect: number[]; k: number }[] = [];
    hits.forEach((hit, k) => {
      spend(hit.wet ? 'impacts wet' : 'impacts dry', 1);
      spend('impact age ms', hit.age * 1000);
      const rect = a.rect(groundBox(hit, near(hit.craterM), spec.wind));
      if (rect) this.under.push({ rect, k });
      const clock = hit.age * (CLOUD_NEAR_RATE + (1 - CLOUD_NEAR_RATE) * near(hit.craterM));
      const cloud = !hit.wet && hit.strong > 0 && clock < CLOUD_S ? a.rect(cloudBox(hit, clock, spec.wind)) : null;
      if (cloud) clouds.push({ rect: cloud, k });
    });
    falls.forEach((b, k) => {
      const rect = a.rect(fallBox(b));
      if (rect) this.over.push({ rect, k });
    });
    const missing = this.under.length + this.over.length ? notMade(f.gpu, ['meteor']) : [];
    f.waiting.push(...missing);
    if (missing.length) this.under.length = this.over.length = 0;
    if (this.under.length + this.over.length + clouds.length === 0) return 0;
    const ground = this.ground.read(f.gpu, a);
    this.binds = { ...f.binds, [BIND.shower]: this.uniforms(a, falls, hits, spec.wind, a.mpp, ground.rect, f.budget.march), [BIND.fineTex]: ground.texture };
    if (clouds.length) {
      // (A pixel of the soft picture takes this many times the screen's metres.)
      const shower = this.uniforms(a, falls, hits, spec.wind, a.mpp * f.soft.px, ground.rect, f.budget.march);
      // (Together they cover less where the view stands inside a blast.)
      const inside = Math.min(1, ...hits.map(h => a.viewM / (NEAR_RADII * h.craterM)));
      const most = METEOR_NEAR_MOST + (METEOR_COVER_MOST - METEOR_NEAR_MOST) * inside;
      for (const { rect, k } of clouds) {
        spend('cloud draws', 1);
        f.soft.add('cloud', rect, { [BIND.shower]: shower, [BIND.pick]: new Uniforms(1).vec4(k).buffer }, most);
      }
    }
    return clouds.length;
  }

  draw(p: Pass, f: LiveFrame, trees: Texture): void { this.part(p, f, trees, this.under, 0); }

  above(p: Pass, f: LiveFrame, trees: Texture): void { this.part(p, f, trees, this.over, 1); }

  private part(p: Pass, f: LiveFrame, trees: Texture, draws: { rect: number[]; k: number }[], falling: number): void {
    if (!draws.length) return;
    const binds = { ...this.binds, ...f.soft.binds(f.gpu), [BIND.treesTex]: trees };
    for (const { rect, k } of draws) p.draw('meteor', { rect, binds: { ...binds, [BIND.pick]: new Uniforms(1).vec4(k, falling).buffer } }, true);
  }

  /** The shower as the programs read it, its pixels `m` metres across. */
  private uniforms(a: AirFrame, falls: MeteorSpec['falling'], hits: MeteorSpec['landed'], wind: [number, number], m: number, ground: number[], march: number): ArrayBuffer {
    const { origin, corner } = a, at = (p: [number, number]) => a.at(p);
    const u = new Uniforms(4 + 5 * SHOWER_MOST).vec4(origin[0], origin[1], m, a.timeS).vec4(corner[0] - origin[0], corner[1] - origin[1], falls.length, hits.length).vec4(...wind, a.viewM, march);
    for (let k = 0; k < SHOWER_MOST; k++) { const b = falls[k]; u.vec4(...(b ? [...at(b.head), b.headM, b.done] : [])); }
    for (let k = 0; k < SHOWER_MOST; k++) { const b = falls[k]; u.vec4(...(b ? [...at(b.top), b.fallS, b.seed] : [])); }
    for (let k = 0; k < SHOWER_MOST; k++) { const b = falls[k]; u.vec4(...(b ? [...at(b.under), ...at(b.underTop)] : [])); }
    for (let k = 0; k < SHOWER_MOST; k++) { const h = hits[k]; u.vec4(...(h ? [...at(h.at), h.craterM, h.age] : [])); }
    for (let k = 0; k < SHOWER_MOST; k++) { const h = hits[k]; u.vec4(...(h ? [h.wet ? 1 : 0, h.strong, h.seed] : [])); }
    return u.vec4(...ground).buffer;
  }
}
