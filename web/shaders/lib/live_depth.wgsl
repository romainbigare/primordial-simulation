// The slow layer's depth, written beside its colour by the plant cover (cover.wgsl) and read by what lives over it
// (members.wgsl, fire_ground.wgsl, fire_flames.wgsl; web/src/live-pass.ts): at each pixel, of the trees' marks (the lattice of stands, whose
// marks the animals stand among: a plant of the lower lattices is always under an animal), the foot of the front-most
// one, how far south of the pixel it lies (m), how strongly the trees cover the pixel, and how deep the shadows of the
// plants lie there. A thing of the live layer is hidden by a tree whose foot lies as far south as its own or farther
// (the tree stands in front of it), by the trees' cover. Four bytes: the foot's distance as a 16-bit number over
// `DEPTH_REACH_M` (red high, green low), the shadow's depth (blue), the trees' cover (alpha).
const DEPTH_REACH_M = 128.0;
// Of the trees' marks on a pixel, a mark that covers it by this much stands solid: its foot decides over the feet of
// those that cover it less; one that covers it by less than `DEPTH_FAINT` does not count.
const DEPTH_SOLID = 0.5;
const DEPTH_FAINT = 0.02;

// The four bytes (as 0..1) for a front-most foot `foot_m` m south of the pixel, shadows `shade` deep and trees covering `cover`.
fn depth_packed(foot_m: f32, shade: f32, cover: f32) -> vec4f {
  let code = u32(clamp(foot_m / DEPTH_REACH_M, 0.0, 1.0) * 65535.0 + 0.5);
  return vec4f(f32(code >> 8u), f32(code & 255u), shade * 255.0, cover * 255.0) * (1.0 / 255.0);
}

// What the bytes `d` say (`depth_packed`): the foot's distance south of the pixel, m, the shadows' depth and the trees' cover.
struct Trees { foot_m: f32, shade: f32, cover: f32 }
fn depth_unpacked(d: vec4f) -> Trees {
  let b = vec4u(d * 255.0 + 0.5);
  return Trees(f32((b.x << 8u) | b.y) * (DEPTH_REACH_M / 65535.0), d.z, d.w);
}
