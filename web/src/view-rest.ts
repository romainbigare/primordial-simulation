// "The view has not moved for N ms": the one rest rule of the live layers (signs, lines, herds, animals).

/** The view's rest: told when it moves, asked whether it has rested `forMs`. */
export interface ViewRest { moved(nowMs: number): void; rests(nowMs: number, forMs: number): boolean; }

/** A rest that has not seen the view move yet (so it rests). */
export function viewRest(): ViewRest {
  let movedMs = -Infinity;
  return {
    moved(nowMs) { movedMs = nowMs; },
    rests(nowMs, forMs) { return nowMs - movedMs >= forMs; },
  };
}
