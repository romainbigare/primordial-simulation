// The animal view (handover 10.4): which of three looks the animals have over the map, from the gear, the zoom and the real time.
//  - bodies: animals that walk, graze, drink and rest (creatures.ts, bodies.ts), at real time (gear 0);
//  - treks: the lots of members that walk to another cell, each a small icon with the line of its way behind it (treks.ts), at a faster gear;
//  - paths: the paths inside the squares the herds went over (lines.ts), at the close zoom of a faster gear, where the treks show with them.
// The herds' signs stand at every zoom of a faster gear. The three shares are a pure function of the gear's history, of
// the zoom as it rested and of the real time, so a picture taken at a moment is the same every time, and none jumps: a share
// moves towards what the gear and the zoom ask at a fixed rate, eased, and their sum is never more than 1.
import { viewRest } from './view-rest';

/** How long a look takes to come in or go out, s. */
export const VIEW_FADE_S = 1;
/** The squares in view above which no path inside the squares shows (a share 1 under two thirds of it). */
export const PATH_SQUARES_MOST = 16;
/** The share of its most of the squares in view under which a line is whole. */
const WHOLE_UNDER = 2 / 3;
/** How long the zoom must stand still before the looks follow it, s. */
export const ZOOM_REST_S = 0.6;
/** The squares in view change by more than this share of themselves: the zoom is moving. */
const ZOOM_MOVES = 1e-6;
/** What a second takes in ms (the zoom's rest is told in the page's real time, s). */
const MS_A_S = 1000;

/** The three shares, 0 to 1, whose sum is at most 1. */
export interface Looks { bodies: number; treks: number; paths: number }
/** What the looks move towards, before the ease (the same three, each 0 to 1). */
type Aim = [number, number, number];
/** The aim as the page set it at real time `t`, s. */
interface Turn { t: number; aim: Aim }
/** Where the looks stood at real time `t` (before the ease) and what they headed for. */
interface Stand { t: number; at: Aim; aim: Aim }

/** The ease of a fade: the share of its way a fade has gone at its linear share `x` (no corner at either end). */
export const eased = (x: number): number => x * x * (3 - 2 * x);

/** The share of a line's look at `squares` in view: 0 above `most`, 1 under two thirds of it, and between a straight line (the ease comes after). */
const lineShare = (squares: number, most: number): number => Math.min(Math.max((most - squares) / (most * (1 - WHOLE_UNDER)), 0), 1);

/** What the looks move towards at `squares` in view while play is `fast` (above real time) or not: the bodies at real time; at a faster gear the
 * paths where few squares are in view and the treks for the rest of the share (the lines' layer shows the treks by both: lines.ts). */
export function aimOf(squares: number, fast: boolean): Aim {
  if (!fast) return [1, 0, 0];
  const paths = lineShare(squares, PATH_SQUARES_MOST);
  return [0, 1 - paths, paths];
}

/** The looks after `s` seconds of moving from `from` towards `aim`, each at `1 / VIEW_FADE_S` a second. */
const moved = (from: Aim, aim: Aim, s: number): Aim => from.map((v, i) => v + Math.min(Math.max(aim[i] - v, -s / VIEW_FADE_S), s / VIEW_FADE_S)) as Aim;

/** Where the looks stand at real time `t` (before the ease), given where they `start`ed and the `turns` of the aim after that, in order. */
export function looksAt(start: Stand, turns: Turn[], t: number): Aim {
  let at = start.at, aim = start.aim, since = start.t;
  for (const turn of turns) {
    if (turn.t > t) break;
    at = moved(at, aim, turn.t - since);
    aim = turn.aim; since = turn.t;
  }
  return moved(at, aim, t - since);
}

/** The looks as shares: each eased, and held so that their sum is at most 1 (a look going out and a look coming in may add to more). */
export function looksOf(at: Aim): Looks {
  const [bodies, treks, paths] = at.map(eased);
  const sum = Math.max(bodies + treks + paths, 1);
  return { bodies: bodies / sum, treks: treks / sum, paths: paths / sum };
}

export class AnimalView {
  private start: Stand = { t: -Infinity, at: [1, 0, 0], aim: [1, 0, 0] };
  private turns: Turn[] = [];
  /** Whether play is fast now. */
  fast = false;
  /** The squares in view as they rested last (what the aim follows), and the last seen. */
  private rested = 0;
  private seen = 0;
  private zoomRest = viewRest();

  /** The page's play at real time `t` (s): whether it is `fast` (running above real time) and the `squares` in view. True where the aim changed
   * (the live layer is drawn at a steady rate while the looks move). The zoom is followed once it has rested (`ZOOM_REST_S`). */
  watch(fast: boolean, squares: number, t: number): boolean {
    this.fast = fast;
    if (squares > 0) {
      if (this.rested === 0) this.rested = squares;
      if (Math.abs(squares - this.seen) > ZOOM_MOVES * this.seen) this.zoomRest.moved(t * MS_A_S);
      this.seen = squares;
      if (this.zoomRest.rests(t * MS_A_S, ZOOM_REST_S * MS_A_S)) this.rested = squares;
    }
    const now = this.turns.length ? this.turns[this.turns.length - 1].aim : this.start.aim;
    const aim = aimOf(this.rested, fast), changed = aim.some((v, i) => Math.abs(v - now[i]) > 1e-9);
    if (changed) this.turns.push({ t, aim });
    this.settle(t);
    return changed;
  }

  /** The looks at real time `t`. */
  at(t: number): Looks { return looksOf(looksAt(this.start, this.turns, t)); }

  /** Whether a look is moving at `t` (the live layer is drawn at a steady rate while it is). */
  moving(t: number): boolean {
    const at = looksAt(this.start, this.turns, t), aim = this.turns.length ? this.turns[this.turns.length - 1].aim : this.start.aim;
    return at.some((v, i) => Math.abs(v - aim[i]) > 1e-9);
  }

  /** Forget the turns whose moves are over at `t`: the looks stand at their end. */
  private settle(t: number): void {
    while (this.turns.length > 0 && t - this.turns[0].t > VIEW_FADE_S) {
      const turn = this.turns[0];
      this.start = { t: turn.t, at: looksAt(this.start, [], turn.t), aim: turn.aim };
      this.turns.shift();
    }
  }
}
