H.snap = async (name, o={}) => { const t=Date.now(); const w=await H.P.settle(H.state.page, 240000); const f=`${H.state.shots}/${name}.png`;
  for(let k=0;k<3;k++){ try{ await H.state.page.screenshot({path:f, timeout:150000}); break;}catch(e){ if(k==2) throw e; await H.sleep(3000);} }
  return {f, waited:w, ms:Date.now()-t}; };
return 1;
