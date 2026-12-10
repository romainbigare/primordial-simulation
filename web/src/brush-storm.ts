// The storm of the Flood tool over the map (shaders/storm.wgsl, storm.ts): its cloud, rain and lightning drawn by the GPU
// over the map by the effects' canvas (brush-overlay.ts) while the brush is held and the storm drifts away (what the rain
// floods is the Flood look's, the core's own water).
import { Pass, Uniforms } from './gpu';
import { TIME_WRAP_S, type BrushEffect, type BrushFrame } from './brush-overlay';
import { BIND } from './layout';

/** What the storm shows (storm.ts `Storm.spec`), places in m from the map's corner: the cell's middle and radius, how far
 * the cloud has grown, how hard it rains, how far it has come apart and how thin it is (0..1), the gust (0..1), the wind (m/s
 * east and south), its own number, and its bolts (where each strikes, how brightly it shines, its own number; where it leaves
 * the cloud, its height, and whether it stays in the cloud). */
export interface StormSpec {
  at: [number, number]; radiusM: number; grow: number; rain: number; decay: number; thin: number; gust: number; wind: [number, number]; seed: number;
  bolts: { to: [number, number]; power: number; seed: number; from: [number, number]; z: number; cloud: boolean }[];
}

/** The most bolts the program draws (storm.wgsl `Storm.to`). */
const BOLTS_MOST = 4;

export class BrushStorm implements BrushEffect<StormSpec> {
  programs = ['storm'];

  shows(): boolean { return true; }

  draw(pass: Pass, f: BrushFrame, spec: StormSpec): void {
    const { origin, corner, H, mpp } = f, bolts = spec.bolts.slice(-BOLTS_MOST);
    const at = (p: [number, number]) => f.at(p);
    const u = new Uniforms(5 + 2 * BOLTS_MOST + 1)
      .vec4(origin[0], origin[1], mpp, (f.now / 1000) % TIME_WRAP_S)
      .vec4(corner[0] - origin[0], corner[1] - origin[1], bolts.length, H * mpp)
      .vec4(...at(spec.at), spec.radiusM, spec.seed)
      .vec4(spec.grow, spec.rain, spec.decay, spec.gust)
      .vec4(...spec.wind, f.dpr, spec.thin);
    for (let k = 0; k < BOLTS_MOST; k++) { const b = bolts[k]; u.vec4(...(b ? [...at(b.to), b.power, b.seed] : [])); }
    for (let k = 0; k < BOLTS_MOST; k++) { const b = bolts[k]; u.vec4(...(b ? [...at(b.from), b.z, b.cloud ? 1 : 0] : [])); }
    u.vec4(...f.groundWindow().rect);
    pass.draw('storm', { rect: [0, 0, f.W, f.H], binds: { [BIND.storm]: u.buffer, [BIND.fineTex]: f.groundWindow().texture } }, true);
  }
}
