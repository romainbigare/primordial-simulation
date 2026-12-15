// The light of the moving water, drawn again at every beat of the page's real time over the plates the map shows
// (web/shaders/still.wgsl): the map writes, beside each plate, what its moving water needs (web/shaders/lib/motion.wgsl:
// two more layers, the plate's own among the water arrays; the plant cover is drawn over the first, so they keep what shows of the water),
// and a beat takes the surface's light the plate was drawn at away and puts the surface's light now in its place,
// touching no other pixel. The map itself is not drawn again. Each plate lit is drawn into a layer of the plates' colour array of its own
// (`PlateArrays.takeLit`), which the screen shows in place of the plate: its light is drawn into the plates' scratch first (a pass never draws into a layer of an
// array it reads), then laid in its layer.
import { HeldGpu, Uniforms, notMade } from './gpu';
import { Land } from './land';
import type { PlateArrays } from './plate-arrays';
import { SCRATCH } from './plate-budget';
import { WaterPace } from './pace';
import { between } from './between';
import { BIND } from './layout';
import { BOOK, timed } from './cost';

/** The moving water of a plate (`Beat.drawn`): where and how each copy of the map was drawn into it (the target rectangle x, y, w, h px, and `frameOf`'s numbers), the real
 * time s and the share between the world's frames it was drawn at, and the wind it was drawn with (land.ts `windOf`). */
export interface PlateMotion { copies: { rect: number[]; frame: number[] }[]; at: number; share: number; wind: Uint16Array | null }

export class Beat {
  /** How often it beats, and whether a beat is being timed on the card. */
  readonly pace = new WaterPace();
  private timing = false;

  /** The moving water of each plate drawn (by slot), and when the light each plate shows was drawn (performance.now, ms). */
  private plates = new Map<number, PlateMotion>();
  private litPlates = new Map<number, number>();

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
   * plate's own, and is drawn from the plates' scratch, which the light is drawn into first. Timed on the card, one beat at a time (`pace`). */
  light(gpu: HeldGpu, land: Land, arrays: PlateArrays, slot: number, into: number, cellM: number): boolean {
    const m = this.plates.get(slot), water = arrays.water(slot), binds = timed(BOOK.beatParts.binds, () => land.stillBinds(gpu, m?.wind ?? null));
    if (!m || water === null || !binds || !m.copies.length || notMade(gpu, ['still', 'plate_copy']).length) return false;
    this.litPlates.set(slot, performance.now());
    const timer = this.timing ? null : timed(BOOK.beatParts.timer, () => gpu.timer());
    if (timer) this.timing = true;
    const side = arrays.colour.w, now = between.now().realS, p = gpu.pass({ of: arrays.scratch, layer: SCRATCH.picture });
    // (The first copy is drawn over the whole layer, so the plate's edges outside the map come with it.)
    timed(BOOK.beatParts.still, () => [{ ...m.copies[0], rect: [0, 0, side, side] }, ...m.copies.slice(1)].forEach(c => {
      const still = new Uniforms(4).vec4(...c.frame.slice(0, 4)).vec4(c.frame[4], c.frame[5], cellM, m.share).vec4(now, m.at).vec4(slot, water);
      p.draw('still', { rect: c.rect, binds: { ...binds, [BIND.picture]: arrays.colour, [BIND.motionA]: arrays.motionA, [BIND.motionB]: arrays.motionB, [BIND.still]: still.buffer } }, false);
    }));
    p.end();
    timed(BOOK.beatParts.copy, () => { const q = gpu.pass({ of: arrays.colour, layer: into }); q.draw('plate_copy', { rect: [0, 0, side, side], binds: { [BIND.plateScratch]: arrays.scratch } }, false); q.end(); });
    if (timer) timer.end().then(ms => { this.timing = false; if (ms !== null) this.pace.time(ms, performance.now()); });
    return true;
  }

  /** Let the plates' moving water go (a lost context: the textures are made anew). */
  clear(): void { this.plates.clear(); this.litPlates.clear(); }
}
