// The life of the strokes (web/src/stroke.ts) and the undo book (web/src/undo-book.ts). Run after `npx tsc -p .`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { strokeStep, strokeStart, strokeForget, phaseOf, strokeBusy, undoBook } = new Function(`${['stroke', 'undo-book'].map(plain).join('\n')}\nreturn { strokeStep, strokeStart, strokeForget, phaseOf, strokeBusy, undoBook };`)();

/** The state after the inputs `es` from `s`, and every todo asked, in order (a stroke's by its number, an event's by its). */
const play = (s, ...es) => { const todo = []; for (const e of es) { const r = strokeStep(s, e); s = r.next; todo.push(...r.todo); } return { s, todo: todo.map(t => `${t.do}${t.id ?? t.event}`) }; };
const down = (x = 0) => ({ kind: 'down', at: [x, 0], ms: 0 }), up = { kind: 'up', at: [0, 0], ms: 9 }, move = { kind: 'move', at: [1, 1], ms: 5 };
const quiet = { kind: 'quiet' }, undo = { kind: 'undo' }, settled = (changed = true) => ({ kind: 'settledBy', undo: changed });

test('a press begins an event, a drag follows, a release lets go: quiet, it settles once and can be undone', () => {
  const r = play(strokeStart(), down(), move, up);
  assert.deepEqual(r.todo, ['begin1', 'follow1', 'finish1']);
  assert.equal(phaseOf(r.s), 'playing');
  const asked = play(r.s, quiet);
  assert.deepEqual(asked.todo, ['settle1']);
  assert.equal(phaseOf(asked.s), 'settling');
  const done = play(asked.s, settled());
  assert.equal(phaseOf(done.s), 'settled');
  assert.equal(strokeBusy(done.s), false);
});

test('a brush that is down never settles, and a second press while it is down is the same stroke', () => {
  assert.deepEqual(play(strokeStart(), down(), quiet, down()).todo, ['begin1']);
});

test('a press while an event goes on joins it: it settles once, and one undo takes all of it back', () => {
  const r = play(strokeStart(), down(), up, down(3), up, quiet, settled(), undo);
  assert.deepEqual(r.todo, ['begin1', 'finish1', 'begin2', 'finish2', 'settle1', 'revert1']);
  assert.equal(r.s.events, 1);
  assert.deepEqual(play(r.s, down(), up, quiet).todo, ['begin3', 'finish3', 'settle2'], 'once over, the next press is a new event');
});

test('an undo of an event that goes on cuts it short, and takes it back once the core settled it', () => {
  const r = play(strokeStart(), down(), up, undo);
  assert.deepEqual(r.todo, ['begin1', 'finish1', 'stop1', 'settle1']);
  assert.deepEqual(play(r.s, undo).todo, [], 'once asked, another undo waits');
  assert.deepEqual(play(r.s, settled()).todo, ['revert1']);
});

test('an undo while an event is settling waits for the core; an event that changed nothing leaves the one before it', () => {
  const first = play(strokeStart(), down(), up, quiet, settled()).s;
  const r = play(first, down(), up, quiet, undo);
  assert.deepEqual(play(r.s, settled()).todo, ['revert2']);
  const nothing = play(r.s, settled(false));
  assert.deepEqual(nothing.todo, []);
  assert.equal(nothing.s.undoable, 1);
});

test('a stroke that did nothing is dropped; alone, its event ends with it', () => {
  const alone = play(strokeStart(), down(), up, { kind: 'cancel', id: 1 });
  assert.deepEqual(alone.todo, ['begin1', 'finish1', 'drop1']);
  assert.equal(strokeBusy(alone.s), false);
  const joined = play(strokeStart(), down(), up, down(), up, { kind: 'cancel', id: 2 }, quiet);
  assert.deepEqual(joined.todo, ['begin1', 'finish1', 'begin2', 'finish2', 'drop2', 'settle1']);
});

test('the world playing on forgets the undo', () => {
  const s = strokeForget(play(strokeStart(), down(), up, quiet, settled()).s);
  assert.deepEqual(play(s, undo).todo, []);
});

test('the undo book takes back what was kept for a stroke, the last kept first', () => {
  const book = undoBook(), taken = [];
  book.keep(1, () => taken.push('a'));
  book.keep(1, () => taken.push('b'));
  book.keep(2, () => taken.push('c'));
  book.drop(2);
  book.undo(1);
  book.undo(2);
  assert.deepEqual(taken, ['b', 'a']);
});
