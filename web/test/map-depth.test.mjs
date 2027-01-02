// The tree depth of the map's live layers, composed only for those prepared to read it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P } from './plate-kit.mjs';
import { plain, UNRECORDED } from './kit.mjs';

const { BIND, Flames, PlateCompose, LivePass, composeScreen } = new Function(
  'sharedSlot', 'contributingSlots', 'openSea', 'squaresOf', 'half', 'notMade', 'drawCells', 'freshSlot', 'levelAt', 'strays', 'spend', 'BOOK', 'between', 'inFrame',
  `${['layout', 'plate-choice', 'gpu-noise', 'plate-compose', 'live-lod', 'live-time', 'live-view', 'pace', 'frame-budget', 'live-pass', 'soft-target', 'flames', 'map-compose'].map(plain).join('\n')}
   return { BIND, Flames, PlateCompose, LivePass, composeScreen };`
)(
  P.sharedSlot, P.contributingSlots, () => [0, 0, 0], () => 1, v => v, (gpu, names) => names.filter(name => !gpu.ready(name)),
  (_g, field, slotOf) => field.cells.map(c => ({ ...c, chain: c.chain.map(l => ({ ...l, slot: slotOf(l.at) })) })),
  () => 2, () => 0, () => 0, () => {}, {}, { now: () => ({ ms: 5 }), ground: () => null }, UNRECORDED.inFrame,
);

test('compose tree depth only for a prepared draw, from the version with the greater share in a fade', () => {
  const passes = [], draws = [], depthSlots = [];
  let open = false, prepares = 0, fireReady = false;
  const gpu = {
    draws: 0, warmCanvas() {}, ready: name => !name.startsWith('fire_') || fireReady,
    texture: (label, w, h) => ({ label, w, h }),
    write: (texture, data) => { if (texture.label === 'plate tree cells') texture.slot = data[12]; },
    pass(target) {
      assert.equal(open, false, 'the depth pass ends before the live pass opens');
      open = true;
      passes.push(target?.label);
      return {
        draw(name, draw) {
          gpu.draws++;
          draws.push(name);
          if (name === 'plate_trees') depthSlots.push(draw.binds[BIND.plateCells].slot);
          if (name === 'fire_flames') assert.equal(draw.binds[BIND.treesTex].label, 'plate trees');
        },
        end() { open = false; },
      };
    },
  };
  const link = { slot: 1, k: 0, at: { x: 0, y: 0, depth: 0 } };
  const cell = { at: link.at, copy: 0, lx: 1, ly: 1, top: 0, bottom: 0, zoom: 0, chain: Array(6).fill(link) };
  const field = { cells: [cell], lattice: { cols: 1, rows: 1, n: 0, levels: new Float32Array(1), stamp: 1 } };
  const sc = { cam: { s: 8, ox: 0, oy: 0 }, w: 8, h: 8, dpr: 1, copies: [0] };
  const fire = { all: [0, 0, 1, 1], boxes() { const some = this.all ? [this.all] : []; return { ground: some, flames: some, smoke: this.all }; }, prepare() { prepares++; }, binds: () => ({}) };
  const flames = new Flames(fire, () => ({}));
  flames.land = { lawBinds: () => ({}) };
  const live = new LivePass();
  live.layers = [flames];
  let share = 0;
  const st = {
    w: 1, h: 1, cellM: 1, look: {}, composed: 0, sharp: { field }, live,
    terrain: { mesh: () => null, shown: null },
    compose: new PlateCompose({ meta: {}, map: {} }),
    versions: { shown: { cover: 1 }, pending: { cover: 2 }, fading: () => share > 0, faded: () => share, half: () => 0.5 },
    store: { best: () => 1 },
    beat: { visible: new Set() },
    arrays: { water: slot => slot, canopy: {}, colour: {}, snow: {}, trees: {}, treeCells: x => x, touch() {} },
    season: { binds: () => ({}) },
  };
  const composed = (fade, expected, slots) => {
    share = fade;
    passes.length = draws.length = depthSlots.length = prepares = 0;
    composeScreen(st, gpu, { map: { w: 1, h: 1 } }, sc);
    assert.equal(prepares, 1);
    assert.deepEqual(draws, expected);
    assert.deepEqual(depthSlots, slots);
    assert.equal(passes.filter(p => p === 'plate trees').length, slots.length);
  };
  composeScreen(st, gpu, { map: { w: 1, h: 1 } }, sc); // Make the colour pass's lookup surfaces.
  composed(0, ['plates'], []);
  assert.deepEqual(live.waiting, ['fire_ground', 'fire_flames', 'fire_smoke'], 'an unready effect waits without asking for depth');
  fireReady = true;
  composed(0, ['fire_smoke', 'plates', 'plate_trees', 'fire_ground', 'soft', 'fire_flames'], [1]);
  composed(0.25, ['fire_smoke', 'plates', 'plates', 'plate_trees', 'fire_ground', 'soft', 'fire_flames'], [1]);
  assert.deepEqual([...st.beat.visible], [1, 2], 'both versions contribute water during a fade');
  composed(0.5, ['fire_smoke', 'plates', 'plates', 'plate_trees', 'fire_ground', 'soft', 'fire_flames'], [2]);
  fire.all = null;
  composed(0.5, ['plates', 'plates'], []);
  fire.all = [0, 0, 1, 1];
  sc.cam.ox = -sc.w;
  composed(0.75, ['plates', 'plates'], []);
});
