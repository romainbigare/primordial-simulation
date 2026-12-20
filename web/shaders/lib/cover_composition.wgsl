// Local groups follow the shared world anchors, but require real snow, ground, wind or cover at their callers.
const COMPOSE_WIND_MIN_M_S = 0.1;
const COMPOSE_WIND_STREAK_M = vec2f(70.0, 11.0);
const COMPOSE_THAW_ARC_M = 48.0;
const COMPOSE_FOREST_CLOSED = vec2f(0.25, 0.65);
const COMPOSE_FOREST_OPEN = vec2f(0.05, 0.4);
const COMPOSE_FOREST_LIGHT = 0.08;
// Dead woody mass, kg/m², gates light around a recorded opening.
const COMPOSE_FOREST_DEAD = vec2f(0.01, 0.2);
const COMPOSE_WIND_COVER = 0.30;

// Wind-parallel breaks are signed, so neighbouring streaks retain negative space.
fn composition_wind(a: LandscapeAnchor, at: vec2f, wind: vec2f, stream: i32) -> f32 {
  let group = landscape_family(a, LANDSCAPE_WIND);
  let speed = length(wind);
  if (group <= 0.0 || speed < COMPOSE_WIND_MIN_M_S) { return 0.0; }
  let way = wind / speed;
  let across = vec2f(-way.y, way.x);
  let point = vec2f(dot(at, way), dot(at, across)) / COMPOSE_WIND_STREAK_M;
  return group * noise_turned(point, stream);
}

// The real thaw line cuts these loose colonies into broken arcs, never into flowers on bare snow.
fn composition_thaw(a: LandscapeAnchor, at: vec2f, stream: i32) -> f32 {
  let group = landscape_family(a, LANDSCAPE_THAW);
  if (group <= 0.0) { return 1.0; }
  let thaw_patch = 0.5 + 0.5 * noise_turned(at / vec2f(COMPOSE_THAW_ARC_M), stream);
  return mix(1.0, 0.45 + 0.55 * thaw_patch, group);
}

// Only a local hole within actual surrounding woody closure can receive opening light.
fn composition_forest(a: LandscapeAnchor, canopy: f32, closed: f32) -> f32 {
  return landscape_family(a, LANDSCAPE_FOREST) * ease(COMPOSE_FOREST_CLOSED.x, COMPOSE_FOREST_CLOSED.y, closed)
    * (1.0 - ease(COMPOSE_FOREST_OPEN.x, COMPOSE_FOREST_OPEN.y, canopy));
}
