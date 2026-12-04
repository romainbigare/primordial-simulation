// node animals.cjs animals.json MODELS OUT [name...]: renders the animals that animals.json lists (animal.html) and writes
// what the page needs of them: OUT/animals.png, animals2.png, ... (strips of 512 x 512 layers, four cells a layer, at most
// `STRIP_LAYERS` layers a file, each animal `FRAMES` cells: standing, grazing, the frames of its walk), OUT/strips.json
// (naming them under `animals`; a file that is there keeps its other groups), OUT/animals.wgsl (the table the shader reads:
// web/shaders/lib/animals.wgsl), OUT/animals.json (what the page's mapping reads: web/textures/animals.json) and OUT/sheet.png
// (a contact sheet of the standing sprites on grass) and OUT/frames.png (all the cells of each animal, a row each). Then `python3 -I sizes.py OUT` makes the files' smaller sides (the mips
// the page loads from afar: sizes.py) and the files go beside the page with the rest of the strips (textures/SOURCES.md).
//
// animals.json: { "entries": [ ... ] }, in the order of the cells; each entry, by `kind`:
//   "glb": a glTF or GLB model (rigged or not) in MODELS/<file>; "photo": a top-down photograph cut out, a PNG with cover
//   (alpha) in MODELS/<file>, its head up. Both: `name` (the library's, web/src/animal-form.ts), `title`, `author`, `licence`
//   (CC0 or CC BY 4.0), `source` (the URL), `length_m` (the real length, nose to rump, of the animal as it stands, m: the
//   sprite's long axis), and for a glb `forward` (the way its nose points: "+z" (default), "-z", "+x", "-x"; its up is +y),
//   `stand`, `graze` ({ clip, t }: an animation's name and the share of its length; none: the model as it comes; `graze`
//   none: the animal does not graze) and `walk` ({ clip, frames }: a cycle sampled in `frames` (at most `FRAMES` - 2) even
//   steps; none: it does not walk and stands where it is).
// Entries that are not baked (a model missing from MODELS) are left out with a note; with names, only those are baked.
const { chromium } = require('playwright');
const fs = require('fs');
const http = require('http');
const path = require('path');
const [listFile, MODELS, OUT, ...only] = process.argv.slice(2);
// A sprite's cell, texels; the cells' strip's layer side (as the page's strips); at most this many layers a file
// (split.py `STRIP_LAYERS`); the cells an animal has (animal.html).
const CELL = 256, SIDE = 512, STRIP_LAYERS = 4, FRAMES = 6;
// The contact sheet's cell, columns and ground colour.
const SHEET_CELL = 192, SHEET_GROUND = '#6f8a45', SHEET_COLS = +process.env.SHEET_COLS || 6;
const here = __dirname;

// A server of the page (animal.html), three.js (THREE, the folder holding node_modules/three) and the models.
function serve() {
  const three = process.env.THREE || path.join(here, '..');
  const roots = [['/render/', here], ['/node_modules/', path.join(three, 'node_modules')], ['/models/', MODELS]];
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
  await p.goto(`http://localhost:${server.address().port}/render/animal.html`);
  await p.waitForFunction(() => window.ready === true);
  const baked = [];
  for (const e of wanted) {
    const t = Date.now();
    const info = await p.evaluate(e => window.load(e), e);
    if (e.walk && (e.walk.frames > FRAMES - 2 || e.walk.frames < 2)) throw new Error(`${e.name}: a walk of 2 to ${FRAMES - 2} frames`);
    if (e.kind === 'glb' && [e.stand, e.graze, e.walk].some(x => x?.clip && !info.clips.some(c => c.startsWith(`${x.clip} `)))) throw new Error(`${e.name}: a clip is not among ${info.clips.join(', ')}`);
    const r = await p.evaluate(([e, c]) => window.cells(e, c), [e, CELL]);
    baked.push({ ...e, ...r });
    console.log('baked', e.name, 'length share', r.h.toFixed(3), 'model m', (r.stand_m ?? 0).toFixed(2), 'walk', r.walk, 'graze', r.graze, 'clips', info.clips.join(', '), (Date.now() - t) / 1000, 's');
  }
  const names = baked.map(e => e.name);
  // The strips: each file holds the cells from `from` to `to` of the whole strip (an animal's cells may run over two files).
  const files = [], cellsOf = names.length * FRAMES, layersOf = Math.ceil(cellsOf / 4);
  for (let layer = 0; layer < layersOf; layer += STRIP_LAYERS) {
    const from = layer * 4, to = Math.min(cellsOf, from + STRIP_LAYERS * 4);
    const png = Buffer.from((await p.evaluate(([n, side, from, to]) => window.strip(n, side, from, to), [names, SIDE, from, to])).split(',')[1], 'base64');
    const name = `animals${files.length ? files.length + 1 : ''}.png`;
    fs.writeFileSync(path.join(OUT, name), png);
    files.push(name);
  }
  const named = fs.existsSync(path.join(OUT, 'strips.json')) ? JSON.parse(fs.readFileSync(path.join(OUT, 'strips.json'))) : {};
  named.animals = files;
  fs.writeFileSync(path.join(OUT, 'strips.json'), JSON.stringify(named, null, 1) + '\n');
  fs.writeFileSync(path.join(OUT, 'animals.json'), JSON.stringify({ entries: baked.map(e => ({ name: e.name, length_m: e.length_m, walk: e.walk, graze: e.graze })) }, null, 1) + '\n');
  fs.writeFileSync(path.join(OUT, 'animals.wgsl'), [
    '// The animals\' sprites\' table, written by web/textures/bake/animals.cjs from animals.json (web/textures/SOURCES.md):',
    `// ${names.length} animals, ${FRAMES} cells each (standing, grazing, the frames of the walk), four to a layer of animals.png.`,
    `const ANIMALS_N = ${names.length}; const ANIMAL_LAYERS = ${layersOf}; const ANIMAL_FRAMES = ${FRAMES};`,
    ...(names.length ? [
      '// Each animal\'s length, as a share of its cell (its head up).',
      wgslTable('animal_h', 'f32', baked.map(e => e.h.toFixed(4))),
      '// Each animal\'s frames of walk (none: it stands where it is), and whether it has a grazing pose.',
      wgslTable('animal_walk', 'i32', baked.map(e => e.walk)),
      wgslTable('animal_graze', 'bool', baked.map(e => e.graze)),
    ] : [
      'fn animal_h(e: i32) -> f32 { return 1.0; }', 'fn animal_walk(e: i32) -> i32 { return 0; }', 'fn animal_graze(e: i32) -> bool { return false; }',
    ]),
  ].join('\n') + '\n');
  if (names.length) fs.writeFileSync(path.join(OUT, 'sheet.png'), Buffer.from((await p.evaluate(([n, c, s, g]) => window.sheet(n, 0, c, s, g), [names, SHEET_COLS, SHEET_CELL, SHEET_GROUND])).split(',')[1], 'base64'));
  if (names.length) fs.writeFileSync(path.join(OUT, 'frames.png'), Buffer.from((await p.evaluate(([n, s, g]) => window.frames(n, s, g), [names, SHEET_CELL, SHEET_GROUND])).split(',')[1], 'base64'));
  console.log(names.length, 'animals,', layersOf, 'layers in', files.length, 'files');
  await b.close();
  server.close();
})();
