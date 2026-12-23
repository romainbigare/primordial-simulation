// The small god tools' layer of the bench (blow_*.wgsl): the page's own `BlowLayer` (src/air-blow.ts) given the scene's
// boots, gusts and rains of soil, each from its own start, drawn over the still ground at the real time the bench holds
// the page's clock at.
import { BlowLayer, type BlowSpec } from '../../src/air-blow';
import type { Pass, Texture } from '../../src/gpu';
import type { LiveFrame, LiveNeed } from '../../src/live-pass';
import type { BenchCtx, BenchLayer, BenchLive } from './layers';
import type { BlowItemScene, Scene } from './scene';

/** The items of `list` that show at `t` s from the scene's start, each with its age and its place in m from the map's corner. */
function shown<T extends BlowItemScene>(list: T[] | undefined, t: number, lifeS: (i: T) => number, ctx: BenchCtx): (T & { age: number; at: [number, number] })[] {
  return (list ?? []).filter(i => t >= (i.t0 ?? 0) && t < (i.t0 ?? 0) + lifeS(i)).map(i => ({ ...i, age: t - (i.t0 ?? 0), at: [ctx.origin[0] + i.at[0], ctx.origin[1] + i.at[1]] }));
}

class BenchBlow implements BenchLive {
  readonly name = 'blow';
  private t = 0;
  private layer = new BlowLayer(() => this.spec(this.t), () => false);
  constructor(private scene: Scene, private ctx: BenchCtx) { this.layer.warm(this.ctx.gpu); }

  frame(f: LiveFrame): LiveNeed {
    this.t = f.moment.ms / 1000 - this.ctx.clockS;
    return this.layer.frame(f);
  }

  /** The scene's blows at the page's real time: the spec `BlowLayer` draws. */
  private spec(t: number): BlowSpec {
    const b = this.scene.blow!, ctx = this.ctx;
    return {
      boots: shown(b.boots, t, i => i.lifeS ?? 1.5, ctx).map(i => ({ at: i.at, sizeM: i.sizeM ?? 30, turn: i.turn ?? 0, fallS: 0.32, age: i.age, lifeS: i.lifeS ?? 1.5, seed: i.seed ?? 1 })),
      gusts: shown(b.gusts, t, i => i.lifeS ?? 3.2, ctx).map(i => ({ at: i.at, angle: i.angle ?? 0, sweepM: i.sweepM ?? 40, widthM: i.widthM ?? 7, throwM: i.throwM ?? 100, age: i.age, seed: i.seed ?? 1 })),
      clods: shown(b.clods, t, i => i.lifeS ?? 3, ctx).map(i => ({ at: i.at, halfWidthM: i.halfWidthM ?? 5.5, halfM: i.halfM ?? 15, angle: i.angle ?? 0, throwM: i.throwM ?? 0, age: i.age, lifeS: i.lifeS ?? 3, seed: i.seed ?? 1 })),
      aim: b.aim ? { finger: b.aim.finger ?? false, at: [ctx.origin[0] + b.aim.at[0], ctx.origin[1] + b.aim.at[1]], sizeM: b.aim.sizeM ?? 30, turn: b.aim.turn ?? 0, angle: b.aim.angle ?? null, trackM: b.aim.trackM ?? 0 } : null,
    };
  }

  above(pass: Pass, f: LiveFrame, trees: Texture): void { this.layer.above(pass, f, trees); }

  ready(): boolean { return this.layer.loaded(); }
  drop(): void {}
}

export const blow: BenchLayer = {
  name: 'blow',
  programs: ['blow_boot_shadow', 'blow_soil_shadow', 'blow_shadow', 'blow_leaves', 'blow_dust', 'blow_soil', 'blow_boot'],
  fill(scene, ctx) { return scene.blow ? new BenchBlow(scene, ctx) : null; },
};
