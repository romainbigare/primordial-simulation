// Drops resolve only near the ground. Use the same CSS zoom on every screen.
fn rain_visibility(mpp: f32) -> f32 { return 1.0 - ease(0.24, 0.58, mpp); }

// A drop crosses the last metre or two above one impact point, then breaks
// there. Keep the path, trail and splash in metres. A new shower chooses
// fresh landing sites in the same world, independent of the camera.
const RAIN_SPACING_M = vec2f(1.625, 3.875);
const RAIN_SHEAR = 0.38;
const RAIN_HIT_S = 0.15;
fn rain_drop(amount: f32, wind: vec2f, e: f32, wet: f32, seconds: f32, seed_id: i32) -> vec2f {
  if (amount <= 0.0) { return vec2f(0.0); }
  // Tall, staggered cells fit the full trajectory without looking up neighbours.
  let grid = mat2x2f(1.0 / RAIN_SPACING_M.x, RAIN_SHEAR / RAIN_SPACING_M.y, 0.0, 1.0 / RAIN_SPACING_M.y);
  let l = lat(grid, vec2f(0.0));
  let key = 3809 + seed_id;
  let seed = lowbias(l.i, key);
  let period = 0.55 + 0.20 * byte_of(seed, 0u);
  let count = seconds / period + byte_of(seed, 1u);
  let age = fract(count) * period;
  let bits = lowbias3(vec3i(l.i, i32(floor(count))), key + 109);
  let size = byte_of(bits, 0u);
  let fall = 0.31 + 0.083 * size;
  let weight = ease(0.0, 0.32, amount - 0.78 * byte_of(bits, 1u));
  if (weight <= 0.0 || age > fall + RAIN_HIT_S) { return vec2f(0.0); }

  let drift = clamp(wind, vec2f(-12.0), vec2f(12.0));
  let path = vec2f(0.042 * drift.x, 1.08 + 0.44 * size + 0.014 * drift.y);
  let jitter = vec2f(byte_of(bits, 2u), byte_of(bits, 3u)) - 0.5;
  let local = RAIN_SPACING_M * (l.f - 0.5) - vec2f(0.72, 1.24) * jitter;
  let p = vec2f(local.x, local.y - RAIN_SHEAR * local.x);
  let landing = 0.5 * path;
  let light = weight * (0.23 + 0.19 * size);
  if (age >= fall) {
    let u = (age - fall) / RAIN_HIT_S;
    let d = length((p - landing) * vec2f(1.0, 1.38));
    let radius = mix(0.065, 0.18, wet) * sqrt(u);
    let ring = 1.0 - ease(0.0, 0.014 + e * 0.83, abs(d - radius));
    let hit = light * ring * (1.0 - u) * (1.0 - ease(0.045, 0.21, e));
    return hit * vec2f(0.50 + 0.50 * wet, 0.46 * (1.0 - wet));
  }
  let u = age / fall;
  let relative = p - (u - 0.5) * path;
  let axis = normalize(path);
  let across = abs(dot(relative, vec2f(axis.y, -axis.x)));
  let behind = -dot(relative, axis);
  let trail = 0.16 + 0.23 * size;
  let line = (1.0 - ease(0.0, 0.015 + 0.88 * e, across))
    * ease(-0.58 * e, 0.015, behind) * (1.0 - ease(0.18 * trail, trail + 0.35 * e, behind));
  let resolved = min(1.0, 0.12 / e);
  return vec2f(light * resolved * line * ease(0.0, 0.19, u), 0.0);
}
