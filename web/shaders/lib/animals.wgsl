// The animals' sprites' table, written by web/textures/bake/animals.cjs from animals.json (web/textures/SOURCES.md):
// 30 animals, 2320 cells in 74 layers of animals.png; an animal's cells by pose (stand, head_down, walk, run, lie, dead), a pose's frames one after another,
// each frame's 5 headings (north, north-east, east, south-east, south) in turn. Each cell is kept as its box (`cell_box`).
const ANIMALS_N = 30; const ANIMAL_LAYERS = 74; const ANIMAL_HEADINGS = 5; const ANIMAL_LAYER = 512.0;
// The words of the cells' boxes, two a cell, `cell_box` reads them (the page's `ANIMALS.table`, web/src/animal-cells.ts).
struct AnimalCells { words: array<vec4i, 1160> }
@group(0) @binding(41) var<uniform> animal_cells: AnimalCells;
// Each animal's first cell, the texels its frame is wide (every cell is kept at that scale), and whether it grazes with its head down.
const ANIMAL_CELL_FIRST_TABLE: array<i32, 30> = array<i32, 30>(0, 55, 135, 215, 295, 375, 455, 535, 615, 695, 775, 855, 935, 1015, 1095, 1175, 1255, 1335, 1415, 1495, 1575, 1655, 1735, 1815, 1890, 1970, 2050, 2130, 2185, 2265);
fn animal_cell_first(e: i32) -> i32 { return ANIMAL_CELL_FIRST_TABLE[e]; }

const ANIMAL_FRAME_TABLE: array<f32, 30> = array<f32, 30>(62, 64, 96, 101, 103, 96, 96, 120, 135, 230, 103, 132, 101, 170, 231, 171, 210, 166, 168, 106, 107, 133, 96, 187, 314, 370, 96, 32, 16, 96);
fn animal_frame(e: i32) -> f32 { return ANIMAL_FRAME_TABLE[e]; }

const ANIMAL_GRAZES_TABLE: array<bool, 30> = array<bool, 30>(false, true, true, false, false, true, true, true, true, true, true, true, true, true, true, true, true, true, false, true, true, true, true, false, true, true, false, true, true, true);
fn animal_grazes(e: i32) -> bool { return ANIMAL_GRAZES_TABLE[e]; }

// For each animal and each pose (`POSE_*`, `POSES_N` a row), the first frame of the pose (counted in poses) and the frames it has (none: no such pose).
const ANIMAL_POSE_FIRST_TABLE: array<i32, 180> = array<i32, 180>(0, 1, 1, 9, 9, 10, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 14, 15, 0, 1, 1, 9, 13, 14, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 10, 10, 0, 1, 2, 10, 14, 15, 0, 1, 2, 10, 10, 10);
const ANIMAL_POSE_FRAMES_TABLE: array<i32, 180> = array<i32, 180>(1, 0, 8, 0, 1, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 4, 1, 1, 1, 0, 8, 4, 1, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 0, 0, 1, 1, 1, 8, 4, 1, 1, 1, 1, 8, 0, 0, 1);

// The frames of animal `e`'s walk (none: it stands where it is, and turns).
fn animal_walk(e: i32) -> i32 { return pose_frames(e, POSE_WALK); }
// Each animal's length, m (nose to rump, standing), the side of its frame where it is that long, m, the height of its foot in the frame (0 its top,
// 1 its bottom) and its own height, m.
const ANIMAL_LEN_TABLE: array<f32, 30> = array<f32, 30>(0.350, 0.400, 0.450, 1.400, 1.300, 1.100, 1.200, 1.500, 1.700, 2.100, 1.200, 1.300, 1.500, 2.300, 3.000, 2.100, 2.400, 2.000, 2.500, 1.100, 1.500, 1.500, 0.400, 1.600, 3.200, 4.500, 1.000, 0.200, 0.100, 0.900);
fn animal_len(e: i32) -> f32 { return ANIMAL_LEN_TABLE[e]; }

const ANIMAL_SIDE_TABLE: array<f32, 30> = array<f32, 30>(0.4150, 0.4268, 0.9057, 1.6148, 1.6364, 1.5207, 1.5219, 1.9023, 2.1560, 3.6597, 1.6327, 2.0931, 1.6092, 2.7009, 3.6779, 2.7248, 3.3424, 2.6479, 2.6798, 1.6802, 1.7011, 2.1179, 0.9330, 2.9742, 4.9973, 5.8899, 1.4679, 0.2135, 0.1039, 0.9609);
fn animal_side(e: i32) -> f32 { return ANIMAL_SIDE_TABLE[e]; }

const ANIMAL_FOOT_TABLE: array<f32, 30> = array<f32, 30>(0.7156, 0.7128, 0.7499, 0.7165, 0.7216, 0.7411, 0.7294, 0.7294, 0.7294, 0.7525, 0.7348, 0.7585, 0.7156, 0.7149, 0.7164, 0.7066, 0.7266, 0.7324, 0.7071, 0.7440, 0.7066, 0.7317, 0.7753, 0.7626, 0.7645, 0.7138, 0.7283, 0.7066, 0.7066, 0.7066);
fn animal_foot(e: i32) -> f32 { return ANIMAL_FOOT_TABLE[e]; }

const ANIMAL_HIGH_TABLE: array<f32, 30> = array<f32, 30>(0.194, 0.222, 0.554, 0.855, 0.887, 0.897, 0.854, 1.067, 1.210, 2.260, 0.938, 1.323, 0.849, 1.420, 1.947, 1.330, 1.853, 1.505, 1.358, 1.003, 0.774, 1.201, 0.628, 1.910, 3.233, 3.081, 0.820, 0.057, 0.036, 0.258);
fn animal_high(e: i32) -> f32 { return ANIMAL_HIGH_TABLE[e]; }

// Each animal's height lying at rest, and its thickness lying dead (its height with its back to one side), m.
const ANIMAL_LIE_HIGH_TABLE: array<f32, 30> = array<f32, 30>(0.109, 0.134, 0.401, 0.594, 0.621, 0.368, 0.297, 0.371, 0.421, 1.233, 0.642, 0.855, 0.592, 0.919, 1.193, 0.865, 1.103, 0.939, 0.904, 0.652, 0.538, 0.769, 0.403, 1.191, 1.938, 2.306, 0.485, 0.057, 0.023, 0.258);
fn animal_lie_high(e: i32) -> f32 { return ANIMAL_LIE_HIGH_TABLE[e]; }

const ANIMAL_DEAD_HIGH_TABLE: array<f32, 30> = array<f32, 30>(0.219, 0.129, 0.154, 0.388, 0.412, 0.273, 0.265, 0.331, 0.375, 1.259, 0.446, 0.592, 0.458, 0.698, 1.014, 1.056, 0.568, 0.735, 0.626, 0.418, 0.381, 0.356, 0.265, 0.806, 0.765, 1.762, 0.403, 0.094, 0.026, 0.421);
fn animal_dead_high(e: i32) -> f32 { return ANIMAL_DEAD_HIGH_TABLE[e]; }


// The poses an animal is drawn in (web/src/walk/walk-types.ts `Pose`), the order of its cells.
const POSE_STAND = 0; const POSE_HEAD_DOWN = 1; const POSE_WALK = 2; const POSE_RUN = 3; const POSE_LIE = 4; const POSE_DEAD = 5; const POSES_N = 6;

// A sprite cell of an animal and whether it is mirrored: the sprites hold the headings from the north through the east to the south,
// the others are those turned the other way about.
struct Cell { k: i32, mirror: bool }

// The frames animal `ent` has of pose `pose` (`POSE_*`): none where its model has no such pose.
fn pose_frames(ent: i32, pose: i32) -> i32 { return ANIMAL_POSE_FRAMES_TABLE[ent * POSES_N + pose]; }

// The first of the frames of pose `pose` of animal `ent`, counted in poses (a pose's frame has `ANIMAL_HEADINGS` cells).
fn pose_first(ent: i32, pose: i32) -> i32 { return ANIMAL_POSE_FIRST_TABLE[ent * POSES_N + pose]; }

// The pose animal `ent` is drawn in for `pose`: the pose, or where its model has none, the nearest it has (a run as its walk, any other as standing).
fn pose_drawn(ent: i32, pose: i32) -> i32 {
  var p = pose;
  if (p == POSE_RUN && pose_frames(ent, p) == 0) { p = POSE_WALK; }
  return select(p, POSE_STAND, pose_frames(ent, p) == 0);
}

// The one lookup of the animals' sprites: the cell of animal `ent` in pose `pose` (`POSE_*`), at frame `frame` of the pose's cycle,
// heading along `h` (east, south).
fn pose_cell(ent: i32, pose: i32, frame: i32, h: vec2f) -> Cell {
  let p = pose_drawn(ent, pose);
  let at = pose_first(ent, p) + frame % max(pose_frames(ent, p), 1);
  var s = i32(round(atan2(h.x, -h.y) * f32(HEADINGS) / WANDER_TAU));
  if (s < 0) { s += HEADINGS; }
  let mirror = s > HEADINGS / 2;
  return Cell(at * ANIMAL_HEADINGS + select(s, HEADINGS - s, mirror), mirror);
}

// Where cell `k` of animal `ent` is kept (the words of the `animal_cells` block, animals.cjs `cellWords`): its box in the animal's frame (`animal_frame`
// texels a side, which `animal_side` m cover), `lo` its corner and `size` its size, texels; in the array of the sprites, its layer and its corner there, texels
// of a layer `ANIMAL_LAYER` a side (the layer's texel at any side loaded is that share of it).
struct CellBox { lo: vec2f, size: vec2f, at: vec2f, layer: i32 }
fn cell_box(ent: i32, k: i32) -> CellBox {
  let c = animal_cell_first(ent) + k;
  let pair = animal_cells.words[c / 2];
  let w = select(pair.xy, pair.zw, c % 2 == 1);
  let corner = vec2i((w.x >> 7u) & 127, (w.x >> 14u) & 127) * 4;
  let size = vec2i(((w.x >> 21u) & 127) + 1, (w.y & 127) + 1) * 4;
  let lo = (vec2i((w.y >> 7u) & 255, (w.y >> 15u) & 255) - 1) * 4;
  return CellBox(vec2f(lo), vec2f(size), vec2f(corner), w.x & 127);
}

// The first cell of animal `ent`'s pose `pose`, and how high the animal is in cell `k`: its own height standing, its thickness lying dead, its
// height lying at rest (the shadow's).
fn animal_cell_high(ent: i32, k: i32) -> f32 {
  let dead = k >= pose_first(ent, POSE_DEAD) * ANIMAL_HEADINGS;
  let lie = pose_frames(ent, POSE_LIE) > 0 && k >= pose_first(ent, POSE_LIE) * ANIMAL_HEADINGS && !dead;
  return select(select(animal_high(ent), animal_lie_high(ent), lie), animal_dead_high(ent), dead);
}
