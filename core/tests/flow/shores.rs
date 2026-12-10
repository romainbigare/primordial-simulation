//! Shores islands and globes that keep their books.

use pcore::{World, AIR};
use worldgen::testkit::{ground_of, put, Books, LIQUID};

/// A liquid at the ground's temperatures besides the key liquid (chemistry 0's substance 6, melting at 260 K), and the
/// mol of it put in a cell.
const SECOND_LIQUID: usize = 6;

const SECOND_MOL: f64 = 1e8;

/// The share of its liquid the open low ground is made short of.
const LOW_SHORT: f64 = 0.01;

/// A small island, ten years: the land loses rock (the rock-making solids of its loose ground and bed, over its
/// cells) at the real rate of denudation, 0.01 to 1 mm a year.
#[test]
#[ignore = "slow: ten years of a 32 x 32 world"]
fn an_island_loses_ground_at_a_real_rate() {
    let mut w = worldgen::testkit::squares(1, 32, 32);
    let land: Vec<usize> = (0..w.mesh.cells().n()).filter(|&i| w.surface_z(i) > 0.0).collect();
    let rock = |w: &World| land.iter().map(|&i| ground_of(w, i)).map(|g| g.0 + g.1).sum::<f64>() / land.len() as f64;
    let before = rock(&w);
    let years = 10;
    for _ in 0..w.cfg.months_per_year * years {
        pcore::step(&mut w);
    }
    let rate = (before - rock(&w)) / years as f64 * 1000.0;
    println!("{} land cells lost {rate:.4} mm a year of rock", land.len());
    assert!(rate > 0.003 && rate < 1.0, "{rate} mm a year");
}

/// A small globe without life (8 rows, from pole to pole) runs 10 years whole and keeps its books, with liquid, heat
/// and wind crossing the wrap of its rows.
#[test]
fn a_globe_keeps_its_books_round_the_wrap() {
    let mut w = worldgen::terrain::new_globe(1, 8, [0; 4]);
    let books = Books::now(&w);
    for month in 0..10 * w.cfg.months_per_year {
        pcore::step(&mut w);
        assert_eq!(pcore::check::broken(&w), None, "month {month}");
    }
    books.assert_kept(&w, 1e-9);
}

/// An island that stands for a wide band of latitudes keeps its books with the boundary counted, its air stretched and
/// open on the planet's air (`World::planet`); the planet carries heat across it as across its band, in at the warm
/// south edge and out at the cold north one, and its southern air is warmer than its northern.
#[test]
fn an_island_in_the_planets_air_keeps_its_books_and_carries_heat_north() {
    const BAND: (f64, f64) = (30.0, 55.0);
    let mut w = worldgen::terrain::new_island(1, (16, 16), pcore::space::terrain::Shape::One, worldgen::terrain::banded(BAND));
    worldgen::planet::stand(&mut w);
    let books = Books::now(&w);
    (0..3 * w.cfg.months_per_year).for_each(|_| pcore::step(&mut w));
    books.assert_kept(&w, 1e-9);
    let [north, south, ..] = w.counts.edges;
    assert!(south > 0.0 && north < 0.0, "heat in at the north {north:e} J, at the south {south:e} J");
    let air = w.mesh.level(AIR);
    let mean = |south: bool| {
        let rows: Vec<usize> = (0..air.n()).filter(|&j| (air.lat()[j] < (BAND.0 + BAND.1) / 2.0) == south).collect();
        rows.iter().map(|&j| w.t_air(j)).sum::<f64>() / rows.len() as f64
    };
    assert!(mean(true) > mean(false) + 2.0, "south {} K, north {} K", mean(true), mean(false));
}

/// The open low ground of an island in the planet's air is the planet's: its level holds at the level the world is
/// made with (`space::wear::STAND_M`) month by month, what its air gains or loses through the open edges as vapour
/// crossing them as liquid (this island's air brings in more vapour than it takes out, and as much liquid leaves),
/// and the books, with what crossed the edges counted, are kept.
#[test]
fn the_open_low_ground_of_an_island_in_the_planets_air_holds_the_planets_level() {
    let mut w = worldgen::terrain::new_island(1, (16, 16), pcore::space::terrain::Shape::One, worldgen::terrain::banded((30.0, 55.0)));
    worldgen::planet::stand(&mut w);
    let books = Books::now(&w);
    for month in 0..3 * w.cfg.months_per_year {
        pcore::step(&mut w);
        let low = w.pools().into_iter().filter(|l| l.low).max_by(|a, b| a.area.total_cmp(&b.area)).expect("open low ground");
        assert!((low.level - pcore::space::wear::STAND_M).abs() < 1e-6, "month {month}: the open low ground at {} m", low.level);
    }
    assert!(w.counts.edge_liquid[0] < 0.0, "{} m3 came in at the edges", w.counts.edge_liquid[0]);
    books.assert_kept(&w, 1e-9);
}

/// What runs off and stands never takes more of a liquid from a cell than it holds: on an island in the planet's air, a
/// second liquid (`SECOND_LIQUID`) lies in every other cell of the open low ground at the map's edge, and that ground is
/// made short of its liquid, so what it lacks comes in at the edge, mixed of what the edge cells hold, and cells that
/// held none of the second liquid give some on in the same pass; in a year of months no number is set to zero beyond
/// rounding (`Counters::rounded`), and the books are kept.
#[test]
fn what_runs_off_takes_no_more_of_a_liquid_than_a_cell_holds() {
    let mut w = worldgen::terrain::new_island(1, (16, 16), pcore::space::terrain::Shape::One, worldgen::terrain::banded((30.0, 55.0)));
    worldgen::planet::stand(&mut w);
    pcore::step(&mut w);
    let low = w.pools().into_iter().filter(|l| l.low).max_by(|a, b| a.area.total_cmp(&b.area)).expect("open low ground");
    // Its cells at the map's edge, where what it lacks comes in: every other one holds the second liquid.
    let edge: Vec<usize> = low
        .cells
        .iter()
        .map(|&i| i as usize)
        .filter(|&i| {
            let [west, north, east, south] = w.map.bounds(i);
            west <= 0.0 || north <= 0.0 || east >= w.map.w as f64 || south >= w.map.h as f64
        })
        .collect();
    for &i in edge.iter().step_by(2) {
        put(&mut w, SECOND_LIQUID, i, SECOND_MOL);
    }
    // The open low ground a hundredth short of its liquid: what it lacks comes in at the edge.
    for &i in &low.cells {
        let short = -LOW_SHORT * w.g(LIQUID, i as usize);
        put(&mut w, LIQUID, i as usize, short);
    }
    let (books, rounded) = (Books::now(&w), w.counts.rounded[0]);
    (0..w.cfg.months_per_year).for_each(|_| pcore::step(&mut w));
    let put_all = SECOND_MOL * edge.len().div_ceil(2) as f64;
    println!("{} cells of the open low ground at the edge; set to zero in a year: {:.3e} mol", edge.len(), w.counts.rounded[0] - rounded);
    assert!(w.counts.rounded[0] - rounded <= 1e-12 * put_all, "{} mol set to zero", w.counts.rounded[0] - rounded);
    books.assert_kept(&w, 1e-9);
}

/// A globe of 32 rows without life keeps its books to rounding over 100 years, through its ice and its soft covers: its
/// air nodes and cells take no more than they hold (the air's days and the cells' exchange are one law), so nothing is
/// set to zero.
#[test]
#[ignore = "slow: 100 years of a 32-row globe"]
fn a_globe_keeps_its_books_to_rounding_for_a_hundred_years() {
    let mut w = worldgen::terrain::new_globe(1, 32, [0; 4]);
    let books = Books::now(&w);
    (0..100 * w.cfg.months_per_year).for_each(|_| pcore::step(&mut w));
    books.assert_kept(&w, 1e-9);
}

/// The sun is right at every latitude, on a circular orbit: the yearly mean at a pole is S sin ε / π and at the equator
/// 2 S E(sin ε) / π² (E the complete elliptic integral of the second kind; Berger 1978); at every season the whole
/// sphere's mean is S / 4 (the disc it shows the sun over its area); the south has the north's seasons half a year on.
#[test]
fn the_sun_is_right_at_every_latitude() {
    use pcore::flow::{declination, insolation};
    use std::f64::consts::{FRAC_PI_2, PI};
    const SEASONS: usize = 720;
    const BANDS: usize = 4000;
    let (s0, tilt) = (1361.0, 23.4);
    let yearly = |lat: f64| {
        (0..SEASONS).map(|k| insolation(s0, lat, declination(tilt, (k as f64 + 0.5) / SEASONS as f64))).sum::<f64>() / SEASONS as f64
    };
    let k = tilt.to_radians().sin();
    // E(k) = π/2 (1 - Σ ((2n-1)!! / (2n)!!)² k^2n / (2n - 1)).
    let (mut e, mut term) = (1.0, 1.0);
    for n in 1..60 {
        term *= ((2 * n - 1) as f64 / (2 * n) as f64).powi(2) * k * k;
        e -= term / (2 * n - 1) as f64;
    }
    let (pole, equator) = (s0 * k / PI, 2.0 * s0 * e * FRAC_PI_2 / (PI * PI));
    for (lat, want) in [(FRAC_PI_2, pole), (-FRAC_PI_2, pole), (0.0, equator)] {
        let got = yearly(lat);
        assert!((got / want - 1.0).abs() < 1e-5, "latitude {lat}: {got} W/m2, {want} analytic");
    }
    for season in [0.0, 0.1, 0.25, 0.4] {
        let decl = declination(tilt, season);
        let band = |b: usize| -FRAC_PI_2 + PI * (b as f64 + 0.5) / BANDS as f64;
        let mean = (0..BANDS).map(|b| insolation(s0, band(b), decl) * band(b).cos()).sum::<f64>() * PI / BANDS as f64 / 2.0;
        assert!((mean / (s0 / 4.0) - 1.0).abs() < 1e-5, "season {season}: the sphere's mean {mean} W/m2");
        for lat in [0.3, 0.9, 1.4] {
            let (north, south) = (insolation(s0, lat, decl), insolation(s0, -lat, declination(tilt, season + 0.5)));
            assert!((north - south).abs() < 1e-9 * s0, "season {season}, latitude {lat}: north {north}, south {south}");
        }
    }
}
