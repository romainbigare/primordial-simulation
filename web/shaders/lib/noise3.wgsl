// Noise in 3D (clouds: blast.wgsl, storm.wgsl): a word of a lattice point, value noise through it, and octaves of it.

// A word of the point `i` (a lattice point) of stream `k`, -1..1 (Jarzynski and Olano 2020, `lowbias`-like mix).
fn hash3(i: vec3i, k: i32) -> f32 {
  var h = bitcast<u32>(i.x) * 0x8da6b343u ^ bitcast<u32>(i.y) * 0xd8163841u ^ bitcast<u32>(i.z) * 0xcb1ab31fu ^ bitcast<u32>(k) * 0x9e3779b9u;
  h ^= h >> 16u; h *= 0x7feb352du; h ^= h >> 15u; h *= 0x846ca68bu; h ^= h >> 16u;
  return f32(h) * (2.0 / 4294967296.0) - 1.0;
}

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

// `oct` octaves of it, each twice finer and half as strong, turned from the last: -0.7..0.7 about.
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
