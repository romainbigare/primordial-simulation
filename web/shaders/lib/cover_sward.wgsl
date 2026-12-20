// The stands' draw at `at` over patches of `m` m, even over 0..1.
fn stand_draw(at: vec2f, m: f32) -> f32 { return smoothstep(-EVEN_ONE, EVEN_ONE, noise_turned(at / m, 70)); }

// The stands' draw `u` mixed with a plant's own draw `r` (both even over 0..1), made even again (`even_mix`). A plant
// is of the first kind where this falls under the kind's share.
fn stand_pick(u: f32, r: f32) -> f32 { return even_mix(u, r, STAND_MIX); }
// A draw `u` mixed with a draw `r` (both even over 0..1, `b` of r, at most half), made even again: the distribution
// function of (1 - b) u + b r.
fn even_mix(u: f32, r: f32, b: f32) -> f32 {
  let a = 1.0 - b;
  let v = a * u + b * r;
  if (v < b) { return v * v / (2.0 * a * b); }
  if (v < a) { return (v - 0.5 * b) / a; }
  return 1.0 - (1.0 - v) * (1.0 - v) / (2.0 * a * b);
}

// The share of the plants at stands' draw u that are of the first kind, whose share is s: the chance over a plant's
// own draw that `stand_pick` falls under s.
fn stand_share(u: f32, s: f32) -> f32 {
  let a = 1.0 - STAND_MIX; let b = STAND_MIX;
  var g = a * s + 0.5 * b;
  if (s < 0.5 * b / a) { g = sqrt(2.0 * a * b * s); } else if (s > 1.0 - 0.5 * b / a) { g = 1.0 - sqrt(2.0 * a * b * (1.0 - s)); }
  return clamp((g - a * u) / b, 0.0, 1.0);
}

// The kinds at `at`, seen at `e` m a pixel, of layer l whose field is `f` (premultiplied), its kinds in stands of
// about `m` m: its mean colour, its first kind's (layer `first`) and the rest's (layer `rest`), the first's share of
// it, and how far its stands show (where a stand takes a pixel or more; the layer is its mean where they do not). The
// first kind's share and the rest's colour are read between the texels as plainly blended, both alike, so the rest's
// colour is its kinds' own; a rest under `REST_LEAST` of the layer is too small to tell its colour from the field's
// rounding, and the layer is its mean there (in full from twice that share).
const REST_LEAST = 0.01;
struct Stands { mean: vec3f, first: vec3f, rest: vec3f, share: f32, shows: f32 }
fn stands_of(at: vec2f, e: f32, f: vec4f, l: i32, first: i32, rest: i32, m: f32) -> Stands {
  let mean = f.rgb / f.a;
  var out = Stands(mean, mean, mean, 1.0, 0.0);
  if (least_e() >= 2.0 * STAND_CALM_E) { return out; }
  let shows = shows_at(m, e) * (1.0 - ease(STAND_CALM_E, 2.0 * STAND_CALM_E, e));
  if (shows <= 0.0) { return out; }
  let whole = field_at(at, l);
  let one = field_at(at, first);
  let others = field_at(at, rest);
  out.shows = shows * ease(REST_LEAST, 2.0 * REST_LEAST, others.a / max(whole.a, 1e-6));
  out.first = one.rgb / max(one.a, 1e-6);
  out.rest = others.rgb / max(others.a, 1e-6);
  out.share = clamp(one.a / whole.a, 0.0, 1.0);
  return out;
}
// The colour of the kinds `k` (`stands_of`) where the first kind's share of the plants is `first`.
fn stands_colour(k: Stands, first: f32) -> vec3f { return mix(k.mean, mix(k.rest, k.first, first), k.shows); }
// The colour at `at` of the kinds of layer l as `stands_of` gives them: its first kind's where its stands are, the
// rest's elsewhere (`stand_share`).
fn in_stands(at: vec2f, e: f32, f: vec4f, l: i32, first: i32, rest: i32, m: f32) -> vec3f {
  let k = stands_of(at, e, f, l, first, rest, m);
  if (k.shows <= 0.0) { return k.mean; }
  return stands_colour(k, stand_share(stand_draw(at, m), k.share));
}

// The flowers over the sward at `at`, seen at `e` m a pixel, of the herbs whose share `bloom` is in flower: their
// colour and the share of the ground they cover (the sward's own share times it): clusters (`FLOWER_M`) of flower heads
// (`DOT_R`).
fn flowers_at(e: f32, bloom: f32, petal: vec3f) -> vec4f {
  // The clusters: where the noise, made even, falls in the share in flower; softened over a pixel.
  let n = smoothstep(-EVEN_ONE, EVEN_ONE, noise_l(lat_turned(FLOWER_M, vec2f(0.0)), 71).x);
  let edge = max(e / FLOWER_M, 0.05);
  let cluster = mix(bloom, ease(1.0 - bloom - edge, 1.0 - bloom + edge, n), shows_at(FLOWER_M, e));
  let mean = DOT_PRESENT * PI * DOT_R * DOT_R / (DOT_GAP * DOT_GAP);
  let dots = shows_at(2.0 * DOT_R, e);
  var cover = mean;
  var c = petal;
  if (dots > 0.0 && cluster > 0.0) {
    // Their heads in the tile of petals (detail_grass.wgsl `flower_heads`).
    let h = flower_heads(e);
    cover = mix(mean, h.x, dots);
    c = petal * h.y;
  }
  // A broad colony gives neighbouring clusters a shared density. The noise has zero mean, so its mean remains the
  // herb's bloom; it is filtered away with the colony's size as the view recedes.
  let colony = 1.0 + FLOWER_COLONY_SWING * shows_at(FLOWER_COLONY_M, e) * noise_l(lat_turned(FLOWER_COLONY_M, vec2f(0.21)), 72).x;
  return vec4f(c, clamp(cover * cluster * colony, 0.0, 1.0));
}

// Flower colours vary between and within colonies. The existing kind's petal colour contributes to every head.
fn alpine_petal(draw: f32, petal: vec3f) -> vec3f {
  let blue = smoothstep(0.20, 0.28, draw);
  let gold = smoothstep(0.45, 0.53, draw);
  let white = smoothstep(0.72, 0.80, draw);
  let art = mix(mix(mix(ALPINE_VIOLET, ALPINE_BLUE, blue), ALPINE_GOLD, gold), ALPINE_WHITE, white);
  return mix(art, petal, 0.15);
}

// The alpine sward's clustered flower heads. Four neighbouring cells of a turned lattice let each head move across a
// cell's edge without a clipped petal. Five lobes, cups and their centres are filtered over a pixel; where the heads
// no longer resolve, their mean colours the same colony.
fn alpine_flowers(e: f32, bloom: f32, sward: f32, petal: vec3f, thaw: f32, stream: i32) -> vec4f {
  let colony_lat = lat_turned(ALPINE_COLONY_M, vec2f(0.37));
  let colony_shows = shows_at(ALPINE_COLONY_M, e);
  let colony = mix(0.65, 0.3 + 0.7 * smoothstep(-0.3, 0.25, noise_l(colony_lat, stream).x), colony_shows);
  let presence = clamp(ALPINE_BLOOM_GAIN * bloom, 0.0, ALPINE_HEAD_CHANCE) * sward * colony * thaw;
  if (presence <= 0.0) { return vec4f(0.0); }
  let colour_noise = noise_l(lat_turned(2.0 * ALPINE_COLONY_M, vec2f(0.13)), stream + 1).x;
  let colour_draw = smoothstep(-EVEN_ONE, EVEN_ONE, colour_noise);
  let colour_shows = shows_at(2.0 * ALPINE_COLONY_M, e);
  let palette_mean = 0.24 * ALPINE_VIOLET + 0.24 * ALPINE_BLUE + 0.28 * ALPINE_GOLD + 0.24 * ALPINE_WHITE;
  let mean_petal = mix(mix(palette_mean, petal, 0.15), alpine_petal(colour_draw, petal), colour_shows);
  let mean_colour = mix(ALPINE_LEAF, mean_petal, ALPINE_HEAD_COLOUR);
  let heads = shows_at(ALPINE_HEAD_CELL_M, e);
  if (heads <= 0.0) { return vec4f(mean_colour, ALPINE_HEAD_MEAN * presence); }
  let cell = lat_turned(ALPINE_HEAD_CELL_M, vec2f(0.0));
  let base = floor(cell.f - vec2f(0.5));
  var flowers = vec4f(0.0);
  for (var j = 0; j < 2; j++) {
    for (var i = 0; i < 2; i++) {
      let offset = base + vec2f(f32(i), f32(j));
      let bits = lowbias(cell.i + vec2i(offset), stream + 2);
      let own = vec3f(f32(bits & 1023u), f32((bits >> 10u) & 1023u), f32((bits >> 20u) & 1023u)) / 1023.0;
      let present = smoothstep(max(0.0, own.z - ALPINE_CHANCE_EDGE), own.z + ALPINE_CHANCE_EDGE, presence);
      if (present <= 0.0) { continue; }
      let d = (cell.f - offset - vec2f(0.5) - 0.64 * (own.xy - vec2f(0.5))) * ALPINE_HEAD_CELL_M;
      let r = mix(ALPINE_HEAD_R.x, ALPINE_HEAD_R.y, fract(own.y * 13.7));
      let angle = atan2(d.y, d.x + 1e-7) + 6.2831853 * own.x;
      let choice = mix(colour_draw, fract(own.z * 17.3), 0.65);
      let gold = smoothstep(0.45, 0.53, choice) * (1.0 - smoothstep(0.72, 0.80, choice));
      let white = smoothstep(0.72, 0.80, choice);
      let lobes = mix(mix(0.36, 0.18, gold), 0.46, white);
      let edge = r * (1.0 - lobes + lobes * cos(5.0 * angle)) - length(d);
      let antialias = max(0.5 * e, 0.001);
      let flower = smoothstep(-antialias, antialias, edge);
      let centre = 1.0 - smoothstep(0.23 * r - antialias, 0.23 * r + antialias, length(d));
      let light = 0.85 + 0.15 * clamp((d.x + d.y) / max(r, 1e-6), -1.0, 1.0);
      let colour = mix(alpine_petal(choice, petal) * light, mix(ALPINE_GOLD, vec3f(0.10, 0.045, 0.015), gold), centre);
      let leaf_edge = 1.6 * r * (0.62 + 0.38 * cos(3.0 * angle)) - length(d);
      let leaf = smoothstep(-antialias, antialias, leaf_edge);
      let one = vec4f(colour * flower + ALPINE_LEAF * leaf * (1.0 - flower), flower + leaf * (1.0 - flower));
      flowers += one * present * (1.0 - flowers.a);
    }
  }
  let mean = ALPINE_HEAD_MEAN * presence;
  let cover = mix(mean, flowers.a, heads);
  let premul = mix(mean_colour * mean, flowers.rgb, heads);
  return vec4f(premul / max(cover, 1e-6), cover);
}

// What the sward is while it is drawn: its colour `c`, the share it covers `s` and the share `seen` it is drawn with, its
// colour before the grass's detail and the share of its ground that is reeds.
struct Sward { c: vec3f, s: f32, seen: f32, plain: vec3f, reeds: f32 }
// The alpine living flowers, leaves and turf in the current cover, premultiplied. The cover's woody layers attenuate
// it with the rest of the sward; cured grass does not recolour these living parts (burn.wgsl `scarred`).
var<private> alpine_living: vec4f = vec4f(0.0);

// The sward's colour and share in its stands, tussocks, tufts and swathes, with reeds on its soaked ground, its grass's
// detail and, very near, its blades (`sward`).
const ALPINE_DRIFT_M = 110.0; const ALPINE_DRIFT_FILL = 0.55; const ALPINE_DRIFT_BLUR = 0.06;
// The gaps between crowns break a broad patch into low growth at several scales.
const ALPINE_GAP_SHARE = 0.32;
const ALPINE_REED_M = vec2f(0.2, 0.8);
fn sward_body(at: vec2f, e: f32, b: Beneath, f: vec4f, canopy: f32, hold: f32, lc: Clumps, closed: f32, drift: vec3f, height: f32, group: LandscapeAnchor) -> Sward {
  // Near, its images give its detail (detail_grass.wgsl `grass_detail`): the drawn tufts' and swathes' tone fades out as they
  // show, and its kinds' stands keep `SWARD_STANDS_NEAR` of their difference from the mean, so the layers do not pile
  // into smudges.
  let near_images = shows_at(SWATH_DETAIL_M, e);
  let mean = f.rgb / f.a;
  var c = in_stands(at, e, f, SWARD_LAYER, SWARD_FIRST, SWARD_REST, SWARD_STAND_M);
  let even = lushed(min(f.a * hold, 1.0), b.lush);
  c = mix(c, mean + SWARD_STANDS_NEAR * (c - mean), near_images) * lush_hue(b.lush) * drift * clump_light(lc, even * (1.0 - closed));
  let near = even * (1.0 - closed);
  var s = clumped(lc, even, near);
  var edge = reed_place(b);
  let high = select(0.0, ease(ALPINE_FLOWER_HEIGHT.x, ALPINE_FLOWER_HEIGHT.y, b.altitude), b.styled && b.depth <= 0.0);
  if (high > 0.0) {
    // A short flowering mat on saturated ground cannot make a head-high stand
    // of reeds. Keep the actual fringe at the water's edge.
    let wet = wet_edge(b);
    edge = mix(edge, max(wet.x, wet.y * ease(ALPINE_REED_M.x, ALPINE_REED_M.y, height)), high);
    let visible = shows_at(ALPINE_DRIFT_M, e);
    if (visible > 0.0) {
      // Concentrate the same projected cover into sweeping drifts within the
      // rooted fraction. The clump integral keeps their area as they dissolve.
      let wave = noise_l(lat_turned(ALPINE_DRIFT_M, vec2f(0.1)), b.stream + 4);
      var bands = lc;
      let broad = smoothstep(-EVEN_ONE, EVEN_ONE, wave.x);
      bands.rank = even_mix(broad, lc.rank, ALPINE_GAP_SHARE);
      let footprint = CLUMP_PX * e * length(wave.yz) / ALPINE_DRIFT_M;
      bands.edge = max(ALPINE_DRIFT_BLUR, mix(footprint, lc.edge, ALPINE_GAP_SHARE));
      bands.fill = ALPINE_DRIFT_FILL;
      bands.soft = ALPINE_DRIFT_BLUR;
      bands.shows = visible;
      s = mix(s, clumped(bands, even, near), high * visible);
    }
  }
  let reeds = reeds_of(edge, s);
  let tufts = shows_at(SWARD_M, e);
  var tone = 1.0;
  // Its tussocks: lit domes about `TUSSOCK_M` across with bare specks between as far as it is thin (crowns.wgsl
  // `specks`), lit by `TUSSOCK_LIT` of a crown's light, from where one takes a pixel or two; farther, as larger specks
  // (`SPECK_LEAST_PX`); none near (`TUSSOCK_NEAR_PX`).
  let tussock_w = max(TUSSOCK_M, SPECK_LEAST_PX * e);
  let tussocks_far = 1.0 - ease(TUSSOCK_NEAR_PX.x * e, TUSSOCK_NEAR_PX.y * e, tussock_w);
  if (tussock_w < SPECK_MOST_M && tussocks_far > 0.0) {
    let tussocks = specks(at, tussock_w, s, e, TUSSOCK_STREAM);
    s = mix(s, tussocks.on, tussocks_far);
    tone *= mix(1.0, tussocks.tone, tussocks_far * mix(TUSSOCK_LIT, TUSSOCK_FAR_LIT, ease(TUSSOCK_M, 2.0 * TUSSOCK_M, tussock_w)));
  }
  if (tufts > 0.0) {
    let n = tufts * noise_l(lat_turned(SWARD_M, vec2f(0.0)), 54).x;
    s = clamp(s * (1.0 + SWARD * n), 0.0, 1.0);
    tone += TUFT_TONE * n * (1.0 - near_images);
  }
  let swaths = shows_at(SWATH_DETAIL_M, e);
  if (swaths > 0.0) { tone += SWATH * swaths * (1.0 - near_images) * noise_l(lat_turned(SWATH_M, vec2f(0.0)), 73).x; }
  if (reeds > 0.0) {
    s = mix(s, max(s, REED_FILL), reeds);
    c = mix(c, c * REED_TINT, reeds);
  }
  // Its grass, straw where its colour is straw's.
  let straw = smoothstep(STRAW_HUE.x, STRAW_HUE.y, c.r / max(c.g, 1e-4));
  var opening = composition_forest(group, canopy, closed);
  if (opening > 0.0) {
    opening *= ease(COMPOSE_FOREST_DEAD.x, COMPOSE_FOREST_DEAD.y, dead_here().x);
  }
  let plain = c * max(tone, 0.0) * (1.0 - SWARD_SHADE * min(canopy, 1.0)) * (1.0 + COMPOSE_FOREST_LIGHT * opening);
  c = plain * grass_detail(e, straw, reeds, s);
  // Very near, its blades drawn one by one (detail_grass.wgsl `blades`) over its tiles in their shade (`BLADE_GROUND`), coming
  // in smoothly as a pixel passes from `BLADE_SEEN_E.y` to `.x` m.
  let near_blades = 1.0 - ease(BLADE_SEEN_E.x, BLADE_SEEN_E.y, e);
  if (near_blades > 0.0) {
    let b = blades(e);
    c = mix(c, mix(c * BLADE_GROUND, plain * b.x, b.y), near_blades);
  }
  return Sward(c, s, s, plain, reeds);
}

// High, dry shoulders and gentler ground break the sward into streaks along the local wind. The pattern is fixed in world space,
// and fades to the unmodified cover where a streak no longer resolves.
const ALPINE_STREAK_M = vec2f(32.0, 7.0);
const ALPINE_STREAK_SWING = 0.45;
const ALPINE_STREAK_SLOPE = vec2f(0.15, 0.55);
const ALPINE_STREAK_SHOULDER = vec2f(0.5, 0.8);
const ALPINE_STREAK_FOLD = vec2f(0.45, 0.7);
const ALPINE_STREAK_SOIL = vec2f(0.08, 0.6);
fn alpine_streak(at: vec2f, e: f32, b: Beneath, group: LandscapeAnchor) -> f32 {
  let visible = shows_at(ALPINE_STREAK_M.y, e);
  if (!b.styled || visible <= 0.0) { return 1.0; }
  let slope = length(b.slope);
  let place = ease(ALPINE_FLOWER_HEIGHT.x, ALPINE_FLOWER_HEIGHT.y, b.altitude)
    * (1.0 - ease(ALPINE_STREAK_SLOPE.x, ALPINE_STREAK_SLOPE.y, slope))
    * ease(ALPINE_STREAK_SHOULDER.x, ALPINE_STREAK_SHOULDER.y, b.terrain.x)
    * ease(ALPINE_STREAK_FOLD.x, ALPINE_STREAK_FOLD.y, b.terrain.y)
    * (1.0 - ease(ALPINE_STREAK_SOIL.x, ALPINE_STREAK_SOIL.y, b.loose_mean))
    * (1.0 - b.soaked) * select(1.0, 0.0, b.depth > 0.0);
  if (place <= 0.0) { return 1.0; }
  let wind_speed = length(b.wind);
  if (wind_speed < 0.1) { return 1.0; }
  let way = b.wind / wind_speed;
  let across = vec2f(-way.y, way.x);
  let point = vec2f(dot(at, way), dot(at, across)) / ALPINE_STREAK_M;
  let streak = noise_turned(point, b.stream);
  let gap = composition_wind(group, at, b.wind, b.stream + 7);
  return max(0.0, 1.0 + place * visible * (ALPINE_STREAK_SWING * streak + COMPOSE_WIND_COVER * gap));
}

// The share of the sward that is drawn: its tufts standing on bare ground where they show as things, or its drifts with
// the bare ground between them (`sward`).
fn sward_seen(at: vec2f, e: f32, b: Beneath, k: Sward, group: LandscapeAnchor) -> Sward {
  var c = k.c;
  var s = k.s;
  if (s > 0.0) { s = clamp(s * alpine_streak(at, e, b, group), 0.0, 1.0); }
  let plain = k.plain;
  // Where its tufts show as things, a thin sward is its tufts standing on bare ground (detail_grass.wgsl `sward_tufts`), not a
  // veil: fully where it covers up to `TUFTS_THICK.x` of the ground, its tile of grass from `.y` on. In liquid it is
  // always its tufts, the liquid between them: herbs standing in water are no lawn over it.
  var seen = s;
  let thin = select(1.0 - smoothstep(TUFTS_THICK.x, TUFTS_THICK.y, s), 1.0, b.depth > 0.0);
  if (thin > 0.0) {
    let t = sward_tufts(plain, c, e, s, grass_tufts(), b.depth);
    c = mix(c, t.rgb, thin);
    seen = mix(s, t.a, thin);
  }
  // Where its tufts do not show as things, a sward that leaves some ground open is no veil over it either: its share
  // takes the points whose patches, from `SWARD_PATCH_M` across down to the pixel, lie under its level (ragged.wgsl
  // `share_level`, eased over the pixel), so it is drifts and tussocks of its grass with the bare ground between them,
  // thinning out at a clump's edge into ever smaller bits with no outline; where the patches no longer show, its share
  // as it is.
  let veiled = (1.0 - tufts_seen(grass_tufts(), e)) * shows_at(SWARD_PATCH_M, e);
  if (veiled > 0.0 && seen > 0.0 && seen < 1.0) {
    let n = meet_noise(at, e, SWARD_PATCH_M, SWARD_PATCH_STREAM);
    seen = mix(seen, smoothstep(-n.y, n.y, share_level(seen) - n.x), veiled);
  }
  return Sward(c, s, seen, plain, k.reeds);
}

// The sward's tall herbs of the wet edge, stood in clumps over it as tall tufts (`sward`).
fn sward_wet_edge(e: f32, b: Beneath, k: Sward) -> vec3f {
  var c = k.c;
  let plain = k.plain;
  let reeds = k.reeds;
  // Near, its tall herbs of the wet edge stand in clumps over it as tall tufts: reeds and cattails in the edge's band
  // (`reed_tufts`), rushes on the soaked ground the band does not reach (`rush_tufts`); far, they are its tint alone.
  if (reeds > 0.0) {
    let clumps = REED_STANDS * reeds * ease(1.0 - 2.0 * REED_CLUMPS - REED_CLUMP_EDGE, 1.0 - 2.0 * REED_CLUMPS + REED_CLUMP_EDGE, noise_l(lat_turned(REED_CLUMP_M, vec2f(0.3)), 86).x);
    let w = wet_edge(b);
    let rushes = clamp(1.0 - w.x / max(w.y, 1e-6), 0.0, 1.0);
    if (rushes < 1.0) {
      let r = sward_tufts(mix(plain, REED_STRAW, REED_STEM), c, e, clumps * (1.0 - rushes), reed_tufts(b.depth), b.depth);
      c = mix(c, r.rgb, r.a);
    }
    if (rushes > 0.0) {
      let r = sward_tufts(plain, c, e, clumps * rushes, rush_tufts(), b.depth);
      c = mix(c, r.rgb, r.a);
    }
  }
  return c;
}

// The bare side of a snow edge favours flowers in damp soil. The distance is in snow-line units, not metres;
// the snow's own ragged contours form the band, while the flower colonies leave breaks in it.
const THAW_SNOW_FULL = 0.05;
const THAW_EDGE_WIDTH = 0.75;
const THAW_REACH = vec2f(1.5, 4.0);
const THAW_FADE = 8.0;
const THAW_DAMP = vec2f(0.15, 0.65);
const THAW_OUTSIDE = 0.4;
fn thaw_flowers(b: Beneath, e: f32) -> f32 {
  if (!b.styled || b.snow_margin.y <= 0.0) { return 1.0; }
  let distance = b.snow_margin.x;
  let snow_edge = SNOW_PATCHY * max(meet_spread(e, SNOW_PATCH_M), SNOW_THIN);
  let bare = ease(snow_edge, snow_edge + THAW_EDGE_WIDTH, distance);
  let near = 1.0 - ease(THAW_REACH.x, THAW_REACH.y, distance);
  let damp = ease(THAW_DAMP.x, THAW_DAMP.y, b.soaked);
  let nearby = 1.0 - ease(THAW_REACH.y, THAW_FADE, distance);
  let weight = ease(0.0, THAW_SNOW_FULL, b.snow_margin.y) * nearby;
  return mix(1.0, bare * mix(THAW_OUTSIDE, 1.0, near * damp), weight);
}

// Damp hollows favour flowering; steep exposed ground leaves more bare rock.
const ALPINE_DAMP = vec2f(0.08, 0.65);
const ALPINE_DRY_KEEP = 0.45;
const ALPINE_EXPOSED_SLOPE = vec2f(0.2, 0.8);
const ALPINE_EXPOSED_LOSS = 0.65;

// The sward's ferns and flowers over it, premultiplied (`sward`). Alpine heads and their leaves stand above the sward,
// with their chance weighted by its cover, including where individual grass tufts stand apart.
fn sward_ferns_flowers(at: vec2f, e: f32, b: Beneath, f: vec4f, canopy: f32, k: Sward, group: LandscapeAnchor) -> vec4f {
  var c = k.c;
  let plain = k.plain;
  let reeds = k.reeds;
  let s = k.s;
  // Near, on wet shaded ground its herbs stand as ferns over it (`ferns_of`).
  let ferns = ferns_of(b, canopy, reeds);
  if (ferns > 0.0) {
    let fern = sward_tufts(plain, c, e, FERN_STANDS * ferns * s, fern_tufts(), b.depth);
    c = mix(c, fern.rgb, fern.a);
  }
  let flowers = shows_at(FLOWER_COLONY_M, e);
  let alpine_shows = shows_at(2.0 * ALPINE_COLONY_M, e);
  if (max(flowers, alpine_shows) > 0.0 && b.depth <= 0.0) {
    let fl = field_at(at, FLOWER_LAYER);
    let bloom = clamp(fl.a / f.a, 0.0, 1.0) * max(1.0 - reeds - ferns, 0.0) * (1.0 - min(canopy, 1.0));
    if (bloom > 0.0) {
      let petal = fl.rgb / fl.a;
      let alpine = ease(ALPINE_FLOWER_HEIGHT.x, ALPINE_FLOWER_HEIGHT.y, b.altitude);
      if (alpine < 1.0) {
        let dots = flowers_at(e, bloom, petal);
        c = mix(c, dots.rgb, dots.a * flowers * (1.0 - alpine));
      }
      var out = vec4f(c * k.seen, k.seen);
      if (alpine > 0.0) {
        // The living sward's broad green patches follow its own cover and bloom, with open ground between them.
        let damp = mix(ALPINE_DRY_KEEP, 1.0, ease(ALPINE_DAMP.x, ALPINE_DAMP.y, b.soaked));
        let exposure = 1.0 - ALPINE_EXPOSED_LOSS * ease(ALPINE_EXPOSED_SLOPE.x, ALPINE_EXPOSED_SLOPE.y, length(b.slope));
        let snow_near = ease(0.0, THAW_SNOW_FULL, b.snow_margin.y)
          * (1.0 - ease(THAW_REACH.y, THAW_FADE, b.snow_margin.x));
        let colony = mix(1.0, composition_thaw(group, at, b.stream + 8), snow_near);
        let thaw = thaw_flowers(b, e) * damp * exposure * colony;
        let turf_noise = shows_at(ALPINE_TURF_M, e) * noise_l(lat_turned(ALPINE_TURF_M, vec2f(0.19)), b.stream + 3).x;
        let turf = alpine_shows * alpine * ALPINE_TURF_COVER * s * clamp(ALPINE_BLOOM_GAIN * bloom, 0.0, 1.0) * thaw * (0.65 + 0.35 * turf_noise);
        out = vec4f(ALPINE_TURF * turf + out.rgb * (1.0 - turf), turf + out.a * (1.0 - turf));
        alpine_living = vec4f(ALPINE_TURF * turf, turf);
        let high = alpine_flowers(e, bloom, s, petal, thaw, b.stream);
        let a = high.a * alpine_shows * alpine;
        out = vec4f(high.rgb * a + out.rgb * (1.0 - a), a + out.a * (1.0 - a));
        alpine_living = vec4f(high.rgb * a + alpine_living.rgb * (1.0 - a), a + alpine_living.a * (1.0 - a));
      }
      return out;
    }
  }
  return vec4f(c * k.seen, k.seen);
}

// The herbs' sward at `at`, seen at `e` m a pixel, over `b`, its field there `f` (`field_smooth`), premultiplied: their
// colour in stands of their kinds, the share they cover (as lush as the ground is, lush.wgsl `lushed`, as far as they
// hold there, `hold`, in clumps `lc` in the gaps of the trees' crowns, which close `closed` of the ground on their mean,
// clumps.wgsl `clumped`) in their drifts (`drift`, lush.wgsl `herb_drift`) with its tufts, swathes and blades where
// each shows, in the shade of `canopy` of the trees' crowns, reeds on soaked ground and at the water's edge, ferns on
// wet shaded ground, and flowers over it.
fn sward(at: vec2f, e: f32, b: Beneath, f: vec4f, canopy: f32, hold: f32, lc: Clumps, closed: f32, drift: vec3f, height: f32) -> vec4f {
  if (f.a <= 0.0 || hold <= 0.0) { return vec4f(0.0); }
  var group = LandscapeAnchor(vec2f(0.0), 1.0, LANDSCAPE_NEUTRAL, 0.0, vec2i(0));
  if (b.styled && b.depth <= 0.0 && e < LANDSCAPE_CELL_M) { group = landscape_anchor(at, e); }
  var k = sward_body(at, e, b, f, canopy, hold, lc, closed, drift, height, group);
  k = sward_seen(at, e, b, k, group);
  k.c = sward_wet_edge(e, b, k);
  return sward_ferns_flowers(at, e, b, f, canopy, k, group);
}
