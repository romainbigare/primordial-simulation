// Exercise the page's fitted tree sprites on WebGL, using the shader's own sprite metadata.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { programs } from './variant.mjs';
import { launch } from './page.mjs';

// A group of short column trees, a single crown, a clump at the limit of its lattice,
// the separate stems it draws, and all mature conifers of the same height.
const WIDTH = 3.561, HEIGHT = 3.971, CLOSED = 0.6384, REACH = 5;
const VARIANTS = 5, STEMS = 6, CONIFERS = 10, EPS = 1e-5;
// Rows for the sprite and area of each fitted palm, the light projection and leaf retention.
const PALMS = 6 + STEMS + CONIFERS / VARIANTS, ROWS = PALMS + STEMS + 2;
const shaders = JSON.parse(programs('fit-check', dir => {
  const path = join(dir, 'cover.wgsl');
  const src = readFileSync(path, 'utf8');
  const start = src.indexOf('@fragment fn fs(');
  assert.ok(start > 0);
  writeFileSync(path, src.slice(0, start) + `
@fragment fn fs(@builtin(position) p: vec4f) -> @location(0) vec4f {
  let s = COLUMN_YOUNG_FROM + i32(p.x);
  if (p.y < 1.0) { return vec4f(model_fill(s), model_h(s) / model_w(s), f32(COLUMN_YOUNG_N), CLUMP_MOST); }

  let family = vec2i(COLUMN_YOUNG_FROM, COLUMN_YOUNG_N);
  var q: Plant;
  q.design = TREE;
  q.d = ${WIDTH};
  q.closed = ${CLOSED};
  q.h = ${HEIGHT};
  q.up = 12.5;
  q.lean.x = LEAN;
  q.reach = ${REACH}.0;
  if (p.y >= ${ROWS - 1}.0) {
    let left = f32(i32(p.x)) / ${VARIANTS - 1}.0;
    let wood = leaf_fraction(vec3f(0.2, 0.1, 0.05));
    let leaf = leaf_fraction(vec3f(0.1, 0.3, 0.1));
    return vec4f(retained(COCO_FROM, wood, left), retained(COCO_FROM, leaf, left),
                 retained(COCO_FROM + 1, wood, left), retained(COCO_FROM + 1, leaf, left));
  }
  if (p.y >= ${ROWS - 2}.0) {
    let c = Cast(3.0, 2.0, 0.0);
    let along = f32(i32(p.x)) / ${VARIANTS - 1}.0;
    let mid = vec2f(c.long * along);
    let side = vec2f(1.0, -1.0) * 0.5 * ACROSS_LIGHT * c.w;
    return vec4f(plant_cast_uv(c, mid - side), plant_cast_uv(c, mid + side));
  }
  if (p.y >= ${PALMS}.0) {
    q.d = 8.0;
    q.r = vec3f(0.23, 0.65, 0.19);
    let group = fit_sprite(q, COCO_FROM + i32(p.x) % COCO_N, vec2i(COCO_FROM, COCO_N));
    let stem = clump_one(q, group, i32(p.y) - ${PALMS}).fit;
    return vec4f(f32(stem.s), stem.w, stem.dense * model_fill(stem.s) * stem.w * stem.h, group.k);
  }
  if (p.y >= 6.0 + ${STEMS}.0) {
    let tree = CONIFER_FROM + (i32(p.y) - 6 - ${STEMS}) * ${VARIANTS} + i32(p.x);
    q.d = 2.0; q.h = 10.0; q.closed = 0.91;
    let fir = fit_sprite(q, tree, vec2i(CONIFER_FROM, CONIFER_N));
    return vec4f(fir.h / STAND, fir.w * fir.h * fir.dense * model_fill(tree), f32(CONIFER_N), q.closed);
  }
  if (p.y >= 6.0) {
    q.r = vec3f(0.23, 0.65, 0.19);
    let child = clump_one(q, fit_sprite(q, s, family), i32(p.y) - 6);
    return vec4f(child.q.at, child.fit.h, child.q.lean.x);
  }
  if (p.y >= 2.0) { q.d = 1.0; q.h = 12.0; }
  if (p.y >= 5.0) { return vec4f(LEAN, STAND, fit_sprite(q, s, family).dense, q.up); }
  if (p.y >= 3.0) { q.d = 10.0; q.h = 2.0; }
  if (p.y >= 4.0) { q.d = ${WIDTH}; q.h = 11.0; }
  let f = fit_sprite(q, s, family);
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
    const [lean, stand, thin, up] = row(5);
    const [w, h, count, spread] = row(1);
    assert.equal(count, maximum);
    assert.ok(w > 0 && Math.abs(h - stand * HEIGHT) < EPS && spread + lean * h + w / 2 <= REACH + EPS);
    assert.ok(Math.abs(count * fill * w * h - area(WIDTH)) < EPS, `sprite ${i}: projected area`);
    assert.ok(Math.abs(Math.PI * spread ** 2 * fill - area(WIDTH)) < EPS, `sprite ${i}: stem spacing`);
    const children = Array.from({ length: STEMS }, (_, k) => row(6 + k));
    assert.equal(count, children.length);
    assert.ok(Math.abs(children.reduce((sum, child) => sum + child[2], 0) - h * count) < EPS);
    assert.ok(new Set(children.map(child => child[2])).size > 1);
    children.forEach(([x, y, height, tilt], k) => {
      if (k > 0) assert.ok(y >= children[k - 1][1], 'front stems stand south of back stems');
      assert.ok(Math.hypot(x, y) <= spread + EPS && height - y <= up + EPS);
      assert.ok(Math.abs(x) + Math.abs(tilt) * height + w / 2 <= REACH + EPS);
    });
    const [tw, th, tc, ts] = row(2);
    assert.equal(ts, 0);
    assert.equal(tc, 1);
    assert.ok(Math.abs(th - stand * 12) < EPS && tw >= Math.min(1, th / aspect) - EPS);
    assert.ok(Math.abs(fill * tw * th * thin - area(1)) < EPS);
    const [cw, ch, cc, co] = row(3);
    assert.equal(cc, maximum);
    assert.ok(ch > 0 && cw > 0 && co + lean * ch + cw / 2 <= REACH + EPS);
    const [mw, mh, mc] = row(4);
    assert.ok(mc > 1 && mc < maximum);
    assert.ok(Math.abs(mh - stand * 11) < EPS);
    assert.ok(Math.abs(mc * fill * mw * mh - area(WIDTH)) < EPS);
    const palms = Array.from({ length: STEMS }, (_, k) => row(PALMS + k));
    for (const [k, [sprite, width, leaves, n]] of palms.entries()) {
      assert.equal(n, STEMS);
      if (k) assert.notEqual(sprite, palms[k - 1][0], 'adjacent palm silhouettes');
      assert.ok(width > 0 && Math.abs(leaves * n - area(8)) < EPS, 'palm leaf area');
    }
    assert.ok(new Set(palms.map(stem => stem[1])).size > 1, 'crown widths vary');
    const t = i / (VARIANTS - 1);
    const [west, y0, east, y1] = row(ROWS - 2);
    assert.ok(Math.abs(west) < EPS && Math.abs(east - 1) < EPS, 'shadow width across light');
    assert.ok(Math.abs(y0 - (1 - t)) < EPS && Math.abs(y1 - y0) < EPS, 'no shear along light');
    assert.deepEqual(row(ROWS - 1), [1, t, 1, t], 'only leaves fall from palms');
    for (let y = 6 + STEMS; y < PALMS; y++) {
      const [height, coverage, n, closed] = row(y);
      assert.equal(n, CONIFERS);
      assert.ok(Math.abs(height - 10) < EPS && Math.abs(coverage - Math.PI * closed) < EPS);
    }
  }
  console.log('Tree sprite fitting passed');
} finally { await browser.close(); }
