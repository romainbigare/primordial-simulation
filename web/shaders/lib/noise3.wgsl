// Noise in 3D (clouds: blast.wgsl, storm.wgsl): a word of a lattice point, value noise through it, and octaves of it.

// A random number of the point `i` (a lattice point) of stream `k`, -1..1 (`lowbias3`).
fn hash3(i: vec3i, k: i32) -> f32 { return f32(lowbias3(i, k)) * (2.0 / 4294967296.0) - 1.0; }

// Value noise in 3D at `p` (cells) of stream `k`, -1..1, quintic-eased.
fn noise3(p: vec3f, k: i32) -> f32 {
  let i = floor(p);
  let f = p - i;
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let c = vec3i(i);
  let x00 = mix(hash3(c, k), hash3(c + vec3i(1, 0, 0), k), u.x);
  let x10 = mix(hash3(c + vec3i(0, 1, 0), k), hash3(c + vec3i(1, 1, 0), k), u.x);
  let x01 = mix(hash3(c + vec3i(0, 0, 1), k), hash3(c + vec3i(1, 0, 1), k), u.x);
  let x11 = mix(hash3(c + vec3i(0, 1, 1), k), hash3(c + vec3i(1, 1, 1), k), u.x);
  return mix(mix(x00, x10, u.y), mix(x01, x11, u.y), u.z);
}

// `oct` octaves of it, each twice finer and half as strong, turned from the last: -0.7..0.7 about, never past
// `FBM3_MOST` (the octaves' shares add up to less).
const FBM3_MOST = 1.0;
const TURN3 = mat3x3f(0.8, 0.6, 0.0, -0.48, 0.64, 0.6, 0.36, -0.48, 0.8);
fn fbm3(p: vec3f, k: i32, oct: i32) -> f32 {
  var q = p;
  var s = 0.0;
  var a = 0.5;
  for (var i = 0; i < rolled(oct); i++) {
    s += a * noise3(q, k + i);
    q = TURN3 * q * 2.03 + vec3f(1.7, 9.2, 3.1);
    a *= 0.5;
  }
  return s;
}
