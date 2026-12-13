// The ground the animals' program reads (lib/land.wgsl), made flat: the bindings of a live map that has no tile yet, so the program's own rule
// for ground before any tile came holds (lib/land_cells.wgsl `flat_ground`: the cells' mean heights, flat, dry, no liquid). Nothing is made up
// but the bindings' contents: every texture the program reads is a zero texture, the tiles' page names no layer, the table holds heights of 0.
import { Draw, Gpu, Texture, Uniforms } from '../../src/gpu';
import { BIND, TABLE_PLANES } from '../../src/layout';
import type { HerdMap } from '../../src/herd-view';
import { shadowRun } from '../../src/sun';

/** The four-wide members of the ground's uniforms (lib/land.wgsl `Land`). */
const LAND_VEC4S = 10;
/** The sun's height over the bench's ground, radians: a winter noon at a mid-high latitude, as the shadows of the live layer's animals were drawn. */
const WINTER_SUN = Math.PI / 12;
/** The layers of the tiles' atlas and areas the zero arrays hold (more than one makes an array texture). */
const ARRAY_LAYERS = 2;
/** The tiles' page: its first row holds the window and the coarsest depth, the rows after it the layer of each tile (a layer under 0 names none). */
const PAGE_ROWS = [[0, 0, 0, 0, 1, 1, 1, 0], [-1, -1, 0, 0, -1, -1, 0, 0]];

/** One texture of the ground of `gpu`, zero (or `texels`, four numbers a texel, rows top first), `w` x `h`, `layers` deep. */
function zero(gpu: Gpu, label: string, w: number, h: number, layers = 1, texels?: number[][]): Texture {
  const t = gpu.texture(label, w, h, 'rgba32float', layers);
  gpu.write(t, texels ? new Float32Array(texels.flat()) : new Float32Array(4 * w * h * layers));
  return t;
}

/** The bindings made for each GPU: the ground is the same in every scene. */
const kept = new WeakMap<Gpu, Draw['binds']>();

/** The bindings of lib/land.wgsl on `gpu` for flat ground under map `map`, the clock held at its latest frame (made once for a GPU). */
export function flatLand(gpu: Gpu, map: HerdMap): Draw['binds'] {
  const held = kept.get(gpu);
  if (held) return held;
  const uniforms = new Uniforms(LAND_VEC4S).vec4(map.cell_m, map.w, map.h, 0).vec4(1, 0, 0, 1).vec4(0, 1, 0, 0).vec4().vec4().vec4(1, 1, 0, 0).vec4(1, 1, 1, 0)
    .vec4().vec4(1, 0, 0, TABLE_PLANES).vec4(shadowRun(WINTER_SUN));
  const binds = {
    [BIND.land]: uniforms.buffer, [BIND.atlas]: zero(gpu, 'bench atlas', 1, 1, ARRAY_LAYERS), [BIND.areas]: zero(gpu, 'bench areas', 1, 1, ARRAY_LAYERS),
    [BIND.pages]: zero(gpu, 'bench pages', PAGE_ROWS[0].length / 4, PAGE_ROWS.length, 1, PAGE_ROWS), [BIND.tileOf]: zero(gpu, 'bench tiles', 1, 2),
    [BIND.table]: zero(gpu, 'bench table', map.w, 2 * TABLE_PLANES * map.h), [BIND.rockField]: zero(gpu, 'bench rock', 1, 1),
    [BIND.flows]: zero(gpu, 'bench flows', 1, 1), [BIND.floodTex]: zero(gpu, 'bench floods', 1, 1),
  };
  kept.set(gpu, binds);
  return binds;
}
