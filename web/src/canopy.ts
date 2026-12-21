// The cover's kinds as the marks draw them (textures.ts, web/shaders/cover.wgsl): of each square the kinds of cover
// the core sends with each frame (view/src/stands.rs: a kind a slot of the cell's cover, with its plants as the cover's
// law holds them, how many, how tall, how deep their roots and the share of the square that holds them, its genes and
// its state this month), set out on the marks' three lattices, with their colours and the field the marks too small to
// draw make. No kind is a class: a plant's size, shape and colour are functions of its numbers.
import type { Rgb } from './style';
import type { CellTable } from './cell-table';
import { DESIGN, designOf, grownWalls, needleSite, seenFar, softShare, standsOf, treeFrom, wetForestOpportunity } from './style';
import { CONE, TIERED, formOf } from './form';
import { kindHeld, kindSlot } from './kinds_before';
import { K, boundOf, groupsOf, lookOfRow } from './kind_row';
import { detailWidth, LATTICES, marksOf, SIZE_SPREAD } from './lattices';
import { Paint, leavesFalling, putField, swardOf } from './paint';
import { DEAD_LAYER, FIELD, LEFT_STEPS, NOT_LOW_M, PATCHES, PATCH_FIELDS, FIELD_LAYERS, PLACES_LAYER, PLANES_DOWN, SHED_STEPS, STANDS, SURE_PACK, TENDER_PACK, TABLE_DEAD, TABLE_DEAD_WORDS, TABLE_PLACE, TABLE_PLACE_WORDS, TABLE_ROW } from './layout';

/** A kind whose mean rooted share in its square is this near 1 is held at every point of it: its root need is sent as 0
 * (mark_foot.wgsl `holds`, cover_roots.wgsl `held_at`), so the marks and the field read no loose ground there. */
const ROOTED_ALL = 0.999;
/** The planes of the kinds' table (lib/mark_kinds.wgsl `kind`) for squares of `kinds` kinds (the world's variety, the core's
 * `Config::variety`): of each lattice and each kind, the chance a cell holds a mark of each of its groups (kind_row.ts `GROUPS`, the
 * large plants first) where its roots hold (over the share of its square that holds it, the core's `Cover::rooted`; on
 * the lattice of stands, `STANDS`, negated for its square's first kind, `Paint`); how dense each kind stands on its
 * land's saturated strips and on its drier rest, over its mean (kind_row.ts `K.strips`, `K.rest`, the core's split of
 * its plants), and how deep its loose ground its roots need, m (the core's `Cover::need`; 0: its square holds it
 * everywhere, `ROOTED_ALL`); its slot in
 * its cell's cover (a label it keeps, so its marks keep their places as the kinds' order and shares change, mark.wgsl
 * `pick_kind`), the depth of liquid it stands in, m (how deep its line lies under the level, the core's
 * `Cover::line`), and the patch of its cell's cover it stands in (the core's `Cover::patch`); then of each kind its
 * form (the leaves it has left, `LEFT_STEPS`, its crown's form and how surely, form.ts
 * `formOf`, packed as one number, `SURE_PACK`, how dry its ground less how wet (one number: a kind is never both) and how
 * tender to frost it is with how much it sheds, `SHED_STEPS`), the
 * colours its plants span (style.ts `KindLook`: the first with its grown plants' walls' share, `grownWalls`); of each
 * of its groups its plants' height, m; of each lattice the width its groups' marks are drawn, m
 * (lattices.ts `marksOf`); and of each of its groups the most of min(h, H)² u² a flood presses its stems with that they
 * bear, m⁴/s² (kind_row.ts `boundOf`, at most `BOUND_MOST`) and how closed its crown is. A plane holds four numbers: one for each kind of a group of four of a square
 * (`groups` such planes for each such number), or one of each group of a kind. */
export function planesOf(kinds: number) {
  const g = Math.ceil(kinds / 4), lat = LATTICES.length, strips = lat * kinds, form = strips + 6 * g;
  return {
    kinds, groups: g, chance: 0, strips, rest: strips + g, roots: strips + 2 * g, label: strips + 3 * g, reach: strips + 4 * g, patch: strips + 5 * g, form, from: form + kinds, to: form + 2 * kinds,
    height: form + 3 * kinds, width: form + 4 * kinds, bound: form + (4 + lat) * kinds, closed: form + (5 + lat) * kinds, count: form + (6 + lat) * kinds,
  };
}
export type Planes = ReturnType<typeof planesOf>;
/** The most a group's bound is sent as (`planesOf`, m⁴/s²): the core's is infinite for plants that bend under a flow
 * and stand again, and the table's blend between frames (mark_kinds.wgsl `kind_blend`) needs a finite number. */
const BOUND_MOST = 3e38;
/** The first layer of the field of patch `p` (from 1) of a square's cell's cover (layout.wgsl `PATCH_FIELDS`). */
export const patchLayer = (p: number) => PATCH_FIELDS + (p - 1) * FIELD_LAYERS;

/** A field of the cover: `w` x `h` texels over the map, a texel a square, of each of `layers` layers (`FIELD`, then the
 * patches') a reflectance times the share of the ground it covers, and that share, RGBA layer by layer. */
export interface CoverField { w: number; h: number; layers: number; data: Float32Array }
/** The cover of a frame: the kinds' table (`planesOf` its `planes`, a texel a square, row by row, plane under plane,
 * `PLANES_DOWN` planes a column: `cols` columns), its field, of each lattice the tallest plant and the widest mark drawn
 * on it, m (0: no square holds its marks), the reflectance of the walls the cover builds (its stems), whether trunks lie
 * felled on some square, of each square its trees (`Trees`), and of each kind of each square what the season reads of
 * its plants (`STOOD`). */
export interface Kinds { w: number; h: number; planes: Planes; cols: number; table: Float32Array; field: CoverField; tallest: number[]; widest: number[]; walls: Rgb; felled: boolean; trees: Trees[]; stood: Float32Array; fresh: Uint32Array | null }
/** What the season (season.ts) reads of each kind that stands as plants, `STOOD.n` numbers a kind of a square (kind `k` of square `i` from
 * `STOOD.n` (i `kinds` + k)): its plants' height, m, their mean by count (the snow buries them by it); the share of the ground its crowns cover as
 * closed and in leaf as its marks draw them (the far field's crowns are its kinds' by it); how much snow its crowns hold, as closed and in leaf
 * as they are (0..1); the share of its leaves left this month and the closed share losing leaves to cold or season. 0 for a kind that stands as no plants. */
export const STOOD = { height: 0, crowns: 1, hold: 2, left: 3, fell: 4, n: 5 } as const;

/** A plate holds the larger leaf cover of the two ends of the blend. The compose can reveal
 * those leaves gradually both ways, without drawing a full crown for the first buds. */
function drawnLeft(left: number, before: Kinds | null, i: number, slot: number): number {
  if (!before) return left;
  for (let t = 0; t < before.planes.kinds; t++) {
    if (kindHeld(before, i, t) && kindSlot(before, i, t) === slot) return Math.max(left, before.stood[STOOD.n * (i * before.planes.kinds + t) + STOOD.left]);
  }
  return left;
}
/** The trees of a square as the marks of the lattice of stands draw them, a group of a kind each: the share of the
 * ground their crowns cover as their wood holds them, their height, m, and the most of min(h, H)² u² their stems bear in
 * a flood, m⁴/s² (kind_row.ts `boundOf`; flood-felling.ts reads which a flood breaks). */
export interface Trees { covers: number[]; height: number[]; bound: number[] }

/** A plant `width` m across darkens this many times the square of its width of ground with its shadow: the marks cast
 * their sprite, which covers as much as its crown, `run` (the sun's: sun.ts `shadowRun`) times their height as far south and from 1 (a crown 3 m wide
 * and narrower) to 1.5 (8 m and wider) its width across the light's way, sqrt 2 of that along a row (models.wgsl
 * `model_cast`, `SHADOW_WIDE`, `crown_big`, `cast_uv`), so the field far away is as dark as the marks near; as much of it
 * as the crown is closed and in leaf (`closed`, the leaves drawn: a bare crown casts a thin shadow), as its cover. */
function shadowWidths(width: number, run: number): number {
  const t = Math.min(Math.max((width - 3) / (8 - 3), 0), 1), big = t * t * (3 - 2 * t);
  return run * (1 + 0.5 * big) * Math.SQRT2 * (Math.PI / 4);
}

/** Where a frame's kinds come from in the core's table (view/src/table.rs) and what they are set out into: the table
 * `t`, in which a square reads its cell's row: its numbers (`ROW`), then `kinds` kinds of `kindRow` numbers, then the
 * places of its patches and their dead walls; the reflectance of the walls; the shadows' run `run`; the
 * kinds' table and the field being made, of `n` squares (`texel` the place of a plane of a square); of each lattice
 * and square the tallest plant and the widest mark drawn on it, and of each square whether trunks lie felled on it
 * and its trees. */
export interface Sheet {
  t: CellTable; kindRow: number; walls: Rgb; run: number; autumn: Float32Array; latitude: Float32Array; sea: number; before: Kinds | null;
  P: Planes; n: number; w: number; table: Float32Array; texel: (plane: number, i: number) => number; field: Float32Array; tall: Float64Array; wide: Float64Array; felled: Uint8Array; trees: Trees[]; stood: Float32Array;
}

/** The place of square `i`'s row in the core's table `t`. */
const rowOf = (t: CellTable, i: number) => t.of[i] * t.len;

/** The number of the table's rows at `at` of square `i`. */
const numberAt = (s: Sheet, i: number, at: number) => s.t.rows[rowOf(s.t, i) + at];

/** The planes of the kinds' table of a map `w` x `h` squares of `kinds` kinds (the place of a plane of a square). */
export function layoutOf(w: number, h: number, kinds: number): { P: Planes; cols: number; down: number; texel: Sheet['texel'] } {
  const P = planesOf(kinds), cols = Math.ceil(P.count / PLANES_DOWN), down = Math.min(P.count, PLANES_DOWN);
  // Plane `plane` of square `i`: in column plane / `PLANES_DOWN`, row plane % `PLANES_DOWN`.
  return { P, cols, down, texel: (plane, i) => 4 * ((((plane % PLANES_DOWN) * h + Math.floor(i / w)) * cols + Math.floor(plane / PLANES_DOWN)) * w + (i % w)) };
}

/** Whether any square of the map holds a second patch (`t`'s places: its reach). */
export function patched(t: CellTable, n: number): boolean {
  for (let i = 0; i < n; i++) if (t.rows[rowOf(t, i) + t.placesAt + TABLE_PLACE.reach] > 0) return true;
  return false;
}

/** Square `i` of `s` made anew from its cell's row: its planes and layers cleared, then its kinds set out (`placesOf`,
 * `patchOf`); and what it adds to the map's (`tall`, `wide`, `felled`, `trees`). */
export function makeSquare(s: Sheet, i: number, layers: number): void {
  const { t, n } = s, count = s.P.count;
  for (let p = 0; p < count; p++) s.table.fill(0, s.texel(p, i), s.texel(p, i) + 4);
  for (let l = 0; l < layers; l++) s.field.fill(0, 4 * (l * n + i), 4 * (l * n + i) + 4);
  LATTICES.forEach((_, l) => { s.tall[l * n + i] = 0; s.wide[l * n + i] = 0; });
  s.felled[i] = 0;
  s.trees[i] = { covers: [], height: [], bound: [] };
  s.stood.fill(0, STOOD.n * i * s.P.kinds, STOOD.n * (i + 1) * s.P.kinds);
  // A square whose cell holds no land and no kind (view/src/stands.rs: a kind may stand on its ponds' ground) holds
  // 0 in every layer of the field.
  let holds = numberAt(s, i, TABLE_ROW.land) > 0;
  for (let k = 0; k < t.kinds && !holds; k++) holds = holdsKind(s, i, k);
  if (!holds) return;
  placesOf(s, i);
  // From `DEAD_LAYER`, of each of the cell's patches (x, y, z), the dead walls left on it (view/src/stands.rs `dead`,
  // mark_dead.wgsl `dead_at`): kg a m² of its land, the height they stood to, m, the years since they died, and how they
  // lie, east and south (the mean of a unit vector foot to top along each trunk a blast felled: its length the share lying).
  for (let c = 0; c < TABLE_DEAD_WORDS; c++) for (let p = 0; p < PATCHES; p++) s.field[4 * ((DEAD_LAYER + c) * n + i) + p] = numberAt(s, i, t.deadAt + c * PATCHES + p);
  for (let c = TABLE_DEAD.lieEast; c < TABLE_DEAD_WORDS; c++) for (let p = 0; p < PATCHES; p++) if (s.field[4 * ((DEAD_LAYER + c) * n + i) + p] !== 0) s.felled[i] = 1;
  for (let p = 0; p < PATCHES; p++) if (p === 0 || reachOf(s, i, p) > 0) patchOf(s, i, p, p === 0 ? 0 : patchLayer(p));
}

/** Where the number `c` of the place of patch `p` (from 1) of square `i`'s cell lies in the core's table: its point, x
 * and y in squares from the map's corner, then its reach in squares (0: none). */
const placeAt = (s: Sheet, i: number, p: number, c: number) => numberAt(s, i, s.t.placesAt + (p - 1) * TABLE_PLACE_WORDS + c);
/** The reach of that place (`placeAt`), squares (0: none). */
const reachOf = (s: Sheet, i: number, p: number) => placeAt(s, i, p, TABLE_PLACE.reach);

/** Does kind `k` of square `i` of `s` hold cover? */
function holdsKind(s: Sheet, i: number, k: number): boolean {
  const o = s.t.kindsAt + k * s.kindRow;
  return numberAt(s, i, o + K.root) >= 0 && numberAt(s, i, o + K.kg) > 0;
}

/** Into the three layers from `PLACES_LAYER` of square `i` of `s`: where its cell's patches past the first lie (the core's
 * table, view/src/stands.rs `places`; cover_patch.wgsl `patch_of`): patch 1's point from the square's north-west corner,
 * x and y, in squares, its reach in squares, and patch 2's x; then patch 2's y and reach, then the levels of patches 1
 * and 2, m (a patch with a level above tape `NOT_LOW_M`, -1e4, is a flood's: it holds the cell's ground under its level
 * over the flood's surface within its reach of its point); then how the surfaces of patches 1 and 2 rose over the ground,
 * east and south, m a m. 0 for a patch not in use. 16-bit floats hold a place within a square to a 2,000th. */
function placesOf(s: Sheet, i: number): void {
  const x = i % s.w, y = Math.floor(i / s.w), f = s.field, p = (q: number, c: number) => placeAt(s, i, q, c);
  const { x: X, y: Y, reach: R, level: L, tiltEast: TE, tiltSouth: TS } = TABLE_PLACE;
  const one = p(1, R) > 0, two = p(2, R) > 0, at = 4 * (PLACES_LAYER * s.n + i), next = 4 * ((PLACES_LAYER + 1) * s.n + i), tilt = 4 * ((PLACES_LAYER + 2) * s.n + i);
  f[at] = one ? p(1, X) - x : 0; f[at + 1] = one ? p(1, Y) - y : 0; f[at + 2] = one ? p(1, R) : 0; f[at + 3] = two ? p(2, X) - x : 0;
  f[next] = two ? p(2, Y) - y : 0; f[next + 1] = two ? p(2, R) : 0; f[next + 2] = one ? p(1, L) : NOT_LOW_M; f[next + 3] = two ? p(2, L) : NOT_LOW_M;
  f[tilt] = one ? p(1, TE) : 0; f[tilt + 1] = one ? p(1, TS) : 0; f[tilt + 2] = two ? p(2, TE) : 0; f[tilt + 3] = two ? p(2, TS) : 0;
}

/** What a patch's kinds gather in a square (`patchOf`): each lattice's marks, the sward and its flowers (`Paint`), the
 * share of the ground whose leaves fall, and of the plants in liquid their cover and its depth by cover, and the herbs'
 * cover, depth and height by cover. */
interface Gather { paint: Paint[]; sward: Paint; flowers: Paint; shed: number; needle: number; covered: number; wading: number; reach: number; herbReach: number; herbTall: number; herbs: number }

/** Into `s`, square `i`'s kinds that stand in patch `p` of its cell's cover: their planes of the kinds' table, and the
 * field they make from layer `base` on; on the lattice of stands its first kind's chances negated (mark.wgsl
 * `pick_kind`). */
function patchOf(s: Sheet, i: number, p: number, base: number): void {
  const layer = (l: number, at: number) => 4 * ((base + l) * s.n + at);
  s.field[layer(FIELD.land, i)] = 1;
  const g: Gather = { paint: LATTICES.map(() => new Paint()), sward: new Paint(), flowers: new Paint(), shed: 0, needle: 0, covered: 0, wading: 0, reach: 0, herbReach: 0, herbTall: 0, herbs: 0 };
  for (let k = 0; k < s.t.kinds; k++) {
    const o = rowOf(s.t, i) + s.t.kindsAt + k * s.kindRow;
    if (holdsKind(s, i, k) && s.t.rows[o + K.patch] === p) kindOf(s, i, k, s.t.rows.subarray(o, o + s.kindRow), g);
  }
  const first = g.paint[STANDS].first.k;
  for (let q = 0; first >= 0 && q < 4; q++) s.table[s.texel(s.P.chance + STANDS * s.t.kinds + first, i) + q] *= -1;
  putField(s.field, i, layer, g.paint, g.sward, g.flowers, g.shed);
  s.field[layer(FIELD.land, i) + 1] = Math.min(g.needle, 1);
  // Existing land texel: the current canopy's warm wet opportunity, per patch.
  const trees = g.paint[STANDS], pores = numberAt(s, i, TABLE_ROW.pores);
  const soil = pores > 0 ? numberAt(s, i, TABLE_ROW.pore) / pores : 0;
  s.field[layer(FIELD.land, i) + 2] = wetForestOpportunity(numberAt(s, i, TABLE_ROW.t), soil, trees.tall / Math.max(trees.covered, 1e-9), trees.leaves());
  [g.covered > 0 ? g.wading / g.covered : 0, g.wading > 0 ? g.reach / g.wading : 0, g.herbs > 0 ? g.herbReach / g.herbs : 0, g.herbs > 0 ? g.herbTall / g.herbs : 0].forEach((v, q) => { s.field[layer(FIELD.wet, i) + q] = v; });
}

/** Kind `k` of row `r` of square `i`: into `s` its planes of the kinds' table, into `g` what it adds to its patch's
 * field. */
function kindOf(s: Sheet, i: number, k: number, r: Float32Array, g: Gather): void {
  const { P } = s, kinds = s.t.kinds;
  const put = (plane: number, c: number, v: number) => { s.table[s.texel(plane, i) + c] = v; };
  // Kind k in planes of one number a kind, the first of which is `plane`: its group's.
  const group = (plane: number) => plane + (k >> 2);
  // The depth of liquid it stands in here: down to its line, under its square's level, where the core stands it on
  // its square's ground under liquid (its wet share); plants do not move, so the ground above its line holds them
  // whatever the level. None where it stands on the land alone.
  const wades = r[K.wet] > 0 ? Math.max(r[K.deep], 0) : 0;
  g.covered += r[K.cover];
  if (wades > 0) { g.wading += r[K.cover]; g.reach += r[K.cover] * wades; }
  // The share of the square that holds its plants and the loose ground their roots need, as the core found them (none
  // where they are held everywhere, `ROOTED_ALL`).
  const mean = Math.max(r[K.rooted], 1e-3), stand = [r[K.height], mean, mean >= ROOTED_ALL ? 0 : r[K.need]];
  // The row's local autumn and the temperature of the ground under the plant.
  const row = Math.floor(i / s.w), height = Number.isFinite(s.sea) ? numberAt(s, i, TABLE_ROW.z) - s.sea : 0;
  const site = needleSite(s.latitude[row], height);
  const lookAs = (design: number) => lookOfRow(r, design, s.walls, numberAt(s, i, TABLE_ROW.t), s.t.melt, s.autumn[row], site);
  // What of it does not stand as plants is the sward (`standsOf`).
  const stands = standsOf(r[K.height], r[K.walls]);
  // Its place in the order the first kind is chosen by: its starting kind (a label fixed in the world, so neighbouring
  // squares agree), then its slot (`Paint`).
  const order = r[K.root] * kinds + r[K.slot];
  if (stands < 1) {
    swardOf(r, k, order, lookAs(DESIGN.herb), 1 - stands, stand, g.sward, g.flowers);
    const share = r[K.cover] * (1 - stands);
    g.herbReach += share * wades; g.herbTall += share * r[K.height]; g.herbs += share;
  }
  if (stands <= 0) return;
  const design = designOf(r[K.height], r[K.walls]), look = lookAs(design);
  const groups = groupsOf(r);
  if (!groups.length) return;
  const c = seenFar(look);
  const left = look.left, drawn = drawnLeft(left, s.before, i, r[K.slot]);
  const shape = formOf({ leaf: r[K.leaf], frost: r[K.frost], moist: r[K.moist], seed: r[K.seed] });
  const ofGroups = (plane: number, v: (q: number) => number) => groups.forEach((_, q) => put(plane + k, q, v(q)));
  const stood = STOOD.n * (i * kinds + k), count = groups.reduce((a, q) => a + q[K.perM2], 0);
  s.stood[stood + STOOD.height] = groups.reduce((a, q) => a + q[K.perM2] * q[K.height], 0) / count;
  let held = 0;
  s.stood[stood + STOOD.left] = left;
  put(group(P.strips), k & 3, r[K.strips]);
  put(group(P.rest), k & 3, r[K.rest]);
  put(group(P.roots), k & 3, stand[2]);
  put(group(P.label), k & 3, r[K.slot]);
  put(group(P.reach), k & 3, wades);
  put(group(P.patch), k & 3, r[K.patch]);
  // Its form and how surely as one number (form + `SURE_PACK` x sure).
  [Math.round(drawn * LEFT_STEPS), shape.form + SURE_PACK * shape.sure, shape.dry - shape.wet, Math.round(SHED_STEPS * shape.sheds) + TENDER_PACK * shape.tender].forEach((v, q) => put(P.form + k, q, v));
  [...look.from, grownWalls(r[K.walls])].forEach((v, q) => put(P.from + k, q, v));
  const from = treeFrom(r[K.walls]);
  look.to.forEach((v, q) => put(P.to + k, q, v));
  ofGroups(P.height, q => groups[q][K.height]);
  ofGroups(P.bound, q => Math.min(boundOf(r, q), BOUND_MOST));
  ofGroups(P.closed, q => groups[q][K.crown]);
  LATTICES.forEach((a, l) => {
    const on = marksOf(groups, l, from, mean), chances = on.map(o => o.chance * stands);
    if (!chances.some(x => x > 0)) return;
    ofGroups(P.chance + l * kinds, q => chances[q] / mean);
    ofGroups(P.width + l * kinds, q => on[q].width);
    on.forEach((o, q) => {
      if (chances[q] <= 0) return;
      const pl = groups[q];
      // Reserve rows for the tallest individuals of the group (mark.wgsl `plant_of`).
      s.tall[l * s.n + i] = Math.max(s.tall[l * s.n + i], pl[K.height] * (1 + SIZE_SPREAD));
      const detail = detailWidth(l, o.width);
      s.wide[l * s.n + i] = Math.max(s.wide[l * s.n + i], detail);
      // The share of the ground its crowns cover as their wood holds them (where its marks stand, all year), and of it
      // under leaves in full leaf. The season (`drawn`) thins the leaves once.
      const covers = o.covers * stands, closes = o.closes * stands;
      held += covers;
      s.stood[stood + STOOD.crowns] += closes * drawn;
      g.paint[l].add(k, order, c, covers, closes * drawn, (chances[q] / (a * a)) * o.width * o.width * shadowWidths(o.width, s.run) * pl[K.crown] * drawn, [pl[K.height], mean, stand[2]], detail);
      const fallen = leavesFalling(closes, r[K.fell]);
      g.shed += fallen;
      if (l === STANDS) s.stood[stood + STOOD.fell] += fallen;
      if (l === STANDS && pl[K.height] >= treeFrom(r[K.walls]) && (shape.form === CONE || shape.form === TIERED)) {
        g.needle += closes * shape.sure * (1 - softShare(grownWalls(r[K.walls]))) * site;
      }
      if (l === STANDS) { const t = s.trees[i]; t.covers.push(covers); t.height.push(pl[K.height]); t.bound.push(boundOf(r, q)); }
    });
  });
  s.stood[stood + STOOD.hold] = held > 0 ? s.stood[stood + STOOD.crowns] / held : 0;
}

/** Scratch of `half`: one float and its bits. */
const ONE = new Float32Array(1), BITS = new Uint32Array(ONE.buffer);
/** The bits of `v` (as a 32-bit float) as an IEEE binary16 float, the nearest, ties to even; past the largest,
 * infinite; NaN kept: bit for bit `tape::ground::half` (the field goes to the GPU as 16-bit floats: a leaf's reflectance
 * of 0.04 in 8 bits would hold ten steps). */
export function half(v: number): number {
  ONE[0] = v;
  const b = BITS[0], sign = (b >>> 16) & 0x8000;
  if ((b & 0x7fffffff) > 0x7f800000) return sign | 0x7e00;
  const e = ((b >>> 23) & 0xff) - 127 + 15, f = b & 0x7fffff;
  if (e >= 31) return sign | 0x7c00;
  // Below the least normal 16-bit float the leading bit joins the fraction (a subnormal).
  const m = e <= 0 ? f | 0x800000 : f, shift = e <= 0 ? 14 - e : 13;
  if (shift > 24) return sign;
  const kept = m >>> shift, rest = m & ((1 << shift) - 1), mid = 1 << (shift - 1);
  const rounded = kept + +(rest > mid || (rest === mid && (kept & 1) === 1));
  // A carry out of the fraction raises the exponent, and past the largest gives infinity: the bits add up so.
  return sign | (e <= 0 ? rounded : (e << 10) + rounded);
}

/** The scales of the 30 normal binary16 exponents. */
const HALF_NORMAL_SCALES = Array.from({ length: 30 }, (_, i) => 2 ** (i - 14));
/** The scale of a binary16 subnormal's fraction. */
const HALF_SUBNORMAL_SCALE = 2 ** -24;

/** The number whose IEEE binary16 bits are `bits` (`half`'s inverse). */
export function unhalf(bits: number): number {
  const e = (bits >> 10) & 0x1f, m = bits & 0x3ff, sign = bits & 0x8000 ? -1 : 1;
  if (e === 0) return sign * m * HALF_SUBNORMAL_SCALE;
  if (e === 31) return m ? NaN : sign * Infinity;
  return sign * (1 + m / 1024) * HALF_NORMAL_SCALES[e - 1];
}
