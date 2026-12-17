// uses: draw.wgsl
// The cover's marks (web/src/plate-draw.ts `drawCover`: cover.wgsl draws them premultiplied into a picture of their own) laid over the plate's ground, by the blend that lays one over another
// (premultiplied: the marks plus what lies under them by what they leave): into the plate's colour, whose alpha, the far field's crowns' share the ground wrote, ends as the share the crowns of both cover
// (lib/season.wgsl); and into the first of the plate's water numbers (lib/motion.wgsl) as the marks' alpha `A` in its alpha, so what the light pass reads of the water there (`motion_read`) is scaled by what
// shows of it, `1 - A`. (A target the draw has none for takes nothing.)

@group(0) @binding(1) var picture: texture_2d<f32>;

struct Laid { @location(0) colour: vec4f, @location(1) motion: vec4f }
@fragment fn fs(v: Varying) -> Laid {
  let marks = textureLoad(picture, vec2i(v.px), 0);
  return Laid(marks, vec4f(0.0, 0.0, 0.0, marks.a));
}
