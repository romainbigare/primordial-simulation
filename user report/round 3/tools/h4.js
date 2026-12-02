// quick picture, no waiting for settle (what a player sees while things move)
H.quick = async (name)=>{ const f=`${H.state.shots}/${name}.png`; await H.state.page.screenshot({path:f,timeout:150000}); return f; };
// hold the mouse at (x,y) for n quick pictures, then release and take m more (gap ms between)
H.hold = async (name,x,y,n,m,gap=700)=>{ const pg=H.state.page; await pg.mouse.move(x,y); await H.sleep(300); await pg.mouse.down(); const t0=Date.now();
  for(let i=0;i<n;i++){ await H.sleep(gap); await H.quick(`${name}_h${i}`); }
  await pg.mouse.up(); const held=Date.now()-t0;
  for(let i=0;i<m;i++){ await H.sleep(gap); await H.quick(`${name}_r${i}`); }
  return held; };
// drag along a path of points while holding
H.dragPath = async (name,pts,n,m,gap=500)=>{ const pg=H.state.page; await pg.mouse.move(...pts[0]); await pg.mouse.down(); let k=0; for(const p of pts.slice(1)){ await pg.mouse.move(p[0],p[1],{steps:8}); if(k++%1==0) await H.quick(`${name}_d${k}`);} await pg.mouse.up(); for(let i=0;i<m;i++){ await H.sleep(gap); await H.quick(`${name}_r${i}`);} };
return 1;
