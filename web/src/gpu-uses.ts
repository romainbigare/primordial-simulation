// How each program of the page is drawn: into what, and with or without blending. The card finishes a program's state for a target at its first draw, so a
// program made ahead is drawn once for each of these (`WebGl2.firstDraw`, `warmCanvas`), and for no other. A way of drawing that is not here is made at its first
// real draw, which may fall in a gesture; one that is here and never drawn costs a first draw for nothing.
import type { Blend, Format, Target } from './gpu';

declare const PAGE_BUILD: string;

/** One way a program is drawn: into the canvas (`to`), or into `n` textures of format `to` at once, over what is there or keeping the greater (`blend`), or replacing it. */
export interface Use { to: Format | 'canvas'; n: number; blend: Blend }

const into = (n: number, blend = false): Use => ({ to: 'rgba8unorm', n, blend });
const canvas = (blend: boolean): Use => ({ to: 'canvas', n: 1, blend });
const darkest: Use = { to: 'rg8unorm', n: 1, blend: 'max' };

/** The ways each program (web/shaders/<name>.wgsl) is drawn, where the page draws it. */
export const USES: Record<string, Use[]> = {
  // The plate's ground: its colour layer, and beside it the water's two numbers where it has moving water, and the ground's snow (map-drawing.ts, plate-draw.ts).
  backdrop: [into(1)], earth: [into(1)], land: [into(4)],
  // The plants: the marks' four words at once, the cells they reach, and the transparent cover with the trees' depth (textures.ts, live-pass.ts).
  marks: [into(4)], reach: [into(1)], cover: [into(2, true)],
  // The plants of the trees' lattice a tool takes up, read back (trees-query.ts).
  trees_query: [into(1)],
  // The plates on the screen, over the open sea or, in a world change's fade, over what is drawn, or into the picture read back (plate-compose.ts, map-readback.ts); their trees' depth.
  ridges: [canvas(false), into(1)], plates: [canvas(false), canvas(true), into(1), into(1, true)], overhead: [canvas(true), into(1, true)], snow_ramp: [into(1)], fall_noise: [into(1)], cloud_light: [into(1)], plate_trees: [into(1)],
  // The live layers over the screen (live-pass.ts), the tools' effects among them.
  members: [canvas(true), into(1, true)], lying: [canvas(true), into(1, true)], thrown: [canvas(true), into(1, true)], tree_leaves: [canvas(true), into(1, true)], interactions: [canvas(true), into(1, true)], lines: [canvas(true), into(1, true)], signs: [canvas(true)], fire_ground: [canvas(true), into(1, true)], fire_flames: [canvas(true), into(1, true)], soft: [canvas(true), into(1, true)], moving_flood: [canvas(true), into(1, true)], logs: [canvas(true), into(1, true)],
  brushfire: [canvas(true), into(1, true)], meteor_shock: [canvas(true), into(1, true)], meteor_splash: [canvas(true), into(1, true)], meteor_glow: [canvas(true), into(1, true)], meteor_fall: [canvas(true), into(1, true)], storm: [canvas(true), into(1, true)], wave: [canvas(true), into(1, true)], // (The shadows of Stomp and Flick go into one picture, the darkest of what casts at each pixel, which `blow_shadow` lays.)
  blow_boot_shadow: [darkest], blow_soil_shadow: [darkest], blow_shadow: [canvas(true), into(1, true)], blow_boot: [canvas(true), into(1, true)], blow_soil: [canvas(true), into(1, true)], blow_dust: [canvas(true), into(1, true)], blow_leaves: [canvas(true), into(1, true)],
  // What lies soft over the screen, drawn over one another into the soft picture (soft-target.ts).
  cloud: [into(1, true)], stormcloud: [into(1, true)], fire_smoke: [into(1, true)],
  // A texel read once (`HeldGpu.touch`), the smoke's column, the readbacks (map-readback.ts).
  plate_copy: [into(1)], touch_layers: [into(1)], smoke: [into(1)], class: [into(1)], shore: [into(1)],
};

declare const SHADERS: Record<string, { of: string }> | undefined;

/** The uses of program `name`: its own, or those of the program it is a variant of (web/shaders/land.wgsl `variant`). */
export function usesOf(name: string): Use[] {
  const uses = USES[name] ?? USES[(typeof SHADERS === 'undefined' ? undefined : SHADERS[name]?.of) ?? name];
  if (!uses) throw new Error(`gpu: ${name}: no use is declared (gpu-uses.ts)`);
  return uses;
}

/** The ways a draw was made that no use of its program declares, told once each (`checkDraw`). */
const undeclaredTold = new Set<string>();

/** Check that a draw of program `name` into `target` (null: the canvas; a list: the targets at once, a null in it a target let go), with or without `blend`, is a way `USES` declares: the
 * source of what `firstDraw` and `warmCanvas` make ahead. Returns the use's name. So a way drawn that is not declared would be made at its first real draw, which may fall in a gesture. In a development
 * build (and in a test) an undeclared way throws; in a build for the page it is told once (`reportError`) and drawn. */
export function checkDraw(name: string, target: Target | (Target | null)[] | null, blend: Blend): string {
  const all = Array.isArray(target) ? target : [target], first = all.find(t => t !== null) ?? null;
  const to = first === null ? 'canvas' : ('of' in first ? first.of : first).format, n = all.length;
  const use = `${name} ${n === 1 ? '' : `${n}x`}${to}${blend === 'max' ? ' max' : blend ? ' blend' : ''}`;
  if (usesOf(name).some(u => u.to === to && u.n === n && u.blend === blend)) return use;
  const message = `gpu: ${name} is drawn into ${n === 1 ? '' : `${n} targets of `}${to} ${blend === 'max' ? 'with max' : blend ? 'with' : 'without'} blending, which gpu-uses.ts does not declare`;
  if (typeof PAGE_BUILD === 'undefined' || PAGE_BUILD.startsWith('dev')) throw new Error(message);
  if (!undeclaredTold.has(message)) { undeclaredTold.add(message); reportError(new Error(message)); }
  return use;
}
