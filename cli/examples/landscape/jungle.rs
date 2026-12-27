//! A read-only forest survey. Sites are cells; terrain samples locate their channels.
//! Individual group crown projections are summed, not unioned, and can overlap. Height bands,
//! temperature and wetness are measurements for selection, not biome or age classifications.
//! Open-pool distance is to a participating cell centre, a coarse coastal proximity proxy.
//! Tall woody interception uses the renderer's grown-wall threshold, and slots whose largest
//! group is at least 5 m; it includes younger groups in those slots, not just tall leaves.

use pcore::cover::Parts;
use pcore::space::{network::NONE, terrain::SAMPLE_DEPTH};
use pcore::World;
use serde_json::{json, Value};

/// The renderer's woody threshold for the share of a grown plant's mass that is walls.
const WOODY_SHARE: f64 = 0.6;
/// Minimum height of a slot's largest group in the tall-woody screen, m.
const TALL_WOODY_M: f64 = 5.0;

/// Light intercepted by slots classed as woody with a tall group; other slots are excluded.
fn woody_interception(w: &World, parts: &Parts, i: usize, land: f64) -> f64 {
    let mut cover = w.life.cover(i).clone();
    let mm = parts.mm(&w.chem);
    let rho = w.chem.subs[parts.sub[pcore::life::WALL]].density[0];
    for x in cover.held().collect::<Vec<_>>() {
        let walls = pcore::cover::dec(cover.genes[x][pcore::cover::WALLS]);
        let woody = walls / (1.0 + walls) >= WOODY_SHARE;
        if !woody || cover.height(&w.cfg.phys, &mm, rho, x) < TALL_WOODY_M {
            cover.root[x] = pcore::cover::NO_ROOT;
        }
    }
    cover.stand(&w.chem, &w.cfg.phys, parts, land).caught
}

/// For each cell, the actual groups and their model-derived dimensions and capture area.
fn groups(w: &World, parts: &Parts, i: usize, land: f64) -> Vec<Value> {
    let cover = w.life.cover(i);
    let mm = parts.mm(&w.chem);
    let rho = w.chem.subs[parts.sub[pcore::life::WALL]].density[0];
    let mut out = Vec::new();
    for x in cover.held() {
        let sizes = cover.sizes(&w.cfg.phys, &mm, x);
        let capture = cover.leaf(&mm, x);
        for g in 0..sizes.held {
            let h = sizes.height(&w.cfg.phys, rho, g);
            let leaf = capture * sizes.leaf[g];
            let crown = pcore::cover::crown_projection(&w.cfg.phys, h, leaf, sizes.footprint(&w.cfg.phys, g), cover.holds(land, x));
            out.push(json!({"slot":x,"group":g,"root":cover.root[x],"patch":cover.patch[x],
                "height_m":h,"count":sizes.count[g],"mass_per_plant_kg":sizes.mass[g],
                "wall_share":sizes.walls[g],"leaf_area_m2":leaf,"crown_projection_m2":crown,
                "in_leaf":cover.in_leaf[x],"rooted":cover.rooted[x],"net_j_kg_month":cover.net[x],
                "patch_age_years":cover.patches[cover.patch[x] as usize].age,
                "genes":cover.genes[x]}));
        }
    }
    out
}

/// The sample in each cell carrying its greatest year-mean discharge, and the outlet it follows.
fn channels(w: &World) -> Vec<Option<Value>> {
    let samples = w.terrain_samples();
    w.map
        .leaves()
        .iter()
        .map(|leaf| {
            let best = leaf
                .split(SAMPLE_DEPTH)
                .map(|l| samples.index(&l))
                .filter(|&k| samples.to[k] != NONE && w.discharge.get(k).copied().unwrap_or(0.0) > 0.0)
                .max_by(|&a, &b| w.discharge[a].total_cmp(&w.discharge[b]));
            best.map(|k| {
                let x = (k % samples.across) as f64 / samples.across as f64 * w.map.w as f64 + 0.5 * w.map.w as f64 / samples.across as f64;
                let y = (k / samples.across) as f64 / samples.down as f64 * w.map.h as f64 + 0.5 * w.map.h as f64 / samples.down as f64;
                json!({"sample":k,"x_sq":x,"y_sq":y,"height_m":samples.height_now(&w.relief,k),
                "downstream_sample":samples.to[k],"discharge_mol_s_year_mean":w.discharge[k],"upstream_area_m2":samples.up[k]})
            })
        })
        .collect()
}

/// Distance to the centre of the nearest cell participating in a nonempty open-low-ground pool.
fn open_distances(w: &World) -> Vec<Option<f64>> {
    let mesh = w.mesh.cells();
    let mut open: Vec<usize> =
        w.pools().into_iter().filter(|p| p.low && p.area > 0.0).flat_map(|p| p.cells.into_iter().map(|c| c as usize)).collect();
    open.sort_unstable();
    open.dedup();
    (0..mesh.n())
        .map(|i| {
            open.iter()
                .map(|&j| {
                    let d = mesh.offset(i, j);
                    d[0].hypot(d[1])
                })
                .min_by(f64::total_cmp)
        })
        .collect()
}

/// Cell-level physical conditions and group structure, with terrain sample channel locations.
pub fn survey(w: &World) -> Value {
    let land = pcore::contract::lands(w);
    let ecology = super::ecology::survey(w);
    let channels = channels(w);
    let coast = open_distances(w);
    let parts = w.chem.parts();
    let cells: Vec<Value> = (0..w.mesh.cells().n())
        .map(|i| {
            json!({
                "cell":i,"groups":parts.as_ref().map_or_else(Vec::new, |p| groups(w, p, i, land[i])),
                "tall_woody_light_intercepted":parts.as_ref().map(|p| woody_interception(w, p, i, land[i])),
                "main_channel":channels[i],"open_pool_cell_distance_m":coast[i]
            })
        })
        .collect();
    json!({"year":w.year(),"ecology":ecology,"cells":cells})
}
