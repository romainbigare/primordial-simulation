// What a slow batch held (web/src/batch-log.ts). Run after `npx tsc -p .`: `node --test test/batch-log.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { traceTo, spend, batchNote, slowBatch, TOOL_QUESTIONS } = new Function(`${['trace', 'cost', 'batch-log'].map(plain).join('\n')}\nreturn { traceTo, spend, batchNote, slowBatch, TOOL_QUESTIONS };`)();
const st = { live: { drawn: new Set(['animals']) }, versions: { pending: { of: 'hand', boxes: [[1.04, 2, 3, 4.96]] } } };
const told = [];
traceTo((kind, data) => told.push({ kind, data }));
const batchOf = note => ({ drawn: 1000, begun: 2, copied: 1, cells: 5, tiles: 2, groundBytes: 2048, screen: true, note });

test('a note holds the tools\' questions since the batch before, and the live layers only with a screen', () => {
  spend(TOOL_QUESTIONS, 1);
  const first = batchNote(st, 3, true), second = batchNote(st, 3, false);
  assert.deepEqual([first.questions, first.live], [1, ['animals']]);
  assert.deepEqual([second.questions, second.live], [0, []]);
  assert.deepEqual(first.pending, { of: 'hand', boxes: [[1, 2, 3, 5]] });
});

test('only a batch slow to land is told, with what it held', () => {
  const note = batchNote(st, 7, true);
  slowBatch(batchOf(note), 40);
  assert.equal(told.length, 0);
  slowBatch(batchOf(note), 274);
  assert.equal(told[0].kind, 'slow-batch');
  assert.deepEqual([told[0].data.ms, told[0].data.submitted_ms, told[0].data.plate_px, told[0].data.ground_kb, told[0].data.tool_question], [274, 7, 1000, 2, false]);
});
