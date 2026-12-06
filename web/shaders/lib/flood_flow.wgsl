// The look of a flood's moving water (shaders/moving_flood.wgsl), from what the core's course tells of a place: how deep the
// liquid stands, how fast it runs and which way, and how long ago it came. Its surface shows the FLOW. Detail (streaks,
// boils, foam lines, lace, debris) is noise carried with the velocity by two phases (a flow map: Perlin and Neyret 2001;
// Bowles 2012): each phase samples the noise at the place less the way the current has carried it since the phase began,
// the two blended by weights that sum to one and fade each in and out as its carry is longest, so the pattern moves
// with the water, never stretches, and, laid on the ground's own coordinates, never swims when the view pans or zooms.
// White water stands where the flow is fast over shallow ground (the Froude number, speed over the speed of a long wave,
// Chow 1959: it breaks from about one); slack, deep water is glassy and mirrors the sky; a front is edged with foam and
// debris, which thin behind it; shallow water lets the ground and its grass show through, deep water is opaque
// (Beer-Lambert through the silt). Colours in linear light, premultiplied.

// The Froude numbers between which water goes from smooth to white, and the speeds (m/s) between which a current is
// slack and runs in streaks.
const FROUDE_WHITE = vec2f(0.45, 1.2); const SLACK_SPEED = vec2f(0.15, 2.5);
// How long a phase of the flow map lasts, s of the course: the pattern is carried this far before it is let go.
const FLOW_PERIOD_S = 6.0;
// The sizes across the current of the streaks, m, each `FLOW_LONG` times as long along it, the least that is drawn being
// no smaller than `FLOW_PX` pixels; and how much of the light and shade they carry (slack, in a torrent).
const FLOW_SIZES = vec4f(0.35, 1.8, 9.0, 45.0); const FLOW_LONG = 6.0; const FLOW_PX = 1.4; const FLOW_TONE = vec2f(0.1, 0.3);
// The silt's cover of the ground, per m of depth, over shallow water.
const FLOOD_COVER_K = 3.2;
// How long after it came (s of the course) the front's foam and debris last, and the foam's and the debris' colours.
const FRONT_S = 5.0; const FRONT_FOAM_RGB = vec3f(0.62, 0.54, 0.43); const FLOOD_DEBRIS_RGB = vec3f(0.035, 0.026, 0.017);
// The waterline: the depth, m, over which the foam of the shore fades out, and the ground a flood wets is darkened out to
// `FLOOD_WET_M` over the surface (land.wgsl), at most by `WET_COVER`.
const SHORE_FOAM_M = 0.14; const WET_COVER = 0.45;

// The part of the flow map's phase `k` at course time `t`: s into it, and its weight.
fn phase_of(k: i32, t: f32) -> vec2f {
  let f = fract(t / FLOW_PERIOD_S + 0.5 * f32(k));
  return vec2f(f * FLOW_PERIOD_S, 1.0 - abs(2.0 * f - 1.0));
}

// Noise of stream k over cells `size.x` m along `dir` and `size.y` across it, its pattern carried `shift` m: -1..1, and its
// slope over its cells.
fn carried(dir: vec2f, size: vec2f, shift: vec2f, k: i32) -> vec3f {
  let across = vec2f(-dir.y, dir.x);
  let m = mat2x2f(vec2f(dir.x / size.x, across.x / size.y), vec2f(dir.y / size.x, across.y / size.y));
  return noise_l(lat(m, vec2f(0.37, 0.71) - vec2f(dot(shift, dir) / size.x, dot(shift, across) / size.y)), k);
}

// The same carried by the current `flow` (m/s) for the two phases of the flow map at course time `t`, blended as noise of
// one spread (the weights' squares sum to the variance).
fn flow_noise(flow: vec2f, dir: vec2f, size: vec2f, t: f32, k: i32) -> vec3f {
  let a = phase_of(0, t);
  let b = phase_of(1, t);
  let n = a.y * carried(dir, size, flow * a.x, k) + b.y * carried(dir, size, flow * b.x, k + 17);
  return n / sqrt(a.y * a.y + b.y * b.y);
}

// What the water at a place looks like: its colour (premultiplied) and cover.
struct Water { rgb: vec3f, cover: f32 }

// The moving water `depth` m deep over the ground, seen at `e` m a pixel at `at` (m from the map's corner), its current
// `flow` (east and south, m/s) at course time `time`, which came `age` s ago.
fn moving_water(at: vec2f, e: f32, depth: f32, flow: vec2f, age: f32, time: f32) -> Water {
  let speed = length(flow);
  let dir = select(vec2f(1.0, 0.0), flow / max(speed, 1e-4), speed > 1e-3);
  let fast = ease(SLACK_SPEED.x, SLACK_SPEED.y, speed);
  let froude = speed / sqrt(GRAVITY * max(depth, 0.05));
  let white = ease(FROUDE_WHITE.x, FROUDE_WHITE.y, froude);
  let deep = ease(FLOOD_DEEP_M.x, FLOOD_DEEP_M.y, depth);
  let bore = exp(-age / FRONT_S);
  // The streaks, boils and light of the current at each size that shows: thin and long where it runs, round where it is slack,
  // the sizes grown with the depth (a boil is about as wide as the water is deep).
  var tone = 0.0;
  var slope = vec2f(0.0);
  var weights = 0.0;
  for (var k = 0; k < rolled(4); k++) {
    let size = max(FLOW_SIZES[k] * (1.0 + 0.5 * depth), FLOW_PX * e);
    let shown = shows_at(0.5 * size, e);
    if (shown > 0.0) {
      let long = mix(1.5, FLOW_LONG, fast);
      let n = flow_noise(flow, dir, vec2f(size * long, size), time, 111 + 2 * k);
      tone += shown * n.x;
      slope += shown * 0.05 * (0.3 + 0.7 * fast) * vec2f(dot(n.yz, vec2f(dir.x, -dir.y)), dot(n.yz, dir.yx)) / sqrt(1.0 + f32(k));
      weights += shown * shown;
    }
  }
  tone = select(0.0, tone / sqrt(weights), weights > 0.0);
  slope *= 1.0 + 1.5 * white;
  let facing = clamp(dot(normalize(vec3f(-slope, 1.0)), LIGHT) / LIGHT.z, 0.0, 1.7);
  // Foam: lines along the current where its noise passes through none (it gathers where the flow converges), lace where the
  // water breaks, and a bank of it at the front.
  let line_size = max(1.2, FLOW_PX * e);
  let lined = flow_noise(flow, dir, vec2f(line_size * FLOW_LONG, line_size), time, 131).x;
  let lines = (1.0 - ease(0.03, 0.2, abs(lined))) * shows_at(0.5 * line_size, e);
  let lace_size = max(0.45, FLOW_PX * e);
  let lace = ease(0.1, 0.7, 0.5 + 0.5 * flow_noise(flow, dir, vec2f(lace_size * 2.0, lace_size), time, 133).x) * shows_at(0.5 * lace_size, e);
  let coarse = ease(-0.2, 0.5, flow_noise(flow, dir, vec2f(30.0, 12.0), time, 135).x);
  // (From far the lace and the lines are a mean: a share of foam over the white water, in patches.)
  let mean_foam = mix(0.35 * (0.5 + coarse), 1.0, shows_at(0.5 * lace_size, e));
  let foam_here = clamp(white * mix(mean_foam, lace, 0.8) + 0.55 * lines * (0.15 + 0.85 * white) * fast + bore * (0.45 + 0.45 * mix(mean_foam, lace, 0.7)), 0.0, 1.0);
  let shallow = ease(0.0, 0.1, depth);
  // Debris carried with the water: dark flecks thick near the front.
  let flecks = ease(0.55, 0.85, 0.5 + 0.5 * flow_noise(flow, dir, vec2f(0.5, 0.2), time, 137).x) * shows_at(0.25, e);
  let debris = flecks * clamp(0.25 * fast + 0.7 * bore, 0.0, 0.8);
  // The water's colour: brown with silt, darker in deep water, lighter where the streaks are, lit by the sun on its slopes and
  // mirroring the sky where it is slack and deep.
  let sky = 0.8 + 0.2 * (0.5 + 0.5 * noise(at / 700.0, NOISE_K + 150).x);
  var body = mix(FLOOD_BODY, FLOOD_BODY_DEEP, deep) * sky * (1.0 + mix(FLOW_TONE.x, FLOW_TONE.y, fast) * tone) * (0.7 + 0.3 * facing);
  let glassy = (1.0 - fast) * (0.4 + 0.6 * deep) * (1.0 - white);
  let hidden = 0.04 * (1.0 - glassy);
  body += (0.25 + 0.75 * glassy) * surface_seen(slope, MAP_VIEW, hidden) * shallow;
  body = mix(body, FLOOD_DEBRIS_RGB, debris);
  let lit = (0.6 + 0.4 * facing) * (0.85 + 0.15 * tone);
  let foam_rgb = FRONT_FOAM_RGB * lit * (0.8 + 0.4 * lace);
  // The waterline: a lace of foam over the last centimetres.
  let edge = (1.0 - ease(0.0, SHORE_FOAM_M, depth)) * ease(0.25, 0.7, 0.5 + 0.5 * noise_l(lat_turned(0.6, vec2f(0.37)), NOISE_K + 152).x + 0.3 * noise_l(lat_turned(0.17, vec2f(0.71)), NOISE_K + 153).x);
  let foam = max(foam_here * shallow, edge * 0.8);
  let cover = 1.0 - exp(-FLOOD_COVER_K * depth);
  let a = foam + (1.0 - foam) * cover;
  return Water((foam * foam_rgb + (1.0 - foam) * cover * body), a);
}
