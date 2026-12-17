// The plates' bench, put at the end of the page's script after bench.js (ground-cost/dist.mjs `assemblePlates`): `window.__gp.run` draws whole plates again in their own slots by the page's own code (`startPlate`, `drawPlate`:
// the marks, the ground, and what lays the marks over it), times each draw to the GPU's end, and keeps the bytes of the plate's layers (`window.__gpDump`, base64 by plate and layer) to be compared with another build's.
// Bench only: a plate drawn again is the plate it was (a plate is a function of its place, version and assets).
window.__gp = (() => {
  const LOG = window.__gcLog = [], RESULT = [], DUMP = window.__gpDump = {};
  const log = text => { LOG.push(text); console.log('[gp] ' + text); };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const median = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
  const st = () => map.st;
  const b64 = a => { let s = ''; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };

  /** Draw plate `p` again whole, in its slot: the ms to the GPU's end (the ground and the marks, and what lays them together), once its marks are decided. */
  async function redraw(p) {
    const s = st(), gpu = s.gpu, version = s.versions.of(p.version) ?? s.versions.shown, d = new PlateDrawing(p.slot, p.at, p.version), moment = momentOf(version);
    for (let i = 0; !startPlate(s, gpu, d, moment, version, () => 0); i++) { if (i > 600) throw new Error('the plate does not begin'); await sleep(100); }
    while (!d.decided) { decidePlate(s, gpu, d, 1e9); await sleep(0); }
    const t0 = performance.now();
    for (let i = 0; !drawPlate(s, gpu, d, PLATE_SIDE); i++) { if (i > 600) throw new Error('the plate does not draw'); await sleep(100); }
    gpu.readNow({ of: s.arrays.colour, layer: p.slot });
    return performance.now() - t0;
  }

  /** The layers of the plate in slot `slot` as bytes, by name. */
  function layers(slot) {
    const s = st(), a = s.arrays, gpu = s.gpu, out = { colour: gpu.readNow({ of: a.colour, layer: slot }), snow: gpu.readNow({ of: a.snow, layer: slot }) };
    const trees = a.side(slot), water = a.water(slot);
    if (trees) out.trees = gpu.readNow({ of: a.trees, layer: trees });
    if (water !== null) { out.motionA = gpu.readNow({ of: a.motionA, layer: water }); out.motionB = gpu.readNow({ of: a.motionB, layer: water }); }
    return out;
  }

  /** `opts`: n plates a place, repeats, places [[name, x, y]], sizes (names of `__gc.SIZES`). */
  async function run(opts) {
    const o = { n: 4, repeats: 3, sizes: window.__gc.SIZES.map(z => z[0]), ...opts }, gc = window.__gc;
    log(`plates: ${o.n} plates a place, ${o.repeats} repeats, renderer ${st().gpu.back.about()}, dpr ${st().drawnDpr()}`);
    for (const [name, x, y] of o.places) for (const [size, target] of gc.SIZES) {
      if (!o.sizes.includes(size)) continue;
      const depth = gc.depthOf(target), g = st().grid;
      log(`${name} ${size}: the view`);
      const seen = await gc.view(x, y, depth);
      log(`${name} ${size}: settled in ${(seen.ms / 1000).toFixed(0)} s`);
      const list = gc.platesAt(x, y, depth, o.n);
      if (!list.length) { log(`${name} ${size}: no plate`); continue; }
      const ms = [];
      for (const p of list) {
        const runs = [];
        for (let r = 0; r < o.repeats; r++) runs.push(await redraw(p));
        ms.push(runs);
        for (const [layer, bytes] of Object.entries(layers(p.slot))) DUMP[`${name}/${size}/${p.at.depth}/${p.at.x}/${p.at.y}/${layer}`] = b64(bytes);
      }
      const row = { place: name, size, depth, texel_m: texelM(g, depth), plates: list.map(p => [p.at.depth, p.at.x, p.at.y]), ms: ms.map(r => Math.min(...r)), med: ms.map(median) };
      RESULT.push(row);
      log(`${name} ${size} (depth ${depth}, ${row.texel_m.toFixed(3)} m): ${row.ms.map(m => m.toFixed(0)).join(' ')} ms a plate (best of ${o.repeats})`);
    }
    window.__gcResult = RESULT;
    log('done');
    return RESULT;
  }

  return { run, redraw, layers };
})();
