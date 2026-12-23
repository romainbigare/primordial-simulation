// What the page holds as it runs: the world open and the frame shown, whether it plays, the layer drawn. One object, read
// and set by the parts of the page (page-*.ts); the picture tool reads it through `window.__ew` (web/look/page.mjs).
import type { World } from './data';
import type { Live } from './live';
import type { Land } from './land';
import { Edited } from './edited';
import type { HeldGpu } from './gpu';
import type { WorldAsked } from './world-form';

/** The element of the page with this id. */
export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export class PageState {
  /** The world shown: a tape, or the live world's latest frame (null: none yet). */
  world: World | null = null;
  /** The live world in its worker (null: a tape, or none yet). */
  live: Live | null = null;
  /** The live map: the ground's tiles and the cells' table (live world only). */
  land: Land | null = null;
  /** Where edits' frames changed the cells' table, till a publish tells the map (edited.ts). */
  readonly edits = new Edited();
  /** The frame of the world shown, and whether it plays. */
  frame = 0;
  playing = false;
  /** The layer drawn over the Earth view (null: none). */
  layer: string | null = null;
  /** The settings of the form the live world was made with (null: none, or a saved world). */
  worldAsked: WorldAsked | null = null;
  /** Who asked for each save of the live world not yet answered, in the order asked (the worker answers in turn): the
   * Save button (a download) or the debug log (a snapshot kept in its zip). */
  savesAsked: ((gz: Uint8Array<ArrayBuffer>, year: number) => void)[] = [];
  /** The core's WebAssembly, for the worker that makes the ground's tiles of each new world. */
  coreWasm: ArrayBuffer | null = null;
  /** Whether the live world stands on a saved world (a snapshot of `ew run`), not a new one. */
  saved = false;
  /** Whether the new world runs behind the loading screen for its first years. */
  growing = false;
  /** A selected reference date for the world being grown, or null. */
  referenceYear: number | null = null;
  /** The GPU that draws the map (null: none yet, or the page cannot draw it). */
  drawing: HeldGpu | null = null;
}

export const pageState = new PageState();
