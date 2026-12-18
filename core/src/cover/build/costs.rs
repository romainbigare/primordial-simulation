//! Fuel and reactions for building cover tissue.

use super::{per_input, Books, Parts, FUEL, GROUPS, MATTER, NP, WALL};
use crate::chem::Reaction;
use crate::cover::{built_shares, leaf_per_matter, BURN_CURB, NG, SPLIT_CURB};
use crate::mols::Mols;
use crate::World;

/// The conversion of one kg of a part and the fuel its inputs take.
#[derive(Clone, Copy)]
struct Product<'a> {
    reaction: &'a Reaction,
    units: f64,
    fuel: f64,
}

impl<'a> Product<'a> {
    fn new(reaction: &'a Reaction, molar_mass: f64, fuel: usize) -> Self {
        let units = 1.0 / molar_mass / f64::from(reaction.outputs[0].1);
        Self { reaction, units, fuel: per_input(reaction, fuel).unwrap_or(0.0) * units }
    }
}

/// The work of building one kg, paid by burning fuel.
#[derive(Clone, Copy)]
pub(super) struct Work<'a> {
    burn: &'a Reaction,
    units: f64,
    fuel: f64,
}

impl Work<'_> {
    pub(super) fn limit(self, p: &Parts, b: &Books, kg: f64) -> f64 {
        if self.units > 0.0 {
            kg.min(b.room(&p.sub, self.burn) / self.units)
        } else {
            kg
        }
    }

    pub(super) fn pay(self, w: &World, p: &Parts, b: &mut Books, mol: &mut [f64; NP], kg: f64) {
        b.run(&w.chem, &p.sub, mol, self.burn, kg * self.units);
    }
}

/// Reactions and work per kg of the tissue a slot builds, with the share of stems set by its groups.
pub(in crate::cover) struct PerKg<'a> {
    pub(super) units: [(&'a Reaction, f64); NP - 1],
    pub(super) need: Mols,
    pub(super) fuel: f64,
    pub(super) work: Work<'a>,
}

/// The chemistry used by a cell's growing slots. A kg of body matter sets the amount of leaf walls and other soft
/// tissue. A kg of additional stems has only the wall conversion and its share of the building work.
#[derive(Clone, Copy)]
pub(in crate::cover) struct Costs<'a> {
    products: [Product<'a>; NP - 1],
    work: Work<'a>,
    leaf_walls: f64,
    fuel: usize,
    substances: usize,
}

impl<'a> Costs<'a> {
    pub(in crate::cover) fn new(w: &'a World, p: &Parts, mm: &[f64; NP]) -> Option<Self> {
        let (chem, ph) = (&w.chem, &w.cfg.phys);
        let fuel = p.sub[FUEL];
        let make = |part: usize| {
            let reaction = chem.build.iter().chain(&chem.builds).find(|r| r.outputs[0].0 as usize == p.sub[part])?;
            Some(Product::new(reaction, mm[part], fuel))
        };
        let products = [make(MATTER)?, make(WALL)?, make(SPLIT_CURB)?, make(BURN_CURB)?];
        let burn = &chem.reactions[p.burn];
        let units = ph.c_copy / -chem.dh(p.burn);
        let work = Work { burn, units, fuel: units * per_input(burn, fuel).unwrap_or(1.0) };
        Some(Self { products, work, leaf_walls: leaf_per_matter(ph), fuel, substances: chem.ns() })
    }

    /// Weight each group's body matter by the amount its share of fuel can build, then give it stems in proportion
    /// to its own body matter and stem ratio. Only the two component costs depend on the chemistry.
    pub(in crate::cover) fn weights(
        self,
        genes: &[f32; NG],
        fuel: &[f64; GROUPS],
        ratios: &[f64; GROUPS],
        store: f64,
    ) -> ([f64; GROUPS], [f64; GROUPS]) {
        let base = built_shares(genes, self.leaf_walls);
        let fuel_per_kg = store + self.work.fuel + self.products.iter().zip(&base[MATTER..]).map(|(p, kg)| p.fuel * kg).sum::<f64>();
        let body = body_weights((fuel_per_kg * (1.0 + self.leaf_walls), self.stem_fuel() + store), fuel, ratios);
        let stems = std::array::from_fn(|g| body[g] * ratios[g]);
        (body, stems)
    }

    /// The reactions for a kg at the body-weighted stem ratio. The same conversion and work charges set its fuel
    /// demand and the amount the groups' fuel can build.
    pub(in crate::cover) fn per_kg(self, genes: &[f32; NG], stem_ratio: f64) -> PerKg<'a> {
        let shares = built_shares(genes, self.leaf_walls + stem_ratio);
        let units = std::array::from_fn(|q| (self.products[q].reaction, self.products[q].units * shares[MATTER + q]));
        let mut need = Mols::zero(self.substances);
        units.iter().for_each(|(rx, u)| rx.inputs.iter().for_each(|&(k, n)| need[k as usize] += f64::from(n) * u));
        let fuel = need[self.fuel] + self.work.fuel;
        PerKg { units, need, fuel, work: self.work }
    }

    pub(super) fn stem_fuel(self) -> f64 {
        self.products[WALL - MATTER].fuel + self.work.fuel
    }

    pub(super) fn stem_fraction(self, stem_ratio: f64) -> f64 {
        stem_ratio / (1.0 + self.leaf_walls + stem_ratio)
    }

    pub(super) fn build_stems(self, w: &World, p: &Parts, b: &mut Books, mol: &mut [f64; NP], wanted: f64) -> bool {
        let kg = self.work.limit(p, b, wanted);
        if kg <= 0.0 {
            return false;
        }
        self.work.pay(w, p, b, mol, kg);
        let wall = self.products[WALL - MATTER];
        b.run(&w.chem, &p.sub, mol, wall.reaction, kg * wall.units);
        true
    }
}

/// Body shares from mol of fuel per kg of body, including the stems that accompany it.
fn body_weights((body, stem): (f64, f64), fuel: &[f64; GROUPS], ratios: &[f64; GROUPS]) -> [f64; GROUPS] {
    let amounts: [f64; GROUPS] = std::array::from_fn(|g| fuel[g] / (body + ratios[g] * stem).max(1e-300));
    let total: f64 = amounts.iter().sum();
    if total > 0.0 {
        amounts.map(|kg| kg / total)
    } else {
        *fuel
    }
}

#[cfg(test)]
mod tests;
