// The ground job's time and its mean's spread for the GROUND_DRAWS this build has: the job timed, its ground and count (first patch, latest frame) read back, and the marks' decide pass timed on places not decided yet.
import { writeFileSync } from 'node:fs';
import { P, at } from './common.mjs';
const [out, tag] = [process.argv[2], process.argv[3]];
P.site('wp11-draws-' + tag, null);
const { server, url } = await P.serve();
const b = await P.launch();
const page = await P.open(b, url, 'wp11-draws-' + tag, at, { px: 400, scale: 1, months: 1 });
await P.look(page, { x: 28.31, y: 13.45, mpp: 5 });
let w = -1;
for (let i = 0; i < 40 && w < 0; i++) w = await P.settle(page, 60000);
const r = await page.evaluate(() => {
  const e = window.__ew, st = e.map.st, gpu = st.gpu, layer = st.layer, ver = st.versions.shown, rec = layer.record(ver.cover, st.cellM, 50), gen = rec.gen;
  const tiny = gpu.texture('t', 1, 1, 'rgba8unorm', 1, 1, true), res = { ms: [], texels: 0 };
  for (let i = 0; i < 3; i++) {
    gen.grounded.clear(); const todo = layer.groundTodo(rec, ver.land), d = layer.decidingOf(gpu, todo); res.texels = todo.reduce((n, t) => n + t.rect[2] * t.rect[3], 0);
    const t = performance.now(); layer.decideSome(gpu, d, Infinity); gpu.readNow(tiny); res.ms.push(performance.now() - t);
  }
  const back = gpu.back, gl = back.gl, W = gen.made.w, H = gen.made.h, buf = new Uint16Array(4 * W * H);
  const half = x => { const s = x >> 15, ex = (x >> 10) & 31, m = x & 1023; return (s ? -1 : 1) * (ex === 0 ? m * 2 ** -24 : (1 + m / 1024) * 2 ** (ex - 15)); };
  res.layers = [0, 1].map(l => { const t = gpu.inner({ of: gen.made, layer: l }), fb = back.framebuffer([{ t: t.of, layer: t.layer }]); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.readPixels(0, 0, W, H, gl.RGBA, gl.HALF_FLOAT, buf); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return Array.from(buf, half); });
  let cells = 0; const od = layer.decidingOf.bind(layer); layer.decidingOf = (g, t) => { const d = od(g, t); cells += d.cells; return d; };
  const c = e.world.meta.cell_m; res.marks = [];
  for (const [x, y] of [[4.2, 5.3], [12.7, 21.1], [20.4, 9.8], [8.9, 26.4]]) {
    const was = cells, t = performance.now(); const n = e.map.treesIn({ x: x * c, y: y * c, turn: 0, lengthM: 300, widthM: 300 }).length; res.marks.push({ cells: cells - was, ms: performance.now() - t, trees: n });
  }
  layer.decidingOf = od;
  return res;
});
writeFileSync(`${out}/draws_${tag}.json`, JSON.stringify(r));
console.log(tag, 'job ms', r.ms.map(x => Math.round(x)), 'texels', r.texels, 'marks', JSON.stringify(r.marks));
await b.close(); server.close();
