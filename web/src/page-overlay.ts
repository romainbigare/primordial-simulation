// What lies over the map at each redraw (the map's `overlay`): the slots of cover, god mode's tool, what goes on after the
// hand (the marks and effects of the events, shown whether or not god mode is open), and the flash of a blast.
import type { MapView } from './map';
import type { CoverSlots } from './slots';
import type { God } from './god';
import type { WorldEvents } from './events';
import type { BrushOverlay } from './brush-overlay';
import { showFlash } from './jolt';
import { inFrame } from './cost';

/** What the overlay draws and reads: `live` is whether a live world is shown, `godShown` whether god mode is on over it,
 * `squareM` the metres a square takes. */
export interface OverlayParts {
  map: MapView; slots: CoverSlots; god: God; events: WorldEvents; brushes: BrushOverlay;
  flash: HTMLElement; live: () => boolean; godShown: () => boolean; squareM: () => number;
}

/** The overlay of the map: drawn on the map's 2D canvas (the map's corner at (ox, oy) css px, a square `s` css px). */
export function pageOverlay(p: OverlayParts): (ctx: CanvasRenderingContext2D, ox: number, oy: number, s: number) => void {
  const { map, slots, god, events, brushes, flash } = p;
  return (ctx, ox, oy, s) => {
    slots.seen(ox, oy, s);
    const live = p.live(), on = p.godShown(), now = performance.now(), W = ctx.canvas.clientWidth, H = ctx.canvas.clientHeight;
    if (live && (on || events.alive(now))) map.warmGroundWindow();
    let fire = null as ReturnType<God['draw']>;
    if (live) inFrame('god', () => {
      events.draw(ctx, ox, oy, s, W, H, now);
      if (on) fire = god.draw(ctx, ox, oy, s);
    });
    const specs = live ? { ...events.specs(now, (H / s) * p.squareM(), on ? god.aim(now) : null), fire } : null;
    if (!inFrame('effects', () => brushes.show({ ox, oy, s, squareM: p.squareM(), now, groundOf: (rect, n) => map.groundWindow(rect, n) }, specs))) map.redraw();
    showFlash(flash, live ? events.flash() : 0);
  };
}
