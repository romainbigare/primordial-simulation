// A cast ray crosses the two sides of the coat.
const COAT_LAYERS = 2.0;
// The animals of the live map (web/src/sprite-layer.ts), drawn over the slow picture by the live layer (members.wgsl the living, lying.wgsl the dead): each a sprite of
// a real animal (web/src/animal-form.ts picks which, from the kind's genes; web/textures/bake/animals.cjs makes them with the
// plants' camera and light: the animal as the map sees it, from the south and above, in the heading it goes, standing, grazing and
// walking in a cycle of frames), standing on its foot as a plant does, in the shadow it casts as a plant's (models.wgsl `cast_of`).
// Far away they are not drawn at all: an animal shows from `ONE_BY_ONE_PX` pixels long. Where each stands and how it goes is a key of constant velocity on the page's real clock (web/src/sprite-keys.ts), played by them. Where
// a thing stands is a map square and the metres into it (lib/live_view.wgsl), and its draw is worked out in metres from the screen's corner.

struct Herds {
  // How many times as steep the map reads the tiles' slope, how strongly the animals cover the map, and 1 where the
  // animals' sprites are loaded, else 0.
  look: vec4f,
}
@group(0) @binding(3) var<uniform> herds: Herds;
// The animals' sprites (web/src/animal-store.ts): an array of a fixed size that holds the cells of the packs loaded (where each lies is the lookup, `cell_box`), made where animals
// can show, else one blank texel (`herds.look.z` is 0).
@group(0) @binding(40) var animals_tex: texture_2d_array<f32>;

// An animal hides in liquid this deep, m, from the first and wholly from the second.
const HIDDEN_M = vec2f(0.02, 0.12);
// How far an animal's sprite reaches from its foot, in lengths of its body (its cell's half side at most, and its cell's
// foot over its top), and how far its shadow's tip, at most, from its foot (`SHADOW_REACH`).
// The share of an animal's height its shadow is cast from, as a plant's is cast from `STAND` of its height (plant.wgsl).
const ANIMAL_STAND = STAND;
// An animal's shadow blurs over this much of its cell at its foot to this much at its tip, at least a pixel (models.wgsl
// `SHADOW_BLUR`, `SHADOW_SOFT`).
const ANIMAL_SOFT = vec2f(0.017, 0.095);
// The ground blocks skylight in a narrow band at the foot. Its width is a share of the sprite box,
// its depth a share of the body's length, and its opacity falls off towards the edge.
const CONTACT_AXES = vec2f(0.46, 0.095);
const CONTACT_DARK = 0.35;
// How far behind its foot an animal's shadow goes on, in lengths of the shadow (it fades out over it), and the share of its length
// from which its far end fades out: neither end is a straight cut.
const SHADOW_NEAR = 0.3;
const SHADOW_TIP = 0.7;
// The headings baked, around the compass: eight, of which the sprites hold the first five (north, north-east, east,
// south-east, south), the rest the mirror of them.
const HEADINGS = 8;
// How dry the tile's ground `g` is: 1 dry, 0 under a pond's liquid an animal hides in (the ponds' level over the ground, as a
// plant's foot reads it, land_state.wgsl `state_on`; the rivers' and floods' are not read).
fn dry_of(g: Tiled) -> f32 {
  let depth = select(0.0, max(g.water.x - g.h, 0.0) * g.water.y, g.water.x > -NO_LIQUID_M);
  return 1.0 - ease(HIDDEN_M.x, HIDDEN_M.y, depth);
}

// An animal over a pixel: its foot's place, m from the screen's corner, its colour (linear light, before the ground's light) and
// cover, how deep its shadow lies on the ground (0..1), and the ground's light on it.
struct AnimalHit { foot_y: f32, rgb: vec3f, a: f32, shade: f32, lit: vec3f }

// The light the sun and sky give ground of slope `slope`, as the map's plants take it (style.wgsl `relief_tint`).
fn light_on(slope: vec2f) -> vec3f { return relief_tint(vec3f(1.0), relief_light(hill_shade(slope, EXAGGERATE * herds.look.x))); }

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
fn animal_seen(q: vec2f, ground: vec2f, len: f32, e: f32, ent: i32, cell: Cell) -> AnimalSeen {
  let sprite = sprite_at(q, len, ent, cell);
  let t = sprite_of(sprite, e);
  let projection = animal_shadow(ground, len, e, ent, cell, 0.0);
  let across = (sprite.uv.x * sprite.box.frame - sprite.box.lo.x) / max(sprite.box.size.x, 1.0) - 0.5;
  let under = vec2f(across, ground.y / len) / CONTACT_AXES;
  let contact = CONTACT_DARK * (1.0 - smoothstep(0.0, 1.0, dot(under, under)));
  return AnimalSeen(t.rgb, t.a, max(projection, contact));
}

// Where the pixel `q` m east and south of an animal's foot falls in its cell: the cell's box, the place across its frame (0..1,
// y down) and the metres the frame's side covers.
struct SpriteAt { box: CellBox, uv: vec2f, side: f32, flip: f32 }
fn sprite_at(q: vec2f, len: f32, ent: i32, cell: Cell) -> SpriteAt {
  let side = animal_side(ent) * len / animal_len(ent);
  let flip = select(1.0, -1.0, cell.mirror);
  return SpriteAt(cell_box(ent, cell.k), vec2f(flip * q.x / side + 0.5, animal_foot(ent) + q.y / side), side, flip);
}

// The sprite's colour and cover at `s`, `e` m a pixel. (A cell whose pack is not loaded shows nothing.)
fn sprite_of(s: SpriteAt, e: f32) -> vec4f {
  if (s.box.frame <= 0.0) { return vec4f(0.0); }
  let pixel = animal_texel(s.box, s.uv, e / s.side, true);
  // The bake lights the top of the silhouette. Light across its width follows the map's sun,
  // so turning a sprite around does not mirror the warm shoulder and the cool underside.
  let box = (s.uv * s.box.frame - s.box.lo) / s.box.size - 0.5;
  let facing = dot(box * vec2f(s.flip, 1.0), LIGHT.xy);
  let light = mix(SHADE_TINT, LIT_TINT, smoothstep(-0.43, 0.32, facing));
  return vec4f(pixel.rgb * light, pixel.a);
}

// The sprite of an animal seen at `q` m east and south of its foot: its colour and cover.
fn animal_sprite(q: vec2f, len: f32, e: f32, ent: i32, cell: Cell) -> vec4f { return sprite_of(sprite_at(q, len, ent, cell), e); }

// The shadow of an animal on the ground at `q` m east and south of its foot, its edge blurred at least `soft` m wide: the cell's cover at the
// height its ground point stands at, laid along the sun's way.
fn animal_shadow(q: vec2f, len: f32, e: f32, ent: i32, cell: Cell, soft_m: f32) -> f32 {
  let scale = len / animal_len(ent);
  let side = animal_side(ent) * scale;
  let foot = animal_foot(ent);
  let flip = select(1.0, -1.0, cell.mirror);
  let box = cell_box(ent, cell.k);
  if (box.frame <= 0.0) { return 0.0; }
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
    let blur = max(e, soft_m) / side;
    let soft = max(blur, mix(ANIMAL_SOFT.x, ANIMAL_SOFT.y, up));
    return CROWN_SHADOW * layered_cover(animal_texel(box, at, soft, false).a, COAT_LAYERS) * smoothstep(-SHADOW_NEAR, 0.0, ahead) * (1.0 - smoothstep(SHADOW_TIP, 1.0, ahead));
  }
  return 0.0;
}

// The place `foot` (m from the screen's corner) in the frame of `tile_at`: m from the map's corner.
fn world_of(foot: vec2f) -> vec2f { return view_world() + foot; }

// The animal `hit` laid over `dst` (premultiplied; `shade` the shadow so far, merged with the trees') at the pixel whose trees are
// `trees`, `p` its place from the screen's corner, hidden by the trees in front of it (lib/trees_read.wgsl).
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

// The animal `hit` laid over the pixel `px` of the target (`p` its place from the screen's corner), premultiplied, hidden by the trees in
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

// The box animal `ent`'s cell `k` (mirrored where `mirror`), drawn `len` m long, fills (herd_marks.wgsl `animal_seen`): its sprite's own box (`cell_box`: the
// texels its cover fills, not its whole frame), standing on its foot, and the shadow it casts along the sun (cast.wgsl `cast_uv`: from its foot to the cast's
// end south, as far east, and `SHADOW_NEAR` of its length back along the light from the foot).
fn animal_fill(ent: i32, k: i32, mirror: bool, len: f32) -> Fill {
  let scale = len / animal_len(ent);
  let side = animal_side(ent) * scale;
  let foot = animal_foot(ent);
  let box = cell_box(ent, k);
  let across = (vec2f(box.lo.x, box.lo.x + box.size.x) / box.frame - 0.5) * side;
  let sprite_x = select(across, -across.yx, mirror);
  let sprite_y = (vec2f(box.lo.y, box.lo.y + box.size.y) / box.frame - foot) * side;
  let c = cast_of(ANIMAL_STAND * animal_cell_high(ent, k) * scale, side, 0.0, SHADOW_REACH * len);
  // Invert cast_uv across the light. Only the packed columns can cast a shadow. The centre line has x = y.
  let shadow_x = sprite_x * (c.w / (side * ACROSS_LIGHT));
  let back = SHADOW_NEAR * c.long;
  let depth = CONTACT_AXES.y * len;
  let lo = min(vec2f(sprite_x.x, min(sprite_y.x, -depth)), vec2f(shadow_x.x - back, -back));
  let hi = max(vec2f(sprite_x.y, max(sprite_y.y, depth)), vec2f(c.long + shadow_x.y, c.long));
  return Fill(lo, hi);
}
