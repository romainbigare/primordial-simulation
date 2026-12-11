fn snow_texture(e: f32) -> vec3f {
  let r = mat2x2f(cos(WIND_TURN), sin(WIND_TURN), -sin(WIND_TURN), cos(WIND_TURN));
  let sun = normalize(LIGHT.xy);
  var slope = vec2f(0.0);
  if (!unseen(0.25 * DRIFT_M)) {
    let n = noise_l(lat(mat2x2f(1.0 / DRIFT_M, 0.0, 0.0, 2.5 / DRIFT_M) * r, vec2f(0.0)), 130);
    slope += SNOW_RELIEF * n.yz;
  }
  if (!unseen(0.25 * SASTRUGI_M)) {
    let n = noise_l(lat(mat2x2f(1.0 / SASTRUGI_M, 0.0, 0.0, 3.0 / SASTRUGI_M) * r, vec2f(3.0)), 131);
    slope += SASTRUGI * n.yz * shows_at(0.25 * SASTRUGI_M, e);
  }
  let lit = clamp(dot(slope, sun), -1.0, 1.0);
  var out = mix(vec3f(1.0), select(SNOW_SUN, SNOW_LEE, lit < 0.0), abs(lit));
  if (!unseen(SNOW_CRUST_M)) { out *= 1.0 + SNOW_CRUST * shows_at(SNOW_CRUST_M, e) * noise_l(lat_turned(SNOW_CRUST_M, vec2f(1.0)), 132).x; }
  if (!unseen(GLINT_M)) {
    let l = lat_axes(GLINT_M, vec2f(0.0));
    let x = lowbias(l.i, 133);
    if (f32(x & 65535u) / 65536.0 < GLINT_RARE) { out *= 1.0 + GLINT * shows_at(GLINT_M, e) * (1.0 - smoothstep(0.1, 0.35, length(l.f - 0.5))); }
  }
  out *= carpet(SNOW_CARPET, e);
  return out;
}

// Bare ground's filler: where it is cold or wet, mats of lichen and moss in patches `MAT_M` m across over up to
// `MATS` of it, grey-green and ochre (`LICHEN`, `MOSS_MAT`), in the mossy floor's photograph, their edges frayed; where it is
// warm and dry, in the same patches over up to `CRUSTS` of it, a thin crust of its own colour paler by `CRUST_PALE`
// (a crust of dried fines and salts reflects more than the loose ground under it: from memory), and on the floors of dry
// basins (`Spot.basin` under `SALT_BASIN.y`, none over `.x`, where the low plants do not cover it) a pale salt crust over
// `SALT_COVER` more (a pond that dries leaves its salts on its floor: Lowenstein and Hardie 1985); none under a fresh
// burn (`Spot.scar`: a fire burns the mats, and they come back as slowly as its scorch fades, over years). No plant is
// drawn here: the cover's own plants are the cover's. (Its dry tufts and stones are in its images.)
const MAT_M = 0.7; const MATS = 0.3; const CRUSTS = 0.25; const CRUST_PALE = 0.18; const SALT_COVER = 0.5; const SALT_BASIN = vec2f(0.3, 0.1);
const LICHEN = vec3f(0.36, 0.37, 0.31); const MOSS_MAT = vec3f(0.20, 0.24, 0.12); const LICHEN_OCHRE = vec3f(0.48, 0.38, 0.20);
const SALT_RGB = vec3f(0.52, 0.5, 0.45);
fn dry_filler(g0: vec3f, p: Spot, bare: f32) -> vec3f {
  let open = bare * (1.0 - min(p.canopy, 1.0)) * (1.0 - p.snow) * (1.0 - p.sand) * (1.0 - p.rock) * (1.0 - p.scar.x * p.scar.w);
  if (open <= 0.02) { return g0; }
  var g = g0;
  let cold = max(ease(280.0, 272.0, p.t), ease(0.4, 0.8, p.wet));
  let warm = (1.0 - cold) * ease(0.35, 0.1, p.wet);
  if ((cold > 0.0 || warm > 0.0) && !unseen(0.25 * MAT_M)) {
    let n = noise_l(lat_turned(MAT_M, vec2f(2.0)), 140);
    let frayed = n.x + 0.45 * noise_l(lat_turned(0.18 * MAT_M, vec2f(7.0)), 142).x;
    let seen = shows_at(0.25 * MAT_M, p.e) * open;
    if (cold > 0.0) {
      let m = 0.85 * smoothstep(0.05, 0.4, frayed + MATS * cold - 0.55) * seen;
      let kind = smoothstep(-0.3, 0.3, noise_l(lat_turned(3.0 * MAT_M, vec2f(5.0)), 141).x);
      let mat = mix(mix(LICHEN, MOSS_MAT, p.wet), LICHEN_OCHRE, 0.25 * kind) * photo_light(MOSSY_TEX, lat_axes(3.0, vec2f(0.0)).f, p.e / 3.0);
      g = mix(g, mat, m);
    }
    if (warm > 0.0) {
      let salt = ease(SALT_BASIN.x, SALT_BASIN.y, p.basin) * (1.0 - min(p.low, 1.0));
      let m = 0.85 * smoothstep(0.05, 0.4, frayed + CRUSTS * warm + SALT_COVER * salt - 0.55) * seen * warm;
      g = mix(g, mix(g * (1.0 + CRUST_PALE), SALT_RGB, salt), m);
    }
  }
  return g;
}
