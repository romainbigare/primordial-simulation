// node scratch/wp11/iso.mjs OUT : one tree sprite alone at a forced width (px across) and a forced `dense`, the page's own `dense_cover` over its content box (96 x 96 points of
// uv): per case the mean drawn cover, the same without the sharpening (layered cover of the mip), the mean of its level-0 texels, and its `model_fill` (scratch/wp11/iso.py reads them).
// The probe replaces the body of trees_query.wgsl: each cell of the shape is one case (cell x + 16 cell y, modulo the cases), slot 0 only; its words are
// 0 sprite + 1, 1 and 2 its foot (inside the shape), 3 model_fill, 4 px + dense / 10, 5 drawn, 6 soft, 7 level 0.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { P, programs, patch, at } from './common.mjs';
const out = process.argv[2]; mkdirSync(out, { recursive: true });
const TREES = [36, 51, 42, 67, 100, 9, 99], PX = [3, 4, 5, 6, 8, 12, 24], DENSE = [1, 2, 4], N = 96;
const cases = TREES.flatMap(s => PX.flatMap(px => DENSE.map(d => [s, px, d])));
const place = JSON.parse(readFileSync('scratch/wp11/pts6.json', 'utf8')).find(p => p.name === 'real');
const src = readFileSync('web/shaders/trees_query.wgsl', 'utf8'), from = src.indexOf('  let m = decided('), to = src.indexOf('  return word_bytes(bits[word % 4]);');
const arr = (name, v) => `const ${name} = array<f32, ${v.length}>(${v.map(x => x.toFixed(1)).join(', ')});\n`;
const body = `  let id = ((i32(floor(k.x)) + 16 * i32(floor(k.y))) % ${cases.length} + ${cases.length}) % ${cases.length};
  let s = ISO_S[id]; let px = ISO_PX[id]; let dense = ISO_D[id];
  var out = 0.0;
  if (word == 0) { out = s + 1.0; }
  else if (word == 1 || word == 2) { let f = mark_foot(l, k); out = select(f.y, f.x, word == 1); }
  else if (word == 3) { out = model_fill(i32(s)); }
  else if (word == 4) { out = px + dense / 10.0; }
  else {
    var acc = 0.0;
    for (var j = 0; j < ${N}; j++) { for (var i = 0; i < ${N}; i++) {
      let uv = vec2f((f32(i) + 0.5) / ${N}.0, (f32(j) + 0.5) / ${N}.0);
      if (word == 5) { acc += dense_cover(i32(s), model_texel(i32(s), uv, 1.0 / px).a, dense, px); }
      else if (word == 6) { acc += layered_cover(model_texel(i32(s), uv, 1.0 / px).a, dense); }
      else { acc += model_texel(i32(s), uv, 1.0 / 2048.0).a; }
    } }
    out = acc / ${N * N}.0;
  }
  let bits = vec4u(bitcast<u32>(out), 0u, 0u, 0u);
  if (word == 0) { return word_bytes(u32(out)); }
  return word_bytes(bits[0]);
`;
const text = src.slice(from, to + '  return word_bytes(bits[word % 4]);'.length);
const by = arr('ISO_S', cases.map(c => c[0])) + arr('ISO_PX', cases.map(c => c[1])) + arr('ISO_D', cases.map(c => c[2]));
const json = programs('wp11c-iso', dir => {
  patch(dir, 'trees_query.wgsl', text, body, 'scratch/wp11/iso.mjs');
  patch(dir, 'trees_query.wgsl', '@group(0) @binding(45)', by + '@group(0) @binding(45)', 'scratch/wp11/iso.mjs');
});
if (process.env.BUILD_ONLY) { console.log('built', json.length); process.exit(0); }
P.site('wp11c-iso', json);
const { server, url } = await P.serve(), b = await P.launch();
const page = await P.open(b, url, 'wp11c-iso', at, { px: 512, scale: 1, months: 1 });
const [x, y] = place.at;
await P.look(page, { x, y, mpp: 0.2 });
try { await P.shot(page); } catch (e) { console.log('shot', String(e.message).slice(0, 80)); }
await page.evaluate(() => window.__ew.map.warmTrees());
await page.waitForFunction(() => window.__ew.map.st.gpu.ready('trees_query') && window.__ew.map.st.gpu.ready('ground'), null, { timeout: 900000, polling: 500 });
const got = await page.evaluate(([x, y]) => {
  const e = window.__ew, c = e.world.meta.cell_m, shape = { x: x * c, y: y * c, turn: 0, lengthM: 45, widthM: 45 };
  let trees = []; for (let t = 0; t < 40 && !trees.length; t++) trees = e.map.treesIn(shape);
  return trees.map(t => [t.sprite, t.heightM, t.crownM, t.leaf[0], t.leaf[1], t.leaf[2]]);
}, [x, y]);
writeFileSync(`${out}/iso.json`, JSON.stringify({ cases, n: N, rows: got })); console.log('iso rows', got.length, 'of cases', cases.length);
await b.close(); server.close();
