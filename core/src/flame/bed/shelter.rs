//! The shelter of a bed from the wind, and the layer a patch holds.

use super::*;
use crate::chem::Phase;
use crate::cover::{dec, Parts, LEAF, WALL};
use crate::flame::{Unlit, SORB_T};
use crate::life::WET_TISSUE;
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

/// The share of the low wind that reaches the flame of a bed `depth` m deep on patch `k` of cell `i` (`Bed::waf`):
/// Albini and Baughman's (1979) for open ground and for ground under a canopy, by the share of the patch's ground the
/// canopy covers, 1 − e^(−its capture area a m²), of its slots taller than `surface_m`; the canopy's height and its
/// crowns' depth are those of its tallest slot (`Cover::crown`).
pub(super) fn sheltered(w: &World, p: &Parts, (i, k): (usize, usize), depth: f64) -> f64 {
    let (ph, mm, c) = (&w.cfg.phys, p.mm(&w.chem), w.life.cover(i));
    let (ground, rho) = (crate::cover::ground(w, i).max(f64::MIN_POSITIVE), w.chem.subs[p.sub[WALL]].density[0]);
    let own = ground * c.patches[k].share;
    let log = |h: f64| ((WAF_A + WAF_B * h) / (WAF_C * h)).ln();
    let bed = (depth / M_PER_FT).max(f64::MIN_POSITIVE);
    let open = (OPEN_K / log(bed)).min(1.0);
    let tall = c.held_in(k).map(|x| (x, c.height(ph, &mm, rho, x))).filter(|&(_, h)| h > ph.surface_m);
    let (leaf, top) = tall.fold((0.0, None), |(l, t): (f64, Option<(usize, f64)>), (x, h)| {
        (l + c.leaf(ph, &mm, x), if t.is_none_or(|t| h > t.1) { Some((x, h)) } else { t })
    });
    let Some((x, h)) = top else { return open };
    let cover = 1.0 - (-leaf / own).exp();
    let (base, h) = c.crown(ph, &mm, ground, x, h);
    let fill = cover * (h - base) / h / CROWN_FILL;
    let feet = h / M_PER_FT;
    let under = (SHELTER_K / ((fill * feet).sqrt().max(f64::MIN_POSITIVE) * log(feet))).min(open);
    (1.0 - cover) * open + cover * under
}

/// The capture area a kg of the remains on patch `k` of cell `i` held as leaves, m² per kg dry: the `LEAF` gene of its
/// slots over the dry share of living tissue, their mean by their built cover (their leaves fall as its remains); none
/// with no cover.
pub(super) fn leaf_per_kg(w: &World, p: &Parts, i: usize, k: usize) -> f64 {
    let (c, mm) = (w.life.cover(i), p.mm(&w.chem));
    let (sum, all) = c.held_in(k).fold((0.0, 0.0), |(s, a), x| {
        let b = c.built(&mm, x);
        (s + b * dec(c.genes[x][LEAF]) / (1.0 - WET_TISSUE), a + b)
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
    Ok(Layer { top: near, bottom, wet, curve: [at(ph.sorb_scale), at(ph.sorb_power)], saturated: share })
}
