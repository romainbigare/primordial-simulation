// Long-lived driver: keeps one browser warm; run JS snippets posted to http://127.0.0.1:8899 with {page, H} in scope.
import { createServer } from 'node:http';
import * as P from '/home/user/primordial-simulation/web/look/page.mjs';
import { worlds } from '/home/user/primordial-simulation/web/look/worlds.mjs';
import { readFileSync } from 'node:fs';
const spec = JSON.parse(readFileSync('/home/user/primordial-simulation/web/look/scenes.json','utf8')).worlds;
const seed1 = spec.seed1;
const dates = [9.75, 42.75];
const w = worlds('seed1', seed1, dates);
console.log(w);
const { server, url: base } = await P.serve();
const sitename = 'site';
P.site(sitename);
const browser = await P.launch();
const state = { page: null };
const H = { P, base, worlds, spec, browser, state, w, sitename };
H.open = async (world, o={}) => { if (state.page) await state.page.close(); state.page = await P.open(browser, base, sitename, world, o); return state.page; };
createServer(async (req, res) => {
  let body=''; for await (const c of req) body+=c;
  try {
    const f = new (Object.getPrototypeOf(async function(){}).constructor)('H','page', body);
    const r = await f(H, state.page);
    res.end(JSON.stringify(r ?? null));
  } catch (e) { res.statusCode=500; res.end(String(e.stack||e)); }
}).listen(8899, '127.0.0.1', () => console.log('ready'));
