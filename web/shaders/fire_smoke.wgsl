// uses: draw.wgsl ragged.wgsl water.wgsl fire.wgsl fire_burn.wgsl smoke.wgsl flame.wgsl fire_front.wgsl live_view.wgsl visibility.wgsl course.wgsl
// The smoke over the fires (web/src/flames.ts), drawn into the soft target (web/src/soft-target.ts) and laid over the
// map under the flames: the column rising over each fire line (lib/flame.wgsl `smoke_volume`) and the smoke drifting
// down the low wind far from the fires (the core's, fire.wgsl `FireAt.wind`). Where a flood's liquid has come, the
// column is steam and then none (lib/course.wgsl `quenched`). Colours are the screen's shares,
// premultiplied. `v.uv` is the screen's pixel of the point.

// The column of smoke over a fire line (lib/flame.wgsl `smoke_volume`) shows where it stands `PLUME_PX.x` to `PLUME_PX.y`
// pixels tall; farther, the plume drawn from afar stands in for it. The fires it rises from are read without the patches
// finer than `COLUMN_SMOOTH` of its height (in flame lengths, lib/flame.wgsl `SMOKE_Z`).
const PLUME_PX = vec2f(4.0, 12.0); const COLUMN_SMOOTH = 0.4;

// Smoke: its column of particles, g/m², and how far it came, worked out once a world frame (smoke.wgsl, read here
// through lib/smoke.wgsl `smoke_at`). Light passes the column by e^-(`EXTINCTION` × g/m²): biomass smoke takes 3.5 to
// 5 m² a gram (Reid and others 2005). The map draws it `SMOKE_EARTH` times as thick, so a fire's plume shows,
// and covers no more than `SMOKE_EARTH_MOST` of the map under it, so a fire shows through its own smoke. It shows from
// `SMOKE_NEAR_E` m a pixel on, fading in over a wide span of zoom, so the ground a fire left changes slowly as the map
// nears it, not from a veil to bare char within one step.
const EXTINCTION = 4.5; const SMOKE_EARTH = 2.0; const SMOKE_EARTH_MOST = 0.4;
const SMOKE_NEAR_E = vec2f(SMOKE_NEAR_M, 4.0);
// Smoke scatters light about evenly over colours: grey to white (`SMOKE_RGB`), dark brown-grey within `SMOKE_YOUNG_M` of
// the flames (`SMOKE_YOUNG_RGB`), where unburnt tar and soot darken it, and lit orange from below by the fire within
// `SMOKE_LIT_M` of it, by `SMOKE_LIT` of its light.
const SMOKE_YOUNG_RGB = vec3f(0.20, 0.18, 0.17); const SMOKE_YOUNG_M = 3000.0;
const SMOKE_LIT = 0.5; const SMOKE_LIT_M = 400.0;
// The smoke's texture: noise `SMOKE_TEXTURE_M` across, its billows `SMOKE_BILLOWS` times smaller, moving with the wind;
// it lies in plumes and billows with clear air between them, none where their sum falls under `SMOKE_GAPS.x`, all from
// `.y` (smoke from a fire rises in columns and drifts in streaks, not as an even fog).
const SMOKE_TEXTURE_M = 900.0; const SMOKE_BILLOWS = 3.0; const SMOKE_GAPS = vec2f(0.5, 1.6);
// Its texture is drawn out along the wind into streaks `SMOKE_STREAK` times as long as wide, and has a mottle `SMOKE_MOTTLE`
// times finer than its billows, `SMOKE_MOTTLE_SHARE` as strong: smoke seen from above lies in soft streaks, not blobs.
const SMOKE_COLUMN_MOST = 0.25; const SMOKE_DRIFT_S = 18.0;
const SMOKE_STREAK = 4.0; const SMOKE_MOTTLE = 4.0; const SMOKE_MOTTLE_SHARE = 0.25;

// The column of smoke over a fire line read as a column (`column`: without the patches finer than it is tall), the
// fire's flames `len` m long over a zone `depth` m deep, where it stands tall enough to show (`PLUME_PX`): premultiplied.
fn line_plume(at: vec2f, column: Line, len: f32, depth: f32, wind: vec2f, e: f32, time: f32) -> vec4f {
  let shows = ease(PLUME_PX.x * e, PLUME_PX.y * e, MAP_VIEW.y * SMOKE_Z.y * len);
  if (shows <= 0.0) { return vec4f(0.0); }
  return shows * smoke_volume(at, column, len, depth, wind, time);
}

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let px = view_mpp();
  // The metres a pixel of the soft target takes.
  let e = px * length(dpdx(v.uv));
  let at = view_world() + v.uv * px;
  let time = fire.air.x;
  let f = fire_at(at);
  // (The columns of smoke rise from the fires seen over their whole height.)
  let wide = COLUMN_SMOOTH * SMOKE_Z.y;
  let burn = burn_line(at, wide * longest_burn(), e, false);
  let b = burn.b;
  let rank = rank_line(at, f, wide * f.length, e);
  var plume = vec4f(0.0);
  if (abs(b.inside) < 1e8 && b.live > 0.0) {
    let len = b.length * (1.0 + FLARE_GAIN * b.flare);
    plume += line_plume(at, burn.line, len, max(flame_depth(len), b.band), f.wind, px, time);
  }
  if (f.flame > 0.0) {
    plume += line_plume(at, rank.line, f.length, flame_depth(f.length), f.wind, px, time) * front_share(at, f, e) * ease(0.0, FLAME_FADE, f.flame);
  }
  plume = quenched(plume, arrived(at));
  // The smoke over it all, far: its column's depth, drawn thicker (`SMOKE_EARTH`); its texture moves with the wind.
  let smoke_fade = ease(SMOKE_NEAR_E.x, SMOKE_NEAR_E.y, px);
  var a = 0.0;
  var under = vec4f(0.0);
  if (smoke_fade > 0.0) {
    let col = smoke_at(at);
    if (col.x != 0.0) {
      // Crossfade two short displacements. Long-lived smoke keeps moving downwind without
      // accumulating shear between neighbouring squares or rotating the world around its origin.
      let cycle = fract(time / SMOKE_DRIFT_S);
      let times = vec2f(cycle, fract(cycle + 0.5)) - 0.5;
      let offset = f.wind * SMOKE_DRIFT_S;
      let scale = vec2f(SMOKE_STREAK, 1.0) * SMOKE_TEXTURE_M;
      let first = (at - offset * times.x) / scale;
      let second = (at - offset * times.y) / scale;
      let blend = ease(0.0, 0.5, abs(times.x));
      let billow = mix(noise(first, 21).x, noise(second, 21).x, blend);
      let streaked = at / scale;
      let rough = 1.6 * ease(SMOKE_GAPS.x, SMOKE_GAPS.y, 0.55 + 0.6 * billow + 0.35 * noise(SMOKE_BILLOWS * streaked, 22).x + SMOKE_MOTTLE_SHARE * noise(SMOKE_BILLOWS * SMOKE_MOTTLE * streaked, 23).x);
      // (A thick column does not make the smoke a step at its texture's edge: its depth is held soft under `SMOKE_COLUMN_MOST`, g/m², so the texture's billows set how much shows.)
      let depth = SMOKE_COLUMN_MOST * (1.0 - exp(-col.x / SMOKE_COLUMN_MOST));
      let smoke = 1.0 - exp(-EXTINCTION * depth * SMOKE_EARTH * max(rough, 0.0));
      let tone = mix(mix(SMOKE_YOUNG_RGB, SMOKE_RGB, ease(0.0, SMOKE_YOUNG_M, col.y)), GLOW_RGB, SMOKE_LIT * exp(-col.y / SMOKE_LIT_M));
      // The smoke stands some hundreds of metres up: close to the ground the map draws what is under it, the smoke fading
      // out as a pixel takes from `SMOKE_NEAR_E.y` down to `SMOKE_NEAR_E.x` m. The plume of the flames is drawn over it, and under them.
      a = clamp(smoke, 0.0, SMOKE_EARTH_MOST) * smoke_fade;
      under = vec4f(tone * a, a);
    }
  }
  let combined = plume + (1.0 - plume.a) * under;
  return combined * (SMOKE_MAX / max(SMOKE_MAX, combined.a)) * draw.alpha;
}
