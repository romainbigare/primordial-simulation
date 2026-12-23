// What lies on the ground of a landing (meteor_shock, meteor_glow, meteor_splash.wgsl) is under the clouds: hidden behind
// the trees that stand on it, and covering no more than the clouds over it leave (`room_under`).
fn grounded(px: vec2f, seen: Seen, hot: vec3f) -> vec4f {
  let open = 1.0 - trees_hide(trees_at(px), 0.0);
  return shown(Seen(seen.light * open, seen.cover * open), hot * open, room_under(px, cover_most()));
}
