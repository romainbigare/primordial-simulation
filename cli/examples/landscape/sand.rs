//! Snapshot measurements of coarse loose ground and connected exposed-land opportunities.
use super::{components, ecology};
use pcore::{space::terrain::SAMPLE_DEPTH, World};
use serde_json::{json, Value};

/// Survey thresholds, not physical transport thresholds.
const DRY: f64 = 0.25;
const OPEN: f64 = 0.2;
const COARSE: f64 = 0.25;
const LOOSE_M: f64 = 0.1;
/// Greatest sample slope for a broad, accessible opportunity, rise over run.
const MAX_SLOPE: f64 = 0.15;
const CHANNEL_AREA_M2: f64 = 1e6;

pub fn survey(w: &World) -> Value {
    let s = w.terrain_samples();
    let seed = w.terrain.samples(w.terrain.seed, &w.map, (w.cfg.lat_south, w.cfg.lat_north));
    let potential = pcore::space::transport::estimate(w);
    let sites = ecology::survey(w)["sites"].as_array().unwrap().clone();
    let mut owner = vec![usize::MAX; s.h.len()];
    for (i, leaf) in w.map.leaves().iter().enumerate() {
        for f in leaf.split(SAMPLE_DEPTH) {
            owner[s.index(&f)] = i;
        }
    }
    let levels = w.pond_levels();
    let z: Vec<_> = (0..s.h.len()).map(|k| s.height_now(&w.relief, k)).collect();
    let mut mask = vec![false; z.len()];
    let mut wet = vec![false; z.len()];
    let mut vegetated = vec![false; z.len()];
    let mut coarse_volume = vec![0.0; z.len()];
    let mut slope = vec![0.0; z.len()];
    let mut deposition = vec![false; z.len()];
    let mut inherited = vec![false; z.len()];
    let mut crests = vec![(0.0, 0_usize); sites.len()];
    let mut highest = vec![0_usize; sites.len()];
    let mut deepest = vec![0.0; sites.len()];
    let mut totals = vec![[0.0; 8]; sites.len()];
    for k in 0..z.len() {
        let i = owner[k];
        if i == usize::MAX {
            continue;
        }
        let area = s.area(k);
        let water = levels.get(s.pond[k] as usize).is_some_and(|&v| v.is_finite() && z[k] < v);
        // Include submerged samples in the transfer ledger even if a later flood covers them.
        let wind = w.relief.wind.get(k).copied().unwrap_or(0.0);
        let sorted = w.relief.sorted.get(k).copied().unwrap_or(0.0);
        totals[i][4] += area * wind;
        totals[i][5] += area * wind.max(0.0);
        totals[i][6] += area * (-wind).max(0.0);
        totals[i][7] += area * sorted;
        if water {
            continue;
        }
        let tex = pcore::soil::texture_at(&s, &w.terrain.makes, w.cfg.gravity, k);
        let loose = s.loose[k].max(0.0);
        let initial = pcore::soil::texture_at(&seed, &w.terrain.makes, w.cfg.gravity, k);
        coarse_volume[k] = area * (seed.loose[k] * initial.coarse + wind).max(0.0).min(loose);
        let retained = s.dune.get(k).copied().unwrap_or_default().min(loose).min(s.settled[k]);
        if retained > crests[i].0 {
            crests[i] = (retained, k);
        }
        deposition[k] = sorted > 0.0;
        inherited[k] = seed.dune.get(k).copied().unwrap_or(0.0) > 0.0;
        if sorted > deepest[i] {
            deepest[i] = sorted;
            highest[i] = k;
        }
        let moisture = sites[i]["pore_wetness"].as_f64();
        let cover = sites[i]["light_intercepted"].as_f64().unwrap_or(0.0);
        let (x, y) = (k % s.across, k / s.across);
        let dx = area.sqrt();
        let west = k - usize::from(x > 0);
        let east = k + usize::from(x + 1 < s.across);
        let north = k - if y > 0 { s.across } else { 0 };
        let south = k + if y + 1 < s.down { s.across } else { 0 };
        slope[k] = ((z[east] - z[west]) / (((east % s.across - west % s.across).max(1) as f64) * dx))
            .hypot((z[south] - z[north]) / (((south / s.across - north / s.across).max(1) as f64) * dx));
        let supply = tex.coarse >= COARSE && loose >= LOOSE_M;
        let dry = moisture.is_some_and(|v| v < DRY);
        let channel = s.up[k] >= CHANNEL_AREA_M2;
        mask[k] = supply && dry && cover < OPEN && !channel && slope[k] <= MAX_SLOPE;
        wet[k] = supply && moisture.is_some_and(|v| v >= DRY);
        vegetated[k] = supply && cover >= OPEN;
        totals[i][0] += area;
        totals[i][1] += coarse_volume[k];
        if mask[k] {
            totals[i][2] += area;
            totals[i][3] += coarse_volume[k];
        }
    }
    let (_, regions) = components::regions(&mask, s.across, s.down);
    let squares = components::square_sides(&mask, s.across);
    let mut fields: Vec<_> = regions.iter().map(|r| {
        let area: f64 = r.iter().map(|&k|s.area(k)).sum();
        let volume: f64 = r.iter().map(|&k|coarse_volume[k]).sum();
        let best = *r.iter().max_by_key(|&&k|squares[k]).unwrap();
        let side = squares[best]; let x = best%s.across; let y = best/s.across;
        let at = [(x as f64 + 1.0 - side as f64/2.0)/16.0, (y as f64 + 1.0 - side as f64/2.0)/16.0];
        let lo = r.iter().map(|&k|z[k]).fold(f64::INFINITY, f64::min);
        let hi = r.iter().map(|&k|z[k]).fold(f64::NEG_INFINITY, f64::max);
        let mean_x = r.iter().map(|&k| (k % s.across) as f64 * s.area(k)).sum::<f64>() / area;
        let mean_y = r.iter().map(|&k| (k / s.across) as f64 * s.area(k)).sum::<f64>() / area;
        let xx = r.iter().map(|&k| ((k % s.across) as f64 - mean_x).powi(2) * s.area(k)).sum::<f64>();
        let yy = r.iter().map(|&k| ((k / s.across) as f64 - mean_y).powi(2) * s.area(k)).sum::<f64>();
        let xy = r.iter().map(|&k| ((k % s.across) as f64 - mean_x) * ((k / s.across) as f64 - mean_y) * s.area(k)).sum::<f64>();
        let angle = 0.5 * (2.0 * xy).atan2(xx - yy);
        let axis = [angle.cos(), angle.sin()];
        let wind = pcore::flame::wind_at(w, owner[best]);
        let crosswind = (-axis[1] * wind[0] + axis[0] * wind[1]).abs();
        let mean_slope = r.iter().map(|&k|slope[k]*s.area(k)).sum::<f64>()/area;
        json!({"area_m2":area,"coarse_loose_volume_m3":volume,"camera_sq":at,"camera_cell":owner[best],"region_axis_east_south_proxy":axis,"camera_cross_axis_low_wind_m_s":crosswind,"usable_square_m":side as f64*s.area(best).sqrt(),"elevation_min_m":lo,"elevation_max_m":hi,"mean_slope":mean_slope,"sample_count":r.len()})
    }).collect();
    fields.sort_by(|a, b| b["area_m2"].as_f64().unwrap().total_cmp(&a["area_m2"].as_f64().unwrap()));
    let cells: Vec<_> = sites.iter().enumerate().map(|(i, site)| {
        let wind = pcore::flame::wind_at(w,i);
        let k = highest[i];
        let site_xy = [(k % s.across) as f64 + 0.5, (k / s.across) as f64 + 0.5].map(|v| v / 16.0);
        let surface = w.relief.gust.get(w.mesh.up(i, 0, pcore::AIR));
        let (depth, peak) = crests[i];
        let peak_xy = [(peak % s.across) as f64 + 0.5, (peak / s.across) as f64 + 0.5].map(|v| v / 16.0);
        json!({"thickest_retained_m":depth,"deposit_at_sq":(depth > 0.0).then_some(peak_xy),"surface_wind_east_south_m_s":surface,"thickest_sorted_m":deepest[i],"sorted_at_sq":(deepest[i] > 0.0).then_some(site_xy),"cell":i,"at_sq":[site["x_sq"].clone(),site["y_sq"].clone()],"land_sample_area_m2":totals[i][0],"coarse_loose_volume_m3":totals[i][1],"eligible_area_m2":totals[i][2],"eligible_coarse_volume_m3":totals[i][3],"pore_wetness":site["pore_wetness"],"light_intercepted":site["light_intercepted"],"wind_east_south_m_s":wind,"wind_speed_m_s":wind[0].hypot(wind[1]),"ground_m":site["ground_m"],"wind_signed_volume_m3":totals[i][4],"wind_deposited_volume_m3":totals[i][5],"wind_removed_volume_m3":totals[i][6],"wind_sorted_volume_m3":totals[i][7],"drift":w.relief.drift.get(i).map(|d|json!({"vector_m2":d.vector_m2,"axis_m2":d.axis_m2,"gross_m2":d.gross_m2,"dry_months":d.dry_months})),"current_month_capacity":potential.get(i).map(|p|json!({"vector_m2":p.vector_m2,"dry":p.dry}))})
    }).collect();
    json!({"wind_sorted":components::describe(&deposition,s.across,s.down,&s.rows,&z),
        "inherited":components::describe(&inherited,s.across,s.down,&s.rows,&z),
        "source":{"seed":w.seed,"shape":format!("{:?}",w.terrain.shape),"year":w.year()},"thresholds":{"pore_wetness_below":DRY,"light_intercepted_below":OPEN,"coarse_share_at_least":COARSE,"loose_depth_at_least_m":LOOSE_M,"sample_slope_at_most":MAX_SLOPE,"excluded_upstream_area_m2_at_least":CHANNEL_AREA_M2},"limitations":["Coarse donor volume uses min(current loose, max(seed loose times seed coarse share + signed wind, 0)), the model donor cap; it is not a measured dry surface inventory.","Pore wetness and plant interception are cell means; land, texture and loose depth are sample based.","Channel exclusion uses contributing area, not actual wetted width; standing water is excluded.","The last surface wind includes the daily weather. Stored low wind alone is instantaneous, not a speed climatology; cross-axis wind uses the region principal axis at its camera cell, not dune crest orientation or transport.","Regions are 4-connected survey proxies, not observed dunes."],"fields":fields,"wet_controls":components::describe(&wet,s.across,s.down,&s.rows,&z),"vegetated_controls":components::describe(&vegetated,s.across,s.down,&s.rows,&z),"cells":cells})
}

/// Advance an isolated world and measure the actual wind that drives sand transport.
pub fn wind_run(w: &mut World, plan: &worldgen::schedule::Schedule, cell: usize, months: usize) -> Result<Value, String> {
    if cell >= w.mesh.cells().n() || months == 0 {
        return Err("cell must exist and months must be positive".into());
    }
    let node = w.mesh.up(cell, 0, pcore::AIR);
    let start = w.month();
    let mut rows = Vec::new();
    let mut speeds = Vec::new();
    for _ in 0..months {
        let samples = w.terrain_samples();
        let indices: Vec<_> = w.map.leaves()[cell].split(SAMPLE_DEPTH).map(|f| samples.index(&f)).collect();
        let before: Vec<_> = indices.iter().map(|&k| w.relief.wind.get(k).copied().unwrap_or(0.0)).collect();
        let _ = plan.place(w);
        pcore::step(w);
        let winds: Vec<_> = w.scratch.transport_wind.iter().filter_map(|d| d.get(node).copied()).collect();
        speeds.extend(winds.iter().map(|v| v[0].hypot(v[1])));
        let potential = pcore::space::transport::estimate(w);
        let p = &potential[cell];
        let mut deposited = 0.0;
        let mut removed = 0.0;
        for (n, &k) in indices.iter().enumerate() {
            let change = w.relief.wind.get(k).copied().unwrap_or(0.0) - before[n];
            deposited += change.max(0.0) * samples.area(k);
            removed += (-change).max(0.0) * samples.area(k);
        }
        rows.push(json!({"month_end":w.month(),"daily_transport_wind_east_south_m_s":winds,
            "estimated_capacity_vector_m2":p.vector_m2,"estimated_capacity_gross_m2":p.gross_m2,"dry":p.dry,
            "saved_drift":w.relief.drift.get(cell).map(|d|json!({"vector_m2":d.vector_m2,"axis_m2":d.axis_m2,"gross_m2":d.gross_m2,"dry_months":d.dry_months})),
            "actual_wind_deposited_volume_m3":deposited,"actual_wind_removed_volume_m3":removed}));
    }
    speeds.sort_by(f64::total_cmp);
    let quantile = |q: f64| if speeds.is_empty() { None } else { Some(speeds[((speeds.len() - 1) as f64 * q).round() as usize]) };
    let above = |threshold: f64| speeds.iter().filter(|&&v| v >= threshold).count();
    Ok(json!({"seed":w.seed,"start_month":start,"months":months,"cell":cell,"air_node":node,"monthly":rows,
        "driver_speed_m_s":{"samples":speeds.len(),"p50":quantile(0.5),"p90":quantile(0.9),"p99":quantile(0.99),"max":speeds.last(),"at_least_5_m_s":above(5.0),"at_least_10_m_s":above(10.0),"at_least_15_m_s":above(15.0)},
        "limitations":["Daily transport vectors are the same scratch inputs used by the sand law; speed thresholds are reference values, not the model's density-dependent entrainment threshold.","Capacity is a post-step estimate, not necessarily the exact capacity booked before later monthly changes; drift is saved accumulated forcing and can reset at builds.","Actual monthly deposited and removed volumes are sample layer changes, not transport capacity.","The supplied world advances in memory and does not write the snapshot."]}))
}
