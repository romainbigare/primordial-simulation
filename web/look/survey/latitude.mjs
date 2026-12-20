#!/usr/bin/env node
// Paired actual-snapshot latitude study; see latitude.README.md for definitions and limits.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { trainingSeeds } from './manifest.mjs';
import { snapName } from '../worlds.mjs';

const ROOT = resolve(import.meta.dirname, '../../..');
const OUT = resolve(ROOT, process.argv[2] ?? 'out/look/latitude');
const EW = join(ROOT, 'target/fast/ew'), SURVEY = join(ROOT, 'target/fast/examples/landscape');
const SEEDS = trainingSeeds.slice(0, 3);
const BANDS = { wide: [20, 65], warm: [5, 50], mild: [30, 55], tropical: [0, 22], broad: [5, 65] };
const DATES = [10, 10.5]; // January and July in one simulated year.
const COLD = 283.15, WARM = 293.15, LAT_BIN = 5;
const ENV = { ...process.env, RAYON_NUM_THREADS: '1' };
const hash = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const sha = { ew: hash(EW), survey: hash(SURVEY) };
mkdirSync(OUT, { recursive: true });
const pin = (file, digest, name) => { const target = join(OUT, `${name}-${digest}`); if (!existsSync(target)) writeFileSync(target, readFileSync(file), { mode: 0o755 }); return target; };
const ew = pin(EW, sha.ew, 'ew'), survey = pin(SURVEY, sha.survey, 'landscape');
function command(bin, args, label) {
  const r = spawnSync(bin, args, { cwd: ROOT, env: ENV, encoding: 'utf8', maxBuffer: 100_000_000 });
  if (r.status !== 0) throw new Error(`${label}: ${r.error ?? r.stderr}`);
  return r;
}
const sum = xs => xs.reduce((a, b) => a + b, 0);
const pct = (a, b) => b ? 100 * a / b : null;
const weighted = (sites, f) => sum(sites.map(s => s.land_m2 * f(s))) / sum(sites.map(s => s.land_m2));
function quantile(xs, q) {
  if (!xs.length) return null;
  xs.sort((a, b) => a - b);
  return xs[Math.floor(q * (xs.length - 1))];
}
// Within 5-degree latitude bins, demean height and temperature, then fit a land-weighted slope.
function altitudeSlope(sites) {
  const groups = new Map();
  for (const s of sites) { const k = Math.floor(s.latitude_deg / LAT_BIN); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); }
  let xx = 0, xy = 0, used = 0;
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const z = weighted(group, s => s.ground_m), t = weighted(group, s => s.ground_k);
    for (const s of group) { const dz = s.ground_m - z; xx += s.land_m2 * dz * dz; xy += s.land_m2 * dz * (s.ground_k - t); used++; }
  }
  return { kelvin_per_km: xx ? 1000 * xy / xx : null, cells: used, bins: groups.size };
}
function measures(e) {
  const sites = e.sites.filter(s => s.land_m2 > 0), land = sum(sites.map(s => s.land_m2));
  const area = f => sum(sites.filter(f).map(s => s.land_m2));
  const edges = e.adjacencies.filter(a => e.sites[a.a].land_m2 > 0 && e.sites[a.b].land_m2 > 0);
  const jumps = edges.map(a => Math.abs(e.sites[a.a].ground_k - e.sites[a.b].ground_k));
  const crossings = threshold => edges.filter(a => (e.sites[a.a].ground_k < threshold) !== (e.sites[a.b].ground_k < threshold));
  return { cells: sites.length, land_m2: land, cold_pct: pct(area(s => s.ground_k < COLD), land), temperate_pct: pct(area(s => s.ground_k >= COLD && s.ground_k < WARM), land), warm_pct: pct(area(s => s.ground_k >= WARM), land), mean_ground_k: weighted(sites, s => s.ground_k), closed_pct: pct(area(s => s.closed_canopy), land), edge_count: edges.length, jump_p95_k: quantile(jumps, 0.95), jump_max_k: quantile(jumps, 1), cold_crossings: crossings(COLD).length, warm_crossings: crossings(WARM).length, altitude: altitudeSlope(sites) };
}
function seasonal(jan, jul) {
  const pairs = jan.sites.filter(a => a.land_m2 > 0 && jul.sites[a.cell]?.land_m2 > 0).map(a => [a, jul.sites[a.cell]]);
  const area = sum(pairs.map(([a,b]) => Math.min(a.land_m2,b.land_m2)));
  const flip = sum(pairs.filter(([a,b]) => Math.min(a.ground_k,b.ground_k) < COLD && Math.max(a.ground_k,b.ground_k) >= WARM).map(([a,b]) => Math.min(a.land_m2,b.land_m2)));
  return { common_land_m2: area, crosses_both_pct: pct(flip, area), mean_abs_change_k: area ? sum(pairs.map(([a,b]) => Math.min(a.land_m2,b.land_m2) * Math.abs(a.ground_k-b.ground_k))) / area : null };
}
function runCase(seed, band, limits) {
  const id = `${band}-${seed}`, dir = join(OUT, id); mkdirSync(dir, { recursive: true });
  const args = ['run','--seed',String(seed),'--size','32','--shape','highlands','--band',limits.join(','),'--weather','strong','--roster','--fauna-year','10','--years','11','--snapshots-at',DATES.join(','),'--pictures-every','0','--frames-every','1000','--out',dir];
  const key = JSON.stringify({ sha, args });
  const stamp = join(dir,'key.json'), snaps = DATES.map(d => join(dir,snapName(d)));
  if (!(existsSync(stamp) && readFileSync(stamp,'utf8') === key && snaps.every(existsSync))) {
    const r = command(ew,args,id); writeFileSync(join(dir,'run.log'),r.stdout+r.stderr); writeFileSync(stamp,key);
  }
  const snapshots = snaps.map((snap, i) => {
    const file = join(dir, `survey-${DATES[i]}.json`), derived = JSON.stringify({ snapshot: hash(snap), survey: sha.survey }), stamp = `${file}.key`;
    if (!(existsSync(file) && existsSync(stamp) && readFileSync(stamp,'utf8') === derived)) {
      const r = command(survey,['snapshot',snap],snap); JSON.parse(r.stdout); writeFileSync(file,r.stdout); writeFileSync(stamp,derived);
    }
    return JSON.parse(readFileSync(file,'utf8'));
  });
  return { seed, band, limits, args, snapshots: snapshots.map(s => ({ source:s.source, metrics:measures(s.ecology) })), seasonal:seasonal(...snapshots.map(s=>s.ecology)) };
}
const results = [];
for (const seed of SEEDS) for (const [band, limits] of Object.entries(BANDS)) {
  console.error(`Measuring ${band}, seed ${seed}`);
  results.push(runCase(seed, band, limits));
  writeFileSync(join(OUT,'results.json'), JSON.stringify({ sha, seeds:SEEDS, dates:DATES, bands:BANDS, results }, null, 2)+'\n');
}
const f = x => x == null ? '—' : x.toFixed(1);
const report = ['# Latitude and altitude study', '', 'Controlled experiment on an initial Phase 9 candidate with altered rise rings; geography has since been revised separately. These results are not a study of the final geography.', '', `Paired training seeds ${SEEDS.join(', ')}; Highlands size 32; strong weather, roster, fauna year 10; January and July of year 10. Executable SHA-256: ew ${sha.ew}, survey ${sha.survey}.`, '', 'Ground temperature screens are descriptive: cold <10°C, temperate 10–20°C, warm ≥20°C. These are snapshots of simulated ground temperature, not climate classifications or plant tolerances. Percentages use land area. Closure is an overlapping-crown proxy, not measured forest cover.', '', '| Seed | Band | Month | Cold % | Temperate % | Warm % | Closed % | Mean °C | Neighbour p95 / max K | 10 / 20°C crossings | Altitude K/km |', '|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---:|'];
for (const r of results) for (let i=0; i<2; i++) { const m=r.snapshots[i].metrics; report.push(`| ${r.seed} | ${r.band} ${r.limits.join('–')} | ${i ? 'July' : 'January'} | ${f(m.cold_pct)} | ${f(m.temperate_pct)} | ${f(m.warm_pct)} | ${f(m.closed_pct)} | ${f(m.mean_ground_k-273.15)} | ${f(m.jump_p95_k)} / ${f(m.jump_max_k)} | ${m.cold_crossings} / ${m.warm_crossings} | ${f(m.altitude.kelvin_per_km)} |`); }
report.push('', '## Pairing checks against Wide in July', '', 'Cells are matched by index and checked by centre; elevation can diverge after ten years of simulation.', '', '| Seed | Band | Matched centres | Maximum centre error (squares) | Land cells in both | Mean absolute height difference (m) |', '|---:|---|---:|---:|---:|---:|');
for (const r of results.filter(r => r.band !== 'wide')) {
  const load = band => JSON.parse(readFileSync(join(OUT, `${band}-${r.seed}`, 'survey-10.5.json'), 'utf8')).ecology.sites;
  const a = load('wide'), b = load(r.band);
  if (a.length !== b.length) throw new Error(`Pair ${r.seed}/${r.band} has different cell counts`);
  const errors = a.map((x, i) => Math.hypot(x.x_sq-b[i].x_sq, x.y_sq-b[i].y_sq));
  const common = a.map((x, i) => [x,b[i]]).filter(([x,y]) => x.land_m2 > 0 && y.land_m2 > 0);
  report.push(`| ${r.seed} | ${r.band} | ${a.length} | ${Math.max(...errors).toFixed(6)} | ${common.length} | ${f(common.length ? sum(common.map(([x,y]) => Math.abs(x.ground_m-y.ground_m))) / common.length : null)} |`);
  if (Math.max(...errors) > 1e-6) throw new Error(`Pair ${r.seed}/${r.band} has mismatched cell centres`);
}
report.push('', '## Same-cell seasonal overlap', '', 'Land present in both snapshots that falls below 10°C in one and reaches 20°C in the other; mean absolute change uses the same matched cells. Neither metric implies simultaneous warm and cold conditions.', '', '| Seed | Band | Crosses both screens % | Mean absolute change K |', '|---:|---|---:|---:|');
for (const r of results) report.push(`| ${r.seed} | ${r.band} | ${f(r.seasonal.crosses_both_pct)} | ${f(r.seasonal.mean_abs_change_k)} |`);
report.push('', 'Each edge joins land-bearing adjacent simulation cells with positive shared boundary; jumps are absolute ground-temperature differences, unweighted by boundary length. A crossing counts an edge whose endpoints lie on opposite sides of a screen; it is not itself an error. The altitude coefficient is a land-weighted within-5°-latitude-bin regression of temperature on surface height, in K/km. It is observational, includes geographic and weather confounding, and is not a controlled causal lapse rate. Individual bins and cells are not independent. Coastal cells contribute only their land fraction; the temperature is a cell value.', '', 'These three training seeds and two months are a small, selected sample; the data do not establish year-round availability, causal climate effects, or performance on other shapes, sizes and seeds. The raw snapshots, cell surveys, commands and hashes are retained beside this report.');
writeFileSync(join(OUT,'report.md'),report.join('\n')+'\n');
console.log(join(OUT,'report.md'));
