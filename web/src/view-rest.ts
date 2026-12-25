// "The view has not moved for N ms": the one rest rule of the live layers (signs, lines, herds, animals).

/** Whether the camera moves on its own, staying with what it was sent to (map-camera.ts `lookAt`), and no hand or flight moves it. Such a move
 * is slow and lasts until the player acts, so it breaks no rest: nothing that waits for the view to rest waits for it. Told apart here alone. */
let own = false;
export const ownMotion = (): boolean => own;
export function setOwnMotion(is: boolean): void { own = is; }

/** The view's rest: told when it moves, asked whether it has rested `forMs`. */
export interface ViewRest { moved(nowMs: number): void; rests(nowMs: number, forMs: number): boolean; }

/** A rest that has not seen the view move yet (so it rests). */
export function viewRest(): ViewRest {
  let movedMs = -Infinity;
  return {
    moved(nowMs) { if (!own) movedMs = nowMs; },
    rests(nowMs, forMs) { return nowMs - movedMs >= forMs; },
  };
}
