// The animals' layer of the bench (members.wgsl): the page's own members program drawn over flat ground from the scene's bodies, given
// directly (a key each) or planned by the page's walk planner (herds.ts). It does what the page's `Creatures.prepare` does after it has
// its groups: keys told to the card (walk-keys.ts `KeyBook`), the draw worked out by `herdView` and `herdDraw` (herd-view.ts), the animals' sprites
// asked for as the page asks (detail.ts `animalsWanted`).
import { between } from '../../src/between';
import { animalsWanted, groundAnimals, groundDetail } from '../../src/detail';
import { Draw, Pass, notMade } from '../../src/gpu';
import { herdDraw, herdUniforms, herdView } from '../../src/herd-view';
import type { LiveFrame } from '../../src/live-pass';
import { strideM } from '../../src/walk/walk-gait';
import { BodyRef, KeyBook } from '../../src/walk/walk-keys';
import { MotionKey, Pose } from '../../src/walk/walk-types';
import { flatLand } from './flat-land';
import { FlatNav } from './flat-nav';
import { animalIndex, groupOf } from './herds';
import type { BenchCtx, BenchLayer, BenchLive } from './layers';
import type { BodyScene, PoseName, Scene } from './scene';

declare const ANIMALS: { entries: { length_m: number }[] };

/** The poses by name. */
const POSES: Record<PoseName, Pose> = { stand: Pose.Stand, head_down: Pose.HeadDown, walk: Pose.Walk, run: Pose.Run, lie: Pose.Lie, dead: Pose.Dead };
/** The height of a made-up body's hip over its length (the core's `stand_lengths`, `docs/numbers.md`). */
const HIP_LENGTHS = 2;
/** A directly given body's key holds for this long, s: past any film. */
const HOLD_S = 1e5;

/** The key of body `b` standing from `ctx.clockS` on: at its place, going `speed` m/s along its heading. */
function keyOf(b: BodyScene, ctx: BenchCtx): MotionKey {
  const animal = animalIndex(b.animal), len = b.length ?? ANIMALS.entries[animal].length_m, h = ((b.heading ?? 0) * Math.PI) / 180, v = b.speed ?? 0;
  return {
    p0: [ctx.origin[0] + b.at[0], ctx.origin[1] + b.at[1]], v: [v * Math.cos(h), v * Math.sin(h)], t0: ctx.clockS, t1: ctx.clockS + HOLD_S, heading: h, pose: POSES[b.pose ?? 'stand'],
    phase0: b.phase ?? 0, stride: strideM(HIP_LENGTHS * len, Math.max(v, 1e-3)), animal, lengthM: len, alpha: 1,
  };
}

/** The bodies of `scene` as the key texture's rows: those given directly, then the members of the planner's herds. */
function refsOf(scene: Scene, ctx: BenchCtx): { refs: BodyRef[]; follow: ((t: number) => [number, number]) | null } {
  const refs: BodyRef[] = [];
  for (const b of scene.bodies ?? []) { const key = keyOf(b, ctx); refs.push({ group: { keyOf: () => key, changing: () => false }, rank: 0 }); }
  const nav = new FlatNav(ctx.origin, scene.water), seconds = Math.max(...(scene.film ? [scene.film.seconds] : scene.times ?? [0]));
  let follow: ((t: number) => [number, number]) | null = null;
  const mode = typeof scene.follow === 'string' ? scene.follow : undefined;
  for (const h of scene.herds ?? []) {
    const g = groupOf(h, nav, ctx.origin, ctx.map.cell_m, seconds);
    for (let rank = 0; rank < h.members; rank++) refs.push({ group: g, rank });
    follow ??= mode === 'herd' ? t => g.middleAt(ctx.clockS + t) : mode === 'herd-mid' ? () => g.middleAt(ctx.clockS + seconds / 2) : null;
  }
  return { refs, follow };
}

class Members implements BenchLive {
  private keys: KeyBook | null = null;
  private drawn: Draw | null = null;
  private laws: Draw['binds'] | null = null;
  constructor(private scene: Scene, private ctx: BenchCtx, private refs: BodyRef[], private follow: ((t: number) => [number, number]) | null) {}

  drop(): void { if (this.keys) this.ctx.gpu.drop(this.keys.texture); }
  follows(t: number): [number, number] | null { return this.follow ? this.follow(t) : null; }

  prepare(f: LiveFrame): void {
    const { gpu } = f, ctx = this.ctx;
    this.drawn = null;
    const v = herdView(f, ctx.map, between.live(), groundDetail(gpu), groundAnimals(gpu));
    if (!v) return;
    animalsWanted(v.mpp / v.seen);
    if (notMade(gpu, ['members']).length) return;
    const t = v.moment.ms / 1000, keys = this.keys ??= new KeyBook(gpu), count = keys.update(this.refs, this.scene.name, t);
    this.drawn = herdDraw(f, v, this.laws ??= flatLand(gpu, ctx.map), herdUniforms(v, ctx.map, 1, t - keys.epochS), keys.texture, count);
  }

  draw(p: Pass): void { if (this.drawn && this.drawn.instances! > 0) p.draw('members', this.drawn, true); }
  moving(): number | null { return null; }
}

export const members: BenchLayer = {
  name: 'members',
  programs: ['members'],
  fill(scene, ctx) {
    if (!scene.bodies?.length && !scene.herds?.length) return null;
    const { refs, follow } = refsOf(scene, ctx);
    return new Members(scene, ctx, refs, follow);
  },
};
