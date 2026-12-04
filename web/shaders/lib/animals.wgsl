// The animals' sprites' table, written by web/textures/bake/animals.cjs from animals.json (web/textures/SOURCES.md):
// 11 animals, 6 cells each (standing, grazing, the frames of the walk), four to a layer of animals.png.
const ANIMALS_N = 11; const ANIMAL_LAYERS = 17; const ANIMAL_FRAMES = 6;
// Each animal's length, as a share of its cell (its head up).
const ANIMAL_H_TABLE: array<f32, 11> = array<f32, 11>(0.9375, 0.9375, 0.9375, 0.9119, 0.9375, 0.8876, 0.9375, 0.9375, 0.8895, 0.9279, 0.9091);
fn animal_h(e: i32) -> f32 { return ANIMAL_H_TABLE[e]; }

// Each animal's frames of walk (none: it stands where it is), and whether it has a grazing pose.
const ANIMAL_WALK_TABLE: array<i32, 11> = array<i32, 11>(0, 0, 0, 4, 0, 4, 4, 0, 4, 4, 4);
fn animal_walk(e: i32) -> i32 { return ANIMAL_WALK_TABLE[e]; }

const ANIMAL_GRAZE_TABLE: array<bool, 11> = array<bool, 11>(false, false, false, false, false, false, false, false, true, true, true);
fn animal_graze(e: i32) -> bool { return ANIMAL_GRAZE_TABLE[e]; }

