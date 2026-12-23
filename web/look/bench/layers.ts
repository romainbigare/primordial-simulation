// The bench's layers: a small table of the live layer's programs, each given what the scene holds for it. A layer is `{ name, programs, fill }`:
// `fill(scene, ctx)` makes the page's own `LiveLayer` (live-pass.ts: `frame`, `draw`) from the scene's plain data, or none where the
// scene holds nothing for it. The bench draws the layers in the table's order, the first under the next, over the still background, by the page's
// own `LivePass`, each at the real time the bench holds the page's clock at (`between.hold`). To add a program, see web/look/README.md "The bench".
import type { AnimalStore } from '../../src/animal-store';
import type { Gpu } from '../../src/gpu';
import type { HerdMap } from '../../src/herd-view';
import type { LiveLayer, LiveNeed } from '../../src/live-pass';
import type { Scene } from './scene';
import { blow } from './blow';
import { fire } from './fire';
import { shower } from './shower';
import { gpuLayers } from './gpu-layers';
import { lines } from './lines';
import { members } from './members';
import { people } from './people';
import { plates } from './plates';
import { signs } from './signs';
import { treks } from './treks';

/** What a layer is made with: the bench's GPU, its map, the scene's origin on it (m), the real time the scene starts at (s), and the animals' sprites it draws. */
export interface BenchCtx { gpu: Gpu; map: HerdMap; origin: [number, number]; clockS: number; animals: AnimalStore }

/** The ms of a frame a step of the bench's page thread may take: the page's target at rest (job-budget.ts). */
export const STEP_MS = 10;

/** What a bench layer needs of the map: nothing moves, nothing is due (the bench draws a picture when it is asked to). */
export const STILL: LiveNeed = { moves: false, nextMs: Infinity };

/** A live layer the bench can also ask where the camera should look at real time `t` (a film that follows a herd), and tell it to let go. */
export interface BenchLive extends LiveLayer {
  follows?(t: number): [number, number] | null;
  /** Let go of the textures it made (the scene is replaced). */
  drop?(): void;
  /** Whether what it lays out is made (the bench draws once, then waits for it, before the pictures). */
  ready?(): boolean;
  /** What it says about the picture just drawn, once it has checked it (the bench prints it): the plates' layer reads its screen back. */
  notes?(): Promise<string | null>;
}

/** A program of the live layer, fed by the scene. */
export interface BenchLayer {
  /** Its name, for messages. */
  name: string;
  /** The page's programs it draws with (web/shaders/<name>.wgsl): made before the first picture. */
  programs: string[];
  /** The layer for `scene` (none: the scene gives it nothing). */
  fill(scene: Scene, ctx: BenchCtx): BenchLive | null;
}

/** The layers, first drawn first. */
export const LAYERS: BenchLayer[] = [plates, members, people, lines, signs, treks, fire, shower, blow, gpuLayers];
