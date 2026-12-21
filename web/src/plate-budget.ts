// The layers of the plates' arrays, from the memory a device gives them (docs/handover.md 8.5). The colour array holds the plates (slots), the
// trees' array a layer for each plate that can have trees, and the blank one; the water's arrays a fixed number. How much of the world the slots hold is `levelsAt`'s: the
// field's depth keeps the shown version, a version pending beside it and the base within them. Pure: no GPU, no DOM.

/** Budget in 258 × 258 RGBA8 layers, including the current field.
 * Touch devices use at most 249 MiB and pointer devices 294 MiB. The card can
 * further limit the slots. The grid reserves space for both sides of a fade. */
export const LAYERS_TOUCH = 979, LAYERS_POINTER = 1156;

/** The layers of each current array: water is a live layer of the places in view, a few at a time. */
export const WATER_LAYERS = 72;

/** The layers a slot's layer of the plates' snow array takes, of 4 bytes a texel: it holds 2 bytes a texel (web/shaders/lib/season.wgsl `snow_texel`). */
const SNOW_LAYER = 0.5;

/** Per slot, ground, canopy, tree depth and two snow bytes. The current field uses
 * four bytes of coverage and velocity, two of roughness and foam. One tree layer is blank. */
const WATER_BYTES = 6;
export function slotsFor(layers: number): number { return Math.max(Math.floor((layers - WATER_BYTES / 4 * WATER_LAYERS - 1) / (3 + SNOW_LAYER)), 0); }

/** Smallest slot count keeping the three replay stops at full detail on a 387 × 670 phone at planning scale 2. */
const CACHE_SLOTS = 226;

/** Slots allowed by the memory budget and the device, including the blank tree layer. */
export function plateSlots(layers: number, maxLayers: number, cache: boolean): number {
  return Math.min(slotsFor(layers), maxLayers - 1, cache ? CACHE_SLOTS : Infinity);
}
