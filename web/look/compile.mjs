// The compile bench on the phone (`node web/look/device.mjs --compile yes`, docs/workflow.md): how long the card takes to make each of the live programs, alone and all
// at once, and which part of the heavy ones makes it slow (compile-page.mjs holds what runs in the page). It pushes the programs' GLSL to a page of the site that holds
// nothing of ours, polls its lines, and writes `report.txt` (a line a measure) and `compile.json`.
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { writeShaders } from './bench-build.mjs';
import { compilePage } from './compile-page.mjs';

/** The programs the map draws, the order of its warm list (web/src/map.ts `LIVE_PROGRAMS`). */
const LIVE = ['plate_copy', 'touch_layers', 'backdrop', 'plates', 'plate_trees', 'land', 'marks', 'reach', 'cover', 'members', 'still', 'lines', 'signs'];
/** How often the page's lines are asked for, ms, and the most the run may take on the phone, s (it is paid for by the minute). */
const POLL_MS = 3000, RUN_MOST_S = 330;
/** The seconds of the run after which no more variants are made, the parts of the run (alone, together, variants), and the programs whose variants are made. */
export const BUDGET_S = 200, PARTS = 'alone,together,variants', HEAVY = 'cover,land,marks,members,reach';

/** Run the bench in the browser `be` (device.mjs): `push` hands bytes to the page, `bytes` is the page's reader of them. Returns the report's lines. */
export async function compileBench(be, { push, bytes, log, sleep, out, budgetS = BUDGET_S, parts = PARTS, heavy = HEAVY, page }) {
  mkdirSync(out, { recursive: true });
  const file = join(tmpdir(), `ew-shaders-${process.pid}.json`);
  writeShaders(file);
  const all = JSON.parse(readFileSync(file, 'utf8')), programs = Object.fromEntries(LIVE.map(n => [n, { vertex: all[n].vertex, fragment: all[n].fragment, targets: all[n].targets }]));
  await be.navigate(page);
  log(`the bench: ${LIVE.length} programs, ${(JSON.stringify(programs).length / 1e6).toFixed(2)} MB of GLSL, variants by ${budgetS} s`);
  await push(be, 'glsl', Buffer.from(JSON.stringify(programs)));
  await be.exec(`${bytes} window.__glsl = null; new Blob(bytes('glsl')).text().then(t => { window.__glsl = JSON.parse(t); window.__push.glsl = null; }); return 1;`);
  for (let i = 0; i < 60 && !(await be.exec('return window.__glsl !== null')); i++) await sleep(500);
  await be.exec(`window.__bench = (${compilePage})(window.__glsl, arguments[0], arguments[1], arguments[2]); window.__bench.start(); return 1;`, [budgetS, parts, heavy]);
  log('the bench is running in the page');
  const lines = [];
  for (let t0 = Date.now(); ; await sleep(POLL_MS)) {
    const r = await be.exec('return { lines: window.__bench.lines, done: window.__bench.done, error: window.__bench.error, json: window.__bench.done ? window.__bench.json : null }');
    for (const l of r.lines.slice(lines.length)) log(l);
    lines.splice(0, lines.length, ...r.lines);
    if (r.done) {
      if (r.error) lines.push(`the bench stopped: ${r.error}`);
      writeFileSync(join(out, 'compile.json'), JSON.stringify(r.json ?? []));
      break;
    }
    if (Date.now() - t0 > RUN_MOST_S * 1000) { lines.push(`the bench did not end within ${RUN_MOST_S} s`); break; }
  }
  writeFileSync(join(out, 'report.txt'), lines.join('\n') + '\n');
  return lines;
}
