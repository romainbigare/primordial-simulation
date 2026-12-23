// The one picture on the screen (web/src/map-season.ts): which version begins next, what a pending version must hold before it fades in, and that a season is
// never held back by the catch-ups of the ground. Run after `npx tsc -p .`: `node --test test/map-season.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, fieldOf, pathsOf, screenOf, worldOf } from './plate-kit.mjs';
import { plain } from './kit.mjs';

const between = { epoch: 0, plate: fireMs => ({ share: 1, flowShare: 1, fireMs }) };
const V = new Function('between', `${plain('map-version')}\nreturn { Versions, SEASON_FADE_MS, BOX_FADE_MS };`)(between);
const key = p => P.keyOf(p.depth, p.x, p.y);
const g = worldOf(32), S = 400, sc = screenOf(10, 10, S), lv = P.levelsAt(g, S * 2);

test('a season goes before the places that changed, a look before both, and nothing begins while one is pending', () => {
  const on = over => P.dueNext({ current: true, lookChanged: false, pending: false, seasonDue: false, turn: true, places: false, ...over });
  assert.equal(on({}), null);
  assert.equal(on({ places: true }), 'place');
  assert.equal(on({ places: true, seasonDue: true }), 'season');
  assert.equal(on({ seasonDue: true, lookChanged: true }), 'look');
  assert.equal(on({ pending: true, seasonDue: true, places: true }), null);
  assert.equal(on({ pending: true, lookChanged: true }), 'look', 'a look the player asked for is drawn in place of the version pending');
  assert.equal(P.dueNext({ current: false, lookChanged: false, pending: false, seasonDue: false, turn: false, places: false }), 'season');
});

test('a season due with no version pending wants a frame: refresh runs only in a frame, so a quiet screen would stay a season behind', () => {
  assert.equal(P.versionWantsFrame({ pending: false, fading: false, due: true }), true);
  assert.equal(P.versionWantsFrame({ pending: false, fading: false, due: false }), false, 'a settled screen wants none');
  assert.equal(P.versionWantsFrame({ pending: true, fading: false, due: false }), true);
  assert.equal(P.versionWantsFrame({ pending: false, fading: true, due: false }), true);
});

/** Frames a second, frames a season (every 30 s: three months of 10 s), frames the card takes to draw what a version needs, and frames between two catch-ups (4 a second). */
const FPS = 60, SEASON = 30 * FPS, DRAW = 40, SWEEP = 15;

test('catch-ups at four a second never hold a season back: the screen is at most one season behind at rest, and the season shows within the draw, the fade and one catch-up', () => {
  const v = new V.Versions();
  let arrived = 0, epochFor = 0, shownEpoch = 0, lag = 0, swept = false, behind = 0, drawn = 0, fade = null, begun = [];
  v.begin(0, 'day', 0, 1, 1, null, null, V.SEASON_FADE_MS); v.commit(0);
  for (let f = 1; f <= 20 * SEASON; f++) {
    if (f % SEASON === 0) { arrived++; between.epoch = arrived; }
    if (f % SWEEP === 0) swept = true;
    const now = f * (1000 / FPS), pending = v.pending !== null;
    const due = P.dueNext({ current: true, lookChanged: false, pending, seasonDue: epochFor !== arrived, turn: true, places: swept });
    if (due === 'season') { v.begin(arrived, 'day', 0, 1, 1, null, null, V.SEASON_FADE_MS); epochFor = arrived; drawn = 0; begun.push(f); }
    else if (due === 'place') { v.begin(shownEpoch, 'day', 0, 1, 1, null, [[0, 0, 1, 1]], V.BOX_FADE_MS); swept = false; drawn = 0; }
    if (v.pending) {
      drawn++;
      if (!v.fading() && drawn >= DRAW) v.commit(now);
      if (v.fading() && v.endFade(now)) shownEpoch = v.shown.epoch;
      if (!v.pending && v.shown.epoch > shownEpoch) shownEpoch = v.shown.epoch;
    }
    shownEpoch = v.shown.epoch;
    behind = arrived - shownEpoch;
    lag = Math.max(lag, behind);
  }
  assert.ok(begun.length >= 18, `seasons began: ${begun.length}`);
  assert.ok(lag <= 1, `the screen was ${lag} seasons behind`);
});

test('what the pending version must hold (its mirror): the plates the screen composes from now and the roots,', () => {
  const slotOf = pathsOf(g, sc, lv.fine, () => 1), field = fieldOf(g, sc, slotOf), mirror = P.mirrorOf(g, field);
  assert.equal(P.mirrorOf(g, field), mirror, 'the same field shares its places during planning and polling');
  assert.deepEqual(P.mirrorOf(g, { ...field, cells: [] }), P.rootPlates(g), 'a new field gets its own places');
  const chains = P.drawCells(g, field, slotOf).flatMap(c => c.chain.filter(l => l.at).map(l => l.at));
  assert.ok(chains.length > 0 && chains.every(at => mirror.some(m => key(m) === key(at))), 'every plate of every cell\'s chain is a place of the mirror');
  assert.ok(P.cellsInView(g, sc, lv.fine).every(at => mirror.some(m => key(m) === key(at))), 'so is every cell of the screen');
  assert.ok(P.rootPlates(g).every(at => mirror.some(m => key(m) === key(at))), 'so are the roots');
  assert.equal(new Set(mirror.map(key)).size, mirror.length);
  const held = new Set(mirror.map(key));
  assert.equal(P.mirrorHeld(g, sc, true, mirror, p => held.has(key(p)), () => null), true);
  held.delete(key(mirror[0]));
  assert.equal(P.mirrorHeld(g, sc, true, mirror, p => held.has(key(p)), () => null), false, 'one place missing: it waits');
  assert.equal(P.mirrorHeld(g, sc, false, [], () => false, () => null), false, 'no version shown, nothing drawn');
});

test('the version swapped in alone composes what the screen composed: the chains and the roots give the same chains, and every cell the same source depth', () => {
  for (const mpp of [0.3, 3, 12.2]) {
    const s = 2000 / mpp, sc = screenOf(21.77, 12.9, s, 390, 844, 2), lv = P.levelsAt(g, s * 2), held = pathsOf(g, sc, lv.fine, p => P.keyOf(p.depth, p.x, p.y) + 1);
    const field = fieldOf(g, sc, held), mirror = P.mirrorOf(g, field), have = new Set(mirror.map(key));
    const alone = p => (have.has(key(p)) ? held(p) : null);
    for (const c of field.cells) assert.deepEqual(P.chainOf(g, c, alone).map(l => l.slot), P.chainOf(g, c, held).map(l => l.slot), `${mpp} m/px: a cell's chain of the mirror alone`);
    const depths = new Set(P.choose(g, sc, alone).map(c => c.resident.at.depth));
    assert.deepEqual([...depths], [lv.fine], `${mpp} m/px: every cell reads the depth shown, so neighbours agree`);
    assert.equal(P.cover(g, sc, P.choose(g, sc, alone)).uncoveredPx, 0);
  }
});

test('a version swapped in alone reads every cell as deep as the version shown, also where a cell\'s level is far below its source (a field still coming into focus) and the plates between the window and the roots are not held', () => {
  for (const mpp of [0.03, 0.3, 3]) for (const lag of [0, 3, 8]) {
    const s = 2000 / mpp, sc = screenOf(21.77, 12.9, s, 390, 844, 2), n = P.levelsAt(g, s * 2).fine, d0 = g.meta.depths[0];
    // The plates held right after a swap: the window of every cell and the roots.
    const kept = new Set(P.rootPlates(g).map(key));
    for (const at of P.cellsInView(g, sc, n)) for (const w of P.windowOf(g, at, n)) kept.add(key(w));
    const held = p => (kept.has(key(p)) ? key(p) + 1 : null), whole = fieldOf(g, sc, held);
    const field = { ...whole, cells: whole.cells.map(c => ({ ...c, top: Math.max(c.top - lag, d0) })) };
    assert.ok(lag === 0 || field.cells.every(c => c.top <= c.resident.at.depth - Math.min(lag, c.resident.at.depth - d0)), `${mpp} m/px: every cell reads a level ${lag} below its source`);
    const have = new Set(P.mirrorOf(g, field).map(key)), alone = p => (have.has(key(p)) ? key(p) + 1 : null), shown = P.choose(g, sc, held), next = P.choose(g, sc, alone);
    shown.forEach((c, i) => assert.ok(next[i].resident.at.depth >= c.resident.at.depth, `${mpp} m/px, lag ${lag}: cell ${key(c.at)} reads depth ${next[i].resident.at.depth}, was ${c.resident.at.depth}`));
    for (const c of P.drawCells(g, field, alone)) c.chain.forEach((l, i) => assert.equal(l.at.depth, Math.max(c.top - i, d0), `${mpp} m/px: a chain is made of its own plates, none stood in for another`));
  }
});

test('a zoom out by two depths right after a swap is never bare: the roots and the chains give a source to every cell, soft till the plates above are drawn', () => {
  const s = 2000 / 0.3, sc = screenOf(21.77, 12.9, s, 390, 844, 2), lv = P.levelsAt(g, s * 2), held = pathsOf(g, sc, lv.fine, () => 1);
  const have = new Set(P.mirrorOf(g, fieldOf(g, sc, held)).map(key)), alone = p => (have.has(key(p)) ? held(p) : null);
  const out = screenOf(21.77, 12.9, s / 4, 390, 844, 2), cells = P.choose(g, out, alone);
  assert.equal(P.cover(g, out, cells).uncoveredPx, 0);
  assert.ok(cells.every(c => c.resident.at !== null));
});

test('a screen reads one version: the sources not of it are counted', () => {
  const slotOf = pathsOf(g, sc, lv.fine, p => key(p) + 1), cells = fieldOf(g, sc, slotOf).cells;
  assert.equal(P.strays(g, cells, slotOf, () => false), 0);
  assert.ok(P.strays(g, cells, slotOf, slot => slot === cells[0].resident.slot) >= 1);
});

test('frames that come faster than a version draws never restart the pending one; each landing is followed by a version of the newest frame, which never mixes two frames', () => {
  // A tape played fast: a frame comes every tick (the world's epoch moves, and the fields of the map's squares are those of the frame), a version takes DRAW ticks to draw (a plate a tick, each reading the fields its version holds).
  const v = new V.Versions(), DRAW_TICKS = 7, TICKS = 400;
  let frame = 0, fieldsNow = () => 0, epochFor = 0, drawn = 0, begun = 0, landed = 0;
  const readBy = new Map(), landings = [];
  between.epoch = 0;
  v.begin(0, 'day', 0, 1, 1, fieldsNow, null, 0); v.commit(0); readBy.set(v.shown.id, new Set([0]));
  for (let t = 1; t <= TICKS; t++) {
    frame++; between.epoch = frame; const mine = frame; fieldsNow = () => mine;
    const due = P.dueNext({ current: true, lookChanged: false, pending: v.pending !== null, seasonDue: epochFor !== between.epoch, turn: true, places: false });
    if (due === 'season') { const before = v.pending; assert.equal(before, null, 'a version begins only where none is pending'); v.begin(frame, 'day', 0, 1, 1, fieldsNow, null, V.SEASON_FADE_MS); epochFor = frame; drawn = 0; begun++; readBy.set(v.pending.id, new Set()); }
    if (v.pending) {
      const id = v.pending.id;
      readBy.get(id).add(v.pending.fields()); // a plate of the pending version reads what its version holds, whatever frame came since
      if (++drawn >= DRAW_TICKS && !v.fading()) v.commit(t * 16);
      if (v.fading() && v.endFade(t * 16 + V.SEASON_FADE_MS)) { landed++; landings.push({ id: v.shown.id, frame: v.shown.fields(), at: frame }); }
      if (!v.pending && v.shown.id === id && !landings.some(l => l.id === id)) { landed++; landings.push({ id, frame: v.shown.fields(), at: frame }); }
    }
  }
  assert.ok(begun >= TICKS / (DRAW_TICKS + 3), `versions began: ${begun}`);
  assert.ok(landed >= begun - 1, `every version begun landed but the last: ${landed} of ${begun}`);
  assert.ok([...readBy.values()].every(r => r.size <= 1), 'one version reads one frame');
  const frames = landings.map(l => l.frame);
  assert.deepEqual(frames, [...frames].sort((a, b) => a - b), 'the shown frame only advances');
  assert.ok(landings.every(l => l.at - l.frame <= DRAW_TICKS + 2), 'what lands is at most a draw old when it lands');
  // Each version after a landing is of the newest frame at that moment: the frame it reads is the one that came with its begin.
  assert.ok(new Set(frames).size === frames.length, 'no frame shown twice');
});

test('a fade uses only places available in both versions, including sparse windows', () => {
  const at = { depth: lv.fine, x: 0, y: 0 };
  const window = P.windowOf(g, at, lv.fine), missing = key(window[window.length - 1]);
  const shown = () => 1, pending = p => key(p) === missing ? null : 2;
  const a = P.sharedSlot(shown, pending), b = P.sharedSlot(pending, shown);
  assert.equal(P.sourceOf(g, at, a).at?.depth, P.sourceOf(g, at, b).at?.depth);
  assert.equal(a(window[window.length - 1]), null);
  assert.equal(b(window[window.length - 1]), null);
});

/** The map's clock (map-clock.ts `refresh`) over a map of no card: `view` says what the player looks at. */
function clock() {
  const view = { sharp: true, moving: false }, month = { epoch: 0 }, time = { ms: 0 };
  const { refresh, Versions, MONTH_WAIT_MS } = new Function('between', 'scene', 'screenOf', 'viewSharp', 'performance',
    `${['map-version', 'map-season', 'map-clock'].map(plain).join('\n')}\nreturn { refresh, Versions, MONTH_WAIT_MS };`)(month, { ms: () => 0 }, () => ({}), () => view.sharp, { now: () => time.ms });
  let aside = 0, swept = null, tookOver = 0, gaveBack = 0;
  const st = { grid: {}, cv: { clientWidth: 1, clientHeight: 1 }, drawnDpr: () => 1, month: { running: () => false }, versions: new Versions(), epochFor: -1, look: 'day', lookKey() { return this.look; }, sharp: { moving: () => view.moving },
    store: { dropAside() { aside++; } }, catchup: { tick: () => { const box = swept; swept = null; return box && { boxes: [box], rows: new Uint32Array(0), fadeMs: 220 }; }, whole() { tookOver++; }, giveBack() { gaveBack++; } }, budget: { screenMs: () => 1 }, releaseSquares() {} };
  return { st, view, month, time, MONTH_WAIT_MS, sweep: box => { swept = box; }, dropped: () => aside, waiting: () => ({ tookOver, gaveBack }), run: () => { refresh(st); return st.versions.pending; } };
}

test('a month begins only on a sharp screen: every cell in view at the depth asked and the focus at rest; the first, a look and a change of a place do not wait', () => {
  const m = clock();
  m.view.sharp = false;
  assert.ok(m.run(), 'the first version begins on a screen with nothing drawn');
  m.st.versions.commit(0);
  m.month.epoch = 1;
  assert.equal(m.run(), null, 'soft: the month waits');
  m.view.sharp = true; m.view.moving = true;
  assert.equal(m.run(), null, 'the focus still moves: the month waits');
  m.view.sharp = false; m.view.moving = false;
  m.sweep([0, 0, 1, 1]);
  assert.deepEqual(m.run().boxes, [[0, 0, 1, 1]], 'a changed place begins while the month waits');
  m.st.versions.commit(0); m.st.versions.endFade(Infinity);
  m.st.look = 'layer';
  assert.equal(m.run().look, 'layer', 'a look begins on a soft screen');
  assert.equal(m.run().look, 'layer', 'and is not let go there');
  m.st.versions.commit(0);
  m.view.sharp = true; m.month.epoch = 2;
  assert.equal(m.run().epoch, 2, 'sharp: the month begins');
});

test('a month drawn aside is let go when the view goes soft and begins again, of the latest month, once it is sharp; not once it fades', () => {
  const m = clock();
  m.run(); m.st.versions.commit(0);
  m.month.epoch = 1;
  const first = m.run(), before = m.dropped();
  assert.equal(m.waiting().tookOver, 2, 'a version of the whole map takes over the places that wait');
  m.view.moving = true;
  assert.equal(m.run(), first, 'a moving focus over a sharp view lets nothing go');
  m.view.moving = false; m.view.sharp = false;
  assert.equal(m.run(), null);
  assert.equal(m.dropped(), before + 1, 'its plates aside are given up');
  assert.equal(m.waiting().gaveBack, 1, 'and the places it took over wait again');
  m.month.epoch = 2;
  assert.equal(m.run(), null);
  m.view.sharp = true;
  const again = m.run();
  assert.equal(again.epoch, 2, 'the latest month, the ones between skipped');
  assert.ok(again.id > first.id);
  m.st.versions.commit(0);
  assert.ok(m.st.versions.fading());
  m.view.sharp = false;
  assert.equal(m.run(), again, 'a fade runs on');
});

test('a month waits for the view at most so long: before the limit a soft screen holds it back and lets it go; past it, it begins on a soft screen and stays; a month let go does not start the wait again, a month shown does', () => {
  const m = clock();
  m.run(); m.st.versions.commit(0);
  m.month.epoch = 1;
  assert.ok(m.run(), 'sharp: it begins');
  m.view.sharp = false;
  assert.equal(m.run(), null, 'soft: let go');
  m.month.epoch = 2; m.time.ms = m.MONTH_WAIT_MS;
  assert.equal(m.run(), null, 'soft, at the limit: held back');
  m.view.moving = true; m.time.ms = m.MONTH_WAIT_MS + 1;
  const late = m.run();
  assert.equal(late.epoch, 2, 'past the limit, counted from the first month not shown: it begins, on a soft screen with a moving focus');
  assert.equal(m.run(), late, 'and is not let go');
  m.st.versions.commit(0); m.st.versions.endFade(Infinity);
  m.month.epoch = 3; m.view.moving = false;
  assert.equal(m.run(), null, 'a month was shown: the next one waits for the view again');
});

test('a generation whose version was let go is made anew, though nothing was published since', () => {
  const Generations = new Function(`${plain('generations')}\nreturn Generations;`)(), gens = new Generations(), make = id => ({ id });
  const shown = gens.adopt(make);
  gens.published();
  const let_go = gens.adopt(make);
  gens.release([shown], () => {});
  assert.ok(gens.adopt(make) > let_go, 'not the older one of the version shown');
});

test('the view is sharp where every cell in view has a plate at the depth asked, a stale one too', () => {
  const viewSharp = new Function('cellsInView', 'levelsAt',
    `${plain('map-plan').match(/function viewSharp[\s\S]*?\n}/)[0]}\nreturn viewSharp;`)(() => ['a', 'b'], () => ({ fine: 3 }));
  const kept = new Set(['a', 'b']), st = { store: { best: p => kept.has(p) ? 0 : null, fresh: () => false } }, sc = { cam: { s: 1 }, dpr: 1 };
  assert.equal(viewSharp(st, {}, sc), true);
  kept.delete('b');
  assert.equal(viewSharp(st, {}, sc), false);
});
