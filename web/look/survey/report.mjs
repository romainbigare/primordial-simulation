const metrics = {
  'Land area (km²)': t => t.land_area_km2,
  'Highest elevation (m)': t => t.elevation_m.max,
  'Elevation range (m)': t => t.elevation_m.range,
  'Gentle upland (km²)': t => t.gentle_upland.area_km2,
  'Largest connected upland (km²)': t => t.gentle_upland.regions.largest?.area_km2 ?? 0,
  'Upland width proxy (m)': t => t.gentle_upland.regions.any_usable_square_width_m ?? 0,
  'Upland–cliff adjacent edges': t => t.gentle_upland.adjacent_cliff_edges,
  'Largest high potential basin (km²)': t => t.basins.largest_high_potential_area_km2,
  'Largest potential basin (km²)': t => t.basins.largest_potential_area_km2,
  'Cliff area (km²)': t => t.cliffs.area_km2,
  'Coast edge (m)': t => t.coastline.edge_length_m,
  'Longest beach edge proxy (m)': t => t.coastline.longest_beach_length_proxy_m,
  'Maximum beach depth proxy (m)': t => t.coastline.max_inland_beach_depth_proxy_m,
  'Beach edge proxy (m)': t => t.coastline.beach_edge_length_proxy_m,
  'Coastal cliff edge proxy (m)': t => t.cliffs.coastal_length_proxy_m,
  'Dune deposit area (km²)': t => t.dune_field.area_km2,
  'Dune width proxy (m)': t => t.dune_field.regions.any_usable_square_width_m ?? 0,
};
const num = n => Number.isFinite(n) ? n.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '—';
const median = xs => { const a = [...xs].sort((x,y) => x-y); return a.length ? (a[(a.length-1)>>1]+a[a.length>>1])/2 : NaN; };
function table(rows) { return rows.map(row => `| ${row.join(' | ')} |`).join('\n'); }
export function report(records, provenance, failures) {
  const lines = ['# Landscape panel', '', `Revision: ${provenance.revision}; executable SHA-256: ${provenance.landscapeSha256}; working diff SHA-256: ${provenance.diffSha256}; survey source SHA-256: ${provenance.surveySourcesSha256}.`, '', `${records.length} cases completed; ${failures.length} failed. Training and reserved groups are kept separate. All numbers are sampled terrain proxies, not proof of a habitat or a camera view.`, ''];
  for (const set of ['training', 'reserved']) {
    const group = records.filter(r => r.case.set === set && r.case.size === 32 && r.case.shape === 'highlands' && r.case.band === 'wide');
    if (!group.length) continue;
    lines.push(`## ${set}: default Highlands, Wide, size 32`, '', `Seeds: ${group.map(r=>r.case.seed).join(', ')}.`, '');
    const rows = [['Measure', 'Median', 'Range', 'Cases with nonzero'], ['---','---:','---:','---:']];
    for (const [name, f] of Object.entries(metrics)) {
      const a = group.map(r => f(r.data.terrain)).filter(Number.isFinite);
      rows.push([name, num(median(a)), a.length ? `${num(Math.min(...a))}–${num(Math.max(...a))}` : '—', `${a.filter(v=>v>0).length}/${a.length}`]);
    }
    lines.push(table(rows), '', `Largest high potential basin reaches 1 km² in ${group.filter(r=>r.data.terrain.basins.largest_high_potential_area_km2 >= 1).length}/${group.length} cases; potential area does not establish water.`, '', `Camera-size geometric proxies (any region): gentle upland fits a 1.2 km square in ${group.filter(r=>(r.data.terrain.gentle_upland.regions.any_usable_square_width_m ?? 0)>=1200).length}/${group.length} cases and a 4.8 km square in ${group.filter(r=>(r.data.terrain.gentle_upland.regions.any_usable_square_width_m ?? 0)>=4800).length}/${group.length}; dunes fit in ${group.filter(r=>(r.data.terrain.dune_field.regions.any_usable_square_width_m ?? 0)>=1200).length}/${group.length} and ${group.filter(r=>(r.data.terrain.dune_field.regions.any_usable_square_width_m ?? 0)>=4800).length}/${group.length}. These match 400 pixels at 3 and 12 m/px. A miss means this sampled proxy could not fill the square, not that no attractive view exists.`, '');
    const groups = [['Shape','drawn'],['Shape','one'],['Shape','dunes'],['Band','warm'],['Band','mild'],['Band','subtropical'],['Band','tropical'], ...(set === 'training' ? [['Size',8],['Size',48]] : [])];
    for (const [kind, value] of groups) {
      const match = records.filter(r => r.case.set === set && (kind === 'Shape' ? r.case.size === 32 && r.case.band === 'wide' && r.case.shape === value : kind === 'Band' ? r.case.size === 32 && r.case.shape === 'highlands' && r.case.band === value : r.case.size === value && r.case.shape === 'highlands' && r.case.band === 'wide'));
      const pairs = match.map(r => [r, group.find(b=>b.case.seed===r.case.seed)]).filter(p=>p[1]);
      const rows = [['Measure', 'Median paired change', 'Positive / negative / unchanged'], ['---','---:','---:']];
      for (const [name,f] of Object.entries(metrics)) {
        const d = pairs.map(([a,b]) => f(a.data.terrain)-f(b.data.terrain)).filter(Number.isFinite);
        rows.push([name,num(median(d)),`${d.filter(x=>x>1e-9).length} / ${d.filter(x=>x< -1e-9).length} / ${d.filter(x=>Math.abs(x)<=1e-9).length}`]);
      }
      lines.push(`### ${kind}: ${value} against the same seed's default`, '', `${pairs.length} pairs.`, '', table(rows), '');
    }
  }
  lines.push('## References', '', table([['Scene','Seed','Shape','Size','Band','Land km²','Upland km²','Potential basin km²','Beach edge m','Dune km²'],['---','---:','---','---:','---','---:','---:','---:','---:','---:'], ...records.filter(r=>r.case.set==='reference').map(({case:c,data:{terrain:t}})=>[c.reference,c.seed,c.shape,c.size,`${c.south}–${c.north}`,num(t.land_area_km2),num(t.gentle_upland.area_km2),num(t.basins.largest_potential_area_km2),num(t.coastline.beach_edge_length_proxy_m),num(t.dune_field.area_km2)])]), '', '## Interpretation limits', '', 'Upland means elevation ≥500 m and slope ≤0.1; cliffs slope ≥0.5; beach proxy means land ≤10 m and slope ≤0.05; dunes mean deposit ≥1 m. Regions use four-connected sample cells. Width is the largest all-matching square on the sample grid; a width of 1 km is a 1 km-square camera target, not a rendered view. Basin area is potential storage, not a filled lake. Coast and beach edges are sample-grid length proxies. Small or absent values can reflect the grid and thresholds as well as terrain generation. Climate comparisons here measure generated terrain only, not rainfall or vegetation. Growth snapshots are needed for lakes, wetness, plants, adjacency and persistence.', '');
  return lines.join('\n');
}
