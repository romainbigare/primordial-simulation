// The ground-cost bench, put at the end of the page's script by web/look/ground-cost/ (it reads the page's own modules by name: the map, its plates and its
// draw of the ground). `window.__gc` draws the ground pass of N plates (`drawMap` into spare textures: the page's own ground draw, with its ground tiles, cover and
// detail, no plant marks) in a place at a size once for each variant of the ground program (window.__gcVariants: parts.mjs), waits for the GPU with a read of the
// target, and keeps the best of the repeats, ms a plate (and the median). Bench only: the page's own plates are never written.
window.__gc = (() => {
  const LOG = [], RESULT = [];
  window.__gcLog = LOG;
  const log = text => { LOG.push(text); console.log('[gc] ' + text); const pre = document.getElementById('gc-log'); if (pre) { pre.textContent += text + '\n'; pre.scrollTop = pre.scrollHeight; } };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const median = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
  const st = () => map.st;

  /** The sizes: the plate depth whose texel is nearest each target, m (`texelM`). */
  const SIZES = [['fine', 0.06], ['middle', 0.5], ['coarse', 4]];
  const depthOf = target => {
    const g = st().grid; let best = null;
    for (let d = g.meta.depths[0]; d <= g.top; d++) if (best === null || Math.abs(Math.log(texelM(g, d) / target)) < Math.abs(Math.log(texelM(g, best) / target))) best = d;
    return best;
  };

  /** Put the camera at square (x, y) with one drawn pixel to a texel of plate depth `depth`, wait until the map is settled and every plate of the view whole. */
  async function view(x, y, depth) {
    const s = st(), g = s.grid, cv = document.getElementById('cv'), m = texelM(g, depth) / s.drawnDpr(), sc = g.map.cell_m / m;
    window.__ew.between.hold(1, 0);
    s.cam = { s: sc, ox: cv.clientWidth / 2 - x * sc, oy: cv.clientHeight / 2 - y * sc }; s.fitted = false; map.invalidate();
    let calm = 0; const t0 = performance.now();
    while (calm < 4) {
      if (performance.now() - t0 > 1.2e6) throw new Error('the view did not settle');
      calm = map.settled() && map.programsMade() ? calm + 1 : 0;
      await sleep(250);
    }
    return { fine: window.__ew.levels(sc * s.drawnDpr()).fine, ms: performance.now() - t0 };
  }

  /** The `n` whole plates of `depth` in the store nearest to square (x, y). */
  function platesAt(x, y, depth, n) {
    const s = st(), g = s.grid, out = [];
    for (let i = 0; i < s.store.size; i++) {
      const sl = s.store.slot(i);
      if (!sl || !sl.whole || sl.aside || sl.at.depth !== depth) continue;
      const [x0, y0, x1, y1] = squaresOfPlate(g, sl.at);
      out.push({ slot: i, at: sl.at, version: sl.version, d: Math.hypot((x0 + x1) / 2 - x, (y0 + y1) / 2 - y) });
    }
    return out.sort((a, b) => a.d - b.d).slice(0, n);
  }

  /** The spare targets the ground is drawn into: a colour layer, the two of the water's numbers and the snow's (as the plates' arrays hold them). */
  let spare = null;
  const targets = () => spare ??= [['bench colour', 'rgba8unorm'], ['bench water a', 'rgba8unorm'], ['bench water b', 'rgba8unorm'], ['bench snow', 'rg8unorm']].map(([l, f]) => s_gpu().texture(l, PLATE_SIDE, PLATE_SIDE, f, 1, 1, true));
  const s_gpu = () => st().gpu;

  /** The ground program every draw of the ground is made with (null: the page's own choice, ground-parts.ts `groundProgram`), and the names the page chose, in order. */
  let forced = null;
  const drawn = [];
  let wrapped = false;
  function wrapPass() {
    if (wrapped) return;
    wrapped = true;
    const gpu = s_gpu(), pass = gpu.pass.bind(gpu);
    gpu.pass = (...args) => {
      const q = pass(...args), draw = q.draw;
      q.draw = (name, d, blend) => { if (name.startsWith('land')) drawn.push(name); return draw(forced && name.startsWith('land') ? forced : name, d, blend); };
      return q;
    };
  }
  const force = name => { wrapPass(); forced = name; };

  /** Draw the ground of plate `p` (the page's `drawPlate` ground step, over all its rows) into the spare targets. */
  function drawGround(p) {
    const s = st(), g = s.grid, gpu = s.gpu, [c, a, b, snow] = targets(), dpr = s.drawnDpr();
    const { cam, k } = plateCamera(g, p.at, dpr), version = s.versions.of(p.version) ?? s.versions.shown;
    const cover = s.land && s.layer ? s.layer.record(version.cover, cam.s, k) : null, xs = copiesAt(s, cam, k);
    const page = s.land.tiles.pageFor(plateGround(g, p.at)[0].depth, plateRect(g, p.at));
    const into = c, data = [a, b, snow];
    drawMap(s, gpu, { into, clear: [...openSea(), 1], clip: [0, 0, PLATE_SIDE, PLATE_SIDE], data, copies: [] }, xs, k, k, [PLATE_SIDE, PLATE_SIDE], { cam: { ...cam, ox: xs[0] }, page, reads: groundReads(g, p.at, s.land.tiles.map.cell_m), moment: momentOf(version), cover, land: version.land, fields: version.fields }).end();
    return into;
  }

  /** The programs of the variants made and set up in the renderer (`linked`, as `land_<name>`); `select` puts one in the place of the page's `land`. */
  const linker = () => st().gpu.back.programs;
  function makeVariants() {
    for (const [name, p] of Object.entries(window.__gcVariants)) SHADERS['land_' + name] = p;
  }
  const select = name => { const l = linker(); if (!l.linked.get('land_' + name)) l.link('land_' + name); l.linked.set('land', l.linked.get('land_' + name)); };

  /** The ms of drawing the plates `list` once, to the GPU's end (a read of the first target), and the part of it the page's thread spent. */
  function once(list) {
    const gpu = s_gpu(), t0 = performance.now();
    let into = null;
    for (const p of list) into = drawGround(p);
    const t1 = performance.now();
    gpu.readNow(into);
    return [performance.now() - t0, t1 - t0];
  }

  /** The share of the content texels of each plate of `list` whose trees' cover (the marks' alpha) is over `over`, and, from the probe variant (the ground's own plants share), those whose plants share is. */
  function hidden(list, over) {
    const s = st(), side = PLATE_SIDE, from = PLATE_GUTTER, to = side - PLATE_GUTTER;
    let marks = 0, field = 0, either = 0, total = 0;
    select('probe');
    for (const p of list) {
      const layer = s.arrays.side(p.slot), t = layer ? s.gpu.readNow({ of: s.arrays.trees, layer }) : null;
      const r = s_gpu().readNow(drawGround(p));
      for (let y = from; y < to; y++) for (let x = from; x < to; x++) {
        const i = 4 * (y * side + x), m = t ? t[i + 3] / 255 > over : false, f = r[i] / 255 > over;
        marks += +m; field += +f; either += +(m || f); total++;
      }
    }
    select('base');
    return { marks: marks / total, field: field / total, either: either / total };
  }

  /** The whole table. `opts`: n plates, repeats, places (names), sizes (names), variants (names), the places by world. */
  async function run(opts) {
    const o = { n: 16, repeats: 5, variants: Object.keys(window.__gcVariants).filter(v => v !== 'probe'), sizes: SIZES.map(s => s[0]), places: null, ...opts };
    const world = window.__ew.world, year = world.meta.frames[0].year, at = window.__gcPlaces.find(w => Math.abs(w.year - year) < 0.05);
    if (!at) throw new Error(`no places for the world of year ${year}`);
    log(`ground cost: world year ${year.toFixed(2)}, ${o.n} plates a set, ${o.repeats} repeats, renderer ${s_gpu().back.about()}, dpr ${st().drawnDpr()}, screen ${window.screen.width}x${window.screen.height}`);
    makeVariants();
    force('land');
    for (const place of at.places) {
      if (o.places && !o.places.includes(place.name)) continue;
      for (const [sizeName, target] of SIZES) {
        if (!o.sizes.includes(sizeName)) continue;
        const depth = depthOf(target), g = st().grid, t0 = performance.now();
        const seen = await view(place.x, place.y, depth), list = platesAt(place.x, place.y, depth, o.n);
        if (!list.length) { log(`${place.name} ${sizeName}: no plate`); continue; }
        const row = { place: place.name, square: [place.x, place.y], size: sizeName, depth, texel_m: texelM(g, depth), plates: list.length, fine: seen.fine, settle_s: seen.ms / 1000, ms: {}, med: {}, cpu: {}, spread: {} };
        const runs = {};
        for (const v of o.variants) {   // (one variant at a time: with the programs taking turns, every draw makes its machine code again on the software renderer; the first draw makes it)
          select(v); once(list.slice(0, 1));
          runs[v] = Array.from({ length: o.repeats }, () => once(list));
        }
        for (const v of o.variants) {
          const ms = runs[v].map(x => x[0]);
          row.ms[v] = Math.min(...ms) / list.length; row.med[v] = median(ms) / list.length; row.cpu[v] = median(runs[v].map(x => x[1])) / list.length;
          row.spread[v] = (Math.max(...ms) - Math.min(...ms)) / list.length;
        }
        Object.assign(row, { hidden: hidden(list, 0.9) });
        select('base');
        RESULT.push(row);
        log(`${place.name} ${sizeName} (depth ${depth}, ${row.texel_m.toFixed(3)} m, ${list.length} plates, hidden ${(100 * row.hidden.either).toFixed(0)}%): base ${row.ms.base.toFixed(1)} ms a plate; ${o.variants.filter(v => v !== 'base').map(v => `${v} ${(row.ms.base - row.ms[v]).toFixed(1)}`).join(', ')}`);
      }
    }
    window.__gcResult = RESULT;
    if (window.__gcTables) log('\n' + window.__gcTables(RESULT, window.__gcStatics, window.__gcParts, SIZES.map(s => s[0])));
    log('done');
    return RESULT;
  }

  /** The metres a pixel of plate `p` takes (map-drawing.ts `mpp`). */
  const mppOf = p => { const s = st(), { cam, k } = plateCamera(s.grid, p.at, s.drawnDpr()); return s.cellM / (cam.s * k); };
  return { run, mppOf, log: LOG, result: RESULT, force, drawn, targets, view, platesAt, depthOf, SIZES, drawGround, once, makeVariants, select, hidden, sleep };
})();
