// The compile bench's side in the page (compile.mjs): how long the card takes to make each of the live programs, alone and all at once, and which parts of
// the heavy ones make it slow. Stringified and run in the phone's browser, which holds no other page of ours: nothing here is in the shipped page.
//
// A program is made in two steps the page cannot see apart: it is sent to link (`link`: until the browser says it is done, `KHR_parallel_shader_compile`'s
// completion where there is one, else the wait of the link status), then drawn once into 1 x 1 targets (`draw`: until a read of the texel returns, so the
// card has made the pipeline for it). Each program is made from text that no other holds (`unique`), so no cache of the card or the browser answers for it.
// The variants of the heavy programs are made from their GLSL (`variants`): one change each, named by it.

/** `programs`: `{ name: { vertex, fragment, targets } }` as the page's build writes them; `budgetS`: the seconds after which no more variants are made; `parts`: which of `alone`,
 * `together` and `variants` are run; `heavy`: the programs whose variants are made. Returns the bench. */
export function compilePage(programs, budgetS, parts, heavy) {
  const canvas = document.createElement('canvas'), gl = canvas.getContext('webgl2'), ext = gl.getExtension('KHR_parallel_shader_compile');
  const lines = [], t0 = performance.now(), now = () => performance.now(), ms = x => Math.round(x);
  const say = line => lines.push(line);
  const tick = () => new Promise(r => setTimeout(r, 0));
  const bench = { lines, done: false, error: null, json: [] };

  // ---- what a draw into 1 x 1 targets reads and writes
  const blankFlat = gl.createTexture(), blankArray = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, blankFlat);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, blankArray);
  gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, 1, 1, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(8));
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  const frame = n => {
    const fb = gl.createFramebuffer(), targets = [];
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    for (let i = 0; i < n; i++) {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0);
      targets.push(t);
    }
    gl.drawBuffers(targets.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    return { fb, targets };
  };
  const frames = new Map();

  /** Bind the uniform blocks (zeros) and the samplers (blank textures) a linked program reads. */
  function bindings(prog) {
    const blocks = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORM_BLOCKS);
    for (let i = 0; i < blocks; i++) {
      gl.uniformBlockBinding(prog, i, i);
      const b = gl.createBuffer();
      gl.bindBuffer(gl.UNIFORM_BUFFER, b);
      gl.bufferData(gl.UNIFORM_BUFFER, gl.getActiveUniformBlockParameter(prog, i, gl.UNIFORM_BLOCK_DATA_SIZE), gl.STATIC_DRAW);
      gl.bindBufferBase(gl.UNIFORM_BUFFER, i, b);
    }
    let unit = 0;
    for (let i = 0; i < gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS); i++) {
      const u = gl.getActiveUniform(prog, i);
      if (u.type !== gl.SAMPLER_2D && u.type !== gl.SAMPLER_2D_ARRAY) continue;
      gl.uniform1i(gl.getUniformLocation(prog, u.name), unit);
      gl.activeTexture(gl.TEXTURE0 + unit);
      if (u.type === gl.SAMPLER_2D) gl.bindTexture(gl.TEXTURE_2D, blankFlat); else gl.bindTexture(gl.TEXTURE_2D_ARRAY, blankArray);
      unit++;
    }
  }

  // ---- making a program
  /** The program of `vertex` and `fragment` sent to link: when the sends were done. */
  function send(vertex, fragment) {
    const t = now(), prog = gl.createProgram(), shaders = [];
    for (const [type, src] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s); shaders.push(s);
    }
    gl.linkProgram(prog);
    return { prog, shaders, began: t, sent: now() - t };
  }
  /** Whether the program is linked, asked without waiting where the browser can say. */
  const finished = p => !ext || gl.getProgramParameter(p.prog, ext.COMPLETION_STATUS_KHR);
  /** Wait for the program, polling at once and again. The ms since it was sent; its link status. */
  async function linked(p) {
    while (!finished(p)) await tick();
    const ok = gl.getProgramParameter(p.prog, gl.LINK_STATUS);
    p.linkMs = now() - p.began; p.ok = ok;
    if (!ok) p.log = String(gl.getProgramInfoLog(p.prog) || p.shaders.map(s => gl.getShaderInfoLog(s)).join(' ')).slice(0, 160);
    return ok;
  }
  /** Draw the program once into 1 x 1 targets of `targets` (without blending, then with it) and read a texel back each time: the ms of each, and the error the card gave. */
  function drawn(p, targets) {
    if (!frames.has(targets)) frames.set(targets, frame(targets));
    const f = frames.get(targets), px = new Uint8Array(4), instanced = p.instanced, out = [];
    gl.bindFramebuffer(gl.FRAMEBUFFER, f.fb);
    gl.viewport(0, 0, 1, 1);
    gl.useProgram(p.prog);
    bindings(p.prog);
    for (const blend of [false, true]) {
      if (blend) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); } else gl.disable(gl.BLEND);
      const t = now();
      if (instanced) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 1); else gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      out.push(now() - t);
    }
    gl.disable(gl.BLEND);
    p.drawMs = out[0]; p.blendMs = out[1]; p.error = gl.getError();
  }
  function drop(p) { gl.deleteProgram(p.prog); p.shaders.forEach(s => gl.deleteShader(s)); }

  /** The text of one stage made unique: its first function but `main` has another name, and the varyings between the stages too (the same in both). */
  function unique(src, n) {
    const named = src.replace(/_vs2fs_location(\d+)/g, `_vs2fs_location$1_b${n}`), m = [...named.matchAll(/^\w+\s+(\w+)\([^)]*\)\s*\{$/gm)].find(x => x[1] !== 'main');
    return m ? named.replace(new RegExp(`\\b${m[1]}\\b`, 'g'), `${m[1]}_b${n}`) : named;
  }
  let serial = 0;
  const uniqueSet = (vertex, fragment) => { serial++; return [unique(vertex, serial), unique(fragment, serial)]; };

  // ---- the parts of a shader, for the variants
  /** The functions of GLSL `src`: name, return type, first and last line, lines of its own, what it calls and the lines it comes to with all it calls inlined. */
  function functionsOf(src) {
    const rows = src.split('\n'), fns = new Map();
    let open = null;
    rows.forEach((l, i) => {
      const m = open ? null : /^(\w+)\s+(\w+)\(([^)]*)\)\s*\{$/.exec(l);
      if (m) open = { type: m[1], name: m[2], from: i };
      else if (open && l === '}') { fns.set(open.name, { ...open, to: i, own: i - open.from + 1, calls: new Map() }); open = null; }
    });
    for (const f of fns.values()) {
      for (const m of rows.slice(f.from, f.to + 1).join('\n').matchAll(/\b(\w+)\(/g)) if (fns.has(m[1]) && m[1] !== f.name) f.calls.set(m[1], (f.calls.get(m[1]) ?? 0) + 1);
    }
    const memo = new Map(), size = n => {
      if (!memo.has(n)) { const f = fns.get(n); memo.set(n, f.own + [...f.calls].reduce((a, [c, k]) => a + k * size(c), 0)); }
      return memo.get(n);
    };
    for (const f of fns.values()) f.inlined = size(f.name);
    return { rows, fns };
  }
  /** The vectors of the card's uniforms the arrays made uniforms may take: less than the card's `MAX_FRAGMENT_UNIFORM_VECTORS` (1024 on the phone). */
  const UNIFORM_VECTORS = 900;
  /** The uniform that holds the zero a loop's count is multiplied by to hide it from the compiler (`variants`). */
  const LOOP_BOUND = 'ew_loop_zero';
  const ZERO = { void: null, float: '0.0', int: '0', uint: '0u', bool: 'false' };
  const zeroOf = type => (type in ZERO ? ZERO[type] : /^vec\d$/.test(type) ? `${type}(0.0)` : /^ivec\d$/.test(type) ? `${type}(0)` : /^uvec\d$/.test(type) ? `${type}(0u)` : undefined);
  /** `src` with the body of function `name` a constant. */
  function stubbed(src, name) {
    const { rows, fns } = functionsOf(src), f = fns.get(name), z = zeroOf(f.type);
    return [...rows.slice(0, f.from + 1), ...(z === null ? [] : [`    return ${z};`]), ...rows.slice(f.to)].join('\n');
  }
  /** The matching closing parenthesis of the one opening at `i`. */
  function closing(src, i) { let d = 0; for (let k = i; k < src.length; k++) { if (src[k] === '(') d++; else if (src[k] === ')' && --d === 0) return k; } return -1; }
  /** `src` with each call of the functions `names` (texture reads) a constant colour. */
  function without(src, names) {
    let out = '', at = 0;
    const re = new RegExp(`\\b(${names.join('|')})\\(`, 'g');
    for (let m = re.exec(src); m; m = re.exec(src)) {
      const open = m.index + m[0].length - 1, end = closing(src, open);
      if (end < 0) break;
      out += src.slice(at, m.index) + 'vec4(0.5)';
      at = end + 1; re.lastIndex = at;
    }
    return out + src.slice(at);
  }
  /** What a change is, by name, and the shader it makes: `[label, text or null (it has no part to change)]`. */
  function variants(src) {
    const { fns } = functionsOf(src), out = [['as it is', src]];
    if (fns.has('lowbias_mix')) out.push(['the hash `lowbias_mix` a multiply and an add', src.replace(/(uint lowbias_mix\(uint w\) \{)[\s\S]*?\n\}/, '$1\n    return w * 747796405u + 2891336453u;\n}')]);
    // (A uniform array takes a vector of the card a number: the largest arrays are made uniforms while they fit in UNIFORM_VECTORS of the card's limit.)
    const sizes = [...src.matchAll(/^const (\w+) (\w+)\[(\d+)\] = .*;$/gm)].map(m => ({ name: m[2], n: +m[3] })).filter(a => a.n >= 64).sort((x, y) => y.n - x.n), take = new Set();
    let used = 0;
    for (const a of sizes) if (used + a.n <= UNIFORM_VECTORS) { used += a.n; take.add(a.name); }
    const arrays = src.replace(/^const (\w+) (\w+)\[(\d+)\] = .*;$/gm, (all, type, name, n) => (take.has(name) ? `uniform ${type} ${name}[${n}];` : all));
    if (take.size) out.push([`the ${take.size} largest const arrays (${used} entries) made uniforms`, arrays]);
    let cut = 0;
    const loops = src.split('\n');
    loops.forEach((l, i) => {
      if (!/loop_init\w* = false;/.test(l)) return;
      for (let j = i + 1; j < i + 8; j++) {
        const m = /^(\s*if \(\(_e\d+) (<|<=) (\d+)(\)\) \{)$/.exec(loops[j]);
        if (m) { if (+m[3] >= 2 || m[2] === '<=') { loops[j] = `${m[1]} ${m[2]} ${m[2] === '<' ? 1 : 0}${m[4]}`; cut++; } break; }
      }
    });
    if (cut) out.push([`${cut} loops of a constant count cut to one trip`, loops.join('\n')]);
    // (A loop whose count the compiler does not know cannot be unrolled: the bound is a uniform, which the draw leaves zero.)
    let open = 0;
    const counted = src.split('\n');
    counted.forEach((l, i) => {
      if (!/loop_init\w* = false;/.test(l)) return;
      for (let j = i + 1; j < i + 8; j++) {
        const m = /^(\s*if \(\(_e\d+) (<|<=) (\d+)(\)\) \{)$/.exec(counted[j]);
        if (m) { if (+m[3] >= 2) { counted[j] = `${m[1]} ${m[2]} int(${m[3]}u * uint(${LOOP_BOUND} + 1))${m[4]}`; open++; } break; }
      }
    });
    if (open) out.push([`${open} loops of a constant count given a count read from a uniform`, counted.join('\n').replace(/^(precision [^\n]*;)$(?![\s\S]*^precision )/m, `$1\nuniform int ${LOOP_BOUND};`)]);
    if (/texelFetch\(|texture\(|textureLod\(/.test(src)) out.push(['the texture reads a constant', without(src, ['texelFetch', 'texture', 'textureLod'])]);
    const main = fns.get('main'), big = [...fns.values()].filter(f => f.name !== 'main' && zeroOf(f.type) !== undefined && f.inlined >= 0.02 * main.inlined && f.inlined <= 0.6 * main.inlined && f.own >= 3)
      .sort((a, b) => b.inlined - a.inlined).slice(0, 6);
    for (const f of big) out.push([`${f.name} (${f.own} lines, ${f.inlined} inlined) a constant`, stubbed(src, f.name)]);
    return out;
  }

  // ---- the measures
  const record = (kind, label, p, extra = {}) => {
    const line = `${kind} ${label}: ${p.ok ? `link ${ms(p.linkMs)} ms (sent in ${ms(p.sent)} ms), draw ${ms(p.drawMs)} ms, draw with blending ${ms(p.blendMs)} ms${p.error ? `, GL error ${p.error}` : ''}` : `did not link: ${p.log}`}`;
    say(line);
    bench.json.push({ kind, label, ok: p.ok, linkMs: p.linkMs, sentMs: p.sent, drawMs: p.drawMs, blendMs: p.blendMs, error: p.error, ...extra });
  };
  async function make(name, vertexOf = x => x, fragmentOf = x => x) {
    const prog = programs[name], [vertex, fragment] = uniqueSet(vertexOf(prog.vertex), fragmentOf(prog.fragment));
    const p = send(vertex, fragment);
    p.instanced = prog.vertex.includes('gl_InstanceID');
    if (await linked(p)) drawn(p, prog.targets);
    return p;
  }

  async function run() {
    say(`device ${navigator.userAgent}`);
    say(`renderer ${gl.getParameter(gl.RENDERER)}; KHR_parallel_shader_compile ${ext ? 'yes' : 'no'}; budget ${budgetS} s`);
    const live = Object.keys(programs);
    // a. one at a time
    let alone = 0;
    if (parts.includes('alone')) {
      for (const name of live) {
        const p = await make(name);
        record('alone', name, p);
        if (p.ok) alone += p.linkMs;
        drop(p);
      }
      say(`alone: the links add up to ${ms(alone)} ms`);
    }
    // b. all at once
    if (parts.includes('together')) await together(live, alone);
    // c. the heavy ones, a part changed in each
    if (parts.includes('variants')) await changed();
    say(`the run took ${ms((now() - t0) / 1000)} s`);
  }
  /** Send all the programs at once and wait for each. */
  async function together(live, alone) {
    const sentAt = now(), all = live.map(name => {
      const prog = programs[name], [vertex, fragment] = uniqueSet(prog.vertex, prog.fragment), p = send(vertex, fragment);
      p.name = name; p.instanced = prog.vertex.includes('gl_InstanceID');
      return p;
    });
    const sentIn = now() - sentAt, left = new Set(all);
    while (left.size) {
      for (const p of [...left]) if (finished(p)) { gl.getProgramParameter(p.prog, gl.LINK_STATUS); p.doneAt = now() - sentAt; left.delete(p); }
      if (left.size) await tick();
    }
    const wall = now() - sentAt;
    all.sort((a, b) => a.doneAt - b.doneAt);
    say(`together: ${live.length} programs sent in ${ms(sentIn)} ms, all linked after ${ms(wall)} ms (alone they add up to ${ms(alone)} ms)`);
    say(`together: done at ${all.map(p => `${p.name} ${ms(p.doneAt)}`).join(', ')} ms`);
    bench.json.push({ kind: 'together', wallMs: wall, sentMs: sentIn, aloneMs: alone, doneAt: Object.fromEntries(all.map(p => [p.name, p.doneAt])) });
    all.forEach(p => { p.linkMs = p.doneAt; p.ok = gl.getProgramParameter(p.prog, gl.LINK_STATUS); });
    const drawnAt = now();
    for (const p of all) if (p.ok) drawn(p, programs[p.name].targets);
    say(`together: the first draws of all, one after another, took ${ms(now() - drawnAt)} ms`);
    all.forEach(drop);
  }
  /** The heavy programs made with one part changed each. */
  async function changed() {
    let skipped = 0;
    for (const [name, stage] of [['cover', 'fragment'], ['land', 'fragment'], ['marks', 'fragment'], ['members', 'vertex'], ['reach', 'fragment']].filter(([name]) => heavy.includes(name))) {
      const list = variants(programs[name][stage]);
      say(`variants of ${name} (${stage}): ${list.length} to make`);
      let base = null;
      for (const [label, text] of list) {
        if (now() - t0 > budgetS * 1000) { skipped++; continue; }
        const p = await make(name, stage === 'vertex' ? () => text : x => x, stage === 'fragment' ? () => text : x => x);
        if (label === 'as it is') base = p.linkMs;
        record('variant', `${name} ${label}`, p, { shader: name, stage, base });
        if (p.ok && base) say(`  (${name}: ${label}: the link is ${ms((100 * p.linkMs) / base)}% of the link of the shader as it is)`);
        drop(p);
      }
    }
    if (skipped) say(`variants not made, out of time: ${skipped}`);
  }
  bench.start = () => run().then(() => { bench.done = true; }, e => { bench.error = String(e && e.stack || e); bench.done = true; });
  return bench;
}
