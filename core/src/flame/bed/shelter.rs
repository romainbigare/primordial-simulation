//! The shelter of a bed from the wind, and the layer a patch holds.

use super::*;
use crate::chem::Phase;
use crate::cover::{dec, CrownProfile, Parts, LMA};
use crate::flame::{Unlit, SORB_T};
use crate::flow::SHEET_LEAST_M;
use crate::space::terrain::SAMPLE_DEPTH;
use crate::World;

/// Albini and Baughman's (1979) share of the wind at 20 feet that blows at mid-flame (Andrews 2012): over a bed `depth`
/// ft deep in the open `OPEN_K` / ln((`WAF_A` + `WAF_B` H) / (`WAF_C` H)), H its depth; under a canopy H ft tall whose
/// crowns fill the share f of the space under it, `SHELTER_K` / (√(f H) ln((`WAF_A` + `WAF_B` H) / (`WAF_C` H))).
pub(super) const OPEN_K: f64 = 1.83;
pub(super) const SHELTER_K: f64 = 0.555;
pub(super) const WAF_A: f64 = 20.0;
pub(super) const WAF_B: f64 = 0.36;
pub(super) const WAF_C: f64 = 0.13;
/// A crown fills a third of the volume of the cylinder it would fill, so the crowns' fill is their cover times their
/// depth's share of the canopy's height over this (Andrews 2012).
pub(super) const CROWN_FILL: f64 = 3.0;
/// Metres in a foot, for the fits in feet.
pub(super) const M_PER_FT: f64 = 0.3048;

/// Albini and Baughman's wind share, mixed by the projected shelter of the fitted crowns.
/// Their intercepted share of incident light weights their height and crown depth.
pub(super) fn sheltered(crowns: &CrownProfile, depth: f64) -> f64 {
    let log = |h: f64| ((WAF_A + WAF_B * h) / (WAF_C * h)).ln();
    let bed = (depth / M_PER_FT).max(f64::MIN_POSITIVE);
    let open = (OPEN_K / log(bed)).min(1.0);
    if crowns.projected <= 0.0 {
        return open;
    }
    let fill = crowns.projected * crowns.depth / crowns.height / CROWN_FILL;
    let feet = crowns.height / M_PER_FT;
    let under = (SHELTER_K / ((fill * feet).sqrt().max(f64::MIN_POSITIVE) * log(feet))).min(open);
    (1.0 - crowns.projected) * open + crowns.projected * under
}

/// The capture area a kg of the remains on patch `k` of cell `i` held as leaves, m² per kg dry: one over the leaf mass per
/// area (`LMA`) of its slots, their mean by their built cover (their leaves fall as its remains); none with no cover.
pub(super) fn leaf_per_kg(w: &World, p: &Parts, i: usize, k: usize) -> f64 {
    let (c, mm) = (w.life.cover(i), p.mm(&w.chem));
    let (sum, all) = c.held_in(k).fold((0.0, 0.0), |(s, a), x| {
        let b = c.built(&mm, x);
        (s + b / dec(c.genes[x][LMA]), a + b)
    });
    if all > 0.0 {
        sum / all
    } else {
        0.0
    }
}

/// The layer of the remains on cell `i` at `t` K (`Layer`). The air at its top is the air near the ground
/// (`World::near_ground`); at its bottom it lies between that and saturation by the share of what its ground holds for
/// roots that its ground holds, its frozen liquid with it (`cover::soak`, `Pores::available`: the share by which the
/// ground's evaporation draws its liquid; Manabe 1969), on the drier ground: its liquid less what its saturated share
/// holds (`inside::wet_ground`). Vapour diffuses through it, so in a steady state its relative
/// vapour runs in a straight line from its top to its bottom. None where snow lies over the remains
/// (`contract::Place::snow`, `Unlit::Snow`), or before the air near the ground is read (`Unlit::Unread`).
pub(super) fn layer(w: &World, p: &Parts, i: usize, t: f64) -> Result<Layer, Unlit> {
    let ph = &w.cfg.phys;
    let near = (w.near_ground(i, p.liquid).ok_or(Unlit::Unread)? / w.chem.p_sat(p.liquid, t)).clamp(0.0, 1.0);
    let held = w.g(p.liquid, i).max(0.0);
    // Snow lying hides the remains from a flame (`contract::place`); the key liquid frozen in the ground's pores fills
    // them as the liquid does.
    if crate::contract::place(w, i).snow > 0.0 {
        return Err(Unlit::Snow);
    }
    let soak = crate::cover::soak(w, p, i, held).1;
    let share = crate::inside::saturated_share(w, i);
    let pores = w.scratch.land_pores(i).max(1e-9);
    let frozen = held * (1.0 - w.molten_last(p.liquid, i)) * w.chem.molar_volume(p.liquid, Phase::Solid) / w.mesh.cells().area()[i];
    let wet = soak.pores.available(crate::inside::rest(share, soak.filled.min(1.0)) + frozen / pores);
    let at = |c: [f64; 2]| c[0] + c[1] * (t - SORB_T);
    let bottom = near + wet * (1.0 - near);
    // (No flame runs on the land under a flood's sheet either. Which of the land is the saturated share the cell does
    // not say, so the two cannot be told apart: the larger stands for both.)
    let awash = share.max(under_sheet(w, i));
    Ok(Layer { top: near, bottom, wet, curve: [at(ph.sorb_scale), at(ph.sorb_power)], awash })
}

/// The share of the land of cell `i` under the sheet a flood left (`flow::lay_sheet`), 0..1: of the samples the flood's
/// record (`Aftermath::flood`) holds liquid over, deeper than a sheet lasts (`flow::SHEET_LEAST_M`), while the cell
/// still holds some of its sheet; none where it holds none.
fn under_sheet(w: &World, i: usize) -> f64 {
    if crate::flow::sheet_m3(w, i) <= 0.0 {
        return 0.0;
    }
    let (s, flood) = (w.terrain_samples(), &w.aftermath.flood);
    let stands = |k: usize| flood.binary_search_by_key(&(k as u32), |f| f.0).is_ok_and(|at| f64::from(flood[at].1[0]) > SHEET_LEAST_M);
    let under: f64 = w.map.leaves()[i].split(SAMPLE_DEPTH).map(|f| s.index(&f)).filter(|&k| stands(k)).map(|k| s.area(k)).sum();
    (under / crate::contract::land(w, i).max(f64::MIN_POSITIVE)).min(1.0)
}
