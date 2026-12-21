//! Inspect recorded splits against the actual terrain graph, not inferred visual branches.
use std::collections::{BTreeMap, HashSet};

use pcore::space::{network::NONE, samples::Samples, terrain::SAMPLE_DEPTH};
use pcore::World;
use serde_json::{json, Value};

/// Trace from the fork through the original downhill graph, stopping at the recorded join.
fn path(s: &Samples, from: usize, first: usize, join: usize) -> (Vec<usize>, &'static str) {
    if from >= s.h.len() || first >= s.h.len() || join >= s.h.len() {
        return (Vec::new(), "invalid_index");
    }
    let mut nodes = vec![from];
    let mut seen = HashSet::from([from]);
    let mut k = first;
    loop {
        if k >= s.h.len() {
            return (nodes, "invalid_index");
        }
        if !seen.insert(k) {
            return (nodes, "cycle");
        }
        nodes.push(k);
        if k == join {
            return (nodes, "joined");
        }
        if s.to[k] == NONE {
            return (nodes, "ended_before_join");
        }
        k = s.to[k] as usize;
    }
}

/// Sample centre in square coordinates, from the north-west of the map.
fn centre(w: &World, s: &Samples, k: usize) -> [f64; 2] {
    [
        (k % s.across) as f64 / (s.across as f64 / w.map.w as f64) + 0.5 / (s.across as f64 / w.map.w as f64),
        (k / s.across) as f64 / (s.down as f64 / w.map.h as f64) + 0.5 / (s.down as f64 / w.map.h as f64),
    ]
}

fn edge_m(w: &World, s: &Samples, a: usize, b: usize) -> f64 {
    let x = centre(w, s, a);
    let y = centre(w, s, b);
    ((x[0] - y[0]).hypot(x[1] - y[1])) * w.map.side
}

/// Test a centre against the polygon. This is a sampling proxy, not an exact land/water mask.
fn inside(p: [f64; 2], poly: &[[f64; 2]]) -> bool {
    let mut hit = false;
    for i in 0..poly.len() {
        let a = poly[i];
        let b = poly[(i + 1) % poly.len()];
        let cross = (p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0]);
        let along = (p[0] - a[0]) * (p[0] - b[0]) + (p[1] - a[1]) * (p[1] - b[1]);
        if cross.abs() < 1e-12 && along <= 0.0 {
            return false;
        }
        if (a[1] > p[1]) != (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0] {
            hit = !hit;
        }
    }
    hit
}

fn nodes(w: &World, s: &Samples, cells: &[usize], path: &[usize]) -> Vec<Value> {
    let mut distance = 0.0;
    path.iter().enumerate().map(|(i, &k)| {
        if i > 0 { distance += edge_m(w, s, path[i - 1], k); }
        let soil = pcore::soil::texture_at(s, &w.terrain.makes, w.cfg.gravity, k);
        let drop = (i > 0).then(|| s.height_now(&w.relief, path[i - 1]) - s.height_now(&w.relief, k));
        let slope = (i > 0).then(|| drop.unwrap_or(0.0) / edge_m(w, s, path[i - 1], k).max(1e-9));
        json!({"sample":k,"at_sq":centre(w,s,k),"cell":cells[k],"distance_m":distance,
            "ground_m":s.height_now(&w.relief,k),"terrain_height_m":s.h[k],"drop_from_previous_m":drop,"slope_from_previous":slope,"to":s.to[k],
            "drainage_area_m2":s.up[k],"discharge_mol_s_year_mean":w.discharge.get(k),
            "loose_depth_m":s.loose[k],"settled_depth_m":s.settled[k],"deposit_age_years":s.age[k],
            "grain_coarse":soil.coarse,"grain_fine":soil.fine,"pond":s.pond[k]})
    }).collect()
}

fn report(w: &World) -> Value {
    let s = w.terrain_samples();
    let mut cells = vec![usize::MAX; s.h.len()];
    for (i, leaf) in w.map.leaves().iter().enumerate() {
        for sample in leaf.split(SAMPLE_DEPTH) {
            cells[s.index(&sample)] = i;
        }
    }
    let land = pcore::contract::lands(w);
    let parts = w.chem.parts();
    let entries: Vec<Value> = w
        .forks
        .iter()
        .map(|fork| {
            let from = fork.from as usize;
            let via = fork.via as usize;
            let join = fork.join as usize;
            let first = s.to.get(from).copied().unwrap_or(NONE);
            let (primary, primary_status) = path(&s, from, first as usize, join);
            let (secondary, secondary_status) = path(&s, from, via, join);
            let joined = primary_status == "joined" && secondary_status == "joined";
            let mut polygon: Vec<[f64; 2]> = primary.iter().map(|&k| centre(w, &s, k)).collect();
            polygon.extend(secondary.iter().rev().skip(1).take(secondary.len().saturating_sub(2)).map(|&k| centre(w, &s, k)));
            let area_sq = if joined && polygon.len() >= 3 {
                (0..polygon.len())
                    .map(|i| {
                        let a = polygon[i];
                        let b = polygon[(i + 1) % polygon.len()];
                        a[0] * b[1] - b[0] * a[1]
                    })
                    .sum::<f64>()
                    .abs()
                    * 0.5
            } else {
                0.0
            };
            let mut interior = Vec::new();
            if joined && polygon.len() >= 3 {
                let x0 = polygon.iter().map(|p| p[0]).fold(f64::INFINITY, f64::min);
                let x1 = polygon.iter().map(|p| p[0]).fold(f64::NEG_INFINITY, f64::max);
                let y0 = polygon.iter().map(|p| p[1]).fold(f64::INFINITY, f64::min);
                let y1 = polygon.iter().map(|p| p[1]).fold(f64::NEG_INFINITY, f64::max);
                let sx = s.across as f64 / w.map.w as f64;
                let sy = s.down as f64 / w.map.h as f64;
                for y in (y0 * sy).floor().max(0.0) as usize..=((y1 * sy).ceil() as usize).min(s.down - 1) {
                    for x in (x0 * sx).floor().max(0.0) as usize..=((x1 * sx).ceil() as usize).min(s.across - 1) {
                        let k = y * s.across + x;
                        if inside(centre(w, &s, k), &polygon) {
                            interior.push(k);
                        }
                    }
                }
            }
            let interior_area: f64 = interior.iter().map(|&k| s.area(k)).sum();
            let sediment_area: f64 = interior.iter().filter(|&&k| s.settled[k] > 0.0).map(|&k| s.area(k)).sum();
            let cell = cells.get(from).copied().filter(|&i| i < land.len());
            let cover = cell.and_then(|i| {
                parts.as_ref().map(|p| {
                    let c = w.life.cover(i);
                    let stand = c.stand(&w.chem, &w.cfg.phys, p, land[i]);
                    json!({"cell":i,"cell_land_m2":land[i],"live_cover_kg":stand.mass,"leaf_area_m2":stand.leaf,
                "plants":c.held().map(|x| c.plants[x].iter().sum::<f64>()).sum::<f64>()})
                })
            });
            let interior_details: Vec<Value> = interior.iter().map(|&k| {
                let i = cells[k];
                let actual_cover = (i < land.len()).then(|| parts.as_ref().map(|p| {
                    let stand = w.life.cover(i).stand(&w.chem, &w.cfg.phys, p, land[i]);
                    json!({"cell_land_m2":land[i],"live_cover_kg":stand.mass,"leaf_area_m2":stand.leaf})
                })).flatten();
                json!({"sample":k,"at_sq":centre(w,&s,k),"cell":i,"sample_area_m2":s.area(k),
                    "ground_m":s.height_now(&w.relief,k),"terrain_height_m":s.h[k],"unbuilt_relief_change_m":s.height_now(&w.relief,k)-s.h[k],
                    "loose_depth_m":s.loose[k],"settled_depth_m":s.settled[k],"deposit_age_years":s.age[k],"pond":s.pond[k],"parent_cell_cover":actual_cover})
            }).collect();
            let share = fork.share as f64;
            let secondary_q = fork.mol_s as f64;
            let total = (share > 0.0).then_some(secondary_q / share);
            // The display's channel law uses the key liquid's molar volume. A dry parent cell can
            // still carry runoff from upstream, so its local liquid inventory is not a flow test.
            let per_mol = parts.as_ref().map(|p| w.chem.molar_volume(p.liquid, pcore::chem::Phase::Liquid));
            let channel = per_mol.map(|v| w.cfg.phys.channel(secondary_q * v));
            let length = |p: &[usize]| p.windows(2).map(|edge| edge_m(w, &s, edge[0], edge[1])).sum::<f64>();
            let separation = if joined { secondary.iter().map(|&a| primary.iter().map(|&b| edge_m(w, &s, a, b)).fold(f64::INFINITY, f64::min)).fold(0.0_f64, f64::max) } else { 0.0 };
            let primary_channel = per_mol.zip(total).map(|(v, q)| w.cfg.phys.channel((q - secondary_q) * v));
            json!({"from":fork.from,"via":fork.via,"join":fork.join,"secondary_share":fork.share,
            "secondary_mol_s_month":fork.mol_s,"inferred_total_mol_s_month":total,
            "inferred_primary_mol_s_month":total.map(|q| q-secondary_q),
            "secondary_channel_estimate":channel.map(|c| json!({"width_m":c.width,"depth_m":c.depth,"speed_m_s":c.speed})),
            "primary_channel_estimate":primary_channel.map(|c| json!({"width_m":c.width,"depth_m":c.depth,"speed_m_s":c.speed})),
            "primary_length_m":length(&primary),"secondary_length_m":length(&secondary),"max_nearest_centre_separation_m":joined.then_some(separation),
            "primary_status":primary_status,"secondary_status":secondary_status,
            "primary_steps":primary.len().saturating_sub(1),"secondary_steps":secondary.len().saturating_sub(1),
            "primary_skipped_before_join":primary.len().saturating_sub(2),"secondary_skipped_before_join":secondary.len().saturating_sub(2),
            "primary":nodes(w,&s,&cells,&primary),"secondary":nodes(w,&s,&cells,&secondary),
            "between_centerlines_m2":joined.then_some(area_sq*w.map.side*w.map.side),
            "interior_sample_centres":interior.len(),"interior_sample_area_m2":interior_area,
            "interior_settled_sample_area_m2":sediment_area,"interior_samples":interior,"interior_details":interior_details,
            "cell_cover":cover})
        })
        .collect();
    json!({"source":{"seed":w.seed,"year":w.year(),"size":[w.map.w,w.map.h],"shape":format!("{:?}",w.terrain.shape).to_lowercase(),"cell_m":w.map.side},
        "samples":{"across":s.across,"down":s.down},"fork_count":entries.len(),"forks":entries,
        "limits":"Enclosed area is between sample-centre polylines, not measured exposed bar. Interior areas count sample centres; vegetation is cell-wide. Annual mean sample discharge differs from recorded monthly split."})
}

/// Reports snapshots and matches forks by source and secondary link on the same generated map.
pub fn survey(worlds: &[World]) -> Result<Value, String> {
    if worlds.is_empty() {
        return Err("braid needs at least one snapshot".into());
    }
    let first = &worlds[0];
    if worlds.iter().any(|w| w.map.wrap) {
        return Err("braid currently supports planar island maps only".into());
    }
    if worlds.iter().any(|w| {
        w.seed != first.seed
            || w.map.w != first.map.w
            || w.map.h != first.map.h
            || w.map.side != first.map.side
            || w.cfg.lat_south != first.cfg.lat_south
            || w.cfg.lat_north != first.cfg.lat_north
            || w.terrain_samples().across != first.terrain_samples().across
            || w.terrain_samples().down != first.terrain_samples().down
            || format!("{:?}", w.terrain.shape) != format!("{:?}", first.terrain.shape)
    }) {
        return Err("braid snapshots must have the same seed, dimensions, cell scale, latitude band, sample grid and terrain shape".into());
    }
    let snapshots: Vec<Value> = worlds.iter().map(report).collect();
    let mut comparisons = Vec::new();
    for pair in worlds.windows(2) {
        let map = |w: &World| w.forks.iter().map(|f| ((f.from, f.via), (f.join, f.share, f.mol_s))).collect::<BTreeMap<_, _>>();
        let a = map(&pair[0]);
        let b = map(&pair[1]);
        let mut keys: Vec<_> = a.keys().chain(b.keys()).copied().collect();
        keys.sort_unstable();
        keys.dedup();
        let describe = |w: &World, key: (u32, u32), value: &(u32, f32, f32)| {
            let s = w.terrain_samples();
            let (primary, _) = path(&s, key.0 as usize, s.to.get(key.0 as usize).copied().unwrap_or(NONE) as usize, value.0 as usize);
            let (secondary, _) = path(&s, key.0 as usize, key.1 as usize, value.0 as usize);
            let heights = [key.0, key.1, value.0].map(|k| ((k as usize) < s.h.len()).then(|| s.height_now(&w.relief, k as usize)));
            json!({"join":value.0,"share":value.1,"mol_s":value.2,"control_ground_m":heights,"primary_samples":primary,"secondary_samples":secondary})
        };
        let changes: Vec<Value> = keys.into_iter().map(|key| json!({"from":key.0,"via":key.1,"before":a.get(&key).map(|v| describe(&pair[0],key,v)),"after":b.get(&key).map(|v| describe(&pair[1],key,v))})).collect();
        comparisons.push(json!({"from_year":pair[0].year(),"to_year":pair[1].year(),"links":changes}));
    }
    Ok(json!({"snapshots":snapshots,"comparisons":comparisons}))
}
