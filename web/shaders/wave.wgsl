// uses: draw.wgsl water.wgsl flood.wgsl torrent.wgsl
// Tsunami's waves over the map (web/src/brush-wave.ts, god-wave.ts), drawn on a canvas of their own over it while waves
// are under way. Each wave is a wall of liquid that rolls in from the open low ground toward the brush, seen from
// above: a long front, bowed forward in its middle and ragged, that casts a shadow and throws spray ahead of it. Behind
// the front the wall's face rises steeply to a crest and falls away in a long back, over which a train of lesser swells
// follows (an undular bore, Favre 1935), each a band of light and shade. The liquid is deep and dark where it is thick,
// green-lit where the sun shines through the thin lip, and reflects the sky and the sun in its small waves. The crest
// is breaking white water of real foam: bubbles lit by their own relief, thick and bright where they are packed,
// translucent over the liquid where they thin, and left behind the break in long streaks that the churning drags out
// and that fade into the liquid. Past the brush's centre the wave runs up the land, slows, turns to a sheet of turbid
// liquid whose foam turns tan, flecked with debris, and drains away. The foam, the small waves and the debris are the
// photographs of web/textures/water.png (ambientCG Foam001, CC0) and surge.png (ambientCG Foam003 and Poly Haven
// wood_chip_path, CC0; SOURCES.md), the foam's lace laid at several sizes so it shows its texture from far and near.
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
  // (Its fourth number: the sea's level, m.)
  sea: vec4f,
  // The height of each wave, m (0: not told).
  high: vec4f,
  // The ground window over the view (web/src/map.ts `groundWindow`): its west, north, width and height, m (width 0: none).
  fine: vec4f,
  // Of each wave, how far past where it breaks the core's run-up floods along its way, m (god-wave.ts `inland`).
  inland: vec4f,
  // The core's run-ups (`reach_tex`): the west and north edges of its first texel, m from the origin, a texel's side, m,
  // and whether there is one (0: none).
  reach: vec4f,
}
@group(0) @binding(2) var<uniform> waves: Waves;
// The sea over the world (red: 1 where it is the sea's, a ramp across a shore), laid over the world's square.
@group(0) @binding(6) var sea_tex: texture_2d<f32>;
// The ground's fine height (red, green), and the depth of the liquid standing on it (blue), over the window `waves.fine`
// (shaders/shore.wgsl).
@group(0) @binding(7) var fine_tex: texture_2d<f32>;
// (Green: the ground's rise over the sea, its square root over `RISE_MAX_M` of the page's mask.)
// The core's run-ups of the waves (web/src/god-wave.ts `RunUp`, wasm `run_up`): a texel a terrain sample, the level the
// surge stands at there over 0 m (red, m), and 1 where a run-up holds the sample (green). The one rule of how far the
// water runs up the land (handover.md 11.3): the wave's water stands at that level, and ends where it meets the ground.
@group(0) @binding(8) var reach_tex: texture_2d<f32>;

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
// breaks; then it runs up past it as far as the core's run-up floods (`Waves::inland`, and `RAGGED_RADII` more, so its
// ragged front never stops short of the core's edge), slowing over `RUN_S` s, and drains away over `DRAIN_S` s.
const RUN_S = 0.9; const DRAIN_S = 2.6;
// The face toward the shore takes this much less of the light, and steepens in the shallows; the foam's lines are bent
// by `TRAIL_BEND` radii; the shadow ahead of the wave shortens to `FAR_SHADOW` of its length seen from far (`FAR_E`).
const BACK_SLOPE = 0.2; const STEEPEN = 0.7; const FACE_SHADE = 0.55; const TRAIL_BEND = 0.22; const FAR_SHADOW = 0.3;
// Over the land the front picks up mud at once: its foam turns tan, and the gaps in it brown, over the first `MUDDY_S` s.
const MUDDY_S = 0.5;
// Past where it breaks a wave runs inland as far as the core's run-up floods (`Waves::inland`), and its water stands at
// the core's level (`reach_tex`): it is opaque where that is more than `DEEP_M` m over the ground, only its thin edge
// lets the ground show. The water's edge is broken by `EDGE_RAGGED` m (of height) in
// patches `EDGE_M` m across, the fingers it runs into the hollows, and by `EDGE_FAR_RAGGED` m in patches `EDGE_FAR_M` m across
// (a meander that shows from far; both even about the core's edge). Its fringe of froth lies `EDGE_FRINGE_M.x` m (of height) ahead
// of the water to `.y` m behind its edge, as bright and white as `EDGE_BORE_WHITE` of full where the front is still moving
// (the bore); the ground it wetted ahead is dark over `WET_AHEAD_M` m of height, `WET_AHEAD` of full.
const EDGE_FAR_M = vec3f(60.0, 240.0, 900.0); const EDGE_FAR_RAGGED = vec3f(0.15, 0.3, 0.6);
const EDGE_M = vec3f(0.8, 3.5, 14.0); const EDGE_RAGGED = vec3f(0.06, 0.12, 0.25);
const EDGE_FRINGE_M = vec2f(0.6, 2.5); const EDGE_BORE_WHITE = 0.8; const EDGE_BORE_RGB = vec3f(0.62, 0.6, 0.55);
const WET_AHEAD_M = 2.5; const WET_AHEAD = 0.55;
// The fringe's push varies along the edge over `PUSH_M` m; patches of foam `SCATTER_M` m across, `SCATTER` of full, lie
// behind it from `SCATTER_FROM_M` to `SCATTER_TO_M` m (of height) from its edge.
const PUSH_M = 60.0; const SCATTER_M = 28.0; const SCATTER = 0.55; const SCATTER_FROM_M = 2.0; const SCATTER_TO_M = 9.0;
const DEEP_M = 0.5;
// The ground a torrent wetted stays dark this long after it drained, s.
const WET_S = 1.0;
// The mist over the muddy front is this much as light: it is thrown up from mud.
const MUDDY_MIST = 0.3;
// A wave rises over its first `RISE_S` s; its front reaches `WIDTH_RADII` radii to each side of its way at the brush,
// wider far out by `WIDTH_FAR` of its distance, fading out from `ENDS.x` of that to `.y`; its sides trail by
// `BOW_RADII` radii; its front is ragged by `RAGGED_RADII` radii of noise `RAGGED_SIZE` radii across, and finer.
const RISE_S = 0.5; const WIDTH_RADII = 2.6; const WIDTH_FAR = 0.35; const ENDS = vec2f(0.45, 1.0); const BOW_RADII = 0.9;
// Over the land its front's fingers reach `FINGER_RADII` radii.
// The place the ground is read at is moved by `EDGE_WARP_PX` pixels and `EDGE_WARP_M` m, over noise `EDGE_WARP_CELL_PX` pixels
// across (and as many m).
const EDGE_WARP_PX = 5.0; const EDGE_WARP_M = 2.0; const EDGE_WARP_CELL_PX = 12.0;
const FINGER_RADII = 0.3; const RAGGED_RADII = 0.11; const RAGGED_SIZE = 0.4;
// Across the wave, radii from its front: its crest of breaking foam `CREST_RADII` deep; the spray and its mist
// `SPRAY_RADII` ahead; its shadow `SHADOW_RADII` ahead; its liquid fades out behind it from `FADE_RADII.x` to `.y`.
const CREST_RADII = 0.3; const SPRAY_RADII = 0.08; const SHADOW_RADII = 0.9;
// Before it breaks the wave draws the water down ahead of it: the sand it leaves bare in the shallows is `DRAWDOWN_RGB` over
// `DRAWDOWN_RADII` radii, `DRAWDOWN` of full.
const DRAWDOWN_RGB = vec3f(0.5, 0.42, 0.26); const DRAWDOWN_RADII = 0.5; const DRAWDOWN = 0.75;
const FADE_RADII = vec2f(1.6, 4.5);
// The wave's height over its width for its light: a wall this many times as high as it is deep, so its face is steep.
const STEEP = 1.6;
// The train of swells behind the crest: `TRAIN_SLOPE` the slope of the first, a wave `TRAIN_RADII` radii long, falling
// off over `TRAIN_FALL` radii, its crest lines bent by `TRAIN_BEND` of a wavelength over noise `TRAIN_BEND_RADII` radii
// across and its strength swung by `TRAIN_GROUPS` of that noise.
const TRAIN_SLOPE = 0.3; const TRAIN_RADII = 0.5; const TRAIN_FALL = 1.8; const TRAIN_BEND = 0.35; const TRAIN_BEND_RADII = 0.45;
const TRAIN_GROUPS = 0.5;
// Colours, linear: the deep liquid of the thick wall, the light through its thin lip, the turbid sheet on the land, foam
// in the sun, the tint foam takes in shade (the sky's), tan foam on the sheet, the brown of the gaps in it, and the mist.
const WALL_DEEP = vec3f(0.003, 0.026, 0.062); const LIP_RGB = vec3f(0.025, 0.2, 0.2);
const FOAM_RGB = vec3f(0.64, 0.66, 0.67); const FOAM_SHADE_RGB = vec3f(0.62, 0.78, 1.0);
const MIST_RGB = vec3f(0.78, 0.82, 0.84);
// How much each shows: the shadow's darkness, the mist's cover, the liquid's cover at its densest.
const SHADOW = 0.6; const MIST = 0.22; const BODY = 0.96;
// The finest wisps of the mist are this many m across, and a fifth of that.
const WISP_M = 8.0;
// A drop of the spray shows while it is under `DROP_PX.x` pixels across, and none from `.y`.
const DROP_PX = vec2f(3.0, 6.0);
// The crest's foam covers at least this share of it; the share of foam's light that reaches its gaps.
const CREST_SOLID = 0.55; const GAP_LIGHT = 0.4;
// The foam behind the crest: `WAKE_FRONT` of it right behind, falling off over `WAKE_RADII` radii, in streaks
// (`STREAK_CELLS`: radii along and across the streaks' noise), and long thin lines of
// `LINE_SHARE` of it reaching back `LINE_RADII` radii.
const WAKE_FRONT = 0.8; const WAKE_RADII = 0.4; const STREAK_CELLS = vec2f(1.6, 0.05);
const LINE_SHARE = 0.7; const LINE_RADII = 2.2; const LINE_CELLS = vec2f(2.5, 0.13);

// The window's texels the point `at` (m from the map's corner) lies among, the share of the way to the next, and whether it
// lies inside the window.
struct Fine { i: vec2i, f: vec2f, inside: bool, share: f32 }
fn fine_at(at: vec2f) -> Fine {
  let n = f32(textureDimensions(fine_tex).x);
  let q = (at - waves.fine.xy) / max(waves.fine.zw, vec2f(1e-3)) * n - 0.5;
  let i = vec2i(floor(q));
  let inside = waves.fine.z > 0.0 && all(q >= vec2f(0.0)) && all(q < vec2f(n - 1.0));
  // (Its share fades out over `FINE_BAND` texels at its edge, where the page's coarse squares take over: no seam shows.)
  let to_edge = min(min(q.x, q.y), min(n - 1.0 - q.x, n - 1.0 - q.y));
  return Fine(i, q - floor(q), inside, select(0.0, ease(0.0, FINE_BAND, to_edge), inside));
}
// The window's share fades out over this many texels at its edge.
const FINE_BAND = 24.0;
// The ground's height there, m, and the depth of the liquid standing on it, m (bilinear over the window's texels).
fn fine_ground(c: Fine) -> vec2f {
  var out = vec2f(0.0);
  for (var k = 0; k < 4; k++) {
    let o = vec2i(k & 1, k >> 1);
    let t = textureLoad(fine_tex, c.i + o, 0) * 255.0;
    let w = select(1.0 - c.f.x, c.f.x, o.x == 1) * select(1.0 - c.f.y, c.f.y, o.y == 1);
    let d = t.b / 255.0;
    out += w * vec2f((t.r * 256.0 + t.g) / 65535.0 * 4096.0 - 256.0, 64.0 * d * d);
  }
  return out;
}

// The share of the sea at the pixel `p` m from the origin (1 in the sea, 0 on the land; the open sea beyond the world's
// edge is the sea; with no mask, 0): from the ground window's liquid where it holds the pixel, else the page's coarse mask.
fn sea_at(p: vec2f) -> f32 {
  let c = fine_at(waves.frame.xy + p);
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
// `COARSE_SEA.x` to `.y` of its share: a coastal square is land, so the wave over it is the opaque torrent, not thin sea.
const COARSE_SEA = vec2f(0.8, 0.98);
// Liquid standing this deep (from `.x` to `.y` m) over the ground is the sea's: a puddle or a river is not.
const SEA_DEPTH_M = vec2f(0.5, 3.0);

// The ground's rise over the sea at the pixel `p` m from the origin, m (0 in the sea): from the ground window where it
// holds the pixel, else from the page's coarse squares (the green channel: a signed square root over `RISE_MAX_M`).
const RISE_MAX_M = 256.0;
fn ground_at(p: vec2f) -> f32 {
  let c = fine_at(waves.frame.xy + p);
  let fine = select(0.0, max(fine_ground(c).x - waves.sea.w, 0.0), c.share > 0.0);
  if (c.share >= 1.0) { return fine; }
  var coarse = 0.0;
  if (waves.sea.z >= 0.5) {
    let uv = (waves.frame.xy + p) * waves.sea.xy;
    let g = 2.0 * textureSampleLevel(sea_tex, water_sampler, clamp(uv, vec2f(0.0), vec2f(1.0)), 0.0).g - 1.0;
    coarse = max(RISE_MAX_M * sign(g) * g * g, 0.0);
  }
  return mix(coarse, fine, c.share);
}

// The level the core's run-ups stand at at the point `at` (m from the origin) over the sea's, m (bilinear over the
// samples they hold); where none holds it, the wave's height `high` over the sea and none over the land (`sea_at`).
fn reach_level(at: vec2f, high: f32) -> f32 {
  let none = high * sea_at(at) - 1.0;
  if (waves.reach.w < 0.5) { return none; }
  let n = vec2i(textureDimensions(reach_tex));
  let q = (at - waves.reach.xy) / waves.reach.z - 0.5;
  let i = vec2i(floor(q));
  let f = q - floor(q);
  var sum = 0.0;
  var held = 0.0;
  for (var k = 0; k < 4; k++) {
    let o = vec2i(k & 1, k >> 1);
    let j = i + o;
    if (any(j < vec2i(0)) || any(j >= n)) { continue; }
    let t = textureLoad(reach_tex, j, 0);
    let w = select(1.0 - f.x, f.x, o.x == 1) * select(1.0 - f.y, f.y, o.y == 1) * t.g;
    sum += w * (t.r - waves.sea.w);
    held += w;
  }
  return select(none, sum / max(held, 1e-6), held > 0.5);
}

// Where a pixel stands in a wave, in the wave's own frame.
struct Place {
  // Along the wave's way (toward the open low ground) and across it, m from where it breaks.
  a: f32, b: f32,
  // Radii behind the front (negative ahead of it), and the same without the front's fine rag.
  x: f32, x_body: f32,
  // How far the front has come, m, and since it broke, s (negative before).
  came: f32, broke: f32,
  // The wave's strength over its length, its share still standing, and how much it turned to a sheet on the land.
  strength: f32, drained: f32, ends: f32, muddy: f32, wet: f32,
  // How much of the shore's shallows lies under the pixel (0 on the land and in the deep sea, 1 in the shallows).
  shallow: f32,
  // How far the wave's water reaches over the real ground here, 0..1: where the ground has risen past what the wave's
  // height carries (and its run-up has lost to friction), none.
  reach: f32,
  // How far the water's surface stands over the ground here, m (negative: the ground is higher).
  margin: f32,
  radius: f32, age: f32, toward: vec2f, front: f32, ok: bool,
}

// The place of the pixel at `p` m from the origin in the wave (`ok` false where the wave does not reach it).
fn place(p: vec2f, at: vec4f, run: vec4f, high: f32, inland: f32) -> Place {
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
  // (It runs inland as far as the core's run-up floods.)
  let front = select(-(inland + RAGGED_RADII * radius) * (1.0 - exp(-broke / RUN_S)), start * (1.0 - age / travel), broke < 0.0);
  let power = ease(0.0, RISE_S, age) * select(exp(-broke / (RUN_S + DRAIN_S)), 1.0, broke < 0.0);
  let drained = select(1.0 - ease(0.3 * DRAIN_S, DRAIN_S + RUN_S, broke), 1.0, broke < 0.0);
  // (The ground a torrent wetted stays dark a while after it drained.)
  // (Only the land turns muddy and stays wet: the sea behind the wave stays sea.)
  let sea = sea_at(p);
  let wet = select(ease(0.0, MUDDY_S, broke) * (1.0 - ease(DRAIN_S + RUN_S, DRAIN_S + RUN_S + WET_S, broke)), 0.0, broke < 0.0) * (1.0 - sea);
  if (power * drained <= 0.002 && wet <= 0.002) { return out; }
  // The water stands at the core's level over the ground (`reach_level`), and stops where the ground is higher.
  let wp = waves.frame.xy + p;
  // (Where the ground climbs steeply (a cliff, a hill's foot) the contour that stops the water is a straight stretch whatever its
  // height does: the place it is read at is moved by noise, a few pixels, so the edge meanders there as water does.)
  let warp = (EDGE_WARP_PX * waves.frame.z + EDGE_WARP_M) * vec2f(noise(wp / (EDGE_WARP_CELL_PX * waves.frame.z + EDGE_WARP_M), NOISE_K + 80).x, noise(wp / (EDGE_WARP_CELL_PX * waves.frame.z + EDGE_WARP_M) + vec2f(7.3, 2.1), NOISE_K + 80).x);
  var rough = ground_at(p + warp);
  // (The edge is broken at every size the eye reaches: fingers of water run into the hollows, the finest a few centimetres.)
  for (var k = 0; k < rolled(3); k++) {
    let size = EDGE_M[k];
    rough += shows_at(0.5 * size, waves.frame.z) * EDGE_RAGGED[k] * noise(wp / size, NOISE_K + 51 + k).x;
  }
  // (Seen from far the ground is smooth and its contour a straight stretch; the water's edge meanders over the sizes between.)
  for (var k = 0; k < rolled(3); k++) {
    let size = EDGE_FAR_M[k];
    rough += shows_at(0.5 * size, waves.frame.z) * EDGE_FAR_RAGGED[k] * noise(wp / size, NOISE_K + 55 + k).x;
  }
  let margin = reach_level(p + warp, high) - rough;
  // (Once it broke, the land the core floods holds its water whatever the front's shape: the valleys it runs up beside
  // the front too, as it comes in over `RUN_S` s.)
  let held = (1.0 - sea) * ease(0.0, DEEP_M, margin) * select(0.0, ease(0.0, RUN_S, broke), broke >= 0.0);
  // Its front: bowed and ragged, moving with the wave (the noise slides along it as the wave comes in).
  let width = radius * (WIDTH_RADII + WIDTH_FAR * max(front, 0.0) / radius);
  let across = select(b / width, 0.0, ring);
  let n1 = noise(vec2f(b / (RAGGED_SIZE * radius), 0.35 * age), NOISE_K).x;
  let n2 = noise(vec2f(b / (0.1 * radius), 0.9 * age), NOISE_K + 1).x;
  let n3 = noise(vec2f(b / (0.025 * radius), 1.7 * age), NOISE_K + 5).x;
  let swept = front + BOW_RADII * radius * across * across + RAGGED_RADII * radius * n1;
  let ends = max(held, 1.0 - ease(ENDS.x, ENDS.y, abs(across) + 0.2 * n1 + 0.1 * noise(vec2f(a / (0.3 * radius), b / (0.3 * radius)), NOISE_K + 6).x));
  // (Once it runs up the land the front breaks into fingers, long and short, that run ahead where it is easy.)
  let fingers = FINGER_RADII * select(0.0, ease(0.0, MUDDY_S, broke), broke >= 0.0) * (0.6 * noise(vec2f(b / (0.5 * radius), 0.1 * age), NOISE_K + 70).x + 0.3 * noise(vec2f(b / (0.15 * radius), 0.2 * age), NOISE_K + 71).x + 0.15 * noise(vec2f(b / (0.05 * radius), 0.4 * age), NOISE_K + 72).x);
  let x = select((a - swept) / radius - RAGGED_RADII * (0.4 * n2 + 0.12 * n3) + fingers, max((a - swept) / radius, 0.5), held > 0.5);
  if (ends <= 0.0 || x < -SHADOW_RADII - 0.1 || x > FADE_RADII.y) { return out; }
  out.a = a; out.b = b; out.x = x; out.x_body = (a - swept) / radius;
  out.came = start - front; out.front = front; out.broke = broke;
  out.strength = power * ends; out.drained = drained; out.ends = ends; out.muddy = ease(0.0, MUDDY_S, broke) * (1.0 - sea); out.wet = wet;
  out.shallow = ease(0.3, 0.5, sea) * (1.0 - ease(0.5, 1.0, sea));
  out.margin = margin;
  out.reach = ease(0.0, DEEP_M, out.margin);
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
  let small = (0.45 + 0.9 * lip) * sea_slope(q, e, mat2x2f(1.0, 0.0, 0.0, 1.0));
  let n = normalize(vec3f(-(big + small), 1.0));
  let sun = clamp(dot(n, LIGHT) / LIGHT.z, 0.0, 1.6);
  // The liquid: dark and deep where thick, light through its lip, and the sky and the sun on its small waves; the face
  // toward the shore lies in its own shade, its back slope takes the sun.
  let face = 1.0 - FACE_SHADE * (1.0 + 0.4 * pl.shallow) * ease(0.0, 0.5 * CREST_RADII, pl.x_body) * (1.0 - ease(0.5 * CREST_RADII, 1.5 * CREST_RADII, pl.x_body));
  var rgb = mix(DEEP_WATER, WALL_DEEP, clamp(height, 0.0, 1.0)) * (0.55 + 0.45 * sun) * face + LIP_RGB * lip * (0.35 + 0.65 * ease(0.0, 1.2, sun)) + surface_seen(big + small, vec3f(0.0, 0.0, 1.0), 0.0);
  // Foam: all of the crest, ragged at its back; whitewater thinning behind it in streaks and long lines.
  let ahead = 1.0 - ease(0.5 * CREST_RADII, 1.5 * CREST_RADII, pl.x_body + 0.3 * CREST_RADII * noise(q / (0.08 * radius), NOISE_K + 13).x);
  let streaks = 0.3 + 1.1 * ease(-0.6, 0.7, noise(vec2f(q.x / (STREAK_CELLS.x * radius), q.y / (STREAK_CELLS.y * radius)), NOISE_K + 31).x);
  let wake = (WAKE_FRONT * exp(-(pl.x / WAKE_RADII) * (pl.x / WAKE_RADII)) * streaks + trail(q, pl.x, radius)) * pl.strength;
  let amount = clamp(max(0.9 * ahead * pl.strength, wake), 0.0, 0.985);
  let f = foam(q, amount, radius, e, way);
  // Each bubble's relief takes the light; the gaps between them lie in their own shade.
  let nf = normalize(vec3f(-(0.4 * big + f.slope), 1.0));
  let lit = clamp(dot(nf, LIGHT) / LIGHT.z, 0.0, 1.5);
  let foam_rgb = FOAM_RGB * mix(FOAM_SHADE_RGB, vec3f(1.0), ease(0.2, 1.1, lit)) * lit_share(lit) * f.light;
  let gap = mix(rgb, foam_rgb * GAP_LIGHT, 0.6);
  // (Thin foam lets the liquid show through; the thick crest hides it.)
  let opaque = mix(FOAM_THIN, 1.0, ease(0.2, 0.8, amount));
  rgb = mix(rgb, mix(gap, foam_rgb, f.cover), max(f.cover * opaque, CREST_SOLID * ahead * pl.strength));
  let cover = BODY * pl.strength * (1.0 - ease(FADE_RADII.x, FADE_RADII.y, pl.x)) * ease(0.0, 0.03, pl.x);
  return vec4f(rgb, cover);
}

// The foam that trails behind the break at `x` radii, over `q` m: long lines that bend, fork and fade, along the flow.
fn trail(q: vec2f, x: f32, radius: f32) -> f32 {
  // (The lines are bent by slow noise across the flow, and each is the zero of one of two noises that cross at a shallow
  // angle: where the two meet one line forks into two.)
  let bent = q + vec2f(0.0, TRAIL_BEND * radius * noise(vec2f(q.x / (0.9 * radius), q.y / (0.3 * radius)), NOISE_K + 35).x);
  let r1 = noise(vec2f(bent.x / (LINE_CELLS.x * radius), bent.y / (LINE_CELLS.y * radius)), NOISE_K + 32).x;
  let r2 = noise(vec2f((bent.x + 0.3 * bent.y) / (0.7 * LINE_CELLS.x * radius), bent.y / (1.7 * LINE_CELLS.y * radius)), NOISE_K + 36).x;
  let line = 1.0 - ease(0.04, 0.25, min(abs(r1), abs(r2) + 0.1));
  let some = ease(-0.5, 0.4, noise(vec2f(bent.x / (1.5 * radius), bent.y / (0.4 * radius)), NOISE_K + 34).x);
  return LINE_SHARE * some * line * exp(-x / LINE_RADII);
}

// The froth along the water's edge at `pl`: a lace of foam and debris a few steps wide, over the ground just ahead of the water
// and the thin water at its edge, white where the front still moves (the bore); premultiplied.
fn edge_fringe(pl: Place, wp: vec2f, q: vec2f, way: mat2x2f, e: f32) -> vec4f {
  // (Where the water pushes hard the fringe is wide, where it is still none: a push that comes and goes along the edge, and
  // patches of foam scattered behind it.)
  let moving = ease(0.0, 0.6, pl.broke) * (1.0 - ease(1.5, 3.5, pl.broke));
  let push = ease(-0.3, 0.6, noise(wp / PUSH_M, NOISE_K + 60).x + 0.5 * moving - 0.25);
  let ahead = EDGE_FRINGE_M.x * push;
  let behind = EDGE_FRINGE_M.y * push;
  let band = ease(-ahead, 0.0, pl.margin) * (1.0 - ease(0.3 * behind, behind, pl.margin)) * ease(0.0, 0.1, push);
  let scatter = ease(0.35, 0.8, noise(wp / SCATTER_M, NOISE_K + 61).x) * ease(0.0, 0.5, pl.margin) * (1.0 - ease(SCATTER_FROM_M, SCATTER_TO_M, pl.margin));
  let dense = max(band, SCATTER * scatter);
  if (dense <= 0.0) { return vec4f(0.0); }
  let f = foam(q, 0.92 * dense, pl.radius, e, way);
  let froth = mix(FLOOD_FOAM_RGB, EDGE_BORE_RGB, EDGE_BORE_WHITE * moving) * f.light;
  let a = f.cover * dense * pl.drained;
  return vec4f(froth * a, a);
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
  let speck = select(0.0, 1.0 - ease(0.05, 0.2, length(inside)), byte_of(w, 2u) < 0.08 * reach) * (1.0 - ease(DROP_PX.x * e, DROP_PX.y * e, 0.4 * drop));
  let haze = min(mist + 0.8 * speck * pl.strength, 0.95);
  return vec4f(MIST_RGB * mix(1.0, MUDDY_MIST, pl.muddy) * haze, haze);
}

// One wave over the pixel at `p` m from the origin, seen at `e` m a pixel: its colour in linear light, premultiplied,
// and its cover.
fn one_wave(p: vec2f, at: vec4f, run: vec4f, high: f32, inland: f32, e: f32) -> vec4f {
  let pl = place(p, at, run, high, inland);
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
    let down = select(DRAWDOWN * ease(-DRAWDOWN_RADII, 0.0, pl.x) * pl.shallow * pl.strength, 0.0, pl.broke >= 0.0);
    let reach = SHADOW_RADII * (1.0 - (1.0 - FAR_SHADOW) * ease(FAR_E.x, FAR_E.y, e));
    let shade = SHADOW * (1.0 + 0.4 * pl.shallow) * pl.strength * ease(-reach, 0.0, pl.x) * select(1.0, pl.drained, pl.broke > 0.0);
    let floor_rgb = DRAWDOWN_RGB * (0.6 + 0.4 * clamp(dot(normalize(vec3f(-0.2 * sea_slope(vec2f(pl.a, pl.b), e, mat2x2f(1.0, 0.0, 0.0, 1.0)), 1.0)), LIGHT) / LIGHT.z, 0.0, 1.5));
    out = vec4f(0.0, 0.0, 0.0, shade) + (1.0 - shade) * vec4f(floor_rgb * down, down);
  }
  if (pl.x > 0.0) {
    // The sea where the wave has not run up, the torrent where it has (`muddy`).
    var l = vec4f(0.0);
    if (pl.muddy < 1.0) { let sea = liquid(pl, q, way, e); l = vec4f(sea.rgb * sea.a, sea.a) * (1.0 - pl.muddy); }
    if (pl.muddy > 0.0) {
      var t: Torrent;
      t.q = q; t.x = pl.x; t.radius = pl.radius; t.toward = pl.toward; t.speed = 1.0;
      t.depth = pl.drained * pl.ends * ease(0.0, RISE_S, pl.age) * pl.reach; t.wet = pl.wet * pl.reach;
      let run = torrent(t, way, e);
      l += vec4f(run.rgb * run.a, run.a) * pl.muddy;
      let fringe = edge_fringe(pl, waves.frame.xy + p, q, way, e);
      l = fringe * pl.muddy + (1.0 - fringe.a * pl.muddy) * l;
      let wet = WET_AHEAD * ease(-WET_AHEAD_M, 0.0, pl.margin) * (1.0 - pl.reach) * pl.muddy * ease(0.0, RISE_S, pl.age);
      l += (1.0 - l.a) * vec4f(FLOOD_WET_RGB * wet, wet);
    }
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
    let w = one_wave(pix_local, waves.at[k], waves.run[k], waves.high[k], waves.inland[k], e);
    out = w + (1.0 - w.a) * out;
  }
  if (out.a <= 0.0) { return vec4f(0.0); }
  return vec4f(srgb(out.rgb / out.a) * out.a, out.a);
}
