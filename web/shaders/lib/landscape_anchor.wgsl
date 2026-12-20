// World-seeded group anchors. One jittered candidate per large cell keeps separate arrangements
// apart; their soft footprints leave open ground between them. No physical feature is created here.
const LANDSCAPE_CELL_M = 320.0;
const LANDSCAPE_JITTER = 0.15;
const LANDSCAPE_RADIUS_M = vec2f(55.0, 110.0);
const LANDSCAPE_EDGE = 0.35;
const LANDSCAPE_NEUTRAL = 0u; const LANDSCAPE_THAW = 1u; const LANDSCAPE_WIND = 2u;
const LANDSCAPE_FOREST = 3u; const LANDSCAPE_CLIFF = 4u; const LANDSCAPE_COVE = 5u;

// offset is in world metres from the chosen anchor; id is its lattice cell.
struct LandscapeAnchor { offset: vec2f, radius: f32, family: u32, strength: f32, id: vec2i }
fn landscape_anchor(at: vec2f, e: f32) -> LandscapeAnchor {
  let cell = vec2i(floor(at / LANDSCAPE_CELL_M));
  let seed = i32(lowbias_mix(u32(cover_look.look.y) ^ 0x594813u) & 0x3fffffffu);
  // Even at full jitter, a centre lies at least 112 m from its cell edge.
  // The 110 m footprint therefore fits entirely inside this cell.
  let h = lowbias(cell, seed);
  let jitter = (vec2f(f32(h & 1023u), f32((h >> 10u) & 1023u)) / 1023.0 * 2.0 - 1.0) * LANDSCAPE_JITTER;
  let offset = at - (vec2f(cell) + 0.5 + jitter) * LANDSCAPE_CELL_M;
  let bits = lowbias(cell, seed + 1);
  let radius = mix(LANDSCAPE_RADIUS_M.x, LANDSCAPE_RADIUS_M.y, f32(bits & 1023u) / 1023.0);
  let family = (bits >> 10u) % 6u;
  // Fade with the footprint before it falls below a pixel, and leave the outer ground untouched.
  let strength = (1.0 - smoothstep(1.0 - LANDSCAPE_EDGE, 1.0, length(offset) / radius)) * shows_at(2.0 * radius, e);
  return LandscapeAnchor(offset, radius, family, strength, cell);
}
fn landscape_family(a: LandscapeAnchor, family: u32) -> f32 {
  return select(0.0, a.strength, a.family == family);
}
