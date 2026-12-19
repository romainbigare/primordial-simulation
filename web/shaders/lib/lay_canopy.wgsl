// How things are laid over a pixel one after another (cover.wgsl, members.wgsl): the colour so far, premultiplied, and
// the shadows on it.
// The ground's light at the foot of the mark being drawn as the screen shows it (mark_foot.wgsl `Foot`.shade, style.wgsl
// `dry_shade`), and the marks' shades laid on the pixel so far, premultiplied as their cover: the marks' colour on the
// screen is multiplied by their mean, as the ground's under them is (live_map.wgsl), so a wood keeps its shading as its
// crowns come in.
var<private> foot_shade: f32 = 1.0;
var<private> shade_laid: vec2f = vec2f(0.0);

// Paint colour rgb with coverage a over dst (premultiplied), with the shade of its foot (`foot_shade`).
fn over(dst: ptr<function, vec4f>, rgb: vec3f, a: f32) {
  *dst = vec4f(rgb * a, a) + *dst * (1.0 - a);
  shade_laid = vec2f(foot_shade * a, a) + shade_laid * (1.0 - a);
}

// A shadow `a` deep over dst, where the deepest laid on this pixel so far is `shade`: shadows on one spot do not add up,
// the ground in the shade of several plants is as dark as under the deepest one, as the field far away counts the
// ground under any shadow once (canopy.ts `Paint.shade`).
fn shadow(dst: ptr<function, vec4f>, shade: ptr<function, f32>, a: f32) {
  if (a <= *shade) { return; }

  *dst = vec4f((*dst).rgb * ((1.0 - a) / max(1.0 - *shade, 1e-6)), (*dst).a);
  *shade = a;
}

fn cover_aux(alpha: f32, depth: f32) -> vec4f { return vec4f(depth, 0.0, 0.0, 1.0); }
