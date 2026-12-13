// The page thread's work made in steps: a stage runs the steps of one piece of work (a month's frame of the world, the layout of the signs) until the time
// the frame has spent reaches the target of the mode (job-budget.ts `targetMs`: page-thread work is timed, so it needs no learned cost), without touching what the screen shows; when it is whole it is published at once
// (a month's cover, land and things together; the signs' layout), and a month's map begins a version of it (map-clock.ts `keyframe`): no plate is drawn of half a month.

import { spend } from './cost';

/** The squares a step of a loop over the map takes, where its steps are cut by count (the deadline stops between them). */
export const SQUARES_A_STEP = 128;

/** The steps of a stage: each yield marks where the stage may stop and says the squares of work done since the last (the book counts them); what it returns is the publishing of what was made. */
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

export class Stage {
  private steps: Steps | null = null;
  private ready: (() => void) | null = null;

  /** Whether work is being made or waits to be published. */
  running(): boolean { return this.steps !== null || this.ready !== null; }

  /** Make `steps` and publish what they return, in place of the work under way (let go). */
  begin(steps: Steps): void { this.steps = steps; this.ready = null; }

  /** Let the work under way go. */
  stop(): void { this.steps = null; this.ready = null; }

  /** Make steps until `ms` of the page's thread are spent (one step at least): the squares made. Where the work is whole it is published, in a frame of its own. */
  run(ms: number): number {
    if (this.ready) { const publish = this.ready; this.ready = null; publish(); return 0; }
    const began = performance.now();
    let done = 0;
    while (this.steps && (done === 0 || performance.now() - began < ms)) {
      const r = this.steps.next();
      if (r.done) { this.ready = r.value; this.steps = null; } else done += r.value;
    }
    return done;
  }
}
