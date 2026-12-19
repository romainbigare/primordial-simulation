// Stomp and Flick over the map (shaders/blow.wgsl, blow.ts): a boot coming down, pressing and lifting; the wind of a fingertip along its
// strip; soil thrown up that rains down; and, before a blow, only its shadow. Drawn by the GPU over the map by the effects' canvas
// (brush-overlay.ts), with the boot's atlas (textures/boot.webp, baked from a 3D model by textures/bake/boot.py).
import { HeldGpu, Pass, Texture, Uniforms } from './gpu';
import type { BrushEffect, BrushFrame } from './brush-overlay';
import { BIND, CLOD_MIPS, CLOD_TUMBLES, CLOD_VARIANTS, DUST_PUFFS } from './layout';

/** The boot's baked poses (textures/boot.json, injected by build.mjs): the metres a texel takes, the sole's length it is baked for,
 * the atlas's size and each pose's heading, box in the atlas and where the sole's middle lies in it. */
declare const BOOT: { mpp: number; solemetres: number; size: [number, number]; poses: { yaw: number; box: number[]; anchor: number[]; top: boolean }[] };

/** The clods' and the dust's atlas (textures/clods.json, written by textures/bake/clods.py, injected by build.mjs): its size, a cell's side and the px a clod's radius takes, the shapes and
 * turns of the clods (`CLOD_VARIANTS`, `CLOD_TUMBLES`), how deep each one's lowest point lies under its middle (radii: a shape's turns in a row), and where the dust's billows lie. */
declare const CLODS: { size: [number, number]; cell: number; rpx: number; variants: number; tumbles: number; puffs: number; foot: number[][]; dust: { y: number; size: number } };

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

/** How deep each clod's lowest point lies under its middle, radii, one number for each shape and turn (a shape's turns together), and the uniforms' vec4s they take. */
const FEET = CLODS.foot.flat();
const FEET_VEC4S = Math.ceil((CLOD_VARIANTS * CLOD_TUMBLES) / 4);

export class BrushBlow implements BrushEffect<BlowSpec> {
  programs = ['blow'];
  private atlas: Texture | null = null;
  private clods: Texture | null = null;
  /** The atlases whose pictures are in their textures. */
  private filled = new Set<Texture>();

  /** Whether both atlases are read. */
  loaded(): boolean { return this.filled.size === 2; }

  shows(spec: BlowSpec): boolean { return spec.boots.length > 0 || spec.gusts.length > 0 || spec.clods.length > 0 || spec.aim !== null; }

  /** The GPU was opened: make the atlases' textures and begin to read their files. */
  open(gpu: HeldGpu): void {
    if (this.atlas) return;
    if (CLODS.variants !== CLOD_VARIANTS || CLODS.tumbles !== CLOD_TUMBLES || CLODS.puffs !== DUST_PUFFS) throw new Error('textures/clods.json does not hold the shapes layout.ts says');
    this.atlas = gpu.texture('boot', BOOT.size[0], BOOT.size[1], 'rgba8unorm');
    this.clods = gpu.texture('clods', CLODS.size[0], CLODS.size[1], 'rgba8unorm', 1, CLOD_MIPS);
    this.read(gpu);
  }

  /** After a lost context the atlases are read again. */
  restored(gpu: HeldGpu): void { if (this.atlas) { this.filled.clear(); this.read(gpu); } }

  private read(gpu: HeldGpu): void {
    const { atlas, clods } = this;
    if (atlas) this.fetchInto(gpu, atlas, 'boot.webp', BOOT.size);
    if (clods) this.fetchInto(gpu, clods, 'clods.webp', CLODS.size);
  }

  /** The picture `file` into texture `t` (`size` px), straight alpha as it is baked, and its mip levels. */
  private fetchInto(gpu: HeldGpu, t: Texture, file: string, [w, h]: [number, number]): void {
    fetch(file).then(r => (r.ok ? r.blob() : Promise.reject(new Error(`${file}: ${r.status}`))))
      .then(b => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))
      .then(img => {
        const g = new OffscreenCanvas(img.width, img.height).getContext('2d')!;
        g.drawImage(img, 0, 0);
        img.close();
        gpu.write(t, new Uint8Array(g.getImageData(0, 0, w, h).data.buffer));
        if (t.mips > 1) gpu.mipmap(t);
        this.filled.add(t);
      })
      .catch(e => reportError(new Error(`${file}: ${e instanceof Error ? e.message : e}`)));
  }

  draw(pass: Pass, f: BrushFrame, spec: BlowSpec): void {
    const { atlas, clods: clay } = this;
    if (!atlas || !clay) return;
    const { origin, corner, mpp } = f, boots = spec.boots.slice(-BOOTS_MOST), gusts = spec.gusts.slice(-GUSTS_MOST), clods = spec.clods.slice(-CLODS_MOST);
    const at = (p: [number, number]) => f.at(p), aim = spec.aim;
    const u = new Uniforms(5 + 2 * BOOTS_MOST + 2 * GUSTS_MOST + 3 * CLODS_MOST + 2 * POSES_MOST + 3 + FEET_VEC4S);
    u.vec4(origin[0], origin[1], mpp).vec4(corner[0] - origin[0], corner[1] - origin[1], boots.length, gusts.length)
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
    u.vec4(CLODS.size[0], CLODS.size[1], CLODS.cell, CLODS.rpx).vec4(CLODS.dust.y, CLODS.dust.size);
    for (let k = 0; k < FEET_VEC4S; k++) u.vec4(...FEET.slice(4 * k, 4 * k + 4));
    pass.draw('blow', { rect: [0, 0, f.W, f.H], binds: { [BIND.blow]: u.buffer, [BIND.bootTex]: atlas, [BIND.bootSampler]: 'smooth', [BIND.clayTex]: clay } }, true);
  }
}
