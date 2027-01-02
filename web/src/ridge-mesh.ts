// Elevation and projection share a continuous surface. Material detail and
// the weather can change without displacing the terrain under a pointer.
import type { Camera } from './gesture';
import type { GroundTiles } from './ground';
import { clamp, smooth } from './earth';

/** The lens comes straight overhead before individual crowns fill the frame. */
const OVERHEAD_M = 14000, ISLAND_M = 52000;
/** The widest crown is 10 m across. Its plate needs two texels across it
 * and can enter a blend at 1.6 times that texel footprint. */
const OBJECT_M_PX = 8;
export function overheadWidth(pixels: number): number { return Math.max(OVERHEAD_M, OBJECT_M_PX * pixels); }
/** Degrees from vertical and the height multiplier at island scale. */
export interface IslandCamera { readonly tilt: number; readonly exaggeration: number }
export const DEFAULT_ISLAND_CAMERA: IslandCamera = { tilt: 36, exaggeration: 3.25 };
const ISLAND_AIM_M = 800;
/** Maximum projected sea-to-summit distance as a fraction of screen height.
 * Either edge can need the full margin when the camera pivots on a summit. */
const RISE_SHARE = 0.125;
/** Reserve a constant ground footprint through a zoom at the chosen maximum tilt. */
export function fieldHeight(camera = DEFAULT_ISLAND_CAMERA): number {
  if (camera.tilt === 0) return 1;
  return (1 + 2 * RISE_SHARE) / Math.cos(camera.tilt * Math.PI / 180);
}
/** Sample the expanded field at five CSS pixels up to the mesh budget. */
const STEP_PX = 5, MOST_STEPS = 224;
const EDGE_ROUNDOFF = 1e-9;

export function lens(widthM: number, pixels = 0, camera = DEFAULT_ISLAND_CAMERA) {
  const near = overheadWidth(pixels);
  const far = smooth(0, 1, Math.log(widthM / near) / Math.log(Math.max(2, ISLAND_M / near)));
  const angle = far * (camera.tilt * Math.PI / 180);
  return { sin: Math.cos(angle), cos: Math.sin(angle), sun: (44 - 15 * far) * Math.PI / 180, scale: 1 + (camera.exaggeration - 1) * far, far };
}

/** Cubic B-spline along a row. Non-negative weights keep a level lake flat and
 * avoid introducing false notches or overshooting the shoreline. */
function spline(a: number, b: number, c: number, d: number, t: number): number {
  const u = 1 - t;
  return b * u + c * t + (u * u * u * (a - 2 * b + c) + t * t * t * (b - 2 * c + d)) / 6;
}

/** Same pixel centres in the intermediate surface and in the direct view. */
export function fieldPixels(height: number, camera = DEFAULT_ISLAND_CAMERA): number {
  return Math.round(height) + 2 * Math.ceil(height * (fieldHeight(camera) - 1) / 2);
}

export interface Terrain { cell: number; at(x: number, y: number): number }

/** One continuous elevation lattice across permanent tiles, in metres above sea.
 * Samples are at texel centres. A two-sample sea margin supports cubic reads. */
export class Heights implements Terrain {
  readonly cell: number;
  private stride: number;
  private step: number;
  private z: Float32Array;
  constructor(tiles: GroundTiles, sea: number) {
    const { map, meta, pondLevels } = tiles, { size, gutter } = meta;
    this.cell = map.cell_m;
    const perCell = 2 ** (meta.depths[0] - map.square_depth);
    this.step = this.cell / perCell;
    const w = Math.ceil(map.w * perCell), h = Math.ceil(map.h * perCell);
    this.stride = w + 4;
    this.z = new Float32Array(this.stride * (h + 4));
    for (const tile of tiles.roots()) {
      const x = tile.x * size, y = tile.y * size, lie = tile.lie;
      for (let j = 0; j < size && j + y < h; j++) {
        let k = (j + gutter) * (size + 2 * gutter) + gutter;
        let o = (y + j + 2) * this.stride + x + 2;
        for (let i = 0; i < size && x + i < w; i++, k++, o++) {
          const pond = lie.pond[k], level = pond >= 0 ? pondLevels[pond] : NaN;
          this.z[o] = Math.max(0, (level > lie.h[k] ? level : lie.h[k]) - sea);
        }
      }
    }
    // Remove isolated summits before interpolation. The unmodified four
    // neighbours retain connected spines and cannot propagate a spike.
    const z = this.z, stride = this.stride;
    const raw = z.slice();
    for (let y = 2; y < h + 2; y++) for (let x = 2; x < w + 2; x++) {
      const k = y * stride + x;
      z[k] = Math.min(raw[k], Math.max(raw[k-1], raw[k+1], raw[k-stride], raw[k+stride]));
    }
  }

  at(x: number, y: number): number {
    const z = this.z, w = this.stride;
    const u = x / this.step + 1.5, v = y / this.step + 1.5;
    const i = Math.floor(u), j = Math.floor(v);
    if (i < 1 || j < 1 || i + 2 >= w || (j + 2) * w >= z.length) return 0;
    const a = u - i, k = j * w + i;
    return spline(
      spline(z[k-w-1], z[k-w], z[k-w+1], z[k-w+2], a),
      spline(z[k-1], z[k], z[k+1], z[k+2], a),
      spline(z[k+w-1], z[k+w], z[k+w+1], z[k+w+2], a),
      spline(z[k+2*w-1], z[k+2*w], z[k+2*w+1], z[k+2*w+2], a), v - j);
  }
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
  /** Physical texels that the projected surface can sample, including the linear filter. */
  readonly materialClip: number[];

  constructor(readonly cam: Camera, readonly w: number, readonly h: number, land: Terrain, dpr = 1, camera = DEFAULT_ISLAND_CAMERA) {
    this.field = fieldPixels(h * dpr, camera) / dpr;
    const { s, ox, oy } = cam, mpp = land.cell / s;
    const eye = this.lens = lens(w * mpp, w * dpr, camera);
    // The texture dimensions depend only on the viewport, including through a wheel gesture.
    const step = Math.max(STEP_PX, w / MOST_STEPS, this.field / MOST_STEPS);
    const cols = this.cols = 1 + 2 * Math.ceil(w / (2 * step)), rows = this.rows = 1 + 2 * Math.ceil(this.field / (2 * step));
    const dx = w / (cols - 1), dy = this.field / (rows - 1), n = cols * rows;
    const z = new Float32Array(n);
    this.nodes = new Float32Array(4 * n);
    this.screenY = new Float32Array(n);
    for (let j = 0; j < rows; j++) {
      const y = (j * dy - (this.field - h) / 2 - oy) * mpp;
      for (let i = 0; i < cols; i++) z[j * cols + i] = land.at((i * dx - ox) * mpp, y) * eye.scale;
    }
    this.light(z, dx * mpp, dy * mpp);
    this.project(z, mpp);
    this.materialClip = this.visibleStrip(dpr);
  }

  /** Reserve the full footprint throughout a zoom, but only shade rows that can
   * reach the screen. A triangle lies between its vertex extrema, even when
   * the near face of a ridge overlaps its far face. Keep both bordering rows. */
  private visibleStrip(dpr: number): number[] {
    const y = this.screenY;
    let first = 0, last = y.length - 1;
    while (first < last && y[first] < 0) first++;
    while (last > first && y[last] > this.h) last--;
    const pixels = Math.round(this.field * dpr);
    const step = pixels / (this.rows - 1);
    // The ridge shader samples the material bilinearly across texel boundaries.
    const top = Math.max(0, Math.floor((Math.floor(first / this.cols) - 1) * step) - 1);
    const end = Math.min(pixels, Math.ceil((Math.floor(last / this.cols) + 1) * step) + 1);
    return [0, top, Math.round(this.w * dpr), end - top];
  }

  private light(z: Float32Array, dx: number, dy: number): void {
    // Broad sky occlusion across a ravine. Fine facets and cast shadows come
    // from the material shader, where slopes are measured at the pixel scale.
    const cols = this.cols, rows = this.rows, r = Math.max(1, Math.round(cols / 36));
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      const west = i ? k - 1 : k, east = i + 1 < cols ? k + 1 : k;
      const north = j ? k - cols : k, south = j + 1 < rows ? k + cols : k;
      this.nodes[4 * k + 1] = (z[east] - z[west]) / (2 * dx);
      this.nodes[4 * k + 2] = (z[south] - z[north]) / (2 * dy);
      if (!z[k]) continue;
      const sides = z[k - Math.min(i,r)] + z[k + Math.min(cols-1-i,r)];
      const ends = z[k - Math.min(j,r)*cols] + z[k + Math.min(rows-1-j,r)*cols];
      this.nodes[4*k+3] = smooth(0, 1, (sides + ends - 4*z[k]) / (r * (dx + dy)));
    }
  }

  private project(z: Float32Array, mpp: number): void {
    const { cam, w, h, field, cols, rows, lens: eye } = this;
    const limit = h * RISE_SHARE / Math.max(eye.cos, 1e-6);
    const pivot = cam.pivot;
    const fx = pivot ? cam.ox + pivot[0] * cam.s : w / 2;
    const fy = pivot ? cam.oy + pivot[1] * cam.s : h / 2;
    // Bound the absolute elevation first. Moving the pivot then translates
    // the surface rigidly instead of bending all visible slopes around it.
    for (let k = 0; k < z.length; k++) z[k] = limit * Math.tanh(z[k] / (mpp * limit));
    const centre = pivot ? this.interpolate(z, fx, fy) : limit * Math.tanh(ISLAND_AIM_M / (mpp * limit));
    for (let k = 0; k < z.length; k++) {
      const rise = z[k] - centre;
      this.nodes[4 * k] = rise;
      this.screenY[k] = h / 2 + field * (Math.floor(k / cols) / (rows - 1) - 0.5) * eye.sin - rise * eye.cos;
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
