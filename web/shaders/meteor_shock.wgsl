// uses: draw.wgsl water.wgsl flame.wgsl noise3.wgsl shower.wgsl meteor_show.wgsl live_depth.wgsl live_view.wgsl trees_read.wgsl soft_cover.wgsl meteor_ground.wgsl shock.wgsl ground_window.wgsl
// The shock of one landing on land of the Meteor shower (web/src/air-meteor.ts, lib/shock.wgsl), while it is seen: a ring
// of `SHOCK_SEGMENTS` quads over where its band and mist are now, the first of what lies on the ground, under the
// landing's light and the clouds.

// The ground's fine height (red, green), and the depth of the liquid standing on it (blue), over the window `shower.fine`
// (lib/ground_window.wgsl), where the shock's band reads the land it runs over (`terrain_of`).
@group(0) @binding(7) var fine_tex: texture_2d<f32>;

// The land under the shock's band at `rel` (m from the strike) of a crater `rc` m wide, seen at `e` m a pixel, from the ground
// window (lib/shock.wgsl `Terrain`): how steeply the ground there rises away from the strike (`.ridge`, -1..1: the slope
// over `RIDGE_SLOPE`, read over `RIDGE_STEP_M` m or a few pixels toward the strike, the front's side of a ridge faces it), and
// how much of it lies under standing liquid (`.wet`, 0..1: deeper than `WET_DEPTH_M.x` to `.y` m). With no window, flat dry ground.
const RIDGE_STEP_M = 20.0; const RIDGE_SLOPE = 0.35; const WET_DEPTH_M = vec2f(0.3, 2.0);
fn terrain_of(rel: vec2f, rc: f32, e: f32) -> Terrain {
  let at = shower.frame.xy + pix_local;
  let here = fine_at(at, shower.fine);
  if (here.share <= 0.0) { return Terrain(0.0, 0.0); }
  let step = max(RIDGE_STEP_M, 4.0 * e) * normalize(rel + vec2f(1e-4, 0.0));
  let toward = fine_at(at - step, shower.fine);
  let g = fine_ground(here);
  let rise = (g.x - fine_ground(toward).x) / max(length(step), 1e-3);
  return Terrain(here.share * clamp(rise / RIDGE_SLOPE, -1.0, 1.0), here.share * ease(WET_DEPTH_M.x, WET_DEPTH_M.y, g.y));
}

// Instance `n` is the ring's `n`th piece: its corners lie on the inner circle and outside the outer one (the chord
// between two of them holds the arc). Neighbours share their corners, so no pixel is drawn twice.
@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> Landed {
  let k = i32(pick.k.x);
  let l = landing_of(k);
  let ring = shock_ring(l.clock);
  let turn = f32((n + (i & 1u)) % u32(SHOCK_SEGMENTS)) * (2.0 * PI / f32(SHOCK_SEGMENTS));
  let r = select(ring.x, ring.y / cos(PI / f32(SHOCK_SEGMENTS)), i >= 2u);
  let at = spot(shower.hit[k].xy + vec2f(cos(turn), sin(turn)) * r * l.rc);
  return Landed(at.pos, at.px);
}

@fragment fn fs(v: Landed) -> @location(0) vec4f {
  pix_origin = shower.frame.xy;
  pix_local = shower.corner.xy + v.px * shower.frame.z;
  let k = i32(pick.k.x);
  let l = landing_of(k);
  let front = shock(pix_local - shower.hit[k].xy, l.rc, l.clock, l.seed, shower.frame.z);
  return grounded(v.px, Seen(front.light * l.exposure, front.cover * l.thin), vec3f(0.0));
}
