// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl between.wgsl rock.wgsl hollows.wgsl gullies.wgsl relief.wgsl snag_sprites.wgsl sprites.wgsl heights.wgsl tex.wgsl plant.wgsl cast.wgsl lay.wgsl live_depth.wgsl trees_read.wgsl swarm.wgsl wander.wgsl animals.wgsl herd_ground.wgsl herd_way.wgsl herd_marks.wgsl herd_flock.wgsl herd_poses.wgsl herd_walks.wgsl body_marks.wgsl
// The bodies of the animals that edits killed (web/src/bodies.ts) over the live map, drawn as the animals are (animals.wgsl): each in
// its sprite lying dead, in the ground's light and its own shadow, hidden by the trees in front of it.

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let p = (v.px - draw.rect.xy) * herds.corner.z;
  bodies_decide(p, herds.corner.w);
  if (hits_n == 0) { return vec4f(0.0); }
  return hits_over(p, v.px);
}
