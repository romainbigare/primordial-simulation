#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile, rename, chmod, readdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { cases } from './manifest.mjs';
import { report } from './report.mjs';

const root = resolve(import.meta.dirname, '../../..');
const reserved = process.argv.includes('--reserved');
const outArg = process.argv.slice(2).find(arg => !arg.startsWith('--'));
const out = resolve(root, outArg ?? (reserved ? 'out/look/survey-reserved' : 'out/look/survey'));
const selected = cases().filter(c => reserved ? c.set === 'reserved' : c.set !== 'reserved');
const landscape = resolve(root, 'target/fast/examples/landscape');
const sha = data => createHash('sha256').update(data).digest('hex');
const binaryBytes = await readFile(landscape);
const binaryHash = sha(binaryBytes);
await mkdir(out, { recursive: true });
const pinnedBinary = join(out, `landscape-${binaryHash}`);
await writeFile(pinnedBinary, binaryBytes, { mode: 0o755 });
await chmod(pinnedBinary, 0o755);
const revision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim();
const diff = spawnSync('git', ['diff', '--binary', 'HEAD'], { cwd: root, encoding: 'utf8', maxBuffer: 100_000_000 }).stdout;
const sourceHash = createHash('sha256');
for (const dir of ['cli/examples/landscape', 'web/look/survey']) {
  for (const name of (await readdir(join(root, dir))).sort()) {
    const path = join(dir, name);
    sourceHash.update(path).update('\0').update(await readFile(join(root, path)));
  }
}
const provenance = { revision, diffSha256: sha(diff), surveySourcesSha256: sourceHash.digest('hex'), landscapeSha256: binaryHash, node: process.version };
await mkdir(join(out, 'terrain'), { recursive: true });
await writeFile(join(out, 'manifest.json'), JSON.stringify({ provenance, cases: selected }, null, 2) + '\n');
const queue = [...selected];
const failures = [];
let completed = 0;
async function execute(c) {
  const path = join(out, 'terrain', `${c.id}.json`);
  try {
    const old = JSON.parse(await readFile(path, 'utf8'));
    if (old.binaryHash === binaryHash && JSON.stringify(old.case) === JSON.stringify(c) && old.data) return old;
  } catch { /* missing or incomplete result is recomputed */ }
  const args = ['terrain', String(c.seed), String(c.size), c.shape, String(c.south), String(c.north)];
  const result = await new Promise((done, reject) => {
    const child = spawn(pinnedBinary, args, { cwd: root, env: { ...process.env, RAYON_NUM_THREADS: '1' } });
    let stdout = '', stderr = '';
    child.stdout.on('data', x => stdout += x); child.stderr.on('data', x => stderr += x);
    child.on('error', reject); child.on('close', code => code === 0 ? done({ stdout, stderr }) : reject(new Error(`exit ${code}: ${stderr}`)));
  });
  const record = { case: c, binaryHash, command: [pinnedBinary, ...args], data: JSON.parse(result.stdout), stderr: result.stderr };
  await writeFile(`${path}.tmp`, JSON.stringify(record, null, 2) + '\n');
  await rename(`${path}.tmp`, path);
  return record;
}
const records = [];
async function worker() {
  while (queue.length) {
    const c = queue.shift();
    try { records.push(await execute(c)); }
    catch (e) { failures.push({ case: c, error: String(e) }); }
    completed++;
    if (completed % 25 === 0 || completed === selected.length) console.error(`${completed}/${selected.length}, ${failures.length} failed`);
  }
}
const workers = process.env.SURVEY_WORKERS === '1' ? 1 : 2;
await Promise.all(Array.from({ length: workers }, worker));
records.sort((a, b) => a.case.id.localeCompare(b.case.id));
await writeFile(join(out, 'failures.json'), JSON.stringify(failures, null, 2) + '\n');
await writeFile(join(out, 'report.md'), report(records, provenance, failures));
if (failures.length) process.exitCode = 1;
