// uses: draw.wgsl
// The signs of the live map (web/src/signs.ts): over the map, an animal's icon with its members under it for a herd that is too small to
// see (a badge), the icon alone that walks a trek (a rider: one row for each straight leg of the trek's way, web/src/treks.ts), or a dashed ring about the range of a herd with its icon and members above it. One quad an
// instance, one draw: the instance's numbers are read from the signs' rows (web/src/sign-list.ts writes only the rows that change), their places are metres of the map and the vertex stage makes pixels of them, so a pan or a zoom costs the page nothing.
// A sign fades in over `SIGN_FADE_S` from its birth and out from its going, and moves to a new place over `SIGN_MOVE_S`, all from the page's
// real time (wrapped: every age is taken modulo `REAL_WRAP_S`). The kind chosen in the Animals panel takes its colour and a pulse, the others
// fade. Colours are the screen's shares, 0..1, premultiplied. Sizes are css px, taken from the sign's place, itself on a device pixel.

struct Signs {
  // The cell that holds the view's middle (x, y), and where its corner lies, css px from the map canvas's corner (z, w).
  view: vec4f,
  // The css px a square takes, the metres a square takes, the device px a css px, and the page's real time, s (wrapped).
  scale: vec4f,
  // The animal chosen (-1: none), the animals in the icons' sheet, the viewport's width and height, css px.
  look: vec4f,
  // The advance of each glyph, css px: 13 in four vec4s.
  advance: array<vec4f, 4>,
  // The glyph cell's width and height, css px, and how far inside its cell a glyph starts, css px.
  cell: vec4f,
  // The colour of each animal (animal number modulo six).
  colour: array<vec4f, 6>,
}
@group(0) @binding(1) var<uniform> signs: Signs;
// The signs: one row each, `SIGN_TEXELS` texels. Texel 0: the cell of the place (x, y) and the metres into it (z, w).
// Texel 1: the metres its old place lies from its place (x, y), the real time it began to move (z), the real time it began to go (w; -1: none).
// Texel 2: the radius of its ring, m, the glyphs of its members, `animal + 256 style`, and one (a row of zeros holds no sign). A sign is whole when it comes; only a sign left out fades (a layout comes in over the old).
// A rider is a leg of its trek's way: texel 1 holds the metres a second it walks (x, y), the real time the leg starts (z) and the real time the rider goes (w);
// texel 2 the seconds the leg lasts (below zero on the trek's last leg, where the rider stands on arriving) and the real time the trek set out (the rider comes in from it).
@group(0) @binding(2) var sign_data: texture_2d<f32>;
// The animals' icons: one cell of `SIGN_ICON_SIDE` texels each, side by side, in the baked order, with mip levels.
@group(0) @binding(3) var sign_icons: texture_2d<f32>;
@group(0) @binding(4) var sign_icons_sampler: sampler;
// The glyphs' words: one cell each, side by side; red the glyph, green the edge round it.
@group(0) @binding(5) var sign_glyphs: texture_2d<f32>;
@group(0) @binding(6) var sign_glyphs_sampler: sampler;

// A rider's icon, css px; a badge's icon is `SIGN_PX`.
const RIDER_PX = 16.0;
// A badge's icon is this opaque, and a sign of an animal not chosen keeps this share of its opacity where one is chosen.
const GHOST_ALPHA = 0.78;
const UNCHOSEN_ALPHA = 0.3;
// The edge of the icons and words: black this opaque.
const EDGE_ALPHA = 0.55;
// The space between an icon and its members, css px, and how high the members' words are.
const COUNT_GAP_PX = 6.0;
const COUNT_HIGH_PX = 14.0;
// A ring's dashes: this long on, this long off, css px; its line's width; and how far outside its range it stands.
const DASH_ON_PX = 5.0;
const DASH_OFF_PX = 4.0;
const RING_LINE_PX = 2.0;
const RING_OUT_PX = 4.0;
// The pulse of the kind chosen: its ring's line width, how far its ring swells and the opacity it starts at, and the seconds a pulse takes
// (it divides the real time's wrap).
const PULSE_LINE_PX = 3.0;
const PULSE_SWELL_PX = 12.0;
const PULSE_ALPHA = 0.9;
const PULSE_S = 1.6;
// The blur of the icon's edge, device px: the weight of the icon's own texel, and of the eight about it at each of two radii.
const SHADOW_RADII = vec2f(2.0, 4.0);
// The icon is read this many mip levels finer than its size asks, so a silhouette keeps its edge (the bilinear read of the level the size asks blurs it).
const ICON_SHARP_LODS = 1.0;
const SHADOW_WEIGHTS = vec3f(0.2, 0.06, 0.04);
// A quad holds the sign and its pulse and edges: this many css px beyond it each way.
const MARGIN_PX = 4.0;
const NO_SIGN = vec4f(0.0, 0.0, 2.0, 1.0);

struct Sign {
  @builtin(position) pos: vec4f,
  // The pixel from the sign's place, css px.
  @location(0) local: vec2f,
  // The animal, the style, how much of the sign shows, and the radius of its ring, css px.
  @location(1) @interpolate(flat) look: vec4f,
  // The glyphs of the members, as codes, and (second) the width the glyphs take, css px.
  @location(2) @interpolate(flat) glyphs: vec4f,
  @location(3) @interpolate(flat) width: f32,
}

fn sign_texel(n: u32, k: i32) -> vec4f {
  return textureLoad(sign_data, vec2i(k, i32(n)), 0);
}

// How long ago `at` was, s, as the page's real time `now` and it are wrapped: negative past half a wrap.
fn aged(now: f32, at: f32) -> f32 {
  let d = now - at;
  return d - REAL_WRAP_S * round(d / REAL_WRAP_S);
}

fn advance_of(code: u32) -> f32 { return signs.advance[code / 4u][code % 4u]; }

// The glyph codes packed in `packed` (the first is the lowest digit of base `SIGN_GLYPHS + 1`).
fn glyphs_of(packed: f32) -> vec4f {
  var n = u32(packed + 0.5);
  var out = vec4f(0.0);
  for (var k = 0; k < SIGN_GLYPHS_MOST; k++) {
    out[k] = f32(n % u32(SIGN_GLYPHS + 1));
    n = n / u32(SIGN_GLYPHS + 1);
  }
  return out;
}

// The width the glyphs take, css px.
fn glyphs_width(g: vec4f) -> f32 {
  var w = 0.0;
  for (var k = 0; k < SIGN_GLYPHS_MOST; k++) { if (g[k] < f32(SIGN_GLYPHS)) { w += advance_of(u32(g[k])); } }
  return w;
}

// Where the icon and the members' words lie from the sign's place, css px (the centre of each), and the side of the icon, by style.
fn icon_side(style: f32) -> f32 { return select(SIGN_PX, RIDER_PX, style == f32(SIGN_RIDER)); }
fn icon_at(style: f32, ring: f32) -> vec2f { return select(vec2f(0.0), vec2f(0.0, -(ring + SIGN_PX * 0.5)), style == f32(SIGN_RING)); }
fn words_at(style: f32, ring: f32) -> vec2f {
  return select(vec2f(0.0, SIGN_PX * 0.5 + COUNT_GAP_PX), vec2f(0.0, -(ring + SIGN_PX + COUNT_GAP_PX)), style == f32(SIGN_RING));
}

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> Sign {
  let a = sign_texel(n, 0);
  let b = sign_texel(n, 1);
  let c = sign_texel(n, 2);
  let now = signs.scale.w;
  var shows = 1.0;
  if (b.w >= 0.0) {
    let gone = aged(now, b.w);
    shows = shows * select(0.0, 1.0 - saturate(gone / SIGN_FADE_S), gone >= 0.0);
  }
  let animal = f32(i32(c.z + 0.5) % 256);
  let style = floor(c.z / 256.0 + 0.001);
  let rider = style == f32(SIGN_RIDER);
  var out: Sign;
  out.pos = NO_SIGN;
  if (c.w < 0.5) { return out; }
  // A rider is on its leg from the leg's start to its end (the last leg's end holds it there); it comes in from the time its trek set out.
  let leg = aged(now, b.z);
  let walked = clamp(leg, 0.0, abs(c.x));
  if (rider && (leg < 0.0 || (c.x > 0.0 && leg >= c.x))) { return out; }
  let moved = aged(now, select(b.z, c.y, rider));
  if (rider) { shows = shows * saturate(moved / SIGN_FADE_S); }
  if (shows <= 0.0 || animal < 0.0 || animal >= signs.look.y) { return out; }
  let share = select(1.0, smoothstep(0.0, 1.0, saturate(moved / SIGN_MOVE_S)), moved >= 0.0);
  let metres = select(a.zw + b.xy * (1.0 - share), a.zw + b.xy * walked, rider);
  let per_m = signs.scale.x / signs.scale.y;
  let at0 = signs.view.zw + (a.xy - signs.view.xy) * signs.scale.x + metres * per_m;
  let d = signs.scale.z;
  let at = round(at0 * d) / d;
  let ring = select(0.0, c.x * per_m + RING_OUT_PX, style == f32(SIGN_RING));
  let g = select(glyphs_of(c.y), vec4f(f32(SIGN_GLYPHS)), rider);
  let wide = glyphs_width(g);
  // The box the sign fills round its place: the icon (the pulse of a chosen kind swells past it), its words, and the ring.
  let reach = max(SIGN_PX * 0.5 + 3.0 + PULSE_SWELL_PX + MARGIN_PX, 0.5 * wide + MARGIN_PX);
  var lo = vec2f(-reach);
  var hi = vec2f(reach);
  if (style == f32(SIGN_BADGE)) { hi.y = SIGN_PX * 0.5 + COUNT_GAP_PX + COUNT_HIGH_PX * 0.5 + MARGIN_PX; }
  if (style == f32(SIGN_RING)) {
    let out_r = ring + 3.0 + PULSE_SWELL_PX + MARGIN_PX;
    lo = vec2f(-max(out_r, reach), -(ring + SIGN_PX + COUNT_GAP_PX + COUNT_HIGH_PX * 0.5 + MARGIN_PX));
    hi = vec2f(max(out_r, reach), out_r);
  }
  let box_lo = at + lo;
  let box_hi = at + hi;
  if (box_hi.x < 0.0 || box_hi.y < 0.0 || box_lo.x > signs.look.z || box_lo.y > signs.look.w) { return out; }
  let corner = vec2f(f32(i & 1u), f32(i >> 1u));
  let px = clamp(mix(box_lo, box_hi, corner), vec2f(0.0), signs.look.zw);
  out.pos = vec4f(2.0 * px.x * d / draw.size.x - 1.0, (1.0 - 2.0 * px.y * d / draw.size.y) * draw.flip, 0.0, 1.0);
  out.local = px - at;
  let kept = select(UNCHOSEN_ALPHA, 1.0, signs.look.x < 0.0 || signs.look.x == animal);
  out.look = vec4f(animal, style, shows * kept, ring);
  out.glyphs = g;
  out.width = wide;
  return out;
}

// `over` drawn over `under`, both premultiplied.
fn over(under: vec4f, top: vec4f) -> vec4f { return top + under * (1.0 - top.a); }

// The coverage of a line `half` css px each side of distance `dist` from its centre, over a device pixel.
fn line_cover(dist: f32, half: f32) -> f32 { return saturate((half - abs(dist)) * signs.scale.z + 0.5); }

// The share of animal `animal`'s icon at `uv` (0..1 over its cell), read at mip level `lod`; none outside the cell.
fn icon_alpha(uv: vec2f, animal: f32, lod: f32) -> f32 {
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { return 0.0; }
  let edge = 0.5 / f32(SIGN_ICON_SIDE);
  let u = (animal + clamp(uv.x, edge, 1.0 - edge)) / signs.look.y;
  return textureSampleLevel(sign_icons, sign_icons_sampler, vec2f(u, clamp(uv.y, edge, 1.0 - edge)), lod).a;
}

// The icon of `animal` in `tint`, with its soft dark edge, at `p` css px from the icon's centre, `side` css px a side.
fn icon_over(p: vec2f, animal: f32, side: f32, tint: vec3f) -> vec4f {
  let d = signs.scale.z;
  let uv = p / side + 0.5;
  let lod = max(log2(f32(SIGN_ICON_SIDE) / (side * d)) - ICON_SHARP_LODS, 0.0);
  let texel = 1.0 / (side * d);
  if (max(abs(p.x), abs(p.y)) > 0.5 * side + SHADOW_RADII.y / d + 1.0) { return vec4f(0.0); }
  var edge = SHADOW_WEIGHTS.x * icon_alpha(uv, animal, lod);
  for (var k = 0; k < 8; k++) {
    let t = 0.78539816 * f32(k);
    let dir = vec2f(cos(t), sin(t));
    edge += SHADOW_WEIGHTS.y * icon_alpha(uv + dir * SHADOW_RADII.x * texel, animal, lod);
    edge += SHADOW_WEIGHTS.z * icon_alpha(uv + dir * SHADOW_RADII.y * texel, animal, lod);
  }
  let shadow = vec4f(0.0, 0.0, 0.0, EDGE_ALPHA * GHOST_ALPHA * edge);
  let ink = GHOST_ALPHA * icon_alpha(uv, animal, lod);
  return over(shadow, vec4f(tint * ink, ink));
}

// The members' words at `p` css px from the middle of the words: white, with a dark edge.
fn words_over(p: vec2f, g: vec4f, wide: f32) -> vec4f {
  let d = signs.scale.z;
  var fill = 0.0;
  var edge = 0.0;
  var x = round(-0.5 * wide * d) / d;
  for (var k = 0; k < SIGN_GLYPHS_MOST; k++) {
    if (g[k] >= f32(SIGN_GLYPHS)) { continue; }
    let code = u32(g[k]);
    let adv = advance_of(code);
    let corner = vec2f(round((x - signs.cell.z) * d) / d, -0.5 * signs.cell.y);
    let uv = (p - corner) / signs.cell.xy;
    if (uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0) {
      let t = textureSampleLevel(sign_glyphs, sign_glyphs_sampler, vec2f((g[k] + uv.x) / f32(SIGN_GLYPHS), uv.y), 0.0);
      fill = max(fill, t.r);
      edge = max(edge, t.g);
    }
    x += adv;
  }
  let dark = EDGE_ALPHA * edge;
  return over(vec4f(0.0, 0.0, 0.0, dark), vec4f(vec3f(fill), fill));
}

@fragment fn fs(v: Sign) -> @location(0) vec4f {
  let animal = v.look.x;
  let style = v.look.y;
  let tint = signs.colour[u32(animal) % 6u].rgb;
  let chosen = signs.look.x == animal;
  let hue = select(vec3f(1.0), tint, chosen);
  let ring = v.look.w;
  let radius = length(v.local);
  let beat = fract(signs.scale.w / PULSE_S);
  var out = vec4f(0.0);
  if (style == f32(SIGN_RING)) {
    let line = line_cover(radius - ring, 0.5 * RING_LINE_PX);
    let turn = atan2(v.local.y, v.local.x);
    let along = select(turn, turn + 2.0 * PI, turn < 0.0) * ring;
    let at = along - (DASH_ON_PX + DASH_OFF_PX) * floor(along / (DASH_ON_PX + DASH_OFF_PX));
    let dash = saturate(min(at, DASH_ON_PX - at) * signs.scale.z + 0.5);
    out = over(out, vec4f(tint * line * dash, line * dash));
    if (chosen) {
      let swell = line_cover(radius - (ring + 3.0 + PULSE_SWELL_PX * beat), 0.5 * PULSE_LINE_PX) * (1.0 - beat) * PULSE_ALPHA;
      out = over(out, vec4f(tint * swell, swell));
    }
  } else if (chosen && style == f32(SIGN_BADGE)) {
    let swell = line_cover(radius - (SIGN_PX * 0.5 + 3.0 + PULSE_SWELL_PX * beat), 0.5 * PULSE_LINE_PX) * (1.0 - beat) * PULSE_ALPHA;
    out = over(out, vec4f(tint * swell, swell));
  }
  out = over(out, icon_over(v.local - icon_at(style, ring), animal, icon_side(style), hue));
  if (style != f32(SIGN_RIDER)) { out = over(out, words_over(v.local - words_at(style, ring), v.glyphs, v.width)); }
  return out * v.look.z;
}
