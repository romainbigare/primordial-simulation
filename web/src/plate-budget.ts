// The layers of the plates' arrays, from the memory a device gives them (docs/handover.md 8.5). The colour array holds the plates (slots) and the layers of the plates lit; the
// trees' array a layer for each plate that can have trees, and the blank one; the water's arrays a fixed number. How much of the world the slots hold is `levelsAt`'s: the
// field's depth keeps the shown version, a version pending beside it and the base within them. Pure: no GPU, no DOM.

/** The layers of all the arrays a device gives the plates (`slotsFor`), a layer 258 x 258 texels of 4 bytes (0.25 MB): a phone 232 MB, the least at which a version pending beside the version
 * shown fits the slots at every zoom of the tallest phone (`levelsAt` cuts no depth); a screen with a pointer 268 MB. The card's own maximum is `Gpu.maxLayers`. */
export const LAYERS_TOUCH = 914, LAYERS_POINTER = 1056;

/** The layers of each water array, and of the colour array's layers past the slots (the plates lit): water is a live layer of the places in view, a few at a time. */
export const WATER_LAYERS = 72;

/** The layers of the scratch (`PlateArrays.scratch`): a plate's colour as its ground is drawn (or its water lit), the first of its water's numbers, and the
 * second where the plate has no moving water (the live map is drawn into three targets always; nothing reads it). */
export const SCRATCH = { picture: 0, motion: 1, unread: 2 } as const;

/** The plates the arrays hold in `layers` layers in all: the colour array holds them and the lit layers (`WATER_LAYERS`), the trees' array a layer for each of them and the blank one, the two water arrays `WATER_LAYERS` each,
 * and the scratch's (`SCRATCH`). The trees' layers cover the plates `levelsAt` lets the screen's two versions hold, which are never more than the slots. */
export function slotsFor(layers: number): number { return Math.max(Math.floor((layers - 3 * WATER_LAYERS - 1 - Object.keys(SCRATCH).length) / 2), 0); }
