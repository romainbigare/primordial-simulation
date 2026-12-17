// The check and the cost of the ground program's variants (web/shaders/land.wgsl `variant`), put at the end of the page's script after bench.js. `window.__gp.run` takes the
// plates of each place and size (places.json, as bench.js), draws the ground of each with the whole program and with the program the page chooses
// (ground-parts.ts `groundProgram`), compares every byte of the four targets, and times both. A byte that differs is a plate the page draws differently with the variant: the run says so and ends in `failed`.
window.__gp = (() => {
  const gc = window.__gc, RESULT = [];
  const log = text => gc.log.push(text);
  const median = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
  const st = () => map.st;

  /** The ground's targets as bytes. */
  const read = () => gc.targets().map(t => st().gpu.readNow(t));
  /** The largest difference of one byte between two sets of reads. */
  const differ = (a, b) => a.map((x, k) => { let m = 0; const y = b[k]; for (let i = 0; i < x.length; i++) { const d = Math.abs(x[i] - y[i]); if (d > m) m = d; } return m; });

  /** Wait until every variant of the ground program is made. */
  async function made() {
    const variants = groundVariants(), t0 = performance.now();
    while (!variants.every(v => st().gpu.ready(v))) {
      if (performance.now() - t0 > 36e5) throw new Error('a variant of the ground program was not made');
      variants.forEach(v => st().gpu.warm(v, true));
      await gc.sleep(500);
    }
    return variants;
  }

  /** The table of one run: for each place and size, the plates by the program chosen, the largest differences and the ms a plate. */
  const table = rows => ['| place | size | texel m | plates | chosen | largest difference (colour, water a, water b, snow) | whole ms | chosen ms | gain |', '|---|---|---:|---:|---|---|---:|---:|---:|',
    ...rows.map(r => `| ${r.place} | ${r.size} | ${r.texel_m.toFixed(3)} | ${r.plates} | ${Object.entries(r.chosen).map(([k, v]) => `${k} ${v}`).join(', ')} | ${r.largest.join(', ')} | ${r.whole_ms.toFixed(1)} | ${r.chosen_ms.toFixed(1)} | ${(100 * (1 - r.chosen_ms / r.whole_ms)).toFixed(0)}% |`)].join('\n');

  /** `opts`: n plates, repeats, places and sizes (names), `time` (false: no timing), `spots` (places of our own: [{ name, x, y }], squares, in place of places.json's). */
  async function run(opts) {
    const o = { n: 6, repeats: 3, places: null, sizes: gc.SIZES.map(s => s[0]), time: true, ...opts };
    const year = window.__ew.world.meta.frames[0].year, at = o.spots ? { places: o.spots } : window.__gcPlaces.find(w => Math.abs(w.year - year) < 0.05);
    if (!at) throw new Error(`no places for the world of year ${year}`);
    log(`ground parts: world year ${year.toFixed(2)}, ${o.n} plates a set, renderer ${st().gpu.back.about()}, variants ${(await made()).join(', ')}`);
    let wrong = 0;
    for (const place of at.places) {
      if (o.places && !o.places.includes(place.name)) continue;
      for (const [sizeName, target] of gc.SIZES) {
        if (!o.sizes.includes(sizeName)) continue;
        const depth = gc.depthOf(target), g = st().grid;
        await gc.view(place.x, place.y, depth);
        const list = gc.platesAt(place.x, place.y, depth, o.n);
        if (!list.length) { log(`${place.name} ${sizeName}: no plate`); continue; }
        const row = { place: place.name, size: sizeName, depth, texel_m: texelM(g, depth), plates: list.length, chosen: {}, largest: [0, 0, 0, 0], plate_chosen: [] };
        for (const p of list) {
          gc.force('land'); gc.drawGround(p); const whole = read();
          gc.force(null); gc.drawn.length = 0; gc.drawGround(p); const name = gc.drawn[gc.drawn.length - 1], mine = read();
          row.chosen[name] = (row.chosen[name] ?? 0) + 1;
          row.plate_chosen.push([p.at.depth, p.at.x, p.at.y, name]);
          const d = differ(whole, mine);
          row.largest = row.largest.map((m, k) => Math.max(m, d[k]));
          if (d.some(x => x > 0)) { wrong++; log(`DIFFERENT: ${place.name} ${sizeName} plate ${JSON.stringify(p.at)} drawn with ${name}: ${d.join(', ')}`); }
        }
        if (o.time) {
          const best = name => { gc.force(name); gc.once(list.slice(0, 1)); return median(Array.from({ length: o.repeats }, () => gc.once(list)[0])) / list.length; };
          row.whole_ms = best('land'); row.chosen_ms = best(null);
        } else { row.whole_ms = row.chosen_ms = 1; }
        gc.force(null);
        RESULT.push(row);
        log(`${place.name} ${sizeName} (depth ${depth}, ${row.texel_m.toFixed(3)} m): ${JSON.stringify(row.chosen)} largest ${row.largest.join(',')} whole ${row.whole_ms.toFixed(1)} chosen ${row.chosen_ms.toFixed(1)} ms a plate`);
      }
    }
    window.__gpResult = RESULT;
    log('\n' + table(RESULT));
    log(wrong ? `failed: ${wrong} plates differ` : 'every plate is the same');
    return RESULT;
  }
  window.__gpTables = () => table(RESULT);
  return { run, result: RESULT };
})();
