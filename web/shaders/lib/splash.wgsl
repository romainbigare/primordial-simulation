// A meteor's strike in standing liquid (meteor.wgsl, the Meteor shower over the map): the crown of spray it throws up,
// the jet from the middle and its steam. Its rings of waves are the Tsunami's (wave.wgsl, god-wave.ts `WaveRun.ring`).

// A landing in liquid at `p` (`rel` from it), crater radius `rc`, `age` s old: the crown of spray, the jet, the steam.
// The crown: thrown out to this many crater radii over e^-(t / `CROWN_S`), as high as this many radii at most, falling
// back by `CROWN_FALL_S` s.
const CROWN_RADII = vec2f(0.5, 0.9); const CROWN_S = 0.45; const CROWN_HIGH = 2.4; const CROWN_FALL_S = 2.6;
// The jet from the middle as the cavity closes: from `JET_S.x` s to `.y`, as high as this many radii.
const JET_S = vec2f(1.4, 4.0); const JET_HIGH = 3.2;
fn splash(rel: vec2f, rc: f32, age: f32, seed: i32, e: f32, time: f32) -> Seen {
  var out = Seen(vec3f(0.0), vec4f(0.0));
  let d = length(rel) / rc;
  // The crown: a curtain of spray standing on a ring, flaring out as it rises, its top torn into jets; seen at a few
  // heights (the angled view draws each higher one farther up the screen).
  let cr = CROWN_RADII.x + CROWN_RADII.y * (1.0 - exp(-age / CROWN_S));
  let ch = CROWN_HIGH * ease(0.0, 0.5, age) * (1.0 - ease(0.6, CROWN_FALL_S, age));
  var crown = 0.0;
  var shade = 0.0;
  if (ch > 0.01) {
    for (var i = 0; i < rolled(6); i++) {
      let z = ch * (f32(i) + 0.5) / 6.0;
      let at = rel / rc + vec2f(0.0, MAP_VIEW.y * z);
      let rz = cr * (1.0 + 0.3 * z / CROWN_HIGH);
      let ang = atan2(at.y, at.x);
      let jets = noise(vec2f(ang * 5.0, 0.0), NOISE_K + 90 + seed % 8).x;
      let top = ch * (0.75 + 0.35 * jets);
      let band = exp(-pow((length(at) - rz) / (0.07 + 0.05 * z), 2.0)) * (1.0 - ease(0.7 * top, top, z));
      let wall = band * (0.6 + 0.4 * noise(vec2f(ang * 18.0, z * 4.0 - 2.0 * age), NOISE_K + 91).x);
      if (wall > crown) { crown = wall; shade = dot(normalize(at + vec2f(1e-3)), -LIGHT.xy / length(LIGHT.xy)); }
    }
  }
  // The jet: a column rising from the middle and falling back.
  let jt = (age - JET_S.x) / (JET_S.y - JET_S.x);
  var jet = 0.0;
  if (jt > 0.0 && jt < 1.0) {
    let jh = JET_HIGH * 4.0 * jt * (1.0 - jt);
    let z = -rel.y / (MAP_VIEW.y * rc);
    let w = 0.12 + 0.08 * z;
    jet = exp(-pow(rel.x / (rc * w), 2.0)) * ease(-0.1, 0.1, z) * (1.0 - ease(0.8 * jh, jh, z + 0.15 * noise(vec2f(rel.x / (0.1 * rc), time), NOISE_K + 92).x));
  }
  let spray = clamp(max(crown, jet), 0.0, 1.0);
  if (spray > 0.002) {
    let a = 0.92 * spray;
    let n = normalize(vec3f(-shade * 0.6 * LIGHT.xy / length(LIGHT.xy), 0.7));
    out.cover = over(vec4f(lit(SPRAY_RGB, n) * a, a), out.cover);
  }
  // The steam: billows rising from the strike, leaning with the wind, lit on their sunward side.
  let near = clamp(shower.wind.z / (NEAR_RADII * rc), 0.0, 1.0);
  let clock = age * mix(2.5, 1.0, near);
  let rise = rc * 2.6 * (1.0 - exp(-clock / 3.0));
  let mid = vec2f(0.0, -MAP_VIEW.y * rise) + shower.wind.xy * clock;
  let rs = rc * (0.5 + 0.6 * (1.0 - exp(-clock / 1.2)) + 0.04 * clock);
  let q = (rel - mid) / rs;
  let cell = 0.35 * rs;
  let n = fbm(q * (1.0 - 0.1 * clock) * (rs / cell) + vec2f(0.0, 0.2 * clock), NOISE_K + 40 + seed % 16, octaves_of(cell, e));
  let body = 1.0 - length(q) + 0.4 * n.x;
  let dens = ease(0.0, 0.6, body) * ease(0.2, 1.2, clock) * (1.0 - ease(0.3 * CLOUD_S, CLOUD_S, clock));
  if (dens > 0.0) {
    let a = 0.85 * dens * mix(NEAR_COVER, 1.0, near);
    out.cover = over(vec4f(lit(STEAM_RGB, dome_normal(q, n.yz * (rs / cell), 0.15)) * a, a), out.cover);
  }
  return out;
}
