// The animals' sprites on the card: one array of a fixed size for the device (`SPRITE_SIDE`, `SPRITE_LAYERS`: the room it has) that holds the cells of the packs (animal-store.ts
// chooses which), shelved (animal-shelves.ts), with three mip levels of each cell, and a lookup texture (animal-lookup.ts) that tells the shaders where each cell lies.
// Each animal is drawn from the smallest pack it has that is at least as large as it needs, else the largest it has (`drawFrom`).
import { Gpu, TOUCH_SCREEN, Texture } from './gpu';
import { Book, Place, Size } from './animal-shelves';
import { Lookup } from './animal-lookup';
import { Baked, PackName, SIZES, cellsOfPack, sizeDrawn } from './animal-plan';

/** The side of a layer of the array, texels, the layers and the mip levels each cell keeps. A screen touched with a finger (whose browser gives a page little memory) has 19 layers of 512 with 2 levels (23.75 MiB),
 * any other 18 of 1024 with 3 (94.5 MiB). A body drawn smaller than its size's texels reads the lower levels; its size is chosen to be no more than about twice as large as the body. */
export const SPRITE_SIDE = TOUCH_SCREEN ? 512 : 1024, SPRITE_LAYERS = TOUCH_SCREEN ? 19 : 18, SPRITE_LEVELS = TOUCH_SCREEN ? 2 : 3;
/** The clear texels about a cell in its rectangle, in all: one texel of the lowest level on each side, so the sampler's reads at any level never reach another cell's texels. */
export const SPRITE_GAP = 2 ** SPRITE_LEVELS;

/** A cell of a pack: its box in its animal's frame (`lox`, `loy`) and its size, and where the pack's file puts it. */
export interface Cell { x: number; y: number; w: number; h: number; lox: number; loy: number }
/** What a pack's worker tells of the pack: its frame's side and its cells (in the pack's order). */
export interface Head { frame: number; cells: Cell[] }
/** A pack in the array: its animal, pack and size (an index of `SIZES`), its frame's side and its cells. */
interface Resident { ent: number; pack: PackName; size: number; frame: number; cells: Cell[] }

export const packKey = (ent: number, pack: PackName, size: number): string => `${ent}/${pack}/${size}`;
const drawnKey = (ent: number, pack: PackName): string => `${ent}/${pack}`;

/** The array on one card, the packs in it and the size each animal is drawn from. `need(ent)` is the size (an index of `SIZES`) animal `ent` needs now. */
export class SpriteArray {
  /** The array (none: no pack has found room yet). */
  texture: Texture | null = null;
  private book: Book | null = null;
  private lookup: Lookup | null = null;
  private readonly residents = new Map<string, Resident>();
  private readonly drawn = new Map<string, number>();
  private clock = 0;

  constructor(private readonly animals: Baked[], private readonly need: (ent: number) => number) {}

  /** Whether the array or a pack in it is held. */
  get held(): boolean { return this.texture !== null || this.residents.size > 0; }

  /** The lookup of the cells on `gpu`. */
  cells(gpu: Gpu): Texture { return this.lookupOf().texture(gpu); }

  private lookupOf(): Lookup { return (this.lookup ??= new Lookup(this.animals.reduce((n, e) => n + e.cells, 0))); }

  /** Whether pack `pack` of animal `ent` is in the array at `size` or larger. */
  has(ent: number, pack: PackName, size: number): boolean { return SIZES.some((_, s) => s >= size && this.residents.has(packKey(ent, pack, s))); }

  /** Where the cells of the pack `key` lie in the array (none: it has no room). */
  placesOf(key: string): Place[] | undefined { return this.book?.packs.get(key)?.places; }

  /** Point the lookup's cells of animal `ent`'s pack `pack` at its pack of size `size`, or at none. */
  private pointCells(ent: number, pack: PackName, r: Resident | null): void {
    const at = r ? this.placesOf(packKey(ent, pack, r.size))! : [];
    cellsOfPack(this.animals[ent], pack).forEach((cell, j) => {
      const c = r?.cells[j], p = at[j];
      this.lookupOf().set(this.animals[ent].first + cell, c ? { layer: p.layer, x: p.x + SPRITE_GAP / 2, y: p.y + SPRITE_GAP / 2, frame: r!.frame, lox: c.lox, loy: c.loy, w: c.w, h: c.h } : null);
    });
  }

  /** Draw animal `ent`'s pack `pack` from the smallest size it has that is `need` or larger, else the largest it has; whether that changed what is drawn. */
  drawFrom(ent: number, pack: PackName, need: number): boolean {
    const have = SIZES.map((_, s) => s).filter(s => this.residents.has(packKey(ent, pack, s)));
    const size = sizeDrawn(have, need), was = this.drawn.get(drawnKey(ent, pack));
    if (size === was) return false;
    this.pointCells(ent, pack, size === undefined ? null : this.residents.get(packKey(ent, pack, size))!);
    if (size === undefined) this.drawn.delete(drawnKey(ent, pack)); else this.drawn.set(drawnKey(ent, pack), size);
    return true;
  }

  /** Mark the pack animal `ent` is drawn from as used now: the least used packs leave first. */
  touch(ent: number, pack: PackName): void {
    const size = this.drawn.get(drawnKey(ent, pack));
    if (size !== undefined) this.book?.touch(packKey(ent, pack, size), ++this.clock);
  }

  /** Packs `keys` left the array: all of them leave first, then each animal whose pack left is drawn from what stays (so none is pointed at a pack that is leaving). */
  private left(keys: string[]): void {
    const gone = keys.flatMap(key => this.residents.get(key) ?? []);
    for (const r of gone) { const key = packKey(r.ent, r.pack, r.size); this.residents.delete(key); this.book!.remove(key); }
    for (const r of gone) this.drawFrom(r.ent, r.pack, this.need(r.ent));
  }

  /** Find the pack `key` (animal `ent`'s, of the pack `pack`) room for cells of the sizes `sizes`: the least used packs that `keeps` does not name leave if it takes it, the last base pack of a kind never.
   * Whether it found room (the array is made on `gpu` with the first). */
  place(gpu: Gpu, key: string, ent: number, pack: PackName, sizes: Size[], keeps: (key: string) => boolean): boolean {
    const got = (this.book ??= new Book(SPRITE_LAYERS, SPRITE_SIDE)).add(key, pack === 'base' ? `${ent}` : null, sizes, ++this.clock, keeps);
    this.left(got.evicted);
    if (!got.places) return false;
    this.texture ??= gpu.texture('animals', SPRITE_SIDE, SPRITE_SIDE, 'rgba8unorm-srgb', SPRITE_LAYERS, SPRITE_LEVELS);
    return true;
  }

  /** The room of pack `key` is given back. */
  unplace(key: string): void { this.book?.remove(key); }

  /** The pack of animal `ent` at `size` is whole in the array: the animal is drawn from it where it is the size it needs, and the sizes below it that nothing holds are let go (`floor`: the smallest stays). */
  whole(ent: number, pack: PackName, size: number, head: Head, floor: boolean): void {
    this.residents.set(packKey(ent, pack, size), { ent, pack, size, frame: head.frame, cells: head.cells });
    this.drawFrom(ent, pack, this.need(ent));
    const now = this.drawn.get(drawnKey(ent, pack));
    this.left(Array.from({ length: size }, (_, s) => s).filter(s => !(floor && pack === 'base' && s === 0) && s !== now).map(s => packKey(ent, pack, s)));
  }

  /** Everything is let go: the array (dropped from `gpu`, none: it is gone already), the packs and the lookup. */
  release(gpu: Gpu | null): void {
    if (this.texture && gpu) gpu.drop(this.texture);
    this.texture = null; this.book = null; this.lookup = null;
    this.residents.clear(); this.drawn.clear();
  }
}
