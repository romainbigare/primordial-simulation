//! Snapshot facts for comparing the same cells across years and seasons.
//!
//! Cells retain their map identity only while their map is unchanged. The attached jungle
//! survey provides all groups and a tall-woody light-interception screen. `woody_intercepted`
//! uses the same renderer wall threshold but includes all heights, so short scrub counts.
//! The seed bank is standing stock, not establishment; changes in group counts between sparse
//! snapshots do not measure recruitment. Dune depth is the initial wind deposit, not a measure
//! of later wind erosion or stabilization. Relief is water-laid sediment, not wind transport.

use pcore::cover::{Parts, NO_ROOT, WALLS};
use pcore::space::{samples::Samples, terrain::SAMPLE_DEPTH};
use pcore::World;
use serde_json::{json, Value};

/// The renderer's threshold for the share of a grown plant's mass that is walls.
const WOODY_SHARE: f64 = 0.6;
/// CLI's seconds per year for its annualised rain and rise rates.
const YEAR_S: f64 = 3.15e7;

/// Stand light interception with slots below the renderer's woody threshold excluded.
fn woody_intercepted(w: &World, parts: &Parts, i: usize, land: f64) -> f64 {
    let mut c = w.life.cover(i).clone();
    for x in c.held().collect::<Vec<_>>() {
        let walls = pcore::cover::dec(c.genes[x][WALLS]);
        if walls / (1.0 + walls) < WOODY_SHARE {
            c.root[x] = NO_ROOT;
        }
    }
    c.stand(&w.chem, &w.cfg.phys, parts, land).caught
}

/// Measured stock and last-month activity by slot; root and group labels can change as slots merge.
fn cover_slots(w: &World, parts: &Parts, i: usize) -> Vec<Value> {
    let c = w.life.cover(i);
    let mm = parts.mm(&w.chem);
    c.held()
        .map(|x| {
            let ran = w.counts.ran_month.get(i).map(|r| r.slots[x]);
            json!({"slot":x,"root":c.root[x],"patch":c.patch[x],"mass_kg":c.kg(&mm,x),
            "built_kg":c.built(&mm,x),"walls_kg":c.walls(&w.cfg.phys,&mm,x),"leaf_area_m2":c.leaf(&mm,x),
            "count":c.plants[x].iter().sum::<f64>(),"in_leaf":c.in_leaf[x],"rooted":c.rooted[x],
            "root_need_m":c.need[x],"net_j_kg_month":c.net[x],"genes":c.genes[x],
            "activity":ran.map(|r|r.act),"frozen":ran.map(|r|r.frozen),"fell":ran.map(|r|r.fell),"underwater":ran.map(|r|r.wet)})
        })
        .collect()
}

/// Initial deposit and the current sample state, by area across a cell.
fn ground(w: &World, s: &Samples, i: usize) -> Value {
    let mut area = 0.0;
    let mut initial_dune = 0.0;
    let mut loose = 0.0;
    let mut laid = 0.0;
    for leaf in w.map.leaves()[i].split(SAMPLE_DEPTH) {
        let k = s.index(&leaf);
        let a = s.area(k);
        area += a;
        initial_dune += a * s.dune.get(k).copied().unwrap_or(0.0);
        loose += a * s.loose[k];
        laid += a * w.relief.at(k);
    }
    json!({"initial_wind_deposit_m":initial_dune/area.max(1e-9),"built_loose_m":loose/area.max(1e-9),
        "water_laid_relief_m":laid/area.max(1e-9)})
}

/// Full site-level facts; no persistence or causal class is assigned from one observation.
pub fn survey(w: &World) -> Value {
    let land = pcore::contract::lands(w);
    let samples = w.terrain_samples();
    let means = tape::means(w);
    let parts = w.chem.parts();
    let liquid = parts.as_ref().map_or(0, |p| p.liquid);
    let mol_m3 = w.chem.molar_volume(liquid, pcore::chem::Phase::Liquid);
    let cells: Vec<Value> = (0..w.mesh.cells().n()).map(|i| {
        let c = w.life.cover(i);
        let water = means.as_ref().map(|m| m[i]);
        let (slots, seeds, woody) = parts.as_ref().map_or_else(|| (Vec::new(),None,None), |p| {
            (cover_slots(w,p,i),Some(c.lying.kg(&p.mm(&w.chem))),Some(woody_intercepted(w,p,i,land[i])))
        });
        let ran = w.counts.ran_month.get(i);
        json!({"cell":i,"ground":ground(w,&samples,i),"land_m2":land[i],"area_m2":w.mesh.cells().area()[i],
            "rain_mm_year":w.rain[i] as f64 * mol_m3 * YEAR_S * 1e3,
            "evap_mm_year":w.evap[i] as f64 * mol_m3 * YEAR_S * 1e3,
            "pore_water_m":water.map(|m|m.pore),"pore_capacity_m":water.map(|m|m.pores),
            "pore_filled_fraction":water.map(|m|m.pore/m.pores.max(1e-9)),
            "standing_water_m":water.map(|m|m.stands),"bed_water_m":water.map(|m|m.store),
            "field_fraction":water.map(|m|m.field),"roots_filled":ran.map(|r|r.roots),
            "wet_land_share":c.wet,"moisture_idle":c.idle,"seed_bank_kg":seeds,
            "seed_lots":c.lying.held().map(|x|json!({"root":c.lying.root[x],"mol":c.lying.mol[x],"genes":c.lying.genes[x]})).collect::<Vec<_>>(),
            "grown_last_kg":w.counts.grown_last.get(i),"months_since_burn":w.counts.burnt_age.get(i),
            "last_burn":w.counts.burnt_last.get(i),"woody_intercepted":woody,"slots":slots})
    }).collect();
    json!({"source":{"year":w.year(),"seed":w.seed,"shape":format!("{:?}",w.terrain.shape),
        "size":[w.map.w,w.map.h],"south":w.cfg.lat_south,"north":w.cfg.lat_north},
        "forest":super::jungle::survey(w),"cells":cells})
}
