//! Ecology measurements from the simulation's own cover, ground, and flow state.
//!
//! Sites are stable cell indices for matching snapshots of the same map. Light interception is
//! measured for all vegetation. Connected tall-canopy closure is a proxy using summed projected
//! crowns of groups at least 2 m tall over at least 50% of land, joined across positive-width
//! boundaries. Crown projections can overlap, so this is an upper-bound proxy, not a forest
//! classification.
//! Capture area, height, latitude, rain, wet ground and shore proximity are reported separately
//! so habitat and transitions can be assessed without invented biome rules. Wet land share is
//! the cover's last monthly saturated share, and moisture idle is its yearly moisture limitation.
//! Coastal potential means the cell or a neighbour belongs to a nonempty open-low-ground pool;
//! it is coarse proximity, not a measured shoreline. Burn history is the counters' last burn
//! and months since burn, when available. Pond area and level are Flow's actual pool values;
//! passes are terrain sample indices. Tall plant counts and summed crown projections include only
//! groups at least 2 m tall. Projection is the canopy law's per-group value, and the sum can
//! overlap; it is not a union of crown area. Patch ages are years since creation, or a share-weighted mean after merging.

use pcore::World;
use serde_json::{json, Value};

/// Minimum summed tall-crown projection per land area for connected closure.
const CLOSED: f64 = 0.5;
/// Minimum large-plant height for the tall closed-cover proxy, m.
const TALL_M: f64 = 2.0;
/// Seconds per year used by the CLI rain table.
const YEAR_S: f64 = 3.15e7;

pub fn survey(w: &World) -> Value {
    let mesh = w.mesh.cells();
    let land = pcore::contract::lands(w);
    let samples = w.terrain_samples();
    let pools = w.pools();
    let parts = w.chem.parts();
    let means = tape::means(w);
    let liquid = parts.as_ref().map_or(0, |p| p.liquid);
    let liquid_m3 = w.chem.molar_volume(liquid, pcore::chem::Phase::Liquid);
    let mut coastal = vec![false; mesh.n()];
    for pool in pools.iter().filter(|p| p.low && p.area > 0.0) {
        for &cell in &pool.cells {
            coastal[cell as usize] = true;
        }
    }
    let mut closed = vec![false; mesh.n()];
    let mut sites = Vec::with_capacity(mesh.n());
    for i in 0..mesh.n() {
        let cover = w.life.cover(i);
        let [west, north, east, south] = w.map.bounds(i);
        let wetness = means.as_ref().map(|m| m[i].pore / m[i].pores.max(1e-9));
        let (mass, leaf, caught, height, tall_count, tall_crown) = if let Some(ref p) = parts {
            let stand = cover.stand(&w.chem, &w.cfg.phys, p, land[i]);
            let mm = p.mm(&w.chem);
            let rho = w.chem.subs[p.sub[pcore::life::WALL]].density[0];
            let height = cover.held().map(|x| cover.height(&w.cfg.phys, &mm, rho, x)).fold(0.0_f64, f64::max);
            let mut count = 0.0;
            let mut crown = 0.0;
            for x in cover.held() {
                let sizes = cover.sizes(&w.cfg.phys, &mm, x);
                for g in 0..sizes.held {
                    let h = sizes.height(&w.cfg.phys, rho, g);
                    if h >= TALL_M {
                        count += sizes.count[g];
                        crown += pcore::cover::crown_projection(
                            &w.cfg.phys,
                            h,
                            cover.leaf(&mm, x) * sizes.leaf[g],
                            sizes.footprint(&w.cfg.phys, g),
                            cover.holds(land[i], x),
                        );
                    }
                }
            }
            (stand.mass, stand.leaf, stand.caught, height, count, crown)
        } else {
            (0.0, 0.0, 0.0, 0.0, 0.0, 0.0)
        };
        closed[i] = land[i] > 0.0 && tall_crown / land[i] >= CLOSED;
        let adjacent_water = mesh.around(i).1.iter().any(|&j| land[j as usize] < mesh.area()[j as usize]);
        sites.push(json!({
            "cell": i, "area_m2": mesh.area()[i], "land_m2": land[i],
            "latitude_deg": mesh.lat()[i], "ground_m": w.surface_z(i),
            "x_sq": (west + east) / 2.0, "y_sq": (north + south) / 2.0,
            "ground_k": w.t_ground_last(i), "pore_wetness": wetness,
            "rain_mm_year": w.rain[i] as f64 * liquid_m3 * YEAR_S * 1e3,
            "rain_mol_m2_s": w.rain[i], "evap_mol_m2_s": w.evap[i],
            "runoff_mol_s": w.liquid_flux[i], "cover_kg": mass,
            "capture_area_m2": leaf, "light_intercepted": caught,
            "max_plant_height_m": height, "tall_plant_count": tall_count,
            "tall_crown_projection_sum_m2": tall_crown,
            "patches": cover.patches.iter().filter(|p| p.share > 0.0).map(|p| json!({"share": p.share, "age_years": p.age})).collect::<Vec<_>>(),
            "wet_land_share": cover.wet,
            "moisture_idle": cover.idle, "adjacent_water": adjacent_water,
            "coastal_potential": coastal[i] || mesh.around(i).1.iter().any(|&j| coastal[j as usize]),
            "months_since_burn": w.counts.burnt_age.get(i),
            "last_burn": w.counts.burnt_last.get(i),
            "closed_canopy": closed[i]
        }));
    }
    let mut seen = vec![false; mesh.n()];
    let mut components = Vec::new();
    for i in 0..mesh.n() {
        if !closed[i] || seen[i] {
            continue;
        }
        let mut stack = vec![i];
        seen[i] = true;
        let mut area = 0.0;
        let mut cells = 0;
        while let Some(j) = stack.pop() {
            area += land[j];
            cells += 1;
            let (links, neighbours) = mesh.around(j);
            for (&link, &k) in links.iter().zip(neighbours) {
                if mesh.width()[link as usize] <= 0.0 {
                    continue;
                }
                let k = k as usize;
                if closed[k] && !seen[k] {
                    seen[k] = true;
                    stack.push(k);
                }
            }
        }
        components.push(json!({"cells": cells, "land_m2": area}));
    }
    let lakes: Vec<Value> = pools
        .iter()
        .enumerate()
        .filter(|(_, p)| !p.low)
        .map(|(id, p)| {
            let pond = samples.ponds[p.pond];
            json!({"pool": id, "pond": p.pond, "level_m": p.level, "area_m2": p.area,
            "volume_m3": p.volume, "outlet_sample": pond.pass, "outlet_height_m": pond.level,
            "downstream_pool": p.next, "cells": p.cells})
        })
        .collect();
    let transitions: Vec<Value> = mesh
        .a()
        .iter()
        .zip(mesh.b())
        .zip(mesh.width())
        .filter(|(_, width)| **width > 0.0)
        .map(|((&a, &b), &width)| json!({"a": a, "b": b, "shared_width_m": width}))
        .collect();
    json!({"sites": sites, "adjacencies": transitions, "closed_canopy_components": components, "lakes": lakes})
}
