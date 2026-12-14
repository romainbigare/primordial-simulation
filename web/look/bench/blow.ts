// The small god tools' layer of the bench (blow.wgsl): the page's own `BrushBlow` (src/brush-blow.ts) given the scene's boots, gusts and rains of soil, each from its
// own start, drawn over the still ground at the real time the bench holds the page's clock at. The effects' canvas of the page gives `BrushBlow` a `BrushFrame`;
// the bench gives it one of its own from the live frame (the same corner, origin, metres a pixel and places).
import type { BrushFrame } from '../../src/brush-overlay';
import { BrushBlow, type BlowSpec } from '../../src/brush-blow';
import type { HeldGpu, Pass } from '../../src/gpu';
import type { LiveFrame, LiveNeed } from '../../src/live-pass';
import type { BenchCtx, BenchLayer, BenchLive } from './layers';
import { STILL } from './layers';
import type { BlowItemScene, Scene } from './scene';

/** The draws' origin is a whole multiple of this, m (brush-overlay.ts). */
const ORIGIN_M = 1024;

/** The items of `list` that show at `t` s from the scene's start, each with its age and its place in m from the map's corner. */
function shown<T extends BlowItemScene>(list: T[] | undefined, t: number, lifeS: (i: T) => number, ctx: BenchCtx): (T & { age: number; at: [number, number] })[] {
  return (list ?? []).filter(i => t >= (i.t0 ?? 0) && t < (i.t0 ?? 0) + lifeS(i)).map(i => ({ ...i, age: t - (i.t0 ?? 0), at: [ctx.origin[0] + i.at[0], ctx.origin[1] + i.at[1]] }));
}

class BenchBlow implements BenchLive {
  private effect = new BrushBlow();
  constructor(private scene: Scene, private ctx: BenchCtx) { this.effect.open(ctx.gpu as HeldGpu); }

  frame(): LiveNeed { return STILL; }

  /** The scene's blows at the page's real time: the spec `BrushBlow` draws. */
  private spec(t: number): BlowSpec {
    const b = this.scene.blow!, ctx = this.ctx;
    return {
      boots: shown(b.boots, t, i => i.lifeS ?? 1.5, ctx).map(i => ({ at: i.at, sizeM: i.sizeM ?? 30, turn: i.turn ?? 0, fallS: 0.32, age: i.age, lifeS: i.lifeS ?? 1.5, seed: i.seed ?? 1 })),
      gusts: shown(b.gusts, t, i => i.lifeS ?? 3.2, ctx).map(i => ({ at: i.at, angle: i.angle ?? 0, sweepM: i.sweepM ?? 40, widthM: i.widthM ?? 7, throwM: i.throwM ?? 100, age: i.age, seed: i.seed ?? 1 })),
      clods: shown(b.clods, t, i => i.lifeS ?? 3, ctx).map(i => ({ at: i.at, halfWidthM: i.halfWidthM ?? 5.5, halfM: i.halfM ?? 15, angle: i.angle ?? 0, throwM: i.throwM ?? 0, age: i.age, lifeS: i.lifeS ?? 3, seed: i.seed ?? 1 })),
      aim: null,
    };
  }

  draw(pass: Pass, f: LiveFrame): void {
    const cellM = f.map.cellM, mpp = cellM / (f.s * f.d), t = f.moment.ms / 1000 - this.ctx.clockS;
    const corner: [number, number] = [(-f.ox / f.s) * cellM, (-f.oy / f.s) * cellM];
    const origin: [number, number] = [Math.floor(corner[0] / ORIGIN_M) * ORIGIN_M, Math.floor(corner[1] / ORIGIN_M) * ORIGIN_M];
    const frame = { W: Math.round(f.w * f.d), H: Math.round(f.h * f.d), dpr: f.d, mpp, corner, origin, now: f.moment.ms, squareM: cellM, at: (p: [number, number]) => [p[0] - origin[0], p[1] - origin[1]] };
    this.effect.draw(pass, frame as unknown as BrushFrame, this.spec(t));
  }

  ready(): boolean { return this.effect.loaded(); }
  drop(): void {}
}

export const blow: BenchLayer = {
  name: 'blow',
  programs: ['blow'],
  fill(scene, ctx) { return scene.blow ? new BenchBlow(scene, ctx) : null; },
};
