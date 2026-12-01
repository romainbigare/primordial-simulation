// The flood's water on the map (lib/flood.wgsl): the sheet a surge leaves standing over the land is drawn with the same
// water as the wave's torrent, at the pace of a slow current. It reads the photographs of the small waves and the
// debris through the map's detail strip (tex.wgsl), the debris as the sticks of the dark mud's photograph.

fn water_at(q: vec2f, side: f32, layer: i32, e: f32, way: mat2x2f) -> vec4f {
  if (!models_ready()) { return vec4f(0.5, 0.5, 0.5, 1.0); }
  let g = e / side;
  return textureSampleGrad(detail_tex, detail_sampler, way * q / side, WATER_FROM + layer, way * vec2f(g, 0.0), way * vec2f(0.0, g));
}
// The debris' flecks, as colours that `flood_body` reads back to light (its `pow(.., 2.2)` and gain 4).
fn surge_at(q: vec2f, side: f32, layer: i32, e: f32, way: mat2x2f) -> vec4f {
  if (!models_ready()) { return vec4f(0.1, 0.08, 0.05, 1.0); }
  let g = e / side;
  let c = photo(DARK_MUD_TEX, way * q / side, way * vec2f(g, 0.0), way * vec2f(0.0, g));
  return vec4f(pow(c * 0.25, vec3f(1.0 / 2.2)), 1.0);
}

// A standing sheet's water is `FLOOD_DIM` of a torrent's light (a torrent is drawn over the sun's glare on the sea), its
// features are this many m across (as a torrent's are by its radius), its current drifts the way
// `FLOOD_DRIFT` (a unit vector, east and south) at `FLOOD_STILL` of a torrent's speed, and the ground shows through it
// from none at `FLOOD_SHOWS_M.x` m of depth to none from `.y`.
const FLOOD_DIM = 0.85; const FLOOD_SCALE_M = 200.0; const FLOOD_DRIFT = vec2f(0.6, 0.8); const FLOOD_STILL = 0.12; const FLOOD_SHOWS_M = vec2f(0.04, 0.5);

// The water of a standing flood at spot `p`, over `water` as the lake's optics paint it over its bed: the flood's water
// where it is deep, the bed showing through it at its shallow margin, and its lines of foam.
fn flood_over_water(water: vec3f, p: Spot) -> vec3f {
  var pl: Torrent;
  pl.q = p.at; pl.x = 4.0; pl.radius = FLOOD_SCALE_M; pl.toward = FLOOD_DRIFT; pl.speed = FLOOD_STILL; pl.depth = 1.0; pl.wet = 0.0;
  let b = flood_body(pl, mat2x2f(1.0, 0.0, 0.0, 1.0), p.e);
  let rgb = mix(water, FLOOD_DIM * b.rgb, ease(FLOOD_SHOWS_M.x, FLOOD_SHOWS_M.y, p.depth));
  return flood_lines(rgb, p.at, p.depth, p.e, pl.speed, b.mats);
}
