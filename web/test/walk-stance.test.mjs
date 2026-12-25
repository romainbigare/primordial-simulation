// The group has a way; each member has a stance of its own (web/src/walk/walk-stance.ts). Run after `npx tsc -p .`:
// `node --test test/walk-stance.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { walkOf, takersOf } from './kit.mjs';

const walk = walkOf();
const CELL_M = 2000, W = 8, WALK_MS = 1.2;
const REST = 0, FORAGE = 1, DRINK = 2, HEAD_DOWN = 1, WALK = 2;
const water = x => x % CELL_M > 700 && x % CELL_M < 760;
const RIVER = { ...walk.OPEN_NAV, texelDepth: x => (water(x) ? 1 : 0), pointDepth: x => (water(x) ? 1 : 0), wall: (_b, x) => water(x) };
const herd = (nav = walk.OPEN_NAV) => walk.herdsOf(walk.timetableFor(null, takersOf([2, 2, 4, 4], [[0, 60]], WALK_MS), W, 8, 0, CELL_M, nav, 0), W, W)[0].group;
const ranks = g => Array.from({ length: g.census.shown }, (_, i) => g.ranks[0] + i);
const placeAt = (k, t) => { const s = Math.min(Math.max(t, k.t0), k.t1) - k.t0; return [k.p0[0] + k.v[0] * s, k.p0[1] + k.v[1] * s]; };
const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
/** How many of the sprites' 8 headings the members show. */
const facings = (g, t) => new Set(ranks(g).map(r => (Math.round(g.keyOf(r, t).heading / (Math.PI / 4)) + 8) % 8)).size;
/** The first plan of `g` of activity `what` that `ok` takes. */
function planOf(g, what, ok = () => true) {
  for (let t = 0; t < 3e6; t += 200) { const p = g.planAt(t); if (p.activity === what && ok(p)) return p; }
  throw new Error(`no bout of activity ${what}`);
}
const foraging = g => planOf(g, FORAGE, p => p.main.track.headings.length > 3);

test('members of a resting, a drinking and a grazing group face different ways', () => {
  const g = herd(RIVER);
  const rest = planOf(g, REST);
  assert.ok(facings(g, rest.start + rest.travelS + 30) >= 5, 'at rest');
  const drink = planOf(g, DRINK), at = drink.start + drink.travelS + 5;
  const off = ranks(g).map(r => turn(g.keyOf(r, at).heading, drink.main.heading));
  assert.ok(facings(g, at) >= 2 && Math.max(...off) > 0.4 && Math.max(...off) <= 0.65 + 1e-9, `at the water, at most ${Math.max(...off)} rad off`);
  const graze = foraging(g), from = graze.start + graze.main.trackLocal;
  assert.ok(facings(g, from - 30) >= 4, 'grazing before the creep');
  assert.ok([200, 300, 400].some(s => facings(g, from + s) >= 3), 'creeping');
});

test('a drinker\'s mouth is at the water the way it faces', () => {
  const g = herd(RIVER), drink = planOf(g, DRINK), at = drink.start + drink.travelS + 5;
  let n = 0;
  for (const r of ranks(g).slice(0, 40)) {
    const k = g.keyOf(r, at);
    if (k.pose !== HEAD_DOWN) continue;
    // (The bank finds the water's edge for an adult's mouth; a member a few in a hundred shorter or longer is that much off it.)
    const reach = 0.5 * k.lengthM, mouth = d => k.p0[0] + d * Math.cos(k.heading);
    assert.ok(!water(k.p0[0]) && (water(mouth(reach - 0.3)) || water(mouth(reach)) || water(mouth(reach + 0.3))), `member ${r} at ${k.p0[0] % CELL_M} m, mouth at ${mouth(reach) % CELL_M} m`);
    n++;
  }
  assert.ok(n > 3);
});

test('a grazer faces the way it walks, and its place is continuous over the legs and the ends of its bout', () => {
  const g = herd(), plan = foraging(g), from = plan.start + plan.main.trackLocal, to = from + plan.main.track.headings.length * plan.main.track.legS;
  for (const r of ranks(g).slice(0, 6)) {
    let walked = 0;
    for (let t = from; t < to; t += 3) {
      const k = g.keyOf(r, t);
      if (k.pose !== WALK) continue;
      assert.ok(turn(k.heading, Math.atan2(k.v[1], k.v[0])) < 1e-6, `member ${r} walks sideways at ${t}`);
      assert.ok(Math.hypot(...k.v) <= WALK_MS * (1 + 1e-9));
      walked++;
    }
    assert.ok(walked > 10);
    let was = placeAt(g.keyOf(r, plan.start), plan.start);
    for (let t = plan.start + 1; t <= plan.start + plan.travelS + 2 * walk.boutSOf(g.spec.adultKg); t += 1) {
      const p = placeAt(g.keyOf(r, t), t);
      assert.ok(Math.hypot(p[0] - was[0], p[1] - was[1]) <= WALK_MS * (1 + 1e-6), `member ${r} jumps at ${t - plan.start} s`);
      was = p;
    }
  }
});

test('adults differ a little in length and keep their mean, each the same all its life', () => {
  const g = herd(), shares = Array.from({ length: 4000 }, (_, r) => walk.lengthShareOf(g.spec.seed[0], r));
  assert.ok(Math.abs(shares.reduce((a, b) => a + b, 0) / shares.length - 1) < 0.005);
  assert.ok(Math.min(...shares) >= 0.93 && Math.max(...shares) <= 1.07 && Math.max(...shares) - Math.min(...shares) > 0.12);
  const r = g.ranks[0], l = g.keyOf(r, 0).lengthM;
  assert.equal(g.keyOf(r, 90000).lengthM, l);
  assert.equal(herd().keyOf(r, 0).lengthM, l, 'the same seed, the same stance');
});
