//! Run paired phase-zero trials and write one CSV row per measure and world.
use pcore::edit::{Act, Edit};
use pcore::job::Job;
use pcore::space::cells::Rule;
use pcore::space::terrain::Shape;
use pcore::{check, World};
use std::collections::HashSet;
use worldgen::life::{Seeding, ROSTER, TAKER_KINDS};
use worldgen::schedule::{Due, Schedule};

/// The three worlds share everything up to this year.
const EDIT_YEAR: u64 = 8;

#[global_allocator]
static ALLOC: mimalloc::MiMalloc = mimalloc::MiMalloc;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    assert_eq!(args.len(), 6, "people_trials TRIALS(P0.2) SEEDS YEARS VARIANTS X,Y (lists comma-separated)");
    let trials: Vec<&str> = args[1].split(',').collect();
    let seeds: Vec<u64> = args[2].split(',').map(|s| s.parse().expect("seed")).collect();
    let years: Vec<u64> = args[3].split(',').map(|s| s.parse().expect("year")).collect();
    let variants: Vec<&str> = args[4].split(',').collect();
    let place: Vec<f64> = args[5].split(',').map(|s| s.parse().expect("coordinate")).collect();
    assert!(
        trials == ["P0.2"]
            && !seeds.is_empty()
            && !years.is_empty()
            && years.iter().all(|&y| y > EDIT_YEAR)
            && variants.iter().all(|v| ["base", "split", "clear"].contains(v))
            && place.len() == 2
            && place.iter().all(|&x| (0.0..32.0).contains(&x))
    );
    assert!(
        seeds.iter().collect::<HashSet<_>>().len() == seeds.len()
            && years.iter().collect::<HashSet<_>>().len() == years.len()
            && variants.iter().collect::<HashSet<_>>().len() == variants.len()
    );
    println!("trial,seed,variant,year,number,unit,hash");
    for seed in seeds {
        run(seed, &years, &variants, [place[0], place[1]]);
    }
}

fn run(seed: u64, years: &[u64], variants: &[&str], place: [f64; 2]) {
    let squares = worldgen::terrain::island_squares(32, 32, true);
    let cfg = worldgen::terrain::banded((20.0, 65.0));
    let mut job = worldgen::island::NewIsland::new(seed, squares, Shape::Highlands, cfg, true, Rule::Alike);
    job.run(&mut ());
    let mut w = job.world();
    let plan = Schedule { takers: Some(4), ..Schedule::new(Some(2), &ROSTER, Seeding::default()) };
    pcore::flow::state(&mut w, true);
    let start = check::totals(&w);
    for _ in 0..EDIT_YEAR {
        advance(&mut w, &plan, &start, "shared");
    }
    let cell = w.cell_under(place);
    assert!(pcore::contract::land(&w, cell) > 0.0, "seed {seed}: {place:?} is sea at year {EDIT_YEAR}; choose another place for all runs");
    eprintln!("seed {seed}: cell {cell} at {place:?}");
    for &variant in variants {
        let mut branch = worldgen::testkit::copy(&w);
        let mut schedule = plan.clone();
        let act = match variant {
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

fn advance(w: &mut World, plan: &Schedule, start: &check::Totals, variant: &str) {
    for _ in 0..w.cfg.months_per_year {
        for line in plan.place(w) {
            eprintln!("{} {variant}: {line}", w.seed);
        }
        pcore::step(w);
    }
    if let Some(error) = check::broken(w).or_else(|| check::drifted(w, start)) {
        panic!("seed {}, {variant}, year {}: {error}", w.seed, w.year());
    }
}

fn record(w: &pcore::World, seed: u64, variant: &str, years: u64) {
    let hash = tape::fingerprint(w);
    let kg: f64 = pcore::cover::sums(w).iter().map(|s| s.kg).sum();
    println!("P0.2.plants,{seed},{variant},{years},{kg},kg,{hash}");
    let sums = pcore::fauna::sums(w);
    for root in 0..TAKER_KINDS.len() {
        let count = sums.get(root).map_or(0.0, |s| s[0]);
        println!("P0.2.taker{root},{seed},{variant},{years},{count},members,{hash}");
    }
}
