// Helpers I sent to the warm browser (driver.mjs) with run.sh. Paste into one run.sh call after H.open.
// H.batchRun([[name, x, y, [m/px list]], ...]) takes a zoom ladder at each place, in the background; H.log shows progress.
H.batch = async (jobs)=>{ H.log=[]; H.busy=true; for(const [n,x,y,m] of jobs){ const t=Date.now(); await H.ladder(n,x,y,m); H.log.push(n+" done "+((Date.now()-t)/1000|0)+"s"); } H.busy=false; };
H.batchRun=(jobs)=>{ H.batch(jobs).catch(e=>{H.log.push("ERR "+e.stack);H.busy=false}); return "started"; };
// H.wheel(name, x, y, startMpp, notches): real mouse-wheel zoom (one notch of 300 = x0.64) with a picture after each.
// H.pan(name, x, y, mpp, dx, dy, n): n left-button drags of (dx,dy) pixels with a picture after each.
// Do not open another world while a batch runs: both would share one page.
