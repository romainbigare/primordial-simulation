// Stomp and Flick, a layer of the live layer (live-pass.ts, lib/air_blow.wgsl, blow.ts): a boot coming down, pressing and
// lifting; the soil and dust of a fingertip along its way; soil thrown up that rains down; and, before a blow, only its shadow.
// Each kind of thing has a small program of its own (blow_boot, blow_soil, blow_dust, blow_leaves) that draws every thing
// as one instance, a quad its vertex stage places: this layer only writes the events and asks for the draws, in the order
// what lies on the ground covers what is under it. The shadows of the boots, the lumps and the aim go first into a picture of their own, the darkest of them at
// each pixel, which is laid on the ground once. With the boot's atlas (textures/boot.webp, baked from a 3D model by
// textures/bake/boot.py).
import { Draw, Gpu, Pass, Texture, Uniforms, notMade } from './gpu';
import {
  BIND, BLOW_M, BLOW_SCALE_LEAST, BLOW_SCALE_MOST, BOOTS_MOST, BOOT_PUFFS, CLOD_MIPS, CLOD_TUMBLES, CLOD_VARIANTS, CLODS_MOST, DUST_PUFFS, GUSTS_MOST,
  GUST_LEAVES, LANDING_PUFFS, LUMPS_SHAPED, SPRAY,
} from './layout';
import { AirFrame, Box, boxAround, joinedBox } from './air-frame';
import type { LiveFrame, LiveLayer, LiveNeed } from './live-pass';

/** The boot's baked poses (textures/boot.json, injected by build.mjs): the metres a texel takes, the sole's length it is baked for,
 * the atlas's size and each pose's heading, box in the atlas and where the sole's middle lies in it. */
declare const BOOT: { mpp: number; solemetres: number; size: [number, number]; poses: { yaw: number; box: number[]; anchor: number[]; top: boolean }[] };

/** The clods' and the dust's atlas (textures/clods.json, written by textures/bake/clods.py, injected by build.mjs): its size, a cell's side and the px a clod's radius takes, the shapes and
 * turns of the clods (`CLOD_VARIANTS`, `CLOD_TUMBLES`), how deep each one's lowest point lies under its middle (radii: a shape's turns in a row), and where the dust's billows lie. */
declare const CLODS: { size: [number, number]; cell: number; rpx: number; variants: number; tumbles: number; puffs: number; foot: number[][]; dust: { y: number; size: number } };

/** What the blows show (tool-specs.ts `blowSpec`), places in m from the map's corner: each boot (its sole's middle, the sole's length, m, its turn, its
 * age, how long it falls and shows, s, its number); each gust, a leg of the fingertip's way (where it begins, its angle, the length swept, the fingertip's width, how far it throws,
 * its age, how long the fingertip took over it, s, the share of its soil that flies, its number); each rain of soil (where, its half width and half length, m, its angle, how far it throws, its age and how long it shows, its
 * number); and where a blow would strike (its place, size, turn). */
export interface BlowSpec {
  boots: { at: [number, number]; sizeM: number; turn: number; fallS: number; age: number; lifeS: number; seed: number }[];
  gusts: { at: [number, number]; angle: number; sweepM: number; widthM: number; throwM: number; age: number; runS: number; share: number; seed: number }[];
  clods: { at: [number, number]; halfWidthM: number; halfM: number; angle: number; throwM: number; age: number; lifeS: number; seed: number }[];
  aim: { finger: boolean; at: [number, number]; sizeM: number; turn: number } | null;
}

/** The most poses the boot is baked in. */
const POSES_MOST = 4;

/** How deep each clod's lowest point lies under its middle, radii, one number for each shape and turn (a shape's turns together), and the uniforms' vec4s they take. */
const FEET = CLODS.foot.flat();
const FEET_VEC4S = Math.ceil((CLOD_VARIANTS * CLOD_TUMBLES) / 4);

/** The programs of the layer, in the order their draws are asked. */
const BLOW_PROGRAMS = ['blow_boot_shadow', 'blow_soil_shadow', 'blow_shadow', 'blow_leaves', 'blow_dust', 'blow_soil', 'blow_boot'];

/** In its sole's lengths, how far about a boot its picture, shadow and dust reach (blow_boot.wgsl, blow_dust.wgsl). */
const BOOT_REACH = 6;
/** In a seventh of its strip's width, how far behind where it began, beyond its far end and to each side a gust's things fly, and the share of its throw beyond the far end. */
const GUST_BEHIND = 12, GUST_AHEAD = 30, GUST_SIDE = 26, GUST_THROW = 0.1;
/** A body's landing dust shows this many half widths from it. */
const LANDING_REACH = 3;
/** A splash's ring grows to this many times the length of its shape (blow_dust.wgsl). */
const SPLASH_REACH = 5;
/** How far soil flies beyond its shape, m, for a blow `BLOW_M` wide: thrown from a place, along a way, and by this share of its throw. */
const SOIL_REACH_M = 34, SOIL_THROWN_M = 90, SOIL_THROWN_SHARE = 0.3;

/** The box of a gust: its strip, turned as it lies, with what flies from it. */
function gustBox(g: BlowSpec['gusts'][number]): Box {
  const [dx, dy] = [Math.cos(g.angle), Math.sin(g.angle)], s = g.widthM / 7, side = GUST_SIDE * s;
  const corner = (a: number, b: number): Box => boxAround([g.at[0] + dx * a - dy * b, g.at[1] + dy * a + dx * b], 0);
  return joinedBox([-GUST_BEHIND * s, g.sweepM + GUST_AHEAD * s + GUST_THROW * g.throwM].flatMap(a => [corner(a, -side), corner(a, side)]))!;
}

/** How far from its place a rain of soil shows. */
function soilReach(c: BlowSpec['clods'][number]): number {
  const scale = Math.min(Math.max(Math.sqrt((2 * Math.max(c.halfWidthM, c.halfM)) / BLOW_M), BLOW_SCALE_LEAST), BLOW_SCALE_MOST);
  const ring = c.throwM < 0 ? SPLASH_REACH * 2 * Math.max(c.halfWidthM, c.halfM) : 0;
  return Math.max(c.halfM + c.halfWidthM + (c.throwM > 0 ? SOIL_THROWN_M * scale + SOIL_THROWN_SHARE * c.throwM : SOIL_REACH_M * scale), LANDING_REACH * c.halfWidthM, ring);
}

/** The events of `spec` that show on the screen of `a`, the newest of each kind the programs hold. */
function onScreen(a: AirFrame, spec: BlowSpec): BlowSpec {
  const seen = <T>(list: T[], box: (e: T) => Box, most: number) => list.filter(e => a.rect(box(e)) !== null).slice(-most);
  const boot = (b: BlowSpec['boots'][number]) => boxAround(b.at, BOOT_REACH * b.sizeM);
  const aim = spec.aim && a.rect(boxAround(spec.aim.at, spec.aim.finger ? spec.aim.sizeM : BOOT_REACH * spec.aim.sizeM)) ? spec.aim : null;
  return { boots: seen(spec.boots, boot, BOOTS_MOST), gusts: seen(spec.gusts, gustBox, GUSTS_MOST), clods: seen(spec.clods, c => boxAround(c.at, soilReach(c)), CLODS_MOST), aim };
}

/** One draw of the layer: a program and how many quads. */
interface BlowDraw { name: string; instances: number }

/** The draws of the events `s` that show: into the picture of the shadows (the boots' and the aim's, and the lumps'), and over the screen in order, after the shadows
 * are laid (the leaves and the dust, the lumps in the air and the boots' pictures over all). */
function drawsOf(s: BlowSpec): { shadows: BlowDraw[]; over: BlowDraw[] } {
  const boots = s.boots.length, gusts = s.gusts.length, rains = s.clods.length, aim = s.aim ? 1 : 0;
  const lumps = gusts * SPRAY + rains * LUMPS_SHAPED;
  const puffs = boots * BOOT_PUFFS + gusts * SPRAY + rains * (LANDING_PUFFS + 1);
  const some = (list: BlowDraw[]) => list.filter(d => d.instances > 0);
  return {
    shadows: some([{ name: 'blow_boot_shadow', instances: boots + aim }, { name: 'blow_soil_shadow', instances: lumps }]),
    over: some([
      { name: 'blow_leaves', instances: gusts * GUST_LEAVES },
      { name: 'blow_dust', instances: puffs },
      { name: 'blow_soil', instances: lumps },
      { name: 'blow_boot', instances: boots },
    ]),
  };
}

export class BlowLayer implements LiveLayer {
  readonly name = 'blow';
  readonly effect = true;
  private readonly need: LiveNeed = { moves: false, nextMs: Infinity };
  /** The draws over the screen that `frame` decided, and the picture of the shadows they are drawn over (the screen's size; null before the first). */
  private draws: { name: string; draw: Draw }[] = [];
  private shade: Texture | null = null;
  private gpu: Gpu | null = null;
  private atlas: Texture | null = null;
  private clods: Texture | null = null;
  private filled = 0;

  /** `read`: the blows now, with where one would strike (null: none); `coming`: whether one is still to show. */
  constructor(private read: (nowMs: number) => BlowSpec | null, private coming: (nowMs: number) => boolean) {}

  warm(gpu: Gpu): void {
    notMade(gpu, BLOW_PROGRAMS);
    this.open(gpu);
  }

  frame(f: LiveFrame): LiveNeed {
    this.draws.length = 0;
    const a = new AirFrame(f), spec = this.read(a.nowMs), shown = spec && onScreen(a, spec), wanted = shown ? drawsOf(shown) : null;
    if (wanted && wanted.shadows.length + wanted.over.length > 0) {
      this.open(f.gpu);
      const missing = notMade(f.gpu, BLOW_PROGRAMS);
      f.waiting.push(...missing);
      if (!missing.length) this.ready(a, f, shown!, wanted);
    }
    // (The shadow of a blow not yet struck lies still; all else moves.)
    this.need.moves = (shown !== null && shown.boots.length + shown.gusts.length + shown.clods.length > 0) || this.coming(a.nowMs);
    this.need.trees = this.draws.length > 0;
    this.need.water = this.need.trees && !!shown?.clods.some(c => c.throwM < 0);
    return this.need;
  }

  /** Draw the shadows into their picture, and ready the draws over the screen with their bindings (each over the whole screen; the vertex stages place the quads). */
  private ready(a: AirFrame, f: LiveFrame, spec: BlowSpec, wanted: ReturnType<typeof drawsOf>): void {
    const gpu = f.gpu;
    if (this.shade?.w !== a.W || this.shade.h !== a.H) {
      if (this.shade) gpu.drop(this.shade);
      this.shade = gpu.texture('blow shadows', a.W, a.H, 'rg8unorm', 1, 1, true);
    }
    const binds = { ...f.binds, [BIND.blow]: this.uniforms(a, spec), [BIND.bootTex]: this.atlas!, [BIND.bootSampler]: 'smooth' as const, [BIND.clayTex]: this.clods! };
    const rect = [0, 0, a.W, a.H];
    const drawOf = (instances: number, more: Draw['binds']): Draw => ({ rect, instances, binds: { ...binds, ...more } });
    const p = gpu.pass(this.shade, [0, 0, 0, 0]);
    for (const d of wanted.shadows) p.draw(d.name, drawOf(d.instances, {}), 'max');
    p.end();
    const laid = { [BIND.shadeTex]: this.shade };
    if (wanted.shadows.length) this.draws.push({ name: 'blow_shadow', draw: { rect, binds: laid } });
    for (const d of wanted.over) this.draws.push({ name: d.name, draw: drawOf(d.instances, laid) });
  }

  // Wet landings share the dust draw. Lay their rings and the ground shadows
  // below the clouds, keeping the hand itself above.
  draw(p: Pass, _f: LiveFrame, trees: Texture): void {
    if (this.need.water) this.paint(p, trees, true);
  }

  above(p: Pass, _f: LiveFrame, trees: Texture): void { this.paint(p, trees, false); }

  private paint(p: Pass, trees: Texture, below: boolean): void {
    for (const { name, draw } of this.draws) {
      const low = this.need.water && (name === 'blow_shadow' || name === 'blow_dust');
      if (low === below) p.draw(name, { ...draw, binds: { ...draw.binds, [BIND.treesTex]: trees } }, true);
    }
  }

  /** Whether both atlases are filled (the bench waits for it). */
  loaded(): boolean { return this.filled === 2; }

  /** Make the atlases' textures and begin to read their files. */
  private open(gpu: Gpu): void {
    if (this.gpu) return;
    if (CLODS.variants !== CLOD_VARIANTS || CLODS.tumbles !== CLOD_TUMBLES || CLODS.puffs !== DUST_PUFFS) throw new Error('textures/clods.json does not hold the shapes layout.ts says');
    this.gpu = gpu;
    this.atlas = gpu.texture('boot', BOOT.size[0], BOOT.size[1], 'rgba8unorm');
    this.clods = gpu.texture('clods', CLODS.size[0], CLODS.size[1], 'rgba8unorm', 1, CLOD_MIPS);
    this.fetchInto(this.atlas, 'boot.webp', BOOT.size);
    this.fetchInto(this.clods, 'clods.webp', CLODS.size);
  }

  /** After a lost context the clods' levels are made again from the first, and the shadows' picture anew. */
  lost(): void {
    if (this.gpu && this.clods) this.gpu.mipmap(this.clods);
    this.shade = null;
  }

  /** The picture `file` into texture `t` (`size` px), straight alpha as it is baked, and its mip levels. */
  private fetchInto(t: Texture, file: string, [w, h]: [number, number]): void {
    const gpu = this.gpu!;
    fetch(file).then(r => (r.ok ? r.blob() : Promise.reject(new Error(`${file}: ${r.status}`))))
      .then(b => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))
      .then(img => {
        const g = new OffscreenCanvas(img.width, img.height).getContext('2d')!;
        g.drawImage(img, 0, 0);
        img.close();
        gpu.write(t, new Uint8Array(g.getImageData(0, 0, w, h).data.buffer));
        if (t.mips > 1) gpu.mipmap(t);
        this.filled++;
      })
      .catch(e => reportError(new Error(`${file}: ${e instanceof Error ? e.message : e}`)));
  }

  /** The blows as the program reads them. */
  private uniforms(a: AirFrame, spec: BlowSpec): ArrayBuffer {
    const { origin, corner, mpp } = a, { boots, gusts, clods } = spec;
    const at = (p: [number, number]) => a.at(p), aim = spec.aim;
    const u = new Uniforms(4 + 2 * BOOTS_MOST + 3 * GUSTS_MOST + 3 * CLODS_MOST + 2 * POSES_MOST + 3 + FEET_VEC4S);
    u.vec4(origin[0], origin[1], mpp).vec4(corner[0] - origin[0], corner[1] - origin[1], boots.length, gusts.length)
      .vec4(clods.length, aim ? (aim.finger ? 2 : 1) : 0, BOOT.poses.length)
      .vec4(...(aim ? [...at(aim.at), aim.sizeM, aim.turn] : []));
    for (let k = 0; k < BOOTS_MOST; k++) { const b = boots[k]; u.vec4(...(b ? [...at(b.at), b.sizeM, b.turn] : [])); }
    for (let k = 0; k < BOOTS_MOST; k++) { const b = boots[k]; u.vec4(...(b ? [b.age, b.fallS, b.lifeS, b.seed] : [])); }
    for (let k = 0; k < GUSTS_MOST; k++) { const g = gusts[k]; u.vec4(...(g ? [...at(g.at), g.angle, g.sweepM] : [])); }
    for (let k = 0; k < GUSTS_MOST; k++) { const g = gusts[k]; u.vec4(...(g ? [g.widthM, g.throwM, g.age, g.seed] : [])); }
    for (let k = 0; k < GUSTS_MOST; k++) { const g = gusts[k]; u.vec4(...(g ? [g.runS, g.share] : [])); }
    for (let k = 0; k < CLODS_MOST; k++) { const c = clods[k]; u.vec4(...(c ? [...at(c.at), c.halfWidthM, c.halfM] : [])); }
    for (let k = 0; k < CLODS_MOST; k++) { const c = clods[k]; u.vec4(...(c ? [c.angle, c.throwM, c.age, c.lifeS] : [])); }
    for (let k = 0; k < CLODS_MOST; k++) { const c = clods[k]; u.vec4(...(c ? [c.seed] : [])); }
    for (let k = 0; k < POSES_MOST; k++) { const p = BOOT.poses[k]; u.vec4(...(p ? [p.yaw, p.anchor[0], p.anchor[1], p.top ? 1 : 0] : [])); }
    for (let k = 0; k < POSES_MOST; k++) { const p = BOOT.poses[k]; u.vec4(...(p ? p.box : [])); }
    u.vec4(BOOT.size[0], BOOT.size[1], BOOT.mpp, BOOT.solemetres);
    u.vec4(CLODS.size[0], CLODS.size[1], CLODS.cell, CLODS.rpx).vec4(CLODS.dust.y, CLODS.dust.size);
    for (let k = 0; k < FEET_VEC4S; k++) u.vec4(...FEET.slice(4 * k, 4 * k + 4));
    return u.buffer;
  }
}
