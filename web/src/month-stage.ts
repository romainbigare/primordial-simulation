// A month's frame of the world, made for the screen in steps. What the frame's cover needs is made on the page's thread a few squares at a time, in the
// frame's start under the budget (job-budget.ts, work 'month'), without touching what the screen shows; when it is whole it is published at once
// (the cover, the land, the things together), and the map begins a version of it (map-clock.ts `keyframe`): no plate is drawn of half a month.

import { spend } from './cost';

/** The steps of a stage: each yield is some squares made (the units the budget counts); what it returns is the publishing of what was made. */
export type Steps<T = () => void> = Generator<number, T, undefined>;

/** Step through `steps` to the end and give what it returns. */
export function drain<T>(steps: Steps<T>): T {
  for (;;) { const r = steps.next(); if (r.done) return r.value; }
}

/** The steps `steps`, the ms of the page's thread each takes summed in `key` (cost.ts `BOOK.stepParts`). */
export function* part<T>(key: string, steps: Steps<T>): Steps<T> {
  for (;;) {
    const began = performance.now(), r = steps.next();
    spend(key, performance.now() - began);
    if (r.done) return r.value;
    yield r.value;
  }
}

export class MonthStage {
  private steps: Steps | null = null;
  private ready: (() => void) | null = null;

  /** Whether a month is being made or waits to be published. */
  running(): boolean { return this.steps !== null || this.ready !== null; }

  /** Make `steps` and publish what they return, in place of the stage under way (let go). */
  begin(steps: Steps): void { this.steps = steps; this.ready = null; }

  /** Let the stage under way go. */
  stop(): void { this.steps = null; this.ready = null; }

  /** Make steps until `units` squares are made (one at least): the squares made. Where the month is whole it is published, in a frame of its own. */
  run(units: number): number {
    if (this.ready) { const publish = this.ready; this.ready = null; publish(); return 0; }
    let done = 0;
    while (this.steps && (done === 0 || done < units)) {
      const r = this.steps.next();
      if (r.done) { this.ready = r.value; this.steps = null; } else done += r.value;
    }
    return done;
  }
}
