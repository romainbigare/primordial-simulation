// uses: draw.wgsl water.wgsl flame.wgsl noise3.wgsl shower.wgsl meteor_show.wgsl live_depth.wgsl live_view.wgsl trees_read.wgsl soft_cover.wgsl meteor_ground.wgsl
// The light of one landing of the Meteor shower (web/src/air-meteor.ts), over its disc: the flash at the strike and the
// glow of the struck ground. It lies over the shock's dust and the splash (they cover, it adds), under the clouds. A disc
// that shows nothing gets no quad.

// The flash: its light at the strike for e^-(t / `FLASH_S`), `FLASH_PEAK` at its middle, a glow `FLASH_RADII` crater radii
// wide (the bloom over the whole view is the Jolt's, jolt.ts).
const FLASH_S = 0.06; const FLASH_RADII = 1.2; const FLASH_PEAK = 2.5;
// The struck ground is hot from its landing: it glows out to `CRATER_GLOW_RADII` crater radii, brightest along cracks
// `GLOW_CRACK_RADII` wide, from white-yellow cooling in e^-(t / `GLOW_COOL_S`) s to a dull red it keeps till the stroke
// settles (the fire and burnt ground of the map then stand there), and fades with what the landing left.
const GLOW_COOL_S = 4.0; const GLOW_LEAST = 0.35; const GLOW_GAIN = 0.9; const GLOW_CRACK_RADII = 0.12;

// The flash's light at the strike of landing `k`, linear.
fn flash_of(l: Landing) -> f32 { return FLASH_PEAK * l.exposure * exp(-l.age / FLASH_S) * min(sqrt(l.rc / 300.0), 1.5) * select(1.0, 0.5, l.wet); }

fn ground_glow(p: vec2f, k: i32) -> vec3f {
  let l = landing_of(k);
  let rel = p - shower.hit[k].xy;
  if (l.wet || length(rel) >= CRATER_GLOW_RADII * l.rc) { return vec3f(0.0); }
  let crack = 1.0 - abs(noise3(vec3f(rel / (GLOW_CRACK_RADII * l.rc), 0.0), l.seed));
  let edge = 1.0 - ease(0.6 * CRATER_GLOW_RADII, CRATER_GLOW_RADII, length(rel) / l.rc);
  let heat = (GLOW_LEAST + (1.0 - GLOW_LEAST) * exp(-l.age / GLOW_COOL_S)) * edge;
  return flame_rgb(0.2 + 0.5 * heat) * GLOW_GAIN * heat * (0.3 + 0.7 * crack * crack * crack) * shower.state[k].y * l.exposure;
}

@vertex fn vs(@builtin(vertex_index) i: u32) -> Landed {
  let k = i32(pick.k.x);
  let l = landing_of(k);
  let hot = !l.wet && GLOW_GAIN * shower.state[k].y * l.exposure > LIGHT_UNSEEN;
  let flash = FLASH_RADII * log(max(flash_of(l) / LIGHT_UNSEEN, 1.0));
  let reach = l.rc * max(flash, select(0.0, CRATER_GLOW_RADII, hot));
  let corner = vec2f(f32(i & 1u), f32(i >> 1u)) * 2.0 - 1.0;
  let at = spot(shower.hit[k].xy + corner * reach);
  return Landed(at.pos, at.px);
}

@fragment fn fs(v: Landed) -> @location(0) vec4f {
  pix_origin = shower.frame.xy;
  pix_local = shower.corner.xy + v.px * shower.frame.z;
  let k = i32(pick.k.x);
  let l = landing_of(k);
  let d = length(pix_local - shower.hit[k].xy) / l.rc;
  let light = FLASH_RGB * flash_of(l) * exp(-d / FLASH_RADII);
  return grounded(v.px, Seen(light, vec4f(0.0)), ground_glow(pix_local, k));
}
