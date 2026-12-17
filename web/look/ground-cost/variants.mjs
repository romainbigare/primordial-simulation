// Builds the ground program's variants of the ground-cost bench (parts.mjs): for the base and each part or stage, web/shaders is copied with the part's edits
// made to the text of `land` alone and translated by web/shade (`ew-shade DIR OUT.json`). Writes `OUT/variants.json` ({ name: program }) and `OUT/static.json`
// (the size of each variant's GLSL: lines, texture reads, loops; and the WGSL of the part's own files).
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PARTS, STAGES, apply } from './parts.mjs';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '../..');
const SHADERS = join(WEB, 'shaders');

/** Counts of a GLSL fragment shader: lines, texture reads, loops. */
export const sizeOf = glsl => ({ lines: glsl.split('\n').length, reads: (glsl.match(/\b(texelFetch|texture|textureGrad|textureLod|textureOffset)\s*\(/g) ?? []).length, loops: (glsl.match(/\b(for|while)\s*\(/g) ?? []).length });

/** The program `land` with `edits` made, translated; `tmp` is a folder to work in. */
function program(tmp, edits) {
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  cpSync(join(SHADERS, 'lib'), join(tmp, 'lib'), { recursive: true });
  cpSync(join(SHADERS, 'land.wgsl'), join(tmp, 'land.wgsl'));
  const files = new Map();
  for (const edit of edits) {
    const file = join(tmp, 'lib', edit[1]);
    const text = apply(files.get(file) ?? readFileSync(file, 'utf8'), edit, edit[1]);
    files.set(file, text);
  }
  for (const [file, text] of files) writeFileSync(file, text);
  const out = join(tmp, 'out.json'), bin = join(process.env.CARGO_TARGET_DIR ?? join(WEB, '../target'), 'fast/ew-shade');
  execFileSync(bin, [tmp, out], { stdio: ['ignore', 'inherit', 'inherit'] });
  return JSON.parse(readFileSync(out, 'utf8')).land;
}

/** Build every variant into `out` (folder). Returns { variants, sizes }. */
export function build(out, only = null) {
  mkdirSync(out, { recursive: true });
  const variants = {}, sizes = {}, all = { base: { edits: [] }, ...Object.fromEntries(Object.entries(STAGES).map(([k, v]) => [k === 'probe' ? k : `stage_${k}`, v])), ...PARTS };
  for (const [name, v] of Object.entries(all)) {
    if (only && !only.includes(name)) continue;
    const p = program(join(out, 'tmp'), v.edits);
    variants[name] = p;
    sizes[name] = { ...sizeOf(p.fragment), about: v.about ?? 'the program as the page has it' };
    if (v.files) sizes[name].wgsl = v.files.map(f => readFileSync(join(SHADERS, 'lib', f), 'utf8').split('\n').length).reduce((a, b) => a + b, 0);
    console.log(name.padEnd(14), JSON.stringify(sizes[name]));
  }
  rmSync(join(out, 'tmp'), { recursive: true, force: true });
  writeFileSync(join(out, 'variants.json'), JSON.stringify(variants));
  writeFileSync(join(out, 'static.json'), JSON.stringify(sizes, null, 1));
  return { variants, sizes };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) build(process.argv[2], process.argv[3]?.split(','));
