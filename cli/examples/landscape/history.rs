//! Saved disturbance records and their locations, without inferring individual trees.

use pcore::World;
use serde_json::{json, Value};

/// Cell records and the terrain samples retaining flood or wrack marks.
pub fn survey(w: &World) -> Value {
    let land = pcore::contract::lands(w);
    let parts = w.chem.parts();
    let cells: Vec<Value> = (0..w.mesh.cells().n())
        .filter_map(|i| {
            let cover = w.life.cover(i);
            let patches: Vec<Value> = cover
                .patches
                .iter()
                .enumerate()
                .filter_map(|(p, patch)| {
                    let mass =
                        parts.as_ref().map_or(0.0, |parts| patch.snag.iter().zip(parts.mm(&w.chem)).map(|(&n, mm)| n * mm).sum::<f64>());
                    if mass <= 0.0 {
                        return None;
                    }
                    let lie = patch.lie.map(f64::from);
                    let lying = lie[0].hypot(lie[1]).min(1.0);
                    Some(json!({"patch":p,"ground_share":patch.share,"dead_walls_kg":mass,
                "dead_walls_kg_per_land_m2":mass / land[i].max(1e-9),
                "height_m":patch.snag_h,"age_years":patch.snag_age,
                "lying_vector_east_south":lie,"lying_fraction_proxy":lying,
                "lying_walls_kg_proxy":mass*lying,"standing_walls_kg_proxy":mass*(1.0-lying),
                "sample":patch.at,"footprint":format!("{:?}",patch.foot)}))
                })
                .collect();
            let burn = pcore::flame::last_burn(w, i);
            let burned = pcore::flame::burnt_year(w, i);
            if patches.is_empty() && burned <= 0.0 && burn[0] <= 0.0 {
                return None;
            }
            let [west, north, east, south] = w.map.bounds(i);
            Some(json!({"cell":i,"bounds_sq":[west,north,east,south],"centre_sq":[(west+east)*0.5,(north+south)*0.5],
            "land_m2":land[i],"ground_m":w.surface_z(i),"burnt_year_fraction_sum":burned,
            "months_since_burn_capped":pcore::flame::since(w,i),"last_burn_land_and_soft_share":burn,"patches":patches}))
        })
        .collect();
    let s = w.terrain_samples();
    let flood: Vec<Value> = w.aftermath.flood.iter().filter_map(|&(k, v)| {
        let k = k as usize;
        if k >= s.across * s.down || (v[0] <= 0.0 && v[1] <= 0.0 && v[2] <= 0.0) { return None; }
        let x = (k % s.across) as f64 / s.across as f64 * w.map.w as f64 + 0.5 * w.map.w as f64 / s.across as f64;
        let y = (k / s.across) as f64 / s.down as f64 * w.map.h as f64 + 0.5 * w.map.h as f64 / s.down as f64;
        Some(json!({"sample":k,"square":[x,y],"cell":w.cell_under([x,y]),"downstream_sample":s.to[k],"annual_mean_discharge_mol_s":w.discharge.get(k).copied().unwrap_or(0.0),
            "ground_m":s.height_now(&w.relief,k),"remaining_sheet_m":v[0],"peak_flood_m":v[1],"wrack_kg_m2":v[2]}))
    }).collect();
    json!({"year":w.year(),"seed":w.seed,"size":[w.map.w,w.map.h],"cells":cells,"flood_samples":flood})
}
