// The page's keys: undo, play and pause, a step back or forward (ten with shift), escape, and fit.

/** What the keys do. */
export interface KeyActions {
  /** Whether the loading screen is up (the page under it is not yet to be used). */
  booting(): boolean;
  undo(): void;
  togglePlay(): void;
  /** Step `n` frames (negative: back). */
  step(n: number): void;
  escape(): void;
  fit(): void;
}

/** Listen to the keyboard. */
export function listenKeys(a: KeyActions): void {
  addEventListener('keydown', e => {
    if (a.booting()) return;
    const tag = (e.target as HTMLElement).tagName;
    if ((e.target as HTMLInputElement).type === 'search' || tag === 'TEXTAREA') return; // typing in a search (charts, layers) or a note
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && tag !== 'INPUT') { e.preventDefault(); a.undo(); }
    else if (e.key === ' ' && tag !== 'BUTTON' && tag !== 'INPUT') { e.preventDefault(); a.togglePlay(); }
    else if (e.key === 'ArrowLeft' && tag !== 'INPUT') a.step(e.shiftKey ? -10 : -1);
    else if (e.key === 'ArrowRight' && tag !== 'INPUT') a.step(e.shiftKey ? 10 : 1);
    else if (e.key === 'Escape') a.escape();
    else if (e.key === 'f') a.fit();
  });
}
