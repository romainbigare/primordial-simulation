// The stones of the map (colour_ground.wgsl `ground_of`, river_water.wgsl `river_on`): blocks of rock lying on the ground, each a
// rendered model (things.wgsl `stone_sprite`): a cobble where its ground's stones are worn round, an angular rock where
// they are not, each stone by its own draw against how worn they are; it is its bed's colour (`STONE_TONE`), throws a
// shadow on the ground away from the sun (`STONE_SHADOW`), and loose ground about it buries its foot (`sunk`). Stones
// lie one to a cell of two lattices turned from one another, in `STONE_OCTAVES` sizes each `STONE_STEP` times smaller
// than the last, the smaller the more of them (debris has many small pieces and few large: the second largest cells
// hold `STONE_FEW` as often, the largest as often as the place says, `Stony.rare`, on a scree `STONE_RARE`): fixed in
// the world, and each size drawn as itself by the one rule for things (draw.wgsl `as_thing`), below as the tone its
// stones give the ground. A stone of a size is `STONE_SIZES` of it across, the small ones the more often (the draw to
// the power 1.5), and lies anywhere in its cell that holds it whole, with its shadow: a small one far from the cell's
// middle, so no rows show. It and its
// shadow lie within `STONE_REACH` of its radii of its centre. Each stone has its own lightness, and some are ochre (`stone_own`).
const STONE_SHADOW = 0.45; const STONE_SHADOW_REACH = 0.4; const STONE_TONE = 1.15;
const STONE_OCTAVES = 4; const STONE_STEP = 2.2; const STONE_FEW = 0.5; const STONE_RARE = 0.2;
const STONE_GAP = 3.0; const STONE_SIZES = vec2f(0.55, 1.45); const STONE_REACH = 1.6;
// The mean of the square of a stone's width factor (`placed`: `STONE_SIZES.x` plus the span to `.y` times the draw to the power 1.5, whose mean is 0.4 and whose square's is 0.25): the share of a cell a stone covers on the mean.
const STONE_SPAN = STONE_SIZES.y - STONE_SIZES.x;
// What a stone's sprite covers of the disc of its width on the mean, for an angular rock and for a worn cobble (the sprites' covers over their boxes, sprites.wgsl, times
// their boxes over the disc: `4 / PI` times the box's height over its width): a stone drawn as a speck or as a tone covers as much.
const ROCK_COVER = 0.57; const COBBLE_COVER = 0.81;
fn stone_cover(worn: f32) -> f32 { return mix(ROCK_COVER, COBBLE_COVER, worn); }
const STONE_AREA = STONE_SIZES.x * STONE_SIZES.x + 0.8 * STONE_SIZES.x * STONE_SPAN + 0.25 * STONE_SPAN * STONE_SPAN;
// The largest stone drawn, m: no draw shows one from this many m a pixel on.
const STONE_MOST_M = 4.5;
// Under the size its sprite shows from (draw.wgsl `THING_PX`) a stone is still drawn one by one from the size a
// plant's speck shows from (draw.wgsl `SPECK_PX`), as a speck: a dome lit by the sun, `STONE_SPECK_LIGHT.x` times its
// colour on its shaded side to `.y` on its lit one, over `STONE_SPECK_SHADE` of its sprite's shadow (a shadow as dark
// as the sprite's, about a speck of a pixel or two, reads as a pit), its edge eased over a pixel. Smaller, it is the
// tone the stones give the ground. So stony ground keeps its grain of lit and shaded points as it shrinks.
const STONE_SPECK_LIGHT = vec2f(0.65, 1.35); const STONE_SPECK_SHADE = 0.5;

// A stone of the stones `s` (`placed`) as a speck, seen at `e` m a pixel, over `out` (its colour times its coverage,
// and that coverage), as strongly as `shows`, of the bed's tone `tone`, in the water `w`.
fn stone_speck(out: vec4f, p: Placed, s: Stony, e: f32, shows_all: f32, tone_bed: vec3f, w: Awash) -> vec4f {
  let r = s.small * p.r;
  let shows = shows_all * stone_seen(2.0 * r, w);
  let tone = stone_own(tone_bed, p);
  let v = p.v / r;
  let d = length(v);
  let shade = STONE_SPECK_SHADE * STONE_SHADOW * (1.0 - smoothstep(0.6, 1.1, length(v + STONE_SHADOW_REACH * LIGHT.xy / length(LIGHT.xy))));
  // (Its disc covers as much as its sprite does, `stone_cover`; its dome is lit over that disc.)
  let k = sqrt(stone_cover(s.worn));
  let a = 1.0 - smoothstep(k - 0.5 * e / r, k + 0.5 * e / r, d);
  let dst = mix(out, vec4f(0.0, 0.0, 0.0, 1.0), shade * stone_shadow(2.0 * r, w) * shows * (1.0 - a));
  if (a <= 0.0) { return dst; }
  let lit = clamp(dome_relative(v / k), STONE_SPECK_LIGHT.x, STONE_SPECK_LIGHT.y);
  return mix(dst, vec4f(stone_face(tone * lit, lit, s, d / k, 2.0 * r, w, e), 1.0), a * shows);
}

// A wet stone is darker: water fills the pores of its face, and light that would scatter back from the dry grains goes
// into the rock (wet rock and soil send back about half to two thirds of the light dry ones do: Lekner and Dorf 1988),
// by up to `WET_STONE_DARK`; its film of water shines where its face turns the sun's light up to the eye, by up to
// `WET_GLOSS` of the sky's white, on faces lit from `GLOSS_LIT.x` to `.y` times their dome's mean light. A stone dry in the sun
// is pale (`DRY_PALE` of the way to its own grey made light, the worn ones most): the film of fine silt the water left
// on it dries light.
const WET_STONE_DARK = 0.55; const WET_GLOSS = 0.09; const GLOSS_LIT = vec2f(1.25, 2.1); const DRY_PALE = 0.32;

// The colour of a stone's face of colour `rgb` (linear, lit), `lit` times its dome's mean light (draw.wgsl `dome_relative`),
// `wet` wet (0..1) and `worn` worn (0..1): the one wet look of every stone and rock drawn.
fn wet_stone(rgb: vec3f, lit: f32, wet: f32, worn: f32) -> vec3f {
  let dry = mix(rgb, vec3f(dot(rgb, LUMA) * 1.6), DRY_PALE * (0.5 + 0.5 * worn) * (1.0 - wet));
  return dry * (1.0 - WET_STONE_DARK * wet) + WET_GLOSS * wet * smoothstep(GLOSS_LIT.x, GLOSS_LIT.y, lit) * SKY;
}

// Stones in water. A stone is a dome that stands `STONE_STANDS` of its width high out of its bed. Water `depth` m deep
// (0: none, dry ground) over it cuts the dome at a line. Above the line its top is matte rock, damp from the spray
// (`WATERLINE_SPRAY` wet, `wet_stone`, and richer in colour by `WET_SATURATION`: the spray wets it all but the crown, the part that stands highest, from `WATERLINE_CROWN.x` to `.y` of the stone's height, which is dry), and a band of `WATERLINE_BAND` of its radius (at least a pixel) just above the line is wet and
// `WATERLINE_DARK` darker. Below the line the face is `STONE_UNDER_WET` wet (the soaked bed about it is as dark), and seen through the water over it: its colour is the water's by
// 1 - exp(-2 k d) for the water's attenuation `k` and the depth `d` over that point of the face (Beer-Lambert's law; the
// light goes down and comes back up), so a stone in muddy or milky water fades into it with depth, and it throws no
// shadow on the bed once it is under the surface. A stone whose top is under water too deep to show it, by `STONE_UNDER`
// of its colour, is not drawn. Deeper water also blurs it, by `WATER_BLUR` m for each m of water over it.
const STONE_STANDS = 0.3; const STONE_UNDER = 0.1; const WATER_BLUR = 0.15;
const WATERLINE_BAND = 0.08; const WATERLINE_DARK = 0.3; const WATERLINE_SPRAY = 0.85; const WATERLINE_CROWN = vec2f(0.75, 0.95);
const STONE_UNDER_WET = 0.6; const WET_SATURATION = 0.3;
// The water over a bed's stones: its depth, m, its attenuation `k`, 1/m (light's mean), and its colour (linear) there.
struct Awash { depth: f32, k: f32, rgb: vec3f }
const DRY = Awash(0.0, 0.0, vec3f(0.0));

// How much of a stone `width` m across shows through the water `w` over its bed, 0..1: all of it where its top stands out.
fn stone_seen(width: f32, w: Awash) -> f32 { return exp(-2.0 * w.k * max(w.depth - STONE_STANDS * width, 0.0)); }

// How strong the shadow of a stone `width` m across is in the water `w`, 0..1: none once it is under the surface.
fn stone_shadow(width: f32, w: Awash) -> f32 { return 1.0 - smoothstep(0.5, 1.0, w.depth / (STONE_STANDS * width)); }

// How far the water `w` blurs a stone `width` m across, m.
fn stone_blur(width: f32, w: Awash) -> f32 { return WATER_BLUR * max(w.depth - STONE_STANDS * width, 0.0); }

// The colour of the face of a stone `width` m across, of colour `rgb` when dry and lit `lit` times its dome's mean light, at `rho` (0 at
// its middle, 1 at its edge) of the way out from its middle, seen at `e` m a pixel, in the water `w`: the stone's wet look
// (`wet_stone`) of its stones `s` where it lies in water, as `STONE_STANDS` and the water's depth cut it.
fn stone_face(rgb: vec3f, lit: f32, s: Stony, rho: f32, width: f32, w: Awash, e: f32) -> vec3f {
  if (w.depth <= 0.0) { return wet_stone(rgb, lit, s.wet, s.worn); }
  let height = STONE_STANDS * width;
  let line = rho - sqrt(max(1.0 - pow(w.depth / height, 2.0), 0.0));
  let soft = max(WATERLINE_BAND, 2.0 * e / width);
  let crown = ease(WATERLINE_CROWN.x, WATERLINE_CROWN.y, sqrt(max(1.0 - rho * rho, 0.0)));
  let wet = mix(WATERLINE_SPRAY * (1.0 - crown), mix(1.0, STONE_UNDER_WET, smoothstep(0.0, soft, line)), smoothstep(-2.0 * soft, -soft, line));
  let band = smoothstep(-2.0 * soft, -soft, line) - smoothstep(-soft, 0.0, line);
  let over = max(w.depth - height * sqrt(max(1.0 - rho * rho, 0.0)), 0.0);
  var face = wet_stone(rgb, lit, wet, s.worn) * (1.0 - WATERLINE_DARK * band);
  face = mix(vec3f(dot(face, LUMA)), face, 1.0 + WET_SATURATION * wet);
  return mix(face, w.rgb, 1.0 - exp(-2.0 * w.k * over));
}

// The colour of a stone of the bed's tone `tone`: lighter or darker by up to `STONE_TONE_SPREAD`, and some of them
// ochre (iron-stained, `STONE_OCHRE` times the colour, by the square of a draw), from the stone `p`'s own random word.
const STONE_TONE_SPREAD = 0.25; const STONE_OCHRE = vec3f(1.2, 1.0, 0.75);
fn stone_own(tone: vec3f, p: Placed) -> vec3f {
  let w = lowbias_mix(p.x);
  let r = vec2f(f32((w >> 12u) & 1023u), f32((w >> 22u) & 1023u)) / 1023.0;
  return tone * mix(vec3f(1.0), STONE_OCHRE, r.x * r.x) * (1.0 + STONE_TONE_SPREAD * (2.0 * r.y - 1.0));
}

// What makes the stones of a place: the share of the cells that hold one; the largest's size, m, which sets where
// they lie (so it changes only in steps from place to place: a size that changed smoothly would move every stone);
// what each stone is of that size there, 0..1 (this may change smoothly: finer up a bar); how worn they are (0 angular
// .. 1 rounded), how deep their feet are sunk (0..1 of their height); the share of the cells of the largest size that hold a block; and how wet their faces are, 0..1
// (`wet_stone`).
struct Stony { density: f32, size: f32, small: f32, worn: f32, sunk: f32, rare: f32, wet: f32 }

// The share of the cells of octave `o` (0: the largest) that hold a stone of `s`: none where fewer than
// `STONES_LEAST` of the places hold one (a stone in a hundred places is no scree, and the ground under closed plants
// reads none of it), all of them from twice that.
const STONES_LEAST = 0.04;
fn stones_held(s: Stony, o: i32) -> f32 {
  return s.density * ease(STONES_LEAST, 2.0 * STONES_LEAST, s.density) * select(select(1.0, STONE_FEW, o == 1), s.rare, o == 0);
}

// A stone of a lattice: whether its cell holds one, its random word, its radius, m, the point from its centre, m, and
// how far inside its cell the point lies, 0 at its edge to 1 from `CELL_INSIDE` of the cell in.
struct Placed { held: bool, x: u32, r: f32, v: vec2f, inside: f32 }
const CELL_INSIDE = 0.15;

// The stone of size `size` m (those of its octave `o`: `density` of the cells hold one) of lattice `l` whose cell
// holds the pixel's place moved by `shift` m, stream `k` of the world's random numbers. The second lattice lies turned
// and half a cell off the first, so no rows of stones show; a stone lies anywhere its cell holds it whole, with its
// shadow.
fn placed(size: f32, density: f32, o: i32, l: i32, k: i32, shift: vec2f) -> Placed {
  let side = STONE_GAP * size;
  var turn = mat2x2f(1.0 / side, 0.0, 0.0, 1.0 / side);
  if (l == 1) { turn = mat2x2f(0.8, -0.6, 0.6, 0.8) * (1.0 / side); }
  let q = lat(turn, turn * shift + f32(l) * 0.5);
  let x = lowbias(q.i, k + 2 * o + l);
  let draw = f32((x >> 20u) & 1023u) / 1023.0;
  let r = 0.5 * size * mix(STONE_SIZES.x, STONE_SIZES.y, draw * sqrt(draw));
  let room = 0.5 - (1.0 + STONE_SHADOW_REACH) * r / side;
  let centre = 0.5 + room * (vec2f(f32((x >> 10u) & 31u), f32((x >> 15u) & 31u)) / 15.5 - 1.0);
  let v = (q.f - centre) * side;
  // The point from the centre back in the map's axes.
  let edge = min(min(q.f.x, 1.0 - q.f.x), min(q.f.y, 1.0 - q.f.y));
  return Placed(f32(x & 1023u) / 1024.0 < density, x, r, select(v, vec2f(0.8 * v.x - 0.6 * v.y, 0.6 * v.x + 0.8 * v.y), l == 1), smoothstep(0.0, CELL_INSIDE, edge));
}

// The stones `s` at the pixel, seen at `e` m a pixel, in the water `w` (`DRY`: none), of bed `bed` (linear, unlit), stream
// `k` of the world's random numbers: their colour times their coverage (with the shadow they throw as black), and that
// coverage. Stones too small to show one by one count as a tone where they stand out of the water.
fn stones(e: f32, s: Stony, w: Awash, bed: vec3f, k: i32) -> vec4f {
  var out = vec4f(0.0);
  if (s.density <= STONES_LEAST || s.size <= 0.0) { return out; }
  let tone = bed * STONE_TONE;
  let least = w.depth / STONE_STANDS;
  var size = s.size / pow(STONE_STEP, f32(STONE_OCTAVES - 1));
  // The smallest first, the larger over them.
  for (var o = rolled(STONE_OCTAVES) - 1; o >= 0; o--) {
    let density = stones_held(s, o);
    // Out of the water, where it stands in a channel's: the share of the stones too small to show one by one that stand out of it.
    var stands = 1.0;
    if (least > 0.0) { stands = ease(least, 1.5 * least, s.small * size); }
    // Drawn one by one from a speck's size (`SPECK_PX`), as its sprite from a thing's (draw.wgsl `as_thing`);
    // smaller, the share of the ground they cover, as a tone.
    var one = 0.0;
    var near = 0.0;
    if (!speck_unseen(STONE_MOST_M)) { one = ease(SPECK_PX.x * e, SPECK_PX.y * e, s.small * size); }
    if (stone_sprites() && !thing_unseen(STONE_MOST_M)) { near = as_thing(s.small * size, e); }
    let mean = 2.0 * density * stands * PI * 0.25 * STONE_AREA * stone_cover(s.worn) * s.small * s.small / (STONE_GAP * STONE_GAP) * (1.0 - one);
    out = mix(out, vec4f(wet_stone(tone, 1.0, s.wet, s.worn), 1.0), mean);
    if (one > 0.0 && density > 0.0 && stone_seen(STONE_SIZES.y * s.small * size, w) > STONE_UNDER) {
      for (var l = 0; l < 2; l++) {
        let p = placed(size, density, o, l, k, vec2f(0.0));
        let r = s.small * p.r;
        if (!p.held || dot(p.v, p.v) > STONE_REACH * STONE_REACH * r * r) { continue; }
        if (near > 0.0) { out = stone_sprite(out, p, s, e, near, tone, w); }
        if (one > near) { out = stone_speck(out, p, s, e, one - near, tone, w); }
      }
    }
    size *= STONE_STEP;
  }
  return out;
}

// A group occupies one 24 m lattice cell. Its centre stays 6 m inside the cell so all
// pieces and shadows remain in it, including at a tile boundary. One draw selects the group.
const GROUP_SIZE_M = 8.0; const GROUP_MARGIN = 0.25; const GROUP_CHANCE = 0.18;
// Separate seed-keyed streams keep the two kinds of group independent.
const GROUP_CLIFF_STREAM = 410; const GROUP_OUTLET_STREAM = 411;
const GROUP_MAIN_M = 1.15; const GROUP_SMALL_M = 0.36; const GROUP_FAR_M = 0.8;
// Member offsets in the down/across frame, radii in m, and draw ranges as start and span.
const GROUP_HEAD_M = 1.3; const GROUP_CLIFF_HEAD_M = 0.65;
const GROUP_MID_A_M = vec2f(0.3, 0.9); const GROUP_MID_B_M = vec2f(1.4, 0.8);
const GROUP_TAIL_M = vec2f(3.0, 0.4); const GROUP_SPREAD = vec2f(0.8, 0.4); const GROUP_SCALE = vec2f(0.85, 0.3);

// Draw one angular member of a group with the same sprites and specks as ordinary stones.
fn group_member(out: vec4f, base: Placed, offset: vec2f, radius: f32, salt: u32, e: f32, strength: f32, tone: vec3f) -> vec4f {
  var p = base;
  p.v -= offset;
  p.r = radius;
  p.x = lowbias_mix(p.x + salt);
  if (dot(p.v, p.v) > STONE_REACH * STONE_REACH * radius * radius) { return out; }
  let s = Stony(1.0, 2.0 * radius, 1.0, 0.0, 0.0, 1.0, 0.0);
  let one = ease(SPECK_PX.x * e, SPECK_PX.y * e, 2.0 * radius);
  var near = 0.0;
  if (stone_sprites()) { near = as_thing(2.0 * radius, e); }
  var result = out;
  if (near > 0.0) { result = stone_sprite(result, p, s, e, near * strength, tone, DRY); }
  if (one > near) { result = stone_speck(result, p, s, e, (one - near) * strength, tone, DRY); }
  return result;
}

// A single candidate and its offset from the pixel. All of its members and their shadows
// fit within the inset, so pixels beyond that radius need no terrain read or draw.
fn group_candidate(stream: i32) -> Placed {
  var p = placed(GROUP_SIZE_M, GROUP_CHANCE, 0, 0, scene_stream(stream), vec2f(0.0));
  let side = STONE_GAP * GROUP_SIZE_M;
  let q = lat_axes(side, vec2f(0.0));
  let centre = clamp(q.f - p.v / side, vec2f(GROUP_MARGIN), vec2f(1.0 - GROUP_MARGIN));
  p.v = (q.f - centre) / bits12(1.0 / side);
  let reach = GROUP_MARGIN * side;
  p.held = p.held && dot(p.v, p.v) <= reach * reach;
  return p;
}

// The outlet's fallen slab: a broken, low plate of the local bed. Its long axis lies across the
// flow; an irregular open fracture separates its two pieces. Antialias its silhouette and fracture
// over one pixel so the same physical outline remains as the view changes.
const SLAB_HALF_M = vec2f(1.35, 0.65); const SLAB_CRACK_M = 0.055;
const SLAB_SHADOW_M = 0.18; const SLAB_FACET = 0.23;
// A snapped slab exposes the pale inside of its bed, with a narrow lit
// bevel on the fracture and a weathered lip. Both fade within a pixel.
const SLAB_LIP_M = 0.11; const SLAB_SPLIT_LIFT = 0.16;
// Chipped edges and fine striations on the two plates of stone.
const SLAB_CHIP_M = 0.32; const SLAB_TOOTH_M = 0.08; const SLAB_VEIN_M = 0.14;
fn slab_shape(v: vec2f, half: vec2f) -> f32 {
  let f = v / half;
  let q = abs(f + vec2f(0.12 * f.y, 0.16 * f.x + 0.07 * abs(f.x)));
  return max(max(q.x - 1.0, q.y - 1.0), 0.55 * q.x + 0.65 * q.y - 1.0) * min(half.x, half.y);
}
fn outlet_slab(out: vec4f, p: Placed, down: vec2f, across: vec2f, centre: vec2f, size: f32, e: f32, strength: f32, tone: vec3f) -> vec4f {
  let delta = p.v - centre;
  let local = vec2f(dot(delta, across), dot(delta, down));
  let half = SLAB_HALF_M * size;
  let edge = max(0.5 * e, 1e-4);
  if (any(abs(local) > half * 1.5 + SLAB_SHADOW_M + SLAB_TOOTH_M + edge)) { return out; }
  let chip = noise_l(lat_turned(SLAB_CHIP_M, vec2f(0.41)), GROUP_OUTLET_STREAM + 1).x * shows_at(SLAB_CHIP_M, e);
  let corner = slab_shape(local, half) + SLAB_TOOTH_M * chip;
  let body = 1.0 - smoothstep(-edge, edge, corner);
  let split = local.x - 0.22 * half.x - 0.18 * local.y - 0.27 * abs(local.y + 0.1 * half.y);
  let fracture = abs(split + SLAB_TOOTH_M * chip);
  let gap = smoothstep(SLAB_CRACK_M * size - edge, SLAB_CRACK_M * size + edge, fracture);
  let shifted = local + SLAB_SHADOW_M * size * vec2f(dot(LIGHT.xy, across), dot(LIGHT.xy, down));
  let shadow = (1.0 - smoothstep(-edge, edge, slab_shape(shifted, half) + SLAB_TOOTH_M * chip)) * STONE_SHADOW * strength;
  let a = body * gap * strength;
  let rim = clamp((corner + SLAB_SHADOW_M) / SLAB_SHADOW_M, 0.0, 1.0);
  let facing = dot(local / half, vec2f(dot(LIGHT.xy, across), dot(LIGHT.xy, down)));
  let light = 1.0 + SLAB_FACET * (select(-0.6, 0.6, split < 0.0) + 2.0 * facing * rim);
  let lip = 1.0 - smoothstep(edge, edge + SLAB_LIP_M * size, fracture - SLAB_CRACK_M * size);
  let cleft = select(-0.45, 0.85, split * dot(LIGHT.xy, across) < 0.0);
  let exposed = stone_own(tone, p) + SLAB_SPLIT_LIFT * vec3f(0.92, 0.95, 1.0);
  let vein = noise(vec2f(local.x * 0.43, local.y + 0.27 * local.x) / SLAB_VEIN_M, GROUP_OUTLET_STREAM + 2).x;
  let grain = 1.0 + 0.24 * chip + 0.36 * vein * shows_at(SLAB_VEIN_M, e);
  let rock = wet_stone(exposed * grain * max(0.0, light + lip * cleft), light, 0.0, 0.0);
  let under = mix(out, vec4f(0.0, 0.0, 0.0, 1.0), shadow * (1.0 - body));
  return mix(under, vec4f(rock, 1.0), a);
}

// A slab and smaller fragments trail along an outlet, or fragments spread down a cliff.
// Direction comes from the fixed candidate; eligibility also follows the local terrain.
fn stone_group(e: f32, group: vec4f, outlet_offset: vec2f, tone: vec3f, strength: f32) -> vec4f {
  var out = vec4f(0.0);
  if (strength <= 0.0 || speck_unseen(STONE_MOST_M)) { return out; }
  let stream = select(GROUP_CLIFF_STREAM, GROUP_OUTLET_STREAM, group.w > 0.0);
  var p = group_candidate(stream);
  if (group.w > 0.0) {
    let anchor = pix_origin + pix_local - outlet_offset;
    p = Placed(true, lowbias(vec2i(floor(anchor / GROUP_SIZE_M)), scene_stream(stream)), 0.0, outlet_offset, 1.0);
  }
  if (!p.held) { return out; }
  let down = group.xy / max(length(group.xy), 1e-6);
  let across = vec2f(-down.y, down.x);
  let cliff = group.z > group.w;
  // The same anchor draw varies the whole group without moving it between tiles.
  let variant = lowbias_mix(p.x);
  let spread = GROUP_SPREAD.x + GROUP_SPREAD.y * f32(variant & 255u) / 255.0;
  let size = GROUP_SCALE.x + GROUP_SCALE.y * f32((variant >> 8u) & 255u) / 255.0;
  let side_sign = select(-1.0, 1.0, (variant & 65536u) != 0u);
  // The cliff's larger outlier reaches farther down; the outlet's dominant piece is at its head.
  for (var i = 0; i < rolled(4); i++) {
    var offset = -GROUP_HEAD_M * down;
    var radius = select(GROUP_MAIN_M, GROUP_CLIFF_HEAD_M, cliff);
    if (i == 1) { offset = GROUP_MID_A_M.x * down + side_sign * GROUP_MID_A_M.y * across; radius = GROUP_SMALL_M; }
    if (i == 2) { offset = GROUP_MID_B_M.x * down - side_sign * GROUP_MID_B_M.y * across; radius = GROUP_SMALL_M; }
    if (i == 3) { offset = GROUP_TAIL_M.x * down + side_sign * GROUP_TAIL_M.y * across; radius = select(GROUP_SMALL_M, GROUP_FAR_M, cliff); }
    if (i == 0 && !cliff) {
      out = outlet_slab(out, p, down, across, offset * spread, size, e, strength, tone);
    } else {
      out = group_member(out, p, offset * spread, radius * size, u32(i + 1), e, strength, tone);
    }
  }
  return out;
}

// A stone that stands in a flow breaks it: a thin cushion of white water piles against its face up the flow
// (`CUSHION` of its radius out), and a short V of ripples trails down the flow behind it, `WAKE_LONG` of its size
// long, spreading by `WAKE_SPREAD` of the way, its white in ripples `WAKE_RIPPLE` of its radius apart, with calm water
// right behind it (its eddy, `WAKE_EDDY` of its radius). The wake is found from its stone's cell, and fades out at
// that cell's edge (`Placed.inside`), so no wake ends on a cell's straight side.
const WAKE_LONG = 1.1; const WAKE_SPREAD = 0.45; const WAKE_EDDY = 0.8; const CUSHION = 1.15; const WAKE_RIPPLE = 0.7;

// The white water at the pixel, seen at `e` m a pixel, about the stones `s` at least `least` m large (`STONE_STANDS` of the
// water's depth: the stones that stand out of it; `stones`, stream `k`)
// in a flow that runs `down` (a unit vector), 0..1: each stone's the same stone `stones` draws, found from a point up
// the flow.
fn wake(e: f32, s: Stony, least: f32, down: vec2f, k: i32) -> f32 {
  var white = 0.0;
  if (least <= 0.0) { return white; }
  var size = s.size;
  for (var o = 0; o < rolled(STONE_OCTAVES); o++) {
    let stands = ease(least, 1.5 * least, s.small * size) * as_thing(s.small * size, e);
    let density = stones_held(s, o);
    if (stands > 0.0 && density > 0.0) {
      for (var l = 0; l < 2; l++) {
        // The stone whose cell holds the point half a wake up the flow.
        let back = 0.5 * WAKE_LONG * size * down;
        let p = placed(size, density, o, l, k, -back);
        if (!p.held) { continue; }
        let r = s.small * p.r;
        let v = p.v + back;
        let along = dot(v, down) / r;
        let across = abs(dot(v, vec2f(-down.y, down.x))) / r;
        // Behind it: two trails at its sides that spread and fade, calm between them at first; before it: a rim.
        let reach = 2.0 * WAKE_LONG;
        let wide = 1.0 + WAKE_SPREAD * max(along, 0.0);
        let ripples = 0.5 + 0.5 * cos(2.0 * PI * (along + 0.5 * across) / WAKE_RIPPLE);
        let trail = (1.0 - smoothstep(0.5 * wide, wide, across)) * smoothstep(WAKE_EDDY * (1.0 - along / reach), wide, across + 0.6 * along) * (1.0 - smoothstep(0.0, reach, along)) * step(0.0, along) * ripples;
        let rim = (1.0 - smoothstep(1.0, CUSHION, length(v) / r)) * smoothstep(-0.2, -0.9, along);
        white = max(white, stands * p.inside * max(trail, rim));
      }
    }
    size /= STONE_STEP;
  }
  return white;
}
