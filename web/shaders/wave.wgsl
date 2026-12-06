// uses: draw.wgsl water.wgsl flood.wgsl sea_foam.wgsl ground_window.wgsl
// Tsunami's waves over the map (web/src/brush-wave.ts, god-wave.ts), drawn on a canvas of their own over it while waves
// are under way. Each wave is a wall of liquid that rolls in from the open low ground toward the brush, seen from
// above: a long front, bowed forward in its middle and ragged, that casts a shadow and throws spray ahead of it. Behind
// the front the wall's face rises steeply to a crest and falls away in a long back, over which a train of lesser swells
// follows (an undular bore, Favre 1935), each a band of light and shade. The liquid is deep and dark where it is thick,
// green-lit where the sun shines through the thin lip, and reflects the sky and the sun in its small waves. The crest
// is breaking white water of real foam: bubbles lit by their own relief, thick and bright where they are packed,
// translucent over the liquid where they thin, and left behind the break in long streaks that the churning drags out
// and that fade into the liquid. The look stops where the wave comes ashore: it breaks, and subsides into the sea over
// `RUN_S` and `DRAIN_S`; the water that runs up the land from there is the flood's, drawn from the core's course on the
// live layer (shaders/flood.wgsl). The foam and the small waves are the photographs of web/textures/water.png (ambientCG
// Foam001, CC0) and surge.png (ambientCG Foam003 and Poly Haven wood_chip_path, CC0; SOURCES.md), the foam's lace laid at
// several sizes so it shows its texture from far and near.
// Colours are the screen's shares, 0..1, premultiplied.

struct Waves {
  // The origin of the draw, m from the map's corner (a whole multiple of 1024), and the metres a pixel takes.
  frame: vec4f,
  // The world's point under the first pixel, m from the origin, and how many waves there are.
  corner: vec4f,
  // Of each wave: where it breaks, m from the origin, and the way it comes from (a unit vector, toward the open low
  // ground; none: a ring that runs out from there); its radius, m, how far out it starts (of a ring: how far out it
  // breaks), m, its age and the time it rolls in, s.
  at: array<vec4f, 4>,
  run: array<vec4f, 4>,
  // The sea's mask over the world: 1 / the world's width and height, m, and whether there is one (0: none).
  sea: vec4f,
  // The ground window over the view (web/src/map.ts `groundWindow`): its west, north, width and height, m (width 0: none).
  fine: vec4f,
}
@group(0) @binding(2) var<uniform> waves: Waves;
// The sea over the world (red: 1 where it is the sea's, a ramp across a shore), laid over the world's square.
@group(0) @binding(6) var sea_tex: texture_2d<f32>;
// The ground's fine height (red, green), and the depth of the liquid standing on it (blue), over the window `waves.fine`
// (shaders/shore.wgsl).
@group(0) @binding(7) var fine_tex: texture_2d<f32>;

// Along the way the wave runs its foam is drawn `STREAK` times longer than across it at the front, `STREAK_BACK` more
// far behind it (from `STREAK_FROM` radii to `STREAK_TO`): the churning drags it into streaks.
const STREAK = 1.4; const STREAK_BACK = 2.2; const STREAK_FROM = 0.2; const STREAK_TO = 2.5;
// The fixed way across a ring's front its noise runs along (a unit vector, east and south).
const RING_SIDE = vec2f(0.6, 0.8);
// The liquid's places are stirred by `STIR_RADII` radii of noise `STIR_SIZE` radii across, so its foam swirls.
const STIR_RADII = 0.015; const STIR_SIZE = 0.12;
// The foam is carried with the water, which runs `FLOW` of the wave's own way: its pattern slides back from the front.
const FLOW = 0.7;

// A wave's front lies its start out when it is launched and comes in at one speed, reaching the brush's centre as it
// breaks; then it stands there and subsides into the sea, over `RUN_S` and `DRAIN_S` s.
const RUN_S = 0.9; const DRAIN_S = 2.6;
// The face toward the shore takes this much less of the light, and steepens in the shallows; the foam's lines are bent
// by `TRAIL_BEND` radii; the shadow ahead of the wave shortens to `FAR_SHADOW` of its length seen from far (`FAR_E`).
const BACK_SLOPE = 0.2; const STEEPEN = 0.7; const FACE_SHADE = 0.55; const TRAIL_BEND = 0.22; const FAR_SHADOW = 0.3;
// A wave rises over its first `RISE_S` s; its front reaches `WIDTH_RADII` radii to each side of its way at the brush,
// wider far out by `WIDTH_FAR` of its distance, fading out from `ENDS.x` of that to `.y`; its sides trail by
// `BOW_RADII` radii; its front is ragged by `RAGGED_RADII` radii of noise `RAGGED_SIZE` radii across, and finer.
const RISE_S = 0.5; const WIDTH_RADII = 2.6; const WIDTH_FAR = 0.35; const ENDS = vec2f(0.45, 1.0); const BOW_RADII = 0.9;
const RAGGED_RADII = 0.11; const RAGGED_SIZE = 0.4;
// Across the wave, radii from its front: its crest of breaking foam `CREST_RADII` deep; the spray and its mist
// `SPRAY_RADII` ahead; its shadow `SHADOW_RADII` ahead; its liquid fades out behind it from `FADE_RADII.x` to `.y`.
const CREST_RADII = 0.3; const SPRAY_RADII = 0.08; const SHADOW_RADII = 0.9;
// Before it breaks the wave draws the water down ahead of it: the sand it leaves bare in the shallows is `DRAWDOWN_RGB` over
// `DRAWDOWN_RADII` radii, `DRAWDOWN` of full.
const DRAWDOWN_RGB = vec3f(0.5, 0.42, 0.26); const DRAWDOWN_RADII = 0.5; const DRAWDOWN = 0.75;
const FADE_RADII = vec2f(1.6, 4.5);
// From far the wave is a long low swell, not a wall: a trough of `FAR_TROUGH` cover darkens the sea ahead of the front over
// `FAR_TROUGH_RADII` radii, and the liquid behind the crest is lifted toward `FAR_SWELL_RGB` by `FAR_SWELL` (a pale band of
// light through thin water over the rise) from `FAR_SWELL_RADII.x` of a radius behind the front to `.y`.
const FAR_TROUGH = 0.4; const FAR_TROUGH_RADII = 1.1; const FAR_SWELL_RGB = vec3f(0.035, 0.17, 0.23); const FAR_SWELL = 0.55;
const FAR_SWELL_RADII = vec2f(0.25, 1.9);
// Seen from far its face (from the crest to `FAR_FACE_RADII` radii behind it) is `FAR_FACE` darker than the sea, and the foam
// of its crest is `FAR_CREST_OPEN` of full where it runs over deep water (a swell only breaks as it shoals); behind it thin
// lines of foam trail, `FAR_LINE_CELLS` radii along and across, a line `FAR_LINE_WIDTH` of its noise across.
const FAR_FACE = 0.75; const FAR_FACE_RADII = vec2f(0.2, 0.9); const FAR_CREST_OPEN = 0.12;
const FAR_LINE_CELLS = vec2f(2.2, 0.1); const FAR_LINE_WIDTH = 0.3;
// The front's large scallops (`RAGGED_RADII`) over the open sea are this share of what they are over the shore's shallows: a swell
// is a smooth band; and its shadow falls on the land alone, not on the sea ahead of it (from `SHADOW_SEA.x` of the pixel's sea to `.y`).
const SEA_RAGGED = 0.2; const SHADOW_SEA = vec2f(0.3, 0.7);
// The wave's height over its width for its light: a wall this many times as high as it is deep, so its face is steep.
const STEEP = 1.6;
// The train of swells behind the crest: `TRAIN_SLOPE` the slope of the first, a wave `TRAIN_RADII` radii long, falling
// off over `TRAIN_FALL` radii, its crest lines bent by `TRAIN_BEND` of a wavelength over noise `TRAIN_BEND_RADII` radii
// across and its strength swung by `TRAIN_GROUPS` of that noise.
const TRAIN_SLOPE = 0.3; const TRAIN_RADII = 0.5; const TRAIN_FALL = 1.8; const TRAIN_BEND = 0.35; const TRAIN_BEND_RADII = 0.45;
const TRAIN_GROUPS = 0.5;
// Colours, linear: the deep liquid of the thick wall, the light through its thin lip, foam in the sun, the tint foam
// takes in shade (the sky's), and the mist.
const WALL_DEEP = vec3f(0.003, 0.026, 0.062); const LIP_RGB = vec3f(0.025, 0.2, 0.2);
const FOAM_RGB = vec3f(0.64, 0.66, 0.67); const FOAM_SHADE_RGB = vec3f(0.62, 0.78, 1.0);
const MIST_RGB = vec3f(0.78, 0.82, 0.84);
// How much each shows: the shadow's darkness, the mist's cover, the liquid's cover at its densest.
const SHADOW = 0.6; const MIST = 0.22; const BODY = 0.96;
// A detail of the wave of `size` radii shows from a few pixels across (`shows_at`, in the wave's own radii); the small waves and
// the foam's lines fade to their mean from `FAR_RADII.x` of a radius a pixel to none at `.y`.
const FAR_RADII = vec2f(0.004, 0.02);
// Seen from far the wave's liquid covers `FAR_BODY` at its densest, fading out behind the crest from `FAR_FADE_RADII.x` to `.y` radii,
// and its foam is `FAR_FOAM` of the share that it covers.
const FAR_BODY = 0.8; const FAR_FADE_RADII = vec2f(0.2, 2.5); const FAR_FOAM = 0.9;
// The finest wisps of the mist are this many m across, and a fifth of that.
const WISP_M = 8.0;
// A drop of the spray shows while it is under `DROP_PX.x` pixels across, and none from `.y`.
const DROP_PX = vec2f(3.0, 6.0);
// A drop is this many radii across: from far none shows (a speck of a few pixels would be a dot a drop is not).
const DROP_M = 0.003;
// The crest's foam covers at least this share of it; the share of foam's light that reaches its gaps.
const CREST_SOLID = 0.55; const GAP_LIGHT = 0.4;
// The foam behind the crest: `WAKE_FRONT` of it right behind, falling off over `WAKE_RADII` radii, in streaks
// (`STREAK_CELLS`: radii along and across the streaks' noise), and long thin lines of
// `LINE_SHARE` of it reaching back `LINE_RADII` radii.
const WAKE_FRONT = 0.8; const WAKE_RADII = 0.4; const STREAK_CELLS = vec2f(1.6, 0.05);
const LINE_PX = 1.5; const LINE_SHOW = 0.2;
const LINE_SHARE = 0.7; const LINE_RADII = 2.2; const LINE_CELLS = vec2f(2.5, 0.13);

// The share of the sea at the pixel `p` m from the origin (1 in the sea, 0 on the land; the open sea beyond the world's
// edge is the sea; with no mask, 0): from the ground window's liquid where it holds the pixel, else the page's coarse mask.
fn sea_at(p: vec2f, e: f32) -> f32 {
  var c = fine_at(waves.frame.xy + p, waves.fine);
  // (From far the sea is the page's mask alone: the ground window's box would show as a box on the wave.)
  c.share *= 1.0 - ease(WINDOW_E.x, WINDOW_E.y, e);
  let fine = select(0.0, ease(SEA_DEPTH_M.x, SEA_DEPTH_M.y, fine_ground(c).y), c.share > 0.0);
  if (c.share >= 1.0) { return fine; }
  var coarse = 0.0;
  if (waves.sea.z >= 0.5) {
    let uv = (waves.frame.xy + p) * waves.sea.xy;
    let inside = all(uv >= vec2f(0.0)) && all(uv <= vec2f(1.0));
    coarse = select(1.0, ease(COARSE_SEA.x, COARSE_SEA.y, textureSampleLevel(sea_tex, water_sampler, uv, 0.0).r), inside);
  }
  return mix(coarse, fine, c.share);
}
// Where the page's coarse squares alone hold the shore (the ground window not come yet), a square is the sea's only from
// `COARSE_SEA.x` to `.y` of its share: a coastal square is land, so the wave there is ashore (drawn by the flood's course),
// not thin sea.
const COARSE_SEA = vec2f(0.8, 0.98);
// The ground window's liquid is read up to `WINDOW_E.x` m a pixel and not at all from `.y`.
const WINDOW_E = vec2f(3.0, 10.0);
// Liquid standing this deep (from `.x` to `.y` m) over the ground is the sea's: a puddle or a river is not.
const SEA_DEPTH_M = vec2f(0.5, 3.0);

// Where a pixel stands in a wave, in the wave's own frame.
struct Place {
  // Along the wave's way (toward the open low ground) and across it, m from where it breaks.
  a: f32, b: f32,
  // Radii behind the front (negative ahead of it), and the same without the front's fine rag.
  x: f32, x_body: f32,
  // How far the front has come, m, and since it broke, s (negative before).
  came: f32, broke: f32,
  // The wave's strength over its length, and its share still standing.
  strength: f32, drained: f32, ends: f32,
  // How much of the shore's shallows lies under the pixel (0 on the land and in the deep sea, 1 in the shallows), and how
  // much of it is the sea's (the wave is drawn over the sea alone).
  shallow: f32, sea: f32,
  radius: f32, age: f32, toward: vec2f, front: f32, ok: bool,
}

// The place of the pixel at `p` m from the origin in the wave (`ok` false where the wave does not reach it).
fn place(p: vec2f, at: vec4f, run: vec4f, e: f32) -> Place {
  var out: Place;
  out.ok = false;
  let radius = run.x;
  let start = run.y;
  let age = run.z;
  let travel = run.w;
  let rel = p - at.xy;
  // A ring (no way, `at.zw` none): it runs out from `at`, its way back toward there; else a front from the way `at.zw`.
  let ring = dot(at.zw, at.zw) < 0.25;
  let rho = max(length(rel), 1e-3);
  let toward = select(at.zw, -rel / rho, ring);
  // Along the wave's way (toward the open low ground, or the ring's middle) and across it, m: of a ring, from where it
  // breaks `start` m out, and across along one fixed way (its noise has no seam round the ring).
  let a = select(dot(rel, toward), start - rho, ring);
  let b = select(dot(rel, vec2f(-toward.y, toward.x)), dot(rel, RING_SIDE), ring);
  let broke = age - travel;
  let front = select(0.0, start * (1.0 - age / travel), broke < 0.0);
  let power = ease(0.0, RISE_S, age) * select(exp(-broke / (RUN_S + DRAIN_S)), 1.0, broke < 0.0);
  let drained = select(1.0 - ease(0.3 * DRAIN_S, DRAIN_S + RUN_S, broke), 1.0, broke < 0.0);
  let sea = sea_at(p, e);
  if (power * drained <= 0.002) { return out; }
  // Its front: bowed and ragged, moving with the wave (the noise slides along it as the wave comes in).
  let width = radius * (WIDTH_RADII + WIDTH_FAR * max(front, 0.0) / radius);
  let across = select(b / width, 0.0, ring);
  let n1 = noise(vec2f(b / (RAGGED_SIZE * radius), 0.35 * age), NOISE_K).x;
  let n2 = noise(vec2f(b / (0.1 * radius), 0.9 * age), NOISE_K + 1).x;
  let n3 = noise(vec2f(b / (0.025 * radius), 1.7 * age), NOISE_K + 5).x;
  let swept = front + BOW_RADII * radius * across * across + RAGGED_RADII * radius * n1 * mix(1.0, SEA_RAGGED, ease(0.5, 1.0, sea));
  let ends = (1.0 - ease(ENDS.x, ENDS.y, abs(across) + 0.2 * n1 + 0.1 * noise(vec2f(a / (0.3 * radius), b / (0.3 * radius)), NOISE_K + 6).x));
  // (From far the front is a smooth line: its fine rag is under a pixel.)
  let x = (a - swept) / radius - RAGGED_RADII * (0.4 * n2 + 0.12 * n3) * (1.0 - ease(FAR_RADII.x, FAR_RADII.y, e / radius));
  if (ends <= 0.0 || x < -SHADOW_RADII - 0.1 || x > FADE_RADII.y) { return out; }
  out.a = a; out.b = b; out.x = x; out.x_body = (a - swept) / radius;
  out.came = start - front; out.front = front; out.broke = broke;
  out.strength = power * ends; out.drained = drained; out.ends = ends;
  out.shallow = ease(0.3, 0.5, sea) * (1.0 - ease(0.5, 1.0, sea));
  out.sea = sea;
  out.radius = radius; out.age = age; out.toward = toward; out.ok = true;
  return out;
}

// The slope along the wave's way of the swells that follow the crest at `x` radii behind it, over `b` m across and `a`
// m along: each crest a band of light and shade (the first as steep as `TRAIN_SLOPE`).
fn train_slope(pl: Place) -> f32 {
  let bend = noise(vec2f(pl.a / (TRAIN_BEND_RADII * pl.radius), pl.b / (TRAIN_BEND_RADII * pl.radius)), NOISE_K + 20).x;
  let groups = 1.0 - TRAIN_GROUPS + TRAIN_GROUPS * (0.5 + 0.5 * noise(vec2f(pl.a / (0.6 * pl.radius), pl.b / (0.25 * pl.radius)), NOISE_K + 21).x);
  let phase = 2.0 * PI * (pl.x_body / TRAIN_RADII + TRAIN_BEND * bend);
  return TRAIN_SLOPE * groups * exp(-pl.x_body / TRAIN_FALL) * ease(0.05, 0.4, pl.x_body) * cos(phase);
}

// The sea behind the front at `pl`, seen at `e` m a pixel: its colour in linear light and its cover. `q` is the place of
// its small waves and foam (m, carried with the water).
fn liquid(pl: Place, q: vec2f, way: mat2x2f, e: f32) -> vec4f {
  let radius = pl.radius;
  // (Its height (x / c) e^(1 - x / c) peaks at the crest, c = `CREST_RADII`; its slope falls through none there.)
  let u = pl.x_body / CREST_RADII;
  // (The back slope is long and gentle; in the shallows the face steepens.)
  let dh = (1.0 - u) * exp(1.0 - u) / CREST_RADII * mix(1.0, BACK_SLOPE, ease(0.8, 1.4, u)) * (1.0 + STEEPEN * pl.shallow);
  let height = clamp(u * exp(1.0 - u), 0.0, 1.0) + 0.3 * exp(-pl.x_body / 1.5);
  let heave = noise(vec2f(pl.a / (0.35 * radius), pl.b / (0.6 * radius)), NOISE_K + 7);
  let lip = ease(1.0, 0.1, pl.x_body) * pl.strength;
  let big = (STEEP * pl.strength * dh + train_slope(pl)) * pl.toward + 0.1 * heave.yz;
  // The small waves are steeper where the liquid is wild, at the crest.
  let far = ease(FAR_RADII.x, FAR_RADII.y, e / radius);
  let small = (1.0 - far) * (0.45 + 0.9 * lip) * sea_slope(q, e, mat2x2f(1.0, 0.0, 0.0, 1.0));
  let n = normalize(vec3f(-(big + small), 1.0));
  let sun = clamp(dot(n, LIGHT) / LIGHT.z, 0.0, 1.6);
  // The liquid: dark and deep where thick, light through its lip, and the sky and the sun on its small waves; the face
  // toward the shore lies in its own shade, its back slope takes the sun.
  let face = 1.0 - FACE_SHADE * (1.0 + 0.4 * pl.shallow) * ease(0.0, 0.5 * CREST_RADII, pl.x_body) * (1.0 - ease(0.5 * CREST_RADII, 1.5 * CREST_RADII, pl.x_body));
  var rgb = mix(DEEP_WATER, WALL_DEEP, clamp(height, 0.0, 1.0)) * (0.55 + 0.45 * sun) * face + LIP_RGB * lip * (0.35 + 0.65 * ease(0.0, 1.2, sun)) + surface_seen(big + small, vec3f(0.0, 0.0, 1.0), 0.0);
  // Foam: all of the crest, ragged at its back; whitewater thinning behind it in streaks and long lines.
  let ahead = 1.0 - ease(0.5 * CREST_RADII, 1.5 * CREST_RADII, pl.x_body + 0.3 * CREST_RADII * noise(q / (0.08 * radius), NOISE_K + 13).x);
  let streaks = mix(0.85, 0.3 + 1.1 * ease(-0.6, 0.7, noise(vec2f(q.x / (STREAK_CELLS.x * radius), q.y / (STREAK_CELLS.y * radius)), NOISE_K + 31).x), shows_at(STREAK_CELLS.y * radius, e));
  let wake = (WAKE_FRONT * exp(-(pl.x / WAKE_RADII) * (pl.x / WAKE_RADII)) * streaks + trail(q, pl.x, radius, e)) * pl.strength;
  // (From far a swell's crest breaks only over the shore's shallows; its lines of foam trail behind it over the deep.)
  let crest = 0.9 * ahead * pl.strength * mix(1.0, mix(FAR_CREST_OPEN, 1.0, pl.shallow), far);
  let thin = far_lines(q, pl.x, radius) * pl.strength * far;
  let amount = clamp(max(crest, max(wake, thin)), 0.0, 0.985);
  // (From far the foam is a mean share of its colour, not photographs of lace: a lattice of dots from a pixel of each.)
  var f = Foam(amount * FAR_FOAM, 1.0, vec2f(0.0));
  if (far < 1.0) {
    let near_foam = foam(q, amount, radius, e, way);
    f = Foam(mix(near_foam.cover, f.cover, far), mix(near_foam.light, 1.0, far), (1.0 - far) * near_foam.slope);
  }
  // Each bubble's relief takes the light; the gaps between them lie in their own shade.
  let nf = normalize(vec3f(-(0.4 * big + f.slope), 1.0));
  let lit = clamp(dot(nf, LIGHT) / LIGHT.z, 0.0, 1.5);
  let foam_rgb = FOAM_RGB * mix(FOAM_SHADE_RGB, vec3f(1.0), ease(0.2, 1.1, lit)) * lit_share(lit) * f.light;
  let gap = mix(rgb, foam_rgb * GAP_LIGHT, 0.6);
  // (Thin foam lets the liquid show through; the thick crest hides it.)
  let opaque = mix(FOAM_THIN, 1.0, ease(0.2, 0.8, amount));
  rgb = mix(rgb, mix(gap, foam_rgb, f.cover), max(f.cover * opaque, CREST_SOLID * ahead * pl.strength));
  // From far the wave is a long low swell: a soft band, dark at the crest and fading behind it, not a wall.
  let cover_near = BODY * pl.strength * (1.0 - ease(FADE_RADII.x, FADE_RADII.y, pl.x));
  let cover_far = FAR_BODY * pl.strength * (0.3 + 0.7 * height) * (1.0 - ease(FAR_FADE_RADII.x, FAR_FADE_RADII.y, pl.x));
  rgb *= 1.0 - far * FAR_FACE * pl.strength * ease(0.0, FAR_FACE_RADII.x, pl.x) * (1.0 - ease(FAR_FACE_RADII.x, FAR_FACE_RADII.y, pl.x));
  let band = ease(0.0, FAR_SWELL_RADII.x, pl.x) * (1.0 - ease(FAR_SWELL_RADII.x, FAR_SWELL_RADII.y, pl.x));
  rgb = mix(rgb, FAR_SWELL_RGB, far * FAR_SWELL * band * (1.0 - amount));
  let cover = mix(cover_near, cover_far, far) * ease(0.0, 0.03, pl.x);
  return vec4f(rgb, cover);
}

// The foam that trails behind the break at `x` radii, over `q` m: long lines that bend, fork and fade, along the flow.
fn trail(q: vec2f, x: f32, radius: f32, e: f32) -> f32 {
  // (The lines are bent by slow noise across the flow, and each is the zero of one of two noises that cross at a shallow
  // angle: where the two meet one line forks into two.)
  let bent = q + vec2f(0.0, TRAIL_BEND * radius * noise(vec2f(q.x / (0.9 * radius), q.y / (0.3 * radius)), NOISE_K + 35).x);
  let r1 = noise(vec2f(bent.x / (LINE_CELLS.x * radius), bent.y / (LINE_CELLS.y * radius)), NOISE_K + 32).x;
  let r2 = noise(vec2f((bent.x + 0.3 * bent.y) / (0.7 * LINE_CELLS.x * radius), bent.y / (1.7 * LINE_CELLS.y * radius)), NOISE_K + 36).x;
  // (A line is no thinner than a pixel and a half: the noise changes by `e` over `LINE_CELLS.y` radii across a pixel.)
  let thin = max(0.04, LINE_PX * e / (LINE_CELLS.y * radius));
  let line = (1.0 - ease(thin, thin + 0.21, min(abs(r1), abs(r2) + 0.1))) * shows_at(LINE_CELLS.y * radius * LINE_SHOW, e);
  let some = ease(-0.5, 0.4, noise(vec2f(bent.x / (1.5 * radius), bent.y / (0.4 * radius)), NOISE_K + 34).x);
  return LINE_SHARE * some * line * exp(-x / LINE_RADII);
}

// The thin lines of foam a swell drags behind it, seen from far: where one of two noises, long along the way, passes through
// none, broken along each line and gathered in places, fading `LINE_RADII` radii behind the crest.
fn far_lines(q: vec2f, x: f32, radius: f32) -> f32 {
  let r = noise(vec2f(q.x / (FAR_LINE_CELLS.x * radius), q.y / (FAR_LINE_CELLS.y * radius)), NOISE_K + 40).x;
  let gap = ease(-0.3, 0.5, noise(vec2f(q.x / (0.8 * radius), q.y / (0.3 * radius)), NOISE_K + 41).x);
  return (1.0 - ease(0.0, FAR_LINE_WIDTH, abs(r))) * gap * exp(-x / LINE_RADII) * ease(0.1, 0.35, x);
}

// The spray thrown ahead of the crest at `pl`, seen at `e` m a pixel, premultiplied: a mist in billows, and drops. `q`
// is the place of its drops (m).
fn spray(pl: Place, q: vec2f, e: f32) -> vec4f {
  let radius = pl.radius;
  let a = pl.a; let b = pl.b; let age = pl.age;
  let billow = noise(vec2f(a / (0.14 * radius) + 1.5 * age, b / (0.14 * radius)), NOISE_K + 2).x;
  let fine = noise(vec2f(a / (0.04 * radius) + 3.0 * age, b / (0.04 * radius)), NOISE_K + 3).x;
  let reach = ease(-SPRAY_RADII * (0.6 + 0.5 * billow), 0.0, pl.x) * (1.0 - ease(0.0, 0.25 * CREST_RADII, pl.x));
  // (Near, the mist's own wisps, `WISP_M` m across and a fifth of that, come in as they show.)
  var wisps = 0.0;
  for (var k = 0; k < rolled(2); k++) {
    let size = WISP_M * pow(0.2, f32(k));
    wisps += shows_at(0.5 * size, e) * noise(vec2f(a / size + 2.0 * age, b / (1.6 * size)), NOISE_K + 8 + k).x * (0.35 - 0.12 * f32(k));
  }
  let gone = select(1.0, 1.0 - ease(0.0, RUN_S + 0.5 * DRAIN_S, pl.broke), pl.broke > 0.0);
  let mist = MIST * pl.strength * reach * ease(-0.7, 0.5, billow + 0.45 * fine + wisps) * gone;
  // Drops: a speck in some cells of a lattice `drop` m across that slides ahead with the spray.
  let drop = max(0.0015 * radius, 3.0 * e);
  let cell = floor(vec2f(q.x / drop + 2.0 * age, q.y / drop));
  let w = lowbias(vec2i(cell), NOISE_K + 4);
  let inside = fract(vec2f(q.x / drop + 2.0 * age, q.y / drop)) - vec2f(byte_of(w, 0u), byte_of(w, 1u)) * 0.6 - 0.2;
  // (A drop is a speck of a few pixels: seen nearer, it would be a disc, and it fades out into the mist first.)
  let speck = select(0.0, 1.0 - ease(0.05, 0.2, length(inside)), byte_of(w, 2u) < 0.08 * reach) * (1.0 - ease(DROP_PX.x * e, DROP_PX.y * e, 0.4 * drop)) * shows_at(DROP_M * radius, e);
  let haze = min(mist + 0.8 * speck * pl.strength, 0.95);
  return vec4f(MIST_RGB * haze, haze);
}

// One wave over the pixel at `p` m from the origin, seen at `e` m a pixel: its colour in linear light, premultiplied,
// and its cover.
fn one_wave(p: vec2f, at: vec4f, run: vec4f, e: f32) -> vec4f {
  let pl = place(p, at, run, e);
  if (!pl.ok) { return vec4f(0.0); }
  let radius = pl.radius;
  // The liquid's places as it moves with the front (carried back at `FLOW` of the wave's way), stirred; and the way it
  // runs (its foam is streaked along it, more the farther behind the front).
  let flat = vec2f(pl.a + FLOW * pl.came, pl.b);
  let q = flat + STIR_RADII * radius * vec2f(noise(flat / (STIR_SIZE * radius), NOISE_K + 12).x, noise(flat / (STIR_SIZE * radius) + vec2f(5.2, 1.3), NOISE_K + 12).x);
  let streak = STREAK + STREAK_BACK * ease(STREAK_FROM, STREAK_TO, pl.x);
  let way = mat2x2f(1.0 / streak, 0.0, 0.0, 1.0);
  var out = vec4f(0.0);
  // Its shadow on the land ahead.
  if (pl.x < 0.0) {
    // (Ahead of a wave that has not broken the sea's shallows are drawn down, the bare floor lighter; the wall's shadow lies
    // over it, short from far.)
    let far = ease(FAR_RADII.x, FAR_RADII.y, e / pl.radius);
    let down = select(DRAWDOWN * ease(-DRAWDOWN_RADII, 0.0, pl.x) * pl.shallow * pl.strength * (1.0 - far), 0.0, pl.broke >= 0.0);
    let reach = SHADOW_RADII * (1.0 - (1.0 - FAR_SHADOW) * ease(FAR_E.x, FAR_E.y, e));
    let shade = SHADOW * (1.0 + 0.4 * pl.shallow) * pl.strength * ease(-reach, 0.0, pl.x) * select(1.0, pl.drained, pl.broke > 0.0) * (1.0 - ease(SHADOW_SEA.x, SHADOW_SEA.y, pl.sea));
    let floor_rgb = DRAWDOWN_RGB * (0.6 + 0.4 * clamp(dot(normalize(vec3f(-0.2 * sea_slope(vec2f(pl.a, pl.b), e, mat2x2f(1.0, 0.0, 0.0, 1.0)), 1.0)), LIGHT) / LIGHT.z, 0.0, 1.5));
    let trough = far * FAR_TROUGH * pl.strength * ease(-FAR_TROUGH_RADII, -0.1, pl.x) * ease(0.0, 0.5, pl.sea) * (1.0 - ease(-0.1, 0.0, pl.x));
    out = vec4f(0.0, 0.0, 0.0, max(shade, trough)) + (1.0 - max(shade, trough)) * vec4f(floor_rgb * down, down);
  }
  if (pl.x > 0.0) {
    // Over the sea alone: the water that runs up the land is the flood's.
    let sea = liquid(pl, q, way, e);
    let l = vec4f(sea.rgb * sea.a, sea.a) * ease(0.0, 0.5, pl.sea);
    out = l + (1.0 - l.a) * out;
  }
  if (pl.x < 0.25 * CREST_RADII && pl.broke < RUN_S + 0.5 * DRAIN_S) {
    let s = spray(pl, vec2f(pl.a - pl.front, pl.b), e);
    out = s + (1.0 - s.a) * out;
  }
  return out;
}

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  pix_origin = waves.frame.xy;
  pix_local = waves.corner.xy + v.px * waves.frame.z;
  let e = waves.frame.z;
  var out = vec4f(0.0);
  // The oldest first, the newer over it: a wave coming in rides over the last one's sheet.
  for (var k = 0; k < rolled(i32(waves.corner.z)); k++) {
    let w = one_wave(pix_local, waves.at[k], waves.run[k], e);
    out = w + (1.0 - w.a) * out;
  }
  if (out.a <= 0.0) { return vec4f(0.0); }
  return vec4f(srgb(out.rgb / out.a) * out.a, out.a);
}
