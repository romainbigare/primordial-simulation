import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { build } from 'esbuild';
const built = await build({ entryPoints: ['src/source-people.ts'], bundle: true, platform: 'node', format: 'esm', write: false });
const { PeopleSource } = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`);
const person = { id: 1, lengthM: 1, acts: [{ name: 'walk', animal: 0, startS: 0, at: [0, 0], velocity: [1, 0], heading: 0, stride: 1, phase: 0 }] };
const part = { id: 2, animal: 1, lengthM: 2, at: [0, 2], heading: 0, month: 1 };
const make = (p = [person], parts = [part]) => new PeopleSource({ people: p, parts }, [100, 100], 1000, 0);
const lod = { mpp: 1, bodies: true, bodyLeastM: 0, gaitLeastM: 0, swayLeastM: 0, bodiesMost: 100 };
test('people continue over three months and only new parts fade', () => {
  const s = make(), row = new Float32Array(20), items = [];
  for (const t of [19.99, 20, 20.01, 39.99, 40, 40.01, 59]) {
    s.list([0, 0, 1000, 1000], lod, t, items); assert.equal(items.length, 2); items.length = 0;
    s.keyOf(1, t, row); assert.equal(row[4], 1); assert.equal(row[6], 0); assert.equal(row[2], 100);
  }
  s.keyOf(2, 20, row); assert.equal(row[12], 0);
  s.keyOf(2, 21, row); assert.equal(row[12], 1);
  s.keyOf(2, 40, row); assert.equal(row[12], 1);
});
test('duplicate ids are refused and small bodies are omitted', () => {
  assert.throws(() => make([person, person]), /id/);
  const items = []; make().list([0, 0, 10, 10], { ...lod, bodyLeastM: 3 }, 0, items); assert.equal(items.length, 0);
});

test('successive acts meet at the same place', () => {
  const next = { ...person.acts[0], name: 'stand', startS: 30, at: [30, 0], velocity: [0, 0] };
  const source = make([{ ...person, acts: [person.acts[0], next] }]);
  const row = new Float32Array(20);
  source.keyOf(1, 29.99, row); assert.ok(Math.abs(row[2] + row[4] * 29.99 - 129.99) < 0.001);
  source.keyOf(1, 30, row); assert.equal(row[2], 130); assert.equal(row[4], 0);
  assert.throws(() => make([{ ...person, acts: [person.acts[0], { ...next, at: [31, 0] }] }]), /discontinuous/);
});
test('fast view fades people but keeps parts', () => {
  const view = { at: t => ({ bodies: Math.max(0, 1 - t) }), moving: t => t < 1 };
  const s = new PeopleSource({ people: [person], parts: [part] }, [100, 100], 1000, 0, view), row = new Float32Array(20);
  s.keyOf(1, 2, row); assert.equal(row[12], 0);
  s.keyOf(2, 21, row); assert.equal(row[12], 1);
});

test('an arrival starts its own walk at its first month and leaves at its last', () => {
  const s = make([{ ...person, startMonth: 1, endMonth: 2 }]);
  const row = new Float32Array(20);
  for (const [t, alpha] of [[19.99, 0], [20, 0], [20.5, 0.5], [21, 1], [40, 1], [40.5, 0.5], [41, 0]]) {
    s.keyOf(1, t, row);
    assert.equal(row[6], 20);
    assert.equal(row[12], alpha);
  }
});
