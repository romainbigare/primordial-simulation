// The bench's build (bench.mjs): the page of web/look/bench/ bundled from the page's own sources (esbuild reads the TypeScript), with the
// page's programs (web/shade writes them from web/shaders), its strips' and animals' tables and the detail's worker, into `out/bench/`.
// It reads no `dist/`: the page's build and the bench's are apart, and `dist/index.html` is never touched.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const ROOT = resolve(WEB, '..');
/** The folder the bench builds into, and the folder its textures are served from (`web/textures`: the files `npm run build` copies to `dist/`). */
export const OUT = join(ROOT, 'out/bench');
export const TEXTURES = join(WEB, 'textures');
/** What the page is built from: a change in any of these builds it again (the programs: `SHADER_INPUTS`). */
export const PAGE_INPUTS = [join(WEB, 'src'), join(WEB, 'look/bench'), join(WEB, 'textures/animals.json'), join(WEB, 'textures/strips.json')];
const SHADER_INPUTS = [join(WEB, 'shaders'), join(WEB, 'shade/src'), join(WEB, 'src/layout.ts')];

/** The time of the newest file under `paths` (files or folders), ms. */
export function newest(paths) {
  let t = 0;
  const walk = p => {
    const s = statSync(p);
    if (!s.isDirectory()) { t = Math.max(t, s.mtimeMs); return; }
    for (const f of readdirSync(p)) if (f !== 'node_modules') walk(join(p, f));
  };
  for (const p of paths) if (existsSync(p)) walk(p);
  return t;
}

/** The page's programs (web/shade writes them from web/shaders) as JSON in `file`: each program's vertex and fragment GLSL, its bindings and its targets. */
export function writeShaders(file) {
  execFileSync('cargo', ['run', '-q', '--profile', 'fast', '-p', 'ew-shade', '--', 'shaders', file], { cwd: WEB, stdio: 'inherit' });
}

/** `--` text inside a script of the page that would end it. */
const safe = text => text.replace(/<\/script/gi, '<\\/script');

/** Build the bench's page into `OUT` where it is older than its inputs (`force`: always): the programs' JSON by web/shade, the page's script by
 * esbuild, the detail's worker, and `index.html` that holds them. Returns what it made, in ms. */
export async function build({ force = false } = {}) {
  mkdirSync(OUT, { recursive: true });
  const t0 = Date.now(), shaders = join(OUT, 'shaders.json'), html = join(OUT, 'index.html'), made = {};
  const stale = (file, inputs) => force || !existsSync(file) || newest(inputs) > statSync(file).mtimeMs;
  if (stale(shaders, SHADER_INPUTS)) {
    writeShaders(shaders);
    made.shaders = true;
  }
  if (made.shaders || stale(html, PAGE_INPUTS)) {
    const { build: bundle } = createRequire(join(WEB, 'package.json'))('esbuild');
    const options = { bundle: true, write: false, format: 'iife', target: 'es2022', logLevel: 'error' };
    const [page, worker] = await Promise.all([bundle({ ...options, entryPoints: [join(WEB, 'look/bench/main.ts')] }), bundle({ ...options, entryPoints: [join(WEB, 'src/detail-worker.ts')] })]);
    writeFileSync(join(OUT, 'bench.js'), page.outputFiles[0].text);
    const json = f => readFileSync(join(TEXTURES, f), 'utf8');
    writeFileSync(html, `<!doctype html>\n<meta charset="utf-8">\n<body style="margin:0;background:#222">\n<script>window.SHADERS=${safe(readFileSync(shaders, 'utf8'))};window.STRIPS=${json('strips.json')};window.ANIMALS=${json('animals.json')};</script>\n`
      + `<script type="text/plain" id="detail-src">\n${safe(worker.outputFiles[0].text)}</script>\n<script src="bench.js"></script>\n`);
    made.page = true;
  }
  return { ...made, ms: Date.now() - t0 };
}
