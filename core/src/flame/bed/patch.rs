//! What the remains on each patch of a cell are to a flame, and the bed it finds for them.

use super::*;
use crate::cover::{per_input, Parts, MATTER, WALL};
use crate::flame::{Unlit, CARRY_SHARE};
use crate::World;

/// What the remains lying on a patch of a land cell's cover and the cured leaves standing over them (`Cover::cured`)
/// are to a flame this month: the patch's share of the cell, and the share of the cell's remains and cured leaves that
/// lie on it (`parts`); the load of the remains, kg a m² of the patch's land; the load of the cured leaves dry enough to
/// flame, kg a m²; the share of the patch's ground they cover; the mean liquid per kg dry of what flames (its moisture)
/// and the most a kg could hold and still carry a flame (their moisture of extinction); what a kg of them frees burning,
/// J, and what lighting a kg of them takes, J; the least load whose flame holds its heat (`least`), kg a m²; and the
/// shares of the remains' load dry enough to flame and to smoulder (`layer`); the density of its particles, kg/m³ (the
/// frame's); the share of the low wind that reaches the height of its flame (`sheltered`); the bulk density of the
/// soft tissue in the crowns standing over it, kg/m³ (`crowns`); the share of the patch's ground it lies over (all of
/// it, but where heat added lit a part, `heated`); and whether heat added from outside lit it and the crowns over it
/// (`heated`: it burns where it does not carry a flame of its own, and the crowns burn whole).
#[derive(Clone, Copy, Debug)]
pub struct Bed {
    pub share: f64,
    pub part: f64,
    pub load: f64,
    pub standing: f64,
    pub cover: f64,
    pub moist: f64,
    pub extinct: f64,
    pub heat: f64,
    pub light: f64,
    pub least: f64,
    pub flaming: f64,
    pub smoulder: f64,
    pub particle_rho: f64,
    pub waf: f64,
    pub canopy: f64,
    pub over: f64,
    pub kept: bool,
}

impl Bed {
    /// Whether a flame runs through it: its remains cover the ground past the site-percolation threshold, so they join
    /// across it (`CARRY_SHARE`), and the part dry enough that the heat a burning kg sends ahead dries and lights the
    /// next kg is as much as a flame needs to hold its heat (`least`).
    pub fn carries(&self) -> bool {
        self.unlit().is_none()
    }
    /// Why it carries no flame (`carries`), or none where it does: a bed covers the ground past the threshold before
    /// its share saturated or under a sheet is taken off (`patch_bed`), so short of it here its ground is too wet (`Unlit::Wet`); a part
    /// dry enough to flame short of the least load is too damp (`Unlit::Damp`).
    pub fn unlit(&self) -> Option<Unlit> {
        if self.cover < CARRY_SHARE {
            Some(Unlit::Wet)
        } else if self.flaming <= 0.0 || self.flames() < self.least {
            Some(Unlit::Damp)
        } else {
            None
        }
    }
    /// The load of its part that flames, kg a m² of land: the cured leaves and the top of the remains.
    pub fn flames(&self) -> f64 {
        self.standing + self.flaming * self.load
    }
    /// The depth of its part that flames, m: the cured leaves standing at `cured_rho`, the remains lying at
    /// `litter_rho`.
    pub fn depth(&self, ph: &crate::Physics) -> f64 {
        self.standing / ph.cured_rho + self.flaming * self.load / ph.litter_rho
    }
}

/// The share of the remains and the cured leaves of a cell that lie on each of its cover's patches in use: their
/// plants shed them, and what a stand sheds is its leaves' turnover, so each patch holds its share of the body matter
/// of the cell's cover (`MATTER`); by its share of the cell where the cover holds none.
pub(super) fn parts(c: &crate::cover::Cover) -> Vec<f64> {
    let n = c.patch_count();
    let matter: Vec<f64> = (0..n).map(|k| c.held_in(k).map(|x| c.mol[x][MATTER].max(0.0)).sum()).collect();
    let all: f64 = matter.iter().sum();
    (0..n).map(|k| if all > 0.0 { matter[k] / all } else { c.patches[k].share }).collect()
}

/// The remains lying on each patch in use of land cell `i`'s cover and the cured leaves standing over them as a flame
/// meets them this month (`Bed`, `patch_bed`), or why there are none (`Unlit`); the layer they lie in is the cell's
/// (`layer`), read once.
pub fn beds(w: &World, p: &Parts, i: usize) -> Vec<Result<Bed, Unlit>> {
    if !fuel_lies(w, p, i) {
        return Vec::new();
    }
    let mut layer = None;
    parts(w.life.cover(i)).into_iter().enumerate().map(|(k, part)| patch_bed(w, p, (i, k, part), &mut layer)).collect()
}

/// The cured leaves standing on land cell `i` (`Cover::cured`), kg a m² of its land.
pub(super) fn cured_load(w: &World, p: &Parts, i: usize) -> f64 {
    let (mm, land) = (p.mm(&w.chem), crate::contract::land(w, i));
    let standing_dead = w.life.cover(i).cured.map(|m| m.max(0.0));
    if land > 0.0 {
        (standing_dead[MATTER] * mm[MATTER] + standing_dead[WALL] * mm[WALL]) / land
    } else {
        0.0
    }
}

/// Whether anything that burns lies on or stands over land cell `i`: remains on its ground or cured leaves (`fuel`). Where
/// none does, no patch of it has a bed (`Unlit::Bare`).
pub(super) fn fuel_lies(w: &World, p: &Parts, i: usize) -> bool {
    crate::contract::remains_in(w, i, |k| w.g(k, i)) > 0.0 || cured_load(w, p, i) > 0.0
}

/// What the remains on a patch and the cured leaves over them are before their liquid is read (`fuel`): the patch's
/// share of the cell, the loads of the remains and of the cured leaves, kg a m² of its land, the share of its ground
/// they cover, the ground's temperature, K, what a kg frees burning and what warming a dry kg to `t_light` takes, J, and
/// what a kg of the key liquid they hold takes to boil off, J.
pub(super) struct Fuel {
    pub(super) share: f64,
    pub(super) load: f64,
    pub(super) cured: f64,
    pub(super) cover: f64,
    pub(super) t: f64,
    pub(super) heat: f64,
    pub(super) dry: f64,
    pub(super) per_liquid: f64,
}

/// The fuel on patch `k` of land cell `i`'s cover, the share `part` of the cell's remains (`parts`) and of its cured
/// leaves (`Fuel`); none where nothing lies that burns.
pub(super) fn fuel(w: &World, p: &Parts, (i, k, part): (usize, usize, f64)) -> Result<Fuel, Unlit> {
    let (chem, ph, mm) = (&w.chem, &w.cfg.phys, p.mm(&w.chem));
    let share = w.life.cover(i).patches[k].share;
    let load = crate::contract::remains_in(w, i, |k| w.g(k, i)) * part / share;
    let standing_dead = w.life.cover(i).cured.map(|m| m.max(0.0));
    let cured = cured_load(w, p, i) * part / share;
    if load + cured <= 0.0 {
        return Err(Unlit::Bare);
    }
    let cover = 1.0 - (-leaf_per_kg(w, p, i, k) * (load + cured)).exp();
    let t = w.thaw_last(i).0;
    // Per kg of what burns, by the mass of its parts: the heat their burning frees and their heat capacity.
    let kg = [MATTER, WALL].map(|q| (w.g(p.sub[q], i).max(0.0) + standing_dead[q]) * mm[q]);
    let all = (kg[0] + kg[1]).max(f64::MIN_POSITIVE);
    let per_kg = |q: usize, j: usize, of: &dyn Fn(usize) -> f64| kg[j] / all * of(q);
    let burnt =
        |q: usize| chem.burner(p.sub[q]).map_or(0.0, |r| -chem.dh(r) / (per_input(&chem.reactions[r], p.sub[q]).unwrap_or(1.0) * mm[q]));
    let cp = |q: usize| chem.subs[p.sub[q]].cp / mm[q];
    let heat = per_kg(MATTER, 0, &burnt) + per_kg(WALL, 1, &burnt);
    let c_dry = per_kg(MATTER, 0, &cp) + per_kg(WALL, 1, &cp);
    // Lighting a kg: warming it to `t_light`, and its liquid to its boiling point and boiling it off (Rothermel 1972).
    let liquid = &chem.subs[p.liquid];
    let dry = c_dry * (ph.t_light - t).max(0.0);
    // (Frozen, it must melt first.)
    let fusion = if t < liquid.melt { liquid.lf } else { 0.0 };
    let per_liquid = (liquid.cp * (liquid.boil - t).max(0.0) + liquid.lv + fusion) / liquid.molar_mass;
    Ok(Fuel { share, load, cured, cover, t, heat, dry, per_liquid })
}

/// The remains lying on patch `k` of land cell `i`'s cover, the share `part` of the cell's (`parts`), and the cured
/// leaves standing over them as a flame meets them this month (`Bed`); or why there is none: nothing that burns,
/// remains that cover too little of the ground to join across it, less than the least load even dry, snow over them,
/// or no air read yet. The cell's layer (`layer`) is read into `layer_of` where it is first needed.
pub(super) fn patch_bed(
    w: &World,
    p: &Parts,
    (i, k, part): (usize, usize, f64),
    layer_of: &mut Option<Result<Layer, Unlit>>,
) -> Result<Bed, Unlit> {
    let (chem, ph) = (&w.chem, &w.cfg.phys);
    let Fuel { share, load, cured, cover, t, heat, dry, per_liquid } = fuel(w, p, (i, k, part))?;
    if cover < CARRY_SHARE {
        return Err(Unlit::Sparse);
    }
    // The most liquid a kg may hold where the share `flux_ahead` of its heat still lights the next kg.
    let extinct = (ph.flux_ahead * heat - dry) / per_liquid;
    // (A bed under the least load of its dry remains is under it at any moisture: its layer need not be read.)
    if load + cured < least(ph, t, heat - dry) {
        return Err(Unlit::Thin);
    }
    let l = layer_of.get_or_insert_with(|| layer(w, p, i, t)).clone()?;
    // The remains on saturated ground, or under a flood's sheet, are too wet to carry a flame (`Layer::awash`).
    let cover = cover * (1.0 - l.awash);
    // The cured leaves stand in the air near the ground and hold what the curve holds at its vapour.
    let (flaming, top) = (l.share(extinct, 0.0), l.sorbed(l.top));
    let standing = if top < extinct { cured } else { 0.0 };
    let lying = flaming * load;
    let moist = (standing * top + lying * l.sorbed(l.h(flaming / 2.0))) / (standing + lying).max(f64::MIN_POSITIVE);
    let light = dry + moist * per_liquid;
    let smoulder = l.share(ph.smoulder_moist, ph.duff_hold).max(flaming);
    let particle_rho = chem.subs[p.sub[WALL]].density[0];
    let crowns = crowns(w, p, (i, k));
    let mut bed = Bed {
        share,
        part,
        load,
        standing,
        cover,
        moist,
        extinct,
        heat,
        light,
        least: least(ph, t, heat - light),
        flaming,
        smoulder,
        particle_rho,
        waf: 0.0,
        canopy: crowns.density,
        over: 1.0,
        kept: false,
    };
    bed.waf = sheltered(&crowns, bed.depth(ph));
    Ok(bed)
}
