// The ground a herd chooses its ways over (web/src/herd-ground.ts makes it from the tiles of the ground the page holds, and
// herd-way.ts reads the same bytes on the CPU): of each square of the window, a grid of cells `GRID` across, each a byte that
// tells whether liquid stands in it, how steep it is and how lush; and the places on its shores where a herd drinks.

// The cells across a square's side in its grid, and the shore places a square holds at most (web/src/herd-ground.ts).
const GRID = 16;
const SHORES = 4;
// A cell's byte: bit 0 where liquid an animal hides in stands somewhere in it, bits 1..3 how steep it is (0..7, its steepest
// slope in steps of herd-ground.ts `STEEP_STEP`), bits 4..7 how lush (0..15, its mean wetness index as lush.wgsl `lush_of`
// reads it); a cell of no tile is flat, dry and of middling lushness (the GPU draws flat dry ground there).
const GROUND_NONE = 128u;
struct Grounds {
  // The cells of each square of the window, in the order of `Herds.slots`'s squares, row by row, four bytes a word.
  cells: array<vec4u, WINDOW * WINDOW * GRID * GRID / 16>,
  // Of each square of the window its shore places: m from the square's corner (x, y), and the unit vector to the liquid
  // (z, w; 0 where the place is none).
  shores: array<vec4f, WINDOW * WINDOW * SHORES>,
}
@group(0) @binding(7) var<uniform> grounds: Grounds;

// How much a lush cell is worth to a herd, against how steep it is (its weight: a grazer's, a browser's and any herd's at a
// rest; a cell of the steepest step costs it this much), how far the place lies from where its way would go (at the reach
// of its choice), and a cell under liquid and a way that crosses liquid. Grazers keep to open flat ground; browsers go up
// the lush gullies' sides where the shrubs stand; a herd rests on the flattest ground it finds (from memory).
const SCORE_LUSH = 1.0;
const SCORE_STEEP = vec3f(1.5, 0.6, 2.5);
const SCORE_DRIFT = 0.3;
const SCORE_WET = 10.0;
const SCORE_WET_WAY = 3.0;
// The points a way is tried for liquid at, between its ends.
const PATH_CHECKS = 6;

// The byte of the cell that holds the point `p` (m from its corner) of window square `sw` (-1: none), `side` m wide.
fn ground_cell(sw: i32, p: vec2f, side: f32) -> u32 {
  if (sw < 0) { return GROUND_NONE; }
  let c = clamp(vec2i(floor(p / side * f32(GRID))), vec2i(0), vec2i(GRID - 1));
  let i = sw * GRID * GRID + c.y * GRID + c.x;
  return (grounds.cells[i / 16][(i / 4) % 4] >> (8u * u32(i % 4))) & 255u;
}

fn ground_wet(b: u32) -> bool { return (b & 1u) == 1u; }

// How good a stop the cell of byte `b` is, against its steepness weighed by `steep`.
fn ground_score(b: u32, steep: f32) -> f32 {
  let lush = f32((b >> 4u) & 15u) / 15.0;
  let rise = f32((b >> 1u) & 7u) / 7.0;
  return SCORE_LUSH * lush - steep * rise - select(0.0, SCORE_WET, ground_wet(b));
}

// How many of its points the straight way from `a` to `b` (m from the corner of window square `sw`) has in cells under
// liquid (0: a dry way).
fn path_wet(sw: i32, a: vec2f, b: vec2f, side: f32) -> i32 {
  var wet = 0;
  for (var i = 1; i <= PATH_CHECKS; i++) {
    if (ground_wet(ground_cell(sw, mix(a, b, f32(i) / f32(PATH_CHECKS + 1)), side))) { wet++; }
  }
  return wet;
}

// Shore place `i` of window square `sw` (none outside the window).
fn shore_of(sw: i32, i: i32) -> vec4f {
  if (sw < 0) { return vec4f(0.0); }
  return grounds.shores[sw * SHORES + i];
}
