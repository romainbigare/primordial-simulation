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
const { generate: spriteTables } = require('./animal-tables.cjs');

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
  fs.writeFileSync(path.join(OUT, 'animals.json'), JSON.stringify({ animal_count: summaries.length, icon_count: summaries.length, entries: summaries.map((s, i) => ({ name: s.name, length_m: s.length_m, graze: s.graze, first: firsts[i], cells: s.cells, sizes: s.sizes, poses: s.poses, packs: s.packs, cost: s.cost, side_m: s.side_m, foot: s.foot, high: s.high, lie: s.lie, dead: s.dead, muzzle: s.muzzle, muzzleUp: s.muzzleUp, flank: s.flank, lift: s.lift })) }) + '\n');
  fs.writeFileSync(path.join(OUT, 'animals.wgsl'), spriteTables(summaries.map((s, i) => ({ ...s, first: firsts[i] }))));
  console.log(summaries.length, 'animals,', cellsN, 'cells');
})();
