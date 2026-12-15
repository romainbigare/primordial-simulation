// node firstdraw.mjs TAG : the page of web/dist with each program's first draw (gpu-webgl2.ts `firstDraw`: the browser makes the state a program is drawn with at its first draw) timed, and when each program is made, until marks, cover and ground are ready.
import { P, at } from './common.mjs';
const tag = process.argv[2] ?? 'x';
P.site('wp11fd-' + tag, null);
const { server, url } = await P.serve();
const b = await P.launch();
const t0 = Date.now();
const page = await P.open(b, url, 'wp11fd-' + tag, at, { px: 390, scale: 2, months: 0 });
await page.evaluate(() => {
  const back = window.__ew.map.st.gpu.back, was = back.firstDraw.bind(back), began = performance.now();
  window.__fd = [];
  back.firstDraw = name => { const t = performance.now(); was(name); window.__fd.push([name, Math.round(t - began), Math.round(performance.now() - t)]); };
});
const made = [];
for (let i = 0; i < 120; i++) {
  const d = await page.evaluate(() => { const e = window.__ew, gpu = e.map.st.gpu; return { ready: ['land', 'marks', 'reach', 'cover', 'ground'].every(n => gpu.ready(n)), made: e.programs(), fd: window.__fd }; });
  made.push(...d.made);
  if (d.ready) { console.log('FIRSTDRAW', tag, 'name, begun ms after the hook, ms taken:', JSON.stringify(d.fd)); console.log('MADE', tag, JSON.stringify(made.map(p => [p.name, p.made_ms]))); break; }
  await new Promise(r => setTimeout(r, 5000));
}
console.log('FIRSTDRAW total s', tag, Math.round((Date.now() - t0) / 1000));
await b.close(); server.close();
