// node alone.mjs : each program alone in a fresh page of its own (no queue): the ms to compile and link it, and of its first draw into a pixel (its uniforms zero but the draw's rect), for the shaders of 11b43aa1 (base) and of this tree (new).
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { P, ROOT } from './common.mjs';
const OUT = join(ROOT, 'out/wp11c'); mkdirSync(OUT, { recursive: true });
const dirs = { new: join(ROOT, 'web/shaders'), base: join(OUT, 'base-shaders') };
const tree = join(OUT, 'base-tree'); rmSync(tree, { recursive: true, force: true }); mkdirSync(tree, { recursive: true });
execFileSync('bash', ['-c', `git archive 11b43aa1 web/shaders | tar -x -C ${tree}`], { stdio: 'inherit' });
dirs.base = join(tree, 'web/shaders');
const json = {};
for (const b of ['base', 'new']) {
  const f = join(OUT, `alone-${b}.json`);
  execFileSync('cargo', ['run', '-q', '--profile', 'fast', '-p', 'ew-shade', '--', dirs[b], f], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
  json[b] = JSON.parse(readFileSync(f, 'utf8'));
}
const list = [['base', 'marks'], ['base', 'cover'], ['new', 'marks'], ['new', 'cover'], ['new', 'ground']];
const browser = await P.launch();
for (const [b, name] of list) {
  const page = await browser.newPage();
  await page.setContent('<canvas id="c" width="1" height="1"></canvas>');
  const r = await page.evaluate(({ p, name }) => {
    const gl = document.getElementById('c').getContext('webgl2', { antialias: false });
    gl.getExtension('EXT_color_buffer_float');
    const par = gl.getExtension('KHR_parallel_shader_compile');
    const t0 = performance.now(), prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, p.vertex], [gl.FRAGMENT_SHADER, p.fragment]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s); }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return { error: gl.getProgramInfoLog(prog).slice(0, 300) };
    const linked = performance.now() - t0;
    gl.useProgram(prog);
    const blocks = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORM_BLOCKS);
    for (let i = 0; i < blocks; i++) {
      const size = gl.getActiveUniformBlockParameter(prog, i, gl.UNIFORM_BLOCK_DATA_SIZE), buf = gl.createBuffer(), data = new Float32Array(Math.ceil(size / 4));
      if (gl.getActiveUniformBlockName(prog, i).startsWith('Draw_')) data.set([1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1]);
      gl.bindBuffer(gl.UNIFORM_BUFFER, buf); gl.bufferData(gl.UNIFORM_BUFFER, data, gl.STATIC_DRAW);
      gl.bindBufferBase(gl.UNIFORM_BUFFER, i, buf); gl.uniformBlockBinding(prog, i, i);
    }
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    const fmt = name === 'ground' ? [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE], bufs = [];
    for (let k = 0; k < p.targets; k++) {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, fmt[0], 1, 1, 0, fmt[1], fmt[2], null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + k, gl.TEXTURE_2D, t, 0); bufs.push(gl.COLOR_ATTACHMENT0 + k);
    }
    gl.drawBuffers(bufs); gl.viewport(0, 0, 1, 1);
    const t1 = performance.now();
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, fmt[2], fmt[2] === gl.HALF_FLOAT ? new Uint16Array(4) : new Uint8Array(4));
    return { linked: Math.round(linked), draw: Math.round(performance.now() - t1), status: gl.checkFramebufferStatus(gl.FRAMEBUFFER), err: gl.getError(), parallel: !!par, fragment: p.fragment.length };
  }, { p: json[b][name], name });
  console.log('ALONE', b, name, JSON.stringify(r));
  await page.close();
}
await browser.close();
console.log('alone: done');
