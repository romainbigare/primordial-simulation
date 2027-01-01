// The Meteor shower, a layer of the live layer (live-pass.ts): on the ground each landing's shock (meteor_shock.wgsl) or
// splash (meteor_splash.wgsl) and the light of its flash and glow (meteor_glow.wgsl), its cloud in the soft picture
// (cloud.wgsl, soft-target.ts), and each body falling over the clouds (meteor_fall.wgsl). What burns after is the fire's
// (flames.ts), its waves in liquid the Tsunami's (air-wave.ts), its crater the ground's. Each program's vertex stage lays
// its quads over what it shows.
import { spend } from './cost';
import { Draw, Gpu, Pass, Texture, Uniforms, notMade } from './gpu';
import {
  BIND, CLOUD_CAP_CREEP, CLOUD_CAP_FIRST, CLOUD_CAP_LOW, CLOUD_CAP_OVER, CLOUD_CAP_RISE, CLOUD_CAP_ROUND, CLOUD_CAP_SWELL, CLOUD_ERODE_REACH, CLOUD_FLARE,
  CLOUD_HIGH_WIND, CLOUD_NEAR_RATE, CLOUD_REACH_CAPS, CLOUD_S, CLOUD_STEM_CAPS, LIGHT_SIDE, LIGHT_UP, METEOR_COVER_MOST, METEOR_NEAR_MOST, NEAR_RADII, SHOCK_SEGMENTS, SHOCK_SEEN_S, TRAIL_PIECES,
} from './layout';
import { AirFrame, AirGround, Box } from './air-frame';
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

/** The programs of the screen's pixels, and one draw of one: of the landing or the body `k`, `instances` quads. */
const PROGRAMS = ['meteor_shock', 'meteor_splash', 'meteor_glow', 'meteor_fall'];
interface Part { program: string; k: number; instances: number }

export class MeteorLayer implements LiveLayer {
  readonly name = 'meteor';
  readonly effect = true;
  private readonly need: LiveNeed = { moves: false, nextMs: Infinity };
  /** The draws `frame` decided: the landings' on the ground and the bodies' in the air. */
  private readonly under: Part[] = [];
  private readonly over: Part[] = [];
  private binds: Draw['binds'] = {};

  /** `read`: what the shower shows now, for a view `viewM` m tall (null: nothing); `coming`: whether a body or a landing
   * is still to show; `ground`: the ground window the shock reads. */
  constructor(private read: (nowMs: number, viewM: number) => MeteorSpec | null, private coming: (nowMs: number) => boolean, private ground: AirGround) {}

  warm(gpu: Gpu): void { notMade(gpu, [...PROGRAMS, 'cloud', 'soft', 'shore']); }

  frame(f: LiveFrame): LiveNeed {
    this.under.length = this.over.length = 0;
    const a = new AirFrame(f), spec = this.read(a.nowMs, a.viewM);
    const clouds = spec ? this.prepare(f, a, spec) : 0;
    this.need.moves = this.under.length + this.over.length + clouds > 0 || this.coming(a.nowMs);
    this.need.trees = this.under.length > 0;
    this.need.water = this.under.some(part => part.program === 'meteor_splash');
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
      const clock = hit.age * (CLOUD_NEAR_RATE + (1 - CLOUD_NEAR_RATE) * near(hit.craterM));
      // (The dust or the spray first, the landing's light over it.)
      if (hit.wet) this.under.push({ program: 'meteor_splash', k, instances: 1 });
      else if (clock < SHOCK_SEEN_S) this.under.push({ program: 'meteor_shock', k, instances: SHOCK_SEGMENTS });
      this.under.push({ program: 'meteor_glow', k, instances: 1 });
      const cloud = !hit.wet && hit.strong > 0 && clock < CLOUD_S ? a.rect(cloudBox(hit, clock, spec.wind)) : null;
      if (cloud) clouds.push({ rect: cloud, k });
    });
    falls.forEach((_, k) => this.over.push({ program: 'meteor_fall', k, instances: 1 + TRAIL_PIECES }));
    const missing = this.under.length + this.over.length ? notMade(f.gpu, PROGRAMS) : [];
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

  draw(p: Pass, f: LiveFrame, trees: Texture): void { this.part(p, f, trees, this.under); }

  above(p: Pass, f: LiveFrame, trees: Texture): void { this.part(p, f, trees, this.over); }

  private part(p: Pass, f: LiveFrame, trees: Texture, draws: Part[]): void {
    if (!draws.length) return;
    const binds = { ...this.binds, ...f.soft.binds(f.gpu), [BIND.treesTex]: trees };
    const rect = [0, 0, Math.round(f.w * f.d), Math.round(f.h * f.d)];
    for (const { program, k, instances } of draws) p.draw(program, { rect, instances, binds: { ...binds, [BIND.pick]: new Uniforms(1).vec4(k).buffer } }, true);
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
