// Things lying on the ground up close (web/src/detail.ts): rocks, fallen wood and dead bushes, a channel's
// boulders and driftwood, rendered models (tex.wgsl, sprites.wgsl) standing on their foot over the ground's photographs
// (detail.wgsl); and the photographs of a channel's bed (`bed_photos`).

// Things lying on the ground (rendered models, tex.wgsl), standing on their foot with their shadow away from the
// sun. Sorts of like size share a lattice (a pixel reads one lattice, not one a sort): each cell holds at most one thing,
// of the sort its own draw picks by the weights the place gives the sorts, a size between its sort's two by its own draw
// (more small than large). The big lattice (cells `BIG_CELL_M` m) holds rocks where the ground is bare, rocky, steep or
// loose, fallen trunks and branches under crowns and, fewer, on dry open ground
// (`WOOD_DRY`); the small lattice (`SMALL_CELL_M` m) holds dead bushes on
// dry bare ground and pebbles; driftwood has its own on a channel's bars; its boulders where it moves large stones
// (`bed_rocks`); cobbles on a shore of pebbles (`COBBLE_CELL_M`). Each sort's number is a density, things in 100 m²
// where the ground suits it most; `per_cell` turns it into the expected things in a cell.
const BIG_CELL_M = 3.0; const SMALL_CELL_M = 0.66;
// The foot lies within this inset and span of its lattice cell.
const FOOT_INSET = 0.1; const FOOT_SPAN = 0.8;
const ROCK_PER_100M2 = 9.8; const ROCK_M = vec2f(0.49, 1.62);
const PEBBLE_PER_100M2 = 161.0; const PEBBLE_M = vec2f(0.09, 0.37);
const WOOD_PER_100M2 = 0.56; const WOOD_M = vec2f(1.5, 3.0); const WOOD_DRY = 0.35;
const DEAD_BUSH_PER_100M2 = 2.8; const DEAD_BUSH_M = vec2f(0.38, 0.68);
// Rocks follow the depth of the loose ground: where it is thinner than `ROCK_LOOSE_M.x` the rocks are drawn as large as
// `ROCK_M`, where it is deeper than `.y` as large as `ROCK_DEEP` of it.
const ROCK_LOOSE_M = vec2f(0.1, 1.0); const ROCK_DEEP = 0.71;
// A rock wider than `GROUP_FROM_M` lies in a group in `GROUP_SHARE` of the cells: one or two smaller rocks, `GROUP_SIZE`
// of its width, south of it by up to `GROUP_REACH` of its width.
const GROUP_FROM_M = 0.14; const GROUP_SHARE = 0.72; const GROUP_SIZE = vec2f(0.32, 0.66); const GROUP_REACH = 1.02;
// Sand holds `1 - SAND_BARE` as many rocks and dead bushes as other bare ground.
const SAND_BARE = 0.6;
// Pressed ground (`Spot.trail`: a trail's tread, a print's sole) holds `PACKED_OPEN` fewer loose stones, which are pressed flush, and no dead wood, which is trodden to splinters.
const PACKED_OPEN = 0.8;
// Driftwood stranded on a channel's bars (river_spots.wgsl `DRIFTWOOD_UP`): logs and branches in cells of `DRIFTWOOD_CELL_M` m, one in
// `DRIFTWOOD_FILL` of them, `DRIFTWOOD_M` m long.
const DRIFTWOOD_CELL_M = 6.0; const DRIFTWOOD_FILL = 0.5; const DRIFTWOOD_M = vec2f(1.2, 4.5);
// Drift left above the swash fades toward grey wood, warmer where the coast is warm.
// Its sparse cells leave long reaches of sand open.
const SHELL_WOOD_FILL = 0.8; const SHELL_WOOD_BLEACH = 0.32;
const COOL_DRIFTWOOD = vec3f(0.53, 0.51, 0.46);
// Cobbles worn round lie over a shore of pebbles (colour_spot.wgsl `shore_grain`), larger than its pebbles: in cells of
// `COBBLE_CELL_M` m, one in `COBBLE_FILL` of them, `COBBLE_SIZE_M` m across, as wet as the shore is soaked (the waves and the
// swash leave the coarsest stones on top of a beach of pebbles: from memory).
const COBBLE_CELL_M = 0.76; const COBBLE_FILL = 0.58; const COBBLE_SIZE_M = vec2f(0.12, 0.46);
// A thing's shadow: a seam `CONTACT` of its width wide and deep (`CONTACT_UP` of it north of its foot, under it)
// `CONTACT_DARK` dark where it sits in the ground, and the shade it casts, `OBJECT_SHADOW` dark, `CAST` of its width
// across, its middle at `CAST_AT` of its width from its foot (east and a little north: mostly under it).
// The shoulders of large objects hide low growth. Their feet sit behind it.
var<private> object_cover: f32;
const SHOULDER_M = vec2f(0.22, 0.46);
const CONTACT = vec2f(0.5, 0.145); const CONTACT_UP = 0.1; const CONTACT_DARK = 0.80;
const OBJECT_SHADOW = 0.54; const CAST = vec2f(0.6, 0.22); const CAST_AT = vec2f(0.22, -0.06);
// Each sort's sprites (sprites.wgsl): rocks, wood (a fallen trunk and branches), dead bushes, worn rocks
// under moss, driftwood, stones worn round.
const ROCK_SORT = 0; const WOOD_SORT = 1; const DEAD_BUSH_SORT = 2; const MOSSY_ROCK_SORT = 3; const DRIFTWOOD_SORT = 4;
const COBBLE_SORT = 5; const SHELL_WOOD_SORT = 6;
fn sort_sprite(sort: i32, k: u32) -> i32 {
  if (sort == ROCK_SORT) { return ROCK_FROM + i32(k % u32(ROCK_N)); }
  if (sort == COBBLE_SORT) { return COBBLE_FROM + i32(k % u32(COBBLE_N)); }
  if (sort == MOSSY_ROCK_SORT) { return SHORE_ROCK_FROM + i32(k % u32(SHORE_ROCK_N)); }
  if (sort == DRIFTWOOD_SORT || sort == SHELL_WOOD_SORT) { return DRIFTWOOD_FROM + i32(k % u32(DRIFTWOOD_N)); }
  if (sort == WOOD_SORT) { return WOOD_FROM + i32(k % u32(WOOD_N)); }
  return DEAD_BUSH_FROM + i32(k % u32(DEAD_BUSH_N));
}
// A sprite's height over its width.
fn thing_aspect(s: i32) -> f32 { return model_h(s) / model_w(s); }

// The stones of the ground are drawn here (stone.wgsl `stones`).
fn stone_sprites() -> bool { return true; }
// The scan supplies the silhouette, facets and mineral pattern. Atlas mips are
// averaged with coverage as weights (detail-worker.ts). Colour is unpremultiplied,
// so the coarsest mip already holds the lit mean, including at the stone's edge.
// Keep the stone within STONE_GRAIN of that mean. A little dome light ties its
// faces to the map's sun. Foreshorten buried stones to keep the rounded outline at the foot.
const STONE_GRAIN = vec2f(0.32, 1.72); const STONE_SHADING = 0.28; const STONE_SPRITE_SHADE = 0.78;
// Fine fractures from the rock photograph, tiled at STONE_GRAIN_M on the stone
// with a different offset per stone. Read them only where the grain resolves.
const STONE_GRAIN_M = 1.6; const STONE_SPECKLE = 0.12;
fn stone_sprite(out: vec4f, p: Placed, s: Stony, e: f32, shows_all: f32, tone_bed: vec3f, water: Awash) -> vec4f {
  let r = s.small * p.r;
  let wide = 2.0 * r;
  let shows = shows_all * stone_seen(wide, water);
  let tone = stone_own(tone_bed, p);
  let v = p.v / r;
  let shade = STONE_SPRITE_SHADE * STONE_SHADOW * (1.0 - smoothstep(0.3, 1.0, length(v + STONE_SHADOW_REACH * LIGHT.xy / length(LIGHT.xy))));
  let w = lowbias_mix(p.x);
  let k = select(ROCK_FROM + i32((w >> 10u) % u32(ROCK_N)), COBBLE_FROM + i32((w >> 10u) % u32(COBBLE_N)), f32(w & 1023u) / 1024.0 < s.worn);
  let h = wide * model_h(k) / model_w(k) * max(0.4, 1.0 - s.sunk);
  let uv = vec2f(p.v.x / wide + 0.5, 0.5 + p.v.y / h);
  var a = 0.0;
  var t = vec4f(0.0);
  if (all(uv >= vec2f(0.0)) && uv.x <= 1.0 && uv.y <= 1.0) {
    t = model_texel(k, uv, (e + stone_blur(wide, water)) / wide);
    a = t.a;
  }
  let seam = 1.0 - smoothstep(0.24, 1.0, length((uv - vec2f(0.5, 0.87)) / vec2f(0.53, 0.25)));
  let dst = mix(out, vec4f(0.0, 0.0, 0.0, 1.0), select(max(shade, CONTACT_DARK * seam), 0.38 * shade, water.depth > 0.0) * stone_shadow(wide, water) * shows * (1.0 - a));
  if (a <= 0.0) { return dst; }
  let whole = model_texel(k, vec2f(0.5), 1.0);
  let grain = clamp(t.rgb / max(whole.rgb, vec3f(1e-4)), vec3f(STONE_GRAIN.x), vec3f(STONE_GRAIN.y));
  let light = mix(1.0, dome_relative(v), STONE_SHADING);
  let lit = dot(grain, LUMA) * light;
  var speckle = 1.0;
  let fine = shows_at(STONE_GRAIN_M / 16.0, e);
  if (fine > 0.0) {
    let offset = vec2f(f32(w & 255u), f32((w >> 8u) & 255u)) / 256.0;
    let veins = photo_light(ROCK_TEX, offset + p.v / STONE_GRAIN_M, e / STONE_GRAIN_M);
    speckle = mix(1.0, clamp(veins, STONE_GRAIN.x, STONE_GRAIN.y), STONE_SPECKLE * fine);
  }
  let face = stone_face(mix(tone * grain, t.rgb, 0.75) * light * speckle, lit, s, 2.0 * uv - 1.0, wide, water, e);
  return mix(dst, vec4f(face.rgb, 1.0), a * shows * face.a);
}

// One sort of things on a lattice: its sort, its width in m (the smallest and the largest), and how many a cell holds
// where it is drawn (the sort's density times the cell's area times how much the place suits it).
struct Kind { sort: i32, size: vec2f, n: f32 }
// The things strewn over the ground on one lattice: its cell, m, a rock `wet` wet (stone.wgsl `wet_stone`), its stream of
// the world's random numbers, and its three sorts.
struct Strewn { cell_m: f32, wet: f32, k: i32, a: Kind, b: Kind, c: Kind }

const NO_KIND = Kind(0, vec2f(0.0), 0.0);
// A lattice of one sort: one in `fill` of its cells as far as `many` (0..1) says the ground suits it.
fn single(sort: i32, cell_m: f32, fill: f32, size: vec2f, many: f32, wet: f32, k: i32) -> Strewn {
  return Strewn(cell_m, wet, k, Kind(sort, size, fill * many), NO_KIND, NO_KIND);
}
// The things a cell of `cell_m` m holds on average where `per_100m2` of the sort lie in 100 m².
fn per_cell(per_100m2: f32, cell_m: f32) -> f32 { return 0.01 * per_100m2 * cell_m * cell_m; }
// The widest thing of the sort, m (0: none lie).
fn widest(k: Kind) -> f32 { return select(0.0, k.size.y, k.n > 0.0); }

// Thing of sprite `s` (of `sort`) `w` cells across at `v` cells from its foot, `share` of it there (0..1, `presence`),
// drawn over `out` as a thing (draw.wgsl `as_thing`): its colour and its shadow depart from the ground's by its share. Its shadow: a
// dark seam where it sits in the ground, and the shade it casts away from the sun from under it, most of it hidden by the
// thing itself.
fn lay(out0: vec3f, p: Spot, sort: i32, s: i32, v: vec2f, w: f32, cell_m: f32, wet: f32, share: f32) -> vec3f {
  var out = out0;
  let seen = as_thing(w * cell_m, p.e) * share;
  if (seen <= 0.0) { return out; }
  let h = w * thing_aspect(s);
  let contact = length((v - vec2f(0.0, -CONTACT_UP * w)) / vec2f(CONTACT.x * w, CONTACT.y * w));
  let shade = length((v - CAST_AT * w) / (CAST * w));
  out *= 1.0 - seen * (1.0 - (1.0 - CONTACT_DARK * (1.0 - smoothstep(0.5, 1.0, contact))) * (1.0 - OBJECT_SHADOW * (1.0 - smoothstep(0.4, 1.0, shade))));
  var uv = vec2f(v.x / w + 0.5, 1.0 + v.y / h);
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { return out; }
  let t = model_texel(s, uv, p.e / (w * cell_m));
  let solid = seen * t.a * smoothstep(SHOULDER_M.x, SHOULDER_M.y, w * cell_m);
  object_cover = max(object_cover, solid * (1.0 - smoothstep(0.69, 1.0, uv.y)));
  let lit = dot(t.rgb, LUMA) / max(dot(model_texel(s, uv, 1.0).rgb, LUMA), 1e-4);
  // (On a burn's fresh char a thing is charred as the stones are, burn.wgsl `sooted`.)
  let faded = mix(COOL_DRIFTWOOD, SHELL_SAND, ease(TROPICAL_K.x, TROPICAL_K.y, p.t));
  let wood = mix(t.rgb, faded * lit, SHELL_WOOD_BLEACH);
  let rgb = sooted(wet_stone(select(t.rgb, wood, sort == SHELL_WOOD_SORT), lit, wet, 0.0), p);
  return mix(out, rgb, t.a * seen);
}

// The smaller piece `m` (0 or 1) of a group around a thing `w` cells across at `foot` in cell `c`, over `out`;
// the pixel is `at` cells from the cell's corner.
fn group_piece(out: vec3f, p: Spot, at: vec2f, c: vec2i, k: i32, foot: vec2f, w: f32, cell_m: f32, wet: f32, share: f32, m: i32, sort: i32) -> vec3f {
  let z = lowbias(c, k + 2 + m);
  let near = vec2f(f32(z & 255u) / 255.0 * 2.0 - 1.0, f32((z >> 8u) & 255u) / 255.0);
  let size = w * mix(GROUP_SIZE.x, GROUP_SIZE.y, f32((z >> 16u) & 255u) / 255.0);
  let reach = select(GROUP_REACH, GROVE_REACH, sort == WOOD_SORT);
  return lay(out, p, sort, sort_sprite(sort, z >> 26u), at - (foot + near * reach * w), size, cell_m, wet, share);
}

// One candidate occupies the middle two cells on each axis of a four-cell block.
const SCENE_BLOCK_SHIFT = 2u;
const GROVE_LITTER = 0.18;
const GROVE_REACH = 0.4; const GROVE_WIDTH = vec2f(0.8, 1.0);
const GROVE_LIT_OFFSET = 0.3; const GROVE_LIT_RADIUS = vec2f(0.25, 0.65);
// Partial crowns and open ground allow a fallen-wood group.
const GROVE_CANOPY_IN = vec2f(0.15, 0.3); const GROVE_CANOPY_OUT = vec2f(0.7, 0.85);
const GROVE_TRAIL = vec2f(0.0, 0.1); const GROVE_ROCK = vec2f(0.1, 0.3);
const GROVE_SAND = vec2f(0.0, 0.2); const GROVE_RIVER = vec2f(0.0, 0.2);
const GROVE_SWASH = vec2f(0.0, 0.2);
fn scene_candidate(c: vec2i, k: i32) -> bool {
  let block = c >> vec2u(SCENE_BLOCK_SHIFT);
  let local = c & vec2i((1i << SCENE_BLOCK_SHIFT) - 1i);
  let choice = lowbias(block, k);
  return all(local == vec2i(1 + i32(choice & 1u), 1 + i32((choice >> 1u) & 1u)));
}

// A lattice holding fewer things than `NEARLY_NONE` a cell is not drawn.
const NEARLY_NONE = 0.005;
// How much of a thing of draw `h` (0..1) a cell holds where the lattice holds `total` things a cell: it lies in the cell
// where `h` is under `total` (the draw's rule), eased over `PRESENCE_REL` of `total` either side of `h`'s edge, so where
// the place's suit for the sort changes across a thing it fades whole, and no line of the field cuts its sprite (the
// mean number of things a cell holds is the same).
const PRESENCE_REL = 0.055;
fn presence(h: f32, total: f32) -> f32 { return clamp(0.5 + (total - h) / (2.0 * PRESENCE_REL * total), 0.0, 1.0); }

// Ground of colour g at spot p with the things `t` over it.
fn scatter(g: vec3f, p: Spot, t: Strewn, anchor: LandscapeAnchor) -> vec3f {
  let total = t.a.n + t.b.n + t.c.n;
  let most = max(max(widest(t.a), widest(t.b)), widest(t.c));
  if (total <= NEARLY_NONE || thing_unseen(most) || as_thing(most, p.e) <= 0.0) { return g; }
  let cell_m = t.cell_m;
  let l = lat_axes(cell_m, vec2f(0.0));
  var out = g;
  // From the farthest (north) to the nearest; a thing reaches up into the cell north of its foot, its shadow into the
  // cell south of it.
  for (var j = -1; j <= rolled(1); j++) {
    for (var i = -1; i <= 1; i++) {
      let c = l.i + vec2i(i, j);
      let x = lowbias(c, t.k);
      let share = presence(f32(x & 1023u) / 1024.0, total);
      if (share <= 0.0) { continue; }
      let y = lowbias(c, t.k + 1);
      let pick = f32((y >> 8u) & 1023u) / 1024.0 * total;
      var kind = t.c;
      if (pick < t.a.n) { kind = t.a; } else if (pick < t.a.n + t.b.n) { kind = t.b; }
      if (kind.sort == SHELL_WOOD_SORT && !scene_candidate(c, scene_stream(440))) { continue; }
      let at = l.f - vec2f(f32(i), f32(j));
      let foot = vec2f(f32((x >> 10u) & 255u), f32((x >> 18u) & 255u)) / 256.0 * FOOT_SPAN + FOOT_INSET;
      let w = mix(kind.size.x, kind.size.y, pow(f32(y & 255u) / 255.0, 2.0)) / cell_m;
      let sprite = sort_sprite(kind.sort, x >> 26u);
      var grove_stream = 0;
      var opening = 0.0;
      if (kind.sort == WOOD_SORT) {
        grove_stream = scene_stream(t.k + 9);
        if (scene_candidate(c, grove_stream)) {
          opening = landscape_family(anchor, LANDSCAPE_FOREST) * smoothstep(GROVE_CANOPY_IN.x, GROVE_CANOPY_IN.y, p.canopy)
            * (1.0 - smoothstep(GROVE_CANOPY_OUT.x, GROVE_CANOPY_OUT.y, p.canopy))
            * (1.0 - smoothstep(GROVE_TRAIL.x, GROVE_TRAIL.y, p.trail))
            * (1.0 - smoothstep(GROVE_ROCK.x, GROVE_ROCK.y, p.rock))
            * (1.0 - smoothstep(GROVE_SAND.x, GROVE_SAND.y, p.sand))
            * (1.0 - smoothstep(GROVE_RIVER.x, GROVE_RIVER.y, p.river))
            * (1.0 - smoothstep(GROVE_SWASH.x, GROVE_SWASH.y, p.swash.x))
            * select(1.0, 0.0, p.depth > 0.0);
        }
      }
      var ordinary = out;
      if (opening < 1.0) { ordinary = lay(out, p, kind.sort, sprite, at - foot, w, cell_m, t.wet, share); }
      if (opening > 0.0) {
        let z = lowbias(c, grove_stream + 1);
        let trunk = mix(GROVE_WIDTH.x, GROVE_WIDTH.y, f32(z & 255u) / 255.0) * kind.size.y / cell_m;
        let lit_side = at - foot - normalize(LIGHT.xy) * trunk * GROVE_LIT_OFFSET;
        let litter = 1.0 - smoothstep(GROVE_LIT_RADIUS.x, GROVE_LIT_RADIUS.y, length(lit_side / trunk));
        var grouped = mix(out, min(out * (1.0 + GROVE_LITTER), vec3f(1.0)), litter * share * as_thing(trunk * cell_m, p.e));
        grouped = lay(grouped, p, kind.sort, sprite, at - foot, trunk, cell_m, t.wet, share);
        grouped = group_piece(grouped, p, at, c, grove_stream, foot, trunk, cell_m, t.wet, share, 0, kind.sort);
        if ((z >> 27u) % 2u == 1u) { grouped = group_piece(grouped, p, at, c, grove_stream, foot, trunk, cell_m, t.wet, share, 1, kind.sort); }
        out = mix(ordinary, grouped, opening);
      } else { out = ordinary; }
      if ((kind.sort == ROCK_SORT || kind.sort == COBBLE_SORT) && w * cell_m > GROUP_FROM_M && f32((y >> 19u) & 255u) / 256.0 < GROUP_SHARE) {
        out = group_piece(out, p, at, c, t.k, foot, w, cell_m, t.wet, share, 0, kind.sort);
        if ((y >> 27u) % 2u == 1u) { out = group_piece(out, p, at, c, t.k, foot, w, cell_m, t.wet, share, 1, kind.sort); }
      }
    }
  }
  return out;
}

// The widest thing any lattice lays, m: no draw shows one from `THING_PX.x` pixels of this size a pixel on.
const THINGS_MOST_M = max(max(WOOD_M.y, DRIFTWOOD_M.y), max(ROCK_M.y, BED_ROCK_CELL_M));
// Minor clumps of debris leave open soil between groups of stones.
const STONE_PATCH_M = 3.6; const STONE_PATCH_STREAM = 127;
const STONE_SPARSE = 0.50; const STONE_PATCH_SWING = 0.48;
// The things lying on ground of colour g at spot p, where the plants leave `bare` of it bare.
fn objects(g: vec3f, p: Spot, bare: f32, wrack: f32, anchor: LandscapeAnchor) -> vec3f {
  if (!models_ready() || thing_unseen(THINGS_MOST_M)) { return g; }
  let canopy = min(p.canopy, 1.0);
  let open = bare * (1.0 - SAND_BARE * p.sand) * (1.0 - canopy) * (1.0 - PACKED_OPEN * p.trail);
  // Smaller stones persist under partial canopy. Moist banks and exposed slopes
  // collect more pieces. Bare ground controls the final occlusion by actual plants.
  let bank = max(p.stony, max(p.wash, soaked(p)));
  let exposed = max(p.rock, max(ease(0.15, 0.6, p.slope), ease(1.0, 0.1, p.loose)));
  let clump = noise_l(lat_turned(STONE_PATCH_M, vec2f(0.4)), STONE_PATCH_STREAM).x;
  let supply = mix(STONE_SPARSE, 1.0, max(saturate(bank), exposed));
  let stony = (1.0 - SAND_BARE * p.sand) * (1.0 - 0.48 * canopy) * (1.0 - PACKED_OPEN * p.trail)
    * saturate(supply + STONE_PATCH_SWING * clump);
  let dry = ease(0.4, 0.1, p.wet) * open;
  let wood = p.dead_wood * max(canopy, WOOD_DRY * dry) * (1.0 - p.sand) * (1.0 - p.trail);
  let big = per_cell(1.0, BIG_CELL_M);
  let small = per_cell(1.0, SMALL_CELL_M);
  let rocks = ROCK_M * mix(1.0, ROCK_DEEP, ease(ROCK_LOOSE_M.x, ROCK_LOOSE_M.y, p.loose));
  // One loop over the lattices, so the program holds the code that draws a thing once.
  let grain = shore_grain(p);
  var lattices = array<Strewn, 5>(
    Strewn(BIG_CELL_M, p.swash.x, 120, Kind(WOOD_SORT, WOOD_M, WOOD_PER_100M2 * big * wood), Kind(ROCK_SORT, rocks, ROCK_PER_100M2 * big * stony), NO_KIND),
    Strewn(SMALL_CELL_M, p.swash.x, 124, Kind(DEAD_BUSH_SORT, DEAD_BUSH_M, DEAD_BUSH_PER_100M2 * small * dry), Kind(ROCK_SORT, PEBBLE_M, PEBBLE_PER_100M2 * small * stony), NO_KIND),
    Strewn(DRIFTWOOD_CELL_M, 0.0, 160, Kind(DRIFTWOOD_SORT, DRIFTWOOD_M, DRIFTWOOD_FILL * p.driftwood * bare),
      Kind(SHELL_WOOD_SORT, DRIFTWOOD_M, SHELL_WOOD_FILL * wrack * bare), NO_KIND),
    bed_rocks(p, bare, soaked(p)),
    single(COBBLE_SORT, COBBLE_CELL_M, COBBLE_FILL, COBBLE_SIZE_M, max(p.sand, 0.0) * grain.x * bare, grain.z, 162));
  var out = g;
  for (var i = 0; i < rolled(5); i++) { out = scatter(out, p, lattices[i], anchor); }
  return out;
}

// Group silhouettes also draw beyond the ordinary things' near cutoff.
fn arranged_objects(g: vec3f, p: Spot, bare: f32, wrack: f32) -> vec4f {
  let anchor = landscape_anchor(p.at, p.e);
  let ordinary = objects(g, p, bare, wrack, anchor);
  return landscape_group(ordinary, p, anchor, bare, wrack);
}

// The bed's loose stones as photographs, laid where its stones lie (soil's images, detail_soil.wgsl `soil_detail`), in
// patches covering the square root of the density (fine gravel spreads beyond the blocks): by the largest stone its channel moves there (`Spot.moved`), gravel under
// `BED_COARSE.x` m and cobbles from `BED_COARSE.y` m, the two meeting in patches between; the gravel angular
// where the channel has worn its stones less than `BED_ROUND` and round past it (a stream rounds its stones within a
// few kilometres of travel: Krumbein 1941, from memory).
const BED_COARSE = vec2f(0.06, 0.25); const BED_ROUND = 0.5;
// The noise streams of the stones' patches and of the two sizes' patches.
const BED_PATCHES = 99; const BED_SIZES = 197;

// The change the bed's stones of spot p give the soil's colour change `under`.
fn bed_claim(p: Spot) -> f32 {
  if (p.stony <= 0.02) { return -CLAIMS_WITHIN; }
  let m = smoothstep(-EVEN_ONE, EVEN_ONE, noise_l(lat_turned(SOIL_IMAGE_M, vec2f(0.7)), BED_PATCHES).x);
  return (sqrt(min(p.stony, 1.0)) - m) / SOIL_EDGE;
}
fn bed_photos(under: vec3f, p: Spot, near: f32) -> vec3f {
  if (near <= -CLAIMS_WITHIN) { return under; }
  let coarse = ease(BED_COARSE.x, BED_COARSE.y, p.moved);
  let fine = select(GRAVEL_TEX, ROUND_PEBBLE_TEX, p.worn > BED_ROUND);
  var c: vec3f;
  if (coarse > 0.0) {
    let u = smoothstep(-EVEN_ONE, EVEN_ONE, noise_l(lat_turned(SOIL_IMAGE_M, vec2f(0.13)), BED_SIZES).x);
    let d = (coarse - u) / SOIL_EDGE;
    if (d >= CLAIMS_WITHIN) { c = detail(PEBBLE_TEX, p.e); }
    else {
      c = detail(fine, p.e);
      if (d > -CLAIMS_WITHIN) { let b = detail(PEBBLE_TEX, p.e); c = mix(c, b, height_mix(d, height_of(c), height_of(b))); }
    }
  } else { c = detail(fine, p.e); }
  return mix(under, c, height_mix(near, height_of(under), height_of(c)));
}

// A channel's boulders as rocks (rendered models) where the largest stone it moves (`Spot.moved`) passes
// `BED_ROCK_STONE.x` m, all from `.y`: in a lattice of cells `BED_ROCK_CELL_M` across (one cell size for the whole map: a
// lattice whose cell varied from pixel to pixel would jump its cell index between them and squash a rock to a bar), one
// in `BED_ROCK_FILL` of them, each `BED_ROCK_SIZE` of that stone's size, no wider than its cell: worn rocks with moss on them (moss grows on rock a stream keeps wet), or where the
// channel has worn its stones round (`BED_ROUND`, as its gravel is drawn), cobbles.
const BED_ROCK_STONE = vec2f(0.15, 0.4); const BED_ROCK_CELL_M = 2.4; const BED_ROCK_FILL = 0.6;
const BED_ROCK_SIZE = vec2f(1.0, 2.5);

// The boulders of spot p's channel, as far as `open` of its ground is open to them, `wet` wet.
fn bed_rocks(p: Spot, open: f32, wet: f32) -> Strewn {
  let many = open * min(p.stony, 1.0) * ease(BED_ROCK_STONE.x, BED_ROCK_STONE.y, p.moved);
  return single(select(MOSSY_ROCK_SORT, COBBLE_SORT, p.worn > BED_ROUND), BED_ROCK_CELL_M, BED_ROCK_FILL, min(BED_ROCK_SIZE * p.moved, vec2f(BED_ROCK_CELL_M)), many, wet, 156);
}
