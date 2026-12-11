// node animals.cjs animals.json MODELS OUT [name...]: renders the animals that animals.json lists with the camera and
// light of the plants (sprite.html: the angled view of the map, looking north and down, lit from the north-west) and writes
// what the page needs of them: OUT/animals.png, animals2.png, ... (strips of 512 x 512 layers, at most `STRIP_LAYERS`
// layers a file; the layers of the cells' boxes of every animal, packed by shelves), OUT/strips.json (naming them under `animals`; a file that is there keeps its other
// groups), OUT/animals.wgsl (the table the shader reads: web/shaders/lib/animals.wgsl) and OUT/animals.json (what the
// page's mapping reads: web/textures/animals.json, and `table`, the words the cells' uniform block holds: `cellWords`). Then `python3 -I sizes.py OUT` makes the
// files' smaller sides (the mips the page loads from afar: sizes.py), `python3 -I icons.py OUT` the icons, and the files go beside the page with the rest of
// the strips (textures/SOURCES.md).
//
// An animal's cells: for each of its poses (`POSES`: standing, head down where it has the pose, the frames of its walk, the frames of its run,
// lying at rest, lying dead), each frame its headings `HEADINGS` (north, north-east, east, south-east, south: the other three are those mirrored,
// the animal being as it is on both sides), all in one frame and at one scale (sprite.html `animalFrame`), its foot on one point of the frame. A cell is
// kept as its box only: the texels its cover fills, with `PAD` clear texels about them, on the corner of a multiple of `ALIGN` of the frame. All the
// animals' boxes are packed by shelves into `LAYERS` layers, at one number of texels a metre `T` for all the animals but the small ones (whose frame has at least `FRAME_LEAST` texels) and those that would have more than
// `TEXELS_MOST` (the greatest `T` for which they fit). A box's colour is kept premultiplied by its cover, in linear light, as the sRGB byte of it
// (the sampler filters light, so a texel at the edge is the cover's share of the colour, not a dark mix), and its edge texels' straight colour is first
// that of the solid texels beside them (`bleed`), so a thin cover does not leave dark specks. A walk's cycle starts at the pose nearest the standing one
// (sprite.html `nearestStanding`).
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
// swung, its body rising and its head nodding (sprite.html `strided`, `bobbed`); none: it has no such pose, and the page draws the nearest it has) and `tint`
// (none, or [r, g, b]: a linear colour its materials' colours are multiplied by).
// Entries whose model is missing from MODELS are left out with a note; with names, only those are baked.
const { chromium } = require('playwright');
const fs = require('fs');
const http = require('http');
const path = require('path');
const zlib = require('zlib');
const [listFile, MODELS, OUT, ...only] = process.argv.slice(2);
// A layer's side, texels; at most this many layers a file (split.py `STRIP_LAYERS`); the layers all the animals' boxes are packed into (the page's
// memory for them); the most frames of a walk or a run.
const SIDE = 512, STRIP_LAYERS = 4, LAYERS = 74, CYCLE_MOST = 8;
// A frame's side while the boxes are found, texels; the clear texels about a cover in its box; the multiple of texels a box's corner and size are (so a
// mip level of a few steps keeps a box's texels in its own); the most texels a frame is wide (a box's corner is kept in a byte of fours); the most
// texels a metre of an animal has (a mouse needs no more than a screen's pixel at the closest zoom gives it); the poses of a cycle tried for the one nearest standing.
const PROBE = 256, PAD = 2, ALIGN = 4, FRAME_MOST = 1000, TEXELS_MOST = 150, STAND_STEPS = 32;
// A small animal's frame is at least this many texels wide (up to `TEXELS_MOST` a metre): a mouse needs a metre's texels far less than a cow, but not a few.
const FRAME_LEAST = 96;
// A texel is solid where its cover is at least this (`bleed`).
const SOLID = 250;
// The headings baked, degrees about the vertical that turn a nose along +z to them (north is -z, east +x), and the turn
// that sets each of a model's `forward` along +z.
const HEADINGS = [180, 135, 90, 45, 0];
const FORWARD_TURN = { '+z': 0, '-z': 180, '+x': -90, '-x': 90 };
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

// Where cell \`k\` of animal \`ent\` is kept (the words of the \`animal_cells\` block, animals.cjs \`cellWords\`): its box in the animal's frame (\`animal_frame\`
// texels a side, which \`animal_side\` m cover), \`lo\` its corner and \`size\` its size, texels; in the array of the sprites, its layer and its corner there, texels
// of a layer \`ANIMAL_LAYER\` a side (the layer's texel at any side loaded is that share of it).
struct CellBox { lo: vec2f, size: vec2f, at: vec2f, layer: i32 }
fn cell_box(ent: i32, k: i32) -> CellBox {
  let c = animal_cell_first(ent) + k;
  let pair = animal_cells.words[c / 2];
  let w = select(pair.xy, pair.zw, c % 2 == 1);
  let corner = vec2i((w.x >> 7u) & 127, (w.x >> 14u) & 127) * ${ALIGN};
  let size = vec2i(((w.x >> 21u) & 127) + 1, (w.y & 127) + 1) * ${ALIGN};
  let lo = (vec2i((w.y >> 7u) & 255, (w.y >> 15u) & 255) - 1) * ${ALIGN};
  return CellBox(vec2f(lo), vec2f(size), vec2f(corner), w.x & 127);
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

// The sRGB byte -> light and back (IEC 61966-2-1).
const LIGHT = Float64Array.from({ length: 256 }, (_, b) => { const c = b / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
const byteOf = x => Math.min(255, Math.max(0, Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055))));

// Straight RGBA `px` (w x h) with the colour of each texel the cover is not solid at (0 < cover < `SOLID`) the mean of the solid texels beside it (those within one texel,
// else two), where there are some; then every texel's colour premultiplied by its cover, in light, as the sRGB byte of that light. Where it has no cover the colour is 0.
function premultiplied(px, w, h) {
  const out = Buffer.alloc(px.length);
  const solid = (x, y) => x >= 0 && y >= 0 && x < w && y < h && px[4 * (y * w + x) + 3] >= SOLID;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = 4 * (y * w + x), a = px[i + 3];
    if (a === 0) continue;
    let rgb = [px[i], px[i + 1], px[i + 2]];
    if (a < SOLID) {
      for (const reach of [1, 2]) {
        const sum = [0, 0, 0]; let n = 0;
        for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) if (solid(x + dx, y + dy)) { const j = 4 * ((y + dy) * w + x + dx); for (let c = 0; c < 3; c++) sum[c] += px[j + c]; n++; }
        if (n) { rgb = sum.map(v => v / n); break; }
      }
    }
    for (let c = 0; c < 3; c++) out[i + c] = byteOf(LIGHT[Math.round(rgb[c])] * (a / 255));
    out[i + 3] = a;
  }
  return out;
}

// A PNG of RGBA bytes `rgba` (width x height).
function png(width, height, rgba) {
  const raw = Buffer.alloc((4 * width + 1) * height);
  for (let y = 0; y < height; y++) rgba.copy(raw, y * (4 * width + 1) + 1, y * 4 * width, (y + 1) * 4 * width);
  const chunk = (type, data) => {
    const head = Buffer.alloc(8), tail = Buffer.alloc(4);
    head.writeUInt32BE(data.length); head.write(type, 4);
    tail.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])));
    return Buffer.concat([head, data, tail]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const roundTo = (v, up) => (up ? Math.ceil(v / ALIGN) : Math.floor(v / ALIGN)) * ALIGN;

// The box of cell `c` (its `probe`: [x0, y0, x1, y1] texels of a `PROBE` frame) in a frame `F` texels wide: its corner `lo` and size, texels, about the cover with `PAD` clear.
function boxAt(c, F) {
  const [x0, y0, x1, y1] = c.probe, k = F / PROBE;
  const lo = [roundTo(Math.floor(x0 * k) - PAD, false), roundTo(Math.floor(y0 * k) - PAD, false)];
  const hi = [roundTo(Math.ceil(x1 * k) + PAD, true), roundTo(Math.ceil(y1 * k) + PAD, true)];
  return { lo, size: [hi[0] - lo[0], hi[1] - lo[1]] };
}

// The boxes `items` ({ size: [w, h] }) shelved into layers of `SIDE` texels, the tallest first, each into the first shelf that has room: each item's { layer, x, y }; the layers used.
function shelve(items) {
  const layers = [];
  for (const it of [...items].sort((a, b) => b.size[1] - a.size[1] || b.size[0] - a.size[0])) {
    let placed = false;
    for (let l = 0; l < layers.length && !placed; l++) {
      const L = layers[l];
      for (const sh of L.shelves) if (sh.h >= it.size[1] && sh.x + it.size[0] <= SIDE) { it.at = { layer: l, x: sh.x, y: sh.y }; sh.x += it.size[0]; placed = true; break; }
      if (!placed && L.used + it.size[1] <= SIDE) { L.shelves.push({ y: L.used, h: it.size[1], x: it.size[0] }); it.at = { layer: l, x: 0, y: L.used }; L.used += it.size[1]; placed = true; }
    }
    if (!placed) { layers.push({ shelves: [{ y: 0, h: it.size[1], x: it.size[0] }], used: it.size[1] }); it.at = { layer: layers.length - 1, x: 0, y: 0 }; }
  }
  return layers.length;
}

// The words of cell `c` of the cells' uniform block (cell_box in animals.wgsl): its layer (7 bits), corner there (in fours, 7 + 7), size (in fours less 1, 7 + 7) and the corner of
// its box in the frame (in fours, plus 1: a box may reach a texel or two past the frame: 8 + 8).
const cellWords = c => [c.at.layer | (c.at.x / ALIGN << 7) | (c.at.y / ALIGN << 14) | ((c.box.size[0] / ALIGN - 1) << 21),
  (c.box.size[1] / ALIGN - 1) | ((c.box.lo[0] / ALIGN + 1) << 7) | ((c.box.lo[1] / ALIGN + 1) << 15)];

(async () => {
  const list = JSON.parse(fs.readFileSync(listFile)).entries;
  const wanted = list.filter(e => (!only.length || only.includes(e.name)) && (fs.existsSync(path.join(MODELS, e.file)) || (console.log('missing', e.name, e.file), false)));
  if (!wanted.length) throw new Error('no animal to bake');
  const server = await serve();
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 1100, height: 1100 } });
  p.on('console', m => { if (m.type() === 'error') console.log('ERR', m.text()); });
  p.on('pageerror', e => console.log('PAGEERR', e.message));
  await p.goto(`http://localhost:${server.address().port}/render/sprite.html`);
  await p.waitForFunction(() => window.ready === true);
  // Each animal's poses and frame first, then its cells' boxes at a `PROBE` frame (kept in OUT/probes.json as they are found, so a bake that stops goes on from them).
  const animals = [], kept = path.join(OUT, 'probes.json'), probes = fs.existsSync(kept) ? JSON.parse(fs.readFileSync(kept)) : {};
  for (const e of wanted) {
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
    const sets = [[e.stand ?? null], down ? [ofStand(down)] : [], cycle(e.walk, near), cycle(e.run, 0), e.lie ? [{ ...ofStand(e.lie), lying: true, ...(e.lie.clip ? { inplace: true } : {}) }] : [], [{ ...(e.stand ?? {}), dead: true }]];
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
    animals.push({ e, sets, frame, side_m, unit, cells, near });
    console.log('probed', e.name, 'cells', cells.length, 'side', side_m.toFixed(2), 'm, high', (frame.height * unit).toFixed(2), 'm, walk from', near.toFixed(3), (Date.now() - t) / 1000, 's');
  }
  // The texels a metre `T` all the animals but the smallest have: the most for which every box fits the layers.
  const frameOf = (a, T) => {
    let F = Math.min(Math.round(Math.min(Math.max(T, FRAME_LEAST / a.side_m), TEXELS_MOST) * a.side_m), FRAME_MOST);
    while (a.cells.some(c => boxAt(c, F).size.some(v => v > SIDE))) F--;
    return F;
  };
  const place = T => {
    for (const a of animals) { a.F = frameOf(a, T); for (const c of a.cells) c.box = boxAt(c, a.F); }
    const items = animals.flatMap(a => a.cells.map(c => ({ size: c.box.size, cell: c })));
    return { items, count: shelve(items) };
  };
  let lo = 1, hi = 2 * TEXELS_MOST;
  while (hi - lo > 0.05) { const mid = (lo + hi) / 2; if (place(mid).count <= LAYERS) lo = mid; else hi = mid; }
  const fitted = place(lo);
  for (const it of fitted.items) it.cell.at = it.at;
  const layersUsed = fitted.count;
  console.log('texels a metre', lo.toFixed(1), 'layers', layersUsed, 'of', LAYERS);
  // Each cell's pixels at its frame, kept premultiplied in its layer.
  const layers = Array.from({ length: layersUsed }, () => Buffer.alloc(4 * SIDE * SIDE));
  for (const a of animals) {
    const t = Date.now();
    for (const c of a.cells) {
      const [w, h] = c.box.size;
      const px = Buffer.from(await p.evaluate(([s, size, box]) => window.animalPixels(s, size, box), [c.spec, a.F, { x: c.box.lo[0], y: c.box.lo[1], w, h }]), 'base64');
      const made = premultiplied(px, w, h), L = layers[c.at.layer];
      for (let y = 0; y < h; y++) made.copy(L, 4 * ((c.at.y + y) * SIDE + c.at.x), 4 * y * w, 4 * (y + 1) * w);
    }
    console.log('baked', a.e.name, 'frame', a.F, 'texels,', (a.F / a.side_m).toFixed(1), 'a metre', (Date.now() - t) / 1000, 's');
  }
  // The strips: each file holds `STRIP_LAYERS` layers.
  const names = [];
  for (let at = 0; at < layers.length; at += STRIP_LAYERS) {
    const part = layers.slice(at, at + STRIP_LAYERS);
    names.push(`animals${names.length ? names.length + 1 : ''}.png`);
    fs.writeFileSync(path.join(OUT, names[names.length - 1]), png(SIDE, SIDE * part.length, Buffer.concat(part)));
  }
  const named = fs.existsSync(path.join(OUT, 'strips.json')) ? JSON.parse(fs.readFileSync(path.join(OUT, 'strips.json'))) : {};
  named.animals = names;
  fs.writeFileSync(path.join(OUT, 'strips.json'), JSON.stringify(named, null, 1) + '\n');
  // Each animal's poses: the first frame of each pose (counted in poses: a frame has `HEADINGS.length` cells) and how many frames it has (none: the model has no such pose).
  const frames = a => a.sets.map(x => x.length);
  const posesOf = a => frames(a).map((n, k) => ({ first: frames(a).slice(0, k).reduce((s, c) => s + c, 0), frames: n }));
  const words = animals.flatMap(a => a.cells.flatMap(cellWords));
  while (words.length % 4) words.push(0);
  fs.writeFileSync(path.join(OUT, 'animals.json'), JSON.stringify({ entries: animals.map(a => ({ name: a.e.name, length_m: a.e.length_m, graze: !!a.e.graze, poses: Object.fromEntries(POSES.map((name, k) => [name, posesOf(a)[k]])) })), table: words }) + '\n');
  const f = (v, d) => v.toFixed(d);
  const poseTable = (name, key) => `const ${name.toUpperCase()}_TABLE: array<i32, ${animals.length * POSES.length}> = array<i32, ${animals.length * POSES.length}>(${animals.flatMap(a => posesOf(a).map(q => q[key])).join(', ')});\n`;
  const cellsN = animals.reduce((n, a) => n + a.cells.length, 0), firsts = animals.map((a, i) => animals.slice(0, i).reduce((n, o) => n + o.cells.length, 0));
  fs.writeFileSync(path.join(OUT, 'animals.wgsl'), [
    '// The animals\' sprites\' table, written by web/textures/bake/animals.cjs from animals.json (web/textures/SOURCES.md):',
    `// ${animals.length} animals, ${cellsN} cells in ${layers.length} layers of animals.png; an animal's cells by pose (${POSES.join(', ')}), a pose's frames one after another,`,
    `// each frame's ${HEADINGS.length} headings (north, north-east, east, south-east, south) in turn. Each cell is kept as its box (\`cell_box\`).`,
    `const ANIMALS_N = ${animals.length}; const ANIMAL_LAYERS = ${layers.length}; const ANIMAL_HEADINGS = ${HEADINGS.length}; const ANIMAL_LAYER = ${SIDE}.0;`,
    '// The words of the cells\' boxes, two a cell, `cell_box` reads them (the page\'s `ANIMALS.table`, web/src/animal-cells.ts).',
    'struct AnimalCells { words: array<vec4i, ' + words.length / 4 + '> }',
    '@group(0) @binding(41) var<uniform> animal_cells: AnimalCells;',
    '// Each animal\'s first cell, the texels its frame is wide (every cell is kept at that scale), and whether it grazes with its head down.',
    wgslTable('animal_cell_first', 'i32', firsts),
    wgslTable('animal_frame', 'f32', animals.map(a => a.F)),
    wgslTable('animal_grazes', 'bool', animals.map(a => !!a.e.graze)),
    '// For each animal and each pose (`POSE_*`, `POSES_N` a row), the first frame of the pose (counted in poses) and the frames it has (none: no such pose).',
    poseTable('animal_pose_first', 'first') + poseTable('animal_pose_frames', 'frames'),
    '// The frames of animal `e`\'s walk (none: it stands where it is, and turns).',
    'fn animal_walk(e: i32) -> i32 { return pose_frames(e, POSE_WALK); }',
    '// Each animal\'s length, m (nose to rump, standing), the side of its frame where it is that long, m, the height of its foot in the frame (0 its top,',
    '// 1 its bottom) and its own height, m.',
    wgslTable('animal_len', 'f32', animals.map(a => f(a.e.length_m, 3))),
    wgslTable('animal_side', 'f32', animals.map(a => f(a.side_m, 4))),
    wgslTable('animal_foot', 'f32', animals.map(a => f(a.frame.foot, 4))),
    wgslTable('animal_high', 'f32', animals.map(a => f(a.frame.height * a.unit, 3))),
    '// Each animal\'s height lying at rest, and its thickness lying dead (its height with its back to one side), m.',
    wgslTable('animal_lie_high', 'f32', animals.map(a => f((a.frame.lie * a.unit) || (a.frame.height * a.unit), 3))),
    wgslTable('animal_dead_high', 'f32', animals.map(a => f(a.frame.dead * a.unit, 3))),
  ].join('\n') + '\n' + POSE_CELL);
  console.log(animals.length, 'animals,', cellsN, 'cells,', layers.length, 'layers in', names.length, 'files');
  await b.close();
  server.close();
})();
