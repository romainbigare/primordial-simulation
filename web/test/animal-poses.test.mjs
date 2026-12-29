// The poses of the baked animals (web/textures/animals.json, written by web/textures/bake/animals.cjs) and the table the shaders read them
// by (web/shaders/lib/animals.wgsl): both say the same, in the order of `Pose` (web/src/walk/walk-types.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ANIMALS } from './kit.mjs';

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8');
const wgsl = read('../shaders/lib/animals.wgsl');
const table = name => wgsl.match(new RegExp(`const ${name}_TABLE: array<i32, \\d+> = array<i32, \\d+>\\(([^)]*)\\);`))[1].split(',').map(Number);
const POSES = read('../src/walk/walk-types.ts').match(/enum Pose \{([^}]*)\}/)[1].split(',').map(s => s.trim()).filter(Boolean);
const snake = s => s.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();

test('the shaders name the poses as walk-types.ts does, in its order', () => {
  POSES.forEach((p, k) => assert.ok(wgsl.includes(`const POSE_${snake(p).toUpperCase()} = ${k};`), `POSE_${snake(p).toUpperCase()} = ${k}`));
  assert.ok(wgsl.includes(`const POSES_N = ${POSES.length};`));
});

test('every animal stands and lies dead, its poses follow one another cell by cell, and the shader table says what animals.json says', () => {
  const first = table('ANIMAL_POSE_FIRST'), frames = table('ANIMAL_POSE_FRAMES');
  assert.equal(frames.length, ANIMALS.entries.length * POSES.length);
  ANIMALS.entries.forEach((e, k) => {
    let next = 0;
    POSES.forEach((p, q) => {
      const pose = e.poses[snake(p)];
      assert.equal(first[k * POSES.length + q], pose.first, `${e.name} ${p}: first`);
      assert.equal(frames[k * POSES.length + q], pose.frames, `${e.name} ${p}: frames`);
      if (pose.frames) { assert.equal(pose.first, next, `${e.name} ${p} begins where the one before ends`); next += pose.frames; }
    });
    // (An animal with no sprites, an icon alone, has no pose.)
    assert.equal(e.poses.stand.frames, e.cells ? 1 : 0, `${e.name} stands`);
    if (k < ANIMALS.animal_count) assert.equal(e.poses.dead.frames, e.cells ? 1 : 0, `${e.name} lies dead`);
  });
});

test('a pose with a cycle has at least four frames, a grazing round three; a pose that is one picture has one', () => {
  for (const e of ANIMALS.entries) {
    for (const p of ['walk', 'run']) assert.ok(e.poses[p].frames === 0 || e.poses[p].frames >= 4, `${e.name} ${p}`);
    for (const p of ['stand', 'lie', 'dead']) assert.ok(e.poses[p].frames <= 1, `${e.name} ${p}`);
    assert.ok([0, 1, 3].includes(e.poses.head_down.frames), `${e.name} head_down`);
  }
});

test('the animals are in one order: the cells of animals.json, the tables and the bake list', () => {
  const list = JSON.parse(read('../textures/bake/animals.json')).entries.map(e => e.name);
  assert.deepEqual(ANIMALS.entries.slice(0, ANIMALS.animal_count).map(e => e.name), list);
});
