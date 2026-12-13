// The animals' sprites on the card, by need. Each frame the live layer says which animals are in view and how long their longest body is on the screen (`seen`); `step` asks the plan
// (animal-plan.ts) which packs to hold, has the loads (animal-packs.ts) fetch those that are missing, the largest on the screen first, and draws each animal from a pack of the array
// (animal-packs.ts) that is large enough. A pack that is not wanted stays till the room is needed. All is let go once no animal has been in view for a while (`IDLE_MS`), and while none has been (before the first, after the last) no pack is asked for.
import { Gpu, TOUCH_SCREEN, Texture } from './gpu';
import { Baked, PackName, SIZES, Sight, Want, costsOf, plan, sizeNeeded } from './animal-plan';
import { Packs, SPRITE_GAP, SPRITE_LAYERS, SPRITE_SIDE, packKey } from './animal-packs';
import { trace } from './trace';

declare const ANIMALS: { entries: Baked[] };

/** The largest size (texels of the body's length) a card with little room loads, and the largest size (an index of `SIZES`) on this card. */
const SIZE_MOST_TOUCH = 192, SIZE_MOST_ON_CARD = TOUCH_SCREEN ? SIZES.indexOf(SIZE_MOST_TOUCH) : SIZES.length - 1;
/** The sprites are let go once no frame has found an animal in view for this long, ms (judged by frames, not by a timer: a slow card draws a frame a minute). */
const IDLE_MS = 60000;
const PACK_NAMES: PackName[] = ['base', 'run'];

export class AnimalStore {
  private readonly animals: Baked[] = ANIMALS.entries;
  private readonly costs = costsOf(this.animals, SPRITE_GAP);
  private readonly packs: Packs;
  /** What a frame found in view, and the size each animal in view needs. */
  private readonly sights = new Map<number, Sight>();
  private readonly needs = new Map<number, number>();
  /** The kinds that live in the world, and of them those whose smallest size stays loaded. */
  private worldEnts: number[] = [];
  private floors: number[] = [];
  private lacking = false;
  private seenAt = -Infinity;

  /** `wake`: asked to draw the live layer again once a pack came into use. */
  constructor(private readonly wake: () => void) { this.packs = new Packs(this.animals, ent => this.needs.get(ent) ?? 0, ent => this.floors.includes(ent), wake); }

  /** Animal `ent`'s longest body, `lengthM` m, is in view where a pixel of the screen takes `mpp` m; `run`: some body of it runs. */
  seen(ent: number, lengthM: number, run: boolean, mpp: number): void {
    const was = this.sights.get(ent), px = lengthM / mpp;
    this.sights.set(ent, { ent, px: Math.max(px, was?.px ?? 0), run: run || !!was?.run });
  }

  /** The animals the kinds of the world are drawn as (their smallest size stays loaded). */
  world(ents: number[]): void { this.worldEnts = ents; }

  /** Whether packs are on their way, or an animal in view still lacks the size it needs. */
  coming(): boolean { return this.packs.coming.size > 0 || this.lacking; }

  /** The array of sprites on `gpu` (a blank one of one texel while no pack is in it), and the lookup of its cells; none before the job that makes them (`upload`) has run. */
  texture(gpu: Gpu): Texture | null { return this.packs.on(gpu); }
  lookup(gpu: Gpu): Texture | null { return this.packs.cells(gpu); }

  /** Whether something waits for the card: a texture to make, or cells to write. */
  waiting(): boolean { return this.packs.due(); }

  /** The job of the animals on `gpu` (`Packs.upload`): textures made, else cells written up to `limit` bytes. The bytes. */
  upload(gpu: Gpu, limit: number): number { return this.packs.upload(gpu, limit); }

  /** After the GPU lost what it held: the packs are loaded anew where animals are in view. */
  lost(): void { this.release(true); }

  /** The packs asked for now, in the order to load them: what the plan says, then the smallest size of the kinds of the world. */
  private asked(): Want[] {
    const now = performance.now(), capOf = (ent: number) => { const c = this.packs.capped.get(ent); return c && c.until > now ? c.size : SIZE_MOST_ON_CARD; };
    const p = plan([...this.sights.values()], this.worldEnts, this.costs, SPRITE_LAYERS * SPRITE_SIDE * SPRITE_SIDE, capOf);
    this.floors = p.floors;
    return [...p.wants, ...p.floors.map(ent => ({ ent, pack: 'base' as PackName, size: 0 }))];
  }

  /** At each frame of the live layer on `gpu`, after its layers said what is in view (`seen`): draw each animal from the pack that suits its size, start the loads that are missing (the
   * largest on the screen first, the smallest size first where an animal has nothing yet), and, once no animal has been in view for `IDLE_MS` (or ever), let all go and ask for nothing. */
  step(gpu: Gpu): void {
    const now = performance.now();
    this.packs.gpu = gpu;
    if (this.sights.size) this.seenAt = now;
    else if (now - this.seenAt > IDLE_MS) {
      if (this.packs.held) this.release(false);
      return;
    }
    const wanted = this.asked();
    this.needs.clear();
    for (const s of this.sights.values()) this.needs.set(s.ent, sizeNeeded(s.px, this.costs.largest(s.ent)));
    let changed = false;
    for (const [ent, need] of this.needs) for (const pack of PACK_NAMES) changed = this.packs.use(ent, pack, need) || changed;
    if (changed) this.wake();
    this.lacking = false;
    for (const w of wanted) {
      if (this.packs.has(w.ent, w.pack, w.size) || this.packs.failed.has(packKey(w.ent, w.pack, w.size))) continue;
      this.lacking = true;
      const size = w.pack === 'base' && !this.packs.has(w.ent, 'base', 0) ? 0 : w.size;
      if (this.packs.free(w.ent, w.pack) && !this.packs.failed.has(packKey(w.ent, w.pack, size))) this.packs.begin(w.ent, w.pack, size);
    }
    this.sights.clear();
  }

  /** Everything is let go: the packs, the array and the lookup. */
  private release(lost: boolean): void {
    this.packs.release(lost);
    this.lacking = false;
    this.needs.clear();
    trace('animals-released', {});
  }
}
