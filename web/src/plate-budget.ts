// The layers of the plates' arrays, from the memory a device gives them (docs/handover.md 8.5). The colour array holds the plates (slots), a separate array the plates lit; the
// trees' array a layer for each plate that can have trees, and the blank one; the water's arrays a fixed number. How much of the world the slots hold is `levelsAt`'s: the
// field's depth keeps the shown version, a version pending beside it and the base within them. Pure: no GPU, no DOM.

/** Budget in 258 × 258 RGBA8 layers, including motion and relighting.
 * Touch devices use at most 276 MiB and pointer devices 321 MiB. The card can
 * further limit the slots. The grid reserves space for both sides of a fade. */
export const LAYERS_TOUCH = 1087, LAYERS_POINTER = 1264;

/** The layers of each water array, and of the lit array: water is a live layer of the places in view, a few at a time. */
export const WATER_LAYERS = 72;

/** The layers a slot's layer of the plates' snow array takes, of 4 bytes a texel: it holds 2 bytes a texel (web/shaders/lib/season.wgsl `snow_texel`). */
const SNOW_LAYER = 0.5;

/** The plates the arrays hold in `layers` layers in all: the colour and canopy arrays hold them, the lit array `WATER_LAYERS`, the trees' array a layer for each of them and the blank one, the snow array a layer for each
 * (`SNOW_LAYER` of one), and the two water arrays `WATER_LAYERS` each. The trees' layers cover the plates `levelsAt` lets the screen's two versions hold, which are never more than the slots. */
export function slotsFor(layers: number): number { return Math.max(Math.floor((layers - 3 * WATER_LAYERS - 1) / (3 + SNOW_LAYER)), 0); }
