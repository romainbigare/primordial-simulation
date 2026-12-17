// The tables of the ground-cost bench, made from its rows (`__gc.run`): plain text (markdown tables). Self-contained, so the page can print them
// (`window.__gcTables = (<this function>)`) and node can too (`report.mjs`). `rows`: [{ place, size, plates, texel_m, ms: {variant: ms a plate}, hidden }], `sizes`
// the order of the sizes, `statics`: the size of each variant's program (static.json).
(rows, statics, partNames, sizeNames) => {
  const f = (x, d = 1) => (x === undefined || Number.isNaN(x) ? '-' : x.toFixed(d));
  const places = [...new Set(rows.map(r => r.place))], at = (p, s) => rows.find(r => r.place === p && r.size === s);
  const table = (head, body) => [`| ${head.join(' | ')} |`, `|${head.map((_, i) => (i ? '---:' : '---')).join('|')}|`, ...body.map(r => `| ${r.join(' | ')} |`)].join('\n');
  const out = [];
  out.push('### The ground pass of a plate, ms (the best of the sets; a plate is 258 x 258 texels)', table(['place', ...sizeNames.map(s => `${s} (${f(at(places[0], s)?.texel_m, 3)} m)`)], places.map(p => [p, ...sizeNames.map(s => { const r = at(p, s); return r ? f(r.ms.base) : '-'; })])));
  out.push('', '### The share of the texels the cover hides (trees\' marks over 0.9 | the ground\'s plants over 0.9 | either)', table(['place', ...sizeNames], places.map(p => [p, ...sizeNames.map(s => { const h = at(p, s)?.hidden; return h ? `${f(100 * h.marks, 0)} / ${f(100 * h.field, 0)} / ${f(100 * h.either, 0)} %` : '-'; })])));
  for (const s of sizeNames) {
    const here = places.filter(p => at(p, s));
    if (!here.length) continue;
    out.push('', `### ${s}: ms a plate saved by turning a part off (base ms; then each part: ms saved, and its share of the base)`);
    const cells = (p, v) => { const r = at(p, s); return r?.ms[v] === undefined ? '-' : `${f(r.ms.base - r.ms[v])} (${f(100 * (r.ms.base - r.ms[v]) / r.ms.base, 0)}%)`; };
    out.push(table(['part', ...here], [['base ms', ...here.map(p => f(at(p, s).ms.base))], ...partNames.map(v => [v, ...here.map(p => cells(p, v))])]));
    out.push('', `${s}: the program cut after a stage (ms a plate that is left)`);
    out.push(table(['stage', ...here], [['land_spots alone', ...here.map(p => f(at(p, s).ms.stage_spots))], ['+ ground_for (no liquid colour, no style)', ...here.map(p => f(at(p, s).ms.stage_ground))], ['whole', ...here.map(p => f(at(p, s).ms.base))]]));
  }
  if (statics) {
    out.push('', '### What each part is, in code (GLSL of the ground program after the part is off; WGSL lines of the part\'s own files)');
    const base = statics.base;
    out.push(table(['part', 'WGSL lines', 'GLSL lines off', 'texture reads off', 'loops off'], partNames.map(v => { const s = statics[v]; return [v, String(s?.wgsl ?? '-'), s ? String(base.lines - s.lines) : '-', s ? String(base.reads - s.reads) : '-', s ? String(base.loops - s.loops) : '-']; })));
    out.push('', `base program: ${base.lines} GLSL lines, ${base.reads} texture reads, ${base.loops} loops`);
  }
  return out.join('\n');
}
