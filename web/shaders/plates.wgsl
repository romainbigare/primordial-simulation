// uses: draw.wgsl water.wgsl style.wgsl ragged.wgsl season.wgsl plate_cells.wgsl
// The slow layer's plates (web/src/plate-compose.ts) on the screen, one instanced draw: each pixel is at a level (lib/plate_cells.wgsl `plate_level`: the
// focus field's, read bilinearly, so it is continuous over every cell's border and in time) and shows the plates at the level's floor and ceiling, each the
// nearest resident plate of its cell's chain, mixed by the level's fraction. Plates are read bilinearly inside their content and gutter, so cells meet on exact
// borders at any magnification. The colour is premultiplied by the draw's alpha (lib/draw.wgsl: a world change's fade draws the new composition over the old by it).
// The four texels a read blends are laid under the season shown first, as their alpha bytes say (lib/season.wgsl `season_byte`): each ground texel on its own, the leaves'
// texels once together (`plate_at`). The plates are drawn at their version's month, and the leaves and the snow move on at every frame. What is smooth over the pixel (the snow
// shown, the far field's kind) is read once for it (`fs`), whatever the texels and the two levels it blends.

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
// (`snow_line`); how much of the map's own colour the point keeps at the world's edge (`edge_kept`); and the colour of snow lying on flat ground there
// (`snow_seen`). It is smooth over the pixel: it is read once for it, at its own point, not once for each texel and each level.
struct SnowShown { share: f32, depth: f32, line: f32, kept: f32, lying: vec3f }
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
  return SnowShown(share, 0.5 * mix(d.x, d.y, u) + 0.5 * mix(d.y, d.z, u), snow_line(share), edge_kept(q, season.map.xy), snow_seen(1.0));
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
// The far field's crowns at `q` (squares from the map's corner), blended between the squares' centres as the field is. Smooth over the pixel as the snow is:
// read once for it, and only where a texel of it is a far field's.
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

// The texel `c` (the plate's colour) of ground at the point whose byte says `line`, laid under the snow shown `sn`: the snow over it as far as the cells' line passes its
// own (`snow_over`, eased over `edge`), in the colour `snow` of snow lit as the ground around it is.
fn ground_seasoned(c: vec3f, line: f32, snow: vec3f, sn: SnowShown, edge: f32) -> vec3f {
  return mix(c, snow, snow_over(line, sn.line, edge) * sn.kept);
}

// The colour `c` (the plate's) of the leaves' texels of a pixel's four, blended: plants' leaves and the far field's crowns, of the kind `e` (the kinds of the texels, blended), where
// the plants' share of them is `plant` and the crowns cover `share` of them, and the share `gone` of them has fallen. It is moved by its kind's change since the version's
// month, as much as it is lit against its kind's colour (a leaf of the kind's colour becomes the new colour, lit as it was), the snow its crown holds on its lit leaves
// (`CROWN_SNOW`, as its leaves left hold it), its leaves fallen since the version's month (`fallen`; of the far field, the share of its crowns lost), the snow on the
// ground between the far field's crowns, and the snow that buries it as deep as it lies against its kind's height (`above_snow`). The plate holds no ground under a crown:
// where the leaves fell, and between the far field's crowns, the ground is the cells' snow on ground of their mean line, else the dormant brown (`season.bare`), lit as
// the leaf was, and under a plant the crown's twigs lie over it (the bare twin's cover, `TWIN_COVER`). Where no leaf fell the ground is not worked out.
fn leaves_seasoned(c: vec3f, e: KindShown, plant: f32, share: f32, gone: f32, sn: SnowShown, edge: f32) -> vec3f {
  let drawn = unsrgb(unpainted(c));
  let lit = dot(drawn, LUMA) / max(e.lum, 1e-4);
  var lin = max(drawn + share * lit * e.shift, vec3f(0.0));
  let leaves = mix(1.0, lit, plant);
  lin = mix(lin, SNOW * leaves, CROWN_SNOW * sn.share * e.hold * e.keep * share * smoothstep(SNOW_LIT.x, SNOW_LIT.y, leaves) * sn.kept);
  var out = painted(srgb(lin));
  let under = snow_over(0.0, sn.line, edge) * sn.kept;
  if (gone > 0.0) {
    let bare = painted(srgb(season.bare.rgb * leaves));
    out = mix(out, mix(mix(bare, sn.lying, under), bare, TWIN_COVER * plant), gone);
  }
  out = mix(out, sn.lying, (1.0 - share) * under);
  return mix(out, sn.lying, share * (1.0 - above_snow(sn.depth, e.height)) * sn.kept);
}

// The four texels (from `base`, in the plate's texels, and the point's place `f` between them) of chain entry `i` of the cell at the pixel about its point (no mip levels: a plate is never shown much smaller), what the season says of each,
// and what the four say together: the texels' colours and bytes (lib/season.wgsl `season_byte`; none where the season is not laid), the mean light of the ground
// among them and the mean share of the far field (the light and the share are dithered: any four texels about a point hold the four quarters of a step, so
// each ground texel takes the mean light of the ground among them, and each texel of the far field the mean share), the least and the most of the ground's
// lines, and whether any texel is ground or the far field's.
struct PlateRead { c: array<vec4f, 4>, b: array<SeasonByte, 4>, base: vec2f, f: vec2f, light: f32, share: f32, lines: vec2f, field: bool, ground: bool }

// The texel `o` (0 or 1 each way) of the four about the point `base` + ½ of a plate (in its texels), held inside it.
fn texel_of(base: vec2f, o: vec2i) -> vec2i { return clamp(vec2i(base) + o, vec2i(0), vec2i(PLATE_SIDE - 1)); }

fn plate_read(v: PlateCell, i: i32) -> PlateRead {
  let layer = i32(chain_slot(v, i) + 0.5);
  let t = stored(chain_point(v, i)) * f32(PLATE_SIDE) - 0.5;
  let base = floor(t);
  var r: PlateRead;
  r.base = base;
  r.f = t - base;
  var light = vec2f(0.0);
  var field = vec2f(0.0);
  r.lines = vec2f(SNOW_LINE_HELD, -SNOW_LINE_HELD);
  for (var k = 0; k < 4; k++) {
    r.c[k] = textureLoad(plate_colour, texel_of(base, vec2i(k & 1, k >> 1)), layer, 0);
    if (season.now.w > 0.0) {
      r.b[k] = season_byte(r.c[k]);
      if (r.b[k].is == SEASON_IS_GROUND) { light += vec2f(r.b[k].light, 1.0); r.lines = vec2f(min(r.lines.x, r.b[k].line), max(r.lines.y, r.b[k].line)); }
      if (r.b[k].is == SEASON_IS_FIELD) { field += vec2f(r.b[k].share, 1.0); }
    }
  }
  r.light = light.x / max(light.y, 1.0);
  r.share = field.x / max(field.y, 1.0);
  r.ground = light.y > 0.0;
  r.field = field.y > 0.0;
  return r;
}

// The colour of chain entry `i` of the cell at the pixel: its four texels `r` about the point, each laid under the season shown, and blended. A ground texel is laid on its
// own: the snow's edge runs between texels as finely as the plate holds the ground, and the ground takes the snow lit as the ground among the four is; the edge is as
// wide as the plate's texel and the change of the line across it say (`snow_edge`). The leaves' texels (plants' and far field's) are laid once, from what they blend to
// (`leaves_seasoned`): their colour, their kinds (a plant's kind is read once where its texels share one), their cover and the share of them that fell, each texel's by its
// place (`fallen`), so the leaves' fall is as fine as the plate's texel.
fn plate_at(v: PlateCell, i: i32, r: PlateRead, sn: SnowShown, field: KindShown) -> vec3f {
  let texel_m = season.map.w * v.squares / (exp2(-chain_k(v, i)) * f32(PLATE_PX));
  var edge = 0.0;
  var ground_snow = vec3f(0.0);
  if (season.now.w > 0.0) {
    edge = snow_edge(texel_m, max(r.lines.y - r.lines.x, 0.0));
    if (r.ground) { ground_snow = snow_seen(r.light); }
  }
  var plant_kind = KindShown(vec3f(0.0), 1.0, 0.0, 0.0, 1.0);
  var plant_at = vec3i(-1);
  var sum = vec3f(0.0);
  var leaf = vec3f(0.0);
  var kinds = KindShown(vec3f(0.0), 0.0, 0.0, 0.0, 0.0);
  // The leaves' weight, their plants' share of it, the cover and the share fallen, each weighted.
  var weight = vec4f(0.0);
  for (var k = 0; k < 4; k++) {
    let o = vec2f(f32(k & 1), f32(k >> 1));
    let w = mix(1.0 - r.f.x, r.f.x, o.x) * mix(1.0 - r.f.y, r.f.y, o.y);
    let b = r.b[k];
    let rgb = r.c[k].rgb;
    if (b.is == SEASON_IS_GROUND) {
      sum += w * ground_seasoned(rgb, b.line, ground_snow, sn, edge);
    } else if (b.is == SEASON_IS_NONE) {
      sum += w * rgb;
    } else {
      let plant = b.is == SEASON_IS_PLANT;
      let q = chain_square(v, i, r.base + o);
      let at = vec3i(square_of(vec2i(floor(q - 0.5)) + b.corner), b.column);
      if (plant && any(at != plant_at)) { plant_kind = kind_shown(at.xy, at.z); plant_at = at; }
      var kind = field;
      if (plant) { kind = plant_kind; }
      var gone = r.share * (1.0 - kind.keep);
      if (plant) { gone = 0.0; if (kind.keep < 1.0) { gone = fallen(kind.keep, q * season.map.w, kind.height); } }
      leaf += w * rgb;
      kinds = KindShown(kinds.shift + w * kind.shift, kinds.keep + w * kind.keep, kinds.hold + w * kind.hold, kinds.height + w * kind.height, kinds.lum + w * kind.lum);
      weight += w * vec4f(1.0, select(0.0, 1.0, plant), select(r.share, 1.0, plant), gone);
    }
  }
  if (weight.x > 0.0) {
    let m = 1.0 / weight.x;
    let blended = KindShown(m * kinds.shift, m * kinds.keep, m * kinds.hold, m * kinds.height, m * kinds.lum);
    sum += weight.x * leaves_seasoned(m * leaf, blended, m * weight.y, m * weight.z, m * weight.w, sn, edge);
  }
  return sum;
}

@fragment fn fs(v: PlateCell) -> @location(0) vec4f {
  let below = plate_below(v, plate_level(v));
  let near = min(i32(floor(below)), PLATE_CHAIN - 2);
  let share = below - f32(near);
  let q = (v.place.xy + v.local) * v.squares;
  var sn = SnowShown(0.0, 0.0, -SNOW_LINE_MOST, 1.0, vec3f(0.0));
  if (season.now.w > 0.0) { sn = snow_shown(q); }
  var field = KindShown(vec3f(0.0), 1.0, 0.0, 0.0, 1.0);
  var field_read = false;
  var colour = vec3f(0.0);
  for (var l = 0; l < 2; l++) {
    let weight = select(1.0 - share, share, l == 1);
    if (weight <= 0.0) { continue; }
    let r = plate_read(v, near + l);
    if (r.field && !field_read) { field = field_shown(q); field_read = true; }
    colour += weight * plate_at(v, near + l, r, sn, field);
  }
  return vec4f(colour * draw.alpha, draw.alpha);
}
