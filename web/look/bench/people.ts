// The people's layer of the bench: a made-up source of walkers and huts (a `PeopleSource` as the page's people will be) drawn by the page's own
// sprite layer with the page's own program (members.wgsl). A person is a body that walks, a hut a body with no speed: one key format, one pass.
import type { LiveBox, LiveItem, LiveSource } from '../../src/live-source';
import { addItem } from '../../src/live-source';
import type { Lod } from '../../src/live-lod';
import { packMotion } from '../../src/sprite-keys';
import { strideM } from '../../src/walk/walk-gait';
import { Pose } from '../../src/walk/walk-types';
import { animalIndex } from './herds';
import { BenchCtx, BenchLayer } from './layers';
import { HIP_LENGTHS, Members } from './members';
import type { PeopleScene } from './scene';

/** A walker walks to a new place this often, s; a leg is a straight line at a steady pace. */
const LEG_S = 30;
/** A walker's pace, m/s over the leg's length at most. */
const PACE_MS = 1.4;
/** A key holds for this long, s: a hut's is made once. */
const HUT_HOLD_S = 1e5;

/** A number in [0, 1) from two integers (a hash of the body and its leg). */
function unit(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 12)) >>> 0) / 4294967296;
}

/** The made-up people of `scene` as a source: ids under `walkers` walk, the rest are huts. */
class PeopleSource implements LiveSource {
  readonly version = 1;
  private readonly walker: number; private readonly hut: number;
  constructor(private readonly ctx: BenchCtx, private readonly p: PeopleScene) { this.walker = animalIndex(p.walker); this.hut = animalIndex(p.hut); }

  list(_box: LiveBox, lod: Lod, _nowS: number, out: LiveItem[]): void {
    for (let id = 0; id < this.p.walkers + this.p.huts; id++) addItem(out, id, (id < this.p.walkers ? this.p.walkerM : this.p.hutM) / lod.mpp);
  }

  /** The place body `id` goes to at the start of leg `leg`, in the scene's disc, m from its middle. */
  private place(id: number, leg: number): [number, number] {
    const r = this.p.spreadM * Math.sqrt(unit(id, leg * 2)), a = 2 * Math.PI * unit(id, leg * 2 + 1);
    return [r * Math.cos(a), r * Math.sin(a)];
  }

  keyOf(id: number, nowS: number, out: Float32Array): number {
    const { ctx, p } = this, [ox, oy] = ctx.origin, walks = id < p.walkers;
    if (!walks) {
      const [x, y] = this.place(id, 0);
      return packMotion(out, { p0: [ox + x, oy + y], v: [0, 0], t0: ctx.clockS, t1: ctx.clockS + HUT_HOLD_S, heading: 2 * Math.PI * unit(id, 7), pose: Pose.Stand, phase0: 0, stride: 1, animal: this.hut, lengthM: p.hutM, alpha: 1 }, ctx.map.cell_m, nowS);
    }
    const leg = Math.floor((nowS - ctx.clockS) / LEG_S), t0 = ctx.clockS + leg * LEG_S, [x0, y0] = this.place(id, leg), [x1, y1] = this.place(id, leg + 1);
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy), v = Math.min(PACE_MS, len / LEG_S), k = v / Math.max(len, 1e-9);
    return packMotion(out, { p0: [ox + x0, oy + y0], v: [dx * k, dy * k], t0, t1: t0 + LEG_S, heading: Math.atan2(dy, dx), pose: Pose.Walk, phase0: unit(id, 3), stride: strideM(HIP_LENGTHS * p.walkerM, Math.max(v, 1e-3)), animal: this.walker, lengthM: p.walkerM, alpha: 1 }, ctx.map.cell_m, nowS);
  }
}

export const people: BenchLayer = {
  name: 'people',
  programs: ['members'],
  fill(scene, ctx) {
    return scene.people ? new Members(ctx, [new PeopleSource(ctx, scene.people)], null) : null;
  },
};
