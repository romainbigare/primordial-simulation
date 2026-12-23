// uses: draw.wgsl water.wgsl flame.wgsl splash.wgsl noise3.wgsl shower.wgsl meteor_show.wgsl placed.wgsl live_depth.wgsl live_view.wgsl trees_read.wgsl soft_cover.wgsl meteor_ground.wgsl
// The splash of one landing in standing liquid of the Meteor shower (web/src/air-meteor.ts, lib/splash.wgsl): a quad
// over its crown, jet and steam, under the landing's flash and the clouds. Its rings of waves are the Tsunami's
// (wave.wgsl).

@vertex fn vs(@builtin(vertex_index) i: u32) -> Landed {
  let k = i32(pick.k.x);
  let l = landing_of(k);
  let box = splash_box(l.rc, l.age);
  if (box.x > box.z) { return Landed(NOWHERE, vec2f(0.0)); }
  let at = spot(shower.hit[k].xy + mix(box.xy, box.zw, vec2f(f32(i & 1u), f32(i >> 1u))));
  return Landed(at.pos, at.px);
}

@fragment fn fs(v: Landed) -> @location(0) vec4f {
  pix_origin = shower.frame.xy;
  pix_local = shower.corner.xy + v.px * shower.frame.z;
  let k = i32(pick.k.x);
  let l = landing_of(k);
  let w = splash(pix_local - shower.hit[k].xy, l.rc, l.age, l.seed, shower.frame.z, shower.frame.w);
  return grounded(v.px, w, vec3f(0.0));
}
