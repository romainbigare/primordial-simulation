// The water of a flood at a point (web/src/flood-live.ts, web/src/flood-state.ts): a pair of frames over a box of the
// terrain's samples, blended at the clock's share of the way from the one before to the latest, so the textures are written
// only when the frames change. Of each sample, in `course_state`'s first rows: the level of the water's surface over 0 m
// (of a dry sample, a level under its ground that keeps the water's edge where it lies: flood-state.ts) and the depth of
// the liquid over its ground (m; 0 dry, negative over the open liquid the map draws itself) of the frame before, then of
// the latest; in the rows under them the velocity east and south (m/s) of each. In `course_more`, how long the liquid has
// stood there at the latest frame's time (s), and of the trees' canopy over it the share of the ground their crowns close,
// their height and their marks' width, m (flood-state.ts `canopyOf`); in `course_silt`, the share of the silt the open
// liquid holds there before and after. All are read texel by texel.
struct Course {
  // The box's west and north edges, m from the map's corner, and a sample's side, m.
  place: vec4f,
  // The box's width and height, samples.
  size: vec4f,
  // How strongly the trees' shade darkens the water; 1 where the depth between the frames falls as a standing sheet's
  // does (by the same share at each step of the way), 0 where it moves at an even pace (a course's frames); the share of
  // the way from the frame before to the latest; the s by which the latest frame's time is ahead of the time shown.
  look: vec4f,
  // The real seconds since the course began (wrapped as the page's real time is: between.ts `REAL_WRAP_S`), and its
  // pace now (course seconds a real second; 1 once it no longer runs); z and w are not read.
  clock: vec4f,
}
@group(0) @binding(33) var<uniform> course: Course;
@group(0) @binding(34) var course_state: texture_2d<f32>;
@group(0) @binding(35) var course_more: texture_2d<f32>;
@group(0) @binding(36) var course_silt: texture_2d<f32>;

// A sample holds liquid from this depth on, m (flood-state.ts `WET_M`); under it the water fades out, down to the depth a
// standing sheet's sample is taken to end at, m, where none is left.
const WET_M = 0.05; const DRIED_M = 0.01;

// The depth between the frames' `a` and `b` m at the share `s` of the way: a standing sheet's falls by the same share at
// each step (the core's sheet drains as exp(-t / tau)), and ends at `DRIED_M` where its sample ends dry; a course's moves
// at an even pace.
fn drained(a: f32, b: f32, s: f32) -> f32 {
  return select(mix(a, b, s), a * pow(max(b, DRIED_M) / a, s), course.look.y > 0.5 && a > 0.0);
}

// What a point of the flood tells: the water's level over 0 m; the depth the wet samples about it hold, m (their mean);
// how much of the point the water holds (`reach`, 0..1: the weight of the samples about it that are wet or open liquid)
// and how much the wet samples hold (`held`, 0..1: the flood's silt reaches as far into the map's own water); the current
// (east and south, m/s) and how long ago the flood came, s (their means over the wet samples); the trees' canopy over it
// (the share of the ground their crowns close, their height and their marks' width, m); and the silt in the open liquid:
// the weight of the samples about it that hold some (`silt`, 0..1, the reach of the plume) and how much of it is left
// (`left`, 0..1).
struct Surface { level: f32, depth: f32, reach: f32, held: f32, flow: vec2f, age: f32, canopy: vec3f, silt: f32, left: f32 }

// The flood at `at` (m from the map's corner): the samples about it through their centres as a B-spline (draw.wgsl
// `b_spline`: no sample's square shows). Nine samples of each of the textures.
fn course_surface(at: vec2f) -> Surface {
  let c = b_spline((at - course.place.xy) / course.place.z - 0.5);
  let last = vec2i(course.size.xy) - 1;
  let share = course.look.z;
  var level = 0.0;
  var reach = 0.0;
  var held = 0.0;
  var depth = 0.0;
  var flow = vec2f(0.0);
  var age = 0.0;
  var canopy = vec3f(0.0);
  var silt = 0.0;
  var left = 0.0;
  for (var k = 0; k < B_TAPS; k++) {
    let s = clamp(b_texel(c, k), vec2i(0), last);
    let t = textureLoad(course_state, s, 0);
    let w = b_weight(c, k);
    let more = textureLoad(course_more, s, 0);
    canopy += w * more.yzw;
    let mud = mix(textureLoad(course_silt, s, 0).x, textureLoad(course_silt, s, 0).y, share);
    silt += w * step(0.001, mud);
    left += w * mud;
    var here = mix(t.x, t.z, share);
    if (t.y < 0.0 || t.w < 0.0) {
      reach += w;
    } else if (t.y > 0.0 || t.w > 0.0) {
      let d = drained(t.y, t.w, share);
      let wet = ease(DRIED_M, WET_M, d);
      // (Its ground from the wet end, and the dry end's level where one is dry: the level slides to it as it dries.)
      let ground = select(t.z - t.w, t.x - t.y, t.y > 0.0);
      let dry = select(t.z, t.x, t.w > 0.0);
      here = mix(dry, ground + d, wet);
      let v = textureLoad(course_state, s + vec2i(0, i32(course.size.y)), 0);
      reach += w * wet;
      held += w * wet;
      depth += w * wet * d;
      flow += w * wet * mix(v.xy, v.zw, share);
      age += w * wet * max(more.x - course.look.w, 0.0);
    }
    level += w * here;
  }
  let left_share = left / max(silt, 1e-4);
  if (held <= 0.0) { return Surface(-NO_LIQUID_M, 0.0, 0.0, 0.0, vec2f(0.0), 0.0, canopy, silt, left_share); }
  return Surface(level, depth / held, reach, held, flow / held, age / held, canopy, silt, left_share);
}

// Steam rises where the liquid came over a fire for `STEAM_S` s of the scene, its grey-white `STEAM_RGB`.
const STEAM_S = 4.0; const STEAM_RGB = vec3f(0.86, 0.87, 0.88);

// Whether the liquid has come to `at` (m from the map's corner) by the time shown: the share of the point it has (x, 0..1,
// by the weights `course_surface` reads the liquid with) and how long ago, s of the scene (y, the mean over those, at the
// course's pace now). Both 0 where no flood is drawn (a box of no size).
fn arrived(at: vec2f) -> vec2f {
  if (course.size.x <= 0.0) { return vec2f(0.0); }
  let c = b_spline((at - course.place.xy) / course.place.z - 0.5);
  let last = vec2i(course.size.xy) - 1;
  var share = 0.0;
  var age = 0.0;
  for (var k = 0; k < B_TAPS; k++) {
    let since = textureLoad(course_more, clamp(b_texel(c, k), vec2i(0), last), 0).x - course.look.w;
    if (since > 0.0) {
      let w = b_weight(c, k);
      share += w;
      age += w * since;
    }
  }
  return vec2f(share, age / max(share * course.clock.y, 1e-4));
}

// The smoke `smoke` (premultiplied) of a fire where the liquid has come (`reached`, `arrived`): it turns to steam, which
// thins out over `STEAM_S`; no more rises after.
fn quenched(smoke: vec4f, reached: vec2f) -> vec4f {
  let steam = vec4f(STEAM_RGB * smoke.a, smoke.a) * (1.0 - ease(0.0, STEAM_S, reached.y));
  return mix(smoke, steam, reached.x);
}
