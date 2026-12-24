import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

class Uniforms {
  constructor() { this.buffer = new ArrayBuffer(32); }
  vec4() { return this; }
}

const drawMap = new Function('Uniforms', 'notMade', 'BOOK', 'timed', 'frameOf', 'openSea', 'groundProgram', 'BIND',
  `${plain('map-drawing')}\nreturn drawMap;`)(
  Uniforms, gpu => gpu.ready ? [] : ['land'], { landParts: { under: 'under', fire: 'fire' } }, (_, f) => f(),
  (...args) => args, () => [0, 0, 0], (gpu, needs) => { gpu.clobber(); return `land-${needs[0]}`; }, { backdrop: 0 },
);

function fixture({ live = true, ready = true, fields = null, mode = 'map' } = {}) {
  const events = [], draws = [], passes = [];
  let active, fireCount = 0, squareCount = 0;
  const gpu = {
    ready, clobber() { active = null; },
    pass(target, clear, clip) {
      const pass = { target, clear, clip, ended: false };
      passes.push(pass); events.push('pass'); active = pass;
      return {
        draw(name, draw, blend) {
          assert.equal(active, pass, `framebuffer changed before ${name}`);
          assert.equal(pass.ended, false);
          draws.push({ pass, name, draw, blend }); events.push(name);
        },
        end() { assert.equal(pass.ended, false); pass.ended = true; },
      };
    },
  };
  const st = {
    w: 4, h: 3, cellM: 12, look: { mode },
    land: live ? {
      binds(_gpu, _look, frame) { gpu.clobber(); return { land: frame[0] }; },
      partsOf() { gpu.clobber(); return ['rivers']; },
    } : null,
    layer: { under() { return { cover: 'cover' }; } },
    fire: { groundBinds() { gpu.clobber(); return { fire: ++fireCount }; } },
    trails: { binds(frame, rect) { gpu.clobber(); return { trail: { frame, rect } }; } },
    blows: { binds(marks, frame) { gpu.clobber(); return { blow: frame }; } },
    squaresOf() { return { binds() { gpu.clobber(); return { square: ++squareCount }; } }; },
  };
  const target = { into: 'colour', clear: [1, 2, 3, 4], clip: [0, 1, 8, 1], data: ['water', null, 'snow'] };
  const reading = { cam: { s: 1, ox: -2, oy: -1 }, page: {}, reads: {}, moment: { share: 0.25 }, cover: {}, land: 7, fields, part: [0, 0, 8, 3] };
  return { gpu, st, target, reading, events, draws, passes };
}

test('one clipped MRT pass draws all visible copies with their own bindings', () => {
  const f = fixture();
  assert.equal(drawMap(f.st, f.gpu, f.target, [-2, 2, 6], 1, 2, [8, 3], f.reading), undefined);
  assert.equal(f.st.land.drawn, 2);
  assert.equal(f.passes.length, 1);
  assert.deepEqual(f.passes.map(p => [p.target, p.clear, p.clip]), [
    [['colour', ...f.target.data], undefined, f.target.clip],
  ]);
  const lands = f.draws.filter(d => d.name === 'land-rivers');
  assert.deepEqual(lands.map(d => d.draw.rect), [[0, 0, 2, 2], [2, 0, 4, 2], [6, 0, 2, 2]]);
  assert.deepEqual(lands.map(d => d.draw.least), [6, 6, 6]);
  assert.deepEqual(lands.map(d => d.draw.binds.land), [-2, 2, 6]);
  assert.deepEqual(lands.map(d => d.draw.binds.fire), [1, 2, 3]);
  assert.deepEqual(lands.map(d => d.draw.binds.trail.rect), [f.reading.part, f.reading.part, f.reading.part]);
  assert.deepEqual(lands.map(d => d.draw.binds.trail.frame[0]), [-2, 2, 6]);
  assert.ok(lands.every(d => d.pass === f.passes[0] && !d.blend && d.draw.binds.cover === 'cover'));
  assert.ok(f.passes.every(p => p.ended));
});

test('a slice that crosses a map edge still clears every attachment and draws the backdrop', () => {
  for (const clip of [[0, 1, 8, 2], undefined]) {
    const f = fixture();
    f.target.clip = clip;
    drawMap(f.st, f.gpu, f.target, [-2, 2, 6], 1, 2, [8, 3], f.reading);
    assert.deepEqual(f.passes.map(p => [p.target, p.clear, p.clip]), [
      [f.target.data, [0, 0, 0, 0], clip],
      ['colour', f.target.clear, clip],
      [['colour', ...f.target.data], undefined, clip],
    ]);
    assert.deepEqual(f.draws[0].draw.rect, [0, 2, 8, 1]);
    assert.equal(f.draws[0].name, 'backdrop');
  }
});

test('unready live ground draws the full backdrop without starting an MRT pass', () => {
  const f = fixture({ ready: false, fields: {} });
  drawMap(f.st, f.gpu, f.target, [-2, 2, 6], 1, 2, [8, 3], f.reading);
  assert.equal(f.passes.length, 2);
  assert.deepEqual(f.draws.map(d => [d.name, d.draw.rect]), [['backdrop', [0, 0, 8, 3]]]);
  assert.ok(f.passes.every(p => p.ended));
});

test('fallback squares keep per-copy bindings in the colour pass, and empty views finish their passes', () => {
  const f = fixture({ live: false, fields: {} });
  drawMap(f.st, f.gpu, f.target, [-2, 2, 6], 1, 2, [8, 3], f.reading);
  const earth = f.draws.filter(d => d.name === 'earth');
  assert.equal(f.passes.length, 2);
  assert.deepEqual(earth.map(d => d.draw.rect), [[-2, -1, 4, 3], [2, -1, 4, 3], [6, -1, 4, 3]]);
  assert.deepEqual(earth.map(d => d.draw.binds.square), [1, 2, 3]);
  assert.ok(f.passes.every(p => p.ended));
  const empty = fixture({ live: false });
  drawMap(empty.st, empty.gpu, empty.target, [-2], 1, 2, [8, 3], empty.reading);
  assert.deepEqual(empty.draws.map(d => d.name), ['backdrop']);
  assert.ok(empty.passes.every(p => p.ended));
});

test('offscreen copies skip the land pass and layer views omit effect frames', () => {
  const offscreen = fixture();
  drawMap(offscreen.st, offscreen.gpu, offscreen.target, [-12], 1, 2, [8, 3], offscreen.reading);
  assert.equal(offscreen.passes.length, 2);
  assert.equal(offscreen.draws.some(d => d.name === 'land-rivers'), false);
  assert.ok(offscreen.passes.every(p => p.ended));
  const layer = fixture({ mode: 'layer' });
  drawMap(layer.st, layer.gpu, layer.target, [0], 1, 2, [8, 3], layer.reading);
  const land = layer.draws.find(d => d.name === 'land-rivers').draw;
  assert.equal(land.binds.trail.frame, null);
  assert.equal(land.binds.blow, null);
});
