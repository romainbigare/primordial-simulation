// The light of the moving water, drawn again at every beat of the page's real time over the picture the map drew
// (web/shaders/still.wgsl): the map writes, beside each picture, what its moving water needs (web/shaders/lib/motion.wgsl:
// two more targets of the picture's size), and a beat takes the surface's light the picture was drawn at away and puts the
// surface's light now in its place, touching no other pixel. The map itself is not drawn again.
import { Gpu, HeldGpu, Texture, Uniforms, notMade } from './gpu';
import { Land } from './land';
import { WaterPace } from './pace';
import { between } from './between';

/** A picture's moving water: the two textures the map wrote beside it, where and how each copy of the map was drawn
 * (the target rectangle x, y, w, h px, and `frameOf`'s numbers), the real time s and the share between the world's
 * frames the picture was drawn at. */
export interface Motion { data: Texture[]; copies: { rect: number[]; frame: number[] }[]; at: number; share: number }

/** The format of what the beat draws and the map writes beside its pictures (the picture's own). */
const BEAT_FORMAT = 'rgba8unorm';

export class Beat {
  /** The textures of each picture's moving water (`dataFor`), and the texture a beat draws into. */
  private datas = new Map<Texture, Texture[]>();
  private anim: Texture | null = null;
  /** How often it beats, and whether a beat is being timed on the card. */
  readonly pace = new WaterPace();
  private timing = false;

  /** The two textures that hold the moving water of picture texture `t`, made where it has none of its size. */
  dataFor(gpu: Gpu, t: Texture): Texture[] {
    let d = this.datas.get(t);
    if (d && (d[0].w !== t.w || d[0].h !== t.h)) { this.forget(gpu, t); d = undefined; }
    if (!d) { d = [0, 1].map(() => gpu.texture('water', t.w, t.h, BEAT_FORMAT, 1, 1, true)); this.datas.set(t, d); }
    return d;
  }

  /** Picture texture `t` is let go: so is its moving water. */
  forget(gpu: Gpu, t: Texture): void {
    this.datas.get(t)?.forEach(d => gpu.drop(d));
    this.datas.delete(t);
  }

  /** The picture `t` with its moving water `m` drawn at the real time now (the page's clock, whatever picture is held in
   * tiles), over the map's squares of `cellM` m: the texture it is drawn into; null where the program is not made yet or
   * the land has no table. Timed on the card, one beat at a time (`pace`). */
  draw(gpu: HeldGpu, land: Land, t: Texture, m: Motion, cellM: number): Texture | null {
    const binds = land.stillBinds(gpu);
    if (!binds || !m.copies.length) return null;
    if (notMade(gpu, ['still']).length) return null;
    if (this.anim?.w !== t.w || this.anim.h !== t.h) {
      if (this.anim) gpu.drop(this.anim);
      this.anim = gpu.texture('animation', t.w, t.h, BEAT_FORMAT, 1, 1, true);
    }
    const timer = this.timing ? null : gpu.timer();
    if (timer) this.timing = true;
    const now = between.latest().realS, p = gpu.pass(this.anim);
    // (The first copy is drawn over the whole target, so the picture's edges outside the map come with it.)
    [{ ...m.copies[0], rect: [0, 0, t.w, t.h] }, ...m.copies.slice(1)].forEach(c => {
      const still = new Uniforms(3).vec4(...c.frame.slice(0, 4)).vec4(c.frame[4], c.frame[5], cellM, m.share).vec4(now, m.at);
      p.draw('still', { rect: c.rect, binds: { ...binds, 1: t, 2: m.data[0], 3: m.data[1], 4: still.buffer } }, false);
    });
    p.end();
    if (timer) timer.end().then(ms => { this.timing = false; if (ms !== null) this.pace.time(ms, performance.now()); });
    return this.anim;
  }

  /** Let the textures go (a lost context: the pictures they belong to are forgotten). */
  clear(): void { this.datas.clear(); this.anim = null; }
}
