// The colours the season works with on the plates, in the plates' own colour space (web/shaders/plates.wgsl, lib/season.wgsl). A plate stores a colour as the screen shows it: linear
// light encoded (draw.wgsl `srgb`) and painted (style.wgsl `painted`). The compose never leaves that space: the page works out, for each square of the map, the colours the compose needs
// there, here, in that space, and the compose reads them.
//
// A texel of a crown is leaf and bark (a leaf's green and a twig's brown). Per square the page knows the bark's colour `B` and the leaves' colour the version drew `Ld`, and models a crown texel's
// colour `c` as a mix of the two, lit: c = l B + m (Ld - B), `l` the light, `m` the light on the leaves (`m` = `l` where the texel is all leaf, 0 where it is all bark). That is linear unmixing of
// two endmembers (Adams and others 1986): `unmixing` gives the row that reads `m` from `c` (the least squares of the 2 x 3 system). The compose changes the leaves by `m (Ln - Ld)`, `Ln` the colour
// they have now, so bark (m = 0) keeps its colour and a leaf of the drawn colour becomes the new colour, lit as it was.
import { EXPOSURE, PAINT_CONTRAST, PAINT_LIFT, PAINT_SATURATE, STYLE } from './layout';
import type { Rgb } from './style';

/** The colour of the bark of the plants' sprites (linear): the mean of the texels of the tree sprites (web/textures/trees*.png) that are not leaf (tex.wgsl `LEAF_GREEN`), which is how the marks draw
 * bark: a sprite's own colour, not a kind's. */
export const BARK_RGB: Rgb = [0.060, 0.051, 0.046];

/** The least `sin²` of the angle between the bark's colour and the leaves' colour change from which a leaf is told from bark, and the `sin²` from which it is fully: a leaf colour in the bark's
 * direction (dormant brown) cannot be told from bark by its colour, and the row fades to none towards it (`unmixing`). */
const TOLD_APART: [number, number] = [0.01, 0.04];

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

/** What the compose reads of a square's crowns (plates.wgsl `SeasonNow`), in the plates' colour space: `unmix`, the row that reads the light on a texel's leaves from its colour; `lit`, what
 * a texel's luminance is multiplied by to read its light (1 over the luminance of the leaves drawn); `change`, the leaves' colour now less the colour drawn; and `now`, the colour now. */
export interface Leaves { unmix: Rgb; lit: number; change: Rgb; now: Rgb }

/** The leaves of a square drawn in the linear colour `drawn` and now of `now`, over bark of the linear colour `bark`: the unmixing row of the crowns' texels, and how the leaves have changed. */
export function leavesOf(drawn: Rgb, now: Rgb, bark: Rgb = BARK_RGB): Leaves {
  const b = storedColour(bark), ld = storedColour(drawn), ln = storedColour(now), e = ld.map((v, i) => v - b[i]) as Rgb;
  const bb = dot3(b, b), ee = dot3(e, e), be = dot3(b, e), det = bb * ee - be * be;
  // The row that reads m: (BB E - BE B) / det, the second row of the pseudo-inverse of [B E]; none where the two colours point the same way.
  const told = det > 0 ? smoothBetween(TOLD_APART[0], TOLD_APART[1], det / (bb * ee)) : 0;
  const unmix = (told > 0 ? e.map((v, i) => told * (bb * v - be * b[i]) / det) : [0, 0, 0]) as Rgb;
  return { unmix, lit: 1 / Math.max(luma(ld), 1e-4), change: ln.map((v, i) => v - ld[i]) as Rgb, now: ln };
}
