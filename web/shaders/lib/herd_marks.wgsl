// The animals of the live map (web/src/sprite-layer.ts), drawn over the slow picture by the live layer (members.wgsl): each a sprite of
// a real animal (web/src/animal-form.ts picks which, from the kind's genes; web/textures/bake/animals.cjs makes them with the
// plants' camera and light: the animal as the map sees it, from the south and above, in the heading it goes, standing, grazing and
// walking in a cycle of frames), standing on its foot as a plant does, in the shadow it casts as a plant's (models.wgsl `cast_of`).
// Far away they are not drawn at all: an animal shows from `ONE_BY_ONE_PX` pixels long. Where each stands and how it goes is a key of constant velocity on the page's real clock (web/src/sprite-keys.ts), played by members.wgsl. Points are in
// metres, from the corner of the site cell the draw's corner lies in, so a place far from the map's corner keeps its fine detail.

struct Herds {
  // The metres into its site cell the draw's corner lies (x, y), the metres a pixel of the target takes (z) and the
  // metres a pixel of the screen takes (w), which the detail drawn is chosen by.
  corner: vec4f,
  // The site cell that holds the draw's corner (x, y), and the squares across and down the map (z, w).
  whole: vec4i,
  // The metres a square takes, the sites on a square's side (a power of two), how many times as steep the map reads the
  // tiles' slope, and how strongly the animals cover the map.
  map: vec4f,
  // The page's real time, s (wrapped at `REAL_WRAP_S`: lib/live_time.wgsl), which the keys' times are read against, and 1 where the
  // animals' sprites are loaded, else 0.
  time: vec2f,
}
@group(0) @binding(3) var<uniform> herds: Herds;
// The animals' sprites (web/src/animal-store.ts): an array of a fixed size that holds the cells of the packs loaded (where each lies is the lookup, `cell_box`), made where animals
// can show, else one blank texel (`herds.time.y` is 0).
@group(0) @binding(40) var animals_tex: texture_2d_array<f32>;

// An animal hides in liquid this deep, m, from the first and wholly from the second.
const HIDDEN_M = vec2f(0.02, 0.12);
// How far an animal's sprite reaches from its foot, in lengths of its body (its cell's half side at most, and its cell's
// foot over its top), and how far its shadow's tip, at most, from its foot (`SHADOW_REACH`).
// The share of an animal's height its shadow is cast from, as a plant's is cast from `STAND` of its height (plant.wgsl).
const ANIMAL_STAND = STAND;
// An animal's shadow blurs over this much of its cell at its foot to this much at its tip, at least a pixel (models.wgsl
// `SHADOW_BLUR`, `SHADOW_SOFT`).
const ANIMAL_SOFT = vec2f(0.03, 0.08);
// How far behind its foot an animal's shadow goes on, in lengths of the shadow (it fades out over it), and the share of its length
// from which its far end fades out: neither end is a straight cut.
const SHADOW_NEAR = 0.3;
const SHADOW_TIP = 0.7;
// The headings baked, around the compass: eight, of which the sprites hold the first five (north, north-east, east,
// south-east, south), the rest the mirror of them.
const HEADINGS = 8;
// An animal partly under liquid (`animal_seen_in`): its lowest edge is looked for with this many reads below a texel; the cover
// below it (0..1, the share of those reads that are cover) over which the texel goes from hidden (the first) to shown (the
// second); and how much darker the wet fur just over the cut is.
const SUNK_TAPS = 4;
const SUNK_EDGE = vec2f(0.5, 0.95);
const SUNK_WET = 0.35;

// How dry the tile's ground `g` is: 1 dry, 0 under a pond's liquid an animal hides in (the ponds' level over the ground, as a
// plant's foot reads it, land_state.wgsl `state_on`; the rivers' and floods' are not read).
fn dry_of(g: Tiled) -> f32 {
  let depth = select(0.0, max(g.water.x - g.h, 0.0) * g.water.y, g.water.x > -NO_LIQUID_M);
  return 1.0 - ease(HIDDEN_M.x, HIDDEN_M.y, depth);
}

// An animal over a pixel: its foot's place down the draw, m, its colour (linear light, before the ground's light) and
// cover, how deep its shadow lies on the ground (0..1), and the ground's light on it.
struct AnimalHit { foot_y: f32, rgb: vec3f, a: f32, shade: f32, lit: vec3f }

// The light the sun and sky give ground of slope `slope`, as the map's plants take it (style.wgsl `relief_tint`).
fn light_on(slope: vec2f) -> vec3f { return relief_tint(vec3f(1.0), relief_light(hill_shade(slope, EXAGGERATE * herds.map.z))); }

// How much steeper than the sprite's own an edge's cover is made where the sprite is stretched, at most (`animal_texel`).
const SHARP_MOST = 8.0;
// The least cover a premultiplied colour is divided by.
const COVER_LEAST = 1.0 / 255.0;

// The texel of box `b` (`cell_box`) at `uv` (0..1 across its frame, y down), at `g` of the frame a pixel: its colour (linear, straight) and
// cover. The box holds the colour premultiplied by the cover, in light, so the sampler's mix at an edge is the cover's share of the colour, with no dark
// fringe, and the colour is divided by the cover here. A texel's coarse reads never reach another cell (its cover fades out at half a pixel of the box's
// edge). With `sharp`, where the sprite is stretched (a pixel takes less than a texel of the side loaded) the cover's step is made as steep as it is
// wide in pixels (its derivative on the screen is the pixel's share of a texel of the size loaded): the edge is one pixel wide at any zoom, its colour that of the cover
// it has there, so the sprite is sharp as far as its silhouette is, no more than `SHARP_MOST` times as steeply.
fn animal_texel(b: CellBox, uv: vec2f, g: f32, sharp: bool) -> vec4f {
  let p = uv * b.frame - b.lo;
  if (any(p < vec2f(0.0)) || any(p > b.size)) { return vec4f(0.0); }
  let px = b.frame * g;
  let side = vec2f(textureDimensions(animals_tex).xy);
  let step = px / side;
  let t = textureSampleGrad(animals_tex, detail_sampler, (b.at + p) / side, b.layer, vec2f(step.x, 0.0), vec2f(0.0, step.y));
  let inside = vec4f(p, b.size - p) / max(0.5 * px, 1e-6);
  var cover = t.a;
  if (sharp) {
    cover = clamp((cover - 0.5) * clamp(1.0 / max(px, 1e-3), 1.0, SHARP_MOST) + 0.5, 0.0, 1.0);
  }
  return vec4f(exposed(min(t.rgb / max(t.a, COVER_LEAST), vec3f(1.0))), cover * smoothstep(0.0, 1.0, min(min(inside.x, inside.y), min(inside.z, inside.w))));
}

// The animal `ent` drawn `len` m long, in cell `cell`, seen at `q` m east and south of its foot, `e` m a pixel: its colour
// and cover, and the depth of its shadow there. Its cell stands on its foot as a plant's sprite does, the map's angled
// view (water.wgsl `MAP_VIEW`); its shadow is the cell's cover cast on the ground away from the sun as a plant's is
// (models.wgsl `cast_of`, `cast_uv`), from `ANIMAL_STAND` of the animal's height.
struct AnimalSeen { rgb: vec3f, a: f32, shade: f32 }
fn animal_seen(q: vec2f, len: f32, e: f32, ent: i32, cell: Cell) -> AnimalSeen { return animal_seen_in(q, len, e, ent, cell, 0.0); }

// The first cell of animal `ent`'s dead pose (the last pose baked, web/textures/bake/animals.cjs): the cells from it on show it lying on its side.
fn animal_dead_k(ent: i32) -> i32 { return pose_first(ent, POSE_DEAD) * ANIMAL_HEADINGS; }

// The same of an animal whose lowest `sunk` m lie under liquid: its sprite's cover is cut that far up from the lowest edge of its
// silhouette (the liquid's own colour, already on the screen, shows through), the wet fur above the cut a little darker. A lying
// animal casts the shadow of its thickness, not of its standing height.
fn animal_seen_in(q: vec2f, len: f32, e: f32, ent: i32, cell: Cell, sunk: f32) -> AnimalSeen {
  let scale = len / animal_len(ent);
  let side = animal_side(ent) * scale;
  let foot = animal_foot(ent);
  let g = e / side;
  var seen = AnimalSeen(vec3f(0.0), 0.0, 0.0);
  let flip = select(1.0, -1.0, cell.mirror);
  let box = cell_box(ent, cell.k);
  // (A cell whose pack is not loaded shows nothing.)
  if (box.frame <= 0.0) { return seen; }
  let uv = vec2f(flip * q.x / side + 0.5, foot + q.y / side);
  let t = animal_texel(box, uv, g, true);
  seen.rgb = t.rgb;
  seen.a = t.a;
  if (sunk > 0.0 && t.a > 0.0) {
    // The silhouette's lowest edge below this texel: how far down (in the sprite's view) its cover goes on.
    let down = sunk * MAP_VIEW.y / side;
    var below = 0.0;
    for (var k = 1; k <= SUNK_TAPS; k++) {
      let at = vec2f(uv.x, min(uv.y + down * f32(k) / f32(SUNK_TAPS), 1.0));
      below += animal_texel(box, at, g, false).a / f32(SUNK_TAPS);
    }
    let under = 1.0 - ease(SUNK_EDGE.x, SUNK_EDGE.y, below);
    seen.a *= 1.0 - under;
    seen.rgb *= 1.0 - SUNK_WET * ease(0.0, 1.0, 1.0 - below);
  }
  // Its shadow: the cover of the cell at the height its ground point stands at, laid along the sun's way.
  let high = animal_cell_high(ent, cell.k) * scale;
  let c = cast_of(ANIMAL_STAND * high, side, 0.0, SHADOW_REACH * len);
  // (Behind its foot the shadow goes on, along the light back to the foot's line, and fades out over `SHADOW_NEAR` of its length, as it does
  // over the last `SHADOW_TIP` of its far end: it never ends on a straight cut across the body's width.)
  let ahead = q.y / max(c.long, 1e-6);
  let lay = cast_uv(c, select(q, q - vec2f(q.y), ahead < 0.0), 0.0);
  if (all(lay >= vec2f(0.0)) && all(lay <= vec2f(1.0)) && ahead > -SHADOW_NEAR) {
    // (The cast reads the sprite's rows from its top, which the cell's foot lies below: `up` of its height from the foot.)
    let up = 1.0 - lay.y;
    let at = vec2f(flip * (lay.x - 0.5) + 0.5, foot - up * high * MAP_VIEW.y / side);
    let soft = max(e / side, mix(ANIMAL_SOFT.x, ANIMAL_SOFT.y, up));
    seen.shade = CROWN_SHADOW * layered_cover(animal_texel(box, at, soft, false).a, SHADOW_LAYERS.x) * smoothstep(-SHADOW_NEAR, 0.0, ahead) * (1.0 - smoothstep(SHADOW_TIP, 1.0, ahead));
  }
  return seen;
}

// The place `foot` (m down the draw) in the frame of `tile_at`: m from the map's corner.
fn world_of(foot: vec2f) -> vec2f { return vec2f(herds.whole.xy) * (herds.map.x / herds.map.y) + herds.corner.xy + foot; }

// The animal `hit` laid over `dst` (premultiplied; `shade` the shadow so far, merged with the trees') at the pixel whose trees are
// `trees`, `p` its place down the draw, hidden by the trees in front of it (lib/trees_read.wgsl).
fn hit_lay(dst: ptr<function, vec4f>, shade: ptr<function, f32>, hit: AnimalHit, trees: Trees, p: vec2f) {
  let seen = 1.0 - trees_hide(trees, hit.foot_y - p.y);
  shadow(dst, shade, hit.shade * seen);
  if (hit.a > 0.0) { over(dst, hit.rgb * hit.lit, hit.a * seen); }
}

// What the animals laid in `dst` show of the pixel: premultiplied, opaque where they cover it, painted as the map is.
fn hits_paint(dst: vec4f) -> vec4f {
  if (dst.a <= 0.0) { return vec4f(0.0); }
  return vec4f(painted(srgb(dst.rgb / dst.a)), 1.0) * dst.a;
}

// The animal `hit` laid over the pixel `px` of the target (`p` its place down the draw), premultiplied, hidden by the trees in
// front of it (lib/trees_read.wgsl), its shadow merged with theirs.
fn hit_over(hit: AnimalHit, p: vec2f, px: vec2f) -> vec4f {
  let trees = trees_at(px);
  var dst = vec4f(0.0);
  var shade = trees.shade;
  hit_lay(&dst, &shade, hit, trees, p);
  return hits_paint(dst);
}

// What an animal's sprite and its shadow fill, m from its foot: the corner west and north, and the corner east and south.
struct Fill { lo: vec2f, hi: vec2f }

// The box animal `ent`'s cell `k` (mirrored where `mirror`), drawn `len` m long, fills (herd_marks.wgsl `animal_seen_in`): its sprite's own box (`cell_box`: the
// texels its cover fills, not its whole frame), standing on its foot, and the shadow it casts along the sun (cast.wgsl `cast_uv`: from its foot to the cast's
// end south, as far east, and half the cast's width across the light each way; and `SHADOW_NEAR` of its length back along the light from the foot).
fn animal_fill(ent: i32, k: i32, mirror: bool, len: f32) -> Fill {
  let scale = len / animal_len(ent);
  let side = animal_side(ent) * scale;
  let foot = animal_foot(ent);
  let box = cell_box(ent, k);
  let across = (vec2f(box.lo.x, box.lo.x + box.size.x) / box.frame - 0.5) * side;
  let sprite_x = select(across, -across.yx, mirror);
  let sprite_y = (vec2f(box.lo.y, box.lo.y + box.size.y) / box.frame - foot) * side;
  let c = cast_of(ANIMAL_STAND * animal_cell_high(ent, k) * scale, side, 0.0, SHADOW_REACH * len);
  let half = 0.5 * c.w / ACROSS_LIGHT;
  let back = SHADOW_NEAR * c.long;
  return Fill(min(vec2f(sprite_x.x, sprite_y.x), vec2f(-half - back, -back)), max(vec2f(sprite_x.y, sprite_y.y), vec2f(c.long + half, c.long)));
}
