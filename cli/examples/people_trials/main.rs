//! Run phase-zero trials and write one CSV row per measure, world and year.
//!
//! `people_trials P0.2 SEEDS YEARS VARIANTS X,Y` (the noise of a harmless change, `noise`)
//! `people_trials P2.8 SEEDS YEARS_AFTER VARIANTS` (do the first people live on the land, `founders`)
//!
//! Lists are comma-separated. A process runs its worlds one after another, each on one thread, so several processes
//! can run side by side, one seed each.
mod founders;
mod noise;
mod tally;

use pcore::job::Job;
use pcore::space::cells::Rule;
use pcore::space::terrain::Shape;
use pcore::{check, World};
use std::collections::HashSet;
use std::hash::Hash;
use std::str::FromStr;
use worldgen::life::{Seeding, ROSTER};
use worldgen::schedule::Schedule;

#[global_allocator]
static ALLOC: mimalloc::MiMalloc = mimalloc::MiMalloc;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    pcore::par::on_threads(1, || match args[..] {
        ["P0.2", seeds, years, variants, place] => noise::trial(seeds, years, variants, place),
        ["P2.8", seeds, years, variants] => founders::trial(seeds, years, variants),
        _ => panic!("people_trials P0.2 SEEDS YEARS VARIANTS X,Y | people_trials P2.8 SEEDS YEARS_AFTER VARIANTS"),
    });
}

/// The values of a comma-separated list, none twice.
fn list<T: FromStr + Hash + Eq>(text: &str) -> Vec<T> {
    let out: Vec<T> = text.split(',').map(|s| s.parse().ok().unwrap_or_else(|| panic!("cannot read {s:?}"))).collect();
    assert_eq!(out.iter().collect::<HashSet<_>>().len(), out.len(), "a value twice in {text:?}");
    out
}

fn header() {
    println!("trial,seed,variant,year,number,unit,hash");
}

/// A world every trial starts from: the island, the plan that places its life, and the totals its books are held to.
struct Island {
    w: World,
    plan: Schedule,
    start: check::Totals,
}

/// The island of `seed` at its start: size 32, band 20 to 65, adaptive cells, coarse ground, the roster from year 2,
/// plant-eaters at year 4 and hunters ten years later.
fn island(seed: u64) -> Island {
    let squares = worldgen::terrain::island_squares(32, 32, true);
    let cfg = worldgen::terrain::banded((20.0, 65.0));
    let mut job = worldgen::island::NewIsland::new(seed, squares, Shape::Highlands, cfg, true, Rule::Alike);
    job.run(&mut ());
    let mut w = job.world();
    let plan = Schedule { takers: Some(4), ..Schedule::new(Some(2), &ROSTER, Seeding::default()) };
    pcore::flow::state(&mut w, true);
    let start = check::totals(&w);
    Island { w, plan, start }
}

/// Place what the plan has due in `w` this month.
fn place(w: &mut World, plan: &Schedule, variant: &str) {
    for line in plan.place(w) {
        eprintln!("{} {variant}: {line}", w.seed);
    }
}

/// One month of `w`: what the plan has due, then the laws.
fn month(w: &mut World, plan: &Schedule, variant: &str) {
    place(w, plan, variant);
    pcore::step(w);
}

/// Stop on a broken state or a drift of the books.
fn verify(w: &World, start: &check::Totals, variant: &str) {
    if let Some(error) = check::broken(w).or_else(|| check::drifted(w, start)) {
        panic!("seed {}, {variant}, year {}: {error}", w.seed, w.year());
    }
}

fn advance(w: &mut World, plan: &Schedule, start: &check::Totals, variant: &str) {
    for _ in 0..w.cfg.months_per_year {
        month(w, plan, variant);
    }
    verify(w, start, variant);
}
