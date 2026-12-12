// The light of the moving water, drawn again at every beat of the page's real time over the plates the map shows
// (web/shaders/still.wgsl): the map writes, beside each plate, what its moving water needs (web/shaders/lib/motion.wgsl:
// two more layers, the plate's own among the water arrays; the plant cover is drawn over the first, so they keep what shows of the water),
// and a beat takes the surface's light the plate was drawn at away and puts the surface's light now in its place,
// touching no other pixel. The map itself is not drawn again. Each plate lit is drawn into a layer of the plates' colour array of its own (the
// store's `Slot.lit`), which the screen shows in place of the plate.
import { Gpu, HeldGpu, Texture, Uniforms, notMade } from './gpu';
import { Land } from './land';
import type { PlateArrays } from './plate-arrays';
import { WaterPace } from './pace';
import { between } from './between';
import { BIND } from './layout';

/** A picture's moving water: the two textures the map wrote beside it, where and how each copy of the map was drawn
 * (the target rectangle x, y, w, h px, and `frameOf`'s numbers), the real time s and the share between the world's
 * frames the picture was drawn at, and the wind it was drawn with (land.ts `windNow`). */
export interface Motion { data: Texture[]; copies: { rect: number[]; frame: number[] }[]; at: number; share: number; wind: Uint16Array | null }

/** The moving water of a plate (`Beat.drawn`): where and how each copy of the map was drawn into it, and the real time, the share between the world's frames and the wind
 * it was drawn with. */
export type PlateMotion = Omit<Motion, 'data'>;

/** The format of what the beat draws and the map writes beside its pictures (the picture's own). */
const BEAT_FORMAT = 'rgba8unorm';

export class Beat {
  /** The textures of each picture's moving water (`dataFor`), the texture each picture's beats are drawn into, the
   * pictures whose last beat it holds, and when the light each picture shows was drawn (by the map or a beat,
   * performance.now, ms). */
  private datas = new Map<Texture, Texture[]>();
  private anims = new Map<Texture, Texture>();
  private beaten = new Set<Texture>();
  private lit = new Map<Texture, number>();
  /** How often it beats, and whether a beat is being timed on the card. */
  readonly pace = new WaterPace();
  private timing = false;

  /** The moving water of each plate drawn (by slot), and when the light each plate's lit layer shows was drawn (performance.now, ms). */
  private plates = new Map<number, PlateMotion>();
  private litPlates = new Map<number, number>();
  /** The texture a plate's light is drawn into before it is put in its layer (`light`). */
  private scratch: Texture | null = null;

  /** The plate in slot `slot` was drawn with its moving water as `m` says: its light is what the map drew, till a beat lights it again. */
  drawn(slot: number, m: PlateMotion): void {
    this.plates.set(slot, m);
    this.litPlates.set(slot, performance.now());
  }

  /** Slot `slot` holds no plate with moving water any more. */
  release(slot: number): void { this.plates.delete(slot); this.litPlates.delete(slot); }

  /** When the light of the plate in slot `slot` was last drawn, by the map or a beat (performance.now, ms; none: it holds no moving water). */
  litAtSlot(slot: number): number | undefined { return this.litPlates.get(slot); }

  /** Light the plate in slot `slot` at the real time now into layer `into` of the plates' colour array, from its colour and its water's numbers in `arrays`, over the map's
   * squares of `cellM` m: false where the programs are not made yet, the land has no table or the plate has no moving water (`into` is then not drawn). The layer is another than the
   * plate's own, and is drawn from a texture the light is drawn into first: a pass never draws into a layer of an array it reads. Timed on the card, one beat at a time (`pace`). */
  light(gpu: HeldGpu, land: Land, arrays: PlateArrays, slot: number, into: number, cellM: number): boolean {
    const m = this.plates.get(slot), water = arrays.water(slot), binds = land.stillBinds(gpu, m?.wind ?? null);
    if (!m || water === null || !binds || !m.copies.length || notMade(gpu, ['still', 'plate_copy']).length) return false;
    this.litPlates.set(slot, performance.now());
    const timer = this.timing ? null : gpu.timer();
    if (timer) this.timing = true;
    const side = arrays.colour.w, scratch = (this.scratch ??= gpu.texture('plate light', side, side, BEAT_FORMAT, 1, 1, true));
    const now = between.live().realS, p = gpu.pass(scratch);
    // (The first copy is drawn over the whole layer, so the plate's edges outside the map come with it.)
    [{ ...m.copies[0], rect: [0, 0, side, side] }, ...m.copies.slice(1)].forEach(c => {
      const still = new Uniforms(4).vec4(...c.frame.slice(0, 4)).vec4(c.frame[4], c.frame[5], cellM, m.share).vec4(now, m.at).vec4(slot, water);
      p.draw('still', { rect: c.rect, binds: { ...binds, [BIND.picture]: arrays.colour, [BIND.motionA]: arrays.motionA, [BIND.motionB]: arrays.motionB, [BIND.still]: still.buffer } }, false);
    });
    p.end();
    const q = gpu.pass({ of: arrays.colour, layer: into });
    q.draw('plate_copy', { rect: [0, 0, side, side], binds: { [BIND.picture]: scratch } }, false);
    q.end();
    if (timer) timer.end().then(ms => { this.timing = false; if (ms !== null) this.pace.time(ms, performance.now()); });
    return true;
  }

  // ---- The picture-keyed light, drawn over pictures of a texture each (for map-compose.ts, map-pictures.ts and map-drawing.ts `motionOf` to use, till the plates take their place).

  /** The two textures that hold the moving water of picture texture `t`, made where it has none of its size: the map
   * draws a picture into `t` now, with its light as it stands now, so a beat drawn of the one before shows no more. */
  dataFor(gpu: Gpu, t: Texture): Texture[] {
    this.beaten.delete(t);
    this.lit.set(t, performance.now());
    let d = this.datas.get(t);
    if (d && (d[0].w !== t.w || d[0].h !== t.h)) { this.forget(gpu, t); d = undefined; }
    if (!d) { d = [0, 1].map(() => gpu.texture('water', t.w, t.h, BEAT_FORMAT, 1, 1, true)); this.datas.set(t, d); }
    return d;
  }

  /** Picture texture `t` is let go: so is its moving water, and the texture its beats were drawn into. */
  forget(gpu: Gpu, t: Texture): void {
    this.datas.get(t)?.forEach(d => gpu.drop(d));
    this.datas.delete(t);
    const anim = this.anims.get(t);
    if (anim) gpu.drop(anim);
    this.anims.delete(t);
    this.beaten.delete(t);
    this.lit.delete(t);
  }

  /** The texture to show in place of picture texture `t`: the one its last beat was drawn into (none: no beat was drawn
   * since the picture). */
  shownOf(t: Texture): Texture | null { return this.beaten.has(t) ? this.anims.get(t) ?? null : null; }

  /** When the light picture texture `t` shows was drawn, by the map or a beat (performance.now, ms; none: it holds no
   * moving water). */
  litAt(t: Texture): number | undefined { return this.lit.get(t); }

  /** The picture `t` with its moving water `m` drawn at the real time now (the page's clock, whatever picture is held in
   * tiles), over the map's squares of `cellM` m: the texture it is drawn into; null where the program is not made yet or
   * the land has no table (`shownOf` then gives what an earlier beat drew). Timed on the card, one beat at a time (`pace`). */
  draw(gpu: HeldGpu, land: Land, t: Texture, m: Motion, cellM: number): Texture | null {
    const binds = land.stillBinds(gpu, m.wind);
    if (!binds || !m.copies.length) return null;
    if (notMade(gpu, ['still_picture']).length) return null;
    let anim = this.anims.get(t) ?? null;
    if (anim?.w !== t.w || anim.h !== t.h) {
      if (anim) gpu.drop(anim);
      anim = gpu.texture('animation', t.w, t.h, BEAT_FORMAT, 1, 1, true);
      this.anims.set(t, anim);
    }
    this.beaten.add(t);
    this.lit.set(t, performance.now());
    const timer = this.timing ? null : gpu.timer();
    if (timer) this.timing = true;
    const now = between.live().realS, p = gpu.pass(anim);
    // (The first copy is drawn over the whole target, so the picture's edges outside the map come with it.)
    [{ ...m.copies[0], rect: [0, 0, t.w, t.h] }, ...m.copies.slice(1)].forEach(c => {
      const still = new Uniforms(4).vec4(...c.frame.slice(0, 4)).vec4(c.frame[4], c.frame[5], cellM, m.share).vec4(now, m.at);
      p.draw('still_picture', { rect: c.rect, binds: { ...binds, [BIND.picture]: t, [BIND.motionA]: m.data[0], [BIND.motionB]: m.data[1], [BIND.still]: still.buffer } }, false);
    });
    p.end();
    if (timer) timer.end().then(ms => { this.timing = false; if (ms !== null) this.pace.time(ms, performance.now()); });
    return anim;
  }

  /** Let the textures go (a lost context: the pictures they belong to are forgotten). */
  clear(): void { this.datas.clear(); this.anims.clear(); this.beaten.clear(); this.lit.clear(); this.plates.clear(); this.litPlates.clear(); this.scratch = null; }
}
