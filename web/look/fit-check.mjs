// Exercise the page's fitted tree sprites on WebGL, using the shader's own sprite metadata.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { programs } from './variant.mjs';
import { launch } from './page.mjs';

// A group of short column trees, a single crown, a clump at the limit of its lattice,
// and a group that fits without widening.
const WIDTH = 3.561, HEIGHT = 3.971, CLOSED = 0.6384, REACH = 5;
const VARIANTS = 5, ROWS = 6, EPS = 1e-5;
const shaders = JSON.parse(programs('fit-check', dir => {
  const path = join(dir, 'cover.wgsl');
  const src = readFileSync(path, 'utf8');
  const start = src.indexOf('@fragment fn fs(');
  assert.ok(start > 0);
  writeFileSync(path, src.slice(0, start) + `
@fragment fn fs(@builtin(position) p: vec4f) -> @location(0) vec4f {
  let s = COLUMN_YOUNG_FROM + i32(p.x);
  if (p.y < 1.0) { return vec4f(model_fill(s), model_h(s) / model_w(s), f32(COLUMN_YOUNG_N), CLUMP_MOST); }
  if (p.y >= 5.0) { return vec4f(LEAN, STAND, 0.0, 0.0); }
  var q: Plant;
  q.design = TREE;
  q.d = ${WIDTH};
  q.closed = ${CLOSED};
  q.h = ${HEIGHT};
  q.up = 12.5;
  q.lean.x = LEAN;
  q.reach = ${REACH}.0;
  if (p.y >= 2.0) { q.d = 1.0; q.h = 12.0; }
  if (p.y >= 3.0) { q.d = 10.0; q.h = 2.0; }
  if (p.y >= 4.0) { q.d = ${WIDTH}; q.h = 11.0; }
  let f = fit_sprite(q, s);
  return vec4f(f.w, f.h, f.k, f.spread);
}`);
}));
const browser = await launch();
try {
  const page = await browser.newPage();
  const pixels = await page.evaluate(({ fragment, cols, rows }) => {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) throw Error('WebGL2 float framebuffer unavailable');
    function shader(type, source) {
      const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
      return s;
    }
    const program = gl.createProgram();
    gl.attachShader(program, shader(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){ vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2)); gl_Position=vec4(p*2.0-1.0,0,1); }'));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fragment)); gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, cols, rows);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw Error('incomplete framebuffer');
    gl.useProgram(program); gl.viewport(0, 0, cols, rows); gl.drawArrays(gl.TRIANGLES, 0, 3);
    const out = new Float32Array(cols * rows * 4); gl.readPixels(0, 0, cols, rows, gl.RGBA, gl.FLOAT, out);
    return Array.from(out);
  }, { fragment: shaders.cover.fragment, cols: VARIANTS, rows: ROWS });
  const area = width => Math.PI / 4 * width ** 2 * CLOSED;
  for (let i = 0; i < VARIANTS; i++) {
    const row = y => pixels.slice(4 * (y * VARIANTS + i), 4 * (y * VARIANTS + i + 1));
    const [fill, aspect, variants, maximum] = row(0);
    assert.equal(variants, VARIANTS);
    const [lean, stand] = row(5);
    const [w, h, count, spread] = row(1);
    assert.equal(count, maximum);
    assert.ok(w > 0 && h > 0 && h <= stand * HEIGHT + EPS && spread + lean * h + w / 2 <= REACH + EPS);
    assert.ok(Math.abs(count * fill * w * h - area(WIDTH)) < EPS, `sprite ${i}: projected area`);
    assert.ok(Math.abs(Math.PI * spread ** 2 * fill - area(WIDTH)) < EPS, `sprite ${i}: stem spacing`);
    const [tw, th, tc, ts] = row(2);
    assert.equal(ts, 0);
    assert.equal(tc, 1);
    assert.ok(Math.abs(th / tw - aspect) < EPS);
    assert.ok(Math.abs(fill * tw * th - area(1)) < EPS);
    const [cw, ch, cc, co] = row(3);
    assert.equal(cc, maximum);
    assert.ok(ch > 0 && cw > 0 && co + lean * ch + cw / 2 <= REACH + EPS);
    const [mw, mh, mc] = row(4);
    assert.ok(mc > 1 && mc < maximum);
    assert.ok(Math.abs(mh / mw - aspect) < EPS);
    assert.ok(Math.abs(mc * fill * mw * mh - area(WIDTH)) < EPS);
  }
  console.log('Tree sprite fitting passed');
} finally { await browser.close(); }
