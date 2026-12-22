// What lies over the map at each redraw (the map's `overlay`): the slots of cover, god mode's tool, the effects of its
// tools, the herds' marks, and the flash of a blast.
import type { MapView } from './map';
import type { CoverSlots } from './slots';
import type { God } from './god';
import type { BrushOverlay } from './brush-overlay';
import { showFlash } from './jolt';
import { inFrame } from './cost';

/** What the overlay draws and reads: `godShown` is whether god mode is on over a live world, `squareM` the metres a square takes. */
export interface OverlayParts {
  map: MapView; slots: CoverSlots; god: God; brushes: BrushOverlay;
  flash: HTMLElement; godShown: () => boolean; squareM: () => number;
}

/** The overlay of the map: drawn on the map's 2D canvas (the map's corner at (ox, oy) css px, a square `s` css px). */
export function pageOverlay(p: OverlayParts): (ctx: CanvasRenderingContext2D, ox: number, oy: number, s: number) => void {
  const { map, slots, god, brushes, flash } = p;
  return (ctx, ox, oy, s) => {
    slots.seen(ox, oy, s);
    const on = p.godShown();
    if (on) map.warmGroundWindow();
    if (on) inFrame('god', () => god.draw(ctx, ox, oy, s));
    if (!inFrame('effects', () => brushes.show({ ox, oy, s, squareM: p.squareM(), now: performance.now(), groundOf: (rect, n) => map.groundWindow(rect, n) }, on ? god.effects : null))) map.redraw();
    showFlash(flash, on ? god.flash() : 0);
  };
}
