// node kinds.mjs : of the squares given (SQUARES, default 539,541,571,572) the kinds' table of the trees' lattice: per kind and group the signed chance, the patch, the densities (strips, rest), the label, the reach, the height and the width.
import { P, at } from './common.mjs';
P.site('wp11c-kinds', null);
const { server, url } = await P.serve();
const b = await P.launch();
const page = await P.open(b, url, 'wp11c-kinds', at, { px: 390, scale: 2, months: 0 });
let have = null;
for (let i = 0; i < 80 && !have; i++) { have = await page.evaluate(() => window.__ew.map.cover() ? true : null); if (!have) await new Promise(r => setTimeout(r, 5000)); }
const squares = (process.env.SQUARES ?? '539,541,571,572').split(',').map(Number);
const out = await page.evaluate(squares => {
  const c = window.__ew.map.cover(), { w, h, planes, cols, table } = c, DOWN = window.__ew.lattices.PLANES_DOWN, L = 2, n = planes.kinds, g = planes.groups;
  const at = (k, sq) => { const x = sq % w, y = Math.floor(sq / w), X = Math.floor(k / DOWN) * w + x, Y = (k % DOWN) * h + y, i = (Y * cols * w + X) * 4; return [...table.slice(i, i + 4)].map(v => +v.toFixed(5)); };
  const rows = [];
  for (const sq of squares) for (let t = 0; t < n; t++) {
    const q = Math.floor(t / 4), c4 = t % 4;
    rows.push({ sq, kind: t, chance: at(L * n + t, sq), strips: at(planes.strips - 0 + q + L * 0, sq)[c4], rest: at(planes.rest + q, sq)[c4], label: at(planes.label + q, sq)[c4], reach: at(planes.reach + q, sq)[c4], patch: at(planes.patch + q, sq)[c4], height: at(planes.height + t, sq) });
  }
  return { w, h, n, g, rows };
}, squares);
console.log('KINDS', JSON.stringify({ w: out.w, h: out.h, n: out.n, g: out.g }));
for (const r of out.rows) if (r.chance.some(v => v !== 0)) console.log('KIND', JSON.stringify(r));
await b.close(); server.close();
