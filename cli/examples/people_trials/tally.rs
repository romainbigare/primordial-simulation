//! What a year of the trial world holds: what the trial body ate, bore and died of, month by month, and who lives at
//! its end. A meal row is one age group of one slot before dispersal; births and matured stand on the adults' row alone,
//! so each is added once.
use super::food::LABEL;
use pcore::fauna::{adult, mm, Fauna, FS, STRENGTH};
use pcore::life::{Parts, DEATHS};
use pcore::World;
use worldgen::life::TAKER_KINDS;

/// The causes of death in the order of the core's constants (`life::LACK` to `life::CRUSHED`).
const CAUSES: [&str; DEATHS] = ["lack", "phase", "spent", "taken", "broken", "age", "drowned", "flame", "crushed"];
/// Plant-eaters of an adult over this mass, kg, are the large prey a hunting people could empty the land of.
const LARGE_KG: f64 = 3.0;
/// Unpaid upkeep of a group under this, J, is a rounding and no lack.
const LACK_J: f64 = 1.0;

/// The trial body's year: intakes in kg and energies in J of all its members together.
#[derive(Default)]
pub struct Tally {
    member_months: f64,
    plants: f64,
    prey: f64,
    digested: f64,
    due: f64,
    unpaid: f64,
    /// The member-months of the groups that left some upkeep unpaid
    unpaid_months: f64,
    births: f64,
    matured: f64,
    deaths: [f64; DEATHS],
    no_adult_months: f64,
}

impl Tally {
    /// Add the month `w` has just run.
    pub fn month(&mut self, w: &World) {
        for row in w.counts.taker_meals.iter().filter(|row| row.root == LABEL) {
            self.member_months += row.members;
            self.plants += row.plants;
            self.prey += row.prey;
            self.digested += row.digested;
            self.due += row.due;
            self.unpaid += row.unpaid;
            if row.unpaid > LACK_J {
                self.unpaid_months += row.members;
            }
            self.births += row.births;
            self.matured += row.matured;
            self.deaths.iter_mut().zip(row.deaths).for_each(|(a, b)| *a += b);
        }
        // Harms from outside the takers' month (a flame, a flood) leave no meal row.
        for dead in w.counts.taker_slain.iter().filter(|dead| dead.root == LABEL) {
            self.deaths[dead.cause as usize] += dead.members;
        }
        if Living::of(w).adults <= 0.0 {
            self.no_adult_months += 1.0;
        }
    }

    /// The year's rows (measure, value, unit), with who lives in `w` at its end.
    pub fn rows(&self, w: &World) -> Vec<(String, f64, &'static str)> {
        let living = Living::of(w);
        let mean_kg = if living.adults > 0.0 { living.adult_kg / living.adults } else { 0.0 };
        let mut rows: Vec<(String, f64, &'static str)> = [
            ("adults", living.adults, "members"),
            ("young", living.young, "members"),
            ("cells", living.cells, "cells"),
            ("adult_mass", mean_kg, "kg"),
            ("member_months", self.member_months, "member-months"),
            ("plants", self.plants, "kg"),
            ("prey", self.prey, "kg"),
            ("digested", self.digested, "J"),
            ("due", self.due, "J"),
            ("unpaid", self.unpaid, "J"),
            ("unpaid_months", self.unpaid_months, "member-months"),
            ("land", pcore::contract::lands(w).iter().sum::<f64>() / 1e6, "km2"),
            ("births", self.births, "members"),
            ("matured", self.matured, "members"),
            ("no_adult_months", self.no_adult_months, "months"),
            ("large_plant_eaters", living.large_plant_eaters, "members"),
        ]
        .map(|(name, value, unit)| (name.to_string(), value, unit))
        .into();
        rows.extend(CAUSES.iter().zip(self.deaths).map(|(cause, n)| (format!("deaths_{cause}"), n, "members")));
        let sums = pcore::fauna::sums(w);
        rows.extend((0..TAKER_KINDS.len()).map(|k| (format!("kind{k}"), sums.get(k).map_or(0.0, |s| s[0]), "members")));
        rows
    }
}

/// Who lives in a world now: the trial body, and the large plant-eaters.
#[derive(Default)]
struct Living {
    adults: f64,
    young: f64,
    adult_kg: f64,
    cells: f64,
    large_plant_eaters: f64,
}

impl Living {
    fn of(w: &World) -> Living {
        let mut all = Living::default();
        let Some(p) = Parts::of(&w.chem) else { return all };
        let mm = mm(&w.chem, &p);
        for i in 0..w.mesh.cells().n() {
            all.cell(&w.life.cell_at(i).fauna, &mm);
        }
        all
    }

    fn cell(&mut self, f: &Fauna, mm: &[f64; pcore::fauna::NF]) {
        let mut here = false;
        for x in f.held() {
            if f.root[x] == LABEL {
                here |= f.members(x) > 0.0;
                self.adults += f.n[x];
                self.young += f.n[FS + x];
                self.adult_kg += f.living_of(mm, x);
            } else if TAKER_KINDS[f.root[x] as usize].genes[STRENGTH] <= 0.0 && adult(&f.genes[x]) > LARGE_KG {
                self.large_plant_eaters += f.members(x);
            }
        }
        self.cells += here as u8 as f64;
    }
}
