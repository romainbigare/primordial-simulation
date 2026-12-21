// The programs of the WebGL2 renderer: each compiled and linked once, sent to the browser at the page's start where it can be
// (`warm`), set up when it says it is done; each uniform block bound to a slot of its own and each sampler to a unit.
import { TOUCH_SCREEN, Warming, programs } from './gpu';
import { spend } from './cost';
import { trace } from './trace';
import { ResourceTracker } from './gpu-webgl2-stats';

/** A linked program: where each binding of its WGSL lies. */
export interface Linked { prog: WebGLProgram; units: { unit: number; texture: number; sampler: number | null }[] }
/** A program sent to compile and link (`build`): when, and the ms of the page's thread sending it took. */
interface Built { prog: WebGLProgram; shaders: WebGLShader[]; at: number; pageMs: number }
/** The extension that compiles and links programs without stopping the page, and asks whether they are done. */
interface Parallel { COMPLETION_STATUS_KHR: number }

/** Of each WGSL binding number any program reads a uniform block at, its slot of the context's uniform buffers: the
 * numbers in order, from 0. WebGL2 promises only `MAX_UNIFORM_BUFFER_BINDINGS` = 24 slots (Apple's GPUs give no more)
 * and the WGSL numbers run past that; there are fewer of them than slots (web/shade `UNIFORM_SLOTS_MOST`). */
function uniformSlots(): Map<number, number> {
  const numbers = new Set<number>();
  for (const p of Object.values(programs())) for (const b of Object.values(p.binds)) if ('uniform' in b) numbers.add(b.uniform[1]);
  return new Map([...numbers].sort((a, b) => a - b).map((n, slot) => [n, slot]));
}

/** How often a program made ahead is asked whether it is done, ms: seldom, as each question is a round trip to the
 * browser's GPU process that holds the page's thread (on WebKit it waits for all sent before it, the program too). */
const WARM_POLL_MS = 200;
/** The longest wait for the page to be idle before a program is made anyway, ms: a page that draws while the world
 * plays may never be idle, and the views that need the program would wait for it for ever. */
const IDLE_MOST_MS = 1000;
/** Run `f` when the page is idle, or after `IDLE_MOST_MS` (at once where the browser cannot say). */
const idle = (f: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(() => f(), { timeout: IDLE_MOST_MS }) : setTimeout(f, 0));


export class ProgramLinker {
  private linked = new Map<string, Linked>();
  /** Programs sent to compile and link and not yet looked at (`build`, `finish`): each with when it was sent and the ms
   * of the page's thread its sending took. */
  private built = new Map<string, Built>();
  /** How many programs were sent to compile and how many set up (`build`, `finish`): a timing during which either
   * changed, or a program was being made, is not used (`WebGl2.timer`). */
  private builds = 0;
  private parallel: Parallel | null;
  private warming = new Warming(name => this.makeAhead(name), name => this.linked.has(name));
  /** The slot of each WGSL binding number a program reads a uniform block at (`uniformSlots`). */
  private slots = uniformSlots();

  /** `firstDraw`: draws program `name` once where it was made ahead (`warm`). */
  constructor(private gl: WebGL2RenderingContext, private firstDraw: (name: string) => void, private resources = new ResourceTracker()) {
    this.parallel = gl.getExtension('KHR_parallel_shader_compile') as Parallel | null;
  }

  /** The slot of the uniform block of WGSL binding `n` (none: no program reads one there). */
  slot(n: number): number | undefined { return this.slots.get(n); }

  /** How many programs were sent and set up so far, and whether any is being made: a timing is clean only if neither moved. */
  get count(): number { return this.builds; }
  get making(): boolean { return this.built.size > 0; }

  /** The context was lost: nothing made is kept. */
  clear(): void { this.linked.clear(); this.built.clear(); this.warming.clear(); }

  /** Touch screens submit each background link only when its turn comes. This bounds the compiler queue
   * while the map arrays and detail layers are allocated. A draw can still request its own program directly. */
  warm(name: string, first: boolean): void {
    if (!TOUCH_SCREEN && !this.linked.has(name) && !this.built.has(name)) this.build(name);
    this.warming.ask(name, first);
  }
  /** (Only what is set up: whether one sent is done is asked by `makeAhead` alone, as each such question waits on WebKit
   * for the program to be made.) */
  ready(name: string): boolean { return this.linked.has(name); }
  /** The programs being made ahead, as text. */
  pending(): string { return this.warming.pending(); }

  /** Program `name`, compiled and linked once (waiting for it where it is being made), its uniform blocks bound to their
   * bindings and its samplers to units. */
  link(name: string): Linked {
    return this.linked.get(name) ?? this.finish(name, this.built.get(name) ?? this.build(name, 'draw'), 'draw');
  }

  /** Send program `name` to compile and link, without asking how it went (which would wait for it). */
  private build(name: string, how: 'draw' | 'ahead' = 'ahead'): Built {
    trace('program-start', { name, how, parallel: !!this.parallel, in_flight: this.built.size + 1 });
    const gl = this.gl, p = programs()[name], prog = gl.createProgram(), at = performance.now();
    this.resources.create('programs', prog);
    const shaders: WebGLShader[] = [];
    for (const [type, src] of [[gl.VERTEX_SHADER, p.vertex], [gl.FRAGMENT_SHADER, p.fragment]] as const) {
      const s = gl.createShader(type)!;
      this.resources.create('shaders', s);
      gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s); gl.deleteShader(s); shaders.push(s);
    }
    gl.linkProgram(prog);
    const b = { prog, shaders, at, pageMs: performance.now() - at };
    this.builds++;
    spend('programs', b.pageMs);
    this.built.set(name, b);
    return b;
  }

  /** Program `name` sent as `b` (`build`), checked (waiting for it where it is not done) and set up: its uniform
   * blocks bound to their bindings and its samplers to units. `how`: a draw needs it now, or it was made ahead
   * (`warm`). Told to the debug log (trace.ts) with the ms since it was sent and the ms the page's thread spent on it
   * (where the browser makes it on the page's thread, the page stops that long), summed as `programs` (cost.ts). */
  private finish(name: string, b: Built, how: 'draw' | 'ahead'): Linked {
    const gl = this.gl, p = programs()[name], prog = b.prog, t0 = performance.now();
    this.built.delete(name);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const logs = b.shaders.map(s => gl.getShaderInfoLog(s)).join('\n');
      const message = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      this.resources.delete('programs', prog);
      for (const shader of b.shaders) this.resources.delete('shaders', shader);
      throw new Error(`gpu: ${name}: ${message}\n${logs}`);
    }
    // Once linked, the executable no longer needs either attached shader.
    for (const shader of b.shaders) { gl.detachShader(prog, shader); this.resources.delete('shaders', shader); }
    gl.useProgram(prog);
    const units: Linked['units'] = [];
    for (const [glName, b] of Object.entries(p.binds)) {
      if ('uniform' in b) {
        const k = gl.getUniformBlockIndex(prog, glName);
        if (k !== gl.INVALID_INDEX) gl.uniformBlockBinding(prog, k, this.slots.get(b.uniform[1])!);
      } else {
        gl.uniform1i(gl.getUniformLocation(prog, glName), units.length);
        units.push({ unit: units.length, texture: b.texture[1], sampler: b.sampler ? b.sampler[1] : null });
      }
    }
    const l = { prog, units };
    this.linked.set(name, l);
    this.builds++;
    const now = performance.now();
    spend('programs', now - t0);
    trace('program', { name, how, made_ms: Math.round(now - b.at), page_ms: Math.round(b.pageMs + now - t0) });
    return l;
  }

  /** Make program `name` ahead (`warm`), setting it up once the browser says it is done
   * (`KHR_parallel_shader_compile`); where it cannot say, set up when the page is idle (which waits for it then). */
  private async makeAhead(name: string): Promise<void> {
    const gl = this.gl, parallel = this.parallel;
    if (gl.isContextLost()) return;
    const b = this.built.get(name) ?? this.build(name);
    if (!parallel) await new Promise<void>(done => idle(done));
    while (this.built.get(name) === b && !gl.isContextLost()) {
      if (parallel && !gl.getProgramParameter(b.prog, parallel.COMPLETION_STATUS_KHR)) {
        await new Promise<void>(done => setTimeout(done, WARM_POLL_MS));
        continue;
      }
      this.finish(name, b, 'ahead');
      this.firstDraw(name);
      return;
    }
  }
}
