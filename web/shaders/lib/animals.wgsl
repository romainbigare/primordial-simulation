// The animals' sprites' table, written by web/textures/bake/animals.cjs from animals.json (web/textures/SOURCES.md):
// 30 animals, 1720 cells in 76 layers of animals.png (4, 16 or 64 to a layer by the animal's grid); an animal's cells
// by pose (stand, head_down, walk, run, lie, dead), a pose's frames one after another, each frame's 5 headings (north, north-east, east,
// south-east, south) in turn.
const ANIMALS_N = 30; const ANIMAL_LAYERS = 76; const ANIMAL_HEADINGS = 5;
// Each animal's first layer and its first cell in it, the cells to a side of a layer (its cells' texels: 512 over it), and whether it grazes with its head down.
const ANIMAL_LAYER0_TABLE: array<i32, 30> = array<i32, 30>(0, 0, 1, 6, 8, 10, 13, 15, 18, 47, 20, 22, 25, 27, 50, 30, 54, 32, 34, 37, 39, 58, 2, 42, 62, 68, 44, 3, 3, 4);
fn animal_layer0(e: i32) -> i32 { return ANIMAL_LAYER0_TABLE[e]; }

const ANIMAL_CELL0_TABLE: array<i32, 30> = array<i32, 30>(0, 35, 31, 0, 10, 20, 5, 15, 0, 0, 10, 20, 5, 15, 12, 0, 8, 10, 20, 5, 15, 4, 27, 0, 0, 6, 5, 23, 58, 54);
fn animal_cell0(e: i32) -> i32 { return ANIMAL_CELL0_TABLE[e]; }

const ANIMAL_GRID_TABLE: array<i32, 30> = array<i32, 30>(8, 8, 8, 5, 5, 5, 5, 5, 5, 4, 5, 5, 5, 5, 4, 5, 4, 5, 5, 5, 5, 4, 8, 5, 3, 3, 5, 8, 8, 8);
fn animal_grid(e: i32) -> i32 { return ANIMAL_GRID_TABLE[e]; }

const ANIMAL_GRAZES_TABLE: array<bool, 30> = array<bool, 30>(false, true, true, false, false, true, true, true, true, true, true, true, true, true, true, true, true, true, false, true, true, true, true, false, true, true, false, true, true, true);
fn animal_grazes(e: i32) -> bool { return ANIMAL_GRAZES_TABLE[e]; }

// For each animal and each pose (`POSE_*`, `POSES_N` a row), the first frame of the pose (counted in poses) and the frames it has (none: no such pose).
const ANIMAL_POSE_FIRST_TABLE: array<i32, 180> = array<i32, 180>(0, 1, 1, 5, 5, 6, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 10, 11, 0, 1, 1, 5, 9, 10, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 6, 6, 0, 1, 2, 6, 10, 11, 0, 1, 2, 6, 6, 6);
const ANIMAL_POSE_FRAMES_TABLE: array<i32, 180> = array<i32, 180>(1, 0, 4, 0, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 4, 1, 1, 1, 0, 4, 4, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 0, 0, 1, 1, 1, 4, 4, 1, 1, 1, 1, 4, 0, 0, 1);

// The frames of animal `e`'s walk (none: it stands where it is, and turns).
fn animal_walk(e: i32) -> i32 { return pose_frames(e, POSE_WALK); }
// Each animal's length, m (nose to rump, standing), the side of its cell where it is that long, m, the height of its foot in the cell (0 its top,
// 1 its bottom) and its own height, m.
const ANIMAL_LEN_TABLE: array<f32, 30> = array<f32, 30>(0.350, 0.400, 0.450, 1.400, 1.300, 1.100, 1.200, 1.500, 1.700, 2.100, 1.200, 1.300, 1.500, 2.300, 3.000, 2.100, 2.400, 2.000, 2.500, 1.100, 1.500, 1.500, 0.400, 1.600, 3.200, 4.500, 1.000, 0.200, 0.100, 0.900);
fn animal_len(e: i32) -> f32 { return ANIMAL_LEN_TABLE[e]; }

const ANIMAL_SIDE_TABLE: array<f32, 30> = array<f32, 30>(0.4153, 0.4282, 0.8173, 1.7537, 1.6756, 1.5205, 1.5182, 1.8977, 2.1508, 3.6435, 1.6327, 2.1173, 1.6092, 2.7005, 3.6965, 2.7248, 3.7238, 2.7661, 2.6798, 1.6802, 1.7011, 3.1019, 0.9340, 2.9752, 5.3196, 6.6373, 1.4752, 0.2135, 0.5073, 0.9608);
fn animal_side(e: i32) -> f32 { return ANIMAL_SIDE_TABLE[e]; }

const ANIMAL_FOOT_TABLE: array<f32, 30> = array<f32, 30>(0.7154, 0.7143, 0.7949, 0.7066, 0.7164, 0.7411, 0.7288, 0.7288, 0.7288, 0.7515, 0.7348, 0.7552, 0.7156, 0.7149, 0.7178, 0.7066, 0.7066, 0.7415, 0.7071, 0.7440, 0.7066, 0.7066, 0.7755, 0.7626, 0.7485, 0.7066, 0.7296, 0.7066, 0.7847, 0.7066);
fn animal_foot(e: i32) -> f32 { return ANIMAL_FOOT_TABLE[e]; }

const ANIMAL_HIGH_TABLE: array<f32, 30> = array<f32, 30>(0.196, 0.224, 0.589, 0.858, 0.887, 0.897, 0.850, 1.062, 1.204, 2.241, 0.938, 1.322, 0.849, 1.420, 1.969, 1.330, 1.866, 1.634, 1.358, 1.003, 0.774, 1.201, 0.629, 1.911, 3.233, 3.081, 0.829, 0.057, 0.353, 0.258);
fn animal_high(e: i32) -> f32 { return ANIMAL_HIGH_TABLE[e]; }

// Each animal's height lying at rest, and its thickness lying dead (its height with its back to one side), m.
const ANIMAL_LIE_HIGH_TABLE: array<f32, 30> = array<f32, 30>(0.109, 0.134, 0.275, 0.595, 0.627, 0.368, 0.297, 0.371, 0.421, 1.233, 0.642, 0.855, 0.592, 0.919, 1.193, 0.865, 1.332, 0.793, 0.922, 0.652, 0.538, 0.960, 0.403, 1.286, 1.970, 2.309, 0.485, 0.057, 0.247, 0.258);
fn animal_lie_high(e: i32) -> f32 { return ANIMAL_LIE_HIGH_TABLE[e]; }

const ANIMAL_DEAD_HIGH_TABLE: array<f32, 30> = array<f32, 30>(0.219, 0.129, 0.116, 0.388, 0.412, 0.273, 0.265, 0.331, 0.375, 1.259, 0.446, 0.592, 0.458, 0.698, 1.014, 1.056, 0.568, 0.804, 0.626, 0.418, 0.381, 0.356, 0.265, 0.806, 0.765, 1.762, 0.403, 0.094, 0.089, 0.421);
fn animal_dead_high(e: i32) -> f32 { return ANIMAL_DEAD_HIGH_TABLE[e]; }


// The poses an animal is drawn in (web/src/walk-types.ts `Pose`), the order of its cells.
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

// The first cell of animal `ent`'s pose `pose`, and how high the animal is in cell `k`: its own height standing, its thickness lying dead, its
// height lying at rest (the shadow's).
fn animal_cell_high(ent: i32, k: i32) -> f32 {
  let dead = k >= pose_first(ent, POSE_DEAD) * ANIMAL_HEADINGS;
  let lie = pose_frames(ent, POSE_LIE) > 0 && k >= pose_first(ent, POSE_LIE) * ANIMAL_HEADINGS && !dead;
  return select(select(animal_high(ent), animal_lie_high(ent), lie), animal_dead_high(ent), dead);
}
