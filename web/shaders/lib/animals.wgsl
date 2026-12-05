// The animals' sprites' table, written by web/textures/bake/animals.cjs from animals.json (web/textures/SOURCES.md):
// 27 animals, 245 cells in 25 layers of animals.png (4, 16 or 64 to a layer by the animal's grid); an animal's cells
// by pose (standing, grazing where it grazes, the frames of its walk), each pose's 5 headings (north, north-east, east,
// south-east, south) in turn.
const ANIMALS_N = 27; const ANIMAL_LAYERS = 25; const ANIMAL_HEADINGS = 5;
// Each animal's first layer and its first cell in it, the cells to a side of a layer (its cells' texels: 512 over it), the frames of its walk (none: it stands where it is, and turns), and whether it has a grazing pose.
const ANIMAL_LAYER0_TABLE: array<i32, 27> = array<i32, 27>(0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 3, 4, 4, 5, 5, 5, 6, 6, 7, 8, 9, 9, 10, 11, 11, 12, 18);
fn animal_layer0(e: i32) -> i32 { return ANIMAL_LAYER0_TABLE[e]; }

const ANIMAL_CELL0_TABLE: array<i32, 27> = array<i32, 27>(0, 5, 10, 15, 0, 5, 9, 14, 3, 8, 13, 7, 12, 1, 6, 11, 0, 5, 14, 3, 7, 12, 1, 5, 10, 0, 1);
fn animal_cell0(e: i32) -> i32 { return ANIMAL_CELL0_TABLE[e]; }

const ANIMAL_GRID_TABLE: array<i32, 27> = array<i32, 27>(8, 8, 8, 8, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 2, 2);
fn animal_grid(e: i32) -> i32 { return ANIMAL_GRID_TABLE[e]; }

const ANIMAL_WALK_TABLE: array<i32, 27> = array<i32, 27>(0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 3, 0, 0, 3, 0, 0, 3, 3);
fn animal_walk(e: i32) -> i32 { return ANIMAL_WALK_TABLE[e]; }

const ANIMAL_GRAZE_TABLE: array<bool, 27> = array<bool, 27>(false, false, false, false, false, false, false, false, false, false, true, false, false, false, false, false, false, true, false, false, false, false, false, false, false, true, true);
fn animal_graze(e: i32) -> bool { return ANIMAL_GRAZE_TABLE[e]; }

// Each animal's length, m (nose to rump, standing), the side of its cell where it is that long, m, the height of its foot in the cell (0 its top,
// 1 its bottom) and its own height, m.
const ANIMAL_LEN_TABLE: array<f32, 27> = array<f32, 27>(0.350, 0.400, 0.450, 0.400, 1.400, 1.300, 1.100, 1.200, 1.500, 1.700, 2.100, 1.200, 1.300, 1.500, 2.300, 3.000, 2.100, 2.400, 2.000, 2.500, 1.100, 1.500, 1.500, 1.600, 1.000, 3.200, 4.500);
fn animal_len(e: i32) -> f32 { return ANIMAL_LEN_TABLE[e]; }

const ANIMAL_SIDE_TABLE: array<f32, 27> = array<f32, 27>(0.3737, 0.4163, 0.6059, 0.7607, 1.4587, 1.6423, 1.6712, 1.7279, 2.2145, 2.2501, 3.4207, 1.5002, 1.8961, 1.6000, 2.5520, 3.3217, 2.4119, 3.2507, 2.2427, 2.5768, 1.5073, 1.5450, 2.7544, 2.6667, 1.2378, 4.7149, 5.6958);
fn animal_side(e: i32) -> f32 { return ANIMAL_SIDE_TABLE[e]; }

const ANIMAL_FOOT_TABLE: array<f32, 27> = array<f32, 27>(0.7066, 0.7066, 0.7698, 0.8330, 0.7125, 0.7208, 0.7990, 0.7834, 0.7894, 0.7679, 0.7667, 0.7556, 0.7838, 0.7161, 0.7264, 0.7259, 0.7255, 0.7376, 0.7290, 0.7066, 0.7720, 0.7066, 0.7066, 0.8130, 0.7371, 0.7804, 0.7211);
fn animal_foot(e: i32) -> f32 { return ANIMAL_FOOT_TABLE[e]; }

const ANIMAL_HIGH_TABLE: array<f32, 27> = array<f32, 27>(0.182, 0.191, 0.400, 0.619, 0.758, 0.887, 1.222, 1.197, 1.567, 1.474, 2.231, 0.938, 1.316, 0.846, 1.413, 1.836, 1.330, 1.890, 1.256, 1.291, 1.003, 0.768, 1.176, 2.041, 0.718, 3.233, 3.081);
fn animal_high(e: i32) -> f32 { return ANIMAL_HIGH_TABLE[e]; }

