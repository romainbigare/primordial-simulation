// The slow layer's depth as a thing of the live layer reads it (lib/live_depth.wgsl): the texture the picture's cover wrote
// it into, drawn at the picture's own pixels, and where that picture lies on the target the live layer is drawn on (px: x,
// y, width, height), with how strongly the live layer covers bare ground (the cover's, so a still animal looks as it did
// among the marks).
struct TreesRead {
  pic: vec4f,
  look: vec4f,
}
@group(0) @binding(19) var<uniform> trees_read: TreesRead;
@group(0) @binding(31) var trees_tex: texture_2d<f32>;

// The trees at the pixel `px` of the target.
fn trees_at(px: vec2f) -> Trees {
  let size = vec2f(textureDimensions(trees_tex));
  let at = clamp(vec2i(floor((px - trees_read.pic.xy) / trees_read.pic.zw * size)), vec2i(0), vec2i(size) - vec2i(1));
  return depth_unpacked(textureLoad(trees_tex, at, 0));
}

// How much of a thing whose foot lies `foot_m` m south of the pixel the trees hide: the cover of the trees whose foot
// is as far south or farther (cover.wgsl laid animals before the marks whose foot was as far south as theirs).
fn trees_hide(t: Trees, foot_m: f32) -> f32 { return select(0.0, t.cover, t.cover > 0.0 && t.foot_m >= foot_m); }
