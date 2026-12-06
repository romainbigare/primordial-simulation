// The moving flood the live layer draws (web/src/flood-live.ts, shaders/flood.wgsl): the frames of a flood's course (wasm
// `course_advance`) laid over a box of the terrain's samples, read at a point. Of each sample: how deep the liquid stands
// over its ground (m), the velocity east and south (m/s) and when it first came (s into the course, -1: not yet). The
// texture holds the frame the box drew last and, under it, the one before; the state shown is between them by the share
// the clock gives, as the other states that move between two frames are.
struct Course {
  // The box's west and north edges, m from the map's corner; a sample's side, m; the share between the two frames, 0..1.
  place: vec4f,
  // The box's width and height, samples; the course time shown, s; the origin of the draw's pixels (below).
  size: vec4f,
  // The origin of the draw, m from the map's corner (a whole multiple of 1024), and the metres a pixel takes and a screen
  // pixel takes (field-window.ts `frameOf`).
  frame: vec4f,
  // The world's point under the first pixel, m from the origin.
  corner: vec4f,
  // How the flood is drawn: how strongly the trees' shade darkens it, and the share of its last frame that stands (the
  // hand-over to the map's own sheet, 1 while the course runs).
  look: vec4f,
}
@group(0) @binding(33) var<uniform> course: Course;
// Four 32-bit numbers a sample over the box's width and, twice its height: the latest frame, then the one before it.
@group(0) @binding(34) var course_tex: texture_2d<f32>;

// What a point of the flood tells: the surface's level over 0 m, the depth the samples about it hold (mean), the share of
// the point the wet samples hold (the reach, 0..1), the current's velocity (east and south, m/s) and how long ago the
// flood came there (s).
struct Surface { level: f32, depth: f32, reach: f32, flow: vec2f, age: f32 }

// Sample `s` of the box (its texel), between the two frames; dry outside the box. Its depth (m), its velocity and its
// arrival time: a place that was dry in a frame takes the other's velocity and arrival whole, so a current that comes does
// not slow to none on the way in.
fn course_of(s: vec2i) -> vec4f {
  let n = vec2i(course.size.xy);
  if (any(s < vec2i(0)) || any(s >= n)) { return vec4f(0.0, 0.0, 0.0, -1.0); }
  let latest = textureLoad(course_tex, s, 0);
  let before = textureLoad(course_tex, s + vec2i(0, n.y), 0);
  let share = course.place.w;
  let depth = mix(before.x, latest.x, share);
  let both = before.x > 0.0 && latest.x > 0.0;
  let flow = select(select(before.yz, latest.yz, latest.x > 0.0), mix(before.yz, latest.yz, share), both);
  return vec4f(depth, flow, select(latest.w, before.w, latest.w < 0.0));
}

// The flood at `at` (m from the map's corner), the wet samples about it through their centres as a B-spline (draw.wgsl
// `b_spline`: no sample's square shows) as the standing sheet's are (rock.wgsl `flood_level`): the water's level is the
// mean of the wet samples' own (the ground of each at its centre, `coarse_height`, plus its depth), so a dry sample on a
// slope's far side never lifts it, and the share of them that are wet is the point's reach.
fn course_surface(at: vec2f) -> Surface {
  let c = b_spline((at - course.place.xy) / course.place.z - 0.5);
  var sum = vec4f(0.0);
  var flow = vec2f(0.0);
  var age = 0.0;
  var held = 0.0;
  for (var n = 0; n < B_TAPS; n++) {
    let s = b_texel(c, n);
    let t = course_of(s);
    if (t.x > 0.0) {
      let w = b_weight(c, n);
      let centre = course.place.xy + (vec2f(s) + 0.5) * course.place.z;
      sum += w * vec4f(coarse_height(centre) + t.x, t.x, 0.0, 0.0);
      flow += w * t.yz;
      age += w * (course.size.z - max(t.w, 0.0));
      held += w;
    }
  }
  if (held <= 0.0) { return Surface(-NO_LIQUID_M, 0.0, 0.0, vec2f(0.0), 0.0); }
  return Surface(sum.x / held, sum.y / held, held, flow / held, age / held);
}
