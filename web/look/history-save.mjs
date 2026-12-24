// Apply a real edit to a copy of a save with the built game worker and keep successive monthly snapshots.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const [dest, source, action, x, y, radius, dose, ...ages] = process.argv.slice(2);
import { BRUSH } from '../src/layout.ts';
import { startCore } from '../src/core-memory.ts';
const tool = { fire: BRUSH.burn, flood: BRUSH.rain, impact: BRUSH.impact, surge: BRUSH.surge };
const months = ages.map(Number);
if (!source || !Object.hasOwn(tool, action) || ![x,y,radius,dose].every(v => Number.isFinite(+v)) || +radius <= 0 || +dose <= 0 ||
    months.some((m,i) => !Number.isInteger(m) || m <= 0 || i && m <= months[i-1])) {
  throw new Error('usage: node look/history-save.mjs NEW_DIR SAVE fire|flood|impact|surge X_SQ Y_SQ RADIUS_M DOSE [MONTH ...]');
}
const bytes = readFileSync(source), hash = b => createHash('sha256').update(b).digest('hex');
const w = startCore(new WebAssembly.Module(readFileSync(new URL('../dist/ew.wasm', import.meta.url))), 2 ** 32);
function input(b) {
  const ptr = w.input(b.byteLength);
  new Uint8Array(w.memory.buffer, ptr, b.byteLength).set(b);
}
const result = ptr => Buffer.from(new Uint8Array(w.memory.buffer, ptr, w.out_len()));
function done() { while (w.work_step() !== 1) {} }
function answer(ptr) {
  const a = JSON.parse(result(ptr).toString());
  if (!a.work) return a;
  done();
  return JSON.parse(result(w.work_answer()).toString());
}
input(bytes);
const failure = result(w.open_world()).toString();
if (failure) throw new Error(failure);
mkdirSync(dest);
const run = { source, hash:hash(bytes), year:w.year(), action, at:[+x,+y], radiusM:+radius, dose:+dose, frames:[] };
function save(age) {
  const b = result(w.save_world()), name = 'month-' + age + '.bin.gz';
  if (b[0] !== 31 || b[1] !== 139) throw new Error('snapshot failed');
  writeFileSync(join(dest, name), b);
  run.frames.push({ name, age, year:w.year(), hash:hash(b) });
  writeFileSync(join(dest, 'edit.json'), JSON.stringify(run,null,2)+'\n');
  console.log(name, w.year());
}
if (action === 'surge') {
  run.course = answer(w.course_begin(+x, +y, +radius, +dose, tool[action]));
  run.stroke = answer(w.course_end());
} else {
  input(new Uint8Array(new Float64Array([+x,+y,+dose]).buffer));
  run.stroke = answer(w.brush(tool[action], +radius, -1));
}
run.settled = answer(w.settle());
if (!run.stroke.changed && !run.settled.undo) throw new Error('the edit changed nothing');
save(0);
let age = 0;
for (const m of months) {
  while (age < m) { w.month(); done(); age++; }
  save(age);
}
