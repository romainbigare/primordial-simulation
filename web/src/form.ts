// The form of a tree's crown in the Earth view (web/shaders/lib/models.wgsl draws each): a rule from its kind's genes
// alone (view/src/stands.rs), never its plants' size, which grows with their age (the owner's rule; their size picks only
// the stage of a form's sprites, models.wgsl `model_set`), the one place the form is chosen, for the marks near (cover.wgsl) and the stands far
// away alike. Each form scores the numbers that favour it, the departure of each from a middle over a span; the best
// score wins, as surely as it leads the next (`FORM_SURE`): that share of the kind's trees stand in the form, each by
// its own draw, the rest round, so a kind that evolves across a border passes through the round crown plant by plant
// and never jumps from one form to another.
import { clamp, smooth } from './earth';

/** The genes of a kind its form reads: its capture area per kg, log10 m²/kg; its frost gene, K; its moisture gene; and
 * the share of what it builds that goes to seeds. */
export interface Shape { leaf: number; frost: number; moist: number; seed: number }
/** A form (0 round, 1 cone, 2 column, 3 umbrella, 4 tiered, 5 lobed, 6 palm: models.wgsl `model_set`) and how surely it is drawn
 * (0: as round .. 1: fully itself); how dry the ground its kind is made for, 0..1 (its moisture gene from the middle
 * of dry ground's to a span under it): the drawing picks a dry land's plant for a dry kind (models.wgsl); how wet,
 * 0..1 (its moisture gene from the middle of wet ground's to a span over it): a tree of wet ground stands on a flared
 * foot (models.wgsl `flared_foot`), or, where its kind stands in liquid, is a swamp tree (models.wgsl `model_set`); and how tender to frost the kind is, 0..1 (`TENDER_SPANS`): only a tender kind's
 * soft plants are drawn as ferns, cabbage trees or cycads, its hardy ones' as bamboos (models.wgsl), and a dry kind's tree that wades
 * is a palm (an oasis); and how much the kind sheds its leaves, 0..1 (`SHED_LEAF`: thin leaves are short-lived): its
 * column-crowned trees, the seedy pioneers, are birches as much as it sheds, else poplars. A kind is never both dry and
 * wet (their middles part). */
export interface Form { form: number; sure: number; dry: number; wet: number; tender: number; sheds: number }

/** The index of the palm form (`Form.form`). */
export const PALM = 6;
/** The needle-leaved crown forms (`Form.form`). */
export const CONE = 1, TIERED = 4;

/** A woody kind sheds as its capture area per kg rises from the first to the second, log10 m²/kg (thin leaves are
 * short-lived, and a short-lived leaf is shed in the season that cannot pay for it: Kikuzawa 1991; Wright and others
 * 2004). */
export const SHED_LEAF = [0.05, 0.2];

/** The middle and the span of each gene a form reads: thin leaves (capture area per kg, log10 m²/kg); tender or hardy
 * (frost gene, K); wet ground (moisture gene over the middle); dry ground (moisture gene under the middle); seedy (seeds'
 * share). The middles lie between the starting trees' (worldgen life kinds: thick-leaved 0 and thin-leaved 0.15, the tree's
 * moisture gene -0.3 and the wet ground's -0.05, seeds 0.05), the spans are about the spread of an evolved kind about
 * its own mean (sd 0.06 to 0.09 of the capture area, 0.015 of the seeds' share), measured by the trees' cover on the
 * islands of seeds 1 and 2 (bands 20..65) and of seed 1 (bands 15..35 and 45..65) after 20 and 40 years: a kind's own
 * plants then fall on both sides of a border between forms. The frost gene's middle parts the tender from the hardy:
 * the evolved trees stand in two groups, near 243 K (temperate and boreal hardiness) and over 262 K (the frost-tender
 * trees, hurt by −8 to −12 °C: palms, laurels, tropical trees; Sakai and Larcher 1987, from memory), a span over 4 K
 * of the middle is fully tender. */
const BY_LEAF = [0.075, 0.08], BY_FROST = [260, 4], BY_WET = [-0.2, 0.15], BY_DRY = [-0.3, 0.2], BY_SEED = [0.05, 0.015];
/** A gene counts in a score as far as this many spans from its middle, no farther: one gene far out does not outvote all
 * the others. */
const SPANS_MOST = 1.5;
/** The weights of each form's score (in the order of `Form`): a constant, then thin, tender, hardy, wet, dry, seedy. The
 * frost gene parts the forms of tender kinds (umbrella, palm) from those of hardy ones (cone, tiered, column) as the
 * moisture gene parts wet from dry: tender and hardy are its departure over and under its middle, apart, and each counts
 * no farther than `SPANS_MOST` (254 K and 266 K), so a kind far hardier than that is no more a needle tree than one at it. Among the hardy kinds, and among the
 * tender, the leaves, the ground and the seeds choose, as in real forests: the cold-temperate forests hold broad
 * deciduous trees (oak, beech, maple), willows and alders on wet ground, spruces and firs, pines on dry ground and
 * pioneer birches and poplars (Ellenberg 1988, from memory). */
const FORM_SCORES: number[][] = [
  // Round: a broad crown (an oak, a beech, a maple; a laurel, a live oak, a tropical tree) is what a tree grows without a
  // stronger cause, tender or hardy, of thin leaves or, where it is not hardy, of thick evergreen ones; the main crown of
  // tender kinds.
  [0.6, 0.2, 0.7, 0, 0, 0, 0],
  // Cone (a spruce, a fir): thick long-lived evergreen leaves of a kind hardy to hard frost (spruces and firs stand −40 °C,
  // the evergreen broad-leaved trees not −15 °C: Sakai and Larcher 1987, from memory), on ground not dry; a narrow cone
  // sheds snow and takes the low sun. Of a fully hardy kind, leaves thicker than the middle make a cone, thinner a broad
  // crown.
  [-2.4, -1.2, -1, 2, 0, -1, 0],
  // Column (a birch, a poplar): a kind that puts much into seeds races upward as a pioneer of open ground, narrow; the
  // pioneers of frost-free gaps are soft or broad, not columns.
  [0.05, 0.3, -1, 0, 0, 0, 1.5],
  // Umbrella (a flat-topped tree of dry country, an acacia, a baobab): a tender kind of dry ground spreads its crown flat
  // over its own roots, in the savannas of warm dry country (Scholes and Archer 1997).
  [-0.6, 0, 1, 0, 0, 2, 0],
  // Tiered (a pine): dry ground, held in open layers over a tall bare stem that pass light down (Horn 1971), of hardy
  // kinds and of the Mediterranean's mild frost: a dry kind is a pine to about 263.5 K, an umbrella over it.
  [-0.05, 0, -0.5, 0.5, -1, 2.5, 0],
  // Lobed (a willow, an alder, a fig): thin leaves on wet ground, fast shoots in loose clumps. A hardy kind of the wet
  // ground's moisture gene (about -0.05) with leaves of its thickness is lobed, a little drier or thicker round; a
  // tender one mostly round (the broad crowns of the wet tropics).
  [-0.4, 0.5, 0.3, 0, 1, 0, 0],
  // Palm: a kind tender to frost, not thin-leaved, on ground not wet (a wet tropical shade is broad crowns and, where
  // soft, ferns). Palms are limited by cold (Kreft and others 2006, Eiserhardt and others 2011): most are killed by −2 to
  // −8 °C and only a few, such as Trachycarpus, stand −15 °C (from memory). A kind of middle leaves turns from round to
  // palm from about 264.5 K (−8.5 °C) and is fully one from 266 K (−7 °C); thick leaves bring the border down to about
  // 263 K (−10 °C), thin leaves keep it round. Palms keep thick evergreen leaves on an unbranched crown and are a clear
  // minority of the trees of the warm frost-free humid lowlands (ter Steege and others 2013). Wet ground costs a little,
  // dry ground more (palms of dry country stand at water, the umbrella is the tender dry-ground tree). A dry kind's tree
  // is a palm only at water (models.wgsl `model_set`).
  [-0.8, -0.1, 2, 0, -0.1, -1, 0],
];
/** A form leading the next by this much of a score or more is drawn fully as itself. */
const FORM_SURE = 0.5;
/** A kind is tender to frost as its frost gene lies over its middle (`BY_FROST`): none of it this many spans under, all
 * of it as many over. */
const TENDER_SPANS = 1;

const departure = (x: number, [mid, span]: number[]) => clamp((x - mid) / span, -SPANS_MOST, SPANS_MOST);

/** The form of a tree of kind `k`. */
export function formOf(k: Shape): Form {
  const wet = Math.max(departure(k.moist, BY_WET), 0), dry = Math.max(-departure(k.moist, BY_DRY), 0), tender = departure(k.frost, BY_FROST);
  const x = [1, departure(k.leaf, BY_LEAF), Math.max(tender, 0), Math.max(-tender, 0), wet, dry, departure(k.seed, BY_SEED)];
  const score = FORM_SCORES.map(w => w.reduce((s, v, i) => s + v * x[i], 0));
  const best = score.indexOf(Math.max(...score)), next = Math.max(...score.filter((_, i) => i !== best));
  return { form: best, sure: smooth(0, FORM_SURE, score[best] - next), dry: smooth(0, 1, dry), wet: smooth(0, 1, wet), tender: smooth(-TENDER_SPANS, TENDER_SPANS, tender), sheds: smooth(SHED_LEAF[0], SHED_LEAF[1], k.leaf) };
}
