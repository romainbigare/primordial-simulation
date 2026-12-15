// node scratch/wp11/factors.mjs OUT : the factors of the trees' field far away (cover_field.wgsl `lattice_field`) at the video's place, three pictures at each scale, each channel one factor over the whole picture (the trees' field is the last thing drawn there):
//   V1  red: the trees' mean share `f.a`, green: `mean` (held and lush), blue: `clumped(...)` before the cap
//   V2  red: the ground one mark covers `ground` / 64, green: the cap 1 - exp(-ground / side^2), blue: `crowns` (after the cap)
//   V3  red: `unshown`, green: `leafy`, blue: the share drawn `share`
// (scratch/wp11/factors.py reads them.)
import { writeFileSync, mkdirSync } from 'node:fs';
import { P, programs, patch, at } from './common.mjs';
const out = process.argv[2]; mkdirSync(out, { recursive: true });
const FIELD = '  let col = mix(stands_colour(kinds, kinds.share) * clump_light(c, near) * tone, vec3f(1.0), CANOPY_SNOW * b.snow);\n  let share = min(crowns, 1.0) * unshown * leafy;\n  return vec4f(col * share, share) + darkened(dst, min(dark, 1.0) * unshown) * (1.0 - share);';
const show = x => ['lib/cover_field.wgsl', FIELD, `  let share = min(crowns, 1.0) * unshown * leafy;\n  let cl = clumped(c, mean, near);\n  let cap = 1.0 - exp(-ground / max(cover_look.sides[l] * cover_look.sides[l], 1e-9));\n  return vec4f(${x}, 1.0);`];
const V = {
  V1: [show('min(f.a, 1.0), min(mean, 1.0), min(cl, 1.0)')],
  V2: [show('min(ground / 64.0, 1.0), cap, min(crowns, 1.0)')],
  V3: [show('unshown, leafy, min(share, 1.0)')],
  V0: [show('0.25, 0.25, 0.25')],
};
for (const name of (process.env.VARIANTS ?? 'V0,V1,V2,V3').split(',')) {
  const site = 'wp11x-' + name;
  const json = programs(site, dir => V[name].forEach(([f, t, b]) => patch(dir, f, t, b, 'scratch/wp11/factors.mjs')));
  if (process.env.BUILD_ONLY) { console.log('built', name, json.length); continue; }
  P.site(site, json);
  const { server, url } = await P.serve();
  const b = await P.launch();
  const page = await P.open(b, url, site, at, { px: 390, scale: 2, months: 0 });
  for (const mpp of (process.env.MPPS ?? '10,5').split(',').map(Number)) {
    await P.look(page, { x: 28.31, y: 13.45, mpp });
    let w = -1; for (let i = 0; i < 40 && w < 0; i++) w = await P.settle(page, 60000);
    try { const { png } = await P.shot(page); writeFileSync(`${out}/factors_${name}_${mpp}.png`, png); console.log('factors', name, mpp); } catch (e) { console.log('NOT WHOLE', name, mpp, String(e.message).slice(0, 100)); }
  }
  await b.close(); server.close();
}
console.log('factors: done');
