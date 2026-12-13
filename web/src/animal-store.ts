// The animals' sprites on the card, by need. Each frame the live layer says which animals are in view and how long their longest body is on the screen (`seen`); `step` asks the plan
// (animal-plan.ts) which packs to hold, has the loads (animal-load.ts) fetch those that are missing, the largest on the screen first, and draws each animal from the smallest pack it
// has that is at least as large as it needs, else the largest it has (animal-array.ts holds the array and the lookup the shaders read). A pack that is not wanted stays till the room is
// needed: then the least used leaves first, never one that is drawn from now or the smallest size of a kind that lives in the world. All is let go once no animal has been in view for a
// while (`IDLE_MS`). One store holds all of this for a page: nothing is kept in the module.
import { Gpu, TOUCH_SCREEN, Texture } from './gpu';
import { Baked, PackName, SIZES, Want, costsOf, plan, sizeNeeded } from './animal-plan';
import { SPRITE_GAP, SPRITE_LAYERS, SPRITE_SIDE, SpriteArray, packKey } from './animal-array';
import { Load, PackLoads } from './animal-load';
import { trace } from './trace';

declare const ANIMALS: { entries: Baked[] };

/** The largest size (texels of the body's length) loaded where the card has little room: a screen touched with a finger gets no more than this. */
const SIZE_MOST_TOUCH = 192;
/** The sprites are let go once no frame has found an animal in view for this long, ms. Judged by frames (`step`), not by a timer: a slow card draws a frame a minute. */
const IDLE_MS = 60000;
/** The largest size an animal is loaded at on this card (an index of `SIZES`). */
const SIZE_MOST_ON_CARD = TOUCH_SCREEN ? SIZES.indexOf(SIZE_MOST_TOUCH) : SIZES.length - 1;
const PACK_NAMES: PackName[] = ['base', 'run'];

export class AnimalStore {
  private gpu: Gpu | null = null;
  private blank: Texture | null = null;
  private readonly animals: Baked[] = ANIMALS.entries;
  private readonly costs = costsOf(this.animals, SPRITE_GAP);
  private readonly array = new SpriteArray(this.animals, ent => this.needs.get(ent) ?? 0);
  private readonly loads = new PackLoads(this.animals, this.array, { gpu: () => this.gpu, keeps: key => this.kept.has(key), arrived: load => this.arrived(load) });
  /** What a frame found in view (`seen`), and the size (an index of `SIZES`) each animal in view needs, as the last step found. */
  private readonly sights = new Map<number, { ent: number; px: number; run: boolean }>();
  private readonly needs = new Map<number, number>();
  /** The kinds that live in the world (`world`), and of them those whose smallest size is held, with the packs of those. */
  private worldEnts: number[] = [];
  private floors: number[] = [];
  private kept = new Set<string>();
  private lacking = false;
  private seenAt = -Infinity;

  /** `wake`: asked to draw the live layer again once a pack came into use. */
  constructor(private readonly wake: () => void) {}

  /** Animal `ent`'s longest body, `lengthM` m, is in view where a pixel of the screen takes `mpp` m; `run`: some body of it runs. */
  seen(ent: number, lengthM: number, run: boolean, mpp: number): void {
    const was = this.sights.get(ent), px = lengthM / mpp;
    this.sights.set(ent, { ent, px: Math.max(px, was?.px ?? 0), run: run || !!was?.run });
  }

  /** The animals the kinds of the world are drawn as (their smallest size stays loaded). */
  world(ents: number[]): void { this.worldEnts = ents; }

  /** Whether packs are on their way, or an animal in view still lacks the size it needs. */
  coming(): boolean { return this.loads.busy || this.lacking; }

  /** The array of sprites on `gpu`: once a pack is loading, else a blank one of one texel (`animals.w` is 1: no animal is drawn). */
  texture(gpu: Gpu): Texture {
    if (this.gpu === gpu && this.array.texture) return this.array.texture;
    return (this.blank ??= gpu.texture('animals', 1, 1, 'rgba8unorm-srgb', 2, 1));
  }

  /** The lookup of the cells on `gpu` (animal-lookup.ts). */
  lookup(gpu: Gpu): Texture { return this.array.cells(gpu); }

  /** After the GPU lost what it held: the packs are loaded anew where animals are in view. */
  lost(): void {
    this.array.release(null);
    this.blank = null; this.lacking = false;
    this.loads.stop(true);
  }

  /** The packs asked for now, in the order to load them: what the plan says, then the smallest size of the kinds of the world. */
  private asked(): Want[] {
    const now = performance.now(), p = plan([...this.sights.values()], this.worldEnts, this.costs, SPRITE_LAYERS * SPRITE_SIDE * SPRITE_SIDE, ent => this.loads.cap(ent, now, SIZE_MOST_ON_CARD));
    this.floors = p.floors;
    return [...p.wants, ...p.floors.map(ent => ({ ent, pack: 'base' as PackName, size: 0 }))];
  }

  /** At each frame of the live layer on `gpu`, after its layers said what is in view (`seen`): draw each animal from the pack that suits its size, start the loads that are missing (the
   * largest on the screen first, the smallest size first where an animal has nothing yet), and let all go once no animal has been in view for `IDLE_MS`. */
  step(gpu: Gpu): void {
    const now = performance.now();
    this.gpu = gpu;
    if (this.sights.size) this.seenAt = now;
    else if (now - this.seenAt > IDLE_MS && this.array.held) return this.release();
    const wanted = this.asked();
    this.needs.clear();
    for (const s of this.sights.values()) this.needs.set(s.ent, sizeNeeded(s.px, this.costs.largest(s.ent)));
    this.kept = new Set(this.floors.map(ent => packKey(ent, 'base', 0)));
    let changed = false;
    for (const [ent, need] of this.needs) {
      for (const pack of PACK_NAMES) {
        changed = this.array.drawFrom(ent, pack, need) || changed;
        this.array.touch(ent, pack);
      }
    }
    if (changed) this.wake();
    this.lacking = false;
    for (const w of wanted) {
      if (this.array.has(w.ent, w.pack, w.size) || this.loads.broken(packKey(w.ent, w.pack, w.size))) continue;
      this.lacking = true;
      const size = w.pack === 'base' && !this.array.has(w.ent, 'base', 0) ? 0 : w.size;
      if (this.loads.free(w.ent, w.pack) && !this.loads.broken(packKey(w.ent, w.pack, size))) this.loads.begin(w.ent, w.pack, size);
    }
    this.sights.clear();
  }

  /** Everything is let go: the array, the packs and the lookup. */
  private release(): void {
    this.loads.stop(false);
    this.array.release(this.gpu);
    this.lacking = false;
    this.needs.clear();
    trace('animals-released', {});
  }

  /** A pack is whole in the array: it is drawn where it is the size its animal needs, and the card is asked to draw. */
  private arrived(load: Load): void {
    this.array.whole(load.ent, load.pack, load.size, load.head!, this.floors.includes(load.ent));
    trace('animals-packWhole', { key: load.key, ms: Math.round(performance.now() - load.began) });
    this.wake();
  }
}
