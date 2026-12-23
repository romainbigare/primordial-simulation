// The month shown on the plates (web/src/season.ts `Season`): its snow goes on from where it stood as the month turns, a month's snow is reached over two blends of
// the clock, at the fast gear the month shown holds, and a version is carried to the month shown only while no kind has more leaves than it drew. Run after `npx tsc -p .`: `node --test test/season-shown.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { Season, between, carries, crownLoss, STOOD } = new Function('document', `${['data', 'gear-law', 'layout', 'scene-clock', 'between', 'canopy', 'season-mix', 'atmosphere', 'season'].map(plain).join('\n')}\nreturn { Season, between, carries, crownLoss, STOOD };`)({ hidden: false, addEventListener() {} });

/** A world of one square whose dry ground holds `ice` m of frozen cover, its land published for the clock's frame `frame`. */
const landOf = (ice, frame) => ({ frame, hasAnyDunes: () => false, meltingPoint: 273, tiles: { map: { w: 1, h: 1 } }, dryCover: (i, t) => { i[0] = ice; t[0] = 260; } });

/** The frozen cover shown (season.ts `squareNow`): ½ mix(a, b, u) + ½ mix(b, c, u). */
const shown = s => {
  const [a, b, c] = s.ice, u = s.u();
  return 0.5 * (a + u * (b - a)) + 0.5 * (b + u * (c - b));
};

/** A month of `ice` arrives at the clock, and its land is published once the clock's share is `share`: the month shown turns. The snow shown just before and just after. */
function month(s, ice, share) {
  between.arrive(between.frames, 1e4, true, between.frames);
  between.hold(share);
  const before = shown(s);
  assert.ok(s.update(landOf(ice, between.frames), null), 'it turns');
  return [before, shown(s)];
}

/** The snow shown as the clock's share goes from `from` to 1. */
const blend = (s, from) => Array.from({ length: 11 }, (_, k) => { between.hold(from + (k / 10) * (1 - from)); return shown(s); });

test('the snow shown goes on from where it stood as the month turns, and reaches a month over two blends', () => {
  const s = new Season();
  month(s, 0, 0);
  for (const [ice, share, end] of [[1, 0.3, 0.5], [1, 0.6, 1], [0, 0, 0.5]]) {
    const [before, after] = month(s, ice, share), path = blend(s, share);
    assert.ok(Math.abs(after - before) < 1e-12, `no step at the turn: ${before} ${after}`);
    path.slice(1).forEach((v, k) => assert.ok(Math.abs(v - path[k]) <= 0.1, `no frame jumps: ${path}`));
    assert.ok(Math.abs(path.at(-1) - end) < 1e-12, `at the end of the blend: ${path.at(-1)}, not ${end}`);
  }
  between.hold(null);
});

test('at the fast gear the month shown holds where it stood, and goes on from there once the gear is left', () => {
  const s = new Season();
  month(s, 0, 0);
  month(s, 1, 0);
  between.hold(0.5);
  const at = shown(s);
  between.keepSeason(true);
  assert.equal(s.update(landOf(1, between.frames), null), false, 'at the switch it holds where it stands (the map asks at every frame)');
  between.arrive(between.frames, 1e4, true, between.frames);
  between.hold(0.9);
  assert.equal(s.update(landOf(5, between.frames), null), false);
  assert.equal(shown(s), at, 'held: no turn, no move');
  assert.equal(s.moving(), false);
  between.keepSeason(false);
  assert.ok(s.update(landOf(5, between.frames), null));
  assert.ok(Math.abs(shown(s) - at) < 1e-12, 'leaving the gear makes no step');
  between.hold(null);
});

/** The kinds of one square: of each its label and the share of its leaves left (and drawn). */
const shotOf = kinds => ({ w: 1, h: 1, K: kinds.length, label: Float32Array.from(kinds.map(k => k[0])), rgb: new Float32Array(3 * kinds.length), left: Float32Array.from(kinds.map(k => k[1])), drew: Float32Array.from(kinds.map(k => k[1])), stood: new Float32Array(STOOD.n * kinds.length) });

test('a version is carried to the month shown while no kind has more leaves than it drew, and turns where one has', () => {
  const drawn = shotOf([[3, 1], [7, 0.35]]);
  assert.ok(carries(drawn, shotOf([[7, 0.35], [3, 0.35]])), 'leaves taken away: carried (kinds matched by label, not by column)');
  assert.ok(carries(drawn, shotOf([[3, 1], [9, 1]])), 'a kind the version did not draw is not its leaves');
  assert.ok(!carries(drawn, shotOf([[3, 1], [7, 0.6]])), 'a kind leafing out: the compose cannot add leaves');
  const epoch = between.epoch;
  between.outgrown();
  assert.equal(between.epoch, epoch + 1, 'the version is due again, as at a season turn');
});

test('a season changes the screen only when a different blend is stamped, including the last step', () => {
  const s = new Season();
  month(s, 1, 0);
  const land = landOf(1, between.frames);
  between.hold(0.5);
  s.stampedAt = performance.now();
  assert.equal(s.update(land, null), false);
  s.stampedAt -= 110;
  assert.equal(s.update(land, null), true);
  assert.equal(s.update(land, null), false);
  between.hold(1);
  assert.equal(s.moving(), true);
  assert.equal(s.update(land, null), true);
  assert.equal(s.moving(), false);
  between.hold(null);
});

test('the branch snow follows the blended depth, even where the next square has no trees', () => {
  const s = new Season(), pine = shotOf([[0, 1]]);
  pine.stood[STOOD.height] = 10;
  pine.stood[STOOD.crowns] = 0.6;
  pine.stood[STOOD.hold] = 0.9;
  pine.rgb.set([0.05, 0.12, 0.04]);
  const weather = (u, shot = pine) => {
    const texels = new Float32Array(12);
    s.squareNow(texels, 0, u, shot, null);
    return { ground: 1 / (1 + Math.exp(-texels[0])), stock: texels[9], crowns: texels[10] };
  };
  month(s, 0, 0);
  month(s, 0.02, 0);
  assert.equal(weather(0).stock, 0);
  const half = weather(0.5), full = weather(1), clearing = weather(1, null);
  assert.ok(half.stock > 0 && half.stock < full.stock && full.stock < 1);
  assert.ok(full.stock > full.ground, 'the branches can be loaded while snow lies in patches on the ground');
  assert.equal(full.crowns, 1);
  assert.equal(clearing.crowns, 0);
  assert.equal(clearing.stock, full.stock);
  s.temp.fill(276);
  assert.equal(weather(1).stock, 0, 'melted snow leaves no cap on the branches');
  between.hold(null);
});

test('local change channels follow the displayed blend and keep their signs', () => {
  const s = new Season();
  s.ice = new Float32Array(3); s.temp = new Float32Array([273, 273, 273]);
  s.lossStart = new Float32Array([0]); s.lossEnd = new Float32Array([0.4]);
  s.thawStart = new Float32Array([0.2]); s.thawEnd = new Float32Array([0.6]);
  s.dryChangeStart = new Float32Array([-0.4]); s.dryChangeEnd = new Float32Array([0.4]);
  s.air.litterStart = new Float32Array([0]); s.air.litterEnd = new Float32Array([0.8]);
  const out = new Float32Array(20);
  s.squareNow(out, 0, 0.5, null, null);
  for (const [actual, expected] of Array.from(out.slice(16), (v, i) => [v, [0.2, 0.4, 0, 0.4][i]])) {
    assert.ok(Math.abs(actual - expected) < 1e-6);
  }
});

test('observed shedding survives replacement growth but absent or leafless stands add no litter', () => {
  const grove = shotOf([[5, 1], [2, 1]]);
  assert.equal(crownLoss(grove, 1)[0], 0);
  grove.stood[STOOD.fell] = 0.25;
  grove.stood[STOOD.n + STOOD.fell] = 0.125;
  assert.equal(crownLoss(grove, 1)[0], 0.375);
  assert.equal(crownLoss(null, 1)[0], 0);
});
