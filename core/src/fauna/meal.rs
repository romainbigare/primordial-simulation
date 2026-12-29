//! Observations of a group's monthly take. These stay with the counters and never enter a snapshot or a decision.
use super::{body::Body, take::Reach, FS, GROUPS};
use crate::{life::DEATHS, mols::Mols, World};

/// A local age group's month before dispersal. Energies are J and intakes are kg before digestion.
/// Reachable stocks describe options shared with other groups. Do not sum them across groups.
#[derive(Clone, Copy, Debug, Default)]
pub struct Meal {
    pub cell: u32,
    pub root: u32,
    pub young: bool,
    /// Members alive after hunts and before monthly upkeep.
    pub members: f64,
    /// Share of work possible with available liquid and share of that time spent feeding.
    pub work: f64,
    pub feeding: f64,
    /// Gross reachable energy before digestion, including walls.
    pub reachable_plants: f64,
    pub reachable_prey: f64,
    /// Planned prey mass, and actual prey mass excluding stomach contents.
    pub sought: f64,
    pub prey: f64,
    pub plants: f64,
    /// Energy trapped inside unopened cells.
    pub shut: f64,
    /// Upkeep, energy from this month's take, and upkeep still unpaid after assistance.
    pub due: f64,
    pub digested: f64,
    pub unpaid: f64,
    /// Internal and carried reserves before spoilage and upkeep.
    pub reserve: f64,
    pub carried: f64,
    pub spoiled: f64,
    pub given: f64,
    pub received: f64,
    /// Births and promotions in the slot, recorded only on the adult row.
    pub births: f64,
    pub matured: f64,
    /// Deaths by cause during hunting and upkeep.
    pub deaths: [f64; DEATHS],
}

pub(super) fn options(
    w: &World,
    i: usize,
    bodies: &[Body; GROUPS],
    reach: &Reach,
    taken: &[Vec<f64>],
    took: &[Mols; GROUPS],
) -> [Meal; GROUPS] {
    std::array::from_fn(|g| {
        let mut row = Meal { cell: i as u32, root: bodies[g].kin, young: g >= FS, ..Meal::default() };
        if bodies[g].n > 0.0 {
            row.plants = took[g].iter().zip(&w.chem.subs).map(|(m, s)| m * s.molar_mass).sum();
            for (l, share) in reach.share[g].iter().enumerate() {
                let energy = share * reach.stock[l] * (reach.energy[l] + reach.walls[l] * reach.per_wall);
                if reach.prey[l].is_some() {
                    row.reachable_prey += energy;
                    row.sought += taken[g][l];
                } else {
                    row.reachable_plants += energy;
                }
            }
        }
        row
    })
}
