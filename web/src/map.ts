// The map, drawn on the GPU (gpu.ts) at the screen's own pixels: under it the open sea's colour,
// then the live map from the ground's tiles and the cells' table (land.ts), or a tape's map of squares (fields.ts, a
// texel a square), then what others draw on the GPU (the plant cover, vegetation.ts).
// The page's map canvas lies over the GPU's own canvas, takes the pointer, and holds in 2D what is drawn by hand: a globe's lines of latitude, the squares under the pointer and
// picked, and the scale bar.
// This file is the map's public face; its parts are `map-*.ts` (map-state.ts says what each holds, map-frame.ts how a
// frame is chosen).
import { HeldGpu, openGpu } from './gpu';
import { schedule } from './schedule';
import { Fields } from './fields';
import { MapLook } from './field-window';
import { Land } from './land';
import { between } from './between';
import type { Fire } from './fire';
import type { LivePass } from './live-pass';
import { detailComing, detailLost, sendDetail } from './detail';
import { Gesture } from './gesture';
import { Ticks } from './ticks';
import { MapState } from './map-state';
import { RINGS } from './map-rings';
import { draw } from './map-frame';
import { betweenSoon, liveFps, liveWanted, waterWanted } from './map-clock';
import { beatNow, liveFrame } from './map-compose';
import { MOVE_REST_MS } from './map-policy';
import { fit, limit, lookAt, viewMoved, placeUnder, resize, setCovered, setFill, sightAt, viewOf } from './map-camera';
import { bindPointer } from './map-pointer';
import { stopPictures } from './map-pictures';
import { groundWindow, lastPicture, warmGroundWindow } from './map-readback';
import type { GpuLayer, GroundWindow, MapPicture, View } from './map-types';

export type { GpuLayer, GroundWindow, MapPicture, View } from './map-types';
export { MOST_DRAWN_PX } from './map-state';

/** The programs a view of a live world draws (the backdrop and the picture shown, the live map, the plants' marks over
 * it, the animals, the signs over them, the moving water's light), made from the page's start in this order, while the world is being made,
 * so no zoom waits for one (a card may take seconds for each, and on WebKit draws no frame meanwhile). The god tools'
 * are made when first used. */
const LIVE_PROGRAMS = ['backdrop', 'picture', 'land', 'marks', 'reach', 'cover', 'members', 'still', 'lines', 'signs'];
/** How long the world's next frame waits at most for the sharp picture of the last, ms (`shown`), and how often it
 * looks whether that picture is whole, ms. */
const SHOWN_MOST_MS = 1500, SHOWN_POLL_MS = 30;

export class MapView {
  private readonly st: MapState;
  readonly ready: Promise<HeldGpu | null>;

  constructor(cv: HTMLCanvasElement, onHover: (i: number) => void, onPick: (i: number) => void, onView: (v: View) => void = () => {}) {
    const st = this.st = new MapState(cv, onHover, onPick, onView, () => draw(st));
    st.gesture = new Gesture(() => st.cam, c => { st.cam = c; st.fitted = false; viewMoved(st); st.gpuDue = true; }, s => limit(st, s));
    st.ticks = new Ticks([
      { fps: () => st.beat.pace.fps(), wants: () => waterWanted(st), run: () => { beatNow(st); } },
      { fps: () => liveFps(st), wants: () => liveWanted(st), run: () => liveFrame(st) },
      { fps: () => liveFps(st), wants: () => !document.hidden && st.live.moving() !== null, run: () => st.live.beat() },
    ]);
    // The GPU's canvas, under the map's canvas.
    const c = document.createElement('canvas');
    c.className = 'gpu';
    cv.before(c);
    st.gpuCv = c;
    resize(st);
    between.paced = () => betweenSoon(st);
    document.addEventListener('visibilitychange', () => betweenSoon(st));
    const restored = () => { stopPictures(st); st.timing = false; st.sharpOf = ''; st.last = st.whole = st.floor = st.fadeFrom = st.fade = null; st.rings = RINGS.map(() => null); st.aroundPart = []; st.fills = []; st.beat.clear(); st.land?.tiles.lost(); st.fire?.stop(null); st.live.lost(); detailLost(); LIVE_PROGRAMS.forEach(name => st.gpu?.warm(name)); st.invalidate(); };
    this.ready = Promise.resolve(openGpu(c, restored)).then(g => {
      st.gpu = g;
      LIVE_PROGRAMS.forEach(name => g?.warm(name));
      // A new set of the ground's detail: the pictures about the view, begun with the set before (whose bindings name
      // it), stop; a sharp picture under way, which keeps that set (`detailRetain`), is left to finish and drawn again
      // over (`draw`'s `again`), and one about to begin draws with the new set; else the map is drawn anew.
      if (g) sendDetail(g, () => { st.aroundGen++; if (!st.resting && !st.sharpening) stopPictures(st); if (!st.resting) st.invalidate(); });
      st.invalidate();
      return g;
    });
    new ResizeObserver(() => { resize(st); st.invalidate(); }).observe(cv);
    bindPointer(st);
  }

  get hover(): number { return this.st.hover; }
  set hover(i: number) { this.st.hover = i; }
  get pick(): number { return this.st.pick; }
  set pick(i: number) { this.st.pick = i; }
  /** Whether the squares under the pointer and picked are shown and a tap picks one (the Look card is open). */
  get looking(): boolean { return this.st.looking; }
  set looking(on: boolean) { this.st.looking = on; }
  /** Asked where a tap lands (css px of the map): true if something over the map took it, so the tap picks no square. */
  set tapped(f: MapState['tapped']) { this.st.tapped = f; }
  /** Drawn by another module on the GPU over the map, and on the 2D canvas over it at each redraw. */
  get layer(): GpuLayer | null { return this.st.layer; }
  set layer(l: GpuLayer | null) { this.st.layer = l; }
  /** The live layer drawn over the picture shown (animals, flames: live-pass.ts). */
  get live(): LivePass { return this.st.live; }
  /** Fire on the live map (null: none drawn). */
  set fire(f: Fire | null) { this.st.fire = f; }
  set overlay(f: MapState['overlay']) { this.st.overlay = f; }
  /** A tool that paints with the pointer (god mode): see `MapState.paint`. */
  set paint(p: MapState['paint']) { this.st.paint = p; }
  /** Told the share the map is drawn at whenever it changes. */
  set onScale(f: () => void) { this.st.onScale = f; }

  setWorld(w: number, h: number, cellM: number, globe: { north: number; south: number } | null): void {
    const st = this.st;
    st.w = w; st.h = h; st.cellM = cellM; st.globe = globe;
    st.pick = st.hover = -1;
    resize(st); fit(st);
  }

  /** Draw the map's squares from the fields `fields` makes (made once they are drawn). */
  setMap(fields: () => Fields): void {
    const st = this.st;
    st.map?.drop(st.gpu);
    st.map = null;
    st.mapOf = fields;
    st.frames++;
    st.invalidate();
  }

  /** Draw in view `look`. */
  setLook(look: MapLook): void { this.st.look = look; this.st.invalidate(); }

  /** The map class of each square (earth.ts `CLASSES`), as the GPU colours the map's squares now. */
  mapClasses(): Promise<Uint8Array> {
    const done = new Promise<Uint8Array>(resolve => this.st.asked.push(resolve));
    this.st.invalidate();
    return done;
  }

  /** Draw the live map `land` in place of the map's squares (null: the squares). */
  setLand(land: Land | null): void {
    if (this.st.land !== land) this.st.land?.stop(this.st.gpu);
    this.st.land = land;
    this.st.invalidate();
  }

  /** The part of the map in view. */
  view(): View { return viewOf(this.st); }

  fit(): void { fit(this.st); }

  /** Draw the map out to the screen's edges and fit it to `focus` (squares: x0, y0, x1, y1; null: the whole map), or
   * not (`fill` false: the map on the page, fitted whole). */
  setFill(fill: boolean, focus: [number, number, number, number] | null): void { setFill(this.st, fill, focus); }

  /** The controls over the map now cover its edges `covered` (css px: top, right, bottom, left); a fitted map fits
   * anew. */
  setCovered(covered: [number, number, number, number]): void { setCovered(this.st, covered); }

  /** Fly the camera to place (x, y), squares, at `s` css px a square (as `limit` allows), the place coming to rest at
   * css px (px, py) of the map's canvas; the flight eases over `LOOK_MS`, its scale on a log scale. */
  lookAt(x: number, y: number, s: number, px: number, py: number): void { lookAt(this.st, x, y, s, px, py); }

  /** The place in the middle of the part of the map the controls leave free, squares. */
  sightAt(): [number, number] { return sightAt(this.st); }

  /** The last picture of the map drawn, read back from the card (the GPU's canvas itself is cleared once shown); null:
   * none. */
  picture(): Promise<MapPicture | null> { return lastPicture(this.st); }

  /** The place under css px (x, y) of the map's canvas, squares. */
  placeAt(x: number, y: number): [number, number] { return placeUnder(this.st, x, y); }

  /** The share of the screen's pixels along each axis the map is drawn at now. */
  get drawnAt(): number { return this.st.pace.share; }

  /** The time a whole picture of the map takes at the screen's pixels, ms (0: none timed). */
  get fullMs(): number { return this.st.pace.fullMs; }

  /** Whether the player's hand is on the map: a pointer is down on it (a pan, a pinch), or the view moved a moment ago. */
  handBusy(): boolean { return this.st.gesture.size > 0 || performance.now() - this.st.movedAt < MOVE_REST_MS; }

  /** Draw the map anew at the next frame, on the GPU and over it. */
  invalidate(): void { this.st.invalidate(); }

  /** Draw what lies over the map anew at the next frame (the GPU's picture stays). */
  redraw(): void { this.st.redraw(); }

  /** Forget the pictures of the area about the view and of the whole map (they show a fire as it was): they are drawn
   * again once the view rests. The floor stays, shown only where none of them is, till it is drawn again. */
  forgetAround(): void {
    const st = this.st;
    st.rings = RINGS.map(() => null); st.whole = null; st.aroundGen++; st.invalidate();
  }

  /** Draw the map anew at the next frame though a sharp picture of this same view is being drawn (`sharpen`, which a
   * playing world's frames leave to finish): the player changed the world, and sees it at once, drawn whole (at fewer
   * pixels where the card is slow), so a brush held down, which changes the world every second, never leaves the sharp
   * picture to finish. The pictures about the view are drawn again once it rests. */
  showNow(): void {
    const st = this.st;
    st.sharpening = null; st.resting = false; st.sharpOf = ''; st.aroundGen++;
    schedule.cancel(st.sharpTimer);
    st.invalidate();
  }

  /** Something began that moves in view (a flood's course): the one timer looks at what is wanted of it again. */
  wake(): void { betweenSoon(this.st); }

  /** Once the frame the map was last asked for is whole on the screen: drawn, and where the map is drawn at fewer
   * pixels than the screen's, its sharp picture drawn too; or after `SHOWN_MOST_MS` where the view moved (a view that
   * moves is never sharp). The world's worker posts its next frame then (live.ts `drawn`). */
  async shown(): Promise<void> {
    const st = this.st, t0 = performance.now();
    for (;;) {
      await st.gpu?.idle();
      // (A sharp picture being drawn is waited for whole, however long its card takes: it shows nothing till then.)
      if (!(st.gpuDue || st.resting || st.sharpening) || (!st.sharpening && performance.now() - t0 > SHOWN_MOST_MS)) return;
      await new Promise<void>(go => schedule.after(SHOWN_POLL_MS, () => go()));
    }
  }

  /** Whether the picture is whole: no ground tile in view and no detail still to come, no frame due,
   * drawn, timed or being made sharp (the loading screen lifts, and the picture tool takes its picture, only then). */
  settled(): boolean {
    const st = this.st, tiles = st.land?.tiles;
    if (tiles && tiles.toCome() > 0) return false;
    return !detailComing() && !st.gpuDue && !st.raf && !st.timing && !st.resting && !st.sharpening && !st.liveWaiting && !st.live.unread();
  }

  /** Whether a picture was drawn whole with every program it draws with (none still being made). */
  programsMade(): boolean { return this.st.last !== null && !this.st.wentWithout; }

  /** The ground look's accessor for what draws over the map on a GPU of its own (the waves): see `groundWindow`. */
  groundWindow(rect: [number, number, number, number], n: number): GroundWindow | null { return groundWindow(this.st, rect, n); }

  /** Have the ground window's program made, as soon as a tool that draws waves is on. */
  warmGroundWindow(): void { warmGroundWindow(this.st); }
}
