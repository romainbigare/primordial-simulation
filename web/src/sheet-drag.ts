// A sheet from the bottom of a phone's screen follows a finger that drags it down: it moves with the finger, and on
// release it closes if dragged far enough or flicked down fast, else it springs back. A drag starts only where the
// sheet lets it (`canStart`: e.g. its list stands scrolled to its top), so elsewhere the finger scrolls the list.

/** A finger must move this far, px, before the page decides between a drag of the sheet and a scroll or a tap. */
const SLOP_PX = 8;
/** A release past this share of the sheet's height closes it. */
const CLOSE_SHARE = 0.3;
/** A release moving down faster than this closes it, px/ms. */
const FLICK_PX_MS = 0.5;
/** How long the sheet takes to slide out or back after the release, ms. */
const SETTLE_MS = 180;

/** What a sheet asks of the drag: whether a drag may start at what the finger touched, and to close the sheet. */
export interface SheetDrag { canStart(target: EventTarget | null): boolean; close(): void }

/** Let a finger drag `sheet` down to close it. */
export function dragToClose(sheet: HTMLElement, acts: SheetDrag): void {
  let from: { x: number; y: number } | null = null, dragging = false, last = { y: 0, t: 0 }, speed = 0;
  sheet.addEventListener('touchstart', e => {
    const p = e.touches[0];
    from = e.touches.length === 1 && acts.canStart(e.target) ? { x: p.clientX, y: p.clientY } : null;
    dragging = false;
  }, { passive: true });
  sheet.addEventListener('touchmove', e => {
    if (!from) return;
    const p = e.touches[0], dy = p.clientY - from.y, dx = p.clientX - from.x;
    if (!dragging) {
      if (Math.hypot(dx, dy) < SLOP_PX) return;
      if (dy <= 0 || Math.abs(dx) > dy) { from = null; return; }
      dragging = true;
      sheet.style.transition = 'none';
      last = { y: p.clientY, t: e.timeStamp }; speed = 0;
    }
    e.preventDefault();
    const dt = e.timeStamp - last.t;
    if (dt > 0) speed = (p.clientY - last.y) / dt;
    last = { y: p.clientY, t: e.timeStamp };
    sheet.style.transform = `translateY(${Math.max(0, dy)}px)`;
  }, { passive: false });
  const end = (e: TouchEvent) => {
    const start = from, was = dragging;
    from = null; dragging = false;
    if (!start || !was) return;
    e.preventDefault();
    const dy = e.changedTouches[0].clientY - start.y;
    settle(sheet, dy > sheet.offsetHeight * CLOSE_SHARE || speed > FLICK_PX_MS ? acts.close : null);
  };
  sheet.addEventListener('touchend', end);
  sheet.addEventListener('touchcancel', end);
}

/** Slide `sheet` out of the screen and then `close` it, or with no `close` back to where it stands open. */
function settle(sheet: HTMLElement, close: (() => void) | null): void {
  sheet.style.transition = `transform ${SETTLE_MS}ms ease-out${close ? `, opacity ${SETTLE_MS}ms` : ''}`;
  sheet.style.transform = close ? 'translateY(100%)' : 'translateY(0)';
  if (close) sheet.style.opacity = '0';
  setTimeout(() => {
    close?.();
    sheet.style.transition = sheet.style.transform = sheet.style.opacity = '';
  }, SETTLE_MS);
}
