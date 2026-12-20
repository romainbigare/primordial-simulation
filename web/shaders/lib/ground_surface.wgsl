// The edge of standing liquid is found from how fast its depth changes across the ground, the ground's slope: no slower
// than this (rise over run), so on flat ground the edge still lies within a pixel's footprint where the depth crosses.
const SHORE_RISE_LEAST = 1e-3;
// The relief moves the ground's height fully on ground drawn this steep (rise over run), less on gentler, and none
// under standing liquid deeper than `RELIEF_UNDER_M` (each of its knobs drew a round shoal in clear water, in rows along
// the coast; the colour sways the bed's depth instead, water.wgsl `bed_sway`).
const RELIEF_EDGE_SLOPE = 0.1; const RELIEF_UNDER_M = 2.0;
// Beside standing liquid, on ground the tiles draw over its level, the relief lowers the ground by no more than
// `RELIEF_DIP_M`: its knobs a few metres high would sink the slope of a pond's bank under the level in lens-shaped pools
// cut off where the pond's texels end; so the water's edge moves by the relief only where the bank lies that near the
// level.
const RELIEF_DIP_M = 0.3;

// What the terrain and plant roots read of the ground at a point before it looks at water or cover: the tiles' ground with the relief
// finer than they are added to its height and slope, the loose ground, the bed it bares and what the liquid laid.
struct LandGround { g: Tiled, tiled: Tiled, place: Place, loose_mean: f32, loose: f32, bare: f32, laid: Laid, reach: vec2i, fine: Relief }

fn land_ground(at: vec2f, e: f32) -> LandGround {
  var g = ground_at(at, true);
  // The place the samples' fields are read at (rock.wgsl `sample_place`).
  let place = sample_place(at, e);
  // The loose ground with its patches, the bed it bares, what the liquid laid on it, the channel's sample and
  // discharge, and the relief finer than the tiles (relief.wgsl), which moves the ground's height and slope: the
  // shading's normal and the fine line of a shore.
  let loose_mean = loose_at(place);
  let loose = loose_seen(at, loose_mean, e);
  let bare = bed_shows(loose);
  var laid = laid_at(place);
  let reach = g.channel;
  var fine = relief(e, GullyGround(g.slope, bare, loose, laid.deposit.x, g.twi, min(g.h - land.shows.z, over_ponds(g, 0.0)), g.h));
  // The marks of the small god tools (blows.wgsl) are relief too: their height and slope are added to the ground's fine relief, their self-shade to its horizon.
  if (blow_count() > 0) {
    let blow = blows_relief(pix_origin, pix_local, e);
    fine.h += blow.h;
    fine.slope += blow.slope;
    fine.knob = vec2f(fine.knob.x + blow.h, length(vec2f(fine.knob.y, length(blow.slope))));
    laid.horizon = max(laid.horizon, blow.horizon);
  }
  // The waves' swash follows the shore as the tiles draw it: the relief's bumps would break its line into specks.
  let tiled = g;
  // The relief moves the ground's height as much as the ground drawn is steep (`RELIEF_EDGE_SLOPE`): on a flat shore a
  // bump of a few decimetres would move the water's edge by tens of metres into a fringe of puddles.
  g.h += fine.h * ease(0.0, RELIEF_EDGE_SLOPE, length(g.slope)) * (1.0 - ease(0.0, RELIEF_UNDER_M, standing(g)));
  if (tiled.water.y > 0.0 && tiled.h > tiled.water.x) { g.h = max(g.h, tiled.h - RELIEF_DIP_M); }
  g.slope += fine.slope;
  return LandGround(g, tiled, place, loose_mean, loose, bare, laid, reach, fine);
}
