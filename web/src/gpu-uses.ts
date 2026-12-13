// How each program of the page is drawn: into what, and with or without blending. The card finishes a program's state for a target at its first draw, so a
// program made ahead is drawn once for each of these (`WebGl2.firstDraw`, `warmCanvas`), and for no other. A way of drawing that is not here is made at its first
// real draw, which may fall in a gesture; one that is here and never drawn costs a first draw for nothing.
import type { Format } from './gpu';

/** One way a program is drawn: into the canvas (`to`), or into `n` textures of format `to` at once, over what is there (`blend`) or replacing it. */
export interface Use { to: Format | 'canvas'; n: number; blend: boolean }

const into = (n: number, blend = false): Use => ({ to: 'rgba8unorm', n, blend });
const canvas = (blend: boolean): Use => ({ to: 'canvas', n: 1, blend });

/** The ways each program (web/shaders/<name>.wgsl) is drawn, where the page draws it. */
export const USES: Record<string, Use[]> = {
  // The plate's ground: its colour layer, and beside it the water's two numbers where it has moving water (map-drawing.ts, plate-draw.ts).
  backdrop: [into(1)], earth: [into(1)], land: [into(1), into(3)],
  // The plants: the marks' four words at once, the cells they reach, and the cover over the ground with the trees' depth, and the water's numbers where it has any (textures.ts, live-pass.ts).
  marks: [into(4)], reach: [into(1)], cover: [into(2, true), into(3, true)],
  // The plates on the screen, over the open sea or, in a world change's fade, over what is drawn (plate-compose.ts); their trees' depth.
  plates: [canvas(false), canvas(true)], plate_trees: [into(1)],
  // The live layers over the screen (live-pass.ts) and the tools' effects over it (brush-overlay.ts).
  members: [canvas(true)], lines: [canvas(true)], signs: [canvas(true)], flames: [canvas(true)], moving_flood: [canvas(true)],
  brushfire: [canvas(true)], meteor: [canvas(true)], storm: [canvas(true)], wave: [canvas(true)],
  cloud: [{ to: 'rgba8unorm-srgb', n: 1, blend: true }],
  // A texel read once (`HeldGpu.touch`), the animals' light (beat.ts), the smoke, the readbacks (map-readback.ts).
  plate_copy: [into(1)], touch_layers: [into(1)], still: [into(1)], smoke: [into(1)], class: [into(1)], shore: [into(1)],
};

/** The uses of program `name`. */
export function usesOf(name: string): Use[] {
  const uses = USES[name];
  if (!uses) throw new Error(`gpu: ${name}: no use is declared (gpu-uses.ts)`);
  return uses;
}
