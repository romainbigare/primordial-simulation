// The flows and the flood follow the core's frames (web/src/land-flows.ts): made only where a frame says something
// changed, they are the same as made whole, and a frame turns the latest into the frame before everywhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const files = ['layout', 'canopy', 'between', 'land-grid', 'land-plumes', 'land-frames', 'land-near', 'flood-state', 'land-flows'];
const { LandFlows, half, unhalf, POND_STEPS } = new Function(`const BOOK = { month: {} }, timed = (_name, f) => f();\n${files.map(plain).join('\n')}\nreturn { LandFlows, half, unhalf, POND_STEPS };`)();

const ACROSS = 96, DOWN = 80, N = ACROSS * DOWN, REACH = POND_STEPS + 1;
const LAWS = { channel_width: 7.2, channel_width_exp: 0.5, flood: 5 };

/** A card that holds what is sent to it. */
const card = () => ({
  texture: (_label, w, h) => ({ w, held: new Uint16Array(4 * w * h) }),
  write(t, data) { t.held.set(data); },
  writeBox(t, data, [x, y, w, h]) { for (let r = y; r < y + h; r++) t.held.set(data.subarray(4 * (r * t.w + x), 4 * (r * t.w + x + w)), 4 * (r * t.w + x)); },
  drop() {},
});

let seed = 1;
const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const sample = () => Math.floor(rand() * N);
const listOf = (n, f) => Array.from({ length: n }, f);

/** The discharge `was` with `n` samples about one place changed (all of them: null). */
function discharge(was, n) {
  const d = was ? was.slice() : new Uint16Array(2 * N), at = sample();
  for (let i = 0; i < (was ? n : N); i++) {
    const k = was ? (at + i * (ACROSS + 1)) % N : i;
    d[2 * k] = half(Math.exp(8 * rand() - 4)); d[2 * k + 1] = half(50 * rand());
  }
  return d;
}

/** The plumes' bytes of `list` ([sample, kg/s]). */
function plumes(list) {
  const b = new Uint8Array(8 * list.length), v = new DataView(b.buffer);
  list.forEach(([k, kg], i) => { v.setUint32(8 * i, k, true); v.setFloat32(8 * i + 4, kg, true); });
  return b;
}

/** A laid flood's bytes (wasm/src/frames.rs `flood`): its samples and swollen channels, no silt, no log. */
function flood(samples, channels) {
  const b = new Uint8Array(16 + 20 * samples.length + 12 * channels.length), v = new DataView(b.buffer);
  v.setUint32(0, samples.length, true);
  let at = 4;
  for (const k of samples) { v.setUint32(at, k, true); [rand(), rand(), 2 * rand(), rand()].forEach((x, i) => v.setFloat32(at + 4 + 4 * i, x, true)); at += 20; }
  v.setUint32(at, channels.length, true);
  channels.forEach(k => { at += 4; v.setUint32(at, k, true); v.setFloat32(at + 4, 30 * rand(), true); v.setFloat32(at + 8, 100 * rand(), true); at += 8; });
  return b;
}

test('flows made where the frames changed are those made whole, and a frame brings the latest down', () => {
  const make = () => ({ f: new LandFlows({ across: ACROSS, down: DOWN }, LAWS, 125), gpu: card() });
  const parts = make(), whole = make();
  const mouths = listOf(20, () => [sample(), 5 * rand()]);
  let dis = discharge(null), laid = flood(listOf(30, sample), listOf(5, sample));
  const month = () => { const d = dis = discharge(null), p = plumes(mouths), b = laid; return f => { f.setDischarge(d.slice()); f.turn(true); f.plumesIn(p); f.floodIn(b); }; };
  const edit = n => { const d = dis = discharge(dis, n); return f => { f.setDischarge(d.slice()); f.turn(false); }; };
  const preview = () => {
    const window = [20, 30, 9, 7], dh = Float32Array.from({ length: 63 }, () => rand() - 0.5);
    return f => f.preview({ window, part: false, dh }, window);
  };
  const course = () => {
    const swollen = listOf(12, () => ({ k: sample(), width: 40 * rand(), load: 80 * rand() })), marked = listOf(40, sample);
    return f => f.courseOn({ swollen, marked });
  };
  const flooded = () => { laid = flood(listOf(30, sample), listOf(5, sample)); const b = laid; return f => { f.turn(false); f.floodIn(b); }; };
  const morePlumes = () => { mouths[3] = [sample(), 40]; mouths.pop(); const p = plumes(mouths); return f => f.plumesIn(p); };
  // Each step, what it does, and whether the textures are read after it.
  const steps = [
    [month(), true], [edit(30), true], [preview(), true], [edit(4), true], [edit(1), false], [course(), true], [course(), true],
    [morePlumes(), true], [flooded(), true], [f => f.courseOn(null), true], [month(), true], [edit(200), true],
    [f => f.clearMoved(), true], [preview(), false], [edit(3), true],
  ];
  let turned = false;
  steps.forEach(([act, read], step) => {
    let turns = false;
    const turn = parts.f.turn.bind(parts.f);
    parts.f.turn = s => { turns = true; turn(s); };
    act(parts.f); act(whole.f);
    parts.f.turn = turn;
    turned ||= turns;
    if (!read) return;
    // (The whole one makes every sample anew.)
    whole.f.flows.due.addAll(); whole.f.floods.due.addAll();
    const latest = ['flows', 'floods'].map(k => parts.f[k].data.slice(0, 4 * N));
    const a = parts.f.textures(parts.gpu), b = whole.f.textures(whole.gpu);
    for (const k of ['flows', 'floods']) {
      assert.deepEqual(a[k].held, b[k].held, `${k} on the card after step ${step}`);
      assert.deepEqual(a[k].held, parts.f[k].data, `the card holds the ${k} after step ${step}`);
    }
    if (turned && step) ['flows', 'floods'].forEach((k, i) => assert.deepEqual(a[k].held.slice(4 * N), latest[i], `the frame before of the ${k} is the latest as it was, step ${step}`));
    turned = false;
    // The most about each sample and in all are those of the card's two frames.
    const own = Array.from({ length: N }, (_, k) => Math.max(unhalf(a.flows.held[4 * k]), unhalf(a.flows.held[4 * (N + k)])));
    for (let k = 0; k < N; k++) {
      const x = k % ACROSS, y = Math.floor(k / ACROSS);
      let most = 0;
      for (let r = Math.max(y - REACH, 0); r <= Math.min(y + REACH, DOWN - 1); r++) for (let c = Math.max(x - REACH, 0); c <= Math.min(x + REACH, ACROSS - 1); c++) most = Math.max(most, own[r * ACROSS + c]);
      assert.equal(parts.f.dischargeNear(k), most, `near ${k} after step ${step}`);
    }
    assert.equal(parts.f.dischargeMost, own.reduce((m, q) => Math.max(m, q), 0), `the most after step ${step}`);
    assert.equal(parts.f.flooded, whole.f.flooded);
    assert.equal(parts.f.flooded, a.floods.held.some(v => v !== 0));
  });
});
