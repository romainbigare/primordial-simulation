// The flood of a course at a point (web/src/flood-live.ts): the state of the course at the clock's moment (the two frames
// it stands between, blended as numbers on the page), laid over the box of samples of lib/course.wgsl. Of each sample: how
// deep the liquid stands over its ground (m), the velocity east and south (m/s) and when it first came (s into the course,
// -1: not yet). Beside it, of each sample, the height of its ground at its centre (`coarse_height`, made once for the box).
@group(0) @binding(34) var course_tex: texture_2d<f32>;
@group(0) @binding(35) var course_ground: texture_2d<f32>;

// What a point of the flood tells: the surface's level over 0 m, the depth the samples about it hold (mean), the share of
// the point the wet samples hold (the reach, 0..1), the current's velocity (east and south, m/s) and how long ago the
// flood came there (s).
struct Surface { level: f32, depth: f32, reach: f32, flow: vec2f, age: f32 }

// The flood at `at` (m from the map's corner), the wet samples about it through their centres as a B-spline (draw.wgsl
// `b_spline`: no sample's square shows) as the standing sheet's are (rock.wgsl `flood_level`): the water's level is the
// mean of the wet samples' own (the ground of each at its centre plus its depth), so a dry sample on a slope's far side
// never lifts it, and the share of them that are wet is the point's reach.
fn course_surface(at: vec2f) -> Surface {
  let c = b_spline((at - course.place.xy) / course.place.z - 0.5);
  let n = vec2i(course.size.xy);
  var level = 0.0;
  var depth = 0.0;
  var flow = vec2f(0.0);
  var age = 0.0;
  var held = 0.0;
  for (var k = 0; k < B_TAPS; k++) {
    let s = b_texel(c, k);
    if (any(s < vec2i(0)) || any(s >= n)) { continue; }
    let t = textureLoad(course_tex, s, 0);
    if (t.x > 0.0) {
      let w = b_weight(c, k);
      level += w * (textureLoad(course_ground, s, 0).x + t.x);
      depth += w * t.x;
      flow += w * t.yz;
      age += w * (course.size.z - max(t.w, 0.0));
      held += w;
    }
  }
  if (held <= 0.0) { return Surface(-NO_LIQUID_M, 0.0, 0.0, vec2f(0.0), 0.0); }
  return Surface(level / held, depth / held, held, flow / held, age / held);
}
