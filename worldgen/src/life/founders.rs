//! The first of the people, placed once from outside as a start condition (laws.md 5): `BANDS` bands of `RECORDS`
//! records of one kind, each band on the place a month is worth most to one of its records (`body::best_place`).

use super::takers::TAKER_KINDS;
use pcore::body::{self, Each, Newcomers};
use pcore::fauna::{self, ENZYME, REACH, REPAIR, ROAM, STRENGTH};
use pcore::life::{kin, CARE_RANGE};
use pcore::rng::{Purpose, Rng};
use pcore::World;

/// Bands placed (a rule of the model: about the size of a few real bands, too few would die out by bad luck).
pub const BANDS: usize = 4;
/// Records of a band (a rule of the model): 25 members, the size of a real band (Birdsell 1968, from memory).
pub const RECORDS: usize = 5;
/// Adults of a record (a rule of the model).
pub const ADULTS: u32 = 2;
/// The young of a record: the age, years, and the share of an adult's living mass at that age (a child of 4, 8 and 12
/// years weighs about 16, 26 and 40 kg to an adult's 60, from memory).
pub const YOUNG_AGES: [(u64, f64); 3] = [(4, 0.27), (8, 0.43), (12, 0.67)];
/// The share of the most it can store (`Physics::situated_store`) each member comes with (a rule of the model).
pub const STORED: f64 = 0.5;
/// The care the founders of a plan start with (`Situated::care`), c and d, each record with one generation's change of
/// it: the young at one's place get as much of what they need as one does where there is little (c); who may share a
/// sum with a stranger gives 28% of it in the mean (Engel 2011), 0.28 / 0.72 of what they keep (d).
pub const CARE: [f32; 2] = [1.0, 0.4];

/// The row of `TAKER_KINDS` whose genes the kind starts from: the large prey takers, a warm body of 60 kg.
const FROM_ROW: usize = 6;
/// The starting kind of the founders, a label after those of `TAKER_KINDS`.
pub const ROOT: u32 = TAKER_KINDS.len() as u32;
/// The genes that differ from those of `FROM_ROW`, each with its place in the genes: a gut that splits walls poorly
/// (10^−8 mol per kg per s, tuned), a mouth of 1 m up (10^0, anchored: a person reaches about 2 m from memory, and most
/// of what is gathered grows lower), a strength for prey of its own mass (1), a body whose wear life is 10^0.5 times that of
/// a taker at its pace and which pays for the repair (tuned) and a month's wandering of 10^3.9 m, about 8 km (anchored:
/// a day's walk of people who gather, from memory).
const OTHER_GENES: [(usize, f32); 5] = [(ENZYME, -8.0), (REACH, 0.0), (STRENGTH, 1.0), (REPAIR, 0.5), (ROAM, 3.9)];

/// The genes of the founders' kind.
pub fn genes() -> [f32; fauna::NG] {
    let mut genes = TAKER_KINDS[FROM_ROW].genes;
    OTHER_GENES.iter().for_each(|&(g, v)| genes[g] = v);
    genes
}

/// Place the founders on the world as it stands, at the start of a year: each band after the other, so the next sees
/// what those before it leave; the band that finds no place is not placed. Their care is `care` (`CARE` in a plan),
/// each record's after one generation's change of it. Returns a line for the kind and one per band.
pub fn place_founders(w: &mut World, care: [f32; 2]) -> Vec<String> {
    pcore::month_start(w);
    let (genes, months) = (genes(), w.cfg.months_per_year as u64);
    let adult = fauna::adult(&genes);
    let store = STORED * w.cfg.phys.situated_store;
    let each = |kg: f64| Each { kg, store: store * kg };
    // (A world younger than a young's age has it born at its start.)
    let born = |years: u64| w.month().saturating_sub(years * months);
    let young: Vec<(Each, u64)> = YOUNG_AGES.iter().map(|&(years, share)| (each(share * adult), born(years))).collect();
    let mut who = Newcomers { at: [0.0; 2], genes, care, root: ROOT, adults: (ADULTS, each(adult)), young: &young };
    let mut said = vec![format!(
        "year {:.1}: placed from outside, as a start condition: {BANDS} bands of {RECORDS} records of {ADULTS} adults of {adult:.0} kg and {} young of {:?} years, each with {STORED} of the most it can store; one kind, genes {genes:?}",
        w.year(),
        YOUNG_AGES.len(),
        YOUNG_AGES.map(|x| x.0),
    )];
    let members = RECORDS * (ADULTS as usize + young.len());
    for band in 1..=BANDS {
        let Some((cell, at)) = body::best_place(w, &who) else {
            said.push(format!(
                "year {:.1}: band {band} of {BANDS}, {members} members, not placed: no cell with dry ground is free",
                w.year()
            ));
            continue;
        };
        who.at = at;
        let mut placed = 0;
        for k in 0..RECORDS {
            let mut r = Rng::new(w.seed, w.month(), ((band - 1) * RECORDS + k) as u64, Purpose::Care);
            let care = kin::mutate(&care, &CARE_RANGE, w.cfg.phys.mut_size, &mut r);
            placed += body::introduce(w, &Newcomers { care, ..who }).is_some() as usize;
        }
        said.push(format!(
            "year {:.1}: band {band} of {BANDS}, {members} members, placed in cell {cell} at ({:.2}, {:.2}) as {placed} records",
            w.year(),
            at[0],
            at[1]
        ));
    }
    said
}
