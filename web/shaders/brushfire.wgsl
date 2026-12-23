// uses: draw.wgsl water.wgsl flame.wgsl live_depth.wgsl live_view.wgsl trees_read.wgsl course.wgsl
// The fire in the Fire tool's brush (web/src/air-fire.ts), a layer of the live layer while the brush holds heat: a bed of burning ground that lights from the brush's middle out
// as the heat fills its ring (charred ground, glowing cracks, embers, a warm light that flickers with the flames), the
// flames of lib/flame.wgsl on it (the same as the map's fire), sparks and rolling smoke over them, and, as the ground
// lights, a fireball that rolls up into smoke. Where a flood's liquid has come it gives no light and its smoke is steam
// (lib/course.wgsl). Colours are the screen's shares, 0..1, premultiplied.

struct Brush {
  // The origin of the draw, m from the map's corner (a whole multiple of 1024), and the metres a pixel takes.
  frame: vec4f,
  // The world's point under the first pixel, m from the origin; the embers' share (web/src/frame-budget.ts).
  corner: vec4f,
  // The brush's middle, m from the origin, its radius, m, and how far the heat it holds has lit the ground, 0..1.
  spot: vec4f,
  // The time, s (wrapped); ms since the ground lit (less than 0: it has not); the breeze, m/s east and south.
  state: vec4f,
}
@group(0) @binding(2) var<uniform> brush: Brush;

// Flames are `FLAME_OF_RADIUS` of the brush's radius long when it is lit, `FLAME_LEAST` of that as it begins; its feet stand `BED_CELL` flame lengths apart; a bed is
// as deep as `BED_DEPTH` radii (the whole of it burns the same). The column of smoke over them is `SMOKE_OF_RADIUS` of
// the radius per flame length of the map's (lib/flame.wgsl `SMOKE_Z`), and shows as the ground lights (from `SMOKE_FROM` of the heat, by `SMOKE_SHARE`).
const FLAME_OF_RADIUS = 0.6; const FLAME_LEAST = 0.45; const BED_CELL = 0.33; const BED_DEPTH = 4.0; const SMOKE_OF_RADIUS = 0.2;
const SMOKE_FROM = 0.35; const SMOKE_SHARE = 0.75; const SPARKS_FROM = 0.1;
// The ground under the fire: charred over `CHAR_SHARE` of its lit part at most, its edge ragged by noise `CHAR_RAGGED` of
// the radius; cracks in cells `CRACK_CELL` of the radius across, `CRACK_WIDTH` of a cell wide, broken by noise
// `CRACK_BREAK` of the radius across; embers in specks `EMBER_M` m across that pass `EMBER_SPARSE` and
// flicker at `EMBER_HZ`; the cracks glow `CRACK_GLOW` bright, and flames hide the bed by `BED_HIDDEN` of their cover; the ground's light reaches `LIGHT_REACH` radii out, as bright as `LIGHT_GLOW` at most, and
// flickers by `LIGHT_FLICKER` about its mean `LIGHT_MEAN` as `LIGHT_HZ` times a second in patches `LIGHT_PATCH` of the radius.
const CHAR_SHARE = 0.55; const CHAR_RAGGED = 0.25; const CRACK_CELL = 0.1; const CRACK_WIDTH = 0.08; const CRACK_BREAK = 0.5; const CRACK_FINE = 4.0; const CRACK_GLOW = 0.6; const BED_HIDDEN = 0.9;
const EMBER_M = 0.4; const EMBER_SPARSE = 0.72; const EMBER_HZ = 1.5;
const LIGHT_REACH = 2.2; const LIGHT_GLOW = 0.3; const LIGHT_FLICKER = 0.35; const LIGHT_MEAN = 0.75; const LIGHT_HZ = 1.2; const LIGHT_PATCH = 0.8;
const GROUND_NOISE = 83; const LIGHT_RGB = vec3f(1.0, 0.40, 0.10);
// The burst as the ground lights: a fireball that rolls up and swells to `BALL_SIZE` radii in `BALL_SWELL` of its
// `BURST_MS` ms, burns out by `BALL_OUT`, and turns to smoke (from `BALL_SMOKE`); the flames stand `BURST_TALL` times as
// tall at its start, falling back over `BURST_FALL_MS`; and a soft warm flash.
const BURST_MS = 1600.0; const BALL_SIZE = 1.3; const BALL_SWELL = 0.55; const BALL_OUT = vec2f(0.35, 0.75); const BALL_SMOKE = vec2f(0.25, 0.55);
const BURST_TALL = 1.0; const BURST_FALL_MS = 350.0; const FLASH = 0.3;
// The light of the fire hides what is under it by `COVER` of its brightest channel.
const COVER = 0.8;

// The cracks of the ground at `p` (m from the brush's middle), seen at `e` m a pixel: 0..1, a dried crust's cracks: the
// distance to the edge of the nearest cell of a lattice of jittered points (Voronoi), in two sizes (the fine ones `CRACK_FINE`
// times smaller and dimmer), each crack broken along its length and glowing by its cell's own draw.
fn cracks(p: vec2f, radius: f32, e: f32) -> f32 {
  var total = 0.0;
  for (var k = 0; k < 2; k++) {
    let scale = pow(CRACK_FINE, f32(k));
    let size = max(CRACK_CELL * radius / scale, 3.0 * e);
    let l = lat_axes(size, vec2f(0.0));
    var f1 = 9.0;
    var f2 = 9.0;
    var own = 0.0;
    for (var j = -1; j <= 1; j++) {
      for (var i = -1; i <= 1; i++) {
        let w = lowbias(l.i + vec2i(i, j), GROUND_NOISE + 10 * k);
        let d = length(vec2f(f32(i), f32(j)) + vec2f(byte_of(w, 0u), byte_of(w, 1u)) - l.f);
        if (d < f1) { f2 = f1; f1 = d; own = byte_of(w, 2u); } else if (d < f2) { f2 = d; }
      }
    }
    let broken = ease(0.0, 0.6, noise_l(lat_axes(CRACK_BREAK * radius / scale, vec2f(0.0)), GROUND_NOISE + 1 + 10 * k).x);
    total += (1.0 - ease(0.0, CRACK_WIDTH, f2 - f1)) * broken * (0.3 + 0.7 * own) * shows_at(CRACK_WIDTH * size, e) / scale;
  }
  return min(total, 1.0);
}

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  pix_origin = brush.frame.xy;
  pix_local = brush.corner.xy + v.px * brush.frame.z;
  let e = brush.frame.z;
  let radius = brush.spot.z;
  let progress = brush.spot.w;
  let time = brush.state.x;
  let burst = brush.state.y;
  let wind = brush.state.zw;
  let p = pix_local - brush.spot.xy;
  let dist = length(p);
  let d = dist / radius;
  let flare = select(1.0, 1.0 + BURST_TALL * exp(-burst / BURST_FALL_MS), burst >= 0.0);
  let len = radius * FLAME_OF_RADIUS * mix(FLAME_LEAST, 1.0, ease(0.0, 1.0, progress)) * flare;
  // The heat the ground holds here (the core adds it falling from the middle, `BED_GAIN` of `progress`).
  let heat_here = clamp(BED_GAIN * progress * pow(max(1.0 - d * d, 0.0), 2.0) * 2.0, 0.0, 1.0);
  let flicker = 0.5 + 0.5 * noise_l(lat_axes(max(0.5 * radius, 4.0 * e), vec2f(0.0, time * EMBER_HZ)), GROUND_NOISE + 2).x;
  // The bed: charred ground with a ragged edge, glowing cracks and embers.
  let ragged = noise_l(lat_axes(CHAR_RAGGED * radius, vec2f(0.0)), GROUND_NOISE + 3).x;
  let charred = CHAR_SHARE * heat_here * (1.0 - ease(0.85, 1.05, d + 0.12 * ragged));
  var bed = vec3f(0.0);
  if (d < 1.2 && progress > 0.0) {
    let crack = cracks(p, radius, e);
    bed += flame_rgb(0.22 + 0.4 * heat_here * flicker) * crack * heat_here * CRACK_GLOW * (0.5 + 0.8 * flicker);
    let speck = ease(EMBER_SPARSE, 1.0, noise_l(lat_axes(max(EMBER_M, 2.5 * e), vec2f(0.0, time * EMBER_HZ * 0.6)), GROUND_NOISE + 4).x);
    bed += flame_rgb(0.3 + 0.35 * flicker) * speck * heat_here * (1.0 - 0.6 * crack) * brush.corner.z;
  }
  // The warm light the fire casts: soft, as far as it reaches, flickering with the flames; it adds light and hides nothing.
  let gust = noise_l(lat_axes(LIGHT_PATCH * radius, vec2f(0.0, time * LIGHT_HZ)), GROUND_NOISE + 5).x;
  let warm = LIGHT_GLOW * ease(0.0, 0.6, progress) * exp(-max(d - 0.4, 0.0) * LIGHT_REACH) * (LIGHT_MEAN + LIGHT_FLICKER * gust);
  let glow = LIGHT_RGB * warm;
  // The flames on the bed, their sparks and the smoke that rolls up over them.
  let line = Line(radius - dist, -p / max(dist, 1e-3));
  let lean = flame_lean(wind, len);
  var plume = vec4f(0.0);
  var light = vec3f(0.0);
  var hidden = 0.0;
  if (progress > 0.0) {
    let g = flame_volume(pix_local, line, len, BED_DEPTH * radius, lean, vec4f(-p, radius, progress), BED_CELL, e, time);
    light += g.rgb;
    hidden = g.a;
    light += ease(SPARKS_FROM, SPARKS_FROM + 0.4, progress) * sparks(pix_local, line, len, BED_DEPTH * radius, wind, e, time);
    plume = SMOKE_SHARE * ease(SMOKE_FROM, 1.0, progress) * smoke_volume(pix_local, line, SMOKE_OF_RADIUS * radius, BED_DEPTH * radius, wind, time);
  }
  // (The bed shows through the flames the less, the thicker they are.)
  light += bed * (1.0 - BED_HIDDEN * hidden) * (1.0 - trees_hide(trees_at(v.px), 0.0));
  // The burst: a fireball that rolls up and burns out, then smoke; a soft warm flash.
  var ball_smoke = vec4f(0.0);
  if (burst >= 0.0 && burst < BURST_MS) {
    let u = burst / BURST_MS;
    let rb = radius * (0.35 + BALL_SIZE * ease(0.0, BALL_SWELL, u));
    let q = (p - vec2f(0.0, -radius * (0.1 + 0.8 * u))) / rb;
    let rolled = vec2f(0.0, 3.0 * u);
    let r = length(q);
    let n1 = noise_l(lat(mat2x2f(1.0 / (0.9 * rb), 0.0, 0.0, 1.0 / (0.9 * rb)), rolled), GROUND_NOISE + 6).x;
    let n2 = noise_l(lat(mat2x2f(2.1 / (0.9 * rb), 0.0, 0.0, 2.1 / (0.9 * rb)), 2.1 * rolled * 1.6), GROUND_NOISE + 7).x;
    let body = 1.0 - r + 0.55 * n1 + 0.3 * n2;
    let dens = ease(0.05, 0.55, body);
    let ball_heat = clamp(1.15 * (1.0 - r) * (1.0 - 0.75 * u) + 0.25 * n2, 0.0, 1.2);
    light += 1.4 * flame_rgb(ball_heat) * dens * (1.0 - ease(BALL_OUT.x, BALL_OUT.y, u)) * ease(0.0, 0.05, u);
    let smoke_a = 0.75 * ease(0.4, 0.9, body) * ease(BALL_SMOKE.x, BALL_SMOKE.y, u) * (1.0 - ease(0.8, 1.0, u));
    ball_smoke = vec4f(mix(vec3f(0.07, 0.065, 0.06), 0.6 * LIGHT_RGB, 0.6 * (1.0 - ease(0.2, 0.7, u)) * ease(0.0, 0.8, 1.0 - r)) * smoke_a, smoke_a);
    light += FLASH * LIGHT_RGB * exp(-3.0 * u) * exp(-1.2 * d * d);
  }
  let reached = arrived(pix_origin + pix_local);
  light *= 1.0 - reached.x;
  let smoke = quenched(ball_smoke + (1.0 - ball_smoke.a) * plume, reached);
  // (The trees stand over the charred ground; the flames over burning trees stay.)
  let ground = vec4f(0.0, 0.0, 0.0, charred * (1.0 - trees_hide(trees_at(v.px), 0.0)));
  let under = smoke + (1.0 - smoke.a) * ground;
  let shine = min(COVER * max(light.r, max(light.g, light.b)), 1.0);
  return vec4f((1.0 - reached.x) * glow + light + (1.0 - shine) * under.rgb, shine + (1.0 - shine) * under.a);
}
