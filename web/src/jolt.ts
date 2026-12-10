// The Jolt of god mode (docs/handover.md 11.3): the flash of light over the whole view a blast gives, by its strength,
// dying away in a moment, as the eye is dazzled (its bloom); the map's shake is `God.shake`. A tool adds its flashes
// here (a meteor's landing, meteor.ts); the page shows them over the map (page-overlay.ts).

/** A flash dies away by e^-(t / `FLASH_MS`); after `FLASH_SPENT` of that it is gone. */
const FLASH_MS = 80, FLASH_SPENT = 6;
/** The flash of strength 1 covers the view with this much of its light: the ground always shows through it. */
const FLASH_MOST = 0.35;

export class Flashes {
  /** The flashes not spent: when (ms) and how strong, 0..1. */
  private list: { t: number; strength: number }[] = [];

  /** A flash at `t` (performance.now, ms) of strength `strength`, 0..1. */
  add(t: number, strength: number): void { this.list.push({ t, strength: Math.min(Math.max(strength, 0), 1) }); }

  /** How strong the flashes are at `now` (ms), 0..1. */
  level(now: number): number {
    this.list = this.list.filter(f => now - f.t < FLASH_SPENT * FLASH_MS);
    return Math.min(this.list.reduce((s, f) => s + (now >= f.t ? f.strength * Math.exp(-(now - f.t) / FLASH_MS) : 0), 0), 1);
  }

  /** No flash any more. */
  clear(): void { this.list = []; }
}

/** Show flashes of strength `level` (0..1) over the map with the element `el` (a warm white veil, brightest about the
 * view's middle). */
export function showFlash(el: HTMLElement, level: number): void {
  const shown = level > 0.005;
  el.style.display = shown ? '' : 'none';
  if (shown) el.style.opacity = (FLASH_MOST * level).toFixed(3);
}
