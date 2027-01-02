// What the loading screen waits for once the world came (boot.ts): the steps' words and weights, the time the steps that say
// nothing of their progress take, and the watch that moves each step as the ground's tiles, the new world's first years
// and the first picture come.
import type { World } from './data';
import type { HeldGpu } from './gpu';
import type { Land } from './land';
import type { MapView } from './map';
import { Boot, BootStep } from './boot';

/** The steps of the loading screen (boot.ts): their words and their shares of its bar. */
const BOOT_STEPS: Record<string, BootStep> = {
  file: { label: 'Download the world', weight: 15 }, core: { label: 'Download the core', weight: 15 },
  start: { label: 'Start the simulation', weight: 5 }, land: { label: 'Shape the land', weight: 20 },
  open: { label: 'Open the saved world', weight: 15 }, read: { label: 'Read the world', weight: 10 },
  ground: { label: 'Build the ground', weight: 20 }, grow: { label: 'Grow the plants and the land', weight: 25 },
  picture: { label: 'Draw the first picture', weight: 10 },
};
/** The time the steps that say nothing of their progress are expected to take, ms: the core downloaded where its
 * length is not known, the core started, a saved world opened, the ground's workers ready, and the map's picture drawn
 * whole. (A new world's land says how far it is: the stages of its job, page-live.ts.) */
export const BOOT_MS = { core: 3000, start: 1500, open: 3000, rock: 8000, picture: 2000 };
/** Of the step that builds the ground, the share its workers take to be ready (the rest: the tiles in view). */
const ROCK_SHARE = 0.3;
/** The first complete frame can sharpen for up to PICTURE_MOST_MS. A settled picture
 * stays steady for SETTLED_MS before the loading screen lifts. Both times are in ms. */
const SETTLED_MS = 400, PICTURE_MOST_MS = 20000;
/** A new world runs behind the loading screen for this many years, so its plants and its land have grown (a wood needs
 * a decade or two to close), and then the world is held at the first frame from that date. */
export const GROW_YEARS = 20;
/** The plants on the loading screen's slab are drawn again at most this often, ms. */
const BOOT_PLANTS_MS = 500;

/** Plan the steps `keys` of the loading screen. */
export const bootPlan = (boot: Boot, ...keys: string[]) => boot.plan(keys.map(k => [k, BOOT_STEPS[k]]));

/** Tell step `key` of the loading screen the bytes of a download come. */
export const bootBytes = (boot: Boot, key: string) => (bytes: number, all: number) => {
  const mb = (b: number) => (b / 1e6).toFixed(1);
  if (all > 0) boot.at(key, bytes / all, `${mb(bytes)} of ${mb(all)} MB`);
  else boot.wait(key, BOOT_MS.core, `${mb(bytes)} MB`);
};

/** What the page holds of the world coming: the world, the GPU, the live map, and whether the new world is growing. */
export interface BootView { world: World | null; drawing: HeldGpu | null; land: Land | null; growing: boolean; referenceYear: number | null }

export class BootWatch {
  /** When the map began to draw the picture and since when it is whole, ms (NaN: not yet), and when the slab last drew its
   * plants, ms. */
  private pictureFrom = NaN;
  private settledFrom = NaN;
  private grownAt = -Infinity;

  constructor(private boot: Boot, private map: MapView) {}

  /** The loading screen's steps once the world came, read at each of its frames: the ground's tiles in view made; a new
   * world's first `GROW_YEARS` grown (then it goes to gear 0, and its ground is made again of that date); then the picture drawn with
   * all its programs, of the ground of that date, whole for `SETTLED_MS`. */
  watch(v: BootView): void {
    const { boot, map } = this, { world, drawing, growing } = v;
    if (!world || !drawing) return;
    const now = performance.now(), tiles = v.land?.tiles;
    const year = world.meta.frames[0].year;
    if (now - this.grownAt > BOOT_PLANTS_MS) { this.grownAt = now; boot.plantsGrow(world); }
    if (tiles && !tiles.rock) return boot.wait('ground', BOOT_MS.rock, '', ROCK_SHARE);
    const { lacking, wanted } = tiles ? tiles.lacking() : { lacking: 0, wanted: 0 };
    if (tiles && lacking > 0) {
      const n = wanted, made = n - lacking;
      return boot.at('ground', ROCK_SHARE + ((1 - ROCK_SHARE) * made) / n, `${made} of ${n} tiles`);
    }
    if (boot.has('grow')) boot.at('grow', growing ? year / (v.referenceYear ?? GROW_YEARS) : 1, `year ${Math.floor(year)}`);
    if (growing) return;
    if (Number.isNaN(this.pictureFrom)) this.pictureFrom = now;
    const waiting = map.firstPictureWait();
    if (waiting !== null) {
      this.settledFrom = NaN;
      return boot.wait('picture', BOOT_MS.picture, waiting);
    }
    if (now - this.pictureFrom > PICTURE_MOST_MS) return boot.end();
    if (!map.programsMade() || tiles?.shownVersion() === null || !map.settled()) { this.settledFrom = NaN; return boot.wait('picture', BOOT_MS.picture); }
    if (Number.isNaN(this.settledFrom)) this.settledFrom = now;
    if (now - this.settledFrom >= SETTLED_MS) boot.end();
  }
}
