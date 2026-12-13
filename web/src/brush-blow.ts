// Stomp and Flick over the map (shaders/blow.wgsl, blow.ts): a boot coming down, pressing and lifting; the wind of a fingertip along its
// strip; soil thrown up that rains down; and, before a blow, only its shadow. Drawn by the GPU over the map by the effects' canvas
// (brush-overlay.ts), with the boot's atlas (textures/boot.webp, baked from a 3D model by textures/bake/boot.py).
import { HeldGpu, Pass, Texture, Uniforms } from './gpu';
import { TIME_WRAP_S, type BrushEffect, type BrushFrame } from './brush-overlay';
import { BIND } from './layout';

/** The boot's baked poses (textures/boot.json, injected by build.mjs): the metres a texel takes, the sole's length it is baked for,
 * the atlas's size and each pose's heading, box in the atlas and where the sole's middle lies in it. */
declare const BOOT: { mpp: number; solemetres: number; size: [number, number]; poses: { yaw: number; box: number[]; anchor: number[]; top: boolean }[] };

/** What the blows show (tool-specs.ts `blowsOf`), places in m from the map's corner: each boot (its sole's middle, the sole's length, m, its turn, its
 * age, how long it falls and shows, s, its number); each gust (where its strip begins, its angle, the length swept, the fingertip's width, how far it throws,
 * its age, its number); each rain of soil (where, its half width and half length, m, its angle, how far it throws, its age and how long it shows, its
 * number); and where a blow would strike (its place, size, turn; of a fingertip the track's length, m, and its angle, null while the hand has no way). */
export interface BlowSpec {
  boots: { at: [number, number]; sizeM: number; turn: number; fallS: number; age: number; lifeS: number; seed: number }[];
  gusts: { at: [number, number]; angle: number; sweepM: number; widthM: number; throwM: number; age: number; seed: number }[];
  clods: { at: [number, number]; halfWidthM: number; halfM: number; angle: number; throwM: number; age: number; lifeS: number; seed: number }[];
  aim: { at: [number, number]; sizeM: number; turn: number; angle: number | null; trackM: number } | null;
}

/** The most boots, gusts and rains of soil the program draws (blow.wgsl): the newest are kept. */
const BOOTS_MOST = 4, GUSTS_MOST = 4, CLODS_MOST = 8;

export class BrushBlow implements BrushEffect<BlowSpec> {
  programs = ['blow'];
  private atlas: Texture | null = null;

  shows(spec: BlowSpec): boolean { return spec.boots.length > 0 || spec.gusts.length > 0 || spec.clods.length > 0 || spec.aim !== null; }

  /** The GPU was opened: begin to read the boot's atlas. */
  open(gpu: HeldGpu): void {
    const [w, h] = BOOT.size;
    const t = gpu.texture('boot', w, h, 'rgba8unorm');
    gpu.write(t, new Uint8Array(4 * w * h));
    this.atlas = t;
    fetch('boot.webp').then(r => (r.ok ? r.blob() : Promise.reject(new Error(`boot.webp: ${r.status}`))))
      .then(b => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))
      .then(img => {
        const g = new OffscreenCanvas(img.width, img.height).getContext('2d')!;
        g.drawImage(img, 0, 0);
        img.close();
        gpu.write(t, new Uint8Array(g.getImageData(0, 0, w, h).data.buffer));
      })
      .catch(e => reportError(new Error(`boot: ${e instanceof Error ? e.message : e}`)));
  }

  draw(pass: Pass, f: BrushFrame, spec: BlowSpec): void {
    const { origin, corner } = f, boots = spec.boots.slice(-BOOTS_MOST), gusts = spec.gusts.slice(-GUSTS_MOST), clods = spec.clods.slice(-CLODS_MOST);
    const at = (p: [number, number]) => f.at(p), aim = spec.aim;
    const u = new Uniforms(5 + 2 * BOOTS_MOST + 2 * GUSTS_MOST + 3 * CLODS_MOST + 2 * BOOT.poses.length + 1);
    u.vec4(origin[0], origin[1], f.mpp, (f.now / 1000) % TIME_WRAP_S).vec4(corner[0] - origin[0], corner[1] - origin[1], boots.length, gusts.length)
      .vec4(clods.length, aim ? (aim.angle === null && aim.trackM === 0 && aim.turn === 0 && false ? 2 : 0) : 0, BOOT.poses.length);
    return void 0 as never;
  }
}
