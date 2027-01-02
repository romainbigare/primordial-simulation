// The signs on the live map (handover 10.4): where herds are too small to see, an animal's icon with its members under it (a badge); where a
// herd's range is wide on the screen, a dashed ring about it with its icon and members above; and a small icon alone that walks a trek (a rider,
// treks.ts). They are a layer of the live layer (live-pass.ts), drawn last, by one draw of one quad a sign (shaders/signs.wgsl) from a table of rows
// (live-rows.ts, sign-list.ts) of which only the rows that changed are written: the places are metres of the map and the vertex stage makes pixels of
// them, so a pan or a zoom costs the page nothing, and the layer allocates nothing a frame. A rider (a trek's small icon) is a row of the same table
// for each straight leg of its trek's way: the card walks it from the real time the leg starts, so a rider costs nothing a frame (`ride`). The list is laid out (herd-layout.ts: gather, merge, keep apart) in steps of a stage (month-stage.ts),
// when the herds' content, the animal chosen, the view or the zoom's doubling change, and only once the view rests; the layout before stays
// on the screen till the new one comes in over it. A zoom out of more than a doubling from the layout's merges its signs at once (`coarsen`), so
// signs made for a nearer view never stand on each other. A herd's sign needs only the takers (herd-places.ts `coarseHerds`), so an icon is never
// missing while the ground loads. The kind chosen in the Animals panel takes its colour and pulses, the others fade (signs.wgsl). A tap on a
// sign picks its herd (`under`).
import { standOn } from './map-surface';
import { between } from './between';
import { iconCount } from './animal-form';
import { Draw, HeldGpu, Pass, notMade } from './gpu';
import { Herd, sameHerds } from './herd-places';
import { Box, COUNT_GAP_PX, COUNT_HIGH_PX, Layout, Layouter, Want, apartFor, laidFor } from './herd-layout';
import { COLOURS } from './herd-colours';
import { BIND, SIGN_BADGE, SIGN_FADE_S, SIGN_MOVE_S, SIGN_PX, SIGN_RING, SIGN_TEXELS } from './layout';
import type { LiveFrame, LiveLayer, LiveNeed, Tap } from './live-pass';
import { RowStore, rowStore } from './live-rows';
import { MOVE_REST_MS } from './map-camera';
import { ROW_BYTES_MOST, RowSync } from './row-sync';
import { Stage } from './month-stage';
import { SignArt, ADVANCES, GLYPH_PAD_PX } from './sign-art';
import { SIGNS_MOST, Rider, SignList, SignPlan } from './sign-list';
import { viewRest } from './view-rest';
import { spend } from './cost';

/** The marks are laid out for a zoom by doublings: again only once the zoom leaves its doubling by more than this share of a doubling, and has
 * rested out of it for `ZOOM_REST_MS` ms. */
const ZOOM_SLACK = 0.25, ZOOM_REST_MS = 600;
/** A zoom out of more than this many doublings below the layout's merges its signs at once (`coarsen`): they would stand on each other. */
const COARSEN_AFTER = 1;
/** A sign of a new layout takes the place of one of the old of its animal and style within this many css px (at the layout's zoom). */
const MATCH_PX = 96;
/** The layer moves while a sign fades, moves or pulses, and this many ms past the end of a fade or a move. */
const BUSY_SLACK_MS = 100;
/** A tap within this many css px of a sign still hits it (a finger is wider than a pixel); the members' words take `COUNT_HIGH_PX` high and
 * `COUNT_GAP_PX` of space from the icon (herd-layout.ts, shaders/signs.wgsl). */
const HIT_MARGIN_PX = 10;
/** A ring stands this many css px outside its herd's range (signs.wgsl `RING_OUT_PX`). */
const RING_OUT_PX = 4;
/** The colours as the card reads them, 0..1 (red, green, blue, 1), one after the other. */
const COLOUR_FLOATS = COLOURS.flatMap(c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255).concat(1));
/** The uniforms (signs.wgsl `Signs`), four floats to a member: look, the advances, the glyph cell, the colours; and where the advances and the cell begin. */
const UNIFORM_VEC4S = 1 + ADVANCES / 4 + 1 + COLOURS.length, ADVANCES_AT = 4, CELL_AT = ADVANCES_AT + ADVANCES;

/** The layer of the signs: what it is told (`setHerds`, `chosen`, `badges`), laid out and drawn by the card. */
export class Signs implements LiveLayer {
  readonly name = 'signs';
  /** Whether signs are drawn. */
  badges = true;
  private kind = -1;
  /** Told when something is to be drawn that no frame is due for (the map looks again at what moves: map.ts `wake`); `stepMs`: the ms of a frame the page's thread may spend on a step at rest (job-budget.ts `targetMs`). */
  constructor(private wake: () => void, private stepMs: () => number) {}

  /** Asked at each frame: looks whether the herds are to be placed anew (herd-set.ts `check`). */
  poll: () => void = () => {};
  private list = new SignList();
  /** The icons' sheet, drawn again when it has loaded: the layer moves for a moment, so a view at rest takes it too. */
  private art = new SignArt(() => { this.busyUntil = performance.now() + BUSY_SLACK_MS; this.wake(); });
  private layouter = new Layouter();
  private herds: Herd[] = [];
  private cellM = 0;
  private place: (d: Herd) => [number, number] = () => [0, 0];
  /** The layout on the list, and the steps that make the next. */
  private applied: Layout | null = null;
  private readonly stage = new Stage();
  /** The view of the last frame: the map's corner and a square's side, css px; and when it moved and when its zoom did last. */
  private projection: LiveFrame['ridges'];
  private view = { ox: 0, oy: 0, s: 0, w: 0, h: 0 };
  private rest = viewRest();
  private zoomRest = viewRest();
  /** Until when the layer moves (a sign fades or moves), performance's ms; and whether a sign of the kind chosen is shown. */
  private busyUntil = 0;
  private pulsing = false;
  private store: RowStore | null = null;
  private sync: RowSync | null = null;
  private readonly buffer = new ArrayBuffer(16 * UNIFORM_VEC4S);
  private readonly uniforms = new Float32Array(this.buffer);
  private readonly drawn: Draw = { rect: [0, 0, 0, 0], instances: 0, binds: {} };
  private shows = false;
  private readonly need: LiveNeed = { moves: false, nextMs: Infinity };
  /** The real time (s) the last rider's fade ends: the layer moves till then. */
  private ridingUntilS = 0;

  /** The animal chosen in the Animals panel (its number in the baked order; -1 none): the layout is made anew for it. */
  get chosen(): number { return this.kind; }
  set chosen(k: number) {
    if (k === this.kind) return;
    this.kind = k;
    this.pulsing = this.list.signs.some(s => s.gone < 0 && s.animal === k);
    this.wake();
  }

  /** The herds are now `herds` on a map of squares of `cellM` m, each standing where `at` says (m from the map's corner). A layout of them is
   * made at the next rest of the view; herds of the same content as those held are not told apart: their layout stands, and one under way goes on. */
  setHerds(herds: Herd[], cellM: number, at: (d: Herd) => [number, number]): void {
    if (cellM !== this.cellM || !sameHerds(herds, this.herds)) this.herds = herds;
    this.cellM = cellM; this.list.cellM = cellM; this.place = at;
    this.wake();
  }

  /** Why the picture tool and the device report may not take the layout on the list for that of the herds, the animal chosen, the view and the zoom now ('' where it is). */
  unlaid(): string {
    const a = this.applied;
    return !a ? 'no layout applied' : this.stage.running() ? 'making' : a.rough ? 'rough' : a.herds !== this.herds ? 'herds changed' : a.chosen !== this.kind ? 'animal chosen'
      : a.apart !== this.apart() ? 'apart' : !laidFor(a.box, this.squares()) ? 'view outside the laid area' : !this.within(a.level) ? 'zoom out of level' : '';
  }

  /** Whether a layout of the herds, the animal chosen, the view and the zoom now is on the list and none is being made (the picture tool waits for it). */
  laid(): boolean { return this.unlaid() === ''; }

  /** The view as a rectangle of the map, squares. */
  private squares(): Box {
    const v = this.view;
    return [-v.ox / v.s, -v.oy / v.s, (v.w - v.ox) / v.s, (v.h - v.oy) / v.s];
  }

  /** The least space between two badges on this screen, css px (herd-layout.ts `apartFor`). */
  private apart(): number { return apartFor(this.view.w, this.view.h); }

  /** Whether the zoom is within the doubling `level` (and its slack). */
  private within(level: number): boolean {
    const raw = Math.log2(this.view.s);
    return raw >= level - ZOOM_SLACK && raw < level + 1 + ZOOM_SLACK;
  }

  /** No herds, no signs (no live world). */
  clear(): void {
    this.herds = []; this.layouter.clear(); this.applied = null; this.list.clear(); this.pulsing = false;
    this.stage.stop();
  }

  /** Whether the view has stood still for a moment: what is built waits for it (the rule of the page's speed). */
  resting(): boolean { return this.rest.rests(performance.now(), MOVE_REST_MS); }

  /** The sign at (x, y) css px of the map's canvas (the one drawn last on top), or none where no sign is. */
  tapAt(x: number, y: number): Tap | null {
    const v = this.view, per = v.s / (this.cellM || 1), m = HIT_MARGIN_PX, high = SIGN_PX / 2;
    if (!this.badges) return null;
    for (let i = this.list.signs.length - 1; i >= 0; i--) {
      const s = this.list.signs[i];
      if (s.gone >= 0) continue;
      const sx = v.ox + s.x * per, mesh = this.projection?.mesh;
      const at = v.oy + s.y * per, sy = mesh ? mesh.row(sx, at - (mesh.field - mesh.h) / 2) : at;
      const ring = s.style === SIGN_RING ? s.radius * per + RING_OUT_PX : 0;
      const top = s.style === SIGN_RING ? sy - ring - SIGN_PX - COUNT_GAP_PX - COUNT_HIGH_PX / 2 : sy - high;
      const bottom = s.style === SIGN_RING ? sy - ring : sy + (s.style === SIGN_BADGE ? high + COUNT_GAP_PX + COUNT_HIGH_PX / 2 : high);
      if (x >= sx - high - m && x <= sx + high + m && y >= top - m && y <= bottom + m) return { kind: 'sign', id: s.id, at: { x: sx, y: sy } };
    }
    return null;
  }

  /** The herd of the sign `id` (a tap's), none where it is gone. */
  herdOf(id: number): Herd | null { return this.list.signs.find(s => s.id === id && s.gone < 0)?.lead ?? null; }

  // ---- the layout: steps of a stage

  /** What the layout is made for now. */
  private want(): Want { return { level: this.levelOf(), chosen: this.kind, apart: this.apart(), view: this.squares() }; }

  /** At each frame: the steps of the layout run while the view rests, to the deadline of the page thread's steps; a layout that fits the herds, the animal chosen, the view and
   * the zoom is put on the list; where none is, or made, the steps of one begin once the view rests. */
  private lay(): void {
    if (!this.view.s || !this.cellM) return;
    if (this.resting()) this.stage.run(this.stepMs());
    const want = this.want(), lay = this.layouter.layout;
    if (lay && this.layouter.fits(lay, want, this.herds)) { if (lay !== this.applied) this.apply(lay); return; }
    if (this.layouter.makes(want) || !this.resting()) return;
    this.stage.begin(this.layouter.steps(want, this.cellM, this.herds, this.place, made => this.apply(made)));
  }

  /** The doubling of the zoom the signs are laid out for: that of the layout on the list while the zoom is within it, else the zoom's once it has rested out of it. */
  private levelOf(): number {
    const level = Math.floor(Math.log2(this.view.s)), kept = this.applied?.level;
    if (kept === undefined) return level;
    return this.within(kept) || !this.zoomRest.rests(performance.now(), ZOOM_REST_MS) ? kept : level;
  }

  /** At a zoom out of more than `COARSEN_AFTER` doublings from the layout on the list, put its signs merged for the zoom now on the list at once, in this
   * frame: signs made for a nearer view would stand on each other. The layout of the herds for the zoom comes when the view rests (`step`). */
  private coarsen(): void {
    const lay = this.applied, level = Math.floor(Math.log2(this.view.s));
    if (!lay || !this.badges || level >= lay.level - COARSEN_AFTER) return;
    this.apply(this.layouter.coarsened(lay, level, this.cellM, this.place, this.apart()));
  }

  /** Put the layout `lay` on the list: its badges and its rings, coming in over the signs shown. */
  private apply(lay: Layout): void {
    const m = this.cellM, plans: SignPlan[] = [];
    for (const g of lay.badges) plans.push({ animal: g.animal, style: SIGN_BADGE, members: g.members, x: g.x * m, y: g.y * m, radius: 0, lead: g.lead });
    for (const d of lay.ringed) plans.push({ animal: d.animal, style: SIGN_RING, members: d.members, x: d.sx * m + d.home[0], y: d.sy * m + d.home[1], radius: d.radius, lead: d });
    this.list.replace(plans, between.now().ms / 1000, m, (MATCH_PX * m) / 2 ** lay.level, { perM: this.view.s / m, apart: lay.apart });
    this.applied = lay;
    this.pulsing = this.list.signs.some(s => s.gone < 0 && s.animal === this.kind);
    this.busyUntil = performance.now() + 1000 * Math.max(SIGN_FADE_S, SIGN_MOVE_S) + BUSY_SLACK_MS;
    this.wake();
  }

  // ---- the live layer

  frame(f: LiveFrame): LiveNeed {
    this.projection = f.ridges;
    const v = this.view;
    const zoomed = f.s !== v.s, moved = f.ox !== v.ox || f.oy !== v.oy || zoomed, now = performance.now();
    if (moved) this.rest.moved(now);
    if (zoomed) this.zoomRest.moved(now);
    this.poll();
    v.ox = f.ox; v.oy = f.oy; v.s = f.s; v.w = f.w; v.h = f.h;
    if (zoomed) this.coarsen();
    this.lay();
    this.shows = false;
    if (this.badges && this.herds.length > 0 && !this.laid()) f.waiting.push('signs laid out');
    if (this.badges && (this.list.signs.length || this.list.riders.length)) this.prepare(f);
    const need = this.need;
    need.moves = this.stage.running() || this.shows && (f.moment.ms / 1000 < this.ridingUntilS || (this.badges && this.list.signs.length > 0 && (now < this.busyUntil || this.pulsing)));
    return need;
  }

  /** Send the rows that changed and make the draw of the frame, once the program is made. */
  private prepare(f: LiveFrame): void {
    const gpu = f.gpu as HeldGpu;
    if (notMade(gpu, ['signs']).length) { f.waiting.push('signs'); return; }
    this.art.prepare(gpu, f.d, iconCount());
    if (!this.store) { this.store = rowStore(gpu, SIGN_TEXELS, SIGNS_MOST, 'sign rows'); this.sync = new RowSync(this.store); this.list.invalidate(); }
    if (this.list.due) this.list.sync(this.sync!);
    spend('sign bytes', this.store.flush(gpu, ROW_BYTES_MOST));
    this.uniformsFor();
    this.bind(this.drawn, this.store, this.sync!.top, f);
    this.shows = true;
  }

  /** Make `d` the draw of the first `count` signs in frame `f`. */
  private bind(d: Draw, rows: RowStore, count: number, f: LiveFrame): void {
    d.rect[2] = f.w * f.d; d.rect[3] = f.h * f.d;
    d.instances = count;
    Object.assign(d.binds, f.binds);
    standOn(d, f.ridges, rows.texture);
    d.binds[BIND.signs] = this.buffer;
    d.binds[BIND.signData] = rows.texture;
    d.binds[BIND.signIcons] = this.art.icons!; d.binds[BIND.signIconsSampler] = 'smooth';
    d.binds[BIND.signGlyphs] = this.art.glyphs!; d.binds[BIND.signGlyphsSampler] = 'smooth';
  }

  above(p: Pass): void { this.label(p); }
  label(p: Pass): void { if (this.shows) p.draw('signs', this.drawn, true); }

  /** The riders' legs are now `legs` (treks.ts): the layer moves while a rider walks or fades. */
  ride(legs: Rider[]): void {
    this.list.ride(legs);
    this.ridingUntilS = legs.reduce((end, r) => Math.max(end, r.gone + SIGN_FADE_S), 0);
    this.wake();
  }

  /** The uniforms (signs.wgsl `Signs`), written in place: the animal chosen, the animals in the sheet, the glyphs' advances and cell, the colours. */
  private uniformsFor(): void {
    const u = this.uniforms;
    u[0] = this.kind; u[1] = iconCount();
    u.set(this.art.advance, ADVANCES_AT);
    u[CELL_AT] = this.art.cell[0]; u[CELL_AT + 1] = this.art.cell[1]; u[CELL_AT + 2] = GLYPH_PAD_PX;
    u.set(COLOUR_FLOATS, CELL_AT + 4);
  }
}
