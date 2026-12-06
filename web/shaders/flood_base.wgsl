// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl between.wgsl rock.wgsl course.wgsl
// The ground under a flood's course (web/src/flood-live.ts): of each sample of its box, the height of the ground at its
// centre (rock.wgsl `coarse_height`: the coarsest tile's, as the standing sheet's level is made), drawn once for the box
// into a texture of one texel a sample, so the moving flood's draw reads one number a sample, not the tiles.
@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let at = course.place.xy + (floor(v.px) + 0.5) * course.place.z;
  return vec4f(coarse_height(at), 0.0, 0.0, 1.0);
}
