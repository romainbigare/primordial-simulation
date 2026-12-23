// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl land_tile.wgsl land_fields.wgsl land_cells.wgsl land_soil.wgsl land_state.wgsl season.wgsl between.wgsl rock.wgsl rock_flows.wgsl rock_channel.wgsl fire.wgsl fire_burn.wgsl fire_scar.wgsl smoke.wgsl flame.wgsl fire_front.wgsl live_depth.wgsl live_view.wgsl live_ground.wgsl trees_read.wgsl visibility.wgsl course.wgsl
// The ground that burns or is hot, over the live map (web/src/flames.ts; drawn only over the squares that burn or are
// hot): the embers behind the fronts and the wisps over them, the hot ground's crust and cracks, the thin veil of char,
// and the glow of the burning squares seen from afar. None gives light where a flood's liquid has come
// (lib/course.wgsl `arrived`). Colours are the screen's shares, 0..1, premultiplied.

// Wisps of smoke over the embers: `WISPS` of a veil as far as they glow, in billows `WISP_M` across.
const WISPS = 0.25; const WISP_M = 1.5;
// Hot ground's crust cracks as it cools into plates, in nets at every scale (`HOT_NETS` of them, from plates
// `HOT_NET_M` across, each net's `HOT_NET_STEP` times coarser): its cracks run along the edges between plates (the
// cells of a jittered lattice, a crack where a point's two nearest plate centres lie nearly as near, so they branch at
// the plates' corners), `HOT_CRACK_W` of a plate wide but no wider than `HOT_CRACK_MOST_M` (cooling cracks are
// centimetres to a metre wide: from memory); drawn no thinner than `HOT_CRACK_PX` pixels, and as much dimmer; a net finer
// than its pixels shows as its mean. The coarser a net, the deeper and hotter its cracks (`HOT_DEEP` more heat each
// step). From afar the hot ground glows dull red as a whole (`HOT_AMBIENT` of its heat, `HOT_AMBIENT_GAIN` bright).
// The crust between is dark (`HOT_CRUST` of the map covered by it where the ground is hottest). Cracks pulse; they
// wander and open in stretches (`HOT_WANDER`, `HOT_OPEN_STEP`).
const HOT_NETS = 4; const HOT_NET_M = 0.4; const HOT_NET_STEP = 7.0; const HOT_CRACK_W = 0.06; const HOT_CRACK_MOST_M = 0.25;
// The land a burn's front crossed since the plates shown were drawn lies under a thin veil of char, `VEIL` of it at most, till the
// plates are drawn again: the veil is the burnt share now less the burnt share the plates show (one arrival, fire_burn.wgsl `burn_by`).
const VEIL = 0.6;
const HOT_CRACK_PX = 1.2; const HOT_DEEP = 0.12; const HOT_CRUST = 0.7; const HOT_AMBIENT = 0.7; const HOT_AMBIENT_GAIN = 0.2;
// The far glow is broken: it shows through the crust's gaps (`HOT_PATCH_M`), so a hot floor is dark with glowing places.
// The crust is dark where the floor lies under melt (fire_burn.wgsl `hot_at`); the pulverised rock about the melt keeps
// `HOT_BARE_CRUST` of its darkness and `HOT_BARE_GLOW` of its glow: it lies pale, with the relief of the bowl's walls shaded on it.
const HOT_BARE_CRUST = 0.1; const HOT_BARE_GLOW = 0.3;
const HOT_WANDER = 0.15; const HOT_OPEN_STEP = 3.0;
// How far point `l` (of a lattice of plates a cell across) lies from the edge between its two nearest plates, in cells:
// half the difference of their distances (Worley 1996), each plate's centre jittered in its cell by stream `k`.
fn plate_edge(l: Lat, k: i32) -> f32 {
  var d1 = 9.0;
  var d2 = 9.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let c = l.i + vec2i(i, j);
      let p = vec2f(f32(i), f32(j)) + vec2f(unit(c, k), unit(c, k + 1)) - l.f;
      let d = length(p);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
  }
  return 0.5 * (d2 - d1);
}
fn hot_cracks(at: vec2f, e: f32, time: f32, hot: f32) -> vec3f {
  // (The dull glow is the far stand-in for the cracks: where the plates show, the crust between them is dark.)
  let gap = smoothstep(-EVEN_ONE, EVEN_ONE, ragged(at, e, HOT_PATCH_M, 3, HOT_PATCH_NOISE));
  var light = HOT_AMBIENT_GAIN * mix(HOT_PATCH_FLOOR, 1.0, gap * gap) * glowing(HOT_AMBIENT * hot) * (1.0 - shows_at(HOT_NET_STEP * HOT_NET_M, e));
  var size = HOT_NET_M;
  let pulse = 1.0 + EMBER_PULSE * noise_l(lat_axes(4.0 * EMBER_M, vec2f(0.0, EMBER_HZ * time)), EMBER_NOISE + 6).x;
  for (var k = 0; k < HOT_NETS; k++) {
    let width = min(HOT_CRACK_W * size, HOT_CRACK_MOST_M);
    let drawn = max(width, HOT_CRACK_PX * e);
    let heat = hot * (0.55 + HOT_DEEP * f32(k)) * pulse;
    // (Unseen: its light over the share of the ground its cracks cover, about two widths a plate's side.)
    var net = glowing(heat) * min(2.0 * width / size, 1.0);
    let seen = shows_at(size, e);
    if (seen > 0.0) {
      // (The plates' edges wander, `HOT_WANDER` of a plate, so a crack is jagged; and a net's cracks open in places
      // and close in others, by its noise `HOT_OPEN_STEP` plates across.)
      let wander = HOT_WANDER * vec2f(noise_l(lat_turned(0.3 * size, vec2f(0.5)), EMBER_NOISE + 20 + k).x, noise_l(lat_turned(0.3 * size, vec2f(0.9)), EMBER_NOISE + 24 + k).x);
      var l = lat_turned(size, vec2f(0.37 * f32(k), 0.11 * f32(k)));
      l.f += wander;
      let edge = plate_edge(l, EMBER_NOISE + 10 + 2 * k) * size;
      let open = ease(-0.3, 0.4, noise_l(lat_turned(HOT_OPEN_STEP * size, vec2f(0.2)), EMBER_NOISE + 30 + k).x);
      net = mix(net, glowing(heat * open * (1.0 - smoothstep(0.0, drawn, edge))) * width / drawn, seen);
    }
    light = max(light, net);
    size *= HOT_NET_STEP;
  }
  return light;
}

// A burning square glows over its ground and the squares about it, seen from afar: as bright as `GLOW` times its
// burning share over `GLOW_SHARE` (held to 1) times its flames' length over `GLOW_M` (held to 1), fading in as a pixel
// takes from `GLOW_E.x` to `GLOW_E.y` m, where its fronts are too thin to see. The map draws it stronger by
// `GLOW_EARTH`.
const GLOW = 0.3; const GLOW_SHARE = 0.05; const GLOW_M = 3.0; const GLOW_E = vec2f(10.0, 60.0); const GLOW_EARTH = 1.6;
// Hot ground's light at its hottest (`glowing`).
const HOT_GAIN = 2.0;
@fragment fn fs(v: Varying) -> @location(0) vec4f {
  view_ground(v.px);
  let at = pix_origin + pix_local;
  let e = view_mpp();
  let time = fire.air.x;
  let f = fire_at(at);
  let longest = longest_burn();
  let b = burn_at(at, max(e, FRONT_SMOOTH * longest));
  let r = burn_rank(at, max(e, FRONT_SMOOTH * f.length));
  let sweep = sweep_at(at, f, time, e);
  var light = vec3f(0.0);
  var cover = vec4f(0.0);
  var specks = vec3f(0.0);
  if (fire.map.w > 0.0 && (f.flame > 0.0 || burn_alight(b))) { specks = embers_at(at, e, time) * fire.map.w; }
  let ground_hot = hot_at(at, e);
  var on_liquid = 1.0;
  if (abs(b.inside) < 1e8 || f.flame > 0.0 || ground_hot.x > 0.0) { on_liquid = select(1.0, 0.0, standing(ground_at(at, false)) > FILM_M); }
  if (burn_alight(b)) {
    // A burn of god mode: its embers behind the flaming band, which glow all the month it burnt in, fading as its
    // plants stop burning (fire_burn.wgsl `flame_depth`).
    let len = b.length * (1.0 + FLARE_GAIN * b.flare);
    let depth = max(flame_depth(len), b.band);
    let behind = ease(depth - b.soft, depth + b.soft, b.inside);
    light += EMBERS * burnt_by(b) * behind * mix(EMBER_FLOOR, 1.0, exp(-max(b.inside - depth, 0.0) / depth)) * pow(b.heat, 3.0) * specks * on_liquid;
  }
  if (f.flame > 0.0) {
    // The core's fires: the embers smoulder behind the fronts inside the burning share.
    let depth = flame_depth(f.length);
    let behind = 1.0 - fract(sweep.at);
    let embers = EMBERS * under_share(r, f.rest, at) * ease(depth, depth + e, sweep.line.m) * mix(EMBER_BASE, 1.0, exp(-behind / EMBER_FADE)) * specks;
    light += embers * ease(0.0, FLAME_FADE, f.flame) * on_liquid * dry_at(at);
  }
  // Hot ground (fire_burn.wgsl `hot_at`): a dark cooling crust (`hot_crust`) over it, broken by glowing cracks (`hot_cracks`).
  let hot = ground_hot.x * on_liquid;
  if (hot > 0.0) {
    light += HOT_GAIN * hot_cracks(at, e, time, hot) * mix(HOT_BARE_GLOW, 1.0, ground_hot.y);
    let crust = HOT_CRUST * mix(HOT_BARE_CRUST, 1.0, ground_hot.y) * min(2.0 * hot, 1.0);
    cover += (1.0 - cover.a) * vec4f(CHAR * crust, crust);
  }
  if (abs(b.inside) < 1e8) {
    let veil = on_liquid * VEIL * max(burnt_by(b) - burnt_by(burn_at_ground(at, max(e, FRONT_SMOOTH * longest))), 0.0);
    cover += (1.0 - cover.a) * vec4f(CHAR * veil, veil);
  }
  let unreached = 1.0 - arrived(at).x;
  light *= unreached;
  // Thin wisps of smoke rise from the embers up close: `WISPS` of a veil as far as the embers glow, in billows
  // `WISP_M` across drifting with the wind and rising (smouldering gives a thin white smoke: from memory).
  let ember_glow = min(4.0 * dot(light, LUMA), 1.0);
  if (ember_glow > 0.0) {
    let billow = ease(0.0, 0.8, noise_l(lat_axes(WISP_M, -f.wind * time / WISP_M + vec2f(0.0, 0.4 * time)), EMBER_NOISE + 3).x);
    let wisp = WISPS * ember_glow * billow * shows_at(WISP_M, e);
    cover += (1.0 - cover.a) * vec4f(SMOKE_RGB * wisp, wisp);
  }
  // The glow of the burning squares, seen from afar.
  light += GLOW * GLOW_EARTH * ease(0.0, GLOW_SHARE, f.flame) * min(f.length / GLOW_M, 1.0) * ease(GLOW_E.x, GLOW_E.y, e) * unreached * GLOW_RGB;
  // (The trees hide the fire on the ground under a crown.)
  let lit = (1.0 - trees_hide(trees_at(v.px), 0.0)) * light;
  let shine = min(FLAME_COVER * max(lit.r, max(lit.g, lit.b)), 1.0);
  return vec4f(lit + (1.0 - shine) * cover.rgb, shine + (1.0 - shine) * cover.a) * draw.alpha;
}
