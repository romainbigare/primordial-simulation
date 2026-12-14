// The versions of the world the plates are drawn of. A version is the world's frames (a month), the look, the scene time its fire
// stands at (what the ground draws of a burn), the generations of the cover and of the live map's month it reads (a plate is a function of its place and
// its version, never of what is published while it is drawn), and the squares it is of (all of the map for a month and a look, the box a catch-up
// of the ground swept: ground-catchup.ts).
//
// The screen shows one version, the one shown. A version that begins is drawn aside (the pending one: at most one, fixed once it begins, so the months
// that come meanwhile are skipped to the newest when it is done), and it fades in over the one shown, by its own time, once every plate
// the screen is composed from has its counterpart of the pending version (map-month.ts). At every moment the screen is of the one shown,
// or, while the fade runs, of exactly the two.
import { between, type Moment } from './between';
import { type Squares } from './plate-grid';

/** The fade a month comes in over the month shown, ms (the screen is the blend of the two over it). */
export const MONTH_FADE_MS = 1500;
/** The fade of a catch-up of the ground's box, ms (only the plates under the box differ). */
export const BOX_FADE_MS = 220;
/** The share of the fade at which what cannot blend (the trees' depth, the live layer's table) goes over from the month shown to the pending one. */
const FADE_HALF = 0.5;


/** One version: its number (they grow), the world's frames it is of (`between.frames`), the look, the scene time its fire stands at (ms), the
 * generations of the cover (`GpuLayer.adopt`) and of the live map's month (`Land.adopt`) it is drawn from, the squares it is of (null: the whole map), the number of the latest version
 * of the whole map up to it (`base`: a plate of a version before it is behind it, outside the squares of a version of a box), how long it fades in over the one shown (`fadeMs`; 0: at once) and when it began (performance.now, ms). */
export interface Version { id: number; base: number; frames: number; look: string; fireMs: number; cover: number; land: number; box: Squares | null; fadeMs: number; at: number }
/** The fade of the pending version: when it began, ms (performance.now). */
interface Fade { at: number }

export class Versions {
  /** The version the plates kept in view are of (null before the first is whole), the one being refreshed (null: none), and,
   * while the refresh fades in over the plates kept, the fade. */
  shown: Version | null = null;
  pending: Version | null = null;
  private fade: Fade | null = null;
  /** The share a test holds the fade at (null: it runs by its time). */
  private fixed: number | null = null;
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
  begin(frames: number, look: string, fireMs: number, cover: number, land: number, box: Squares | null, fadeMs: number): Version {
    const id = ++this.issued;
    this.pending = { id, base: box ? this.shown?.base ?? 0 : id, frames, look, fireMs, cover, land, box, fadeMs, at: performance.now() };
    this.fade = null;
    return this.pending;
  }

  /** The pending version is whole in view: it shows over the one shown by a fade of its own time (0, or none shown yet: at once, and then it is the one shown). Whether it is shown (the caller swaps its plates in). */
  commit(now: number): boolean {
    if (!this.pending) return false;
    if (this.shown && this.pending.fadeMs > 0) { this.fade = { at: now }; return false; }
    this.finish();
    return true;
  }

  /** How far the fade has come, as the share the pending version covers the one shown: 0 where none runs. */
  faded(now: number): number { return this.fade && this.pending ? this.fixed ?? Math.min(1, (now - this.fade.at) / this.pending.fadeMs) : 0; }

  /** For a test (the picture tool): hold the fade at `share`, so the screen stands blended of the two versions as long as it likes (null: let it run). */
  hold(share: number | null): void { this.fixed = share; }

  /** Whether the pending version shows over the one shown. */
  fading(): boolean { return this.fade !== null; }

  /** The fade has come to its end: the pending version is the one shown. Whether it was (the caller swaps its plates in). */
  endFade(now: number): boolean {
    if (!this.fade || this.faded(now) < 1) return false;
    this.finish();
    return true;
  }

  /** The version what cannot blend reads (the trees' depth, the live layer's table): the one with the larger share, a pure function of the fade. */
  seen(now: number): Version | null { return this.fading() && this.faded(now) >= FADE_HALF ? this.pending : this.shown; }

  /** The share of the fade from which the version pending is the one `seen`. */
  half(): number { return FADE_HALF; }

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
