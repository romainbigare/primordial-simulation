// Check that every natural model and carpet input has a source, rights and change record.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const read = name => JSON.parse(readFileSync(join(here, name), 'utf8'));
const manifest = read('credits.json');
const sources = manifest.sources;
const errors = [];
const missing = message => errors.push(message);
const hasUse = (id, kind, item) => sources[id]?.uses?.some(use => use.kind === kind && use.item === item);
const requireUse = (id, kind, item) => { if (!hasUse(id, kind, item)) missing(`${kind} ${item}: missing ${id}`); };

if (manifest.schema !== 1 || !sources || typeof sources !== 'object') throw new Error('credits.json: invalid schema');
for (const [id, source] of Object.entries(sources)) {
  if (!source.title || !source.source || !source.creator_evidence || !source.credit || !Array.isArray(source.uses) || !source.uses.length) missing(`${id}: incomplete source record`);
  if ((!Array.isArray(source.creators) || source.creators.length === 0) && !source.creator_note) missing(`${id}: creator is neither named nor explained`);
  if (!source.uses?.every(use => use.kind && typeof use.item === 'string' && use.modifications)) missing(`${id}: each use must say what changed`);
  if (id.startsWith('project:')) {
    if (!existsSync(join(root, source.source))) missing(`${id}: source file not found`);
    if (source.license === null && (source.license_url !== null || source.license_evidence !== null)) missing(`${id}: unspecified license must not have a license URL or evidence`);
  } else {
    if (!['CC0-1.0', 'CC-BY-4.0'].includes(source.license) || !source.license_url || !source.license_evidence) missing(`${id}: missing or unsupported license evidence`);
    if (!source.source?.startsWith('https://')) missing(`${id}: invalid source URL`);
  }
}

const active = new Map();
for (const [file, kind] of [['sprites.json', 'sprite'], ['snags.json', 'snag']]) {
  for (const group of Object.values(read(file))) for (const spec of group.sprites) {
    let id;
    if (spec.grown) id = `project:${spec.grown}.mjs`;
    else if ('coconut' in spec) id = 'project:coconut.mjs';
    else if (spec.file) {
      const match = /^sketchfab\/([0-9a-f]{32})\//.exec(spec.file);
      if (!match) { missing(`${file}: unknown source path for ${spec.model}`); continue; }
      id = `sketchfab:${match[1]}`;
    } else id = `polyhaven:${spec.model}`;
    requireUse(id, kind, spec.model);
    const key = `${kind}:${spec.model}`;
    if (active.has(key) && active.get(key) !== id) missing(`${key}: more than one source`);
    active.set(key, id);
  }
}
for (const [id, source] of Object.entries(sources)) {
  if (!id.startsWith('project:') || !source.source.endsWith('.mjs')) continue;
  const file = join(root, source.source);
  if (!existsSync(file)) continue;
  const module = id.slice('project:'.length);
  for (const match of readFileSync(file, 'utf8').matchAll(/from ['"]\.\/([^'"]+\.mjs)['"]/g)) {
    requireUse(`project:${match[1]}`, 'procedural-input', module);
  }
}
for (const [tile, spec] of Object.entries(read('carpets.json'))) {
  for (const item of spec.items) requireUse(`polyhaven:${item.model}`, 'carpet-model', tile);
  if (spec.ground.tex) requireUse(`polyhaven:${spec.ground.tex.replace(/\.jpg$/, '')}`, 'carpet-ground', tile);
  else if (!spec.ground.none && !spec.items.length) {
    if (!Object.values(sources).some(s => s.uses.some(use => use.kind === 'carpet-procedural' && use.item === tile))) missing(`carpet ${tile}: missing procedural source`);
  }
}
for (const [id, source] of Object.entries(sources)) for (const use of source.uses) {
  if ((use.kind === 'sprite' || use.kind === 'snag') && active.get(`${use.kind}:${use.item}`) !== id) missing(`${id}: stale ${use.kind} ${use.item}`);
}
const ground = Object.values(sources).flatMap(s => s.uses.filter(use => use.kind === 'ground').map(use => Number(use.item))).sort((a, b) => a - b);
if (ground.length !== 19 || ground.some((slot, i) => slot !== i)) missing('ground: expected one credited source for each layer 0–18');
if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
else console.log(`${Object.keys(sources).length} sources cover ${active.size} natural models, ${Object.keys(read('carpets.json')).length} carpets and ${ground.length} ground layers.`);
