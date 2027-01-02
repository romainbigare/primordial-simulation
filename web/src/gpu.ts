// The map's renderer: what is drawn, on WebGL2 (gpu-webgl2.ts). The shaders are written in WGSL (web/shaders/); at
// build time naga writes them as GLSL ES 3.00, with where each binding lies (web/shade, put on the page as `SHADERS`).
// A pass draws rectangles of a target (the canvas, or a texture the renderer draws into to read back) with a program,
// its uniforms, textures and samplers given by binding. The page holds its textures through `HeldGpu`, which fills
// them again after a lost context.
import type { ResourceStats } from './gpu-webgl2-stats';
import { openWebGl2 } from './gpu-webgl2';
import { BOOK, measured, spend } from './cost';
import { BIND } from './layout';

/** Beyond this observed latency (ms), a blocked map waits for completion instead of replanning every frame. */
export const SLOW_FENCE_MS = 100;
/** Frames between GPU samples of one kind. */
const SAMPLE_EVERY = 8;

/** Where WebGL2 finds a binding of a program: a uniform block's binding, or a sampler's texture and sampler bindings
 * (null: the texture is read whole texels at a time, with no sampler). */
type Bind = { uniform: [number, number] } | { texture: [number, number]; sampler: [number, number] | null };
/** A program as web/shade writes it: its GLSL stages and the GLSL names of its bindings, the program it is a variant of (its own name where it is none) and the parts it leaves out (web/shaders/land.wgsl `variant`). */
export interface Program { vertex: string; fragment: string; binds: Record<string, Bind>; of: string; without: string[] }
/** The page's programs (web/shaders/<name>.wgsl), by name. */
declare const SHADERS: Record<string, Program>;
export function programs(): Record<string, Program> { return SHADERS; }

/** Whether the screen is touched with a finger (a phone's or a tablet's): its browser gives a page little memory, so the page keeps less
 * on the card there (detail.ts `SIDE_MOST`, world-form.ts `SIZE_MOST`). */
export const TOUCH_SCREEN = matchMedia('(pointer: coarse)').matches;

/** Of `programs`, those not made (`Gpu.ready`), each asked to be made before all others (`Gpu.warm`). */
export function notMade(gpu: Gpu, programs: string[]): string[] {
  const missing = programs.filter(name => !gpu.ready(name));
  missing.forEach(name => gpu.warm(name, true));
  return missing;
}

/** The programs set up in the background (`Gpu.warm`): one at a time, in the order asked (`first`: before the rest), each by `make` (done when its
 * promise is), none that is made already (`made`), each begun in a task of its own. */
export class Warming {
  private queue: string[] = [];
  private making: string | null = null;
  /** When the program being made was begun, ms, and the last made with the time it took. */
  private begun = 0;
  private last: [string, number] | null = null;
  private soon = 0;
  constructor(private make: (key: string) => Promise<void>, private made: (key: string) => boolean) {}
  /** Make `key` after those asked before it, or before all (`first`). */
  ask(key: string, first = false): void {
    if (this.made(key) || this.making === key) return;
    const at = this.queue.indexOf(key);
    if (at >= 0 && !first) return;
    if (at >= 0) this.queue.splice(at, 1);
    if (first) this.queue.unshift(key); else this.queue.push(key);
    this.next();
  }
  /** Forget all asked (a lost context). */
  clear(): void { this.queue = []; }
  /** The program being made (for how long) and how many wait, and the last made (in how long), as text. */
  pending(): string {
    const s = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
    const now = this.making === null ? 'none being made' : `${this.making} being made for ${s(performance.now() - this.begun)}`;
    return `${now}, ${this.queue.length} waiting${this.last ? `; the last, ${this.last[0]}, in ${s(this.last[1])}` : ''}`;
  }
  private next(): void {
    if (this.making !== null || this.soon) return;
    this.soon = window.setTimeout(() => {
      this.soon = 0;
      let key = this.queue.shift();
      while (key !== undefined && this.made(key)) key = this.queue.shift();
      if (key === undefined) return;
      this.making = key; this.begun = performance.now();
      this.make(key).catch(e => reportError(new Error(`gpu: ${key}: ${e}`))).finally(() => {
        this.last = [key, performance.now() - this.begun];
        this.making = null; this.next();
      });
    }, 0);
  }
}

/** A submit or a look at the fences that takes the page's thread this many ms is noted (`HeldGpu.slow`, `slowLooks`). */
const SLOW_SUBMIT_MS = 30;

/** Bytes of a texel of each format. */
export const TEXEL_BYTES: Record<Format, number> = { rgba8unorm: 4, rg8unorm: 2, 'rgba8unorm-srgb': 4, rgba32float: 16, rgba16float: 8, rg16float: 4, r16float: 2 };

/** Bytes in immutable texture storage, including every mip and array layer. */
export function textureBytes(w: number, h: number, layers: number, mips: number, format: Format): number {
  let texels = 0;
  for (let level = 0; level < mips; level++) {
    texels += Math.max(1, Math.floor(w / 2 ** level)) * Math.max(1, Math.floor(h / 2 ** level)) * layers;
  }
  return texels * TEXEL_BYTES[format];
}

/** What a texel holds: four bytes (read as 0..1), or four 32-bit floats, or four or one 16-bit floats (the floats read
 * whole texels at a time). */
export type Format = 'rgba8unorm' | 'rg8unorm' | 'rgba8unorm-srgb' | 'rgba32float' | 'rgba16float' | 'rg16float' | 'r16float';
/** The data a texture of each format is filled with: bytes, 32-bit floats, or 16-bit floats as their bits. */
export type TexelData = Uint8Array | Float32Array | Uint16Array;
/** A box of a texture's texels: its west column, north row, width and height. */
export type Box = [number, number, number, number];
/** How a sampler reads a texture: blended between its texels' centres and between its mip levels (`smooth`); blended
 * between its texels' centres on its nearest mip level (`mip`); or repeated across the plane and blended between its
 * mip levels too (`tile`: a texture laid on the ground). */
export type Sampler = 'smooth' | 'mip' | 'tile';
/** A texture on the GPU: `w` x `h` texels, `layers` of them (more than one: an array), `mips` levels. */
export interface Texture { readonly w: number; readonly h: number; readonly layers: number; readonly mips: number; readonly format: Format }

/** One draw: its rectangle of the target (x, y, w, h px), what of the source it shows (u0, v0, u1, v1), how strongly
 * it covers what is under it, the metres a pixel of it takes (draw.wgsl `least_e`; none: 0), and its other
 * bindings by number: uniforms (a buffer laid out as the WGSL struct), textures and samplers. A program with a vertex
 * stage of its own (web/shade) draws `instances` triangle strips of `stripVertices` vertices (default 4). */
export interface Draw { rect: number[]; src?: number[]; alpha?: number; least?: number; instances?: number; stripVertices?: number; binds: Record<number, ArrayBuffer | Texture | Sampler> }

/** What a pass draws into: a texture, or one layer of an array texture. */
export type Target = Texture | { of: Texture; layer: number };

/** How a draw meets what is in its target: over it, the greater of the two in each channel, or in its place (false). */
export type Blend = boolean | 'max';

/** Draws into one target, in order. */
export interface Pass {
  /** Draw program `name`; `blend` draws over what is there (colours premultiplied by their cover), or keeps the greater of the two (`max`), else replaces it. */
  draw(name: string, d: Draw, blend: Blend): void;
  end(): void;
}

export interface Gpu {
  /** A texture of `w` x `h` texels of `format`, `layers` deep with `mips` levels; `target`: it can be drawn into. Its
   * `label` says what it holds (the cost line sums the GPU's memory by it). */
  texture(label: string, w: number, h: number, format: Format, layers?: number, mips?: number, target?: boolean): Texture;
  /** Fill mip level `level` of texture `t` (all its layers, layer after layer, rows top first; or layer `layer` alone,
   * which the renderer does not keep: after a lost context it is empty). */
  write(t: Texture, data: TexelData, level?: number, layer?: number): void;
  /** Fill the box `box` (west column, north row, width, height in texels) of the first level of texture `t` (one layer)
   * from `data`, all of its texels: the renderer keeps `data` itself as that level, so the texels not sent must
   * already hold what it holds. With `layer`, of that layer of an array at mip level `level` instead: `data` holds the box's texels alone, and the renderer
   * keeps nothing (after a lost context it is empty). */
  writeBox(t: Texture, data: TexelData, box: Box, level?: number, layer?: number): void;
  /** Make the mip levels of texture `t` from its first (a picture drawn into it, shown smaller later). */
  mipmap(t: Texture): void;
  /** Let texture `t` go: at once on the back end; on the page's GPU once the next picture begins (`HeldGpu.begin`). */
  drop(t: Texture): void;
  /** Draw into `target` (null: the canvas, sized to its pixels; several textures or layers of one size and format: a
   * program's targets, in the order of its outputs; null in place of one: that output is let go, kept
   * nowhere), first filling it with `clear` (r, g, b, a, 0..1) if given, and only inside `clip` (x, y, w, h px from its
   * top-left corner) if given. */
  pass(target: Target | (Target | null)[] | null, clear?: number[], clip?: number[]): Pass;
  /** Copy texture or layer `from` whole into `to`: the same size and format, and not the same texture. */
  copy(from: Target, to: Target): void;
  /** Make program `name` in the background: all asked are sent to compile at once, and set up and drawn once each in the order asked (`first`: before all others), so
   * its first draw need not wait for it. */
  warm(name: string, first?: boolean): void;
  /** Draw each program that is made and was not yet once into the canvas as it is drawn there (`USES`; call it in a frame that clears the canvas next). */
  warmCanvas(): void;
  /** Whether program `name` is made (a draw with one that is not waits until it is). */
  ready(name: string): boolean;
  /** The most layers the card gives an array texture (WebGL2 promises 256). */
  maxLayers(): number;
  /** Send what was drawn to the GPU; the fence behind all that was sent so far. */
  submit(): Fence;
  /** How many sends the GPU has not finished (fences open): a card that is behind has several. */
  inFlight(): number;
  /** How long the oldest fence open has been open, ms (0: none): the time a card that is behind has held the page's work. */
  behind(): number;
  /** The bytes of texture `t`, or of a layer of it (four a texel, rows top first), once the GPU has drawn it. */
  read(t: Target): Promise<Uint8Array>;
  /** The same bytes at once: the page waits for the GPU to finish what was drawn (a small texture, read at a moment the page can stall: a tool's one question). */
  readNow(t: Target): Uint8Array;
}

/** A fence behind all that was sent so far (`Gpu.submit`): `landed` says once the GPU has finished it, as the fences are looked at
 * (`HeldGpu.tick`: once a frame, not by timers); `ms` is the time from its sending to the look that first saw it signalled (to now while open),
 * the one clock of a batch's time; `done` resolves once it has landed. */
export interface Fence { landed(): boolean; ms(): number; done(): Promise<void> }

/** The back end (gpu-webgl2.ts), which also says, for a card that does not finish its frames, the programs it is
 * making ahead (`Warming.pending`) and what card it is. */
export interface Back extends Gpu {
  resourceStats(): ResourceStats;
  /** Hardware time only. Missing and disjoint queries never count as GPU execution. */
  timer(): { end(): Promise<number | null> } | null;
  lost(): boolean;
  /** Look once at each fence and timing open, and let go of those the card has finished. Where no caller does it every
   * frame, the back end looks by itself at the next frame while any is open. */
  tick(): void;
  making(): string;
  about(): string;
}

/** The draw header every program reads at binding 0 (web/shaders/lib/draw.wgsl `Draw`): the target's size, px, and the sign of its rows, with the draw's alpha, rectangle, source and least metres a pixel. */
export function drawHeader(size: [number, number], flip: number, d: Draw): Float32Array {
  return new Float32Array([size[0], size[1], flip, d.alpha ?? 1, ...d.rect, ...(d.src ?? [0, 0, 1, 1]), d.least ?? 0, 0, 0, 0]);
}

/** A uniform buffer laid out as a WGSL struct whose members are all four-wide (vec4f, vec4i and arrays of them), so
 * that member k starts at byte 16 k (std140 in the GLSL naga writes). */
export class Uniforms {
  readonly buffer: ArrayBuffer;
  private f: Float32Array;
  private i: Int32Array;
  private at = 0;
  constructor(vec4s: number) { this.buffer = new ArrayBuffer(16 * vec4s); this.f = new Float32Array(this.buffer); this.i = new Int32Array(this.buffer); }
  /** The next member, four floats (missing ones 0). */
  vec4(...v: number[]): this { this.f.set(v, 4 * this.at++); return this; }
  /** The next member, four integers (missing ones 0). */
  ivec4(...v: number[]): this { this.i.set(v, 4 * this.at++); return this; }
}

/** The time the card may take to finish the frames sent, ms, before the page says it does not draw: long, as a
 * software GL (the test browser's) takes up to tens of seconds for a frame at the finest views. */
const STALL_MS = 30000;

/** A texture as the page holds it: the back end's texture, and what each of its mip levels was last filled with whole,
 * to fill it again after a lost context (a layer filled alone is not kept: its owner fills it again, `restored`). */
class HeldTexture implements Texture {
  levels: TexelData[] = [];
  constructor(readonly label: string, readonly w: number, readonly h: number, readonly layers: number, readonly mips: number, readonly format: Format, readonly target: boolean, public inner: Texture) {}
  /** Bytes it takes on the card: each of its levels, a texel `TEXEL_BYTES`. */
  get bytes(): number {
    return textureBytes(this.w, this.h, this.layers, this.mips, this.format);
  }
}

/** The page's GPU: the back end and the textures the page holds on it. Where it loses what it held (a lost context
 * given back), the textures are made anew, filled again, and the page is told (`restored`) to fill the rest. */
export class HeldGpu implements Gpu {
  private back!: Back;
  private held = new Set<HeldTexture>();
  /** The draw calls made since the page began (the debug log's count of a frame's). */
  draws = 0;
  /** Textures dropped since the last picture began (`begin`): bindings worked out for it before its draws (a layer's
   * marks, decided once for a picture drawn in tiles over many frames) may name them till then. */
  private dropped: HeldTexture[] = [];
  /** Whether frames sent wait for the card to finish them, how many were sent since they began to wait and the
   * programs they drew; the frames the back end finished, the time the last took, ms, and the programs drawn in a
   * frame it finished. What a stalled card leaves undone is said from these (`stalled`). */
  private watching = false;
  private sent = 0;
  private drawn = new Set<string>();
  /** The submits that took the page's thread long (the card was behind): when (performance.now), ms, the programs drawn since a frame last landed and the textures made and bound in this submit (the debug log reads them). */
  readonly slow: { at: number; ms: number; drew: string[]; made: string[]; first: string[]; calls: number; instances: Record<string, number>; flight: number }[] = [];
  /** The looks at the fences that took the page's thread as long (a call that waits for the card): when (performance.now), ms and the fences open. */
  readonly slowLooks: { at: number; ms: number; flight: number }[] = [];
  /** The textures a draw bound or drew into or `touch` read so far, and the labels of those made since the last submit (`touch` read them) and of those a draw bound that no
   * touch had read (a slow submit names both). */
  private bound = new WeakSet<HeldTexture>();
  private made: string[] = [];
  private first: string[] = [];
  /** The instances each program drew since the last submit (a draw of none says 1), and the draw calls then (`draws` at the last submit). */
  private instances = new Map<string, number>();
  private callsAt = 0;
  /** The textures made (or made again) that no draw has read since, and the texel they are read into (`touch`). */
  private untouched = new Set<HeldTexture>();
  private touched: Texture | null = null;
  private finished = 0;
  private lastMs = 0;
  private drewDone = new Set<string>();

  /** `restored` fills again what the textures held after they were made anew; `drawable` is told when a program made ahead
   * still waits for its first draw into the canvas (`warmCanvas`), which the page's next composed frame gives it. */
  constructor(private restored: () => void, private drawable: () => void = () => {}) {}

  /** Open WebGL2 on `canvas`; false where the browser has none. */
  open(canvas: HTMLCanvasElement): boolean {
    const g = openWebGl2(canvas, () => this.use(g!, true), this.drawable);
    if (g) this.use(g, false);
    return g !== null;
  }

  /** Draw with `back` from now on: the textures made on it and filled again, and the page told so (`rebuilt`). */
  private use(back: Back, rebuilt: boolean): void {
    this.back = back; this.watching = false; this.finished = 0; this.drewDone.clear();
    this.dropped = []; this.touched = null;
    for (const t of this.held) { t.inner = back.texture(t.label, t.w, t.h, t.format, t.layers, t.mips, t.target); t.levels.forEach((d, k) => d && back.write(t.inner, d, k)); this.untouch(t); }
    if (rebuilt) this.restored();
  }

  texture(label: string, w: number, h: number, format: Format, layers = 1, mips = 1, target = false): Texture {
    const t = new HeldTexture(label, w, h, layers, mips, format, target, this.back.texture(label, w, h, format, layers, mips, target));
    this.held.add(t);
    this.untouch(t);
    return t;
  }

  /** Texture `t` is to be read once before any draw of the map binds it (`touch`); a texture drawn into is held by the draws into it. */
  private untouch(t: HeldTexture): void { if (!t.target) this.untouched.add(t); }

  /** Read the first texel of each texture made since, into a texel of its own, so the card holds it now and the first draw of the map that binds it (which may fall
   * in a gesture) does not wait for it to be moved there (Metal does so at the first read); a texture whose reading program is not made yet waits. Nothing is sent
   * to the texture: a large array is read once, at its making. */
  private touch(): void {
    for (const t of this.untouched) {
      const name = t.layers > 1 ? 'touch_layers' : 'plate_copy';
      if (!this.back.ready(name)) continue;
      this.untouched.delete(t); this.bound.add(t); this.made.push(t.label);
      this.touched ??= this.back.texture('touched', 1, 1, 'rgba8unorm', 1, 1, true);
      const p = this.back.pass(this.touched);
      p.draw(name, { rect: [0, 0, 1, 1], binds: { [BIND.picture]: t.inner } }, false);
      p.end();
    }
  }
  /** Count shared backing stores only once, including views kept until the next picture. */
  resources() {
    const seen = new Set<ArrayBufferLike>();
    let restoreBytes = 0, pendingDropBytes = 0;
    const count = (data: TexelData) => {
      if (!seen.has(data.buffer)) { seen.add(data.buffer); restoreBytes += data.buffer.byteLength; }
    };
    for (const t of this.held) t.levels.forEach(count);
    for (const t of this.dropped) { pendingDropBytes += t.bytes; t.levels.forEach(count); }
    return { ...this.back.resourceStats(), restoreBytes, pendingDropBytes };
  }

  /** The bytes the textures held take on the card, by label, the most first. */
  memory(): [string, number][] {
    const by = new Map<string, number>();
    for (const t of this.held) by.set(t.label, (by.get(t.label) ?? 0) + t.bytes);
    return [...by].sort((a, b) => b[1] - a[1]);
  }
  write(t: Texture, data: TexelData, level = 0, layer?: number): void {
    const h = t as HeldTexture;
    if (layer === undefined) h.levels[level] = data;
    this.back.write(h.inner, data, level, layer);
  }
  writeBox(t: Texture, data: TexelData, box: Box, level = 0, layer?: number): void {
    const h = t as HeldTexture;
    if (layer === undefined) h.levels[0] = data;
    this.back.writeBox(h.inner, data, box, level, layer);
  }
  mipmap(t: Texture): void { this.back.mipmap((t as HeldTexture).inner); }
  drop(t: Texture): void { this.held.delete(t as HeldTexture); this.untouched.delete(t as HeldTexture); this.dropped.push(t as HeldTexture); }
  /** A picture begins (its bindings are worked out anew, none from before is drawn with again): the textures dropped
   * since the last are let go now, so no draw ever binds one let go (which WebGL reads as black). */
  begin(): void {
    this.dropped.forEach(t => this.back.drop(t.inner));
    this.dropped = [];
  }
  pass(target: Target | (Target | null)[] | null, clear?: number[], clip?: number[]): Pass {
    this.touch();
    for (const t of Array.isArray(target) ? target : [target]) if (t) this.bound.add((('of' in t ? t.of : t)) as HeldTexture);
    const p = this.back.pass(target === null ? null : Array.isArray(target) ? target.map(t => this.inner(t)) : this.inner(target), clear, clip);
    return {
      draw: (name, d, blend) => {
        this.draws++;
        this.drawn.add(name);
        const n = d.instances ?? 1, key = BOOK.instances[name];
        this.instances.set(name, (this.instances.get(name) ?? 0) + n);
        if (key) spend(key, n);
        const binds: Draw['binds'] = {};
        for (const [n, b] of Object.entries(d.binds)) {
          if (b instanceof HeldTexture && !this.bound.has(b)) { this.bound.add(b); this.first.push(b.label); }
          binds[+n] = b instanceof HeldTexture ? b.inner : b;
        }
        p.draw(name, { ...d, binds }, blend);
      },
      end: () => p.end(),
    };
  }
  /** `t` as the back end names it (a null stays one). */
  private inner(t: Target | null): Target | null {
    if (t === null) return null;
    return 'of' in t ? { of: (t.of as HeldTexture).inner, layer: t.layer } : (t as HeldTexture).inner;
  }
  copy(from: Target, to: Target): void {
    for (const t of [from, to]) this.bound.add(('of' in t ? t.of : t) as HeldTexture);
    this.back.copy(this.inner(from)!, this.inner(to)!);
  }
  warm(name: string, first?: boolean): void { this.back.warm(name, first); }
  warmCanvas(): void { this.back.warmCanvas(); }
  ready(name: string): boolean { return this.back.ready(name); }
  maxLayers(): number { return this.back.maxLayers(); }
  /** Look at every open fence once: called at the start of a frame. */
  inFlight(): number { return this.back.inFlight(); }
  behind(): number { return this.back.behind(); }
  lost(): boolean { return this.back.lost(); }
  tick(): void {
    const began = performance.now(), flight = this.back.inFlight();
    this.back.tick();
    const ms = performance.now() - began;
    if (ms >= SLOW_SUBMIT_MS) this.slowLooks.push({ at: Math.round(began), ms: Math.round(ms), flight });
  }
  private samples = new Map<string, number>();
  /** Sample periodically per kind. The fence remains the only fallback on cards without timer queries. */
  sample<T>(label: string, run: () => T, measured?: (value: T, ms: number) => void): T {
    const count = this.samples.get(label) ?? 0;
    this.samples.set(label, (count + 1) % SAMPLE_EVERY);
    const timer = count === 0 ? this.back.timer() : null;
    if (!timer) return run();
    let value: T | undefined;
    try { value = run(); return value; }
    finally {
      timer.end().then(ms => {
        if (ms === null || value == null) return;
        spend('gpu ' + label + ' ms', ms);
        spend('gpu ' + label + ' n', 1);
        measured?.(value, ms);
      });
    }
  }
  read(t: Target): Promise<Uint8Array> { return this.back.read(this.inner(t)!); }
  readNow(t: Target): Uint8Array { return this.back.readNow(this.inner(t)!); }
  /** The programs being made (`Warming.pending`), as text. */
  making(): string { return this.back.making(); }
  /** The card's name, as the browser gives it. */
  about(): string { return this.back.about(); }

  /** Send what was drawn, and watch that the card finishes it: one that has not within `STALL_MS` is said on the page. */
  submit(): Fence {
    const back = this.back, began = performance.now(), flight = back.inFlight();
    spend(BOOK.frame.flight, flight);
    const fence = back.submit();
    const ms = performance.now() - began;
    measured(BOOK.frame.submit, ms);
    if (ms >= SLOW_SUBMIT_MS) this.slow.push({ at: Math.round(began), ms: Math.round(ms), drew: [...this.drawn], made: [...this.made], first: [...this.first], calls: this.draws - this.callsAt, instances: Object.fromEntries(this.instances), flight });
    this.made.length = 0; this.first.length = 0; this.instances.clear(); this.callsAt = this.draws;
    this.sent++;
    if (this.watching) return fence;
    this.watching = true; this.sent = 1;
    const t0 = performance.now();
    const timer = setTimeout(() => { if (this.back === back) reportError(new Error(`gpu: ${this.stalled(STALL_MS)}`)); }, STALL_MS);
    fence.done().then(() => {
      clearTimeout(timer);
      if (this.back !== back) return;
      this.watching = false; this.finished++; this.lastMs = performance.now() - t0;
      for (const name of this.drawn) this.drewDone.add(name);
      this.drawn.clear();
    });
    return fence;
  }

  /** What a card that has not finished the frames sent in `ms` leaves undone, in a line or two: the card, the frames
   * sent and finished before, the programs the frames drew that no finished frame drew, and those being made. */
  private stalled(ms: number): string {
    const back = this.back, unfinished = [...this.drawn].filter(name => !this.drewDone.has(name));
    return `the card (${back.about()}) has not finished a frame of the map in ${ms / 1000} s: ${this.sent} sent, `
      + `${this.finished} finished before${this.finished ? ` (the last in ${Math.round(this.lastMs)} ms)` : ''}; drawn in none finished: ${unfinished.join(', ') || 'none'}; ${back.making()}`;
  }
}

/** The page's GPU (`HeldGpu`) on `canvas`, or null where the browser has no WebGL2; `restored` and `drawable` as
 * `HeldGpu`'s. */
export function openGpu(canvas: HTMLCanvasElement, restored: () => void, drawable?: () => void): HeldGpu | null {
  const g = new HeldGpu(restored, drawable);
  return g.open(canvas) ? g : null;
}
