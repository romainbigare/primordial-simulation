// The live layer: what moves in real time over the map, drawn at every frame over the plates the screen shows and never part of
// their fade (docs/laws.md 11). The map is drawn as two layers.
//  - The slow layer (ground, plants, snow, soil) is drawn into plates, and plates of versions that follow each other fade by
//    the world's keyframes (between.ts, map-version.ts).
//  - The live layer (animals, flames) is drawn straight on the screen over the plates, from the page's own clock
//    (`between.live`): a herd walks, a fire front creeps, a flame flickers, and between two frames of the world a thing
//    changes by motion alone, never by one plate coming in over another.
//  - The moving water is part of the plates, but its light is drawn again over each plate shown at the page's own clock
//    (beat.ts): it moves on as the live layer does.
// The slow layer still hides the live one where it stands in front of it: beside its colour the plant cover writes the
// trees' depth into the plates' trees array (lib/live_depth.wgsl): where trees stand, how far south of the pixel the
// front-most one's foot lies, how strongly they cover it, and the shadows laid there. A live thing reads it at its own
// pixel and is hidden by the trees whose foot lies as far south as its own (lib/trees_read.wgsl). While a version fades
// in over another, the depth is the newer's: a depth cannot be blended (its bytes are a number).
// A layer of the live layer (`LiveLayer`) decides what it draws from the frame (`prepare`), draws it in the pass over the
// screen (`draw`), and says how often it moves (`moving`): the map draws the live layer anew at that pace over the plates
// it keeps (map.ts `ticks`, the one timer of what moves in real time).
import { Draw, Gpu, Pass, Target, Texture, Uniforms } from './gpu';
import { animalsStep } from './animal-store';
import { BIND } from './layout';

/** The slow picture the live layer is drawn over: where it lies on the target (px: x, y, width, height), and the trees' depth
 * its cover wrote (none where it drew no cover). */
export interface Under { rect: number[]; trees: Texture | null }

/** What the plant cover is drawn into: the colour of the ground drawn, the trees' depth and the first of the water's numbers (null: none). */
export interface CoverTargets { picture: Target; trees: Target | null; motion: Target | null }

/** What the live layers are given at each frame: the map's corner (css px) and a square's size (css px), the target's pixels
 * a css px (the screen's: the detail drawn is chosen by it), the view's size (css px), the map's squares across and down
 * and a square's metres, whether the view is a layer's (no fire), the programs a layer goes without as they are not made
 * yet, and the bindings that give a layer's draw the picture's trees (`depth`). */
export interface LiveFrame {
  gpu: Gpu; ox: number; oy: number; s: number; d: number; w: number; h: number;
  map: { w: number; h: number; cellM: number }; layerView: boolean; waiting: string[]; depth: Draw['binds'];
}

/** A layer of the live layer. */
export interface LiveLayer {
  /** Decide what it draws for the frame, before the pass. */
  prepare(f: LiveFrame): void;
  /** Draw it in `p`, the pass over the screen. */
  draw(p: Pass): void;
  /** The period, ms, at which it moves in real time while it is in view (none: it holds still). */
  moving(): number | null;
  /** The period, ms, at which it moves where the map is drawn at fewer pixels than the screen's, when it moves there at all (none: it holds
   * still there, as a layer with no `slow` does unless it is `always`). */
  slow?(): number | null;
  /** The time, ms, the card took for a beat of the live layer (its pace may step down by it). */
  timed?(ms: number): void;
  /** Whether it waits for ground not read yet: what it draws is not whole (a picture is not taken then). */
  unread?(): boolean;
  /** The textures it holds are gone (a lost context): it makes them anew. */
  lost?(): void;
  /** What it does at each beat of the page's timer while it moves, drawn or not (a flood's course asks for its next frames). */
  beat?(): void;
  /** Whether it moves even where the map is drawn at fewer pixels than the screen's (an event the player set going, which
   * must not stand still on a slow card); else it moves only where the map is drawn at the screen's own pixels. */
  always?(): boolean;
}

export class LivePass {
  /** The layers, in the order they are drawn: the first lies under the next. */
  layers: LiveLayer[] = [];
  private blank: Texture | null = null;

  /** The period, ms, of the soonest of the layers that move in view; none: nothing moves. Where the map is drawn at fewer pixels than the
   * screen's (`fewer`), the layers that move there (`LiveLayer.always`, `slow`) alone count. */
  moving(fewer = false): number | null {
    const periods = this.layers.map(l => (fewer && !l.always?.() ? l.slow?.() ?? null : l.moving())).filter((p): p is number => p !== null);
    return periods.length ? Math.min(...periods) : null;
  }

  /** The time a beat took the card, to the layers that pace themselves by it. */
  timed(ms: number): void { for (const l of this.layers) l.timed?.(ms); }

  /** Whether a layer waits for ground not read yet (`LiveLayer.unread`). */
  unread(): boolean { return this.layers.some(l => l.unread?.()); }

  /** The layers that move in view do what they do at a beat of the page's timer (`LiveLayer.beat`). */
  beat(): void { for (const l of this.layers) if (l.moving() !== null) l.beat?.(); }

  /** Draw the plant cover over the ground drawn into `to.picture` inside `clip` (x, y, w, h px) where given, and beside it
   * the trees' depth: cleared first, then written by the cover's draw (`draw`, which is given the pass) in a pass of the three targets, the third the picture's
   * first motion target, over which the cover blends its alpha so that the light pass sees
   * how much of the water shows (lib/motion.wgsl). A target left out (null) is let go: a plate with no trees keeps no depth, a picture that is never shown under the
   * live layer (those about the view) none, and one with no moving water no motion. */
  coverInto(gpu: Gpu, to: CoverTargets, draw: (p: Pass) => void, clip?: number[]): void {
    if (to.trees) gpu.pass(to.trees, [0, 0, 0, 0], clip).end();
    const p = gpu.pass(to.motion ? [to.picture, to.trees, to.motion] : [to.picture, to.trees], undefined, clip);
    draw(p);
    p.end();
  }

  /** The bindings that give a layer's draw the trees of picture `under` (lib/trees_read.wgsl): none stand where the picture
   * has no depth. */
  depthBinds(gpu: Gpu, under: Under): Draw['binds'] {
    if (!this.blank) { this.blank = gpu.texture('trees', 1, 1, 'rgba8unorm'); gpu.write(this.blank, new Uint8Array(4)); }
    return { [BIND.treesRead]: new Uniforms(1).vec4(...under.rect).buffer, [BIND.treesTex]: under.trees ?? this.blank };
  }

  /** Draw the live layers over what the screen shows now (the slow picture `under`, composed just before), in one pass. */
  draw(gpu: Gpu, frame: Omit<LiveFrame, 'depth'>, under: Under): void {
    // (The animals' sprites are judged after the layers prepared, where a frame that finds animals says so; a frame
    // with no live layer finds none.)
    if (!this.layers.length) return animalsStep();
    const f = { ...frame, depth: this.depthBinds(gpu, under) };
    for (const l of this.layers) l.prepare(f);
    animalsStep();
    const p = gpu.pass(null);
    for (const l of this.layers) l.draw(p);
    p.end();
  }

  /** The textures it holds are gone (a lost context): they are made anew. */
  lost(): void { this.blank = null; this.layers.forEach(l => l.lost?.()); }
}
