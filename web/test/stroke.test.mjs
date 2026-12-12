// The life of a stroke (web/src/stroke.ts) and the undo book (web/src/undo-book.ts). Run after `npx tsc -p .`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { strokeStep, strokeStart, strokeTool, strokeForget, phaseOf, strokeBusy, undoBook } = new Function(`${['stroke', 'undo-book'].map(plain).join('\n')}\nreturn { strokeStep, strokeStart, strokeTool, strokeForget, phaseOf, strokeBusy, undoBook };`)();

/** The state after the events `es` from `s`, and every todo asked, in order. */
const play = (s, ...es) => { const todo = []; for (const e of es) { const r = strokeStep(s, e); s = r.next; todo.push(...r.todo); } return { s, todo: todo.map(t => `${t.do}${t.id ?? ''}`) }; };
const down = (x = 0) => ({ kind: 'down', at: [x, 0], ms: 0 }), up = { kind: 'up', at: [0, 0], ms: 9 }, move = { kind: 'move', at: [1, 1], ms: 5 };

test('a press begins stroke 1, a drag follows, a release finishes it: it waits, then settles and can be undone', () => {
  const r = play(strokeStart(), down(), move, up);
  assert.deepEqual(r.todo, ['begin1', 'follow1', 'finish1']);
  assert.equal(phaseOf(r.s), 'inAir');
  const settled = play(r.s, { kind: 'landed', id: 1 }, { kind: 'courseLaid', id: 1 });
  assert.deepEqual(settled.todo, ['settle1']);
  assert.equal(phaseOf(settled.s), 'settling');
  const done = play(settled.s, { kind: 'settledBy', id: 1, undo: true });
  assert.equal(phaseOf(done.s), 'settled');
  assert.equal(strokeBusy(done.s), false);
});

test('a stroke waits for each thing its tool waits for, and settles when the last is over', () => {
  const s = strokeTool(strokeStart(), false, ['landed', 'course']);
  const r = play(s, down(), up, { kind: 'landed', id: 1 });
  assert.deepEqual(r.todo, ['begin1', 'finish1']);
  assert.equal(phaseOf(r.s), 'inAir');
  assert.deepEqual(play(r.s, { kind: 'courseLaid', id: 1 }).todo, ['settle1']);
});

test('a second press while the brush is down is ignored; another stroke begins after a release', () => {
  const r = play(strokeStart(), down(), down());
  assert.deepEqual(r.todo, ['begin1']);
  assert.deepEqual(play(r.s, up, { kind: 'landed', id: 1 }, { kind: 'courseLaid', id: 1 }, down()).todo, ['finish1', 'settle1', 'begin2']);
});

test('a second press while a stroke is in the air settles it and begins a new one', () => {
  const s = strokeTool(strokeStart(), false, ['landed']);
  const r = play(s, down(), up, down());
  assert.deepEqual(r.todo, ['begin1', 'finish1', 'settle1', 'begin2']);
  assert.deepEqual(r.s.asked, [1]);
  assert.equal(r.s.held, 2);
});

test('a second press while a stroke of a tool that rests waits goes on with the same stroke', () => {
  const s = strokeTool(strokeStart(), true, ['landed']);
  const r = play(s, down(), up, down(3));
  assert.deepEqual(r.todo, ['begin1', 'finish1', 'begin1']);
  assert.equal(r.s.strokes, 1);
  assert.equal(r.s.asked.length, 0);
});

test('an undo while a stroke is settling waits for the core, then takes the stroke back', () => {
  const s = strokeTool(strokeStart(), false, []);
  const r = play(s, down(), up, { kind: 'landed', id: 1 }, { kind: 'undo' });
  assert.deepEqual(r.todo, ['begin1', 'finish1', 'settle1']);
  assert.equal(r.s.undoing, true);
  const done = play(r.s, { kind: 'settledBy', id: 1, undo: true });
  assert.deepEqual(done.todo, ['revert1']);
  assert.equal(phaseOf(done.s), 'idle');
});

test('an undo while a stroke waits settles it first; one that changed nothing takes back the one before', () => {
  const s = strokeTool(strokeStart(), false, ['landed']);
  let r = play(s, down(), up, { kind: 'landed', id: 1 }, { kind: 'settledBy', id: 1, undo: true });
  assert.equal(r.s.undoable, 1);
  r = play(r.s, down(), up, { kind: 'undo' });
  assert.deepEqual(r.todo, ['begin2', 'finish2', 'settle2']);
  r = play(r.s, { kind: 'settledBy', id: 2, undo: false });
  assert.deepEqual(r.todo, ['revert1']);
});

test('an undo with nothing to undo does nothing; one while the brush is down is ignored', () => {
  assert.deepEqual(play(strokeStart(), { kind: 'undo' }).todo, []);
  const r = play(strokeStart(), down(), { kind: 'undo' });
  assert.deepEqual(r.todo, ['begin1']);
  assert.equal(r.s.undoing, false);
});

test('a stroke that did nothing is cancelled: no settling, nothing to undo', () => {
  const r = play(strokeStart(), down(), up, { kind: 'cancel' });
  assert.deepEqual(r.todo, ['begin1', 'finish1', 'drop1']);
  assert.equal(phaseOf(r.s), 'idle');
  assert.equal(strokeBusy(r.s), false);
});

test('the core answers settlings in the order asked; an answer out of order is ignored', () => {
  const s = strokeTool(strokeStart(), false, ['landed']);
  let r = play(s, down(), up, down(), up, { kind: 'landed', id: 2 });
  r = play(r.s, { kind: 'settledBy', id: 2, undo: true });
  assert.deepEqual(r.s.asked, [1, 2]);
  assert.equal(r.s.undoable, -1);
});

test('the world played on: what could be undone cannot', () => {
  const s = strokeTool(strokeStart(), false, []);
  const r = play(s, down(), up, { kind: 'landed', id: 1 }, { kind: 'settledBy', id: 1, undo: true });
  assert.equal(strokeForget(r.s).undoable, -1);
});

test('the undo book takes back the last kept first, once, and forgets what is dropped', () => {
  const book = undoBook(), log = [];
  book.keep(1, () => log.push('a')); book.keep(1, () => log.push('b')); book.keep(2, () => log.push('c'));
  book.undo(1); book.undo(1);
  assert.deepEqual(log, ['b', 'a']);
  book.drop(2); book.undo(2);
  assert.deepEqual(log, ['b', 'a']);
});
