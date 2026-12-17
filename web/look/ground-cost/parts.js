// The check and the cost of the ground program's variants (web/shaders/land.wgsl `variant`), put at the end of the page's script after bench.js. `window.__gp.run` takes the
// plates of each place and size (places.json, as bench.js) and logs what each holds (the parts it needs, the share of its tiles in a pond). Each plate is drawn with the whole program, with the variant
// (`alts`: names; none: the one the page chooses, ground-parts.ts `groundProgram`) and with the whole program again; the four targets are compared byte for byte. A byte is a real difference only where the whole program
// draws it the same twice and the variant draws another, and only a plate that needs none of the parts the variant leaves out counts: the run ends in `failed` for one. The whole program and each variant are timed too.
window.__gp = (() => {
  const gc = window.__gc, RESULT = [];
  const log = text => gc.log.push(text);
  const median = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
  const st = () => map.st;

  /** The ground's targets as bytes. */
  const read = () => gc.targets().map(t => st().gpu.readNow(t));
  /** Between a draw of the whole program `a`, the draw `b` of a variant and a second draw `c` of the whole program, per target: the largest difference of a byte of `b` from `a` where `c` agrees with `a` (a real difference: the whole program draws the byte the same twice, the variant draws another),
   * how many such bytes, and how many bytes the whole program draws differently twice (moving water: a draw is not the same twice). */
  const differ = (a, b, c) => a.map((x, k) => {
    let max = 0, count = 0, moving = 0;
    const y = b[k], z = c[k];
    for (let i = 0; i < x.length; i++) {
      if (x[i] !== z[i]) { moving++; continue; }
      const d = Math.abs(x[i] - y[i]);
      if (d > 0) { count++; if (d > max) max = d; }
    }
    return { max, count, moving };
  });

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

  /** What the tiles of a plate hold: for each tile its depth, the share of its texels in a pond and the share that name a channel's sample (the texels the page's `Holds` is made from). */
  function tilesOf(p) {
    return plateGround(st().grid, p.at).map(t => {
      const lie = st().land.tiles.kept.get(keyOf(t.depth, t.x, t.y))?.lie;
      if (!lie) return { depth: t.depth, kept: false };
      return { depth: t.depth, kept: true, pond: +(lie.pond.reduce((n, v) => n + (v >= 0 ? 1 : 0), 0) / lie.pond.length).toFixed(3), ponds: [...new Set(lie.pond)].filter(v => v >= 0).slice(0, 4), ponded: lie.ponded, named: lie.code.reduce((n, v) => n + (v > 0 ? 1 : 0), 0), nearest: +lie.line.reduce((m, v) => Math.min(m, v), Infinity).toFixed(1) };
    });
  }
  /** The name of a set of parts. */
  const nameOf = needs => needs.length ? needs.join('+') : 'none';

  /** The table of one run: for each place and size, how many plates need each set of parts, the plates the check ran on (those that need none of the parts the variant leaves out), the largest real difference and how many bytes differ really, and the ms a plate by program. */
  const table = rows => ['| place | size | texel m | plates | needs (plates) | variant | checked | real diff max | real diff bytes | moving bytes | ms by program |', '|---|---|---:|---:|---|---|---:|---:|---:|---:|---|',
    ...rows.flatMap(r => r.alts.map(a => `| ${r.place} | ${r.size} | ${r.texel_m.toFixed(3)} | ${r.plates} | ${Object.entries(r.needs).map(([k, v]) => `${k} ${v}`).join(', ')} | ${a.label} | ${a.checked} | ${a.max} | ${a.count} | ${a.moving} | ${Object.entries(r.ms).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ')} |`))].join('\n');

  /** `opts`: n plates, repeats, places and sizes (names), `time` (false: no timing), `alts` (the variants every plate is drawn with and checked against the whole program, names; default the one the page chooses), `spots` (places of our own: [{ name, x, y }], squares, in place of places.json's). */
  async function run(opts) {
    const o = { n: 6, repeats: 3, places: null, sizes: gc.SIZES.map(s => s[0]), time: true, alts: null, ...opts };
    const year = window.__ew.world.meta.frames[0].year, at = o.spots ? { places: o.spots } : window.__gcPlaces.find(w => Math.abs(w.year - year) < 0.05);
    if (!at) throw new Error(`no places for the world of year ${year}`);
    log(`ground parts: world year ${year.toFixed(2)}, ${o.n} plates a set, renderer ${st().gpu.back.about()}, variants ${(await made()).join(', ')}, flood textures hold something: ${st().land.flows.flooded}`);
    let wrong = 0;
    for (const place of at.places) {
      if (o.places && !o.places.includes(place.name)) continue;
      for (const [sizeName, target] of gc.SIZES) {
        if (!o.sizes.includes(sizeName)) continue;
        const depth = gc.depthOf(target), g = st().grid;
        await gc.view(place.x, place.y, depth);
        const list = gc.platesAt(place.x, place.y, depth, o.n);
        if (!list.length) { log(`${place.name} ${sizeName}: no plate`); continue; }
        const row = { place: place.name, size: sizeName, depth, texel_m: texelM(g, depth), plates: list.length, needs: {}, alts: [], ms: {}, tiles: [] };
        const names = o.alts ?? [null];
        const stat = names.map(name => ({ name, label: name ?? 'chosen', checked: 0, max: 0, count: 0, moving: 0 }));
        for (const p of list) {
          const needs = st().land.partsOf(groundReads(g, p.at, st().land.tiles.map.cell_m), gc.mppOf(p));
          row.needs[nameOf(needs)] = (row.needs[nameOf(needs)] ?? 0) + 1;
          row.tiles.push({ at: p.at, needs, tiles: tilesOf(p) });
          gc.force('land'); gc.drawGround(p); const whole = read();
          for (const a of stat) {
            gc.force(a.name); gc.drawn.length = 0; gc.drawGround(p); const used = gc.drawn[gc.drawn.length - 1], mine = read();
            gc.force('land'); gc.drawGround(p); const again = read();
            const prog = a.name ?? used, left = programs()[prog]?.without ?? [], needed = left.some(x => needs.includes(x));
            const d = differ(whole, mine, again);
            const real = d.reduce((n, x) => n + x.count, 0), max = d.reduce((m, x) => Math.max(m, x.max), 0), moving = d.reduce((n, x) => n + x.moving, 0);
            if (!needed) { a.checked++; a.max = Math.max(a.max, max); a.count += real; if (real) { wrong++; log(`DIFFERENT: ${place.name} ${sizeName} plate ${JSON.stringify(p.at)} needs ${nameOf(needs)}, drawn with ${prog}: largest ${d.map(x => x.max).join(',')}, bytes ${d.map(x => x.count).join(',')}`); } }
            a.moving += moving;
          }
        }
        if (o.time) {
          const best = name => { gc.force(name); gc.once(list.slice(0, 1)); return median(Array.from({ length: o.repeats }, () => gc.once(list)[0])) / list.length; };
          row.ms.land = best('land');
          for (const a of stat) if (a.name && a.name !== 'land') row.ms[a.name] = best(a.name);
        }
        gc.force(null);
        row.alts = stat;
        RESULT.push(row);
        log(`${place.name} ${sizeName} (depth ${depth}, ${row.texel_m.toFixed(3)} m): needs ${JSON.stringify(row.needs)}; ${stat.map(a => `${a.label}: checked ${a.checked}, real diff max ${a.max} bytes ${a.count} (moving ${a.moving})`).join('; ')}; ms ${JSON.stringify(row.ms)}`);
        log(`  tiles ${JSON.stringify(row.tiles.map(t => t.tiles.map(x => x.kept ? `d${x.depth} pond ${x.pond} named ${x.named}, nearest line ${x.nearest} m` : `d${x.depth} gone`)))}`);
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
