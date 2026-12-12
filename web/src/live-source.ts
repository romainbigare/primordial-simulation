// What the sprite layer (sprite-layer.ts) is given: the sources of the bodies it draws. A source says what exists, in view and
// large enough to show; the layer owns the row table on the card, each body's slot in it, and when its key is made again.

/** Animals are drawn where a pixel of the screen takes no more than this many metres: farther, none shows (a herd's patch is under a thousandth of the ground). */
export const SHOWN_FAR_M = 40;
/** A body is drawn (and so moves at the gait's pace) where it is this many pixels long at least; under that it is not drawn. */
export const SINGLE_FROM_PX = 0.6;

/** A body whose look changes by the clock (a fade, a birth, a growth, a scene's move) is made again this often, a second. */
export const CHANGE_HZ = 30;

/** A body a source lists: its id (stable over frames, the source's own) and its length on the screen, px. */
export interface LiveItem { id: number; sizePx: number }

/** What is in view: the rectangle of the map the live layer draws (m from the map's corner: west, north, east, south). */
export type LiveBox = [number, number, number, number];

/** The level of detail of a frame: the metres a pixel of the screen takes. */
export interface Lod { mpp: number }

/** A source of bodies. */
export interface LiveSource {
  /** Grows when the list can differ from the last; a layer lists the source again then. */
  readonly version: number;
  /** Put the bodies in view that are large enough to show into `out` (`addItem`). */
  list(box: LiveBox, lod: Lod, nowS: number, out: LiveItem[]): void;
  /** Write the key of body `id` at the real time `nowS` into `out` (16 floats: sprite-keys.ts); answers the real time to make it again by. */
  keyOf(id: number, nowS: number, out: Float32Array): number;
}

/** Items that left a list, kept to be used again: a list is made again with no new objects. */
const itemsKept = new WeakMap<LiveItem[], LiveItem[]>();

/** Empty `out`, keeping its items to give again. */
export function clearItems(out: LiveItem[]): void {
  let kept = itemsKept.get(out);
  if (!kept) itemsKept.set(out, kept = []);
  while (out.length) kept.push(out.pop()!);
}

/** Add the body `id`, `sizePx` long on the screen, to the list `out`. */
export function addItem(out: LiveItem[], id: number, sizePx: number): void {
  const item = itemsKept.get(out)?.pop() ?? { id: 0, sizePx: 0 };
  item.id = id; item.sizePx = sizePx;
  out.push(item);
}
