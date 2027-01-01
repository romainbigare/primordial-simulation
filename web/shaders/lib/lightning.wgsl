// A bolt's offset from its straight line at the share `t` of its length `l`, and the slope of that (stream `k`): the
// channel's jags, a few octaves of noise, none at its ends.
fn bolt_jag(t: f32, l: f32, k: i32, amp: f32) -> vec2f {
  var off = 0.0; var slope = 0.0; var a = amp * l; var f = 2.0;
  for (var i = 0; i < 4; i++) {
    let n = noise(vec2f(t * f, 7.7 * f32(i)), k + i);
    off += a * n.x; slope += a * n.y * f / l;
    a *= 0.52; f *= 2.5;
  }
  let env = min(1.0, 5.0 * min(t, 1.0 - t));
  return vec2f(off * env, slope * env);
}

// One channel from `A` to `B` (m, in the ground's frame) at `p`: its core's weight and its glow's, for a channel of
// core half-width `w`.
fn bolt_channel(p: vec2f, A: vec2f, B: vec2f, k: i32, w: f32, amp: f32) -> vec2f {
  let ab = B - A;
  let l = max(length(ab), 1e-3);
  let dir = ab / l;
  let rel = p - A;
  let along = dot(rel, dir);
  let t = clamp(along / l, 0.0, 1.0);
  let j = bolt_jag(t, l, k, amp);
  let beyond = max(abs(along - 0.5 * l) - 0.5 * l, 0.0);
  let d = length(vec2f(beyond, (dot(rel, vec2f(-dir.y, dir.x)) - j.x) / sqrt(1.0 + j.y * j.y)));
  return vec2f(exp(-d * d / (w * w)), exp(-d / (7.0 * w)));
}

// The main channel and three forks, seen in the map plane.
fn bolt_channels(p: vec2f, top: vec2f, strike: vec2f, seed: i32, w: f32) -> vec2f {
  let l = max(length(strike - top), 1e-3);
  let main = bolt_channel(p, top, strike, seed, w, 0.1);
  var light = main;
  // The branches: three forks off the channel, each running out and down.
  let dir = (strike - top) / max(l, 1e-3);
  let side = vec2f(-dir.y, dir.x);
  for (var i = 0; i < 3; i++) {
    let h = noise(vec2f(f32(i) * 3.3, 5.0), seed + 100).x * 0.5 + 0.5;
    let t0 = 0.18 + 0.2 * f32(i) + 0.12 * h;
    let j0 = bolt_jag(t0, l, seed, 0.1);
    let start = top + dir * t0 * l + side * j0.x;
    let turn = (select(-1.0, 1.0, (i + seed) % 2 == 0)) * (0.5 + 0.7 * h);
    let way = normalize(dir * cos(turn) + side * sin(turn) + vec2f(0.0, 0.25));
    let ch = bolt_channel(p, start, start + way * (0.3 + 0.12 * h) * l, seed + 7 * (i + 1), 0.55 * w, 0.2);
    light += 0.6 * ch;
  }
  return light;
}
