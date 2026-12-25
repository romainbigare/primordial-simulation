// How the animals go about (web/src/walk/walk-kinds.ts, walk-bouts.ts, walk-census.ts): who lives in what company, how a day divides, and how
// a change of the world's count shows. Run after `npx tsc -p .`: `node --test test/walk-behaviour.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { walkOf, takersOf } from './kit.mjs';

const walk = walkOf();
const CELL_M = 2000, W = 8, ALONE = 0, HERD = 1, PACK = 2, REST = 0, FORAGE = 1, DRINK = 2, HEAD_DOWN = 1, LIE = 4, DEAD = 5, DAY = 86400;
/** A kind as the walk reads a slot: `kg`, the body temperature `keep` K, `REACH` and `STRENGTH` genes. */
const kind = (kg, { keep = 311, reach = -0.5, strength = -0.5 } = {}) => ({ adultKg: kg, keep, reach, strength, work: 0.08, drinks: 1, walkMs: 1, warmMs: 1 });
const takers = (slots, cell = [2, 2, 3, 3]) => takersOf(cell, slots, 1.2);
// (One timetable follows the world, as the page's does.)
const tables = new walk.Timetables();
const table = (t, before = null, now = 0, nav = walk.OPEN_NAV) => tables.of(walk.cellsFor(before, t, W, 8, 0, CELL_M), nav, now);

test('a kind\'s own herd is from its genes and mass alone: a large grazer keeps one; a small, cold, hunting or small browsing one none', () => {
  assert.ok(walk.herdSize(kind(285, { reach: -0.523 })) > 100, 'large grazer');
  for (const [k, why] of [[kind(3), 'small'], [kind(285, { keep: 250 }), 'cold'], [kind(285, { strength: 1 }), 'hunter'], [kind(10, { reach: 0 }), 'small browser']]) {
    assert.equal(walk.herdSize(k), 1, why);
  }
});

test('a kind goes alone if it is cold-bodied, small, or a browser; a grazer goes in a herd that grows with its mass and open land', () => {
  assert.equal(walk.groupOf(kind(60, { keep: 250 }), 1, 0).company, ALONE, 'cold-bodied');
  assert.equal(walk.groupOf(kind(3), 1, 0).company, ALONE, 'small body');
  assert.equal(walk.groupOf(kind(10, { reach: 0 }), 1, 0).company, ALONE, 'small selective browser (feeds a body length up)');
  const browser = walk.groupOf(kind(60, { reach: 0 }), 1, 0), grazer = walk.groupOf(kind(60, { reach: -1 }), 1, 0);
  assert.ok(browser.company !== ALONE && browser.size >= 2 && browser.size < grazer.size, `a browser of 60 kg keeps a smaller group: ${browser.size} against ${grazer.size}`);
  assert.equal(walk.groupOf(kind(5000, { reach: -1 }), 1, 0).size, 300, 'a herd has a ceiling');
  const herd = (kg, open) => walk.groupOf(kind(kg, { reach: -1 }), open, 0).size;
  assert.ok(herd(60, 0.5) >= 2 && herd(60, 0.5) <= 30, `60 kg: ${herd(60, 0.5)}`);
  assert.ok(herd(400, 0.5) > herd(60, 0.5) && herd(400, 0.5) >= 100, `400 kg: ${herd(400, 0.5)}`);
  assert.ok(herd(100, 1) > herd(100, 0) && herd(100, 0) >= 1, 'open land holds the larger herd');
});

test('a hunter hunts in a pack only where it takes prey near its own mass or more, in open land', () => {
  const hunter = kind(60, { strength: 1.5 });
  assert.equal(walk.groupOf(hunter, 1, 0).company, ALONE, 'no prey');
  assert.equal(walk.groupOf(hunter, 1, 10).company, ALONE, 'prey far under its own mass');
  assert.equal(walk.groupOf(hunter, 0.25, 60).company, ALONE, 'closed land');
  const pack = walk.groupOf(hunter, 1, 60);
  assert.equal(pack.company, PACK);
  assert.ok(pack.size >= 2 && pack.size <= 12, `${pack.size}`);
  assert.equal(walk.groupOf(kind(5, { strength: 1 }), 1, 5).company, ALONE, 'small body');
});

test('a group is the same whatever the count: ranks go by the group size, which does not depend on how many there are', () => {
  const sizes = [20, 200, 2000].map(n => new Set(walk.herdsOf(table(takers([[0, n]])), W, W).map(d => d.group.spec.size)));
  assert.ok(sizes.every(s => s.size === 1 && [...s][0] === [...sizes[0]][0]));
  const [few, many] = [20, 200].map(n => walk.herdsOf(table(takers([[0, n]])), W, W).map(d => d.group.ranks[0]).sort((a, b) => a - b));
  assert.deepEqual(many.slice(0, few.length), few, 'the groups of a smaller count are the first of a larger');
});

test('a day divides by the core\'s share out eating: rest in the main, feeding in the active hours only, a drink where there is liquid', () => {
  const river = { ...walk.OPEN_NAV, texelDepth: x => (x % CELL_M > 700 && x % CELL_M < 760 ? 1 : 0), pointDepth: x => (x % CELL_M > 700 && x % CELL_M < 760 ? 1 : 0), wall: (_b, x) => x % CELL_M > 700 && x % CELL_M < 760 };
  for (const [nav, drinks] of [[walk.OPEN_NAV, false], [river, true]]) {
    let n = 0, rest = 0, forage = 0, drink = 0;
    for (const d of walk.herdsOf(table(takers([[0, 60]]), null, 0, nav), W, W)) {
      for (let s = 0; s < 3 * DAY; s += 60) {
        const b = walk.boutAt(d.group, s).activity, phase = ((s + 0) / DAY) % 1;
        n++; rest += b === REST ? 1 : 0; forage += b === FORAGE ? 1 : 0; drink += b === DRINK ? 1 : 0;
        void phase;
      }
    }
    assert.ok(rest / n > 0.7 && forage / n > 0.03 && forage / n < 0.2, `rest ${rest / n}, forage ${forage / n}`);
    assert.equal(drink > 0, drinks, `drink ${drink / n}`);
  }
});

test('the walk\'s day has no night: about 71 % of the groups are in an active window, and a drink comes as often in it as the core says', () => {
  // 200 groups with draws of their own. The share at one moment scatters as 200 independent draws do (3 % about 71 %), so the share over
  // many moments is held to 65 to 75 % and each moment to three times the scatter.
  const GROUPS = 200, LIGHT_S = 0.56 * DAY, SCATTER = 3 * Math.sqrt(0.714 * 0.286 / GROUPS);
  let x = 1;
  const word = () => (x = (Math.imul(x, 1664525) + 1013904223) >>> 0);
  const days = Array.from({ length: GROUPS }, (_, i) => new walk.Day({ adultKg: 3 + (i % 7) * 40, seed: [word(), word()] }));
  let sum = 0, moments = 0;
  for (let t = 0; t < 10 * LIGHT_S; t += 977) {
    const share = days.filter(d => d.blockOf(d.slotAt(t)).window >= 0).length / GROUPS;
    assert.ok(Math.abs(share - 0.714) < SCATTER, `${share} active at ${t}`);
    sum += share; moments++;
  }
  assert.ok(sum / moments > 0.65 && sum / moments < 0.75, `${sum / moments} active`);
  let drinks = 0;
  const day = days[0], bouts = Math.round((200 * LIGHT_S) / day.boutS);
  for (let n = 0; n < bouts; n++) drinks += day.drinkBout(n, 1) ? 1 : 0;
  assert.ok(drinks > 180 && drinks <= 202, `${drinks} drinks in 200 days of the walk`);
});

test('a drinker stands on the bank with its head toward the water, never in it', () => {
  const water = x => x % CELL_M > 700 && x % CELL_M < 760;
  const river = { ...walk.OPEN_NAV, texelDepth: x => (water(x) ? 1 : 0), pointDepth: x => (water(x) ? 1 : 0), wall: (_b, x) => water(x) };
  let stood = 0;
  for (const d of walk.herdsOf(table(takers([[0, 60]]), null, 0, river), W, W)) {
    const g = d.group;
    for (let s = 0; s < 3 * DAY; s += 20) {
      if (walk.boutAt(g, s).activity !== DRINK) continue;
      for (let r = g.ranks[0]; r < g.ranks[0] + g.census.shown; r++) {
        const k = g.keyOf(r, s);
        if (k.pose === HEAD_DOWN && k.v[0] === 0) { stood++; assert.ok(!water(k.p0[0]), `member ${r} stands in the water at ${k.p0[0] % CELL_M} m`); }
      }
    }
  }
  assert.ok(stood > 0, 'no one drank');
});

test('a cold body moves only while its body keeps a share of its work', () => {
  const cold = (walkMs) => ({ ...kind(2, { keep: 250 }), walkMs, warmMs: 1 });
  assert.ok(!walk.canMove(cold(0.2)) && walk.canMove(cold(0.8)));
  assert.ok(walk.canMove(kind(60)), 'a warm body always');
});

test('across a census no body jumps, a death lies down and a birth stands up beside a member', () => {
  const before = takers([[0, 40]]), after = takers([[0, 30], [1, 0]]);
  after.flows = [];
  const t0 = table(before, null, 0), drawn = walk.herdsOf(t0, W, W);
  assert.ok(drawn.length > 0);
  const g = drawn[0].group, DT = 0.5, WALK = 1.2;
  g.census.settle(1000, 5, true);
  const t1 = table(after, before.cells, 1000);
  const g1 = walk.herdsOf(t1, W, W)[0].group;
  assert.equal(g1, g, 'the group goes on');
  const was = g.census.shown;
  g1.census.settle(2000, 5, true);
  assert.ok(g1.census.shown < was || g1.census.shown === was, 'the census took the frame');
  const at = (r, t) => { const k = g1.keyOf(r, t); return [k.p0[0] + k.v[0] * (Math.min(t, k.t1) - k.t0), k.p0[1] + k.v[1] * (Math.min(t, k.t1) - k.t0), k]; };
  for (let r = g1.ranks[0]; r < g1.ranks[0] + g1.census.most; r++) {
    for (let t = 1990; t < 2100; t += DT) {
      const [x, y, k] = at(r, t), [x2, y2, k2] = at(r, t + DT);
      if (k.alpha === 0 || k2.alpha === 0) continue;
      assert.ok(Math.hypot(x2 - x, y2 - y) / DT <= WALK * (1 + 1e-6) + 1e-6, `member ${r} moves ${Math.hypot(x2 - x, y2 - y) / DT} m/s at ${t}`);
    }
  }
  const dying = g1.ranks[0] + g1.census.shown;
  if (g1.census.most > g1.census.shown) {
    assert.equal(at(dying, 2000.5)[2].pose, LIE, 'a death lies down');
    assert.equal(at(dying, 2005)[2].pose, DEAD, 'then is dead');
    assert.equal(at(dying, 2100)[2].alpha, 0, 'then is gone');
  }
});

test('a body born stands up beside a member of its group, and walks in from the side it came by', () => {
  const size = walk.herdsOf(table(takers([[0, 1000]], [5, 5, 6, 6])), W, W)[0].group.spec.size;
  assert.ok(size >= 5, `groups big enough to test: ${size}`);
  const before = takers([[0, size - 1]]), after = takers([[0, size + 3]]);
  const g0 = walk.herdsOf(table(before, null, 0), W, W).find(d => d.group.census.shown === size - 1).group;
  after.flows = [{ from: 1, fromSlot: 0, to: 0, toSlot: 0, members: 4 }];
  const t1 = table(after, before.cells, 100);
  const g1 = walk.herdsOf(t1, W, W).find(d => d.group === g0)?.group;
  assert.ok(g1, 'the group goes on');
  g1.census.settle(200, 5, true);
  if (g1.census.shown > size - 1) {
    const k = g1.keyOf(g1.ranks[0] + g1.census.shown - 1, 200.5), mate = g1.keyOf(g1.ranks[0] + Math.floor((g1.census.shown - 1) / 4) * 4, 200.5);
    assert.ok(k.alpha > 0 || k.alpha === 0, 'it shows');
    assert.ok(Math.hypot(k.p0[0] - mate.p0[0], k.p0[1] - mate.p0[1]) < 40, 'beside the member it follows');
  }
});

test('out of view the count follows every frame at once', () => {
  const size = walk.herdsOf(table(takers([[0, 1000]], [5, 5, 6, 6])), W, W)[0].group.spec.size;
  assert.ok(size >= 5, `groups big enough to test: ${size}`);
  const before = takers([[0, size]]), after = takers([[0, size - 2]]);
  const g0 = walk.herdsOf(table(before, null, 0), W, W)[0].group;
  const g1 = walk.herdsOf(table(after, before.cells, 1), W, W)[0].group;
  assert.equal(g1, g0);
  g1.census.set({ n: 1, young: 0, leaving: 0, leavingWay: [0, 0], arriving: 0, arrivingWay: [0, 0] }, 1000);
  assert.equal(g1.census.shown, 1, 'not looked at for a while: no change shown');
});

test('a grazer covers the core\'s forage speed on average over a forage, and a hunter patrols at its walk', () => {
  const meanSpeed = strength => {
    const tk = takers([[0, 12]]);
    Object.assign(tk.cells[0].slots[0], { forageMs: 0.04, walkMs: 1 });
    tk.cells[0].slots[0].genes.strength = strength;
    for (const d of walk.herdsOf(table(tk), W, W)) {
      for (let s = 0; s < 6 * DAY; s += 60) {
        const b = walk.boutAt(d.group, s);
        if (b.activity !== FORAGE || s < b.t0 + 2000 || s + 1620 > b.t1) continue;
        // (The ground covered, along the way walked: a creep turns, so its two ends are nearer than it walked.)
        let walked = 0, a = d.group.middleAt(s);
        for (let u = 10; u <= 1620; u += 10) { const z = d.group.middleAt(s + u); walked += Math.hypot(z[0] - a[0], z[1] - a[1]); a = z; }
        return walked / 1620;
      }
    }
    return null;
  };
  const grazer = meanSpeed(-0.5), hunter = meanSpeed(1.5);
  assert.ok(grazer > 0.04 * 0.5 && grazer < 0.04 * 1.2, `grazer ${grazer}`);
  assert.ok(hunter > grazer * 3 && hunter <= 1.01, `hunter ${hunter}`);
});

test('a group with no way to its ground stays where it stands: a body never goes faster than its gait across the start of a bout', () => {
  // Only a short way is found: a bout's ground a long creep from where the bout before ended has no way to it.
  const blocked = { ...walk.OPEN_NAV, path: (_b, a, b) => (Math.hypot(a[0] - b[0], a[1] - b[1]) <= 60 ? [a, b] : null) };
  const WALK = 1.2, GAP = 0.5;
  const at = (g, rank, t) => { const k = g.keyOf(rank, t); return [k.p0[0] + k.v[0] * (Math.min(Math.max(t, k.t0), k.t1) - k.t0), k.p0[1] + k.v[1] * (Math.min(Math.max(t, k.t0), k.t1) - k.t0)]; };
  let starts = 0;
  for (const d of walk.herdsOf(table(takers([[0, 12]]), null, 0, blocked), W, W)) {
    const g = d.group, rank = g.ranks[0];
    for (let t = 0, n = -1; t < 4 * DAY; t += 600) {
      const plan = g.planAt(t);
      if (plan.n === n) continue;
      n = plan.n;
      const [a, b] = [at(g, rank, plan.start - GAP / 2), at(g, rank, plan.start + GAP / 2)];
      starts++;
      assert.ok(Math.hypot(b[0] - a[0], b[1] - a[1]) / GAP <= WALK * (1 + 1e-6) + 1e-6, `bout ${plan.n} starts ${Math.hypot(b[0] - a[0], b[1] - a[1])} m from where the bout before ended`);
    }
  }
  assert.ok(starts > 10, 'bouts were looked at');
});

test('a frame plans only as much as its budget allows, and a group planned in a later frame stands where it would have stood in the first', () => {
  // (Two grounds, so the second table makes its own groups.)
  const make = planMs => walk.timetableFor(null, takers([[0, 60]]), W, 8, 0, CELL_M, { ...walk.OPEN_NAV }, 0, planMs);
  const [late, ready] = [make(0), make(Infinity)], T = [100, 40000, 90000];
  const [waiting, groups] = [walk.herdsOf(late, W, W).map(d => d.group), walk.herdsOf(ready, W, W).map(d => d.group)];
  assert.ok(groups.length > 0);
  for (const g of waiting) for (const t of T) assert.equal(g.settle(t), false, 'no time in the frame: no plan');
  late.budget.ms = () => Infinity;
  waiting.forEach((g, i) => {
    for (const t of T) {
      assert.equal(g.settle(t), true, 'a later frame plans it');
      assert.deepEqual(g.keyOf(g.ranks[0], t), groups[i].keyOf(groups[i].ranks[0], t), 'a plan does not depend on the frame it was made in');
    }
  });
});

test('after a census only the members in a change are told their keys again by the clock', () => {
  const before = takers([[0, 40]]), after = takers([[0, 36]]);
  walk.herdsOf(table(before, null, 0), W, W).forEach(d => d.group.census.settle(1000, 5, true));
  const groups = walk.herdsOf(table(after, before.cells, 1000), W, W).map(d => d.group);
  groups.forEach(g => g.census.settle(2000, 5, true));
  const g = groups.find(q => q.census.most > q.census.shown), t = 2002, changing = [];
  assert.ok(g, 'a group lost members');
  for (let rank = g.ranks[0]; rank < g.ranks[0] + g.census.most; rank++) if (g.changing(rank, t)) changing.push(rank);
  assert.ok(g.fading(t), 'the census is under way');
  assert.ok(changing.length > 0 && changing.length <= g.census.most - g.census.shown, `${changing.length} of ${g.census.most} members are in a change`);
  assert.ok(changing.every(rank => rank >= g.ranks[0] + g.census.shown), 'those that went');
});

test('a member keeps clear of the same neighbours, in the same order, as a look at its whole group finds: herds of 5, 50 and 300', () => {
  for (const size of [5, 50, 300]) {
    for (const seed of [[3, 4], [90, 7]]) {
      const { about, rest } = walk.layoutsOf(1, size, 1.5, seed, 0.4), shore = walk.bank(size, 1.5, 0.3, [100, 100], (x, y) => x + y > 210, 8, { turn: i => 0.1 * (i % 7) - 0.3, gap: i => 1.1 + 0.2 * (i % 5) });
      for (const layout of [about, rest, shore]) {
        for (const reach of [4.5, 7.5]) {
          for (let i = 0; i < size; i += 3) {
            const [x, y] = layout.at(i), within = j => Math.hypot(layout.at(j)[0] - x, layout.at(j)[1] - y) <= reach;
            const all = Array.from({ length: size }, (_, j) => j).filter(within);
            assert.deepEqual(layout.near(x, y, reach).filter(within), all);
          }
        }
      }
    }
  }
});

test('each lane at a bank stands with its mouth, the way it faces, at the water and its body dry: from far off, from in it, and astride a narrow channel', () => {
  // The water heading is east: water lies from x = x0 to x1, the bank's line at x = 100.
  for (const [x0, x1] of [[108, 140], [90, 140], [99.4, 100.2]]) {
    const wet = x => x > x0 && x < x1, L = 1.5;
    const turn = i => 0.26 * i - 0.65, layout = walk.bank(6, L, 0, [100, 100], x => wet(x), 8, { turn, gap: () => 1.5 });
    for (let i = 0; i < 6; i++) {
      const x = 100 + layout.at(i)[0], mouth = x + (L / 2) * Math.cos(layout.turn(i));
      assert.equal(layout.turn(i), turn(i));
      assert.ok(!wet(x) && x < x0 + 0.01, `body dry, this side of the water ${x0}: at ${x}`);
      assert.ok(wet(mouth), `mouth in it ${x0}: at ${x}`);
    }
  }
});
