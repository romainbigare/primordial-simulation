// The Meteor shower's layer of the bench (meteor_*.wgsl, cloud.wgsl): the page's own `MeteorLayer` (src/air-meteor.ts) given the
// scene's landings (each aged by the picture's time) and bodies falling, over the still ground; no ground window (the shock
// reads flat dry ground).
import { MeteorLayer, type MeteorSpec } from '../../src/air-meteor';
import { AirGround } from '../../src/air-frame';
import type { Pass, Texture } from '../../src/gpu';
import type { LiveFrame, LiveNeed } from '../../src/live-pass';
import type { BenchCtx, BenchLayer, BenchLive } from './layers';
import type { Scene } from './scene';

class BenchShower implements BenchLive {
  readonly name = 'meteor';
  private t = 0;
  private layer = new MeteorLayer(() => this.spec(this.t), () => false, new AirGround(() => null));
  constructor(private scene: Scene, private ctx: BenchCtx) {}

  frame(f: LiveFrame): LiveNeed {
    this.t = f.moment.ms / 1000 - this.ctx.clockS;
    // (The layer's noise drifts by the page's time: the picture's own stands in for it, so two runs draw alike.)
    const now = performance.now;
    performance.now = () => this.t * 1000;
    const need = this.layer.frame(f);
    performance.now = now;
    return need;
  }

  private spec(t: number): MeteorSpec {
    const s = this.scene.shower!, at = (p: [number, number]): [number, number] => [this.ctx.origin[0] + p[0], this.ctx.origin[1] + p[1]];
    return {
      falling: (s.falling ?? []).map((b, i) => ({ head: at(b.head), headM: b.headM, done: b.done, top: at(b.top), fallS: b.fallS ?? 1.3, seed: b.seed ?? i + 1, under: at(b.under), underTop: at(b.underTop) })),
      landed: (s.landed ?? []).map((h, i) => ({ at: at(h.at), craterM: h.craterM, age: h.age + t, wet: h.wet ?? false, strong: h.strong ?? 1, seed: h.seed ?? i + 1 })),
      wind: s.wind ?? [5, 2],
    };
  }

  draw(pass: Pass, f: LiveFrame, trees: Texture): void { this.layer.draw(pass, f, trees); }
  above(pass: Pass, f: LiveFrame, trees: Texture): void { this.layer.above(pass, f, trees); }
}

export const shower: BenchLayer = {
  name: 'meteor',
  programs: ['meteor_shock', 'meteor_splash', 'meteor_glow', 'meteor_fall', 'cloud', 'soft'],
  fill(scene, ctx) { return scene.shower ? new BenchShower(scene, ctx) : null; },
};
