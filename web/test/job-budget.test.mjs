// How much a batch holds (web/src/job-budget.ts): the card says it by when batches land. Run after `npx tsc -p .`:
// `node --test test/job-budget.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P } from './plate-kit.mjs';

const F = 1000 / 60, PLATE = P.PLATE_SIDE ** 2, LEAST = 2 * PLATE, MOST = 8 * PLATE;
/** A card that takes `fixed` ms a batch and `perMp` ms a megapixel, looked at once a frame: `n` batches, each as full as the room, sent at `pace`. The room after each, and whether each was late. */
function play(b, { fixed, perMp }, pace, n = 80) {
  const rooms = [], lates = [];
  for (let i = 0; i < n; i++) {
    const px = b.room, ms = Math.ceil((fixed + px * perMp / 1e6) / F) * F;
    lates.push(b.landed(px, ms, b.landingMs(pace), 1));
    rooms.push(b.room);
  }
  return { rooms, lates };
}

test('a batch may land in one frame while the view moves fast and in two at rest, between them by the pace', () => {
  const b = new P.JobBudget();
  assert.ok(b.landingMs(1) > F && b.landingMs(1) < 2 * F);
  assert.ok(b.landingMs(0) > 2 * F && b.landingMs(0) < 3 * F);
  assert.equal(b.landingMs(0.5), (b.landingMs(0) + b.landingMs(1)) / 2);
});

test('the room starts at two plates, grows for a batch half full in time, shrinks for a late one and never under two plates', () => {
  const b = new P.JobBudget();
  assert.equal(b.room, LEAST);
  assert.equal(b.landed(LEAST, F, b.landingMs(1), 1), false);
  assert.equal(b.room, LEAST * 1.25);
  b.landed(b.room / 4, F, b.landingMs(1), 1);
  assert.equal(b.room, LEAST * 1.25, 'a batch under half full says nothing of a larger one');
  b.landed(b.room, F, b.landingMs(1), 1);
  assert.equal(b.landed(b.room, 2 * F, b.landingMs(1), 1), true);
  assert.equal(b.room, LEAST * 1.25 * 1.25 * 0.7);
  b.landed(b.room, 2 * F, b.landingMs(1), 1);
  assert.equal(b.room, LEAST);
});

test('a batch with no plates, and a late one the page\'s thread took most of, leave the room and the rate alone', () => {
  const b = new P.JobBudget(), rate = b.msPerMp();
  b.landed(0, 10 * F, b.landingMs(0), 1);
  b.landed(PLATE, 3 * F, b.landingMs(0), 2 * F);
  assert.equal(b.room, LEAST);
  assert.equal(b.msPerMp(), rate);
  b.landed(PLATE, F, b.landingMs(0), 0.9 * F);
  assert.equal(b.room, LEAST * 1.25, 'in time is in time, whoever took it');
});

test('a card whose cost is all fixed, 26 ms whatever the size, grows to the most at rest', () => {
  const b = new P.JobBudget();
  play(b, { fixed: 26, perMp: 0 }, 0);
  assert.equal(b.room, MOST);
});

test('a card too slow for the view in motion keeps two plates, and grows again at rest', () => {
  const b = new P.JobBudget();
  const moving = play(b, { fixed: 26, perMp: 0 }, 1);
  assert.equal(b.room, LEAST);
  assert.ok(moving.lates.every(Boolean), 'late, and still two plates a batch');
  const { rooms } = play(b, { fixed: 26, perMp: 0 }, 0);
  assert.equal(rooms.findIndex(r => r === MOST), 6, '7 batches from two plates to the most');
});

test('a steady card settles where batches land in the time allowed: the room stays within a step either side, or at two plates', () => {
  // 12 ms a batch and 100 ms a megapixel: in one frame 130 000 px, under two plates; in two 213 333.
  const moving = play(new P.JobBudget(), { fixed: 12, perMp: 100 }, 1, 200);
  assert.ok(moving.rooms.every(r => r === LEAST), 'two plates at least, though it lands late');
  const b = new P.JobBudget(), most = (2 * F - 12) / 1e-4, { rooms, lates } = play(b, { fixed: 12, perMp: 100 }, 0, 200);
  const tail = rooms.slice(40), late = lates.slice(40).filter(Boolean).length / tail.length;
  assert.ok(Math.min(...tail) >= 0.7 * most, `${Math.min(...tail)}`);
  assert.ok(Math.max(...tail) <= 1.25 * most, `${Math.max(...tail)}`);
  assert.ok(late <= 0.4, `${late} late`);
});

test('the rate of a screenful is the measured one: the landed batches\' time over their pixels', () => {
  const b = new P.JobBudget();
  assert.ok(Math.abs(b.msPerMp() - 100) < 1e-9, 'before a batch landed, the start value');
  for (let i = 0; i < 200; i++) b.landed(2 * PLATE, 2 * F, b.landingMs(0), 1);
  assert.ok(Math.abs(b.screenMs(2 * PLATE) - 2 * F) < 1e-6);
  b.landed(PLATE, 60000, b.landingMs(0), 1);
  assert.ok(b.screenMs(2 * PLATE) < 60, 'a hidden page is not the card\'s rate');
});

test('the targets of the page\'s thread: ten ms at rest, four at full pace, between them by the pace', () => {
  const b = new P.JobBudget();
  assert.equal(b.targetMs(1), 4);
  assert.equal(b.targetMs(0), 10);
  assert.equal(b.targetMs(0.5), 7);
});
