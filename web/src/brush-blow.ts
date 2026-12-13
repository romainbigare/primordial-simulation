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
  aim: { finger: boolean; at: [number, number]; sizeM: number; turn: number; angle: number | null; trackM: number } | null;
}

/** The most boots, gusts and rains of soil the program draws (blow.wgsl): the newest are kept. */
const BOOTS_MOST = 4, GUSTS_MOST = 4, CLODS_MOST = 8, POSES_MOST = 4;

export class BrushBlow implements BrushEffect<BlowSpec> {
  programs = ['blow'];
  private atlas: Texture | null = null;

  shows(spec: BlowSpec): boolean { return spec.boots.length > 0 || spec.gusts.length > 0 || spec.clods.length > 0 || spec.aim !== null; }

  /** The GPU was opened: make the atlas's texture and begin to read its file. */
  open(gpu: HeldGpu): void {
    this.atlas = gpu.texture('boot', BOOT.size[0], BOOT.size[1], 'rgba8unorm');
    this.read(gpu, this.atlas);
  }

  /** After a lost context the atlas is read again. */
  restored(gpu: HeldGpu): void { if (this.atlas) this.read(gpu, this.atlas); }

  private read(gpu: HeldGpu, t: Texture): void {
    const [w, h] = BOOT.size;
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
    const atlas = this.atlas;
    if (!atlas) return;
    const { origin, corner, mpp } = f, boots = spec.boots.slice(-BOOTS_MOST), gusts = spec.gusts.slice(-GUSTS_MOST), clods = spec.clods.slice(-CLODS_MOST);
    const at = (p: [number, number]) => f.at(p), aim = spec.aim;
    const u = new Uniforms(5 + 2 * BOOTS_MOST + 2 * GUSTS_MOST + 3 * CLODS_MOST + 2 * POSES_MOST + 1);
    u.vec4(origin[0], origin[1], mpp, (f.now / 1000) % TIME_WRAP_S).vec4(corner[0] - origin[0], corner[1] - origin[1], boots.length, gusts.length)
      .vec4(clods.length, aim ? (aim.finger ? 2 : 1) : 0, BOOT.poses.length)
      .vec4(...(aim ? [...at(aim.at), aim.sizeM, aim.finger ? (aim.angle ?? 0) : aim.turn] : []))
      .vec4(aim ? aim.trackM : 0, aim && aim.angle !== null ? 1 : 0);
    for (let k = 0; k < BOOTS_MOST; k++) { const b = boots[k]; u.vec4(...(b ? [...at(b.at), b.sizeM, b.turn] : [])); }
    for (let k = 0; k < BOOTS_MOST; k++) { const b = boots[k]; u.vec4(...(b ? [b.age, b.fallS, b.lifeS, b.seed] : [])); }
    for (let k = 0; k < GUSTS_MOST; k++) { const g = gusts[k]; u.vec4(...(g ? [...at(g.at), g.angle, g.sweepM] : [])); }
    for (let k = 0; k < GUSTS_MOST; k++) { const g = gusts[k]; u.vec4(...(g ? [g.widthM, g.throwM, g.age, g.seed] : [])); }
    for (let k = 0; k < CLODS_MOST; k++) { const c = clods[k]; u.vec4(...(c ? [...at(c.at), c.halfWidthM, c.halfM] : [])); }
    for (let k = 0; k < CLODS_MOST; k++) { const c = clods[k]; u.vec4(...(c ? [c.angle, c.throwM, c.age, c.lifeS] : [])); }
    for (let k = 0; k < CLODS_MOST; k++) { const c = clods[k]; u.vec4(...(c ? [c.seed] : [])); }
    for (let k = 0; k < POSES_MOST; k++) { const p = BOOT.poses[k]; u.vec4(...(p ? [p.yaw, p.anchor[0], p.anchor[1], p.top ? 1 : 0] : [])); }
    for (let k = 0; k < POSES_MOST; k++) { const p = BOOT.poses[k]; u.vec4(...(p ? p.box : [])); }
    u.vec4(BOOT.size[0], BOOT.size[1], BOOT.mpp, BOOT.solemetres);
    pass.draw('blow', { rect: [0, 0, f.W, f.H], binds: { [BIND.blow]: u.buffer, [BIND.bootTex]: atlas, [BIND.bootSampler]: 'smooth' } }, true);
  }
}
