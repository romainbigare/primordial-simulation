// The page's one frame loop. A task is run at the next animation frame (`next`) or once a wait has passed (`after`),
// by priority and within the frame's budget; one `requestAnimationFrame` and one fallback timer serve every task.
// Handles are numbers above 0 (0: none), so a task a caller holds is cancelled with `cancel`, whatever has run.

/** The order tasks run in at a frame: the first are the drawing and what the player moves, then the timers' work. */
export const Priority = { draw: 0, timer: 1 } as const;
export type Priority = (typeof Priority)[keyof typeof Priority];

/** The ms of a frame the tasks run in before the rest of its due timers wait for the next frame (a task of the
 * drawing's priority always runs: it is what the frame is for). */
const TASKS_BUDGET_MS = 8;
/** The frames a due timer waits at most because the budget is spent: past them it runs whatever the budget. */
const WAIT_FRAMES_MOST = 3;

interface Task { handle: number; run: (now: number) => void; due: number; priority: Priority; waited: number; frame: boolean }

class Schedule {
  private tasks: Task[] = [];
  private issued = 0;
  private frame = 0;
  private timer = 0;
  private timerFor = Infinity;

  /** Run `run` at the next animation frame (given the frame's time); returns its handle. */
  next(run: (now: number) => void, priority: Priority = Priority.draw): number {
    return this.add({ handle: ++this.issued, run, due: 0, priority, waited: 0, frame: true });
  }

  /** Run `run` at the first frame `ms` after now or later; where the page is hidden (no frame comes) a timer runs it. */
  after(ms: number, run: (now: number) => void, priority: Priority = Priority.timer): number {
    return this.add({ handle: ++this.issued, run, due: performance.now() + ms, priority, waited: 0, frame: false });
  }

  /** Take back the task of `handle` if it has not run (a handle of 0 or of a task that ran is no one's). */
  cancel(handle: number): void {
    const i = this.tasks.findIndex(t => t.handle === handle);
    if (i >= 0) this.tasks.splice(i, 1);
  }

  private add(task: Task): number {
    this.tasks.push(task);
    this.arm();
    return task.handle;
  }

  /** Ask for the frame where a task waits for one, and for a timer at the earliest wait of the others. */
  private arm(): void {
    if (!this.frame && this.tasks.some(t => t.frame)) this.frame = requestAnimationFrame(now => this.run(now, true));
    const soonest = Math.min(...this.tasks.filter(t => !t.frame).map(t => t.due));
    if (soonest === Infinity || (this.timer && soonest >= this.timerFor)) return;
    clearTimeout(this.timer);
    this.timerFor = soonest;
    this.timer = window.setTimeout(() => this.timeUp(), Math.max(0, soonest - performance.now()));
  }

  /** The timer's time is up: a page in view runs what is due at its next frame; a hidden page gets none, so it runs now. */
  private timeUp(): void {
    this.timer = 0; this.timerFor = Infinity;
    if (document.hidden) this.run(performance.now(), false);
    else if (!this.frame) this.frame = requestAnimationFrame(now => this.run(now, true));
  }

  /** Run what is due (at a frame, the tasks asked for it too), by priority and in the order asked, until the budget is
   * spent; the tasks asked while it runs wait for the next frame. */
  private run(now: number, framed: boolean): void {
    if (framed) this.frame = 0;
    const clock = performance.now(), start = clock;
    const due = this.tasks.filter(t => (framed && t.frame) || (!t.frame && t.due <= clock)).sort((a, b) => a.priority - b.priority || a.handle - b.handle);
    for (const t of due) {
      if (!this.tasks.includes(t)) continue;
      if (t.priority !== Priority.draw && performance.now() - start > TASKS_BUDGET_MS && ++t.waited <= WAIT_FRAMES_MOST) continue;
      this.tasks.splice(this.tasks.indexOf(t), 1);
      t.run(now);
    }
    this.arm();
  }
}

/** The page's schedule. */
export const schedule = new Schedule();
