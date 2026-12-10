// What lies over the map at each redraw (the map's `overlay`): the slots of cover, god mode's tool, the effects of its
// tools, the time-lapse's marks, the herds' marks, the flash of a blast, and the map shaken as waves break and meteors land.
import type { MapView } from './map';
import type { CoverSlots } from './slots';
import type { God } from './god';
import type { BrushOverlay } from './brush-overlay';
import type { LapseView } from './lapse-view';
import type { HerdMarks } from './herd-badges';
import { showFlash } from './jolt';

/** What the overlay draws and reads: `godShown` is whether god mode is on over a live world, `squareM` the metres a square takes. */
export interface OverlayParts {
  map: MapView; slots: CoverSlots; god: God; brushes: BrushOverlay; lapseView: LapseView; herdMarks: HerdMarks;
  mapBox: HTMLElement; flash: HTMLElement; godShown: () => boolean; squareM: () => number;
}

/** The overlay of the map: drawn on the map's 2D canvas (the map's corner at (ox, oy) css px, a square `s` css px). */
export function pageOverlay(p: OverlayParts): (ctx: CanvasRenderingContext2D, ox: number, oy: number, s: number) => void {
  const { map, slots, god, brushes, lapseView, herdMarks, mapBox, flash } = p;
  return (ctx, ox, oy, s) => {
    slots.seen(ox, oy, s);
    const on = p.godShown();
    if (on) map.warmGroundWindow();
    if (on) god.draw(ctx, ox, oy, s);
    if (!brushes.show({ ox, oy, s, squareM: p.squareM(), now: performance.now(), groundOf: (rect, n) => map.groundWindow(rect, n) }, on ? god.effects : null)) map.redraw();
    if (lapseView.draw(ctx, ox, oy, s, mapBox.clientWidth, mapBox.clientHeight)) map.redraw();
    if (herdMarks.draw(ctx, ox, oy, s, mapBox.clientWidth, mapBox.clientHeight)) map.redraw();
    showFlash(flash, on ? god.flash() : 0);
    const [dx, dy] = on ? god.shake() : [0, 0];
    // (Grown by as much as it moves, so its edges stay covered.)
    const grow = 1 + (2 * Math.max(Math.abs(dx), Math.abs(dy))) / Math.max(Math.min(mapBox.clientWidth, mapBox.clientHeight), 1);
    mapBox.style.transform = dx || dy ? `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${grow.toFixed(4)})` : '';
  };
}
