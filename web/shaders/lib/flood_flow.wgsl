// The look of a flood's moving water (shaders/moving_flood.wgsl), from what the core's course tells of a place: how deep the
// liquid stands, how fast it runs and which way, and how long ago it came. Its surface shows the FLOW. Detail is noise of
// six sizes (a ripple of 6 cm to a swell of 64 m), carried with the velocity by two phases (a flow map: Perlin and Neyret 2001;
// Bowles 2012): each phase samples the noise at the place less the way the current has carried it since the phase began,
// the two blended by weights whose squares sum to one and fade each in and out as its carry is longest, so the pattern moves
// with the water and, laid on the ground's own coordinates, never swims when the view pans or zooms. A size shows only from
// a few pixels across (`shows_at`), so each zoom has its own sizes and none is a speckle. The sizes stand in three groups:
// fine (bubbles and ripples), mid (foam lace, lines and rafts) and coarse (swells, clouds of silt, the tongues of foam).
// White water stands where the flow is fast over shallow ground (the Froude number, speed over the speed of a long wave,
// Chow 1959: it breaks from about one) and at the front of a surge, where it is a broken band of foam that thins behind;
// slack, deep water is glassy and mirrors the sky; shallow water lets the ground and its grass show through, deep water
// is opaque (Beer-Lambert through the silt). Colours in linear light, premultiplied.

// The Froude numbers between which water goes from smooth to white, and the speeds (m/s) between which a current is
// slack and runs in streaks.
const FROUDE_WHITE = vec2f(0.45, 1.2); const SLACK_SPEED = vec2f(0.15, 2.5);
// The surface's pattern is carried in real seconds (the course runs 30 times faster at its start and up to 7200 times: carried
// in its seconds it would be a different noise at every frame), this many times as fast as the water flows, so a current
// reads as moving at a glance. Its streaks grow `PACE_LONG` of their length for each doubling of the course's pace (a
// surge at 30 times looks fast by its long streaks, not by flicker), to at most `LONG_MOST` times as long as across.
const CARRY_GAIN = 3.0; const PACE_LONG = 0.4; const LONG_MOST = 7.0;
// The real seconds the course's clock wraps at (web/src/between.ts `REAL_WRAP_S`): a phase of the flow map lasts a whole
// number of times into the carried wrap, so the pattern comes round with no jump.
const CLOCK_WRAP_S = 4096.0;
// A phase of the flow map lasts this many cells of a size at the current's speed, within these least and most s of carried time.
const PHASE_CELLS = 2.0; const PHASE_S = vec2f(1.0, 8.0);
// The sizes across the current, m, of the fine, mid and coarse groups' two noises (each next one four times larger), how
// much longer than across a streak is along a slack current and a fast one, and the slope each group's noise gives the
// surface (ripples are steep, swells flat).
const SIZES_FINE = vec2f(0.06, 0.25); const SIZES_MID = vec2f(1.0, 4.0); const SIZES_COARSE = vec2f(16.0, 64.0);
const STREAK_LONG = vec2f(2.5, 4.0); const SLOPE_AMP = vec3f(0.07, 0.05, 0.015);
// How far the silt's clouds move the water between its light and its deep brown (share of the way), and how much of the
// sky's sheen the glossy patches show.
const SILT_CLOUD = 0.45; const SKY_SHEEN = 0.7;
// The thin silt's pale cloud lifts the water's brown by this much in each colour, and the debris that rides slack water.
const SILT_PALE = vec3f(1.35, 1.3, 1.0); const DEBRIS_SLACK = 0.2; const SILT_TONE = 0.3;
// The slow drift that slack water keeps (a breath of wind and the slow turning of the water in its hollows): its speed, m/s,
// its mean way (radians from east towards south), how far its way turns each way (radians), and the size, m, of the
// swirls over which it turns; its pattern is carried by it, so laid water is never still and never one sliding sheet.
const SLACK_DRIFT_MS = 0.03; const SLACK_DRIFT_WAY = 0.38; const SLACK_DRIFT_TURN = 2.6; const SLACK_SWIRL_M = 36.0;
// A streak's wave across its way: its size across a cell's width, how many lengths of the streak's cell it is along the
// way, and how much longer or shorter than the mean each noise's streaks are (spread over the sizes).
const STREAK_WAVE = 1.1; const STREAK_WAVE_CELLS = 2.3; const STREAK_MIX = 0.5;
// The thinness of a foam thread: the noise's distance from none between which it fades out.
const LINE_WIDTH = vec2f(0.01, 0.07);
// The raft noise from which threads of foam and debris gather (from none to all), and the fine noise from which a thread
// is unbroken (thin as it falls, thick as it rises).
const RAFT_AT = vec2f(0.1, 0.65); const DASH_AT = vec2f(-0.35, 0.35);
// The silt's cover of the ground, per m of depth, over shallow water.
const FLOOD_COVER_K = 5.0;
// The front: how long after the flood came (s of the course) and how far behind it (m) its foam thins to a third, and
// the least pixels it is wide (a line of foam from far). Foam's colours: newly broken and dirty with age, and the debris.
const FRONT_S = 4.0; const FRONT_M = 30.0; const FRONT_PX = 2.5;
const FOAM_NEW_RGB = vec3f(0.72, 0.6, 0.44); const FOAM_OLD_RGB = vec3f(0.46, 0.37, 0.26); const FLOOD_DEBRIS_RGB = vec3f(0.035, 0.026, 0.017);
// How much of the water the front's foam and the white water cover from far (a mean, where the lace is under a pixel).
const FOAM_MEAN = 0.6;
// The waterline: the depth, m, over which the foam of the shore fades out, and the ground a flood wets is darkened out to
// `FLOOD_WET_M` over the surface (land.wgsl), at most by `WET_COVER`.
const SHORE_FOAM_M = 0.14; const WET_COVER = 0.45;
// Bubble clusters ride the current: a bubble is a fine noise's peak (from `BUBBLE_AT.x` to `.y`) in the places where the mid
// noise gathers them, `BUBBLES` of the way to white; and the ripples' slopes light the surface by `RIPPLE_LIGHT` of the swells'.
const BUBBLE_AT = vec2f(0.45, 0.62); const BUBBLES = 0.8; const RIPPLE_LIGHT = 0.35;

// The part of the flow map's phase `k` at carried time `t` with phases `period` s long: s into it, and its weight.
fn phase_of(k: i32, t: f32, period: f32) -> vec2f {
  let f = fract(t / period + 0.5 * f32(k));
  return vec2f(f * period, 1.0 - abs(2.0 * f - 1.0));
}

// Noise of stream k over cells `size.x` m along `dir` and `size.y` across it, its pattern carried `shift` m: -1..1, and its
// slope over its cells.
fn carried(at: vec2f, dir: vec2f, size: vec2f, shift: vec2f, k: i32) -> vec3f {
  let across = vec2f(-dir.y, dir.x);
  let m = mat2x2f(vec2f(dir.x / size.x, across.x / size.y), vec2f(dir.y / size.x, across.y / size.y));
  // (A streak waves across its way, so it is a ribbon and never a ruled line.)
  let wave = STREAK_WAVE * sin(dot(at, dir) / (STREAK_WAVE_CELLS * size.x) + 2.1 * f32(k));
  return noise_l(lat(m, vec2f(0.37, 0.71 + wave) - vec2f(dot(shift, dir) / size.x, dot(shift, across) / size.y)), k);
}

// What one size of noise gives at a pixel: its value, its slope (east and south, as a slope of the surface) and how much
// of it shows at `e` m a pixel (all none where it does not show).
struct Level { n: f32, g: vec2f, w: f32 }

// The size `size` m across the current, carried by `flow` (m/s) at carried time `t`, as noise of one spread (the two
// phases' weights' squares sum to one).
fn level(at: vec2f, size: f32, flow: vec2f, dir: vec2f, long_mean: f32, t: f32, e: f32, k: i32) -> Level {
  let w = shows_at(size, e);
  if (w <= 0.0) { return Level(0.0, vec2f(0.0), 0.0); }
  let long = long_mean * (1.0 + STREAK_MIX * (fract(0.618 * f32(k)) - 0.5));
  let wanted = clamp(PHASE_CELLS * size * long / max(length(flow), 0.05), PHASE_S.x, PHASE_S.y);
  let period = CLOCK_WRAP_S * CARRY_GAIN / max(round(CLOCK_WRAP_S * CARRY_GAIN / wanted), 1.0);
  let a = phase_of(0, t, period);
  let b = phase_of(1, t, period);
  let cells = vec2f(size * long, size);
  let n = (a.y * carried(at, dir, cells, flow * a.x, k) + b.y * carried(at, dir, cells, flow * b.x, k + 17)) / sqrt(a.y * a.y + b.y * b.y);
  let to_map = vec2f(dot(n.yz, vec2f(dir.x, -dir.y)), dot(n.yz, dir.yx));
  return Level(n.x, to_map, w);
}

// A group of two sizes: the value and the slope of their sum (each by what shows of it, brought back to one spread), and the
// most that shows of either.
struct Group { n: f32, g: vec2f, w: f32 }
fn grouped(a: Level, b: Level) -> Group {
  let norm = a.w * a.w + b.w * b.w;
  if (norm <= 0.0) { return Group(0.0, vec2f(0.0), 0.0); }
  let k = inverseSqrt(norm);
  return Group(k * (a.w * a.n + b.w * b.n), k * (a.w * a.g + b.w * b.g), max(a.w, b.w));
}

// What the water at a place looks like: its colour (premultiplied) and cover.
struct Water { rgb: vec3f, cover: f32 }

// What the look of the moving water is drawn from at a pixel (shaders/moving_flood.wgsl): the water's depth there over the
// map's fine ground, m; its current (east and south, m/s); how long ago the flood came there, s of the course; and the
// real seconds since the course began, s, and the course's pace now (course seconds a real second).
struct Moving { depth: f32, flow: vec2f, age: f32, real: f32, pace: f32 }

// The moving water `m` seen at `e` m a pixel at `at` (m from the map's corner): at most thirteen noise lookups, the fewer the
// farther the view.
fn moving_water(at: vec2f, e: f32, m: Moving) -> Water {
  let depth = m.depth;
  let flow = m.flow;
  let speed = length(flow);
  let fast = ease(SLACK_SPEED.x, SLACK_SPEED.y, speed);
  // (The pattern is carried by the current and, where it is slack, by a slow drift.)
  let way = SLACK_DRIFT_WAY + SLACK_DRIFT_TURN * noise(at / SLACK_SWIRL_M, NOISE_K + 160).x;
  let carry = flow + SLACK_DRIFT_MS * vec2f(cos(way), sin(way)) * (1.0 - fast);
  let dir = normalize(carry);
  let froude = speed / sqrt(GRAVITY * max(depth, 0.05));
  let white = ease(FROUDE_WHITE.x, FROUDE_WHITE.y, froude);
  let deep = ease(FLOOD_DEEP_M.x, FLOOD_DEEP_M.y, depth);
  let long = min(mix(STREAK_LONG.x, STREAK_LONG.y, fast) * (1.0 + PACE_LONG * log2(max(m.pace, 1.0))), LONG_MOST);
  let t = m.real * CARRY_GAIN;
  let fine = grouped(level(at, SIZES_FINE.x, carry, dir, long, t, e, 111), level(at, SIZES_FINE.y, carry, dir, long, t, e, 113));
  let mid_a = level(at, SIZES_MID.x, carry, dir, long, t, e, 115);
  let mid_b = level(at, SIZES_MID.y, carry, dir, long, t, e, 117);
  let mid = grouped(mid_a, mid_b);
  let coarse = grouped(level(at, SIZES_COARSE.x, carry, dir, long, t, e, 119), level(at, SIZES_COARSE.y, carry, dir, long, t, e, 121));
  // The surface's slope: ripples where the current is fast and the water white, long swells where it is slack.
  var slope = SLOPE_AMP.x * fine.g + SLOPE_AMP.y * mid.g + SLOPE_AMP.z * coarse.g;
  slope *= (0.3 + 0.7 * fast) * (1.0 + 1.5 * white);
  // (Light and shade follow the broad swells alone: shaded by the ripples' slopes the surface is an embossed grain.)
  let swell = (0.3 + 0.7 * fast) * (1.0 + 1.5 * white) * (SLOPE_AMP.z * coarse.g + RIPPLE_LIGHT * SLOPE_AMP.x * fine.w * fine.g);
  let facing = clamp(dot(normalize(vec3f(-swell, 1.0)), LIGHT) / LIGHT.z, 0.0, 1.7);
  // The front: a band of foam as wide as the flood has run in `FRONT_S` and as long as it reaches behind (no thinner than a
  // few pixels), thinning behind it. Where the flow is fast over shallow ground the water is white as well, and foam gathers
  // in lines where the mid noise passes through none (strongest where the flow converges, a scum where it is slack).
  let behind = speed * m.age;
  let bore = exp(-m.age / max(FRONT_S, FRONT_PX * e / max(speed, 1.0))) * exp(-behind / max(FRONT_M, FRONT_PX * e));
  // (The lace and the lines are of the sizes that show at the pixel; from far, where only the coarse sizes show, the foam is a
  // soft mean: the contours of a coarse noise would be rings over hundreds of metres.)
  let weights = fine.w * fine.w + mid.w * mid.w + coarse.w * coarse.w;
  let shape = select(0.0, inverseSqrt(weights), weights > 0.0) * (fine.w * fine.n + mid.w * mid.n + coarse.w * coarse.n);
  // (Threads are few: a thread is the line where the small mid noise passes through none, only where the larger noise
  // gathers rafts (the coarse noise, from near the mid one), cut into dashes and thick or thin along its length by the fine
  // noise: sparse ridges that end, never the closed contours of a smooth noise over the whole surface.)
  let raft_n = mix(mid_b.n, coarse.n, ease(0.0, 0.5, coarse.w));
  let gathered = ease(RAFT_AT.x, RAFT_AT.y, raft_n);
  let dashes = mix(1.0, ease(DASH_AT.x, DASH_AT.y, fine.n), fine.w);
  let thread = LINE_WIDTH.x + (LINE_WIDTH.y - LINE_WIDTH.x) * dashes;
  let lines = (1.0 - ease(0.0, thread, abs(mid_a.n))) * dashes * mid_a.w * gathered;
  let burst = clamp(bore + 0.5 * white, 0.0, 1.0) * (0.75 + 0.6 * ease(-0.5, 0.5, coarse.n));
  let churn = lines * (0.7 * (1.0 - fast) + 0.5 * fast * (0.3 + 0.7 * white));
  let foam_in = clamp(burst + churn, 0.0, 1.0);
  // Where the lace shows foam covers where its noise is high, more of it the higher the foam's share; from far a mean.
  let lace = clamp(0.5 + 0.6 * shape, 0.0, 1.0);
  let lace_w = max(fine.w, mid.w);
  let thr = 1.0 - 0.8 * foam_in;
  let foam_here = mix(foam_in * FOAM_MEAN, ease(thr, thr + 0.22, lace), lace_w);
  let shallow = ease(0.0, 0.1, depth);
  let bubbles = BUBBLES * ease(BUBBLE_AT.x, BUBBLE_AT.y, fine.n) * ease(0.0, 0.5, mid.n + 0.5 * coarse.n) * fine.w;
  // Rafts of debris along the current: small dark bits (fine noise peaks) and pieces (mid noise peaks) where the coarse noise
  // gathers them, thick near the front; from far a darker line where they gather.
  let bits = mix(ease(0.45, 0.7, mid.n), ease(0.5, 0.75, fine.n), fine.w);
  let pieces = mix(0.35, bits, max(mid.w, fine.w));
  let debris = gathered * pieces * clamp(DEBRIS_SLACK + 0.3 * fast + 0.7 * bore, 0.0, 0.8);
  // The water's colour: the silt's brown (water.wgsl), darker with depth; broad soft clouds of silt (metres and more) make
  // it lighter and darker; lit by the sun on its slopes; and a cool sky sheen only in the glossy patches where it is slack.
  let sky = 0.8 + 0.2 * (0.5 + 0.5 * noise(at / 700.0, NOISE_K + 150).x);
  // (The clouds are of the swirls a few metres across, and the broad ones beyond them where those show.)
  let silt = (coarse.w * coarse.n + mid_b.w * mid_b.n) / max(coarse.w + mid_b.w, 0.05);
  let tone = silt + 0.15 * fine.n;
  let murk = clamp(deep - SILT_CLOUD * silt, 0.0, 1.0);
  var body = mix(FLOOD_BODY, FLOOD_BODY_DEEP, murk) * sky * (0.7 + 0.3 * facing);
  body *= 1.0 + SILT_TONE * silt;
  body *= mix(vec3f(1.0), SILT_PALE, ease(0.0, 0.8, silt) * (1.0 - deep) * max(coarse.w, mid_b.w));
  let glassy = (1.0 - fast) * (0.4 + 0.6 * deep) * (1.0 - white);
  let sheen_at = ease(0.0, 0.6, 0.3 + coarse.n);
  body += SKY_SHEEN * sheen_at * glassy * surface_seen(slope, MAP_VIEW, 0.04 * (1.0 - glassy)) * shallow;
  body = mix(body, FLOOD_DEBRIS_RGB, debris);
  let lit = (0.6 + 0.4 * facing) * (0.85 + 0.15 * tone);
  let foam_rgb = mix(FOAM_OLD_RGB, FOAM_NEW_RGB, clamp(bore + white, 0.0, 1.0)) * lit * (0.8 + 0.4 * lace);
  // The waterline: a lace of foam over the last centimetres.
  let edge = (1.0 - ease(0.0, SHORE_FOAM_M, depth)) * mix(0.6, ease(0.25, 0.7, lace), lace_w);
  let foam = max(max(foam_here, bubbles) * shallow, edge * 0.8);
  let cover = 1.0 - exp(-FLOOD_COVER_K * depth);
  let a = foam + (1.0 - foam) * cover;
  return Water(foam * foam_rgb + (1.0 - foam) * cover * body, a);
}
