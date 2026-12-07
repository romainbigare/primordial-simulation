// The animals' sprites' table, written by web/textures/bake/animals.cjs from animals.json (web/textures/SOURCES.md):
// 27 animals, 645 cells in 51 layers of animals.png (4, 16 or 64 to a layer by the animal's grid); an animal's cells
// by pose (standing, head down, the frames of its walk, where it has them, lying dead), each pose's 5 headings (north, north-east, east,
// south-east, south) in turn.
const ANIMALS_N = 27; const ANIMAL_LAYERS = 51; const ANIMAL_HEADINGS = 5;
// Each animal's first layer and its first cell in it, the cells to a side of a layer (its cells' texels: 512 over it), the frames of its walk (none: it stands where it is, and turns),
// the pose it puts its head down in (grazing, drinking, eating a kill; -1 none), whether it grazes in it, and the pose its walk begins at.
const ANIMAL_LAYER0_TABLE: array<i32, 27> = array<i32, 27>(0, 0, 0, 1, 3, 4, 6, 8, 10, 12, 15, 17, 18, 19, 20, 21, 21, 22, 25, 27, 29, 30, 31, 33, 34, 36, 43);
fn animal_layer0(e: i32) -> i32 { return ANIMAL_LAYER0_TABLE[e]; }

const ANIMAL_CELL0_TABLE: array<i32, 27> = array<i32, 27>(0, 10, 25, 0, 3, 2, 5, 8, 11, 14, 1, 4, 3, 2, 1, 0, 15, 14, 1, 4, 7, 6, 5, 8, 2, 0, 2);
fn animal_cell0(e: i32) -> i32 { return ANIMAL_CELL0_TABLE[e]; }

const ANIMAL_GRID_TABLE: array<i32, 27> = array<i32, 27>(8, 8, 8, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 2, 2);
fn animal_grid(e: i32) -> i32 { return ANIMAL_GRID_TABLE[e]; }

const ANIMAL_WALK_TABLE: array<i32, 27> = array<i32, 27>(0, 0, 0, 4, 0, 4, 4, 4, 4, 4, 4, 0, 0, 0, 0, 0, 0, 4, 4, 4, 0, 0, 4, 0, 0, 3, 3);
fn animal_walk(e: i32) -> i32 { return ANIMAL_WALK_TABLE[e]; }

const ANIMAL_DOWN_TABLE: array<i32, 27> = array<i32, 27>(-1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, -1, 1, 1, 1);
fn animal_down(e: i32) -> i32 { return ANIMAL_DOWN_TABLE[e]; }

const ANIMAL_GRAZES_TABLE: array<bool, 27> = array<bool, 27>(false, true, true, true, false, false, true, true, true, true, true, true, true, true, true, true, true, true, true, false, true, true, true, false, false, true, true);
fn animal_grazes(e: i32) -> bool { return ANIMAL_GRAZES_TABLE[e]; }

const ANIMAL_WALK0_TABLE: array<i32, 27> = array<i32, 27>(1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2);
fn animal_walk0(e: i32) -> i32 { return ANIMAL_WALK0_TABLE[e]; }

// Each animal's length, m (nose to rump, standing), the side of its cell where it is that long, m, the height of its foot in the cell (0 its top,
// 1 its bottom) and its own height, m.
const ANIMAL_LEN_TABLE: array<f32, 27> = array<f32, 27>(0.350, 0.400, 0.400, 0.450, 1.400, 1.300, 1.100, 1.200, 1.500, 1.700, 2.100, 1.200, 1.300, 1.500, 2.300, 3.000, 2.100, 2.400, 2.000, 2.500, 1.100, 1.500, 1.500, 1.600, 1.000, 3.200, 4.500);
fn animal_len(e: i32) -> f32 { return ANIMAL_LEN_TABLE[e]; }

const ANIMAL_SIDE_TABLE: array<f32, 27> = array<f32, 27>(0.3990, 0.4163, 0.9256, 1.4312, 1.6137, 1.6147, 1.5205, 1.5031, 1.8789, 2.1294, 3.6435, 1.5822, 2.0868, 1.6068, 2.6390, 3.4508, 2.5135, 3.1258, 2.6621, 2.6747, 1.6266, 1.7011, 2.0885, 3.1334, 1.3306, 4.9973, 5.5099);
fn animal_side(e: i32) -> f32 { return ANIMAL_SIDE_TABLE[e]; }

const ANIMAL_FOOT_TABLE: array<f32, 27> = array<f32, 27>(0.7242, 0.7066, 0.7736, 0.7066, 0.7163, 0.7246, 0.7411, 0.7311, 0.7311, 0.7311, 0.7515, 0.7423, 0.7578, 0.7152, 0.7189, 0.7175, 0.7164, 0.7440, 0.7345, 0.7066, 0.7520, 0.7066, 0.7338, 0.7663, 0.7205, 0.7645, 0.7286);
fn animal_foot(e: i32) -> f32 { return ANIMAL_FOOT_TABLE[e]; }

const ANIMAL_HIGH_TABLE: array<f32, 27> = array<f32, 27>(0.182, 0.191, 0.619, 0.545, 0.854, 0.887, 0.897, 0.850, 1.062, 1.204, 2.241, 0.938, 1.316, 0.846, 1.413, 1.836, 1.330, 1.866, 1.527, 1.291, 1.003, 0.768, 1.195, 2.041, 0.718, 3.233, 3.081);
fn animal_high(e: i32) -> f32 { return ANIMAL_HIGH_TABLE[e]; }

// The thickness of each animal lying dead (its height with its back to one side), m.
const ANIMAL_DEAD_HIGH_TABLE: array<f32, 27> = array<f32, 27>(0.219, 0.129, 0.265, 0.143, 0.388, 0.412, 0.273, 0.265, 0.331, 0.375, 1.259, 0.446, 0.592, 0.458, 0.698, 1.014, 1.056, 0.568, 0.804, 0.626, 0.418, 0.381, 0.356, 0.812, 0.403, 0.765, 1.762);
fn animal_dead_high(e: i32) -> f32 { return ANIMAL_DEAD_HIGH_TABLE[e]; }

// The poses an animal is drawn in (web/src/walk-types.ts `Pose`).
const POSE_STAND = 0; const POSE_HEAD_DOWN = 1; const POSE_WALK = 2; const POSE_RUN = 3; const POSE_LIE = 4; const POSE_DEAD = 5;

// A sprite cell of an animal and whether it is mirrored: the sprites hold the headings from the north through the east to the south,
// the others are those turned the other way about.
struct Cell { k: i32, mirror: bool }

// The one lookup of the animals' sprites: the cell of animal `ent` in pose `pose` (`POSE_*`), at frame `frame` of the pose's cycle,
// heading along `h` (east, south). A pose the animal has no cells of is drawn as the nearest it has (run as walk, any as standing).
fn pose_cell(ent: i32, pose: i32, frame: i32, h: vec2f) -> Cell {
  var at = 0;
  let walks = animal_walk(ent) > 0;
  if (pose == POSE_HEAD_DOWN) { at = max(animal_down(ent), 0); }
  if ((pose == POSE_WALK || pose == POSE_RUN) && walks) { at = animal_walk0(ent) + frame % animal_walk(ent); }
  if (pose == POSE_DEAD) { at = animal_walk0(ent) + animal_walk(ent); }
  var s = i32(round(atan2(h.x, -h.y) * f32(HEADINGS) / WANDER_TAU));
  if (s < 0) { s += HEADINGS; }
  let mirror = s > HEADINGS / 2;
  return Cell(at * ANIMAL_HEADINGS + select(s, HEADINGS - s, mirror), mirror);
}
