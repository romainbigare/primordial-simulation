// The two small textures the signs are drawn from (shaders/signs.wgsl), made once and held by the card: the animals' icons (the sheet
// textures/animal-icons.png, with its mip levels, drawn again when it has loaded) and the glyphs of the members' words (`GLYPH_CHARS`), drawn
// once into a canvas with the page's font at the screen's own pixels, so the words read as 2D text does. They are made again only where the
// screen's pixels a css pixel change.
import { Gpu, Texture } from './gpu';
import { SIGN_GLYPHS, SIGN_ICON_SIDE } from './layout';
import { GLYPH_CHARS } from './sign-list';

/** The words' font (css px, the page's own face), the edge's width, and the cell each glyph takes: css px wide and high. */
const WORD_PX = 11, EDGE_PX = 3, CELL_PX = [16, 16];
/** A glyph starts this many css px inside its cell, so its edge fits and the glyph lies on whole device pixels as the words' advances do. */
export const GLYPH_PAD_PX = 3;
/** The icons' sheet is read in this many mip levels: a badge shows an icon several times smaller than its cell. */
const ICON_MIPS = 5;

/** The advance of each glyph, css px, in the order of `GLYPH_CHARS` (four-wide groups, as the shader reads them). */
export const ADVANCES = 16;

export class SignArt {
  icons: Texture | null = null;
  glyphs: Texture | null = null;
  /** The advance of each glyph, css px, the glyph cell's width and height, css px, and the screen's pixels a css px the glyphs were drawn for. */
  advance = new Float32Array(ADVANCES);
  cell = [CELL_PX[0], CELL_PX[1]];
  private drawnFor = 0;
  private image: HTMLImageElement;
  private sheet = false;

  /** `loaded` is told when the icons' sheet has loaded, so the map draws again. */
  constructor(loaded: () => void) {
    this.image = Object.assign(new Image(), { src: 'animal-icons.png' });
    this.image.onload = () => { this.sheet = false; loaded(); };
  }

  /** Make what is missing for a screen of `d` device px a css px on `gpu` (a blank sheet till the icons load). */
  prepare(gpu: Gpu, d: number, animals: number): void {
    if (!this.icons) this.icons = this.blank(gpu);
    if (!this.sheet && this.image.complete && this.image.naturalWidth > 0) this.fillIcons(gpu, animals);
    if (!this.glyphs || this.drawnFor !== d) this.drawGlyphs(gpu, d);
  }

  private blank(gpu: Gpu): Texture {
    const t = gpu.texture('sign icons', 1, 1, 'rgba8unorm');
    gpu.write(t, new Uint8Array(4));
    return t;
  }

  /** The sheet into a texture of `animals` cells, each `SIGN_ICON_SIDE` texels, and its mip levels (each the one before it, halved). */
  private fillIcons(gpu: Gpu, animals: number): void {
    const w = animals * SIGN_ICON_SIDE, h = SIGN_ICON_SIDE;
    if (this.icons) gpu.drop(this.icons);
    const t = this.icons = gpu.texture('sign icons', w, h, 'rgba8unorm', 1, ICON_MIPS);
    let level = Object.assign(document.createElement('canvas'), { width: w, height: h });
    level.getContext('2d')!.drawImage(this.image, 0, 0, w, h);
    for (let k = 0; k < ICON_MIPS; k++) {
      const g = level.getContext('2d', { willReadFrequently: true })!;
      gpu.write(t, new Uint8Array(g.getImageData(0, 0, level.width, level.height).data.buffer), k);
      if (k === ICON_MIPS - 1) break;
      const half = Object.assign(document.createElement('canvas'), { width: Math.max(1, level.width >> 1), height: Math.max(1, level.height >> 1) });
      half.getContext('2d')!.drawImage(level, 0, 0, half.width, half.height);
      level = half;
    }
    this.sheet = true;
  }

  /** The glyphs, each in a cell of `CELL_PX` css px at `d` device px a css px: the glyph in red, the edge round it in green. */
  private drawGlyphs(gpu: Gpu, d: number): void {
    const cw = Math.round(CELL_PX[0] * d), ch = Math.round(CELL_PX[1] * d), w = cw * SIGN_GLYPHS;
    const paint = (stroke: boolean): Uint8ClampedArray => {
      const c = Object.assign(document.createElement('canvas'), { width: w, height: ch }), g = c.getContext('2d', { willReadFrequently: true })!;
      g.font = `700 ${WORD_PX * d}px system-ui, sans-serif`; g.textAlign = 'left'; g.textBaseline = 'middle';
      g.lineWidth = EDGE_PX * d; g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = '#fff';
      [...GLYPH_CHARS].forEach((s, k) => { if (stroke) g.strokeText(s, k * cw + GLYPH_PAD_PX * d, ch / 2); else g.fillText(s, k * cw + GLYPH_PAD_PX * d, ch / 2); });
      if (!stroke) [...GLYPH_CHARS].forEach((s, k) => { this.advance[k] = Math.round(g.measureText(s).width) / d; });
      return g.getImageData(0, 0, w, ch).data;
    };
    const fill = paint(false), edge = paint(true), texels = new Uint8Array(w * ch * 4);
    for (let i = 0; i < w * ch; i++) { texels[4 * i] = fill[4 * i + 3]; texels[4 * i + 1] = edge[4 * i + 3]; }
    if (this.glyphs) gpu.drop(this.glyphs);
    this.glyphs = gpu.texture('sign glyphs', w, ch, 'rgba8unorm');
    gpu.write(this.glyphs, texels);
    this.cell = [cw / d, ch / d];
    this.drawnFor = d;
  }
}
