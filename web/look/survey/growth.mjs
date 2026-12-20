#!/usr/bin/env node
// Re-run selected cases with annual snapshots and measure their actual sites.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { habitatReport } from './habitats.mjs';
import { trainingSeeds } from './manifest.mjs';
const root = resolve(import.meta.dirname, '../../..');
const out = resolve(root, process.argv[2] ?? 'out/look/survey/growth');
const ew = join(root, 'target/fast/ew'), survey = join(root, 'target/fast/examples/landscape');
const cases = [
  { id:'default-20', seed:1, size:32, shape:'highlands', band:'20,65', years:20 },
  { id:'dry-20', seed:5, size:24, shape:'dunes', band:'18,35', weather:'continental', years:20 },
  { id:'warm', seed:3, size:32, shape:'drawn', band:'5,50', years:10 },
  { id:'warm-paired', seed:1, size:32, shape:'highlands', band:'5,50', years:10 },
  { id:'tropical', seed:1, size:32, shape:'highlands', band:'0,22', years:10 },
  { id:'subtropical', seed:1, size:32, shape:'highlands', band:'18,35', years:10 },
  { id:'mild', seed:1, size:32, shape:'highlands', band:'30,55', years:10 },
  { id:'dry-strong', seed:5, size:24, shape:'dunes', band:'18,35', years:10 },
];
const env = { ...process.env, RAYON_NUM_THREADS:'1' };
const hash = p => createHash('sha256').update(readFileSync(p)).digest('hex');
const ewHash = hash(ew), surveyHash = hash(survey);
mkdirSync(out, { recursive: true });
const pinnedEw = join(out, `ew-${ewHash}`), pinnedSurvey = join(out, `landscape-${surveyHash}`);
for (const [source, target] of [[ew,pinnedEw],[survey,pinnedSurvey]]) writeFileSync(target, readFileSync(source), { mode: 0o755 });
const terrainDir = resolve(out, '../terrain');
if (!existsSync(terrainDir)) throw new Error('Run the complete terrain panel first; ranking inputs are missing');
{
  const { readdirSync } = await import('node:fs');
  const ranked = readdirSync(terrainDir).filter(x => x.startsWith('training-') && x.endsWith('-32-highlands-wide.json')).map(x => JSON.parse(readFileSync(join(terrainDir,x),'utf8'))).sort((a,b) => a.data.terrain.gentle_upland.area_km2 - b.data.terrain.gentle_upland.area_km2);
  if (ranked.length !== trainingSeeds.length || !trainingSeeds.every(seed => ranked.some(r => r.case.seed === seed)) || ranked.some(r => r.binaryHash !== surveyHash)) throw new Error('Run the complete terrain panel with the current landscape executable before selecting ranked cases');
  for (const [label, r] of [['poor',ranked[0]],['promising',ranked.at(-1)]]) cases.push({ id:`ranked-${label}`, seed:r.case.seed, size:32, shape:'highlands', band:'20,65', years:10 });
}
const commonYear = [];
const report = ['# Growth snapshot measurements', '', 'These are actual yearly snapshots. Sites are the same simulation cell across years; closure is a proxy requiring summed crown projection of plant groups at least 2 m tall to reach 50% of land area; projections can overlap. Adjacent-water and coastal-potential are coarse cell proxies.'];
for (const c of cases) {
  console.error(`Measuring ${c.id}`);
  const dir = join(out,c.id); mkdirSync(dir,{recursive:true});
  const args = ['run','--seed',String(c.seed),'--size',String(c.size),'--shape',c.shape,'--band',c.band,...(c.weather ? ['--weather',c.weather] : []),'--roster','--fauna-year','10','--years',String(c.years),'--snapshots-every','1','--pictures-every','0','--frames-every','1000','--out',dir];
  const snapshots = Array.from({length:c.years}, (_, i) => {
    const year = String(i + 1).padStart(5,'0');
    return { snap: join(dir, `snap_${year}.bin.gz`), json: join(dir, `survey_${year}.json`) };
  });
  const cacheKey = JSON.stringify({ ewHash, args });
  const stamp = join(dir, 'run-key.json');
  const reusable = snapshots.every(({snap}) => existsSync(snap)) && existsSync(stamp) && readFileSync(stamp,'utf8') === cacheKey;
  if (!reusable) {
    const run = spawnSync(pinnedEw,args,{cwd:root,env,encoding:'utf8',maxBuffer:50_000_000});
    writeFileSync(join(dir,'run.log'),run.stdout+run.stderr);
    if (run.status !== 0) throw new Error(`${c.id} failed: ${run.stderr}`);
    writeFileSync(stamp,cacheKey);
  }
  writeFileSync(join(dir,'command.json'),JSON.stringify({command:[ew,...args], rayonThreads:1},null,2));
  const years=[];
  for (const {snap, json} of snapshots) {
    const derivedKey = JSON.stringify({ surveyHash, snapshotHash: hash(snap) });
    const derivedStamp = `${json}.key`;
    if (!existsSync(json) || !existsSync(derivedStamp) || readFileSync(derivedStamp,'utf8') !== derivedKey) {
      const run=spawnSync(pinnedSurvey,['snapshot',snap],{cwd:root,env,encoding:'utf8',maxBuffer:100_000_000});
      if(run.status!==0) throw new Error(`${snap}: ${run.stderr}`);
      JSON.parse(run.stdout); writeFileSync(json,run.stdout); writeFileSync(derivedStamp,derivedKey);
    }
    years.push(JSON.parse(readFileSync(json,'utf8')));
  }
  if (['default-20','warm-paired','mild','subtropical','tropical','dry-20','dry-strong'].includes(c.id)) commonYear.push([c.id, years[9].ecology]);
  const last=years.at(-1).ecology, sites=last.sites.filter(s=>s.land_m2>0), area=sites.reduce((a,s)=>a+s.land_m2,0);
  const mean = key => sites.reduce((a,s)=>a+s[key]*s.land_m2,0)/area;
  const closed=sites.filter(s=>s.closed_canopy), wet=sites.filter(s=>s.wet_land_share>=0.5);
  const sustained=sites.filter(s=>years.slice(-5).every(y=>y.ecology.sites[s.cell].closed_canopy));
  const boundary=last.adjacencies.filter(e=>last.sites[e.a].closed_canopy !== last.sites[e.b].closed_canopy).reduce((a,e)=>a+e.shared_width_m,0);
  const f=n=>Number(n).toLocaleString('en-US',{maximumFractionDigits:2});
  report.push('', `## ${c.id}`, '',
    `Seed ${c.seed}, ${c.shape}, size ${c.size}, band ${c.band}${c.weather ? `, ${c.weather} weather` : ''}, ${c.years} years.`, '',
    `Final land ${f(area/1e6)} km². Land-weighted rainfall ${f(mean('rain_mm_year'))} mm/year. ` +
    `Mean moisture limitation ${f(mean('moisture_idle'))}. Cover ${f(sites.reduce((a,s)=>a+s.cover_kg,0)/1e6)} million kg.`, '',
    `Closed canopy proxy ${closed.length}/${sites.length} land cells. ${sustained.length} met it in every one of the last five annual snapshots. ` +
    `Wet share ≥50% in ${wet.length} cells. ${sites.filter(s=>s.adjacent_water).length} land cells neighbour water. ` +
    `Closure boundary length ${f(boundary/1000)} km. Inland pool area ${f(last.lakes.reduce((a,l)=>a+l.area_m2,0)/1e6)} km².`, '',
    `Largest closed component ${f(Math.max(0,...last.closed_canopy_components.map(x=>x.land_m2))/1e6)} km². ` +
    `${sites.filter(s=>s.closed_canopy && s.adjacent_water).length} closed cells neighbour water.`,
    habitatReport(years));
}
report.push('', '## Paired year-10 comparison', '',
  'Same seed, size, shape and roster within each climate or weather group. Rain is the land-area-weighted moving average over roughly one year at the year-10 snapshot.',
  '', '| Case | Land cells | Closed cells | Wet ≥50% cells | Land-weighted rain (mm/year) |', '|---|---:|---:|---:|---:|');
for (const [id,e] of commonYear) {
  const a=e.sites.filter(s=>s.land_m2>0), land=a.reduce((n,s)=>n+s.land_m2,0);
  const rain = a.reduce((n,s)=>n+s.rain_mm_year*s.land_m2,0)/land;
  report.push(`| ${id} | ${a.length} | ${a.filter(s=>s.closed_canopy).length} | ${a.filter(s=>s.wet_land_share>=0.5).length} | ${rain.toFixed(1)} |`);
}
writeFileSync(join(out,'growth-report.md'),report.join('\n')+'\n');
