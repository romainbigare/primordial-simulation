// The colours the season works with on the plates, in the plates' own colour space (web/shaders/plates.wgsl, lib/season.wgsl). A plate stores a colour as the screen shows it: linear
// light encoded (draw.wgsl `srgb`) and painted (style.wgsl `painted`). The compose never leaves that space: the page works out, for each square of the map, the colours the compose needs
// there, here, in that space, and the compose reads them.
//
// A crown texel is leaf and bark (a leaf's green or orange, a twig's grey-brown). Bark's colour lies on one line through black, whatever the light (`BARK_DIR`); a leaf's colour lies off it. So
// how much of a texel is leaf is how far its colour lies off the bark line, over how far the colour of the square's leaves drawn lies off it (`leavesOf`): a length, so any leaf colour counts as
// leaf (green, orange, teal) and twigs and trunks count as none. All the leaves of a square change colour, fall and take snow as the square's kinds do together: the compose changes the leaf part of
// a texel, `m`, by `m (Ln - Ld)`, `Ld` the colour of the leaves drawn and `Ln` their colour now.
import { EXPOSURE, PAINT_CONTRAST, PAINT_LIFT, PAINT_SATURATE, STYLE } from './layout';
import type { Rgb } from './style';

/** The colour of the bark of the plants' sprites (linear): the mean of the texels of the tree sprites (web/textures/trees*.png) that are not leaf (tex.wgsl `LEAF_GREEN`), which is how the marks draw
 * bark: a sprite's own colour, not a kind's. */
const BARK_RGB: Rgb = [0.060, 0.051, 0.046];

/** The leaves' colour must lie this far off the bark line (a length in the plates' colour space) to be told from bark: none under the first, fully from the second. */
const OFF_LINE: [number, number] = [0.03, 0.08];

/** The luminance of a colour (style.wgsl `LUMA`). */
export const luma = (c: Rgb): number => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
const dot3 = (a: Rgb, b: Rgb): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const smoothBetween = (a: number, b: number, x: number): number => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };

/** The exact sRGB encoding of linear light `x` (the screen's share, 0..1), at the screen's exposure (draw.wgsl `srgb` is a fit within a fifth of a step of it). */
const encoded = (x: number): number => { const v = Math.min(Math.max(EXPOSURE * x, 0), 1); return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055; };

/** The colour of linear light `c` in the plates' colour space: encoded, then painted (style.wgsl `painted`). */
export function storedColour(c: Rgb): Rgb {
  const e = c.map(encoded) as Rgb, grey = luma(e);
  return e.map(v => {
    const saturated = grey + (v - grey) * (1 + PAINT_SATURATE * STYLE), contrasted = 0.5 + (saturated - 0.5) * (1 + PAINT_CONTRAST * STYLE);
    return contrasted + (1 - contrasted) * PAINT_LIFT * STYLE;
  }) as Rgb;
}

/** The bark line's direction in the plates' colour space (a unit vector): the compose measures how far a texel's colour lies off it (plates.wgsl `season_laid`). */
export const BARK_DIR: Rgb = (() => { const b = storedColour(BARK_RGB), n = Math.hypot(...b); return b.map(v => v / n) as Rgb; })();

/** How far colour `c` lies off the bark line: the length of what is left of it when its part along `BARK_DIR` is taken away. */
export function offBark(c: Rgb): number {
  const along = dot3(c, BARK_DIR);
  return Math.hypot(c[0] - along * BARK_DIR[0], c[1] - along * BARK_DIR[1], c[2] - along * BARK_DIR[2]);
}

/** What the compose reads of a square's crowns (plates.wgsl `SeasonNow`), in the plates' colour space: `off`, what a texel's distance off the bark line is multiplied by to read its leaf part (1 over the
 * leaves drawn's, none where they lie too near the line); `lit`, what a texel's luminance is multiplied by to read its light (1 over the luminance of the leaves drawn); `change`, the leaves' colour now less the
 * colour drawn; and `now`, the colour now. */
export interface Leaves { off: number; lit: number; change: Rgb; now: Rgb }

/** The leaves of a square drawn in the linear colour `drawn` and now of `now`: how a crown texel's leaf part is read, and how the leaves have changed. */
export function leavesOf(drawn: Rgb, now: Rgb): Leaves {
  const ld = storedColour(drawn), ln = storedColour(now), off = offBark(ld);
  return { off: off > 0 ? smoothBetween(OFF_LINE[0], OFF_LINE[1], off) / off : 0, lit: 1 / Math.max(luma(ld), 1e-4), change: ln.map((v, i) => v - ld[i]) as Rgb, now: ln };
}
