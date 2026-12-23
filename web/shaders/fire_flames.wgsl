// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl land_tile.wgsl land_fields.wgsl land_cells.wgsl land_soil.wgsl land_state.wgsl season.wgsl between.wgsl rock.wgsl rock_flows.wgsl rock_channel.wgsl fire.wgsl fire_burn.wgsl fire_scar.wgsl smoke.wgsl flame.wgsl fire_front.wgsl live_depth.wgsl live_view.wgsl live_ground.wgsl trees_read.wgsl visibility.wgsl course.wgsl
// The flames over the live map (web/src/flames.ts; drawn only about the fronts that move): the flames along the front of
// each burning patch (the outer edge of the square's burnt share, fire_burn.wgsl `under_share`) and of a burn of god
// mode as it grows (fire.wgsl `burn_at`), the glow of their zone and the ground ahead, and the sparks (lib/flame.wgsl).
// Light the flames give is added to the map's colour; none where a flood's liquid has come (lib/course.wgsl `arrived`).
// Colours are the screen's shares, 0..1, premultiplied.

// A fire line glows over the ground about it: bright over its zone, whose width is no less than `GLOW_PX` pixels (a
// front seen from afar is a glowing line), and as a halo ahead of it that dies away over `HALO_LENGTHS` flame lengths
// (no less than `HALO_PX` pixels) as bright as `HALO_SHARE` of the line's; by `FLAME_GLOW` of it where flames show.
const GLOW_PX = 5.0; const HALO_LENGTHS = 2.5; const HALO_PX = 6.0; const HALO_SHARE = 0.4; const FLAME_GLOW = 0.5;
const FRONT_GLOW = 0.9;
const FRONT_COOL = 0.3; const FRONT_VARY_LENGTHS = 12.0; const FRONT_VARY_PX = 24.0; const FRONT_VARY_HZ = 0.15;
const FRONT_HEAT_GAIN = 1.8;
// Its brightness flickers by `GLOW_FLICKER.y` about `GLOW_FLICKER.x` in patches a flame length across (no less than
// `GLOW_FLICKER_PX` pixels), `GLOW_HZ` flame lengths a second.
const GLOW_FLICKER = vec2f(0.8, 0.45); const GLOW_FLICKER_PX = 6.0; const GLOW_HZ = 1.2;
// What a fire line gives at `at`, its flames `len` m long over a zone `depth` m deep, seen at `e` m a pixel at time
// `time` s: its flames where they show and the glow of its zone and ahead of it, and the sparks over it: the light and
// how much of the map it hides.
fn line_light(at: vec2f, line: Line, len: f32, depth: f32, wind: vec2f, e: f32, time: f32) -> vec4f {
  let shown = ease(FLAME_PX.x * e, FLAME_PX.y * e, MAP_VIEW.y * len);
  let w = max(depth, GLOW_PX * e);
  let band = ease(-0.1 * w, 0.1 * w, line.m) * (1.0 - ease(0.5 * w, w, line.m));
  let halo = HALO_SHARE * exp(-max(-line.m, 0.0) / max(HALO_LENGTHS * len, HALO_PX * e)) * (1.0 - ease(0.0, 0.1 * w, line.m));
  var glow = max(band, halo);
  if (glow > 0.0) { glow *= GLOW_FLICKER.x + GLOW_FLICKER.y * noise(at / max(len, GLOW_FLICKER_PX * e) + vec2f(0.0, time * GLOW_HZ), 18).x; }
  // The band glows by its heat (`glowing`): hottest, yellow-white, in a thin line at the front itself, cooling to deep
  // orange-red and dark red behind it over `FRONT_COOL` of its depth; along the front its heat flares and fails in
  // stretches `FRONT_VARY_LENGTHS` flame lengths long (no less than `FRONT_VARY_PX` pixels) that shift at
  // `FRONT_VARY_HZ`, with gaps where the fuel runs out; up close it is hottest on the embers' beds.
  let along = ease(-0.35, 0.65, noise_l(lat_axes(max(FRONT_VARY_LENGTHS * len, FRONT_VARY_PX * e), vec2f(0.0, FRONT_VARY_HZ * time)), EMBER_NOISE + 5).x);
  let lead = exp(-max(line.m, 0.0) / max(FRONT_COOL * w, e));
  var on_bed = 1.0;
  let shows = shows_at(4.0 * EMBER_M, e) * fire.map.w;
  if (shows > 0.0) {
    let bed = embers_at(at, e, time);
    on_bed = mix(1.0, 0.55 + 0.45 * ease(0.0, 0.3, max(bed.r, max(bed.g, bed.b))), shows);
  }
  let heat = glow * mix(0.4, 1.0, lead) * mix(0.2, 1.15, along) * on_bed;
  var light = vec4f(FRONT_GLOW * FRONT_HEAT_GAIN * glowing(heat) * mix(1.0, FLAME_GLOW, shown), 0.0);
  if (shown > 0.0) {
    light += shown * flame_volume(at, line, len, depth, flame_lean(wind, len), vec4f(0.0), TONGUE_CELL, e, time);
    light = vec4f(light.rgb + shown * sparks(at, line, len, depth, wind, e, time), light.a);
  }
  return light;
}

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  view_ground(v.px);
  let at = pix_origin + pix_local;
  let e = view_mpp();
  let time = fire.air.x;
  let f = fire_at(at);
  // The fronts and the zones behind them are read without the patches finer than the flames, `FRONT_SMOOTH`. (The
  // changes over a pixel are taken here, where every pixel of a quad runs.)
  let burn = burn_line(at, FRONT_SMOOTH * longest_burn(), e, true);
  let b = burn.b;
  let rank = rank_line(at, f, FRONT_SMOOTH * f.length, e);
  let sweep = sweep_at(at, f, time, e);
  var light = vec4f(0.0);
  var on_liquid = 1.0;
  if ((abs(b.inside) < 1e8 && b.live > 0.0) || f.flame > 0.0) { on_liquid = select(1.0, 0.0, standing(ground_at(at, false)) > FILM_M); }
  if (abs(b.inside) < 1e8 && b.live > 0.0) {
    // A burn of god mode: flames over the band behind its front, flaring as it takes.
    let len = b.length * (1.0 + FLARE_GAIN * b.flare);
    light += line_light(at, burn.line, len, max(flame_depth(len), b.band), f.wind, e, time) * on_liquid;
  }
  if (f.flame > 0.0) {
    // The core's fires: flames along the outer front of the burning share, where its patches burn (`FRONT_NOISE`),
    // and along the fronts inside it, which show where they are a few pixels deep.
    let depth = flame_depth(f.length);
    let resolved = ease(INNER_PX.x * e, INNER_PX.y * e, depth);
    let inner = line_light(at, sweep.line, f.length, depth, f.wind, e, time);
    let share = ease(0.0, FLAME_FADE, f.flame) * on_liquid * dry_at(at);
    light += (line_light(at, rank.line, f.length, depth, f.wind, e, time) * front_share(at, f, e) + inner * resolved) * share;
  }
  // (The trees in front of the flames' feet hide them.)
  let lit = (1.0 - trees_hide(trees_at(v.px), tongue_feet.y / max(tongue_feet.x, 1e-9))) * (1.0 - arrived(at).x) * light.rgb;
  let shine = min(FLAME_COVER * max(lit.r, max(lit.g, lit.b)), 1.0);
  return vec4f(lit, shine) * draw.alpha;
}
