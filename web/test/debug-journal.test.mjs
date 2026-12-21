import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';

const source = await readFile(new URL('../src/debug-journal.ts', import.meta.url), 'utf8');
const compiled = await transform(source, { loader: 'ts', format: 'esm' });
const { DebugJournal } = await import(`data:text/javascript;base64,${Buffer.from(compiled.code).toString('base64')}`);
const key = 'emergent-debug-journal-v1';
class Store {
  data = new Map();
  getItem(key) { return this.data.get(key) ?? null; }
  setItem(key, value) { this.data.set(key, String(value)); }
  removeItem(key) { this.data.delete(key); }
}
function stores(session = new Store(), local = new Store()) {
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: session });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: local });
  return { session, local };
}
const denied = { getItem() { throw Error('denied'); }, setItem() { throw Error('denied'); }, removeItem() { throw Error('denied'); } };

test('preserves the first interrupted tail through quick reloads until cleared', () => {
  stores();
  const first = new DebugJournal('a');
  first.record('state', { n: 1 });
  const second = new DebugJournal('b');
  assert.equal(second.previous().build, 'a');
  assert.equal(second.previous().events[0].sample.n, 1);
  second.record('state', { n: 2 });
  second.previous().events[0].sample.n = 999;
  const third = new DebugJournal('c');
  assert.equal(third.previous().events[0].sample.n, 1);
  third.clearPrevious();
  assert.equal(new DebugJournal('d').previous(), null);
});

test('fresh tails separate recordings and retain earlier interrupted evidence', () => {
  stores();
  const first = new DebugJournal('a');
  first.record('depth', { depth: 1 });
  const journal = new DebugJournal('b');
  journal.record('render', { frame: 1 });
  journal.fresh();
  journal.record('start', { frame: 2 });
  journal.record('stop', {});
  journal.fresh();
  assert.equal(new DebugJournal('c').previous().build, 'a');
  journal.record('render', { frame: 3 });
  journal.clearPrevious();
  const recovered = new DebugJournal('d').previous();
  assert.deepEqual(recovered.events.map(e => e.sample), [{ frame: 3 }]);
});

test('pagehide and stop are clean; later events resume recording', () => {
  for (const end of ['pagehide', 'stop']) {
    stores();
    const journal = new DebugJournal('a');
    journal.record('state', {});
    journal.record(end, {});
    assert.equal(new DebugJournal('b').previous(), null);
    const resumed = new DebugJournal('c');
    resumed.record('pagehide', {});
    resumed.record('pageshow', {});
    assert.equal(new DebugJournal('d').previous().events.at(-1).kind, 'pageshow');
  }
});

test('bounds the saved tail and recovers its latest events', () => {
  const { session } = stores();
  const journal = new DebugJournal('a');
  for (let i = 0; i < 1000; i++) journal.record('state', { i, text: 'x'.repeat(900) });
  const bytes = Buffer.byteLength(session.getItem(key), 'utf8');
  const previous = new DebugJournal('b').previous();
  assert.equal(previous.events.length, 32);
  assert.equal(previous.events[0].sample.i, 968);
  assert.equal(previous.events.at(-1).sample.i, 999);
  assert.ok(bytes < 35000, `stored ${bytes} bytes`);
  console.log(`1000 records: ${bytes} UTF-8 bytes, 32 events recovered`);
});

test('handles storage denial, malformed data and unsafe samples', () => {
  const { local } = stores(denied);
  const first = new DebugJournal('a');
  const circular = {}; circular.self = circular;
  first.record('circular', circular);
  first.record('large', { text: 'x'.repeat(2000) });
  assert.deepEqual(new DebugJournal('b').previous().events.map(e => e.sample), [{ omitted: true }, { omitted: true }]);
  local.setItem(key, '{');
  assert.equal(new DebugJournal('c').previous(), null);
  local.setItem(key, 'x'.repeat(150001));
  assert.equal(new DebugJournal('d').previous(), null);
  local.setItem(key, JSON.stringify({ version: 1, previous: {}, active: null }));
  assert.equal(new DebugJournal('e').previous(), null);
  stores(denied, denied);
  const unavailable = new DebugJournal('f');
  assert.doesNotThrow(() => { unavailable.record('state', {}); unavailable.clearPrevious(); });
  assert.equal(unavailable.previous(), null);
});

test('tolerates storage becoming unavailable after initialization', () => {
  const session = new Store();
  stores(session);
  const journal = new DebugJournal('a');
  session.setItem = () => { throw Error('quota'); };
  assert.doesNotThrow(() => { journal.record('state', {}); journal.clearPrevious(); });
});

test('retains independent ordinary and render tails in recording order', () => {
  const { session } = stores();
  const journal = new DebugJournal('a');
  for (let i = 0; i < 40; i++) {
    journal.record('state', { i, text: 'x'.repeat(1000) });
    journal.record('render', { i, text: 'x'.repeat(1000) });
  }
  const raw = session.getItem(key);
  const events = new DebugJournal('b').previous().events;
  assert.equal(events.length, 40);
  assert.deepEqual(events.filter(e => e.kind === 'state').map(e => e.sample.i), Array.from({ length: 32 }, (_, i) => i + 8));
  assert.deepEqual(events.filter(e => e.kind === 'render').map(e => e.sample.i), Array.from({ length: 8 }, (_, i) => i + 32));
  assert.deepEqual(events.slice(-16).map(e => e.kind), Array.from({ length: 16 }, (_, i) => i % 2 ? 'render' : 'state'));
  console.log(`bounded mixed tail: ${raw.length} JSON characters, ${Buffer.byteLength(raw)} UTF-8 bytes, 40 events`);
});

test('rejects stored tails exceeding either event limit', () => {
  const { session } = stores();
  const event = kind => ({ time: 1, kind, sample: {} });
  for (const events of [Array.from({ length: 9 }, () => event('render')), Array.from({ length: 33 }, () => event('state'))]) {
    session.setItem(key, JSON.stringify({ version: 1, previous: null, active: { build: 'a', events } }));
    assert.equal(new DebugJournal('b').previous(), null);
  }
});

test('unsafe render samples stay bounded without displacing ordinary history', () => {
  stores();
  const journal = new DebugJournal('a');
  for (let i = 0; i < 32; i++) journal.record('state', { i });
  const circular = {}; circular.self = circular;
  for (let i = 0; i < 20; i++) journal.record('render', i % 2 ? circular : { text: 'x'.repeat(2000) });
  const events = new DebugJournal('b').previous().events;
  assert.deepEqual(events.filter(e => e.kind === 'state').map(e => e.sample.i), Array.from({ length: 32 }, (_, i) => i));
  assert.deepEqual(events.filter(e => e.kind === 'render').map(e => e.sample), Array.from({ length: 8 }, () => ({ omitted: true })));
});

test('invalid samples do not evict a full tail and invalid endings remain clean', () => {
  for (const end of ['pagehide', 'stop']) {
    stores();
    const journal = new DebugJournal('a');
    for (let i = 0; i < 32; i++) journal.record('state', { i });
    for (let i = 0; i < 8; i++) journal.record('render', { i });
    journal.record('render', { text: 'x'.repeat(2000) });
    journal.record('state', { text: 'x'.repeat(2000) });
    const events = JSON.parse(globalThis.sessionStorage.getItem(key)).active.events;
    assert.deepEqual(events.filter(e => e.kind === 'state').map(e => e.sample.i), Array.from({ length: 32 }, (_, i) => i));
    assert.deepEqual(events.filter(e => e.kind === 'render').map(e => e.sample.i), Array.from({ length: 8 }, (_, i) => i));
    journal.record(end, { text: 'x'.repeat(2000) });
    assert.equal(new DebugJournal('b').previous(), null);
    journal.record('pageshow', {});
    assert.equal(new DebugJournal('c').previous().events.at(-1).kind, 'pageshow');
  }
});
