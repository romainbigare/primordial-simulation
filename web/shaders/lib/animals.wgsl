// The animals' sprites' table, written by web/textures/bake/animals.cjs from animals.json (web/textures/SOURCES.md):
// 27 animals, 470 cells in 39 layers of animals.png (4, 16 or 64 to a layer by the animal's grid); an animal's cells
// by pose (standing, head down, the frames of its walk, where it has them), each pose's 5 headings (north, north-east, east,
// south-east, south) in turn.
const ANIMALS_N = 27; const ANIMAL_LAYERS = 39; const ANIMAL_HEADINGS = 5;
// Each animal's first layer and its first cell in it, the cells to a side of a layer (its cells' texels: 512 over it), the frames of its walk (none: it stands where it is, and turns),
// the pose it puts its head down in (grazing, drinking, eating a kill; -1 none), whether it grazes in it, and the pose its walk begins at.
const ANIMAL_LAYER0_TABLE: array<i32, 27> = array<i32, 27>(0, 0, 0, 1, 2, 3, 5, 6, 7, 9, 11, 13, 14, 14, 15, 16, 16, 17, 19, 19, 21, 22, 22, 24, 25, 26, 32);
fn animal_layer0(e: i32) -> i32 { return ANIMAL_LAYER0_TABLE[e]; }

const ANIMAL_CELL0_TABLE: array<i32, 27> = array<i32, 27>(0, 5, 15, 0, 14, 8, 6, 0, 14, 12, 10, 8, 2, 12, 6, 0, 10, 4, 2, 12, 10, 4, 14, 12, 1, 0, 1);
fn animal_cell0(e: i32) -> i32 { return ANIMAL_CELL0_TABLE[e]; }

const ANIMAL_GRID_TABLE: array<i32, 27> = array<i32, 27>(8, 8, 8, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 2, 2);
fn animal_grid(e: i32) -> i32 { return ANIMAL_GRID_TABLE[e]; }

const ANIMAL_WALK_TABLE: array<i32, 27> = array<i32, 27>(0, 0, 0, 4, 0, 4, 0, 4, 4, 4, 4, 0, 0, 0, 0, 0, 0, 4, 0, 4, 0, 0, 4, 0, 0, 3, 3);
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

const ANIMAL_SIDE_TABLE: array<f32, 27> = array<f32, 27>(0.3737, 0.4163, 0.7607, 1.4312, 1.5384, 1.6147, 1.8726, 1.4303, 1.7878, 2.0262, 3.4292, 1.5002, 1.8961, 1.6000, 2.5520, 3.3217, 2.4119, 3.0039, 2.2427, 2.5768, 1.5073, 1.5450, 1.9728, 2.6667, 1.2378, 4.7113, 5.5010);
fn animal_side(e: i32) -> f32 { return ANIMAL_SIDE_TABLE[e]; }

const ANIMAL_FOOT_TABLE: array<f32, 27> = array<f32, 27>(0.7066, 0.7066, 0.8330, 0.7066, 0.7269, 0.7246, 0.7669, 0.7428, 0.7428, 0.7428, 0.7672, 0.7556, 0.7838, 0.7161, 0.7264, 0.7259, 0.7255, 0.7539, 0.7290, 0.7066, 0.7720, 0.7066, 0.7476, 0.8130, 0.7371, 0.7806, 0.7290);
fn animal_foot(e: i32) -> f32 { return ANIMAL_FOOT_TABLE[e]; }

const ANIMAL_HIGH_TABLE: array<f32, 27> = array<f32, 27>(0.182, 0.191, 0.619, 0.545, 0.854, 0.887, 1.222, 0.850, 1.062, 1.204, 2.241, 0.938, 1.316, 0.846, 1.413, 1.836, 1.330, 1.866, 1.256, 1.291, 1.003, 0.768, 1.195, 2.041, 0.718, 3.233, 3.081);
fn animal_high(e: i32) -> f32 { return ANIMAL_HIGH_TABLE[e]; }

