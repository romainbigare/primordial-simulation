// What the programs of Stomp and Flick share (blow_boot.wgsl, blow_soil.wgsl, blow_dust.wgsl, blow_leaves.wgsl and the
// shadows' blow_boot_shadow.wgsl, blow_soil_shadow.wgsl; drawn by web/src/air-blow.ts): the events (blow.ts), the draws' places and light, and how a thing is placed. Each program draws
// one kind of thing, each thing its own quad. All of it is made from noise and the boot's atlas, fixed to the world (its
// places in m), so nothing slides as the view moves. Light is the map's own (`LIGHT`, the sun in the north-west): a lump of
// earth is lit on its north-west side, a shadow falls to the south-east. The map's angled view draws a point z m above the
// ground `MAP_VIEW_K` z up the screen (the cosine of the camera's 35 degrees) and its shadow `SHADOW_RUN` z south and east.
// Colours of what covers are linear light, premultiplied; of the boot, the screen's (its atlas is baked lit).

struct Blow {
  // The origin of the draw, m from the map's corner (a whole multiple of 1024), the metres a pixel takes.
  frame: vec4f,
  // The world's point under the first pixel, m from the origin; how many boots and how many gusts show.
  corner: vec4f,
  // How many rains of soil show; what is aimed (0 none, 1 a boot, 2 a fingertip); how many poses the boot is baked in; (unused).
  more: vec4f,
  // The aim: its place, m from the origin, its size, m, and its turn (radians clockwise from east).
  aim: vec4f,
  // Of each boot: where its sole's middle is, m from the origin, its sole's length, m, its turn; its age, s, how long it falls,
  // how long it shows, and its number.
  boot: array<vec4f, BOOTS_MOST>,
  boot_time: array<vec4f, BOOTS_MOST>,
  // Of each gust, a leg of the fingertip's path: where it begins, m from the origin, its angle, the length swept, m; the fingertip's width, m, how far it throws,
  // m, its age, s, and its number; how long the fingertip took over it, s, and the share of its spray and leaves that shows (a short leg tears up less).
  gust: array<vec4f, GUSTS_MOST>,
  gust_b: array<vec4f, GUSTS_MOST>,
  gust_c: array<vec4f, GUSTS_MOST>,
  // Of each rain of soil: where, m from the origin, its half width and half length, m; its angle, how far it throws (0: it is thrown
  // out from the shape), its age and how long it shows, s; and its number.
  clod: array<vec4f, CLODS_MOST>,
  clod_b: array<vec4f, CLODS_MOST>,
  clod_c: array<vec4f, CLODS_MOST>,
  // Of each pose of the boot: its heading (degrees clockwise from north), where the sole's middle lies in it, px, whether the leg
  // runs off its top; and its box in the atlas, px.
  pose: array<vec4f, 4>,
  pose_box: array<vec4f, 4>,
  // The atlas's size, px, the metres a texel of it takes, and the length of the sole it is baked for, m.
  atlas: vec4f,
  // The clods' and the dust's atlas: its size, px, a cell's side, px and the px a clod's radius takes; the first row of the dust, px, and a puff's side, px.
  clay: vec4f,
  clay_b: vec4f,
  // How deep the lowest point of each clod lies under its middle, in radii: a variant's turns in a row.
  feet: array<vec4f, (CLOD_VARIANTS * CLOD_TUMBLES + 3) / 4>,
}
@group(0) @binding(2) var<uniform> blow: Blow;

const MAP_VIEW_K = 0.8192;
// A shadow is laid south and east by this many m for each m of height, on each axis (the sun 38 degrees up in the north-west).
const SHADOW_RUN = 0.905;
// The darkness of the shadow a thing casts on the ground where it is whole.
const SHADOW_DARK = 0.58;
const SUN_RGB = vec3f(1.0, 0.96, 0.9); const SKY_RGB = vec3f(0.55, 0.62, 0.75); const SKY_SHARE = 0.35;
// The most that what lies over the ground covers a pixel.
const COVER_MOST = 0.95;

fn lit(albedo: vec3f, n: vec3f) -> vec3f {
  let sun = clamp(dot(n, LIGHT) / LIGHT.z, 0.0, 2.6);
  return albedo * (SUN_RGB * sun * (1.0 - SKY_SHARE) + SKY_RGB * SKY_SHARE * (0.75 + 0.25 * n.z));
}

fn dir_of(a: f32) -> vec2f { return vec2f(cos(a), sin(a)); }
fn rot(v: vec2f, a: f32) -> vec2f { let c = cos(a); let s = sin(a); return vec2f(v.x * c - v.y * s, v.x * s + v.y * c); }
// `v` in the frame whose first axis points along `a`: along it, and across it (toward the right of the way, seen on the map).
fn frame_of(v: vec2f, a: f32) -> vec2f { let d = dir_of(a); return vec2f(dot(v, d), v.y * d.x - v.x * d.y); }

// A draw 0..1 of a thing `i` of the number `seed` and the stream `k`.
fn pick(seed: i32, i: i32, k: i32) -> f32 { return unit(vec2i(seed, i), k); }

// The place of the pixel `px` of the target, m from the draw's origin.
fn blow_at(px: vec2f) -> vec2f { return blow.corner.xy + px * blow.frame.z; }

// The quad of the box from `lo` to `hi`, m from the origin.
fn placed_m(i: u32, lo: vec2f, hi: vec2f) -> Placed { return placed(i, (lo - blow.corner.xy) / blow.frame.z, (hi - blow.corner.xy) / blow.frame.z); }

