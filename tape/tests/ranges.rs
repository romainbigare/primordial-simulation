//! The world lives and keeps its books: a small island with the roster's cover (`ew run --roster`) keeps every element
//! and the energy for 12 years, holds no number that is not finite, and has each of its cover kinds alive at the end.
//!
//! The key numbers of a run: `ew run --seed N --size 64 --shape one` for seeds 1, 2 and 3, 30 years each,
//! on threads. The mean of each number over the three seeds must lie in its range around its reference, the mean of the
//! same three seeds in the reference runs: these runs themselves, of the world whose air takes sunlight by its gases
//! and clouds, whose eddies carry the near-ground air's energy, whose overturning ends at the cell of the low
//! latitudes, whose cover's roots take up the flow of the growing season's peak month, whose cover feels drought
//! against what its ground holds for roots, whose cover's laws act on the stand, not on its slots, and whose running
//! load settles on its way, picked up by `carry` anchored on the start's yield law (all seven numbers measured on that
//! world, the same three seeds). The climate and the land
//! worn down are means over years 21 to 30. Each run also keeps its books. Three numbers are also held to wide bounds
//! around Earth's, as the references only keep a world near itself: the rain on land, the heat-absorbing gas of the
//! air, and the share of the cover's dry mass it holds as its stored solid.
//!
//! The sleep of Change's nodes is a speed tool: a small world with life keeps the chemistry's key numbers
//! within their noise with every node awake every step (`Config::sleep_days` 0), and with the setting x2 and /2.
//!
//! A globe of Earth's size without life keeps an Earth-like climate: its land near Earth's, steady, with no runaway
//! ice, and its surface, vapour and rain on land within wide bounds around Earth's.
//!
//! The speed settings keep a small world's climate, each seed against itself: the air's long step against a shorter one,
//! and adaptive cells (`worldgen::cells`) and coarse ground (`terrain::island_squares`) against the standard ones.

mod common;

use common::{run, run_stepped, LIFE_YEAR};
use pcore::chem::Phase;
use pcore::job::Job;
use pcore::space::terrain::Shape;
use pcore::store::Class;
use pcore::{Config, World};
use std::fmt;
use worldgen::cells::Cells;
use worldgen::island::NewIsland;
use worldgen::life::{KINDS, ONE, ROSTER};
use worldgen::testkit::{ABSORBER, LIQUID};

const SEEDS: [u64; 3] = [1, 2, 3];
const SIDE: usize = 64;
const YEARS: u64 = 30;
/// The climate is the mean of the years from this one to `YEARS`; the land worn down is over the same years.
const FROM: u64 = 21;
/// Parts per million in one; millimetres in a metre.
const PPM: f64 = 1e6;
const MM: f64 = 1e3;

/// Ground temperature on land, K (series `t_land`), in the reference runs.
const T_LAND: f64 = 288.74;
/// Seasonal swing on land, K (`t_land_summer` less `t_land_winter`), in the reference runs.
const SWING: f64 = 13.25;
/// Rain on land, mol/m²/s (`rain_land`, a moving average over about a year), in the reference runs.
const RAIN_LAND: f64 = 2.501e-3;
/// The heat-absorbing gas of the air, ppm (`air_<ABSORBER>`), in the reference runs: it keeps the world near itself;
/// `EARTH_ABSORBER_PPM` holds it near Earth's.
const ABSORBER_PPM: f64 = 357.8;
/// Dry land cells that are rivers (`rivers`, `tape::is_river`), in the reference runs.
const RIVERS: f64 = 294.0;
/// Mineral matter lost on the land a year over the years from `FROM` to `YEARS`, mm/yr (`rock`, loose and bonded), in
/// the reference runs.
const WORN: f64 = 0.0694;
/// The cover (the light-eaters, `LIGHT_ROW`) at year 30, log10 kg (`root_1_cover_kg`), in the reference runs.
const COVER_KG: f64 = 9.661;

/// Earth's rain on land, m/yr (Trenberth et al. 2007), and the factor either way a run's may lie from it: the island
/// lies at 40°, where land gets 0.5 to 1 m (from memory), and a globe's land spans every belt.
const EARTH_RAIN_LAND: f64 = 0.76;
const EARTH_RAIN_RANGE: f64 = 3.0;
/// The bounds of Earth's heat-absorbing gas, ppm: from the glacial air, about 180 (Petit et al. 1999), to the present,
/// about 420.
const EARTH_ABSORBER_PPM: [f64; 2] = [180.0, 420.0];
/// The most share of the cover's dry mass its stored solid may make: plants hold about a tenth of theirs as
/// stored sugars and starch, rarely over a third in storage organs (from memory).
const STORED_MOST: f64 = 0.5;
/// The factor either way the running world's load into the open low ground a year may lie from what the start's yield
/// law asks of the high stand's mouths (`Books::yields`, the anchor of `carry`): one law of the load for both.
const DELIVERY_RANGE: f64 = 2.0;
/// The load is held to the start's yield law over the years from this one to `YEARS` (those `carry` is anchored on).
const LOAD_FROM: u64 = 10;
/// Cubic metres in a series column's Mm³.
const M3_PER_MM3: f64 = 1e6;

/// Rain of the key liquid, mol/m²/s, in m of liquid a year of `w`.
fn rain_m_yr(w: &World, rain: f64) -> f64 {
    rain * w.chem.molar_volume(LIQUID, Phase::Liquid) * w.cfg.calendar().year as f64
}

/// The share of the cover's dry mass that is its stored solid.
fn stored_share(w: &World) -> f64 {
    let s = pcore::cover::sums(w);
    let (kg, built) = (s.iter().map(|x| x.kg).sum::<f64>(), s.iter().map(|x| x.built).sum::<f64>());
    (kg - built) / kg.max(f64::MIN_POSITIVE)
}

/// How far a number may lie from its reference: by at most so much, or by at most a factor either way.
#[derive(Clone, Copy)]
enum Range {
    Plus(f64),
    Times(f64),
}

impl Range {
    fn holds(self, value: f64, reference: f64) -> bool {
        match self {
            Range::Plus(d) => (value - reference).abs() <= d,
            Range::Times(f) => (value / reference).ln().abs() <= f.ln(),
        }
    }
}

impl fmt::Display for Range {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        match self {
            Range::Plus(d) => write!(f, "+-{d}"),
            Range::Times(x) => write!(f, "x/ {x}"),
        }
    }
}

/// The liveness check's island: its side, and the years it runs past the roster's last placement.
const LIVE_SIDE: usize = 32;
const LIVE_AFTER: u64 = 10;
/// The fewest plants a starting kind of cover holds on the island to be alive: one whole plant (`Cover::count`, a
/// real count).
const ALIVE_PLANTS: f64 = 1.0;

/// A `LIVE_SIDE` island with the roster's cover (seed 1, `--roster`), run `LIVE_AFTER` years past
/// the last kind's placement, keeps every element and the energy (`common::run` checks the books to 1e-9), leaves no
/// number that is not finite (`check::broken`), and ends with each of its cover kinds alive: at least `ALIVE_PLANTS`
/// of the plants that descend from it (`Cover::root`, `Cover::count`) on the island.
#[test]
fn the_world_lives_and_keeps_its_books() {
    let years = ROSTER.iter().map(|&k| LIFE_YEAR + KINDS[k].year).max().expect("cover kinds") + LIVE_AFTER;
    let (w, _) = run(1, LIVE_SIDE, years, &ROSTER, |_| {}, |_, w, _| assert_eq!(pcore::check::broken(w), None));
    let mut held = std::collections::BTreeMap::new();
    for i in 0..w.mesh.cells().n() {
        let c = w.life.cover(i);
        c.held().for_each(|x| *held.entry(c.root[x]).or_insert(0.0) += c.count(x));
    }
    let plants = |k: usize| held.get(&(k as u32)).copied().unwrap_or(0.0);
    let dead: Vec<usize> = ROSTER.iter().copied().filter(|&k| plants(k) < ALIVE_PLANTS).collect();
    println!("year {years}: plants of each cover kind {:?}", ROSTER.iter().map(|&k| (k, plants(k))).collect::<Vec<_>>());
    assert!(dead.is_empty(), "cover kinds with fewer than {ALIVE_PLANTS} plants: {dead:?}");
}

/// The key numbers in the order `key_numbers` gives them: name, unit, reference and range.
const KEYS: [(&str, &str, f64, Range); 7] = [
    ("ground temperature on land", "K", T_LAND, Range::Plus(1.0)),
    ("seasonal swing on land", "K", SWING, Range::Plus(1.5)),
    ("rain on land", "mol/m2/s", RAIN_LAND, Range::Times(1.3)),
    ("heat-absorbing gas", "ppm", ABSORBER_PPM, Range::Plus(40.0)),
    ("river cells", "", RIVERS, Range::Times(1.5)),
    ("land worn down", "mm/yr", WORN, Range::Times(2.0)),
    ("cover", "log10 kg", COVER_KG, Range::Plus(0.3)),
];

/// The mean thickness of mineral matter on the cells `land`, loose and bonded, m: the solids that melt above 1000 K that
/// life does not make (not body matter, not what bodies build, not the slow organic matter on the particles), so organic
/// matter that builds up on the land is not counted as the land rising.
fn rock(w: &World, land: &[usize]) -> f64 {
    let n = w.mesh.cells().n();
    let organic = |k: usize| Some(k) == w.chem.matter() || w.chem.materials().any(|m| m == k) || w.chem.subs[k].bound;
    let mineral: Vec<usize> = (0..w.chem.ns()).filter(|&k| w.chem.subs[k].melt > 1000.0 && !organic(k)).collect();
    let of = |c: Class, i: usize| {
        mineral.iter().map(|&k| w.store.amounts(c)[k * n + i] * w.chem.molar_volume(k, Phase::Solid)).sum::<f64>()
            / w.mesh.cells().area()[i]
    };
    land.iter().map(|&i| of(Class::Ground, i) + of(Class::Bed, i)).sum::<f64>() / land.len() as f64
}

/// `YEARS` years of `ew run --seed <seed> --size 64`: the key numbers in the order of `KEYS`, then the rain on
/// land in m/yr, the cover's stored share (`stored_share`) at the end, and over the climate's years the load into the
/// open low ground a year from `LOAD_FROM` over the start's yield law's (`Books::yields`) and over the load picked up.
fn key_numbers(seed: u64) -> ([f64; KEYS.len()], [f64; 4]) {
    let gas = format!("air_{ABSORBER}");
    let climate = ["t_land", "t_land_summer", "t_land_winter", "rain_land", gas.as_str(), "rivers"];
    let (mut mean, mut land, mut rock_from, mut load_from) = ([0.0; 6], vec![], 0.0, [0.0; 2]);
    let span = (YEARS - FROM + 1) as f64;
    let (w, rec) = run(
        seed,
        SIDE,
        YEARS,
        &ONE,
        |_| {},
        |y, w, rec| {
            if y == FROM - 1 {
                land = (0..w.mesh.cells().n()).filter(|&i| w.is_land(i)).collect();
                rock_from = rock(w, &land);
            }
            if y == LOAD_FROM - 1 {
                load_from = [rec.last("load_sea"), rec.last("load_picked")];
            }
            if y >= FROM {
                mean.iter_mut().zip(climate).for_each(|(m, c)| *m += rec.last(c) / span);
            }
        },
    );
    let worn = (rock_from - rock(&w, &land)) / span * MM;
    let [t, summer, winter, rain, air, rivers] = mean;
    let cover = rec.last("root_1_cover_kg").log10();
    let keys = [t, summer - winter, rain, air * PPM, rivers, worn, cover];
    let load_span = (YEARS - LOAD_FROM + 1) as f64;
    let sea = (rec.last("load_sea") - load_from[0]) * M3_PER_MM3 / load_span;
    let picked = (rec.last("load_picked") - load_from[1]) * M3_PER_MM3 / load_span;
    (keys, [rain_m_yr(&w, rain), stored_share(&w), sea / w.terrain_samples().books.yields, sea / picked])
}

/// The key numbers of three seeds, each mean in its range around its reference; the rain on land within
/// `EARTH_RAIN_RANGE` of Earth's, the heat-absorbing gas within `EARTH_ABSORBER_PPM`, the cover's stored share under
/// `STORED_MOST`, and the load into the open low ground within `DELIVERY_RANGE` of the start's yield law's (printed
/// with the share of what is picked up that it is, against the delivery ratio of real catchments, 0.1 to 0.3).
#[test]
#[ignore = "slow: three 30-year runs of a 64 x 64 world of plants"]
fn the_key_numbers_stay_in_their_ranges() {
    let runs: Vec<([f64; KEYS.len()], [f64; 4])> = std::thread::scope(|s| {
        let runs: Vec<_> = SEEDS.iter().map(|&seed| s.spawn(move || key_numbers(seed))).collect();
        runs.into_iter().map(|r| r.join().expect("a run")).collect()
    });
    let mut out = vec![];
    for (k, &(name, unit, reference, range)) in KEYS.iter().enumerate() {
        let seeds: Vec<f64> = runs.iter().map(|r| r.0[k]).collect();
        let mean = seeds.iter().sum::<f64>() / seeds.len() as f64;
        let ok = range.holds(mean, reference);
        println!("{name}: {mean:.6} {unit} (seeds {seeds:.6?}), reference {reference} {range}{}", if ok { "" } else { ": OUT" });
        if !ok {
            out.push(name);
        }
    }
    let earth = |q: usize| runs.iter().map(|r| r.1[q]).collect::<Vec<f64>>();
    let (rain, stored) = (earth(0).iter().sum::<f64>() / 3.0, earth(1).iter().sum::<f64>() / 3.0);
    let rain_ok = Range::Times(EARTH_RAIN_RANGE).holds(rain, EARTH_RAIN_LAND);
    println!("rain on land {rain:.3} m/yr, against Earth's {EARTH_RAIN_LAND} x/ {EARTH_RAIN_RANGE}");
    println!("the cover's stored share {stored:.3} (seeds {:.3?}), under {STORED_MOST}", earth(1));
    out.extend((!rain_ok).then_some("rain on land against Earth's"));
    let gas = KEYS.iter().position(|k| k.0 == "heat-absorbing gas").expect("the gas among the keys");
    let ppm = runs.iter().map(|r| r.0[gas]).sum::<f64>() / runs.len() as f64;
    println!("heat-absorbing gas {ppm:.1} ppm, within Earth's {EARTH_ABSORBER_PPM:?}");
    out.extend((!(EARTH_ABSORBER_PPM[0]..=EARTH_ABSORBER_PPM[1]).contains(&ppm)).then_some("heat-absorbing gas against Earth's"));
    out.extend((stored >= STORED_MOST).then_some("the cover's stored share"));
    let (delivery, ratio) = (earth(2).iter().sum::<f64>() / 3.0, earth(3));
    println!("load into the open low ground over the start's yield law's {delivery:.3} (seeds {:.3?}), x/ {DELIVERY_RANGE}; of what is picked up {ratio:.3?}", earth(2));
    out.extend((!Range::Times(DELIVERY_RANGE).holds(delivery, 1.0)).then_some("the load against the start's yield law"));
    assert!(out.is_empty(), "out of their ranges: {out:?}");
}

/// The sleep test's world: its side, its years, and the years from which its numbers are averaged (their values at the
/// end of each year, so at one season).
const SLEEP_SIDE: usize = 32;
const SLEEP_YEARS: u64 = 8;
const SLEEP_FROM: u64 = 5;

/// The chemistry's key numbers (series columns): the heat-absorbing gas (the carbon of the air), the mineral in the
/// ground of land and of sea (12, the mineral of the fixed gas), and the dead body matter and frame.
const CHEMISTRY: [&str; 5] = ["air_3", "min0_land", "min0_sea", "dead_10", "dead_13"];

/// The `columns` at the end of each year from `SLEEP_FROM` of the sleep test's world of `seed` with the settings `set`
/// makes.
fn yearly(seed: u64, columns: &[&str], set: impl Fn(&mut Config)) -> Vec<Vec<f64>> {
    let mut years = vec![];
    run(seed, SLEEP_SIDE, SLEEP_YEARS, &ONE, set, |y, _, rec| {
        if y >= SLEEP_FROM {
            years.push(columns.iter().map(|c| rec.last(c)).collect());
        }
    });
    years
}

/// For each of `columns`, the mean over the years of each run of `runs` after the first, against the first's: it must
/// move by less than its noise, the spread of the first run's values over those years. Prints each; returns the
/// columns and settings (named by `name`) that moved more. The noise is the year-to-year range, trend included: for
/// numbers that still grow in these years (plant members, kg and births) it is 66 to 84% of the value, so the test is
/// loose on those three and tight on the others. A column in `accepted` is held to the bound given there, a known bias
/// the owner accepts, instead of to its noise.
fn off_by_noise<S: Copy>(
    columns: &[&str],
    runs: &[Vec<Vec<f64>>],
    settings: &[S],
    accepted: &[(&str, f64)],
    name: impl Fn(S) -> String,
) -> Vec<String> {
    let mut out = vec![];
    for (q, column) in columns.iter().enumerate() {
        let values = |run: &[Vec<f64>]| run.iter().map(|y| y[q]).collect::<Vec<f64>>();
        let mean = |v: &[f64]| v.iter().sum::<f64>() / v.len() as f64;
        let first = values(&runs[0]);
        let noise = first.iter().fold(f64::MIN, |m, &x| m.max(x)) - first.iter().fold(f64::MAX, |m, &x| m.min(x));
        let limit = accepted.iter().find(|a| a.0 == *column).map_or(noise, |a| a.1);
        for (run, &set) in runs.iter().zip(settings).skip(1) {
            let off = mean(&values(run)) - mean(&first);
            let ok = off.abs() <= limit;
            println!(
                "{column}, {}: {:.6e}, against {:.6e}, off by {off:.3e}, noise {noise:.3e}, limit {limit:.3e}{}",
                name(set),
                mean(&values(run)),
                mean(&first),
                if ok { "" } else { ": OUT" }
            );
            if !ok {
                out.push(format!("{column}, {}", name(set)));
            }
        }
    }
    out
}

/// The sleep's known bias on the heat-absorbing gas, as a share of the air: the sleep of Change leaves it 0.8e-6 to
/// 1.6e-6 high in this world (seeds 1 to 6), about +0.9% of the gas and +0.04 K of the land over a long run, which the
/// owner accepts. Held to twice that, so a growing bias fails the test.
const GAS_SLEEP_BIAS: f64 = 3e-6;

/// Sleep against no sleep, and each speed setting of the sleep x2 and /2 (`docs/numbers.md`, speed settings): the
/// longest sleep (`sleep_days`) and the gain that wakes a node (`wake_share`). Against every node awake every step, the
/// mean of each of the chemistry's key numbers over the last years moves by less than its noise, the spread of its
/// values over those years with every node awake; the heat-absorbing gas by less than `GAS_SLEEP_BIAS`.
#[test]
#[ignore = "slow: six 8-year runs of a 32 x 32 world with life"]
fn the_sleep_of_change_keeps_the_chemistry() {
    let (set, share) = (Config::default().sleep_days, Config::default().wake_share);
    let settings = [(0, share), (set, share), (2 * set, share), (set / 2, share), (set, 2.0 * share), (set, share / 2.0)];
    let runs: Vec<Vec<Vec<f64>>> = std::thread::scope(|s| {
        let runs: Vec<_> = settings
            .iter()
            .map(|&(days, wake)| s.spawn(move || yearly(SEEDS[0], &CHEMISTRY, |c| (c.sleep_days, c.wake_share) = (days, wake))))
            .collect();
        runs.into_iter().map(|r| r.join().expect("a run")).collect()
    });
    let out = off_by_noise(&CHEMISTRY, &runs, &settings, &[("air_3", GAS_SLEEP_BIAS)], |(days, wake)| {
        format!("sleep {days} days, wake at {wake}")
    });
    assert!(out.is_empty(), "the sleep changed: {out:?}");
}

/// The climate's key numbers (series columns): the ground temperature on land, the warmest and the coldest month's,
/// the rain on land, the heat-absorbing gas and the liquid that runs off the land into the sea.
const CLIMATE: [&str; 6] = ["t_land", "t_land_summer", "t_land_winter", "rain_land", "air_3", "runoff_sea"];

/// The world of the climate's comparisons (`off_climate`): its side, its years, the years from which its numbers are
/// averaged, its seeds, and how far a speed setting may move each temperature of the climate from its control's, each
/// seed against itself, K.
const CLIMATE_SIDE: usize = 32;
const CLIMATE_YEARS: u64 = 20;
const CLIMATE_FROM: u64 = 11;
const CLIMATE_SEEDS: [u64; 3] = [1, 2, 3];
const CLIMATE_K: f64 = 0.3;
/// The shorter air steps, days: a day, the air's own step.
const SHORT_AIR_DAYS: [u32; 1] = [1];

/// The `CLIMATE` columns at the end of each year from `CLIMATE_FROM` of a run of the new world `w`, each month advanced
/// by `step`.
fn climate(w: World, step: impl Fn(&mut World)) -> Years {
    let mut years = vec![];
    run_stepped(
        w,
        CLIMATE_YEARS,
        &ONE,
        |_| {},
        step,
        |y, _, rec| {
            if y >= CLIMATE_FROM {
                years.push(CLIMATE.map(|c| rec.last(c)));
            }
        },
    );
    years
}

/// The years of a run's climate (`climate`).
type Years = Vec<[f64; CLIMATE.len()]>;

/// For each of `CLIMATE_SEEDS` the climate of the run under test and of its control, `run(seed, false)` and
/// `run(seed, true)`, all the runs beside each other.
fn climate_pairs(run: impl Fn(u64, bool) -> Years + Sync) -> Vec<[Years; 2]> {
    let run = &run;
    std::thread::scope(|s| {
        let runs: Vec<_> = CLIMATE_SEEDS.iter().map(|&seed| [false, true].map(|control| s.spawn(move || run(seed, control)))).collect();
        runs.into_iter().map(|pair| pair.map(|r| r.join().expect("a run"))).collect()
    })
}

/// The key numbers of the climate that what `what` names moves too far (`pairs`: each seed's run and its control): the
/// mean over the seeds of what it moves each (the mean of its last years), each seed against itself, must be less than
/// `CLIMATE_K` for a temperature and less than the control's year-to-year spread for the others (the land's water by
/// what runs off it into the sea: the rain it keeps less what rises from it). Prints each.
fn off_climate(pairs: &[[Years; 2]], what: &str) -> Vec<String> {
    let mut out = vec![];
    let over_seeds = |x: &dyn Fn(&[Years; 2]) -> f64| pairs.iter().map(x).sum::<f64>() / pairs.len() as f64;
    for (q, name) in CLIMATE.iter().enumerate() {
        let mean = |run: &Years| run.iter().map(|y| y[q]).sum::<f64>() / run.len() as f64;
        let spread = |run: &Years| run.iter().map(|y| y[q]).fold(f64::MIN, f64::max) - run.iter().map(|y| y[q]).fold(f64::MAX, f64::min);
        let off = over_seeds(&|[run, control]| mean(run) - mean(control));
        let limit = if name.starts_with("t_") { CLIMATE_K } else { over_seeds(&|[_, control]| spread(control)) };
        let ok = off.abs() <= limit;
        // As a share of the control's mean too, for the numbers that are not temperatures.
        let control_mean = over_seeds(&|[_, control]| mean(control));
        let share = if name.starts_with("t_") {
            String::new()
        } else {
            format!(" ({:+.2}% against {:.2}%)", 100.0 * off / control_mean, 100.0 * limit / control_mean)
        };
        println!("{name}: {what} off by {off:.3e}, limit {limit:.3e}{share}{}", if ok { "" } else { ": OUT" });
        if !ok {
            out.push(format!("{name}, {what}"));
        }
    }
    out
}

/// The long step against shorter ones (the air's step is a speed setting, `pcore::AIR_STEP_DAYS`): on small worlds with
/// life, the default air step keeps the climate (`off_climate`) of the step of each of `SHORT_AIR_DAYS`.
#[test]
#[ignore = "slow: six 20-year runs of a 32 x 32 world with life"]
fn the_long_step_keeps_the_climate() {
    let mut out = vec![];
    for short in SHORT_AIR_DAYS {
        let pairs = climate_pairs(|seed, control| {
            let days = if control { short } else { pcore::AIR_STEP_DAYS };
            climate(worldgen::testkit::one_rise(seed, CLIMATE_SIDE, CLIMATE_SIDE), |w| pcore::step_with_air(w, days))
        });
        out.extend(off_climate(&pairs, &format!("the default step against {short}-day steps")));
    }
    assert!(out.is_empty(), "the long step changed: {out:?}");
}

/// An island of the climate check for `seed`, its cells cut as `cells` says, on coarse ground or not.
fn climate_island(seed: u64, cells: Cells, coarse_ground: bool) -> World {
    let squares = worldgen::terrain::island_squares(CLIMATE_SIDE, CLIMATE_SIDE, coarse_ground);
    let mut job = NewIsland::new(seed, squares, Shape::One, Config::default(), false, cells);
    job.run(&mut ());
    job.world()
}

/// Adaptive cells against standard ones (a speed setting of a new island, `worldgen::cells`): on small islands with life,
/// each made both ways, the adaptive cells keep the climate (`off_climate`) of the standard ones, with fewer cells.
#[test]
#[ignore = "slow: six 20-year runs of a 32 x 32 world with life"]
fn adaptive_cells_keep_the_climate() {
    for seed in CLIMATE_SEEDS {
        let [adaptive, standard] = [Cells::Adaptive, Cells::Standard].map(|c| climate_island(seed, c, false).mesh.cells().n());
        println!("seed {seed}: {adaptive} adaptive cells against {standard} standard");
        assert!(adaptive < standard);
    }
    let pairs = climate_pairs(|seed, control| {
        climate(climate_island(seed, if control { Cells::Standard } else { Cells::Adaptive }, false), pcore::step)
    });
    let out = off_climate(&pairs, "adaptive cells against standard ones");
    assert!(out.is_empty(), "adaptive cells changed the climate: {out:?}");
}

/// Coarse ground against the finest (a speed setting of a new island, `terrain::island_squares`): on small islands with
/// life, each made both ways, coarse ground keeps the climate (`off_climate`) of the finest.
#[test]
#[ignore = "slow: six 20-year runs of a 32 x 32 world with life"]
fn coarse_ground_keeps_the_climate() {
    let pairs = climate_pairs(|seed, control| climate(climate_island(seed, Cells::Standard, !control), pcore::step));
    let out = off_climate(&pairs, "coarse ground against the finest");
    assert!(out.is_empty(), "coarse ground changed the climate: {out:?}");
}

/// The globe of the climate check: its rows (twice as many columns), its years, and the years its means are over.
const GLOBE_ROWS: usize = 32;
const GLOBE_YEARS: u64 = 100;
const GLOBE_FROM: u64 = 71;
/// Earth's land, K: its mean surface is about 282 K, its whole surface 288 K (from memory); the bounds leave a few K.
const EARTH_LAND: [f64; 2] = [280.0, 292.0];
/// Earth's whole surface, 288 K, and how far a globe's may lie from it, K.
const EARTH_SURFACE: f64 = 288.0;
const EARTH_SURFACE_RANGE: f64 = 4.0;
/// Earth's vapour, mole fraction of the air: 25 kg/m² of precipitable water over 1e4 kg/m² of air (Trenberth et al.
/// 2005) times 29 / 18; and the factor either way a globe's may lie from it (about 7% a K, Clausius-Clapeyron).
const EARTH_VAPOUR: f64 = 0.004;
const EARTH_VAPOUR_RANGE: f64 = 2.0;
/// The most the globe's land may drift in a year over those years, K (it has settled), and the most of its surface ice
/// may cover.
const GLOBE_DRIFT_K: f64 = 0.02;
const GLOBE_ICE: f64 = 0.25;

/// A globe of Earth's size under Earth's sun, without life, keeps an Earth-like climate: over years `GLOBE_FROM` to
/// `GLOBE_YEARS` its land stays within `EARTH_LAND` and drifts by less than `GLOBE_DRIFT_K` a year, and ice covers
/// less than `GLOBE_ICE` of it (no runaway of the ice's reflectance); its whole surface, its vapour and its rain on
/// land lie within their bounds around Earth's.
#[test]
#[ignore = "slow: a 100-year run of a 64 x 32 globe without life"]
fn a_globe_without_life_keeps_an_earth_like_climate() {
    let mut w = worldgen::terrain::new_globe(1, GLOBE_ROWS, [0; 4]);
    worldgen::terrain::scale_absorbers(&mut w, 1.0);
    let mut rec = tape::Recorder::new(&w, 0, 0);
    common::record(&mut rec, &mut w);
    let mut years = vec![];
    for y in 1..=GLOBE_YEARS {
        for _ in 0..w.cfg.months_per_year {
            pcore::step(&mut w);
            common::record(&mut rec, &mut w);
        }
        if y >= GLOBE_FROM {
            let earth = [rec.last("t_ground"), rec.last(&format!("air_{LIQUID}")), rec.last("rain_land")];
            years.push([rec.last("t_land"), rec.last("ice_frac"), earth[0], earth[1], earth[2]]);
        }
    }
    let mean = |q: usize| years.iter().map(|y| y[q]).sum::<f64>() / years.len() as f64;
    let (surface, vapour, rain) = (mean(2), mean(3), rain_m_yr(&w, mean(4)));
    let earth = format!("surface {surface:.2} K, vapour {vapour:.4}, rain on land {rain:.3} m/yr");
    println!("{earth}");
    let warm_ok = Range::Plus(EARTH_SURFACE_RANGE).holds(surface, EARTH_SURFACE);
    let vapour_ok = Range::Times(EARTH_VAPOUR_RANGE).holds(vapour, EARTH_VAPOUR);
    assert!(warm_ok && vapour_ok && Range::Times(EARTH_RAIN_RANGE).holds(rain, EARTH_RAIN_LAND), "{earth}");
    let (first, last) = (years[0], years[years.len() - 1]);
    let land = years.iter().map(|y| y[0]).sum::<f64>() / years.len() as f64;
    let drift = (last[0] - first[0]) / (GLOBE_YEARS - GLOBE_FROM) as f64;
    let ice = years.iter().map(|y| y[1]).fold(0.0, f64::max);
    let report = format!("land {land:.2} K, drift {drift:.3} K a year, ice at most {ice:.3}");
    println!("{report}");
    assert!((EARTH_LAND[0]..=EARTH_LAND[1]).contains(&land) && drift.abs() < GLOBE_DRIFT_K && ice < GLOBE_ICE, "{report}");
}
