// The look of a kind of taker, a rule from its genes alone (tape/src/herds.rs), as a tree's form is from its kind's
// genes (form.ts): one place chooses it, for every animal of the kind, whatever its size now. The length of its body
// comes from its mass (geometric likeness: a body's length grows as the cube root of its mass); its legs, neck and
// tail from the genes that say how it feeds and keeps warm; its colour from the kind it descends from, darkened by its
// coat. The one thing the page has no gene for is a hue: a kind keeps the one its starting kind's label draws.
import { clamp, smooth } from './earth';

/** What the page reads of a kind: the middle of the band of heights it searches, log10 m (`fauna::REACH`), the body
 * temperature it keeps, K (`KEEP`), the insulation of its coat, a share of the core's (`COAT`), and the starting kind it
 * descends from. */
export interface Kind { reach: number; keep: number; coat: number; root: number }
/** How a kind is drawn (web/shaders/lib/animal.wgsl `Kind`): its colour in linear light, how furred it is (0 bare skin to
 * 1 a full coat), and its legs', neck's and tail's lengths and its legs' splay, in body lengths. */
export interface Body { colour: [number, number, number]; fur: number; legs: number; neck: number; tail: number; splay: number }

/** The body length of an animal of 1 kg, m: a body's length is this times its mass in kg to the power 1/3 (an animal
 * of 70 kg is 1.6 m, of 4 kg 0.6 m, as the animals the numbers of the core's takers are fitted to). */
export const BODY_LENGTH_M = 0.4;
/** A kind is warm-bodied (a coat, ears, upright legs) as its body temperature runs from the first to the second, K: below
 * the first the body takes its ground's heat (bare skin, a long tail, legs held out to the side). */
const WARM_K = [275, 295];
/** The coat insulation (a share of the core's) at which a warm kind is fully furred. */
const COAT_FULL = 0.8;
/** A kind searches higher or lower: its reach gene (log10 m) from the first to the second lengthens its legs and neck
 * from their least to their most. */
const REACH_SPAN = [-1.0, 0.3];
/** The legs' length, body lengths: least (a creeper) to most (a stalker); the neck's. */
const LEGS = [0.1, 0.34];
const NECK = [0.01, 0.16];
/** The share of its legs' length a cold-bodied kind keeps (it creeps low). */
const LEGS_COLD_SHARE = 0.7;
/** The tail's length, body lengths, and how far the legs splay out, body lengths: of a cold-bodied kind and of a
 * warm-bodied. */
const TAIL = { cold: 0.5, warm: 0.12 };
const SPLAY = { cold: 0.2, warm: 0.0 };
/** The hue (degrees), saturation and lightness a kind's coat may take, from its starting kind's draw: earthy browns and
 * tans for the warm-bodied, olive and bark for the others; a thicker coat is darker. */
const WARM_COLOUR = { hue: [18, 48], sat: [0.3, 0.55], light: [0.22, 0.42] };
const COLD_COLOUR = { hue: [55, 95], sat: [0.2, 0.4], light: [0.2, 0.34] };
const COAT_DARKER = 0.25;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** A number 0..1 from a kind's label and a stream (a hash, so a kind keeps its draw). */
function kindDraw(root: number, stream: number): number {
  let x = (Math.imul(root + 1, 0x9e3779b1) ^ Math.imul(stream + 1, 0x85ebca77)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}
/** Linear light of a colour of hue `h` (degrees), saturation `s` and lightness `l`. */
function hslLinear(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : [0, c, x];
  return [r + m, g + m, b + m].map(v => Math.pow(clamp(v), 2.2)) as [number, number, number];
}

/** The body length of an animal of `kg` kg, m. */
export const lengthOf = (kg: number) => BODY_LENGTH_M * Math.cbrt(kg);

/** How kind `k` is drawn. */
export function bodyOf(k: Kind): Body {
  const warm = smooth(WARM_K[0], WARM_K[1], k.keep), reach = smooth(REACH_SPAN[0], REACH_SPAN[1], k.reach);
  const fur = warm * smooth(0, COAT_FULL, k.coat);
  const look = warm >= 0.5 ? WARM_COLOUR : COLD_COLOUR;
  const at = (r: number[], stream: number) => lerp(r[0], r[1], kindDraw(k.root, stream));
  const light = at(look.light, 3) * (1 - COAT_DARKER * smooth(0, COAT_FULL, k.coat) * warm);
  return {
    colour: hslLinear(at(look.hue, 1), at(look.sat, 2), light), fur,
    legs: lerp(LEGS[0], LEGS[1], reach) * lerp(LEGS_COLD_SHARE, 1, warm), neck: lerp(NECK[0], NECK[1], reach),
    tail: lerp(TAIL.cold, TAIL.warm, warm), splay: lerp(SPLAY.cold, SPLAY.warm, warm),
  };
}
