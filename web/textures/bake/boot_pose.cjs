// Renders the boot's poses (boot.html, boot_render.js) to pose_<yaw>.png, one for each heading of the JSON list given as `[[pitch, yaw], ...]` (the page ships yaws 90, 135, 180, 270 at pitch 0): `node boot_pose.cjs '[[0,90],[0,135],[0,180],[0,270]]'`.
// Serve this folder with the three.js build (node_modules/three) and the model's files in `boot/` (web/textures/SOURCES.md `boot.webp`) at http://localhost:8841, then pack the result with `python3 -I boot.py DIR`.
const {chromium}=require('playwright');const fs=require('fs');
(async()=>{
const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const p=await b.newPage({viewport:{width:400,height:300}});
p.on('console',m=>{if(!/GPU stall|Driver Message/.test(m.text()))console.log('C',m.text())});p.on('pageerror',e=>console.log('E',e.message));
await p.goto('http://localhost:8841/boot.html');
await p.waitForFunction(()=>window.ready2===true,null,{timeout:60000});
const pitches=JSON.parse(process.argv[2]||'[0]');
for(const pt of pitches){
 const u=await p.evaluate(a=>window.poseSprite({pitch:a[0],yaw:a[1]}),pt);fs.writeFileSync(`pose_${pt[1]}.png`,Buffer.from(u.split(',')[1],'base64'));
 if(process.argv[3]==='shadow'){const s=await p.evaluate(a=>window.shadowSprite({pitch:a[0],yaw:a[1]}),pt);fs.writeFileSync(`out_shadow_${pt[0]}_${pt[1]}.png`,Buffer.from(s.split(',')[1],'base64'));}
}
await b.close();})();
