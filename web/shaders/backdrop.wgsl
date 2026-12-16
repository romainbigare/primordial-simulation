// uses: draw.wgsl
// What lies under the map: the open sea's colour, and the map's rectangle in grey while it is not yet drawn. Its alpha is no crowns' share (lib/season.wgsl).

struct Backdrop {
  // The background (display colour, 0..1); the map's rectangle, px: x, y, w, h.
  bg: vec4f, map: vec4f,
}
@group(0) @binding(1) var<uniform> backdrop: Backdrop;

const GREY = vec3f(0.533);

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let r = backdrop.map;
  let inside = v.px.x >= r.x && v.px.x < r.x + r.z && v.px.y >= r.y && v.px.y < r.y + r.w;
  return vec4f(select(backdrop.bg.rgb, GREY, inside), 0.0);
}
