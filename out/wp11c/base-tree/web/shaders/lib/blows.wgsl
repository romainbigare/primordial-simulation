// The marks the small god tools leave on the ground (web/src/blow-book.ts holds them, the core's `Mark` record): a boot's PRINT (Stomp), the
// gouge of a SCRAPE (Flick) and the HEAP of torn soil where the thrown trunks lie. The slow layer draws them from the numbers of the mark
// alone, in the ground's own material, at the ground's own scale and lit by the map's own sun: each is a height, m, over the ground (a pressed
// hollow with its squeezed-up rim, a torn furrow with its banks, a mound of clods) that the ground's relief takes in (live_land_spots.wgsl
// `land_ground`: its slope is shaded by the one sun, its self-shadow is a horizon as the tiles' is), and the share of the cover it tears bare or
// lays flat (live_spots.wgsl `blown`). A mark wears off with its `age`, 0 fresh .. 1 worn away (the core ages it by the rain): its hollow fills,
// its edges slump, its tread softens, and the cover comes back. Points are in metres; a mark's own axes are its `turn` (radians from east towards
// south) and across it.

// The marks of the place drawn (web/src/blow-book.ts `binds`: those that reach the plate's own rectangle): the first vec4's x is how many; each
// then takes three: its centre as a whole multiple of 1024 m (west, north) and the rest of it, m (so a pixel's place from it is exact at any
// distance from the map's corner); its turn, age, length and width, m; its depth, m, its kind, its seed and how far from its middle it changes the ground, m
// (web/src/blow-book.ts `reachM`). `BLOW_SEGS` of them are read at once.
struct Blows { segs: array<vec4f, 1 + 3 * BLOW_SEGS> }
@group(0) @binding(44) var<uniform> blows: Blows;

// The noise streams of the marks' own detail.
const BLOW_NOISE = 480;

struct Blow { turn: f32, age: f32, len: f32, wid: f32, depth: f32, kind: i32, seed: f32, reach: f32 }
fn blow_count() -> i32 { return min(i32(blows.segs[0].x), BLOW_SEGS); }
fn blow_of(k: i32) -> Blow {
  let b = blows.segs[2 + 3 * k];
  let c = blows.segs[3 + 3 * k];
  return Blow(b.x, b.y, b.z, b.w, c.x, i32(c.y), c.z, c.w);
}
// The place of the point `origin` + `local` in the own axes of mark k (m along, m across, from its middle).
fn blow_local(k: i32, origin: vec2f, local: vec2f, turn: f32) -> vec2f {
  let a = blows.segs[1 + 3 * k];
  let d = (origin - a.xy) + (local - a.zw);
  return vec2f(dot(d, vec2f(cos(turn), sin(turn))), dot(d, vec2f(-sin(turn), cos(turn))));
}
// A mark's own noise at `l` over cells `size` m across, its stream `k` away from `BLOW_NOISE`, from its seed: -1..1.
fn blow_noise(l: vec2f, size: f32, b: Blow, k: i32) -> f32 { return noise(l / size + 200.0 * vec2f(fract(b.seed * 0.618034), fract(b.seed * 0.754878)), BLOW_NOISE + k).x; }

// A boot's sole. Its outline is a foot's: a round toe, the forefoot widest, a waist, a narrower heel. `U` is the length along it from its middle
// over its length (the toe at +0.5), its half width over the whole width at `U`.
fn print_profile(u: f32) -> f32 {
  var w = mix(0.74, 0.86, ease(-0.38, -0.05, u));
  w = mix(w, 1.0, ease(-0.02, 0.22, u));
  return mix(w, 0.93, ease(0.30, 0.45, u));
}
// The half width of the sole at `u`, m: the profile with ends rounded as a super-ellipse (power 7) is.
fn print_half(u: f32, wid: f32) -> f32 {
  let a = abs(2.0 * u);
  let a3 = a * a * a;
  return 0.5 * wid * print_profile(u) * sqrt(max(1.0 - a3 * a3 * a, 0.0));
}
// The lugs of a hiking boot's tread, 0 where the sole is smooth .. 1 where a lug presses (`a` is how far out from the spine the point lies, 0..1, `u`
// its length along the sole): V lugs pointing to the toe on the forefoot (a fish bone round a spine), a toe bumper, a few weak bars across the
// arch, the heel block's lugs pointing back and the groove of its breast.
const LUG_FORE = 0.072; const LUG_ARCH = 0.09; const LUG_HEEL = 0.1; const LUG_SLANT = 1.5; const LUG_EDGE = 0.13;
fn print_lugs(u: f32, a: f32) -> f32 {
  let qf = fract(u / LUG_FORE + LUG_SLANT * a);
  var fore = ease(0.0, LUG_EDGE, qf) * (1.0 - ease(0.5, 0.5 + LUG_EDGE, qf));
  fore *= (1.0 - ease(0.78, 0.86, a)) * ease(0.08, 0.14, a) * ease(-0.10, -0.06, u) * (1.0 - ease(0.40, 0.42, u));
  let toe = ease(0.405, 0.42, u) * (1.0 - ease(0.47, 0.485, u)) * (1.0 - ease(0.84, 0.9, a));
  let qa = fract(u / LUG_ARCH + 0.8 * a);
  var arch = ease(0.0, LUG_EDGE, qa) * (1.0 - ease(0.35, 0.35 + LUG_EDGE, qa)) * 0.6;
  arch *= ease(-0.30, -0.27, u) * (1.0 - ease(-0.10, -0.07, u)) * (1.0 - ease(0.7, 0.8, a)) * ease(0.1, 0.16, a);
  let qh = fract(u / LUG_HEEL - 1.2 * a);
  var heel = ease(0.0, LUG_EDGE, qh) * (1.0 - ease(0.55, 0.55 + LUG_EDGE, qh));
  heel *= (1.0 - ease(0.78, 0.86, a)) * ease(0.08, 0.14, a) * (1.0 - ease(-0.33, -0.30, u)) * ease(-0.47, -0.44, u);
  let breast = ease(-0.325, -0.31, u) * (1.0 - ease(-0.29, -0.275, u)) * (1.0 - ease(0.88, 0.95, a));
  return max(max(max(fore, toe), max(arch, heel)), breast);
}
// The print of a sole, with the depth `b.depth` m under its heel and ball, at `l` (m along, m across): its height, m (below 0 a hollow), and how far
// inside its outline the point lies, m (below 0 outside). The soil under the sole is pressed down to `PRINT_FLOOR` of the depth, and under each lug
// and along the sole's edge to all of it; the soil it squeezed out stands up in a rim about the outline. As the print wears (`b.age`) the hollow
// fills, the walls slump wider, the tread softens and the rim sinks. `fine` is the noise of its floor and rim, which a shade's march does not need.
const PRINT_FLOOR = 0.55; const PRINT_WALL = 0.75; const PRINT_RIM = 0.30; const PRINT_RIM_WIDE = 0.28; const PRINT_ARCH = 0.62; const PRINT_EDGE_M = 0.04;
fn print_h(l0: vec2f, b: Blow, e: f32, fine: bool) -> vec3f {
  let l = vec2f(l0.x, l0.y * select(1.0, -1.0, (u32(b.seed) & 1u) == 1u));
  let u = l.x / b.len;
  let hw = print_half(u, b.wid);
  let yc = l.y - 0.03 * b.wid * (cos(3.0 * u) - 1.0);
  let slope = (print_half(u + 0.02, b.wid) - print_half(u - 0.02, b.wid)) / (0.04 * b.len);
  var sd = (hw - abs(yc)) / sqrt(1.0 + slope * slope);
  sd = min(sd, 0.5 * b.len - abs(l.x));
  let d = b.depth;
  sd += 0.14 * d * blow_noise(l, 1.6 * d + 0.05, b, 0) + 0.04 * d * blow_noise(l, 0.5 * d + 0.02, b, 1);
  let a = clamp(abs(yc) / max(hw, 1e-3), 0.0, 1.2);
  let wall = PRINT_WALL * d * (1.0 + 3.0 * b.age);
  let arch = ease(-0.33, -0.29, u) * (1.0 - ease(-0.1, -0.02, u));
  let dep = d * (1.0 - PRINT_ARCH * arch) * (1.0 - 0.85 * b.age);
  let inside = ease(0.0, wall, sd);
  let rim_edge = PRINT_EDGE_M * b.wid;
  // The lugs press where the tread is large enough to show (their period against the pixel).
  let tread = print_lugs(u, a) * ease(0.5 * e, 1.5 * e, 0.5 * LUG_FORE * b.len);
  let press = max(tread, 1.0 - ease(0.6 * rim_edge, rim_edge, sd)) * (1.0 - b.age) * (1.0 - b.age);
  var h = -PRINT_FLOOR * dep * inside - (1.0 - PRINT_FLOOR) * dep * press * ease(0.0, 0.8 * wall, sd);
  if (fine) {
    let r = 0.6 * blow_noise(l, 0.9 * d + 0.05, b, 2) * shows_at(0.9 * d, e) + 0.3 * blow_noise(l, 0.3 * d + 0.03, b, 3) * shows_at(0.3 * d, e) + 0.12 * blow_noise(l, 0.1 * d + 0.01, b, 4) * shows_at(0.1 * d, e);
    h += 0.07 * dep * r * inside;
  }
  let out = max(-sd, 0.0);
  let x = out / (PRINT_RIM_WIDE * d * (1.0 + 2.0 * b.age) + 1e-3);
  let clods = select(1.0, 0.7 + 0.5 * blow_noise(l, 1.2 * d + 0.05, b, 5), fine);
  h += select(0.0, PRINT_RIM * d * pow(1.0 - b.age, 1.5) * x * exp(1.0 - x) * clods, sd < 0.0);
  return vec3f(h, sd, tread * ease(0.0, 0.8 * wall, sd));
}

// The clods and turf lumps a tool throws. A lump is a cap of its own place and size on a lattice (`lumps`: the nearest of four cells, each holding a lump
// by chance), `LUMP_CELLS` m across at its three sizes, the bigger the fewer (`rate`, the share of cells), a lump up to its cell wide and `LUMP_TALL` of
// its width high, flat on top, its side steep (`LUMP_EDGE` of its radius in run, `LUMP_DOME` of it domed), its outline torn (`LUMP_WOBBLE`). It lies on whatever ground is under it. It is a torn-up piece of turf with its grass on top (`LUMP_TURF` of
// them: the grass on the top `LUMP_TOP` of its height) or a clod of soil; its sides are soil. The chance of a lattice cell holding a lump is the tool's
// own `rate` at the lump's place (`lump_density`: more where the tool throws more).
const LUMP_CELLS = vec3f(2.0, 0.9, 0.45); const LUMP_TALL = 0.5; const LUMP_EDGE = 0.4; const LUMP_DOME = 0.35; const LUMP_WOBBLE = 0.3; const LUMP_TURF = 0.65; const LUMP_TOP = vec2f(0.55, 0.8);
const LUMP_STREAM = vec3i(20, 30, 40);
struct Lump { h: f32, bare: f32, grass: f32 }

// How deep a finger's furrow is at `x` m along it, 0..1 of its depth: nothing where the finger meets the ground, deepest just after (it dips in over
// `3 b.depth` and at least `SCRAPE_DIP` of the length), shallowing to `SCRAPE_END` of that at the end.
const SCRAPE_END = 0.25; const SCRAPE_DIP = 0.08;
fn scrape_dig(x: f32, b: Blow) -> f32 {
  let dip = max(3.0 * b.depth, SCRAPE_DIP * b.len);
  return ease(-0.5 * b.len, -0.5 * b.len + dip, x) * mix(1.0, SCRAPE_END, ease(-0.5 * b.len + dip, 0.5 * b.len, x));
}
// A finger's furrow: a stadium `b.len` long and `b.wid` wide along the throw, narrowed to the width a round tip of a finger cuts at the depth there (its
// half width as the root of the depth): how far inside its outline a point lies (negative outside), m.
fn scrape_sd(l: vec2f, b: Blow) -> f32 {
  let half = 0.5 * vec2f(b.len, b.wid);
  let q = abs(l) - half + vec2f(half.y);
  let sd = -(length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - half.y);
  return sd - half.y * (1.0 - sqrt(scrape_dig(l.x, b)));
}
// The half size of a heap's mound at `l`: narrow where it began, wide downstream.
const HEAP_FAN = 0.6;
fn heap_half(l: vec2f, b: Blow) -> vec2f { return 0.5 * vec2f(b.len, b.wid * (0.55 + HEAP_FAN * ease(-0.5 * b.len, 0.5 * b.len, l.x))); }

// How many of a tool's lattice cells hold a lump at `p` (m in its axes), 0..1. A scrape throws its turf out beside the furrow, fewer with the distance, more
// past its far end, a few on its floor and none beyond `THROW_REACH` of its depth; a heap is thick with them, a few beyond its edge.
const SCRAPE_THROW = vec2f(1.3, 0.1); const THROW_REACH = 3.2; const SCRAPE_FLOOR_LUMPS = 0.2; const HEAP_THROW = 3.0;
fn lump_density(p: vec2f, b: Blow) -> f32 {
  if (b.kind == MARK_SCRAPE) {
    let sd = scrape_sd(p, b);
    let out = max(-sd, 0.0);
    let near = exp(-out / (SCRAPE_THROW.x * b.depth + SCRAPE_THROW.y * b.wid)) * (0.5 + 1.2 * ease(-0.2 * b.len, 0.5 * b.len, p.x));
    return min(near, 1.0) * select(1.0, SCRAPE_FLOOR_LUMPS, sd > 0.0) * (1.0 - ease(0.7 * THROW_REACH * b.depth, THROW_REACH * b.depth, out));
  }
  let half = heap_half(p, b);
  let out = (length(p / half) - 1.0) * half.y;
  return exp(-max(out, 0.0) * HEAP_THROW / half.y) * (1.0 - ease(0.7 * THROW_REACH * b.depth, THROW_REACH * b.depth, out));
}

// The tallest lump at `l` of the lattice `cell` m across (stream `k` of the noise) with `rate` of its cells holding one.
fn lumps(l: vec2f, cell: f32, rate: f32, b: Blow, k: i32) -> Lump {
  let off = 90.0 * vec2f(fract(b.seed * 0.618034), fract(b.seed * 0.754878));
  let c = l / cell + off;
  let near = vec2i(floor(c + 0.5)) - vec2i(1);
  var best = Lump(0.0, 0.0, 0.0);
  for (var j = 0; j < 2; j++) {
    for (var m = 0; m < 2; m++) {
      let id = near + vec2i(m, j);
      let u = vec4f(unit(id, BLOW_NOISE + k), unit(id, BLOW_NOISE + k + 1), unit(id, BLOW_NOISE + k + 2), unit(id, BLOW_NOISE + k + 3));
      let at = (vec2f(id) + 0.2 + 0.6 * u.xy - off) * cell;
      if (u.z > rate * lump_density(at, b)) { continue; }
      let rad = 0.5 * (0.6 + 0.4 * u.w) * cell;
      let away = length(l - at);
      if (away >= rad * (1.0 + LUMP_WOBBLE)) { continue; }
      // (Each lump's outline is its own, torn: its radius wobbles about it.)
      let r = away / (rad * (1.0 + LUMP_WOBBLE * noise((l - at) / (0.8 * rad) + 7.3 * vec2f(id), BLOW_NOISE + k + 5).x));
      if (r >= 1.0) { continue; }
      let rel = mix(ease(0.0, LUMP_EDGE, 1.0 - r), sqrt(1.0 - r * r), LUMP_DOME);
      let h = LUMP_TALL * 2.0 * rad * (0.7 + 0.3 * u.x) * rel;
      if (h <= best.h) { continue; }
      let turf = unit(id, BLOW_NOISE + k + 4) < LUMP_TURF;
      let grass = select(0.0, ease(LUMP_TOP.x, LUMP_TOP.y, rel), turf);
      best = Lump(h, ease(0.0, 0.2, rel) * (1.0 - grass), grass);
    }
  }
  return best;
}
// The lumps of the three sizes at `l`, the highest, at `e` m a pixel (a size that cannot show is not looked for); `rates` of their cells hold one.
fn lump_sizes(l: vec2f, rates: vec3f, b: Blow, e: f32) -> Lump {
  var best = Lump(0.0, 0.0, 0.0);
  for (var i = 0; i < 3; i++) {
    if (unseen(0.5 * LUMP_CELLS[i])) { continue; }
    let lump = lumps(l, LUMP_CELLS[i], rates[i], b, LUMP_STREAM[i]);
    if (lump.h * shows_at(0.5 * LUMP_CELLS[i], e) > best.h) { best = Lump(lump.h * shows_at(0.5 * LUMP_CELLS[i], e), lump.bare, lump.grass); }
  }
  return best;
}

// The grooves the finger's nails cut in the furrow's floor: `GROOVES` of them along the throw, each its own across the width, wandering a little, `GROOVE_M` wide:
// 0 on the floor .. -1 in a groove's bottom.
const GROOVES = 3; const GROOVE_M = 0.25; const GROOVE_WANDER_M = 0.3;
fn grooves(l: vec2f, b: Blow) -> f32 {
  var cut = 0.0;
  for (var i = 0; i < GROOVES; i++) {
    let at = (unit(vec2i(i, i32(b.seed)), BLOW_NOISE + 12) - 0.5) * 0.6 * b.wid + GROOVE_WANDER_M * blow_noise(vec2f(l.x, 17.0 * f32(i)), 4.0, b, 10);
    let across = (l.y - at) / GROOVE_M;
    cut -= exp(-across * across);
  }
  return cut;
}

// A finger's gouge. The furrow is a trench with a floor and steep walls (`SCRAPE_WALL` of its depth in run), deepest just after the finger meets the ground (it
// dips in over `3 b.depth`) and shallowing to `SCRAPE_END` of that at its end, where it also narrows; its floor is grooved along the throw by the finger's tips
// and crumbled. The turf it tore up is rolled into a bank along both sides, its crest `SCRAPE_BANK` of the depth high (`SCRAPE_BERM` more at the far end) one
// skirt (`SCRAPE_BANK_WIDE` of the depth and a hand) from the trench's lip, where the ground stands `SCRAPE_LIP` of that; the grass stays on its top, a soil
// face looks into the trench. Clods and lumps of turf are thrown beside it and beyond its end (`lump_density`).
const SCRAPE_WALL = 0.9; const SCRAPE_BANK = 0.9; const SCRAPE_BANK_WIDE = 0.5; const SCRAPE_LIP = 0.15; const SCRAPE_BERM = 1.2; const SCRAPE_GROOVES = 0.15;
const SCRAPE_CRUMBS = 0.1; const SCRAPE_RATES = vec3f(0.15, 0.3, 0.4);
fn scrape_h(l: vec2f, b: Blow, e: f32, fine: bool) -> vec4f {
  let d = b.depth * (1.0 - 0.85 * b.age);
  let sd = scrape_sd(l, b) + 0.04 * b.wid * blow_noise(l, 0.45 * b.wid, b, 0) + 0.12 * d * blow_noise(l, 0.5 * b.depth + 0.05, b, 1);
  let dig = scrape_dig(l.x, b);
  let start = ease(-0.5 * b.len, -0.5 * b.len + max(3.0 * b.depth, SCRAPE_DIP * b.len), l.x);
  let end = ease(0.3 * b.len, 0.5 * b.len, l.x);
  let cut = d * dig;
  let run = max(SCRAPE_WALL * (1.0 + 2.0 * b.age) * cut, 0.05);
  var roll = 1.0;
  var lump = Lump(0.0, 0.0, 0.0);
  var floor_h = 0.0;
  if (fine) {
    roll += 0.35 * blow_noise(l, 1.0, b, 2) * shows_at(1.0, e);
    lump = lump_sizes(l, SCRAPE_RATES, b, e);
    floor_h = ease(0.5 * run, 1.5 * run, sd) * cut * (SCRAPE_GROOVES * grooves(l, b) * shows_at(GROOVE_M, e) + SCRAPE_CRUMBS * (blow_noise(l, 0.4, b, 4) * shows_at(0.4, e) + 0.5 * blow_noise(l, 0.13, b, 5) * shows_at(0.13, e)));
  }
  let crest = SCRAPE_BANK * d * (0.4 + 0.6 * start) * (1.0 + SCRAPE_BERM * end) * (1.0 - 0.6 * b.age) * roll;
  let skirt = (SCRAPE_BANK_WIDE * b.depth + 0.15) * (1.0 + end);
  let x = max(-sd, 0.0) / skirt;
  let lip = SCRAPE_LIP * crest;
  let bank = lip + (crest - lip) * x * exp(1.0 - x);
  let inside = lip - (lip + cut) * ease(0.0, run, sd);
  let h = select(bank, inside, sd >= 0.0) + floor_h + lump.h * (1.0 - b.age);
  return vec4f(h, sd, lump.bare, lump.grass);
}

// Torn soil and turf at the trunks' foot: a low mound fanned out along the throw as it landed (narrow where it began, wide and ragged downstream), its edge
// torn, piled with lumps of turf and clods of soil of every size, and single ones thrown beyond it (`lump_density`).
const HEAP_MOUND = 0.45; const HEAP_RATES = vec3f(0.5, 0.65, 0.75);
fn heap_h(l: vec2f, b: Blow, e: f32, fine: bool) -> vec4f {
  let half = heap_half(l, b);
  let tear = 0.3 * blow_noise(l, 0.45 * b.wid, b, 0) + 0.15 * blow_noise(l, 0.17 * b.wid, b, 1);
  let r = length(l / half) * (1.0 + tear);
  let sd = (1.0 - r) * half.y;
  let d = b.depth * (1.0 - 0.85 * b.age);
  var rough = 0.5;
  var lump = Lump(0.0, 0.0, 0.0);
  if (fine) {
    rough += 0.5 * blow_noise(l, 0.25, b, 2) * shows_at(0.25, e);
    lump = lump_sizes(l, HEAP_RATES, b, e);
  }
  let mound = HEAP_MOUND * d * pow(max(1.0 - r * r, 0.0), 0.7) * (0.6 + 0.5 * rough) * ease(-0.1, 0.1, 1.0 - r);
  return vec4f(mound + lump.h * (1.0 - b.age), sd, lump.bare, lump.grass);
}

// The height, m, of mark `b` at `l` (m in its own axes), how far inside its outline it lies, m, the share of the ground it bares by itself (of a print the floors
// of its lugs, of a scrape and a heap the sides and soil clods of its lumps), and (of those) the share of it that is a lump's grassy top.
fn blow_h(l: vec2f, b: Blow, e: f32, fine: bool) -> vec4f {
  if (b.kind == MARK_PRINT) { return vec4f(print_h(l, b, e, fine), 0.0); }
  if (b.kind == MARK_SCRAPE) { return scrape_h(l, b, e, fine); }
  return heap_h(l, b, e, fine);
}

// How far the highest ground toward the sun from `l`, over the height `h0` there, rises over its run, as the tiles' horizon is (rock.wgsl
// `Laid.horizon`): a hollow's wall in the sun's way shades the floor behind it. It looks `BLOW_SHADOW_STEPS` steps (of the mark's fine height too, so a lump shades the ground behind it) along the sun's way, as far as
// the mark's depth casts at the sun's height.
const BLOW_SHADOW_STEPS = 8; const BLOW_SHADOW_REACH = 2.0;
fn blow_horizon(l: vec2f, b: Blow, e: f32, h0: f32) -> f32 {
  let sun = normalize(LIGHT.xy);
  let c = cos(b.turn);
  let s = sin(b.turn);
  let toward = vec2f(sun.x * c + sun.y * s, -sun.x * s + sun.y * c);
  let reach = BLOW_SHADOW_REACH * b.depth * length(LIGHT.xy) / LIGHT.z;
  var best = 0.0;
  for (var i = 1; i <= BLOW_SHADOW_STEPS; i++) {
    let t = f32(i) / f32(BLOW_SHADOW_STEPS);
    let dist = 0.5 * e + reach * t * t;
    best = max(best, (blow_h(l + toward * dist, b, e, true).x - h0) / dist);
  }
  return best;
}

// The marks' height at a point, `origin` + `local` m from the map's corner, seen at `e` m a pixel: the height, m, the slope it adds (east, south,
// rise over run) and the horizon it adds toward the sun (rise over run).
struct BlowRelief { h: f32, slope: vec2f, horizon: f32 }
fn blows_relief(origin: vec2f, local: vec2f, e: f32) -> BlowRelief {
  var out = BlowRelief(0.0, vec2f(0.0), 0.0);
  let n = blow_count();
  for (var k = 0; k < rolled(BLOW_SEGS); k++) {
    if (k >= n) { break; }
    let b = blow_of(k);
    let l = blow_local(k, origin, local, b.turn);
    if (length(l) > b.reach) { continue; }
    let step = max(0.6 * e, 0.004);
    let h0 = blow_h(l, b, e, true).x;
    let g = vec2f(blow_h(l + vec2f(step, 0.0), b, e, true).x - h0, blow_h(l + vec2f(0.0, step), b, e, true).x - h0) / step;
    let c = cos(b.turn);
    let s = sin(b.turn);
    out.h += h0;
    out.slope += vec2f(c * g.x - s * g.y, s * g.x + c * g.y);
    out.horizon = max(out.horizon, blow_horizon(l, b, e, h0));
  }
  return out;
}

// What a mark does to the cover and the soil at `l` of its axes, `hs` its height, how far inside its outline the point lies (`blow_h`) and how far on a lug's
// floor: x, the share of the ground it tears bare; y, the share of the plants it lays flat about that; z, how fresh the soil it turned is, 0..1. A print
// presses the sward flat over its sole (it lies paler and yellower), squeezes the soil through to the surface on the floors of its lugs, and tears the turf
// of its rim in patches; a scrape and a heap tear the ground where they dig and pile. The cover grows back over a mark and the lodged grass rises as it
// wears, patch by patch (a patch's noise moves when it is bare again).
const SCRAPE_LODGED = 0.4; const BLOW_REGROW = vec2f(0.3, 1.0); const BLOW_FRESH_DAYS = 0.8;
fn blow_cover(l: vec2f, b: Blow, hs: vec4f) -> vec3f {
  let sd = hs.y;
  var torn = 0.0;
  var lodged = 0.0;
  if (b.kind == MARK_PRINT) {
    let patches = ease(-0.4, 0.4, blow_noise(l, 0.5 * b.depth + 0.1, b, 6));
    let rim = (1.0 - ease(0.1 * b.depth, 0.45 * b.depth, abs(sd + 0.1 * b.depth))) * patches;
    torn = max(hs.z, rim);
    lodged = ease(-1.6 * b.depth * (1.0 + b.age), 0.1 * b.depth, sd) * (1.0 - torn);
  } else if (b.kind == MARK_SCRAPE) {
    // The trench and its soil face are bare; the turf rolled up along its lip shows soil in ragged patches.
    torn = ease(-0.55 * b.depth, -0.1 * b.depth, sd + 0.2 * b.depth * blow_noise(l, 0.5, b, 6));
    lodged = SCRAPE_LODGED * ease(-0.5 * b.wid, -0.1 * b.wid, sd) * (1.0 - torn);
  } else {
    torn = ease(-0.12 * b.wid, 0.1 * b.wid, sd);
    lodged = ease(-0.4 * b.wid, -0.1 * b.wid, sd) * (1.0 - torn);
  }
  // A lump's soil is bare where it stands; its turf keeps the grass on its top.
  if (b.kind != MARK_PRINT) { torn = max(torn * (1.0 - hs.w), hs.z); }
  let regrown = ease(BLOW_REGROW.x, BLOW_REGROW.y, b.age + 0.35 * blow_noise(l, 0.7 * b.depth + 0.2, b, 7));
  return vec3f(torn * (1.0 - regrown), lodged * (1.0 - ease(0.2, 0.9, b.age)), 1.0 - ease(0.0, BLOW_FRESH_DAYS, b.age));
}

// The most of the marks' work on the cover and soil at a point (`blow_cover`), seen at `e` m a pixel.
fn blows_on(origin: vec2f, local: vec2f, e: f32) -> vec3f {
  var out = vec3f(0.0);
  let n = blow_count();
  for (var k = 0; k < rolled(BLOW_SEGS); k++) {
    if (k >= n) { break; }
    let b = blow_of(k);
    let l = blow_local(k, origin, local, b.turn);
    if (length(l) > b.reach) { continue; }
    out = max(out, blow_cover(l, b, blow_h(l, b, e, true)));
  }
  return out;
}

// A tall plant a mark laid down or tore out stands again as the mark wears: the tree whose draw (its own, from its foot) is under `ease(BLOW_UP, age)`.
// The one rule for a print's crushed trees and a scrape's and heap's torn ones; no tree stands again before `BLOW_UP.x` of the way and all do by `BLOW_UP.y`,
// when the core drops the mark, so none pops back. A crushed tree's mat fades before (`BLOW_MAT_FADE`, blow_mats.wgsl).
const BLOW_UP = vec2f(0.4, 1.0); const BLOW_DOWN_DRAW = 49;
fn blow_stands(foot: vec2f, age: f32) -> bool { return unit(vec2i(floor(foot * 4.0)), BLOW_DOWN_DRAW) < ease(BLOW_UP.x, BLOW_UP.y, age); }

// What the marks do to a tall plant whose foot is at `origin` + `local`: `squash` 1 where a print lays it flat (a tree is then drawn pressed to a mat,
// blow_mats.wgsl), `torn` 1 where a scrape or heap tears it out; the age of the print and the way from its middle.
struct BlowFoot { squash: f32, torn: f32, age: f32, way: vec2f }
fn blows_foot(origin: vec2f, local: vec2f) -> BlowFoot {
  var out = BlowFoot(0.0, 0.0, 0.0, vec2f(0.0, 1.0));
  let n = blow_count();
  for (var k = 0; k < rolled(BLOW_SEGS); k++) {
    if (k >= n) { break; }
    let b = blow_of(k);
    let l = blow_local(k, origin, local, b.turn);
    if (length(l) > b.reach || blow_stands(origin + local, b.age)) { continue; }
    let hs = blow_h(l, b, 1.0e3, false);
    let c = cos(b.turn);
    let s = sin(b.turn);
    if (b.kind == MARK_PRINT && hs.y >= 0.0 && out.squash <= 0.0) { out.squash = 1.0; out.age = b.age; out.way = vec2f(c * l.x - s * l.y, s * l.x + c * l.y); }
    if (b.kind != MARK_PRINT && blow_cover(l, b, hs).x > 0.5) { out.torn = 1.0; }
  }
  return out;
}
