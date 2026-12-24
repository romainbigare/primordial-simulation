// The walk's kills (web/src/walk/walk-chase.ts, walk-chases.ts): a scene plays on the page's real clock, no body of it goes faster than its
// gait, and the timetable asks the scene for a body's key. Run after `npx tsc -p .` (`npm run build` deletes the compiled modules):
// `node --test test/walk-chase.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { walkOf, takersOf } from './kit.mjs';

const walk = walkOf();
/** The poses (walk-types.ts `Pose`, a const enum the compiled modules inline). */
const POSE = { Stand: 0, HeadDown: 1, Walk: 2, Run: 3, Lie: 4, Dead: 5 };
const CELL_M = 2000, W = 8, WALK_MS = 4, HUNTER_RUN = 32, PREY_RUN = 24;
/** A cell of two slots (prey 0, hunters 1) before a month and after it, in which the prey slot lost `lost` members to the hunters. */
const month = (box, lost) => {
  const before = takersOf(box, [[0, 50], [1, 40]], WALK_MS).cells, after = takersOf(box, [[0, 50 - lost], [1, 40]], WALK_MS);
  after.kills = [{ cell: 0, preyGroup: 0, eaterGroup: 1, members: lost }];
  return walk.timetableFor(before, after, W, 8, 0, CELL_M, walk.OPEN_NAV, 0);
};
const groupsOf = (table, box) => walk.groupsOf(table, ...box);
/** The scene with its ways home laid. */
const laid = plan => { plan?.homes.forEach(h => h.steps.forEach(step => step(0))); return plan; };
/** The hunters and the prey of the first kill of a month whose hunters start `near`[0] to `near`[1] m from its prey: the scene made from them at real time `start`. */
const distance = (a, b) => Math.hypot(a.p0[0] - b.p0[0], a.p0[1] - b.p0[1]);
const SPOTS = Array.from({ length: 16 }, (_, i) => i + 1).flatMap(lost => Array.from({ length: 30 }, (_, i) => [i % 6, Math.floor(i / 6), lost]));
const scene = (start, near = [20, 400]) => {
  for (const [x, y, lost] of SPOTS) {
    const box = [x, y, x + 3, y + 3], table = month(box, lost), groups = groupsOf(table, box);
    for (const k of table.kills(groups)) {
      const preyG = groups.find(q => q.square === k.sy * W + k.sx && q.slot === 0 && k.preyRank >= q.ranks[0] && k.preyRank < q.ranks[1]);
      const hunterG = groups.find(q => q.square === preyG?.square && q.slot === 1), apart = hunterG && distance(hunterG.keyOf(0, start), preyG.keyOf(k.preyRank, start));
      if (!(apart > near[0] && apart < near[1])) continue;
      const party = (g, rank, sprintMs) => ({ group: g, rank, sprintMs }), size = hunterG.census.shown;
      return { preyG, hunterG, plan: laid(walk.planChase({ nav: walk.OPEN_NAV, from: start, start, hunter: party(hunterG, 0, HUNTER_RUN),
        pack: Array.from({ length: size - 1 }, (_, i) => party(hunterG, i + 1, HUNTER_RUN)), prey: party(preyG, k.preyRank, PREY_RUN),
        herd: Array.from({ length: preyG.census.shown }, (_, i) => i).filter(r => r !== k.preyRank).slice(0, 4).map(r => party(preyG, r, PREY_RUN)) })) };
    }
  }
  throw new Error('no kill with hunters at that distance from its prey');
};

test('no body of a scene goes faster than its gait, whatever the time of play', () => {
  const { plan } = scene(1000);
  assert.ok(plan, 'a scene is made');
  assert.ok(plan.tracks.length >= 3, 'a hunter, a prey and some that flee');
  const speeds = new Map();
  for (const tr of plan.tracks) {
    for (let k = 0; k < tr.legs.length; k++) {
      const l = tr.legs[k], v = Math.hypot(l.v[0], l.v[1]);
      const top = l.pose === POSE.Run ? (tr.group.slot === 1 ? HUNTER_RUN : PREY_RUN) : l.pose === POSE.Walk ? WALK_MS : 0;
      assert.ok(v <= top * (1 + 1e-9), `${tr.place}: ${v} m/s in pose ${l.pose}`);
      assert.ok(l.t1 >= l.t0 && l.stride > 0);
      if (k > 0) {
        const p = tr.legs[k - 1], end = [p.p0[0] + p.v[0] * (p.t1 - p.t0), p.p0[1] + p.v[1] * (p.t1 - p.t0)];
        assert.ok(Math.abs(l.t0 - p.t1) < 1e-9, `${tr.place}: a gap of time before leg ${k}`);
        assert.ok(Math.hypot(l.p0[0] - end[0], l.p0[1] - end[1]) < 1e-6, `${tr.place}: a jump before leg ${k}`);
      }
      if (l.pose === POSE.Run) speeds.set(tr.group.slot, Math.max(speeds.get(tr.group.slot) ?? 0, v));
    }
  }
  assert.ok(Math.abs(speeds.get(1) - HUNTER_RUN) < 1e-9, 'the hunters gallop at their gait');
  assert.ok(Math.abs(speeds.get(0) - PREY_RUN) < 1e-9, 'the prey gallops at its gait');
});

test('a chase lasts seconds, ends with the prey dead and the hunter eating beside it', () => {
  const { plan } = scene(1000);
  assert.ok(plan.chaseS > 0 && plan.chaseS <= 10.5, `a chase of ${plan.chaseS} s`);
  const prey = plan.tracks.find(tr => tr.early), hunter = plan.tracks.find(tr => tr.group.slot === 1 && tr.rank === 0);
  assert.ok(prey.early && !hunter.early);
  const dead = prey.legs.find(l => l.pose === POSE.Dead), eating = hunter.legs.find(l => l.pose === POSE.HeadDown);
  assert.ok(dead && eating, 'it lies dead; the hunter eats');
  assert.ok(Math.hypot(dead.p0[0] - eating.p0[0], dead.p0[1] - eating.p0[1]) < 4 * hunter.lengthM, 'the hunter eats beside the prey');
  assert.ok(eating.t1 - eating.t0 >= 20, 'a meal takes a while');
  assert.ok(hunter.legs.some(l => l.t0 >= eating.t1 && l.pose === POSE.Walk), 'the hunter walks back to its timetable');
  assert.ok(Number.isFinite(hunter.end), 'and is its timetable\'s again');
});

test('a stalk is a minute or two at most: a kill whose hunters are farther is not a scene', () => {
  const { plan } = scene(1000), hunter = plan.tracks.find(tr => tr.group.slot === 1 && tr.rank === 0);
  const charge = hunter.legs.find(l => l.pose === POSE.Run);
  assert.ok(charge.t0 - 1000 <= walk.STALK_MOST_S, `a stalk of ${charge.t0 - 1000} s`);
  assert.equal(scene(1000, [700, 1500]).plan, null, 'hunters 700 m away are out of reach');
});

test('a scene is a function of the real time alone', () => {
  const bare = ({ homes, ...plan }) => ({ ...plan, tracks: plan.tracks.map(({ group, ...track }) => track) });
  assert.deepEqual(bare(scene(1000).plan), bare(scene(1000).plan));
});

test('a kill of a frame is played from a census, and the scene gives the keys of its bodies', () => {
  const box = [0, 0, 3, 3], table = month(box, 4), groups = groupsOf(table, box);
  walk.chases.consider(table, groups, walk.OPEN_NAV, 5000.2);
  assert.ok(walk.chases.bodies().length > 0, 'a scene is made');
  const hunter = groups.find(q => q.slot === 1 && walk.chases.holds(`${q.square}:1:0`));
  assert.ok(hunter, 'a hunter is held by the scene');
  // Before the census the body is its timetable's; after it the scene's key stands in its place.
  assert.equal(walk.chases.keyOf(hunter, 0, 5001), null);
  const stalking = walk.chases.keyOf(hunter, 0, 5006);
  assert.equal(stalking.pose, POSE.Walk, 'the hunter stalks from the census');
  assert.ok(Math.hypot(stalking.v[0], stalking.v[1]) <= WALK_MS * (1 + 1e-9));
  assert.ok(stalking.t0 >= 5005 - 1e-9, 'the scene starts at a census of 5 s');
});
