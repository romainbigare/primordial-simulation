//! Seedling establishment on the ground below each patch's standing crowns.

use super::GROUND_LOTS;
use crate::cover::canopy::{rings, GroundLight};
use crate::cover::dna::Dna;
use crate::cover::{built_kg, cell, grow, leaf_per_matter, stand, upkeep, Around, Cover, Footing, Parts, FUEL, MATTER, NG, NP, WALL};
use crate::math::mean_decay;
use crate::World;

/// A waking lot, before any of it enters standing cover. Its energy and area are those of the whole cell's lot.
#[derive(Clone, Copy, Default)]
pub(super) struct Sprout {
    pub(super) lot: usize,
    pub(super) mol: [f64; NP],
    pub(super) foot: Footing,
    ground: f64,
    leaf: f64,
    absorb: f64,
    capacity: f64,
    upkeep: f64,
    reserves: f64,
    root_cost: f64,
}

pub(super) struct Forecast<'a> {
    pub(super) w: &'a World,
    pub(super) p: &'a Parts,
    pub(super) a: &'a Around,
    pub(super) mm: &'a [f64; NP],
    pub(super) dt: f64,
    pub(super) pace: f64,
    pub(super) fuel_energy: f64,
    pub(super) rooted: f64,
    light_pace: f64,
    liquid: f64,
    drink: f64,
}

impl<'a> Forecast<'a> {
    pub(super) fn new(
        (w, p, a): (&'a World, &'a Parts, &'a Around),
        mm: &'a [f64; NP],
        (dt, pace, fuel_energy, rooted): (f64, f64, f64, f64),
    ) -> Self {
        let drink = grow::drink(&w.chem, p, a).0;
        let light_pace = w.chem.reactions[p.light].relative_rate(a.t, w.cfg.phys.t_cat);
        let liquid = w.chem.dh(p.light) / drink.max(1e-300);
        Self { w, p, a, mm, dt, pace, fuel_energy, rooted, light_pace, liquid, drink }
    }

    pub(super) fn sprout(&self, lot: usize, mol: [f64; NP], (genes, dna): (&[f32; NG], &Dna), foot: Footing) -> Sprout {
        let (chem, ph, p, mm) = (&self.w.chem, &self.w.cfg.phys, self.p, self.mm);
        let living = crate::life::living_kg(mol[MATTER], mm[MATTER]);
        let leaf = dna.leaf * living;
        let kg = built_kg(mm, &mol);
        let walls = (mol[WALL] * mm[WALL] - leaf_per_matter(ph) * mol[MATTER] * mm[MATTER]).max(0.0);
        let rho = chem.subs[p.sub[WALL]].density[0];
        let height = stand::height(ph, ph.seed_kg, walls / kg.max(1e-300), rho);
        let sapwood = stand::sapwood(ph, (leaf, height), walls, rho);
        let wet = (1.0 - foot.wet) * foot.act + foot.wet * ph.activity(1.0 / dna.moist);
        let root_cost = upkeep::root_share(self.w, p, (self.pace, self.dt), self.drink, genes);
        Sprout {
            lot,
            mol,
            foot,
            ground: (kg / ph.seed_kg) * stand::plant_ground(ph, ph.seed_kg),
            leaf,
            absorb: (1.0 - cell::reflectance(chem, p, &mol)) * leaf,
            capacity: dna.light * dna.moist * self.light_pace * wet * self.dt * living * chem.dh(p.light),
            upkeep: upkeep::keep_in_leaf(self.w, p, (genes, dna), (self.pace, self.dt), sapwood / living.max(1e-300)).0 * living,
            reserves: mol[FUEL] * self.fuel_energy,
            root_cost,
        }
    }

    /// The fraction of each waking lot that can establish in a patch. Seeds fall uniformly across the patch. Where
    /// their first roots have soil and gas, the lots share the ring's sites, its liquid and the light left by the adult
    /// crowns. A seedling needs enough light at its depth in this layer to pay what its own reserve cannot cover.
    /// This forecasts establishment from the same adult canopy for all lots. The cover's monthly reactions book the
    /// actual exchanges after admission.
    pub(super) fn patch(&self, c: &Cover, (area, sun, patch): (f64, f64, usize), lots: &[Sprout]) -> [f64; GROUND_LOTS] {
        let mut survives = [0.0; GROUND_LOTS];
        let mut shares = [0.0; GROUND_LOTS];
        for (share, lot) in shares.iter_mut().zip(lots) {
            *share = self.rooted * lot.foot.share;
        }
        let patch_area = area * c.patches[patch].share;
        let shade = GroundLight::of(c, self.mm, patch_area, patch);
        // Existing plants keep their rooting sites even with no leaves.
        let mut occupied = [(0.0, 0.0); crate::cover::SLOTS];
        let mut used = 0;
        for x in c.held().filter(|&x| c.patch[x] as usize == patch) {
            let (g, n) = c.groups(self.mm, x);
            let footprint: f64 = g[..n].iter().map(|g| g.n * stand::plant_ground(&self.w.cfg.phys, g.plant())).sum();
            let on = c.on(x);
            if on > 0.0 {
                occupied[used] = (on, footprint / (patch_area * on));
                used += 1;
            }
        }
        let (rings, count) = rings(&shares[..lots.len()]);
        for &(outer, width) in &rings[..count] {
            let eligible = || (0..lots.len()).filter(|&q| shares[q] >= outer);
            // Lot amounts are for the full cell, so patch and ring shares cancel in density and liquid limits.
            let demand = eligible().map(|q| lots[q].ground).sum::<f64>();
            let filled: f64 =
                occupied[..used].iter().map(|&(on, fraction)| fraction * ((on.min(outer) - (outer - width)).max(0.0) / width)).sum();
            let room = (area * (1.0 - filled).max(0.0) / demand.max(1e-300)).min(1.0);
            if room == 0.0 {
                continue;
            }
            let depth = eligible().map(|q| lots[q].leaf).sum::<f64>() * room / area;
            let sun = sun * shade.mean((outer, (outer - width).max(0.0))) * self.w.cfg.phys.light_yield;
            let mean = mean_decay(depth);
            let bottom = (-depth).exp();
            let (mut draw, mut wet_draw) = (0.0, 0.0);
            for q in eligible() {
                let lot = &lots[q];
                if lot.root_cost < 1.0 {
                    let demand = (sun * lot.absorb * mean).min(lot.capacity) * self.a.gas * lot.foot.work;
                    draw += demand;
                    wet_draw += demand * lot.foot.wet;
                }
            }
            // Only seedlings standing in the liquid can draw from the pond. The remaining demand shares the land's liquid.
            let pond = (self.a.soak.pond * self.liquid / (room * wet_draw).max(1e-300)).min(1.0);
            let rest = (self.a.liquid * self.liquid / (room * (draw - pond * wet_draw)).max(1e-300)).min(1.0);
            for q in eligible() {
                let lot = &lots[q];
                let need = lot.upkeep - lot.reserves;
                let from_pond = pond * lot.foot.wet;
                let supplied = from_pond + (1.0 - from_pond) * rest;
                let yield_share = supplied * self.a.gas * lot.foot.work * (1.0 - lot.root_cost).max(0.0);
                let top = sun * lot.absorb * yield_share;
                let paid = if need <= 0.0 {
                    1.0
                } else if need > top.min(lot.capacity * yield_share) {
                    0.0
                } else if need <= top * bottom {
                    1.0
                } else {
                    ((top / need).ln() / depth).min(1.0)
                };
                survives[q] += width * room * paid;
            }
        }
        survives
    }
}

/// The light above the standing leaves, from the light per m² of capture area set down by Flow. Both interception
/// and capture area are read from the canopy snapshot that Flow uses (`contract::stand`).
pub(super) fn incident(w: &World, i: usize, (area, dl): (f64, f64)) -> f64 {
    let stand = crate::contract::stand(w, i);
    let catch = stand.catch(area);
    if catch > 0.0 {
        dl * (stand.canopy(area) / catch).max(1.0)
    } else {
        dl
    }
}
