// The animals' sprites' table, written by web/textures/bake/animals.cjs from animals.json (web/textures/SOURCES.md):
// 26 animals, 220 cells in 24 layers of animals.png (4, 16 or 64 to a layer by the animal's grid); an animal's cells
// by pose (standing, grazing where it grazes, the frames of its walk), each pose's 5 headings (north, north-east, east,
// south-east, south) in turn.
const ANIMALS_N = 26; const ANIMAL_LAYERS = 24; const ANIMAL_HEADINGS = 5;
// Each animal's first layer and its first cell in it, the cells to a side of a layer (its cells' texels: 512 over it), the frames of its walk (none: it stands where it is, and turns), and whether it has a grazing pose.
const ANIMAL_LAYER0_TABLE: array<i32, 26> = array<i32, 26>(0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 7, 7, 9, 9, 9, 10, 11, 17);
fn animal_layer0(e: i32) -> i32 { return ANIMAL_LAYER0_TABLE[e]; }

const ANIMAL_CELL0_TABLE: array<i32, 26> = array<i32, 26>(0, 5, 10, 15, 0, 5, 9, 14, 3, 8, 13, 2, 7, 12, 1, 6, 11, 0, 9, 14, 2, 7, 12, 1, 0, 1);
fn animal_cell0(e: i32) -> i32 { return ANIMAL_CELL0_TABLE[e]; }

const ANIMAL_GRID_TABLE: array<i32, 26> = array<i32, 26>(8, 8, 8, 8, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 2, 2);
fn animal_grid(e: i32) -> i32 { return ANIMAL_GRID_TABLE[e]; }

const ANIMAL_WALK_TABLE: array<i32, 26> = array<i32, 26>(0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 3, 0, 0, 0, 0, 3, 3);
fn animal_walk(e: i32) -> i32 { return ANIMAL_WALK_TABLE[e]; }

const ANIMAL_GRAZE_TABLE: array<bool, 26> = array<bool, 26>(false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, true, false, false, false, false, false, false, true, true);
fn animal_graze(e: i32) -> bool { return ANIMAL_GRAZE_TABLE[e]; }

// Each animal's length, m (nose to rump, standing), the side of its cell where it is that long, m, the height of its foot in the cell (0 its top,
// 1 its bottom) and its own height, m.
const ANIMAL_LEN_TABLE: array<f32, 26> = array<f32, 26>(0.350, 0.400, 0.450, 0.400, 1.400, 1.300, 1.100, 1.200, 1.500, 1.800, 2.100, 1.200, 1.300, 1.500, 2.300, 3.000, 2.100, 2.400, 2.000, 2.500, 1.100, 1.400, 1.200, 1.600, 3.200, 4.500);
fn animal_len(e: i32) -> f32 { return ANIMAL_LEN_TABLE[e]; }

const ANIMAL_SIDE_TABLE: array<f32, 26> = array<f32, 26>(0.3737, 0.4163, 0.6059, 0.7607, 1.4587, 1.6423, 1.6712, 1.7279, 2.2145, 3.2496, 3.1306, 1.5002, 1.8961, 1.6000, 2.5520, 3.3217, 2.4119, 3.2507, 2.2427, 2.5768, 1.3140, 1.6473, 2.0650, 2.7887, 4.7149, 5.6958);
fn animal_side(e: i32) -> f32 { return ANIMAL_SIDE_TABLE[e]; }

const ANIMAL_FOOT_TABLE: array<f32, 26> = array<f32, 26>(0.7066, 0.7066, 0.7698, 0.8330, 0.7125, 0.7208, 0.7990, 0.7834, 0.7894, 0.8136, 0.7919, 0.7556, 0.7838, 0.7161, 0.7264, 0.7259, 0.7255, 0.7376, 0.7290, 0.7066, 0.7449, 0.7368, 0.8169, 0.8204, 0.7804, 0.7211);
fn animal_foot(e: i32) -> f32 { return ANIMAL_FOOT_TABLE[e]; }

const ANIMAL_HIGH_TABLE: array<f32, 26> = array<f32, 26>(0.182, 0.191, 0.400, 0.619, 0.758, 0.887, 1.222, 1.197, 1.567, 2.491, 2.234, 0.938, 1.316, 0.846, 1.413, 1.836, 1.330, 1.890, 1.256, 1.291, 0.787, 0.954, 1.600, 2.185, 3.233, 3.081);
fn animal_high(e: i32) -> f32 { return ANIMAL_HIGH_TABLE[e]; }

