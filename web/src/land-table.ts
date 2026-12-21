// The table of the live map's squares as the GPU reads it (land.wgsl): the core's rows of each square, with what the
// page decides itself added (the ground's own colour, the sea, the land's ice, the layer drawn), in one frame.
import { World, plane, decodeInto } from './data';
import { MapLook } from './field-window';
import { Wet, seaSquares } from './earth';
import { seaLevel, type CellTable } from './cell-table';
import { DAY_S } from './between';
import { TABLE_PLANE, TABLE_PLANES, TABLE_ROW, TABLE_SATURATED_AT } from './layout';
import { blurSea, fromLand } from './land-grid';
import { SQUARES_A_STEP, type Steps } from './month-stage';

/** The bytes of a layer view over which an empty point fades into a full one (colour.wgsl `in_view_of`): of a log layer,
 * whose least bytes are next to nothing; a layer of another scale fades over its first byte alone, as its least value
 * is a value like any other (a share of none). */
export const OVER_FADE = 64;
/** The level a pond no body holds is drawn at, m below 0 (land.wgsl `NO_LIQUID_M`): under any ground. */
const NO_POND_M = 1000;
/** A square is open sea where it is the sea's and its ground lies `OPEN_SEA_M` under its surface on the mean: a coast's
 * squares hold land, whose ice is its snow. */
const OPEN_SEA_M = 20;

/** Latest air-step precipitation rate at which the sheen on unfrozen foliage is full, m/day.
 * A response to the recent mean, with no claim to know which instant it rained. */
const WET_LEAVES_M_DAY = 0.008;

/** Latest precipitation over square i as a share of full rain. The caller supplies the local surface temperature. */
export function rainShare(table: CellTable, i: number, liquidM3: number, temperature: number): number {
  if (!(temperature > table.melt)) return 0;
  const fall = table.rows[table.of[i] * table.len + TABLE_ROW.shower] * liquidM3 * DAY_S;
  return Math.min(1, fall / WET_LEAVES_M_DAY);
}

/** The squares of a layer decoded in a step (a lookup each: a step holds many). */
const DECODE_SQUARES_A_STEP = 4096;

/** The layer `name` of frame 0 decoded over the map's squares in steps (zeros where the world holds none, if `optional`; else it must hold it). */
function* decoded(w: World, name: string, optional = false): Steps<Float32Array> {
  const n = w.meta.w * w.meta.h, out = new Float32Array(n);
  if (optional && !w.index.has(name)) return out;
  for (let from = 0; from < n; from += DECODE_SQUARES_A_STEP) {
    const to = Math.min(from + DECODE_SQUARES_A_STEP, n);
    decodeInto(w, 0, name, out, from, to);
    yield to - from;
  }
  return out;
}

/** One frame of the table: its numbers, the rows of its texture (the planes, then the ponds' levels and fetches), the
 * sea's level (the lowest body's), and the bytes of the layer shown over which an empty point fades into a full one. */
export interface TableFrame { data: Float32Array; rows: number; sea: number; fade: number }

/** The table of frame 0 of world `w`: the core's rows `table` (the melting point, then a row a square, then each
 * square's kinds of cover, the places of its patches and their dead walls, which canopy.ts reads, then the level of
 * each pond, then its fetch, last the kinds a square holds), `row` numbers a square of them, its wet squares `wet`, and
 * the layer `look` draws. The ponds lie in rows under the planes, two a texel, each its level and its fetch (land.wgsl
 * `pond_texel`; a level no body holds far below any ground); the tiles draw their shores at these levels (ground.ts
 * `stand`). `liquidM3`: the volume of a mol of the key liquid, m³. `grainShift` gives the mean of each square's
 * samples' grain as the rock draws them (land-rock.ts `grainShift`). */
export function* tableOf(w: World, table: CellTable, row: number, wet: Wet, look: MapLook, liquidM3: number, grainShift: (coarse: Float32Array, fine: Float32Array) => Steps<{ coarse: Float32Array; fine: Float32Array }>): Steps<TableFrame> {
  const { w: W, h: H } = w.meta, n = W * H, { levels, fetches } = table, count = levels.length;
  // Number `k` of square `i`'s row: its cell's.
  const rowAt = (i: number, k: number) => table.rows[table.of[i] * table.len + k];
  const rows = TABLE_PLANES * H + Math.ceil(count / 2 / W);
  const data = new Float32Array(4 * W * rows);
  for (let p = 0, at = 4 * TABLE_PLANES * n; p < count; p++, at += 2) { data[at] = Number.isNaN(levels[p]) ? -NO_POND_M : levels[p]; data[at + 1] = fetches[p]; }
  let sea = seaLevel(levels);
  if (!Number.isFinite(sea)) sea = -NO_POND_M;
  const seaShare = seaSquares(wet, w.meta), ground = yield* fromLand(['ground_r', 'ground_g', 'ground_b'].map(name => plane(w, 0, name)), wet.sea, W, H);
  // The land's mean height, ground temperature and ice of each square (the sea's squares' from the land nearest): the land a
  // coastal square of the open low ground holds is the land's, not its 8 km cell's.
  const rowsOf = [TABLE_ROW.z, TABLE_ROW.t, TABLE_ROW.ice].map(() => new Float32Array(n));
  for (let i = 0; i < n; i++) {
    [TABLE_ROW.z, TABLE_ROW.t, TABLE_ROW.ice].forEach((k, j) => { rowsOf[j][i] = rowAt(i, k); });
    if (i % SQUARES_A_STEP === SQUARES_A_STEP - 1) yield SQUARES_A_STEP;
  }
  const [landZ, landT, landIce] = yield* fromLand(rowsOf, wet.sea, W, H);
  // The share of organic matter of each square's loose ground, which the Earth view darkens it by (land.wgsl).
  const organic = yield* decoded(w, 'organic', true);
  // The soil's grain the laws read, each cell's (`World::soil`), over its samples' as the rock draws them: what the
  // page adds to the samples' grain (land.wgsl `GRAIN_SHIFT`), so the ground drawn has the world's soil on its mean
  // and the samples' pattern inside a square.
  const coarse = yield* decoded(w, 'coarse', true), fine = yield* decoded(w, 'fine', true);
  const samplesGrain = yield* grainShift(coarse, fine);
  // The wetness index from which each square's land is saturated (the core's `inside::wet_ground`). The layer holds no
  // level where none of the land is saturated or the core has not yet told (both a share of none): there the index of
  // saturation is the layer's top, which only a channel reaches; where all of it is, its bottom.
  const saturated = yield* decoded(w, 'lambda_sat'), wetShare = yield* decoded(w, 'wet_share');
  const twiScale = w.meta.layers[w.index.get('lambda_sat')!];
  const saturatedFrom = (i: number) => (wetShare[i] <= 0 ? twiScale.max : wetShare[i] >= 1 ? twiScale.min : saturated[i]);
  // The year's rain on each square, m (`World::rain`, mol/m²/s, by the liquid's molar volume): where it is drawn as
  // a desert's ground (mark_plant.wgsl `desert_share`).
  const rain = yield* decoded(w, 'rain', true);
  const rainYearM = liquidM3 * w.meta.days_per_year * DAY_S;
  const shown = look.mode === 'layer' && w.index.has(look.layer) ? plane(w, 0, look.layer) : null;
  const fade = shown && w.meta.layers[w.index.get(look.layer)!].scale !== 'log' ? 1 : OVER_FADE;
  // (Plane `k` of square `i` starts at 4 (k n + i); the data starts at 0 everywhere.)
  const at = (k: number, i: number) => 4 * (k * n + i);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < row; c++) data[at(c >> 2, i) + (c & 3)] = rowAt(i, c);
    let a = at(TABLE_PLANE.surface, i);
    data[a] = ground[0][i] / 255; data[a + 1] = ground[1][i] / 255; data[a + 2] = ground[2][i] / 255; data[a + 3] = seaShare[i];
    data[at(TABLE_PLANE.landIce, i)] = landIce[i];
    data[at(TABLE_PLANE.landIce, i) + 2] = rain[i] * rainYearM;
    data[at(TABLE_PLANE.landIce, i) + 3] = look.mode === 'earth' ? rainShare(table, i, liquidM3, landT[i]) : 0;
    a = at(TABLE_PLANE.view, i);
    data[a] = shown ? shown[i] / 255 : 0; data[a + 1] = organic[i]; data[a + 2] = landT[i]; data[a + 3] = landZ[i];
    a = at(TABLE_PLANE.grainShift, i);
    data[a] = coarse[i] - samplesGrain.coarse[i]; data[a + 1] = fine[i] - samplesGrain.fine[i];
    data[at(TABLE_SATURATED_AT >> 2, i) + (TABLE_SATURATED_AT & 3)] = saturatedFrom(i);
    if (i % SQUARES_A_STEP === SQUARES_A_STEP - 1) yield SQUARES_A_STEP;
  }
  const open = new Uint8Array(n);
  for (let i = 0; i < n; i++) open[i] = seaShare[i] > 0 && data[4 * i] < sea - OPEN_SEA_M ? 1 : 0;
  yield* blurSea(data, open, W, H);
  // The sea's squares are marked by their air's fall with height as -(it + 1) (land_state.wgsl `state_on`): only a point
  // with one of them about it reads the land's own numbers.
  for (let i = 0; i < n; i++) if (wet.sea[i]) data[4 * i + 2] = -(data[4 * i + 2] + 1);
  return { data, rows, sea, fade };
}
