// What lies over the map at each redraw (the map's `overlay`): the slots of cover, god mode's tool, what goes on after the
// hand (the marks of the events, shown whether or not god mode is open; their effects are layers of the map), and the
// flash of a blast.
import type { Projection } from './map-surface';
import type { CoverSlots } from './slots';
import type { God } from './god';
import type { WorldEvents } from './events';
import { showFlash } from './jolt';
import { inFrame } from './cost';

/** What the overlay draws and reads: `live` is whether a live world is shown, `godShown` whether god mode is on over it. */
export interface OverlayParts {
  slots: CoverSlots; god: God; events: WorldEvents;
  flash: HTMLElement; live: () => boolean; godShown: () => boolean;
}

/** The overlay of the map: drawn on the map's 2D canvas (the map's corner at (ox, oy) css px, a square `s` css px). */
export function pageOverlay(p: OverlayParts): (ctx: CanvasRenderingContext2D, ox: number, oy: number, s: number, mesh: Projection | null) => void {
  const { slots, god, events, flash } = p;
  return (ctx, ox, oy, s, mesh) => {
    slots.seen(ox, oy, s, mesh);
    const live = p.live(), now = performance.now(), W = ctx.canvas.clientWidth, H = ctx.canvas.clientHeight;
    if (live) inFrame('god', () => {
      events.draw(ctx, ox, oy, s, W, H, now, mesh);
      if (p.godShown()) god.draw(ctx, ox, oy, s, mesh);
    });
    showFlash(flash, live ? events.flash() : 0);
  };
}
