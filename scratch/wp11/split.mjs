// node scratch/wp11/split.mjs OUT : the far picture of the video's place at several scales in three builds: F the page; N the trees' crowns and their shadows taken out (the field's and the marks'); A the trees' crowns' share only, painted magenta over what lies below, with no shadow
// (scratch/wp11/split.py reads them: share = (A - N) / (1 - N) in red, the crowns' effective colour = (F - (1 - share) N) / share).
import { writeFileSync, mkdirSync } from 'node:fs';
import { P, programs, patch, at } from './common.mjs';
const out = process.argv[2]; mkdirSync(out, { recursive: true });
const FIELD = '  let col = mix(stands_colour(kinds, kinds.share) * clump_light(c, near) * tone, vec3f(1.0), CANOPY_SNOW * b.snow);\n  let share = min(crowns, 1.0) * unshown * leafy;\n  return vec4f(col * share, share) + darkened(dst, min(dark, 1.0) * unshown) * (1.0 - share);';
const LOOP = 'for (var l = 0; l < rolled(COVER_LATTICES); l++) { lattice(&dst, &shade, p, l, e, canopy, false); }';
const V = {
  F: [],
  N: [['lib/cover_field.wgsl', FIELD, '  return dst;'], ['cover.wgsl', LOOP, 'for (var l = 0; l < rolled(COVER_LATTICES); l++) { if (l == STANDS) { continue; } lattice(&dst, &shade, p, l, e, canopy, false); }']],
  A: [['lib/cover_field.wgsl', FIELD, '  let share = min(crowns, 1.0) * unshown * leafy;\n  return vec4f(vec3f(1.0, 0.0, 1.0) * share, share) + dst * (1.0 - share);'],
    ['cover.wgsl', LOOP, 'for (var l = 0; l < rolled(COVER_LATTICES); l++) { if (l != STANDS) { continue; } lattice(&dst, &shade, p, l, e, canopy, false); }'],
    ['cover.wgsl', 'return vec4f(painted(srgb(dst.rgb / dst.a)) * (shade_laid.x / max(shade_laid.y, 1e-6)), 1.0) * dst.a * cover_look.look.x;', 'return vec4f(1.0, 0.0, 1.0, 1.0) * dst.a;']],
};
for (const name of (process.env.VARIANTS ?? 'F,N,A').split(',')) {
  const site = 'wp11s-' + name;
  const json = programs(site, dir => V[name].forEach(([f, t, b]) => patch(dir, f, t, b, 'scratch/wp11/split.mjs')));
  if (process.env.BUILD_ONLY) { console.log('built', name, json.length); continue; }
  P.site(site, json);
  const { server, url } = await P.serve();
  const b = await P.launch();
  const page = await P.open(b, url, site, at, { px: 390, scale: 2, months: 0 });
  for (const mpp of (process.env.MPPS ?? '10,5,2.5,1.2').split(',').map(Number)) {
    await P.look(page, { x: 28.31, y: 13.45, mpp });
    let w = -1; for (let i = 0; i < 40 && w < 0; i++) w = await P.settle(page, 60000);
    try { const { png } = await P.shot(page); writeFileSync(`${out}/split_${name}_${mpp}.png`, png); console.log('split', name, mpp); } catch (e) { console.log('NOT WHOLE', name, mpp, String(e.message).slice(0, 100)); }
  }
  await b.close(); server.close();
}
console.log('split: done');
