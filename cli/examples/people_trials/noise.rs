//! Trial P0.2: how much a harmless change moves plants and each kind of animal.
use super::{advance, header, island, list, Island};
use pcore::edit::{Act, Edit};
use pcore::World;
use worldgen::life::TAKER_KINDS;
use worldgen::schedule::Due;

/// The three worlds share everything up to this year.
const EDIT_YEAR: u64 = 8;

pub fn trial(seeds: &str, years: &str, variants: &str, place: &str) {
    let (seeds, years): (Vec<u64>, Vec<u64>) = (list(seeds), list(years));
    let variants: Vec<String> = list(variants);
    let place: Vec<f64> = place.split(',').map(|s| s.parse().expect("coordinate")).collect();
    assert!(
        years.iter().all(|&y| y > EDIT_YEAR)
            && variants.iter().all(|v| ["base", "split", "clear"].contains(&v.as_str()))
            && place.len() == 2
            && place.iter().all(|&x| (0.0..32.0).contains(&x))
    );
    header();
    for seed in seeds {
        run(seed, &years, &variants, [place[0], place[1]]);
    }
}

fn run(seed: u64, years: &[u64], variants: &[String], place: [f64; 2]) {
    let Island { mut w, plan, start } = island(seed);
    for _ in 0..EDIT_YEAR {
        advance(&mut w, &plan, &start, "shared");
    }
    let cell = w.cell_under(place);
    assert!(pcore::contract::land(&w, cell) > 0.0, "seed {seed}: {place:?} is sea at year {EDIT_YEAR}; choose another place for all runs");
    eprintln!("seed {seed}: cell {cell} at {place:?}");
    for variant in variants {
        let mut branch = worldgen::testkit::copy(&w);
        let mut schedule = plan.clone();
        let act = match variant.as_str() {
            "base" => None,
            "split" => Some(Act::Split(0.5)),
            "clear" => Some(Act::Clear { share: 0.5, about: place }),
            _ => unreachable!(),
        };
        if let Some(act) = act {
            schedule.edits.push(Due { year: EDIT_YEAR, edit: Edit { place, act } });
        }
        for year in EDIT_YEAR + 1..=*years.iter().max().unwrap() {
            advance(&mut branch, &schedule, &start, variant);
            if years.contains(&year) {
                record(&branch, seed, variant, year);
            }
        }
    }
}

fn record(w: &World, seed: u64, variant: &str, years: u64) {
    let hash = tape::fingerprint(w);
    let kg: f64 = pcore::cover::sums(w).iter().map(|s| s.kg).sum();
    println!("P0.2.plants,{seed},{variant},{years},{kg},kg,{hash}");
    let sums = pcore::fauna::sums(w);
    for root in 0..TAKER_KINDS.len() {
        let count = sums.get(root).map_or(0.0, |s| s[0]);
        println!("P0.2.taker{root},{seed},{variant},{years},{count},members,{hash}");
    }
}
