// The Meteor shower over the map (shaders/meteor.wgsl, meteor.ts): its fall and its blast, drawn by the GPU over the map by
// the effects' canvas (brush-overlay.ts) while bodies fall or their blasts show (what burns after is the Fire look's,
// fire.ts; its waves in liquid the Tsunami's, brush-wave.ts; its crater the ground's).
import { spend } from './cost';
import { cloudLoadShare } from './effects-pace';
import { Pass, Texture, Uniforms } from './gpu';
import { TIME_WRAP_S, type BrushEffect, type BrushFrame } from './brush-overlay';
import { BIND, CLOUD_S, CLOUD_NEAR_RATE, NEAR_RADII } from './layout';

/** What the shower shows (meteor.ts `Shower.spec`), places in m from the map's corner: each body falling (where its
 * head is drawn, its radius, m, the share of its fall done; where the top of its trail is drawn, its whole fall, s,
 * its own number; the points on the ground under its head and under the top of its trail), and each landing (where,
 * its crater's radius, m, its age, s; whether in liquid, how strong what it left still is, 0..1, its own number); the
 * wind, m/s east and south. */
export interface MeteorSpec {
  falling: { head: [number, number]; headM: number; done: number; top: [number, number]; fallS: number; seed: number; under: [number, number]; underTop: [number, number] }[];
  landed: { at: [number, number]; craterM: number; age: number; wet: boolean; strong: number; seed: number }[];
  wind: [number, number];
}

/** The most bodies and landings the program draws (meteor.wgsl `head`, `hit`): the newest are kept. */
const SHOWER_MOST = 8;
/** The highest share of canvas pixels along each axis used for the soft clouds and shadows (cloud.wgsl). */
const CLOUD_SHARE = 0.5;
/** The format of the clouds' texture: linear light as 8-bit sRGB, which keeps the soot's dark tones finely. */
const CLOUD_FORMAT = 'rgba8unorm-srgb';

export class BrushMeteor implements BrushEffect<MeteorSpec> {
  programs = ['meteor', 'cloud'];
  /** The clouds' texture, at a share of the canvas's pixels set by frame quality. */
  private clouds: Texture | null = null;
  /** A single transparent texel for wet showers and the time before the first landing. */
  private blank: Texture | null = null;
  private cloudLayer: Texture | null = null;

  shows(spec: MeteorSpec): boolean { return spec.falling.length > 0 || spec.landed.length > 0; }

  /** Each landing's cloud over those before it, at the share of the canvas's pixels (a pixel of it takes `mpp / share` m). */
  prepare(f: BrushFrame, spec: MeteorSpec): void {
    const { gpu, W, H, mpp } = f;
    const hits = spec.landed.slice(-SHOWER_MOST);
    const active: number[] = [];
    hits.forEach((hit, k) => {
      spend(hit.wet ? 'impacts wet' : 'impacts dry', 1);
      spend('impact age ms', hit.age * 1000);
      const near = Math.min(1, Math.max(0, H * mpp / (NEAR_RADII * hit.craterM)));
      if (!hit.wet && hit.strong > 0 && hit.age * (CLOUD_NEAR_RATE + (1 - CLOUD_NEAR_RATE) * near) < CLOUD_S) active.push(k);
    });
    if (!active.length) {
      if (!this.blank) {
        this.blank = gpu.texture('meteor', 1, 1, CLOUD_FORMAT, 1, 1, true);
        gpu.pass(this.blank, [0, 0, 0, 0]).end();
      }
      this.cloudLayer = this.blank;
      return;
    }
    const share = CLOUD_SHARE * (1 + f.quality) / 2 * cloudLoadShare(f.quality, active.length);
    const cw = Math.max(1, Math.round(W * share)), ch = Math.max(1, Math.round(H * share));
    if (this.clouds?.w !== cw || this.clouds.h !== ch) {
      if (this.clouds) gpu.drop(this.clouds);
      this.clouds = gpu.texture('meteor', cw, ch, CLOUD_FORMAT, 1, 1, true);
    }
    spend('cloud target pixels', cw * ch);
    const low = gpu.pass(this.clouds, [0, 0, 0, 0]);
    const cloudShower = this.shower(f, spec, (mpp * W) / cw);
    this.cloudLayer = this.clouds;
    for (const k of active) {
      spend('cloud draws', 1);
      low.draw('cloud', { rect: [0, 0, cw, ch], binds: { [BIND.shower]: cloudShower, [BIND.pick]: new Uniforms(1).vec4(k).buffer } }, true);
    }
    low.end();
  }

  draw(pass: Pass, f: BrushFrame, spec: MeteorSpec): void {
    pass.draw('meteor', { rect: [0, 0, f.W, f.H], binds: { [BIND.shower]: this.shower(f, spec, f.mpp), [BIND.fineTex]: f.groundWindow().texture, [BIND.cloudTex]: this.cloudLayer!, [BIND.cloudSampler]: 'smooth' } }, true);
  }

  /** The shower as the program reads it, its pixels `m` metres across. */
  private shower(f: BrushFrame, spec: MeteorSpec, m: number): ArrayBuffer {
    const { origin, corner, H, mpp } = f, falls = spec.falling.slice(-SHOWER_MOST), hits = spec.landed.slice(-SHOWER_MOST);
    const at = (p: [number, number]) => f.at(p);
    const u = new Uniforms(4 + 5 * SHOWER_MOST).vec4(origin[0], origin[1], m, (f.now / 1000) % TIME_WRAP_S).vec4(corner[0] - origin[0], corner[1] - origin[1], falls.length, hits.length).vec4(...spec.wind, H * mpp, f.quality);
    for (let k = 0; k < SHOWER_MOST; k++) { const b = falls[k]; u.vec4(...(b ? [...at(b.head), b.headM, b.done] : [])); }
    for (let k = 0; k < SHOWER_MOST; k++) { const b = falls[k]; u.vec4(...(b ? [...at(b.top), b.fallS, b.seed] : [])); }
    for (let k = 0; k < SHOWER_MOST; k++) { const b = falls[k]; u.vec4(...(b ? [...at(b.under), ...at(b.underTop)] : [])); }
    for (let k = 0; k < SHOWER_MOST; k++) { const h = hits[k]; u.vec4(...(h ? [...at(h.at), h.craterM, h.age] : [])); }
    for (let k = 0; k < SHOWER_MOST; k++) { const h = hits[k]; u.vec4(...(h ? [h.wet ? 1 : 0, h.strong, h.seed] : [])); }
    return u.vec4(...f.groundWindow().rect).buffer;
  }
}
