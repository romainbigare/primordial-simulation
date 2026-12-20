// Screens for places worth inspecting. The screens overlap and never enter world generation or drawing.
// Rain bands follow mark_plant.wgsl and models.wgsl; heights follow cover_herbs and models.
const projected = s => s.tall_crown_projection_sum_m2 / s.land_m2;
const sparse = s => projected(s) < 0.3;
const mass = s => s.cover_kg / s.land_m2;
const recentBurn = s => s.last_burn?.[0] > 0 && s.months_since_burn < 12;
const high = s => s.ground_m >= 500;
const humid = s => Math.abs(s.latitude_deg) <= 25 && s.rain_mm_year >= 1400;
const northern = s => Math.abs(s.latitude_deg) >= 50;
const forest = s => s.closed_canopy && s.max_plant_height_m >= 6;
const lowRain = s => s.rain_mm_year < 500;
const dry = s => lowRain(s) && sparse(s) && !recentBurn(s);
const screens = [
  ['Tall forest', forest],
  ['Northern forest', s => northern(s) && forest(s)],
  ['Humid tropical forest', s => humid(s) && forest(s)],
  ['Open vegetated upland', s => high(s) && sparse(s) && mass(s) >= 0.05],
  ['Saturated ground', s => s.wet_land_share >= 0.5],
  ['Coastal woodland', s => s.coastal_potential && forest(s)],
  ['Low rain', lowRain],
  ['Open dry vegetation', s => dry(s) && mass(s) >= 0.05],
  ['Dry bare or sparse', s => dry(s) && mass(s) < 0.05],
  ['Recently burned', recentBurn],
];

function largest(mask, sites, links) {
  const seen = new Set();
  let best = 0;
  for (const origin of mask) {
    if (seen.has(origin)) continue;
    const stack = [origin];
    seen.add(origin);
    let area = 0;
    while (stack.length) {
      const i = stack.pop();
      area += sites[i].land_m2;
      for (const j of links[i]) if (mask.has(j) && !seen.has(j)) {
        seen.add(j);
        stack.push(j);
      }
    }
    best = Math.max(best, area);
  }
  return best;
}

// Count distinct camera centres with an entire neighbourhood of matching, wholly exposed
// base cells. Coarse ocean cells and partly inundated margins cannot fill this square.
function neighbourhood(mask, sites) {
  const full = new Set();
  for (const k of mask) {
    const s = sites[k];
    if (s.land_m2 === s.area_m2 && s.x_sq % 1 === 0.5 && s.y_sq % 1 === 0.5)
      full.add(`${s.x_sq},${s.y_sq}`);
  }
  const offsets = [-1, 0, 1];
  return sites.filter(s => offsets.every(x => offsets.every(y => full.has(`${s.x_sq + x},${s.y_sq + y}`))));
}

const km2 = a => (a / 1e6).toFixed(2);
const land = s => s.land_m2 > 0;
function panel(years) {
  const last = years.at(-1);
  const { sites, adjacencies } = last.ecology;
  const links = sites.map(() => []);
  for (const { a, b, shared_width_m } of adjacencies) if (shared_width_m > 0) {
    links[a].push(b);
    links[b].push(a);
  }
  for (const [y, frame] of years.entries()) {
    if (frame.source.seed !== last.source.seed || frame.ecology.sites.length !== sites.length ||
        (y && Math.abs(frame.source.age_years - years[y - 1].source.age_years - 1) > 1e-4))
      throw new Error('Persistence requires annual snapshots of one world');
    for (const [i, s] of frame.ecology.sites.entries()) {
      if (s.cell !== i || sites[i].x_sq !== s.x_sq || sites[i].y_sq !== s.y_sq ||
          ![s.rain_mm_year, s.ground_m, s.land_m2, s.cover_kg, s.tall_crown_projection_sum_m2].every(Number.isFinite))
        throw new Error('Landscape survey site data incomplete or misaligned at cell ' + i);
    }
  }
  return { sites, links };
}

// Match the same sites through time. For sites retained at every checkpoint use their minimum exposed
// land area so a retreating shoreline cannot inflate the estimate. The subcell footprint may move.
export function habitatReport(years) {
  const { sites, links } = panel(years);
  const span = years.slice(-5);
  const eligible = sites.filter(land);
  const rows = [
    '', '### Habitat screens', '',
    '| Screen | Current km² | Largest connected km² | At all last ' + span.length + ' checks, km² | Longest annual streak at any site |',
    '|---|---:|---:|---:|---:|',
  ];
  const masks = screens.map(([name, test]) => {
    const mask = new Set(eligible.filter(test).map(s => s.cell));
    let current = 0, persistent = 0, longest = 0;
    for (const s of sites) {
      let streak = 0;
      for (const y of years) {
        const p = y.ecology.sites[s.cell];
        streak = land(p) && test(p) ? streak + 1 : 0;
        longest = Math.max(longest, streak);
      }
      if (!mask.has(s.cell)) continue;
      current += s.land_m2;
      if (streak >= span.length) persistent += Math.min(...span.map(y => y.ecology.sites[s.cell].land_m2));
    }
    rows.push('| ' + [name, km2(current), km2(largest(mask, sites, links)), km2(persistent), longest].join(' | ') + ' |');
    return { name, mask };
  });
  const wide = [];
  for (const { name, mask } of masks) {
    const centres = neighbourhood(mask, sites);
    if (!centres.length) continue;
    const { x_sq, y_sq, area_m2 } = centres[0];
    wide.push(`- ${name} — ${centres.length} centres, side ${3 * Math.sqrt(area_m2)} m, first at (${x_sq}, ${y_sq})`);
  }
  rows.push('', 'Regional camera candidates with three by three wholly exposed matching cells', '',
    wide.join('\n') || 'No full neighbourhood met the screens.');
  const edges = [];
  for (const [i, a] of masks.entries()) for (const b of masks.slice(i + 1)) {
    // Ignore overlapping classes at both ends. Each physical interface contributes once.
    let contacts = 0;
    for (const k of a.mask) if (!b.mask.has(k)) {
      for (const j of links[k]) if (b.mask.has(j) && !a.mask.has(j)) contacts++;
    }
    if (contacts) edges.push([a.name, b.name, contacts]);
  }
  rows.push('', 'Distinct neighbouring screens (positive-width cell contacts)', '',
    edges.map(([a, b, n]) => '- ' + a + ' / ' + b + ' — ' + n).join('\n') || 'No disjoint neighbours met the screens.', '');
  const pools = lastPools(years.at(-1));
  const allHigh = years.map(lastPools);
  const by = predicate => eligible.filter(predicate).length;
  const water = pools.length ? 'Largest filled high lake occupies ' + km2(pools[0].area_m2) +
    ' km² at ' + pools[0].level_m.toFixed(1) + ' m. Its spill sample is ' + pools[0].outlet_sample + '.' :
    'No high lake holds water at the last check.';
  const potential = years.at(-1).terrain.basins.largest_high_potential_area_km2;
  rows.push(water + ' Largest high basin to spill covers ' + km2(potential * 1e6) + ' km². ' +
    allHigh.filter(p => p.some(l => l.area_m2 >= 1e6)).length + ' of ' + years.length +
    ' annual snapshots contain a high lake of at least 1 km².', '',
    'Potential constraints at the last check', '',
    '- Of ' + by(high) + ' high land cells, ' + by(s => high(s) && sparse(s)) + ' have low tall-crown cover and ' +
    by(s => high(s) && sparse(s) && mass(s) >= 0.05) + ' also support vegetation. Inspect gentle terrain separately.',
    '- Of ' + by(northern) + ' northern land cells, ' + by(s => northern(s) && s.closed_canopy) +
    ' meet the crown threshold. Maximum plant height there is ' +
    (by(northern) ? Math.max(...eligible.filter(northern).map(s => s.max_plant_height_m)).toFixed(2) + ' m.' : 'unavailable.'),
    '- Of ' + by(humid) + ' wet tropical land cells, ' + by(s => humid(s) && s.max_plant_height_m >= 6) +
    ' reach 6 m and ' + by(s => humid(s) && forest(s)) + ' also have substantial crowns.',
    '- Of ' + by(lowRain) + ' low-rain cells, ' + by(s => lowRain(s) && recentBurn(s)) +
    ' have a recent recorded burn and ' + by(s => dry(s) && Number.isFinite(s.pore_wetness) && s.pore_wetness < 0.25) +
    ' combine sparse crowns, no recent recorded burn and less than a quarter of pore space filled.', '');
  return rows.join('\n');
}

function lastPools(frame) {
  return frame.ecology.lakes.filter(p => p.area_m2 > 0 && p.volume_m3 > 0 && p.level_m >= 500)
    .sort((a, b) => b.area_m2 - a.area_m2);
}
