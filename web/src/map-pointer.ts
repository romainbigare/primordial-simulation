// The pointers on the map's canvas: what a press, a move, a wheel and a lift do. A tool that paints (god mode) takes a
// press where it asks; else the gesture moves the camera (gesture.ts); a tap picks a square.
import { spend } from './cost';
import { schedule } from './schedule';
import { cellAt, fit, placeUnder, zoomAt } from './map-camera';
import type { MapState } from './map-state';

/** Oldest camera input waiting for a submitted frame, in page milliseconds. */
let cameraInputAt: number | null = null;
function cameraInput(): void { cameraInputAt ??= performance.now(); }
/** Record the delay from camera input to the next map submission. */
export function cameraSubmitted(): void {
  if (cameraInputAt === null) return;
  spend('input camera ms', performance.now() - cameraInputAt);
  spend('input camera n', 1);
  cameraInputAt = null;
}

/** A pointer that goes up having moved less than this, css px, taps the map (picks its square). */
const TAP_PX = 6;
/** A finger down on the map paints with a tool (`MapState.paint`) only once it stayed alone this long, ms, or moved
 * `TAP_PX`: the first finger of a pinch paints nothing. */
const TOUCH_PAINT_MS = 120;

/** The finger that waits to paint (`TOUCH_PAINT_MS`). */
interface Touch { id: number; x: number; y: number; moved: number; timer: number }

/** Show the square `i` under the pointer (-1: none). */
function setHover(st: MapState, i: number): void { if (i !== st.hover) { st.hover = i; st.onHover(i); st.redraw(); } }

/** Listen to the pointers on the map's canvas. */
export function bindPointer(st: MapState): void {
  const cv = st.cv;
  /** The pointer that paints (-1: none), and where it is. */
  let painter = -1, painterAt = { x: 0, y: 0 };
  let touch: Touch | null = null;
  const at = (e: { offsetX: number; offsetY: number }) => placeUnder(st, e.offsetX, e.offsetY);
  st.painterMoved = () => { if (painter >= 0) st.paint?.move(...at({ offsetX: painterAt.x, offsetY: painterAt.y })); };
  const stopPainting = () => { if (painter >= 0) { painter = -1; st.paint?.end(); } };
  /** The finger that waited paints from where it went down, or, where the tool takes no stroke, moves the map. */
  const touchPaints = () => {
    const t = touch;
    if (!t) return;
    schedule.cancel(t.timer); touch = null;
    if (st.paint?.start(...at({ offsetX: t.x, offsetY: t.y }))) { painter = t.id; painterAt = { x: t.x, y: t.y }; }
    else st.gesture.down(t.id, t.x, t.y);
  };
  cv.addEventListener('pointerdown', e => {
    schedule.cancel(st.flight);
    cv.setPointerCapture(e.pointerId);
    if (touch) {
      // A second finger before the first painted: the two move the map.
      schedule.cancel(touch.timer);
      st.gesture.down(touch.id, touch.x, touch.y); touch = null;
    } else if (painter >= 0) {
      // A second finger: the stroke ends, and the two move the map.
      st.gesture.down(painter, painterAt.x, painterAt.y); stopPainting();
    } else if (!st.gesture.size && e.button === 0 && e.pointerType === 'touch' && st.paint?.on() && st.paint.direct()) {
      touch = { id: e.pointerId, x: e.offsetX, y: e.offsetY, moved: 0, timer: schedule.after(TOUCH_PAINT_MS, touchPaints) };
      return;
    } else if (!st.gesture.size && e.button === 0 && st.paint?.start(...at(e))) { painter = e.pointerId; painterAt = { x: e.offsetX, y: e.offsetY }; return; }
    st.gesture.down(e.pointerId, e.offsetX, e.offsetY);
  });
  cv.addEventListener('contextmenu', e => { if (st.paint?.on()) e.preventDefault(); });
  cv.addEventListener('pointermove', e => {
    if (e.pointerId === touch?.id) {
      touch.moved = Math.abs(e.offsetX - touch.x) + Math.abs(e.offsetY - touch.y);
      if (touch.moved < TAP_PX) return;
      touchPaints();
    }
    if (e.pointerId === painter) {
      // (Each place the browser saw the pointer at since the last event, so a stroke follows its path.)
      const seen = e.getCoalescedEvents?.() ?? [];
      for (const c of seen.length ? seen : [e]) st.paint?.move(...at(c));
      painterAt = { x: e.offsetX, y: e.offsetY };
      return;
    }
    if (st.gesture.move(e.pointerId, e.offsetX, e.offsetY)) { cameraInput(); st.redraw(); }
    // (While a tool paints the map, the brush shows where it acts: no square is outlined.)
    else setHover(st, st.paint?.on() || !st.looking ? -1 : cellAt(st, e.offsetX, e.offsetY));
  });
  const up = (e: PointerEvent) => {
    // (A finger that went up before it painted taps: a stroke at its place, unless it was cancelled.)
    if (e.pointerId === touch?.id) { if (e.type === 'pointerup') touchPaints(); else { schedule.cancel(touch.timer); touch = null; return; } }
    if (e.pointerId === painter) return stopPainting();
    const taps = st.gesture.size === 1 && st.gesture.moved < TAP_PX && e.type === 'pointerup' && !st.paint?.on();
    if (taps && st.tapped?.(e.offsetX, e.offsetY)) { st.gesture.up(e.pointerId); st.redraw(); return; }
    if (taps && st.looking) { st.pick = cellAt(st, e.offsetX, e.offsetY); st.onPick(st.pick); st.redraw(); }
    st.gesture.up(e.pointerId);
    st.redraw();
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('pointerleave', () => setHover(st, -1));
  cv.addEventListener('wheel', e => { e.preventDefault(); cameraInput(); zoomAt(st, e.offsetX, e.offsetY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
  cv.addEventListener('dblclick', () => fit(st));
}
