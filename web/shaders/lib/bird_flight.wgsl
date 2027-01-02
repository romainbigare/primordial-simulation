// World-space passages of small flocks. A passage and its projected shadows fit
// inside its cell, so the nearest cell suffices even across a plate boundary.
const FLOCK_CELL_M = 152.0; const FLOCK_OFFSET_M = 14.0;
const FLOCK_RUN_M = 29.0; const FLOCK_BEND_M = 4.0;
const FLOCK_CULL_M = 21.0;
const FLOCK_PERIOD_S = vec2f(14.0, 19.0); const FLOCK_PAUSE = 0.32;
const FLOCK_DENSITY = 0.61;
// Take two seed bits for four to seven birds on a passage.
const FLOCK_FIRST_BIRDS = 4;
const FLOCK_STREAM = 681;
// Wingspan, height above the surface and the wingbeat rate of each bird.
const BIRD_SPAN_M = vec2f(2.0, 3.1);
const BIRD_HEIGHT_M = vec2f(3.5, 5.0); const BIRD_BOB_M = 0.28;
const BIRD_HZ = vec2f(1.4, 2.3);
const BIRD_CULL_M = 2.4; const BIRD_MPX = vec2f(0.58, 1.20);
const BIRD_UMBER = vec3f(0.12, 0.155, 0.22);
const BIRD_PEARL = vec3f(1.0, 0.935, 0.76);
const BIRD_SHADOW = 0.28;
const BIRD_PENUMBRA_M = 0.12;

struct FlightLook { bird: vec4f, shadow: f32 }

// The fore-and-aft coordinate is x and the wings extend across y. In units of
// wingspan, the wing's shoulder curves forward and the feathers sweep back.
fn bird_shape(p: vec2f, flap: f32) -> vec2f {
  let reach = mix(0.27, 0.50, 1.0 - flap * flap);
  let feather = abs(p.y) / reach;
  let sweep = 0.045 + feather * (0.23 - 0.37 * feather) - 0.12 * flap * feather;
  let chord = 0.11 * max(0.0, 1.0 - feather * (0.58 + 0.42 * feather));
  let wing = max(abs(p.y) - reach, abs(p.x - sweep) - chord);
  let body = 0.072 * (length((p - vec2f(0.02, 0.0)) / vec2f(0.23, 0.072)) - 1.0);
  let tail = max(abs(p.x + 0.22) - 0.09, abs(p.y) - (0.025 - 0.19 * (p.x + 0.22)));
  return vec2f(min(wing, min(body, tail)), feather);
}

fn flock_flight(at: vec2f, metres: f32, seed: i32, seconds: f32) -> FlightLook {
  var look = FlightLook(vec4f(0.0), 0.0);
  let shown = 1.0 - ease(BIRD_MPX.x, BIRD_MPX.y, air_scale(metres));
  let cell = vec2i(floor(at / FLOCK_CELL_M));
  let tw = lowbias(cell, FLOCK_STREAM + seed);
  if (byte_of(tw, 0u) > FLOCK_DENSITY) { return look; }
  let period = mix(FLOCK_PERIOD_S.x, FLOCK_PERIOD_S.y, byte_of(tw, 1u));
  let clock = seconds / period + byte_of(tw, 2u);
  let phase = fract(clock);
  let travel = phase / (1.0 - FLOCK_PAUSE);
  let show = shown * ease(0.0, 0.11, travel) * (1.0 - ease(0.87, 1.0, travel));
  if (show <= 0.0) { return look; }

  let route = lowbias3(vec3i(cell, i32(floor(clock))), seed + FLOCK_STREAM + 1);
  let centre = (vec2f(cell) + 0.5) * FLOCK_CELL_M;
  let angle = 2.0 * PI * byte_of(route, 0u);
  let way = vec2f(cos(angle), sin(angle));
  let across = vec2f(-way.y, way.x);
  let offset = FLOCK_OFFSET_M * (2.0 * vec2f(byte_of(route, 1u), byte_of(route, 2u)) - 1.0);
  let bend = FLOCK_BEND_M * (2.0 * byte_of(route, 3u) - 1.0);
  let lead = centre + offset + way * ((2.0 * travel - 1.0) * FLOCK_RUN_M) + across * (sin(PI * travel) * bend);
  let shadow_ray = -LIGHT.xy / LIGHT.z;
  let shadow_lead = lead + shadow_ray * (0.5 * (BIRD_HEIGHT_M.x + BIRD_HEIGHT_M.y));
  let lead_delta = at - lead;
  let shadow_delta = at - shadow_lead;
  if (min(dot(lead_delta, lead_delta), dot(shadow_delta, shadow_delta)) > FLOCK_CULL_M * FLOCK_CULL_M) { return look; }

  // Land passages occur where the local climate can also drive the air layer.
  // Over the sea the moving water already supplies the redraws.
  let edge = min(centre, season.info.yz * season.info.w - centre);
  if (min(edge.x, edge.y) < 0.5 * FLOCK_CELL_M) { return look; }
  let q = centre / season.info.w;
  if (air_climate(q).w <= 0.0 && surface_sample(q, 3).y >= surface_info.y) { return look; }

  let forward = normalize(way + across * (PI * bend * cos(PI * travel) / (2.0 * FLOCK_RUN_M)));
  let side = vec2f(-forward.y, forward.x);
  let count = FLOCK_FIRST_BIRDS + i32((tw >> 24u) & 3u);
  for (var i = 0; i < count; i++) {
    let bird = lowbias3(vec3i(cell, i), seed + FLOCK_STREAM + 2);
    let rank = f32((i + 1) / 2);
    let hand = select(-1.0, 1.0, (i & 1) != 0);
    let flutter = byte_of(bird, 0u);
    let sprawl = vec2f(2.0 * byte_of(bird, 1u) - 1.0, sin(PI * (2.0 * travel + flutter)));
    let stagger = forward * (-2.5 * rank + 1.1 * sprawl.x) + side * (3.5 * rank * hand + 0.85 * sprawl.y);
    let v = at - lead - stagger;
    let altitude = mix(BIRD_HEIGHT_M.x, BIRD_HEIGHT_M.y, byte_of(bird, 2u)) + BIRD_BOB_M * sprawl.y;
    let shade = v - shadow_ray * altitude;
    let plumage_near = dot(v, v) < BIRD_CULL_M * BIRD_CULL_M;
    let shadow_near = dot(shade, shade) < BIRD_CULL_M * BIRD_CULL_M;
    if (!plumage_near && !shadow_near) { continue; }

    let stretch = mix(BIRD_SPAN_M.x, BIRD_SPAN_M.y, byte_of(bird, 3u));
    let rate = mix(BIRD_HZ.x, BIRD_HZ.y, flutter);
    let flap = sin(2.0 * PI * (fract(seconds * rate) + flutter));
    let axis = normalize(forward + side * (0.12 * sprawl.y));
    let cross = vec2f(-axis.y, axis.x);
    let soft = 0.55 * metres / stretch;
    if (plumage_near) {
      let shape = bird_shape(vec2f(dot(v, axis), dot(v, cross)) / stretch, flap);
      let alpha = show * (1.0 - smoothstep(-soft, soft, shape.x));
      if (alpha > look.bird.a) {
        // Light catches the leading feathers as the wings lift. Dark tips keep the silhouette.
        let crest = 1.0 - ease(0.54, 0.84, shape.y);
        let pearl = crest * mix(0.59, 0.88, flutter) * (1.0 + 0.12 * flap);
        look.bird = vec4f(mix(BIRD_UMBER, BIRD_PEARL, pearl), alpha);
      }
    }
    if (shadow_near) {
      let mark = bird_shape(vec2f(dot(shade, axis), dot(shade, cross)) / stretch, flap).x;
      let blurred = soft + BIRD_PENUMBRA_M / stretch;
      look.shadow = max(look.shadow, show * BIRD_SHADOW * (1.0 - smoothstep(-blurred, blurred, mark)));
    }
  }
  return look;
}
