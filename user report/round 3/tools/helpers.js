H.cell = await H.state.page.evaluate(()=>window.__ew.world.meta.cell_m);
H.px2sq = async (px,py)=>{ const w=await H.where(); return {x:+(w.x+(px-500)*w.mpp/H.cell).toFixed(3), y:+(w.y+(py-350)*w.mpp/H.cell).toFixed(3)}; };
H.ladder = async (name,x,y,mpps)=>{ const out=[]; for(const m of mpps){ await H.cam(x,y,m); const s=await H.snap(`${name}_${String(m).padStart(7,"0")}`); out.push([m,s.ms]); } return out; };
H.log=[];
H.batch = async (jobs)=>{ H.busy=true; for(const [n,x,y,m] of jobs){ const t=Date.now(); try{ await H.ladder(n,x,y,m);}catch(e){H.log.push(n+" ERR "+e.message)} H.log.push(n+" done "+((Date.now()-t)/1000|0)+"s"); } H.busy=false; };
H.batchRun=(jobs)=>{ H.batch(jobs).catch(e=>{H.log.push("ERR "+e.stack);H.busy=false}); return "started"; };
return H.cell;
