// node animals.cjs animals.json MODELS OUT [name...]: renders the animals that animals.json lists with the camera and
// light of the plants (sprite.html: the angled view of the map, looking north and down, lit from the north-west) and writes
// what the page needs of them: for each animal its packs of cells, each at each size it is baked at, OUT/animals/<name>-<pack>-<size>.png
// (animal-pack.cjs: the cells' boxes shelved in one image, the pack's table in a chunk of its own); OUT/strips.json (a file that is there loses
// its `animals` group, which the packs replace), OUT/animals.wgsl (the table the shader reads: web/shaders/lib/animals.wgsl) and OUT/animals.json
// (what the page's mapping reads: web/textures/animals.json). Then `python3 -I icons.py OUT` makes the icons, and the files go beside the page with
// the rest of the textures (textures/SOURCES.md).
//
// An animal's cells: for each of its poses (`POSES`: standing, head down where it has the pose, the frames of its walk, the frames of its run,
// lying at rest, lying dead), each frame its headings `HEADINGS` (north, north-east, east, south-east, south: the other three are those mirrored,
// the animal being as it is on both sides), all in one frame and at one scale (sprite.html `animalFrame`), its foot on one point of the frame. A cell is
// kept as its box only: the texels its cover fills, with `PAD` clear texels about them, on the corner of a multiple of `ALIGN` of the frame (animal-pack.cjs `boxAt`).
// The cells are in two packs: `base` (standing, head down, walk, lying at rest, lying dead) and `run` (the run, which the page loads when a chase begins;
// until then a run shows the walk). Each pack is made at the sizes `SIZES` up to the animal's largest (`largestSize`): the size is how many texels long the
// animal's body is, and the frame is as many as its side holds. The cells are rendered once at the largest size and halved to the others (so a size is the
// mip level of the one above, as the page makes them), each box kept premultiplied by its cover, in linear light, as the sRGB byte of it (the sampler filters light,
// so a texel at the edge is the cover's share of the colour, not a dark mix), its edge texels' straight colour first that of the solid texels beside them
// (`premultiplied`), so a thin cover does not leave dark specks. A walk's cycle starts at the pose nearest the standing one (sprite.html `nearestStanding`).
//
// An entry with `sprites` false is a kind too small to be seen on the map (web/src/animal-form.ts `drawnKind`): only its standing pose is rendered, into OUT/icons/ for
// `icons.py`, and it has no cells: it is in the library and the icons' sheet, not among the sprites.
//
// animals.json: { "entries": [ ... ] }, in the order of the cells; each entry: `name` (the library's,
// web/src/animal-form.ts), `title`, `author`, `licence` (CC0 or CC BY 4.0), `source` (the URL), `file` (a glTF or GLB
// model in MODELS), `length_m` (the real length, nose to rump, of the animal as it stands, m), `forward` (the way its
// nose points: "+z" (default), "-z", "+x", "-x"; its up is +y), `stand`, `graze` and `eat` (the pose its head is down in:
// grazing, drinking, and where it eats a kill; `graze` is for an animal that grazes, `eat` for one that does not), `lie` (the pose
// it lies at rest in) (each { clip, t }: an animation's name and the share of its length, then perhaps `bones` ([{ bone, deg }]: the skeleton's bones
// whose names match `bone`, turned `deg` degrees more, sprite.html `turned`); or { bend } (sprite.html `bent`): the model as it
// comes with its front bent down; or { fold } (sprite.html `folded`): its legs folded under it; none: the model as it comes, or the animal has no such pose),
// `graze` may have a `cycle` ([{ t, by }], three entries: the frames of its head-down pose, the head in the grass first and each after it lifted more, the standing pose being the head right up; each
// entry's `t` (a clip's time) and `by` (the share of the `deg` of its `bones` and of its `bend` that is kept, sprite.html `posed`) laid over the pose),
// `leave` (a pattern of the names of the materials the model is baked without), `walk` and `run` ({ clip, frames } or { stride, frames }: a cycle
// sampled in `frames` (2 to `CYCLE_MOST`) even steps, set on the spot, from a clip of the model, or, of a model with no skeleton, its legs
// swung, its body rising and its head nodding (sprite.html `strided`, `bobbed`); none: it has no such pose, and the page draws the nearest it has) and `tint`
// (none, or [r, g, b]: a linear colour its materials' colours are multiplied by).
// Entries whose model is missing from MODELS are left out with a note; with names, only those are baked. An animal whose packs are in OUT/done/<name>.json is not baked again.
const { chromium } = require('playwright');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { SIZES, ALIGN, PACK_WIDTH, largestSize, boxAt, premultiplied, halved, cropped, shelved, tableChunk, png, roundTo, mealEnds } = require('./animal-pack.cjs');
const [listFile, MODELS, OUT, ...only] = process.argv.slice(2);
// The most frames of a walk or a run.
const CYCLE_MOST = 8;
// A frame's side while the boxes are found, texels; the most texels a frame is wide (a box's corner is kept in 16 bits); the poses of a cycle tried for the one nearest standing.
const PROBE = 256, FRAME_MOST = 1000, STAND_STEPS = 32;
// The texels of the smallest size (`SIZES`): every other is a power of two times it.
const SMALLEST = SIZES[0];
// The headings baked, degrees about the vertical that turn a nose along +z to them (north is -z, east +x), and the turn
// that sets each of a model's `forward` along +z.
const HEADINGS = [180, 135, 90, 45, 0];
const FORWARD_TURN = { '+z': 0, '-z': 180, '+x': -90, '-x': 90 };
const here = __dirname;

// A server of the page (sprite.html), three.js (THREE, the folder holding node_modules/three) and the models.
function serve() {
  const three = process.env.THREE || path.join(here, '..');
  const roots = [['/render/node_modules/', path.join(three, 'node_modules')], ['/render/', here], ['/assets/', MODELS]];
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.png': 'image/png', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json' };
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

// The poses, in the order of the cells (web/src/walk/walk-types.ts `Pose`), and the packs: the poses each holds.
const POSES = ['stand', 'head_down', 'walk', 'run', 'lie', 'dead'];
const PACKS = { base: ['stand', 'head_down', 'walk', 'lie', 'dead'], run: ['run'] };
// The poses and the lookups of the sprites' cells, as the shaders read them (`pose_cell`, `cell_box`).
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
// A table as one array of the program's and its reader.
const wgslTable = (name, type, values) => `const ${name.toUpperCase()}_TABLE: array<${type}, ${values.length}> = array<${type}, ${values.length}>(${values.join(', ')});\nfn ${name}(e: i32) -> ${type} { return ${name.toUpperCase()}_TABLE[e]; }\n`;

// The cells of each pose of an animal in order: [first, frames] of each pose of `POSES`, from the poses it has (`sets`).
const posesOf = sets => sets.map((x, k) => ({ first: sets.slice(0, k).reduce((n, c) => n + c.length, 0), frames: x.length }));
// The ranges [first cell, cells] a pack holds of an animal with poses `poses`.
const rangesOf = (poses, pack) => PACKS[pack].map(n => poses[POSES.indexOf(n)]).filter(p => p.frames > 0).map(p => [p.first * HEADINGS.length, p.frames * HEADINGS.length]);

// The cells of animal `a` at each size, each pack's boxes with their pixels: rendered at the animal's largest size and halved down.
async function bakeAnimal(p, a) {
  const { e, cells, probeSide } = a, top = largestSize(e.length_m), ratio = top / SMALLEST;
  // The frame's side at each size: whole at every size (the largest is a multiple of `ratio`).
  const frameTop = roundTo(Math.round((top * a.side_m) / e.length_m), true, ratio);
  if (frameTop > FRAME_MOST) throw new Error(`${e.name}: a frame of ${frameTop} texels`);
  const sizes = SIZES.filter(s => s <= top), frameOf = s => (frameTop * s) / top;
  const at = cells.map(c => sizes.map(s => ({ size: s, box: boxAt(c.probe, probeSide, frameOf(s)) })));
  const pixels = cells.map(() => ({}));
  for (const [i, c] of cells.entries()) {
    // The region of the largest size's frame all the sizes' boxes lie in, on a multiple of the texels the smallest size's alignment is there.
    const lo = [0, 1].map(d => roundTo(Math.min(...at[i].map(b => (b.box.lo[d] * top) / b.size)), false, ALIGN * ratio));
    const hi = [0, 1].map(d => roundTo(Math.max(...at[i].map(b => ((b.box.lo[d] + b.box.size[d]) * top) / b.size)), true, ALIGN * ratio));
    let [w, h] = [hi[0] - lo[0], hi[1] - lo[1]];
    let px = premultiplied(Buffer.from(await p.evaluate(([s, side, box]) => window.animalPixels(s, side, box), [c.spec, frameTop, { x: lo[0], y: lo[1], w, h }]), 'base64'), w, h);
    for (let s = top, k = 0; s >= SMALLEST; s /= 2, k++) {
      const b = at[i].find(x => x.size === s);
      if (b) pixels[i][s] = cropped(px, w, [b.box.lo[0] - lo[0] / 2 ** k, b.box.lo[1] - lo[1] / 2 ** k, b.box.size[0], b.box.size[1]]);
      if (s > SMALLEST) { px = halved(px, w, h); w /= 2; h /= 2; }
    }
  }
  return { sizes, frameOf, at, pixels };
}

// Write animal `a`'s pack files (`bakeAnimal`'s `made`); the cost of each pack at each size: the texels of its cells' boxes, the sum of their widths and heights, and their number.
function writePacks(a, made, poses, folder) {
  const cost = {};
  for (const pack of Object.keys(PACKS)) {
    const ranges = rangesOf(poses, pack), ks = ranges.flatMap(([first, n]) => Array.from({ length: n }, (_, j) => first + j));
    if (!ks.length) continue;
    cost[pack] = made.sizes.map(s => {
      const items = ks.map(k => ({ size: made.at[k].find(b => b.size === s).box.size, lo: made.at[k].find(b => b.size === s).box.lo, k }));
      const height = shelved(items), image = Buffer.alloc(4 * PACK_WIDTH * height);
      for (const it of items) for (let y = 0; y < it.size[1]; y++) made.pixels[it.k][s].copy(image, 4 * ((it.at[1] + y) * PACK_WIDTH + it.at[0]), 4 * y * it.size[0], 4 * (y + 1) * it.size[0]);
      const file = `${a.e.name}-${pack}-${s}.png`;
      fs.writeFileSync(path.join(OUT, folder, file), png(PACK_WIDTH, height, image, tableChunk(made.frameOf(s), items)));
      // (The page adds the clear texels it leaves about a cell: texels + gap * edge + gap^2 * cells.)
      return [items.reduce((n, it) => n + it.size[0] * it.size[1], 0), items.reduce((n, it) => n + it.size[0] + it.size[1], 0), items.length];
    });
  }
  return cost;
}

(async () => {
  const list = JSON.parse(fs.readFileSync(listFile)).entries;
  const wanted = list.filter(e => (!only.length || only.includes(e.name)) && (fs.existsSync(path.join(MODELS, e.file)) || (console.log('missing', e.name, e.file), false)));
  if (!wanted.length) throw new Error('no animal to bake');
  for (const d of ['animals', 'icons', 'done']) fs.mkdirSync(path.join(OUT, d), { recursive: true });
  const server = await serve();
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 1100, height: 1100 } });
  p.on('console', m => { if (m.type() === 'error') console.log('ERR', m.text()); });
  p.on('pageerror', e => console.log('PAGEERR', e.message));
  await p.goto(`http://localhost:${server.address().port}/render/sprite.html`);
  await p.waitForFunction(() => window.ready === true);
  // Each animal's poses and frame first, then its cells' boxes at a `PROBE` frame (kept in OUT/probes.json as they are found, so a bake that stops goes on from them).
  const kept = path.join(OUT, 'probes.json'), probes = fs.existsSync(kept) ? JSON.parse(fs.readFileSync(kept)) : {};
  const summaries = [];
  for (const e of wanted) {
    const doneFile = path.join(OUT, 'done', `${e.name}.json`);
    if (fs.existsSync(doneFile)) { summaries.push(JSON.parse(fs.readFileSync(doneFile))); console.log('done before', e.name); continue; }
    const t = Date.now();
    for (const c of [e.walk, e.run]) if (c && (c.frames > CYCLE_MOST || c.frames < 2)) throw new Error(`${e.name}: a cycle of 2 to ${CYCLE_MOST} frames`);
    const base = { ...e, animal: true };
    // The walk begins at the pose nearest the standing one (the middle of the standing pose's box is the frame's: `animalFrame`).
    const known = probes[e.name];
    const middle = known ? known.middle : (await p.evaluate(([s, poses]) => window.animalFrame(s, poses), [base, [e.stand ?? null]])).middle;
    const near = known ? known.near : e.walk ? await p.evaluate(([s, stand, cycle, n]) => window.nearestStanding(s, stand, cycle, n), [{ ...base, middle }, e.stand ?? null, e.walk.clip ? { clip: e.walk.clip } : { stride: e.walk.stride }, STAND_STEPS]) : 0;
    // A cycle's frames: a clip sampled in even steps, or the legs swung of a model with no skeleton, set on the spot.
    const cycle = (c, from) => !c ? [] : Array.from({ length: c.frames }, (_, k) => { const at = from + k / c.frames; return c.clip ? { clip: c.clip, t: at % 1, inplace: true } : { ...(e.stand ?? {}), stride: { ...c.stride, phase: at } }; });
    // The poses in the order of the cells (`POSES`): standing, the head-down pose (grazing, or eating where it takes prey), the frames of its walk and of its run, lying at rest,
    // lying dead (the standing pose laid on its side, sprite.html `lie`).
    // (A pose with no clip of its own, a bend or a fold, is made of the standing pose, so it shares its root's orientation.)
    const ofStand = q => (q.clip ? q : { ...(e.stand ?? {}), ...q });
    const down = e.graze ?? e.eat;
    // (Where `graze` has a `cycle`, the frames of the head-down pose: the grazing pose with each entry's own `t` (a clip's time) and `by` (the share of the turns of its bones and of its bend that is kept)
    // laid over it, the head in the grass first and each frame after it lifted more; the head right up is the standing pose.)
    const downs = down?.cycle ? down.cycle.map(({ t, by }) => ofStand({ ...down, cycle: undefined, ...(t === undefined ? {} : { t }), ...(by === undefined ? {} : { by }) })) : down ? [ofStand(down)] : [];
    const iconOnly = e.sprites === false;
    const sets = iconOnly ? POSES.map(n => (n === 'stand' ? [e.stand ?? null] : []))
      : [[e.stand ?? null], downs, cycle(e.walk, near), cycle(e.run, 0), e.lie ? [{ ...ofStand(e.lie), lying: true, ...(e.lie.clip ? { inplace: true } : {}) }] : [], [{ ...(e.stand ?? {}), dead: true }]];
    const poses = sets.flat();
    const frame = known ? known.frame : await p.evaluate(([s, ps]) => window.animalFrame(s, ps), [base, poses]);
    const unit = e.length_m / frame.length, side_m = frame.side * unit;
    const cells = [];
    for (const pose of poses) for (const heading of HEADINGS) {
      const spec = { ...base, pose, turn: FORWARD_TURN[e.forward || '+z'] + heading, middle: frame.middle, frame };
      cells.push({ spec, probe: known ? known.probes[cells.length] : await p.evaluate(([s, size]) => window.animalPixels(s, size), [spec, PROBE]) });
    }
    probes[e.name] = { middle, near, frame, probes: cells.map(c => c.probe) };
    fs.writeFileSync(kept, JSON.stringify(probes));
    const a = { e, frame, side_m, unit, cells, probeSide: PROBE };
    const made = await bakeAnimal(p, a), pose = posesOf(sets);
    const cost = writePacks(a, made, pose, iconOnly ? 'icons' : 'animals');
    const top = made.sizes[made.sizes.length - 1], cell = (name, heading) => { const k = pose[POSES.indexOf(name)].first * HEADINGS.length + heading; return { px: made.pixels[k][top], ...made.at[k].find(b => b.size === top).box }; };
    const ends = iconOnly ? { muzzle: 0, muzzleUp: 0, flank: 0, lift: 0 } : mealEnds(cell(pose[POSES.indexOf('head_down')].frames ? 'head_down' : 'stand', HEADINGS.indexOf(90)), cell('dead', HEADINGS.indexOf(180)), made.frameOf(top), frame.foot * made.frameOf(top), side_m / made.frameOf(top) / e.length_m);
    const summary = {
      name: e.name, length_m: e.length_m, graze: !!e.graze, sizes: made.sizes, cells: iconOnly ? 0 : cells.length, poses: Object.fromEntries(POSES.map((n, k) => [n, iconOnly ? { first: 0, frames: 0 } : pose[k]])),
      packs: iconOnly ? {} : Object.fromEntries(Object.keys(PACKS).filter(k => cost[k]).map(k => [k, rangesOf(pose, k)])), cost: iconOnly ? {} : cost,
      side_m, ...ends, foot: frame.foot, high: frame.height * unit, lie: (frame.lie * unit) || (frame.height * unit), dead: frame.dead * unit,
    };
    fs.writeFileSync(doneFile, JSON.stringify(summary));
    summaries.push(summary);
    console.log('baked', e.name, 'sizes', made.sizes.join(','), 'cells', cells.length, 'cost MB (with levels)', Object.values(cost).map(c => c.map(v => (4 * 1.3125 * v[0] / 2 ** 20).toFixed(1)).join('/')).join(' | '), (Date.now() - t) / 1000, 's');
  }
  await b.close();
  server.close();
  // The tables the page and the shaders read.
  const named = fs.existsSync(path.join(OUT, 'strips.json')) ? JSON.parse(fs.readFileSync(path.join(OUT, 'strips.json'))) : {};
  delete named.animals;
  fs.writeFileSync(path.join(OUT, 'strips.json'), JSON.stringify(named, null, 1) + '\n');
  const cellsN = summaries.reduce((n, s) => n + s.cells, 0), firsts = summaries.map((s, i) => summaries.slice(0, i).reduce((n, o) => n + o.cells, 0));
  fs.writeFileSync(path.join(OUT, 'animals.json'), JSON.stringify({ entries: summaries.map((s, i) => ({ name: s.name, length_m: s.length_m, graze: s.graze, first: firsts[i], cells: s.cells, sizes: s.sizes, poses: s.poses, packs: s.packs, cost: s.cost, muzzle: s.muzzle, muzzleUp: s.muzzleUp, flank: s.flank, lift: s.lift })) }) + '\n');
  const f = (v, d) => v.toFixed(d);
  const poseTable = (name, key) => `const ${name.toUpperCase()}_TABLE: array<i32, ${summaries.length * POSES.length}> = array<i32, ${summaries.length * POSES.length}>(${summaries.flatMap(s => POSES.map(n => s.poses[n][key])).join(', ')});\n`;
  fs.writeFileSync(path.join(OUT, 'animals.wgsl'), [
    '// The animals\' sprites\' table, written by web/textures/bake/animals.cjs from animals.json (web/textures/SOURCES.md):',
    `// ${summaries.length} animals, ${cellsN} cells; an animal's cells by pose (${POSES.join(', ')}), a pose's frames one after another,`,
    `// each frame's ${HEADINGS.length} headings (north, north-east, east, south-east, south) in turn. Where each cell is kept is in the lookup \`animal_lookup\` (\`cell_box\`).`,
    `const ANIMALS_N = ${summaries.length}; const ANIMAL_HEADINGS = ${HEADINGS.length};`,
    '// The animals\' sprites\' cells now (web/src/animal-store.ts): two texels a cell, `ANIMAL_LOOKUP_ACROSS` to a row, the first its layer, its corner in the layer and the frame\'s side, the second its box.',
    '@group(0) @binding(41) var animal_lookup: texture_2d<f32>;',
    '// Each animal\'s first cell.',
    wgslTable('animal_cell_first', 'i32', firsts),
    '// For each animal and each pose (`POSE_*`, `POSES_N` a row), the first frame of the pose (counted in poses) and the frames it has (none: no such pose).',
    poseTable('animal_pose_first', 'first') + poseTable('animal_pose_frames', 'frames'),
    '// Each animal\'s length, m (nose to rump, standing), the side of its frame where it is that long, m, the height of its foot in the frame (0 its top,',
    '// 1 its bottom) and its own height, m.',
    wgslTable('animal_len', 'f32', summaries.map(s => f(s.length_m, 3))),
    wgslTable('animal_side', 'f32', summaries.map(s => f(s.side_m, 4))),
    wgslTable('animal_foot', 'f32', summaries.map(s => f(s.foot, 4))),
    wgslTable('animal_high', 'f32', summaries.map(s => f(s.high, 3))),
    '// Each animal\'s height lying at rest, and its thickness lying dead (its height with its back to one side), m.',
    wgslTable('animal_lie_high', 'f32', summaries.map(s => f(s.lie, 3))),
    wgslTable('animal_dead_high', 'f32', summaries.map(s => f(s.dead, 3))),
  ].join('\n') + '\n' + POSE_CELL);
  console.log(summaries.length, 'animals,', cellsN, 'cells');
})();
