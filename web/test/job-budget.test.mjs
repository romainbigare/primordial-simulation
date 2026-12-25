// How much a batch holds (web/src/job-budget.ts): the card says it by when batches land. Run after `npx tsc -p .`:
// `node --test test/job-budget.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P } from './plate-kit.mjs';

const F = 1000 / 60, PLATE = P.PLATE_SIDE ** 2, LEAST = 64 * P.PLATE_SIDE, AWAITED = 2 * PLATE, MOST = 8 * PLATE;
/** A card that takes `fixed` ms a batch and `perMp` ms a megapixel, looked at once a frame: `n` batches, each as full as may be, sent at `pace`, their plates `awaited` or not. The pixels and the frames of each, and whether each was late. */
function play(b, { fixed, perMp }, pace, awaited = false, n = 80) {
  const held = [], frames = [], lates = [];
  for (let i = 0; i < n; i++) {
    const px = b.holds(b.least(awaited, P.framesFirst(pace, 0, false))), f = Math.ceil((fixed + px * perMp / 1e6) / F);
    lates.push(b.landed(px, f * F, b.landingMs(pace, awaited), 1, true));
    held.push(px); frames.push(f);
  }
  return { held, frames, lates };
}
const mean = list => list.reduce((a, b) => a + b, 0) / list.length;

test('a batch may land in one frame while the view moves fast and in two at rest, between them by the pace', () => {
  const b = new P.JobBudget();
  assert.ok(b.landingMs(1, false) > F && b.landingMs(1, false) < 2 * F);
  assert.ok(b.landingMs(0, false) > 2 * F && b.landingMs(0, false) < 3 * F);
  assert.ok(Math.abs(b.landingMs(0.5, false) - (b.landingMs(0, false) + b.landingMs(1, false)) / 2) < 1e-9);
});

test('awaited plates may take about 100 ms at rest, and no longer than others while the view moves fast', () => {
  const b = new P.JobBudget();
  assert.ok(b.landingMs(0, true) > 90 && b.landingMs(0, true) < 120);
  assert.ok(Math.abs(b.landingMs(1, true) - b.landingMs(1, false)) < 1e-9);
});

test('a frame is in time within 25 ms while the view moves fast and 41.7 ms at rest', () => {
  const b = new P.JobBudget();
  assert.ok(Math.abs(b.frameMs(1) - 25) < 1e-9);
  assert.ok(Math.abs(b.frameMs(0) - 2.5 * F) < 1e-9);
});

test('the room starts at two plates, grows for a batch half full in time, shrinks for a late one and never under its least', () => {
  const b = new P.JobBudget(), moving = b.landingMs(1, false);
  assert.equal(b.room, AWAITED);
  assert.equal(b.landed(AWAITED, F, moving, 1, true), false);
  assert.equal(b.room, AWAITED * 1.25);
  b.landed(b.room / 4, F, moving, 1, true);
  assert.equal(b.room, AWAITED * 1.25, 'a batch under half full says nothing of a larger one');
  b.landed(b.room, F, moving, 1, true);
  assert.equal(b.landed(b.room, 2 * F, moving, 1, true), true);
  assert.equal(b.room, AWAITED * 1.25 * 1.25 * 0.7);
  for (let i = 0; i < 20; i++) b.landed(b.room, 2 * F, moving, 1, true);
  assert.equal(b.room, LEAST);
});

/** A budget whose room fell to its least. */
function starved() {
  const b = new P.JobBudget();
  for (let i = 0; i < 20; i++) b.landed(b.room, 2 * F, b.landingMs(1, false), 1, true);
  return b;
}
/** What a batch of awaited plates holds at the camera's `pace`, the share `far` of the screen more than one level soft, the month `overdue` or not. */
const awaitedHolds = (b, pace, far, overdue = false) => b.holds(b.least(true, P.framesFirst(pace, far, overdue)));

test('a batch of awaited plates holds two plates at least at rest, however small the room', () => {
  const b = starved();
  assert.equal(b.holds(b.least(false, 0)), LEAST);
  assert.equal(awaitedHolds(b, 0, 0), AWAITED);
});

test('at full pace over a screen at most one level soft, awaited plates hold no more than others', () => {
  assert.equal(awaitedHolds(starved(), 1, 0), LEAST);
});

test('a screen half more than one level soft lies half way; a bare one is as at rest', () => {
  const b = starved();
  assert.equal(awaitedHolds(b, 1, 0.5), (LEAST + AWAITED) / 2);
  assert.equal(awaitedHolds(b, 1, 1), AWAITED);
});

test('a month past its longest wait is waited for as at rest', () => {
  assert.equal(awaitedHolds(starved(), 1, 0, true), AWAITED);
});

test('a batch with no plates, and a late one the page\'s thread took most of, leave the room and the rate alone', () => {
  const b = new P.JobBudget(), rate = b.msPerMp(), rest = b.landingMs(0, false);
  b.landed(0, 10 * F, rest, 1, false);
  b.landed(PLATE, 3 * F, rest, 2 * F, true);
  assert.equal(b.room, AWAITED);
  assert.equal(b.msPerMp(), rate);
  b.landed(PLATE, F, rest, 0.9 * F, true);
  assert.equal(b.room, AWAITED * 1.25, 'in time is in time, whoever took it');
});

test('a card whose cost is all fixed, 26 ms whatever the size, grows to the most at rest', () => {
  const b = new P.JobBudget();
  play(b, { fixed: 26, perMp: 0 }, 0);
  assert.equal(b.room, MOST);
});

test('a dear card (600 ms a megapixel, 15 ms a screen) settles inside its limit where nobody waits: two to three frames a batch', () => {
  const card = { fixed: 15, perMp: 600 }, b = new P.JobBudget(), { held, frames, lates } = play(b, card, 0, false, 200);
  assert.ok(Math.max(...held.slice(40)) < PLATE, `${Math.max(...held.slice(40))}`);
  assert.ok(mean(frames.slice(40)) < 2.6, `${mean(frames.slice(40))} frames a batch`);
  assert.ok(lates.slice(40).filter(Boolean).length <= 0.4 * 160);
  // What the player waits for takes two plates and more of the same card at once, inside its limit.
  const lacking = play(b, card, 0, true, 4);
  assert.ok(lacking.held.every(px => px >= AWAITED) && !lacking.lates[0]);
});

test('a screen with no plates says how long the card\'s screen takes: the limit stands that far above', () => {
  const b = new P.JobBudget(), start = b.landingMs(0, false);
  for (let i = 0; i < 100; i++) b.landed(0, 3 * F, b.landingMs(0, false), 1, true);
  assert.ok(Math.abs(b.landingMs(0, false) - start - 2 * F) < 0.1);
  assert.ok(Math.abs(b.frameMs(0) - start) < 1e-9, 'the frame the live layers are judged by stays');
  b.landed(PLATE, F, b.landingMs(0, false), 1, true);
  assert.ok(b.landingMs(0, false) < start + 2 * F - 1, 'a batch with plates that landed sooner than the screen is taken to take lowers it');
});

test('a card with a large fixed time grows its room though plates are always waiting', () => {
  const b = new P.JobBudget(), { held } = play(b, { fixed: 33, perMp: 70 }, 0, false, 200);
  assert.ok(Math.min(...held.slice(120)) >= PLATE, `${Math.min(...held.slice(120))}`);
});

test('a cheap card grows to the most whether its plates are awaited or not', () => {
  for (const awaited of [false, true]) {
    const b = new P.JobBudget();
    play(b, { fixed: 4, perMp: 20 }, 0, awaited);
    assert.equal(b.room, MOST);
  }
});

test('the rate of a screenful is the measured one: the landed batches\' time over their pixels', () => {
  const b = new P.JobBudget();
  assert.ok(Math.abs(b.msPerMp() - 100) < 1e-9, 'before a batch landed, the start value');
  for (let i = 0; i < 200; i++) b.landed(2 * PLATE, 2 * F, b.landingMs(0, false), 1, true);
  assert.ok(Math.abs(b.screenMs(2 * PLATE) - 2 * F) < 1e-6);
  b.landed(PLATE, 60000, b.landingMs(0, false), 1, true);
  assert.ok(b.screenMs(2 * PLATE) < 60, 'a hidden page is not the card\'s rate');
});

test('the targets of the page\'s thread: ten ms at rest, four at full pace, between them by the pace', () => {
  const b = new P.JobBudget();
  assert.equal(b.targetMs(1), 4);
  assert.equal(b.targetMs(0), 10);
  assert.equal(b.targetMs(0.5), 7);
});
