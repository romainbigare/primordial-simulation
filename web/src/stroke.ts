// The life of the strokes of god mode as one pure machine (events.ts runs what it asks). An event is what goes on in the
// world until it is quiet: the brush goes down, moves and is let go, and a stroke pressed while the event still goes on
// joins it. Once nothing of it moves the core settles it once, and one undo takes all of it back. `strokeStep` takes the
// state and an input and gives the next state and what is to be done; it holds no clock, no timer and no tool.

/** Where the brush is, in squares from the map's north-west corner. */
export type Point = [number, number];

/** Where the strokes stand: no event (`idle`); the brush is down (`stroking`); it was let go and the event still goes on
 * (`playing`); the core was asked to settle an event and has not answered (`settling`); the last is settled and can be
 * undone (`settled`). */
export type StrokePhase = 'idle' | 'stroking' | 'playing' | 'settling' | 'settled';

export type StrokeEvent =
  | { kind: 'down' | 'move' | 'up'; at: Point; ms: number }
  /** Nothing of the event moves any more. */
  | { kind: 'quiet' }
  /** The core settled the oldest event asked, and whether it can be undone. */
  | { kind: 'settledBy'; undo: boolean }
  | { kind: 'undo' }
  /** Stroke `id`, let go, did nothing: it is no part of its event. */
  | { kind: 'cancel'; id: number };

/** What is to be done, in order. */
export type StrokeTodo =
  | { do: 'begin'; id: number; event: number; at: Point; ms: number }
  | { do: 'follow'; id: number; at: Point; ms: number }
  /** The brush of `id` is let go: its tool's last paint. */
  | { do: 'finish'; id: number; ms: number }
  /** Cut `event` short, as an undo does: what moves of it stops. */
  | { do: 'stop'; event: number }
  /** Ask the core to settle `event`. */
  | { do: 'settle'; event: number }
  /** Take back `event`: what it did, by the undo book. */
  | { do: 'revert'; event: number }
  /** Forget stroke `id`: it did nothing. */
  | { do: 'drop'; id: number };

/** The state of the strokes: how many strokes and events began, the stroke whose brush is down (-1: none), the event that
 * goes on (-1: none) and its strokes, the events whose settling the core has not answered (oldest first: it answers in the
 * order asked), the event the core can undo (-1: none), and the event an undo takes back once the core settled it (-1:
 * none). */
export interface StrokeState {
  readonly strokes: number;
  readonly events: number;
  readonly held: number;
  readonly live: number;
  readonly joined: readonly number[];
  readonly asked: readonly number[];
  readonly undoable: number;
  readonly undoing: number;
}

/** The strokes before any. */
export const strokeStart = (): StrokeState => ({ strokes: 0, events: 0, held: -1, live: -1, joined: [], asked: [], undoable: -1, undoing: -1 });

/** The world played on: the event the core could undo can be undone no more. */
export const strokeForget = (s: StrokeState): StrokeState => ({ ...s, undoable: -1 });

/** The phase of `s`. */
export function phaseOf(s: StrokeState): StrokePhase {
  if (s.held >= 0) return 'stroking';
  if (s.live >= 0) return 'playing';
  if (s.asked.length) return 'settling';
  return s.undoable >= 0 ? 'settled' : 'idle';
}

/** Whether a brush is down, an event goes on or its settling is not answered: the world holds meanwhile. */
export const strokeBusy = (s: StrokeState): boolean => s.held >= 0 || s.live >= 0 || s.asked.length > 0;

/** The settling of the event that goes on, asked now. */
function askSettle(s: StrokeState, todo: StrokeTodo[]): StrokeState {
  todo.push({ do: 'settle', event: s.live });
  return { ...s, live: -1, joined: [], asked: [...s.asked, s.live] };
}

/** The next state of the strokes after input `e`, and what is to be done. */
export function strokeStep(s: StrokeState, e: StrokeEvent): { next: StrokeState; todo: StrokeTodo[] } {
  const todo: StrokeTodo[] = [];
  let next = s;
  switch (e.kind) {
    case 'down': {
      // (A press while the brush is down is the same stroke: the brush is let go first.)
      if (s.held >= 0) break;
      const id = s.strokes + 1, event = s.live >= 0 ? s.live : s.events + 1;
      next = { ...s, strokes: id, events: s.live >= 0 ? s.events : event, held: id, live: event, joined: [...s.joined, id] };
      todo.push({ do: 'begin', id, event, at: e.at, ms: e.ms });
      break;
    }
    case 'move':
      if (s.held >= 0) todo.push({ do: 'follow', id: s.held, at: e.at, ms: e.ms });
      break;
    case 'up':
      if (s.held < 0) break;
      todo.push({ do: 'finish', id: s.held, ms: e.ms });
      next = { ...s, held: -1 };
      break;
    case 'quiet':
      if (s.held < 0 && s.live >= 0) next = askSettle(s, todo);
      break;
    case 'settledBy': {
      const event = s.asked[0];
      if (event === undefined) break;
      next = { ...s, asked: s.asked.slice(1), undoable: e.undo ? event : s.undoable };
      if (s.undoing !== event) break;
      // (An event that changed nothing has nothing to take back.)
      if (e.undo) { todo.push({ do: 'revert', event }); next = { ...next, undoable: -1 }; }
      next = { ...next, undoing: -1 };
      break;
    }
    case 'undo': {
      if (s.held >= 0 || s.undoing >= 0) break;
      if (s.live >= 0) {
        todo.push({ do: 'stop', event: s.live });
        next = { ...askSettle(s, todo), undoing: s.live };
      } else if (s.asked.length) next = { ...s, undoing: s.asked[s.asked.length - 1] };
      else if (s.undoable >= 0) { todo.push({ do: 'revert', event: s.undoable }); next = { ...s, undoable: -1 }; }
      break;
    }
    case 'cancel': {
      if (!s.joined.includes(e.id) || s.held === e.id) break;
      const joined = s.joined.filter(id => id !== e.id);
      todo.push({ do: 'drop', id: e.id });
      next = { ...s, joined, live: joined.length ? s.live : -1 };
      break;
    }
  }
  return { next, todo };
}
