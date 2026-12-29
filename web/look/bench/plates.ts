// The plates' layer of the bench (shaders/plates.wgsl, plate_trees.wgsl): the page's own `PlateCompose` (src/plate-compose.ts) given made-up plates
// (plate-world.ts) and the cameras of the scene's script, one for each picture (the picture's real time, s, is the camera's number). The screen is
// composed on the canvas as the page does, with the sea's colour magenta (the bench sets the page's `--sea` before the colour is first read), so a pixel
// of the map left bare shows; after the picture, `notes` composes the same cells into a texture, reads it and the trees' depth back and checks them
// against what the world says each pixel holds (plate-check.ts).
import { between } from '../../src/between';
import type { Gpu, Pass, Texture } from '../../src/gpu';
import type { LiveFrame, LiveNeed } from '../../src/live-pass';
import { PlateCompose } from '../../src/plate-compose';
import { Season } from '../../src/season';
import type { Screen } from '../../src/plate-choice';
import { BenchCtx, BenchLayer, BenchLive, STILL } from './layers';
import { Found, check, say } from './plate-check';
import { PLACING, Plates, cellsFor, makePlates } from './plate-world';
import type { CameraOfPlates, Scene } from './scene';

/** The page's open sea, as the bench has it: a colour no plate holds. */
const MAGENTA = '#ff00ff';
document.documentElement.style.setProperty('--sea', MAGENTA);

/** A colour no larger than this (bytes) off the world's is the card's rounding. */
const ROUNDING = 3;

/** The cameras of `scene`: those it lists, then the frames of its zoom (the zoom's scale from `from` to `to` at equal steps of its log). */
export function cameras(scene: Scene): CameraOfPlates[] {
  const p = scene.plates!, z = p.zoom;
  const frames = z ? Array.from({ length: z.frames }, (_, k) => ({ name: `zoom ${k}`, centre: z.centre, s: z.from * (z.to / z.from) ** (k / (z.frames - 1)) })) : [];
  return [...p.cameras, ...frames];
}

/** What the whole script found so far. */
interface Totals { cameras: number; magenta: number; colour: number; border: number; trees: number }

class BenchPlates implements BenchLive {
  readonly name = 'animals' as const;
  private compose = new PlateCompose(PLACING);
  /** The season, never turned: the made-up plates are composed as drawn. */
  private season = new Season();
  private shown: { sc: Screen; camera: CameraOfPlates; index: number } | null = null;
  private shot: Texture | null = null;
  private control: Plates | null = null;
  private totals: Totals = { cameras: 0, magenta: 0, colour: 0, border: 0, trees: 0 };
  constructor(private ctx: BenchCtx, private plates: Plates, private script: CameraOfPlates[]) {}

  /** The camera at index `k` on a map `px` css px a side at `dpr` device px a css px. */
  private screenOf(k: number, px: number, dpr: number): Screen {
    const c = this.script[k], s = c.s;
    const cam = { s, ox: px / 2 - c.centre[0] * s, oy: px / 2 - c.centre[1] * s };
    return { cam, then: cam, w: px, h: px, dpr, copies: [px / 2 - c.centre[0] * s], wrap: false };
  }

  frame(f: LiveFrame): LiveNeed {
    const index = Math.max(0, Math.min(this.script.length - 1, Math.round(between.now().ms / 1000 - this.ctx.clockS)));
    const sc = this.screenOf(index, f.w, f.d);
    this.shown = { sc, camera: this.script[index], index };
    this.compose.screen(f.gpu, this.plates.colour, null, this.plates.snow, this.plates.canopy, cellsFor(sc, this.plates.slots), sc, 1, null, this.season.binds(f.gpu, null, 0, false));
    return STILL;
  }
  draw(_p: Pass): void {}
  drop(): void { this.compose.drop(this.ctx.gpu); }

  /** Compose the screen of the last picture into a texture and read it back. */
  private async read(gpu: Gpu, plates: Plates, sc: Screen, withTrees: boolean): Promise<[Uint8Array, Uint8Array]> {
    const w = Math.round(sc.w * sc.dpr), h = Math.round(sc.h * sc.dpr), cells = cellsFor(sc, plates.slots);
    if (this.shot?.w !== w || this.shot?.h !== h) this.shot = gpu.texture('plates shot', w, h, 'rgba8unorm', 1, 1, true);
    this.compose.screen(gpu, plates.colour, null, plates.snow, plates.canopy, cells, sc, 1, this.shot, this.season.binds(gpu, null, 0, false));
    const trees = withTrees ? this.compose.trees(gpu, plates.depth, cells, sc) : null;
    gpu.submit();
    return [await gpu.read(this.shot), trees ? await gpu.read(trees) : new Uint8Array(0)];
  }

  async notes(): Promise<string | null> {
    const at = this.shown;
    if (!at) return null;
    const gpu = this.ctx.gpu, sc = at.sc, w = Math.round(sc.w * sc.dpr), h = Math.round(sc.h * sc.dpr), cells = cellsFor(sc, this.plates.slots);
    const [shot, trees] = await this.read(gpu, this.plates, sc, true), found: Found = check(sc, cells, shot, trees, w, h);
    const lines = [say(`${String(at.index).padStart(2)} ${at.camera.name} (depth ${cells.cells[0]?.at.depth}, zoom ${cells.cells[0]?.zoom.toFixed(2)})`, found)];
    const t = this.totals;
    t.cameras++; t.magenta += found.magentaInside; t.colour = Math.max(t.colour, found.colourMost); t.border = Math.max(t.border, found.borderMost); t.trees += found.depthMismatch;
    if (at.camera.control) {
      // (The same cells over plates made with no gutter: the check must see the seams.)
      this.control ??= makePlates(gpu, true);
      const [bare] = await this.read(gpu, this.control, sc, false), seen = check(sc, cells, bare, trees, w, h);
      lines.push(`   control, plates with no gutter: colour off by at most ${seen.colourMost.toFixed(1)}, on borders ${seen.borderMost.toFixed(1)}`);
    }
    if (at.index === this.script.length - 1) {
      lines.push(`script: ${t.cameras} cameras, magenta pixels in the map ${t.magenta}, colour off by at most ${t.colour.toFixed(2)} (rounding allowed ${ROUNDING}) and ${t.border.toFixed(2)} on borders, trees' bytes wrong ${t.trees}`);
    }
    return lines.join('\n');
  }
}

export const plates: BenchLayer = {
  name: 'plates',
  programs: ['plates', 'plate_trees'],
  fill(scene, ctx) {
    if (!scene.plates) return null;
    return new BenchPlates(ctx, makePlates(ctx.gpu, false), cameras(scene));
  },
};
