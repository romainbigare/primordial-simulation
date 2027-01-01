// uses: draw.wgsl water.wgsl rain.wgsl noise3.wgsl ground_window.wgsl storm_cloud.wgsl lightning.wgsl visibility.wgsl live_depth.wgsl live_view.wgsl trees_read.wgsl soft_cover.wgsl
// The Flood tool's storm over the map (web/src/air-storm.ts, storm.ts), a layer of the live layer while the brush is
// held and while the storm drifts away, as a camera in the air sees it (the map's angled view: a point `z` m up is drawn
// `MAP_VIEW.y` z up the screen). All of it is made here from noise, fixed to the world (places in m), so nothing slides as
// the view moves. Light is worked in linear light; the sun is the map's own (`LIGHT`, low in the north-west).
// - The cell and its shadow are drawn over this, in the soft picture (stormcloud.wgsl).
// - The rain: a column of curtains under the base, marched through its heights (shafts, slanted by the wind and bent by
//   gusts), with short falls in metres ending in splashes on land and rings on water (lib/rain.wgsl).
// - The lightning: a bolt of jagged channel and branches from the base to the ground, and the flash it throws on the rain
//   and the ground.
// Nothing here covers the whole view: the ground always shows through (`COVER_MOST`).

// The ground's fine height (red, green), and the depth of the liquid standing on it (blue), over the window `storm.fine`
// (lib/ground_window.wgsl), where the drops of rain strike water.
@group(0) @binding(7) var fine_tex: texture_2d<f32>;

// How far a drop's path leans over the ground for each m of height (m, east and south), and the way a streak of the fall
// lies on the map: up the screen, a little to the east with the wind.
fn rain_lean() -> vec2f { return storm.wind.xy * (0.5 / 9.0); }
fn fall_dir() -> vec2f { let l = rain_lean(); return normalize(vec2f(l.x, l.y - MAP_VIEW.y)); }

// The grain of a veil of rain at map point `p` (m): noise stretched along the fall and drifting down it, in octaves of
// stripes `w0` m across, half that, and so on, only those wider than a few pixels at `e` m a pixel; -1..1 about.
const GRAIN_LONG = 9.0; const GRAIN_OCTAVES = 6;
fn rain_grain(p: vec2f, e: f32, w0: f32, time: f32, seed: i32) -> f32 {
  let fall = fall_dir();
  let across = dot(p, vec2f(-fall.y, fall.x)); let along = dot(p, fall);
  var s = 0.0; var amp = 1.0; var w = w0;
  for (var i = 0; i < rolled(GRAIN_OCTAVES); i++) {
    let shown = ease(1.2 * e, 2.8 * e, w);
    s += amp * shown * noise(vec2f(across / w, along / (w * GRAIN_LONG) + time * (0.5 + 0.25 * f32(i))), NOISE_K + 170 + i + seed).x;
    amp *= 0.72; w *= 0.5;
  }
  return s * 0.6;
}

// Noise of the rain's weight over the ground at `g` (m from the cell's middle): shafts stretched along the way the rain
// leans, drifting with the wind and swept by the gust; 0..1.
fn curtains(g: vec2f, c: Cell, time: f32) -> f32 {
  let along = dot(g, c.wd); let across = dot(g, vec2f(-c.wd.y, c.wd.x));
  let sweep = vec2f(0.5 * along, across) / (0.12 * c.rr) - vec2f(0.45 * time, 0.0);
  let a = noise(sweep, NOISE_K + 40 + c.seed).x;
  let b = noise(sweep * vec2f(1.7, 3.1) + vec2f(5.3, 1.1), NOISE_K + 60 + c.seed).x;
  return clamp(0.62 + 0.5 * a + 0.28 * b, 0.0, 1.0);
}

// How heavily the rain falls at a ground point `g` (m from the cell's middle), 0..1: the cell's disc with a ragged edge,
// its shafts, and the gust.
fn rain_at(g: vec2f, c: Cell, time: f32) -> f32 {
  let edge = noise(g / (0.2 * c.rr) + vec2f(time * 0.2, 0.0), NOISE_K + 80 + c.seed).x;
  let disc = 1.0 - ease(0.45, 1.0, length(g) / (0.95 * c.rr * (0.5 + 0.5 * c.grow)) + 0.18 * edge);
  return disc * curtains(g, c, time) * mix(0.8, 1.15, storm.state.w) * storm.state.y;
}

// The light of bolt `k` at `p` (m, the ground's frame): a channel from the cloud to the ground, its branches, and its
// glow; x its core, y its glow, z the bolt's flash on the ground and on the rain about where it strikes.
fn bolt(p: vec2f, k: i32, e: f32, c: Cell) -> vec3f {
  let b = storm.strikes[k];
  let f = storm.leaves[k];
  let power = b.z;
  let seed = i32(b.w);
  let strike = b.xy;
  let flash = power * exp(-length(p - strike) / (0.5 * c.rr));
  if (f.w > 0.5) { return vec3f(0.0, 0.0, 0.35 * flash); }
  let top = vec2f(f.x, f.y - MAP_VIEW.y * f.z);
  let l = length(strike - top);
  let w = max(1.3 * e * storm.wind.z, 0.35);
  let lo = min(top, strike) - 0.6 * l; let hi = max(top, strike) + 0.6 * l;
  let out = vec3f(0.0, 0.0, flash);
  if (any(p < lo) || any(p > hi)) { return out; }
  return out + vec3f(bolt_channels(p, top, strike, seed, w), 0.0);
}

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  pix_origin = storm.frame.xy;
  pix_local = storm.corner.xy + v.px * storm.frame.z;
  let e = storm.frame.z;
  let time = storm.frame.w;
  let dpr = storm.wind.z;
  let c = cell_of(e);
  let rel = pix_local - storm.cell.xy;
  var light = vec3f(0.0);
  var cover = vec4f(0.0);
  let near = clamp(storm.corner.w / (NEAR_VIEW_RADII * c.rr), 0.0, 1.0);
  // The bolts: their channels' cores and glow, and their flash on the ground and the rain.
  var flash = 0.0; var channels = 0.0; var glow = 0.0;
  for (var k = 0; k < rolled(i32(storm.corner.z)); k++) {
    let b = bolt(pix_local, k, e, c);
    channels += b.x * storm.strikes[k].z; glow += b.y * storm.strikes[k].z; flash += b.z;
  }

  // (A view inside the rain takes the flash on the ground and the rain less: the ground always shows.)
  flash *= mix(0.3, 1.0, near);

  // The ground: its wet dark under the rain.
  let rain = rain_at(rel, c, time);
  cover = over(vec4f(0.0, 0.0, 0.0, 0.09 * smoothstep(0.0, 0.65, rain)), cover);

  // Rain mist moves downwind and pools along the flooded margin inside the ground window.
  let at = storm.frame.xy + pix_local;
  let here = fine_at(at, storm.fine);
  let wet_here = here.share * ease(0.01, 0.10, fine_ground(here).y);
  let mist_n = 0.5 + 0.5 * noise((rel - storm.wind.xy * time) / (0.12 * c.rr), NOISE_K + 140).x;
  let mist = clamp(rain * 1.3, 0.0, 1.0) * mist_n * (0.14 + 0.11 * wet_here) * mix(0.3, 1.0, near);
  let mist_rgb = vec3f(0.18, 0.2, 0.23) * (1.0 + 4.0 * flash);
  cover = over(vec4f(mist_rgb * mist, mist), cover);

  let zoom = e * dpr;
  let shafts = ease(0.16, 3.8, zoom);
  if (shafts > 0.0) {
    // The rain: marched through the heights under the base, each step's shaft shifted along the wind with its height.
    let lean = rain_lean();
    let zr_top = c.zb + 0.05 * c.r;
    let steps = 8;
    var column = 0.0;
    var lit = 0.0;
    for (var s = 0; s < rolled(steps); s++) {
      let z = zr_top * (f32(s) + 0.5) / f32(steps);
      let P = vec2f(rel.x, rel.y + MAP_VIEW.y * z) - lean * z;
      let d = rain_at(P, c, time);
      column += d;
      // (The sun reaches the near side of a shaft: the rain beside a lit gap shines.)
      lit += d * exp(-1.6 * rain_at(P + LIGHT.xy * 0.15 * c.rr, c, time));
    }
    column = column / f32(steps);
    lit = lit / f32(steps);
    // (Soft curtains streaked along the fall, finer the nearer the view, drifting down it.)
    let stri = clamp(1.0 + 1.3 * rain_grain(pix_local, e, max(5.0 * e, 0.04 * c.rr), time, c.seed), 0.1, 2.3);
    let veil = (1.0 - exp(-1.2 * column * (zr_top / (0.3 * c.r)) * stri)) * 0.50 * shafts;
    let veil_rgb = mix(VEIL_DARK, VEIL_LIT, clamp(lit / max(column, 0.02), 0.0, 1.0) * 0.55) * (1.0 + 3.0 * flash);
    cover = over(vec4f(veil_rgb * veil, veil), cover);
  }

  // The same finite trajectories as natural showers. The local wind, ground
  // depth and tree cover belong to this brush stroke.
  let amount = rain_visibility(zoom) * min(1.0, 1.45 * rain);
  if (amount > 0.0) {
    let drop = rain_drop(amount, storm.wind.xy, e, wet_here, time, i32(storm.cell.w));
    let a = (drop.x + drop.y) * (1.0 - trees_hide(trees_at(v.px), 0.0));
    let tint = vec3f(0.64, 0.75, 0.90) * (drop.x / max(0.001, drop.x + drop.y)) + flash * GLOW_RGB;
    cover = over(vec4f(tint * a, a), cover);
  }

  // The lightning over all: the channels, their glow and the flash on the ground.
  // (The cloud's soft picture lies over it and hides what is inside it.)
  light += BOLT_RGB * 3.2 * channels + GLOW_RGB * 0.9 * glow + vec3f(0.55, 0.62, 0.9) * 0.3 * flash;

  // (The cloud lies over this and takes its share of what may be covered.)
  let most = room_under(v.px, mix(NEAR_MOST, COVER_MOST, near));
  let a = min(cover.a, most);
  let base = srgb(cover.rgb / max(cover.a, 1e-4)) * a;
  let shine_light = min(srgb(light), vec3f(most));
  let shine = min(max(shine_light.r, max(shine_light.g, shine_light.b)), 1.0);
  let alpha = min(a + (1.0 - a) * shine * 0.9, most);
  let rgb = min(base * (1.0 - shine) + shine_light, vec3f(1.0));
  if (alpha <= 0.0 && dot(rgb, rgb) <= 0.0) { return vec4f(0.0); }
  return vec4f(rgb, alpha);
}
