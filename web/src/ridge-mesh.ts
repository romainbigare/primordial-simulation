// The map's orthographic surface. A vertex sees the same ground as the walk and
// the animals. Positions inside a face are linear, including for pointer rays.
import type { Camera } from './gesture';
import { unit } from './seed';
import { clamp, smooth } from './earth';

/** Widths of the island, outlet and palm bend studies, metres. */
const ISLAND_M = 67000, OUTLET_M = 182, PALM_BEND_M = 9.6;
/** Source height includes the far and near margins revealed by tilt and relief. */
export const FIELD_HEIGHT = 1.75;
/** Target spacing in CSS pixels and the longest side in intervals on a large display. */
const STEP_PX = 5, MOST_STEPS = 256;
/** At island scale the folded snow line needs a finer silhouette. */
const SUMMIT_STEP_PX = 2.75, SUMMIT_STEPS = 384;
/** Height of the island camera's sight plane above the sea in the study, m. */
const ISLAND_AIM_M = 800;
/** The lens allows this share of the view height for raised and lowered features. */
const RISE_SHARE = 0.12;
/** The study's broad and fine takes on height. */
const SHOULDER = 0.50, CREST = 0.22;
/** Bank shaping in metres at a walking scale. */
const BANK_M = 1.65, LIP_M = 0.23;
/** Resolve rays exactly on a crest despite roundoff in the barycentric weights, CSS px. */
const EDGE_ROUNDOFF = 1e-9;

// World-fixed folds of the reference mountain mesh. Rotate each band away
// from the tile axes. The broad field bends the spurs off a regular contour.
function ridgeBand(east: number, south: number, span: number, stream: number): number {
  const x = (0.8 * east - 0.6 * south) / span, y = (0.6 * east + 0.8 * south) / span;
  const i = Math.floor(x), j = Math.floor(y), u = smooth(0, 1, x - i), v = smooth(0, 1, y - j);
  const north = unit(i, j, stream) * (1 - u) + unit(i + 1, j, stream) * u;
  const lower = unit(i, j + 1, stream) * (1 - u) + unit(i + 1, j + 1, stream) * u;
  return 2 * (north * (1 - v) + lower * v) - 1;
}

/** Height in metres of a ridge and its secondaries, dying away before the foothills. */
function summitRise(x: number, y: number, metres: number): number {
  const rock = ridgeBand(x, y, 3050, 811);
  const fold = ridgeBand(x + 720 * rock, y, 1420, 812);
  const spur = ridgeBand(y, x - 480 * fold, 870, 813);
  const ridge = 1 - clamp(Math.abs(0.68 * rock + fold + 0.21 * spur));
  return smooth(85, 2680, metres) * (890 * (ridge ** 1.3 - 0.54) + 350 * (0.35 - Math.abs(spur)) + 160 * rock);
}

export function lens(widthM: number) {
  const far = smooth(0, 1, Math.log(widthM / OUTLET_M) / Math.log(ISLAND_M / OUTLET_M));
  const close = smooth(0, 1, Math.log(OUTLET_M / widthM) / Math.log(OUTLET_M / PALM_BEND_M));
  const angle = (53 + 9 * far - 7 * close) * Math.PI / 180;
  const sun = (43 - 14 * far + 8 * close) * Math.PI / 180;
  // Twice life size across the whole island. The small creek cuts into a shallower bed.
  const scale = (1.24 - 0.02 * far + 0.08 * close) * (1 + 1.05 * far - 0.45 * close);
  return { sin: Math.sin(angle), cos: Math.cos(angle), sun, scale, far, close };
}

export interface Terrain {
  cell: number; sea: number;
  /** Surface and distance inland from running water, in metres. */
  at(x: number, y: number): { height: number; water: boolean; inland: number };
}

// Separable running means. Repeat on each axis to give a soft shoulder
// without a quadratic kernel per vertex. At the edge extend the last sample.
function ridgeBlur(a: Float32Array, b: Float32Array, cols: number, radius: number): void {
  const rows = a.length / cols;
  function lines(src: Float32Array, dst: Float32Array, length: number, across: number, step: number, line: number) {
    for (let j = 0; j < across; j++) {
      const start = j * line;
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += src[start + clamp(k, 0, length - 1) * step];
      for (let i = 0; i < length; i++) {
        dst[start + step * i] = sum / (2 * radius + 1);
        sum += src[start + step * Math.min(length - 1, i + radius + 1)] - src[start + step * Math.max(0, i - radius)];
      }
    }
  }
  lines(a, b, cols, rows, 1, cols);
  lines(b, a, rows, cols, cols, 1);
}

/** Two triangles per quad with a north-east to south-west diagonal, as in the GPU strip. */
function face(a: number, b: number, c: number, d: number, u: number, v: number): number {
  return u + v <= 1 ? a + u * (b - a) + v * (c - a) : d + (1 - u) * (c - d) + (1 - v) * (b - d);
}

export class RidgeMesh {
  readonly lens: ReturnType<typeof lens>;
  readonly cols: number;
  readonly rows: number;
  /** Per vertex, height above the sight plane in CSS px, east and south grades, shelter. */
  readonly nodes: Float32Array;
  readonly field: number;
  private readonly screenY: Float32Array;

  constructor(readonly cam: Camera, readonly w: number, readonly h: number, land: Terrain) {
    this.field = h * FIELD_HEIGHT;
    const { s, ox, oy } = cam, mpp = land.cell / s;
    const eye = this.lens = lens(w * mpp);
    const limit = MOST_STEPS + eye.far * (SUMMIT_STEPS - MOST_STEPS);
    const step = Math.max(STEP_PX + eye.far * (SUMMIT_STEP_PX - STEP_PX), w / limit, this.field / limit);
    const cols = this.cols = 1 + 2 * Math.ceil(w / (2 * step)), rows = this.rows = 1 + 2 * Math.ceil(this.field / (2 * step));
    const dx = w / (cols - 1), dy = this.field / (rows - 1), n = cols * rows;
    const z = new Float32Array(n), dry = new Float32Array(n);
    this.nodes = new Float32Array(4 * n);
    this.screenY = new Float32Array(n);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      const x = (i * dx - ox) * mpp, y = (j * dy - (this.field - h) / 2 - oy) * mpp;
      const p = land.at(x, y);
      const margin = smooth(0, 1, p.inland / BANK_M);
      dry[k] = p.water ? 0 : margin * smooth(0, 1, (p.height - land.sea) / (BANK_M + eye.far * 450));
      z[k] = (p.height - land.sea) * eye.scale - (1 - margin) * LIP_M * eye.close;
      if (eye.far && dry[k]) z[k] += dry[k] * eye.far * summitRise(x, y, z[k]);
    }
    this.raise(z, dry, dx * mpp, dy * mpp);
    this.project(z, mpp);
  }

  private raise(z: Float32Array, dry: Float32Array, dx: number, dy: number): void {
    const cols = this.cols, small = z.slice(), wide = z.slice(), tmp = new Float32Array(z.length);
    // The narrow and wide filters span roughly 1 and 3 percent of the view.
    const r = Math.max(1, Math.round(cols / 100));
    for (let i = 0; i < 2; i++) {
      ridgeBlur(small, tmp, cols, r);
      ridgeBlur(wide, tmp, cols, 3 * r);
    }
    for (let k = 0; k < z.length; k++) {
      const delta = (small[k] - wide[k]) * SHOULDER + (z[k] - small[k]) * CREST;
      // Preserve the wet boundary even on a low saddle.
      z[k] += dry[k] * Math.max(-z[k], delta / this.lens.scale);
      this.nodes[4 * k + 3] = dry[k] * smooth(0, 1, (wide[k] - z[k]) / (r * dx));
    }
    for (let k = 0; k < z.length; k++) {
      const x = k % cols;
      this.nodes[4 * k + 1] = x && x < cols - 1 ? (z[k + 1] - z[k - 1]) / (2 * dx) : 0;
      this.nodes[4 * k + 2] = k >= cols && k < z.length - cols ? (z[k + cols] - z[k - cols]) / (2 * dy) : 0;
    }
  }

  private project(z: Float32Array, mpp: number): void {
    const { cam, w, h, field, cols, rows, lens: eye } = this;
    const limit = h * RISE_SHARE / eye.cos;
    const pivot = cam.pivot;
    const fx = pivot ? cam.ox + pivot[0] * cam.s : w / 2;
    const fy = pivot ? cam.oy + pivot[1] * cam.s : h / 2;
    // A view of the whole island frames the coast. Explicit pointer and
    // flight anchors always take precedence over that composition.
    const frame = pivot ? 0 : smooth(0.72, 1, eye.far);
    const centre = this.interpolate(z, fx, fy) * (1 - frame) + ISLAND_AIM_M * frame;
    for (let k = 0; k < z.length; k++) {
      const rise = limit * Math.tanh((z[k] - centre) / (mpp * limit));
      this.nodes[4 * k] = rise;
      this.screenY[k] = h / 2 + field * (Math.floor(k / cols) / (rows - 1) - 0.5) * eye.sin - rise * eye.cos;
    }
    // Keep the selected point exact even where limiting the rise affects its face.
    if (!pivot) return;
    const correction = this.interpolate(this.screenY, fx, fy) - (h / 2 + (fy - h / 2) * eye.sin);
    for (let k = 0; k < z.length; k++) {
      this.nodes[4 * k] += correction / eye.cos;
      this.screenY[k] -= correction;
    }
  }

  private interpolate(a: Float32Array, x: number, y: number): number {
    const { cols, rows } = this;
    const u = clamp(x / this.w) * (cols - 1), v = clamp((y - this.h / 2) / this.field + 0.5) * (rows - 1);
    const i = Math.min(cols - 2, Math.floor(u)), j = Math.min(rows - 2, Math.floor(v)), k = j * cols + i;
    return face(a[k], a[k + 1], a[k + cols], a[k + cols + 1], u - i, v - j);
  }

  /** Screen row of a point expressed in plan pixels, extending past the viewport. */
  row(x: number, y: number): number {
    const edge = this.h / 2 + this.field / 2;
    return this.interpolate(this.screenY, x, y) + (y - Math.min(edge, Math.max(this.h - edge, y))) * this.lens.sin;
  }

  /** Intersect a vertical sight line with both triangles, nearest (south) first. */
  planY(x: number, y: number): number {
    const { cols, rows, screenY: a } = this;
    const u = clamp(x / this.w) * (cols - 1), i = Math.min(cols - 2, Math.floor(u)), t = u - i;
    const dy = this.field / (rows - 1), top = (this.h - this.field) / 2;
    for (let j = rows - 2; j >= 0; j--) {
      const k = j * cols + i;
      const lo = (1 - t) * a[k] + t * a[k + 1], mid = (1 - t) * a[k + cols] + t * a[k + 1];
      const hi = (1 - t) * a[k + cols] + t * a[k + cols + 1];
      if (Math.abs(y - hi) <= EDGE_ROUNDOFF) return top + dy * (j + 1);
      if (Math.abs(y - mid) <= EDGE_ROUNDOFF) return top + dy * (j + 1 - t);
      if (y >= mid && y <= hi && hi > mid) return top + dy * (j + 1 - t + t * (y - mid) / (hi - mid));
      if (y >= lo && y <= mid && mid > lo) return top + dy * (j + (1 - t) * (y - lo) / (mid - lo));
    }
    return this.h / 2 + (y - this.h / 2) / this.lens.sin;
  }
}
