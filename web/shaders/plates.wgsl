// uses: draw.wgsl water.wgsl style.wgsl ragged.wgsl season.wgsl plate_cells.wgsl
// The slow layer's plates (web/src/plate-compose.ts) on the screen, one instanced draw: each pixel is at a level (lib/plate_cells.wgsl `plate_level`: the
// focus field's, read bilinearly, so it is continuous over every cell's border and in time) and shows the plates at the level's floor and ceiling, each the
// nearest resident plate of its cell's chain, mixed by the level's fraction. Plates are read bilinearly inside their content and gutter, so cells meet on exact
// borders at any magnification. The colour is premultiplied by the draw's alpha (lib/draw.wgsl: a world change's fade draws the new composition over the old by it).
// Each of the four texels a read blends is laid under the season shown first, as its alpha byte says (lib/season.wgsl `seasoned`): the plates are drawn at their
// version's month, and the leaves and the snow move on at every frame.

@group(0) @binding(2) var plate_colour: texture_2d_array<f32>;
// The season shown (web/src/season.ts). The kinds of the version the plates are of, a texel a kind of a square (`season.now`.z columns a square, then its far
// field's), in four bands, colours linear: the month shown's start colour and leaves left; its end colour and leaves left; the colour and the leaves left
// the version drew it with; how much snow the crowns hold (as closed and in leaf as they are) and the kind's height, m (its plants' mean, by their count).
@group(0) @binding(6) var season_kinds: texture_2d<f32>;
// The cells' frozen cover on dry ground, m of ice, and their temperature, K, of the three months the snow shown blends (`snow_shown`), a texel a square,
// in two bands.
@group(0) @binding(7) var season_snow: texture_2d<f32>;
// How far the month shown has come from its start (`u`), the frozen cover's melting point, K, the kinds a square, and whether the season is laid (1) or
// not (0: the plates hold none of it); the map's squares across and down, whether it is a globe (1: it repeats east and west), and a square's side, m;
// the dormant brown a crown shows where its leaves fell and no snow lies (linear, web/src/style.ts `BARE_RGB`).
struct SeasonShown { now: vec4f, map: vec4f, bare: vec4f }
@group(0) @binding(8) var<uniform> season: SeasonShown;

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> PlateCell { return plate_corner(i, n); }

// Square `s` on the map: round a globe east and west, else the nearest.
fn square_of(s: vec2i) -> vec2i {
  let n = vec2i(season.map.xy);
  let x = select(clamp(s.x, 0, n.x - 1), ((s.x % n.x) + n.x) % n.x, season.map.z > 0.0);
  return vec2i(x, clamp(s.y, 0, n.y - 1));
}

// The snow shown at the point `q` (squares from the map's corner): the cells' share and depth, m, of each of the three months `a`, `b`, `c` (`snow_of`,
// `snow_depth`) of each square, blended between the squares' centres as the live map blends the cells (land_state.wgsl `state_on`: the shares, not the
// frozen cover and the temperature, so a snowy square beside a bare one draws its share falling across the space between their centres, not at once along
// the line where the blended cover or temperature crosses what covers all or melts), and between the months as ½ mix(a, b, u) + ½ mix(b, c, u): a month's
// snow comes in over two blends of the clock, and as the months turn (web/src/season.ts) the value goes on where it stood; the line its share draws
// (`snow_line`); and how much of the map's own colour the point keeps at the world's edge (`edge_kept`).
struct SnowShown { share: f32, depth: f32, line: f32, kept: f32 }
fn snow_shown(q: vec2f) -> SnowShown {
  let p = q - 0.5;
  let i = vec2i(floor(p));
  let f = p - floor(p);
  let rows = i32(season.map.y);
  let melt = season.now.y;
  var s = vec3f(0.0);
  var d = vec3f(0.0);
  for (var k = 0; k < 4; k++) {
    let o = vec2i(k & 1, k >> 1);
    let at = square_of(i + o);
    let w = mix(1.0 - f.x, f.x, f32(o.x)) * mix(1.0 - f.y, f.y, f32(o.y));
    let ice = textureLoad(season_snow, at, 0).xyz;
    let t = textureLoad(season_snow, at + vec2i(0, rows), 0).xyz;
    s += w * vec3f(snow_of(ice.x, t.x, melt), snow_of(ice.y, t.y, melt), snow_of(ice.z, t.z, melt));
    d += w * vec3f(snow_depth(ice.x, t.x, melt), snow_depth(ice.y, t.y, melt), snow_depth(ice.z, t.z, melt));
  }
  let u = season.now.x;
  let share = 0.5 * mix(s.x, s.y, u) + 0.5 * mix(s.y, s.z, u);
  return SnowShown(share, 0.5 * mix(d.x, d.y, u) + 0.5 * mix(d.y, d.z, u), snow_line(share), edge_kept(q, season.map.xy));
}

// The half width of the snow's edge, in the line's units, on a plate whose texel is `e` m across, where the lines of the
// texels about a point differ by `across`: the patches' swing the texel does not show and their thinning at an edge
// (ragged.wgsl `meet_spread`, `SNOW_THIN`), and no less than half the change across a texel, so the edge is eased over
// a texel and far away fades as the patches under a texel do, not in specks.
fn snow_edge(e: f32, across: f32) -> f32 {
  return max(SNOW_PATCHY * max(meet_spread(e, SNOW_PATCH_M), SNOW_THIN), 0.5 * across);
}

// A kind of the version as the month shown sees it (`season_kinds`): its colour now less its version's (linear), the share of the leaves its version drew
// that it keeps now (it keeps them all where it has as many or more: the compose takes leaves away, never adds them, season.ts `carries`), how much snow
// its crowns hold, its height, m, and the luminance of its colour in the version.
struct KindShown { shift: vec3f, keep: f32, hold: f32, height: f32, lum: f32 }
fn kind_shown(s: vec2i, column: i32) -> KindShown {
  let at = vec2i(s.x * (i32(season.now.z) + 1) + column, s.y);
  let rows = i32(season.map.y);
  let start = textureLoad(season_kinds, at, 0);
  let end = textureLoad(season_kinds, at + vec2i(0, rows), 0);
  let drawn = textureLoad(season_kinds, at + vec2i(0, 2 * rows), 0);
  let stood = textureLoad(season_kinds, at + vec2i(0, 3 * rows), 0);
  let now = mix(start, end, season.now.x);
  return KindShown(now.rgb - drawn.rgb, select(1.0, now.w / drawn.w, now.w < drawn.w), stood.x, stood.y, dot(drawn.rgb, LUMA));
}
// The far field's crowns at `q` (squares from the map's corner), blended between the squares' centres as the field is.
fn field_shown(q: vec2f) -> KindShown {
  let p = q - 0.5;
  let i = vec2i(floor(p));
  let f = p - floor(p);
  var sum = KindShown(vec3f(0.0), 0.0, 0.0, 0.0, 0.0);
  for (var k = 0; k < 4; k++) {
    let o = vec2i(k & 1, k >> 1);
    let w = mix(1.0 - f.x, f.x, f32(o.x)) * mix(1.0 - f.y, f.y, f32(o.y));
    let e = kind_shown(square_of(i + o), i32(season.now.z));
    sum = KindShown(sum.shift + w * e.shift, sum.keep + w * e.keep, sum.hold + w * e.hold, sum.height + w * e.height, sum.lum + w * e.lum);
  }
  return sum;
}

// How much of a leaf's texel at `at` (metres from the map's corner, of a kind `height` m tall) has fallen where its kind keeps `keep` of the leaves its version drew:
// the leaves fall in sprays, as a plant's own (models.wgsl `model_plant`: `SPRAYS` across a crown about as wide as it is tall, a smooth noise), each texel from its
// own share of the loss, a smooth noise of the place (stream `LEAF_FALL_STREAM`, as that is of the sprite), over `LEAF_FALL_SPREAD` more of it, so about as many fall
// as the kind lost, in clumps, none at once in a frame, none with no loss and all with all lost.
const LEAF_FALL_STREAM = 490; const LEAF_FALL_SPREAD = 0.1;
fn fallen(keep: f32, at: vec2f, height: f32) -> f32 {
  let share = 0.5 + 0.5 * noise(at * (SPRAYS / max(height, 1e-3)), LEAF_FALL_STREAM).x;
  return clamp(((1.0 - keep) * (1.0 + LEAF_FALL_SPREAD) - share) / LEAF_FALL_SPREAD, 0.0, 1.0);
}

// The texel `c` (the plate's colour) at `texel` of its plate whose byte says `b` (lib/season.wgsl) at `q` (squares from the map's corner) under the snow
// shown `sn`: a ground's snow over it as far as the cells' line passes its own (`snow_over`), in the colour of snow lit as it is; a plant's colour (or the
// far field's crowns' share of it) moved by its kind's change since the version's month, as much as the texel is lit against its kind's colour (a leaf of
// the kind's colour becomes the new colour, lit as it was), the snow its crown holds on its lit leaves (`CROWN_SNOW`, as its leaves left hold it), its leaves fallen since the
// version's month (`fallen`; of the far field, the share of its crowns lost), the snow on the ground between the far field's crowns, and the snow that
// buries it as deep as it lies against its kind's height (`above_snow`). The plate holds no ground under a crown: where the leaves fell, and between the
// far field's crowns, the ground is the cells' snow on ground of their mean line, else the dormant brown (`season.bare`), lit as the leaf was.
fn seasoned(c: vec3f, b: SeasonByte, q: vec2f, sn: SnowShown, edge: f32) -> vec3f {
  if (b.is == SEASON_IS_NONE) { return c; }
  if (b.is == SEASON_IS_GROUND) { return mix(c, snow_seen(b.light), snow_over(b.line, sn.line, edge) * sn.kept); }
  let plant = b.is == SEASON_IS_PLANT;
  var e: KindShown;
  if (plant) { e = kind_shown(square_of(vec2i(floor(q - 0.5)) + b.corner), b.column); } else { e = field_shown(q); }
  let share = select(b.share, 1.0, plant);
  let drawn = unsrgb(unpainted(c));
  let lit = dot(drawn, LUMA) / max(e.lum, 1e-4);
  var lin = max(drawn + share * lit * e.shift, vec3f(0.0));
  let leaves = select(1.0, lit, plant);
  lin = mix(lin, SNOW * leaves, CROWN_SNOW * sn.share * e.hold * e.keep * share * smoothstep(SNOW_LIT.x, SNOW_LIT.y, leaves) * sn.kept);
  let lying = snow_seen(1.0);
  let under = snow_over(0.0, sn.line, edge) * sn.kept;
  let gone = select(share * (1.0 - e.keep), fallen(e.keep, q * season.map.w, e.height), plant);
  let bare = painted(srgb(season.bare.rgb * leaves));
  let below = mix(bare, lying, under);
  // Where the leaves fell, the crown's twigs lie over the ground (the bare twin's cover, `TWIN_COVER`); between the far field's crowns, the ground alone.
  let ground = select(below, mix(below, bare, TWIN_COVER), plant);
  let out = mix(mix(painted(srgb(lin)), ground, gone), lying, (1.0 - share) * under);
  return mix(out, lying, share * (1.0 - above_snow(sn.depth, e.height)) * sn.kept);
}

// The colour of chain entry `i` of the cell at the pixel: the four texels about its point blended, each laid under the season shown first, so the snow's
// edge runs between texels as finely as the plate holds the ground. The light and the far field's share are dithered (lib/season.wgsl `dither`): any
// four texels about a point hold the four quarters of a step, so each ground texel takes the mean light of the ground among them, and each texel of the
// far field the mean share. The snow's edge is as wide as the plate's texel and the change of the line across it say (`snow_edge`). (No mip levels: a
// plate is never shown much smaller.)
// The texel `o` (0 or 1 each way) of the four about the point `base` + ½ of a plate (in its texels), held inside it.
fn texel_of(base: vec2f, o: vec2i) -> vec2i { return clamp(vec2i(base) + o, vec2i(0), vec2i(PLATE_SIDE - 1)); }
fn plate_at(v: PlateCell, i: i32, sn: SnowShown) -> vec3f {
  let layer = i32(chain_slot(v, i) + 0.5);
  let t = stored(chain_point(v, i)) * f32(PLATE_SIDE) - 0.5;
  let base = floor(t);
  let f = t - base;
  var c: array<vec4f, 4>;
  var b: array<SeasonByte, 4>;
  var light = vec2f(0.0);
  var lines = vec2f(SNOW_LINE_HELD, -SNOW_LINE_HELD);
  var field = vec2f(0.0);
  for (var k = 0; k < 4; k++) {
    let o = vec2i(k & 1, k >> 1);
    c[k] = textureLoad(plate_colour, texel_of(base, o), layer, 0);
    b[k] = season_byte(c[k]);
    if (b[k].is == SEASON_IS_GROUND) { light += vec2f(b[k].light, 1.0); lines = vec2f(min(lines.x, b[k].line), max(lines.y, b[k].line)); }
    if (b[k].is == SEASON_IS_FIELD) { field += vec2f(b[k].share, 1.0); }
  }
  let texel_m = season.map.w * v.squares / (exp2(-chain_k(v, i)) * f32(PLATE_PX));
  let edge = snow_edge(texel_m, max(lines.y - lines.x, 0.0));
  var sum = vec3f(0.0);
  for (var k = 0; k < 4; k++) {
    let o = vec2f(f32(k & 1), f32(k >> 1));
    var rgb = c[k].rgb;
    if (season.now.w > 0.0) {
      var e = b[k];
      if (e.is == SEASON_IS_GROUND) { e.light = light.x / light.y; }
      if (e.is == SEASON_IS_FIELD) { e.share = field.x / field.y; }
      rgb = seasoned(rgb, e, chain_square(v, i, base + o), sn, edge);
    }
    sum += mix(1.0 - f.x, f.x, o.x) * mix(1.0 - f.y, f.y, o.y) * rgb;
  }
  return sum;
}

@fragment fn fs(v: PlateCell) -> @location(0) vec4f {
  let below = plate_below(v, plate_level(v));
  let near = min(i32(floor(below)), PLATE_CHAIN - 2);
  let share = below - f32(near);
  var sn = SnowShown(0.0, 0.0, -SNOW_LINE_MOST, 1.0);
  if (season.now.w > 0.0) { sn = snow_shown((v.place.xy + v.local) * v.squares); }
  var colour = plate_at(v, near, sn);
  if (share > 0.0) { colour = mix(colour, plate_at(v, near + 1, sn), share); }
  return vec4f(colour * draw.alpha, draw.alpha);
}
