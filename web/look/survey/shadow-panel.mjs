#!/usr/bin/env node
// Paired weather and terrain controls for the mountain transect diagnostic.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';

const root = resolve(import.meta.dirname, '../../..');
const seeds = [1, 3, 5];
const cases = [
  ...seeds.map(seed => ({ seed, shape: 'highlands' })),
  { seed: 1, shape: 'one' },
  { seed: 3, shape: 'dunes' },
].flatMap(c => ['strong', 'continental'].map(weather => ({
  ...c, weather, size: 24, band: '20,65', id: `${c.shape}-${c.seed}-${weather}`,
})));
const [action, binaryArg, outputArg] = process.argv.slice(2);
if (action === 'compare' && binaryArg && outputArg && process.argv[5]) {
  compare(resolve(binaryArg), resolve(outputArg), resolve(process.argv[5]));
  process.exit(0);
}
if (!['plan', 'prepare', 'measure'].includes(action) || !binaryArg || !outputArg) {
  console.error('Usage: node web/look/survey/shadow-panel.mjs plan|prepare EW OUTPUT_DIR');
  process.exit(2);
}
const binary = resolve(binaryArg), output = resolve(outputArg);
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const binaryHash = hash(binary);
mkdirSync(output, { recursive: true });
const runs = cases.map(c => ({
  ...c,
  args: ['run', '--seed', String(c.seed), '--size', String(c.size), '--shape', c.shape,
    '--band', c.band, '--weather', c.weather, '--roster', '--fauna-year', '10',
    '--years', '3', '--pictures-every', '0', '--frames-every', '1000',
    '--monthly-years', '0', '--out', join(output, c.id)],
  snapshot: join(output, c.id, 'snap_00003.bin.gz'),
}));
const plan = {
  purpose: 'Fixed terrain and weather controls; diagnostics must select sites without rainfall ranking.',
  binary, binaryHash, rayonThreads: 1, runs,
  limitations: [
    'Three Highlands seeds are illustrative, not a distribution.',
    'One and Dunes are paired to Highlands at the same seed and weather, but changing shape also changes the generated terrain.',
    'Strong and Continental are matched by seed, shape, band, and initial roster.',
    'The same saved state must be passed to both diagnostics to isolate physics.',
    'Select geometry once, before comparing rain, and retain rejected or missing ranges.',
    'Run complete calendar years and report seasonal and year-to-year variation.',
    'Check signed transport budgets and air, ground, and boundary conservation separately.',
  ],
};
if (action !== 'measure') writeFileSync(join(output, 'plan.json'), JSON.stringify(plan, null, 2) + '\n');
if (action === 'prepare') for (const c of runs) {
  const dir = join(output, c.id), stamp = join(dir, 'run-key.json');
  const key = JSON.stringify({ binaryHash, args: c.args });
  if (existsSync(c.snapshot) && existsSync(stamp) && readFileSync(stamp, 'utf8') === key) continue;
  mkdirSync(dir, { recursive: true });
  console.error(`Preparing ${c.id}`);
  const result = spawnSync(binary, c.args, { cwd: root, env: { ...process.env, RAYON_NUM_THREADS: '1' }, encoding: 'utf8', maxBuffer: 50_000_000 });
  writeFileSync(join(dir, 'run.log'), (result.stdout ?? '') + (result.stderr ?? ''));
  if (result.status !== 0 || !existsSync(c.snapshot)) throw new Error(`${c.id} failed: ${result.error ?? result.status}`);
  writeFileSync(stamp, key);
}

// Run each diagnostic independently from the same prepared snapshot. The caller
// supplies an output directory per engine so neither series can overwrite another.
if (action === 'measure') {
  const source = process.argv[5] && resolve(process.argv[5]);
  const years = Number(process.argv[6] ?? 5);
  if (!source || !Number.isInteger(years) || years < 3) throw new Error('measure LANDSCAPE OUTPUT_DIR SNAPSHOT_DIR [YEARS >= 3]');
  const original = JSON.parse(readFileSync(join(source, 'plan.json'), 'utf8'));
  const results = [];
  for (const c of original.runs) {
    const snapshot = c.snapshot;
    const args = ['transect', snapshot, String(years)];
    const target = join(output, `${c.id}.json`);
    console.error(`Measuring ${c.id}`);
    const result = spawnSync(binary, args, { cwd: root, env: { ...process.env, RAYON_NUM_THREADS: '1' }, encoding: 'utf8', maxBuffer: 100_000_000 });
    if (result.status !== 0) throw new Error(`${c.id}: ${result.stderr || result.error || result.status}`);
    const data = JSON.parse(result.stdout);
    const record = { case: c.id, binaryHash, snapshotHash: hash(snapshot), args, data };
    writeFileSync(target, JSON.stringify(record, null, 2) + '\n');
    results.push({ case: c.id, file: target, status: data.status, snapshotHash: record.snapshotHash });
  }
  writeFileSync(join(output, 'index.json'), JSON.stringify({ binary, binaryHash, source, years, results }, null, 2) + '\n');
}

function compare(beforeDir, afterDir, reportPath) {
  const before = JSON.parse(readFileSync(join(beforeDir, 'index.json'), 'utf8'));
  const after = JSON.parse(readFileSync(join(afterDir, 'index.json'), 'utf8'));
  if (before.years !== after.years) throw new Error('Different measurement durations');
  const fmt = x => Number.isFinite(x) ? x.toFixed(1) : '—';
  const lines = ['# Mountain transect comparison', '',
    `Both engines start each case from the same prepared snapshot and measure ${before.years} complete years.`,
    `Diagnostic SHA-256: before ${before.binaryHash}, after ${after.binaryHash}.`, '',
    'One pair per world is selected using terrain alone. A and B are geographical sides; wind direction can change. This is not proof of a regional rain shadow.', '',
    '| Case | Engine | Status | Relief m | A / B rain mm/year | A / B evap mm/year | A / B annual rain range mm | A / B windward % |',
    '|---|---|---|---:|---:|---:|---:|---:|'];
  const details = [];
  for (const entry of before.results) {
    const other = after.results.find(r => r.case === entry.case);
    if (!other || other.snapshotHash !== entry.snapshotHash) throw new Error(`Unmatched snapshot: ${entry.case}`);
    const records = [entry, other].map((r, i) => JSON.parse(readFileSync(join(i ? afterDir : beforeDir, `${r.case}.json`), 'utf8')).data);
    if (records.every(r => r.status === 'ok') && JSON.stringify(records[0].selection) !== JSON.stringify(records[1].selection)) throw new Error(`Pair selection changed: ${entry.case}`);
    details.push('', `## ${entry.case}`, '');
    for (const [i, data] of records.entries()) {
      const label = i ? 'after' : 'before';
      if (data.status !== 'ok') {
        lines.push(`| ${entry.case} | ${label} | ${data.status} | — | — | — | — | — |`);
        details.push(`${label}: ${data.reason ?? data.status}.`);
        continue;
      }
      const years = data.annual;
      const mean = key => years.reduce((n, y) => n + y[key], 0) / years.length;
      const range = key => `${fmt(Math.min(...years.map(y => y[key])))}–${fmt(Math.max(...years.map(y => y[key])))}`;
      const seconds = data.monthly.reduce((n, m) => n + m.observed_seconds, 0);
      const share = side => 100 * data.monthly.reduce((n, m) => n + m[`${side}_windward_seconds`], 0) / seconds;
      lines.push(`| ${entry.case} | ${label} | ok | ${fmt(data.selection.ridge_above_higher_side_m)} | ${fmt(mean('a_rain_mm'))} / ${fmt(mean('b_rain_mm'))} | ${fmt(mean('a_evap_mm'))} / ${fmt(mean('b_evap_mm'))} | ${range('a_rain_mm')} / ${range('b_rain_mm')} | ${fmt(share('a'))} / ${fmt(share('b'))} |`);
      const axis = data.selection.axis_east_south;
      const months = Array.from({length: 12}, (_, month) => data.monthly.filter(m => m.month_of_year === month));
      const seasons = months.map(rows => rows.length ? [rows.reduce((n, m) => n + m.a.budget.rain_mm_over_cell, 0) / rows.length, rows.reduce((n, m) => n + m.b.budget.rain_mm_over_cell, 0) / rows.length] : [NaN, NaN]);
      const annual = years.map(y => `year ${y.year}: ${fmt(y.a_rain_mm)} / ${fmt(y.b_rain_mm)} mm (${y.a_relative_rain_class ?? 'unclassified'} / ${y.b_relative_rain_class ?? 'unclassified'})`).join('; ');
      const link = data.monthly.map(m => m.direct_a_to_b_net_mol).filter(Number.isFinite);
      const orientation = data.monthly.reduce((a, m) => (a[m.orientation] = (a[m.orientation] ?? 0) + 1, a), {});
      const directed = data.monthly.filter(m => m.orientation === 'a_windward' || m.orientation === 'b_windward');
      const windward = m => m.orientation === 'a_windward' ? m.a.budget.rain_mm_over_cell : m.b.budget.rain_mm_over_cell;
      const leeward = m => m.orientation === 'a_windward' ? m.b.budget.rain_mm_over_cell : m.a.budget.rain_mm_over_cell;
      const direction = directed.reduce((a, m) => { const delta = windward(m) - leeward(m); if (delta > 0) a.wetter++; else if (delta < 0) a.drier++; else a.equal++; return a; }, {wetter: 0, drier: 0, equal: 0});
      const humidity = side => data.monthly.reduce((n,m) => n + m[side].after.air_water_mole_fraction,0) / data.monthly.length;
      const sourceRain = side => data.monthly.reduce((n,m) => n + m[side].budget.air_rain_source_mol,0);
      const transport = side => ['air_internal_in_mol', 'air_internal_out_mol', 'air_outside_in_mol', 'air_outside_out_mol'].map(key => data.monthly.reduce((n, m) => n + m[side].budget[key], 0).toExponential(2)).join(' / ');
      details.push(`**${label}:** ridge ${JSON.stringify(data.selection.ridge.at_sq)}, A ${JSON.stringify(data.selection.a.at_sq)} (cell ${data.selection.a.cell}, air ${data.selection.a.air}), B ${JSON.stringify(data.selection.b.at_sq)} (cell ${data.selection.b.cell}, air ${data.selection.b.air}), axis east/south ${JSON.stringify(axis)}.`, '',
        `Sample heights A / ridge / B: ${fmt(data.selection.a.sample_elevation_m)} / ${fmt(data.selection.ridge.elevation_m)} / ${fmt(data.selection.b.sample_elevation_m)} m; side mismatch ${fmt(data.selection.side_elevation_difference_m)} m; selection quality ${data.selection.quality}.`, '',
        `Annual A / B: ${annual}.`, '',
        `Dry months A / B across the full record: ${years.reduce((n,y) => n+y.a_dry_months,0)} / ${years.reduce((n,y) => n+y.b_dry_months,0)}; longest observed dry runs ${Math.max(...years.map(y => y.a_max_dry_run_months))} / ${Math.max(...years.map(y => y.b_max_dry_run_months))} months (left-censored). Establishment A / B: ${fmt(years.reduce((n,y) => n+y.a_seedlings_established_kg,0))} / ${fmt(years.reduce((n,y) => n+y.b_seedlings_established_kg,0))} kg over the interval. These measure this early-world pair only.`, '',
        `Calendar-month mean rain A / B (mm, months 1–12): ${seasons.map(([a,b]) => `${fmt(a)}/${fmt(b)}`).join(', ')}.`, '',
        `Monthly direction counts ${JSON.stringify(orientation)}. Of ${directed.length} classified months, windward is wetter in ${direction.wetter}, drier in ${direction.drier}, and equal in ${direction.equal}; monthly co-occurrence is not proof that wind caused the rain difference.`, '',
        `Mean monthly end-of-month air water mole fraction A / B: ${humidity('a').toExponential(3)} / ${humidity('b').toExponential(3)}. Whole-node rain-source removal A / B: ${sourceRain('a').toExponential(3)} / ${sourceRain('b').toExponential(3)} mol; selected-cell deposited rain covers a different area and can include drift.`, '',
        `Whole-node net internal in / out and boundary in / out (mol over all months): A ${transport('a')}; B ${transport('b')}. These are not a closed budget.`, '',
        `Direct A→B signed monthly net: ${link.length ? `${fmt(link.reduce((a,b) => a+b,0))} mol over ${link.length} months` : 'no direct link or unavailable'}. Internal link nets include mixing; the two selected cells do not represent their full air nodes.`, '');
    }
  }
  lines.push('', 'Rain and evaporation are per selected cell; transport is per whole air node. Opposing, mixed and calm winds are not assigned a windward side. Signed net links include mixing and do not describe gross transport. No air, ground or boundary conservation closure is claimed from incomplete domains. Five-year wet/dry labels are relative to each side’s observed median and cannot establish climate frequency. Early-world observations do not establish mature ecosystem persistence.', ...details);
  writeFileSync(reportPath, lines.join('\n') + '\n');
}
