// The change the photograph of mossy rock gives bare bed, at e m a pixel, and the share of it that shows there.
fn rock_detail(e: f32) -> vec3f { return detail(ROCK_TEX, e); }
fn rock_shows(e: f32) -> f32 { return shows_at(detail_m(ROCK_TEX), e); }

// The change the grass gives the sward of cover s at e m a pixel: its tiles laid in hexagons (`grass_hexes`),
// green, dry as far as the sward is straw (`straw`, 0..1), with tall reeds as far as they stand (`reeds`, 0..1); its fine
// change `GRASS_FAR` of itself from `GRASS_FAR_E` m a pixel on, where it would read as noise; about 1 so its mean
// stays the world's colour (its drifts are the sward's, lush.wgsl `herb_drift`).
const GRASS_PATCH_M = 6.0; const GRASS_THIN = 0.5;
const GRASS_FAR = 0.5; const GRASS_FAR_E = vec2f(0.01, 0.04);
fn grass_detail(e: f32, straw: f32, reeds: f32, s: f32) -> vec3f {
  // Which kinds the hexagons hold: short turf, a meadow, tussocks, as a noise over `GRASS_PATCH_M` m falls, a thinner
  // sward leaning to tussocks (`GRASS_THIN`).
  let n = smoothstep(-EVEN_ONE, EVEN_ONE, noise_l(lat_turned(GRASS_PATCH_M, vec2f(0.4)), 102).x
    + 0.35 * noise_l(lat_turned(0.31 * GRASS_PATCH_M, vec2f(0.9)), 103).x) + GRASS_THIN * (0.6 - s);
  var out = vec3f(1.0);
  if (straw < 1.0) { out = grass_hexes(e, n, false, reeds); }
  if (straw > 0.0) { out = mix(out, grass_hexes(e, n, true, reeds), straw); }
  return 1.0 + mix(1.0, GRASS_FAR, ease(GRASS_FAR_E.x, GRASS_FAR_E.y, e)) * (out - 1.0);
}

// The grass's tiles laid in hexagons (`hexes`) `HEX_M` m across, each
// corner a hexagon holding one of the three tiles (by its own draw against `n`, 0..1 from turf to tussocks: kinds mix
// at their edges hexagon by hexagon), or reeds in `reeds` of them, shifted and mirrored by its own draw; the three
// corners of a pixel's triangle meet by their heights (ragged.wgsl `claim`) over `HEX_EDGE` of its weights either way
// (so a pixel shows one tile's blades, not the mean of three), each tile's detail finer than `GRASS_DETAIL_M` alone.
// Dry tiles where `dry`. The change it gives a colour, about 1.
const HEX_M = 1.6; const HEX_EDGE = 0.08; const HEX_MIX = 0.25; const GRASS_DETAIL_M = 0.25;
fn grass_hexes(e: f32, n: f32, dry: bool, reeds: f32) -> vec3f {
  var h = hexes(HEX_M, HEX_EDGE);
  // Each corner near enough the nearest to claim the pixel (the others none): its tile's change.
  let least = hex_least(h);
  var c = array<vec3f, 3>(vec3f(1.0), vec3f(1.0), vec3f(1.0));
  for (var k = 0; k < 3; k++) {
    if (h.w[k] >= least) { c[k] = hex_tile(h.at[k], e, n, dry, reeds); }
  }
  let out = hex_mix(h, c[0], c[1], c[2]);
  return mix(vec3f(dot(out, LUMA)), out, CARPET_HUE);
}

// The tiles of a hexagon of grass, green and dried (`hex_tile`).
const HEX_GREEN = array<i32, 3>(TURF_CARPET, GRASS_CARPET, TUSSOCK_CARPET);
const HEX_DRIED = array<i32, 3>(DRY_TURF_CARPET, STRAW_CARPET, DRY_TUSSOCK_CARPET);
// The change the tile of the hexagon at `corner` gives (`grass_hexes`), at e m a pixel.
fn hex_tile(corner: vec2i, e: f32, n: f32, dry: bool, reeds: f32) -> vec3f {
  let x = lowbias(corner, 107);
  // Its kind: the noise, with `HEX_MIX` of the hexagon's own draw.
  let pick = clamp(mix(n, f32(x & 1023u) / 1024.0, HEX_MIX), 0.0, 0.999);
  // Reeds in as many hexagons as they stand (by a draw of the hexagon's own).
  let reed = f32(lowbias(corner, 109) & 1023u) / 1024.0 < reeds;
  let c = select(select(HEX_GREEN[i32(pick * 3.0)], HEX_DRIED[i32(pick * 3.0)], dry), REED_CARPET, reed);
  let t = CARPETS_FROM + c;
  let side = carpet_m(c);
  let shift = vec2f(f32((x >> 10u) & 1023u), f32((x >> 20u) & 1023u)) / 1024.0;
  var uv = lat_axes(side, shift).f;
  var gx = vec2f(e / side, 0.0);
  if ((x >> 30u) == 1u) { uv.x = 1.0 - uv.x; gx = -gx; }
  // Its fine detail alone: the tile over itself blurred to `GRASS_DETAIL_M` (a mip as coarse), so its blades show and
  // no clump of lighter grass larger than that repeats as a spot.
  let fine = photo(t, uv, gx, vec2f(0.0, e / side));
  let g_blur = max(e, GRASS_DETAIL_M) / side;
  let blur = photo(t, uv, sign(gx) * g_blur, vec2f(0.0, g_blur));
  return fine / max(blur, vec3f(1e-3));
}

// Blades of grass drawn one by one, near (cover_sward.wgsl `sward`): over the pixel, from the cells of a lattice `BLADE_CELL_M` m wide,
// two blades a cell at random feet, each `BLADE_LONG` m long by its own draw standing up `STAND` of that,
// leaning and bending its own way, `BLADE_W` m wide at its foot narrowing to its tip, dark at its foot and light at its
// tip (`BLADE_TONE`); the nearer over the farther. Its tone over the sward's colour and its cover (they show near:
// cover_herbs.wgsl `BLADE_SEEN_E`).
const BLADE_CELL_M = 0.035; const BLADE_LONG = vec2f(0.06, 0.2); const BLADE_W = 0.006; const BLADE_TONE = vec2f(0.45, 1.35);
fn blades(e: f32) -> vec2f {
  let l = lat_axes(BLADE_CELL_M, vec2f(0.0));
  var tone = 0.0;
  var cover = 0.0;
  var nearest = -99.0;
  for (var j = rolled(3); j >= 0; j--) {
    for (var i = -1; i <= 1; i++) {
      let cell = l.i + vec2i(i, j);
      for (var b = 0u; b < 2u; b++) {
        let x = lowbias(cell, 108 + i32(b));
        let foot = vec2f(f32(i), f32(j)) + vec2f(f32(x & 1023u), f32((x >> 10u) & 1023u)) / 1024.0;
        let long = mix(BLADE_LONG.x, BLADE_LONG.y, f32((x >> 20u) & 255u) / 255.0) * 0.5 / BLADE_CELL_M;
        let q = l.f - foot;
        let up = -q.y / long;
        if (up < 0.0 || up > 1.0) { continue; }
        let lean = (f32((x >> 28u) & 15u) / 7.5 - 1.0) * 0.6;
        let mid = long * (lean * up + 0.5 * lean * up * up);
        let half = 0.5 * BLADE_W / BLADE_CELL_M * (1.0 - 0.85 * up);
        let off = abs(q.x - mid);
        let a = 1.0 - smoothstep(half, half + e / BLADE_CELL_M, off);
        if (a <= 0.0 || foot.y < nearest) { continue; }
        nearest = foot.y;
        let own = 0.85 + 0.3 * f32((x >> 4u) & 63u) / 63.0;
        tone = mix(tone, mix(BLADE_TONE.x, BLADE_TONE.y, up) * own * (1.0 - 0.25 * sign(q.x - mid) * lean), a);
        cover = max(cover, a);
      }
    }
  }
  return vec2f(tone, cover);
}


// Plants of colour c, covering s of the ground, seen at e m a pixel, as the tufts `t` (cover_herbs.wgsl `Tufts`:
// rendered models, tex.wgsl) standing on their foot, one in each cell of its lattice that holds one (as many as make
// the cover, its share of a tuft's box being blades), of its set or by its own draw of its second (`Tufts.other`),
// `TUFT_WIDE` cells wide by its own draw, the nearer over the farther, each over its shadow (`Tufts.shadow`: as deep,
// its middle that many of its widths down the sun and as wide); a blade keeps its lightness about the tufts' mean and
// takes the plants' colour, keeping `TUFT_HUE` of its own.
// They show as things (draw.wgsl `as_thing`): smaller, the plants are their veil (colour `veil` over their share).
// Each stands its stem's foot on its foot (tex.wgsl `foot_rise`); standing in liquid `depth` m deep (0: on land), each
// of its texels under the surface by its own height (tex.wgsl `model_height_m`) is seen through it (style.wgsl
// `seen_in_liquid`). Their colour (linear) and cover.
const TUFT_WIDE = vec2f(1.0, 1.8);
const TUFT_HUE = 0.3;
// A tuft fades in over this much of the cover above its cell's draw, and fades out as its sprite's texels are stretched over
// the first of these many pixels to the second (a texel wider than the second is no sharper than the blades drawn one by one,
// `blades`, which show in its place) (`sward_tufts`).
const TUFT_FADE = 0.2; const TUFT_STRETCH = vec2f(1.5, 3.0);
fn sward_tufts(c: vec3f, veil: vec3f, e: f32, s: f32, t: Tufts, depth: f32) -> vec4f {
  let wide = 0.5 * (TUFT_WIDE.x + TUFT_WIDE.y);
  let seen = tufts_seen(t, e);
  if (!models_ready() || seen <= 0.0) { return vec4f(veil, s); }
  let l = lat_axes(t.cell_m, vec2f(0.0));
  let held = s / (t.covers * t.aspect * wide * wide);
  let sun = normalize(LIGHT.xy);
  var dst = vec4f(0.0);
  // From the nearest (south) to the farthest, each under those already drawn: a tuft no wider than two cells reaches
  // the pixel from the cells beside its own, from up to `t.south` cells south (its height), and its shadow from the cell
  // north.
  for (var j = t.south; j >= rolled(-1); j--) {
    for (var i = -1; i <= 1; i++) {
      let cell = l.i + vec2i(i, j);
      let x = lowbias(cell, t.k);
      // (A tuft fades in over `TUFT_FADE` of cover above its cell's draw, so where the cover falls, as at a clump's edge, it
      // is not cut along the line its draw falls under: it thins away.)
      let drawn = smoothstep(0.0, TUFT_FADE, held - f32(x & 1023u) / 1024.0);
      if (drawn <= 0.0) { continue; }
      let foot = vec2f(f32(i), f32(j)) + vec2f(f32((x >> 10u) & 255u), f32((x >> 18u) & 255u)) / 256.0;
      let other = f32((lowbias(cell, t.k + 1) >> 8u) & 1023u) / 1024.0 < t.others;
      let k = select(t.first + i32((x >> 26u) % u32(t.n)), t.other.x + i32((x >> 26u) % u32(t.other.y)), other);
      let w = mix(TUFT_WIDE.x, TUFT_WIDE.y, f32(lowbias(cell, t.k + 1) & 255u) / 255.0);
      let present = drawn * (1.0 - ease(TUFT_STRETCH.x, TUFT_STRETCH.y, model_magnified(k, e / (w * t.cell_m))));
      if (present <= 0.0) { continue; }
      let h = w * model_h(k) / model_w(k);
      let v = l.f - foot;
      let uv = clamp(vec2f(v.x / w + 0.5, 1.0 + v.y / h - foot_rise(k)), vec2f(-1.0), vec2f(2.0));
      let inside = all(uv >= vec2f(0.0)) && all(uv <= vec2f(1.0));
      // (Its sprite is read only where the pixel lies on it: `model_texel` takes its level of detail by hand.)
      var tex = vec4f(0.0);
      if (inside) { tex = model_texel(k, uv, e / (w * t.cell_m)); }
      let lit = dot(tex.rgb, LUMA) / TUFT_MEAN;
      var rgb = mix(c * lit, tex.rgb * dot(c, LUMA) / TUFT_MEAN, TUFT_HUE);
      if (depth > 0.0 && tex.a > 0.0) { rgb = seen_in_liquid(rgb, depth, model_height_m(k, uv, e / (w * t.cell_m), -v.y * t.cell_m, h * t.cell_m), e / MAP_VIEW.y); }
      dst += vec4f(rgb * tex.a, tex.a) * present * (1.0 - dst.a);
      // Its shadow away from the sun, on the ground at its foot or on the surface of the liquid it stands in (where its
      // stem meets it, the cosine of the depth north of its foot: water.wgsl `MAP_VIEW`), as much as it stands out of it.
      let rise = min(MAP_VIEW.y * depth / t.cell_m, h);
      let sv = (v + vec2f(0.0, rise) + sun * t.shadow.y * w) / (t.shadow.z * vec2f(0.4 * w, 0.2 * w));
      dst += vec4f(0.0, 0.0, 0.0, t.shadow.x * (1.0 - rise / h) * (1.0 - smoothstep(0.5, 1.0, length(sv))) * present) * (1.0 - dst.a);
    }
  }
  return mix(vec4f(veil, s), vec4f(dst.rgb / max(dst.a, 1e-4), dst.a), seen);
}

// How far the tufts `t` show as things at e m a pixel (`sward_tufts`, draw.wgsl `as_thing`).
fn tufts_seen(t: Tufts, e: f32) -> f32 { return as_thing(0.5 * (TUFT_WIDE.x + TUFT_WIDE.y) * t.cell_m, e); }

// The flowers' heads up close (cover_sward.wgsl `flowers_at`): the share of the pixel their petals cover and
// their lightness, from the tile of petals, a petal's texel `PETAL_LIT` light (linear) where it is lit as a whole.
const PETAL_LIT = 0.25;
fn flower_heads(e: f32) -> vec2f {
  let s = carpet_m(FLOWER_CARPET);
  let g = vec2f(e / s, 0.0);
  let v = dot(photo(CARPETS_FROM + FLOWER_CARPET, lat_axes(s, vec2f(0.0)).f, g, g.yx), LUMA) / PETAL_LIT;
  return vec2f(min(v, 1.0), clamp(v, 0.5, 1.6));
}

// Snow's own texture over its colour (1 on the mean): wind drifts `DRIFT_M` m long and a quarter of that across, lying
// along the wind (`WIND_TURN`), lit by their slope (the sun's side warm white, the lee side in the sky's blue,
// `SNOW_LEE`), sastrugi `SASTRUGI_M` m long carved along them, the crust's grain (`SNOW_CRUST`), and a glint here and there where a
// crystal turns to the sun (`GLINT`, one in `GLINT_RARE` of the cells `GLINT_M` across); near, its tile of cover:
// wind ripples, stones and dry stalks.
const DRIFT_M = 18.0; const SASTRUGI_M = 2.5; const WIND_TURN = 0.35; const SNOW_RELIEF = 0.28; const SASTRUGI = 0.12;
const SNOW_LEE = vec3f(0.86, 0.91, 1.02); const SNOW_SUN = vec3f(1.03, 1.02, 0.98); const SNOW_CRUST = 0.05; const SNOW_CRUST_M = 0.06;
const GLINT = 0.5; const GLINT_RARE = 0.012; const GLINT_M = 0.04;
