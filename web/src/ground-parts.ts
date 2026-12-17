// The parts of the ground program a plate holds (web/shaders/land.wgsl `part`, `variant`): the program is made in variants, each leaving some parts out
// (`ew-shade`: a part's files replaced by its neutral twins), and a plate is drawn with the variant that leaves out the most of the parts it does not hold. A
// part is neutral wherever the plate does not hold it, so a variant draws the same bytes as the whole program; the choice is the card's speed alone.
import { type Gpu, programs } from './gpu';

/** The ground program, whole, and the parts of it a variant may leave out: the channels (a point the draw makes may lie within a channel's reach of its line: `GroundTiles.channelNear`) and the liquid (a tile holds a pond, or a flood stands: `GroundTiles.ponded`, `LandFlows.flooded`). */
export const GROUND = 'land';
export const PARTS = ['rivers', 'liquid'] as const;
export type Part = typeof PARTS[number];

/** The variants of the ground program, as the shaders made them (not the whole program itself). */
export function groundVariants(): string[] { return Object.entries(programs()).filter(([name, p]) => p.of === GROUND && name !== GROUND).map(([name]) => name); }

/** The program to draw ground that holds the parts `needs` with: of the whole program and the variants made on `gpu`, the one that leaves out the most parts none of which is needed. */
export function groundProgram(gpu: Gpu, needs: readonly Part[]): string {
  let best = GROUND, most = 0;
  for (const name of groundVariants()) {
    const left = programs()[name].without;
    if (left.length > most && !left.some(p => (needs as readonly string[]).includes(p)) && gpu.ready(name)) { best = name; most = left.length; }
  }
  return best;
}
