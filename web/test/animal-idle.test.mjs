// The animals' store while no animal is in view (web/src/animal-store.ts `step`): no pack is asked for and the array is not made, before the first animal and after the last has been gone
// for a while. Run after `npx tsc -p .`: `node --test test/animal-idle.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain, ANIMALS } from './kit.mjs';

/** The store on a fake card and a fake clock; `fetched`: the files asked for, `made`: the textures made, `dropped`: those dropped. */
function storeOf() {
  const fetched = [], made = [], dropped = [], clock = { now: 0 }, performance = { now: () => clock.now };
  const gpu = { texture: (name, w, h, format, layers = 1, levels = 1) => { made.push(layers > 2 ? 'array' : name); return { name, w, h, format, layers, levels }; }, drop: t => dropped.push(t.name), writeBox() {}, write() {} };
  const fetch = file => { fetched.push(file); return new Promise(() => {}); };
  const { AnimalStore } = new Function('ANIMALS', 'TOUCH_SCREEN', 'ANIMAL_LOOKUP_ACROSS', 'performance', 'fetch', `${['animal-plan', 'animal-shelves', 'animal-lookup', 'animal-packs', 'animal-store', 'trace'].map(plain).join('\n')}\nreturn { AnimalStore };`)(ANIMALS, true, 64, performance, fetch);
  const store = new AnimalStore(() => {});
  store.world(ANIMALS.entries.slice(0, ANIMALS.animal_count).map((_, i) => i));
  /** One frame of the live layer, then the job of the card as the map runs it: all that waits is sent. */
  const frame = (sees = false) => {
    if (sees) store.seen(0, 1, false, 0.05);
    store.step(gpu);
    let sent = 0;
    while (store.waiting()) { const bytes = store.upload(gpu, Infinity); sent += bytes; if (bytes === 0) break; }
    return sent;
  };
  return { store, clock, fetched, made, dropped, frame };
}
const MINUTE = 60000;

test('before any animal has been in view no pack is asked for, however long the frames go on', () => {
  const { clock, fetched, made, frame } = storeOf();
  frame();
  const first = made.length;
  for (let i = 0; i < 100; i++) { clock.now += 10 * MINUTE / 100; frame(); }
  assert.deepEqual(fetched, []);
  assert.equal(made.length, first);
  assert.ok(!made.includes('array'), 'the array is not made');
});

test('an animal in view asks for packs, and once none has been in view for long they are let go and nothing is asked for again', () => {
  const { store, clock, fetched, made, dropped, frame } = storeOf();
  frame(true);
  assert.ok(fetched.length > 0);
  for (let i = 0; i < 20; i++) { clock.now += 10; frame(); }
  clock.now += 2 * MINUTE;
  frame();
  const asked = fetched.length, madeThen = made.length;
  assert.equal(store.coming(), false);
  for (let i = 0; i < 100; i++) { clock.now += 1000; frame(); }
  assert.equal(fetched.length, asked);
  assert.equal(made.length, madeThen);
  assert.equal(dropped.length, 0);
});
