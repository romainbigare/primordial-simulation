// The marks' three lattices (textures.ts, web/shaders/lib/mark.wgsl): their cells, how far a mark reaches, which plants
// each stands, and how a kind's groups of plants are set out on them as marks.
import { clamp } from './earth';
import { K } from './kind_row';
import { CLOSED_MOST, CROWN_FIRST_PX, COVER_LATTICES, STAND, STANDS } from './layout';

/** The side of a cell of each lattice of marks, m: one mark a cell at most. A mark reaches at most `REACH` cells from its
 * cell, so it is drawn at most twice that many sides across; a kind is drawn on the lattices whose side is nearest its
 * crown's width (on a log scale), so the three hold every bush and tree from 5 cm to 10 m across. Wider crowns draw at the reach
 * limit. Herbs have no marks: they are the ground's sward (cover_sward.wgsl `sward`). */
export const LATTICES = [0.1, 0.5, 2.5];
if (LATTICES.length !== COVER_LATTICES) throw new Error(`the page has ${LATTICES.length} lattices of marks, the layout ${COVER_LATTICES} (web/shade/src/layout.rs)`);
/** Of each lattice, the cells a mark reaches from its own (cover.wgsl looks that many cells each way about a pixel): the
 * trees' two, so a crown up to four sides across stands among the small ones of its lattice. */
export const REACH = [1, 1, 2];
/** The cells a felled trunk of the trees' lattice reaches from its foot, where a blast felled trees (lib/snag.wgsl `felled_of`): a trunk lies as long as its tree stood, so up to this many cells of the trees' lattice (cells.wgsl `reach_of`). */
export const FELL_REACH = 15;
/** A mark's box counts its extents in steps of its cell's side over this, six bits each (lib/cells.wgsl `box_steps`): where trunks lie felled the trees' lattice counts only so many that `FELL_REACH` cells fit. */
export const BOX_STEPS = 12, BOX_STEPS_FELLED = 4;
/** The rows south of a pixel
 * looked at, past those its marks reach, reach its tallest plant, but no more than `ROWS_MOST` (each row costs a pixel
 * a look at marks for each cell across, textures.ts), so lattice l stands a plant up to (`ROWS_MOST` + `REACH`[l]) of
 * its sides over `STAND` tall (`shareOn`). */
export const ROWS_MOST = 3;
/** The farthest a standing plant draws (crown, lean and shadow) from its foot, m: aside and south the cells a mark of the trees' lattice reaches, north as many and the rows looked at past them (lib/mark_plant.wgsl `mark_box` and mark_dead.wgsl `dead_box` hold each box within these). */
export const PLANT_ASIDE_M = REACH[STANDS] * LATTICES[STANDS], PLANT_NORTH_M = (REACH[STANDS] + ROWS_MOST) * LATTICES[STANDS];
/** The rectangle (west, north, east, south, m) in which the picture changes where the plants whose feet lie within `r` m of the rectangle `x0`, `y0`, `x1`, `y1` change: aside and south `PLANT_ASIDE_M`, north `PLANT_NORTH_M`. */
export const plantRect = (x0: number, y0: number, x1: number, y1: number, r: number): [number, number, number, number] =>
  [x0 - r - PLANT_ASIDE_M, y0 - r - PLANT_NORTH_M, x1 + r + PLANT_ASIDE_M, y1 + r + PLANT_ASIDE_M];
/** The cells a pixel looks at about its own along each axis on lattice `l` (lib/cells.wgsl `margin`): the farthest a mark reaches, `REACH`, and on the trees' lattice where trunks lie felled `FELL_REACH`. */
export const markMargin = (l: number, felled: boolean) => (l === STANDS && felled ? FELL_REACH : REACH[l]);
/** The margin a group reserves for gaps in the sprites' foliage, as a multiple of its crown width.
 * A single large tree can use the whole reach. The shader fits each group by the measured fill of
 * its chosen sprite (models.wgsl `fit_sprite`). */
const SPRITE_WIDER = 1.6;
/** A bush's mark is a clump of its plants this many times as wide as one, so its lobes read at a 10 m scale bar. */
const BUSH_GROW = 2.5;
/** A plant's size differs from its place on its kind's sizes by up to this share either way (lib/mark_kinds.wgsl `SIZES`). */
export const SIZE_SPREAD = 0.3;

/** How many plants across a mark of a group of plants `height` m tall is, of a kind whose plants are trees from `from`
 * m (style.ts `treeFrom`): `BUSH_GROW` as far as its marks are bushes, each mark by its own size (`SIZE_SPREAD`), so the
 * group's marks change their width smoothly as they pass from bushes to trees. */
function clumpOf(height: number, from: number): number {
  const trees = clamp((1 + SIZE_SPREAD - from / Math.max(height, 1e-9)) / (2 * SIZE_SPREAD));
  return BUSH_GROW + (1 - BUSH_GROW) * trees;
}

/** The logarithms of the lattices' sides (`shareByWidth`). */
const LOG_LATTICES = LATTICES.map(Math.log);
/** The share of a kind of crown width `w`, m, drawn on lattice `l` by its width: between the two lattices whose sides
 * lie either side of it, by where it lies between them on a log scale; all on the first below it and on the last above
 * it. */
function shareByWidth(w: number, l: number): number {
  const x = Math.log(Math.max(w, 1e-6)), at = LOG_LATTICES;
  const below = l > 0 ? clamp((x - at[l - 1]) / (at[l] - at[l - 1])) : 1, above = l < at.length - 1 ? clamp((at[l + 1] - x) / (at[l + 1] - at[l])) : 1;
  return Math.min(below, above);
}

/** A lattice too small for the tallest plants hands them up over a band of heights: from this share of the height it
 * stands on (`standsOn`). */
const HANDS_UP_FROM = 0.6;

/** The share of plants `h` m tall that lattice `l` may stand: all up to `HANDS_UP_FROM` of the height it stands
 * (`STAND`, `ROWS_MOST`), none from that height on, between on a log scale, so the plants of a growing stand move up a
 * share a year, the tallest first; the last stands all. */
function standsOn(h: number, l: number): number {
  if (l === LATTICES.length - 1) return 1;
  const most = ((ROWS_MOST + REACH[l]) * LATTICES[l]) / STAND;
  return clamp(Math.log(most / Math.max(h, 1e-9)) / -Math.log(HANDS_UP_FROM));
}

/** The share of a kind of crown width `w`, m, and height `h`, m, drawn on lattice `l`: by its width (`shareByWidth`),
 * of what the smaller lattices do not stand at its height (`standsOn`), so a tall plant of a narrow crown stands as tall
 * as it is and a growing plant moves up over a band of heights. */
function shareOn(w: number, h: number, l: number): number {
  let passed = 0;
  for (let m = 0; m < l; m++) passed = (passed + shareByWidth(w, m)) * (1 - standsOn(h, m));
  return (passed + shareByWidth(w, l)) * standsOn(h, l);
}

/** Width used only to bring individual crowns into view. A plate and the one cell it needs on either
 * side fit a tree tile when its texel spans at most one lattice cell (tree-tiles.ts). A large tree
 * keeps its full drawing width once visible. The field and the marks use this same transition. */
export function detailWidth(l: number, width: number): number {
  return Math.min(width, CROWN_FIRST_PX * LATTICES[l]);
}

/** Share of cells holding a mark, its width in m, and the ground under crowns and under leaves in full leaf. */
export interface MarksOn { chance: number; width: number; covers: number; closes: number }

/** Each group's crowns hold a share of the rooted ground. Of that share its leaves intercept `K.crown`.
 * Random marks overlap, so closing a fraction f requires their leaf silhouettes to sum to -ln(1-f) per m².
 * Widen each mark by the square root of that area ratio, within the reach of its lattice. Split the area
 * among lattices before taking the union, so a group crossing a size boundary keeps its canopy.
 * A mark can stand for a clump, but never draw more marks than plants or more than one per cell. */
export function marksOf(groups: Float32Array[], l: number, from: number, rooted: number): MarksOn[] {
  const a = LATTICES[l], reach = 2 * REACH[l] * a, clump = reach / SPRITE_WIDER;
  const marks = groups.map(q => {
    const grow = clumpOf(q[K.height], from), share = shareOn(q[K.width] * grow, q[K.height], l);
    const cover = Math.min(q[K.cover] / rooted, 1), leaf = cover * q[K.crown];
    const depth = -Math.log1p(-Math.min(leaf, CLOSED_MOST));
    const overlap = leaf > 0 ? depth / leaf : 1;
    const plants = q[K.cover] > 0 ? Math.max((q[K.perM2] / q[K.cover]) * a * a / (grow * grow), 1) : 1;
    // A mature tree keeps its own spread where grouping it any tighter would require extra stems.
    const most = Math.min(reach, Math.max(clump, q[K.width] * Math.sqrt(overlap)));
    const width = Math.min(q[K.width] * grow * Math.sqrt(plants * overlap), most);
    const area = (Math.PI / 4) * width * width;
    if (share <= 0 || area <= 0 || cover <= 0) return { chance: 0, width, covers: 0, closes: 0 };
    const chance = share * Math.min(rooted, q[K.perM2] * a * a, rooted * cover * overlap * a * a / area);
    return { chance, width, covers: 0, closes: 0 };
  });
  // All groups of a kind share a single draw. Where their clumps would compete for the same cell, put
  // more plants in each clump and widen it by the same area ratio, up to the lattice's reach.
  const crowd = Math.max(1, marks.reduce((n, m) => n + m.chance, 0) / rooted);
  marks.forEach((m, i) => {
    if (m.chance <= 0) return;
    m.chance /= crowd;
    m.width = Math.min(m.width * Math.sqrt(crowd), Math.max(clump, m.width));
    const sum = (Math.PI / 4) * m.width * m.width * m.chance / (a * a * rooted);
    m.covers = -rooted * Math.expm1(-sum);
    m.closes = -rooted * Math.expm1(-sum * groups[i][K.crown]);
  });
  return marks;
}
