H.MPPS=[100,50,25,12,6,3,1.5,0.75,0.4,0.2,0.1,0.05,0.02];
H.ladder = async (name,x,y,mpps=H.MPPS)=>{ const out=[]; for (const m of mpps){ const t=Date.now(); try{ await H.snap(`${name}_${String(m).padStart(6,"0")}`,x,y,m); out.push([m,Date.now()-t]); }catch(e){ out.push([m,"ERR "+e.message]); } } return out; };
return "ok";
