// The live landscape is drawn in screen pixels from fields covering the world.
// Each layer is valid for its inputs. Vegetation slots and worker arrivals
// change neither the terrain nor the water geometry.
import { between } from './between';
import { detailReady, groundDetail } from './detail';
import { landscapeMarksBinds, landscapeMarksKey } from './landscape-marks';
import { frameOf, openSea } from './field-window';
import { type Draw, type Gpu, type Texture, notMade } from './gpu';
import { BIND } from './layout';
import type { MapState } from './map-state';
import type { Version } from './map-version';
import type { Screen } from './plate-choice';

export const LANDSCAPE_PROGRAMS = ['landscape_geometry', 'landscape_ground', 'landscape_grass', 'landscape_shadow', 'landscape_water', 'landscape_burn', 'landscape_marks', 'landscape'];

interface Layer { name: string; texture: Texture; key: string }
type Frame = { rect: number[]; src: number[] };

/** Restrict the viewport to the map, including each visible copy of a globe.
 * Resolve large camera offsets in double precision before sending the corners. */
export function landscapeFrames(sc: Screen, w: number, h: number): Frame[] {
  const out: Frame[] = [], { s, oy } = sc.cam, d = sc.dpr;
  const top = Math.max(0, oy), bottom = Math.min(sc.h, oy + h * s);
  if (bottom <= top) return out;
  for (const ox of sc.copies) {
    const left = Math.max(0, ox), right = Math.min(sc.w, ox + w * s);
    if (right <= left) continue;
    out.push({ rect: [left * d, top * d, (right - left) * d, (bottom - top) * d],
      src: [(left - ox) / s, (top - oy) / s, (right - ox) / s, (bottom - oy) / s] });
  }
  return out;
}

export class Landscape {
  active = false;
  presented = false;
  /** The submitted screen refreshed water over an unchanged terrain view. */
  beatDrawn = false;
  private readonly cache = new Map<string, Layer>();
  private waterTime = 0;
  private waterDue = true;

  /** Request motion on a stationary view without invalidating its banks. */
  tick(): void { this.waterDue = true; }

  invalidate(): void {
    this.active = this.presented = this.beatDrawn = false;
    this.waterDue = true;
    for (const layer of this.cache.values()) layer.key = '';
  }

  drop(gpu: Gpu): void {
    this.invalidate();
    for (const layer of this.cache.values()) gpu.drop(layer.texture);
    this.cache.clear();
  }

  private layer(gpu: Gpu, name: string, w: number, h: number): Layer {
    const prior = this.cache.get(name);
    if (prior && prior.texture.w === w && prior.texture.h === h) return prior;
    if (prior) gpu.drop(prior.texture);
    const layer = { name, texture: gpu.texture(name, w, h, name === 'landscape_shadow' ? 'rg8unorm' : 'rgba8unorm', 1, 1, true), key: '' };
    this.cache.set(name, layer);
    return layer;
  }

  /** Once the world data and programs are published the first view can be
   * drawn even with an empty tree cache and no generated ground tiles. */
  ready(st: MapState, gpu: Gpu, v: Version): boolean {
    return !!st.land?.tiles.rock && !!v.land && detailReady() && !notMade(gpu, LANDSCAPE_PROGRAMS).length;
  }

  draw(gpu: Gpu, st: MapState, sc: Screen, v: Version, target: Texture | null, at?: number): boolean {
    const land = st.land;
    if (!land || !this.ready(st, gpu, v)) return false;
    const { cam, dpr } = sc, w = Math.round(sc.w * dpr), h = Math.round(sc.h * dpr);
    if (!w || !h) return false;
    const moment = between.now();
    if (this.waterDue || !this.active) { this.waterTime = moment.realS; this.waterDue = false; }
    const time = at ?? this.waterTime, current = { ...moment, realS: time };
    const fields = land.resident(gpu, current, v.land, sc.wrap);
    if (!fields) return false;
    const field = st.layer?.record(v.cover, cam.s, dpr);
    const frames = landscapeFrames(sc, st.w, st.h);
    const least = st.cellM / (cam.s * dpr);
    const origins = frames.map(({ src }) => {
      const f = frameOf(-src[0] * st.cellM / least, -src[1] * st.cellM / least, least, least);
      return new Float32Array([f[0], f[1], f[4], f[5]]).buffer;
    });
    const base = [w, h, dpr, cam.s, cam.ox, cam.oy, ...sc.copies, +sc.wrap, v.land, land.sampleRevision, moment.share, moment.flowShare].join();
    const layer = (name: string) => this.layer(gpu, name, w, h);
    const bank = layer('landscape_geometry'), stream = layer('landscape_stream');
    const shadow = layer('landscape_shadow'), ground = layer('landscape_ground'), grass = layer('landscape_grass'), water = layer('landscape_water'), burn = layer('landscape_burn');
    const inputs: Draw['binds'] = { ...fields, [BIND.worldSampler]: 'smooth', [BIND.detailTex]: groundDetail(gpu), [BIND.detailSampler]: 'tile' };
    function paint(part: Layer, key: string, extra: Draw['binds'] | null = {}, other?: Layer): void {
      if (part.key === key) return;
      const pass = gpu.pass(other ? [part.texture, other.texture] : part.texture, part === ground ? [...openSea(), 1] : [0, 0, 0, 0]);
      if (extra) {
        const binds = { ...inputs, ...extra };
        frames.forEach((frame, i) => {
          binds[BIND.landscapeFrame] = origins[i];
          pass.draw(part.name, { ...frame, least, binds }, false);
        });
      }
      if (part === burn && st.trails && st.blows) frames.forEach((frame, i) => {
        const marks = landscapeMarksBinds(st, frame, least, moment.share);
        if (new Float32Array(marks[BIND.trails] as ArrayBuffer)[0] || new Float32Array(marks[BIND.blows] as ArrayBuffer)[0]) {
          pass.draw('landscape_marks', { ...frame, least, binds: { ...inputs, ...marks, [BIND.landscapeFrame]: origins[i] } }, true);
        }
      });
      pass.end();
      part.key = key;
    }
    if (!target) this.beatDrawn = bank.key === base && water.key !== base + '/' + time;
    paint(bank, base, {}, stream);
    inputs[BIND.bankField] = bank.texture;
    inputs[BIND.streamField] = stream.texture;
    paint(ground, base);
    const plants = field ? st.layer!.under(field) : null, vegetation = base + '/' + (field ? v.cover : 0);
    paint(grass, vegetation, plants);
    paint(shadow, vegetation, plants);
    const fire = st.fire?.groundBinds(gpu, st.look, current);
    paint(burn, [base, st.fire?.contents(current), landscapeMarksKey(st, moment.share), st.look.mode].join('/'), fire ?? null);
    paint(water, base + '/' + time, { [BIND.riverBed]: ground.texture });
    const pass = gpu.pass(target);
    pass.draw('landscape', { rect: [0, 0, w, h], binds: { [BIND.groundImage]: ground.texture, [BIND.grassImage]: grass.texture,
      [BIND.shadowImage]: shadow.texture, [BIND.waterImage]: water.texture, [BIND.burnImage]: burn.texture } }, false);
    pass.end();
    this.active = true;
    return true;
  }
}
