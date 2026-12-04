// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl between.wgsl rock.wgsl hollows.wgsl gullies.wgsl relief.wgsl snag_sprites.wgsl sprites.wgsl heights.wgsl tex.wgsl plant.wgsl cast.wgsl lay.wgsl live_depth.wgsl trees_read.wgsl swarm.wgsl wander.wgsl animals.wgsl herd_marks.wgsl
// The animals over the live map (web/src/creatures.ts): the live layer's things drawn over the slow layer's picture at
// every frame (web/src/live-pass.ts), each at the place and in the pose the page's clock gives it (lib/herd_marks.wgsl).
// An animal stands among the trees as it did when the cover drew it among its marks: the picture's trees whose foot lies
// as far south as its own or farther hide it by their cover (lib/trees_read.wgsl), the shadows it casts merge with the
// deepest the plants cast there, and it covers the ground as the cover does (`ANIMAL_COVER`: the cover's strength where
// nothing stands, whole over a tree's picture). Colours are the screen's shares, 0..1, premultiplied.

// The animals over the pixel `v`, premultiplied, laid from the north in the order their feet lie, each hidden by the
// trees in front of it.
fn animals_over(v: Varying) -> vec4f {
  let p = (v.px - draw.rect.xy) * herds.corner.z;
  animals_decide(p, herds.corner.w);
  if (hits_n == 0) { return vec4f(0.0); }
  let trees = trees_at(v.px);
  var dst = vec4f(0.0);
  var shade = trees.shade;
  for (var k = 0; k < hits_n; k++) {
    let hit = hits[k];
    let seen = 1.0 - trees_hide(trees, hit.foot_y - p.y);
    shadow(&dst, &shade, hit.shade * seen);
    if (hit.a > 0.0) { over(&dst, hit.rgb * hit.lit, hit.a * seen); }
  }
  if (dst.a <= 0.0) { return vec4f(0.0); }
  let a = dst.a * mix(trees_read.look.x, 1.0, trees.cover);
  return vec4f(painted(srgb(dst.rgb / dst.a)), 1.0) * a;
}

@fragment fn fs(v: Varying) -> @location(0) vec4f { return animals_over(v); }
