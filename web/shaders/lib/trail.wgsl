// The trails the animals' often-used ways wear into the ground (web/src/trail-book.ts, walk-trails.ts): the slow layer's mark,
// drawn with the plants. Where a trail runs the plants are trodden thin (the low plants of the field and of the marks, the litter
// under the crowns), and the ground shows bare and packed. A trail is as wide as the bodies that make it, its edge soft and broken
// by noise, its line wandering a little about the way the walk found, and its wear patchy along its length; it is drawn at least a
// pixel wide each side, as faint as it is thin. Points are in metres from the map's north-west corner.

// The trails of the place drawn (web/src/trail-book.ts `binds`: the segments that lie in the plate's own rectangle): the first vec4's x
// is how many; each then takes two: a segment's ends (west, north, east, south), and its half width, m, the share of its cover
// trampled away, its noise stream and the metres along its trail it starts at. `TRAIL_SEGS` of them are read at once.
struct Trails { segs: array<vec4f, 1 + 2 * TRAIL_SEGS> }
@group(0) @binding(43) var<uniform> trails: Trails;
// The line of a trail wanders `TRAIL_WANDER` of its half width either way, over `TRAIL_WANDER_M` half widths of its length (noise
// stream `TRAIL_NOISE`); its half width varies by `TRAIL_WIDTH_VARY` of itself over `TRAIL_WIDTH_M` half widths.
const TRAIL_WANDER = 1.6; const TRAIL_WANDER_M = 14.0; const TRAIL_WIDTH_VARY = 0.3; const TRAIL_WIDTH_M = 9.0; const TRAIL_NOISE = 301;
// The edge is the line where the distance from the trail's line is `TRAIL_EDGE` of its half width, moved by noise of
// `TRAIL_EDGE_ROUGH` of the half width over `TRAIL_EDGE_M` half widths, and eased over `TRAIL_EDGE_SOFT` of it either side: a
// trodden verge, not a painted line.
const TRAIL_EDGE = 1.0; const TRAIL_EDGE_ROUGH = 0.45; const TRAIL_EDGE_M = 1.6; const TRAIL_EDGE_SOFT = 0.35;
// The wear is patchy along a trail: where the noise (over `TRAIL_PATCH_M` half widths) falls under `TRAIL_PATCH_FROM` the wear thins
// to `TRAIL_PATCH_LEAST` of itself, as cover grows back between passes.
const TRAIL_PATCH_M = 22.0; const TRAIL_PATCH_FROM = -0.1; const TRAIL_PATCH_LEAST = 0.55;
// On a sward the tread has two parts: the core, where the plants are trodden away to bare packed soil (from `TRAIL_CORE.x` to
// `TRAIL_CORE.y` of the way in from the edge to the middle), and the verge, where they lie lodged, fading out about one body width past
// the edge (from `TRAIL_VERGE.x` to `TRAIL_VERGE.y` of that way; a negative way is outside the edge).
const TRAIL_CORE = vec2f(0.15, 0.55); const TRAIL_VERGE = vec2f(-1.0, 0.2);

// How much of the ground at `at` the trails have trodden, each 0..1, seen at `e` m a pixel: x, the tread as a whole; y, its core;
// z, its core and the lodged verge about it. The most of the trails in view, each as its line wanders and its edge breaks, and as
// strong as the share of its cover that its passes trample away.
fn trail_at(at: vec2f, e: f32) -> vec3f {
  let count = min(i32(trails.segs[0].x), TRAIL_SEGS);
  var best = vec3f(0.0);
  for (var k = 0; k < count; k++) {
    let a = trails.segs[1 + 2 * k];
    let b = trails.segs[2 + 2 * k];
    // A trail narrower than two pixels is drawn two pixels wide, as faint as it is thin; under a tenth of a pixel it is not drawn.
    let shows = ease(0.1 * e, 0.5 * e, b.x);
    if (shows <= 0.0) { continue; }
    let wide = max(b.x, e);
    let thin = min(b.x / e, 1.0);
    let seg = a.zw - a.xy;
    let len = max(length(seg), 1e-3);
    let way = seg / len;
    let rel = at - a.xy;
    let along = clamp(dot(rel, way), 0.0, len);
    let reach = (TRAIL_EDGE + TRAIL_EDGE_ROUGH + TRAIL_WANDER) * wide * 1.35;
    let across = dot(rel, vec2f(-way.y, way.x));
    if (abs(across) > reach + TRAIL_WANDER * wide || dot(rel, way) < -reach || dot(rel, way) > len + reach) { continue; }
    let metres = b.w + along;
    let hw = wide * (1.0 + TRAIL_WIDTH_VARY * noise(vec2f(metres / (TRAIL_WIDTH_M * wide), b.z), TRAIL_NOISE + 1).x);
    let off = across - TRAIL_WANDER * wide * noise(vec2f(metres / (TRAIL_WANDER_M * wide), b.z), TRAIL_NOISE).x;
    let rough = TRAIL_EDGE_ROUGH * noise(vec2f(metres, off) / (TRAIL_EDGE_M * wide) + vec2f(0.0, b.z), TRAIL_NOISE + 2).x;
    let inside = TRAIL_EDGE - abs(off) / max(hw, 1e-4) + rough;
    let worn = ease(-TRAIL_EDGE_SOFT, TRAIL_EDGE_SOFT, inside);
    let core = ease(TRAIL_CORE.x, TRAIL_CORE.y, inside);
    let verge = ease(TRAIL_VERGE.x, TRAIL_VERGE.y, inside);
    let patchy = mix(TRAIL_PATCH_LEAST, 1.0, ease(TRAIL_PATCH_FROM - 0.4, TRAIL_PATCH_FROM + 0.4, noise(vec2f(metres / (TRAIL_PATCH_M * wide), b.z), TRAIL_NOISE + 3).x));
    best = max(best, vec3f(worn, core, verge) * (patchy * b.y * shows * thin));
  }
  return best;
}
