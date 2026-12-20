// Paired physical terrain inspection; no page or GPU rendering.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [beforeArg, afterArg, outArg, priorArg] = process.argv.slice(2);
if (!beforeArg || !afterArg || !outArg) throw new Error('usage: node web/look/survey/relief.mjs BEFORE_BINARY AFTER_BINARY NEW_OUTPUT_DIR [PRIOR_OUTPUT_DIR]');
const before = resolve(beforeArg), after = resolve(afterArg), out = resolve(outArg);
if (existsSync(out)) throw new Error(`output already exists: ${out}; choose a new directory`);
const hash = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const cases = [
  ...[1, 3, 13, 19, 21, 9, 24].map(seed => ({ seed, size: 32 })),
  ...[1, 3, 13, 19, 21].map(seed => ({ seed, size: 8 })),
];
const versions = [{ name: 'before', binary: before, sha256: hash(before) }, { name: 'after', binary: after, sha256: hash(after) }];
const prior = priorArg ? resolve(priorArg) : null;
const old = prior ? JSON.parse(readFileSync(join(prior, 'manifest.json'), 'utf8')) : null;
if (old && old.versions.find(v => v.name === 'before')?.sha256 !== versions[0].sha256) throw new Error('Prior before binary hash does not match');
mkdirSync(out, { recursive: true });
const renderer = fileURLToPath(new URL('./relief.py', import.meta.url));
const manifest = { versions, cases, shape: 'highlands', south: 20, north: 65, renderer_sha256: hash(renderer), captures: [] };
try {
  for (const c of cases) for (const v of versions) {
    const args = ['relief', String(c.seed), String(c.size), 'highlands', '20', '65'];
    const file = `${c.seed}-${c.size}-${v.name}.json`;
    let raw;
    if (old && v.name === 'before') {
      const capture = old.captures.find(x => x.seed === c.seed && x.size === c.size && x.version === 'before' && JSON.stringify(x.args) === JSON.stringify(args));
      if (!capture || hash(join(prior, capture.file)) !== capture.sha256) throw new Error(`No matching verified before capture: ${file}`);
      raw = readFileSync(join(prior, capture.file), 'utf8');
    } else raw = execFileSync(v.binary, args, { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, env: { ...process.env, RAYON_NUM_THREADS: '1' } });
    const data = JSON.parse(raw);
    writeFileSync(join(out, file), raw);
    manifest.captures.push({ ...c, version: v.name, args, file, reused: !!old && v.name === 'before', sha256: hash(join(out, file)), dimensions: data.relief ? [data.relief.across, data.relief.down] : null });
    writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    console.log(`${c.seed} size ${c.size} ${v.name}`);
  }
  execFileSync('python3', [renderer, out], { stdio: 'inherit' });
  Object.assign(manifest, JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8')));
} catch (error) {
  manifest.error = String(error);
  throw error;
} finally { writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n'); }
