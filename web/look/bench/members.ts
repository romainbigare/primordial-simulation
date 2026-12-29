// The bodies' layer of the bench (members.wgsl, lying.wgsl): the page's own sprite layer (sprite-layer.ts) drawn over flat ground from the scene's bodies, given
// directly (a key each, or a dead body with the way it died) or planned by the page's walk planner (herds.ts). The bench is the page's host and
// source: the layer lists the bodies, makes their keys, sends the rows and works out its pace as it does on the page; the draw is worked out
// by `herdView` (herd-view.ts), the animals' sprites asked for as the page asks (animal-store.ts `seen`).
import { groundDetail } from '../../src/detail';
import { TOUCH_SCREEN, type Pass, type Texture } from '../../src/gpu';
import { herdView } from '../../src/herd-view';
import type { LiveFrame, LiveNeed } from '../../src/live-pass';
import { LiveBox, LiveItem, LiveSource, addItem } from '../../src/live-source';
import type { Lod } from '../../src/live-lod';
import { Body } from '../../src/body-types';
import { DAY_S } from '../../src/between';
import { WHOLE_DAYS, GONE_DAYS, bodyKey } from '../../src/source-slain';
import { SpriteHost, SpriteLayer, SpriteView } from '../../src/sprite-layer';
import { DeadKey, packMotion } from '../../src/sprite-keys';
import { strideM } from '../../src/walk/walk-gait';
import { BodyRef, MotionKey, Pose } from '../../src/walk/walk-types';
import { peopleSource } from './people';
import { flatLand } from './flat-land';
import { FlatNav } from './flat-nav';
import { animalIndex, groupOf } from './herds';
import { BenchCtx, BenchLayer, BenchLive, STILL } from './layers';
import type { BodyScene, PoseName, Scene } from './scene';

declare const ANIMALS: { entries: { length_m: number }[] };

/** The poses by name. */
const POSES: Record<PoseName, Pose> = { stand: Pose.Stand, head_down: Pose.HeadDown, walk: Pose.Walk, run: Pose.Run, lie: Pose.Lie, dead: Pose.Dead };
/** The height of a made-up body's hip over its length (the core's `stand_lengths`, `docs/numbers.md`). */
export const HIP_LENGTHS = 2;
/** A directly given body's key holds for this long, s: past any film. */
const HOLD_S = 1e5;
/** The ids of the bodies given directly are under this; those of the planner's herds are over it. */
const GIVEN_IDS = 1 << 20;

/** A body the scene gives directly: its key at the time the scene starts (a living body's or a dead body's). */
type Given = { key: MotionKey } | { body: Body };

/** The body `b` standing from `ctx.clockS` on: at its place, going `speed` m/s along its heading; a dead one is the page's own `Body` (source-slain.ts `bodyKey` makes its key). */
function givenOf(b: BodyScene, ctx: BenchCtx): Given {
  const tree = b.dead?.tree, animal = tree ? tree.sprite : animalIndex(b.animal ?? 0), len = b.length ?? ANIMALS.entries[animal].length_m, h = ((b.heading ?? 0) * Math.PI) / 180, v = b.speed ?? 0;
  const at: [number, number] = [ctx.origin[0] + b.at[0], ctx.origin[1] + b.at[1]];
  if (b.dead) {
    // (A body lies by its angle clockwise from north: the scene's heading is east-south.)
    const d = b.dead, f = d.flight, turned = d.turn ? { x: at[0] + v * 60 * Math.cos(h), y: at[1] + v * 60 * Math.sin(h), seconds: 60, turn: d.turn, bend: 0 } : null;
    const flight = f ? { x0: at[0], y0: at[1], x1: ctx.origin[0] + f.to[0], y1: ctx.origin[1] + f.to[1], t0: (ctx.clockS + (f.t0 ?? 0)) * 1000, seconds: f.seconds, apexM: f.apexM, turns: f.turns } : null;
    const born = (ctx.clockS - (d.ageS ?? 1e3)) * 1000;
    return { body: { id: 0, x: flight ? flight.x1 : at[0], y: flight ? flight.y1 : at[1], ent: animal, len, angle: h + Math.PI / 2, cause: d.cause, born, worldS: -(WHOLE_DAYS + (GONE_DAYS - WHOLE_DAYS) * (d.decay ?? 0)) * DAY_S, stroke: 0, seed: 0.37, drift: turned, frozen: null, flight, look: tree ? 'tree' : 'animal', leaf: tree?.leaf ?? [0, 0, 0], sinks: false } };
  }
  const speed: [number, number] = [v * Math.cos(h), v * Math.sin(h)];
  return { key: { p0: at, v: speed, t0: ctx.clockS, t1: ctx.clockS + HOLD_S, heading: h, pose: POSES[b.pose ?? 'stand'], phase0: b.phase ?? 0, stride: strideM(HIP_LENGTHS * len, Math.max(v, 1e-3)), animal, lengthM: len, alpha: 1 } };
}

/** The bodies of `scene`: those given directly, then the members of the planner's herds. */
function bodiesOf(scene: Scene, ctx: BenchCtx): { given: Given[]; refs: BodyRef[]; follow: ((t: number) => [number, number]) | null } {
  const given = (scene.bodies ?? []).map(b => givenOf(b, ctx)), refs: BodyRef[] = [];
  const nav = new FlatNav(ctx.origin, scene.water), seconds = Math.max(...(scene.film ? [scene.film.seconds] : scene.times ?? [0]));
  let follow: ((t: number) => [number, number]) | null = null;
  const mode = typeof scene.follow === 'string' ? scene.follow : undefined;
  for (const h of scene.herds ?? []) {
    const g = groupOf(h, nav, ctx.origin, ctx.map.cell_m, seconds);
    for (let rank = 0; rank < h.members; rank++) refs.push({ group: g, rank });
    follow ??= mode === 'herd' ? t => g.middleAt(ctx.clockS + t) : mode === 'herd-mid' ? () => g.middleAt(ctx.clockS + seconds / 2) : null;
  }
  return { given, refs, follow };
}

/** The scene's bodies as a source of the sprite layer. */
class SceneSource implements LiveSource {
  readonly version = 1;
  private readonly dead: DeadKey = { p0: [0, 0], v: [0, 0], t0: 0, t1: 0, angle: 0, turn: 0, animal: 0, lengthM: 0, cause: 0, decay: 0, bornS: 0, draw: 0, z0: 0, vz: 0, roll: 0, leaf: null };
  constructor(private ctx: BenchCtx, private given: Given[], private refs: BodyRef[]) {}

  list(_box: LiveBox, lod: Lod, nowS: number, out: LiveItem[]): void {
    this.given.forEach((g, i) => addItem(out, i, ('key' in g ? g.key.lengthM : g.body.len) / lod.mpp));
    this.refs.forEach((r, i) => addItem(out, GIVEN_IDS + i, r.group.keyOf(r.rank, nowS).lengthM / lod.mpp));
  }

  keyOf(id: number, nowS: number, out: Float32Array): number {
    const g = id < GIVEN_IDS ? this.given[id] : null, cellM = this.ctx.map.cell_m;
    if (!g) { const r = this.refs[id - GIVEN_IDS]; return packMotion(out, r.group.keyOf(r.rank, nowS), cellM, nowS); }
    return 'key' in g ? packMotion(out, g.key, cellM, nowS) : bodyKey(g.body, { now: nowS * 1000, rate: 1, nowS, worldS: 0, cellM }, this.dead, out);
  }
}

/** The bench's view of the map for the sprite layer: the whole of it, flat and dry, the bodies showing fully. */
export class BenchHost implements SpriteHost {
  private readonly ctx: BenchCtx;
  constructor(ctx: BenchCtx) { this.ctx = ctx; }

  frame(f: LiveFrame): SpriteView | null {
    const { gpu } = f, ctx = this.ctx, sprites = ctx.animals.texture(gpu), cells = ctx.animals.lookup(gpu), v = sprites && cells && herdView(f, ctx.map, groundDetail(gpu), sprites, cells);
    if (!v) return null;
    const side = ctx.map.cell_m;
    return { herd: v, laws: flatLand(gpu, ctx.map), meta: ctx.map, slope: 1, alpha: 1, nowS: f.moment.ms / 1000, worldS: 0, box: [0, 0, ctx.map.w * side, ctx.map.h * side] };
  }
  need(): LiveNeed { return STILL; }
  unread(): boolean { return false; }
}

/** A sprite layer over flat ground that draws `sources`; the camera follows `follow` where the scene asks. */
export class Members implements BenchLive {
  readonly name = 'animals' as const;
  private readonly layer: SpriteLayer;
  constructor(ctx: BenchCtx, sources: LiveSource[], private follow: ((t: number) => [number, number]) | null, realtime = false) {
    // A still can jump many seconds. Finish the keys due at that time before reading it back.
    this.layer = new SpriteLayer(sources, TOUCH_SCREEN, new BenchHost(ctx), ctx.animals, realtime ? undefined : Infinity);
    // A live frame can have time to make only part of the initial list.
    if (realtime) this.ready = () => this.layer.told === 0;
  }

  readonly ready?: () => boolean;
  follows(t: number): [number, number] | null { return this.follow ? this.follow(t) : null; }
  drop(): void { /* the layer's table goes with the page */ }
  frame(f: LiveFrame): LiveNeed { return this.layer.frame(f); }
  draw(p: Pass, f: LiveFrame, trees: Texture): void { this.layer.draw(p, f, trees); }
  async notes(): Promise<string | null> { return `bodies: ${this.layer.live} rows, ${this.layer.told} keys made and ${this.layer.sent} bytes sent in the last frame`; }
}

export const members: BenchLayer = {
  name: 'members',
  programs: ['members', 'lying', 'thrown', 'tree_leaves'],
  fill(scene, ctx) {
    if (!scene.bodies?.length && !scene.herds?.length && !scene.people) return null;
    const { given, refs, follow } = bodiesOf(scene, ctx);
    const sources: LiveSource[] = [];
    if (given.length || refs.length) sources.push(new SceneSource(ctx, given, refs));
    if (scene.people) sources.push(peopleSource(scene.people, ctx, scene.squares ?? 4));
    return new Members(ctx, sources, follow, scene.realtime);
  },
};
