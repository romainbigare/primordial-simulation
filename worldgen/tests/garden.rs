//! The garden (`worldgen::life::garden`): its ground is a store its year's rain fills, the same seed gives the same year,
//! and a month of its cover is the cover law's own (`cover::live`).

use pcore::cover::{self, Parts};
use pcore::World;
use worldgen::life::garden::{Garden, Month, Wash, Year};
use worldgen::life::KINDS;
use worldgen::testkit;

/// A small mild island of seed 1 after its soil, with the year of its land cells recorded as it steps (a bare year), and
/// the parts of its cover.
fn recorded() -> (World, Parts, Year) {
    let mut w = testkit::small_world();
    pcore::flow::state(&mut w, true);
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let p = Parts::of(&w.chem).expect("a chemistry with cover");
    let land = pcore::contract::lands(&w);
    let cells: Vec<usize> = (0..w.mesh.cells().n()).filter(|&i| land[i] > 0.0).collect();
    let mut year = Year::start(&w, &p, &cells);
    for _ in 0..w.cfg.months_per_year {
        pcore::step(&mut w);
        year.push(&w, &p);
    }
    (w, p, year)
}

/// The months of the land cell of the median rain.
fn median(year: &Year) -> (usize, &[Month]) {
    let rain = |m: &[Month]| m.iter().map(|x| x.rain).sum::<f64>();
    let mut order: Vec<usize> = (0..year.cells.len()).collect();
    order.sort_by(|&a, &b| rain(&year.months[a]).total_cmp(&rain(&year.months[b])).then(a.cmp(&b)));
    let k = order[order.len() / 2];
    (year.cells[k], &year.months[k])
}

/// A bare garden's ground ends its year with the liquid it began it with; the starting herb grown on the year kept holds a
/// stand, but on the same year with no rain its ground starts dry (the bare year closes at nothing) and the herb holds none.
#[test]
fn a_garden_lives_on_the_rain_its_year_leaves() {
    let (w, p, year) = recorded();
    let (cell, months) = median(&year);
    let mut bare = Garden::bare(&w, cell, months);
    let start = bare.liquid;
    bare.run(&w, &p, months, 1);
    assert!(start > 0.0 && (bare.liquid - start).abs() <= 1e-9 * start, "the bare year did not close: {start} then {}", bare.liquid);
    let herb = &KINDS[worldgen::life::LIGHT_ROW];
    let grown = |months: &[Month]| {
        let mut g = Garden::bare(&w, cell, months);
        assert!(
            g.put(&w, &p, (testkit::mild_kind(worldgen::life::LIGHT_ROW), worldgen::life::LIGHT_ROW as u32), herb.kg, &months[0]),
            "the herb found no ground"
        );
        g.run(&w, &p, months, 10);
        g.stand(&w, &p).iter().map(|s| s.2).sum::<f64>()
    };
    let dry: Vec<Month> = months.iter().map(|m| Month { rain: 0.0, ..m.clone() }).collect();
    let (wet_kg, dry_kg) = (grown(months), grown(&dry));
    println!("the herb after 10 years: {wet_kg:.3} kg/m2 with the year's rain, {dry_kg:.3e} with none");
    assert!(wet_kg > 0.1 * herb.kg, "the herb did not hold a stand on the year kept: {wet_kg}");
    assert!(dry_kg < 1e-3 * wet_kg, "a stand was kept on liquid the year does not give: {dry_kg}");
}

/// The same seed gives the same year, bit for bit, and the rain read back from the world's moving average is a year's
/// rain over the land that is not nothing.
#[test]
fn the_same_seed_gives_the_same_year() {
    let key = |y: &Year| -> Vec<u64> {
        y.months
            .iter()
            .flatten()
            .flat_map(|m| [m.rain, m.keep, m.sun, m.held, m.around.t, m.around.liquid, m.around.soak.moist])
            .map(f64::to_bits)
            .collect()
    };
    let (a, b) = (recorded().2, recorded().2);
    assert_eq!(a.months[0].len(), 12);
    assert_eq!(key(&a), key(&b), "the same seed gave another year");
    assert!(a.months.iter().flatten().any(|m| m.rain > 0.0), "no rain fell in the year");
}

/// A month of a garden whose ground is a store far past what its cover takes, on a month `testkit::garden` gives, is the
/// month `cover::live` runs on it by hand.
#[test]
fn a_gardens_month_is_the_cover_laws_own() {
    let w = testkit::small_world();
    let p = Parts::of(&w.chem).expect("cover parts");
    let cell = testkit::dry_land(&w);
    let (t, moist, sun) = (288.0, 0.8, 200.0);
    let month = w.cfg.calendar().month as f64;
    // (The garden's months key their seeds' draws from this tick on.)
    let tick = 1u64 << 60;
    let minerals: Wash = w.chem.minerals().iter().map(|&(k, _)| (k, 1.0, 0.0)).collect();
    let around = testkit::garden(&w, &cover::Cover::default(), (t, moist, sun, tick));
    let m = Month { around, sun: sun * month, held: 1e9, rain: 0.0, keep: 1.0, wash: minerals };
    let mut g = Garden::bare(&w, cell, std::slice::from_ref(&m));
    let herb = &KINDS[worldgen::life::LIGHT_ROW];
    assert!(g.put(&w, &p, (herb.genes, 1), 1e-7, &m), "the herb found no ground");
    let mut by_hand = g.cover.clone();
    let a = testkit::garden(&w, &by_hand, (t, moist, sun, tick));
    let mut counts = w.counts.clone();
    let _ = cover::live(&w, &mut by_hand, &p, &a, (cell, month), &mut counts);
    g.month(&w, &p, &m);
    let mm = p.mm(&w.chem);
    let (x, y) = (g.cover.kg(&mm, 0), by_hand.kg(&mm, 0));
    println!("one month: the garden's cover {x:.9e} kg, by hand {y:.9e} kg");
    assert!(y > 0.0 && (x - y).abs() <= 1e-4 * y, "the garden's month {x} is not the law's {y}");
}
