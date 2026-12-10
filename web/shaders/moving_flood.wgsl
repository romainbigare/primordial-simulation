// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl land_tile.wgsl land_cells.wgsl land_soil.wgsl land_state.wgsl between.wgsl rock.wgsl rock_flows.wgsl rock_channel.wgsl flood.wgsl live_depth.wgsl trees_read.wgsl hollows.wgsl gullies.wgsl relief.wgsl clumps.wgsl course.wgsl flood_flow.wgsl flood_ways.wgsl
// The moving flood over the live map (web/src/flood-live.ts), the water of the core's course (lib/course.wgsl): drawn over the
// slow picture at every beat of the live layer, from the state of the course at its clock's moment. At each pixel the
// water's level (the samples' levels through their centres as a B-spline) is set against the map's own ground there by the
// rule the standing sheet is drawn by (lib/land_state.wgsl `flood_surface`: its swash and its mud, its edge faded where the
// samples hold the point in part), so the waterline follows every bump, bank and hollow at every zoom; the water's depth
// there, its current and the time since it came give its look (lib/flood_flow.wgsl `moving_water`). Over the map's own
// liquid (a sea, a lake, a river) it is the silt the course's backwash has carried into it so far (lib/flood_ways.wgsl
// `silt_share`), and once the course is laid the silt the floods carried out (`Counters::silt`, the same samples): the
// one drawer of a flood's silt, which the map does not draw. Where the liquid over the banks is a thin running sheet (no
// deeper than `land.soil.w`, the core's `FLOODED_LEAST_M`), it draws nothing inside a channel's water: the map draws that
// water, its channel swollen by the sheet it gathers (web/src/land-flows.ts `layChannels`); deeper, the channel lies under the
// flood and the flood covers it. So one of the two always draws a channel's water, while the course runs and once it is
// laid. The trees of the slow picture hide it where they
// stand in front (lib/trees_read.wgsl) and shade it; the crowns of the cover's field hide it too, as far as they stand out
// of it. Colours are the screen's shares, 0..1, premultiplied.

// The silt over the map's own liquid covers it this much where it is all the flood's.
const SILT_COVER = 0.85;
// The colour of the thin silt far from the mouth (a pale green-brown, linear light) and the share of silt from which it
// is the flood's own dark brown.
const SILT_FAR_RGB = vec3f(0.17, 0.15, 0.08); const SILT_DARK = vec2f(0.35, 1.0);

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  pix_origin = course.frame.xy;
  pix_local = course.corner.xy + v.px * course.frame.z;
  bends_e = course.frame.w;
  let at = pix_origin + pix_local;
  let e = course.frame.z;
  let s = course_surface(at + flood_warp(at, e));
  if (s.held <= 0.0 && s.silt <= 0.0) { return vec4f(0.0); }
  let g = ground_at(at, true);
  // How much of the point is the map's channel's water (rock_channel.wgsl `channel_at`), its edge over a pixel, where the flood
  // runs thin enough over the banks to leave the channel seen.
  let ch = channel_at(g, discharge_at(g, at));
  let in_channel = select(0.0, 1.0 - smoothstep(ch.water - e, ch.water + e, abs(g.sd - ch.middle)), ch.water > 0.0 && s.depth <= land.soil.w);
  if (in_channel >= 1.0) { return vec4f(0.0); }
  var rgb = vec3f(0.0);
  var a = 0.0;
  // The water's depth over the ground at the point, m (none over the map's own liquid, where no tree stands).
  var water_m = 0.0;
  if (standing(g) > FILM_M) {
    let silt = SILT_COVER * silt_share(at, s.silt, 0.0, standing(g), e);
    rgb = mix(SILT_FAR_RGB, mix(FLOOD_BODY, FLOOD_BODY_DEEP, 0.5), ease(SILT_DARK.x, SILT_DARK.y, silt / SILT_COVER)) * silt;
    a = silt;
  } else {
    let over = flood_surface(vec3f(s.level, s.depth, s.reach), at, g.h, length(g.slope), e);
    water_m = max(over, 0.0);
    // (Only where the water stands over the ground is it water: the ground beside it is wet, never a film of foam.)
    var water = Water(vec3f(0.0), 0.0);
    if (over > 0.0) { water = moving_water(at, e, Moving(over, s.flow, s.age, course.clock.x, course.clock.y)); }
    // The ground wetted beside the water's edge is dark.
    let wet = select(WET_COVER * ease(-FLOOD_WET_M, 0.0, over), 0.0, over >= 0.0);
    rgb = water.rgb + (1.0 - water.cover) * FLOOD_WET_RGB * wet;
    a = water.cover + (1.0 - water.cover) * wet;
  }
  // The trees in front hide it; the plants' shade darkens it. Where the trees are drawn as the cover's field (their marks
  // take too few pixels, draw.wgsl `as_crown`), their crowns hide it where the field draws them over it, in their
  // clumps with the glades between (cover_field.wgsl `cover_field`: clumps.wgsl `crowned`, `clumped`), as far as they
  // stand out of it: under it, as a plant that wades is seen through the muddy water (style.wgsl `flood_wade`). No
  // crown stands over the map's own liquid, so its silt is never hidden so.
  let t = trees_at(v.px);
  var field_hides = 0.0;
  if (water_m > 0.0 && s.canopy.x > 0.0) {
    let crowns = clumped(crowned(clumps_at(at, e), s.canopy.z, s.canopy.x), s.canopy.x, s.canopy.x);
    field_hides = crowns * (1.0 - as_crown(s.canopy.z, e)) * flood_wade(vec3f(0.0), water_m, s.canopy.y, e).w;
  }
  let seen = (1.0 - trees_hide(t, 0.0)) * (1.0 - min(field_hides, 1.0));
  rgb *= seen * (1.0 - course.look.x * t.shade) * (1.0 - in_channel);
  a *= seen * (1.0 - in_channel);
  if (a <= 0.0) { return vec4f(0.0); }
  return vec4f(srgb(rgb / a) * a, a);
}
