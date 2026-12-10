// The marks of the plant cover (cover.wgsl): each lattice of marks lies fixed in the world, one mark a cell at a place
// and rank hashed from the cell (cells.wgsl), and what each mark is (whether a plant stands there, of which square and
// kind, how much of it shows over the snow, the box it covers) is a function of its cell alone (`decide`): decided once
// a frame for each cell in view (marks.wgsl), it is read by every pixel the mark may cover.

// The designs (style.ts `DESIGN`).
const TREE = 0.0; const BUSH = 1.0;
// The kinds' table lays its planes `PLANES_DOWN` under each other, then in the next column.

@group(0) @binding(4) var kinds: texture_2d<f32>;
// A plant's size differs from its group's by up to this share (lattices.ts `SIZE_SPREAD`); a tree leans by up to `LEAN`
// of its height.
const SIZES = 0.3; const LEAN = 0.08;

// Three random numbers 0..1 of the cell c and the stream k (`lowbias3`: the stream is the lattice's third axis).
fn rand3(c: vec2i, k: i32) -> vec3f {
  let p = vec3i(c, k);
  return vec3f(f32(lowbias3(p, 0)), f32(lowbias3(p, 1)), f32(lowbias3(p, 2))) * (1.0 / 4294967296.0);
}
// Plane `k` of the kinds' table at the square at column and row c, the nearest on the map (`PLANES_DOWN` planes a
// column), between the frame before and the latest (the table holds the latest frame's columns, then the frame before's,
// each kind laid against its own: web/src/kinds_before.ts): amounts blend (`kind_blend`).
fn kind(k: i32, c: vec2i) -> vec4f {
  let n = vec2i(i32(land.map.y), i32(land.map.z));
  let q = clamp(c, vec2i(0), n - 1);
  let at = vec2i((k / PLANES_DOWN) * n.x + q.x, (k % PLANES_DOWN) * n.y + q.y);
  let latest = textureLoad(kinds, at, 0);
  if (between_share() >= 1.0) { return latest; }
  let before = textureLoad(kinds, at + vec2i(i32(textureDimensions(kinds).x) / 2, 0), 0);
  return kind_blend(k, before, latest);
}

// Plane `k` of the kinds' table between the frame before `before` and the latest `latest`: the amounts (a chance of marks,
// the density, the roots' need, the depth of liquid, the colours, the heights and widths, how dry and wet, how tender)
// blend; the labels (a kind's slot and its patch, and the crown's form) are the latest's; the leaves left and how
// closed the crown is, which share one number (canopy.ts `LEFT_STEPS`), blend each by itself; a chance keeps its sign
// (the first kind of a square on the lattice of stands is negated, `Paint`): the latest's, else the frame before's.
fn kind_blend(k: i32, before: vec4f, latest: vec4f) -> vec4f {
  let n = kinds_n();
  let g = groups();
  let share = between_share();
  if (k < COVER_LATTICES * n) {
    let was = select(vec4f(1.0), vec4f(-1.0), before < vec4f(0.0));
    let sign = select(was, select(vec4f(1.0), vec4f(-1.0), latest < vec4f(0.0)), latest != vec4f(0.0));
    return sign * mix(abs(before), abs(latest), share);
  }
  let r = k - COVER_LATTICES * n;
  if (r >= 3 * g && r < 4 * g || r >= 5 * g && r < 6 * g) { return latest; }
  if (r >= 6 * g && r < 6 * g + n) { return form_blend(before, latest, share); }
  return mix(before, latest, share);
}
// A kind's form plane between the frames: its leaves left (the whole part of the first number, in steps of 1 / `LEFT_STEPS`)
// and how closed its crown is (the fraction) blend each by itself, its crown's form (the whole part of the second) is the
// latest's and how surely it is drawn (the fraction) blends, how dry and wet and how tender blend.
fn form_blend(before: vec4f, latest: vec4f, share: f32) -> vec4f {
  let left = round(mix(floor(before.x), floor(latest.x), share));
  let closed = mix(fract(before.x), fract(latest.x), share);
  let sure = mix(fract(before.y), fract(latest.y), share);
  return vec4f(left + closed, floor(latest.y) + sure, mix(before.zw, latest.zw, share));
}

// The kinds' table's planes (canopy.ts `planesOf`) for squares of `kinds_n` kinds: of the planes of one number a kind,
// that of the four kinds from 4q; of the planes of a kind's four numbers (one a group of its plants), that of kind t
// (and of lattice l).
fn kinds_n() -> i32 { return i32(cover.walls.w); }
fn groups() -> i32 { return (kinds_n() + 3) / 4; }
fn chance_plane(l: i32, t: i32) -> i32 { return l * kinds_n() + t; }
fn strips_plane(q: i32) -> i32 { return COVER_LATTICES * kinds_n() + q; }
fn rest_plane(q: i32) -> i32 { return COVER_LATTICES * kinds_n() + groups() + q; }
fn roots_plane(q: i32) -> i32 { return COVER_LATTICES * kinds_n() + 2 * groups() + q; }
fn label_plane(q: i32) -> i32 { return COVER_LATTICES * kinds_n() + 3 * groups() + q; }
fn reach_plane(q: i32) -> i32 { return COVER_LATTICES * kinds_n() + 4 * groups() + q; }
fn patch_plane(q: i32) -> i32 { return COVER_LATTICES * kinds_n() + 5 * groups() + q; }
fn kind_plane(at: i32, t: i32) -> i32 { return COVER_LATTICES * kinds_n() + 6 * groups() + at * kinds_n() + t; }
fn form_plane(t: i32) -> i32 { return kind_plane(0, t); }
fn from_plane(t: i32) -> i32 { return kind_plane(1, t); }
fn to_plane(t: i32) -> i32 { return kind_plane(2, t); }
fn height_plane(t: i32) -> i32 { return kind_plane(3, t); }
fn width_plane(l: i32, t: i32) -> i32 { return kind_plane(4 + l, t); }
fn bound_plane(t: i32) -> i32 { return kind_plane(4 + COVER_LATTICES, t); }
// A kind's plants come in up to this many groups by size, the large first (`GROUPS`, lib/layout.wgsl); a mark's place among
// them is kept in this many steps a group (`decide`).
const PLACE_STEPS = 16;

// The place among a kind's groups (`along`) at the middle of step `step` of `PLACE_STEPS` a group.
fn place_of(step: i32) -> f32 { return (f32(step) + 0.5) / f32(PLACE_STEPS); }

// The groups a kind holds, its groups' heights `heights` (empty ones last, of height 0).
fn held_of(heights: vec4f) -> i32 { return i32(dot(select(vec4f(0.0), vec4f(1.0), heights > vec4f(0.0)), vec4f(1.0))); }

// A size of the plants at place z (0 to `held`: a group's plants from g to g + 1, the large first) among a kind's
// groups whose sizes are v: each group's own at its middle, toward the next group's on a log scale over the half
// toward it, to the two's mean at their edge, as far as the two are near in size (`NEAR_SIZES`), so a mark keeps
// about its size when two groups of near sizes join or one splits, and the large plants keep theirs when a group of
// seedlings comes in.
fn along(v: vec4f, z: f32, held: i32) -> f32 {
  let g = clamp(i32(z), 0, max(held - 1, 0));
  let f = z - f32(g);
  let o = select(g + 1, g - 1, f < 0.5);
  let own = max(v[g], 1e-6);
  if (o < 0 || o >= held) { return own; }
  let ratio = log(max(v[o], 1e-6) / own);
  let near = clamp(1.0 - abs(ratio) / log(NEAR_SIZES), 0.0, 1.0);
  return own * exp(ratio * near * abs(f - 0.5));
}
// Two groups of a kind whose sizes differ by this factor or more are apart: a mark of one takes nothing of the
// other's size (`along`).
const NEAR_SIZES = 3.0;
