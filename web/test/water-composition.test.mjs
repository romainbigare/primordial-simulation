import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';

// The two levels may refer to the same resident plate, or to different plates.
function compose(entries, light, reuse) {
  let flow = [0, 0, 0, 0], rough = [0, 0], readsA = 0, readsB = 0;
  let first;
  for (const [i, entry] of entries.entries()) {
    if (entry.layer < 0 || entry.weight <= 0) continue;
    let sample;
    if (reuse && i > 0 && entries[0].weight > 0 && entry.k === entries[0].k && entry.layer === entries[0].layer) {
      sample = first;
    } else {
      readsA++;
      sample = entry.sample;
      if (light && sample.flow[0] > 0) readsB++;
    }
    if (i === 0) first = sample;
    if (sample.flow[0] > 0) {
      flow = flow.map((v, n) => Math.fround(v + Math.fround(entry.weight * sample.flow[n])));
      if (light) rough = rough.map((v, n) => Math.fround(v + Math.fround(entry.weight * sample.rough[n])));
    }
  }
  return { flow, rough, readsA, readsB };
}

test('water inputs survive disabled light and reuse only the same layer and point', () => {
  const wet = { flow: [0.4, 0.3, 0.1, 0.2], rough: [0.15, 0.25] };
  const other = { flow: [0.8, 0.2, 0.4, 0.6], rough: [0.7, 0.1] };
  const dry = { flow: [0, 0, 0, 0], rough: [0, 0] };
  const first = { k: 2, layer: 3, weight: 0.37, sample: wet };
  for (const [second, reads] of [
    [{ k: 2, layer: 3, sample: wet }, [1, 1]],
    [{ k: 2, layer: 4, sample: other }, [2, 2]],
    [{ k: 3, layer: 3, sample: other }, [2, 2]],
    [{ k: 3, layer: 4, sample: dry }, [2, 1]],
    [{ k: 3, layer: -1, sample: dry }, [1, 1]],
  ]) {
    const entries = [first, { ...second, weight: 0.63 }];
    const before = compose(entries, true, false);
    const after = compose(entries, true, true);
    assert.deepEqual([after.flow, after.rough], [before.flow, before.rough]);
    assert.deepEqual([after.readsA, after.readsB], reads);
    const disabled = compose(entries, false, true);
    assert.deepEqual(disabled.flow, before.flow);
    assert.equal(disabled.readsB, 0);
  }
  const endpoint = [{ ...first, weight: 0 }, { ...first, weight: 1 }];
  assert.deepEqual(compose(endpoint, true, true), compose(endpoint, true, false));
});

test('the water coverage read is independent of the moving-light gate', () => {
  const shader = readFileSync(new URL('../shaders/plates.wgsl', import.meta.url), 'utf8');
  const water = shader.slice(shader.indexOf('    let layer = chain_water(v, i);'), shader.indexOf('    var sample_canopy = first_canopy;'));
  assert.match(water, /if \(layer >= 0\.0 && surface_info\.x > 0\.0 && w > 0\.0\)/);
  assert.match(water, /if \(moving_water && a\.x > 0\.0\)\s*\{\s*b = textureSampleLevel\(motion_b/);
  assert.match(water, /flow \+= w \* a;/);
  assert.match(shader, /let land = 1\.0 - ease\(0\.02, 0\.2, flow\.x\);/);
});
