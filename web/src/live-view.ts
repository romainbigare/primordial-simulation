// The view block of the live layer (shaders/lib/live_view.wgsl): where the screen lies on the map, written once a frame by the live pass and bound to
// every live program. A place on the GPU is a map square and the metres into it, so it keeps its digits at any zoom.

/** What the block says of a frame: the map's corner and a square's side (css px), the target's pixels a css px, the squares' metres, the real time (s, wrapped)
 * and where the slow picture lies on the target (px: x, y, width, height). */
export interface ViewIn { ox: number; oy: number; s: number; d: number; cellM: number; realS: number; pic: number[] }

/** The floats of the block (live_view.wgsl `LiveView`): corner (square x, y, metres x, y), scale (target px a metre, a css px, metres a square, real time), picture. */
const VIEW_FLOATS = 12;

export class ViewBlock {
  readonly buffer = new ArrayBuffer(4 * VIEW_FLOATS);
  private readonly u = new Float32Array(this.buffer);

  /** Write the block for `v`. The square at the target's corner is the one that holds the map point there (west and north of it where the map's corner lies off the screen). */
  write(v: ViewIn): ArrayBuffer {
    const u = this.u, x = -v.ox / v.s, y = -v.oy / v.s, sx = Math.floor(x), sy = Math.floor(y);
    u[0] = sx; u[1] = sy; u[2] = (x - sx) * v.cellM; u[3] = (y - sy) * v.cellM;
    u[4] = (v.s * v.d) / v.cellM; u[5] = v.d; u[6] = v.cellM; u[7] = v.realS;
    u[8] = v.pic[0]; u[9] = v.pic[1]; u[10] = v.pic[2]; u[11] = v.pic[3];
    return this.buffer;
  }
}

/** The map square that holds the map point `m` (metres from its corner) along one axis, and the metres into it, for a square of `cellM` m: written to `out[at]` and `out[at + 2]`. */
export function squareOf(m: number, cellM: number, out: Float32Array, at: number): void {
  const sq = Math.floor(m / cellM);
  out[at] = sq; out[at + 2] = m - sq * cellM;
}
