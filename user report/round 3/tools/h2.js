// real mouse wheel zoom with a picture after every notch
H.wheelRun = async (name, px, py, notches, dir=-1) => { H.busy2=true; const out=[]; for (let i=0;i<=notches;i++){ if(i>0){ await H.state.page.mouse.move(px,py); await H.state.page.mouse.wheel(0, dir*300); await H.sleep(250);} const w=await H.where(); const s=await H.snap(`${name}_${String(i).padStart(2,"0")}_${w.mpp.toFixed(3)}`); out.push(w.mpp.toFixed(3)); } H.busy2=false; H.log.push(name+" wheel done "+out.join(",")); return out; };
H.wheelBg=(...a)=>{ H.wheelRun(...a).catch(e=>{H.log.push("ERR "+e.stack);H.busy2=false}); return "started"; };
// drag pan: n drags with a picture after each
H.panRun = async (name, px, py, dx, dy, n) => { const pg=H.state.page; for(let i=0;i<=n;i++){ if(i>0){ await pg.mouse.move(px,py); await pg.mouse.down(); await pg.mouse.move(px+dx/2,py+dy/2,{steps:6}); await pg.mouse.move(px+dx,py+dy,{steps:6}); await pg.mouse.up(); await H.sleep(150);} const w=await H.where(); await H.snap(`${name}_${String(i).padStart(2,"0")}`);} H.log.push(name+" pan done"); };
H.panBg=(...a)=>{ H.panRun(...a).catch(e=>{H.log.push("ERR "+e.stack)}); return "started"; };
return 1;
