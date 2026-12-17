// The plates' bench, put at the end of the page's script after bench.js (ground-cost/dist.mjs `assemblePlates`): `window.__gp.run` draws whole plates again in their own slots by the page's own code (`startPlate`, `drawPlate`:
// the marks, the ground, and what lays the marks over it), times each draw to the GPU's end, and keeps the bytes of the plate's layers (`window.__gpDump`, base64 by plate and layer) to be compared with another build's.
// Bench only: a plate drawn again is the plate it was (a plate is a function of its place, version and assets).
window.__gp = (() => {
  const LOG = window.__gcLog = [], RESULT = window.__gcResult = [], DUMP = window.__gpDump = {};
  const log = text => { LOG.push(text); console.log('[gp] ' + text); };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const median = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
  const st = () => map.st;
  const b64 = a => { let s = ''; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };

  /** Put the camera at square (x, y) with one drawn pixel to a texel of plate depth `depth` (the bench's `view`), saying every half minute what the map waits for and what errors the page told. */
  async function view(x, y, depth) {
    const s = st(), g = s.grid, cv = document.getElementById('cv'), m = texelM(g, depth) / s.drawnDpr(), sc = g.map.cell_m / m;
    window.__ew.between.hold(1, 0);
    s.cam = { s: sc, ox: cv.clientWidth / 2 - x * sc, oy: cv.clientHeight / 2 - y * sc }; s.fitted = false; map.invalidate();
    let calm = 0, said = 0; const t0 = performance.now();
    while (calm < 4) {
      if (performance.now() - t0 > 3.6e6) throw new Error('the view did not settle');
      calm = map.settled() && map.programsMade() ? calm + 1 : 0;
      if (performance.now() - said > 30000) { said = performance.now(); log(`  waiting ${((said - t0) / 1000).toFixed(0)} s: ${map.unsettled().join(', ')} programs ${map.programsMade()} errors ${JSON.stringify((window.__errs || []).slice(0, 3))}`); }
      await sleep(250);
    }
    return { ms: performance.now() - t0 };
  }

  /** The moment at `m` with the real time stood still, so two runs draw the water's surface alike (a plate is drawn at the real time now). */
  const still = m => ({ ...m, realS: 0, ms: 0 });

  /** The `k` squares with the most tall crowns (the share of their ground the kinds of plants 3 m tall and over cover: device.mjs `findForest`), the most first. */
  function forests(k) {
    const { K, TABLE_ROW } = window.__ew.layout, mt = window.__ew.world.meta, c = window.__ew.live.cells, rows = c.rows, all = [];
    for (let y = 0; y < mt.h; y++) for (let x = 0; x < mt.w; x++) {
      const base = c.of[y * mt.w + x] * c.len;
      if (rows[base + TABLE_ROW.land] < 0.99) continue;
      let tall = 0;
      for (let q = 0; q < c.kinds; q++) {
        const at = base + c.kindsAt + q * mt.tiles.kind_row;
        if (rows[at + K.root] >= 0 && rows[at + K.kg] > 0 && rows[at + K.height] >= 3) tall += rows[at + K.cover];
      }
      all.push([`forest${x}x${y}`, x + 0.5, y + 0.5, tall]);
    }
    return all.sort((a, b) => b[3] - a[3]).slice(0, k);
  }

  /** Draw plate `p` again whole, in its slot: the ms to the GPU's end (the ground and the marks, and what lays them together), once its marks are decided. */
  async function redraw(p) {
    const s = st(), gpu = s.gpu, version = s.versions.of(p.version) ?? s.versions.shown, d = new PlateDrawing(p.slot, p.at, p.version), moment = still(momentOf(version));
    for (let i = 0; !startPlate(s, gpu, d, moment, version, () => 0); i++) { if (i > 600) throw new Error('the plate does not begin'); await sleep(100); }
    while (!d.decided) { decidePlate(s, gpu, d, 1e9); await sleep(0); }
    const t0 = performance.now();
    for (let i = 0; !drawPlate(s, gpu, d, PLATE_SIDE); i++) { if (i > 600) throw new Error('the plate does not draw'); await sleep(100); }
    gpu.readNow({ of: s.arrays.colour, layer: p.slot });
    return performance.now() - t0;
  }

  /** The ms of the parts of drawing plate `p` whole, each to the GPU's end (`flush`), of the page's new order: the marks into their picture, the ground in its two draws (`marked`) or in one, with no depth, as before the marks came first, and the marks laid over it. */
  async function phases(p) {
    const s = st(), gpu = s.gpu, version = s.versions.of(p.version) ?? s.versions.shown, d = new PlateDrawing(p.slot, p.at, p.version), moment = still(momentOf(version));
    for (let i = 0; !startPlate(s, gpu, d, moment, version, () => 0); i++) { if (i > 600) throw new Error('the plate does not begin'); await sleep(100); }
    while (!d.decided) { decidePlate(s, gpu, d, 1e9); await sleep(0); }
    const clip = [0, 0, PLATE_SIDE, PLATE_SIDE], flush = () => gpu.readNow({ of: s.arrays.colour, layer: p.slot }), marked = s.layer !== null && d.covers.some(m => m), out = {};
    const time = (name, f) => { const t0 = performance.now(); f(); flush(); out[name] = performance.now() - t0; };
    const ground = m => () => drawMap(s, gpu, mapTarget(s, d, clip, m), d.xs, d.k, d.k, [PLATE_SIDE, PLATE_SIDE], { cam: { ...d.cam, ox: d.xs[0] }, page: pageOf(s, d.at), moment, cover: d.cover, land: d.land, fields: d.fields }).end();
    flush();
    if (marked) time('marks', () => drawCover(s, gpu, d, clip));
    time('ground', ground(marked));
    time('ground one draw', ground(false));
    // (Each of the two draws alone, the other let go: where the depth test lets a pixel go without its shader, each costs its share of the pixels.)
    const pass = gpu.pass.bind(gpu), nothing = { draw() {}, end() {} };
    if (marked) for (const [name, skip] of [['below only', 'above'], ['above only', 'below']]) {
      gpu.pass = (t, c, cl, depth) => (depth === skip ? nothing : pass(t, c, cl, depth));
      try { time(name, ground(true)); } finally { delete gpu.pass; }
    }
    if (marked) time('over', () => layCover(s, gpu, d, clip));
    out.marked = marked;
    return out;
  }

  /** The layers of the plate in slot `slot` as bytes, by name. */
  function layers(slot) {
    const s = st(), a = s.arrays, gpu = s.gpu, out = { colour: gpu.readNow({ of: a.colour, layer: slot }), snow: gpu.readNow({ of: a.snow, layer: slot }) };
    const trees = a.side(slot), water = a.water(slot);
    if (trees) out.trees = gpu.readNow({ of: a.trees, layer: trees });
    if (water !== null) { out.motionA = gpu.readNow({ of: a.motionA, layer: water }); out.motionB = gpu.readNow({ of: a.motionB, layer: water }); }
    return out;
  }

  /** `opts`: n plates a place, repeats, places [[name, x, y]], sizes (names of `__gc.SIZES`), least: the `COVERED_LEAST` values to draw each plate with (the page of `assemblePlates` reads `window.__gpLeast` in its place; the first is the one the keys have no suffix for, the others end in `@value`). */
  async function run(opts) {
    const o = { n: 4, repeats: 3, least: [null], places: [], sizes: window.__gc.SIZES.map(z => z[0]), ...opts }, gc = window.__gc;
    log(`plates: ${o.n} plates a place, ${o.repeats} repeats, renderer ${st().gpu.back.about()}, dpr ${st().drawnDpr()}`);
    const places = [...o.places, ...(o.forests ? forests(o.forests) : [])];
    if (o.forests) log(`forests: ${places.slice(o.places.length).map(f => f.join(' ')).join('; ')}`);
    for (const [name, x, y] of places) for (const [size, target] of gc.SIZES) {
      if (!o.sizes.includes(size)) continue;
      const depth = gc.depthOf(target), g = st().grid;
      log(`${name} ${size}: the view`);
      const seen = await view(x, y, depth);
      log(`${name} ${size}: settled in ${(seen.ms / 1000).toFixed(0)} s`);
      const list = gc.platesAt(x, y, depth, o.n);
      if (!list.length) { log(`${name} ${size}: no plate`); continue; }
      const ms = o.least.map(() => []);
      for (const p of list) {
        for (const [v, least] of o.least.entries()) {
          window.__gpLeast = least ?? undefined;
          const runs = [];
          for (let r = 0; r < o.repeats; r++) runs.push(await redraw(p));
          ms[v].push(Math.min(...runs));
          for (const [layer, bytes] of Object.entries(layers(p.slot))) DUMP[`${name}/${size}/${p.at.depth}/${p.at.x}/${p.at.y}/${layer}${v === 0 ? '' : '@' + least}`] = b64(bytes);
        }
      }
      window.__gpLeast = undefined;
      if (o.phases) for (const p of list) { const best = {}; for (let r = 0; r < o.repeats; r++) { const x = await phases(p); for (const [k, v] of Object.entries(x)) best[k] = typeof v === 'number' ? Math.min(best[k] ?? Infinity, v) : v; } log(`${name} ${size} plate ${p.at.x},${p.at.y} phases (ms, marked ${best.marked}): ${Object.entries(best).filter(([, v]) => typeof v === 'number').map(([k, v]) => `${k} ${v.toFixed(0)}`).join(', ')}`); }
      const row = { place: name, size, depth, texel_m: texelM(g, depth), plates: list.map(p => [p.at.depth, p.at.x, p.at.y]), least: o.least, ms };
      RESULT.push(row);
      log(`${name} ${size} (depth ${depth}, ${row.texel_m.toFixed(3)} m): ${o.least.map((l, v) => `least ${l}: ${ms[v].map(m => m.toFixed(0)).join(' ')}`).join('; ')} ms a plate (best of ${o.repeats})`);
    }
    window.__gcResult = RESULT;
    log('done');
    return RESULT;
  }

  return { run, redraw, layers };
})();
