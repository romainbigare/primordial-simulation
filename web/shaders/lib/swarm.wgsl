// Many small things drawn by how much of them a pixel can tell apart (animals now; people, boats and settlements later).
// Where a thing is a few pixels long it is drawn on its own; where it is less it melts into a soft patch of its swarm,
// whose strength is the share of the ground the swarm's things cover, so a herd keeps the same weight from near to far
// and no shape shows that the things themselves do not.

// The pixels a thing is long where it is drawn on its own: none of it under the first, all from the second.
const ONE_BY_ONE_PX = vec2f(1.2, 3.0);
// The share of a thing `size` m long that is drawn on its own where a pixel takes `e` m.
fn on_its_own(size: f32, e: f32) -> f32 { return ease(ONE_BY_ONE_PX.x * e, ONE_BY_ONE_PX.y * e, size); }

// The least spread of a soft patch, in pixels: a patch is never a sharper dot than a pixel's blur.
const PATCH_PX = 1.5;
// The share of the ground a swarm of `n` things each covering `area` m² covers at `d` m from its middle, when it is
// spread over a round patch whose spread is `sigma` m and as wide as one blur of a pixel `e` m at least (a normal
// patch, whose total is `n` times `area`: the weight is the same at any e).
fn patch_cover(d: vec2f, sigma: f32, n: f32, area: f32, e: f32) -> f32 {
  let s = max(sigma, PATCH_PX * e);
  return n * area * exp(-0.5 * dot(d, d) / (s * s)) / (6.2831853 * s * s);
}
