// The life of a stroke of a god tool as one pure machine (god.ts runs what it asks): the brush goes down, moves, is let
// go, waits for what its tool leaves in the air or on the way (a rest of the brush, bodies falling, a flood's course), is
// settled by the core, and may be undone. `strokeStep` takes the state and an event and gives the next state and what god
// mode is to do; it holds no clock, no timer and no tool.

/** Where the brush is, in squares from the map's north-west corner. */
export type Point = [number, number];

/** The phase of the strokes as a whole: no stroke (`idle`); the brush is down (`stroking`); the last was let go and waits
 * for its tool's effects (`inAir`); the core was asked to settle one and has not answered (`settling`); the last is
 * settled and can be undone (`settled`). */
export type StrokePhase = 'idle' | 'stroking' | 'inAir' | 'settling' | 'settled';

/** What a let-go stroke waits for before it is settled: its brush to rest (`landed` of a tool that rests, and of one whose
 * bodies are in the air) and the flood's course to be laid (`course`). */
export type Wait = 'landed' | 'course';

export type StrokeEvent =
  | { kind: 'down' | 'move' | 'up'; at: Point; ms: number }
  /** What stroke `id` waited for is over (`landed`, `courseLaid`), or the core answered its settling (`settledBy`, with
   * whether it can be undone). */
  | { kind: 'landed' | 'courseLaid'; id: number }
  | { kind: 'settledBy'; id: number; undo: boolean }
  | { kind: 'undo' }
  /** The stroke let go did nothing: it is dropped, nothing settles. */
  | { kind: 'cancel' };

/** What god mode is to do, in order. */
export type StrokeTodo =
  /** Begin stroke `id` at `at`; `resume`: it goes on the stroke let go that was waiting (its paints still awaited). */
  | { do: 'begin'; id: number; at: Point; ms: number; resume: boolean }
  | { do: 'follow'; id: number; at: Point }
  /** The brush of `id` is let go: its tool's last paint. */
  | { do: 'finish'; id: number; at: Point; ms: number }
  /** Ask the core to settle `id` (its flood's course is laid first, what its tool holds in the air lands). */
  | { do: 'settle'; id: number }
  /** Take back `id`: what it did, by the undo book. */
  | { do: 'revert'; id: number }
  /** Forget `id`: it did nothing. */
  | { do: 'drop'; id: number };

/** The state of the strokes: the tool in hand (whether its stroke goes on after a lift of the brush, `rests`, and what its
 * strokes wait for, `waits`), the strokes begun, the stroke whose brush is down (-1: none), the stroke let go and what it
 * still waits for, the strokes whose settling the core has not answered (oldest first: it answers in the order asked), the
 * stroke the core can undo (-1: none), and whether an undo waits for the answers. */
export interface StrokeState {
  readonly rests: boolean;
  readonly waits: readonly Wait[];
  readonly strokes: number;
  readonly held: number;
  readonly waiting: { readonly id: number; readonly left: readonly Wait[] } | null;
  readonly asked: readonly number[];
  readonly undoable: number;
  readonly undoing: boolean;
}

/** The strokes before any: the tool in hand rests, and waits for, as given. */
export const strokeStart = (rests = false, waits: readonly Wait[] = []): StrokeState =>
  ({ rests, waits, strokes: 0, held: -1, waiting: null, asked: [], undoable: -1, undoing: false });

/** The tool in hand changed: what its strokes do. */
export const strokeTool = (s: StrokeState, rests: boolean, waits: readonly Wait[]): StrokeState => ({ ...s, rests, waits });

/** The world played on: the stroke the core could undo can be undone no more. */
export const strokeForget = (s: StrokeState): StrokeState => ({ ...s, undoable: -1 });

/** The phase of `s`. */
export function phaseOf(s: StrokeState): StrokePhase {
  if (s.held >= 0) return 'stroking';
  if (s.waiting) return 'inAir';
  if (s.asked.length) return 'settling';
  return s.undoable >= 0 ? 'settled' : 'idle';
}

/** Whether a stroke is under way, let go and waiting, or its settling is not answered: the world holds meanwhile. */
export const strokeBusy = (s: StrokeState): boolean => s.held >= 0 || s.waiting !== null || s.asked.length > 0;

/** The settling of the stroke let go, asked now. */
function askSettle(s: StrokeState, id: number, todo: StrokeTodo[]): StrokeState {
  todo.push({ do: 'settle', id });
  return { ...s, waiting: null, asked: [...s.asked, id] };
}

/** An undo that waited for the answers is done once none is out: the stroke the core can undo is taken back. */
function undoneAfter(s: StrokeState, todo: StrokeTodo[]): StrokeState {
  if (!s.undoing || s.asked.length > 0 || s.waiting) return s;
  if (s.undoable >= 0) todo.push({ do: 'revert', id: s.undoable });
  return { ...s, undoing: false, undoable: -1 };
}

/** The next state of the strokes after event `e`, and what god mode is to do. */
export function strokeStep(s: StrokeState, e: StrokeEvent): { next: StrokeState; todo: StrokeTodo[] } {
  const todo: StrokeTodo[] = [];
  let next = s;
  switch (e.kind) {
    case 'down': {
      // (A press while the brush is down is the same stroke: the brush is let go first.)
      if (s.held >= 0) break;
      const w = s.waiting;
      // (A tool that rests goes on with the stroke let go, so the world settles once, not at each lift of the brush.)
      const resume = w !== null && s.rests;
      if (w && !resume) next = askSettle(s, w.id, todo);
      const id = resume ? w!.id : s.strokes + 1;
      next = { ...next, strokes: resume ? s.strokes : id, held: id, waiting: null };
      todo.push({ do: 'begin', id, at: e.at, ms: e.ms, resume });
      break;
    }
    case 'move':
      if (s.held >= 0) todo.push({ do: 'follow', id: s.held, at: e.at });
      break;
    case 'up':
      if (s.held < 0) break;
      todo.push({ do: 'finish', id: s.held, at: e.at, ms: e.ms });
      next = { ...s, held: -1, waiting: { id: s.held, left: s.waits } };
      break;
    case 'landed':
    case 'courseLaid': {
      const w = s.waiting;
      if (!w || w.id !== e.id) break;
      const left = w.left.filter(x => x !== (e.kind === 'landed' ? 'landed' : 'course'));
      next = left.length === 0 ? askSettle(s, w.id, todo) : { ...s, waiting: { id: w.id, left } };
      break;
    }
    case 'settledBy':
      if (s.asked[0] !== e.id) break;
      next = undoneAfter({ ...s, asked: s.asked.slice(1), undoable: e.undo ? e.id : s.undoable }, todo);
      break;
    case 'undo': {
      if (s.held >= 0) break;
      next = s.waiting ? askSettle(s, s.waiting.id, todo) : s;
      next = undoneAfter({ ...next, undoing: true }, todo);
      break;
    }
    case 'cancel':
      if (s.waiting) { todo.push({ do: 'drop', id: s.waiting.id }); next = { ...s, waiting: null }; }
      else if (s.held >= 0) { todo.push({ do: 'drop', id: s.held }); next = { ...s, held: -1 }; }
      break;
  }
  return { next, todo };
}
