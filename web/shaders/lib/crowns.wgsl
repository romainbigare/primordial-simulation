// Crowns seen from above, one rule far and near: the field's specks and grain (cover_field.wgsl `lattice_field`) and
// the marks' sprites (models.wgsl `model_plant`) light a crown alike, so a stand keeps its grain as its crowns pass from
// specks to single trees.

// A crown is a dome lit by the low sun (`LIGHT`): a point `d` of it (from its middle, in its radius, east and south)
// is lit by its normal's turn toward the light about its mean over the dome (Lambert), -1 (its side away from the sun)
// .. 1 (its side toward it), and a crown's colour moves by up to `DOME_LIT` of itself either way with it; its rim is
// darker by up to `DOME_RIM` (its leaves thin out there and show the shade inside it), about none on the mean.
const DOME_LIT = 0.53; const DOME_RIM = 0.27;
fn dome_lit(d: vec2f) -> f32 { return dome_lambert(d) - DOME_MEAN; }
// What a crown's colour is multiplied by at point `d` of it (`dome_lit`).
fn dome_tone(d: vec2f) -> f32 { return 1.0 + DOME_LIT * dome_lit(d) - DOME_RIM * (min(dot(d, d), 1.0) - 0.5); }

// Things too small to be drawn one by one but a pixel or more across (a sward's tussocks, a burnt plant) are drawn
// as round specks about `w` m across that cover the share `share` of the ground on the mean: on lattices fixed in the
// world whose cells are `SPECK_BASE_M` times a power of two (above or below it: a young plant's speck is as small as
// its crown), each turned its own way (`SPECK_TURN` radians an octave, so no rows line up), each cell as wide as its
// specks, one speck a cell at most at a place of its own draw (`SPECK_JITTER` of its cell either way), in as many cells
// as the share asks (past what specks in every cell cover, the rest lies evenly between them); the two lattices whose
// cells are nearest `w` blended by how near, so a speck's size follows the plants' with no seam. A point reads the four
// cells nearest it. They melt into their mean, the share evenly, as they shrink from `SPECK_PX`.y to `.x` pixels
// across (draw.wgsl), and their light from `SPECK_LOOK_PX`.y to `.x` (on a speck of a pixel or two it would
// read as noise). Of the point: the specks' cover; what their colour is multiplied by (`dome_tone`, 1 between them); and
// the speck's own draw, even over 0..1 (0.5 between them).
// No speck is wider than `SPECK_MOST_M` (a mark is at most 10 m across: lattices.ts `marksOf`): in a draw whose
// pixels are wider than a speck (draw.wgsl `least_e`) they are skipped.
const SPECK_BASE_M = 1.0; const SPECK_TURN = 0.9; const SPECK_JITTER = 0.4;
const SPECK_LOOK_PX = vec2f(1.5, 3.0); const SPECK_MOST_M = 10.0;
struct Specks { on: f32, tone: f32, own: f32 }
fn specks(at: vec2f, w: f32, share: f32, e: f32, k: i32) -> Specks {
  let none = Specks(min(share, 1.0), 1.0, 0.5);
  if (speck_unseen(SPECK_MOST_M)) { return none; }
  let detail = specks_show(w, e);
  if (detail <= 0.0 || share <= 0.0) { return none; }
  let octave = log2(w / SPECK_BASE_M);
  let low = floor(octave);
  let fine = speck_lattice(at, SPECK_BASE_M * exp2(low), SPECK_TURN * low, share, e, k);
  let coarse = speck_lattice(at, SPECK_BASE_M * exp2(low + 1.0), SPECK_TURN * (low + 1.0), share, e, k + 3);
  let f = octave - low;
  let on = mix(fine.on, coarse.on, f);
  let tone = mix(fine.tone, coarse.tone, f);
  let look = ease(SPECK_LOOK_PX.x * e, SPECK_LOOK_PX.y * e, w);
  return Specks(mix(min(share, 1.0), on, detail), mix(1.0, tone, look), select(fine.own, coarse.own, f > 0.5));
}
// How fully specks `w` m across show at `e` m a pixel (`SPECK_PX`).
fn specks_show(w: f32, e: f32) -> f32 { return ease(SPECK_PX.x * e, SPECK_PX.y * e, w); }
// The specks of `specks` on the lattice of cells `side` m, as wide as its cells, turned `turn` radians.
fn speck_lattice(at_m: vec2f, side: f32, turn: f32, share: f32, e: f32, k: i32) -> Specks {
  let full = 0.25 * PI;
  let chance = share / full;
  let r = 0.5 * side;
  let turned = mat2x2f(cos(turn), sin(turn), -sin(turn), cos(turn));
  let at = turned * at_m;
  let near = floor(at / side - 0.5);
  var on = 0.0;
  var d_on = vec2f(1.0);
  var own = 0.5;
  for (var c = 0; c < 4; c++) {
    let cell = near + vec2f(f32(c % 2), f32(c / 2));
    let id = vec2i(cell);
    let draw = vec3f(f32(lowbias(id, k) & 1023u), f32(lowbias(id, k + 1) & 1023u), f32(lowbias(id, k + 2) & 1023u)) / 1023.0;
    if (draw.z >= chance) { continue; }
    let d = (at - (cell + 0.5 + SPECK_JITTER * (2.0 * draw.xy - 1.0)) * side) / r;
    let one = 1.0 - smoothstep(1.0 - 0.5 * e / r, 1.0 + 0.5 * e / r, length(d));
    if (one > on) { on = one; d_on = d; own = draw.z / max(chance, 1.0); }
  }
  let even = max(share - full, 0.0) / (1.0 - full);
  // (The dome's point turned back to the map's axes, so its light comes from the sun.)
  return Specks(on + (1.0 - on) * even, mix(1.0, dome_tone(d_on * turned), on), own);
}

// Light individual crowns wherever they resolve. As they shrink below GRAIN_PX, light the smallest
// groups a pixel can distinguish, with less contrast as more crowns share the footprint. The two
// neighbouring world lattices are fixed in metres. Each keeps its own seed across levels, so only its
// weight changes as the ground's mean crown width or the zoom changes. The sprites take over the
// lighting at GRAIN_NEAR_PX. Use the same grain on both sides of the transition to individual trees.
const GRAIN_PX = 2.3; const GRAIN_NEAR_PX = vec2f(3.0, 6.0); const GRAIN_STREAM = 250;
const GRAIN = 0.96; const GRAIN_BLEND = 0.62;
// Linear light. Darken the gaps, keeping the mean over the lattice's covered fraction GRAIN_ON.
const GRAIN_GAP = 0.45; const GRAIN_ON = 0.65;
const GRAIN_TREE_TONE = 0.18; const GRAIN_TREE_HUE = 0.16; const GRAIN_HUE = vec3f(0.6, 0.15, -0.9);

// In warm closed stands the light returning through overlapping crowns is cooler and darker
// than over a single open crown. The same light falls on the standing models and the far canopy.
const FOREST_LIGHT = vec3f(0.68, 0.90, 1.06);
// Rain catches on real wet-forest crowns. Fine glints fade to their mean as they fall below a pixel.
const CROWN_RAIN_GLINT = 0.12; const CROWN_GLINT_M = 3.0; const CROWN_GLINT_STREAM = 253;
fn forest_light(at: vec2f, e: f32) -> vec3f {
  let forest = wet_forest_at(at);
  if (forest <= 0.0) { return vec3f(1.0); }
  let light = mix(vec3f(1.0), FOREST_LIGHT, forest);
  let wet = forest * blended(LAND_ICE, corners(at / land.map.x)).w;
  if (wet <= 0.0) { return light; }
  let detail = shows_at(CROWN_GLINT_M, e);
  if (detail <= 0.0) { return light * (1.0 + 0.5 * CROWN_RAIN_GLINT * wet); }
  let fleck = 0.5 + 0.5 * noise_turned(at / CROWN_GLINT_M, CROWN_GLINT_STREAM);
  return light * (1.0 + CROWN_RAIN_GLINT * wet * mix(0.5, fleck, detail));
}

fn canopy_grain(at: vec2f, w: f32, e: f32) -> vec3f {
  if (w <= 0.0) { return vec3f(1.0); }
  let light = forest_light(at, e);
  if (w >= GRAIN_NEAR_PX.y * e) { return light; }
  let size = max(w, GRAIN_PX * e);
  // A group retains its own north-west face even when all the
  // individual leaf and bark marks are below a pixel.
  let stand = smoothstep(0.03, 0.24, w);
  let contrast = mix(sqrt(w / size), 1.0, 0.52 * stand) * (1.0 - ease(GRAIN_NEAR_PX.x * e, GRAIN_NEAR_PX.y * e, w));
  let octave = log2(size / SPECK_BASE_M);
  let low = floor(octave);
  let f = smoothstep(0.5 - 0.5 * GRAIN_BLEND, 0.5 + 0.5 * GRAIN_BLEND, octave - low);
  var tone = vec3f(1.0);
  for (var n = 0; n < 2; n++) {
    let weight = select(1.0 - f, f, n == 1);
    if (weight <= 0.0) { continue; }
    let level = low + f32(n);
    let crown = speck_lattice(at, SPECK_BASE_M * exp2(level), SPECK_TURN * level, 0.25 * PI, e, GRAIN_STREAM);
    let own = vec2f(crown.own, fract(crown.own * 61.7)) * 2.0 - 1.0;
    let leading = smoothstep(1.01, 1.42, crown.tone);
    let tree = GRAIN_TREE_TONE * own.x + GRAIN_TREE_HUE * own.y * GRAIN_HUE
      + stand * mix(vec3f(-0.15, -0.07, 0.03), vec3f(0.85, 0.39, -0.24), leading);
    tone += GRAIN * contrast * weight * (crown.tone - 1.0 + GRAIN_GAP * (crown.on - GRAIN_ON) + crown.on * tree);
  }
  return max(tone, vec3f(0.0)) * light;
}
