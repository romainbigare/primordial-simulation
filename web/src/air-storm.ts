// The Flood tool's storm, a layer of the live layer (live-pass.ts): its rain, mist and lightning at the screen's pixels
// (shaders/storm.wgsl), and over them its cloud and the cloud's shadow in the soft picture (stormcloud.wgsl,
// soft-target.ts). What the rain floods is the flood layer's, the core's own water.
import { Draw, Gpu, Pass, Texture, Uniforms, notMade } from './gpu';
import { BIND } from './layout';
import { AirFrame, AirGround, Box, boxAround, joinedBox } from './air-frame';
import type { LiveFrame, LiveLayer, LiveNeed } from './live-pass';

/** What the storm shows (tool-specs.ts `stormSpec`), places in m from the map's corner: the cell's middle and radius, how far
 * the cloud has grown, how hard it rains, how far it has come apart and how thin it is (0..1), the gust (0..1), the wind (m/s
 * east and south), its own number, and its bolts (where each strikes, how brightly it shines, its own number; where it leaves
 * the cloud, its height, and whether it stays in the cloud). */
export interface StormSpec {
  at: [number, number]; radiusM: number; grow: number; rain: number; decay: number; thin: number; gust: number; wind: [number, number]; seed: number;
  bolts: { to: [number, number]; power: number; seed: number; from: [number, number]; z: number; cloud: boolean }[];
}

/** The most bolts the programs draw (lib/storm_cell.wgsl `Storm.to`). */
const BOLTS_MOST = 4;
/** In the brush's radii: how far to each side of the cell's middle and below it the rain reaches, how far above it (the
 * rain stands up the screen, leaning with the wind), how far a bolt's flash lights the ground about its strike, and how
 * far the cloud and its shadow reach (lib/storm_cloud.wgsl). */
const RAIN_SIDE = 1.8, RAIN_UP = 2.6, FLASH_RADII = 4, CLOUD_RADII = 11;

/** The box of the rain and of the lightning. */
function rainBox(spec: StormSpec): Box {
  const [x, y] = spec.at, r = spec.radiusM;
  const boxes: Box[] = [[x - RAIN_SIDE * r, y - RAIN_UP * r, x + RAIN_SIDE * r, y + RAIN_SIDE * r]];
  for (const b of spec.bolts) boxes.push(boxAround(b.to, FLASH_RADII * r), boxAround([b.from[0], b.from[1] - b.z], 0.6 * r));
  return joinedBox(boxes)!;
}

export class StormLayer implements LiveLayer {
  readonly name = 'storm';
  readonly effect = true;
  private readonly need: LiveNeed = { moves: false, nextMs: Infinity };
  private drawn: { rect: number[]; binds: Draw['binds'] } | null = null;

  /** `read`: the storm now (null: none); `coming`: whether it is still to show; `ground`: the ground window the drops
   * strike. */
  constructor(private read: (nowMs: number) => StormSpec | null, private coming: (nowMs: number) => boolean, private ground: AirGround) {}

  warm(gpu: Gpu): void { notMade(gpu, ['storm', 'stormcloud', 'soft', 'shore']); }

  frame(f: LiveFrame): LiveNeed {
    this.drawn = null;
    const a = new AirFrame(f), spec = this.read(a.nowMs);
    let shown = false;
    if (spec) {
      const cloud = a.rect(boxAround(spec.at, CLOUD_RADII * spec.radiusM)), rain = a.rect(rainBox(spec));
      if (cloud || rain) {
        const ground = this.ground.read(f.gpu, a);
        if (cloud) f.soft.add('stormcloud', cloud, { [BIND.storm]: this.uniforms(f, a, spec, a.mpp * f.soft.px, ground.rect) });
        if (rain) {
          const missing = notMade(f.gpu, ['storm']);
          f.waiting.push(...missing);
          if (!missing.length) this.drawn = { rect: rain, binds: { ...f.binds, [BIND.storm]: this.uniforms(f, a, spec, a.mpp, ground.rect), [BIND.fineTex]: ground.texture } };
        }
        shown = true;
      }
    }
    this.need.moves = shown || this.coming(a.nowMs);
    this.need.trees = this.drawn !== null;
    return this.need;
  }

  draw(p: Pass, f: LiveFrame, trees: Texture): void {
    if (this.drawn) p.draw('storm', { rect: this.drawn.rect, binds: { ...this.drawn.binds, ...f.soft.binds(f.gpu), [BIND.treesTex]: trees } }, true);
  }

  /** The storm as the programs read it, its pixels `m` metres across. */
  private uniforms(f: LiveFrame, a: AirFrame, spec: StormSpec, m: number, ground: number[]): ArrayBuffer {
    const { origin, corner } = a, bolts = spec.bolts.slice(-BOLTS_MOST), at = (p: [number, number]) => a.at(p);
    const u = new Uniforms(5 + 2 * BOLTS_MOST + 2)
      .vec4(origin[0], origin[1], m, a.timeS)
      .vec4(corner[0] - origin[0], corner[1] - origin[1], bolts.length, a.viewM)
      .vec4(...at(spec.at), spec.radiusM, spec.seed)
      .vec4(spec.grow, spec.rain, spec.decay, spec.gust)
      .vec4(...spec.wind, f.d, spec.thin);
    for (let k = 0; k < BOLTS_MOST; k++) { const b = bolts[k]; u.vec4(...(b ? [...at(b.to), b.power, b.seed] : [])); }
    for (let k = 0; k < BOLTS_MOST; k++) { const b = bolts[k]; u.vec4(...(b ? [...at(b.from), b.z, b.cloud ? 1 : 0] : [])); }
    return u.vec4(...ground).vec4(f.budget.march).buffer;
  }
}
