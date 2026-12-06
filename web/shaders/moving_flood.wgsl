// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl between.wgsl rock.wgsl flood.wgsl live_depth.wgsl trees_read.wgsl course.wgsl course_read.wgsl flood_flow.wgsl
// The moving flood over the live map (web/src/flood-live.ts), the water of the core's course (lib/course.wgsl): drawn over the
// slow picture at every beat of the live layer, from the frames of the course the clock stands between. At each pixel the
// water's level (the wet samples' ground and depth, through their centres as a B-spline) is set against the map's own fine
// ground (lib/land.wgsl `flood_surface`: the same rule the standing sheet is drawn by), so the waterline follows every bump,
// bank and hollow at every zoom, and its depth, its current and the time since it came give the look of its water
// (lib/flood_flow.wgsl). Over the map's own liquid (a sea, a lake, a river: the frame holds no depth there) it is the silt
// the flood carries into it, thinning with the reach of the wet samples. The trees of the slow picture hide it where they stand
// in front (lib/trees_read.wgsl) and shade it. Colours are the screen's shares, 0..1, premultiplied.

// The silt the flood carries over the map's own liquid is this much of full where the wet samples hold it all, and lighter
// the farther it spreads (the reach of the wet samples, `SILT_REACH`).
const SILT_COVER = 0.6; const SILT_REACH = vec2f(0.0, 0.5);

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  pix_origin = course.frame.xy;
  pix_local = course.corner.xy + v.px * course.frame.z;
  bends_e = course.frame.w;
  let at = pix_origin + pix_local;
  let e = course.frame.z;
  let time = course.size.z;
  let s = course_surface(at + flood_warp(at, e));
  if (s.reach <= 0.0) { return vec4f(0.0); }
  let g = ground_at(at, false);
  var rgb = vec3f(0.0);
  var a = 0.0;
  if (standing(g) > FILM_M) {
    // The map's own liquid takes the silt: darker brown where the flood is thick, none where it thins out.
    let silt = SILT_COVER * ease(SILT_REACH.x, SILT_REACH.y, s.reach);
    let n = 0.85 + 0.15 * noise(at / 60.0, NOISE_K + 154).x;
    rgb = mix(FLOOD_BODY, FLOOD_BODY_DEEP, 0.5) * n * silt;
    a = silt;
  } else {
    let over = flood_surface(vec3f(s.level, s.depth, s.reach), at, g.h, length(g.slope), e);
    let water = moving_water(at, e, max(over, 0.0), s.flow, s.age, time);
    // The ground wetted beside the water's edge is dark.
    let wet = select(WET_COVER * ease(-FLOOD_WET_M, 0.0, over), 0.0, over >= 0.0);
    rgb = water.rgb + (1.0 - water.cover) * FLOOD_WET_RGB * wet;
    a = water.cover + (1.0 - water.cover) * wet;
  }
  // The trees in front hide it; the plants' shade darkens it.
  let t = trees_at(v.px);
  let seen = (1.0 - trees_hide(t, 0.0)) * course.look.y;
  rgb *= seen * (1.0 - course.look.x * t.shade);
  a *= seen;
  if (a <= 0.0) { return vec4f(0.0); }
  return vec4f(srgb(rgb / a) * a, a);
}
