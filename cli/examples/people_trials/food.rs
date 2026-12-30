//! Trial P0.4: can the land feed a body like a person? Every variant forks from one checked world in which all the
//! ordinary kinds live. One variant places groups of the trial body where the laws feed it best (`sites`); the control
//! leaves them out, for what they do to their prey.
use super::sites::{self, Scan};
use super::starve::Starve;
use super::tally::Tally;
use super::{advance, header, island, list, month, verify, Island};
use pcore::fauna::trial::{self, BRAIN, FREE, LARGE, MEASURED, SLOW, WIDE};
use pcore::fauna::{CHILD, ENZYME, MASS, NG, REACH, REPAIR, STRENGTH};
use pcore::World;
use worldgen::life::TAKER_KINDS;
use worldgen::testkit::copy;

/// The year, counted from the world's start, the trial body is placed at.
const PLACE_YEAR: u64 = 20;
/// The starting-kind label of the trial body: one past the ordinary kinds, so counts and meals tell it apart and its
/// members never take each other.
pub const LABEL: u32 = TAKER_KINDS.len() as u32;

pub type Genes = [f32; NG];

/// A world of the trial: its name, the body it places (none for the control) and the laws of its own (`trial`).
struct Variant {
    name: &'static str,
    body: Option<fn() -> Genes>,
    laws: u32,
}

const fn variant(name: &'static str, body: fn() -> Genes, laws: u32) -> Variant {
    Variant { name, body: Some(body), laws }
}

/// The laws the probes for the sites run with: the measured body's burning, without what it stores or how far it goes.
const PROBE_LAWS: u32 = FREE | BRAIN | MEASURED;
const MEASURED_LAWS: u32 = PROBE_LAWS | LARGE;

const VARIANTS: [Variant; 5] = [
    Variant { name: "none", body: None, laws: 0 },
    variant("decided_sites", trial_body, FREE | BRAIN),
    variant("measured", trial_body, MEASURED_LAWS),
    variant("measured_wide", trial_body, MEASURED_LAWS | WIDE),
    variant("people", long_body, MEASURED_LAWS | WIDE | SLOW),
];

/// About 60 kg, the large hunter's row with a gut poor at splitting walls: it eats plants and prey.
fn trial_body() -> Genes {
    let mut genes = TAKER_KINDS[6].genes;
    genes[ENZYME] = -8.0;
    genes[REACH] = 0.0;
    genes[STRENGTH] = 1.0;
    genes
}

/// The trial body at the mass of a weaned young of it.
fn weaned_body() -> Genes {
    let mut genes = trial_body();
    genes[MASS] += genes[CHILD];
    genes
}

/// The trial body with a wear life 10^0.5 times as long, paid in its upkeep.
fn long_body() -> Genes {
    let mut genes = trial_body();
    genes[REPAIR] = 0.5;
    genes
}

pub fn trial(seeds: &str, years: &str, variants: &str) {
    let seeds: Vec<u64> = list(seeds);
    let years: u64 = years.parse().expect("years after placing");
    let names: Vec<String> = list(variants);
    let variants: Vec<&Variant> =
        names.iter().map(|n| VARIANTS.iter().find(|v| v.name == n).unwrap_or_else(|| panic!("no variant {n:?}"))).collect();
    header();
    for seed in seeds {
        run(seed, years, &variants);
    }
}

fn run(seed: u64, years: u64, variants: &[&Variant]) {
    trial::set(LABEL, 0);
    let Island { mut w, plan, start } = island(seed);
    for _ in 1..PLACE_YEAR {
        advance(&mut w, &plan, &start, "shared");
    }
    // The year before placing: each month thrown-away copies say how well each cell feeds an adult and a weaned young.
    let mut scans = [Scan::default(), Scan::default()];
    for _ in 0..w.cfg.months_per_year {
        if variants.iter().any(|v| v.body.is_some()) {
            trial::set(LABEL, PROBE_LAWS);
            for (scan, body) in scans.iter_mut().zip([trial_body(), weaned_body()]) {
                scan.month(&w, body);
            }
            trial::set(LABEL, 0);
        }
        month(&mut w, &plan, "shared");
    }
    verify(&w, &start, "shared");
    for variant in variants {
        let mut branch = copy(&w);
        trial::set(LABEL, variant.laws);
        // Placing reads each cell as a month's start finds it; the control is prepared the same way.
        pcore::month_start(&mut branch);
        if let Some(body) = variant.body {
            sites::place(&mut branch, &scans, body(), variant.name);
        }
        let name = variant.name;
        record(&branch, &Tally::default(), name);
        let mut starve = Starve::open(seed, name);
        for _ in 0..years {
            let tally = year(&mut branch, &plan, &start, name, &mut starve);
            record(&branch, &tally, name);
        }
    }
}

/// One year of a variant, with what the trial body did in each of its months.
fn year(w: &mut World, plan: &worldgen::schedule::Schedule, start: &pcore::check::Totals, variant: &str, starve: &mut Starve) -> Tally {
    let mut tally = Tally::default();
    for _ in 0..w.cfg.months_per_year {
        month(w, plan, variant);
        tally.month(w);
        starve.month(w);
    }
    verify(w, start, variant);
    tally
}

fn record(w: &World, tally: &Tally, variant: &str) {
    let hash = tape::fingerprint(w);
    for (measure, value, unit) in tally.rows(w) {
        println!("P0.4.{measure},{},{variant},{},{value},{unit},{hash}", w.seed, w.year());
    }
}
