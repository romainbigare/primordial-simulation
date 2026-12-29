// Every declared people pack has a valid table and costs matching its cells.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const ANIMALS = JSON.parse(readFileSync(new URL('../textures/animals.json', import.meta.url), 'utf8'));

function header(data) {
  for (let at = 8; at < data.length; at += 12 + data.readUInt32BE(at)) {
    if (data.toString('ascii', at + 4, at + 8) === 'anBx') return data.subarray(at + 8, at + 8 + data.readUInt32BE(at));
  }
  throw new Error('missing pack table');
}

test('people and parts have complete aligned packs for every declared size', () => {
  const entries = ANIMALS.entries.slice(ANIMALS.animal_count);
  const expected = ['woman', 'man', 'child'].flatMap(person => ['', '-carry', '-sit', '-talk', '-lift', '-strike', '-ride', '-lie'].map(act => `human-${person}${act}`));
  expected.push('human-wall', 'human-roof', 'human-pile', 'human-path');
  assert.deepEqual(entries.map(e => e.name), expected);
  let first = ANIMALS.entries.slice(0, ANIMALS.animal_count).reduce((n, e) => n + e.cells, 0);
  for (const entry of entries) {
    assert.equal(entry.first, first); first += entry.cells;
    assert.deepEqual(entry.sizes, [48, 96, 192]);
    for (let k = 0; k < entry.sizes.length; k++) {
      const file = new URL(`../textures/animals/${entry.name}-base-${entry.sizes[k]}.png`, import.meta.url);
      const data = readFileSync(file), table = header(data), frame = table.readUInt16LE(0), count = table.readUInt16LE(2);
      assert.equal(count, entry.cells, entry.name);
      let area = 0, edge = 0;
      for (let i = 0; i < count; i++) {
        const at = 4 + 12 * i, x = table.readUInt16LE(at), y = table.readUInt16LE(at+2), w = table.readUInt16LE(at+4), h = table.readUInt16LE(at+6), loX = table.readInt16LE(at+8), loY = table.readInt16LE(at+10);
        assert.ok(w > 0 && h > 0 && [x,y,w,h,loX,loY].every(v => v % 4 === 0), entry.name);
        assert.ok(loX >= 0 && loY >= 0 && loX+w <= frame && loY+h <= frame, entry.name);
        assert.ok(x+w <= data.readUInt32BE(16) && y+h <= data.readUInt32BE(20), entry.name);
        area += w*h; edge += w+h;
      }
      assert.deepEqual(entry.cost.base[k], [area, edge, count], entry.name);
    }
  }
});

test('the human icon follows the unchanged animal icon cells', () => {
  const image = readFileSync(new URL('../textures/animal-icons.png', import.meta.url));
  assert.equal(ANIMALS.icon_count, ANIMALS.animal_count + 1);
  assert.equal(ANIMALS.entries[ANIMALS.animal_count].name, 'human-woman');
  assert.equal(image.readUInt32BE(16), 96 * ANIMALS.icon_count);
  assert.equal(image.readUInt32BE(20), 96);
});
