// The map, drawn on the GPU (gpu.ts) at the screen's own pixels: under it the open sea's colour,
// then the live map from the ground's tiles and the cells' table (land.ts), or a tape's map of squares (fields.ts, a
// texel a square), then what others draw on the GPU (the plant cover, vegetation.ts).
// The page's map canvas lies over the GPU's own canvas, takes the pointer, and holds in 2D what is drawn by hand: a globe's lines of latitude, the squares under the pointer and
// picked, and the scale bar.
import { Draw, Format, Gpu, HeldGpu, Pass, Texture, Uniforms, notMade, openGpu } from './gpu';
import { schedule } from './schedule';
import { Fields } from './fields';
import { FieldWindow, MapLook, frameOf, openSea } from './field-window';
import { Land, leastOf } from './land';
import { between } from './between';
import type { Fire } from './fire';
import { LivePass } from './live-pass';
import { detailComing, detailHeld, detailLost, detailSeen, sendDetail } from './detail';
import { spend, timed } from './cost';
import { Camera, Gesture } from './gesture';
import { FRAME_BUDGET_MS, FrameParts, Pace } from './pace';
import { Beat, Motion } from './beat';
import { Ticks, BEAT_EARLY } from './ticks';
import { BIND } from './layout';

const LAT_STEP = 30; // degrees between a globe's lines of latitude
const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** The part of the map in view: its window in squares (clipped to the map), the pixels a square takes, and the zoom (1: the map fits). */
export interface View { x: number; y: number; w: number; h: number; s: number; zoom: number }
/** The most pixels a metre takes on screen, and the least share of the fit's that a zoom out takes the map to. */
const MOST_PX_PER_M = 80, LEAST_ZOOM = 0.5;
/** The programs a view of a live world draws (the backdrop and the picture shown, the live map, the plants' marks over
 * it, the animals, the moving water's light), made from the page's start in this order, while the world is being made,
 * so no zoom waits for one (a card may take seconds for each, and on WebKit draws no frame meanwhile). The god tools'
 * are made when first used. */
const LIVE_PROGRAMS = ['backdrop', 'picture', 'land', 'marks', 'reach', 'cover', 'members', 'still'];
/** How long a flight of the camera to a place takes, ms (`lookAt`). */
const LOOK_MS = 900;
/** A pointer that goes up having moved less than this, css px, taps the map (picks its square). */
const TAP_PX = 6;
/** A finger down on the map paints with a tool (`MapView.paint`) only once it stayed alone this long, ms, or moved
 * `TAP_PX`: the first finger of a pinch paints nothing. */
const TOUCH_PAINT_MS = 120;
/** The scale bar's margin from the free area's bottom left corner, css px. */
const SCALE_MARGIN_PX = 14;
/** The most pixels of the map's canvas a css pixel takes: a screen with more (a phone's, 3) is drawn at this many and
 * stretched onto it, 2.25 times fewer pixels for a picture a little softer (what is drawn over it, the lines and the
 * text, keeps the screen's own). */
export const MOST_DRAWN_PX = 2;
/** The time the view rests before the map drawn at fewer pixels is drawn anew at the screen's own, ms, a tile a frame,
 * each of about `SHARPEN_MS` on the GPU (the view rests, so a frame may take longer) and no less than `TILE_LEAST` px a
 * side. */
const REST_MS = 150, SHARPEN_MS = 50, TILE_LEAST = 64;
/** While the view moves (a pan, a pinch, a wheel: the last within `MOVE_REST_MS`), the last picture drawn is shown
 * moved and scaled as the camera did, at each frame (`showMoved`), and nothing heavy is begun on the card: no ground's
 * tile nor layer of its detail sent. On a card that draws a frame at the screen's pixels in `MOVE_DRAW_SHARE` of
 * `FRAME_BUDGET_MS` or less the map is drawn anew at each frame as it moves; on a slower one it is drawn anew
 * (`quick`) every `MOVE_REDRAW_MS` as it moves, at the share of the screen's pixels the card draws in that share of
 * the budget (`moveScale`), so its detail follows the zoom, each new picture coming in over the one shown moved (in
 * `FADE_MS`, whole before the next: a few pictures a second, no more, which spares the battery); once the view rests
 * the map is drawn anew. */
const MOVE_REST_MS = 120, MOVE_DRAW_SHARE = 0.5, MOVE_REDRAW_MS = 250;
/** On a card so slow that a map drawn anew as the view moves takes it long even at `QUICK_SCALE` (a phone's, close in),
 * those maps come no more often than lets the card spend this share of the time on them (`moveRedrawMs`): the frames
 * shown moved between them, which a gesture waits on, find it free. */
const MOVE_CARD_SHARE = 0.25;
/** The least share of the screen's pixels along each axis a map drawn anew as the view moves is drawn at (`quick`,
 * `moveScale`): a sixteenth of the pixels, a sixteenth of the time; and where no picture shown moved covers the map in
 * view at least as sharp as it (a zoom out past the pictures of the area about the view), the map is drawn anew at
 * once. */
const QUICK_SCALE = 0.25;
/** The pictures of the area about a view at rest (`MapView.rings`) are these many times its width, each at the screen's
 * pixels (but those drawn with the view's detail, `RING_AS_VIEW_SCALE`): so a view that moves out meets one at most
 * three times softer than the last, and the whole map's picture only once it is far (none is drawn that is no sharper
 * than it). They are drawn once the view has rested `AROUND_REST_MS`, in the order `AROUND_ORDER`, a tile each time
 * the card is free; the whole map's picture is `WHOLE_PX` px across (22 MB with its mip levels at most), drawn in
 * tiles too after them. Each is drawn again only where the camera or the look moved, the player changed the world, or
 * the world's frames moved on and it is older than `AROUND_EVERY_MS` (`aroundGood`): the flow's signs and the flames
 * that move in it alone never make it stale. */
const RINGS = [2, 6, 18, 54], AROUND_REST_MS = 100, WHOLE_PX = 2048, AROUND_EVERY_MS = 20000;
/** The rings no wider than this many times the view are drawn with the detail of the view's own pixels (`around`):
 * the plants a pan shows in them are those the view shows, only softer, so none comes and goes as the screen passes
 * from one picture to the next. A wider ring takes its detail by its own pixels: at the view's, it would decide the
 * square of its width as many marks. */
const RING_AS_VIEW_MOST = 2;
/** Those rings are drawn at this share of the screen's pixels along each axis (`drawAround`): a
 * quarter of the pixels, so one costs about what a ring with its own detail does; shown under the last picture as a
 * pan moves it, softer only. */
const RING_AS_VIEW_SCALE = 0.5;
/** The order the pictures about the view are drawn in (`drawAround`), as indices of `RINGS` (its length: the whole
 * map's picture): the nearest ring with its own detail first, which is cheap and covers a short pan soon after the
 * view rests; then the rings with the view's detail, which cost more; then the wider rings and the whole map. */
const AROUND_ORDER = (() => {
  const all = RINGS.map((_, i) => i), own = all.filter(i => RINGS[i] > RING_AS_VIEW_MOST);
  return [own[0], ...all.filter(i => RINGS[i] <= RING_AS_VIEW_MOST), ...own.slice(1), RINGS.length];
})();
/** On a slow card, one whose whole frame at the screen's pixels takes more than `AROUND_SLOW_MS` (`Pace.fullMs`, a
 * phone's close in), only the nearest ring with its own detail and the whole map's picture are drawn about the view
 * (`AROUND_SLOW_ORDER`): the others cost it seconds after every gesture, which the next gesture would wait behind. */
const AROUND_SLOW_MS = 100;
const AROUND_SLOW_ORDER = [AROUND_ORDER[0], RINGS.length];
/** A picture drawn anew after the view moved, or sharp over the softer picture of its view, comes in over what the
 * screen showed in this long, ms (`present`): it does not jump in. */
const FADE_MS = 220;
/** While the world's frames blend (between.ts) the map is drawn by the numbers at up to `KEYS_MOST` keyframes of the
 * blend, as many as take the card no more than `KEY_BUDGET` of the blend's time (`keyCount`); the keyframes come in
 * over one another by an even fade of the picture (`nextFade`), whose length is the time to the next. */
const KEYS_MOST = 6, KEY_BUDGET = 0.25;
/** The textures in turn for the pictures drawn whole, and for the sharp pictures: the one shown, the one it comes in
 * over (`present`), and the one drawn into next. */
const PICTURE_TURNS = 3;
/** A picture the map was drawn into: its texture, the square at its top-left corner (x, y, squares), the squares it
 * spans across and down, the look and canvas it was drawn for (`MapView.lookKey`), whether its mip levels are made
 * (only once it is shown smaller than it was drawn, `compose`: most are never), the texture the map was drawn into (`drawn`:
 * the one whose trees' depth the live layer reads, also where the water's beat shows another texture), and its moving water (beat.ts; null: none
 * moves, or it is not drawn at the screen's pixels). */
interface Pic { t: Texture; drawn: Texture; x: number; y: number; w: number; h: number; look: string; mipped: boolean; motion: Motion | null }
/** The picture texture `t` holds, drawn with camera `cam` (css px a square, the map's corner, css px) at `k` of its
 * pixels a css pixel, with its moving water `motion`. */
function picOf(t: Texture, cam: Camera, k: number, look: string, motion: Motion | null = null): Pic {
  return { t, drawn: t, x: -cam.ox / cam.s, y: -cam.oy / cam.s, w: t.w / k / cam.s, h: t.h / k / cam.s, look, mipped: false, motion };
}
/** Where a draw of the map goes: the texture, what it is first filled with, the part of it drawn (x, y, w, h px), and
 * (for a picture that holds moving water) the two textures beside it that the live map writes its moving water to
 * (lib/motion.wgsl), and the places of the copies of the map it draws (beat.ts `Motion.copies`). */
interface Target { into: Texture; clear?: number[]; clip?: number[]; data?: Texture[]; copies?: Motion['copies'] }
/** The last picture of the map drawn (`MapView.picture`): its pixels (RGBA, rows from the top) and the box of the
 * canvas it covers now (css px: x, y, w, h). */
export interface MapPicture { w: number; h: number; data: Uint8Array; box: [number, number, number, number] }
/** The share by which a picture shown at the size it was drawn may seem smaller by rounding alone (`compose`). */
const ROUNDED = 1e-6;
/** How often a frame drawn without a program not made yet looks whether it is made, ms (`drawWhenMade`). */
const MADE_POLL_MS = 50;
/** The live layer is not drawn again by its own beat while it was drawn within this share of its step (the water's beat draws it too). */
const LIVE_FRESH = 0.5;

/** Drawn on the GPU over the map by another module, in the map's pass, at every frame: what it works out before the
 * pass, where the map's corner is at (ox, oy) css px, a square takes `s` css px, a css px `d` px of the target and
 * `seen` px of the screen (its detail is chosen by the screen's), and the view is `w` x `h` css px, of which only the
 * part `clip` of the target (x, y, w, h px) is drawn where given, with what changes in time as it stands at `now`
 * (performance.now, ms: the time the ground is drawn at, `fireTime`), adding to `waiting` the programs it goes without
 * as they are not made yet (`prepare`); its draw in the pass; and what the live map's
 * ground draws of it, with a square taking `s` css px and a css px `seen` px of the screen (`under`, its bindings). */
export interface GpuLayer {
  prepare(gpu: Gpu, ox: number, oy: number, s: number, d: number, seen: number, w: number, h: number, now: number, waiting: string[], clip?: number[]): void;
  draw(p: Pass): void;
  under(gpu: Gpu, s: number, seen: number): Draw['binds'];
  /** The period, ms, at which what the layer draws moves in real time (none: it holds still): the map is drawn anew at it (`betweenSoon`). */
  moving?(): number | null;
}

/** The format of the textures the map is drawn into below the screen's pixels and for its sharp picture. */
const MAP_TARGET: Format = 'rgba8unorm';

/** The sharp picture being drawn once the view rests: its tiles to draw (x, y, w, h device px), the copies' places
 * (css px), the device pixels a css pixel, the view it is of (`viewKey`), the texture it is drawn into (out of
 * sight, shown once whole: `MapView.sharpenSoon`), the time its tiles drawn so far took the GPU, ms, and the camera it
 * is drawn with. */
interface Sharpening { tiles: number[][]; xs: number[]; d: number; key: string; into: Texture; ms: number; cam: Camera; motion: Motion }
/** How long the world's next frame waits at most for the sharp picture of the last, ms (`shown`), and how often it
 * looks whether that picture is whole, ms. */
const SHOWN_MOST_MS = 1500, SHOWN_POLL_MS = 30;

/** A window of the ground (`Map.groundWindow`): the rect it holds (m), its texels a side and their bytes, row by row from the
 * north-west: red and green the height as a 16-bit number (1/16 m over -256 m), blue the depth of the liquid standing over
 * the ground as a square root of its share of 64 m (shaders/shore.wgsl). */
export interface GroundWindow { rect: [number, number, number, number]; n: number; data: Uint8Array; ground: string; at: number }
/** The window's heights blurred over `WINDOW_BLUR` texels either way (a box, along each axis): the tiles it is read from are
 * of different depths, and a step between two is no shore. The bytes of `data` (`GroundWindow`), made anew. */
function smoothHeights(data: Uint8Array, n: number): Uint8Array {
  const out = data.slice(), h = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) h[i] = data[4 * i] * 256 + data[4 * i + 1];
  for (const along of [true, false]) {
    const was = h.slice();
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let sum = 0;
      for (let d = -WINDOW_BLUR; d <= WINDOW_BLUR; d++) sum += was[(along ? y : Math.min(Math.max(y + d, 0), n - 1)) * n + (along ? Math.min(Math.max(x + d, 0), n - 1) : x)];
      h[y * n + x] = sum / (2 * WINDOW_BLUR + 1);
    }
  }
  for (let i = 0; i < n * n; i++) { const v = Math.round(h[i]); out[4 * i] = v >> 8; out[4 * i + 1] = v & 255; }
  return out;
}
const WINDOW_BLUR = 3;

/** A window is asked for `WINDOW_MARGIN` times as wide as the view, and asked for again where it is more than
 * `WINDOW_COARSEST` times as wide as the view. */
const WINDOW_MARGIN = 1.3, WINDOW_COARSEST = 3;
/** A window is read again where the ground's tiles changed since it was drawn (`Land.contents`), no oftener than this, ms. */
const WINDOW_REFRESH_MS = 1500;

export class MapView {
  hover = -1;
  pick = -1;
  /** Whether the squares under the pointer and picked are shown and a tap picks one (the Look card is open). */
  looking = false;
  /** Asked where a tap lands (css px of the map): true if something over the map took it, so the tap picks no square. */
  tapped: ((x: number, y: number) => boolean) | null = null;
  /** The GPU once it is open (null: none yet, or the browser has none). */
  private gpu: HeldGpu | null = null;
  readonly ready: Promise<HeldGpu | null>;
  /** The canvas the GPU draws on, under the map's canvas (none before the GPU opens). */
  private gpuCv: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D;
  private cam: Camera = { s: 1, ox: 0, oy: 0 };
  /** The pointers' gesture, which sets the camera once a frame (`draw`). */
  private gesture = new Gesture(() => this.cam, c => { this.cam = c; this.fitted = false; this.moved(); this.gpuDue = true; }, s => this.limit(s));
  private fitted = true;
  /** The edges of the map covered by the controls over it, css px (top, right, bottom, left): a fit fills the rest, and
   * the scale bar stands in its bottom left corner. */
  private covered: [number, number, number, number] = [0, 0, 0, 0];
  /** The animation frame of the camera's flight under way (`lookAt`). */
  private flight = 0;
  private w = 0; private h = 0; private cellM = 1;
  /** On a phone the map is drawn out to the screen's edges (past the map, the open sea: picture.wgsl) and a fit frames
   * `focus`, the land (squares: x0, y0, x1, y1; null: the whole map). */
  private fillScreen = false;
  private focus: [number, number, number, number] | null = null;
  /** Edge latitudes (degrees) of a globe, whose columns wrap east to west; null for an island. */
  private globe: { north: number; south: number } | null = null;
  private raf = 0;
  /** The map's squares (a tape's map, and the classes of the live map's squares): what makes them, and them, made only
   * once drawn (`squares`: the live map draws them only for its classes); and the live map. */
  private mapOf: (() => Fields) | null = null;
  private map: FieldWindow | null = null;
  private land: Land | null = null;
  private look: MapLook = { mode: 'earth', layer: '', ramp: [], ground: 0 };
  /** The map's classes asked for: what waits for them, and the texture they are drawn into. */
  private asked: ((cls: Uint8Array) => void)[] = [];
  /** The ground window asked for and not yet drawn, the one being read back, the texture it is drawn into and the last
   * one read (`groundWindow`). */
  private windowAsk: { rect: [number, number, number, number]; n: number } | null = null;
  private windowBusy = false;
  private windowTex: Texture | null = null;
  private windowGot: GroundWindow | null = null;
  private classes: Texture | null = null;
  private seen = '';
  /** The share of the screen's pixels along each axis the map is drawn at, and the time a frame would take the GPU at the
   * screen's pixels (pace.ts). */
  private pace = new Pace();
  /** Told the share the map is drawn at whenever it changes. */
  onScale: () => void = () => {};
  /** Whether a frame is being timed. */
  private timing = false;
  /** The textures the map drawn whole goes into, by turns (`spare`): the one shown last, and the one it comes in over,
   * stay whole while the next is drawn. */
  private pictures: (Texture | null)[] = Array(PICTURE_TURNS).fill(null);
  /** The last picture shown whole on the screen (of `pictures` or the sharp picture) and the camera and look it was drawn with,
   * which a moving view shows moved (`showMoved`); when the view last moved, ms, and the timer that draws the map anew
   * once the view rests. */
  private last: Pic | null = null;
  /** Pictures shown under the last as the view moves, so it moves over less detail, never over nothing: the area about
   * the view at rest, `RINGS` times its width, and the whole map at `WHOLE_PX` px across; the textures they are in,
   * the whole map's last, and those the next ring and the next whole map's picture are drawn into; the timer that
   * starts drawing them once the view rests, and the count of those starts (a move stops the one under way,
   * `aroundSoon`). */
  private rings: (Pic | null)[] = [];
  private whole: Pic | null = null;
  private aroundTex: (Texture | null)[] = [];
  private spares: (Texture | null)[] = [null, null, null];
  private aroundTimer = 0;
  private aroundRun = 0;
  /** The pictures about the view the run under way draws, in order (`AROUND_ORDER`, or `AROUND_SLOW_ORDER`). */
  private aroundOrder = AROUND_ORDER;
  /** Of each picture about the view (`RINGS`, then the whole map), what it was drawn for (`aroundKey`), when, ms, and
   * the world's frame it shows (`frames`); the world's frames drawn so far (`setMap`); how many times the player
   * changed the world (`showNow`, a new set of the ground's detail: every picture about the view is stale); and the
   * run that draws them under way, by what it draws them for ('': none), so a new frame of the same view goes on with
   * it (`aroundSoon`). */
  private aroundOf: ({ key: string; at: number; frame: number } | null)[] = [];
  private frames = 0;
  private aroundGen = 0;
  private aroundFor = '';
  /** What the screen showed that the next picture drawn whole comes in over (`present`): what a moving view showed
   * last (`showMoved`), or the last picture where the next draws what it went without (`fadeNext`); and the pictures
   * the last comes in over and when it began. (A world's frame is not one of them: its numbers blend, between.ts.) */
  private fadeFrom: Pic[] | null = null;
  private fade: { from: Pic[]; at: number; ms: number; even: boolean } | null = null;
  private fadeFrame = 0;
  /** How long the next fade begun takes, ms, and whether it changes at an even pace (a keyframe of the world's blend)
   * rather than easing in and out (`keyframe`). */
  private nextFade = { ms: FADE_MS, even: false };
  /** The share of the blend between the world's frames (between.ts) the map shows, as the last keyframe drawn; the world's
   * frames it was set for (`between.frames`), and the timer that draws the next keyframe (`betweenSoon`). */
  private keyShare = 1;
  private keysFor = -1;
  private keyTimer = 0;
  private movedAt = -Infinity;
  /** When the map was last drawn anew as the view moves, or the view began to move, ms (`MOVE_REDRAW_MS`), and whether
   * the card has drawn it. */
  private movedDrawAt = -Infinity;
  private movedDrawn = true;
  private moveTimer = 0;
  private sharpTimer = 0;
  /** Whether the GPU's picture is to be drawn anew at the next frame. */
  private gpuDue = false;
  /** The light of the moving water (beat.ts), drawn over each picture as it is shown (`lit`), and the one timer of what
   * moves in real time while the view and the world stand still (`ticks`, run by `betweenSoon`): the water's beats and the
   * live layer's frames. */
  private beat = new Beat();
  /** Whether the live layer went without a program that is not made yet (`drawLive`), and when it was drawn last, ms. */
  private liveWaiting = false;
  private liveAt = -Infinity;
  private ticks = new Ticks([
    { fps: () => this.beat.pace.fps(), wants: () => this.waterWanted(), run: () => { this.beatNow(); } },
    { fps: () => this.liveFps(), wants: () => this.liveWanted(), run: () => this.liveFrame() },
    { fps: () => this.liveFps(), wants: () => !document.hidden && this.live.moving() !== null, run: () => this.live.beat() },
  ]);
  private sharpening: Sharpening | null = null;
  /** The sharp picture shown last, and the textures sharp pictures are drawn into by turns (`spare`). */
  private sharp: Texture | null = null;
  private sharps: (Texture | null)[] = Array(PICTURE_TURNS).fill(null);
  /** Whether the view rests before its sharp picture is begun (`sharpTimer` runs) and the view that rests, and the
   * view the sharp picture's
   * texture holds sharp all over ('': none, while it holds a stretched picture in part), which a new frame of the
   * same view is drawn over, tile by tile, with no picture at fewer pixels between (`draw`). */
  private resting = false;
  private restOf = '';
  private sharpOf = '';
  /** Whether the frame last drawn went without a program not made yet (`drawWhenMade`). */
  private wentWithout = false;
  /** Whether a frame waits for the card to finish the last (`draw`). */
  private waitingCard = false;
  /** The timer that looks whether the programs the last frame went without are made (`drawWhenMade`). */
  private madeTimer = 0;
  /** Drawn by another module on the GPU over the map, and on the 2D canvas over it at each redraw: its context, where
   * the map's corner is and the pixels a square takes. */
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
  /** The pointer that paints is told where it is on the map anew (the camera moved under it). */
  private painterMoved = () => {};

  constructor(private cv: HTMLCanvasElement, private onHover: (i: number) => void, private onPick: (i: number) => void, private onView: (v: View) => void = () => {}) {
    this.ctx = cv.getContext('2d')!;
    // The GPU's canvas, under the map's canvas.
    const c = document.createElement('canvas');
    c.className = 'gpu';
    cv.before(c);
    this.gpuCv = c;
    this.resize();
    between.paced = () => this.betweenSoon();
    document.addEventListener('visibilitychange', () => this.betweenSoon());
    const restored = () => { this.stopPictures(); this.timing = false; this.sharpOf = ''; this.last = this.whole = this.fadeFrom = this.fade = null; this.rings = RINGS.map(() => null); this.beat.clear(); this.land?.tiles.lost(); this.fire?.stop(null); this.live.lost(); detailLost(); LIVE_PROGRAMS.forEach(name => this.gpu?.warm(name)); this.invalidate(); };
    this.ready = Promise.resolve(openGpu(c, restored)).then(g => {
      this.gpu = g;
      LIVE_PROGRAMS.forEach(name => g?.warm(name));
      // A new set of the ground's detail: the pictures begun with the set before (whose bindings name it) stop, and
      // the map is drawn anew with the new one.
      if (g) sendDetail(g, () => { this.stopPictures(); this.sharpOf = ''; this.aroundGen++; this.fadeNext(); this.invalidate(); });
      this.invalidate();
      return g;
    });
    new ResizeObserver(() => { this.resize(); this.invalidate(); }).observe(cv);
    /** The pointer that paints (-1: none), and where it is; the finger that waits to paint (`TOUCH_PAINT_MS`). */
    let painter = -1, painterAt = { x: 0, y: 0 };
    let touch: { id: number; x: number; y: number; moved: number; timer: number } | null = null;
    const at = (e: { offsetX: number; offsetY: number }) => this.placeAt(e.offsetX, e.offsetY);
    this.painterMoved = () => { if (painter >= 0) this.paint?.move(...at({ offsetX: painterAt.x, offsetY: painterAt.y })); };
    const stopPainting = () => { if (painter >= 0) { painter = -1; this.paint?.end(); } };
    /** The finger that waited paints from where it went down, or, where the tool takes no stroke, moves the map. */
    const touchPaints = () => {
      const t = touch;
      if (!t) return;
      schedule.cancel(t.timer); touch = null;
      if (this.paint?.start(...at({ offsetX: t.x, offsetY: t.y }))) { painter = t.id; painterAt = { x: t.x, y: t.y }; }
      else this.gesture.down(t.id, t.x, t.y);
    };
    cv.addEventListener('pointerdown', e => {
      schedule.cancel(this.flight);
      cv.setPointerCapture(e.pointerId);
      if (touch) {
        // A second finger before the first painted: the two move the map.
        schedule.cancel(touch.timer);
        this.gesture.down(touch.id, touch.x, touch.y); touch = null;
      } else if (painter >= 0) {
        // A second finger: the stroke ends, and the two move the map.
        this.gesture.down(painter, painterAt.x, painterAt.y); stopPainting();
      } else if (!this.gesture.size && e.button === 0 && e.pointerType === 'touch' && this.paint?.on() && this.paint.direct()) {
        touch = { id: e.pointerId, x: e.offsetX, y: e.offsetY, moved: 0, timer: schedule.after(TOUCH_PAINT_MS, touchPaints) };
        return;
      } else if (!this.gesture.size && e.button === 0 && this.paint?.start(...at(e))) { painter = e.pointerId; painterAt = { x: e.offsetX, y: e.offsetY }; return; }
      this.gesture.down(e.pointerId, e.offsetX, e.offsetY);
    });
    cv.addEventListener('contextmenu', e => { if (this.paint?.on()) e.preventDefault(); });
    cv.addEventListener('pointermove', e => {
      if (e.pointerId === touch?.id) {
        touch.moved = Math.abs(e.offsetX - touch.x) + Math.abs(e.offsetY - touch.y);
        if (touch.moved < TAP_PX) return;
        touchPaints();
      }
      if (e.pointerId === painter) {
        // (Each place the browser saw the pointer at since the last event, so a stroke follows its path.)
        const seen = e.getCoalescedEvents?.() ?? [];
        for (const c of seen.length ? seen : [e]) this.paint?.move(...at(c));
        painterAt = { x: e.offsetX, y: e.offsetY };
        return;
      }
      if (this.gesture.move(e.pointerId, e.offsetX, e.offsetY)) this.redraw();
      // (While a tool paints the map, the brush shows where it acts: no square is outlined.)
      else this.setHover(this.paint?.on() || !this.looking ? -1 : this.cellAt(e.offsetX, e.offsetY));
    });
    const up = (e: PointerEvent) => {
      // (A finger that went up before it painted taps: a stroke at its place, unless it was cancelled.)
      if (e.pointerId === touch?.id) { if (e.type === 'pointerup') touchPaints(); else { schedule.cancel(touch.timer); touch = null; return; } }
      if (e.pointerId === painter) return stopPainting();
      const taps = this.gesture.size === 1 && this.gesture.moved < TAP_PX && e.type === 'pointerup' && !this.paint?.on();
      if (taps && this.tapped?.(e.offsetX, e.offsetY)) { this.gesture.up(e.pointerId); this.redraw(); return; }
      if (taps && this.looking) { this.pick = this.cellAt(e.offsetX, e.offsetY); this.onPick(this.pick); this.redraw(); }
      this.gesture.up(e.pointerId);
      this.redraw();
    };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', () => this.setHover(-1));
    cv.addEventListener('wheel', e => { e.preventDefault(); this.zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
    cv.addEventListener('dblclick', () => this.fit());
  }

  setWorld(w: number, h: number, cellM: number, globe: { north: number; south: number } | null): void {
    this.w = w; this.h = h; this.cellM = cellM; this.globe = globe;
    this.pick = this.hover = -1;
    this.resize(); this.fit();
  }

  /** Draw the map's squares from the fields `fields` makes (made once they are drawn). */
  setMap(fields: () => Fields): void {
    this.map?.drop(this.gpu);
    this.map = null;
    this.mapOf = fields;
    this.frames++;
    this.invalidate();
  }

  /** The map's squares, made from `mapOf` the first time they are drawn; null: none. */
  private squares(): FieldWindow | null {
    if (!this.map && this.mapOf) this.map = new FieldWindow(this.mapOf());
    return this.map;
  }

  /** Draw in view `look`. */
  setLook(look: MapLook): void { this.look = look; this.invalidate(); }

  /** The map class of each square (earth.ts `CLASSES`), as the GPU colours the map's squares now. */
  mapClasses(): Promise<Uint8Array> {
    const done = new Promise<Uint8Array>(resolve => this.asked.push(resolve));
    this.invalidate();
    return done;
  }

  /** Draw the live map `land` in place of the map's squares (null: the squares). */
  setLand(land: Land | null): void {
    if (this.land !== land) this.land?.stop(this.gpu);
    this.land = land;
    this.invalidate();
  }

  /** The part of the map in view. */
  view(): View {
    const { cam, w, h } = this, x0 = Math.max(0, -cam.ox / cam.s), y0 = Math.max(0, -cam.oy / cam.s);
    const x1 = Math.min(w, (this.cv.clientWidth - cam.ox) / cam.s), y1 = Math.min(h, (this.cv.clientHeight - cam.oy) / cam.s);
    return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0), s: cam.s, zoom: cam.s / this.fitScale() };
  }

  fit(): void {
    const [top, right, bottom, left] = this.covered, freeW = this.cv.clientWidth - left - right, freeH = this.cv.clientHeight - top - bottom;
    const [x0, y0, x1, y1] = this.fillScreen && this.focus ? this.focus : [0, 0, this.w, this.h];
    const k = this.fillScreen ? Math.min(freeW / (x1 - x0), freeH / (y1 - y0)) || 1 : this.fitScale();
    this.cam = { s: k, ox: left + freeW / 2 - ((x0 + x1) / 2) * k, oy: top + freeH / 2 - ((y0 + y1) / 2) * k };
    this.fitted = true; this.invalidate();
  }

  /** Draw the map out to the screen's edges and fit it to `focus` (squares: x0, y0, x1, y1; null: the whole map), or
   * not (`fill` false: the map on the page, fitted whole). */
  setFill(fill: boolean, focus: [number, number, number, number] | null): void {
    this.fillScreen = fill; this.focus = focus;
    if (this.fitted && this.w) this.fit(); else this.invalidate();
  }

  /** The controls over the map now cover its edges `covered` (css px: top, right, bottom, left); a fitted map fits
   * anew. */
  setCovered(covered: [number, number, number, number]): void {
    if (covered.every((v, k) => v === this.covered[k])) return;
    this.covered = covered;
    if (this.fitted && this.w) this.fit(); else this.redraw();
  }

  /** Fly the camera to place (x, y), squares, at `s` css px a square (as `limit` allows), the place coming to rest at
   * css px (px, py) of the map's canvas; the flight eases over `LOOK_MS`, its scale on a log scale. */
  lookAt(x: number, y: number, s: number, px: number, py: number): void {
    schedule.cancel(this.flight);
    const from = { ...this.cam }, to = this.limit(s), t0 = performance.now();
    const [fx, fy] = this.placeAt(px, py);
    const step = () => {
      const t = Math.min(1, (performance.now() - t0) / LOOK_MS), e = t * t * (3 - 2 * t);
      const k = from.s * (to / from.s) ** e, cx = fx + (x - fx) * e, cy = fy + (y - fy) * e;
      this.cam = { s: k, ox: px - cx * k, oy: py - cy * k };
      this.fitted = false; this.moved(); this.invalidate();
      if (t < 1) this.flight = schedule.next(step);
    };
    this.flight = schedule.next(step);
  }

  /** The place in the middle of the part of the map the controls leave free, squares. */
  sightAt(): [number, number] {
    const [top, right, bottom, left] = this.covered;
    return this.placeAt((left + this.cv.clientWidth - right) / 2, (top + this.cv.clientHeight - bottom) / 2);
  }

  /** The last picture of the map drawn, read back from the card (the GPU's canvas itself is cleared once shown); null:
   * none. */
  async picture(): Promise<MapPicture | null> {
    const last = this.last, gpu = this.gpu, { s, ox, oy } = this.cam;
    if (!last || !gpu) return null;
    const p = { ...last, t: this.beat.shownOf(last.t) ?? last.t };
    const box: MapPicture['box'] = [ox + p.x * s, oy + p.y * s, p.w * s, p.h * s];
    return { w: p.t.w, h: p.t.h, data: await gpu.read(p.t), box };
  }

  /** The place under css px (x, y) of the map's canvas, squares. */
  placeAt(x: number, y: number): [number, number] { return [(x - this.cam.ox) / this.cam.s, (y - this.cam.oy) / this.cam.s]; }

  /** The share of the screen's pixels along each axis the map is drawn at now. */
  get drawnAt(): number { return this.pace.share; }

  /** Draw the map anew at the next frame, on the GPU and over it. */
  invalidate(): void { this.gpuDue = true; this.redraw(); }
  /** Forget the pictures of the area about the view and of the whole map (they show a fire as it was): they are drawn
   * again once the view rests. */
  forgetAround(): void { this.rings = RINGS.map(() => null); this.whole = null; this.aroundGen++; this.invalidate(); }

  /** Draw the map anew at the next frame though a sharp picture of this same view is being drawn (`sharpen`, which a
   * playing world's frames leave to finish): the player changed the world, and sees it at once, drawn whole (at fewer
   * second, as a held brush makes, would stop before it is done each time. The pictures about the view are drawn again
   * once it rests. */
  showNow(): void {
    this.sharpening = null; this.resting = false; this.sharpOf = ''; this.aroundGen++;
    schedule.cancel(this.sharpTimer);
    this.invalidate();
  }

  /** Something began that moves in view (a flood's course): the one timer looks at what is wanted of it again. */
  wake(): void { this.betweenSoon(); }

  /** Draw what lies over the map anew at the next frame (the GPU's picture stays). */
  redraw(): void { if (!this.raf) this.raf = schedule.next(() => { this.raf = 0; this.draw(); }); }

  private fitScale = () => {
    const [top, right, bottom, left] = this.covered;
    return Math.min((this.cv.clientWidth - left - right) / this.w, (this.cv.clientHeight - top - bottom) / this.h) * 0.94 || 1;
  };
  private dpr = () => window.devicePixelRatio || 1;
  /** The pixels of the map's canvas a css pixel (`MOST_DRAWN_PX`). */
  private drawnDpr = () => Math.min(this.dpr(), MOST_DRAWN_PX);

  private resize(): void {
    for (const [c, d] of [[this.gpuCv, this.drawnDpr()], [this.cv, this.dpr()]] as const) if (c) { c.width = Math.round(this.cv.clientWidth * d); c.height = Math.round(this.cv.clientHeight * d); }
    if (this.fitted && this.w) this.fit();
  }

  private cellAt(px: number, py: number): number {
    let x = Math.floor((px - this.cam.ox) / this.cam.s);
    const y = Math.floor((py - this.cam.oy) / this.cam.s);
    if (this.globe && !this.fitted) x = ((x % this.w) + this.w) % this.w; // the map repeats east and west
    return x >= 0 && y >= 0 && x < this.w && y < this.h ? y * this.w + x : -1;
  }

  /** The view moved now. */
  private moved(): void {
    const now = performance.now();
    if (now - this.movedAt >= MOVE_REST_MS) this.movedDrawAt = now;
    this.movedAt = now;
    this.painterMoved();
  }

  private setHover(i: number): void { if (i !== this.hover) { this.hover = i; this.onHover(i); this.redraw(); } }

  /** The scale a camera may take nearest `s`, css px a square: from `LEAST_ZOOM` of the fit to `MOST_PX_PER_M`. */
  private limit(s: number): number { return Math.min(Math.max(s, this.fitScale() * LEAST_ZOOM), MOST_PX_PER_M * this.cellM); }

  private zoomAt(px: number, py: number, k: number): void {
    const c = this.cam, s = this.limit(c.s * k);
    c.ox = px - ((px - c.ox) / c.s) * s; c.oy = py - ((py - c.oy) / c.s) * s; c.s = s;
    this.fitted = false; this.moved(); this.invalidate();
  }

  /** Whether one of pictures `pics` of this look covers the map in view (its copies at `xs`, css px) at least as sharp
   * as a frame drawn at `QUICK_SCALE`. */
  private coversView(pics: (Pic | null)[], xs: number[]): boolean {
    const { s, ox, oy } = this.cam, look = this.lookKey(), least = this.drawnDpr() * QUICK_SCALE;
    const x0 = Math.max(0, xs[0]), x1 = Math.min(this.cv.clientWidth, xs[0] + xs.length * this.w * s);
    const y0 = Math.max(0, oy), y1 = Math.min(this.cv.clientHeight, oy + this.h * s);
    return pics.some(p => p !== null && p.look === look && p.t.w / (p.w * s) >= least
      && ox + p.x * s <= x0 + 1 && ox + (p.x + p.w) * s >= x1 - 1 && oy + p.y * s <= y0 + 1 && oy + (p.y + p.h) * s >= y1 - 1);
  }

  /** Hold back what is sent to the card (the ground's tiles, the layers of its detail, the programs made ahead) while
   * the view moves (`held`), so the moved picture's frames find the card free; once it rests they are sent. */
  private hold(held: boolean): void {
    if (this.land) this.land.tiles.held = held;
    detailHeld(held);
    this.gpu?.holdWarming(held);
  }

  /** Draw the map: on the GPU if it is due, and what lies over it. */
  private draw(): void {
    if (!this.w) return;
    this.gesture.apply();
    const { ctx, cam, w } = this, d = this.dpr(), span = w * cam.s, W = this.cv.clientWidth, H = this.cv.clientHeight;
    // Once moved, a globe is drawn again east and west of itself, so panning round it shows no seam.
    const wrap = this.globe !== null && !this.fitted;
    if (wrap) cam.ox = (((cam.ox % span) - span) % span);
    const { s, ox, oy } = cam, xs: number[] = [ox];
    if (wrap) for (let x = ox + span; x < W; x += span) xs.push(x);
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, W, H);
    // While the sharp picture of this same view is being drawn or about to be (the world stepped or a tile came
    // meanwhile: the camera did not move), it is left to finish, and the frame stays due till it is whole (`sharpen`):
    // tiles that come one after another never keep the map from getting sharp.
    const viewed = this.viewKey(xs);
    const held = this.pace.share < 1 && !this.asked.length && (this.sharpening?.key === viewed || (this.resting && this.restOf === viewed));
    const now = performance.now(), moving = now - this.movedAt < MOVE_REST_MS && this.last?.look === this.lookKey();
    this.hold(moving);
    if (!held && this.gpuDue) between.unpin();
    if (held) { /* (stays due) */ } else if (this.gpu && this.gpuDue && moving) {
      // The view moves: on a fast card the map drawn anew whenever the card is free (`MOVE_DRAW_SHARE`); else the last
      // picture moved with it, over those of the area about it (the widest lowest) and of the whole map, at every
      // frame (a few textured rectangles: it does not wait for the card); the map drawn anew at `moveScale` once the
      // card is free, every `MOVE_REDRAW_MS`, or at once where none of them covers the view sharp enough (a zoom out
      // past them); and the map drawn anew once the view rests.
      const pics = [this.whole, ...[...this.rings].reverse(), this.last];
      const fast = this.pace.share >= 1 && this.pace.known && this.pace.fullMs <= MOVE_DRAW_SHARE * FRAME_BUDGET_MS;
      // (One drawn on its cadence goes though the card still draws the frames shown moved, which are cheap: so it comes
      // on a card that is never quite free as the view moves; but never before the last one drawn anew is whole.)
      const due = this.movedDrawn && (now - this.movedDrawAt >= this.moveRedrawMs() || (!this.gpu.busy && !this.coversView(pics, xs)));
      if (!this.gpu.busy && fast) { this.stopPictures(); this.fade = this.fadeFrom = null; this.drawGpu(this.gpu, xs, this.drawnDpr(), 'whole'); }
      else if (due) { this.stopPictures(); this.movedDrawAt = now; this.drawGpu(this.gpu, xs, this.drawnDpr(), 'quick'); }
      else this.showMoved(this.gpu, pics);
      schedule.cancel(this.moveTimer);
      this.moveTimer = schedule.after(this.movedAt + MOVE_REST_MS - now + 1, () => this.redraw());
    } else if (this.gpu && this.gpuDue && this.gpu.busy) {
      // A frame is sent only once the card has drawn the last, so frames never pile up in its queue; till then the
      // frame stays due and is drawn as soon as the card is free.
      if (!this.waitingCard) { this.waitingCard = true; this.gpu.idle().then(() => { this.waitingCard = false; this.redraw(); }); }
    } else if (this.gpu && this.gpuDue) {
      this.gpuDue = false;
      schedule.cancel(this.sharpTimer);
      this.resting = false;
      this.sharpening = null;
      // A view whose sharp picture is whole (the world stepped, a tile came: the camera did not move) is drawn sharp
      // again over it, so a playing world's map stays sharp on a slow card; else the frame is drawn whole first.
      // (A frame that draws with programs the last went without may cost far more than the last one timed: it is
      // drawn whole at fewer pixels first, and timed, as a frame after the ground's detail came is, `sendDetail`.)
      const again = this.pace.share < 1 && this.sharpOf === viewed && !this.asked.length && !this.wentWithout;
      timed('draw', () => (again ? this.sharpenSoon(xs, this.drawnDpr()) : this.drawGpu(this.gpu!, xs, this.drawnDpr())));
    }
    this.overlay?.(ctx, ox, oy, s);
    if (this.globe) this.latitudeLines(ox, oy, xs.length * span);
    for (const [i, col] of [[this.pick, '#fff'], [this.hover, '#000']] as const) {
      if (i < 0 || !this.looking || this.paint?.on()) continue;
      ctx.lineWidth = 1.5; ctx.strokeStyle = col;
      for (const x of xs) ctx.strokeRect(x + (i % w) * s - 0.5, oy + Math.floor(i / w) * s - 0.5, s + 1, s + 1);
    }
    this.scaleBar();
    const v = this.view(), key = [v.x, v.y, v.w, v.h, v.s].join();
    if (key !== this.seen) { this.seen = key; this.onView(v); }
  }

  /** The map on the GPU: the background, the live map or the map's squares (a copy at each of
   * `xs`, css px), the layer over them; and the map's classes if they were asked for. While frames take the GPU longer
   * than `FRAME_BUDGET_MS` the map is drawn at fewer pixels than the screen's and stretched onto it: the same picture,
   * softer, as every program chooses its detail by the screen's pixel; once the view rests it is drawn anew at the
   * screen's pixels (`sharpen`). A frame drawn as the view moves (`moving`) is neither sharpened nor followed by the
   * pictures about the view: a `quick` one at `moveScale`, not timed, comes in over what the screen showed; a `whole`
   * one as the view at rest (on a fast card, `MOVE_DRAW_SHARE`), shown at once. */
  private drawGpu(gpu: HeldGpu, xs: number[], d: number, moving: 'quick' | 'whole' | null = null): void {
    const { cam: { s, ox, oy } } = this, W = this.gpuCv!.width, H = this.gpuCv!.height, quick = moving === 'quick';
    const r = quick ? this.moveScale() : this.pace.share, k = d * r, tw = Math.max(1, Math.round(W * r)), th = Math.max(1, Math.round(H * r));
    // (Drawn into a texture at the screen's pixels too, so a moving view can show it moved, `showMoved`.)
    const picture = this.spare(gpu, this.pictures, tw, th);
    const waiting: string[] = [];
    // (Its moving water is written beside it where it will be moved: a frame of a view at rest, at the screen's pixels.)
    const motion = moving === null && r >= 1 && this.land ? this.motionOf(gpu, picture) : null;
    this.keyframe();
    // (A frame drawn whole is timed on the card, one at a time: `time`.)
    const timer = quick || this.timing ? null : gpu.timer();
    if (timer) this.timing = true;
    const parts = timer ? new FrameParts(gpu) : null;
    gpu.begin();
    this.layer?.prepare(gpu, ox, oy, s, k, d, this.cv.clientWidth, this.cv.clientHeight, this.fireTime(), waiting);
    parts?.mark();
    // While a tile of the ground fades in, the map is drawn again at each frame; none fades where the card cannot
    // draw a frame at the screen's pixels in time (it would draw nothing but fades while tiles come).
    if (this.land) this.land.tiles.fades = r >= 1;
    const fading = this.land?.tiles.fading(performance.now()) ?? false;
    if (fading) this.invalidate();
    const p = this.drawMap(gpu, { into: picture, data: motion?.data, copies: motion?.copies }, xs, k, d, [tw, th], waiting);
    p.end();
    parts?.mark();
    if (this.layer) this.live.cover(gpu, this.layer, picture);
    parts?.mark();
    this.last = picOf(picture, this.cam, k, this.lookKey(), motion);
    this.present(gpu, this.fadeFrom);
    this.fadeFrom = null;
    const squares = this.asked.length ? this.squares() : null;
    if (squares) this.readClasses(gpu, squares);
    if (this.windowAsk) this.readWindow(gpu);
    gpu.submit();
    if (timer) this.time(timer, r);
    if (quick) { this.movedDrawn = false; gpu.done().then(() => { this.movedDrawn = true; }); }
    if (moving) return;
    // The ground's detail is held only while the view is close enough to show it.
    detailSeen(this.cellM / (s * d));
    if (r < 1 && !fading && !waiting.length) {
      this.resting = true;
      this.restOf = this.viewKey(xs);
      this.sharpTimer = schedule.after(REST_MS, () => { this.resting = false; this.sharpenSoon(xs, d); });
    } else if (r >= 1 && !fading && !waiting.length) this.aroundSoon();
    this.drawWhenMade(gpu, waiting);
    this.betweenSoon();
  }

  /** Draw the map anew once the programs `waiting` that the frame just drawn went without are made (looked at every
   * `MADE_POLL_MS`); till then it stays due. So no frame waits for a program to be made: it draws without it. */
  private drawWhenMade(gpu: Gpu, waiting: string[]): void {
    schedule.cancel(this.madeTimer);
    this.wentWithout = waiting.length > 0;
    if (!waiting.length) return;
    this.gpuDue = true;
    const look = () => {
      if (waiting.every(name => gpu.ready(name))) { this.fadeNext(); this.redraw(); }
      else this.madeTimer = schedule.after(MADE_POLL_MS, look);
    };
    this.madeTimer = schedule.after(MADE_POLL_MS, look);
  }

  /** The moving water of the picture `t` the map is drawn into now, at the real time of the clock the draw is held to
   * (between.ts): its two textures, and the places of the copies of the map the draw fills in (`drawMap`). */
  private motionOf(gpu: Gpu, t: Texture): Motion {
    const m = between.now();
    return { data: this.beat.dataFor(gpu, t), copies: [], at: m.realS, share: m.share, wind: this.land?.windNow() ?? null };
  }

  /** Whether the water moves in real time: the page is seen, the map shows the earth, moving water shows in view (land.ts
   * `watered`), the clock is not held (a picture of the tool, `between.hold`) and the card keeps up (pace.ts
   * `WaterPace`). Then each picture shown is lit at the real time now (`lit`), while the world plays as while it stands
   * still: the water moves as the live layer does, never by the pictures that fade in over each other. */
  private waterLive(): boolean {
    const v = this.view(), land = this.land;
    return !document.hidden && !!land && this.look.mode === 'earth' && !this.beat.pace.stopped(performance.now()) && !between.isHeld()
      && land.watered(v.x, v.y, v.w, v.h, this.cellM / (v.s * this.drawnDpr()));
  }

  /** Whether the water's own beat draws the screen anew (`beatNow`): the water moves (`waterLive`), the last picture drawn
   * holds moving water, the view rests and no picture comes in over another (each frame of a fade lights its pictures). */
  private waterWanted(): boolean {
    const last = this.last;
    return !!last?.motion && last.look === this.lookKey() && performance.now() - this.movedAt >= MOVE_REST_MS && !this.fade && this.waterLive();
  }

  /** Draw the water's light at the real time now over the last picture drawn, and show it in its place; whether it was
   * drawn. A card still drawing the last frame leaves the beat out. */
  beatNow(): boolean {
    const gpu = this.gpu, last = this.last;
    if (!gpu || !this.land || !last?.motion || gpu.busy || this.fade) return false;
    const before = this.beat.litAt(last.t);
    this.compose(gpu, [last], 1, null, true);
    gpu.submit();
    return this.beat.litAt(last.t) !== before;
  }

  /** Pictures `pics`, each with its moving water lit at the real time now where the water moves (`waterLive`) and the
   * light it shows is a step old (`WaterPace`), or at once (`now`): each in place of its picture the texture its last
   * beat was drawn into, where it has one. While the view moves no beat is drawn (its frames stay light on the card). */
  private lit(gpu: HeldGpu, pics: Pic[], now: boolean): Pic[] {
    const land = this.land, look = this.lookKey(), at = performance.now();
    if (!land) return pics;
    const due = now || (at - this.movedAt >= MOVE_REST_MS && this.waterLive()), step = BEAT_EARLY * 1000 / this.beat.pace.fps();
    return pics.map(p => {
      if (!p.motion || p.look !== look) return p;
      if (due && (now || at - (this.beat.litAt(p.t) ?? -Infinity) >= step)) this.beat.draw(gpu, land, p.t, p.motion, this.cellM);
      const anim = this.beat.shownOf(p.t);
      // (A beat's texture has one level: shown smaller, it reads that.)
      return anim ? { ...p, t: anim, mipped: true } : p;
    });
  }

  /** The keyframe of the world's blend (between.ts) the map shows from now on: the next where it is due, and the picture
   * that follows comes in over the last by an even fade till the clock reaches its share (`nextFade`). A new frame of the
   * world starts the blend at share 0 (what the screen shows) or, where it is shown at once, at 1. The number of keyframes
   * a blend has (`keyCount`) is set here from what a whole draw costs. */
  private keyframe(): void {
    if (this.keysFor !== between.frames) { this.keysFor = between.frames; this.keyShare = between.running() ? 0 : 1; }
    between.setKeys(this.keyCount());
    const next = between.nextKey(this.keyShare);
    if (next && next.wait <= 0) { this.keyShare = next.share; this.nextFade = { ms: next.ms, even: true }; this.fadeNext(); }
    between.show(this.keyShare >= 1 && !between.running() ? null : this.keyShare);
  }

  /** How many keyframes a blend has: as many as the card draws whole in `KEY_BUDGET` of the time it takes (at most
   * `KEYS_MOST`); one (the latest frame, come in over the frame before by an even fade) where the map is drawn at fewer
   * pixels than the screen's, or no draw has been timed yet. */
  private keyCount(): number {
    if (this.pace.share < 1 || !this.pace.known) return 1;
    return Math.min(KEYS_MOST, Math.max(1, Math.floor((KEY_BUDGET * between.length()) / Math.max(this.pace.fullMs, 1))));
  }

  /** Draw the next keyframe of the world's blend when its time comes (between.ts `nextKey`), or the layer's next step
   * where it moves in real time (`GpuLayer.moving`: a gait), whichever is sooner: the one timer of every timed layer, and of the
   * animations that beat over the picture drawn (`ticks`). The page is seen and, for the layer's moves, the map is drawn
   * at the screen's own pixels. */
  private betweenSoon(): void {
    schedule.cancel(this.keyTimer);
    if (document.hidden) return;
    const now = performance.now();
    const next = this.keysFor === between.frames ? between.nextKey(this.keyShare) : null;
    const step = this.pace.share < 1 ? null : this.layer?.moving?.() ?? null;
    const drawn = Math.min(next ? next.wait + 1 : Infinity, step === null ? Infinity : step - (now % step) + 1);
    const wait = Math.min(drawn, this.ticks.wait(now));
    if (wait === Infinity) return;
    this.keyTimer = schedule.after(wait, () => {
      this.ticks.run(performance.now());
      if (drawn <= wait + 1) this.invalidate(); else this.betweenSoon();
    });
  }

  /** Whether the live layer (animals, flames: live-pass.ts) is drawn again at its own pace: some layer of it moves in view
   * (`LivePass.moving`) and the page is seen and the map is drawn at the screen's own pixels (or the layer moves wherever,
   * `LivePass.always`); or it went without a program
   * that is not made yet (it is looked at every `MADE_POLL_MS`). */
  private liveWanted(): boolean {
    return !document.hidden && (this.liveWaiting || ((this.pace.share >= 1 || this.live.always()) && this.live.moving() !== null));
  }

  /** How often the live layer is drawn again, times a second (`liveWanted`). */
  private liveFps(): number { return 1000 / (this.liveWaiting ? MADE_POLL_MS : this.live.moving() ?? MADE_POLL_MS); }

  /** Draw the live layer anew over the last picture, as the water's beat does (`compose`), unless it was drawn within
   * `LIVE_FRESH` of its step, the card is busy (it is drawn at the next), a whole map is due or being drawn (it shows the
   * live layer itself), a picture is coming in or the view moves (each frame of those draws it). */
  private liveFrame(): void {
    const gpu = this.gpu, last = this.last;
    if (!gpu || !last || last.look !== this.lookKey()) return;
    if (this.gpuDue || this.fade || performance.now() - this.movedAt < MOVE_REST_MS || gpu.busy) return;
    if (performance.now() - this.liveAt < LIVE_FRESH * 1000 / this.liveFps()) return;
    gpu.begin();
    this.compose(gpu, [last], 1);
    gpu.submit();
  }

  /** The view the map is drawn in, as text: the camera, the canvas, the copies and the look. */
  private viewKey(xs: number[]): string {
    const { cam, look } = this;
    return [cam.s, cam.ox, cam.oy, this.gpuCv?.width, this.gpuCv?.height, xs.length, look.mode, look.layer, look.ground].join();
  }

  /** Once the frame the map was last asked for is whole on the screen: drawn, and where the map is drawn at fewer
   * pixels than the screen's, its sharp picture drawn too; or after `SHOWN_MOST_MS` where the view moved (a view that
   * moves is never sharp). The world's worker posts its next frame then (live.ts `drawn`). */
  async shown(): Promise<void> {
    const t0 = performance.now();
    for (;;) {
      await this.gpu?.idle();
      // (A sharp picture being drawn is waited for whole, however long its card takes: it shows nothing till then.)
      if (!(this.gpuDue || this.resting || this.sharpening) || (!this.sharpening && performance.now() - t0 > SHOWN_MOST_MS)) return;
      await new Promise<void>(go => schedule.after(SHOWN_POLL_MS, () => go()));
    }
  }

  /** Whether the picture is whole: no ground tile in view and no detail still to come, no tile fading in, no frame due,
   * drawn, timed or being made sharp (the loading screen lifts, and the picture tool takes its picture, only then). */
  settled(): boolean {
    const tiles = this.land?.tiles;
    if (tiles && (tiles.toCome() > 0 || tiles.fading(performance.now()))) return false;
    return !detailComing() && !this.gpuDue && !this.raf && !this.timing && !this.resting && !this.sharpening && !this.liveWaiting && !this.live.unread();
  }

  /** Whether a picture was drawn whole with every program it draws with (none still being made). */
  programsMade(): boolean { return this.last !== null && !this.wentWithout; }

  /** Start drawing the map at the screen's own pixels, in tiles each of about `SHARPEN_MS` on the GPU, into a texture
   * out of sight, shown once whole: the screen never shows a picture sharp in part (a tile drawn sharp, then the
   * stretched picture again as the view moves, flickers), and a picture of one date all over. */
  private sharpenSoon(xs: number[], d: number): void {
    const gpu = this.gpu, W = this.gpuCv!.width, H = this.gpuCv!.height, tiles = this.tilesOf(W, H);
    if (!gpu) return;
    if (this.sharp?.w !== W || this.sharp.h !== H) this.sharpOf = '';
    // All the sharp picture's tiles show one moment: the flow's signs where they stood and the world's frames at the
    // keyframe it began at.
    this.keyframe();
    between.pin();
    const into = this.spare(gpu, this.sharps, W, H), motion = this.motionOf(gpu, into);
    // What the layer works out before its draws holds for the whole view, so it is worked out once for all the tiles
    // (a new frame stops them); a program it goes without is waited for as a whole frame's is (`drawWhenMade`).
    const { cam: { s, ox, oy } } = this, waiting: string[] = [];
    gpu.begin();
    this.layer?.prepare(gpu, ox, oy, s, d, d, this.cv.clientWidth, this.cv.clientHeight, this.fireTime(), waiting);
    this.drawWhenMade(gpu, waiting);
    const job = { tiles, xs, d, key: this.viewKey(xs), into, ms: 0, cam: { ...this.cam }, motion };
    this.sharpening = job;
    this.sharpen(job);
  }

  /** The look the map is drawn in and the canvas's size, as text: a picture of another can not be shown moved. */
  private lookKey(): string {
    const { look } = this;
    return [look.mode, look.layer, look.ground, this.gpuCv?.width, this.gpuCv?.height].join();
  }

  /** Drop picture texture `t` on `gpu`, and forget it as a picture shown. */
  private dropPicture(gpu: Gpu, t: Texture): void {
    if (this.last?.t === t) this.last = null;
    this.beat.forget(gpu, t);
    if (this.fade?.from.some(p => p.t === t)) this.fade = null;
    if (this.fadeFrom?.some(p => p.t === t)) this.fadeFrom = null;
    this.live.forget(gpu, t);
    gpu.drop(t);
  }

  /** Texture `t` is about to be drawn into: a fade that reads it ends, the last picture shown whole, and what the
   * next picture was to come in over holds it no more (a fade never shows what is drawn into it meanwhile). */
  private drawingInto(gpu: HeldGpu, t: Texture): void {
    if (this.fadeFrom?.some(p => p.t === t)) this.fadeFrom = this.fadeFrom.filter(p => p.t !== t);
    if (this.fadeFrom?.length === 0) this.fadeFrom = null;
    if (!this.fade?.from.some(p => p.t === t)) return;
    this.fade = null;
    this.present(gpu, null);
  }

  /** The next picture drawn whole comes in over the last (it draws what the last went without: the ground's detail, a
   * program), so it does not change at once. */
  private fadeNext(): void { this.fadeFrom ??= this.last ? [this.last] : null; }

  /** Stop the pictures drawn over frames: the sharp picture (and the rest before it) and those about the view. */
  private stopPictures(): void {
    schedule.cancel(this.sharpTimer);
    schedule.cancel(this.aroundTimer);
    this.aroundRun++;
    this.aroundFor = '';
    this.resting = false;
    this.sharpening = null;
  }

  /** Show on the screen pictures `pics` (those of this look, in order, each over the last) where the camera puts the
   * squares they hold now, over the map's background; the sharp picture being drawn of the view before is stopped. A
   * picture drawn anew as the view moves that is still coming in (`present`) goes on coming in over what it came in
   * over, moved alike, at the next frames. */
  private showMoved(gpu: HeldGpu, pics: (Pic | null)[]): void {
    this.stopPictures();
    schedule.cancel(this.fadeFrame);
    const look = this.lookKey(), f = this.fade, a = this.faded();
    this.fadeFrom = pics.filter((p): p is Pic => p?.look === look);
    if (f && a < 1 && this.last?.look === look) {
      this.compose(gpu, [...f.from.filter(p => p.look === look), this.last], a);
      this.redraw();
    } else {
      this.fade = null;
      this.compose(gpu, this.fadeFrom, 1);
    }
    gpu.submit();
  }

  /** Draw on the screen, or into texture `into` of the screen's size, pictures `pics`, each over the last, where the
   * camera puts the squares they hold now, over the map's background; the last of them covering what is under it by
   * `alpha`. Each fades out towards its edges that lie inside the screen (picture.wgsl), so a picture never ends on a
   * line. */
  private compose(gpu: HeldGpu, pics: Pic[], alpha: number, into: Texture | null = null, beatNow = false): void {
    // (On the screen each picture shows its moving water as it stands now, `lit`.)
    const shown = into ? pics : this.lit(gpu, pics, beatNow);
    const d = this.drawnDpr(), { s, ox, oy } = this.cam, q = gpu.pass(into, [...openSea(), 1]);
    let top: number[] = [];
    shown.forEach((p, i) => {
      // (Shown smaller than it was drawn, the picture reads its mip levels: made the first time.)
      if (!p.mipped && p.t.w > p.w * s * d * (1 + ROUNDED)) { gpu.mipmap(p.t); p.mipped = true; }
      const r = [(ox + p.x * s) * d, (oy + p.y * s) * d, p.w * s * d, p.h * s * d], { rect, src, keep } = this.reach(p, r, d);
      q.draw('picture', { rect, src, alpha: i === pics.length - 1 ? alpha : 1, binds: { [BIND.picture]: p.t, [BIND.pictureSampler]: 'smooth', [BIND.keep]: keep.buffer } }, true);
      top = r;
    });
    q.end();
    // (The live layer is drawn over the screen, over the newest picture: its trees hide what stands behind them.)
    if (!into && pics.length) this.drawLive(gpu, pics[pics.length - 1], top);
  }

  /** Draw the live layer over the screen, which `compose` just drew picture `pic` on at `rect` (px: x, y, w, h), as the
   * camera stands now: from the page's own clock, never faded. The next frame of it is the timer's (`ticks`). */
  private drawLive(gpu: Gpu, pic: Pic, rect: number[]): void {
    const { s, ox, oy } = this.cam, d = this.drawnDpr(), waiting: string[] = [];
    if (this.land) this.land.drawn = d;
    const frame = { gpu, ox, oy, s, d, w: this.cv.clientWidth, h: this.cv.clientHeight, map: { w: this.w, h: this.h, cellM: this.cellM }, layerView: this.look.mode === 'layer', waiting };
    this.live.draw(gpu, frame, { rect, trees: this.live.treesIn(pic.drawn) });
    this.liveWaiting = waiting.length > 0;
    this.liveAt = performance.now();
    this.betweenSoon();
  }

  /** Where picture `p`, drawn at `r` (px: x, y, w, h), is drawn on a screen of `d` px a css px: past each of its sides
   * that is the map's edge out to the screen's edge while the map is drawn out to them (a globe's east and west edges
   * wrap), with the part of the source that rectangle reads and the part of the picture that holds the map (uv). */
  private reach(p: Pic, r: number[], d: number): { rect: number[]; src: number[]; keep: Uniforms } {
    if (!this.fillScreen) return { rect: r, src: [0, 0, 1, 1], keep: new Uniforms(2).vec4(0, 0, 1, 1).vec4(...openSea(), 1) };
    const W = this.cv.clientWidth * d, H = this.cv.clientHeight * d, ew = this.globe === null;
    const keep = new Uniforms(2).vec4(ew ? Math.max(0, -p.x / p.w) : 0, Math.max(0, -p.y / p.h), ew ? Math.min(1, (this.w - p.x) / p.w) : 1, Math.min(1, (this.h - p.y) / p.h)).vec4(...openSea(), 1);
    const x0 = ew && p.x <= 0 ? Math.min(r[0], 0) : r[0], y0 = p.y <= 0 ? Math.min(r[1], 0) : r[1];
    const x1 = ew && p.x + p.w >= this.w ? Math.max(r[0] + r[2], W) : r[0] + r[2], y1 = p.y + p.h >= this.h ? Math.max(r[1] + r[3], H) : r[1] + r[3];
    return { rect: [x0, y0, x1 - x0, y1 - y0], src: [(x0 - r[0]) / r[2], (y0 - r[1]) / r[3], (x1 - r[0]) / r[2], (y1 - r[1]) / r[3]], keep };
  }

  /** Show the last picture drawn: where `from` is given (what the screen showed before it), it comes in over that in
   * the time `nextFade` asks (`FADE_MS` but for a keyframe of the world's blend), a frame at a time; a fade under way goes on from
   * what it came in over. */
  private present(gpu: HeldGpu, from: Pic[] | null): void {
    if (from?.length && !this.fade) this.fade = { from, at: performance.now(), ...this.nextFade };
    this.nextFade = { ms: FADE_MS, even: false };
    schedule.cancel(this.fadeFrame);
    const paint = () => {
      const look = this.lookKey(), last = this.last;
      if (!last || last.look !== look) return;
      const f = this.fade, a = this.faded();
      if (a >= 1) this.fade = null;
      this.compose(gpu, f && a < 1 ? [...f.from.filter(p => p.look === look), last] : [last], a);
      if (this.fade) this.fadeFrame = schedule.next(() => { paint(); gpu.submit(); });
      else this.trimSides(gpu);
    };
    paint();
  }

  /** How far the fade under way has come now, as the share the picture shown covers what it comes in over: eased in
   * and out, or at an even pace (`nextFade`); 1 where none is under way. */
  private faded(): number {
    const f = this.fade, a = f ? Math.min(1, (performance.now() - f.at) / f.ms) : 1;
    return f?.even ? a : a * a * (3 - 2 * a);
  }

  /** The tiles (x, y, w, h px) a picture of `w` x `h` px at the screen's pixels is drawn in, each of about
   * `SHARPEN_MS` on the GPU (by the time a whole frame at the screen's pixels took) and no less than `TILE_LEAST` px a
   * side: so no draw holds the card long. */
  private tilesOf(w: number, h: number): number[][] {
    const side = Math.max(TILE_LEAST, Math.floor(Math.sqrt((SHARPEN_MS / Math.max(this.pace.fullMs, SHARPEN_MS)) * w * h))), tiles: number[][] = [];
    for (let y = 0; y < h; y += side) for (let x = 0; x < w; x += side) tiles.push([x, y, Math.min(side, w - x), Math.min(side, h - y)]);
    return tiles;
  }

  /** Once the view has rested `AROUND_REST_MS`, draw the pictures shown under the last as the view moves, a tile each
   * time the card is free (`drawAround`), those not still good. A move puts them off; a new frame of the same view
   * leaves the run under way to go on. */
  private aroundSoon(): void {
    const { s, ox, oy } = this.cam, key = [s, ox, oy, this.cv.clientWidth, this.cv.clientHeight, this.lookKey(), this.aroundGen].join();
    if (key === this.aroundFor) return;
    schedule.cancel(this.aroundTimer);
    const run = ++this.aroundRun;
    this.aroundFor = key;
    // (A ring a slow card does not draw is let go: kept, it would show an older world as the view moves.)
    this.aroundOrder = this.pace.fullMs > AROUND_SLOW_MS ? AROUND_SLOW_ORDER : AROUND_ORDER;
    RINGS.forEach((_, i) => { if (!this.aroundOrder.includes(i)) this.rings[i] = null; });
    this.aroundTimer = schedule.after(AROUND_REST_MS, () => this.drawAround(run, 0, null, true));
  }

  /** What picture `a` about the view (`around`) is drawn for, as text: its camera and size, the look, and the changes
   * of the world that make every one stale (`aroundGen`). */
  private aroundKey(a: { cam: Camera; k: number; seen: number; w: number; h: number }): string {
    return [a.cam.s, a.cam.ox, a.cam.oy, a.k, a.seen, a.w, a.h, this.lookKey(), this.aroundGen].join();
  }

  /** Whether picture `i` about the view (`RINGS`, then the whole map), drawn as `a` would draw it, is still good at
   * `now`: drawn for the same (`aroundKey`), and of the world's frame shown or younger than `AROUND_EVERY_MS`. */
  private aroundGood(i: number, a: { cam: Camera; k: number; seen: number; w: number; h: number }, now: number): boolean {
    const o = this.aroundOf[i], pic = i < RINGS.length ? this.rings[i] : this.whole;
    return pic !== null && pic !== undefined && o?.key === this.aroundKey(a) && (o.frame === this.frames || now - o.at <= AROUND_EVERY_MS);
  }

  /** Draw the next tile (`tilesOf`) of the picture of step `step` of `aroundOrder`, of those shown under the last as
   * the view moves (`around`), then go on once the card is free, each into a spare texture of its size (the picture it
   * replaces is shown till it is whole). `tiles` are those of the picture still to draw (null: none drawn yet), `ok`
   * whether all drawn so far had their programs. Nothing where the view moved or a sharp picture is being drawn since
   * run `run` began. A frame of the view that is due goes first: no tile is sent while one is (each tile waits for the
   * card, and so does the frame; the tiles, woken first, would take the card from it every time, and the view would
   * show nothing new till the last ring was drawn: minutes on a slow card). */
  private drawAround(run: number, step: number, tiles: number[][] | null, ok: boolean): void {
    const gpu = this.gpu, now = performance.now(), i = this.aroundOrder[step];
    if (run !== this.aroundRun) return;
    if (!gpu || this.sharpening || now - this.movedAt < AROUND_REST_MS || i === undefined) { this.aroundFor = ''; return; }
    if (gpu.busy || this.gpuDue) { gpu.idle().then(() => nextFrame(() => this.drawAround(run, step, tiles, ok))); return; }
    const a = this.around(i);
    if (!a || (!tiles && this.aroundGood(i, a, now))) { this.drawAround(run, step + 1, null, true); return; }
    // (One spare of each size: the rings with the view's detail, the other rings, the whole map.)
    const spare = i === RINGS.length ? 2 : RINGS[i] <= RING_AS_VIEW_MOST ? 0 : 1;
    if (!tiles) { this.spares[spare] = this.sized(gpu, this.spares[spare], a.w, a.h, 'around'); tiles = this.tilesOf(a.w, a.h); }
    const t = this.spares[spare]!;
    this.drawingInto(gpu, t);
    ok = this.drawInto(gpu, t, a.cam, a.k, a.seen, tiles.shift()) && ok;
    if (!tiles.length && ok) {
      const pic = picOf(t, a.cam, a.k, this.lookKey());
      if (i < RINGS.length) this.rings[i] = pic; else this.whole = pic;
      this.aroundOf[i] = { key: this.aroundKey(a), at: now, frame: this.frames };
      [this.aroundTex[i], this.spares[spare]] = [t, this.aroundTex[i] ?? null];
    }
    gpu.submit();
    const more = tiles.length > 0;
    gpu.idle().then(() => nextFrame(() => this.drawAround(run, more ? step : step + 1, more ? tiles : null, more ? ok : true)));
  }

  /** Picture `i` of those shown under the last as the view moves: its camera, its pixels a css pixel, the pixels of the
   * screen a css pixel its detail is chosen by, and its size, px; null where none is drawn. The area about the view
   * `RINGS[i]` times its width at the screen's pixels (none where the whole map's picture is as sharp: its ring is let
   * go), with the view's own detail at `RING_AS_VIEW_SCALE` of the screen's pixels up to `RING_AS_VIEW_MOST`, then the whole
   * map. */
  private around(i: number): { cam: Camera; k: number; seen: number; w: number; h: number } | null {
    const wide = Math.max(this.w, this.h), d = this.drawnDpr();
    if (i < RINGS.length) {
      // About the view's middle, `n` times as many squares across.
      const n = RINGS[i], { s, ox, oy } = this.cam, cw = this.cv.clientWidth / 2, ch = this.cv.clientHeight / 2;
      const asView = n <= RING_AS_VIEW_MOST, r = asView ? RING_AS_VIEW_SCALE : 1;
      if ((s / n) * d * r <= WHOLE_PX / wide) { this.rings[i] = null; return null; }
      // (A css pixel of the ring takes n of the view's: at n times the screen's pixels, the ring's metres a pixel of
      // detail are the view's.)
      const seen = asView ? n * d : d, w = Math.round(this.gpuCv!.width * r), h = Math.round(this.gpuCv!.height * r);
      return { cam: { s: s / n, ox: cw - (cw - ox) / n, oy: ch - (ch - oy) / n }, k: (d * w) / this.gpuCv!.width, seen, w, h };
    }
    return { cam: { s: WHOLE_PX / wide, ox: 0, oy: 0 }, k: 1, seen: 1, w: Math.round((WHOLE_PX * this.w) / wide), h: Math.round((WHOLE_PX * this.h) / wide) };
  }

  /** Texture `t`, or a new one where it is not `w` x `h`, for a picture, with its mip levels (a picture shown smaller
   * than it was drawn reads them, `compose`); `label` names it in the cost line (the view's pictures, or those about
   * it). */
  private sized(gpu: Gpu, t: Texture | null, w: number, h: number, label = 'picture'): Texture {
    if (t?.w === w && t.h === h) return t;
    if (t) this.dropPicture(gpu, t);
    return gpu.texture(label, w, h, MAP_TARGET, 1, Math.floor(Math.log2(Math.max(w, h))) + 1, true);
  }

  /** Whether picture texture `t` is the last shown or what a fade comes in over (so it is read, not drawn into). */
  private isShown(t: Texture | null): boolean {
    return t !== null && (this.last?.t === t || !!this.fade?.from.some(p => p.t === t) || !!this.fadeFrom?.some(p => p.t === t));
  }

  /** Let go of the moving water's textures and the trees' depth of the pictures in turn that nothing shows, comes in over
   * or draws into: the beat and the live layer read them of the pictures shown alone, so the card holds them for those
   * (they are made anew when a picture is drawn into again). */
  private trimSides(gpu: Gpu): void {
    for (const t of [...this.pictures, ...this.sharps]) {
      if (!t || this.isShown(t) || this.sharpening?.into === t) continue;
      this.beat.forget(gpu, t);
      this.live.forget(gpu, t);
    }
  }

  /** Of the textures `pool` taken in turns, one that neither the picture shown nor what it comes in over holds, made
   * `w` x `h`: drawing into it cuts no fade short. */
  private spare(gpu: HeldGpu, pool: (Texture | null)[], w: number, h: number): Texture {
    const i = Math.max(0, pool.findIndex(t => !this.isShown(t)));
    pool[i] = this.sized(gpu, pool[i], w, h);
    this.drawingInto(gpu, pool[i]!);
    return pool[i]!;
  }

  /** Draw the map and the layer over it into texture `t` with camera `cam`, `k` of its pixels a css pixel, its detail
   * (the ground's and the plants') chosen as on a screen of `seen` px a css pixel, inside `clip` (x, y, w, h px) where
   * given; false where a program it needs is not made yet (then it is drawn without it). The layer is decided for this
   * draw; the next frame decides it for the view again. */
  private drawInto(gpu: HeldGpu, t: Texture, cam: Camera, k: number, seen: number, clip?: number[]): boolean {
    const was = this.cam, drawn = this.land?.drawn, waiting: string[] = [];
    this.cam = { ...cam };
    gpu.begin();
    this.layer?.prepare(gpu, cam.ox, cam.oy, cam.s, k, seen, t.w / k, t.h / k, this.fireTime(), waiting, clip);
    const p = this.drawMap(gpu, { into: t, clear: [...openSea(), 1], clip }, [cam.ox], k, seen, [t.w, t.h], waiting);
    p.end();
    if (this.layer) this.live.cover(gpu, this.layer, t, clip, false);
    this.cam = was;
    if (this.land && drawn !== undefined) this.land.drawn = drawn;
    return !waiting.length;
  }


  /** Draw the next tile of the sharp picture `job` once the GPU has finished the last, and show the picture once all
   * are; a new frame stops it. */
  private sharpen(job: Sharpening): void {
    const gpu = this.gpu, tile = job.tiles.shift(), W = this.gpuCv!.width, H = this.gpuCv!.height;
    if (this.sharpening !== job || !gpu || !tile || job.into.w !== W || job.into.h !== H) return;
    this.drawingInto(gpu, job.into);
    const p = this.drawMap(gpu, { into: job.into, clip: tile, data: job.motion.data, copies: job.motion.copies }, job.xs, job.d, job.d, [W, H], []);
    p.end();
    if (this.layer) this.live.cover(gpu, this.layer, job.into, tile);
    if (!job.tiles.length) {
      this.sharpening = null; this.sharpOf = job.key;
      this.sharp = job.into;
      // (Sharp over the softer picture of the view it replaces, or the last frame's, which it comes in over.)
      const before = this.last;
      this.last = picOf(this.sharp, job.cam, job.d, this.lookKey(), job.motion);
      this.present(gpu, before ? [before] : null);
      this.aroundSoon();
    }
    gpu.submit();
    // A frame that came due meanwhile is drawn now, over this picture.
    if (!job.tiles.length && this.gpuDue) this.redraw();
    if (!job.tiles.length) this.betweenSoon();
    // The time the whole picture took the GPU is that of a frame at the screen's pixels: the next one's tiles are
    // sized by it (`sharpenSoon`), as the frames drawn whole are timed (`time`).
    const t0 = performance.now(), last = !job.tiles.length;
    gpu.done().then(() => {
      job.ms += performance.now() - t0;
      if (last) this.pace.take(job.ms); else nextFrame(() => this.sharpen(job));
    });
  }

  /** Draw into `target` (of `size` px, `k` px a css px, on a screen of `d` px a css px) the background, and the live
   * map or the map's squares (a copy at each of `xs`, css px); the live map only once its program is made (else it adds
   * it to `waiting`), its detail chosen by the metres a pixel of `d` takes (land.ts `leastOf`). Where the target has
   * data textures the live map writes its moving water to them, in a pass of its own (a program that writes one target
   * is never drawn into several). Returns the pass that goes on drawing into the texture. */
  private drawMap(gpu: Gpu, target: Target, xs: number[], k: number, d: number, size: number[], waiting: string[]): Pass {
    const { cam: { s, oy }, w, h, look } = this;
    // Copies meet on whole pixels, so no thin line shows between them.
    const edge = (c: number) => Math.round((xs[0] + c * w * s) * k);
    if (this.land) this.land.drawn = d;
    const mpp = this.cellM / (s * k), seen = this.cellM / (s * d), under = this.layer?.under(gpu, s, d);
    const missing = this.land ? notMade(gpu, ['land']) : [], made = this.land !== null && !missing.length, least = leastOf(seen);
    waiting.push(...missing);
    // Each copy is drawn over the part of the target it covers, so what a pixel reads of its place (`frameOf`) never
    // runs over more than the target's pixels.
    const frames = xs.map((_, c) => frameOf(edge(c), oy * k, mpp, seen));
    const lands = frames.map(f => this.land?.binds(gpu, look, f));
    const live = lands[0] && under;
    const { into, clear, clip: part, data } = target;
    if (data) gpu.pass(data, [0, 0, 0, 0], part).end();
    let p = gpu.pass(into, clear, part);
    this.drawBackdrop(p, xs, k, size, [edge(0), oy * k, edge(xs.length), (oy + h * s) * k], live ? made : this.mapOf !== null);
    if (live) {
      if (made) xs.forEach((_, c) => {
        const x0 = Math.max(edge(c), 0), x1 = Math.min(edge(c + 1), size[0]), y0 = Math.max(oy * k, 0), y1 = Math.min((oy + h * s) * k, size[1]);
        if (x1 <= x0 || y1 <= y0) return;
        // With the marks of fire on the ground (none in a layer's view, or where no fire is known).
        const fire = this.fire?.groundBinds(gpu, look, frames[c], this.fireTime(), [x1 - x0, y1 - y0]);
        const rect = [x0, y0, x1 - x0, y1 - y0], binds = { ...lands[c]!, ...under, ...fire };
        if (!data) { p.draw('land', { rect, least, binds }, false); return; }
        p.end();
        const q = gpu.pass([into, ...data], undefined, part);
        q.draw('land', { rect, least, binds }, false);
        q.end();
        p = gpu.pass(into, undefined, part);
        if (target.copies && !target.copies.some(o => o.rect.join() === rect.join())) target.copies.push({ rect, frame: frames[c] });
      });
    } else if (this.mapOf) { const squares = this.squares()!; xs.forEach((_, c) => p.draw('earth', { rect: [edge(c), oy * k, edge(c + 1) - edge(c), h * s * k], binds: squares.binds(gpu, look) }, false)); }
    return p;
  }

  /** Draw into pass `p` (as `drawMap`) the background; where the map is drawn over it
   * (`covered`) only outside the map's rectangle `map` (x0, y0, x1, y1 px), which the map covers whole. */
  private drawBackdrop(p: Pass, xs: number[], k: number, size: number[], map: Rect, covered: boolean): void {
    const { cam: { s, ox, oy }, w, h } = this;
    const backdrop = new Uniforms(2).vec4(...openSea()).vec4(ox * k, oy * k, xs.length * w * s * k, h * s * k);
    const [W, H] = size, x0 = Math.min(Math.max(map[0], 0), W), x1 = Math.min(Math.max(map[2], x0), W);
    const y0 = Math.min(Math.max(map[1], 0), H), y1 = Math.min(Math.max(map[3], y0), H);
    const rects = covered ? [[0, 0, W, y0], [0, y1, W, H - y1], [0, y0, x0, y1 - y0], [x1, y0, W - x1, y1 - y0]] : [[0, 0, W, H]];
    for (const rect of rects) if (rect[2] > 0 && rect[3] > 0) p.draw('backdrop', { rect, binds: { [BIND.backdrop]: backdrop.buffer } }, false);
  }

  /** The time the fire's marks on the ground stand at, ms (the clock's, between.ts). */
  private fireTime(): number { return between.now().ms; }

  /** The share of the screen's pixels along each axis the map is drawn anew at as the view moves (`quick`): the most
   * at which the last frames timed would take the card `MOVE_DRAW_SHARE` of `FRAME_BUDGET_MS`, so a frame that follows
   * the view never waits long for it; no more than the screen's pixels, no less than `QUICK_SCALE` (also where none
   * was timed). */
  private moveScale(): number {
    const fits = this.pace.known ? Math.sqrt((MOVE_DRAW_SHARE * FRAME_BUDGET_MS) / Math.max(this.pace.fullMs, 1e-9)) : 0;
    return Math.min(Math.max(fits, QUICK_SCALE), 1);
  }

  /** How often the map is drawn anew as the view moves (`quick`), ms: every `MOVE_REDRAW_MS`, or less often on a card
   * that would spend more than `MOVE_CARD_SHARE` of the time on it (`moveScale`, `Pace.fullMs`). */
  private moveRedrawMs(): number {
    return Math.max(MOVE_REDRAW_MS, (this.pace.fullMs * this.moveScale() ** 2) / MOVE_CARD_SHARE);
  }

  /** Take the time of the frame `timer` timed (`drawGpu`, one at a time), drawn at `r` of the screen's pixels along
   * each axis: the share the next frames are drawn at is chosen by it (pace.ts). */
  private time(timer: { end(): Promise<number | null> }, r: number): void {
    timer.end().then(ms => {
      this.timing = false;
      if (ms === null) return;
      spend('gpu', ms); spend('gpu n', 1);
      if (this.pace.time(ms, r, performance.now())) this.onScale();
    });
  }

  /**
   * THE GROUND LOOK'S ACCESSOR for what draws over the map on a GPU of its own (the waves, wave.wgsl; a card's textures are
   * not shared between contexts): the ground's fine height and standing liquid over `rect` (m from the map's north-west
   * corner: its west, north, width and height), as the map itself reads them (shaders/lib/land.wgsl `ground_at`: the
   * tiles the page shows, at the depth drawn), `n` x `n` texels. Returns the last window read (null before the first), which
   * may be of another rect; asks for a new one, drawn with the next frame and read back, where that does not hold `rect`
   * or is much coarser. Call it every frame from the overlay.
   */
  groundWindow(rect: [number, number, number, number], n: number): GroundWindow | null {
    const got = this.windowGot;
    const covers = got !== null && got.n === n && rect[0] >= got.rect[0] && rect[1] >= got.rect[1] && rect[0] + rect[2] <= got.rect[0] + got.rect[2]
      && rect[1] + rect[3] <= got.rect[1] + got.rect[3] && got.rect[2] <= WINDOW_COARSEST * rect[2]
      && (got.ground === this.land?.contents() || performance.now() - got.at < WINDOW_REFRESH_MS);
    if (!covers && !this.windowBusy && !this.windowAsk) {
      const grow = (WINDOW_MARGIN - 1) / 2;
      this.windowAsk = { rect: [rect[0] - grow * rect[2], rect[1] - grow * rect[3], WINDOW_MARGIN * rect[2], WINDOW_MARGIN * rect[3]], n };
    }
    return got;
  }

  /** Have the ground window's program made (it is large: a card may take seconds to make it), so the first window comes the
   * moment one is asked for. Called as soon as a tool that draws waves is on. */
  warmGroundWindow(): void { if (this.gpu) notMade(this.gpu, ['shore']); }

  /** Draw the ground window asked for (`groundWindow`) and read it back, once the card can (the program is made, the ground's
   * tiles and laws are on it). */
  private readWindow(gpu: Gpu): void {
    const ask = this.windowAsk!, ground = this.land?.lawBinds(gpu);
    if (!ground || notMade(gpu, ['shore']).length) return;
    this.windowAsk = null;
    if (this.windowTex?.w !== ask.n) {
      if (this.windowTex) gpu.drop(this.windowTex);
      this.windowTex = gpu.texture('shore', ask.n, ask.n, 'rgba8unorm', 1, 1, true);
    }
    const p = gpu.pass(this.windowTex);
    p.draw('shore', { rect: [0, 0, ask.n, ask.n], binds: { ...ground, [BIND.window]: new Uniforms(1).vec4(...ask.rect).buffer } }, false);
    p.end();
    this.windowBusy = true;
    const tiles = this.land?.contents() ?? '', at = performance.now();
    gpu.read(this.windowTex).then(data => { this.windowGot = { rect: ask.rect, n: ask.n, data: smoothHeights(data, ask.n), ground: tiles, at }; this.windowBusy = false; });
  }

  /** Draw the classes of the map's squares, a pixel a square, and hand them to those that asked. */
  private readClasses(gpu: Gpu, map: FieldWindow): void {
    const asked = this.asked;
    this.asked = [];
    if (this.classes?.w !== this.w || this.classes.h !== this.h) {
      if (this.classes) gpu.drop(this.classes);
      this.classes = gpu.texture('classes', this.w, this.h, 'rgba8unorm', 1, 1, true);
    }
    const p = gpu.pass(this.classes);
    p.draw('class', { rect: [0, 0, this.w, this.h], binds: map.binds(gpu, this.look) }, false);
    p.end();
    gpu.read(this.classes).then(rgba => {
      const cls = Uint8Array.from({ length: this.w * this.h }, (_, i) => rgba[4 * i]);
      asked.forEach(a => a(cls));
    });
  }

  /** A globe's lines of latitude every LAT_STEP degrees (the equator heavier), named at the map's west edge. */
  private latitudeLines(ox: number, oy: number, width: number): void {
    const { ctx, cam: { s }, h, globe } = this;
    if (!globe) return;
    const { north, south } = globe, left = Math.max(ox, 0);
    ctx.save();
    ctx.font = '11px system-ui, sans-serif'; ctx.textBaseline = 'bottom'; ctx.lineJoin = 'round';
    for (let lat = Math.ceil(south / LAT_STEP) * LAT_STEP; lat <= north; lat += LAT_STEP) {
      const y = oy + ((north - lat) / (north - south)) * h * s;
      if (y <= oy + 1 || y >= oy + h * s - 1) continue; // the poles are the map's edges
      ctx.strokeStyle = '#fff'; ctx.globalAlpha = lat === 0 ? 0.7 : 0.45; ctx.lineWidth = lat === 0 ? 1.5 : 1;
      ctx.setLineDash(lat === 0 ? [] : [5, 4]);
      ctx.beginPath(); ctx.moveTo(ox, y); ctx.lineTo(ox + width, y); ctx.stroke();
      const name = lat === 0 ? '0°' : `${Math.abs(lat)}°${lat > 0 ? 'N' : 'S'}`;
      ctx.setLineDash([]); ctx.globalAlpha = 0.9; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.fillStyle = '#fff';
      ctx.strokeText(name, left + 5, y - 2); ctx.fillText(name, left + 5, y - 2);
    }
    ctx.restore();
  }

  /** The page's ink (css `--ink`), read once. */
  private ink: string | null = null;
  private scaleBar(): void {
    const { ctx, cam: { s }, cellM } = this, target = (96 / s) * cellM; // metres for ~96 px
    const p = 10 ** Math.floor(Math.log10(target)), m = [1, 2, 5, 10].map(k => k * p).reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a));
    const px = (m / cellM) * s, x = this.covered[3] + SCALE_MARGIN_PX, y = this.cv.clientHeight - this.covered[2] - SCALE_MARGIN_PX;
    // (On the page in the ink's colour; over the map drawn out to the screen's edges, white with a dark halo.)
    ctx.strokeStyle = ctx.fillStyle = this.fillScreen ? '#fff' : (this.ink ??= css('--ink')); ctx.lineWidth = 1.5; ctx.globalAlpha = this.fillScreen ? 0.95 : 0.75;
    if (this.fillScreen) { ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 3; }
    ctx.beginPath(); ctx.moveTo(x, y - 5); ctx.lineTo(x, y); ctx.lineTo(x + px, y); ctx.lineTo(x + px, y - 5); ctx.stroke();
    ctx.font = '11px system-ui, sans-serif'; ctx.textBaseline = 'bottom';
    ctx.fillText(m >= 1000 ? `${m / 1000} km` : `${m} m`, x, y - 7);
    ctx.globalAlpha = 1; ctx.shadowBlur = 0;
  }
}

/** The longest wait for an animation frame, ms (`nextFrame`). */
const FRAME_MOST_MS = 500;
/** Run `f` at the next animation frame, or after `FRAME_MOST_MS` where none comes (a browser holds them back in a
 * frame it deems out of view or idle, as Safari does in an iframe). */
function nextFrame(f: () => void): void {
  const go = () => { schedule.cancel(timer); schedule.cancel(frame); f(); };
  const timer = schedule.after(FRAME_MOST_MS, go), frame = schedule.next(go);
}

/** A rectangle of the target, px: x0, y0, x1, y1. */
type Rect = [number, number, number, number];
