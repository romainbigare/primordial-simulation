// The map's renderer on WebGL2 (gpu.ts): the programs' GLSL ES 3.00 as naga wrote it from their WGSL (web/shade),
// each uniform block bound to a slot of its own (`uniformSlots`), each GLSL sampler on a texture unit of its own. A texture the
// renderer draws into is drawn upside down (the draw header's `flip`), so its first row is its top, as the canvas's.
import { SLOW_FENCE_MS, Back, Box, Fence, Texture, Target, Format, TexelData, Sampler, Pass, Draw, type Blend, drawHeader, programs, textureBytes } from './gpu';
import { USES, checkDraw, usesOf } from './gpu-uses';
import { ProgramLinker } from './gpu-webgl2-programs';
import { ResourceTracker } from './gpu-webgl2-stats';
import type { ResourceStats } from './gpu-webgl2-stats';
import { NOISE_SIDE, noiseTable } from './gpu-noise';
import { BIND } from './layout';
import { called, calling, measured, spend } from './cost';

/** The extension that times what the card does (EXT_disjoint_timer_query_webgl2): a query of the time elapsed, and
 * whether a timing was disturbed (the card's clock jumped: its results mean nothing). */
interface Timer { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }

class WebGl2Texture implements Texture {
  private static made = 0;
  /** A number of its own, to name the framebuffers that draw into it. */
  readonly id = WebGl2Texture.made++;
  tex: WebGLTexture | null = null;
  /** The framebuffer that draws into the texture whole (one that is not an array, made to be drawn into). */
  fb: WebGLFramebuffer | null = null;
  constructor(readonly label: string, readonly w: number, readonly h: number, readonly layers: number, readonly mips: number, readonly format: Format, readonly target: boolean) {}
  get array(): boolean { return this.layers > 1; }
}

/** What a pass draws into at one output: a texture whole, or one layer of an array. */
interface Attach { t: WebGl2Texture; layer: number | null }

/** The attachment `x` names (none: that output goes nowhere). */
function attach(x: Target | null): Attach | null {
  if (x === null) return null;
  return 'of' in x ? { t: x.of as WebGl2Texture, layer: x.layer } : { t: x as WebGl2Texture, layer: null };
}

/** A fence the GPU signals once it has done all sent before it, and what waits for it. */
interface OpenFence { sync: WebGLSync | null; /** When it was sent and when it was first seen signalled (null: not yet), performance.now ms. */ at: number; seen: number | null; waiting: (() => void)[] }
/** A promise that is kept once the fence `f` is seen signalled. */
const waitFor = (f: OpenFence): Promise<void> => new Promise(resolve => (f.seen !== null ? resolve() : f.waiting.push(resolve)));

/** A timing under way: the card's query, and what waits for its result. */
interface Timing { query: WebGLQuery; finish: (ms: number | null) => void }

class WebGl2 implements Back {
  private programs!: ProgramLinker;
  private resources = new ResourceTracker();
  resourceStats(): ResourceStats { return this.resources.snapshot(); }
  /** The card's timer (none: the browser has none), and whether a timing is under way (one at a time). */
  private timerExt: Timer | null = null;
  private timing = false;
  private samplers!: Record<Sampler | 'texel', WebGLSampler>;
  /** A uniform buffer a slot (`uniformSlots`). */
  private buffers: WebGLBuffer[] = [];
  /** The framebuffers that draw into layers or into several outputs at once, kept by what they draw into, with the
   * textures' ids (so they go with their textures). */
  private framebuffers = new Map<string, { fb: WebGLFramebuffer | null; ids: number[]; layers: (number | null)[] }>();
  /** The framebuffers a copy reads from and writes to (`copy`): each holds its texture only while the copy runs. */
  private copying: [WebGLFramebuffer, WebGLFramebuffer] | null = null;
  /** The fences sent and not yet seen signalled, the first sent first (the GPU signals them in that order), and the
   * timings under way. */
  private fences: OpenFence[] = [];
  private timings: Timing[] = [];
  /** Whether `tick` was called since the last look of the page's own wait for the next frame (`watch`). */
  private ticked = false;
  private watching = false;
  private lossGeneration = 0;
  /** The uses of the programs this context has drawn (`checkDraw` names them): the card makes a use's state at its first draw. */
  private used = new Set<string>();

  /** The noise's gradients every program that draws noise reads (`BIND.noiseGradients`), made with the context. */
  private noise!: WebGl2Texture;
  /** Of each format: its internal format, the format of its data and the type of its data's numbers. */
  private formats: Record<Format, [number, number, number]>;

  constructor(private gl: WebGL2RenderingContext, private canvas: HTMLCanvasElement, restored: () => void, private drawable: () => void) {
    this.formats = { rgba8unorm: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE], rg8unorm: [gl.RG8, gl.RG, gl.UNSIGNED_BYTE], 'rgba8unorm-srgb': [gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE], rgba32float: [gl.RGBA32F, gl.RGBA, gl.FLOAT], rgba16float: [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT], rg16float: [gl.RG16F, gl.RG, gl.HALF_FLOAT], r16float: [gl.R16F, gl.RED, gl.HALF_FLOAT] };
    this.setUp();
    // A lost context draws nothing and throws nothing: say so, so a page that stops drawing (a program too large for
    // the card, which the browser drops the context for) is seen.
    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault();
      const status = (e as WebGLContextEvent).statusMessage, pending = this.programs.pending();
      this.lose(); this.programs.clear();
      reportError(new Error(`gpu: the WebGL2 context was lost. Waiting for the browser to restore the map. ${status || ''} Queue at loss: ${pending}`));
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.buffers = []; this.framebuffers.clear(); this.copying = null; this.blank = null; this.warmTargets.clear(); this.canvasWarmed.clear(); this.used.clear();
      this.setUp();
      restored();
    });
  }

  private setUp(): void {
    this.programs = new ProgramLinker(this.gl, name => this.firstDraw(name), this.resources);
    this.timerExt = this.gl.getExtension('EXT_disjoint_timer_query_webgl2') as Timer | null;
    const gl = this.gl, sampler = (min: number, mag: number, wrap: number = gl.CLAMP_TO_EDGE) => {
      const s = gl.createSampler();
      this.resources.create('samplers', s);
      gl.samplerParameteri(s, gl.TEXTURE_MIN_FILTER, min); gl.samplerParameteri(s, gl.TEXTURE_MAG_FILTER, mag);
      gl.samplerParameteri(s, gl.TEXTURE_WRAP_S, wrap); gl.samplerParameteri(s, gl.TEXTURE_WRAP_T, wrap);
      return s;
    };
    this.samplers = { smooth: sampler(gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR), mip: sampler(gl.LINEAR_MIPMAP_NEAREST, gl.LINEAR), texel: sampler(gl.NEAREST, gl.NEAREST), tile: sampler(gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR, gl.REPEAT) };
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.noise = this.texture('noise', NOISE_SIDE, NOISE_SIDE, 'rgba32float') as WebGl2Texture;
    this.write(this.noise, noiseTable());
  }

  texture(label: string, w: number, h: number, format: Format, layers = 1, mips = 1, target = false): Texture {
    const t = new WebGl2Texture(label, w, h, layers, mips, format, target), began = calling();
    this.make(t);
    called(began, { context: CONTEXT, op: 'texture', name: label, bytes: textureBytes(w, h, layers, mips, format) });
    return t;
  }

  /** Make the GL objects of texture `t`. */
  private make(t: WebGl2Texture): void {
    const gl = this.gl, kind = t.array ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, inner = this.formats[t.format][0];
    t.tex = gl.createTexture();
    this.resources.create('textures', t.tex);
    gl.bindTexture(kind, t.tex);
    if (t.array) gl.texStorage3D(kind, t.mips, inner, t.w, t.h, t.layers);
    else gl.texStorage2D(kind, t.mips, inner, t.w, t.h);
    this.resources.allocate('textures', t.tex, textureBytes(t.w, t.h, t.layers, t.mips, t.format));
    if (t.target && !t.array) {
      t.fb = gl.createFramebuffer();
      this.resources.create('framebuffers', t.fb);
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
  }

  /** Keep one framebuffer per primary layer and set of output textures. Water and tree layers
   * move independently of the primary slot. Reattach only those that changed on reuse. */
  private framebuffer(all: (Attach | null)[]): WebGLFramebuffer | null {
    const gl = this.gl, only = all.length === 1 ? all[0] : null;
    if (only && only.layer === null) return only.t.fb;
    const primary = all.find(a => a !== null);
    const key = all.map(a => a?.t.id ?? '-').join(',') + ':' + (primary?.layer ?? '');
    const kept = this.framebuffers.get(key);
    if (kept) {
      let bound = false;
      all.forEach((a, k) => {
        if (!a || a.layer === null || a.layer === kept.layers[k]) return;
        if (!bound) { gl.bindFramebuffer(gl.FRAMEBUFFER, kept.fb); bound = true; }
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + k, a.t.tex, 0, a.layer);
        kept.layers[k] = a.layer;
      });
      return kept.fb;
    }
    const fb = gl.createFramebuffer();
    this.resources.create('framebuffers', fb);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    all.forEach((a, k) => {
      if (!a) return;
      if (a.layer === null) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + k, gl.TEXTURE_2D, a.t.tex, 0);
      else gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + k, a.t.tex, 0, a.layer);
    });
    gl.drawBuffers(all.map((a, k) => (a ? gl.COLOR_ATTACHMENT0 + k : gl.NONE)));
    this.framebuffers.set(key, { fb, ids: all.flatMap(a => (a ? [a.t.id] : [])), layers: all.map(a => a?.layer ?? null) });
    return fb;
  }

  write(t: Texture, data: TexelData, level = 0, layer?: number): void {
    const gl = this.gl, g = t as WebGl2Texture, w = Math.max(1, t.w >> level), h = Math.max(1, t.h >> level);
    const [, format, type] = this.formats[t.format];
    if (gl.isContextLost()) return;
    const began = calling();
    if (g.array) { gl.bindTexture(gl.TEXTURE_2D_ARRAY, g.tex); gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, level, 0, 0, layer ?? 0, w, h, layer === undefined ? t.layers : 1, format, type, data); }
    else { gl.bindTexture(gl.TEXTURE_2D, g.tex); gl.texSubImage2D(gl.TEXTURE_2D, level, 0, 0, w, h, format, type, data); }
    called(began, { context: CONTEXT, op: 'upload', name: g.label, bytes: data.byteLength });
  }

  writeBox(t: Texture, data: TexelData, [x, y, w, h]: Box, level = 0, layer?: number): void {
    const gl = this.gl, g = t as WebGl2Texture, [, format, type] = this.formats[t.format];
    if (gl.isContextLost() || w <= 0 || h <= 0) return;
    const began = calling(), done = () => called(began, { context: CONTEXT, op: 'upload', name: g.label, bytes: textureBytes(w, h, 1, 1, t.format) });
    if (layer !== undefined) {
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, g.tex);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, level, x, y, layer, w, h, 1, format, type, data);
      return done();
    }
    const row = (data.length / t.h) | 0;
    gl.bindTexture(gl.TEXTURE_2D, g.tex);
    // (The box's rows are read `t.w` texels apart in `data`.)
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, t.w);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, format, type, data, y * row + x * (row / t.w));
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    done();
  }

  mipmap(t: Texture): void {
    const gl = this.gl, g = t as WebGl2Texture;
    if (gl.isContextLost() || g.mips < 2) return;
    const kind = g.array ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, began = calling();
    gl.bindTexture(kind, g.tex);
    gl.generateMipmap(kind);
    called(began, { context: CONTEXT, op: 'mipmap', name: g.label });
  }

  drop(t: Texture): void {
    const g = t as WebGl2Texture;
    this.gl.deleteTexture(g.tex); this.gl.deleteFramebuffer(g.fb);
    this.resources.delete('textures', g.tex); this.resources.delete('framebuffers', g.fb);
    for (const [key, kept] of this.framebuffers) {
      if (!kept.ids.includes(g.id)) continue;
      this.gl.deleteFramebuffer(kept.fb);
      this.resources.delete('framebuffers', kept.fb);
      this.framebuffers.delete(key);
    }
  }

  pass(target: Target | (Target | null)[] | null, clear?: number[], clip?: number[]): Pass {
    const gl = this.gl, all = (Array.isArray(target) ? target : [target]).map(attach), t = all.find(a => a)?.t ?? null;
    const size: [number, number] = t ? [t.w, t.h] : [this.canvas.width, this.canvas.height], began = calling();
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? this.framebuffer(all) : null);
    gl.viewport(0, 0, size[0], size[1]);
    // A texture's rows are kept top first (`flip`), the canvas's bottom first. (The clip holds for the clear too.)
    if (clip) { gl.enable(gl.SCISSOR_TEST); gl.scissor(clip[0], t ? clip[1] : size[1] - clip[1] - clip[3], clip[2], clip[3]); }
    else gl.disable(gl.SCISSOR_TEST);
    if (clear) { gl.clearColor(clear[0], clear[1], clear[2], clear[3]); gl.clear(gl.COLOR_BUFFER_BIT); }
    called(began, { context: CONTEXT, op: 'pass', name: t?.label ?? 'canvas' });
    return {
      draw: (name: string, d: Draw, blend: Blend) => {
        if (gl.isContextLost()) return;
        const use = checkDraw(name, target, blend), first = !this.used.has(use), began = calling();
        this.used.add(use);
        const l = this.programs.link(name);
        gl.useProgram(l.prog);
        this.uniform(0, drawHeader(size, t ? -1 : 1, d));
        for (const [n, v] of Object.entries(d.binds)) if (v instanceof ArrayBuffer) this.uniform(+n, v);
        for (const u of l.units) {
          gl.activeTexture(gl.TEXTURE0 + u.unit);
          // (The noise's gradients are the renderer's own: no draw gives them.)
          const tex = (u.texture === BIND.noiseGradients ? this.noise : d.binds[u.texture]) as WebGl2Texture;
          gl.bindTexture(tex.array ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, tex.tex);
          gl.bindSampler(u.unit, this.samplers[u.sampler === null ? 'texel' : d.binds[u.sampler] as Sampler]);
        }
        if (blend) {
          gl.enable(gl.BLEND);
          gl.blendEquation(blend === 'max' ? gl.MAX : gl.FUNC_ADD);
          gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        } else gl.disable(gl.BLEND);
        if (d.instances === undefined) gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); else gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, d.stripVertices ?? 4, d.instances);
        called(began, { context: CONTEXT, op: 'draw', name: use, first });
      },
      end: () => {},
    };
  }

  copy(from: Target, to: Target): void {
    const gl = this.gl, a = attach(from)!, b = attach(to)!;
    if (gl.isContextLost()) return;
    const began = calling();
    this.copying ??= [this.copyFramebuffer(), this.copyFramebuffer()];
    const [read, write] = this.copying;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
    this.hold(gl.READ_FRAMEBUFFER, a, a.t.tex);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, write);
    this.hold(gl.DRAW_FRAMEBUFFER, b, b.t.tex);
    // (A blit honours the scissor of the pass before.)
    gl.disable(gl.SCISSOR_TEST);
    gl.blitFramebuffer(0, 0, a.t.w, a.t.h, 0, 0, b.t.w, b.t.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    this.hold(gl.READ_FRAMEBUFFER, a, null);
    this.hold(gl.DRAW_FRAMEBUFFER, b, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    called(began, { context: CONTEXT, op: 'copy', name: a.t.label });
  }

  private copyFramebuffer(): WebGLFramebuffer {
    const fb = this.gl.createFramebuffer()!;
    this.resources.create('framebuffers', fb);
    return fb;
  }

  /** Attach `tex` (null: nothing) to the framebuffer bound at `where`, as the texture or layer `a` names it. */
  private hold(where: number, a: Attach, tex: WebGLTexture | null): void {
    const gl = this.gl;
    if (a.layer === null) gl.framebufferTexture2D(where, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    else gl.framebufferTextureLayer(where, gl.COLOR_ATTACHMENT0, tex, 0, a.layer);
  }

  warm(name: string, first = false): void { this.programs.warm(name, first); }


  ready(name: string): boolean { return this.programs.ready(name); }

  maxLayers(): number { return this.gl.getParameter(this.gl.MAX_ARRAY_TEXTURE_LAYERS) as number; }


  making(): string { return this.programs.pending(); }

  about(): string {
    const gl = this.gl, info = gl.getExtension('WEBGL_debug_renderer_info');
    return info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
  }

  submit(): Fence {
    const at = performance.now(), fence = this.send(at);
    return { landed: () => fence.seen !== null, ms: () => (fence.seen ?? performance.now()) - at, done: () => waitFor(fence) };
  }

  inFlight(): number { return this.fences.length; }

  lost(): boolean { return this.gl.isContextLost(); }

  behind(): number {
    return this.fences.length ? performance.now() - this.fences[0].at : 0;
  }

  /** Once the GPU has finished all that was sent now. */
  private done(): Promise<void> { return waitFor(this.send(performance.now())); }

  /** A fence behind all that was sent, and the work sent to the card. */
  private send(at: number): OpenFence {
    const gl = this.gl, lost = gl.isContextLost();
    const fence: OpenFence = { sync: null, at, seen: lost ? at : null, waiting: [] };
    if (lost) { this.lose(); return fence; }
    this.place(fence);
    gl.flush();
    return fence;
  }

  /** Insert the sync after the commands it covers. */
  private place(fence: OpenFence): void {
    const gl = this.gl, began = performance.now();
    let failure: unknown = null;
    try { fence.sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); }
    catch (error) { failure = error; }
    finally { measured('map fence creation ms', performance.now() - began); }
    if (!fence.sync) {
      if (gl.isContextLost()) {
        fence.seen = performance.now();
        fence.waiting.splice(0).forEach(go => go());
        this.lose();
        return;
      }
      // A failed sync cannot prove completion. Finish only on this error path before releasing its waiters.
      reportError(failure ?? new Error('gpu: could not create a WebGL2 fence'));
      gl.finish();
      fence.seen = performance.now();
      fence.waiting.splice(0).forEach(go => go());
      return;
    }
    this.resources.create('syncs', fence.sync);
    this.fences.push(fence);
    this.watch();
  }

  tick(): void {
    this.ticked = true;
    this.look();
  }

  /** Look once at each fence and timing open, the first sent first, and let go of those the card has finished (the card
   * finishes them in the order sent: the first one it has not is the last to look at). A lost context finishes them all (`lose`). */
  private look(): void {
    const gl = this.gl;
    if (gl.isContextLost()) return this.lose();
    while (this.fences.length > 0) {
      const f = this.fences[0];
      if (gl.getSyncParameter(f.sync!, gl.SYNC_STATUS) !== gl.SIGNALED) break;
      this.fences.shift();
      gl.deleteSync(f.sync);
      this.resources.delete('syncs', f.sync);
      f.seen = performance.now();
      f.waiting.splice(0).forEach(go => go());
    }
    while (this.timings.length > 0) {
      const { query, finish } = this.timings[0];
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) break;
      this.timings.shift();
      const ns = gl.getQueryParameter(query, gl.QUERY_RESULT) as number, disturbed = gl.getParameter(this.timerExt!.GPU_DISJOINT_EXT) as boolean;
      gl.deleteQuery(query);
      this.resources.delete('queries', query);
      finish(disturbed ? null : ns / NS_A_MS);
    }
  }

  /** The context is lost: every fence and timing open is over and let go without a call to the card (its syncs and queries
   * die with the context, and are not the ones of the context given back), and what waited for them goes on. */
  private lose(): void {
    this.lossGeneration++;
    this.resources.lose();
    for (const f of this.fences.splice(0)) { f.seen = performance.now(); f.waiting.splice(0).forEach(go => go()); }
    for (const t of this.timings.splice(0)) t.finish(null);
    this.timing = false;
  }

  /** While a fence or a timing is open, look at them at the next frame when the page's own frames do not (`tick`), or
   * after `HIDDEN_LOOK_MS` where the page draws no frames (a hidden page). */
  private watch(): void {
    if (this.watching) return;
    this.watching = true;
    let timer = 0, frame = 0;
    const next = () => {
      cancelAnimationFrame(frame); clearTimeout(timer);
      this.watching = false;
      if (!this.ticked) this.look();
      this.ticked = false;
      if (this.fences.length + this.timings.length > 0) this.watch();
    };
    // During a prolonged stall a new input still polls immediately via tick(). Only the fallback slows down.
    const slow = this.behind() >= SLOW_FENCE_MS;
    if (!slow) frame = requestAnimationFrame(next);
    timer = window.setTimeout(next, slow && !document.hidden ? SLOW_LOOK_MS : HIDDEN_LOOK_MS);
  }

  /** Only one outstanding sample per context, so a disjoint event invalidates the entire sample. */
  timer(): { end(): Promise<number | null> } | null {
    const gl = this.gl, ext = this.timerExt, builds = this.programs.count;
    if (!ext || this.timing || this.timings.length || gl.isContextLost() || this.programs.making) return null;
    const query = gl.createQuery();
    if (!query) return null;
    this.resources.create('queries', query);
    const clean = (ms: number | null) => builds === this.programs.count && !this.programs.making ? ms : null;
    gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
    this.timing = true;
    return {
      end: () => {
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        this.timing = false;
        return new Promise(resolve => {
          this.timings.push({ query, finish: ms => resolve(clean(ms)) });
          this.watch();
        });
      },
    };
  }

  /** Read into a buffer on the GPU, and copy it out once the GPU has drawn it, so the page never waits for the GPU. */
  async read(target: Target): Promise<Uint8Array> {
    const gl = this.gl, generation = this.lossGeneration, a = attach(target)!, out = new Uint8Array(4 * a.t.w * a.t.h), buf = gl.createBuffer();
    this.resources.create('buffers', buf);
    try {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf);
      const began = calling();
      gl.bufferData(gl.PIXEL_PACK_BUFFER, out.byteLength, gl.STREAM_READ);
      called(began, { context: CONTEXT, op: 'buffer', name: 'read back', bytes: out.byteLength });
      this.resources.allocate('buffers', buf, out.byteLength);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer([a]));
      gl.readPixels(0, 0, a.t.w, a.t.h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      await this.done();
      if (generation !== this.lossGeneration || gl.isContextLost()) return out;
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf);
      const copying = calling();
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, out);
      called(copying, { context: CONTEXT, op: 'copy out', name: a.t.label, bytes: out.byteLength });
    } finally {
      if (generation === this.lossGeneration && !gl.isContextLost()) {
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        gl.deleteBuffer(buf);
        this.resources.delete('buffers', buf);
      }
    }
    return out;
  }

  /** The same bytes at once, the page waiting for the GPU. */
  readNow(target: Target): Uint8Array {
    const gl = this.gl, a = attach(target)!, out = new Uint8Array(4 * a.t.w * a.t.h), began = calling();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer([a]));
    gl.readPixels(0, 0, a.t.w, a.t.h, gl.RGBA, gl.UNSIGNED_BYTE, out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    called(began, { context: CONTEXT, op: 'read now', name: a.t.label, bytes: out.byteLength });
    return out;
  }

  /** The textures a program drawn once to be warmed reads (one of each kind, 1 x 1 texels), and the textures it draws into, by format and outputs. */
  private blank: { flat: WebGl2Texture; array: WebGl2Texture } | null = null;
  private warmTargets = new Map<string, WebGl2Texture[]>();
  /** The programs drawn once into the canvas (`warmCanvas`). */
  private canvasWarmed = new Set<string>();

  /** Draw program `name` once as each of its uses that draws into textures (`USES`: a texel big, reading blank textures): the browser makes the state a program is
   * drawn with in a given target at its first draw, not when it links, and a draw that waits for that stops the page where it is not expected (a gesture). */
  private firstDraw(name: string): void {
    const began = performance.now();
    if (this.gl.isContextLost()) return;
    const { binds, instances } = this.blanks(name);
    for (const use of usesOf(name)) {
      if (use.to === 'canvas') continue;
      const key = `${use.to}x${use.n}`;
      let targets = this.warmTargets.get(key);
      if (!targets) { targets = Array.from({ length: use.n }, () => this.texture('warm', 1, 1, use.to as Format, 1, 1, true) as WebGl2Texture); this.warmTargets.set(key, targets); }
      const pass = this.pass(targets);
      pass.draw(name, { rect: [0, 0, 1, 1], binds, instances }, use.blend);
      pass.end();
    }
    spend('programs', performance.now() - began);
    if (usesOf(name).some(u => u.to === 'canvas')) this.drawable();
  }

  /** Draw each program made and not yet drawn into the canvas once as each of its uses that draws there (`USES`), a pixel big (the canvas is another target of the card:
   * its state is made at the first draw into it). It is called where the pixel does not stay: in a frame that clears the canvas next, or while the canvas is hidden. */
  warmCanvas(): void {
    for (const name of Object.keys(USES)) {
      if (this.canvasWarmed.has(name) || !USES[name].some(u => u.to === 'canvas') || !this.programs.ready(name) || this.gl.isContextLost()) continue;
      this.canvasWarmed.add(name);
      const { binds, instances } = this.blanks(name);
      for (const use of USES[name]) {
        if (use.to !== 'canvas') continue;
        const pass = this.pass(null, undefined, [0, 0, 1, 1]);
        pass.draw(name, { rect: [0, 0, 1, 1], binds, instances }, use.blend);
        pass.end();
      }
    }
  }

  /** What a program drawn to be warmed reads: blank textures (one of each kind, 1 x 1 texels), and zeros in its uniform blocks. */
  private blanks(name: string): { binds: Draw['binds']; instances: number | undefined } {
    const gl = this.gl, p = programs()[name], prog = this.programs.link(name).prog, binds: Draw['binds'] = {};
    this.blank ??= { flat: this.texture('blank', 1, 1, 'rgba8unorm') as WebGl2Texture, array: this.texture('blank', 1, 1, 'rgba8unorm', 2) as WebGl2Texture };
    for (const [glName, b] of Object.entries(p.binds)) {
      if ('uniform' in b) {
        const k = gl.getUniformBlockIndex(prog, glName);
        if (k !== gl.INVALID_INDEX) binds[b.uniform[1]] = new ArrayBuffer(gl.getActiveUniformBlockParameter(prog, k, gl.UNIFORM_BLOCK_DATA_SIZE) as number);
      } else {
        binds[b.texture[1]] = new RegExp(`sampler2DArray\\s+${glName}\\b`).test(p.fragment) ? this.blank.array : this.blank.flat;
        if (b.sampler) binds[b.sampler[1]] = 'mip';
      }
    }
    return { binds, instances: p.vertex.includes('gl_InstanceID') ? 1 : undefined };
  }

  /** Bind `data` as the uniform block of binding `n` (none: no program reads a uniform block there). */
  private uniform(n: number, data: ArrayBufferView | ArrayBuffer): void {
    const gl = this.gl, slot = this.programs.slot(n);
    if (slot === undefined) return;
    if (!this.buffers[slot]) {
      this.buffers[slot] = gl.createBuffer();
      this.resources.create('buffers', this.buffers[slot]);
    }
    gl.bindBufferBase(gl.UNIFORM_BUFFER, slot, this.buffers[slot]);
    gl.bufferData(gl.UNIFORM_BUFFER, data, gl.DYNAMIC_DRAW);
    this.resources.allocate('buffers', this.buffers[slot], data.byteLength);
  }
}

/** Fallback poll interval during long GPU stalls, ms. */
const SLOW_LOOK_MS = 50;
/** How long a page that draws no frames (a hidden one) waits to look at its fences, ms. */
const HIDDEN_LOOK_MS = 250;
/** The context's name in the frame's account. */
const CONTEXT = 'map';
/** Nanoseconds in a millisecond (the card's timer counts nanoseconds). */
const NS_A_MS = 1e6;

/** WebGL2 on `canvas`, or null where the browser has none; `restored` redraws after a lost context comes back, and
 * `drawable` is told of a program made ahead that draws into the canvas. */
export function openWebGl2(canvas: HTMLCanvasElement, restored: () => void, drawable: () => void): Back | null {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, premultipliedAlpha: true });
  return gl ? new WebGl2(gl, canvas, restored, drawable) : null;
}
