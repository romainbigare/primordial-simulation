//! What the world holds per cell beyond its nodes and its life, over a cut.

use super::CutCells;
use crate::flow::build::recell::Weights;
use crate::World;

/// Carry every per-cell number of `w` (laid out as `f`'s new cells) over the cut.
pub(super) fn share(w: &mut World, f: &CutCells, x: &Weights) {
    channels(w, f);
    w.rain = f.copy(&w.rain, 1);
    w.liquid_month = f.copy(&w.liquid_month, 1);
    w.evap = f.copy(&w.evap, 1);
    w.off_land = f.share(&w.off_land, &x.land);
    w.light = f.copy(&w.light, 1);
    w.rise_south = f.copy(&w.rise_south, 1);
    w.loose_bins = f.copy(&w.loose_bins, 1);
    soil(w, f, x);
    w.relief.drift = f.copy(&w.relief.drift, 1);
    counts(w, f, x);
    places(w, f, x);
}

/// The soil over the cut: its texture and pores are its old cell's; what its exchange sites hold, m³ of liquid's worth,
/// is its loose ground's, shared as that is.
fn soil(w: &mut World, f: &CutCells, x: &Weights) {
    let holds = f.share(&w.soil.iter().map(|s| s.holds).collect::<Vec<_>>(), x.solids());
    w.soil = f.copy(&w.soil, 1);
    w.soil.iter_mut().zip(holds).for_each(|(s, holds)| s.holds = holds);
}

/// The most that runs through one sample of each new cell (`World::liquid_flux`), from the samples' discharge.
fn channels(w: &mut World, f: &CutCells) {
    let s = w.terrain_samples();
    if w.discharge.len() != s.h.len() {
        w.liquid_flux = f.copy(&w.liquid_flux, 1);
        return;
    }
    let most = |l: &crate::space::tree::Leaf| l.split(s.depth()).map(|q| w.discharge[s.index(&q)]).fold(0.0, f32::max);
    w.liquid_flux = w.map.leaves().iter().map(most).collect();
}

/// The yearly and monthly counts per cell: amounts shared by the land, the rest copied.
fn counts(w: &mut World, f: &CutCells, x: &Weights) {
    let c = &mut w.counts;
    c.grown_year = f.share(&c.grown_year, &x.land);
    c.grown_last = f.share(&c.grown_last, &x.land);
    c.ran_month = f.copy(&c.ran_month, 1);
    c.flame_month = f.copy(&c.flame_month, 1);
    c.burnt_months = f.copy(&c.burnt_months, c.burnt_months.len() / f.parts.len());
    c.burnt_age = f.copy(&c.burnt_age, 1);
    c.burnt_last = f.copy(&c.burnt_last, 1);
    c.load_month = f.copy(&c.load_month, 1);
}

/// What names a cell: where a place is not known, the part with the most land stands for its old cell; a strike's too.
/// The heat an edit added to a cell's remains is shared by the land they lie on.
fn places(w: &mut World, f: &CutCells, x: &Weights) {
    let heir: Vec<u32> = (0..f.parts.len()).map(|i| f.heir(i, &x.land) as u32).collect();
    let to = |i: &mut u32| *i = heir.get(*i as usize).copied().unwrap_or(*i);
    w.strikes.iter_mut().for_each(to);
    w.events.iter_mut().for_each(|e| to(&mut e.node));
    w.counts.taker_slain.iter_mut().for_each(|k| to(&mut k.cell));
    w.counts.taker_meals.iter_mut().for_each(|k| to(&mut k.cell));
    w.counts.taker_kills.iter_mut().for_each(|k| to(&mut k.cell));
    w.counts.taker_days.iter_mut().for_each(|d| {
        to(&mut d.cell);
        to(&mut d.from);
    });
    w.counts.taker_flows.iter_mut().for_each(|t| {
        to(&mut t.from);
        to(&mut t.to);
    });
    for (i, [heat, share]) in std::mem::take(&mut w.heated) {
        f.share_of(i as usize, heat, &x.land, |c, q| w.heated.push((c as u32, [q, share])));
    }
}
