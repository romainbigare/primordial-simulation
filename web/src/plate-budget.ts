// The layers of the plates' arrays, from the memory a device gives them (docs/handover.md 8.5). The colour array holds the plates (slots) and the layers of the plates lit; the
// trees' array a layer for each plate that can have trees, and the blank one; the water's arrays a fixed number. How much of the world the slots hold is `levelsAt`'s: the
// field's depth keeps the shown version, a version pending beside it and the base within them. Pure: no GPU, no DOM.

/** The layers of all the arrays a device gives the plates (`slotsFor`), a layer 258 x 258 texels of 4 bytes (0.25 MB): a phone 276 MB, the least at which a version pending beside the version
 * shown fits the slots at every zoom of the tallest phone (`levelsAt` cuts no depth: 232 MB for the arrays without the snow's); a screen with a pointer 321 MB. The card's own maximum is `Gpu.maxLayers`. */
export const LAYERS_TOUCH = 1087, LAYERS_POINTER = 1264;

/** The layers of each water array, and of the colour array's layers past the slots (the plates lit): water is a live layer of the places in view, a few at a time. */
export const WATER_LAYERS = 72;

/** The layers a slot's layer of the plates' snow array takes, of 4 bytes a texel: it holds 2 bytes a texel (web/shaders/lib/season.wgsl `snow_texel`). */
const SNOW_LAYER = 0.5;

/** The plates the arrays hold in `layers` layers in all: the colour array holds them and the lit layers (`WATER_LAYERS`), the trees' array a layer for each of them and the blank one, the snow array a layer for each
 * (`SNOW_LAYER` of one), the two water arrays `WATER_LAYERS` each, and the sink two. The trees' layers cover the plates `levelsAt` lets the screen's two versions hold, which are never more than the slots. */
export function slotsFor(layers: number): number { return Math.max(Math.floor((layers - 3 * WATER_LAYERS - 3) / (2 + SNOW_LAYER)), 0); }
