// Warm browser driver: POST a JS body to :8899 with (H, page) in scope.
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import * as P from '/home/user/primordial-simulation/web/look/page.mjs';
const SH = './shots';
const { url: base } = await P.serve();
P.site('site');
const browser = await P.launch();
const st = { page: null };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const H = { P, base, SH, st, sleep };
H.WORLDS = { A:'worlds/seed1-v192-c18a942b6e95/snap_00042_09.bin.gz', B:'worlds/seed1-v192-c18a942b6e95/snap_00009_09.bin.gz', C:'worlds/seed7/snap_00025_09.bin.gz' };
// open world with the whole user interface visible (as a user sees it)
H.open = async (w, {W=1000,Hh=700,scale=1}={}) => {
  if (st.page) await st.page.close();
  const page = await browser.newPage({ viewport:{width:W,height:Hh}, deviceScaleFactor:scale });
  page.errors=[]; page.on('console', m=>{ if(m.type()==='error'||m.type()==='warning') page.errors.push(m.text().slice(0,200)); }); page.on('pageerror', e=>page.errors.push('pageerror: '+e.message));
  await page.goto(`${base}/site/index.html?world=${base}/${H.WORLDS[w]||w}`);
  await P.opened(page);
  st.page = page; return 'opened';
};
// put world point (x,y squares) at screen centre, mpp metres per css px
H.go = async (x,y,mpp) => { await st.page.evaluate(({x,y,mpp})=>{ const e=window.__ew,m=e.map,cv=document.getElementById('cv'),s=e.world.meta.cell_m/mpp; m.cam={s,ox:cv.clientWidth/2-x*s,oy:cv.clientHeight/2-y*s}; m.fitted=false; m.invalidate(); },{x,y,mpp}); await sleep(300); };
H.snap = async (name,x,y,mpp,{full=true}={}) => { if(x!=null) await H.go(x,y,mpp); const w=await P.settle(st.page,240000); await st.page.mouse.move(2,2); const f=`${SH}/${name}.png`; if(full) await st.page.screenshot({path:f}); else await (await st.page.$('#map')).screenshot({path:f}); return w; };
H.cam = () => st.page.evaluate(()=>{const m=window.__ew.map,e=window.__ew;return {s:m.cam.s,ox:m.cam.ox,oy:m.cam.oy,cell:e.world.meta.cell_m,year:e.world.meta.frames[0].year,day:e.world.meta.frames[0].day, w:innerWidth,h:innerHeight}});
H.MPPS=[100,50,25,12,6,3,1.5,0.75,0.4,0.2,0.1,0.05,0.02];
H.ladder = async (name,x,y,mpps=H.MPPS)=>{ const out=[]; for(const m of mpps){ const t=Date.now(); try{ await H.snap(`${name}_${String(m).padStart(7,'0')}`,x,y,m); out.push([m,Date.now()-t]);}catch(e){out.push([m,'ERR '+e.message]);} } return out; };
createServer(async (req,res)=>{ let b=''; for await (const c of req) b+=c; try{ const f=new (Object.getPrototypeOf(async function(){}).constructor)('H','page',b); const r=await f(H,st.page); res.end(JSON.stringify(r??null)); }catch(e){ res.statusCode=500; res.end(String(e.stack||e)); } }).listen(8899,'127.0.0.1',()=>console.log('ready'));
