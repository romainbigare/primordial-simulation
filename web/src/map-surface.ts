// One surface for the map, its material, the live layers and pointer rays.
// The plates are the material of a patch in world space. Their tree depths,
// shadow contacts and animated water all use the same ground coordinates.
import type { Draw, Gpu, Texture } from './gpu';
import type { Camera } from './gesture';
import type { MapState } from './map-state';
import type { Screen } from './plate-choice';
import { FIELD_HEIGHT, RidgeMesh, lens } from './ridge-mesh';
import { BIND } from './layout';

/** Project plan pixels onto the displayed triangles or cast a ray back to the plan. */
export interface Projection { row(x: number, y: number): number; planY(x: number, y: number): number }

/** Ground extent in CSS pixels. Thematic layers, tapes and wrapping globes stay in plan. */
export function groundHeight(st: MapState): number {
  return st.cv.clientHeight * (tilted(st) ? FIELD_HEIGHT : 1);
}

export function tilted(st: MapState): boolean { return !!st.land && st.look.mode === 'earth' && !st.globe; }

/** Put the selected point on the sight plane and retain it through a change of pitch. */
export function aimed(st: MapState, x: number, y: number, s: number, px: number, py: number): Camera {
  const mid = st.cv.clientHeight / 2;
  const pitch = lens(st.cv.clientWidth * st.cellM / s).sin;
  return { s, ox: px - x * s, oy: mid + (py - mid) / pitch - y * s, pivot: [x, y] };
}

/** GPU draws that place upright objects sample the same vertices at their feet. */
export interface RidgeView { mesh: RidgeMesh; vertices: Texture }

export function standOn(d: Draw, view: RidgeView | undefined, unused: Texture): void {
  const m = view?.mesh;
  d.src = m ? [m.lens.sin, m.lens.cos, m.w, m.field] : undefined;
  d.binds[BIND.ridgeNodes] = view?.vertices ?? unused;
}

export class MapSurface {
  private material: Texture | null = null;
  private vertices: Texture | null = null;
  private uploaded: RidgeMesh | null = null;
  private key = '';
  private shape: RidgeMesh | null = null;
  private source: MapState['land'] = null;
  shown: RidgeMesh | null = null;

  /** A stationary camera keeps its vertices while the surface material animates. */
  mesh(st: MapState, cam: Camera): RidgeMesh | null {
    const land = st.land;
    if (!land || !tilted(st)) return null;
    const { tiles, waterLevel: sea } = land, { cell_m: cell, w, h } = tiles.map;
    const { clientWidth: width, clientHeight: height } = st.cv;
    if (!width || !height) return null;
    const key = [cam.s, cam.ox, cam.oy, cam.pivot, width, height, tiles.liquidVersion, land.flowVersion, sea].join();
    if (this.source === land && this.key === key) return this.shape;
    this.source = land;
    this.key = key;
    const radius = (sample: number) => land.channelRadius(sample);
    return this.shape = new RidgeMesh({ ...cam }, width, height, { cell, sea, at(x, y) {
      const p = x >= 0 && y >= 0 && x < w * cell && y < h * cell ? tiles.groundAt(x, y, radius) : null;
      if (!p || p.h + p.liquid <= sea) return { height: sea, water: true, inland: Infinity };
      return { height: p.h + p.liquid, water: p.liquid > 0, inland: p.liquid > 0 ? Infinity : p.inland ?? Infinity };
    } });
  }

  /** Release the old world's vertices and the references to its ground and flow fields. */
  clear(gpu: Gpu | null): void {
    if (this.vertices) gpu?.drop(this.vertices);
    if (this.material) gpu?.drop(this.material);
    this.material = this.vertices = null;
    this.source = this.shape = this.shown = this.uploaded = null;
    this.key = '';
  }

  paint(gpu: Gpu, sc: Screen): Texture {
    const w = Math.round(sc.w * sc.dpr), h = Math.round(sc.h * sc.dpr);
    if (this.material?.w !== w || this.material.h !== h) {
      if (this.material) gpu.drop(this.material);
      this.material = gpu.texture('terrain material', w, h, 'rgba8unorm', 1, 1, true);
    }
    return this.material;
  }

  view(gpu: Gpu, mesh: RidgeMesh): RidgeView {
    const { cols, rows } = mesh;
    if (this.vertices?.w !== cols || this.vertices.h !== rows) {
      if (this.vertices) gpu.drop(this.vertices);
      this.vertices = gpu.texture('terrain vertices', cols, rows, 'rgba32float');
      this.uploaded = null;
    }
    if (this.uploaded !== mesh) {
      gpu.write(this.vertices, mesh.nodes);
      this.uploaded = mesh;
    }
    return { mesh, vertices: this.vertices };
  }

  draw(gpu: Gpu, view: RidgeView, dpr: number, target: Texture | null): void {
    const { mesh, vertices } = view;
    const { cols, rows, lens: eye } = mesh;
    const pass = gpu.pass(target);
    pass.draw('ridges', {
      instances: (cols - 1) * (rows - 1), rect: [eye.far, 0, dpr, mesh.field * dpr],
      src: [eye.sin, eye.cos, Math.tan(eye.sun), 1 - 0.42 * eye.close],
      binds: { [BIND.ridgeNodes]: vertices, [BIND.ridgePaint]: this.material!, [BIND.ridgeSampler]: 'smooth' },
    }, false);
    pass.end();
  }
}
