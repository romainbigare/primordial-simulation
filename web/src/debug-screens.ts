// Timings for the short recovery trace. Capture on fence completion, never on a poll.
/** Newest completed screens per checkpoint. Longer windows still keep their peaks and count. */
const SCREEN_TAIL = 8;
/** Minimum time between recovery samples on completed screens, ms. */
const BREADCRUMB_MS = 1000;
type ScreenTime = [number | null, number, number | null, number];

/** Durations in milliseconds, rounded to tenths for the bounded journal. */
function screenTime(ms: number): number { return Math.round(ms * 10) / 10; }

export class DebugScreens {
  private active = false;
  private previous: number | null = null;
  private count = 0;
  private cpu = 0;
  private fence = 0;
  private tail: ScreenTime[] = [];
  private breadcrumb: ((sample: object) => void) | null = null;
  private lastBreadcrumb: number | null = null;

  /** Use the existing completion times to sample progress without another timer. */
  onBreadcrumb(callback: (sample: object) => void): void { this.breadcrumb = callback; }

  record(on: boolean): void {
    this.active = on;
    this.previous = null;
    this.reset();
  }

  landed(now: number, compose: number, submit: number | null, fence: number): void {
    if (this.breadcrumb && (this.lastBreadcrumb === null || now - this.lastBreadcrumb >= BREADCRUMB_MS)) {
      this.lastBreadcrumb = now;
      try { this.breadcrumb({ compose_ms: screenTime(compose), submit_ms: submit === null ? null : screenTime(submit), fence_ms: screenTime(fence) }); }
      catch { /* A recovery sample must not interrupt rendering. */ }
    }
    if (!this.active) return;
    const gap = this.previous === null ? null : screenTime(now - this.previous);
    this.previous = now;
    this.count++;
    this.cpu = Math.max(this.cpu, compose);
    this.fence = Math.max(this.fence, fence);
    if (this.tail.length === SCREEN_TAIL) this.tail.shift();
    this.tail.push([gap, screenTime(compose), submit === null ? null : screenTime(submit), screenTime(fence)]);
  }

  take(): object {
    const data = { completed: this.count, peak_compose_ms: screenTime(this.cpu), peak_fence_ms: screenTime(this.fence), screens_ms: this.tail };
    this.reset();
    return data;
  }

  private reset(): void {
    this.count = this.cpu = this.fence = 0;
    this.tail = [];
  }
}
