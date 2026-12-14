// The versions of the world the plates are drawn of. A version is the world's frames (a month), the look, the scene time its fire stands at
// (what the ground draws of a burn), the generations of the cover and of the live map's month it reads (a plate is a function of its place and
// its version, never of what is published while it is drawn), and the squares it is of (all of the map for a month and a look, the box a catch-up
// of the ground swept: ground-catchup.ts).
//
// A new version throws nothing away: the plates kept stay and show, each of the version it was drawn of, until a refresh draws the plates in
// view again aside, of the new version, and the screen shows them all at once by one fade (a change of the world) once every cell in view has a
// source of it at most one level too soft. A refresh begins only where the view rests, and one at a time: the months that came meanwhile are
// skipped to the latest (a version is made of the generations published when it begins). A look comes in at once, with no fade.
import { between, type Moment } from './between';
import { type Grid, type Squares, overlaps, squaresOfPlate } from './plate-grid';
import type { Slot } from './plate-store';

/** The fade a month's refresh comes in over the plates kept by, ms. */
export const SWAP_FADE_MS = 220;

/** One version: its number (they grow), the world's frames it is of (`between.frames`), the look, the scene time its fire stands at (ms), the
 * generations of the cover (`GpuLayer.adopt`) and of the live map's month (`Land.adopt`) it is drawn from, the squares it is of (null: the whole map), the number of the latest version
 * of the whole map up to it (`base`: a plate of a version before it is behind it, outside the squares of a version of a box), and when it began (performance.now, ms). */
export interface Version { id: number; base: number; frames: number; look: string; fireMs: number; cover: number; land: number; box: Squares | null; at: number }
/** The fade of a refresh: when it began, ms (performance.now), and how long it takes. */
interface Fade { at: number; ms: number }

export class Versions {
  /** The version the plates kept in view are of (null before the first is whole), the one being refreshed (null: none), and,
   * while the refresh fades in over the plates kept, the fade. */
  shown: Version | null = null;
  pending: Version | null = null;
  private fade: Fade | null = null;
  private issued = 0;

  /** The version the plates are drawn of now: the pending one, else the shown. */
  get current(): Version | null { return this.pending ?? this.shown; }

  /** The generations of one kind (`cover`, `land`) the versions that can draw plates or show the live layer read: the shown and the pending. */
  held(kind: 'cover' | 'land'): number[] { return [this.shown, this.pending].filter((v): v is Version => v !== null).map(v => v[kind]); }

  /** The version alive numbered `id` (null: none). */
  of(id: number): Version | null { return [this.shown, this.pending].find(v => v?.id === id) ?? null; }

  /** The numbers of the versions alive: shown and pending. */
  alive(): number[] { return [this.shown, this.pending].filter((v): v is Version => v !== null).map(v => v.id); }

  /** Begin refreshing `box` (null: the whole map) of the world's frames `frames` in `look`, its fire standing at scene time `fireMs`, drawn from generation `cover` of the cover and `land` of the live map's month.
   * One begun before and not yet shown is let go: its plates are never shown. */
  begin(frames: number, look: string, fireMs: number, cover: number, land: number, box: Squares | null): Version {
    const id = ++this.issued;
    this.pending = { id, base: box ? this.shown?.base ?? 0 : id, frames, look, fireMs, cover, land, box, at: performance.now() };
    this.fade = null;
    return this.pending;
  }

  /** The pending version is whole in view: its plates show, over the plates kept by a fade of `fadeMs` (0, or none shown yet: at once, and then it is the one shown). Whether it is shown (the caller swaps its plates in). */
  commit(now: number, fadeMs: number): boolean {
    if (!this.pending) return false;
    if (this.shown && fadeMs > 0) { this.fade = { at: now, ms: fadeMs }; return false; }
    this.finish();
    return true;
  }

  /** How far the fade has come, as the share the refresh covers the plates kept: 1 where none runs. */
  faded(now: number): number { return this.fade ? Math.min(1, (now - this.fade.at) / this.fade.ms) : 1; }

  /** Whether the refresh shows over the plates kept. */
  fading(): boolean { return this.fade !== null; }

  /** The fade has come to its end, or `early` (the view moves: the plates drawn aside are the screen's at once): the refresh is the version shown. Whether it was (the caller swaps its plates in). */
  endFade(now: number, early: boolean): boolean {
    if (!this.fade || (!early && this.faded(now) < 1)) return false;
    this.finish();
    return true;
  }

  private finish(): void {
    this.shown = this.pending;
    this.pending = null;
    this.fade = null;
  }

  /** A lost context: nothing drawn is left, so the pending version is the first again and nothing fades. */
  lost(): void { this.shown = this.pending = null; this.fade = null; }
}

/** The share the flows stand at for a plate of `v` drawn now (`Moment.flowShare`): 1 where the world's frames are the same; where a frame
 * came since (the flows turned, a blend runs from the frame before it), 0, the version's latest frame. The generations the version names
 * hold its own frames. */
export function flowShareOf(v: Version): number { return v.frames === between.frames ? 1 : 0; }

/** The moment a plate of `v` is drawn at, whenever it is drawn: its generations at their end state, the flows at `flowShareOf`, its fire at the scene time it began at. So two plates of
 * one version show one month, whatever frames came between their draws. */
export function momentOf(v: Version): Moment { return between.plate(flowShareOf(v), v.fireMs); }

/** Whether the plate in slot `s` is of a month before the version `v` (under the squares of a version of a box: of a version before it; outside them: of one before the last of the whole map): it is to be drawn again. */
export function behind(g: Grid, s: Slot, v: Version): boolean { return behindSquares(squaresOfPlate(g, s.at), s.version, v); }

/** Whether what was made for version `madeFor` over `squares` (a plate, or a tile of the trees) is of a month before the version `v` (under the squares of a version of a box: of a version before it; outside them: of one before the last of the whole map). */
export function behindSquares(squares: Squares, madeFor: number, v: Version): boolean { return madeFor < (v.box !== null && overlaps(squares, v.box) ? v.id : v.base); }

