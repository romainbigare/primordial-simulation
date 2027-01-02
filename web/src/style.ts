// The Earth view's style for the plant cover (web/shaders/lib/style.wgsl holds the style of each pixel): the colours a
// kind of cover is drawn in, from the sward's yellow greens to the taller crowns' jade, turning with the season,
// and the design its plants are drawn with (the form of
// a tree's crown is form.ts's). Each is a function of the kind's numbers alone (view/src/stands.rs), so the same
// numbers always give the same look and a kind that evolves drifts smoothly from its parent. The marks near (cover.wgsl) and the field far away (cover_field.wgsl) draw the same colours
// (`seenFar`). Colours are worked in OKLab (Ottosson 2020), whose distances follow the eye's, and handed on as
// reflectances in linear light.
import { clamp, smooth } from './earth';
import { YEAR_MONTHS } from './data';
import { CONE, formOf, PALM, SHED_LEAF, TIERED } from './form';
import { TREE_M } from './layout';

export type Rgb = [number, number, number];

/** Current warm, wet, closed tall canopy opportunity; height is a stature proxy, not an age. */
const WET_FOREST_T = [285, 300], WET_FOREST_SOIL = [0.25, 0.75], WET_FOREST_HEIGHT = [3, 12], WET_FOREST_CLOSURE = [0.15, 0.65];
export function wetForestOpportunity(t: number, soil: number, height: number, closure: number): number {
  if (![t, soil, height, closure].every(Number.isFinite)) return 0;
  return smooth(WET_FOREST_T[0], WET_FOREST_T[1], t) * smooth(WET_FOREST_SOIL[0], WET_FOREST_SOIL[1], soil)
    * smooth(WET_FOREST_HEIGHT[0], WET_FOREST_HEIGHT[1], height) * smooth(WET_FOREST_CLOSURE[0], WET_FOREST_CLOSURE[1], closure);
}


/** The numbers of a kind its look reads (`Kind::row`): its capture area per kg in full leaf, log10 m²/kg; its walls' share; its
 * grown plants' walls' share (`grownWalls`); its moisture gene; its frost gene, K; its light capacity per m² of capture
 * area, log10 mol/m²/s; its activity; the share of it frozen this month; the share of its leaves it lost to the cold and
 * the season this month (`fell`); the share of its full leaves it holds now (`inLeaf`); the share of what it builds that
 * goes to seeds, its design (`DESIGN`), its ground's temperature and melting point in K, and the local autumn weight. */
export interface Leafy { leaf: number; wood: number; walls: number; moist: number; frost: number; pigment: number; act: number; frozen: number; fell: number; inLeaf: number; seed: number; design: number; t: number; melt: number; autumn: number; needleSite: number }

/** A kind's look this month: the colours its plants span (each plant takes a point between them by its own random
 * number), a reflectance each; the share of its full leaves it holds (the core's `inLeaf`: its plants stand bare at 0); and
 * its flowers: their colour and the share of its plants in flower (the sward draws a herb's). */
export interface KindLook { from: Rgb; to: Rgb; left: number; petal: Rgb; bloom: number }

/** The designs a kind's plants are drawn with: a tree's crown on its stem and a bush (cover.wgsl
 * `plant`), and a herb, drawn only as the sward of the ground (cover_sward.wgsl `sward`). */
export const DESIGN = { tree: 0, bush: 1, herb: 2 } as const;
/** A woody plant (its grown plants hold `BUSH_WOOD` of their dry mass as walls or more) this tall or taller, m, is a
 * tree, a lower one a bush (`treeFrom`). A soft plant (a palm, a tree fern, a giant herb) stands as plants from
 * `SOFT_STANDS_M`[0] m tall, all of it from [1] m, and is the sward below (`standsOf`); a kind's plants are soft as far
 * as its walls' share lies under `BUSH_WOOD`, each by its own draw over `SOFT_MIX` about it (`softShare`;
 * lib/models.wgsl `SOFT_WOOD`, `SOFT_MIX`, which pick its sprites; lib/plant.wgsl `TREE_M`). */
const BUSH_WOOD = 0.6, SOFT_MIX = 0.1;
const SOFT_STANDS_M = [2, 4];

// The palette of the greens: a kind's hue (OKLCH, degrees) from its leaves' thickness (thin leaves yellow-green, thick
// ones blue-green), its frost gene (tender kinds warmer) and its moisture gene (kinds of wet ground bluer); its
// lightness from its leaves (thin ones lighter) and its walls (woody kinds darker); its chroma less the drier the
// ground it is made for (the grey-green of dry country). Each is the middle value plus a slope times the number's
// departure from the starting cover's.
/** Hue at the starting cover's numbers, degrees, and its change per decade of capture area, per K of frost gene, per
 * decade of moisture gene. */
const HUE_MID = 148, HUE_PER_LEAF = -39, HUE_PER_FROST = -1.35, HUE_PER_MOIST = 47;
/** Leaf hues in degrees. Grass takes warmer light in clearings, and palm crowns keep more blue. */
const HUE_GREENS = [112, 165], SWARD_HUE = -12, EVERGREEN_HUE = 11;
/** Lightness at the starting cover's numbers, and its change per decade of capture area and per share of walls. */
const L_MID = 0.616, L_PER_LEAF = 0.108, L_PER_WOOD = -0.159;
/** Chroma at the starting cover's numbers, and its share lost per decade of moisture gene below theirs. */
const C_MID = 0.132, C_DRY = 0.38;
/** The starting cover's numbers (worldgen/src/life/kinds.rs `COVER_GENES`): capture area, log10 m²/kg; walls' share;
 * moisture gene; frost gene, K; seeds' share. */
const LEAF_0 = 0.4, WOOD_0 = 0.5, MOIST_0 = -0.3, FROST_0 = 258, SEED_0 = 0.1;
/** A herb is the ground's sward under the trees and bushes: its lightness is drawn toward `SWARD_L` (keeping this share
 * of its departure from it) and its chroma is this share of a plant's, so the ground does not outshine what stands on it
 * and the plants stand out on it by shape and shadow. */
const SWARD_L = 0.655, SWARD_L_KEEP = 0.43, SWARD_CHROMA = 0.82;
/** The physical leaf's lightness (kind_row.ts `foliage`) counts this much over that of a green leaf (`LEAF_PHYS`), so a
 * kind short of fuel still shows paler. */
const PHYSICAL_L = 0.3;
const LEAF_PHYS: Rgb = [0.05, 0.12, 0.04];

/** Autumn peaks in October (month 9 from January), shifted by half a year south of the equator.
 * Shorter days give little signal in the tropics. Latitude in degrees, month counted from zero. */
const AUTUMN_PEAK = 9, AUTUMN_RADIUS = 2, SEASONAL_LAT = 25;
export function autumnAt(month: number, latitude: number): number {
  const local = (month + (latitude < 0 ? YEAR_MONTHS / 2 : 0)) % YEAR_MONTHS;
  return smooth(AUTUMN_RADIUS, 0, Math.abs(local - AUTUMN_PEAK)) * smooth(0, SEASONAL_LAT, Math.abs(latitude));
}

/** A short-lived leaf begins to turn as the local ground cools from this far above freezing, K.
 * Actual shedding can bring the colour on earlier in autumn. */
const COOLING_K = [17, 5];
/** A kind that loses this share of its leaves in a month is fully turned; ground within `FROZEN_GROUND_K` over the melting
 * point of the frozen cover holds its liquid frozen, so a kind dormant there is dormant from the cold, not from drought. */
const FELL_TURNED = 0.25, FROZEN_GROUND_K = 1.5;
/** The turning colours (OKLCH: lightness, chroma, hue): yellow, orange, red, dormant brown, and straw. */
const YELLOW: Rgb = [0.78, 0.13, 92], ORANGE: Rgb = [0.66, 0.14, 58], RED: Rgb = [0.54, 0.15, 28], BARE: Rgb = [0.5, 0.06, 55], STRAW: Rgb = [0.8, 0.09, 88];
/** How far a kind turns from yellow through orange to red: from 0 to 1 as its light capacity per m² of capture area
 * (more pigment per area) rises from `RED_FROM` to `RED_TO`, log10 mol/m²/s; its plants spread `HUE_SPREAD` of it
 * either way. */
const RED_FROM = -5.32, RED_TO = -5.12, HUE_SPREAD = 0.3;
/** The stages of the turn: green to a pale form of its deepest colour by `TO_PALE` (this share of the way from
 * yellow to it), to its deepest by `TO_DEEP`, to dormant brown by `TO_BARE`. */
const TO_PALE = 0.25, PALE = 0.4, TO_DEEP = 0.45, TO_BARE = 0.8;
/** A kind dry this far into its dormancy has gone straw; past it, brown. */
const TO_STRAW = 0.5;
/** Weathered straw is this far from straw towards dormant brown. */
const WEATHERED = 0.35;
/** One plant turns at its own time: the plants of a kind span this much of the turn either way of its stage, once the
 * stage is twice this far in. */
const TURN_SPREAD = 0.2;
/** A kind that keeps its leaves keeps them green through the cold and the drought: darker by up to this share of its
 * lightness in the cold, and duller by up to this share of its chroma in the drought. */
const KEPT_DARK = 0.25, KEPT_DULL = 0.4;

// Flowers: a herb in its active season flowers as much as it puts into seeds; the flowers' colour turns round the hue
// circle with its seed share and its moisture gene.
/** The share of plants in flower per share of what is built that goes to seeds, at most 1. */
const BLOOM_PER_SEED = 2.5;
/** The flowers' place on their palette (0..1, round) at the starting cover, and its change per share of seeds and per
 * decade of moisture gene. */
const PETAL_0 = 0.15, PETAL_PER_SEED = 2.2, PETAL_PER_MOIST = 0.8;
/** The flowers' palette (OKLCH), round: white, yellow, orange, red, pink, purple, blue. */
const PETALS: Rgb[] = [[0.96, 0.02, 100], [0.9, 0.17, 95], [0.78, 0.17, 60], [0.64, 0.2, 25], [0.78, 0.14, 350], [0.62, 0.16, 310], [0.7, 0.13, 260]];

const lerp3 = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Linear sRGB `c` in OKLab (Ottosson 2020). */
function oklab(c: Rgb): Rgb {
  const l = Math.cbrt(0.4122214708 * c[0] + 0.5363325363 * c[1] + 0.0514459929 * c[2]);
  const m = Math.cbrt(0.2119034982 * c[0] + 0.6806995451 * c[1] + 0.1073969566 * c[2]);
  const s = Math.cbrt(0.0883024619 * c[0] + 0.2817188376 * c[1] + 0.6299787005 * c[2]);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
/** OKLab `p` in linear sRGB, held within 0..1. */
function linear(p: Rgb): Rgb {
  const l = (p[0] + 0.3963377774 * p[1] + 0.2158037573 * p[2]) ** 3;
  const m = (p[0] - 0.1055613458 * p[1] - 0.0638541728 * p[2]) ** 3;
  const s = (p[0] - 0.0894841775 * p[1] - 1.291485548 * p[2]) ** 3;
  return [clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)];
}
/** OKLCH (lightness, chroma, hue in degrees) in OKLab. */
const fromLch = (c: Rgb): Rgb => [c[0], c[1] * Math.cos((c[2] * Math.PI) / 180), c[1] * Math.sin((c[2] * Math.PI) / 180)];
/** The fixed colours in OKLab (`fromLch`), and the green leaf's lightness (`oklab`), found once: a frame finds the
 * look of every kind of every square from them. */
const YELLOW_LAB = fromLch(YELLOW), BARE_LAB = fromLch(BARE), STRAW_LAB = fromLch(STRAW), PETALS_LAB = PETALS.map(fromLch), LEAF_PHYS_L = oklab(LEAF_PHYS)[0];

/** The dormant brown (linear): what a crown shows where its leaves fell and no snow lies under it, as the compose lays it
 * (web/shaders/plates.wgsl `seasoned`). */
export const BARE_RGB: Rgb = linear(BARE_LAB);

/** The design of the standing plants of a kind whose plants stand `height` m tall and whose walls gene is `walls`
 * (log10 kg of walls per kg of matter, the core's `WALLS`): a tree from the height its plants are trees from
 * (`treeFrom`), a bush below (so a young stand of a woody kind is drawn as young woody plants, never as meadow). */
export function designOf(height: number, walls: number): number {
  return height >= treeFrom(walls) ? DESIGN.tree : DESIGN.bush;
}

/** The share of the plants of a kind whose grown plants' walls' share is `grown` (`grownWalls`) that are soft: each
 * plant is soft where its kind's share lies under `BUSH_WOOD` moved by its own draw up to half of `SOFT_MIX` either
 * way (lib/plant.wgsl `under_edge`), so the share passes from all to none over that band. */
export function softShare(grown: number): number {
  return clamp((BUSH_WOOD - grown) / SOFT_MIX + 0.5);
}

/** The height from which the plants of a kind whose walls gene is `walls` are drawn as trees, m, over its plants: a
 * woody plant (its grown plants hold `BUSH_WOOD` of their dry mass as walls or more; laws.md 3: a plant's share of
 * walls nears the gene as it grows) from `TREE_M`, a soft one (a palm, a tree fern or a giant herb: models.wgsl
 * `model_set`) from its first height (`softShare`). Each plant takes its design by its own height and draw
 * (lib/mark.wgsl `plant_of`), so a kind passes from bushes to trees plant by plant as it grows or its walls change. */
export function treeFrom(walls: number): number {
  return TREE_M * (1 - softShare(grownWalls(walls)));
}

/** The share of a kind whose plants stand `height` m tall and whose walls gene is `walls` that stands as plants (marks,
 * of design `designOf`); the rest is the sward. Its woody plants stand whole; its soft ones (`softShare`) come in over
 * `SOFT_STANDS_M` as they grow. */
export function standsOf(height: number, walls: number): number {
  return 1 - softShare(grownWalls(walls)) * (1 - smooth(SOFT_STANDS_M[0], SOFT_STANDS_M[1], height));
}

/** The shares of kind `k` drawn as needle crowns and as evergreen plants: of the tree design, the soft plants (a palm, a tree fern, a
 * giant herb: `softShare` of its grown plants' walls, as its sprites are picked) and, of the rest, the woody trees of a
 * palm crown (form.ts `formOf`, as surely as it leads: models.wgsl `model_set`). Such plants keep their leaves and their
 * colour all year (the owner's rule). A dry kind's tree at water drawn as a palm (an oasis) takes its kind's look: the look
 * is of a kind, not of a plant. */
function crownShares(k: Leafy): { needle: number; evergreen: number } {
  if (k.design !== DESIGN.tree) return { needle: 0, evergreen: 0 };
  const soft = softShare(k.walls), form = formOf(k);
  return {
    needle: (form.form === CONE || form.form === TIERED) ? form.sure * (1 - soft) : 0,
    evergreen: soft + (1 - soft) * (form.form === PALM ? form.sure : 0),
  };
}

/** The share of a grown plant's dry mass that is walls, of a kind whose walls gene is `walls` (log10 kg of walls per kg
 * of matter): 10^walls kg of walls a kg of matter. */
export function grownWalls(walls: number): number {
  return 10 ** walls / (1 + 10 ** walls);
}

/** Needle crowns are darker, less bright and cooler than broad crowns of the same leaf. */
const NEEDLE_L = 0.88, NEEDLE_CHROMA = 0.77, NEEDLE_HUE = 9;
/** Needle colour strengthens toward high latitudes and high ground, above the sea. */
export function needleSite(latitude: number, aboveSea: number): number {
  return Math.max(smooth(50, 65, Math.abs(latitude)), smooth(900, 1800, aboveSea));
}
/** The green of kind `k` (OKLab), its lightness drawn in part from its physical leaf `phys` (linear); a herb's as the
 * sward's (`SWARD_L`). */
function green(k: Leafy, phys: Rgb, needle: number, evergreen: number): Rgb {
  const sward = k.design === DESIGN.herb;
  const base = HUE_MID + HUE_PER_LEAF * (k.leaf - LEAF_0) + HUE_PER_FROST * (k.frost - FROST_0) + HUE_PER_MOIST * (k.moist - MOIST_0);
  const shift = sward ? SWARD_HUE : NEEDLE_HUE * needle + EVERGREEN_HUE * evergreen;
  const hue = Math.min(Math.max(base + shift, HUE_GREENS[0]), HUE_GREENS[1]);
  const lightness = L_MID + L_PER_LEAF * (k.leaf - LEAF_0) + L_PER_WOOD * (k.wood - WOOD_0) + PHYSICAL_L * (oklab(phys)[0] - LEAF_PHYS_L);
  const chroma = C_MID * clamp(1 - C_DRY * Math.max(MOIST_0 - k.moist, 0));
  return fromLch([sward ? SWARD_L + SWARD_L_KEEP * (lightness - SWARD_L) : lightness * (1 - (1 - NEEDLE_L) * needle), sward ? SWARD_CHROMA * chroma : chroma * (1 - (1 - NEEDLE_CHROMA) * needle), hue]);
}

/** The deepest colour of the turn (OKLCH) of a kind reaching `reach` of the way from yellow through orange to red. */
function deepest(reach: number): Rgb {
  const r = clamp(reach);
  return r < 0.5 ? lerp3(YELLOW, ORANGE, 2 * r) : lerp3(ORANGE, RED, 2 * r - 1);
}

/** Colour (OKLab) at stage `s` of the turn (0 green .. 1 dormant) from green `g`, reaching `reach` (`deepest`): through a
 * pale form of its deepest colour to it, then to dormant brown. */
function turned(g: Rgb, s: number, reach: number): Rgb {
  const deep = fromLch(deepest(reach)), pale = lerp3(YELLOW_LAB, deep, PALE);
  return s < TO_PALE ? lerp3(g, pale, s / TO_PALE) : s < TO_DEEP ? lerp3(pale, deep, (s - TO_PALE) / (TO_DEEP - TO_PALE))
    : lerp3(deep, BARE_LAB, Math.min((s - TO_DEEP) / (TO_BARE - TO_DEEP), 1));
}

/** A herb cures as it dries. A woody plant keeps its leaves green outside local autumn,
 * darker in frost and duller in drought. The core supplies its actual leaf cover all year. */
export function kindLook(k: Leafy, phys: Rgb): KindLook {
  const shares = crownShares(k), g = green(k, phys, shares.needle * k.needleSite, shares.evergreen), frozenGround = smooth(k.melt + FROZEN_GROUND_K, k.melt, k.t);
  const herb = k.design === DESIGN.herb, seasons = 1 - shares.evergreen;
  const cold = seasons * Math.max((1 - k.act) * frozenGround, k.frozen);
  const drought = seasons * (1 - k.act) * (1 - frozenGround);
  const shortLived = smooth(SHED_LEAF[0], SHED_LEAF[1], k.leaf);
  const cooling = smooth(COOLING_K[0], COOLING_K[1], k.t - k.melt);
  const turn = k.autumn * seasons * Math.max(shortLived * cooling, smooth(0, FELL_TURNED, k.fell));
  const stage = herb ? cold : TO_DEEP * turn;
  const reach = smooth(RED_FROM, RED_TO, k.pigment), spread = TURN_SPREAD * smooth(0, 2 * TURN_SPREAD, stage);
  const kept: Rgb = [g[0] * (1 - KEPT_DARK * clamp(cold)), g[1] * (1 - KEPT_DULL * drought), g[2] * (1 - KEPT_DULL * drought)];
  const at = (s: number, r: number) => {
    if (!herb) return linear(turn > 0 ? lerp3(kept, turned(g, clamp(s), r), turn) : kept);
    const straw = lerp3(turned(g, clamp(s), r), STRAW_LAB, smooth(0, TO_STRAW, drought));
    return linear(lerp3(straw, BARE_LAB, smooth(TO_STRAW, 1, drought)));
  };
  const place = PETAL_0 + PETAL_PER_SEED * (k.seed - SEED_0) + PETAL_PER_MOIST * (k.moist - MOIST_0);
  const x = (((place % 1) + 1) % 1) * PETALS.length, i = Math.floor(x);
  return {
    from: at(stage - spread, reach - HUE_SPREAD), to: at(stage + spread, reach + HUE_SPREAD), left: k.inLeaf,
    petal: linear(lerp3(PETALS_LAB[i], PETALS_LAB[(i + 1) % PETALS.length], x - i)),
    bloom: clamp(BLOOM_PER_SEED * k.seed) * (1 - Math.max(cold, drought)),
  };
}

/** Each plant of a kind takes its own colour between the kind's two (`KindLook`) and its own tone, up to this share
 * lighter or darker (web/shaders/lib/style.wgsl `TONE_JITTER`). */
const TONE_SPREAD = 0.2;
/** The colours between the kind's two and the tones that the field's mean is taken over. */
const SEEN_COLOURS = 5, SEEN_TONES = 3;

/** Linear light `x` as the screen's share of full scale (IEC 61966-2-1, as web/shaders/lib/draw.wgsl `srgb`). */
export const toScreen = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);

/** The colour of cured straw standing (the mean of a straw and a weathered straw), as the field far away draws it:
 * found once. */
let straw: Rgb | null = null;
export function strawSeen(): Rgb {
  if (straw) return straw;
  const s = linear(STRAW_LAB);
  return (straw = seenFar({ from: s, to: linear(lerp3(STRAW_LAB, BARE_LAB, WEATHERED)), left: 1, petal: s, bloom: 0 }));
}

/** The mean colour of a kind of look `l` as the field far away draws it: the mean of its plants' colours in light, which is
 * what the eye takes of plants too small to tell apart (a pixel of many plants is the light of them all). */
export function seenFar(l: KindLook): Rgb {
  const sum: Rgb = [0, 0, 0];
  for (let i = 0; i < SEEN_COLOURS; i++) {
    const c = lerp3(l.from, l.to, (i + 0.5) / SEEN_COLOURS);
    for (let j = 0; j < SEEN_TONES; j++) {
      const tone = 1 + TONE_SPREAD * ((2 * (j + 0.5)) / SEEN_TONES - 1);
      for (let q = 0; q < 3; q++) sum[q] += Math.min(c[q] * tone, 1);
    }
  }
  return sum.map(v => v / (SEEN_COLOURS * SEEN_TONES)) as Rgb;
}
