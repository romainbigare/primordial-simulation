// The ground's pages and which tiles are kept (web/src/ground-page.ts `Pages`, ground-keep.ts). Run after `npx tsc -p .`:
// `node --test test/ground-keep.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const G = new Function(`${['ground-types', 'ground-page', 'ground-keep'].map(plain).join('\n')}\nreturn { changedGround, Pages, pinKeys, oldestUnpinned, fitting, keyOf, MOST_TILES };`)();
// A map of 32 squares across at square depth 0: a tile of depth 3 spans 32 squares, of depth 5 spans 8.
const META = { size: 256, gutter: 1, depths: [3, 5] }, MAP = { w: 32, h: 32, cell_m: 1, square_depth: 0 };
const tile = (depth, x, y, layer, asked = 0) => ({ depth, x, y, layer, asked, gen: 0, version: 0, lie: null });
const keptOf = tiles => new Map(tiles.map(t => [G.keyOf(t.depth, t.x, t.y), t]));
/** The layer a page shows for the tile of the page's depth at (x, y): its window, else the coarsest. */
const shown = (p, x, y) => {
  const [x0, y0, w, h] = p.window, up = p.depth - p.d0;
  const at = x >= x0 && y >= y0 && x < x0 + w && y < y0 + h ? (1 + y - y0) * p.across + x - x0 : (1 + h + (y >> up)) * p.across + (x >> up);
  return p.data[4 * at];
};

test('a page holds the window of tiles under its rectangle, each by the finest tile kept that holds it', () => {
  const kept = keptOf([tile(3, 0, 0, 0), tile(4, 1, 0, 1), tile(5, 3, 0, 2)]);
  const p = new G.Pages(META, MAP, kept, () => true).for(5, [20, 0, 30, 6], 0);
  assert.deepEqual(p.window, [2, 0, 2, 1]);
  assert.equal(shown(p, 2, 0), 1, 'the tile of depth 5 at column 2 lies in the tile of depth 4 at column 1');
  assert.equal(shown(p, 3, 0), 2, 'its own tile, kept');
  assert.equal(shown(p, 0, 3), 0, 'outside the window: the coarsest');
});

test('a page of the same tiles is the same page, and a change of the tiles that leaves it the same keeps it', () => {
  const kept = keptOf([tile(3, 0, 0, 0)]);
  const pages = new G.Pages(META, MAP, kept, () => true), first = pages.for(5, [0, 0, 8, 8], 0);
  assert.equal(pages.for(5, [0, 0, 8, 8], 0), first);
  kept.set(G.keyOf(5, 3, 3), tile(5, 3, 3, 1));
  assert.equal(pages.for(5, [0, 0, 8, 8], 1), first, 'a tile far from the window changes nothing in it');
  kept.set(G.keyOf(5, 0, 0), tile(5, 0, 0, 2));
  const next = pages.for(5, [0, 0, 8, 8], 2);
  assert.notEqual(next, first);
  assert.equal(shown(next, 0, 0), 2);
});

test('pages for two rectangles differ, and each is read for its own', () => {
  const kept = keptOf([tile(3, 0, 0, 0), tile(5, 0, 0, 1), tile(5, 3, 3, 2)]);
  const pages = new G.Pages(META, MAP, kept, () => true), a = pages.for(5, [0, 0, 8, 8], 0), b = pages.for(5, [24, 24, 32, 32], 0);
  assert.equal(shown(a, 0, 0), 1);
  assert.equal(shown(b, 3, 3), 2);
  assert.equal(shown(a, 3, 3), 0, 'not in the first window: the coarsest');
});

test('a wanted tile, and the ancestor that stands in for it, are never let go; the coarsest never', () => {
  const kept = keptOf([tile(3, 0, 0, 0, 1), tile(4, 0, 0, 1, 1), tile(5, 0, 0, 2, 1), tile(5, 1, 0, 3, 1), tile(5, 3, 3, 4, 2)]);
  const pinned = G.pinKeys(META, kept, [{ depth: 5, x: 0, y: 0 }, { depth: 5, x: 1, y: 1 }], 9);
  assert.deepEqual([...pinned].sort(), [G.keyOf(4, 0, 0), G.keyOf(5, 0, 0)].sort(), 'the tile kept, and the ancestor of the one not kept');
  assert.equal(kept.get(G.keyOf(5, 0, 0)).asked, 9);
  assert.equal(kept.get(G.keyOf(4, 0, 0)).asked, 9);
  // Taking the oldest again and again lets go of everything but the pinned and the coarsest.
  const gone = [];
  for (let k = G.oldestUnpinned(META, kept, pinned, new Set(), 9); k; k = G.oldestUnpinned(META, kept, pinned, new Set(), 9)) { gone.push(k.layer); kept.delete(G.keyOf(k.depth, k.x, k.y)); }
  assert.deepEqual(gone.sort(), [3, 4]);
  assert.ok(kept.has(G.keyOf(3, 0, 0)) && kept.has(G.keyOf(4, 0, 0)) && kept.has(G.keyOf(5, 0, 0)));
});

test('of the tiles not pinned, the one asked for least lately goes first', () => {
  const kept = keptOf([tile(4, 0, 0, 0, 5), tile(4, 1, 0, 1, 2), tile(4, 0, 1, 2, 7)]);
  assert.equal(G.oldestUnpinned(META, kept, new Set(), new Set(), 7).layer, 1);
  assert.equal(G.oldestUnpinned(META, kept, new Set([G.keyOf(4, 1, 0)]), new Set(), 7).layer, 0);
});

test('recent valid coarse inputs have a bounded preference under eviction pressure', () => {
  const inputs = [tile(4, 0, 0, 0, 8), tile(5, 0, 0, 1, 9), tile(6, 0, 0, 2, 9), tile(6, 1, 0, 3, 10), tile(6, 2, 0, 4, 11)];
  const evict = prefer => {
    const kept = keptOf(inputs);
    for (let i = 0; i < 3; i++) {
      const victim = prefer ? G.oldestUnpinned(META, kept, new Set(), new Set(), 11) : [...kept.values()].reduce((a, b) => a.asked <= b.asked ? a : b);
      kept.delete(G.keyOf(victim.depth, victim.x, victim.y));
    }
    return [...kept.values()].filter(t => t.depth <= 5).length;
  };
  assert.equal(evict(false), 0);
  assert.equal(evict(true), 2);
  const old = keptOf([tile(4, 0, 0, 0, 1), tile(6, 0, 0, 1, 2)]);
  assert.equal(G.oldestUnpinned(META, old, new Set(), new Set(), 11).layer, 0);
});

test('stale tiles go first without evicting pins or reserving coarse tiles', () => {
  const kept = keptOf([tile(3, 0, 0, 0, 0), tile(4, 0, 0, 1, 9), tile(5, 0, 0, 2, 10), tile(6, 0, 0, 3, 1)]);
  const pinned = new Set([G.keyOf(4, 0, 0)]), stale = new Set([G.keyOf(4, 0, 0), G.keyOf(5, 0, 0)]);
  assert.equal(G.oldestUnpinned(META, kept, pinned, stale, 10).layer, 2);
  kept.delete(G.keyOf(5, 0, 0));
  assert.equal(G.oldestUnpinned(META, kept, pinned, stale, 10).layer, 3);
  kept.delete(G.keyOf(6, 0, 0));
  assert.equal(G.oldestUnpinned(META, kept, pinned, stale, 10), null);
  pinned.clear();
  stale.clear();
  assert.equal(G.oldestUnpinned(META, kept, pinned, stale, 10).layer, 1);
});

test('a page names only the tiles that may be read: a tile that may not is looked past to the one above it', () => {
  const kept = keptOf([tile(3, 0, 0, 0), tile(4, 1, 0, 1), tile(5, 3, 0, 2)]);
  const p = new G.Pages(META, MAP, kept, k => k.layer !== 2).for(5, [20, 0, 30, 6], 0);
  assert.equal(shown(p, 3, 0), 1, 'its own tile is not on the card: the tile above it');
});

test('a demand is cut to the tiles the card holds beside the coarsest, in the order of need, so the first in need can always be made', () => {
  const many = Array.from({ length: 3 * G.MOST_TILES }, (_, i) => ({ depth: 5, x: i % 4, y: i >> 2 }));
  const fit = G.fitting(META, MAP, many);
  assert.deepEqual(fit, many.slice(0, G.MOST_TILES - 1), 'one tile of the coarsest depth is never let go');
  assert.deepEqual(G.fitting(META, MAP, many.slice(0, 5)), many.slice(0, 5));
});

test('a changed root only invalidates the finer terrain that reads the changed squares', () => {
  const squares = new Uint8Array(MAP.w * MAP.h);
  squares[9 * MAP.w + 6] = 1;
  const affected = G.changedGround(META, MAP, squares);
  assert.ok(affected(tile(3, 0, 0)));
  assert.ok(affected(tile(5, 0, 1)));
  assert.equal(affected(tile(5, 1, 1)), false);
});
