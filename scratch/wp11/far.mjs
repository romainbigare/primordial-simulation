// The far picture with and without the cap of the marks' union on the field's clumps, at the video's place (run from the repo root): pictures of 10 and 5 m/px.
import { writeFileSync } from 'node:fs';
import { P, programs, patch, at } from './common.mjs';
const out = process.argv[2];
const V = {
  cap: [],
  nocap: [['lib/cover_field.wgsl', 'let crowns = left * marks_union(clumped(c, mean, near) / max(left, 1e-6), ground, cover_look.sides[l]);', 'let crowns = clumped(c, mean, near);']],
};
for (const name of (process.env.VARIANTS ?? Object.keys(V).join(',')).split(',')) {
  const site = 'wp11f-' + name;
  P.site(site, programs(site, dir => V[name].forEach(([f, t, b]) => patch(dir, f, t, b, 'far'))));
  const { server, url } = await P.serve();
  const b = await P.launch();
  const page = await P.open(b, url, site, at, { px: 390, scale: 2, months: 0 });
  for (const mpp of (process.env.MPPS ?? '10,5').split(',').map(Number)) {
    await P.look(page, { x: 28.31, y: 13.45, mpp });
    let w = -1; for (let i = 0; i < 40 && w < 0; i++) w = await P.settle(page, 60000);
    try { const { png } = await P.shot(page); writeFileSync(`${out}/far_${name}_${mpp}.png`, png); console.log('far', name, mpp); } catch (e) { console.log('NOT WHOLE', name, mpp, String(e.message).slice(0, 100)); }
  }
  await b.close(); server.close();
}
console.log('far: done');
