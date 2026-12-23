// The fire's layer of the bench (fire_*.wgsl, smoke.wgsl): the page's own `Flames` (src/flames.ts) over a made-up map of
// squares: the scene's squares alight this month (`flames`) and its burns of god mode (`burns`), as the core would tell them.
// The ground it stands on is a blank one (flat, dry): the fire reads only whether liquid stands.
import { Fire, type FirePlanes } from '../../src/fire';
import { Flames } from '../../src/flames';
import { scene as sceneClock } from '../../src/scene-clock';
import type { Land } from '../../src/land';
import type { Draw, Gpu, Pass, Texture } from '../../src/gpu';
import { BIND } from '../../src/layout';
import type { LiveFrame, LiveNeed } from '../../src/live-pass';
import type { BenchCtx, BenchLayer, BenchLive } from './layers';
import type { FireScene, Scene } from './scene';

/** The share of a square's land a made-up burn takes, and the flames' length where the scene gives none, m (a grass fire's). */
const BURNT_SHARE = 0.5, FLAME_M = 3;
/** Bytes of each blank uniform block: more than any the fire's programs hold. */
const UNIFORM_BYTES = 4096;

/** A blank ground: each uniform and texture the fire's programs read of it (by their own bindings), all zero. The fire's own
 * bindings, the view's and the noise's come over it. */
function blankLand(gpu: Gpu): Land {
  const flat = gpu.texture('bench land', 1, 1, 'rgba8unorm'), array = gpu.texture('bench land', 1, 1, 'rgba8unorm', 2), binds: Draw['binds'] = {};
  const skipped: number[] = [BIND.draw, BIND.noiseGradients, BIND.treesTex];
  type Program = { fragment: string; binds: Record<string, { uniform?: [number, number]; texture?: [number, number]; sampler?: [number, number] }> };
  const shaders = (globalThis as unknown as { SHADERS: Record<string, Program> }).SHADERS;
  for (const name of ['fire_ground', 'fire_flames', 'fire_smoke']) for (const [glName, b] of Object.entries(shaders[name].binds)) {
    const n = (b.uniform ?? b.texture)![1];
    if (skipped.includes(n)) continue;
    binds[n] = b.uniform ? new ArrayBuffer(UNIFORM_BYTES) : new RegExp(`sampler2DArray\\s+${glName}\\b`).test(shaders[name].fragment) ? array : flat;
    if (b.sampler) binds[b.sampler[1]] = 'smooth';
  }
  return { screen: {}, lawBinds: () => binds } as unknown as Land;
}

/** The planes of the fire's layers on a `w` x `h` map with the flames of `alight` (square x, y). */
function planes(scene: FireScene): FirePlanes {
  const n = scene.w * scene.h, flameM = scene.flameM ?? FLAME_M, p = Object.fromEntries(['last', 'crown', 'age', 'flame', 'length', 'ash', 'gustEast', 'gustSouth', 'air', 'east', 'north', 'cured', 'wet'].map(k => [k, new Float32Array(n)])) as unknown as FirePlanes;
  p.age.fill(100); p.gustEast.fill(scene.wind?.[0] ?? 4); p.gustSouth.fill(scene.wind?.[1] ?? 1); p.east.fill(scene.wind?.[0] ?? 4); p.north.fill(-(scene.wind?.[1] ?? 1));
  for (const [x, y] of scene.flames ?? []) { const i = y * scene.w + x; p.flame[i] = 0.2; p.length[i] = flameM; p.air[i] = 1; }
  for (const b of scene.burns ?? []) for (const [x, y] of b.squares) { const i = y * scene.w + x; p.last[i] = BURNT_SHARE; p.age[i] = 0; p.length[i] = flameM; p.crown[i] = 0.5; }
  return p;
}

class BenchFire implements BenchLive {
  readonly name = 'fire';
  private fire = new Fire();
  private flames: Flames;
  /** The scene time the burns play by, ms: the picture's time from the scene's start. */
  private now = 0;
  constructor(scene: Scene, private ctx: BenchCtx) {
    sceneClock.ms = () => this.now;
    const s = scene.fire!, p = planes(s);
    this.fire.put(s.w, s.h, s.cellM, p, 24, 0);
    for (const b of s.burns ?? []) {
      const reached = new Uint8Array(s.w * s.h);
      for (const [x, y] of b.squares) reached[y * s.w + x] = 1;
      this.fire.hold();
      this.fire.play(reached, [b.seeds[0][0] / s.cellM, b.seeds[0][1] / s.cellM], b.seeds, b.hotM ?? 0);
    }
    this.flames = new Flames(this.fire, () => ({}));
    this.flames.land = blankLand(ctx.gpu);
  }

  frame(f: LiveFrame): LiveNeed {
    this.now = f.moment.ms - this.ctx.clockS * 1000;
    this.fire.step();
    return this.flames.frame(f);
  }
  draw(pass: Pass, f: LiveFrame, trees: Texture): void { this.flames.draw(pass, f, trees); }
  above(pass: Pass, f: LiveFrame, trees: Texture): void { this.flames.above(pass, f, trees); }
  ready(): boolean { return true; }
}

export const fire: BenchLayer = {
  name: 'fire',
  programs: ['smoke', 'fire_ground', 'fire_smoke', 'fire_flames', 'soft'],
  fill(scene, ctx) { return scene.fire ? new BenchFire(scene, ctx) : null; },
};
