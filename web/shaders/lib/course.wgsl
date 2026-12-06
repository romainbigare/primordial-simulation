// The box of terrain samples a flood's course is drawn over (web/src/flood-live.ts): where it lies and how the draw's
// pixels lie on the map.
struct Course {
  // The box's west and north edges, m from the map's corner, and a sample's side, m.
  place: vec4f,
  // The box's width and height, samples; the course time shown, s.
  size: vec4f,
  // The origin of the draw, m from the map's corner (a whole multiple of 1024), and the metres a pixel takes and a screen
  // pixel takes (field-window.ts `frameOf`).
  frame: vec4f,
  // The world's point under the first pixel, m from the origin.
  corner: vec4f,
  // How the flood is drawn: how strongly the trees' shade darkens it, and the share of its last frame that stands (the
  // hand-over to the map's own sheet, 1 while the course runs).
  look: vec4f,
}
@group(0) @binding(33) var<uniform> course: Course;
