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
      const square = k.sy * W + k.sx, hunterG = groups.find(q => q.square === square && q.slot === 1 && k.hunterRank >= q.ranks[0] && k.hunterRank < q.ranks[1]);
      for (const preyG of groups.filter(q => hunterG && q.square === square && q.slot === 0)) {
        const preyRank = preyG.ranks[0], apart = distance(hunterG.keyOf(k.hunterRank, start), preyG.keyOf(preyRank, start));
        if (!(apart > near[0] && apart < near[1])) continue;
        const party = (g, rank, sprintMs) => ({ group: g, rank, sprintMs }), others = g => Array.from({ length: g.ranks[1] - g.ranks[0] }, (_, i) => g.ranks[0] + i);
        return { preyG, hunterG, plan: laid(walk.planChase({ nav: walk.OPEN_NAV, from: start, start, hunter: party(hunterG, k.hunterRank, HUNTER_RUN),
          pack: others(hunterG).filter(r => r !== k.hunterRank).map(r => party(hunterG, r, HUNTER_RUN)), prey: party(preyG, preyRank, PREY_RUN),
          herd: others(preyG).filter(r => r !== preyRank).slice(0, 4).map(r => party(preyG, r, PREY_RUN)) })) };
      }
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
  const prey = plan.tracks.find(tr => tr.early), hunter = plan.tracks[0];
  assert.equal(hunter.group.slot, 1);
  assert.ok(prey.early && !hunter.early);
  const dead = prey.legs.find(l => l.pose === POSE.Dead), eating = hunter.legs.find(l => l.pose === POSE.HeadDown);
  assert.ok(dead && eating, 'it lies dead; the hunter eats');
  const { fallen } = plan, run = prey.legs.filter(l => l.pose === POSE.Run).at(-1), end = [run.p0[0] + run.v[0] * (run.t1 - run.t0), run.p0[1] + run.v[1] * (run.t1 - run.t0)];
  assert.ok(Math.hypot(fallen.x - end[0], fallen.y - end[1]) < 1e-6 && Math.abs(fallen.atS - run.t1) < 1e-9, 'it lies where and when its run ended');
  assert.ok(Math.abs(fallen.heading - run.heading) < 0.5 && fallen.leftS === plan.eatEndS, 'the way it ran; left when the hunter goes');
  assert.ok(prey.legs.every(l => l.t0 < fallen.atS || l.alpha === 0), 'and from then the scene draws it no more');
  assert.ok(Math.hypot(dead.p0[0] - eating.p0[0], dead.p0[1] - eating.p0[1]) < 4 * hunter.lengthM, 'the hunter eats beside the prey');
  assert.ok(eating.t1 - eating.t0 >= 20, 'a meal takes a while');
  assert.ok(hunter.legs.some(l => l.t0 >= eating.t1 && l.pose === POSE.Walk), 'the hunter walks back to its timetable');
  assert.ok(Number.isFinite(hunter.end), 'and is its timetable\'s again');
});

test('a stalk is a minute or two at most: a kill whose hunters are farther is not a scene', () => {
  const { plan } = scene(1000), hunter = plan.tracks[0];
  const charge = hunter.legs.find(l => l.pose === POSE.Run);
  assert.ok(charge.t0 - 1000 <= walk.STALK_MOST_S, `a stalk of ${charge.t0 - 1000} s`);
  assert.equal(scene(1000, [700, 1500]).plan, null, 'hunters 700 m away are out of reach');
});

test('a scene is a function of the real time alone', () => {
  const bare = ({ homes, ...plan }) => ({ ...plan, tracks: plan.tracks.map(({ group, ...track }) => track) });
  assert.deepEqual(bare(scene(1000).plan), bare(scene(1000).plan));
});

/** The stories the walk makes of a month's kills of `box`, watched from real time `t` (the month's list came at 0). */
const watched = (box, t) => {
  const table = month(box, 4), groups = groupsOf(table, box), chases = new walk.Chases();
  chases.consider(table, groups, walk.OPEN_NAV, t, [(box[0] + box[2]) * CELL_M / 2, (box[1] + box[3]) * CELL_M / 2]);
  while (chases.making) chases.consider(table, groups, walk.OPEN_NAV, t, [0, 0]);
  return { chases, groups };
};
/** The first box of `SPOTS`' where a watcher at `t` sees a story whose hunter is still held at real time `until`. */
const storied = (t, until) => {
  for (const [x, y] of SPOTS) {
    const box = [x, y, x + 3, y + 3], seen = watched(box, t);
    if (hunterOf(seen).some(h => seen.chases.keyOf(h.g, h.rank, until))) return { box, seen };
  }
  throw new Error('no story');
};
/** The hunter of a story of `chases` at real time `t`: its group and rank. */
const hunterOf = ({ chases, groups }) => groups.filter(q => q.slot === 1)
  .flatMap(g => Array.from({ length: g.ranks[1] - g.ranks[0] }, (_, i) => ({ g, rank: g.ranks[0] + i }))).filter(h => chases.holds(`${h.g.square}:1:${h.rank}`));

test('a kill of a frame is played from a census, and the story gives the keys of its bodies', () => {
  const { seen } = storied(0.2, 40);
  const starts = hunterOf(seen).map(h => Array.from({ length: 1200 }, (_, i) => i / 10).find(t => seen.chases.keyOf(h.g, h.rank, t)));
  assert.ok(starts.length > 0, 'a hunter is held by the story');
  // Before its start the body is its timetable's; a story starts at a census of 5 s, within a month of real time.
  for (const s of starts) assert.ok(s % 5 === 0 && s >= 5 && s <= 30, `a start at ${s} s`);
});

test('a kill joined late is the same story: the same hunter at the same place', () => {
  const { box, seen: early } = storied(0.2, 90), late = watched(box, 60);
  const both = hunterOf(early).filter(h => hunterOf(late).some(o => o.g.square === h.g.square && o.rank === h.rank));
  assert.ok(both.length > 0, 'a story of the early watcher is under way for the late one');
  for (const h of both) {
    const o = hunterOf(late).find(x => x.g.square === h.g.square && x.rank === h.rank);
    for (const t of [61, 75, 90]) {
      const a = early.chases.keyOf(h.g, h.rank, t), b = late.chases.keyOf(o.g, o.rank, t);
      assert.deepEqual(b && [b.p0, b.v, b.t0, b.pose], a && [a.p0, a.v, a.t0, a.pose], `at ${t} s`);
    }
  }
});

test('a fallen prey is handed over once, when it has fallen', () => {
  const { seen } = storied(0.2, 40);
  assert.equal(seen.chases.takeFallen(0).length, 0);
  assert.ok(seen.chases.takeFallen(1e4).length > 0);
  assert.equal(seen.chases.takeFallen(1e4).length, 0);
});
