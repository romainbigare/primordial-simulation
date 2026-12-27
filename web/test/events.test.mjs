// What goes on after the player's hand (web/src/events.ts) with god mode as the hand (web/src/god.ts), against a page, a
// core and a clock of the test's: closing god mode or taking another tool changes nothing of what goes on, strokes join an
// event that goes on, and only an undo ends one early. Run after `npx tsc -p .`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

let now = 0;
globalThis.document = { hidden: false, addEventListener() {} };
Object.defineProperty(globalThis, 'performance', { value: { now: () => now }, configurable: true });
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
globalThis.window = { setTimeout: () => 0 };

/** The page's modules as one, god mode's menu and button (they need a document) left out. */
const stubs = {
  './god-menu': 'export class GodMenu { show() {} }',
  './god-controls': 'export const holdButton = () => ({ classList: { remove() {} } }); export const mostWhy = () => ""; export const planted = () => ""; export const radiusText = () => "";',
};
const out = await build({
  stdin: { contents: "export { God } from './god.js'; export { WorldEvents } from './events.js'; export { FloodCourse } from './flood-course.js';", resolveDir: new URL('../dist/.js', import.meta.url).pathname },
  bundle: true, format: 'esm', write: false,
  plugins: [{ name: 'stubs', setup(b) {
    b.onResolve({ filter: /^\.\/god-(menu|controls)(\.js)?$/ }, a => ({ path: a.path.replace('.js', ''), namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: stubs[a.path] }));
  } }],
});
const { God, WorldEvents, FloodCourse } = await import(`data:text/javascript,${encodeURIComponent(out.outputFiles[0].text)}`);

const tool = (label, run, more = {}) => ({ label, ink: '#000', code: 1, row: () => -1, run, why: () => '', reason: why => why, ...more });
const TOOLS = {
  shower: tool('Meteor shower', { kind: 'shower', surge: 2 }),
  stomp: tool('Stomp', { kind: 'blow', gesture: 'tap', sizeM: () => 30 }, { code: -1 }),
  waves: tool('Tsunami', { kind: 'waves', amount: () => 20, every: 2600 }),
  storm: tool('Flood', { kind: 'held', rate: () => 0.01, tapS: 0.5, storm: true }),
  raise: tool('Raise', { kind: 'held', rate: () => 1, tapS: 0.3 }, { rests: true }),
};

/** A page and a core that answers in the order asked, one turn after it was asked, and what the core was told to edit. */
function world() {
  now = 0;
  const log = [], waiting = [], held = [];
  let ground = 0;
  const answer = {};
  const later = f => waiting.push(f);
  const edit = (what, ...args) => log.push([Math.round(now), what, ...args.map(a => JSON.stringify(a))]);
  const link = {
    begin: (s, answer) => { edit('course begin', s); later(() => answer(true)); },
    join: (s, _t, answer) => { edit('course join', s); later(() => answer(true)); },
    rain: answer => { edit('course rain'); later(() => answer(true)); },
    advance: (until, answer) => later(() => answer({ first: [0, 0], w: 0, h: 0, time: until, over: until >= 300, data: new Float32Array(0), force: new Float32Array(0), silt: [], swollen: [], marked: [] })),
    end: answer => { edit('course end'); later(() => answer(true)); },
  };
  const course = new FloodCourse(() => link, () => {});
  const page = {
    holdBox: {}, panel: {}, redraw() {}, wake() {}, toolOn() {}, close() {}, squareM: () => 1000, sampleM: () => 125, burnt() {}, wind: () => [1, 0], aim: () => null,
    waveReply() {}, warmTool() {}, told(line) { edit('told', line); }, heard() {}, hush() {}, course, ground: () => [ground, ground], burning: () => answer.burning ?? false, landAt: () => true,
    slain() {}, struck() {}, undid(id) { edit('undid', id); }, stroked() {}, held: on => held.push(on),
    blow: { reach: () => [], slay() {}, flee() {}, lay() {}, name() {}, trees: () => Promise.resolve([]) },
  };
  const editor = {
    probe: (_x, _y, answer) => later(() => answer({ cell: 0, bounds: [0, 0, 1, 1], land: 1e6, patches: 1, fire: 'yes', low: null })),
    splashHeight: (_c, answer) => later(() => answer(10)),
    runUp: (x, y, _r, height, _t, answer) => later(() => answer({ at: [x + 1, y], seaward: [1, 0], heightM: height })),
    aimWave: (x, y, _r, height, _t, answer) => later(() => answer({ at: [x + 1, y], seaward: [1, 0], heightM: height, inlandM: 1000, inland: [] })),
    brush: (code, stamps) => { edit('brush', code, stamps); later(() => events.brushed({ cells: answer.heat ?? [], changed: true })); },
    blow: ask => { edit('blow', ask.kind, ask.path); later(() => events.brushed({ cells: [], changed: true, slain: [] })); },
    settleWithin: () => edit('settle within'),
    settle: () => { edit('settle'); later(() => events.settled({ burnt: [], slain: [], squares: [], unplanted: '', unrained: '', planted: 0, roots: null, undo: true, filled: 0, ...answer })); },
    undo: () => edit('undo'),
  };
  const events = new WorldEvents(page, () => editor);
  const god = new God(page, () => editor, [], events);
  /** `ms` of the clock, a turn each 50. */
  const run = ms => {
    for (const end = now + ms; now < end;) {
      now += 50;
      waiting.splice(0).forEach(f => f());
      course.tick();
      events.step(now);
    }
  };
  return { god, events, page, course, log, held, run, answer };
}

/** A stroke of `t`, its brush lifted `liftMs` after it came down, and `leave` done `leaveMs` after it (with the brush
 * still down where that is before the lift, which `leave` then ends), then a minute of the world. */
function stroke(t, liftMs, leave, leaveMs) {
  const w = world();
  w.god.pick(t);
  w.god.start(10, 10);
  if (leave && leaveMs <= liftMs) { w.run(leaveMs); leave(w.god, t); }
  else {
    w.run(liftMs);
    w.god.end();
    if (leave) { w.run(leaveMs - liftMs); leave(w.god, t); }
  }
  w.run(60000);
  return w;
}

const LEAVES = { 'god mode closed': g => g.leave(), 'another tool taken': (g, t) => g.pick(t === TOOLS.stomp ? TOOLS.waves : TOOLS.stomp) };

test('closing god mode or taking another tool at any moment changes nothing of what the core is told, or when', () => {
  for (const [name, t] of Object.entries(TOOLS)) {
    const stays = stroke(t, 600);
    assert.ok(stays.log.some(l => l[1] === 'settle'), `${name}: the event is over by itself`);
    assert.equal(stays.events.busy(), false, name);
    assert.equal(stays.held.at(-1), false, `${name}: the world is let go`);
    for (const [how, leave] of Object.entries(LEAVES)) {
      // (With the brush down it is lifting the finger; after the lift it is nothing. A tap not yet let go is called off.)
      const down = stroke(t, 600, leave, 600).log;
      assert.deepEqual(down, t.run.gesture === 'tap' ? [] : stays.log, `${name}, ${how} with the brush down`);
      for (const after of [650, 1000, 2500, 5000]) assert.deepEqual(stroke(t, 600, leave, after).log, stays.log, `${name}, ${how} at ${after} ms`);
    }
  }
});

test('strokes pressed while an event goes on join it: every one falls, the core settles once and one undo takes all back', () => {
  const w = world();
  w.god.pick(TOOLS.stomp);
  for (let n = 0; n < 3; n++) { w.god.start(10 + n, 10); w.god.end(); w.run(150); }
  w.run(5000);
  assert.equal(w.log.filter(l => l[1] === 'blow').length, 3, 'three boots, none cut short');
  assert.equal(w.log.filter(l => l[1] === 'settle').length, 1);
  w.events.undo();
  w.run(500);
  assert.equal(w.log.filter(l => l[1] === 'undo').length, 1);
  assert.deepEqual(w.log.filter(l => l[1] === 'undid').map(l => l[2]), ['3', '2', '1']);
});

test('a flood under way is not cut by a stroke of another tool, and the world holds till all of it is over', () => {
  const w = world();
  w.god.pick(TOOLS.waves);
  w.god.start(10, 10);
  w.run(100);
  w.god.end();
  w.run(3000);
  assert.ok(w.course.running(), 'the flood runs');
  w.god.pick(TOOLS.stomp);
  w.god.start(30, 30);
  w.god.end();
  w.run(1000);
  assert.ok(w.log.some(l => l[1] === 'blow') && !w.log.some(l => l[1] === 'settle'), 'the boot falls, nothing settles yet');
  w.run(60000);
  const names = w.log.map(l => l[1]);
  assert.equal(names.filter(n => n === 'settle').length, 1);
  assert.ok(names.indexOf('course end') < names.indexOf('settle'));
  assert.equal(w.held.at(-1), false);
});

test('an undo while the shower falls stops it, settles what it did and takes it back', () => {
  const w = world();
  w.god.pick(TOOLS.shower);
  w.god.start(10, 10);
  w.run(2500);
  w.god.end();
  const fallen = w.log.filter(l => l[1] === 'brush').length;
  assert.ok(fallen > 0);
  w.events.undo();
  w.run(10000);
  assert.equal(w.log.filter(l => l[1] === 'brush').length, fallen, 'no body lands after the undo');
  const names = w.log.map(l => l[1]);
  assert.ok(names.indexOf('settle') < names.indexOf('undo'));
  assert.equal(w.events.busy(), false);
});

test('a save asked while an event goes on runs once it is over', () => {
  const w = world();
  let saved = 0;
  w.god.pick(TOOLS.stomp);
  w.god.start(10, 10);
  w.god.end();
  w.events.whenSettled(() => saved++);
  assert.equal(saved, 0);
  w.run(5000);
  assert.equal(saved, 1);
});

/** A flick on the map of a world whose css px is 10 m, through `points` ([x, y] squares, 50 ms apart): the world, and what the page was told of its mark at each point. */
function flicked(points, press = (w, [x, y]) => w.god.start(x, y), move = (w, [x, y]) => w.god.move(x, y)) {
  const flick = tool('Flick', { kind: 'blow', gesture: 'swipe', sizeM: () => 7 }, { code: -1 }), w = world(), named = [];
  w.god.view.drawnAt = [0, 0, 100]; w.events.scale = 100;
  w.page.blow.name = (_stroke, ask) => named.push(ask.path);
  w.god.pick(flick);
  press(w, points[0]);
  const seen = points.slice(1).map(p => { move(w, p); w.run(50); return named.at(-1); });
  return { w, named, seen };
}

test('a flick acts along the finger\'s whole path while it moves, and the core is asked once, for that path, at the lift', () => {
  const points = [[10, 10], [10.05, 10], [10.1, 10.02], [10.12, 10.08], [10.1, 10.15], [10.02, 10.17]], { w, named, seen } = flicked(points);
  seen.forEach((path, i) => assert.deepEqual(path.at(-1), points[i + 1], 'the mark reaches the finger at each point of it'));
  assert.equal(w.log.filter(l => l[1] === 'blow').length, 0, 'the core is not asked yet');
  w.god.end();
  w.run(3000);
  const asked = w.log.filter(l => l[1] === 'blow');
  assert.equal(asked.length, 1);
  assert.deepEqual(JSON.parse(asked[0][3]), points);
  assert.deepEqual(named.at(-1), points);
});

test('a thumb on the big button moves the fingertip over the map from where it stood', () => {
  const at = (w, [x, y]) => w.events.thumb(100 * x, 100 * y, now);
  const { w, named } = flicked([[10, 10], [10.1, 10], [10.2, 10.1]], (w, p) => { w.god.start(5, 5); at(w, p); }, at);
  w.god.end();
  named.at(-1).flat().forEach((v, i) => assert.ok(Math.abs(v - [5, 5, 5.1, 5, 5.2, 5.1][i]) < 1e-9));
});

test('a press that never moves flicks nothing, and says how to', () => {
  const { w } = flicked([[10, 10], [10, 10]]);
  w.god.end();
  w.run(3000);
  assert.equal(w.log.filter(l => l[1] === 'blow').length, 0);
});

test('a finger called off does nothing, and no fourth boot is taken while three are in the air', () => {
  const w = world();
  w.god.pick(TOOLS.stomp);
  w.god.start(10, 10, true);
  w.god.cancel();
  w.god.end();
  w.run(1000);
  assert.equal(w.log.length, 0);
  for (let n = 0; n < 5; n++) { w.god.start(10 + n, 10, true); w.god.end(); }
  w.run(3000);
  assert.equal(w.log.filter(l => l[1] === 'blow').length, 3);
});

test('an event over says once what the core counted in all its answers, and nothing for an undone one', () => {
  const lines = w => w.log.filter(l => l[1] === 'told' && l[2] !== '""').map(l => JSON.parse(l[2]));
  const died = n => [{ cell: 0, group: 0, root: 0, members: n, cause: 'crushed', lies: null }];
  const w = world();
  Object.assign(w.answer, { slain: died(2.5), squares: [1, 2, 3], burnt: [[0, 1]] });
  w.god.pick(TOOLS.stomp);
  w.god.start(10, 10); w.god.end();
  w.run(5000);
  assert.deepEqual(lines(w), ['2 animals died. 3.0 km² of land burned.']);
  w.events.undo();
  w.run(500);
  assert.equal(w.log.findLast(l => l[1] === 'told')[2], '""', 'the undo takes the line away');

  const cut = world();
  Object.assign(cut.answer, { slain: died(9) });
  cut.god.pick(TOOLS.shower);
  cut.god.start(10, 10); cut.run(500); cut.god.end();
  cut.events.undo();
  cut.run(5000);
  assert.deepEqual(lines(cut), []);

  const none = world();
  Object.assign(none.answer, { slain: died(0.4) });
  none.god.pick(TOOLS.stomp);
  none.god.start(10, 10); none.god.end();
  none.run(5000);
  assert.deepEqual(lines(none), [], 'under one member nothing is said');
});

test('a tap tool acts when it is let go, grown a size each while its press holds still, and keeps what it grew when moved', () => {
  const sizes = [12, 30, 80];
  const boot = tool('Stomp', { kind: 'blow', gesture: 'tap', sizeM: (grown = 0) => sizes[Math.min(grown, 2)] }, { code: -1 });
  const stamped = (held, lift) => {
    const w = world();
    w.god.view.drawnAt = [0, 0, 100];
    w.god.pick(boot);
    const asked = [];
    w.page.blow.name = (_stroke, ask) => { const [[ax, ay], [bx, by]] = ask.path; asked.push(Math.round(Math.hypot(bx - ax, by - ay) * w.page.squareM() + ask.widthM)); };
    w.god.start(10, 10, lift);
    held(w);
    assert.equal(w.log.filter(l => l[1] === 'blow').length, 0, 'nothing before the lift');
    w.god.end();
    w.run(3000);
    return asked;
  };
  for (const lift of [true, false]) {
    assert.deepEqual(stamped(w => w.run(500), lift), [12]);
    assert.deepEqual(stamped(w => w.run(650), lift), [30]);
    assert.deepEqual(stamped(w => w.run(5000), lift), [80], 'no larger than the largest');
    assert.deepEqual(stamped(w => { w.run(700); w.god.move(11, 10); w.run(400); }, lift), [30], 'a move keeps the size');
    assert.deepEqual(stamped(w => { w.run(400); w.god.move(11, 10); w.run(400); }, lift), [12], 'and starts the wait anew');
  }
});

test('the fire of a stroke is the event\'s: it burns on with the map\'s burn whatever the hand does, then dies down with no jump', () => {
  const fire = tool('Fire', { kind: 'held', rate: () => 1, settlesLit: true });
  for (const leave of [() => {}, ...Object.values(LEAVES)]) {
    const w = world(), seen = () => w.events.fire(now)?.progress ?? 0;
    w.answer.heat = [{ cell: 0, progress: 1, why: '' }];
    w.god.pick(fire); w.god.start(10, 10); w.run(400); w.god.end();
    w.answer.burning = true; w.run(200); leave(w.god, fire);
    for (let t = 0; t < 6000; t += 50) { w.run(50); assert.equal(seen(), 1, 'it burns while the map burns'); }
    w.answer.burning = false;
    let last = 1;
    for (let t = 0; t < 2000; t += 50) { w.run(50); const p = seen(); assert.ok(p <= last && last - p < 0.05, 'it dies down'); last = p; }
    assert.equal(w.events.fire(now), null);
  }
});
