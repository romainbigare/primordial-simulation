// The flood of a course at a point (web/src/flood-live.ts, web/src/flood-state.ts): the state of the course at the clock's
// moment (the two frames it stands between, blended as numbers on the page) over a box of the terrain's samples. Of each
// sample, in `course_state`: the level of the water's surface over 0 m (of a dry sample, a level under its ground that
// keeps the water's edge where it lies: flood-state.ts), the depth of the course's liquid over its ground (m; 0 dry,
// negative over the open liquid the map draws itself) and the velocity east and south (m/s); in `course_more`, how long
// the liquid has stood there (s), and of the trees' canopy over it the share of the ground their crowns close, their
// height and their marks' width, m (flood-state.ts `canopyOf`); in `course_silt`, 1 where the course's backwash has run
// into the open liquid so far (its silt is there), else 0. All are read texel by texel.
struct Course {
  // The box's west and north edges, m from the map's corner, and a sample's side, m.
  place: vec4f,
  // The box's width and height, samples; the course time shown, s.
  size: vec4f,
  // The origin of the draw, m from the map's corner (a whole multiple of 1024), and the metres a pixel takes and a screen
  // pixel takes (field-window.ts `frameOf`).
  frame: vec4f,
  // The world's point under the first pixel, m from the origin.
  corner: vec4f,
  // How the flood is drawn: how strongly the trees' shade darkens it; y, z and w are not read.
  look: vec4f,
  // The real seconds since the course began (wrapped as the page's real time is: between.ts `REAL_WRAP_S`), and its
  // pace now (course seconds a real second; 1 once it no longer runs); z and w are not read.
  clock: vec4f,
}
@group(0) @binding(33) var<uniform> course: Course;
@group(0) @binding(34) var course_state: texture_2d<f32>;
@group(0) @binding(35) var course_more: texture_2d<f32>;
@group(0) @binding(36) var course_silt: texture_2d<f32>;

// What a point of the flood tells: the water's level over 0 m; the depth the course's wet samples about it hold, m (their
// mean); how much of the point the water holds (`reach`, 0..1: the weight of the samples about it that are wet or open
// liquid) and how much the course's own wet samples hold (`held`, 0..1: the flood's silt reaches as far into the map's own
// water); the current (east and south, m/s) and how long ago the flood came, s (their means over the wet samples); and
// the trees' canopy over it (the share of the ground their crowns close, their height and their marks' width, m); and the
// reach of its silt in the open liquid (0..1: the weight of the samples about it the backwash ran into, as the map's
// `flood_at` gives it of a flood laid).
struct Surface { level: f32, depth: f32, reach: f32, held: f32, flow: vec2f, age: f32, canopy: vec3f, silt: f32 }

// The flood at `at` (m from the map's corner): the samples about it through their centres as a B-spline (draw.wgsl
// `b_spline`: no sample's square shows). Nine texels of each of the three textures.
fn course_surface(at: vec2f) -> Surface {
  let c = b_spline((at - course.place.xy) / course.place.z - 0.5);
  let last = vec2i(course.size.xy) - 1;
  var level = 0.0;
  var reach = 0.0;
  var held = 0.0;
  var depth = 0.0;
  var flow = vec2f(0.0);
  var age = 0.0;
  var canopy = vec3f(0.0);
  var silt = 0.0;
  for (var k = 0; k < B_TAPS; k++) {
    let s = clamp(b_texel(c, k), vec2i(0), last);
    let t = textureLoad(course_state, s, 0);
    let w = b_weight(c, k);
    let more = textureLoad(course_more, s, 0);
    canopy += w * more.yzw;
    silt += w * textureLoad(course_silt, s, 0).x;
    level += w * t.x;
    if (t.y != 0.0) { reach += w; }
    if (t.y > 0.0) {
      held += w;
      depth += w * t.y;
      flow += w * t.zw;
      age += w * more.x;
    }
  }
  if (held <= 0.0) { return Surface(-NO_LIQUID_M, 0.0, 0.0, 0.0, vec2f(0.0), 0.0, canopy, silt); }
  return Surface(level, depth / held, reach, held, flow / held, age / held, canopy, silt);
}
