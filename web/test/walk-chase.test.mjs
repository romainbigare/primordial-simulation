// The walk's kills (web/src/walk/walk-chase.ts, walk-chases.ts): a scene plays on the page's real clock, no body of it goes faster than its
// gait, and the timetable asks the scene for a body's key. Run after `npx tsc -p .` (`npm run build` deletes the compiled modules):
// `node --test test/walk-chase.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { walkOf, takersOf, ANIMALS } from './kit.mjs';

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
  assert.ok(Math.hypot(fallen.from[0] - end[0], fallen.from[1] - end[1]) < 1e-6 && Math.abs(fallen.atS - run.t1) < 1e-9, 'it is caught where and when its run ended');
  // It flies on as far as a body that sheds its speed evenly goes, along its way, and lies a quarter turn from the way it ran.
  const on = [fallen.x - end[0], fallen.y - end[1]], far = Math.hypot(...on);
  assert.ok(far <= PREY_RUN * fallen.seconds / 2 + 1e-9 && far > 0, `it slides ${far} m`);
  assert.ok((on[0] * run.v[0] + on[1] * run.v[1]) / (far * Math.hypot(...run.v)) > 0.99, 'along its way');
  assert.ok(Math.abs(Math.cos(fallen.heading - run.heading)) < 0.4 && fallen.leftS === plan.eatEndS, 'broadside to it; left when the hunter goes');
  assert.ok(prey.legs.every(l => l.t0 < fallen.atS || l.alpha === 0), 'and from then the scene draws it no more');
  const at = walk.eaterPlace(fallen, 0, hunter.animal, hunter.lengthM);
  assert.ok(Math.hypot(at.at[0] - eating.p0[0], at.at[1] - eating.p0[1]) < 1e-6 && eating.heading === at.heading, 'the hunter eats at its place at the body');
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

/** A search of walk-seek.ts run to its end at real time `t` (the ground is all read). */
const found = (seek, t) => {
  let r = seek.next(t);
  while (!r.done) r = seek.next(t);
  return r.value;
};

test('a hunt asked for begins at once, runs on when asked for again, and no kill is told twice', () => {
  const kills = 4;
  for (const [x, y] of SPOTS) {
    const box = [x, y, x + 3, y + 3], table = month(box, kills), chases = new walk.Chases(), T = 1;
    const first = found(walk.seekHunt(table, chases, walk.OPEN_NAV, [0, 0], ''), T);
    if (!first) continue;
    // (Its hunter is held by the story from now.)
    assert.equal(chases.scenes.length, 1);
    assert.equal(chases.scenes[0].startS, T);
    const [hunter, prey] = first.at(T);
    assert.ok(distance({ p0: hunter }, { p0: prey }) > 0 && first.hunterM > 0 && first.preyM > 0 && first.hunterMs > 0);
    // Where they are moves with the clock; a prey that fell lies where it fell.
    const story = chases.scenes[0], caught = story.fallen.atS;
    assert.notDeepEqual(first.at(story.chargeS)[0], hunter);
    assert.deepEqual(first.at(caught + 1)[1], [story.fallen.x, story.fallen.y]);
    assert.equal(found(walk.seekHunt(table, chases, walk.OPEN_NAV, [0, 0], ''), T + 1).id, first.id);
    assert.equal(chases.scenes.length, 1, 'a running hunt is looked at, not told again');
    const other = found(walk.seekHunt(table, chases, walk.OPEN_NAV, [0, 0], first.id), T + 2);
    assert.ok(other === null || other.id !== first.id);
    const after = found(walk.seekHunt(table, chases, walk.OPEN_NAV, [0, 0], ''), chases.scenes.find(s => s.id === first.id).mealS + 1);
    assert.ok(after === null || after.id !== first.id, 'a kill past its catch is not told again');
    return;
  }
  throw new Error('no hunt');
});

test('the largest herd is found, and a second asking finds another', () => {
  const table = month([0, 0, 3, 3], 0);
  const herd = found(walk.seekHerd(table, [0, 0], -1), 1);
  assert.ok(herd && herd.wideM > 0 && herd.lengthM > 0 && herd.at(1).length === 1, 'a herd');
  const next = found(walk.seekHerd(table, [0, 0], herd.id), 1);
  assert.ok(next === null || next.id !== herd.id);
});

test('a drink is found where a group stands at the water within a minute, and none where there is no water', () => {
  const river = { ...walk.OPEN_NAV, texelDepth: x => (x % CELL_M > 700 && x % CELL_M < 760 ? 1 : 0), pointDepth: x => (x % CELL_M > 700 && x % CELL_M < 760 ? 1 : 0), wall: (_b, x) => x % CELL_M > 700 && x % CELL_M < 760 };
  const world = nav => walk.timetableFor(null, takersOf([0, 0, 8, 8], [[0, 4000]], WALK_MS), W, 8, 0, CELL_M, nav, 0);
  assert.equal(found(walk.seekDrink(world(walk.OPEN_NAV), [0, 0], -1), 1), null);
  const table = world(river);
  let seen = null, t = 1;
  for (; !seen && t < 4000; t += 50) seen = found(walk.seekDrink(table, [0, 0], -1), t);
  assert.ok(seen, 'a drink');
  // Within the minute its drinker stands still with its head down on the bank.
  const [first] = seen.at(t);
  let stood = null;
  for (let u = t; !stood && u < t + 80; u++) if (Math.hypot(seen.at(u)[0][0] - seen.at(u + 1)[0][0], seen.at(u)[0][1] - seen.at(u + 1)[0][1]) === 0) stood = seen.at(u)[0];
  assert.ok(first && stood, 'it comes to a stand');
  assert.ok(river.pointDepth(stood[0]) === 0 && Math.min(Math.abs(stood[0] % CELL_M - 700), Math.abs(stood[0] % CELL_M - 760)) < 4, `on dry ground at the water, at ${stood[0] % CELL_M}`);
});

test('a fallen prey is handed over once, when it has fallen', () => {
  const { seen } = storied(0.2, 40);
  assert.equal(seen.chases.takeFallen(0).length, 0);
  assert.ok(seen.chases.takeFallen(1e4).length > 0);
  assert.equal(seen.chases.takeFallen(1e4).length, 0);
});

test('an eater stands with its muzzle at the body, on the side it takes', () => {
  const f = { x: 100, y: 200, heading: Math.PI / 2, turns: 0.25, ent: 5, len: 1.2 }, { muzzle, muzzleUp } = ANIMALS.entries[3], { flank, lift } = ANIMALS.entries[5];
  const south = muzzleUp * 1.4 - lift * 1.2;
  for (let i = 0; i < 7; i++) {
    const { at, heading } = walk.eaterPlace(f, i, 3, 1.4);
    // The muzzle, ahead of its place as it faces: on the outline of the body, north and south shortened as the sprites show them.
    const dx = at[0] - f.x, dy = (at[1] - south - f.y) / walk.VIEW_SOUTH, away = Math.hypot(dx, dy);
    const m = [dx + Math.cos(heading) * muzzle * 1.4, dy + Math.sin(heading) * muzzle * 1.4];
    const along = m[0] * Math.cos(f.heading) + m[1] * Math.sin(f.heading), across = -m[0] * Math.sin(f.heading) + m[1] * Math.cos(f.heading);
    assert.ok(Math.abs(Math.hypot(along / 0.6, across / (flank * 1.2)) - 1) < 1e-9, `eater ${i}`);
    assert.ok(away > muzzle * 1.4, 'it stands off the body');
  }
  // The killer came the way the body was run down (west to east here): it stands west of it, at its flank.
  const first = walk.eaterPlace(f, 0, 3, 1.4);
  assert.ok(first.at[0] < f.x && Math.abs(first.at[1] - south - f.y) < 1e-9);
});

/** A lone body of a group of its own at `at`, drifting at `v` m/s, `lengthM` m long, that walks at `walkMs`. */
const lone = (id, at, v, lengthM, walkMs) => ({
  id, square: id, slot: id, ranks: [0, 1], body: {},
  spec: { sx: 0, sy: 0, walkMs, standM: lengthM / 2, adultM: lengthM, adultKg: 40 * lengthM ** 3 },
  keyOf: (_rank, t) => ({ p0: [at[0] + v[0] * (t - 1000), at[1] + v[1] * (t - 1000)], v, t0: t, t1: t + 1, heading: 0, pose: POSE.Stand, phase0: 0, stride: 1, animal: 3, lengthM, alpha: 1 }),
});

test('the hunter is at its prey when it falls, whatever their speeds and sizes, alone or in a pack', () => {
  let scenes = 0;
  for (const [hunterMs, preyMs] of [[6, 18], [12, 16], [14, 14], [18, 12], [30, 8]]) {
    for (const len of [0.4, 1.4, 3]) {
      for (const drift of [[0, 0], [0.3, 0.2]]) {
        for (const mates of [0, 3]) {
          const hunters = lone(1, [0, 0], [0, 0], len, 1.5), prey = lone(2, [60, 20], drift, len * 0.8, 1.5), far = i => lone(3 + i, [-3 * i, 3 * i], [0, 0], len, 1.5);
          const plan = walk.planChase({ nav: walk.OPEN_NAV, from: 1000, start: 1000, hunter: { group: hunters, rank: 0, sprintMs: hunterMs },
            pack: Array.from({ length: mates }, (_, i) => ({ group: far(i), rank: 0, sprintMs: hunterMs })), prey: { group: prey, rank: 0, sprintMs: preyMs }, herd: [] });
          const what = `hunter ${hunterMs} m/s, prey ${preyMs} m/s, ${len} m, ${mates} mates, drift ${drift[0]}`;
          assert.ok(plan, `a scene: ${what}`);
          scenes++;
          const { atS, from } = plan.fallen, l = plan.tracks[0].legs.find(q => atS >= q.t0 && atS <= q.t1), at = [l.p0[0] + l.v[0] * (atS - l.t0), l.p0[1] + l.v[1] * (atS - l.t0)];
          const gap = Math.hypot(at[0] - from[0], at[1] - from[1]);
          // (The contact is the hunter's length; the gap is looked at every 0.02 s.)
          assert.ok(gap <= len + 0.02 * hunterMs, `${gap.toFixed(2)} m from its prey at the fall: ${what}`);
          assert.ok(plan.chaseS <= 10.02 && plan.chargeS - 1000 <= walk.STALK_MOST_S + 0.5, what);
        }
      }
    }
  }
  assert.equal(scenes, 60);
});
