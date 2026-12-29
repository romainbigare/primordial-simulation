// The shared WGSL sprite tables, from the same entries as animals.json.
const POSES = ['stand', 'head_down', 'walk', 'run', 'lie', 'dead'];
const POSE_CELL = `
// The poses an animal is drawn in (web/src/walk/walk-types.ts \`Pose\`), the order of its cells.
const POSE_STAND = 0; const POSE_HEAD_DOWN = 1; const POSE_WALK = 2; const POSE_RUN = 3; const POSE_LIE = 4; const POSE_DEAD = 5; const POSES_N = ${POSES.length};

// A sprite cell of an animal and whether it is mirrored: the sprites hold the headings from the north through the east to the south,
// the others are those turned the other way about.
struct Cell { k: i32, mirror: bool }

// The frames animal \`ent\` has of pose \`pose\` (\`POSE_*\`): none where its model has no such pose.
fn pose_frames(ent: i32, pose: i32) -> i32 { return ANIMAL_POSE_FRAMES_TABLE[ent * POSES_N + pose]; }

// The first of the frames of pose \`pose\` of animal \`ent\`, counted in poses (a pose's frame has \`ANIMAL_HEADINGS\` cells).
fn pose_first(ent: i32, pose: i32) -> i32 { return ANIMAL_POSE_FIRST_TABLE[ent * POSES_N + pose]; }

// The pose animal \`ent\` is drawn in for \`pose\`: the pose, or where its model has none or its pack is not loaded (the run's, until a chase begins), the nearest it has (a run as its walk, any other as standing).
fn pose_drawn(ent: i32, pose: i32) -> i32 {
  var p = pose;
  if (p == POSE_RUN && (pose_frames(ent, p) == 0 || !cell_loaded(ent, pose_first(ent, p) * ANIMAL_HEADINGS))) { p = POSE_WALK; }
  return select(p, POSE_STAND, pose_frames(ent, p) == 0);
}

// The one lookup of the animals' sprites: the cell of animal \`ent\` in pose \`pose\` (\`POSE_*\`), at frame \`frame\` of the pose's cycle,
// heading along \`h\` (east, south).
fn pose_cell(ent: i32, pose: i32, frame: i32, h: vec2f) -> Cell {
  let p = pose_drawn(ent, pose);
  let at = pose_first(ent, p) + frame % max(pose_frames(ent, p), 1);
  var s = i32(round(atan2(h.x, -h.y) * f32(HEADINGS) / WANDER_TAU));
  if (s < 0) { s += HEADINGS; }
  let mirror = s > HEADINGS / 2;
  return Cell(at * ANIMAL_HEADINGS + select(s, HEADINGS - s, mirror), mirror);
}

// Where cell \`k\` of animal \`ent\` is kept now (web/src/animal-store.ts writes the lookup \`animal_lookup\`, two texels a cell): its box in the animal's frame (\`frame\`
// texels a side at the size loaded, which \`animal_side\` m cover), \`lo\` its corner and \`size\` its size, texels; in the array of the sprites, its layer and its corner there, texels.
// A cell whose pack is not loaded has no frame (0).
struct CellBox { lo: vec2f, size: vec2f, at: vec2f, layer: i32, frame: f32 }
fn cell_box(ent: i32, k: i32) -> CellBox {
  let n = 2 * (animal_cell_first(ent) + k);
  let a = textureLoad(animal_lookup, vec2i(n % ANIMAL_LOOKUP_ACROSS, n / ANIMAL_LOOKUP_ACROSS), 0);
  let b = textureLoad(animal_lookup, vec2i((n + 1) % ANIMAL_LOOKUP_ACROSS, (n + 1) / ANIMAL_LOOKUP_ACROSS), 0);
  return CellBox(b.xy, b.zw, a.yz, i32(a.x), a.w);
}

// Whether cell \`k\` of animal \`ent\` is in the array.
fn cell_loaded(ent: i32, k: i32) -> bool { return cell_box(ent, k).frame > 0.0; }

// The first cell of animal \`ent\`'s pose \`pose\`, and how high the animal is in cell \`k\`: its own height standing, its thickness lying dead, its
// height lying at rest (the shadow's).
fn animal_cell_high(ent: i32, k: i32) -> f32 {
  let dead = k >= pose_first(ent, POSE_DEAD) * ANIMAL_HEADINGS;
  let lie = pose_frames(ent, POSE_LIE) > 0 && k >= pose_first(ent, POSE_LIE) * ANIMAL_HEADINGS && !dead;
  return select(select(animal_high(ent), animal_lie_high(ent), lie), animal_dead_high(ent), dead);
}
`;
const table = (name, type, values) => `const ${name.toUpperCase()}_TABLE: array<${type}, ${values.length}> = array<${type}, ${values.length}>(${values.join(', ')});\nfn ${name}(e: i32) -> ${type} { return ${name.toUpperCase()}_TABLE[e]; }\n`;
function generate(entries) {
  const f = (v,d) => Number(v).toFixed(d), n=entries.length;
  const pose = (name,key) => `const ${name.toUpperCase()}_TABLE: array<i32, ${n*POSES.length}> = array<i32, ${n*POSES.length}>(${entries.flatMap(s => POSES.map(p => s.poses[p][key])).join(', ')});\n`;
  return [
    '// The shared sprite table, written by web/textures/bake/animal-tables.cjs from animals.json.',
    `const ANIMALS_N = ${n}; const ANIMAL_HEADINGS = 5;`,
    '@group(0) @binding(41) var animal_lookup: texture_2d<f32>;',
    table('animal_cell_first','i32',entries.map(s=>s.first)),
    pose('animal_pose_first','first'),pose('animal_pose_frames','frames'),
    table('animal_len','f32',entries.map(s=>f(s.length_m,3))),
    table('animal_side','f32',entries.map(s=>f(s.side_m,4))),
    table('animal_foot','f32',entries.map(s=>f(s.foot,4))),
    table('animal_high','f32',entries.map(s=>f(s.high,3))),
    table('animal_lie_high','f32',entries.map(s=>f(s.lie,3))),
    table('animal_dead_high','f32',entries.map(s=>f(s.dead,3))),
    POSE_CELL,
  ].join('\n');
}
module.exports = { generate };
if (require.main === module) {
  const fs = require('fs');
  fs.writeFileSync(process.argv[3], generate(JSON.parse(fs.readFileSync(process.argv[2])).entries));
}
