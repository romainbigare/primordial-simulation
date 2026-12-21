// What the map holds between frames: the camera, the world it draws, the plates the slow layer is drawn into and the versions
// they are of, the one job in flight, the timers of what is under way. Every part of the map (map-*.ts) reads and sets it;
// each field has the one part that writes it named in its comment.
import { coastMode } from './coast-mode';
import { type Fence, HeldGpu, Texture, TOUCH_SCREEN } from './gpu';
import { schedule } from './schedule';
import { FieldWindow, MapLook } from './field-window';
import { Land } from './land';
import { LivePass } from './live-pass';
import type { Fire } from './fire';
import type { TrailBook } from './trail-book';
import type { BlowBook } from './blow-book';
import { Camera, Gesture } from './gesture';
import { Beat } from './beat';
import { Ticks } from './ticks';
import { type Grid, type Room, type Squares } from './plate-grid';
import { PlateStore } from './plate-store';
import { Focus } from './plate-focus';
import { ScreenDensity } from './screen-density';
import { JobBudget } from './job-budget';
import { CameraMotion } from './camera-motion';
import { Stage } from './month-stage';
import { PlateCompose } from './plate-compose';
import { PlateArrays } from './plate-arrays';
import type { PlateDrawing } from './plate-draw';
import { type FieldsOf, Versions } from './map-version';
import { Season } from './season';
import { Catchup } from './ground-catchup';
import type { Job } from './map-jobs';
import { SupportOrder } from './map-order';
import type { Plan } from './map-plan';
import type { GpuLayer, GroundWindow, View } from './map-types';

/** The maximum plate planning density, pixels per CSS pixel. The live Earth
 * canvas takes the display's full density independently of the plate budget. */
export const MOST_DRAWN_PX = 2;
/** How many depths coarser than a plate the ground it reads is: where a touch screen's one worker makes the ground's tiles, a
 * tile serves 16 plates (a ground texel of four plate texels) so that a zoom asks for a few tiles a level; one to one elsewhere. */
export const GROUND_STEP = TOUCH_SCREEN ? 2 : 0;

export class MapState {
  // ---- what others set and read (the map's public fields, map.ts)
  hover = -1;
  pick = -1;
  /** Whether the squares under the pointer and picked are shown and a tap picks one (the Look card is open). */
  looking = false;
  /** Asked where a tap lands (css px of the map): true if something over the map took it, so the tap picks no square. */
  tapped: ((x: number, y: number) => boolean) | null = null;
  /** Drawn by another module on the GPU over the map, and on the 2D canvas over it at each redraw. */
  layer: GpuLayer | null = null;
  /** The live layer drawn over the picture shown (animals, flames: live-pass.ts). */
  readonly live = new LivePass();
  /** Fire on the live map (null: none drawn). */
  fire: Fire | null = null;
  /** The trails the ground wears (null: none drawn). */
  trails: TrailBook | null = null;
  /** How far the camera stands shaken now (a blast or a landing), css px east and south: the whole frame is drawn that far moved, inside the render, so the plates cover it. */
  shake: () => [number, number] = () => [0, 0];
  /** The marks of the small god tools on the ground (null: none drawn). */
  blows: BlowBook | null = null;
  overlay: ((ctx: CanvasRenderingContext2D, ox: number, oy: number, s: number) => void) | null = null;
  /** A tool that paints with the pointer (god mode): told where a press of the main button starts (squares), true
   * takes the press and its drag in place of a pan; then told of each move and of the end. A second finger, or another
   * button, still moves the map; while a tool is on (`on`), the right button's menu does not open; and whether a
   * pointer down may paint (`direct`; false: the tool acts elsewhere, a phone's sight, and a finger moves the map at
   * once). */
  paint: { on(): boolean; direct(): boolean; start(x: number, y: number): boolean; move(x: number, y: number): void; end(): void } | null = null;
  // ---- the GPU and the canvases
  /** The GPU once it is open (null: none yet, or the browser has none). */
  gpu: HeldGpu | null = null;
  /** The canvas the GPU draws on, under the map's canvas (none before the GPU opens). */
  gpuCv: HTMLCanvasElement | null = null;
  readonly ctx: CanvasRenderingContext2D;

  // ---- the camera (map-camera.ts)
  cam: Camera = { s: 1, ox: 0, oy: 0 };
  /** Camera of the most recently submitted map picture. */
  submittedView: Camera | null = null;
  overlayDirty = true;
  /** The pointers' gesture, which sets the camera once a frame (`draw`). */
  gesture!: Gesture;
  fitted = true;
  /** The edges of the map covered by the controls over it, css px (top, right, bottom, left): a fit fills the rest, and
   * the scale bar stands in its bottom left corner. */
  covered: [number, number, number, number] = [0, 0, 0, 0];
  /** The animation frame of the camera's flight under way (`lookAt`). */
  flight = 0;
  w = 0; h = 0; cellM = 1;
  /** On a phone the map is drawn out to the screen's edges (past the map, the open sea: the backdrop) and a fit frames
   * `focus`, the land (squares: x0, y0, x1, y1; null: the whole map). */
  fillScreen = false;
  focus: [number, number, number, number] | null = null;
  /** Edge latitudes (degrees) of a globe, whose columns wrap east to west; null for an island. */
  globe: { north: number; south: number } | null = null;
  /** When the view last moved, ms (`viewMoved`). */
  movedAt = -Infinity;

  // ---- the world drawn
  /** What makes the fields of the map's squares at the latest frame (a tape's frame, and the classes of the live map's squares): each version takes it as it begins and draws from it alone (`Version.fields`);
   * the windows made of fields, each made once drawn (`squaresOf`: the live map draws them only for its classes), and the live map. */
  mapOf: FieldsOf | null = null;
  private windows = new Map<FieldsOf, FieldWindow>();
  land: Land | null = null;
  look: MapLook = { mode: 'earth', layer: '', ramp: [], ground: 0 };
  /** The map's classes asked for: what waits for them, and the texture they are drawn into. */
  asked: ((cls: Uint8Array | null) => void)[] = [];
  classes: Texture | null = null;
  /** The ground window asked for and not yet drawn, the one being read back, the texture it is drawn into and the last
   * one read (`groundWindow`). */
  windowAsk: { rect: [number, number, number, number]; n: number } | null = null;
  windowBusy = false;
  windowTex: Texture | null = null;
  windowGot: GroundWindow | null = null;
  /** The view last told to `onView`, as text. */
  seen = '';
  /** The page's ink (css `--ink`), read once. */
  ink: string | null = null;

  // ---- the plates (map-plan.ts, map-jobs.ts, map-frame.ts)
  /** The plates' grid, made once the live map has its ground (null: none; a tape's map is drawn through none). */
  grid: Grid | null = null;
  /** Which layer of the plates' arrays holds which plate (it has none till the arrays are made); the plate of most reach is given up first. */
  store = new PlateStore(0);
  /** The plates' arrays on the GPU (null before the GPU opens and after a lost context, until made again). */
  arrays: PlateArrays | null = null;
  /** The screen's sharpness: the focus field (plate-focus.ts), and the places of every plate it can read (`fieldReads`), the plates eviction spares for the version shown: a larger set than the mirror (map-season.ts `mirrorOf`), which is what the screen composes from now. */
  readonly sharp = new Focus();
  readonly spared = new Set<number>();
  /** The screen composed from them (made with the grid), and what a job costs the card. */
  compose: PlateCompose | null = null;
  readonly budget = new JobBudget();
  readonly density = new ScreenDensity();
  /** PlateStore revision used to compute focus and the plates protected from eviction. */
  focusRevision = -1;
  /** Where the camera is going: it is seen once a frame (map-frame.ts `draw`), and the screens made of it carry the camera a moment on (`Screen.then`). */
  readonly motion = new CameraMotion();
  /** The month's frame being made in steps, before it is published (month-stage.ts). */
  readonly month = new Stage();
  /** The versions of the world the plates are of (map-version.ts). */
  readonly versions = new Versions();
  /** The month shown over the plates (season.ts). */
  readonly season = new Season();
  /** Whether the person requested reduced motion for the Earth atmosphere. */
  reducedMotion = false;
  /** The squares the player changed, whose plates are drawn first (`MapView.stale`).*/
  hurry: Squares | null = null;
  /** The one job in flight and the plate being drawn over jobs (map-jobs.ts). */
  job: Job | null = null;
  screenFence: Fence | null = null;
  readonly support = new SupportOrder();
  /** Invalidates asynchronous readbacks when the context or world is replaced. */
  readGeneration = 0;
  drawing: PlateDrawing | null = null;
  /** The plates the plan wants, in order, and the camera and size it was made for (map-plan.ts). */
  plan: Plan | null = null;
  /** What the last composed screen read: the sources not of the version they are composed for (0: one month, or exactly the two while a fade runs), whether a fade ran, its share, the least level the middle of a cell shows (the screen's sharpness at its softest: `levelAt`), and the frame (`composed`). */
  onScreen = { strays: 0, fading: false, share: 0, level: 0, frame: -1 };
  /** The frames run, the frames composed (`MapView.composed`), and the animation frame of the next. */
  frames = 0;
  composed = 0;
  /** Last composition whose screen fence landed, independent of Debug recording. */
  landedComposition = 0;
  raf = 0;
  /** Whether the screen is composed anew at the next frame, and whether the plan is made anew. */
  dirty = true;
  planDue = true;

  // ---- the animations that beat in real time (map-clock.ts)
  /** The world's epoch (`between.epoch`) the last version was begun for, and the timer of what moves in real time (`betweenSoon`). */
  epochFor = -1;
  soonTimer = 0;
  /** The squares the ground's events swept since the last catch-up (ground-catchup.ts). */
  catchup = new Catchup();
  /** The light of the moving water (beat.ts), drawn over each plate that holds moving water. */
  beat = new Beat();
  /** The one timer of what moves in real time while the view and the world stand still, run by `betweenSoon`: the
   * water's beats and the live layer's frames. */
  ticks!: Ticks;
  /** The pointer that paints is told where it is on the map anew (the camera moved under it). */
  painterMoved = () => {};

  constructor(readonly cv: HTMLCanvasElement, readonly onHover: (i: number) => void, readonly onPick: (i: number) => void, readonly onView: (v: View) => void, private drawFrame: () => void) {
    this.ctx = cv.getContext('2d')!;
  }

  /** Compose the screen anew at the next frame, and draw what lies over it. */
  invalidate(): void { this.dirty = true; this.redraw(); }

  /** Run a frame (`MapView.frame`) at the next animation frame. */
  redraw(): void { this.overlayDirty = true; this.scheduleFrame(); }
  scheduleFrame(): void { if (!this.raf) this.raf = schedule.next(() => { this.raf = 0; this.drawFrame(); }); }

  /** Drop work for the old grid. Its fences still occupy their slots until the GPU reaches them. */
  resetWork(contextLost = false): void {
    this.submittedView = null;
    this.density.reset();
    this.overlayDirty = true;
    if (contextLost) {
      this.job = null;
      this.screenFence = null;
    } else if (this.job) {
      this.job.whole = [];
      this.job.cost = null;
    }
    // Requests still queued belong to the old grid. Submitted reads check the same generation on completion.
    this.readGeneration++;
    for (const accept of this.asked) accept(null);
    this.asked.length = 0;
    this.windowAsk = this.windowGot = null;
    this.windowBusy = false;
    this.drawing = this.plan = null;
    this.planDue = this.dirty = true;
    this.support.clear();
  }

  /** The map's squares of the fields `fields` make, made the first time they are drawn; null: none. */
  squaresOf(fields: FieldsOf | null): FieldWindow | null {
    if (!fields) return null;
    let w = this.windows.get(fields);
    if (!w) this.windows.set(fields, w = new FieldWindow(fields()));
    return w;
  }

  /** Give up the squares of every fields but those `keep` (the shown version's and the pending one's, and the latest frame's). */
  releaseSquares(keep: (FieldsOf | null)[]): void {
    for (const [fields, w] of this.windows) if (!keep.includes(fields)) { w.drop(this.gpu); this.windows.delete(fields); }
  }

  /** The scale at which the whole map fits the part of the canvas the controls leave free (css px a square). */
  fitScale(): number {
    const [top, right, bottom, left] = this.covered;
    return Math.min((this.cv.clientWidth - left - right) / this.w, (this.cv.clientHeight - top - bottom) / this.h) * 0.94 || 1;
  }

  dpr(): number { return window.devicePixelRatio || 1; }
  /** The Earth screen and its readback use the same display density. Keep the UI and planning grid independent. */
  earthDpr(): number { return coastMode === 'scale' ? this.drawnDpr() : this.dpr(); }
  /** The pixels of the plate plan a css pixel (`MOST_DRAWN_PX`). */
  drawnDpr(): number { return Math.min(this.dpr(), MOST_DRAWN_PX); }

  /** The room the device gives the plates: the slots of its arrays (unbounded before they are made) and the visible canvas in planning pixels. */
  room(): Room { const d = this.drawnDpr(); return { slots: this.arrays?.slots ?? Infinity, w: this.cv.clientWidth * d, h: this.cv.clientHeight * d }; }

  /** Make the plates' arrays on `gpu`, as large as the device's memory for them and the card allow, and the store that names their layers. */
  openArrays(gpu: HeldGpu): void {
    this.arrays = new PlateArrays(gpu, coastMode === 'cache' || coastMode === 'matched' ? coastMode : 'normal');
    this.store = new PlateStore(this.arrays.slots);
  }

  /** The look the map is drawn in, as text: a plate of another is another version. */
  lookKey(): string {
    const { look } = this;
    return [look.mode, look.layer, look.ground].join();
  }
}
