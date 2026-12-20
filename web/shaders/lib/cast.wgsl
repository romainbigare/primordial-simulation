// What a thing that stands up from its foot casts on the ground (models.wgsl, herd_marks.wgsl): the cover of a ray through
// layers of leaves or of a coat, and the cast shadow of a sprite.
// The share of `dense` layers of a texel's cover `a` that a ray meets.
fn layered_cover(a: f32, dense: f32) -> f32 { return 1.0 - pow(1.0 - min(a, 1.0), dense); }
// A ray through a crown's whole depth, not down through its top as the map sees it, meets `SHADOW_LAYERS` times as many leaves (for a small crown and for a big one).
const SHADOW_LAYERS = vec2f(2.0, 3.0);

// A thing standing up from its foot (a plant, a dead tree) casts its sprite on the ground away from the sun
// (south-east): each of its texels over its foot, at a height on it, laid `shadow_run` (land.wgsl: the month's sun) times that height
// south and as far east, and across the light's way as far as it lies across the sprite. A crown and a stem are round,
// so the sun meets them as wide as the map sees them: the shadow is the sprite's whole width across the light, not the
// narrower shadow of a flat card facing south. A pixel looks for a mark no farther than its lattice's reach `side` m east
// and south of the mark's foot (cover.wgsl `lattice`, mark_plant.wgsl `mark_box`): a shadow that would reach farther is drawn
// smaller, all of it by one factor, so it is never cut by a straight line. The cast of a thing `h` m tall and `w` m
// wide, its top leaning `top` m east: how long it lies south, how wide, and how far east its top lies, m.
struct Cast { long: f32, w: f32, top: f32 }
fn cast_of(h: f32, w: f32, top: f32, side: f32) -> Cast {
  let long = shadow_run() * h;
  let reach = cast_reach(Cast(long, w, top));
  let k = min(1.0, side / max(max(reach.x, reach.y), 1e-6));
  return Cast(k * long, k * w, k * top);
}

// The light's way runs north-west to south-east: a ground point lies (east - south) times this across it from a cast's
// axis, and half a cast's width across it reaches half this of its width east and south (1 / sqrt 2).
const ACROSS_LIGHT = 0.70711;
// How far cast `c` reaches east and south of its foot, m.
fn cast_reach(c: Cast) -> vec2f {
  let side = c.long + 0.5 * ACROSS_LIGHT * c.w;
  return vec2f(side + abs(c.top), side);
}

// A stem stands round on the ground: its shadow starts across its whole base, and the base is read `BASE_ROW` of the
// sprite's height over its foot (the lowest rows of a sprite are the near rim of its stem's foot, narrower than the stem).
const BASE_ROW = 0.03;

// Where the ground point v (m from the foot, east and south) lies on the sprite cast `c` lays (uv: across, and down, 1
// at the sprite's bottom; its foot `foot` of its height over that), its base read as the stem just over it (`BASE_ROW`);
// out of 0..1 where the cast does not reach.
fn cast_uv(c: Cast, v: vec2f, foot: f32) -> vec2f {
  let up = v.y / max(c.long, 1e-6);
  if (up < 0.0 || up > 1.0) { return vec2f(-1.0); }
  return vec2f(ACROSS_LIGHT * (v.x - v.y - c.top * up) / max(c.w, 1e-6) + 0.5, min((1.0 - foot) * (1.0 - up), 1.0 - foot - BASE_ROW));
}

// The plant cast uses perpendicular ground axes, so width lies across the light and height along it.
// Its top follows the sprite's eastward lean as well as the sunward projection.
fn plant_cast_uv(c: Cast, v: vec2f) -> vec2f {
  let up = (v.x + v.y) / max(2.0 * c.long + c.top, 1e-6);
  return vec2f(ACROSS_LIGHT * (v.x - v.y - c.top * up) / max(c.w, 1e-6) + 0.5, 1.0 - up);
}
