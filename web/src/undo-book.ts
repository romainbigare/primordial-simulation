// What a stroke of a god tool left, kept so it can be taken back: each part of the page that keeps something for a stroke
// (the world's last edit, the bodies it killed, the flood's last frame, its effects) says under the stroke's number how
// to take it back; `undo` takes all back, the last kept first. A new thing to undo is one more `keep`, not an edit of
// god mode.

export interface UndoBook {
  /** Remember how to take back what was kept for stroke `stroke`. */
  keep(stroke: number, revert: () => void): void;
  /** Take back all kept for `stroke`, the last kept first, and forget them. */
  undo(stroke: number): void;
  /** Forget what was kept for `stroke`, taking nothing back (it can be undone no more). */
  drop(stroke: number): void;
}

export function undoBook(): UndoBook {
  const kept = new Map<number, (() => void)[]>();
  return {
    keep(stroke, revert) { const list = kept.get(stroke); if (list) list.push(revert); else kept.set(stroke, [revert]); },
    undo(stroke) {
      const list = kept.get(stroke) ?? [];
      kept.delete(stroke);
      for (let i = list.length - 1; i >= 0; i--) list[i]();
    },
    drop(stroke) { kept.delete(stroke); },
  };
}
