// The versions of the world the plates are drawn of: a version is the world's frame, the share of the blend between that frame
// and the one before (a keyframe, between.ts), the look, the scene time its fire stands at (what the ground draws of a burn) and the generations of the cover and of the live map's month it reads (a plate is a function of its place and its version, never of what is published while it is drawn).
// A month's keyframe, a look and a catch-up of the ground (ground-catchup.ts) are all versions: a catch-up draws only the plates its swept squares lie under and carries the rest over. Plates of one version are all of one moment, so the screen is never
// a patchwork of two months. A new version is drawn in the background while the screen shows the last whole; it is committed
// once every cell in view has a source of it at most one level too soft, and a world change then comes in over the last by one
// fade over the time to the next keyframe. A look, an edit and every other change that is not the world's own time shows at
// once. What waits for the map to show the world's frame (`shown`) is told at the commit.
import { schedule } from './schedule';
import { between, type Moment } from './between';

/** One version: its number (they grow), the world's frames it is of (`between.frames`), the share of the blend it is drawn
 * at, the look, the scene time its fire stands at (ms), the generations of the cover (`GpuLayer.adopt`) and of the live map's month (`Land.adopt`) it is drawn from, and when it began (performance.now, ms). */
export interface Version { id: number; frames: number; share: number; look: string; fireMs: number; cover: number; land: number; at: number }

/** The longest the world's next frame waits for the map to show the last, ms (`Versions.shown`): a card too slow to commit
 * it in this time shows it when it can. */
export const SHOWN_MOST_MS = 1500;
/** The fade of a world change: when it began, ms (performance.now), and how long it takes. */
interface Fade { at: number; ms: number }

export class Versions {
  /** The version the screen shows (null before the first is committed), the one being drawn (null: none), and, while a
   * fade runs, the one it comes in over. */
  shown: Version | null = null;
  pending: Version | null = null;
  old: Version | null = null;
  private fade: Fade | null = null;
  /** The time the fade of the pending version takes, ms (0: it shows at once). */
  private fadeMs = 0;
  private issued = 0;
  private waiting: (() => void)[] = [];

  /** The version the plates are drawn of now: the pending one, else the shown. */
  get current(): Version | null { return this.pending ?? this.shown; }

  /** The generations of one kind (`cover`, `land`) the versions that can draw plates read: the shown and the pending. */
  held(kind: 'cover' | 'land'): number[] { return [this.shown, this.pending].filter((v): v is Version => v !== null).map(v => v[kind]); }

  /** The numbers of the versions alive: shown, pending, old. */
  alive(): number[] { return [this.shown, this.pending, this.old].filter((v): v is Version => v !== null).map(v => v.id); }

  /** Begin drawing a version of the world's frames `frames` at `share` in `look`, its fire standing at scene time `fireMs`, drawn from generation `cover` of the cover and `land` of the live map's month, which comes in over the last in `fadeMs`
   * (0: at once). One begun before is let go: its plates are never shown. */
  begin(frames: number, share: number, look: string, fadeMs: number, fireMs: number, cover: number, land: number): Version {
    this.pending = { id: ++this.issued, frames, share, look, fireMs, cover, land, at: performance.now() };
    this.fadeMs = fadeMs;
    return this.pending;
  }

  /** The pending version is whole in view: it is shown, over the last by its fade where it has one. */
  commit(now: number): void {
    if (!this.pending) return;
    this.old = this.fadeMs > 0 && this.shown ? this.shown : null;
    this.shown = this.pending;
    this.pending = null;
    this.fade = this.old ? { at: now, ms: this.fadeMs } : null;
    this.waiting.splice(0).forEach(go => go());
  }

  /** How far the fade has come, as the share the shown version covers the old one: 1 where none runs. */
  faded(now: number): number { return this.fade ? Math.min(1, (now - this.fade.at) / this.fade.ms) : 1; }

  /** Whether a fade runs. */
  fading(): boolean { return this.fade !== null; }

  /** End a fade that has come to its end; the number of the version it came in over (to let its plates go), else null. */
  endFade(now: number): number | null {
    if (!this.fade || this.faded(now) < 1) return null;
    const old = this.old!.id;
    this.fade = null; this.old = null;
    return old;
  }

  /** A lost context: nothing drawn is left, so the pending version is the first again and nothing fades. */
  lost(): void { this.shown = this.old = null; this.fade = null; }

  /** Resolves once the pending version is shown, at once where none is pending (`waits` false), or after `SHOWN_MOST_MS`. */
  whenShown(waits: boolean): Promise<void> {
    if (!waits) return Promise.resolve();
    return new Promise<void>(go => {
      const timer = schedule.after(SHOWN_MOST_MS, () => done());
      const done = () => { schedule.cancel(timer); this.waiting = this.waiting.filter(w => w !== done); go(); };
      this.waiting.push(done);
    });
  }
}

/** The share the flows stand at for a plate of `v` drawn now (`Moment.flowShare`): the version's own where the world's frames are the same; where a frame
 * came since (the flows turned, the blend runs from the frame before it), share 0, the version's latest frame. The generations the version names
 * hold its own frames, so they stand at `v.share` whatever came since. */
export function flowShareOf(v: Version): number { return v.frames === between.frames ? v.share : 0; }

/** The moment a plate of `v` is drawn at, whenever it is drawn: its generations at the version's share, the flows at `flowShareOf`, its fire at the scene time it began at. So two plates of
 * one version show one month, whatever frames came between their draws. */
export function momentOf(v: Version): Moment { return between.at(v.share, flowShareOf(v), v.fireMs); }
