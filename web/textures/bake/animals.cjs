// node animals.cjs animals.json MODELS OUT [name...]: renders the animals that animals.json lists with the camera and
// light of the plants (sprite.html: the angled view of the map, looking north and down, lit from the north-west) and writes
// what the page needs of them: OUT/animals.png, animals2.png, ... (strips of 512 x 512 layers, at most `STRIP_LAYERS`
// layers a file; an animal's cells are `CLASSES` cells to a side of a layer by how big the animal's frame is, so a layer holds 121, 64, 25, 16 or 9
// of them: the animals of one class follow each other, each class beginning on a layer of its own), OUT/strips.json (naming them under `animals`; a file that is there keeps its other
// groups), OUT/animals.wgsl (the table the shader reads: web/shaders/lib/animals.wgsl) and OUT/animals.json (what the
// page's mapping reads: web/textures/animals.json), OUT/sheet.png (a contact sheet: each animal's standing cells, its
// five headings) and OUT/frames.png (all the cells of each animal, a row each). Then `python3 -I sizes.py OUT` makes the
// files' smaller sides (the mips the page loads from afar: sizes.py) and the files go beside the page with the rest of
// the strips (textures/SOURCES.md).
//
// An animal's cells: for each of its poses (`POSES`: standing, head down where it has the pose, the frames of its walk, the frames of its run,
// lying at rest, lying dead), each frame its headings `HEADINGS` (north, north-east, east, south-east, south: the other three are those mirrored,
// the animal being as it is on both sides), all in one frame and at one scale (sprite.html `animalFrame`), its foot on one point of the cell.
//
// animals.json: { "entries": [ ... ] }, in the order of the cells; each entry: `name` (the library's,
// web/src/animal-form.ts), `title`, `author`, `licence` (CC0 or CC BY 4.0), `source` (the URL), `file` (a glTF or GLB
// model in MODELS), `length_m` (the real length, nose to rump, of the animal as it stands, m), `forward` (the way its
// nose points: "+z" (default), "-z", "+x", "-x"; its up is +y), `stand`, `graze` and `eat` (the pose its head is down in:
// grazing, drinking, and where it eats a kill; `graze` is for an animal that grazes, `eat` for one that does not), `lie` (the pose
// it lies at rest in) (each { clip, t }: an animation's name and the share of its length, then perhaps `bones` ([{ bone, deg }]: the skeleton's bones
// whose names match `bone`, turned `deg` degrees more, sprite.html `turned`); or { bend } (sprite.html `bent`): the model as it
// comes with its front bent down; or { fold } (sprite.html `folded`): its legs folded under it; none: the model as it comes, or the animal has no such pose),
// `leave` (a pattern of the names of the materials the model is baked without), `walk` and `run` ({ clip, frames } or { stride, frames }: a cycle
// sampled in `frames` (2 to `CYCLE_MOST`) even steps, set on the spot, from a clip of the model, or, of a model with no skeleton, its legs
// swung (sprite.html `strided`); none: it has no such pose, and the page draws the nearest it has) and `tint`
// (none, or [r, g, b]: a linear colour its materials' colours are multiplied by).
// Entries whose model is missing from MODELS are left out with a note; with names, only those are baked.
const { chromium } = require('playwright');
const fs = require('fs');
const http = require('http');
const path = require('path');
const [listFile, MODELS, OUT, ...only] = process.argv.slice(2);
// A cell's side, texels; its strip's layer side; at most this many layers a file
// (split.py `STRIP_LAYERS`); the most frames of a walk or a run.
const SIDE = 512, STRIP_LAYERS = 4, CYCLE_MOST = 8;
// The cells to a side of a layer by the metres an animal's frame is wide, [least metres, cells]: a layer holds 64, 25, 16 or 9 cells of
// 46, 64, 102, 128 or 170 texels, so a texel stays within about 0.04 m of the animal's (a small animal needs fewer texels, a big one more).
const CLASSES = [[0, 11], [0.3, 8], [1, 5], [3, 4], [4.5, 3]];
// The headings baked, degrees about the vertical that turn a nose along +z to them (north is -z, east +x), and the turn
// that sets each of a model's `forward` along +z.
const HEADINGS = [180, 135, 90, 45, 0];
const FORWARD_TURN = { '+z': 0, '-z': 180, '+x': -90, '-x': 90 };
// The contact sheet's cell, columns and ground colour.
const SHEET_CELL = 128, SHEET_GROUND = '#6f8a45', SHEET_COLS = +process.env.SHEET_COLS || 8;
const here = __dirname;

// A server of the page (sprite.html), three.js (THREE, the folder holding node_modules/three) and the models.
function serve() {
  const three = process.env.THREE || path.join(here, '..');
  const roots = [['/render/node_modules/', path.join(three, 'node_modules')], ['/render/', here], ['/assets/', MODELS]];
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json' };
  return new Promise(ok => {
    const s = http.createServer((q, r) => {
      const [prefix, dir] = roots.find(([p]) => decodeURIComponent(q.url).startsWith(p)) || [];
      const f = prefix && path.join(dir, decodeURIComponent(q.url).slice(prefix.length));
      if (!f || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
      r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(r);
    }).listen(0, () => ok(s));
  });
}

// The poses, in the order of the cells (web/src/walk/walk-types.ts `Pose`).
const POSES = ['stand', 'head_down', 'walk', 'run', 'lie', 'dead'];
// The poses and the one lookup of the sprites' cells, as the shaders read them (`pose_cell`).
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

// The pose animal \`ent\` is drawn in for \`pose\`: the pose, or where its model has none, the nearest it has (a run as its walk, any other as standing).
fn pose_drawn(ent: i32, pose: i32) -> i32 {
  var p = pose;
  if (p == POSE_RUN && pose_frames(ent, p) == 0) { p = POSE_WALK; }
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

// The first cell of animal \`ent\`'s pose \`pose\`, and how high the animal is in cell \`k\`: its own height standing, its thickness lying dead, its
// height lying at rest (the shadow's).
fn animal_cell_high(ent: i32, k: i32) -> f32 {
  let dead = k >= pose_first(ent, POSE_DEAD) * ANIMAL_HEADINGS;
  let lie = pose_frames(ent, POSE_LIE) > 0 && k >= pose_first(ent, POSE_LIE) * ANIMAL_HEADINGS && !dead;
  return select(select(animal_high(ent), animal_lie_high(ent), lie), animal_dead_high(ent), dead);
}
`;
// A table as one array of the program's and its reader.
const wgslTable = (name, type, values) => `const ${name.toUpperCase()}_TABLE: array<${type}, ${values.length}> = array<${type}, ${values.length}>(${values.join(', ')});\nfn ${name}(e: i32) -> ${type} { return ${name.toUpperCase()}_TABLE[e]; }\n`;

(async () => {
  const list = JSON.parse(fs.readFileSync(listFile)).entries;
  const wanted = list.filter(e => (!only.length || only.includes(e.name)) && (fs.existsSync(path.join(MODELS, e.file)) || (console.log('missing', e.name, e.file), false)));
  const server = await serve();
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 1100, height: 1100 } });
  p.on('console', m => { if (m.type() === 'error') console.log('ERR', m.text()); });
  p.on('pageerror', e => console.log('PAGEERR', e.message));
  await p.goto(`http://localhost:${server.address().port}/render/sprite.html`);
  await p.waitForFunction(() => window.ready === true);
  // Each animal's poses and frame first, then its cells where its class's layers have room.
  const framed = [];
  for (const e of wanted) {
    for (const c of [e.walk, e.run]) if (c && (c.frames > CYCLE_MOST || c.frames < 2)) throw new Error(`${e.name}: a cycle of 2 to ${CYCLE_MOST} frames`);
    // A cycle's frames: a clip sampled in even steps, or the legs swung of a model with no skeleton, set on the spot.
    const cycle = c => !c ? [] : Array.from({ length: c.frames }, (_, k) => (c.clip ? { clip: c.clip, t: k / c.frames, inplace: true } : { ...(e.stand ?? {}), stride: { ...c.stride, phase: k / c.frames } }));
    // The poses in the order of the cells (`POSES`): standing, the head-down pose (grazing, or eating where it takes prey), the frames of its walk and of its run, lying at rest,
    // lying dead (the standing pose laid on its side, sprite.html `lie`).
    // (A pose with no clip of its own, a bend or a fold, is made of the standing pose, so it shares its root's orientation.)
    const ofStand = p => (p.clip ? p : { ...(e.stand ?? {}), ...p });
    const down = e.graze ?? e.eat;
    const sets = [[e.stand ?? null], down ? [ofStand(down)] : [], cycle(e.walk), cycle(e.run), e.lie ? [{ ...ofStand(e.lie), lying: true, ...(e.lie.clip ? { inplace: true } : {}) }] : [], [{ ...(e.stand ?? {}), dead: true }]];
    const poses = sets.flat();
    const base = { ...e, animal: true };
    const frame = await p.evaluate(([s, poses]) => window.animalFrame(s, poses), [base, poses]);
    const unit = e.length_m / frame.length, side_m = frame.side * unit;
    framed.push({ e, sets, poses, base, frame, unit, side_m, grid: CLASSES.filter(([m]) => side_m >= m).pop()[1] });
  }
  const layers = [], baked = [], cells = [];
  for (const grid of [...new Set(CLASSES.map(c => c[1]))]) {
    const per = grid * grid, px = Math.floor(SIDE / grid);
    let layer = null;
    for (const f of framed.filter(f => f.grid === grid)) {
      const t = Date.now();
      const open = layer && layer.cells.length < per, first = open ? layer.cells.length : 0, layer0 = layers.length - (open ? 1 : 0);
      const mine = [];
      for (const pose of f.poses) {
        for (const heading of HEADINGS) {
          const i = await p.evaluate(([s, c]) => window.animalCell(s, c), [{ ...f.base, pose, turn: FORWARD_TURN[f.e.forward || '+z'] + heading, middle: f.frame.middle, frame: f.frame }, px]);
          if (!layer || layer.cells.length === per) layers.push(layer = { cells: [], per });
          layer.cells.push([i, 'leafy']);
          mine.push(i);
        }
      }
      cells.push(...mine);
      baked.push({ ...f.e, order: list.indexOf(f.e), layer0, cell0: first, grid, cells: mine, frames: f.sets.map(x => x.length), side_m: f.side_m, foot: f.frame.foot, high_m: f.frame.height * f.unit, lie_m: f.frame.lie * f.unit, dead_m: f.frame.dead * f.unit, graze: !!f.e.graze });
      console.log('baked', f.e.name, 'cells', mine.length, 'of', px, 'px, side', f.side_m.toFixed(2), 'm, high', (f.frame.height * f.unit).toFixed(2), 'm, model length', f.frame.length.toFixed(2), (Date.now() - t) / 1000, 's');
    }
    layer = null;
  }
  // The animals in the order of the list, as the tables and animals.json hold them.
  baked.sort((x, y) => x.order - y.order);
  // The strips: each file holds `STRIP_LAYERS` layers.
  const names = [];
  for (let at = 0; at < layers.length; at += STRIP_LAYERS) {
    const png = Buffer.from((await p.evaluate(([l, side]) => window.layers(l, side), [layers.slice(at, at + STRIP_LAYERS), SIDE])).split(',')[1], 'base64');
    names.push(`animals${names.length ? names.length + 1 : ''}.png`);
    fs.writeFileSync(path.join(OUT, names[names.length - 1]), png);
  }
  const named = fs.existsSync(path.join(OUT, 'strips.json')) ? JSON.parse(fs.readFileSync(path.join(OUT, 'strips.json'))) : {};
  named.animals = names;
  fs.writeFileSync(path.join(OUT, 'strips.json'), JSON.stringify(named, null, 1) + '\n');
  // Each animal's poses: the first frame of each pose (counted in poses: a frame has `HEADINGS.length` cells) and how many frames it has (none: the model has no such pose).
  const posesOf = e => e.frames.map((n, k) => ({ first: e.frames.slice(0, k).reduce((a, c) => a + c, 0), frames: n }));
  fs.writeFileSync(path.join(OUT, 'animals.json'), JSON.stringify({ entries: baked.map(e => ({ name: e.name, length_m: e.length_m, graze: e.graze, poses: Object.fromEntries(POSES.map((name, k) => [name, posesOf(e)[k]])) })) }, null, 1) + '\n');
  const f = (v, d) => v.toFixed(d);
  const poseTable = (name, key) => `const ${name.toUpperCase()}_TABLE: array<i32, ${baked.length * POSES.length}> = array<i32, ${baked.length * POSES.length}>(${baked.flatMap(e => posesOf(e).map(q => q[key])).join(', ')});\n`;
  fs.writeFileSync(path.join(OUT, 'animals.wgsl'), [
    '// The animals\' sprites\' table, written by web/textures/bake/animals.cjs from animals.json (web/textures/SOURCES.md):',
    `// ${baked.length} animals, ${cells.length} cells in ${layers.length} layers of animals.png (4, 16 or 64 to a layer by the animal's grid); an animal's cells`,
    `// by pose (${POSES.join(', ')}), a pose's frames one after another, each frame's ${HEADINGS.length} headings (north, north-east, east,`,
    '// south-east, south) in turn.',
    `const ANIMALS_N = ${baked.length}; const ANIMAL_LAYERS = ${layers.length}; const ANIMAL_HEADINGS = ${HEADINGS.length};`,
    ...(baked.length ? [
      '// Each animal\'s first layer and its first cell in it, the cells to a side of a layer (its cells\' texels: 512 over it), and whether it grazes with its head down.',
      wgslTable('animal_layer0', 'i32', baked.map(e => e.layer0)),
      wgslTable('animal_cell0', 'i32', baked.map(e => e.cell0)),
      wgslTable('animal_grid', 'i32', baked.map(e => e.grid)),
      wgslTable('animal_grazes', 'bool', baked.map(e => e.graze)),
      '// For each animal and each pose (`POSE_*`, `POSES_N` a row), the first frame of the pose (counted in poses) and the frames it has (none: no such pose).',
      poseTable('animal_pose_first', 'first') + poseTable('animal_pose_frames', 'frames'),
      '// The frames of animal `e`\'s walk (none: it stands where it is, and turns).',
      'fn animal_walk(e: i32) -> i32 { return pose_frames(e, POSE_WALK); }',
      '// Each animal\'s length, m (nose to rump, standing), the side of its cell where it is that long, m, the height of its foot in the cell (0 its top,',
      '// 1 its bottom) and its own height, m.',
      wgslTable('animal_len', 'f32', baked.map(e => f(e.length_m, 3))),
      wgslTable('animal_side', 'f32', baked.map(e => f(e.side_m, 4))),
      wgslTable('animal_foot', 'f32', baked.map(e => f(e.foot, 4))),
      wgslTable('animal_high', 'f32', baked.map(e => f(e.high_m, 3))),
      '// Each animal\'s height lying at rest, and its thickness lying dead (its height with its back to one side), m.',
      wgslTable('animal_lie_high', 'f32', baked.map(e => f(e.lie_m || e.high_m, 3))),
      wgslTable('animal_dead_high', 'f32', baked.map(e => f(e.dead_m, 3))),
    ] : [
      'const ANIMAL_POSE_FIRST_TABLE: array<i32, 6> = array<i32, 6>(0, 0, 0, 0, 0, 0);', 'const ANIMAL_POSE_FRAMES_TABLE: array<i32, 6> = array<i32, 6>(1, 0, 0, 0, 0, 1);',
      'fn animal_layer0(e: i32) -> i32 { return 0; }', 'fn animal_cell0(e: i32) -> i32 { return 0; }', 'fn animal_grid(e: i32) -> i32 { return 1; }', 'fn animal_walk(e: i32) -> i32 { return 0; }', 'fn animal_grazes(e: i32) -> bool { return false; }',
      'fn animal_len(e: i32) -> f32 { return 1.0; }', 'fn animal_dead_high(e: i32) -> f32 { return 1.0; }', 'fn animal_lie_high(e: i32) -> f32 { return 1.0; }', 'fn animal_side(e: i32) -> f32 { return 1.0; }', 'fn animal_foot(e: i32) -> f32 { return 1.0; }', 'fn animal_high(e: i32) -> f32 { return 1.0; }',
    ]),
  ].join('\n') + '\n' + POSE_CELL);
  // The sheets: the animals' standing cells, and all of each animal's cells.
  const sheet = (rows, cols) => p.evaluate(([rows, cols, size, ground]) => {
    const cv = document.createElement('canvas'), n = rows.length;
    cv.width = cols * size; cv.height = Math.ceil(n / cols) * size;
    const g = cv.getContext('2d'); g.fillStyle = ground; g.fillRect(0, 0, cv.width, cv.height);
    rows.forEach((i, k) => g.drawImage(window.cellCanvas(i), (k % cols) * size, Math.floor(k / cols) * size, size, size));
    return cv.toDataURL('image/png');
  }, [rows, cols, SHEET_CELL, SHEET_GROUND]);
  await p.evaluate(() => { window.cellCanvas = i => window.cellOfCanvas(i); });
  const save = async (name, rows, cols) => fs.writeFileSync(path.join(OUT, name), Buffer.from((await sheet(rows, cols)).split(',')[1], 'base64'));
  if (baked.length) {
    await save('sheet.png', baked.flatMap(e => e.cells.slice(0, HEADINGS.length)), HEADINGS.length * 3);
    for (const e of baked) await save(`cells_${e.name}.png`, e.cells, HEADINGS.length);
  }
  console.log(baked.length, 'animals,', cells.length, "cells,", layers.length, "layers in", names.length, 'files');
  await b.close();
  server.close();
})();
