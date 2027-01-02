//! Trial P2.8: do the first people live on the land? Every variant forks from one checked world in which all the ordinary
//! kinds live. In `families` they are placed at `PLACE_YEAR` with the care of a plan (`worldgen::life::place_founders`,
//! `FOUNDER_CARE`); the control `none` leaves them out, for what they do to their prey. `no_young_care` and
//! `no_other_care` are `families` placed with c, or d, at 0: each record then has one generation's change of it, none
//! below 0, and it changes as every care does at a leaving.
use super::tally::Year;
use super::{header, island, list, place, verify, Island};
use pcore::life::{CARE_OTHER, CARE_YOUNG};
use pcore::World;
use worldgen::life::{place_founders, FOUNDER_CARE};
use worldgen::schedule::Schedule;

/// The year, counted from the world's start, the first people are placed at.
const PLACE_YEAR: u64 = 20;
const VARIANTS: [&str; 4] = ["none", "families", "no_young_care", "no_other_care"];

pub fn trial(seeds: &str, years: &str, variants: &str) {
    let seeds: Vec<u64> = list(seeds);
    let years: u64 = years.parse().expect("years after placing");
    let variants: Vec<String> = list(variants);
    assert!(variants.iter().all(|v| VARIANTS.contains(&v.as_str())), "the variants are {VARIANTS:?}");
    header();
    for seed in seeds {
        run(seed, years, &variants);
    }
}

fn run(seed: u64, years: u64, variants: &[String]) {
    let Island { mut w, plan, start } = island(seed);
    for _ in 0..PLACE_YEAR {
        super::advance(&mut w, &plan, &start, "shared");
    }
    for variant in variants {
        let mut branch = worldgen::testkit::copy(&w);
        // Placing reads each cell as a month's start finds it; the control is prepared the same way.
        let mut founders = care(variant);
        if founders.is_none() {
            pcore::month_start(&mut branch);
        }
        for _ in 0..years {
            let year = lived(&mut branch, &plan, variant, founders.take());
            verify(&branch, &start, variant);
            record(&branch, &year, variant);
        }
    }
}

/// The care the founders of `variant` are placed with; none where it places none.
fn care(variant: &str) -> Option<[f32; 2]> {
    let mut care = FOUNDER_CARE;
    match variant {
        "none" => return None,
        "no_young_care" => care[CARE_YOUNG] = 0.0,
        "no_other_care" => care[CARE_OTHER] = 0.0,
        _ => {}
    }
    Some(care)
}

/// One year of a variant, with what the people did in each of its months; founders of the care `founders` are placed in
/// its first, after what the plan has due.
fn lived(w: &mut World, plan: &Schedule, variant: &str, mut founders: Option<[f32; 2]>) -> Year {
    let mut year = Year::new(PLACE_YEAR * w.cfg.months_per_year as u64);
    for _ in 0..w.cfg.months_per_year {
        place(w, plan, variant);
        if let Some(care) = founders.take() {
            place_founders(w, care).iter().for_each(|line| eprintln!("{} {variant}: {line}", w.seed));
        }
        year.before(w);
        pcore::step(w);
        year.month(w);
    }
    year
}

fn record(w: &World, year: &Year, variant: &str) {
    let hash = tape::fingerprint(w);
    for (measure, value, unit) in year.rows(w) {
        println!("P2.8.{measure},{},{variant},{},{value},{unit},{hash}", w.seed, w.year());
    }
}
