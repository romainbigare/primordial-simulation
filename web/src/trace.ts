// Moments the page's own parts tell the debug log of (debug.ts), as they happen: a set of the ground's detail loaded
// (detail.ts), a program of the GPU made (gpu-webgl2.ts). The recovery journal also hears program starts and finishes.

/** What hears the moments: the debug log, else none. */
let hearer: ((kind: string, data: Record<string, unknown>) => void) | null = null;

/** The debug log hears the moments from now on (`h`), or no one does (null). */
export function traceTo(h: typeof hearer): void { hearer = h; }

/** Tell the debug log of a moment of kind `kind`. */
export function trace(kind: string, data: Record<string, unknown>): void { hearer?.(kind, data); }
