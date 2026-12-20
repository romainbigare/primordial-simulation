import { readFileSync } from 'node:fs';
const [before, after] = process.argv.slice(2);
if (!before || !after) throw new Error('usage: node compare.mjs BASELINE.json CANDIDATE.json');
const a = JSON.parse(readFileSync(before)), b = JSON.parse(readFileSync(after));
if (a.schema !== b.schema) throw new Error('measurement schemas differ');
if (a.errors?.length || b.errors?.length) throw new Error('a measurement contains page errors');
for (const [label, record] of [['baseline', a], ['candidate', b]]) for (const note of record.notes ?? []) console.log(`${label} note: ${note}`);
if ((a.stepMonths ?? 1) !== (b.stepMonths ?? 1)) console.log('WARNING: month step lengths differ.');
const mismatch = [];
for (const key of ['hostname', 'platform', 'release', 'arch', 'cpu', 'cores', 'renderer', 'gallivmPerf', 'browser', 'viewport', 'scale']) if ((key !== 'gallivmPerf' && (a.environment[key] == null || b.environment[key] == null)) || JSON.stringify(a.environment[key]) !== JSON.stringify(b.environment[key])) mismatch.push(key);
if (!a.world.sha256 || !b.world.sha256 || a.world.sha256 !== b.world.sha256) mismatch.push('world hash');
console.log(mismatch.length ? `WARNING: inputs differ (${mismatch.join(', ')}); results are exploratory, not an identical-input comparison.` : 'Environment and world match.');
const rows = [];
function visit(x, y, path) {
  for (const k of new Set([...Object.keys(x ?? {}), ...Object.keys(y ?? {})])) {
    const av = x?.[k], bv = y?.[k], name = [...path, k];
    if (typeof av === 'number' && typeof bv === 'number') {
      const percent = av ? (bv / av - 1) * 100 : null;
      rows.push({ metric: name.join('.'), baseline: av, candidate: bv, change: percent === null ? 'n/a' : `${percent >= 0 ? '+' : ''}${percent.toFixed(1)}%`, investigate: k !== 'count' && percent !== null && Math.abs(percent) > 5 ? 'YES' : '' });
    } else if (av && bv && typeof av === 'object' && typeof bv === 'object') visit(av, bv, name);
    else if (av !== undefined || bv !== undefined) console.log(`unavailable: ${name.join('.')} baseline=${av ?? 'n/a'} candidate=${bv ?? 'n/a'}`);
  }
}
for (const section of ['timingsMs', 'frameGapMs', 'presentationGapMs', 'tileWorkerMs', 'memory']) visit(a[section], b[section], [section]);
console.table(rows);
