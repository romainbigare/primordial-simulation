// What the program of the living bodies (members.wgsl) and that of the lying ones (lying.wgsl) share: which rows of the live
// row table hold an animal's sprite that shows, the quad of one such body on the target, and how what is seen of it lies over
// the picture, among the trees. The instances of both are the rows of that table (web/src/live-rows.ts), one body each; each
// program draws its own of them and leaves the rest without a quad.

// How much of the body of key `k` is drawn on its own, by its length on the screen (0: none: an empty row, a thrown tree,
// which thrown.wgsl draws, or the animals' sprites are not loaded).
fn body_single(k: Key) -> f32 {
  if (k.alpha <= 0.0 || k.ent < 0 || k.look > 0.0 || k.ent >= ANIMALS_N || herds.look.z < 0.5) { return 0.0; }
  return on_its_own(k.len, view_mpp());
}

// The quad of a body: its position, its pixel, and the light on it (the ground's, then how much of it shows).
struct BodyQuad { pos: vec4f, px: vec2f, light: vec4f }

// Corner `i` of the quad of a body, from its foot's place (m from the screen's corner: x, y), the box it fills, the ground it
// stands on and how much of it shows (`wet`): the rectangle its sprite and shadow fill, from its foot's pixel, and a pixel
// more on each side (the sprite's edge and the shadow's blur read a pixel past the box).
fn body_quad(i: u32, foot: vec2f, fill: Fill, ground: Tiled, wet: f32) -> BodyQuad {
  let at = foot * live_view.scale.x;
  let corner = vec2f(f32(i & 1u), f32(i >> 1u));
  let px = clamp(at + mix(fill.lo * live_view.scale.x - 1.0, fill.hi * live_view.scale.x + 1.0, corner), draw.rect.xy, draw.rect.xy + draw.rect.zw);
  let pos = vec4f(2.0 * px.x / draw.size.x - 1.0, (1.0 - 2.0 * px.y / draw.size.y) * draw.flip, 0.0, 1.0);
  return BodyQuad(pos, px, vec4f(light_on(ground.slope), wet));
}

// What `seen` of the body whose foot lies `foot_y` south of the screen's corner lays over the pixel `px` (`p` its place from
// that corner), under the light `light`.
fn body_over(seen: AnimalSeen, foot_y: f32, light: vec4f, p: vec2f, px: vec2f) -> vec4f {
  if (seen.a <= 0.0 && seen.shade <= 0.0) { return vec4f(0.0); }
  return hit_over(AnimalHit(foot_y, seen.rgb, seen.a * light.w, seen.shade * light.w, light.rgb), p, px);
}
