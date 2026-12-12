// What the map holds between frames: the camera, the world it draws, the pictures it was drawn into and their fades, the
// timers of what is under way. Every part of the map (map-*.ts) reads and sets it; each field has the one part that
// writes it named in its comment.
import { HeldGpu, Texture } from './gpu';
import { schedule } from './schedule';
import { Fields } from './fields';
import { FieldWindow, MapLook } from './field-window';
import { Land } from './land';
import { LivePass } from './live-pass';
import type { Fire } from './fire';
import { Camera, Gesture } from './gesture';
import { Pace } from './pace';
import { Beat } from './beat';
import { Ticks } from './ticks';
import type { GpuLayer, GroundWindow, Pic, Sharpening, View } from './map-types';

/** The most pixels of the map's canvas a css pixel takes: a screen with more (a phone's, 3) is drawn at this many and
 * stretched onto it, 2.25 times fewer pixels for a picture a little softer (what is drawn over it, the lines and the
 * text, keeps the screen's own). */
export const MOST_DRAWN_PX = 2;
/** The textures in turn for the pictures drawn whole, and for the sharp pictures: the one shown, the one it comes in
 * over (`present`), and the one drawn into next. */
const PICTURE_TURNS = 3;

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
  overlay: ((ctx: CanvasRenderingContext2D, ox: number, oy: number, s: number) => void) | null = null;
  /** A tool that paints with the pointer (god mode): told where a press of the main button starts (squares), true
   * takes the press and its drag in place of a pan; then told of each move and of the end. A second finger, or another
   * button, still moves the map; while a tool is on (`on`), the right button's menu does not open; and whether a
   * pointer down may paint (`direct`; false: the tool acts elsewhere, a phone's sight, and a finger moves the map at
   * once). */
  paint: { on(): boolean; direct(): boolean; start(x: number, y: number): boolean; move(x: number, y: number): void; end(): void } | null = null;
  /** Told the share the map is drawn at whenever it changes. */
  onScale: () => void = () => {};

  // ---- the GPU and the canvases
  /** The GPU once it is open (null: none yet, or the browser has none). */
  gpu: HeldGpu | null = null;
  /** The canvas the GPU draws on, under the map's canvas (none before the GPU opens). */
  gpuCv: HTMLCanvasElement | null = null;
  readonly ctx: CanvasRenderingContext2D;

  // ---- the camera (map-camera.ts)
  cam: Camera = { s: 1, ox: 0, oy: 0 };
  /** The pointers' gesture, which sets the camera once a frame (`draw`). */
  gesture!: Gesture;
  fitted = true;
  /** The edges of the map covered by the controls over it, css px (top, right, bottom, left): a fit fills the rest, and
   * the scale bar stands in its bottom left corner. */
  covered: [number, number, number, number] = [0, 0, 0, 0];
  /** The animation frame of the camera's flight under way (`lookAt`). */
  flight = 0;
  w = 0; h = 0; cellM = 1;
  /** On a phone the map is drawn out to the screen's edges (past the map, the open sea: picture.wgsl) and a fit frames
   * `focus`, the land (squares: x0, y0, x1, y1; null: the whole map). */
  fillScreen = false;
  focus: [number, number, number, number] | null = null;
  /** Edge latitudes (degrees) of a globe, whose columns wrap east to west; null for an island. */
  globe: { north: number; south: number } | null = null;
  /** When the view last moved, ms. */
  movedAt = -Infinity;
  /** When the map was last drawn anew as the view moves, or the view began to move, ms (`MOVE_REDRAW_MS`), and whether
   * the card has drawn it. */
  movedDrawAt = -Infinity;
  movedDrawn = true;
  moveTimer = 0;

  // ---- the world drawn
  /** The map's squares (a tape's map, and the classes of the live map's squares): what makes them, and them, made only
   * once drawn (`squares`: the live map draws them only for its classes); and the live map. */
  mapOf: (() => Fields) | null = null;
  map: FieldWindow | null = null;
  land: Land | null = null;
  look: MapLook = { mode: 'earth', layer: '', ramp: [], ground: 0 };
  /** The map's classes asked for: what waits for them, and the texture they are drawn into. */
  asked: ((cls: Uint8Array) => void)[] = [];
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

  // ---- the frames
  /** The share of the screen's pixels along each axis the map is drawn at, and the time a frame would take the GPU at the
   * screen's pixels (pace.ts). */
  pace = new Pace();
  /** Whether a frame is being timed. */
  timing = false;
  /** Whether the GPU's picture is to be drawn anew at the next frame, and the animation frame that draws it. */
  gpuDue = false;
  raf = 0;
  /** Whether the frame last drawn went without a program not made yet (`drawWhenMade`), and the timer that looks
   * whether they are made. */
  wentWithout = false;
  madeTimer = 0;
  /** Whether a frame waits for the card to finish the last (`draw`). */
  waitingCard = false;

  // ---- the pictures (map-pictures.ts)
  /** The textures the map drawn whole goes into, by turns (`spare`): the one shown last, and the one it comes in over,
   * stay whole while the next is drawn. */
  pictures: (Texture | null)[] = Array(PICTURE_TURNS).fill(null);
  /** The last picture shown whole on the screen (of `pictures` or the sharp picture) and the camera and look it was drawn with,
   * which a moving view shows moved (`showMoved`). */
  last: Pic | null = null;
  /** What the screen showed that the next keyframe of the world's blend comes in over (`fadeNext`, `present`); and the
   * pictures the last comes in over and when it began. Only a change of the world fades: a picture drawn for an asset
   * (a tile, a layer of detail, a program, a sharper picture) or for the view shows whole at once. */
  fadeFrom: Pic[] | null = null;
  fade: { from: Pic[]; at: number; ms: number } | null = null;
  fadeFrame = 0;
  /** How long the next fade begun takes, ms, at an even pace (`keyframe`). */
  fadeMs = 0;

  // ---- the sharp picture (map-sharpen.ts)
  sharpening: Sharpening | null = null;
  /** The sharp picture shown last, and the textures sharp pictures are drawn into by turns (`spare`). */
  sharp: Texture | null = null;
  sharps: (Texture | null)[] = Array(PICTURE_TURNS).fill(null);
  /** Whether the view rests before its sharp picture is begun (`sharpTimer` runs) and the view that rests, and the
   * view the sharp picture's texture holds sharp all over ('': none, while it holds a stretched picture in part), which
   * a new frame of the same view is drawn over, tile by tile, with no picture at fewer pixels between (`draw`). */
  resting = false;
  restOf = '';
  sharpOf = '';
  sharpTimer = 0;

  // ---- the pictures about the view (map-rings.ts)
  /** Pictures shown under the last as the view moves, so it moves over less detail, never over nothing: the area about
   * the view at rest, `RINGS` times its width, the whole map at `WHOLE_PX` px across, and under all of them the floor:
   * the whole map as far as the whole map's picture shows it, at `FLOOR_PX` px across, never let go (it is drawn first,
   * in one tile), so a picture's soft edge never lies over the page's sea where the map is; the textures they are in,
   * the whole map's last, and those the next ring and the next whole map's picture are drawn into; the timer that
   * starts drawing them once the view rests, and the count of those starts (a move stops the one under way,
   * `aroundSoon`). */
  rings: (Pic | null)[] = [];
  whole: Pic | null = null;
  floor: Pic | null = null;
  aroundTex: (Texture | null)[] = [];
  /** The strips of the map in view drawn anew while it moved, where no picture sharp enough covered it (`fillBare`), shown
   * under the last picture till the next is drawn (`present`). */
  fills: Pic[] = [];
  /** The draws of strips (`fillBare`) the card has not finished. */
  fillsOnCard = 0;
  spares: (Texture | null)[] = [null, null, null, null];
  aroundTimer = 0;
  aroundRun = 0;
  /** The pictures about the view the run under way draws, in order (`AROUND_ORDER`, or `AROUND_SLOW_ORDER`). */
  aroundOrder: number[] = [];
  /** Of each picture about the view (`RINGS`, then the whole map, then the floor), what it was drawn for (`aroundKey`), when, ms, and
   * the world's frame it shows (`frames`); the world's frames drawn so far (`setMap`); how many times the player
   * changed the world (`showNow`, a new set of the ground's detail: every picture about the view is stale); and the
   * run that draws them under way, by what it draws them for ('': none), so a new frame of the same view goes on with
   * it (`aroundSoon`). */
  aroundOf: ({ key: string; at: number; frame: number } | null)[] = [];
  /** Of the whole map's picture and the floor, the tiles still to draw of the one a move stopped, what it is drawn for
   * (`aroundKey`) and whether the tiles drawn so far had their programs: the next rest goes on at the next tile, into
   * the same spare texture, while the key holds (the camera is no part of it). */
  aroundPart: ({ key: string; tiles: number[][]; ok: boolean } | null)[] = [];
  frames = 0;
  aroundGen = 0;
  aroundFor = '';

  // ---- the animations that beat in real time (map-clock.ts)
  /** The share of the blend between the world's frames (between.ts) the map shows, as the last keyframe drawn; the world's
   * frames it was set for (`between.frames`), and the timer that draws the next keyframe (`betweenSoon`). */
  keyShare = 1;
  /** The share of the blend the last picture was drawn at, and the share of the picture the keyframe's fade came in over
   * (`keyframe`): a picture drawn while a fade runs is drawn at the share the screen shows. */
  keyDrawn = 1;
  keyFrom = 1;
  /** The time left, ms, of the fade a picture drawn for an asset cut short: the key it was fading to (`keyShare`) is drawn
   * again at the next draw and fades in over it (`keyframe`); null: none is owed. */
  owed: number | null = null;
  keysFor = -1;
  keyTimer = 0;
  /** The light of the moving water (beat.ts), drawn over each picture as it is shown (`lit`). */
  beat = new Beat();
  /** Whether the live layer went without a program that is not made yet (`drawLive`), and when it was drawn last, ms. */
  liveWaiting = false;
  liveAt = -Infinity;
  /** The one timer of what moves in real time while the view and the world stand still, run by `betweenSoon`: the
   * water's beats and the live layer's frames. */
  ticks!: Ticks;
  /** The pointer that paints is told where it is on the map anew (the camera moved under it). */
  painterMoved = () => {};

  constructor(readonly cv: HTMLCanvasElement, readonly onHover: (i: number) => void, readonly onPick: (i: number) => void, readonly onView: (v: View) => void, private drawFrame: () => void) {
    this.ctx = cv.getContext('2d')!;
  }

  /** Draw the map anew at the next frame, on the GPU and over it. */
  invalidate(): void { this.gpuDue = true; this.redraw(); }

  /** Draw what lies over the map anew at the next frame (the GPU's picture stays). */
  redraw(): void { if (!this.raf) this.raf = schedule.next(() => { this.raf = 0; this.drawFrame(); }); }

  /** The map's squares, made from `mapOf` the first time they are drawn; null: none. */
  squares(): FieldWindow | null {
    if (!this.map && this.mapOf) this.map = new FieldWindow(this.mapOf());
    return this.map;
  }

  /** The scale at which the whole map fits the part of the canvas the controls leave free (css px a square). */
  fitScale(): number {
    const [top, right, bottom, left] = this.covered;
    return Math.min((this.cv.clientWidth - left - right) / this.w, (this.cv.clientHeight - top - bottom) / this.h) * 0.94 || 1;
  }

  dpr(): number { return window.devicePixelRatio || 1; }
  /** The pixels of the map's canvas a css pixel (`MOST_DRAWN_PX`). */
  drawnDpr(): number { return Math.min(this.dpr(), MOST_DRAWN_PX); }

  /** The view the map is drawn in, as text: the camera, the canvas, the copies and the look. */
  viewKey(xs: number[]): string {
    const { cam, look } = this;
    return [cam.s, cam.ox, cam.oy, this.gpuCv?.width, this.gpuCv?.height, xs.length, look.mode, look.layer, look.ground].join();
  }

  /** The look the map is drawn in, as text: a picture of another look can not be shown moved. A picture holds its own
   * camera and pixels (`picOf`), so one drawn for another canvas size shows in its place on this one. */
  lookKey(): string {
    const { look } = this;
    return [look.mode, look.layer, look.ground].join();
  }

  /** The next picture drawn whole comes in over the last: it shows a keyframe of the world's blend (`keyframe`). */
  fadeNext(): void { this.fadeFrom ??= this.last ? [this.last] : null; }
}
