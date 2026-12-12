// The signs on the live map (handover 10.4): where herds are too small to see, an animal's icon with its members under it (a badge); where a
// herd's range is wide on the screen, a dashed ring about it with its icon and members above; and a small icon alone that walks a trek (a rider,
// treks.ts). They are a layer of the live layer (live-pass.ts), drawn last, by one draw of one quad a sign (shaders/signs.wgsl) from a small data
// texture (sign-list.ts) that is written only when the list of signs changes: the places are metres of the map and the vertex stage makes pixels of
// them, so a pan or a zoom costs the page nothing, and the layer allocates nothing a frame. The riders are a second draw of the same program
// from one row of their own, written in place at each frame while any walks (`riders`). The list is laid out (herd-layout.ts: gather, merge, keep apart) as a task of the
// schedule, in slices, when the herds' content, the animal chosen or the zoom's doubling change, and only once the view rests; the layout before stays
// on the screen till the new one comes in over it. A zoom out of more than a doubling from the layout's merges its signs at once (`coarsen`), so
// signs made for a nearer view never stand on each other. A herd's sign needs only the takers (herd-places.ts `coarseHerds`), so an icon is never
// missing while the ground loads. The kind chosen in the Animals panel takes its colour and pulses, the others fade (signs.wgsl). A tap on a
// sign picks its herd (`under`).
import { between } from './between';
import { baked } from './animal-form';
import { Draw, HeldGpu, Pass, Texture, notMade } from './gpu';
import { Herd, sameHerds } from './herd-places';
import { COUNT_GAP_PX, COUNT_HIGH_PX, Layout, Layouter, apartFor } from './herd-layout';
import { COLOURS } from './herd-colours';
import { BIND, SIGNS_ACROSS, SIGN_BADGE, SIGN_FADE_S, SIGN_MOVE_S, SIGN_PX, SIGN_RING, SIGN_TEXELS } from './layout';
import type { LiveFrame, LiveLayer } from './live-pass';
import { MOVE_REST_MS } from './map-camera';
import { Priority, schedule } from './schedule';
import { SignArt, ADVANCES, GLYPH_PAD_PX } from './sign-art';
import { SIGN_FLOATS, SignList, SignPlan } from './sign-list';
import { spend } from './cost';

/** The marks are laid out for a zoom by doublings: again only once the zoom leaves its doubling by more than this share of a doubling, and has
 * rested out of it for `ZOOM_REST_MS` ms. */
const ZOOM_SLACK = 0.25, ZOOM_REST_MS = 600;
/** A zoom out of more than this many doublings below the layout's merges its signs at once (`coarsen`): they would stand on each other. */
const COARSEN_AFTER = 1;
/** A sign of a new layout takes the place of one of the old of its animal and style within this many css px (at the layout's zoom). */
const MATCH_PX = 96;
/** The live layer is drawn this many times a second while a sign fades, moves or pulses, and this many ms past the end of a fade or a move. */
const SIGN_HZ = 30, BUSY_SLACK_MS = 100;
/** A tap within this many css px of a sign still hits it (a finger is wider than a pixel); the members' words take `COUNT_HIGH_PX` high and
 * `COUNT_GAP_PX` of space from the icon (herd-layout.ts, shaders/signs.wgsl). */
const HIT_MARGIN_PX = 10;
/** A ring stands this many css px outside its herd's range (signs.wgsl `RING_OUT_PX`). */
const RING_OUT_PX = 4;
/** The floats of the uniforms (signs.wgsl `Signs`): view, scale, look, the advances, the glyph cell, the colours; four to a member. */
/** The colours as the card reads them, 0..1 (red, green, blue, 1), one after the other. */
const COLOUR_FLOATS = COLOURS.flatMap(c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255).concat(1));
const UNIFORM_VEC4S = 3 + ADVANCES / 4 + 1 + COLOURS.length;

/** The layer of the signs: what it is told (`setHerds`, `chosen`, `badges`), laid out and drawn by the card. */
export class Signs implements LiveLayer {
  /** Whether signs are drawn. */
  badges = true;
  private kind = -1;
  /** Told when something is to be drawn that no frame is due for (the map looks again at what moves: map.ts `wake`). */
  constructor(private wake: () => void) {}

  /** Asked at each frame: looks whether the herds are to be placed anew (herd-set.ts `check`). */
  poll: () => void = () => {};
  private list = new SignList();
  /** The icons' sheet, drawn again when it has loaded: the layer is drawn at a pace for a moment, so a view at rest takes it too. */
  private art = new SignArt(() => { this.busyUntil = performance.now() + BUSY_SLACK_MS; this.wake(); });
  private layouter = new Layouter();
  private herds: Herd[] = [];
  private cellM = 0;
  private place: (d: Herd) => [number, number] = () => [0, 0];
  /** The layout on the list, the doubling the zoom has left it for (and since when, ms), and the timer of the next step of the layout. */
  private applied: Layout | null = null;
  private leaving: { level: number; since: number } | null = null;
  private task = 0;
  /** The view of the last frame: the map's corner and a square's side, css px; and when it last moved (performance's ms). */
  private view = { ox: 0, oy: 0, s: 0, w: 0, h: 0 };
  private movedAt = 0;
  /** Until when the layer is drawn at a pace (a sign fades or moves), performance's ms; and whether a sign of the kind chosen is shown. */
  private busyUntil = 0;
  private pulsing = false;
  private texture: Texture | null = null;
  private readonly buffer = new ArrayBuffer(16 * UNIFORM_VEC4S);
  private readonly uniforms = new Float32Array(this.buffer);
  private readonly drawn: Draw = { rect: [0, 0, 0, 0], instances: 0, binds: {} };
  private shows = false;
  /** The riders: asked at each frame to write their signs' numbers at the real time `ms` into `row` (treks.ts `riders`), on a map of squares of
   * `cellM` m; it answers how many it wrote, one row of the signs' texture at most. */
  riders: (row: Float32Array, cellM: number, ms: number) => number = () => 0;
  private readonly riderRow = new Float32Array(SIGNS_ACROSS * SIGN_FLOATS);
  private riderTexture: Texture | null = null;
  private readonly riderDrawn: Draw = { rect: [0, 0, 0, 0], instances: 0, binds: {} };
  /** The riders drawn at the frame. */
  private riding = 0;

  /** The animal chosen in the Animals panel (its number in the baked order; -1 none): the layout is made anew for it. */
  get chosen(): number { return this.kind; }
  set chosen(k: number) {
    if (k === this.kind) return;
    this.kind = k;
    this.pulsing = this.list.signs.some(s => s.gone < 0 && s.animal === k);
    this.kick();
    this.wake();
  }

  /** The herds are now `herds` on a map of squares of `cellM` m, each standing where `at` says (m from the map's corner). A layout of them is
   * made at the next rest of the view; herds of the same content as those held are not told apart: their layout stands, and one under way goes on. */
  setHerds(herds: Herd[], cellM: number, at: (d: Herd) => [number, number]): void {
    if (cellM !== this.cellM || !sameHerds(herds, this.herds)) this.herds = herds;
    this.cellM = cellM; this.place = at;
    this.kick();
  }

  /** Whether a layout of the herds, the animal chosen and the zoom now is on the list and none is being made (the picture tool waits for it). */
  laid(): boolean {
    const lay = this.applied;
    return this.task === 0 && lay !== null && !lay.rough && lay.herds === this.herds && lay.chosen === this.kind && lay.apart === this.apart() && this.within(lay.level);
  }

  /** The least space between two badges on this screen, css px (herd-layout.ts `apartFor`). */
  private apart(): number { return apartFor(this.view.w, this.view.h); }

  /** Whether the zoom is within the doubling `level` (and its slack). */
  private within(level: number): boolean {
    const raw = Math.log2(this.view.s);
    return raw >= level - ZOOM_SLACK && raw < level + 1 + ZOOM_SLACK;
  }

  /** Whether herds wait for their signs to be laid out (a picture is not whole then, map.ts `settled`). */
  unread(): boolean { return this.badges && this.herds.length > 0 && !this.laid(); }

  /** No herds, no signs (no live world). */
  clear(): void {
    this.herds = []; this.layouter.clear(); this.applied = null; this.list.clear(); this.pulsing = false;
    schedule.cancel(this.task); this.task = 0;
  }

  /** Whether the view has stood still for a moment: what is built waits for it (the rule of the page's speed). */
  resting(): boolean { return performance.now() - this.movedAt >= MOVE_REST_MS; }

  /** The herd of the sign at (x, y) css px of the map's canvas (the one drawn last on top), or none where no sign is. */
  under(x: number, y: number): Herd | null {
    const v = this.view, per = v.s / (this.cellM || 1), m = HIT_MARGIN_PX, high = SIGN_PX / 2;
    if (!this.badges) return null;
    for (let i = this.list.signs.length - 1; i >= 0; i--) {
      const s = this.list.signs[i];
      if (s.gone >= 0) continue;
      const sx = v.ox + s.x * per, sy = v.oy + s.y * per, ring = s.style === SIGN_RING ? s.radius * per + RING_OUT_PX : 0;
      const top = s.style === SIGN_RING ? sy - ring - SIGN_PX - COUNT_GAP_PX - COUNT_HIGH_PX / 2 : sy - high;
      const bottom = s.style === SIGN_RING ? sy - ring : sy + (s.style === SIGN_BADGE ? high + COUNT_GAP_PX + COUNT_HIGH_PX / 2 : high);
      if (x >= sx - high - m && x <= sx + high + m && y >= top - m && y <= bottom + m) return s.lead;
    }
    return null;
  }

  // ---- the layout: a task of the schedule

  /** Ask for a layout if the one on the list is not of the herds, the animal chosen and the zoom now. */
  private kick(): void {
    if (this.task || !this.view.s || !this.cellM) return;
    const lay = this.layouter.layout, level = this.levelOf();
    if (lay && lay.herds === this.herds && lay.chosen === this.kind && lay.apart === this.apart() && lay.level === level && this.applied === lay) {
      if (!this.leaving) return;
      this.task = schedule.after(Math.max(ZOOM_REST_MS - (performance.now() - this.leaving.since), 0) + 1, this.step);
      return;
    }
    this.task = schedule.after(0, this.step);
  }

  /** The doubling of the zoom the signs are laid out for: that of the layout on the list while the zoom is within it, else the zoom's once it has rested out of it. */
  private levelOf(): number {
    const raw = Math.log2(this.view.s), now = performance.now(), kept = this.applied?.level;
    if (kept === undefined) return Math.floor(raw);
    if (this.within(kept)) { this.leaving = null; return kept; }
    const level = Math.floor(raw);
    if (this.leaving?.level !== level) this.leaving = { level, since: now };
    return now - this.leaving.since >= ZOOM_REST_MS ? level : kept;
  }

  /** At a zoom out of more than `COARSEN_AFTER` doublings from the layout on the list, put its signs merged for the zoom now on the list at once, in this
   * frame: signs made for a nearer view would stand on each other. The layout of the herds for the zoom comes when the view rests (`step`). */
  private coarsen(): void {
    const lay = this.applied, level = Math.floor(Math.log2(this.view.s));
    if (!lay || !this.badges || level >= lay.level - COARSEN_AFTER) return;
    this.apply(this.layouter.coarsened(lay, level, this.cellM, this.place, this.apart()));
  }

  /** One slice of the layout (a few ms): done when the view rests, over several frames, and the sign list changed when it is made. */
  private step = (): void => {
    this.task = 0;
    if (!this.resting()) { this.task = schedule.after(MOVE_REST_MS, this.step); return; }
    const lay = this.layouter.next(this.levelOf(), this.cellM, this.herds, this.kind, this.place, this.apart());
    if (this.layouter.building) { this.task = schedule.next(this.step, Priority.timer); return; }
    if (lay && lay !== this.applied) this.apply(lay);
    this.kick();
  };

  /** Put the layout `lay` on the list: its badges and its rings, coming in over the signs shown. */
  private apply(lay: Layout): void {
    const m = this.cellM, plans: SignPlan[] = [];
    for (const g of lay.badges) plans.push({ animal: g.animal, style: SIGN_BADGE, members: g.members, x: g.x * m, y: g.y * m, radius: 0, lead: g.lead });
    for (const d of lay.ringed) plans.push({ animal: d.animal, style: SIGN_RING, members: d.members, x: d.sx * m + d.home[0], y: d.sy * m + d.home[1], radius: d.radius, lead: d });
    this.list.replace(plans, between.live().realS, m, (MATCH_PX * m) / 2 ** lay.level, { perM: this.view.s / m, apart: lay.apart });
    this.applied = lay;
    this.pulsing = this.list.signs.some(s => s.gone < 0 && s.animal === this.kind);
    this.busyUntil = performance.now() + 1000 * Math.max(SIGN_FADE_S, SIGN_MOVE_S) + BUSY_SLACK_MS;
    this.wake();
  }

  // ---- the live layer

  prepare(f: LiveFrame): void {
    const v = this.view;
    if (f.ox !== v.ox || f.oy !== v.oy || f.s !== v.s) this.movedAt = performance.now();
    const zoomed = f.s !== v.s;
    this.poll();
    v.ox = f.ox; v.oy = f.oy; v.s = f.s; v.w = f.w; v.h = f.h;
    if (zoomed) this.coarsen();
    if (zoomed || !this.layouter.layout) this.kick();
    this.shows = false;
    const riders = this.badges && !f.layerView && this.cellM > 0 ? this.riders(this.riderRow, this.cellM, between.live().ms) : 0;
    this.riding = riders;
    if (!this.badges || (!this.list.signs.length && !riders)) return;
    const gpu = f.gpu as HeldGpu;
    if (notMade(gpu, ['signs']).length) { f.waiting.push('signs'); return; }
    this.art.prepare(gpu, f.d, baked());
    if (this.list.due || !this.texture) this.send(gpu);
    if (riders) {
      this.riderTexture ??= gpu.texture('sign riders', SIGNS_ACROSS * SIGN_TEXELS, 1, 'rgba32float');
      gpu.writeBox(this.riderTexture, this.riderRow, [0, 0, riders * SIGN_TEXELS, 1]);
      spend('sign bytes', riders * SIGN_FLOATS * 4);
    }
    this.uniformsFor(f);
    this.bind(this.drawn, this.texture!, this.list.signs.length, f);
    if (riders) this.bind(this.riderDrawn, this.riderTexture!, riders, f);
    this.shows = true;
  }

  /** Make `d` the draw of the first `count` signs of the numbers `data` in frame `f`. */
  private bind(d: Draw, data: Texture, count: number, f: LiveFrame): void {
    d.rect[2] = f.w * f.d; d.rect[3] = f.h * f.d;
    d.instances = count;
    d.binds[BIND.signs] = this.buffer;
    d.binds[BIND.signData] = data;
    d.binds[BIND.signIcons] = this.art.icons!; d.binds[BIND.signIconsSampler] = 'smooth';
    d.binds[BIND.signGlyphs] = this.art.glyphs!; d.binds[BIND.signGlyphsSampler] = 'smooth';
  }

  draw(p: Pass): void {
    if (!this.shows) return;
    if (this.list.signs.length) p.draw('signs', this.drawn, true);
    if (this.riding) p.draw('signs', this.riderDrawn, true);
  }

  /** The layer is drawn at a pace while a rider walks, a sign fades or moves, or the kind chosen pulses; else only as the map is drawn. */
  moving(): number | null {
    if (this.shows && this.riding > 0) return 1000 / SIGN_HZ;
    const live = this.badges && this.list.signs.length > 0;
    return live && (performance.now() < this.busyUntil || this.pulsing) ? 1000 / SIGN_HZ : null;
  }

  /** Send the list's numbers to the card: the rows that hold signs, in a texture made anew where the list outgrew it. */
  private send(gpu: HeldGpu): void {
    const { rows, grew } = this.list.fill();
    if (grew || !this.texture) {
      if (this.texture) gpu.drop(this.texture);
      this.texture = gpu.texture('signs', SIGNS_ACROSS * SIGN_TEXELS, this.list.rows, 'rgba32float');
    }
    gpu.writeBox(this.texture, this.list.data, [0, 0, SIGNS_ACROSS * SIGN_TEXELS, rows]);
    spend('sign bytes', rows * SIGNS_ACROSS * SIGN_TEXELS * 16);
  }

  /** The uniforms (signs.wgsl `Signs`) for frame `f`, written in place. */
  private uniformsFor(f: LiveFrame): void {
    const u = this.uniforms, per = f.s, adv = 12, cell = 12 + ADVANCES;
    // (The cell that holds the middle of the view, and where its corner lies: a sign's place is worked out from it, so a deep zoom keeps its digits.)
    const cx = Math.floor((f.w / 2 - f.ox) / per), cy = Math.floor((f.h / 2 - f.oy) / per);
    u[0] = cx; u[1] = cy; u[2] = f.ox + cx * per; u[3] = f.oy + cy * per;
    u[4] = per; u[5] = this.cellM; u[6] = f.d; u[7] = between.live().realS;
    u[8] = this.kind; u[9] = baked(); u[10] = f.w; u[11] = f.h;
    u.set(this.art.advance, adv);
    u[cell] = this.art.cell[0]; u[cell + 1] = this.art.cell[1]; u[cell + 2] = GLYPH_PAD_PX;
    u.set(COLOUR_FLOATS, cell + 4);
  }
}
