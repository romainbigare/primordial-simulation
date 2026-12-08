// Fast play as a time-lapse (roadmap 5.9). Above `TIMELAPSE_FROM` months a second a census changes most of the drawn bodies, so the
// bodies say nothing: they fade out over `LAPSE_FADE_S`, and the view shows where each kind lives and where it moves instead
// (lapse-view.ts); when play slows under it, or pauses, the bodies fade back in at their places of the real clock. The fade is a
// pure function of the speed history (the times the page turned the time-lapse on or off) and the real time, so a picture taken at
// a moment is the same every time.

/** The speed of play, months a second, from which the bodies are not drawn and the time-lapse shows (measured: the share of the
 * drawn bodies a census changes passes one half, docs/numbers.md). */
export const TIMELAPSE_FROM = 1.5;
/** How long the bodies take to fade out, and to fade back in, s. */
export const LAPSE_FADE_S = 1;

/** The time-lapse as the page turned it on (`on`) or off at real time `t`, s. */
interface Turn { t: number; on: boolean }
/** Where the fade stood at real time `t`: its share (0 the bodies, 1 the time-lapse) and where it was heading. */
interface Stand { t: number; share: number; on: boolean }

/** The share of the time-lapse at real time `t` given where it `start`ed and its `turns` after that (in order): it moves towards 1
 * while on and towards 0 while off, at `1 / LAPSE_FADE_S` a second, so it never jumps. */
export function lapseAt(start: Stand, turns: Turn[], t: number): number {
  let share = start.share, on = start.on, at = start.t;
  for (const turn of turns) {
    if (turn.t > t) break;
    share = moved(share, on, turn.t - at);
    on = turn.on; at = turn.t;
  }
  return moved(share, on, t - at);
}

/** `share` after `s` seconds of heading to 1 (`on`) or 0. */
const moved = (share: number, on: boolean, s: number): number => Math.min(1, Math.max(0, share + (on ? s : -s) / LAPSE_FADE_S));

/** The ease of a fade: the share of its way a fade has gone at its linear share `x` (no corner at either end). */
export const eased = (x: number): number => x * x * (3 - 2 * x);

/** Whether play at `speed` months a second, running or not, is a time-lapse. */
export const isFast = (speed: number, playing: boolean): boolean => playing && speed >= TIMELAPSE_FROM;

export class Lapse {
  private start: Stand = { t: -Infinity, share: 0, on: false };
  private turns: Turn[] = [];
  /** Whether play is fast now: the bodies are not asked to start anything new (a chase) while it is, and the time-lapse waits only for
   * the scenes under way (`watch`). */
  wants = false;

  /** The page's play at real time `t`: its speed (months a second), whether it plays, and whether a scene of the bodies is still
   * under way (a chase plays to its end before the bodies fade out). */
  watch(speed: number, playing: boolean, busy: boolean, t: number): void {
    this.wants = isFast(speed, playing);
    const on = this.turns.length ? this.turns[this.turns.length - 1].on : this.start.on;
    const want = this.wants && (on || !busy);
    if (want !== on) this.turns.push({ t, on: want });
    this.settle(t);
  }

  /** The time-lapse's share at real time `t`, 0 to 1, eased: 0 the bodies are whole, 1 they are gone. */
  share(t: number): number { return eased(lapseAt(this.start, this.turns, t)); }

  /** Whether a fade is under way at `t` (the live layer is drawn at a steady rate while it is). */
  fading(t: number): boolean { const x = lapseAt(this.start, this.turns, t); return x > 0 && x < 1; }

  /** Forget the turns whose fades are over at `t`: the share stands at its end. */
  private settle(t: number): void {
    while (this.turns.length > 0 && t - this.turns[0].t > LAPSE_FADE_S) {
      const turn = this.turns[0];
      this.start = { t: turn.t, share: lapseAt(this.start, [turn], turn.t), on: turn.on };
      this.turns.shift();
    }
  }
}

/** The page's time-lapse. */
export const lapse = new Lapse();
