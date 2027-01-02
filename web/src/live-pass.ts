// The live layer: what moves in real time over the map, drawn at every frame over the plates the screen shows and never part of
// their fade (docs/laws.md 11). The map is drawn as two layers.
//  - The slow layer (ground, plants, snow, soil) is drawn into plates, and a month's refresh of them fades in over the plates kept
//    (map-version.ts).
//  - The live layer (animals, signs, lines, flames, floods) is drawn straight on the screen over the plates, from the page's own clock
//    (`between.now`): a herd walks, a fire front creeps, a flame flickers, and between two frames of the world a thing
//    changes by motion alone, never by one plate coming in over another.
//  - The moving water is part of the plates, but its light is drawn again over each plate shown at the page's own clock
//    (beat.ts): it moves on as the live layer does.
// The slow layer still hides the live one where it stands in front of it: beside its colour the plant cover writes the
// trees' depth into the plates' trees array (lib/live_depth.wgsl): where trees stand, how far south of the pixel the
// front-most one's foot lies, how strongly they cover it, and the shadows laid there. A live thing reads it at its own
// pixel and is hidden by the trees whose foot lies as far south as its own (lib/trees_read.wgsl). While a version fades
// in over another, the depth is the version's with the larger share: its bytes encode a number.
// A layer (`LiveLayer`) works out its frame (`frame`) and says what it needs (`LiveNeed`): that it moves, so the map is composed at every
// frame of the one pace (`LivePass.pace`), or when it next changes. It draws in the pass over the screen (`draw`). The pass writes the view block
// (live-view.ts) once a frame, and every layer's program reads where the screen lies from it; the map composes again when the pass says (`LivePass.need`).
// The screen is drawn in one pass: each layer's `draw` (what stands on the ground and what lives on it), then the one soft
// picture of the clouds and smoke (soft-target.ts), then each layer's `above` (what is in the air over the clouds, and
// the marks of the hand).
import type { RidgeView } from './map-surface';
import type { Moment } from './between';
import { Draw, Gpu, Pass, Target, Texture } from './gpu';
import type { Point } from './gesture';
import { inFrame } from './cost';
import { BIND } from './layout';
import { Lod, lodOf } from './live-lod';
import { liveS } from './live-time';
import { ViewBlock, ViewIn } from './live-view';
import { SoftTarget } from './soft-target';
import { LivePace } from './pace';
import { FrameBudget } from './frame-budget';

/** The slow picture the live layer is drawn over: where it lies on the target (px: x, y, width, height), and the trees' depth
 * its cover wrote (none where it drew no cover). */
export interface Under { rect: number[]; trees: Texture | null }

/** What the plant cover is drawn into: its colour and the trees' depth (null: none). */
export interface CoverTargets { picture: Target; trees: Target | null }

/** What the map says of a frame: the map's corner (css px) and a square's size (css px), the target's pixels a css px (the screen's), the view's size (css px), the
 * map's squares across and down and a square's metres, whether the view is a layer's (no fire), and the page's clock now. */
export interface LiveSight {
  ridges?: RidgeView;
  gpu: Gpu; ox: number; oy: number; s: number; d: number; w: number; h: number;
  map: { w: number; h: number; cellM: number }; layerView: boolean; moment: Moment;
  seasonBinds?: () => Draw['binds'] | null;
}

/** What a layer is given at each frame: the map's sight, what is shown at this zoom (live-lod.ts), the programs a layer goes without as they are not made yet (or
 * what else it waits for: a picture is not whole while one is told), and the bindings every live program reads: the view block. */
export interface LiveFrame extends LiveSight { lod: Lod; waiting: string[]; binds: Draw['binds']; soft: SoftTarget; budget: FrameBudget }

/** What a layer needs of the map: whether it moves, when it next changes (ms from now) and whether its prepared draw reads tree depth. */
export interface LiveNeed { moves: boolean; nextMs: number; trees?: boolean; water?: boolean }

/** What a tap on a layer hit: a sign or a sprite, its id in that layer, and where (css px of the map's canvas). */
export interface Tap { kind: 'sign' | 'sprite'; id: number; at: Point }

/** A layer of the live layer. */
export interface LiveLayer {
  /** Its name in the performance log: the frame's account, and the depth pass's requests. */
  readonly name: 'animals' | 'interactions' | 'fire' | 'flood' | 'logs' | 'storm' | 'meteor' | 'wave' | 'blow' | 'brushfire' | 'lines' | 'signs';
  /** Whether it is an effect, which the budget counts as playing while it moves (frame-budget.ts). */
  readonly effect?: boolean;
  /** Work out what it draws for the frame, in place and with no allocation, before the pass; say what it needs. */
  frame(f: LiveFrame): LiveNeed;
  /** Draw it in `pass`, the pass over the screen, as `frame` decided: under the soft picture (`draw`), over it (`above`). */
  draw?(pass: Pass, f: LiveFrame, trees: Texture): void;
  label?(pass: Pass): void;
  above?(pass: Pass, f: LiveFrame, trees: Texture): void;
  /** What it has at the point (x, y) css px of the map's canvas, if it takes a tap there. */
  tapAt?(x: number, y: number): Tap | null;
  /** The textures it holds are gone (a lost context): it makes them anew. */
  lost?(): void;
  /** Whether it has something to send to the card, and the job of it: textures made, else data sent up to `limit` bytes (the bytes). */
  toSend?(): boolean;
  upload?(gpu: Gpu, limit: number): number;
}

/** The ms a program that is not made yet, or ground not read, is looked at again. */
const MADE_POLL_MS = 50;
/** A gap longer than this between two frames of a moving layer is a pause (a hidden page), not a card that is slow. */
const PAUSE_MS = 500;

export class LivePass {
  /** The layers, in the order they are drawn: the first lies under the next. */
  layers: LiveLayer[] = [];
  /** Optional paint order when a layer consumes another layer's prepared frame. */
  paintLayers: LiveLayer[] | null = null;
  /** Whether the page is a phone's (live-lod.ts). */
  phone: () => boolean = () => false;
  /** How often the pass is composed while anything moves: one pace for every layer, stepped down when the frames of the card come late. */
  readonly pace = new LivePace();
  /** What the layers needed at the last frame, together. */
  readonly need: LiveNeed = { moves: false, nextMs: Infinity };
  /** What the effects may cost (frame-budget.ts), and whether one of them moved at the last frame. */
  readonly budget = new FrameBudget();
  playing = false;
  /** What the layers waited for at the last frame, by name: a program not made, ground not read, a layout not made (none: nothing; it is no part of the map's `settled`, the layers live in real time). */
  waiting: string[] = [];
  private nextAt = Infinity;
  private lastAt = -Infinity;
  private blank: Texture | null = null;
  private readonly soft = new SoftTarget();
  private readonly block = new ViewBlock();
  private readonly view: ViewIn = { ox: 0, oy: 0, s: 1, d: 1, cellM: 1, realS: 0, pic: [0, 0, 0, 0] };
  private f: LiveFrame | null = null;

  /** The ms until the layers' next change asks for a frame (0: past; none: Infinity). */
  dueIn(nowMs: number): number { return Math.max(this.nextAt - nowMs, 0); }

  /** Draw the plant cover and its trees' depth inside `clip`, clearing both attachments at the start of the pass. */
  coverInto(gpu: Gpu, to: CoverTargets, draw: (p: Pass) => void, clip?: number[]): void {
    const p = gpu.pass([to.picture, to.trees], [0, 0, 0, 0], clip);
    draw(p);
    p.end();
  }

  /** Work out the layers' frame once and say whether any prepared draw needs the picture's tree depth. */
  prepare(sight: LiveSight, rect: number[], depthRequest?: (source: string) => void): boolean {
    const f = this.setFrame(sight, rect);
    this.soft.clear(this.budget.softPx);
    let moves = false, next = Infinity, trees = false;
    this.playing = false;
    this.need.water = false;
    for (const l of this.layers) {
      const need = inFrame(`live ${l.name}`, () => l.frame(f));
      moves = moves || need.moves;
      if (need.water) this.need.water = true;
      this.playing ||= need.moves && l.effect === true;
      next = Math.min(next, need.nextMs);
      if (need.trees) {
        trees = true;
        depthRequest?.(l.name);
      }
    }
    this.soft.render(f.gpu, Math.round(f.w * f.d), Math.round(f.h * f.d), f.waiting);
    this.waiting = f.waiting;
    if (this.waiting.length > 0) next = Math.min(next, MADE_POLL_MS);
    this.timeFrame();
    this.need.moves = moves; this.need.nextMs = next;
    this.nextAt = this.lastAt + next;
    return trees;
  }

  /** The names of the layers that drew in the latest pass (batch-log.ts). */
  readonly drawn = new Set<string>();

  /** Draw the prepared layers in one pass, with the depth for this picture or a blank. */
  drawPrepared(gpu: Gpu, trees: Texture | null, overhead?: Draw | null, into: Texture | null = null): void {
    const f = this.f;
    if (!f || !this.layers.length) return;
    const depth = trees ?? this.blankTrees(gpu);
    const p = gpu.pass(into);
    const layers = this.paintLayers ?? this.layers;
    this.drawn.clear();
    for (const l of layers) if (l.draw) this.painted(gpu, l.name, () => l.draw!(p, f, depth));
    if (overhead) p.draw('overhead', overhead, true);
    if (!f.ridges) this.soft.over(p);
    for (const l of layers) if (l.above && !(into && l.label)) this.painted(gpu, l.name, () => l.above!(p, f, depth));
    p.end();
  }

  /** Smoke and storm clouds lie on the same level plane as the weather
   * deck. The labels stand upright above both. */
  drawSky(gpu: Gpu): void {
    const f = this.f;
    if (!f?.ridges) return;
    const p = gpu.pass(null);
    const { lens, h, field } = f.ridges.mesh;
    this.soft.over(p, lens.sin, (h - field * lens.sin) * f.d / 2);
    for (const l of this.paintLayers ?? this.layers) if (l.label) this.painted(gpu, l.name, () => l.label!(p));
    p.end();
  }

  /** Run the draw of layer `name`, noting whether it sent a draw call. */
  private painted(gpu: Gpu, name: string, draw: () => void): void {
    const calls = (): number => (gpu as { draws?: number }).draws ?? 0, before = calls();
    inFrame(`draw ${name}`, draw);
    if (calls() > before) this.drawn.add(name);
  }

  /** Prepare and draw over a picture whose depth is already known. */
  draw(gpu: Gpu, sight: LiveSight, under: Under): void {
    this.prepare(sight, under.rect);
    this.drawPrepared(gpu, under.trees);
  }

  /** The layers' frame for `sight`, set in place: the zoom's detail and the shared view block. */
  private setFrame(sight: LiveSight, rect: number[]): LiveFrame {
    const f = this.f ??= { ...sight, lod: lodOf(1, false), waiting: [], binds: {}, soft: this.soft, budget: this.budget };
    f.gpu = sight.gpu; f.ox = sight.ox; f.oy = sight.oy; f.s = sight.s; f.d = sight.d; f.w = sight.w; f.h = sight.h;
    f.ridges = sight.ridges; f.map = sight.map; f.layerView = sight.layerView; f.moment = sight.moment; f.seasonBinds = sight.seasonBinds;
    f.waiting.length = 0;
    const cellM = sight.map.cellM, v = this.view;
    f.lod = lodOf((sight.s * sight.d) / cellM, this.phone());
    v.ox = sight.ox; v.oy = sight.oy; v.s = sight.s; v.d = sight.d; v.cellM = cellM; v.realS = liveS(sight.moment.ms); v.pic = rect;
    f.binds[BIND.liveView] = this.block.write(v);
    return f;
  }

  /** Time the pace: while the layers moved at the last frame, a frame that came later than its step is a card that is slow. */
  private timeFrame(): void {
    const now = performance.now(), step = 1000 / this.pace.fps(), gap = now - this.lastAt;
    if (this.need.moves && gap < PAUSE_MS) this.pace.time(Math.max(gap - step, 0), now);
    this.lastAt = now;
  }

  /** The texture a picture with no trees' depth is read through: none stand there. */
  private blankTrees(gpu: Gpu): Texture {
    if (!this.blank) { this.blank = gpu.texture('trees', 1, 1, 'rgba8unorm'); gpu.write(this.blank, new Uint8Array(4)); }
    return this.blank;
  }

  /** What the layers have at the point (x, y) css px of the map's canvas, the top layer first: a tap on it. */
  tapAt(x: number, y: number): Tap | null {
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const hit = this.layers[i].tapAt?.(x, y);
      if (hit) return hit;
    }
    return null;
  }

  /** The textures it holds are gone (a lost context): they are made anew. */
  lost(): void { this.blank = null; this.soft.lost(); this.layers.forEach(l => l.lost?.()); }

  /** Whether a layer has something to send to the card (`LiveLayer.toSend`). */
  toSend(): boolean { return this.layers.some(l => l.toSend?.()); }

  /** The job of the first layer that has something to send (`LiveLayer.upload`): the bytes. */
  upload(gpu: Gpu, limit: number): number { return this.layers.find(l => l.toSend?.())?.upload?.(gpu, limit) ?? 0; }
}
