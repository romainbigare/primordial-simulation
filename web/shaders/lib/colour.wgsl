fn colour(p: Spot) -> Shaded { return colour_on(p, ground_for(p, false)); }

// The colour of spot p over its ground g (`ground_for`), lit.
fn colour_on(p: Spot, g: Ground) -> Shaded {
  let lit = lit_at(p);
  if (p.depth > 0.0) { return under_standing(p, g, lit); }
  return over_ground(p, g, lit);
}

// Clear tropical water returns the most light over high shell sand. The bed's filtered basins and
// hollows vary that light by these shares, both neutral at half height where the relief is unseen.
// The shallows fade to open sea at OPEN_M of painted depth.
const SHOAL_RELIEF = vec2f(0.16, 0.05);
fn sand_shoal(p: Spot, seen: f32, shell: f32) -> vec2f {
  let light = 1.0 + dot(SHOAL_RELIEF, 2.0 * vec2f(p.basin, p.hollow) - 1.0);
  return vec2f(shell * (1.0 - ease(STANDING_SEEN_M, OPEN_M, seen)), light);
}

// High sand breaks the swash into short white crests. Vary their cover about the mean by this
// share, so both the painted foam and the moving wave light (running.wgsl) follow the same bars.
const SHOAL_BREAK = 0.75;

// High lakes keep more of their real shallow depth in the painted shore transition.
const ALPINE_RIM_SHARE = 0.6;

// Wide patches of reflected sky over the long swell. Like the ripples,
// they keep their phase in metres. Where a low shore meets open water the
// bottom sends diffuse green-blue light up through a band of broken foam.
const SHELF_GLOW = vec3f(0.094, 0.518, 0.515);
const SHELF_BREAK = vec3f(0.60, 0.79, 0.67);
// Water depths in metres over which the bed, whitewater and shelf exchange light.
const SHORE_BED_M = 0.28;
const SHELF_RISE_M = vec2f(0.14, 0.48);
const SHELF_SPAN_M = vec2f(9.0, 82.0);
const SKY_STREAK_M = vec2f(990.0, 157.0);
const SKY_STREAK_STREAM = 803;
fn shelf_light(rgb: vec3f, p: Spot, calm: f32) -> vec3f {
  let open = calm * (1.0 - p.mud) * (1.0 - mud_share(p.load));
  if (open <= 0.0) { return rgb; }
  let fetch = smoothstep(110.0, 840.0, p.fetch);
  let lift = max(p.sea, fetch);
  let coast = lift * (1.0 - smoothstep(0.33, 0.85, p.shore_slope));
  let span = mix(SHELF_SPAN_M.x, SHELF_SPAN_M.y, p.sea);
  let deep = rim_depth(max(p.shore_slope, 0.012), p.e, span * max(p.shore_slope, 0.012));
  // A shallow film transmits the bed. The turquoise shelf and broken
  // wash develop offshore and diminish again in deep water.
  let column = max(0.0, p.depth - FILM_M);
  let shoal = coast * smoothstep(0.0, min(SHELF_RISE_M.y, deep * 0.4), column)
    * (1.0 - smoothstep(0.0, deep, column));
  let breaker = coast * smoothstep(0.0, min(SHELF_RISE_M.x, deep * 0.13), column)
    * (1.0 - smoothstep(0.0, 0.36 * deep, column));
  let scatter = 0.47 + 0.31 * p.hollow + 0.22 * p.basin;
  var reflected = mix(mix(rgb, SHELF_GLOW, 0.49 * shoal), SHELF_BREAK, 0.38 * breaker * scatter);
  let reach = max(fetch, p.sea) * smoothstep(31.0, 195.0, p.depth);
  if (reach > 0.0) {
    let broad = noise_turned(p.at / 1860.0, SKY_STREAK_STREAM);
    let chop = noise(p.at / SKY_STREAK_M, SKY_STREAK_STREAM + 1).x;
    let glint = smoothstep(0.87, 1.06, chop + 0.36 * broad);
    let grain = shows_at(2.0 * SKY_STREAK_M.y, p.e);
    reflected *= 1.0 + reach * (0.089 * broad + 0.056 * grain * chop);
    reflected += 0.17 * SKY * glint * grain * reach;
  }
  return mix(rgb, reflected, open);
}

// The colour of standing liquid over its bed in the style: clear water deepening to the open water, its foam, its waves
// and the share of the pixel whose surface moves (motion.wgsl), with the code of the surface it is drawn from.
struct StyledWater { water: vec3f, moves: f32, surface: vec2f }
fn styled_water(p: Spot, bed: vec3f, lit: f32, calm: f32, shell: f32) -> StyledWater {
  // The style: clear water over its bed, deepening to the open water (a lake's turquoise to its deep blue green,
  // style.wgsl `LAKE_WATER`), foam at its edge where the waves break (style.wgsl `foam`): a lake's, of smaller
  // waves, breaking shallower, as much less as its waves are lower.
  // Standing liquid is coloured as a channel is (style.wgsl `standing_seen`), its shore the channel's shallows and
  // its open water past the band deeper; the sea by its own depth, a lake as `LAKE_SCALE` times as deep.
  let bed_slope = p.shore_slope;
  let high = alpine_height(p.z + p.depth, earth.view.z) * (1.0 - p.sea);
  let shelf = mix(SHELF_M, LAKE_SHELF_M, high);
  let rel = shore_rim(p.depth, bed_slope, p.e, max(LAKE_RIM_M, shelf * bed_slope));
  let seen = standing_seen(p.depth * mix(1.0, 1.0 / LAKE_SCALE, p.sea) * bed_sway(p.place_n), rel * mix(1.0, ALPINE_RIM_SHARE, high));
  let shoal = sand_shoal(p, seen, shell);
  let waves = max(waves_of(p.sea, p.fetch).x / SEA_WAVE.x, 1e-3);
  let hidden = standing_mss(p.sea, p.fetch) * calm;
  let o = inland_optics(p.t, p.grain.z, p.load);
  // (A flood's sheet has no breakers' foam: its water is the flood's own, `flood_over_water`; where the silt has
  // mixed into clear water, the clear water's own colour takes its load (`standing_painted`) and the flood's
  // water is laid over it by the share that is the flood's.)
  var broken = 0.0;
  if (p.mud < 1.0) { broken = (1.0 - p.mud) * foam(p.depth / waves, bed_slope, p.e, p.at); }
  let crest = 1.0 + shoal.x * SHOAL_BREAK * (2.0 * p.hollow - 1.0);
  let foam_share = saturate(waves * (1.0 - p.mouth) * broken * crest);
  var water = mix(standing_painted(BED_SHOWN * bed, seen, shoal, hidden, p.sea, o, p.load, high), FOAM_RGB, foam_share);
  water = shelf_light(water, p, calm);
  if (p.mud > 0.0) { water = mix(water, flood_over_water(water, bed, p), p.mud); }
  // (A pool of a few centimetres on the land, of no lake's fetch, is turbid with the mud it stands on, as a puddle is.)
  let pool = (1.0 - ease(POOL_DEEP_M.x, POOL_DEEP_M.y, p.depth)) * (1.0 - ease(POOL_FETCH_M.x, POOL_FETCH_M.y, p.fetch)) * (1.0 - p.sea);
  if (pool > 0.0) {
    let deep = lit_by(p.ground * (1.0 - WET_DARK) * MUDDY_WATER, lit);
    water = mix(water, seen_from(bed, p.depth, PUDDLE_RIPPLE * ripples(p.e), PUDDLE_ATTENUATION, deep, MAP_VIEW), pool);
  }
  let moves = calm * (1.0 - pool) * (1.0 - p.mud);
  return StyledWater(water, moves, vec2f(sqrt(hidden / SEA_MSS), foam_share));
}

// The colour of spot p under its liquid: its bed, soaked, seen through it, flat: at no depth it is the soaked ground
// with its film of liquid.
fn under_liquid(p: Spot, g: Ground, lit: f32) -> Shaded {
  // The light its waves focus on its bed in the shallows (water.wgsl `CAUSTICS`).
  let calm = 1.0 - p.ice;
  let surf = waves_read(p.e, vec2f(0.0), wave_patch(p.e));
  let bed = soil(g, 1.0, lit) * mix(1.0, surf.z, CAUSTICS * calm * (1.0 - ease(0.0, CAUSTIC_DEEP_M, p.depth)));
  var water: vec3f;
  // The share of the pixel that is water whose surface moves (motion.wgsl).
  var moves = 0.0;
  var surface = vec2f(0.0);
  if (styled()) {
    let s = styled_water(p, bed, lit, calm, g.shell);
    water = s.water;
    moves = s.moves;
    surface = s.surface;
  } else {
    water = water_over(bed, p.depth, sqrt(0.5 * standing_mss(p.sea, p.fetch) * calm) * surf.xy, p.load);
  }
  // What floats on still water (afloat.wgsl), and the plants that stand in it down to their line
  // (draw.wgsl `stands_in`), over it as on land, as far as its waves leave them (`waves_strip`).
  water = afloat(water, p);
  // Under the crowns of the trees that stand in it as the field draws them the water lies in their shadow, as the
  // ground does (draw.wgsl `CROWN_SHADOW`); near, the trees drawn one by one cast their own (models.wgsl).
  let standing = min(p.cover.a, 1.0) * p.wading * stands_in(p.depth, p.reach) * (1.0 - waves_strip(p, SWASH_DRY));
  water *= 1.0 - CROWN_SHADOW * min(p.canopy, 1.0) * standing;
  if (standing > 0.0) { water = mix(water, lit_by(p.cover.rgb / p.cover.a, lit), standing); }
  // Ice where the cells' share of it lies (ice.wgsl `ice_cover`), as floes at its margin.
  let ice = ice_cover(p.ice, p.depth, p.at, p.e);
  var rgb = ice_on(water, ice, p.depth, p.at, p.e);
  if (styled() && p.depth < SHORE_BED_M && p.mud < 1.0) {
    // Show the saturated bed through the first few centimetres of
    // water or shore ice. Fade the same fraction of the moving light.
    let wet = 1.0 - smoothstep(FILM_M, SHORE_BED_M, p.depth);
    let contact = (1.0 - p.mud) * wet * (1.0 - standing) * (0.72 + 0.16 * p.hollow);
    rgb = mix(rgb, bed, contact);
    moves *= 1.0 - contact;
  }
  if (moves > 0.0) {
    let wind = wind_at(p.at);
    let drift = wind_drift(wind);
    motion_out = motion_of(moves * (1.0 - ice) * (1.0 - standing), drift, surface.x, surface.y, 1.0);
  }
  var kind = select(LAKE, select(SHALLOW, DEEP, p.depth > DEEP_SEA_M), p.sea >= 0.5);
  if (ice > 0.5) { kind = ICE; }
  // A layer's view shades the bed's colours as far as the bed shows (`Shaded.m`, `in_view_of`).
  return Shaded(rgb, 1.0 + (lit - 1.0) * through(p.depth).g, kind);
}

// Shell fragments are small and sparse on the exposed sand. Fade them before
// they become smaller than a pixel; soil, loose stones and the wash stay visible.
const SHELL_GRIT_M = 0.18; const SHELL_GRIT_GAIN = 0.16;
const SHELL_GRIT_THRESHOLD = vec2f(0.32, 0.65); const SHELL_GRIT_WET = 0.5; const SHELL_GRIT_TINT = 0.35;
fn shell_grit(rgb: vec3f, p: Spot, g: Ground, lit: f32) -> vec3f {
  let shown = g.shell * g.bare * shows_at(SHELL_GRIT_M, p.e);
  if (shown <= 0.0) { return rgb; }
  let n = noise_l(lat_turned(SHELL_GRIT_M, vec2f(0.0)), scene_stream(425)).x;
  let bits = ease(SHELL_GRIT_THRESHOLD.x, SHELL_GRIT_THRESHOLD.y, n) * shown * (1.0 - SHELL_GRIT_WET * p.swash.x);
  return mix(rgb, mix(WHITE_SAND, SHELL_SAND, SHELL_GRIT_TINT) * lit, SHELL_GRIT_GAIN * bits);
}

// The colour of spot p over its liquid, the ground: wet by how soaked it is and by the swash (peat soaked through as far
// as it is peat, `peat_of`), a film of liquid on its bare part once it is near soaked (mud, the swash by the water; on
// peat among its plants too), puddles in its hollows (`puddles`), and the foam of the swash's last bore.
fn over_ground(p: Spot, g: Ground, lit: f32) -> Shaded {
  let s = mix(max(soaked(p), p.swash.x), 1.0, g.peat) * (1.0 - g.white);
  let film = ease(FILM_FROM, 1.0, s) * mix(g.bare, 1.0, g.peat);
  var rgb = mix(shell_grit(soil(g, s, lit), p, g, lit), FOAM_RGB * lit, BORE_FOAM * p.swash.y * g.bare);
  let river = p.river;
  if (film <= 0.0 && river <= 0.0) { return Shaded(rgb, lit, g.kind); }
  // A film on soaked ground lies still and mirrors the sky; the swash's sheet runs, rippled `SWASH_CALM` less than
  // standing liquid. A river's water is rippled.
  var ripple = vec2f(0.0);
  if (p.swash.x > 0.0 || river > 0.0) { ripple = sqrt(0.5 * SEA_MSS) * waves_read(p.e, vec2f(0.0), 0.0).xy; }
  if (film > 0.0) {
    rgb += film * surface_light(ripple * p.swash.x * (1.0 - SWASH_CALM));
    let pud = puddles(p, film, g.peat);
    if (pud.wet > 0.0) {
      // About a puddle the mud is soaked through, darker, and its film mirrors the sky as the map's view sees it.
      let mud = soil(g, 1.0, lit) * (1.0 - PUDDLE_WET_DARK);
      rgb = mix(rgb, mud + surface_seen(vec2f(0.0), MAP_VIEW, 0.0), pud.wet);
      if (pud.water > 0.0) {
        let deep = lit_by(p.ground * (1.0 - WET_DARK) * MUDDY_WATER * mix(vec3f(1.0), BOG_WATER, peat_of(p)), lit);
        // (Its last centimetres at the rim are a film over the mud, not water: `PUDDLE_FILM_M`.)
        let open = pud.water * ease(0.0, PUDDLE_FILM_M, pud.depth);
        rgb = mix(rgb, seen_from(mud, pud.depth, pud.tilt + PUDDLE_RIPPLE * ripples(p.e), PUDDLE_ATTENUATION, deep, MAP_VIEW), open);
      }
    }
  }
  var kind = g.kind;
  // A river: its water over its own bed. Running water carries the fine soil away: its bed is washed sand and gravel,
  // soaked.
  if (river > 0.0) { rgb = mix(rgb, water_over(SAND * (1.0 - WET_DARK) * lit, p.river_depth, ripple, p.load), river); }
  if (river > 0.5) { kind = RIVER; }
  return Shaded(rgb, lit, kind);
}

// Puddles: on bare ground soaked past `FILM_FROM` (`film` 0..1 from there to soaked through) where the low plants leave
// it open (a sward's puddles lie under its blades), liquid stands over up to `PUDDLES` of the ground when soaked
// through, gathered where the ground lies low: in the lowest `BASIN_LOW` of its basins (the relief's octaves `BASIN_M`
// long, hollows.wgsl, relief.wgsl `Relief`), the more the lower, and in each basin in the lowest of its hollows (its octaves
// `HOLLOW_M` long) up to the basin's level. So most of the ground holds none, and a basin's lowest part a few large
// puddles of joined hollows among smaller ones. A puddle is `PUDDLE_DEPTH_M` deep for each unit of the hollows' rank
// its point lies under its level; the mud about it is soaked through out to `PUDDLE_HALO` times its level above it in
// the rank, softly; at its waterline its surface curves up the rim (the meniscus and the wet film over it) to a slope
// of `MENISCUS` over the last `PUDDLE_SHORE` of its level. A puddle shows one by one where it takes `PUDDLE_PX.x`
// pixels across, fully from `.y`; its size is about the hollows' length times the root of its level. Where it does not
// show, it and its halo are their mean soaked ground, no water: from afar the puddled ground is a darker wet tone.
// Liquid stands on ground whose pores pass it more slowly than rain falls (infiltration excess, Horton 1933): the
// puddles are as many as said where the ground passes liquid as slowly as `PUDDLE_SLOW` (its `Spot.grain.w`, 6.5:
// 0.3 µm/s, about a mm an hour), none where it passes it as fast as `PUDDLE_FAST` (4.5: 30 µm/s, about 100 mm an hour,
// faster than nearly any rain). On peat (`peat`, `peat_of`) the pools stand among the low plants whatever its pores
// pass, over up to `BOG_POOLS` of it: the liquid stands at its surface, and the hollows between a bog's hummocks hold
// its pools (Belyea and Clymo 2001, from memory: hollows take a third to a half of a bog's surface).
const BOG_POOLS = 0.3;
// A bog's pools are dark with the dissolved organic matter of the peat, which takes most of the light, the blue most:
// their light is `BOG_WATER` of a muddy puddle's (humic waters; Kirk 1994, from memory).
const BOG_WATER = vec3f(0.35, 0.25, 0.15);
const BASIN_LOW = 0.35;
const PUDDLES = 0.06; const PUDDLE_DEPTH_M = 0.3; const PUDDLE_HALO = 1.0; const PUDDLE_SHORE = 0.5; const MENISCUS = 0.3;
const PUDDLE_PX = vec2f(3.0, 8.0); const PUDDLE_FAST = 4.5; const PUDDLE_SLOW = 6.5;
// The mud about a puddle, soaked through, is `PUDDLE_WET_DARK` darker than the soaked ground. A puddle's water is
// turbid with the mud it stands on: its light attenuates by `PUDDLE_ATTENUATION`, 1/m (turbid ponds pass 10 to 30:
// Kirk 1994, from memory), so its bed shows at its edge and fades into the light the muddy water sends back, the
// soaked ground's own colour times `MUDDY_WATER` (the suspended mud absorbs the blue most): darker and browner.
const PUDDLE_WET_DARK = 0.4; const PUDDLE_ATTENUATION = vec3f(30.0, 26.0, 22.0); const MUDDY_WATER = vec3f(0.6, 0.5, 0.38);
// A puddle's water shallower than `PUDDLE_FILM_M` at its rim is a film over the soaked mud, thinning into it: through
// muddy water a few centimetres deep the mud still shows (a light path of 2 × 3 cm at 30/m keeps a sixth), so the
// waterline is no cut edge of opaque water. Its surface takes the ripples of standing liquid (water.wgsl `ripples`) at
// `PUDDLE_RIPPLE` of their slope: the wind raises smaller waves over a fetch of metres (their height grows as the root
// of the fetch: Shore Protection Manual 1984), but none lies flat; with neither, a pool drew as a flat brown blob.
const PUDDLE_FILM_M = 0.03; const PUDDLE_RIPPLE = 0.5;
// Standing liquid over the land is as turbid as a puddle where it is shallower than `POOL_DEEP_M.x`, and none from `.y`, m,
// and where the lake beside it has a fetch shorter than `POOL_FETCH_M.x`, none from `.y`, m.
const POOL_DEEP_M = vec2f(0.1, 0.3); const POOL_FETCH_M = vec2f(20.0, 80.0);
// What of spot p is a puddle's: the share its water covers, its depth, m, and its surface's slope (east, south); the
// share of the soaked mud about it (and under it).
struct Puddle { water: f32, depth: f32, tilt: vec2f, wet: f32 }
fn puddles(p: Spot, film: f32, peat: f32) -> Puddle {
  let stands = mix(ease(PUDDLE_FAST, PUDDLE_SLOW, p.grain.w) * (1.0 - p.low), 1.0, peat);
  let full = mix(PUDDLES, BOG_POOLS, peat) * film * stands * (1.0 - p.sand * (1.0 - shore_grain(p).y));
  // Its basin's level, from the mean where the basins do not show; the mean share it covers is `full`.
  let level = mix(full, full / (0.5 * BASIN_LOW) * ease(BASIN_LOW, 0.0, p.basin), shows_at(BASIN_M.x, p.e));
  let edge = max(0.5 * (abs(p.hollow_d.x) + abs(p.hollow_d.y)), 1e-4);
  // (No puddle where none stands: a pixel's edge never darkens the lowest hollows' points.)
  let any = ease(0.0, edge, level);
  let pool = (1.0 - smoothstep(level - edge, level + edge, p.hollow)) * any;
  let halo = (1.0 - smoothstep(level, (1.0 + PUDDLE_HALO) * level + edge, p.hollow)) * any;
  let shown = shows_at(HOLLOW_M.y, p.e) * ease(PUDDLE_PX.x, PUDDLE_PX.y, HOLLOW_M.y * sqrt(level) / p.e);
  let under = max(level - p.hollow, 0.0);
  let up = normalize(p.hollow_d + vec2f(1e-9, 0.0));
  let tilt = MENISCUS * (1.0 - ease(0.0, PUDDLE_SHORE * level, under)) * up;
  return Puddle(pool * shown, PUDDLE_DEPTH_M * under, tilt, mix(min((1.0 + 0.5 * PUDDLE_HALO) * level, 1.0), halo, shown));
}

// Shaded colour `c` in the view drawn, as the screen's bytes (0..255), where the byte of the layer it draws is `o`
// (0..1): the Earth's colours, or a layer's ramp over a little of them (where the layer is empty, the Earth's colours
// faded; a layer of the soil, `earth.view.w` from 1, is empty over standing liquid).
fn in_view_of(c: Shaded, o: f32) -> vec3f {
  var rgb = 255.0 * srgb(c.rgb);
  if (styled()) {
    rgb = 255.0 * painted(srgb(c.rgb));
  } else {
    // A layer found at each point is a share known everywhere on dry ground: none of it is a value, not an empty point.
    var full = select(clamp(255.0 * o / earth.look.w, 0.0, 1.0), 1.0, earth.view.w >= 2.0);
    if (earth.view.w >= 1.0 && c.kind <= LAKE) { full = 0.0; }
    let grey = dot(rgb, vec3f(0.3, 0.59, 0.11));
    let mo = 0.72 * (0.75 + 0.25 * c.m);
    rgb += ((rgb * 0.5 + grey * 0.5) * 0.6 + 100.0 - rgb) * (1.0 - full) + (ramp_layer(o) * mo - rgb * 0.72) * full;
  }
  return rgb;
}

// The metres of the world a pixel of the target takes where it shows uv of the window.
fn metres_a_pixel(uv: vec2f) -> f32 {
  return max(length(dpdx(uv) * earth.place.zw), length(rows_down() * dpdy(uv) * earth.place.zw));
}
