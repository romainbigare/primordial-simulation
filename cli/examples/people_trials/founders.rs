//! Trial P2.8: do the first people live on the land? Every variant forks from one checked world in which all the ordinary
//! kinds live. In `families` the plan places them at `PLACE_YEAR` (`worldgen::life::place_founders`); the control `none`
//! leaves them out, for what they do to their prey.
use super::tally::Year;
use super::{header, island, list, month, verify, Island};
use pcore::World;
use worldgen::schedule::Schedule;

/// The year, counted from the world's start, the first people are placed at.
const PLACE_YEAR: u64 = 20;
const VARIANTS: [&str; 2] = ["none", "families"];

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
        let founders = (variant == "families").then_some(PLACE_YEAR);
        let plan = Schedule { founders, ..plan.clone() };
        // Placing reads each cell as a month's start finds it; the control is prepared the same way.
        if founders.is_none() {
            pcore::month_start(&mut branch);
        }
        for _ in 0..years {
            let year = lived(&mut branch, &plan, variant);
            verify(&branch, &start, variant);
            record(&branch, &year, variant);
        }
    }
}

/// One year of a variant, with what the people did in each of its months.
fn lived(w: &mut World, plan: &Schedule, variant: &str) -> Year {
    let mut year = Year::new(PLACE_YEAR * w.cfg.months_per_year as u64);
    for _ in 0..w.cfg.months_per_year {
        month(w, plan, variant);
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
