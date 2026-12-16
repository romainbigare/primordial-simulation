// node check.mjs OUT : (1) per mark the drawn ground and the expected ground A at its foot (trees_query probe), (2) the marks' alpha over the ground and the ground alone (mean-alpha render), at the points.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { P, programs, patch, at } from './common.mjs';
const out = process.argv[2]; mkdirSync(out, { recursive: true });
const only = process.env.ONLY?.split(','), places = JSON.parse(readFileSync(process.env.PTS ?? 'scratch/wp11/pts6.json', 'utf8')).filter(p => !only || only.includes(p.name));
const todo = (process.env.VARS ?? 'ga,alpha,none').split(',');
/** The picture of the page, or null (told, with what `unsettled()` names and the page's errors) where it is not whole in time. */
async function shotOrSay(page, what) {
  try { return await P.shot(page); } catch (e) { console.log('NOT WHOLE', what, String(e.message).slice(0, 100), 'unsettled:', JSON.stringify(await page.evaluate(() => window.__ew.map.unsettled())), 'errors:', JSON.stringify(page.errors.slice(0, 5))); return null; }
}
const MPP = Number(process.env.MPP ?? 0.244140625), EXTENT = 125;
const V = {
  ga: [['trees_query.wgsl', '  var x = vec4f(f32(one.fit.s + 1), one.q.at.x, one.q.at.y, one.fit.h / STAND);\n  var y = vec4f(one.fit.w, one.q.rgb);', '  if (slot > 0) { return none; }\n  let foot = cover.corner.xy + mark_foot(l, k);\n  let fpp = foot_patch_at(foot);\n  var x = vec4f(f32(fit.s + 1), q.at.x, q.at.y, fit.k);\n  var y = vec4f(plant_ground(q, fit), mark_ground(l, foot), f32(fpp.x), fit.dense);']],
  alpha: [['cover.wgsl', 'for (var l = 0; l < rolled(COVER_LATTICES); l++) { lattice(&dst, &shade, p, l, e, canopy, false); }', 'for (var l = 0; l < rolled(COVER_LATTICES); l++) { if (l != STANDS) { continue; } lattice(&dst, &shade, p, l, e, canopy, false); }'], ['cover.wgsl', 'return vec4f(painted(srgb(dst.rgb / dst.a)) * (shade_laid.x / max(shade_laid.y, 1e-6)), 1.0) * dst.a * cover_look.look.x;', 'return vec4f(1.0, 0.0, 1.0, 1.0) * dst.a;']],
  none: [['cover.wgsl', 'if (dst.a <= 0.0) { return vec4f(0.0); }', 'if (dst.a >= 0.0) { return vec4f(0.0); }']],
};
// GROUP=1: the trees' query gives per mark, instead of the patch, dense and clump size, its kind and group with its clump size (`(kind * 4 + group) * 8 + k`), the ground the job gives that kind and group in its square
// (lib/mark_ground.wgsl `group_ground`) and the box's width, m: for the check of the job's mean against the marks of each group (scratch/wp11/group.py).
// GROUP=2: the same, with the box's width replaced by the kind's density on the rest and, as the fraction of the code over 4, in the strips.
// GROUP=3: the code is `((square * 16 + kind) * 4 + group) * 8 + k`, the ground column is the sum of the chances of all kinds and groups of the mark's square, and the box's width is the chance of the mark's own group:
// for the check of the placed mix against the chance weights (scratch/wp11/mix.py).
// GROUP=4: as 3, with the chance in the height column replaced by the plant's `dense` (models.wgsl `ModelFit`), for the bands of dense (scratch/wp11/dense.py).
// GROUP=5: as 3, with the chance in the height column replaced by the plant's leaves left `q.left` and the chance sum in column 5 by its `q.closed` (mark.wgsl `plant_of`).
const GROUP_MODE = Number(process.env.GROUP ?? 0);
if (GROUP_MODE) {
  const sqv = 'vec2i(sq % i32(land.map.y), sq / i32(land.map.y))';
  const dense = GROUP_MODE === 2;
  const x4 = GROUP_MODE === 5 ? `q.left` : GROUP_MODE === 4 ? `fit.dense` : GROUP_MODE === 3 ? `abs(kind(chance_plane(l, kind_at), ${sqv}))[group_at]` : dense ? `kind(rest_plane(kind_at / 4), ${sqv})[kind_at % 4]` : 'fit.w';
  const z = GROUP_MODE >= 3 ? `f32(((sq * 16 + kind_at) * 4 + group_at) * 8 + i32(fit.k))` : `f32((kind_at * 4 + group_at) * 8 + i32(fit.k))` + (dense ? ` + kind(strips_plane(kind_at / 4), ${sqv})[kind_at % 4] / 4.0` : '');
  const w = GROUP_MODE === 5 ? `q.closed` : GROUP_MODE >= 3 ? 'chance_all' : `group_ground(l, ${sqv}, kind_at, group_at)`;
  V.ga = [['trees_query.wgsl', '  var x = vec4f(f32(one.fit.s + 1), one.q.at.x, one.q.at.y, one.fit.h / STAND);\n  var y = vec4f(one.fit.w, one.q.rgb);', `  if (slot > 0) { return none; }
  let foot = cover.corner.xy + mark_foot(l, k);
  let packed = i32(m.code - 1u);
  let kd = packed / (GROUPS * PLACE_STEPS);
  let sq = kd / kinds_n();
  let kind_at = kd % kinds_n();
  let group_at = (packed % (GROUPS * PLACE_STEPS)) / PLACE_STEPS;
  var chance_all = 0.0;
  for (var tt = 0; tt < kinds_n(); tt++) { chance_all += dot(abs(kind(chance_plane(l, tt), ${sqv})), vec4f(1.0)); }
  var x = vec4f(f32(fit.s + 1), q.at.x, q.at.y, ${x4});
  var y = vec4f(plant_ground(q, fit), mark_ground(l, foot), ${z}, ${w});`],
    ['trees_query.wgsl', '// uses: draw.wgsl ', '// uses: mark_ground.wgsl draw.wgsl ']];
}
// THIN=1: only a ninth of the cells hold a mark (every third cell each way), so a mark's crown stands apart from the others' and its alpha can be told from theirs.
if (process.env.THIN) for (const n of Object.keys(V)) if (n !== 'none') V[n].push(['lib/cells.wgsl', '  let t = mark_texel(l, k);\n  let code = word_of(textureLoad(marks_kind, t, 0));', '  if (i32(floor(k.x)) % 3 != 0 || i32(floor(k.y)) % 3 != 0) { return none; }\n  let t = mark_texel(l, k);\n  let code = word_of(textureLoad(marks_kind, t, 0));']);
// UNCAP=1: the marks and the field ask for the share the clumps give, without the cap of one mark a cell (lib/clumps.wgsl `marks_union`).
const UNCAP = [
  ['lib/mark.wgsl', 'return marks_union(max(cl.fill, near) * clump_ramp(cl.rank, clump_line(cl, near)) / max(left, 1e-6), mark_ground(l, at), cover.grid[l].z);', 'return max(cl.fill, near) * clump_ramp(cl.rank, clump_line(cl, near)) / max(left, 1e-6);'],
  ['lib/cover_field.wgsl', 'let crowns = left * marks_union(clumped(c, mean, near) / max(left, 1e-6), ground, cover_look.sides[l]);', 'let crowns = clumped(c, mean, near);'],
];
if (process.env.UNCAP) for (const n of Object.keys(V)) V[n].push(...UNCAP);
for (const name of todo) {
  const json = programs('wp11c-' + name, dir => V[name].forEach(([f, t, b]) => patch(dir, f, t, b, 'check')));
  if (process.env.BUILD_ONLY) { console.log('built', name, json.length); continue; }
  const site = 'wp11c-' + name;
  P.site(site, json);
  const { server, url } = await P.serve();
  const b = await P.launch();
  const px = name === 'ga' ? 512 : Math.round(EXTENT / MPP);
  const page = await P.open(b, url, site, at, { px, scale: 1, months: 1 });
  for (const p of places) {
    const [x, y] = p.at;
    if (name === 'ga') {
      await P.look(page, { x, y, mpp: 0.2 }); await shotOrSay(page, 'ga ' + p.name);
      await page.evaluate(() => window.__ew.map.warmTrees());
      await page.waitForFunction(() => window.__ew.map.st.gpu.ready('trees_query') && window.__ew.map.st.gpu.ready('ground'), null, { timeout: 900000, polling: 500 });
      const marks = await page.evaluate(([x, y]) => {
        const e = window.__ew, c = e.world.meta.cell_m, shape = { x: x * c, y: y * c, turn: 0, lengthM: 125, widthM: 125 };
        let trees = []; for (let t = 0; t < 40 && !trees.length; t++) trees = e.map.treesIn(shape);
        return { cx: x * c, cy: y * c, n: trees.length, m: trees.map(t => [t.x, t.y, t.crownM, t.leaf[0], t.leaf[1], t.leaf[2], t.heightM, t.sprite]) };
      }, [x, y]);
      writeFileSync(`${out}/${p.name}_ga.json`, JSON.stringify(marks)); console.log('ga', p.name, marks.n);
    } else {
      await page.evaluate(px => { for (const id of ['cv', 'ui', 'fit']) document.getElementById(id).style.visibility = 'hidden'; Object.assign(document.getElementById('map').style, { width: `${px}px`, height: `${px}px` }); }, px);
      await new Promise(r => setTimeout(r, 300));
      await P.look(page, { x, y, mpp: MPP });
      const got = await shotOrSay(page, name + ' ' + p.name);
      if (got) { writeFileSync(`${out}/${p.name}_${name}.png`, got.png); console.log(name, p.name); }
    }
  }
  await b.close(); server.close();
}
console.log('check: done');
