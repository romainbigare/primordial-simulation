//! Observational monthly budgets across one terrain-selected mountain transect.
//! Selection uses terrain only; meteorological direction is diagnosed after selection.
use pcore::{chem::Phase, space::terrain::SAMPLE_DEPTH, store::Class, World, AIR};
use serde_json::{json, Value};
use worldgen::schedule::Schedule;

/// Sample stride for the terrain-only search; each sample is about 125 m on an island.
const SEARCH_STRIDE: usize = 4;
/// Candidate distances from the ridge in sample steps along a cardinal axis.
const REACH_STEPS: [isize; 3] = [16, 24, 32];
/// A ridge stands at least this far above both selected sides, m.
const MIN_RIDGE_RELIEF_M: f64 = 100.0;
/// A candidate's side elevations differ by at most this much, m.
const MAX_SIDE_DIFFERENCE_M: f64 = 300.0;
/// Least land fraction of either chosen cell.
const MIN_LAND_SHARE: f64 = 0.5;
/// Wind below this cross-axis speed is calm for direction classification, m/s.
const CROSS_WIND_MIN: f64 = 0.1;
/// Share of a month required to call one side windward rather than mixed.
const DOMINANT_SHARE: f64 = 0.6;
/// A dry-month selection threshold on actual rain, mm/month; not a biome classification.
const DRY_RAIN_MM: f64 = 10.0;
/// The fractions of the observed annual median used to label relatively dry and wet years.
const DRY_YEAR: f64 = 0.8;
const WET_YEAR: f64 = 1.2;

#[derive(Clone, Copy)]
struct Site {
    cell: usize,
    air: usize,
    sample: usize,
    at_sq: [f64; 2],
    elevation_m: f64,
}
struct Pair {
    ridge: usize,
    a: Site,
    b: Site,
    axis: [f64; 2],
    relief: f64,
    score: f64,
}

fn site(w: &World, k: usize, cell: usize, s: &pcore::space::samples::Samples) -> Site {
    Site {
        cell,
        air: w.mesh.up(cell, 0, AIR),
        sample: k,
        at_sq: [
            (k % s.across) as f64 * w.map.w as f64 / s.across as f64 + 0.5 * w.map.w as f64 / s.across as f64,
            (k / s.across) as f64 * w.map.h as f64 / s.down as f64 + 0.5 * w.map.h as f64 / s.down as f64,
        ],
        elevation_m: s.height_now(&w.relief, k),
    }
}

// Compare equal offsets about one sampled ridge on four axes. Air nodes must be distinct,
// and each ground cell must be mostly land; no rain, wind or vegetation enters selection.
fn choose(w: &World) -> Option<Pair> {
    let s = w.terrain_samples();
    let mut cells = vec![usize::MAX; s.h.len()];
    for (i, leaf) in w.map.leaves().iter().enumerate() {
        for f in leaf.split(SAMPLE_DEPTH) {
            cells[s.index(&f)] = i;
        }
    }
    let land = pcore::contract::lands(w);
    let area = w.mesh.cells().area();
    let axes: [(isize, isize); 4] = [(1, 0), (0, 1), (1, 1), (1, -1)];
    let mut best: Option<Pair> = None;
    for y in (0..s.down).step_by(SEARCH_STRIDE) {
        for x in (0..s.across).step_by(SEARCH_STRIDE) {
            let k = y * s.across + x;
            let top = s.height_now(&w.relief, k);
            for (dx, dy) in axes {
                for reach in REACH_STEPS {
                    let offset = if dx != 0 && dy != 0 { ((reach as f64 / 2f64.sqrt()).round() as isize).max(1) } else { reach };
                    let (ax, ay, bx, by) =
                        (x as isize - dx * offset, y as isize - dy * offset, x as isize + dx * offset, y as isize + dy * offset);
                    if ax < 0
                        || ay < 0
                        || bx < 0
                        || by < 0
                        || ax >= s.across as isize
                        || bx >= s.across as isize
                        || ay >= s.down as isize
                        || by >= s.down as isize
                    {
                        continue;
                    }
                    let (ka, kb) = (ay as usize * s.across + ax as usize, by as usize * s.across + bx as usize);
                    let (ca, cb) = (cells[ka], cells[kb]);
                    if ca == cb
                        || ca == usize::MAX
                        || cb == usize::MAX
                        || land[ca] < MIN_LAND_SHARE * area[ca]
                        || land[cb] < MIN_LAND_SHARE * area[cb]
                    {
                        continue;
                    }
                    let a = site(w, ka, ca, &s);
                    let b = site(w, kb, cb, &s);
                    if a.air == b.air {
                        continue;
                    }
                    let mismatch = (a.elevation_m - b.elevation_m).abs();
                    let relief = top - a.elevation_m.max(b.elevation_m);
                    if relief <= 0.0 || mismatch > MAX_SIDE_DIFFERENCE_M {
                        continue;
                    }
                    let score = relief - 0.5 * mismatch;
                    if best.as_ref().is_none_or(|p| score > p.score) {
                        // The selected centre is the highest sampled point on this cross-section.
                        let clear = (-offset..=offset).all(|t| {
                            let xx = (x as isize + dx * t) as usize;
                            let yy = (y as isize + dy * t) as usize;
                            s.height_now(&w.relief, yy * s.across + xx) <= top
                        });
                        if !clear {
                            continue;
                        }
                        let length = (dx as f64).hypot(dy as f64);
                        best = Some(Pair { ridge: k, a, b, axis: [dx as f64 / length, dy as f64 / length], relief, score });
                    }
                }
            }
        }
    }
    best
}

fn site_metadata(w: &World, s: Site) -> Value {
    let area = w.mesh.cells().area();
    let lands = pcore::contract::lands(w);
    let children = w.mesh.level(AIR).children(s.air);
    let total: f64 = children.iter().map(|&i| area[i as usize]).sum();
    let land: f64 = children.iter().map(|&i| lands[i as usize]).sum();
    let mean = children.iter().map(|&i| w.surface_z(i as usize) * area[i as usize]).sum::<f64>() / total.max(1e-9);
    let land_mean = children.iter().map(|&i| w.surface_z(i as usize) * lands[i as usize]).sum::<f64>() / land.max(1e-9);
    json!({"cell":s.cell,"air_node":s.air,"sample":s.sample,"at_sq":s.at_sq,"sample_elevation_m":s.elevation_m,
        "cell_surface_m":w.surface_z(s.cell),"latitude_deg":w.mesh.cells().lat()[s.cell],"cell_area_m2":area[s.cell],
        "land_area_m2":lands[s.cell],"air_node_area_m2":total,"air_node_land_area_m2":land,
        "air_node_mean_surface_m":mean,"air_node_land_mean_surface_m":if land>0.0 {Some(land_mean)} else {None}})
}

fn state(w: &World, s: Site, liquid: usize) -> Value {
    let means = pcore::flow::means(w, &[s.cell]).and_then(|x| x.first().copied());
    let cover = w.life.cover(s.cell);
    let land = pcore::contract::lands(w)[s.cell];
    let (cover_mass, leaf, caught, seed_bank) = w.chem.parts().map_or((0.0, 0.0, 0.0, 0.0), |p| {
        let stand = cover.stand(&w.chem, &w.cfg.phys, &p, land);
        (stand.mass, stand.leaf, stand.caught, cover.lying.kg(&p.mm(&w.chem)))
    });
    let water = w.a(liquid, s.air);
    let all_air = (0..w.chem.ns()).map(|k| w.a(k, s.air)).sum::<f64>();
    json!({"ground_k":w.t_ground_last(s.cell), "air_k":w.t_air(s.air),"air_water_mol":water,
        "air_water_mole_fraction":if all_air>0.0 {Some(water/all_air)} else {None},"air_total_mol":all_air,
        "air_heat_j":w.store.heat(Class::Air)[s.air],
        "pore_water_m":means.map(|m|m.pore),"pore_capacity_m":means.map(|m|m.pores),"pore_fraction":means.and_then(|m|(m.pores>0.0).then_some(m.pore/m.pores)),
        "standing_water_m":means.map(|m|m.stands),"deep_store_m":means.map(|m|m.store),
        "cover_mass_kg":cover_mass,"leaf_area_m2":leaf,"light_intercepted":caught,"occupied_slots":cover.held().count(),
        "plant_count":cover.held().map(|x|cover.plants[x].iter().sum::<f64>()).sum::<f64>(),"seed_bank_kg":seed_bank})
}

#[derive(Default, Clone, Copy)]
struct Budget {
    rain: f64,
    evap: f64,
    air_rain_source: f64,
    air_evap_from_ground: f64,
    air_aside_up: f64,
    internal_in: f64,
    internal_out: f64,
    outside_in: f64,
    outside_out: f64,
    internal_heat_net: f64,
    outside_heat_net: f64,
}

fn split_net(value: f64, into: &mut f64, out: &mut f64) {
    if value >= 0.0 {
        *into += value;
    } else {
        *out -= value;
    }
}

// Each air-step value is the signed net on a link. Splitting it by sign does not recover gross bidirectional motion.
fn observe_step(w: &World, step: &pcore::flow::AirStep, pair: &Pair, sums: &mut [Budget; 2], direct: &mut f64) {
    for (i, side) in [pair.a, pair.b].iter().enumerate() {
        sums[i].rain += step.rain.get(side.cell).copied().unwrap_or(0.0);
        sums[i].evap += step.evap.get(side.cell).copied().unwrap_or(0.0);
        sums[i].air_rain_source += step.rain_air.get(side.air).copied().unwrap_or(0.0);
        sums[i].air_aside_up += step.aside_up.get(side.air).copied().unwrap_or(0.0);
        sums[i].air_evap_from_ground +=
            w.mesh.level(AIR).children(side.air).iter().map(|&cell| step.evap.get(cell as usize).copied().unwrap_or(0.0)).sum::<f64>();
        for j in 0..step.a.len() {
            let sign = if step.a[j] as usize == side.air {
                -1.0
            } else if step.b[j] as usize == side.air {
                1.0
            } else {
                0.0
            };
            let net = sign * step.mol[j];
            split_net(net, &mut sums[i].internal_in, &mut sums[i].internal_out);
            sums[i].internal_heat_net += sign * step.heat[j];
        }
        for j in 0..step.outside_node.len() {
            if step.outside_node[j] as usize == side.air {
                split_net(step.outside_mol[j], &mut sums[i].outside_in, &mut sums[i].outside_out);
                sums[i].outside_heat_net += step.outside_heat.get(j).copied().unwrap_or(0.0);
            }
        }
    }
    for j in 0..step.a.len() {
        if step.a[j] as usize == pair.a.air && step.b[j] as usize == pair.b.air {
            *direct += step.mol[j];
        }
        if step.a[j] as usize == pair.b.air && step.b[j] as usize == pair.a.air {
            *direct -= step.mol[j];
        }
    }
}

// Average the exact daily slope-lift input, keeping opposed winds and calm time visible.
fn observe_wind(step: &pcore::flow::AirStep, pair: &Pair, wind: &mut [f64; 6], history: &mut Vec<Value>) {
    let days = step.lift_wind.len();
    if days == 0 {
        return;
    }
    let dt = step.dt / days as f64;
    for daily in &step.lift_wind {
        let (Some(&a), Some(&b)) = (daily.get(pair.a.air), daily.get(pair.b.air)) else {
            continue;
        };
        let x = 0.5 * (a[0] + b[0]);
        let y = 0.5 * (a[1] + b[1]);
        let cross = x * pair.axis[0] + y * pair.axis[1];
        wind[0] += cross * dt;
        wind[1] += dt;
        let cross_a = a[0] * pair.axis[0] + a[1] * pair.axis[1];
        let cross_b = b[0] * pair.axis[0] + b[1] * pair.axis[1];
        if (cross_a > CROSS_WIND_MIN && cross_b < -CROSS_WIND_MIN) || (cross_b > CROSS_WIND_MIN && cross_a < -CROSS_WIND_MIN) {
            wind[5] += dt;
        } else if cross > CROSS_WIND_MIN {
            wind[2] += dt;
        } else if cross < -CROSS_WIND_MIN {
            wind[3] += dt;
        } else {
            wind[4] += dt;
        }
        history.push(json!({"duration_s":dt,"a_lift_wind_east_south_m_s":a,"b_lift_wind_east_south_m_s":b,"pair_cross_axis_m_s":cross}));
    }
}

fn budget_json(w: &World, side: Site, b: Budget, liquid_volume: f64) -> Value {
    let area = w.mesh.cells().area()[side.cell];
    let mm = liquid_volume * 1000.0 / area;
    json!({"rain_mol":b.rain,"rain_mm_over_cell":b.rain*mm,"evap_mol":b.evap,"evap_mm_over_cell":b.evap*mm,
        "air_rain_source_mol":b.air_rain_source,"air_evap_from_ground_mol":b.air_evap_from_ground,"air_aside_up_mol":b.air_aside_up,
        "air_internal_in_mol":b.internal_in,"air_internal_out_mol":b.internal_out,
        "air_outside_in_mol":b.outside_in,"air_outside_out_mol":b.outside_out,
        "air_internal_heat_net_j":b.internal_heat_net,"air_outside_heat_net_j":b.outside_heat_net})
}

fn orientation(wind: [f64; 6]) -> &'static str {
    if wind[1] <= 0.0 {
        "unobserved"
    } else if wind[2] / wind[1] >= DOMINANT_SHARE {
        "a_windward"
    } else if wind[3] / wind[1] >= DOMINANT_SHARE {
        "b_windward"
    } else {
        "mixed_or_calm"
    }
}

// Calendar-year totals use only complete years, so a partial snapshot year cannot masquerade as drought.
fn annual(months: &[Value], per_year: u64) -> Vec<Value> {
    use std::collections::BTreeMap;
    let mut years: BTreeMap<u64, Vec<&Value>> = BTreeMap::new();
    for month in months {
        let start = month["start_month"].as_u64().unwrap();
        years.entry(start / per_year).or_default().push(month);
    }
    let mut values = Vec::new();
    for (year, rows) in years {
        if rows.len() != per_year as usize {
            continue;
        }
        let rain = |side: &str| rows.iter().map(|r| r[side]["budget"]["rain_mm_over_cell"].as_f64().unwrap_or(0.0)).sum::<f64>();
        let evap = |side: &str| rows.iter().map(|r| r[side]["budget"]["evap_mm_over_cell"].as_f64().unwrap_or(0.0)).sum::<f64>();
        values.push(json!({"year":year,"a_rain_mm":rain("a"),"b_rain_mm":rain("b"),"a_evap_mm":evap("a"),"b_evap_mm":evap("b"),
            "a_seedlings_established_kg":rows.iter().map(|r|r["a"]["seedlings_established_kg_month"].as_f64().unwrap_or(0.0)).sum::<f64>(),
            "b_seedlings_established_kg":rows.iter().map(|r|r["b"]["seedlings_established_kg_month"].as_f64().unwrap_or(0.0)).sum::<f64>(),
            "a_seedlings_failed_kg":rows.iter().map(|r|r["a"]["seedlings_failed_kg_month"].as_f64().unwrap_or(0.0)).sum::<f64>(),
            "b_seedlings_failed_kg":rows.iter().map(|r|r["b"]["seedlings_failed_kg_month"].as_f64().unwrap_or(0.0)).sum::<f64>(),
            "a_max_dry_run_months":rows.iter().map(|r|r["a"]["dry_run_months"].as_u64().unwrap_or(0)).max(),
            "b_max_dry_run_months":rows.iter().map(|r|r["b"]["dry_run_months"].as_u64().unwrap_or(0)).max(),
            "a_dry_months":rows.iter().filter(|r|r["a"]["budget"]["rain_mm_over_cell"].as_f64().unwrap_or(0.0)<DRY_RAIN_MM).count(),
            "b_dry_months":rows.iter().filter(|r|r["b"]["budget"]["rain_mm_over_cell"].as_f64().unwrap_or(0.0)<DRY_RAIN_MM).count()}));
    }
    for side in ["a", "b"] {
        let key = format!("{side}_rain_mm");
        let class = format!("{side}_relative_rain_class");
        let mut sorted: Vec<f64> = values.iter().map(|v| v[&key].as_f64().unwrap()).collect();
        sorted.sort_by(f64::total_cmp);
        if sorted.len() < 3 {
            for v in &mut values {
                v[&class] = Value::Null;
            }
            continue;
        }
        let mid = sorted.len() / 2;
        let median = if sorted.len().is_multiple_of(2) { (sorted[mid - 1] + sorted[mid]) / 2.0 } else { sorted[mid] };
        for v in &mut values {
            let p = v[&key].as_f64().unwrap();
            v[&class] = json!(if median <= 0.0 {
                "unclassified"
            } else if p < DRY_YEAR * median {
                "dry"
            } else if p > WET_YEAR * median {
                "wet"
            } else {
                "near_median"
            });
        }
    }
    values
}

/// Advance a saved world without altering its laws, retaining only the selected sites' monthly observations.
pub fn run(w: &mut World, plan: &Schedule, years: usize) -> Result<Value, String> {
    if years == 0 {
        return Err("years must be positive".into());
    }
    let parts = w.chem.parts().ok_or("world has no liquid chemistry")?;
    let liquid = parts.liquid;
    let liquid_volume = w.chem.molar_volume(liquid, Phase::Liquid);
    if w.scratch.air_observation.is_some() {
        return Err("air observation already active".into());
    }
    pcore::flow::state(w, true);
    let Some(pair) = choose(w) else {
        return Ok(json!({"status":"no_pair","source":{"seed":w.seed,"age_years":w.year()},
            "schema":1,"reason":"no positive-relief symmetric pair with matched elevations, mostly land, on distinct air nodes","monthly":[],"annual":[]}));
    };
    let samples = w.terrain_samples();
    let ridge_at = [
        (pair.ridge % samples.across) as f64 * w.map.w as f64 / samples.across as f64 + 0.5 * w.map.w as f64 / samples.across as f64,
        (pair.ridge / samples.across) as f64 * w.map.h as f64 / samples.down as f64 + 0.5 * w.map.h as f64 / samples.down as f64,
    ];
    let ridge_height = samples.height_now(&w.relief, pair.ridge);
    let meta = json!({"ridge":{"sample":pair.ridge,"at_sq":ridge_at,"elevation_m":ridge_height},
        "a":site_metadata(w,pair.a),"b":site_metadata(w,pair.b),"axis_east_south":pair.axis,
        "quality":if pair.relief<MIN_RIDGE_RELIEF_M {"weak"} else {"meets_relief_threshold"},"ridge_above_higher_side_m":pair.relief,"side_elevation_difference_m":(pair.a.elevation_m-pair.b.elevation_m).abs(),"selection_score":pair.score});
    let start = w.year();
    let per_year = w.cfg.months_per_year as u64;
    let mut months = Vec::new();
    let mut dry_runs = [0usize; 2];
    let direct_link = w.mesh.level(AIR).link(pair.a.air, pair.b.air).is_some();
    let months_to_run = years.checked_mul(per_year as usize).ok_or("years overflow month count")?;
    w.scratch.air_observation = Some(pcore::flow::AirObservation::new(liquid));
    for _ in 0..months_to_run {
        let start_month = w.month();
        let before = [state(w, pair.a, liquid), state(w, pair.b, liquid)];
        let _ = plan.place(w);
        pcore::step(w);
        let steps = std::mem::take(&mut w.scratch.air_observation.as_mut().ok_or("air observation was lost")?.steps);
        let mut budgets = [Budget::default(); 2];
        let (mut direct, mut wind) = (0.0, [0.0; 6]);
        let mut step_rows = Vec::new();
        let mut wind_history = Vec::new();
        for step in &steps {
            observe_step(w, step, &pair, &mut budgets, &mut direct);
            observe_wind(step, &pair, &mut wind, &mut wind_history);
            let mut part = [Budget::default(); 2];
            let mut one_direct = 0.0;
            let mut one_wind = [0.0; 6];
            let mut daily = Vec::new();
            observe_step(w, step, &pair, &mut part, &mut one_direct);
            observe_wind(step, &pair, &mut one_wind, &mut daily);
            step_rows.push(json!({"duration_s":step.dt,"wind_history":daily,"orientation":orientation(one_wind),
                "a_windward_seconds":one_wind[2],"b_windward_seconds":one_wind[3],"calm_seconds":one_wind[4],"opposing_node_seconds":one_wind[5],
                "a_budget":budget_json(w,pair.a,part[0],liquid_volume),"b_budget":budget_json(w,pair.b,part[1],liquid_volume),
                "direct_a_to_b_net_mol":if direct_link {Some(one_direct)} else {None}}));
        }
        if steps.is_empty() {
            w.scratch.air_observation = None;
            return Err("no booked air steps observed".into());
        }
        for (i, side) in [pair.a, pair.b].iter().enumerate() {
            let rain_mm = budgets[i].rain * liquid_volume * 1000.0 / w.mesh.cells().area()[side.cell];
            dry_runs[i] = if rain_mm < DRY_RAIN_MM { dry_runs[i] + 1 } else { 0 };
        }
        let site_row = |i: usize, side: Site| {
            let seedlings = w.life.cover(side.cell).lying.seedlings;
            json!({"before":before[i],"after":state(w,side,liquid),"budget":budget_json(w,side,budgets[i],liquid_volume),
            "seedlings_established_kg_month":seedlings.established,"seedlings_failed_kg_month":seedlings.failed,
            "dry_run_months":dry_runs[i],"channel_flux_mol_s_month":w.liquid_month.get(side.cell).copied(),
            "off_land_mol_s_year_mean":w.off_land.get(side.cell).copied()})
        };
        months.push(
            json!({"start_month":start_month,"end_month":w.month(),"year":start_month/per_year,"month_of_year":start_month%per_year,
            "air_steps":steps.len(),"steps":step_rows,"wind_history":wind_history,"observed_seconds":wind[1],"axis_wind_mean_m_s":if wind[1]>0.0 {Some(wind[0]/wind[1])} else {None},
            "a_windward_seconds":wind[2],"b_windward_seconds":wind[3],"calm_seconds":wind[4],"opposing_node_seconds":wind[5],"orientation":orientation(wind),
            "direct_a_to_b_net_mol":if direct_link {Some(direct)} else {None},"a":site_row(0,pair.a),"b":site_row(1,pair.b)}),
        );
    }
    w.scratch.air_observation = None;
    Ok(
        json!({"schema":1,"status":"ok","source":{"seed":w.seed,"shape":format!("{:?}",w.terrain.shape).to_lowercase(),"size":[w.map.w,w.map.h],
        "south":w.cfg.lat_south,"north":w.cfg.lat_north,"eddy_speed_m_s":w.cfg.phys.eddy_speed,"start_year":start,"end_year":w.year(),"liquid_substance":liquid},
        "selection":meta,"direct_air_link":direct_link,"parameters":{"search_stride_samples":SEARCH_STRIDE,"reach_samples":REACH_STEPS,
            "weak_relief_m":MIN_RIDGE_RELIEF_M,"max_side_elevation_difference_m":MAX_SIDE_DIFFERENCE_M,"min_land_share":MIN_LAND_SHARE,
            "crosswind_threshold_m_s":CROSS_WIND_MIN,"dominant_month_fraction":DOMINANT_SHARE,"dry_month_mm":DRY_RAIN_MM,
            "dry_year_median_fraction":DRY_YEAR,"wet_year_median_fraction":WET_YEAR},"monthly":months,"annual":annual(&months,per_year),
        "limitations":["One terrain-selected symmetric pair; its centre is the highest sample along the selected transect, but this does not prove a regional causal rain shadow.",
            "Air-node budgets cover whole air nodes, not just the selected cells; internal link totals are signed step nets including mixing, not gross wind transport.",
            "Air-node closure is not asserted; node rain removal and evaporation are recorded separately from cell rain, but other processes outside the observed air pass can change atmospheric stocks.",
            "Outside heat includes latent energy; internal heat is sensible, so they are not directly comparable.",
            "Wind direction is the equal-day average of the two nodes' actual slope-lift inputs; opposing-node, mixed/calm and each daily vector are retained.",
            "Rain and evaporation are booked cell integrals per month; evaporation may include condensation and is not solely transpiration.",
            "Channel flux is the last monthly pass through the cell's main channel, including upstream flow, not local runoff production. Off-land drainage is a moving-year mean, not a monthly total.",
            "Seedling establishment and failure are booked cell mass in the life pass, not counts or proof of long-term survival; seed bank, occupied slots, plant counts and biomass are state measures.",
            "Dry months use <10 mm rain; dry runs start at the first observed month and are left-censored; wet/dry years compare complete years to their own observed median, at least three years required."]}),
    )
}
