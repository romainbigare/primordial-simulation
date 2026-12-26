// The marks of the small god tools as the page hands them in (web/src/blow-book.ts `binds`), and where a point lies about the path of one: a mark is all
// ground within half its width of its path. blows.wgsl draws what each does there.

// The marks of the place drawn (web/src/blow-book.ts `binds`: those that reach the plate's own rectangle): the first vec4's x is how many; each
// then takes four: where its axes begin as a whole multiple of 1024 m (west, north) and the rest of it, m (so a pixel's place from it is exact at any
// distance from the map's corner); its turn, age, length and width, m; its depth, m, its kind, its seed and how far from its path it changes the ground, m
// (web/src/blow-book.ts `reachM`); and the first of its places and how many it has. The places of the paths follow all marks: of each, where it lies in the
// mark's axes, m, how far along the whole path it lies, m, and 1 where a leg goes from it to the next place (0: the last of a run). Only a scrape has places.
struct Blows { segs: array<vec4f, 1 + 4 * BLOW_SEGS + BLOW_PLACES> }
@group(0) @binding(44) var<uniform> blows: Blows;

struct Blow { turn: f32, age: f32, len: f32, wid: f32, depth: f32, kind: i32, seed: f32, reach: f32 }
fn blow_count() -> i32 { return min(i32(blows.segs[0].x), BLOW_SEGS); }
fn blow_of(k: i32) -> Blow {
  let b = blows.segs[2 + 4 * k];
  let c = blows.segs[3 + 4 * k];
  return Blow(b.x, b.y, b.z, b.w, c.x, i32(c.y), c.z, c.w);
}
// The place of the point `origin` + `local` in the own axes of mark k (m along, m across, from where they begin).
fn blow_local(k: i32, origin: vec2f, local: vec2f, turn: f32) -> vec2f {
  let a = blows.segs[1 + 4 * k];
  let d = (origin - a.xy) + (local - a.zw);
  return vec2f(dot(d, vec2f(cos(turn), sin(turn))), dot(d, vec2f(-sin(turn), cos(turn))));
}

// The legs of a scrape's path nearest to the point drawn (`blow_reaches` finds them once for the point; all that is asked within a lump or a shadow of it reads them):
// where each begins and ends in the mark's axes, m, and how far along the path. `NO_LEG` lies out of any reach.
const NEAR_LEGS = 4; const NO_LEG = vec4f(1.0e6, 1.0e6, 1.0e6, 1.0e6);
var<private> near_leg: array<vec4f, NEAR_LEGS>;
var<private> near_along: array<vec2f, NEAR_LEGS>;
// The share of the leg `g` (its two ends) at which it is nearest to `l`, before it is held within it.
fn leg_share(l: vec2f, g: vec4f) -> f32 { let d = g.zw - g.xy; return dot(l - g.xy, d) / max(dot(d, d), 1.0e-6); }
// How far `l` lies from the leg `g`, m.
fn leg_far(l: vec2f, g: vec4f) -> f32 { return length(l - mix(g.xy, g.zw, clamp(leg_share(l, g), 0.0, 1.0))); }

// Whether mark k (`b`) changes the ground at `l` of its axes: `l` lies within its reach of its path. Of a scrape it finds the legs nearest to `l` (`near_leg`).
fn blow_reaches(k: i32, b: Blow, l: vec2f) -> bool {
  if (b.kind != MARK_SCRAPE) { return length(vec2f(max(abs(l.x) - 0.5 * (b.len - b.wid), 0.0), l.y)) <= b.reach; }
  var far = array<f32, NEAR_LEGS>();
  for (var i = 0; i < NEAR_LEGS; i++) { far[i] = 1.0e6; near_leg[i] = NO_LEG; near_along[i] = vec2f(0.0); }
  let places = blows.segs[4 + 4 * k].xy;
  let first = 1 + 4 * BLOW_SEGS + i32(places.x);
  for (var j = 0; j < rolled(BLOW_PLACES); j++) {
    if (j + 1 >= i32(places.y)) { break; }
    let p = blows.segs[first + j];
    if (p.w < 0.5) { continue; }
    let q = blows.segs[first + j + 1];
    var leg = vec4f(p.xy, q.xy);
    var along = vec2f(p.z, q.z);
    var d = leg_far(l, leg);
    // (It takes its place among the nearest, and what it puts out goes on down.)
    for (var i = 0; i < NEAR_LEGS; i++) {
      if (d >= far[i]) { continue; }
      let was = vec3f(far[i], near_along[i]);
      let was_leg = near_leg[i];
      far[i] = d; near_leg[i] = leg; near_along[i] = along;
      d = was.x; along = was.yz; leg = was_leg;
    }
  }
  return far[0] <= b.reach;
}

// Where `l` lies about a scrape's path: `along` it, m from its first place (below 0 behind it, past the whole length ahead of its end), and how far `across`, m, to the right of the way it went.
struct Way { along: f32, across: f32 }
fn way_of(l: vec2f, b: Blow) -> Way {
  var best = 1.0e6;
  var out = Way(0.0, 1.0e6);
  for (var i = 0; i < NEAR_LEGS; i++) {
    let g = near_leg[i];
    let t = leg_share(l, g);
    let held = clamp(t, 0.0, 1.0);
    let off = l - mix(g.xy, g.zw, held);
    let far = length(off);
    if (far >= best) { continue; }
    best = far;
    let way = g.zw - g.xy;
    var along = mix(near_along[i].x, near_along[i].y, held);
    // (Past an end of the path, not of a leg, the way goes straight on.)
    if ((t < 0.0 && along <= 0.0) || (t > 1.0 && along >= b.len - b.wid - 1.0e-3)) { along += (t - held) * length(way); }
    out = Way(along, select(-far, far, way.x * off.y - way.y * off.x >= 0.0));
  }
  return out;
}
