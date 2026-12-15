// node compile.mjs TAG : opens the page of web/dist and prints when each program is made, until marks, cover and ground are ready.
import { P, at } from './common.mjs';
const tag = process.argv[2] ?? 'x';
P.site('wp11c-' + tag, null);
const { server, url } = await P.serve();
const b = await P.launch();
const t0 = Date.now();
const page = await P.open(b, url, 'wp11c-' + tag, at, { px: 390, scale: 2, months: 0 });
const made = [];
for (let i = 0; i < 80; i++) {
  const d = await page.evaluate(names => { const e = window.__ew, gpu = e.map.st.gpu; return { ready: names.every(n => gpu.ready(n)), made: e.programs() }; }, (process.env.NAMES ?? 'land,marks,reach,cover,ground').split(','));
  made.push(...d.made);
  if (d.ready) { console.log('COMPILE', tag, JSON.stringify(made.map(p => [p.name, p.made_ms]))); break; }
  await new Promise(r => setTimeout(r, 5000));
}
console.log('COMPILE total s', tag, Math.round((Date.now() - t0) / 1000));
await b.close(); server.close();
