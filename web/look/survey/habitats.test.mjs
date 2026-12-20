import { test } from 'node:test';
import assert from 'node:assert/strict';
import { habitatReport } from './habitats.mjs';

function frame(year, heights) {
  const sites = heights.map((height, cell) => ({
    cell, x_sq: cell + 0.5, y_sq: 0.5, rain_mm_year: 200, land_m2: 1e6,
    ground_m: 50, cover_kg: 0, max_plant_height_m: height,
    tall_crown_projection_sum_m2: height ? 600000 : 0, closed_canopy: !!height,
  }));
  return {
    source: { seed: 5, age_years: year }, terrain: { basins: { largest_high_potential_area_km2: 0 } },
    ecology: { sites, lakes: [], adjacencies: [
      { a: 0, b: 1, shared_width_m: 1000 }, { a: 1, b: 2, shared_width_m: 0 }
    ] },
  };
}

test('coarse habitat area respects true land contacts, burn records and interruptions in persistence', () => {
  const older = frame(9, [8, 0, 8, 0]), now = frame(10, [8, 8, 8, 0]);
  now.ecology.sites[3].last_burn = [0.8, 0.5];
  now.ecology.sites[3].months_since_burn = 4;
  const report = habitatReport([older, now]);
  assert.ok(report.includes('| Tall forest | 3.00 | 2.00 | 2.00 | 2 |'));
  assert.ok(report.includes('| Dry bare or sparse | 0.00 | 0.00 | 0.00 | 1 |'));
  assert.ok(report.includes('| Recently burned | 1.00 | 1.00 | 0.00 | 1 |'));
});

test('a time gap or shifted site cannot be counted as annual persistence', () => {
  const older = frame(2, [0, 0, 0]), now = frame(4, [0, 0, 0]);
  assert.throws(() => habitatReport([older, now]), /annual snapshots/);
  now.source.age_years = 3;
  now.ecology.sites[0].x_sq++;
  assert.throws(() => habitatReport([older, now]), /misaligned/);
});

test('a three by three camera candidate requires wholly exposed matching cells', () => {
  const view = frame(1, Array(9).fill(8));
  for (const site of view.ecology.sites) {
    site.x_sq = site.cell % 3 + 0.5;
    site.y_sq = Math.floor(site.cell / 3) + 0.5;
    site.area_m2 = 1e6;
  }
  assert.match(habitatReport([view]), /side 3000 m, first at \(1.5, 1.5\)/);
  view.ecology.sites[0].land_m2 /= 2;
  assert.match(habitatReport([view]), /No full neighbourhood/);
});
