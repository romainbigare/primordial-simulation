// uses: draw.wgsl rows.wgsl live_view.wgsl
// The lines of the live map (web/src/lines.ts), white, thin and soft: the paths, a pulse running along each, and the treks
// (web/src/treks.ts), each drawn only behind its head, which walks the line at one speed from the real time the trek set out, brightest at
// the head and fading away as the time since the head passed grows. One quad
// for each segment of a line, its row of numbers read from the lines' table (web/src/line-list.ts) by `textureLoad`: its two ends, the
// point before and the point after (m from the list's origin), its distance along its line at both ends, its line's length, its line's
// clock (a path's seed, a trek's start), how much it is used, when it was born and when it went, and its class plus one (a row of zeros is no segment). The vertex stage turns metres into pixels, so a pan or a zoom changes
// only the uniforms. A joint is a mitre: the two quads that meet there share one cutting line, so a joint is drawn once and is not brighter.

struct Lines {
  // The map square of the list's origin (x, y) and the metres into it (z, w).
  origin: vec4f,
  // The share of the treks and of the paths (the animal view's) and the metres a trek walks a second.
  look: vec4f,
  // A path's pulse: its tail (css px) and how often it comes (s, a divisor of `REAL_WRAP_S`), numbers of the page (web/src/lines.ts `PULSE_TAIL_PX`, `PULSE_PERIOD_S`).
  pulse: vec4f,
}
@group(0) @binding(1) var<uniform> lines: Lines;
@group(0) @binding(2) var lines_tex: texture_2d<f32>;

// The width of a line where it is half as strong, css px, and the width of its soft sides (the strength falls over it).
const PATH_PX = 2.0;
const SOFT_PX = 1.5;
// A pixel more on each side of the quad, css px, so the soft sides are never cut.
const EDGE_PX = 1.0;
// The strength of a line away from its pulse and at the pulse's most (1 is white at full cover): half low white, fading away as it
// goes (the owner's words). A line that is used is brighter by up to `USED_GAIN` times its strength.
const PATH_BASE = 0.07;
const PATH_PEAK = 0.5;
const USED_GAIN = 0.6;
// The pulse runs along a line at this many css px a second of real time, and comes again each `lines.pulse.y` s, so pulses stand `PATH_PULSE_PX_S` x that apart.
// It starts soft over `PULSE_FRONT_PX` and fades away behind its head over about `lines.pulse.x` px. The lines taper to nothing over `END_PX` at their ends.
const PATH_PULSE_PX_S = 40.0;
const PULSE_FRONT_PX = 14.0;
const END_PX = 12.0;
// A trek's line behind its head: its strength far behind and at the head (the glow of the head falls to 1/e over `TREK_TAIL_PX` css px),
// and the css px over which the line starts at the head (the head's icon stands there, signs.wgsl).
const TREK_BASE = 0.3;
const TREK_PEAK = 0.45;
const TREK_TAIL_PX = 48.0;
const TREK_FRONT_PX = 4.0;
// A mitre is cut where its length passes this many half widths (a turn sharper than about 120 degrees is shortened).
const MITRE_MOST = 2.0;
// Lengths under this (m) are no length.
const NO_LENGTH_M = 1e-9;

// The real seconds from `since` to the time now, the clock kept modulo `REAL_WRAP_S`.
fn clock_age(since: f32) -> f32 {
  let dt = view_now() - since;
  return dt - floor(dt / REAL_WRAP_S) * REAL_WRAP_S;
}

// How much of a line shows by its birth and its going (-1: none): in over `LINE_FADE_S` from its birth and out over it from its going, eased.
fn born_gone(born: f32, gone: f32) -> f32 {
  var x = 1.0;
  if (born >= 0.0) { x = min(x, clamp(clock_age(born) / LINE_FADE_S, 0.0, 1.0)); }
  if (gone >= 0.0) { x = min(x, 1.0 - clamp(clock_age(gone) / LINE_FADE_S, 0.0, 1.0)); }
  return x * x * (3.0 - 2.0 * x);
}

fn unit_or(v: vec2f, fallback: vec2f) -> vec2f {
  let l = length(v);
  return select(fallback, v / max(l, NO_LENGTH_M), l > NO_LENGTH_M);
}

// The offset of the joint at `c`, between the segment from `p` and the segment to `n`, as a vector to one side whose length is the
// mitre's over the half width (the corners of both segments lie at `c` plus or minus it times the half width). Both segments of a joint
// work it out from the same three points, so they cut along one line.
fn joint(p: vec2f, c: vec2f, n: vec2f) -> vec2f {
  let out_way = unit_or(n - c, vec2f(1.0, 0.0));
  let in_way = unit_or(c - p, out_way);
  let sum = in_way + out_way;
  let way = unit_or(sum, out_way);
  let side = vec2f(-way.y, way.x);
  return side / max(dot(way, out_way), 1.0 / MITRE_MOST);
}

struct LineVarying {
  @builtin(position) pos: vec4f,
  // The distance from the line's centre across (css px), the distance along the line, the line's length (css px) and the line's clock (a path's seed).
  @location(0) across: vec4f,
  // How much it is used, and how much of it shows (its class's share by its birth and going).
  @location(1) strength: vec2f,
  // A trek: the seconds since its head passed here (negative ahead of the head) and the css px the head walks a second; a path: 0, 0.
  @location(2) walk: vec2f,
}

fn texel_of(n: u32, k: i32) -> vec4f {
  return row_texel(lines_tex, n, k, LINE_TEXELS);
}

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> LineVarying {
  let ends = texel_of(n, 0);
  let around = texel_of(n, 1);
  let along = texel_of(n, 2);
  let kept = texel_of(n, 3);
  var v: LineVarying;
  v.pos = vec4f(2.0, 2.0, 2.0, 1.0);
  if (kept.w < 0.5) { return v; }
  let trek = kept.w < f32(LINE_TREK) + 1.5;
  let shown = select(lines.look.y, lines.look.x, trek) * born_gone(kept.y, kept.z);
  // (A trek's segment ahead of its head, or faded behind it, is not drawn.)
  let walked = clock_age(along.w);
  let ahead = trek && (walked * lines.look.z <= along.x || walked - along.y / lines.look.z >= TREK_FADE_S);
  if (shown <= 0.0 || ahead) { return v; }
  let b_end = (i & 1u) == 1u;
  let side = select(-1.0, 1.0, (i >> 1u) == 1u);
  let a = ends.xy;
  let b = ends.zw;
  let way = unit_or(b - a, vec2f(1.0, 0.0));
  let c = select(a, b, b_end);
  let off = select(joint(around.xy, a, b), joint(a, b, around.zw), b_end);
  let half_px = 0.5 * PATH_PX + 0.5 * SOFT_PX + EDGE_PX;
  let corner = to_screen(lines.origin.xy, lines.origin.zw) + c * live_view.scale.x + side * off * half_px * live_view.scale.y;
  let per_m = live_view.scale.x / live_view.scale.y;
  v.pos = vec4f(2.0 * corner.x / draw.size.x - 1.0, (1.0 - 2.0 * corner.y / draw.size.y) * draw.flip, 0.0, 1.0);
  let at = (mix(along.x, along.y, f32(b_end)) + dot(side * off * half_px / per_m, way)) * per_m;
  v.across = vec4f(side * half_px, at, along.z * per_m, along.w);
  v.strength = vec2f(kept.x, shown);
  v.walk = select(vec2f(0.0), vec2f(walked - at / per_m / lines.look.z, lines.look.z * per_m), trek);
  return v;
}

@fragment fn fs(v: LineVarying) -> @location(0) vec4f {
  let core = 0.5 * PATH_PX;
  let soft = 0.5 * SOFT_PX;
  let across = 1.0 - smoothstep(core - soft, core + soft, abs(v.across.x));
  let ends = smoothstep(0.0, END_PX, v.across.y) * smoothstep(0.0, END_PX, v.across.z - v.across.y);
  // The pulse is a train: it is `behind` px behind the head that stands ahead of this point, and its head runs on at `PATH_PULSE_PX_S`.
  let spacing = PATH_PULSE_PX_S * lines.pulse.y;
  let phase = view_now() / lines.pulse.y + v.across.w - v.across.y / spacing;
  let behind = fract(phase) * spacing;
  let pulse = smoothstep(0.0, PULSE_FRONT_PX, behind) * exp(-behind / lines.pulse.x);
  var along = PATH_BASE + PATH_PEAK * pulse;
  if (v.walk.y > 0.0) {
    let passed_px = v.walk.x * v.walk.y;
    let fresh = 1.0 - smoothstep(0.0, TREK_FADE_S, v.walk.x);
    along = smoothstep(0.0, TREK_FRONT_PX, passed_px) * fresh * (TREK_BASE + TREK_PEAK * exp(-passed_px / TREK_TAIL_PX));
  }
  let alpha = v.strength.y * across * ends * (1.0 + USED_GAIN * v.strength.x) * along;
  return vec4f(alpha, alpha, alpha, alpha);
}
