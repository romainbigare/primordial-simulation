// Many small things drawn by how much of them a pixel can tell apart (animals now; people, boats and settlements later):
// each is drawn on its own where it is a pixel or two long, and not at all where it is less.

// The pixels a thing is long where it is drawn on its own: none of it under the first, all from the second.
const ONE_BY_ONE_PX = vec2f(0.6, 1.2);
// The share of a thing `size` m long that is drawn on its own where a pixel takes `e` m.
fn on_its_own(size: f32, e: f32) -> f32 { return ease(ONE_BY_ONE_PX.x * e, ONE_BY_ONE_PX.y * e, size); }
