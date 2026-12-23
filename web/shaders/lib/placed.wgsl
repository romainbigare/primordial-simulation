// The quad of one thing that a vertex stage places on the target: each small thing in the air is its own quad, so a pixel
// pays only for the things that touch it. A thing that shows nothing is put outside the clip.

struct Placed { pos: vec4f, px: vec2f }

// The corner `i` (0..3, a triangle strip) of the quad from `lo` to `hi` (px from the target's top-left corner), a pixel
// wider on each side.
fn placed(i: u32, lo: vec2f, hi: vec2f) -> Placed {
  let corner = vec2f(f32(i & 1u), f32(i >> 1u));
  let px = mix(lo - 1.0, hi + 1.0, corner);
  return Placed(vec4f(2.0 * px.x / draw.size.x - 1.0, (1.0 - 2.0 * px.y / draw.size.y) * draw.flip, 0.0, 1.0), px);
}

// The position of a quad that is not drawn.
const NOWHERE = vec4f(0.0, 0.0, 2.0, 1.0);
