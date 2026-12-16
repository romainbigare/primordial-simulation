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
// in over another, the depth is the newer's: a depth cannot be blended (its bytes are a number).
// A layer (`LiveLayer`) works out its frame (`frame`) and says what it needs (`LiveNeed`): that it moves, so the map is composed at every
// frame of the one pace (`LivePass.pace`), or when it next changes. It draws in the pass over the screen (`draw`). The pass writes the view block
// (live-view.ts) once a frame, and every layer's program reads where the screen lies from it; the map composes again when the pass says (`LivePass.need`).
import type { Moment } from './between';
import { Draw, Gpu, Pass, Target, Texture } from './gpu';
import type { Point } from './gesture';
import { BOOK, timed } from './cost';
import { BIND } from './layout';
import { Lod, lodOf } from './live-lod';
import { liveS } from './live-time';
import { ViewBlock, ViewIn } from './live-view';
import { LivePace } from './pace';

/** The slow picture the live layer is drawn over: where it lies on the target (px: x, y, width, height), and the trees' depth
 * its cover wrote (none where it drew no cover). */
export interface Under { rect: number[]; trees: Texture | null }

/** What the plant cover is drawn into: the colour of the ground drawn, the trees' depth and the first of the water's numbers (null: none). */
export interface CoverTargets { picture: Target; trees: Target | null; motion: Target | null }

/** What the map says of a frame: the map's corner (css px) and a square's size (css px), the target's pixels a css px (the screen's), the view's size (css px), the
 * map's squares across and down and a square's metres, whether the view is a layer's (no fire), and the page's clock now. */
export interface LiveSight {
  gpu: Gpu; ox: number; oy: number; s: number; d: number; w: number; h: number;
  map: { w: number; h: number; cellM: number }; layerView: boolean; moment: Moment;
}

/** What a layer is given at each frame: the map's sight, what is shown at this zoom (live-lod.ts), the programs a layer goes without as they are not made yet (or
 * what else it waits for: a picture is not whole while one is told), and the bindings every live program reads: the view block and the picture's trees. */
export interface LiveFrame extends LiveSight { lod: Lod; waiting: string[]; binds: Draw['binds'] }

/** What a layer needs of the map after a frame: that it moves (the map is composed at every frame of the pace), and when it next changes if it does not (ms from now). */
export interface LiveNeed { moves: boolean; nextMs: number }

/** What a tap on a layer hit: a sign or a sprite, its id in that layer, and where (css px of the map's canvas). */
export interface Tap { kind: 'sign' | 'sprite'; id: number; at: Point }

/** A layer of the live layer. */
export interface LiveLayer {
  /** Work out what it draws for the frame, in place and with no allocation, before the pass; say what it needs. */
  frame(f: LiveFrame): LiveNeed;
  /** Draw it in `pass`, the pass over the screen, as `frame` decided. */
  draw(pass: Pass, f: LiveFrame, under: Under): void;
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
  /** Whether the page is a phone's (live-lod.ts). */
  phone: () => boolean = () => false;
  /** How often the pass is composed while anything moves: one pace for every layer, stepped down when the frames of the card come late. */
  readonly pace = new LivePace();
  /** What the layers needed at the last frame, together. */
  readonly need: LiveNeed = { moves: false, nextMs: Infinity };
  /** What the layers waited for at the last frame, by name: a program not made, ground not read, a layout not made (none: nothing; it is no part of the map's `settled`, the layers live in real time). */
  waiting: string[] = [];
  private nextAt = Infinity;
  private lastAt = -Infinity;
  private blank: Texture | null = null;
  private readonly block = new ViewBlock();
  private readonly view: ViewIn = { ox: 0, oy: 0, s: 1, d: 1, cellM: 1, realS: 0, pic: [0, 0, 0, 0] };
  private f: LiveFrame | null = null;

  /** The ms until the layers' next change asks for a frame (0: past; none: Infinity). */
  dueIn(nowMs: number): number { return Math.max(this.nextAt - nowMs, 0); }

  /** Draw the plant cover over the ground drawn into `to.picture` inside `clip` (x, y, w, h px) where given, and beside it
   * the trees' depth: cleared first, then written by the cover's draw (`draw`, which is given the pass) in a pass of the three targets, the third the picture's
   * first motion target, over which the cover blends its alpha so that the light pass sees
   * how much of the water shows (lib/motion.wgsl). A target left out (null) is let go: a plate with no trees keeps no depth, a picture that is never shown under the
   * live layer (those about the view) none, and one with no moving water no motion. */
  coverInto(gpu: Gpu, to: CoverTargets, draw: (p: Pass) => void, clip?: number[]): void {
    const p = timed(BOOK.plateParts.coverStart, () => {
      if (to.trees) gpu.pass(to.trees, [0, 0, 0, 0], clip).end();
      return gpu.pass(to.motion ? [to.picture, to.trees, to.motion] : [to.picture, to.trees], undefined, clip);
    });
    draw(p);
    timed(BOOK.plateParts.coverEnd, () => p.end());
  }

  /** Work out the layers' frame, and draw them over what the screen shows now (the slow picture `under`, composed just before), in one pass. Nothing is made at a frame
   * but what a layer makes. */
  draw(gpu: Gpu, sight: LiveSight, under: Under): void {
    const f = this.setFrame(gpu, sight, under);
    let moves = false, next = Infinity;
    for (const l of this.layers) {
      const need = l.frame(f);
      moves = moves || need.moves;
      next = Math.min(next, need.nextMs);
    }
    this.waiting = f.waiting;
    if (this.waiting.length > 0) next = Math.min(next, MADE_POLL_MS);
    this.timeFrame();
    this.need.moves = moves; this.need.nextMs = next;
    this.nextAt = this.lastAt + next;
    if (!this.layers.length) return;
    const p = gpu.pass(null);
    for (const l of this.layers) l.draw(p, f, under);
    p.end();
  }

  /** The layers' frame for `sight`, set in place: the zoom's detail, the view block and the picture's trees every program reads. */
  private setFrame(gpu: Gpu, sight: LiveSight, under: Under): LiveFrame {
    const f = this.f ??= { ...sight, lod: lodOf(1, false), waiting: [], binds: {} };
    f.gpu = gpu; f.ox = sight.ox; f.oy = sight.oy; f.s = sight.s; f.d = sight.d; f.w = sight.w; f.h = sight.h;
    f.map = sight.map; f.layerView = sight.layerView; f.moment = sight.moment;
    f.waiting.length = 0;
    const cellM = sight.map.cellM, v = this.view;
    f.lod = lodOf((sight.s * sight.d) / cellM, this.phone());
    v.ox = sight.ox; v.oy = sight.oy; v.s = sight.s; v.d = sight.d; v.cellM = cellM; v.realS = liveS(sight.moment.ms); v.pic = under.rect;
    f.binds[BIND.liveView] = this.block.write(v);
    f.binds[BIND.treesTex] = under.trees ?? this.blankTrees(gpu);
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
  lost(): void { this.blank = null; this.layers.forEach(l => l.lost?.()); }

  /** Whether a layer has something to send to the card (`LiveLayer.toSend`). */
  toSend(): boolean { return this.layers.some(l => l.toSend?.()); }

  /** The job of the first layer that has something to send (`LiveLayer.upload`): the bytes. */
  upload(gpu: Gpu, limit: number): number { return this.layers.find(l => l.toSend?.())?.upload?.(gpu, limit) ?? 0; }
}
