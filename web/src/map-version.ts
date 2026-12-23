// The versions of the world the plates are drawn of. A version is of the whole map or of places. A whole version is the world's epoch (the frames of the season's first month, a new or opened world, a
// tape's frame: `between.epoch`), the look, the scene time its fire stands at (what the ground draws of a burn) and the generations of the cover and of the live map's month it reads (a plate is a
// function of its place and its version, never of what is published while it is drawn). A version of places is of a short list of boxes of squares that changed (ground-catchup.ts): it keeps the season
// of the version shown, reading that version's generations with the rows of the changed squares taken from the world now, and its marks of blows with
// those in its boxes taken from the latest (map-clock.ts `beginVersion`).
//
// The screen shows one version, the one shown. A version that begins is drawn aside (the pending one: at most one, fixed once it begins, so the seasons
// that come meanwhile are skipped to the newest when it is done), and it fades in over the one shown, by its own time, once every plate
// it waits for is drawn (its mirror, map-season.ts) and the moment it may show has come (`from`: a blow's contact). At every moment the screen is of the one shown,
// or, while the fade runs, of exactly the two.
import { between, type Moment } from './between';
import { type Grid, type Squares, overlaps, plateRect } from './plate-grid';
import type { Slot } from './plate-store';
import type { Fields } from './fields';
import type { Blow } from './blow-book';

/** The fade a season comes in over the season shown, ms (the screen is the blend of the two over it). */
export const SEASON_FADE_MS = 1500;
/** The fade of a version of places, ms (only the plates under its boxes differ). */
export const BOX_FADE_MS = 220;
/** The share of the fade at which what cannot blend (the trees' depth, the live layer's table) goes over from the version shown to the pending one. */
const FADE_HALF = 0.5;


/** What makes the fields of a frame of the map's squares. */
export type FieldsOf = () => Fields;
/** What a version was begun for: a season that came, a look, what the player's hand did, what an event of the world swept (map-season.ts `dueNext`). */
export type Of = 'season' | 'look' | 'hand' | 'event';
/** One version: what it is begun for, the world's epoch it is of (`between.epoch`), the look, the scene time its fire stands at (ms), the generations of the cover (`GpuLayer.adopt`) and of the live map's month (`Land.adopt`) it is drawn from,
 * what makes the fields of the map's squares it is drawn from (`fields`: a tape's frame; null: none), the marks of blows it shows (blow-book.ts: never changed), the boxes of squares it is of (null: the whole map), how long it fades in over the one shown (`fadeMs`; 0: at once)
 * and the real time (performance.now, ms) from which it may show (`from`; 0: at once). */
export interface VersionSpec { of: Of; epoch: number; look: string; fireMs: number; cover: number; land: number; fields: FieldsOf | null; marks: readonly Blow[]; boxes: Squares[] | null; fadeMs: number; from: number }
/** A version begun: with its number (they grow), the number of the latest version of the whole map up to it (`base`: a plate of a version before it is behind it, outside the boxes of a version of places) and when it began (performance.now, ms). */
export interface Version extends VersionSpec { id: number; base: number; at: number }
/** The fade of the pending version: the share it stood at at `at` (performance.now, ms), and the ms from there to the whole. */
interface Fade { at: number; from: number; ms: number }

export class Versions {
  /** The version the plates kept in view are of (null before the first is whole), the one being refreshed (null: none), and,
   * while the refresh fades in over the plates kept, the fade. */
  shown: Version | null = null;
  pending: Version | null = null;
  private fade: Fade | null = null;
  /** The share a test holds the fade at (null: it runs by its time). */
  private fixed: number | null = null;
  private issued = 0;
  /** The epoch of the version shown where it was seen behind the world's, and when first (performance.now, ms; null: not behind). */
  private lag: { of: number; at: number } | null = null;

  /** The version the plates are drawn of now: the pending one, else the shown. */
  get current(): Version | null { return this.pending ?? this.shown; }

  /** What one kind (`cover`, `land`, `fields`) of what the versions that can draw plates or show the live layer read is: the shown and the pending. */
  held<K extends 'cover' | 'land' | 'fields'>(kind: K): Version[K][] { return [this.shown, this.pending].filter((v): v is Version => v !== null).map(v => v[kind]); }

  /** The version alive numbered `id` (null: none). */
  of(id: number): Version | null { return [this.shown, this.pending].find(v => v?.id === id) ?? null; }

  /** The numbers of the versions alive: shown and pending. */
  alive(): number[] { return [this.shown, this.pending].filter((v): v is Version => v !== null).map(v => v.id); }

  /** How long the version shown has been behind the world's epoch `epoch` at `now`, ms (0: none shown, or it is of that epoch): from when it was first asked and found so, through months let go and newer ones, till a version of another epoch is shown. */
  waited(epoch: number, now: number): number {
    const of = this.shown?.epoch;
    if (of === undefined || of === epoch) { this.lag = null; return 0; }
    if (this.lag?.of !== of) this.lag = { of, at: now };
    return now - this.lag.at;
  }

  /** Begin the version `spec`. One begun before and not yet shown is let go: its plates are never shown. */
  begin(spec: VersionSpec): Version {
    const id = ++this.issued;
    this.pending = { ...spec, id, base: spec.boxes ? this.shown?.base ?? 0 : id, at: performance.now() };
    this.fade = null;
    return this.pending;
  }

  /** The pending version is whole in view: it shows over the one shown by a fade of its own time (0, or none shown yet: at once, and then it is the one shown). Whether it is shown (the caller swaps its plates in). */
  commit(now: number): boolean {
    if (!this.pending) return false;
    if (this.shown && this.pending.fadeMs > 0) { this.fade = { at: now, from: 0, ms: this.pending.fadeMs }; return false; }
    this.finish();
    return true;
  }

  /** How far the fade has come, as the share the pending version covers the one shown: 0 where none runs. */
  faded(now: number): number { const f = this.fade; return f ? this.fixed ?? Math.min(1, f.from + (1 - f.from) * (now - f.at) / f.ms) : 0; }

  /** Something waits for the fade under way: it ends within a box's fade (`BOX_FADE_MS`) from `now`, on from the share it has. */
  hurry(now: number): void {
    const f = this.fade;
    if (f && f.at + f.ms > now + BOX_FADE_MS) this.fade = { at: now, from: this.faded(now), ms: BOX_FADE_MS };
  }

  /** For a test (the picture tool): hold the fade at `share`, so the screen stands blended of the two versions as long as it likes (null: let it run). */
  hold(share: number | null): void { this.fixed = share; }

  /** Whether the pending version shows over the one shown. */
  fading(): boolean { return this.fade !== null; }

  /** Whether the pending version is a season still drawn aside: over one shown, its fade not begun. */
  waitingMonth(): boolean { return this.shown !== null && this.pending !== null && this.fade === null && this.pending.of === 'season'; }

  /** Let the pending version go before it shows. */
  drop(): void { this.pending = null; }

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
  lost(): void { this.shown = this.pending = null; this.fade = null; this.lag = null; }
}

/** The moment a plate of `v` is drawn at, whenever it is drawn: its generations at their end state, the flows of the latest frames, its fire at the scene time it began at. So two plates of
 * one version show one month, whatever frames came between their draws. */
export function momentOf(v: Version): Moment { return between.plate(v.fireMs); }

/** Whether the plate in slot `s` is of a version before the version `v` (under the boxes of a version of places: of a version before it; outside them: of one before the last of the whole map): it is to be drawn again. */
export function behind(g: Grid, s: Pick<Slot, 'at' | 'version'>, v: Version): boolean { return behindSquares(plateRect(g, s.at), s.version, v); }

/** Whether what was made for version `madeFor` over `squares` (a plate, or a tile of the trees) is of a version before the version `v` (under the boxes of a version of places: of a version before it; outside them: of one before the last of the whole map). */
export function behindSquares(squares: Squares, madeFor: number, v: Version): boolean { return madeFor < (v.boxes !== null && v.boxes.some(box => overlaps(squares, box)) ? v.id : v.base); }

