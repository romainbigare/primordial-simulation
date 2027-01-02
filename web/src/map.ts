// The map, drawn on the GPU (gpu.ts) from plates: pictures of the slow layer (ground, plants, snow, soil) of fixed places of the
// world at fixed pixel sizes, drawn in bounded jobs and composed into the screen as it changes
// (map-jobs.ts, map-frame.ts, plate-compose.ts); over them what others draw on the GPU (the live layer: animals, flames, floods).
// The page's map canvas lies over the GPU's own canvas, takes the pointer, and holds in 2D what is drawn by hand: a globe's lines
// of latitude, the squares under the pointer and picked, and the scale bar.
// This file is the map's public face; its parts are `map-*.ts` (map-state.ts says what each holds, map-frame.ts how a frame goes).
import { Gpu, HeldGpu, openGpu } from './gpu';
import { schedule } from './schedule';
import { groundVariants } from './ground-parts';
import { between } from './between';
import { SEASON_FPS } from './season';
import type { FieldsOf } from './map-version';
import { MapLook } from './field-window';
import { Land } from './land';
import type { Fire } from './fire';
import type { TrailBook } from './trail-book';
import type { BlowBook } from './blow-book';
import type { LivePass } from './live-pass';
import { detailLost, detailSent, sendDetail } from './detail';
import type { IslandCamera } from './ridge-mesh';
import { aimed, tilted } from './map-surface';
import { Gesture } from './gesture';
import { Ticks } from './ticks';
import { cellsInView } from './plate-choice';
import { type PlateAt, type Squares, levelsAt, plateRect, texelM } from './plate-grid';
import { tileSquares } from './tree-tiles';
import { MapState } from './map-state';
import { draw } from './map-frame';
import { airDefer, airFps, airLive, betweenSoon, releaseGenerations, screenMs, seasonDue, waterLive } from './map-clock';
import { screenCover } from './map-compose';
import { type Place, fit, framePlace, freePart, moving, limit, lookAt, viewMoved, placeUnder, resize, cameraLetGo, setCovered, setFill, sightAt, viewOf, wholeScreen } from './map-camera';
import { bindPointer } from './map-pointer';
import { gaugesOf } from './map-gauges';
import type { PlateGauges } from './debug-plates';
import { composedPicture, groundWindow } from './map-readback';
import { treesIn } from './trees-query';
import { markSeen, type NamedMark } from './mark-seen';
import type { Shape } from './walk/walk-reach';
import type { TreeStand } from './blow-types';
import { current, gridFor, screenOf } from './map-plan';
import type { GpuLayer, GroundWindow, MapPicture, View } from './map-types';
import { drain, type Steps } from './month-stage';

export type { GpuLayer, GroundWindow, MapPicture, View } from './map-types';

/** The programs a view of a live world draws (the backdrop, the plates and their trees' depth, the live map, the plants' marks
 * over it, the animals, the signs over them, the moving water's light, the live layer's flood, smoke and flames), all asked when the card
 * opens, in this order, one at a time in the background (`Gpu.warm`), while the world is being made, so no zoom and no first fire waits for one
 * (a card may take seconds for each, and on WebKit draws no frame meanwhile). The two that read a texture once (`HeldGpu.touch`) come first: a
 * texture made after they are ready is read when it is empty, before any real draw reads it. Then the programs the first plates need, then the
 * rest. The god tools' are made when first used, but the lying bodies' (`lying`), which is drawn only where one lies, is made with these,
 * after them, so the first death waits for none. */
const LIVE_PROGRAMS = ['plate_copy', 'touch_layers', 'backdrop', 'snow_ramp', 'fall_noise', 'cloud_light', 'overhead', 'ridges', 'plates', 'plate_trees', 'land', 'marks', 'reach', 'cover', 'members', 'interactions', 'lines', 'signs', 'moving_flood', 'smoke', 'fire_ground', 'fire_smoke', 'fire_flames', 'soft', 'lying'];
/** The live map's programs are asked in order, then the variants of the ground program (ground-parts.ts): a plate takes the one that leaves out the most parts it holds none of, of those made, so none is waited for. */
const warmLive = (gpu: Gpu): void => [...LIVE_PROGRAMS, ...groundVariants()].forEach(name => gpu.warm(name));

export class MapView {
  private readonly st: MapState;
  readonly ready: Promise<HeldGpu | null>;

  constructor(cv: HTMLCanvasElement, onHover: (i: number) => void, onPick: (i: number) => void, onView: (v: View) => void = () => {}) {
    const st = this.st = new MapState(cv, onHover, onPick, onView, () => draw(st));
    st.gesture = new Gesture(() => st.cam, c => { st.cam = c; st.fitted = false; viewMoved(st); st.invalidate(); }, s => limit(st, s), (cam, at) => {
      const mesh = st.terrain.mesh(st, cam);
      if (!tilted(st)) return null;
      const x = (at.x - cam.ox) / cam.s, y = ((mesh?.planY(at.x, at.y) ?? at.y) - cam.oy) / cam.s;
      return (s, to) => aimed(st, x, y, s, to.x, to.y);
    });
    st.ticks = new Ticks([
      { fps: () => st.live.pace.fps(), wants: () => !document.hidden && st.live.need.moves, run: () => st.invalidate() },
      { fps: () => st.beat.pace.fpsAt(st.cellM / st.cam.s), wants: () => waterLive(st), run: () => { st.dirty = true; st.scheduleFrame(); } },
      { fps: () => SEASON_FPS, wants: () => !document.hidden && st.season.moving(), run: () => st.scheduleFrame() },
      { fps: () => airFps(st), wants: () => airLive(st), defer: (now, last) => airDefer(st, now, last), run: () => { st.dirty = true; st.scheduleFrame(); } },
    ]);
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    st.reducedMotion = motion.matches;
    motion.addEventListener('change', e => { st.reducedMotion = e.matches; st.invalidate(); betweenSoon(st); });
    // The GPU's canvas, under the map's canvas.
    const c = document.createElement('canvas');
    c.className = 'gpu';
    cv.before(c);
    st.gpuCv = c;
    resize(st);
    between.paced = () => betweenSoon(st);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) st.beat.pace.pressure(performance.now(), false, null, null);
      betweenSoon(st);
    });
    const restored = () => {
      st.store.clear(); st.versions.lost(); releaseGenerations(st);
      st.resetWork(true);
      st.beat.clear(); st.arrays?.clear(); st.compose?.lost(); st.land?.tiles.lost(); st.fire?.stop(null); st.live.lost(); detailLost();
      if (st.gpu) warmLive(st.gpu);
      st.invalidate();
    };
    this.ready = Promise.resolve(openGpu(c, restored, () => st.invalidate())).then(g => {
      st.gpu = g;
      if (g) {
        st.openArrays(g);
        if (st.grid) gridFor(st);
        warmLive(g);
        // The ground's detail is whole: the plates wait for no more (an asset: shown at once).
        sendDetail(g, () => { st.planDue = true; st.invalidate(); }, () => st.redraw());
      }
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
  /** The live layer drawn over the plates shown (animals, flames: live-pass.ts). */
  get live(): LivePass { return this.st.live; }
  /** Fire on the live map (null: none drawn). */
  set fire(f: Fire | null) { this.st.fire = f; }
  /** The trails the animals wear into the ground (null: none drawn). */
  set trails(t: TrailBook | null) { this.st.trails = t; }
  /** The marks of the small god tools on the ground (null: none drawn). */
  set blows(b: BlowBook | null) { this.st.blows = b; }
  set overlay(f: MapState['overlay']) { this.st.overlay = f; }
  set shake(f: MapState['shake']) { this.st.shake = f; }
  /** A tool that paints with the pointer (god mode): see `MapState.paint`. */
  set paint(p: MapState['paint']) { this.st.paint = p; }

  setWorld(w: number, h: number, cellM: number, globe: { north: number; south: number } | null): void {
    const st = this.st;
    st.w = w; st.h = h; st.cellM = cellM; st.globe = globe;
    st.pick = st.hover = -1;
    st.catchup.reset();
    resize(st); fit(st);
    gridFor(st);
  }

  /** The frame of the world now makes the map's squares from the fields `fields` makes (made once they are drawn): the version that begins next draws from them (a tape's map: a live map draws its own
   * ground, and its squares serve its classes alone); the grid is made only where the map has none yet. */
  setMap(fields: FieldsOf): void {
    const st = this.st;
    st.mapOf = fields;
    if (!st.grid) gridFor(st);
    st.invalidate();
  }

  /** Show a month's frame made by `steps` (month-stage.ts): at once where it is not `staged` (it has little to make: a tape's frame) or the map has no plates yet, else the steps run at the start
   * of the frames under the budget, in place of those of the frame before (let go), and what they return publishes it whole. */
  showMonth(steps: Steps, staged: boolean): void {
    const st = this.st;
    st.month.stop();
    if (!staged || !st.gpu || !st.grid) drain(steps)();
    else { st.month.begin(steps); st.invalidate(); }
  }

  /** A change of pitch can expose more ground. Height alone only changes the projection. */
  setIslandCamera(camera: IslandCamera): void {
    const st = this.st;
    if (st.islandCamera.tilt !== camera.tilt) st.planDue = true;
    else if (st.islandCamera.exaggeration === camera.exaggeration) return;
    st.islandCamera = camera;
    st.invalidate();
  }

  /** Draw in view `look`. */
  setLook(look: MapLook): void { this.st.look = look; this.st.invalidate(); }

  /** The map class of each square (earth.ts `CLASSES`), as the GPU colours the map's squares now. */
  mapClasses(): Promise<Uint8Array | null> {
    if (!this.st.gpu || this.st.gpu.lost() || !this.st.mapOf) return Promise.resolve(null);
    const done = new Promise<Uint8Array | null>(resolve => this.st.asked.push(resolve));
    this.st.invalidate();
    return done;
  }

  /** Draw the live map `land` in place of the map's squares (null: the squares). */
  setLand(land: Land | null): void {
    if (this.st.land !== land) { this.st.terrain.clear(this.st.gpu); this.st.land?.stop(this.st.gpu); this.st.season.reset(this.st.gpu); }
    this.st.land = land;
    gridFor(this.st);
    this.st.invalidate();
  }

  /** The part of the map in view. */
  view(): View { return viewOf(this.st); }

  /** The whole screen in squares, past the map's edges too. */
  shown(): { x: number; y: number; w: number; h: number } { return wholeScreen(this.st); }

  fit(): void { fit(this.st); }

  /** Draw the map out to the screen's edges and fit it to `focus` (squares: x0, y0, x1, y1; null: the whole map), or
   * not (`fill` false: the map on the page, fitted whole). */
  setFill(fill: boolean, focus: [number, number, number, number] | null): void { setFill(this.st, fill, focus); }

  /** The part of the map the controls leave free, css px of its canvas. */
  freePart(): { x: number; y: number; w: number; h: number } { return freePart(this.st); }

  /** The controls over the map now cover its edges `covered` (css px: top, right, bottom, left); a fitted map fits
   * anew. */
  setCovered(covered: [number, number, number, number]): void { setCovered(this.st, covered); }

  /** Centre the camera immediately at a recorded scale, in metres per CSS pixel. */
  centreOn(x: number, y: number, mpp: number): void {
    const st = this.st;
    cameraLetGo(st);
    framePlace(st, x, y, limit(st, st.cellM / mpp), st.cv.clientWidth / 2, st.cv.clientHeight / 2);
  }

  /** Fly the camera to `place` at `s` css px a square, the place coming to rest at css px (px, py) of the map's canvas, and stay with a place
   * that says where it is until the player acts (map-camera.ts `lookAt`). */
  lookAt(place: Place, s: number, px: number, py: number): void { lookAt(this.st, place, s, px, py); }

  /** The place in the middle of the part of the map the controls leave free, squares. */
  sightAt(): [number, number] { return sightAt(this.st); }

  /** The map as the screen shows it (its plates, no live layer over them), read back from the card; null: none is whole yet. */
  picture(): Promise<MapPicture | null> { return composedPicture(this.st); }

  /** Whether the screen shows mark `m` on every plate under it (mark-seen.ts). */
  markSeen(m: NamedMark): boolean { return markSeen(this.st, m); }

  /** The place under css px (x, y) of the map's canvas, squares. */
  placeAt(x: number, y: number): [number, number] { return placeUnder(this.st, x, y); }

  /** The ms of the page's thread a step of a stage may take at rest (job-budget.ts `targetMs`). */
  get restStepMs(): number { return this.st.budget.targetMs(0); }

  /** The time the card takes to draw plates for the whole screen, ms (0: none timed). */
  get screenMs(): number { return screenMs(this.st); }

  /** The metres a css pixel takes nearest at or below `mpp` at which the map shows plates texel for texel, so a picture of it
   * is not resampled (a drawn pixel takes a plate's texel, `MOST_DRAWN_PX` of them a css pixel on a dense screen). */
  snapMpp(mpp: number): number {
    const st = this.st, g = st.grid;
    if (!g) return mpp;
    const d = st.drawnDpr(), texels = [];
    for (let depth = g.meta.depths[0]; depth <= g.top; depth++) texels.push(texelM(g, depth) * d);
    return texels.filter(m => m <= mpp * (1 + 1e-9)).pop() ?? texels[texels.length - 1];
  }

  /** The area of the screen that no plate reaches (css px squared; never above 0) and the area by levels soft: 0, 1, 2, 3 or more. */
  cover(): { uncoveredPx: number; softPx: number[] } {
    const st = this.st, g = st.grid;
    return g ? screenCover(st, g, screenOf(st, g)) : { uncoveredPx: 0, softPx: [0, 0, 0, 0] };
  }

  /** Completion timings for the Debug recording. */
  get screens() { return this.st.beat.screens; }

  /** How many frames were composed (the screen drawn anew from the plates). */
  get composed(): number { return this.st.composed; }

  /** The depth of the plates the screen shows now (the finer of the two the zoom mixes), and the number of the last depth. */
  depthShown(): number {
    const st = this.st, g = st.grid;
    return g ? levelsAt(g, st.cam.s * st.drawnDpr()).fine : 0;
  }

  /** Whether the player's hand is on the map: a pointer is down on it (a pan, a pinch), or the view moved a moment ago. */
  handBusy(): boolean { return moving(this.st); }

  /** Compose the screen anew at the next frame. */
  invalidate(): void { this.st.invalidate(); }

  /** Run a frame at the next animation frame (what lies over the map is drawn at each). */
  redraw(): void { this.st.redraw(); }

  /** Run one frame now: the batch that landed is seen, the next sent (a tool that steps frames itself
   * calls this in place of the animation frame). */
  frame(): void {
    schedule.cancel(this.st.raf);
    this.st.raf = 0;
    draw(this.st);
  }

  /** What the box `under` of squares shows changed (a trail worn): the plates there are drawn anew in it. Each shows till its new one is whole, and then at once, with no fade. A change that must come in all
   * together is told to `swept`. */
  changed(under: Squares): void {
    const st = this.st;
    if (!st.grid) return;
    st.store.change(st.grid, under);
    st.planDue = true;
    st.invalidate();
  }

  /** Invalidate by actual reads, including the tree blocks outside a plate's edges. */
  groundChanged(affected: (tile: PlateAt) => boolean): void {
    const st = this.st, g = st.grid;
    if (!g) return;
    const hit = st.drawing && st.store.slot(st.drawing.slot)?.ground?.some(affected);
    st.store.changeGround(at => plateRect(g, at), affected);
    st.layer?.tiles.store.changeGround(at => tileSquares(g, at), affected);
    // (The plate in hand has drawn of ground that is no more.)
    if (hit) {
      st.store.release(st.drawing!.slot);
      st.drawing = null;
    }
    st.planDue = true;
  }

  /** The ground changed on the squares `under`, by the player's hand (`hand`) or an event of the world: they are drawn again by a version of those places (ground-catchup.ts). */
  swept(under: Squares, hand = false): void {
    if (hand) this.st.catchup.moved(under); else this.st.catchup.swept(under);
    this.st.invalidate();
  }

  /** The marks of blows changed on the squares `under`, by the player's hand or the world's wear (blow-book.ts). */
  marked(under: Squares, hand: boolean): void {
    this.st.catchup.marked(under, hand);
    this.st.invalidate();
  }

  /** An edit changed the squares `squares`, by the player's hand (`hand`) or a flood's course (they fade in over `fadeMs`; none: a place's own fade): drawn again once their numbers are published (`published`). */
  noted(squares: ArrayLike<number>, hand: boolean, fadeMs?: number): void { this.st.catchup.note(squares, hand, fadeMs); }

  /** The tables of the latest frame are published, with its cover where `covered`. */
  published(covered: boolean): void {
    this.st.catchup.publish(this.st.w, this.st.h, covered);
    this.st.invalidate();
  }

  /** What a live layer needs changed (a course began, signs were laid): the map is composed, which asks every layer again, and the one timer looks at what is wanted of it. */
  wake(): void { this.st.invalidate(); }

  /** Whether the picture is whole and current: every plate in view at the depth shown is there, of the version shown with no part out of date,
   * no version is pending, no fade runs, no work is in flight or to come (the loading screen
   * lifts, and the picture tool takes its picture, only then). What lives in real time, the light of moving water, the animals and
   * the flames, keeps the map composing, and is no part of it. The one definition: the gauges, the gesture tool
   * and the device report read it by `unsettled`. */
  settled(): boolean { return this.unsettled().length === 0; }

  /** What the picture still waits for, by name (none: `settled`). */
  unsettled(): string[] {
    const st = this.st, g = st.grid, shown = st.versions.shown;
    if (!st.gpu || !g || !shown) return ['first picture'];
    const waits: [string, boolean][] = [
      ['month frame', st.month.running()], ['version pending', st.versions.pending !== null], ['season due', seasonDue(st)], ['place due', st.catchup.owes()], ['fade', st.versions.fading()], ['job in flight', st.sent !== null && st.sent.kinds.length > 0],
      ['screen waiting', st.dirty && st.sent !== null], ['plate drawing', st.drawing !== null], ['focus', st.sharp.moving()],
      ['read asked', st.asked.length > 0 || st.windowAsk !== null || st.windowBusy],
      ['plates not current', !cellsInView(g, screenOf(st, g), levelsAt(g, st.cam.s * st.drawnDpr()).fine).every(p => current(st, g, p))],
    ];
    return waits.filter(([, on]) => on).map(([name]) => name);
  }

  /** Light the moving water of the plates in view at the real time now, whether the clock is held or not (the picture tool's: a held clock never beats); whether any was lit. */
  light(): boolean {
    const st = this.st;
    if (!st.gpu || !st.plan || !st.beat.visible.size) return false;
    st.dirty = true;
    st.redraw();
    return true;
  }

  /** Cheap readings for the recovery log. No readback or wait on the card. */
  renderState(compact = false): object {
    const st = this.st, cv = st.gpuCv, gpu = st.gpu;
    const r = compact ? undefined : gpu?.resources();
    return {
      canvas_px: cv && [cv.width, cv.height], water_plates: st.beat.visible.size, plate_slots: st.arrays?.slots,
      water_hz: st.beat.pace.fpsAt(st.cellM / st.cam.s), water_feedback: st.beat.pace.source(performance.now()),
      water_live: waterLive(st), water_submit_ms: st.beat.submitMs, texture_bytes: compact ? undefined : gpu?.memory().reduce((sum, [, bytes]) => sum + bytes, 0),
      oldest_fence_ms: gpu && Math.round(gpu.behind()), screen_fence_ms: st.sent?.screen ? Math.round(st.sent.fence.ms()) : null,
      composed: st.composed,
      ...(!compact && {
        gpu_bytes: r?.bytes, gpu_peak_bytes: r?.peakBytes, restore_bytes: r?.restoreBytes, drop_bytes: r?.pendingDropBytes,
        gl_live: r && [r.framebuffers.live, r.buffers.live, r.programs.live, r.shaders.live, r.syncs.live, r.queries.live],
        landed_composition: st.landedComposition, context_lost: gpu?.lost(), tile_worker_bytes: st.land?.tiles.memory(),
        batch: st.sent && { kinds: st.sent.kinds, age_ms: Math.round(st.sent.fence.ms()), px: st.sent.px },
      }),
    };
  }

  /** The plates now, for the debug log (null before the map has any). */
  gauges(): PlateGauges | null { return gaugesOf(this.st, this.unsettled()); }

  /** The first picture is ready once the GPU has finished a composition of this world.
   * A clear to the sea colour also has a fence, but has no composition. */
  firstPictureWait(): string | null {
    const st = this.st;
    if (st.gpu?.lost()) return 'Waiting for the graphics device';
    if (st.landedComposition > 0) return null;
    if (st.land) {
      const [sent, total, side] = detailSent();
      if (!side) return total ? `Preparing textures · ${sent} of ${total}` : 'Loading textures';
    }
    const left = st.plan?.queue.length;
    return left ? `Drawing terrain · ${left} tiles left` : 'Drawing terrain';
  }

  /** Whether the programs of the live map are made and a version is shown. */
  programsMade(): boolean { return this.st.versions.shown !== null && LIVE_PROGRAMS.every(name => this.st.gpu?.ready(name)); }

  /** The ground look's accessor for the effects over the map (air-frame.ts): see `groundWindow`. */
  groundWindow(rect: [number, number, number, number], n: number): GroundWindow | null { return groundWindow(this.st, rect, n); }

  /** The plants of the trees' lattice whose foot lies in `shape` (m), as the map draws them (trees-query.ts); none where the map is not ready. */
  treesIn(shape: Shape): Promise<TreeStand[]> { return treesIn(this.st, shape); }

  /** Make the programs a flick needs, the one `treesIn` asks with and those that draw the thrown trees, before the first question (a card may take seconds for them). */
  warmTrees(): void { ['trees_query', 'thrown', 'tree_leaves'].forEach(name => this.st.gpu?.warm(name)); }
}
